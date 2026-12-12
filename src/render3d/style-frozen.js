// Shared style kit for the 3D enemy models — FROZEN v1.4 (母巢女王定版 = v5). Do not edit: lights, materials and glow are fixed for every model. New helpers go to style-ext.js; requests to out/kit-requests.md.
// Change log
//   v1.0  2026-12-09  frozen with the queen's final (v5). Kept as style-frozen-v1.0.js.
//   v1.1  2026-12-09  (coordinator allowed exactly these 3 changes)
//     1. Sequence bug: the result of a bake depended on what was baked before in the same page. Cause: the glow-mask pass draws non-glow
//        parts depth-only (colorWrite off), so a glow part drawn BEFORE its occluder keeps its colour; three.js orders opaque draws by
//        material.id, and cached materials made by an earlier model (e.g. the amber ring made by the queen) get lower ids, so they jump
//        ahead of the occluders. Fix: a fixed opaque order that never looks at material.id (renderOrder, depth, object id), and in the
//        mask pass every non-glow part is drawn before every glow part. Test: tests/seq-bake.js.
//     2. Fill light neutral white (was mint #9fffb4, tuned for the queen; it tinted warm models green). A model may keep its own fill
//        colour in model.userData.fillColor. The queen does not need it: re-baked on v1.1 she differs from her final by max 42 steps
//        on 0.8% of pixels, body p50 108.16 -> 108.24, glow 39.6% -> 39.7% (out/hive_queen/v1.1/).
//     3. bake() checks the shader programs: only kit materials, at most 4 model programs; anything else throws.
//   v1.2  2026-12-11  (coordinator: repeated bakes in one page slowed to ~3x from the 6th bakeMs call on)
//     Cause (corrected in v1.3): only the MEASURING path slows down. bakeMs copies every bake into a 2D canvas and reads it back with
//     getImageData; after ~100 such readbacks in a page Chrome moves that canvas to a slower path (juggernaut: 5.7 -> 19.6 ms per bake from
//     block 6 on; Chrome's console says so too). The game path (drawImage into a 2D canvas, box from geometry, no pixel read) never reads
//     back and does not slow down, even after 150 getImageData calls elsewhere in the page (review/batch1-v4.md: 1.65-1.8 ms, flat).
//     The v1.2 line "the game slows down after 6 bakes" was wrong. Evidence: tests/drift-diag.js (gl.readPixels sync: 3.1-3.7 ms flat;
//     render targets, programs, geometries, textures constant; 3 s idle first changes nothing = count-based).
//     v1.2 put willReadFrequently on every 2D canvas the kit copies a bake into (sprite, ref shot, bakeMs sink).
//   v1.3  2026-12-11  (coordinator allowed exactly these 2 changes; the picture is the same as v1.2 pixel for pixel: tests/kitdiff.js)
//     1. willReadFrequently only on the measuring sink of bakeMs. The game's sprite canvas (bakeCanvas) and the ref shot are default 2D
//        canvases again (GPU-backed in Chrome). Whether the sprite canvas should be CPU-backed on iPhone is decided on the device
//        (tests/ios-ab-plan.md); note iOS 16-17 ignore the option, Safari supports it from 18.0.
//     2. Material white list by identity, checked BEFORE anything is drawn: every material the kit makes (mat.*) is registered in a
//        WeakSet; bake(), refShot() and bakeMs() refuse any other material (a copied userData.key no longer passes), and also refuse a
//        type other than MeshStandardMaterial / MeshBasicMaterial or transmission > 0. The program count (<= 4) is still checked after
//        the render that compiles them. tests/whitelist.js.
//   v1.4  2026-12-11  (coordinator, review/batch2.md; batch 1 pictures unchanged: tests/kitdiff.js, the queen 0 px over 1 step)
//     1. chiselBox written out: the in-face jitter code that sat behind a comment (and never ran, so r() was not called for it either)
//        is removed, with a comment saying there is no in-face jitter. New last argument `jitter` (default false): when on, inner front
//        vertices move up to +-4% of w / h in the face with a hash of the vertex position, so the model's r() sequence is untouched.
//     2. bakeFrames(build, n, o): build once (build = model or function), bake frame 0 like bake(), then frames 1..n-1 with the SAME
//        camera (userData.setFrame(k)); returns { sprites, box: { all, frames }, cam, scene, anchors, viewW }: box.all = the union of the
//        n frame boxes (100-box units). Animated models use this; a camera re-fitted per frame would follow the moving parts.
//   v1.4 final  2026-12-11  (coordinator, review/batch3.md; frozen after this): 3. hash01 is integer-only (Math.imul on coordinates
//        quantised to 1e-4; Math.sin could differ in its last bit between V8 and iOS JavaScriptCore). 4. bakeFrames checks o (tier, size,
//        px), refuses a model with no setFrame, and throws when any frame's box leaves frame 0's view minus FRAME_MARGIN (1.5 box units).
//        Pictures: no model uses jitter, bake() is unchanged - tests/kitdiff.js (frozen models tests/kit-models/) 0 px.
//        Final review (12-11): bakeFrames also checks the pixels (alpha 0 in the outer EDGE_PX = 2 px of every frame: a glow cut by the edge
//        fails); reset() drops every GPU cache (lost context). Nothing that draws changed. FROZEN: v1.4 is the version the game ships.
//   game repo 2026-12-11 (3D integration commit 1 `3d-kit`; coordinator allowed exactly these 3 changes, none draws anything:
//        tests/e2e/model3d-kit.e2e.js modeldiff 0 / 21, kitdiff 0 / 18, split init = init() 0 px):
//     1. Three by relative path '../vendor/three.module.min.js' (the game has no import map).
//     2. init() split into tasks for the cold start: initRenderer(), fetchEnv(base) (network), uploadEnv(data), makeTexture(i) (3, in order),
//        compileProgram(i) (6: 4 model programs + 2 post). init() kept as it was (no GPU upload, no compile).
//     3. bakeFramesIter(build, n, o): bakeFrames as a generator, one frame (setFrame(k) + one bakeCanvas) per next(); bakeFrames drains it.
//   game repo 2026-12-12 (3D integration commit 5 `model3d-prebake`; coordinator approved this 4th edit, nothing drawn changes:
//        tests/e2e/model3d-kit.e2e.js modeldiff 0 / 21, kitdiff 0 / 18):
//     4. Async shader compile (KHR_parallel_shader_compile, what three's compileAsync waits on; an iPhone after a reboot blocks 150-504 ms
//        on each program otherwise): parallelCompile() (also enables the extension), compileStart(i) (renderer.compile of the very scene
//        compileProgram(i) renders, with a render target of the same type: the program is issued, nothing is drawn, nothing waits),
//        compileReady(i) (non-blocking COMPLETION_STATUS_KHR poll of those programs, three's program.isReady()). compileProgram(i) is
//        unchanged: called once compileReady(i) is true it finds the program linked and only draws its 4 x 4 warm-up.
//   game repo 2026-12-12 (3D integration commit 6B `model3d-on`; coordinator approved this 5th edit, nothing drawn changes:
//        tests/e2e/model3d-kit.e2e.js modeldiff 0 / 21, kitdiff 0 / 18):
//     5. reset() frees the WebGL context: after R.dispose(), R.forceContextLoss() (only when the context is not lost already;
//        WEBGL_lose_context), so iOS lets go of the 2048^2 drawing buffer on a purge; and it drops the async compile's material lists.
// Phone limits (judged automatically in models.html): MeshStandardMaterial / MeshBasicMaterial only; no transmission, no shadow maps, no bloom pass;
// <= 6 shader programs for all models together (the 2 post-process programs are listed apart); textures incl. environment <= 1.5 MB, each <= 512^2;
// one bake task (render + GPU glow + copy) desktop <= 8 ms; renderer init + first bake (with compile) desktop <= 120 ms; no Math.random.
import * as THREE from '../vendor/three.module.min.js';
export { THREE };

// ---------- limits and fixed colours (only here; models must not invent their own) ----------
export const LIMITS = { programs: 6, texBytes: 1.5 * 1048576, texSide: 512, tris: { normal: 1500, elite: 6000, boss: 10000 }, bakeMs: 8, coldMs: 120,
  glowGainP95: 0.03, glowGainExcludePt: 4, bodyP50: [45, 85], glowShare: { normal: [0.10, 0.22], elite: [0.12, 0.35], boss: [0.12, 0.35], crystal: [0.30, 0.50] },
  lineCorePt: 1.1, lineGapX: 2.5, lineMinRunPt: 3, egg: { coreLum: 230, coreSat: [0.10, 0.30], rings: 3 } };
