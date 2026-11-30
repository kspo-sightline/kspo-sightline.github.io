# 09_agency_data.py — 기관 파일데이터 5종 → site/data/agency.json (화면 A 도착 안내, 화면 B 공연 목록, 화면 E 출처)
# 사용(run 폴더): py -3.10 -X utf8 tools/09_agency_data.py
# 입력 data/raw/: 15099006 공연 포스터 · 15149169 영문 공연정보 · 15138735 입출차 2024-07 · 15164156 주차장 혼잡도 · 15089962 FAQ
# 분류 규칙(공연 종류)은 제목 낱말로만 정한다 [추정 분류]. 무대 형태·스탠딩 여부는 원자료에 없다.
import csv, json, re, collections, datetime as dt, statistics as st, pathlib
RUN = pathlib.Path(__file__).resolve().parent.parent
RAW = RUN / 'data/raw'
def rd(name):
    return list(csv.reader(open(RAW / name, encoding='cp949', errors='replace', newline='')))

CONCERT = re.compile(r'concert|tour|콘서트|내한|live|festival|페스티벌|fan ?con|팬콘|팬미팅|fanmeeting|encore|앙코르|world|월드|in seoul|show', re.I)
SPORT = re.compile(r'badminton|배드민턴|ufc|경기|championship|챔피언|open|리그|league|대회|볼링|태권|체조|wrestling|복싱', re.I)
def kind(t):
    if SPORT.search(t) and not re.search(r'concert|콘서트', t, re.I): return '경기·대회'
    if CONCERT.search(t): return '콘서트'
    return '그 밖의 공연'

# 1) 공연 포스터(15099006): 공연장소가 KSPO DOME(옛 체조경기장)인 행
pos = rd('15099006.bin')
dome = []
for r in pos[1:]:
    place = r[4]
    if not re.search(r'kspo|체조', place, re.I): continue
    y = re.search(r'(20\d\d|19\d\d)', r[3] or '')
    dome.append({'title': r[2].strip(), 'year': int(y.group(1)) if y else None, 'artist': r[5].strip(), 'kind': kind(r[2])})
dome.sort(key=lambda x: (x['year'] or 0), reverse=True)
poster_ref = pos[1][8] if len(pos) > 1 else ''

# 2) 영문 공연정보(15149169): 올림픽공원 공연, 공연장 구분 열 없음 → 제목에 KSPO DOME이 있으면 표시
en = rd('15149169.bin')
recent = []
for r in en[1:]:
    t = re.sub(r'&#x27;', "'", r[1]).strip(); d = r[5].strip()
    if not d: continue
    recent.append({'title': t, 'date': d, 'kind': kind(t), 'dome_in_title': bool(re.search(r'kspo', t, re.I))})
recent.sort(key=lambda x: x['date'], reverse=True)
kinds_en = collections.Counter(x['kind'] for x in recent)
kinds_dome = collections.Counter(x['kind'] for x in dome)

# 3) 입출차 2024-07(15138735): 행사일(일 최대 동시 주차가 중앙값의 1.3배 이상, 05와 같은 정의)의 시간대별 입차
rows = []
with open(RAW / '15138735.bin', encoding='cp949', newline='') as f:
    rr = csv.reader(f); next(rr)
    for x in rr:
        a = dt.datetime.strptime(x[1].strip(), '%Y-%m-%d %H:%M'); b = dt.datetime.strptime(x[2].strip(), '%Y-%m-%d %H:%M')
        rows.append((a, (b - a).total_seconds() / 60))
days = sorted({a.date() for a, _ in rows})
peak = {}
for d in days:
    diff = [0] * (24 * 60 + 2)
    for a, m in rows:
        if a.date() != d: continue
        s = a.hour * 60 + a.minute; e = min(int(s + max(m, 0)), 24 * 60)
        diff[s] += 1; diff[e] -= 1
    cur = mx = 0
    for v in diff: cur += v; mx = max(mx, cur)
    peak[d] = mx
med = st.median(peak.values())
ev = [d for d in days if peak[d] >= 1.3 * med]
hours_ev = collections.Counter(a.hour for a, m in rows if a.date() in ev and m > 10)
hours_no = collections.Counter(a.hour for a, m in rows if a.date() not in ev and m > 10)
stay_ev = [m for a, m in rows if a.date() in ev and m > 10 and 15 <= a.hour <= 19]
arrive = {
    'event_days': [str(d) for d in ev], 'n_days': len(days), 'median_peak': med,
    'hour_event_avg': {h: round(hours_ev[h] / max(len(ev), 1)) for h in range(6, 24)},
    'hour_other_avg': {h: round(hours_no[h] / max(len(days) - len(ev), 1)) for h in range(6, 24)},
    'stay_median_min_15_19': round(st.median(stay_ev)) if stay_ev else None,
}

# 4) 주차장 혼잡도(15164156): 구역별 만차 기록 수와 만차가 기록된 시각
cg = rd('15164156.bin')
full = [r for r in cg[1:] if r[3].strip() == '만차']
zone_full = collections.Counter(r[2].strip() for r in full)
hour_full = collections.Counter(int(r[5].strip()[:2]) for r in full if r[5].strip()[:2].isdigit())
dates = sorted(r[4].strip() for r in cg[1:] if r[4].strip())
cong = {'n': len(cg) - 1, 'from': dates[0] if dates else '', 'to': dates[-1] if dates else '',
        'zone_full': dict(zone_full.most_common()), 'hour_full': {h: hour_full[h] for h in range(24)}}

# 5) FAQ(15089962): 공연 관람·주차·휠체어 관련 답 원문
faq = rd('15089962.bin')
pick = ['휠체어 이용자 주차구역', '주차 예상 소요 시간', '주차장 이용 및 요금', '주차 후 공연장까지']
faqs = []
for r in faq[1:]:
    for p in pick:
        if p in r[3]:
            faqs.append({'q': r[3].strip(), 'a': r[4].strip(), 'date': r[5].strip()})
out = {
    'dome_events': dome, 'dome_kinds': dict(kinds_dome), 'poster_ref_date': poster_ref,
    'recent': recent[:40], 'recent_kinds': dict(kinds_en), 'recent_n': len(recent),
    'arrive': arrive, 'congestion': cong, 'faq': faqs,
}
p = RUN / 'site/data/agency.json'; p.parent.mkdir(parents=True, exist_ok=True)
p.write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding='utf-8')
print('dome', len(dome), dict(kinds_dome), '| recent', len(recent), dict(kinds_en))
print('event days', ev, 'median peak', med)
print('hour ev', arrive['hour_event_avg']); print('hour other', arrive['hour_other_avg']); print('stay', arrive['stay_median_min_15_19'])
print('cong', cong['from'], cong['to'], cong['zone_full']); print('hour full', {h: v for h, v in cong['hour_full'].items() if v})
print('faq', [f['q'] for f in faqs])
