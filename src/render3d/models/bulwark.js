// 盾卫 bulwark v2 (normal, mechanical). v1: bulwark_v1.js. v2: emblem = vertical bar over a V (v1 read as a smiley), outline lines on the shield
// bottom and the body's shoulders, core 1.3 pt, brighter lines, fit 1.1 (opaque <= 40%).
// 3d.md + sketch + 2D art: square block body behind a curved tower shield that faces the player; a visor
// with two white slits; three rivets on the shield. Glow: the shield's top rim (one line) + the visor slits.
// 54 deg: the body is taller than the shield (front low, back high) so the visor shows above the shield rim.
import { THREE, mat, glowPath, edgeGlow, mergeByMaterial, screenFor, boxMats } from '../style-frozen.js';
import { pxOf, ptAt, plate } from '../style-ext.js';

export const meta = { id: 'bulwark', name: '盾卫', tier: 'normal', dataSize: 1, size: 1, fit: 0.83, cls: 'mechanical', defColor: '#4d7cff', color: '#4d7cff', shape: 'square', preview: [80, 107], version: 2 };
meta.px = pxOf(meta);

export function build(o = {}) {
  const C = meta.color, g = new THREE.Group(); screenFor(meta);
  const PT = ptAt(meta, o.pt ?? 1.15), D = 0.01, line = mat.line(C, o.lineK ?? 2.4, o.white ?? 0.12, 1.0), white = mat.line('#dfe9ff', 1.2, 0.8, 1.0);
  const T = '#98a0aa', side = mat.body('side', T, 0.6), top = mat.body('top', T, 0.6), deep = mat.body('deep', T, 0.6), paint = mat.body(o.shieldTone ?? 'top', o.paint ?? '#6f88c8', 0.7);
  const add = (geo, m, p, r) => { const b = new THREE.Mesh(geo, m); if (p) b.position.set(...p); if (r) b.rotation.set(...r); g.add(b); return b; };
  // body: chamfered block (8-sided prism with 4 wide faces), taller than the shield
  const by0 = 0.06, by1 = o.bodyH ?? 0.88, bz = -0.12;
  const body = add(new THREE.CylinderGeometry(0.4, 0.42, by1 - by0, 4), [side, top, deep], [0, (by0 + by1) / 2, bz], [0, Math.PI / 4, 0]);
  add(plate(0.5, 0.06, 0.5), top, [0, by1 + 0.03, bz]); add(plate(0.3, 0.03, 0.3), deep, [0, by1 + 0.07, bz - 0.02]); // hatch
  for (const x of [-0.08, 0, 0.08]) { const v = add(plate(0.05, 0.02, 0.24), mat.line(C, 1.6, 0.5, 1.0), [x, by1 + 0.09, bz - 0.02]); v.userData.glow = true; v.userData.part = 'visor'; } // v3: lit vents in the hatch (glow on the body, not just the shield)
  const sh = [-1, 1].map(s => add(plate(0.16, 0.2, 0.46), top, [s * 0.36, by1 - 0.14, bz], [0, 0, s * 0.35])); // shoulder plates
  // visor on the body front, above the shield: dark frame + two white slits
  const vz = bz + 0.42 * Math.SQRT1_2 * 1.0 + 0.012, vy = by1 - 0.2;
  add(plate(0.36, 0.17, 0.03), deep, [0, vy, vz]);
  { const sl = add(plate(0.32, 0.09, 0.02), mat.line(C, 1.6, 0.5, 1.0), [0, vy, vz + 0.02]); sl.userData.glow = true; sl.userData.part = 'visor'; } // v2: one bar, not two eye slits
  // tower shield: open cylinder arc, front at z ~0.36, lower than the body
  const sR = 0.66, sz = -0.3, sy0 = 0.05, sy1 = o.shieldH ?? 0.62, th = 0.88;
  add(new THREE.CylinderGeometry(sR, sR, sy1 - sy0, 14, 1, true, -th, 2 * th), paint, [0, (sy0 + sy1) / 2, sz]);
  add(new THREE.CylinderGeometry(sR - 0.04, sR - 0.04, sy1 - sy0, 14, 1, true, -th, 2 * th), deep, [0, (sy0 + sy1) / 2, sz]); // inner face (dark)
  // rim: glowing line along the top edge of the shield (lies on the rim, normal up)
  const rim = []; for (let i = 0; i <= 12; i++) { const a = -th + 0.04 + i / 12 * (2 * th - 0.08); rim.push(new THREE.Vector3(Math.sin(a) * (sR - 0.02), sy1 + 0.003, sz + Math.cos(a) * (sR - 0.02))); }
  const PF = PT * (o.frameK ?? 1.0); // shield frame 1.5 pt (coordinator 12-11)
  glowPath(g, rim, [0, 1, 0], { pt: PF, d: D, mat: line, fringe: 1.15, name: 'shield rim' });
  // v2 emblem (the v1 slits + arc + 3 dots read as a smiley): a vertical bar over a V (a down arrow: hold the line). Three stacked bars were
  // tried first: they cannot keep 3 x core spacing between the rim and the bottom line on a 0.57 high shield.
  const S_ = (a, y) => new THREE.Vector3(Math.sin(a) * (sR + 0.004), y, sz + Math.cos(a) * (sR + 0.004)), radial = (i, p) => new THREE.Vector3(p.x, 0, p.z - sz).normalize();
  const vbar = [S_(0, 0.52), S_(0, 0.36)], vee = [S_(-0.25, 0.43), S_(0, 0.24), S_(0.25, 0.43)];
  glowPath(g, vbar, radial, { pt: PT, d: D, mat: line, fringe: 1.15, name: 'emblem bar' }); glowPath(g, vee, radial, { pt: PT, d: D, mat: line, fringe: 1.15, name: 'emblem V' });
  // outline lines (main colour): the shield's bottom edge and the body's top edges (shoulder line)
  const low = []; for (let i = 0; i <= 12; i++) { const a = -th + 0.04 + i / 12 * (2 * th - 0.08); low.push(new THREE.Vector3(Math.sin(a) * (sR + 0.006), sy0 + 0.04, sz + Math.cos(a) * (sR + 0.006))); }
  glowPath(g, low, (i, p) => new THREE.Vector3(p.x, 0, p.z - sz).normalize(), { pt: PF, d: D, mat: line, fringe: 1.15, name: 'shield bottom' });
  for (const s of [-1, 1]) { const a = s * (th - 0.04), p = y => new THREE.Vector3(Math.sin(a) * (sR + 0.006), y, sz + Math.cos(a) * (sR + 0.006)); glowPath(g, [p(sy0 + 0.04), p(sy1 - 0.01)], new THREE.Vector3(Math.sin(a), 0, Math.cos(a)).toArray(), { pt: PF, d: D, mat: line, fringe: 1.15, name: 'shield side ' + s }); }
  g.updateMatrixWorld(true); // v3: the shoulder U line is gone (line area); the body outline below replaces it
  sh.forEach((m, i) => edgeGlow(g, m, 30, (a, b) => Math.abs(a.x + b.x) / 2 > 0.38 && (a.y + b.y) / 2 > by1 - 0.1 && Math.abs(a.z - b.z) > 0.3, { pt: PT, d: D, mat: line, fringe: 1.15, name: 'shoulder edge ' + i })); // outline on the shoulders (silhouette)
  // (v3 tried a line down the body's side corners: hidden behind the shoulders at 54 deg; the shoulder edges carry the outline)
  if (o.merge !== false) mergeByMaterial(g);
  const ud = g.userData;
  g.userData = { anchors: { core: [0, vy, vz], top: [0, by1 + 0.08, bz], base: [0, 0, 0] }, paths: ud.paths, lineW: { pt: PT, d: D }, color: C,
    samples: [['emblem bar (vertical)', vbar[0].clone().lerp(vbar[1], 0.3).toArray(), vbar[0].clone().lerp(vbar[1], 0.7).toArray()], ['shield rim (front)', rim[5].clone().setY(sy1 + 0.013).toArray(), rim[7].clone().setY(sy1 + 0.013).toArray()]], thinnest: 0.12 };
  return g;
}
