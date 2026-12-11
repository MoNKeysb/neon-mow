// batch-4 helpers (not kit): prisms from 2D outlines. Shape points are [x, z] in world units (z toward the player); extruded from y0 to y1.
import { THREE } from '../style-frozen.js';
export function prismXZ(pts, y0, y1, bevel = 0.03) {
  const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(s, { depth: y1 - y0 - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 1, curveSegments: 1 });
  g.rotateX(-Math.PI / 2); g.translate(0, y0 + bevel, 0); return g; // after rotateX(-90): shape (x, -z) -> world (x, z); extrude depth -> +y
}
export const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
// a frame copy of geometry rotated about y (UVs carried along): for rotation-symmetric movers
export function rotY(geo, a) { const c = geo.clone(); c.applyMatrix4(new THREE.Matrix4().makeRotationY(a)); return c; }
