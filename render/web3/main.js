// 中国矿业大学南湖校区 · 3D 沙盘导览 v3 —— 按帧号确定性渲染
import * as THREE from 'three';
import { EffectComposer } from './lib/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from './lib/jsm/postprocessing/RenderPass.js';
import { GTAOPass } from './lib/jsm/postprocessing/GTAOPass.js';
import { OutputPass } from './lib/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from './lib/jsm/postprocessing/ShaderPass.js';
import { buildWorld, openRing } from './world.js';

const qs = new URLSearchParams(location.search);
const aerial = qs.has('aerial');
const W = aerial ? 3200 : 1920, H = aerial ? 1800 : 1080;
const FPS = +(qs.get('fps') || 60);
const hud = document.getElementById('hud'), ctx = hud.getContext('2d');
if (aerial) {
  const gl = document.getElementById('gl');
  gl.style.width = `${W}px`;
  gl.style.height = `${H}px`;
  hud.style.display = 'none';
}

const F_ZH = '"MiSans VF", sans-serif', F_DISP = '"Smiley", "MiSans VF", sans-serif', F_EN = '"Grotesk", "MiSans VF", sans-serif', F_MONO = '"JBMono", monospace';
const C = { paper: '#F1EDE4', ink: '#1C2431', sub: '#6E7380', faint: '#B9B4A8', accent: '#E5533C' };


// ---------- 时间轴：7 站，校门站含南门→北门，食堂站含桃苑→1818 ----------
const T0 = 6.0;

const LAT0 = 34.2155, LON0 = 117.1390, KX = 111320 * Math.cos(LAT0 * Math.PI / 180), KY = 110574;
const toLocal = ([la, lo]) => [(lo - LON0) * KX, (LAT0 - la) * KY];
const toLL = ([x, y]) => [LAT0 - y / KY, LON0 + x / KX];
// world.js 使用的 5 个锚点（南门、不显山、体育馆、图书馆、1818），位置由 world 修正
const SPOTS = [[34.20866, 117.13412], [34.21120, 117.13930], [34.22125, 117.13749], [34.21585, 117.13870], [34.21473, 117.13342]]
  .map(ll => ({ ll, p: toLocal(ll), top: 20 }));
const TG = {
  south: { zh: '南门', en: 'SOUTH GATE', gate: 0, hold: 2.4, road: '矿大南路', note: '红柱灰瓦的仿古门楼，正对矿大南路',
    cap: ['从南门出发，走进南湖。', 'The traditional South Gate on Kuangda South Road.'] },
  gov: { zh: '校园总览', en: 'OVERVIEW', ov: true, hold: 1.4,
    cap: ['一南一北，两座校门之间就是整个南湖。', 'South to north — the whole campus in between.'] },
  north: { zh: '北门', en: 'NORTH GATE', gate: 1, hold: 2.4, road: '南三环快速路', note: '石材大门与日晷广场，背靠南三环',
    cap: ['北门，石门与日晷。', 'The North Gate and its sundial plaza.'] },
  gym: { zh: '体育馆', en: 'GYMNASIUM', cam: { az: -0.30, el: 0.60, d: 470 },
    desc: ['校园北侧的运动中心，紧邻体育学院，', '南湖运动场与游泳馆就在旁边。'],
    tags: ['体育学院', '南湖运动场', '游泳馆'], cap: ['汗水与欢呼，都留在这里。', 'Where every cheer echoes.'] },
  taoyuan: { zh: '桃苑餐厅', en: 'TAOYUAN CANTEEN', cam: { az: 0.45, el: 0.50, d: 330 },
    desc: ['米色外墙的老牌食堂，大台阶直通二楼，', '一楼还有桃苑食集，宿舍出门几步就到。'],
    tags: ['一食堂', '桃苑食集', '麦当劳'], cap: ['桃苑餐厅，离宿舍最近的一顿饭。', 'Taoyuan Canteen, right by the dorms.'] },
  f1818: { zh: '1818美食广场', en: 'FOOD PLAZA 1818', cam: { az: 1.18, el: 0.40, d: 360 },
    desc: ['三大食堂里最大的一个，', '全国各地的名吃饮品，在这里一站吃遍。'],
    tags: ['喜茶', '霸王茶姬', '瑞幸', '塔斯汀', '肯德基'], cap: ['饿了？就去 1818。', 'The biggest canteen on campus.'] },
  dorm: { zh: '宿舍区', en: 'DORMITORIES', cam: { az: 1.45, el: 0.62, d: 860 }, ax: 650,
    desc: ['杏苑、松苑、竹苑、梅苑、兰苑，', '沿校园西侧一字排开，离食堂和教学楼都近。'],
    tags: ['杏苑', '松苑', '竹苑', '梅苑', '兰苑'], cap: ['五个苑，一个家。', 'Five courtyards, one home.'] },
  buxian: { zh: '不显山', en: 'BUXIAN HILL', cam: { az: 0.55, el: 0.60, d: 440 },
    desc: ['校园南部的一片缓坡花海，', '山顶是同功亭，花开时层层叠叠。'],
    tags: ['花海', '同功亭', '励志园'], cap: ['不显山，藏着一整片花海。', 'A hidden hill of blossoms.'] },
  boxue: { zh: '博学楼', en: 'BOXUE HALLS', cam: { az: 0.30, el: 0.62, d: 560 },
    desc: ['博学楼 1–5 号楼组成的公共教学区，', '大部分公共课都在这里上。'],
    tags: ['博学楼', '镜湖大讲堂', '月季园'], cap: ['上课，就在博学楼。', 'Where most lectures happen.'] },
  library: { zh: '图书馆&镜湖', en: 'LIBRARY & MIRROR LAKE', cam: { az: 1.30, el: 0.50, d: 460 },
    desc: ['图书馆临湖而建，楼影倒映在镜湖之上；', '湖南岸的海天广场适合傍晚散步。'],
    tags: ['镜湖', '海天广场', '国旗广场'], cap: ['湖光与书页，一起翻动。', 'Pages and ripples, side by side.'] },
};
for (const k in TG) TG[k].key = k;
const TOUR = [
  { zh: '校门', subs: ['south', 'gov', 'north'] }, { zh: '体育馆', subs: ['gym'] }, { zh: '食堂', subs: ['taoyuan', 'f1818'] },
  { zh: '宿舍', subs: ['dorm'] }, { zh: '不显山', subs: ['buxian'] }, { zh: '博学楼', subs: ['boxue'] }, { zh: '图书馆&镜湖', subs: ['library'] },
];
const NST = TOUR.length;
// 每个景点：飞入 → 停留（介绍卡）→ 圆形转场收拢 → 纯纸色空镜（插入实拍视频的剪辑点）→ 下一段圆形展开
const FLY = 1.3, HOLD_T = 2.8, IRIS = 0.55, IRIS_IN = 0.5, GAP = 0.3, OUTRO = 3.2;
const SEGS = []; let OUT = T0;
const addSeg = (kind, key, si, j, dt, ex = {}) => { SEGS.push({ kind, key, si, j, t0: OUT, t1: OUT + dt, ...ex }); OUT += dt; };
TOUR.forEach((st, si) => st.subs.forEach((key, j) => {
  const T = TG[key];
  addSeg('fly', key, si, j, key === 'f1818' ? 1.0 : (key === 'gov' || key === 'north') ? 1.4 : FLY);
  addSeg('hold', key, si, j, T.hold || HOLD_T, { cut: !T.ov });
  if (!T.ov) addSeg('gap', key, si, j, GAP);
}));
const TOTAL = OUT + OUTRO;
const CUTS = SEGS.filter(s => s.kind === 'gap').map(s => ({ t: +(s.t0 + GAP / 2).toFixed(4), after: TG[s.key].zh }));
window.CUTS = CUTS; window.TOTAL = TOTAL;
const ORDER = SEGS.filter(s => s.kind === 'hold' && !TG[s.key].ov).map(s => s.key);
const holdSeg = key => SEGS.find(s => s.kind === 'hold' && s.key === key);
const segAt = t => (t < T0 || t >= OUT) ? null : SEGS.find(s => t >= s.t0 && t < s.t1);
const stopStart = si => SEGS.find(s => s.si === si).t0;
const stopOf = key => TOUR.findIndex(st => st.subs.includes(key));
let LEGS = [];   // ORDER[i-1] → ORDER[i] 的步行距离

const LABELS = [
  ['镜湖', 34.21560, 117.14000, 1], ['计算机学院', 34.21827, 117.14092, 0], ['体育学院', 34.22052, 117.13692, 0],
  ['博物馆', 34.21956, 117.14370, 0], ['管理学院', 34.21642, 117.14203, 0], ['化工学院', 34.21757, 117.14467, 0],
  ['镜湖讲堂', 34.21268, 117.13700, 0],
  ['南湖运动场', 34.22078, 117.13985, 0], ['国旗广场', 0, 0, 0], ['青春广场', 0, 0, 0], ['月季园', 0, 0, 0], ['海淀亭', 0, 0, 0], ['矿大鹿苑', 0, 0, 0], ['行健楼', 0, 0, 0],
  ['龙泉湖', 34.21575, 117.15883, 1], ['小南湖', 34.22950, 117.14900, 1], ['泉山森林公园', 34.20900, 117.15600, 2],
  ['拉犁山', 34.21900, 117.12300, 2], ['南三环快速路', 34.22420, 117.13000, 3], ['大学路', 34.20900, 117.14800, 3],
].map(([n, la, lo, k]) => ({ n, p: toLocal([la, lo]), k }));

