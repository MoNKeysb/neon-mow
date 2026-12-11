// 攻城巨像 siege_colossus (boss, mechanical). enemies.js: tier boss, size 2.0, shape square, color #ffb43a.
// Silhouette: the player's pick A (silhouette/models.js colossusA): a squat man-shape leaning forward, the ram is its left forearm, the other
// fist on the ground, 2 exhaust stacks on the back, box aspect about 0.92. Reference sheet (bottom left): rusty plates, amber furnace on the chest.
// 3d.md: trapezoid body, two piston legs, hex ram in front, amber furnace core on the chest, 2 exhaust stacks; 8 frames: the legs stamp in turn.
// Animation: each leg is its own group (never merged with the rest); build once, then model.userData.setFrame(k) only moves the legs.
// Lines (boss 40-70 segments) in def.color: chest outline, furnace grille, shoulder rims, ram face hexagon, leg pistons, visor, stack mouths.
import { THREE, mat, COLOR, glowPath, glowCore, mergeByMaterial, screenFor, boxUV } from '../style-frozen.js';
import { pxOf } from '../style-ext.js';

export const meta = { id: 'siege_colossus', name: '攻城巨像', tier: 'boss', dataSize: 2.0, size: 2.0, fit: 1.19, cls: 'mechanical', defColor: '#ffb43a', color: '#ffb43a', shape: 'square',
  preview: [110, 192], version: 2, frames: { n: 8, what: '两腿轮流重踩', lift: 0.5, sinkPt: 2.6, phase: 5, holds: [1, 5] }, narrowX: 0.9 };
// v2 (batch-2 review): fit 0.95 -> 1.19 (heightVs2D), the whole figure narrowed to 0.9 in x (arms in; box width ~ the 2D 91.5), the 8 frames a stamp:
// each leg rises 2 frames, holds 1, stamps down 1, stands 4; the other leg 4 frames later; on the stamp frame the body sinks 1 pt (far size).
// v3 (review 3, issue 5): lift 0.24 -> 0.5 (the lifted foot >= 3 pt at the far size, measured in pixels), body sink on the stamp 1 -> 2.6 pt; the two
// stand-still steps (frames 1 -> 2 and 5 -> 6, both feet down; phase 6 -> 5 so the loop seam 8 -> 1 is a settle step, not a stamp) are declared holds (meta.frames.holds), judged out of the seam check
meta.px = pxOf(meta);

const V3 = (...a) => new THREE.Vector3(...a);
function hexa(p) { // 8 points: 0-3 bottom, 4-7 top
  const F = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]], pos = [];
  const c = [0, 1, 2].map(k => p.reduce((a, q) => a + q[k], 0) / 8), sub = (a, b) => a.map((x, k) => x - b[k]);
  for (const f of F) for (let t of [[f[0], f[1], f[2]], [f[0], f[2], f[3]]]) { const a = sub(p[t[1]], p[t[0]]), b = sub(p[t[2]], p[t[0]]), n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], out = sub(p[t[0]], c);
    if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) t = [t[0], t[2], t[1]]; for (const i of t) pos.push(...p[i]); } // outward winding (FrontSide)
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return boxUV(g, 1.6); }
const fbox = (wb, db, wt, dt, h, dz = 0, dx = 0) => hexa([[-wb / 2, 0, db / 2], [wb / 2, 0, db / 2], [wb / 2, 0, -db / 2], [-wb / 2, 0, -db / 2],
  [-wt / 2 + dx, h, dt / 2 + dz], [wt / 2 + dx, h, dt / 2 + dz], [wt / 2 + dx, h, -dt / 2 + dz], [-wt / 2 + dx, h, -dt / 2 + dz]]);

