// A1 六角台座 (the player's base, shared by every scene) - the design-round mock (D:\glory\tmp\scene3d\mock.js buildA1) written out
// in the model-lab file contract (docs/design/3d/gpt-modeling/brief-for-gpt.md): kind 'base', origin = the ground point under the
// centre, +z toward the camera, 8 seamless frames. It is the starting point of task card A1, and a built-in sample of model-lab.html.
// Two chiselled stone tiers, 6 pylons with crystal tips (back cyan-white, front pink), a floating hex diamond core inside a flat pink
// ring. Lines only on faces 5, 0, 1 (the ones the camera sees). 8 frames: the core turns 60 deg (6-fold, seamless), the beads 120 deg.
import { THREE, mat, glowPath, glowPoly, glowCore, chiselBox, boxUV, boxMats, faceFrame, placeOnFace, facePt, rng, AP, mergeByMaterial } from '../style-frozen.js';
import { bipyramid } from '../style-ext.js';

export const meta = { id: 'base_a1_mock', kind: 'base', name: 'A1 六角台座（设计稿）', version: 2,
  frames: { n: 8, what: '核心六角钻转 60°，粉环上 3 颗珠转 120°' } };

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const CYAN = '#44eeff', PINK = '#ff33aa';
const meshAt = (geo, m, p) => { const o = new THREE.Mesh(geo, m); o.position.copy(p); return o; };
function hexCorner(ap, y, k) { const a = k * Math.PI / 3 - Math.PI / 6, rr = ap / AP; return V3(Math.sin(a) * rr, y, Math.cos(a) * rr); }
// one tier: a hex core cylinder + chiselled stone blocks on each of the 6 faces (cols x rows); returns k -> the frame of face k
function stoneTier(g, r, R, y0, y1, cols, mats, deep, top, rowsV) {
  const ap = R * AP, ym = (y0 + y1) / 2, hh = (y1 - y0) / 2, gap = 0.02;
  const c = meshAt(boxUV(new THREE.CylinderGeometry(R * 0.97, R * 0.97, y1 - y0, 6), 1.6), [deep, top, deep], V3(0, ym, 0)); c.rotation.y = Math.PI / 6; g.add(c);
  rowsV = rowsV || [-hh, hh];
  for (let k = 0; k < 6; k++) {
    const f = faceFrame(k, ap, ym), bw = (R - gap * (cols + 1)) / cols;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rowsV.length - 1; j++) {
      const v0 = rowsV[j] + gap / 2, v1 = rowsV[j + 1] - gap / 2, m = mats[(i + j + k) % mats.length];
      const b = new THREE.Mesh(chiselBox(bw, v1 - v0, 0.16, r, 2, 2, 1.6), boxMats(m, j < rowsV.length - 2 ? deep : top));
      placeOnFace(b, f, -R / 2 + gap + bw / 2 + i * (bw + gap), (v0 + v1) / 2, -0.06); b.rotateX((r() - 0.5) * 0.03); b.rotateY((r() - 0.5) * 0.04); g.add(b);
    }
  }
  return k => faceFrame((k + 6) % 6, ap, ym);
}

