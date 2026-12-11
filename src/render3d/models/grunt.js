// 棱兵 grunt v2 (normal, crystal). v1: grunt_v1.js. v2: 2 line groups (front ridge, gem outline), core 1.3 pt, small core.
// 3d.md + sketch + 2D art: tall octahedral gem (a corner to the front: a diamond seen from above = def.shape),
// two dark tetrahedral shoulder spikes, a dark visor band with a white slit. One glow line: the front ridge (the 2D art's centre line).
// 54 deg: the gem is stretched (top 2.0 x radius) so on screen it is a tall diamond like the 2D one.
import { THREE, mat, glowPath, glowCore, edgeGlow, mergeByMaterial, screenFor } from '../style-frozen.js';
import { pxOf, ptAt, bipyramid, plate } from '../style-ext.js';

export const meta = { id: 'grunt', name: '棱兵', tier: 'normal', dataSize: 1, size: 1, fit: 0.9, cls: 'crystal', defColor: '#ff3fa4', color: '#ff3fa4', shape: 'diamond', preview: [80, 107], version: 2, lineSamplesCrystal: ['front ridge (lower)'] };
meta.px = pxOf(meta);

export function build(o = {}) {
  const C = meta.color, g = new THREE.Group(); screenFor(meta);
  const PT = ptAt(meta, o.pt ?? 1.2), D = 0.01, line = mat.line(C, 1.0, undefined, 1.0), slit = mat.line('#ffffff', 1.3, 0.8, 1.0);
  const T = '#98a0aa', side = mat.body('side', T, 0.6), deep = mat.body('deep', T, 0.6);
  const R = o.R ?? 0.46, hT = o.hT ?? 1.15, hB = o.hB ?? 0.85, y0 = 0.9;
  const gem = new THREE.Mesh(bipyramid(4, R, hT, hB, 0, 0), mat.crystal(o.glassC ?? '#d02c62', o.glassK ?? 0.8, o.glassA ?? 0.85, 1.0, 0.4, 0.6)); gem.position.y = y0; gem.userData.glow = true; gem.userData.part = 'crystal'; gem.renderOrder = 3; g.add(gem);
  // shoulder spikes (dark): tetrahedra pointing out and up from the left / right corners
  for (const s of [-1, 1]) { const sp = new THREE.Mesh(bipyramid(3, 0.1, 0.2, 0.05, 0, 0), side); sp.position.set(s * (R - 0.03), y0 + 0.14, 0); sp.rotation.set(0, 0, -s * 0.6); g.add(sp); }
  // visor: dark band across the two front-upper facets, white slit on it (faces up-forward: the camera sees it)
  const fl = new THREE.Vector3(-R, 0, 0), fr = new THREE.Vector3(R, 0, 0), fz = new THREE.Vector3(0, 0, R), top = new THREE.Vector3(0, hT, 0), vy = 0.3;
  const onEdge = (a, f) => a.clone().lerp(top, f).add(new THREE.Vector3(0, y0, 0)), nL = fz.clone().sub(fl).cross(top.clone().sub(fl)).normalize(), nR = fr.clone().sub(fz).cross(top.clone().sub(fz)).normalize();
  for (const [a, n] of [[fl, nL], [fr, nR]]) { const p0 = onEdge(a, vy), p1 = onEdge(fz, vy), mid = p0.clone().add(p1).multiplyScalar(0.5), band = new THREE.Mesh(plate(p0.distanceTo(p1) + 0.03, 0.13, 0.02), deep);
    band.position.copy(mid).addScaledVector(n, 0.012); band.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(p1.clone().sub(p0).normalize(), n.clone().cross(p1.clone().sub(p0).normalize()), n)); g.add(band);
    const sl = new THREE.Mesh(plate(p0.distanceTo(p1) * 0.7, 0.04, 0.02), slit); sl.position.copy(mid).addScaledVector(n, 0.024).add(new THREE.Vector3(0, 0.005, 0)); sl.quaternion.copy(band.quaternion); sl.userData.glow = true; sl.userData.part = 'visor'; g.add(sl); }
  // glow line on the front ridge, below the visor (from the front corner up to the visor) and the lower ridge to the bottom point
  const ridge = [fz.clone().lerp(new THREE.Vector3(0, -hB, 0), 0.75), fz.clone(), fz.clone().lerp(top, vy - 0.1)].map(p => p.add(new THREE.Vector3(0, y0, 0)));
  glowPath(g, ridge, (i, p) => new THREE.Vector3(0, 0, 1), { pt: PT, d: D, off: 0.005, mat: line, fringe: 1.15, name: 'front ridge' });
  // v2 lines: 2nd group = the gem's left / right outline (the 4 edges through the side corners), 3rd group = the shoulder spikes' upper edges
  g.updateMatrixWorld(true); const LO = { pt: PT, d: D, off: 0.005, mat: line, fringe: 1.15 };
  // gem outline as dashes (left / right upper edges, 2 dashes each) + the two front equator edges; Y = y0 lift
  const Y = v => v.clone().add(new THREE.Vector3(0, y0, 0)), dash = (a, b, f0, f1, n, name) => glowPath(g, [Y(a.clone().lerp(b, f0)), Y(a.clone().lerp(b, f1))], n, Object.assign({ name }, LO));
  for (const [c, sx] of [[fl, -1], [fr, 1]]) { const n = [sx * 0.8, 0.45, 0.4]; dash(c, top, 0.08, 0.34, n, 'outline a ' + sx); dash(c, top, 0.56, 0.8, n, 'outline b ' + sx); dash(c, fz, 0.2, 0.7, [sx * 0.5, 0.1, 0.86], 'equator ' + sx); }
  glowPath(g, [fz.clone().lerp(top, vy + 0.12).add(new THREE.Vector3(0, y0, 0)), top.clone().add(new THREE.Vector3(0, y0 - 0.03, 0))], [0, 0.5, 0.87], Object.assign({ name: 'front ridge (upper)' }, LO));
  glowCore(g, [0, y0 + 0.05, 0.05], o.core || [[0.32, C, 0.06], [0.2, '#ffd0e8', 0.12], [0.16, '#ffffff', 0.22]], 'core', 0.45);
  if (o.merge !== false) mergeByMaterial(g);
  const ud = g.userData;
  g.userData = { anchors: { core: onEdge(fz, vy).toArray(), top: [0, y0 + hT, 0], base: [0, 0, 0] }, paths: ud.paths, lineW: { pt: PT, d: D }, color: C,
    samples: [['front ridge (lower)', ridge[0].clone().lerp(ridge[1], 0.3).toArray(), ridge[0].clone().lerp(ridge[1], 0.7).toArray()]], thinnest: 0.2 };
  return g;
}
