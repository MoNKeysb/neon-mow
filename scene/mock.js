// scene-preview copy of D:/glory/tmp/scene3d/mock.js (design mockup, not game code). Change vs the original: ST.opt.forceAim (the 瞄準 toggle).
import { crestPts } from './v3.js';
import { makeIce5, ICE5 } from './ice5.js';
// Scene / base mockups (design round, not game code). Loaded as a module into the served game page; uses the game's
// own frozen kit instance (same URL as G.Model3D imports), so lights, materials, glow post and programs are the shipped ones.
import { THREE, mat, sceneFor, bakeCanvas, bakeFrame, glowPath, glowPoly, glowCore, chiselBox, boxUV, boxMats, faceFrame, placeOnFace,
  facePt, goldberg, rng, AP, countTris, boxOf, renderer } from '../src/render3d/style-frozen.js';
import { bipyramid, plate } from '../src/render3d/style-ext.js';
import { bakeScene, SCENES } from './board.js';

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const CYAN = '#44eeff', PINK = '#ff33aa', MINT = '#7dffd8';
const T = {}; // timings
const now = () => performance.now();
const meshAt = (geo, m, p) => { const o = new THREE.Mesh(geo, m); o.position.copy(p); return o; };
function gpuSync() { const gl = renderer().getContext(), q = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, q); }

