// Round 3: single-scene deep dives modelled on the player's Gemini concepts. Mock only.
//  ice3    : chunky translucent ice cubes (kit crystal shell over a dark opaque core + frost cracks), frozen lake, aurora
//  desert3 : flat sand at h 0, the 5x7 grid scratched INTO the sand with a stick (2D, full res), dusk sky + ruins
import { THREE, mat, glowPath, glowPoly } from '../src/render3d/style-frozen.js';
import { build as buildIceCell } from './ice-cell.js';
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

// ======================================================================= ICE
export const ICE = { GAP: 0.075, IN: 0.075 };
// one crack pattern in cube-local units (-0.5..0.5), the same in every cube (no cube may read as special)
const CRACK = [[[-0.34, -0.18], [-0.12, -0.04], [0.02, -0.22], [0.2, -0.3]], [[-0.12, -0.04], [0.06, 0.16], [0.3, 0.24]], [[0.06, 0.16], [-0.14, 0.3]], [[0.02, -0.22], [0.26, -0.06]]];
function iceModel(id, sc, L, th, geo) {
  const COLS = L.board.cols, ROWS = L.board.rows, hu = COLS / 2, hc = ROWS / 2, g = new THREE.Group();
  const W = (u, h, v) => V3(u - hu, h, v - hc), DG = th.danger;
  const D = Math.min(0.45, -geo.HB - 0.008), GAP = ICE.GAP, S = 1 - 2 * GAP, IN = ICE.IN, cTop = -0.05;
  const shellN = mat.crystal('#6cc0ec', 0.07, 0.26, 0.6, 0.6, 0.35), shellD = mat.crystal('#ff5a80', 0.2, 0.36, 0.9, 0.6, 0.35);
  const coreN = mat.gold('#0d2c44', 0.55, 0.03, 0.1, 0.55), coreD = mat.gold('#3c0a1a', 0.6, 0.12, 0.1, 0.3);
  const frostN = mat.line('#c4f0ff', 0.26, 0.3, 0.5), frostD = mat.line('#ffb4c4', 0.45, 0.3, 0.6);
  const rimN = mat.line('#86e8ff', 0.85, 0.38, 1.0), rimD = mat.line(DG, 1.15, 0.4, 1.0);
  const edgeN = mat.line('#8fe2ff', 0.42, 0.35, 0.7), edgeD = mat.line(DG, 0.75, 0.35, 0.9);
  const add = (geo2, m, p) => { const o = new THREE.Mesh(geo2, m); o.position.copy(p); g.add(o); return o; };
  const hC = D - (0 - cTop) - 0.012;
  for (let rr = 0; rr < ROWS; rr++) for (let c = 0; c < COLS; c++) {
    const dz = rr === ROWS - 1, cx = c + 0.5, cz = rr + 0.5, u0 = c + GAP, u1 = c + 1 - GAP, v0 = rr + GAP, v1 = rr + 1 - GAP;
    // dark opaque core (keeps the white range highlight readable) + the frost cracks lying on it
    add(new THREE.BoxGeometry(S - 2 * IN, hC, S - 2 * IN), dz ? coreD : coreN, W(cx, cTop - hC / 2, cz));
    const k = (S - 2 * IN) * 0.98;
    for (const ln of CRACK) glowPath(g, ln.map(([a, b]) => W(cx + a * k, cTop + 0.002, cz + b * k)), V3(0, 1, 0), { w: 0.008, d: 0.002, mat: dz ? frostD : frostN, fringe: 0.6 });
    if (dz) { const q = new THREE.Mesh(new THREE.PlaneGeometry(S * 0.95, S * 0.95), mat.core(DG, 0.5)); q.rotation.x = -Math.PI / 2; q.position.copy(W(cx, cTop + 0.006, cz)); q.renderOrder = 10; q.userData.glow = true; q.userData.part = 'inner'; g.add(q); }
    // translucent shell
    add(new THREE.BoxGeometry(S, D, S), dz ? shellD : shellN, W(cx, -D / 2, cz));
    // glowing edges: bright top rim, a faint bevel ring, the two front verticals and the front bottom edge
    const e = 0.012, y = 0.002;
    glowPoly(g, [W(u0 + e, y, v0 + e), W(u1 - e, y, v0 + e), W(u1 - e, y, v1 - e), W(u0 + e, y, v1 - e)], V3(0, 1, 0), { w: dz ? 0.022 : 0.017, d: 0.003, mat: dz ? rimD : rimN, fringe: dz ? 1.6 : 1.1 });
    for (const uu of [u0 + 0.004, u1 - 0.004]) glowPath(g, [W(uu, -0.004, v1 + 0.001), W(uu, -D + 0.01, v1 + 0.001)], V3(0, 0, 1), { w: 0.011, d: 0.002, mat: dz ? edgeD : edgeN, fringe: 0.8 });
    glowPath(g, [W(u0, -D + 0.012, v1 + 0.001), W(u1, -D + 0.012, v1 + 0.001)], V3(0, 0, 1), { w: 0.01, d: 0.002, mat: dz ? edgeD : edgeN, fringe: 0.8 });
  }
  g.userData.D = D;
  return g;
}
// under the cubes (board cache, full res): the dark cracked lake seen in the gaps
function iceUnder(x, P, L, th, geo, model) {
  const COLS = L.board.cols, ROWS = L.board.rows, D = model ? model.userData.D : 0.2, r = rng(77);
  const quad = (u0, v0, u1, v1, h) => { x.beginPath(); [P(u0, v0, h), P(u1, v0, h), P(u1, v1, h), P(u0, v1, h)].forEach((q, i) => i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y)); x.closePath(); };
  quad(-0.1, -0.1, COLS + 0.1, ROWS + 0.08, -D); x.fillStyle = '#0a2131'; x.fill();
  // cracks (white-cyan, thin) and a few bright fracture lines; the gaps show bits of them
  x.lineWidth = 0.7;
  for (let i = 0; i < 90; i++) { let u = r() * (COLS + 0.4) - 0.2, v = r() * (ROWS + 0.3) - 0.2; x.beginPath(); let p = P(u, v, -D); x.moveTo(p.x, p.y);
    for (let k = 0; k < 4; k++) { u += (r() - 0.5) * 0.9; v += (r() - 0.5) * 0.9; p = P(u, v, -D); x.lineTo(p.x, p.y); } x.strokeStyle = rgba('#8fe0f4', 0.18 + r() * 0.3); x.stroke(); }
  // contact row: red light leaking into the ice around the red cubes
  const a = P(0, ROWS - 1, -D), b = P(0, ROWS + 0.15, -D); const gr = x.createLinearGradient(0, a.y - 6, 0, b.y + 4); gr.addColorStop(0, rgba(th.danger, 0)); gr.addColorStop(0.6, rgba(th.danger, 0.32)); gr.addColorStop(1, rgba(th.danger, 0.06));
  quad(-0.15, ROWS - 1.05, COLS + 0.15, ROWS + 0.12, -D); x.fillStyle = gr; x.fill();
}

