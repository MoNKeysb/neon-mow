// 冰块格 ice-cube cell v3 - the design-round mock (D:\glory\tmp\scene3d\v3.js iceModel, the player's reference
// docs/design/3d/scenes/gemini-ice-1.jpg) written out as ONE cell in the model-lab contract (kind 'cell'): a chunky translucent ice
// shell over a dark opaque core with the same frost cracks in every cube, a bright top rim, faint front edges. build({ danger: true })
// is the red contact-row cube (same shape). Top plane at y = 0, nothing above 0.005; depth 0.34 keeps the near row's front face <= 12 pt.
// It is the starting point of task card ICE-1 and a built-in sample of model-lab.html.
import { THREE, mat, glowPath, glowPoly } from '../style-frozen.js';

export const meta = { id: 'cell_ice_v3', kind: 'cell', scene: 'ice', name: '冰块格（设计稿 v3）', version: 3 };

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const DANGER = '#ff285a'; // theme danger (src/render/theme.js, act 1)
// one crack pattern in cube-local units (-0.5..0.5), the same in every cube (no cube may read as special)
const CRACK = [[[-0.34, -0.18], [-0.12, -0.04], [0.02, -0.22], [0.2, -0.3]], [[-0.12, -0.04], [0.06, 0.16], [0.3, 0.24]], [[0.06, 0.16], [-0.14, 0.3]], [[0.02, -0.22], [0.26, -0.06]]];

export function build(o = {}) {
  const g = new THREE.Group(), dz = !!o.danger;
  const D = 0.34, GAP = 0.075, S = 1 - 2 * GAP, IN = 0.075, cTop = -0.05, h = S / 2, hC = D - (0 - cTop) - 0.012;
  const shell = dz ? mat.crystal('#ff5a80', 0.2, 0.36, 0.9, 0.6, 0.35) : mat.crystal('#6cc0ec', 0.07, 0.26, 0.6, 0.6, 0.35);
  const core = dz ? mat.gold('#3c0a1a', 0.6, 0.12, 0.1, 0.3) : mat.gold('#0d2c44', 0.55, 0.03, 0.1, 0.55);
  const frost = dz ? mat.line('#ffb4c4', 0.45, 0.3, 0.6) : mat.line('#c4f0ff', 0.26, 0.3, 0.5);
  const rim = dz ? mat.line(DANGER, 1.15, 0.4, 1.0) : mat.line('#86e8ff', 0.85, 0.38, 1.0);
  const edge = dz ? mat.line(DANGER, 0.75, 0.35, 0.9) : mat.line('#8fe2ff', 0.42, 0.35, 0.7);
  // dark opaque core (keeps the white range highlight readable) + the frost cracks lying on it
  const c = new THREE.Mesh(new THREE.BoxGeometry(S - 2 * IN, hC, S - 2 * IN), core); c.position.set(0, cTop - hC / 2, 0); g.add(c);
  const k = (S - 2 * IN) * 0.98;
  for (const ln of CRACK) glowPath(g, ln.map(([a, b]) => V3(a * k, cTop + 0.002, b * k)), V3(0, 1, 0), { w: 0.008, d: 0.002, mat: frost, fringe: 0.6 });
  if (dz) { const q = new THREE.Mesh(new THREE.PlaneGeometry(S * 0.95, S * 0.95), mat.core(DANGER, 0.5)); q.rotation.x = -Math.PI / 2; q.position.set(0, cTop + 0.006, 0); q.renderOrder = 10; q.userData.glow = true; q.userData.part = 'inner'; g.add(q); }
  // translucent shell
  const sh = new THREE.Mesh(new THREE.BoxGeometry(S, D, S), shell); sh.position.set(0, -D / 2, 0); g.add(sh);
  // glowing edges: bright top rim, the two front verticals and the front bottom edge
  const e = 0.012, y = 0.002;
  glowPoly(g, [V3(-h + e, y, -h + e), V3(h - e, y, -h + e), V3(h - e, y, h - e), V3(-h + e, y, h - e)], V3(0, 1, 0), { w: dz ? 0.022 : 0.017, d: 0.003, mat: rim, fringe: dz ? 1.6 : 1.1 });
  for (const uu of [-h + 0.004, h - 0.004]) glowPath(g, [V3(uu, -0.004, h + 0.001), V3(uu, -D + 0.01, h + 0.001)], V3(0, 0, 1), { w: 0.011, d: 0.002, mat: edge, fringe: 0.8 });
  glowPath(g, [V3(-h, -D + 0.012, h + 0.001), V3(h, -D + 0.012, h + 0.001)], V3(0, 0, 1), { w: 0.01, d: 0.002, mat: edge, fringe: 0.8 });
  g.userData = { anchors: { base: [0, 0, 0] } };
  return g;
}
