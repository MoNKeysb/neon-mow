// 霓虹君王 neon_sovereign (boss), 3 forms (enemies.js: tier boss, size 2.2, drawCap 1.8, shape diamond, color #ffd23f; MAG #ff2bd6 as in 2D).
//   form 1 王座 (this file's meta)        : v3 pink diamond (2D), 9-spike crown, 5 orbiting lights, 7 radiating light rays fading out. 8 frames: the 5 lights turn 72 deg.
//   form 2 御驾亲征 (neon_sovereign_2.js) : v2 = silhouette B (the player's pick), the floating throne chariot (silhouette/models.js sovereignB)
//                                          without legs: hover base, armrests, arch back, cape wings, gem + crown. 8 frames: float + 6 lights turn 60 deg.
//   form 3 荣耀燃尽 (neon_sovereign_3.js) : the gem cracked with magenta light, 5 orbiting spikes, magenta dotted ring. 8 frames: spikes + ring turn 72 deg.
// Reference sheet (bottom row, 2nd-4th) + 3d.md table + enemy-art.js (gem: gold facets, magenta lower facets; crown with magenta jewels).
// Programs: out/batch2/material-plan.md (body / gold / line / crystal / core = the 4 kit programs).
// Animation (review rule): the moving parts are their own groups, never merged with the rest; build once, then userData.setFrame(k) only
// changes their transforms; the turn period equals the pattern's symmetry (5 lights / 5 spikes + 15 dots: 72 deg; the angle wraps at 72).
import { THREE, mat, COLOR, glowPath, glowCore, edgeGlow, mergeByMaterial, screenFor, screenWidths, boxUV } from '../style-frozen.js';
import { pxOf, ptAt } from '../style-ext.js';

export const MAG = '#ff2bd6';
const BASE = { tier: 'boss', dataSize: 2.2, size: 2.2, defColor: '#ffd23f', color: '#ffd23f', shape: 'diamond', version: 1 };
export const FORMS = {
  1: Object.assign({ id: 'neon_sovereign', name: '霓虹君王·王座', form: 1, cls: 'crystal', fit: 1.8, hotLock: { value: 0.2, ruling: 'final review 12-11: hot share locked at <= 0.20 (now 0.199-0.20); nothing may be brightened' }, drawCap: 1.8, preview: [124, 216], frames: { n: 8, stepDeg: 9, periodDeg: 72, what: '5 颗光点绕身转 72°' } }, BASE),
  2: Object.assign({ id: 'neon_sovereign_2', name: '霓虹君王·御驾亲征', form: 2, cls: 'mechanical', fit: 1.22, drawCap: 1.6, preview: [110, 192], frames: { n: 8, stepDeg: 7.5, periodDeg: 60, bobPt: 2, what: '整台浮动上下 2 点，座下 6 颗光点转 60°' } }, BASE),
  3: Object.assign({ id: 'neon_sovereign_3', name: '霓虹君王·荣耀燃尽', form: 3, cls: 'crystal', mainColor: MAG, fit: 1.39, /* v3: 1.42 -> 1.39, the frames stayed 1 box unit off the sprite edge (bakeFrames v1.4 final check) */ drawCap: 1.8, preview: [124, 216], frames: { n: 8, stepDeg: 9, periodDeg: 72, what: '5 枚尖刺和 15 颗光点绕身转 72°' } }, BASE) };
for (const f of Object.values(FORMS)) { f.px = pxOf(f); if (f.mainColor) f.color = f.mainColor; } // form 3 burns magenta (2D: magenta cracks and cores); def.color stays gold
export const meta = FORMS[1];

