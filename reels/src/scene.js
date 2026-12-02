// talab — «Город спроса». Вертикальный ролик 1080×1920, 72 с (сцена 60 с, показ медленнее в 1,2 раза), 30 или 60 кадров/с (?fps=60 или window.__FPS = 60).
// Единица длины — сантиметр макета. Всё зависит только от номера кадра.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js';
import { Font } from 'three/addons/loaders/FontLoader.js';
import { TTFLoader } from 'three/addons/loaders/TTFLoader.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';

const Q = new URLSearchParams(location.search);
// Время кадра = номер / FPS, поэтому 60 кадров/с — тот же ролик, снятый вдвое чаще.
const FPS = [30, 60].includes(+Q.get('fps')) ? +Q.get('fps') : ([30, 60].includes(window.__FPS) ? window.__FPS : 30);
// SLOWK: показ медленнее сцены в 1,2 раза — время сцены кадра = номер / (FPS · SLOWK); ролик 72 с, звук растянут так же
const SLOWK = 1.2, DUR = 60, VDUR = DUR * SLOWK, FRAMES = Math.round(VDUR * FPS), W = 1080, H = 1920;
const SCALE = parseFloat(Q.get('scale') || window.__SCALE || '1');   // страница просмотра задаёт window.__SCALE и __SUB: адресных параметров у неё нет
const RW = Math.round(W * SCALE), RH = Math.round(H * SCALE);
let QUALITY = parseInt(Q.get('sub') || window.__SUB || '24');
const log = (...a) => console.log('[scene]', ...a);
const V3 = THREE.Vector3;

// ---------------------------------------------------------------- настройки (панель)
const S = {
  exposure: 1, aperture: 1, bloom: 1, flare: 1, vignette: 1, grain: 1,
  moon: 1, windows: 1, spark: 1, crowd: 1, haze: 1, neon: 1, impact: 1, gates: 1, ignite: 1, logo: 1, heat: 1,
};

// ---------------------------------------------------------------- утилиты
function rng(seed) { let a = seed >>> 0; return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const clamp = (x, a, b) => x < a ? a : x > b ? b : x, sat = x => clamp(x, 0, 1), lerp = (a, b, t) => a + (b - a) * t;
const sstep = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const s5 = (a, b, x) => { const t = sat((x - a) / (b - a)); return t * t * t * (t * (t * 6 - 15) + 10); };
function hash1(n) { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, seed = 0) { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return lerp(hash1(i + seed * 57.3), hash1(i + 1 + seed * 57.3), u) * 2 - 1; }
function fbm(x, seed = 0) { return vnoise(x, seed) * 0.6 + vnoise(x * 2.17, seed + 1) * 0.28 + vnoise(x * 4.41, seed + 2) * 0.12; }
function spring(dt, f = 2.2, z = 0.42) { if (dt <= 0) return 0; const w = 2 * Math.PI * f, wd = w * Math.sqrt(1 - z * z); return 1 - Math.exp(-z * w * dt) * (Math.cos(wd * dt) + (z * w / wd) * Math.sin(wd * dt)); }
function halton(i, b) { let f = 1, r = 0; while (i > 0) { f /= b; r += f * (i % b); i = Math.floor(i / b); } return r; }
function monotone(xs, ys) {
  const n = xs.length, d = [], m = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = (d[i - 1] * d[i] <= 0) ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(d[i]) < 1e-9) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const k = 3 / Math.sqrt(s); m[i] = k * a * d[i]; m[i + 1] = k * b * d[i]; }
  }
  return x => {
    if (x <= xs[0]) return ys[0]; if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0; while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}
// ключи вида [[t, {p:[..], l:[..], mm, roll, ap}], ...] → функция времени
function keyed(keys) {
  const ts = keys.map(k => k[0]);
  const ch = (get) => monotone(ts, keys.map(get));
  const px = ch(k => k[1].p[0]), py = ch(k => k[1].p[1]), pz = ch(k => k[1].p[2]);
  const lx = ch(k => k[1].l[0]), ly = ch(k => k[1].l[1]), lz = ch(k => k[1].l[2]);
  const mm = ch(k => k[1].mm), roll = ch(k => k[1].roll || 0), ap = ch(k => k[1].ap ?? 0.006);
  return t => ({ pos: new V3(px(t), py(t), pz(t)), look: new V3(lx(t), ly(t), lz(t)), mm: mm(t), roll: roll(t), ap: ap(t) });
}
class Poly {
  constructor(pts, closed = false) {
    if (closed) pts = [...pts, pts[0].clone()];
    this.p = pts; this.s = [0];
    for (let i = 1; i < pts.length; i++) this.s.push(this.s[i - 1] + pts[i].distanceTo(pts[i - 1]));
    this.L = this.s[this.s.length - 1]; this.closed = closed;
  }
  at(s, out = new V3()) {
    if (this.closed) s = ((s % this.L) + this.L) % this.L; else s = clamp(s, 0, this.L);
    let lo = 0, hi = this.s.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (this.s[m] <= s) lo = m; else hi = m; }
    const t = (s - this.s[lo]) / ((this.s[hi] - this.s[lo]) || 1);
    return out.copy(this.p[lo]).lerp(this.p[hi], t);
  }
  dir(s, out = new V3(), h = 0.6) { const a = this.at(s - h), b = this.at(s + h); return out.subVectors(b, a).setY(0).normalize(); }
}

// ---------------------------------------------------------------- рендерер и постобработка
const canvas = document.createElement('canvas');
canvas.width = RW; canvas.height = RH;
document.body.appendChild(canvas);
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1); renderer.setSize(RW, RH, false);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.autoClear = false;   // накопление подкадров: буфер не очищается между проходами

const rtOpt = { type: THREE.HalfFloatType, format: THREE.RGBAFormat, depthBuffer: false, stencilBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
const rtScene = new THREE.WebGLRenderTarget(RW, RH, { ...rtOpt, depthBuffer: true });
const rtAcc = new THREE.WebGLRenderTarget(RW, RH, rtOpt);
const bl = []; { let w = RW >> 1, h = RH >> 1; for (let i = 0; i < 6; i++) { bl.push({ d: new THREE.WebGLRenderTarget(w, h, rtOpt), u: new THREE.WebGLRenderTarget(w, h, rtOpt), w, h }); w = Math.max(2, w >> 1); h = Math.max(2, h >> 1); } }
// размер, в котором кадр рисуется сейчас (CW×CH): панель показывает превью под размер окна на экране, а сохраняет
// в полном размере RW×RH или его доле. При k = 1 всё как раньше; от k зависят только число пикселей и их размер.
let CW = RW, CH = RH;
function setRenderScale(k) {
  k = clamp(k, 0.02, 1); const w = Math.max(16, Math.round(RW * k)), h = Math.max(16, Math.round(RH * k));
  if (w === CW && h === CH) return; CW = w; CH = h;
  renderer.setSize(CW, CH, false); rtScene.setSize(CW, CH); rtAcc.setSize(CW, CH);
  let bw = CW >> 1, bh = CH >> 1; for (const b of bl) { b.d.setSize(bw, bh); b.u.setSize(bw, bh); b.w = bw; b.h = bh; bw = Math.max(2, bw >> 1); bh = Math.max(2, bh >> 1); }
}
const VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
const postMat = (fs, uniforms, extra = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, ...extra });
const mAcc = postMat(`uniform sampler2D tSrc; uniform float uW; varying vec2 vUv;
  void main(){ vec3 s = texture2D(tSrc, vUv).rgb;   /* блик сверх предела half-float на видеокарте даёт Inf/NaN — цветное пятно; гасим здесь */
    s = vec3(isnan(s.r) ? 0. : s.r, isnan(s.g) ? 0. : s.g, isnan(s.b) ? 0. : s.b); gl_FragColor = vec4(clamp(s, 0., 3e4) * uW, 1.); }`,
  { tSrc: { value: null }, uW: { value: 1 } },
  { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquationAlpha: THREE.AddEquation, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor });
const mPre = postMat(`uniform sampler2D tSrc; uniform vec2 uTex; uniform float uTh, uKnee; varying vec2 vUv;
  void main(){ vec3 c = (texture2D(tSrc, vUv + uTex*vec2(-.5,-.5)).rgb + texture2D(tSrc, vUv + uTex*vec2(.5,-.5)).rgb + texture2D(tSrc, vUv + uTex*vec2(-.5,.5)).rgb + texture2D(tSrc, vUv + uTex*vec2(.5,.5)).rgb) * .25;
  c = min(c, vec3(80.)); float br = max(c.r, max(c.g, c.b)); float rq = clamp(br - uTh + uKnee, 0., 2.*uKnee); rq = rq*rq/(4.*uKnee + 1e-4);
  gl_FragColor = vec4(c * max(rq, br - uTh) / max(br, 1e-4), 1.); }`,
  { tSrc: { value: null }, uTex: { value: new THREE.Vector2() }, uTh: { value: 1.6 }, uKnee: { value: 0.8 } });
const mDown = postMat(`uniform sampler2D tSrc; uniform vec2 uTex; varying vec2 vUv;
  void main(){ vec3 c = texture2D(tSrc, vUv).rgb*4.; c += texture2D(tSrc, vUv+uTex*vec2(-1.,-1.)).rgb; c += texture2D(tSrc, vUv+uTex*vec2(1.,-1.)).rgb; c += texture2D(tSrc, vUv+uTex*vec2(-1.,1.)).rgb; c += texture2D(tSrc, vUv+uTex*vec2(1.,1.)).rgb; gl_FragColor = vec4(c/8., 1.); }`,
  { tSrc: { value: null }, uTex: { value: new THREE.Vector2() } });
const mUp = postMat(`uniform sampler2D tLow, tCur; uniform vec2 uTex; varying vec2 vUv;
  void main(){ vec3 c = vec3(0.);
  c += texture2D(tLow, vUv+uTex*vec2(-2.,0.)).rgb + texture2D(tLow, vUv+uTex*vec2(2.,0.)).rgb + texture2D(tLow, vUv+uTex*vec2(0.,-2.)).rgb + texture2D(tLow, vUv+uTex*vec2(0.,2.)).rgb;
  c += (texture2D(tLow, vUv+uTex*vec2(-1.,-1.)).rgb + texture2D(tLow, vUv+uTex*vec2(1.,-1.)).rgb + texture2D(tLow, vUv+uTex*vec2(-1.,1.)).rgb + texture2D(tLow, vUv+uTex*vec2(1.,1.)).rgb) * 2.;
  gl_FragColor = vec4(c/12. + texture2D(tCur, vUv).rgb, 1.); }`,
  { tLow: { value: null }, tCur: { value: null }, uTex: { value: new THREE.Vector2() } });
const mFinal = postMat(`uniform sampler2D tAcc, tBloom, tStreak; uniform float uExp, uBloom, uVig, uGrain, uSeed, uFlash, uAspect, uSat, uStreak, uHeat, uHT; uniform vec3 uLo, uHi, uHz; uniform vec2 uRes; varying vec2 vUv;
  vec3 RRT(vec3 v){ vec3 a = v*(v+0.0245786)-0.000090537; vec3 b = v*(0.983729*v+0.4329510)+0.238081; return a/b; }
  vec3 aces(vec3 c){ const mat3 I = mat3(vec3(0.59719,0.07600,0.02840), vec3(0.35458,0.90834,0.13383), vec3(0.04823,0.01566,0.83777));
    const mat3 O = mat3(vec3(1.60475,-0.10208,-0.00327), vec3(-0.53108,1.10813,-0.07276), vec3(-0.07367,-0.00605,1.07602)); return clamp(O*RRT(I*c), 0., 1.); }
  float h12(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
  void main(){
    vec2 uv = vUv;
    if (uHeat > 0.) {   // дрожание горячего воздуха над искрой: сильнее сверху, у края шара, слабее в стороны
      vec2 d = (vUv - uHz.xy) * vec2(uAspect, 1.); float r = uHz.z, L = length(d);
      float rs = min(r, .1), w2 = r*r*1.2 + rs*rs*3.3;   /* вблизи марево не на весь кадр, а над шаром */
      float m = exp(-dot(d - vec2(0., .9*r), d - vec2(0., .9*r)) / w2) * (.3 + .7*smoothstep(-.4*r, 1.2*r, d.y)) * smoothstep(.8*r, 1.15*r, L) * uHeat;
      vec2 px = vUv * uRes;
      float n1 = sin(px.y*.043 - uHT*11. + sin(px.x*.031 + uHT*2.7)*1.9) + .5*sin(px.y*.091 - uHT*17. + px.x*.02);
      float n2 = sin(px.x*.047 + uHT*8.3 + sin(px.y*.027 - uHT*3.1)*1.6);
      uv += vec2(n1 * .0022, n2 * .0016) * m * clamp(r * 9., .6, 1.25); }
    vec3 c = clamp(texture2D(tAcc, uv).rgb + texture2D(tBloom, vUv).rgb * uBloom, 0., 6e4);
    { vec3 st = vec3(0.); float ws = 0.;   // анаморфный блик объектива: горизонтальная полоса только от самых ярких источников
      for (int i = -24; i <= 24; i++) { float x = float(i) / 24.; float w = exp(-abs(x) * 3.2); st += max(texture2D(tStreak, vec2(vUv.x + x * .34, vUv.y)).rgb - 2.0, 0.) * w; ws += w; }
      c += st / ws * vec3(.75, .85, 1.) * uStreak; }
    c *= uExp * (1. + uFlash);
    c = aces(c / 0.6);
    float l = dot(c, vec3(.2126,.7152,.0722));
    c = mix(vec3(l), c, uSat);
    c *= mix(uLo, vec3(1.), smoothstep(0., .5, l));
    c = mix(c, c*uHi, smoothstep(.45, 1., l)*.55);
    vec2 q = (vUv-.5)*vec2(uAspect, 1.); c *= 1. - uVig*smoothstep(.22, .95, length(q)*1.25);
    c = pow(max(c, 0.), vec3(1./2.2));
    float g = (h12(vUv*uRes + uSeed*17.13) + h12(vUv*uRes*1.37 - uSeed*5.7) - 1.) * .7;
    c += g * uGrain * (.55 + .45*(1.-l));
    gl_FragColor = vec4(c, 1.); }`,
  { tAcc: { value: rtAcc.texture }, tBloom: { value: bl[0].u.texture }, tStreak: { value: bl[3].d.texture }, uStreak: { value: 0.9 }, uExp: { value: 1 }, uBloom: { value: 0.12 }, uVig: { value: 0.24 }, uGrain: { value: 0.035 }, uSeed: { value: 0 }, uFlash: { value: 0 }, uAspect: { value: RW / RH }, uSat: { value: 1.05 }, uHeat: { value: 0 }, uHT: { value: 0 }, uHz: { value: new THREE.Vector3(.5, .5, .05) },
    uLo: { value: new THREE.Color(0.82, 0.9, 1.12) }, uHi: { value: new THREE.Color(1.06, 1.0, 0.92) }, uRes: { value: new THREE.Vector2(RW, RH) } });
const postScene = new THREE.Scene(), postCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mAcc); quad.frustumCulled = false; postScene.add(quad);
function pass(mat, target) { quad.material = mat; renderer.setRenderTarget(target); renderer.render(postScene, postCam); }

// ---------------------------------------------------------------- сцена, свет, воздух
const scene = new THREE.Scene();
scene.background = new THREE.Color(0x02040c);
const FOG = new THREE.Color(0x070c26);
scene.fog = new THREE.FogExp2(FOG, 0.011);
const camera = new THREE.PerspectiveCamera(40, RW / RH, 0.05, 3000);
// студия вокруг макета: мягкая дымка у горизонта и далёкие размытые огни ламп — не «край игрового уровня»
const hazeMat = new THREE.ShaderMaterial({ uniforms: { uI: { value: 1 } }, side: THREE.BackSide, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending, fog: false,
  vertexShader: `varying float vY; void main(){ vY = position.y; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.); }`,
  fragmentShader: `uniform float uI; varying float vY; void main(){ float a = smoothstep(150., 0., vY) * smoothstep(-60., -5., vY); gl_FragColor = vec4(vec3(.035, .06, .16) * a * uI, 1.); }` });
const haze = new THREE.Mesh(new THREE.CylinderGeometry(420, 420, 260, 64, 1, true), hazeMat); haze.position.y = 60; haze.renderOrder = -10; haze.frustumCulled = false; scene.add(haze);
const bokehTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'); const g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, '#fff'); g.addColorStop(0.55, 'rgba(255,255,255,0.8)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
const studioLights = [];
{ const r = rng(909); for (let i = 0; i < 0; i++) { const a = r() * Math.PI * 2, rad = 110 + r() * 85, warm = r() < 0.6, k = 0.8 + r() * 1.6;
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: bokehTex, color: warm ? new THREE.Color(1.0 * k, 0.68 * k, 0.38 * k) : new THREE.Color(0.5 * k, 0.66 * k, 1.0 * k), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
    sp.position.set(Math.cos(a) * rad, 2 + r() * 38, Math.sin(a) * rad); sp.scale.setScalar(1.5 + r() * 3.2); sp.userData.vz = 'Огни студии'; scene.add(sp); studioLights.push(sp); } }
camera.filmGauge = 35;

const LIN = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);
const C = {
  brandTL: LIN(0.0042, 0.1334, 1.2544), brandBR: LIN(0.0211, 0.0659, 0.6364), brandSide: LIN(0.0195, 0.0967, 0.8308),
  logoOrange: LIN(1.252, 0.285, 0.0007), logoWhite: LIN(2.47, 4.12, 4.83),
  orange: new THREE.Color('#FFB020'), warm: new THREE.Color(1.0, 0.6, 0.28), white: new THREE.Color(1, 1, 1),
};
const U = {
  uTime: { value: 0 }, uWin: { value: 1 }, uWarm: { value: new THREE.Color(1.0, 0.58, 0.26) }, uLogo: { value: 0 },
  uTL: { value: C.brandTL }, uBR: { value: C.brandBR }, uSide: { value: C.brandSide }, uGrid: { value: 0.25 },
  uPavGlow: { value: 0 }, uDim: { value: 1 },
  uSparkP: { value: new THREE.Vector3(0, -100, 0) }, uSparkI: { value: 0 },   // где искра и как ярко светит: листва рядом с ней тёплая
};

function makeEnv() {
  const s = new THREE.Scene();
  s.add(new THREE.Mesh(new THREE.BoxGeometry(100, 100, 100), new THREE.MeshBasicMaterial({ color: new THREE.Color(0.012, 0.018, 0.05), side: THREE.BackSide })));
  const panel = (w, h, col, pos) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide })); m.position.copy(pos); m.lookAt(0, 0, 0); s.add(m); };
  panel(42, 26, new THREE.Color(1.6, 2.0, 2.9), new V3(-34, 30, 30));    // большой холодный софтбокс (юго-запад, сверху)
  panel(70, 5, new THREE.Color(1.5, 0.75, 0.32), new V3(44, 6, -18));    // тёплая полоса (восток, низко)
  panel(34, 34, new THREE.Color(0.18, 0.3, 0.95), new V3(10, 48, -8));   // синее свечение сверху
  panel(20, 60, new THREE.Color(0.5, 0.6, 1.0), new V3(-10, 10, -48));   // слабый контровой (север)
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(s, 0.035).texture; pm.dispose(); return tex;
}
scene.environment = makeEnv();
scene.environmentIntensity = 0.42;

const key = new THREE.DirectionalLight(0xffffff, 2.6);
key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.bias = -0.00025; key.shadow.normalBias = 0.025;
key.shadow.camera.near = 1; key.shadow.camera.far = 600;
scene.add(key, key.target);
const hemi = new THREE.HemisphereLight(0x3550a8, 0x0d0816, 0.32); scene.add(hemi);
const sparkLight = new THREE.PointLight(0xffa64c, 0, 70, 2); scene.add(sparkLight);
const pavLight = new THREE.PointLight(0xffa24a, 0, 90, 2); pavLight.position.set(0, 2.2, 0); scene.add(pavLight);
const entryLight = new THREE.PointLight(0xffb060, 0, 30, 2); scene.add(entryLight);

