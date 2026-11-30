# 12_build_site.py — site/data/*.json → site/index.html(자바스크립트 없이도 읽히는 정적 본문) + 글꼴 부분집합
# 사용(run 폴더): py -3.10 -X utf8 tools/12_build_site.py
import json, math, html, pathlib, re, statistics as st
RUN = pathlib.Path(__file__).resolve().parent.parent; SITE = RUN / 'site'; ROOT = RUN.parent.parent
A = json.load(open(SITE / 'data/access.json', encoding='utf-8'))
V = json.load(open(SITE / 'data/views.json', encoding='utf-8'))
S = json.load(open(SITE / 'data/seats.json', encoding='utf-8'))
G = json.load(open(SITE / 'data/agency.json', encoding='utf-8'))
E = html.escape
STAGES = [('endB', '엔드 B', '엔드 무대(B블록 쪽)'), ('endD', '엔드 D', '엔드 무대(D블록 쪽)'), ('center', '센터', '센터 무대')]
MK = ' class="is-mark"'
def fmt(v): return '100' if v >= 99.5 else ('&lt;1' if 0 < v < 1 else str(round(v)))

# ---------- 데이터 정리 ----------
def pos_label(p): return f"{p['sec_front']}구역 뒤"
for p in A['positions']: p['label'] = pos_label(p)
main = next(p for p in A['positions'] if p['ang'] == 84)
rng = {k: sorted([A['sweep']['1.1'][k]['0'], A['sweep']['1.3'][k]['0']]) for k, _, _ in STAGES}
secs = {}
for s in S['sections']:
    secs[str(s['sec'])] = {'n': len(s['rows']), 'floor': 2 if s['sec'] <= 22 else 3, 'block': s['block']}