const V3 = (...a) => new THREE.Vector3(...a), DEG = Math.PI / 180;
export const tri = x => { const f = x - Math.floor(x); return 1 - Math.abs(2 * f - 1); }; // 0 at 0, 1 at 0.5, period 1
// leg gait: 0.8 triangle + 0.2 (1 - cos)/2 (the mix measured in framesb.js). A foot turning round at the ground or at the top changes more pixels per unit of lift than one in mid-swing,
// so the turn-round steps move a little less: every step (and the seam step 8 -> 1) then changes about as many pixels
export const gait = x => 0.8 * tri(x) + 0.1 * (1 - Math.cos(2 * Math.PI * x));
function hexa(p) { const F = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]], pos = [];
  const c = [0, 1, 2].map(k => p.reduce((a, q) => a + q[k], 0) / 8), sub = (a, b) => a.map((x, k) => x - b[k]);
  for (const f of F) for (let t of [[f[0], f[1], f[2]], [f[0], f[2], f[3]]]) { const a = sub(p[t[1]], p[t[0]]), b = sub(p[t[2]], p[t[0]]), n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], out = sub(p[t[0]], c);
    if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) t = [t[0], t[2], t[1]]; for (const i of t) pos.push(...p[i]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return boxUV(g, 1.6); }
const fbox = (wb, db, wt, dt, h, dz = 0, dx = 0) => hexa([[-wb / 2, 0, db / 2], [wb / 2, 0, db / 2], [wb / 2, 0, -db / 2], [-wb / 2, 0, -db / 2],
  [-wt / 2 + dx, h, dt / 2 + dz], [wt / 2 + dx, h, dt / 2 + dz], [wt / 2 + dx, h, -dt / 2 + dz], [-wt / 2 + dx, h, -dt / 2 + dz]]);
// brilliant-cut gem (silhouette gem(s)): crown : pavilion = 1 : 1.6, 8 sides, flat table; the girdle at y 0
// v2 form 1: a vertical diamond (points up and down, like the 2D gem): radius s, top ht, bottom hb
const diamondGeo = (ht, hb) => (s, k = 1) => { const g = new THREE.LatheGeometry([new THREE.Vector2(0.001, -hb * k), new THREE.Vector2(s * k, 0), new THREE.Vector2(0.001, ht * k)], 8).toNonIndexed(); g.computeVertexNormals(); return g; };
const gemGeo = (s, k = 1) => { const u = 0.45 * s; const g = new THREE.LatheGeometry([V3(0.001, -1.6 * u * k, 0), V3(s * k, 0, 0), V3(0.6 * s * k, u * k, 0), V3(0.001, u * k, 0)].map(v => new THREE.Vector2(v.x, v.y)), 8).toNonIndexed(); g.computeVertexNormals(); return g; };

