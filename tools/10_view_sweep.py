# 10_view_sweep.py — 모든 좌석 구역·장애인석의 "무대가 보이는 비율"과 시야 그림 (웹 site/data, site/img)
# 사용: py -3.10 -X utf8 tools/10_view_sweep.py <dome_m.npz> [--quick]
# 06·07과 같은 방식(embree 광선 추적)이지만 관객을 기관 모델의 실제 의자 14,474개 자리에 세운다(07은 가상 원형 22열).
# 가정(11-22 개정): 머리·눈 높이는 tools/body.py(사이즈코리아 환산). 옛 가정: 앉은 머리 꼭대기 바닥+1.2m, 선 머리 1.7m(0.25m 앞으로), 몸통 0.30×0.45m·머리 0.22×0.18×0.25m 상자.
#       눈높이: 앉은 관객 1.15m, 선 관객 1.6m, 휠체어 1.2m(1.1·1.3 민감도). 플로어 관객·무대 조형물·LED는 넣지 않음.
# 무대: 엔드 B(-x) / 엔드 D(+x) 18×10×3.8m 상자, 센터 12×12×3.8m. 보이는 비율 = 관객 있을 때 무대 픽셀 ÷ 관객 없을 때.
import sys, json, time, pathlib, numpy as np, trimesh
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent)); from body import body
BD = body()   # 2026-11-22: 사이즈코리아 환산(키 1.66m) — 앉은 머리 1.32, 선 머리 1.68, 앉은 눈 1.20, 선 눈 1.56
from PIL import Image
RUN = pathlib.Path(__file__).resolve().parent.parent; SITE = RUN / 'site'
QUICK = '--quick' in sys.argv
t0 = time.time()
d = np.load(sys.argv[1]); V = d['V'].astype(np.float64) - [105.5, 71.0, 0]; F = d['F']
dome = trimesh.Trimesh(V, F, process=False)
seats = json.load(open(SITE / 'data/seats.json', encoding='utf-8'))
# 1) 의자마다 바닥 높이: 의자 아래로 쏜 광선이 처음 닿는 면(의자 밑면보다 아래)
pts = []; ref = []
for s in seats['sections']:
    for rw, lst in s['rows'].items():
        for k, p in enumerate(lst): pts.append(p); ref.append((s['sec'], rw, k))
P = np.array(pts)
org = P.copy(); org[:, 2] -= 0.03
# 의자 밑면 아래로 여러 면에 맞힌 뒤, 밑면보다 0.25m 이상 아래인 첫 면을 바닥으로(의자 받침·다리 면 건너뜀)
loc, ri, _ = dome.ray.intersects_location(org, np.tile([0, 0, -1.0], (len(P), 1)), multiple_hits=True)
floor = P[:, 2] - 0.45
best = np.full(len(P), -np.inf)
for (lx, ly, lz), i in zip(loc, ri):
    if P[i, 2] - lz >= 0.25 and lz > best[i]: best[i] = lz
floor = np.where(np.isfinite(best), best, floor)
print('floor offset pct', np.percentile(P[:, 2] - floor, [5, 50, 95]).round(2), round(time.time() - t0), 's', flush=True)
# 같은 열은 바닥이 같다 → 열마다 (의자 밑면 - 바닥) 중앙값을 쓴다(의자 다리 등에 맞은 광선 제거)
import collections
off = collections.defaultdict(list)
for (sec, rw, k), pz, f in zip(ref, P[:, 2], floor): off[(sec, rw)].append(pz - f)
FL = {}
for (sec, rw, k), pz in zip(ref, P[:, 2]): FL[(sec, rw, k)] = float(pz - np.median(off[(sec, rw)]))
fl_rows = {}
for s_ in seats['sections']:
    fl_rows[str(s_['sec'])] = [round(float(np.median([FL[(s_['sec'], rw, k)] for k in range(len(lst))])), 2) for rw, lst in s_['rows'].items()]
