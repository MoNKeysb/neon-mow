// 棱镜术士 prism_mage v2 (elite, crystal; the crystal template). v1: prism_mage_v1.js. v2: crystal built like the queen's egg (glass over a dark
// inner body, white-hot core, bright front edges), 5 bigger blades on the star points, pentagram lines on the plinth, 6 dots, no black claws.
// Reference sheet #2 + 3d.md: tall floating crystal (glass), blades around it, a ring of small light dots, elite ring.
// Star (def.shape): 5 blades stand at the points of a pentagon, on a dark 5-sided plinth with 5 claws (the dark part a crystal model needs).
// 54 deg rules: the crystal is stretched (x1.4) and floats; front blades are lower than the back ones; blade tips stay >= 2.5 pt wide.
import { THREE, mat, COLOR, glowPath, glowCore, edgeGlow, mergeByMaterial, screenFor, boxMats } from '../style-frozen.js';
import { pxOf, eliteRing, bipyramid, plate } from '../style-ext.js';

export const meta = { id: 'prism_mage', name: '棱镜术士', tier: 'elite', dataSize: 1.4, size: 1.4, fit: 0.72, cls: 'crystal', defColor: '#00ffd5', color: '#00ffd5', shape: 'star', preview: [110, 188], version: 2 };
meta.px = pxOf(meta);