// ---------- 工具 ----------
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, k) => a + (b - a) * k;
const ss = (a, b, x) => { const k = clamp((x - a) / (b - a)); return k * k * (3 - 2 * k); };
const eio = k => (k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const eoc = k => 1 - Math.pow(1 - k, 3);
const eob = k => { const c = 1.7; return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };
const pad2 = n => String(n).padStart(2, '0');
function text(str, x, y, o) {
  ctx.font = o.font; ctx.globalAlpha = o.alpha ?? 1; ctx.textAlign = o.align || 'left'; ctx.textBaseline = o.base || 'alphabetic'; ctx.letterSpacing = (o.ls || 0) + 'px';
  if (o.halo) { ctx.lineWidth = o.halo; ctx.strokeStyle = o.haloColor || 'rgba(247,244,238,0.92)'; ctx.lineJoin = 'round'; ctx.strokeText(str, x, y); }
  ctx.fillStyle = o.color || C.ink; ctx.fillText(str, x, y); ctx.letterSpacing = '0px'; ctx.globalAlpha = 1;
}
function measure(str, font, ls = 0) { ctx.font = font; ctx.letterSpacing = ls + 'px'; const w = ctx.measureText(str).width; ctx.letterSpacing = '0px'; return w; }
function rrect(x, y, w, h, r) { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); }
function typeText(str, x, y, o, k) { const n = Math.floor(str.length * clamp(k) + 1e-4); if (n > 0) text(str.slice(0, n), x, y, o); }
function pathPts(p, close) { ctx.beginPath(); p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); if (close) ctx.closePath(); }