// ======================================================================= BASE (A1 / A2)
// model units: radius ~1.1; y up; front = +z (camera side). Lines only on faces 5, 0, 1 (the ones the camera sees).
function hexCorner(ap, y, k) { const a = k * Math.PI / 3 - Math.PI / 6, rr = ap / AP; return V3(Math.sin(a) * rr, y, Math.cos(a) * rr); }
function stoneTier(g, r, R, y0, y1, cols, mats, deep, top, rowsV) {
  const ap = R * AP, ym = (y0 + y1) / 2, hh = (y1 - y0) / 2, gap = 0.02;
  g.add(meshAt(boxUV(new THREE.CylinderGeometry(R * 0.97, R * 0.97, y1 - y0, 6), 1.6), [deep, top, deep], V3(0, ym, 0)));
  g.children[g.children.length - 1].rotation.y = Math.PI / 6;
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
function hexTopRing(g, R, y, m, w = 0.035, faces = [5, 0, 1, 2]) {
  glowPath(g, faces.map(k => hexCorner(R * AP, y, k)), V3(0, 1, 0), { w, d: 0.012, mat: m, fringe: 1.2 });
}
// A1: target-like hex pedestal: two chiselled stone tiers, 6 pylons with crystal tips (back cyan-white, front pink),
// a floating hex diamond core inside a flat pink ring. 8 frames: the core turns 60 deg (6-fold, seamless), ring beads run 120 deg.
export function buildA1() {
  const g = new THREE.Group(), r = rng(31);
  const deep = mat.body('deep', '#8fa6aa'), side = mat.body('side', '#8fa6aa'), side2 = mat.body('side', '#9aa9a6'), top = mat.body('top', '#8fa6aa');
  const line = mat.line(CYAN, 1.0), lineP = mat.line(PINK, 1.0);
  const L = (o) => Object.assign({ w: 0.04, d: 0.012, mat: line, fringe: 1.15 }, o);
  // feet ring
  g.add(meshAt(boxUV(new THREE.CylinderGeometry(1.18, 1.22, 0.12, 6), 1.6), [deep, top, deep], V3(0, 0.06, 0)));
  g.children[0].rotation.y = Math.PI / 6;
  // lower tier
  const F1 = stoneTier(g, r, 1.12, 0.12, 0.52, 3, [side, side2], deep, top, [-0.2, 0.06, 0.2]);
  for (const k of [5, 0, 1]) { const f = F1(k);
    glowPath(g, [facePt(f, -0.56, 0.06), facePt(f, -0.2, 0.06), facePt(f, -0.12, -0.1), facePt(f, 0.12, -0.1), facePt(f, 0.2, 0.06), facePt(f, 0.56, 0.06)], f.n, L({ off: 0.03 }));
    glowPath(g, [facePt(f, 0, -0.1), facePt(f, 0, -0.18)], f.n, L({ off: 0.03 }));
  }
  // upper tier
  const F2 = stoneTier(g, r, 0.8, 0.52, 0.78, 2, [side2, side], deep, top);
  for (const k of [5, 0, 1]) { const f = F2(k); glowPath(g, [facePt(f, -0.3, 0), facePt(f, 0.3, 0)], f.n, L({ off: 0.03, w: 0.034 })); }
  hexTopRing(g, 1.12, 0.525, line, 0.03);
  // top plate: inset hex with a circuit ring
  const plateM = new THREE.Mesh(boxUV(new THREE.CylinderGeometry(0.66, 0.7, 0.05, 6), 1.6), [deep, mat.body('deep', '#6f8a90'), deep]); plateM.position.set(0, 0.8, 0); plateM.rotation.y = Math.PI / 6; g.add(plateM);
  glowPoly(g, Array.from({ length: 6 }, (_, k) => hexCorner(0.56 * AP, 0.83, k)), V3(0, 1, 0), L({ w: 0.03 }));
  // pylons at the lower tier corners
  for (let k = 0; k < 6; k++) {
    const c = hexCorner(1.0 * AP, 0, k), front = c.z > 0.3, hgt = front ? 0.62 : 0.86;
    const p = new THREE.Mesh(boxUV(new THREE.CylinderGeometry(0.075, 0.1, hgt, 4), 2), [side, top, deep]); p.position.set(c.x, 0.52 + hgt / 2, c.z); p.rotation.y = Math.PI / 4 + k * Math.PI / 3; g.add(p);
    const cap = new THREE.Mesh(chiselBox(0.2, 0.06, 0.2, r, 1, 1, 0.6), boxMats(deep, top)); cap.position.set(c.x, 0.52 + hgt + 0.03, c.z); cap.rotation.y = k * Math.PI / 3; g.add(cap);
    const col = front ? PINK : '#d8fcff';
    const gem = new THREE.Mesh(bipyramid(4, 0.07, 0.13, 0.08), mat.crystal(col, 0.9, 0.85)); gem.position.set(c.x, 0.52 + hgt + 0.16, c.z); gem.userData.glow = true; gem.userData.part = 'tip'; g.add(gem);
    glowCore(g, [c.x, 0.52 + hgt + 0.16, c.z], [[0.16, col, 0.5], [0.07, '#ffffff', 0.8]], 'tipcore', 0.05);
    // a vertical line on the pylon face toward the camera
    if (c.z > -0.2) glowPath(g, [V3(c.x, 0.58, c.z + 0.085), V3(c.x, 0.52 + hgt - 0.05, c.z + 0.085)], V3(0, 0, 1), L({ w: 0.028, mat: front ? lineP : line }));
  }
  // core: hex diamond + white glow, pink ring with 3 beads
  const core = new THREE.Group(); core.position.set(0, 1.18, 0); g.add(core);
  const dia = new THREE.Mesh(bipyramid(6, 0.24, 0.3, 0.3), mat.crystal('#e6feff', 0.85, 0.85)); dia.userData.glow = true; dia.userData.part = 'core'; core.add(dia);
  glowCore(g, [0, 1.18, 0], [[0.5, CYAN, 0.2], [0.16, '#ffffff', 0.55]], 'corelight', 0.3);
  const ring = new THREE.Group(); ring.position.set(0, 0.9, 0); g.add(ring);
  const tor = new THREE.Mesh(new THREE.TorusGeometry(0.5, 0.02, 4, 64), lineP); tor.rotation.x = Math.PI / 2; tor.userData.glow = true; tor.userData.part = 'ring'; ring.add(tor);
  const beads = [];
  for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(new THREE.OctahedronGeometry(0.05), mat.crystal('#ffd0ee', 1.0, 0.9)); b.userData.glow = true; b.userData.part = 'bead'; ring.add(b); beads.push(b); }
  g.userData.setFrame = (k) => {
    dia.rotation.y = k * (Math.PI / 3) / 8;
    beads.forEach((b, i) => { const a = i * 2 * Math.PI / 3 + k * (2 * Math.PI / 3) / 8; b.position.set(Math.sin(a) * 0.5, 0, Math.cos(a) * 0.5); });
  };
  g.userData.setFrame(0);
  return g;
}
// A2: 能量井 — a low wide hex dais with a stone well (6 chiselled wall blocks) whose floor glows; a cyan faceted orb floats
// above it inside two crossed orbit rings (cyan / pink, 3 beads each); 3 stone fins with pink crystal tips (back, and the two sides).
// Lower and wider than A1 so it sits inside the 66 px row; the orb is the 'heart' the enemies march at.
export function buildA2() {
  const g = new THREE.Group(), r = rng(47);
  const deep = mat.body('deep', '#8fa6aa'), side = mat.body('side', '#8fa6aa'), side2 = mat.body('side', '#9aa9a6'), top = mat.body('top', '#8fa6aa');
  const line = mat.line(CYAN, 1.0), lineP = mat.line(PINK, 1.0);
  const L = (o) => Object.assign({ w: 0.04, d: 0.012, mat: line, fringe: 1.15 }, o);
  const F1 = stoneTier(g, r, 1.25, 0, 0.3, 4, [side, side2], deep, top);
  for (const k of [5, 0, 1]) { const f = F1(k);
    glowPath(g, [facePt(f, -0.62, 0.02), facePt(f, -0.32, 0.02), facePt(f, -0.24, -0.07), facePt(f, 0.24, -0.07), facePt(f, 0.32, 0.02), facePt(f, 0.62, 0.02)], f.n, L({ off: 0.03 })); }
  hexTopRing(g, 1.25, 0.305, line, 0.03);
  // well wall: 6 blocks between radius 0.62 and 0.92
  for (let k = 0; k < 6; k++) {
    const f = faceFrame(k, 0.8 * AP, 0.42), b = new THREE.Mesh(chiselBox(0.84, 0.24, 0.26, r, 2, 1, 1.6), boxMats(k % 2 ? side : side2, top));
    placeOnFace(b, f, 0, 0, -0.1); g.add(b);
    if ([5, 0, 1].includes(k)) glowPath(g, [facePt(f, -0.3, 0.0, 0.035), facePt(f, 0.3, 0.0, 0.035)], f.n, L({ w: 0.034 }));
  }
  // glowing well floor (pit light, like the queen's)
  const floor = new THREE.Mesh(boxUV(new THREE.CylinderGeometry(0.6, 0.6, 0.02, 6), 1), mat.line(CYAN, 0.55, 0.35)); floor.position.set(0, 0.33, 0); floor.rotation.y = Math.PI / 6; floor.userData.glow = true; floor.userData.part = 'pit'; g.add(floor);
  // fins
  for (const a of [Math.PI, Math.PI / 2 - 0.25, -Math.PI / 2 + 0.25]) {
    const x = Math.sin(a) * 0.95, z = Math.cos(a) * 0.95;
    const fin = new THREE.Mesh(boxUV(new THREE.CylinderGeometry(0.05, 0.13, 0.62, 4), 2), [side, top, deep]); fin.position.set(x, 0.6, z); fin.rotation.y = a + Math.PI / 4; g.add(fin);
    const gem = new THREE.Mesh(bipyramid(4, 0.065, 0.14, 0.07), mat.crystal(PINK, 0.9, 0.85)); gem.position.set(x, 1.0, z); gem.userData.glow = true; gem.userData.part = 'tip'; g.add(gem);
    glowCore(g, [x, 1.0, z], [[0.15, PINK, 0.5], [0.06, '#ffffff', 0.8]], 'tipcore', 0.05);
  }
  // orb
  const orb = new THREE.Mesh(goldberg(1), mat.crystal('#9ff8ff', 0.75, 0.85)); orb.scale.setScalar(0.27); orb.position.set(0, 0.92, 0); orb.userData.glow = true; orb.userData.part = 'orb'; g.add(orb);
  glowCore(g, [0, 0.92, 0], [[0.5, CYAN, 0.2], [0.14, '#ffffff', 0.55]], 'orblight', 0.3);
  const rings = [];
  for (const [tilt, col, rad] of [[0.42, CYAN, 0.5], [-0.42, PINK, 0.56]]) {
    const grp = new THREE.Group(); grp.position.set(0, 0.92, 0); grp.rotation.set(Math.PI / 2 + 0.25, tilt, 0); g.add(grp);
    const t = new THREE.Mesh(new THREE.TorusGeometry(rad, 0.017, 4, 64), mat.line(col, 1.0)); t.userData.glow = true; t.userData.part = 'ring'; grp.add(t);
    const spin = new THREE.Group(); grp.add(spin);
    for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(new THREE.OctahedronGeometry(0.045), mat.crystal(col === CYAN ? '#d8ffff' : '#ffd0ee', 1.0, 0.9)); const a = i * 2 * Math.PI / 3; b.position.set(Math.cos(a) * rad, Math.sin(a) * rad, 0); b.userData.glow = true; b.userData.part = 'bead'; spin.add(b); }
    rings.push(spin);
  }
  g.userData.setFrame = (k) => {
    orb.rotation.y = k * (2 * Math.PI / 5) / 8; // goldberg(1): 5-fold around y is not exact, the facets are small; read as a slow turn
    rings[0].rotation.z = k * (2 * Math.PI / 3) / 8; rings[1].rotation.z = -k * (2 * Math.PI / 3) / 8;
  };
  g.userData.setFrame(0);
  return g;
}
// bake a base: ortho camera at the game tilt (54), square sprite of `logical` px drawn at `px` device px per logical px.
// The view is fixed from frame 0 (union of 8 frames is inside it). Returns frames, the box (sprite-fraction units), timings.
export function bakeBase(which, logical, pxPer, n = 8) {
  const t0 = now(); const model = which === 'A2' ? buildA2() : buildA1(); const tb = now() - t0;
  const scene = sceneFor(model); model.updateMatrixWorld(true);
  const box3 = new THREE.Box3().setFromObject(model), cen = box3.getCenter(V3(0, 0, 0)), size = box3.getSize(V3(0, 0, 0));
  const half = Math.max(size.x, size.y * 0.85 + size.z * 0.55) * 0.5 * 1.18, t = 54 * Math.PI / 180;
  const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, 100); cam.position.copy(cen).add(V3(0, Math.sin(t), Math.cos(t)).multiplyScalar(30)); cam.lookAt(cen); cam.updateMatrixWorld(true); cam.userData.pad = 1;
  const S = Math.round(logical * pxPer), frames = [], ms = [];
  for (let k = 0; k < n; k++) { model.userData.setFrame(k); const a = now(); frames.push(bakeCanvas(scene, cam, S)); gpuSync(); ms.push(now() - a); }
  model.userData.setFrame(0);
  const bx = boxOf(model, cam); // 100-box units, +-50
  // ground point (0,0,0) in the sprite (fraction 0..1)
  const gp = V3(0, 0, 0).project(cam);
  return { frames, S, logical, box: bx, ground: [(gp.x + 1) / 2, (1 - gp.y) / 2], tris: countTris(model), buildMs: tb, bakeMs: ms, bytes: S * S * 4 * n };
}