export function build(o = {}) {
  const C = meta.color, g = new THREE.Group(); screenFor(meta);
  const T = '#98a0aa', side = mat.body('side', T, 0.6), top = mat.body('top', T, 0.6), deep = mat.body('deep', T, 0.6);
  const gold = mat.gold(COLOR.SHAFT, 0.35, 0, 0.6, 1.3), line = mat.line(C, o.lineK ?? 0.45, o.white ?? 0.3, 1.0), PT = o.pt ?? 1.2, D = 0.012;
  const glass = mat.crystal(o.glassC ?? '#0a4f48', o.glassK ?? 0.03, o.glassA ?? 0.7, o.glassH ?? 0.5, 0.5, 0.4), blade = mat.crystal(o.bladeC ?? '#1d7f73', o.bladeK ?? 0.05, 0.95, 0.4, 0.4, 0.6);
  const add = (geo, m, p, r) => { const b = new THREE.Mesh(geo, m); if (p) b.position.set(...p); if (r) b.rotation.set(...r); g.add(b); return b; };
  const pent = (r, y, ph = 0) => Array.from({ length: 5 }, (_, k) => { const a = ph + k * 2 * Math.PI / 5; return new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r); });
  const PH = Math.PI / 5; // a pentagon corner at the back, two corners at front-left / front-right (the front stays open)

  // ---- plinth: dark 5-sided drum, gold trim; on top a glowing pentagon + pentagram (def.shape: star) and 5 spokes out to the blades
  const py1 = 0.24, pr = 0.5;
  add(new THREE.CylinderGeometry(0.66, 0.74, py1, 5), [side, top, deep], [0, py1 / 2, 0], [0, PH, 0]);
  add(new THREE.CylinderGeometry(0.77, 0.77, 0.05, 5), gold, [0, 0.03, 0], [0, PH, 0]);
  const PL = (pts, opt) => glowPath(g, pts, [0, 1, 0], Object.assign({ pt: PT, d: D, mat: line, fringe: 1.15 }, opt)), Pc = pent(pr, py1 + 0.004, PH);
  PL(Pc, { closed: true, name: 'plinth pentagon' });
  PL([0, 2, 4, 1, 3].map(k => Pc[k]), { closed: true, name: 'plinth star' });
  for (let k = 0; k < 5; k++) { const a = PH + k * 2 * Math.PI / 5, out = 0.66 * Math.cos(Math.PI / 5) - 0.03; PL([Pc[k].clone().multiplyScalar(1.08).setY(py1 + 0.004), new THREE.Vector3(Math.sin(a) * out / Math.cos(Math.PI / 5), py1 + 0.004, Math.cos(a) * out / Math.cos(Math.PI / 5))], { name: 'spoke ' + k }); }

  // ---- crystal (like the queen's egg): glass shell over a dark inner body (so the facets differ and nothing behind shows through),
  //      white-hot core in the upper half, the front edges drawn as bright lines (the crystal's 'circuit')
  const cy = 1.42, R = 0.55, belt = 1.0, hT = 0.5, hB = 0.62, geo = bipyramid(6, R, hT, hB, belt, Math.PI / 6);
  const inner = add(bipyramid(6, R * 0.86, hT * 0.86, hB * 0.86, belt * 0.92, Math.PI / 6), deep, [0, cy, 0]);
  const cr = add(geo, glass, [0, cy, 0]); cr.userData.glow = true; cr.userData.part = 'crystal'; cr.renderOrder = 3;
  const coreY = cy + 0.18; glowCore(g, [0, coreY, 0], o.core || [[0.3, C, 0.08], [0.15, '#7dffe9', 0.14], [0.07, '#ffffff', 0.22]], 'core', 0.6);
  g.updateMatrixWorld(true);
  edgeGlow(g, cr, 20, (a, b) => a.z + b.z > -0.2, { pt: PT, d: D, off: 0.004, mat: line, fringe: 1.15, name: 'crystal edge' });

  // ---- 5 blades on the star points, point down, leaning out; front ones lower (theatre rule); >= 9 x 22 pt at 110 pt
  for (let k = 0; k < 5; k++) { const a = PH + k * 2 * Math.PI / 5, by = Math.cos(a) > 0.2 ? 0.95 : Math.cos(a) > -0.9 ? 1.25 : 0.45, rr = 1.08; // the back one sits low, hidden by the crystal
    const b = new THREE.Group(); b.position.set(Math.sin(a) * rr, by, Math.cos(a) * rr); b.rotation.set(0, a, 0); b.rotateX(0.18); g.add(b);
    const bl = new THREE.Mesh(bipyramid(4, 0.16, 0.08, 0.5, 0.62, 0), blade); bl.scale.set(1, 1, 0.35); bl.position.y = -0.14; bl.renderOrder = 4; bl.userData.glow = true; bl.userData.part = 'blade'; b.add(bl);
    const gd = new THREE.Mesh(plate(0.4, 0.07, 0.09), gold); gd.position.y = 0.26; b.add(gd);
    const gp = new THREE.Mesh(plate(0.08, 0.18, 0.08), deep); gp.position.y = 0.38; b.add(gp);
    const pm = new THREE.Mesh(new THREE.OctahedronGeometry(0.065), gold); pm.position.y = 0.51; b.add(pm);
    b.updateMatrixWorld(true); const W = v => new THREE.Vector3(...v).applyMatrix4(b.matrixWorld), nW = new THREE.Vector3(0, 0, 1).transformDirection(b.matrixWorld);
    if (Math.cos(a) > -0.9) glowPath(g, [W([0, 0.14, 0.062]), W([0, -0.5, 0.062])], [0, 0.81, 0.59], { pt: PT, d: D, mat: line, fringe: 1.15, name: 'blade ridge ' + k, n: [0, 0.81, 0.59] }); }

  // ---- 6 light dots around the crystal (3d.md: dotted halo), each >= 3 pt
  for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3 + Math.PI / 6, d = add(new THREE.IcosahedronGeometry(o.dotR ?? 0.06, 0), line, [Math.sin(a) * 0.86, 2.25 + Math.cos(a) * 0.06, Math.cos(a) * 0.86]); d.userData.glow = true; d.userData.part = 'dot'; }

  eliteRing(g, meta);
  if (o.merge !== false) mergeByMaterial(g);
  const ud = g.userData, P = pent(pr, py1 + 0.004 + D, PH);
  g.userData = { anchors: { core: [0, coreY, 0], top: [0, cy + belt / 2 + hT, 0], base: [0, 0, 0] }, paths: ud.paths, lineW: { pt: PT, d: D }, color: C,
    samples: [['plinth pentagon front (horiz)', P[4].clone().lerp(P[0], 0.15).toArray(), P[4].clone().lerp(P[0], 0.3).toArray()], ['plinth pentagon front-left', P[3].clone().lerp(P[4], 0.4).toArray(), P[3].clone().lerp(P[4], 0.6).toArray()]],
    thinnest: 0.32 }; // narrowest separate part: a blade's width (world units, before fit)
  return g;
}