export function build(o = {}) {
  const g = new THREE.Group(), r = rng(31);
  const deep = mat.body('deep', '#8fa6aa'), side = mat.body('side', '#8fa6aa'), side2 = mat.body('side', '#9aa9a6'), top = mat.body('top', '#8fa6aa');
  const line = mat.line(CYAN, 1.0), lineP = mat.line(PINK, 1.0);
  const L = (q) => Object.assign({ w: 0.04, d: 0.012, mat: line, fringe: 1.15 }, q);
  // feet ring
  const feet = meshAt(boxUV(new THREE.CylinderGeometry(1.18, 1.22, 0.12, 6), 1.6), [deep, top, deep], V3(0, 0.06, 0)); feet.rotation.y = Math.PI / 6; g.add(feet);
  // lower tier + its circuit line on the 3 camera faces
  const F1 = stoneTier(g, r, 1.12, 0.12, 0.52, 3, [side, side2], deep, top, [-0.2, 0.06, 0.2]);
  for (const k of [5, 0, 1]) { const f = F1(k);
    glowPath(g, [facePt(f, -0.56, 0.06), facePt(f, -0.2, 0.06), facePt(f, -0.12, -0.1), facePt(f, 0.12, -0.1), facePt(f, 0.2, 0.06), facePt(f, 0.56, 0.06)], f.n, L({ off: 0.03 }));
    glowPath(g, [facePt(f, 0, -0.1), facePt(f, 0, -0.18)], f.n, L({ off: 0.03 })); }
  // upper tier
  const F2 = stoneTier(g, r, 0.8, 0.52, 0.78, 2, [side2, side], deep, top);
  for (const k of [5, 0, 1]) { const f = F2(k); glowPath(g, [facePt(f, -0.3, 0), facePt(f, 0.3, 0)], f.n, L({ off: 0.03, w: 0.034 })); }
  glowPath(g, [5, 0, 1, 2].map(k => hexCorner(1.12 * AP, 0.525, k)), V3(0, 1, 0), L({ w: 0.03, fringe: 1.2 }));
  // top plate: inset hex with a circuit ring
  const plateM = meshAt(boxUV(new THREE.CylinderGeometry(0.66, 0.7, 0.05, 6), 1.6), [deep, mat.body('deep', '#6f8a90'), deep], V3(0, 0.8, 0)); plateM.rotation.y = Math.PI / 6; g.add(plateM);
  glowPoly(g, Array.from({ length: 6 }, (_, k) => hexCorner(0.56 * AP, 0.83, k)), V3(0, 1, 0), L({ w: 0.03 }));
  // pylons at the lower tier corners (front ones lower, pink tips; back ones taller, cyan-white tips)
  for (let k = 0; k < 6; k++) {
    const c = hexCorner(1.0 * AP, 0, k), front = c.z > 0.3, hgt = front ? 0.62 : 0.86;
    const p = new THREE.Mesh(boxUV(new THREE.CylinderGeometry(0.075, 0.1, hgt, 4), 2), [side, top, deep]); p.position.set(c.x, 0.52 + hgt / 2, c.z); p.rotation.y = Math.PI / 4 + k * Math.PI / 3; g.add(p);
    const cap = new THREE.Mesh(chiselBox(0.2, 0.06, 0.2, r, 1, 1, 0.6), boxMats(deep, top)); cap.position.set(c.x, 0.52 + hgt + 0.03, c.z); cap.rotation.y = k * Math.PI / 3; g.add(cap);
    const col = front ? PINK : '#d8fcff';
    const gem = new THREE.Mesh(bipyramid(4, 0.07, 0.13, 0.08), mat.crystal(col, 0.9, 0.85)); gem.position.set(c.x, 0.52 + hgt + 0.16, c.z); gem.userData.glow = true; gem.userData.part = 'tip'; g.add(gem);
    glowCore(g, [c.x, 0.52 + hgt + 0.16, c.z], [[0.16, col, 0.5], [0.07, '#ffffff', 0.8]], 'tipcore', 0.05);
    if (c.z > -0.2) glowPath(g, [V3(c.x, 0.58, c.z + 0.085), V3(c.x, 0.52 + hgt - 0.05, c.z + 0.085)], V3(0, 0, 1), L({ w: 0.028, mat: front ? lineP : line }));
  }
  // everything so far is static: merge it (one mesh per material = a fast bake); the movers below are added after, never merged
  mergeByMaterial(g);
  // core: hex diamond + white glow; a flat pink ring with 3 beads
  const dia = new THREE.Mesh(bipyramid(6, 0.24, 0.3, 0.3), mat.crystal('#e6feff', 0.85, 0.85)); dia.position.set(0, 1.18, 0); dia.userData.glow = true; dia.userData.part = 'core'; g.add(dia);
  glowCore(g, [0, 1.18, 0], [[0.5, CYAN, 0.2], [0.16, '#ffffff', 0.55]], 'corelight', 0.3);
  const ring = new THREE.Group(); ring.position.set(0, 0.9, 0); g.add(ring);
  const tor = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.02, 4, 64), lineP); tor.rotation.x = Math.PI / 2; tor.userData.glow = true; tor.userData.part = 'ring'; ring.add(tor);
  const beads = [];
  for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(new THREE.OctahedronGeometry(0.05), mat.crystal('#ffd0ee', 1.0, 0.9)); b.userData.glow = true; b.userData.part = 'bead'; ring.add(b); beads.push(b); }
  // frame k of 8: the diamond turns 60 / 8 deg a frame (6-fold: frame 8 = frame 0), the beads 120 / 8 deg (3-fold)
  const setFrame = (k) => {
    dia.rotation.y = k * (Math.PI / 3) / 8;
    beads.forEach((b, i) => { const a = i * 2 * Math.PI / 3 + k * (2 * Math.PI / 3) / 8; b.position.set(Math.sin(a) * 0.5, 0, Math.cos(a) * 0.5); });
    g.updateMatrixWorld(true);
  };
  setFrame(o.frame ?? 0);
  g.userData = { setFrame, anchors: { core: [0, 1.18, 0], base: [0, 0, 0] } };
  return g;
}
