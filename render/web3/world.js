// 3D 校园沙盘：地形 / 地面 / 道路 / 水 / 球场 / 建筑（含程序化补全）/ 地标 / 树木 / 车流人流 / 云
// 坐标：本地米制 x 向东、y 向南；three 世界坐标 (x, 高度, y)
import * as THREE from 'three';
import { mergeGeometries } from './lib/jsm/utils/BufferGeometryUtils.js';

export const BX0 = -1600, BX1 = 2500, BY0 = -1800, BY1 = 1800;      // 整个场景
export const DX0 = -950, DX1 = 1150, DY0 = -1000, DY1 = 1100;      // 高清地面区域

// ---------- 随机 / 噪声 ----------
export function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
export const hash2 = (x, y) => { const h = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return h - Math.floor(h); };
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, y, o = 4) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < o; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; } return s; }
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a, b, k) => a + (b - a) * k;

// ---------- 多边形工具 ----------
export function openRing(r) { const n = r.length; return n > 1 && r[0][0] === r[n - 1][0] && r[0][1] === r[n - 1][1] ? r.slice(0, -1) : r.slice(); }
export function area(r) { let s = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; }
export function centroid(r) { let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return [x / r.length, y / r.length]; }
export function inPoly(x, y, r) {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const a = r[i], b = r[j];
    if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
export function segDist(px, py, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? clamp(((px - a[0]) * dx + (py - a[1]) * dy) / L) : 0;
  return Math.hypot(px - a[0] - t * dx, py - a[1] - t * dy);
}
export function ringDist(x, y, r) { let d = 1e9; for (let i = 0; i < r.length; i++) d = Math.min(d, segDist(x, y, r[i], r[(i + 1) % r.length])); return d; }
// 最小面积外接矩形
export function obb(ring) {
  const r = openRing(ring); let best = null;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const c = Math.cos(ang), s = Math.sin(ang); let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const p of r) { const u = p[0] * c + p[1] * s, v = -p[0] * s + p[1] * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const A = (u1 - u0) * (v1 - v0);
    if (!best || A < best.A) best = { A, ang, u0, u1, v0, v1 };
  }
  let { ang, u0, u1, v0, v1 } = best;
  if (u1 - u0 < v1 - v0) { ang += Math.PI / 2; [u0, u1, v0, v1] = [v0, v1, -u1, -u0]; }
  const c = Math.cos(ang), s = Math.sin(ang), uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
  return { cx: uc * c - vc * s, cy: uc * s + vc * c, ang, L: u1 - u0, W: v1 - v0 };
}
const rectPts = (cx, cy, ang, L, W) => {
  const c = Math.cos(ang), s = Math.sin(ang);
  return [[-L / 2, -W / 2], [L / 2, -W / 2], [L / 2, W / 2], [-L / 2, W / 2]].map(([u, v]) => [cx + u * c - v * s, cy + u * s + v * c]);
};

// ---------- 栅格（用于程序化放置）----------
class Raster {
  constructor(x0, y0, x1, y1, res) {
    Object.assign(this, { x0, y0, res, w: Math.ceil((x1 - x0) / res), h: Math.ceil((y1 - y0) / res) });
    this.c = document.createElement('canvas'); this.c.width = this.w; this.c.height = this.h;
    this.g = this.c.getContext('2d', { willReadFrequently: true });
    this.g.setTransform(1 / res, 0, 0, 1 / res, -x0 / res, -y0 / res);
  }
  fill(rings, w = 0) {
    const g = this.g; g.fillStyle = '#fff'; g.strokeStyle = '#fff'; g.lineJoin = 'round'; g.beginPath();
    for (const r of rings) r.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath(); g.fill('evenodd'); if (w > 0) { g.lineWidth = w; g.stroke(); }
  }
  line(p, w) { const g = this.g; g.strokeStyle = '#fff'; g.lineWidth = w; g.lineCap = 'round'; g.lineJoin = 'round'; g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke(); }
  circle(x, y, r) { const g = this.g; g.fillStyle = '#fff'; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
  bake() { const d = this.g.getImageData(0, 0, this.w, this.h).data; this.m = new Uint8Array(this.w * this.h); for (let i = 0; i < this.m.length; i++) this.m[i] = d[i * 4 + 3] > 40 ? 1 : 0; }
  idx(x, y) { const i = Math.floor((x - this.x0) / this.res), j = Math.floor((y - this.y0) / this.res); return i < 0 || j < 0 || i >= this.w || j >= this.h ? -1 : j * this.w + i; }
  at(x, y) { const k = this.idx(x, y); return k < 0 ? 1 : this.m[k]; }
  rectFree(cx, cy, ang, L, W, step = 2) {
    const c = Math.cos(ang), s = Math.sin(ang);
    for (let u = -L / 2; u <= L / 2 + 0.01; u += step) for (let v = -W / 2; v <= W / 2 + 0.01; v += step)
      if (this.at(cx + u * c - v * s, cy + u * s + v * c)) return false;
    return true;
  }
  markRect(cx, cy, ang, L, W) {
    const c = Math.cos(ang), s = Math.sin(ang), R = Math.hypot(L, W) / 2;
    for (let x = cx - R; x <= cx + R; x += this.res) for (let y = cy - R; y <= cy + R; y += this.res) {
      const dx = x - cx, dy = y - cy, u = dx * c + dy * s, v = -dx * s + dy * c;
      if (Math.abs(u) <= L / 2 && Math.abs(v) <= W / 2) { const k = this.idx(x, y); if (k >= 0) this.m[k] = 1; }
    }
  }
  markCircle(cx, cy, r) { for (let x = cx - r; x <= cx + r; x += this.res) for (let y = cy - r; y <= cy + r; y += this.res) if (Math.hypot(x - cx, y - cy) <= r) { const k = this.idx(x, y); if (k >= 0) this.m[k] = 1; } }
}

// ---------- 三角网构建 ----------
class Geo {
  constructor(hasColor = false) { this.p = []; this.n = []; this.uv = []; this.c = hasColor ? [] : null; }
  tri(a, b, c, n, ua, ub, uc, col) {
    // 根据法线自动调整绕序
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] < 0) { [b, c] = [c, b]; [ub, uc] = [uc, ub]; }
    this.p.push(...a, ...b, ...c); this.n.push(...n, ...n, ...n); this.uv.push(...ua, ...ub, ...uc);
    if (this.c) this.c.push(...col, ...col, ...col);
  }
  quad(a, b, c, d, n, ua, ub, uc, ud, col) { this.tri(a, b, c, n, ua, ub, uc, col); this.tri(a, c, d, n, ua, uc, ud, col); }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (this.c) g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.computeBoundingSphere(); return g;
  }
}
// 墙 + 女儿墙 + 屋顶
function extrude(ring, h, z0, walls, roofs, parapet, lines, col, bay = 3.3, floor = 3.5, rcol = null, holes = []) {
  const r = openRing(ring); if (r.length < 3) return;
  const hs = holes.map(openRing).filter(x => x.length >= 3);
  [r, ...hs].forEach((rr, k) => extrudeWalls(rr, k > 0, h, z0, walls, parapet, lines, col, bay, floor));
  const pts = r.map(p => new THREE.Vector2(p[0], p[1]));
  const hp = hs.map(x => x.map(p => new THREE.Vector2(p[0], p[1])));
  const all = [r, ...hs].flat();
  const faces = THREE.ShapeUtils.triangulateShape(pts, hp);
  const zt = z0 + h + (parapet ? 0.25 : 0);
  for (const [i, j, k] of faces) {
    const a = all[i], b = all[j], c = all[k];
    roofs.tri([a[0], zt, a[1]], [b[0], zt, b[1]], [c[0], zt, c[1]], [0, 1, 0], [a[0] / 8, a[1] / 8], [b[0] / 8, b[1] / 8], [c[0] / 8, c[1] / 8], rcol || col);
  }
}
function extrudeWalls(r, isHole, h, z0, walls, parapet, lines, col, bay, floor) {
  const A = area(r), sg = (A > 0 ? 1 : -1) * (isHole ? -1 : 1);
  let u = 0;
  for (let i = 0; i < r.length; i++) {
    const a = r[i], b = r[(i + 1) % r.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    if (L < 0.05) continue;
    const n = [sg * dy / L, 0, -sg * dx / L];
    const u1 = u + L / bay;
    walls.quad([a[0], z0, a[1]], [b[0], z0, b[1]], [b[0], z0 + h, b[1]], [a[0], z0 + h, a[1]], n,
      [u, 0], [u1, 0], [u1, h / floor], [u, h / floor], col);
    if (parapet) parapet.quad([a[0], z0 + h, a[1]], [b[0], z0 + h, b[1]], [b[0], z0 + h + 1.1, b[1]], [a[0], z0 + h + 1.1, a[1]], n, [0, 0], [1, 0], [1, 1], [0, 1], col);
    u = u1;
    if (lines) {
      const top = z0 + h + (parapet ? 1.1 : 0);
      lines.push(a[0], top, a[1], b[0], top, b[1]);
      const p = r[(i - 1 + r.length) % r.length], ex = a[0] - p[0], ey = a[1] - p[1];
      const turn = Math.abs(Math.atan2(ex * dy - ey * dx, ex * dx + ey * dy));
      if (turn > 0.35) lines.push(a[0], z0, a[1], a[0], top, a[1]);
    }
  }
}
// 多边形外扩（斜接，限制尖角长度）
function offsetRing(ring, d) {
  const r = openRing(ring), n = r.length, sg = area(r) > 0 ? 1 : -1, out = [];
  for (let i = 0; i < n; i++) {
    const p = r[(i - 1 + n) % n], a = r[i], q = r[(i + 1) % n];
    const e1 = [a[0] - p[0], a[1] - p[1]], e2 = [q[0] - a[0], q[1] - a[1]];
    const l1 = Math.hypot(...e1) || 1, l2 = Math.hypot(...e2) || 1;
    const n1 = [sg * e1[1] / l1, -sg * e1[0] / l1], n2 = [sg * e2[1] / l2, -sg * e2[0] / l2];
    let mx = n1[0] + n2[0], my = n1[1] + n2[1]; const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
    const k = Math.min(2.5, 1 / Math.max(0.2, mx * n1[0] + my * n1[1]));
    out.push([a[0] + mx * d * k, a[1] + my * d * k]);
  }
  return out;
}
// 两个嵌套环之间的水平环带（挑檐、首层顶的收边）
function ledge(outer, inner, y, geo, col) {
  const o = openRing(outer), i = openRing(inner);
  const pts = o.map(p => new THREE.Vector2(p[0], p[1])), hp = [i.map(p => new THREE.Vector2(p[0], p[1]))];
  const all = o.concat(i);
  for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(pts, hp)) {
    const A = all[a], B = all[b], C = all[c];
    geo.tri([A[0], y, A[1]], [B[0], y, B[1]], [C[0], y, C[1]], [0, 1, 0], [0, 0], [1, 0], [1, 1], col);
  }
}
// 平面多边形（带洞）→ 三角网
function flatPoly(outer, holes, y, geo, uvf) {
  const o = openRing(outer).map(p => new THREE.Vector2(p[0], p[1]));
  const hs = holes.map(h => openRing(h).map(p => new THREE.Vector2(p[0], p[1])));
  if (o.length < 3) return;
  const all = o.concat(...hs);
  const faces = THREE.ShapeUtils.triangulateShape(o, hs);
  for (const [i, j, k] of faces) {
    const a = all[i], b = all[j], c = all[k];
    geo.tri([a.x, y, a.y], [b.x, y, b.y], [c.x, y, c.y], [0, 1, 0], uvf(a.x, a.y), uvf(b.x, b.y), uvf(c.x, c.y));
  }
}
// 折线 → 带状面（带圆角接头）
function ribbon(pts, w, yf, geo, col) {
  const hw = w / 2;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy);
    if (L < 0.01) continue;
    const nx = -dy / L * hw, ny = dx / L * hw;
    const ya = yf(a[0], a[1]), yb = yf(b[0], b[1]);
    geo.quad([a[0] + nx, ya, a[1] + ny], [b[0] + nx, yb, b[1] + ny], [b[0] - nx, yb, b[1] - ny], [a[0] - nx, ya, a[1] - ny], [0, 1, 0], [0, 0], [1, 0], [1, 1], [0, 1], col);
  }
  const seg = w > 8 ? 10 : 6;
  for (const p of pts) {
    const y = yf(p[0], p[1]);
    for (let k = 0; k < seg; k++) {
      const a0 = k / seg * Math.PI * 2, a1 = (k + 1) / seg * Math.PI * 2;
      geo.tri([p[0], y, p[1]], [p[0] + Math.cos(a0) * hw, y, p[1] + Math.sin(a0) * hw], [p[0] + Math.cos(a1) * hw, y, p[1] + Math.sin(a1) * hw], [0, 1, 0], [0, 0], [0, 0], [0, 0], col);
    }
  }
}
function polyLen(p) { let L = 0; for (let i = 1; i < p.length; i++) L += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]); return L; }
function alongPoly(p, s) { // 沿折线距离 s 处的点和方向
  for (let i = 1; i < p.length; i++) {
    const dx = p[i][0] - p[i - 1][0], dy = p[i][1] - p[i - 1][1], L = Math.hypot(dx, dy);
    if (s <= L || i === p.length - 1) { const k = L ? clamp(s / L) : 0; return [p[i - 1][0] + dx * k, p[i - 1][1] + dy * k, Math.atan2(dy, dx)]; }
    s -= L;
  }
  return [p[0][0], p[0][1], 0];
}

// 六角亭（同功亭、海淀亭、励志园共用）
function makePavilion(S) {
  const g = new THREE.Group();
  const red = new THREE.MeshStandardMaterial({ color: '#b8473a', roughness: 0.6 }), tile = new THREE.MeshStandardMaterial({ color: '#3f4a4a', roughness: 0.7, flatShading: true }),
    base = new THREE.MeshStandardMaterial({ color: '#e7e1d4', roughness: 0.8 }), gold = new THREE.MeshStandardMaterial({ color: '#d4a63c', roughness: 0.3, metalness: 0.8 });
  const plat = new THREE.Mesh(new THREE.CylinderGeometry(5.2 * S, 5.6 * S, 1 * S, 6), base); plat.position.y = 0.5 * S; g.add(plat);
  for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2, c = new THREE.Mesh(new THREE.CylinderGeometry(0.3 * S, 0.3 * S, 3.6 * S, 8), red); c.position.set(Math.cos(a) * 4 * S, 2.8 * S, Math.sin(a) * 4 * S); g.add(c); }
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(4.5 * S, 4.5 * S, 0.5 * S, 6), red); ring.position.y = 4.7 * S; g.add(ring);
  const prof = [];
  for (let k = 0; k <= 12; k++) { const t = k / 12; prof.push(new THREE.Vector2((6.6 - 6.4 * Math.pow(t, 0.7)) * S + (t < 0.15 ? (0.15 - t) * 6 * S : 0), (4.9 + t * 4.2 - (t < 0.15 ? (0.15 - t) * 2 : 0)) * S)); }
  g.add(new THREE.Mesh(new THREE.LatheGeometry(prof, 6), tile));
  const fin = new THREE.Mesh(new THREE.SphereGeometry(0.45 * S, 12, 8), gold); fin.position.y = 9.4 * S; g.add(fin);
  g.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
  return { g, red };
}

// ---------- 纹理 ----------
function canvasTex(w, h, draw, opt = {}) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = opt.linear ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = opt.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
  t.anisotropy = 16; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
