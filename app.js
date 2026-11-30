// 좌석 시야 계산기 — 화면 전환과 조작. 화면 A~E의 글과 표는 index.html에 이미 있고, 이 파일은 바꾸기만 한다.
(() => {
  'use strict';
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  document.documentElement.classList.add('js');
  const D = JSON.parse($('#site-data').textContent);
  const STAGE_NAME = { endB: '엔드 무대(B블록 쪽)', endD: '엔드 무대(D블록 쪽)', center: '센터 무대' };
  const CROWD_NAME = { sit: '앞 관객이 앉았을 때', stand: '모두 일어섰을 때', alone: '나만 앉았을 때' };
  const fmt = (v) => (v >= 99.5 ? '100' : v < 1 && v > 0 ? '<1' : String(Math.round(v)));
  let views = null;
  const loadViews = () => views ? Promise.resolve(views) : fetch('data/views.json').then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); }).then((j) => (views = j));

  // ---------- 경로 ----------
  function parse() {
    const h = location.hash.replace(/^#/, '') || '/access';
    const [path, q] = h.split('?');
    return { path, q: new URLSearchParams(q || '') };
  }
  const SCREENS = { '/access': 'screen-access', '/access/list': 'screen-list', '/seat': 'screen-seat', '/view': 'screen-view', '/brief': 'screen-brief', '/method': 'screen-method' };
  const NAV = { '/access': '/access', '/access/list': '/access', '/seat': '/seat', '/view': '/seat', '/brief': '/brief', '/method': '/method' };
  let lastPath = null;
  function route() {
    const { path, q } = parse();
    const id = SCREENS[path] || 'screen-access';
    $$('.screen').forEach((s) => s.classList.toggle('is-active', s.id === id));
    $$('.nav a').forEach((a) => { if (a.getAttribute('href') === '#' + (NAV[path] || '/access')) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); });
    const scr = document.getElementById(id);
    document.title = scr.dataset.title + ' | 모두의 시야';
    if (id === 'screen-access') setAccess(q.get('stage') || accessStage(), q.get('eye'));
    if (id === 'screen-list') setList(+(q.get('pos') || 84), q.get('stage') || listStage());
    if (id === 'screen-seat') setSeat(q.get('stage') || seatStage(), q.get('sec'));
    if (id === 'screen-view') setView(q);
    if (id === 'screen-brief') setBrief(q.get('stage') || briefStage());
    if (lastPath !== null && lastPath !== path) { const h1 = scr.querySelector('h1'); if (h1) { h1.tabIndex = -1; h1.focus({ preventScroll: true }); } window.scrollTo(0, 0); }
    lastPath = path;
  }
  const go = (path, params) => { const s = new URLSearchParams(params).toString(); const h = '#' + path + (s ? '?' + s : ''); if (location.hash !== h) history.replaceState(null, '', h); };

  // ---------- 화면 A ----------
  // 휠체어석 7지점 × 무대 3종: 3D 보기와 같은 잉크 그림(tools/32_access_stills.mjs). AI 사진은 첫 화면 한 곳에만 쓴다
  const accImg = (ang, stage, k) => `img/access/w${ang}_${stage}_${k}.webp`;
  const accessStage = () => ($('input[name="a-stage"]:checked') || {}).value || 'endB';
  function setAccess(stage, eye) {
    if (!D.access.stages[stage]) stage = 'endB';
    const r = $(`input[name="a-stage"][value="${stage}"]`); if (r) r.checked = true;
    const p = D.access.main; const v = p.res[stage];
    const im1 = $('#a-img-sit'), im2 = $('#a-img-stand');
    im1.src = accImg(p.ang, stage, 'sit'); im2.src = accImg(p.ang, stage, 'stand');
    im1.alt = `${p.label} 휠체어석에서 ${STAGE_NAME[stage]}를 본 모습. 앞 관객이 앉아 무대의 ${fmt(v.sit)}%가 보임`;
    im2.alt = `${p.label} 휠체어석에서 ${STAGE_NAME[stage]}를 본 모습. 앞 관객이 일어서서 무대의 ${fmt(v.stand)}%만 보임`;
    $('#a-fig-sit').innerHTML = `${fmt(v.sit)}<small>%</small>`; $('#a-fig-stand').innerHTML = `${fmt(v.stand)}<small>%</small>`;
    const rg = D.access.range[stage]; $('#a-range').textContent = `${fmt(rg[0])}~${fmt(rg[1])}%`;
    if (eye) { const b = $(`input[name="a-eye"][value="${eye}"]`); if (b) b.checked = true; }
    fillSweep();
  }
  function fillSweep() {
    const stage = accessStage(); const eye = ($('input[name="a-eye"]:checked') || {}).value || '1.2';
    const sw = D.access.sweep[eye];
    let marked = false;
    $$('#sweep tbody tr').forEach((tr) => {
      const n = tr.dataset.n;
      ['endB', 'endD', 'center'].forEach((k) => { const td = tr.querySelector(`[data-k="${k}"]`); td.textContent = fmt(sw[k][n]) + '%'; td.classList.toggle('col-on', k === stage); });
      const hit = !marked && sw[stage][n] >= 50; if (hit) marked = true;
      tr.classList.toggle('is-mark', hit);
      const w = tr.querySelector('.mark-word'); if (w) w.hidden = !hit;
    });
    $('#sweep-eye').textContent = eye;
  }
  $$('input[name="a-stage"]').forEach((i) => i.addEventListener('change', () => { go('/access', { stage: i.value }); setAccess(i.value); }));
  $$('input[name="a-eye"]').forEach((i) => i.addEventListener('change', fillSweep));

  // ---------- 화면 B ----------
  const listStage = () => ($('input[name="b-stage"]:checked') || {}).value || 'endB';
  function setList(ang, stage) {
    const p = D.access.positions.find((x) => x.ang === ang) || D.access.main;
    if (!STAGE_NAME[stage]) stage = 'endB';
    const r = $(`input[name="b-stage"][value="${stage}"]`); if (r) r.checked = true;
    $$('.pin').forEach((b) => b.setAttribute('aria-pressed', String(+b.dataset.ang === p.ang)));
    $$('#list-table tbody tr').forEach((tr) => tr.classList.toggle('is-mark', +tr.dataset.ang === p.ang));
    $('#b-where').textContent = p.spot || p.label;
    const v = p.res[stage];
    $('#b-img-sit').src = accImg(p.ang, stage, 'sit'); $('#b-img-stand').src = accImg(p.ang, stage, 'stand');
    $('#b-img-sit').alt = `${p.label} 휠체어석에서 ${STAGE_NAME[stage]}를 본 모습. 앞 관객이 앉아 무대의 ${fmt(v.sit)}%가 보임`;
    $('#b-img-stand').alt = `${p.label} 휠체어석에서 ${STAGE_NAME[stage]}를 본 모습. 앞 관객이 일어서서 무대의 ${fmt(v.stand)}%만 보임`;
    $('#b-fig-sit').innerHTML = `${fmt(v.sit)}<small>%</small>`; $('#b-fig-stand').innerHTML = `${fmt(v.stand)}<small>%</small>`;
  }
  $$('.pin').forEach((b) => b.addEventListener('click', () => { go('/access/list', { pos: b.dataset.ang, stage: listStage() }); setList(+b.dataset.ang, listStage()); }));
  $$('input[name="b-stage"]').forEach((i) => i.addEventListener('change', () => { const a = +($('.pin[aria-pressed="true"]') || { dataset: { ang: 84 } }).dataset.ang; go('/access/list', { pos: a, stage: i.value }); setList(a, i.value); }));

  // ---------- 주관사용 한 장: 무대 형태별 글은 index.html에 있고 고른 것만 보인다 ----------
  const briefStage = () => ($('input[name="d-stage"]:checked') || {}).value || 'endB';
  function setBrief(stage) {
    if (!STAGE_NAME[stage]) stage = 'endB';
    const r = $(`input[name="d-stage"][value="${stage}"]`); if (r) r.checked = true;
    $$('.brief').forEach((a) => { a.hidden = a.dataset.stage !== stage; });
  }
  $$('input[name="d-stage"]').forEach((i) => i.addEventListener('change', () => { go('/brief', { stage: i.value }); setBrief(i.value); }));
  const pb = $('#d-print'); if (pb) pb.addEventListener('click', () => window.print());

  // ---------- 화면 C ----------
  const seatStage = () => ($('input[name="c-stage"]:checked') || {}).value || 'endB';
  const bin = (v) => (v >= 75 ? 0 : v >= 50 ? 1 : v >= 25 ? 2 : v >= 10 ? 3 : 4);
  const behind = (sec, stage) => (D.sections[sec].behind || []).includes(stage);   // 엔드 무대 뒤 블록(엔드 B면 B블록, 엔드 D면 D블록): 보통 팔지 않는 자리라 색·중앙값에서 뺀다
  function setSeat(stage, sec) {
    if (!STAGE_NAME[stage]) stage = 'endB';
    const r = $(`input[name="c-stage"][value="${stage}"]`); if (r) r.checked = true;
    $$('#plan-seat a.sec').forEach((a) => {
      const v = D.map[a.dataset.sec][stage]; const b = bin(v); const bh = behind(a.dataset.sec, stage);
      const p = a.querySelector('path'); p.setAttribute('class', bh ? 'mx' : 'm' + b); a.classList.toggle('dark', !bh && b >= 3);
      a.setAttribute('aria-label', bh ? `${a.dataset.sec}구역, 이 무대에서는 무대 뒤라 계산에서 뺌` : `${a.dataset.sec}구역, 모두 일어서면 가운데 열에서 무대의 ${fmt(v)}%가 보임`);
      a.setAttribute('href', `#/view?sec=${a.dataset.sec}&stage=${stage}`);
    });
    $$('#seat-table td[data-k]').forEach((td) => { const v = D.map[td.dataset.sec][stage]; td.textContent = behind(td.dataset.sec, stage) ? '무대 뒤' : fmt(v) + '%'; });
    const md = $('#c-median'); if (md) md.textContent = fmt(D.median[stage]) + '%';
    $('#c-stage-name').textContent = STAGE_NAME[stage];
    if (sec) pickSection(sec, stage);
  }
  $$('input[name="c-stage"]').forEach((i) => i.addEventListener('change', () => { go('/seat', { stage: i.value }); setSeat(i.value); }));
  function pickSection(sec, stage) {
    const s = D.sections[sec]; if (!s) return;
    $$('#plan-seat a.sec').forEach((a) => a.setAttribute('aria-current', String(a.dataset.sec === String(sec))));
    const box = $('#c-rows'); box.hidden = false;
    $('#c-rows-head').textContent = `${sec}구역(${s.floor}층 ${s.block}블록) 열 고르기`;
    $('#c-rows-list').innerHTML = Array.from({ length: s.n }, (_, i) => `<a href="#/view?sec=${sec}&row=${i + 1}&stage=${stage}">${i + 1}</a>`).join('');
  }
  // 검색: "8구역 11열", "8 11", "8-11"
  const inp = $('#seat-q'), lb = $('#seat-opts'), help = $('#seat-help');
  let opts = [], act = -1;
  function parseQ(v) { const m = v.match(/(\d{1,2})\D*(?:구역)?\D*(\d{1,2})?/); if (!m) return null; return { sec: m[1], row: m[2] }; }
  function render() {
    const q = parseQ(inp.value.trim()); opts = []; act = -1;
    if (q && D.sections[q.sec]) {
      const s = D.sections[q.sec];
      if (q.row) { if (+q.row >= 1 && +q.row <= s.n) opts.push({ sec: q.sec, row: q.row }); }
      else for (let i = 1; i <= Math.min(s.n, 6); i++) opts.push({ sec: q.sec, row: String(i) });
    }
    lb.innerHTML = opts.map((o, i) => `<li role="option" id="opt-${i}" aria-selected="false" data-i="${i}">${o.sec}구역 ${o.row}열 <span class="small">&nbsp;${D.sections[o.sec].floor}층 ${D.sections[o.sec].block}블록</span></li>`).join('');
    lb.hidden = !opts.length; inp.setAttribute('aria-expanded', String(!!opts.length)); inp.removeAttribute('aria-activedescendant');
    help.classList.toggle('err', !!inp.value.trim() && !opts.length);
    help.textContent = !inp.value.trim() ? '예: 8구역 11열' : opts.length ? `${opts.length}개 찾음. 아래 화살표로 고르고 Enter` : '찾는 자리가 없습니다. 구역 1~52, 열은 구역마다 다릅니다';
  }
  function choose(i) { const o = opts[i]; if (!o) return; lb.hidden = true; inp.setAttribute('aria-expanded', 'false'); location.hash = `#/view?sec=${o.sec}&row=${o.row}&stage=${seatStage()}`; }
  if (inp) {
    inp.addEventListener('input', render);
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { if (!opts.length) return; e.preventDefault(); act = (act + (e.key === 'ArrowDown' ? 1 : -1) + opts.length) % opts.length; $$('[role="option"]', lb).forEach((li, i) => li.setAttribute('aria-selected', String(i === act))); inp.setAttribute('aria-activedescendant', 'opt-' + act); }
      else if (e.key === 'Enter') { e.preventDefault(); choose(act >= 0 ? act : 0); }
      else if (e.key === 'Escape') { lb.hidden = true; inp.setAttribute('aria-expanded', 'false'); }
    });
    lb.addEventListener('click', (e) => { const li = e.target.closest('[role="option"]'); if (li) choose(+li.dataset.i); });
  }

  // ---------- 화면 D: 좌석 1인칭 3D(판 3). 조건(내 자세·키, 앞사람 자세·키, 자리)을 바꾸면 그림과 숫자가 바로 바뀐다 ----------
  let cur = null;
  const POSE = { stand: '서서', sit: '앉아서', wc: '휠체어에서' };
  const val = (n) => ($(`input[name="${n}"]:checked`) || {}).value;
  const crowdOf = (me, fr) => (me === 'stand' && fr === 'stand' ? 'stand' : me === 'sit' && fr === 'sit' ? 'sit' : me === 'sit' && fr === 'stand' ? 'alone' : null);
  function cond() {
    const me = val('m-pose') || 'stand', fr = val('m-fpose') || 'stand';
    const c = me === 'wc' ? { wc: D.access.main.ang, floor: D.access.main.floor, stage: cur.stage } : { sec: cur.sec, row: cur.row, stage: cur.stage };
    return { c, me: { H: +$('#m-h').value / 100, pose: me }, front: { H: +$('#m-fh').value / 100, pose: fr } };
  }
  const where = () => (val('m-pose') === 'wc' ? `${D.access.main.label} 휠체어석` : `${cur.sec}구역 ${cur.row}열`);
  function titles() {
    const s = D.sections[cur.sec], wc = val('m-pose') === 'wc';
    $('#v-title').textContent = `${where()}에서 본 무대`;
    let sub = wc ? `2층 C블록 맨 뒤 휠체어석 단(바닥에서 ${D.access.main.floor.toFixed(2)}m), 눈높이 1.2m` : `${s.floor}층 ${s.block}블록, 이 구역은 ${s.n}열까지 있습니다.`;
    if (!wc && (s.aisle || []).includes(+cur.row)) sub += ` ${cur.row}열은 가로 통로 바로 뒤 첫 열이라 앞뒤 열과 값이 크게 다릅니다.`;
    if (!wc && s.half) sub += ' 이 구역은 좌우 반쪽의 단 높이가 달라 열 번호가 기관 표와 다를 수 있습니다.';
    if (!wc && behind(cur.sec, cur.stage)) sub += ' 이 무대 형태에서는 무대 뒤 자리라 보통 팔지 않습니다. 값은 참고로만 보세요.';
    $('#v-sub').textContent = sub;
    $('#v3d-where').textContent = where();
  }
  function setView(q) {
    const sec = q.get('sec') || '8'; const s = D.sections[sec];
    if (!s) { $('#v-title').textContent = '찾는 구역이 없습니다'; return; }
    const row = Math.min(Math.max(+(q.get('row') || Math.ceil(s.n / 2)), 1), s.n);
    const stage = STAGE_NAME[q.get('stage')] ? q.get('stage') : 'endB';
    const crowd = CROWD_NAME[q.get('crowd')] ? q.get('crowd') : null;
    if (crowd) { setRadio('m-pose', crowd === 'stand' ? 'stand' : 'sit'); setRadio('m-fpose', crowd === 'sit' ? 'sit' : 'stand'); }
    cur = { sec, row, stage };
    titles();
    $$('input[name="v-stage"]').forEach((i) => (i.checked = i.value === stage));
    $('#k-sec').value = sec; $('#k-row').value = row; $('#k-row').max = s.n;
    $('#v-rows').innerHTML = Array.from({ length: s.n }, (_, i) => `<a href="#/view?sec=${sec}&row=${i + 1}&stage=${stage}"${i + 1 === row ? ' aria-current="true"' : ''}>${i + 1}</a>`).join('');
    $('#v-state').textContent = '불러오는 중';
    loadViews().then((V) => {
      const rec = V[sec].rows[String(row)][stage];
      cur.rec = rec;
      ['sit', 'stand', 'alone'].forEach((k, i) => { $(`#v-fig-${k}`).textContent = `${fmt(rec[i])}%`; });
      $('#v-size').textContent = `${rec[3]}%`;
      drawChart(V[sec], stage, row); refresh();
    }).catch(() => { $('#v-state').textContent = '계산 값을 불러오지 못했습니다. 새로 고침해 주세요.'; });
    refresh();   // 3D 모델(약 10MB)은 단추를 누를 때만 받는다(휴대폰 데이터·저사양 기기 보호)
  }
  function setRadio(n, v) { const r = $(`input[name="${n}"][value="${v}"]`); if (r) r.checked = true; }
  // 그림·숫자 갱신: 3D가 열려 있으면 브라우저가 다시 세고, 아니면 미리 그린 그림과 미리 센 값(키 166cm)
  let pend = 0;
  function refresh() {
    if (!cur) return;
    const me = val('m-pose'), fr = val('m-fpose'), H = +$('#m-h').value, FH = +$('#m-fh').value, cr = crowdOf(me, fr);
    $('#m-h-out').textContent = H + 'cm'; $('#m-h').setAttribute('aria-valuetext', H + 'cm');
    $('#m-fh-out').textContent = FH + 'cm'; $('#m-fh').setAttribute('aria-valuetext', FH + 'cm');
    $$('.three-figs > div').forEach((d) => d.classList.toggle('is-on', d.dataset.k === cr && H === 166 && FH === 166));
    $('#k-place').hidden = me === 'wc'; titles();
    if (cr) { const h = `#/view?sec=${cur.sec}&row=${cur.row}&stage=${cur.stage}&crowd=${cr}`; if (location.hash !== h) history.replaceState(null, '', h); }
    if (window.__three && window.__three.ready) { if (!pend) pend = requestAnimationFrame(() => { pend = 0; const r = window.__three.update(cond()); const dflt = H === 166 && FH === 166 && window.__three.shape !== 'human'; const pre = !dflt ? null : me === 'wc' ? D.access.main.res[cur.stage][fr === 'sit' ? 'sit' : 'stand'] : cr && cur.rec ? cur.rec[{ sit: 0, stand: 1, alone: 2 }[cr]] : null; show(pre != null ? pre : r.pct, r); }); return; }   // 기본 키면 표·첫 화면과 같은 미리 센 값(차이 0.3%p 안)
    const img = $('#v-img'), fk = fr === 'sit' ? 'sit' : 'stand';
    if (img && me !== 'wc') { img.src = `img/view/s${cur.sec}_${cur.stage}_${fk}.webp`; img.alt = `${cur.sec}구역 가운데 열에서 ${STAGE_NAME[cur.stage]}를 본 모습(미리 그린 그림)`; }
    if (img && me === 'wc') { const p = D.access.main; img.src = accImg(p.ang, cur.stage, fk); img.alt = `${p.label} 휠체어석에서 ${STAGE_NAME[cur.stage]}를 본 모습(미리 그린 그림)`; }
    if (me === 'wc' && H === 166 && FH === 166) show(D.access.main.res[cur.stage][fk], null);
    else if (cr && cur.rec && H === 166 && FH === 166) show(cur.rec[{ sit: 0, stand: 1, alone: 2 }[cr]], null);
    else { $('#v3d-pct').textContent = '-'; $('#v-state').textContent = '키를 바꾼 값은 3D 모델(약 10MB)을 받아 이 자리에서 다시 셉니다. 위의 단추를 눌러 주세요.'; }
  }
  function show(pct, r) {
    const me = val('m-pose'), fr = val('m-fpose');
    $('#v3d-pct').textContent = fmt(pct) + '%'; $('#v3d-where').textContent = where();
    $('#v-state').innerHTML = `키 ${$('#m-h').value}cm인 내가 ${where()}${me === 'wc' ? '에서' : ' ' + POSE[me]} 볼 때, 키 ${$('#m-fh').value}cm인 앞사람들이 ${fr === 'stand' ? '서 있으면' : '앉아 있으면'} 무대의 <strong class="num">${fmt(pct)}%</strong>가 보입니다.`
      + (r ? ` <span class="small">눈높이 ${r.eye.toFixed(2)}m, 앞사람 머리 꼭대기 ${r.frontHead.toFixed(2)}m(바닥 기준).</span>` : ' <span class="small">미리 센 값(키 166cm).</span>');
    window.__mine = { pct, H: +$('#m-h').value, pose: me, FH: +$('#m-fh').value, fpose: fr };
  }
  function drawChart(S, stage, row) {
    const n = S.nrows, W = 640, H = 220, L = 36, R = 12, T = 14, B = 30;
    const x = (i) => L + (i - 1) / Math.max(n - 1, 1) * (W - L - R), y = (v) => T + (1 - v / 100) * (H - T - B);
    let p1 = '', p2 = '';
    for (let i = 1; i <= n; i++) { const r = S.rows[String(i)][stage]; p1 += (i === 1 ? 'M' : 'L') + x(i).toFixed(1) + ' ' + y(r[1]).toFixed(1); p2 += (i === 1 ? 'M' : 'L') + x(i).toFixed(1) + ' ' + y(r[2]).toFixed(1); }
    const g = [0, 50, 100].map((v) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end">${v}</text>`).join('');
    const ticks = [1, Math.ceil(n / 2), n].map((i) => `<text x="${x(i)}" y="${H - 10}" text-anchor="middle">${i}열</text>`).join('');
    const cr = S.rows[String(row)][stage][1];
    $('#v-chart').innerHTML = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${S.nrows}개 열의 일어섰을 때 보이는 비율 그래프. 표가 아래에 있습니다">${g}<line class="axis" x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}"/><path class="series--2" d="${p2}"/><path class="series" d="${p1}"/><circle class="pt" cx="${x(row)}" cy="${y(cr)}" r="4"/>${ticks}</svg>`;
    $('#v-table tbody').innerHTML = Array.from({ length: n }, (_, k) => { const r = S.rows[String(k + 1)][stage]; return `<tr${k + 1 === row ? ' class="is-mark"' : ''}><th scope="row">${k + 1}열</th><td class="num">${fmt(r[0])}%</td><td class="num">${fmt(r[1])}%</td><td class="num">${fmt(r[2])}%</td></tr>`; }).join('');
  }
  // 3D 열기: 단추를 누를 때만 받는다. 실패하면 미리 그린 그림이 그대로 남는다
  const b3 = $('#v-3d'); let opening = null;
  function ensure3d() {
    if (window.__three && window.__three.ready) return Promise.resolve();
    if (opening) return opening;
    if (b3) { b3.setAttribute('aria-busy', 'true'); b3.disabled = true; }
    $('#v-3d-status').textContent = '3D 모델을 받는 중입니다(약 10MB).';
    opening = import('./viewer.js').then((m) => {
      if (!m.supported()) throw new Error('이 브라우저는 3D 그림(WebGL)을 지원하지 않습니다');
      return m.start($('#v-3d-box'), { ...cur, crowd: crowdOf(val('m-pose'), val('m-fpose')) || 'stand' }, $('#v-3d-status'));
    }).then(() => { if (b3) b3.hidden = true; $('#v3d-help').hidden = false; refresh(); }).catch((e) => {
      opening = null; if (b3) { b3.removeAttribute('aria-busy'); b3.disabled = false; }
      const ld = $('.v3d-load'); if (ld) ld.hidden = true; const im = $('#v-img'); if (im) im.hidden = false;
      $('#v-3d-status').textContent = '3D 모델을 열지 못해 미리 그린 그림을 보여 줍니다(' + (e && e.message || e) + '). 숫자는 그대로 쓸 수 있습니다.';
      throw e;
    });
    return opening;
  }
  if (b3) b3.addEventListener('click', () => ensure3d().catch(() => {}));
  $$('input[name="v-stage"]').forEach((i) => i.addEventListener('change', () => { location.hash = `#/view?sec=${cur.sec}&row=${cur.row}&stage=${i.value}`; }));
  $$('input[name="m-pose"], input[name="m-fpose"]').forEach((i) => i.addEventListener('change', refresh));
  ['#m-h', '#m-fh'].forEach((s) => $(s).addEventListener('input', refresh));
  $$('[data-fh]').forEach((b) => b.addEventListener('click', () => { $('#m-fh').value = b.dataset.fh; refresh(); }));
  const go2 = (sec, row) => { const s = D.sections[sec]; if (!s) return; row = Math.min(Math.max(row, 1), s.n); location.hash = `#/view?sec=${sec}&row=${row}&stage=${cur.stage}`; };
  $$('[data-step]').forEach((b) => b.addEventListener('click', () => {
    const [k, d] = b.dataset.step.split(':');
    if (k === 'row') go2(cur.sec, +cur.row + +d);
    else { let s = +cur.sec + +d; if (s < 1) s = 52; if (s > 52) s = 1; go2(String(s), Math.ceil(D.sections[String(s)].n / 2)); }
  }));
  ['#k-sec', '#k-row'].forEach((s) => $(s).addEventListener('change', () => go2(String(+$('#k-sec').value), +$('#k-row').value)));
  const mk = $('#k-mask'); if (mk) mk.addEventListener('change', () => { if (window.__three && window.__three.setMask) window.__three.setMask(mk.checked); });

  // ---------- 첫 화면 아래 장면: 스크롤하면 앞줄이 한 줄씩 일어선다(강화 레이어, 감속 설정이면 꺼짐) ----------
  // 값 0~6 = 바로 앞에서 앉은 줄 수, 7 = 모두 앉음, 8 = 위에서 본 모습
  (function scene() {
    const inp = $('#hero-n'); if (!inp || !window.__HERO) return;
    const V = window.__HERO, img = $('#hero-img'), num = $('#hero-num'), out = $('#hero-n-out'), box = $('#scrolly');
    const small = matchMedia('(max-width: 60rem)').matches;
    const key = (n) => (n >= 7 ? 'sit' : `n${n}`);
    const src = (n) => `img/hero/${key(n)}${small ? '_800' : ''}.webp`;
    const label = (n) => (n >= 7 ? '모두 앉음' : n === 0 ? '0줄(모두 섬)' : `${n}줄`);
    const ALT = (n) => (n >= 8 ? 'KSPO DOME을 위에서 본 모습. 파란 표시가 휠체어석' : n >= 7 ? '휠체어석 눈높이에서 본 공연장. 앞 관객이 모두 앉아 무대가 다 보임'
      : n === 0 ? '휠체어석 눈높이에서 본 공연장. 앞 관객이 모두 일어서 무대가 거의 가려짐'
      : `휠체어석 눈높이에서 본 공연장. 바로 앞 ${n}줄은 앉고 그 앞은 일어서 무대 일부가 보임`);
    const cache = []; let cur = -1;
    function set(n) {
      if (n === cur) return; cur = n;
      img.removeAttribute('srcset'); img.src = src(n); img.alt = ALT(n);
      const v = n >= 8 ? null : V[n];
      num.parentElement.style.visibility = v == null ? 'hidden' : '';
      if (v != null) { num.textContent = fmt(v); inp.value = n; out.textContent = label(n); inp.setAttribute('aria-valuetext', `${label(n)}. 무대 ${fmt(v)}% 보임`); }
    }
    inp.addEventListener('input', () => set(+inp.value));
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (calm || small || !('IntersectionObserver' in window)) return;   // 12-01: 휴대폰은 스크롤 연동 끄고 슬라이더+문장 쌓기
    box.classList.add('is-live');
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { for (let n = 0; n <= 7; n++) { const i = new Image(); i.src = src(n); cache.push(i); } io.disconnect(); } }, { rootMargin: '150px' });
    io.observe(box);
    const steps = $$('.step', box);
    let raf = 0;
    function onScroll() {
      raf = 0; const mid = innerHeight * 0.6; let n = null, on = -1;
      for (let i = 0; i < steps.length; i++) {
        const top = steps[i].getBoundingClientRect().top, a = +steps[i].dataset.n;
        if (top > mid) break;
        on = i; n = a;   // 그림·숫자는 지금 읽는 문장의 값과 같게(사이 값으로 넘어가지 않음)
      }
      steps.forEach((el, i) => el.classList.toggle('is-on', i === on));
      if (n != null) set(n);
    }
    addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(onScroll); }, { passive: true });
  })();

  // ---------- 첫 화면 바로 아래 '내 자리 찾기' 줄: 구역·열·키·자세 → 시야 화면, 키·자세가 기본값과 다르면 3D로 다시 계산 ----------
  const ff = $('#finder');
  if (ff) ff.addEventListener('submit', (e) => {
    e.preventDefault();
    const msg = $('#f-msg'), sIn = $('#f-sec'), rIn = $('#f-row'), hIn2 = $('#f-h'), all = [sIn, rIn, hIn2];
    const pose = ($('input[name="f-pose"]:checked') || {}).value || 'stand';
    const bad = (el, t) => { all.forEach((x) => x.removeAttribute('aria-invalid')); el.setAttribute('aria-invalid', 'true'); msg.textContent = t; msg.classList.add('is-err'); el.focus(); };
    const H = +hIn2.value.replace(/\D/g, '');
    let sec = sIn.value.replace(/\D/g, '').replace(/^0+/, ''), row = rIn.value.replace(/\D/g, '').replace(/^0+/, '');
    if (pose !== 'wc') {
      const s = D.sections[sec];
      if (!s) return bad(sIn, '구역은 1~52 사이 숫자로 넣어 주세요.');
      if (!row) row = String(Math.ceil(s.n / 2));
      if (!(+row >= 1 && +row <= s.n)) return bad(rIn, `${sec}구역은 1~${s.n}열까지 있습니다.`);
    } else { if (!D.sections[sec]) sec = '8'; if (!row) row = '11'; }
    if (!(H >= 130 && H <= 210)) return bad(hIn2, '키는 130~210cm 사이 숫자로 넣어 주세요.');
    all.forEach((x) => x.removeAttribute('aria-invalid')); msg.classList.remove('is-err');
    $('#m-h').value = Math.min(Math.max(H, 140), 200); const mp = $(`input[name="m-pose"][value="${pose}"]`); if (mp) mp.checked = true;
    const fp = $('input[name="m-fpose"][value="stand"]'); if (fp) fp.checked = true;
    location.hash = `#/view?sec=${sec}&row=${row}&stage=endB`;
  });
  window.addEventListener('hashchange', route);
  route();
})();
