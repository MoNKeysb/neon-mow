// 霓虹巨眼 neon_eye (boss, stone). enemies.js: tier boss, size 2.0, shape circle, color #ff2bd6. 3d.md: flattened almond eye (1.6 x 1 x 0.7),
// 12 short cone spikes, rune ring (ring + 12 dots). Reference sheet (eye with spikes and rune ring). The slit pupil is drawn in 2D at anchors.pupil.
// 54 deg: the eye and its ring are tilted up to face the game camera (a circle on screen, like the reference); everything is built in eye space
// and moved with M, so the glow lines are recorded in model space (the measuring page reads them).
// Lines (boss 40-70 segments): the rim of the almond (outline, upper + lower), the eye opening (upper + lower lid), 12 rune glyphs of 3 strokes
// on a gold ring band, 12 glowing diamonds between them. Gold: the ring band and the iris bezel. Body: frozen stone tones.
// v3 (12-11): the glyphs alternate out / in, so the ring pattern repeats every 60 deg (not 30): the 8 frames turn 60 deg, 7.5 deg a frame.
// The turning part (12 glyphs + 12 diamonds) is its own group `spin`, merged on its own, never merged with the rest; build once, then
// model.userData.setRune(deg) only changes spin's matrix (a turn about the eye's axis; deg wraps at the 60 deg period, raw = true turns as given). The gold band is round and stays still.
import { THREE, mat, COLOR, glowPath, glowCore, mergeByMaterial, screenFor, screenWidths } from '../style-frozen.js';
import { pxOf } from '../style-ext.js';

export const meta = { id: 'neon_eye', name: '霓虹巨眼', tier: 'boss', dataSize: 2.0, size: 2.0, fit: 0.9, cls: 'stone', defColor: '#ff2bd6', color: '#ff2bd6', shape: 'circle', preview: [110, 192], version: 3, ringBoss: true, frames: { n: 8, stepDeg: 7.5, periodDeg: 60, what: '12 个符文和 12 颗菱形绕眼转 60°' } };
meta.px = pxOf(meta);