// ---------------------------------------------------------------- материалы
function withWorldPos(sh) {
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP;')
    .replace('#include <project_vertex>', '#include <project_vertex>\n vec4 wpX = vec4(transformed, 1.0);\n #ifdef USE_INSTANCING\n wpX = instanceMatrix * wpX;\n #endif\n vWP = (modelMatrix * wpX).xyz;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
    varying vec3 vWP;
    float bh(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }
    float bn(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f); return mix(mix(bh(i), bh(i+vec2(1.,0.)), u.x), mix(bh(i+vec2(0.,1.)), bh(i+vec2(1.,1.)), u.x), u.y); }`);
}
// доска макета: тёмный лак ночью → фирменный градиент логотипа в финале
const boardMat = new THREE.MeshPhysicalMaterial({ color: 0x0b1850, roughness: 0.3, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.1 });
boardMat.onBeforeCompile = sh => {
  withWorldPos(sh);
  Object.assign(sh.uniforms, { uLogo: U.uLogo, uTL: U.uTL, uBR: U.uBR, uSide: U.uSide, uTime: U.uTime });
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
    uniform float uLogo; uniform vec3 uTL, uBR, uSide; float gTrack = 0., gDust = 0.;
    vec3 brandGrad(vec2 xz){ float t = clamp((xz.x + xz.y)/141.4*0.5 + 0.5, 0., 1.); return mix(mix(uTL, uSide, smoothstep(0., .5, t)), uBR, smoothstep(.5, 1., t)); }
    // разметка со сглаженным краем шириной в пиксель: без «лесенки» и рваных полос; вдали полосы сливаются в ровный тон
    float aaIn(float x, float h){ float w = fwidth(x) * .7 + 1e-5; return 1. - smoothstep(h - w, h + w, abs(x)); }
    float aaStr(float y){ float w = fwidth(y) + 1e-5; float s = smoothstep(.25 - w, .25 + w, abs(fract(y) - .5)); return mix(s, .5, smoothstep(.15, .45, w)); }
    float aaDash(float y, float on0){ float w = fwidth(y) + 1e-5, c = (on0 + 1.) * .5, h = (1. - on0) * .5; float d = abs(fract(y - c + .5) - .5); return mix(1. - smoothstep(h - w, h + w, d), 1. - on0, smoothstep(.15, .45, w)); }
    // край проезжей части — как roadSD в коде сцены: линия у бордюра идёт по настоящему краю и не пересекает дорогу там, где дороги сливаются
    float roadSDg(vec2 p){ float r = length(p), cEnd = 29. - 1.65;
      float sd = max(12.4 - r, r - 15.6);
      float aL = min(abs((p.x - p.y)*.70710678), abs((p.x + p.y)*.70710678));
      sd = min(sd, max(max(aL - 2.45, 14. - r), r - 39.36));
      sd = min(sd, max(abs(p.y + 29.) - 3.6, abs(p.x) - cEnd));
      sd = min(sd, max(abs(p.y - 29.) - 2.4, abs(p.x) - cEnd));
      sd = min(sd, max(abs(abs(p.x) - 29.) - 2.4, abs(p.y) - cEnd));
      float d = length(abs(p) - vec2(29.)); sd = min(sd, max(1.6 - d, d - 5.));
      return sd; }`)
    .replace('#include <color_fragment>', `#include <color_fragment>
    { vec2 w = vWP.xz; float paint = 0., r = length(w);   // разметка только на главных дорогах: проспекты, бульвары, кольцо, развязки
      float c1 = length(w - vec2(-29., -29.)), c2 = length(w - vec2(29., -29.)), c3 = length(w - vec2(29., 29.)), c4 = length(w - vec2(-29., 29.));
      float cd = min(min(c1, c2), min(c3, c4)), outCap = step(5.05, cd);
      float aL = min(abs((w.x - w.y)*.70710678), abs((w.x + w.y)*.70710678));
      float nB = abs(w.y + 29.), sB = abs(w.y - 29.), wB = abs(abs(w.x) - 29.);
      float inN = step(abs(w.x), 22.2), inW = step(abs(w.y), 22.2);   // осевые бульваров обрываются до слияния с проспектами у развязок
      // зебры: прямоугольник строго поперёк дороги, полосы вдоль движения — симметрично от оси, целые, с отступом
      // от бордюров; разметка под зеброй не рисуется; зебры не стоят там, где дороги сливаются у развязок
      float zm = 0., zb = 0.;
      for (int k = 0; k < 2; k++) { float sg = k == 0 ? 1. : -1.; float lat = (w.x - sg*w.y)*.70710678; float us = (w.x + sg*w.y)*.70710678, u = abs(us);
        float on = step(15.9, r) * step(r, 31.0);   // осевая проспекта — до зебры перед развязкой, дальше дороги сливаются
        paint += on * aaIn(lat, .045) * aaDash(us/1.1, .45);
        zb += (aaIn(u - 16.6, .45) + aaIn(u - 31.5, .45)) * aaIn(lat, 2.21) * aaStr(lat/.34);   // у кольца и перед развязкой
        zm = max(zm, aaIn(lat, 2.6) * (aaIn(u - 16.6, .6) + aaIn(u - 31.5, .6))); }
      paint += inN * (aaIn(w.y + 29., .03) + aaIn(nB - .09, .03));                                       // двойная сплошная северного бульвара
      paint += inN * aaIn(nB - 1.8, .035) * aaDash(w.x/1.1, .45);
      paint += inN * aaIn(w.y - 29., .045) * aaDash(w.x/1.1, .45);
      paint += inW * aaIn(abs(w.x) - 29., .045) * aaDash(w.y/1.1, .45);
      { float zx = aaIn(abs(w.x) - 19.5, .45), zy = aaIn(abs(w.y) - 19.5, .45);   // зебры бульваров — дальше от развязок, где к ним примыкают проспекты
        zb += zx * (aaIn(w.y + 29., 3.23) * aaStr((w.y + 29.)/.34) + aaIn(w.y - 29., 2.21) * aaStr((w.y - 29.)/.34));
        zb += zy * aaIn(abs(w.x) - 29., 2.21) * aaStr((abs(w.x) - 29.)/.34);
        zm = max(zm, aaIn(abs(w.x) - 19.5, .6) * max(step(nB, 3.7), step(sB, 2.5)));
        zm = max(zm, aaIn(abs(w.y) - 19.5, .6) * step(wB, 2.5)); }
      { float ang = atan(w.y, w.x), ra = step(12.4, r) * step(r, 15.6);   // кольцо вокруг площади
        float mouth = step(aL, 2.6);
        paint += ra * aaIn(r - 14., .04) * step(.45, fract(ang * 14. / 1.1)) * (1. - mouth);
        float ax = min(abs(w.x), abs(w.y));   // четыре перехода через кольцо к площади: полосы — дуги вдоль кольца, по центру дороги
        zb += ra * aaIn(ax, .5) * aaIn(r - 14., 1.53) * aaStr((r - 14.)/.34);
        zm = max(zm, step(12.3, r) * step(r, 15.7) * aaIn(ax, .65)); }
      paint += aaIn(roadSDg(w) + .15, .03);   // линия у бордюра — по всему краю проезжей части, на въездах сама разрывается
      paint = paint * (1. - clamp(zm, 0., 1.)) + zb;
      { float ca = 1. - outCap; float rd = cd;   // развязки вокруг памятников: полоса, края; въезды без края
        float nc = max(max(step(aL, 2.6) * step(r, 41.1), step(nB, 3.7) * step(abs(w.x), 29.)), max(step(sB, 2.5) * step(abs(w.x), 29.), step(wB, 2.5) * step(abs(w.y), 29.)));
        paint += ca * aaIn(rd - 3.3, .04) * step(.45, fract(atan(w.y - sign(w.y) * 29., w.x - sign(w.x) * 29.) * 3.3 / 1.1)) * (1. - clamp(zm, 0., 1.)); }   /* края развязки — общая линия у бордюра */
      { float tr = 0., du = 0.;   // следы жизни: колеи от шин и пыль у бордюров
        for (int k = 0; k < 2; k++) { float sg = k == 0 ? 1. : -1.; float lat = abs((w.x - sg*w.y)*.70710678); float u = (w.x + sg*w.y)*.70710678; float on = step(15.9, r) * step(r, 35.8);
          tr += on * (smoothstep(.17, .0, abs(lat - .62)) + smoothstep(.17, .0, abs(lat - 1.72))) * (.5 + .5*bn(vec2(u*.6, lat*3.)));
          du += on * smoothstep(1.85, 2.4, lat) * step(lat, 2.45) * bn(vec2(u*1.2, lat*2.)); }
        tr += inN * (smoothstep(.17, .0, abs(nB - .95)) + smoothstep(.17, .0, abs(nB - 2.6))) * (.5 + .5*bn(vec2(w.x*.6, nB*3.)));
        du += inN * smoothstep(3.0, 3.58, nB) * step(nB, 3.6) * bn(vec2(w.x*1.2, nB*2.));
        gTrack = clamp(tr, 0., 1.) * (1. - uLogo); gDust = clamp(du, 0., 1.) * (1. - uLogo);
        diffuseColor.rgb *= 1. - .48*gTrack; diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.32, .33, .36), gDust*.38); }
      paint = clamp(paint, 0., 1.) * (1. - uLogo);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.55, .56, .58), paint*.8); }
    { float streak = bn(vWP.xz*vec2(0.35, 6.)); diffuseColor.rgb *= 0.9 + 0.2*streak;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.), uLogo); }`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
    roughnessFactor = clamp(roughnessFactor + (bn(vWP.xz*1.3)-.5)*.16 + (bn(vWP.xz*11.)-.5)*.07 - .1*gTrack + .25*gDust, .26, 1.);   /* асфальт не зеркало: свет искры даёт мягкий отсвет, а не отдельную точку-солнце */`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
    totalEmissiveRadiance += brandGrad(vWP.xz) * uLogo;
    /* свет на дорогах — от фонарей вдоль главных дорог и аллей */`);
};
// стол студии: тёмно-синий, тонкая сетка и синее свечение, как на фирменной картинке
const tableMat = new THREE.MeshStandardMaterial({ color: 0x040822, roughness: 0.62, metalness: 0 });
tableMat.onBeforeCompile = sh => {
  withWorldPos(sh); sh.uniforms.uGrid = U.uGrid;
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uGrid;')
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
    { vec2 g = abs(fract(vWP.xz/10. + .5) - .5)*10.; vec2 fw = fwidth(vWP.xz)*1.2;
      float ln = max(1. - smoothstep(.06, .06 + fw.x, g.x), 1. - smoothstep(.06, .06 + fw.y, g.y));
      float glow = exp(-dot(vWP.xz - vec2(60., -40.), vWP.xz - vec2(60., -40.))/26000.);
      totalEmissiveRadiance += (vec3(.03,.05,.15)*ln*.55 + vec3(.012,.035,.16)*glow) * uGrid; }`);
};
const stoneMat = new THREE.MeshStandardMaterial({ color: 0x8a92a6, roughness: 0.78 });
const plasterMat = new THREE.MeshStandardMaterial({ color: 0xdfe2ea, roughness: 0.84 });
const metalDark = new THREE.MeshStandardMaterial({ color: 0x2a2f3a, roughness: 0.45, metalness: 1 });

// окна домов: сетка окон по граням, загорание по времени
function windowsOn(mat) {
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, { uTime: U.uTime, uWin: U.uWin, uWarm: U.uWarm, uDim: U.uDim });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
      attribute vec3 aSize; attribute vec3 aInfo; varying vec3 vLoc; varying vec3 vNo; varying vec3 vSz; varying vec3 vInfo;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
      vLoc = position; vNo = normal; vSz = aSize; vInfo = aInfo;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      uniform float uTime, uWin, uDim; uniform vec3 uWarm; varying vec3 vLoc; varying vec3 vNo; varying vec3 vSz; varying vec3 vInfo;
      float wh(vec2 p){ return fract(sin(dot(p, vec2(41.3, 289.1)))*43758.5453); }
      float winMask; vec3 winEmit;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      winMask = 0.; winEmit = vec3(0.);
      { vec3 an = abs(vNo);
        if (an.y < .5) {
          bool sx = an.x > an.z;
          float fx = sx ? vLoc.z*vSz.z : vLoc.x*vSz.x;
          float halfW = sx ? vSz.z*.5 : vSz.x*.5;
          float fy = (vLoc.y + .5)*vSz.y;
          float face = sx ? (vNo.x > 0. ? 1. : 2.) : (vNo.z > 0. ? 3. : 4.);
          float glassy = step(.5, vInfo.z);
          float style = floor(fract(vInfo.y*0.37)*3.);
          vec2 cell = glassy > .5 ? vec2(.55, .7) : vec2(.62, 1.);
          vec2 g = vec2(fx + 40., fy)/cell; vec2 id = floor(g); vec2 f = fract(g);
          float m = glassy > .5 ? step(.06, f.x)*step(f.x, .94)*step(.12, f.y)*step(f.y, .9)
                  : style < .5 ? step(.2, f.x)*step(f.x, .8)*step(.28, f.y)*step(f.y, .84)
                  : style < 1.5 ? step(.3, f.y)*step(f.y, .78)*(1. - step(.47, f.x)*step(f.x, .53))
                  : step(.32, f.x)*step(f.x, .68)*step(.1, f.y)*step(f.y, .92);
          float frameL = (1. - m) * (step(.14, f.x)*step(f.x, .86)*step(.22, f.y)*step(f.y, .9)) * (1. - glassy) * step(style, .5);
          m *= step(abs(fx), halfW - .2) * step(.95, fy) * step(fy, vSz.y - .3);
          float shop = step(abs(fx), halfW - .25) * step(.18, fy) * step(fy, .78) * (1. - glassy);
          float h1 = wh(id + face*17.3 + vInfo.y*91.7), h2 = wh(id.yx + face*3.1 + vInfo.y*13.9);
          float tl = vInfo.x + h1*1.4;
          float lit = smoothstep(tl, tl + .05, uTime) * step(h2, glassy > .5 ? .9 : .78);   // загораются, когда рядом прошла искра
          float on = max(lit, step(h2, .22) * step(.3, h1) * .7);                                 // часть окон горит с самого начала: в домах живут
          float flash = exp(-max(uTime - tl, 0.)*6.)*lit*1.2;
          float cold = step(.9, h1)*(1. - on);
          float shopOn = smoothstep(vInfo.x, vInfo.x + .1, uTime);
          vec3 warm = uWarm*(.55 + .9*h2);
          winMask = max(m, shop);
          winEmit = (m*(warm*(on + flash) + vec3(.35,.5,1.)*.22*cold) + shop*warm*1.3*shopOn) * uWin * uDim;
          /* цветных вывесок над витринами нет: узкая полоса издали рябила зелёными и розовыми точками вдоль дороги */
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.035,.045,.07), winMask);
          diffuseColor.rgb *= 1. + frameL*.18;
          float band = (1. - step(.07, fract(fy))) * step(1., fy) * (1. - glassy);
          diffuseColor.rgb *= 1. - band*.32;
          diffuseColor.rgb *= mix(.42, 1., smoothstep(0., .9, fy)) * mix(.8, 1., smoothstep(0., .28, halfW - abs(fx)));
          diffuseColor.rgb *= 1. + .16*step(vSz.y - .18, fy);
        } else {
          vec2 rp = vLoc.xz * vSz.xz, hs = vSz.xz * .5; float par = 1. - step(.09, min(hs.x - abs(rp.x), hs.y - abs(rp.y)));   // парапет по краю крыши
          diffuseColor.rgb *= mix(.5 + .12*fract(sin(dot(floor(vLoc.xz*vSz.xz*6.), vec2(12.9,78.2)))*43758.5), 1.08, par);
        } }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor = mix(roughnessFactor, .1, winMask);`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      totalEmissiveRadiance += winEmit;`);
  };
  return mat;
}

// ---------------------------------------------------------------- доска, стол, фон
const BOARD = 100, BR = 22;
function roundedRect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.absarc(x + w - r, y + r, r, -Math.PI / 2, 0, false);
  s.lineTo(x + w, y + h - r); s.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2, false);
  s.lineTo(x + r, y + h); s.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI, false);
  s.lineTo(x, y + r); s.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5, false);
  return s;
}
const boardGeo = new THREE.ExtrudeGeometry(roundedRect(BOARD, BOARD, BR), { depth: 2.6, bevelEnabled: true, bevelThickness: 0.35, bevelSize: 0.35, bevelSegments: 4, curveSegments: 64 });
boardGeo.rotateX(-Math.PI / 2); boardGeo.computeBoundingBox(); boardGeo.translate(0, -boardGeo.boundingBox.max.y, 0);
const board = new THREE.Mesh(boardGeo, boardMat); board.receiveShadow = true; board.castShadow = true;
board.userData.vz = 'Доска макета'; scene.add(board);
const TABLE_Y = boardGeo.boundingBox.min.y - boardGeo.boundingBox.max.y;
const table = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), tableMat);
table.rotation.x = -Math.PI / 2; table.position.y = TABLE_Y; table.receiveShadow = true; table.userData.vz = 'Стол студии'; scene.add(table);
const sky = new THREE.Mesh(new THREE.SphereGeometry(1500, 48, 24), new THREE.ShaderMaterial({
  side: THREE.BackSide, depthWrite: false, fog: false,
  uniforms: { uA: { value: new THREE.Color(0.006, 0.01, 0.035) }, uB: { value: new THREE.Color(0.02, 0.045, 0.16) }, uG: { value: 1 } },
  vertexShader: `varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform vec3 uA, uB; uniform float uG; varying vec3 vD; void main(){ float h = clamp(vD.y*.5+.5, 0., 1.);
    vec3 c = mix(uA, uB, smoothstep(.45, .9, h)); c += vec3(.03,.07,.3)*pow(max(dot(vD, normalize(vec3(.6,.35,-.7))), 0.), 6.)*uG; gl_FragColor = vec4(c, 1.); }`,
}));
sky.userData.vz = 'Студия (фон)'; scene.add(sky);

// ---------------------------------------------------------------- план города
const R2 = Math.SQRT1_2, BW = 6.7, BH = BW / 2;
const E = new V3(-R2, 0, -R2), PSIDE = new V3(R2, 0, -R2);
const CAPS = [[-29, -29], [29, -29], [29, 29], [-29, 29]];
const TV = [-38.5, -38.5];
const TVP = [TV[0] + 2.2 * Math.SQRT1_2, TV[1] - 2.2 * Math.SQRT1_2];   /* башня сдвинута с оси проспекта, чтобы не сливаться с минаретом; свободный от домов круг прежний */
function inBoard(x, z, m = 0) { const h = 50 - m, r = BR - m, ax = Math.abs(x), az = Math.abs(z); if (ax > h || az > h) return false; if (ax > h - r && az > h - r) { const dx = ax - (h - r), dz = az - (h - r); return dx * dx + dz * dz <= r * r; } return true; }
function distSeg(x, z, ax, az, bx, bz) { const vx = bx - ax, vz = bz - az; const t = clamp(((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz), 0, 1); return Math.hypot(ax + vx * t - x, az + vz * t - z); }
const dX = (x, z) => Math.min(distSeg(x, z, -29, -29, 29, 29), distSeg(x, z, 29, -29, -29, 29));
const STREETS = [-41, -29, -17, -5, 5, 17, 29, 41];
const SW = v => (v === -29 ? 9.6 : 2.5);   // полоса между кварталами по Z: у северного бульвара шире (бульвар 7,2 + тротуары)
// ---------------------------------------------------------------- главные дороги (остальные линии сетки — пешеходные аллеи)
// Машинные: 4 проспекта от кольца к памятникам (логотип X), кольцо вокруг площади, развязки вокруг памятников,
// бульвары между памятниками по квадрату (северный шире — по нему едет искра). Проезжая часть — доска макета,
// всё остальное — плиты тротуара высотой SIDEW (контур строится по roadSD = 0, круги круглые).
const SIDEW = 0.15, AV_HALF = 2.45, CAP_ISL = 1.6, CAP_R = 5.0, CAP_ARC = 2.6, RING_IN = 12.4, RING_OUT = 15.6, NAV_HALF = 3.6, BLV_HALF = 2.4;
const avLat = (x, z) => Math.min(Math.abs((x - z) * R2), Math.abs((x + z) * R2));
function roadSD(x, z) {   // знаковое расстояние до края проезжей части: меньше нуля — на дороге
  const r = Math.hypot(x, z), cEnd = 29 - CAP_ISL - 0.05;
  let sd = Math.max(RING_IN - r, r - RING_OUT);                                                          // кольцо вокруг площади
  sd = Math.min(sd, Math.max(avLat(x, z) - AV_HALF, 14 - r, r - (41.01 - CAP_ISL - 0.05)));                 // проспекты к памятникам
  sd = Math.min(sd, Math.max(Math.abs(z + 29) - NAV_HALF, Math.abs(x) - cEnd));                            // северный бульвар
  sd = Math.min(sd, Math.max(Math.abs(z - 29) - BLV_HALF, Math.abs(x) - cEnd));                            // южный
  sd = Math.min(sd, Math.max(Math.abs(Math.abs(x) - 29) - BLV_HALF, Math.abs(z) - cEnd));                  // западный и восточный
  for (const [cx, cz] of CAPS) { const d = Math.hypot(x - cx, z - cz); sd = Math.min(sd, Math.max(CAP_ISL - d, d - CAP_R)); }   // развязки
  return sd;
}
const SWX = v => 2.5;

const bld = [];           // дома: {x,z,w,d,h,rot,glass,kind}
const R = rng(20261130);
function canPlace(x, z, w, d) {   // лот: тротуар не уже 0,9 от любой главной дороги, площадь с кольцом свободна
  const hd = Math.hypot(w, d) / 2;
  if (!inBoard(x, z, 2.2 + hd * 0.6) || Math.hypot(x, z) < 17.2 + hd * 0.8) return false;
  for (const fx of [-0.5, 0, 0.5]) for (const fz of [-0.5, 0, 0.5]) if (roadSD(x + fx * w, z + fz * d) < 0.9) return false;
  if (Math.hypot(x - TV[0], z - TV[1]) < 4.5 + hd) return false;
  return true;
}
// кварталы сетки
{
  const xs = [-47, ...STREETS, 47];
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < xs.length - 1; j++) {
    const x0 = xs[i] + (i > 0 ? SWX(xs[i]) / 2 : 0), x1 = xs[i + 1] - (i + 1 < xs.length - 1 ? SWX(xs[i + 1]) / 2 : 0);
    const z0 = xs[j] + (j > 0 ? SW(xs[j]) / 2 : 0), z1 = xs[j + 1] - (j + 1 < xs.length - 1 ? SW(xs[j + 1]) / 2 : 0);
    const bw = x1 - x0, bd = z1 - z0; if (bw < 2.5 || bd < 2.5) continue;
    const nx = Math.max(1, Math.round(bw / (3.6 + R() * 1.6))), nz = Math.max(1, Math.round(bd / (3.6 + R() * 1.6)));
    for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
      const lx0 = x0 + bw * a / nx + 0.42, lx1 = x0 + bw * (a + 1) / nx - 0.42;
      const lz0 = z0 + bd * b / nz + 0.42, lz1 = z0 + bd * (b + 1) / nz - 0.42;
      const cx = (lx0 + lx1) / 2, cz = (lz0 + lz1) / 2, w = lx1 - lx0, d = lz1 - lz0;
      if (w < 1.4 || d < 1.4) continue;
      const hd = Math.hypot(w, d) / 2;
      if (!canPlace(cx, cz, w, d)) continue;
      let h = 2.4 + R() * 5.5; if (R() < 0.16) h += 4 + R() * 6;
      let glass = 0;
      if (cx > 4 && cx < 28 && cz > -25.5 && cz < -18) { h = 15 + R() * 15; glass = 1; }        // «Ташкент-Сити» у проспекта
      if (cx < -30 && cz > 4 && cz < 20 && R() < 0.5) { h = 12 + R() * 9; glass = 1; }
      bld.push({ x: cx, z: cz, w: w * (0.86 + R() * 0.14), d: d * (0.86 + R() * 0.14), h, rot: 0, glass, kind: 'grid' });
    }
  }
}
const ARMS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
// дозаполнение кварталов: свободные места занимают дома (растр занятости 0,25 см).
// Вдоль проспектов — ряд домов фасадом к проспекту, дальше — дома по сетке. Дома, которые в каком-то кадре
// заслоняют искру или встают на пути камеры, понижаются или убираются после расчёта камеры (clearSight в init).
{
  const N = 400, S = 0.25, occ = new Uint8Array(N * N), RI = rng(20261201);
  const free = (x, z) => inBoard(x, z, 1.4) && roadSD(x, z) > 0.9 && Math.hypot(x, z) > 17.2 && Math.hypot(x - TV[0], z - TV[1]) > 4.6 && Math.hypot(x - TVP[0], z - TVP[1]) > 4.6;
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (!free(-50 + (i + 0.5) * S, -50 + (j + 0.5) * S)) occ[j * N + i] = 1;
  const cellsOf = (b, pad, fn) => {   // клетки прямоугольника дома с поворотом; fn вернул false — прервать
    const c = Math.cos(b.rot), s = Math.sin(b.rot), hw = b.w / 2 + pad, hd = b.d / 2 + pad, Rr = Math.hypot(hw, hd);
    const i0 = Math.max(0, Math.floor((b.x - Rr + 50) / S)), i1 = Math.min(N - 1, Math.floor((b.x + Rr + 50) / S));
    const j0 = Math.max(0, Math.floor((b.z - Rr + 50) / S)), j1 = Math.min(N - 1, Math.floor((b.z + Rr + 50) / S));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const x = -50 + (i + 0.5) * S - b.x, z = -50 + (j + 0.5) * S - b.z, lx = x * c - z * s, lz = x * s + z * c;
      if (Math.abs(lx) <= hw && Math.abs(lz) <= hd && fn(j * N + i) === false) return false;
    }
    return true;
  };
  bld.forEach(b => cellsOf(b, 0.45, k => { occ[k] = 1; }));
  const place = b => { if (!cellsOf(b, 0.2, k => !occ[k])) return false; cellsOf(b, 0.45, k => { occ[k] = 1; }); b.infill = true; bld.push(b); return true; };
  const capH = (x, z, h) => Math.min(h, 3 + 0.45 * Math.max(0, Math.hypot(x, z) - 17.2));   // у площади ниже: павильон виден на общих планах
  const city = (x, z) => x > 4 && x < 28 && z > -25.5 && z < -18;                             // «Ташкент-Сити» у северного проспекта
  for (const [sx, sz] of ARMS) {   // фасадом к проспекту: местная ось z — вдоль проспекта
    const ax = new V3(sx * R2, 0, sz * R2), nrm = new V3(-ax.z, 0, ax.x), rot = Math.atan2(ax.x, ax.z);
    for (const side of [-1, 1]) for (let u = 15.2; u < 37.5;) {
      let ok = false;
      for (let k = 0; k < 5 && !ok; k++) {   // между перекрёстками места мало: не влез большой — пробуем дом поменьше
        const along = Math.max(1.5, (1.8 + RI() * 2.2) * (1 - 0.12 * k)), dep = Math.max(1.4, (2.0 + RI() * 1.8) * (1 - 0.1 * k)), off = AV_HALF + 1.0 + dep / 2, uc = u + along / 2;
        const x = ax.x * uc + nrm.x * off * side, z = ax.z * uc + nrm.z * off * side;
        const h = along < 2.2 ? 1.4 + RI() * 1.0 : capH(x, z, 3.4 + RI() * 4.2 + (RI() < 0.14 ? 3.5 + RI() * 5 : 0));   /* маленький — лавка в один-два этажа */
        if (place({ x, z, w: dep, d: along, h, rot, glass: RI() < 0.1 ? 1 : 0, kind: 'front' })) { u += along + 0.3 + RI() * 0.35; ok = true; }
      }
      if (!ok) u += 0.4;
    }
  }
  for (let j = 0; j < N; j += 2) for (let i = 0; i < N; i += 2) {   // остальное — по сетке, от больших домов к малым
    if (occ[j * N + i]) continue;
    const x = -50 + i * S, z = -50 + j * S;
    for (let k = 0; k < 6; k++) {
      const w = 3.9 - k * 0.48 + RI() * 0.5, d = 3.9 - k * 0.48 + RI() * 0.5, cx = x + w / 2, cz = z + d / 2, gl = city(cx, cz) ? 1 : 0;
      const h = gl ? 10 + RI() * 12 : Math.max(w, d) < 2.2 ? 1.2 + RI() * 1.2 : capH(cx, cz, 2.0 + RI() * 4.4 + (RI() < 0.12 ? 3 + RI() * 6 : 0));
      if (place({ x: cx, z: cz, w, d, h, rot: 0, glass: gl, kind: 'infill' })) break;
    }
  }
}
log('buildings', bld.length, 'infill', bld.filter(b => b.infill).length);

// ---------------------------------------------------------------- путь искры
const I0 = new V3(-5.8 + 1.06, 0, -5.8 - 1.06);
function buildSparkPath() {
  const pts = [], push = (x, z) => pts.push(new V3(x, 0, z));
  const line = (a, b, step = 0.25) => { const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)); for (let i = 1; i <= n; i++) push(lerp(a[0], b[0], i / n), lerp(a[1], b[1], i / n)); };
  const arc = (cx, cz, r, d0, d1) => { const n = Math.ceil(Math.abs(d1 - d0) / 2); for (let i = 1; i <= n; i++) { const a = THREE.MathUtils.degToRad(lerp(d0, d1, i / n)); push(cx + r * Math.cos(a), cz + r * Math.sin(a)); } };
  const mk = {};
  const RA = CAP_ARC, NW = (u, l) => [E.x * u + PSIDE.x * l, E.z * u + PSIDE.z * l], NE = (u, l) => [R2 * u + R2 * l, -R2 * u + R2 * l];   // u — от центра, l — вбок
  push(I0.x, I0.z);
  line([I0.x, I0.z], NW(35.6, 1.5));                                                   // по своей полосе проспекта до развязки
  line(NW(35.6, 1.5), [-29 + RA * R2, -29 - RA * R2]); mk.cap1In = pts.length - 1;      // въезд на круг
  arc(-29, -29, RA, -45, -270); mk.cap1Out = pts.length - 1;                            // вокруг часовой башни по дороге, мимо постамента
  line([-29, -29 + RA], [29, -29 + RA]); mk.cap2In = pts.length - 1;                    // северный бульвар
  arc(29, -29, RA, 90, -135); mk.cap2Out = pts.length - 1;                              // вокруг обелиска
  line([pts[pts.length - 1].x, pts[pts.length - 1].z], NE(35.6, -1.5));                // съезд на свою полосу проспекта
  let x = pts[pts.length - 1].x, z = pts[pts.length - 1].z;
  while (Math.hypot(x, z) > 9.4) { x -= R2 * 0.25; z += R2 * 0.25; push(x, z); }
  mk.plazaIn = pts.length - 1;
  const th0 = Math.atan2(z, x) * 180 / Math.PI, th1 = -135 - 360;
  const n = Math.ceil(Math.abs(th1 - th0) / 1.2);
  for (let i = 1; i <= n; i++) { const u = i / n, a = THREE.MathUtils.degToRad(lerp(th0, th1, u)), r = lerp(9.4, 7.5, s5(0, 1, u)); push(r * Math.cos(a), r * Math.sin(a)); }
  mk.spiralEnd = pts.length - 1;
  for (let r = 7.25; r >= 5.4; r -= 0.25) push(E.x * r, E.z * r);
  mk.end = pts.length - 1;
  for (let it = 0; it < 6; it++) { const c = pts.map(p => p.clone()); for (let i = 1; i < pts.length - 1; i++) pts[i].set((c[i - 1].x + 2 * c[i].x + c[i + 1].x) / 4, 0, (c[i - 1].z + 2 * c[i].z + c[i + 1].z) / 4); }
  const poly = new Poly(pts); const Sm = {}; for (const k in mk) Sm[k] = poly.s[mk[k]];
  return { poly, S: Sm };
}
const SP = buildSparkPath();
log('spark path', SP.poly.L.toFixed(1), JSON.stringify(Object.fromEntries(Object.entries(SP.S).map(([k, v]) => [k, +v.toFixed(1)]))));
const T_IMPACT = 8.0, T_SLOW_END = 9.23, T_IGNITE = 48.0;   // 9.23 — вход бита музыки, 48.0 — кульминация
const sKeys = [[T_SLOW_END, 0], [T_SLOW_END + 0.65, 1.1], [11.4, 2.45], [11.95, 2.62], [12.4, 3.6], [14.31, 8.45], [17.0, 15.6], [18.6, 20.2], [21.6, 28.4], [23.0, SP.S.cap1In], [25.2, SP.S.cap1Out],
  [27.0, SP.S.cap1Out + 6], [31.5, SP.S.cap1Out + 26], [34.5, SP.S.cap1Out + 42], [36.6, SP.S.cap2In], [39.0, SP.S.cap2Out], [41.5, SP.S.cap2Out + 10],
  [44.0, SP.S.plazaIn], [45.2, SP.S.plazaIn + 22], [46.4, SP.S.plazaIn + 44], [47.2, SP.S.spiralEnd - 4], [47.75, SP.S.end - 0.25], [48.0, SP.S.end]];
const sparkS = monotone(sKeys.map(k => k[0]), sKeys.map(k => k[1]));
// время мира: замедление ×22 на ударе (таблица интеграла скорости мира)
const SLOW = 22;
let WARP_TABLE = null;
{
  const dt = 1 / 600, n = Math.ceil(DUR / dt) + 2, tab = new Float32Array(n); let w = 0;
  for (let i = 0; i < n; i++) {
    tab[i] = w; const t = i * dt;
    const k = 1 - (1 - 1 / SLOW) * (sstep(T_IMPACT - 0.001, T_IMPACT + 0.06, t) * (1 - sstep(T_SLOW_END - 0.14, T_SLOW_END, t)));
    w += k * dt;
  }
  WARP_TABLE = { dt, tab };
}
function warpLookup(t) { const { dt, tab } = WARP_TABLE; const f = clamp(t / dt, 0, tab.length - 2), i = Math.floor(f); return lerp(tab[i], tab[i + 1], f - i); }
const W_IMPACT = warpLookup(T_IMPACT);

// вращение катящегося шара: таблица ориентаций по длине пути
const SPARK_R = 0.8;
const ROLLQ = []; { const q = new THREE.Quaternion(), tmp = new THREE.Quaternion(), ax = new V3(), d = new V3(); for (let s = 0; s <= SP.poly.L + 0.05; s += 0.05) { ROLLQ.push(q.clone()); SP.poly.dir(s, d); ax.set(d.z, 0, -d.x).normalize(); tmp.setFromAxisAngle(ax, 0.05 / SPARK_R); q.premultiply(tmp); } }
function rollQ(s, out) { const f = clamp(s / 0.05, 0, ROLLQ.length - 1.001), i = Math.floor(f); return out.copy(ROLLQ[i]).slerp(ROLLQ[i + 1], f - i); }

function SparkTmp() { return { pos: new V3(), dir: new V3(), side: new V3(), s: 0, vis: 0, squash: 1, q: new THREE.Quaternion(), speed: 0 }; }
const SPK = SparkTmp();
const FALL_FROM = new V3(I0.x + PSIDE.x * 5 - E.x * 3.3, 21, I0.z + PSIDE.z * 5 - E.z * 3.3);   /* метеор сверху-слева, весь путь внутри кадра */   /* метеор из-за павильона: весь путь до площади помещается в кадр */
// замах перед погоней: искра откатывается назад (11,4–11,9 с) и срывается вперёд на сильную долю 12,0 с
function sparkRock(t) { if (t < 11.4 || t > 12.14) return 0; return t < 11.9 ? -0.55 * s5(11.4, 11.9, t) : -0.55 * (1 - s5(11.9, 12.14, t)); }
function sparkState(t, o = SPK, rock = true) {
  o.squash = 1; o.vis = 1;
  if (t < 7.05) { o.vis = 0; o.pos.copy(FALL_FROM); o.dir.copy(E); o.s = 0; o.speed = 0; }
  else if (t < T_IMPACT) {
    const u = sat((t - 7.05) / (T_IMPACT - 7.05));
    o.pos.copy(FALL_FROM).lerp(new V3(I0.x, SPARK_R, I0.z), u * u);
    o.dir.copy(E); o.s = 0; o.speed = 2 * u * FALL_FROM.distanceTo(I0) / (T_IMPACT - 7.05);
    o.q.setFromAxisAngle(new V3(0.3, 1, 0.2).normalize(), t * 9);
  } else if (t < T_SLOW_END) {
    const wl = warpLookup(t) - W_IMPACT;
    const comp = wl < 0.03 ? sstep(0, 0.03, wl) : 1 - sstep(0.03, 0.075, wl) * 1.12;
    o.squash = 1 - 0.3 * comp;
    o.pos.set(I0.x, SPARK_R * o.squash, I0.z); o.dir.copy(E); o.s = 0; o.speed = 0;
    rollQ(0, o.q);
  } else {
    const s = sparkS(t); o.s = s; const sr = s + (rock ? sparkRock(t) : 0);
    SP.poly.at(sr, o.pos); SP.poly.dir(sr, o.dir, 1.6);
    let y = 0;
    const b1 = T_SLOW_END + 0.45, b2 = b1 + 0.22;
    if (t < b1) { const u = (t - T_SLOW_END) / 0.45; y = 4 * 1.35 * u * (1 - u); }
    else if (t < b2) { const u = (t - b1) / 0.22; y = 4 * 0.3 * u * (1 - u); }
    if (t > 47.55 && t < 47.95) { const u = (t - 47.55) / 0.4; y = Math.abs(Math.sin(u * Math.PI * 2)) * 0.28 * (1 - u * 0.5); }
    o.pos.y = SPARK_R + y + (s > SP.S.spiralEnd ? 0.405 * sat((7.65 - Math.hypot(o.pos.x, o.pos.z)) / 0.75) : 0);
    o.speed = (sparkS(t + 0.02) - sparkS(t - 0.02)) / 0.04;
    rollQ(sr, o.q);
    if (t > 48.0) o.vis = 1 - sstep(48.0, 48.15, t);
  }
  o.side.set(-o.dir.z, 0, o.dir.x);
  return o;
}
// момент, когда искра ближе всего к точке (для загорания окон и фонарей)
const PASS = []; for (let t = T_SLOW_END; t <= 48.0; t += 0.05) { const s = sparkS(t); const p = SP.poly.at(s); PASS.push([p.x, p.z, t]); }
function passTime(x, z, maxD = 1e9) { let best = 1e9, bt = 1e9; for (let i = 0; i < PASS.length; i += 2) { const d = Math.hypot(PASS[i][0] - x, PASS[i][1] - z); if (d < best) { best = d; bt = PASS[i][2]; } } return best <= maxD ? { t: bt, d: best } : null; }
function litTime(x, z, wave = 9, reach = 34) {
  const p = passTime(x, z, reach); let t = 1e9;
  if (p) t = p.t + p.d / wave;
  t = Math.min(t, T_IGNITE + 0.05 + Math.hypot(x, z) / 38);
  return t;
}

// ---------------------------------------------------------------- дома (инстансы)
const unitBox = new RoundedBoxGeometry(1, 1, 1, 2, 0.045);
function buildingMesh(list, mat, name) {
  const g = unitBox.clone();
  const n = list.length;
  const aSize = new Float32Array(n * 3), aInfo = new Float32Array(n * 3);
  list.forEach((b, i) => { aSize.set([b.w, b.h, b.d], i * 3); aInfo.set([b.lit, b.seed, b.glass], i * 3); });
  g.setAttribute('aSize', new THREE.InstancedBufferAttribute(aSize, 3));
  g.setAttribute('aInfo', new THREE.InstancedBufferAttribute(aInfo, 3));
  const m = new THREE.InstancedMesh(g, mat, n); m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false;
  const tones = [[1, 0.99, 0.97], [0.96, 0.9, 0.8], [0.86, 0.87, 0.9], [0.95, 0.82, 0.72], [0.82, 0.86, 0.92], [0.98, 0.94, 0.86],
    [0.8, 0.52, 0.42], [0.9, 0.8, 0.62], [0.68, 0.7, 0.74]];   // кирпич, песчаник, серый бетон — город не из одного гипса
  list.forEach((b, i) => { const tt = b.glass ? [1, 1, 1] : tones[Math.floor(hash1(i * 5.31 + 0.7) * tones.length)]; const k = 0.92 + hash1(i * 2.17) * 0.12; m.setColorAt(i, new THREE.Color(tt[0] * k, tt[1] * k, tt[2] * k)); });
  m.userData.vz = name; m.userData.list = list; scene.add(m); return m;
}
bld.forEach((b, i) => { b.seed = hash1(i * 3.7 + 1.3) * 10; b.lit = litTime(b.x, b.z); b.sinkT = 52.55 + 1.25 * (1 - sat(Math.hypot(b.x, b.z) / 70)) + hash1(i) * 0.12; });
const bWhite = bld.filter(b => !b.glass), bGlass = bld.filter(b => b.glass);
const matWhite = windowsOn(new THREE.MeshStandardMaterial({ color: 0xdfe3ec, roughness: 0.82, metalness: 0 }));
const matGlass = windowsOn(new THREE.MeshPhysicalMaterial({ color: 0x2b55c8, roughness: 0.22, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08 }));
const meshWhite = buildingMesh(bWhite, matWhite, 'Дома (гипс)');
const meshGlass = buildingMesh(bGlass, matGlass, 'Башни (синее стекло)');

const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new V3(), _p = new V3(), _e = new THREE.Euler();
const roofBits = []; bld.forEach((b, i) => { if (b.glass) return; const n = 1 + Math.floor(hash1(i * 7.7) * 3); for (let k = 0; k < n; k++) { const sw = 0.25 + hash1(i * 3.1 + k) * 0.55, sd = 0.25 + hash1(i * 4.3 + k * 2) * 0.55, sh = 0.18 + hash1(i * 9.1 + k) * 0.45; roofBits.push({ b, ox: (hash1(i * 1.9 + k * 3.3) - 0.5) * Math.max(0, b.w - sw - 0.4), oz: (hash1(i * 2.9 + k * 5.1) - 0.5) * Math.max(0, b.d - sd - 0.4), sw, sd, sh }); } });
const roofMesh = new THREE.InstancedMesh(new RoundedBoxGeometry(1, 1, 1, 1, 0.04), new THREE.MeshStandardMaterial({ color: 0x8b8f98, roughness: 0.7 }), roofBits.length);
roofMesh.castShadow = true; roofMesh.receiveShadow = true; roofMesh.frustumCulled = false; roofMesh.userData.vz = 'Техника на крышах'; scene.add(roofMesh);
function setBuildingMatrices(t) {
  const put = (mesh, list) => {
    list.forEach((b, i) => {
      if (b.drop) { mesh.setMatrixAt(i, ZERO_M); return; }   // дом-дозаполнение, который заслонял бы искру или камеру
      const sink = (b.h + 0.6) * s5(b.sinkT, b.sinkT + 0.85, t);
      _q.setFromEuler(_e.set(0, b.rot, 0)); _p.set(b.x, b.h / 2 + SIDEW - sink, b.z); _s.set(b.w, b.h, b.d);   /* дом стоит на плите тротуара */
      mesh.setMatrixAt(i, _m.compose(_p, _q, _s));
    });
    mesh.instanceMatrix.needsUpdate = true;
  };
  put(meshWhite, bWhite); put(meshGlass, bGlass);
  roofBits.forEach((r, i) => { const b = r.b; if (b.drop) { roofMesh.setMatrixAt(i, ZERO_M); return; } const sink = (b.h + 1.4) * s5(b.sinkT, b.sinkT + 0.85, t); _q.setFromEuler(_e.set(0, b.rot, 0));
    const c = Math.cos(b.rot), sn = Math.sin(b.rot); _p.set(b.x + r.ox * c + r.oz * sn, b.h + SIDEW + r.sh / 2 - sink, b.z - r.ox * sn + r.oz * c); _s.set(r.sw, r.sh, r.sd); roofMesh.setMatrixAt(i, _m.compose(_p, _q, _s)); });
  roofMesh.instanceMatrix.needsUpdate = true;
}
const ZERO_M = new THREE.Matrix4().makeScale(0, 0, 0);

// ---------------------------------------------------------------- проспекты: тротуары, деревья, фонари
const props = [];  // всё, что уходит в доску в финале: {obj, base:y, h, sinkT}
function sinkT(x, z, i = 0) { return 52.55 + 1.25 * (1 - sat(Math.hypot(x, z) / 70)) + hash1(i * 1.7 + x) * 0.12; }
// тротуары: всё, что не главная дорога, — плита высотой SIDEW с бордюром. Контур — линия roadSD = 0, найденная
// по сетке 0,1 (marching squares) и упрощённая: кольцо и развязки круглые, края проспектов прямые.
function boardSD(x, z) { const h = 50 - 0.75, r = BR - 0.75, qx = Math.abs(x) - (h - r), qz = Math.abs(z) - (h - r); return -(Math.hypot(Math.max(qx, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qz), 0) - r); }
const slabLoops = (() => {
  const S = 0.1, N = 1001, X = i => -50 + i * S, f = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) f[j * N + i] = Math.min(roadSD(X(i), X(j)), boardSD(X(i), X(j)));
  const pt = new Map(), adj = new Map();
  const P = (i0, j0, i1, j1) => { const a = f[j0 * N + i0], b = f[j1 * N + i1], k = a / (a - b); return [X(i0) + (X(i1) - X(i0)) * k, X(j0) + (X(j1) - X(j0)) * k]; };
  const Hk = (i, j) => { const k = 'h' + i + '_' + j; if (!pt.has(k)) pt.set(k, P(i, j, i + 1, j)); return k; };
  const Vk = (i, j) => { const k = 'v' + i + '_' + j; if (!pt.has(k)) pt.set(k, P(i, j, i, j + 1)); return k; };
  const link = (a, b) => { if (!adj.has(a)) adj.set(a, []); if (!adj.has(b)) adj.set(b, []); adj.get(a).push(b); adj.get(b).push(a); };
  for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
    const a0 = f[j * N + i] > 0, a1 = f[j * N + i + 1] > 0, a2 = f[(j + 1) * N + i + 1] > 0, a3 = f[(j + 1) * N + i] > 0;
    const c = (a0 ? 1 : 0) | (a1 ? 2 : 0) | (a2 ? 4 : 0) | (a3 ? 8 : 0); if (c === 0 || c === 15) continue;
    const B = () => Hk(i, j), T = () => Hk(i, j + 1), L = () => Vk(i, j), Rr = () => Vk(i + 1, j);
    const mid = (f[j * N + i] + f[j * N + i + 1] + f[(j + 1) * N + i + 1] + f[(j + 1) * N + i]) / 4 > 0;
    switch (c) {
      case 1: case 14: link(L(), B()); break;   case 2: case 13: link(B(), Rr()); break;
      case 3: case 12: link(L(), Rr()); break;  case 4: case 11: link(Rr(), T()); break;
      case 6: case 9: link(B(), T()); break;    case 7: case 8: link(L(), T()); break;
      case 5: if (mid) { link(B(), Rr()); link(T(), L()); } else { link(L(), B()); link(Rr(), T()); } break;
      case 10: if (mid) { link(L(), B()); link(Rr(), T()); } else { link(B(), Rr()); link(T(), L()); } break;
    }
  }
  const dp = (pts, eps) => {   // упрощение Дугласа–Пекера (незамкнутая цепочка)
    if (pts.length < 3) return pts; const [ax, az] = pts[0], [bx, bz] = pts[pts.length - 1], L = Math.hypot(bx - ax, bz - az) || 1e-9;
    let mi = 0, md = 0; for (let k = 1; k < pts.length - 1; k++) { const d = Math.abs((bx - ax) * (az - pts[k][1]) - (ax - pts[k][0]) * (bz - az)) / L; if (d > md) { md = d; mi = k; } }
    return md > eps ? dp(pts.slice(0, mi + 1), eps).slice(0, -1).concat(dp(pts.slice(mi), eps)) : [pts[0], pts[pts.length - 1]]; };
  const loops = [], seen = new Set();
  for (const k0 of adj.keys()) { if (seen.has(k0)) continue; const loop = []; let prev = null, cur = k0;
    while (!seen.has(cur)) { seen.add(cur); loop.push(pt.get(cur)); const nb = adj.get(cur); const nx = nb[0] !== prev ? nb[0] : nb[1]; prev = cur; cur = nx; if (cur === undefined) break; }
    if (loop.length < 8) continue;
    let far = 0, fd = 0; for (let k = 1; k < loop.length; k++) { const d = Math.hypot(loop[k][0] - loop[0][0], loop[k][1] - loop[0][1]); if (d > fd) { fd = d; far = k; } }
    const sim = dp(loop.slice(0, far + 1), 0.012).slice(0, -1).concat(dp(loop.slice(far).concat([loop[0]]), 0.012).slice(0, -1));
    let a = 0; for (let k = 0; k < sim.length; k++) { const q = sim[k], r = sim[(k + 1) % sim.length]; a += q[0] * r[1] - r[0] * q[1]; }
    if (Math.abs(a / 2) > 0.3) loops.push(sim);
  }
  return loops;
})();
const slabPieces = (() => {   // контур внутри другого контура — дыра
  const inside = (p, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const [xi, zi] = poly[i], [xj, zj] = poly[j]; if ((zi > p[1]) !== (zj > p[1]) && p[0] < (xj - xi) * (p[1] - zi) / (zj - zi) + xi) c = !c; } return c; };
  const depth = slabLoops.map((l, i) => slabLoops.reduce((n, m, j) => n + (j !== i && inside(l[0], m) ? 1 : 0), 0));
  return slabLoops.map((l, i) => depth[i] % 2 ? null : { outer: l, holes: slabLoops.filter((m, j) => depth[j] === depth[i] + 1 && inside(m[0], l)) }).filter(Boolean);
})();
const pavingMat = new THREE.MeshStandardMaterial({ color: 0x7c869d, roughness: 0.82 });
pavingMat.onBeforeCompile = sh => {   // плитка 0,26 см со швами; аллеи — тёплая кладка вдоль аллеи; кольцо у площади — концентрический камень; бордюр светлее
  withWorldPos(sh);
  sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
    { vec3 wn = normalize(cross(dFdx(vWP), dFdy(vWP))); vec2 w = vWP.xz; float r = length(w);
      if (abs(wn.y) > .5) {
        float SLm[8]; SLm[0] = -41.; SLm[1] = -29.; SLm[2] = -17.; SLm[3] = -5.; SLm[4] = 5.; SLm[5] = 17.; SLm[6] = 29.; SLm[7] = 41.;
        float ax = 1e3, az = 1e3; for (int i = 0; i < 8; i++) { ax = min(ax, abs(w.x - SLm[i])); az = min(az, abs(w.y - SLm[i])); }
        float alley = step(17., r) * max(step(ax, 1.25), step(az, 1.25));
        float ring = step(10., r) * step(r, 12.45);
        vec2 g = w / .26; vec2 f = abs(fract(g) - .5); float joint = smoothstep(.41, .48, max(f.x, f.y)); float tone = .88 + .16 * bh(floor(g));
        if (alley > .5) {   // кладка вдоль аллеи (кирпич 0,36 × 0,18 со сдвигом рядов), по оси — тёмная брусчатка
          vec2 q = ax < az ? vec2(w.y, w.x) : w; q /= vec2(.36, .18); q.x += .5 * mod(floor(q.y), 2.); vec2 fq = abs(fract(q) - .5);
          joint = smoothstep(.43, .49, max(fq.x * .5 + .25, fq.y)); tone = .9 + .14 * bh(floor(q) + 3.1);
          diffuseColor.rgb *= vec3(1.16, 1.06, .93); diffuseColor.rgb *= 1. - .35 * step(min(ax, az), .13);
        } else if (ring > .5) {   // кольцо у площади: камень кольцами по 0,45 и лучами
          float rr = abs(fract(r / .45) - .5), ry = abs(fract(atan(w.y, w.x) / 6.2831853 * 96. + floor(r / .45) * .5) - .5);
          joint = 1. - smoothstep(.0, .06, min(rr * .9, ry * r * .1)); tone = .9 + .12 * bh(vec2(floor(r / .45), floor(atan(w.y, w.x) * 15.3)));
          diffuseColor.rgb *= vec3(1.08, 1.05, 1.0);
        }
        diffuseColor.rgb *= tone * (1. - .32 * joint) * (.92 + .16 * bn(w * .7));
      } else diffuseColor.rgb *= 1.3; }`);
};
const slabs = new THREE.Mesh(mergeGeometries(slabPieces.map(p => { const sh = new THREE.Shape(p.outer.map(([x, z]) => new THREE.Vector2(x, -z))); for (const h of p.holes) sh.holes.push(new THREE.Path(h.map(([x, z]) => new THREE.Vector2(x, -z)))); const g = new THREE.ExtrudeGeometry(sh, { depth: SIDEW, bevelEnabled: false, curveSegments: 1 }); g.rotateX(-Math.PI / 2); return g; })), pavingMat);
slabs.receiveShadow = true; slabs.userData.vz = 'Тротуары кварталов'; scene.add(slabs);
log('sidewalk slabs', slabPieces.length, 'contour points', slabLoops.reduce((n, l) => n + l.length, 0));
function setWalkMatrices(t) { slabs.position.y = -0.6 * s5(53.0, 53.8, t); }   // в финале плиты уходят в доску вместе с городом
// высота земли под ногами: дорога 0, тротуар SIDEW (плавно через бордюр), площадь — её верх
function groundY(x, z) { if (Math.hypot(x, z) < 10.05) return Y0; return SIDEW * sstep(-0.04, 0.1, roadSD(x, z)); }
// деревья-шарики
const trees = [];
for (const [sx, sz] of ARMS) {
  const ax = new V3(sx * R2, 0, sz * R2), nrm = new V3(-ax.z, 0, ax.x);
  for (const side of [-1, 1]) for (let u = 16.6; u < 35.6; u += 1.65) {   /* только между кольцом и развязкой */
    if (Math.abs(u - 24.04) < 1.8) continue;
    const off = AV_HALF + 0.3, x = ax.x * u + nrm.x * off * side, z = ax.z * u + nrm.z * off * side;   /* деревья у бордюра */
    trees.push({ x, z, r: 0.36 + hash1(u * 7 + side + sx * 3) * 0.12, h: 0.75 + hash1(u * 3 + sz) * 0.25 });
  }
}
for (const zz of [-29 - (NAV_HALF + 0.45), -29 + (NAV_HALF + 0.45)]) for (let x = -23.4; x <= 23.4; x += 1.8) trees.push({ x, z: zz, r: 0.34 + hash1(x * 5 + zz) * 0.1, h: 0.7 + hash1(x) * 0.2 });
for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * Math.PI * 2; if (Math.abs(Math.cos(a - Math.PI * 1.25)) > 0.93) continue; if (Math.hypot(Math.cos(a) * 8.9 - I0.x, Math.sin(a) * 8.9 - I0.z) < 3.0) continue; /* не заслонять удар искры */ trees.push({ x: Math.cos(a) * 8.9, z: Math.sin(a) * 8.9, r: 0.42, h: 0.8 }); }
// аллеи на месте улиц сетки: отрезки между главными дорогами — для деревьев, фонарей и гуляющих людей
const ALLEY = [];
for (const v of STREETS) for (const axis of [0, 1]) { let a = null;
  for (let u = -48.5; u <= 49; u += 0.5) { const x = axis ? u : v, z = axis ? v : u, ok = u <= 48.5 && inBoard(x, z, 1.6) && roadSD(x, z) > 0.5 && Math.hypot(x, z) > 17.6 && Math.hypot(x - TVP[0], z - TVP[1]) > 3.9;   /* аллея обрывается у цоколя телебашни */
    if (ok && a === null) a = u; if (!ok && a !== null) { if (u - 0.5 - a > 5) ALLEY.push({ axis, v, a, b: u - 0.5 }); a = null; } } }