function windowTex(kind) {
  return canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#f4f0e8'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#e4ded2'; g.fillRect(0, h - 10, w, 10); // 楼板线
    if (kind === 'ribbon') {
      const gr = g.createLinearGradient(0, 30, 0, 96); gr.addColorStop(0, '#9fb3bd'); gr.addColorStop(1, '#6f8794');
      g.fillStyle = gr; g.fillRect(0, 32, w, 62);
      g.fillStyle = '#e9e5dc'; for (let x = 0; x < w; x += 32) g.fillRect(x, 32, 3, 62);
    } else if (kind === 'glass') {
      const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#a9bfc9'); gr.addColorStop(1, '#7893a0');
      g.fillStyle = gr; g.fillRect(0, 0, w, h - 10);
      g.fillStyle = 'rgba(255,255,255,0.55)'; for (let x = 0; x < w; x += 21) g.fillRect(x, 0, 2, h);
      g.fillStyle = '#dcd6ca'; g.fillRect(0, h - 10, w, 10);
    } else { // 宿舍：窗 + 阳台
      const gr = g.createLinearGradient(0, 28, 0, 96); gr.addColorStop(0, '#9db0ba'); gr.addColorStop(1, '#748a96');
      g.fillStyle = gr; g.fillRect(26, 28, 76, 66);
      g.fillStyle = '#ffffff'; g.fillRect(18, 78, 92, 18); g.fillStyle = '#d8d2c6'; g.fillRect(18, 94, 92, 3);
      g.fillStyle = '#eae6dd'; g.fillRect(62, 28, 4, 50);
    }
  });
}
function doorTex() { // 南门中门：朱红大门 + 金色门钉
  return canvasTex(512, 384, (g, w, h) => {
    g.fillStyle = '#8f2a22'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#a8342a'; g.beginPath(); g.moveTo(20, h); g.lineTo(20, 90); g.quadraticCurveTo(w / 2, -30, w - 20, 90); g.lineTo(w - 20, h); g.fill();
    g.fillStyle = '#5a1a15'; g.fillRect(w / 2 - 2, 40, 4, h - 40);
    g.fillStyle = '#d8b04c';
    for (let y = 110; y < h - 20; y += 28) for (let x = 44; x < w - 30; x += 28) { if (Math.abs(x - w / 2) < 14) continue; g.beginPath(); g.arc(x, y, 6, 0, 7); g.fill(); }
    for (const x of [w / 2 - 34, w / 2 + 34]) { g.beginPath(); g.arc(x, h * 0.6, 14, 0, 7); g.lineWidth = 5; g.strokeStyle = '#d8b04c'; g.stroke(); }
  }, { clamp: true });
}
function caihuaTex() { // 额枋彩画：青绿底 + 金线
  return canvasTex(1024, 64, (g, w, h) => {
    g.fillStyle = '#1f4f6b'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#2f7d6a'; for (let x = 0; x < w; x += 128) g.fillRect(x + 8, 8, 112, h - 16);
    g.strokeStyle = '#d9b44f'; g.lineWidth = 3; for (let x = 0; x < w; x += 128) { g.strokeRect(x + 8, 8, 112, h - 16); g.beginPath(); g.ellipse(x + 64, h / 2, 26, 14, 0, 0, 7); g.stroke(); }
    g.fillStyle = '#c23a2c'; g.fillRect(0, 0, w, 5); g.fillRect(0, h - 5, w, 5);
  });
}
function stoneTex() { // 北门：浅灰石材分格
  const t = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#cfccc5'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 32) for (let x = 0; x < w; x += 64) { const v = 196 + Math.floor(hash2(x, y) * 18); g.fillStyle = `rgb(${v},${v - 2},${v - 6})`; g.fillRect(x + 1, y + 1, 62, 30); }
  });
  t.repeat.set(5, 2); return t;
}
function taoTex() { // 桃苑：米色面砖，少量窗
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#e3d6bf'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(150,130,100,0.25)'; for (let y = 0; y < h; y += 8) g.fillRect(0, y, w, 1); for (let x = 0; x < w; x += 16) g.fillRect(x, 0, 1, h);
    g.fillStyle = '#56636c'; for (const [x, y] of [[40, 40], [150, 40], [40, 170], [150, 170]]) g.fillRect(x, y, 60, 36);
  });
}
function tex1818() { // 一层：玻璃店面 + 招牌；白色腰线；二层：红砖 + 竖窗
  return canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#b5583d'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(80,30,20,0.22)'; for (let y = 4; y < 150; y += 6) g.fillRect(0, y, w, 1);
    for (let x = 0; x < w; x += 128) for (const ox of [18, 74]) {
      g.fillStyle = '#e9e2d6'; g.fillRect(x + ox - 3, 30, 42, 102);
      const gr = g.createLinearGradient(0, 33, 0, 129); gr.addColorStop(0, '#4b5d6b'); gr.addColorStop(1, '#2c3843');
      g.fillStyle = gr; g.fillRect(x + ox, 33, 36, 96);
      g.fillStyle = 'rgba(220,228,232,0.55)'; g.fillRect(x + ox + 17, 33, 2, 96);
    }
    g.fillStyle = '#f4f1ec'; g.fillRect(0, 140, w, 14);
    g.fillStyle = '#2f3b46'; g.fillRect(0, 160, w, 96);
    for (let x = 0; x < w; x += 32) { g.fillStyle = '#d9d6cf'; g.fillRect(x, 160, 3, 96); }
    const shop = ['#f2c230', '#d8412f', '#ffffff', '#f2c230', '#2f7bbf', '#d8412f', '#ffffff', '#e86a2a'];
    for (let i = 0; i < 8; i++) { g.fillStyle = shop[i]; g.fillRect(i * 64 + 8, 166, 46, 14); }
    g.fillStyle = 'rgba(255,214,150,0.22)'; g.fillRect(0, 186, w, 70);
  });
}
function brickTex() {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#b25539'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(80,30,20,0.25)';
    for (let y = 6; y < h; y += 8) { g.fillRect(0, y, w, 1); for (let x = (y / 8 % 2) * 10; x < w; x += 20) g.fillRect(x, y - 7, 1, 7); }
    g.fillStyle = '#f3efe9'; g.fillRect(0, 0, w, 10);
  });
}
function plinthTex() { // 首层：石材墙面 + 落地玻璃
  return canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = '#e4ddd0'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(120,110,95,0.25)'; for (let y = 16; y < h; y += 16) g.fillRect(0, y, w, 1);
    for (let x = 12; x < w; x += 64) {
      const gr = g.createLinearGradient(0, 18, 0, 118); gr.addColorStop(0, '#41545f'); gr.addColorStop(1, '#25303a');
      g.fillStyle = '#b7b0a2'; g.fillRect(x - 3, 15, 46, 106); g.fillStyle = gr; g.fillRect(x, 18, 40, 100);
      g.fillStyle = 'rgba(210,220,225,0.5)'; g.fillRect(x + 19, 18, 2, 100); g.fillRect(x, 62, 40, 2);
    }
    g.fillStyle = '#a69f91'; g.fillRect(0, h - 8, w, 8);
  });
}
function noiseNormalTex(size = 512, scale = 24, seed = 7) {
  const hgt = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    // 可平铺：在环面上取样
    const a = x / size * Math.PI * 2, b = y / size * Math.PI * 2, R = scale / (2 * Math.PI);
    hgt[y * size + x] = fbm(Math.cos(a) * R + seed, Math.sin(a) * R + Math.cos(b) * R * 0.7 + 40, 4) + 0.5 * fbm(Math.sin(b) * R + 9, Math.cos(b) * R + 3, 3);
  }
  return canvasTex(size, size, (g) => {
    const im = g.createImageData(size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const hx = hgt[y * size + (x + 1) % size] - hgt[y * size + (x - 1 + size) % size];
      const hy = hgt[((y + 1) % size) * size + x] - hgt[((y - 1 + size) % size) * size + x];
      const nx = -hx * 6, ny = -hy * 6, nz = 1, L = Math.hypot(nx, ny, nz), o = (y * size + x) * 4;
      im.data[o] = (nx / L * 0.5 + 0.5) * 255; im.data[o + 1] = (ny / L * 0.5 + 0.5) * 255; im.data[o + 2] = (nz / L * 0.5 + 0.5) * 255; im.data[o + 3] = 255;
    }
    g.putImageData(im, 0, 0);
  }, { linear: true });
}
function pitchTex(sport) {
  if (sport === 'soccer') return canvasTex(1024, 660, (g, w, h) => {
    for (let i = 0; i < 12; i++) { g.fillStyle = i % 2 ? '#7fae5f' : '#73a456'; g.fillRect(i * w / 12, 0, w / 12 + 1, h); }
    g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 5; const m = 24;
    g.strokeRect(m, m, w - 2 * m, h - 2 * m); g.beginPath(); g.moveTo(w / 2, m); g.lineTo(w / 2, h - m); g.stroke();
    g.beginPath(); g.arc(w / 2, h / 2, 90, 0, 7); g.stroke();
    g.strokeRect(m, h / 2 - 200, 160, 400); g.strokeRect(w - m - 160, h / 2 - 200, 160, 400);
    g.strokeRect(m, h / 2 - 90, 55, 180); g.strokeRect(w - m - 55, h / 2 - 90, 55, 180);
  }, { clamp: true });
  if (sport === 'tennis') return canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#6e9b6a'; g.fillRect(0, 0, w, h); g.fillStyle = '#4c7ea6'; g.fillRect(40, 40, w - 80, h - 80);
    g.strokeStyle = '#fff'; g.lineWidth = 3; g.strokeRect(40, 40, w - 80, h - 80); g.strokeRect(40, 62, w - 80, h - 124);
    g.beginPath(); g.moveTo(w / 2, 36); g.lineTo(w / 2, h - 36); g.moveTo(140, 62); g.lineTo(140, h - 62); g.moveTo(w - 140, 62); g.lineTo(w - 140, h - 62); g.moveTo(140, h / 2); g.lineTo(w - 140, h / 2); g.stroke();
  });
  return canvasTex(512, 280, (g, w, h) => { // 篮球 / 其他
    g.fillStyle = '#5d9a8c'; g.fillRect(0, 0, w, h); g.fillStyle = '#c9845a'; g.fillRect(30, 30, w - 60, h - 60);
    g.fillStyle = '#5d9a8c'; g.fillRect(36, 36, w - 72, h - 72);
    g.strokeStyle = '#fff'; g.lineWidth = 3; g.strokeRect(36, 36, w - 72, h - 72);
    g.beginPath(); g.moveTo(w / 2, 36); g.lineTo(w / 2, h - 36); g.stroke(); g.beginPath(); g.arc(w / 2, h / 2, 34, 0, 7); g.stroke();
    g.fillStyle = '#c9845a'; g.fillRect(36, h / 2 - 34, 90, 68); g.fillRect(w - 126, h / 2 - 34, 90, 68);
    g.beginPath(); g.arc(36, h / 2, 120, -1.3, 1.3); g.stroke(); g.beginPath(); g.arc(w - 36, h / 2, 120, Math.PI - 1.3, Math.PI + 1.3); g.stroke();
  });
}
function trackTex() {
  return canvasTex(1024, 600, (g, w, h) => {
    const R = h / 2;
    const stadium = (inset) => { g.beginPath(); g.moveTo(R, inset); g.lineTo(w - R, inset); g.arc(w - R, R, R - inset, -Math.PI / 2, Math.PI / 2); g.lineTo(R, h - inset); g.arc(R, R, R - inset, Math.PI / 2, Math.PI * 1.5); g.closePath(); };
    g.fillStyle = '#bfdcae'; g.fillRect(0, 0, w, h);
    stadium(0); g.fillStyle = '#c8644b'; g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 2;
    for (let k = 1; k < 8; k++) { stadium(k * 9); g.stroke(); }
    stadium(76); g.save(); g.clip();
    for (let i = 0; i < 14; i++) { g.fillStyle = i % 2 ? '#7fae5f' : '#73a456'; g.fillRect(i * w / 14, 0, w / 14 + 1, h); }
    g.strokeStyle = 'rgba(255,255,255,0.9)'; g.lineWidth = 3;
    g.strokeRect(R - 40, 110, w - 2 * R + 80, h - 220); g.beginPath(); g.moveTo(w / 2, 110); g.lineTo(w / 2, h - 110); g.stroke();
    g.beginPath(); g.arc(w / 2, h / 2, 46, 0, 7); g.stroke(); g.restore();
  }, { clamp: true });
}
function textTex(lines, w, h, bg, opt = {}) {
  return canvasTex(w, h, (g) => {
    if (bg) { g.fillStyle = bg; g.fillRect(0, 0, w, h); }
    for (const L of lines) {
      g.font = L.font; g.fillStyle = L.color; g.textAlign = 'center'; g.textBaseline = 'middle';
      if (L.glow) { g.shadowColor = L.glow; g.shadowBlur = L.blur || 30; }
      g.letterSpacing = (L.ls || 0) + 'px'; g.fillText(L.t, w / 2, L.y); g.shadowBlur = 0;
    }
  }, { clamp: true, ...opt });
}

