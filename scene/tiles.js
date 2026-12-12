// Round 2: the 5x7 cells built FROM the scene. Every cell of a scene is the same piece (only the kit's chisel / texture
// varies); the contact row is the same piece in the scene's red; tile tops are exactly at h = 0 (the plane cellQuad and the
// enemy anchors use), the pieces only grow downward. No rim, no pylons: the layout itself is the frame.
import { THREE, mat, glowPath, glowPoly, glowCore, chiselBox, boxUV, rng } from '../src/render3d/style-frozen.js';
import { bipyramid } from '../src/render3d/style-ext.js';
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
function mixHex(a, b, t) { const A = new THREE.Color(a), B = new THREE.Color(b); return '#' + A.lerp(B, t).getHexString(); }

// per scene: piece = 'slab' (chiselled stone) | 'plate' (smooth metal) | 'glass' (crystal) ; mats; seam decoration
export const TILE = {
  city:    { piece: 'plate', top: '#1a2236', line: '#3df0ff', seam: 'neon', seamC: '#3df0ff', node: '#ff33aa', depth: 0.22 },
  moon:    { piece: 'slab', tint: '#a8acb4', tone: 'side', line: '#cfefff', seam: 'dust', depth: 0.16, amt: 0.5 },
  space:   { piece: 'glass', glass: '#a49cff', line: '#c8b8ff', seam: 'none', node: '#ff5ad8', depth: 0.06 },
  desert:  { piece: 'slab', tint: '#d6a466', tone: 'side', line: '#ffcf80', seam: 'sand', sand: '#c99a62', depth: 0.2, amt: 0.5 },
  jungle:  { piece: 'slab', tint: '#86a888', tone: 'side', line: '#9dffb8', seam: 'vine', node: '#b6ff5a', depth: 0.2, amt: 0.5 },
  ice:     { piece: 'glass', glass: '#2c5f88', line: '#e6fbff', seam: 'none', depth: 0.32, frost: true },
  ocean:   { piece: 'slab', tint: '#7aa8a8', tone: 'side', line: '#7dfff0', seam: 'coral', node: '#ff7ad8', depth: 0.24, amt: 0.5 },
  volcano: { piece: 'slab', tint: '#5a5458', tone: 'deep', line: '#ffb060', seam: 'lava', seamC: '#ff7a2a', depth: 0.2, amt: 0.5 },
  neon_eye:       { piece: 'plate', top: '#221830', line: '#ff4ad8', seam: 'neon', seamC: '#ff4ad8', node: '#3df0ff', depth: 0.22 },
  fission_core:   { piece: 'plate', top: '#24241a', line: '#ffe066', seam: 'neon', seamC: '#c8ff3a', node: '#ffd23a', depth: 0.22, studs: '#ffd23a' },
  void_carrier:   { piece: 'plate', top: '#1c1a30', line: '#c0a0ff', seam: 'neon', seamC: '#9d7bff', node: '#4a6bff', depth: 0.22, studs: '#8a80b0' },
  siege_colossus: { piece: 'slab', tint: '#a8907a', tone: 'side', line: '#ffc070', seam: 'rubble', depth: 0.2, amt: 0.5 },
  neon_sovereign: { piece: 'slab', tint: '#8a80a8', tone: 'deep', line: '#ffd25a', seam: 'gold', depth: 0.2, amt: 0.5 },
};

