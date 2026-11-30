// 3D 시야 보기(판 4, 그림체) — 기관 3D 모델을 그대로 1인칭으로 그리되, 화면은 잉크 선·종이 결로 칠한다.
// 좌표: 사이트 (x, y, z) = 경기장 중심 기준 미터, z 위 → three (x, z, -y)
// 그리는 법(매 장면 3번 그리고 합성): ① 밝기·색(종이 재질 + 무대만 색) ② 면 방향(법선) ③ 물체 번호(사람마다 다른 색).
// 합성 셰이더가 깊이·법선·번호가 바뀌는 곳에 손떨림 있는 잉크 선을 긋고, 밝기로 종이 그늘(또는 연필 빗금·판화 선)을 넣는다.
// 숫자(보이는 비율)는 판 2·3과 같은 '사각 상자' 관객으로 센다(tools/10_view_sweep.py와 같은 모양). 빨간 빗금도 같은 계산 결과.
import * as THREE from './vendor/three.module.min.js';
import { GLTFLoader } from './vendor/GLTFLoader.js';
import { MeshoptDecoder } from './vendor/meshopt_decoder.module.js';
import { mergeGeometries } from './vendor/BufferGeometryUtils.js';

// ===== 설정 한 곳 =====
// COUNT_SHAPE: 화면 숫자를 무엇으로 세나. 'box' = 사각 상자(지금 표·첫 화면 값, 일반석 8-11 섬 72%, 휠체어 6%: 휠체어 눈 1.20m로 통일 11-22),
//              'human' = 사람 모양(같은 자리 86%, 휠체어 5%). 사용자 결정 전까지 'box'. 둘 다 언제든 measure(c, human)로 셀 수 있다.
export const COUNT_SHAPE = 'box';
// STYLE: 'a' 잉크 선 + 종이 + 무대만 색 / 'b' 연필 빗금 / 'c' 남색 판화. 주소 ?v3style=b 로 바꿔 볼 수 있다(비교판용).
const DEFAULT_STYLE = 'a';
const STYLE_N = { a: 0, b: 1, c: 2 };

const STAGES = { endB: { c: [-18, 0, 1.9], s: [10, 18, 3.8], t: [-15, 0, 2.5] }, endD: { c: [18, 0, 1.9], s: [10, 18, 3.8], t: [15, 0, 2.5] }, center: { c: [0, 0, 1.9], s: [12, 12, 3.8], t: [0, 0, 2.5] } };
const HFOV = 55, NEAR_R = 30;
const t3 = (x, y, z) => new THREE.Vector3(x, z, -y);
const SVGNS = 'http://www.w3.org/2000/svg';

// ---------- 사람 모양(머리·목·어깨·몸통·팔·다리). 정점색: 옷=1 → 인스턴스 밝기, 머리카락은 어둡게 ----------
function limb(a, b, r0, r1, seg, sx = 1, t0 = 0, tl = Math.PI * 2) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A), len = d.length();
  const g = new THREE.CylinderGeometry(r1, r0, len, seg, 1, true, t0, tl); g.scale(sx, 1, 1); g.translate(0, len / 2, 0);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())); g.translate(A.x, A.y, A.z);
  return g;
}
function blob(c, s, w, h) { const g = new THREE.SphereGeometry(1, w, h); g.scale(...s); g.translate(...c); return g; }
function paint(g, rgb) { const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(rgb, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); if (g.attributes.uv) g.deleteAttribute('uv'); return g; }
// 부위 색: 밝기는 거의 같게(종이색 가까이), 조금씩 달라 '물체 번호' 그림에서 경계마다 잉크 선이 생긴다(옷 솔기·옷깃·머리 갈래)
const C = (v) => [v, v, v];
const CLOTH = C(1), CLOTH2 = C(0.975), YOKE = C(0.955), ARM = C(0.965), SHOULDER = C(0.985), COLLAR = C(0.92), STRAP = C(0.5), CAP = C(0.1),
  HAIR = C(0.035), HAIR2 = C(0.031), SKIN = C(0.95), PANTS = C(0.7);