// ======================================================================= ambient life (round 2): occasional, soft, under enemies & HUD
const AMB = { ice4: 'snow', ice3: 'snow', desert3: 'wind3', desert4: 'wind4', desert: 'wind', ice: 'snow', jungle: 'fireflies', ocean: 'bubbles', volcano: 'embers', siege_colossus: 'embers', moon: 'dust', space: 'drift', void_carrier: 'drift',
  city: 'rain', neon_eye: 'rain', fission_core: 'sparks', neon_sovereign: 'motes' };
const AMB_SPR = {};
function ambSprite(kind) {
  if (AMB_SPR[kind]) return AMB_SPR[kind];
  const c = document.createElement('canvas'), x = c.getContext('2d'); let w = 32, h = 32;
  const soft = (col) => { const gr = x.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); gr.addColorStop(0, col); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, w, h); };
  if (kind === 'streak') { w = 128; h = 12; c.width = w; c.height = h; const gr = x.createLinearGradient(0, 0, w, 0); gr.addColorStop(0, 'rgba(255,214,160,0)'); gr.addColorStop(0.6, 'rgba(255,214,160,1)'); gr.addColorStop(1, 'rgba(255,214,160,0)'); x.fillStyle = gr; x.beginPath(); x.ellipse(w / 2, h / 2, w / 2, h / 2.6, 0, 0, 7); x.fill(); }
  else if (kind === 'rain') { w = 8; h = 48; c.width = w; c.height = h; const gr = x.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(160,240,255,0)'); gr.addColorStop(1, 'rgba(200,250,255,1)'); x.fillStyle = gr; x.fillRect(3, 0, 2, h); }
  else if (kind === 'ring') { c.width = w; c.height = h; x.strokeStyle = 'rgba(210,255,250,1)'; x.lineWidth = 2.5; x.beginPath(); x.arc(16, 16, 12, 0, 7); x.stroke(); x.fillStyle = 'rgba(255,255,255,0.9)'; x.fillRect(10, 9, 4, 3); }
  else { c.width = w; c.height = h; soft({ dot: 'rgba(255,255,255,1)', ember: 'rgba(255,170,70,1)', lime: 'rgba(190,255,110,1)', gold: 'rgba(255,215,110,1)', dust: 'rgba(200,205,215,1)', spark: 'rgba(220,255,90,1)' }[kind]); }
  return (AMB_SPR[kind] = c);
}
// t: seconds; env: 0..1 gust envelope. Each effect: an event of DUR s every PER s (desert wind: 3.2 s every 11 s)
const PER = 11, DUR = 3.2;
export function drawAmbient(g, L, sceneId, t, forcePhase) {
  const kind = AMB[sceneId]; if (!kind) return 0;
  const t0 = performance.now(), rf = G.FX && G.FX.reduceFlash;
  const S = G.BattleUI && G.BattleUI.state; if (S && S.selected != null && forcePhase == null) return 0; // paused while aiming
  let ph = forcePhase != null ? forcePhase : ((t % PER) / DUR); if (ph > 1) return 0;
  const env = Math.sin(Math.PI * ph), b = L.board, top = L.queue.y + L.queue.h, bot = b.y + b.h, W = L.W, Hh = bot - top;
  const hsh = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
  g.save(); g.beginPath(); g.rect(0, top, W, Hh + 8); g.clip(); g.globalCompositeOperation = 'lighter';
  const put = (spr, x, y, w, h, a) => { g.globalAlpha = a; g.drawImage(spr, x - w / 2, y - h / 2, w, h); };
  if (kind === 'wind') { const s = ambSprite('streak'), d = ambSprite('dust');
    for (let i = 0; i < 14; i++) { const sp = 0.8 + hsh(i, 1) * 0.6, x = -120 + ((ph * sp + hsh(i, 2)) % 1.2) * (W + 240), y = top + hsh(i, 3) * Hh + Math.sin(ph * 6 + i) * 6; put(s, x, y, 70 + hsh(i, 4) * 60, 5 + hsh(i, 5) * 4, 0.24 * env); }
    for (let i = 0; i < 30; i++) { const x = -40 + ((ph * 1.6 + hsh(i, 6)) % 1.1) * (W + 80), y = top + hsh(i, 7) * Hh + Math.sin(ph * 9 + i) * 4; put(d, x, y, 3, 3, 0.35 * env); } }
  else if (kind === 'wind3' || kind === 'wind4') { const s = ambSprite('streak'), d = ambSprite('dust'); // soft sand sheets sweeping across, drawn UNDER the scratched grid
    for (let i = 0; i < 12; i++) { const sp = 0.85 + hsh(i, 1) * 0.5, x = -200 + ((ph * sp + hsh(i, 2)) % 1.25) * (W + 400), y = top + hsh(i, 3) * Hh + Math.sin(ph * 4 + i) * 8, w = 180 + hsh(i, 4) * 170, h = 10 + hsh(i, 5) * 12;
      g.save(); g.translate(x, y); g.rotate(-0.1 + hsh(i, 8) * 0.08); g.globalAlpha = 0.3 * env; g.drawImage(s, -w / 2, -h / 2, w, h); g.restore(); }
    for (let i = 0; i < 46; i++) { const x = -40 + ((ph * 1.5 + hsh(i, 6)) % 1.1) * (W + 80), y = top + hsh(i, 7) * Hh + Math.sin(ph * 9 + i) * 4; put(d, x, y, 2.5, 2.5, 0.4 * env); }
    if (kind === 'wind4') { // spindrift: sand blown off the dune crests (outside the board), drifting with the gust
      const ck = L.W + 'x' + L.H; if (!ST.crest || ST.crestK !== ck) { ST.crest = crestPts(L); ST.crestK = ck; }
      const s2 = ambSprite('streak');
      ST.crest.forEach((p, i) => { for (let j = 0; j < 3; j++) { const q = (ph * 1.3 + hsh(i, 11) + j * 0.3) % 1, a = Math.sin(Math.PI * q) * env;
          put(d, p.x + q * 34 + j * 1.5, p.y - 1 - q * 7 + Math.sin(q * 9 + j) * 1.5, 2.2, 2.2, 0.5 * a); }
        g.save(); g.translate(p.x + 14, p.y - 3); g.rotate(-0.12); g.globalAlpha = 0.22 * env; g.drawImage(s2, -18, -3, 36, 6); g.restore(); }); } }
  else if (kind === 'snow') { const s = ambSprite('dot'); for (let i = 0; i < 42; i++) { const x = (hsh(i, 1) * W + ph * 60) % W, y = top + ((hsh(i, 2) + ph * 0.7) % 1) * Hh, r = 2 + hsh(i, 3) * 3; put(s, x, y, r, r, 0.45 * env); } }
  else if (kind === 'fireflies') { const s = ambSprite('lime'); for (let i = 0; i < 10; i++) { const x = (0.08 + hsh(i, 1) * 0.84) * W + Math.sin(ph * 3 + i) * 14, y = top + (0.1 + hsh(i, 2) * 0.85) * Hh + Math.cos(ph * 2.3 + i * 2) * 10, p = rf ? 1 : 0.75 + 0.25 * Math.sin(ph * 8 + i); put(s, x, y, 9, 9, 0.5 * env * p); } }
  else if (kind === 'bubbles') { const s = ambSprite('ring'); for (let i = 0; i < 16; i++) { const x = hsh(i, 1) * W + Math.sin(ph * 5 + i) * 5, y = bot - ((hsh(i, 2) + ph * 0.8) % 1) * Hh, r = 4 + hsh(i, 3) * 5; put(s, x, y, r, r, 0.35 * env); } }
  else if (kind === 'embers' || kind === 'sparks' || kind === 'motes') { const s = ambSprite(kind === 'embers' ? 'ember' : kind === 'sparks' ? 'spark' : 'gold');
    for (let i = 0; i < 22; i++) { const x = hsh(i, 1) * W + Math.sin(ph * 4 + i) * 10 + ph * 20, y = bot - ((hsh(i, 2) + ph * 0.6) % 1) * Hh, r = 3 + hsh(i, 3) * 3; put(s, x, y, r, r, 0.5 * env); } }
  else if (kind === 'dust') { const s = ambSprite('dust'); for (let i = 0; i < 10; i++) { const x = -60 + ((hsh(i, 1) + ph * 0.4) % 1.2) * (W + 120), y = top + hsh(i, 2) * Hh; put(s, x, y, 60, 22, 0.08 * env); } }
  else if (kind === 'drift') { const s = ambSprite('dot'); for (let i = 0; i < 24; i++) { const x = (hsh(i, 1) * W - ph * 30 + W) % W, y = top + hsh(i, 2) * Hh, r = 1.5 + hsh(i, 3) * 2; put(s, x, y, r, r, 0.4 * env); } }
  else if (kind === 'rain') { const s = ambSprite('rain'); for (let i = 0; i < 40; i++) { const x = (hsh(i, 1) * W + ph * 140) % W, y = top + ((hsh(i, 2) + ph * 2.5) % 1) * Hh; g.globalAlpha = 0.14 * env; g.save(); g.translate(x, y); g.rotate(-0.25); g.drawImage(s, -1, -14, 2, 28); g.restore(); } }
  g.restore();
  return performance.now() - t0;
}