export function fusedModel(id, sc, L, th, geo) {
  const T = TILE[id], COLS = L.board.cols, ROWS = L.board.rows, hu = COLS / 2, hc = ROWS / 2, g = new THREE.Group(), r = rng(21);
  const W = (u, h, v) => V3(u - hu, h, v - hc), DG = th.danger;
  const add = (geo, m, p) => { const o = new THREE.Mesh(geo, m); if (p) o.position.copy(p); g.add(o); return o; };
  const D = Math.min(T.depth, -geo.HB - 0.01); // the near row's front face stays inside the plinth budget
  const GAP = T.piece === 'glass' ? 0.06 : 0.055, S = 1 - 2 * GAP;
  // materials: normal / danger
  let mN, mD;
  if (T.piece === 'slab') { mN = mat.body(T.tone, T.tint); mD = mat.body('side', mixHex(T.tint, '#ff2040', 0.85)); }
  else if (T.piece === 'plate') { mN = mat.gold(T.top, 0.8, 0, 0.35, 0.3); mD = mat.gold(mixHex('#000000', DG, 0.25), 0.85, 0.55, 0.2, 0.2); }
  else { mN = mat.crystal(T.glass, T.frost ? 0.1 : 0.16, T.frost ? 0.8 : 0.55, 1, T.frost ? 0.45 : 0.3, T.frost ? 0.6 : 1.0); mD = mat.crystal(mixHex(DG, '#ff9090', 0.2), 0.35, 0.85, 1, 0.3, 1.0); }
  const lineN = mat.line(T.line, 0.5, 0.35), lineD = mat.line(DG, 1.0, 0.35);
  const deep = mat.body('deep', T.tint || '#8090a0');
  for (let rr = 0; rr < ROWS; rr++) for (let c = 0; c < COLS; c++) {
    const danger = rr === ROWS - 1, m = danger ? mD : mN, cx = c + 0.5, cz = rr + 0.5;
    if (T.piece === 'slab') { const t = new THREE.Mesh(chiselBox(S, S, D, r, 2, 2, T.amt || 1), [m, m, m, m, m, deep]); t.rotation.x = -Math.PI / 2; t.position.copy(W(cx, -D / 2, cz)); g.add(t); }
    else if (T.piece === 'plate') { add(boxUV(new THREE.BoxGeometry(S, D, S), 1.6), m, W(cx, -D / 2, cz));
      // a bevel strip at the top edge (same on every plate) so the plate reads as a machined panel
      if (T.studs) for (const [du, dv] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) add(new THREE.CylinderGeometry(0.025, 0.025, 0.01, 8), mat.gold(T.studs, 0.4, 0, 0.6, 0.6), W(cx + du * (S / 2 - 0.07), 0.003, cz + dv * (S / 2 - 0.07))); }
    else { const t = add(new THREE.BoxGeometry(S, D, S), m, W(cx, -D / 2, cz)); t.renderOrder = 0; }
    // the cell edge: a thin line on the top rim of every piece (grid readable at 320 wide)
    const e = 0.035, y = 0.002;
    glowPoly(g, [W(c + GAP + e, y, rr + GAP + e), W(c + 1 - GAP - e, y, rr + GAP + e), W(c + 1 - GAP - e, y, rr + 1 - GAP - e), W(c + GAP + e, y, rr + 1 - GAP - e)], V3(0, 1, 0),
      { w: danger ? 0.02 : 0.013, d: 0.003, mat: danger ? lineD : lineN, fringe: danger ? 1.6 : 0.9 });
  }
  // seams (between pieces, below the tops) - identical along every seam
  const yS = -0.06, x0 = 0, x1 = COLS, z0 = 0, z1 = ROWS;
  const seamsU = [], seamsV = []; for (let c = 1; c < COLS; c++) seamsU.push(c); for (let rr = 1; rr < ROWS; rr++) seamsV.push(rr);
  if (T.seam === 'neon' || T.seam === 'lava') {
    const lm = mat.line(T.seamC, T.seam === 'lava' ? 1.0 : 0.7, T.seam === 'lava' ? 0.45 : 0.3);
    for (const u of seamsU) glowPath(g, [W(u, yS, z0 + 0.04), W(u, yS, z1 - 0.04)], V3(0, 1, 0), { w: T.seam === 'lava' ? 0.05 : 0.025, d: 0.004, mat: lm, fringe: 1.4 });
    for (const v of seamsV) glowPath(g, [W(x0 + 0.04, yS, v), W(x1 - 0.04, yS, v)], V3(0, 1, 0), { w: T.seam === 'lava' ? 0.05 : 0.025, d: 0.004, mat: lm, fringe: 1.4 });
  }
  if (T.seam === 'sand') { // the pieces sit half-buried: a sand bed just under the tops, a little wider than the grid
    const sb = add(new THREE.BoxGeometry(COLS + 0.5, 0.02, ROWS + 0.35), mat.body('top', T.sand), W(COLS / 2, -0.11, ROWS / 2 - 0.08));
  }
  if (T.seam === 'vine') { // a vine along every seam (dark green, gently waving the same way everywhere)
    const vm = mat.gold('#1e4a22', 0.85, 0, 0, 0.25);
    const vine = (pts) => { const geo2 = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.018, 4, false); add(geo2, vm); };
    for (const u of seamsU) { const pts = []; for (let k = 0; k <= 14; k++) { const v = k / 14 * ROWS; pts.push(W(u + Math.sin(k * 1.7) * 0.02, -0.02, v)); } vine(pts); }
    for (const v of seamsV) { const pts = []; for (let k = 0; k <= 10; k++) { const u = k / 10 * COLS; pts.push(W(u, -0.02, v + Math.sin(k * 1.9) * 0.02)); } vine(pts); }
  }
  // seam crossings: a node (same at every crossing), never on the contact row's front edge
  if (T.node || T.seam === 'coral' || T.seam === 'gold') for (const v of seamsV) for (const u of seamsU) {
    const p = W(u, -0.005, v);
    if (T.seam === 'coral') { const cm = mat.crystal(T.node, 0.5, 0.85); const k = new THREE.Mesh(bipyramid(5, 0.035, 0.09, 0.01), cm); k.position.copy(p); k.userData.glow = true; k.userData.part = 'coral'; g.add(k); }
    else if (T.seam === 'gold') { const d = add(new THREE.CylinderGeometry(0.05, 0.05, 0.012, 4), mat.gold('#ffd25a', 0.35, 0.2, 0.8, 0.8), p); d.rotation.y = Math.PI / 4; }
    else { const s = 0.03; glowPoly(g, [V3(p.x, p.y, p.z - s), V3(p.x + s, p.y, p.z), V3(p.x, p.y, p.z + s), V3(p.x - s, p.y, p.z)], V3(0, 1, 0), { w: 0.016, d: 0.004, mat: mat.line(T.node, 0.9, 0.4), fringe: 1.2 }); }
  }
  return g;
}
