// 母巢 brood v1 (normal, stone). 3d.md: a hex platform (r 0.50-0.56) + 6 eggs on top + a bright centre egg.
// 2D art (D.brood): a flat hex hive with knobs on its corners, a honeycomb belly, glowing eggs (3 of 7 cells lit); spawns 光点.
// 3D: a gunmetal hex hive on a dark skirt, 6 knobs (lit dots) on the corners, 6 eggs round the top (3 lit, 3 dark), a hatch mouth in the
// middle: 6 petals round the bright centre egg. Lines: the top hex rim (main colour, a dash per edge), the hatch ring. 8 frames: the hatch
// mouth opens and closes (the petals lift outward and fall back) - the hive about to let a 光点 out.
import { THREE, mat, glowPath, glowCore, mergeByMaterial, screenFor } from '../style-frozen.js';
import { pxOf, ptAt } from '../style-ext.js';
import { prismXZ } from './_b4.js';

export const meta = { id: 'brood', name: '母巢', tier: 'normal', dataSize: 1.2, size: 1.2, fit: 0.655, cls: 'stone', defColor: '#c8ff4d', color: '#c8ff4d', shape: 'hex', preview: [96, 128], version: 1,
  frames: { n: 8, what: '孵化口：6 片瓣向外掀开再合上，露出中央亮卵', openDeg: 115 } }; // v2 (final review 12-11, issue 6): open 85 -> 115 deg (the petals fold out past upright by 25 deg), the egg flares when open
meta.px = pxOf(meta);

