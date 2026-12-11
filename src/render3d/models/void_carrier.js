// 虚空母舰 void_carrier (boss, new). enemies.js: tier boss, size 2.2, shape star, color #7a5cff. 3d.md: extruded V double wing (nose toward the player)
// + 3 glowing hangar mouths + 5 small fighters; 8 frames: the 5 fighters orbit 72 deg (9 deg a frame). Reference sheet (top row, 4th): a gunmetal
// V-wing carrier with lit violet bays, small fighters round it. 2D (enemy-art.js): the hull polygon below (2D units / 30), lit bays on the wings,
// a diamond core on the spine, 2 engines with cyan cores at the rear, 5 fighters at r 46.
// The carrier is pitched nose-down 12 deg (M) so the 54 deg camera sees it close to the 2D top view; everything is built in carrier space and
// moved with M (glow lines are recorded in model space). The hull top is a low roof (spine higher than the edges) so its faces lean
// sideways and do not mirror the key light.
// Hangar mouths: the belly cannot be seen from the game camera, so the 3 mouths sit in the front slope of the hangar deck on the spine.
// v3 (review 3): each mouth a dark opening with a lit rim (top + sides), not a lit slit; the fighters are flagged escort (out of the fill box).
// The fighters are their own group `escorts`, built once and never merged with the rest; setFrame only turns the group about the carrier's up
// axis. Each fighter is fighter 0 turned by k x 72 deg, and every fighter's outline uses the same strip widths (the mean over the 5 places),
// so 72 deg later each fighter is exactly the next one.
import { THREE, mat, COLOR, glowPath, glowCore, mergeByMaterial, screenFor, screenWidths, boxUV } from '../style-frozen.js';
import { pxOf } from '../style-ext.js';

export const meta = { id: 'void_carrier', name: '虚空母舰', tier: 'boss', dataSize: 2.2, size: 2.2, fit: 1.04, cls: 'mechanical', defColor: '#7a5cff', color: '#7a5cff', shape: 'star',
  preview: [110, 192], version: 1, frames: { n: 8, stepDeg: 9, periodDeg: 72, what: '5 架小战机绕母舰转 72°' } };
meta.px = pxOf(meta);

const V3 = (...a) => new THREE.Vector3(...a), DEG = Math.PI / 180;
function hexa(p) { const F = [[0, 1, 2, 3], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]], pos = [];
  const c = [0, 1, 2].map(k => p.reduce((a, q) => a + q[k], 0) / 8), sub = (a, b) => a.map((x, k) => x - b[k]);
  for (const f of F) for (let t of [[f[0], f[1], f[2]], [f[0], f[2], f[3]]]) { const a = sub(p[t[1]], p[t[0]]), b = sub(p[t[2]], p[t[0]]), n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], out = sub(p[t[0]], c);
    if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) t = [t[0], t[2], t[1]]; for (const i of t) pos.push(...p[i]); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals(); return boxUV(g, 1.6); }
// a hull slab over a quad outline (x, z): bottom at yb, top at height h(x, z)
const slab = (q, h, yb = 0) => hexa([...q.map(([x, z]) => [x, yb, z]), ...q.map(([x, z]) => [x, h(x, z), z])]);