// v: 머리·차림 변형(가까운 사람만) 0 가르마 짧은 머리 / 1 묶은 머리 / 2 모자 / 3 긴 머리 + 가방끈. lo = 먼 사람용 간단한 모양
function bodyGeo(P, dx, lo, v = 0) {
  const sg = lo ? 4 : 12, hs = lo ? [6, 4] : [16, 11], H = P.head, N = P.neck, PI = Math.PI;
  const mid = [N[0], N[1] - 0.17, 0];
  const parts = lo ? [paint(limb(P.hip, mid, 0.165, 0.205, sg, 0.6), CLOTH), paint(limb(mid, N, 0.205, 0.13, sg, 0.62), CLOTH)] : [
    // 몸통: 좌우 반쪽(등 가운데 솔기), 가슴 위는 다른 천(어깨 이음 선)
    paint(limb(P.hip, mid, 0.165, 0.205, sg, 0.6, PI / 2, PI), CLOTH), paint(limb(P.hip, mid, 0.165, 0.205, sg, 0.6, 3 * PI / 2, PI), CLOTH2),
    paint(limb(mid, N, 0.205, 0.13, sg, 0.62), YOKE),
    paint(new THREE.TorusGeometry(0.062, 0.02, 6, 18).rotateX(PI / 2).scale(0.85, 1, 1.05).translate(N[0] - 0.005, N[1] - 0.005, 0), COLLAR),   // 옷깃
  ];
  parts.push(paint(blob([N[0] - 0.01, N[1] - 0.075, 0], [0.105, 0.09, 0.205], hs[0], hs[1]), SHOULDER),   // 어깨선
    paint(limb(N, [H[0], H[1] - 0.08, 0], 0.052, 0.048, lo ? 4 : 10), SKIN),                                    // 뒷목
    paint(blob([H[0] + 0.01, H[1] - 0.016, 0], [0.09, 0.112, 0.08], hs[0], hs[1]), SKIN),                      // 얼굴·머리통
    paint(limb([P.hip[0] - 0.01, P.hip[1] + 0.02, 0], [P.hip[0] - 0.01, P.hip[1] + 0.2, 0], 0.175, 0.17, sg, 0.62), PANTS));
  if (lo) parts.push(paint(blob([H[0] - 0.014, H[1] + 0.006, 0], [0.098, 0.118, 0.09], hs[0], hs[1]), HAIR));
  else {
    if (v === 0) parts.push(paint(blob([H[0] - 0.014, H[1] + 0.006, 0.006], [0.098, 0.118, 0.088], hs[0], hs[1]), HAIR), paint(blob([H[0] - 0.014, H[1] + 0.004, -0.006], [0.098, 0.118, 0.088], hs[0], hs[1]), HAIR2));
    if (v === 1) parts.push(paint(blob([H[0] - 0.014, H[1] + 0.006, 0], [0.098, 0.118, 0.09], hs[0], hs[1]), HAIR),
      paint(blob([H[0] - 0.1, H[1] - 0.005, 0], [0.04, 0.045, 0.04], 10, 8), HAIR2), paint(blob([H[0] - 0.13, H[1] - 0.075, 0], [0.032, 0.075, 0.034], 10, 8), HAIR));
    if (v === 2) parts.push(paint(blob([H[0] - 0.014, H[1] - 0.004, 0], [0.096, 0.108, 0.09], hs[0], hs[1]), HAIR),
      paint(blob([H[0] - 0.008, H[1] + 0.032, 0], [0.104, 0.092, 0.098], hs[0], hs[1]), CAP), paint(blob([H[0] + 0.085, H[1] + 0.03, 0], [0.07, 0.012, 0.085], 10, 6), CAP));
    if (v === 3) parts.push(paint(blob([H[0] - 0.014, H[1] + 0.006, 0], [0.098, 0.118, 0.09], hs[0], hs[1]), HAIR),
      paint(blob([H[0] - 0.06, H[1] - 0.12, 0], [0.055, 0.15, 0.088], hs[0], hs[1]), HAIR2),
      paint(limb([N[0] - 0.128, N[1] - 0.09, 0.15], [P.hip[0] - 0.105, P.hip[1] + 0.12, -0.15], 0.013, 0.013, 6), STRAP));   // 가방끈(등을 비스듬히)
    for (const s of [1, -1]) parts.push(paint(blob([H[0] - 0.004, H[1] - 0.028, s * 0.094], [0.024, 0.036, 0.018], 7, 5), SKIN));   // 귀
  }
  for (const s of [1, -1]) {
    const z = (p) => [p[0], p[1], p[2] * s];
    parts.push(paint(limb(z(P.th[0]), z(P.th[1]), 0.095, 0.075, sg), PANTS));
    if (P.sh) parts.push(paint(limb(z(P.sh[0]), z(P.sh[1]), 0.065, 0.05, sg), PANTS));
    parts.push(paint(limb(z(P.ua[0]), z(P.ua[1]), 0.058, 0.05, sg), ARM), paint(limb(z(P.fa[0]), z(P.fa[1]), 0.048, 0.04, sg), ARM));
  }
  const g = mergeGeometries(parts.map((q) => (q.index ? q : q))); g.translate(dx, 0, 0); g.computeVertexNormals(); g.computeBoundingBox(); return g;
}
// 머리 위치 기준: 앉음 머리 꼭대기 ≈ 1.21, 섬 ≈ 1.71(그 뒤 키에 맞춰 세로로 늘인다). 섬은 엉덩이가 0.25m 앞(계산 상자와 같음)
const SIT = { hip: [-0.02, 0.42, 0], neck: [-0.05, 0.97, 0], head: [-0.05, 1.095, 0], th: [[0.0, 0.47, 0.1], [0.43, 0.49, 0.11]], ua: [[-0.05, 0.92, 0.215], [0.02, 0.66, 0.225]], fa: [[0.02, 0.66, 0.225], [0.3, 0.6, 0.15]] };
const STAND = { hip: [0.25, 0.88, 0], neck: [0.25, 1.47, 0], head: [0.25, 1.595, 0], th: [[0.25, 0.95, 0.1], [0.26, 0.5, 0.1]], sh: [[0.26, 0.5, 0.1], [0.25, 0.03, 0.1]], ua: [[0.25, 1.42, 0.215], [0.27, 1.15, 0.235]], fa: [[0.27, 1.15, 0.235], [0.31, 0.92, 0.2]] };

