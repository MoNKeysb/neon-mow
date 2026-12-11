// 光点 mote v2 (normal, crystal; the smallest). v1: mote_v1.js. v2: 4 orbit arcs (they are the silhouette line), main colour with a 0.3 white core
// (not white-hot), core 1.2-1.3 pt.
// v2b (review 3, 12-11): exception 4 (hot 0.16) refused -> the orbit arcs' white mix 0.2 -> 0.13 (more main colour), hot back under 0.15
// 3d.md + sketch: icosahedral glass ball, white-hot core, tilted orbit ring. 2D art: the ring is
// three arcs with a light dot at the head of each; kept as the one glow line (normal enemies: 1-2 short lines). Floats; no dark part (advisor exempts it).
import { THREE, mat, glowPath, glowCore, mergeByMaterial, screenFor } from '../style-frozen.js';
import { pxOf, ptAt } from '../style-ext.js';

export const meta = { id: 'mote', name: '光点', tier: 'normal', dataSize: 0.8, size: 0.8, fit: 0.66, cls: 'crystal', defColor: '#a8b8ff', color: '#a8b8ff', shape: 'circle', preview: [64, 85] };
meta.px = pxOf(meta);

export function build(o = {}) {
  const C = meta.color, g = new THREE.Group(); screenFor(meta);
  const PT = ptAt(meta, o.pt ?? 1.15), D = 0.01, line = mat.line(C, o.lineK ?? 0.85, o.white ?? 0.13, 1.0), dotM = mat.line('#e8ecff', 1.0, 0.35, 1.0);
  const y0 = 0.45, ball = new THREE.Mesh(new THREE.IcosahedronGeometry(0.38, 1), mat.crystal(o.glassC ?? '#3a48a0', o.glassK ?? 0.12, o.glassA ?? 0.8, 1.0, 0.45, 0.4));
  ball.position.y = y0; ball.userData.glow = true; ball.userData.part = 'crystal'; ball.renderOrder = 3; g.add(ball);
  glowCore(g, [0, y0, 0], o.core || [[0.22, C, 0.05], [0.11, '#d8deff', 0.08], [0.045, '#ffffff', 0.12]], 'core', 0.3);
  // orbit (a ribbon facing the game camera, 54 deg: full width all round): radius 0.46 around the ball, tilted 20 deg (front side down, towards the camera); three arcs of 75 deg, a dot at the head of each
  const tilt = o.tilt ?? 0.35, Rr = o.Rr ?? 0.5, ax = new THREE.Vector3(0, Math.cos(tilt), Math.sin(tilt)), u = new THREE.Vector3(1, 0, 0), w = ax.clone().cross(u).normalize();
  const at = a => new THREE.Vector3(0, y0, 0).addScaledVector(u, Math.cos(a) * Rr).addScaledVector(w, Math.sin(a) * Rr);
  for (let k = 0; k < 4; k++) { const a0 = 0.3 + k * Math.PI / 2, pts = []; for (let i = 0; i <= 8; i++) pts.push(at(a0 + i / 8 * (o.arc ?? 0.98)));
    glowPath(g, pts, [0, Math.sin(0.94), Math.cos(0.94)], { pt: PT, d: D, mat: line, fringe: 1.15, name: 'orbit ' + k });
    const dot = new THREE.Mesh(new THREE.IcosahedronGeometry(o.dotR ?? 0.055, 0), dotM); dot.position.copy(at(a0 - 0.12)); dot.userData.glow = true; dot.userData.part = 'dot'; g.add(dot); }
  if (o.merge !== false) mergeByMaterial(g);
  const ud = g.userData, s0 = at(0.3 + Math.PI / 2 + 0.3), s1 = at(0.3 + Math.PI / 2 + 0.5);
  g.userData = { anchors: { core: [0, y0, 0], top: [0, y0 + 0.3, 0], base: [0, 0, 0] }, paths: ud.paths, lineW: { pt: PT, d: D }, color: C,
    samples: [['orbit front', s0.toArray(), s1.toArray()]], thinnest: 0.1 };
  return g;
}
