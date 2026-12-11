// Extensions to the frozen kit (style-frozen.js) for batch 1. Only helpers: no new lights, materials, colours or glow settings.
// Everything here builds on the frozen exports, so the look and the shader programs stay the same as the queen's.
import { THREE, SPRITE, LINE, COLOR, mat, sceneFor, bakeFrame, renderer } from './style-frozen.js';

// display sizes (screen points of the whole sprite, PAD included). Elites: far 110 like the queen; near = 192 x (logical / queen logical).
// Normal enemies: the coordinator's far-row size is about 80 pt (mote 0.8 x that); near = far x 1.34 (same near / far ratio of logical sizes).
export const QUEEN_LOGICAL = 142, CELL = QUEEN_LOGICAL / (1.29 * 1.6); // the near row's sprite cell that gives the queen 142
const tierScale = t => t === 'boss' ? 1.35 : t === 'elite' ? 1.12 : 1;
// battle.js: logical = round(cell x K x min(1.6, size x tierScale)); px = ceil(logical x bakePR x PAD)
export function logicalOf(meta) { const K = meta.tier === 'normal' ? 1.15 : 1.29; return Math.round(CELL * K * Math.min(meta.drawCap ?? 1.6, meta.dataSize * tierScale(meta.tier))); } // drawCap: enemies.js (neon_sovereign forms 1 and 3: 1.8 -> 434 px, 3d.md)
export function pxOf(meta) { return Math.round(logicalOf(meta) * SPRITE.bakePR * SPRITE.pad); } // round, not ceil: bakePR 2.26 is itself rounded (the queen and 3d.md use 385 for 142)

// line width in screen points at the model's own far display size -> the kit's 'pt' (which means points at LINE.design = 110)
export function ptAt(meta, pt) { return pt * LINE.design / meta.preview[0]; }

// the elite ground ring, same as the queen's on screen: radius and tube scale with the view (queen: size 1.5, fit 0.8, r 1.34, tube 0.016)
export function eliteRing(parent, meta, y = 0.035) {
  const k = (meta.size / 1.5) * (0.8 / meta.fit), o = new THREE.Mesh(new THREE.TorusGeometry(1.34 * k, 0.016 * k, 4, 64), mat.line(COLOR.RING, 1.3, 0, 1.0));
  o.position.set(0, y, 0); o.rotation.x = Math.PI / 2; o.userData.glow = true; o.userData.part = 'ring'; parent.add(o); return o; }

// n-sided bipyramid (gem / crystal): radius r at the girdle, top apex hTop above it, bottom apex hBot below; optional straight belt of height belt
export function bipyramid(n, r, hTop, hBot, belt = 0, phase = 0) {
  const ring = y => Array.from({ length: n }, (_, k) => { const a = phase + k * 2 * Math.PI / n; return new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r); });
  const T = new THREE.Vector3(0, belt / 2 + hTop, 0), B = new THREE.Vector3(0, -belt / 2 - hBot, 0), up = ring(belt / 2), lo = ring(-belt / 2), pos = [];
  const tri = (a, b, c) => pos.push(...a.toArray(), ...b.toArray(), ...c.toArray());
  for (let k = 0; k < n; k++) { const j = (k + 1) % n; tri(T, up[k], up[j]); tri(B, lo[j], lo[k]); if (belt > 0) { tri(up[k], lo[k], lo[j]); tri(up[k], lo[j], up[j]); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.computeVertexNormals(); return g; }

// flat-shaded box with planar UVs on every face (metal plates use the stone texture at a small scale, as the kit does)
export function plate(w, h, d, uv = 1.6) { const g = new THREE.BoxGeometry(w, h, d); const p = g.attributes.position, n = g.attributes.normal, a = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)); let u, v; if (ay > 0.5) { u = p.getX(i); v = p.getZ(i); } else if (ax > 0.5) { u = p.getZ(i); v = p.getY(i); } else { u = p.getX(i); v = p.getY(i); } a[2 * i] = u * uv; a[2 * i + 1] = v * uv; }
  g.setAttribute('uv', new THREE.BufferAttribute(a, 2)); return g; }