export function buildForm(form, o = {}) {
  const M = FORMS[form], C = M.color, g = new THREE.Group(); screenFor(M);
  const T = '#98a0aa', side = mat.body('side', T, 0.6), top = mat.body('top', T, 0.6), deep = mat.body('deep', T, 0.6);
  const gold = mat.gold(COLOR.GOLD, 0.4, 0, 0.7, 1.0), goldW = mat.goldWorn(COLOR.GOLD), PT = ptAt(M, o.pt ?? 1.25), D = 0.012;
  const line = mat.line(C, o.lineK ?? (form === 2 ? 1.9 : form === 1 ? 0.98 : 1.3), o.white ?? (form === 1 ? 0.15 : 0.25), 1.0), mag = mat.line(MAG, o.magK ?? 2.2, o.magWhite ?? (form === 3 ? 0.6 : 0.3), 1.0), magDot = mat.line(MAG, 1.6, 0.2, 1.0);
  const add = (par, geo, m, p, r) => { const b = new THREE.Mesh(geo, m); if (p) b.position.set(...p); if (r) b.rotation.set(...r.map(x => x * DEG)); par.add(b); b.updateMatrixWorld(true); return b; };
  const beam = (par, a, b, r, m, n = 6, rb) => { const A = V3(...a), B = V3(...b), o2 = new THREE.Mesh(new THREE.CylinderGeometry(r, rb ?? r, A.distanceTo(B), n), m);
    o2.position.copy(A).add(B).multiplyScalar(0.5); o2.quaternion.setFromUnitVectors(V3(0, 1, 0), B.clone().sub(A).normalize()); par.add(o2); o2.updateMatrixWorld(true); return o2; };
  const L = (par, pts, n, opt = {}) => glowPath(par, pts, n, Object.assign({ pt: PT, d: D, mat: line, fringe: 1.15 }, opt));
  const lit = (o2, part) => { o2.userData.glow = true; o2.userData.part = part; return o2; };
  // the gem: glass shell over a dark inner body (like the queen's egg and the mage's crystal), gold facets lit by key + env, front edges lit
  const gem = (par, s, pos, tiltDeg, glassC, edgeFilter, sy = 1.0, geo = gemGeo, bezel) => { const gp = new THREE.Group(); gp.position.set(...pos); gp.rotation.x = tiltDeg * DEG; gp.scale.set(1, sy, 1); par.add(gp); gp.updateMatrixWorld(true); // sy: stretched up, the 54 deg view squashes it
    add(gp, geo(s, 0.86), deep); const gl = lit(add(gp, geo(s), mat.crystal(glassC, o.glassK ?? 0.05, o.glassA ?? 0.6, 0.6, 0.45, 0.6)), 'crystal'); gl.renderOrder = 3;
    g.updateMatrixWorld(true); add(gp, new THREE.TorusGeometry(s * 1.0, bezel ?? o.bezel ?? 0.04, 3, 8), gold, null, [90, 0, 22.5]); g.updateMatrixWorld(true); edgeGlow(par, gl, 15, edgeFilter || ((a, b) => a.z + b.z > -0.5), { pt: PT * 0.9, d: D, off: 0.004, mat: line, fringe: 1.15, name: 'gem edge' }); return gp; };
  // crown: band + 5 big front spikes (middle highest) + 4 low back teeth = 9; tipped back so the spikes face the camera
  const crown = (par, R, pos, tiltDeg, sy = 1) => { const c = new THREE.Group(); c.position.set(...pos); c.rotation.x = tiltDeg * DEG; c.scale.set(1, sy, 1); par.add(c); const band = 0.42 * R;
    add(c, new THREE.CylinderGeometry(R * 1.04, R, band, 10), goldW, [0, band / 2, 0]);
    const big = [[-70, 0.78], [-35, 0.95], [0, 1.25], [35, 0.95], [70, 0.78]];
    for (const [a, h] of big) add(c, fbox(0.62 * R, 0.16 * R, 0.07 * R, 0.07 * R, h * R), gold, [Math.sin(a * DEG) * R, band * 0.9, Math.cos(a * DEG) * R], [0, a, 0]);
    for (const a of [125, 160, 200, 235]) add(c, fbox(0.5 * R, 0.14 * R, 0.1 * R, 0.1 * R, 0.32 * R), gold, [Math.sin(a * DEG) * R, band * 0.9, Math.cos(a * DEG) * R], [0, a, 0]);
    c.updateMatrixWorld(true); const W = v => V3(...v).applyMatrix4(c.matrixWorld), nW = V3(0, 0.4, 1).transformDirection(c.matrixWorld);
    L(par, [-60, -30, 0, 30, 60].map(a => W([Math.sin(a * DEG) * R * 1.06, band * 0.3, Math.cos(a * DEG) * R * 1.06])), nW.toArray(), { name: 'crown band', pt: PT * 0.9 });
    for (const a of [-35, 35]) lit(add(par, new THREE.OctahedronGeometry(0.055 * R / 0.4), magDot, W([Math.sin(a * DEG) * R * 1.02, band * 0.9 + 0.95 * R, Math.cos(a * DEG) * R * 1.02]).toArray()), 'dot');
    lit(add(par, new THREE.OctahedronGeometry(0.06 * R / 0.4), mat.line('#ffffff', 1.2, 0, 1.0), W([0, band * 0.9 + 1.25 * R, R * 1.02]).toArray()), 'dot');
    return c; };

  // throne dais: 2 dark octagonal steps, gold rims, lit front top edges (forms 1 and 3)
  const dais = (lm, z0 = 0, k = 1) => { for (const [r, h, y] of [[0.78 * k, 0.16, 0], [0.6 * k, 0.14, 0.16]]) { add(g, new THREE.CylinderGeometry(r, r * 1.04, h, 8), deep, [0, y + h / 2, z0], [0, 22.5, 0]); add(g, new THREE.CylinderGeometry(r * 1.05, r * 1.05, 0.035, 8), gold, [0, y + h - 0.02, z0], [0, 22.5, 0]); }
    [[0.6 * k * 1.06, 0.302], [0.78 * k * 1.06, 0.162]].forEach(([r, y], i) => L(g, [-112.5, -67.5, -22.5, 22.5, 67.5, 112.5].map(a => V3(Math.sin(a * DEG) * r / Math.cos(22.5 * DEG), y, z0 + Math.cos(a * DEG) * r / Math.cos(22.5 * DEG))), [0, 1, 0.3], { name: 'dais top ' + i, mat: lm }));
    for (const a of [-67.5, -22.5, 22.5, 67.5]) { const r = 0.78 * k * 1.045 / Math.cos(22.5 * DEG); L(g, [V3(Math.sin(a * DEG) * r, 0.01, z0 + Math.cos(a * DEG) * r), V3(Math.sin(a * DEG) * r * 0.985, 0.15, z0 + Math.cos(a * DEG) * r * 0.985)], [Math.sin(a * DEG), 0, Math.cos(a * DEG)], { name: 'dais riser', mat: lm, pt: PT * 0.85 }); } };
  const movers = []; let setFrame = () => {}, anchors = {}, samples = [], thinnest = 0.2;
  if (form === 1) {
    // ---- v2 (batch-2 review): a vertical diamond (points up and down) leaning back 20 deg, the crown on its top point; 6 straight light rays hang
    // from the front of the girdle to the dais in a fan, spread <= 1.3 x the gem width, no bends; 5 lights round the body (turning group)
    const gy = 1.35, s = 0.62, HT = 0.66, HB = 1.0, gp = gem(g, s, [0, gy, 0], -20, o.gemC ?? '#7c2064', null, 1, diamondGeo(HT, HB), o.bezel1 ?? 0.026); // v3: the 2D's pink diamond (form 3's colour family)
    const GW = v => V3(...v).applyMatrix4(gp.matrixWorld), top = GW([0, HT, 0]);
    crown(g, o.crownR ?? 0.29, top.clone().add(V3(0, -0.14, 0.02)).toArray(), -22);
    // v3 (review 3, issue 3): no veil, no hem - 7 straight light rays radiate from the gem's lower facets, out and down, each fading toward its
    // end (4 pieces: full, 70%, 45%, 25% brightness, narrowing), open gaps between them (no grey sheet): it reads as light, not cloth
    const VU = 0.42, top0 = f => GW([s * (1 - VU) * 1.03 * Math.sin(f * DEG), -HB * VU, s * (1 - VU) * 1.03 * Math.cos(f * DEG)]), RAYS = (o.rays ?? [-60, -40, -20, 0, 20, 40, 60]);
    const end0 = f => { const xe = (o.spread ?? 1.0) * s * Math.sin(f * DEG) / Math.sin(60 * DEG); return V3(xe, (o.endY ?? 0.05) + 0.3 * Math.abs(xe) / s, 0.5 - Math.abs(xe) * 0.15); };
    const fadeM = [line, mat.line(C, (o.lineK ?? 1.3) * 0.7, 0.1, 1.0), mat.line(C, (o.lineK ?? 1.3) * 0.45, 0, 1.0), mat.line(C, (o.lineK ?? 1.3) * 0.25, 0, 1.0)], PIECES = [[0.12, 0.44, 1.0], [0.49, 0.65, 0.9], [0.7, 0.82, 0.8], [0.87, 0.97, 0.7]];
    RAYS.forEach((f, k) => PIECES.forEach(([u0, u1, wk], j) => { const A = top0(f), B = end0(f); L(g, [A.clone().lerp(B, u0), A.clone().lerp(B, u1)], [0, 0.4, 1], { name: 'ray ' + k + (j ? ' fade ' + j : ''), pt: PT * wk * (1 - Math.abs(f) / 60 * 0.1), mat: fadeM[j], fringe: j ? 0.8 : 1.15 }); }));
    const spin = new THREE.Group(); spin.name = 'lights'; // v2: no dais (the 2D throne floats; a dais under the rays read as a cage)
    for (let k = 0; k < 5; k++) { const a = k * 72 * DEG; const d = lit(add(spin, new THREE.OctahedronGeometry(0.1), mat.line(C, 0.8, 0.1, 1.0), [Math.sin(a) * 1.0, gy - 0.1, Math.cos(a) * 1.0]), 'dot'); d.scale.set(1, 1.3, 1); d.rotation.y = a; d.updateMatrixWorld(true); // turned with its place: 72 deg later it matches the next one
      glowCore(spin, [Math.sin(a) * 1.0, gy - 0.1, Math.cos(a) * 1.0], [[0.16, C, 0.05], [0.06, '#fff6d0', 0.06]], 'dot', 0.05); } // v3: the floating lights' halos are 'dot' (left out of the fill box, like the lights)
    movers.push(spin);
    setFrame = (k, raw) => { const F = M.frames, d = raw ? k * F.stepDeg : ((k * F.stepDeg) % F.periodDeg + F.periodDeg) % F.periodDeg; spin.rotation.y = d * DEG; g.updateMatrixWorld(true); }; // raw: no wrap (loop test)
    glowCore(g, [0, gy - 0.1, 0.1], o.core || [[0.26, MAG, 0.05], [0.12, '#ffd0f0', 0.07], [0.05, '#ffffff', 0.1]], 'core', 0.6); // v3: the pink gem's heart
    anchors = { core: [0, gy - 0.1, 0.1], top: top.toArray(), base: [0, 0, 0] }; thinnest = 0.2;
  } else if (form === 3) {
    // ---- the cracked gem: same gem, bigger and brighter core, magenta crack lines over the front facets; 5 spikes + 15 magenta dots turn
    const gy = 1.2, s = 0.85; const gp = gem(g, s, [0, gy, 0], -42, '#e060b8', null, 1.45);
    const W = v => V3(...v).applyMatrix4(gp.matrixWorld), nF = V3(0, 0.2, 1).transformDirection(gp.matrixWorld).toArray();
    const cracks = [[[-0.1, 0.05, 0.62], [-0.32, 0.2, 0.5], [-0.3, 0.32, 0.4]], [[0.08, -0.06, 0.62], [0.32, -0.2, 0.48], [0.26, -0.5, 0.3]], [[-0.04, -0.1, 0.62], [-0.2, -0.42, 0.42], [-0.1, -0.7, 0.22]], [[0.12, 0.08, 0.6], [0.4, 0.22, 0.42], [0.55, 0.12, 0.3]],
      [[-0.2, -0.05, 0.6], [-0.5, -0.15, 0.45], [-0.62, -0.05, 0.3]], [[0.15, -0.2, 0.58], [0.1, -0.5, 0.42], [0.2, -0.75, 0.2]], [[-0.42, -0.3, 0.5], [-0.55, -0.55, 0.3]], [[0.25, 0.15, 0.55], [0.18, 0.4, 0.4]]];
    cracks.forEach((c, i) => L(g, c.map(W), nF, { name: 'crack ' + i, mat: mag, pt: PT * 1.35 }));
    dais(mag, 0.05);
    // ridge strip widths: screenWidths gives each point the width for ITS place on the game camera, so a ridge turned 72 deg would not match the one built
    // there; all 5 ridges get the same widths (the mean over the 5 places), as the eye's glyphs do
    const rdir = k => V3(Math.sin(k * 72 * DEG), 0.15, Math.cos(k * 72 * DEG)).normalize(), ridge = k => { const a = k * 72 * DEG, P = V3(Math.sin(a), gy, Math.cos(a)); return [P.clone().add(V3(0, -0.36, 0)), P.clone().add(V3(0, 0.3, 0))].map(v => v.addScaledVector(rdir(k), 0.1)); };
    const RWs = [0, 1, 2, 3, 4].map(k => screenWidths(ridge(k), rdir(k), PT, false, 0.4, D)), RW = RWs[0].map((_, i) => RWs.reduce((t, w) => t + w[i], 0) / 5);
    const spin = new THREE.Group(); spin.name = 'spikes';
    for (let k = 0; k < 5; k++) { const a = k * 72 * DEG, P = V3(Math.sin(a) * 1.0, gy, Math.cos(a) * 1.0), dir = V3(Math.sin(a), 0.15, Math.cos(a)).normalize();
      const sp = add(spin, new THREE.ConeGeometry(0.17, 0.85, 5), side); sp.position.copy(P); sp.quaternion.setFromUnitVectors(V3(0, 1, 0), V3(0, 1, 0).lerp(dir, 0.0)); sp.updateMatrixWorld(true);
      add(spin, new THREE.CylinderGeometry(0.24, 0.2, 0.14, 5), gold, P.clone().add(V3(0, -0.42, 0)).toArray());
      lit(add(spin, new THREE.OctahedronGeometry(0.07), magDot, P.clone().add(V3(0, 0.47, 0)).toArray(), [0, a / DEG, 0]), 'dot');
      L(spin, ridge(k), dir.toArray(), { name: 'spike ridge ' + k, mat: mag, pt: 0, w: RW }); }
    for (let k = 0; k < 15; k++) { const a = (k * 24 + 12) * DEG; lit(add(spin, new THREE.OctahedronGeometry(0.045), magDot, [Math.sin(a) * 1.35, 0.4, Math.cos(a) * 1.35], [0, a / DEG, 0]), 'dot'); }
    movers.push(spin);
    setFrame = (k, raw) => { const F = M.frames, d = raw ? k * F.stepDeg : ((k * F.stepDeg) % F.periodDeg + F.periodDeg) % F.periodDeg; spin.rotation.y = d * DEG; g.updateMatrixWorld(true); }; // raw: no wrap (loop test)
    glowCore(g, [0, gy + 0.02, 0.15], o.core || [[0.55, MAG, 0.08], [0.32, '#ffd23f', 0.14], [0.2, '#ffffff', 0.26]], 'core', 1.0); // in front of the dark inner body
    anchors = { core: [0, gy + 0.02, 0.15], top: [0, gy + 0.7, 0], base: [0, 0, 0] }; thinnest = 0.26;
  } else {
    // ---- form 2 v2 (batch-2 review: silhouette B, the floating throne chariot; no legs): hex hover base, two armrests, pointed-arch seat back
    // leaning back, two folded cape wings (magenta lit edges), the big gem on the seat with the crown floating behind and above it,
    // 4 hover thrusters under the base. 8 frames: the whole chariot floats up and down (triangle wave) and 6 lights under it turn 60 deg.
    add(g, new THREE.CylinderGeometry(0.72, 0.5, 0.24, 6), deep, [0, 0.68, 0]);
    add(g, new THREE.CylinderGeometry(0.745, 0.745, 0.05, 6, 1, true), gold, [0, 0.79, 0]); // a gold band round the top edge (open: the top face stays dark)
    const hx = (r, y, a) => V3(Math.sin(a * DEG) * r, y, Math.cos(a * DEG) * r);
    L(g, [-60, 0, 60].map(a => hx(0.765, 0.823, a)), [0, 1, 0.3], { name: 'base rim' }); // front two edges (the outer ones ran beside the armrest lines)
    L(g, [hx(0.52, 0.575, 0), hx(0.73, 0.8, 0)], [0, 0, 1], { name: 'base keel', pt: PT * 0.9 });
    for (const [x, z] of [[0.36, 0.22], [-0.36, 0.22], [0.3, -0.3], [-0.3, -0.3]]) { add(g, new THREE.CylinderGeometry(0.11, 0.07, 0.18, 6), side, [x, 0.48, z]);
      glowCore(g, [x, 0.37, z], [[0.13, MAG, 0.05], [0.06, '#ffd0f4', 0.08]], 'core', 0.05); }
    for (const sx of [-1, 1]) { add(g, fbox(0.24, 0.8, 0.2, 0.7, 0.24, -0.04), side, [0.62 * sx, 0.8, -0.08]);
      L(g, [[0.62 * sx, 1.046, 0.23], [0.62 * sx, 1.046, -0.42]], [0, 1, 0.1], { name: 'arm top ' + sx });
      L(g, [[0.62 * sx - 0.105, 0.84, 0.32], [0.62 * sx - 0.1, 1.035, 0.285], [0.62 * sx + 0.1, 1.035, 0.285], [0.62 * sx + 0.105, 0.84, 0.32]], [0, 0.15, 1], { name: 'arm front ' + sx, pt: PT * 0.9 }); }
    // seat back: pointed arch (extruded), leaning back 12 deg; lit arch on its front face
    const sh = new THREE.Shape(); [[0.62, 0], [0.62, 1.05], [0.3, 1.38], [0, 1.62], [-0.3, 1.38], [-0.62, 1.05], [-0.62, 0]].forEach(([x, y], i) => i ? sh.lineTo(x, y) : sh.moveTo(-0.62, 0)); sh.lineTo(-0.62, 0);
    const sbG = new THREE.ExtrudeGeometry(sh, { depth: 0.12, bevelEnabled: false }).toNonIndexed(); sbG.computeVertexNormals(); boxUV(sbG, 1.6);
    const sb = add(g, sbG, side, [0, 0.78, -0.58], [-12, 0, 0]), SB = (x, y) => V3(x, y, 0.125).applyMatrix4(sb.matrixWorld), nSB = V3(0, 0, 1).transformDirection(sb.matrixWorld).toArray();
    L(g, [[-0.55, 0.3], [-0.55, 1.02], [-0.27, 1.31], [0, 1.52], [0.27, 1.31], [0.55, 1.02], [0.55, 0.3]].map(([x, y]) => SB(x, y)), nSB, { name: 'back arch' });
    // cape wings: two folded panels on each side of the back, opening out and down; dark, magenta lit outer edges
    const panel = (A, B, Cc, Dd, t) => { const P = [A, B, Cc, Dd].map(v => V3(...v)), n = P[1].clone().sub(P[0]).cross(P[3].clone().sub(P[0])).normalize().multiplyScalar(t); return hexa([...P, ...P.map(v => v.clone().add(n))].map(v => v.toArray())); };
    for (const sx of [-1, 1]) { const w = [[0.55 * sx, 2.05, -0.75], [1.3 * sx, 1.62, -0.55], [1.2 * sx, 0.95, -0.3], [0.6 * sx, 1.1, -0.55], [0.95 * sx, 0.4, -0.05], [0.55 * sx, 0.6, -0.3]];
      add(g, panel(w[0], w[1], w[2], w[3], 0.06), deep); add(g, panel(w[3], w[2], w[4], w[5], 0.06), deep);
      // (review 3, suggestion 4, tried: magenta glass panes in the wings - the grader counts glass below the glow brightness as body, so bodySat went
      // 0.56-0.65 even with panes at 30% of the wing; left out, see kit-requests. The wings keep their magenta lit edges + fold lines.)
      const nw = V3(0.2 * sx, 0.5, 1).normalize().toArray(), e = v => V3(...v).add(V3(0, 0.02, 0.05));
      L(g, [e(w[0]), e(w[1]), e(w[2]), e(w[4])], nw, { name: 'wing edge ' + sx, mat: mag });
      L(g, [e(w[3]).lerp(e(w[2]), 0.12), e(w[2]).lerp(e(w[3]), 0.12)], nw, { name: 'wing fold ' + sx, mat: mag, pt: PT * 0.85 }); }
    // the gem on the seat, crown floating behind and above it
    const gy = 1.32, gs = o.gemS ?? 0.65, gp = gem(g, gs, [0, gy, 0.1], -30, '#7a5a10', null, 1.3);
    crown(g, 0.34, [0, gy + 0.5, -0.22], -25);
    glowCore(g, [0, gy + 0.02, 0.3], o.core || [[0.3, C, 0.08], [0.15, '#fff0b0', 0.12], [0.07, '#ffffff', 0.16]], 'core', 0.3);
    // 6 lights under the base, turning (own group): rotation-symmetric (each turned with its slot), period 60 deg
    const ring = new THREE.Group(); ring.name = 'hover lights';
    for (let k = 0; k < 6; k++) { const a = k * 60 * DEG, P = [Math.sin(a) * 0.84, 0.42, Math.cos(a) * 0.84]; const d = lit(add(ring, new THREE.OctahedronGeometry(0.09), magDot, P), 'dot'); d.rotation.y = a; d.updateMatrixWorld(true);
      glowCore(ring, P, [[0.12, MAG, 0.05], [0.05, '#ffd0f4', 0.08]], 'core', 0.05); }
    // v3 (suggestion 4): a magenta thrust glow under the hover base (it floats on it), in the moving group's place so it bobs with the throne
    if (o.thrustOn ?? true) glowCore(g, [0, 0.3, 0.05], o.thrust || [[0.4, MAG, 0.09], [0.2, '#ffb0ec', 0.12]], 'core', 0.25);
    movers.push(ring);
    let kids0 = null; const SC2 = screenFor(M), bobW = (M.frames.bobPt ?? 2) * SC2.unit * 110 / M.preview[0] / Math.cos(54 * DEG);
    setFrame = (k, raw) => { const F = M.frames; if (!kids0) kids0 = g.children.map(c => [c, c.position.y]); const b = bobW * tri(k / F.n);
      for (const [c, y0] of kids0) c.position.y = y0 + b; const d = raw ? k * F.stepDeg : ((k * F.stepDeg) % F.periodDeg + F.periodDeg) % F.periodDeg; ring.rotation.y = d * DEG; g.updateMatrixWorld(true); };
    anchors = { core: [0, gy + 0.02, 0.3], top: [0, 2.4, -0.6], base: [0, 0.4, 0] }; thinnest = 0.2;
  }
  g.updateMatrixWorld(true);
  if (o.merge !== false) { mergeByMaterial(g); for (const m of movers) mergeByMaterial(m); }
  const moverPaths = movers.flatMap(m => m.userData.paths || []).map(q => Object.assign(q, { pt: q.pt || PT })); for (const m of movers) g.add(m); // ridge widths came from screenWidths at PT
  setFrame(o.frame ?? 0);
  const ud = g.userData, paths = [...(ud.paths || []), ...moverPaths], mid = q => V3(...q.pts[0]).lerp(V3(...q.pts[1]), 0.5), len = q => V3(...q.pts[0]).distanceTo(V3(...q.pts[1]));
  // core width samples: lines over a dark ground (a line over the lit glass or a glow halo reads wider)
  const SP = { 1: [['ray 1', 0], ['ray 5', 0], ['ray 0', 0]], 2: [['back arch', 0], ['back arch', 5], ['wing fold 1', 0]], 3: [['dais top 0', 1], ['dais top 0', 3], ['spike ridge 0', 0]] }[form];
  samples = SP.map(([nm, seg]) => { const q = paths.find(r => r.name === nm), A = V3(...q.pts[seg]), B = V3(...q.pts[seg + 1]), n0 = V3(...q.n[Math.min(seg, q.n.length - 1)]).multiplyScalar(q.lift ?? D);
    return [nm + ' #' + seg, A.clone().lerp(B, 0.3).add(n0).toArray(), A.clone().lerp(B, 0.7).add(n0).toArray()]; });
  g.userData = { setFrame, movers, anchors, paths, lineW: { pt: PT, d: D }, color: C, samples, thinnest, form };
  return g;
}
export const build = o => buildForm(1, o);