const onAlley = (al, t, o) => (al.axis ? [t, al.v + o] : [al.v + o, t]);
for (const al of ALLEY) for (const sd of [-1, 1]) for (let t = al.a + 1.0 + (sd > 0 ? 1.2 : 0); t <= al.b - 0.8; t += 2.4) { const [x, z] = onAlley(al, t, sd * 0.82); trees.push({ x, z, r: 0.3 + hash1(x * 3.1 + z) * 0.1, h: 0.62 + hash1(z * 1.7 + x) * 0.2 }); }
for (let i = 0; i < 24; i++) { const a = (i + 0.5) / 24 * Math.PI * 2; trees.push({ x: Math.cos(a) * 11.95, z: Math.sin(a) * 11.95, r: 0.34, h: 0.74 }); }   // пешеходное кольцо у площади
for (let t = -23.4; t <= 23.4; t += 1.8) for (const o of [-1, 1]) { const off = o * (BLV_HALF + 0.45), hr = hash1(t * 2.3 + o);
  trees.push({ x: t, z: 29 + off, r: 0.32 + hr * 0.1, h: 0.7 + hr * 0.2 }, { x: -29 + off, z: t, r: 0.32 + hr * 0.1, h: 0.7 + hr * 0.2 }, { x: 29 + off, z: t, r: 0.32 + hr * 0.1, h: 0.7 + hr * 0.2 }); }
{ const inB = (x, z, m) => bld.some(b => { const dx = x - b.x, dz = z - b.z, c = Math.cos(b.rot), sn = Math.sin(b.rot); return Math.abs(dx * c - dz * sn) < b.w / 2 + m && Math.abs(dx * sn + dz * c) < b.d / 2 + m; });
  for (let i = trees.length - 1; i >= 0; i--) { const t = trees[i];   // ни одного дерева на проезжей части, в доме и у телебашни
    if ((Math.hypot(t.x, t.z) > 10.2 && roadSD(t.x, t.z) < 0.3) || !inBoard(t.x, t.z, 1.0) || inB(t.x, t.z, t.r * 0.6) || Math.hypot(t.x - TVP[0], t.z - TVP[1]) < 3.9 + t.r) trees.splice(i, 1); } }
trees.forEach((tr, i) => { tr.sinkT = sinkT(tr.x, tr.z, i); tr.hide = Math.hypot(tr.x - I0.x, tr.z - I0.z) < 5.3; });   /* у места удара деревья не лезут тёмными пятнами в облёт */
const treeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, emissive: 0x0b1610, emissiveIntensity: 1 });   /* тёмная сторона кроны не чёрная */
treeMat.onBeforeCompile = sh => {   // в свете искры листва тёплая, бурая: зелёный в оранжевом свете давал салатовое пятно, бегущее за куполом
  withWorldPos(sh); sh.uniforms.uSparkP = U.uSparkP; sh.uniforms.uSparkI = U.uSparkI;
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSparkP; uniform float uSparkI;')
    .replace('#include <opaque_fragment>', `{ vec3 dq = vWP - uSparkP; float near = exp(-dot(dq, dq) / 40.) * clamp(uSparkI, 0., 1.);
      float lum = dot(outgoingLight, vec3(.2126, .7152, .0722)); outgoingLight = mix(outgoingLight, lum * vec3(1.2, .8, .52), near * .85); }
    #include <opaque_fragment>`); };
const trunkMat = new THREE.MeshStandardMaterial({ color: 0x2b2622, roughness: 0.8 });
const crownGeo = (() => {   // одна бугристая масса листвы вместо слепленных шаров
  let g = new THREE.IcosahedronGeometry(1, 3); g.deleteAttribute('normal'); g.deleteAttribute('uv'); g = mergeVertices(g); const p = g.attributes.position, v = new V3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).normalize();
    const n = 0.2 * Math.sin(v.x * 4.1 + 1.3) * Math.sin(v.y * 3.7 + 0.4) * Math.sin(v.z * 4.4 + 2.1) + 0.06 * Math.sin(v.x * 7.3 + v.z * 5.9) * Math.sin(v.y * 6.7 + 1.7);
    const r = 1 + n; v.multiplyScalar(r); if (v.y < -0.35) v.y = -0.35 + (v.y + 0.35) * 0.55; p.setXYZ(i, v.x * 0.98, v.y * 0.92 + 0.12, v.z * 0.98); }
  g.computeVertexNormals(); g.scale(0.9, 0.9, 0.9); return g; })();
const crowns = new THREE.InstancedMesh(crownGeo, treeMat, trees.length);
trees.forEach((tr, i) => crowns.setColorAt(i, new THREE.Color().setHSL(0.36 + hash1(i * 3.3) * 0.06, 0.28 + hash1(i * 1.1) * 0.12, 0.085 + hash1(i * 7.9) * 0.05)));   /* тёмная сине-зелёная листва: в оранжевом свете искры — оливковая, а не салатовая вспышка */
const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.022, 0.038, 1, 8), trunkMat, trees.length);
for (const m of [crowns, trunks]) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; scene.add(m); }
crowns.userData.vz = 'Деревья'; trunks.userData.vz = 'Деревья';
function setTreeMatrices(t) {
  trees.forEach((tr, i) => {
    const sk = (tr.h + tr.r * 2 + 0.3) * s5(tr.sinkT, tr.sinkT + 0.7, t);
    _q.identity(); _p.set(tr.x, tr.h / 2 - sk, tr.z); _s.set(1, tr.h, 1); if (tr.hide) _s.setScalar(0); trunks.setMatrixAt(i, _m.compose(_p, _q, _s));
    _p.set(tr.x, tr.h + tr.r * 0.8 - sk, tr.z); _s.setScalar(tr.hide ? 0 : tr.r); _q.setFromEuler(_e.set(0, hash1(i * 6.1) * 6.28, 0)); crowns.setMatrixAt(i, _m.compose(_p, _q, _s)); _q.identity();
  });
  crowns.instanceMatrix.needsUpdate = true; trunks.instanceMatrix.needsUpdate = true;
}
// фонари
const lamps = [];
for (const [sx, sz] of ARMS) {
  const ax = new V3(sx * R2, 0, sz * R2), nrm = new V3(-ax.z, 0, ax.x);
  for (let u = 16.8, k = 0; u < 35.4; u += 1.65, k++) {
    if (Math.abs(u - 24.04) < 1.8) continue;
    const side = k % 2 ? 1 : -1, off = AV_HALF + 0.25, x = ax.x * u + nrm.x * off * side, z = ax.z * u + nrm.z * off * side;
    lamps.push({ x, z, h: 2.1, plaza: false });
  }
}
for (let x = -22.5; x <= 22.5; x += 3.6) for (const zz of [-29 - (NAV_HALF + 0.3), -29 + (NAV_HALF + 0.3)]) lamps.push({ x, z: zz, h: 2.1, plaza: false });   /* между деревьями бульвара */
for (let i = 0; i < 12; i++) { const a = (i + 0.5) / 12 * Math.PI * 2; if (Math.abs(Math.atan2(Math.sin(a + 2.356), Math.cos(a + 2.356))) < 0.35) continue; if (Math.hypot(Math.cos(a) * 9.75 - I0.x, Math.sin(a) * 9.75 - I0.z) < 3.8) continue; lamps.push({ x: Math.cos(a) * 9.75, z: Math.sin(a) * 9.75, h: 2.2, plaza: true }); }
// фонари вдоль бульваров, у кольца и на аллеях; ни один не стоит на проезжей части, в доме или в дереве
{ const inBld = (x, z) => bld.some(b => { const dx = x - b.x, dz = z - b.z, c = Math.cos(b.rot), sn = Math.sin(b.rot); return Math.abs(dx * c - dz * sn) < b.w / 2 + 0.3 && Math.abs(dx * sn + dz * c) < b.d / 2 + 0.3; });
  const add = (x, z, h) => { if (!inBoard(x, z, 1.2) || roadSD(x, z) < 0.12 || inBld(x, z) || trees.some(t => Math.hypot(t.x - x, t.z - z) < 0.5) || Math.hypot(x - TVP[0], z - TVP[1]) < 4.2) return; lamps.push({ x, z, h, plaza: false }); };
  for (let t = -22.5; t <= 22.5; t += 3.6) for (const o of [-1, 1]) { const off = o * (BLV_HALF + 0.3); add(t, 29 + off, 2.0); add(-29 + off, t, 2.0); add(29 + off, t, 2.0); }
  for (let i = 0; i < 16; i++) { const a = (i + 0.5) / 16 * Math.PI * 2; if (Math.abs(Math.sin(2 * a)) > 0.93) continue; add(Math.cos(a) * 16.05, Math.sin(a) * 16.05, 2.1); }   // внешний край кольца
  for (let i = 0; i < 12; i++) { const a = i / 12 * Math.PI * 2 + Math.PI / 12; add(Math.cos(a) * 12.08, Math.sin(a) * 12.08, 1.7); }   // пешеходное кольцо у площади
  for (const al of ALLEY) for (let t = al.a + 0.6, k = 0; t <= al.b - 0.6; t += 3.0, k++) { const [x, z] = onAlley(al, t, (k % 2 ? 1 : -1) * 1.02); add(x, z, 1.45); }
  // Фонари проспектов и северного бульвара ставятся по оси своей дороги, а у развязок проспект и бульвар сливаются:
  // такой фонарь оказывался на асфальте соседней дороги (у первого круга — посреди неё, у второго — на кромке).
  // Посреди дороги (глубже 0,3) — не рисуем; у кромки — переносим на тротуар, как соседей (0,25 от края).
  // Номер и порядок фонарей не меняются: от номера зависят цвет и время зажигания остальных.
  for (const l of lamps) { if (l.plaza) continue; let sd = roadSD(l.x, l.z); if (sd >= 0.2) continue;
    if (sd < -0.3) { l.drop = true; continue; }
    l.ox = l.x; l.oz = l.z;   // время зажигания и ухода в доску — как было: переносим только сам столб
    for (let it = 0; it < 12 && sd < 0.25; it++) { const e = 0.02, gx = roadSD(l.x + e, l.z) - roadSD(l.x - e, l.z), gz = roadSD(l.x, l.z + e) - roadSD(l.x, l.z - e), g = Math.hypot(gx, gz) || 1, st = 0.26 - sd;
      l.x += gx / g * st; l.z += gz / g * st; sd = roadSD(l.x, l.z); }
    if (sd < 0.2 || inBld(l.x, l.z) || trees.some(t => !t.hide && Math.hypot(t.x - l.x, t.z - l.z) < 0.5)) l.drop = true; }
  // на углу уже стоит фонарь соседней дороги: перенесённый встал бы с ним вплотную (два столба рядом) — не рисуем
  for (const l of lamps) if (l.ox !== undefined && !l.drop && lamps.some(m => m !== l && !m.drop && Math.hypot(m.x - l.x, m.z - l.z) < 1.2)) l.drop = true; }
lamps.forEach((l, i) => { const x = l.ox ?? l.x, z = l.oz ?? l.z; l.lit = l.plaza ? T_IGNITE + 0.12 + i * 0.004 : litTime(x, z, 14, 8); l.cold = hash1(i * 9.1) < 0.6; l.sinkT = sinkT(x, z, i + 500); });
log('lamps', lamps.length);
const lampPostMat = new THREE.MeshStandardMaterial({ color: 0x222833, roughness: 0.4, metalness: 1 });
const posts = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.03, 0.045, 1, 6), lampPostMat, lamps.length);
const heads = new THREE.InstancedMesh(new THREE.SphereGeometry(0.11, 12, 8), new THREE.MeshBasicMaterial({ color: 0xffffff }), lamps.length);
for (const m of [posts, heads]) { m.frustumCulled = false; scene.add(m); }
// пятна света фонарей на асфальте и тротуаре (мягкий круг, складывается со светом сцены)
const POOL_TEX = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, '#fff'); g.addColorStop(0.2, '#b0b0b0'); g.addColorStop(0.5, '#3a3a3a'); g.addColorStop(0.8, '#0c0c0c'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffffff, map: POOL_TEX, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }), lamps.length);
pools.frustumCulled = false; pools.renderOrder = 1; pools.userData.vz = 'Свет фонарей на асфальте'; scene.add(pools);
posts.castShadow = true; posts.userData.vz = 'Фонари'; heads.userData.vz = 'Фонари';
const _c = new THREE.Color(), _c2 = new THREE.Color();
const LAMP_WARM = new THREE.Color(7.5, 4.6, 2.2), PLAZA_WARM = new THREE.Color(9, 5.6, 2.6);
function setLamps(t) {
  const cpos = camAt(t).pos;   // шар фонаря у самого объектива не выбивает кадр белым пятном
  lamps.forEach((l, i) => {
    if (l.drop) { posts.setMatrixAt(i, ZERO_M); heads.setMatrixAt(i, ZERO_M); pools.setMatrixAt(i, ZERO_M); return; }   // стоял посреди дороги: не рисуем
    const sk = (l.h + 0.4) * s5(l.sinkT, l.sinkT + 0.7, t);
    _q.identity(); _p.set(l.x, l.h / 2 - sk, l.z); _s.set(1, l.h, 1); posts.setMatrixAt(i, _m.compose(_p, _q, _s));
    const nearCam = sstep(1.2, 5.0, Math.hypot(l.x - cpos.x, l.h + 0.08 - cpos.y, l.z - cpos.z));
    _p.set(l.x, l.h + 0.08 - sk, l.z); _s.setScalar(Math.max(1e-4, 0.55 + 0.45 * nearCam)); heads.setMatrixAt(i, _m.compose(_p, _q, _s));
    const on = sstep(l.lit, l.lit + 0.08, t), fl = Math.exp(-Math.max(0, t - l.lit) * 5) * on;
    const dip = 1 - 0.75 * (sstep(47.55, 47.7, t) * (1 - sstep(47.95, 48.02, t)));
    if (l.plaza) _c.setRGB(0.05, 0.05, 0.06).lerp(PLAZA_WARM, on);
    else _c.setRGB(l.cold ? 1.6 : 0.05, l.cold ? 2.0 : 0.05, l.cold ? 2.6 : 0.07).lerp(LAMP_WARM, on).multiplyScalar(dip * (1 + fl));
    heads.setColorAt(i, _c2.copy(_c).multiplyScalar(0.22 + 0.78 * nearCam));
    _p.set(l.x, 0.175 - sk, l.z); _s.set(2.5, 1, 2.5); pools.setMatrixAt(i, _m.compose(_p, _q, _s));   /* пятно света под фонарём, а не мутный ореол на общих планах */
    pools.setColorAt(i, _c2.copy(_c).multiplyScalar((l.plaza ? 0.045 : 0.058) * (sk > 0.3 ? 0 : 1)));
  });
  posts.instanceMatrix.needsUpdate = true; heads.instanceMatrix.needsUpdate = true; heads.instanceColor.needsUpdate = true;
  pools.instanceMatrix.needsUpdate = true; if (pools.instanceColor) pools.instanceColor.needsUpdate = true;
}

// чистая точка логотипа: в финале павильон сверху накрывается ровным оранжевым кругом фирменного цвета
const logoDot = new THREE.Mesh(new THREE.CircleGeometry(10.5, 128).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.252, 0.285, 0.0007), transparent: true, opacity: 0, depthWrite: false, fog: false }));
logoDot.position.y = 16; logoDot.renderOrder = 3; logoDot.userData.vz = 'Точка логотипа'; scene.add(logoDot);
// ---------------------------------------------------------------- светящийся крест проспектов (логотип) и площадь
function stadium(len, r) { const s = new THREE.Shape(); s.moveTo(-len / 2, -r); s.lineTo(len / 2, -r); s.absarc(len / 2, 0, r, -Math.PI / 2, Math.PI / 2, false); s.lineTo(-len / 2, r); s.absarc(-len / 2, 0, r, Math.PI / 2, Math.PI * 1.5, false); return s; }
const xMat = new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.NormalBlending, fog: false,
  uniforms: { uWave: { value: 0 }, uGain: { value: 0 }, uTime: U.uTime, uFin: { value: 0 }, uWhite: { value: C.logoWhite } },
  vertexShader: `varying vec3 vWP; void main(){ vec4 w = modelMatrix*vec4(position,1.); vWP = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
  fragmentShader: `uniform float uWave, uGain, uTime, uFin; uniform vec3 uWhite; varying vec3 vWP; void main(){ float d = length(vWP.xz); float on = smoothstep(uWave, uWave - 4., d);
    float edge = exp(-max(uWave - d, 0.)*0.35)*1.6*step(d, uWave);
    vec3 col = mix(vec3(1.,.95,.86)*(1.6 + edge*1.4), uWhite, uFin);
    gl_FragColor = vec4(col, clamp((on + edge*.5)*uGain, 0., 1.)); }`,
});
const xGroup = new THREE.Group(); xGroup.userData.vz = 'Крест проспектов';
for (const rot of [Math.PI / 4, -Math.PI / 4]) {
  const g = new THREE.ShapeGeometry(stadium(58 * Math.SQRT2, BH), 48); g.rotateX(-Math.PI / 2); g.rotateY(rot);
  const m = new THREE.Mesh(g, xMat); m.position.y = 0.025; m.renderOrder = 2; xGroup.add(m);
}
scene.add(xGroup);
// площадь вокруг павильона
const plazaMat = new THREE.MeshStandardMaterial({ color: 0x9aa2b6, roughness: 0.6 });
plazaMat.onBeforeCompile = sh => {
  withWorldPos(sh); Object.assign(sh.uniforms, { uPavGlow: U.uPavGlow, uTime: U.uTime, uPavLogo: U.uPavLogo, uOrange: { value: C.logoOrange } });
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uPavGlow, uTime, uPavLogo; uniform vec3 uOrange;')
    .replace('#include <color_fragment>', `#include <color_fragment>
    { float r = length(vWP.xz), a = atan(vWP.z, vWP.x);
      float ring = abs(fract(r/0.9) - .5), ray = abs(fract(a/6.2831853*48. + floor(r/0.9)*.5) - .5);
      float joint = 1. - smoothstep(.0, .05, min(ring*0.9, ray*r*0.13));
      diffuseColor.rgb *= 1. - joint*.35; diffuseColor.rgb *= .92 + .16*bn(vWP.xz*3.); }`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
    { float r = length(vWP.xz); float wave = smoothstep(6.2 + uPavGlow*5., 6.2 + uPavGlow*5. - 1.5, r);
      totalEmissiveRadiance += vec3(1., .55, .12)*1.6*wave*step(.01, uPavGlow);
      diffuseColor.rgb *= 1. - uPavLogo; totalEmissiveRadiance = mix(totalEmissiveRadiance, uOrange, uPavLogo*step(r, 10.05)); }`);
};
const plaza = new THREE.Mesh(new THREE.CylinderGeometry(10, 10.08, 0.3, 128), plazaMat);
plaza.position.y = 0.15; plaza.receiveShadow = true; plaza.userData.vz = 'Площадь'; scene.add(plaza);

// ---------------------------------------------------------------- павильон «Ваш бизнес» — главный герой
// Пропорции (см, масштаб 1:300): подиум r 6.7; аркада 16 граней r 5.75, высота 3.2; пояс майолики 0.6; карниз;
// световой барабан r 5.1, 0.9; купол-«дыня» основание r 5.0, высота 4.75, 24 ребра; фонарик r 0.75; шпиль до 12.4.
// Портал-пиштак 5.0 × 7.2 × 1.1 на север-запад, стрельчатая ниша 2.7 × 5.35 с дверью; две колонны-гульдаста.
const pav = new THREE.Group(); pav.userData.vz = 'Павильон «Ваш бизнес»'; scene.add(pav);
const Y0 = 0.3, YP = 0.7, ENT = Math.atan2(E.z, E.x);
U.uPavLogo = { value: 0 }; U.uDome = { value: 0 }; U.uInside = { value: 0.04 };
function canvasTex(w, h, draw, rep = [1, 1]) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep[0], rep[1]); t.anisotropy = 8; return t; }
function star8(x, cx, cy, r, col, inner = 0.74) { x.fillStyle = col; x.beginPath(); for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8 + Math.PI / 8; const rr = k % 2 ? r * inner : r; x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } x.closePath(); x.fill(); }
const majolicaDraw = (x, w, h) => {
  x.fillStyle = '#0d2a84'; x.fillRect(0, 0, w, h); const N = 4, s = w / N;
  for (let i = 0; i <= N; i++) for (let j = 0; j <= N; j++) { const cx = i * s, cy = j * s; star8(x, cx, cy, s * 0.46, '#e6ecf5'); star8(x, cx, cy, s * 0.36, '#27adc2'); star8(x, cx, cy, s * 0.2, '#1c56d8'); x.fillStyle = '#efae3a'; x.beginPath(); x.arc(cx, cy, s * 0.06, 0, 7); x.fill(); }
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { const cx = (i + .5) * s, cy = (j + .5) * s; x.save(); x.translate(cx, cy); x.rotate(Math.PI / 4); x.fillStyle = '#1946bd'; x.fillRect(-s * .17, -s * .17, s * .34, s * .34); x.fillStyle = '#e6ecf5'; x.fillRect(-s * .065, -s * .065, s * .13, s * .13); x.restore(); }
  x.strokeStyle = 'rgba(4,8,36,.5)'; x.lineWidth = 3; for (let k = 0; k <= 8; k++) { x.beginPath(); x.moveTo(k * w / 8, 0); x.lineTo(k * w / 8, h); x.stroke(); x.beginPath(); x.moveTo(0, k * h / 8); x.lineTo(w, k * h / 8); x.stroke(); }
  const id = x.getImageData(0, 0, w, h), d = id.data; const r = rng(77); for (let i = 0; i < d.length; i += 4) { const n = (r() - .5) * 16; d[i] += n; d[i + 1] += n; d[i + 2] += n; } x.putImageData(id, 0, 0);
};
const majPortal = canvasTex(512, 512, majolicaDraw, [1 / 2.4, 1 / 2.4]);
const majBand = canvasTex(512, 512, majolicaDraw, [60, 1]);
const majCol = canvasTex(512, 512, majolicaDraw, [4, 1]);
// пояс надписи-орнамента (без букв): белая лента с бирюзовыми завитками
const bandTex = canvasTex(1024, 64, (x, w, h) => { x.fillStyle = '#123a9e'; x.fillRect(0, 0, w, h); x.fillStyle = '#e8edf6'; x.fillRect(0, 6, w, 4); x.fillRect(0, h - 10, w, 4); for (let i = 0; i < 48; i++) { const cx = (i + .5) * w / 48; x.strokeStyle = '#2bb7c8'; x.lineWidth = 3; x.beginPath(); x.arc(cx, h / 2, 9, 0, Math.PI * 1.5); x.stroke(); x.fillStyle = '#e8edf6'; x.beginPath(); x.arc(cx + 10, h / 2, 3, 0, 7); x.fill(); } });
function pavGlow(mat, k = 1.0) {   // в финале всё внутри круга площади светится оранжевым, чтобы сверху читалась точка логотипа
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => { if (prev) prev(sh, r); sh.uniforms.uPavLogo = U.uPavLogo;
    sh.uniforms.uOrange = { value: C.logoOrange };
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uPavLogo; uniform vec3 uOrange;').replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n diffuseColor.rgb *= 1. - uPavLogo; totalEmissiveRadiance = mix(totalEmissiveRadiance, uOrange, uPavLogo);`); };
  return mat;
}
const ganch = pavGlow(new THREE.MeshStandardMaterial({ color: 0xe7e1d6, roughness: 0.86 }));
const ganchDark = pavGlow(new THREE.MeshStandardMaterial({ color: 0xc8c0b2, roughness: 0.8 }));
const stoneStep = pavGlow(new THREE.MeshStandardMaterial({ color: 0xa9a49b, roughness: 0.72 }));
function sparkNoGreen(mat) {   // бирюза майолики в оранжевом свете искры зеленела — рядом с искрой зелёный не выше красного и синего
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => { if (prev) prev(sh, r); if (!sh.fragmentShader.includes('varying vec3 vWP;')) withWorldPos(sh);
    sh.uniforms.uSparkP = U.uSparkP; sh.uniforms.uSparkI = U.uSparkI;
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform vec3 uSparkP; uniform float uSparkI;')
      .replace('#include <opaque_fragment>', `{ vec3 dq = vWP - uSparkP; float near = exp(-dot(dq, dq) / 60.) * clamp(uSparkI, 0., 1.);
        outgoingLight.g = mix(outgoingLight.g, min(outgoingLight.g, max(outgoingLight.r, outgoingLight.b)), near); }
      #include <opaque_fragment>`); };
  return mat;
}
const tileMat = sparkNoGreen(pavGlow(new THREE.MeshPhysicalMaterial({ map: majPortal, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12 })));
const bandMat = sparkNoGreen(pavGlow(new THREE.MeshPhysicalMaterial({ map: majBand, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12 })));
const ribbonMat = sparkNoGreen(pavGlow(new THREE.MeshPhysicalMaterial({ map: bandTex, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.1 })));
const colBandMat = sparkNoGreen(pavGlow(new THREE.MeshPhysicalMaterial({ map: majCol, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.12 })));
const brass = pavGlow(new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.28, metalness: 1 }), 1.2);
function archOutline(W, H, w, ys, ya) { // контур портала с вырезом-аркой снизу
  const hw = w / 2, hr = ya - ys, R = (hw * hw + hr * hr) / (2 * hw), s = new THREE.Shape();
  s.moveTo(-W / 2, 0); s.lineTo(-W / 2, H); s.lineTo(W / 2, H); s.lineTo(W / 2, 0); s.lineTo(hw, 0); s.lineTo(hw, ys);
  s.absarc(hw - R, ys, R, 0, Math.atan2(hr, R - hw), false); s.absarc(-hw + R, ys, R, Math.atan2(hr, hw - R), Math.PI, false); s.lineTo(-hw, 0); s.lineTo(-W / 2, 0); return s;
}
function archHole(w, ys, ya, y0) { const hw = w / 2, hr = ya - ys, R = (hw * hw + hr * hr) / (2 * hw), p = new THREE.Path();
  p.moveTo(-hw, y0); p.lineTo(-hw, ys); p.absarc(-hw + R, ys, R, Math.PI, Math.atan2(hr, hw - R), true); p.absarc(hw - R, ys, R, Math.atan2(hr, R - hw), 0, true); p.lineTo(hw, y0); p.lineTo(-hw, y0); return p; }
function archSolid(w, ys, ya) { const hw = w / 2, hr = ya - ys, R = (hw * hw + hr * hr) / (2 * hw), s = new THREE.Shape();
  s.moveTo(-hw, 0); s.lineTo(-hw, ys); s.absarc(-hw + R, ys, R, Math.PI, Math.atan2(hr, hw - R), true); s.absarc(hw - R, ys, R, Math.atan2(hr, R - hw), 0, true); s.lineTo(hw, 0); s.lineTo(-hw, 0); return s; }