export const COLOR = { RING: '#ffc55a', SHAFT: '#c9b45e', ELITE_GOLD: '#ffd84a', GOLD: '#ffd25a', GOLD_TIP: '#ffd84a' };
// ONE bake per model (player decision, v4): the same sprite is drawn from 110 pt (far row) to 192 pt (near row).
// Line widths are screen points at the 110 pt design size, measured across the line on screen (game camera); glowPath makes every
// segment come out at that width whatever the face angle (a vertical line on a 60 deg face gets a wider strip).
export const LINE = { main: 1.2, minor: 0.85, design: 110, coreWhite: 0.5 };
export const SPRITE = { bakePR: 2.26, pad: 1.2, preview: [110, 192] }; // elite on the main phone (440x894 dpr 3): 385 px
// screen context of a model: model units per screen point at the design size, and the game camera's view direction
export const TILT_GAME = 54;
let SCR = null;
export function screenFor(meta) { const K = meta.tier === 'normal' ? 1.15 : 1.29, viewW = K * meta.size * 1.3 * SPRITE.pad, t = TILT_GAME * Math.PI / 180;
  SCR = { viewW, unit: viewW / (LINE.design * (meta.fit ?? 1)), c: new THREE.Vector3(0, Math.sin(t), Math.cos(t)) }; return SCR; }
export function lineW(kind = 'main') { if (!SCR) throw new Error('screenFor(meta) first'); return LINE[kind] * SCR.unit; } // world width for a line seen face-on

// ---------- deterministic PRNG ----------
export function rng(seed) { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ---------- renderer + shared resources ----------
export const MAX = 2048;
let R = null, ENV = null, TEX = null, POST = null; const MAT_CACHE = new Map();
export const timing = {};
export function renderer() {
  if (R) return R; const t0 = performance.now();
  const cv = document.createElement('canvas'); cv.width = cv.height = MAX;
  R = new THREE.WebGLRenderer({ canvas: cv, antialias: false, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, depth: false, stencil: false });
  R.setOpaqueSort(SORT); R.setClearColor(0x000000, 0); R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.0; R.shadowMap.enabled = false; R.autoClear = false;
  timing.rendererMs = performance.now() - t0; return R;
}
// environment: RoomEnvironment pre-filtered offline (env-bake.js) into a 336x128 HalfFloat cube-UV texture; no PMREM at runtime
export async function init(base = '') {
  renderer(); const t0 = performance.now();
  if (!ENV) makeEnv(await fetchEnv(base));
  textures(); timing.initMs = performance.now() - t0; return R;
}
// game repo (edit 2): the same steps one by one, each its own task for the cold start. Order: initRenderer, fetchEnv (network, not a
// main-thread task), uploadEnv, makeTexture(0..2), compileProgram(0..5). After the last one, a bake compiles and uploads nothing.
export function initRenderer() { return renderer(); }
export async function fetchEnv(base = '') { const [meta, bin] = await Promise.all([fetch(base + 'env/room32.json').then(r => r.json()), fetch(base + 'env/room32.bin').then(r => r.arrayBuffer())]); return { meta, bin }; }
function makeEnv({ meta, bin }) {
  ENV = new THREE.DataTexture(new Uint16Array(bin), meta.w, meta.h, THREE.RGBAFormat, THREE.HalfFloatType); ENV.mapping = THREE.CubeUVReflectionMapping;
  ENV.magFilter = ENV.minFilter = THREE.LinearFilter; ENV.generateMipmaps = false; ENV.flipY = false; ENV.colorSpace = THREE.LinearSRGBColorSpace; ENV.needsUpdate = true; return ENV; }
export function uploadEnv(data) { if (!ENV) makeEnv(data); renderer().initTexture(ENV); return ENV; }
// i = 0 stone, 1 wear, 2 glow core falloff: built in this order (one rng sequence, as textures()) and put on the GPU
export function makeTexture(i) { const t = buildTex(i); renderer().initTexture(t); return t; }
// i = 0..3 the 4 model programs (textured Standard, plain Standard, transparent Standard, additive Basic: one kit material each, drawn
// with the bake's lights, environment and target type into a 4 x 4 target); 4, 5 the glow post-process (down, comp). Needs uploadEnv first.
export function compileProgram(i) {
  renderer(); const P = post();
  if (i < 4) { const m = [() => mat.body(), () => mat.gold(), () => mat.crystal('#ffffff'), () => mat.core('#ffffff')][i](), geo = i === 3 ? new THREE.PlaneGeometry(1, 1) : new THREE.BoxGeometry(1, 1, 1);
    const mesh = new THREE.Mesh(geo, m), scene = sceneFor(mesh), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10); cam.position.set(0, 0, 5); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(true);
    const t = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: true, samples: 4 });
    R.setRenderTarget(t); R.clear(true, true, false); R.render(scene, cam); R.setRenderTarget(null); scene.remove(mesh); geo.dispose(); t.dispose(); return; }
  if (i === 4) { const t = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false });
    P.down.uniforms.texel.value.set(0.25, 0.25); pass(P.down, t, 4); P.down.uniforms.src.value = null; R.setRenderTarget(null); t.dispose(); return; }
  if (i === 5) { pass(P.comp, null, 4); R.clear(true, false, false); return; }
  throw new Error('compileProgram(i): i in 0..5');
}
// game repo (edit 4): the async compile. compileStart(i) builds what compileProgram(i) draws (same kit material, geometry, lights, env and
// target type, so the same program cache key) and only compiles it; CPA[i] keeps the materials whose programs compileReady(i) polls.
const CPA = {};
export function parallelCompile() { return !!renderer().extensions.has('KHR_parallel_shader_compile'); }
export function compileStart(i) {
  renderer(); const P = post(); let scene, cam, t = null, mesh = null, geo = null;
  if (i < 4) { const m = [() => mat.body(), () => mat.gold(), () => mat.crystal('#ffffff'), () => mat.core('#ffffff')][i](); geo = i === 3 ? new THREE.PlaneGeometry(1, 1) : new THREE.BoxGeometry(1, 1, 1);
    mesh = new THREE.Mesh(geo, m); scene = sceneFor(mesh); cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 10); cam.position.set(0, 0, 5); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(true);
    t = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: true, samples: 4 }); }
  else if (i === 4) { P.quad.material = P.down; scene = P.scene; cam = P.cam; t = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false }); }
  else if (i === 5) { P.quad.material = P.comp; scene = P.scene; cam = P.cam; }
  else throw new Error('compileStart(i): i in 0..5');
  const prev = R.getRenderTarget(); let mats;
  R.setRenderTarget(t); try { mats = R.compile(scene, cam); } finally { R.setRenderTarget(prev); if (mesh) scene.remove(mesh); if (geo) geo.dispose(); if (t) t.dispose(); }
  CPA[i] = Array.from(mats);
}
export function compileReady(i) {
  const list = CPA[i]; if (!R || !list) return false;
  for (const m of list) { const p = R.properties.get(m).currentProgram; if (!p || !p.isReady()) return false; }
  return true;
}
export function env() { if (!ENV) throw new Error('await style.init() first'); return ENV; }

