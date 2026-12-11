// 爆裂虫 volatile v1 (normal, mechanical). 3d.md: a glowing icosahedral core (r 0.26) + 12 conical spikes; the slow spike turn is dropped.
// 2D art (D.volatile): a spiked mine - a round shell with a hazard-striped ring (yellow / dark), a white-hot core, 8 spikes.
// 3D: a dark squat shell, a hazard band (12 blocks, yellow lamps between dark ones) round its waist, an orange crystal core on top, 8 waist spikes
// (main-colour ridge line each) + 4 upper spikes. 8 frames: the pulse - the spikes push out and pull back, the core swells (it is about to burst).
import { THREE, mat, glowPath, glowCore, mergeByMaterial, screenFor } from '../style-frozen.js';
import { pxOf, ptAt } from '../style-ext.js';

export const meta = { id: 'volatile', name: '爆裂虫', tier: 'normal', dataSize: 0.9, size: 0.9, fit: 0.69, cls: 'mechanical', defColor: '#ff7a1a', color: '#ff7a1a', shape: 'star', preview: [72, 96], version: 1,
  frames: { n: 8, what: '脉动：尖刺向外顶出再收回，核心胀大', push: 0.16, swell: 0.2 } };
meta.px = pxOf(meta);

export function build(o = {}) {
  const C = meta.color, g = new THREE.Group(); screenFor(meta);
  const PT = ptAt(meta, o.pt ?? 0.92), D = 0.01, line = mat.line(C, o.lineK ?? 1.4, o.white ?? 0.15, 1.0), hz = mat.line('#ffd84a', o.hzK ?? 0.8, 0.1, 1.0);
  const T = '#93a39a', MT = o.metal ?? 0.7, side = mat.body('side', T, MT), top = mat.body('top', T, MT), deep = mat.body('deep', T, MT);
  const RS = o.RS ?? 0.5, yW = o.yW ?? 0.3; // shell radius, waist height
  // shell: lower half sphere (squashed) + a shallow upper dome
  const lower = new THREE.Mesh(new THREE.SphereGeometry(RS, 12, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), deep); lower.scale.y = 0.6; lower.position.y = yW; g.add(lower);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(RS * 0.92, 12, 3, 0, Math.PI * 2, 0, Math.PI / 2), side); dome.scale.y = 0.42; dome.position.y = yW + 0.05; g.add(dome);
  // hazard band: 12 blocks round the waist, yellow lamps / dark
  for (let i = 0; i < 12; i++) { const a = (i + 0.5) * Math.PI / 6, b = new THREE.Mesh(new THREE.CylinderGeometry(RS + 0.03, RS + 0.03, 0.1, 2, 1, true, a - Math.PI / 12, Math.PI / 6), i % 2 ? hz : top);
    b.position.y = yW; if (i % 2) { b.userData.glow = true; b.userData.part = 'lamp'; } g.add(b); }
  // core: orange crystal icosahedron on top + white-hot glow (swells with the pulse)
  const coreG = new THREE.Group(); coreG.position.y = yW + 0.2; g.add(coreG);
  const ico = new THREE.Mesh(new THREE.IcosahedronGeometry(o.RC ?? 0.26, 0), mat.crystal(o.glassC ?? '#d8601c', o.glassK ?? 0.3, 0.9, 1.0, 0.3, 0.4)); ico.userData.glow = true; ico.userData.part = 'crystal'; ico.renderOrder = 3; coreG.add(ico);
  glowCore(coreG, [0, 0.05, 0], o.core || [[0.32, C, 0.05], [0.14, '#ffc080', 0.1], [0.14, '#ffffff', 0.46]], 'core', 0.3);
  // spikes (movers): 8 at the waist (ridge line each), 4 upper ones between them, all pushed out along their axis by the pulse
  const spikes = new THREE.Group(); g.add(spikes); const axes = [], LO = { pt: PT, d: D, mat: line, fringe: 1.15 }, sGeo = new THREE.ConeGeometry(o.sr ?? 0.11, o.sl ?? 0.36, 4, 1);
  const addSpike = (az, el, len, withLine, i) => { const dir = new THREE.Vector3(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az)), base = new THREE.Vector3(0, yW, 0).addScaledVector(dir, RS * 0.9);
    const s = new THREE.Group(); s.position.copy(base); s.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); spikes.add(s); axes.push({ s, dir, base });
    const m = new THREE.Mesh(sGeo, o.spikeTone === 'top' ? top : side); m.position.y = len / 2; m.rotation.y = Math.PI / 4; s.add(m);
    if (withLine) { const r = (o.sr ?? 0.11) * Math.SQRT1_2, up = new THREE.Vector3(0, 0, 1); // local +z = the ridge facing up (dir x side)
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir), upW = new THREE.Vector3(0, 1, 0).sub(dir.clone().multiplyScalar(dir.y)).normalize().applyQuaternion(q.clone().invert());
      const ridge0 = upW.clone().multiplyScalar(r * 0.85).setY(len * (o.l0 ?? 0.3)), ridge1 = upW.clone().multiplyScalar(r * 0.18).setY(len * 0.8);
      glowPath(s, [ridge0, ridge1], upW.clone().add(new THREE.Vector3(0, r / len, 0)).normalize(), Object.assign({ name: 'spike ' + i }, LO)); } };
  for (let i = 0; i < 8; i++) addSpike((i + 0.5) * Math.PI / 4, o.el ?? 0.12, o.sl ?? 0.36, (o.lined ?? [0, 1, 2, 3, 4, 5, 6, 7]).includes(i), i); // lines on the 4 spikes that face the camera's sides
  for (let i = 0; i < 4; i++) addSpike(i * Math.PI / 2 + Math.PI / 4 + Math.PI / 8, 0.85, (o.sl ?? 0.36) * 0.8, false, 8 + i);
  // outline (main colour): the hazard band's top edge round the waist (the shell's silhouette); only the front 3/4 (the back is hidden)
  const ringR = RS + 0.035, ring = [], A0 = o.ringA ?? 2.2; for (let i = 0; i <= 40; i++) { const a = -A0 + i / 40 * 2 * A0; ring.push(new THREE.Vector3(Math.sin(a) * ringR, yW + 0.052, Math.cos(a) * ringR)); }
  glowPath(g, ring, (i, p) => new THREE.Vector3(p.x, 0.4, p.z).normalize(), Object.assign({ name: 'waist outline' }, LO));
  if (o.merge !== false) { g.remove(spikes); g.remove(coreG); for (const a of axes) mergeByMaterial(a.s); mergeByMaterial(coreG); mergeByMaterial(g); g.add(spikes); g.add(coreG); } // movers merged on their own, never into the body
  // paths of the movers in model space (frame 0)
  g.updateMatrixWorld(true); const paths = [];
  for (const a of axes) for (const q of (a.s.userData.paths || [])) paths.push(Object.assign({}, q, { pts: q.pts.map(p => new THREE.Vector3(...p).applyMatrix4(a.s.matrixWorld).toArray()), n: q.n.map(n => new THREE.Vector3(...n).transformDirection(a.s.matrixWorld).toArray()) }));
  const F = meta.frames, setFrame = (k, raw) => { const p = (1 - Math.cos(2 * Math.PI * k / F.n)) / 2; for (const a of axes) a.s.position.copy(a.base).addScaledVector(a.dir, F.push * p); coreG.scale.setScalar(1 + F.swell * p); g.updateMatrixWorld(true); };
  setFrame(o.frame ?? 0);
  const ud = g.userData, s0 = paths.find(p => p.name === 'spike 0' || p.name === 'spike 7');
  g.userData = { setFrame, movers: [spikes, coreG], anchors: { core: [0, yW + 0.2, 0], top: [0, yW + 0.5, 0], base: [0, 0, 0] }, paths: [...(ud.paths || []), ...paths], lineW: { pt: PT, d: D }, color: C,
    samples: [['waist outline (over a dark band block, -45 deg)', ring[12].toArray(), ring[14].toArray()]], thinnest: 0.1 };
  return g;
}