// ---------- grading table v2 (advice/batch1.md sections 2-3 + review/batch1.md rulings). The measuring page judges with these. ----------
// [lo, hi] inclusive; null = not judged. cls: 'stone' | 'mechanical' | 'crystal'.
export const GRADES = {
  // final review 12-11 (review/final.md sec. 2, ruled): when the body pixels > 4 pt from every line are < 10% of the body (small or thin forms: the
  // far set is noise), bodySat is the median over the body pixels >= 2 pt from every line (not all body pixels: those near a line are tinted by it)
  bodySatFallback: { farShareBelow: 0.10, minDistPt: 2 },
  // v1.4: opaqueOfSprite keeps only its upper bound. Its lower bound (0.22) said 'big enough in the frame'; heightVs2D now says that exactly,
  // and a model at its 2D height can sit below 0.22 by shape alone (a diamond 70 x 69 in the 120 sprite covers <= 0.17).
  common: { opaqueOfSprite: [0, 0.40], fillNoRingDots: [0.45, 1], boxWidth: [0.65, 0.82], thinnestPt: [2.5, 1e9], bakeMs: [0, 8], hueVsDef: [0, 15], bodySat: [0.10, 0.40], corePt: [1.2, 1.5], coreMaxPt: [0, 2.6], crystalLineContrast: [25, 1e9] },
  normal: { lineArea: [0.06, 0.10], lineAreaFar: { base: 0.10, refPt: 80 }, /* 12-11 ruling (review/batch3.md sec. 3): cap = 0.10 x 80 / far-row pt (CELL x size): size 1 -> 0.116, 0.8 -> 0.145, 1.2 -> 0.097 */ segments: [8, 14], glow: { stone: [0.15, 0.30], mechanical: [0.15, 0.30], crystal: [0.30, 0.50] }, hot: [0.05, 0.15], edge: [100, 1e9], gapX: [3, 1e9], contrast: [60, 1e9], gold: [0, 0], tris: [0, 4000], bodyP50: [55, 120] },
  elite: { lineArea: [0.12, 0.18], segments: [28, 64], glow: { stone: [0.30, 0.45], mechanical: [0.30, 0.45], crystal: [0.35, 0.60] }, hot: [0.10, 0.20], edge: [120, 1e9], gapX: [2.5, 1e9], contrast: [90, 1e9], gold: [0.05, 0.12], tris: [0, 6000], bodyP50: [55, 120] },
  boss: { lineArea: [0.12, 0.20], segments: [40, 70], glow: { stone: [0.30, 0.45], mechanical: [0.30, 0.45], crystal: [0.35, 0.60] }, hot: [0.10, 0.20], edge: [120, 1e9], gapX: [2.5, 1e9], contrast: [90, 1e9], gold: [0.08, 0.20], tris: [0, 12000], bodyP50: [55, 120] },
  ringBoss: { centreOfBox: [0.18, 1], gapPt: [4, 1e9] }, // ruling 3 (neon eye, fission core): instead of fill and opaque share
  paintMax: 0.15, crystalDarkMin: 0.15,
  frames: { perFrameMs: [0, 8], sumMs: [0, 30], movePt: [3, 1e9] }, // animated models (v4 review): every frame task <= 8 ms AND the 8 frames together <= 30 ms (both);
  // movePt (batch-2 review): the part that moves most moves >= 3 points at the far size (max over its vertices and frames of the shift from frame 1)
  heightVs2D: [0.92, 1.08], // batch-2 review: 3D box height / the same form's 2D box height (alpha >= 128, 100-box units; out/size2d.json), every form
  // batch-2 review: each form's cap = its measured mean (12-11 regrade, v1.4 sizes) + 5%, so a tune can't creep brighter; default only for a new form
  crystalMeanLum: { default: [0, 190], grunt: [0, 157.6], hive_queen: [0, 239.0], prism_mage: [0, 134.8], mote: [0, 149.1],
    neon_sovereign: [0, 120.3], neon_sovereign_2: [0, 173.8], neon_sovereign_3: [0, 189.5], fission_core: [0, 103.2], void_carrier: [0, 141.3] },
  cold: { maxTaskMs: [0, 120] }, // desktop cold start: the longest single task of init + build + first bake (median of 5 fresh pages)
  rulings3: 'v4 (12-11, last rule round; the queen final is the calibration: a rule that fails her is wrong): glow uses min(153, main lum x 0.9) + hue <= 20 deg vs meta.color; contrast far from lines is listed, not judged; body p50 55-120; core = median 1.2-1.5 and max <= 2.6 pt (far); parallel gap / median core; elite segments 28-64; crystal glow from 35%; crystal-line contrast only for crystal-class models; hue vs meta.color (the queen draws in #5dff7a); thinnest not judged when the model has none',
  rulings2: 'glow = lum >= max(153, main lum x 0.9) and hue within 20 deg of the main colour (or lum >= 235); body saturation and contrast only on body pixels > 4 pt (12 device px) from any lit part; boss line area up to 20%; ring bosses: centre >= 18% of box, ring gap >= 4 pt at the far size',
  notes: 'crystal: body p50 / contrast not judged, body saturation on dark parts only; fill box leaves out the elite ring and floating dots; segments = screen runs, a new segment at a turn >= 15 deg' };

// ---------- cold start in separate tasks (review/batch1-v4.md problem 4) ----------
// warmup(): compile the 4 model programs and the 2 glow post programs, and upload the env + textures, on 4 placeholder meshes BEFORE any model
// is built. Same mat.* materials, same lights / env / render path (bakeFrame) as a real bake, so every model reuses these programs (total stays 6;
// checked by runb --all). Call it in its own task between style.init() and the first build; the first bake then compiles nothing.
// It does not change any picture (tests/kitdiff.js style check: sprites with and without warmup are equal; runb cold test compares).
export function warmup() {
  const g = new THREE.Group(), box = () => new THREE.BoxGeometry(0.4, 0.4, 0.4);
  const parts = [[box(), mat.body('side'), false], [box(), mat.gold(), false], [box(), mat.crystal('#ffffff'), true], [new THREE.PlaneGeometry(0.4, 0.4), mat.core('#ffffff'), true]];
  parts.forEach(([geo, m, glow], i) => { const o = new THREE.Mesh(geo, m); o.position.set(i * 0.5 - 0.75, 0, 0); o.userData.glow = glow; o.userData.part = 'warmup'; g.add(o); });
  const cam = new THREE.OrthographicCamera(-1.2, 1.2, 1.2, -1.2, 0.1, 100); cam.position.set(0, 0, 10); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(true);
  bakeFrame(sceneFor(g), cam, 64); const gl = renderer().getContext(), q = new Uint8Array(4); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, q);
  g.traverse(o => o.geometry && o.geometry.dispose()); }
