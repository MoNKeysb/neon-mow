// 甲壳兽 carapace v2 (normal, mechanical). Final review 12-11 (review/final.md issue 3): v1 (carapace_v1.js, a dome with 3 bands across) read as a
// burger. v2 follows the 2D (D.carapace): a flat chamfered square (octagon 64 x 58), plates that overlap like a pill bug's, a centre ridge.
// 3D: 5 flat plates front to back, each a step higher than the one in front of it (head 0.30 -> 0.50, the last one lower again); every step's
// riser is a dark seam; a main-colour line runs along each raised plate's front edge, cut in two by the centre ridge (no band crosses the whole
// width); outline = the head plate's front rim (front + 2 chamfers + sides). Head plate painted (2D fill), 2 warm eyes, big curled mandibles,
// 3 pairs of short legs at the sides. Static.
import { THREE, mat, glowPath, glowCore, mergeByMaterial, screenFor } from '../style-frozen.js';
import { pxOf, ptAt } from '../style-ext.js';
import { prismXZ, V3 } from './_b4.js';

export const meta = { id: 'carapace', name: '甲壳兽', tier: 'normal', dataSize: 1.2, size: 1.2, fit: 0.585, cls: 'mechanical', defColor: '#ff9f40', color: '#ff9f40', shape: 'square', preview: [96, 128], version: 2 };
meta.px = pxOf(meta);