// ---------- 무대 면: 공연 장면을 그린 그림(색 잉크 + 검은 연주자) ----------
function ledTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256; const g = c.getContext('2d');
  const gr = g.createLinearGradient(0, 0, 1024, 0);
  gr.addColorStop(0, '#c2306f'); gr.addColorStop(0.3, '#ea6a8f'); gr.addColorStop(0.5, '#f6c07a'); gr.addColorStop(0.7, '#ea6a8f'); gr.addColorStop(1, '#5b4bb5');
  g.fillStyle = gr; g.fillRect(0, 0, 1024, 256);
  g.fillStyle = 'rgba(255,246,220,0.55)';   // 조명 원뿔
  for (const x of [300, 512, 724]) { g.beginPath(); g.moveTo(x - 10, 0); g.lineTo(x + 10, 0); g.lineTo(x + 90, 236); g.lineTo(x - 90, 236); g.closePath(); g.fill(); }
  g.fillStyle = '#2a1830'; g.fillRect(0, 232, 1024, 24);   // 무대 바닥 띠
  g.fillStyle = '#fff2d6'; for (let x = 10; x < 1024; x += 26) g.fillRect(x, 238, 13, 5);
  const fig = (x, s, arm) => {
    g.fillStyle = '#1d1424'; g.beginPath(); g.arc(x, 150 - 66 * s, 10 * s, 0, 7); g.fill();
    g.beginPath(); g.moveTo(x - 12 * s, 150 - 52 * s); g.lineTo(x + 12 * s, 150 - 52 * s); g.lineTo(x + 8 * s, 150); g.lineTo(x - 8 * s, 150); g.fill();
    g.fillRect(x - 8 * s, 150, 6 * s, 82 * s); g.fillRect(x + 2 * s, 150, 6 * s, 82 * s);
    g.save(); g.translate(x + 10 * s, 150 - 48 * s); g.rotate(arm ? -2.4 : -0.35); g.fillRect(0, 0, 5 * s, 44 * s); g.restore();
    g.save(); g.translate(x - 10 * s, 150 - 48 * s); g.rotate(arm ? 0.3 : 0.35); g.fillRect(-5 * s, 0, 5 * s, 44 * s); g.restore();
  };
  [[300, 1.05, 0], [420, 1.2, 1], [512, 1.4, 1], [604, 1.2, 0], [724, 1.05, 1]].forEach(([x, s, a]) => fig(x, s, a));
  g.fillStyle = '#fff8e8'; for (let x = 40; x < 1024; x += 64) { g.beginPath(); g.arc(x, 12, 5, 0, 7); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

// ---------- 합성 셰이더 ----------
const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D tC, tD, tN, tI, tM; uniform vec2 res; uniform float dpr, cn, cf, style, maskOn;
uniform vec3 paper, ink, red;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < 4; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
float dist(vec2 uv){ float d = texture2D(tD, uv).r; return cn * cf / (cf - d * (cf - cn)); }
vec3 nrm(vec2 uv){ return texture2D(tN, uv).rgb * 2.0 - 1.0; }
vec3 idc(vec2 uv){ return texture2D(tI, uv).rgb; }
float edgeAt(vec2 uv, float k){
  vec2 o = k / res; float d0 = dist(uv); vec3 n0 = nrm(uv); vec3 i0 = idc(uv);
  float e = 0.0;
  vec2 offs[4]; offs[0] = vec2(o.x, 0.0); offs[1] = vec2(-o.x, 0.0); offs[2] = vec2(0.0, o.y); offs[3] = vec2(0.0, -o.y);
  for (int j = 0; j < 4; j++) {
    vec2 u = uv + offs[j]; float d = dist(u);
    float near = min(d, d0);
    e = max(e, smoothstep(0.035, 0.09, abs(d - d0) / near));                 // 깊이 끊김(겉선)
    e = max(e, smoothstep(0.32, 0.6, 1.0 - dot(nrm(u), n0)) * step(d0, 120.0)); // 꺾인 면(안쪽 선)
    e = max(e, step(0.004, distance(idc(u), i0)));                           // 다른 물체(사람과 사람 사이)
  }
  return e;
}
float lines(vec2 p, float ang, float sp, float w){ vec2 dir = vec2(cos(ang), sin(ang)); float v = dot(p, dir) / sp; float f = abs(fract(v) - 0.5) * sp; return 1.0 - smoothstep(w * 0.5, w * 0.5 + 0.9 * dpr, f); }
void main(){
  vec2 px = gl_FragCoord.xy; vec2 uv = vUv;
  vec2 wob = (vec2(noise(px / (38.0 * dpr)), noise(px / (38.0 * dpr) + 17.3)) - 0.5) * 2.6 * dpr;   // 손떨림
  vec2 suv = uv + wob / res;
  float d0 = dist(suv);
  float far = smoothstep(18.0, 75.0, d0);
  float e = edgeAt(suv, dpr * (1.0 - 0.35 * far + 0.7 * (1.0 - smoothstep(1.2, 5.0, d0))));   // 가까울수록 굵은 펜
  e *= 1.0 - 0.72 * far;                                       // 먼 곳은 선을 옅게(세부를 덜 그림)
  e *= 0.78 + 0.22 * noise(px / (5.0 * dpr));                 // 펜 먹이 고르지 않게
  vec3 col = pow(clamp(texture2D(tC, uv).rgb, 0.0, 1.0), vec3(1.0 / 2.2));
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  float chroma = max(col.r, max(col.g, col.b)) - min(col.r, min(col.g, col.b));
  float colored = smoothstep(0.16, 0.3, chroma);
  float grain = 0.93 + 0.07 * fbm(px / (2.2 * dpr)) + 0.03 * (noise(vec2(px.x / (60.0 * dpr), px.y / (2.0 * dpr))) - 0.5);
  vec3 pap = paper * grain;
  float jt = (fbm(px / (60.0 * dpr)) - 0.5) * 0.025;            // 그늘 경계를 붓처럼 흔들기
  vec3 outc;
  if (style < 0.5) {               // (a) 잉크 선 + 종이 + 무대만 색
    float rim = smoothstep(0.42, 0.12, texture2D(tN, uv).b * 2.0 - 1.0) * (1.0 - smoothstep(6.0, 14.0, d0));   // 가까운 몸의 가장자리 그늘
    float s1 = max(smoothstep(0.6 + jt, 0.56 + jt, lum), rim), s2 = smoothstep(0.3 + jt, 0.26 + jt, lum);
    vec3 wash = vec3(0.9, 0.87, 0.81);                         // 먹 번짐 두 단계(옅음·중간)
    outc = pap * mix(vec3(1.0), wash, s1) * mix(1.0, 0.8, s2);
    outc = mix(outc, col * (0.9 + 0.1 * grain), colored * 0.92);
    outc = mix(outc, ink, clamp(e, 0.0, 1.0) * 0.92);
  } else if (style < 1.5) {        // (b) 연필 빗금
    vec2 q = px + wob * 0.6;
    float h1 = lines(q, 0.78, 6.0 * dpr, 0.9 * dpr) * smoothstep(0.78, 0.7, lum + jt);
    float h2 = lines(q, -0.78, 6.0 * dpr, 0.9 * dpr) * smoothstep(0.5, 0.42, lum + jt);
    float h3 = lines(q, 0.0, 4.5 * dpr, 0.9 * dpr) * smoothstep(0.26, 0.18, lum + jt);
    float br = 0.55 + 0.45 * noise(px / (3.0 * dpr));
    float g = clamp((h1 + h2 + h3) * 0.55 * br, 0.0, 0.85);
    vec3 graphite = vec3(0.29, 0.29, 0.31);
    outc = mix(pap, graphite, g);
    float cp = 0.55 + 0.45 * lines(q, 0.5, 3.0 * dpr, 1.6 * dpr);
    outc = mix(outc, col, colored * 0.8 * cp);
    outc = mix(outc, graphite * 0.85, clamp(e, 0.0, 1.0) * 0.8 * br);
  } else {                         // (c) 남색 판화
    float solid = smoothstep(0.24 + jt, 0.2 + jt, lum);
    float mid = smoothstep(0.58 + jt, 0.54 + jt, lum);
    float w = mix(0.8, 2.6, clamp((0.58 - lum) / 0.34, 0.0, 1.0)) * dpr;
    float eng = lines(px + wob, 0.0, 4.0 * dpr, w) * mid;
    float lit = colored * smoothstep(0.35, 0.6, lum);
    outc = mix(pap, ink, clamp(max(solid, eng) * (1.0 - lit), 0.0, 1.0));
    outc = mix(outc, ink, clamp(e * 1.15, 0.0, 1.0));
  }
  if (maskOn > 0.5) {               // 가려진 무대: 빨간 펜 빗금 + 테두리
    float m = texture2D(tM, uv + wob * 0.4 / res).r;
    vec2 mo = 1.6 * dpr / res;
    float mg = abs(texture2D(tM, uv + vec2(mo.x, 0.0)).r - texture2D(tM, uv - vec2(mo.x, 0.0)).r) + abs(texture2D(tM, uv + vec2(0.0, mo.y)).r - texture2D(tM, uv - vec2(0.0, mo.y)).r);
    float hatch = lines(px + wob, -0.785, 7.0 * dpr, 1.5 * dpr) * step(0.5, m);
    outc = mix(outc, mix(outc, red, 0.12), step(0.5, m));
    outc = mix(outc, red, clamp(hatch * 0.9 + smoothstep(0.35, 0.8, mg) * 0.95, 0.0, 1.0));
  }
  gl_FragColor = vec4(outc, 1.0);
}`;

export function supported() { try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { return false; } }

export async function start(box, cur, status, onChange) {
  const say = (t) => { if (status) status.textContent = t; };
  const stageEl = document.createElement('div'); stageEl.className = 'v3d-view';
  const load = box.querySelector('.v3d-load');
  const setLoad = (p) => { if (load) { load.hidden = false; load.querySelector('i').style.width = p + '%'; load.querySelector('span').textContent = `3D 모델을 받는 중 ${p}%`; } };
  setLoad(0);
  const [seats, floors, B] = await Promise.all(['data/seats.json', 'data/floors.json', 'data/body.json'].map((u) => fetch(u).then((r) => r.json())));
  const canvas = document.createElement('canvas'); canvas.tabIndex = 0; canvas.setAttribute('role', 'img');
  const ink = document.createElementNS(SVGNS, 'svg'); ink.setAttribute('class', 'v3d-ink'); ink.setAttribute('aria-hidden', 'true');
  const hint = document.createElement('p'); hint.className = 'v3d-hint'; hint.setAttribute('aria-hidden', 'true'); hint.textContent = '← 끌어서 고개 돌리기 →';
  stageEl.append(canvas, ink, hint);

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: true });
  let dprCap = matchMedia('(max-width: 40rem)').matches ? 1.5 : 2;
  renderer.setPixelRatio(Math.min(devicePixelRatio, dprCap));
  renderer.toneMapping = THREE.NoToneMapping;
  const scene = new THREE.Scene(); const BG = new THREE.Color(0xffffff); scene.background = BG;
  const camera = new THREE.PerspectiveCamera(40, 16 / 10, 0.15, 400);
  let style = STYLE_N[new URLSearchParams(location.search).get('v3style')] ?? STYLE_N[DEFAULT_STYLE];

  // ---- 건물(기관 3D 모델): 흰 종이 재질 ----
  const loader = new GLTFLoader(); loader.setMeshoptDecoder(MeshoptDecoder);
  const gltf = await new Promise((res, rej) => loader.load('model/kspodome.glb', res, (e) => { if (e.total) setLoad(Math.round(e.loaded / e.total * 100)); }, rej));
  const dome = gltf.scene; dome.scale.setScalar(0.0254); dome.rotation.x = -Math.PI / 2; dome.position.set(-105.5, 0, 71.0);
  const matB = new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide });
  const domeMeshes = []; dome.traverse((o) => { if (o.isMesh) { o.material = matB; domeMeshes.push(o); } });
  scene.add(dome);

  // ---- 빛: 그늘을 만들기 위한 것(색은 안 씀). 위·등 뒤에서 오는 빛 + 무대 쪽 빛 ----
  scene.add(new THREE.HemisphereLight(0xffffff, 0x4a4540, 0.45));
  const back = new THREE.DirectionalLight(0xffffff, 1.9); scene.add(back, back.target);
  const key = new THREE.DirectionalLight(0xffffff, 0.35); key.position.set(-30, 50, 20); scene.add(key);

  // ---- 무대(계산과 같은 상자) + 꾸밈(계산할 때 숨김) ----
  const led = ledTexture();
  const matLed = new THREE.MeshBasicMaterial({ map: led });
  const matDeck = new THREE.MeshBasicMaterial({ color: 0x3a2440 });
  const matS = [matLed, matLed, matDeck, matDeck, matLed, matLed];
  const stageMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), matS); scene.add(stageMesh);
  const deco = new THREE.Group(); scene.add(deco);
  const matTruss = new THREE.MeshLambertMaterial({ color: 0x555555 });
  const truss = new THREE.Group(); deco.add(truss);
  const beams = [];
  for (let i = 0; i < 6; i++) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(1.6, 1, 16, 1, true), new THREE.MeshBasicMaterial({ color: [0xff8fc0, 0x9fb4ff, 0xffd79a, 0xff8fc0, 0x9fb4ff, 0xffe6b0][i], transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide }));
    m.geometry.translate(0, -0.5, 0); beams.push(m); deco.add(m);
  }
  // 무대 위 연주자(그림용, 계산에는 안 넣음)
  const performerGeo = bodyGeo(STAND, -0.25, false);
  const performers = new THREE.InstancedMesh(performerGeo, new THREE.MeshBasicMaterial({ color: 0x2a1830 }), 5); deco.add(performers);
  function dressStage(key) {
    const S = STAGES[key]; stageMesh.position.copy(t3(...S.c)); stageMesh.scale.set(S.s[0], S.s[2], S.s[1]);
    truss.clear();
    const [cx, cy] = S.c, hx = S.s[0] / 2 + 1, hy = S.s[1] / 2 + 1, z = 13;
    for (const [a, b] of [[[cx - hx, cy - hy], [cx + hx, cy - hy]], [[cx - hx, cy + hy], [cx + hx, cy + hy]], [[cx - hx, cy - hy], [cx - hx, cy + hy]], [[cx + hx, cy - hy], [cx + hx, cy + hy]]]) {
      const A = t3(a[0], a[1], z), Bv = t3(b[0], b[1], z), len = A.distanceTo(Bv);
      const m = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, len), matTruss); m.position.copy(A).add(Bv).multiplyScalar(0.5); m.lookAt(Bv); truss.add(m);
    }
    const dirs = key === 'center' ? [[-1, -1], [1, 1], [-1, 1], [1, -1], [0, -1.6], [0, 1.6]] : [[0, -1], [0, 1], [0.3, -0.3], [0.3, 0.3], [0.6, -0.9], [0.6, 0.9]];
    const sgn = key === 'endD' ? -1 : 1;
    beams.forEach((m, i) => {
      const from = t3(cx + (key === 'center' ? dirs[i][0] * hx * 0.6 : -sgn * 2), cy + dirs[i][1] * hy * 0.7, z), to = t3(cx + (key === 'center' ? dirs[i][0] * 3 : sgn * 2), cy + dirs[i][1] * 4, S.s[2]);
      const len = from.distanceTo(to); m.scale.set(1, len, 1); m.position.copy(from); m.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), to.clone().sub(from).normalize());
    });
    const mm = new THREE.Matrix4(), q = new THREE.Quaternion(), Y = new THREE.Vector3(0, 1, 0);
    [-0.32, -0.16, 0, 0.16, 0.32].forEach((f, i) => {
      const px = key === 'center' ? cx + f * 8 : cx, py = key === 'center' ? cy : cy + f * S.s[1] * 0.9;
      q.setFromAxisAngle(Y, key === 'endD' ? Math.PI : key === 'center' ? -Math.PI / 2 : 0);
      mm.compose(t3(px, py, S.s[2]), q, new THREE.Vector3(1.1, i === 2 ? 1.12 : 1.05, 1.1)); performers.setMatrixAt(i, mm);
    });
    performers.instanceMatrix.needsUpdate = true;
  }

  // ---- 자리 목록 ----
  const list = [];
  for (const s of seats.sections) for (const [rw, arr] of Object.entries(s.rows)) arr.forEach((p, k) => list.push({ sec: String(s.sec), row: +rw, k, x: p[0], y: p[1], f: floors[s.sec][+rw - 1] }));
  const bodyOf = (H) => ({ sitHead: B.seat + B.r_sit_height * H, sitEye: B.seat + B.r_sit_eye * H, standHead: H + B.shoe, standEye: B.r_eye_stand * H + B.shoe, wcEye: B.wc_eye_default + B.r_wc_eye * B.r_sit_eye * (H - B.H_default) });   // 휠체어 눈높이: 키 166cm에서 1.20m(표·첫 화면과 같은 정의), 키에 따라 앉은눈높이 비율만큼
  const NROW = {}; list.forEach((p) => { NROW[p.sec] = Math.max(NROW[p.sec] || 0, p.row); });
  const mixOf = (N, bf) => (N == null ? null : { N, hs: bf.sitHead, hst: bf.standHead, sitOf: (p) => +p.sec <= 22 && p.row > NROW[p.sec] - N });   // 2층에서 뒤쪽 N열만 앉고 나머지는 섬(tools/10 3절과 같은 규칙)

  // ---- 계산용 관객: 의자마다 몸통·머리 상자(판 2·3과 같음). 화면에는 안 보인다 ----
  const matC = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide });
  function crowd(stand, h, only) {
    const body = new THREE.InstancedMesh(new THREE.BoxGeometry(0.30, h - 0.25, 0.45), matC, list.length);
    const head = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 0.25, 0.18), matC, list.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1), z0 = new THREE.Matrix4().makeScale(0, 0, 0);
    list.forEach((p, i) => {
      if (only && !only(p)) { body.setMatrixAt(i, z0); head.setMatrixAt(i, z0); return; }
      const a = Math.atan2(p.y, p.x), r = Math.hypot(p.x, p.y) - (stand ? 0.25 : 0);
      const x = r * Math.cos(a), y = r * Math.sin(a);
      q.setFromEuler(e.set(0, a, 0));
      m.compose(t3(x, y, p.f + (h - 0.25) / 2), q, sc); body.setMatrixAt(i, m);
      m.compose(t3(x, y, p.f + h - 0.125), q, sc); head.setMatrixAt(i, m);
    });
    const g = new THREE.Group(); g.add(body, head); g.visible = false; scene.add(g); return g;
  }
  const boxes = new Map();
  const boxFor = (stand, h) => { const k = (stand ? 's' : 'c') + h.toFixed(3); if (!boxes.has(k)) boxes.set(k, crowd(stand, h)); return boxes.get(k); };
  const boxMix = (mx) => { const k = 'm' + mx.N + mx.hs.toFixed(3) + mx.hst.toFixed(3); if (!boxes.has(k)) { const a = crowd(false, mx.hs, mx.sitOf), b = crowd(true, mx.hst, (p) => !mx.sitOf(p)); const g = new THREE.Group(); g.add(...a.children, ...b.children); g.visible = false; scene.remove(a, b); scene.add(g); boxes.set(k, g); } return boxes.get(k); };

  // ---- 보이는 관객: 가까운 사람(30m 안)은 자세한 모양, 먼 사람은 간단한 모양. 키에 맞춰 세로로 늘인다 ----
  const NV = 4; const GEO = { sit: [0, 1, 2, 3].map((v) => bodyGeo(SIT, 0, false, v)).concat(bodyGeo(SIT, 0, true)), stand: [0, 1, 2, 3].map((v) => bodyGeo(STAND, -0.25, false, v)).concat(bodyGeo(STAND, -0.25, true)) };   // 가까움 변형 4 + 멂 1
  const TOP = { sit: GEO.sit[0].boundingBox.max.y, stand: GEO.stand[0].boundingBox.max.y };
  const matP = new THREE.MeshLambertMaterial({ vertexColors: true });
  const people = new THREE.Group(); scene.add(people);
  let rs = 11; const rnd = () => ((rs = (rs * 16807) % 2147483647) / 2147483647);
  const jit = list.map(() => ({ v: Math.floor(rnd() * NV), g: [0.5, 0.62, 0.8, 1.0][Math.floor(rnd() * 4)] * (0.95 + rnd() * 0.05), yaw: (rnd() - 0.5) * 0.3, w: 0.95 + rnd() * 0.1 }));
  const inst = {};   // inst[pose] = [가까움, 멂]
  for (const k of ['sit', 'stand']) inst[k] = GEO[k].map((geo) => {
    const im = new THREE.InstancedMesh(geo, matP, list.length); im.frustumCulled = false; im.count = 0;
    im.userData.tone = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3); im.userData.id = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
    im.instanceColor = im.userData.tone; people.add(im); return im;
  });
  const allInst = [...inst.sit, ...inst.stand];
  let shown = { pose: null, h: 0, skip: -1 };
  function showPeople(pose, h, skip, eye, mix) {
    const ek = eye ? eye.toArray().map((v) => v.toFixed(2)).join() : '', mk = mix ? mix.N : -1;
    if (shown.pose === pose && Math.abs(shown.h - h) < 1e-4 && shown.skip === skip && shown.ek === ek && shown.mk === mk) return;
    shown = { pose, h, skip, ek, mk };
    for (const k of ['sit', 'stand']) inst[k].forEach((im) => { im.visible = !!mix || k === pose; });
    const cnts = { sit: inst.sit.map(() => 0), stand: inst.stand.map(() => 0) };
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), Y = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3();
    list.forEach((p, i) => {
      if (i === skip) return;
      const ps = mix ? (mix.sitOf(p) ? 'sit' : 'stand') : pose, hh = mix ? (ps === 'sit' ? mix.hs : mix.hst) : h;
      const sy = hh / TOP[ps], stand = ps === 'stand', ms = inst[ps], cnt = cnts[ps];
      const a = Math.atan2(p.y, p.x), r = Math.hypot(p.x, p.y) - (stand ? 0.25 : 0);
      pos.copy(t3(r * Math.cos(a), r * Math.sin(a), p.f));
      q.setFromAxisAngle(Y, Math.atan2(-p.y, -p.x) + jit[i].yaw);
      sc.set(jit[i].w, sy, jit[i].w); m.compose(pos, q, sc);
      const w = eye && pos.distanceTo(eye) < NEAR_R ? jit[i].v : NV, im = ms[w], j = cnt[w]++;
      im.setMatrixAt(j, m);
      const g = jit[i].g; im.userData.tone.setXYZ(j, g, g, g);
      const id = i + 1; im.userData.id.setXYZ(j, (id & 255) / 255, ((id >> 8) & 255) / 255, 0.5);
    });
    for (const k of ['sit', 'stand']) inst[k].forEach((im, w) => { im.count = cnts[k][w]; im.instanceMatrix.needsUpdate = true; im.userData.tone.needsUpdate = true; im.userData.id.needsUpdate = true; });
  }

  // ---- 자리·눈 ----
  function seatIdx(c) { const idx = []; list.forEach((p, i) => { if (p.sec === String(c.sec) && p.row === +c.row) idx.push(i); }); return idx[Math.floor(idx.length / 2)]; }
  function setFov(cam, hfov) { cam.fov = 2 * Math.atan(Math.tan((hfov * Math.PI / 180) / 2) / cam.aspect) * 180 / Math.PI; cam.updateProjectionMatrix(); }

  // ---- 무대 픽셀 세기: 모든 것을 검게, 무대만 희게(판 2·3과 같은 규칙) ----
  const black = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide }), white = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const blackP = new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide });
  function pass(rt, buf, grp, human) {
    const keep = new Map(); domeMeshes.forEach((o) => { keep.set(o, o.material); o.material = black; });
    const vis = [people.visible, deco.visible]; people.visible = !!human; deco.visible = false;
    const pm = allInst.map((im) => im.material); allInst.forEach((im) => (im.material = blackP));
    if (grp) grp.visible = true;
    stageMesh.material = white; scene.background = new THREE.Color(0);
    renderer.setRenderTarget(rt); renderer.render(scene, camera); renderer.readRenderTargetPixels(rt, 0, 0, rt.width, rt.height, buf); renderer.setRenderTarget(null);
    domeMeshes.forEach((o) => (o.material = keep.get(o))); [people.visible, deco.visible] = vis; allInst.forEach((im, i) => (im.material = pm[i]));
    if (grp) grp.visible = false;
    stageMesh.material = matS; scene.background = BG;
  }
  const RT = new THREE.WebGLRenderTarget(320, 200); const buf = new Uint8Array(320 * 200 * 4);
  const cnt = () => { let n = 0; for (let i = 0; i < buf.length; i += 4) if (buf[i] > 128) n++; return n; };
  function countStage(grp, human) { pass(RT, buf, grp, human); return cnt(); }

  // 키 반영 계산. me: { H(m), pose: 'sit'|'stand'|'wc' }, front: { H(m), pose: 'sit'|'stand' }, c: 좌석 {sec,row,stage} 또는 휠체어석 {wc: 각도, floor, stage}
  function setup(c, me, front, human) {
    const bm = bodyOf(me.H), bf = bodyOf(front.H), fStand = front.pose === 'stand', fh = fStand ? bf.standHead : bf.sitHead;
    dressStage(c.stage);
    let eye, idx = -1, skip = false;
    if (c.wc != null) { const a = c.wc * Math.PI / 180; eye = t3(44 * Math.cos(a), 44 * Math.sin(a), c.floor + bm.wcEye); }
    else {
      idx = seatIdx(c); const p = list[idx]; const a = Math.atan2(p.y, p.x); const st = me.pose === 'stand'; const r = Math.hypot(p.x, p.y) - (st ? 0.25 : 0);
      eye = t3(r * Math.cos(a), r * Math.sin(a), p.f + (st ? bm.standEye : bm.sitEye));
      skip = !st && fStand;   // 앉은 내 앞 0.25m에 선 '내 상자'가 생기므로 그 상자만 뺀다
    }
    const mix = mixOf(front.mixN, bf);
    const s = { eye, near: 0.3, idx, skip, fStand, fh, mix, eyeH: c.wc != null ? bm.wcEye : (me.pose === 'stand' ? bm.standEye : bm.sitEye) };
    if (human) { showPeople(fStand ? 'stand' : 'sit', fh, idx, eye, mix); s.grp = null; } else s.grp = mix ? boxMix(mix) : boxFor(fStand, fh);   // 사람 모양: 내 자리 사람은 늘 뺀다(내 몸)
    return s;
  }
  const Z = new THREE.Matrix4().makeScale(0, 0, 0);
  function hideOwn(s) {
    if (!s.skip || !s.grp) return () => {};
    const ms = s.grp.children, keep = ms.map((m) => { const k = new THREE.Matrix4(); m.getMatrixAt(s.idx, k); m.setMatrixAt(s.idx, Z); m.instanceMatrix.needsUpdate = true; return k; });
    return () => ms.forEach((m, i) => { m.setMatrixAt(s.idx, keep[i]); m.instanceMatrix.needsUpdate = true; });
  }
  function count(c, me, front, human) {
    const s = setup(c, me, front, human); const S = STAGES[c.stage];
    const saved = camera.aspect; camera.aspect = 320 / 200; camera.near = s.near;
    camera.position.copy(s.eye); camera.lookAt(t3(...S.t)); setFov(camera, HFOV);
    const base = countStage(null, false); const undo = hideOwn(s); const vis = countStage(s.grp, human); undo();
    camera.near = 0.15; camera.aspect = saved; camera.updateProjectionMatrix();
    return { pct: base ? vis / base * 100 : 0, s };
  }
  function measureWith(c, me, front) { const { pct, s } = count(c, me, front, COUNT_SHAPE === 'human'); return { pct, eye: s.eyeH, frontHead: s.fh }; }
  // 세 값(키 166cm). human=true면 사람 모양으로 센 값, false면 사각 상자(정본)
  function measure(c, human = false) {
    const H = B.H_default, out = {};
    for (const [k, mp, fp] of [['sit', 'sit', 'sit'], ['stand', 'stand', 'stand'], ['alone', 'sit', 'stand']]) out[k] = count(c, { H, pose: mp }, { H, pose: fp }, human).pct;
    window.__three.last = out; shown = { pose: null }; if (st) update(st); return out;
  }

  // ---- 그림 합성 준비 ----
  const mk = () => { const t = new THREE.WebGLRenderTarget(4, 4); return t; };
  const rtC = mk(); rtC.depthTexture = new THREE.DepthTexture(4, 4);
  const rtN = mk(), rtI = mk(); rtI.texture.minFilter = rtI.texture.magFilter = THREE.NearestFilter;
  const matN = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
  const idMats = domeMeshes.map((o, i) => new THREE.MeshBasicMaterial({ color: new THREE.Color(((i * 37) % 255) / 255, 0.2, 0.1), side: THREE.DoubleSide }));
  const idStage = new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 1, 1) }), idTruss = new THREE.MeshBasicMaterial({ color: new THREE.Color(0.9, 0.9, 0.95) });
  const idPeople = new THREE.MeshBasicMaterial({ vertexColors: true });   // 번호 × 부위 색 → 머리카락·목·팔·바지 경계에도 선
  let maskTex = new THREE.DataTexture(new Uint8Array(4), 1, 1); maskTex.needsUpdate = true;
  const comp = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FRAG, depthTest: false, depthWrite: false, uniforms: {
    tC: { value: rtC.texture }, tD: { value: rtC.depthTexture }, tN: { value: rtN.texture }, tI: { value: rtI.texture }, tM: { value: maskTex },
    res: { value: new THREE.Vector2(4, 4) }, dpr: { value: 1 }, cn: { value: 0.15 }, cf: { value: 400 }, style: { value: style }, maskOn: { value: 0 },
    paper: { value: new THREE.Vector3(0.992, 0.976, 0.94) }, ink: { value: new THREE.Vector3(0.15, 0.137, 0.12) }, red: { value: new THREE.Vector3(0.69, 0.157, 0.11) } } });
  const INK = { 0: [0.15, 0.137, 0.12], 1: [0.29, 0.29, 0.31], 2: [0.106, 0.169, 0.294] };
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), comp); quad.frustumCulled = false;
  const qScene = new THREE.Scene(); qScene.add(quad); const qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  function setStyleU() { comp.uniforms.style.value = style; comp.uniforms.ink.value.set(...INK[style]); }
  setStyleU();
  function renderArt() {
    const sz = renderer.getDrawingBufferSize(new THREE.Vector2()); const W = sz.x, H = sz.y;
    if (rtC.width !== W || rtC.height !== H) { [rtC, rtN, rtI].forEach((t) => t.setSize(W, H)); }
    comp.uniforms.res.value.set(W, H); comp.uniforms.dpr.value = Math.max(1, renderer.getPixelRatio() * (canvas.clientWidth < 560 ? 0.85 : 1));
    comp.uniforms.cn.value = camera.near; comp.uniforms.cf.value = camera.far;
    // ① 밝기·색
    renderer.setRenderTarget(rtC); renderer.render(scene, camera);
    // ② 법선(꾸밈 빼고)
    const dv = deco.visible; deco.visible = false;
    scene.overrideMaterial = matN; renderer.setRenderTarget(rtN); renderer.render(scene, camera); scene.overrideMaterial = null;
    // ③ 물체 번호
    domeMeshes.forEach((o, i) => (o.material = idMats[i])); stageMesh.material = idStage; truss.children.forEach((m) => (m.material = idTruss));
    allInst.forEach((im) => { im.material = idPeople; im.instanceColor = im.userData.id; });
    renderer.setRenderTarget(rtI); renderer.render(scene, camera);
    domeMeshes.forEach((o) => (o.material = matB)); stageMesh.material = matS; truss.children.forEach((m) => (m.material = matTruss));
    allInst.forEach((im) => { im.material = matP; im.instanceColor = im.userData.tone; });
    deco.visible = dv;
    renderer.setRenderTarget(null); renderer.render(qScene, qCam);
  }

  // ---- 화면 상태 ----
  let st = null, view = null, yaw = 0, pitch = 0, fov = HFOV, showMask = true, dragging = false;
  const MRT = new THREE.WebGLRenderTarget(16, 16); let mbuf = null, mbuf2 = null, mdata = null;
  function size() {
    const w = canvas.clientWidth || box.clientWidth, narrow = w < 560, h = Math.round(w * (narrow ? 3 / 4 : 10 / 16));
    if (canvas.width !== Math.round(w * renderer.getPixelRatio()) || canvas.height !== Math.round(h * renderer.getPixelRatio())) renderer.setSize(w, h, false);
    canvas.style.aspectRatio = narrow ? '4 / 3' : '16 / 10';
    return [w, h];
  }
  function aimView() {
    const S = STAGES[st.c.stage]; camera.near = 0.15; camera.position.copy(view.eye); camera.lookAt(t3(...S.t));
    const tg = t3(...S.t); const bk = view.eye.clone().sub(tg).setY(0).normalize(); back.position.copy(bk).multiplyScalar(10).add(new THREE.Vector3(-bk.z, 0, bk.x).multiplyScalar(9)).add(view.eye).add(new THREE.Vector3(0, 12, 0)); back.target.position.copy(tg);
    camera.rotateOnWorldAxis(new THREE.Vector3(0, 1, 0), yaw); camera.rotateX(pitch); setFov(camera, fov);
  }
  function drawMask(w, h) {
    comp.uniforms.maskOn.value = 0;
    if (!showMask || dragging) return;
    const W = Math.round(w / 2), H = Math.round(h / 2);
    if (MRT.width !== W || MRT.height !== H) { MRT.setSize(W, H); mbuf = new Uint8Array(W * H * 4); mbuf2 = new Uint8Array(W * H * 4); mdata = new Uint8Array(W * H * 4); maskTex.dispose(); maskTex = new THREE.DataTexture(mdata, W, H); maskTex.magFilter = maskTex.minFilter = THREE.LinearFilter; comp.uniforms.tM.value = maskTex; }
    const n = camera.near; camera.near = view.near; camera.updateProjectionMatrix();
    pass(MRT, mbuf, null, false); const undo = hideOwn(view); pass(MRT, mbuf2, view.grp, false); undo();
    camera.near = n; camera.updateProjectionMatrix();
    for (let i = 0; i < mbuf.length; i += 4) { const on = mbuf[i] > 128 && mbuf2[i] <= 128 ? 255 : 0; mdata[i] = on; mdata[i + 3] = 255; }
    maskTex.needsUpdate = true; comp.uniforms.maskOn.value = 1;
  }
  function svg(tag, attrs, text) { const e = document.createElementNS(SVGNS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text) e.textContent = text; return e; }
  function drawInk(w, h) {
    ink.setAttribute('viewBox', `0 0 ${w} ${h}`); ink.replaceChildren();
    const S = STAGES[st.c.stage]; const top = t3(S.c[0], S.c[1], S.s[2] + 2.2).project(camera);
    if (top.z < 1 && Math.abs(top.x) < 0.95 && top.y < 0.95 && top.y > -0.9) {
      const x = (top.x + 1) / 2 * w, y = (1 - top.y) / 2 * h, ty = Math.max(30, y - 70), tx = Math.min(Math.max(x + 44, 20), w - (w < 560 ? 170 : 205));
      ink.append(svg('path', { d: `M${tx - 6} ${ty + 8} Q${(tx + x) / 2 - 10} ${ty + 2} ${x + 3} ${y - 8}`, class: 'ink-arrow' }), svg('path', { d: `M${x - 5} ${y - 16} L${x + 3} ${y - 7} L${x + 11} ${y - 15}`, class: 'ink-arrow' }));
      ink.append(svg('text', { x: tx, y: ty, class: 'ink-label' }, '무대'));
      if (showMask) ink.append(svg('text', { x: tx, y: ty + 22, class: 'ink-small' }, '빨간 빗금 = 사람에 가린 곳'));
    }
  }
  let raf = 0;
  function draw() { if (!raf) raf = requestAnimationFrame(() => { raf = 0; frame(); }); }
  function frame() {
    if (!st) return; const [w, h] = size(); camera.aspect = w / h; aimView();
    drawMask(w, h);
    const t0 = performance.now(); renderArt(); slow(performance.now() - t0);
    drawInk(w, h);
  }
  let times = [];
  function slow(ms) {   // 느린 기기: 픽셀 비율을 낮추고 빛줄기를 끈다
    times.push(ms); if (times.length < 6) return; const avg = times.reduce((a, b) => a + b) / times.length; times = [];
    if (avg > 45 && dprCap > 1) { dprCap = 1; renderer.setPixelRatio(1); beams.forEach((b) => (b.visible = false)); say('이 기기에서는 그림을 조금 거칠게 그립니다.'); }
  }
  function update(next) {
    st = next; const { pct, s } = count(st.c, st.me, st.front, COUNT_SHAPE === 'human');
    view = s; showPeople(s.fStand ? 'stand' : 'sit', s.fh, s.idx, s.eye, s.mix);
    const where = st.c.wc != null ? '휠체어석' : `${st.c.sec}구역 ${st.c.row}열`;
    canvas.setAttribute('aria-label', `${where}에서 본 무대 그림. 내 눈높이는 ${s.eyeH.toFixed(2)}m이고 앞사람들이 ${s.fStand ? '서 있어' : '앉아 있어'} 머리 꼭대기가 ${s.fh.toFixed(2)}m입니다. 무대의 ${fmt(pct)}%가 보이고, 빨간 빗금은 가려진 부분입니다.`);
    frame(); if (onChange) onChange({ pct, eye: s.eyeH, frontHead: s.fh });
    return { pct, eye: s.eyeH, frontHead: s.fh };
  }
  const fmt = (v) => (v >= 99.5 ? '100' : v < 1 && v > 0 ? '<1' : String(Math.round(v)));
  function place(c) {
    const H = B.H_default, cr = c.crowd || 'stand';
    yaw = 0; pitch = 0;
    return update({ c, me: { H, pose: cr === 'stand' ? 'stand' : 'sit' }, front: { H, pose: cr === 'sit' ? 'sit' : 'stand' } });
  }
  function setMask(on) { showMask = on; frame(); }
  function setStyle(s) { style = STYLE_N[s] ?? style; setStyleU(); frame(); }
  function snapshot() { frame(); return canvas.toDataURL('image/webp', 0.86); }

  // ---- 조작: 끌기·화살표 ±60°, +/- 시야각 ----
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, yaw, pitch }; dragging = true; canvas.setPointerCapture(e.pointerId); hint.hidden = true; });
  canvas.addEventListener('pointermove', (e) => { if (!drag) return; yaw = clamp(drag.yaw - (e.clientX - drag.x) * 0.005, 60); pitch = clamp(drag.pitch - (e.clientY - drag.y) * 0.005, 30); draw(); });
  const end = () => { if (!drag) return; drag = null; dragging = false; draw(); };
  canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('keydown', (e) => {
    const k = e.key; let used = true;
    if (k === 'ArrowLeft') yaw = clamp(yaw + 0.08, 60); else if (k === 'ArrowRight') yaw = clamp(yaw - 0.08, 60);
    else if (k === 'ArrowUp') pitch = clamp(pitch + 0.05, 30); else if (k === 'ArrowDown') pitch = clamp(pitch - 0.05, 30);
    else if (k === '+' || k === '=') fov = Math.max(20, fov - 5); else if (k === '-') fov = Math.min(80, fov + 5);
    else if (k === '0') { yaw = 0; pitch = 0; fov = HFOV; }
    else if (k === 'Escape') canvas.blur(); else used = false;
    if (used) { e.preventDefault(); hint.hidden = true; draw(); }
  });
  function clamp(v, deg) { const m = deg * Math.PI / 180; return Math.max(-m, Math.min(m, v)); }
  addEventListener('resize', draw);

  // ---- 붙이기 ----
  const img = box.querySelector('img'); if (img) img.hidden = true;
  box.prepend(stageEl); if (load) load.hidden = true;
  window.__three = { ready: true, shape: COUNT_SHAPE, place, update, measure, measureWith, countWith: (c, me, front, human) => count(c, me, front, human).pct, bodyOf, setMask, setStyle, snapshot, reset: () => { yaw = 0; pitch = 0; fov = HFOV; draw(); } };
  place(cur);
  say('');
}