// ---------- procedural textures: 2 shared, 256^2 (RGBA8 + mips) ----------
const TS = 256;
function canvasTex(draw) { const c = document.createElement('canvas'); c.width = c.height = TS; draw(c.getContext('2d'), TS, TS); const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; t.colorSpace = THREE.SRGBColorSpace; return t; }
function mottle(x, w, h, r, base, amp, blobs) {
  x.fillStyle = base; x.fillRect(0, 0, w, h);
  for (let i = 0; i < blobs; i++) { const px = r() * w, py = r() * h, s = 3 + r() * 23, v = (r() - 0.5) * amp; const g = x.createRadialGradient(px, py, 0, px, py, s);
    g.addColorStop(0, v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`); g.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = g; x.fillRect(px - s, py - s, 2 * s, 2 * s); }
  for (let i = 0; i < w * h / 40; i++) { const v = r(); x.fillStyle = v > 0.5 ? `rgba(255,255,255,${(v - 0.5) * 0.14})` : `rgba(0,0,0,${(0.5 - v) * 0.18})`; x.fillRect(r() * w, r() * h, 1, 1); }
}
// v1.4 final (final review 12-11, cold start sec. 4.5): after a lost WebGL context ('webglcontextrestored') or to free the GPU, drop every cache -
// renderer, env, the 3 canvas textures, the glow post-process targets and the kit materials - so the next init() builds them again from scratch.
// Baked sprites are plain 2D canvases and stay valid. Pictures are unchanged (the same seeds rebuild the same textures).
export function reset() {
  for (const m of MAT_CACHE.values()) m.dispose(); MAT_CACHE.clear();
  if (TEX) for (const t of Object.values(TEX)) if (t && t.dispose) t.dispose();
  if (ENV) ENV.dispose();
  if (POST) { for (const k of ['down', 'comp']) if (POST[k] && POST[k].dispose) POST[k].dispose(); for (const t of Object.values(POST.rts)) if (t && t.dispose) t.dispose(); if (POST.quad) POST.quad.geometry.dispose(); }
  if (TEXB) for (const t of TEXB.list) t.dispose(); // game repo (edit 2): textures half built by makeTexture(i)
  if (R) { R.dispose(); try { const gl = R.getContext(); if (gl && !gl.isContextLost()) R.forceContextLoss(); } catch (e) { /* no WEBGL_lose_context */ } } // edit 5
  for (const k of Object.keys(CPA)) delete CPA[k]; // edit 5: the async compile's materials
  R = ENV = TEX = POST = null; TEXB = null; SCR = null; }
// game repo (edit 2): textures() built one texture per step (buildTex(i), same order and rng sequence), so makeTexture(i) can be its own task
let TEXB = null; // { r, list } while textures are being built
function buildTex(i) {
  if (TEX) return [TEX.stone, TEX.wear, TEX.glow][i]; if (!TEXB) TEXB = { r: rng(7), list: [] }; const r = TEXB.r;
  while (TEXB.list.length <= i) TEXB.list.push(TEX_STEPS[TEXB.list.length](r));
  const t = TEXB.list[i]; if (TEXB.list.length === 3) { const [stone, wear, glow] = TEXB.list; TEX = { stone, wear, glow }; TEXB = null; } return t; }
export function textures() { if (!TEX) buildTex(2); return TEX; }
const TEX_STEPS = [
  r => canvasTex((x, w, h) => { mottle(x, w, h, r, '#808080', 0.14, 160);
    x.strokeStyle = 'rgba(0,0,0,0.32)'; x.lineWidth = 1; for (let i = 0; i < 20; i++) { x.beginPath(); let px = r() * w, py = r() * h; x.moveTo(px, py); for (let k = 0; k < 4; k++) { px += (r() - 0.5) * 22; py += (r() - 0.5) * 22; x.lineTo(px, py); } x.stroke(); } }),
  r => canvasTex((x, w, h) => { mottle(x, w, h, r, '#d8d8d8', 0.1, 120);
    for (let i = 0; i < 26; i++) { const px = r() * w, g = x.createLinearGradient(0, 0, 0, h); g.addColorStop(0, 'rgba(30,25,10,0)'); g.addColorStop(0.6 + r() * 0.3, `rgba(30,25,10,${0.05 + r() * 0.07})`); g.addColorStop(1, 'rgba(30,25,10,0.12)'); x.fillStyle = g; x.fillRect(px, 0, 1 + r() * 2, h); }
    x.strokeStyle = 'rgba(255,255,255,0.35)'; for (let i = 0; i < 30; i++) { const px = r() * w, py = r() * h; x.beginPath(); x.moveTo(px, py); x.lineTo(px + (r() - 0.5) * 15, py + (r() - 0.5) * 4); x.stroke(); } }),
  () => { // radial falloff for glow cores (white rgb, alpha = (1 - r^2)^2), 64^2
    const G = 64, gd = new Uint8Array(G * G * 4); for (let y = 0; y < G; y++) for (let x = 0; x < G; x++) { const r2 = ((x + 0.5 - G / 2) ** 2 + (y + 0.5 - G / 2) ** 2) / (G / 2) ** 2, i = (y * G + x) * 4;
      gd[i] = gd[i + 1] = gd[i + 2] = 255; gd[i + 3] = Math.round(255 * Math.max(0, 1 - r2) ** 2); }
    const glow = new THREE.DataTexture(gd, G, G, THREE.RGBAFormat); glow.magFilter = THREE.LinearFilter; glow.minFilter = THREE.LinearMipmapLinearFilter; glow.generateMipmaps = true; glow.needsUpdate = true; return glow; },
];
// every texture the kit puts on the GPU; bytes include mips
export function texStats() { const t = textures(), list = Object.entries(t).map(([k, v]) => ({ name: k, w: v.image.width, h: v.image.height, format: 'RGBA8+mips', bytes: Math.round(v.image.width * v.image.height * 4 * 4 / 3) }));
  if (ENV) list.push({ name: 'env (room, cube-UV)', w: ENV.image.width, h: ENV.image.height, format: 'RGBA16F', bytes: ENV.image.width * ENV.image.height * 8 });
  return { list, count: list.length, bytes: list.reduce((s, q) => s + q.bytes, 0) }; }

// ---------- materials (cached). Allowed program variants: textured Standard, plain Standard, transparent Standard, transparent Basic ----------
const KIT_MATS = new WeakSet(); // v1.3: the white list is by identity: only materials made here
const cached = (key, make) => { if (!MAT_CACHE.has(key)) { const m = make(); m.userData.key = key; KIT_MATS.add(m); MAT_CACHE.set(key, m); } return MAT_CACHE.get(key); };
export const STONE_TONE = { top: 0.062, side: 0.085, deep: 0.045, rough: 0.68, env: 0.7, tint: '#93a39a' }; // v1-like light cool grey with a green cast; rough: lower = facets catch the key light
export function albedoColor(target, tint = STONE_TONE.tint, texMean = 0.5) {
  const c = new THREE.Color(tint); const lum = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b, tm = new THREE.Color().setRGB(texMean, texMean, texMean, THREE.SRGBColorSpace).r;
  return c.multiplyScalar(target / (lum * tm)); }
const mixWhite = (c, k) => new THREE.Color(c).lerp(new THREE.Color('#ffffff'), k);
export const mat = {
  body: (tone = 'side', tint = STONE_TONE.tint, metal = 0.2) => cached(`body|${tone}|${tint}|${metal}`, () => { const m = new THREE.MeshStandardMaterial({ color: albedoColor(STONE_TONE[tone], tint), map: textures().stone, roughnessMap: textures().stone, roughness: STONE_TONE.rough, metalness: metal, flatShading: true, envMapIntensity: STONE_TONE.env }); m.userData.cls = tone === 'top' ? 'stoneTop' : 'stone'; return m; }),
  // dark channel under inlaid lines (its own class: not counted as stone surface)
  groove: () => cached('groove', () => { const m = new THREE.MeshStandardMaterial({ color: albedoColor(0.02), map: textures().stone, roughnessMap: textures().stone, roughness: 0.85, metalness: 0.2, flatShading: true, envMapIntensity: 0.45 }); m.userData.cls = 'groove'; return m; }),
  // polished gold, no texture (same program as lines): edge highlights from key light + env
  gold: (tint = COLOR.GOLD, rough = 0.45, glow = 0, metal = 0.1, envK = 0.3) => cached(`gold|${tint}|${rough}|${glow}|${metal}|${envK}`, () => new THREE.MeshStandardMaterial({ color: tint, roughness: rough, metalness: metal, flatShading: true, envMapIntensity: envK, emissive: tint, emissiveIntensity: glow })),
  // worn gold (textured program) for plinths and trims
  goldWorn: (tint = COLOR.GOLD) => cached(`goldWorn|${tint}`, () => new THREE.MeshStandardMaterial({ color: tint, map: textures().wear, roughnessMap: textures().wear, roughness: 0.5, metalness: 1, flatShading: true, envMapIntensity: 1.4 })),
  // glow line: on screen a white-ish core (colour mixed with white); the halo (mask pass) uses the pure colour
  line: (c, k = 1.0, white = LINE.coreWhite, halo = 1.0) => cached(`line|${c}|${k}|${white}|${halo}`, () => { const m = new THREE.MeshStandardMaterial({ color: '#000', emissive: mixWhite(c, white), emissiveIntensity: k, roughness: 0.5, metalness: 0, flatShading: true });
    m.userData.halo = { emissive: new THREE.Color(c), k: k * halo }; return m; }),
  crystal: (c, glow = 0.6, opacity = 0.8, halo = 1.0, rough = 0.15, envK = 1.2) => cached(`crystal|${c}|${glow}|${opacity}|${halo}|${rough}|${envK}`, () => { const m = new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: glow, roughness: rough, metalness: 0.1, transparent: true, opacity, depthWrite: false, flatShading: true, envMapIntensity: envK }); // rough/envK: a glass egg with a glow core needs a dull front facet, or that facet reads as a flat white plate
    m.userData.halo = { emissive: new THREE.Color(c), k: glow * halo }; return m; }),
  // glow core layer: camera-facing quad with the radial falloff texture, additive (one Basic program). Use glowCore() to place it.
  core: (c, k = 1.0) => cached(`core|${c}|${k}`, () => { const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(k), map: textures().glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    m.userData.halo = { color: new THREE.Color(c).multiplyScalar(k) }; return m; }),
};
export function linearLum(c) { return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b; }

// ---------- lights (fixed rig) ----------
export const LIGHT = { hemi: 0.18, key: 2.8, keyPos: [-4, 7, 5], rim: 1.2, fill: 0.12, fillColor: '#ffffff', env: 0.6 }; // v1.1: fill was '#9fffb4' // replica v1 rig (no shadows)
export function lights(scene, fillColor) { const L = LIGHT;
  scene.add(new THREE.HemisphereLight('#a8b4c8', '#0a0c10', L.hemi));
  const key = new THREE.DirectionalLight('#fff4e6', L.key); key.position.set(...L.keyPos); scene.add(key);
  const rim = new THREE.DirectionalLight('#b8d8ff', L.rim); rim.position.set(4, 3, -5); scene.add(rim);
  const fill = new THREE.DirectionalLight(fillColor || L.fillColor || '#ffffff', L.fill); fill.position.set(3, 1, 4); scene.add(fill);
}
export function sceneFor(model) { const s = new THREE.Scene(); s.environment = env(); s.environmentIntensity = LIGHT.env; lights(s, model.userData && model.userData.fillColor); s.add(model); return s; }

// ---------- geometry helpers ----------
export const AP = Math.cos(Math.PI / 6);
const V = a => a.isVector3 ? a.clone() : new THREE.Vector3(...a);
// stone block: front face jittered, front edges pulled back. Box groups: 0 +x, 1 -x, 2 +y (top), 3 -y, 4 +z (front), 5 -z
// position hash in [0, 1): v1.4 final (review 3, issue 10) integer-only - the coordinates are quantised to 1e-4 and mixed with Math.imul, so V8 and
// JavaScriptCore give the same bits (Math.sin's last bit may differ between engines; x 43758 then fract() would flip). No model uses jitter yet.
const hash01 = (x, y, z, k) => { let h = Math.imul(Math.round(x * 1e4) | 0, 0x9E3779B1) ^ Math.imul(Math.round(y * 1e4) | 0, 0x85EBCA77) ^ Math.imul(Math.round(z * 1e4) | 0, 0xC2B2AE3D) ^ Math.imul(k | 0, 0x27D4EB2F);
  h = Math.imul(h ^ (h >>> 15), 0x2C1B3C6D); h = Math.imul(h ^ (h >>> 12), 0x297A2D39); h ^= h >>> 15; return (h >>> 0) / 4294967296; };
export function chiselBox(w, h, d, r, segX = 2, segY = 1, amt = 1, jitter = false) {
  const g = new THREE.BoxGeometry(w, h, d, segX, segY, 1), p = g.attributes.position, key = new Map();
  for (let i = 0; i < p.count; i++) { const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = x.toFixed(4) + ',' + y.toFixed(4) + ',' + z.toFixed(4);
    if (!key.has(k)) { let dx = 0, dy = 0, dz = 0; if (z > 0) { const ex = Math.abs(Math.abs(x) - w / 2) < 1e-4, ey = Math.abs(Math.abs(y) - h / 2) < 1e-4;
        dz = (-r() * 0.03 - (ex || ey ? 0.03 + r() * 0.015 : 0)) * amt; // only inward: a line laid 0.01 over the face is never buried
        // no in-face jitter unless asked (the approved queen has none); `jitter` uses a position hash, never r(), so the depth pattern stays
        if (jitter) { if (!ex) dx = (hash01(x, y, z, 1) - 0.5) * w * 0.08 * amt; if (!ey) dy = (hash01(x, y, z, 2) - 0.5) * h * 0.08 * amt; }
        if (ex) dx = -Math.sign(x) * (0.012 + r() * 0.01) * amt; if (ey) dy = -Math.sign(y) * (0.012 + r() * 0.01) * amt; }
      key.set(k, [dx, dy, dz]); }
    const [dx, dy, dz] = key.get(k); p.setXYZ(i, x + dx, y + dy, z + dz); }
  g.computeVertexNormals(); return boxUV(g, 1.6);
}
// material array for a box whose local +y is world up: the top face gets the 'top' stone
export const boxMats = (sideM, topM, botM = sideM) => [sideM, sideM, topM, botM, sideM, sideM];
export function boxUV(geo, scale = 1) {
  const p = geo.attributes.position, n = geo.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) { const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i)); let u, v;
    if (ay >= ax && ay >= az) { u = p.getX(i); v = p.getZ(i); } else if (ax >= az) { u = p.getZ(i); v = p.getY(i); } else { u = p.getX(i); v = p.getY(i); }
    uv[2 * i] = u * scale; uv[2 * i + 1] = v * scale; }
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return geo;
}
// frame of face k of a regular n-gon prism (normal angle k*360/n, 0 = +z = front); tilt leans it back (pi/2 = lying flat)
export function faceFrame(k, ap, y, tilt = 0, phase = 0, n = 6) {
  const phi = k * 2 * Math.PI / n + phase, nn = new THREE.Vector3(Math.sin(phi), 0, Math.cos(phi)), u = new THREE.Vector3(Math.cos(phi), 0, -Math.sin(phi)), v = new THREE.Vector3(0, 1, 0);
  if (tilt) { v.applyAxisAngle(u, -tilt); nn.applyAxisAngle(u, -tilt); }
  return { o: new THREE.Vector3(Math.sin(phi) * ap, y, Math.cos(phi) * ap), u, v, n: nn };
}
// frame from any plane: origin, normal, and an in-plane 'u' direction
export function planeFrame(o, n, u) { const N = V(n).normalize(), U = V(u).addScaledVector(N, -V(u).dot(N)).normalize(); return { o: V(o), u: U, v: N.clone().cross(U), n: N }; }
export const facePt = (f, u, v, off = 0) => f.o.clone().addScaledVector(f.u, u).addScaledVector(f.v, v).addScaledVector(f.n, off);
export function placeOnFace(obj, f, cu, cv, off = 0, dirU = 1, dirV = 0) {
  const X = f.u.clone().multiplyScalar(dirU).addScaledVector(f.v, dirV).normalize(), Z = f.n.clone(), Y = Z.clone().cross(X);
  obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(X, Y, Z)); obj.position.copy(f.o).addScaledVector(f.u, cu).addScaledVector(f.v, cv).addScaledVector(f.n, off); return obj;
}
// strip along any 3D polyline: width w (number, or one per point) across, height d along the surface normal n (array/Vector3, or function(i, p)). Mitred joins, one mesh.
export function stripGeometry(pts, n, w, d, off = 0, closed = false) {
  const P = pts.map(V), m = P.length, N = P.map((p, i) => V(typeof n === 'function' ? n(i, p) : n).normalize()), segs = closed ? m : m - 1;
  const T = i => P[(i + 1) % m].clone().sub(P[i]).normalize(), bot = [], top = [];
  for (let i = 0; i < m; i++) { const end = !closed && (i === 0 || i === m - 1); let t, s = 1;
    if (end) t = T(i === 0 ? 0 : m - 2); else { const a = T((i - 1 + m) % m), b = T(i); t = a.clone().add(b).normalize(); s = Math.max(0.35, a.dot(t)); }
    const wi = Array.isArray(w) ? w[i] : w, b = N[i].clone().cross(t).normalize().multiplyScalar(wi / 2 / s), base = P[i].clone().addScaledVector(N[i], off);
    if (end) base.addScaledVector(t, (i === 0 ? -1 : 1) * wi / 2);
    bot.push([base.clone().sub(b), base.clone().add(b)]); top.push([base.clone().sub(b).addScaledVector(N[i], d), base.clone().add(b).addScaledVector(N[i], d)]); }
  const pos = [], tri = (a, b, c, o) => { const fn = b.clone().sub(a).cross(c.clone().sub(a)), mid = a.clone().add(b).add(c).multiplyScalar(1 / 3); if (fn.dot(mid.sub(o)) < 0) pos.push(...a.toArray(), ...c.toArray(), ...b.toArray()); else pos.push(...a.toArray(), ...b.toArray(), ...c.toArray()); };
  const quad = (a, b, c, e, o) => { tri(a, b, c, o); tri(a, c, e, o); };
  const mid = i => bot[i][0].clone().add(bot[i][1]).add(top[i][0]).add(top[i][1]).multiplyScalar(0.25);
  for (let s = 0; s < segs; s++) { const i = s, j = (s + 1) % m, o = mid(i).add(mid(j)).multiplyScalar(0.5);
    quad(top[i][0], top[i][1], top[j][1], top[j][0], o); quad(bot[i][0], top[i][0], top[j][0], bot[j][0], o); quad(top[i][1], bot[i][1], bot[j][1], top[j][1], o); }
  if (!closed) { const e = m - 1; quad(bot[0][1], top[0][1], top[0][0], bot[0][0], mid(0).add(mid(1)).multiplyScalar(0.5)); quad(bot[e][0], top[e][0], top[e][1], bot[e][1], mid(e).add(mid(e - 1)).multiplyScalar(0.5)); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.computeVertexNormals(); return g;
}
// glow line along any path: white-ish core + a dim pure-colour fringe (the 'colour halo' that stays sharp on stone).
export const FRINGE = { width: 2.2, k: 0.06 };
// per-point widths that give `pt` screen points across the line on the game camera (needs screenFor(meta)): strip direction b = n x t,
// on screen the width is the part of b's projection perpendicular to t's projection, plus the strip's side wall (height d) where it shows
export function screenWidths(pts, n, pt, closed = false, minF = 0.4, d = 0) {
  const P = pts.map(V), m = P.length, c = SCR.c, T = i => P[(i + 1) % m].clone().sub(P[i]).normalize();
  return P.map((p, i) => { const end = !closed && (i === 0 || i === m - 1), t = end ? T(i === 0 ? 0 : m - 2) : T((i - 1 + m) % m).add(T(i)).normalize();
    const N = V(typeof n === 'function' ? n(i, p) : n).normalize(), b = N.clone().cross(t).normalize(), tp = t.clone().addScaledVector(c, -t.dot(c)), bp = b.addScaledVector(c, -b.dot(c));
    const np = N.clone().addScaledVector(c, -N.dot(c)), tl = Math.max(1e-6, tp.length()), f = tp.clone().cross(bp).length() / tl, side = 0.5 * d * tp.clone().cross(np).length() / tl; // half: measured on the bakes, the full side wall over-corrects on 60 deg faces
    return Math.max(0.5 * pt * SCR.unit, pt * SCR.unit - side) / Math.max(minF, f); }); }
// opt: pt (screen points, preferred) or w (world width), d (height above the surface), off, closed, mat, fringe (in core widths; 0 = none), groove (dark channel each side, in core widths), part, name.
// Every path is recorded in parent.userData.paths (centre line, normals) for the spacing / fragment checks.
export function glowPath(parent, pts, n, opt = {}) {
  const P = pts.map(V), d = opt.d ?? 0.02, w = opt.pt ? screenWidths(P, n, opt.pt, opt.closed, 0.4, d) : (opt.w ?? 0.04), off = opt.off ?? 0, m = opt.mat || mat.line(opt.color || '#5dff7a'), fr = opt.fringe ?? FRINGE.width;
  const sc = k => Array.isArray(w) ? w.map(x => x * k) : w * k, gOff = off + (opt.groove ? 0.004 : 0);
  if (opt.groove) { const gm = new THREE.Mesh(stripGeometry(P, n, sc(1 + 2 * opt.groove), 0.004, off, opt.closed), opt.grooveMat || mat.groove()); gm.userData.part = 'groove'; parent.add(gm); }
  if (fr && m.userData.halo && m.userData.halo.emissive) { const fm = mat.line('#' + m.userData.halo.emissive.getHexString(), FRINGE.k, 0, 1.0), fo = new THREE.Mesh(stripGeometry(P, n, sc(fr), d * 0.5, gOff, opt.closed), fm); fo.userData.glow = true; fo.userData.part = 'fringe'; parent.add(fo); }
  const o = new THREE.Mesh(stripGeometry(P, n, w, d, gOff, opt.closed), m); o.userData.glow = true; o.userData.part = opt.part || 'line'; parent.add(o);
  (parent.userData.paths ||= []).push({ name: opt.name || '', part: o.userData.part, pts: P.map(p => p.toArray()), n: P.map((p, i) => V(typeof n === 'function' ? n(i, p) : n).normalize().toArray()), closed: !!opt.closed, pt: opt.pt ?? null, lift: d + gOff });
  return o;
}
// glowing core: camera-facing quads with the radial falloff, added together (outer = colour, inner = colour mixed with white).
// layers: [[radius, colour, intensity], ...] outer first. The quads turn to the camera on every render (bake, mask and measure passes).
// toward: the quads sit this far in front of pos (towards the camera), so they do not cut into floors behind the glowing object.
export function glowCore(parent, pos, layers, part = 'core', toward = 0) {
  const q = new THREE.Quaternion(), d = new THREE.Vector3(), P0 = V(pos); return layers.map(([r, c, k], i) => { const o = new THREE.Mesh(new THREE.PlaneGeometry(2 * r, 2 * r), mat.core(c, k)); o.position.copy(P0); o.renderOrder = 10 + i; o.userData.glow = true; o.userData.part = part;
    o.onBeforeRender = (rr, s, cam) => { o.parent.getWorldQuaternion(q); q.invert(); o.quaternion.copy(q).multiply(cam.quaternion); cam.getWorldDirection(d); o.position.copy(P0).addScaledVector(d.applyQuaternion(q), -toward); o.updateMatrixWorld(true); }; parent.add(o); return o; }); }
export function glowLine(parent, f, uv, opt = {}) { return glowPath(parent, uv.map(([u, v]) => facePt(f, u, v)), f.n, opt); } // points in face (u,v)
export function glowPoly(parent, pts, n, opt = {}) { return glowPath(parent, pts, n, Object.assign({}, opt, { closed: true })); }
// glow strips along sharp edges of a mesh (dihedral > angle deg); filter(a, b, n1, n2) chooses edges
export function edgeGlow(parent, mesh, angle = 40, filter = () => true, opt = {}) {
  mesh.updateMatrixWorld(true); const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry, p = g.attributes.position, M = mesh.matrixWorld, map = new Map(), q = v => v.toArray().map(x => x.toFixed(4)).join(',');
  for (let t = 0; t < p.count; t += 3) { const v = [0, 1, 2].map(k => new THREE.Vector3().fromBufferAttribute(p, t + k).applyMatrix4(M)); const fn = v[1].clone().sub(v[0]).cross(v[2].clone().sub(v[0])).normalize();
    for (let k = 0; k < 3; k++) { const a = v[k], b = v[(k + 1) % 3], key = [q(a), q(b)].sort().join('|'); if (!map.has(key)) map.set(key, { a, b, n: [] }); map.get(key).n.push(fn); } }
  const cos = Math.cos(angle * Math.PI / 180), res = [];
  for (const e of map.values()) { if (e.n.length !== 2 || e.n[0].dot(e.n[1]) > cos || !filter(e.a, e.b, e.n[0], e.n[1])) continue; res.push(glowPath(parent, [e.a, e.b], e.n[0].clone().add(e.n[1]).normalize(), opt)); }
  return res;
}
// symmetric copies: mirror through a plane (axis x, y or z) — three flips the winding itself; radial: n copies around y
export function mirror(obj, axis = 'x') { const c = obj.clone(), s = { x: [-1, 1, 1], y: [1, -1, 1], z: [1, 1, -1] }[axis]; c.applyMatrix4(new THREE.Matrix4().makeScale(...s)); if (obj.parent) obj.parent.add(c); return c; }
export function radial(make, n, parent, phase = 0) { const out = []; for (let k = 0; k < n; k++) { const g = new THREE.Group(); g.rotation.y = phase + k * 2 * Math.PI / n; g.add(make(k)); if (parent) parent.add(g); out.push(g); } return out; }
// faceted gem / egg shell with pentagon + hexagon facets (dual of a geodesic sphere; every facet exactly planar). detail 1 = 12 pent + 30 hex
export function goldberg(detail = 1) {
  const ico = new THREE.IcosahedronGeometry(1, detail), p = ico.attributes.position, idx = new Map(), verts = [], tris = [];
  const vid = v => { const k = v.toArray().map(x => x.toFixed(5)).join(','); if (!idx.has(k)) { idx.set(k, verts.length); verts.push(v.clone().normalize()); } return idx.get(k); };
  for (let t = 0; t < p.count; t += 3) tris.push([0, 1, 2].map(k => vid(new THREE.Vector3().fromBufferAttribute(p, t + k))));
  const dual = tris.map(([a, b, c]) => { const A = verts[a], B = verts[b], C = verts[c], M = new THREE.Matrix3().set(A.x, A.y, A.z, B.x, B.y, B.z, C.x, C.y, C.z).invert(); return new THREE.Vector3(1, 1, 1).applyMatrix3(M); });
  const around = verts.map(() => []); tris.forEach((t, i) => t.forEach(v => around[v].push(i)));
  const pos = [];
  verts.forEach((v, vi) => { const u = new THREE.Vector3(0, 1, 0).cross(v); if (u.lengthSq() < 1e-6) u.set(1, 0, 0); u.normalize(); const w = v.clone().cross(u);
    const poly = around[vi].map(i => dual[i]).sort((a, b) => Math.atan2(a.dot(w), a.dot(u)) - Math.atan2(b.dot(w), b.dot(u)));
    const c = poly.reduce((s, q) => s.add(q), new THREE.Vector3()).multiplyScalar(1 / poly.length);
    for (let i = 0; i < poly.length; i++) { const a = poly[i], b = poly[(i + 1) % poly.length]; const fn = a.clone().sub(c).cross(b.clone().sub(c)); if (fn.dot(v) >= 0) pos.push(...c.toArray(), ...a.toArray(), ...b.toArray()); else pos.push(...c.toArray(), ...b.toArray(), ...a.toArray()); } });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3 * 2), 2)); g.computeVertexNormals(); return g;
}
export function countTris(o) { let n = 0; o.traverse(m => { if (m.isMesh) { const g = m.geometry; n += (g.index ? g.index.count : g.attributes.position.count) / 3; } }); return n; }
// merge static opaque meshes sharing material + glow flag + part into one mesh (fewer draw calls). Transparent / renderOrder meshes are kept.
export function mergeByMaterial(root) {
  root.updateMatrixWorld(true); const inv = root.matrixWorld.clone().invert(), buckets = new Map(), drop = [];
  root.traverse(o => { if (!o.isMesh || o.renderOrder || [].concat(o.material).some(m => m.transparent)) return;
    const M = inv.clone().multiply(o.matrixWorld), g0 = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone(); g0.applyMatrix4(M);
    const P = g0.attributes.position, U = g0.attributes.uv; if (M.determinant() < 0) for (let t = 0; t < P.count; t += 3) { const a = [P.getX(t + 1), P.getY(t + 1), P.getZ(t + 1)], b = [U ? U.getX(t + 1) : 0, U ? U.getY(t + 1) : 0];
      P.setXYZ(t + 1, P.getX(t + 2), P.getY(t + 2), P.getZ(t + 2)); P.setXYZ(t + 2, ...a); if (U) { U.setXY(t + 1, U.getX(t + 2), U.getY(t + 2)); U.setXY(t + 2, ...b); } }
    const groups = Array.isArray(o.material) ? o.geometry.groups : [{ start: 0, count: P.count, materialIndex: -1 }];
    for (const gr of groups) { const m = gr.materialIndex < 0 ? o.material : o.material[gr.materialIndex], key = m.uuid + '|' + !!o.userData.glow + '|' + (o.userData.part || '');
      if (!buckets.has(key)) buckets.set(key, { m, glow: !!o.userData.glow, part: o.userData.part, pos: [], uv: [] }); const b = buckets.get(key);
      for (let i = gr.start; i < Math.min(P.count, gr.start + gr.count); i++) { b.pos.push(P.getX(i), P.getY(i), P.getZ(i)); b.uv.push(U ? U.getX(i) : 0, U ? U.getY(i) : 0); } }
    drop.push(o); });
  for (const o of drop) o.parent.remove(o);
  for (const b of buckets.values()) { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2)); g.computeVertexNormals();
    const o = new THREE.Mesh(g, b.m); o.userData.glow = b.glow; o.userData.part = b.part; root.add(o); }
  return root;
}

// ---------- GPU glow (replaces bloom and the old CPU glow2D) ----------
// Mask pass: same scene; non-glow materials write depth only (colorWrite off); glow parts (mesh.userData.glow) show their pure halo colour.
// The mask (linear HDR) is drawn at 1/2 size, filtered down to 1/4, 1/8 and 1/16, tone-mapped and added over the tone-mapped image (weights w4, w8, w16). No pixel read-back.
const VS = `in vec3 position; out vec2 vUv; void main(){ vUv = position.xy * 0.5 + 0.5; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const TONE = `uniform float exposure;
vec3 RRTAndODTFit(vec3 v){ vec3 a = v*(v+0.0245786)-0.000090537; vec3 b = v*(0.983729*v+0.4329510)+0.238081; return a/b; }
vec3 aces(vec3 c){ const mat3 I = mat3(vec3(0.59719,0.07600,0.02840), vec3(0.35458,0.90834,0.13383), vec3(0.04823,0.01566,0.83777));
  const mat3 O = mat3(vec3(1.60475,-0.10208,-0.00327), vec3(-0.53108,1.10813,-0.07276), vec3(-0.07367,-0.00605,1.07602)); c *= exposure/0.6; c = I*c; c = RRTAndODTFit(c); c = O*c; return clamp(c,0.0,1.0); }
vec3 srgb(vec3 c){ return mix(pow(c, vec3(0.41666))*1.055-0.055, c*12.92, vec3(lessThanEqual(c, vec3(0.0031308)))); }
vec4 display(vec4 p){ if (p.a <= 0.0001) return vec4(0.0); float a = min(p.a, 1.0); return vec4(srgb(aces(p.rgb/a))*a, a); }`;
const FS_DOWN = `precision highp float; uniform sampler2D src; uniform vec2 texel; in vec2 vUv; out vec4 o;
void main(){ vec2 h = texel*0.5; o = (texture(src, vUv)*4.0 + texture(src, vUv+vec2(-h.x,-h.y)) + texture(src, vUv+vec2(h.x,-h.y)) + texture(src, vUv+vec2(-h.x,h.y)) + texture(src, vUv+vec2(h.x,h.y))) / 8.0; }`;
const FS_COMP = `precision highp float; uniform sampler2D scn; uniform sampler2D q4; uniform sampler2D q8; uniform sampler2D q16; uniform vec2 t4; uniform vec2 t8; uniform vec2 t16; uniform vec3 wgt; uniform float onBody; in vec2 vUv; out vec4 o; ${TONE}
vec4 up(sampler2D s, vec2 t){ vec2 h = t*0.5; vec4 c = texture(s, vUv+vec2(-t.x,0.0)) + texture(s, vUv+vec2(t.x,0.0)) + texture(s, vUv+vec2(0.0,-t.y)) + texture(s, vUv+vec2(0.0,t.y));
  c += (texture(s, vUv+vec2(-h.x,h.y)) + texture(s, vUv+vec2(h.x,h.y)) + texture(s, vUv+vec2(-h.x,-h.y)) + texture(s, vUv+vec2(h.x,-h.y)))*2.0; return c/12.0; }
void main(){ vec4 s = display(texture(scn, vUv)); vec2 e = min(vUv, 1.0 - vUv); vec3 g = (up(q4, t4)*wgt.x + up(q8, t8)*wgt.y + up(q16, t16)*wgt.z).rgb * mix(1.0, onBody, s.a) * smoothstep(0.0, 0.08, min(e.x, e.y)); vec3 gd = srgb(aces(max(g, vec3(0.0)))); o = clamp(vec4(s.rgb + gd, max(s.a, max(gd.r, max(gd.g, gd.b)))), 0.0, 1.0); }`;
function post() {
  if (POST) return POST; const quad = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)));
  quad.frustumCulled = false; const scene = new THREE.Scene(); scene.add(quad); const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const mk = (fs, u) => new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VS, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false });
  const down = mk(FS_DOWN, { src: { value: null }, texel: { value: new THREE.Vector2() } });
  const comp = mk(FS_COMP, { scn: { value: null }, q4: { value: null }, q8: { value: null }, q16: { value: null }, t4: { value: new THREE.Vector2() }, t8: { value: new THREE.Vector2() }, t16: { value: new THREE.Vector2() }, wgt: { value: new THREE.Vector3() }, onBody: { value: GLOW.onBody }, exposure: { value: 1 } });
  POST = { quad, scene, cam, down, comp, rts: {} }; return POST;
}
function target(name, S, o = {}) { const P = post(); let t = P.rts[name]; if (t && t.width === S) return t; if (t) t.dispose();
  t = new THREE.WebGLRenderTarget(S, S, Object.assign({ type: THREE.HalfFloatType, magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, generateMipmaps: false, depthBuffer: false }, o)); P.rts[name] = t; return t; }
