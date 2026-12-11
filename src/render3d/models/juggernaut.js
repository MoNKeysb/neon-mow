// 推土机 juggernaut v2 (elite, mechanical; the mechanical template). v1: juggernaut_v1.js.
// Reference sheet #1 + 3d.md: two tracks, a big serrated blade in front, a turret at the back, elite ring.
// v2 (review + advice): lines in def.color #ff6a00 with a 0.28 white core (warm colours keep their hue); 28-36 line segments, half on the
// outline (track rims, blade top edge, tooth roots); blade 1.15 x the body width and >= 30% of the projected height, leaning back 29 deg;
// turret moved back and raised (front low, back high); the sloped front plate is dark; gold only on the hatch, turret band and track hubs.
import { THREE, mat, COLOR, glowPath, glowCore, edgeGlow, mergeByMaterial, screenFor, boxMats } from '../style-frozen.js';
import { pxOf, eliteRing, plate } from '../style-ext.js';

export const meta = { id: 'juggernaut', name: '推土机', tier: 'elite', dataSize: 1.5, size: 1.5, fit: 0.64, cls: 'mechanical', defColor: '#ff6a00', color: '#ff6a00', shape: 'square', preview: [110, 192], version: 2 };
meta.px = pxOf(meta);

export function build(o = {}) {
  const C = meta.color, g = new THREE.Group(); screenFor(meta);
  const T = '#98a0aa', side = mat.body('side', T, 0.6), top = mat.body('top', T, 0.6), deep = mat.body('deep', T, 0.6), paint = mat.body('side', o.paint ?? '#b89484', 0.5);
  const gold = mat.gold(COLOR.SHAFT, 0.45, 0, 0.6, 0.8), WH = o.white ?? 0.18, line = mat.line(C, o.lineK ?? 1.9, WH, 1.0), cap = mat.line(C, 1.2, 0.5, 1.0), PT = o.pt ?? 1.3, PB = PT * 0.86, D = 0.012;
  const add = (geo, m, p, r) => { const b = new THREE.Mesh(geo, m); if (p) b.position.set(...p); if (r) b.rotation.set(...r); g.add(b); return b; };
  const L = (pts, n, opt = {}) => glowPath(g, pts, n, Object.assign({ pt: PT, d: D, mat: line, fringe: 1.15 }, opt));
  const UP = [0, 1, 0];

  // ---- tracks: box + round ends, 9 treads; a glow rim around the top of each track (outline), every 2nd tread lit
  const TX = 0.8, TW = 0.42, z0 = -0.8, z1 = 0.5, tr = 0.27, ty = 0.3, yT = ty + tr;
  for (const s of [-1, 1]) { const x = s * TX;
    add(plate(TW, 2 * tr, z1 - z0), boxMats(side, top, deep), [x, ty, (z0 + z1) / 2]);
    for (const z of [z0, z1]) { add(new THREE.CylinderGeometry(tr, tr, TW, 10), [side, side, side], [x, ty, z], [0, 0, Math.PI / 2]);
      add(new THREE.CylinderGeometry(0.14, 0.14, 0.03, 8), gold, [x + s * (TW / 2 + 0.01), ty, z], [0, 0, Math.PI / 2]); } // hubs
    for (let k = 0; k < 9; k++) { const z = z0 + 0.08 + k * (z1 - z0 - 0.16) / 8; add(plate(TW - 0.06, 0.04, 0.08), top, [x, yT + 0.02, z]);
      if (k % 2 === 1 || o.allTreads) L([[x - 0.11, yT + 0.04, z], [x + 0.11, yT + 0.04, z]], UP, { name: `tread ${s} ${k}` }); }
    L([[x - TW / 2 + 0.025, yT + 0.002, z0 - 0.06], [x - TW / 2 + 0.025, yT + 0.002, z1 + 0.06], [x + TW / 2 - 0.025, yT + 0.002, z1 + 0.06], [x + TW / 2 - 0.025, yT + 0.002, z0 - 0.06]], UP, { name: 'track rim ' + s, closed: true }); }

  // ---- hull between the tracks (dark deck), sloped dark front plate with the furnace lamp
  const HW = 1.1, hy0 = 0.22, hy1 = 0.86, hz0 = -0.85, hz1 = 0.3;
  add(plate(HW, hy1 - hy0, hz1 - hz0), boxMats(side, deep, deep), [0, (hy0 + hy1) / 2, (hz0 + hz1) / 2]); // dark deck (the bright panel of v1)
  const gN = new THREE.Vector3(0, 0.3, 0.42).normalize(); // front plate: from (y 0.86, z 0.30) down to (y 0.44, z 0.60)
  add(plate(HW, Math.hypot(0.42, 0.3), 0.08), deep, new THREE.Vector3(0, 0.65, 0.45).addScaledVector(gN, -0.04).toArray(), [-Math.atan2(0.3, 0.42), 0, 0]);
  const lampP = new THREE.Vector3(0, 0.65, 0.45).addScaledVector(gN, 0.02);
  const bez = add(new THREE.TorusGeometry(0.19, 0.035, 4, 16), gold, lampP.toArray()); bez.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), gN);
  const lens = add(new THREE.CircleGeometry(0.17, 16), line); lens.position.copy(lampP).addScaledVector(gN, -0.005); lens.quaternion.copy(bez.quaternion); lens.userData.glow = true; lens.userData.part = 'lamp';
  glowCore(g, lampP.clone().addScaledVector(gN, 0.03).toArray(), o.lamp || [[0.3, C, 0.1], [0.17, '#ff8a3a', 0.12], [0.08, '#ffd0a8', 0.14]], 'core', 0.05);

  // deck: two edge lines along the hull top (outline between hull and tracks) + 3 glowing vent slots behind the turret
  for (const x of [-0.3, -0.1, 0.1, 0.3]) { const v = add(plate(0.12, 0.02, 0.26), line, [x, hy1 + 0.01, hz0 + 0.17]); v.userData.glow = true; v.userData.part = 'visor'; }
  // ---- turret: at the back, raised; gold band and hatch; visor slit; glow on the front edges of its top (edgeGlow = outline)
  const ry0 = hy1, ry1 = hy1 + 0.68, rz = -0.48, rr = 0.42;
  const tur = add(new THREE.CylinderGeometry(rr * 0.88, rr, ry1 - ry0, 8), [side, top, deep], [0, (ry0 + ry1) / 2, rz], [0, Math.PI / 8, 0]);
  add(new THREE.CylinderGeometry(rr * 0.97, rr * 0.99, 0.12, 8), gold, [0, ry0 + 0.16, rz], [0, Math.PI / 8, 0]);
  add(new THREE.CylinderGeometry(0.24, 0.26, 0.05, 8), gold, [0, ry1 + 0.025, rz], [0, Math.PI / 8, 0]);
  add(new THREE.SphereGeometry(0.2, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2), top, [0, ry1 + 0.05, rz], [0, Math.PI / 8, 0]).scale.set(1, 0.6, 1);
  const vz = rz + rr * 0.93 * Math.cos(Math.PI / 8) + 0.012, vy = ry0 + 0.42;
  L([[-0.14, vy, vz], [0.14, vy, vz]], [0, 0.1, 1], { name: 'visor' });
  g.updateMatrixWorld(true);
  edgeGlow(g, tur, 30, (a, b) => a.y > ry1 - 0.01 && b.y > ry1 - 0.01 && a.z + b.z > 2 * rz, { pt: PT, d: D, mat: line, fringe: 1.15, name: 'turret top edge' });
  edgeGlow(g, tur, 30, (a, b) => Math.abs(a.y - b.y) > 0.3 && a.z > rz + 0.3 && b.z > rz + 0.3, { pt: PT, d: D, mat: line, fringe: 1.15, name: 'turret front edge' });

  // ---- blade: 1.15 x body width, leaning back; painted upper band, grey lower part; outline lines on its top edge and tooth roots,
  //      three V marks on the face; 7 teeth with lit tips
  const BW = 2.34, bz = 0.98, BH = 0.8, tilt = o.tilt ?? 0.5, bc = new THREE.Vector3(0, 0.04 + Math.cos(tilt) * BH / 2, bz);
  const bU = new THREE.Vector3(0, Math.cos(tilt), -Math.sin(tilt)), bN = new THREE.Vector3(0, Math.sin(tilt), Math.cos(tilt));
  const bp = (x, v, lift = 0.045) => bc.clone().addScaledVector(bU, v).addScaledVector(bN, lift).setX(x);
  const pb = (v0, v1, m) => add(plate(BW, v1 - v0, 0.08), m, bc.clone().addScaledVector(bU, (v0 + v1) / 2).toArray(), [-tilt, 0, 0]);
  pb(-BH / 2, 0.1, deep); pb(0.1, BH / 2 - 0.07, paint); pb(BH / 2 - 0.07, BH / 2, gold); // gold lip on the blade's top edge
  L([bp(-BW / 2 + 0.03, BH / 2 - 0.1), bp(BW / 2 - 0.03, BH / 2 - 0.1)], bN.toArray(), { name: 'blade top', pt: PB });
  L([bp(-BW / 2 + 0.03, -BH / 2 + 0.15), bp(BW / 2 - 0.03, -BH / 2 + 0.15)], bN.toArray(), { name: 'tooth roots', pt: PB });
  for (const x of [-0.72, 0, 0.72]) L([bp(x - 0.2, 0.2), bp(x, -0.04), bp(x + 0.2, 0.2)], bN.toArray(), { name: 'blade V ' + x, pt: PB });
  for (let k = 0; k < 6; k++) { const x = -BW / 2 + 0.17 + (k + 0.5) * (BW - 0.34) / 6, v = add(plate(0.07, 0.2, 0.02), line, bc.clone().addScaledVector(bU, -0.06).addScaledVector(bN, 0.045).setX(x).toArray(), [-tilt, 0, 0]);
    v.userData.glow = true; v.userData.part = 'visor'; } // furnace slots between the teeth
  const bot = bc.clone().addScaledVector(bU, -BH / 2);
  for (let k = 0; k < 7; k++) { const x = -BW / 2 + 0.17 + k * (BW - 0.34) / 6, dir = new THREE.Vector3(0, -0.45, 0.89).normalize();
    const t = add(new THREE.ConeGeometry(0.12, 0.28, 4), deep); t.position.set(x, bot.y + 0.01, bot.z).addScaledVector(dir, 0.12); t.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir); t.rotateY(Math.PI / 4);
    const c = add(new THREE.OctahedronGeometry(0.045), cap); c.position.set(x, bot.y + 0.01, bot.z).addScaledVector(dir, 0.25); c.userData.glow = true; c.userData.part = 'dot'; }
  for (const s of [-1, 1]) add(plate(0.12, 0.12, 0.5), deep, [s * TX, 0.36, 0.74]);

  eliteRing(g, meta);
  if (o.merge !== false) mergeByMaterial(g);
  const ud = g.userData; g.userData = { anchors: { core: lampP.toArray(), top: [0, ry1 + 0.17, rz], base: [0, 0, 0] }, paths: ud.paths, lineW: { pt: PT, d: D }, color: C,
    samples: [ // v1.4 (fit 0.64): the blade-top sample dropped: at this size the lit blade top face runs into that line (3.4 pt read)
      ['tooth roots (horiz)', bp(-0.5, -BH / 2 + 0.15, 0.057).toArray(), bp(-0.3, -BH / 2 + 0.15, 0.057).toArray()],
      ['track rim (depth)', [-TX - TW / 2 + 0.025, yT + 0.014, -0.4], [-TX - TW / 2 + 0.025, yT + 0.014, -0.2]]],
    thinnest: 0.24 };
  return g;
}