export function build(o = {}) {
  const C = meta.color, g = new THREE.Group(); screenFor(meta);
  const T = '#98a0aa', side = mat.body('side', T, 0.6), top = mat.body('top', T, 0.6), deep = mat.body('deep', T, 0.6), gold = mat.gold(COLOR.GOLD, 0.4, 0, 0.7, 1.0);
  const line = mat.line(C, o.lineK ?? 2.0, o.white ?? 0.25, 1.0), goldW = mat.goldWorn(COLOR.GOLD), lamp = mat.line(C, 1.1, 0.25, 1.0), PT = o.pt ?? 1.25, D = 0.012, LO = { pt: PT, d: D, mat: line, fringe: 1.15 };
  const cy = 0.55, pitch = (o.pitch ?? 12) * DEG, M = new THREE.Matrix4().makeTranslation(0, cy, 0).multiply(new THREE.Matrix4().makeRotationX(pitch));
  const W = v => V3(...(v.isVector3 ? v.toArray() : v)).applyMatrix4(M), Nw = v => V3(...(v.isVector3 ? v.toArray() : v)).transformDirection(M);
  const put = (geo, m, part, par = g) => { geo.applyMatrix4(M); const b = new THREE.Mesh(geo, m); if (part) { b.userData.part = part; b.userData.glow = m === lamp || m === line; } par.add(b); return b; };
  const L = (pts, n, name, opt = {}, parent = g) => glowPath(parent, pts.map(W), typeof n === 'function' ? (i) => Nw(n(i)) : Nw(n), Object.assign({ name }, LO, opt));
  const s = 1 / 30, P2 = ([x, y]) => [x * s, -y * s]; // 2D (x right, y up the screen = away from the player) -> carrier (x, z toward the player)

  // ---- hull: fuselage (two roof halves) + two wings, top = a low roof: spine 0.3, fuselage edge 0.2, wing tip 0.11
  const HS = 0.3, HE = 0.2, HT = 0.11, roof = (x, z) => { const ax = Math.abs(x); return ax < 0.72 ? HS - (HS - HE) * ax / 0.7 - (z > 0.47 ? (z - 0.47) * 0.1 : 0) : HE - (HE - HT) * (ax - 0.7) / 0.87; };
  const nose = [0, 1.4], root1 = [0.433, 0.467], root2 = [0.7, -0.333], rear = [0.433, -1.033], tip1 = [1.467, 0.067], tip2 = [1.567, -0.3];
  for (const sx of [-1, 1]) { const X = ([x, z]) => [x * sx, z];
    put(slab([nose, [0, -0.333], root2, root1].map(X), roof), top);
    put(slab([[0, -0.333], [0, -1.033], rear, root2].map(X), roof), top);
    put(slab([root1, tip1, tip2, root2].map(X), roof, 0.05), side); }
  put(slab([[-0.36, 0.4], [0.36, 0.4], [0.5, -0.9], [-0.5, -0.9]], () => 0.001, -0.14), deep); // the dark belly under the fuselage
  // hull outline lines (just inside the top edges): leading edges, wing tips, trailing edges, rear
  const edge = ([x, z], k = 0.965) => [x * k, roof(x * k, z * k) + 0.003, z * k - (z < -0.5 ? 0.0 : 0)];
  const ring = [nose, root1, tip1, tip2, [0.7, -0.333], rear, [-0.433, -1.033], [-0.7, -0.333], [-1.567, -0.3], [-1.467, 0.067], [-0.433, 0.467]];
  L([...ring.map(p => edge(p)), edge(nose)], [0, 1, 0.15], 'hull outline', { pt: PT * 0.82 });
  for (const sx of [-1, 1]) { L([[sx * 0.44, roof(0.44, 0.4) + 0.003, 0.4], [sx * 0.69, roof(0.69, -0.28) + 0.003, -0.28]], [0, 1, 0], 'fuselage edge ' + sx, { pt: PT * 0.8 });
    put(slab([[1.3, 0.12], [1.47, 0.067], [1.567, -0.3], [1.4, -0.295]].map(([x, z]) => [x * sx, z]), (x, z) => roof(x, z) + 0.035, 0.05), gold); } // gold wing-tip caps
  put(slab([[0, 1.4], [0.13, 1.04], [0, 1.08], [-0.13, 1.04]], () => HS - 0.025, 0.02), gold); // gold nose tip
  L([[0, HS + 0.003, -0.72], [0, HS + 0.003, -0.98]], [0, 1, 0], 'spine rear', { pt: PT * 0.8 });
  for (const sx of [-1, 1]) L([[sx * 1.33, roof(1.33, -0.13) + 0.003, -0.13], [sx * 0.75, roof(0.75, -0.07) + 0.003, -0.07]], [0, 1, 0], 'wing line ' + sx, { pt: PT * 0.85 });
  L([[0, HS + 0.003, 1.2], [0, HS + 0.003, 0.5]], [0, 1, 0], 'spine', { pt: PT * 0.75 });
  // 4 lit bays on the wings (2D), lamps set into the wing top
  for (const x of [-34, -24, 24, 34]) { const [bx, bz] = P2([x, 3.5]); const bg = new THREE.BoxGeometry(0.22, 0.02, 0.15); bg.applyMatrix4(new THREE.Matrix4().makeTranslation(bx, roof(bx, bz) + 0.004, bz)); put(bg, lamp, 'lamp'); }
  // ---- hangar deck on the spine: a block with a 40 deg front slope holding the 3 glowing hangar mouths; diamond core (crystal) behind it
  { const z0 = 0.35, z1 = -0.2, y0 = HS - 0.02, y1 = HS + 0.2, w0 = 0.34, w1 = 0.3; put(hexa([[-w0, y0, z0], [w0, y0, z0], [w0, y0, z1 - 0.3], [-w0, y0, z1 - 0.3], [-w1, y1, z1], [w1, y1, z1], [w1, y1, z1 - 0.3], [-w1, y1, z1 - 0.3]]), deep);
    for (const sx of [-1, 1]) put(hexa([[sx * w0, y0, z0], [sx * (w0 + 0.07), y0, z0 - 0.04], [sx * (w0 + 0.07), y0, z1 - 0.34], [sx * w0, y0, z1 - 0.3], [sx * w1, y1 + 0.02, z1], [sx * (w1 + 0.07), y1 - 0.02, z1 - 0.02], [sx * (w1 + 0.07), y1 - 0.02, z1 - 0.32], [sx * w1, y1 + 0.02, z1 - 0.3]]), gold); // gold cheeks
    const sl = t => V3(0, y0, z0).lerp(V3(0, y1, z1), t), nS = V3(0, z0 - z1, y1 - y0).normalize();
    // v3 (review 3, issue 7): the hangar mouths are dark openings with a bright rim (top edge + both sides lit, the bottom open), not lit slits
    const quad = (pts, m, part) => { const qg = new THREE.BufferGeometry(); qg.setAttribute('position', new THREE.Float32BufferAttribute([0, 1, 2, 0, 2, 3].flatMap(i => pts[i].toArray()), 3)); qg.computeVertexNormals(); return put(qg, m, part); };
    const at = (x, t, lift) => { const p = sl(t); return V3(x, p.y, p.z).addScaledVector(nS, lift); }, RW = o.rimW ?? 0.022, WQ = o.mouthW ?? 0.068, T0 = 0.22, T1 = 0.8, RT = RW / (V3(0, y1 - y0, z1 - z0).length());
    for (const xm of [-0.19, 0, 0.19]) { const x0 = xm - WQ, x1 = xm + WQ;
      quad([at(x0, T0, 0.005), at(x1, T0, 0.005), at(x1, T1, 0.005), at(x0, T1, 0.005)], mat.body('deep', '#98a0aa', 0.2)); // the dark mouth
      quad([at(x0 - RW, T1 - RT, 0.008), at(x1 + RW, T1 - RT, 0.008), at(x1 + RW, T1 + RT, 0.008), at(x0 - RW, T1 + RT, 0.008)], lamp, 'lamp'); // lit top edge
      for (const xe of [x0, x1]) quad([at(xe - RW, T0 + 0.04, 0.008), at(xe + RW, T0 + 0.04, 0.008), at(xe + RW, T1, 0.008), at(xe - RW, T1, 0.008)], lamp, 'lamp'); } // lit sides, fading short of the open bottom
    L([V3(-w0 + 0.02, y0 + 0.003, z0).addScaledVector(nS, 0.004), V3(-w1 + 0.02, y1, z1).addScaledVector(nS, 0.004), V3(w1 - 0.02, y1, z1).addScaledVector(nS, 0.004), V3(w0 - 0.02, y0 + 0.003, z0).addScaledVector(nS, 0.004)], nS.toArray(), 'hangar frame', { pt: PT * 0.9 });
    const dg = new THREE.OctahedronGeometry(0.17).toNonIndexed(); dg.applyMatrix4(new THREE.Matrix4().compose(V3(0, y1 + 0.06, -0.42), new THREE.Quaternion(), V3(1, 0.6, 1.3)));
    const dm = put(dg, mat.crystal(o.glass ?? '#5a44c0', 0.1, 0.7, 0.6, 0.3, 0.8)); dm.userData = { glow: true, part: 'crystal' }; dm.renderOrder = 3;
    glowCore(g, W([0, y1 + 0.08, -0.42]).toArray(), [[0.26, C, 0.06], [0.12, '#d8ccff', 0.1], [0.05, '#ffffff', 0.16]], 'core', 0.3); }
  // ---- 2 engines at the rear (2D: x +-7, y -31..-36), cyan cores; gold rings round the nozzles
  for (const sx of [-1, 1]) { const ex = sx * 0.233; put(slab([[ex - 0.14, -0.95], [ex + 0.14, -0.95], [ex + 0.11, -1.22], [ex - 0.11, -1.22]], () => HE + 0.02, 0.02), goldW);
    const rg = new THREE.TorusGeometry(0.085, 0.022, 4, 8); rg.applyMatrix4(new THREE.Matrix4().makeTranslation(ex, HE * 0.55, -1.225)); put(rg, gold);
    glowCore(g, W([ex, HE * 0.55, -1.25]).toArray(), [[0.16, '#9fe6ff', 0.07], [0.07, '#ffffff', 0.12]], 'core', 0.05);
  }

  // ---- 5 fighters (own group): arrowheads (2D [0,-5],[4,4],[0,2],[-4,4] x 1.7), nose along the orbit, at r RO in the carrier plane
  const RO = o.ro ?? 1.68, FS = 1.7 * s, YF = 0.1, fpts = [[0, -5], [4, 4], [0, 2], [-4, 4]].map(([x, y]) => [x * FS, y * FS]);
  const place = (k, [u, v], y = YF) => { const a = k * 72 * DEG, t = V3(Math.cos(a), 0, -Math.sin(a)), r = V3(Math.sin(a), 0, Math.cos(a)); // t: the way the group turns (nose), r: outward
    return r.clone().multiplyScalar(RO).addScaledVector(t, -v).addScaledVector(r, u).setY(y); };
  const escorts = new THREE.Group(); escorts.name = 'escorts'; escorts.matrixAutoUpdate = false;
  const fLine = k => [0, 1, 2, 3, 0].map(i => place(k, fpts[i], YF + 0.063)), fN = [0, 1, 0];
  const FW = [0, 1, 2, 3, 4].map(k => screenWidths(fLine(k).map(W), Nw(fN), PT * 0.75, false, 0.4, D)), FWm = FW[0].map((_, i) => FW.reduce((t, w) => t + w[i], 0) / 5);
  const fg0 = hexa([...fpts.map(p => place(0, p, YF)), ...fpts.map(p => place(0, p, YF + 0.06))].map(v => v.toArray())); // fighter 0; the others are it turned (UVs included), so 72 deg later they match exactly
  for (let k = 0; k < 5; k++) {
    put(fg0.clone().applyMatrix4(new THREE.Matrix4().makeRotationY(k * 72 * DEG)), side, null, escorts);
    L(fLine(k), fN, 'fighter ' + k, { pt: 0, w: FWm }, escorts);
    glowCore(escorts, W(place(k, [0, 5.5 * FS], YF + 0.03)).toArray(), [[0.07, C, 0.05], [0.03, '#ffffff', 0.1]], 'dot', 0.02); }
  const escortPaths = (escorts.userData.paths || []).map(q => Object.assign(q, { pt: PT * 0.75 }));
  if (o.merge !== false) { mergeByMaterial(g); mergeByMaterial(escorts); } // separately: the turning group never shares a mesh with the still hull
  g.add(escorts); escorts.userData.escort = true; // review 3: the fighters are left out of the fill box (separate craft, not the hull)
  const Mi = M.clone().invert(), F = meta.frames;
  const setFrame = (k, raw) => { const d = raw ? k * F.stepDeg : ((k * F.stepDeg) % F.periodDeg + F.periodDeg) % F.periodDeg; escorts.matrix.copy(M).multiply(new THREE.Matrix4().makeRotationY(d * DEG)).multiply(Mi); escorts.matrixWorldNeedsUpdate = true; g.updateMatrixWorld(true); };
  setFrame(o.frame ?? 0);
  const ud = g.userData, P = v => W(v).toArray(), e1 = edge(tip1), e2 = edge(tip2), r1 = edge(rear), r2 = edge([-0.433, -1.033]);
  g.userData = { setFrame, movers: [escorts], spin: escorts, anchors: { core: P([0, HS + 0.28, -0.42]), top: P([0, HS, -1.1]), base: [0, 0, 0] }, paths: [...(ud.paths || []), ...escortPaths], lineW: { pt: PT, d: D }, color: C,
    samples: [['fuselage edge', P([-0.47, roof(0.47, 0.32) + 0.015, 0.32]), P([-0.62, roof(0.62, -0.09) + 0.015, -0.09])], ['hull outline (leading edge)', P(V3(...edge(root1)).lerp(V3(...edge(tip1)), 0.4).toArray()), P(V3(...edge(root1)).lerp(V3(...edge(tip1)), 0.6).toArray())]],
    thinnest: 0.12 };
  return g;
}