json.dump(fl_rows, open(SITE / 'data/floors.json', 'w', encoding='utf-8'), separators=(',', ':'))
print('row offsets', np.percentile([np.median(v) for v in off.values()], [0, 50, 100]).round(2))

def person(x, y, fl, h, stand):
    a = np.arctan2(y, x); r = np.hypot(x, y) - (0.25 if stand else 0.0)
    T = trimesh.transformations.rotation_matrix(a, [0, 0, 1])
    b = trimesh.creation.box([0.30, 0.45, h - 0.25]); b.apply_translation([r, 0, fl + (h - 0.25) / 2])
    hd = trimesh.creation.box([0.22, 0.18, 0.25]); hd.apply_translation([r, 0, fl + h - 0.125])
    b.apply_transform(T); hd.apply_transform(T); return [b, hd]

PIDX = {}   # (sec, row, k) -> 사람 번호. 사람 하나 = 상자 2개 = 삼각형 24개(번호*24 ~ +24)
def crowd(rule):
    """rule(sec, row:int, nrows) -> 'sit' | 'stand'"""
    out = []
    for s in seats['sections']:
        n = len(s['rows'])
        for rw, lst in s['rows'].items():
            st = rule(s['sec'], int(rw), n)
            for k, p in enumerate(lst):
                PIDX[(s['sec'], rw, k)] = len(out) // 2
                out += person(p[0], p[1], FL[(s['sec'], rw, k)], BD['stand_head'] if st == 'stand' else BD['sit_head'], st == 'stand')
    m = trimesh.util.concatenate(out); m.ray  # BVH 미리
    return m

