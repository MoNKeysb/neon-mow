// 母巢女王 v5 (elite). v4 structure and circuit, one bake (385 px) shown from 110 pt to 192 pt; colour and light of the replica v1 (mint #5dff7a). v4: hive_queen_v4.js
// Circuit back to the replica density: lower tier 4 lines a face (ring, centre drop, two steps that wrap the corners), sloped-band ring,
// upper tier 3 (inverted trapezoid, riser, corner verticals), rim ring, pillar-base frames, pit-floor light. Wall lines only on the 3 faces the game camera sees. Egg = translucent faceted shell + soft white-hot core.
import { THREE, rng, mat, AP, COLOR, chiselBox, boxUV, boxMats, faceFrame, placeOnFace, facePt, glowPath, glowPoly, glowCore, goldberg, mergeByMaterial, screenFor, LINE } from '../style-frozen.js';

export const meta = { id: 'hive_queen', name: '母巢女王', tier: 'elite', size: 1.5, fit: 0.785, fitChange: { from: 0.8, to: 0.785, shrinkPct: 1.9, why: 'heightVs2D 1.09 -> 1.07', ruling: '12-11 review 3: accepted, no exception needed' }, /* v1.4: 0.8 -> 0.785 */ px: 385, cls: 'stone', defColor: '#b6ff00', color: '#5dff7a',
  exempt: { M4hue: '玩家决定（v4、v5）：女王主色用绿，不跟数据色 #b6ff00；v5 改用复刻第 1 版的薄荷绿 #5dff7a。顾问 M4 色相规则对女王豁免' } };
export const COLORS = { v5: '#5dff7a' };