// ======================================================================= ice v4: animated lake over the GPT backdrop
// everything is drawn UNDER the baked cubes (the lake shows through the gaps / margins) except a few snowflakes.
// Slow motions only; under 减少闪光 no sparkles; while a card is aimed the layers dim to 35 % and freeze.
const smoothA = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function ice4Prep(L, B) {
  const t0 = performance.now(), geo = window.__ice4Geo, bg = B.bg, k = bg.width / L.W, bx = bg.getContext('2d');
  const extract = (y0, y1) => { y0 = Math.max(0, Math.floor(y0)); y1 = Math.min(L.H, Math.ceil(y1)); const h = Math.max(1, y1 - y0), id = bx.getImageData(0, Math.round(y0 * k), bg.width, Math.round(h * k)), d = id.data;
    for (let i = 0; i < d.length; i += 4) { const mx = Math.max(d[i], d[i + 1], d[i + 2]), mn = Math.min(d[i], d[i + 1], d[i + 2]), m = smoothA(28, 100, mx - mn) * smoothA(35, 110, mx); d[i] *= m; d[i + 1] *= m; d[i + 2] *= m; d[i + 3] = 255 * m; }
    const c = document.createElement('canvas'); c.width = id.width; c.height = id.height; c.getContext('2d').putImageData(id, 0, 0);
    const hc = document.createElement('canvas'); hc.width = Math.ceil(c.width / 2); hc.height = Math.ceil(c.height / 2); hc.getContext('2d').drawImage(c, 0, 0, hc.width, hc.height); c.width = 0; // soft light: half res is enough
    return { c: hc, y0, h, kk: hc.width / L.W }; };
  const shore = geo.oy + geo.shoreY * geo.s;
  const A = { k, shore, aur: extract(geo.oy, geo.oy + 150 * geo.s), ref: extract(shore + 2, Math.min(L.H, geo.oy + geo.ih * 0.85)) };
  // mist sprite + sparkle spots in the side margins (outside the board, at the cube-bottom plane)
  const m = document.createElement('canvas'); m.width = 256; m.height = 64; const mx = m.getContext('2d'), gr = mx.createRadialGradient(128, 32, 4, 128, 32, 128); gr.addColorStop(0, 'rgba(200,230,255,1)'); gr.addColorStop(1, 'rgba(200,230,255,0)'); mx.setTransform(1, 0, 0, 0.25, 0, 24); mx.fillStyle = gr; mx.fillRect(0, 0, 256, 256); A.mist = m;
  const COLS = L.board.cols, ROWS = L.board.rows; A.spark = [];
  for (const [u, v] of [[-0.25, 0.6], [COLS + 0.25, 1.7], [-0.3, 3.4], [COLS + 0.3, 4.6], [-0.2, 5.9], [COLS + 0.2, 6.6], [1.5, -0.35], [3.6, -0.4]]) { const p = G.Layout.pt(L, u, v, -0.34); if (p.x > 1 && p.x < L.W - 1) A.spark.push(p); }
  A.prepMs = performance.now() - t0; window.__ice4Prep = { ms: +A.prepMs.toFixed(2), aurBytes: A.aur.c.width * A.aur.c.height * 4, refBytes: A.ref.c.width * A.ref.c.height * 4 };
  return A;
}
function ice4State(t) { const S = G.BattleUI && G.BattleUI.state, aiming = !!(S && S.selected != null); if (!aiming) ST.ice4T = t; return { t: ST.ice4T != null ? ST.ice4T : t, dim: aiming ? 0.35 : 1, rf: !!(G.FX && G.FX.reduceFlash) }; }
function ice4Under(g, L, B, tRaw) {
  const t0 = performance.now(); if (!B.anim) B.anim = ice4Prep(L, B); const A = B.anim, { t, dim, rf } = ice4State(tRaw), k = A.k, W = L.W;
  const breathe = 0.5 + 0.5 * Math.sin(t * 2 * Math.PI / 7);
  g.save(); g.globalCompositeOperation = 'lighter';
  // 1. aurora: column slices rippling up/down + slow breathing
  { const a = A.aur, cw = 8; g.globalAlpha = (0.25 + 0.4 * breathe) * dim;
    for (let x = 0; x < W; x += cw) { const dy = Math.sin(x * 0.035 + t * 0.9) * 2.2 + Math.sin(x * 0.011 - t * 0.5) * 1.6; g.drawImage(a.c, x * a.kk, 0, cw * a.kk, a.c.height, x, a.y0 + dy, cw, a.h); } }
  // 2. its reflection on the ice: row slices flowing sideways, breathing in step
  { const a = A.ref, rh = 10; g.globalAlpha = (0.2 + 0.3 * breathe) * dim;
    for (let y = 0; y < a.h; y += rh) { const dx = Math.sin((a.y0 + y) * 0.05 - t * 1.1) * 3 + Math.sin(t * 0.4 + y * 0.013) * 2; g.drawImage(a.c, 0, y * a.kk, a.c.width, rh * a.kk, dx, a.y0 + y, W, rh); } }
  g.beginPath(); g.rect(0, A.shore + 2, W, L.H - A.shore); g.clip();
  // 3. a soft diagonal glint sweeping the lake every 10 s (3.5 s long)
  { const ph = ((t + (ST.sweepOff || 0)) % 10) / 3.5; if (ph < 1 && dim === 1) { const cx = -160 + ph * (W + 320), cy = L.H * 0.45, a = Math.sin(Math.PI * ph) * 0.14, gr = g.createLinearGradient(cx - 70, cy - 40, cx + 70, cy + 40);
      gr.addColorStop(0, 'rgba(170,230,255,0)'); gr.addColorStop(0.5, 'rgba(170,230,255,' + a + ')'); gr.addColorStop(1, 'rgba(170,230,255,0)'); g.globalAlpha = 1; g.fillStyle = gr; g.fillRect(0, A.shore, W, L.H - A.shore); } }
  // 4. thin low mist drifting across
  for (let i = 0; i < 4; i++) { const w = 260 + i * 40, x = ((i * 137 + t * (5 + i * 1.5)) % (W + w)) - w / 2, y = A.shore + 20 + i * (L.H - A.shore) * 0.22; g.globalAlpha = 0.09 * dim; g.drawImage(A.mist, x - w / 2, y - 18, w, 36); }
  // 5. faint sparkles in the margins: slow fade (2.6 s), none under 减少闪光 or while aiming
  if (!rf && dim === 1) for (let i = 0; i < A.spark.length; i++) { const p = A.spark[i], q = ((t * 0.38 + i * 0.37) % 1), a = Math.pow(Math.max(0, Math.sin(Math.PI * q)), 3) * 0.55; if (a < 0.02) continue; g.globalAlpha = a; g.drawImage(G.Canvas.glow('#cfefff'), p.x - 4, p.y - 4, 8, 8); }
  g.restore();
  return performance.now() - t0;
}
function ice4Over(g, L, B, tRaw) { // a light constant drift of a few flakes (over the cubes, under enemies)
  const t0 = performance.now(), { t, dim } = ice4State(tRaw), top = L.queue.y + L.queue.h, bot = L.board.y + L.board.h, H = bot - top;
  const hsh = (i, k) => { const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453; return v - Math.floor(v); };
  g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = 'rgba(230,245,255,1)';
  for (let i = 0; i < 9; i++) { const y = top + ((hsh(i, 2) + t * (0.025 + hsh(i, 4) * 0.02)) % 1) * H, x = (hsh(i, 1) * L.W + t * 9 + Math.sin(t * 0.7 + i) * 6) % L.W, r = 1 + hsh(i, 3) * 1.2; g.globalAlpha = 0.32 * dim; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); }
  g.restore(); return performance.now() - t0;
}