mp = {}
for k, v in V.items():
    mid = str((v['nrows'] + 1) // 2)
    mp[k] = {st_: v['rows'][mid][st_][1] for st_, _, _ in STAGES}
gen_vals = sorted(v['endB'] for v in mp.values()); gen_med = st.median(gen_vals); gen_n50 = sum(v >= 50 for v in gen_vals)   # 일반석 대표값: 52개 구역 가운데 열, 모두 섬(나도 섬), 엔드 B
BODY = json.load(open(SITE / 'data/body.json', encoding='utf-8'))
site_data = {'hero': None, 'access': {'main': main, 'positions': A['positions'], 'sweep': A['sweep'], 'range': rng, 'stages': {k: 1 for k, _, _ in STAGES}}, 'map': mp, 'sections': secs}

# 도착 안내 숫자
ar = G['arrive']; he, ho = ar['hour_event_avg'], ar['hour_other_avg']
ev15 = (he['15'] + he['16']) / 2; ot15 = (ho['15'] + ho['16']) / 2
cg = G['congestion']; zf = cg['zone_full']; zone_rank = sorted(zf, key=lambda z: -zf[z]).index('P5') + 1
hf = cg['hour_full']; full_n = sum(hf.values()); aft = sum(hf[str(h)] for h in (13, 14, 15))
faq = {f['q']: f['a'] for f in G['faq']}
dk = G['dome_kinds']; dome_n = len(G['dome_events'])

# ---------- 평면도 SVG ----------
def sector(r0, r1, a0, a1):
    def pt(r, a): return f"{r * math.cos(math.radians(a)):.2f} {-r * math.sin(math.radians(a)):.2f}"
    large = 1 if (a1 - a0) > 180 else 0
    return f"M{pt(r1, a0)} A{r1} {r1} 0 {large} 0 {pt(r1, a1)} L{pt(r0, a1)} A{r0} {r0} 0 {large} 1 {pt(r0, a0)} Z"
geo = {}
for s in S['sections']:
    th = []; rr = []
    for lst in s['rows'].values():
        for p in lst: th.append(math.degrees(math.atan2(p[1], p[0])) % 360); rr.append(math.hypot(p[0], p[1]))
    th.sort()
    if th[-1] - th[0] > 180: th = [t - 360 if t > 180 else t for t in th]; th.sort()
    geo[s['sec']] = (min(rr) - 0.5, max(rr) + 0.5, th[0] - 0.35, th[-1] + 0.35)
def plan_svg(interactive, stage='endB', wc=False):
    out = ['<svg viewBox="-64 -64 128 128" aria-hidden="true" focusable="false">' if not interactive else '<svg viewBox="-64 -64 128 128" role="group" aria-label="KSPO DOME 평면도. 위가 C블록, 오른쪽이 D블록입니다">']
    out.append('<ellipse class="floor" cx="0" cy="0" rx="22" ry="22"/>')
    sx, sy, sw, sh = (-23, -9, 10, 18) if stage == 'endB' else ((13, -9, 10, 18) if stage == 'endD' else (-6, -6, 12, 12))
    out.append(f'<rect class="stage" x="{sx}" y="{sy}" width="{sw}" height="{sh}"/>')
    for sec, (r0, r1, a0, a1) in sorted(geo.items()):
        v = mp[str(sec)][stage]; b = 0 if v >= 75 else 1 if v >= 50 else 2 if v >= 25 else 3 if v >= 10 else 4
        am = math.radians((a0 + a1) / 2); rm = (r0 + r1) / 2
        lab = f'<text x="{rm * math.cos(am):.2f}" y="{-rm * math.sin(am) + 0.7:.2f}" text-anchor="middle">{sec}</text>'
        if interactive:
            out.append(f'<a class="sec{" dark" if b >= 3 else ""}" data-sec="{sec}" href="#/view?sec={sec}&amp;stage={stage}" aria-label="{sec}구역, 모두 일어서면 가운데 열에서 무대의 {fmt(v)}%가 보임"><path class="m{b}" d="{sector(r0, r1, a0, a1)}"/>{lab}</a>')
        else:
            out.append(f'<g class="sec{" dark" if b >= 3 and not wc else ""}"><path class="{"m0" if wc else "m" + str(b)}" d="{sector(r0, r1, a0, a1)}"/>{lab}</g>')
    if wc:
        out.append(f'<path class="band-wc" d="M{44 * math.cos(math.radians(66)):.2f} {-44 * math.sin(math.radians(66)):.2f} A44 44 0 0 0 {44 * math.cos(math.radians(114)):.2f} {-44 * math.sin(math.radians(114)):.2f}"/>')
    out.append('</svg>')
    return ''.join(out)
def pins():
    o = []
    for p in A['positions']:
        a = math.radians(p['ang']); x = (44 * math.cos(a) + 64) / 128 * 100; y = (-44 * math.sin(a) + 64) / 128 * 100
        o.append(f'<button type="button" class="pin" data-ang="{p["ang"]}" style="left:{x:.2f}%;top:{y:.2f}%" aria-pressed="{str(p["ang"] == 84).lower()}" aria-label="{p["label"]} 지점 보기"></button>')
    return ''.join(o)

def seg(name, items, checked, label):
    return f'<fieldset class="seg"><legend>{E(label)}</legend>' + ''.join(f'<label><input type="radio" name="{name}" value="{v}"{" checked" if v == checked else ""}>{E(t)}</label>' for v, t in items) + '</fieldset>'
stage_items = [(k, t) for k, t, _ in STAGES]

# ---------- 화면 A ----------
sw = A['sweep']['1.2']; NS = list(sw['endB'].keys())
mark_n = next((n for n in NS if sw['endB'][n] >= 50), None)
def nlabel(n): return '없음, 모두 섬' if n == '0' else (f'{n}열' if n != '22' else '22열, 2층 모두 앉음')
sweep_rows = ''.join(
    f'<tr data-n="{n}"{MK if n == mark_n else ""}><th scope="row">{nlabel(n)}<span class="mark-word"{"" if n == mark_n else " hidden"}>처음으로 50%를 넘는 열</span></th>'
    + ''.join(f'<td class="num{" col-on" if k == "endB" else ""}" data-k="{k}">{fmt(sw[k][n])}%</td>' for k, _, _ in STAGES) + '</tr>' for n in NS)
v0 = main['res']['endB']
n_seats = sum(len(v) for sec in S['sections'] for v in sec['rows'].values())
HERO_V = [sw['endB'][str(n)] for n in range(7)] + [main['res']['endB']['sit']]
src_3d = '출처: 한국체육산업개발 공연장 실감형 콘텐츠 KSPO DOME 3D 모델(공공데이터포털 15127487)로 계산'
screen_a = f'''
<section class="screen is-active" id="screen-access" data-title="휠체어석 시야" aria-labelledby="h-access">
 <div class="stagewrap">
 <div class="hero">
  <p class="eyebrow">모두의 시야 · KSPO DOME 휠체어석</p>
  <h1 id="h-access">모두 일어서도 일반석에서는 무대가 대부분 보입니다.<br>휠체어석에서는 <span class="hit">{fmt(sw['endB']['0'])}%</span>만 보입니다</h1>
  <p class="hero__lede">공연에서는 앞사람이 서면 나도 따라 섭니다. 일반석 {len(gen_vals)}개 구역의 가운데 열에서 모두 일어섰을 때 무대가 보이는 비율은 중앙값 <strong class="num">{fmt(gen_med)}%</strong>이고, {len(gen_vals)}개 구역 중 {gen_n50}개 구역에서 절반이 넘습니다(키 166cm 기준). 키에 따라서는 크게 달라져, 8구역 11열에서 모두 섰을 때 키 175cm는 98%, 158cm는 35%를 봅니다. 휠체어석에서는 따라 일어설 수 없습니다.</p>
  <p class="hero__note" style="margin-top:var(--space-2xs)"><a href="#/view?sec=8&amp;row=11&amp;stage=endB&amp;crowd=stand">내 키로 계산해 보기</a></p>
  <div class="duo">
   <figure class="duo__fig" data-ai-slot="hero-sit"><img src="img/hero/sit.webp" srcset="img/hero/sit_800.webp 800w, img/hero/sit.webp 1600w" sizes="(max-width: 48rem) 100vw, 600px" width="1600" height="1000" alt="휠체어석 눈높이에서 본 공연장. 앞 관객이 모두 앉아 무대가 다 보임" fetchpriority="high">
    <figcaption><span class="duo__what">앞 관객이 앉았을 때</span><span class="duo__num">{fmt(main['res']['endB']['sit'])}<small>%</small></span></figcaption></figure>
   <figure class="duo__fig" data-ai-slot="hero-stand"><img src="img/hero/n0.webp" srcset="img/hero/n0_800.webp 800w, img/hero/n0.webp 1600w" sizes="(max-width: 48rem) 100vw, 600px" width="1600" height="1000" alt="같은 자리에서 앞 관객이 모두 일어선 모습. 무대가 거의 가려짐">
    <figcaption><span class="duo__what">앞 관객이 일어섰을 때</span><span class="duo__num duo__num--hit">{fmt(sw['endB']['0'])}<small>%</small></span></figcaption></figure>
  </div>
  <p class="hero__note">숫자는 무대가 보이는 비율입니다. 2층 C블록 뒤 휠체어석, 휠체어 눈높이 1.2m, 앞 관객 키 166cm(사이즈코리아 성인 평균), 엔드 무대(B블록 쪽). 계산에는 한국체육산업개발이 공개한 <a href="https://www.data.go.kr/data/15127487/fileData.do">KSPO DOME 3D 모델(공공데이터포털 15127487, 2026-02-23 수정본)</a>에 든 의자 {n_seats:,}석의 자리와 바닥 높이를 썼고, 방법은 <a href="#/method">계산 방법</a>에 있습니다.</p>
  <div class="actions"><a class="btn btn--primary" href="#/seat">내 자리·내 키로 보기</a><a class="btn btn--line" href="#/access/list">휠체어석 위치별로 보기</a></div>
 </div>
 <section class="scrolly" id="scrolly" aria-labelledby="h-scrolly">
  <h2 id="h-scrolly" class="scrolly__h">앞줄이 한 줄씩 일어서면</h2>
  <div class="scrolly__grid">
  <div class="scrolly__sticky">
   <figure class="hero__fig">
    <div class="hero__img" data-ai-slot="scene"><img id="hero-img" src="img/hero/n3.webp" srcset="img/hero/n3_800.webp 800w, img/hero/n3.webp 1600w" sizes="(max-width: 60rem) 100vw, 60vw" width="1600" height="1000" alt="휠체어석 눈높이에서 본 공연장. 바로 앞 3줄은 앉고 그 앞은 일어서 무대 일부가 보임" loading="lazy">
     <p class="hero__num" aria-hidden="true"><span id="hero-num">{fmt(sw['endB']['3'])}</span><small>%</small><span class="hero__numlbl">무대가 보이는 비율</span></p></div>
    <div class="hero__ctl">
     <label for="hero-n" class="hero__lbl">휠체어석 바로 앞에서 앉아 있는 줄: <strong id="hero-n-out">3줄</strong></label>
     <input type="range" id="hero-n" min="0" max="7" step="1" value="3" aria-valuetext="3줄. 무대 {fmt(sw['endB']['3'])}% 보임">
     <div class="hero__ticks" aria-hidden="true"><span>0</span><span>1</span><span>2</span><span>3</span><span>4</span><span>5</span><span>6</span><span>모두</span></div>
    </div>
   </figure>
  </div>
  <div class="scrolly__steps">
   <div class="step" data-n="8"><figure class="step__img" data-ai-slot="aerial"><img src="img/hero/aerial_800.webp" width="800" height="500" alt="KSPO DOME을 위에서 본 모습. 파란 표시가 2층 C블록 뒤 휠체어석" loading="lazy"></figure><p><strong>여기가 휠체어석입니다.</strong> 2층 C블록 맨 뒤, 바닥 높이 4.7m 단 위에 있습니다. 무대는 B블록 쪽 끝에 놓았습니다.</p></div>
   <div class="step" data-n="7"><p><strong>공연 전, 모두 앉아 있을 때</strong> 무대는 {fmt(main['res']['endB']['sit'])}% 보입니다.</p></div>
   <div class="step" data-n="4"><p><strong>공연이 시작되면 앞에서부터 일어섭니다.</strong> 무대 쪽 줄이 서는 동안에는 거의 그대로입니다. 바로 앞 네 줄이 앉아 있으면 {fmt(sw['endB']['4'])}%.</p></div>
   <div class="step" data-n="3"><p><strong>바로 앞 세 줄이 앉아 있으면</strong> 아직 {fmt(sw['endB']['3'])}%가 보입니다.</p></div>
   <div class="step" data-n="0"><p><strong>그 세 줄까지 일어서면 {fmt(sw['endB']['0'])}%.</strong> 휠체어석에서 보이는 무대는 바로 앞 세 줄이 정합니다. 기립 자제 안내도 이 세 줄에 하면 됩니다.</p></div>
  </div>
  </div>
 </section>
 </div>
 <div class="head head--sub">
  <div><h2>무대 형태를 바꿔 보기</h2><p>같은 자리에서 무대 형태만 바꾼 계산용 그림입니다.</p></div>
  <div class="tools">
   <div><p class="ctl-label" aria-hidden="true">무대 형태</p>{seg('a-stage', stage_items, 'endB', '무대 형태')}</div>
  </div>
 </div>
 <div class="sheet">
  <div class="pair">
   <figure class="view"><img id="a-img-sit" src="img/access/w84_endB_sit.webp" width="960" height="600" alt="{main['label']} 휠체어석에서 엔드 무대(B블록 쪽)를 본 모습. 앞 관객이 앉아 무대의 {fmt(v0['sit'])}%가 보임">
    <figcaption><span class="view__what">앞 관객이 앉았을 때</span><span class="fig" id="a-fig-sit">{fmt(v0['sit'])}<small>%</small></span></figcaption></figure>
   <figure class="view"><img id="a-img-stand" src="img/access/w84_endB_stand.webp" width="960" height="600" alt="{main['label']} 휠체어석에서 엔드 무대(B블록 쪽)를 본 모습. 앞 관객이 일어서서 무대의 {fmt(v0['stand'])}%만 보임">
    <figcaption><span class="view__what">앞 관객이 일어섰을 때</span><span class="fig fig--hit" id="a-fig-stand">{fmt(v0['stand'])}<small>%</small></span></figcaption></figure>
  </div>
  <p class="note">숫자는 무대가 보이는 비율입니다. 휠체어석 {main['label']} 지점, 눈높이 1.2m로 계산했고 눈높이가 10cm 다르면 일어섰을 때 값은 <span id="a-range" class="num">{fmt(rng['endB'][0])}~{fmt(rng['endB'][1])}%</span>입니다.</p>
 </div>
 <div class="grid2">
  <div class="sheet">
   <div class="tbl-wrap"><table id="sweep">
    <caption><h2>뒤에서부터 몇 열이 앉으면</h2><span class="small">2층 관객 가운데 뒤쪽 몇 열만 앉고 나머지는 섰을 때, 같은 휠체어석에서 보이는 무대 비율. 눈높이 <span id="sweep-eye">1.2</span>m. {src_3d}</span></caption>
    <thead><tr><th scope="col">앉은 열</th>{''.join(f'<th scope="col" class="num">{t}</th>' for _, t, _ in STAGES)}</tr></thead>
    <tbody>{sweep_rows}</tbody></table></div>
   <div style="margin-top:var(--space-md)"><p class="ctl-label" aria-hidden="true">휠체어 눈높이</p>{seg('a-eye', [('1.1', '1.1m'), ('1.2', '1.2m'), ('1.3', '1.3m')], '1.2', '휠체어 눈높이')}</div>
  </div>
  <aside class="well" aria-labelledby="h-arrive">
   <h2 id="h-arrive">공연일에 도착하기</h2>
   <dl class="facts">
    <div><dt>가까운 입구와 주차장</dt><dd>동2문과 북2문, 주차장 P5(181대). <a href="https://www.ksponco.or.kr/olympicpark/menu.es?mid=a20301030800">공연장 안내 보기</a></dd></div>
    <div><dt>행사일 오후 3~4시</dt><dd>2024년 7월 입출차 기록에서 행사일 이 시간 입차는 시간당 <span class="num">{round(ev15)}</span>대로, 다른 날의 <span class="num">{ev15 / ot15:.1f}</span>배였습니다.</dd></div>
    <div><dt>P5 만차</dt><dd>주차장 혼잡도 기록({cg['from'][:7]}~{cg['to'][:7]})에서 P5 만차는 <span class="num">{zf['P5']}</span>건으로 {zone_rank}번째로 많았습니다. 만차 기록 <span class="num">{full_n}</span>건 중 <span class="num">{aft}</span>건이 오후 1~3시입니다.</dd></div>
    <div><dt>휠체어 이용자</dt><dd>주차장마다 장애인 이용구역 안내문이 있고, 장애인 차량 주차요금은 50% 할인됩니다. 공연 직전에는 1시간쯤 여유를 두라고 기관이 안내합니다.</dd></div>
   </dl>
   <p class="small" style="margin-top:var(--space-sm)">출처: 한국체육산업개발 입출차정보 2024-07(15138735), 주차장 혼잡도(15164156), 자주 묻는 질문(15089962), 올림픽공원 공연장 시설 안내</p>
  </aside>
 </div>
</section>'''

# ---------- 화면 B ----------
list_rows = ''.join(f'<tr data-ang="{p["ang"]}"{MK if p["ang"] == 84 else ""}><th scope="row">{p["label"]}</th><td class="num">{fmt(p["res"]["endB"]["sit"])}%</td>'
                    + ''.join(f'<td class="num">{fmt(p["res"][k]["stand"])}%</td>' for k, _, _ in STAGES)
                    + f'<td><a href="#/access/list?pos={p["ang"]}">그림 보기<span class="visually-hidden">, {p["label"]}</span></a></td></tr>' for p in A['positions'])
screen_b = f'''
<section class="screen" id="screen-list" data-title="휠체어석 위치별" aria-labelledby="h-list">
 <div class="head">
  <div><h1 id="h-list">휠체어석 위치별로 보기</h1>
  <p>C블록 뒤 휠체어석 단을 일곱 지점으로 나눴습니다. 점을 고르면 그 자리에서 본 무대가 나옵니다.</p></div>
  <div class="tools"><div><p class="ctl-label" aria-hidden="true">무대 형태</p>{seg('b-stage', stage_items, 'endB', '무대 형태')}</div></div>
 </div>
 <div class="grid2" style="margin-top:0">
  <div class="sheet">
   <div class="pair">
    <figure class="view"><img id="b-img-sit" src="img/access/w84_endB_sit.webp" width="960" height="600" alt="">
     <figcaption><span class="view__what">앞 관객이 앉았을 때</span><span class="fig" id="b-fig-sit">{fmt(v0['sit'])}<small>%</small></span></figcaption></figure>
    <figure class="view"><img id="b-img-stand" src="img/access/w84_endB_stand.webp" width="960" height="600" alt="">
     <figcaption><span class="view__what">앞 관객이 일어섰을 때</span><span class="fig fig--hit" id="b-fig-stand">{fmt(v0['stand'])}<small>%</small></span></figcaption></figure>
   </div>
   <p class="note" aria-live="polite">지금 보는 지점: <span id="b-where">{main['label']}</span></p>
  </div>
  <div>
   <div class="plan">{plan_svg(False, 'endB', wc=True)}{pins()}</div>
   <p class="small">굵은 선이 휠체어석 단, 점이 계산 지점입니다. 위가 C블록입니다.</p>
  </div>
 </div>
 <div class="sheet" style="margin-top:var(--space-xl)"><div class="tbl-wrap"><table id="list-table">
  <caption><h2>지점별 보이는 비율</h2><span class="small">앉음은 엔드 B 무대 기준, 나머지 세 열은 앞 관객이 모두 일어섰을 때. 눈높이 1.2m. {src_3d}</span></caption>
  <thead><tr><th scope="col">지점</th><th scope="col" class="num">앉음</th>{''.join(f'<th scope="col" class="num">섬, {t}</th>' for _, t, _ in STAGES)}<th scope="col">그림</th></tr></thead>
  <tbody>{list_rows}</tbody></table></div></div>
</section>'''

# ---------- 화면 C ----------
seat_rows = ''.join(f'<tr><th scope="row"><a href="#/view?sec={k}">{k}구역</a></th><td>{secs[k]["floor"]}층 {secs[k]["block"]}블록</td><td class="num">{secs[k]["n"]}</td><td class="num" data-k="1" data-sec="{k}">{fmt(mp[k]["endB"])}%</td></tr>'
                    for k in sorted(secs, key=int))
screen_c = f'''
<section class="screen" id="screen-seat" data-title="좌석 찾기" aria-labelledby="h-seat">
 <div class="head">
  <div><h1 id="h-seat">내 좌석에서 보기</h1>
  <p>구역과 열을 넣거나 평면도에서 구역을 고르세요. 색은 모두 일어섰을 때 그 구역 가운데 열에서 보이는 무대 비율입니다.</p></div>
  <div class="tools">
   <div class="search"><label for="seat-q" class="ctl-label">구역과 열</label>
    <input id="seat-q" name="seat" type="text" inputmode="text" autocomplete="off" role="combobox" aria-expanded="false" aria-controls="seat-opts" aria-autocomplete="list" aria-describedby="seat-help" placeholder="8구역 12열">
    <ul id="seat-opts" role="listbox" aria-label="찾은 자리" hidden></ul>
    <p id="seat-help" class="small help" aria-live="polite">예: 8구역 12열</p></div>
   <div><p class="ctl-label" aria-hidden="true">무대 형태</p>{seg('c-stage', stage_items, 'endB', '무대 형태')}</div>
  </div>
 </div>
 <div class="grid2" style="margin-top:0">
  <div class="sheet">
   <div class="plan" id="plan-seat">{plan_svg(True, 'endB')}</div>
   <ul class="legend" aria-label="색 범례, 모두 일어섰을 때 보이는 무대 비율"><li><i class="m0"></i>75% 이상</li><li><i class="m1"></i>50~75%</li><li><i class="m2"></i>25~50%</li><li><i class="m3"></i>10~25%</li><li><i class="m4"></i>10% 미만</li></ul>
   <p class="small">지금 무대: <span id="c-stage-name">엔드 무대(B블록 쪽)</span>. 위가 C블록, 오른쪽이 D블록입니다. 플로어석은 계산에 넣지 않았습니다.</p>
  </div>
  <div>
   <div id="c-rows" hidden><h2 id="c-rows-head">열 고르기</h2><div class="rows" id="c-rows-list"></div></div>
   <details style="margin-top:var(--space-md)"><summary>구역별 표 보기({len(secs)}개 구역)</summary>
    <div class="tbl-wrap"><table id="seat-table"><caption class="small">모두 일어섰을 때 구역 가운데 열에서 보이는 무대 비율. {src_3d}</caption>
    <thead><tr><th scope="col">구역</th><th scope="col">위치</th><th scope="col" class="num">열 수</th><th scope="col" class="num">섬</th></tr></thead><tbody>{seat_rows}</tbody></table></div></details>
   <p class="small" style="margin-top:var(--space-md)">기관 공연 포스터 자료에 실린 이 공연장 공연 {dome_n}건 가운데 {dk.get('콘서트', 0)}건이 콘서트입니다(제목으로 나눈 값).</p>
  </div>
 </div>
</section>'''

# ---------- 화면 D ----------
crowd_items = [('sit', '모두 앉음'), ('stand', '모두 섬'), ('alone', '나만 앉음')]
screen_d = f'''
<section class="screen" id="screen-view" data-title="시야 보기" aria-labelledby="v-title">
 <div class="head">
  <div><h1 id="v-title">8구역 11열에서 본 무대</h1><p id="v-sub">2층 C블록</p></div>
  <div class="tools">
   <div><p class="ctl-label" aria-hidden="true">무대 형태</p>{seg('v-stage', stage_items, 'endB', '무대 형태')}</div>
   <div><p class="ctl-label" aria-hidden="true">관객</p>{seg('v-crowd', crowd_items, 'stand', '관객')}</div>
  </div>
 </div>
 <div class="sheet">
  <div id="v-3d-box" class="stagebox"><img id="v-img" src="img/view/s8_endB_stand.webp" width="640" height="400" alt="" style="width:100%;aspect-ratio:16/10;object-fit:cover;outline:var(--rule-hair) solid var(--color-rule-2);outline-offset:-1px"></div>
  <p class="small" id="v-img-note">그림은 이 구역 가운데 열 가운데 자리에서 본 모습입니다.</p>
  <div class="three-figs">
   <div><p class="view__what">모두 앉았을 때</p><p class="fig" id="v-fig-sit">-</p></div>
   <div class="is-on"><p class="view__what">모두 일어섰을 때</p><p class="fig fig--hit" id="v-fig-stand">-</p></div>
   <div><p class="view__what">남들은 서고 나만 앉았을 때</p><p class="fig" id="v-fig-alone">-</p></div>
  </div>
  <p class="note" id="v-state" aria-live="polite">자바스크립트를 켜면 고른 자리의 값이 나옵니다.</p>
  <div class="actions" style="margin-top:var(--space-md)"><button type="button" class="btn" id="v-3d">3D 모델 받기(약 10MB)</button></div>
  <p class="small status" id="v-3d-status" aria-live="polite"></p>
 </div>
 <section class="sheet mine" aria-labelledby="h-mine">
  <h2 id="h-mine">내 키로 다시 계산</h2>
  <p>공연에서는 앞사람이 서면 보통 나도 같이 섭니다. 내 키와 자세, 앞사람들 키와 자세를 넣으면 브라우저가 이 자리에서 보이는 무대를 다시 셉니다. 처음 계산할 때 3D 모델(약 10MB)을 받습니다.</p>
  <form id="mine" class="mine__form" novalidate>
   <div class="field"><label for="m-h" class="field__label">내 키</label>
    <div class="field__row"><input id="m-h" class="input" type="number" inputmode="numeric" min="130" max="210" step="1" value="{round(BODY['H_default'] * 100)}" aria-describedby="m-h-help" required><span class="field__unit">cm</span></div>
    <p class="field__help" id="m-h-help">130~210cm. 처음 값 {round(BODY['H_default'] * 100)}cm는 사이즈코리아 8차 조사 성인 평균 키(남 {BODY['H_male'] * 100:.1f}cm, 여 {BODY['H_female'] * 100:.1f}cm)의 가운데입니다.</p></div>
   <div class="field"><p class="field__label" id="m-pose-l">내 자세</p>{seg('m-pose', [('stand', '섬'), ('sit', '앉음'), ('wc', '휠체어')], 'stand', '내 자세')}
    <p class="field__help">휠체어를 고르면 2층 C블록 뒤 휠체어석(8구역 뒤 지점)에서 셉니다.</p></div>
   <div class="field"><label for="m-fh" class="field__label">앞사람들 키 <output id="m-fh-out" for="m-fh" class="num">{round(BODY['H_default'] * 100)}cm</output></label>
    {seg('m-fp', [(str(round(BODY['presets']['small'] * 100)), '작은 편'), (str(round(BODY['presets']['avg'] * 100)), '평균'), (str(round(BODY['presets']['tall'] * 100)), '큰 편')], str(round(BODY['presets']['avg'] * 100)), '앞사람들 키 빠른 선택')}
    <input id="m-fh" class="range" type="range" min="150" max="190" step="1" value="{round(BODY['H_default'] * 100)}" aria-valuetext="{round(BODY['H_default'] * 100)}cm" aria-describedby="m-fh-help">
    <p class="field__help" id="m-fh-help">작은 편 {round(BODY['presets']['small'] * 100)}cm는 여성 평균, 큰 편 {round(BODY['presets']['tall'] * 100)}cm는 남성 평균보다 조금 큰 키입니다.</p></div>
   <div class="field"><p class="field__label">앞사람들 자세</p>{seg('m-fpose', [('stand', '섬'), ('sit', '앉음')], 'stand', '앞사람들 자세')}</div>
   <div class="actions"><button type="submit" class="btn btn--primary" id="m-go">이 조건으로 계산</button></div>
  </form>
  <p class="note" id="m-out" aria-live="polite"></p>
  <p class="small">키를 머리·눈 높이로 바꾸는 식: 선 눈높이 = 키×{BODY['r_eye_stand']}+신발 {BODY['shoe'] * 100:.0f}cm, 앉은 눈높이 = 좌석 {BODY['seat']}m+키×{BODY['r_sit_eye']}, 앉은 머리 = 좌석+키×{BODY['r_sit_height']}, 휠체어 눈높이 = 휠체어 좌면 {BODY['wc_seat']}m+키×{BODY['r_sit_eye']}×{BODY['r_wc_eye']}. <a href="#/method">계산 방법</a></p>
 </section>
 <div class="grid2">
  <div class="sheet"><h2>이 구역의 열별 값</h2><p class="small">굵은 선은 모두 일어섰을 때, 점선은 나만 앉았을 때입니다. 무대가 화면에서 차지하는 크기는 <span id="v-size" class="num">-</span>입니다.</p><div id="v-chart"></div>
   <p class="ctl-label" style="margin-top:var(--space-md)">열 고르기</p><div class="rows" id="v-rows"></div></div>
  <div class="sheet"><div class="tbl-wrap"><table id="v-table"><caption class="small">열마다 가운데 자리에서 계산. {src_3d}</caption>
   <thead><tr><th scope="col">열</th><th scope="col" class="num">앉음</th><th scope="col" class="num">섬</th><th scope="col" class="num">나만 앉음</th></tr></thead><tbody></tbody></table></div></div>
 </div>
</section>'''

# ---------- 화면 E ----------
recent = [r for r in G['recent'] if r['date'] >= '2026-01-01'][:6]
screen_e = f'''
<section class="screen" id="screen-method" data-title="계산 방법" aria-labelledby="h-method">
 <div class="prose">
  <h1 id="h-method">계산 방법</h1>
  <p>한국체육산업개발이 공개한 KSPO DOME 3D 모델(DAE, 475MB, 인치 단위)을 미터로 바꾸고, 모델 안의 의자 14,474개를 찾아 구역과 열을 붙였습니다. 기관 누리집의 구역별 좌석 수와 대조하면 2층 22개 구역은 모두 같고, 3층은 30개 중 17개가 3% 안에서 맞습니다.</p>
  <p>의자마다 사람 크기 상자를 세웠습니다. 머리 꼭대기 높이는 키 166cm(사이즈코리아 8차 성인 평균) 기준으로 앉으면 바닥에서 1.32m, 서면 1.68m입니다. 화면 '내 키로 다시 계산'에서는 키를 바꿔 다시 셉니다. 자리에서 무대 쪽으로 광선을 쏴서, 관객이 없을 때 보이는 무대 면적 가운데 관객이 있을 때도 보이는 몫을 셉니다. 이 값이 화면의 비율입니다.</p>
  <h2>가정</h2>
  <div class="tbl-wrap"><table><thead><tr><th scope="col">항목</th><th scope="col">값</th></tr></thead><tbody>
   <tr><th scope="row">눈높이</th><td>앉은 관객 1.20m, 선 관객 1.56m(키 166cm 환산), 휠체어 1.2m(1.1m와 1.3m도 계산)</td></tr>
   <tr><th scope="row">키 환산</th><td>사이즈코리아 8차 한국인 인체치수조사(국가기술표준원, 2020~2021년, 20~69세 6,839명)의 성별·연령별 표준 인체치수에서 눈높이, 앉은키, 앉은눈높이를 평균 키(남 172.5cm, 여 159.6cm)로 나눈 비율: 선 눈높이 0.926, 앉은키 0.535, 앉은눈높이 0.465. 관람석 좌면 0.43m, 신발 2cm, 휠체어 좌면 0.48m는 추정. 휠체어 이용자의 앉은눈높이는 비장애인의 0.90배(국가기술표준원 2024년 척수손상 장애인 338명 조사, 남 72.3cm·여 65.5cm)</td></tr>
   <tr><th scope="row">사람 상자</th><td>몸통 폭 0.45m, 머리 0.22m. 선 사람은 0.25m 앞으로</td></tr>
   <tr><th scope="row">무대</th><td>엔드 18×10m, 센터 12×12m, 높이 3.8m(단과 공연자). 실제 공연 무대 도면이 아닌 예시 무대</td></tr>
   <tr><th scope="row">첫 화면 그림</th><td>숫자와 같은 자리·같은 규칙으로 사람 모양(앉음·섬·팔 든 자세, 직접 만든 로우폴리)을 다시 그린 장면입니다. 사람 모양으로 무대 픽셀을 다시 세면 모두 앉음 100%, 앞 세 줄 앉음 76%, 모두 섬 1%로 상자 계산과 최대 10%p 차이가 났고, 표의 숫자는 상자 계산 값을 씁니다</td></tr>
   <tr><th scope="row">넣지 않은 것</th><td>플로어 관객, 무대 조형물과 LED 화면, 사람의 움직임. 실제로는 더 가려질 수 있습니다</td></tr>
  </tbody></table></div>
  <h2>쓴 기관 데이터</h2>
  <div class="tbl-wrap"><table><thead><tr><th scope="col">데이터</th><th scope="col">쓰는 곳</th></tr></thead><tbody>
   <tr><th scope="row">공연장 실감형 콘텐츠 KSPO DOME 3D 모델(15127487)</th><td>모든 비율과 그림, 의자 위치, 3D 보기</td></tr>
   <tr><th scope="row">KSPO DOME 시설 안내(누리집)</th><td>구역 번호와 좌석 수 대조, 가까운 입구와 주차장</td></tr>
   <tr><th scope="row">입출차정보 2024-07(15138735)</th><td>행사일 시간대별 입차</td></tr>
   <tr><th scope="row">주차장 혼잡도(15164156)</th><td>구역별 만차 기록과 시각</td></tr>
   <tr><th scope="row">자주 묻는 질문(15089962)</th><td>휠체어 이용자 주차, 요금 할인, 도착 여유 시간</td></tr>
   <tr><th scope="row">공연 포스터(15099006)</th><td>KSPO DOME 공연 {dome_n}건의 종류</td></tr>
   <tr><th scope="row">영문 공연정보(15149169)</th><td>최근 공연 일정(아래 표)</td></tr>
  </tbody></table></div>
  <h2>최근 공연 일정</h2>
  <div class="tbl-wrap"><table><caption class="small">영문 공연정보(15149169)의 최근 공연. 이 자료에는 공연장 구분이 없어 올림픽공원 전체 공연입니다. 무대 형태도 자료에 없어 화면은 엔드 B를 기본으로 씁니다.</caption>
   <thead><tr><th scope="col">공연</th><th scope="col" class="num">날짜</th></tr></thead><tbody>{''.join(f'<tr><th scope="row" lang="en">{E(r["title"])}</th><td class="num">{r["date"]}</td></tr>' for r in recent)}</tbody></table></div>
  <h2>한계</h2>
  <p>3D 모델은 설계 모델이라 시공된 실제 단 높이와 다를 수 있습니다. 3층 일부 구역(23, 45, 48, 49구역 등)은 모델의 의자 묶음과 누리집 좌석 수가 크게 달라 구역 번호가 어긋날 수 있습니다. 열 번호는 무대 쪽부터 센 단 순서이며 기관 표의 열 번호와 아직 대조하지 않았습니다.</p>
  <p>계산 도구는 저장소의 tools 폴더에 있고, 같은 3D 파일로 다시 돌리면 같은 숫자가 나옵니다.</p>
 </div>
</section>'''

page = f'''<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>모두의 시야 | KSPO DOME 휠체어석·좌석 시야 계산기</title>
<meta name="description" content="KSPO DOME 좌석에서 앞 관객이 일어서면 무대가 얼마나 가려지는지 기관 공개 3D 모델로 계산해 보여 줍니다.">
<link rel="icon" href="data:,">
<link rel="stylesheet" href="style.css">
<script type="importmap">{{"imports":{{"three":"./vendor/three.module.min.js"}}}}</script>
</head>
<body>
<a class="skip" href="#main">본문으로</a>
<header class="bar"><div class="container bar__in">
 <a class="mark" href="#/access" aria-label="모두의 시야, 처음 화면">모두의 시야 <span>KSPO DOME 시야 계산기</span></a>
 <nav aria-label="주 메뉴"><ul class="nav"><li><a href="#/access" aria-current="page">휠체어석 시야</a></li><li><a href="#/seat">좌석 찾기</a></li><li><a href="#/method">계산 방법</a></li></ul></nav>
</div></header>
<main id="main" class="container">
{screen_a}
{screen_b}
{screen_c}
{screen_d}
{screen_e}
</main>
<footer class="foot"><div class="container">
 <p>데이터 출처</p>
 <ul>
  <li>한국체육산업개발, 공연장 실감형 콘텐츠 KSPO DOME 3D 모델, 공공데이터포털 15127487, 파일 수정 2026-02-23</li>
  <li>한국체육산업개발, 입출차정보 2024-07(15138735), 주차장 혼잡도(15164156), 자주 묻는 질문(15089962), 공연 포스터(15099006), 영문 공연정보(15149169)</li>
  <li>올림픽공원 누리집 KSPO DOME 시설 안내, 2026-11-22 확인</li>
 </ul>
 <p>이 서비스는 2026 한국체육산업개발 공공데이터 활용 경진대회 응모작입니다. 계산 도구와 오류 제보는 소스 저장소에 둡니다.</p>
</div></footer>
<script>window.__HERO = {json.dumps([round(v, 1) for v in HERO_V])};</script>
<script type="application/json" id="site-data">{json.dumps(site_data, ensure_ascii=False, separators=(',', ':'))}</script>
<script src="app.js" defer></script>
</body>
</html>
'''
(SITE / 'index.html').write_text(page, encoding='utf-8')
print('index.html', len(page.encode('utf-8')) // 1024, 'KB')

# ---------- 글꼴 부분집합 ----------
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
text = page + (SITE / 'app.js').read_text(encoding='utf-8') + (SITE / 'viewer.js').read_text(encoding='utf-8')
chars = ''.join(sorted(set(text) | set('0123456789%~.,()·-:구역열층블록')))
(SITE / 'fonts').mkdir(exist_ok=True)
def sub(font, out):
    opt = subset.Options(); opt.flavor = 'woff2'; opt.layout_features = ['kern', 'liga', 'tnum']; opt.name_IDs = ['*']; opt.notdef_outline = True
    s_ = subset.Subsetter(opt); s_.populate(text=chars); s_.subset(font); font.flavor = 'woff2'; font.save(str(SITE / 'fonts' / out))
for w, nm in ((400, 'Regular'), (600, 'SemiBold'), (700, 'Bold')):
    sub(TTFont(str(ROOT / f'assets/fonts/Pretendard/Pretendard-{nm}.ttf')), f'pretendard-{w}.woff2')
print('fonts', {p.name: p.stat().st_size // 1024 for p in (SITE / 'fonts').glob('*.woff2')})
