// 模型实验室 page script (model-lab.html). ES module: imports the game's frozen kit by its real path, so a pasted model (rewritten to
// the same absolute URLs and imported from a blob) shares the kit instance: same materials, lights, glow, programs as the game.
// Flow: 预览 = source rules -> import -> static check (model-lab-check.js) -> bake (kit) -> draw; 检查 = 预览 + pixels + bake time.
// Never throws to the page: every step is caught and shown. Writes only localStorage 'model-lab-v1' ({ lang, code }).
import * as kit from '../render3d/style-frozen.js';
import * as ext from '../render3d/style-ext.js';
import * as C from './model-lab-check.js';

const THREE = kit.THREE, $ = (id) => document.getElementById(id);
const KIT_DIR = new URL('../render3d/', import.meta.url).href, MODELS_DIR = KIT_DIR + 'models/', SAMPLES_DIR = new URL('./model-lab-samples/', import.meta.url).href;
const MAP = { '../style-frozen.js': KIT_DIR + 'style-frozen.js', '../style-ext.js': KIT_DIR + 'style-ext.js' };
const ENEMIES = ['hive_queen', 'juggernaut', 'prism_mage', 'neon_sovereign', 'neon_sovereign_2', 'neon_sovereign_3', 'neon_eye', 'siege_colossus', 'fission_core', 'void_carrier',
  'grunt', 'bulwark', 'mote', 'dart', 'splitter', 'shard', 'volatile', 'sniper', 'mender', 'brood', 'carapace'];
const SAMPLES = [
  { id: 'base_a1_gpt_v4', url: SAMPLES_DIR + 'base_a1_gpt_v4.js', hans: 'A1 六角台座（GPT 第 3 轮，候选，未进游戏）', hant: 'A1 六角台座（GPT 第 3 輪，候選，未進遊戲）' },
  { id: 'base_a1_mock', url: SAMPLES_DIR + 'base_a1_mock.js', hans: 'A1 六角台座（设计稿，任务卡 A1 的起点）', hant: 'A1 六角台座（設計稿，任務卡 A1 的起點）' },
  { id: 'cell_ice_v3', url: SAMPLES_DIR + 'cell_ice_v3.js', hans: '冰块格 v3（设计稿，任务卡 ICE-1 的起点）', hant: '冰塊格 v3（設計稿，任務卡 ICE-1 的起點）' },
  { id: 'bad_example', url: SAMPLES_DIR + 'bad_example.js', hans: '错误示范（一定不通过）', hant: '錯誤示範（一定不通過）' },
].concat(ENEMIES.map((id) => ({ id, url: MODELS_DIR + id + '.js', builtin: true, hans: '已通过的敌人：' + id, hant: '已通過的敵人：' + id })));
const REF_ID = 'hive_queen'; // bake-time reference (approved elite, 385 px, <= 8 ms on desktop), measured in this page before every timing
const LOOP = C.RULES.loopS, PAD = kit.SPRITE.pad, PX_PER = 2, KEY = 'model-lab-v1';