// ======================================================================= install into the running game (mock only)
function ringSprite(color, px) {
  const S = Math.round(px), c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), R = S * 0.36;
  const n = parseInt(color.slice(1), 16), rgb = `${n >> 16 & 255},${n >> 8 & 255},${n & 255}`;
  x.translate(S / 2, S / 2);
  const gr = x.createRadialGradient(0, 0, R * 0.2, 0, 0, R * 1.25); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.72, 'rgba(0,0,0,0)'); gr.addColorStop(0.8, `rgba(${rgb},0.22)`); gr.addColorStop(1, `rgba(${rgb},0)`); x.fillStyle = gr; x.fillRect(-S / 2, -S / 2, S, S);
  x.shadowColor = color; x.shadowBlur = S * 0.05; x.strokeStyle = `rgba(${rgb},0.9)`; x.lineWidth = S * 0.022; x.beginPath(); x.arc(0, 0, R, 0, 7); x.stroke();
  x.shadowBlur = 0; x.strokeStyle = 'rgba(230,255,255,0.8)'; x.lineWidth = S * 0.008; x.beginPath(); x.arc(0, 0, R, 0, 7); x.stroke();
  x.strokeStyle = `rgba(${rgb},0.35)`; x.lineWidth = S * 0.01; x.beginPath(); x.arc(0, 0, R * 0.78, 0, 7); x.stroke();
  return c;
}
const ST = { scene: null, base: null, board: null, boardKey: '', rings: {}, baseCache: {}, orig: null, frame: 0, opt: {} };
const pxOf = (L) => G.Canvas.px();
export function install(sceneId, baseVariant, opt = {}) {
  const R = G.BattleRender;
  if (!ST.orig) ST.orig = { drawBoard3D: R.drawBoard3D, drawPlayer: R.drawPlayer };
  ST.scene = sceneId; ST.base = baseVariant; ST.board = null; ST.boardKey = ''; ST.frame = opt.frame || 0; ST.opt = opt;
  if (!sceneId) R.drawBoard3D = ST.orig.drawBoard3D; else R.drawBoard3D = function (g, L, th, key) {
    const px = pxOf(L), k = sceneId + '|' + key + '|' + px + '|' + (opt.form || 0) + '|' + (opt.noBackdrop ? 1 : 0);
    if (!ST.board || ST.boardKey !== k) { if (ST.board) { ST.board.cv.width = 0; if (ST.board.bg) ST.board.bg.width = 0; } ST.board = bakeScene(sceneId, L, th, px, opt); ST.boardKey = k;
      const B = ST.board; window.__sceneStats = { scene: sceneId, style: B.sc.style, boardW: B.cv.width, boardH: B.cv.height, boardBytes: B.bytes, renderS: B.S, bgW: B.bg ? B.bg.width : 0, bgH: B.bg ? B.bg.height : 0, bgBytes: B.bgBytes, tris: B.tris, ms: B.ms }; }
    const B = ST.board;
    if (B.bg) g.drawImage(B.bg, 0, 0, L.W, L.H);
    if (B.sc.paint === 'ice5') { const k5 = k + '|' + (opt.ice5Scale || ICE5.scale); if (!ST.ice5 || ST.ice5Key !== k5) { if (ST.ice5) ST.ice5.dispose(); ST.ice5 = makeIce5(L, opt.ice5Scale || ICE5.scale); ST.ice5Key = k5; window.__ice5Info = { w: ST.ice5.cv.width, h: ST.ice5.cv.height, compileMs: +ST.ice5.compileMs.toFixed(1), gpu: ST.ice5.gpu, layout: ST.ice5.layout }; }
      const S5 = G.BattleUI && G.BattleUI.state, aiming = !!ST.opt.forceAim || !!(S5 && S5.selected != null), tRaw = ST.clockT != null ? ST.clockT : ((G.FX && G.FX.time) || 0); if (!aiming || ST.ice5T == null) ST.ice5T = tRaw;
      const ms = ST.ice5.draw(g, (opt.ice5T != null ? opt.ice5T : ST.ice5T), { anim: aiming ? 0.35 : 1, rf: !!(G.FX && G.FX.reduceFlash) || !!opt.rf }); (window.__ice5Ms = window.__ice5Ms || []).push(ms); }
    let animMs = 0; if (B.sc.paint === 'ice4' && opt.ambient) animMs += ice4Under(g, L, B, ST.clockT != null ? ST.clockT : ((G.FX && G.FX.time) || 0));
    const ambU = opt.ambient && B.sc.ambUnder;
    if (ambU) { const ms = drawAmbient(g, L, sceneId, (G.FX && G.FX.time) || 0, ST.ambPhase); (window.__ambMs = window.__ambMs || []).push(ms); }
    g.drawImage(B.cv, B.x, B.y, B.w, B.h);
    const cs = G.BattleUI && G.BattleUI.state && G.BattleUI.state.cs; if (!cs) return;
    const ambU2 = opt.ambient && B.sc.ambUnder;
    const LO = G.Layout, line = B.sc.line;
    for (const e of G.Combat.enemies(cs)) {
      const d = G.Data.enemies[e.def] || {}; if (d.tier === 'boss' || d.tier === 'elite') continue; // they carry their own gold ring
      const v = e.row + 0.5, u = e.col + 0.5, c = LO.pt(L, u, v, 0), wv = L.board.cell * LO.rowScale(L, v), danger = e.row === L.board.rows - 1;
      if (true) {
        const col = danger ? th.danger : line; if (!ST.rings[col]) ST.rings[col] = ringSprite(col, 160);
        const rw = wv * 1.0, rh = rw * LO.groundAspect(L, v);
        g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.8; g.drawImage(ST.rings[col], c.x - rw / 2, c.y - rh / 2, rw, rh); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      } else {
        const q = LO.cellQuad(L, e.col, e.row, 3), col = danger ? th.danger : line;
        g.save(); g.globalCompositeOperation = 'lighter'; g.strokeStyle = col; g.lineWidth = 1.6; g.shadowColor = col; g.shadowBlur = 6;
        const pts = q.pts;
        for (let i = 0; i < 4; i++) { const a = pts[i], bq = pts[(i + 1) % 4], z = pts[(i + 3) % 4], kk = 0.22; g.beginPath();
          g.moveTo(a.x + (bq.x - a.x) * kk, a.y + (bq.y - a.y) * kk); g.lineTo(a.x, a.y); g.lineTo(a.x + (z.x - a.x) * kk, a.y + (z.y - a.y) * kk); g.stroke(); }
        g.restore();
      }
    }
    if (B.sc.paint === 'ice4' && opt.ambient) { animMs += ice4Over(g, L, B, ST.clockT != null ? ST.clockT : ((G.FX && G.FX.time) || 0)); (window.__animMs = window.__animMs || []).push(animMs); }
    if (opt.ambient && !ambU) { const ms = drawAmbient(g, L, sceneId, (G.FX && G.FX.time) || 0, ST.ambPhase); (window.__ambMs = window.__ambMs || []).push(ms); }
  };
  if (!baseVariant) R.drawPlayer = ST.orig.drawPlayer; else R.drawPlayer = function (g, L, model, time) {
    const px = pxOf(L), p = L.player, LOG = 100, key = baseVariant + '|' + px;
    if (!ST.baseCache[key]) { ST.baseCache[key] = bakeBase(baseVariant, LOG, px, 8); const s = ST.baseCache[key]; window.__baseStats = { variant: baseVariant, S: s.S, bytes: s.bytes, tris: s.tris, buildMs: s.buildMs, bakeMs: s.bakeMs, box: s.box, ground: s.ground }; }
    const s = ST.baseCache[key], fr = s.frames[ST.frame % s.frames.length];
    const gx = p.x, gy = p.y + (baseVariant === 'A2' ? 24 : 27), sx = gx - s.ground[0] * LOG, sy = gy - s.ground[1] * LOG;
    const A = G.EnemyArt; if (A && A.shadowSprite) { g.globalAlpha = 0.75; g.drawImage(A.shadowSprite(), gx - 43, gy - 15, 86, 26); g.globalAlpha = 1; }
    g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.28; g.drawImage(G.Canvas.glow('#44eeff'), gx - 70, gy - 34, 140, 46); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    g.drawImage(fr, sx, sy, LOG, LOG);
    window.__baseRect = { x: sx + (s.box[0] + 50) / 100 * LOG, y: sy + (s.box[1] + 50) / 100 * LOG, w: (s.box[2] - s.box[0]) / 100 * LOG, h: (s.box[3] - s.box[1]) / 100 * LOG };
  };
}
window.MOCK = { ICE5, drawAmbient, install, bakeBase, buildA1, buildA2, bakeScene, SCENES, ST };
window.dispatchEvent(new Event('mock-ready'));
