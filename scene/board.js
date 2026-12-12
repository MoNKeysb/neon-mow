// Board frames (3D, frozen kit) + scene backdrops (Canvas 2D painted in the board camera's perspective). Mock only.
import { THREE, mat, sceneFor, bakeCanvas, glowPath, glowPoly, glowCore, chiselBox, boxUV, boxMats, rng, countTris, renderer } from '../src/render3d/style-frozen.js';
import { bipyramid } from '../src/render3d/style-ext.js';
import { fusedModel } from './tiles.js';
import { SCENES3, HOOKS3, PAINT3 } from './v3.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const now = () => performance.now();
function gpuSync() { const gl = renderer().getContext(), q = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, q); }
function mixHex(a, b, t) { const A = new THREE.Color(a), B = new THREE.Color(b); return '#' + A.lerp(B, t).getHexString(); }
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };

// ---------------------------------------------------------------- scenes
// style: 'metal' (B1: raised rims, cyan-outlined plates, posts with orbs) | 'stone' (B2: chiselled border, stone plates,
// seam nodes, obelisks with crystals). line = frame neon, orb = pylon light, rim / tile = material tints. h0 = floor height
// of the backdrop in cells (board sits on it = 'ground'; far below = floating platform -> parallax depth for free).
export const SCENES = {
  // ---- normal fights (random, visual-only stream)
  city:    { name: '霓虹城市', kind: 'normal', style: 'metal', line: '#3df0ff', orb: '#ff33aa', rim: '#2a4a5a', tile: '#9fb4ff', h0: -6, paint: 'city' },
  moon:    { name: '月面', kind: 'normal', style: 'stone', line: '#bff4ff', orb: '#7fd8ff', rim: '#9aa0a8', tile: '#8a96b8', h0: 0, paint: 'moon' },
  space:   { name: '星海', kind: 'normal', style: 'metal', line: '#9d7bff', orb: '#ff5ad8', rim: '#30305a', tile: '#a49cff', h0: -12, paint: 'space' },
  desert:  { name: '霓虹沙海', kind: 'normal', style: 'stone', line: '#ffc06a', orb: '#3df0ff', rim: '#b89878', tile: '#8a90b0', h0: 0, paint: 'desert' },
  jungle:  { name: '遗迹丛林', kind: 'normal', style: 'stone', line: '#7dffb0', orb: '#ff5ad8', rim: '#7f9c88', tile: '#7f9cb0', h0: -3, paint: 'jungle' },
  ice:     { name: '冰原', kind: 'normal', style: 'metal', line: '#aef4ff', orb: '#ffffff', rim: '#4a6a88', tile: '#a8c8ff', h0: 0, paint: 'ice' },
  ocean:   { name: '深海', kind: 'normal', style: 'stone', line: '#4dfff0', orb: '#ff7ad8', rim: '#6a9ca0', tile: '#7aa8c0', h0: -0.3, paint: 'ocean' },
  volcano: { name: '熔岩地', kind: 'normal', style: 'stone', line: '#ffa040', orb: '#ffd25a', rim: '#6a5a58', tile: '#8a88a8', h0: 0, paint: 'volcano' },
  // ---- plain frames for the B1 / B2 comparison (theme colours, no themed backdrop)
  b1:      { name: 'B1 金属框＋透视格线', kind: 'plain', style: 'metal', line: '#3df0ff', orb: '#ff33aa', rim: '#2a4a5a', tile: '#9fb4ff', h0: 0, paint: 'grid' },
  b2:      { name: 'B2 石台＋电路纹', kind: 'plain', style: 'stone', line: '#7dffd8', orb: '#ff33aa', rim: '#8fa6aa', tile: '#7f90c0', h0: 0, paint: 'traces' },
  // ---- one per boss (fixed)
  neon_eye:       { name: '监视之塔', kind: 'boss', boss: 'neon_eye', style: 'metal', line: '#ff4ad8', orb: '#3df0ff', rim: '#4a2a5a', tile: '#c0a0ff', h0: -6, paint: 'eye' },
  fission_core:   { name: '裂变反应堆', kind: 'boss', boss: 'fission_core', style: 'metal', line: '#ffd23a', orb: '#ff8a2a', rim: '#4a4a3a', tile: '#a8a8c0', h0: -2.5, paint: 'reactor' },
  void_carrier:   { name: '深空船坞', kind: 'boss', boss: 'void_carrier', style: 'metal', line: '#b48aff', orb: '#4a6bff', rim: '#2a2448', tile: '#a090ff', h0: -8, paint: 'dock' },
  siege_colossus: { name: '废墟要塞', kind: 'boss', boss: 'siege_colossus', style: 'stone', line: '#ffb24a', orb: '#ff5a3a', rim: '#a08a78', tile: '#8a8aa8', h0: 0, paint: 'ruins' },
  neon_sovereign: { name: '王座天穹', kind: 'boss', boss: 'neon_sovereign', style: 'stone', line: '#ffd25a', orb: '#c58bff', rim: '#b0a090', tile: '#a090d0', h0: -5, paint: 'throne', forms: { 1: ['#ffd25a', '#9d7bff'], 2: ['#ff5ad8', '#ffd25a'], 3: ['#ffffff', '#ffd25a'] } },
};

