// 3D integration commit 6 part A (docs/advisor/3d-integration.md section 2 commit 6; docs/design/3d-models/ios-ab-plan.md
// items 5-7): an in-game measurement mode for the player's iPhone (home-screen app), round 2. Render / UI only: never read
// by src/core, src/engine or src/data; no RULES_VERSION change.
//
// Opened by a hidden gesture: 5 quick taps on the version label (bottom right of the main menu, src/ui/menu.js). The
// panel (a DOM dialog like 导出存档) starts / stops the measuring, shows the numbers and copies one JSON line
// (「复制结果」, like probe3d2.html). Everything is kept in localStorage KEY, so it collects across fights and launches.
//
// While measuring (data.on), per battle frame (main.js calls frame(now, workMs) only when G.Measure3D.on is true - with
// it off the game pays one property read a frame and nothing else is installed):
//   - item 5  frame time: the main loop's JS ms (work) and the requestAnimationFrame interval (gap), into histograms per
//             fight mode: '3d' (a 3D fight), '2dab' (a fight that could have been 3D, played 2D on purpose: A / B - after
//             each 3D fight the next one is forced 2D through G.Model3D.force2D), '2d' (any other 2D fight); and the same
//             three for frames with >= 10 enemies on the board ('3d10' ...)
//   - item 6  long tasks during battle: PerformanceObserver('longtask') where supported (not Safari); else an rAF gap
//             > 50 ms + one frame (16.7 ms) counts as one (long.src says which). The largest few are listed (top)
//   - item 7  G.Model3D.bytes() (peak, peak in a boss fight, now) and G.EnemyArt.tintBytes() (peak); process kills: the
//             session state is stored ('visible' / 'fight' / 'hidden' on visibilitychange and pagehide); a launch that
//             finds 'visible' or 'fight' means the page died without being hidden: kills (killsInFight)
//   - launch -> ready: G.Model3D.stats().readyAt (ms since navigation) per launch, with the cold start ms, its longest
//             task (and its kind), whether the player touched the screen before ready, the first cold task's ms and the
//             last input's ms before ready (commit 6B)
//   - prebake: G.Model3D.stats().prebakes (each act plan's normal + elite models: frames, wall ms from its first bake
//             task to its last model cached, busy = the sum of those task ms, longest task)
//
// G.Measure3D: KEY, blank(), addFrame(bucket, workMs, gapMs), summary(bucket), onLaunch(data, hidden), report(data, env),
//              lines(report) (+ in the page: on, frame(now, workMs), start(), stop(), clear(), json(), openPanel())
(function () {
  const KEY = 'neon-measure3d-v1';
  const WB = 0.25, WN = 400;   // work histogram: 0.25 ms bins, 0..100 ms (+ the last bin holds everything above)
  const GB = 1, GN = 250;      // gap histogram: 1 ms bins, 0..250 ms
  const LONG = 50, FRAME = 1000 / 60;
  const MODES = ['3d', '2dab', '2d'];
  // 「测预烤」: the 14 normal + elite models = 35 frames (the desktop KIT_TIMING number of model3d-prebake.e2e)
  const NORMAL_ELITE = ['grunt', 'bulwark', 'mote', 'dart', 'splitter', 'shard', 'volatile', 'sniper', 'mender', 'brood', 'carapace', 'hive_queen', 'juggernaut', 'prism_mage'];
  const TOP = 12;

  const r1 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 10) / 10);
  const r2 = (v) => (v == null || !isFinite(v) ? null : Math.round(v * 100) / 100);
  function bucket() { return { n: 0, wSum: 0, wMax: 0, w: {}, gN: 0, gSum: 0, gMax: 0, g: {}, over50: 0 }; }
  function blank(now) {
    const b = {};
    for (const m of MODES) { b[m] = bucket(); b[m + '10'] = bucket(); }
    return {
      v: 1, on: false, started: now || 0, launches: 0, kills: 0, killsInFight: 0, hiddenRelaunch: 0,
      sess: { state: null, t: 0 },
      fights: { '3d': 0, '2dab': 0, '2d': 0 }, bossFights: { '3d': 0, '2dab': 0, '2d': 0 },
      b, long: { src: null, '3d': 0, '2dab': 0, '2d': 0, top: [] },
      mem: { peak: 0, bossPeak: 0, tintPeak: 0, last: 0 },
      launch: [], prebake: [], bake35: [],
    };
  }
  // one frame into a bucket (gap: null for the first frame of a fight / after the page was hidden)
  function addFrame(b, work, gap) {
    if (work != null && work >= 0) {
      b.n++; b.wSum += work; if (work > b.wMax) b.wMax = work;
      const i = Math.min(WN - 1, Math.floor(work / WB)); b.w[i] = (b.w[i] || 0) + 1;
    }
    if (gap != null && gap >= 0) {
      b.gN++; b.gSum += gap; if (gap > b.gMax) b.gMax = gap;
      const i = Math.min(GN - 1, Math.floor(gap / GB)); b.g[i] = (b.g[i] || 0) + 1;
      if (gap > LONG) b.over50++;
    }
  }
  // the q-quantile of a sparse histogram (upper edge of the bin it falls in)
  function quant(h, total, bin, q) {
    if (!total) return null;
    const need = Math.ceil(total * q);
    const keys = Object.keys(h).map(Number).sort((a, b) => a - b);
    let acc = 0;
    for (const k of keys) { acc += h[k]; if (acc >= need) return (k + 1) * bin; }
    return keys.length ? (keys[keys.length - 1] + 1) * bin : null;
  }
  function summary(b) {
    if (!b) return null;
    return {
      frames: b.n, workAvg: b.n ? r2(b.wSum / b.n) : null, workP95: r2(quant(b.w, b.n, WB, 0.95)), workMax: r1(b.wMax),
      gapAvg: b.gN ? r2(b.gSum / b.gN) : null, gapP95: r1(quant(b.g, b.gN, GB, 0.95)), gapMax: r1(b.gMax), over50: b.over50,
    };
  }
  const ratio = (a, b) => (a != null && b ? r2(a / b) : null);
  // a launch: counts a kill when the last stored session state is not 'hidden' (the page died while on screen)
  function onLaunch(d, hidden, now) {
    const prev = d.sess && d.sess.state;
    d.launches++;
    if (prev === 'fight') { d.kills++; d.killsInFight++; } else if (prev === 'visible') d.kills++;
    else if (prev === 'hidden') d.hiddenRelaunch++;
    d.sess = { state: hidden ? 'hidden' : 'visible', t: now || 0 };
    return d;
  }
  // the JSON object behind 「复制结果」 (env: what the page knows about itself)
  function report(d, env) {
    env = env || {};
    const frames = {};
    for (const k of Object.keys(d.b)) frames[k] = summary(d.b[k]);
    // 3D against its A / B 2D fights; when there are none yet, against the other 2D fights
    const base = frames['2dab'].frames ? '2dab' : '2d', base10 = frames['2dab10'].frames ? '2dab10' : '2d10';
    const MB = (v) => r2((v || 0) / 1048576);
    return Object.assign({ probe: 'game3d', v: 1 }, env, {
      since: d.started ? new Date(d.started).toISOString() : null, on: !!d.on,
      launches: d.launches, kills: d.kills, killsInFight: d.killsInFight, hiddenRelaunch: d.hiddenRelaunch,
      fights: Object.assign({}, d.fights), bossFights: Object.assign({}, d.bossFights),
      frames,
      vs: {
        base, avg: ratio(frames['3d'].workAvg, frames[base].workAvg), p95: ratio(frames['3d'].workP95, frames[base].workP95),
        gapAvg: ratio(frames['3d'].gapAvg, frames[base].gapAvg),
        base10, avg10: ratio(frames['3d10'].workAvg, frames[base10].workAvg), p95_10: ratio(frames['3d10'].workP95, frames[base10].workP95),
      },
      long: { src: d.long.src, '3d': d.long['3d'], '2dab': d.long['2dab'], '2d': d.long['2d'], top: d.long.top.slice() },
      mem: { peakMB: MB(d.mem.peak), bossPeakMB: MB(d.mem.bossPeak), tintPeakMB: MB(d.mem.tintPeak), lastMB: MB(d.mem.last) },
      launch: d.launch.slice(), prebake: d.prebake.slice(), bake35: (d.bake35 || []).slice(),
    });
  }
  // the panel's lines (Simplified; the dialog converts them for 繁) from report()
  function lines(R) {
    const f = R.frames, n = (v) => (v == null ? '-' : String(v)), x = (v) => (v == null ? '-' : '×' + v);
    const last = R.launch.length ? R.launch[R.launch.length - 1] : null, pb = R.prebake.length ? R.prebake[R.prebake.length - 1] : null;
    const b35 = R.bake35 && R.bake35.length ? R.bake35[R.bake35.length - 1] : null;
    const longN = R.long['3d'] + R.long['2dab'] + R.long['2d'];
    return [
      '量测：' + (R.on ? '进行中' : '已停止') + ' · 立体敌人：' + (R.flag ? '开' : '关') + ' · 画质：' + (R.gfx === 'low' ? '低' : '高'),
      '战斗 ' + (R.fights['3d'] + R.fights['2dab'] + R.fights['2d']) + ' 场：立体 ' + R.fights['3d'] + ' · 平面对照 ' + R.fights['2dab'] + ' · 其他平面 ' + R.fights['2d'],
      '每帧计算（立体）：平均 ' + n(f['3d'].workAvg) + ' ms · 95% ' + n(f['3d'].workP95) + ' ms',
      '每帧计算（平面）：平均 ' + n(f[R.vs.base].workAvg) + ' ms · 95% ' + n(f[R.vs.base].workP95) + ' ms',
      '立体对平面：平均 ' + x(R.vs.avg) + ' · 95% ' + x(R.vs.p95) + '（目标 ×1.10 / ×1.15 以内）',
      '10 只以上：平均 ' + x(R.vs.avg10) + ' · 95% ' + x(R.vs.p95_10) + ' · 帧间隔 立体 ' + n(f['3d10'].gapAvg) + ' / 平面 ' + n(f[R.vs.base10].gapAvg) + ' ms',
      '战斗中卡顿（超过 50 ms）：' + longN + ' 次 · 立体 ' + R.long['3d'] + ' 次（目标 0）',
      '立体内存：峰值 ' + R.mem.peakMB + ' MB · 首领战 ' + R.mem.bossPeakMB + ' MB',
      '启动到就绪：' + (last && last.readyMs != null ? last.readyMs + ' ms' : '-') + '（目标 5000 ms 以内）',
      '测预烤 35 格：' + (b35 ? b35.bakeMs + ' ms，其中计算 ' + b35.busyMs + ' ms' : '-') + '（目标 2500 ms 以内）',
      '地图上预烤 ' + (pb ? pb.frames : '-') + ' 格：' + (pb ? pb.wallMs + ' ms，其中计算 ' + pb.busyMs + ' ms' : '-'),
      '被系统关闭重开：' + R.kills + ' 次（启动 ' + R.launches + ' 次，目标 0）',
    ];
  }

  const api = { KEY, MODES, LONG, NORMAL_ELITE, blank, addFrame, summary, quant, onLaunch, report, lines };
  const browser = typeof document !== 'undefined' && typeof window !== 'undefined' && typeof localStorage !== 'undefined';
  if (!browser) { G.Measure3D = api; return; }

  // ---------- in the page ----------
  function load() { try { const d = JSON.parse(localStorage.getItem(KEY) || 'null'); return d && d.v === 1 && d.b ? d : null; } catch (e) { return null; } }
  let data = load();
  function save() { try { if (data) localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) { /* storage full / blocked */ } }
  const M3 = () => G.Model3D || null;
  const safe = (f, d) => { try { return f(); } catch (e) { return d; } };
  let installed = false, obs = null, cur = null, lastNow = null, frameNo = 0, launchRec = null, prebakeSynced = 0;

  function setSess(state) { if (!data || !data.on) return; data.sess = { state, t: Date.now() }; save(); }
  function onVis() {
    lastNow = null; // the gap across a hidden spell is not a frame
    if (document.hidden) { setSess('hidden'); } else setSess(cur ? 'fight' : 'visible');
  }
  function onHide() { setSess('hidden'); }
  function onPointer() { if (launchRec && launchRec.readyMs == null) launchRec.input = true; }
  function longEntry(ms, src) {
    if (!cur || !data) return;
    data.long[cur.mode]++;
    const top = data.long.top;
    top.push({ m: cur.mode, ms: r1(ms), f: cur.no, t: r1((performance.now() - cur.t0) / 1000), src });
    top.sort((a, b) => b.ms - a.ms);
    if (top.length > TOP) top.length = TOP;
  }
  function install() {
    if (installed) return;
    installed = true;
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', onHide);
    window.addEventListener('pointerdown', onPointer, { capture: true, passive: true });
    data.long.src = 'frames';
    try {
      if (window.PerformanceObserver && (PerformanceObserver.supportedEntryTypes || []).indexOf('longtask') >= 0) {
        obs = new PerformanceObserver((list) => { for (const e of list.getEntries()) if (e.duration > LONG) longEntry(e.duration, 'observer'); });
        obs.observe({ type: 'longtask' });
        data.long.src = 'observer';
      }
    } catch (e) { obs = null; data.long.src = 'frames'; }
  }
  function uninstall() {
    if (!installed) return;
    installed = false;
    document.removeEventListener('visibilitychange', onVis);
    window.removeEventListener('pagehide', onHide);
    window.removeEventListener('pointerdown', onPointer, { capture: true });
    if (obs) { safe(() => obs.disconnect()); obs = null; }
    cur = null; lastNow = null;
    const m = M3(); if (m) m.force2D = false;
  }
  // launch -> ready (once per launch) and the act plan bakes, from G.Model3D.stats()
  function syncModel() {
    const m = M3();
    if (!m || !m.stats || !data) return;
    const s = safe(() => m.stats(), null);
    if (!s) return;
    if (launchRec && launchRec.readyMs == null && s.readyAt != null && m.state === 'ready') {
      launchRec.readyMs = Math.round(s.readyAt);
      launchRec.coldMs = r1(s.coldMs);
      const pre = (s.tasks || []).filter((t) => t.t == null || t.t <= s.readyAt), top = pre.reduce((a, t) => (!a || t.ms > a.ms ? t : a), null);
      launchRec.maxTaskMs = r1(top ? top.ms : 0);
      // commit 6B: where the launch went - the first cold task, the last input before ready, the longest task's kind
      launchRec.maxKind = top ? top.kind : null;
      launchRec.firstMs = s.coldAt != null ? Math.round(s.coldAt) : null;
      launchRec.inputMs = s.inputAt != null && s.inputAt <= s.readyAt ? Math.round(s.inputAt) : null;
      launchRec.async = s.asyncCompile;
      data.launch.push(launchRec);
      if (data.launch.length > 10) data.launch.shift();
      save();
    }
    const pbs = s.prebakes || [];
    if (pbs.length > prebakeSynced) {
      for (let i = prebakeSynced; i < pbs.length; i++) {
        const p = pbs[i];
        data.prebake.push({ launch: data.launches, act: p.act, files: p.files, frames: p.frames, wallMs: Math.round(p.wallMs), busyMs: Math.round(p.busyMs), maxMs: r1(p.maxMs), missing: p.missing });
      }
      prebakeSynced = pbs.length;
      if (data.prebake.length > 10) data.prebake.splice(0, data.prebake.length - 10);
      save();
    }
  }
  function sampleMem(boss) {
    const m = M3();
    const b = m && m.bytes ? safe(() => m.bytes(), 0) : 0, tb = G.EnemyArt && G.EnemyArt.tintBytes ? safe(() => G.EnemyArt.tintBytes(), 0) : 0;
    data.mem.last = b;
    if (b > data.mem.peak) data.mem.peak = b;
    if (boss && b > data.mem.bossPeak) data.mem.bossPeak = b;
    if (tb > data.mem.tintPeak) data.mem.tintPeak = tb;
  }
  function modeNow() {
    const m = M3();
    if (!m || !m.fightMode) return '2d';
    if (m.fightMode() === '3d') return '3d';
    return m.forced ? '2dab' : '2d';
  }
  function startFight(cs, now) {
    syncModel();
    cur = { cs, t0: now, no: data.fights['3d'] + data.fights['2dab'] + data.fights['2d'] + 1, boss: !!(cs.bossTune && cs.bossTune.id), mode: modeNow() };
    lastNow = null;
    sampleMem(cur.boss);
    setSess('fight');
  }
  function endFight() {
    const c = cur;
    cur = null;
    if (!c || !data) return;
    data.fights[c.mode]++;
    if (c.boss) data.bossFights[c.mode]++;
    // A / B: after a 3D fight the next fight that could be 3D is played 2D, then 3D again
    const m = M3();
    if (m) { if (c.mode === '3d') m.force2D = true; else if (c.mode === '2dab') m.force2D = false; }
    sampleMem(c.boss);
    syncModel();
    setSess(document.hidden ? 'hidden' : 'visible');
  }
  // main.js, every frame while on: (now = the rAF time, work = this frame's JS ms so far)
  function frame(now, work) {
    if (!data || !data.on) return;
    frameNo++;
    const scr = G.Screens ? G.Screens.currentName : null;
    const cs = scr === 'battle' && G.BattleUI && G.BattleUI.state ? G.BattleUI.state.cs : null;
    if (cs !== (cur && cur.cs)) { if (cur) endFight(); if (cs) startFight(cs, now); }
    if (!cs) { if (frameNo % 30 === 0) syncModel(); lastNow = now; return; }
    const gap = lastNow == null ? null : now - lastNow;
    lastNow = now;
    cur.mode = modeNow(); // decided in battle.js boxFirst at the fight's start; read until then
    const b = data.b[cur.mode];
    addFrame(b, work, gap);
    const many = cs.board && G.Board && G.Board.count ? G.Board.count(cs.board) >= 10 : false;
    if (many) addFrame(data.b[cur.mode + '10'], work, gap);
    if (gap != null && data.long.src !== 'observer' && gap > LONG + FRAME) longEntry(gap, 'frames');
    if (frameNo % 30 === 0) sampleMem(cur.boss);
  }
  function env() {
    const m = M3();
    let standalone = false;
    try { standalone = navigator.standalone === true || !!(window.matchMedia && matchMedia('(display-mode: standalone)').matches); } catch (e) { /* ignore */ }
    return {
      ver: G.VERSION, time: new Date().toISOString(), ua: navigator.userAgent, dpr: window.devicePixelRatio || 1,
      viewport: [window.innerWidth, window.innerHeight], standalone,
      gfx: G.Gfx ? G.Gfx.mode : null, flag: !!(m && m.flagged && m.flagged()), state: m ? m.state : null, failWhy: m && m.stats ? safe(() => m.stats().failWhy, null) : null,
    };
  }
  // on: a plain property (main.js reads it every frame), kept equal to !!(data && data.on) by start / stop / clear
  const Measure = Object.assign({ on: false }, api, {
    frame,
    data: () => data,
    report() { return report(data || blank(Date.now()), env()); },
    json() { return JSON.stringify(Measure.report()); },
    // a fresh measurement from now (the old numbers are dropped)
    start() {
      uninstall();
      data = blank(Date.now());
      data.on = true;
      data.launches = 1;
      data.sess = { state: document.hidden ? 'hidden' : 'visible', t: Date.now() };
      prebakeSynced = 0; frameNo = 0;
      launchRec = { at: Date.now(), readyMs: null, coldMs: null, maxTaskMs: null, async: null, input: true }; // this launch: already touched
      install();
      syncModel();
      save();
      Measure.on = true;
    },
    stop() {
      if (!data) return;
      if (cur) endFight();
      data.on = false;
      Measure.on = false;
      uninstall();
      save();
    },
    clear() { uninstall(); data = null; Measure.on = false; try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } },
    // 「测预烤」 on the title, as model3d-prebake.e2e's KIT_TIMING does on the desktop: every 3D frame and the renderer
    // released, the cold start again (warm shader cache), then the 14 normal + elite models (35 frames) from prebake() to
    // all of them baked (wall), the sum of their build / frame task ms (busy), the longest task. The act plan is held
    // meanwhile (G.Model3D.holdPlan). Resolves { ok, ... } or { ok: false, why: 'off' | 'screen' | 'stopped' | 'timeout' }
    bake35() {
      const m = M3();
      if (!m || !m.flagged || !m.flagged() || !(G.Gfx && G.Gfx.high) || /^(off|file|failed)$/.test(m.state)) return Promise.resolve({ ok: false, why: 'off' });
      if (!G.Screens || G.Screens.currentName !== 'menu') return Promise.resolve({ ok: false, why: 'screen' });
      const f2 = m.force2D;
      m.force2D = false;
      m.holdPlan = true;
      m.purge(); m.wake();
      const t0 = performance.now(), enc = { waves: [{ enemies: NORMAL_ELITE }] };
      let tReady = null;
      return new Promise((resolve) => {
        const end = (r) => { clearInterval(timer); m.holdPlan = false; m.force2D = f2; resolve(r); };
        const timer = setInterval(() => {
          try {
            if (G.Screens.currentName !== 'menu' || !m.flagged() || !(G.Gfx && G.Gfx.high)) return end({ ok: false, why: 'stopped' });
            if (performance.now() - t0 > 60000) return end({ ok: false, why: 'timeout' });
            if (tReady == null) { if (m.state === 'ready') { tReady = performance.now(); m.prebake(NORMAL_ELITE); } return; }
            const mode = m.beginFight(enc); m.endFight();
            if (mode !== '3d') return;
            const st = m.stats(), after = (st.tasks || []).filter((t) => t.t != null && t.t >= tReady);
            const bk = after.filter((t) => t.kind === 'build' || t.kind === 'frame');
            const res = {
              ok: true, at: Date.now(), coldMs: r1(st.coldMs), readyMs: Math.round(tReady - t0), bakeMs: Math.round(performance.now() - tReady),
              busyMs: Math.round(bk.reduce((a, t) => a + t.ms, 0)), maxMs: r1(after.reduce((a, t) => Math.max(a, t.ms), 0)),
              frames: NORMAL_ELITE.reduce((a, id) => a + m.framesOf(id), 0), async: st.asyncCompile,
            };
            if (!data) data = blank(Date.now());
            data.bake35 = (data.bake35 || []).concat([res]).slice(-5);
            save();
            end(res);
          } catch (e) { end({ ok: false, why: 'error' }); }
        }, 20);
      });
    },
    // the dialog (G.MenuBackup.open: the 导出存档 look; T() converts for 繁)
    openPanel() {
      const B = G.MenuBackup;
      if (!B) return null;
      let d = null;
      const refresh = () => {
        const R = Measure.report();
        d.setText(lines(R).join('\n') + '\n' + (R.on ? '量测时每打完一场立体战斗，下一场改用平面对照。' : '点「开始」后正常打 20 场，再点「复制结果」。'));
        d.ta.value = JSON.stringify(R);
        d.setButtons([{ id: 'toggle', label: R.on ? '停止' : '开始' }]);
      };
      d = B.open({
        title: '立体量测', color: '#44eeff', readonly: true, value: '',
        buttons: [{ id: 'close', label: '关闭', color: '#9aa3c8' }, { id: 'toggle', label: '开始', color: '#ffe14a' }, { id: 'copy', label: '复制结果', color: '#7dff8a', primary: true }],
        onButton(id) {
          if (id === 'close') return B.close();
          if (id === 'toggle') { if (Measure.on) Measure.stop(); else Measure.start(); refresh(); d.setStatus(Measure.on ? '已开始量测。' : '已停止，数字保留。'); return; }
          if (id === 'copy') {
            refresh();
            const txt = d.ta.value;
            B.copy(txt, d.ta).then((ok) => {
              if (B.el !== d.root) return;
              if (ok) d.setStatus('已复制，请贴给我们。'); else { d.setStatus('请长按下面的文字框，全选后复制。', '#ffe14a'); B.selectAll(d.ta); }
            });
          }
        },
      });
      d.root.id = 'neon-measure3d';
      for (const k of Object.keys(d.btns)) d.btns[k].style.fontSize = '15px'; // 「复制结果」 on one line at 320 px wide
      // a second row: 「测预烤」 (the same button look, cloned from 开始)
      const T = (x) => (G.I18n ? G.I18n.t(x) : x);
      const row2 = document.createElement('div');
      row2.style.cssText = 'display:flex;gap:10px;margin-top:10px';
      const bb = d.btns.toggle.cloneNode(true);
      bb.dataset.id = 'bake';
      bb.textContent = T('测预烤');
      let baking = false;
      bb.addEventListener('click', (e) => {
        e.preventDefault();
        if (baking) return;
        try { G.Audio.play('click'); } catch (err) { /* ignore */ }
        baking = true;
        d.setStatus('测预烤中（约 10 秒），请不要碰屏幕…', '#ffe14a');
        Measure.bake35().then((r) => {
          baking = false;
          if (B.el !== d.root) return;
          refresh();
          if (r.ok) d.setStatus('测预烤完成：35 格 ' + r.bakeMs + ' ms。');
          else d.setStatus(r.why === 'off' ? '请先在主菜单打开「立体敌人」（画质 高）。' : '测预烤没有完成，请停在主菜单再试一次。', '#ff9a3c');
        });
      });
      row2.appendChild(bb);
      d.btns.toggle.parentNode.after(row2);
      d.ta.style.height = '96px';
      d.ta.style.fontSize = '16px';
      refresh();
      return d;
    },
  });
  G.Measure3D = Measure;
  // a launch while measuring: kill check, this launch's ready time, the hooks
  if (data && data.on) {
    onLaunch(data, !!document.hidden, Date.now());
    launchRec = { at: Date.now(), readyMs: null, coldMs: null, maxTaskMs: null, async: null, input: false };
    install();
    save();
    Measure.on = true;
  }
})();
