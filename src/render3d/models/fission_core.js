// 裂变核心 fission_core (boss). enemies.js: tier boss, size 2.0, shape hex, color #a64dff. 3d.md: icosahedron core r 0.55 + open hex frame
// r 1.35-1.45 (shell) + 6 pillars with white dots on top + 3 orbit rings. 2D (enemy-art.js): hex frame with 6 lit notches, inner hex with 6 corner dots,
// two spinning triangles, white core; the 2D fx electrons stay (drawn round anchors.core).
// Like the eye, everything is built in a plate frame (x right, y up, z out of the plate) and tilted back to face the 54 deg game camera (M).
// Ring boss (ruling 3): the outer frame is the ring (parts 'rune' / 'runeline'); the centre body = inner hex plate, pillars, core, orbit rings.
// 8 frames: the 3 rings (same tilt, yaw 0 / 120 / 240 about the core axis) turn together 15 deg a frame. The ring set repeats every 120 deg,
// so frame 9 (raw turn 120 deg) = frame 1. The turning group `spin` is built once and never merged with the rest; its strip widths are the
// mean over the 3 rings (screenWidths depends on the place on screen), so a ring turned 120 deg is the next ring exactly.
import { THREE, mat, COLOR, glowPath, glowCore, edgeGlow, mergeByMaterial, screenFor, screenWidths, boxUV } from '../style-frozen.js';
import { pxOf } from '../style-ext.js';

export const meta = { id: 'fission_core', name: '裂变核心', tier: 'boss', dataSize: 2.0, size: 2.0, fit: 1.1, cls: 'mechanical', defColor: '#a64dff', color: '#a64dff', shape: 'hex',
  preview: [110, 192], version: 1, ringBoss: true, frames: { n: 8, stepDeg: 15, periodDeg: 120, what: '3 条轨道环绕核心转 120°' } };
meta.px = pxOf(meta);

const V3 = (...a) => new THREE.Vector3(...a), DEG = Math.PI / 180;
const hexPts = (r, z) => Array.from({ length: 6 }, (_, i) => [Math.cos(i * 60 * DEG) * r, Math.sin(i * 60 * DEG) * r, z]); // a vertex on +x (2D: wider than tall)
const hexShape = r => { const s = new THREE.Shape(); hexPts(r, 0).forEach(([x, y], i) => i ? s.lineTo(x, y) : s.moveTo(x, y)); s.closePath(); return s; };