function pass(m, dst, S) { const P = post(); P.quad.material = m; R.setRenderTarget(dst); if (!dst) R.setViewport(0, 0, S, S); R.render(P.scene, P.cam); }
// v1.1: opaque draw order that does not depend on material ids (they depend on which models were built before); in the mask pass all
// non-glow parts (depth only) go before all glow parts, so an occluder always hides the glow behind it
const SORT = (a, b) => a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || a.z - b.z || a.id - b.id;
const SORT_MASK = (a, b) => (a.object.userData.glow ? 1 : 0) - (b.object.userData.glow ? 1 : 0) || SORT(a, b);
function maskMode(scene, on) { R.setOpaqueSort(on ? SORT_MASK : SORT); const seen = new Set(); scene.traverse(o => { if (!o.isMesh) return; for (const m of [].concat(o.material)) { if (seen.has(m)) continue; seen.add(m);
  if (on) { m.userData.saved = { cw: m.colorWrite, e: m.emissive && m.emissive.clone(), k: m.emissiveIntensity, c: m.color && m.color.clone() };
    if (!o.userData.glow || !m.userData.halo) { m.colorWrite = false; continue; } const h = m.userData.halo; if (h.emissive) { m.emissive.copy(h.emissive); m.emissiveIntensity = h.k; } if (h.color) m.color.copy(h.color); }
  else if (m.userData.saved) { const s = m.userData.saved; m.colorWrite = s.cw; if (s.e) m.emissive.copy(s.e); if (s.k !== undefined) m.emissiveIntensity = s.k; if (s.c) m.color.copy(s.c); delete m.userData.saved; } } }); }