// ---------------------------------------------------------------- board frame model
function boardModel(sc, L, th, geo) {
  const COLS = L.board.cols, ROWS = L.board.rows, hu = COLS / 2, hc = ROWS / 2, g = new THREE.Group(), r = rng(5);
  const W = (u, h, v) => V3(u - hu, h, v - hc);
  const { TT, HB, M, pyl } = geo, F = sc.line, DG = th.danger, base = th.base;
  const add = (m, mtl, p) => { const o = new THREE.Mesh(m, mtl); if (p) o.position.copy(p); g.add(o); return o; };
  const lineF = mat.line(F, 0.85, 0.4), lineD = mat.line(DG, 1.0, 0.35);
  if (sc.style === 'metal') {
    const slabM = mat.gold(mixHex(base, sc.rim, 0.55), 0.6, 0, 0.35, 0.5), rimM = mat.gold(mixHex(base, sc.rim, 0.75), 0.5, 0, 0.4, 0.6);
    const RW = 0.17, RH = 0.2, x0 = -M, x1 = COLS + M;
    add(new THREE.BoxGeometry(x1 - x0, -TT - HB, ROWS + M + 0.02), slabM, W((x0 + x1) / 2, (HB - TT) / 2, (ROWS - M + 0.02) / 2));
    add(new THREE.BoxGeometry(RW, RH + TT, ROWS + M), rimM, W(x0 - RW / 2 + 0.02, (RH - TT) / 2, (ROWS - M) / 2));
    add(new THREE.BoxGeometry(RW, RH + TT, ROWS + M), rimM, W(x1 + RW / 2 - 0.02, (RH - TT) / 2, (ROWS - M) / 2));
    add(new THREE.BoxGeometry(x1 - x0 + 2 * RW, RH + TT, RW), rimM, W((x0 + x1) / 2, (RH - TT) / 2, -M - RW / 2 + 0.02));
    const yT = RH + 0.002;
    glowPath(g, [W(x0 + 0.02, yT, ROWS), W(x0 + 0.02, yT, -M + 0.02), W(x1 - 0.02, yT, -M + 0.02), W(x1 - 0.02, yT, ROWS)], V3(0, 1, 0), { w: 0.03, d: 0.006, mat: lineF, fringe: 1.4 });
    glowPath(g, [W(x0 - RW + 0.02, yT, ROWS), W(x0 - RW + 0.02, yT, -M - RW + 0.02), W(x1 + RW - 0.02, yT, -M - RW + 0.02), W(x1 + RW - 0.02, yT, ROWS)], V3(0, 1, 0), { w: 0.02, d: 0.006, mat: mat.line(F, 0.45, 0.2), fringe: 0 });
    const zf = ROWS + 0.021, hv = (HB - TT) / 2;
    for (let i = 0; i < 9; i++) { const u0 = -M + 0.18 + i * ((COLS + 2 * M - 0.36) / 9), u1 = u0 + 0.3;
      glowPath(g, [W(u0, hv, zf), W(u1, hv, zf)], V3(0, 0, 1), { w: Math.max(0.03, (-TT - HB) * 0.32), d: 0.004, mat: lineF, fringe: 0.8 }); }
    const tA = mat.gold(mixHex('#000000', sc.tile, 0.055), 0.9, 0, 0.05, 0.15), tB = mat.gold(mixHex('#000000', sc.tile, 0.085), 0.9, 0, 0.05, 0.15);
    const tD = mat.gold(mixHex('#000000', DG, 0.2), 0.9, 0.9, 0.05, 0.15), lineT = mat.line(F, 0.5, 0.3);
    const GAP = 0.05, TH = 0.07;
    for (let rr = 0; rr < ROWS; rr++) for (let c = 0; c < COLS; c++) {
      const danger = rr === ROWS - 1, m = danger ? tD : (rr + c) % 2 ? tB : tA;
      add(new THREE.BoxGeometry(1 - 2 * GAP, TH, 1 - 2 * GAP), m, W(c + 0.5, -TH / 2, rr + 0.5));
      const e = 0.07, y = 0.001;
      glowPoly(g, [W(c + e, y, rr + e), W(c + 1 - e, y, rr + e), W(c + 1 - e, y, rr + 1 - e), W(c + e, y, rr + 1 - e)], V3(0, 1, 0), { w: 0.014, d: 0.003, mat: danger ? lineD : lineT, fringe: danger ? 1.6 : 1.0 });
    }
    for (const [u, v, h] of pyl) {
      add(new THREE.BoxGeometry(0.16, h - HB, 0.16), rimM, W(u, (h + HB) / 2, v));
      glowPath(g, [W(u, HB + 0.05, v + 0.081), W(u, h - 0.05, v + 0.081)], V3(0, 0, 1), { w: 0.022, d: 0.004, mat: lineF, fringe: 1.0 });
      const orb = add(new THREE.IcosahedronGeometry(0.11, 1), mat.crystal(mixHex(sc.orb, '#ffffff', 0.55), 0.9, 0.9), W(u, h + 0.1, v)); orb.userData.glow = true; orb.userData.part = 'orb';
      glowCore(g, W(u, h + 0.1, v), [[0.34, sc.orb, 0.45], [0.13, '#ffffff', 0.85]], 'orbcore', 0.12);
    }
  } else {
    const tint = sc.rim, deep = mat.body('deep', tint), side = mat.body('side', tint), top = mat.body('top', tint);
    const tileA = mat.body('deep', mixHex(sc.tile, '#5a6a90', 0.3)), tileB = mat.body('deep', mixHex(sc.tile, '#7a8ab8', 0.3)), tileD = mat.body('side', mixHex('#c0405a', DG, 0.35));
    const x0 = -M, x1 = COLS + M, BW = M + 0.1;
    add(new THREE.BoxGeometry(x1 - x0, 0.02, ROWS + M), mat.groove(), W(COLS / 2, -TT - 0.01, (ROWS - M) / 2));
    const borderBlock = (cu, cv, w, d) => { const b = new THREE.Mesh(chiselBox(w, d, -HB, r, 2, 1, 1.2), [side, side, side, side, top, deep]); b.rotation.x = -Math.PI / 2; b.position.copy(W(cu, HB / 2, cv)); g.add(b); };
    for (let rr = 0; rr < ROWS; rr++) { borderBlock(-BW / 2, rr + 0.5, BW - 0.03, 0.97); borderBlock(COLS + BW / 2, rr + 0.5, BW - 0.03, 0.97); }
    for (let c = -1; c <= COLS; c++) borderBlock(c + 0.5, -BW / 2, c < 0 || c >= COLS ? BW : 0.97, BW - 0.03);
    const fh = -HB - TT;
    for (let i = 0; i < 10; i++) { const w = (COLS + 2 * BW) / 10, cu = -BW + w * (i + 0.5);
      const b = new THREE.Mesh(chiselBox(w - 0.025, fh, 0.12, r, 2, 1, 1.0), boxMats(i % 2 ? side : deep, top)); b.position.copy(W(cu, -TT - fh / 2, ROWS)); g.add(b); }
    const yb = 0.004;
    glowPath(g, [W(-BW * 0.45, yb, ROWS - 0.05), W(-BW * 0.45, yb, -BW * 0.45), W(COLS + BW * 0.45, yb, -BW * 0.45), W(COLS + BW * 0.45, yb, ROWS - 0.05)], V3(0, 1, 0), { w: 0.026, d: 0.006, mat: lineF, fringe: 1.3 });
    for (let rr = 1; rr < ROWS; rr++) for (const s of [-1, 1]) { const ux = s < 0 ? -BW * 0.45 : COLS + BW * 0.45;
      glowPath(g, [W(ux, yb, rr), W(ux - s * BW * 0.4, yb, rr)], V3(0, 1, 0), { w: 0.022, d: 0.006, mat: lineF, fringe: 1.0 }); }
    const zf = ROWS + 0.061, hm = -TT - fh * 0.45;
    glowPath(g, [W(-BW + 0.1, hm, zf), W(COLS / 2 - 0.6, hm, zf), W(COLS / 2 - 0.45, hm - fh * 0.25, zf), W(COLS / 2 + 0.45, hm - fh * 0.25, zf), W(COLS / 2 + 0.6, hm, zf), W(COLS + BW - 0.1, hm, zf)], V3(0, 0, 1), { w: Math.max(0.025, fh * 0.16), d: 0.004, mat: lineF, fringe: 1.0 });
    const GAP = 0.045, TH = 0.07;
    for (let rr = 0; rr < ROWS; rr++) for (let c = 0; c < COLS; c++) {
      const danger = rr === ROWS - 1, m = danger ? tileD : (rr + c) % 2 ? tileB : tileA;
      const t = new THREE.Mesh(chiselBox(1 - 2 * GAP, 1 - 2 * GAP, TH, r, 2, 2, 0.5), [m, m, m, m, m, deep]); t.rotation.x = -Math.PI / 2; t.position.copy(W(c + 0.5, -TH / 2, rr + 0.5)); g.add(t);
    }
    for (let rr = 1; rr < ROWS; rr++) for (let c = 1; c < COLS; c++) {
      const s = 0.05, p = W(c, -0.01, rr);
      glowPoly(g, [V3(p.x, p.y, p.z - s), V3(p.x + s, p.y, p.z), V3(p.x, p.y, p.z + s), V3(p.x - s, p.y, p.z)], V3(0, 1, 0), { w: 0.018, d: 0.004, mat: rr === ROWS - 1 ? lineD : lineF, fringe: 1.2 });
    }
    for (const [u, v, h] of pyl) {
      const ob = new THREE.Mesh(boxUV(new THREE.CylinderGeometry(0.07, 0.13, h - HB, 4), 2), [side, top, deep]); ob.position.copy(W(u, (h + HB) / 2, v)); ob.rotation.y = Math.PI / 4; g.add(ob);
      glowPath(g, [W(u, HB + 0.05, v + 0.07), W(u, h - 0.06, v + 0.045)], V3(0, 0.2, 1), { w: 0.02, d: 0.004, mat: lineF, fringe: 1.0 });
      const gem = new THREE.Mesh(bipyramid(4, 0.075, 0.15, 0.09), mat.crystal(sc.orb, 0.9, 0.85)); gem.position.copy(W(u, h + 0.14, v)); gem.userData.glow = true; gem.userData.part = 'gem'; g.add(gem);
      glowCore(g, W(u, h + 0.14, v), [[0.3, sc.orb, 0.45], [0.11, '#ffffff', 0.8]], 'gemcore', 0.12);
    }
  }
  return g;
}
function boardCamera(L, ox, oy, pxPer, S) {
  const k = L.cam, cam = new THREE.PerspectiveCamera(40, 1, 0.1, 200);
  cam.position.set(0, k.D * k.s, k.D * k.c); cam.up.set(0, 1, 0); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(true);
  const A = 2 * pxPer * k.F / S, Cx = 2 * pxPer * (k.cx - ox) / S - 1, Cy = 1 - 2 * pxPer * (k.cy - oy) / S, n = 0.5, f = 200;
  cam.projectionMatrix.set(A, 0, -Cx, 0, 0, A, -Cy, 0, 0, 0, -(f + n) / (f - n), -2 * f * n / (f - n), 0, 0, -1, 0);
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); cam.updateProjectionMatrix = () => {};
  return cam;
}
export function boardGeo(L, style) {
  const P = (u, v, h) => G.Layout.pt(L, u, v, h), b = L.board, slot = b.slot || b, COLS = b.cols, ROWS = b.rows;
  const TT = 0.07, M = style === 'metal' ? 0.14 : 0.1, yBot = slot.y + slot.h - 0.5;
  let lo = -TT, hi = -TT - 4; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (P(COLS / 2, ROWS, m).y > yBot) hi = m; else lo = m; }
  const HB = lo, topLimit = L.queue.y + L.queue.h + 2;
  const pyl = [[-M - 0.1, -M - 0.1, 0.8], [COLS + M + 0.1, -M - 0.1, 0.8], [-M - 0.1, ROWS - 0.05, 0.55], [COLS + M + 0.1, ROWS - 0.05, 0.55]].map(([u, v, h]) => {
    let ht = h; while (ht > 0.1 && P(u, v, ht + 0.35).y < topLimit) ht -= 0.02; return [u, v, ht]; });
  return { TT, HB, M, pyl, yBot, topLimit };
}

