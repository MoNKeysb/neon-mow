// Model lab checker (model-lab.html; docs/design/3d/gpt-modeling/). Pure ES module with no imports: the caller hands in THREE, the
// frozen kit and style-ext (the page passes its own instances; tests/render3d/model-lab.test.js passes Node instances), so the same
// rules run in the browser and in Node. Nothing here draws: the browser part (bake, pixels, timing) is in model-lab.js and comes
// back here only as numbers (pixelStats / judgePixels / judgeTiming).
// Result rows: { key, ok: true | false | null (info only), v (measured), lim (rule), hans, hant, en } - en is what the player pastes back to GPT.

export const RULES = {
  contract: 1,
  // triangles (GRADES v2 table in style-ext.js for enemies; base / cell / prop: model lab rules, docs/design/3d/gpt-modeling/brief-for-gpt.md)
  tris: { normal: 4000, elite: 6000, boss: 12000, base: 4000, cell: 300, prop: 3000 },
  frames: [1, 8], loopS: 2.4, seamPt: 0.5, jumpK: 1.5, movePt: 3, // GRADES.frames.movePt; seam / jump: lab rule from framesb (frame 8 = frame 0)
  bakeMs: 8, sceneryMs: 12, framesMs: 30, boardMs: 30, // sceneryMs: a base / prop is baked once per fight, not per enemy spawn: 1.5 x the enemy limit
  timeRefK: 1.25,                         // LIMITS.bakeMs / GRADES.frames.sumMs; a slow device: limits x (queen here x 1.25 / 8)
  edgePx: 2, frameMargin: 1.5,                                      // kit EDGE_PX / FRAME_MARGIN
  base: { sprite: 100, pxPer: 2, width: [2.0, 2.6], height: [1.1, 1.7], depth: 2.8 }, // A1 mock: 2.44 x 1.48; sprite like D:\glory\tmp\scene3d\mock.js bakeBase
  cell: { top: 0.012, half: 0.45, minY: -0.6, plinthPt: 12, topP50: 160 }, // topP50: inner half of a cell top, median luminance (ice v3: 143)       // top plane h = 0; gap >= 0.05 a side; the board's front face <= 12 logical px (canvas.js BOARD_CAM.plinth)
  prop: { half: 1.0, height: 2.5, minY: -0.05, ptPerUnit: 66 },
  board: { tilt: 54, dist: 24, nearCell: 72, cols: 5, rows: 7 },    // canvas.js BOARD_CAM on the main phone: near cell 72 pt, far / near 0.842
  bodyP50: [55, 120], bodySat: [0.10, 0.40], cellSat: 0.55, bodyFarPt: 4, fallback: { share: 0.10, pt: 2 }, // GRADES common + bodySatFallback
  glow: { normal: [0.15, 0.30], normalCrystal: [0.30, 0.50], big: [0.30, 0.45], bigCrystal: [0.35, 0.60], base: [0.15, 0.45] }, // GRADES glow (lab measure: visible glow parts / opaque);
  // base / prop (several light colours, any hue counts): the approved A1 mock layout measures 0.18 at its 100 pt sprite
};
// approved models (docs/design/3d-models/FINAL.md) whose numbers on the lab's own measure sit outside the plain rule: the exception the
// lab grants them, with the reason. A new model (any other id) gets the plain rule. Filled from the calibration run (tests/e2e/model-lab.e2e.js).
// approved exceptions (docs/design/3d-models/FINAL.md 「用到的例外」), as ranges this lab judges with; nothing else is exempt
export const APPROVED = {
  neon_eye: { bodySat: [0.07, 0.40] },   // FINAL: bodySat 0.071 (lab 0.079)
  carapace: { bodySat: [0.09, 0.40] },   // FINAL: bodySat 0.093 (lab 0.093)
  grunt: { glow: [0.30, 0.70] },         // FINAL: glowShare 0.689 (lab 0.673)
  prism_mage: { glow: [0.35, 0.60] },    // FINAL: glowShare 0.382 (elite stone range 0.30-0.45 also holds it; kept for the record)
};
// measuring tolerance: the review grader read the sprite resized to its preview size, this lab reads the baked sprite; the two differ
// by up to ~0.01 on the shares (bulwark 0.149, splitter 0.147 / sat 0.091, mender 0.309 here; all within range in the review)
export const TOL = { share: 0.01, sat: 0.01, lum: 1 };

const DEG = Math.PI / 180, TILT = 54 * DEG;
const r2 = (x) => Math.round(x * 100) / 100;
const row = (key, ok, v, lim, hans, hant, en) => ({ key, ok, v, lim, hans, hant, en });