export function build(o = {}) {
  const C = meta.color, g = new THREE.Group(); screenFor(meta);
  const deep = mat.body('deep'), gold = mat.gold(COLOR.GOLD, 0.4, 0, 0.7, 1.0);
  const line = mat.line(C, o.lineK ?? 2.2, o.white ?? 0.3, 1.0), notchM = mat.line(C, 1.2, 0.35, 1.0), PT = o.pt ?? 1.25, D = 0.012, LO = { pt: PT, d: D, mat: line, fringe: 1.15 };
  const cy = 1.3, tilt = o.tilt ?? 0.6, M = new THREE.Matrix4().makeTranslation(0, cy, 0).multiply(new THREE.Matrix4().makeRotationX(-tilt));
  const W = v => V3(...(v.isVector3 ? v.toArray() : v)).applyMatrix4(M), Nw = v => V3(...(v.isVector3 ? v.toArray() : v)).transformDirection(M);
  const put = (geo, m, local, part) => { if (local) geo.applyMatrix4(local); geo.applyMatrix4(M); const b = new THREE.Mesh(geo, m); if (part) b.userData.part = part; g.add(b); return b; };
  const L = (pts, n, name, opt = {}, parent = g) => glowPath(parent, pts.map(W), typeof n === 'function' ? (i) => Nw(n(i)) : Nw(n), Object.assign({ name }, LO, opt));
  const T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);

  // ---- the ring: open hex frame r 1.33-1.45 (dark plate, 0.2 deep), lit outer outline, 6 lit notches at the edge middles (2D)
  const R0 = o.r0 ?? 1.365, R1 = 1.45, FD = 0.1, fs = hexShape(R1); fs.holes.push(new THREE.Path(hexPts(R0, 0).map(([x, y]) => new THREE.Vector2(x, y)).concat([new THREE.Vector2(R0, 0)])));
  const fg = new THREE.ExtrudeGeometry(fs, { depth: FD, bevelEnabled: false }).toNonIndexed(); fg.computeVertexNormals(); boxUV(fg, 1.6); put(fg, deep, T(0, 0, -FD / 2), 'rune');
  L(hexPts(R1 - 0.025, FD / 2), [0, 0, 1], 'frame outline', { closed: true, part: 'runeline', pt: PT * 0.75 });
  hexPts(1, 0).forEach(([cx, cy2], i) => L([[cx * (R0 + 0.03), cy2 * (R0 + 0.03), FD / 2], [cx * (R1 - 0.06), cy2 * (R1 - 0.06), FD / 2]], [0, 0, 1], 'corner tick ' + i, { part: 'runeline', pt: PT * 0.7, mat: notchM })); // a short bar across the band at each corner
  for (let i = 0; i < 6; i++) { const a = (30 + i * 60) * DEG, c30 = Math.cos(30 * DEG), r0 = (R0 + 0.02) * c30, r1 = (R1 - 0.025) * c30; // a lit notch: short bar across the band at each edge middle
    for (const t of [-1, 1]) { const u = V3(-Math.sin(a), Math.cos(a), 0).multiplyScalar(t * 0.07); L([V3(Math.cos(a) * r0, Math.sin(a) * r0, FD / 2).add(u), V3(Math.cos(a) * r1, Math.sin(a) * r1, FD / 2).add(u)], [0, 0, 1], 'notch ' + i, { part: 'runeline', pt: PT * 0.7, mat: notchM }); } }

  // ---- centre: inner hex plate (r 0.92) with a lit outline; 6 gold pillars on it (toward the camera) with white dots on top
  const RI = 0.97, ID = 0.12, ig = new THREE.ExtrudeGeometry(hexShape(RI), { depth: ID, bevelEnabled: false }).toNonIndexed(); ig.computeVertexNormals(); boxUV(ig, 1.6); put(ig, deep, T(0, 0, -ID / 2));
  L(hexPts(RI - 0.03, ID / 2), [0, 0, 1], 'inner hex', { closed: true });
  const RP = 0.7, PH = 0.3; for (const [i, [x, y]] of hexPts(RP, 0).entries()) { const a = i * 60 * DEG; L([[Math.cos(a) * (RP + 0.07), Math.sin(a) * (RP + 0.07), ID / 2], [Math.cos(a) * (RI - 0.09), Math.sin(a) * (RI - 0.09), ID / 2]], [0, 0, 1], 'spoke ' + i, { pt: PT * 0.7 }); // 2D: the inner hex's corner dots sit on these
 put(new THREE.CylinderGeometry(0.055, 0.07, PH, 6), gold, new THREE.Matrix4().compose(V3(x, y, ID / 2 + PH / 2), new THREE.Quaternion().setFromAxisAngle(V3(1, 0, 0), Math.PI / 2), V3(1, 1, 1)));
    glowCore(g, W([x, y, ID / 2 + PH + 0.02]).toArray(), [[0.1, C, 0.06], [0.05, '#ffffff', 0.14]], 'dot', 0.05); }

  // ---- core: icosahedron r 0.55 (purple glass round a dark inner one), white-hot glow in it
  const ZC = 0.3; put(new THREE.IcosahedronGeometry(0.47, 0).toNonIndexed(), deep, T(0, 0, ZC));
  const cr = put(new THREE.IcosahedronGeometry(0.55, 0).toNonIndexed(), mat.crystal(o.glass ?? '#5a2090', o.glassK ?? 0.09, o.glassA ?? 0.6, 0.6, 0.3, 0.8), T(0, 0, ZC)); cr.userData = { glow: true, part: 'crystal' }; cr.renderOrder = 3;
  const cam = V3(0, Math.sin(54 * DEG), Math.cos(54 * DEG)); if (o.coreEdges) edgeGlow(g, cr, 15, (a, b, n1, n2) => n1.dot(cam) + n2.dot(cam) > 0.4, { pt: PT * 0.75, d: D, off: 0.004, mat: line, fringe: 1.15, name: 'core edge' }); // the front facet edges
  glowCore(g, W([0, 0, ZC]).toArray(), o.core || [[0.36, C, 0.07], [0.18, '#f0d8ff', 0.1], [0.08, '#ffffff', 0.16]], 'core', 0.6);

  // ---- the turning part: 3 orbit rings round the core, tilted RT from the plate, yaw 0 / 120 / 240 about the core axis (plate z)
  const RR = o.rr ?? 0.57, RT = 56 * DEG, NP = 36, ringPts = j => { const q = new THREE.Quaternion().setFromAxisAngle(V3(0, 0, 1), j * 120 * DEG).multiply(new THREE.Quaternion().setFromAxisAngle(V3(1, 0, 0), RT));
    return Array.from({ length: NP }, (_, i) => V3(Math.cos(i / NP * 2 * Math.PI) * RR, Math.sin(i / NP * 2 * Math.PI) * RR, 0).applyQuaternion(q).add(V3(0, 0, ZC))); };
  const ringN = j => { const P = ringPts(j); return i => P[i].clone().sub(V3(0, 0, ZC)).normalize(); }; // strip across the ring (a band), seen well when the ring is edge-on
  const sw = j => { const P = ringPts(j), n = ringN(j); return screenWidths(P.map(W), (i) => Nw(n(i)), PT * 0.62, true, 0.75, D); };
  const WS = [0, 1, 2].map(sw), WR = WS[0].map((_, i) => WS.reduce((t, w) => t + w[i], 0) / 3);
  const spin = new THREE.Group(); spin.name = 'orbit rings'; spin.matrixAutoUpdate = false;
  for (let j = 0; j < 3; j++) L(ringPts(j), ringN(j), 'orbit ring ' + j, { closed: true, pt: 0, w: WR }, spin);
  const spinPaths = (spin.userData.paths || []).map(q => Object.assign(q, { pt: PT * 0.62 }));
  if (o.merge !== false) { mergeByMaterial(g); mergeByMaterial(spin); } // separately: the turning part never shares a mesh with the still parts
  g.add(spin);
  const MC = M.clone().multiply(T(0, 0, ZC)), MCi = MC.clone().invert(), F = meta.frames;
  const setFrame = (k, raw) => { const d = raw ? k * F.stepDeg : ((k * F.stepDeg) % F.periodDeg + F.periodDeg) % F.periodDeg; spin.matrix.copy(MC).multiply(new THREE.Matrix4().makeRotationZ(d * DEG)).multiply(MCi); spin.matrixWorldNeedsUpdate = true; g.updateMatrixWorld(true); };
  setFrame(o.frame ?? 0);
  const ud = g.userData, P = v => W(v).toArray(), a1 = 60 * DEG, a2 = 120 * DEG;
  g.userData = { setFrame, movers: [spin], spin, anchors: { core: P([0, 0, ZC]), top: P([0, R1, 0]), base: [0, 0, 0] }, paths: [...(ud.paths || []), ...spinPaths], lineW: { pt: PT, d: D }, color: C,
    samples: [['frame outline (top)', P([Math.cos(a1) * (R1 - 0.025) * 0.7 + Math.cos(a2) * (R1 - 0.025) * 0.3, Math.sin(a1) * (R1 - 0.025), FD / 2 + D]), P([Math.cos(a1) * (R1 - 0.025) * 0.4 + Math.cos(a2) * (R1 - 0.025) * 0.6, Math.sin(a1) * (R1 - 0.025), FD / 2 + D])],
      ['inner hex (bottom)', P([Math.cos(a1) * (RI - 0.03) * 0.6, -Math.sin(a1) * (RI - 0.03), ID / 2 + D]), P([-Math.cos(a1) * (RI - 0.03) * 0.6, -Math.sin(a1) * (RI - 0.03), ID / 2 + D])]],
    thinnest: 0.12 };
  return g;
}
