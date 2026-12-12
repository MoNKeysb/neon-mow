// A deliberately BAD model (built-in sample of model-lab.html, and the fail case of tests/render3d/model-lab.test.js): it breaks the
// contract the way a first GPT answer often does. The lab must refuse it with readable reasons:
// Math.random (not deterministic), its own material (not the kit's), a 6144-triangle sphere (base budget 4000), a loop that does not
// close (the gem turns 100 deg in 8 frames but repeats every 90), and a body far too saturated and bright.
import { THREE, mat, glowCore } from '../style-frozen.js';

export const meta = { id: 'bad_example', kind: 'base', name: '错误示范', version: 1, frames: { n: 8, what: '宝石转动（接不上）' } };

export function build(o = {}) {
  const g = new THREE.Group();
  const own = new THREE.MeshStandardMaterial({ color: '#ff00ff', emissive: '#ff00ff', emissiveIntensity: 0.5 }); // not a kit material
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1.1, 64, 48), own); ball.position.y = 1.1 + Math.random() * 0.01; g.add(ball);
  const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.3), mat.crystal('#44eeff', 0.9, 0.85)); gem.position.set(0, 2.4, 0); gem.userData.glow = true; gem.userData.part = 'gem'; g.add(gem);
  glowCore(g, [0, 2.4, 0], [[0.4, '#44eeff', 0.3], [0.15, '#ffffff', 0.6]], 'core', 0.2);
  const setFrame = (k) => { gem.rotation.y = k * (100 / 8) * Math.PI / 180; g.updateMatrixWorld(true); };
  setFrame(0);
  g.userData = { setFrame, anchors: { core: [0, 2.4, 0], base: [0, 0, 0] } };
  return g;
}