// halo weights for the 1/4, 1/8, 1/16 levels (the 1/16 level is the soft v1-like haze; it fades out over the outer 8% of the sprite); onBody = how much halo lands on opaque (model) pixels
export const GLOW = { w: [0.24, 0.18, 0.14], onBody: 0.45 };
// a material shared by glow and non-glow meshes would break the mask: refuse it
export function checkGlowMats(root) { const g = new Set(), n = new Set(); root.traverse(o => { if (o.isMesh) for (const m of [].concat(o.material)) (o.userData.glow ? g : n).add(m); }); const both = [...g].filter(m => n.has(m)); if (both.length) throw new Error('material used by glow and non-glow meshes: ' + both.map(m => m.userData.key).join(', ')); }
// bake one frame into the bottom-left S x S of the renderer canvas; returns the canvas y of its top row
const RB = { willReadFrequently: true }; // v1.3: measuring sink only (bakeMs); see the change log
export function bakeFrame(scene, cam, S, glow = GLOW.w) {
  renderer(); const P = post(), H = R.domElement.height;
  const sc = target('scene', S, { samples: 4, depthBuffer: true });
  R.setRenderTarget(sc); R.clear(true, true, false); R.render(scene, cam);
  const h2 = Math.max(2, S >> 1), h4 = Math.max(1, S >> 2), h8 = Math.max(1, S >> 3), h16 = Math.max(1, S >> 4);
  const mk = target('mask', h2, { depthBuffer: true }); maskMode(scene, true); R.setRenderTarget(mk); R.clear(true, true, false); R.render(scene, cam); maskMode(scene, false);
  const a4 = target('q4', h4), a8 = target('q8', h8), a16 = target('q16', h16), d = P.down.uniforms;
  d.src.value = mk.texture; d.texel.value.set(1 / h2, 1 / h2); pass(P.down, a4, h4);
  d.src.value = a4.texture; d.texel.value.set(1 / h4, 1 / h4); pass(P.down, a8, h8);
  d.src.value = a8.texture; d.texel.value.set(1 / h8, 1 / h8); pass(P.down, a16, h16);
  const u = P.comp.uniforms; u.scn.value = sc.texture; u.q4.value = a4.texture; u.q8.value = a8.texture; u.t4.value.set(1 / h4, 1 / h4); u.t8.value.set(1 / h8, 1 / h8); u.q16.value = a16.texture; u.t16.value.set(1 / h16, 1 / h16); u.wgt.value.set(glow[0], glow[1], glow[2] ?? 0); u.onBody.value = GLOW.onBody;
  R.setRenderTarget(null); R.setViewport(0, 0, S, S); R.clear(true, false, false); pass(P.comp, null, S); return H - S;
}
export function bakeCanvas(scene, cam, S, glow) { const y = bakeFrame(scene, cam, S, glow), c = document.createElement('canvas'); c.width = c.height = S; c.getContext('2d').drawImage(R.domElement, 0, y, S, S, 0, 0, S, S); return c; }
// full-res mask (for measuring only): rgb = halo colour where a glow part is visible
export function maskCanvas(scene, cam, S) { renderer(); const t = target('maskFull', S, { depthBuffer: true, type: THREE.UnsignedByteType }); maskMode(scene, true); R.setRenderTarget(t); R.clear(true, true, false); R.render(scene, cam); maskMode(scene, false);
  const buf = new Uint8Array(S * S * 4); R.readRenderTargetPixels(t, 0, 0, S, S, buf); R.setRenderTarget(null); const c = document.createElement('canvas'); c.width = c.height = S; const x = c.getContext('2d'), id = x.createImageData(S, S);
  for (let y = 0; y < S; y++) id.data.set(buf.subarray((S - 1 - y) * S * 4, (S - y) * S * 4), y * S * 4); x.putImageData(id, 0, 0); return c; }