// ---------------------------------------------------------------- language (simplified / traditional), saved in our own key only
const T = {
  title: ['模型实验室', '模型實驗室'],
  intro: ['把 ChatGPT 写的模型程式贴进来，按「预览」看它在游戏里的样子，按「检查」跑和我们自己模型一样的自动检查。', '把 ChatGPT 寫的模型程式貼進來，按「預覽」看它在遊戲裡的樣子，按「檢查」跑和我們自己模型一樣的自動檢查。'],
  gptHead: ['给 ChatGPT 的文件（第一次用先看这里）', '給 ChatGPT 的檔案（第一次用先看這裡）'],
  gptSteps: ['ChatGPT 开新对话 → 上传「说明档」和「工具包档」 → 贴上「第一条消息」 → 把它回的程式贴到下面。', 'ChatGPT 開新對話 → 上傳「說明檔」和「工具包檔」 → 貼上「第一條訊息」 → 把它回的程式貼到下面。'],
  copyFirst: ['复制第一条消息（A1 基地台）', '複製第一條訊息（A1 基地台）'], dlBrief: ['下载说明档', '下載說明檔'], dlKit: ['下载工具包档', '下載工具包檔'], dlCards: ['下载任务卡', '下載任務卡'],
  codeHead: ['1. 模型程式', '1. 模型程式'], ph: ['把 GPT 回的整段 js 程式贴在这里', '把 GPT 回的整段 js 程式貼在這裡'],
  go: ['预览', '預覽'], check: ['检查', '檢查'], spin: ['转一圈', '轉一圈'], viewHead: ['2. 预览', '2. 預覽'], checkHead: ['3. 检查', '3. 檢查'],
  capGame: ['游戏画面（实际大小）', '遊戲畫面（實際大小）'], capZoom: ['放大看（2 倍）', '放大看（2 倍）'],
  copyReport: ['复制检查结果（贴回给 GPT）', '複製檢查結果（貼回給 GPT）'],
  pick: ['— 选一个内建样本，或直接贴上 —', '— 選一個內建樣本，或直接貼上 —'],
  init: ['准备 3D 工具包…', '準備 3D 工具包…'], loading: ['载入程式…', '載入程式…'], baking: ['烤图中…', '烤圖中…'], measuring: ['量测中（亮度、时间）…', '量測中（亮度、時間）…'],
  done: ['完成', '完成'], copied: ['已复制', '已複製'], copyFail: ['复制失败：请手动全选下面的文字复制', '複製失敗：請手動全選下面的文字複製'],
  pass: ['全部通过 ✓', '全部通過 ✓'], fail: ['{0} 项不通过（共 {1} 项）', '{0} 項不通過（共 {1} 項）'], previewOnly: ['（只做了预览；按「检查」跑完整检查）', '（只做了預覽；按「檢查」跑完整檢查）'],
  errLoad: ['程式载入失败：', '程式載入失敗：'], errBake: ['烤图失败：', '烤圖失敗：'], errPage: ['页面错误：', '頁面錯誤：'], errNoWebGL: ['这台装置不能用 WebGL，只能做文字检查。', '這台裝置不能用 WebGL，只能做文字檢查。'],
  bakeOk: ['用工具包烤图成功（光晕没被切边，帧都在图框里）', '用工具包烤圖成功（光暈沒被切邊，幀都在圖框裡）'], noBake: ['前面的检查没过，没有烤图', '前面的檢查沒過，沒有烤圖'],
  far: ['远排', '遠排'], near: ['近排', '近排'], spinHint: ['转一圈：看看背面有没有多余的细节（游戏里看不到背面）', '轉一圈：看看背面有沒有多餘的細節（遊戲裡看不到背面）'],
};
let LANG = 'hans';
function pickLang() {
  const m = /[?#&]lang=(hant|hans)\b/.exec('&' + location.search + '&' + location.hash); if (m) return m[1];
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && (s.lang === 'hans' || s.lang === 'hant')) return s.lang; } catch (e) { /* private mode */ }
  try { const g = JSON.parse(localStorage.getItem('neon-settings-v1') || 'null'); if (g && (g.lang === 'hans' || g.lang === 'hant')) return g.lang; } catch (e) { /* read only */ }
  for (const l of navigator.languages || [navigator.language || '']) { const s = String(l).toLowerCase(); if (/^zh-(tw|hk|mo)\b|^zh-hant\b/.test(s)) return 'hant'; if (/^zh\b/.test(s)) return 'hans'; }
  return 'hans';
}
const t = (k, ...a) => String((T[k] || [k, k])[LANG === 'hant' ? 1 : 0]).replace(/\{(\d)\}/g, (_, i) => a[i]);
function save(patch) { try { const s = Object.assign(JSON.parse(localStorage.getItem(KEY) || '{}') || {}, patch); localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* storage full / private: ignore */ } }
function applyLang(l) {
  LANG = l; document.documentElement.lang = l === 'hant' ? 'zh-Hant-TW' : 'zh-CN';
  for (const el of document.querySelectorAll('[data-k]')) el.textContent = t(el.dataset.k);
  for (const el of document.querySelectorAll('[data-ph]')) el.placeholder = t(el.dataset.ph);
  $('l-hans').classList.toggle('on', l === 'hans'); $('l-hant').classList.toggle('on', l === 'hant');
  fillSamples(); if (state.rows) showRows(state.rows, state.meta, state.full);
}