// ---------- 3D ----------
const renderer = new THREE.WebGLRenderer({ canvas: document.getElementById('gl'), antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(1); renderer.setSize(W, H, false);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.0;
const camera = new THREE.PerspectiveCamera(30, W / H, 10, 30000);
const SUN = new THREE.Vector3(-0.55, 0.52, 0.65).normalize();
let world, composer, gtao, tilt, grade, sun, ROUTES = [], ROUTE_LEN = [], CAMPUS;

const TiltShader = {
  uniforms: { tDiffuse: { value: null }, focus: { value: 0.55 }, band: { value: 0.12 }, amount: { value: 9 }, res: { value: new THREE.Vector2(W, H) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float focus, band, amount; uniform vec2 res; varying vec2 vUv;
    void main(){ float d = abs(vUv.y - focus); float r = amount * smoothstep(band, band + 0.4, d);
      vec4 c = texture2D(tDiffuse, vUv); if (r < 0.35) { gl_FragColor = c; return; }
      vec4 acc = vec4(0.);
      for (int i = 0; i < 36; i++) { float fi = float(i); float a = fi * 2.39996; float rr = sqrt((fi + 0.5) / 36.) * r; acc += texture2D(tDiffuse, vUv + vec2(cos(a), sin(a)) * rr / res); }
      gl_FragColor = acc / 36.; }`,
};
const GradeShader = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 },
    grain: { value: aerial ? 0.003 : 0.018 }, vignette: { value: aerial ? 0.14 : 0.5 },
    saturation: { value: aerial ? 1.02 : 1.16 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time, grain, vignette, saturation; varying vec2 vUv;
    void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb;
      c *= vec3(1.01, 1.0, 0.985);
      float l = dot(c, vec3(0.299, 0.587, 0.114)); c = mix(vec3(l), c, saturation);
      c = (c - 0.5) * 1.07 + 0.5;
      vec2 q = vUv - 0.5; c *= 1.0 - dot(q * vec2(1.0, 0.9), q) * vignette;
      float n = fract(sin(dot(vUv * vec2(1920., 1080.) + time * 7.13, vec2(12.9898, 78.233))) * 43758.5453);
      c += (n - 0.5) * grain;
      gl_FragColor = vec4(c, 1.); }`,
};


// ---------- 镜头 ----------
// 相机：目标点 (x,y)，距离 d，仰角 el，方位 az（0 = 从南往北看），屏幕锚点 (ax, ay)
const OV = { x: 120, y: 60, d: 2150, el: 0.80, az: 0.32, ax: 1120, ay: 590 };
const AERIAL_CAM = { x: 70, y: 60, d: 2530, el: 1.0, az: 0.84, ax: W / 2 - 55, ay: H / 2 };
const OV_END = { x: 40, y: 80, d: 2500, el: 0.88, az: -0.12, ax: 1100, ay: 560 };
const OV_GATE = { x: 20, y: 80, d: 2350, el: 0.88, az: 0.25, ax: 960, ay: 560 };
function mixCam(a, b, k, lift) {
  const e = eio(k), o = {};
  for (const key of ['x', 'y', 'el', 'ax', 'ay']) o[key] = lerp(a[key], b[key], e);
  let da = b.az - a.az; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
  o.az = a.az + da * e;
  o.d = Math.exp(lerp(Math.log(a.d), Math.log(b.d), e)) * (1 + lift * Math.sin(Math.PI * e));
  o.el += 0.15 * lift * Math.sin(Math.PI * e);
  return o;
}
function tgCam(key, u) {
  const g = TG[key];
  if (g.ov) return { ...OV_GATE, az: OV_GATE.az - 0.08 * u, d: OV_GATE.d * (1 - 0.03 * u) };
  if (g.gate !== undefined) {
    const G = world.gates[g.gate];
    return { x: G.p[0], y: G.p[1], d: 270 * (1 - 0.06 * u), el: 0.47 + 0.03 * u, az: Math.atan2(G.out[0], G.out[1]) + [0.55, 0.5][g.gate] + 0.1 * u, ax: 700, ay: 610 };
  }
  const c = g.cam;
  return { x: g.p[0], y: g.p[1], d: c.d * (1 - 0.07 * u), el: c.el + 0.03 * u, az: c.az + 0.14 * u, ax: g.ax || 740, ay: 610 };
}
function gTravel(a, b, k, sA, sB, lift) {   // 沿校界移动
  const e = eio(k), hp = bndAt(lerp(sA, sB, e)), pa = bndAt(sA), pb = bndAt(sB);
  const o = { x: hp[0] + lerp(a.x - pa[0], b.x - pb[0], e), y: hp[1] + lerp(a.y - pa[1], b.y - pb[1], e) };
  for (const key of ['el', 'ax', 'ay']) o[key] = lerp(a[key], b[key], e);
  let da = b.az - a.az; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
  o.az = a.az + da * e;
  o.d = Math.exp(lerp(Math.log(a.d), Math.log(b.d), e)) * (1 + lift * Math.sin(Math.PI * e));
  o.el += 0.22 * Math.sin(Math.PI * e) * Math.min(1, lift);
  return o;
}
function camAt(t) {
  if (t < 4.9) { // 穿云下降
    const k = ss(2.2, 4.9, t), e = 1 - Math.pow(1 - k, 2.2);
    return { x: OV.x, y: OV.y, d: Math.exp(lerp(Math.log(6800), Math.log(OV.d), e)), el: lerp(1.38, OV.el, e), az: lerp(1.2, OV.az, e), ax: lerp(960, OV.ax, e), ay: lerp(540, OV.ay, e) };
  }
  if (t < T0) { const k = (t - 4.9) / (T0 - 4.9); return { ...OV, az: OV.az - 0.12 * k, d: OV.d * (1 - 0.06 * k) }; }
  if (t >= OUT) {
    const c = mixCam(tgCam(ORDER[ORDER.length - 1], 1), OV_END, clamp((t - OUT) / 1.9), 0);
    if (t > OUT + 1.9) c.az -= (t - OUT - 1.9) * 0.03;
    return c;
  }
  const s = segAt(t), u = (t - s.t0) / (s.t1 - s.t0), idx = SEGS.indexOf(s);
  if (s.kind === 'hold') return tgCam(s.key, u);
  if (s.kind === 'gap') return tgCam(s.key, 1);
  let pk = null; for (let q = idx - 1; q >= 0; q--) if (SEGS[q].kind === 'hold') { pk = SEGS[q].key; break; }
  const from = pk ? tgCam(pk, 1) : camAt(T0 - 1e-6);
  const lift = !pk || TG[s.key].ov || TG[pk].ov ? 0 : (s.j > 0 ? 0.3 : 0.85);
  return mixCam(from, tgCam(s.key, 0), u, lift);
}

let CAM;
const tmpV = new THREE.Vector3();
function applyCam(c) {
  CAM = c;
  const ty = world.H(c.x, c.y), ce = Math.cos(c.el);
  camera.position.set(c.x + c.d * ce * Math.sin(c.az), ty + c.d * Math.sin(c.el), c.y + c.d * ce * Math.cos(c.az));
  camera.up.set(0, 1, 0); camera.lookAt(c.x, ty, c.y);
  camera.near = Math.max(3, c.d * 0.08); camera.far = c.d * 6 + 9000;
  camera.setViewOffset(W, H, W / 2 - c.ax, H / 2 - c.ay, W, H);
  camera.updateProjectionMatrix(); camera.updateMatrixWorld();
  // 阴影相机跟随目标
  const half = clamp(c.d * 0.75, 280, 2400);
  sun.position.set(c.x + SUN.x * 4000, ty + SUN.y * 4000, c.y + SUN.z * 4000); sun.target.position.set(c.x, ty, c.y); sun.target.updateMatrixWorld();
  const sc = sun.shadow.camera; sc.left = -half; sc.right = half; sc.top = half; sc.bottom = -half; sc.near = 100; sc.far = 9000; sc.updateProjectionMatrix();
  sun.shadow.bias = -0.00012 * (half / 400); sun.shadow.normalBias = 0.6 * (half / 400);
}
function proj(x, y, z = 0) {
  tmpV.set(x, z, y).project(camera);
  return [(tmpV.x + 1) / 2 * W, (1 - tmpV.y) / 2 * H, tmpV.z];
}
const mpp = () => 2 * CAM.d * Math.tan(15 * Math.PI / 180) / H; // 目标处每像素米数

// ---------- 地球（HUD 层）----------
let LAND_DOTS;
function topoRings(topo, geom) {
  const [sx, sy] = topo.transform.scale, [tx, ty] = topo.transform.translate;
  if (!topo._arcs) topo._arcs = topo.arcs.map(a => { let x = 0, y = 0; return a.map(([dx, dy]) => { x += dx; y += dy; return [x * sx + tx, y * sy + ty]; }); });
  const ring = idx => idx.flatMap(i => (i >= 0 ? topo._arcs[i] : topo._arcs[~i].slice().reverse()));
  if (geom.type === 'Polygon') return geom.arcs.map(ring);
  if (geom.type === 'MultiPolygon') return geom.arcs.flatMap(p => p.map(ring));
  return [];
}
function buildGlobeDots(land, countries) {
  const w = 2048, h = 1024, cvs = document.createElement('canvas'); cvs.width = w; cvs.height = h;
  const c = cvs.getContext('2d', { willReadFrequently: true });
  const fillRings = (rings, col) => { c.fillStyle = col; c.beginPath(); for (const r of rings) r.forEach(([lo, la], i) => { const x = (lo + 180) / 360 * w, y = (90 - la) / 180 * h; i ? c.lineTo(x, y) : c.moveTo(x, y); }); c.fill('evenodd'); };
  for (const g of land.objects.land.geometries) fillRings(topoRings(land, g), '#f00');
  for (const g of countries.objects.countries.geometries.filter(g => g.id === '156' || g.id === '158')) fillRings(topoRings(countries, g), '#0f0');
  const px = c.getImageData(0, 0, w, h).data, N = 30000, dots = [], ga = Math.PI * (3 - Math.sqrt(5));
  for (let i = 0; i < N; i++) {
    const z = 1 - (2 * i + 1) / N, lat = Math.asin(z) * 180 / Math.PI, lon = ((i * ga) * 180 / Math.PI) % 360 - 180;
    const x = Math.min(w - 1, (lon + 180) / 360 * w | 0), y = Math.min(h - 1, (90 - lat) / 180 * h | 0), o = (y * w + x) * 4;
    if (px[o + 1] > 128) dots.push([lat, lon, 2]); else if (px[o] > 128) dots.push([lat, lon, 1]);
  }
  return dots;
}
function drawGlobe(t) {
  const out = ss(2.7, 3.6, t); if (out >= 1) return;
  const a = 1 - out, zoom = Math.pow(ss(2.3, 3.6, t), 2);
  const R = 340 * (0.92 + 0.08 * eoc(clamp(t / 2))) * (1 + 2.6 * zoom), cx = 960, cy = 560;
  const k = eio(clamp((t - 0.2) / 2.4));
  const lam0 = (117.14 - 95 * (1 - k)) * Math.PI / 180, phi0 = lerp(5, 34.21, k) * Math.PI / 180, sp = Math.sin(phi0), cp = Math.cos(phi0);
  const P = (lat, lon) => { const p = lat * Math.PI / 180, l = lon * Math.PI / 180 - lam0, cl = Math.cos(l), c = Math.cos(p); return [cx + R * c * Math.sin(l), cy - R * (cp * Math.sin(p) - sp * c * cl), sp * Math.sin(p) + cp * c * cl]; };
  ctx.save(); ctx.globalAlpha = a;
  ctx.fillStyle = C.paper; ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(28,36,49,0.06)'; ctx.lineWidth = 1; ctx.beginPath();
  for (let x = 0; x <= W; x += 60) { ctx.moveTo(x, 0); ctx.lineTo(x, H); } for (let y = 0; y <= H; y += 60) { ctx.moveTo(0, y); ctx.lineTo(W, y); } ctx.stroke();
  ctx.beginPath(); ctx.ellipse(cx + R * 0.06, cy + R * 1.08, R * 0.8, R * 0.08, 0, 0, 7); ctx.fillStyle = 'rgba(28,36,49,0.07)'; ctx.fill();
  const g = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.1, cx, cy, R); g.addColorStop(0, '#FBF9F4'); g.addColorStop(1, '#E3DDD0');
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.fillStyle = g; ctx.fill();
  ctx.save(); ctx.clip();
  ctx.strokeStyle = 'rgba(28,36,49,0.10)';
  const line = arr => { ctx.beginPath(); let pen = false; for (const [x, y, c] of arr) { if (c > 0) { pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true; } else pen = false; } ctx.stroke(); };
  for (let lon = -180; lon < 180; lon += 20) { const p = []; for (let lat = -90; lat <= 90; lat += 3) p.push(P(lat, lon)); line(p); }
  for (let lat = -60; lat <= 60; lat += 20) { const p = []; for (let lon = -180; lon <= 180; lon += 3) p.push(P(lat, lon)); line(p); }
  const dr = Math.min(2.4, Math.max(1.1, R / 240));
  for (const [lat, lon, kind] of LAND_DOTS) {
    const [x, y, c] = P(lat, lon); if (c <= 0 || x < -10 || x > W + 10 || y < -10 || y > H + 10) continue;
    ctx.fillStyle = kind === 2 ? `rgba(229,83,60,${0.35 + 0.65 * c})` : `rgba(28,36,49,${0.12 + 0.55 * c})`;
    ctx.beginPath(); ctx.arc(x, y, dr * (0.55 + 0.45 * c), 0, 7); ctx.fill();
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, 7); ctx.lineWidth = 1.5; ctx.strokeStyle = 'rgba(28,36,49,0.45)'; ctx.stroke();
  const pa = ss(1.5, 2.0, t) * (1 - ss(2.8, 3.2, t));
  if (pa > 0) {
    const [x, y] = P(34.21, 117.14);
    for (let r = 0; r < 2; r++) { const ph = ((t * 0.8 + r * 0.5) % 1); ctx.beginPath(); ctx.arc(x, y, 6 + 34 * ph, 0, 7); ctx.strokeStyle = `rgba(229,83,60,${0.7 * (1 - ph) * pa})`; ctx.lineWidth = 1.6; ctx.stroke(); }
    ctx.globalAlpha = pa * a; ctx.beginPath(); ctx.arc(x, y, 6, 0, 7); ctx.fillStyle = C.ink; ctx.fill();
    const lk = eoc(ss(1.8, 2.4, t)), lx = x + 150 * lk, ly = y - 110 * lk;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 60 * lk, ly); ctx.lineTo(lx, ly); ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5; ctx.stroke(); ctx.globalAlpha = a;
    const ta = ss(2.0, 2.4, t) * pa * a;
    text('徐州', lx + 14, ly + 12, { font: `48px ${F_DISP}`, color: C.ink, alpha: ta });
    text('XUZHOU · JIANGSU · CHINA', lx + 16, ly + 40, { font: `500 15px ${F_EN}`, color: C.sub, alpha: ta, ls: 3 });
    text('34.21°N  117.14°E', lx + 16, ly - 44, { font: `400 14px ${F_MONO}`, color: C.accent, alpha: ta, ls: 2 });
  }
  ctx.restore();
}

// ---------- HUD：地图层 ----------
function drawMapLabels(t, alpha) {
  if (alpha <= 0) return;
  const far = CAM.d > 1200;
  for (const L of LABELS) {
    if (!far && L.k >= 2) continue;
    if (far && L.k === 0) continue;
    const sg = segAt(t); if (sg && sg.kind === 'hold' && TG[sg.key].p && Math.hypot(L.p[0] - TG[sg.key].p[0], L.p[1] - TG[sg.key].p[1]) < 150) continue;
    const [x, y, z] = proj(L.p[0], L.p[1], world.H(L.p[0], L.p[1]) + (L.k === 0 ? 30 : 4));
    if (z > 1 || x < 60 || x > W - 60 || y < 150 || y > H - 140) continue;
    const a = alpha * (L.k === 3 ? 0.8 : 1);
    if (L.k === 1) text(L.n, x, y, { font: `600 16px ${F_ZH}`, color: '#2f6787', align: 'center', ls: 6, alpha: a, halo: 4, haloColor: 'rgba(225,238,244,0.85)' });
    else if (L.k === 2) text(L.n, x, y, { font: `600 17px ${F_ZH}`, color: '#45603a', align: 'center', ls: 8, alpha: a, halo: 4, haloColor: 'rgba(240,244,228,0.8)' });
    else if (L.k === 3) text(L.n, x, y, { font: `500 13px ${F_ZH}`, color: '#555a66', align: 'center', ls: 5, alpha: a, halo: 4 });
    else text(L.n, x, y, { font: `500 14px ${F_ZH}`, color: '#3c414c', align: 'center', ls: 1, alpha: a, halo: 4 });
  }
}

// ---------- 3D：景点地面光环 + 校界光带 ----------
let rings = [], BND = null;
function buildRings(scene) {
  for (let k = 0; k < 2; k++) {
    const n = 128, rg = new THREE.BufferGeometry(), idx = [];
    rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array((n + 1) * 2 * 3), 3));
    for (let i = 0; i < n; i++) { const v = i * 2; idx.push(v, v + 1, v + 2, v + 1, v + 3, v + 2); }
    rg.setIndex(idx);
    const rm = new THREE.Mesh(rg, new THREE.MeshBasicMaterial({ color: C.accent, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -24 }));
    rm.frustumCulled = false; rm.renderOrder = 4; scene.add(rm); rings.push(rm);
  }
}
function updateHalo(t) {
  const s = segAt(t), hw = clamp(3.2 * mpp(), 0.9, 4.5);
  rings.forEach((rm, r) => {
    rm.visible = false;
    if (!s || s.kind !== 'hold') return; const T = TG[s.key]; if (!T.R0) return;
    const u = t - s.t0, dur = s.t1 - s.t0, fade = 1 - ss(dur - 0.25, dur, u), drop = ss(0, 0.5, u);
    const ph = (u * 0.6 + r / 2) % 1, rad = T.R0 + 4 + 48 * ph, w = hw * 0.9;
    const pos = rm.geometry.attributes.position, n = pos.count / 2 - 1;
    for (let q = 0; q <= n; q++) {
      const a = q / n * Math.PI * 2, c = Math.cos(a), sn = Math.sin(a);
      for (const [o, rr] of [[0, rad - w], [1, rad + w]]) { const x = T.p[0] + c * rr, y = T.p[1] + sn * rr; pos.setXYZ(q * 2 + o, x, world.H(x, y) + 0.6, y); }
    }
    pos.needsUpdate = true;
    rm.material.opacity = 0.45 * (1 - ph) * fade * drop; rm.visible = true;
  });
}
function buildBoundary(scene) {
  // 平滑 → 加密到 3 m → 从南门开始，取到北门较短的一侧方向
  let r = world.boundary.map(p => p.slice());
  for (let it = 0; it < 2; it++) r = r.map((_, i) => { const s = [0, 0]; for (let k = -3; k <= 3; k++) { const q = r[(i + k + r.length) % r.length]; s[0] += q[0] / 7; s[1] += q[1] / 7; } return s; });
  const dense = [];
  for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.ceil(L / 3)); for (let k = 0; k < n; k++) dense.push([lerp(a[0], b[0], k / n), lerp(a[1], b[1], k / n)]); }
  const n = dense.length, near = p => { let bi = 0, bd = 1e18; dense.forEach((q, i) => { const d = (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2; if (d < bd) { bd = d; bi = i; } }); return bi; };
  const i0 = near(world.gates[0].p), iN = near(world.gates[1].p), fwd = (iN - i0 + n) % n <= n / 2;
  const pts = [], cum = [0];
  for (let k = 0; k <= n; k++) pts.push(dense[((fwd ? i0 + k : i0 - k) % n + n) % n]);
  for (let k = 1; k < pts.length; k++) cum.push(cum[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]));
  BND = { pts, cum, L: cum[cum.length - 1], sN: cum[fwd ? (iN - i0 + n) % n : (i0 - iN + n) % n] };
  const P = [], SIDE = [], PERP = [], DIST = [], IDX = [];
  pts.forEach((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let dx = b[0] - a[0], dy = b[1] - a[1]; const L = Math.hypot(dx, dy) || 1; dx /= L; dy /= L;
    const y = world.H(p[0], p[1]) + 0.9;
    for (const sd of [-1, 1]) { P.push(p[0], y, p[1]); SIDE.push(sd); PERP.push(-dy, dx); DIST.push(cum[i]); }
    if (i > 0) { const v = i * 2; IDX.push(v - 2, v - 1, v, v - 1, v + 1, v); }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('side', new THREE.Float32BufferAttribute(SIDE, 1));
  g.setAttribute('perp', new THREE.Float32BufferAttribute(PERP, 2)); g.setAttribute('dist', new THREE.Float32BufferAttribute(DIST, 1));
  g.setIndex(IDX); g.computeBoundingSphere(); g.boundingSphere.radius = 1e5;
  BND.mat = new THREE.ShaderMaterial({
    uniforms: { halfW: { value: 3 }, prog: { value: 0 }, op: { value: 1 }, colA: { value: new THREE.Color(C.accent) } },
    vertexShader: `attribute float side, dist; attribute vec2 perp; uniform float halfW; varying float vS, vD;
      void main(){ vS = side; vD = dist; vec3 p = position + vec3(perp.x, 0., perp.y) * side * halfW; gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }`,
    fragmentShader: `uniform float prog, op; uniform vec3 colA; varying float vS, vD;
      void main(){ if (vD > prog) discard; float e = abs(vS);
        float core = 1. - smoothstep(0.18, 0.26, e), body = 1. - smoothstep(0.42, 0.5, e), glow = (1. - smoothstep(0.5, 1., e)) * 0.45;
        float head = exp(-(prog - vD) / 18.);
        vec3 c = mix(colA, vec3(1.), core); c = mix(c, vec3(1., 0.86, 0.78), head * 0.6 * body);
        gl_FragColor = vec4(c, max(body, glow * (0.6 + 0.8 * head)) * op); }`,
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -24,
  });
  BND.mesh = new THREE.Mesh(g, BND.mat); BND.mesh.renderOrder = 5; BND.mesh.frustumCulled = false; scene.add(BND.mesh);
}
function bndAt(s) {
  const { pts, cum } = BND; s = clamp(s, 0, BND.L);
  let lo = 0, hi = cum.length - 1; while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= s) lo = mid; else hi = mid; }
  const k = cum[hi] > cum[lo] ? (s - cum[lo]) / (cum[hi] - cum[lo]) : 0;
  return [lerp(pts[lo][0], pts[hi][0], k), lerp(pts[lo][1], pts[hi][1], k)];
}
function bndState(t) {   // [描边进度, 透明度]
  const fg = SEGS.find(s => s.kind === 'fly' && s.key === 'gov'), hg = holdSeg('gov'), fn = SEGS.find(s => s.kind === 'fly' && s.key === 'north');
  if (t >= fg.t0 && t < fn.t1) { const k = clamp((t - fg.t0 - 0.2) / (hg.t1 - fg.t0 - 0.2)); return [BND.L * eio(k) + (k >= 1 ? 1e4 : 0), ss(fg.t0 + 0.2, fg.t0 + 0.7, t) * (1 - ss(fn.t0, fn.t0 + 0.7, t))]; }
  if (t >= OUT) { const k = clamp((t - OUT - 0.3) / 2.0); return [BND.L * eio(k) + (k >= 1 ? 1e4 : 0), ss(OUT + 0.3, OUT + 0.8, t)]; }
  return [0, 0];
}
// ---------- 转场：圆形收拢 / 展开（剪辑点为纯纸色空镜）----------
function irisAt(t) {
  const Rr = Math.hypot(W, H);
  if (t >= OUT) { const k = (t - OUT) / IRIS_IN; return k < 1 ? [Rr * eio(clamp(k)), W / 2, H / 2] : null; }
  const s = segAt(t); if (!s) return null;
  if (s.kind === 'gap') return [0, W / 2, H / 2];
  if (s.kind === 'hold' && s.cut && t > s.t1 - IRIS) return [Rr * (1 - eio((t - (s.t1 - IRIS)) / IRIS)), CAM.ax, CAM.ay];
  const idx = SEGS.indexOf(s);
  if (idx > 0 && SEGS[idx - 1].kind === 'gap' && t < s.t0 + IRIS_IN) return [Rr * eio((t - s.t0) / IRIS_IN), W / 2, H / 2];
  return null;
}
function drawIris(t) {
  const ir = irisAt(t); if (!ir) return;
  const [r, x, y] = ir;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1;
  ctx.beginPath(); ctx.rect(0, 0, W, H); if (r > 0.5) ctx.arc(x, y, r, 0, Math.PI * 2, true);
  ctx.fillStyle = C.paper; ctx.fill('evenodd');
  if (r > 4 && r < Math.hypot(W, H) * 0.97) {
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.strokeStyle = C.accent; ctx.lineWidth = 4; ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y, r + 12, 0, 7); ctx.strokeStyle = 'rgba(28,36,49,0.35)'; ctx.lineWidth = 1; ctx.stroke();
  }
  ctx.restore();
}
// ---------- HUD：地图上的标记 ----------
function drawMarkers(t) {
  const s = segAt(t);
  ORDER.forEach((key, idx) => {
    const T = TG[key], si = stopOf(key), hs = holdSeg(key);
    const appear = ss(4.4 + 0.12 * idx, 4.9 + 0.12 * idx, t); if (appear <= 0) return;
    if (t >= hs.t0 - 0.25 && t < hs.t1 && t < OUT) { if (T.gate !== undefined) drawSeal(t, key); else drawPin(t, key); return; }
    const visited = t >= hs.t0, base = world.H(T.p[0], T.p[1]);
    const [x, y, z] = proj(T.p[0], T.p[1], base + T.top + 6); if (z > 1) return;
    const [gx, gy] = proj(T.p[0], T.p[1], base + T.top);
    ctx.globalAlpha = appear; ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(x, y); ctx.strokeStyle = 'rgba(28,36,49,0.5)'; ctx.lineWidth = 1.2; ctx.stroke(); ctx.globalAlpha = 1;
    const r = 13 * eob(clamp(appear));
    ctx.beginPath(); ctx.arc(x, y - 10, r, 0, 7); ctx.fillStyle = visited ? C.accent : C.ink; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke();
    text(pad2(si + 1), x, y - 5.5, { font: `700 12px ${F_MONO}`, color: '#fff', align: 'center', alpha: appear });
    if (CAM.d > 1000) {
      const f = `600 15px ${F_ZH}`, w = measure(T.zh, f);
      rrect(x + 18, y - 24, w + 18, 28, 4); ctx.fillStyle = `rgba(255,255,255,${0.94 * appear})`; ctx.fill();
      text(T.zh, x + 27, y - 4.5, { font: f, color: C.ink, alpha: appear });
    }
  });
  // 宿舍：各苑名称
  if (s && s.kind === 'hold' && s.key === 'dorm' && TG.dorm.groups) TG.dorm.groups.forEach((g, i) => {
    const u = t - s.t0, a = ss(0.35 + i * 0.12, 0.7 + i * 0.12, u) * (1 - ss(s.t1 - s.t0 - 0.3, s.t1 - s.t0, u)); if (a <= 0) return;
    const [x, y, z] = proj(g.p[0], g.p[1], world.H(g.p[0], g.p[1]) + g.top + 2); if (z > 1) return;
    const f = `600 16px ${F_ZH}`, w = measure(g.n, f, 2) + 26;
    ctx.save(); ctx.globalAlpha = a; ctx.shadowColor = 'rgba(28,36,49,0.22)'; ctx.shadowBlur = 12; ctx.shadowOffsetY = 3;
    rrect(x - w / 2, y - 34 - (1 - eoc(a)) * 10, w, 30, 15); ctx.fillStyle = '#fff'; ctx.fill(); ctx.restore();
    ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(x - w / 2 + 14, y - 19 - (1 - eoc(a)) * 10, 4, 0, 7); ctx.fillStyle = C.accent; ctx.fill(); ctx.globalAlpha = 1;
    text(g.n, x + 6, y - 13 - (1 - eoc(a)) * 10, { font: f, color: C.ink, align: 'center', alpha: a, ls: 2 });
  });
}
function drawPin(t, key) {
  const T = TG[key], hs = holdSeg(key), base = world.H(T.p[0], T.p[1]), u = t - hs.t0, dur = hs.t1 - hs.t0;
  const drop = clamp((u + 0.25) / 0.55), fade = 1 - ss(dur - 0.25, dur, u); if (drop <= 0) return;
  const [x, y, z] = proj(T.p[0], T.p[1], base + T.top + 4); if (z > 1) return;
  const e = eob(drop), py = y - 46 * e - (1 - drop) * 140;
  ctx.globalAlpha = fade * ss(0, 0.2, drop);
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, py + 20); ctx.lineWidth = 2.5; ctx.strokeStyle = C.ink; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, 4, 0, 7); ctx.fillStyle = C.ink; ctx.fill();
  ctx.save(); ctx.shadowColor = 'rgba(28,36,49,0.3)'; ctx.shadowBlur = 14; ctx.shadowOffsetY = 4;
  ctx.beginPath(); ctx.arc(x, py, 24, 0, 7); ctx.fillStyle = C.accent; ctx.fill(); ctx.restore();
  ctx.beginPath(); ctx.arc(x, py, 24, 0, 7); ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.globalAlpha = 1;
  text(pad2(stopOf(key) + 1), x, py + 7, { font: `700 19px ${F_MONO}`, color: '#fff', align: 'center', alpha: fade * ss(0, 0.2, drop) });
  const la = ss(0.35, 0.8, drop + u - 0.05) * fade;
  if (la > 0) {
    const f1 = `700 17px ${F_EN}`, f2 = `600 20px ${F_ZH}`, w1 = measure(T.en, f1, 2), w2 = measure(T.zh, f2, 1), bw = Math.max(w1, w2) + 32, bx = x + 40, by = py - 34;
    ctx.save(); ctx.globalAlpha = la; ctx.beginPath(); ctx.rect(bx, by - 4, bw * eoc(la), 72); ctx.clip();
    ctx.shadowColor = 'rgba(28,36,49,0.22)'; ctx.shadowBlur = 18; ctx.shadowOffsetY = 6;
    rrect(bx, by, bw, 64, 4); ctx.fillStyle = '#fff'; ctx.fill(); ctx.shadowColor = 'transparent'; ctx.fillStyle = C.accent; ctx.fillRect(bx, by, 4, 64); ctx.restore();
    text(T.zh, bx + 18, by + 28, { font: f2, color: C.ink, alpha: la, ls: 1 });
    text(T.en, bx + 18, by + 52, { font: f1, color: C.sub, alpha: la, ls: 2 });
  }
}
function sealAt(key, x, y, k, rot) {
  const T = TG[key];
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(k, k);
  ctx.beginPath(); ctx.arc(0, 0, 80, 0, 7); ctx.fillStyle = 'rgba(253,250,244,0.94)'; ctx.fill();
  ctx.lineWidth = 4; ctx.strokeStyle = C.accent; ctx.stroke();
  ctx.beginPath(); ctx.arc(0, 0, 70, 0, 7); ctx.lineWidth = 1.2; ctx.stroke();
  ctx.font = `700 11px ${F_MONO}`; ctx.fillStyle = C.accent; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const str = `${T.en} · CUMT NANHU · `, a0 = -Math.PI / 2 - 1.25;
  for (let c = 0; c < str.length; c++) { const a = a0 + c * (2.5 / str.length); ctx.save(); ctx.rotate(a + Math.PI / 2); ctx.fillText(str[c], 0, -60); ctx.restore(); }
  ctx.restore();
  ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(k, k);
  text(T.zh, 0, 22, { font: `62px ${F_DISP}`, color: C.accent, align: 'center' });
  text(`STOP ${pad2(stopOf(key) + 1)}`, 0, 52, { font: `700 12px ${F_MONO}`, color: C.ink, align: 'center', ls: 2 });
  ctx.restore();
}
function drawSeal(t, key) {
  const T = TG[key], G = world.gates[T.gate], hs = holdSeg(key), tin = hs.t0 + 0.15;
  if (t < tin) return;
  const [ax, ay, z] = proj(G.p[0], G.p[1], world.H(G.p[0], G.p[1]) + G.top + 3); if (z > 1) return;
  const inK = ss(tin, tin + 0.45, t), outK = ss(hs.t1 - 0.35, hs.t1, t), k = eob(clamp((t - tin) / 0.45)), sx = ax + 190, sy = ay - 70;
  ctx.globalAlpha = inK * (1 - outK);
  ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(sx - 56, sy + 56); ctx.strokeStyle = C.ink; ctx.lineWidth = 1.5; ctx.stroke();
  ctx.beginPath(); ctx.arc(ax, ay, 5, 0, 7); ctx.fillStyle = C.ink; ctx.fill();
  sealAt(key, sx, sy, lerp(1.45, 1, k), lerp(-0.32, -0.12, k));
  const pa = ss(tin + 0.25, tin + 0.7, t) * (1 - outK), px = sx + 104, py = sy - 46;
  if (pa > 0) {
    const f2 = `400 16px ${F_ZH}`, w = Math.max(measure(T.note, f2), 220) + 40;
    ctx.save(); ctx.globalAlpha = pa; ctx.beginPath(); ctx.rect(px, py - 6, w * eoc(pa), 110); ctx.clip();
    ctx.shadowColor = 'rgba(28,36,49,0.2)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 6;
    rrect(px, py, w, 94, 6); ctx.fillStyle = 'rgba(253,250,244,0.95)'; ctx.fill(); ctx.shadowColor = 'transparent';
    ctx.fillStyle = C.accent; ctx.fillRect(px, py, 4, 94); ctx.restore();
    text('ROAD', px + 20, py + 26, { font: `700 11px ${F_MONO}`, color: C.accent, alpha: pa, ls: 3 });
    text(T.road, px + 20, py + 52, { font: `600 22px ${F_ZH}`, color: C.ink, alpha: pa, ls: 1 });
    text(T.note, px + 20, py + 80, { font: f2, color: C.sub, alpha: pa });
  }
  ctx.globalAlpha = 1;
}