// ---------- cameras ----------
export function refCamera(o = {}) { const p = Object.assign({ fov: 24, tilt: 38, dist: 10.1, target: [0, 0.87, 0] }, o), t = p.tilt * Math.PI / 180, tgt = new THREE.Vector3(...p.target);
  const cam = new THREE.PerspectiveCamera(p.fov, 1, 0.1, 100); cam.position.copy(tgt).add(new THREE.Vector3(0, Math.sin(t), Math.cos(t)).multiplyScalar(p.dist)); cam.lookAt(tgt); cam.updateMatrixWorld(true); return cam; }
export function gameCamera(model, tier, size, pad = 1.2) {
  model.updateMatrixWorld(true); const cen = new THREE.Box3().setFromObject(model).getCenter(new THREE.Vector3());
  const K = tier === 'normal' ? 1.15 : 1.29, h = K * size * 1.3 * pad / 2, t = TILT_GAME * Math.PI / 180;
  const cam = new THREE.OrthographicCamera(-h, h, h, -h, 0.1, 100); cam.position.copy(cen).add(new THREE.Vector3(0, Math.sin(t), Math.cos(t)).multiplyScalar(30)); cam.lookAt(cen); cam.updateMatrixWorld(true); cam.userData.viewW = 2 * h; cam.userData.pad = pad; return cam; }