// ---------------------------------------------------------------- status, errors (never thrown to the page)
const setStatus = (s) => { $('status').textContent = s || ''; };
function showError(prefix, e) {
  const d = document.createElement('div'); d.className = 'err'; d.textContent = prefix + (e && e.message ? e.message : String(e)) + (e && e.stack && !/^\s*at /.test(e.message || '') ? '\n' + String(e.stack).split('\n').slice(0, 3).join('\n') : '');
  $('errors').appendChild(d); (window.__labErrors = window.__labErrors || []).push(prefix + (e && e.message ? e.message : String(e)));
}
window.addEventListener('error', (ev) => { showError(t('errPage'), ev.error || ev.message); ev.preventDefault && ev.preventDefault(); });
window.addEventListener('unhandledrejection', (ev) => { showError(t('errPage'), ev.reason); ev.preventDefault && ev.preventDefault(); });

// ---------------------------------------------------------------- kit start-up (once)
let kitReady = null, webgl = true;
function startKit() {
  if (!kitReady) kitReady = (async () => {
    setStatus(t('init'));
    try { const c = document.createElement('canvas'); if (!(c.getContext('webgl2') || c.getContext('webgl'))) throw new Error('no WebGL'); } catch (e) { webgl = false; return false; }
    await kit.init(KIT_DIR); ext.warmup(); return true;
  })();
  return kitReady;
}