// ---------------------------------------------------------------- backdrop painters (Canvas 2D, board perspective)
function painterKit(x, L, h0) {
  const P = (u, v, h) => G.Layout.pt(L, u, v, h == null ? h0 : h);
  const k = L.cam, ok = (v, h) => (k.D - (h == null ? h0 : h) * k.s - (v - k.hc) * k.c) > 3;
  const path = (pts, h) => { x.beginPath(); pts.forEach((q, i) => { const p = P(q[0], q[1], q[2] != null ? q[2] : h); i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y); }); };
  const ell = (u, v, r, h) => { const c = P(u, v, h), a = P(u + r, v, h), b = P(u, v + r, h), d = P(u, v - r, h); return { x: c.x, y: (b.y + d.y) / 2, rx: Math.abs(a.x - c.x), ry: Math.abs(b.y - d.y) / 2 }; };
  const oval = (e) => { x.beginPath(); x.ellipse(e.x, e.y, Math.max(0.1, e.rx), Math.max(0.1, e.ry), 0, 0, 7); };
  // a box on the floor: visible faces = top, front (+v), and the side facing the centre line
  const box = (u0, v0, u1, v1, hb, ht, cTop, cFront, cSide) => {
    const um = (u0 + u1) / 2;
    if (um < 2.5) { path([[u1, v0, hb], [u1, v1, hb], [u1, v1, ht], [u1, v0, ht]]); x.fillStyle = cSide; x.fill(); }
    else { path([[u0, v0, hb], [u0, v1, hb], [u0, v1, ht], [u0, v0, ht]]); x.fillStyle = cSide; x.fill(); }
    path([[u0, v1, hb], [u1, v1, hb], [u1, v1, ht], [u0, v1, ht]]); x.fillStyle = cFront; x.fill();
    path([[u0, v0, ht], [u1, v0, ht], [u1, v1, ht], [u0, v1, ht]]); x.fillStyle = cTop; x.fill();
  };
  const glow = (px, py, r, col, a) => { const gr = x.createRadialGradient(px, py, 0, px, py, r); gr.addColorStop(0, rgba(col, a)); gr.addColorStop(1, rgba(col, 0)); x.fillStyle = gr; x.fillRect(px - r, py - r, 2 * r, 2 * r); };
  return { P, ok, path, ell, oval, box, glow, h0 };
}
const fillBg = (x, W, H, c0, c1, cy = 0.55) => { const gr = x.createRadialGradient(W / 2, H * cy, 20, W / 2, H * cy, H * 0.8); gr.addColorStop(0, c0); gr.addColorStop(1, c1); x.fillStyle = gr; x.fillRect(0, 0, W, H); };