// model-space point -> 100-box units: origin = box centre, +x right, +y down; the sprite spans +-50*PAD
export function toBox(model, cam, p) { const q = V(p).applyMatrix4(model.matrixWorld).project(cam), pad = cam.userData.pad; return [+(q.x * 50 * pad).toFixed(2), +(-q.y * 50 * pad).toFixed(2)]; }
// projected box of all vertices (geometry only, no pixel read): [x0, y0, x1, y1] in 100-box units
export function boxOf(model, cam) { model.updateMatrixWorld(true); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; const v = new THREE.Vector3(), pad = cam.userData.pad;
  model.traverse(o => { if (!o.isMesh) return; const p = o.geometry.attributes.position; for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).project(cam); const x = v.x * 50 * pad, y = -v.y * 50 * pad; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } });
  return [x0, y0, x1, y1].map(q => +q.toFixed(2)); }

// ---------- previews: exactly as the game shows them (sprite drawn at css points on the board, dpr 3) ----------
const GRID = (x, w, h, cell, ox, oy) => { x.fillStyle = '#120a20'; x.fillRect(0, 0, w, h); x.strokeStyle = 'rgba(61,240,255,0.32)'; x.lineWidth = 0.5;
  for (let gx = ox % cell; gx <= w; gx += cell) { x.beginPath(); x.moveTo(gx, 0); x.lineTo(gx, h); x.stroke(); } for (let gy = oy % cell; gy <= h; gy += cell) { x.beginPath(); x.moveTo(0, gy); x.lineTo(w, gy); x.stroke(); } };
export function phonePreview(sprite, css, box = Math.round(css * 1.3), dpr = 3) { const c = document.createElement('canvas'); c.width = c.height = box * dpr; const x = c.getContext('2d'); x.scale(dpr, dpr); GRID(x, box, box, 70, box / 2 - 35, box / 2 - 35);
  x.imageSmoothingQuality = 'high'; x.drawImage(sprite, box / 2 - css / 2, box / 2 - css / 2, css, css); return c; }