// ---------- HUD：界面层 ----------
function drawFrame(t, a) {
  let g = ctx.createLinearGradient(0, 0, 0, 180); g.addColorStop(0, 'rgba(241,237,228,0.62)'); g.addColorStop(1, 'rgba(241,237,228,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, 180);
  g = ctx.createLinearGradient(0, H - 300, 0, H); g.addColorStop(0, 'rgba(241,237,228,0)'); g.addColorStop(0.55, 'rgba(241,237,228,0.42)'); g.addColorStop(1, 'rgba(241,237,228,0.78)');
  ctx.fillStyle = g; ctx.fillRect(0, H - 300, W, 300);
  const m = 28; ctx.globalAlpha = a * 0.8; ctx.strokeStyle = C.ink; ctx.lineWidth = 1;
  ctx.strokeRect(m + 0.5, m + 0.5, W - 2 * m - 1, H - 2 * m - 1); ctx.beginPath();
  for (let x = m + 40; x < W - m; x += 40) { const L = (x - m) % 200 === 0 ? 9 : 4; ctx.moveTo(x + .5, m); ctx.lineTo(x + .5, m + L); ctx.moveTo(x + .5, H - m); ctx.lineTo(x + .5, H - m - L); }
  for (let y = m + 40; y < H - m; y += 40) { const L = (y - m) % 200 === 0 ? 9 : 4; ctx.moveTo(m, y + .5); ctx.lineTo(m + L, y + .5); ctx.moveTo(W - m, y + .5); ctx.lineTo(W - m - L, y + .5); }
  ctx.stroke(); ctx.globalAlpha = 1;
}

function walkedAt(t) {
  let m = 0;
  for (let i = 1; i < ORDER.length; i++) {
    const s = SEGS.find(x => x.key === ORDER[i] && x.kind !== 'hold');
    m += (LEGS[i - 1] || 0) * (t >= s.t1 ? 1 : t <= s.t0 ? 0 : eio((t - s.t0) / (s.t1 - s.t0)));
  }
  return m;
}
function drawHeader(t) {
  const a = ss(0.2, 0.8, t);
  ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(84, 84, 18, 0, 7); ctx.fillStyle = C.ink; ctx.fill(); ctx.globalAlpha = 1;
  text('矿', 84, 91, { font: `700 21px ${F_ZH}`, color: C.paper, align: 'center', alpha: a });
  text('中国矿业大学 · 南湖校区', 116, 80, { font: `600 19px ${F_ZH}`, color: C.ink, alpha: a, ls: 2 });
  text('CUMT NANHU CAMPUS TOUR', 116, 104, { font: `500 13px ${F_EN}`, color: C.sub, alpha: a, ls: 4 });
  const x0 = 470, x1 = 1320, y = 86;
  ctx.fillStyle = `rgba(28,36,49,${0.15 * a})`; ctx.fillRect(x0, y, x1 - x0, 2);
  ctx.globalAlpha = a; ctx.fillStyle = C.ink; ctx.fillRect(x0, y - 0.5, (x1 - x0) * clamp(t / TOTAL), 3); ctx.globalAlpha = 1;
  const segs = ['GLOBE', 'MAP', ...TOUR.map((_, j) => pad2(j + 1)), 'END'], tks = [0, 3.8, ...TOUR.map((_, j) => stopStart(j)), OUT];
  tks.forEach((tk, j) => {
    const x = lerp(x0, x1, tk / TOTAL), on = t >= tk;
    ctx.globalAlpha = a; ctx.fillStyle = on ? C.ink : C.faint; ctx.fillRect(x - 1, y - 6, 2, 14); ctx.globalAlpha = 1;
    text(segs[j], x + 6, y - 8, { font: `700 11px ${F_MONO}`, color: on ? C.ink : C.faint, alpha: a, ls: 1 });
  });
  let [lat, lon] = toLL([CAM.x, CAM.y]);
  if (t < 2.5) { const k = ss(0.2, 2.3, t); lat = lerp(0, lat, k); lon = lerp(22, lon, k); }
  text(`N ${lat.toFixed(4)}°   E ${lon.toFixed(4)}°`, W - 72, 78, { font: `700 15px ${F_MONO}`, color: C.ink, alpha: a, align: 'right', ls: 1 });
  const alt = Math.round(CAM.d * Math.sin(CAM.el));
  text(`ALT ${alt} M  ·  WALKED ${(walkedAt(t) / 1000).toFixed(2)} KM`, W - 72, 102, { font: `400 13px ${F_MONO}`, color: C.sub, alpha: a, align: 'right', ls: 1 });
}
function drawCompass(t, a) {
  if (a <= 0) return;
  const [ax, ay] = proj(CAM.x, CAM.y, 0), [bx, by] = proj(CAM.x, CAM.y - 100, 0);
  const rot = Math.atan2(bx - ax, -(by - ay));
  const x = 1810, y = 200;
  ctx.save(); ctx.globalAlpha = a; ctx.translate(x, y);
  ctx.beginPath(); ctx.arc(0, 0, 27, 0, 7); ctx.fillStyle = 'rgba(255,255,255,0.7)'; ctx.fill(); ctx.strokeStyle = C.ink; ctx.lineWidth = 1.2; ctx.stroke();
  ctx.rotate(rot);
  ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(7, 4); ctx.lineTo(0, 0); ctx.closePath(); ctx.fillStyle = C.accent; ctx.fill();
  ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(-7, 4); ctx.lineTo(0, 0); ctx.closePath(); ctx.fillStyle = C.ink; ctx.fill();
  ctx.beginPath(); ctx.moveTo(0, 20); ctx.lineTo(5, 4); ctx.lineTo(-5, 4); ctx.closePath(); ctx.strokeStyle = C.ink; ctx.stroke();
  text('N', 0, -33, { font: `700 13px ${F_MONO}`, color: C.ink, align: 'center', alpha: a });
  ctx.restore();
  const opts = [50, 100, 200, 500, 1000]; let m = opts[0]; const ppm = 1 / mpp();
  for (const o of opts) if (o * ppm <= 160) m = o;
  const L = m * ppm, sx = W - 72 - L, sy = 262;
  ctx.globalAlpha = a; ctx.fillStyle = C.ink; ctx.fillRect(sx, sy, L / 2, 5); ctx.strokeStyle = C.ink; ctx.lineWidth = 1; ctx.strokeRect(sx + .5, sy + .5, L - 1, 5); ctx.globalAlpha = 1;
  text('0', sx, sy - 6, { font: `400 11px ${F_MONO}`, color: C.ink, align: 'center', alpha: a });
  text(m >= 1000 ? `${m / 1000} km` : `${m} m`, sx + L, sy - 6, { font: `400 11px ${F_MONO}`, color: C.ink, align: 'center', alpha: a });
}
function bearing(a, b) {
  const ang = (Math.atan2(b[0] - a[0], -(b[1] - a[1])) * 180 / Math.PI + 360) % 360, k = Math.round(ang / 45) % 8;
  return [['北', '东北', '东', '东南', '南', '西南', '西', '西北'][k], ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][k]];
}
const GLC = document.getElementById('gl');
const PHOTOS = {};
function coverDraw(img, x, y, w, h, zoom) {
  const r = Math.max(w / img.width, h / img.height) * zoom, sw = w / r, sh = h / r;
  ctx.drawImage(img, (img.width - sw) / 2, (img.height - sh) / 2, sw, sh, x, y, w, h);
}