const PAINT = {
  grid(x, L, sc, r, K, W, H) {
    fillBg(x, W, H, '#170d3a', '#05050f');
    x.lineWidth = 1;
    x.beginPath(); for (let i = -16; i <= 21; i++) { const a = K.P(i, -20), z = K.P(i, 14); x.moveTo(a.x, a.y); x.lineTo(z.x, z.y); } x.strokeStyle = 'rgba(61,240,255,0.2)'; x.stroke();
    x.beginPath(); for (let j = -20; j <= 14; j++) { const a = K.P(-20, j), z = K.P(25, j); x.moveTo(a.x, a.y); x.lineTo(z.x, z.y); } x.strokeStyle = 'rgba(255,51,170,0.14)'; x.stroke();
  },
  traces(x, L, sc, r, K, W, H) {
    fillBg(x, W, H, '#14102e', '#05050f');
    x.lineWidth = 1;
    for (let i = 0; i < 70; i++) { const side = i % 2 ? 1 : -1, v = r() * 30 - 20, u0 = side < 0 ? -0.6 : 5.6, l1 = 0.5 + r() * 3, j = (r() - 0.5) * 2, l2 = 0.5 + r() * 6;
      const pts = [[u0, v], [u0 + side * l1, v], [u0 + side * (l1 + Math.abs(j)), v + j], [u0 + side * (l1 + Math.abs(j) + l2), v + j]]; if (!K.ok(v + 2)) continue;
      K.path(pts); x.strokeStyle = rgba(i % 3 ? '#7dffd8' : '#ff33aa', 0.28); x.stroke(); const e = K.P(...pts[3]); x.fillStyle = rgba(i % 3 ? '#7dffd8' : '#ff33aa', 0.5); x.beginPath(); x.arc(e.x, e.y, 1.5, 0, 7); x.fill(); }
  },
  city(x, L, sc, r, K, W, H, opt = {}) {
    fillBg(x, W, H, '#0b1026', '#03040a');
    const h0 = sc.h0, B = 2.2;
    // streets
    x.lineWidth = 1;
    for (let i = -24; i <= 30; i++) { const u = i * B - 0.3; if (!K.ok(30)) continue; K.path([[u, -40], [u, 22]]); x.strokeStyle = i % 4 === 0 ? rgba(opt.ave || '#ff33aa', 0.55) : rgba('#3df0ff', 0.16); x.lineWidth = i % 4 === 0 ? 1.6 : 0.8; x.stroke(); }
    for (let j = -18; j <= 10; j++) { const v = j * B - 0.3; K.path([[-50, v], [55, v]]); x.strokeStyle = j % 4 === 0 ? rgba(opt.ave2 || '#3df0ff', 0.5) : rgba('#3df0ff', 0.14); x.lineWidth = j % 4 === 0 ? 1.5 : 0.8; x.stroke(); }
    // buildings, far rows first, outer first
    const list = [];
    for (let j = -18; j < 10; j++) for (let i = -24; i < 30; i++) { if (r() < 0.25) continue; const u0 = i * B + 0.15, v0 = j * B + 0.15, hgt = 0.4 + r() * r() * 3.2; list.push([u0, v0, hgt, r()]); }
    list.sort((a, b) => a[1] - b[1] || Math.abs(b[0] - 2.5) - Math.abs(a[0] - 2.5));
    for (const [u0, v0, hg, q] of list) { const u1 = u0 + B - 0.6, v1 = v0 + B - 0.6; if (!K.ok(v1, h0 + hg)) continue;
      K.box(u0, v0, u1, v1, h0, h0 + hg, q < 0.5 ? '#141a33' : '#1a1430', '#0c1022', '#090c1a');
      // lit windows on the front face
      const wn = Math.floor(hg * 3);
      for (let a = 0; a < wn; a++) for (let b2 = 0; b2 < 4; b2++) if (r() < 0.35) { const p = K.P(u0 + 0.15 + b2 * (u1 - u0 - 0.3) / 3.2, v1, h0 + 0.2 + a * 0.3); x.fillStyle = r() < 0.5 ? 'rgba(61,240,255,0.7)' : 'rgba(255,90,216,0.6)'; x.fillRect(p.x, p.y, 1.2, 1.2); }
      if (q > 0.85) { const p = K.P((u0 + u1) / 2, (v0 + v1) / 2, h0 + hg); K.glow(p.x, p.y, 6, q > 0.93 ? '#ff33aa' : '#3df0ff', 0.6); }
    }
  },
  moon(x, L, sc, r, K, W, H) {
    fillBg(x, W, H, '#3a3e4a', '#0d0e13', 0.5);
    for (let i = 0; i < 1800; i++) { x.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.12)'; x.fillRect(r() * W, r() * H, 1 + r() * 1.5, 1 + r() * 1.5); }
    const cr = []; for (let i = 0; i < 46; i++) cr.push([r() * 30 - 12, r() * 34 - 20, 0.15 + r() * r() * 2.2]);
    cr.sort((a, b) => a[1] - b[1]);
    for (const [u, v, rad] of cr) { if (!K.ok(v + rad)) continue; const e = K.ell(u, v, rad);
      K.oval({ x: e.x + e.rx * 0.08, y: e.y + e.ry * 0.12, rx: e.rx * 1.12, ry: e.ry * 1.12 }); x.fillStyle = 'rgba(200,205,220,0.10)'; x.fill();
      K.oval(e); const gr = x.createLinearGradient(e.x - e.rx, e.y - e.ry, e.x + e.rx, e.y + e.ry); gr.addColorStop(0, 'rgba(0,0,0,0.55)'); gr.addColorStop(0.6, 'rgba(20,22,30,0.25)'); gr.addColorStop(1, 'rgba(210,220,235,0.22)'); x.fillStyle = gr; x.fill(); }
    // a lunar base's survey lines + beacons (neon family)
    x.setLineDash([4, 6]); K.path([[-14, 9], [-3, 9], [-3, -16]]); x.strokeStyle = 'rgba(127,216,255,0.35)'; x.lineWidth = 1; x.stroke(); K.path([[22, -14], [9, -6], [9, 14]]); x.stroke(); x.setLineDash([]);
    for (const [u, v] of [[-3, 9], [-3, -16], [9, -6], [-10, -4], [14, 4]]) { const p = K.P(u, v); K.glow(p.x, p.y, 7, '#7fd8ff', 0.7); }
  },
  space(x, L, sc, r, K, W, H, opt = {}) {
    x.fillStyle = '#03020a'; x.fillRect(0, 0, W, H);
    for (const [cx, cy, rr, c, a] of opt.neb || [[W * 0.15, H * 0.3, 260, '#6e28c8', 0.35], [W * 0.9, H * 0.7, 300, '#1a6a9a', 0.3], [W * 0.6, H * 0.95, 220, '#c8287c', 0.22]]) K.glow(cx, cy, rr, c, a);
    for (let i = 0; i < 520; i++) { const s = r(), px = r() * W, py = r() * H; x.fillStyle = `rgba(${s > 0.8 ? '255,220,255' : '220,235,255'},${0.25 + s * 0.6})`; x.fillRect(px, py, s > 0.92 ? 1.8 : 1, s > 0.92 ? 1.8 : 1); if (s > 0.985) K.glow(px, py, 6, '#bfe0ff', 0.5); }
    if (opt.planet !== false) { // planet low left, with a ring
      const px = W * 0.06, py = H * 0.86, R = 120, gr = x.createRadialGradient(px + 40, py - 50, 10, px, py, R); gr.addColorStop(0, '#5a4aa8'); gr.addColorStop(0.7, '#20184a'); gr.addColorStop(1, '#0a0618');
      x.fillStyle = gr; x.beginPath(); x.arc(px, py, R, 0, 7); x.fill(); x.strokeStyle = 'rgba(160,140,255,0.5)'; x.lineWidth = 1.5; x.beginPath(); x.ellipse(px, py, R * 1.6, R * 0.35, -0.3, 0, 7); x.stroke(); }
  },
  desert(x, L, sc, r, K, W, H) {
    fillBg(x, W, H, '#3a2216', '#0d0705');
    for (let j = -16; j < 18; j++) { const v0 = j * 1.5, ph = r() * 6, amp = 0.35 + r() * 0.3, pts = [], pts2 = [];
      for (let u = -30; u <= 35; u += 0.5) { const v = v0 + Math.sin(u * 0.45 + ph) * amp + Math.sin(u * 1.3 + ph * 2) * 0.1; pts.push([u, v]); pts2.push([u, v + 0.55]); }
      if (!K.ok(v0 + 1)) continue;
      K.path(pts.concat(pts2.slice().reverse())); x.fillStyle = 'rgba(0,0,0,0.28)'; x.fill();
      K.path(pts); x.strokeStyle = 'rgba(255,190,120,0.28)'; x.lineWidth = 1.2; x.stroke(); }
    for (let i = 0; i < 1000; i++) { x.fillStyle = 'rgba(255,200,150,0.05)'; x.fillRect(r() * W, r() * H, 1, 1); }
    // half-buried neon obelisks
    for (const [u, v] of [[-6, -6], [11, -10], [-9, 6], [13, 3], [-2, -14]]) { if (!K.ok(v)) continue; const a = K.P(u, v, 0), b = K.P(u - 0.3, v + 0.2, 1.4); x.strokeStyle = 'rgba(30,20,14,0.9)'; x.lineWidth = 4; x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); x.stroke(); K.glow(b.x, b.y, 8, '#3df0ff', 0.75); }
  },
  jungle(x, L, sc, r, K, W, H) {
    fillBg(x, W, H, '#0a2214', '#020804');
    const blobs = []; for (let i = 0; i < 260; i++) blobs.push([r() * 46 - 20, r() * 40 - 26, 0.6 + r() * 1.6, r()]);
    blobs.sort((a, b) => a[1] - b[1]);
    const greens = ['#0f3a1e', '#145028', '#0c2c18', '#1c5a2a', '#0a2a20'];
    for (const [u, v, rad, q] of blobs) { if (!K.ok(v + rad)) continue; const e = K.ell(u, v, rad);
      K.oval({ x: e.x + 2, y: e.y + 3, rx: e.rx, ry: e.ry }); x.fillStyle = 'rgba(0,0,0,0.35)'; x.fill();
      K.oval(e); const gr = x.createRadialGradient(e.x - e.rx * 0.3, e.y - e.ry * 0.3, 1, e.x, e.y, e.rx); gr.addColorStop(0, greens[Math.floor(q * 5)].replace('#', '#')); gr.addColorStop(1, '#04140a'); x.fillStyle = gr; x.fill();
      if (q > 0.7) { const p = K.P(u + rad * 0.3, v - rad * 0.2); K.glow(p.x, p.y, 4 + q * 4, q > 0.88 ? '#3df0ff' : '#b6ff5a', 0.55); } }
    // vines of light (bioluminescent rivers)
    K.path([[-14, -24], [-8, -12], [-11, -2], [-6, 12]]); x.strokeStyle = 'rgba(125,255,176,0.25)'; x.lineWidth = 2; x.stroke();
    K.path([[20, -22], [15, -8], [18, 4], [12, 14]]); x.stroke();
  },
  ice(x, L, sc, r, K, W, H) {
    fillBg(x, W, H, '#123050', '#040a14');
    for (let i = 0; i < 26; i++) { const p = K.P(r() * 36 - 15, r() * 34 - 22); K.glow(p.x, p.y, 30 + r() * 60, '#cfe8ff', 0.06); }
    x.lineWidth = 1;
    for (let i = 0; i < 70; i++) { let u = r() * 40 - 17, v = r() * 36 - 24; const pts = [[u, v]]; for (let k = 0; k < 5; k++) { u += (r() - 0.5) * 3; v += (r() - 0.5) * 3; pts.push([u, v]); }
      if (!K.ok(v + 2)) continue; K.path(pts); x.strokeStyle = rgba('#bfefff', 0.12 + r() * 0.25); x.stroke(); }
    for (let i = 0; i < 160; i++) { const px = r() * W, py = r() * H; x.fillStyle = 'rgba(220,245,255,0.5)'; x.fillRect(px, py, 1, 1); }
    for (const [u, v] of [[-7, -9], [12, -4], [-10, 5], [15, 8]]) { if (!K.ok(v)) continue; const e = K.ell(u, v, 1.6); K.oval(e); x.fillStyle = 'rgba(120,220,255,0.10)'; x.fill(); x.strokeStyle = 'rgba(170,240,255,0.35)'; x.stroke(); }
  },
  ocean(x, L, sc, r, K, W, H) {
    fillBg(x, W, H, '#063646', '#010a10', 0.35);
    x.lineWidth = 1;
    for (let i = 0; i < 160; i++) { const u = r() * 40 - 17, v = r() * 36 - 24, rad = 0.4 + r() * 0.9; if (!K.ok(v + 1)) continue; const pts = []; for (let a = 0; a < 7; a++) { const t = a / 6 * Math.PI * 2, q = rad * (0.7 + r() * 0.5); pts.push([u + Math.cos(t) * q, v + Math.sin(t) * q]); } K.path(pts); x.closePath(); x.strokeStyle = 'rgba(140,255,240,0.12)'; x.stroke(); }
    // kelp: wavy strands rising from the floor
    for (let i = 0; i < 28; i++) { const u = r() < 0.5 ? -3 - r() * 12 : 8 + r() * 12, v = r() * 30 - 22; if (!K.ok(v)) continue; const pts = []; for (let k = 0; k <= 8; k++) pts.push([u + Math.sin(k * 0.9 + i) * 0.25, v, sc.h0 + k * 0.3]); K.path(pts); x.strokeStyle = 'rgba(40,160,120,0.45)'; x.lineWidth = 2; x.stroke(); }
    // light shafts from above-left
    for (let i = 0; i < 5; i++) { const x0 = r() * W, gr = x.createLinearGradient(x0, 0, x0 + 120, H); gr.addColorStop(0, 'rgba(120,255,240,0.08)'); gr.addColorStop(1, 'rgba(120,255,240,0)'); x.fillStyle = gr; x.beginPath(); x.moveTo(x0, 0); x.lineTo(x0 + 40, 0); x.lineTo(x0 + 200, H); x.lineTo(x0 + 120, H); x.fill(); }
    for (let i = 0; i < 40; i++) { const px = r() * W, py = r() * H, rr = 1 + r() * 2.5; x.strokeStyle = 'rgba(200,255,250,0.35)'; x.beginPath(); x.arc(px, py, rr, 0, 7); x.stroke(); }
  },
  volcano(x, L, sc, r, K, W, H) {
    fillBg(x, W, H, '#1e1010', '#050303');
    for (let i = 0; i < 1400; i++) { x.fillStyle = r() < 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.2)'; x.fillRect(r() * W, r() * H, 1.5, 1.5); }
    for (const [u, v, rad] of [[-8, -8, 1.8], [13, -12, 2.4], [-11, 7, 1.4], [16, 6, 1.8]]) { if (!K.ok(v + rad)) continue; const e = K.ell(u, v, rad); K.oval(e); const gr = x.createRadialGradient(e.x, e.y, 1, e.x, e.y, e.rx); gr.addColorStop(0, '#ffd25a'); gr.addColorStop(0.5, '#ff5a1a'); gr.addColorStop(1, '#3a0a04'); x.fillStyle = gr; x.fill(); K.glow(e.x, e.y, e.rx * 2.2, '#ff5a1a', 0.35); }
    for (let i = 0; i < 40; i++) { let u = r() * 40 - 17, v = r() * 36 - 24; const pts = [[u, v]]; for (let k = 0; k < 6; k++) { u += (r() - 0.5) * 2.5; v += (r() - 0.5) * 2.5; pts.push([u, v]); }
      if (!K.ok(v + 2)) continue; K.path(pts); x.save(); x.shadowColor = '#ff6a1a'; x.shadowBlur = 8; x.strokeStyle = 'rgba(255,120,40,0.75)'; x.lineWidth = 1.6; x.stroke(); x.restore(); K.path(pts); x.strokeStyle = 'rgba(255,230,150,0.7)'; x.lineWidth = 0.6; x.stroke(); }
    for (let i = 0; i < 60; i++) { const px = r() * W, py = r() * H; x.fillStyle = 'rgba(255,170,80,0.7)'; x.fillRect(px, py, 1.2, 1.2); }
  },
  // ---- bosses
  eye(x, L, sc, r, K, W, H) {
    PAINT.city(x, L, Object.assign({}, sc, { h0: sc.h0 }), r, K, W, H, { ave: '#ff4ad8', ave2: '#ff4ad8' });
    x.fillStyle = 'rgba(10,0,20,0.45)'; x.fillRect(0, 0, W, H);
    const cu = 2.5, cv = -3.5;
    for (const [rad, col, lw, a] of [[4, '#ff4ad8', 2.5, 0.8], [5.2, '#3df0ff', 1.2, 0.5], [7.5, '#ff4ad8', 1.5, 0.6], [11, '#3df0ff', 1, 0.4], [16, '#ff4ad8', 2, 0.35]]) {
      const pts = []; for (let k = 0; k <= 96; k++) { const t = k / 96 * Math.PI * 2; pts.push([cu + Math.cos(t) * rad, cv + Math.sin(t) * rad]); }
      K.path(pts.filter((p) => K.ok(p[1]))); x.save(); x.shadowColor = col; x.shadowBlur = 8; x.strokeStyle = rgba(col, a); x.lineWidth = lw; x.stroke(); x.restore(); }
    for (let k = 0; k < 48; k++) { const t = k / 48 * Math.PI * 2, a = [cu + Math.cos(t) * 7.5, cv + Math.sin(t) * 7.5], b = [cu + Math.cos(t) * (k % 4 ? 8.3 : 10.6), cv + Math.sin(t) * (k % 4 ? 8.3 : 10.6)]; if (!K.ok(b[1])) continue; K.path([a, b]); x.strokeStyle = 'rgba(255,74,216,0.5)'; x.lineWidth = 1; x.stroke(); }
    // iris fibres
    for (let k = 0; k < 72; k++) { const t = k / 72 * Math.PI * 2, a = [cu + Math.cos(t) * 4.2, cv + Math.sin(t) * 4.2], b = [cu + Math.cos(t + 0.08) * 7.2, cv + Math.sin(t + 0.08) * 7.2]; if (!K.ok(b[1])) continue; K.path([a, b]); x.strokeStyle = 'rgba(61,240,255,0.18)'; x.stroke(); }
  },
  reactor(x, L, sc, r, K, W, H) {
    fillBg(x, W, H, '#1a1a10', '#040403');
    const R = 0.9, cu = 2.5, cv = -2.5;
    x.lineWidth = 1;
    for (let i = -14; i < 18; i++) for (let j = -20; j < 14; j++) { const u = i * R * 1.5, v = j * R * Math.sqrt(3) + (i % 2 ? R * 0.866 : 0); if (!K.ok(v + 1)) continue;
      const pts = []; for (let k = 0; k < 6; k++) { const t = k * Math.PI / 3; pts.push([u + Math.cos(t) * R * 0.95, v + Math.sin(t) * R * 0.95]); } K.path(pts); x.closePath(); x.fillStyle = (i + j) % 3 ? '#14140e' : '#191912'; x.fill(); x.strokeStyle = 'rgba(255,210,58,0.10)'; x.stroke(); }
    for (const [rad, a] of [[6, 0.75], [9.5, 0.55], [14, 0.4]]) { const pts = []; for (let k = 0; k <= 96; k++) { const t = k / 96 * Math.PI * 2; pts.push([cu + Math.cos(t) * rad, cv + Math.sin(t) * rad]); }
      K.path(pts.filter((p) => K.ok(p[1]))); x.save(); x.shadowColor = '#c8ff3a'; x.shadowBlur = 10; x.strokeStyle = rgba('#d8ff6a', a); x.lineWidth = 3; x.stroke(); x.restore(); }
    for (let k = 0; k < 12; k++) { const t = k / 12 * Math.PI * 2 + 0.13, a = [cu + Math.cos(t) * 6, cv + Math.sin(t) * 6], b = [cu + Math.cos(t) * 14, cv + Math.sin(t) * 14]; if (!K.ok(b[1])) continue; K.path([a, b]); x.save(); x.shadowColor = '#c8ff3a'; x.shadowBlur = 8; x.strokeStyle = 'rgba(200,255,58,0.45)'; x.lineWidth = 2; x.stroke(); x.restore(); }
    // hazard band under the platform rim
    const hb = -0.6; for (let k = -12; k < 20; k++) { const u0 = k * 0.5; K.path([[u0, 8.4, hb], [u0 + 0.25, 8.4, hb], [u0 + 0.5, 9.2, hb], [u0 + 0.25, 9.2, hb]]); x.fillStyle = k % 2 ? 'rgba(255,210,58,0.55)' : 'rgba(20,20,10,0.8)'; x.fill(); }
  },
  dock(x, L, sc, r, K, W, H) {
    PAINT.space(x, L, sc, r, K, W, H, { planet: false, neb: [[W * 0.5, H * 0.75, 320, '#4a1a9a', 0.45], [W * 0.1, H * 0.2, 220, '#2a2aa8', 0.3]] });
    // gantry rails receding under the platform + hull plates
    for (const u of [-9, -5, 10, 14]) { K.path([[u, -40, -8], [u, 30, -8]]); x.strokeStyle = 'rgba(180,138,255,0.45)'; x.lineWidth = 1.5; x.stroke(); for (let v = -38; v < 28; v += 2.5) { if (!K.ok(v, -8)) continue; const p = K.P(u, v, -8); K.glow(p.x, p.y, 4, '#b48aff', 0.6); } }
    for (const [u0, v0, u1, v1, h] of [[-22, -10, -10, 20, -4], [15, -16, 27, 14, -5], [-26, -40, 30, -22, -9]]) { K.path([[u0, v0, h], [u1, v0, h], [u1, v1, h], [u0, v1, h]]); x.fillStyle = 'rgba(16,12,34,0.92)'; x.fill(); x.strokeStyle = 'rgba(180,138,255,0.35)'; x.lineWidth = 1; x.stroke();
      for (let k = 1; k < 6; k++) { const v = v0 + (v1 - v0) * k / 6; K.path([[u0, v, h], [u1, v, h]]); x.strokeStyle = 'rgba(180,138,255,0.12)'; x.stroke(); } }
  },
  ruins(x, L, sc, r, K, W, H) {
    fillBg(x, W, H, '#2a1c14', '#070504');
    for (let i = 0; i < 900; i++) { x.fillStyle = 'rgba(0,0,0,0.18)'; x.fillRect(r() * W, r() * H, 2, 2); }
    // fire glows first (under the walls)
    for (let i = 0; i < 9; i++) { const p = K.P(r() * 36 - 15, r() * 30 - 20); K.glow(p.x, p.y, 30 + r() * 40, '#ff6a1a', 0.22); }
    const walls = [];
    for (let i = 0; i < 34; i++) { const u = r() * 40 - 17, v = r() * 34 - 24; if (u > -1.5 && u < 6.5 && v > -2 && v < 9) continue; walls.push([u, v, r() < 0.5]); }
    walls.sort((a, b) => a[1] - b[1]);
    for (const [u, v, horiz] of walls) { if (!K.ok(v + 1)) continue; const len = 1 + r() * 2.5, n = Math.ceil(len / 0.5);
      for (let k = 0; k < n; k++) { const hg = 0.3 + r() * 1.1; const a = horiz ? [u + k * 0.5, v, u + k * 0.5 + 0.48, v + 0.35] : [u, v + k * 0.5, u + 0.35, v + k * 0.5 + 0.48]; K.box(a[0], a[1], a[2], a[3], 0, hg, '#4a3a30', '#2a201a', '#1e1712'); } }
    for (let i = 0; i < 200; i++) { const u = r() * 40 - 17, v = r() * 34 - 24; if (!K.ok(v)) continue; const p = K.P(u, v); x.fillStyle = r() < 0.5 ? '#3a2e26' : '#20180f'; x.fillRect(p.x, p.y, 2 + r() * 3, 1.5 + r() * 2); }
    for (let i = 0; i < 50; i++) { x.fillStyle = 'rgba(255,170,80,0.75)'; x.fillRect(r() * W, r() * H, 1.2, 1.2); }
  },
  throne(x, L, sc, r, K, W, H, opt = {}) {
    const [cA, cB] = opt.form || sc.forms[1];
    fillBg(x, W, H, mixHex('#1a1030', cB, 0.15), '#040208');
    const cu = 2.5, cv = -2.5;
    for (let k = 0; k < 24; k++) { const t0 = k / 24 * Math.PI * 2, t1 = t0 + Math.PI / 24, pts = [[cu + Math.cos(t0) * 5, cv + Math.sin(t0) * 5], [cu + Math.cos((t0 + t1) / 2) * 12, cv + Math.sin((t0 + t1) / 2) * 12], [cu + Math.cos(t1 + Math.PI / 24) * 5, cv + Math.sin(t1 + Math.PI / 24) * 5]];
      if (pts.some((p) => !K.ok(p[1]))) continue; K.path(pts); x.closePath(); x.fillStyle = rgba(k % 2 ? cA : cB, 0.08); x.fill(); x.strokeStyle = rgba(k % 2 ? cA : cB, 0.35); x.lineWidth = 1; x.stroke(); }
    for (const [rad, col, a] of [[5, cA, 0.8], [8.5, cB, 0.5], [12, cA, 0.6], [17, cB, 0.4]]) { const pts = []; for (let k = 0; k <= 96; k++) { const t = k / 96 * Math.PI * 2; pts.push([cu + Math.cos(t) * rad, cv + Math.sin(t) * rad]); }
      K.path(pts.filter((p) => K.ok(p[1]))); x.save(); x.shadowColor = col; x.shadowBlur = 8; x.strokeStyle = rgba(col, a); x.lineWidth = 2; x.stroke(); x.restore(); }
    // colonnade rising from the floor around the platform
    const cols = []; for (let k = 0; k < 16; k++) { const t = k / 16 * Math.PI * 2 + 0.1, u = cu + Math.cos(t) * 9, v = cv + Math.sin(t) * 9; cols.push([u, v]); }
    cols.sort((a, b) => a[1] - b[1]);
    for (const [u, v] of cols) { if (!K.ok(v + 1, -1)) continue; K.box(u - 0.35, v - 0.35, u + 0.35, v + 0.35, sc.h0, -1.2, '#3a3050', '#1c1630', '#141024'); const p = K.P(u, v, -1.2); K.glow(p.x, p.y, 9, cA, 0.7); }
  },
};