// ---------- one model, one bake ----------
// v1.1: program white list; v1.3: by identity and before drawing. Every material must be one the kit made (mat.*), of an allowed type,
// without transmission; all models together may use at most MODEL_PROGRAMS programs (counted after the render that compiles them).
export const MODEL_PROGRAMS = 4; const SEEN_PROGRAMS = new Set(), KIT_TYPES = new Set(['MeshStandardMaterial', 'MeshBasicMaterial']);
function checkMats(root) { root.traverse(o => { if (!o.isMesh) return; for (const m of [].concat(o.material)) { const on = o.name || o.userData.part || 'a mesh';
  if (!KIT_MATS.has(m)) throw new Error(`bake: material not made by the kit (${m.type}${m.userData && m.userData.key ? ', copied key ' + m.userData.key : ''}) on ${on}`);
  if (!KIT_TYPES.has(m.type) || m.isMeshPhysicalMaterial || m.transmission > 0) throw new Error(`bake: material type ${m.type}${m.transmission > 0 ? ' with transmission' : ''} not allowed on ${on}`); } }); }
function checkPrograms(scene) { scene.traverse(o => { if (!o.isMesh) return; for (const m of [].concat(o.material)) { const pr = R.properties.get(m).currentProgram; if (pr) SEEN_PROGRAMS.add(pr.cacheKey); } });
  if (SEEN_PROGRAMS.size > MODEL_PROGRAMS) throw new Error(`bake: ${SEEN_PROGRAMS.size} model shader programs > ${MODEL_PROGRAMS} (white list)`); }
export function bake(model, o) { // o: {tier, size, fit, px, glow} -> { sprite, viewW, anchors (100-box units), box, scene, cam }
  renderer(); checkMats(model); checkGlowMats(model); model.scale.setScalar(o.fit ?? 1); const scene = sceneFor(model), cam = gameCamera(model, o.tier, o.size);
  const sprite = bakeCanvas(scene, cam, o.px, o.glow), anchors = {}; checkPrograms(scene); for (const [k, p] of Object.entries(model.userData.anchors || {})) anchors[k] = toBox(model, cam, p);
  return { sprite, viewW: cam.userData.viewW, anchors, box: boxOf(model, cam), scene, cam };
}
// n animation frames with ONE camera (frame 0's): build is a model or a function returning one; o as bake(). box.all = union of the frame boxes
// v1.4 final (review 3, issue 8): checks its arguments, refuses a model with no setFrame (n identical frames), and throws if any frame's box
// (all vertices incl. glow quads, 100-box units) leaves frame 0's view minus FRAME_MARGIN (room for the halo): the sprite would be cut.
export const EDGE_PX = 2; // v1.4 final: bakeFrames' pixel check (alpha 0 in the outer 2 px of every frame)
export const FRAME_MARGIN = 1.5; // box units of the 120-unit sprite (+-60)
// game repo (edit 3): bakeFramesIter is bakeFrames as a generator, one frame per next() (frame 0: bake(); frame k: setFrame(k) + one
// bakeCanvas), yielding { k, sprite, box }; the final next() returns what bakeFrames returns. The edge pixel check reads each frame right after
// its bake (before it is yielded; it used to run over all frames at the end): a sprite read back first in full (getImageData) instead of by its
// edges first can come back a few low-alpha bytes apart in Chrome, so this keeps bakeFrames' sprites and the yielded ones the same when read.
export function* bakeFramesIter(build, n, o) {
  if (!o || !o.tier || !o.size || !o.px) throw new Error('bakeFrames(build, n, o): o needs tier, size, px (as bake)'); if (!(n >= 1)) throw new Error('bakeFrames: n >= 1');
  const model = typeof build === 'function' ? build() : build, set = model.userData.setFrame; if (n > 1 && typeof set !== 'function') throw new Error('bakeFrames: model has no userData.setFrame (would bake ' + n + ' identical frames)'); if (set) set(0);
  const cut = [], edge = (c, k) => { const x = c.getContext('2d'), P = o.px, E = EDGE_PX; let a = 0;
    for (const [x0, y0, w, h] of [[0, 0, P, E], [0, P - E, P, E], [0, E, E, P - 2 * E], [P - E, E, E, P - 2 * E]]) { const d = x.getImageData(x0, y0, w, h).data; for (let i = 3; i < d.length; i += 4) if (d[i] > a) a = d[i]; }
    if (a) cut.push(k + ' (alpha ' + a + ')'); };
  const b0 = bake(model, o), sprites = [b0.sprite], boxes = [b0.box]; edge(b0.sprite, 0); yield { k: 0, sprite: b0.sprite, box: b0.box };
  for (let k = 1; k < n; k++) { set(k); sprites.push(bakeCanvas(b0.scene, b0.cam, o.px, o.glow)); boxes.push(boxOf(model, b0.cam)); edge(sprites[k], k); yield { k, sprite: sprites[k], box: boxes[k] }; }
  if (set) set(0); const all = [Math.min(...boxes.map(b => b[0])), Math.min(...boxes.map(b => b[1])), Math.max(...boxes.map(b => b[2])), Math.max(...boxes.map(b => b[3]))];
  const lim = 50 * (b0.cam.userData.pad || SPRITE.pad) - FRAME_MARGIN, out = boxes.map((b, k) => [k, b]).filter(([, b]) => b[0] < -lim || b[1] < -lim || b[2] > lim || b[3] > lim);
  if (out.length) throw new Error('bakeFrames: frame(s) ' + out.map(([k, b]) => k + ' ' + JSON.stringify(b)).join(', ') + ' leave the frame-0 view (+-' + lim + ' box units)');
  // v1.4 final (final review 12-11, issue 8): the glow reaches past the geometry box, so the baked pixels are checked too: in every frame the
  // outer EDGE_PX pixels of the sprite must be fully transparent (a glow cut by the sprite edge fails); measured per frame above (edge)
  if (cut.length) throw new Error('bakeFrames: frame(s) ' + cut.join(', ') + ' draw within ' + EDGE_PX + ' px of the sprite edge (glow cut off)');
  return { sprites, box: { all, frames: boxes, limit: lim }, cam: b0.cam, scene: b0.scene, anchors: b0.anchors, viewW: b0.viewW, model }; }
export function bakeFrames(build, n, o) { const it = bakeFramesIter(build, n, o); let r = it.next(); while (!r.done) r = it.next(); return r.value; }
// reference-angle shot (perspective, black background), 2x supersampled
export function refShot(model, size = 1024, camOpt = {}) { checkMats(model); model.scale.setScalar(1); const scene = sceneFor(model), cam = refCamera(camOpt), S = size * 2, y = bakeFrame(scene, cam, S);
  const h = document.createElement('canvas'); h.width = h.height = S; h.getContext('2d').drawImage(R.domElement, 0, y, S, S, 0, 0, S, S);
  const c = document.createElement('canvas'); c.width = c.height = size; const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, size, size); x.imageSmoothingQuality = 'high'; x.drawImage(h, 0, 0, size, size); return { canvas: c, scene, cam }; }
// warm whole-task time (render + GPU glow + copy into a 2D canvas, GPU finished): median / p90 / max of n
export function bakeMs(model, o, n = 21) { checkMats(model); model.scale.setScalar(o.fit ?? 1); const scene = sceneFor(model), cam = gameCamera(model, o.tier, o.size), t = [];
  const sink = document.createElement('canvas'); sink.width = sink.height = o.px; const sx = sink.getContext('2d', RB);
  for (let i = 0; i <= n; i++) { const t0 = performance.now(), y = bakeFrame(scene, cam, o.px, o.glow); sx.drawImage(R.domElement, 0, y, o.px, o.px, 0, 0, o.px, o.px); sx.getImageData(0, 0, 1, 1); if (i) t.push(performance.now() - t0); }
  t.sort((a, b) => a - b); return { median: +t[n >> 1].toFixed(2), p90: +t[Math.floor(n * 0.9)].toFixed(2), max: +t[n - 1].toFixed(2) }; }
// shader programs: model materials vs the 2 fixed post-process programs
export function programs() { const all = R.info.programs, P = post(), pp = [P.down, P.comp].map(m => R.properties.get(m).currentProgram).filter(Boolean), pst = all.filter(p => pp.includes(p)); return { total: all.length, post: pst.length, model: all.length - pst.length, list: all.map(p => (pp.includes(p) ? 'post' : 'model') + ':' + p.cacheKey.length) }; }
