// 裂变体 splitter v1 (normal, mechanical). 3d.md: hex prism (r 0.42, h 0.55) + a slanted glowing crack plate; the 2D "halves breathe apart" is dropped.
// 2D art (D.splitter): a pointy hex cut by a zigzag fault [0,-31] [5,-14] [-4,0] [5,14] [0,31]; a small light hex on each half; a core in each half.
// 3D: the two halves are separate gunmetal prisms with the zigzag cut, leaning a little apart; between them a violet crystal slab (the fault)
// stands proud of the top. Lines: each half's outer top rim (main colour), the fault's top edge on the slab (light). Each half's small hex is a lit
// lamp (no line area). Static.
import { THREE, mat, glowPath, glowCore, mergeByMaterial, screenFor } from '../style-frozen.js';
import { pxOf, ptAt } from '../style-ext.js';
import { prismXZ } from './_b4.js';

export const meta = { id: 'splitter', name: '裂变体', tier: 'normal', dataSize: 1, size: 1, fit: 0.46, cls: 'mechanical', defColor: '#b04dff', color: '#b04dff', shape: 'hex', preview: [80, 107], version: 1 };
meta.px = pxOf(meta);
export const FAULT = [[0, -31], [5, -14], [-4, 0], [5, 14], [0, 31]].map(([x, y]) => [x / 30, y / 30]); // shared with the shard (same crack)

export function build(o = {}) {
  const C = meta.color, g = new THREE.Group(); screenFor(meta);
  const PT = ptAt(meta, o.pt ?? 1.08), D = 0.01, line = mat.line(C, o.lineK ?? 1.3, o.white ?? 0.15, 1.0), light = mat.line('#e6c8ff', 1.1, 0.45, 1.0);
  const T = '#93a39a', MT = o.metal ?? 0.6, side = mat.body('side', T, MT), top = mat.body('top', T, MT);
  const R = 31 / 30, hx = [0, 1, 2, 3, 4, 5].map(i => { const a = -Math.PI / 2 + i * Math.PI / 3; return [Math.cos(a) * R, Math.sin(a) * R]; }); // [0] back, [3] front
  const H = o.H ?? 0.62, GAP = o.gap ?? 0.07, lean = o.lean ?? 0.07, LO = { pt: PT, d: D, mat: line, fringe: 1.15 };
  const halves = [];
  for (const s of [-1, 1]) { // s -1: left half (hex vertices 4, 5 on x < 0)
    const outer = s < 0 ? [hx[0], hx[5], hx[4], hx[3]] : [hx[3], hx[2], hx[1], hx[0]], fault = (s < 0 ? FAULT.slice().reverse() : FAULT).slice(1, -1);
    const h = new THREE.Group(), poly = outer.concat(fault);
    h.add(new THREE.Mesh(prismXZ(poly, 0, H, 0.035), [side, top]));
    // outer top rim (main colour): the three outer edges, inset
    const ins = o.ins ?? 0.04, rim = outer.map(([x, z], i) => { const c = [s * 0.45, 0], dx = c[0] - x, dz = c[1] - z, l = Math.hypot(dx, dz); return new THREE.Vector3(x + dx / l * ins, H + 0.001, z + dz / l * ins); });
    const r0 = rim[0].clone().lerp(rim[1], o.r0 ?? 0.18), r3 = rim[3].clone().lerp(rim[2], o.r0 ?? 0.18);
    glowPath(h, [r0, rim[1], rim[2], r3], [0, 1, 0], Object.assign({ name: 'rim ' + s }, LO));
    // small light hex = a lit lamp on the half's top (2D hexP(5.5, +-13, 0))
    const lr = o.lampR ?? 0.22, lp = []; for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; lp.push([s * 0.47 + Math.cos(a) * lr, Math.sin(a) * lr]); }
    const lamp = new THREE.Mesh(prismXZ(lp, H - 0.01, H + 0.012, 0), mat.line('#c98bff', o.lampK ?? 1.3, 0.22, 1.0)); lamp.userData.glow = true; lamp.userData.part = 'lamp'; h.add(lamp);
    h.position.x = s * GAP / 2; h.rotation.z = -s * lean; halves.push(h); g.add(h); }
  // the fault: a violet crystal slab along the zigzag, standing above the halves
  const W = o.slabW ?? 0.07, band = FAULT.map(([x, z]) => [x - W / 2, z]).concat(FAULT.slice().reverse().map(([x, z]) => [x + W / 2, z]));
  const slab = new THREE.Mesh(prismXZ(band, 0.04, H + (o.slabUp ?? 0.16), 0.0), mat.crystal(o.glassC ?? '#9a3ce0', o.glassK ?? 0.9, 0.85, 1.0, 0.35, 0.6));
  slab.userData.glow = true; slab.userData.part = 'crystal'; slab.renderOrder = 3; g.add(slab);
  const fy = H + (o.slabUp ?? 0.16) + 0.004, fpts = FAULT.map(([x, z], i) => new THREE.Vector3(x, fy, z)).slice(o.fa ?? 0, o.fb ?? 5);
  glowPath(g, fpts.map((p, i) => i === 0 ? p.clone().lerp(fpts[1], 0.2) : i === fpts.length - 1 ? p.clone().lerp(fpts[i - 1], 0.2) : p), [0, 1, 0], { pt: PT, d: D, mat: light, fringe: 1.15, name: 'fault' });
  for (const s of [-1, 1]) glowCore(g, [s * 0.47, H + 0.06, 0], o.core || [[0.3, C, 0.05], [0.14, '#ecd0ff', 0.08], [0.06, '#ffffff', 0.14]], 'core', 0.3);
  if (o.merge !== false) for (const h of halves) mergeByMaterial(h);
  if (o.merge !== false) mergeByMaterial(g);
  g.updateMatrixWorld(true); const paths = [], wp = p => new THREE.Vector3(...p);
  g.traverse(c => { if (c.userData && c.userData.paths && c !== g) for (const q of c.userData.paths) paths.push(Object.assign({}, q, { pts: q.pts.map(p => wp(p).applyMatrix4(c.matrixWorld).toArray()) })); });
  const ud = g.userData, hR = halves[1], sA = wp([0.9 - 0.08, H + 0.012, -0.2]).applyMatrix4(hR.matrixWorld), sB = wp([0.9 - 0.08, H + 0.012, 0.2]).applyMatrix4(hR.matrixWorld);
  g.userData = { anchors: { core: [0, H, 0], top: [0, H + 0.2, 0], base: [0, 0, 0] }, paths: [...(ud.paths || []), ...paths], lineW: { pt: PT, d: D }, color: C,
    samples: [['right rim (side edge)', sA.toArray(), sB.toArray()]], thinnest: 0.15 };
  return g;
}