export function build(o = {}) {
  const C = meta.color, g = new THREE.Group(); screenFor(meta);
  const PT = ptAt(meta, o.pt ?? 1.05), D = 0.01, line = mat.line(C, o.lineK ?? 1.4, o.white ?? 0.2, 1.0), LO = { pt: PT, d: D, mat: line, fringe: 1.15 };
  const T = '#93a39a', MT = o.metal ?? 0.15, side = mat.body('side', T, MT), top = mat.body('top', T, MT), deep = mat.body('deep', T, MT), paint = mat.body('side', o.headTint ?? '#a8703c', MT);
  const W = o.W ?? 1.0, DZ = o.DZ ?? 0.92, CH = o.CH ?? 0.34, Y0 = 0.08; // half width, half depth, chamfer
  const hw = z => W - Math.max(0, Math.abs(z) - (DZ - CH)) * (CH / CH); // octagon half width at depth z (45 deg chamfers)
  const slab = (z0, z1) => { const zs = [z0, ...[-(DZ - CH), DZ - CH].filter(z => z > z0 && z < z1), z1]; return [...zs.map(z => [-hw(z), z]), ...zs.slice().reverse().map(z => [hw(z), z])]; };
  // plates: [z0, z1, top y]; front (+z) to back
  const P = o.plates ?? [[0.52, DZ, 0.3], [0.14, 0.55, 0.4], [-0.2, 0.17, 0.47], [-0.55, -0.17, 0.52], [-DZ, -0.52, 0.45]];
  const under = new THREE.Mesh(prismXZ(slab(-DZ * 0.97, DZ * 0.97).map(([x, z]) => [x * 0.97, z]), 0, Y0 + 0.06, 0), deep); g.add(under); // dark underbody (shows in the seams)
  P.forEach(([z0, z1, yt], i) => { g.add(new THREE.Mesh(prismXZ(slab(z0, z1).map(([x, z]) => [x * (1 - 0.012 * i), z]), Y0, yt, o.bevel ?? 0.03), [i ? top : paint, side])); });
  // dark risers: each raised plate's front wall above the plate in front of it (the seam between the steps)
  for (let i = 1; i < P.length; i++) { const [, z1, yt] = P[i], yp = P[i - 1][2]; if (yt <= yp) continue; const x = hw(z1) * (1 - 0.012 * i) - 0.03;
    const r = new THREE.Mesh(new THREE.PlaneGeometry(2 * x, yt - yp + 0.01), deep); r.position.set(0, (yt + yp) / 2, z1 + 0.004); g.add(r); }
  // centre ridge: a raised spine on every plate (splits the step lines into left and right)
  const RW = o.ridgeW ?? 0.1; P.forEach(([z0, z1, yt], i) => { const b = new THREE.Mesh(new THREE.BoxGeometry(RW, 0.05, z1 - z0 - 0.02), top); b.position.set(0, yt + 0.02, (z0 + z1) / 2); g.add(b); });
  // step lines: along the front edge of each raised plate, from the plate's side to the ridge, both halves
  const stepLines = []; for (let i = 1; i < P.length; i++) { const [, z1, yt] = P[i], yp = P[i - 1][2]; if (yt <= yp) continue; const x0 = hw(z1) * (1 - 0.012 * i) - 0.1;
    for (const s of [-1, 1]) { const pts = [V3(s * x0, yt + 0.006, z1 - 0.012), V3(s * (RW / 2 + 0.05), yt + 0.006, z1 - 0.012)]; glowPath(g, pts, [0, 0.7, 0.7], Object.assign({ name: `step ${i} ${s < 0 ? 'L' : 'R'}` }, LO)); stepLines.push(pts);
      // the plate's fill behind its line (2D: the bands filled at 22%): a dim main-colour strip on the plate top, also cut by the ridge
      if (o.fill !== false) { const fw = o.fillW ?? 0.1, fz = z1 - 0.03 - fw / 2, fx0 = Math.abs(pts[0].x), fx1 = Math.abs(pts[1].x) + 0.01, f = new THREE.Mesh(new THREE.PlaneGeometry(fx0 - fx1, fw), mat.line(C, o.fillK ?? 0.3, 0, 1.0));
        f.rotation.x = -Math.PI / 2; f.position.set(s * (fx0 + fx1) / 2, yt + 0.004, fz); f.userData.glow = true; f.userData.part = 'lamp'; g.add(f); } } }
  // outline: the head plate's front rim (side, chamfer, front, chamfer, side) just under its top edge
  { const z1 = P[0][1], yr = P[0][2] - 0.035, e = 0.012, zc = DZ - CH, pts = [V3(-W - e, yr, zc - 0.3), V3(-W - e, yr, zc), V3(-W + CH, yr, DZ + e), V3(W - CH, yr, DZ + e), V3(W + e, yr, zc), V3(W + e, yr, zc - 0.3)];
    glowPath(g, pts, (i, p) => V3(p.x, 0.3, p.z).normalize(), Object.assign({ name: 'front rim' }, LO)); }
  // eyes (warm lamps) on the head plate, near its front
  const eyeM = mat.line('#ffe6c0', o.eyeK ?? 1.2, 0.4, 1.0);
  for (const s of [-1, 1]) { const ey = new THREE.Mesh(new THREE.IcosahedronGeometry(o.eyeR ?? 0.095, 1), eyeM); ey.position.set(s * 0.3, P[0][2] + 0.02, DZ - 0.16); ey.userData.glow = true; ey.userData.part = 'lamp'; g.add(ey); }
  // mandibles: big, curled toward each other, in front of the head
  for (const s of [-1, 1]) { const mg = new THREE.Group(); mg.position.set(s * 0.36, Y0 + 0.1, DZ - 0.05); mg.rotation.set(0, s * 0.45, 0); g.add(mg);
    const c1 = new THREE.Mesh(new THREE.ConeGeometry(o.mandR ?? 0.14, 0.5, 5), side); c1.rotation.x = Math.PI / 2; c1.position.z = 0.22; mg.add(c1);
    const c2 = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.34, 5), side); c2.rotation.set(Math.PI / 2, 0, 0); c2.rotation.y = -s * 1.25; c2.position.set(-s * 0.12, 0, 0.5); mg.add(c2); }
  // 3 pairs of short legs at the sides (dark, angled out and down)
  for (const z of [0.3, -0.05, -0.4]) for (const s of [-1, 1]) { const lg = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.13), side); lg.position.set(s * (hw(z) + 0.06), 0.06, z); lg.rotation.set(0, s * 0.25, -s * 0.35); g.add(lg); }
  glowCore(g, [0, Y0 + 0.16, DZ + 0.02], o.core || [[0.34, C, 0.05], [0.12, '#ffe0c0', 0.06], [0.1, '#ffffff', 0.42]], 'core', 0.3);
  if (o.merge !== false) mergeByMaterial(g);
  const ud = g.userData, sl = stepLines;
  g.userData = { anchors: { core: [0, Y0 + 0.16, DZ * 0.9], top: [0, 0.55, -0.3], base: [0, 0, 0] }, paths: ud.paths, lineW: { pt: PT, d: D }, color: C,
    samples: [['step 1 L', sl[0][0].clone().lerp(sl[0][1], 0.3).toArray(), sl[0][0].clone().lerp(sl[0][1], 0.7).toArray()], ['step 2 R', sl[3][0].clone().lerp(sl[3][1], 0.3).toArray(), sl[3][0].clone().lerp(sl[3][1], 0.7).toArray()]], thinnest: 0.1 }; // the ridge (0.1 wide; legs 0.12)
  return g;
}