// ---------------------------------------------------------------- loading code
async function loadModule(code, builtin) {
  let src = C.rewriteImports(code, MAP);
  if (builtin) src = src.replace(/(\bfrom\s+)(['"])\.\/([\w-]+\.js)\2/g, (m, f, q, file) => f + JSON.stringify(MODELS_DIR + file)); // our sibling helpers (_b4.js, splitter.js, ...)
  src += '\n//# sourceURL=pasted-model.js\n';
  const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
  try { return await import(url); } finally { setTimeout(() => URL.revokeObjectURL(url), 0); }
}
const textCache = {};
async function sampleText(s) { if (!textCache[s.id]) { const r = await fetch(s.url, { cache: 'no-cache' }); if (!r.ok) throw new Error(s.url + ': ' + r.status); textCache[s.id] = await r.text(); } return textCache[s.id]; }
function fillSamples() {
  const sel = $('sample'), cur = sel.value; sel.innerHTML = '';
  const o0 = document.createElement('option'); o0.value = ''; o0.textContent = t('pick'); sel.appendChild(o0);
  for (const s of SAMPLES) { const o = document.createElement('option'); o.value = s.id; o.textContent = LANG === 'hant' ? s.hant : s.hans; sel.appendChild(o); }
  sel.value = cur;
}
// the text in the box is one of our approved files, unchanged (sibling imports allowed, section-5 rules not applied)
const builtinOf = (code) => SAMPLES.find((s) => s.builtin && textCache[s.id] === code) || null;

// ---------------------------------------------------------------- the board (canvas.js BOARD_CAM on the main phone, logical px)
const W = 390, FAR_Y = 70, BP = C.boardPt, B = C.RULES.board;
const CY = FAR_Y - BP(0, 0, 0).y, CX = W / 2, NEAR_Y = CY + BP(0, B.rows, 0).y, H = Math.round(NEAR_Y + 12 + 120);
const P = (u, v, h) => { const q = BP(u, v, h || 0); return { x: CX + q.x, y: CY + q.y, s: q.s }; };
function paintBoard(x, withCells) {
  const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#170d3a'); g.addColorStop(0.55, '#0a0820'); g.addColorStop(1, '#05050f'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  if (!withCells) return;
  const quad = (u0, v0, u1, v1, h) => { x.beginPath(); [P(u0, v0, h), P(u1, v0, h), P(u1, v1, h), P(u0, v1, h)].forEach((q, i) => (i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y))); x.closePath(); };
  // front face (plinth, <= 12 logical px) and the cells: plain v1 look, contact row red
  x.beginPath(); [P(0, B.rows, 0), P(B.cols, B.rows, 0), P(B.cols, B.rows, -0.3), P(0, B.rows, -0.3)].forEach((q, i) => (i ? x.lineTo(q.x, q.y) : x.moveTo(q.x, q.y))); x.closePath(); x.fillStyle = '#0d0b26'; x.fill();
  for (let r = 0; r < B.rows; r++) for (let c = 0; c < B.cols; c++) {
    quad(c + 0.04, r + 0.04, c + 0.96, r + 0.96, 0); const red = r === B.rows - 1;
    x.fillStyle = red ? 'rgba(255,40,90,0.16)' : 'rgba(40,30,90,0.55)'; x.fill(); x.lineWidth = 1; x.strokeStyle = red ? 'rgba(255,40,90,0.75)' : 'rgba(61,240,255,0.38)'; x.stroke();
  }
}
const PLAYER = () => ({ x: CX, y: NEAR_Y + 12 + 52 }); // the base's ground point below the board (mock.js: player row + 27)

// ---------------------------------------------------------------- bake per kind -> { frames: [canvas], S, spritePt, ground [fx, fy], scene, cam, model }
function edgeAlpha(c) { const x = c.getContext('2d'), S = c.width, E = C.RULES.edgePx; let a = 0;
  for (const [x0, y0, w, h] of [[0, 0, S, E], [0, S - E, S, E], [0, E, E, S - 2 * E], [S - E, E, E, S - 2 * E]]) { const d = x.getImageData(x0, y0, w, h).data; for (let i = 3; i < d.length; i += 4) if (d[i] > a) a = d[i]; } return a; }
function bakeModel(mod, model, kind) {
  const meta = mod.meta, n = meta.frames ? meta.frames.n : 1;
  if (kind === 'enemy') {
    const o = { tier: meta.tier, size: meta.size, fit: meta.fit, px: meta.px || ext.pxOf(meta) };
    let r;
    if (n > 1) r = kit.bakeFrames(model, n, o); // throws on a frame out of view / a glow cut by the edge
    else { const b = kit.bake(model, o), a = edgeAlpha(b.sprite); if (a) throw new Error('the sprite draws within ' + C.RULES.edgePx + ' px of its edge (alpha ' + a + '): lower meta.fit'); r = Object.assign(b, { sprites: [b.sprite] }); }
    const base = (r.anchors && r.anchors.base) || [0, 40];
    return { frames: r.sprites, S: o.px, spritePt: meta.preview ? meta.preview[0] : 110, nearPt: meta.preview ? meta.preview[1] : 192, ground: [0.5 + base[0] / (100 * PAD), 0.5 + base[1] / (100 * PAD)], scene: r.scene, cam: r.cam, model, logical: ext.logicalOf(meta), n, kind, meta };
  }
  if (kind === 'cell') return bakeBoard(mod, model);
  // base / prop: square ortho view fitted at frame 0 (mock.js bakeBase), one camera for every frame
  if (n > 1) model.userData.setFrame(0);
  const cam = C.baseCamera(THREE, model), scene = kit.sceneFor(model), spritePt = kind === 'base' ? C.RULES.base.sprite : Math.round(cam.userData.viewW * C.RULES.prop.ptPerUnit), S = Math.round(spritePt * PX_PER);
  const frames = [], cut = [], out = [], L = 50 - C.RULES.frameMargin;
  for (let k = 0; k < n; k++) { if (n > 1) model.userData.setFrame(k); const c = kit.bakeCanvas(scene, cam, S); frames.push(c); const a = edgeAlpha(c); if (a) cut.push(k + 1); const b = kit.boxOf(model, cam); if (b[0] < -L || b[1] < -L || b[2] > L || b[3] > L) out.push(k + 1); }
  if (n > 1) model.userData.setFrame(0);
  if (out.length) throw new Error('frame(s) ' + out.join(', ') + ' leave the frame-1 view: the moving parts go outside the fitted sprite');
  if (cut.length) throw new Error('frame(s) ' + cut.join(', ') + ' draw within ' + C.RULES.edgePx + ' px of the sprite edge (glow cut off)');
  const gp = new THREE.Vector3(0, 0, 0).project(cam);
  return { frames, S, spritePt, ground: [(gp.x + 1) / 2, (1 - gp.y) / 2], scene, cam, model, n, kind, meta: mod.meta };
}
// a cell: the whole 5 x 7 board, built once per cell (deterministic, so all cells are the same piece), row 7 = build({ danger: true })
function boardCamera(S, ox, oy) {
  const c = Math.cos(B.tilt * Math.PI / 180), s = Math.sin(B.tilt * Math.PI / 180), F = B.nearCell * (B.dist - B.rows / 2 * c);
  const cam = new THREE.PerspectiveCamera(40, 1, 0.5, 200); cam.position.set(0, B.dist * s, B.dist * c); cam.up.set(0, 1, 0); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(true);
  const A = 2 * PX_PER * F / S, Cx = 2 * PX_PER * (CX - ox) / S - 1, Cy = 1 - 2 * PX_PER * (CY - oy) / S, n = 0.5, f = 200;
  cam.projectionMatrix.set(A, 0, -Cx, 0, 0, A, -Cy, 0, 0, 0, -(f + n) / (f - n), -2 * f * n / (f - n), 0, 0, -1, 0);
  cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert(); cam.updateProjectionMatrix = () => {}; return cam;
}
function bakeBoard(mod, first) {
  const g = new THREE.Group();
  for (let r = 0; r < B.rows; r++) for (let c = 0; c < B.cols; c++) { const m = (r === 0 && c === 0) ? first : mod.build(r === B.rows - 1 ? { danger: true } : {}); m.position.set(c + 0.5 - B.cols / 2, 0, r + 0.5 - B.rows / 2); g.add(m); }
  kit.mergeByMaterial(g); // the game bakes the board once, as one static piece: opaque parts merged across all 35 cells
  const side = 400, ox = CX - side / 2, oy = Math.round(CY + BP(0, 0, 0).y - 12), S = side * PX_PER, cam = boardCamera(S, ox, oy), scene = kit.sceneFor(g);
  const c = kit.bakeCanvas(scene, cam, S);
  return { frames: [c], S, spritePt: side, board: { ox, oy, side }, scene, cam, model: g, n: 1, ground: [0, 0], kind: 'cell', meta: mod.meta };
}
// warm median ms of one bake (render + glow + copy, GPU finished), like kit.bakeMs; bakeMs itself for enemies
function bakeTime(mod, b, kind, N = 9) {
  const meta = mod.meta;
  if (kind === 'enemy') { const o = { tier: meta.tier, size: meta.size, fit: meta.fit, px: meta.px || ext.pxOf(meta) }; const r = kit.bakeMs(b.model, o, N); b.model.scale.setScalar(meta.fit ?? 1); return r.median; }
  const sink = document.createElement('canvas'); sink.width = sink.height = b.S; const sx = sink.getContext('2d', { willReadFrequently: true }), R = kit.renderer(), ts = [];
  for (let i = 0; i <= N; i++) { const t0 = performance.now(), y = kit.bakeFrame(b.scene, b.cam, b.S); sx.drawImage(R.domElement, 0, y, b.S, b.S, 0, 0, b.S, b.S); sx.getImageData(0, 0, 1, 1); if (i) ts.push(performance.now() - t0); }
  ts.sort((a, c) => a - c); return ts[N >> 1];
}
function pixels(b) {
  const S = b.S, mask = kit.maskCanvas(b.scene, b.cam, S), sp = b.frames[0].getContext('2d').getImageData(0, 0, S, S).data, mk = mask.getContext('2d').getImageData(0, 0, S, S).data;
  if (b.kind === 'cell') { // the inner half of every normal cell top (rows 1-6): where the white range highlight is drawn
    const sp = b.frames[0].getContext('2d').getImageData(0, 0, b.S, b.S).data, L = [];
    for (let r = 0; r < B.rows - 1; r++) for (let c = 0; c < B.cols; c++) for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
      const q = P(c + 0.5 + i * 0.1, r + 0.5 + j * 0.1, 0), x = Math.round((q.x - b.board.ox) * PX_PER), y = Math.round((q.y - b.board.oy) * PX_PER);
      if (x < 0 || y < 0 || x >= b.S || y >= b.S) continue; const k = 4 * (y * b.S + x); if (sp[k + 3] < 128) continue; L.push(C.lumOf(sp[k], sp[k + 1], sp[k + 2])); }
    L.sort((a, z) => a - z);
    const st = C.pixelStats(sp, kit.maskCanvas(b.scene, b.cam, b.S).getContext('2d').getImageData(0, 0, b.S, b.S).data, b.S, b.S / b.spritePt, null);
    return Object.assign(st, { topP50: L.length ? L[L.length >> 1] : null, topN: L.length });
  }
  const scenery = b.kind && b.kind !== 'enemy', color = scenery ? null : (b.meta && b.meta.color) || (b.model && b.model.userData && b.model.userData.color) || null;
  return C.pixelStats(sp, mk, S, S / b.spritePt, typeof color === 'string' ? color : null);
}

// ---------------------------------------------------------------- drawing: the game view (actual size) and the zoom view, animated
const anim = { b: null, kind: null, spin: null, t0: performance.now(), raf: 0 };
function setupCanvas(cv, w, h) { const d = Math.min(3, window.devicePixelRatio || 1); cv.width = Math.round(w * d); cv.height = Math.round(h * d); cv.style.width = w + 'px'; cv.style.height = h + 'px'; const x = cv.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); x.imageSmoothingQuality = 'high'; return x; }
function frameNow(b) { if (!b || b.n <= 1) return 0; return Math.floor(((performance.now() - anim.t0) / 1000 / LOOP) * b.n) % b.n; }
function drawSprite(x, c, gx, gy, side, ground) { x.drawImage(c, gx - ground[0] * side, gy - ground[1] * side, side, side); }
function drawGame() {
  const cv = $('game'); const b = anim.b, kind = anim.kind;
  const g = cv.getContext('2d'); g.save(); paintBoard(g, kind !== 'cell'); const k = frameNow(b), c = b && b.frames[k];
  if (c) {
    if (kind === 'enemy') { for (const [col, row] of [[1, 1], [3, 5]]) { const q = P(col + 0.5, row + 0.5, 0), side = b.logical * PAD * q.s; drawSprite(g, c, q.x, q.y, side, b.ground); }
      g.fillStyle = '#8b8fbf'; g.font = '11px sans-serif'; const q1 = P(1.5, 1, 0), q2 = P(3.5, 5, 0); g.fillText(t('far'), q1.x - 12, q1.y - 2); g.fillText(t('near'), q2.x - 12, q2.y - 2); }
    else if (kind === 'base') { const p = PLAYER(); drawSprite(g, c, p.x, p.y, b.spritePt, b.ground); }
    else if (kind === 'prop') { const q = P(-0.75, 1.6, 0), side = b.spritePt * q.s * 0.9; drawSprite(g, c, q.x, q.y, side, b.ground); }
    else if (kind === 'cell') g.drawImage(c, b.board.ox, b.board.oy, b.board.side, b.board.side);
  }
  g.restore();
}
function drawZoom() {
  const cv = $('zoom'), b = anim.b, g = cv.getContext('2d'), w = parseFloat(cv.style.width) || 300, h = parseFloat(cv.style.height) || 300;
  g.fillStyle = '#120a20'; g.fillRect(0, 0, w, h);
  if (anim.spin && anim.spin.length) { const i = Math.floor((performance.now() - anim.t0) / 250) % anim.spin.length, c = anim.spin[i]; g.drawImage(c, 0, 0, w, h); return; }
  if (!b) return; const c = b.frames[frameNow(b)];
  if (anim.kind === 'cell') { const cut = b.S * 0.5; g.drawImage(c, (b.S - cut) / 2, b.S - cut - b.S * 0.03, cut, cut, 0, 0, w, h); return; }
  g.drawImage(c, 0, 0, w, h);
}
function loop() { try { if (anim.b || anim.spin) { drawGame(); drawZoom(); } } catch (e) { showError(t('errPage'), e); anim.b = null; } anim.raf = requestAnimationFrame(loop); }
function layoutViews() { setupCanvas($('game'), W, H); const z = Math.min(300, Math.max(200, (document.body.clientWidth || 360) - 30)); setupCanvas($('zoom'), z, z); }