// ---------------------------------------------------------------- source rules (text only, before anything runs)
const FORBID = [
  [/Math\s*\.\s*random/, 'Math.random', '用了 Math.random（要用 rng(种子)）', '用了 Math.random（要用 rng(種子)）'],
  [/\bDate\b|\bperformance\b/, 'Date / performance (time)', '用了时间（Date / performance）', '用了時間（Date / performance）'],
  [/\b(document|window|globalThis|localStorage|sessionStorage|indexedDB|navigator)\b/, 'page / browser objects', '碰了网页或浏览器（document、window、localStorage…）', '碰了網頁或瀏覽器（document、window、localStorage…）'],
  [/\b(fetch|XMLHttpRequest|WebSocket|EventSource|importScripts|Worker)\b|\bimport\s*\(/, 'network / dynamic import', '用了网路或动态载入', '用了網路或動態載入'],
  [/\beval\s*\(|\bFunction\s*\(|\bnew\s+Function\b/, 'eval / Function', '用了 eval / Function', '用了 eval / Function'],
  [/\b(setTimeout|setInterval|requestAnimationFrame|queueMicrotask)\b|\basync\b|\bawait\b/, 'timers / async', '用了计时器或 async', '用了計時器或 async'],
  [/new\s+THREE\s*\.\s*\w*Material\b|\b(ShaderMaterial|RawShaderMaterial|ShaderChunk|ShaderLib|onBeforeCompile)\b/, 'own material / shader', '自己做材质或着色器（只能用 mat.*）', '自己做材質或著色器（只能用 mat.*）'],
  [/\b(Texture|CanvasTexture|DataTexture|TextureLoader|CubeTexture|VideoTexture)\b/, 'texture', '用了贴图', '用了貼圖'],
  [/new\s+THREE\s*\.\s*\w*(Light|Camera|Scene|Fog|Renderer|RenderTarget)\b|\bWebGL/, 'light / camera / scene / renderer', '自己做灯光、相机、场景或渲染器', '自己做燈光、相機、場景或渲染器'],
  [/\b(renderer|bakeFrame|bakeCanvas|bakeFrames|bakeFramesIter|refShot|bakeMs|maskCanvas|initRenderer|uploadEnv|compileProgram)\s*\(/, 'calls a kit render function', '呼叫了工具包的烤图或渲染函式', '呼叫了工具包的烤圖或渲染函式'],
];
const KIT_SPEC = ['../style-frozen.js', '../style-ext.js'];
// imports of a model file: [{ what, spec }] (named imports only); throws nothing
export function importsOf(code) {
  const out = [], re = /^[ \t]*import\s+([\s\S]*?)\s+from\s+(['"])([^'"]+)\2\s*;?/gm; let m;
  while ((m = re.exec(code))) out.push({ what: m[1].trim(), spec: m[3] });
  return out;
}
const stripComments = (code) => code.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/(^|[^:'"\\])\/\/[^\n]*/g, '$1').replace(/(['"`])(?:\\.|(?!\1)[^\\\n])*\1/g, (s) => s[0] + s[0]);
// builtin: one of our approved model files (sibling imports like './_b4.js' allowed, rules of section 5 not applied: they passed review)
export function sourceCheck(code, opt = {}) {
  const res = [];
  if (typeof code !== 'string' || !code.trim()) return [row('source', false, 'empty', '', '没有程式', '沒有程式', 'No code.')];
  const imps = importsOf(code), bad = imps.filter((i) => !KIT_SPEC.includes(i.spec) && !(opt.builtin && /^\.\/[\w-]+\.js$/.test(i.spec)));
  const forms = imps.filter((i) => !/^\{[\s\S]*\}$/.test(i.what) && !/^\*\s+as\s+\w+$/.test(i.what));
  res.push(row('imports', !bad.length && !forms.length, imps.map((i) => i.spec).join(', ') || 'none', KIT_SPEC.join(' / '),
    bad.length ? '只能 import 工具包两个档，多了：' + bad.map((i) => i.spec).join('、') : forms.length ? 'import 写法要用 { 名称 }' : 'import 只用了工具包',
    bad.length ? '只能 import 工具包兩個檔，多了：' + bad.map((i) => i.spec).join('、') : forms.length ? 'import 寫法要用 { 名稱 }' : 'import 只用了工具包',
    bad.length ? 'Imports other than the two kit files: ' + bad.map((i) => i.spec).join(', ') + ". Only '../style-frozen.js' and '../style-ext.js'." : forms.length ? 'Use named imports only: import { a, b } from ...' : 'imports: kit only'));
  const exp = { meta: /\bexport\s+const\s+meta\b/.test(code), build: /\bexport\s+(function\s+build\b|const\s+build\b)/.test(code) };
  res.push(row('exports', exp.meta && exp.build, Object.keys(exp).filter((k) => exp[k]).join(', ') || 'none', 'meta, build',
    exp.meta && exp.build ? '有 meta 和 build' : '缺少 export ' + Object.keys(exp).filter((k) => !exp[k]).join('、'),
    exp.meta && exp.build ? '有 meta 和 build' : '缺少 export ' + Object.keys(exp).filter((k) => !exp[k]).join('、'),
    exp.meta && exp.build ? 'exports meta + build' : 'Missing export: ' + Object.keys(exp).filter((k) => !exp[k]).join(', ')));
  if (!opt.builtin) {
    const body = stripComments(code.replace(/^[ \t]*import\s+[\s\S]*?\s+from\s+(['"])[^'"]+\1\s*;?/gm, ''));
    const hits = FORBID.filter(([re]) => re.test(body));
    res.push(row('forbidden', !hits.length, hits.map((h) => h[1]).join(', ') || 'none', 'brief section 5',
      hits.length ? '禁用项：' + hits.map((h) => h[2]).join('；') : '没有禁用项', hits.length ? '禁用項：' + hits.map((h) => h[3]).join('；') : '沒有禁用項',
      hits.length ? 'Forbidden (brief section 5): ' + hits.map((h) => h[1]).join('; ') : 'no forbidden API'));
  }
  return res;
}
// rewrite the two kit specifiers to absolute URLs (the page: its own module URLs, so the pasted model shares the kit instance)
export function rewriteImports(code, map) {
  return code.replace(/(\bfrom\s+)(['"])([^'"]+)\2/g, (m, f, q, spec) => (map[spec] ? f + JSON.stringify(map[spec]) : m));
}

// ---------------------------------------------------------------- the kit's material white list, recorded (mat.* wrapped once per kit)
const REC = new WeakMap();
export function recordMaterials(kit) {
  if (REC.has(kit.mat)) return REC.get(kit.mat);
  const made = new WeakSet();
  for (const k of Object.keys(kit.mat)) { const f = kit.mat[k]; if (typeof f !== 'function') continue; kit.mat[k] = function (...a) { const m = f.apply(this, a); made.add(m); return m; }; }
  REC.set(kit.mat, made); return made;
}

// ---------------------------------------------------------------- geometry helpers
function meshes(root, opt = {}) { const out = []; root.updateMatrixWorld(true); root.traverse((o) => { if (o.isMesh && !(opt.solid && isCore(o))) out.push(o); }); return out; }
const isCore = (o) => [].concat(o.material).some((m) => m && m.isMeshBasicMaterial); // glowCore quads turn to the camera at render time
function worldPos(root, opt) { // per mesh: Float64Array of world xyz
  const v = { x: 0, y: 0, z: 0 }; return meshes(root, opt).map((o) => { const p = o.geometry.attributes.position, e = o.matrixWorld.elements, a = new Float64Array(p.count * 3);
    for (let i = 0; i < p.count; i++) { v.x = p.getX(i); v.y = p.getY(i); v.z = p.getZ(i); a[3 * i] = e[0] * v.x + e[4] * v.y + e[8] * v.z + e[12]; a[3 * i + 1] = e[1] * v.x + e[5] * v.y + e[9] * v.z + e[13]; a[3 * i + 2] = e[2] * v.x + e[6] * v.y + e[10] * v.z + e[14]; } return a; }); }
function boxOfPos(list) { const b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; for (const a of list) for (let i = 0; i < a.length; i += 3) for (let k = 0; k < 3; k++) { if (a[i + k] < b[k]) b[k] = a[i + k]; if (a[i + k] > b[k + 3]) b[k + 3] = a[i + k]; } return b; }
// on-screen shift (game camera, 54 deg) between two poses, in model units
const scr = (dx, dy, dz) => Math.hypot(dx, dy * Math.cos(TILT) - dz * Math.sin(TILT));
function maxShift(A, B) { let m = 0; for (let j = 0; j < A.length; j++) { const a = A[j], b = B[j]; if (!b || a.length !== b.length) return Infinity; for (let i = 0; i < a.length; i += 3) { const d = scr(a[i] - b[i], a[i + 1] - b[i + 1], a[i + 2] - b[i + 2]); if (d > m) m = d; } } return m; }
// symmetric Hausdorff distance of the vertex clouds (a ring turned by its period lands on itself with other vertex ids), grid-hashed
function hausdorff(A, B) {
  let m = 0;
  const one = (a, b) => { const cell = 0.05, R = 6, grid = new Map(), key = (x, y, z) => x + ',' + y + ',' + z;
    for (let i = 0; i < b.length; i += 3) { const k = key(Math.floor(b[i] / cell), Math.floor(b[i + 1] / cell), Math.floor(b[i + 2] / cell)); if (!grid.has(k)) grid.set(k, []); grid.get(k).push(i); }
    let worst = 0;
    for (let i = 0; i < a.length; i += 3) { let best = Infinity; const cx = Math.floor(a[i] / cell), cy = Math.floor(a[i + 1] / cell), cz = Math.floor(a[i + 2] / cell);
      // rings of cells outward; stop once the ring is farther than the best hit
      for (let r = 0; r <= R && best > (r - 1) * cell; r++) for (let x = cx - r; x <= cx + r; x++) for (let y = cy - r; y <= cy + r; y++) for (let z = cz - r; z <= cz + r; z++) {
        if (Math.max(Math.abs(x - cx), Math.abs(y - cy), Math.abs(z - cz)) !== r) continue; const l = grid.get(key(x, y, z)); if (!l) continue;
        for (const j of l) { const d = Math.hypot(a[i] - b[j], a[i + 1] - b[j + 1], a[i + 2] - b[j + 2]); if (d < best) best = d; } }
      if (best === Infinity) for (let j = 0; j < b.length; j += 3) { const d = Math.hypot(a[i] - b[j], a[i + 1] - b[j + 1], a[i + 2] - b[j + 2]); if (d < best) best = d; } // far: brute force
      if (best > worst) worst = best; }
    return worst; };
  // pooled over the whole model: a bead that moves to the next bead's place is the same picture
  const pool = (L) => { let n = 0; for (const a of L) n += a.length; const out = new Float64Array(n); let o = 0; for (const a of L) { out.set(a, o); o += a.length; } return out; };
  const a = pool(A), b = pool(B); m = Math.max(one(a, b), one(b, a));
  return m;
}
function sameSig(A, B) { if (A.length !== B.length) return false; for (let j = 0; j < A.length; j++) { if (A[j].length !== B[j].length) return false; for (let i = 0; i < A[j].length; i++) if (Math.abs(A[j][i] - B[j][i]) > 1e-6) return false; } return true; }

// kind and the numbers the rules need
export function kindOf(meta) { return meta && ['enemy', 'base', 'cell', 'prop'].includes(meta.kind) ? meta.kind : (meta && meta.tier ? 'enemy' : null); }
export function budgetOf(meta) { const k = kindOf(meta); return k === 'enemy' ? RULES.tris[meta.tier] : RULES.tris[k]; }
// screen points per model unit at the size the player sees first (enemy: far row; base: the 100 pt sprite; prop: a mid-row cell)
export function ptPerUnit(meta, THREE, kit, model) {
  const k = kindOf(meta);
  if (k === 'enemy') { const K = meta.tier === 'normal' ? 1.15 : 1.29, viewW = K * meta.size * 1.3 * kit.SPRITE.pad; return (meta.fit ?? 1) * (meta.preview ? meta.preview[0] : 110) / viewW; }
  if (k === 'base') return RULES.base.sprite / (2 * baseHalf(THREE, model));
  return RULES.prop.ptPerUnit;
}
// D:\glory\tmp\scene3d\mock.js bakeBase: square ortho view fitted at frame 0 (half width in model units)
export function baseHalf(THREE, model) { model.updateMatrixWorld(true); const s = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3()); return Math.max(s.x, s.y * 0.85 + s.z * 0.55) * 0.5 * 1.18; }
export function baseCamera(THREE, model) {
  model.updateMatrixWorld(true); const box = new THREE.Box3().setFromObject(model), cen = box.getCenter(new THREE.Vector3()), half = baseHalf(THREE, model);
  const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.1, 100); cam.position.copy(cen).add(new THREE.Vector3(0, Math.sin(TILT), Math.cos(TILT)).multiplyScalar(30)); cam.lookAt(cen); cam.updateMatrixWorld(true); cam.userData.pad = 1; cam.userData.viewW = 2 * half; return cam;
}
// the board's perspective (canvas.js Layout.pt with BOARD_CAM on the main phone): board point (u, v, h) -> logical px, origin = board centre
export function boardPt(u, v, h) {
  const B = RULES.board, c = Math.cos(B.tilt * DEG), s = Math.sin(B.tilt * DEG), hc = B.rows / 2, hu = B.cols / 2, F = B.nearCell * (B.dist - hc * c);
  const X = u - hu, Z = v - hc, w = B.dist - h * s - Z * c; return { x: F * X / w, y: F * (Z * s - h * c) / w, s: B.dist / w };
}

// ---------------------------------------------------------------- the static check: build, determinism, materials, triangles, size, frames
// env: { THREE, kit, ext }. Returns { rows, info, model } (model = the frame-0 build, for the bake).
export function staticCheck(mod, env) {
  const { THREE, kit } = env, rows = [], info = {};
  const fail = (key, hans, hant, en, v = '', lim = '') => rows.push(row(key, false, v, lim, hans, hant, en));
  const meta = mod && mod.meta;
  if (!meta || typeof meta !== 'object') { fail('meta', '没有 meta', '沒有 meta', 'export const meta = {...} is missing.'); return { rows, info }; }
  if (typeof mod.build !== 'function') { fail('build', '没有 build 函式', '沒有 build 函式', 'export function build(o) is missing.'); return { rows, info }; }
  const kind = kindOf(meta); info.kind = kind; info.id = meta.id;
  const metaErr = [];
  if (!kind) metaErr.push("meta.kind must be 'enemy' | 'base' | 'cell' | 'prop'");
  if (typeof meta.id !== 'string' || !/^[a-z0-9_]+$/.test(meta.id)) metaErr.push('meta.id must be snake_case');
  if (kind === 'enemy') { if (!['normal', 'elite', 'boss'].includes(meta.tier)) metaErr.push("meta.tier must be 'normal' | 'elite' | 'boss'"); if (!(meta.size > 0)) metaErr.push('meta.size > 0'); if (!(meta.px > 0)) metaErr.push('meta.px (use pxOf(meta))'); }
  const n = meta.frames ? meta.frames.n : 1; info.frames = n;
  if (!RULES.frames.includes(n)) metaErr.push('meta.frames.n must be 8 (or no frames)');
  if (kind === 'cell' && n !== 1) metaErr.push('a cell has no animation (no meta.frames)');
  if (kind === 'base' && n !== 8) metaErr.push('the base has 8 frames (meta.frames = { n: 8, what })');
  rows.push(row('meta', !metaErr.length, kind || '?', 'brief section 3', metaErr.length ? 'meta 有问题：' + metaErr.join('；') : 'meta 正确（' + kind + '）', metaErr.length ? 'meta 有問題：' + metaErr.join('；') : 'meta 正確（' + kind + '）', metaErr.length ? 'meta: ' + metaErr.join('; ') : 'meta ok (' + kind + ')'));
  if (!kind) return { rows, info };
  // build twice (determinism) - errors from the model come back as a failed row, never thrown
  const made = recordMaterials(kit);
  let g, g2;
  try { g = mod.build({}); } catch (e) { fail('build', 'build() 出错：' + e.message, 'build() 出錯：' + e.message, 'build() threw: ' + e.message); return { rows, info }; }
  if (!g || !g.isObject3D) { fail('build', 'build() 没有回传 THREE.Group', 'build() 沒有回傳 THREE.Group', 'build() must return a THREE.Group'); return { rows, info }; }
  const set = g.userData && g.userData.setFrame;
  if (n > 1 && typeof set !== 'function') { fail('frames', '有 8 帧但没有 userData.setFrame', '有 8 幀但沒有 userData.setFrame', 'meta.frames.n = 8 but g.userData.setFrame is missing'); return { rows, info, model: g }; }
  const P0 = worldPos(g);
  try { g2 = mod.build({}); } catch (e) { fail('determinism', '第二次 build() 出错：' + e.message, '第二次 build() 出錯：' + e.message, 'second build() threw: ' + e.message); return { rows, info, model: g }; }
  let same = sameSig(P0, worldPos(g2));
  if (same && n > 1) { try { g.userData.setFrame(3); g2.userData.setFrame(3); same = sameSig(worldPos(g), worldPos(g2)); g.userData.setFrame(0); } catch (e) { same = false; } }
  rows.push(row('determinism', same, same ? 'same' : 'different', 'identical', same ? '建两次结果一样' : '建两次结果不一样（有没种子的乱数，或依赖外部状态）', same ? '建兩次結果一樣' : '建兩次結果不一樣（有沒種子的亂數，或依賴外部狀態）', same ? 'two builds identical' : 'Two build() calls differ: use rng(seed) only, no outside state.'));
  // materials: only the kit's (recorded), allowed types, glow / non-glow never shared (kit.checkGlowMats)
  const badM = []; let glowMeshes = 0;
  g.traverse((o) => { if (!o.isMesh) return; if (o.userData.glow) glowMeshes++; for (const m of [].concat(o.material)) { if (!m || !(made.has(m) || (m.userData && m.userData.key && env.builtin)) || !['MeshStandardMaterial', 'MeshBasicMaterial'].includes(m.type)) badM.push((o.userData.part || o.name || 'mesh') + ':' + (m ? m.type : 'none')); } });
  let shared = null; try { kit.checkGlowMats(g); } catch (e) { shared = e.message; }
  const okM = !badM.length && !shared;
  rows.push(row('materials', okM, badM.length ? badM.slice(0, 4).join(', ') : shared ? 'shared' : 'kit only', 'mat.* only',
    okM ? '只用工具包材质' : badM.length ? '有不是工具包做的材质：' + badM.slice(0, 4).join('、') : '同一个材质同时用在发光和不发光的部件上', okM ? '只用工具包材質' : badM.length ? '有不是工具包做的材質：' + badM.slice(0, 4).join('、') : '同一個材質同時用在發光和不發光的部件上',
    okM ? 'materials: kit only' : badM.length ? 'Materials not made by mat.*: ' + badM.slice(0, 4).join(', ') : 'A material is used by glow and non-glow meshes (' + shared + ')'));
  rows.push(row('glowParts', glowMeshes > 0, glowMeshes, '>= 1', glowMeshes ? '有发光部件' : '没有任何发光部件（userData.glow）', glowMeshes ? '有發光部件' : '沒有任何發光部件（userData.glow）', glowMeshes ? 'glow parts present' : 'No mesh has userData.glow = true (no lines / cores / crystals?)'));
  // triangles
  const tris = kit.countTris(g), lim = budgetOf(meta); info.tris = tris;
  rows.push(row('tris', tris <= lim, tris, '<= ' + lim, '三角面 ' + tris + (tris <= lim ? '，没超过 ' : '，超过预算 ') + lim, '三角面 ' + tris + (tris <= lim ? '，沒超過 ' : '，超過預算 ') + lim, 'triangles ' + tris + (tris <= lim ? ' <= ' : ' > budget ') + lim));
  // size
  sizeRows(meta, kind, g, mod, env, rows, info);
  // frames: seam (frame 8 = frame 0), no jump at the seam, enough movement
  if (n > 1) frameRows(meta, kind, g, env, rows, info);
  else info.ptPerUnit = kind === 'cell' ? null : ptPerUnit(meta, THREE, kit, g);
  return { rows, info, model: g };
}

function sizeRows(meta, kind, g, mod, env, rows, info) {
  const { THREE, kit } = env, S = worldPos(g, { solid: true }), b = boxOfPos(S), w = b[3] - b[0], h = b[4] - b[1], d = b[5] - b[2];
  info.box = b.map(r2);
  const add = (ok, v, lim, hans, hant, en) => rows.push(row('size', ok, v, lim, hans, hant, en));
  if (kind === 'enemy') {
    const sc = g.scale.x; g.scale.setScalar(meta.fit ?? 1); const cam = kit.gameCamera(g, meta.tier, meta.size), bx = kit.boxOf(g, cam); g.scale.setScalar(sc); g.updateMatrixWorld(true);
    const L = 50 * kit.SPRITE.pad - RULES.frameMargin, inside = bx[0] >= -L && bx[1] >= -L && bx[2] <= L && bx[3] <= L, hgt = r2(bx[3] - bx[1]);
    info.box2d = bx; info.boxH = hgt;
    add(inside && hgt >= 50, 'box ' + bx.join(' ') + ', h ' + hgt, '|x|,|y| <= ' + L + ', h >= 50', inside ? (hgt >= 50 ? '大小合适，在图框里' : '太小（高度 ' + hgt + ' < 50，调大 fit）') : '超出图框（调小 fit）', inside ? (hgt >= 50 ? '大小合適，在圖框裡' : '太小（高度 ' + hgt + ' < 50，調大 fit）') : '超出圖框（調小 fit）',
      inside ? (hgt >= 50 ? 'size ok: box ' + bx.join(' ') : 'Too small: box height ' + hgt + ' < 50 of 100; raise meta.fit') : 'Leaves the sprite: box ' + bx.join(' ') + ' (limit +-' + L + '); lower meta.fit');
  } else if (kind === 'base') {
    const B = RULES.base, ok = w >= B.width[0] && w <= B.width[1] && h >= B.height[0] && h <= B.height[1] && d <= B.depth && b[1] >= -0.01;
    add(ok, 'w ' + r2(w) + ' h ' + r2(h) + ' d ' + r2(d) + ' minY ' + r2(b[1]), 'w ' + B.width.join('-') + ', h ' + B.height.join('-') + ', d <= ' + B.depth + ', y >= 0',
      ok ? '大小合适（宽 ' + r2(w) + '、高 ' + r2(h) + '）' : '大小不对：宽 ' + r2(w) + '（要 ' + B.width.join('–') + '）、高 ' + r2(h) + '（要 ' + B.height.join('–') + '）、最低 ' + r2(b[1]),
      ok ? '大小合適（寬 ' + r2(w) + '、高 ' + r2(h) + '）' : '大小不對：寬 ' + r2(w) + '（要 ' + B.width.join('–') + '）、高 ' + r2(h) + '（要 ' + B.height.join('–') + '）、最低 ' + r2(b[1]),
      ok ? 'size ok: width ' + r2(w) + ', height ' + r2(h) : 'Size: width ' + r2(w) + ' (want ' + B.width.join('-') + '), height ' + r2(h) + ' (want ' + B.height.join('-') + '), depth ' + r2(d) + ' (<= ' + B.depth + '), lowest y ' + r2(b[1]) + ' (>= 0), solid parts only');
  } else if (kind === 'cell') {
    const C = RULES.cell, top = b[4], half = Math.max(-b[0], b[3], -b[2], b[5]);
    // near-row front face on screen: the lowest / most forward vertex of a cell standing in row 7, below the near edge
    let face = 0; const edge = boardPt(2.5, 7, 0).y; for (const a of S) for (let i = 0; i < a.length; i += 3) { const p = boardPt(2.5 + a[i], 6.5 + a[i + 2], a[i + 1]); face = Math.max(face, p.y - edge); }
    face = r2(face); info.plinthPt = face;
    const okTop = top <= C.top, okHalf = half <= C.half + 1e-4, okFace = face <= C.plinthPt && b[1] >= C.minY;
    add(okTop, 'top ' + r2(top), '<= ' + C.top, okTop ? '顶面在 0（最高 ' + r2(top) + '）' : '有东西高出顶面 0（最高 ' + r2(top) + '，最多 ' + C.top + '）', okTop ? '頂面在 0（最高 ' + r2(top) + '）' : '有東西高出頂面 0（最高 ' + r2(top) + '，最多 ' + C.top + '）',
      okTop ? 'top plane ok (max y ' + r2(top) + ')' : 'Something sticks up above the cell top: max y ' + r2(top) + ' > ' + C.top + ' (top plane must be y = 0; lines may lie up to ' + C.top + ')');
    rows.push(row('footprint', okHalf, 'half ' + r2(half), '<= ' + C.half, okHalf ? '在格子范围内，留了缝' : '超出格子范围（半宽 ' + r2(half) + '，最多 ' + C.half + '，每边要留 0.05 缝）', okHalf ? '在格子範圍內，留了縫' : '超出格子範圍（半寬 ' + r2(half) + '，最多 ' + C.half + '，每邊要留 0.05 縫）',
      okHalf ? 'footprint ok' : 'Footprint too big: |x| or |z| reaches ' + r2(half) + ' > ' + C.half + ' (keep a 0.05 gap each side)'));
    rows.push(row('plinth', okFace, face + ' pt', '<= ' + C.plinthPt + ' pt', okFace ? '近排前侧面 ' + face + ' 点（≤ 12）' : '近排前侧面太高：' + face + ' 点（最多 12，调浅深度）', okFace ? '近排前側面 ' + face + ' 點（≤ 12）' : '近排前側面太高：' + face + ' 點（最多 12，調淺深度）',
      okFace ? 'near-row front face ' + face + ' pt <= 12' : 'Near-row front face shows ' + face + ' pt below the near edge (max 12 pt): make the cell shallower (lowest y now ' + r2(b[1]) + ')'));
    // the danger (contact row) version: same size
    let gd = null; try { gd = mod.build({ danger: true }); } catch (e) { gd = e; }
    if (gd instanceof Error || !gd || !gd.isObject3D) rows.push(row('danger', false, 'error', 'build({ danger: true })', 'build({ danger: true }) 出错', 'build({ danger: true }) 出錯', 'build({ danger: true }) failed' + (gd instanceof Error ? ': ' + gd.message : '')));
    else { const bd = boxOfPos(worldPos(gd, { solid: true })), dd = Math.max(...bd.map((x, i) => Math.abs(x - b[i]))), tri = kit.countTris(gd), ok = dd <= 0.02 && tri <= RULES.tris.cell; info.dangerTris = tri;
      rows.push(row('danger', ok, 'box diff ' + r2(dd) + ', tris ' + tri, 'same size, <= ' + RULES.tris.cell, ok ? '贴脸行版本大小一样' : '贴脸行版本大小不同或面数超标', ok ? '貼臉行版本大小一樣' : '貼臉行版本大小不同或面數超標', ok ? 'danger version ok' : 'build({ danger: true }) must have the same shape and size (box differs by ' + r2(dd) + ', tris ' + tri + ')')); }
  } else if (kind === 'prop') {
    const P = RULES.prop, half = Math.max(-b[0], b[3], -b[2], b[5]), ok = half <= P.half && h <= P.height && b[1] >= P.minY;
    add(ok, 'half ' + r2(half) + ' h ' + r2(h), 'half <= ' + P.half + ', h <= ' + P.height, ok ? '大小合适' : '太大：半宽 ' + r2(half) + '（最多 1）、高 ' + r2(h) + '（最多 2.5）', ok ? '大小合適' : '太大：半寬 ' + r2(half) + '（最多 1）、高 ' + r2(h) + '（最多 2.5）',
      ok ? 'size ok' : 'Too big: footprint half ' + r2(half) + ' (max ' + P.half + ' = 2 x 2 cells), height ' + r2(h) + ' (max ' + P.height + '), lowest y ' + r2(b[1]));
  }
}

function frameRows(meta, kind, g, env, rows, info) {
  const { THREE, kit } = env, set = g.userData.setFrame, F = [];
  const ppu = ptPerUnit(meta, THREE, kit, g); info.ptPerUnit = ppu;
  try { for (let k = 0; k <= 8; k++) { set(k, true); F.push(worldPos(g, { solid: true })); } set(0); } catch (e) { rows.push(row('frames', false, 'error', '', 'setFrame 出错：' + e.message, 'setFrame 出錯：' + e.message, 'setFrame threw: ' + e.message)); return; }
  // steps as vertex-cloud distances too: a model that wraps (setFrame(8) = setFrame(0)) with a symmetric mover is a smooth loop even
  // though each vertex jumps back by the period; a loop with the wrong period shows up as a last step much longer or shorter
  const seam = r2(hausdorff(F[8], F[0]) * ppu), steps = []; for (let k = 0; k < 8; k++) steps.push(hausdorff(F[k + 1], F[k]) * ppu);
  let move = 0; for (let k = 1; k < 8; k++) move = Math.max(move, maxShift(F[k], F[0]) * ppu); move = r2(move);
  const inner = Math.max(...steps.slice(0, 7)), nz = steps.slice(0, 7).filter((x) => x > 0.05), low = nz.length ? Math.min(...nz) : 0, last = steps[7];
  const jumpOk = last <= RULES.jumpK * inner + 0.05 && (low === 0 || last >= low / RULES.jumpK - 0.05);
  info.seamPt = seam; info.steps = steps.map(r2); info.movePt = move;
  const okS = seam <= RULES.seamPt && jumpOk;
  rows.push(row('loop', okS, 'seam ' + seam + ' pt, step 8 ' + r2(last) + ' / max ' + r2(inner), 'seam <= ' + RULES.seamPt + ', step 8 <= ' + RULES.jumpK + ' x max',
    okS ? '动画接缝通过（第 8 帧 = 第 1 帧）' : seam > RULES.seamPt ? '接缝不对：第 8 帧和第 1 帧差 ' + seam + ' 点' : '最后一步和其他步不一样（' + r2(last) + ' 点，其他 ' + r2(low) + '–' + r2(inner) + ' 点）',
    okS ? '動畫接縫通過（第 8 幀 = 第 1 幀）' : seam > RULES.seamPt ? '接縫不對：第 8 幀和第 1 幀差 ' + seam + ' 點' : '最後一步和其他步不一樣（' + r2(last) + ' 點，其他 ' + r2(low) + '–' + r2(inner) + ' 點）',
    okS ? 'loop seamless (frame 8 = frame 0)' : seam > RULES.seamPt ? 'Loop seam: setFrame(8, true) differs from frame 0 by ' + seam + ' pt (max ' + RULES.seamPt + '). Turn by exactly the symmetry period over 8 frames.' : 'Loop hitch: step 7 -> 8 moves ' + r2(last) + ' pt, the other steps ' + r2(low) + '-' + r2(inner) + ' pt. Turn by exactly the symmetry period over 8 frames (period / 8 per frame).'));
  if (kind !== 'cell') rows.push(row('move', move >= RULES.movePt, move + ' pt', '>= ' + RULES.movePt + ' pt', move >= RULES.movePt ? '有在动（最大位移 ' + move + ' 点）' : '动得太少（' + move + ' 点，至少 3）', move >= RULES.movePt ? '有在動（最大位移 ' + move + ' 點）' : '動得太少（' + move + ' 點，至少 3）',
    move >= RULES.movePt ? 'moving part moves ' + move + ' pt' : 'The moving part moves only ' + move + ' pt over the loop (min ' + RULES.movePt + ' pt at the first-seen size).'));
}

// ---------------------------------------------------------------- pixel statistics (browser numbers in, pure math)
// The review grader's rule (tmp/3d-models/batch-v5.html metrics(), coordinator ruling 12-11): a pixel is GLOW when lum >= 235, or
// sat >= 0.35 and lum >= min(153, main colour lum x 0.9) and hue within 20 deg of the main colour (meta.color). Every other opaque
// pixel is BODY: bodyP50 = median lum of all body pixels; bodySat = median sat of the body pixels >= 4 pt from every lit part
// (kit mask), or >= 2 pt when those are under 10 % of the body (GRADES.bodySatFallback). Scenery (base / cell / prop) has several
// light colours: there any hue counts (the grader's v1 rule: sat >= 0.35 and lum >= 153, or lum >= 235).
// sprite, mask: RGBA S x S (getImageData); pxPerPt: device px per screen point at the first-seen size; color: '#rrggbb' or null.
export const lumOf = (r, g, b) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
export function hsvOf(r, g, b) { const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0;
  if (d) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; }
  return [h, mx ? d / mx : 0]; }
const hueDiff = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
export function glowRule(color) {
  if (!color || !/^#[0-9a-f]{6}$/i.test(color)) return (l, s) => l >= 235 || (s >= 0.35 && l >= 153);
  const c = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)), hue = hsvOf(...c)[0], minL = Math.min(153, lumOf(...c) * 0.9);
  return (l, s, h) => l >= 235 || (s >= 0.35 && l >= minL && hueDiff(h, hue) <= 20);
}
export function pixelStats(sprite, mask, S, pxPerPt, color) {
  const N = S * S, dist = new Float32Array(N), INF = 1e9, isGlow = glowRule(color), bodyL = []; let opaque = 0, glow = 0;
  const isBody = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    dist[i] = mask[4 * i] + mask[4 * i + 1] + mask[4 * i + 2] > 24 ? 0 : INF;
    if (sprite[4 * i + 3] < 128) continue; opaque++;
    const r = sprite[4 * i], g = sprite[4 * i + 1], b = sprite[4 * i + 2], l = lumOf(r, g, b), [h, sa] = hsvOf(r, g, b);
    if (isGlow(l, sa, h)) glow++; else { isBody[i] = 1; bodyL.push(l); }
  }
  // chamfer distance (px) to the nearest lit-part pixel
  const at = (x, y) => dist[y * S + x];
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { let d = at(x, y); if (x > 0) d = Math.min(d, at(x - 1, y) + 1); if (y > 0) { d = Math.min(d, at(x, y - 1) + 1); if (x > 0) d = Math.min(d, at(x - 1, y - 1) + 1.414); if (x < S - 1) d = Math.min(d, at(x + 1, y - 1) + 1.414); } dist[y * S + x] = d; }
  for (let y = S - 1; y >= 0; y--) for (let x = S - 1; x >= 0; x--) { let d = at(x, y); if (x < S - 1) d = Math.min(d, at(x + 1, y) + 1); if (y < S - 1) { d = Math.min(d, at(x, y + 1) + 1); if (x < S - 1) d = Math.min(d, at(x + 1, y + 1) + 1.414); if (x > 0) d = Math.min(d, at(x - 1, y + 1) + 1.414); } dist[y * S + x] = d; }
  const pick = (minPx) => { const Sat = []; for (let i = 0; i < N; i++) if (isBody[i] && dist[i] > minPx) Sat.push(hsvOf(sprite[4 * i], sprite[4 * i + 1], sprite[4 * i + 2])[1]); return Sat; };
  let far = true, sat = pick(RULES.bodyFarPt * pxPerPt);
  if (sat.length < RULES.fallback.share * Math.max(1, bodyL.length)) { far = false; sat = pick(RULES.fallback.pt * pxPerPt); }
  const med = (a) => { if (!a.length) return null; const q = Float64Array.from(a).sort(); return q[q.length >> 1]; };
  return { opaque, glowShare: opaque ? glow / opaque : 0, bodyP50: med(bodyL), bodySat: med(sat), bodyN: bodyL.length, satN: sat.length, far };
}
export function glowRange(meta) {
  const k = kindOf(meta), cr = meta.cls === 'crystal';
  if (k === 'base' || k === 'prop') return RULES.glow.base;
  if (k === 'enemy' && meta.tier === 'normal') return cr ? RULES.glow.normalCrystal : RULES.glow.normal;
  return cr ? RULES.glow.bigCrystal : RULES.glow.big;
}
// st: pixelStats of frame 0. Cells: saturation cap only (they are dark ground). APPROVED[id] may widen a range for an approved model.
export function judgePixels(meta, st) {
  const k = kindOf(meta), ex = APPROVED[meta.id] || {}, rows = [], f = (x, d = 3) => x == null ? '—' : +x.toFixed(d);
  const rng = (name, def) => ex[name] || def;
  if (k === 'cell') {
    const ok = st.bodySat == null || st.bodySat <= RULES.cellSat;
    rows.push(row('bodySat', ok, f(st.bodySat), '<= ' + RULES.cellSat, ok ? '格子不会太鲜艳（饱和度 ' + f(st.bodySat, 2) + '）' : '格子太鲜艳（饱和度 ' + f(st.bodySat, 2) + '，最多 ' + RULES.cellSat + '）', ok ? '格子不會太鮮豔（飽和度 ' + f(st.bodySat, 2) + '）' : '格子太鮮豔（飽和度 ' + f(st.bodySat, 2) + '，最多 ' + RULES.cellSat + '）',
      ok ? 'cell saturation ' + f(st.bodySat) : 'Cell body too saturated: ' + f(st.bodySat) + ' > ' + RULES.cellSat));
    const T = RULES.cell.topP50, okT = st.topP50 != null && st.topP50 <= T;
    rows.push(row('cellTop', okT, f(st.topP50, 1), '<= ' + T, okT ? '格子顶面中央够暗，范围高亮看得清（' + f(st.topP50, 1) + '）' : '格子顶面中央太亮（' + f(st.topP50, 1) + '，最多 ' + T + '），白色范围高亮会看不清',
      okT ? '格子頂面中央夠暗，範圍高亮看得清（' + f(st.topP50, 1) + '）' : '格子頂面中央太亮（' + f(st.topP50, 1) + '，最多 ' + T + '），白色範圍高亮會看不清',
      okT ? 'cell top centre luminance ' + f(st.topP50, 1) : 'Cell top centre too bright: median luminance ' + f(st.topP50, 1) + ' > ' + T + ' (the white range highlight is drawn there: keep a dark opaque core under a faint shell)'));
    return rows;
  }
  const P = rng('bodyP50', RULES.bodyP50), Sa = rng('bodySat', RULES.bodySat), G = rng('glow', glowRange(meta));
  const okP = st.bodyP50 != null && st.bodyP50 >= P[0] - TOL.lum && st.bodyP50 <= P[1] + TOL.lum;
  rows.push(row('bodyP50', okP, f(st.bodyP50, 1), P.join('-'), okP ? '机身亮度合适（' + f(st.bodyP50, 1) + '）' : st.bodyP50 == null ? '找不到机身像素（全被光盖住）' : st.bodyP50 < P[0] ? '机身太暗（' + f(st.bodyP50, 1) + '，要 ' + P.join('–') + '）' : '机身太亮（' + f(st.bodyP50, 1) + '，要 ' + P.join('–') + '）',
    okP ? '機身亮度合適（' + f(st.bodyP50, 1) + '）' : st.bodyP50 == null ? '找不到機身像素（全被光蓋住）' : st.bodyP50 < P[0] ? '機身太暗（' + f(st.bodyP50, 1) + '，要 ' + P.join('–') + '）' : '機身太亮（' + f(st.bodyP50, 1) + '，要 ' + P.join('–') + '）',
    okP ? 'body luminance ' + f(st.bodyP50, 1) : st.bodyP50 == null ? 'No body pixels away from the lights (everything is lit)' : 'Body median luminance ' + f(st.bodyP50, 1) + ' outside ' + P.join('-') + (st.bodyP50 < P[0] ? ': too dark (lighter tint / tone side or top)' : ': too bright (darker tint / tone deep)') + (ex.bodyP50 ? ' [approved exception]' : '')));
  const okS = st.bodySat != null && st.bodySat >= Sa[0] - TOL.sat && st.bodySat <= Sa[1] + TOL.sat;
  rows.push(row('bodySat', okS, f(st.bodySat), Sa.join('-'), okS ? '机身饱和度合适（' + f(st.bodySat, 2) + '）' : st.bodySat == null ? '找不到机身像素' : st.bodySat > Sa[1] ? '机身太鲜艳（' + f(st.bodySat, 2) + '，最多 ' + Sa[1] + '）' : '机身太灰（' + f(st.bodySat, 2) + '，至少 ' + Sa[0] + '）',
    okS ? '機身飽和度合適（' + f(st.bodySat, 2) + '）' : st.bodySat == null ? '找不到機身像素' : st.bodySat > Sa[1] ? '機身太鮮豔（' + f(st.bodySat, 2) + '，最多 ' + Sa[1] + '）' : '機身太灰（' + f(st.bodySat, 2) + '，至少 ' + Sa[0] + '）',
    okS ? 'body saturation ' + f(st.bodySat) : 'Body median saturation ' + f(st.bodySat) + ' outside ' + Sa.join('-') + (st.bodySat > Sa[1] ? ': too saturated (greyer tint)' : ': too grey (give the tint a little colour)') + (ex.bodySat ? ' [approved exception]' : '')));
  if (meta.cls === 'crystal') for (const r of rows) if (r.key === 'bodyP50' || r.key === 'bodySat') { r.ok = null; r.en += ' (crystal class: shown, not judged)'; r.hans += '（晶体类：只显示不判）'; r.hant += '（晶體類：只顯示不判）'; }
  const okG = st.glowShare >= G[0] - TOL.share && st.glowShare <= G[1] + TOL.share;
  rows.push(row('glow', okG, f(st.glowShare), G.join('-'), okG ? '发光比例合适（' + f(st.glowShare * 100, 1) + '%）' : st.glowShare < G[0] ? '发光太少（' + f(st.glowShare * 100, 1) + '%，要 ' + G.map((x) => x * 100).join('–') + '%）' : '发光太多（' + f(st.glowShare * 100, 1) + '%，要 ' + G.map((x) => x * 100).join('–') + '%）',
    okG ? '發光比例合適（' + f(st.glowShare * 100, 1) + '%）' : st.glowShare < G[0] ? '發光太少（' + f(st.glowShare * 100, 1) + '%，要 ' + G.map((x) => x * 100).join('–') + '%）' : '發光太多（' + f(st.glowShare * 100, 1) + '%，要 ' + G.map((x) => x * 100).join('–') + '%）',
    okG ? 'light share ' + f(st.glowShare) : 'Light share ' + f(st.glowShare) + ' outside ' + G.join('-') + (st.glowShare < G[0] ? ': add / widen lines or cores' : ': fewer or thinner lit parts, smaller cores') + (ex.glow ? ' [approved exception]' : '')));
  return rows;
}
// bake timing: ms = warm median of one frame here, ref = the reference model's median measured in the same page (null on its own run)
// baseLim: the desktop limit of one bake (8 ms a frame; a cell board is baked once per fight: RULES.boardMs)
export function judgeTiming(meta, ms, ref, n, baseLim = RULES.bakeMs) {
  // ref = the approved queen (an elite, 385 px, within 8 ms on desktop) baked here now: a slower device scales every limit by queen x 1.25 / 8
  const dev = ref ? Math.max(1, ref * RULES.timeRefK / RULES.bakeMs) : 1, lim = baseLim * dev, sumLim = RULES.framesMs * dev, sum = ms * (n || 1);
  // the 8-frame sum is shown, not judged: one frame here includes a pixel read-back the game never does
  const ok = ms <= lim, f = (x) => +x.toFixed(2), refTxt = ref ? '（这台装置上女王 ' + f(ref) + ' ms）' : '', refTxtT = ref ? '（這台裝置上女王 ' + f(ref) + ' ms）' : '';
  return [row('bakeMs', ok, f(ms) + ' ms' + (n > 1 ? ', 8 frames ' + f(sum) + ' ms' : ''), '<= ' + f(lim) + ' ms' + (n > 1 ? ', ' + f(sumLim) + ' ms' : ''),
    (ok ? '烤图够快：每帧 ' : '烤图太慢：每帧 ') + f(ms) + ' ms，上限 ' + f(lim) + refTxt, (ok ? '烤圖夠快：每幀 ' : '烤圖太慢：每幀 ') + f(ms) + ' ms，上限 ' + f(lim) + refTxtT,
    ok ? 'bake ' + f(ms) + ' ms per frame' : 'Bake too slow: ' + f(ms) + ' ms per frame (limit ' + f(lim) + ' ms). Merge static parts with mergeByMaterial(g), fewer meshes / glow cores.')];
}
export function verdict(rows) { const gated = rows.filter((r) => r.ok !== null); return { pass: gated.every((r) => r.ok), failed: gated.filter((r) => !r.ok).length, total: gated.length }; }
// the text the player pastes back to GPT
export function reportText(meta, rows) {
  const v = verdict(rows), head = 'MODEL LAB REPORT (contract ' + RULES.contract + ') - ' + ((meta && meta.id) || '?') + ' v' + ((meta && meta.version) || '?') + ': ' + (v.pass ? 'ALL PASS' : v.failed + ' FAIL of ' + v.total);
  return [head].concat(rows.map((r) => (r.ok === null ? 'INFO ' : r.ok ? 'PASS ' : 'FAIL ') + r.key + ': ' + r.en + (r.ok === false && r.lim ? ' [measured ' + r.v + '; rule ' + r.lim + ']' : ''))).join('\n') + (v.pass ? '' : '\nFix the FAIL lines, keep everything that passes, and send the whole file again.');
}