export function build(o = {}) {
  const G = o.color || meta.color, g = new THREE.Group(), r = rng(11), scr = screenFor(meta);
  const PT = o.pt ?? LINE.main, D = 0.012, OFF = o.off ?? 0.03, CH = o.chisel ?? 1.8, FR = o.fringe ?? 1.15; // line core in screen points at 110 pt; height above the stone
  const deep = mat.body('deep'), side = mat.body('side'), side2 = mat.body('side', '#a3a7a0'), top = mat.body('top');
  const gold = mat.gold(COLOR.SHAFT, o.shaftR ?? 0.35, 0, o.shaftM ?? 0.6, o.shaftE ?? 1.3), goldTip = mat.gold(COLOR.GOLD_TIP, 0.25, 0.3), goldWorn = mat.goldWorn('#b9a24a');
  const line = mat.line(G, o.lineK ?? 1.0, undefined, 1.0);
  const L = (opt) => Object.assign({ pt: PT, d: D, mat: line, fringe: FR }, opt);
  const add = (geo, m, p, rot) => { const ob = new THREE.Mesh(geo, m); if (p) ob.position.set(...p); if (rot) ob.rotation.set(...rot); g.add(ob); return ob; };
  const hex = (R, y0, y1, mSide, rt = R, mTop = top) => add(boxUV(new THREE.CylinderGeometry(rt, R, y1 - y0, 6), 1.6), [mSide, mTop, deep], [0, (y0 + y1) / 2, 0], [0, Math.PI / 6, 0]);
  // stone blocks on face k: column edges in u (fractions of the side), row edges in v (world, from the face centre)
  const blocks = (k, ap, y, sideLen, cols, rowsV, depth, mats, amt = 1, seg = [3, 2]) => {
    const f = faceFrame(k, ap, y), gap = 0.022, bw = (sideLen - gap * (cols + 1)) / cols;
    for (let i = 0; i < cols; i++) for (let j = 0; j < rowsV.length - 1; j++) { const v0 = rowsV[j] + gap / 2, v1 = rowsV[j + 1] - gap / 2, m = mats[(i + j + k) % mats.length];
      const b = new THREE.Mesh(chiselBox(bw, v1 - v0, depth, r, seg[0], seg[1], amt * CH), boxMats(m, j < rowsV.length - 2 ? deep : top)); // a top face inside a seam stays dark (it would widen the line in it)
      placeOnFace(b, f, -sideLen / 2 + gap + bw / 2 + i * (bw + gap), (v0 + v1) / 2, -depth / 2 + 0.02); b.rotateX((r() - 0.5) * 0.03); b.rotateY((r() - 0.5) * 0.04); g.add(b); }
    return f; };
  const corner = (ap, y, k) => { const a = k * Math.PI / 3 - Math.PI / 6, rr = ap / AP; return new THREE.Vector3(Math.sin(a) * rr, y, Math.cos(a) * rr); }; // corner between face k-1 and k
  const hexRing = (ap, y) => Array.from({ length: 6 }, (_, k) => corner(ap, y, k));
  const radialN = (tiltUp = 0) => (i, p) => new THREE.Vector3(p.x, 0, p.z).normalize().multiplyScalar(Math.cos(tiltUp)).add(new THREE.Vector3(0, Math.sin(tiltUp), 0));
  const onFace = (f, uv, lift = 0) => uv.map(([u, v]) => facePt(f, u, v, lift));

  // feet
  for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3, x = Math.sin(a) * 1.02, z = Math.cos(a) * 1.02;
    add(boxUV(new THREE.CylinderGeometry(0.15, 0.21, 0.2, 4), 2), [side, top, deep], [x, 0.18, z], [0, a + Math.PI / 4, 0]);
    add(chiselBox(0.38, 0.09, 0.38, r, 1, 1, 0.6), boxMats(deep, top), [x, 0.045, z], [0, a, 0]); }
  // Lines are drawn only on the faces the game camera sees (5 = front-left, 0 = front, 1 = front-right); they end at the silhouette corners 5 and 2.
  const VIS = [5, 0, 1], nAvg = (a, b) => a.n.clone().add(b.n).normalize();

  // ---- lower tier (taller than v3: at 110 pt two horizontal lines on a 60 deg face need 0.3 units between them)
  const R1 = 1.3, y1a = 0.27, y1b = 0.78, ym1 = (y1a + y1b) / 2, hh1 = (y1b - y1a) / 2, vRing = 0.165, vStep = -0.215, uStep = 0.325;
  hex(R1 * 0.96, y1a, y1b, deep);
  for (let k = 0; k < 6; k++) blocks(k, R1 * AP, ym1, R1, 4, [-hh1, vRing, hh1], 0.2, [side, side2], 1, [2, 2]); // 4 columns: drop and steps run in the vertical seams
  const F1 = k => faceFrame((k + 6) % 6, R1 * AP, ym1);
  glowPath(g, [5, 0, 1, 2].map(k => corner(R1 * AP, ym1 + vRing, k)), (i) => i === 0 ? F1(5).n : i === 3 ? F1(1).n : nAvg(F1(i + 4), F1(i + 5)), L({ name: 'lower ring', off: OFF }));
  for (const k of VIS) { const f = F1(k);
    glowPath(g, onFace(f, [[0, vRing], [0, -hh1 + 0.035]]), f.n, L({ name: 'lower drop ' + k, off: OFF })); }
  // steps: down from the ring, out along the lower seam and round the corner, back up into the ring on the next face; at the silhouette they run off the edge
  for (const k of [0, 1, 2, 5]) { const a = F1(k - 1), b = F1(k), c = corner(R1 * AP, ym1 + vStep, k), pts = [], nn = [];
    if (VIS.includes((k + 5) % 6)) { pts.push(...onFace(a, [[uStep, vRing], [uStep, vStep]])); nn.push(a.n, a.n); }
    pts.push(c); nn.push(VIS.includes((k + 5) % 6) && VIS.includes(k) ? nAvg(a, b) : VIS.includes(k) ? b.n : a.n);
    if (VIS.includes(k)) { pts.push(...onFace(b, [[-uStep, vStep], [-uStep, vRing]])); nn.push(b.n, b.n); }
    glowPath(g, pts, i => nn[i], L({ name: 'lower step c' + k, off: OFF })); }

  // ---- sloped band with its ring
  const yb = 0.92, Rb = 1.12, tilt = Math.atan2((R1 - Rb) * AP, yb - y1b), apS = (R1 + Rb) / 2 * AP, yS = (y1b + yb) / 2;
  hex(R1, y1b, yb, deep, Rb); // faces the key light: deep tone keeps it from going pale
  glowPath(g, [5, 0, 1, 2].map(k => corner(apS, yS, k)), radialN(tilt), L({ name: 'slope ring', d: 0.01 }));

  // ---- upper tier: inverted trapezoid + riser on each face, vertical lines on the two front corners
  const R2 = 1.1, y2a = yb, y2b = 1.28, yt = 1.35, Rt = 1.0, ym2 = (y2a + y2b) / 2, hh2 = (y2b - y2a) / 2, vT = -0.02;
  hex(R2 * 0.96, y2a, y2b, deep);
  for (let k = 0; k < 6; k++) blocks(k, R2 * AP, ym2, R2, 2, [-hh2, hh2], 0.2, [side2, side], 0.6);
  const F2 = k => faceFrame((k + 6) % 6, R2 * AP, ym2);
  for (const k of VIS) { const f = F2(k);
    // inverted trapezoid on the front face; on the 60 deg faces its legs would run parallel to the slope ring 3 pt away, so there it is a bar
    glowPath(g, onFace(f, k === 0 ? [[-0.26, -hh2 + 0.08], [-0.2, vT], [0.2, vT], [0.26, -hh2 + 0.08]] : [[-0.24, vT], [0.24, vT]]), f.n, L({ name: 'upper trapezoid ' + k, off: OFF }));
    glowPath(g, onFace(f, [[0, vT], [0, hh2 - 0.03]]), f.n, L({ name: 'upper riser ' + k, off: OFF })); }
  for (const k of [0, 1]) glowPath(g, [corner(R2 * AP, ym2 - hh2 + 0.03, k), corner(R2 * AP, ym2 + hh2 - 0.03, k)], nAvg(F2(k - 1), F2(k)), L({ name: 'upper corner ' + k, off: OFF }));
  hex(R2, y2b, yt, top, Rt);
  add(boxUV(new THREE.CylinderGeometry(Rt, Rt, 0.02, 6), 1.6), [top, top, deep], [0, yt, 0], [0, Math.PI / 6, 0]);

  // ---- inner rim wall around the pit; glowing ring on the inner edge of its top
  const Ri = 0.74, yr = yt + 0.16;
  for (let k = 0; k < 6; k++) blocks(k, Ri * AP, (yt + yr) / 2, Ri, 2, [-(yr - yt) / 2, (yr - yt) / 2], 0.14, [side, side2], 0.6, [2, 1]);
  add(boxUV(new THREE.CylinderGeometry(Ri * 0.82, Ri * 0.82, 0.04, 6), 2), [deep, top, deep], [0, yr - 0.02, 0], [0, Math.PI / 6, 0]);
  const apRim = Ri * 0.82 * AP - 0.035; glowPath(g, [4, 5, 0, 1, 2, 3].map(k => corner(apRim, yr, k)), [0, 1, 0], L({ name: 'rim ring', d: 0.008 })); // open at the back: seen through the glass egg it read as a bar
  // pit floor light (dim emissive plate; its halo fills the pit)
  const pit = add(new THREE.CylinderGeometry(Ri * 0.66, Ri * 0.66, 0.03, 6), mat.line(G, 0.22, 0.2, 1.4), [0, yr - 0.008, 0], [0, Math.PI / 6, 0]); pit.userData.glow = true; pit.userData.part = 'pit';
  // cradle claws
  for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3; const c = add(chiselBox(0.13, 0.24, 0.1, r, 1, 1, 0.5), boxMats(side, top), [Math.sin(a) * 0.43, yr + 0.1, Math.cos(a) * 0.43]); c.rotation.set(0, a, 0); c.rotateX(-0.3); }
  // ---- gold obelisks (oblique-cut bright tip) on worn-gold plinths with a glowing frame
  for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + k * Math.PI / 3, R = 0.86, x = Math.sin(a) * R, z = Math.cos(a) * R, ox = Math.sin(a), oz = Math.cos(a);
    add(boxUV(chiselBox(0.28, 0.09, 0.28, r, 1, 1, 0.3), 2), goldWorn, [x, yt + 0.045, z], [0, a, 0]);
    const h = 0.105, cu = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)), cr = new THREE.Vector3(ox, 0, oz), c0 = new THREE.Vector3(x, yt + 0.092, z);
    glowPoly(g, [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) => c0.clone().addScaledVector(cu, p * h).addScaledVector(cr, q * h)), [0, 1, 0], L({ name: 'plinth frame ' + k, d: 0.006, pt: PT * 0.85 }));
    const Ls = 0.74, geo = new THREE.CylinderGeometry(0.062, 0.095, Ls, 4, 1); geo.rotateY(a + Math.PI / 4); const P = geo.attributes.position;
    for (let i = 0; i < P.count; i++) if (P.getY(i) > Ls / 2 - 1e-4) P.setY(i, P.getY(i) - 1.25 * (P.getX(i) * ox + P.getZ(i) * oz) - 0.09); // cut plane leans outward
    geo.computeVertexNormals(); const pl = add(geo, [gold, goldTip, gold], [x, yt + 0.098 + Ls / 2, z]); pl.userData.part = 'pillar'; }

  // ---- egg: translucent pentagon/hexagon shell; soft white-hot core that fades to the colour (camera-facing gradient layers)
  const eggY = yr + 0.42, eggS = [0.36, 0.47, 0.36], egg = goldberg(1), EP = egg.attributes.position;
  for (let i = 0; i < EP.count; i++) { const y = EP.getY(i), k = y > 0 ? 1 - 0.08 * y : 1 - 0.03 * y; EP.setXYZ(i, EP.getX(i) * eggS[0] * k, y * eggS[1], EP.getZ(i) * eggS[2] * k); }
  egg.computeVertexNormals();
  const mix = (c, w, k) => '#' + new THREE.Color(c).lerp(new THREE.Color(w), k).getHexString();
  const shell = add(egg, mat.crystal(o.shellC ?? '#2ee860', o.shellK ?? 0.06, o.shellA ?? 0.62, 1.0, o.shellR ?? 0.7, o.shellE ?? 0.2), [0, eggY, 0]); shell.userData.glow = true; shell.userData.part = 'egg'; shell.renderOrder = 3;
  const cy = eggY - 0.03, E = o.egg || [[0.46, G, 0.08], [0.3, '#90ffa8', 0.08], [0.17, '#b0ffc2', 0.09], [0.1, '#d4ffde', 0.12]];
  glowCore(g, [0, cy, 0], E, 'core', 0.36);

  // amber ring on the ground
  const ring = add(new THREE.TorusGeometry(1.34, o.ringR ?? 0.016, 4, 64), mat.line(COLOR.RING, o.ringK ?? 1.3, 0, 1.0), [0, 0.035, 0], [Math.PI / 2, 0, 0]); ring.userData.glow = true; ring.userData.part = 'ring';

  // width samples for the FWHM check (front and 60 deg faces, horizontal and vertical lines)
  const samples = [], f0 = faceFrame(0, R1 * AP, ym1), f5 = faceFrame(5, R1 * AP, ym1), u0 = faceFrame(0, R2 * AP, ym2), u5 = faceFrame(5, R2 * AP, ym2);
  const sp = (n, f, a, b) => samples.push([n, facePt(f, ...a, OFF + D), facePt(f, ...b, OFF + D)]);
  sp('lower ring front (horiz)', f0, [0.12, vRing], [0.2, vRing]); sp('lower drop front (vert)', f0, [0, -0.06], [0, -0.1]); sp('lower step front (horiz)', f0, [0.45, vStep], [0.55, vStep]);
  sp('lower step front (vert)', f0, [uStep, 0], [uStep, -0.04]); sp('lower ring left60', f5, [0.0, vRing], [0.08, vRing]); sp('lower step left60 (vert)', f5, [uStep, 0], [uStep, -0.04]);
  sp('upper trapezoid top (horiz)', u0, [0.08, vT], [0.15, vT]); sp('upper riser (vert)', u0, [0, 0.02], [0, 0.06]); sp('upper corner (vert)', u0, [-0.55, 0.0], [-0.55, 0.04]); sp('upper trapezoid left60 (horiz)', u5, [0.05, vT], [0.12, vT]);
  if (o.merge !== false) mergeByMaterial(g);
  g.userData = { anchors: { core: [0, cy, 0], top: [0, eggY + eggS[1], 0], base: [0, 0, 0] }, samples, paths: g.userData.paths, lineW: { pt: PT, d: D }, egg: { y: cy, rx: eggS[0], ry: eggS[1] }, color: G };
  return g;
}