function drawCard(t) {
  const s = segAt(t); if (!s || s.kind !== 'hold') return;
  const T = TG[s.key]; if (T.gate !== undefined || T.ov) return;
  const u = t - s.t0, dur = s.t1 - s.t0 - (s.cut ? IRIS : 0), idx = ORDER.indexOf(s.key);
  const inK = eoc(clamp(u / 0.5)), outK = ss(dur - 0.35, dur, u); if (inK <= 0 || outK >= 1) return;
  const cw = 520, ch = 400, x = W - 64 - cw + (1 - inK) * 70 - outK * 40, y = 330;
  const A = inK * (1 - outK), lt = u - 0.05, row = d => A * ss(d, d + 0.3, lt);
  ctx.save(); ctx.globalAlpha = A;
  ctx.shadowColor = 'rgba(28,36,49,0.22)'; ctx.shadowBlur = 50; ctx.shadowOffsetY = 20;
  rrect(x, y, cw, ch, 20); ctx.fillStyle = 'rgba(246,243,236,0.5)'; ctx.fill(); ctx.shadowColor = 'transparent';
  rrect(x, y, cw, ch, 20); ctx.clip();
  ctx.filter = 'blur(24px) saturate(1.25)'; ctx.drawImage(GLC, x - 60, y - 60, cw + 120, ch + 120, x - 60, y - 60, cw + 120, ch + 120); ctx.filter = 'none';
  const tg = ctx.createLinearGradient(0, y, 0, y + ch); tg.addColorStop(0, 'rgba(250,248,243,0.72)'); tg.addColorStop(1, 'rgba(250,248,243,0.86)');
  ctx.fillStyle = tg; ctx.fillRect(x, y, cw, ch);
  ctx.restore();
  ctx.save(); ctx.globalAlpha = A; rrect(x + 0.5, y + 0.5, cw - 1, ch - 1, 20); ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.2; ctx.stroke();
  rrect(x - 0.5, y - 0.5, cw + 1, ch + 1, 20.5); ctx.strokeStyle = 'rgba(28,36,49,0.10)'; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
  const tx = x + 34, prev = idx > 0 ? TG[ORDER[idx - 1]] : null; let ty = y + 50;
  const f = `700 12px ${F_MONO}`, lab = `STOP ${pad2(stopOf(s.key) + 1)} / ${pad2(NST)}`, tw = measure(lab, f, 3) + 20;
  ctx.globalAlpha = row(0); rrect(tx, ty - 18, tw, 26, 13); ctx.fillStyle = C.accent; ctx.fill(); ctx.globalAlpha = 1;
  text(lab, tx + 10, ty, { font: f, color: '#fff', alpha: row(0), ls: 3 });
  text(prev ? `FROM ${prev.en}` : '', x + cw - 34, ty, { font: `400 12px ${F_MONO}`, color: C.sub, alpha: row(0.05), align: 'right', ls: 1 });
  ty += 78; const fs = T.zh.length > 4 ? 60 : 72;
  ctx.save(); ctx.beginPath(); ctx.rect(x, ty - fs - 6, cw, fs + 22); ctx.clip();
  text(T.zh, tx - 3, ty + (1 - eoc(ss(0.1, 0.55, lt))) * (fs + 12), { font: `${fs}px ${F_DISP}`, color: C.ink, alpha: A }); ctx.restore();
  ty += 32; text(T.en, tx, ty, { font: `700 16px ${F_EN}`, color: C.accent, alpha: row(0.2), ls: 4 });
  ty += 38; T.desc.forEach((l, k) => text(l, tx, ty + k * 27, { font: `400 16px ${F_ZH}`, color: '#3E4552', alpha: row(0.28 + 0.06 * k) }));
  ty += 76; ctx.fillStyle = `rgba(28,36,49,${0.14 * A})`; ctx.fillRect(tx, ty - 28, cw - 68, 1);
  const dist = idx > 0 ? LEGS[idx - 1] : 0, brg = prev ? bearing(prev.p, T.p) : ['', ''];
  const stats = [['距上一站', `${Math.round(dist * clamp(lt / 0.7))}`, 'm'], ['步行约', `${Math.max(1, Math.round(dist / 75))}`, 'min'], ['方位', brg[0], brg[1]]];
  const colW = (cw - 68) / 3;
  stats.forEach(([k, v, unit], c) => {
    const cx = tx + c * colW, ra = row(0.38 + 0.06 * c);
    text(k, cx, ty, { font: `400 12px ${F_ZH}`, color: C.sub, alpha: ra, ls: 1 });
    const vf = /^[\d.]+$/.test(v) ? `700 34px ${F_EN}` : `600 22px ${F_ZH}`;
    text(v, cx, ty + 38, { font: vf, color: C.ink, alpha: ra });
    if (unit) text(unit, cx + measure(v, vf) + 6, ty + 38, { font: `500 14px ${F_EN}`, color: C.sub, alpha: ra });
  });
  ty += 84; let cx = tx;
  T.tags.forEach((tg2, k) => { const f2 = `500 14px ${F_ZH}`, w = measure(tg2, f2) + 22, ra = row(0.5 + 0.05 * k); rrect(cx, ty - 19, w, 28, 14); ctx.fillStyle = `rgba(255,255,255,${0.55 * ra})`; ctx.fill(); ctx.lineWidth = 1; ctx.strokeStyle = `rgba(28,36,49,${0.25 * ra})`; ctx.stroke(); text(tg2, cx + 11, ty, { font: f2, color: C.ink, alpha: ra }); cx += w + 8; });
}
const CAPS = [
  { t0: 4.6, t1: 5.95, l: ['欢迎来到中国矿业大学 · 南湖校区', `Welcome to CUMT Nanhu Campus — ${NST} stops, one walk.`] },
  ...SEGS.filter(s => s.kind === 'hold').map(s => ({ t0: s.t0 + 0.2, t1: s.t1 - 0.05, l: TG[s.key].cap })),
];
function curStop(t) {   // [当前站, 进入该站的滚动进度]
  if (t < T0 + FLY - 0.4) return [-1, 0];
  if (t >= OUT) return [NST - 1, 1];
  const s = segAt(t), si = s.si, roll = si === 0 ? 1 : eio(clamp((t - stopStart(si) - 0.1) / 0.9));
  return [si, roll];
}
function drawStopNumber(t) {
  const [i, roll] = curStop(t); if (i < 0) return;
  const show = ss(T0 + FLY - 0.4, T0 + FLY + 0.3, t) * (1 - ss(OUT - 0.4, OUT, t)); if (show <= 0) return;
  ctx.save(); ctx.translate(380, 870); ctx.scale(1, 0.26);
  const bg = ctx.createRadialGradient(0, 0, 0, 0, 0, 720);
  bg.addColorStop(0, `rgba(241,237,228,${0.82 * show})`); bg.addColorStop(0.55, `rgba(241,237,228,${0.55 * show})`); bg.addColorStop(1, 'rgba(241,237,228,0)');
  ctx.fillStyle = bg; ctx.fillRect(-720, -720, 1440, 1440); ctx.restore();
  const x0 = 64, base = 930, fs = 150, LH = 160, f = `700 ${fs}px ${F_EN}`;
  ctx.save(); ctx.globalAlpha = show;
  const bh = 128 * eoc(show); ctx.fillStyle = C.accent; ctx.fillRect(x0, base - bh, 3, bh);
  const w0 = measure('0', f), dx = x0 + 22;
  ctx.save(); ctx.beginPath(); ctx.rect(dx - 6, base - fs + 6, w0 * 2 + 24, fs + 10); ctx.clip();
  text('0', dx, base + (1 - eoc(show)) * 40, { font: f, color: C.ink });
  const off = roll * LH;
  if (i > 0) text(String(i), dx + w0, base - off, { font: f, color: C.ink });
  text(String(i + 1), dx + w0, base + LH - off, { font: f, color: C.ink });
  ctx.restore();
  const lx = dx + w0 * 2 + 16;
  text('STOP', lx, base - 92, { font: `700 13px ${F_MONO}`, color: C.accent, ls: 5 });
  text(`/ ${pad2(NST)}`, lx, base - 64, { font: `500 20px ${F_EN}`, color: C.ink, ls: 1 });
  for (let k = 0; k < NST; k++) { ctx.fillStyle = k <= i ? C.accent : 'rgba(28,36,49,0.22)'; ctx.fillRect(lx + k * 9, base - 46, 6, k === i ? 12 : 6); }
  ctx.restore();
}
function drawBottom(t) {
  const [i] = curStop(t);
  drawStopNumber(t);
  for (const c of CAPS) {
    const k = ss(c.t0, c.t0 + 0.35, t) * (1 - ss(c.t1 - 0.3, c.t1, t)); if (k <= 0) continue;
    const x = i >= 0 && t < OUT ? 400 : 72;
    typeText(c.l[0], x, 868, { font: `600 34px ${F_ZH}`, color: C.ink, alpha: k }, (t - c.t0) / 0.5);
    text(c.l[1], x, 906, { font: `400 18px ${F_EN}`, color: C.sub, alpha: k * ss(c.t0 + 0.25, c.t0 + 0.6, t), ls: 1 });
  }
  const a = ss(4.4, 5.2, t); if (a <= 0) return;
  const x0 = 72, x1 = 1120, y = 990, s = segAt(t);
  const p = t < T0 + FLY ? -1 : t >= OUT ? NST - 1 : (s.j === 0 && s.kind === 'fly' && s.si > 0 ? s.si - 1 + eio((t - s.t0) / (s.t1 - s.t0)) : s.si);
  ctx.fillStyle = `rgba(28,36,49,${0.18 * a})`; ctx.fillRect(x0, y - 1, x1 - x0, 2);
  if (p >= 0) { ctx.globalAlpha = a; ctx.fillStyle = C.accent; ctx.fillRect(x0, y - 1.5, (x1 - x0) * p / (NST - 1), 3); ctx.globalAlpha = 1; }
  TOUR.forEach((st, j) => {
    const x = lerp(x0, x1, j / (NST - 1)), on = p >= j - 0.001, cur = j === i && t < OUT;
    ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(x, y, cur ? 8 : 5.5, 0, 7); ctx.fillStyle = on ? C.accent : C.paper; ctx.fill(); ctx.lineWidth = 2; ctx.strokeStyle = on ? C.accent : C.faint; ctx.stroke(); ctx.globalAlpha = 1;
    text(`${pad2(j + 1)} ${st.zh}`, x, y + 32, { font: `${cur ? 600 : 500} 15px ${F_ZH}`, color: on ? C.ink : C.sub, alpha: a, align: j === 0 ? 'left' : (j === NST - 1 ? 'right' : 'center') });
  });
  text('MAP DATA © OPENSTREETMAP CONTRIBUTORS · 高德地图', W - 72, 1026, { font: `400 11px ${F_MONO}`, color: C.sub, alpha: a * 0.8, align: 'right', ls: 1 });
}
function drawTitle(t) {
  const blocks = [
    { t0: 4.2, t1: 6.1, l1: '中国矿业大学', l2: '南湖校区', en: 'CHINA UNIVERSITY OF MINING AND TECHNOLOGY · NANHU CAMPUS', meta: null },
    { t0: OUT + 0.5, t1: TOTAL + 1, l1: '下次见，', l2: '矿大。', en: 'THANKS FOR WALKING WITH US', meta: true },
  ];
  for (const B of blocks) {
    const rv = ss(B.t0, B.t0 + 0.8, t), out = ss(B.t1 - 0.45, B.t1, t); if (rv <= 0 || out >= 1) continue;
    const a = 1 - out, x = 72, y = 290;
    const g = ctx.createLinearGradient(0, 0, 900, 0); g.addColorStop(0, `rgba(241,237,228,${0.85 * a * rv})`); g.addColorStop(1, 'rgba(241,237,228,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 120, 900, 700);
    ctx.save(); ctx.globalAlpha = a; ctx.beginPath(); ctx.rect(0, y - 140, W, 150); ctx.clip();
    text(B.l1, x - 4, y + (1 - eoc(rv)) * 150, { font: `128px ${F_DISP}`, color: C.ink }); ctx.restore();
    ctx.save(); ctx.globalAlpha = a; ctx.beginPath(); ctx.rect(0, y + 10, W, 150); ctx.clip();
    text(B.l2, x - 4, y + 140 + (1 - eoc(ss(B.t0 + 0.12, B.t0 + 0.9, t))) * 150, { font: `128px ${F_DISP}`, color: C.accent }); ctx.restore();
    const r3 = ss(B.t0 + 0.5, B.t0 + 0.95, t) * a;
    ctx.globalAlpha = r3; ctx.fillStyle = C.ink; ctx.fillRect(x, y + 178, 560 * eoc(r3), 2); ctx.globalAlpha = 1;
    text(B.en, x, y + 210, { font: `500 15px ${F_EN}`, color: C.sub, alpha: r3, ls: 3 });
    const total = LEGS.reduce((p, v) => p + v, 0);
    const meta = B.meta ? [['STOPS', pad2(NST)], ['DISTANCE', `${(total / 1000).toFixed(2)} km`], ['WALK', `${Math.round(total / 75)} min`]] : [['FOUNDED', '1909'], ['LOCATION', '徐州 XUZHOU'], ['TOUR', `${pad2(NST)} STOPS`]];
    meta.forEach(([k, v], c) => {
      const ra = ss(B.t0 + 0.45 + c * 0.1, B.t0 + 0.8 + c * 0.1, t) * a;
      text(k, x + c * 200, y + 262, { font: `700 12px ${F_MONO}`, color: C.accent, alpha: ra, ls: 3 });
      text(v, x + c * 200, y + 296, { font: `600 24px ${F_ZH}`, color: C.ink, alpha: ra });
    });
  }
}

// ---------- 帧 ----------
function renderAt(t) {
  const c = aerial ? AERIAL_CAM : camAt(t);
  applyCam(c);
  world.update(t);
  if (BND) {
    const [bp, bo] = aerial ? [0, 0] : bndState(t);
    BND.mat.uniforms.prog.value = bp; BND.mat.uniforms.op.value = bo; BND.mesh.visible = bo > 0.01;
    BND.mat.uniforms.halfW.value = clamp(9 * mpp(), 2.2, 24);
  }
  updateHalo(t);
  for (const k in TG) { const hs = holdSeg(k); if (!hs) continue; world.highlight(k, ss(hs.t0 - 0.3, hs.t0 + 0.3, t) * (1 - ss(hs.t1 - 0.1, hs.t1 + 0.5, t))); }
  const alt = c.d * Math.sin(c.el);
  for (const s of world.clouds) s.material.opacity = aerial ? 0 : 0.85 * ss(1500, 3200, alt);
  gtao.updateGtaoMaterial({ radius: clamp(c.d * 0.014, 4, 30), thickness: clamp(c.d * 0.01, 3, 20) });
  const fy = 1 - c.ay / H;
  tilt.uniforms.focus.value = fy; tilt.uniforms.band.value = lerp(0.1, 0.2, ss(600, 2200, c.d)); tilt.uniforms.amount.value = lerp(10, 5, ss(600, 2200, c.d)) * (1 - ss(2600, 5000, alt) * 0.6);
  grade.uniforms.time.value = Math.floor(t * FPS);
  composer.render();
  if (aerial) return;
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H); ctx.globalAlpha = 1;
  if (t > 2.6) {
    drawMapLabels(t, ss(4.6, 5.3, t));
    drawMarkers(t);
  }
  drawGlobe(t * 1.2);
  drawFrame(t, ss(0.2, 0.8, t));
  drawHeader(t);
  drawCompass(t, ss(4.2, 5.0, t));
  drawTitle(t);
  drawCard(t);
  drawBottom(t);
  drawIris(t);
  const fade = Math.max(1 - ss(0, 0.35, t), ss(TOTAL - 0.6, TOTAL, t));
  if (fade > 0) { ctx.fillStyle = `rgba(241,237,228,${fade})`; ctx.fillRect(0, 0, W, H); }
}
window.renderFrame = i => renderAt(i / FPS);

