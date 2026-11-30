# 08_seat_index.py — 기관 3D 모델의 의자 지오메트리 → 층·구간(통로로 나뉜 블록)·열 색인
# 사용: py -3.10 -X utf8 tools/08_seat_index.py <parts.npz> <출력 seats.json> [--report]
# 의자 = 회색이 아닌 색 재질 + 크기 0.25~0.8m 지오메트리. 층별 색은 모델 그대로(하층 초록·노랑, 상층 주황·파랑).
# 구간 = 같은 층에서 의자 중심 방위각(θ)의 빈 틈(통로, 0.9° 이상)으로 자른 묶음. 번호는 θ 순서(기관 구역 번호와 같은지는 검산 표로 따로 본다).
# 열 = 하층은 반지름 0.82m 등차, 상층은 단 높이(z) 묶음. 1열 = 무대 쪽(앞).
import sys, json, numpy as np, collections
d = np.load(sys.argv[1]); c = d['cen'] - [105.5, 71.0, 0]; e = d['ext']; col = np.round(d['col']).astype(int)
r = np.hypot(c[:, 0], c[:, 1]); th = np.degrees(np.arctan2(c[:, 1], c[:, 0])) % 360
SEATCOL = {(15, 91, 55): 'lower', (170, 149, 6): 'lower', (247, 104, 25): 'upper', (49, 131, 175): 'upper', (36, 85, 206): 'upper', (216, 66, 55): 'upper'}
tier = np.array([SEATCOL.get(tuple(x), '') for x in col])
ok = (tier != '') & (e.max(1) < 0.8) & (e.max(1) > 0.25)
# 11-22 개정(09-숫자검증 1절): 같은 의자가 두 번 잡히는 것 제거. 빨강 의자(3층 뒤쪽)는 좌판(0.43m)과 등받이 윗부분(0.39m)이 따로 있어
# 등받이가 0.43m 위의 '가짜 열'이 됐고(26~29·38~41구역 16·17열 등), 주황 의자 일부는 같은 자리에 지오메트리가 두 벌 있다.
# 수평 0.2m 안에 겹치는 후보는 밑면이 가장 낮은 것 하나만 남긴다.
from scipy.spatial import cKDTree
_i = np.where(ok)[0]; _bot = c[_i, 2] - e[_i, 2] / 2; _t = cKDTree(c[_i, :2]); _drop = set()
for _a, _b in sorted(_t.query_pairs(0.2)):
    if _a in _drop or _b in _drop: continue
    _drop.add(_b if _bot[_b] >= _bot[_a] else _a)
DUP_DROPPED = len(_drop); ok[_i[sorted(_drop)]] = False
print('duplicate seat parts dropped', DUP_DROPPED)
seats = []
report = []
for tname in ['lower', 'upper']:
    m = np.where(ok & (tier == tname))[0]
    t = th[m]
    order = np.argsort(t); ts = t[order]
    gaps = np.diff(np.concatenate([ts, [ts[0] + 360]]))
    cut = np.where(gaps > 0.9)[0]           # 통로
    # 구간 경계: 틈 다음 의자에서 시작
    starts = (cut + 1) % len(ts)
    lab = np.zeros(len(ts), int) - 1
    for k, s in enumerate(starts):
        e_ = starts[(k + 1) % len(starts)]
        idx = np.arange(s, e_ if e_ > s else e_ + len(ts)) % len(ts)
        lab[idx] = k
    secs = collections.Counter(lab)
    # 행: 하층 r 등차, 상층 z 묶음
    if True:
        zz = c[m, 2]; lv = np.unique(np.round(zz / 0.05) * 0.05)
        # z 값을 0.12m 안에서 묶음(하층 단 0.20m)
        grp = []; cur = None
        for v in lv:
            if cur is None or v - cur > 0.12: grp.append(v); cur = v
        grp = np.array(grp); row = np.searchsorted(grp, np.round(zz / 0.05) * 0.05 - 0.25 + 1e-6, side='left') + 1
        row = np.clip(np.array([int(np.argmin(np.abs(grp - z))) + 1 for z in zz]), 1, None)
    for k, i in enumerate(m[order]):
        seats.append({'tier': tname, 'blk': int(lab[k]), 'row': int(row[order][k]), 'th': round(float(th[i]), 2),
                      'x': round(float(c[i, 0]), 2), 'y': round(float(c[i, 1]), 2), 'z': round(float(c[i, 2] - e[i, 2] / 2), 2)})
    for b in sorted(secs):
        bm = lab == b
        report.append((tname, b, int(secs[b]), round(float(ts[bm].min()), 1), round(float(ts[bm].max()), 1), int(row[order][bm].max())))
# 기관 누리집 좌석 설명(2026-11-22 확인): 2층(모델 하층)은 12시부터 시계방향 C 5~11, D 12~15, A 16~22, B 1~4.
# 3층(모델 상층)은 C 29~38, D 39~44, A 45~52·23, B 24~28. 시계방향 = 모델 θ 감소(C=+y, D=+x).
# 하층: 블록 θ 범위를 구역 수로 같은 각도로 나눈다(통로가 구역 가운데를 지나므로 틈≠구역 경계). 상층: 통로 묶음 = 구역.
LOW = [('C', 41.0, 138.9, [5, 6, 7, 8, 9, 10, 11]), ('D', -22.1, 30.1, [12, 13, 14, 15]),
       ('A', 219.2, 321.0, [16, 17, 18, 19, 20, 21, 22]), ('B', 149.7, 202.3, [1, 2, 3, 4])]
