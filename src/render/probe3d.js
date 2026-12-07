// 3D 探测页 (probe3d.html): stage 0 of the 3D board (docs/advisor/2026-12-07-3d.md §3 stage 2 numbers, §4.3-4.5).
// A plain script (not a module, not loaded by index.html). It lazy-loads the vendored Three.js with import(), ports
// 3 enemies from docs/design/3d/sketch-3d-models.html (mote / grunt / bulwark: dark metal body + EdgesGeometry glow
// lines + energy core, colour from G.Data.enemies[id].color), bakes them into 2D canvases with one shared offscreen
// WebGLRenderer and an orthographic camera tilted like the board camera, and measures:
//   - WebGL 2 present, import() ok, Three revision, import time
//   - cold start: renderer + compileAsync + first frame (and the longest main-thread stall meanwhile)
//   - hot bake: 8 frames per enemy (median of 5) and 1 static frame (median of 5)
//   - longest main-thread stall while baking 1 frame per requestAnimationFrame
//   - sprite memory (w x h x 4 x frames)
//   - 2D frame time with the sprites on all 35 cells for 5 s (mean and p95 of rAF intervals)
//   - background / foreground round trips and WebGL context losses (the renderer stays alive for this)
// Failure injection (?fail=): 404 (import a missing file), nogl (getContext('webgl2') -> null), lost
// (WEBGL_lose_context in the middle of the bake), nothree (import ok, module treated as undefined). Every failure
// ends in "退回 2D 图示" with no uncaught error. ?auto=1 puts the result in window.__probe; the result is always
// logged once as one JSON line ({"probe":"3d",...}). Page text is 简体 / 繁體 only (?lang=, the game's saved
// setting in localStorage 'neon-settings-v1', else the system language - same order as src/ui/i18n.js).
(function () {
  'use strict';
  const Q = new URLSearchParams(location.search);
  const FAIL = Q.get('fail') || '';
  const AUTO = Q.get('auto') === '1';
  const IDS = ['mote', 'grunt', 'bulwark'];
  const FRAMES = 8, REPS = 5, FPS_MS = 5000;
  // camera / sprite size (decisions.md 3D section: tilt 53-55 deg, bake pixel ratio capped at dpr 2 equivalent)
  const TILT = 54;                       // deg below horizontal, fixed
  const VIEW_W = 440, LOGICAL_W = 390;   // the player's phone width (CSS px); the game's logical width
  const NEAR_EDGE = 370;                 // perspective board near edge, logical px (advisor R1)
  const BAKE_PR = 2;                     // sprite device px per CSS px
  const BOX_K = 1.3, STAND = 1.2, FOOT = 0.8; // sprite box = cell x 1.3 x size, height = width x 1.2, foot at 80 %
  const CS = 1.3, COLS = 5, ROWS = 7;    // board in sketch world units
  const SKETCH_D = Math.hypot(19.5, 17 - 2.3), LOOK_Z = 2.3; // sketch camera distance to its look-at point
  const GLOW_A = 0.32;                   // 2D halo instead of UnrealBloomPass (advisor 4.5)
  const now = () => performance.now();
  const frame = () => new Promise((res) => requestAnimationFrame(res));
  const r1 = (x) => (x == null || !isFinite(x) ? null : Math.round(x * 10) / 10);
  const median = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[(s.length - 1) >> 1] * 0.5 + s[s.length >> 1] * 0.5 : null; };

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
  const S = {
    title: ['3D 探测页', '3D 探測頁'],
    sub: ['荣耀的传说 · 3D 阶段 0 · 灰字是顾问定的桌机目标', '榮耀的傳說 · 3D 階段 0 · 灰字是顧問定的桌機目標'],
    running: ['测量中…约 15 秒，请停留在本页', '測量中…約 15 秒，請停留在本頁'],
    done: ['测量完成，请截图', '測量完成，請截圖'],
    env: ['环境', '環境'],
    envV: ['像素比 {0} · 视窗 {1}×{2} · 主屏幕模式：{3}', '像素比 {0} · 視窗 {1}×{2} · 主畫面模式：{3}'],
    yes: ['是', '是'], no: ['否', '否'],
    gl: ['3D 绘图（第 2 代）', '3D 繪圖（第 2 代）'],
    avail: ['可用', '可用'], unavail: ['不可用', '不可用'],
    imp: ['载入 3D 引擎', '載入 3D 引擎'],
    impOk: ['成功 {0} ms · 版本 {1}', '成功 {0} ms · 版本 {1}'],
    impFail: ['失败', '失敗'],
    skip: ['未测', '未測'],
    cold: ['冷启动', '冷啟動'],
    coldV: ['{0} ms（建立 {1} · 编译 {2} · 首张 {3}）', '{0} ms（建立 {1} · 編譯 {2} · 首張 {3}）'],
    coldStall: ['冷启动最长卡顿', '冷啟動最長卡頓'],
    hot: ['热烘焙 8 格（5 次中位数）', '熱烘焙 8 格（5 次中位數）'],
    hotSync: ['同上，等显卡画完', '同上，等顯示卡畫完'],
    static1: ['静态 1 张（5 次中位数）', '靜態 1 張（5 次中位數）'],
    stall: ['烘焙中最长卡顿', '烘焙中最長卡頓'],
    stallV: ['{0} ms（每帧 1 格，单格 ≤ {1}，平常 {2}）', '{0} ms（每幀 1 格，單格 ≤ {1}，平常 {2}）'],
    size: ['贴图尺寸', '貼圖尺寸'],
    sizeV: ['近排格宽 {0} px（{1} 宽、俯角 {2}°）× 2：{3}', '近排格寬 {0} px（{1} 寬、俯角 {2}°）× 2：{3}'],
    mem: ['贴图内存', '貼圖記憶體'],
    memV: ['3 种 × 8 格 = {0} MB', '3 種 × 8 格 = {0} MB'],
    fps: ['满场 35 格 5 秒', '滿場 35 格 5 秒'],
    fpsV: ['平均 {0} ms（{1} 帧/秒）· 95% {2} · 绘制 {3}', '平均 {0} ms（{1} 幀/秒）· 95% {2} · 繪製 {3}'],
    bg: ['切到后台再回来', '切到背景再回來'],
    bgV: ['{0} 次 · 3D 环境遗失 {1} 次', '{0} 次 · 3D 環境遺失 {1} 次'],
    tgt: ['目标', '目標'], desk: ['桌机', '桌機'], phone: ['手机', '手機'], single: ['单场', '單場'],
    verdictOk: ['结论：3D 可用', '結論：3D 可用'],
    verdictFb: ['结论：退回 2D 图示（{0}）', '結論：退回 2D 圖示（{0}）'],
    r_import: ['3D 引擎档案载入失败', '3D 引擎檔案載入失敗'],
    r_nogl: ['此设备不支持 3D 绘图（第 2 代）', '此裝置不支援 3D 繪圖（第 2 代）'],
    r_lost: ['烘焙途中 3D 环境遗失', '烘焙途中 3D 環境遺失'],
    r_nothree: ['3D 引擎载入后无法使用', '3D 引擎載入後無法使用'],
    r_timeout: ['3D 编译超时', '3D 編譯逾時'],
    r_error: ['3D 烘焙出错', '3D 烘焙出錯'],
    inject: ['模拟失败：{0}', '模擬失敗：{0}'],
    f_404: ['引擎档案不存在', '引擎檔案不存在'],
    f_nogl: ['无 3D 绘图', '無 3D 繪圖'],
    f_lost: ['中途遗失', '中途遺失'],
    f_nothree: ['引擎缺失', '引擎缺失'],
    preview: ['烘焙结果（各取第 1 格，游戏内大小）', '烘焙結果（各取第 1 格，遊戲內大小）'],
    previewFb: ['2D 图示（后备）', '2D 圖示（後備）'],
    board: ['满场测试画面（缩小 3 倍）', '滿場測試畫面（縮小 3 倍）'],
    again: ['重新测量', '重新測量'],
    n_mote: ['光点', '光點'], n_grunt: ['棱兵', '稜兵'], n_bulwark: ['盾卫', '盾衛'],
  };
  const T = (k, ...a) => String((S[k] || [k, k])[LANG === 'hant' ? 1 : 0]).replace(/\{(\d)\}/g, (_, i) => (a[i] == null ? '—' : a[i]));
  const NAME = (id) => (S['n_' + id] ? T('n_' + id) : ((G.Data.enemies[id] || {}).name || id));

  // ---------- result ----------
  const dpr = window.devicePixelRatio || 1;
  const R = {
    probe: '3d', lang: LANG, fail: FAIL || null, protocol: location.protocol, dpr,
    viewport: [window.innerWidth, window.innerHeight],
    standalone: !!(navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches)),
    ua: navigator.userAgent, gpu: null,
    webgl2: null, importOk: null, importMs: null, threeRevision: null, parallelCompile: null,
    cold: null, hot: {}, sprite: null, memMB: null, sched: null, fps: null, opaque: {},
    background: { returns: 0, lost: 0 },
    fallback: false, reason: null, errors: [], done: false,
  };
  window.addEventListener('error', (e) => { R.errors.push('error: ' + (e && e.message)); });
  window.addEventListener('unhandledrejection', (e) => { R.errors.push('rejection: ' + (e && e.reason && e.reason.message || e.reason)); });

  // ---------- page ----------
  const $ = (id) => document.getElementById(id);
  document.documentElement.lang = LANG === 'hant' ? 'zh-Hant-TW' : 'zh-CN';
  if (LANG === 'hant') document.body.style.fontFamily = '"PingFang TC","Microsoft JhengHei","Noto Sans TC","PingFang SC",sans-serif';
  document.title = T('title');
  $('title').textContent = T('title');
  $('sub').textContent = T('sub');
  $('again').textContent = T('again');
  $('again').addEventListener('click', () => location.reload());
  const ROWS_SPEC = ['env', 'gl', 'imp', 'cold', 'coldStall', 'hot', 'hotSync', 'static1', 'stall', 'size', 'mem', 'fps', 'bg'];
  const rowEl = {};
  for (const k of ROWS_SPEC) {
    const d = document.createElement('div');
    d.className = 'row';
    d.innerHTML = '<span class="k"></span>：<span class="v"></span> <span class="t"></span>';
    d.children[0].textContent = T(k);
    d.children[1].textContent = '…';
    $('rows').appendChild(d);
    rowEl[k] = d;
  }
  function setRow(k, v, target, cls) {
    const d = rowEl[k];
    d.children[1].textContent = v;
    d.children[1].className = 'v' + (cls ? ' ' + cls : '');
    d.children[2].textContent = target || '';
  }
  const passCls = (x, lim) => (x == null ? '' : x <= lim ? 'ok' : 'bad');
  function status(s) { $('status').textContent = s; }
  function showEnv() {
    setRow('env', T('envV', Math.round(dpr * 100) / 100, window.innerWidth, window.innerHeight, R.standalone ? T('yes') : T('no')));
  }
  function showBackground() { setRow('bg', T('bgV', R.background.returns, R.background.lost)); }
  showEnv();
  showBackground();
  if (FAIL) status(T('inject', T('f_' + FAIL)));

  // ---------- board camera (no Three needed: also shown when 3D is unavailable) ----------
  // Perspective camera like the sketch (0, 19.5, 17) -> (0, 0, 2.3) but tilted TILT deg; ground point (x, 0, z).
  const GEO = (function () {
    const t = TILT * Math.PI / 180, cy = SKETCH_D * Math.sin(t), cz = LOOK_Z + SKETCH_D * Math.cos(t);
    const depth = (z) => cy * Math.sin(t) + (cz - z) * Math.cos(t);
    const down = (z) => (cy * Math.cos(t) + (z - cz) * Math.sin(t)) / depth(z);  // screen y (down) per unit focal
    const nearZ = ROWS * CS / 2, rowZ = (r) => (r - 3) * CS;
    const nearEdgeCss = NEAR_EDGE * VIEW_W / LOGICAL_W;
    const cellCss = nearEdgeCss / COLS * depth(nearZ) / depth(rowZ(ROWS - 1));
    return { t, depth, down, nearZ, rowZ, nearEdgeCss, cellCss };
  })();
  const SIZE = {};
  for (const id of IDS) {
    const def = G.Data.enemies[id] || {};
    const W = Math.round(GEO.cellCss * BAKE_PR * BOX_K * (def.size || 1)), H = Math.round(W * STAND);
    SIZE[id] = { W, H, ax: W / 2, ay: Math.round(H * FOOT), k: GEO.cellCss * BAKE_PR / CS };
  }
  const memMB = IDS.reduce((s, id) => s + SIZE[id].W * SIZE[id].H * 4 * FRAMES, 0) / 1048576;
  R.sprite = { tilt: TILT, cellCss: r1(GEO.cellCss), bakePR: BAKE_PR, frames: FRAMES, sizes: {} };
  for (const id of IDS) R.sprite.sizes[id] = [SIZE[id].W, SIZE[id].H];
  R.memMB = Math.round(memMB * 100) / 100;
  setRow('size', T('sizeV', r1(GEO.cellCss), VIEW_W, TILT, IDS.map((id) => NAME(id) + ' ' + SIZE[id].W + '×' + SIZE[id].H).join('、')));
  setRow('mem', T('memV', R.memMB), '≤ 8（' + T('single') + ' ≤ 40）', passCls(R.memMB, 8));

  // ---------- models (ported from sketch-3d-models.html E.mote / grunt / bulwark) ----------
  function makeKit(THREE) {
    const mats = new Map();
    const geos = [];
    const C = (c, k = 1) => new THREE.Color(c).multiplyScalar(k);
    const mat = (key, make) => { let m = mats.get(key); if (!m) { m = make(); mats.set(key, m); } return m; };
    // materials are cached (keeps their shader programs alive between bakes); geometries are per bake
    const glow = (c, k0 = 1.6, k = k0 * 0.5) => mat('glow' + c + k, () => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: k, roughness: 0.35, metalness: 0.1 }));
    const body = (c, dark = 0.22) => mat('body' + c + dark, () => new THREE.MeshStandardMaterial({ color: C(c, dark), roughness: 0.28, metalness: 0.75, flatShading: true }));
    const glass = (c) => mat('glass' + c, () => new THREE.MeshStandardMaterial({ color: C(c, 0.5), emissive: c, emissiveIntensity: 0.35, roughness: 0.1, metalness: 0.3, transparent: true, opacity: 0.78, flatShading: true }));
    const shell = (c) => mat('shell' + c, () => new THREE.MeshStandardMaterial({ color: C(c, 0.45), emissive: c, emissiveIntensity: 0.4, metalness: 0.7, roughness: 0.25, side: THREE.DoubleSide }));
    const line = (c, k) => mat('line' + c + k, () => new THREE.LineBasicMaterial({ color: C(c, k) }));
    const G_ = (g) => { geos.push(g); return g; };
    function M(geo, m, p = [0, 0, 0], rot = [0, 0, 0], sc = [1, 1, 1]) {
      const o = new THREE.Mesh(G_(geo), m); o.position.set(...p); o.rotation.set(...rot); o.scale.set(...sc); return o;
    }
    function edges(mesh, c, k = 1.8) {
      const e = new THREE.LineSegments(G_(new THREE.EdgesGeometry(mesh.geometry, 20)), line(c, k));
      e.position.copy(mesh.position); e.rotation.copy(mesh.rotation); e.scale.copy(mesh.scale); return e;
    }
    function withEdges(g, m, c, k) { g.add(m); g.add(edges(m, c, k)); return m; }
    const TAU = Math.PI * 2;
    const Y0 = 0.62; // the sketch floats these three 0.62 above the cell
    const MODELS = {
      mote(c) {
        const g = new THREE.Group();
        withEdges(g, M(new THREE.IcosahedronGeometry(0.3, 1), glass(c)), c, 1.2);
        const core = M(new THREE.SphereGeometry(0.13, 16, 12), glow('#ffffff', 2.5)); g.add(core);
        g.add(M(new THREE.TorusGeometry(0.45, 0.025, 8, 48), glow(c, 2), [0, 0, 0], [1.25, 0.2, 0]));
        const sats = [];
        for (let i = 0; i < 3; i++) { const s = M(new THREE.SphereGeometry(0.05, 10, 8), glow('#e8ecff', 2.5)); g.add(s); sats.push(s); }
        // idle: satellites orbit 1/3 turn per loop (3 of them -> seamless), core breathes, body bobs
        return { g, anim(t) {
          for (let i = 0; i < 3; i++) { const a = i * 2.1 + t * TAU / 3; sats[i].position.set(Math.cos(a) * 0.45, Math.sin(a) * 0.45 * Math.cos(1.25) * 0.3, Math.sin(a) * 0.43); }
          core.scale.setScalar(1 + 0.08 * Math.sin(t * TAU));
          g.position.y = Y0 + 0.03 * Math.sin(t * TAU);
        } };
      },
      grunt(c) {
        const g = new THREE.Group();
        withEdges(g, M(new THREE.OctahedronGeometry(0.4, 0), body(c, 0.3), [0, 0.1, 0], [0, 0.6, 0], [1, 1.55, 1]), c, 2.2);
        for (const sx of [-1, 1]) withEdges(g, M(new THREE.TetrahedronGeometry(0.18), body(c, 0.4), [sx * 0.5, 0.15, 0], [0, 0, sx * 0.9], [0.6, 1.4, 0.6]), c, 2);
        const eye = M(new THREE.BoxGeometry(0.28, 0.05, 0.05), glow('#ffffff', 2.5), [0, 0.15, 0.33]); g.add(eye);
        return { g, anim(t) {
          g.rotation.y = 0.12 * Math.sin(t * TAU);
          g.position.y = Y0 + 0.04 * Math.sin(t * TAU);
          eye.scale.x = 1 + 0.12 * Math.sin(t * TAU * 2);
        } };
      },
      bulwark(c) {
        const g = new THREE.Group();
        withEdges(g, M(new THREE.BoxGeometry(0.6, 0.6, 0.5), body(c), [0, 0.05, -0.08]), c, 1.6);
        withEdges(g, M(new THREE.CylinderGeometry(0.62, 0.62, 0.72, 20, 1, true, -0.85, 1.7), shell(c), [0, 0.05, -0.35]), c, 2.2);
        const eye = M(new THREE.BoxGeometry(0.3, 0.06, 0.05), glow('#bfe0ff', 2.5), [0, 0.18, 0.3]); g.add(eye);
        return { g, anim(t) {
          g.rotation.y = 0.06 * Math.sin(t * TAU);
          g.position.y = Y0 + 0.02 * Math.sin(t * TAU);
          eye.scale.x = 1 + 0.1 * Math.sin(t * TAU);
        } };
      },
    };
    return {
      build(id) {
        const def = G.Data.enemies[id] || {};
        const start = geos.length;
        const m = MODELS[id](def.color || '#ffffff');
        m.geos = geos.splice(start);
        return m;
      },
      free(m) { for (const g of m.geos) g.dispose(); m.geos = []; },
      materials: mats,
    };
  }

  // ---------- baker: one shared offscreen WebGLRenderer ----------
  class LostError extends Error {}
  function makeBaker(THREE, canvas, gl) {
    const maxW = Math.max(...IDS.map((id) => SIZE[id].W)), maxH = Math.max(...IDS.map((id) => SIZE[id].H));
    const tA = now();
    const r = new THREE.WebGLRenderer({ canvas, context: gl, antialias: true, alpha: true, premultipliedAlpha: true });
    r.setPixelRatio(1);
    r.setSize(maxW, maxH, false);
    r.setClearColor(0x000000, 0);
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.9;
    const createMs = now() - tA;
    // lights as in the sketch (key light top-left, hemisphere, magenta fill behind); no shadows, no composer
    const scene = new THREE.Scene();
    scene.add(new THREE.HemisphereLight('#7a80ff', '#200a30', 0.9));
    const dl = new THREE.DirectionalLight('#ffffff', 2.2); dl.position.set(-6, 12, 5); scene.add(dl);
    const fill = new THREE.PointLight('#ff2bd6', 30, 14); fill.position.set(0, 3, -6); scene.add(fill);
    const kit = makeKit(THREE);
    // orthographic camera, TILT deg down, foot (ground under the model) at (W/2, FOOT x H) of the sprite
    function camFor(id) {
      const { W, H, ay, k } = SIZE[id];
      const cam = new THREE.OrthographicCamera(-W / 2 / k, W / 2 / k, ay / k, -(H - ay) / k, 0.1, 60);
      const t = GEO.t;
      cam.position.set(0, 20 * Math.sin(t), 20 * Math.cos(t));
      cam.lookAt(0, 0, 0);
      cam.updateProjectionMatrix();
      return cam;
    }
    const halo = document.createElement('canvas');
    const hx = halo.getContext('2d');
    function glowPass(x, W, H) {
      const w = Math.max(1, Math.round(W / 4)), h = Math.max(1, Math.round(H / 4));
      if (halo.width !== w || halo.height !== h) { halo.width = w; halo.height = h; } else hx.clearRect(0, 0, w, h);
      hx.imageSmoothingEnabled = true;
      hx.drawImage(x.canvas, 0, 0, w, h);
      x.save();
      x.globalCompositeOperation = 'lighter';
      x.globalAlpha = GLOW_A;
      x.imageSmoothingEnabled = true;
      x.drawImage(halo, 0, 0, W, H);
      x.restore();
    }
    const B = {
      r, scene, kit, createMs, gl, canvas, maxW, maxH,
      start(id, frames) {
        if (gl.isContextLost()) throw new LostError('lost');
        const m = kit.build(id);
        scene.add(m.g);
        return { id, frames, model: m, cam: camFor(id), out: [] };
      },
      // one frame: render into the top-left W x H of the shared canvas, copy into its own 2D canvas, add the halo
      step(job) {
        if (gl.isContextLost()) throw new LostError('lost');
        const { W, H } = SIZE[job.id];
        job.model.anim(job.out.length / FRAMES);
        r.setViewport(0, maxH - H, W, H);
        r.setScissor(0, maxH - H, W, H);
        r.setScissorTest(true);
        r.render(scene, job.cam);
        if (gl.isContextLost()) throw new LostError('lost');
        const cv = document.createElement('canvas');
        cv.width = W; cv.height = H;
        const x = cv.getContext('2d');
        x.drawImage(canvas, 0, 0, W, H, 0, 0, W, H);
        glowPass(x, W, H);
        job.out.push(cv);
        return job.out.length >= job.frames;
      },
      end(job) {
        if (job.model) { scene.remove(job.model.g); kit.free(job.model); job.model = null; }
        return job.out;
      },
      bakeSync(id, frames) {
        const job = B.start(id, frames);
        try { while (!B.step(job)) { /* next frame */ } } finally { B.end(job); }
        return job.out;
      },
    };
    return B;
  }
  const release = (list) => { for (const c of list || []) { c.width = 0; c.height = 0; } };

  // rAF interval watcher: the longest gap between two frames = the longest main-thread stall
  function watch() {
    const gaps = [];
    let last = null, on = true;
    (function tick(ts) { if (!on) return; if (last != null) gaps.push(ts - last); last = ts; requestAnimationFrame(tick); })(now());
    return { stop() { on = false; return { max: gaps.length ? Math.max(...gaps) : null, median: median(gaps), n: gaps.length }; } };
  }
  const withTimeout = (p, ms) => Promise.race([p, new Promise((res, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

  // ---------- 2D views ----------
  function fallbackIcon(x, id, cx, cy, s) {
    const def = G.Data.enemies[id] || {};
    x.save();
    x.fillStyle = def.color || '#fff';
    x.strokeStyle = '#ffffff';
    x.lineWidth = Math.max(1, s * 0.06);
    x.beginPath();
    if (def.shape === 'diamond') { x.moveTo(cx, cy - s); x.lineTo(cx + s * 0.7, cy); x.lineTo(cx, cy + s); x.lineTo(cx - s * 0.7, cy); x.closePath(); }
    else if (def.shape === 'square') x.rect(cx - s * 0.75, cy - s * 0.75, s * 1.5, s * 1.5);
    else x.arc(cx, cy, s * 0.8, 0, Math.PI * 2);
    x.fill(); x.stroke();
    x.restore();
  }
  // frame 0 of each enemy at game size (bake px / 2 CSS px), on a dark cell with the cyan pad ring of the sketch
  function drawPreview(sprites) {
    const cv = $('preview'), gap = 10 * BAKE_PR;
    const W = IDS.reduce((s, id) => s + SIZE[id].W, 0) + gap * (IDS.length + 1);
    const H = Math.max(...IDS.map((id) => SIZE[id].H)) + gap;
    cv.width = W; cv.height = H;
    cv.style.width = W / BAKE_PR + 'px'; cv.style.height = H / BAKE_PR + 'px';
    const x = cv.getContext('2d');
    x.fillStyle = '#0a0626'; x.fillRect(0, 0, W, H);
    let px = gap;
    for (const id of IDS) {
      const s = SIZE[id], fy = gap / 2 + s.ay + (H - gap - s.H);
      x.fillStyle = '#1a1f52'; x.strokeStyle = 'rgba(61,240,255,0.45)'; x.lineWidth = 2;
      x.beginPath(); x.rect(px + 4, fy - s.W * 0.28, s.W - 8, s.W * 0.56); x.fill(); x.stroke();
      x.strokeStyle = 'rgba(61,240,255,0.7)'; x.lineWidth = 3;
      x.beginPath(); x.ellipse(px + s.ax, fy, s.W * 0.27, s.W * 0.27 * Math.sin(GEO.t), 0, 0, Math.PI * 2); x.stroke();
      if (sprites && sprites[id]) x.drawImage(sprites[id][0], px, fy - s.ay);
      else fallbackIcon(x, id, px + s.ax, fy - s.H * 0.3, s.W * 0.22);
      px += s.W + gap;
    }
    $('cap1').textContent = sprites ? T('preview') : T('previewFb');
  }

  // 35 cells in perspective at the game's real size, sprites mixed, frames cycling at 10 fps; 5 s of rAF
  async function fpsTest(sprites) {
    const cv = $('board');
    const cssW = Math.min(window.innerWidth, 600);
    const near = NEAR_EDGE / LOGICAL_W * cssW;            // board near edge at the game's scale for this width
    const ratio = near / GEO.nearEdgeCss;                 // sprite scale vs the 440-wide bake
    const F = near / (COLS * CS / GEO.depth(GEO.nearZ));
    const yFar = F * GEO.down(-GEO.nearZ), yNear = F * GEO.down(GEO.nearZ);
    const top = Math.max(...IDS.map((id) => SIZE[id].ay)) / BAKE_PR * ratio * (GEO.depth(GEO.nearZ) / GEO.depth(-GEO.nearZ)) + 8;
    const cssH = Math.ceil(yNear - yFar + top + 10);
    const pr = dpr;
    cv.width = Math.round(cssW * pr); cv.height = Math.round(cssH * pr);
    cv.style.width = cssW + 'px'; cv.style.height = cssH + 'px';
    cv.className = 'live';
    const ox = cssW / 2, oy = top - yFar;
    const P = (x, z) => [ox + F * x / GEO.depth(z), oy + F * GEO.down(z)];
    // static layer: background, cells, pad rings
    const bg = document.createElement('canvas'); bg.width = cv.width; bg.height = cv.height;
    const b = bg.getContext('2d');
    b.scale(pr, pr);
    b.fillStyle = '#07051a'; b.fillRect(0, 0, cssW, cssH);
    const cells = [];
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const x0 = (c - 2.5) * CS + 0.05, x1 = (c - 1.5) * CS - 0.05, z0 = (r - 3.5) * CS + 0.05, z1 = (r - 2.5) * CS - 0.05;
      const q = [P(x0, z0), P(x1, z0), P(x1, z1), P(x0, z1)];
      b.fillStyle = r === ROWS - 1 ? '#4a1028' : (r + c) % 2 ? '#232a66' : '#1a1f52';
      b.strokeStyle = r === ROWS - 1 ? 'rgba(255,60,110,0.6)' : 'rgba(61,240,255,0.45)';
      b.lineWidth = 1;
      b.beginPath(); b.moveTo(...q[0]); for (let i = 1; i < 4; i++) b.lineTo(...q[i]); b.closePath(); b.fill(); b.stroke();
      const zc = (r - 3) * CS, [cx, cy] = P((c - 2) * CS, zc), s = F / GEO.depth(zc);
      b.strokeStyle = 'rgba(61,240,255,0.7)'; b.lineWidth = 1.5;
      b.beginPath(); b.ellipse(cx, cy, 0.46 * s, 0.46 * s * Math.sin(GEO.t), 0, 0, Math.PI * 2); b.stroke();
      cells.push({ c, r, cx, cy, s: ratio * GEO.depth(GEO.rowZ(ROWS - 1)) / GEO.depth(zc), id: IDS[(c + r * COLS) % 3] });
    }
    const x = cv.getContext('2d');
    const gaps = [], draws = [];
    const t0 = now();
    let last = null;
    await new Promise((done) => {
      (function tick(ts) {
        if (last != null) gaps.push(ts - last);
        last = ts;
        const d0 = now(), el = d0 - t0;
        x.setTransform(1, 0, 0, 1, 0, 0);
        x.drawImage(bg, 0, 0);
        x.setTransform(pr, 0, 0, pr, 0, 0);
        const f = Math.floor(el / 100);
        for (const k of cells) {
          const s = SIZE[k.id], img = sprites[k.id][(f + k.c + k.r) % sprites[k.id].length];
          const w = s.W / BAKE_PR * k.s, h = s.H / BAKE_PR * k.s;
          x.drawImage(img, k.cx - w / 2, k.cy - h * FOOT, w, h);
        }
        draws.push(now() - d0);
        if (el < FPS_MS) requestAnimationFrame(tick); else done();
      })(now());
    });
    cv.className = 'thumb';
    cv.style.width = Math.round(cssW / 3) + 'px'; cv.style.height = Math.round(cssH / 3) + 'px';
    $('cap2').textContent = T('board');
    const g = gaps.slice(1).sort((a, b2) => a - b2);  // first gap includes the setup above
    const avg = g.reduce((s, v) => s + v, 0) / Math.max(1, g.length);
    return { avgMs: r1(avg), p95Ms: r1(g[Math.min(g.length - 1, Math.floor(g.length * 0.95))]), fps: r1(1000 / avg),
      drawMs: r1(draws.reduce((s, v) => s + v, 0) / Math.max(1, draws.length)), frames: g.length, canvas: [cv.width, cv.height] };
  }

  // ---------- run ----------
  let baker = null;
  function fallback(reason, err) {
    R.fallback = true;
    R.reason = reason;
    if (err) R.errors.push(reason + ': ' + (err && err.message || String(err)));
    const v = $('verdict');
    v.textContent = T('verdictFb', T('r_' + reason));
    v.className = 'verdict bad';
    drawPreview(null);
  }
  function finish() {
    R.done = true;
    for (const k of ROWS_SPEC) if (rowEl[k].children[1].textContent === '…') setRow(k, T('skip'));
    status(FAIL ? T('inject', T('f_' + FAIL)) + ' · ' + T('done') : T('done'));
    try { console.log(JSON.stringify(R)); } catch (e) { /* ignore */ }
    if (AUTO) window.__probe = JSON.parse(JSON.stringify(R));
  }
  function trackBackground(canvas, gl) {
    let hidden = document.visibilityState === 'hidden';
    canvas.addEventListener('webglcontextlost', () => { R.background.lost++; showBackground(); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { hidden = true; return; }
      if (hidden) { hidden = false; R.background.returns++; if (gl && gl.isContextLost() && R.done) R.background.lostNow = true; showBackground(); }
    });
  }

  async function run() {
    status(FAIL ? T('inject', T('f_' + FAIL)) + ' · ' + T('running') : T('running'));
    if (FAIL === 'nogl') {
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type) {
        if (/webgl/i.test(String(type))) return null;
        return orig.apply(this, arguments);
      };
    }
    await frame();
    // 1. WebGL 2 (on the canvas the renderer will use: one context for the whole page)
    const canvas = document.createElement('canvas');
    let gl = null;
    try {
      gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: false, depth: true, stencil: false, powerPreference: 'default' });
    } catch (e) { gl = null; }
    R.webgl2 = !!gl;
    setRow('gl', gl ? T('avail') : T('unavail'), '', gl ? 'ok' : 'bad');
    if (gl) {
      try { const e = gl.getExtension('WEBGL_debug_renderer_info'); R.gpu = String(gl.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : gl.RENDERER)); } catch (e) { /* ignore */ }
      R.parallelCompile = !!gl.getExtension('KHR_parallel_shader_compile');
    }
    trackBackground(canvas, gl);
    // 2. import() of the vendored module (resolved against the page, so it works under any sub-path)
    const url = new URL(FAIL === '404' ? 'src/vendor/three.module.missing.js' : 'src/vendor/three.module.min.js', document.baseURI).href;
    let THREE = null;
    const ti = now();
    try {
      THREE = await import(url);
      R.importMs = r1(now() - ti);
      R.importOk = true;
    } catch (e) {
      R.importOk = false;
      R.errors.push('import: ' + (e && e.message || String(e)));
    }
    if (FAIL === 'nothree') THREE = undefined;
    if (THREE) R.threeRevision = String(THREE.REVISION);
    setRow('imp', R.importOk ? T('impOk', R.importMs, R.threeRevision || '—') : T('impFail'), R.importOk ? '≤ 120' : '', R.importOk ? '' : 'bad');
    if (!R.importOk) return fallback('import');
    if (!gl) return fallback('nogl');
    if (!THREE || typeof THREE.WebGLRenderer !== 'function') return fallback('nothree');

    // 3. cold start: renderer + compile every material variant of the three models + first frame
    let w = watch();
    const tc = now();
    baker = makeBaker(THREE, canvas, gl);
    const warm = IDS.map((id, i) => { const m = baker.kit.build(id); m.g.position.x = (i - 1) * 2; baker.scene.add(m.g); return m; });
    const camAll = new THREE.OrthographicCamera(-4, 4, 3, -3, 0.1, 60);
    camAll.position.set(0, 20 * Math.sin(GEO.t), 20 * Math.cos(GEO.t)); camAll.lookAt(0, 0, 0); camAll.updateProjectionMatrix();
    const tComp = now();
    try { await withTimeout(baker.r.compileAsync(baker.scene, camAll), 15000); }
    catch (e) { w.stop(); return fallback(gl.isContextLost() ? 'lost' : e.message === 'timeout' ? 'timeout' : 'error', e); }
    const compileMs = now() - tComp;
    for (const m of warm) { baker.scene.remove(m.g); baker.kit.free(m); }
    const tFirst = now();
    release(baker.bakeSync('mote', 1));
    const firstMs = now() - tFirst;
    const coldMs = now() - tc;
    await frame();
    const ws = w.stop();
    R.cold = { totalMs: r1(coldMs), createMs: r1(baker.createMs), compileMs: r1(compileMs), firstMs: r1(firstMs), maxStallMs: r1(ws.max) };
    setRow('cold', T('coldV', r1(coldMs), r1(baker.createMs), r1(compileMs), r1(firstMs)), '≤ 300');
    setRow('coldStall', r1(ws.max) + ' ms', '≤ 50', passCls(ws.max, 50));

    // 4. hot bake: 8 frames per enemy and 1 static frame, 5 times each (a frame apart), medians.
    // Main-thread time only: a GPU-backed 2D canvas may copy the WebGL frame without waiting for the GPU. The
    // "sync" variant reads 1 pixel of every frame afterwards, which waits until the GPU has really drawn them.
    const hot8 = {}, hot1 = {}, hotS = {};
    const px1 = (list) => { for (const c of list) c.getContext('2d').getImageData(0, 0, 1, 1); return list; };
    for (const id of IDS) {
      const a8 = [], a1 = [], aS = [];
      for (let i = 0; i < REPS; i++) {
        await frame();
        let t = now(); release(baker.bakeSync(id, FRAMES)); a8.push(now() - t);
        await frame();
        t = now(); release(px1(baker.bakeSync(id, FRAMES))); aS.push(now() - t);
        await frame();
        t = now(); release(baker.bakeSync(id, 1)); a1.push(now() - t);
      }
      hot8[id] = r1(median(a8)); hot1[id] = r1(median(a1)); hotS[id] = r1(median(aS));
      R.hot[id] = { median8: hot8[id], median8sync: hotS[id], median1: hot1[id], runs8: a8.map(r1), runs8sync: aS.map(r1), runs1: a1.map(r1) };
    }
    const worst8 = Math.max(...IDS.map((id) => hot8[id]));
    setRow('hot', IDS.map((id) => NAME(id) + ' ' + hot8[id]).join(' · ') + ' ms', '≤ 40，' + T('phone') + ' ≤ 150', passCls(worst8, 40));
    setRow('hotSync', IDS.map((id) => NAME(id) + ' ' + hotS[id]).join(' · ') + ' ms', '', passCls(Math.max(...IDS.map((id) => hotS[id])), 40));
    setRow('static1', IDS.map((id) => NAME(id) + ' ' + hot1[id]).join(' · ') + ' ms');

    // 5. scheduled bake: at most 1 frame per requestAnimationFrame, longest gap between frames
    const sprites = {}, slices = [], gaps = [];
    let lostErr = null;
    await new Promise((done) => {
      const queue = IDS.slice();
      let job = null, last = null, n = 0;
      (function tick(ts) {
        if (last != null) gaps.push(ts - last);
        last = ts;
        try {
          if (FAIL === 'lost' && n === 10) { const ext = gl.getExtension('WEBGL_lose_context'); if (ext) ext.loseContext(); }
          const t = now();
          if (!job) job = baker.start(queue.shift(), FRAMES);
          const full = baker.step(job);
          if (full) { sprites[job.id] = baker.end(job); job = null; }
          slices.push(now() - t);
          n++;
        } catch (e) {
          if (job) { try { baker.end(job); } catch (e2) { /* lost */ } release(job.out); }
          lostErr = e;
          return done();
        }
        if (job || queue.length) requestAnimationFrame(tick); else requestAnimationFrame(() => done());
      })(now());
    });
    const sched = { slices: slices.length, maxStallMs: r1(gaps.length ? Math.max(...gaps) : null), maxSliceMs: r1(slices.length ? Math.max(...slices) : null), baselineMs: r1(median(gaps)), framesBaked: {} };
    for (const id of IDS) sched.framesBaked[id] = sprites[id] ? sprites[id].length : 0;
    R.sched = sched;
    setRow('stall', T('stallV', sched.maxStallMs, sched.maxSliceMs, sched.baselineMs), '≤ 50', passCls(sched.maxStallMs, 50));
    if (lostErr) {
      for (const id of IDS) release(sprites[id]);
      return fallback(lostErr instanceof LostError || gl.isContextLost() ? 'lost' : 'error', lostErr);
    }
    drawPreview(sprites);
    const v = $('verdict');
    v.textContent = T('verdictOk');
    v.className = 'verdict ok';

    // 6. 2D frame time with the sprites on all 35 cells
    R.fps = await fpsTest(sprites);
    setRow('fps', T('fpsV', R.fps.avgMs, R.fps.fps, R.fps.p95Ms, R.fps.drawMs));
    // how much of each frame 0 is drawn (a blank bake would pass every timing). After the fps test: reading
    // pixels back can move a canvas off the GPU in Chromium, which would skew the fps numbers.
    for (const id of IDS) {
      const c = sprites[id][0], d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let on = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 8) on++;
      R.opaque[id] = Math.round(on / (c.width * c.height) * 1000) / 1000;
    }
    // the renderer stays alive so switching to another app and back shows whether the context survives
  }

  run().catch((e) => { try { fallback('error', e); } catch (e2) { /* ignore */ } })
    .then(() => { try { finish(); } catch (e) { /* ignore */ } });
})();