(async () => {
  try {
    const J = u => fetch(u).then(r => r.json());
    const [D, land, countries] = await Promise.all([J('scene.json'), J('land-50m.json'), J('countries-50m.json')]);
    const allText = JSON.stringify([TG, TOUR, LABELS.map(l => l.n), CAPS]) + '桃苑食集我爱矿大中国矿业大学南湖校区徐州下次见，矿大。距上一站步行约方位所在开放全天校内照片预留位桃苑餐厅南湖美食广场';
    await Promise.all([
      document.fonts.load(`400 20px "MiSans VF"`, allText), document.fonts.load(`600 20px "MiSans VF"`, allText), document.fonts.load(`700 20px "MiSans VF"`, allText),
      document.fonts.load(`20px "Smiley"`, allText), document.fonts.load(`700 20px "Grotesk"`, 'A'), document.fonts.load(`600 20px "Grotesk"`, 'A'), document.fonts.load(`500 20px "Grotesk"`, 'A'),
      document.fonts.load(`400 20px "Grotesk"`, 'A'), document.fonts.load(`700 20px "JBMono"`, 'A'), document.fonts.load(`400 20px "JBMono"`, 'A'),
    ]);
    const t0 = performance.now();
    const bmp = async u => createImageBitmap(await (await fetch(u)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const AMJ = await J('amap/amap.json');
    AMJ.detail = await J('amap/detail.json');
    AMJ.img = { ground: await bmp('amap/ground.jpg'), cls: await bmp('amap/amap_cls.png'), tree: await bmp('amap/tree_dens.png'), built: await bmp('amap/built.png') };
    world = await buildWorld(D, SPOTS, { renderer, amap: AMJ });
    for (const L of LABELS) if (world.poi[L.n]) L.p = world.poi[L.n];   // 新地图里的地名位置
    for (const k in TG) Object.assign(TG[k], world.targets[k] || {});
    const tryImg = src => new Promise(r => { const im = new Image(); im.onload = () => r(im); im.onerror = () => r(null); im.src = src; });
    LEGS = ORDER.slice(1).map((k, i) => world.walkLen(TG[ORDER[i]].p, TG[k].p));
    const scene = world.scene;
    scene.background = new THREE.Color('#e6dfd1');
    scene.fog = new THREE.FogExp2('#e6dfd1', 0.00011); world.scene.environmentIntensity = 0.35;
    sun = new THREE.DirectionalLight(aerial ? '#fff6e6' : '#fff0d8', aerial ? 3.6 : 4.3); sun.castShadow = true; sun.shadow.mapSize.set(8192, 8192); sun.shadow.radius = 2;
    scene.add(sun); scene.add(sun.target);
    scene.add(new THREE.HemisphereLight('#dbe7f3', '#b9aa8c', 0.45));
    buildRings(scene); buildBoundary(scene);
    LAND_DOTS = buildGlobeDots(land, countries);
    composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples: 4 }));
    composer.setPixelRatio(1); composer.setSize(W, H);
    composer.addPass(new RenderPass(scene, camera));
    gtao = new GTAOPass(scene, camera, W, H);
    gtao.blendIntensity = 0.9;
    gtao.updateGtaoMaterial({ radius: 8, distanceExponent: 1.4, thickness: 6, scale: 1.25, samples: 16, distanceFallOff: 1, screenSpaceRadius: false });
    gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 5, rings: 2, samples: 16 });
    composer.addPass(gtao);
    const cloudPass = new RenderPass(world.cloudScene, camera); cloudPass.clear = false; cloudPass.clearDepth = true; composer.addPass(cloudPass);
    composer.addPass(new OutputPass());
    tilt = new ShaderPass(TiltShader); if (!aerial) composer.addPass(tilt);
    grade = new ShaderPass(GradeShader); composer.addPass(grade);
    console.log('tour', ORDER.join('>'), 'OUT', OUT.toFixed(2), 'TOTAL', TOTAL.toFixed(2), 'cuts', CUTS.map(c => c.t.toFixed(2)).join(','), 'legs', LEGS.map(Math.round).join(','), 'flowers', world.flowerCount, 'dorm groups', (TG.dorm.groups || []).map(g => g.n).join(','), 'boundary', Math.round(BND.L), Math.round(BND.sN));
    console.log('world built', ((performance.now() - t0) / 1000).toFixed(1) + 's', 'trees', world.treeCount, 'buildings', world.buildings.length);
    const gl = renderer.getContext(), dbg = gl.getExtension('WEBGL_debug_renderer_info');
    window.glInfo = dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'webgl';
    if (!aerial) { renderAt(0); renderAt(20); }
    window.ready = true;
  } catch (e) { window.initError = String(e && e.stack || e); console.error(e); }
})();