// backdrop painter (half res): night sky + aurora in the strip above the board, ice cliffs on the horizon, cracked frozen
// lake, snowy shore / floes around the board, moonlit snow drift in front of the board (player row)
function blob(x, K, u, v, ru, rv, r, h) { const n = 11, pts = []; for (let i = 0; i < n; i++) { const t = i / n * Math.PI * 2, q = 0.72 + r() * 0.42; pts.push([u + Math.cos(t) * ru * q, v + Math.sin(t) * rv * q, h]); } K.path(pts); x.closePath(); }
function ice3Paint(x, L, sc, r, K, W, H) {
  const qb = L.queue.y + L.queue.h, bt = K.P(2.5, -0.25, 0).y, band = Math.max(8, bt - qb), yH = qb + band * 0.5;
  // sky
  let gr = x.createLinearGradient(0, 0, 0, yH); gr.addColorStop(0, '#040a18'); gr.addColorStop(0.65, '#0a1c34'); gr.addColorStop(1, '#183a56'); x.fillStyle = gr; x.fillRect(0, 0, W, yH + 1);
  for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(220,240,255,${0.25 + r() * 0.5})`; x.fillRect(r() * W, r() * yH, 1, 1); }
  // aurora: soft vertical curtains along two wavy ribbons (green, then violet), additive
  x.save(); x.globalCompositeOperation = 'lighter';
  const rib = (col, base, amp, ph, hgt, a) => { for (let px = -10; px < W + 10; px += 1.5) {
      const t = px / W, yb = base + Math.sin(t * 5.2 + ph) * amp + Math.sin(t * 13 + ph * 2) * amp * 0.25, hh = hgt * (0.55 + 0.45 * Math.sin(t * 9 + ph * 3) ** 2), al = a * (0.45 + 0.55 * Math.sin(t * 3.1 + ph) ** 2);
      const g2 = x.createLinearGradient(0, yb, 0, yb - hh); g2.addColorStop(0, rgba(col, al)); g2.addColorStop(0.25, rgba(col, al * 0.7)); g2.addColorStop(1, rgba(col, 0)); x.fillStyle = g2; x.fillRect(px, yb - hh, 1.6, hh); } };
  const s = Math.min(1, band / 120);
  rib('#4dffa8', yH - band * 0.3, 10 * s, 0.6, 80 * s + 18, 0.32);
  rib('#b07bff', yH - band * 0.5, 8 * s, 2.4, 60 * s + 14, 0.22);
  rib('#4dffa8', yH - band * 0.16, 6 * s, 4.0, 40 * s + 10, 0.16);
  x.restore();
  // ground: frozen lake
  gr = x.createLinearGradient(0, yH, 0, H); gr.addColorStop(0, '#1b4058'); gr.addColorStop(0.25, '#0d2a3c'); gr.addColorStop(1, '#081a26'); x.fillStyle = gr; x.fillRect(0, yH, W, H - yH);
  // distant range + ice cliffs on the horizon (snow-lit tops)
  x.beginPath(); x.moveTo(0, yH); for (let px = 0; px <= W; px += 8) x.lineTo(px, yH - (2 + r() * 6 + (Math.sin(px * 0.03) + 1) * 3) * s); x.lineTo(W, yH); x.closePath(); x.fillStyle = '#2b4c66'; x.fill();
  const cliff = (cx0, w, h, flip) => { const y0 = yH + 2 * s, top = y0 - h; x.beginPath(); x.moveTo(cx0, y0); x.lineTo(cx0 + w * 0.1, top + h * 0.2); x.lineTo(cx0 + w * 0.35, top); x.lineTo(cx0 + w * 0.8, top + h * 0.12); x.lineTo(cx0 + w, y0); x.closePath(); x.fillStyle = '#2f5a78'; x.fill();
    x.beginPath(); x.moveTo(cx0 + w * 0.1, top + h * 0.2); x.lineTo(cx0 + w * 0.35, top); x.lineTo(cx0 + w * 0.8, top + h * 0.12); x.lineTo(cx0 + w * 0.7, top + h * 0.3); x.lineTo(cx0 + w * 0.2, top + h * 0.34); x.closePath(); x.fillStyle = '#a6c8dc'; x.fill();
    x.fillStyle = 'rgba(10,30,48,0.45)'; x.beginPath(); flip ? (x.moveTo(cx0 + w * 0.7, top + h * 0.3), x.lineTo(cx0 + w, y0), x.lineTo(cx0 + w * 0.62, y0)) : (x.moveTo(cx0 + w * 0.2, top + h * 0.34), x.lineTo(cx0, y0), x.lineTo(cx0 + w * 0.36, y0)); x.closePath(); x.fill(); };
  cliff(-W * 0.04, W * 0.3, 30 * s + 6, false); cliff(W * 0.72, W * 0.34, 36 * s + 7, true); cliff(W * 0.3, W * 0.12, 10 * s + 3, false);
  // lake sheen + cracks (perspective)
  x.lineWidth = 0.8;
  for (let i = 0; i < 120; i++) { let u = r() * 40 - 17, v = r() * 30 - 22; const pts = [[u, v]]; for (let k = 0; k < 5; k++) { u += (r() - 0.5) * 3; v += (r() - 0.5) * 2; pts.push([u, v]); }
    if (!K.ok(v + 2) || K.P(u, v).y < yH + 2) continue; K.path(pts); x.strokeStyle = rgba('#bdf2ff', 0.1 + r() * 0.28); x.stroke(); }
  for (let i = 0; i < 6; i++) { const y = yH + 4 + r() * band * 0.6, x0 = r() * W; const g3 = x.createLinearGradient(x0 - 80, 0, x0 + 80, 0); g3.addColorStop(0, 'rgba(120,200,230,0)'); g3.addColorStop(0.5, 'rgba(120,200,230,0.12)'); g3.addColorStop(1, 'rgba(120,200,230,0)'); x.fillStyle = g3; x.fillRect(x0 - 80, y, 160, 2); }
  // snow banks + floes around the board (never on it): moonlit blue-grey, painterly 3-tone
  const COLS = L.board.cols, ROWS = L.board.rows;
  const snow = (u, v, ru, rv) => { if (!K.ok(v + rv) || K.P(u, v - rv).y < yH + 3) return; const c = K.P(u, v); x.save(); x.translate(0, 2.5); blob(x, K, u, v, ru, rv, r); x.fillStyle = '#0a1a28'; x.fill(); x.restore();
    blob(x, K, u, v, ru, rv, r); x.fillStyle = '#5f7d98'; x.fill(); x.save(); x.translate(0, -1.2); blob(x, K, u - ru * 0.08, v - rv * 0.1, ru * 0.8, rv * 0.7, r); x.fillStyle = '#9db8cf'; x.fill(); x.restore(); };
  for (let v = -1.2; v < ROWS + 0.6; v += 0.7) { snow(-0.9 - r() * 1.2, v + r() * 0.4, 0.7 + r() * 0.7, 0.4 + r() * 0.3); snow(COLS + 0.9 + r() * 1.2, v + r() * 0.4, 0.7 + r() * 0.7, 0.4 + r() * 0.3); }
  for (let u = -1; u < COLS + 1; u += 0.9) snow(u + r() * 0.3, ROWS + 0.45 + r() * 0.15, 0.6 + r() * 0.4, 0.22 + r() * 0.08);
  // floating floes on the far lake (between the horizon and the board)
  for (let i = 0; i < 14; i++) snow(-4 + r() * 13, -1.4 - r() * 5, 0.4 + r() * 0.9, 0.15 + r() * 0.25);
  // floes: ice blocks at the far corners
  const floe = (u0, v0, w, d, ht) => { if (!K.ok(v0 + d, ht) || K.P(u0, v0, ht).y < yH + 3) return; K.box(u0, v0, u0 + w, v0 + d, K.h0 ?? 0, ht, '#b4d3e6', '#3f7090', '#2a5470'); const p = K.P(u0 + w / 2, v0 + d * 0.3, ht); K.glow(p.x, p.y, 10, '#cfefff', 0.25); };
  floe(-1.9, -1.5, 1.1, 0.8, 0.5); floe(-1.4, 0.6, 0.7, 0.6, 0.25); floe(COLS + 0.6, -1.7, 1.2, 0.9, 0.6); floe(COLS + 0.55, 1.2, 0.6, 0.5, 0.22);
  // cracked dark lake under the player row (the base stands on it), a few ice glints
  for (let i = 0; i < 30; i++) { let u = r() * 9 - 2, v = ROWS + 1.6 + r() * 3; const pts = [[u, v]]; for (let k = 0; k < 4; k++) { u += (r() - 0.5) * 1.6; v += (r() - 0.5) * 0.8; pts.push([u, v]); } K.path(pts); x.strokeStyle = rgba('#bdf2ff', 0.15 + r() * 0.2); x.stroke(); }
}

// ======================================================================= DESERT (stick-drawn grid in flat sand)
function desert3Paint(x, L, sc, r, K, W, H) {
  const qb = L.queue.y + L.queue.h, bt = K.P(2.5, -0.25, 0).y, band = Math.max(8, bt - qb), yH = qb + band * 0.55, s = Math.min(1, band / 120);
  // dusk sky
  let gr = x.createLinearGradient(0, 0, 0, yH); gr.addColorStop(0, '#140a2c'); gr.addColorStop(0.4, '#3c1d55'); gr.addColorStop(0.75, '#a2406a'); gr.addColorStop(1, '#ff9550'); x.fillStyle = gr; x.fillRect(0, 0, W, yH + 1);
  for (let i = 0; i < 40; i++) { x.fillStyle = `rgba(255,230,255,${0.2 + r() * 0.4})`; x.fillRect(r() * W, r() * yH * 0.5, 1, 1); }
  for (let i = 0; i < 5; i++) { const y = yH * (0.35 + r() * 0.5), x0 = r() * W, w = 60 + r() * 120; const g2 = x.createLinearGradient(x0, 0, x0 + w, 0); g2.addColorStop(0, 'rgba(255,150,170,0)'); g2.addColorStop(0.5, 'rgba(255,150,170,0.22)'); g2.addColorStop(1, 'rgba(255,150,170,0)'); x.fillStyle = g2; x.fillRect(x0, y, w, 1.5 + r() * 1.5); }
  const sx = W * 0.8; K.glow(sx, yH - 2, 90 * s + 20, '#ffb060', 0.45); K.glow(sx, yH - 2, 14 * s + 4, '#fff0c0', 0.9);
  // ground: sand (dusk-lit, mid tone so the grooves' dark core + warm glow + light lip all read)
  gr = x.createLinearGradient(0, yH, 0, H); gr.addColorStop(0, '#b88062'); gr.addColorStop(0.18, '#92684f'); gr.addColorStop(0.5, '#806049'); gr.addColorStop(1, '#54403a'); x.fillStyle = gr; x.fillRect(0, yH, W, H - yH);
  // horizon ruins: broken columns + an obelisk, back-lit (dark violet with an orange rim on the sun side)
  const sil = '#2c1734', rim = 'rgba(255,170,90,0.85)';
  x.beginPath(); x.moveTo(0, yH + 1); for (let px = 0; px <= W; px += 6) x.lineTo(px, yH - (1.5 + Math.sin(px * 0.022 + 1) * 2 + 2) * s - 1); x.lineTo(W, yH + 1); x.closePath(); x.fillStyle = '#5c2c48'; x.fill();
  const col = (cx0, w, h, broken) => { const y0 = yH + 1, top = y0 - h; x.beginPath(); x.moveTo(cx0, y0); x.lineTo(cx0, top + (broken ? h * 0.08 : 0)); x.lineTo(cx0 + w * 0.4, top + (broken ? h * 0.15 : 0)); x.lineTo(cx0 + w * 0.7, top); x.lineTo(cx0 + w, top + (broken ? h * 0.1 : 0)); x.lineTo(cx0 + w, y0); x.closePath(); x.fillStyle = sil; x.fill();
    x.fillRect(cx0 - w * 0.2, top + (broken ? h * 0.1 : 0) - 1.5, w * 1.4, 2); x.fillStyle = rim; x.fillRect(cx0 + w - 1, top + h * 0.15, 1, h * 0.85); };
  const hmax = Math.max(4, yH - qb - 6), ch = Math.min(40 * s + 6, hmax * 0.72); col(W * 0.08, 6 * s + 3, ch * 0.75, true); col(W * 0.15, 6 * s + 3, ch, false); col(W * 0.21, 5 * s + 3, ch * 0.45, true); col(W * 0.86, 6 * s + 3, ch * 0.6, true); col(W * 0.93, 6 * s + 3, ch * 0.85, false);
  // lintel across the first two columns
  x.fillStyle = sil; x.fillRect(W * 0.08 - 2, yH + 1 - ch * 0.75 - 4, W * 0.07 + 10 * s + 4, 3.5);
  // obelisk
  { const ox = W * 0.66, oh = Math.min(62 * s + 8, hmax), ow = 8 * s + 3, y0 = yH + 1; x.beginPath(); x.moveTo(ox - ow / 2, y0); x.lineTo(ox - ow * 0.36, y0 - oh); x.lineTo(ox, y0 - oh - ow * 0.7); x.lineTo(ox + ow * 0.36, y0 - oh); x.lineTo(ox + ow / 2, y0); x.closePath(); x.fillStyle = sil; x.fill();
    x.strokeStyle = rim; x.lineWidth = 1; x.beginPath(); x.moveTo(ox + ow * 0.36, y0 - oh); x.lineTo(ox + ow / 2, y0); x.stroke(); K.glow(ox, y0 - oh - ow * 0.4, 6 * s + 3, '#ffd28a', 0.6); }
  // dunes between the horizon and the board: lit faces (sun side) / shadow faces
  for (let i = 0; i < 4; i++) { const y0 = yH + band * (0.1 + i * 0.12) + 2, amp = (6 + i * 3) * s + 1, ph = r() * 6;
    x.beginPath(); x.moveTo(-10, y0 + amp * 2); for (let px = -10; px <= W + 10; px += 6) x.lineTo(px, y0 - Math.sin(px * 0.012 + ph) * amp - Math.sin(px * 0.031 + ph) * amp * 0.3); x.lineTo(W + 10, y0 + amp * 3); x.closePath();
    const g3 = x.createLinearGradient(0, y0 - amp, 0, y0 + amp * 2); g3.addColorStop(0, ['#e8a066', '#d8925e', '#c4824f', '#b27448'][i]); g3.addColorStop(1, ['#7a4250', '#7a4a48', '#7c5040', '#7e5440'][i]); x.fillStyle = g3; x.fill(); }
  // ripple marks and grain everywhere EXCEPT on (and just around) the board, so nothing on the board can read as a groove
  const COLS = L.board.cols, ROWS = L.board.rows, onBoard = (u, v) => u > -0.45 && u < COLS + 0.45 && v > -0.45 && v < ROWS + 0.35;
  x.lineWidth = 1;
  for (let i = 0; i < 260; i++) { const u = r() * 30 - 12.5, v = r() * 26 - 12; if (!K.ok(v + 1) || onBoard(u, v) || onBoard(u + 1.2, v)) continue;
    const pts = []; for (let k = 0; k <= 6; k++) pts.push([u + k * 0.2, v + Math.sin(k * 0.9 + i) * 0.06]); K.path(pts); x.strokeStyle = 'rgba(255,215,160,0.22)'; x.stroke(); x.save(); x.translate(0, 1.2); K.path(pts); x.strokeStyle = 'rgba(70,35,30,0.2)'; x.stroke(); x.restore(); }
  // the board area: smoothed sand (as if swept before drawing)
  x.save(); x.beginPath(); [K.P(-0.4, -0.35), K.P(COLS + 0.4, -0.35), K.P(COLS + 0.4, ROWS + 0.3), K.P(-0.4, ROWS + 0.3)].forEach((q, i) => i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y)); x.closePath();
  x.shadowColor = 'rgba(150,108,80,0.9)'; x.shadowBlur = 14; x.fillStyle = 'rgba(150,108,80,0.5)'; x.fill(); x.restore();
  for (let i = 0; i < 9000; i++) { const px = r() * W, py = yH + r() * (H - yH); x.fillStyle = r() < 0.5 ? 'rgba(255,225,180,0.10)' : 'rgba(60,30,25,0.10)'; x.fillRect(px, py, 1, 1); }
  // a distant soft dust haze along the horizon (static)
  gr = x.createLinearGradient(0, yH - 6, 0, yH + band * 0.4); gr.addColorStop(0, 'rgba(255,170,120,0.0)'); gr.addColorStop(0.3, 'rgba(255,170,120,0.18)'); gr.addColorStop(1, 'rgba(255,170,120,0)'); x.fillStyle = gr; x.fillRect(0, yH - 6, W, band * 0.4 + 6);
}
// the grid scratched into the sand: per line a hand-drawn polyline (wobble, overshoot, varying width), shaded as a groove
// with a raised lip, lit by the low dusk sun from the far side (screen up-right) + a faint warm neon glow inside.
function desertGrooves(x, P, L, th, geo, model, px, mid) {
  const COLS = L.board.cols, ROWS = L.board.rows, r = rng(31), DG = th.danger;
  const sun = [0.45, -1]; { const n = Math.hypot(...sun); sun[0] /= n; sun[1] /= n; }
  const cellPx = (v) => L.board.cell * G.Layout.rowScale(L, Math.max(0, Math.min(ROWS, v)));
  // danger row: sand slightly reddened
  { x.beginPath(); [P(0.02, ROWS - 1 + 0.02, 0), P(COLS - 0.02, ROWS - 1 + 0.02, 0), P(COLS - 0.02, ROWS - 0.02, 0), P(0.02, ROWS - 0.02, 0)].forEach((q, i) => i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y)); x.closePath(); x.fillStyle = rgba(DG, 0.13); x.fill(); }
  const lines = [];
  const noise = (seed) => { const a = r() * 6, b = r() * 6, c = 1 + r(); return (t) => Math.sin(t * 2.3 * c + a) * 0.6 + Math.sin(t * 5.7 + b) * 0.4; };
  for (let c = 0; c <= COLS; c++) { const n = noise(), o0 = 0.06 + r() * 0.14, o1 = 0.05 + r() * 0.12, wn = noise();
    const segs = []; for (let v = -o0; v <= ROWS + o1 + 1e-6; v += 0.125) segs.push({ u: c + n(v) * 0.022, v, w: 0.85 + 0.3 * wn(v * 1.3) });
    lines.push({ pts: segs, red: (p) => p.v > ROWS - 1 - 0.02 }); }
  for (let rr = 0; rr <= ROWS; rr++) { const n = noise(), o0 = 0.06 + r() * 0.14, o1 = 0.06 + r() * 0.14, wn = noise();
    const segs = []; for (let u = -o0; u <= COLS + o1 + 1e-6; u += 0.125) segs.push({ u, v: rr + n(u) * 0.022, w: 0.85 + 0.3 * wn(u * 1.3) });
    lines.push({ pts: segs, red: () => rr >= ROWS - 1 }); }
  // tapering ends (the stick lifts off)
  for (const l of lines) { const n = l.pts.length; l.pts.forEach((p, i) => { const e = Math.min(i, n - 1 - i); if (e < 2) p.w *= 0.45 + e * 0.25; }); }
  // each line as filled ribbons (variable width along the stroke, wobble from the path, tapered ends)
  for (const l of lines) { l.Q = l.pts.map((p) => P(p.u, p.v, 0)); l.W = l.pts.map((p) => 0.046 * cellPx(p.v) * p.w);
    l.N = l.Q.map((q, i) => { const A = l.Q[Math.max(0, i - 1)], B = l.Q[Math.min(l.Q.length - 1, i + 1)]; let nx = -(B.y - A.y), ny = B.x - A.x; const nl = Math.hypot(nx, ny) || 1; nx /= nl; ny /= nl; if (nx * sun[0] + ny * sun[1] < 0) { nx = -nx; ny = -ny; } return [nx, ny]; }); // n -> sun side
    l.runs = []; let st = 0; for (let i = 1; i < l.pts.length; i++) { const rd = l.red(l.pts[i - 1]) && l.red(l.pts[i]), nxt = i + 1 < l.pts.length ? l.red(l.pts[i]) && l.red(l.pts[i + 1]) : null; if (nxt !== rd) { l.runs.push({ s: st, e: i, red: rd }); st = i; } } }
  const ribbon = (l, run, off, ws, style) => { x.beginPath(); for (let i = run.s; i <= run.e; i++) { const q = l.Q[i], n = l.N[i], w = l.W[i], o = off * w + w * ws / 2; i === run.s ? x.moveTo(q.x + n[0] * o, q.y + n[1] * o) : x.lineTo(q.x + n[0] * o, q.y + n[1] * o); }
    for (let i = run.e; i >= run.s; i--) { const q = l.Q[i], n = l.N[i], w = l.W[i], o = off * w - w * ws / 2; x.lineTo(q.x + n[0] * o, q.y + n[1] * o); } x.closePath(); x.fillStyle = style; x.fill(); };
  const pass = (fn) => { for (const l of lines) for (const run of l.runs) fn(l, run, run.red); };
  // 1. lip of displaced sand: bright crest on the sun side, soft shade on the far lip's outer slope
  x.filter = `blur(${(1.1 * px).toFixed(1)}px)`; // soft sand mounds (bake-time only; Safari < 18 has no ctx.filter -> they stay crisp)
  pass((l, run) => { ribbon(l, run, 1.2, 0.9, 'rgba(240,200,150,0.16)'); ribbon(l, run, -1.2, 0.9, 'rgba(240,200,150,0.1)'); });
  pass((l, run) => ribbon(l, run, 0.82, 0.55, 'rgba(255,232,185,0.5)'));
  pass((l, run) => ribbon(l, run, -1.35, 0.6, 'rgba(60,28,26,0.22)'));
  x.filter = 'none';
  // 2. groove: dark core (the sun-side half is in the lip's shadow), the far wall catches the low sun
  pass((l, run, red) => ribbon(l, run, 0, 1.0, red ? 'rgba(72,8,22,0.88)' : 'rgba(55,24,24,0.82)'));
  pass((l, run) => ribbon(l, run, 0.24, 0.5, 'rgba(30,12,12,0.35)'));
  pass((l, run, red) => ribbon(l, run, -0.3, 0.3, red ? 'rgba(255,120,130,0.5)' : 'rgba(255,178,118,0.5)'));
  // 3. scuffs at the crossings: a few grains thrown up (same kind at every crossing)
  for (let c = 0; c <= COLS; c++) for (let rr = 0; rr <= ROWS; rr++) { const q = P(c, rr, 0), k = cellPx(rr) / 60;
    for (let i = 0; i < 6; i++) { const a = r() * 7, d = (2.5 + r() * 3.5) * k; x.fillStyle = r() < 0.6 ? 'rgba(255,226,170,0.5)' : 'rgba(70,35,30,0.4)'; x.beginPath(); x.arc(q.x + Math.cos(a) * d, q.y + Math.sin(a) * d * 0.6, 0.6 * k + 0.2, 0, 7); x.fill(); } }
  // 4. the neon touch: a faint warm glow inside the groove (red on the contact row), additive
  x.save(); x.globalCompositeOperation = 'lighter';
  if (mid) mid(x, P, L, px); // v4: soft undulation shading over sand + groove shading, under the (constant) groove glow
  pass((l, run, red) => { x.shadowColor = red ? DG : '#ff9a40'; x.shadowBlur = (red ? 8 : 4) * px; ribbon(l, run, -0.03, red ? 0.42 : 0.3, red ? rgba(DG, 0.95) : 'rgba(255,165,70,0.4)'); });
  x.restore();
}

// ======================================================================= DESERT v4: elevation (visual only)
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
// height around the board (cells). Inside the basin (board + margin) it is exactly 0: the play surface is flat.
// dune ridges: crest line + asymmetric profile (steep lee side on +dir, gentle windward side), height varying along the
// crest so ridges fade in and out (no straight embankment). Far ridges: lee faces the camera (in shade, sun is behind them).
const FAR = [{ v0: -1.05, a: 0.45, f: 0.62, p: 0.7, H: 0.55, q: 2.0 }, { v0: -2.7, a: 0.6, f: 0.45, p: 2.6, H: 0.75, q: 0.4 }, { v0: -4.6, a: 0.8, f: 0.33, p: 4.1, H: 0.9, q: 3.3 }];
const SIDE = [{ sd: 0, u0: -0.95, a: 0.25, f: 0.55, p: 0.3, H: 0.6, q: 1.1 }, { sd: 1, u0: 0.95, a: 0.25, f: 0.5, p: 2.2, H: 0.65, q: 2.8 }];
const prof = (d, wl, ww) => d >= 0 ? Math.max(0, 1 - d / wl) ** 1.6 : Math.max(0, 1 + d / ww) ** 1.2; // d > 0: lee side
const farCrest = (R, u) => R.v0 - R.a * Math.sin(u * R.f + R.p) - 0.15 * Math.sin(u * 1.7 + R.q);
const farH = (R, u) => R.H * (0.35 + 0.65 * (0.5 + 0.5 * Math.sin(u * 0.42 + R.q)) ** 1.4);
const sideCrest = (R, v, COLS) => (R.sd ? COLS : 0) + R.u0 * (R.sd ? 1 : -1) + R.a * Math.sin(v * R.f + R.p) * (R.sd ? 1 : -1);
const sideH = (R, v) => R.H * (0.55 + 0.45 * Math.sin(v * 0.5 + R.q));
export function duneH(u, v, COLS, ROWS) {
  // basin: the board + margin (wavy edge) is exactly flat
  const ex = 0.12 * Math.sin(v * 1.3 + 0.4), ez = 0.12 * Math.sin(u * 1.1 + 1.2);
  const bx0 = -0.4 + ex, bx1 = COLS + 0.4 - ex, bz0 = -0.4 + ez, bz1 = ROWS + 0.3;
  const dx = Math.max(bx0 - u, u - bx1, 0), dz = Math.max(bz0 - v, 0), mask = smooth(0, 0.45, Math.hypot(dx, dz));
  let h = 0;
  if (mask > 0 && v < ROWS + 0.3) {
    for (const R of FAR) h = Math.max(h, farH(R, u) * prof(v - farCrest(R, u), 0.55, 1.6));
    for (const R of SIDE) { const c = sideCrest(R, v, COLS), d = (u - c) * (R.sd ? -1 : 1); h = Math.max(h, sideH(R, v) * prof(d, 0.5, 1.4) * smooth(-0.8, 0.2, ROWS + 0.4 - v) * smooth(-1.6, -0.5, v)); }
    h *= mask;
  }
  const dn = v > bz1 ? v - bz1 : 0;
  if (dn > 0) h += -0.13 * smooth(0, 0.2, dn) + 0.07 * Math.sin(u * 0.8 + dn * 1.3) * smooth(0.3, 1.4, dn);
  return h;
}
// crest points (screen) for the spindrift ambient
export function crestPts(L) {
  const COLS = L.board.cols, ROWS = L.board.rows, out = [], top = L.queue.y + L.queue.h + 4;
  const push = (u, v) => { const h = duneH(u, v, COLS, ROWS); if (h < 0.18) return; const p = G.Layout.pt(L, u, v, h); if (p.y > top && p.x > -10 && p.x < L.W + 10) out.push(p); };
  for (const R of FAR.slice(0, 2)) for (let u = -2; u <= COLS + 2; u += 1.1) push(u, farCrest(R, u));
  for (const R of SIDE) for (let v = -1; v <= ROWS; v += 1.1) push(sideCrest(R, v, COLS), v);
  return out;
}
const SUN4 = (() => { const l = Math.hypot(0.4, 0.5, 1); return [0.4 / l, 0.5 / l, -1 / l]; })();
const lerpC = (a, b, t) => { const A = [1, 3, 5].map((i) => parseInt(a.substr(i, 2), 16)), B = [1, 3, 5].map((i) => parseInt(b.substr(i, 2), 16)); return A.map((x, i) => Math.round(x + (B[i] - x) * t)); };
function desert4Paint(x, L, sc, r, K, W, H) {
  desert3Paint(x, L, sc, r, K, W, H); // sky, ruins, base sand
  const COLS = L.board.cols, ROWS = L.board.rows, qb = L.queue.y + L.queue.h, bt = K.P(2.5, -0.25, 0).y, band = Math.max(8, bt - qb), yH = qb + band * 0.55, s = Math.min(1, band / 120);
  let lo = -40, hi = -0.45; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (!K.ok(m, 0) || K.P(2.5, m, 0).y < yH) lo = m; else hi = m; } const vH = hi - 0.4;
  // the height field goes to an offscreen layer first, then is laid down slightly blurred (no stair-steps between facets)
  const X0 = x, off = document.createElement('canvas'); off.width = Math.ceil(x.canvas.width / 2); off.height = Math.ceil(x.canvas.height / 2); x = off.getContext('2d'); { const T = X0.getTransform(); x.setTransform(T.a / 2, 0, 0, T.d / 2, T.e / 2, T.f / 2); } // half of the (already half-res) backdrop: soft dunes don't need more
  x.save(); x.beginPath(); x.rect(0, yH - 14 * s - 2, W, H); x.clip();
  // one strip per v step (far -> near), coloured with a horizontal gradient sampled every du: smooth shading, no facets
  const du = 0.14, dv = 0.07, nL0 = SUN4[1], hex = (c) => '#' + c.map((q) => q.toString(16).padStart(2, '0')).join('');
  for (let v = vH; v < ROWS + 4; v += (v > -0.4 ? 0.12 : dv)) {
    if (!K.ok(v, 1) || K.P(2.5, v + dv, 1.2).y < yH - 14 * s - 2 && K.P(2.5, v, 0).y < yH - 14 * s - 2 && v < -6) continue;
    const top = [], bot = [], cols = [];
    for (let u = -8; u <= COLS + 8 + 1e-6; u += du) {
      const h00 = duneH(u, v, COLS, ROWS), h10 = duneH(u + du, v, COLS, ROWS), h01 = duneH(u, v + dv, COLS, ROWS);
      top.push(K.P(u, v, h00)); bot.push(K.P(u, v + dv, h01));
      const dy1 = h10 - h00, dy2 = h01 - h00; let n = [-dy1 * dv, du * dv, -du * dy2]; const nl = Math.hypot(...n); n = n.map((q) => q / nl);
      const nL = n[0] * SUN4[0] + n[1] * SUN4[1] + n[2] * SUN4[2];
      let col = lerpC('#4a2c4a', '#eeae74', Math.max(0, Math.min(1, 0.45 + 2.4 * (nL - nL0))));
      const f = Math.max(0, Math.min(1, (-0.45 - v) / (-0.45 - vH))); if (f > 0) col = lerpC(hex(col), '#c98272', f * f * 0.55);
      cols.push(col);
    }
    const x0 = top[0].x, x1 = top[top.length - 1].x; if (x1 - x0 < 1) continue;
    const g = x.createLinearGradient(x0, 0, x1, 0); let last = ''; top.forEach((p, i) => { const k = cols[i].join(','), nx = cols[i + 1] ? cols[i + 1].join(',') : ''; if (k === last && k === nx) return; last = k; g.addColorStop(Math.max(0, Math.min(1, (p.x - x0) / (x1 - x0))), 'rgb(' + k + ')'); }); // flat runs -> one stop
    x.beginPath(); top.forEach((p, i) => i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)); for (let i = bot.length - 1; i >= 0; i--) x.lineTo(bot[i].x, bot[i].y + 0.4); x.closePath(); x.fillStyle = g; x.fill();
  }
  x.restore(); x = X0; x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.filter = 'blur(1px)'; x.drawImage(off, 0, 0, X0.canvas.width, X0.canvas.height); x.restore(); off.width = 0;
  x.save(); x.beginPath(); x.rect(0, yH - 14 * s - 2, W, H); x.clip();
  // ridge lines catching the sun (only where the ridge actually stands up)
  x.lineWidth = 1.1;
  const crestLine = (pt) => { let on = false; x.beginPath(); for (const [u, v] of pt) { const h = duneH(u, v, COLS, ROWS); if (h < 0.12 || !K.ok(v, h)) { on = false; continue; } const p = K.P(u, v, h); on ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y); on = true; } x.stroke(); };
  x.strokeStyle = 'rgba(255,214,160,0.6)';
  for (const R of FAR) { const pt = []; for (let u = -8; u <= COLS + 8; u += 0.15) pt.push([u, farCrest(R, u)]); crestLine(pt); }
  for (const R of SIDE) { const pt = []; for (let v = -0.5; v <= ROWS + 0.3; v += 0.15) pt.push([sideCrest(R, v, COLS), v]); crestLine(pt); }
  // low sandstone outcrops on the side dunes (outside the board)
  const rock = (u0, v0, w, d, ht) => { const hb = duneH(u0 + w / 2, v0 + d / 2, COLS, ROWS) - 0.05; if (!K.ok(v0 + d, hb + ht)) return; K.box(u0, v0, u0 + w, v0 + d, hb, hb + ht * 0.55, '#c08060', '#7a4638', '#5c3432'); K.box(u0 + w * 0.15, v0 + d * 0.1, u0 + w * 0.8, v0 + d * 0.75, hb + ht * 0.55, hb + ht, '#d09070', '#8a5040', '#683a36'); };
  rock(-1.55, -0.2, 0.55, 0.45, 0.34); rock(COLS + 0.95, 1.6, 0.5, 0.4, 0.28); rock(-1.2, -2.4, 0.7, 0.5, 0.3);
  x.restore();
  // grain over all sand
  for (let i = 0; i < 9000; i++) { const px = r() * W, py = yH + r() * (H - yH); x.fillStyle = r() < 0.5 ? 'rgba(255,225,180,0.09)' : 'rgba(60,30,25,0.09)'; x.fillRect(px, py, 1, 1); }
}
// inside the board: very soft, large-scale rolling-sand shading (light / shade only; geometry stays flat)
function undulate(x, P, L, px) {
  const COLS = L.board.cols, ROWS = L.board.rows, st = 0.25, hb = (u, v) => 0.06 * (Math.sin(u * 0.9 + v * 0.35 + 0.5) + 0.7 * Math.sin(v * 0.6 - u * 0.3 + 2.1));
  x.save(); x.filter = `blur(${(3 * px).toFixed(1)}px)`;
  for (let v = -0.1; v < ROWS + 0.1; v += st) for (let u = -0.1; u < COLS + 0.1; u += st) {
    const gu = (hb(u + 0.01, v) - hb(u - 0.01, v)) / 0.02, gv = (hb(u, v + 0.01) - hb(u, v - 0.01)) / 0.02, l = Math.hypot(gu, 1, gv), n = [-gu / l, 1 / l, -gv / l];
    const d = n[0] * SUN4[0] + n[1] * SUN4[1] + n[2] * SUN4[2] - SUN4[1], a = Math.min(0.075, Math.abs(d) * 1.1); if (a < 0.004) continue;
    x.beginPath(); [P(u, v, 0), P(u + st, v, 0), P(u + st, v + st, 0), P(u, v + st, 0)].forEach((q, i) => i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y)); x.closePath();
    x.fillStyle = d > 0 ? `rgba(255,222,175,${a.toFixed(3)})` : `rgba(60,24,36,${a.toFixed(3)})`; x.fill(); }
  x.restore();
}

// ======================================================================= ICE v4: GPT backdrop image + the lab's ice cell (round1 with fix)
function ice4Model(id, sc, L, th, geo) {
  const COLS = L.board.cols, ROWS = L.board.rows, g = new THREE.Group();
  for (let rr = 0; rr < ROWS; rr++) for (let c = 0; c < COLS; c++) { const cell = buildIceCell({ danger: rr === ROWS - 1 }); cell.position.set(c + 0.5 - COLS / 2, 0, rr + 0.5 - ROWS / 2); g.add(cell); }
  g.userData.D = 0.34; return g;
}
// under the cubes: nothing but the red light leaking from the contact row (the image shows through the gaps)
function ice4Under(x, P, L, th) {
  const COLS = L.board.cols, ROWS = L.board.rows, D = 0.34;
  const a = P(0, ROWS - 1, -D), b = P(0, ROWS + 0.15, -D); const gr = x.createLinearGradient(0, a.y - 6, 0, b.y + 4); gr.addColorStop(0, rgba(th.danger, 0)); gr.addColorStop(0.6, rgba(th.danger, 0.3)); gr.addColorStop(1, rgba(th.danger, 0.05));
  x.beginPath(); [P(-0.1, ROWS - 1.05, -D), P(COLS + 0.1, ROWS - 1.05, -D), P(COLS + 0.1, ROWS + 0.1, -D), P(-0.1, ROWS + 0.1, -D)].forEach((q, i) => i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y)); x.closePath(); x.fillStyle = gr; x.fill();
}
// backdrop = the image, fitted to the WIDTH (keeps the snow tufts on both edges), shifted so its shoreline lands in the strip
// between the queue bar and the board; above it a sky gradient, below it the image mirrored (dark ice). Board region darkened.
export const ICE4 = { shoreY: 182, darken: 0.2, desat: 0.35, place: 0.62 };
function ice4Paint(x, L, sc, r, K, W, H) {
  const img = window.__iceImg; if (!img) return ice3Paint(x, L, sc, r, K, W, H);
  const COLS = L.board.cols, ROWS = L.board.rows, s = W / img.width, ih = img.height * s;
  const qb = L.queue.y + L.queue.h, bt = K.P(2.5, -0.25, 0).y, target = qb + ICE4.place * Math.max(8, bt - qb), oy = Math.round(target - ICE4.shoreY * s);
  // sky above the image: average colour of its top rows -> darker towards the screen top
  // sky above the image: the image's top row stretched upward (seamless), darkened towards the screen top, a few stars
  if (oy > 0) { x.drawImage(img, 0, 0, img.width, 1, 0, 0, W, oy + 1); const gr = x.createLinearGradient(0, 0, 0, oy + 1); gr.addColorStop(0, 'rgba(2,4,10,0.55)'); gr.addColorStop(1, 'rgba(2,4,10,0)'); x.fillStyle = gr; x.fillRect(0, 0, W, oy + 1);
    for (let i = 0; i < 30; i++) { x.fillStyle = 'rgba(220,240,255,' + (0.2 + r() * 0.4) + ')'; x.fillRect(r() * W, r() * oy, 1, 1); } }
  x.drawImage(img, 0, oy, W, ih); window.__ice4Geo = { oy, s, ih, shoreY: ICE4.shoreY };
  const yb = oy + ih; if (yb < H) { x.save(); x.beginPath(); x.rect(0, yb - 0.5, W, H - yb + 1); x.clip(); x.translate(0, 2 * yb); x.scale(1, -1); x.drawImage(img, 0, oy, W, ih); x.restore(); }
  // board region: darker + less saturated (aurora reflections must not compete with range highlight / danger row)
  const quad = () => { x.beginPath(); [K.P(-0.3, -0.3, 0), K.P(COLS + 0.3, -0.3, 0), K.P(COLS + 0.3, ROWS + 0.25, 0), K.P(-0.3, ROWS + 0.25, 0)].forEach((q, i) => i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y)); x.closePath(); };
  x.save(); quad(); x.globalCompositeOperation = 'saturation'; x.fillStyle = 'rgba(128,128,128,' + ICE4.desat + ')'; x.shadowColor = 'rgba(128,128,128,' + ICE4.desat + ')'; x.shadowBlur = 40; x.fill(); x.restore();
  x.save(); quad(); x.fillStyle = 'rgba(2,8,16,' + ICE4.darken + ')'; x.shadowColor = 'rgba(2,8,16,' + ICE4.darken + ')'; x.shadowBlur = 40; x.fill(); x.restore();
}

export const SCENES3 = {
  ice5:    { name: '冰原 v5', kind: 'normal', style: 'metal', line: '#bff6ff', orb: '#ffffff', rim: '#4a6a88', tile: '#a8c8ff', h0: 0, paint: 'ice5' },
  ice4:    { name: '冰原 v4', kind: 'normal', style: 'metal', line: '#bff6ff', orb: '#ffffff', rim: '#4a6a88', tile: '#a8c8ff', h0: 0, paint: 'ice4', amb: 'snow' },
  ice3:    { name: '冰原 v3', kind: 'normal', style: 'metal', line: '#bff6ff', orb: '#ffffff', rim: '#4a6a88', tile: '#a8c8ff', h0: 0, paint: 'ice3', amb: 'snow' },
  desert4: { name: '沙海 v4', kind: 'normal', style: 'stone', line: '#ffb060', orb: '#ffd28a', rim: '#b89878', tile: '#8a90b0', h0: 0, flat: true, paint: 'desert4', amb: 'wind4', ambUnder: true },
  desert3: { name: '沙海 v3', kind: 'normal', style: 'stone', line: '#ffb060', orb: '#ffd28a', rim: '#b89878', tile: '#8a90b0', h0: 0, flat: true, paint: 'desert3', amb: 'wind3', ambUnder: true },
};
export const HOOKS3 = {
  ice3: { model: iceModel, under: iceUnder },
  ice4: { model: ice4Model, under: ice4Under },
  ice5: { model: ice4Model, under: ice4Under },
  desert3: { model: null, over: desertGrooves, noDash: true },
  desert4: { model: null, over: (x, P, L, th, geo, model, px) => desertGrooves(x, P, L, th, geo, model, px, undulate), noDash: true },
};
export const PAINT3 = { ice4: ice4Paint, ice3: ice3Paint, desert3: desert3Paint, desert4: desert4Paint };