export function build(o = {}) {
  const C = meta.color, g = new THREE.Group(); screenFor(meta);
  const PT = ptAt(meta, o.pt ?? 1.05), D = 0.01, line = mat.line(C, o.lineK ?? 0.88, o.white ?? 0.04, 1.0), LO = { pt: PT, d: D, mat: line, fringe: 1.15 };
  const T = '#93a39a', MT = o.metal ?? 0.3, side = mat.body('side', T, MT), top = mat.body('top', T, MT), deep = mat.body('deep', T, MT);
  const R = o.R ?? 1.0, H = o.H ?? 0.34, hexAt = (r, y = 0) => [0, 1, 2, 3, 4, 5].map(i => { const a = i * Math.PI / 3; return [Math.cos(a) * r, Math.sin(a) * r]; });
  g.add(new THREE.Mesh(prismXZ(hexAt(R * 1.06), 0, 0.12, 0.03), [deep, deep]));
  g.add(new THREE.Mesh(prismXZ(hexAt(R), 0.08, H, 0.03), [top, side]));
  // knobs on the corners: lit dots (2D dot(r 3.4) at hexF(32))
  const knobM = mat.line(C, o.knobK ?? 0.55, 0.04, 1.0); for (const [x, z] of hexAt(R * 1.03)) { const k = new THREE.Mesh(new THREE.IcosahedronGeometry(o.knobR ?? 0.07, 0), knobM); k.position.set(x, H - 0.02, z); k.userData.glow = true; k.userData.part = 'dot'; g.add(k); }
  // eggs round the top, on the edge midpoints' radius: 3 lit (lamp), 3 dark
  const eggM = mat.line('#b8e86a', o.eggK ?? 0.48, 0.05, 1.0), RE = o.RE ?? 0.62;
  for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3, lit = [0, 2, 4].includes(i), e = new THREE.Mesh(new THREE.SphereGeometry(o.eggR ?? 0.15, 8, 5), lit ? eggM : side); e.scale.set(1, 0.8, 1.15);
    e.position.set(Math.cos(a) * RE, H + 0.07, Math.sin(a) * RE); e.rotation.y = -a; if (lit) { e.userData.glow = true; e.userData.part = 'lamp'; } g.add(e); }
  // hatch: a dark well, the bright centre egg, a lit ring round it
  const RH = o.RH ?? 0.42; g.add(new THREE.Mesh(new THREE.CylinderGeometry(RH, RH, 0.04, 12), deep).translateY(H + 0.005));
  // v2: the centre egg and its core are their own group (a mover): the egg rises out of the opening hatch
  const eggG = new THREE.Group(); eggG.name = 'egg';
  const egg = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 6), mat.line('#c8f080', o.eggCK ?? 0.45, 0.08, 1.0)); egg.scale.set(1, 1.2, 1); egg.position.y = H + 0.1; egg.userData.glow = true; egg.userData.part = 'lamp'; eggG.add(egg);
  glowCore(eggG, [0, H + 0.14, 0], o.core || [[0.28, C, 0.05], [0.12, '#eeffc8', 0.08], [0.045, '#ffffff', 0.1]], 'core', 0.3);
  // petals (movers): 6 thin triangular plates hinged on the hatch rim, closing over the egg
  const petals = new THREE.Group(); petals.position.y = H + 0.03; const hinges = [], tipM = mat.line(C, o.tipK ?? 0.9, 0.1, 1.0);
  for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3, h = new THREE.Group(); h.rotation.y = -a; const hinge = new THREE.Group(); hinge.position.x = RH; h.add(hinge); petals.add(h);
    const PL = o.petalL ?? 1.05 /* v2: 0.82 -> 1.05 x RH (shut: a low cone over the egg; open: tall) */, pg = prismXZ([[0, -0.15], [0, 0.15], [-RH * PL, 0]], 0, 0.035, 0); const p = new THREE.Mesh(pg, [top, side]); hinge.add(p); hinges.push(hinge);
    const tipL = new THREE.Mesh(new THREE.IcosahedronGeometry(o.tipR ?? 0.05, 0), tipM); tipL.position.set(-RH * (PL - 0.08), 0.04, 0); tipL.userData.glow = true; tipL.userData.part = 'lamp'; hinge.add(tipL); } // v2: a lit tip on each petal (meet over the egg when shut, fan out when open)
  // lines: top rim (a dash on each of the 6 edges, inset) + the hatch ring
  const Y = H + 0.001, hx = hexAt(R - (o.ins ?? 0.1)), F = o.dash ?? [0.18, 0.82];
  for (let i = 0; i < 6; i++) { const [x0, z0] = hx[i], [x1, z1] = hx[(i + 1) % 6], a = new THREE.Vector3(x0, Y, z0), b = new THREE.Vector3(x1, Y, z1); glowPath(g, [a.clone().lerp(b, F[0]), a.clone().lerp(b, F[1])], [0, 1, 0], Object.assign({ name: 'rim ' + i }, LO)); }
  const ring = []; for (let i = 0; i < 48; i++) { const a = i / 48 * Math.PI * 2; ring.push(new THREE.Vector3(Math.sin(a) * (RH + 0.045), H + 0.001, Math.cos(a) * (RH + 0.045))); }
  glowPath(g, ring, [0, 1, 0], Object.assign({ name: 'hatch ring', closed: true }, LO));
  if (o.merge !== false) { mergeByMaterial(g); }
  for (const hg of hinges) mergeByMaterial(hg);
  g.add(petals); mergeByMaterial(eggG); g.add(eggG);
  // v2: the egg's flare (own group, a transform only): scaled 0.2 when shut -> 1 wide open, so the egg reads brighter as the mouth opens
  const flare = new THREE.Group(); flare.position.set(0, H + 0.14, 0); glowCore(flare, [0, 0, 0], o.flare || [[0.36, C, 0.07], [0.16, '#f4ffd8', 0.1]], 'core', 0.2); g.add(flare);
  const F8 = meta.frames, setFrame = (k, raw) => { const p = (1 - Math.cos(2 * Math.PI * k / F8.n)) / 2; for (const hg of hinges) hg.rotation.z = -((o.shut ?? 0.2) + p * F8.openDeg * Math.PI / 180); flare.scale.setScalar(0.2 + 0.8 * p); eggG.position.y = p * (o.eggRise ?? 0.32); flare.position.y = H + 0.14 + eggG.position.y; g.updateMatrixWorld(true); };
  setFrame(o.frame ?? 0);
  const ud = g.userData, s0 = new THREE.Vector3(...hx[1], 0), s1 = new THREE.Vector3(...hx[2], 0), sa = new THREE.Vector3(hx[1][0], Y, hx[1][1]).lerp(new THREE.Vector3(hx[2][0], Y, hx[2][1]), 0.35), sb = new THREE.Vector3(hx[1][0], Y, hx[1][1]).lerp(new THREE.Vector3(hx[2][0], Y, hx[2][1]), 0.65);
  g.userData = { setFrame, movers: [petals, flare, eggG], anchors: { core: [0, H + 0.1, 0], spawn: [0, H + 0.2, 0], top: [0, H + 0.2, 0], base: [0, 0, 0] }, paths: ud.paths, lineW: { pt: PT, d: D }, color: C,
    samples: [['rim front edge', sa.toArray(), sb.toArray()]], thinnest: 0.12 };
  return g;
}