export function build(o = {}) {
  const C = meta.color, g = new THREE.Group(), SC = screenFor(meta);
  const T = '#98a0aa', side = mat.body('side', T, 0.6), top = mat.body('top', T, 0.6), deep = mat.body('deep', T, 0.6), rust = mat.body('side', o.paint ?? '#b08a74', 0.5); // grey metal body (kit); rust paint only on the shoulder plates and the hump (paint <= 15%)
  const gold = mat.gold(COLOR.SHAFT, 0.45, 0, 0.6, 0.8), line = mat.line(C, o.lineK ?? 2.6, o.white ?? 0.3, 1.0), lamp = mat.line(C, 1.0, 0.12, 1.0), PT = o.pt ?? 1.3, D = 0.012;
  const add = (par, geo, m, p, r) => { const b = new THREE.Mesh(geo, m); if (p) b.position.set(...p); if (r) b.rotation.set(...r); par.add(b); b.updateMatrixWorld(true); return b; };
  const beam = (par, a, b, r, m, n = 6, rb) => { const A = V3(...a), B = V3(...b), geo = new THREE.CylinderGeometry(r, rb ?? r, A.distanceTo(B), n); const o2 = new THREE.Mesh(geo, m);
    o2.position.copy(A).add(B).multiplyScalar(0.5); o2.quaternion.setFromUnitVectors(V3(0, 1, 0), B.clone().sub(A).normalize()); par.add(o2); return o2; };
  const L = (par, pts, n, opt = {}) => glowPath(par, pts, n, Object.assign({ pt: PT, d: D, mat: line, fringe: 1.15 }, opt));
  const lit = (o2, part = 'visor') => { o2.userData.glow = true; o2.userData.part = part; return o2; };

  // ---- torso: inverted trapezoid, the top face slopes toward the camera (the chest); hump on the back
  const tv = [[-0.36, 0.72, 0.3], [0.36, 0.72, 0.3], [0.34, 0.8, -0.36], [-0.34, 0.8, -0.36], [-0.7, 1.3, 0.5], [0.7, 1.3, 0.5], [0.42, 1.95, -0.4], [-0.42, 1.95, -0.4]];
  add(g, hexa(tv), side);
  add(g, fbox(0.8, 0.45, 0.46, 0.24, 0.22, -0.05), rust, [0, 1.86, -0.3], [-36 * Math.PI / 180, 0, 0]);
  // chest plane: corners 4,5,6,7; inset outline (lines on the chest edge = the outline of the body seen from the game camera)
  const c4 = V3(...tv[4]), c5 = V3(...tv[5]), c6 = V3(...tv[6]), c7 = V3(...tv[7]), cN = c6.clone().sub(c5).cross(c4.clone().sub(c5)).normalize(); if (cN.y < 0) cN.negate();
  const cen = c4.clone().add(c5).add(c6).add(c7).multiplyScalar(0.25), ins = (p, k) => p.clone().lerp(cen, k);
  L(g, [ins(c4, 0.07), ins(c5, 0.07), ins(c6, 0.07), ins(c7, 0.07)], cN.toArray(), { name: 'chest outline', closed: true });
  // furnace on the chest: gold hex bezel, glowing lens, grille bars, white-hot core
  const fP = cen.clone().addScaledVector(c4.clone().add(c5).multiplyScalar(0.5).sub(cen), 0.05), fQ = new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), cN);
  const bez = add(g, new THREE.CylinderGeometry(0.33, 0.36, 0.08, 6), gold); bez.position.copy(fP).addScaledVector(cN, 0.02); bez.quaternion.copy(fQ);
  const lens = lit(add(g, new THREE.CylinderGeometry(0.25, 0.25, 0.04, 6), lamp), 'lamp'); lens.position.copy(fP).addScaledVector(cN, 0.05); lens.quaternion.copy(fQ);
  const fu = c5.clone().sub(c4).normalize(), fv = cN.clone().cross(fu).normalize(); // u = right, v = up the slope
  for (const k of [-1, 0, 1]) L(g, [fP.clone().addScaledVector(fu, -0.15).addScaledVector(fv, k * 0.135).addScaledVector(cN, 0.075), fP.clone().addScaledVector(fu, 0.15).addScaledVector(fv, k * 0.135).addScaledVector(cN, 0.075)], cN.toArray(), { name: 'grille ' + k, pt: PT * 0.8, fringe: 0 });
  glowCore(g, fP.clone().addScaledVector(cN, 0.1).toArray(), o.core || [[0.36, C, 0.1], [0.2, '#ffd08a', 0.12], [0.09, '#fff4d8', 0.16]], 'core', 0.05);

  // ---- head: small, low, in front under the furnace; visor slit
  add(g, fbox(0.42, 0.38, 0.32, 0.28, 0.26, 0.06), side, [0, 1.36, 0.5], [10 * Math.PI / 180, 0, 0]);
  L(g, [[-0.12, 1.52, 0.7], [0.12, 1.52, 0.7]], [0, 0.3, 1], { name: 'visor' });
  L(g, [[-0.13, 1.64, 0.52], [0.13, 1.64, 0.52]], [0, 1, 0.2], { name: 'head top', pt: PT * 0.97 });

  // ---- shoulders: wedges higher than the head; outer rim lines; gold trim bands
  for (const s of [-1, 1]) { const sh = add(g, fbox(0.5, 0.66, 0.34, 0.5, 0.42, 0.05, 0.08 * s), top, [0.86 * s, 1.32, 0.04], [0, 0, -16 * s * Math.PI / 180]);
    const P = (x, y, z) => V3(x, y, z).applyMatrix4(sh.matrixWorld);
    add(g, new THREE.BoxGeometry(0.52, 0.05, 0.68), gold, P(0, 0.02, 0).toArray(), [0, 0, -16 * s * Math.PI / 180]);
    const n = V3(0.35 * s, 0.75, 0.55).normalize().toArray();
    L(g, [P(-0.17 + 0.08 * s, 0.43, 0.3), P(0.17 + 0.08 * s, 0.43, 0.3)], n, { name: 'shoulder top front ' + s });
    L(g, [P(0.235 * s, 0.425, 0.22), P(0.235 * s, 0.425, -0.14)], V3(0.5 * s, 1, 0.1).normalize().toArray(), { name: 'shoulder top side ' + s, pt: PT });
    L(g, [P(-0.2 + 0.07 * s, 0.2, 0.336), P(0.2 + 0.07 * s, 0.2, 0.336)], [0, 0.1, 1], { name: 'shoulder plate ' + s, pt: PT * 0.94 }); // v2: more line (the bigger fit thinned the line share)
    L(g, [P(0.25 * s, 0.03, 0.34), P((0.17 + 0.0) * s + 0.08 * s * 0.5, 0.42, 0.3)], V3(0.6 * s, 0.2, 0.75).normalize().toArray(), { name: 'shoulder outer front ' + s }); }

  // ---- ram arm (screen left): upper arm, then the ram shaft, gold hoops, hex ram head with a lit face hexagon
  beam(g, [-0.95, 1.4, 0], [-1.22, 0.98, 0.2], 0.15, side);
  const rA = V3(-1.22, 1.0, 0.12), rB = V3(-1.18, 0.6, 1.02), ax = rB.clone().sub(rA).normalize();
  beam(g, rA.toArray(), rB.toArray(), 0.27, rust);
  beam(g, [-1.2, 0.8, 0.6], [-1.17, 0.6, 1.06], 0.4, deep);
  for (const f of [0.22, 0.48]) { const p = rA.clone().lerp(rB, f); beam(g, p.clone().addScaledVector(ax, -0.05).toArray(), p.clone().addScaledVector(ax, 0.05).toArray(), 0.32, gold); }
  { const hc = V3(-1.17, 0.6, 1.06), hx = V3(-1.2, 0.8, 0.6), hA = hc.clone().sub(hx).normalize(), q = new THREE.Quaternion().setFromUnitVectors(V3(0, 1, 0), hA);
    beam(g, hc.clone().addScaledVector(hA, -0.06).toArray(), hc.clone().addScaledVector(hA, 0.01).toArray(), 0.42, gold);
    add(g, new THREE.TorusGeometry(0.3, 0.035, 4, 6), gold, hc.clone().addScaledVector(hA, 0.015).toArray()).quaternion.setFromUnitVectors(V3(0, 0, 1), hA); // face rim (gold: a lit hexagon squashed by the 54 deg view sits too tight)
    const up = V3(0, 1, 0).addScaledVector(hA, -hA.y).normalize(); L(g, [hx.clone().addScaledVector(up, 0.4).addScaledVector(hA, 0.05), hc.clone().addScaledVector(up, 0.4).addScaledVector(hA, -0.08)], up.toArray(), { name: 'ram top' }); }
  // other arm: long, fist on the ground (gorilla stance); a piston line along the forearm
  beam(g, [0.95, 1.4, 0], [1.2, 0.92, 0.18], 0.14, side); beam(g, [1.2, 0.94, 0.18], [1.16, 0.36, 0.5], 0.13, side);
  // v3 (final review 12-11, issue 7): the fist on the ground is its own group and stays planted when the body sinks (like a standing foot)
  const fist = new THREE.Group(); fist.name = 'fist'; g.add(fist);
  add(fist, fbox(0.44, 0.44, 0.36, 0.36, 0.34), top, [1.16, 0.04, 0.52]);
  L(g, [[1.2, 0.86, 0.33], [1.17, 0.45, 0.63]], [0.2, 0.3, 1], { name: 'forearm piston', pt: PT });
  L(fist, [[1.0, 0.39, 0.71], [1.32, 0.39, 0.71]], [0, 0.4, 1], { name: 'fist knuckles', pt: PT });

  // ---- stacks: two, out and back; gold collars; glowing mouths (fx sparks start at anchors.stack)
  const mouths = [];
  for (const s of [-1, 1]) { beam(g, [0.24 * s, 1.78, -0.28], [0.42 * s, 2.72, -0.5], 0.11, side); beam(g, [0.405 * s, 2.58, -0.47], [0.425 * s, 2.74, -0.51], 0.15, gold);
    const m = V3(0.425 * s, 2.745, -0.51); mouths.push(m); lit(add(g, new THREE.CylinderGeometry(0.1, 0.1, 0.01, 8), lamp, m.toArray()), 'lamp'); }

  // ---- more outline lines (boss 40-70 segments): torso front belt, torso side edges, hump ridge, ram shaft pistons, stack seams, shoulder undersides
  { const f0 = V3(...tv[0]), f1 = V3(...tv[1]), fN = f1.clone().sub(f0).cross(c4.clone().sub(f0)).normalize(); if (fN.z < 0) fN.negate();
    const at = (u, v) => f0.clone().lerp(f1, u).lerp(c4.clone().lerp(c5, u), v).addScaledVector(fN, 0.004);
    L(g, [at(0.1, 0.55), at(0.9, 0.55)], fN.toArray(), { name: 'belt' });
    L(g, [at(0.5, 0.12), at(0.5, 0.45)], fN.toArray(), { name: 'front seam', pt: PT });
    for (const [a, b, c, nm] of [[0, 4, -1, 'flank L'], [1, 5, 1, 'flank R']]) { const A = V3(...tv[a]), B = V3(...tv[b]), n = V3(c, 0.3, 0.6).normalize(); L(g, [A.clone().lerp(B, 0.12), A.clone().lerp(B, 0.88)], n.toArray(), { name: nm, pt: PT }); } }
  for (const s of [-1, 1]) L(g, [[0.12 * s, 1.93, -0.16], [0.34 * s, 1.8, 0.02]], [0.2 * s, 1, 0.6], { name: 'hump edge ' + s, pt: PT });
  for (const s of [-1, 1]) L(g, [ins(s < 0 ? c4 : c5, 0.2), fP.clone().addScaledVector(fu, 0.36 * s).addScaledVector(fv, -0.2)], cN.toArray(), { name: 'chest corner ' + s, pt: PT });
  for (const s of [-1, 1]) { const off = V3(0, 1, 0).cross(ax).normalize().multiplyScalar(0.275 * s); L(g, [rA.clone().lerp(rB, 0.55).add(off), rA.clone().lerp(rB, 0.95).add(off)], off.clone().normalize().add(V3(0, 0.6, 0.6)).normalize().toArray(), { name: 'ram piston ' + s, pt: PT }); }
  for (const s of [-1, 1]) L(g, [[0.29 * s, 1.98, -0.2], [0.4 * s, 2.5, -0.33]], [0.1 * s, 0.3, 1], { name: 'stack seam ' + s, pt: PT * 0.97 });
  for (const s of [-1, 1]) {
    L(g, [[0.98 * s, 1.36, 0.13], [1.18 * s, 1.03, 0.3]], [0.4 * s, 0.4, 0.8], { name: 'upper arm ' + s, pt: PT * 0.97 });
    L(g, [[0.14 * s, 1.43, 0.71], [0.17 * s, 1.58, 0.66]], [0.3 * s, 0.3, 1], { name: 'head side ' + s, pt: PT * 0.8 });
  }
  L(fist, [[1.0, 0.39, 0.53], [1.0, 0.39, 0.7]], [-0.3, 1, 0.2], { name: 'fist top', pt: PT * 0.97 });
  // ---- legs: each its own group (turns into the animation); thigh, piston shin with a lit line, foot
  const legs = [];
  for (const s of [-1, 1]) { const lg = new THREE.Group(); lg.name = 'leg ' + s;
    beam(lg, [0.26 * s, 0.78, 0], [0.5 * s, 0.4, 0.06], 0.17, side);
    add(lg, fbox(0.48, 0.54, 0.34, 0.4, 0.44), top, [0.52 * s, 0.06, 0.06], [0, 0, 6 * s * Math.PI / 180]);
    add(lg, fbox(0.6, 0.78, 0.46, 0.56, 0.16, 0.05), deep, [0.55 * s, 0, 0.1]);
    L(lg, [[0.52 * s, 0.14, 0.34], [0.52 * s, 0.44, 0.3]], [0, 0.2, 1], { name: 'shin piston ' + s });
    L(lg, [[0.7 * s, 0.14, 0.33], [0.68 * s, 0.44, 0.29]], [0.3 * s, 0.2, 1], { name: 'shin outer ' + s }); L(lg, [[0.34 * s, 0.14, 0.33], [0.36 * s, 0.44, 0.29]], [-0.3 * s, 0.2, 1], { name: 'shin inner ' + s });
    L(lg, [[0.3 * s, 0.17, 0.5], [0.8 * s, 0.17, 0.5]], [0, 0.5, 1], { name: 'toe ' + s, pt: PT });
    L(lg, [[0.32 * s, 0.7, 0.16], [0.52 * s, 0.5, 0.22]], [0.3 * s, 0.4, 1], { name: 'thigh ' + s, pt: PT * 0.97 });
    L(lg, [[0.84 * s, 0.03, 0.45], [0.8 * s, 0.15, 0.4]], [s, 0.2, 0.6], { name: 'foot outer ' + s, pt: PT * 0.97 });
    L(lg, [[0.4 * s, 0.5, 0.3], [0.62 * s, 0.5, 0.3]], [0, 0.3, 1], { name: 'knee ' + s, pt: PT * 0.97 });
    legs.push(lg); }

  g.remove(fist); // planted: kept out of the body (it does not sink) and merged on its own
  const SX = meta.narrowX, xs = new THREE.Group(); xs.scale.x = SX; while (g.children.length) xs.add(g.children[0]); g.add(xs); for (const lg of legs) lg.scale.x = SX; fist.scale.x = SX; // narrowed in x
  if (o.merge !== false) { mergeByMaterial(g); for (const lg of legs) mergeByMaterial(lg); mergeByMaterial(fist); }
  const nx = q => Object.assign(q, { pts: q.pts.map(v => [v[0] * SX, v[1], v[2]]) }), legPaths = legs.concat([fist]).flatMap(lg => (lg.userData.paths || []).map(nx)); (g.userData.paths || []).forEach(nx); for (const lg of legs) g.add(lg); g.add(fist);
  const body = g.children.filter(c => !legs.includes(c) && c !== fist), sinkW = meta.frames.sinkPt * SC.unit * 110 / meta.preview[0] / Math.cos(54 * Math.PI / 180); // 1 pt on screen at the far size (a vertical move shows x cos 54)
  const STEP = [0.5, 1, 1, 0, 0, 0, 0, 0]; // per leg: rise, up, hold, STAMP, stand x 4. phase 6: frame 1 is the hold of a lifted foot, so the loop's
  // seam (frame 8 -> 1) is a hold step; the stamp + 1 pt body drop are the big steps (frames 2 -> 3 and 6 -> 7)
  const setFrame = k => { const F = meta.frames, q = (((k + F.phase) % F.n) + F.n) % F.n, stamp = STEP[q] === 0 && STEP[(q + 7) % 8] > 0 || STEP[(q + 4) % 8] === 0 && STEP[(q + 3) % 8] > 0, sink = stamp ? sinkW : 0;
    body.forEach(c => { c.position.y = -sink; }); legs.forEach((lg, i) => { const lift = F.lift * STEP[(q + 4 * i) % 8]; lg.position.y = lift === 0 ? 0 : lift - sink; }); g.updateMatrixWorld(true); };
  // a planted foot stays on the ground while the body sinks (its leg group is not lowered); a lifted leg goes down with the body
  setFrame(o.frame ?? 0);
  const ud = g.userData;
  const nxA = v => [v[0] * SX, v[1], v[2]];
  g.userData = { setFrame, movers: legs.concat(body), anchors: { core: nxA(fP.toArray()), stack: mouths.map(m => nxA(m.toArray())), top: [0, 2.75, -0.4], base: [0, 0, 0] }, paths: [...(ud.paths || []), ...legPaths], lineW: { pt: PT, d: D }, color: C,
    samples: ['shoulder plate -1', 'shoulder plate 1', 'hump edge 1'].map(nm => { const q = ud.paths.find(r => r.name === nm), A = V3(...q.pts[0]), B = V3(...q.pts[1]), n0 = V3(...q.n[0]).multiplyScalar(q.lift ?? D); return [nm, A.clone().lerp(B, 0.35).add(n0).toArray(), A.clone().lerp(B, 0.65).add(n0).toArray()]; }), // v2: lines on dark plates (the chest outline now runs beside the lit furnace rim)
    thinnest: 0.22 };
  return g;
}
