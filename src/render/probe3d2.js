// 3D 量测页（第 2 轮）(probe3d2.html): 3D integration commit 2 `3d-probe2` (docs/advisor/3d-integration.md section 2).
// A plain script (not a module: a module script fails when the page is opened from a local file), not loaded by index.html. Over http(s) it import()s the game's
// frozen kit (src/render3d/style-frozen.js, which imports src/vendor/three.module.min.js) and the models, then plays three fake
// screens and times every step as its own task (MessageChannel between tasks, like the game's scheduler will):
//   标题 (title)  cold start, the kit's split init: a initRenderer | b1 fetchEnv (network) + uploadEnv | b2 makeTexture 0..2 |
//                 c compileProgram 0..5 | d first bake (mote) - programs must stay 6
//   地图 (map)    queen build task; pre-bake of the 14 normals + elites (35 frames, one task each, bakeFramesIter for the 3 animated);
//                 elite bake x 11 (queen, 385 px); 30 bakes in a row (queen, no pixel read); 霓虹巨眼 8 frames incl. build
//   战斗 (battle) the baked sprites on a 5 x 7 board for a few seconds: long tasks (> 50 ms) counted
// Result (window.__probe when ?auto=1, the <textarea>, and one console line starting {"probe":"3d2"):
//   { probe: '3d2', done, protocol, fallback, reason, errors, items: { open, parallel, upload, firstBake, memory, lost, battle, bake }, ... }
//   items follow cold-start-plan.md "真机要量的 8 项" + ios-ab-plan.md items 1-4 (path A: default sprite canvas; the player has one iPhone).
// Long tasks: PerformanceObserver('longtask') where supported (Chrome / Edge); Safari has no longtask entries, so there the battle
// count comes from requestAnimationFrame gaps (gap > 50 ms + one frame) - longTaskSource says which.
// Memory: Safari has no memory API; memory.* is an estimate from the sizes the kit allocates (drawing buffer, textures, render
// targets, baked sprites), memory.estimate = true. Context loss: a 'webglcontextlost' at any time (switching apps) or ?lost=1
// (WEBGL_lose_context after the pre-bake) -> S.reset() + the split init again, timed as lost.rebuildMs; spritesKept checks a baked
// sprite did not change. A local file (or no WebGL 2, or a failed import) -> straight to 2D: no import(), fallback true, reason set.
// Page text is 简体 / 繁體 only (?lang=, the game's saved setting, else the system language). The result text is data, in the textarea.
(function () {
  'use strict';
  const Q = new URLSearchParams(location.search);
  const AUTO = Q.get('auto') === '1';
  const FORCE_LOST = Q.get('lost') === '1';
  const BATTLE_MS = AUTO ? 3000 : 6000;
  const ELITE_REPS = 11, RUN30 = 30;
  const now = () => performance.now();
  const r1 = (x) => (x == null || !isFinite(x) ? null : Math.round(x * 10) / 10);
  const r2 = (x) => (x == null || !isFinite(x) ? null : Math.round(x * 100) / 100);
  const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : null; };
  const MB = (b) => Math.round(b / 1048576 * 100) / 100;

  // ---------- language ----------
  function detectLang() {
    const m = /[?#&;]lang=(hant|hans)\b/.exec('&' + location.search + '&' + location.hash);
    if (m) return m[1];
    try {
      const st = JSON.parse(localStorage.getItem('neon-settings-v1') || 'null');
      if (st && (st.lang === 'hant' || st.lang === 'hans')) return st.lang;
    } catch (e) { /* storage blocked */ }
    const langs = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language];
    for (const l of langs) {
      const s = String(l || '').toLowerCase().replace(/_/g, '-');
      if (/^(zh|yue)-(tw|hk|mo)\b/.test(s) || /^(zh|yue)-hant\b/.test(s) || /^yue\b/.test(s)) return 'hant';
      if (/^zh\b/.test(s)) return 'hans';
    }
    return 'hans';
  }
  const LANG = detectLang();
  // every text the player sees: [简体, 繁體]. Numbers and units are separated by a space (units: ms, MB, px).
  const S = {
    title: ['3D 量测页（第 2 轮）', '3D 量測頁（第 2 輪）'],
    step1: ['请先把本页加到主屏幕，再从主屏幕的图标打开。', '請先把本頁加到主畫面，再從主畫面的圖示打開。'],
    step2: ['点下面的「开始」。约 40 秒，期间请停在本页，不要切走、不要锁屏。', '點下面的「開始」。約 40 秒，期間請停在本頁，不要切走、不要鎖定螢幕。'],
    step3: ['量完后点「复制结果」，把整段结果传给我们。', '量完後點「複製結果」，把整段結果傳給我們。'],
    step4: ['请在三种情况各量一次：刚加到主屏幕后第一次打开、手机重新开机后第一次打开、之后再打开一次。每次都传一段。',
      '請在三種情況各量一次：剛加到主畫面後第一次打開、手機重新開機後第一次打開、之後再打開一次。每次都傳一段。'],
    step5: ['（可选）量完后切到别的程序停 30 秒再回来。如果「环境丢失」那一行变了，请再复制一次。',
      '（可選）量完後切到別的程式停 30 秒再回來。如果「環境遺失」那一行變了，請再複製一次。'],
    start: ['开始', '開始'],
    copy: ['复制结果', '複製結果'],
    again: ['再量一次', '再量一次'],
    copied: ['已复制，请贴给我们。', '已複製，請貼給我們。'],
    copyHand: ['请长按下面的文字框，全选后复制。', '請長按下面的文字框，全選後複製。'],
    ready: ['准备好了就点「开始」', '準備好了就點「開始」'],
    sTitle: ['第 1 步：标题画面，建立 3D 环境…', '第 1 步：標題畫面，建立 3D 環境…'],
    sMap: ['第 2 步：地图画面，预先烤图…', '第 2 步：地圖畫面，預先烤圖…'],
    sLost: ['模拟环境丢失并重建…', '模擬環境遺失並重建…'],
    sBattle: ['第 3 步：战斗画面，量卡顿…', '第 3 步：戰鬥畫面，量卡頓…'],
    done: ['量完了，请点「复制结果」', '量完了，請點「複製結果」'],
    doneFb: ['量完了（没有 3D），请点「复制结果」', '量完了（沒有 3D），請點「複製結果」'],
    env: ['本机', '本機'],
    envV: ['像素比 {0} · 视窗 {1}×{2} · 主屏幕模式：{3} · 第 {4} 次量', '像素比 {0} · 視窗 {1}×{2} · 主畫面模式：{3} · 第 {4} 次量'],
    yes: ['是', '是'], no: ['否', '否'], unknown: ['不明', '不明'],
    open: ['建立环境', '建立環境'],
    openV: ['渲染器 {0} ms · 环境图 {1} ms（下载 {2} ms）· 贴图 {3} ms', '渲染器 {0} ms · 環境圖 {1} ms（下載 {2} ms）· 貼圖 {3} ms'],
    prog: ['编译 6 个程式', '編譯 6 個程式'],
    progV: ['{0} ms · 并行编译：{1}', '{0} ms · 並行編譯：{1}'],
    have: ['有', '有'], none: ['无', '無'],
    cold: ['冷启动合计', '冷啟動合計'],
    coldV: ['{0} ms · 最长一段 {1} ms', '{0} ms · 最長一段 {1} ms'],
    coldT: ['目标：每段 ≤ 120 ms（第一次打开 ≤ 250 ms）', '目標：每段 ≤ 120 ms（第一次打開 ≤ 250 ms）'],
    first: ['第一张烤图', '第一張烤圖'],
    firstV: ['{0} ms · 程式数 {1} → {2}', '{0} ms · 程式數 {1} → {2}'],
    firstT: ['目标：程式数不变', '目標：程式數不變'],
    queen: ['女王建模', '女王建模'],
    queenT: ['目标：≤ 120 ms', '目標：≤ 120 ms'],
    elite: ['精英单张 385 px', '精英單張 385 px'],
    eliteV: ['中位 {0} ms · 最长 {1} ms', '中位 {0} ms · 最長 {1} ms'],
    eliteT: ['目标：中位 ≤ 6 ms，最长 ≤ 10 ms', '目標：中位 ≤ 6 ms，最長 ≤ 10 ms'],
    run30: ['连烤 30 张', '連烤 30 張'],
    run30V: ['前 5 张中位 {0} ms · 后 5 张中位 {1} ms', '前 5 張中位 {0} ms · 後 5 張中位 {1} ms'],
    run30T: ['目标：后 ≤ 前 × 1.2', '目標：後 ≤ 前 × 1.2'],
    eye: ['巨眼 8 格（含建模）', '巨眼 8 格（含建模）'],
    eyeV: ['合计 {0} ms · 最长一格 {1} ms', '合計 {0} ms · 最長一格 {1} ms'],
    eyeT: ['目标：合计 ≤ 80 ms，每格 ≤ 10 ms', '目標：合計 ≤ 80 ms，每格 ≤ 10 ms'],
    mem: ['内存（估算）', '記憶體（估算）'],
    memV: ['渲染器 {0} MB · 预烤 35 张 {1} MB · 峰值 {2} MB', '渲染器 {0} MB · 預烤 35 張 {1} MB · 峰值 {2} MB'],
    memT: ['目标：3D 图 ≤ 40 MB', '目標：3D 圖 ≤ 40 MB'],
    lost: ['环境丢失', '環境遺失'],
    lostNo: ['没有发生（切到后台 {0} 次）', '沒有發生（切到背景 {0} 次）'],
    lostYes: ['发生 {0} 次 · 重建 {1} ms · 已烤的图：{2}', '發生 {0} 次 · 重建 {1} ms · 已烤的圖：{2}'],
    kept: ['没变', '沒變'], changed: ['变了', '變了'],
    battle: ['假战斗', '假戰鬥'],
    battleV: ['{0} 帧 · 卡顿 {1} 次 · 最长 {2} ms · 平均每帧 {3} ms', '{0} 幀 · 卡頓 {1} 次 · 最長 {2} ms · 平均每幀 {3} ms'],
    battleT: ['目标：卡顿 0 次（超过 50 ms 算一次）', '目標：卡頓 0 次（超過 50 ms 算一次）'],
    skip: ['未量', '未量'],
    verdictOk: ['3D 可用：数字请对照灰字目标', '3D 可用：數字請對照灰字目標'],
    verdictFb: ['退回 2D 图示：{0}', '退回 2D 圖示：{0}'],
    r_file: ['本页是从本机档案打开的，3D 要从网址打开才量', '本頁是從本機檔案打開的，3D 要從網址打開才量'],
    r_nogl: ['此设备不支持 3D 绘图（第 2 代）', '此裝置不支援 3D 繪圖（第 2 代）'],
    r_import: ['3D 档案载入失败', '3D 檔案載入失敗'],
    r_error: ['量测途中出错', '量測途中出錯'],
    gameTitle: ['荣耀的传说', '榮耀的傳說'],
    mapTitle: ['地图', '地圖'],
  };
  const T = (k, ...a) => String((S[k] || [k, k])[LANG === 'hant' ? 1 : 0]).replace(/\{(\d)\}/g, (_, i) => (a[i] == null ? '—' : a[i]));

  // ---------- result ----------
  const dpr = window.devicePixelRatio || 1;
  let runs = null;
  try { runs = (+localStorage.getItem('probe3d2-runs') || 0) + 1; localStorage.setItem('probe3d2-runs', String(runs)); } catch (e) { runs = null; }
  const R = {
    probe: '3d2', kit: 'v1.4', path: 'A', lang: LANG, protocol: location.protocol, auto: AUTO, forceLost: FORCE_LOST,
    time: new Date().toISOString(), ua: navigator.userAgent, gpu: null, dpr, viewport: [window.innerWidth, window.innerHeight],
    standalone: !!(navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches)),
    runs, threeRevision: null, importMs: null, longTaskSource: null,
    fallback: false, reason: null, errors: [], done: false, tasks: [],
    items: {
      open: { firstOpen: runs == null ? null : runs === 1, rendererMs: null, envMs: null, programMs: [], totalMs: null, maxTaskMs: null },
      parallel: { khr: null, maxCompileTaskMs: null },
      upload: { envMs: null, texMs: [] },
      firstBake: { ms: null, programsBefore: null, programsAfter: null, queenBuildMs: null },
      memory: { rendererMB: null, prebakeMB: null, peakMB: null, estimate: true },
      lost: { happened: false, rebuildMs: null, count: 0, spritesKept: null, backgroundReturns: 0 },
      battle: { longTasks: null, maxTaskMs: null, frames: null },
      bake: { eliteMedianMs: null, eliteMaxMs: null, run30First5Ms: null, run30Last5Ms: null, run30Count: null, eye8TotalMs: null, eye8MaxTaskMs: null },
    },
  };
  const I = R.items;
  window.addEventListener('error', (e) => { R.errors.push('error: ' + (e && e.message)); });
  window.addEventListener('unhandledrejection', (e) => { R.errors.push('rejection: ' + (e && e.reason && e.reason.message || e.reason)); });

  // ---------- long tasks ----------
  const LT = [];
  try {
    if (window.PerformanceObserver && (PerformanceObserver.supportedEntryTypes || []).indexOf('longtask') >= 0) {
      new PerformanceObserver((list) => { for (const e of list.getEntries()) LT.push([e.startTime, e.duration]); }).observe({ type: 'longtask', buffered: true });
      R.longTaskSource = 'observer';
    } else R.longTaskSource = 'frames';
  } catch (e) { R.longTaskSource = 'frames'; }
  const longIn = (t0, t1) => LT.filter(([s]) => s >= t0 && s < t1).map(([, d]) => d);

  // ---------- page ----------
  const $ = (id) => document.getElementById(id);
  document.documentElement.lang = LANG === 'hant' ? 'zh-Hant-TW' : 'zh-CN';
  if (LANG === 'hant') document.body.style.fontFamily = '"PingFang TC","Microsoft JhengHei","Noto Sans TC","PingFang SC",sans-serif';
  document.title = T('title');
  for (const el of document.querySelectorAll('[data-k]')) el.textContent = T(el.getAttribute('data-k'));
  const ROWS = ['env', 'open', 'prog', 'cold', 'first', 'queen', 'elite', 'run30', 'eye', 'mem', 'lost', 'battle'];
  const rowEl = {};
  for (const k of ROWS) {
    const d = document.createElement('div');
    d.className = 'row';
    d.innerHTML = '<span class="k"></span>：<span class="v"></span> <span class="t"></span>';
    d.children[0].textContent = T(k);
    d.children[1].textContent = '…';
    $('rows').appendChild(d);
    rowEl[k] = d;
  }
  function setRow(k, v, target, ok) {
    const d = rowEl[k];
    d.children[1].textContent = v;
    d.children[1].className = 'v' + (ok === true ? ' ok' : ok === false ? ' bad' : '');
    d.children[2].textContent = target || '';
  }
  const status = (s) => { $('status').textContent = s; };
  setRow('env', T('envV', r2(dpr), window.innerWidth, window.innerHeight, R.standalone ? T('yes') : T('no'), runs == null ? T('unknown') : runs));
  function showLost() {
    const L = I.lost;
    if (!L.happened) setRow('lost', T('lostNo', L.backgroundReturns));
    else setRow('lost', T('lostYes', L.count, r1(L.rebuildMs), L.spritesKept == null ? T('unknown') : L.spritesKept ? T('kept') : T('changed')), '', L.spritesKept !== false);
  }
  function showResult() {
    const txt = JSON.stringify(R);
    $('json').value = txt;
    return txt;
  }
  $('again').addEventListener('click', () => location.reload());
  $('copy').addEventListener('click', async () => {
    const ta = $('json');
    let ok = false;
    try { if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(ta.value); ok = true; } } catch (e) { ok = false; }
    if (!ok) { try { ta.focus(); ta.select(); ta.setSelectionRange(0, ta.value.length); ok = document.execCommand('copy'); } catch (e) { ok = false; } }
    $('copied').textContent = ok ? T('copied') : T('copyHand');
  });

  // ---------- fake screens on one canvas ----------
  const scr = $('screen');
  const SW = Math.min(440, Math.max(280, Math.round(document.body.clientWidth || window.innerWidth - 24)));
  const SH = Math.round(SW * 1.1);
  scr.width = Math.round(SW * dpr); scr.height = Math.round(SH * dpr);
  scr.style.height = SH + 'px';
  const sx = scr.getContext('2d');
  function screenBg() { sx.setTransform(dpr, 0, 0, dpr, 0, 0); sx.fillStyle = '#07051a'; sx.fillRect(0, 0, SW, SH); }
  function drawTitle() {
    screenBg();
    sx.fillStyle = '#5ff0ff'; sx.font = 'bold 30px sans-serif'; sx.textAlign = 'center';
    sx.fillText(T('gameTitle'), SW / 2, SH * 0.42);
    sx.strokeStyle = 'rgba(255,225,74,0.6)'; sx.lineWidth = 2; sx.strokeRect(SW * 0.3, SH * 0.6, SW * 0.4, 44);
  }
  function drawMap(done, total) {
    screenBg();
    sx.fillStyle = '#9aa0d8'; sx.font = 'bold 20px sans-serif'; sx.textAlign = 'center'; sx.fillText(T('mapTitle'), SW / 2, 30);
    for (let r = 0; r < 6; r++) for (let c = 0; c < 3; c++) {
      const x = SW * (0.25 + c * 0.25), y = SH * (0.85 - r * 0.13);
      sx.beginPath(); sx.arc(x, y, 9, 0, Math.PI * 2); sx.fillStyle = (r * 3 + c) / 18 < done / total ? '#4dff88' : '#2a2f5a'; sx.fill();
    }
  }

  // ---------- tasks ----------
  // one task each: the scheduler yields between steps with a MessageChannel message (no 4 ms timer clamp)
  const mc = new MessageChannel(), waiting = [];
  mc.port1.onmessage = () => { const f = waiting.shift(); if (f) f(); };
  const nextTask = () => new Promise((res) => { waiting.push(res); mc.port2.postMessage(0); });
  const frame = () => new Promise((res) => requestAnimationFrame(res));
  const sleep = (ms) => new Promise((res) => setTimeout(res, ms));
  async function task(name, fn) {
    await nextTask();
    if (lostNow) throw new LostError();
    const t0 = now(), v = fn(), ms = now() - t0;
    R.tasks.push([name, r2(ms)]);
    return [v, ms];
  }
  class LostError extends Error { constructor() { super('context lost'); } }

  // ---------- kit ----------
  const KIT = new URL('src/render3d/', document.baseURI).href;
  let K = null, envData = null, lostNow = false, maxS = 0;
  const MODS = {};
  const PRE = ['grunt', 'bulwark', 'mote', 'dart', 'splitter', 'shard', 'volatile', 'sniper', 'mender', 'brood', 'carapace', 'hive_queen', 'juggernaut', 'prism_mage'];
  const optOf = (m) => ({ tier: m.tier, size: m.size, fit: m.fit, px: m.px });
  const held = new Map(); // id -> [canvas]
  let heldBytes = 0, peakBytes = 0;
  function hold(id, c) { if (!held.has(id)) held.set(id, []); held.get(id).push(c); heldBytes += c.width * c.height * 4; }
  function drop(c) { c.width = c.height = 0; }
  // estimate of what the kit puts on the GPU / in canvases: drawing buffer (MAX^2 x 4), textures (texStats), glow render targets for the
  // largest sprite S (MSAA 4x HalfFloat colour + depth, resolve, half-size mask + depth, 1/4 1/8 1/16 levels)
  function rendererBytes() {
    const c = K.renderer().domElement, s = maxS;
    const rt = s * s * 8 + s * s * 8 * 4 + s * s * 4 * 4 + (s / 2) * (s / 2) * 12 + ((s / 4) ** 2 + (s / 8) ** 2 + (s / 16) ** 2) * 8;
    return c.width * c.height * 4 + K.texStats().bytes + rt;
  }
  function notePeak() { if (K) peakBytes = Math.max(peakBytes, rendererBytes() + heldBytes); }
  function watchLoss() {
    const cv = K.renderer().domElement;
    cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); lostNow = true; I.lost.happened = true; I.lost.count++; showLost(); });
  }

  // a .. c of the cold start (title screen): renderer, env upload, 3 textures, 6 programs
  async function openKit(rec) {
    const t0 = now(), times = [];
    const [, rMs] = await task('initRenderer', () => K.initRenderer()); times.push(rMs);
    watchLoss();
    const tf = now();
    if (!envData) { envData = await K.fetchEnv(KIT); if (rec) R.fetchEnvMs = r1(now() - tf); }
    const [, eMs] = await task('uploadEnv', () => K.uploadEnv(envData)); times.push(eMs);
    const tex = [];
    for (let i = 0; i < 3; i++) { const [, ms] = await task('makeTexture' + i, () => K.makeTexture(i)); tex.push(ms); times.push(ms); }
    const prog = [];
    for (let i = 0; i < 6; i++) { const [, ms] = await task('compileProgram' + i, () => K.compileProgram(i)); prog.push(ms); times.push(ms); }
    const total = now() - t0;
    if (rec) {
      I.open.rendererMs = r1(rMs); I.open.envMs = r1(eMs); I.open.programMs = prog.map(r1); I.open.totalMs = r1(total);
      const lt = longIn(t0, now());
      I.open.maxTaskMs = r1(Math.max(...times, ...lt));
      I.upload.envMs = r1(eMs); I.upload.texMs = tex.map(r1);
      I.parallel.maxCompileTaskMs = r1(Math.max(...prog));
      try { I.parallel.khr = !!K.renderer().getContext().getExtension('KHR_parallel_shader_compile'); } catch (e) { I.parallel.khr = false; }
      setRow('open', T('openV', r1(rMs), r1(eMs), R.fetchEnvMs, tex.map(r1).join(' / ')));
      setRow('prog', T('progV', prog.map(r1).join(' / '), I.parallel.khr ? T('have') : T('none')), '', Math.max(...prog) <= 120);
      setRow('cold', T('coldV', r1(total), I.open.maxTaskMs), T('coldT'), I.open.maxTaskMs <= (I.open.firstOpen ? 250 : 120));
    }
    return total;
  }
  // after a lost context: drop everything, the split init again, then the 6 programs (models are built again by whoever needs them)
  async function rebuild() {
    const t0 = now();
    K.reset(); lostNow = false;
    await openKit(false);
    I.lost.rebuildMs = r1(now() - t0);
    showLost();
  }
  async function guarded(fn) {
    for (let tries = 0; ; tries++) {
      try { return await fn(); } catch (e) { if (!(e instanceof LostError) && !lostNow) throw e; if (tries >= 2) throw e; await rebuild(); }
    }
  }
  async function bakeStill(id, keep) {
    const mod = MODS[id], o = optOf(mod.meta);
    const [model] = await task('build ' + id, () => mod.build());
    const [b, ms] = await task('bake ' + id, () => K.bake(model, o));
    maxS = Math.max(maxS, o.px);
    if (keep) hold(id, b.sprite); else drop(b.sprite);
    return ms;
  }
  // animated: one frame per task (bakeFramesIter; the first next() builds), the final step (box check) its own task
  async function bakeAnim(id, keep) {
    const mod = MODS[id], o = optOf(mod.meta), it = K.bakeFramesIter(mod.build, mod.meta.frames.n, o), steps = [];
    for (;;) {
      const [r, ms] = await task('frame ' + id, () => it.next());
      steps.push(ms);
      if (r.done) break;
      if (keep) hold(id, r.value.sprite); else drop(r.value.sprite);
    }
    maxS = Math.max(maxS, o.px);
    return steps;
  }

  // ---------- screens ----------
  async function titleScreen() {
    status(T('sTitle'));
    drawTitle();
    await frame();
    const ti = now();
    K = await import(KIT + 'style-frozen.js');
    R.importMs = r1(now() - ti);
    R.threeRevision = String(K.THREE && K.THREE.REVISION);
    for (const id of PRE.concat(['neon_eye'])) MODS[id] = await import(KIT + 'models/' + id + '.js');
    await openKit(true);
    try { const gl = K.renderer().getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); R.gpu = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); } catch (e) { /* ignore */ }
    I.memory.rendererMB = MB(rendererBytes());
    // d: the first bake after the warm-up must compile nothing
    I.firstBake.programsBefore = K.programs().total;
    const mo = MODS.mote, [model] = await task('build mote', () => mo.build());
    const [b, ms] = await task('first bake mote', () => K.bake(model, optOf(mo.meta)));
    drop(b.sprite);
    I.firstBake.ms = r1(ms);
    I.firstBake.programsAfter = K.programs().total;
    setRow('first', T('firstV', r1(ms), I.firstBake.programsBefore, I.firstBake.programsAfter), T('firstT'), I.firstBake.programsBefore === I.firstBake.programsAfter);
  }

  async function mapScreen() {
    status(T('sMap'));
    drawMap(0, 1);
    // queen build: its own task (the advisor's extra item)
    const [, qb] = await task('build hive_queen', () => MODS.hive_queen.build());
    I.firstBake.queenBuildMs = r1(qb);
    setRow('queen', r1(qb) + ' ms', T('queenT'), qb <= 120);
    // pre-bake: 14 normals + elites = 35 frames, kept for the battle
    const total = PRE.length;
    for (let i = 0; i < PRE.length; i++) {
      const id = PRE[i];
      await guarded(async () => { held.delete(id); if (MODS[id].meta.frames) await bakeAnim(id, true); else await bakeStill(id, true); });
      drawMap(i + 1, total);
    }
    heldBytes = 0; for (const list of held.values()) for (const c of list) heldBytes += c.width * c.height * 4;
    I.memory.prebakeMB = MB(heldBytes);
    notePeak();
    // ios-ab 1: one elite bake task (queen 385 px), median / max of 11, one task each, model built once
    const q = MODS.hive_queen, qo = optOf(q.meta), el = [];
    await guarded(async () => {
      el.length = 0;
      const [qm] = await task('build hive_queen', () => q.build());
      for (let i = 0; i < ELITE_REPS; i++) { const [b, ms] = await task('elite bake', () => K.bake(qm, qo)); el.push(ms); drop(b.sprite); }
    });
    I.bake.eliteMedianMs = r1(median(el)); I.bake.eliteMaxMs = r1(Math.max(...el));
    setRow('elite', T('eliteV', I.bake.eliteMedianMs, I.bake.eliteMaxMs), T('eliteT'), I.bake.eliteMedianMs <= 6 && I.bake.eliteMaxMs <= 10);
    // ios-ab 2: 30 bakes in a row, game schedule (one per task), no pixel read
    const run = [];
    await guarded(async () => {
      run.length = 0;
      const [qm] = await task('build hive_queen', () => q.build());
      for (let i = 0; i < RUN30; i++) { const [b, ms] = await task('run30 bake', () => K.bake(qm, qo)); run.push(ms); drop(b.sprite); }
    });
    I.bake.run30Count = run.length;
    I.bake.run30First5Ms = r1(median(run.slice(0, 5))); I.bake.run30Last5Ms = r1(median(run.slice(-5)));
    setRow('run30', T('run30V', I.bake.run30First5Ms, I.bake.run30Last5Ms), T('run30T'), I.bake.run30Last5Ms <= I.bake.run30First5Ms * 1.2);
    // ios-ab 3: 霓虹巨眼 8 frames incl. build, 8 tasks (+ the final check step), kept for the battle
    let eye = [];
    await guarded(async () => { held.delete('neon_eye'); eye = await bakeAnim('neon_eye', true); });
    heldBytes = 0; for (const list of held.values()) for (const c of list) heldBytes += c.width * c.height * 4;
    I.bake.eye8TotalMs = r1(eye.reduce((s, x) => s + x, 0)); I.bake.eye8MaxTaskMs = r1(Math.max(...eye));
    setRow('eye', T('eyeV', I.bake.eye8TotalMs, I.bake.eye8MaxTaskMs), T('eyeT'), I.bake.eye8TotalMs <= 80 && I.bake.eye8MaxTaskMs <= 10);
    notePeak();
    I.memory.peakMB = MB(peakBytes);
    setRow('mem', T('memV', I.memory.rendererMB, I.memory.prebakeMB, I.memory.peakMB), T('memT'), heldBytes / 1048576 <= 40);
  }

  // ?lost=1: lose the context on purpose, check the baked sprites stay, time the rebuild
  async function lostTest() {
    status(T('sLost'));
    const c = (held.get('mote') || [])[0], sum = () => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i++) h = (h * 31 + d[i]) | 0; return h; };
    // read twice first: in Chrome the first full read of a GPU-backed canvas can come back a few low-alpha bytes apart from later reads
    if (c) sum();
    const before = c ? sum() : null;
    const ext = K.renderer().getContext().getExtension('WEBGL_lose_context');
    if (!ext) return;
    ext.loseContext();
    for (let i = 0; i < 50 && !lostNow; i++) await sleep(20);
    if (lostNow) await rebuild();
    I.lost.spritesKept = c ? sum() === before : null;
    showLost();
  }

  // 35 cells, the baked sprites at about the game's size, animated ones at 8 frames a second; long tasks counted meanwhile
  async function battleScreen() {
    status(T('sBattle'));
    const ids = PRE.filter((id) => held.has(id));
    const cells = [];
    const top = SH * 0.22, cw = SW / 5, ch = (SH - top - 10) / 7;
    for (let r = 0; r < 7; r++) for (let c = 0; c < 5; c++) cells.push({ x: (c + 0.5) * cw, y: top + (r + 0.75) * ch, id: ids[(r * 5 + c) % ids.length], k: r + c });
    const boss = held.get('neon_eye') || [];
    const gaps = [], draws = [];
    const t0 = now();
    let last = null;
    await new Promise((done) => {
      (function tick(ts) {
        if (last != null) gaps.push(ts - last);
        last = ts;
        const d0 = now(), f = Math.floor((d0 - t0) / 125);
        screenBg();
        sx.fillStyle = '#0d0f33';
        for (const k of cells) sx.fillRect(k.x - cw * 0.45, k.y - ch * 0.2, cw * 0.9, ch * 0.4);
        for (const k of cells) {
          const list = held.get(k.id), img = list[(f + k.k) % list.length], w = cw * 1.15;
          sx.drawImage(img, k.x - w / 2, k.y - w * 0.8, w, w);
        }
        if (boss.length) { const w = SW * 0.42; sx.drawImage(boss[f % boss.length], SW / 2 - w / 2, top - w * 0.72, w, w); }
        draws.push(now() - d0);
        if (now() - t0 < BATTLE_MS) requestAnimationFrame(tick); else done();
      })(now());
    });
    const t1 = now();
    const g = gaps.slice(1), frameMs = 1000 / 60;
    let longs, maxTask;
    if (R.longTaskSource === 'observer') { await sleep(60); const lt = longIn(t0, t1); longs = lt.length; maxTask = lt.length ? Math.max(...lt) : 0; }
    else { const over = g.filter((x) => x > 50 + frameMs); longs = over.length; maxTask = g.length ? Math.max(0, Math.max(...g) - frameMs) : 0; }
    I.battle.longTasks = longs; I.battle.maxTaskMs = r1(maxTask); I.battle.frames = g.length;
    I.battle.avgFrameMs = r1(g.reduce((s, x) => s + x, 0) / Math.max(1, g.length));
    I.battle.maxFrameGapMs = r1(g.length ? Math.max(...g) : 0);
    I.battle.drawMs = r1(draws.reduce((s, x) => s + x, 0) / Math.max(1, draws.length));
    setRow('battle', T('battleV', g.length, longs, I.battle.maxTaskMs, I.battle.avgFrameMs), T('battleT'), longs === 0);
  }

  // ---------- run ----------
  function fallback(reason, err) {
    R.fallback = true;
    R.reason = reason;
    if (err) R.errors.push(reason + ': ' + (err && err.message || String(err)));
    const v = $('verdict');
    v.textContent = T('verdictFb', T('r_' + reason));
    v.className = 'verdict bad';
    scr.classList.add('hide'); // nothing to show without 3D
  }
  function finish() {
    R.done = true;
    for (const k of ROWS) if (rowEl[k].children[1].textContent === '…') setRow(k, T('skip'));
    if (!R.fallback) showLost();
    status(R.fallback ? T('doneFb') : T('done'));
    $('out').classList.remove('hide');
    const txt = showResult();
    try { console.log(txt); } catch (e) { /* ignore */ }
    if (AUTO) window.__probe = JSON.parse(txt);
  }
  // after the run: switching apps and back may lose the context; rebuild and update the result text (not the console line)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    I.lost.backgroundReturns++;
    if (R.done && !R.fallback && K) {
      (async () => { if (lostNow) { try { await rebuild(); } catch (e) { R.errors.push('rebuild: ' + (e && e.message)); } } showLost(); showResult(); })();
    } else if (!R.fallback) showLost();
  });

  async function run() {
    $('start').disabled = true;
    $('start').classList.add('hide');
    try {
      await titleScreen();
    } catch (e) {
      if (!K) return fallback('import', e);
      return fallback('error', e);
    }
    await mapScreen();
    if (FORCE_LOST) await lostTest();
    await battleScreen();
    const v = $('verdict');
    v.textContent = T('verdictOk');
    v.className = 'verdict ok';
  }
  function go() {
    run().catch((e) => { try { fallback('error', e); } catch (e2) { /* ignore */ } })
      .then(() => { try { finish(); } catch (e) { /* ignore */ } });
  }

  // a local file (anything not http / https): straight to 2D, no import(); no WebGL 2: the same
  if (location.protocol !== 'http:' && location.protocol !== 'https:') {
    fallback('file');
    $('start').classList.add('hide');
    finish();
  } else if (typeof WebGL2RenderingContext === 'undefined') {
    fallback('nogl');
    $('start').classList.add('hide');
    finish();
  } else if (AUTO) {
    go();
  } else {
    status(T('ready'));
    drawTitle();
    $('start').addEventListener('click', go, { once: true });
  }
})();