// ---------------------------------------------------------------- the check panel
function showRows(rows, meta, full) {
  state.rows = rows; state.meta = meta; state.full = full;
  const box = $('rows'); box.innerHTML = '';
  for (const r of rows) { const d = document.createElement('div'); d.className = 'r ' + (r.ok === null ? 'info' : r.ok ? 'ok' : 'bad');
    const i = document.createElement('span'); i.className = 'i'; i.textContent = r.ok === null ? '·' : r.ok ? '✓' : '✗';
    const s = document.createElement('span'); s.textContent = LANG === 'hant' ? r.hant : r.hans; const v = document.createElement('span'); v.className = 'v'; v.textContent = r.lim ? '  [' + r.v + ' / ' + r.lim + ']' : '';
    s.appendChild(v); d.appendChild(i); d.appendChild(s); box.appendChild(d); }
  const v = C.verdict(rows), el = $('verdict'); el.className = 'verdict ' + (v.pass ? 'ok' : 'bad'); el.textContent = (v.pass ? t('pass') : t('fail', v.failed, v.total)) + (full ? '' : ' ' + t('previewOnly'));
  $('report').value = C.reportText(meta, rows); $('copyReport').classList.remove('hide');
}
async function copyText(s) {
  try { await navigator.clipboard.writeText(s); return true; } catch (e) { /* iOS without permission / http: fall back */ }
  const ta = document.createElement('textarea'); ta.value = s; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'; document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, s.length);
  let ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; } ta.remove(); return ok;
}

