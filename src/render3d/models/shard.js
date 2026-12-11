// 碎片 shard v1 (normal, crystal; the smallest form). 3d.md: an elongated tetrahedron (0.5 x 1.4 x 0.35, leaning 0.4 rad), glass; the 2D
// tumble becomes a +-6 deg sway of the whole sprite (2D side). Must read as a piece of the splitter (裂变体): it is the splitter's violet fault
// crystal, broken off with a chip of the splitter's gunmetal hex shell still stuck to its foot - the chip carries the splitter's rim line
// (same line, same inset, the splitter's colour family). 2D art (D.shard): splinter [0,-31] [17,6] [5,29] [-16,9], light ridge lines. Static.
// v2 (final review 12-11, issue 4): the edge lines in the splitter's crack colour #b04dff (the glass stays #d79bff); the shell piece is half a
// splitter - the splitter's right half (3 outer edges + the zigzag break, same rim line) with its white hex eye, >= 1/3 of the shard's area;
// the crystal's break face (front face) toward the camera with its 3 edges lit. Size unchanged (size 0.6, fit 0.51).
import { THREE, mat, glowPath, glowCore, mergeByMaterial, screenFor } from '../style-frozen.js';
import { pxOf, ptAt } from '../style-ext.js';
import { prismXZ } from './_b4.js';
import { FAULT } from './splitter.js';

export const meta = { id: 'shard', name: '碎片', tier: 'normal', dataSize: 0.6, size: 0.6, fit: 0.46, /* v2: 0.51 -> 0.46 keeps the 2D height with the half shell in front (game size unchanged) */ cls: 'crystal', defColor: '#d79bff', color: '#d79bff', shape: 'triangle', preview: [48, 64], version: 1, lineSamplesCrystal: ['break edge 1'],
  relation: '裂变体裂开后的一片：半个裂变体（枪灰半六角壳、同一条 #b04dff 边线、一只白色六角眼），断口上插着裂缝里的紫晶；晶体的边线也用裂缝色 #b04dff' };
meta.px = pxOf(meta);