const faceOut = (obj, ang, r, y) => { obj.position.set(Math.cos(ang) * r, y, Math.sin(ang) * r); obj.rotation.y = Math.atan2(Math.cos(ang), Math.sin(ang)); return obj; };
const pavParts = [];
const addP = (m, part) => { m.castShadow = true; m.receiveShadow = true; m.userData.vzPart = part; pav.add(m); pavParts.push(m); return m; };
// подиум и ступени
addP(new THREE.Mesh(new THREE.CylinderGeometry(6.7, 6.78, YP - Y0, 128), stoneStep), 'подиум').position.y = (Y0 + YP) / 2;
for (let i = 0; i < 3; i++) { const h = 0.135 * (i + 1); const st = new THREE.Mesh(new RoundedBoxGeometry(3.7 - i * 0.2, h, 0.32, 2, 0.02), stoneStep); faceOut(st, ENT, 7.55 - i * 0.3, Y0 + h / 2); addP(st, 'ступени'); }
// аркада: 16 граней со стрельчатыми проёмами
const NB = 16, RA = 5.75, HA = 3.2, chord = 2 * RA * Math.sin(Math.PI / NB);
const arcShape = new THREE.Shape(); arcShape.moveTo(-chord / 2, 0); arcShape.lineTo(chord / 2, 0); arcShape.lineTo(chord / 2, HA); arcShape.lineTo(-chord / 2, HA); arcShape.lineTo(-chord / 2, 0);
arcShape.holes.push(archHole(1.42, 1.62, 2.5, 0.22));
const arcGeo = new THREE.ExtrudeGeometry(arcShape, { depth: 0.34, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2, curveSegments: 14 }); arcGeo.translate(0, 0, -0.17);
for (let i = 0; i < NB; i++) { const ang = (i + 0.5) / NB * Math.PI * 2; let da = Math.atan2(Math.sin(ang - ENT), Math.cos(ang - ENT)); if (Math.abs(da) < 0.42) continue; addP(faceOut(new THREE.Mesh(arcGeo, ganch), ang, RA * Math.cos(Math.PI / NB), YP), 'аркада'); }
// лучи света из арок при вспышке: свет рынка бьёт наружу в пыльный воздух (сверху — звезда вокруг «центра спроса»)
const shaftU = { uI: { value: 0 } };
const shaftMat = new THREE.ShaderMaterial({ uniforms: shaftU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  vertexShader: `varying vec2 vU; void main(){ vU = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.); }`,
  fragmentShader: `uniform float uI; varying vec2 vU; void main(){ float a = pow(1. - vU.x, 1.35) * smoothstep(0., .04, vU.x) * smoothstep(0., .38, vU.y) * smoothstep(1., .62, vU.y);
    gl_FragColor = vec4(vec3(1., .45, .12) * a * uI, 1.); }` });
{
  const L = 8.5, R0 = 5.55, pos = [], uvs = [], idx = [];
  const quad = (p00, p10, p01, p11) => { const b = pos.length / 3; pos.push(...p00, ...p10, ...p01, ...p11); uvs.push(0, 0, 1, 0, 0, 1, 1, 1); idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); };
  for (let i = 0; i < NB; i++) {
    const ang = (i + 0.5) / NB * Math.PI * 2; if (Math.abs(Math.atan2(Math.sin(ang - ENT), Math.cos(ang - ENT))) < 0.42) continue;
    const rx = Math.cos(ang), rz = Math.sin(ang), tx = -rz, tz = rx;
    const P = (r, y, t) => [rx * r + tx * t, y, rz * r + tz * t];
    // вертикальный лист: от проёма арки к земле площади
    quad(P(R0, YP + 0.3, 0), P(R0 + L, Y0 + 0.02, 0), P(R0, YP + 2.4, 0), P(R0 + L, YP + 3.4, 0));
    // горизонтальный лист: расходится веером
    quad(P(R0, YP + 1.25, -0.62), P(R0 + L, YP + 0.9, -2.1), P(R0, YP + 1.25, 0.62), P(R0 + L, YP + 0.9, 2.1));
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(idx);
  const shafts = new THREE.Mesh(g, shaftMat); shafts.frustumCulled = false; shafts.renderOrder = 2; shafts.userData.vz = 'Лучи из арок'; scene.add(shafts);
}
// стекло витрин с живым светом рынка внутри
const interiorTex = canvasTex(1024, 256, (x, w, h) => {
  const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#5a3010'); g.addColorStop(0.5, '#c8742a'); g.addColorStop(1, '#3a1c08'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  const r = rng(5); for (let i = 0; i < 70; i++) { const px = r() * w, py = h * (0.35 + r() * 0.4), sw = 8 + r() * 26, sh = 6 + r() * 18; x.fillStyle = ['#ffcf6a', '#ff8a3a', '#e8452c', '#ffe9b0', '#7fc45a', '#f6b13c'][Math.floor(r() * 6)]; x.fillRect(px, py, sw, sh); }
  x.fillStyle = 'rgba(40,18,4,.85)'; for (let i = 0; i < 9; i++) x.fillRect(0, h * (0.3 + i * 0.07), w, 3);
  for (let i = 0; i < 26; i++) { const px = r() * w, py = h * 0.62; x.fillStyle = 'rgba(30,12,4,.9)'; x.beginPath(); x.ellipse(px, py, 7, 22, 0, 0, 7); x.fill(); x.beginPath(); x.arc(px, py - 30, 7, 0, 7); x.fill(); }
  for (let i = 0; i < 24; i++) { const px = (i + .5) * w / 24; x.fillStyle = '#fff3cf'; x.beginPath(); x.arc(px, h * 0.14, 5, 0, 7); x.fill(); }
});
const glassIn = new THREE.MeshPhysicalMaterial({ color: 0x070b16, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.05, emissive: 0xffffff, emissiveMap: interiorTex, emissiveIntensity: 0.04 });
pavGlow(glassIn);
addP(new THREE.Mesh(new THREE.CylinderGeometry(5.42, 5.42, 2.85, 96, 1, true), glassIn), 'витрины').position.y = YP + 1.43;
addP(new THREE.Mesh(new THREE.CylinderGeometry(5.42, 5.42, 0.2, 96), ganchDark), 'потолок аркады').position.y = YP + 2.95;
// пояс майолики, лента орнамента, карниз
const frieze = addP(new THREE.Mesh(new THREE.CylinderGeometry(5.86, 5.86, 0.62, NB, 1, true), bandMat), 'майолика'); frieze.position.y = YP + HA + 0.31;
const ribbon = addP(new THREE.Mesh(new THREE.CylinderGeometry(5.9, 5.9, 0.16, NB, 1, true), ribbonMat), 'лента орнамента'); ribbon.position.y = YP + HA + 0.08;
const cornice = addP(new THREE.Mesh(new THREE.CylinderGeometry(6.08, 5.92, 0.18, NB), ganch), 'карниз'); cornice.position.y = YP + HA + 0.71;
// световой барабан с окнами
const clerTex = canvasTex(1024, 128, (x, w, h) => { x.fillStyle = '#000'; x.fillRect(0, 0, w, h); for (let i = 0; i < 32; i++) { const cx = (i + .5) * w / 32; x.fillStyle = '#ffd08a'; x.beginPath(); x.moveTo(cx - 9, h * .85); x.lineTo(cx - 9, h * .38); x.arc(cx, h * .38, 9, Math.PI, 0); x.lineTo(cx + 9, h * .85); x.fill(); } });
const clerMat = pavGlow(new THREE.MeshStandardMaterial({ color: 0xe2dccf, roughness: 0.85, emissive: 0xffffff, emissiveMap: clerTex, emissiveIntensity: 0.02 }));
const YC = YP + HA + 0.8;
addP(new THREE.Mesh(new THREE.CylinderGeometry(5.1, 5.2, 0.95, 64), clerMat), 'световой барабан').position.y = YC + 0.475;
// купол-«дыня»: 24 ребра, синяя глазурь; при вспышке светится изнутри
const YD = YC + 0.95;
function melonDome(ribs = 24, segU = 192, segV = 56) {
  const prof = new THREE.SplineCurve([[5.02, 0], [5.36, 0.85], [5.3, 1.75], [4.85, 2.7], [3.75, 3.6], [2.15, 4.25], [0.75, 4.62], [0.02, 4.74]].map(p => new THREE.Vector2(p[0], p[1])));
  const pos = [], uv = [], idx = [];
  for (let v = 0; v <= segV; v++) { const pp = prof.getPoint(v / segV);
    for (let u = 0; u <= segU; u++) { const th = u / segU * Math.PI * 2; const f = Math.abs(Math.sin(ribs * th / 2)); const rr = pp.x * (1 - 0.045 * (1 - Math.sqrt(f)) * (1 - v / segV * 0.6)); pos.push(Math.cos(th) * rr, pp.y, Math.sin(th) * rr); uv.push(u / segU, v / segV); } }
  for (let v = 0; v < segV; v++) for (let u = 0; u < segU; u++) { const a = v * (segU + 1) + u, b = a + segU + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
const domeMat = new THREE.MeshPhysicalMaterial({ color: 0x1a4fd0, roughness: 0.26, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.08 });
domeMat.onBeforeCompile = sh => { sh.uniforms.uDome = U.uDome; sh.uniforms.uPavLogo = U.uPavLogo;
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
    uniform float uDome, uPavLogo; float dh(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); }`)
    .replace('#include <color_fragment>', `#include <color_fragment>
    diffuseColor.rgb *= (1. - uPavLogo) * (1. - .82*min(uDome, 1.));   // во вспышке синяя глазурь уходит, купол горит фирменным оранжевым
    vec2 tg = vec2(vUv.x*24.*9., vUv.y*60.); vec2 ti = floor(tg), tf = fract(tg);
    float grout = 1. - smoothstep(.0, .07, min(min(tf.x, 1.-tf.x), min(tf.y, 1.-tf.y)));
    float th = dh(ti); diffuseColor.rgb *= (.82 + .3*th) * (1. - grout*.45);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.9,.66,.25), smoothstep(.47, .5, abs(fract(vUv.x*24.) - .5)));`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
    roughnessFactor = clamp(roughnessFactor + (dh(ti*1.7) - .5)*.18 + grout*.4, .05, 1.);`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
    { float lobe = smoothstep(.5, .3, abs(fract(vUv.x*24.) - .5));
      vec3 hot = mix(vec3(1., .2, .012), vec3(1., .31, .035), dh(ti*3.1))*(1. - grout*.35);
      totalEmissiveRadiance = mix(totalEmissiveRadiance + hot*uDome*(.62 + .45*lobe)*1.05, vec3(1.252, .285, .0007), uPavLogo); }`);
};
domeMat.defines = { USE_UV: '' }; domeMat.map = null;
const domeGeo = melonDome();
const dome = addP(new THREE.Mesh(domeGeo, domeMat), 'купол'); dome.position.y = YD;
// фонарик и шпиль
const lanternTex = canvasTex(256, 64, (x, w, h) => { x.fillStyle = '#000'; x.fillRect(0, 0, w, h); for (let i = 0; i < 8; i++) { const cx = (i + .5) * w / 8; x.fillStyle = '#ffd08a'; x.beginPath(); x.moveTo(cx - 6, h * .85); x.lineTo(cx - 6, h * .4); x.arc(cx, h * .4, 6, Math.PI, 0); x.lineTo(cx + 6, h * .85); x.fill(); } });
const lanternMat = pavGlow(new THREE.MeshStandardMaterial({ color: 0xe7e1d6, roughness: 0.8, emissive: 0xffffff, emissiveMap: lanternTex, emissiveIntensity: 0.02 }));
const YL = YD + 4.62;
addP(new THREE.Mesh(new THREE.CylinderGeometry(0.72, 0.78, 0.72, 32), lanternMat), 'фонарик').position.y = YL + 0.36;
const lCap = addP(new THREE.Mesh(new THREE.SphereGeometry(0.78, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), domeMat), 'фонарик'); lCap.position.y = YL + 0.72; lCap.scale.y = 0.9;
addP(new THREE.Mesh(new THREE.SphereGeometry(0.19, 20, 12), brass), 'шпиль').position.y = YL + 1.55;
addP(new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.07, 1.25, 12), brass), 'шпиль').position.y = YL + 2.2;
addP(new THREE.Mesh(new THREE.SphereGeometry(0.09, 16, 8), brass), 'шпиль').position.y = YL + 2.86;
// портал-пиштак
const PW = 5.0, PH = 7.2, PD = 1.1, PR = 6.05;
const portal = new THREE.Group(); faceOut(portal, ENT, PR, YP); pav.add(portal);
const pFrame = new THREE.Mesh(new THREE.ExtrudeGeometry(archOutline(PW, PH, 2.7, 3.75, 5.35), { depth: PD, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 2, curveSegments: 24 }), [tileMat, ganch]);   /* плитка только на лицевых гранях, верх и боковины — ганч */
pFrame.position.z = -PD / 2; pFrame.castShadow = pFrame.receiveShadow = true; pFrame.userData.vzPart = 'портал'; portal.add(pFrame); pavParts.push(pFrame);
const rim = new THREE.Shape(); rim.moveTo(-PW / 2 - 0.12, -0.0); rim.lineTo(PW / 2 + 0.12, 0); rim.lineTo(PW / 2 + 0.12, PH + 0.14); rim.lineTo(-PW / 2 - 0.12, PH + 0.14); rim.lineTo(-PW / 2 - 0.12, 0);
const rimHole = new THREE.Path(); rimHole.moveTo(-PW / 2 + 0.28, 0.25); rimHole.lineTo(PW / 2 - 0.28, 0.25); rimHole.lineTo(PW / 2 - 0.28, PH - 0.3); rimHole.lineTo(-PW / 2 + 0.28, PH - 0.3); rimHole.lineTo(-PW / 2 + 0.28, 0.25); rim.holes.push(rimHole);
const rimM = new THREE.Mesh(new THREE.ExtrudeGeometry(rim, { depth: 0.14, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2 }), ganch);
rimM.position.z = PD / 2 - 0.02; rimM.castShadow = rimM.receiveShadow = true; rimM.userData.vzPart = 'рамка портала'; portal.add(rimM); pavParts.push(rimM);
const nicheIn = new THREE.Mesh(new THREE.ExtrudeGeometry(archSolid(2.7, 3.75, 5.35), { depth: 0.95, bevelEnabled: false, curveSegments: 24 }), pavGlow(new THREE.MeshStandardMaterial({ color: 0x1a2a6a, roughness: 0.55, side: THREE.BackSide })));
nicheIn.position.z = PD / 2 - 0.94; nicheIn.receiveShadow = true; nicheIn.userData.vzPart = 'ниша'; portal.add(nicheIn); pavParts.push(nicheIn);
// дверь из резного дерева, створки открываются, когда подкатывается искра
const woodTex = canvasTex(256, 512, (x, w, h) => { x.fillStyle = '#5a3216'; x.fillRect(0, 0, w, h); const r = rng(9); for (let i = 0; i < 90; i++) { x.strokeStyle = `rgba(30,14,4,${0.2 + r() * 0.3})`; x.lineWidth = 1 + r() * 2; x.beginPath(); const y = r() * h; x.moveTo(0, y); x.bezierCurveTo(w * .3, y + r() * 20 - 10, w * .6, y + r() * 20 - 10, w, y + r() * 10 - 5); x.stroke(); }
  for (let j = 0; j < 4; j++) for (let i = 0; i < 2; i++) { const cx = (i + .5) * w / 2, cy = (j + .5) * h / 4; x.strokeStyle = '#2c1406'; x.lineWidth = 6; x.strokeRect(cx - w * .19, cy - h * .1, w * .38, h * .2); star8(x, cx, cy, w * .12, '#7a4a22'); star8(x, cx, cy, w * .06, '#3a1a08'); } });
const woodMat = pavGlow(new THREE.MeshStandardMaterial({ map: woodTex, roughness: 0.62 }));
const doors = [];
for (const sd of [-1, 1]) { const pivot = new THREE.Object3D(); pivot.position.set(sd * 1.05, 0, PD / 2 - 0.92); portal.add(pivot);
  const leaf = new THREE.Mesh(new RoundedBoxGeometry(1.04, 3.3, 0.09, 2, 0.02), woodMat); leaf.position.set(-sd * 0.52, 1.65, 0); leaf.castShadow = true; leaf.userData.vzPart = 'дверь'; pivot.add(leaf); pavParts.push(leaf);
  const handle = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.015, 8, 20), brass); handle.position.set(-sd * 0.92, 1.55, 0.07); handle.userData.vzPart = 'ручки'; pivot.add(handle);
  doors.push({ pivot, sd }); }
// за дверью — освещённый рынок: тёплый свет от пола, силуэты людей, подвесные лампы
const doorTex = canvasTex(256, 400, (x, w, h) => {
  const g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#5a2508'); g.addColorStop(0.45, '#c86a1c'); g.addColorStop(0.8, '#f6b04a'); g.addColorStop(1, '#ffe0a0'); x.fillStyle = g; x.fillRect(0, 0, w, h);
  const r = x.createRadialGradient(w / 2, h * 0.82, 4, w / 2, h * 0.82, w * 0.75); r.addColorStop(0, 'rgba(255,240,200,0.9)'); r.addColorStop(1, 'rgba(255,200,120,0)'); x.fillStyle = r; x.fillRect(0, 0, w, h);
  const rr = rng(77); for (let i = 0; i < 9; i++) { const px = w * (0.06 + rr() * 0.88), py = h * (0.08 + rr() * 0.1); x.fillStyle = 'rgba(255,245,210,0.95)'; x.beginPath(); x.arc(px, py, 4 + rr() * 3, 0, 7); x.fill(); x.fillStyle = 'rgba(70,30,6,0.6)'; x.fillRect(px - 0.8, 0, 1.6, py); }
});
const doorGlow = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 3.36), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.2, 1.0), map: doorTex, transparent: true, opacity: 0, depthWrite: false }));
doorGlow.position.set(0, 1.66, PD / 2 - 0.935); portal.add(doorGlow);

// гульдаста — угловые колонны с фонариками
for (const sd of [-1, 1]) { const g = new THREE.Group(); g.position.set(sd * (PW / 2 - 0.05), 0, PD / 2 - 0.15); portal.add(g);
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.34, PH + 0.5, 24), ganch); col.position.y = (PH + 0.5) / 2; g.add(col);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.5, 24, 1, true), colBandMat); band.position.y = PH - 0.2; g.add(band);
  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.4, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2), domeMat); cap.position.y = PH + 0.5; cap.scale.y = 1.25; g.add(cap);
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), brass); tip.position.y = PH + 1.05; g.add(tip);
  g.traverse(o => { if (o.isMesh) { o.castShadow = o.receiveShadow = true; o.userData.vzPart = 'колонны портала'; pavParts.push(o); } }); }
// подложка вывески
const signBack = new THREE.Mesh(new RoundedBoxGeometry(3.9, 0.95, 0.07, 2, 0.02), new THREE.MeshStandardMaterial({ color: 0x070a18, roughness: 0.35, metalness: 0.4 }));
signBack.position.set(0, 6.4, PD / 2 + 0.17); signBack.userData.vzPart = 'вывеска'; portal.add(signBack);
const neonLight = new THREE.PointLight(0xff8a2a, 0, 8, 2);   /* дальше 8 см неон не светит: без «второй искры» на дороге */ neonLight.position.set(0, 6.4, PD / 2 + 1.1); portal.add(neonLight);
portal.updateMatrixWorld(true);
const SIGN_POS = new V3(0, 6.4, PD / 2 + 0.2).applyMatrix4(portal.matrixWorld);
// скамейки на площади
const benchMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.6 });
const BENCH_A = [];   // углы скамеек (r 8,35): толпа у двери их обходит
for (let i = 0; i < 10; i++) { const a = ENT + Math.PI / 10 + i / 10 * Math.PI * 2; if (Math.abs(Math.atan2(Math.sin(a - ENT), Math.cos(a - ENT))) < 0.45 || Math.abs(Math.cos(2 * a)) < 0.3) continue; BENCH_A.push(a);   /* не у двери и не на осях проспектов: там вбегает толпа */
  const b = new THREE.Group(); faceOut(b, a, 8.35, Y0); const seat = new THREE.Mesh(new RoundedBoxGeometry(1.3, 0.08, 0.36, 1, 0.02), benchMat); seat.position.y = 0.28; b.add(seat);
  const back = new THREE.Mesh(new RoundedBoxGeometry(1.3, 0.3, 0.06, 1, 0.02), benchMat); back.position.set(0, 0.46, -0.16); b.add(back);
  for (const sx of [-0.55, 0.55]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.28, 0.32), metalDark); leg.position.set(sx, 0.14, 0); b.add(leg); }
  b.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); b.userData.vz = 'Скамейки'; scene.add(b); props.push({ obj: b, base: Y0, h: 1.2, sinkT: 52.6 + 0.9 + hash1(i) * 0.1 }); }


// ---------------------------------------------------------------- телебашня и памятники
let minaretLanternMat = null;
// круглый постамент на развязке: две ступени камня, клумба с живой изгородью, подсветка памятника снизу
const PLINTH_H = 0.22;
function capPlinth(x, z, name, seed) {
  const g = new THREE.Group();
  const st1 = new THREE.Mesh(new THREE.CylinderGeometry(CAP_ISL - 0.03, CAP_ISL, 0.12, 96), stoneMat); st1.position.y = 0.06; g.add(st1);
  const st2 = new THREE.Mesh(new THREE.CylinderGeometry(1.06, 1.09, 0.1, 96), plasterMat); st2.position.y = 0.17; g.add(st2);
  const hedge = new THREE.Mesh(new THREE.TorusGeometry(1.47, 0.075, 10, 96), new THREE.MeshStandardMaterial({ color: 0x1f3a1c, roughness: 0.9 })); hedge.rotation.x = Math.PI / 2; hedge.position.y = 0.16; g.add(hedge);
  const FL = 150, fl = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.045, 0), new THREE.MeshStandardMaterial({ roughness: 0.75, emissive: 0xffffff, emissiveIntensity: 0.08 }), FL);
  const PAL = [[0.85, 0.12, 0.18], [0.95, 0.45, 0.6], [0.98, 0.82, 0.25], [0.95, 0.95, 0.92], [0.6, 0.25, 0.75], [0.98, 0.55, 0.15]], m = new THREE.Matrix4(), c = new THREE.Color();
  for (let i = 0; i < FL; i++) { const a = (i + hash1(i * 1.7 + seed) * 0.6) / FL * Math.PI * 2, rr = 1.14 + hash1(i * 3.3 + seed) * 0.25;
    m.makeTranslation(Math.cos(a) * rr, 0.135 + hash1(i * 5.1) * 0.03, Math.sin(a) * rr); fl.setMatrixAt(i, m); const q = PAL[Math.floor(hash1(i * 7.9 + seed) * PAL.length)]; fl.setColorAt(i, c.setRGB(q[0], q[1], q[2])); }
  g.add(fl);
  const upl = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.045, 0.04, 10), new THREE.MeshBasicMaterial({ color: new THREE.Color(3.2, 2.4, 1.4) }), 8);
  for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * Math.PI * 2; m.makeTranslation(Math.cos(a) * 0.98, PLINTH_H + 0.02, Math.sin(a) * 0.98); upl.setMatrixAt(i, m); }
  g.add(upl);
  addLandmark(g, x, z, name);
}   // фонарь минарета загорается, когда искра обходит его
const landmarks = new THREE.Group(); scene.add(landmarks);
function addLandmark(obj, x, z, name, base = 0) { obj.position.set(x, base, z); obj.userData.vz = name; obj.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); landmarks.add(obj); props.push({ obj, base, h: 50, sinkT: sinkT(x, z, props.length) }); }
{
  // телебашня-«жемчужина», как на картинке человека: три колонны от цоколя до верхнего шара, три наклонные опоры
  // к большому нижнему шару, бусины-шары между колоннами, верхний шар, малый шар и шпиль; шары розово-сиреневые
  // в ромбах граней, с белыми поясками и поясом окон; колонны светлые с холодной подсветкой снизу; красные огни
  const tv = new THREE.Group();
  const TV_FRONT = THREE.MathUtils.degToRad(50), UPL = new THREE.Color(0.42, 0.34, 0.95);
  const withUpl = mat => { mat.userData.upl = true; mat.onBeforeCompile = sh => { sh.uniforms.uUpl = { value: UPL };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aUpl; varying float vUpl;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvUpl = aUpl;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vUpl; uniform vec3 uUpl;').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += uUpl * vUpl;'); }; return mat; };
  const tvConc = withUpl(new THREE.MeshStandardMaterial({ color: 0xd6dbe3, roughness: 0.45, metalness: 0.25 }));
  const tvWhite = withUpl(new THREE.MeshStandardMaterial({ color: 0xf0f2f6, roughness: 0.4, metalness: 0.15 }));
  const tvSteel = withUpl(new THREE.MeshStandardMaterial({ color: 0xb4bcc8, roughness: 0.3, metalness: 0.75 }));
  const pearlDraw = emit => (x, w, h) => {   // развёртка шара: ромбы граней, белые пояски, пояс окон у экватора
    x.fillStyle = emit ? '#4a1030' : '#b03a74'; x.fillRect(0, 0, w, h);   /* розовые шары мягко светятся ночью */
    if (!emit) for (let i = 0; i < 40; i++) for (let j = 0; j < 20; j++) { const k = hash1(i * 7.3 + j * 3.1); x.fillStyle = k < 0.3 ? '#b8407c' : k < 0.55 ? '#8a2459' : '#a5316b'; x.fillRect(i * w / 40, j * h / 20, w / 40 + 1, h / 20 + 1); }
    x.strokeStyle = emit ? 'rgba(255,140,205,.5)' : '#efb6d3'; x.lineWidth = 3;
    for (let k = -h; k < w + h; k += 42) { x.beginPath(); x.moveTo(k, 0); x.lineTo(k + h, h); x.stroke(); x.beginPath(); x.moveTo(k + h, 0); x.lineTo(k, h); x.stroke(); }
    for (const v of [0.3, 0.7]) { x.fillStyle = emit ? 'rgba(255,170,220,.35)' : '#f3e7ee'; x.fillRect(0, h * v - 3, w, 6); }
    for (let i = 0; i < 64; i++) { const lit = hash1(i * 3.7 + 0.4) < 0.8; x.fillStyle = emit ? (lit ? '#ffcf8a' : '#000') : (lit ? '#ffe5bd' : '#341629'); x.fillRect(i * w / 64 + 3, h * 0.47, w / 64 - 6, h * 0.06); }
    x.fillStyle = emit ? '#000' : '#f6f2f4'; x.fillRect(0, h * 0.455, w, 5); x.fillRect(0, h * 0.535, w, 5); };
  const pearlMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: canvasTex(1024, 512, pearlDraw(false)), roughness: 0.3, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.18,
    emissive: 0xffffff, emissiveMap: canvasTex(1024, 512, pearlDraw(true)), emissiveIntensity: 1.1 });
  const redOn = new THREE.MeshBasicMaterial({ color: new THREE.Color(8, 0.4, 0.2) }), redDim = new THREE.MeshBasicMaterial({ color: new THREE.Color(3.4, 0.2, 0.1) });
  const polar = (a, r, y) => new V3(Math.cos(a) * r, y, Math.sin(a) * r);
  const T = (geo, mat, y = 0, x = 0, z = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); tv.add(m); return m; };
  const spanCyl = (r0, r1, seg, mat, p0, p1) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r0, p0.distanceTo(p1), seg), mat);
    m.quaternion.setFromUnitVectors(new V3(0, 1, 0), new V3().subVectors(p1, p0).normalize()); m.position.copy(p0).add(p1).multiplyScalar(0.5); tv.add(m); return m; };
  // цоколь
  T(new THREE.CylinderGeometry(3.45, 3.52, 0.3, 64), stoneMat, 0.15);
  T(new THREE.CylinderGeometry(2.4, 2.46, 0.22, 64), plasterMat, 0.41);
  // три колонны до верхнего шара и три наклонные опоры к нижнему шару, у земли — шары-опоры
  const RC = 0.85, COL_A = [TV_FRONT + Math.PI / 3, TV_FRONT - Math.PI / 3, TV_FRONT + Math.PI], LEG_A = [TV_FRONT, TV_FRONT + 2 * Math.PI / 3, TV_FRONT - 2 * Math.PI / 3];
  for (const a of COL_A) { const c = polar(a, RC, 0); T(new THREE.CylinderGeometry(0.34, 0.38, 26.6, 24), tvConc, 0.52 + 13.3, c.x, c.z); }
  for (const a of LEG_A) { const b = polar(a, 3.25, 0.62), top = polar(a, 1.25, 7.8); spanCyl(0.36, 0.27, 20, tvConc, b, top); T(new THREE.SphereGeometry(0.42, 24, 16), tvWhite, 0.7, b.x, b.z); }
  T(new THREE.TorusGeometry(RC, 0.1, 10, 48), tvWhite, 4.2).rotation.x = Math.PI / 2;
  // большой нижний шар, бусины между колоннами, верхний шар
  T(new THREE.SphereGeometry(2.55, 72, 48), pearlMat, 9.6);
  T(new THREE.TorusGeometry(2.58, 0.07, 10, 120), tvWhite, 9.6).rotation.x = Math.PI / 2;
  for (const y of [14.4, 17.0, 19.6, 22.2]) { T(new THREE.SphereGeometry(0.66, 36, 24), pearlMat, y); T(new THREE.TorusGeometry(RC + 0.02, 0.08, 8, 48), tvWhite, y - 0.75).rotation.x = Math.PI / 2; }
  T(new THREE.SphereGeometry(2.15, 72, 48), pearlMat, 26.6);
  T(new THREE.TorusGeometry(2.18, 0.06, 10, 120), tvWhite, 26.6).rotation.x = Math.PI / 2;
  // над верхним шаром: ствол, малый шар, шпиль из трёх звеньев с муфтами
  T(new THREE.CylinderGeometry(0.3, 0.42, 4.9, 24), tvConc, 31.05);
  T(new THREE.SphereGeometry(0.75, 36, 24), pearlMat, 34.05);
  T(new THREE.CylinderGeometry(0.16, 0.24, 5.0, 16), tvSteel, 37.2);
  T(new THREE.CylinderGeometry(0.22, 0.22, 0.14, 16), tvWhite, 39.72);
  T(new THREE.CylinderGeometry(0.09, 0.15, 5.0, 12), tvSteel, 42.25);
  T(new THREE.CylinderGeometry(0.13, 0.13, 0.12, 12), tvWhite, 44.8);
  T(new THREE.CylinderGeometry(0.035, 0.08, 3.45, 10), tvSteel, 46.58);
  // красные огни: верх и верхний шар мигают, остальные горят ровно
  const blink = new THREE.Group(); tv.add(blink);
  const lamp = (mat, grp, p, r) => { const m = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), mat); m.position.copy(p); grp.add(m); };
  lamp(redOn, blink, new V3(0, 48.4, 0), 0.2);
  for (let k = 0; k < 3; k++) lamp(redOn, blink, polar(TV_FRONT + k * 2 * Math.PI / 3, 0.9, 28.58), 0.13);
  for (const s of [-1, 1]) lamp(redDim, tv, polar(TV_FRONT + s * Math.PI / 2, 0.23, 39.72), 0.1);
  for (const a of LEG_A) lamp(redDim, tv, polar(a, 1.45, 7.9), 0.1);
  tv.userData.blink = blink;
  // подсветка снизу: яркость по высоте над землёй (в координатах башни — не зависит от ухода в доску)
  tv.updateMatrixWorld(true); const _vt = new V3();
  tv.traverse(o => { if (!o.isMesh || !o.material.userData.upl) return; const g = o.geometry = o.geometry.clone(), pos = g.attributes.position, at = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) { const y = _vt.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).y; at[i] = 0.03 + 0.55 * Math.exp(-y / 6.5) + 0.2 * Math.exp(-Math.abs(y - 12.6) / 1.2) + 0.2 * Math.exp(-Math.abs(y - 29.0) / 1.2); }
    g.setAttribute('aUpl', new THREE.BufferAttribute(at, 1)); });
  addLandmark(tv, TVP[0], TVP[1], 'Телебашня');
  capPlinth(-29, -29, 'Постамент часовой башни', 3); capPlinth(29, -29, 'Постамент обелиска', 7);
  // часовая башня, как ташкентские Куранты: квадратный ствол с пилястрами, часы на всех четырёх гранях, шатёр и шпиль
  const ct = new THREE.Group();
  const towerMat = new THREE.MeshStandardMaterial({ color: 0xe9dcc4, roughness: 0.8 });
  const roofMat = new THREE.MeshPhysicalMaterial({ color: 0x1a4fd0, roughness: 0.28, clearcoat: 1, clearcoatRoughness: 0.1 });
  minaretLanternMat = new THREE.MeshStandardMaterial({ color: 0xf4ecda, roughness: 0.6, emissive: 0xffe0a4, emissiveIntensity: 0.05 });   // циферблаты светятся ночью
  const cAdd = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); ct.add(m); return m; };
  const W = 1.35;   /* ствол шире: башня не карандаш, пропорции ближе к ташкентским Курантам */
  cAdd(new RoundedBoxGeometry(0.84 * W, 0.5, 0.84 * W, 2, 0.03), stoneMat, 0, 0.25, 0);
  cAdd(new RoundedBoxGeometry(0.72 * W, 7.0, 0.72 * W, 2, 0.03), towerMat, 0, 4.0, 0);
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) cAdd(new THREE.BoxGeometry(0.1 * W, 7.0, 0.1 * W), towerMat, sx * 0.36 * W, 4.0, sz * 0.36 * W);
  for (const y of [2.6, 5.2]) cAdd(new RoundedBoxGeometry(0.8 * W, 0.08, 0.8 * W, 1, 0.02), towerMat, 0, y, 0);
  cAdd(new RoundedBoxGeometry(0.84 * W, 1.1, 0.84 * W, 2, 0.03), towerMat, 0, 8.05, 0);
  cAdd(new RoundedBoxGeometry(0.95 * W, 0.12, 0.95 * W, 2, 0.03), towerMat, 0, 8.66, 0);
  const roof = cAdd(new THREE.ConeGeometry(0.64 * W, 1.45, 4), roofMat, 0, 9.44, 0); roof.rotation.y = Math.PI / 4;
  cAdd(new THREE.CylinderGeometry(0.015, 0.035, 0.7, 8), brass, 0, 10.5, 0); cAdd(new THREE.SphereGeometry(0.06, 12, 8), brass, 0, 10.15, 0);
  const handMat = new THREE.MeshStandardMaterial({ color: 0x1d1a17, roughness: 0.5, metalness: 0.6 });
  for (let k = 0; k < 4; k++) {   // часы на каждой грани, по центру
    const face = new THREE.Group(); face.rotation.y = k * Math.PI / 2; face.position.y = 8.05; face.scale.setScalar(W); ct.add(face);   /* циферблат растёт вместе с гранью */
    const dial = new THREE.Mesh(new THREE.CircleGeometry(0.3, 48), minaretLanternMat); dial.position.set(0, 0, 0.425); face.add(dial);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.305, 0.025, 8, 48), brass); rim.position.set(0, 0, 0.43); face.add(rim);
    for (let h = 0; h < 12; h++) { const a = h / 12 * Math.PI * 2; const tick = new THREE.Mesh(new THREE.BoxGeometry(h % 3 ? 0.018 : 0.03, h % 3 ? 0.05 : 0.08, 0.01), handMat); tick.position.set(Math.sin(a) * 0.25, Math.cos(a) * 0.25, 0.43); tick.rotation.z = -a; face.add(tick); }
    for (const [len, ang, wdt] of [[0.17, 0.52, 0.03], [0.24, -1.05, 0.02]]) { const hand = new THREE.Mesh(new THREE.BoxGeometry(wdt, len, 0.012), handMat); hand.geometry.translate(0, len / 2 - 0.02, 0); hand.position.set(0, 0, 0.438); hand.rotation.z = ang; face.add(hand); }
  }
  addLandmark(ct, -29, -29, 'Часовая башня', PLINTH_H);
  const obel = new THREE.Group();
  const ped = new THREE.Mesh(new RoundedBoxGeometry(0.9, 0.62, 0.9, 2, 0.03), stoneMat); ped.position.y = 0.31; obel.add(ped);   /* пьедестал по ширине вписан в круг искры */
  const corn = new THREE.Mesh(new RoundedBoxGeometry(0.95, 0.08, 0.95, 2, 0.02), plasterMat); corn.position.y = 0.66; obel.add(corn);
  const ob = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.36, 8.3, 4), plasterMat); ob.position.y = 0.7 + 4.15; ob.rotation.y = Math.PI / 4; obel.add(ob);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.335, 0.345, 0.22, 4, 1, true), new THREE.MeshStandardMaterial({ color: 0xd9a441, roughness: 0.3, metalness: 1 })); band.position.y = 2.2; band.rotation.y = Math.PI / 4; obel.add(band);
  const tip = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.5, 4), new THREE.MeshStandardMaterial({ color: 0xffc35a, roughness: 0.25, metalness: 1 })); tip.position.y = 9.25; tip.rotation.y = Math.PI / 4; obel.add(tip);
  addLandmark(obel, 29, -29, 'Обелиск', PLINTH_H);
  for (const [x, z] of [[29, 29], [-29, 29]]) { const f = new THREE.Group(); const b = new THREE.Mesh(new THREE.CylinderGeometry(1.6, 1.7, 0.4, 48), stoneMat); b.position.y = 0.2; f.add(b); addLandmark(f, x, z, 'Фонтан'); }
}

// ---------------------------------------------------------------- люди
// Фигурки шагают: бедро, голень и руки качаются в шейдере по фазе шага (атрибут экземпляра aWalk: фаза, размах, бег).
// Фаза растёт с пройденным путём — ноги не скользят. Пешеход идёт 1–1,8 м/с в пересчёте на рост фигурки,
// держится правой стороны, на конце тротуара разворачивается лицом по ходу. На подиум павильона никто не заходит.
const walkPaths = [];
// прохожие идут только по тротуару: где дорожка выходит на проезжую часть (у развязок проспект сливается с бульваром),
// она обрывается — там прохожие разворачиваются; людей на куске — по его длине
function walkOnSidewalk(a, b, nAll, lat) {
  const L = a.distanceTo(b), n = Math.ceil(L / 0.1); let s0 = null;
  for (let i = 0; i <= n; i++) { const p = a.clone().lerp(b, i / n), ok = roadSD(p.x, p.z) > 0.35 + lat;
    if (ok && s0 === null) s0 = i;
    if ((!ok || i === n) && s0 !== null) { const e = ok ? i : i - 1, pa = a.clone().lerp(b, s0 / n), pb = a.clone().lerp(b, e / n), len = pa.distanceTo(pb);
      if (len > 2.5) walkPaths.push({ poly: new Poly([pa, pb]), n: Math.max(2, Math.round(nAll * len / L)), lat, bounce: true }); s0 = null; } }
}
{ const ring = []; for (let i = 0; i < 180; i++) { const a = i / 180 * Math.PI * 2; ring.push(new V3(Math.cos(a) * 11.4, 0, Math.sin(a) * 11.4)); } walkPaths.push({ poly: new Poly(ring, true), n: 110, lat: 0.42 }); }
for (const [sx, sz] of ARMS) {
  const ax = new V3(sx * R2, 0, sz * R2), nrm = new V3(-ax.z, 0, ax.x);
  for (const side of [-1, 1]) { const off = AV_HALF + 0.67; const a = ax.clone().multiplyScalar(16.4).addScaledVector(nrm, off * side), b = ax.clone().multiplyScalar(35.4).addScaledVector(nrm, off * side); walkOnSidewalk(a, b, 34, 0.15); }   /* между деревьями у бордюра и фасадами */
}
for (const zz of [-29 - (NAV_HALF + 0.9), -29 + (NAV_HALF + 0.9)]) walkOnSidewalk(new V3(-23.4, 0, zz), new V3(23.4, 0, zz), 40, 0.12);
for (const al of ALLEY) { const [x0, z0] = onAlley(al, al.a + 0.4, 0), [x1, z1] = onAlley(al, al.b - 0.4, 0); walkPaths.push({ poly: new Poly([new V3(x0, 0, z0), new V3(x1, 0, z1)]), n: Math.max(2, Math.round((al.b - al.a) / 5)), lat: 0.5, bounce: true }); }   /* гуляют по аллеям */
const walkers = [];
walkPaths.forEach((wp, pi) => { for (let i = 0; i < wp.n; i++) { const h = hash1(pi * 31.7 + i * 1.37); walkers.push({ wp, s0: h * wp.poly.L, v: (0.42 + hash1(i * 7.1 + pi) * 0.32) * (hash1(i * 2.3 + pi * 5) < 0.5 ? -1 : 1), lane: 0.03 + hash1(i * 4.9 + pi) * wp.lat, b: 0.7 + hash1(i * 9.7 + pi * 2) * 0.6 }); } });
const NF = 520, followers = [];
for (let j = 0; j < NF; j++) { const u = j / NF; followers.push({ d: 0.3 + 6.2 * Math.pow(u, 1.15), J: 12.6 + 30 * u + hash1(j * 3.1) * 1.5, lat: (hash1(j * 7.7) - 0.5) * 3.6, b: 0.7 + hash1(j * 1.9) * 0.6, wob: hash1(j * 5.3) * 6.28 }); }
const NS = 1100, streams = [];
for (let j = 0; j < NS; j++) { const arm = j % 4; streams.push({ arm, s0: hash1(j * 2.71) * 30, v: 1.3 + hash1(j * 1.33) * 1.0, lat: (hash1(j * 8.11) - 0.5) * 2 * 2.15, b: 0.7 + hash1(j * 4.4) * 0.6 }); }   /* внутри линии деревьев и фонарей проспекта (2,7) */
const NP = walkers.length + NF + NS;
// фигурка как на архитектурном макете: туловище-капсула, голова; нога — бедро и голень, чтобы сгибалось колено
const personGeo = (() => { const parts = [];
  const tag = (g, part, lb) => { g = g.toNonIndexed(); const n = g.attributes.position.count;   /* aPart: 0 рубашка, 1 брюки, 2 голова; aLimb: 0 тело, 1/2 бедро, 3/4 голень, 5/6 плечо, 7/8 предплечье */
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(new Float32Array(n).fill(part), 1)); g.setAttribute('aLimb', new THREE.Float32BufferAttribute(new Float32Array(n).fill(lb), 1)); parts.push(g); };
  const limb = (r, len, x, y, part, lb, rz = 0) => { const g = new THREE.CapsuleGeometry(r, len, 2, 8); g.translate(0, -len / 2 - r, 0); g.rotateZ(rz); g.translate(x, y, 0); tag(g, part, lb); };
  const torso = new THREE.CapsuleGeometry(0.068, 0.2, 3, 10); torso.scale(1.15, 1, 0.8); torso.translate(0, 0.47, 0); tag(torso, 0, 0);
  const head = new THREE.SphereGeometry(0.06, 12, 8); head.translate(0, 0.69, 0.005); tag(head, 2, 0);
  for (const sd of [-1, 1]) {
    limb(0.031, 0.1, sd * 0.045, 0.335, 1, sd < 0 ? 1 : 2);          // бедро: таз 0,335 → колено 0,173
    limb(0.027, 0.11, sd * 0.045, 0.185, 1, sd < 0 ? 3 : 4);         // голень: колено → стопа 0,021
    limb(0.022, 0.085, sd * 0.098, 0.57, 0, sd < 0 ? 5 : 6);         // плечо: 0,57 → локоть 0,441
    limb(0.019, 0.085, sd * 0.098, 0.452, 0, sd < 0 ? 7 : 8);        // предплечье с кистью: локоть → 0,329
  }
  const g = mergeGeometries(parts); g.computeVertexNormals(); return g; })();
const personGeoStatic = personGeo.clone();   // клиенты в дверях стоят: без атрибута шага
const walkAttr = new THREE.InstancedBufferAttribute(new Float32Array(NP * 4), 4);   // фаза, размах, бег, «спокоен» (1 − ликование)
personGeo.setAttribute('aWalk', walkAttr);
const personMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.75, emissive: 0xffffff, emissiveIntensity: 0.14 });
personMat.onBeforeCompile = sh => {   /* шаг: бедро, колено, плечо, локоть, разворот плеч; ликование; рубашка цвета экземпляра, брюки, обувь, лицо, кисти */
  sh.uniforms.uTimeP = U.uTime;
  sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>
attribute float aPart; attribute float aLimb; attribute vec4 aWalk; uniform float uTimeP; varying float vPart; varying float vHy; varying float vLimb;
vec3 rotX(vec3 p, vec3 o, float a) { p -= o; float c = cos(a), s = sin(a); return o + vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c); }
vec3 rotZ(vec3 p, vec3 o, float a) { p -= o; float c = cos(a), s = sin(a); return o + vec3(p.x * c - p.y * s, p.x * s + p.y * c, p.z); }
vec3 rotY(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x * c + p.z * s, p.y, -p.x * s + p.z * c); }
// aWalk: фаза шага, размах (0 — стоит), бег 0..1, «спокоен» (у фигурок без атрибута — 1, ликование = 1 − w); вперёд — к +z
vec3 gait(vec3 p, float lb, vec4 wk, float isN) {
  float amp = wk.y, run = wk.z, ch = 1. - wk.w;
  if (amp < 1e-4 && ch < 1e-4) return p;
  bool sa = mod(lb, 2.) > .5; float sx = sa ? -1. : 1.; float ph = wk.x + (sa ? 0. : 3.14159265); vec3 o = vec3(0.);
  if (lb > .5 && lb < 4.5) {   // нога: бедро и колено (в фазе переноса), при ликовании чуть пружинят
    float hip = amp * mix(.45, .66, run) * sin(ph), knee = amp * mix(.4, 1.1, run) * max(0., cos(ph)) + ch * .1;
    if (lb > 2.5) p = rotX(p, isN > .5 ? o : vec3(.045 * sx, .179, 0.), knee);
    p = rotX(p, isN > .5 ? o : vec3(.045 * sx, .335, 0.), -hip);
  } else if (lb > 4.5) {   // рука: локоть, мах из плеча против ноги своей стороны, при ликовании — вверх «V» и машут
    float sw = amp * mix(.32, .52, run) * sin(ph + 3.14159265) * (1. - ch);
    float elb = (mix(.22, 1.4, run) + .22 * amp * max(0., sin(ph + 3.14159265))) * (1. - ch) + ch * (.3 + .3 * sin(uTimeP * 9. + wk.x));
    if (lb > 6.5) p = rotX(p, isN > .5 ? o : vec3(.098 * sx, .446, 0.), -elb);
    p = rotX(p, isN > .5 ? o : vec3(.098 * sx, .57, 0.), -sw);
    p = rotZ(p, isN > .5 ? o : vec3(.098 * sx, .57, 0.), sx * (.08 + ch * (2.4 + .1 * sin(uTimeP * 7. + wk.x * 1.7))));
  }
  if (lb < .5 || lb > 4.5) p = rotY(p, -.12 * amp * sin(ph) * (1. - ch));   // плечи разворачиваются против таза
  return p;
}`).replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nobjectNormal = gait(objectNormal, aLimb, aWalk, 1.);')
    .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = aPart; vHy = position.y; vLimb = aLimb; transformed = gait(transformed, aLimb, aWalk, 0.);');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vPart; varying float vHy; varying float vLimb;')
    .replace('#include <color_fragment>', `#include <color_fragment>
#ifdef USE_COLOR
  vec3 shirt = vColor;   /* во фрагментном шейдере цвет экземпляра приходит под USE_COLOR */
#else
  vec3 shirt = vec3(.92);
#endif
  float hv = fract(dot(shirt, vec3(7.13, 3.31, 5.77)));
  vec3 trousers = mix(vec3(.05, .055, .07), mix(vec3(.16, .14, .12), vec3(.12, .15, .24), step(.5, hv)), step(.3, hv));
  trousers = mix(trousers, vec3(.03, .028, .03), step(vHy, .06));   // обувь
  vec3 skin = mix(vec3(.5, .33, .24), vec3(.74, .55, .42), fract(hv * 3.7));
  vec3 headC = mix(skin, vec3(.035, .03, .028), smoothstep(.703, .716, vHy));
  vec3 partCol = vPart > 1.5 ? headC : vPart > .5 ? trousers : shirt;
  if (vLimb > 6.5 && vHy < .352) partCol = skin;   // кисти
  diffuseColor.rgb = partCol;`)
    .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance *= partCol;'); };