// ---------------------------------------------------------------- the pipeline
const state = { rows: null, meta: null, full: false, busy: false, last: null };
const tick = () => new Promise((r) => setTimeout(r, 0));
async function run(full) {
  if (state.busy) return null; state.busy = true; $('errors').innerHTML = ''; anim.spin = null; window.__labErrors = [];
  const result = { pass: false, rows: [], info: {} };
  try {
    const code = $('code').value; save({ code: code.length < 200000 ? code : '' });
    const bi = builtinOf(code), rows = C.sourceCheck(code, { builtin: !!bi }); result.rows = rows;
    if (rows.some((r) => !r.ok && (r.key === 'imports' || r.key === 'exports' || r.key === 'source'))) {
      // a missing export is often a syntax error further up: if the file does not even load, say that (with the browser's message)
      if (rows.every((r) => r.key !== 'imports' || r.ok)) { try { await loadModule(code, !!bi); } catch (e) { showError(t('errLoad'), e); rows.push({ key: 'load', ok: false, v: 'error', lim: '', hans: t('errLoad') + e.message, hant: t('errLoad') + e.message, en: 'The file does not load: ' + e.message }); } }
      showRows(rows, null, full); return result;
    }
    setStatus(t('loading')); await tick();
    let mod; try { mod = await loadModule(code, !!bi); } catch (e) { showError(t('errLoad'), e); rows.push({ key: 'load', ok: false, v: 'error', lim: '', hans: t('errLoad') + e.message, hant: t('errLoad') + e.message, en: 'The file does not load: ' + e.message }); showRows(rows, null, full); return result; }
    const st = C.staticCheck(mod, { THREE, kit, ext, builtin: !!bi }); rows.push(...st.rows); result.info = st.info;
    const meta = mod.meta || {}, kind = st.info.kind, blocked = st.rows.some((r) => r.ok === false && ['meta', 'build', 'materials', 'frames'].includes(r.key));
    if (!(await startKit())) { rows.push({ key: 'webgl', ok: null, v: '', lim: '', hans: t('errNoWebGL'), hant: t('errNoWebGL'), en: 'no WebGL here: static checks only' }); showRows(rows, meta, full); return result; }
    if (blocked || !st.model) { rows.push({ key: 'bake', ok: false, v: 'skipped', lim: '', hans: t('noBake'), hant: t('noBake'), en: 'Not baked: fix the failures above first.' }); showRows(rows, meta, full); return result; }
    setStatus(t('baking')); await tick();
    let b; try { b = bakeModel(mod, st.model, kind); rows.push({ key: 'bake', ok: true, v: b.S + ' px', lim: '', hans: t('bakeOk'), hant: t('bakeOk'), en: 'baked with the kit (' + b.S + ' px, ' + b.n + ' frame' + (b.n > 1 ? 's' : '') + ')' }); }
    catch (e) { showError(t('errBake'), e); rows.push({ key: 'bake', ok: false, v: 'error', lim: '', hans: t('errBake') + e.message, hant: t('errBake') + e.message, en: 'Bake failed: ' + e.message }); showRows(rows, meta, full); return result; }
    if (anim.b && anim.b.model && anim.b.model !== b.model) disposeModel(anim.b.model);
    anim.b = b; anim.kind = kind; anim.t0 = performance.now(); state.last = { mod, b, kind };
    if (full) {
      setStatus(t('measuring')); await tick();
      const ps = pixels(b); result.info.pixels = ps; rows.push(...C.judgePixels(meta, ps));
      await tick();
      // model and queen measured in turns (3 rounds, best median each), so a busy machine slows both alike
      let ms = Infinity, ref = Infinity; const refB = meta.id === REF_ID ? null : await refBake();
      for (let i = 0; i < 3; i++) { ms = Math.min(ms, bakeTime(mod, b, kind)); if (refB) ref = Math.min(ref, bakeTime(refMod, refB, 'enemy')); await tick(); }
      if (!refB) ref = ms; else disposeModel(refB.model);
      result.info.bakeMs = ms; result.info.refMs = ref;
      rows.push(...C.judgeTiming(meta, ms, ref, b.n, kind === 'cell' ? C.RULES.boardMs : kind === 'enemy' ? C.RULES.bakeMs : C.RULES.sceneryMs));
    }
    showRows(rows, meta, full); result.pass = C.verdict(rows).pass; return result;
  } catch (e) { showError(t('errPage'), e); return result; }
  finally { state.busy = false; setStatus(t('done')); window.__lab = Object.assign(result, { done: true, full, errors: (window.__labErrors || []).slice() }); }
}
// the reference model's bake time, measured now in this page (same device, same load)
let refMod = null;
async function refBake() {
  if (!refMod) refMod = await import(MODELS_DIR + REF_ID + '.js');
  return bakeModel(refMod, refMod.build({}), 'enemy');
}
function disposeModel(m) { try { m.traverse((o) => { if (o.isMesh && o.geometry) o.geometry.dispose(); }); } catch (e) { /* ignore */ } }
// 转一圈: 12 views turned about y (same camera as frame 1), shown in the zoom view
async function spin() {
  const L = state.last; if (!L || L.kind === 'cell') return; const { b } = L, m = b.model, S = Math.min(320, b.S), rot = m.rotation.y, out = [];
  setStatus(t('spinHint')); await tick();
  try { for (let i = 0; i < 12; i++) { m.rotation.y = rot + i * Math.PI / 6; m.updateMatrixWorld(true); out.push(kit.bakeCanvas(b.scene, b.cam, S)); } } catch (e) { showError(t('errBake'), e); }
  m.rotation.y = rot; m.updateMatrixWorld(true); anim.spin = out; anim.t0 = performance.now();
}