export function build(o = {}) {
  const C = meta.color, g = new THREE.Group(); screenFor(meta);
  const side = mat.body('side'), top = mat.body('top'), deep = mat.body('deep'), gold = mat.gold(COLOR.SHAFT, 0.7, 0, 0.6, 0.5);
  const line = mat.line(C, o.lineK ?? 3.9, o.white ?? 0.5, 1.0), irisM = mat.line(C, 1.0, 0.15, 1.0), PT = o.pt ?? 1.2, D = 0.012, LO = { pt: PT, d: D, mat: line, fringe: 1.15 };
  const cy = 1.25, tilt = o.tilt ?? 0.85, M = new THREE.Matrix4().makeTranslation(0, cy, 0).multiply(new THREE.Matrix4().makeRotationX(-tilt));
  const W = v => new THREE.Vector3(...(v.isVector3 ? v.toArray() : v)).applyMatrix4(M), Nw = v => new THREE.Vector3(...(v.isVector3 ? v.toArray() : v)).transformDirection(M);
  const put = (geo, m, local) => { if (local) geo.applyMatrix4(local); geo.applyMatrix4(M); const b = new THREE.Mesh(geo, m); g.add(b); return b; };
  const L = (pts, n, name, opt = {}, parent = g) => glowPath(parent, pts.map(W), typeof n === 'function' ? (i) => Nw(n(i)) : Nw(n), Object.assign({ name }, LO, opt));

  // ---- the almond: a low-poly sphere squeezed to a lens (pointed corners), flat facets read as stone plates
  const RX = 1.3, RY = 0.8, RZ = 0.5, lens = u => Math.pow(Math.max(0, 1 - u * u), 0.35);
  const almond = (rx, ry, rz, ws, hs) => { const s = new THREE.SphereGeometry(1, ws, hs).toNonIndexed(), p = s.attributes.position;
    for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setXYZ(i, x * rx, p.getY(i) * ry * lens(x), p.getZ(i) * rz); } s.computeVertexNormals(); return s; };
  put(almond(RX, RY, RZ, 18, 10), deep);
  // the eye opening: a dark inner almond bulging out of the front; iris = glowing disc in a gold bezel, white-hot core
  const OX = 0.74, OY = 0.62;
  put(almond(OX, RY * OY, RZ * 1.14, 18, 10), deep);
  const iz = RZ * 1.14 + 0.012;
  put(new THREE.CircleGeometry(0.38, 24), irisM, new THREE.Matrix4().makeTranslation(0, 0, iz)).userData = { glow: true, part: 'lamp' };
  put(new THREE.TorusGeometry(0.4, 0.045, 4, 24), gold, new THREE.Matrix4().makeTranslation(0, 0, iz - 0.005));
  glowCore(g, W([0, 0, iz + 0.03]).toArray(), o.core || [[0.4, C, 0.1], [0.2, '#ff8ae8', 0.12], [0.08, '#ffffff', 0.18]], 'core', 0.05); // white-hot core 0.16 wide = 11% of the eye white (1.48)

  // ---- outline: glow along the almond's rim (just inside the silhouette), upper and lower halves; lids around the opening
  const rim = (rx, ry, k, z, t0, t1, n = 14) => Array.from({ length: n + 1 }, (_, i) => { const t = t0 + (t1 - t0) * i / n, x = Math.cos(t) * rx * k; return [x, Math.sin(t) * ry * k * lens(x / rx), z]; });
  const rimN = (pts) => i => { const [x, y] = pts[i]; return new THREE.Vector3(x / RX, y / RY, 0.9).normalize(); };
  for (const [t0, t1, nm] of [[0.12, Math.PI - 0.12, 'rim upper'], [Math.PI + 0.12, 2 * Math.PI - 0.12, 'rim lower']]) { const p = rim(RX, RY, 0.93, 0.17, t0, t1); L(p, rimN(p), nm, { pt: PT * 0.8 }); }
  for (const [t0, t1, nm] of [[0.15, Math.PI - 0.15, 'lid upper'], [Math.PI + 0.15, 2 * Math.PI - 0.15, 'lid lower']]) { const p = rim(OX, RY * OY, 1.04, RZ * 0.62, t0, t1, 12); L(p, [0, 0, 1], nm); }

  // ---- 12 spikes round the rim (stone, pointing out in the eye plane), longer at the top and bottom
  for (let k = 0; k < 12; k++) { const t = (k + 0.5) * Math.PI / 6, x = Math.cos(t) * RX * 0.9, y = Math.sin(t) * RY * 0.9 * lens(x / RX), dir = new THREE.Vector3(x / (RX * RX), y / (RY * RY), 0).normalize();
    const h = 0.12 + 0.22 * Math.abs(Math.sin(t)), m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, 0).addScaledVector(dir, h / 2 - 0.04), new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir), new THREE.Vector3(1, 1, 1));
    put(new THREE.ConeGeometry(0.085, h, 5), top, m); }

  // ---- rune ring: gold band in the eye plane behind the eye, 12 glyphs (arc + two ticks) and 12 glowing diamonds
  const R0 = 1.535, R1 = 1.6, Rm = (R0 + R1) / 2, rz = -0.06, G0 = 1.68, G1 = 1.78;
  put(new THREE.RingGeometry(R0, R1, 72, 1), gold, new THREE.Matrix4().makeTranslation(0, 0, rz)).userData.part = 'rune';
  // the turning part: built at 0 deg in model space inside `spin`; spin.matrix = M . Rz(deg) . M^-1 turns it about the eye's own axis
  const spin = new THREE.Group(); spin.name = 'rune spin'; spin.matrixAutoUpdate = false; const at = (a, r) => [Math.cos(a) * r, Math.sin(a) * r, rz + 0.004];
  // glyphs outside the band (a short arc with a tick at each end, the ticks alternating out / in), a diamond on the band between glyphs
  // glyph strip widths: screenWidths gives each point the width for ITS place on the game camera (it differs by < 0.5% round the ring), so a glyph
  // turned 60 deg would not match the glyph built there. Every glyph of the same parity gets the same widths: the mean over the 6 places.
  const GPT = PT * 0.9, gArc = (k, rr) => { const a1 = k * Math.PI / 6 + 0.1, a2 = (k + 1) * Math.PI / 6 - 0.1; return Array.from({ length: 5 }, (_, i) => at(a1 + (a2 - a1) * i / 4, rr)); };
  const gTick = (k, j, rr, rt) => { const a = k * Math.PI / 6 + (j ? Math.PI / 6 - 0.1 : 0.1); return [at(a, rr), at(a, rt)]; }, sw = pts => screenWidths(pts.map(W), Nw([0, 0, 1]), GPT, false, 0.4, D);
  const meanW = f => { const all = [0, 2, 4, 6, 8, 10].map(f); return all[0].map((_, i) => all.reduce((s, a) => s + a[i], 0) / all.length); };
  const WA = [0, 1].map(p => meanW(k => sw(gArc(k + p, p ? G0 : G1)))), WT = [0, 1].map(p => [0, 1].map(j => meanW(k => sw(gTick(k + p, j, p ? G0 : G1, p ? G1 : G0)))));
  for (let k = 0; k < 12; k++) { const a0 = k * Math.PI / 6, p = k % 2, rr = p ? G0 : G1, rt = p ? G1 : G0;
    L(gArc(k, rr), [0, 0, 1], 'glyph arc ' + k, { part: 'runeline', pt: 0, w: WA[p] }, spin);
    for (const j of [0, 1]) L(gTick(k, j, rr, rt), [0, 0, 1], 'glyph tick ' + k, { part: 'runeline', pt: 0, w: WT[p][j] }, spin);
    const dg = new THREE.OctahedronGeometry(0.06); dg.applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(...at(a0, Rm)), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), a0 - Math.PI / 2), new THREE.Vector3(1, 1.4, 0.5))); dg.applyMatrix4(M);
    const d = new THREE.Mesh(dg, line); d.userData = { glow: true, part: 'dot' }; spin.add(d); } // diamonds: long axis radial (v2: always vertical, which breaks the 60 deg symmetry once the ring turns)
  const spinPaths = (spin.userData.paths || []).map(q => Object.assign(q, { pt: GPT })); // widths came from screenWidths at GPT
  if (o.merge !== false) { mergeByMaterial(g); mergeByMaterial(spin); } // separately: the turning part never shares a mesh with the still parts
  g.add(spin); const Mi = M.clone().invert(), setRune = (deg, raw) => { const d = raw ? deg : ((deg % meta.frames.periodDeg) + meta.frames.periodDeg) % meta.frames.periodDeg; spin.matrix.copy(M).multiply(new THREE.Matrix4().makeRotationZ(d * Math.PI / 180)).multiply(Mi); spin.matrixWorldNeedsUpdate = true; g.updateMatrixWorld(true); };
  setRune(o.rune ?? 0);
  const ud = g.userData, P = (v) => W(v).toArray();
  g.userData = { setRune, spin, movers: [spin], setFrame: (k, raw) => setRune(k * meta.frames.stepDeg, raw), anchors: { core: P([0, 0, iz]), pupil: P([0, 0, iz + 0.02]), top: P([0, RY + 0.4, 0]), base: [0, 0, 0] }, paths: [...(ud.paths || []), ...spinPaths], lineW: { pt: PT, d: D }, color: C,
    samples: [['rim upper (top)', P([-0.1, RY * 0.93 * 0.995, 0.17 + D]), P([0.1, RY * 0.93 * 0.995, 0.17 + D])], ['glyph arc (right)', P([G1 * Math.cos(0.15), G1 * Math.sin(0.15), rz]), P([G1 * Math.cos(0.3), G1 * Math.sin(0.3), rz])]],
    thinnest: 0.17 };
  return g;
}