const people = new THREE.InstancedMesh(personGeo, personMat, NP); people.castShadow = true;
const pplKind = new Uint8Array(NP);   // для проверок: кто стоит под номером k в этом кадре (0 прохожий, 1 бегущий за искрой, 2 поток к павильону)
const PEOPLE_PAL = [[0.9, 0.9, 0.92], [0.8, 0.77, 0.7], [0.16, 0.22, 0.42], [0.62, 0.14, 0.14], [0.52, 0.34, 0.24], [0.86, 0.6, 0.2], [0.24, 0.24, 0.26], [0.1, 0.1, 0.11], [0.42, 0.58, 0.86], [0.62, 0.3, 0.46]];   // одежда разных цветов: много тёмного, несколько ярких
const _pq = new THREE.Quaternion(), _pe = new THREE.Euler(), _pd = new V3();
// фигурка смотрит по ходу; amp — размах шага (0 стоит), run — бег (наклон, частый высокий шаг)
function person(dir, sc, phase, run, amp) { const yaw = Math.atan2(dir.x, dir.z);
  _p.y += 0.022 * Math.abs(Math.sin(phase)) * sc * (1 + run) * amp;
  _pe.set((0.035 + 0.12 * run) * amp, yaw, 0.025 * Math.sin(phase) * amp, 'YXZ'); _pq.setFromEuler(_pe); return _m.compose(_p, _pq, _s.setScalar(sc)); }
// люди не заходят на подиум павильона (r 6,8); у входа встают перед ступенями
function keepOffPav(p, seed) {
  const r = Math.hypot(p.x, p.z); if (r > 8.4) return;
  const a = Math.atan2(p.z, p.x), da = Math.abs(Math.atan2(Math.sin(a - ENT), Math.cos(a - ENT)));
  const R = 7.05 + 0.95 * (1 - sstep(0.26, 0.42, da)) + 0.3 * hash1(seed * 1.7 + 0.3);   /* к сектору входа радиус растёт плавно: без скачка; у входа — за углами ступеней */
  if (r < R) { const k = R / Math.max(r, 1e-3); p.x *= k; p.z *= k; }
}
// ---------------------------------------------------------------- толпа у двери
// Погоня бежит за искрой по её пути (задержка d, смещение вбок). Когда искра въехала в дверь (T_IN), каждый, кто уже
// у входа (от 69° за дверью до 92° перед ней), идёт к своему месту; кто позади павильона — добегает до входа по пути
// искры; кто ещё на проспекте — выбегает на площадь. Места — веер перед ступенями: ближе к двери тот, кто пришёл
// раньше. Путь к месту считается один раз маленькой симуляцией толпы: вокруг павильона, с плавным торможением;
// люди расталкивают друг друга и обходят подиум, ступени и скамейки. Шаг 1/120 с, трек — 1/60 с.
const _cd = new V3();
const chDirH = s => 0.6 + 2.4 * (1 - sstep(2, 7, Math.abs(s - SP.S.plazaIn)));   // на въезде на площадь поворот круче: смещение вбок поворачивается плавнее
// препятствия у пути погони — деревья, фонари, скамейки: где путь искры проходит рядом, s вдоль пути и l вбок, R — радиус с телом
const CH_OBS = (() => {
  const obs = [], out = [], p = new V3(), d = new V3(), DS = 0.25, n = Math.floor(SP.poly.L / DS), P = new Float32Array((n + 1) * 2);
  for (const tr of trees) if (!tr.hide) obs.push([tr.x, tr.z, tr.r + 0.14]);
  for (const l of lamps) if (!l.drop) obs.push([l.x, l.z, 0.2]);
  for (const a of BENCH_A) for (const o of [-0.45, 0, 0.45]) obs.push([Math.cos(a) * 8.35 - Math.sin(a) * o, Math.sin(a) * 8.35 + Math.cos(a) * o, 0.42]);
  for (let i = 0; i <= n; i++) { SP.poly.at(i * DS, p); P[2 * i] = p.x; P[2 * i + 1] = p.z; }
  const dist = (s, ox, oz) => { SP.poly.at(s, p); return Math.hypot(p.x - ox, p.z - oz); };
  for (const [ox, oz, R] of obs) { let d1 = Infinity, d2 = Infinity;   // каждый местный минимум расстояния — отдельный проход мимо
    for (let i = 0; i <= n; i++) { const dd = Math.hypot(P[2 * i] - ox, P[2 * i + 1] - oz);
      if (i >= 2 && d1 <= d2 && d1 < dd && d1 < 6.6) { let s0 = (i - 2) * DS, s1 = i * DS;
        for (let it = 0; it < 14; it++) { const m1 = s0 + (s1 - s0) / 3, m2 = s1 - (s1 - s0) / 3; if (dist(m1, ox, oz) < dist(m2, ox, oz)) s1 = m2; else s0 = m1; }
        const s = (s0 + s1) / 2; SP.poly.at(s, p); SP.poly.dir(s, d, chDirH(s)); const l = (ox - p.x) * -d.z + (oz - p.z) * d.x;
        if (s > 0.5 && s < SP.poly.L - 0.5 && Math.abs(l) < 6.6) out.push({ s, l, R }); }
      d2 = d1; d1 = dd; } }
  out.sort((a, b) => a.s - b.s); log('chase obstacles', out.length); return out;
})();
const CH_GRID = (() => { const g = new Map(), add = (x, z, R) => { const k = Math.floor(x) * 1000 + Math.floor(z); (g.get(k) || g.set(k, []).get(k)).push([x, z, R]); };   // те же препятствия по клеткам 1×1
  for (const tr of trees) if (!tr.hide) add(tr.x, tr.z, tr.r + 0.1);
  for (const l of lamps) if (!l.drop) add(l.x, l.z, 0.16);
  for (const a of BENCH_A) for (const o of [-0.45, 0, 0.45]) add(Math.cos(a) * 8.35 - Math.sin(a) * o, Math.sin(a) * 8.35 + Math.cos(a) * o, 0.36);
  return g; })();
function chaseOffObs(p) {   // последняя страховка: отталкивание от искры не задвигает человека в дерево, фонарь или скамейку
  for (let it = 0; it < 3; it++) { const cx = Math.floor(p.x), cz = Math.floor(p.z);   // фонарь и дерево бывают рядом: выталкивание в несколько проходов
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const L = CH_GRID.get((cx + i) * 1000 + cz + j); if (!L) continue;
      for (const [x, z, R] of L) { const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz); if (d < R && d > 1e-4) { p.x = x + dx / d * R; p.z = z + dz / d * R; } } } }
}
const CH_CAPS = [[-29, -29], [29, -29]];   // острова с часовой башней и обелиском: путь искры огибает их по кругу
function chaseLat(s, lat, px, pz) {   // смещение вбок с учётом островов развязок: внутренняя сторона плавно прижата к дороге
  for (const [cx, cz] of CH_CAPS) { const dx = cx - px, dz = cz - pz, w = 1 - sstep(3.2, 7.0, Math.hypot(dx, dz)); if (w <= 0) continue;
    const sg = dx * -_cd.z + dz * _cd.x >= 0 ? 1 : -1, li = lat * sg; if (li > 0) lat = sg * lerp(li, 0.5 * Math.tanh(li / 0.5), w); }
  return lat;
}
function chasePos(f, t, out, spk) {   // бегущий за искрой: точка пути с задержкой f.d и смещением вбок; возвращает путь s
  const tt = t - f.d, s = tt < 10 ? 0 : sparkS(tt);
  SP.poly.at(s, out); SP.poly.dir(s, _cd, chDirH(s));
  const merge = 1 + 1.4 * (1 - sstep(f.J, f.J + 0.8, t));
  let lat = chaseLat(s, f.lat * merge + 0.15 * Math.sin(t * 3 + f.wob), out.x, out.z);
  const latB = chaseLat(s, f.lat * merge, out.x, out.z);   // сторона обхода — по смещению без покачивания: не перескакивает
  { let lo = 0, hi = CH_OBS.length; while (lo < hi) { const m = (lo + hi) >> 1; if (CH_OBS[m].s < s - 1.8) lo = m + 1; else hi = m; }
    for (let k = lo; k < CH_OBS.length && CH_OBS[k].s < s + 1.8; k++) { const e = CH_OBS[k], q = 1 - ((s - e.s) / (3 * e.R)) ** 2; if (q <= 0) continue;
      const H = e.R * Math.sqrt(q), sd = latB >= e.l ? 1 : -1; if ((lat - e.l) * sd < H) lat = e.l + sd * H; } }   // обходят дерево, фонарь, скамейку плавной дугой
  out.x += -_cd.z * lat; out.z += _cd.x * lat;
  const ex = out.x - spk.pos.x, ez = out.z - spk.pos.z, ed = Math.hypot(ex, ez) + 1e-4; if (ed < 1.3) { out.x = spk.pos.x + ex / ed * 1.3; out.z = spk.pos.z + ez / ed * 1.3; }
  chaseOffObs(out); keepOffPav(out, f.wob); return s;
}
const T_IN = 47.75;   // искра въехала в дверь
const CROWD = (() => {
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));
  const t0 = T_IN, t1 = 54.6, DT = 1 / 120, REC = 2, RATE = 1 / (DT * REC), steps = Math.round((t1 - t0) / DT), N = steps / REC + 1, NFc = followers.length;
  const V_FAST = 12, A_MAX = 24, A_BRAKE = 12, D_SEP = 0.25, BODY = 0.13;
  const FX = E.x * 6.2, FZ = E.z * 6.2;                                                 // дверь: на неё смотрят стоящие
  const lu = (x, z) => x * E.x + z * E.z, ll = (x, z) => x * PSIDE.x + z * PSIDE.z;      // вдоль оси входа и вбок
  const R_POD = 7.0, U_STEP = 7.71, L_STEP = 1.85, R_BENCH = 8.35, BT = 0.65, BN = 0.18;
  function blocked(x, z, m, noPod = false) {   // подиум, ступени, скамейки с запасом m
    if (!noPod && Math.hypot(x, z) < R_POD + m) return true;
    const u = lu(x, z), l = ll(x, z); if (u > 6.3 && u < U_STEP + m && Math.abs(l) < L_STEP + m) return true;
    for (const a of BENCH_A) { const ca = Math.cos(a), sa = Math.sin(a), dx = x - ca * R_BENCH, dz = z - sa * R_BENCH;
      if (Math.abs(-dx * sa + dz * ca) < BT + m && Math.abs(dx * ca + dz * sa) < BN + m) return true; }
    return false;
  }
  function project(p) {   // выталкивает тело из подиума, ступеней и скамеек
    let r = Math.hypot(p.x, p.z); const R0 = R_POD + BODY;
    if (r < R0) { const k = R0 / Math.max(r, 1e-3); p.x *= k; p.z *= k; }
    let u = lu(p.x, p.z), l = ll(p.x, p.z); const UM = U_STEP + BODY, LM = L_STEP + BODY;
    if (u > 6.3 && u < UM && Math.abs(l) < LM) { if (UM - u < LM - Math.abs(l)) u = UM; else l = (l < 0 ? -1 : 1) * LM; p.x = E.x * u + PSIDE.x * l; p.z = E.z * u + PSIDE.z * l; }
    for (const a of BENCH_A) { const ca = Math.cos(a), sa = Math.sin(a), cx = ca * R_BENCH, cz = sa * R_BENCH, dx = p.x - cx, dz = p.z - cz;
      let tg = -dx * sa + dz * ca, nr = dx * ca + dz * sa; const TM = BT + BODY, NM = BN + BODY;
      if (Math.abs(tg) < TM && Math.abs(nr) < NM) { if (TM - Math.abs(tg) < NM - Math.abs(nr)) tg = (tg < 0 ? -1 : 1) * TM; else nr = (nr < 0 ? -1 : 1) * NM; p.x = cx - sa * tg + ca * nr; p.z = cz + ca * tg + sa * nr; } }
    r = Math.hypot(p.x, p.z); if (r > 11.45) { p.x *= 11.45 / r; p.z *= 11.45 / r; }   // не заходят в кольцо деревьев площади (r 11,95)
  }
  function projectSoft(p, lim) { const x0 = p.x, z0 = p.z; project(p); const dx = p.x - x0, dz = p.z - z0, m = Math.hypot(dx, dz); if (m > lim) { p.x = x0 + dx * lim / m; p.z = z0 + dz * lim / m; } }
  const REP = { x: 0, z: 0 };
  function repel(x, z) {   // обход заранее: у скамейки — в сторону по радиусу, у ступеней — вперёд, к площади
    REP.x = 0; REP.z = 0;
    for (const a of BENCH_A) { const ca = Math.cos(a), sa = Math.sin(a), dx = x - ca * R_BENCH, dz = z - sa * R_BENCH, tg = -dx * sa + dz * ca, nr = dx * ca + dz * sa;
      const w = 1.4 * sat(1 - Math.abs(nr) / (BN + 0.5)) * sat((BT + 0.9 - Math.abs(tg)) / 0.6); if (w > 0) { const sg = nr < 0 ? -1 : 1; REP.x += ca * sg * w; REP.z += sa * sg * w; } }
    const u = lu(x, z), l = ll(x, z), w = 1.4 * sat((U_STEP + 0.5 - u) / 0.5) * sat((L_STEP + 0.9 - Math.abs(l)) / 0.6); if (w > 0) { REP.x += E.x * w; REP.z += E.z * w; }
    return REP;
  }
  // места: случайные точки без рядов (не ближе md друг к другу; у двери плотнее), «стоимость» — эллипс у ступеней
  const cost = (x, z) => Math.hypot(lu(x, z) - 6.9, 0.62 * ll(x, z));
  const rr = rng(20261202), cand = [], CELL = 0.3, G0 = -13.5, GW = 90, gHead = new Int32Array(GW * GW).fill(-1), gNext = [];
  for (let it = 0; it < 120000; it++) {
    const a = ENT + (rr() * 2 - 1) * 1.3, r = Math.sqrt(lerp(7.2 * 7.2, 10.72 * 10.72, rr())), x = Math.cos(a) * r, z = Math.sin(a) * r;
    if (blocked(x, z, 0.2)) continue;
    const c = cost(x, z), md = 0.26 + 0.05 * sat((c - 1.3) / 2.5), gi = Math.floor((x - G0) / CELL), gj = Math.floor((z - G0) / CELL);
    let ok = true;
    for (let dj = -2; dj <= 2 && ok; dj++) for (let di = -2; di <= 2 && ok; di++) { const gx = gi + di, gz = gj + dj; if (gx < 0 || gz < 0 || gx >= GW || gz >= GW) continue;
      for (let q = gHead[gz * GW + gx]; q >= 0; q = gNext[q]) if (Math.hypot(cand[q].x - x, cand[q].z - z) < md) { ok = false; break; } }
    if (!ok) continue;
    gNext.push(gHead[gj * GW + gi]); gHead[gj * GW + gi] = cand.length; cand.push({ x, z, c, th: a, r });
  }
  cand.sort((p, q) => p.c - q.c);
  const slots = cand.slice(0, NFc);
  // состояние погони: точка, скорость, курс, фаза шага (как в setPeople)
  const spk = SparkTmp(), P = new V3(), Q = new V3(), Dd = new V3(), scOf = f => 0.86 + 0.2 * hash1(f.wob * 2.9);
  function chaseLite(f, t, o) { const s = chasePos(f, t, P, spk); SP.poly.dir(s, Dd); o.x = P.x; o.z = P.z; o.yaw = Math.atan2(Dd.x, Dd.z);
    const tt = t - f.d; o.sp = Math.max(0, (sparkS(tt + 0.05) - sparkS(tt - 0.05)) * 10); o.ph = 2 * Math.PI * s / (1.05 * scOf(f)) + f.wob; return o; }   // spk — на момент t
  function chaseFull(f, t, o) { const h = 1 / 480;
    sparkState(t + h, spk, false); chasePos(f, t + h, Q, spk); sparkState(t - h, spk, false); chasePos(f, t - h, P, spk);
    const vx = (Q.x - P.x) / (2 * h), vz = (Q.z - P.z) / (2 * h); sparkState(t, spk, false); chaseLite(f, t, o); o.vx = vx; o.vz = vz; return o; }
  // когда кто выходит из погони
  const ag = followers.map((f, i) => {
    let tr = 44.0 + f.d;
    if (tr < t0) { tr = t0;
      for (let it = 0; it < 600; it++, tr += 1 / 120) { sparkState(tr, spk, false); chasePos(f, tr, P, spk); const da = wrap(Math.atan2(P.z, P.x) - ENT); if (da >= -1.2 && da <= 1.6) break; } }
    return { i, f, tr, sc: scOf(f), on: false, x: 0, z: 0, vx: 0, vz: 0, px: 0, pz: 0, th: 0, tht: 0, tx: 0, tz: 0, yaw: 0, ph: 0, sp: 0, rel: 0, settled: false, tSet: 1e9, stuck: 0, cell: 0 };
  });
  // кому какое место: по оценке прихода; место — у точки, где человек затормозит
  const cs = { x: 0, z: 0, vx: 0, vz: 0, yaw: 0, sp: 0, ph: 0 };
  for (const a of ag) { chaseFull(a.f, a.tr, cs);
    const v = Math.hypot(cs.vx, cs.vz) + 1e-6, r = Math.hypot(cs.x, cs.z), th = Math.atan2(cs.z, cs.x);
    const vt = (-cs.vx * Math.sin(th) + cs.vz * Math.cos(th)) / v, vr = (cs.vx * Math.cos(th) + cs.vz * Math.sin(th)) / v, sd = Math.min(v * v / (2 * A_MAX), 8);
    a.sth = th + vt * sd / r; a.sr = clamp(r + vr * sd, 7.4, 10.6);
    a.arr = a.tr + v / A_MAX + Math.hypot(wrap(ENT - a.sth) * 9, a.sr - 8.6) / 8;
  }
  const used = new Uint8Array(slots.length);
  for (const a of ag.slice().sort((p, q) => p.arr - q.arr || p.i - q.i)) { let best = -1, bs = Infinity;
    for (let k = 0; k < slots.length; k++) { if (used[k]) continue; const sl = slots[k];
      const sc = sl.c + 0.8 * Math.hypot(wrap(sl.th - a.sth) * 0.5 * (sl.r + a.sr), sl.r - a.sr); if (sc < bs) { bs = sc; best = k; } }
    if (best >= 0) { used[best] = 1; a.tx = slots[best].x; a.tz = slots[best].z; } else { a.tx = E.x * 11.2; a.tz = E.z * 11.2; }
  }
  // симуляция
  const X = new Float32Array(NFc * N), Z = new Float32Array(NFc * N), YW = new Float32Array(NFc * N), PH = new Float32Array(NFc * N), SPD = new Float32Array(NFc * N);
  const GH = new Int32Array(GW * GW), GN = new Int32Array(NFc), CMX = new Float32Array(NFc), CMZ = new Float32Array(NFc), CSX = new Float32Array(NFc), CSZ = new Float32Array(NFc);
  let maxV = 0; const vPeak = new Float32Array(NFc);
  for (let k = 0; k <= steps; k++) { const t = t0 + k * DT, rec = k % REC === 0 ? k / REC : -1;
    for (const a of ag) if (!a.on && t >= a.tr - 1e-9) { chaseFull(a.f, t, cs); if (t < a.tr + 0.6 && blocked(cs.x, cs.z, BODY, true)) continue;   // сначала сбежит со скамейки
      a.on = true; a.rel = t; a.x = cs.x; a.z = cs.z; a.vx = cs.vx; a.vz = cs.vz; a.yaw = cs.yaw; a.ph = cs.ph; a.sp = cs.sp;
      a.th = Math.atan2(a.z, a.x); a.tht = a.th + wrap(Math.atan2(a.tz, a.tx) - a.th); }
    if (rec >= 0) { sparkState(t, spk, false);
      for (const a of ag) { if (!a.on) chaseLite(a.f, t, a.rec || (a.rec = {})); const s = a.on ? a : a.rec, o = a.i * N + rec; X[o] = s.x; Z[o] = s.z; YW[o] = s.yaw; PH[o] = s.ph; SPD[o] = s.sp; } }
    if (k === steps) break;
    for (const a of ag) { if (!a.on) continue;   // к месту вокруг павильона: разгон, торможение
      const r = Math.hypot(a.x, a.z), rt = Math.hypot(a.tx, a.tz), dth = a.tht - a.th, dl = dth * 0.5 * (r + rt), dr = rt - r;
      let dx, dz, L = Math.hypot(dl, dr);
      if (L < 1.2 || Math.abs(dth) < 0.1) { dx = a.tx - a.x; dz = a.tz - a.z; L = Math.hypot(dx, dz); }
      else { const ex = a.x / r, ez = a.z / r; dx = -ez * dl + ex * dr * 1.6; dz = ex * dl + ez * dr * 1.6; }
      const dn = Math.hypot(dx, dz) || 1, vd = L < 0.03 ? 0 : Math.min(V_FAST, Math.sqrt(2 * A_BRAKE * Math.max(0, L - 0.02)));
      let gx = dx / dn, gz = dz / dn; if (vd > 0.3) { repel(a.x, a.z); gx += REP.x; gz += REP.z; const gn = Math.hypot(gx, gz) || 1; gx /= gn; gz /= gn; }
      let ax = (gx * vd - a.vx) / DT, az = (gz * vd - a.vz) / DT; const am = Math.hypot(ax, az); if (am > A_MAX) { ax *= A_MAX / am; az *= A_MAX / am; }
      a.vx += ax * DT; a.vz += az * DT; a.vp = Math.hypot(a.vx, a.vz); a.px = a.x; a.pz = a.z; a.x += a.vx * DT; a.z += a.vz * DT;
    }
    GH.fill(-1);   // расталкивание (сетка 0,3) и препятствия
    for (const a of ag) { if (!a.on) continue; const gi = clamp(Math.floor((a.x - G0) / CELL), 0, GW - 1), gj = clamp(Math.floor((a.z - G0) / CELL), 0, GW - 1); a.cell = gj * GW + gi; GN[a.i] = GH[a.cell]; GH[a.cell] = a.i; }
    const tn = t + DT;
    for (let it = 0; it < 2; it++) {   // бегущие расходятся мягко (их погоня была плотной), стоящих почти не сдвинуть: опоздавшие встают с краю
      CMX.fill(0); CMZ.fill(0); CSX.fill(0); CSZ.fill(0);
      for (const a of ag) { if (!a.on) continue; const gi = a.cell % GW, gj = (a.cell / GW) | 0, ka = sat((tn - a.rel) / 0.5), wa = a.settled ? 0.15 : 1;
        for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const gx = gi + di, gz = gj + dj; if (gx < 0 || gz < 0 || gx >= GW || gz >= GW) continue;
          for (let q = GH[gz * GW + gx]; q >= 0; q = GN[q]) { if (q <= a.i) continue; const b = ag[q], ddx = b.x - a.x, ddz = b.z - a.z, d2 = ddx * ddx + ddz * ddz;
            if (d2 >= D_SEP * D_SEP) continue; const kk = Math.min(ka, sat((tn - b.rel) / 0.5)); if (kk <= 0) continue;
            const d = Math.sqrt(d2), nx = d > 1e-4 ? ddx / d : Math.cos(a.i), nz = d > 1e-4 ? ddz / d : Math.sin(a.i), wb = b.settled ? 0.15 : 1, c = (D_SEP - d) * kk / (wa + wb);
            if (a.settled || b.settled) { CSX[a.i] -= nx * c * wa; CSZ[a.i] -= nz * c * wa; CSX[q] += nx * c * wb; CSZ[q] += nz * c * wb; }
            else { CMX[a.i] -= nx * c * wa; CMZ[a.i] -= nz * c * wa; CMX[q] += nx * c * wb; CMZ[q] += nz * c * wb; } } } }
      for (const a of ag) { if (!a.on) continue; const j = a.i;
        const m1 = Math.hypot(CMX[j], CMZ[j]), k1 = m1 > 0.008 ? 0.008 / m1 : 1, m2 = Math.hypot(CSX[j], CSZ[j]), k2 = m2 > 0.06 ? 0.06 / m2 : 1;
        a.x += CMX[j] * k1 + CSX[j] * k2; a.z += CMZ[j] * k1 + CSZ[j] * k2; projectSoft(a, 0.05); }
    }
    for (const a of ag) { if (!a.on) continue;
      const mx = a.x - a.px, mz = a.z - a.pz, md = Math.hypot(mx, mz), vk = md / DT > a.vp + 0.4 ? (a.vp + 0.4) / (md / DT) : 1, v = md / DT * vk;   // толчки не разгоняют
      a.vx = mx / DT * vk; a.vz = mz / DT * vk; a.sp += (v - a.sp) * 0.2; if (tn - a.rel > 0.1) { maxV = Math.max(maxV, v); vPeak[a.i] = Math.max(vPeak[a.i], v); }
      a.th += wrap(Math.atan2(a.z, a.x) - a.th);   // развёрнутый угол вокруг павильона
      a.ph += 2 * Math.PI * md / (1.05 * a.sc) + DT * 3.2 * (1 - sat((a.sp - 0.15) / 0.6));   // шаги по пройденному пути; стоя переминаются
      const L = Math.hypot(a.tx - a.x, a.tz - a.z);
      if (!a.settled && L < 0.15 && a.sp < 0.4) { a.settled = true; a.tSet = Math.min(a.tSet, tn); } else if (a.settled && L > 0.35) a.settled = false;
      a.stuck = !a.settled && a.sp < 0.25 ? a.stuck + DT : 0;
      if (a.stuck > 0.5) { a.tx = a.x; a.tz = a.z; a.tht = a.th; a.settled = true; a.tSet = Math.min(a.tSet, tn); a.stuck = 0; }   // упёрся в толпу — встаёт, где стоит
      const yt = a.sp > 0.5 ? Math.atan2(a.vx, a.vz) : Math.atan2(FX - a.x, FZ - a.z), turn = (a.sp > 0.5 ? 9 : 3.5) * DT;
      a.yaw += clamp(wrap(yt - a.yaw), -turn, turn);
    }
  }
  const TSET = new Float32Array(NFc); ag.forEach(a => { TSET[a.i] = a.tSet; });
  const at = (i, t, o) => { const fr = clamp((t - t0) * RATE, 0, N - 1.0001), j = Math.floor(fr), w = fr - j, q = i * N + j;
    o.x = X[q] + (X[q + 1] - X[q]) * w; o.z = Z[q] + (Z[q + 1] - Z[q]) * w; o.yaw = YW[q] + wrap(YW[q + 1] - YW[q]) * w;
    o.ph = PH[q] + (PH[q + 1] - PH[q]) * w; o.sp = SPD[q] + (SPD[q + 1] - SPD[q]) * w; return o; };
  // сводка для проверки: места, кто когда встал, минимальное расстояние, препятствия
  const stats = { cand: cand.length, slots: slots.length, slotMaxR: +Math.max(...slots.map(s => s.r)).toFixed(2), slotMaxDeg: Math.round(Math.max(...slots.map(s => Math.abs(wrap(s.th - ENT)))) * 180 / Math.PI),
    released: ag.filter(a => a.on).length, lastRelease: +Math.max(...ag.map(a => a.tr)).toFixed(2), maxV: +maxV.toFixed(1),
    vPeak99: +Array.from(vPeak).sort((p, q) => p - q)[Math.floor(NFc * 0.99)].toFixed(1), fast20: Array.from(vPeak).filter(v => v > 20).length, settledBy: {} };
  for (const T of [49, 50, 51, 52, 52.5, 53, 54]) stats.settledBy[T] = ag.filter(a => a.tSet <= T).length;
  for (const T of [51, 52.5, 53.5]) { const j = Math.round((T - t0) * RATE); let mn = 9, inObs = 0;
    for (let i = 0; i < NFc; i++) { const xi = X[i * N + j], zi = Z[i * N + j]; if (blocked(xi, zi, 0)) inObs++; for (let q = i + 1; q < NFc; q++) mn = Math.min(mn, Math.hypot(X[q * N + j] - xi, Z[q * N + j] - zi)); }
    stats['minD' + T] = +mn.toFixed(3); stats['inObs' + T] = inObs; }
  log('crowd', JSON.stringify(stats));
  return { t0, t1, at, tSet: TSET, stats, rel: Float32Array.from(ag.map(a => a.rel)), tr: Float32Array.from(ag.map(a => a.tr)) };
})();
people.frustumCulled = false; people.userData.vz = 'Люди'; scene.add(people);
// клиенты в дверях: появляются только после того, как искра вкатилась внутрь (силуэты на фоне света рынка)
const doorPeople = [];
{ const mat = personMat;
  [[-0.62, 0.16, 0.2], [-0.25, 0.32, -0.1], [0.12, 0.2, 0.25], [0.5, 0.34, -0.2], [0.78, 0.1, 0.1], [-0.05, 0.55, 3.0]].forEach(([x, z, yaw], i) => {
    const m = new THREE.Mesh(personGeoStatic, mat); m.position.set(x, 0.0, PD / 2 - 0.935 + z); m.rotation.y = yaw; m.scale.setScalar(1.55); m.visible = false; m.userData.vzPart = 'клиенты в дверях'; portal.add(m); doorPeople.push({ m, x, t0: T_IGNITE + 0.1 + i * 0.11 }); }); }