// ---------------------------------------------------------------- wiring
async function loadSample(id) {
  const s = SAMPLES.find((q) => q.id === id); if (!s) return false;
  try { $('code').value = await sampleText(s); return true; } catch (e) { showError(t('errLoad'), e); return false; }
}
async function firstMessage() {
  const r = await fetch('docs/design/3d/gpt-modeling/README.md', { cache: 'no-cache' }); const md = await r.text(), m = /~~~text\n([\s\S]*?)\n~~~/.exec(md);
  if (!m) throw new Error('README.md: first message block not found'); return m[1];
}
function main() {
  applyLang(pickLang()); layoutViews(); loop();
  $('l-hans').onclick = () => { applyLang('hans'); save({ lang: 'hans' }); };
  $('l-hant').onclick = () => { applyLang('hant'); save({ lang: 'hant' }); };
  $('sample').onchange = async (e) => { if (e.target.value && await loadSample(e.target.value)) run(false); };
  $('go').onclick = () => run(false); $('check').onclick = () => run(true); $('spin').onclick = () => spin();
  $('copyReport').onclick = async () => { const ok = await copyText($('report').value); setStatus(ok ? t('copied') : t('copyFail')); $('report').classList.toggle('hide', ok); };
  $('copyFirst').onclick = async () => { try { const ok = await copyText(await firstMessage()); $('copied').textContent = ok ? t('copied') : t('copyFail'); } catch (e) { showError(t('errLoad'), e); } };
  window.addEventListener('resize', layoutViews);
  let saved = null; try { saved = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { saved = null; }
  const q = new URLSearchParams(location.search), sid = q.get('sample'), auto = q.get('auto') === '1';
  (async () => {
    if (sid) { $('sample').value = sid; await loadSample(sid); } else if (saved && saved.code) $('code').value = saved.code;
    startKit().then(() => setStatus(''), (e) => showError(t('errPage'), e));
    if (auto && $('code').value) await run(true); else window.__lab = { done: true, idle: true };
  })();
}
// test hook (e2e): run a given code text through the full pipeline
window.__labRun = async (code, full = true) => { $('code').value = code; return run(full); };
window.__labSample = async (id) => { if (!(await loadSample(id))) return null; return $('code').value; };
main();