UPORDER = [29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 23, 24, 25, 26, 27, 28]
UPBLK = {**{n: 'C' for n in range(29, 39)}, **{n: 'D' for n in range(39, 45)}, **{n: 'A' for n in list(range(45, 53)) + [23]}, **{n: 'B' for n in range(24, 29)}}
OFFICIAL = {**{n: 292 for n in range(5, 12)}, **{n: 282 for n in [1, 2, 3, 4, 12, 13, 14, 15]}, 16: 310, 17: 310, 18: 311, 19: 311, 20: 312, 21: 310, 22: 308,
            29: 244, 30: 259, 31: 306, 32: 326, 33: 250, 34: 245, 35: 326, 36: 306, 37: 269, 38: 241, 39: 248, 40: 248, 41: 219, 42: 245, 43: 277, 44: 288,
            45: 329, 46: 221, 47: 206, 48: 116, 49: 104, 50: 176, 51: 160, 52: 233, 23: 417, 24: 270, 25: 236, 26: 217, 27: 248, 28: 247}
up_blocks = sorted({s_['blk'] for s_ in seats if s_['tier'] == 'upper'}, key=lambda b: -np.mean([q['th'] for q in seats if q['tier'] == 'upper' and q['blk'] == b and q['th'] < 360]))
# 상층 구역 29 = C의 B쪽 끝(θ 큰 쪽) — θ 내림차순으로 정렬하되 29가 θ≈135~145(p11)에서 시작
upth = {b: np.median([q['th'] for q in seats if q['tier'] == 'upper' and q['blk'] == b]) for b in up_blocks}
start = min(up_blocks, key=lambda b: abs(upth[b] - 140.3))
seq = sorted(up_blocks, key=lambda b: ((upth[start] - upth[b]) % 360))
upmap = {b: UPORDER[k] for k, b in enumerate(seq)}
for q in seats:
    if q['tier'] == 'upper':
        q['sec'] = upmap[q['blk']]
    else:
        t = q['th'] if q['th'] < 200 or q['th'] > 215 else q['th']
        for name, a0, a1, nums in LOW:
            tt = t if name != 'D' else (t - 360 if t > 180 else t)
            if a0 - 0.5 <= tt <= a1 + 0.5:
                k = int((a1 - tt) / ((a1 - a0) / len(nums))); k = min(max(k, 0), len(nums) - 1)
                q['sec'] = nums[k]; break
        else:
            q['sec'] = -1
    q['block'] = UPBLK.get(q['sec']) if q['tier'] == 'upper' else next((n for n, a0, a1, nums in LOW if q['sec'] in nums), '?')
cnt = collections.Counter(q['sec'] for q in seats)
rows_by = collections.defaultdict(set)
for q in seats: rows_by[q['sec']].add(q['row'])
lines = ['| 구역 | 블록 | 층 | 모델 의자 | 누리집 좌석 | 차이 | 판정 | 열 수 |', '|---|---|---|---|---|---|---|---|']
for n in sorted(cnt):
    o = OFFICIAL.get(n); dd = (cnt[n] - o) / o * 100 if o else None
    tier_ = '2층' if n <= 22 else '3층'
    lines.append(f"| {n} | {UPBLK.get(n) or next((b for b, a0, a1, nums in LOW if n in nums), '?')} | {tier_} | {cnt[n]} | {o} | {dd:+.1f}% | {'통과' if dd is not None and abs(dd) <= 3 else '벗어남'} | {len(rows_by[n])} |")
import pathlib
NL = chr(10)
(pathlib.Path(__file__).resolve().parent.parent / 'out/_check/좌석색인_검산.md').write_text('# 좌석 색인 검산 (tools/08_seat_index.py)' + NL + NL + NL.join(lines) + NL, encoding='utf-8')
print(NL.join(lines))
out = collections.defaultdict(lambda: collections.defaultdict(list))
for q in seats: out[q['sec']][q['row']].append([q['x'], q['y'], q['z']])
secs = []
for n in sorted(out):
    secs.append({'sec': n, 'block': UPBLK.get(n) or next((b for b, a0, a1, nums in LOW if n in nums), '?'), 'tier': 2 if n <= 22 else 3,
                 'rows': {str(k + 1): sorted(out[n][rw], key=lambda p: np.arctan2(p[1], p[0])) for k, rw in enumerate(sorted(out[n]))}})
json.dump({'note': '좌표 미터, 원점 = 경기장 중심, x+ = D블록 쪽, y+ = C블록 쪽, z = 의자 바닥 높이. 열 = 구역 안에서 앞(무대 쪽)부터 센 단 순서(기관 열 번호와 대조 전)', 'sections': secs},
          open(sys.argv[2], 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