people.setColorAt(0, _c.setRGB(1, 1, 1));
const _v = new V3(), _v2 = new V3(), ZERO = new THREE.Matrix4().makeScale(0, 0, 0);
function walkerAt(wk, su, out) {   // точка прохожего при пройденном пути su (без обходов)
  const L = wk.wp.poly.L; let s, g = 1;
  if (wk.wp.bounce) { const P = 2 * L, m = ((su % P) + P) % P; s = m > L ? P - m : m; g = clamp(Math.sin(Math.PI * m / L) * L / (Math.PI * 0.55), -1, 1); }
  else s = ((su % L) + L) % L;
  wk.wp.poly.at(s, out); wk.wp.poly.dir(s, _v2);
  const lat = Math.sign(wk.v) * g * wk.lane;   // правая сторона по ходу; на развороте — плавно на другую
  out.x += -_v2.z * lat; out.z += _v2.x * lat; return out;
}
const _wa = new V3(), _wb = new V3(), _cs = { x: 0, z: 0, yaw: 0, ph: 0, sp: 0 };
function setPeople(t, w) {
  let k = 0;
  const fadeEnd = 1 - sstep(53.4, 54.4, t), cr = S.crowd;
  const hide = () => {};   // невидимых не рисуем: видимые лежат подряд, в конце people.count = их число (нулевые фигурки тоже не давали пикселей, но видеокарта считала их вершины)
  for (const wk of walkers) {
    const su = wk.s0 + wk.v * w;
    walkerAt(wk, su, _p);
    walkerAt(wk, su + 0.06 * Math.sign(wk.v), _wa); walkerAt(wk, su - 0.06 * Math.sign(wk.v), _wb); _v.subVectors(_wa, _wb); _v.y = 0; _v.normalize();   // смотрит туда, куда идёт
    if (SPK.vis > 0.3) { const ex = _p.x - SPK.pos.x, ez = _p.z - SPK.pos.z, ed = Math.hypot(ex, ez) + 1e-4; if (ed < 1.35) { _p.x = SPK.pos.x + ex / ed * 1.35; _p.z = SPK.pos.z + ez / ed * 1.35; } }   // прохожие обходят искру, а не проходят сквозь неё
    if (w > W_IMPACT) { const dx = _p.x - I0.x, dz = _p.z - I0.z, d = Math.hypot(dx, dz) + 1e-4;   // ударная волна отбрасывает прохожих у места удара
      const kk = 1.3 * Math.exp(-d / 3.5) * sat((w - W_IMPACT) / 0.04) * Math.exp(-Math.max(0, w - W_IMPACT - 0.2) * 1.5); _p.x += dx / d * kk; _p.z += dz / d * kk; }
    keepOffPav(_p, wk.s0); _p.y = groundY(_p.x, _p.z);
    const a = fadeEnd * cr; if (a <= 0.001) { hide(); continue; }
    if (SPK.vis > 0.3) { const tx = SPK.pos.x - _p.x, tz = SPK.pos.z - _p.z, td = Math.hypot(tx, tz) + 1e-4, kk = 0.55 * sat((5.0 - td) / 2.5); if (kk > 0) { _v.x = lerp(_v.x, tx / td, kk); _v.z = lerp(_v.z, tz / td, kk); _v.normalize(); } }   /* прохожие оборачиваются на искру */
    const scB = 0.86 + 0.2 * hash1(wk.s0 * 5.3), ph = 2 * Math.PI * (Math.abs(wk.v) * w + wk.s0) / (0.62 * scB);
    people.setMatrixAt(k, person(_v, scB * Math.sqrt(a), ph, 0, 1)); walkAttr.setXYZW(k, ph, 1, 0, 1);
    { const c3 = PEOPLE_PAL[Math.floor(hash1(wk.s0 * 3.7) * PEOPLE_PAL.length)]; _c.setRGB(c3[0], c3[1], c3[2]); }
    people.setColorAt(k, _c); pplKind[k++] = 0;
  }
  for (let fi = 0; fi < followers.length; fi++) { const f = followers[fi];
    const a = sstep(f.J, f.J + 0.8, t) * cr * (t > 10.4 ? 1 : 0);
    if (a <= 0.001) { hide(); continue; }
    const scB = 0.86 + 0.2 * hash1(f.wob * 2.9);
    let spd, ph, sf = 0, tSet = 1e9;
    if (t < CROWD.t0) {   // бегут за искрой
      const s = chasePos(f, t, _p, SPK); SP.poly.dir(s, _v);
      const tt = t - f.d; spd = Math.max(0, (sparkS(tt + 0.05) - sparkS(tt - 0.05)) * 10); ph = 2 * Math.PI * s / (1.05 * scB) + f.wob;
    } else {              // идут к своему месту у двери и стоят (трек симуляции толпы)
      CROWD.at(fi, t, _cs); _p.set(_cs.x, 0, _cs.z); _v.set(Math.sin(_cs.yaw), 0, Math.cos(_cs.yaw)); spd = _cs.sp; ph = _cs.ph;
      sf = 1 - sat((spd - 0.15) / 0.6); tSet = CROWD.tSet[fi];
    }
    _p.y = groundY(_p.x, _p.z);
    const run = Math.min(1, spd / 4), c0 = Math.max(T_IGNITE + 0.1 + hash1(f.wob) * 0.35, tSet + 0.2 + hash1(f.wob * 1.7) * 0.4);
    const cheer = tSet < 1e8 && hash1(f.wob * 3.3) < 0.72 ? sstep(c0, c0 + 0.45, t) * sf : 0;   // после вспышки ликуют (кто прибежал позже — встав на место)
    const amp = Math.max(sat(spd / 0.6), 0.14 * sf * (1 - cheer));   // стоя переминаются (фаза растёт в симуляции)
    _p.y += 0.03 * cheer * Math.abs(Math.sin(t * 6.5 + f.wob * 4));   // подпрыгивают
    if (a * fadeEnd <= 1e-7) continue;   // исчезли (масштаб 0): не рисуем
    people.setMatrixAt(k, person(_v, scB * Math.sqrt(a * fadeEnd), ph, run, amp)); walkAttr.setXYZW(k, ph, amp, run, 1 - cheer);
    { const c3 = PEOPLE_PAL[Math.floor(hash1(f.wob * 7.1) * PEOPLE_PAL.length)]; _c.setRGB(c3[0], c3[1], c3[2]); }
    people.setColorAt(k, _c); pplKind[k++] = 1;
  }
  for (const st of streams) {
    const a = sstep(T_IGNITE + 0.2, T_IGNITE + 1.2, t) * fadeEnd * cr;
    if (a <= 0.001) { hide(); continue; }
    const [sx, sz] = ARMS[st.arm]; const L = 29.5, dist = st.s0 + st.v * Math.max(0, t - T_IGNITE);
    const u = 39.5 - ((dist % L) + L) % L;   // от края к центру
    const fade = sstep(12.2, 14.6, u) * sstep(39.5, 36.5, u);
    _p.set(sx * R2 * u, 0, sz * R2 * u); _p.x += -sz * R2 * st.lat; _p.z += sx * R2 * st.lat; _p.y = groundY(_p.x, _p.z);
    _v.set(-sx * R2, 0, -sz * R2);
    const scB = 0.86 + 0.2 * hash1(st.lat * 9.1), ph = 2 * Math.PI * dist / (0.85 * scB);
    if (a * fade <= 1e-7) continue;   // за пределами своего участка проспекта (масштаб 0): не рисуем
    people.setMatrixAt(k, person(_v, scB * Math.sqrt(a * fade), ph, 0.45, 1)); walkAttr.setXYZW(k, ph, 1, 0.45, 1);
    { const c3 = PEOPLE_PAL[Math.floor(hash1(st.lat * 3.3 + st.s0) * PEOPLE_PAL.length)]; people.setColorAt(k, _c.setRGB(c3[0], c3[1], c3[2])); } pplKind[k++] = 2;
  }
  people.count = k;   // рисуются только видимые
  people.instanceMatrix.needsUpdate = true; walkAttr.needsUpdate = true; if (people.instanceColor) people.instanceColor.needsUpdate = true;
}

