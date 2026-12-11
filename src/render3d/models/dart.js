// 迅影 dart v1 (normal, mechanical). 3d.md: extruded arrow (sketch dart, bevel 0.03), nose to the player; 2 afterimages stay a 2D overlay.
// 2D art (enemy-art.js D.dart): arrow [0,33] [27,-15] [9,-5] [0,-21] [-9,-5] [-27,-15], a light centre line, two short wing slashes, core at y 6.
// 3D: a low gunmetal arrow plate (x = x2D/30, z = y2D/30) with a raised spine wedge; lines: the arrow outline (main colour), the spine (light),
// the two wing slashes. Static (the 2D afterimages carry the speed).
import { THREE, mat, glowPath, glowCore, mergeByMaterial, screenFor } from '../style-frozen.js';
import { pxOf, ptAt } from '../style-ext.js';
import { prismXZ } from './_b4.js';

export const meta = { id: 'dart', name: '迅影', tier: 'normal', dataSize: 0.8, size: 0.8, fit: 0.51, cls: 'mechanical', defColor: '#ffe14d', color: '#ffe14d', shape: 'triangle', preview: [64, 85], version: 1 };
meta.px = pxOf(meta);

export function build(o = {}) {
  const C = meta.color, g = new THREE.Group(); screenFor(meta);
  const PT = ptAt(meta, o.pt ?? 1.0), D = 0.01, line = mat.line(C, o.lineK ?? 0.92, o.white ?? 0.05, 1.0), light = mat.line('#fff4c0', 1.1, 0.5, 1.0);
  const T = '#93a39a', MT = o.metal ?? 0.9, side = mat.body('side', T, MT), top = mat.body('top', T, MT), deep = mat.body('deep', T, MT);
  const k = 1 / 30, P2 = [[0, 33], [27, -15], [9, -5], [0, -21], [-9, -5], [-27, -15]].map(([x, y]) => [x * k, y * k]);
  const y0 = o.y0 ?? 0.1, y1 = y0 + (o.th ?? 0.16);
  const plateM = new THREE.Mesh(prismXZ(P2, y0, y1, 0.03), [o.topTone === 'top' ? top : o.topTone === 'deep' ? deep : side, o.rimTone === 'side' ? side : top]); g.add(plateM);
  // under-belly: a dark kite under the plate, filling the tail notch seen from above (reads as the hull under the wings)
  const P3 = o.belly ?? [[0, 0.85], [0.8, -0.47], [0, -0.64], [-0.8, -0.47]]; { const bm = o.bellyPaint !== true ? deep : mat.body('side', o.bellyTint ?? '#a08a3c', 0.6); g.add(new THREE.Mesh(prismXZ(P3, 0.0, y0 + 0.02, 0.02), [bm, bm])); }
  // spine wedge on top: a long low diamond, tilted faces
  const sp = [[0, 0.95], [0.16, 0.12], [0, -0.55], [-0.16, 0.12]], spH = o.spH ?? 0.09, spG = new THREE.BufferGeometry(), apex = [[0, y1 + spH, 0.75], [0, y1 + spH, -0.4]];
  { const v = [], A = (p) => v.push(p[0], p[1], p[2]), b = sp.map(([x, z]) => [x, y1, z]), tri = (a, c, d) => { A(a); A(c); A(d); };
    tri(b[0], b[1], apex[0]); tri(b[1], apex[1], apex[0]); tri(b[1], b[2], apex[1]); tri(b[3], b[0], apex[0]); tri(b[3], apex[0], apex[1]); tri(b[2], b[3], apex[1]);
    spG.setAttribute('position', new THREE.Float32BufferAttribute(v, 3)); spG.setAttribute('uv', new THREE.Float32BufferAttribute(v.map((x, i) => i % 3 === 1 ? null : x).filter(x => x !== null).map(x => x * 1.6), 2)); spG.computeVertexNormals(); }
  g.add(new THREE.Mesh(spG, side));
  const LO = { pt: PT, d: D, off: 0.004, mat: line, fringe: 1.15 }, up = [0, 1, 0], Y = y1 + 0.001, at = (x, z) => new THREE.Vector3(x, Y, z), ins = o.ins ?? 0.05;
  // outline (main colour), dashed (line area: the far size is small): each leading edge 2 dashes, a short dash on each wing's trailing edge
  // v2 (final review 12-11, issue 5): the leading-edge dashes lengthened to one small gap each (a near-solid V); a fully solid V at 1.4 pt was tried
  // (dart_solidV_try.js): line area 0.249 against the normal cap 0.129 at size 0.9, hot 0.29 - not kept
  const inset = ([x, z], cx = 0, cz = 0.0) => { const dx = cx - x, dz = cz - z, l = Math.hypot(dx, dz); return at(x + dx / l * ins, z + dz / l * ins); };
  const nose = inset(P2[0], 0, 0.3), F = o.dash ?? [[0.05, 0.46], [0.54, 0.95]], DT = o.dashT ?? [0.08, 0.42];
  for (const s of [-1, 1]) { const w = inset([s * 27 * k, -15 * k]), n = inset([s * 9 * k, -5 * k], 0, 0.3);
    F.forEach(([f0, f1], i) => glowPath(g, [nose.clone().lerp(w, f0), nose.clone().lerp(w, f1)], up, Object.assign({ name: 'leading ' + s + ' ' + i }, LO)));
    glowPath(g, [w.clone().lerp(n, DT[0]), w.clone().lerp(n, DT[1])], up, Object.assign({ name: 'trailing ' + s }, LO)); }
  // spine (light) along the wedge's ridge
  const ridge = [new THREE.Vector3(0, y1 + spH + 0.004, o.sp0 ?? 0.0), new THREE.Vector3(0, y1 + spH + 0.004, o.sp1 ?? 0.4)];
  glowPath(g, ridge, up, { pt: PT, d: D, mat: light, fringe: 1.15, name: 'spine' });
  // wing slashes (2D [-13,-7] -> [-4,9]), shortened
  for (const s of [-1, 1]) glowPath(g, [at(s * 11.5 * k, -4 * k), at(s * 8 * k, 2.5 * k)], up, Object.assign({ name: 'slash ' + s }, LO));
  // thrusters: two lit vents on the tail, either side of the notch (glow without line area: part 'lamp')
  const ventM = mat.line(C, o.ventK ?? 1.2, 0.25, 1.0);
  for (const s of [-1, 1]) { const vg = new THREE.Mesh(prismXZ([[s * 0.22, -0.26], [s * 0.6, -0.42], [s * 0.56, -0.47], [s * 0.2, -0.33]], y1 - 0.02, y1 + 0.012, 0), ventM); vg.userData.glow = true; vg.userData.part = 'lamp'; g.add(vg); }
  glowCore(g, [0, y1 + 0.08, 0.2], o.core || [[o.haloR ?? 0.6, C, o.haloK ?? 0.04], [0.34, C, 0.06], [0.16, '#fff4c8', 0.11], [0.06, '#ffffff', 0.17]] /* v2: brighter heart (white kept: hot) */, 'core', 0.3);
  if (o.merge !== false) mergeByMaterial(g);
  const ud = g.userData;
  g.userData = { anchors: { core: [0, y1, 0.2], nose: [0, y1, 1.1], top: [0, y1 + spH, 0], base: [0, 0, 0] }, paths: ud.paths, lineW: { pt: PT, d: D }, color: C,
    samples: [['leading (right, outer dash)', nose.clone().lerp(inset(P2[1]), 0.62).toArray(), nose.clone().lerp(inset(P2[1]), 0.78).toArray()]], thinnest: 0.15 };
  return g;
}