// ======================================================================
export async function buildWorld(D, SPOTS, opts = {}) {
  const R = rng(20261104);
  const scene = new THREE.Scene();
  const world = { scene, spots: SPOTS, hl: {}, hlK: { dorm: 1.5, boxue: 1.5, taoyuan: 0.5 }, targets: {}, signs: {} };
  const keepClear = [];   // [x, y, r]：不种树的范围
  const addHL = (key, mats) => { world.hl[key] = (world.hl[key] || []).concat(mats.map(m => ({ m, base: m.color.clone(), em: m.emissive ? m.emissive.clone() : null }))); };
  const campusRing = openRing(D.campus.sort((a, b) => Math.abs(area(b)) - Math.abs(area(a)))[0]);
  const inCampus = (x, y) => inPoly(x, y, campusRing);
  world.campusRing = campusRing;
  const inPark = (x, y) => inCampus(x, y) && y > 400 && x > -170;
  const inLawn = (x, y) => inCampus(x, y) && x > 180 && x < 560 && y > -10 && y < 400;

  // ---------- 高德数据：坐标换算 / 采样 ----------
  const AM = opts.amap;
  const [[a00, a01, a02], [a10, a11, a12]] = AM.A;
  const det = a00 * a11 - a01 * a10;
  const toPx = (x, y) => { const dx = x - a02, dy = y - a12; return [(a11 * dx - a01 * dy) / det, (-a10 * dx + a00 * dy) / det]; };
  const extRing = [[0, 0], [AM.W, 0], [AM.W, AM.H], [0, AM.H]].map(([px, py]) => [a00 * px + a01 * py + a02, a10 * px + a11 * py + a12]);
  const inExt = (x, y) => inPoly(x, y, extRing);
  world.inExt = inExt;
  const sampler = (bmp) => {
    const c = document.createElement('canvas'); c.width = bmp.width; c.height = bmp.height;
    const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, c.width, c.height).data, w = c.width, hh = c.height;
    return (x, y) => { const [px, py] = toPx(x, y), i = Math.floor(px / 2), j = Math.floor(py / 2); return i < 0 || j < 0 || i >= w || j >= hh ? -1 : d[(j * w + i) * 4]; };
  };
  const clsAt = sampler(AM.img.cls), treeAt = sampler(AM.img.tree), builtAt = sampler(AM.img.built);
  // 用户提供的新地图：红线校界、地名位置；卫星图推算的楼层与屋顶颜色
  const DT = AM.detail, POI = DT.poi, detailRing = DT.boundary;
  const inDetail = (x, y) => inPoly(x, y, detailRing);
  world.poi = POI;
  world.groundImg = AM.img.ground;
  const amWater = AM.water.map(w => ({ o: [w.o], i: w.h }));
  const waterAll = amWater.concat(D.water.filter(w => w.o.length && !inExt(...centroid(w.o[0]))));
  const waterRings = waterAll.map(w => w.o).flat();
  // 镜湖：校内最大水面
  const lake = amWater.filter(w => inCampus(...centroid(w.o[0]))).sort((a, b) => Math.abs(area(b.o[0])) - Math.abs(area(a.o[0])))[0].o[0];
  SPOTS[3].lake = centroid(openRing(lake));
  const osmBy = n => D.bld.find(b => b.n === n);
  if (osmBy('二食堂')) SPOTS[4].p = centroid(openRing(osmBy('二食堂').p));
  if (osmBy('南湖体育馆')) SPOTS[2].p = centroid(openRing(osmBy('南湖体育馆').p));

  // ---------- 地形 ----------
  const TR = 10, TW = Math.round((BX1 - BX0) / TR) + 1, TH = Math.round((BY1 - BY0) / TR) + 1;
  const hgt = new Float32Array(TW * TH);
  {
    const mk = (draw, blur) => {
      const a = new Raster(BX0, BY0, BX1 + TR, BY1 + TR, TR); draw(a);
      const b = document.createElement('canvas'); b.width = a.w; b.height = a.h; const g = b.getContext('2d', { willReadFrequently: true });
      g.filter = `blur(${blur}px)`; g.drawImage(a.c, 0, 0);
      const d = g.getImageData(0, 0, a.w, a.h).data; const out = new Float32Array(a.w * a.h);
      for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3] / 255; return { out, w: a.w };
    };
    const forest = mk(r => { for (const f of D.forest) r.fill([f]); }, 7);
    const flat = mk(r => { r.fill([campusRing], 160); for (const w of waterRings) r.fill([w], 80); for (const rd of D.road) if (rd.w >= 14) r.line(rd.p, 60); }, 6);
    for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) {
      const x = BX0 + i * TR, y = BY0 + j * TR, k = j * forest.w + i;
      const f = clamp(forest.out[k] * 1.4) * (1 - clamp(flat.out[k] * 1.6));
      hgt[j * TW + i] = f * (10 + 62 * fbm(x / 520 + 3.1, y / 520 - 1.7, 5) * fbm(x / 1300 + 7, y / 1300 + 2, 2) * 1.8);
    }
  }
  const hill = SPOTS[1].p;
  const FLOWER = ['#c7a3e6', '#f2a7c3', '#fbf4f6', '#f6d36b', '#e98aa8', '#a77fd6', '#7fa35a'];
  // 花带：沿等高线但被噪声扭曲成一条条不规则的花带，边界也不规则；最后一色是夹杂的绿叶
  const flowerAt = (x, y) => {
    const ex = (x - hill[0]) / 66, ey = (y - hill[1]) / 52, hd = Math.hypot(ex, ey);
    if (hd > 1.36 + 0.34 * (fbm(x / 45 + 3, y / 45 - 8, 3) - 0.5)) return -1;
    if (hash2(x * 1.7, y * 2.3) < 0.07) return 6;
    const v = hd * 3.0 + 1.9 * fbm(x / 34 + 7, y / 34 - 3, 3) + 0.35 * fbm(x / 9, y / 9, 2);
    return Math.floor(v * 2.1) % 6;
  };
  const H = (x, y) => {
    const fx = (x - BX0) / TR, fy = (y - BY0) / TR, i = Math.floor(fx), j = Math.floor(fy);
    let h = 0;
    if (i >= 0 && j >= 0 && i < TW - 1 && j < TH - 1) {
      const u = fx - i, v = fy - j, a = hgt[j * TW + i], b = hgt[j * TW + i + 1], c = hgt[(j + 1) * TW + i], d = hgt[(j + 1) * TW + i + 1];
      h = a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    }
    const dx = (x - hill[0]) / 66, dy = (y - hill[1]) / 52;
    const e = dx * dx + dy * dy;
    if (e < 9) h += 24 * Math.exp(-e * 1.15) * (0.9 + 0.2 * fbm(x / 30, y / 30, 2));
    return h;
  };
  world.H = H;

  // ---------- 地面贴图 ----------
  const groundPainter = (g, x0, y0, x1, y1, ppm) => {
    g.setTransform(ppm, 0, 0, ppm, -x0 * ppm, -y0 * ppm);
    const r2 = rng(99);
    const path = (rings) => { g.beginPath(); for (const r of rings) r.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.closePath(); };
    g.fillStyle = '#e1d8c0'; g.fillRect(x0, y0, x1 - x0, y1 - y0);
    // 田块拼贴
    const fc = ['#dbd2b6', '#d3d4ad', '#e4d9bc', '#ccd1a2', '#d8cdab', '#c9cf9f'];
    for (let i = 0; i < 2600; i++) {
      const x = lerp(BX0, BX1, r2()), y = lerp(BY0, BY1, r2());
      if (x < x0 - 200 || x > x1 + 200 || y < y0 - 200 || y > y1 + 200) continue;
      g.save(); g.translate(x, y); g.rotate(0.55 + (r2() - 0.5) * 0.3);
      g.fillStyle = fc[i % fc.length]; g.globalAlpha = 0.75; g.fillRect(-r2() * 90, -r2() * 40, 40 + r2() * 110, 20 + r2() * 50); g.restore();
    }
    g.globalAlpha = 1;
    g.fillStyle = '#d9d3c5'; for (const r of D.resi) { path([r]); g.fill(); }
    g.fillStyle = '#9fb17b'; for (const f of D.forest) { path([f]); g.fill(); }
    g.fillStyle = '#b4c486'; for (const f of D.green) { path([f]); g.fill(); }
    // 校园草坪
    path([campusRing]); g.fillStyle = '#b8c886'; g.fill();
    g.save(); path([campusRing]); g.clip();
    for (let i = 0; i < 9000; i++) {
      const x = lerp(-900, 1100, r2()), y = lerp(-900, 1000, r2());
      if (x < x0 || x > x1 || y < y0 || y > y1) continue;
      g.fillStyle = r2() < 0.5 ? 'rgba(150,170,100,0.25)' : 'rgba(205,210,150,0.25)';
      g.beginPath(); g.arc(x, y, 3 + r2() * 14, 0, 7); g.fill();
    }
    g.restore();
    // 高德 + 卫星合成地面
    g.save(); g.transform(a00, a10, a01, a11, a02, a12); g.imageSmoothingEnabled = true; g.drawImage(world.groundImg, 0, 0); g.restore();
    // 不显山花海：逐格涂色（与花丛实例同一个配色函数）
    for (let x = hill[0] - 110; x <= hill[0] + 110; x += 1.5) for (let y = hill[1] - 88; y <= hill[1] + 88; y += 1.5) {
      const k = flowerAt(x, y); if (k < 0) continue;
      g.fillStyle = FLOWER[k]; g.globalAlpha = k === 6 ? 0.5 : 0.8; g.fillRect(x - 0.8, y - 0.8, 1.6, 1.6);
    }
    g.globalAlpha = 1;
    // 校外生成建筑的铺装
    g.fillStyle = '#e4ddcf'; g.strokeStyle = '#e4ddcf'; g.lineJoin = 'round';
    for (const b of world.buildings) if (b.gen) { path([b.p]); g.lineWidth = 6; g.stroke(); g.fill(); }
    // 范围外的水底 + 岸线
    for (const w of D.water) {
      if (w.o.length && inExt(...centroid(w.o[0]))) continue;
      path([...w.o, ...w.i]); g.fillStyle = '#d8cdb0'; g.fill('evenodd'); g.lineWidth = 5; g.strokeStyle = '#d8cdb0'; g.stroke();
      path([...w.o, ...w.i]); g.fillStyle = '#577f93'; g.fill('evenodd');
    }
    for (const r of D.river) { if (inExt(...r.p[Math.floor(r.p.length / 2)])) continue; g.beginPath(); r.p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y))); g.lineCap = 'round'; g.lineJoin = 'round'; g.lineWidth = r.w + 5; g.strokeStyle = '#d8cdb0'; g.stroke(); g.lineWidth = r.w + 1; g.strokeStyle = '#577f93'; g.stroke(); }
    // 山影（hillshade）
    const hs = document.createElement('canvas'); hs.width = TW; hs.height = TH; const hg = hs.getContext('2d'); const im = hg.createImageData(TW, TH);
    for (let j = 1; j < TH - 1; j++) for (let i = 1; i < TW - 1; i++) {
      const gx = (hgt[j * TW + i + 1] - hgt[j * TW + i - 1]) / (2 * TR), gy = (hgt[(j + 1) * TW + i] - hgt[(j - 1) * TW + i]) / (2 * TR);
      const sh = clamp(0.5 + (-gx * 0.7 - gy * 0.7) * 1.6), o = (j * TW + i) * 4;
      const v = sh < 0.5 ? 0 : 255, a = Math.abs(sh - 0.5) * 2 * 120;
      im.data[o] = im.data[o + 1] = im.data[o + 2] = v; im.data[o + 3] = a;
    }
    hg.putImageData(im, 0, 0);
    g.imageSmoothingEnabled = true; g.drawImage(hs, BX0, BY0, TW * TR, TH * TR);
  };

  // ---------- 建筑：高德轮廓为主，OSM 补地标，校外按卫星建成区生成 ----------
  world.buildings = [];
  const LM = ['南湖体育馆', '南湖游泳馆', '二食堂', '体育学院'];
  const overlaps = (A_, B_) => A_.some(p => inPoly(p[0], p[1], B_)) || B_.some(p => inPoly(p[0], p[1], A_));
  const lmRings = D.bld.filter(b => LM.includes(b.n)).map(b => openRing(b.p));
  const amList = AM.buildings.concat(AM.extra.map(e => ({ ...e, extra: true })));
  const amRings = [];
  const dormByAi = new Map((DT.dorms || []).map(d => [d.b, d.n]));
  const bxRings = D.bld.filter(b => b.n && b.n.startsWith('博学楼')).map(b => openRing(b.p));
  const grpOf = (ai, o) => dormByAi.has(ai) ? 'dorm' : (DT.taoyuan && DT.taoyuan.b === ai) ? 'taoyuan' : bxRings.some(r => overlaps(o, r)) ? 'boxue' : null;
  for (const [ai, b] of amList.entries()) {
    const o = openRing(b.o); if (o.length < 3 || Math.abs(area(o)) < 25) continue;
    if (lmRings.some(r => overlaps(o, r))) continue;
    const c = centroid(o), dt = DT.bld[ai];
    const h = dt ? dt.h : (b.extra ? 26 : clamp(15 + 3.2 * b.wpx, 12, 40));
    const kind = b.B ? 'glass' : (c[0] < -130 ? 'dorm' : 'teach');
    world.buildings.push({ p: o, holes: (b.h || []).map(openRing), h, k: kind, am: true, B: b.B, floors: dt && dt.floors, roofSat: dt && dt.roof, fine: inDetail(c[0], c[1]), ai, grp: grpOf(ai, o), dname: dormByAi.get(ai) });
    amRings.push(o);
  }
  for (const [n, b] of D.bld.entries()) {
    const r = openRing(b.p); if (r.length < 3 || Math.abs(area(r)) < 20) continue;
    const c = centroid(r); if (c[0] < BX0 || c[0] > BX1 || c[1] < BY0 || c[1] > BY1) continue;
    if (LM.includes(b.n)) { world.buildings.push({ p: r, holes: [], h: 16, k: 'glass', n: b.n }); continue; }
    if (inExt(c[0], c[1]) && amRings.some(o => overlaps(r, o))) continue;
    const h = (b.k === 'dormitory' ? 21 : b.k === 'apartments' ? 30 : 16) * (0.9 + 0.2 * hash2(n, 7));
    world.buildings.push({ p: r, holes: [], h, k: b.k === 'dormitory' || b.k === 'apartments' ? 'dorm' : 'teach', n: b.n });
  }
  // 图书馆：镜湖西北岸的特殊造型建筑
  {
    let best = null, bd = 1e9;
    for (const b of world.buildings) if (b.B) { const c = centroid(b.p), d = Math.hypot(c[0] - SPOTS[3].p[0], c[1] - SPOTS[3].p[1]); if (d < bd) { bd = d; best = b; } }
    if (best && bd < 250) { best.lm = 3; best.n = '图书馆'; best.h = 30; SPOTS[3].p = centroid(best.p); }
  }
  // 道路线段空间索引
  const segs = [];
  for (const rd of D.road) if (rd.w >= 4) for (let i = 1; i < rd.p.length; i++) segs.push([rd.p[i - 1], rd.p[i], rd.w]);
  const CELL = 50, grid = new Map();
  segs.forEach((s, k) => {
    const x0 = Math.floor(Math.min(s[0][0], s[1][0]) / CELL), x1 = Math.floor(Math.max(s[0][0], s[1][0]) / CELL);
    const y0 = Math.floor(Math.min(s[0][1], s[1][1]) / CELL), y1 = Math.floor(Math.max(s[0][1], s[1][1]) / CELL);
    for (let i = x0; i <= x1; i++) for (let j = y0; j <= y1; j++) { const key = i + ',' + j; if (!grid.has(key)) grid.set(key, []); grid.get(key).push(k); }
  });
  const nearestSeg = (x, y, rad = 2, minW = 0) => {
    const ci = Math.floor(x / CELL), cj = Math.floor(y / CELL); let best = null, bd = 1e9;
    for (let i = ci - rad; i <= ci + rad; i++) for (let j = cj - rad; j <= cj + rad; j++) for (const k of grid.get(i + ',' + j) || []) {
      if (segs[k][2] < minW) continue; const d = segDist(x, y, segs[k][0], segs[k][1]); if (d < bd) { bd = d; best = segs[k]; }
    }
    return best ? { d: bd, ang: Math.atan2(best[1][1] - best[0][1], best[1][0] - best[0][0]), w: best[2] } : null;
  };
  world.nearestSeg = nearestSeg;
  // 校外：只在卫星建成区生成
  const occ = new Raster(-1500, -1500, 2000, 1700, 1);
  for (const rd of D.road) occ.line(rd.p, rd.w + (rd.w >= 14 ? 14 : 7));
  for (const w of waterAll) occ.fill([...w.o, ...w.i], 10);
  for (const p of D.pitch) occ.fill([p.p], 6);
  for (const p of D.track) occ.fill([p.p], 8);
  for (const f of D.forest) occ.fill([f]);
  for (const b of world.buildings) occ.fill([b.p], 14);
  occ.fill([campusRing], 20);
  occ.bake();
  let gid = 0;
  const okGround = (x, y) => { if (!inExt(x, y)) return false; const c = clsAt(x, y); return c === 1 && builtAt(x, y) > 120 && Math.hypot(x - SPOTS[0].p[0], y - SPOTS[0].p[1]) > 75; };
  const place = (cx, cy, ang, L, W, h, k, gap) => {
    if (!okGround(cx, cy) || !occ.rectFree(cx, cy, ang, L, W)) return false;
    occ.markRect(cx, cy, ang, L + 2 * gap, W + 2 * gap);
    world.buildings.push({ p: rectPts(cx, cy, ang, L, W), holes: [], h, k, gen: true, id: gid++ });
    return true;
  };
  for (const rd of D.road) {
    if (rd.w < 4 || rd.c.startsWith('trunk')) continue;
    const L = polyLen(rd.p); if (L < 30) continue;
    for (let side = -1; side <= 1; side += 2) for (let s = 6; s < L - 6; s += 5) {
      const [x, y, a] = alongPoly(rd.p, s), hh = hash2(Math.round(x / 23), Math.round(y / 29));
      const tall = y > 650 || x > 900;
      const [BL, BW, BH] = tall ? [26 + hh * 14, 14, 18 + hh * 40] : [11 + hh * 6, 9 + hh * 2, 6 + hh * 6];
      const off = rd.w / 2 + 5 + BW / 2, nx = -Math.sin(a) * side, ny = Math.cos(a) * side;
      if (place(x + nx * off, y + ny * off, a, BL, BW, BH, tall ? 'dorm' : 'house', tall ? 7 : 2.5)) s += BL;
    }
  }
  for (let x = -1150; x < 1350; x += 6) for (let y = -1150; y < 1250; y += 6) {
    if (builtAt(x, y) < 170) continue;
    const ns = nearestSeg(x, y, 3), a = ns ? ns.ang : 0.55, hh = hash2(x, y);
    const tall = y > 650 || x > 900;
    place(x, y, a, tall ? 24 : 10 + hh * 5, tall ? 14 : 8 + hh * 2, tall ? 18 + hh * 30 : 6 + hh * 5, tall ? 'dorm' : 'house', tall ? 6 : 2);
  }

  // 南门后方的小楼在建筑网格和屋顶设备生成前移除。
  const [gateX, gateY] = SPOTS[0].p;
  const gateBuildingIndex = world.buildings.findIndex(b => {
    if (!b.am || Math.abs(area(b.p)) >= 900) return false;
    const [x, y] = centroid(b.p);
    return Math.hypot(x - gateX, y - gateY) < 40;
  });
  if (gateBuildingIndex >= 0) world.buildings.splice(gateBuildingIndex, 1);

  // ---------- 材质 ----------
  const env = makeEnv(opts.renderer);
  scene.environment = env; scene.environmentIntensity = 0.55;
  const M = {
    wallDorm: new THREE.MeshStandardMaterial({ map: windowTex('dorm'), vertexColors: true, roughness: 0.85 }),
    wallTeach: new THREE.MeshStandardMaterial({ map: windowTex('ribbon'), vertexColors: true, roughness: 0.75 }),
    wallGlass: new THREE.MeshStandardMaterial({ map: windowTex('glass'), vertexColors: true, roughness: 0.35, metalness: 0.1 }),
    roof: new THREE.MeshStandardMaterial({ color: '#e2ddd2', roughness: 0.95, vertexColors: true }),
    parapet: new THREE.MeshStandardMaterial({ color: '#f1ede5', roughness: 0.9, vertexColors: true, side: THREE.DoubleSide }),
    edge: new THREE.LineBasicMaterial({ color: '#4f4a42', transparent: true, opacity: 0.22, depthWrite: false }),
    unit: new THREE.MeshStandardMaterial({ color: '#d8d4cc', roughness: 0.7 }),
    plinth: new THREE.MeshStandardMaterial({ map: plinthTex(), vertexColors: true, roughness: 0.6 }),
    trim: new THREE.MeshStandardMaterial({ color: '#f3efe7', roughness: 0.85, vertexColors: true, side: THREE.DoubleSide }),
    tank: new THREE.MeshStandardMaterial({ color: '#c9ccca', roughness: 0.5, metalness: 0.3 }),
  };
  world.M = M;
  // 建筑网格
  {
    const geo = { dorm: new Geo(true), teach: new Geo(true), glass: new Geo(true) }, roof = new Geo(true), par = new Geo(true), lines = [];
    const units = [], plinth = new Geo(true), trim = new Geo(true), tanks = [];
    const FX = { slab: [], fin: [], balc: [], rail: [], solar: [] };   // [x, y, z, ang, sx, sy, sz]
    // 卫星屋顶色 → 柔化后的模型色（顶点色与材质底色相乘，所以按比例换算）
    const roofBase = new THREE.Color('#e2ddd2');
    const roofTone = (rgb) => {
      const t = rgb.map((v, k) => Math.min(255, 1.12 * (0.7 * v + 0.3 * [232, 229, 222][k])) / 255);
      const c = new THREE.Color().setRGB(t[0], t[1], t[2], THREE.SRGBColorSpace);
      return [c.r / roofBase.r, c.g / roofBase.g, c.b / roofBase.b];
    };
    // 楼梯间 / 电梯机房：贴着长轴两端，避开内院和外沿
    const roofBlocks = (b, z, n) => {
      // 在屋顶上取离所有外沿和内院都最远的点（楼翼中线），再挑相距最远的两个
      const o = obb(b.p), cand = [], step = 3;
      for (let u = -o.L / 2; u <= o.L / 2; u += step) for (let v = -o.W / 2; v <= o.W / 2; v += step) {
        const x = o.cx + u * Math.cos(o.ang) - v * Math.sin(o.ang), y = o.cy + u * Math.sin(o.ang) + v * Math.cos(o.ang);
        if (!inPoly(x, y, b.p) || (b.holes || []).some(hr => inPoly(x, y, hr))) continue;
        const d = Math.min(ringDist(x, y, b.p), ...(b.holes || []).map(hr => ringDist(x, y, hr)));
        if (d >= 4.4) cand.push([x, y, d]);
      }
      if (!cand.length) return;
      cand.sort((p, q) => q[2] - p[2]);
      const pick = [cand[0]], want = b.k === 'dorm' ? 2 : 1 + (hash2(n, 31) > 0.4 ? 1 : 0);
      if (want > 1) { let far = null, fd = 0; for (const c of cand) { const dd = Math.hypot(c[0] - pick[0][0], c[1] - pick[0][1]); if (dd > fd) { fd = dd; far = c; } } if (far && fd > 20) pick.push(far); }
      for (const [x, y] of pick) {
        // 楼梯间朝向取所在楼翼的方向：比较沿两个主轴的净宽
        const ax = [Math.cos(o.ang), Math.sin(o.ang)], run = (dx, dy) => { let t = 0; while (t < 30 && inPoly(x + dx * t, y + dy * t, b.p) && !(b.holes || []).some(hr => inPoly(x + dx * t, y + dy * t, hr))) t += 1; return t; };
        const along = run(ax[0], ax[1]) + run(-ax[0], -ax[1]), across = run(-ax[1], ax[0]) + run(ax[1], -ax[0]);
        const a = along >= across ? o.ang : o.ang + Math.PI / 2;
        extrude(rectPts(x, y, a, 7.2, 5.0), 3.8, z, trim, trim, null, lines, [0.96, 0.95, 0.93]);
        extrude(rectPts(x, y, a, 7.8, 5.6), 0.35, z + 3.8, trim, trim, null, null, [0.9, 0.89, 0.87]);
        if (b.k === 'dorm') tanks.push([x + Math.cos(a) * 1.8, z + 4.15, y + Math.sin(a) * 1.8]);
      }
    };
    // 立面：每层楼板线脚；教学楼竖向壁柱；宿舍长边阳台
    const facade = (b, z0, ph, kind, n) => {
      const fl = Math.max(1, Math.round((b.h - ph) / 3.6)), fh = (b.h - ph) / fl;
      const rings = [[openRing(b.p), false], ...(b.holes || []).map(h => [openRing(h), true])];
      for (const [r, hole] of rings) {
        const sg = (area(r) > 0 ? 1 : -1) * (hole ? -1 : 1);
        for (let i = 0; i < r.length; i++) {
          const a = r[i], c = r[(i + 1) % r.length], dx = c[0] - a[0], dy = c[1] - a[1], L = Math.hypot(dx, dy);
          if (L < 3) continue;
          const ux = dx / L, uy = dy / L, nx = sg * dy / L, ny = -sg * dx / L, ang = Math.atan2(dy, dx);
          const mx = (a[0] + c[0]) / 2, my = (a[1] + c[1]) / 2;
          for (let k = 1; k < fl; k++) FX.slab.push([mx + nx * 0.2, my + ny * 0.2, z0 + ph + k * fh, ang, L + 0.4, 0.26, 0.4]);
          if (kind !== 'dorm') {
            const bay = kind === 'glass' ? 2.6 : 3.6, cnt = Math.floor(L / bay);
            for (let t = 0; t <= cnt; t++) {
              const s0 = (L - cnt * bay) / 2 + t * bay;
              FX.fin.push([a[0] + ux * s0 + nx * 0.28, a[1] + uy * s0 + ny * 0.28, z0 + ph + (b.h - ph) / 2, ang, 0.32, b.h - ph, 0.56]);
            }
          } else if (!hole && L > 12) {
            const bay = 3.6, cnt = Math.floor((L - 2) / bay);
            for (let t = 0; t < cnt; t++) {
              const s0 = (L - cnt * bay) / 2 + (t + 0.5) * bay, bx = a[0] + ux * s0, by = a[1] + uy * s0;
              for (let k = 0; k < fl; k++) {
                const zf = z0 + ph + k * fh;
                FX.balc.push([bx + nx * 0.65, by + ny * 0.65, zf + 0.09, ang, 3.0, 0.18, 1.3]);
                FX.rail.push([bx + nx * 1.27, by + ny * 1.27, zf + 0.6, ang, 3.0, 1.0, 0.1]);
              }
            }
          }
        }
      }
    };
    // 屋顶太阳能板：沿主轴成排，避开外沿、内院和楼梯间
    const solarRows = (b, z) => {
      const o = obb(b.p), ca = Math.cos(o.ang), sa = Math.sin(o.ang);
      for (let v = -o.W / 2 + 3; v <= o.W / 2 - 3; v += 3.4) for (let u = -o.L / 2 + 3; u <= o.L / 2 - 3; u += 2.2) {
        const x = o.cx + u * ca - v * sa, y = o.cy + u * sa + v * ca;
        if (!inPoly(x, y, b.p) || ringDist(x, y, b.p) < 2.6 || (b.holes || []).some(hr => inPoly(x, y, hr) || ringDist(x, y, hr) < 2.6)) continue;
        if (Math.abs(u) < 5 && Math.abs(v) < 4) continue;
        FX.solar.push([x, y, z + 0.6, o.ang, 2.0, 0.08, 1.6]);
      }
    };
    // 入口雨棚：选朝向道路、最长的外墙
    const canopy = (b, z0) => {
      const r = openRing(b.p), sg = area(r) > 0 ? 1 : -1; let best = null;
      for (let i = 0; i < r.length; i++) {
        const a = r[i], c = r[(i + 1) % r.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < 14) continue;
        const nx = sg * (c[1] - a[1]) / L, ny = -sg * (c[0] - a[0]) / L, mx = (a[0] + c[0]) / 2, my = (a[1] + c[1]) / 2;
        const ns = nearestSeg(mx + nx * 8, my + ny * 8); if (!ns || ns.d > 22) continue;
        const sc = L - ns.d * 1.5; if (!best || sc > best.sc) best = { sc, mx, my, nx, ny, ang: Math.atan2(c[1] - a[1], c[0] - a[0]), L };
      }
      if (!best) return;
      const w = Math.min(10, best.L * 0.35), cx = best.mx + best.nx * 2.3, cy = best.my + best.ny * 2.3;
      extrude(rectPts(cx, cy, best.ang, w, 4.6), 0.45, z0 + 3.9, trim, trim, null, lines, [0.95, 0.94, 0.92]);
      for (const s of [-1, 1]) {
        const px = cx + best.nx * 1.9 + Math.cos(best.ang) * s * (w / 2 - 0.4), py = cy + best.ny * 1.9 + Math.sin(best.ang) * s * (w / 2 - 0.4);
        extrude(rectPts(px, py, best.ang, 0.4, 0.4), 3.9, z0, trim, trim, null, null, [0.9, 0.89, 0.87]);
      }
    };
    const GG = {}, gg = k => GG[k] || (GG[k] = { geo: { dorm: new Geo(true), teach: new Geo(true), glass: new Geo(true) }, roof: new Geo(true) });
    const RT = [[1, 1, 1], [0.9, 0.93, 0.96], [0.95, 0.9, 0.85], [0.86, 0.9, 0.88], [1, 1, 1], [0.92, 0.92, 0.92]];
    const TINT = [[1, 1, 1], [1, 0.985, 0.96], [0.97, 0.96, 0.94], [1, 0.97, 0.93], [0.95, 0.95, 0.95]];
    for (const b of world.buildings) if (LM.includes(b.n) || b.lm !== undefined || b.grp === 'taoyuan') b.skip = true;
    world.buildings.forEach((b, i) => {
      if (b.skip) return;
      // 沿用移除前的索引，避免其他建筑的配色和屋顶设备改变。
      const n = gateBuildingIndex >= 0 && i >= gateBuildingIndex ? i + 1 : i;
      const z0 = H(...centroid(b.p)) * 0.9;
      const kind = b.k === 'dorm' || b.k === 'house' ? 'dorm' : (b.k === 'glass' ? 'glass' : 'teach');
      const G = b.grp ? gg(b.grp) : { geo, roof };
      const col = TINT[Math.floor(hash2(n, 1) * TINT.length)];
      const rcol = b.roofSat ? roofTone(b.roofSat) : RT[Math.floor(hash2(n, 5) * RT.length)];
      if (b.fine && b.k !== 'house') {
        // 精细：首层石材 + 落地窗（略外凸），上部按实际层数开窗，顶部挑檐
        const ph = kind === 'dorm' ? 3.6 : 4.4, ring = openRing(b.p), out = offsetRing(ring, 0.3);
        extrude(out, ph, z0, plinth, plinth, null, null, [1, 1, 1], kind === 'dorm' ? 5.2 : 6.4, ph, null, b.holes || []);
        ledge(offsetRing(ring, 0.45), ring, z0 + ph, trim, [0.96, 0.95, 0.93]);
        extrude(b.p, b.h - ph, z0 + ph, G.geo[kind], G.roof, par, lines, col, 3.3, 3.6, rcol, b.holes || []);
        extrudeWalls(offsetRing(ring, 0.42), false, 0.7, z0 + b.h - 0.7, trim, null, null, [0.97, 0.96, 0.94], 1, 1);
        ledge(offsetRing(ring, 0.42), ring, z0 + b.h, trim, [0.97, 0.96, 0.94]);
        if (Math.abs(area(b.p)) > 380) roofBlocks(b, z0 + b.h + 0.25, n);
        facade(b, z0, ph, kind, n);
        if (kind !== 'dorm' && hash2(n, 77) > 0.45) solarRows(b, z0 + b.h + 0.25);
        if (Math.abs(area(b.p)) > 600 && kind !== 'dorm') canopy(b, z0);
      } else {
        extrude(b.p, b.h, z0, G.geo[kind], G.roof, par, lines, col, 3.3, 3.5, rcol, b.holes || []);
      }
      const A = Math.abs(area(b.p));
      if (A > 250 && b.k !== 'house') {
        const o = obb(b.p), nU = Math.min(b.fine ? 7 : 4, 1 + Math.floor(A / (b.fine ? 320 : 500)));
        for (let k = 0; k < nU; k++) {
          const u = (hash2(n, k * 3 + 1) - 0.5) * o.L * 0.6, v = (hash2(n, k * 3 + 2) - 0.5) * o.W * 0.5;
          const x = o.cx + u * Math.cos(o.ang) - v * Math.sin(o.ang), y = o.cy + u * Math.sin(o.ang) + v * Math.cos(o.ang);
          if (inPoly(x, y, b.p) && !(b.holes || []).some(hr => inPoly(x, y, hr))) units.push([x, y, z0 + b.h + 0.25, o.ang, 2 + hash2(n, k) * 3, 1.5 + hash2(k, n) * 2]);
        }
      }
    });
    for (const k in geo) if (geo[k].p.length) {
      const m = new THREE.Mesh(geo[k].build(), k === 'dorm' ? M.wallDorm : k === 'teach' ? M.wallTeach : M.wallGlass);
      m.castShadow = m.receiveShadow = true; scene.add(m);
    }
    // 分组建筑单独成网格、单独材质，讲解时可以整组高亮
    for (const key in GG) {
      const mats = [];
      for (const k in GG[key].geo) if (GG[key].geo[k].p.length) {
        const mat = (k === 'dorm' ? M.wallDorm : k === 'teach' ? M.wallTeach : M.wallGlass).clone(); mats.push(mat);
        const m = new THREE.Mesh(GG[key].geo[k].build(), mat); m.castShadow = m.receiveShadow = true; scene.add(m);
      }
      if (GG[key].roof.p.length) { const rm = M.roof.clone(); mats.push(rm); const m = new THREE.Mesh(GG[key].roof.build(), rm); m.castShadow = m.receiveShadow = true; scene.add(m); }
      addHL(key, mats);
    }
    for (const [g, mat] of [[roof, M.roof], [par, M.parapet], [plinth, M.plinth], [trim, M.trim]]) { if (!g.p.length) continue; const m = new THREE.Mesh(g.build(), mat); m.castShadow = m.receiveShadow = true; scene.add(m); }
    {
      const box = new THREE.BoxGeometry(1, 1, 1), mx = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), e = new THREE.Euler();
      const FXM = {
        slab: new THREE.MeshStandardMaterial({ color: '#f4f0e8', roughness: 0.8 }),
        fin: new THREE.MeshStandardMaterial({ color: '#ece7dd', roughness: 0.8 }),
        balc: new THREE.MeshStandardMaterial({ color: '#f1ede5', roughness: 0.85 }),
        rail: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.7 }),
        solar: new THREE.MeshStandardMaterial({ color: '#2c3d57', roughness: 0.25, metalness: 0.5, envMapIntensity: 1.3 }),
      };
      for (const k in FX) {
        const list = FX[k]; if (!list.length) continue;
        const im = new THREE.InstancedMesh(box, FXM[k], list.length);
        list.forEach(([x, y, z, a, sx, sy, sz], i) => {
          if (k === 'solar') { e.set(-0.35, -a, 0, 'YXZ'); q.setFromEuler(e); } else q.setFromAxisAngle(up, -a);
          mx.compose(new THREE.Vector3(x, z, y), q, new THREE.Vector3(sx, sy, sz)); im.setMatrixAt(i, mx);
        });
        im.castShadow = im.receiveShadow = true; scene.add(im);
      }
      world.fxCount = Object.fromEntries(Object.entries(FX).map(([k, v]) => [k, v.length]));
    }
    const tg = new THREE.CylinderGeometry(1.2, 1.2, 2.2, 14).translate(0, 1.1, 0);
    const tk = new THREE.InstancedMesh(tg, M.tank, tanks.length), tmx = new THREE.Matrix4();
    tanks.forEach(([x, y, z], i) => { tmx.makeTranslation(x, y, z); tk.setMatrixAt(i, tmx); });
    tk.castShadow = tk.receiveShadow = true; scene.add(tk);
    const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3));
    scene.add(new THREE.LineSegments(lg, M.edge));
    const ug = new THREE.BoxGeometry(1, 1.6, 1); ug.translate(0, 0.8, 0);
    const um = new THREE.InstancedMesh(ug, M.unit, units.length), mm = new THREE.Matrix4(), q = new THREE.Quaternion();
    units.forEach(([x, y, z, a, sx, sz], i) => { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a); mm.compose(new THREE.Vector3(x, z, y), q, new THREE.Vector3(sx, 1, sz)); um.setMatrixAt(i, mm); });
    um.castShadow = um.receiveShadow = true; scene.add(um);
  }

  // ---------- 地形网格 + 地面贴图 ----------
  {
    const mkGround = (x0, y0, x1, y1, seg, texW, texH, ppm, yoff, po) => {
      const tex = canvasTex(texW, texH, (g) => groundPainter(g, x0, y0, x1, y1, ppm), { clamp: true });
      const geo = new THREE.PlaneGeometry(x1 - x0, y1 - y0, Math.round((x1 - x0) / seg), Math.round((y1 - y0) / seg));
      geo.rotateX(-Math.PI / 2); geo.translate((x0 + x1) / 2, 0, (y0 + y1) / 2);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) pos.setY(i, H(pos.getX(i), pos.getZ(i)) + yoff);
      geo.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 1, polygonOffset: !!po, polygonOffsetFactor: po || 0, polygonOffsetUnits: po ? po * 2 : 0 });
      const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; scene.add(m); return m;
    };
    mkGround(BX0, BY0, BX1, BY1, 10, 4100, 3600, 1, 0, 0);
    mkGround(DX0, DY0, DX1, DY1, 5, 8192, 8192, 8192 / (DX1 - DX0), 0, -1);
    const far = new THREE.Mesh(new THREE.PlaneGeometry(40000, 40000), new THREE.MeshStandardMaterial({ color: '#ddd4bb', roughness: 1 }));
    far.rotation.x = -Math.PI / 2; far.position.y = -0.6; far.receiveShadow = true; scene.add(far);
  }

  // ---------- 道路 ----------
  {
    const fill = new Geo(), edge = new Geo(), mark = new Geo(), foot = new Geo(), major = new Geo();
    const yf = o => (x, y) => H(x, y) + o;
    for (const rd of D.road) {
      if (rd.w <= 3) { ribbon(rd.p, rd.w, yf(0.08), foot); continue; }
      const big = rd.w >= 13;
      ribbon(rd.p, rd.w + 1.4, yf(0.06), edge);
      ribbon(rd.p, rd.w, yf(0.12), big ? major : fill);
      if (big) { // 中线虚线
        const L = polyLen(rd.p);
        for (let s = 0; s < L - 6; s += 14) { const a = alongPoly(rd.p, s), b = alongPoly(rd.p, s + 6); ribbon([[a[0], a[1]], [b[0], b[1]]], 0.35, yf(0.18), mark); }
      }
    }
    const add = (g, color, po) => { const m = new THREE.Mesh(g.build(), new THREE.MeshStandardMaterial({ color, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: po, polygonOffsetUnits: po * 3 })); m.receiveShadow = true; scene.add(m); };
    add(edge, '#c7bfae', -2); add(foot, '#ebe2cf', -2); add(fill, '#f6f3ec', -3); add(major, '#d3cfc6', -3); add(mark, '#ffffff', -4);
  }

  // ---------- 水 ----------
  {
    const nTex = noiseNormalTex(512, 18);
    nTex.repeat.set(1, 1);
    const wm = new THREE.MeshStandardMaterial({ color: '#6fa3bd', roughness: 0.06, metalness: 0.0, normalMap: nTex, normalScale: new THREE.Vector2(0.35, 0.35),
      envMapIntensity: 1.5, transparent: true, opacity: 0.9, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -12 });
    world.waterTex = nTex;
    const g = new Geo();
    for (const w of waterAll) for (const o of w.o) flatPoly(o, w.i.filter(h => inPoly(h[0][0], h[0][1], o)), 0.15, g, (x, y) => [x / 60, y / 60]);
    for (const r of D.river) {
      if (inExt(...r.p[Math.floor(r.p.length / 2)])) continue;
      const tmp = new Geo(); ribbon(r.p, r.w + 1.5, () => 0.15, tmp);
      for (let i = 0; i < tmp.p.length; i += 3) { g.p.push(tmp.p[i], tmp.p[i + 1], tmp.p[i + 2]); g.n.push(0, 1, 0); g.uv.push(tmp.p[i] / 60, tmp.p[i + 2] / 60); }
    }
    const m = new THREE.Mesh(g.build(), wm); m.receiveShadow = true; scene.add(m);
  }

  // ---------- 球场 / 跑道 ----------
  {
    const groups = new Map();
    const addPitch = (ring, tex, rep, y) => {
      const o = obb(ring), c = Math.cos(o.ang), s = Math.sin(o.ang);
      const uvf = (x, yy) => { const dx = x - o.cx, dy = yy - o.cy; return [((dx * c + dy * s) / o.L + 0.5) * rep[0](o), ((-dx * s + dy * c) / o.W + 0.5) * rep[1](o)]; };
      if (!groups.has(tex)) groups.set(tex, new Geo());
      flatPoly(ring, [], y, groups.get(tex), uvf);
    };
    const T = { soccer: pitchTex('soccer'), tennis: pitchTex('tennis'), bb: pitchTex('bb'), track: trackTex() };
    for (const p of D.pitch) {
      const sp = p.s === 'soccer' ? 'soccer' : p.s === 'tennis' ? 'tennis' : 'bb';
      const rep = sp === 'soccer' ? [() => 1, () => 1] : sp === 'tennis' ? [o => Math.max(1, Math.round(o.L / 36)), o => Math.max(1, Math.round(o.W / 18))] : [o => Math.max(1, Math.round(o.L / 30)), o => Math.max(1, Math.round(o.W / 17))];
      addPitch(p.p, T[sp], rep, 0.2);
    }
    for (const p of D.track) addPitch(p.p, T.track, [() => 1, () => 1], 0.22);
    for (const [tex, g] of groups) {
      const m = new THREE.Mesh(g.build(), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -14 }));
      m.receiveShadow = true; scene.add(m);
    }
    // 主运动场看台
    const tr = D.track.map(t => ({ t, c: centroid(t.p) })).sort((a, b) => Math.hypot(a.c[0] - SPOTS[2].p[0], a.c[1] - SPOTS[2].p[1]) - Math.hypot(b.c[0] - SPOTS[2].p[0], b.c[1] - SPOTS[2].p[1]))[0];
    if (tr) {
      const o = obb(tr.t.p), side = 1, stand = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color: '#efebe3', roughness: 0.8 }), seat = new THREE.MeshStandardMaterial({ color: '#c9584a', roughness: 0.7 });
      for (let k = 0; k < 5; k++) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(o.L * 0.55, 1.2 + k * 1.2, 2.4), k % 2 ? seat : mat);
        b.position.set(0, (1.2 + k * 1.2) / 2, (o.W / 2 + 3 + k * 2.4) * side); b.castShadow = b.receiveShadow = true; stand.add(b);
      }
      const roofB = new THREE.Mesh(new THREE.BoxGeometry(o.L * 0.58, 0.5, 14), mat); roofB.position.set(0, 9, (o.W / 2 + 8) * side); roofB.castShadow = true; stand.add(roofB);
      stand.position.set(o.cx, 0, o.cy); stand.rotation.y = -o.ang; scene.add(stand);
    }
  }

  // ---------- 地标 ----------
  const accent = new THREE.Color('#e5533c');
  const regHL = addHL;
  // 01 南门：横跨入口道路，位置与宽度按两侧建筑的净空自动适配
  {
    const p0 = SPOTS[0].p, ns = nearestSeg(p0[0], p0[1], 3, 10);
    const ang = ns ? ns.ang : -0.5, ax = [Math.cos(ang), Math.sin(ang)];
    let nrm = [-ax[1], ax[0]]; const cc = centroid(campusRing);
    if ((cc[0] - p0[0]) * nrm[0] + (cc[1] - p0[1]) * nrm[1] < 0) nrm = [-nrm[0], nrm[1] * -1]; // 指向校内
    // 校外生成的楼不得挡在门前
    for (let k = world.buildings.length - 1; k >= 0; k--) { const b = world.buildings[k]; if (b.gen && b.p.some(q => Math.hypot(q[0] - p0[0], q[1] - p0[1]) < 80)) world.buildings.splice(k, 1); }
    const gr = new Raster(p0[0] - 120, p0[1] - 120, p0[0] + 120, p0[1] + 120, 0.5);
    for (const b of world.buildings) gr.fill([b.p], 2);
    gr.bake();
    const clear = (c) => { // 沿门轴向两侧的净空（取较小值）
      let best = 99;
      for (const sd of [-1, 1]) for (const dv of [-3, 0, 3]) {
        let d = 0; for (; d < 60; d += 0.5) { const x = c[0] + ax[0] * d * sd + nrm[0] * dv, y = c[1] + ax[1] * d * sd + nrm[1] * dv; if (gr.at(x, y)) break; }
        best = Math.min(best, d);
      }
      return best;
    };
    const edge = ns ? ns.w / 2 - ns.d + 7 : 8; let bestC = null, bestV = -1e9;
    // 让门洞正对入口道路：沿门轴两侧道路宽度对称，同时保证两侧净空
    const roadRun = (c, sd) => { let d = 0; for (; d < 25; d += 0.5) { const x = c[0] + ax[0] * d * sd, y = c[1] + ax[1] * d * sd, k = clsAt(x, y); if (k !== 4 && k !== 3) break; } return d; };
    for (let k = edge; k < edge + 30; k += 1) for (let lat = -14; lat <= 14; lat += 0.5) {
      const c = [p0[0] + nrm[0] * k + ax[0] * lat, p0[1] + nrm[1] * k + ax[1] * lat];
      const cl = clear(c); if (cl < 14) continue;
      const v = Math.min(cl, 19) - 1.2 * Math.abs(roadRun(c, 1) - roadRun(c, -1)) - 0.35 * (k - edge);
      if (v > bestV) { bestV = v; bestC = c; }
    }
    if (!bestC) bestC = [p0[0] + nrm[0] * edge, p0[1] + nrm[1] * edge];
    const p = bestC; SPOTS[0].p = p;
    const cl = clear(p), S = clamp((cl - 1) / 18, 0.6, 1.0), Lw = clamp((cl - 1) / S - 18.5, 3, 26);
    const outV = [-nrm[0], -nrm[1]], fz = (outV[0] * -Math.sin(ang) + outV[1] * Math.cos(ang)) > 0 ? 1 : -1;   // 本地 +z 是否朝校外
    const gate = new THREE.Group(), MM = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.7, ...o });
    const red = MM('#a8322a', { roughness: 0.6 }), wallRed = MM('#c8705a', { roughness: 0.85 }), tile = MM('#454d57', { roughness: 0.75, flatShading: true }),
      stone = MM('#d8d3c8', { roughness: 0.8 }), beamC = new THREE.MeshStandardMaterial({ map: caihuaTex(), roughness: 0.6 }), dark = MM('#263744');
    const box = (w, h, d, x, y, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); gate.add(b); return b; };
    box(37, 0.6, 14, 0, 0.3, 0, stone);                                                         // 台基
    for (const x of [-13.5, -5, 5, 13.5]) for (const z of [-4.2, 4.2]) { const c = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.56, 7.6, 16), red); c.position.set(x, 4.4, z); gate.add(c); }
    for (const sx of [-1, 1]) box(0.6, 7.2, 8.4, sx * 5, 4.2, 0, red);                          // 中门两侧红墙
    const dm = new THREE.MeshStandardMaterial({ map: doorTex(), roughness: 0.6, side: THREE.DoubleSide });
    const door = new THREE.Mesh(new THREE.PlaneGeometry(9.4, 6.9), dm); door.position.set(0, 4.05, 0); gate.add(door);
    for (const z of [-4.5, 4.5]) box(29.4, 1.3, 0.35, 0, 7.75, z, beamC);                       // 额枋彩画
    for (const x of [-14.4, 14.4]) box(0.35, 1.3, 9.0, x, 7.75, 0, beamC);
    box(30.4, 0.9, 9.8, 0, 8.85, 0, dark);                                                      // 斗拱层
    // 歇山顶：下部四坡 + 上部两坡 + 正脊
    {
      const G = new Geo(), Wd = 35, Dd = 13.4, y0 = 9.3, yH = 12.4, yR = 14.4, wr = 23, dr = 3.4;
      const nrmOf = (a, b, c) => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(...n) || 1; return n.map(q => q / l); };
      const Q = (a, b, c, d, out) => { let n = nrmOf(a, b, c); if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) n = n.map(q => -q); G.quad(a, b, c, d, n, [0, 0], [1, 0], [1, 1], [0, 1]); };
      const T3 = (a, b, c, out) => { let n = nrmOf(a, b, c); if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) n = n.map(q => -q); G.tri(a, b, c, n, [0, 0], [1, 0], [0.5, 1]); };
      const e = (x, z) => [x * Wd / 2, y0, z * Dd / 2], h = (x, z) => [x * wr / 2, yH, z * dr / 2], r_ = x => [x * wr / 2, yR, 0];
      for (const sz of [-1, 1]) { Q(e(-1, sz), e(1, sz), h(1, sz), h(-1, sz), [0, 0.5, sz]); Q(h(-1, sz), h(1, sz), r_(1), r_(-1), [0, 1, sz]); }
      for (const sx of [-1, 1]) { Q(e(sx, -1), e(sx, 1), h(sx, 1), h(sx, -1), [sx, 0.5, 0]); }
      const roofM = new THREE.Mesh(G.build(), tile); roofM.material.side = THREE.DoubleSide; gate.add(roofM);
      const gab = new Geo(); for (const sx of [-1, 1]) { const a = h(sx, -1), b = h(sx, 1), c = r_(sx); let n = [sx, 0, 0]; gab.tri(a, b, c, n, [0, 0], [1, 0], [0.5, 1]); }
      gate.add(new THREE.Mesh(gab.build(), new THREE.MeshStandardMaterial({ color: '#8a2c24', roughness: 0.7, side: THREE.DoubleSide })));
      box(Wd + 0.8, 0.4, Dd + 0.8, 0, y0 - 0.1, 0, dark);                                     // 檐口
      box(wr + 1.2, 0.7, 0.7, 0, yR + 0.25, 0, tile);                                         // 正脊
      for (const sx of [-1, 1]) box(0.9, 1.6, 0.7, sx * (wr / 2 + 0.3), yR + 0.9, 0, tile);    // 吻兽
    }
    // 匾额
    const plq = textTex([{ t: '中国矿业大学', font: '700 120px "MiSans VF"', color: '#e3bd62', y: 128, ls: 10 }], 1024, 256, '#243447');
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(6.4, 1.6), new THREE.MeshStandardMaterial({ map: plq, roughness: 0.5, emissive: '#ffffff', emissiveMap: plq, emissiveIntensity: 0.15 }));
    pl.position.set(0, 8.85, fz * 4.92); pl.rotation.y = fz > 0 ? 0 : Math.PI; gate.add(pl);
    // 两侧红墙 + 灰瓦墙帽
    for (const sx of [-1, 1]) { box(Lw, 3.8, 0.9, sx * (18.5 + Lw / 2), 1.9, 0, wallRed); box(Lw + 0.4, 0.55, 1.7, sx * (18.5 + Lw / 2), 4.08, 0, tile); }
    // 石狮
    for (const sx of [-1, 1]) {
      const L = new THREE.Group(); L.position.set(sx * 16.8, 0, fz * 7.2); gate.add(L);
      const a = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.0, 2.6), stone); a.position.y = 0.5; L.add(a);
      const b = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.7, 2.0), stone); b.position.set(0, 1.85, -fz * 0.2); L.add(b);
      const hd = new THREE.Mesh(new THREE.SphereGeometry(0.9, 10, 8), stone); hd.position.set(0, 3.0, fz * 0.45); L.add(hd);
    }
    // 门前石墩
    for (let x = -7; x <= 7; x += 2) { const d = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.5, 0.6, 12), stone); d.position.set(x, 0.3, fz * (8.5 + Math.abs(x) * 0.22)); gate.add(d); }
    gate.traverse(m => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });
    gate.position.set(p[0], H(p[0], p[1]), p[1]);
    gate.rotation.y = -ang; gate.scale.setScalar(S);
    scene.add(gate); SPOTS[0].top = 15.6 * S; SPOTS[0].gateHalf = (18.5 + Lw) * S;
    keepClear.push([p[0] + outV[0] * 9 * S, p[1] + outV[1] * 9 * S, 14 * S]);
    const S_ = S;
    world.gates = [{ p, ang, out: [-nrm[0], -nrm[1]], top: 15.6 * S_, half: (18.5 + Lw) * S_ }];
  }
  // 东门、北门：OSM 标注点 → 对齐到入口道路中线；门轴平行于门外的城市道路
  {
    const KX = 111320 * Math.cos(34.2155 * Math.PI / 180), KY = 110574;
    const loc = (la, lo) => [(lo - 117.139) * KX, (34.2155 - la) * KY];
    const cc = centroid(campusRing);
    const roadAng = (p, keys) => {
      let best = null, bd = 1e9;
      for (const r of D.road) { if (!r.n || !keys.some(k => r.n.includes(k))) continue;
        for (let i = 1; i < r.p.length; i++) { const d = segDist(p[0], p[1], r.p[i - 1], r.p[i]); if (d < bd) { bd = d; best = [r.p[i - 1], r.p[i]]; } } }
      return best ? Math.atan2(best[1][1] - best[0][1], best[1][0] - best[0][0]) : 0;
    };
    const centerOn = (p, ang) => {   // 与门轴相交、且大致垂直于门轴的道路 → 交点取平均
      const ax = [Math.cos(ang), Math.sin(ang)], nr = [-ax[1], ax[0]], us = [];
      for (const r of D.road) { if (r.w < 4 || r.c.startsWith('trunk')) continue;
        for (let i = 1; i < r.p.length; i++) {
          const a = r.p[i - 1], b = r.p[i], va = (a[0] - p[0]) * nr[0] + (a[1] - p[1]) * nr[1], vb = (b[0] - p[0]) * nr[0] + (b[1] - p[1]) * nr[1];
          if ((va > 0) === (vb > 0)) continue;
          const t = va / (va - vb), x = a[0] + (b[0] - a[0]) * t - p[0], y = a[1] + (b[1] - a[1]) * t - p[1], u = x * ax[0] + y * ax[1];
          const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dir = Math.abs(((b[0] - a[0]) * ax[0] + (b[1] - a[1]) * ax[1]) / L);
          if (Math.abs(u) < 24 && dir < 0.5) us.push(u);
        } }
      if (!us.length) return p;
      const m = us.reduce((s, v) => s + v, 0) / us.length; return [p[0] + ax[0] * m, p[1] + ax[1] * m];
    };
    const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.6, ...o });
    const sign = (w, h, big, small) => {
      const tx = textTex([{ t: big, font: '700 128px "MiSans VF"', color: '#e3bd62', y: 100, ls: 22 },
        { t: small, font: '600 34px "Grotesk"', color: '#cfae63', y: 186, ls: 9 }], 2048, 222, '#2c3138');
      return new THREE.MeshStandardMaterial({ map: tx, roughness: 0.4, metalness: 0.2, emissive: '#ffffff', emissiveMap: tx, emissiveIntensity: 0.22 });
    };
    const box = (g, w, h, d, x, y, z, m) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); b.castShadow = b.receiveShadow = true; g.add(b); return b; };
    const EN = 'CHINA UNIVERSITY OF MINING AND TECHNOLOGY';
    // 北门：石材大门框（横梁红字）、中墩校徽、两侧门卫楼、门前日晷广场
    const northGate = (fz) => {
      const g = new THREE.Group(), st = new THREE.MeshStandardMaterial({ map: stoneTex(), roughness: 0.75 }), dark = mat('#3a4048', { roughness: 0.5, metalness: 0.3 });
      const stone = mat('#d3cfc6', { roughness: 0.8 });
      for (const sx of [-1, 1]) { box(g, 10, 14.5, 9, sx * 31, 7.25, 0, st); box(g, 10, 6.5, 8, sx * 42, 3.25, 0, st); }
      box(g, 72, 4.6, 7, 0, 12.2, 0, st);                             // 横梁
      box(g, 12, 9.9, 7, 0, 4.95, 0, st);                             // 中墩
      for (const sx of [-1, 1]) { box(g, 18, 0.5, 5, sx * 16, 8.6, 0, dark); box(g, 17, 0.25, 4.4, sx * 16, 8.25, 0, mat('#e6e9eb', { emissive: '#ffffff', emissiveIntensity: 0.15 })); }
      const em = textTex([{ t: '矿', font: '700 170px "MiSans VF"', color: '#d9b44f', y: 140 }], 256, 256, '#2a3440');
      const disc = new THREE.Mesh(new THREE.CircleGeometry(2.3, 40), new THREE.MeshStandardMaterial({ map: em, roughness: 0.5 }));
      disc.position.set(0, 6.2, fz * 3.52); disc.rotation.y = fz > 0 ? 0 : Math.PI; g.add(disc);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.35, 0.14, 8, 40), mat('#b89a4a', { metalness: 0.6, roughness: 0.35 }));
      ring.position.copy(disc.position); ring.rotation.y = disc.rotation.y; g.add(ring);
      const tt = textTex([{ t: '中  国  矿  业  大  学', font: '700 150px "MiSans VF"', color: '#c2302a', y: 128, ls: 30 }], 2048, 256, null);
      const tp = new THREE.Mesh(new THREE.PlaneGeometry(46, 5.75), new THREE.MeshStandardMaterial({ map: tt, transparent: true, roughness: 0.6 }));
      tp.position.set(0, 12.3, fz * 3.52); tp.rotation.y = fz > 0 ? 0 : Math.PI; g.add(tp);
      for (const sx of [-1, 1]) {   // 石狮
        const L = new THREE.Group(); L.position.set(sx * 22, 0, fz * 6); g.add(L);
        const a = new THREE.Mesh(new THREE.BoxGeometry(2.0, 1.0, 2.4), stone); a.position.y = 0.5; L.add(a);
        const b2 = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.6, 1.8), stone); b2.position.y = 1.8; L.add(b2);
        const hd = new THREE.Mesh(new THREE.SphereGeometry(0.85, 10, 8), stone); hd.position.set(0, 2.9, fz * 0.4); L.add(hd);
      }
      // 日晷广场
      const dz = fz * 26;
      const base = new THREE.Mesh(new THREE.CylinderGeometry(13, 13.4, 0.5, 48), stone); base.position.set(0, 0.25, dz); g.add(base);
      const dial = new THREE.Mesh(new THREE.CylinderGeometry(8, 8.4, 1.3, 48), mat('#bcb7ad', { roughness: 0.85 })); dial.position.set(0, 1.15, dz); g.add(dial);
      const nd = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.3, 10, 8), mat('#d9dde0', { metalness: 0.7, roughness: 0.3 }));
      nd.position.set(0, 5.6, dz); nd.rotation.x = -fz * 0.52; g.add(nd);
      return { g, top: 15.5, half: 47 };
    };
    // 东门：四柱三开间（石材 + 深色额枋）
    const eastGate = () => {
      const g = new THREE.Group(), stone = mat('#e7e1d5', { roughness: 0.55 }), dark = mat('#2c3138', { roughness: 0.45, metalness: 0.25 }), red = mat('#a8473a');
      for (const x of [-17, -7, 7, 17]) {
        const hc = Math.abs(x) < 10 ? 13.5 : 10.5;
        box(g, 3.6, 0.8, 3.6, x, 0.4, 0, stone); box(g, 2.6, hc, 2.6, x, hc / 2 + 0.8, 0, stone);
      }
      box(g, 17, 2.6, 3.0, 0, 14.6, 0, dark);                      // 中间额枋（门匾）
      for (const sx of [-1, 1]) { box(g, 11.6, 1.6, 2.8, sx * 12, 11.9, 0, dark); box(g, 12.4, 0.5, 4.0, sx * 12, 12.95, 0, stone); }
      box(g, 19, 0.6, 4.6, 0, 16.2, 0, stone);
      box(g, 1.2, 1.2, 1.2, 0, 17.1, 0, red);                      // 顶部点缀
      const sm = sign(15, 2.0, '中 国 矿 业 大 学', EN);
      for (const sd of [1, -1]) { const pl = new THREE.Mesh(new THREE.PlaneGeometry(15, 1.95), sm); pl.position.set(0, 14.6, sd * 1.52); if (sd < 0) pl.rotation.y = Math.PI; g.add(pl); }
      return { g, top: 17.7, half: 20 };
    };
    for (const [la, lo, keys, make] of [[34.22098, 117.14406, ['三环'], northGate]]) {
      const p0 = loc(la, lo), ang = roadAng(p0, keys), p = centerOn(p0, ang);
      let out = [-Math.sin(ang), Math.cos(ang)];
      if ((cc[0] - p[0]) * out[0] + (cc[1] - p[1]) * out[1] > 0) out = [-out[0], -out[1]];
      const fz = (out[0] * -Math.sin(ang) + out[1] * Math.cos(ang)) > 0 ? 1 : -1;
      const { g, top, half } = make(fz);
      keepClear.push([p[0] + out[0] * 26, p[1] + out[1] * 26, 16]);
      g.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
      g.position.set(p[0], H(p[0], p[1]), p[1]); g.rotation.y = -ang; scene.add(g);
      world.gates.push({ p, ang, out, top, half });
    }
    world.boundary = detailRing;
  }
  // 02 不显山 · 同功亭
  {
    const p = SPOTS[1].p, { g, red } = makePavilion(2.2);
    const hx = p[0], hy = p[1]; g.position.set(hx, H(hx, hy), hy); g.rotation.y = 0.3; scene.add(g);
    SPOTS[1].top = 23; regHL('buxian', [red]);
  }
  // 03 体育馆（拱顶）
  {
    const gym = world.buildings.find(b => b.n === '南湖体育馆') || world.buildings.filter(b => b.k === 'sports')[0];
    const mk = (b, hW, rise, hlIndex) => {
      b.skip = true;
      const o = obb(b.p), g = new THREE.Group();
      const wall = new THREE.MeshStandardMaterial({ map: windowTex('glass'), roughness: 0.3, metalness: 0.1 });
      wall.map = wall.map.clone(); wall.map.repeat.set(o.L / 3.3, hW / 3.5); wall.map.needsUpdate = true;
      const roofM = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, color: '#eef0f1', roughness: 0.35, metalness: 0.35, map: canvasTex(64, 512, (gg, w, h) => { gg.fillStyle = '#f3f4f4'; gg.fillRect(0, 0, w, h); gg.fillStyle = '#c9ced2'; for (let y = 0; y < h; y += 32) gg.fillRect(0, y, w, 4); }) });
      const body = new THREE.Mesh(new THREE.BoxGeometry(o.L, hW, o.W), wall); body.position.y = hW / 2; g.add(body);
      const rr = (o.W * o.W / 4 + rise * rise) / (2 * rise), th = 2 * Math.asin(o.W / 2 / rr);
      const vault = new THREE.Mesh(new THREE.CylinderGeometry(rr, rr, o.L + 4, 48, 1, true, Math.PI / 2 - th / 2, th), roofM);
      vault.rotation.z = Math.PI / 2; vault.rotation.y = 0; vault.position.y = hW - (rr - rise);
      const vg = new THREE.Group(); vg.add(vault); vg.rotation.x = 0; g.add(vg);
      const capM = new THREE.MeshStandardMaterial({ color: '#d7dbde', roughness: 0.4, metalness: 0.3 });
      for (const sx of [-1, 1]) { const cap = new THREE.Mesh(new THREE.BoxGeometry(1.2, rise + 1, o.W * 0.9), capM); cap.position.set(sx * (o.L / 2 + 1.4), hW + rise / 2 - 0.5, 0); g.add(cap); }
      g.traverse(m => { if (m.isMesh) m.castShadow = m.receiveShadow = true; });
      g.position.set(o.cx, 0, o.cy); g.rotation.y = -o.ang; scene.add(g);
      if (hlIndex !== undefined) regHL(hlIndex, [wall, roofM]);
      return hW + rise;
    };
    if (gym) { SPOTS[2].top = mk(gym, 13, 9, 'gym'); SPOTS[2].p = centroid(gym.p); }
    const pool = world.buildings.find(b => b.n === '南湖游泳馆'); if (pool) mk(pool, 10, 6);
    const hall = world.buildings.find(b => b.n === '体育学院'); if (hall) mk(hall, 12, 7);
  }
  // 04 图书馆：高德真实轮廓（环形 + 内院），玻璃幕墙 + 屋顶花园
  {
    const b = world.buildings.find(x => x.lm === 3);
    if (b) {
      const wall = new Geo(true), roof = new Geo(true), par = new Geo(true), lines = [];
      extrude(b.p, b.h, 0, wall, roof, par, lines, [1, 1, 1], 3.3, 3.6, null, b.holes);
      const wm = new THREE.MeshStandardMaterial({ map: windowTex('glass'), vertexColors: true, roughness: 0.25, metalness: 0.15, envMapIntensity: 1.4 });
      const rm = new THREE.MeshStandardMaterial({ color: '#e6e2da', roughness: 0.9, vertexColors: true });
      const pm = new THREE.MeshStandardMaterial({ color: '#f2eee6', roughness: 0.9, vertexColors: true, side: THREE.DoubleSide });
      for (const [gg, mm] of [[wall, wm], [roof, rm], [par, pm]]) { const m = new THREE.Mesh(gg.build(), mm); m.castShadow = m.receiveShadow = true; scene.add(m); }
      SPOTS[3].top = b.h + 2; regHL('library', [wm, pm]);
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3)); scene.add(new THREE.LineSegments(lg, M.edge));
    }
  }
  // 05 1818 美食广场：按实景——两层红砖弧形立面、白色腰线与雨棚、正面砖塔“南湖美食广场”、门前大台阶
  {
    const b = world.buildings.find(x => x.n === '二食堂');
    const p = b ? centroid(b.p) : SPOTS[4].p; SPOTS[4].p = p;
    world.sign = null;
    if (b) {
      b.skip = true;
      const r = openRing(b.p), q = POI['青春广场'] || [p[0] + 100, p[1]];
      let fd = [q[0] - p[0], q[1] - p[1]]; { const l = Math.hypot(fd[0], fd[1]) || 1; fd = [fd[0] / l, fd[1] / l]; }
      const tg = [-fd[1], fd[0]], ang = Math.atan2(tg[1], tg[0]), face = Math.atan2(fd[0], fd[1]);
      let fp = r[0], best = -1e9;
      for (const v of r) { const d = (v[0] - p[0]) * fd[0] + (v[1] - p[1]) * fd[1]; if (d > best) { best = d; fp = v; } }
      const PZ = 2.4, BH = 11.4, TH2 = BH + 3.4, z0 = H(p[0], p[1]);
      const wall = new Geo(true), roofG = new Geo(true), white = new Geo(true), pod = new Geo(true), tw = new Geo(true), lines = [];
      extrude(offsetRing(r, 7), PZ, z0, pod, pod, null, null, [1, 1, 1], 4, PZ);                                   // 台基
      extrude(r, BH, z0 + PZ, wall, roofG, null, lines, [1, 1, 1], 26, BH, null, b.holes || []);                    // 主体
      extrude(offsetRing(r, 2.8), 0.55, z0 + PZ + 4.45, white, white, null, null, [1, 1, 1], 1, 1, null, [r]);       // 首层雨棚
      extrude(offsetRing(r, 0.4), 1.3, z0 + PZ + BH - 0.3, white, white, null, null, [1, 1, 1], 1, 1, null, [r]);    // 白色女儿墙
      const tc = [fp[0] - fd[0] * 2.5, fp[1] - fd[1] * 2.5];
      extrude(rectPts(tc[0], tc[1], ang, 17, 9), TH2, z0 + PZ, tw, tw, null, lines, [1, 1, 1], 17, TH2);           // 正面砖塔
      const wm = new THREE.MeshStandardMaterial({ map: tex1818(), vertexColors: true, roughness: 0.82 });
      const rm = new THREE.MeshStandardMaterial({ color: '#d9d4ca', roughness: 0.95, vertexColors: true });
      const whm = new THREE.MeshStandardMaterial({ color: '#f6f3ee', roughness: 0.7, vertexColors: true });
      const stone = new THREE.MeshStandardMaterial({ color: '#e2dccf', roughness: 0.85, vertexColors: true });
      const twm = new THREE.MeshStandardMaterial({ map: brickTex(), vertexColors: true, roughness: 0.85 });
      for (const [gq, mm] of [[wall, wm], [roofG, rm], [white, whm], [pod, stone], [tw, twm]]) { const m = new THREE.Mesh(gq.build(), mm); m.castShadow = m.receiveShadow = true; scene.add(m); }
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3)); scene.add(new THREE.LineSegments(lg, M.edge));
      // 砖塔上的“南湖美食广场”
      const st = textTex([{ t: '南湖美食广场', font: '700 150px "MiSans VF"', color: '#ffffff', y: 128, ls: 14 }], 1024, 256, null);
      const sp = new THREE.Mesh(new THREE.PlaneGeometry(14, 3.5), new THREE.MeshStandardMaterial({ map: st, transparent: true, emissive: '#ffffff', emissiveMap: st, emissiveIntensity: 0.25, roughness: 0.6 }));
      sp.position.set(tc[0] + fd[0] * 4.58, z0 + PZ + TH2 - 2.2, tc[1] + fd[1] * 4.58); sp.rotation.y = face; scene.add(sp);
      // 雨棚上的黄色“1818”招牌
      const yt = textTex([{ t: '1818', font: '700 170px "Grotesk"', color: '#2a2a2a', y: 128, ls: 6 }], 512, 256, '#f2c230');
      for (const sd of [-1, 1]) {
        const ym = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 1.1), new THREE.MeshStandardMaterial({ map: yt, emissive: '#ffffff', emissiveMap: yt, emissiveIntensity: 0.2, roughness: 0.6 }));
        ym.position.set(fp[0] + tg[0] * 13 * sd + fd[0] * 2.2, z0 + PZ + 4.72, fp[1] + tg[1] * 13 * sd + fd[1] * 2.2); ym.rotation.y = face; scene.add(ym);
      }
      // 女儿墙上的红色横幅（只在正面一侧）
      {
        const sgn = area(r) > 0 ? 1 : -1, ban = new THREE.MeshStandardMaterial({ color: '#d8332a', roughness: 0.6, emissive: '#d8332a', emissiveIntensity: 0.12 });
        for (let i = 0; i < r.length; i += 2) {
          const a = r[i], c = r[(i + 1) % r.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < 5) continue;
          const nx = sgn * (c[1] - a[1]) / L, ny = -sgn * (c[0] - a[0]) / L; if (nx * fd[0] + ny * fd[1] < 0.35) continue;
          const m = new THREE.Mesh(new THREE.BoxGeometry(L * 0.62, 0.85, 0.12), ban);
          m.position.set((a[0] + c[0]) / 2 + nx * 0.47, z0 + PZ + BH + 0.32, (a[1] + c[1]) / 2 + ny * 0.47); m.rotation.y = -Math.atan2(c[1] - a[1], c[0] - a[0]); scene.add(m);
        }
      }
      // 门前大台阶
      {
        const stm = new THREE.MeshStandardMaterial({ color: '#d9d2c4', roughness: 0.85 }), base = [fp[0] + fd[0] * 7, fp[1] + fd[1] * 7];
        for (let k = 1; k <= 7; k++) {
          const top = PZ - k * 0.3, d0 = (k - 1) * 1.6, m = new THREE.Mesh(new THREE.BoxGeometry(46, top, 1.6), stm);
          m.position.set(base[0] + fd[0] * (d0 + 0.8), z0 + top / 2, base[1] + fd[1] * (d0 + 0.8)); m.rotation.y = -ang;
          m.castShadow = m.receiveShadow = true; scene.add(m);
        }
        keepClear.push([base[0] + fd[0] * 6, base[1] + fd[1] * 6, 26]);
      }
      keepClear.push([p[0], p[1], Math.max(...r.map(v => Math.hypot(v[0] - p[0], v[1] - p[1]))) + 9]);
      SPOTS[4].top = PZ + TH2 + 1; SPOTS[4].front = fd;
      regHL('f1818', [wm, whm, twm]);
    }
  }
  // 桃苑餐厅（一食堂）：按实景——米色面砖两层楼，正面大台阶直上二楼，右侧玻璃盒子，一层橙色“我爱矿大”墙与“桃苑食集”红招牌
  {
    const b = world.buildings.find(x => x.grp === 'taoyuan');
    if (b) {
      const r = openRing(b.p), sg = area(r) > 0 ? 1 : -1, z0 = H(...centroid(r)) * 0.9, BH = 11;
      const view = [Math.sin(0.45), Math.cos(0.45)];   // 讲解镜头所在方向（main.js 中 TG.taoyuan.cam.az）
      // 正面：外接矩形中朝向镜头的一侧；构件沿这一侧排布，贴到实际外墙上
      const o = obb(r), ea = [Math.cos(o.ang), Math.sin(o.ang)], ew = [-Math.sin(o.ang), Math.cos(o.ang)];
      let F = null;
      for (const [nv, half, Ls] of [[ew, o.W / 2, o.L], [[-ew[0], -ew[1]], o.W / 2, o.L], [ea, o.L / 2, o.W], [[-ea[0], -ea[1]], o.L / 2, o.W]]) {
        const sc = Ls * (nv[0] * view[0] + nv[1] * view[1]);
        if (!F || sc > F.sc) F = { sc, n: nv, e: [nv[1], -nv[0]], L: Ls, c0: [o.cx + nv[0] * half, o.cy + nv[1] * half] };   // e：从观众看去由左到右
      }
      F.a = [F.c0[0] - F.e[0] * F.L / 2, F.c0[1] - F.e[1] * F.L / 2];
      F.wall = (u) => { const bx = F.a[0] + F.e[0] * u, by = F.a[1] + F.e[1] * u; for (let d = 0; d < 60; d += 0.5) { const x = bx - F.n[0] * d, y = by - F.n[1] * d; if (inPoly(x, y, r)) return d; } return 0; };
      const wallG = new Geo(true), roofG = new Geo(true), parG = new Geo(true), lines = [];
      // 桃苑餐厅采用连续的平屋面，外轮廓保留，屋面内部的狭长轮廓不生成开口和内墙。
      extrude(r, BH, z0, wallG, roofG, parG, lines, [1, 1, 1], 9, BH / 2);
      const wm = new THREE.MeshStandardMaterial({ map: taoTex(), vertexColors: true, roughness: 0.85 });
      const rm = new THREE.MeshStandardMaterial({ color: '#dcd6cb', roughness: 0.95, vertexColors: true });
      const pm = new THREE.MeshStandardMaterial({ color: '#efe8da', roughness: 0.9, vertexColors: true, side: THREE.DoubleSide });
      for (const [gq, mm] of [[wallG, wm], [roofG, rm], [parG, pm]]) { const m = new THREE.Mesh(gq.build(), mm); m.castShadow = m.receiveShadow = true; scene.add(m); }
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(lines, 3)); scene.add(new THREE.LineSegments(lg, M.edge));
      const hl = [wm, pm];
      if (F) {
        const { a, e, n, L } = F, phi = Math.atan2(n[0], n[1]);
        const P = (u, off) => { const d = F.wall(u); return [a[0] + e[0] * u + n[0] * (off - d), a[1] + e[1] * u + n[1] * (off - d)]; };
        const put = (m, u, off, y) => { const q = P(u, off); m.position.set(q[0], z0 + y, q[1]); m.rotation.y = phi; m.castShadow = m.receiveShadow = true; scene.add(m); return m; };
        const MM = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, ...o });
        const beige = MM('#e6dac4'), glass = MM('#8fb0c2', { roughness: 0.15, metalness: 0.2, envMapIntensity: 1.4 }), white = MM('#f4f2ee');
        // 二层入口（深色玻璃）+ “桃苑餐厅”字
        put(new THREE.Mesh(new THREE.BoxGeometry(10, 3.6, 0.3), MM('#2f3c47', { roughness: 0.3 })), 0.42 * L, 0.1, 7.0);
        const tt = textTex([{ t: '桃 苑 餐 厅', font: '700 150px "MiSans VF"', color: '#3b4a5c', y: 128, ls: 20 }], 1024, 256, null);
        put(new THREE.Mesh(new THREE.PlaneGeometry(11, 2.75), new THREE.MeshStandardMaterial({ map: tt, transparent: true, roughness: 0.6 })), 0.42 * L, 0.32, 9.9);
        const tt2 = textTex([{ t: '桃苑餐厅', font: '700 150px "MiSans VF"', color: '#3b4a5c', y: 128, ls: 10 }], 1024, 256, null);
        put(new THREE.Mesh(new THREE.PlaneGeometry(7, 1.75), new THREE.MeshStandardMaterial({ map: tt2, transparent: true, roughness: 0.6 })), 0.16 * L, 0.06, 9.6);
        // 正面大台阶（一层地面 → 二层入口）
        const NS = 16, RUN = 11, TOP = 5.4;
        for (let k = 0; k < NS; k++) {
          const h = TOP * (1 - k / NS), m = new THREE.Mesh(new THREE.BoxGeometry(8, h, RUN / NS), beige);
          put(m, 0.42 * L, (k + 0.5) * RUN / NS + 0.2, h / 2);
        }
        put(new THREE.Mesh(new THREE.BoxGeometry(10, 0.4, 3), beige), 0.42 * L, 1.7, TOP);          // 二层平台
        // 右侧二层玻璃盒子
        const gl0 = 0.6 * L, gl1 = 0.97 * L, gw = gl1 - gl0;
        put(new THREE.Mesh(new THREE.BoxGeometry(gw, 5.6, 3.4), glass), (gl0 + gl1) / 2, 1.7, 8.0);
        put(new THREE.Mesh(new THREE.BoxGeometry(gw + 0.4, 0.6, 3.8), white), (gl0 + gl1) / 2, 1.7, 11.1);
        put(new THREE.Mesh(new THREE.BoxGeometry(gw + 0.4, 0.4, 3.8), white), (gl0 + gl1) / 2, 1.7, 5.1);
        for (let k = 0; k <= Math.floor(gw / 3); k++) put(new THREE.Mesh(new THREE.BoxGeometry(0.15, 5.6, 3.5), white), gl0 + k * 3, 1.72, 8.0);
        // 一层橙色“我爱矿大”墙
        put(new THREE.Mesh(new THREE.BoxGeometry(0.28 * L, 4.6, 1.2), MM('#e2734d')), 0.8 * L, 0.7, 2.3);
        const lt = textTex([{ t: '我爱矿大', font: '700 140px "MiSans VF"', color: '#3a2a22', y: 100, ls: 8 }, { t: 'I LOVE CUMT', font: '700 70px "Grotesk"', color: '#3a2a22', y: 200, ls: 6 }], 1024, 256, null);
        put(new THREE.Mesh(new THREE.PlaneGeometry(9, 2.25), new THREE.MeshStandardMaterial({ map: lt, transparent: true, roughness: 0.6 })), 0.8 * L, 1.32, 2.6);
        // “桃苑食集”红招牌
        const rt = textTex([{ t: '桃苑食集', font: '700 150px "MiSans VF"', color: '#ffffff', y: 128, ls: 10 }], 1024, 256, '#d8332a');
        put(new THREE.Mesh(new THREE.BoxGeometry(8, 1.8, 0.3), MM('#d8332a')), 0.6 * L, 1.0, 3.6);
        put(new THREE.Mesh(new THREE.PlaneGeometry(7.8, 1.95), new THREE.MeshStandardMaterial({ map: rt, roughness: 0.6, emissive: '#ffffff', emissiveMap: rt, emissiveIntensity: 0.15 })), 0.6 * L, 1.17, 3.6);
        hl.push(glass);
        const fc = P(0.45 * L, 10);
        keepClear.push([fc[0], fc[1], 16]);
        world.targets.taoyuan = { p: P(0.45 * L, -6), top: BH + 3, R0: Math.max(...r.map(v => Math.hypot(v[0] - P(0.45 * L, -6)[0], v[1] - P(0.45 * L, -6)[1]))) + 6 };
      } else world.targets.taoyuan = { p: centroid(r), top: BH + 3 };
      regHL('taoyuan', hl);
    }
  }
  // ---------- 校园细节：按新地图标注的场地 ----------
  const at = (k) => POI[k];
  // 国旗广场：三级圆台 + 旗杆 + 飘动的国旗
  if (at('国旗广场')) {
    const [x, y] = at('国旗广场'), g = new THREE.Group(), stone = new THREE.MeshStandardMaterial({ color: '#e9e4d9', roughness: 0.8 });
    [[7, 0.4], [5.2, 0.8], [3.4, 1.2]].forEach(([r, top]) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.4, 40), stone); m.position.y = top - 0.2; g.add(m); });
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.28, 26, 12), new THREE.MeshStandardMaterial({ color: '#dfe2e4', metalness: 0.8, roughness: 0.3 }));
    pole.position.y = 14.2; g.add(pole);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(6, 4, 12, 1), new THREE.MeshStandardMaterial({ color: '#d8332a', side: THREE.DoubleSide, roughness: 0.8 }));
    flag.position.set(3, 24.6, 0); g.add(flag); world.flag = flag;
    g.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
    g.position.set(x, H(x, y), y); scene.add(g); keepClear.push([x, y, 12]);
  }
  // 海淀亭 / 励志园：小亭子
  for (const [k, S] of [['海淀亭', 1.25], ['励志园', 0.95]]) if (at(k)) {
    const [x, y] = at(k), { g } = makePavilion(S);
    g.position.set(x, H(x, y), y); g.rotation.y = hash2(x, y) * 2; scene.add(g); keepClear.push([x, y, 9 * S]);
  }
  // 月季园：同心弧形花带（粉、红、白相间）
  if (at('月季园')) {
    const [cx, cy] = at('月季园'), beds = [];
    for (let r = 8; r <= 32; r += 4.5) for (let a = 0; a < Math.PI * 2; a += 5.4 / r) {
      if (Math.sin(a * 3 + r) > 0.82) continue;        // 留出小径
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (clsAt(x, y) !== 2 || nearestSeg(x, y)?.d < 3) continue;
      beds.push([x, y, a + Math.PI / 2, r]);
    }
    const bg = new THREE.BoxGeometry(4.4, 0.75, 1.3).translate(0, 0.375, 0);
    const bm = new THREE.InstancedMesh(bg, new THREE.MeshStandardMaterial({ roughness: 0.9 }), beds.length), mx = new THREE.Matrix4(), q = new THREE.Quaternion();
    const FC = ['#e8789a', '#d64b5c', '#f4eef0', '#f29bb5', '#c93a4c'].map(c => new THREE.Color(c));
    beds.forEach(([x, y, a, r], i) => { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a); mx.compose(new THREE.Vector3(x, H(x, y), y), q, new THREE.Vector3(1, 1, 1)); bm.setMatrixAt(i, mx); bm.setColorAt(i, FC[(Math.round(r) + i) % FC.length]); });
    bm.castShadow = bm.receiveShadow = true; scene.add(bm); keepClear.push([cx, cy, 34]);
  }
  // 矿大鹿苑：木栅栏 + 两座小棚 + 几只鹿
  if (at('矿大鹿苑')) {
    const [cx, cy] = at('矿大鹿苑'), R0 = 30, wood = new THREE.MeshStandardMaterial({ color: '#8a6a4c', roughness: 0.9 });
    const posts = []; for (let a = 0; a < Math.PI * 2; a += 2.2 / R0) { const x = cx + Math.cos(a) * R0, y = cy + Math.sin(a) * R0; if (nearestSeg(x, y)?.d > 3 && clsAt(x, y) !== 6) posts.push([x, y]); }
    const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.22, 1.4, 0.22).translate(0, 0.7, 0), wood, posts.length), mx = new THREE.Matrix4();
    posts.forEach(([x, y], i) => { mx.makeTranslation(x, H(x, y), y); pm.setMatrixAt(i, mx); }); pm.castShadow = true; scene.add(pm);
    const rail = new THREE.Mesh(new THREE.TorusGeometry(R0, 0.08, 4, 120), wood); rail.rotation.x = Math.PI / 2; rail.position.set(cx, H(cx, cy) + 1.15, cy); scene.add(rail);
    for (const [ox, oy] of [[-12, -8], [10, 9]]) {
      const x = cx + ox, y = cy + oy, sh = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(6, 2.6, 4), wood); body.position.y = 1.3; sh.add(body);
      const rf = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 3.6, 1.6, 4, 1), new THREE.MeshStandardMaterial({ color: '#5b4a3c', roughness: 0.9, flatShading: true }));
      rf.rotation.y = Math.PI / 4; rf.scale.set(1.2, 1, 0.85); rf.position.y = 3.4; sh.add(rf);
      sh.traverse(o => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });
      sh.position.set(x, H(x, y), y); sh.rotation.y = hash2(x, y) * 3; scene.add(sh); keepClear.push([x, y, 5]);
    }
    const deer = new THREE.Group(), fur = new THREE.MeshStandardMaterial({ color: '#a8754a', roughness: 0.9 });
    const dg = new THREE.Group();
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.9, 2, 6), fur); torso.rotation.z = Math.PI / 2; torso.position.y = 0.95; dg.add(torso);
    const neck = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.5, 2, 6), fur); neck.position.set(0.62, 1.35, 0); neck.rotation.z = -0.5; dg.add(neck);
    for (const [lx, lz] of [[0.4, 0.15], [0.4, -0.15], [-0.4, 0.15], [-0.4, -0.15]]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.75, 0.1), fur); l.position.set(lx, 0.38, lz); dg.add(l); }
    for (let k = 0; k < 7; k++) {
      const a = hash2(k, 7) * Math.PI * 2, r = 6 + hash2(7, k) * 18, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      const d = dg.clone(); d.position.set(x, H(x, y), y); d.rotation.y = hash2(k, 3) * 6.28; d.scale.setScalar(1.3); deer.add(d);
    }
    deer.traverse(o => { if (o.isMesh) o.castShadow = true; }); scene.add(deer);
  }
  // 青春广场：圆形喷泉
  if (at('青春广场')) {
    const [x, y] = at('青春广场'), g = new THREE.Group(), stone = new THREE.MeshStandardMaterial({ color: '#e6e0d3', roughness: 0.75 });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(8, 0.45, 8, 48), stone); rim.rotation.x = Math.PI / 2; rim.position.y = 0.45; g.add(rim);
    const pool = new THREE.Mesh(new THREE.CircleGeometry(8, 48), new THREE.MeshStandardMaterial({ color: '#79a9bd', roughness: 0.08, envMapIntensity: 1.5 }));
    pool.rotation.x = -Math.PI / 2; pool.position.y = 0.35; g.add(pool);
    const jetM = new THREE.MeshStandardMaterial({ color: '#ffffff', transparent: true, opacity: 0.55, roughness: 0.1 });
    const jet = new THREE.Mesh(new THREE.ConeGeometry(0.7, 6, 16, 1, true), jetM); jet.position.y = 3.3; g.add(jet);
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2, j = new THREE.Mesh(new THREE.ConeGeometry(0.25, 2.2, 8, 1, true), jetM); j.position.set(Math.cos(a) * 5, 1.4, Math.sin(a) * 5); g.add(j); }
    g.traverse(o => { if (o.isMesh) o.receiveShadow = true; });
    g.position.set(x, H(x, y), y); scene.add(g); keepClear.push([x, y, 12]);
  }
  // 路灯：沿校内道路两侧交错布置
  {
    const blR = new Raster(-1000, -1000, 1200, 1100, 1); for (const b of world.buildings) blR.fill([b.p], 2); blR.bake();
    const lamps = [];
    D.road.forEach((rd, ri) => {
      if (rd.w < 5 || rd.w > 14 || rd.c.startsWith('trunk')) return;
      const L = polyLen(rd.p);
      for (let s = 8, k = 0; s < L - 4; s += 30, k++) {
        const [x, y, a] = alongPoly(rd.p, s), sd = k % 2 ? 1 : -1, off = rd.w / 2 + 1.1;
        const px = x - Math.sin(a) * off * sd, py = y + Math.cos(a) * off * sd;
        if (!inDetail(px, py) || blR.at(px, py) || clsAt(px, py) === 6) continue;
        lamps.push([px, py, a + (sd > 0 ? Math.PI : 0)]);
      }
    });
    const pole = new THREE.CylinderGeometry(0.09, 0.13, 7, 6).translate(0, 3.5, 0);
    const arm = new THREE.BoxGeometry(1.6, 0.1, 0.1).translate(0.7, 6.9, 0);
    const head = new THREE.BoxGeometry(0.7, 0.18, 0.32).translate(1.45, 6.82, 0);
    const lg = mergeGeometries([pole, arm, head]);
    const lm = new THREE.InstancedMesh(lg, new THREE.MeshStandardMaterial({ color: '#4a5058', roughness: 0.5, metalness: 0.4 }), lamps.length), mx = new THREE.Matrix4(), q = new THREE.Quaternion();
    lamps.forEach(([x, y, a], i) => { q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), -a + Math.PI / 2); mx.compose(new THREE.Vector3(x, H(x, y), y), q, new THREE.Vector3(1, 1, 1)); lm.setMatrixAt(i, mx); });
    lm.castShadow = true; scene.add(lm); world.lampCount = lamps.length;
  }

  // ---------- 树 ----------
  {
    const tm = new Raster(BX0, BY0, BX1, BY1, 2);
    for (const rd of D.road) tm.line(rd.p, rd.w + 3);
    for (const w of waterAll) tm.fill([...w.o, ...w.i], 3);
    for (const r of D.river) tm.line(r.p, r.w + 4);
    for (const p of [...D.pitch, ...D.track]) tm.fill([p.p], 4);
    for (const b of world.buildings) tm.fill([b.p, ...(b.holes || [])], 5);

    tm.circle(SPOTS[0].p[0], SPOTS[0].p[1], (SPOTS[0].gateHalf || 27) + 6); tm.circle(SPOTS[1].p[0], SPOTS[1].p[1], 24);
    for (const [x, y, r] of keepClear) tm.circle(x, y, r);
    for (const g of world.gates) tm.circle(g.p[0], g.p[1], g.half + 6);
    tm.bake();
    const forestR = new Raster(BX0, BY0, BX1, BY1, 4); for (const f of D.forest) forestR.fill([f]); forestR.bake();
    const trees = []; // [x, y, kind, scale, colorIndex]
    const PAL = {
      green: ['#6f9a4f', '#7ea85a', '#628f49', '#89b064', '#5a8444'],
      ginkgo: ['#e3b93f', '#ebc552', '#d9a933'],
      maple: ['#c8583a', '#d46d3e', '#b9482f'],
      pine: ['#476e45', '#3f6440', '#557a4e'],
      willow: ['#a3b85f', '#b2c46c'],
    };
    const add = (x, y, kind, s, pal) => {
      if (tm.at(x, y)) return false;
      const arr = PAL[pal]; trees.push([x, y, kind, s, arr[Math.floor(hash2(x, y) * arr.length)]]); return true;
    };
    // 范围内：按卫星树冠密度种树；秋色按大片区域成簇
    for (let x = -1150; x < 1350; x += 5) for (let y = -1150; y < 1250; y += 5) {
      const jx = x + (hash2(x, y) - 0.5) * 4.5, jy = y + (hash2(y, x) - 0.5) * 4.5;
      if (!inExt(jx, jy)) continue;
      const hd = Math.hypot((jx - hill[0]) / 66, (jy - hill[1]) / 52);
      if (hd < 1.6) continue;
      const dn = treeAt(jx, jy) / 255, rr = hash2(jx * 0.7, jy * 1.3);
      if (rr > dn * 1.2) continue;
      const v = fbm(jx / 70 + 11, jy / 70 - 4, 3), w = hash2(jy * 0.3, jx * 0.9);
      const pal = v > 0.6 ? (w < 0.6 ? 'ginkgo' : 'green') : v < 0.3 ? (w < 0.35 ? 'maple' : 'green') : (w < 0.12 ? 'pine' : 'green');
      add(jx, jy, pal === 'pine' ? 1 : 0, 0.8 + hash2(jx, jy * 2) * 0.45, pal);
    }
    // 湖岸垂柳
    for (const w of amWater) for (const o of w.o) {
      const r = openRing(o), L = polyLen([...r, r[0]]); if (!inCampus(...centroid(r))) continue;
      for (let s = 0; s < L; s += 9) { const [x, y, a] = alongPoly([...r, r[0]], s); for (const sd of [-1, 1]) { const px = x - Math.sin(a) * 6 * sd, py = y + Math.cos(a) * 6 * sd; if (!inPoly(px, py, o)) add(px, py, 2, 0.9 + hash2(s, 1) * 0.3, 'willow'); } }
    }
    // 面状散布
    for (let x = BX0; x < BX1; x += 7) for (let y = BY0; y < BY1; y += 7) {
      const jx = x + (hash2(x, y) - 0.5) * 6, jy = y + (hash2(y, x) - 0.5) * 6, rr = hash2(x * 0.7, y * 1.3);
      const hd = Math.hypot((jx - hill[0]) / 66, (jy - hill[1]) / 52);
      if (inExt(jx, jy) && hd >= 1.6) continue;
      if (hd < 1.6) { if (hd > 1.52 && rr < 0.3) add(jx, jy, 0, 0.9 + rr, 'green'); continue; }
      if (forestR.at(jx, jy)) { if (rr < 0.82) add(jx, jy, rr < 0.3 ? 1 : 0, 0.85 + rr * 0.6, rr < 0.3 ? 'pine' : (rr < 0.33 ? 'maple' : (rr < 0.38 ? 'ginkgo' : 'green'))); continue; }
      if (inPark(jx, jy)) { if (rr < 0.55) add(jx, jy, rr < 0.12 ? 1 : 0, 0.8 + rr * 0.5, rr < 0.12 ? 'pine' : (rr < 0.16 ? 'maple' : (rr < 0.24 ? 'ginkgo' : 'green'))); continue; }
      if (inLawn(jx, jy)) { if (rr < 0.08) add(jx, jy, 0, 1.1, rr < 0.03 ? 'ginkgo' : 'green'); continue; }
      if (inCampus(jx, jy)) { if (rr < 0.2) add(jx, jy, 0, 0.8 + rr, rr < 0.04 ? 'maple' : 'green'); continue; }
      if (rr < 0.045) add(jx, jy, 0, 0.8 + rr * 3, 'green');
    }
    // 树的几何
    const crown = new THREE.IcosahedronGeometry(1, 1); crown.scale(3.6, 3.2, 3.6); crown.translate(0, 6.2, 0);
    const cone = new THREE.ConeGeometry(2.8, 9, 7); cone.translate(0, 7.5, 0);
    const willow = new THREE.IcosahedronGeometry(1, 1); willow.scale(3.8, 4.2, 3.8); willow.translate(0, 5.2, 0);
    const trunk = new THREE.CylinderGeometry(0.25, 0.35, 4, 5); trunk.translate(0, 2, 0);
    const geos = [crown, cone, willow];
    const leaf = new THREE.MeshStandardMaterial({ roughness: 0.9, flatShading: true });
    const bark = new THREE.MeshStandardMaterial({ color: '#7a6450', roughness: 1 });
    const byKind = [[], [], []]; for (const t of trees) byKind[t[2]].push(t);
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
    const trunkM = new THREE.InstancedMesh(trunk, bark, trees.length); let tn = 0;
    byKind.forEach((list, k) => {
      const im = new THREE.InstancedMesh(geos[k], leaf, list.length);
      list.forEach(([x, y, , s, c], i) => {
        q.setFromAxisAngle(up, hash2(x, y) * 6.28);
        const sy = s * (0.9 + hash2(y, x) * 0.25);
        mtx.compose(new THREE.Vector3(x, H(x, y) - 0.2, y), q, new THREE.Vector3(s, sy, s));
        im.setMatrixAt(i, mtx); col.set(c); col.offsetHSL(0, 0, (hash2(x * 3, y) - 0.5) * 0.06); im.setColorAt(i, col);
        trunkM.setMatrixAt(tn++, mtx);
      });
      im.castShadow = true; im.receiveShadow = true; scene.add(im);
    });
    trunkM.count = tn; trunkM.castShadow = true; scene.add(trunkM);
    world.treeCount = trees.length;
    // 不显山花海：低矮花丛，按等高线分色
    {
      const fr = new Raster(hill[0] - 120, hill[1] - 100, hill[0] + 120, hill[1] + 100, 1);
      for (const rd of D.road) fr.line(rd.p, rd.w + 1.2);
      for (const w of waterAll) fr.fill([...w.o, ...w.i], 1);
      for (const b of world.buildings) fr.fill([b.p], 2);
      fr.bake();
      const [pvx, pvy] = SPOTS[1].p, pts = [];
      for (let x = hill[0] - 105; x <= hill[0] + 105; x += 1.35) for (let y = hill[1] - 82; y <= hill[1] + 82; y += 1.35) {
        const jx = x + (hash2(x, y) - 0.5) * 1.1, jy = y + (hash2(y, x) - 0.5) * 1.1, k = flowerAt(jx, jy);
        if (k < 0 || fr.at(jx, jy) || Math.hypot(jx - pvx, jy - pvy) < 13) continue;
        pts.push([jx, jy, FLOWER[k], (k === 6 ? 1.0 : 0.75) + hash2(jx * 3, jy) * 0.6]);
      }
      const fg = new THREE.IcosahedronGeometry(1, 0); fg.scale(0.8, 0.45, 0.8); fg.translate(0, 0.38, 0);
      const fm = new THREE.InstancedMesh(fg, new THREE.MeshStandardMaterial({ roughness: 0.85, flatShading: true }), pts.length);
      pts.forEach(([x, y, c, sc], i) => {
        q.setFromAxisAngle(up, hash2(x, y) * 6.28); mtx.compose(new THREE.Vector3(x, H(x, y) - 0.05, y), q, new THREE.Vector3(sc, sc * (0.8 + hash2(y, x) * 0.4), sc));
        fm.setMatrixAt(i, mtx); col.set(c); col.offsetHSL(0, (hash2(x, y * 2) - 0.5) * 0.08, (hash2(x * 2, y) - 0.5) * 0.08); fm.setColorAt(i, col);
      });
      fm.receiveShadow = true; scene.add(fm); world.flowerCount = pts.length;
    }
  }

  // ---------- 车流 / 人流 ----------
  {
    const carRoads = D.road.filter(r => r.w >= 10).map(r => ({ p: r.p, L: polyLen(r.p), w: r.w })).filter(r => r.L > 60);
    const cars = [];
    carRoads.forEach((r, ri) => {
      const n = Math.floor(r.L / (r.w >= 18 ? 38 : 70));
      for (let k = 0; k < n; k++) cars.push({ r, s0: hash2(ri, k) * r.L, dir: k % 2 ? 1 : -1, lane: (r.w >= 18 ? (hash2(k, ri) < 0.5 ? 0.18 : 0.36) : 0.25) * r.w, v: 9 + hash2(k, ri * 3) * 7 });
    });
    const body = new THREE.BoxGeometry(4.4, 1.1, 1.9); body.translate(0, 0.75, 0);
    const cab = new THREE.BoxGeometry(2.4, 0.8, 1.7); cab.translate(-0.3, 1.7, 0);
    const carGeo = mergeGeometries([body, cab]);
    const cm = new THREE.InstancedMesh(carGeo, new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.3 }), cars.length);
    const CC = ['#f4f4f2', '#f4f4f2', '#2d3136', '#9ea4aa', '#c8463a', '#3f6a9a', '#f4f4f2', '#cfc6b3'].map(c => new THREE.Color(c));
    cars.forEach((c, i) => cm.setColorAt(i, CC[i % CC.length]));
    cm.castShadow = true; scene.add(cm);
    const walkRoads = D.road.filter(r => r.w <= 7 && inCampus(...r.p[0])).map(r => ({ p: r.p, L: polyLen(r.p) })).filter(r => r.L > 30);
    const people = [];
    walkRoads.forEach((r, ri) => { const n = Math.floor(r.L / 22); for (let k = 0; k < n; k++) people.push({ r, s0: hash2(ri, k + 50) * r.L, dir: hash2(k, ri) < 0.5 ? 1 : -1, off: (hash2(k * 7, ri) - 0.5) * 3, v: 1.1 + hash2(ri, k * 9) * 0.6 }); });
    const pg = new THREE.CapsuleGeometry(0.28, 1.1, 2, 6); pg.translate(0, 0.85, 0);
    const pm = new THREE.InstancedMesh(pg, new THREE.MeshStandardMaterial({ roughness: 0.8 }), people.length);
    const PC = ['#e5533c', '#2f3a4a', '#f3efe6', '#e8b44a', '#5f8fae', '#7b5ea7', '#2f3a4a'].map(c => new THREE.Color(c));
    people.forEach((p, i) => pm.setColorAt(i, PC[i % PC.length]));
    pm.castShadow = true; scene.add(pm);
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), zero = new THREE.Vector3(1e-4, 1e-4, 1e-4);
    world.updateTraffic = (t) => {
      cars.forEach((c, i) => {
        let s = ((c.s0 + c.dir * c.v * t) % c.r.L + c.r.L) % c.r.L;
        const [x, y, a] = alongPoly(c.r.p, s), ox = -Math.sin(a) * c.lane * c.dir, oy = Math.cos(a) * c.lane * c.dir;
        q.setFromAxisAngle(up, -(a + (c.dir < 0 ? Math.PI : 0)));
        mtx.compose(new THREE.Vector3(x + ox, H(x, y) + 0.12, y + oy), q, one); cm.setMatrixAt(i, mtx);
      });
      cm.instanceMatrix.needsUpdate = true;
      people.forEach((p, i) => {
        let s = ((p.s0 + p.dir * p.v * t) % p.r.L + p.r.L) % p.r.L;
        const [x, y, a] = alongPoly(p.r.p, s), px = x - Math.sin(a) * p.off, py = y + Math.cos(a) * p.off;
        mtx.compose(new THREE.Vector3(px, H(px, py), py), q.identity(), world.bR.at(px, py) ? zero : one); pm.setMatrixAt(i, mtx);
      });
      pm.instanceMatrix.needsUpdate = true;
    };
  }

  // ---------- 云 ----------
  {
    const ct = canvasTex(256, 256, (g, w, h) => {
      const r2 = rng(5);
      for (let k = 0; k < 26; k++) {
        const x = w / 2 + (r2() - 0.5) * w * 0.55, y = h / 2 + (r2() - 0.5) * h * 0.3, rr = 30 + r2() * 50;
        const gr = g.createRadialGradient(x, y, 0, x, y, rr); gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, rr, 0, 7); g.fill();
      }
    }, { clamp: true });
    const clouds = new THREE.Group(); world.clouds = [];
    const r3 = rng(77);
    for (let k = 0; k < 46; k++) {
      const m = new THREE.SpriteMaterial({ map: ct, transparent: true, depthWrite: false, opacity: 0.9, fog: false });
      const s = new THREE.Sprite(m); const sz = 500 + r3() * 700;
      s.scale.set(sz, sz * 0.55, 1);
      s.position.set(-900 + r3() * 2300, 900 + r3() * 900, -900 + r3() * 2000);
      clouds.add(s); world.clouds.push(s);
    }
    world.cloudScene = new THREE.Scene(); world.cloudScene.add(clouds);
  }

  // ---------- 步行路线：在高德道路栅格上寻路，到建筑门口为止 ----------
  {
    const bR = new Raster(-1500, -1500, 2000, 1700, 1);
    for (const b of world.buildings) bR.fill([b.p], 3);
    bR.bake(); world.bR = bR;
    const G = 2, X0 = -950, Y0 = -950, NX = 1050, NY = 1000, N = NX * NY;
    const cost = new Float32Array(N);
    const CC = { 4: 1, 5: 1.6, 3: 1.25, 1: 3, 2: 7 };
    for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
      const x = X0 + (i + 0.5) * G, y = Y0 + (j + 0.5) * G;
      let road = false, water = 0, best = 99;
      for (const [ox, oy] of [[-0.5, -0.5], [0.5, -0.5], [-0.5, 0.5], [0.5, 0.5]]) {
        const c = clsAt(x + ox, y + oy);
        if (c === 4) road = true; if (c === 6) water++;
        if (CC[c] !== undefined) best = Math.min(best, CC[c]);
      }
      let v = road ? 1 : (water >= 3 ? Infinity : best);
      if (bR.at(x, y) && !(road && false)) v = Infinity;
      if (!inCampus(x, y) && v > 1.6) v *= 3;
      cost[j * NX + i] = v === 99 ? 8 : v;
    }
    const id = (x, y) => { const i = Math.floor((x - X0) / G), j = Math.floor((y - Y0) / G); return clamp(j, 0, NY - 1) * NX + clamp(i, 0, NX - 1); };
    const cx = k => X0 + (k % NX + 0.5) * G, cy = k => Y0 + (Math.floor(k / NX) + 0.5) * G;
    const dist = new Float64Array(N), prev = new Int32Array(N), done = new Uint8Array(N);
    const CAP = N * 8 + 16, heapK = new Int32Array(CAP), heapD = new Float64Array(CAP); let hn = 0, popD = 0;
    const push = (k, d) => {
      let i = hn++;
      while (i > 0) { const p = (i - 1) >> 1; if (heapD[p] <= d) break; heapK[i] = heapK[p]; heapD[i] = heapD[p]; i = p; }
      heapK[i] = k; heapD[i] = d;
    };
    const pop = () => {
      const k = heapK[0]; popD = heapD[0]; hn--;
      const lk = heapK[hn], ld = heapD[hn]; let i = 0;
      for (;;) { let c = 2 * i + 1; if (c >= hn) break; if (c + 1 < hn && heapD[c + 1] < heapD[c]) c++; if (heapD[c] >= ld) break; heapK[i] = heapK[c]; heapD[i] = heapD[c]; i = c; }
      heapK[i] = lk; heapD[i] = ld; return k;
    };
    const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
    const flood = (src) => {
      dist.fill(Infinity); prev.fill(-1); done.fill(0); hn = 0; dist[src] = 0; push(src, 0);
      while (hn) {
        const u = pop(), du = dist[u]; if (done[u]) continue; done[u] = 1; const ui = u % NX, uj = (u - ui) / NX;
        for (const [di, dj, w] of NB) {
          const vi = ui + di, vj = uj + dj; if (vi < 0 || vj < 0 || vi >= NX || vj >= NY) continue;
          const v = vj * NX + vi, c = cost[v]; if (c === Infinity) continue;
          if (di && dj && (cost[uj * NX + vi] === Infinity || cost[vj * NX + ui] === Infinity)) continue;
          const nd = du + w * G * (c + cost[u]) / 2;
          if (nd < dist[v]) { dist[v] = nd; prev[v] = u; push(v, nd); }
        }
      }
    };
    // 在可达格子中找离目标最近的（门口）
    const door = (p, maxC, R = 160) => {
      let best = -1, bd = Infinity;
      const i0 = Math.floor((p[0] - R - X0) / G), i1 = Math.floor((p[0] + R - X0) / G), j0 = Math.floor((p[1] - R - Y0) / G), j1 = Math.floor((p[1] + R - Y0) / G);
      for (let j = Math.max(0, j0); j <= Math.min(NY - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(NX - 1, i1); i++) {
        const k = j * NX + i; if (!isFinite(dist[k]) || cost[k] > maxC) continue;
        const d = Math.hypot(cx(k) - p[0], cy(k) - p[1]); if (d < bd) { bd = d; best = k; }
      }
      return best;
    };
    const dp = (pts, eps) => {
      if (pts.length < 3) return pts;
      const [a, b] = [pts[0], pts[pts.length - 1]]; let mi = 0, md = 0;
      for (let i = 1; i < pts.length - 1; i++) { const d = segDist(pts[i][0], pts[i][1], a, b); if (d > md) { md = d; mi = i; } }
      return md > eps ? dp(pts.slice(0, mi + 1), eps).slice(0, -1).concat(dp(pts.slice(mi), eps)) : [a, b];
    };
    const chaikin = (p) => { const o = [p[0]]; for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1]; o.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]); } o.push(p[p.length - 1]); return o; };
    world.routes = []; world.routeLen = []; world.doors = [];
    // 起点：南门所在路面
    const startIdx = id(SPOTS[0].p[0], SPOTS[0].p[1]);
    flood(startIdx); let cur = door(SPOTS[0].p, 1.6, 40); if (cur < 0) cur = startIdx;
    world.doors.push([cx(cur), cy(cur)]);
    for (let j = 1; j < SPOTS.length; j++) {
      flood(cur);
      const tgt = door(SPOTS[j].p, j === 1 ? 8 : 1.3);
      const cells = []; for (let k = tgt; k >= 0; k = prev[k]) cells.push([cx(k), cy(k)]); cells.reverse();
      let r = dp(cells, 1.8); r = chaikin(chaikin(chaikin(r)));
      world.routes.push(r); let L = 0; for (let k = 1; k < r.length; k++) L += Math.hypot(r[k][0] - r[k - 1][0], r[k][1] - r[k - 1][1]);
      world.routeLen.push(L); world.doors.push([cx(tgt), cy(tgt)]); cur = tgt;
    }
    // 任意两点之间的步行距离（米）
    const nearestOpen = (p, Rr = 160) => {
      let best = -1, bd = Infinity;
      const i0 = Math.floor((p[0] - Rr - X0) / G), i1 = Math.floor((p[0] + Rr - X0) / G), j0 = Math.floor((p[1] - Rr - Y0) / G), j1 = Math.floor((p[1] + Rr - Y0) / G);
      for (let j = Math.max(0, j0); j <= Math.min(NY - 1, j1); j++) for (let i = Math.max(0, i0); i <= Math.min(NX - 1, i1); i++) {
        const k = j * NX + i; if (cost[k] > 1.6) continue;
        const d = Math.hypot(cx(k) - p[0], cy(k) - p[1]); if (d < bd) { bd = d; best = k; }
      }
      return best;
    };
    world.walkLen = (a, b) => {
      const st = nearestOpen(a), fb = Math.hypot(b[0] - a[0], b[1] - a[1]) * 1.3; if (st < 0) return fb;
      flood(st); const tg = door(b, 1.6, 220); if (tg < 0 || !isFinite(dist[tg])) return fb;
      let L = 0; for (let k = tg; prev[k] >= 0; k = prev[k]) L += Math.hypot(cx(k) - cx(prev[k]), cy(k) - cy(prev[k]));
      return L;
    };
    // 各景点的地面光环半径
    const fp = j => { const b = j === 2 ? world.buildings.find(x => x.n === '南湖体育馆') : j === 3 ? world.buildings.find(x => x.lm === 3) : j === 4 ? world.buildings.find(x => x.n === '二食堂') : null; return b; };
    SPOTS.forEach((s, j) => { const b = fp(j); s.R0 = b ? Math.max(...b.p.map(p => Math.hypot(p[0] - s.p[0], p[1] - s.p[1]))) + 6 : (j === 1 ? 40 : 30); });
  }

  // ---------- 讲解目标 ----------
  {
    const T = world.targets, grp = k => {
      const bs = world.buildings.filter(b => b.grp === k); if (!bs.length) return null;
      const cs = bs.map(b => centroid(b.p)), p = [cs.reduce((a, c) => a + c[0], 0) / cs.length, cs.reduce((a, c) => a + c[1], 0) / cs.length];
      return { p, top: Math.max(...bs.map(b => b.h)) + 4, bs };
    };
    T.south = { p: world.gates[0].p, top: world.gates[0].top };
    T.north = { p: world.gates[1].p, top: world.gates[1].top };
    T.gym = { p: SPOTS[2].p, top: SPOTS[2].top, R0: SPOTS[2].R0 };
    T.buxian = { p: SPOTS[1].p, top: SPOTS[1].top };
    T.library = { p: SPOTS[3].p, top: SPOTS[3].top, R0: SPOTS[3].R0 };
    T.f1818 = { p: SPOTS[4].p, top: SPOTS[4].top, R0: SPOTS[4].R0 + 9 };
    T.boxue = grp('boxue');
    const dm = grp('dorm');
    if (dm) {
      const names = [...new Set(dm.bs.map(b => b.dname))];
      dm.groups = names.map(n => { const bs = dm.bs.filter(b => b.dname === n), cs = bs.map(b => centroid(b.p));
        return { n, p: [cs.reduce((a, c) => a + c[0], 0) / cs.length, cs.reduce((a, c) => a + c[1], 0) / cs.length], top: Math.max(...bs.map(b => b.h)) + 3 }; });
      T.dorm = dm;
    }
  }

  world.update = (t) => {
    world.updateTraffic(t);
    if (world.waterTex) world.waterTex.offset.set(t * 0.004, t * 0.0025);
    if (world.flag) { const pos = world.flag.geometry.attributes.position; for (let i = 0; i < pos.count; i++) { const x = pos.getX(i); pos.setZ(i, Math.sin(x * 1.2 - t * 5) * 0.3 * (x + 3) / 6); } pos.needsUpdate = true; }
  };
  world.highlight = (i, k) => {
    for (const e of world.hl[i] || []) {
      const kk = k * (world.hlK[i] || 1);
      e.m.color.copy(e.base).lerp(accent, kk * 0.13);
      if (e.m.emissive) e.m.emissive.copy(e.em || new THREE.Color(0)).lerp(accent, kk * 0.1);
    }
  };
  return world;
}

function makeEnv(renderer) {
  const s = new THREE.Scene();
  const geo = new THREE.SphereGeometry(100, 32, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: `varying vec3 vP; void main(){ vec3 d = normalize(vP); float h = d.y;
      vec3 zen = vec3(0.45,0.62,0.82), hor = vec3(0.96,0.90,0.80), gnd = vec3(0.62,0.58,0.50);
      vec3 c = h > 0. ? mix(hor, zen, pow(h, 0.6)) : mix(hor, gnd, pow(-h, 0.4));
      vec3 sd = normalize(vec3(-0.55, 0.52, 0.65)); float sun = pow(max(dot(d, sd), 0.), 400.);
      c += vec3(6.,5.2,4.)*sun + vec3(0.25,0.18,0.1)*pow(max(dot(d, sd),0.), 8.);
      gl_FragColor = vec4(c,1.); }`,
  });
  s.add(new THREE.Mesh(geo, mat));
  const pm = new THREE.PMREMGenerator(renderer);
  const rt = pm.fromScene(s, 0.02);
  return rt.texture;
}