def first_excl(mesh, eye, D, own):
    """내 사람(own 번호)의 삼각형만 빼고 처음 닿는 거리 — 브라우저(viewer.js)와 같은 '내 상자만 뺌' 방식(09-숫자검증 1-4)"""
    dist = np.full(len(D), np.inf)
    tri, ray, loc = mesh.ray.intersects_id(np.repeat(eye[None], len(D), 0), D, multiple_hits=True, return_locations=True)
    keep = (tri // 24) != own
    if keep.any():
        dd = np.linalg.norm(loc[keep] - eye, axis=1); np.minimum.at(dist, ray[keep], dd)
    return dist

def stage(kind):
    if kind == 'endB': s = trimesh.creation.box([10, 18, 3.8]); s.apply_translation([-18, 0, 1.9]); t = [-15, 0, 2.5]
    elif kind == 'endD': s = trimesh.creation.box([10, 18, 3.8]); s.apply_translation([18, 0, 1.9]); t = [15, 0, 2.5]
    else: s = trimesh.creation.box([12, 12, 3.8]); s.apply_translation([0, 0, 1.9]); t = [0, 0, 2.5]
    return s, np.array(t, float)
STAGES = {k: stage(k) for k in ['endB', 'endD', 'center']}
FOV = np.radians(55)

def rays(eye, tgt, W, H):
    f = tgt - eye; f /= np.linalg.norm(f); rg = np.cross(f, [0, 0, 1]); rg /= np.linalg.norm(rg); up = np.cross(rg, f)
    t = np.tan(FOV / 2); xs = (np.arange(W) + .5) / W * 2 - 1; ys = (np.arange(H) + .5) / H * 2 - 1
    X, Y = np.meshgrid(xs * t, -ys * t * H / W); D = (f + X[..., None] * rg + Y[..., None] * up).reshape(-1, 3)
    return D / np.linalg.norm(D, axis=1)[:, None]

def first(mesh, eye, D, mind=0.0):
    dist = np.full(len(D), np.inf); nrm = np.zeros((len(D), 3))
    o = np.repeat(eye[None], len(D), 0) + D * mind
    loc, ri, ti = mesh.ray.intersects_location(o, D, multiple_hits=False)
    if len(ri):
        dist[ri] = np.linalg.norm(loc - eye, axis=1); nrm[ri] = mesh.face_normals[ti]
    return dist, nrm

def view(eye, kind, crowd_mesh, W, H, img=False, mind=0.3):
    st, tgt = STAGES[kind]; D = rays(eye, tgt, W, H)
    dd, nd = first(dome, eye, D); ds, ns = first(st, eye, D)
    base = (ds < dd)
    if crowd_mesh is None:
        vis = base; dc = np.full(len(D), np.inf); nc = None
    else:
        dc, nc = first(crowd_mesh, eye, D, mind=mind); dc += 0.0
        vis = base & (ds < dc)
    out = {'base': int(base.sum()), 'vis': int(vis.sum())}
    if img:
        L = np.full(len(D), -1)
        L[np.isfinite(dd)] = 0
        if crowd_mesh is not None: L[(dc < dd) & np.isfinite(dc)] = 1
        near = np.minimum(dd, dc) if crowd_mesh is not None else dd
        L[(ds < near)] = 2
        N = np.where((L == 2)[:, None], ns, np.where((L == 1)[:, None], nc if nc is not None else nd, nd))
        sh = 0.62 + 0.38 * np.abs(N @ np.array([0.3, -0.4, 0.85]))
        col = np.zeros((len(D), 3)) + [233, 237, 241]                 # --color-sheet
        col[L == 0] = np.array([176, 184, 192]) * sh[L == 0, None]    # 건물: paper-3 계열
        col[L == 1] = np.array([62, 70, 80]) * sh[L == 1, None]       # 관객: muted~ink 회색
        col[L == 2] = np.array([160, 24, 98]) * sh[L == 2, None]      # 무대: accent(oklch 45% .18 350) 근사
        out['img'] = Image.fromarray(col.reshape(H, W, 3).clip(0, 255).astype(np.uint8))
    return out

def view_alone(eye, kind, crowd_mesh, own, W, H):
    st, tgt = STAGES[kind]; D = rays(eye, tgt, W, H)
    dd, _ = first(dome, eye, D); ds, _ = first(st, eye, D); base = ds < dd
    vis = base & (ds < first_excl(crowd_mesh, eye, D, own))
    return {'base': int(base.sum()), 'vis': int(vis.sum())}

def pct(v): return round(v['vis'] / max(v['base'], 1) * 100, 1)
crowd_sit = crowd(lambda s, r, n: 'sit'); crowd_stand = crowd(lambda s, r, n: 'stand')
print('crowds', len(crowd_sit.faces), round(time.time() - t0), 's', flush=True)
(SITE / 'img/access').mkdir(parents=True, exist_ok=True); (SITE / 'img/view').mkdir(parents=True, exist_ok=True)

# 2) 장애인석: C블록 뒤 단(r 44.0m), 7지점
def wc_floor(ang):
    a = np.radians(ang); x, y = 44.0 * np.cos(a), 44.0 * np.sin(a)
    loc, _, _ = dome.ray.intersects_location([[x, y, 8.0]], [[0, 0, -1]], multiple_hits=True)
    return x, y, [z for z in sorted(loc[:, 2])[::-1] if z < 5.2][0]
def sec_behind(ang): return 5 + min(6, max(0, int((138.9 - ang) / ((138.9 - 41.0) / 7))))
ANGS = [70, 77, 84, 91, 98, 105, 110]
access = {'positions': [], 'sweep': {}}
for ang in ANGS:
    x, y, fz = wc_floor(ang); eye = np.array([x, y, fz + 1.2]); rec = {'ang': ang, 'sec_front': sec_behind(ang), 'floor': round(fz, 2), 'res': {}}
    for kind in STAGES:
        big = ang == 84
        W, H = (960, 600) if big else (640, 400)
        if QUICK: W, H = 320, 200
        a = view(eye, kind, crowd_sit, W, H, img=True); b = view(eye, kind, crowd_stand, W, H, img=True)
        rec['res'][kind] = {'sit': pct(a), 'stand': pct(b)}
        a['img'].save(SITE / f'img/access/w{ang}_{kind}_sit.webp', quality=80); b['img'].save(SITE / f'img/access/w{ang}_{kind}_stand.webp', quality=80)
    access['positions'].append(rec); print('wc', ang, rec['res'], round(time.time() - t0), 's', flush=True)
# 3) 84° 지점 열별 표: 2층(하층) 뒤에서부터 N열이 앉음, 나머지 섬 — 눈높이 1.1·1.2·1.3
x, y, fz = wc_floor(84)
NS = [0, 1, 2, 3, 4, 5, 6, 8, 10, 14, 22]
for eh in [1.1, 1.2, 1.3]:
    access['sweep'][str(eh)] = {k: {} for k in STAGES}
for N in NS:
    cm = crowd(lambda s, r, n, N=N: 'sit' if (s <= 22 and r > n - N) else 'stand')
    for eh in [1.1, 1.2, 1.3]:
        eye = np.array([x, y, fz + eh])
        for kind in STAGES:
            access['sweep'][str(eh)][kind][str(N)] = pct(view(eye, kind, cm, 360, 225))
    print('sweep N', N, {k: access['sweep']['1.2'][k][str(N)] for k in STAGES}, round(time.time() - t0), 's', flush=True)
    if QUICK and N >= 2: break
json.dump(access, open(SITE / 'data/access.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=0)

# 4) 일반 좌석: 구역마다 모든 열의 가운데 자리. 앉음(모두 앉음) / 섬(모두 섬) / 나만 앉음(남들 섬, 내 눈 1.15m)
views = {}
for s in seats['sections']:
    n = len(s['rows']); picks = list(range(1, n + 1))   # 모든 열(가운데 자리), 그림은 가운데 열만
    views[str(s['sec'])] = {'block': s['block'], 'tier': s['tier'], 'nrows': n, 'rows': {}}
    for rw in picks:
        lst = s['rows'][str(rw)]; k = len(lst) // 2; p = lst[k]; fl = FL[(s['sec'], str(rw), k)]
        a = np.arctan2(p[1], p[0]); inward = -np.array([np.cos(a), np.sin(a), 0])
        e_sit = np.array([p[0], p[1], fl + BD['sit_eye']]); e_st = np.array([p[0], p[1], fl + BD['stand_eye']]) + inward * 0.25
        rec = {}
        for kind in STAGES:
            mid = rw == (n + 1) // 2
            W, H = (640, 400) if (mid and not QUICK) else (240, 150)
            va = view(e_sit, kind, crowd_sit, W, H, img=mid); vb = view(e_st, kind, crowd_stand, W, H, img=mid); vc = view_alone(e_sit, kind, crowd_stand, PIDX[(s['sec'], str(rw), k)], 240, 150)   # 나만 앉음: 내 자리의 선 상자만 뺌(11-22 개정, 옛 0.45m 건너뜀은 비스듬한 시선에서 내 상자에 막힘)
            rec[kind] = [pct(va), pct(vb), pct(vc), round(va['base'] / (W * H) * 100, 1)]   # 앉음, 섬, 나만 앉음, 무대가 화면에서 차지하는 비율
            if mid:
                va['img'].save(SITE / f"img/view/s{s['sec']}_{kind}_sit.webp", quality=78); vb['img'].save(SITE / f"img/view/s{s['sec']}_{kind}_stand.webp", quality=78)
        views[str(s['sec'])]['rows'][str(rw)] = rec
    print('sec', s['sec'], {r: v['endB'] for r, v in list(views[str(s['sec'])]['rows'].items())[::5]}, round(time.time() - t0), 's', flush=True)
    if QUICK and s['sec'] >= 2: break
json.dump(views, open(SITE / 'data/views.json', 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('done', round(time.time() - t0), 's')
