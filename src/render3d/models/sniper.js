// 激光哨 sniper v1 (normal, mechanical). 3d.md: a tripod (3 thin legs) + a square head + a glowing barrel reaching forward; the laser sight stays
// the 2D fx line, starting at anchors.muzzle. 2D art (D.sniper): armoured hex head with a big lens eye, two side fins, a long barrel aimed down at you.
// 3D: gunmetal tripod, a chamfered square head with a dark lens ring + light pupil on its front slope, two swept fins, a barrel down toward the
// player with a lit muzzle. Lines: the head's top rim (main colour), the barrel's top line, the fins' outer edges, the two front legs. Static.
import { THREE, mat, glowPath, glowCore, mergeByMaterial, screenFor } from '../style-frozen.js';
import { pxOf, ptAt, plate } from '../style-ext.js';
import { prismXZ } from './_b4.js';

export const meta = { id: 'sniper', name: '激光哨', tier: 'normal', dataSize: 0.9, size: 0.9, fit: 0.66, cls: 'mechanical', defColor: '#ff4d4d', color: '#ff4d4d', shape: 'triangle', preview: [72, 96], version: 1 };
meta.px = pxOf(meta);

export function build(o = {}) {
  const C = meta.color, g = new THREE.Group(); screenFor(meta);
  const PT = ptAt(meta, o.pt ?? 1.0), D = 0.01, line = mat.line(C, o.lineK ?? 1.4, o.white ?? 0.15, 1.0), LO = { pt: PT, d: D, mat: line, fringe: 1.15 };
  const T = o.tint ?? '#a3a7a0', MT = o.metal ?? 0.15, /* final review: warm grey (whitelist) - under the 2-pt bodySat fallback the blue-grey read 0.07 next to the red light */ side = mat.body('side', T, MT), top = mat.body('top', T, MT), deep = mat.body('deep', T, MT);
  const finP = o.finPaint !== true ? top : mat.body('top', o.finTint ?? '#b05050', MT), V = (x, y, z) => new THREE.Vector3(x, y, z), add = (geo, m, p, r) => { const b = new THREE.Mesh(geo, m); if (p) b.position.set(...p); if (r) b.rotation.set(...r); g.add(b); return b; };
  const hy0 = o.hy0 ?? 0.58, hy1 = hy0 + 0.34, HW = o.HW ?? 0.38, HD = o.HD ?? 0.34; // head box half width / half depth
  // tripod: head hub -> 3 feet
  const hub = V(0, hy0, -0.02), feet = [Math.PI, Math.PI / 3, -Math.PI / 3].map(a => V(Math.sin(a) * 0.44, 0.02, Math.cos(a) * 0.44 - 0.05)), legs = [];
  for (const f of feet) { const d = f.clone().sub(hub), L = d.length(), m = add(new THREE.CylinderGeometry(0.075, 0.095, L, 5), o.legPaint ? mat.body('side', o.legTint ?? '#a04040', MT) : top); m.position.copy(hub.clone().add(f).multiplyScalar(0.5)); m.quaternion.setFromUnitVectors(V(0, 1, 0), d.clone().normalize()); legs.push([hub, f]);
    add(new THREE.CylinderGeometry(0.07, 0.09, 0.05, 6), deep, [f.x, 0.025, f.z]); }
  add(new THREE.CylinderGeometry(0.12, 0.16, 0.12, 6), deep, [0, hy0 - 0.05, -0.02]);
  // head: chamfered square block, front slope
  const head = [[-HW, -HD], [HW, -HD], [HW, HD * 0.55], [HW * 0.7, HD], [-HW * 0.7, HD], [-HW, HD * 0.55]];
  add(prismXZ(head, hy0, hy1, 0.035), [top, o.wallTone === 'side' ? side : top]);
  // lens on the head top-front: dark ring + light pupil (lamp)
  const lz = HD * 0.25, lens = add(new THREE.CylinderGeometry(o.lensR ?? 0.2, o.lensR ?? 0.2, 0.03, 16), deep, [0, hy1 + 0.012, lz]);
  const pupil = add(new THREE.CylinderGeometry(0.1, 0.1, 0.03, 12), mat.line('#ff9a9a', o.pupilK ?? 1.1, 0.4, 1.0), [0, hy1 + 0.024, lz]); pupil.userData.glow = true; pupil.userData.part = 'lamp';
  // fins: swept plates either side (2D wings [-30,-14] [-14,-22] [-12,2] [-24,6])
  const fins = []; for (const s of [-1, 1]) { const fp = [[s * 0.36, -0.24], [s * 0.7, -0.12], [s * 0.68, 0.12], [s * 0.38, 0.14]], f = add(prismXZ(fp, hy0 + 0.05, hy0 + 0.11, 0.02), [finP, side]); fins.push({ s, fp }); }
  // barrel: from the head front, down toward the player
  const b0 = V(0, hy0 + 0.13, HD - 0.02), b1 = V(0, o.by1 ?? hy0 - 0.02, o.bz1 ?? 1.0), bd = b1.clone().sub(b0), BL = bd.length();
  const bar = add(new THREE.CylinderGeometry(0.075, 0.09, BL, 6), side); bar.position.copy(b0.clone().add(b1).multiplyScalar(0.5)); bar.quaternion.setFromUnitVectors(V(0, 1, 0), bd.clone().normalize());
  const sh = add(new THREE.CylinderGeometry(0.13, 0.13, 0.24, 6), deep); sh.position.copy(b0.clone().lerp(b1, 0.12)); sh.quaternion.copy(bar.quaternion);
  const muz = add(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 8), mat.line('#ffb0b0', o.muzK ?? 1.2, 0.3, 1.0)); muz.position.copy(b1); muz.quaternion.copy(bar.quaternion); muz.userData.glow = true; muz.userData.part = 'lamp';
  // lines
  const Y = hy1 + 0.002, ins = o.ins ?? 0.03;
  glowPath(g, [V(-HW + ins, Y, -HD + ins), V(-HW + ins, Y, HD * 0.55 - 0.02), V(-HW * 0.7 + 0.02, Y, HD - ins), V(HW * 0.7 - 0.02, Y, HD - ins), V(HW - ins, Y, HD * 0.55 - 0.02), V(HW - ins, Y, -HD + ins)], [0, 1, 0], Object.assign({ name: 'head rim', closed: o.rimClosed ?? false }, LO));
  { const vs = add(plate(HW * 1.2, 0.07, 0.02), mat.line(C, o.visorK ?? 1.1, 0.2, 1.0), [0, hy0 + 0.22, HD + 0.012]); vs.userData.glow = true; vs.userData.part = 'lamp'; } // lit band on the head's front wall
  const bn = V(0, 1, 0).sub(bd.clone().normalize().multiplyScalar(bd.clone().normalize().y)).normalize(), bt = (f) => b0.clone().lerp(b1, f).addScaledVector(bn, 0.08);
  glowPath(g, [bt(o.bl0 ?? 0.3), bt(o.bl1 ?? 0.9)], bn, Object.assign({ name: 'barrel top' }, LO));
  for (const { s, fp } of fins) glowPath(g, [V(fp[1][0] - s * 0.03, hy0 + 0.112, fp[1][1] + 0.04), V(fp[2][0] - s * 0.03, hy0 + 0.112, fp[2][1] - 0.03)], [0, 1, 0], Object.assign({ name: 'fin edge ' + s }, LO));
  if (o.legLines !== false) for (const [h, f] of legs) { const d = f.clone().sub(h).normalize(), n = V(f.x, 0.3, f.z).normalize(); glowPath(g, [h.clone().lerp(f, 0.35).addScaledVector(n, 0.1), h.clone().lerp(f, 0.85).addScaledVector(n, 0.11)], n, Object.assign({ name: 'leg ' + f.x.toFixed(1) }, LO)); }
  glowCore(g, [0, hy1 + 0.04, lz], o.core || [[0.26, C, 0.05], [0.12, '#ffd0d0', 0.09], [0.05, '#ffffff', 0.16]], 'core', 0.25);
  if (o.merge !== false) mergeByMaterial(g);
  const ud = g.userData;
  g.userData = { anchors: { muzzle: b1.toArray(), core: [0, hy1, lz], top: [0, hy1, 0], base: [0, 0, 0] }, paths: ud.paths, lineW: { pt: PT, d: D }, color: C,
    samples: [['head rim (left side)', V(-HW + ins, Y, -0.1).toArray(), V(-HW + ins, Y, 0.05).toArray()]], thinnest: 0.15 };
  return g;
}