// ---------------------------------------------------------------- искра спроса
const sparkG = new THREE.Group(); sparkG.userData.vz = 'Искра спроса'; scene.add(sparkG);
const coreMat = new THREE.ShaderMaterial({
  uniforms: { uT: { value: 0 }, uGain: { value: 1 } },
  vertexShader: `varying vec3 vN; varying vec3 vP; varying vec3 vV; void main(){ vN = normalize(normalMatrix*normal); vP = position; vec4 mv = modelViewMatrix*vec4(position,1.); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
  fragmentShader: `uniform float uT, uGain; varying vec3 vN; varying vec3 vP; varying vec3 vV;
    float h3(vec3 p){ p = fract(p*.3183099 + .1); p *= 17.; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
    float n3(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3.-2.*f); return mix(mix(mix(h3(i), h3(i+vec3(1,0,0)), f.x), mix(h3(i+vec3(0,1,0)), h3(i+vec3(1,1,0)), f.x), f.y), mix(mix(h3(i+vec3(0,0,1)), h3(i+vec3(1,0,1)), f.x), mix(h3(i+vec3(0,1,1)), h3(i+vec3(1,1,1)), f.x), f.y), f.z); }
    void main(){ vec3 p = normalize(vP)*2.2; vec3 q = p + vec3(n3(p*1.3 + uT*.8), n3(p*1.3 + 7.1 - uT*.6), n3(p*1.3 + 3.7 + uT*.3))*1.7;
      float n = n3(q*1.9 + uT*1.0)*.55 + n3(q*4.3 - uT*1.6)*.3 + n3(q*9.1 + uT*2.4)*.15;
      float vein = pow(1. - abs(n3(q*3.1 - uT*.9)*2. - 1.), 12.);   // раскалённые жилы плазмы
      float fr = pow(1. - max(dot(normalize(vN), normalize(vV)), 0.), 2.5);
      vec3 deep = vec3(.42, .07, .005), mid = vec3(1., .36, .04), hot = vec3(1., .8, .45);
      vec3 c = mix(deep, mid, smoothstep(.28, .6, n)); c = mix(c, hot, smoothstep(.62, .85, n));
      float core = 1. - fr;
      c *= (0.6 + 2.0*n) * (.7 + .55*core); c += vec3(1., .5, .15) * vein * .35;
      c += vec3(1., .55, .15)*fr*1.6;
      gl_FragColor = vec4(c*uGain, 1.); }`,
});
const sparkCore = new THREE.Mesh(new THREE.SphereGeometry(SPARK_R * 0.96, 64, 40), coreMat); sparkCore.userData.vzPart = 'ядро';
const sparkShell = new THREE.Mesh(new THREE.SphereGeometry(SPARK_R, 64, 40), new THREE.MeshPhysicalMaterial({ color: 0xff9a40, roughness: 0.06, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.06, transparent: true, opacity: 0.07, depthWrite: false, envMapIntensity: 1.4 }));
sparkShell.userData.vzPart = 'стеклянная оболочка';
function radialTex(stops) { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); stops.forEach(([o, col]) => g.addColorStop(o, col)); x.fillStyle = g; x.fillRect(0, 0, 128, 128); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }
const glowTex = radialTex([[0, 'rgba(255,255,255,1)'], [0.12, 'rgba(255,220,160,0.7)'], [0.3, 'rgba(255,170,80,0.17)'], [0.62, 'rgba(255,135,55,0.04)'], [1, 'rgba(255,120,40,0)']]);   /* без тёмно-красного кольца вокруг шара */
{ const c = glowTex.image, x = c.getContext('2d'); x.globalCompositeOperation = 'destination-in'; const g = x.createLinearGradient(0, 0, 0, c.height); g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.5, 'rgba(0,0,0,1)'); g.addColorStop(0.78, 'rgba(0,0,0,0.25)'); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(0, 0, c.width, c.height); glowTex.needsUpdate = true; }   // низ ореола гаснет: нет прямого среза об асфальт
const sparkGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: new THREE.Color(1.3, 0.8, 0.36), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false }));
sparkGlow.scale.setScalar(6);
const poolTex = radialTex([[0, 'rgba(255,255,255,1)'], [0.22, 'rgba(255,205,150,0.42)'], [0.55, 'rgba(255,150,70,0.1)'], [1, 'rgba(255,110,40,0)']]);   /* свет на земле без ровной кромки круга */
const poolMat = new THREE.MeshBasicMaterial({ map: poolTex, color: new THREE.Color(1.15, 0.72, 0.36), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
const sparkPool = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), poolMat); sparkPool.rotation.x = -Math.PI / 2; sparkPool.renderOrder = 3;
const flameMat = new THREE.ShaderMaterial({ uniforms: { uT: { value: 0 }, uI: { value: 1 }, uUp: { value: new THREE.Vector2(0, 1) }, uSide: { value: 1 } }, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  vertexShader: `varying vec2 vP; void main(){ vP = position.xy; vec4 mv = modelViewMatrix*vec4(0., 0., 0., 1.); mv.xy += position.xy * vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz)); gl_Position = projectionMatrix*mv; }`,
  fragmentShader: `uniform float uT, uI, uSide; uniform vec2 uUp; varying vec2 vP;
    float h(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)))*43758.5453); }
    float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h(i), h(i+vec2(1,0)), f.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), f.x), f.y); }
    void main(){ float r = length(vP); vec2 d = vP / max(r, 1e-4); float up = dot(d, uUp);   // огонь по краю шара, языки тянутся вверх
      float a = atan(vP.y, vP.x);
      float fl = n(vec2(a * 3.2, r * 4.5 - uT * 5.5)) * .65 + n(vec2(a * 7.1 + 3., r * 9. - uT * 8.)) * .35;
      float reach = 1.08 + (.28 + .3 * max(up, 0.)) * fl;
      float m = smoothstep(.93, 1.02, r) * (1. - smoothstep(reach - .18, reach, r));
      m *= mix(1., smoothstep(-.85, -.2, up), uSide);   /* снизу шара огня нет: языки идут вверх и не врезаются в асфальт прямой линией */
      vec3 col = mix(vec3(1., .3, .03), vec3(1., .72, .25), smoothstep(reach, 1., r));
      gl_FragColor = vec4(col * m * (1.1 + .6 * max(up, 0.)) * uI, 1.); }` });
const sparkFlame = new THREE.Mesh(new THREE.PlaneGeometry(3.6, 3.6), flameMat); sparkFlame.scale.setScalar(SPARK_R * 1.02); sparkFlame.renderOrder = 4; sparkFlame.userData.vzPart = 'языки пламени';
sparkG.add(sparkCore, sparkShell, sparkGlow); scene.add(sparkPool); scene.add(sparkFlame);
// хвост падения и след
const TRAIL_N = 40;
const trailGeo = new THREE.BufferGeometry(); trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 2 * 3), 3)); trailGeo.setAttribute('aA', new THREE.BufferAttribute(new Float32Array(TRAIL_N * 2), 1));
{ const v = new Float32Array(TRAIL_N * 2); for (let i = 0; i < TRAIL_N; i++) { v[i * 2] = 1; v[i * 2 + 1] = -1; } trailGeo.setAttribute('aV', new THREE.BufferAttribute(v, 1)); }
{ const idx = []; for (let i = 0; i < TRAIL_N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } trailGeo.setIndex(idx); }
const trail = new THREE.Mesh(trailGeo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
  uniforms: { uGain: { value: 1 } },
  vertexShader: `attribute float aA, aV; varying float vA, vV; void main(){ vA = aA; vV = aV; gl_Position = projectionMatrix*viewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform float uGain; varying float vA, vV; void main(){ float e = pow(max(0., 1. - abs(vV)), 1.6);   // мягкие края, без жёсткого клина
    gl_FragColor = vec4(vec3(1., .55, .18)*vA*e*2.6*uGain, 1.); }` }));
trail.frustumCulled = false; trail.userData.vz = 'След искры'; scene.add(trail);
const TS1 = SparkTmp(), TS2 = SparkTmp(), _side = new V3();
function setTrail(t, camPos) {
  const pos = trailGeo.attributes.position.array, aa = trailGeo.attributes.aA.array;
  for (let i = 0; i < TRAIL_N; i++) {
    const u = i / (TRAIL_N - 1); const tt = t - u * (t < T_IMPACT ? 0.22 : 0.45);
    sparkState(tt, TS1);
    const p = TS1.pos; const view = _v.subVectors(camPos, p).normalize();
    const nxt = sparkState(tt - 0.01, TS2).pos; const tan = _v2.subVectors(p, nxt).normalize();
    _side.crossVectors(tan, view).normalize().multiplyScalar(SPARK_R * 0.62 * (1 - u * 0.85) * TS1.vis);
    pos.set([p.x + _side.x, p.y + _side.y, p.z + _side.z, p.x - _side.x, p.y - _side.y, p.z - _side.z], i * 6);
    const along = Math.abs(tan.dot(view));   // камера смотрит вдоль движения — ленту не видно ребром, гасим
    const a = (1 - u) * (1 - u) * TS1.vis * (t < T_IMPACT ? 1 : sat((TS1.speed - 3) / 9)) * (t > T_IMPACT && t < T_SLOW_END ? 0 : 1) * (1 - sstep(0.5, 0.9, along));
    aa[i * 2] = a; aa[i * 2 + 1] = a;
  }
  trailGeo.attributes.position.needsUpdate = true; trailGeo.attributes.aA.needsUpdate = true;
}
// светящаяся линия пути на асфальте
const PATH_W = 0.42;
const pathLineGeo = (() => {
  const n = Math.ceil(SP.poly.L / 0.2); const pos = new Float32Array((n + 1) * 2 * 3), aS = new Float32Array((n + 1) * 2), aU = new Float32Array((n + 1) * 2); const idx = [];
  for (let i = 0; i <= n; i++) { const s = i / n * SP.poly.L; const p = SP.poly.at(s), d = SP.poly.dir(s); const sx = -d.z * PATH_W, sz = d.x * PATH_W;
    pos.set([p.x + sx, 0.035, p.z + sz, p.x - sx, 0.035, p.z - sz], i * 6); aS[i * 2] = s; aS[i * 2 + 1] = s; aU[i * 2] = 1; aU[i * 2 + 1] = -1;
    if (i < n) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aS', new THREE.BufferAttribute(aS, 1)); g.setAttribute('aU', new THREE.BufferAttribute(aU, 1)); g.setIndex(idx); return g;
})();
const pathLine = new THREE.Mesh(pathLineGeo, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  uniforms: { uS: { value: -10 }, uFade: { value: 1 } },
  vertexShader: `attribute float aS; attribute float aU; varying float vS; varying float vU; void main(){ vS = aS; vU = aU; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform float uS, uFade; varying float vS; varying float vU; void main(){ float d = uS - vS; if (d < 0.) discard;
    float a = (exp(-d/3.5)*2.4 + .26)*uFade*(1. - smoothstep(.35, 1., abs(vU))); gl_FragColor = vec4(vec3(1., .82, .55)*a, 1.); }` }));
pathLine.frustumCulled = false; pathLine.renderOrder = 2; pathLine.userData.vz = 'Светящийся путь'; scene.add(pathLine);
// кольцо удара
const shockTex = radialTex([[0, 'rgba(255,255,255,0)'], [0.55, 'rgba(255,255,255,0)'], [0.82, 'rgba(255,255,255,0.9)'], [0.9, 'rgba(255,255,255,0.35)'], [1, 'rgba(255,255,255,0)']]);   // мягкая волна пыли и света, а не неоновое кольцо
const shock = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 0.8, 0.3), map: shockTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
shock.rotation.x = -Math.PI / 2; shock.position.set(I0.x, 0.34, I0.z); shock.renderOrder = 3; scene.add(shock);
// след удара: выжженная плитка с трещинами; трещины тлеют и остывают; пыль кольцом
const scorchTex = (() => { const S2 = 256, c = document.createElement('canvas'); c.width = c.height = S2; const x = c.getContext('2d'); const r = rng(77);
  const g = x.createRadialGradient(S2 / 2, S2 / 2, 0, S2 / 2, S2 / 2, S2 / 2); g.addColorStop(0, 'rgba(14,9,6,0.9)'); g.addColorStop(0.38, 'rgba(22,14,9,0.78)'); g.addColorStop(0.6, 'rgba(30,20,12,0.45)'); g.addColorStop(0.8, 'rgba(30,20,12,0.18)'); g.addColorStop(1, 'rgba(30,20,12,0)'); x.fillStyle = g; x.fillRect(0, 0, S2, S2);
  const cr = document.createElement('canvas'); cr.width = cr.height = S2; const y = cr.getContext('2d'); y.lineCap = 'round';
  for (let i = 0; i < 13; i++) { let a = i / 13 * Math.PI * 2 + r() * 0.4, px = S2 / 2 + Math.cos(a) * 18, py = S2 / 2 + Math.sin(a) * 18, len = 50 + r() * 70, w = 5.2;
    y.beginPath(); y.moveTo(px, py); for (let d = 0; d < len; d += 9) { a += (r() - 0.5) * 0.7; px += Math.cos(a) * 9; py += Math.sin(a) * 9; y.lineTo(px, py); y.lineWidth = w; w = Math.max(1.4, w * 0.9); }
    y.strokeStyle = 'rgba(255,255,255,1)'; y.stroke(); }
  x.globalAlpha = 0.85; x.drawImage(cr, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-atop'; x.fillStyle = 'rgba(8,5,3,1)'; x.fillRect(0, 0, S2, S2);
  const t1 = new THREE.CanvasTexture(c), t2 = new THREE.CanvasTexture(cr); t1.colorSpace = t2.colorSpace = THREE.SRGBColorSpace; return [t1, t2]; })();
const scorch = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), new THREE.MeshStandardMaterial({ map: scorchTex[0], transparent: true, depthWrite: false, roughness: 0.95, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2 }));   /* освещаемая обгоревшая плитка: у пересвеченной искрой площади тёмное читается только так */
scorch.rotation.x = -Math.PI / 2; scorch.position.set(I0.x, 0.335, I0.z); scorch.renderOrder = 2; scorch.visible = false; scene.add(scorch);
const cracksGlow = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4), new THREE.MeshBasicMaterial({ map: scorchTex[1], color: new THREE.Color(1.25, 0.36, 0.06), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -3, fog: false }));
cracksGlow.rotation.x = -Math.PI / 2; cracksGlow.position.set(I0.x, 0.337, I0.z); cracksGlow.renderOrder = 3; cracksGlow.visible = false; scene.add(cracksGlow);
const dustTexI = radialTex([[0, 'rgba(255,255,255,0.55)'], [0.45, 'rgba(255,255,255,0.28)'], [1, 'rgba(255,255,255,0)']]);
const impactDust = []; for (let i = 0; i < 12; i++) { const m = new THREE.Sprite(new THREE.SpriteMaterial({ map: dustTexI, color: new THREE.Color(0.62, 0.46, 0.34), transparent: true, depthWrite: false, fog: false })); m.visible = false; scene.add(m); impactDust.push({ m, a: i / 12 * Math.PI * 2 + hash1(i * 3.7) * 0.4, sp: 0.8 + hash1(i * 1.9) * 0.5 }); }

// ---------------------------------------------------------------- искры (частицы)
const bursts = [];
function addBurst(wT, pos, n, sp, up, life, seed, col = [4, 2.2, 0.8], kick = null, opt = {}) { bursts.push({ wT, pos: pos.clone(), n, sp, up, life, seed, col, kick, grav: opt.grav ?? 1, drag: opt.drag ?? 1.8, sz: opt.sz ?? 1, maxLife: life[1] }); }
addBurst(W_IMPACT, new V3(I0.x, 0.25, I0.z), 300, [12, 70], 0.55, [0.5, 1.3], 11, [2.6, 0.95, 0.18]);
{ // рывок искры на 12,0 с: из-под неё назад и вверх летят искры, как пыль из-под колёс
  const st = sparkState(12.02, SparkTmp()); const back = st.dir.clone().multiplyScalar(-1);
  addBurst(warpLookup(12.02), st.pos.clone().addScaledVector(back, 0.55).setY(0.12), 140, [8, 34], 0.6, [0.35, 0.8], 41, [2.6, 1.25, 0.3], back.multiplyScalar(1.0).add(new V3(0, 0.45, 0))); }
{ // неисправная буква вывески: на щелчках реле с неё сыплются искры (0,32 и 1,62 с)
  for (const [tt, sd] of [[0.32, 61], [1.62, 62]]) addBurst(tt, SIGN_POS.clone().addScaledVector(PSIDE, 1.3).addScaledVector(E, 0.25).add(new V3(0, -0.35, 0)), 34, [2, 11], 0.35, [0.45, 1.0], sd, [3.0, 1.2, 0.3], null, { grav: 0.12, drag: 3.0, sz: 0.5 });
}
{ // угольки: искра на ходу роняет крошечные искры — они взлетают и гаснут позади неё
  const tmp = SparkTmp();
  for (let t = 9.95; t < 47.8; t += 0.07) {
    const st = sparkState(t, tmp); if (st.speed < 0.6) continue;
    const back = st.dir.clone().multiplyScalar(-1);
    addBurst(warpLookup(t), st.pos.clone().addScaledVector(back, 0.45).add(new V3(0, 0.25, 0)), 4, [1.5, 6], 0.9, [0.3, 0.75], 500 + Math.round(t * 100), [2.4, 0.95, 0.22], back.multiplyScalar(0.5).add(new V3(0, 0.6, 0)), { grav: -0.012, drag: 2.6, sz: 0.55 });
  }
}
const NB_MAX = 900;
const sparks = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 9), new THREE.MeshBasicMaterial({ color: 0xffffff }), NB_MAX);
sparks.frustumCulled = false; sparks.userData.vz = 'Искры'; scene.add(sparks);
sparks.setColorAt(0, _c.setRGB(1, 1, 1));
const BURST_PRE = [];
function prepBursts() { BURST_PRE.length = 0; for (const b of bursts) { const r = rng(b.seed * 977 + 13); const arr = []; for (let i = 0; i < b.n; i++) { const th = r() * Math.PI * 2, ph = Math.acos(lerp(1, -0.15, Math.pow(r(), b.up))); const v = lerp(b.sp[0], b.sp[1], Math.pow(r(), 1.6)); const vv = new V3(Math.sin(ph) * Math.cos(th) * v, Math.cos(ph) * v, Math.sin(ph) * Math.sin(th) * v); if (b.kick) vv.addScaledVector(b.kick, v); arr.push({ v: vv, life: lerp(b.life[0], b.life[1], r()), s: (0.03 + r() * 0.04) * b.sz }); } BURST_PRE.push(arr); } }
function setSparks(w) {   // занимают ячейки только живые частицы
  let k = 0; const g = 980;
  const slowK = 1 - 0.5 * s5(T_IMPACT - 0.05, T_IMPACT + 0.1, CUR_T) * (1 - s5(T_SLOW_END - 0.1, T_SLOW_END + 0.3, CUR_T));   /* в замедлении искорки — мелкие точки, а не «конфетти» */
  for (let bi = 0; bi < bursts.length && k < NB_MAX; bi++) {
    const b = bursts[bi]; const dt = w - b.wT;
    if (dt < 0 || dt > b.maxLife) continue;
    const gr = b.grav * g * 0.35, dr = b.drag;
    for (const p of BURST_PRE[bi]) {
      if (k >= NB_MAX) break;
      if (dt > p.life) continue;
      const drag = Math.exp(-dt * dr), tt = (1 - drag) / dr;
      _p.set(b.pos.x + p.v.x * tt, b.pos.y + p.v.y * tt - 0.5 * gr * dt * dt, b.pos.z + p.v.z * tt);
      if (_p.y < 0.05) continue;   // упала на землю — погасла
      _v.set(p.v.x * drag, p.v.y * drag - gr * dt, p.v.z * drag);
      const spd = _v.length(); _q.setFromUnitVectors(_v2.set(1, 0, 0), _v.normalize());
      const fade = 1 - sstep(p.life * 0.5, p.life, dt);
      const ps = p.s * slowK * Math.sqrt(fade); _s.set(ps + Math.min(spd * 0.0016, 0.35) * slowK * Math.sqrt(fade), ps, ps); sparks.setMatrixAt(k, _m.compose(_p, _q, _s));   /* остывая, искорка сжимается, а не чернеет точкой */
      sparks.setColorAt(k, _c.setRGB(b.col[0], b.col[1], b.col[2]).multiplyScalar(fade * (0.75 + 1.3 * Math.exp(-dt * 4))));
      k++;
    }
  }
  const last = setSparks.last ?? NB_MAX; for (let j = k; j < last; j++) sparks.setMatrixAt(j, ZERO); setSparks.last = k;
  sparks.instanceMatrix.needsUpdate = true; if (sparks.instanceColor) sparks.instanceColor.needsUpdate = true;
}

// ---------------------------------------------------------------- пыль в воздухе студии (вокруг камеры, ярче у искры)
const DUST_N = 900, DUST_B = 26;
const dustGeo = new THREE.BufferGeometry();
{ const a = new Float32Array(DUST_N * 3), sd = new Float32Array(DUST_N), r = rng(4242); for (let i = 0; i < DUST_N; i++) { a.set([r() * DUST_B, r() * DUST_B, r() * DUST_B], i * 3); sd[i] = r(); }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(a, 3)); dustGeo.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1)); }
const dustMat = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  uniforms: { uCam: { value: new V3() }, uT: { value: 0 }, uGain: { value: 1 }, uScale: { value: RH }, uSpark: { value: new V3() }, uSparkDir: { value: new V3(1, 0, 0) }, uSpd: { value: 0 }, uNeonP: { value: new V3() }, uNeonI: { value: 0 } },
  vertexShader: `uniform vec3 uCam, uSpark, uSparkDir, uNeonP; uniform float uT, uScale, uSpd, uNeonI; attribute float aSeed; varying float vA;
    void main(){ vec3 drift = vec3(sin(uT*.13 + aSeed*40.)*.8 + uT*.12, sin(uT*.09 + aSeed*17.)*.5 + uT*.04, cos(uT*.11 + aSeed*29.)*.8);
      vec3 p = uCam + mod(position + drift - uCam + ${DUST_B / 2}., ${DUST_B}.) - ${DUST_B / 2}.;
      { vec3 rel = p - uSpark; float dd = dot(rel, rel); float f = exp(-dd/2.4) * uSpd;   // пыль расступается волной вокруг катящейся искры
        vec3 sd = normalize(cross(uSparkDir, vec3(0., 1., 0.)) + 1e-4);
        p += normalize(rel + 1e-4) * f * .85 + vec3(0., f * .45, 0.) + sd * sign(dot(rel, sd)) * f * .35 - uSparkDir * f * .3; }
      p.y = max(p.y, .15);
      vec4 mv = modelViewMatrix*vec4(p, 1.); gl_Position = projectionMatrix*mv;
      float d = -mv.z; gl_PointSize = clamp(uScale*(.03 + aSeed*.03)/d, 1., 36.);
      float near = exp(-distance(p, uSpark)*.14) + .8*uNeonI*exp(-distance(p, uNeonP)*.45);   // пылинки в свете неона
      vA = (.16 + .9*near) * smoothstep(.6, 2.5, d) * (1. - smoothstep(9., 12.5, length(p - uCam))); }`,
  fragmentShader: `uniform float uGain; varying float vA; void main(){ vec2 c = gl_PointCoord - .5; float a = smoothstep(.5, .12, length(c)); gl_FragColor = vec4(vec3(1., .84, .6)*a*vA*uGain*.45, 1.); }` });
const dust = new THREE.Points(dustGeo, dustMat); dust.frustumCulled = false; dust.userData.vz = 'Пыль в воздухе'; scene.add(dust);

// ---------------------------------------------------------------- надписи
const FONT_LIST = [['Inter Display', 'fonts/InterDisplay-ExtraBold.otf'], ['Inter Black', 'fonts/InterDisplay-Black.otf'], ['JetBrains Mono', 'fonts/JetBrainsMono-ExtraBold.ttf'], ['DejaVu Serif', 'fonts/DejaVuSerif-Bold.ttf'], ['Liberation Sans', 'fonts/LiberationSans-Bold.ttf']];
const fonts = {};
function b64buf(b64) { const s = atob(b64), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; }
// у шрифтов OTF (CFF) контуры идут в обратную сторону: без reversed пропадают отверстия букв
function parseFont(buf) { const L = new TTFLoader(); const sig = new Uint8Array(buf, 0, 4); L.reversed = String.fromCharCode(...sig) === 'OTTO'; return new Font(L.parse(buf)); }
async function loadFonts() {
  for (const [name, file] of FONT_LIST) {
    try { const buf = (window.__FONTS && window.__FONTS[name]) ? b64buf(window.__FONTS[name]) : await (await fetch(file)).arrayBuffer(); fonts[name] = parseFont(buf); }
    catch (e) { log('font fail', name, e.message); }
  }
}
function addFont(name, data) { fonts[name] = parseFont(data); }
const glyphCache = new Map();
function glyph(fontName, ch, size, depth) {
  const k = fontName + '|' + ch + '|' + size.toFixed(4) + '|' + depth.toFixed(4);
  if (glyphCache.has(k)) return glyphCache.get(k);
  const g = new TextGeometry(ch, { font: fonts[fontName], size, depth, curveSegments: 7, bevelEnabled: true, bevelThickness: depth * 0.22, bevelSize: size * 0.018, bevelSegments: 2 });
  g.computeBoundingBox(); glyphCache.set(k, g); return g;
}
function adv(fontName, ch, size) { const f = fonts[fontName].data; const gl = f.glyphs[ch] || f.glyphs['?']; return (gl ? gl.ha : size * 0.5) * size / f.resolution; }
const texts = [];
let CUR_T = 0;
const overlay = new THREE.Scene();   // слой надписей поверх сцены
overlay.add(new THREE.HemisphereLight(0xdfe6ff, 0x30241c, 1.4)); { const dl = new THREE.DirectionalLight(0xfff1e0, 1.6); dl.position.set(-2, 4, 3); overlay.add(dl); }
// мягкое овальное затемнение за надписью: читается на светлой площади и оранжевом куполе
const SHADE_TEX = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'); const g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, '#fff'); g.addColorStop(0.5, '#c8c8c8'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
class Txt {
  constructor(o) {
    Object.assign(this, { size: 1, depth: 0.16, line: 1.2, color: 0xffffff, emit: 1.0, sideEmit: 0.25, t0: 0, t1: 999, stagger: 0.026, letterIn: 0.3 }, o);   /* надпись собирается за полсекунды: без «обломков» букв в кадре */
    this.st = { text: o.text, font: o.font || 'Inter Display', size: 1 };
    this.group = new THREE.Group(); this.group.userData.vz = o.name; this.inner = new THREE.Group(); this.group.add(this.inner); scene.add(this.group);
    const col = new THREE.Color(this.color);
    this.mFace = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: this.emit, roughness: 0.32, metalness: 0, transparent: true });
    this.mSide = new THREE.MeshStandardMaterial({ color: col.clone().multiplyScalar(0.85), emissive: col, emissiveIntensity: this.emit * this.sideEmit, roughness: 0.42, metalness: 0, transparent: true });
    const ac = new THREE.Color(o.accent || C.orange);
    if (o.flatCard) { this.mSide.color.copy(this.mFace.color); this.mSide.emissiveIntensity = this.emit; }
    this.aFace = new THREE.MeshStandardMaterial({ color: ac, emissive: ac, emissiveIntensity: this.emit * 1.1, roughness: 0.3, metalness: 0, transparent: true });
    this.aSide = new THREE.MeshStandardMaterial({ color: ac.clone().multiplyScalar(0.85), emissive: ac, emissiveIntensity: this.emit * 0.3, roughness: 0.4, metalness: 0, transparent: true });
    if (o.flatCard) { this.mSide.color.copy(col); this.mSide.emissiveIntensity = this.emit; this.sideEmit = 1; this.aFace.color.setRGB(0, 0, 0); this.aFace.emissive.copy(C.logoOrange); this.aSide.color.setRGB(0, 0, 0); this.aSide.emissive.copy(C.logoOrange); this.accentFixed = true; }
    this.letters = []; this.width = 1; this.height = 1;
    if (o.follow) { scene.remove(this.group); overlay.add(this.group); }
    if (o.follow) { this.shade = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: SHADE_TEX, transparent: true, opacity: 0, depthWrite: false, fog: false })); this.shade.position.z = -0.3; this.shade.renderOrder = -1; this.shade.userData.vzPart = 'затемнение'; this.inner.add(this.shade); }
    const self = this;
    this.group.userData.vzKnobs = [
      { name: 'Текст', type: 'text', get: () => self.st.text, set: v => { self.st.text = v; return self.rebuild(); } },
      { name: 'Шрифт', type: 'font', options: FONT_LIST.map(f => f[0]), get: () => self.st.font,
        set: async (v, data) => { const prev = self.st.font; try { if (data) addFont(v, data); if (!fonts[v]) throw new Error('шрифт не найден'); self.st.font = v; await self.rebuild(); } catch (e) { self.st.font = prev; await self.rebuild(); throw e; } } },
      { name: 'Размер', type: 'range', min: 0.5, max: 2, step: 0.05, get: () => self.st.size, set: v => { self.st.size = v; return self.rebuild(); } },
    ];
    texts.push(this);
  }
  build() {
    for (const l of this.letters) this.inner.remove(l.pivot);
    this.letters = [];
    const font = fonts[this.st.font] ? this.st.font : 'Inter Display';
    const size = this.size, depth = this.depth, lineH = size * this.line;
    const lines = this.st.text.split('\n'); let accent = false; let maxW = 0;
    const rows = lines.map(ln => { let x = 0; const items = []; for (const ch of ln) { if (ch === '{') { accent = true; continue; } if (ch === '}') { accent = false; continue; } items.push({ ch, x, accent }); x += adv(font, ch, size); } maxW = Math.max(maxW, x); return { items, w: x }; });
    const capC = size * 0.36;
    rows.forEach((row, li) => {
      const y = -li * lineH + (rows.length - 1) * lineH / 2;
      for (const it of row.items) {
        if (it.ch === ' ') continue;
        const g = glyph(font, it.ch, size, depth); const bb = g.boundingBox; const cx = (bb.min.x + bb.max.x) / 2;
        const mesh = new THREE.Mesh(g, it.accent ? [this.aFace, this.aSide] : [this.mFace, this.mSide]);
        mesh.position.set(-cx, -capC, -depth / 2); mesh.castShadow = !this.noShadow; mesh.userData.vzPart = it.accent ? 'акцент' : 'буквы';
        const pivot = new THREE.Object3D(); pivot.position.set(it.x - row.w / 2 + cx, y, 0); pivot.add(mesh); this.inner.add(pivot);
        this.letters.push({ pivot, i: this.letters.length });
      }
    });
    this.width = maxW; this.height = rows.length * lineH;
    if (this.shade) this.shade.scale.set(maxW * 1.3, this.height * 1.9, 1);
    this.inner.scale.setScalar(this.st.size);
    if (this.place) this.place(this);
  }
  async rebuild() { this.build(); this.update(CUR_T); }
  // надпись едет вместе с камерой (после дрожания и подкадров), с медленным наездом и лёгким поворотом:
  // всегда в кадре, резкая и ровная, даже когда камера ныряет или вращается
  placeFollow(t, cam, fd) {
    const F = this.follow, k = s5(this.t0, this.t1, t);
    const d0 = Math.min(F.maxDist, F.rel * fd), dist = d0 * (1.06 - 0.12 * k);
    const tanH = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2), visW0 = 2 * d0 * tanH * (RW / RH);
    this.group.position.set(0, F.sy * dist * tanH, -dist).applyQuaternion(cam.quaternion).add(cam.position);
    this.group.quaternion.copy(cam.quaternion); this.group.rotateY(THREE.MathUtils.degToRad(lerp(4, -4, k)));
    this.group.scale.setScalar(F.frac * visW0 / Math.max(this.width * this.st.size, 0.001));
  }
  update(t) {
    const vis = t >= this.t0 - 0.05 && t <= this.t1 + 0.05;
    this.group.visible = vis; if (!vis) return;
    const n = this.letters.length, stg = Math.min(this.stagger, 0.7 / Math.max(1, n));
    const out = sstep(this.t1 - 0.35, this.t1, t);
    for (const l of this.letters) {
      const ta = this.t0 + l.i * stg; const sp = spring(t - ta, 2.4, 0.5);
      const sc = Math.max(0.0001, sp * (1 - out * 0.12));
      l.pivot.scale.setScalar(sc); l.pivot.children[0].position.y = -this.size * 0.36 + (1 - sat((t - ta) / this.letterIn)) * -this.size * 0.25;
    }
    const op = 1 - out;
    for (const m of [this.mFace, this.mSide, this.aFace, this.aSide]) m.opacity = op;
    if (this.shade) this.shade.material.opacity = 0.84 * sat((t - this.t0) / 0.35) * op;   /* надпись читается и над светящимся куполом */
    const ig = this.ignite ? this.ignite(t) : 1;
    this.mFace.emissiveIntensity = this.emit * ig; this.mSide.emissiveIntensity = this.emit * this.sideEmit * ig;
    this.aFace.emissiveIntensity = this.accentFixed ? 1 : this.emit * 1.1 * ig; this.aSide.emissiveIntensity = this.accentFixed ? 1 : this.emit * 0.3 * ig;
  }
}

// ---------------------------------------------------------------- камера: этапы
const UPY = new V3(0, 1, 0);
const DBG = { cam: null };
function sp(t) { return sparkState(t, SparkTmp(), false); }   // для камер: без замаха, чтобы откат искры был виден
function rel(t, back, up, side, ahead, lookUp, mm, ap, roll = 0) {
  const s = sp(t); const d = new V3(); SP.poly.dir(s.s, d, 2.5); if (t < T_SLOW_END) d.copy(E);
  const sd = new V3(-d.z, 0, d.x);
  // на проспекте с воротами камера встаёт на ось проспекта: искра катится в 1,5 см от оси, а слова на воротах стоят по оси
  const pull = s5(12.4, 13.0, t) * (1 - s5(22.6, 23.2, t)); const a = (s.pos.x + s.pos.z) / 2, o = new V3(a - s.pos.x, 0, a - s.pos.z);
  return { pos: s.pos.clone().addScaledVector(d, -back).add(new V3(0, up, 0)).addScaledVector(sd, side * (1 - 0.8 * pull)).addScaledVector(o, pull),
    look: s.pos.clone().addScaledVector(d, ahead).add(new V3(0, lookUp, 0)).addScaledVector(o, 0.55 * pull), mm, ap, roll };
}
const kf = (t, p, l, mm, ap = 0.006, roll = 0) => [t, { p, l, mm, ap, roll }];
const SIGN = SIGN_POS;
const at = (base, e, d, ps, lat, h) => [base.x + e.x * d + ps.x * lat, h, base.z + e.z * d + ps.z * lat];
const O = new V3();
const rig1 = keyed([
  kf(0.0, at(SIGN, E, 15.0, PSIDE, 1.1, 4.55), [SIGN.x + PSIDE.x * 0.55, 5.3, SIGN.z + PSIDE.z * 0.55], 100, 0.016),
  kf(2.6, at(SIGN, E, 21.0, PSIDE, -0.35, 4.95), [SIGN.x, 5.15, SIGN.z], 86, 0.014),
]);
const rig2 = keyed([
  kf(2.4, at(SIGN, E, 20.6, PSIDE, -0.25, 4.92), [SIGN.x, 5.17, SIGN.z], 87, 0.014),
  kf(3.9, at(O, E, 28.5, PSIDE, -0.8, 7.2), [E.x * 4, 3.9, E.z * 4], 58, 0.011),
  kf(5.3, at(O, E, 31, PSIDE, -1.2, 11.8), [E.x * 6, 2.2, E.z * 6], 45, 0.009),
]);
const rig3 = keyed([
  kf(5.0, at(O, E, 30.6, PSIDE, -1.1, 10.9), [E.x * 6, 2.2, E.z * 6], 47, 0.009),
  kf(6.3, at(O, E, 28.5, PSIDE, -3.5, 17.5), [E.x * 9 + PSIDE.x * -2, 0.8, E.z * 9 + PSIDE.z * -2], 38, 0.008),
  kf(7.6, at(O, E, 25.5, PSIDE, -5.5, 21.5), [E.x * 9 + PSIDE.x * -1, 1.0, E.z * 9 + PSIDE.z * -1], 35, 0.007),
]);
const rig4base = keyed([kf(7.2, at(O, E, 25.8, PSIDE, -5.3, 21.0), [0, 0, 0], 35), kf(7.7, at(O, E, 24.5, PSIDE, -4.0, 15.5), [0, 0, 0], 35), kf(8.1, at(O, E, 21.5, PSIDE, -2.0, 11.0), [0, 0, 0], 35)]);
const rig4 = t => {
  const base = rig4base(t);
  const s = sp(Math.max(t, 7.06)); const ground = new V3(I0.x, 0.8, I0.z);
  const k = sstep(7.2, 7.55, t), g2 = sstep(7.72, 7.98, t);
  const mid = new V3(I0.x * 0.6, 9.5, I0.z * 0.6);   /* кадр держит и небо над павильоном, и площадь: шар входит сверху и бьёт в площадь */
  const look = new V3(E.x * 9, 1.0, E.z * 9).lerp(mid.lerp(ground, g2), k);
  return { pos: base.pos, look, mm: lerp(35, 28, k), ap: 0.006, roll: 0 };
};
const rig5 = t => {
  const c = new V3(I0.x, 0.75, I0.z); const u = s5(7.95, 9.33, t);
  const st = rig4base(8.0).pos; const a0 = Math.atan2(st.z - c.z, st.x - c.x);
  const a = a0 + u * THREE.MathUtils.degToRad(60);   /* облёт кончается перед искрой: дальше камера ведёт её спереди без скачка через ось */
  const r = lerp(Math.hypot(st.x - c.x, st.z - c.z), 6.2, s5(7.95, 8.8, t)), h = lerp(st.y, 2.6, s5(7.95, 8.8, t));
  return { pos: new V3(c.x + Math.cos(a) * r, h, c.z + Math.sin(a) * r), look: c.clone().add(new V3(0, 0.4 * (1 - u), 0)), mm: lerp(28, 38, u), ap: 0.011, roll: THREE.MathUtils.degToRad(-6) * Math.sin(u * Math.PI) };
};
const RIG6_D = monotone([9.05, 11.4, 11.95, 12.4, 13.2], [8.0, 6.0, 5.8, 4.2, 2.6]);
// искра катится на камеру, проносится мимо, камера разворачивается за ней
const rig6 = t => {
  const u = s5(9.13, 13.2, t); const s = sp(t); const d = new V3(); SP.poly.dir(s.s, d, 2.5); if (t < T_SLOW_END) d.copy(E); const sd = new V3(-d.z, 0, d.x);
  const D = RIG6_D(t);   // камера почти стоит, пока искра откатывается назад для рывка (11,4–11,95 с)
  return { pos: s.pos.clone().addScaledVector(d, D).addScaledVector(sd, lerp(5.4, -1.75, s5(9.05, 10.6, t)) - 0.9 * s5(11.95, 12.5, t))   /* на рывке камера отходит в сторону: искра проходит мимо дальше, разворот плавнее */.add(new V3(0, lerp(2.6, 1.8, u), 0)),
    look: s.pos.clone().add(new V3(0, 0.9, 0)).lerp(new V3(E.x * 6.6, 4.5, E.z * 6.6), 0.3 * (1 - u)), mm: lerp(32, 28, u), ap: 0.009, roll: 0 };
};
const rig7 = t => { const u = s5(12.3, 15.3, t), la = s5(12.95, 13.9, t); return rel(t, lerp(6.0, 5.2, u), lerp(1.85, 1.5, u), lerp(-0.9, -0.5, u) + 0.25 * Math.sin(u * 3), lerp(0.5, 7.5, la), lerp(0.85, 1.4, la), 24, 0.008); };
const rig8 = t => { const u = s5(15.1, 17.7, t); const s = sp(t); const d = SP.poly.dir(s.s, new V3(), 2.5); const sd = new V3(-d.z, 0, d.x);
  return { pos: s.pos.clone().addScaledVector(sd, -3.7).addScaledVector(d, lerp(2.0, -0.8, u)).add(new V3(0, lerp(1.6, 1.3, u), 0)), look: s.pos.clone().addScaledVector(d, 0.3).add(new V3(0, -0.05, 0)), mm: 45, ap: 0.012, roll: 0 }; };
const rig9 = t => { const u = s5(17.5, 20.7, t); return rel(t, lerp(8.0, 9.5, u), lerp(5.5, 7.8, u), lerp(-1.6, -1.2, u), 9.5, 0.3, 35, 0.01, THREE.MathUtils.degToRad(-3) * Math.sin(u * Math.PI)); };
const rig10 = t => { const u = s5(20.5, 23.3, t); return rel(t, lerp(9.5, 4.8, u), lerp(7.8, 1.6, Math.pow(u, 0.8)), lerp(-1.2, -0.6, u), lerp(9.5, 6, u), lerp(0.3, 1.0, u), lerp(35, 28, u), 0.008); };
const C1 = new V3(-29, 0, -29), C2 = new V3(29, 0, -29);
const rig11k = keyed([kf(23.1, [-24.6, 1.8, -26.9], [0, 0, 0], 30), kf(24.2, [-25.0, 18, -27.2], [0, 0, 0], 32), kf(24.9, [-26.6, 29, -28.0], [0, 0, 0], 34), kf(25.6, [-27.4, 31, -28.4], [0, 0, 0], 35), kf(27.3, [-33.5, 17, -29.5], [0, 0, 0], 35)]);   /* почти отвесно над минаретом: искру не закрывает ствол */
const rig11 = t => { const k = rig11k(t); const s = sp(t); k.look = s.pos.clone().add(new V3(0, 0.5, 0)); k.ap = 0.008; k.up = UPY.clone().lerp(new V3(1, 0, 0), s5(23.5, 24.3, t) * (1 - s5(26.4, 27.2, t))).normalize(); k.roll = 0; return k; };   /* без крена: камера уходит в вид сверху */
const rig12k = keyed([kf(27.1, [-33.5, 17, -29.5], [0, 0, 0], 35), kf(29.2, [-14, 24, -12], [0, 0, 0], 33), kf(31.8, [-6, 44, 4], [0, 0, 0], 32)]);
const rig12 = t => { const k = rig12k(t); const s = sp(t); const u = sstep(27.1, 31.8, t); k.look = s.pos.clone().lerp(new V3(8, 0, -16), u * 0.05); k.ap = 0.012; return k; };   /* общий план: сильная глубина резкости, как у снимка макета */
const rig13 = t => {
  const s = sp(t); const target = s.pos.clone().add(new V3(-6.5, 5.0, -0.8)); const u = s5(31.6, 34.8, t);
  return { pos: new V3(-6, 44, 4).lerp(target, u), look: s.pos.clone().lerp(new V3(8, 0, -16), 0.55 * (1 - u)), mm: lerp(32, 45, u), ap: lerp(0.012, 0.01, u), roll: 0 };
};
const rig14 = t => { const u = s5(34.6, 37.48, t); const s = sp(t); const d = SP.poly.dir(s.s, new V3(), 2.5); const sd = new V3(-d.z, 0, d.x);
  const up = s5(35.6, 37.48, t);   // сзади и сверху над потоком людей, затем взлёт к обелиску
  const pos = s.pos.clone().addScaledVector(d, -lerp(6.5, 5.2, u)).addScaledVector(sd, -lerp(2.0, 1.4, u)).add(new V3(0, lerp(5.0, 11.0, up), 0));
  return { pos, look: s.pos.clone().addScaledVector(d, lerp(2.2, 3.2, u)).add(new V3(0, 0.3, 0)), mm: lerp(40, 35, up), ap: 0.009, roll: 0 }; };
const rig15 = t => { const u = s5(37.0, 39.8, t); const s = sp(t);
  return { pos: C2.clone().add(new V3(lerp(-12, -13, u), lerp(12, 13, u), lerp(-9, -10, u))), look: C2.clone().lerp(s.pos, 0.6).add(new V3(0, 2.5, 0)), mm: 44, ap: 0.012, roll: 0 }; };
const rig16 = t => { const u = s5(39.6, 44.2, t); const r = rel(t, lerp(7.5, 5.6, u), lerp(5.0, 2.4, u), lerp(0.4, 0.1, u), 6, 0.8, lerp(30, 28, u), 0.008); r.look.lerp(new V3(0, 3, 0), 0.35 * u); return r; };
const rig17k = keyed([
  kf(44.0, [9.6, 3.4, -11.8], [0, 2.5, 0], 28),
  kf(44.7, [E.x * 5 + PSIDE.x * 8, 15, E.z * 5 + PSIDE.z * 8], [0, 1.5, 0], 29),
  kf(45.5, [E.x * 3 + PSIDE.x * 5, 29, E.z * 3 + PSIDE.z * 5], [0, 0.6, 0], 30),   /* выше и ближе к центру: кольцо площади не закрыто куполом */
  kf(46.3, [E.x * 2.5, 36, E.z * 2.5], [0, 0.3, 0], 30),
  kf(47.3, [E.x * 15.2, 9.0, E.z * 15.2], [E.x * 4.8, 4.6, E.z * 4.8], 28),
  kf(47.8, [E.x * 15.6, 8.0, E.z * 15.6], [E.x * 4.5, 5.0, E.z * 4.5], 28),
]);
const rig17 = t => { const k = rig17k(t); const s = sp(t); const u = sstep(43.9, 44.3, t) * (1 - sstep(46.9, 47.5, t)); k.look.lerp(s.pos, 0.75 * u); k.ap = 0.01; return k; };
const rig18 = t => { const u = s5(47.5, 48.3, t); const a = THREE.MathUtils.degToRad(-135);
  return { pos: new V3(Math.cos(a) * lerp(15.6, 16.0, u), 8.0, Math.sin(a) * lerp(15.6, 16.0, u)), look: new V3(E.x * 4.5, 5.0, E.z * 4.5), mm: 28, ap: 0.008, roll: 0 }; };   /* шире: во вспышке в кадре и дверь, и купол */
const rig19k = keyed([
  kf(48.1, [E.x * 16.0, 8.2, E.z * 16.0], [E.x * 4.5, 5.0, E.z * 4.5], 28, 0.008),
  kf(49.2, [E.x * 22, 13, E.z * 22], [0, 2.5, 0], 44, 0.009),
  kf(50.4, [E.x * 25, 31, E.z * 25 + 3], [0, 0.5, 2], 42, 0.008),
  kf(51.6, [E.x * 26, 47, E.z * 26 + 6], [0, 0, 4], 40, 0.006),
  kf(52.5, [-3, 95, 4], [0, 0, 5], 40, 0.003),   /* ниже и по центру: видно, как дома уходят в доску; край стола не в кадре */
  kf(53.4, [0, 240, 26], [0, 0, 28], 40, 0.001),
  kf(54.1, [0, 406.8, 78], [0, 0, 78], 40, 0.0005),
]);
const rig19 = t => { const k = rig19k(t); k.up = UPY.clone().lerp(new V3(0, 0, -1), s5(49.6, 52.6, t)).normalize(); return k; };
const rig20 = t => { const u = sstep(53.1, 60, t); return { pos: new V3(0, 406.8 * (1 - 0.035 * u), 78), look: new V3(0, 0, 78), mm: 40, ap: 0.0005, roll: THREE.MathUtils.degToRad(0.7 * u), up: new V3(0, 0, -1) }; };
const RIGS = [[0, 2.6, rig1], [2.4, 5.3, rig2], [5.0, 7.6, rig3], [7.2, 8.1, rig4], [7.95, 9.85, rig5], [9.05, 13.75, rig6], [12.15, 15.6, rig7], [14.8, 18.0, rig8], [17.2, 20.7, rig9], [20.5, 23.6, rig10],
  [22.9, 27.3, rig11], [27.1, 31.8, rig12], [31.6, 34.8, rig13], [34.6, 37.86, rig14], [36.9, 40.6, rig15], [39.4, 45.0, rig16], [44.1, 47.8, rig17], [47.5, 48.3, rig18], [48.1, 54.1, rig19], [53.9, 61, rig20]];
function camAt(t) {
  let a = -1, b = -1;
  for (let i = 0; i < RIGS.length; i++) if (t >= RIGS[i][0] && t <= RIGS[i][1]) { if (a < 0) a = i; else { b = i; break; } }
  if (a < 0) a = t < RIGS[0][0] ? 0 : RIGS.length - 1;
  const ca = RIGS[a][2](t); ca.up = ca.up || UPY.clone();
  if (b < 0) return ca;
  const cb = RIGS[b][2](t); cb.up = cb.up || UPY.clone();
  const w = s5(RIGS[b][0], RIGS[a][1], t);
  const look = ca.look.lerp(cb.look, w);
  if (HOLD_SPARK.has(a)) look.lerp(sparkState(t, _camSpk, false).pos, 0.65 * Math.sin(Math.PI * w));   /* в длинных переходах погони взгляд на середине держится за искру */
  return { pos: ca.pos.lerp(cb.pos, w), look, mm: lerp(ca.mm, cb.mm, w), roll: lerp(ca.roll || 0, cb.roll || 0, w), ap: lerp(ca.ap, cb.ap, w), up: ca.up.lerp(cb.up, w).normalize() };
}
const HOLD_SPARK = new Set([6, 7]), _camSpk = SparkTmp();   // переходы ракурс 7 → 8 и 8 → 9 (номера в RIGS с нуля)
function shake(t) {
  const hits = [[T_IMPACT, 0.7, 0.75], [T_IGNITE, 0.55, 0.9], [14.31, 0.06, 0.35], [18.46, 0.06, 0.35], [21.69, 0.06, 0.35]];
  let x = 0, y = 0;
  for (const [th, amp, dur] of hits) { const d = t - th; if (d < 0 || d > dur) continue; const e = amp * Math.exp(-d * 7) * (1 - d / dur); x += vnoise(t * 38, th) * e; y += vnoise(t * 41, th + 3) * e; }
  return [x + fbm(t * 0.45, 7) * 0.05, y + fbm(t * 0.41, 9) * 0.04];
}
function applyCamera(c, t, k, N, jitter) {
  camera.setFocalLength(c.mm);
  const f = _v.subVectors(c.look, c.pos).normalize();
  const r = new V3().crossVectors(f, c.up).normalize(); const u = new V3().crossVectors(r, f).normalize();
  const cr = Math.cos(c.roll), sr = Math.sin(c.roll);
  const rr = r.clone().multiplyScalar(cr).addScaledVector(u, sr), uu = u.clone().multiplyScalar(cr).addScaledVector(r, -sr);
  const fd = c.look.distanceTo(c.pos);
  const [sx, sy] = shake(t); const shk = fd * 0.02;
  const pos = c.pos.clone().addScaledVector(rr, sx * shk).addScaledVector(uu, sy * shk);
  const look = c.look.clone().addScaledVector(rr, sx * shk * 0.4).addScaledVector(uu, sy * shk * 0.4);
  if (jitter && N > 1) {
    const hk = 1 / (1 + Math.max(0, c.pos.y - 6) / 8);   /* сверху город резкий: сильное размытие делает его макетом */
    const rad = Math.sqrt((k + 0.5) / N), a = k * 2.399963, A = c.ap * fd * S.aperture * Math.min(1, N / 24) * hk;
    pos.addScaledVector(rr, rad * Math.cos(a) * A).addScaledVector(uu, rad * Math.sin(a) * A);
  }
  camera.position.copy(pos); camera.up.copy(uu); camera.lookAt(look);
  camera.near = Math.max(0.05, fd * 0.01); camera.far = 4000; camera.updateProjectionMatrix();
  if (jitter && N > 1) camera.setViewOffset(CW, CH, halton(k + 1, 2) - 0.5, halton(k + 1, 3) - 0.5, CW, CH); else camera.clearViewOffset();   // сдвиг на полпикселя того размера, в котором рисуем
  return { focus: look, fd };
}

// неоновая вывеска над входом: мигает, пока бизнес пуст, ровно горит после вспышки
function neonFn(t) {
  if (t >= T_IGNITE) return (2.6 + 3 * Math.exp(-(t - T_IGNITE) * 3)) * S.neon;
  const h = hash1(Math.floor(t * 14) * 1.37 + 0.5), h2 = hash1(Math.floor(t * 3.1) * 7.7 + 2.0);
  let v = 0.9 + 0.25 * h; if (h2 < 0.32 && h < 0.6) v = 0.06;
  if (t > 47.55) v = hash1(Math.floor(t * 30) * 3.1 + 0.7) < 0.35 ? 0.3 : 1.2;   /* искра у порога: вывеска мигает от перегрузки, а не гаснет без причины */
  return v * S.neon;
}
// ---------------------------------------------------------------- ворота-надписи и тексты
const gateTexts = [];
function setupTexts() {
  const placeCam = (tRef, dist, sy, frac) => (tx) => {
    const c = camAt(tRef); const f = new V3().subVectors(c.look, c.pos).normalize();
    const r = new V3().crossVectors(f, c.up).normalize(); const u = new V3().crossVectors(r, f).normalize();
    const vf = 2 * Math.atan(17.5 / c.mm); const visH = 2 * dist * Math.tan(vf / 2), visW = visH * (RW / RH);
    tx.group.position.copy(c.pos).addScaledVector(f, dist).addScaledVector(u, sy * visH / 2);
    const m = new THREE.Matrix4().makeBasis(r, u, f.clone().negate()); tx.group.quaternion.setFromRotationMatrix(m);
    tx.group.scale.setScalar(frac * visW / Math.max(tx.width * tx.st.size, 0.001));
  };
  new Txt({ name: 'Вывеска «ОТКРЫТО»', text: 'ОТКРЫТО', t0: -2, t1: 999, stagger: 0, letterIn: 0.01, emit: 2.4, sideEmit: 0.55, color: 0xff9a36, depth: 0.1,
    place: (tx) => { const sc = 3.4 / Math.max(tx.width * tx.st.size, 0.001); tx.group.scale.setScalar(sc); tx.group.position.copy(SIGN_POS).addScaledVector(E, 0.14); tx.group.rotation.set(0, Math.atan2(E.x, E.z), 0); },
    ignite: neonFn });
  new Txt({ name: 'Надпись: ваш бизнес открыт', text: 'Ваш бизнес\nоткрыт', t0: 2.62, t1: 5.3, follow: { rel: 0.5, maxDist: 9, sy: -0.12, frac: 0.6 }, emit: 1.6 });
  new Txt({ name: 'Надпись: клиенты мимо', text: '…но клиенты\nпроходят мимо?', t0: 5.27, t1: 7.4, follow: { rel: 0.5, maxDist: 12, sy: -0.33, frac: 0.66 }, emit: 1.6 });
  new Txt({ name: 'Надпись: talab', text: 'talab', font: 'Inter Black', t0: 10.25, t1: 12.25, follow: { rel: 0.5, maxDist: 6, sy: 0.52, frac: 0.42 }, emit: 1.9 });
  new Txt({ name: 'Надпись: перевод', text: 'по-узбекски — «{спрос}»', t0: 10.6, t1: 12.25, follow: { rel: 0.5, maxDist: 6, sy: 0.37, frac: 0.6 }, emit: 1.6 });
  new Txt({ name: 'Надпись: мы создаём спрос', text: 'Мы создаём {спрос}\nна ваш бизнес', t0: 29.52, t1: 34.2, follow: { rel: 0.5, maxDist: 30, sy: 0.42, frac: 0.8 }, emit: 1.7 });
  new Txt({ name: 'Надпись: поток клиентов', text: 'Поток клиентов —\nк вам', t0: 39.62, t1: 43.6, follow: { rel: 0.5, maxDist: 15, sy: 0.42, frac: 0.74 }, emit: 1.7 });
  new Txt({ name: 'Надпись: центр спроса', text: 'Ваш бизнес —\nв центре {спроса}', t0: 49.12, t1: 51.95, follow: { rel: 0.5, maxDist: 34, sy: 0.45, frac: 0.8 }, emit: 1.8 });
  // ворота над северо-западным проспектом
  const words = [['СТРАТЕГИЯ', 14.31], ['РЕКЛАМА', 18.46], ['КОНТЕНТ', 21.69]];   // на долях музыки
  const gateMat = new THREE.MeshStandardMaterial({ color: 0x1d2330, roughness: 0.4, metalness: 1 });
  words.forEach(([w, tg], i) => {
    const s = sparkS(tg); const p = SP.poly.at(s); const u = (Math.abs(p.x) + Math.abs(p.z)) / 2 * Math.SQRT2;
    const c = new V3(-R2 * u, 0, -R2 * u);
    const gate = new THREE.Group(); gate.position.copy(c); gate.rotation.y = Math.atan2(-E.x, -E.z); gate.userData.vz = 'Ворота: ' + w.toLowerCase();
    for (const sx of [-1, 1]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.09, 3.5, 10), gateMat); post.position.set(sx * (BH - 0.3), 1.75, 0); post.castShadow = true; gate.add(post); }
    const beam = new THREE.Mesh(new RoundedBoxGeometry(BW - 0.3, 0.2, 0.26, 2, 0.04), gateMat); beam.position.y = 3.45; beam.castShadow = true; gate.add(beam);
    scene.add(gate); props.push({ obj: gate, base: 0, h: 6, sinkT: sinkT(c.x, c.z, 900 + i), riseT: [12.92, 17.54, 20.31][i], dropT: tg + 0.25 });   /* пропустив искру, ворота уходят в асфальт */   // встают на долях музыки за ~1,4 с до проезда искры
    const riseT = [12.92, 17.54, 20.31][i];
    const tx = new Txt({ name: 'Ворота: ' + w.toLowerCase(), text: w, t0: riseT - 0.05, t1: 26.5, emit: 2.0, stagger: 0.0, letterIn: 0.01, size: 1.0, depth: 0.22,
      place: (tx) => { const sc = 0.56 * Math.min(1, (BW - 0.4) / (tx.width * tx.st.size)); tx.group.scale.setScalar(sc);   /* слово целиком в вертикальном кадре на подлёте */ tx.group.position.set(0, 3.58 + tx.size * 0.36 * sc * tx.st.size, 0); tx.group.rotation.set(0, 0, 0); },
      ignite: (t) => (0.08 + 1.4 * sstep(tg - 0.05, tg + 0.05, t) + 1.6 * Math.exp(-Math.max(0, t - tg) * 4) * (t > tg ? 1 : 0)) * S.gates });
    gate.add(tx.group);   // слово встаёт из асфальта вместе с воротами
    gateTexts.push(tx);
    addBurst(warpLookup(tg), new V3(c.x, 3.6, c.z), 70, [6, 30], 0.9, [0.4, 0.9], 30 + i, [2.6, 1.6, 0.7]);
  });
  // финальная карточка на столе
  const flat = (cx, cz, frac) => (tx) => { tx.group.position.set(cx, TABLE_Y + tx.depth * 0.5 + 0.05, cz); tx.group.rotation.set(-Math.PI / 2, 0, 0); tx.group.scale.setScalar(frac * 200 / Math.max(tx.width * tx.st.size, 0.001)); };
  new Txt({ name: 'Финал: talab', text: 'talab', font: 'Inter Black', t0: 54.0, t1: 99, place: flat(0, 68, 0.40), emit: 1.0, depth: 0.16, noShadow: true, flatCard: true });
  new Txt({ name: 'Финал: слоган', text: 'Создаём {спрос}\nна ваш бизнес', t0: 54.3, t1: 99, stagger: 0.025, letterIn: 0.35, place: flat(0, 98, 0.62), emit: 1.0, depth: 0.12, noShadow: true, flatCard: true });
  new Txt({ name: 'Финал: телефон', text: '+998 97 008 80 09', t0: 54.6, t1: 99, stagger: 0.018, letterIn: 0.3,   /* номер целиком к 55,2 с: читается почти 5 секунд */ place: flat(0, 125, 0.74), emit: 1.0, depth: 0.14, noShadow: true, flatCard: true });
  new Txt({ name: 'Финал: разбор и сайт', text: 'Бесплатный разбор · talab.uz', t0: 55.0, t1: 99, stagger: 0.02, letterIn: 0.3, place: flat(0, 144, 0.6), emit: 0.8, depth: 0.1, color: 0xc4d2ff, noShadow: true, flatCard: true });
  for (const tx of texts) tx.build();
}

// ---------------------------------------------------------------- кадр
function setTime(t, k = 0, N = 1, jitter = false) {
  CUR_T = t; const w = warpLookup(t);
  U.uTime.value = t;
  // свет: луна → рассвет
  const dawn = sstep(23, 47, t), fin = sstep(52.6, 54.8, t), fin2 = s5(53.0, 54.4, t);
  const el = THREE.MathUtils.degToRad(lerp(lerp(30, 42, dawn), 68, fin)), az = THREE.MathUtils.degToRad(lerp(lerp(140, 165, dawn), 120, fin));
  const ldir = new V3(Math.cos(el) * Math.cos(az), Math.sin(el), Math.cos(el) * Math.sin(az));
  const moonCol = new THREE.Color(0.62, 0.74, 1.0).lerp(new THREE.Color(1.0, 0.84, 0.68), dawn).lerp(new THREE.Color(1, 0.96, 0.92), fin);
  key.color.copy(moonCol); key.intensity = lerp(lerp(lerp(0.95, 1.75, dawn), 3.0, fin), 1.1, fin2) * S.moon * (1 - 0.6 * (sstep(47.55, 47.7, t) * (1 - sstep(47.95, 48.05, t))));
  hemi.intensity = lerp(lerp(lerp(0.2, 0.3, dawn), 0.55, fin), 0.22, fin2);
  scene.environmentIntensity = lerp(lerp(lerp(0.26, 0.4, dawn), 0.75, fin), 0.1, fin2);
  scene.fog.density = 0.011 * S.haze * (1 - sstep(48.5, 53.2, t));
  { const st = 1 - sstep(51.8, 53.2, t); hazeMat.uniforms.uI.value = st * S.haze; for (const sp of studioLights) sp.visible = st > 0.01, sp.material.opacity = st; }
  U.uWin.value = S.windows * (1 - 0.65 * (sstep(47.55, 47.7, t) * (1 - sstep(47.95, 48.05, t))));
  U.uLogo.value = s5(52.9, 54.6, t) * Math.min(1, S.logo);
  U.uGrid.value = lerp(0.0, 1.0, sstep(53, 55, t));   // сетка стола только в финальной карточке
  // искра
  const s = sparkState(t, SPK);
  sparkG.visible = s.vis > 0.001; sparkG.position.copy(s.pos); sparkG.quaternion.copy(s.q);
  sparkG.scale.set(1 / Math.sqrt(s.squash), s.squash, 1 / Math.sqrt(s.squash)).multiplyScalar(Math.max(0.001, s.vis));
  coreMat.uniforms.uT.value = w; coreMat.uniforms.uGain.value = S.spark * 0.8 * (1 + 1.5 * Math.exp(-Math.max(0, t - T_IMPACT) * 3) * (t > T_IMPACT ? 1 : 0));
    sparkLight.position.copy(s.pos).add(new V3(0, 0.4, 0)); sparkLight.intensity = 55 * S.spark * s.vis * (t < 7.05 ? 0 : 1) * (1 + 2 * Math.exp(-Math.max(0, t - T_IMPACT) * 4) * (t > T_IMPACT ? 1 : 0));
    U.uSparkP.value.copy(sparkLight.position); U.uSparkI.value = sparkLight.intensity / 55;
  sparkPool.position.set(s.pos.x, 0.06, s.pos.z); const ph = Math.max(0.3, s.pos.y); sparkPool.scale.setScalar(Math.min(26, 5 + ph * 1.2)); sparkPool.material.opacity = 0.55 * s.vis * Math.min(1, 3 / ph) * (t < 7.05 ? 0 : 1);
  pathLine.material.uniforms.uS.value = t >= T_SLOW_END ? s.s : -10; pathLine.material.uniforms.uFade.value = 1 - sstep(48.4, 51.5, t);
  { const dw = w - W_IMPACT, on = t > T_IMPACT && t < 52.6;   // след удара и пыль
    scorch.visible = on && t < 47.5; scorch.material.opacity = sat(dw / 0.01) * (1 - s5(46.6, 47.4, t));   /* у входа к приходу искры чисто */   /* к открытию дверей след удара гаснет в свете площади */
    cracksGlow.visible = on && dw < 3; cracksGlow.material.opacity = sat(dw / 0.008) * Math.exp(-Math.max(0, dw) * 1.6) * S.impact;
    for (const d of impactDust) { const e = 1 - Math.exp(-Math.max(0, dw) * 11 * d.sp), r = 0.95 + 2.6 * e; d.m.visible = t > T_IMPACT && dw < 1.6;
      d.m.position.set(I0.x + Math.cos(d.a) * r, 0.45 + 0.75 * e, I0.z + Math.sin(d.a) * r); d.m.scale.setScalar(0.9 + 2.1 * e); d.m.material.opacity = 0.42 * sat(dw / 0.006) * Math.pow(1 - sat(dw / 1.6), 1.4); } }
  const sw = w - W_IMPACT; shock.visible = t > T_IMPACT && sw < 0.35; shock.scale.setScalar(1 + 95 * Math.max(0, sw)); shock.material.opacity = Math.max(0, 1 - sw / 0.3) * S.impact;
  // павильон
  const ig = t >= T_IGNITE ? 1 : 0, igT = Math.max(0, t - T_IGNITE);
  U.uPavGlow.value = ig * s5(T_IGNITE, T_IGNITE + 0.5, t);
  U.uDome.value = ig * s5(T_IGNITE, T_IGNITE + 0.28, t) * (1.0 + 1.6 * Math.exp(-igT * 3)) * S.ignite;   /* купол разгорается за 0,28 с, а не перекрашивается за кадр */ logoDot.material.opacity = s5(53.7, 54.5, t) * Math.min(1, S.logo); logoDot.visible = t > 53.6; U.uPavLogo.value = s5(53.0, 54.4, t) * Math.min(1, S.logo);
  boardMat.clearcoat = t < 53.0 ? lerp(0.4, 1, s5(50.5, 52.6, t)) : lerp(1, 0.12, s5(53.0, 54.4, t)); boardMat.clearcoatRoughness = lerp(0.3, 0.1, s5(50.5, 52.6, t));   /* в погоне асфальт без зеркального лака: свет искры не даёт на дороге отдельное «второе солнце» */ boardMat.roughness = lerp(0.3, 0.55, s5(53.0, 54.4, t)); boardMat.envMapIntensity = lerp(1, 0.15, s5(53.0, 54.4, t));
  { const dOpen = s5(47.48, 47.72, t); glassIn.emissiveIntensity = ig ? (1.5 + 2.0 * Math.exp(-igT * 3)) * S.ignite : 0.03 + 0.25 * dOpen; }
  neonLight.intensity = neonFn(t) * 5;
  if (minaretLanternMat) minaretLanternMat.emissiveIntensity = lerp(0.05, 1.5, s5(21.12, 21.34, t)) * (1 - 0.7 * (sstep(47.55, 47.7, t) * (1 - sstep(47.95, 48.05, t))));
  clerMat.emissiveIntensity = 0.02 + ig * 1.6 * S.ignite; lanternMat.emissiveIntensity = 0.02 + ig * 2.2 * S.ignite;
  { const open = s5(47.48, 47.72, t) + 0.04 * Math.sin(Math.max(0, t - 47.72) * 18) * Math.exp(-Math.max(0, t - 47.72) * 6) * (t > 47.72 ? 1 : 0);
    doors.forEach((d, i) => { const o0 = i * 0.06, te = 47.72 + o0 + i * 0.05; const oi = s5(47.48 + o0, te, t) + (0.04 + 0.025 * i) * Math.sin(Math.max(0, t - te) * (18 - 5 * i)) * Math.exp(-Math.max(0, t - te) * (6 - 1.5 * i)) * (t > te ? 1 : 0); d.pivot.rotation.y = d.sd * -(1.25 - 0.07 * i) * oi; });   /* створки открываются не в такт друг другу */ doorGlow.material.opacity = sat(open * 1.2) * (1 - 0.0 * ig); doorGlow.material.color.setRGB(1.5, 1.2, 1.0).multiplyScalar(1 + ig * 0.6); }
  pavLight.intensity = ig * (160 + 500 * Math.exp(-igT * 3)) * S.ignite;
  for (const dp of doorPeople) { const k2 = s5(dp.t0, dp.t0 + 0.7, t); dp.m.visible = t > dp.t0; dp.m.position.x = lerp(Math.sign(dp.x || 1) * 1.45, dp.x, k2); dp.m.position.y = 0.03 * Math.abs(Math.sin((t - dp.t0) * 14)) * (1 - k2); }   /* входят в проём из-за косяков */
  shaftU.uI.value = ig * (1.3 + 2.6 * Math.exp(-igT * 2.0)) * (1 - s5(51.4, 52.9, t)) * S.ignite * S.haze;
  entryLight.position.set(E.x * 7.4, 1.6, E.z * 7.4); entryLight.intensity = ig * 40 * S.ignite;
  xMat.uniforms.uWave.value = ig * (8 + igT * 70); xMat.uniforms.uGain.value = ig * lerp(0.85, 1.0, fin) * Math.min(1, S.ignite); xMat.uniforms.uFin.value = s5(53.0, 54.4, t);
  // город
  if (t > 52.4 || setTime.lastSink) { setBuildingMatrices(t); setWalkMatrices(t); setTreeMatrices(t); setTime.lastSink = t > 52.4; }
  setLamps(t);
  for (const p of props) { let sk = p.h * s5(p.sinkT, p.sinkT + 0.9, t); if (p.riseT !== undefined) sk += p.h * (1 - spring(t - p.riseT, 1.6, 0.55)); if (p.dropT !== undefined) sk += p.h * s5(p.dropT, p.dropT + 0.5, t); p.obj.position.y = p.base - sk; p.obj.visible = sk < p.h - 0.01; }
  const tvBlink = landmarks.children[0].userData.blink; if (tvBlink) tvBlink.visible = Math.floor(t * 1.2) % 2 === 0;
  setPeople(t, w); setSparks(w);
  for (const tx of texts) tx.update(t);
  // камера
  const c = DBG.cam ? { pos: new V3(...DBG.cam.pos), look: new V3(...DBG.cam.look), mm: DBG.cam.mm || 40, roll: 0, ap: DBG.cam.ap ?? 0.004, up: UPY.clone() } : camAt(t); const cam = applyCamera(c, t, k, N, jitter);
  camera.updateMatrixWorld(); for (const tx of texts) if (tx.follow && tx.group.visible) tx.placeFollow(t, camera, cam.fd);
  setTrail(t, camera.position);
  dustMat.uniforms.uCam.value.copy(camera.position); dustMat.uniforms.uT.value = w; dustMat.uniforms.uSpark.value.copy(s.pos); dustMat.uniforms.uNeonP.value.copy(SIGN_POS); dustMat.uniforms.uNeonI.value = Math.min(1.2, neonFn(t) * 0.5) * (t < 47.5 ? 1 : 0); dustMat.uniforms.uSparkDir.value.copy(s.dir); dustMat.uniforms.uSpd.value = clamp(s.speed / 12, 0, 1) * s.vis * (t > T_SLOW_END ? 1 : 0);
  dustMat.uniforms.uGain.value = S.haze * (1 - sstep(50, 52.5, t)); dustMat.uniforms.uScale.value = CH / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  { const dc = camera.position.distanceTo(s.pos); sparkGlow.scale.setScalar(clamp(dc * 0.22, 1.3, 5.5) * s.vis); }   /* ореол не растёт в «зону» на общих планах */
  { sparkFlame.visible = s.vis > 0.01; sparkFlame.position.copy(s.pos); sparkFlame.scale.setScalar(SPARK_R * 1.02 * s.vis);
    flameMat.uniforms.uT.value = w; flameMat.uniforms.uI.value = S.spark * (t < 7.05 ? 0 : 1) * (0.85 + 0.6 * Math.exp(-Math.max(0, t - T_IMPACT) * 3) * (t > T_IMPACT ? 1 : 0));
    const ux = _v.set(0, 1, 0).applyQuaternion(camera.quaternion.clone().invert()); flameMat.uniforms.uSide.value = sat(Math.hypot(ux.x, ux.y) * 1.3); flameMat.uniforms.uUp.value.set(ux.x, ux.y).normalize(); }
  // тени: окно вокруг точки фокуса
  const fc = cam.focus; const span = clamp(cam.fd * 0.9, 14, 140);
  key.target.position.copy(fc); key.position.copy(fc).addScaledVector(ldir, 260);
  if (jitter && N > 1) key.position.add(new V3(Math.cos(k * 2.4) * 2.5, 0, Math.sin(k * 2.4) * 2.5).multiplyScalar(Math.sqrt((k + 0.5) / N)));
  const sc = key.shadow.camera; sc.left = -span; sc.right = span; sc.top = span; sc.bottom = -span; sc.updateProjectionMatrix();
  mFinal.uniforms.uFlash.value = (0.9 * Math.exp(-Math.max(0, t - T_IMPACT) * 9) * (t >= T_IMPACT ? 1 : 0) * S.impact + 0.7 * Math.exp(-igT * 6) * ig * S.ignite);
  return c;
}
setTime.lastSink = true;

function heatHaze(t) {   // где на экране горячий воздух над искрой
  const p = SPK.pos.clone().project(camera), d = camera.position.distanceTo(SPK.pos);
  const r = SPARK_R / (Math.max(d, 0.3) * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))) * 0.5;
  const on = SPK.vis * (p.z < 1 ? 1 : 0) * (t > 7.05 && t < 48.1 ? 1 : 0) * (1 - sstep(0.18, 0.35, r));
  mFinal.uniforms.uHz.value.set(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5, Math.max(r, 0.004));
  mFinal.uniforms.uHeat.value = on * S.heat; mFinal.uniforms.uHT.value = warpLookup(t);
}
function renderFrame(n) {
  const N = Math.max(1, QUALITY | 0); const shutter = 0.5 * Math.min(1, N / 24);
  renderer.setRenderTarget(rtAcc); renderer.setClearColor(0x000000, 1); renderer.clear(true, false, false);
  for (let k = 0; k < N; k++) {
    const t = (n + shutter * (k + 0.5) / N) / (FPS * SLOWK);
    setTime(t, k, N, true);
    renderer.setRenderTarget(rtScene); renderer.setClearColor(0x000000, 1); renderer.clear(true, true, false);
    renderer.render(scene, camera);
    if (k === (N >> 1)) heatHaze(t);
    if (overlay.children.some(o => o.visible && o.isGroup)) { renderer.clearDepth(); renderer.render(overlay, camera); }   /* надписи поверх сцены */
    mAcc.uniforms.tSrc.value = rtScene.texture; mAcc.uniforms.uW.value = 1 / N; pass(mAcc, rtAcc);
  }
  mPre.uniforms.tSrc.value = rtAcc.texture; mPre.uniforms.uTex.value.set(1 / CW, 1 / CH); pass(mPre, bl[0].d);
  for (let i = 1; i < bl.length; i++) { mDown.uniforms.tSrc.value = bl[i - 1].d.texture; mDown.uniforms.uTex.value.set(1 / bl[i - 1].w, 1 / bl[i - 1].h); pass(mDown, bl[i].d); }
  for (let i = bl.length - 2; i >= 0; i--) { mUp.uniforms.tLow.value = (i === bl.length - 2 ? bl[i + 1].d : bl[i + 1].u).texture; mUp.uniforms.tCur.value = bl[i].d.texture; mUp.uniforms.uTex.value.set(1 / bl[i + 1].w, 1 / bl[i + 1].h); pass(mUp, bl[i].u); }
  const t = n / (FPS * SLOWK);
  mFinal.uniforms.uExp.value = S.exposure * lerp(1.0, 1.05, sstep(52.6, 54.8, t));
  mFinal.uniforms.uBloom.value = 0.11 * S.bloom * (1 - 0.8 * s5(53.0, 54.4, t)); mFinal.uniforms.uStreak.value = 0.4 * S.flare * (1 - s5(52.6, 53.6, t)); mFinal.uniforms.uVig.value = 0.24 * S.vignette; mFinal.uniforms.uGrain.value = 0.032 * S.grain; mFinal.uniforms.uSeed.value = (n % 97) + 0.37;
  pass(mFinal, null);
}
function aimCamera(n) { setTime(n / (FPS * SLOWK), 0, 1, false); }
// Все шейдеры и текстуры — при загрузке. Иначе предмет, впервые попавший в кадр (искра, удар, ворота, надписи, финал),
// на долю секунды останавливает просмотр, пока видеокарта собирает его шейдер. Кадры прогрева крошечные, на картинку не влияют.
async function warmUp() {
  const k0 = CW / RW, q0 = QUALITY; QUALITY = 1; setRenderScale(160 / RH);
  renderer.setRenderTarget(rtScene);   // тот же вариант шейдеров, что при настоящей отрисовке (в буфер кадра)
  try { await renderer.compileAsync(scene, camera); await renderer.compileAsync(overlay, camera); }   // видеокарта собирает шейдеры параллельно
  catch (e) { renderer.compile(scene, camera); renderer.compile(overlay, camera); }
  renderer.setRenderTarget(null);
  for (const t of [0.5, 3, 6, 7.3, 8.05, 8.3, 9.5, 11, 13, 14.4, 18.5, 21.7, 24, 27, 30, 34, 38, 40, 44, 46, 47.6, 47.8, 48.1, 48.6, 49.5, 51, 52.6, 53.5, 54.3, 55, 57.5])
    renderFrame(Math.round(t * FPS * SLOWK));
  QUALITY = q0; setRenderScale(k0);
}

// ---------------------------------------------------------------- панель
const sceneKnobs = [
  { name: 'Яркость кадра', type: 'range', min: 0.4, max: 2, step: 0.02, get: () => S.exposure, set: v => { S.exposure = v; } },
  { name: 'Размытие фона', type: 'range', min: 0, max: 2.5, step: 0.05, get: () => S.aperture, set: v => { S.aperture = v; } },
  { name: 'Свечение бликов', type: 'range', min: 0, max: 3, step: 0.05, get: () => S.bloom, set: v => { S.bloom = v; } },
  { name: 'Блик объектива', type: 'range', min: 0, max: 3, step: 0.05, get: () => S.flare, set: v => { S.flare = v; } },
  { name: 'Дрожание воздуха у искры', type: 'range', min: 0, max: 3, step: 0.05, get: () => S.heat, set: v => { S.heat = v; } },
  { name: 'Виньетка', type: 'range', min: 0, max: 2.5, step: 0.05, get: () => S.vignette, set: v => { S.vignette = v; } },
  { name: 'Зерно', type: 'range', min: 0, max: 3, step: 0.05, get: () => S.grain, set: v => { S.grain = v; } },
  { name: 'Лунный свет', type: 'range', min: 0, max: 2.5, step: 0.05, get: () => S.moon, set: v => { S.moon = v; } },
  { name: 'Огни окон', type: 'range', min: 0, max: 2.5, step: 0.05, get: () => S.windows, set: v => { S.windows = v; } },
  { name: 'Яркость искры', type: 'range', min: 0.2, max: 2.5, step: 0.05, get: () => S.spark, set: v => { S.spark = v; } },
  { name: 'Дымка', type: 'range', min: 0, max: 2.5, step: 0.05, get: () => S.haze, set: v => { S.haze = v; } },
  { name: 'Люди-огоньки', type: 'range', min: 0, max: 2, step: 0.05, get: () => S.crowd, set: v => { S.crowd = v; } },
];
const shots = [
  { name: 'Сцена 1: открыто, но пусто', from: 0, to: 227, knobs: [{ name: 'Неон вывески', type: 'range', min: 0, max: 2.5, step: 0.05, get: () => S.neon, set: v => { S.neon = v; } }] },
  { name: 'Сцена 2: искра', from: 228, to: 371, knobs: [{ name: 'Сила удара', type: 'range', min: 0, max: 2, step: 0.05, get: () => S.impact, set: v => { S.impact = v; } }] },
  { name: 'Сцена 3: проспект', from: 372, to: 689, knobs: [{ name: 'Свет ворот', type: 'range', min: 0, max: 2.5, step: 0.05, get: () => S.gates, set: v => { S.gates = v; } }] },
  { name: 'Сцена 4: разворот', from: 690, to: 809, knobs: [] },
  { name: 'Сцена 5: город просыпается', from: 810, to: 1109, knobs: [] },
  { name: 'Сцена 6: к вам', from: 1110, to: 1439, knobs: [] },
  { name: 'Сцена 7: центр спроса', from: 1440, to: 1589, knobs: [{ name: 'Вспышка павильона', type: 'range', min: 0, max: 2, step: 0.05, get: () => S.ignite, set: v => { S.ignite = v; } }] },
  { name: 'Сцена 8: talab', from: 1590, to: 1799, knobs: [{ name: 'Яркость логотипа', type: 'range', min: 0, max: 1.6, step: 0.05, get: () => S.logo, set: v => { S.logo = v; } }] },
];

// ---------------------------------------------------------------- проверки: камера не входит внутрь предметов
function insideBox(p, b, m) { const dx = p.x - b.x, dz = p.z - b.z, c = Math.cos(b.rot), s = Math.sin(b.rot); const lx = dx * c - dz * s, lz = dx * s + dz * c; return Math.abs(lx) < b.w / 2 + m && Math.abs(lz) < b.d / 2 + m && p.y < b.h + SIDEW + m; }
function segHitsBox(a, bpt, b) { // отрезок a→bpt против коробки дома (в плоскости дома)
  for (let i = 1; i < 12; i++) { const p = a.clone().lerp(bpt, i / 12); if (insideBox(p, b, -0.05)) return true; } return false; }
function collide(t) {
  const c = camAt(t); const p = c.pos; const hits = [];
  if (p.y < 0.5) hits.push('low');
  for (const b of bld) if (!b.drop && b.sinkT > t && insideBox(p, b, 0.35)) { hits.push('bld'); break; }
  if (Math.hypot(p.x, p.z) < 7.2 && p.y < 11) hits.push('pav');
  if (Math.hypot(p.x - TVP[0], p.z - TVP[1]) < 3.9 && p.y < 50) hits.push('tv');
  for (const [x, z] of [[-29, -29], [29, -29]]) if (Math.hypot(p.x - x, p.z - z) < CAP_ISL + 0.3 && p.y < 11) hits.push('monument');
  for (const tr of trees) if (!tr.hide && Math.hypot(p.x - tr.x, p.z - tr.z) < tr.r + 0.35 && p.y < tr.h + tr.r * 2 + 0.4) { hits.push('tree'); break; }
  let occl = 0; const look = c.look; for (const b of bld) if (!b.drop && b.sinkT > t && segHitsBox(p, look, b)) { occl = 1; break; }
  if (occl) hits.push('blocked');
  return hits;
}
// высота дома, при которой отрезок a→q проходит над его крышей (Infinity — отрезок не идёт над домом)
function segClearH(a, q, b) { let lo = Infinity; const c = Math.cos(b.rot), s = Math.sin(b.rot);
  for (let i = 1; i < 32; i++) { const k = i / 32, x = a.x + (q.x - a.x) * k - b.x, z = a.z + (q.z - a.z) * k - b.z, lx = x * c - z * s, lz = x * s + z * c;
    if (Math.abs(lx) < b.w / 2 + 0.05 && Math.abs(lz) < b.d / 2 + 0.05) lo = Math.min(lo, a.y + (q.y - a.y) * k - SIDEW - 0.3); }
  return lo; }
// ни один дом не заслоняет искру и то, куда смотрит камера: дом понижается до линии взгляда (не ниже 1,6), иначе убирается;
// новый дом на пути самой камеры убирается. 15 проверок в секунду — одинаково при 30 и 60 к/с.
function clearSight() {
  const tmp = SparkTmp(); let dropped = 0, lowered = 0;
  for (let i = 0; i <= DUR * 15; i++) {
    const t = i / 15, c = camAt(t), p = c.pos, sp = t >= 7.05 && t < 48.1 ? sparkState(t, tmp, false).pos : null;
    for (const b of bld) { if (b.drop || b.sinkT <= t) continue;
      if (b.infill && insideBox(p, b, 0.6)) { b.drop = true; dropped++; continue; }
      const lim = Math.min(segClearH(p, c.look, b), sp ? segClearH(p, sp, b) : Infinity);
      if (lim < b.h) { if (lim >= 1.6) { b.h = lim; lowered++; } else { b.drop = true; dropped++; } } }
  }
  for (const [mesh, list] of [[meshWhite, bWhite], [meshGlass, bGlass]]) { const a = mesh.geometry.attributes.aSize; list.forEach((b, i) => a.setXYZ(i, b.w, b.h, b.d)); a.needsUpdate = true; }   // окна по новой высоте
  log('sightlines: lowered', lowered, 'dropped', dropped);
}
function scanCollisions(step = 1) { const out = []; for (let f = 0; f < FRAMES; f += step) { const h = collide(f / (FPS * SLOWK)); if (h.length) out.push([f, h.join('+')]); } return out; }

async function init() {
  await loadFonts();
  setupTexts(); prepBursts();
  clearSight(); setBuildingMatrices(0); setWalkMatrices(0); setTreeMatrices(0);
  window.vizaviScene = {
    title: 'talab — город спроса', fps: FPS, frames: FRAMES, width: RW, height: RH, canvas: renderer.domElement,
    three: THREE, scene, camera, renderFrame, setQuality: (sub) => { QUALITY = sub; }, aimCamera, sceneKnobs, shots,
    setRenderScale, renderScale: () => CW / RW,   // доля полного размера, в которой рисуется кадр (width/height — всегда полный размер)
    audio: window.__AUDIO || [], saveQuality: window.__SAVEQ || 32,
    debug: { setTime, camAt, SP, sparkS, S, bld, texts, collide, scanCollisions, DBG, E: [E.x, E.z], ENT, trees, crowd: CROWD, lamps, followers, roadSD, walkersN: walkers.length, renderer, pplKind,
      chaseAt: (i, t) => { const sp = SparkTmp(); sparkState(t, sp, false); const p = new V3(); chasePos(followers[i], t, p, sp); return [p.x, p.z]; },
      readAcc: (x, y) => { const b = new Uint16Array(4); renderer.readRenderTargetPixels(rtAcc, x, RH - 1 - y, 1, 1, b); return Array.from(b).map(v => THREE.DataUtils.fromHalfFloat(v)); },
      fog: () => scene.fog.density, logo: () => U.uLogo.value,
      peopleNear: R => { let n = 0; const m = new THREE.Matrix4(), p = new V3(), q = new THREE.Quaternion(), sc = new V3(); for (let i = 0; i < people.count; i++) { people.getMatrixAt(i, m); m.decompose(p, q, sc); if (sc.x > 0.05 && Math.hypot(p.x, p.z) < R) n++; } return n; } },
  };
  if (window.__WARM) { const a = performance.now(); await warmUp(); log('warm-up', Math.round(performance.now() - a), 'ms, shaders', renderer.info.programs.length);   // только собранные страницы; рендер MP4 (dev.html) — как раньше
    QUALITY = 1; }   // первый кадр — черновой: панель и страница просмотра сразу рисуют свой, а 24 подкадра в 4K лишь задерживали открытие
  renderFrame(0);
  window.sceneReady = true; log('ready');
}
init().catch(e => { console.error('[scene] init failed', e); });
