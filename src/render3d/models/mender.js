// 修复者 mender v1 (normal, mechanical). 3d.md (new design): two 0.22-thick blocks crossed into a plus (body), a white-hot plus in the centre,
// four small crosses at the corners. 2D art (D.mender): rounded medic cross, bright inner plus, a dashed ring (r 33) with 4 small crosses turning.
// 3D colour (final review 12-11): mint green #6dffa8 (hue 144), a little whiter and brighter than the queen's #5dff7a; game data (#4dff88) and the
// 2D stay as they are. Told apart from the queen by shape (cross + turning healing ring), not colour. (v1b sky blue #70a8ff: refused - crowded
// the blue group with the bulwark and the mote, and split the enemy from its green particles and wave icon.)
// 3D: a chamfered gunmetal plus, a lit inner plus; outline = the 4 arm ends (main colour, U-shaped); the healing ring (8 lit arcs + 4 small
// crosses on the diagonals as in 2D, lamps) turns round it: 8 frames = 90 deg (the ring repeats every 90 deg: 12 arcs, 4 crosses).
import { THREE, mat, glowPath, glowCore, mergeByMaterial, screenFor, stripGeometry } from '../style-frozen.js';
import { pxOf, ptAt } from '../style-ext.js';
import { prismXZ } from './_b4.js';

export const meta = { id: 'mender', name: '修复者', tier: 'normal', dataSize: 1, size: 1, fit: 0.596, cls: 'mechanical', defColor: '#4dff88', color: '#6dffa8', colorRuling: 'final review 12-11: mint green #6dffa8 (hue 144.2), game data and 2D unchanged; told apart from the queen by shape (cross + healing ring)', shape: 'cross', preview: [80, 107], version: 1,
  frames: { n: 8, what: '治疗环（8 段光弧＋4 个小十字）绕本体转 90°', stepDeg: 11.25, periodDeg: 90 } };
meta.px = pxOf(meta);
const crossPts = (a, b) => [[-a, -b], [a, -b], [a, -a], [b, -a], [b, a], [a, a], [a, b], [-a, b], [-a, a], [-b, a], [-b, -a], [-a, -a]];

export function build(o = {}) {
  const C = meta.color, g = new THREE.Group(); screenFor(meta);
  const PT = ptAt(meta, o.pt ?? 1.04), D = 0.01, line = mat.line(C, o.lineK ?? 1.0, o.white ?? 0.1, 1.0), LO = { pt: PT, d: D, mat: line, fringe: 1.15 };
  const T = '#98a0aa', MT = o.metal ?? 0.6, side = mat.body('side', T, MT), top = mat.body('top', T, MT), deep = mat.body('deep', T, MT);
  const k = 1 / 30, A = 9.5 * k, B = 27 * k, H = o.H ?? 0.3, y0 = 0.06;
  g.add(new THREE.Mesh(prismXZ(crossPts(A, B), y0, y0 + H, o.bevel ?? 0.025), [top, o.wall === 'side' ? side : deep]));
  // inner plus: lit, raised a little
  const plus = new THREE.Mesh(prismXZ(crossPts(3.4 * k * 1.1, 12 * k * 1.05), y0 + H - 0.01, y0 + H + 0.03, 0), mat.line('#9cffc8', o.plusK ?? 0.42, 0.05, 1.0)); plus.userData.glow = true; plus.userData.part = 'lamp'; g.add(plus);
  // outline: each arm end as a U (end edge + short runs down both sides), inset
  const Y = y0 + H + 0.001, ins = o.ins ?? 0.09, U = o.U ?? 0.3;
  for (let q = 0; q < 4; q++) { const r = new THREE.Matrix4().makeRotationY(q * Math.PI / 2), P = (x, z) => new THREE.Vector3(x, Y, z).applyMatrix4(r);
    glowPath(g, [P(-A + ins, B - ins - U), P(-A + ins, B - ins), P(A - ins, B - ins), P(A - ins, B - ins - U)], [0, 1, 0], Object.assign({ name: 'arm end ' + q }, LO)); }
  glowCore(g, [0, Y + 0.05, 0], o.core || [[0.3, C, 0.05], [0.12, '#d8ffea', 0.08], [0.05, '#ffffff', 0.1]], 'core', 0.3);
  // healing ring (mover): 12 arcs + 4 small crosses on a flat ring r RR, built once, turned about y
  const spin = new THREE.Group(); g.add(spin); const RR = o.RR ?? 1.02, ry = o.ry ?? 0.12, arcM = mat.line(C, o.arcK ?? 0.68, 0.08, 1.0), crM = mat.line(C, o.crK ?? 0.68, 0.08, 1.0);
  const arcW = o.arcW ?? 0.048, arcGeo = (() => { const pts = []; for (let i = 0; i <= 4; i++) { const a = -0.13 + i / 4 * 0.26; pts.push(new THREE.Vector3(Math.sin(a) * RR, ry, Math.cos(a) * RR)); } return stripGeometry(pts, [0, 1, 0], arcW, 0.012); })();
  for (let i = 0; i < 12; i++) { if (i % 3 === 1) continue; const m = new THREE.Mesh(arcGeo.clone().applyMatrix4(new THREE.Matrix4().makeRotationY(i * Math.PI / 6 + Math.PI / 12)), arcM); m.userData.glow = true; m.userData.part = 'lamp'; spin.add(m); }
  const cg = prismXZ(crossPts(0.045, 0.14), ry - 0.02, ry + 0.04, 0);
  for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * Math.PI / 2, m = new THREE.Mesh(cg.clone().applyMatrix4(new THREE.Matrix4().makeRotationY(a).premultiply(new THREE.Matrix4().makeTranslation(Math.sin(a) * RR, 0, Math.cos(a) * RR))), crM); m.userData.glow = true; m.userData.part = 'lamp'; spin.add(m); }
  if (o.merge !== false) { g.remove(spin); mergeByMaterial(spin); mergeByMaterial(g); g.add(spin); } // the mover is merged on its own (never into the body)
  const F = meta.frames, setFrame = (k, raw) => { const d = k * F.stepDeg, w = raw ? d : ((d % F.periodDeg) + F.periodDeg) % F.periodDeg; spin.rotation.y = w * Math.PI / 180; spin.updateMatrixWorld(true); };
  setFrame(o.frame ?? 0);
  const ud = g.userData, SM = [0, 1, 2, 3].map(q => { const r = new THREE.Matrix4().makeRotationY(q * Math.PI / 2); return ['arm end ' + q, new THREE.Vector3(-A + ins + 0.06, Y, B - ins).applyMatrix4(r).toArray(), new THREE.Vector3(A - ins - 0.06, Y, B - ins).applyMatrix4(r).toArray()]; });
  g.userData = { setFrame, spin, movers: [spin], anchors: { core: [0, Y, 0], top: [0, Y + 0.05, 0], base: [0, 0, 0] }, paths: ud.paths, lineW: { pt: PT, d: D }, color: C,
    samples: SM, thinnest: 0.1 };
  return g;
}