export function build(o = {}) {
  const C = meta.color, g = new THREE.Group(); screenFor(meta);
  const PT = ptAt(meta, o.pt ?? 1.25), D = 0.008, line = mat.line('#b04dff', o.lineK ?? 1.3, o.white ?? 0.15, 1.0), rimLine = line; // v2: every edge line in the splitter's crack colour
  const T = '#93a39a', MT = 0.6, side = mat.body('side', T, MT), top = mat.body('top', T, MT);
  // crystal: irregular 5-vertex splinter (tip, foot, 3 belt points), leaning
  const tip = new THREE.Vector3(0.12, o.tipY ?? 1.3, -0.05), foot = new THREE.Vector3(-0.02, 0.12, 0.02), belt = [[-0.36, 0.62, 0.14], [0.34, 0.55, 0.18], [0.05, 0.72, -0.26]].map(p => new THREE.Vector3(...p));
  const F = [[tip, belt[0], belt[1]], [tip, belt[1], belt[2]], [tip, belt[2], belt[0]], [foot, belt[1], belt[0]], [foot, belt[2], belt[1]], [foot, belt[0], belt[2]]], pos = [];
  for (const f of F) for (const v of f) pos.push(v.x, v.y, v.z);
  const cg = new THREE.BufferGeometry(); cg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); cg.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); cg.computeVertexNormals();
  const lean = o.lean ?? 0.12, cr = new THREE.Group(); cr.rotation.z = -lean; cr.position.set(o.cx ?? -0.02, o.cy ?? -0.1, o.cz ?? -0.1); g.add(cr); // the foot sunk into the shell's break
  const glass = new THREE.Mesh(cg, mat.crystal(o.glassC ?? '#6248b6', o.glassK ?? 0.45, 0.85, 1.0, 0.35, 0.3)); glass.userData.glow = true; glass.userData.part = 'crystal'; glass.renderOrder = 3; cr.add(glass);
  // ridge lines on the crystal (2D: tip -> mid -> foot and a cross line): the front ridge (tip -> front belt points) and the belt
  const nOf = (a, b, c) => b.clone().sub(a).cross(c.clone().sub(a)).normalize(), LO = { pt: PT, d: D, mat: line, fringe: 1.15 };
  const nFront = nOf(tip, belt[0], belt[1]);
  const L = (a, b, f0, f1, n, name) => glowPath(cr, [a.clone().lerp(b, f0), a.clone().lerp(b, f1)], n, Object.assign({ name }, LO));
  // v2: the break face (tip, belt 0, belt 1 = the front face) outlined, solid, its 3 edges a hair inside the face
  const fc = tip.clone().add(belt[0]).add(belt[1]).multiplyScalar(1 / 3), inF = v => v.clone().lerp(fc, o.faceIns ?? 0.08), FE = [[tip, belt[0]], [belt[1], tip]]; // the 2 long edges of the break face (its foot edge sits on the shell's rim: left dark)
  const FD = o.faceDash ?? [[0.1, 0.36], [0.64, 0.9]]; // each edge in 2 dashes (line area at the far size: the shard is the smallest form)
  FE.forEach(([p0, p1], i) => FD.forEach(([f0, f1], j) => glowPath(cr, [inF(p0).lerp(inF(p1), f0), inF(p0).lerp(inF(p1), f1)], nFront, Object.assign({ name: 'break edge ' + i + (j ? ' b' : '') }, LO))));
  // half a splitter: the splitter's right half (outer edges hex 3-2-1-0 + the zigzag break), scaled, white hex eye on its top, same rim line
  const SC = o.chipS ?? 0.55, R = 31 / 30 * SC, hx = [0, 1, 2, 3, 4, 5].map(i => { const a = -Math.PI / 2 + i * Math.PI / 3; return [Math.cos(a) * R, Math.sin(a) * R]; });
  const outer = [hx[3], hx[2], hx[1], hx[0]], cpts = outer.concat(FAULT.slice(1, -1).map(([x, z]) => [x * SC, z * SC]));
  const chip = new THREE.Group(); chip.name = 'shell'; chip.position.set(o.chipX ?? 0.05, 0, o.chipZ ?? 0.02); chip.rotation.set(0, o.chipRot ?? -1.45, 0); g.add(chip); // outer edges to the front, the break toward the crystal behind it
  const H = o.chipH ?? 0.32; chip.add(new THREE.Mesh(prismXZ(cpts, 0, H, 0.03), [side, top]));
  const ins = 0.04, cc = [0.45 * SC, 0], rp = outer.map(([x, z]) => { const dx = cc[0] - x, dz = cc[1] - z, l = Math.hypot(dx, dz); return new THREE.Vector3(x + dx / l * ins, H + 0.001, z + dz / l * ins); });
  const RO = { pt: PT, d: D, mat: rimLine, fringe: 1.15 }; // the splitter's rim: side edges + the front edge in 2 dashes (line area)
  glowPath(chip, [rp[0].clone().lerp(rp[1], 0.15), rp[1].clone().lerp(rp[0], 0.06)], [0, 1, 0], Object.assign({ name: 'chip rim (the splitter rim) 0' }, RO));
  glowPath(chip, [rp[1].clone().lerp(rp[2], 0.06), rp[1].clone().lerp(rp[2], 0.4)], [0, 1, 0], Object.assign({ name: 'chip rim 1' }, RO));
  glowPath(chip, [rp[1].clone().lerp(rp[2], 0.6), rp[1].clone().lerp(rp[2], 0.94)], [0, 1, 0], Object.assign({ name: 'chip rim 2' }, RO));
  glowPath(chip, [rp[2].clone().lerp(rp[3], 0.06), rp[3].clone().lerp(rp[2], 0.15)], [0, 1, 0], Object.assign({ name: 'chip rim 3' }, RO));
  const er = o.eyeR ?? 0.15, ep = []; for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; ep.push([0.47 * SC + Math.cos(a) * er, Math.sin(a) * er]); }
  const eye = new THREE.Mesh(prismXZ(ep, H - 0.01, H + 0.014, 0), mat.line('#f4ecff', o.eyeK ?? 1.0, 0.5, 1.0)); eye.userData.glow = true; eye.userData.part = 'lamp'; chip.add(eye); // the splitter's eye, white
  glowCore(cr, [0.0, 0.66, 0.02], o.core || [[0.2, C, 0.04], [0.08, '#f0dcff', 0.06]], 'core', 0.25);
  if (o.merge !== false) { mergeByMaterial(cr); mergeByMaterial(chip); mergeByMaterial(g); }
  g.updateMatrixWorld(true); const paths = [];
  for (const c of [cr, chip]) for (const q of (c.userData.paths || [])) paths.push(Object.assign({}, q, { pts: q.pts.map(p => new THREE.Vector3(...p).applyMatrix4(c.matrixWorld).toArray()), n: q.n.map(n => new THREE.Vector3(...n).transformDirection(c.matrixWorld).toArray()) }));
  const W = v => v.clone().applyMatrix4(cr.matrixWorld).toArray();
  g.userData = { anchors: { core: W(new THREE.Vector3(0, 0.66, 0)), top: W(tip), base: [0, 0, 0] }, paths, lineW: { pt: PT, d: D }, color: C,
    samples: [['break edge 1', W(inF(belt[1]).lerp(inF(tip), 0.62)), W(inF(belt[1]).lerp(inF(tip), 0.82))]], thinnest: 0.15 }; // the white eye (r 0.15); the shell is 0.38 thick, the crystal >= 0.4 wide below its tip
  return g;
}