Object.assign(SCENES, SCENES3); Object.assign(PAINT, PAINT3);
// ---------------------------------------------------------------- bake one scene: board cache + backdrop
export function bakeScene(id, L, th, pxPer, opt = {}) {
  const sc = Object.assign({}, SCENES[id]); if (opt.form && sc.forms) { sc.line = sc.forms[opt.form][0]; sc.orb = sc.forms[opt.form][1]; }
  const LO = G.Layout, b = L.board, COLS = b.cols, ROWS = b.rows, P = (u, v, h) => LO.pt(L, u, v, h);
  const geo = boardGeo(L, sc.style), { TT, HB, M, yBot, topLimit } = geo;
  // board cache region: queue bottom .. slot bottom (as today)
  const y0 = Math.floor(topLimit - 2), y1 = Math.ceil(yBot + 1.5), Wl = L.W, Hl = y1 - y0;
  const Wp = Math.round(Wl * pxPer), Hp = Math.round(Hl * pxPer), S = Math.max(Wp, Hp);
  const H3 = HOOKS3[id];
  const t0 = now(); const model = H3 ? (H3.model ? H3.model(id, sc, L, th, geo) : null) : opt.fused ? fusedModel(id, sc, L, th, geo) : boardModel(sc, L, th, geo); const tBuild = now() - t0;
  let baked = null, tBake = 0, tWarm = 0;
  if (model) { const scene = sceneFor(model), cam = boardCamera(L, 0, y0, pxPer, S);
  const t1 = now(); baked = bakeCanvas(scene, cam, S); gpuSync(); tBake = now() - t1;
  const t1b = now(); bakeCanvas(scene, cam, S); gpuSync(); tWarm = now() - t1b; }
  const cv = document.createElement('canvas'); cv.width = Wp; cv.height = Hp; const x = cv.getContext('2d');
  const t2 = now();
  x.setTransform(pxPer, 0, 0, pxPer, 0, -y0 * pxPer);
  if (H3) { if (H3.under) H3.under(x, P, L, th, geo, model, pxPer); } else if (!opt.fused) { x.save(); x.shadowColor = 'rgba(0,0,0,0.9)'; x.shadowBlur = 16 * pxPer; x.shadowOffsetX = 4 * pxPer; x.shadowOffsetY = 4 * pxPer;
  x.beginPath(); [P(-M - 0.1, -M - 0.2, -TT), P(COLS + M + 0.1, -M - 0.2, -TT), P(COLS + M + 0.1, ROWS, HB), P(-M - 0.1, ROWS, HB)].forEach((q, i) => i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y)); x.closePath(); x.fillStyle = '#020308'; x.fill(); x.restore(); } else { x.save(); x.shadowColor = 'rgba(0,0,0,0.8)'; x.shadowBlur = 12 * pxPer; x.shadowOffsetX = 3 * pxPer; x.shadowOffsetY = 5 * pxPer; x.beginPath(); [P(0.05, 0.05, -0.2), P(COLS - 0.05, 0.05, -0.2), P(COLS - 0.05, ROWS - 0.05, -0.2), P(0.05, ROWS - 0.05, -0.2)].forEach((q, i) => i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y)); x.closePath(); x.fillStyle = 'rgba(0,0,0,0.55)'; x.fill(); x.restore(); }
  if (baked) { x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.drawImage(baked, 0, 0, Wp, Hp, 0, 0, Wp, Hp); x.restore(); }
  if (H3 && H3.over) H3.over(x, P, L, th, geo, model, pxPer);
  if (!H3) {
  const fogTop = P(0, -M, 0).y - 4, fogBot = P(0, ROWS * 0.45, 0).y;
  let gr = x.createLinearGradient(0, fogTop, 0, fogBot); gr.addColorStop(0, rgba(th.bg[0], 0.32)); gr.addColorStop(1, rgba(th.bg[0], 0));
  x.beginPath(); [P(-M, -M, 0), P(COLS + M, -M, 0), P(COLS + M, ROWS * 0.45, 0), P(-M, ROWS * 0.45, 0)].forEach((q, i) => i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y)); x.closePath(); x.fillStyle = gr; x.fill();
  x.save(); x.shadowColor = '#ff3b5c'; x.shadowBlur = 10 * pxPer; const n0 = P(0, ROWS, 0), n1 = P(COLS, ROWS, 0);
  x.strokeStyle = 'rgba(255,59,92,0.9)'; x.lineWidth = 2; x.setLineDash([8, 6]); x.beginPath(); x.moveTo(n0.x, n0.y + 0.5); x.lineTo(n1.x, n1.y + 0.5); x.stroke(); x.restore();
  }
  const tBoard2d = now() - t2;
  // backdrop: whole frame, half the device resolution (distant ground: soft is fine), painted once
  let bg = null, tBg = 0, bgBytes = 0;
  if (!opt.noBackdrop) {
    const kb = opt.bgScale || 0.5, Hf = L.H, bw = Math.round(Wl * pxPer * kb), bh = Math.round(Hf * pxPer * kb);
    const t3 = now(); bg = document.createElement('canvas'); bg.width = bw; bg.height = bh; const y = bg.getContext('2d'); y.setTransform(pxPer * kb, 0, 0, pxPer * kb, 0, 0);
    const K = painterKit(y, L, sc.flat ? 0 : sc.h0 === 0 ? HB : sc.h0), r = rng(opt.seed || 12345);
    PAINT[sc.paint](y, L, sc, r, K, Wl, Hf, opt.form && sc.forms ? { form: sc.forms[opt.form] } : {});
    // keep the HUD bands calm: darken behind the top bar / queue and behind the player row + hand
    const tb = L.queue.y + L.queue.h, pr = L.player.y - 50;
    let gg = y.createLinearGradient(0, 0, 0, tb + 30); gg.addColorStop(0, 'rgba(3,2,10,0.7)'); gg.addColorStop(0.6, 'rgba(3,2,10,0.15)'); gg.addColorStop(1, 'rgba(3,2,10,0)'); y.fillStyle = gg; y.fillRect(0, 0, Wl, tb + 30);
    gg = y.createLinearGradient(0, pr, 0, Hf); gg.addColorStop(0, 'rgba(3,2,10,0)'); gg.addColorStop(0.3, 'rgba(3,2,10,0.3)'); gg.addColorStop(1, 'rgba(3,2,10,0.7)'); y.fillStyle = gg; y.fillRect(0, pr, Wl, Hf - pr);
    tBg = now() - t3; bgBytes = bw * bh * 4;
  }
  return { sc, cv, x: 0, y: y0, w: Wl, h: Hl, px: pxPer, S, bg, bytes: Wp * Hp * 4, bgBytes, tris: model ? countTris(model) : 0,
    ms: { build: tBuild, bakeFirst: tBake, bakeWarm: tWarm, board2d: tBoard2d, backdrop: tBg } };
}
