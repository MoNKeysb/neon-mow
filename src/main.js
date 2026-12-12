// Entry point: canvas + input init, start screen selection, main loop, landscape prompt, debug hooks.
(function () {
  // Params come from both location.search and location.hash ("?debug=1", "#debug", "#demo&seed=3"):
  // the claude.ai host only passes the hash.
  function parseParams() {
    const m = new Map();
    const add = (str) => {
      str = String(str || '').replace(/^[?#]/, '');
      for (const part of str.split(/[&;]/)) {
        if (!part) continue;
        const i = part.indexOf('=');
        try { m.set(decodeURIComponent(i < 0 ? part : part.slice(0, i)), i < 0 ? '1' : decodeURIComponent(part.slice(i + 1))); } catch (e) { /* bad escape */ }
      }
    };
    add(location.search); add(location.hash);
    return { has: (k) => m.has(k) && m.get(k) !== '0' && m.get(k) !== 'false', get: (k) => (m.has(k) ? m.get(k) : null) };
  }
  const params = parseParams();
  const DEMO = params.has('demo');
  const DEBUG = params.has('debug');
  const canvas = document.getElementById('game');
  G.Canvas.init(canvas);
  G.Input.init(canvas);
  G.params = { demo: DEMO, debug: DEBUG, seed: params.get('seed'), battle: params.has('battle'), get: params.get, has: params.has };
  // reduce-flash setting: ?noflash=1 or settings saved by the menu (localStorage 'neon-settings-v1')
  try {
    let rf = params.has('noflash');
    if (!rf) { const st = JSON.parse(G.LocalStore.getItem('neon-settings-v1') || 'null'); rf = !!(st && st.reduceFlash); }
    G.FX.reduceFlash = rf;
  } catch (e) { /* storage blocked */ }

  // ---------- run flow: run state -> screen ----------
  // route(): run.over -> end; pending kind -> its screen (combat restarts the fight from the saved encounter);
  // nothing pending on the boss node -> act transition; otherwise the map.
  const STATS_KEY = 'neon-runstats-v1';
  // daily-ui (docs/design/daily.md §3.4, §6.1): a daily run keeps its own stats (same format + the run id), so the normal
  // run's stats are never reset by a daily seed
  const DAILY_STATS_KEY = 'neon-daily-stats-v1';
  const statsKey = (run) => (run && run.daily ? DAILY_STATS_KEY : STATS_KEY);
  function loadStats(run) {
    try {
      const s = JSON.parse(G.LocalStore.getItem(statsKey(run)) || 'null');
      if (s && run && s.seed === run.seed && (!run.daily || s.id === run.daily.id)) return s;
    } catch (e) { /* ignore */ }
    const out = { seed: run ? run.seed : 0, kills: 0, best: 0, fights: 0, elites: 0, bosses: 0, cards: 0 };
    if (run && run.daily) out.id = run.daily.id;
    return out;
  }
  function saveStats() { try { G.LocalStore.setItem(statsKey(Flow.run), JSON.stringify(Flow.stats)); } catch (e) { /* ignore */ } }
  const todayKey = () => G.Daily.dateKey(Date.now());
  const Flow = G.Flow = {
    run: null, stats: null, last: null,
    metaSettled: true,  // false while the claude.ai cloud meta is still being merged in (initCloudSave)
    hasSave() { try { return G.Save.has(); } catch (e) { return false; } },
    newGame(seed) {
      if (seed == null) seed = params.get('seed') != null ? (parseInt(params.get('seed'), 10) || 1) : (Date.now() % 1000000);
      // cross-run unlocks (G.Meta): newRun writes run.locked / run.lockedRelics, keeps locked schools' starters out of
      // the opening pick, and offers a newly unlocked school's starter on its first run (m5a)
      Flow.run = G.Run.newRun(seed, G.Meta ? G.Meta.runOpts() : null);
      Flow.run.uid = seed + ':' + Date.now(); // unique per run: meta settles each run once (acceptance-m4 S4)
      if (G.Meta) G.Save.save(Flow.run);
      Flow.stats = loadStats(null); Flow.stats.seed = seed; saveStats();
      Flow.route();
      return Flow.run;
    },
    // daily-ui (docs/design/daily.md §2.6, §3.4, §6.3): today's daily run. Official when today has no result yet (status
    // 'new'; G.DailyStore.begin writes `open`), otherwise practice; a practice run plays the problem stored in days[today]
    // (A32), or today's problem when there is none ('clock'). An unfinished official run of an earlier day ('stale') is
    // settled at its progress first (the intro screen asked). The daily slot is overwritten (a saved practice run is gone,
    // 重新练习). No run.uid: run.daily.id is the run's id (A3).
    newDaily() {
      const today = todayKey();
      let st = G.DailyStore.status(today, G.Save.loadDaily());
      if (st === 'stale' || st === 'running') { G.DailyStore.recover(today, null); st = G.DailyStore.status(today, null); }
      const day = G.DailyStore.day(today);
      let spec;
      if (st === 'new') spec = Object.assign(G.Daily.spec(today), { practice: false });
      else if (day && day.sc && day.r && day.bo) {
        spec = G.Daily.spec(today, { school: day.sc, rules: day.r, boss: day.bo });
        if (Number.isInteger(day.dh)) spec.Dh = day.dh;
        spec.practice = true;
      } else spec = Object.assign(G.Daily.spec(today), { practice: true });
      Flow.run = G.Run.newRun(spec.seed, { daily: spec });
      G.DailyStore.begin(Flow.run);
      Flow.stats = loadStats(Flow.run); saveStats();
      Flow.route();
      return Flow.run;
    },
    // the saved daily run (继续挑战 / 继续练习 / 继续 {M}月{D}日的挑战)
    resumeDaily() {
      const run = G.Save.loadDaily();
      if (!run) { G.Screens.go('menu'); return null; }
      Flow.run = run; Flow.stats = loadStats(run);
      Flow.route({ resumed: true });
      return run;
    },
    resume() {
      const run = G.Save.load();
      if (!run) { G.Screens.go('menu'); return null; }
      if (Flow.relock(run)) G.Save.save(run);
      Flow.run = run; Flow.stats = loadStats(run);
      Flow.route({ resumed: true });
      return run;
    },
    route(ctx) {
      const run = Flow.run;
      ctx = ctx || {};
      if (!run) return G.Screens.go('menu');
      // codex: the deck and whatever is on offer (reward / shop / starter pick) count as seen
      if (G.Meta && !run.over && !run.daily) { try { G.Meta.recordRun(run); } catch (e) { /* never block the flow */ } }
      if (run.over) return G.Screens.go('end', Object.assign({ result: run.over }, ctx));
      const p = run.pending;
      if (!p) {
        const cur = G.Run.currentNode(run);
        if (cur && cur.type === 'boss') return G.Screens.go('act', ctx);
        return G.Screens.go('map', ctx);
      }
      switch (p.kind) {
        case 'starter': return G.Screens.go('starter', ctx);
        case 'combat': return Flow.startCombat();
        case 'reward': return G.Screens.go('reward', ctx);
        case 'shop': return G.Screens.go('shop', ctx);
        case 'rest': return G.Screens.go('rest', ctx);
        case 'event': return G.Screens.go('event', ctx);
        case 'chest': return G.Screens.go('chest', ctx);
        default: return G.Screens.go('map', ctx);
      }
    },
    enter(nodeId) {
      const res = G.Run.enterNode(Flow.run, nodeId);
      Flow.route({ entered: res && res.kind });
      return res;
    },
    startCombat() {
      const run = Flow.run, p = run.pending;
      const cs = G.Combat.start(run, p.payload.encounter);
      cs.nodeType = p.payload.type;
      return G.Screens.go('battle', { source: G.BattleUI.realSource(cs, { onEnd: Flow.combatEnd }), run, nodeType: p.payload.type });
    },
    combatEnd(cs) {
      const run = Flow.run;
      if (!run || !run.pending || run.pending.kind !== 'combat') return Flow.route();
      const st = Flow.stats || (Flow.stats = loadStats(run));
      const type = run.pending.payload.type;
      st.kills += (cs.stats && cs.stats.kills) || 0;
      for (const r of (cs.stats && cs.stats.rounds) || []) st.best = Math.max(st.best, r.K || 0);
      if (cs.status === 'won') { st.fights++; if (type === 'elite') st.elites++; if (type === 'boss') st.bosses++; }
      saveStats();
      const res = G.Run.finishCombat(run, cs);
      Flow.last = res;
      // daily-ui (§3.4): open.cur = the score if the run were quit now; the day's boss beaten ends the run (no reward)
      if (run.daily && G.DailyStore) { try { G.DailyStore.checkpoint(run); } catch (e) { /* the record must never block the flow */ } }
      if (res.daily && res.victory) return G.Screens.go('end', { result: 'won' });
      if (res.lost) return G.Screens.go('end', { result: 'lost' });
      return G.Screens.go('reward', { res, fresh: true });
    },
    // A saved run's locks (run.locked / run.lockedRelics) are recomputed from the current table on resume and after the
    // cloud meta merges in (G.Meta.relockRun, acceptance-m5b S2-1): unlocks since the run started come out (acceptance-m4
    // S3, hotfix-m5a catch-up), content added since (a run from m5a / M4: the laser cards outside the school batch, the
    // laser relics; magnet_crush in school_gravity) goes in, unless the deck / relics already hold it.
    // Returns true when the lists changed (the caller saves).
    relock(run) {
      if (!G.Meta || !G.Meta.relockRun) return false;
      return G.Meta.relockRun(run);
    },
    // quick standalone battle (no menu): ?battle=1, used by the hand-layout e2e
    quickBattle() {
      const run = G.Run.newRun((parseInt(params.get('seed'), 10) || Date.now()) % 100000);
      const encs = G.Data.encounters && (G.Data.encounters[1] || G.Data.encounters['1']);
      const enc = encs && (encs.normal || [])[0];
      if (!enc) throw new Error('no encounter data');
      const cs = G.Combat.start(run, enc);
      G.Screens.go('battle', { source: G.BattleUI.realSource(cs, { restart: Flow.quickBattle }) });
    },
  };

  // ---------- meta progress: migrating players from before it existed ----------
  // First load of the meta version on this device (no 'neon-meta-v1' yet): an old run save or old run stats here
  // means a veteran -> the first unlock batch at once (G.Meta.migrateVeteran). The cloud gets a second look in
  // initCloudSave (no cloud meta doc, but a cloud run save). Otherwise: new player.
  const metaFresh = !!(G.Meta && !DEMO && G.Meta.freshLoad);
  if (metaFresh) {
    let old = false;
    try { old = G.LocalStore.getItem('neon-run-v1') != null || G.LocalStore.getItem(STATS_KEY) != null; } catch (e) { old = false; }
    if (old) G.Meta.migrateVeteran(); else G.Meta.touch();
  }
  // hotfix-m5a (acceptance-m5a S1-1): batches that are already due but still locked (the gravity school for a player with
  // finished runs or a veteran, event_horizon / black_hole in epic batches already earned) unlock now, not after the
  // next run. The menu plays the reveal (G.Meta.pendingReveal). Again after the cloud copy merges in (initCloudSave)
  // and after a backup import (G.Save.Backup.apply).
  // ns1a: inside claude.ai the cloud copy merges in later; the 本版新牌 decision for a player with no local progress waits for it
  const cloudLater = typeof window !== 'undefined' && !!window.claude && typeof window.claude.use === 'function';
  if (G.Meta && !DEMO) { try { G.Meta.catchUp({ hold: cloudLater }); } catch (e) { console.warn('meta catch-up failed:', e && e.message); } }

  function startDemo() {
    G.Screens.go('battle', { source: G.Demo.createSource({ autoplay: true, seed: 7 }) });
  }
  function boot() {
    if (DEMO || !G.Combat) return startDemo();
    if (G.params.battle || !G.Screens.has('menu')) {
      try { return Flow.quickBattle(); } catch (e) { console.warn('Real battle unavailable, falling back to demo:', e); return startDemo(); }
    }
    G.Screens.go('menu', {});
  }
  boot();
  initCloudSave();
  initOffline();

  // ---------- home-screen app (GitHub Pages): offline cache via sw.js ----------
  // Only on http(s), as the top-level page, outside claude.ai: never inside the artifact frame (window.claude /
  // a parent frame). ?nosw=1 skips it. Outside the artifact the saves are plain localStorage (G.Save / G.Meta).
  // A new version takes over in the background (sw.js skipWaiting); if that happens while the menu is showing,
  // the page reloads into it, otherwise the next launch (or the next visit to the menu) picks it up.
  function initOffline() {
    const P = G.PWA = { registered: false, updateReady: false, error: null };
    try {
      if (DEMO || params.has('nosw') || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
      if (!/^https?:$/.test(location.protocol)) return;
      let framed = true;
      try { framed = window.self !== window.top; } catch (e) { framed = true; }
      if (framed || window.claude || /(^|\.)(claude\.ai|claudeusercontent\.com|anthropic\.com)$/.test(location.hostname)) return;
      const hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController) return; // first install: this page already runs the current files
        P.updateReady = true;
        if (G.Screens.currentName === 'menu' && !document.getElementById('neon-backup')) location.reload();
      });
      navigator.serviceWorker.register('sw.js').then((reg) => {
        P.registered = true; P.reg = reg;
        // an app resumed from the background never navigates: look for a new version when it comes back
        document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
      }).catch((e) => { P.error = (e && e.message) || String(e); console.warn('offline cache unavailable:', P.error); });
    } catch (e) { P.error = e && e.message; }
  }

  // ---------- cloud save (claude.ai host only) ----------
  // On a phone the frame's localStorage can be wiped when the app closes, so the save is mirrored
  // to the viewer's own private db doc. If the cloud copy is newer, it is restored and the menu redrawn.
  // The meta progression (unlocks / codex, G.Meta) goes to a second private doc data/users/<uid>/meta and is
  // merged as a union (never "newest wins"), so two devices or tabs never lose each other's unlocks.
  async function initCloudSave() {
    if (DEMO || typeof window === 'undefined' || !window.claude || typeof window.claude.use !== 'function') return;
    // acceptance-m5a-2 suggestion 1: the menu holds its unlock reveal until the cloud meta has merged in (or failed /
    // timed out): the cloud may say this reveal was already shown on another device (meta.shown)
    Flow.metaSettled = false;
    try { await cloudSave(); } finally { Flow.metaSettled = true; }
  }
  async function cloudSave() {
    const timeout = (ms) => new Promise((_, rej) => setTimeout(() => rej(new Error('cloud save timeout')), ms));
    const docApi = (ref) => ({
      get: async () => { const snap = await ref.get(); const d = snap && snap.exists ? snap.data() : null; return d && typeof d.raw === 'string' ? d.raw : null; },
      set: (raw) => ref.set({ raw }),
      del: () => ref.delete(),
    });
    let db = null, uid = null, cloudSaveExisted = false, owner = false;
    try {
      const setup = (async () => {
        const db = await window.claude.use('db');
        const user = await window.claude.use('user');
        if (!db || !user) throw new Error('db not available');
        const uid = await user.id();
        if (!uid) throw new Error('no user id');
        // acceptance-m4 S1: the artifact's owner is the player who cleared twice before meta progress existed
        let owner = false;
        try { owner = typeof user.isOwner === 'function' && (await user.isOwner()) === true; } catch (e) { owner = false; }
        return { db, uid, owner };
      })();
      ({ db, uid, owner } = await Promise.race([setup, timeout(10000)]));
    } catch (e) {
      console.warn('cloud save unavailable:', e && e.message);
      return;
    }
    const saveP = (async () => {
        try {
          const api = docApi(db.doc('data/users/' + uid + '/save')), get0 = api.get;
          let first = true;
          api.get = async () => { const raw = await get0(); if (first) { first = false; cloudSaveExisted = raw != null; } return raw; };
          const restored = await Promise.race([G.Save.attachRemote(api), timeout(10000)]);
          if (restored && G.Screens.currentName === 'menu') G.Screens.go('menu', {});
        } catch (e) { console.warn('cloud save unavailable:', e && e.message); }
    })();
    const metaP = (async () => {
      if (!G.Meta) return;
      try {
        const res = await Promise.race([G.Meta.attachRemote(docApi(db.doc('data/users/' + uid + '/meta'))), timeout(10000)]);
        // veteran check, cloud side: this device starts fresh, the cloud surely has no meta (a failed read is
        // existed:null, acceptance-m4 S2), and the cloud holds an old run save or the viewer owns the artifact (S1:
        // the owner played before meta progress existed; his run save is deleted whenever a run ends)
        await saveP;
        if (metaFresh && res && res.existed === false && (cloudSaveExisted || owner)) G.Meta.migrateVeteran();
        // hotfix-m5a S1-1: the cloud copy may bring progress that earns batches still locked here
        G.Meta.catchUp();
        // acceptance-m4 S3: a run started before the cloud meta merged in may lock cards that are unlocked by now.
        // Re-derive (can only shrink the locked lists) and save.
        const r = Flow.run;
        if (Flow.relock(r)) G.Save.save(r);
      } catch (e) { console.warn('cloud meta unavailable:', e && e.message); }
    })();
    await Promise.all([saveP, metaP]);
  }

  if (DEBUG) {
    window.__debug = {
      get cs() { return G.Screens.currentName === 'battle' ? G.BattleUI.state.cs : null; },
      get run() { return Flow.run || (G.BattleUI.state.cs && G.BattleUI.state.cs.run) || null; },
      get screen() { return G.Screens.currentName; },
      flow: Flow,
      go: (name, ctx) => G.Screens.go(name, ctx),
      newRun: (seed) => Flow.newGame(seed),
      buttons: () => (G.UI ? G.UI.cssButtons() : []),
      // ns1a HUD probe: switch it on, then read the rects of the last drawn battle frame (tests/e2e/hud-overlap)
      hud(on) { if (!G.HudProbe) return null; if (on != null) G.HudProbe.on = !!on; return G.HudProbe.last.slice(); },
      fps: 0,
      // endless-1 e2e: jump the current run to act `act` (default: the last act), standing next to the boss, and enter
      // the boss fight. Debug only (#debug).
      toBoss(act) {
        const r = Flow.run;
        if (!r || r.over) return false;
        if (r.pending && r.pending.kind === 'starter') G.Run.chooseStarter(r, r.pending.payload.choices[0]);
        r.act = act || G.Balance.acts;
        G.Run.useRng(r, (rng) => { r.map = G.Map.generate(rng, r.act); });
        const pre = r.map.nodes.find((n) => n.next.indexOf('boss') >= 0);
        r.nodeId = pre.id; r.visited = [pre.id]; r.floor = pre.row + 1; r.pending = null; r.actFights = 3;
        G.Save.save(r);
        Flow.enter('boss');
        return true;
      },
      winCombat() {
        const cs = G.Screens.currentName === 'battle' ? G.BattleUI.state.cs : null;
        if (!cs || cs.status !== 'playing') return false;
        if (G.Combat && G.Combat.debugWin) { G.Combat.debugWin(cs); G.BattleUI.state.fastEnd = true; return true; }
        return false;
      },
    };
  }

  // ---------- fixes2 #1: one-time notice when the browser stops taking saves ----------
  // G.LocalStore (src/core/local-store.js) moved the visit to its in-memory copy: progress now lasts only while the game
  // stays open. A strip at the top of the frame for NOTICE_S seconds over every screen (繁: the fillText wrap converts
  // it). 减少闪光: no fade, it just shows and goes. G.Notice.storage for e2e.
  const NOTICE_S = 4, NOTICE_TEXT = '进度只暂存在这次游戏，建议到主菜单「导出存档」';
  const notice = G.Notice = { storage: null };
  G.LocalStore.onFail(() => { if (!notice.storage) notice.storage = { t: 0, done: false }; });
  function drawNotice(g, L, dt) {
    const n = notice.storage;
    if (!n || n.done) return;
    n.t += dt;
    if (n.t > NOTICE_S) { n.done = true; return; }
    const a = G.FX && G.FX.reduceFlash ? 1 : Math.max(0, Math.min(1, n.t / 0.25, (NOTICE_S - n.t) / 0.5));
    const st = L.safe ? L.safe.top : 0;
    g.save();
    g.globalAlpha = a;
    g.font = G.font(13, '800');
    const w = Math.min(L.W - 24, g.measureText(NOTICE_TEXT).width + 28), h = 34, x = (L.W - w) / 2, y = st + 48;
    g.fillStyle = 'rgba(20,8,16,0.92)'; g.strokeStyle = '#ffb04a'; g.lineWidth = 1.5;
    g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, 10); else g.rect(x, y, w, h); g.fill(); g.stroke();
    g.fillStyle = '#ffd59a'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(NOTICE_TEXT, L.W / 2, y + h / 2 + 0.5, w - 16);
    g.restore();
  }

  // ---------- main loop ----------
  const g = G.Canvas.ctx;
  let last = performance.now();
  let fpsAcc = 0, fpsN = 0, slow = 0, workAcc = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    let dt = (now - last) / 1000; last = now;
    if (!(dt > 0)) dt = 0.016;
    fpsAcc += dt; fpsN++;
    if (fpsAcc >= 1) {
      const fps = fpsN / fpsAcc, work = workAcc / fpsN;
      if (window.__debug) { window.__debug.fps = Math.round(fps); window.__debug.frameMs = +work.toFixed(2); }
      // adaptive particle quality: driven by our own per-frame JS cost (rAF rate alone is unreliable:
      // background tabs / 30Hz power-save modes would wrongly drop quality)
      if (work > 12) { slow++; if (slow >= 2) G.Particles.quality = Math.max(0.35, G.Particles.quality - 0.15); }
      else { slow = 0; if (work < 8) G.Particles.quality = Math.min(1, G.Particles.quality + 0.05); }
      fpsAcc = 0; fpsN = 0; workAcc = 0;
    }
    const t0 = performance.now();
    dt = Math.min(dt, 0.1); // slow devices: keep game time close to real time (animations are time-based)
    const blocked = G.Canvas.landscapeBlocked();
    if (!blocked) {
      try { G.Screens.call('update', dt); } catch (e) { console.error(e); }
    }
    G.Canvas.drawBackground(g);
    // visual-2 C: desktop side panels, in the side area beside the frame (the screen below is clipped to the frame; the
    // screen transition still draws over everything). A no-op on touch devices / narrow windows.
    if (!blocked && G.SidePanels) { try { G.SidePanels.draw(g); } catch (e) { console.error(e); } }
    if (blocked) {
      G.Canvas.setScreen(g);
      drawRotatePrompt(g, { W: G.Canvas.cssW, H: G.Canvas.cssH }, now / 1000);
    } else {
      G.Canvas.setLogical(g);
      const L = G.Canvas.L;
      g.save();
      g.beginPath(); g.rect(0, 0, L.W, L.H); g.clip();
      if (G.UI) G.UI.revealOn = false;
      try { G.Screens.call('draw', g); } catch (e) { console.error(e); }
      try { drawNotice(g, L, dt); } catch (e) { console.error(e); }
      // acceptance-m5a-2 suggestion 4: while an unlock reveal covers the screen (end screen / menu, G.EndReveal.draw sets
      // G.UI.revealOn), the pause button is neither drawn nor tappable (G.Audio.btn = null -> hitButton false)
      if (G.UI && G.UI.revealOn) G.Audio.btn = null;
      else { try { G.Audio.drawButton(g, L); } catch (e) { console.error(e); } }
      g.restore();
    }
    if (G.Input && G.Input.diag) drawTapDiag(g);
    if (DEBUG && window.__debug) {
      G.Canvas.setScreen(g);
      // 3D (commit 5): state, cold start ms, MB held - only while 3D is in play (low quality / flag off: the line as before)
      g.font = '10px monospace'; g.fillStyle = 'rgba(100,255,100,0.7)'; g.textAlign = 'left'; g.textBaseline = 'bottom';
      g.fillText(window.__debug.fps + 'fps ' + (window.__debug.frameMs || 0) + 'ms p:' + G.Particles.count + ' q:' + G.FX.pending + ' a:' + G.Audio.state + (G.Model3D && !/^(off|file)$/.test(G.Model3D.state) ? ' 3d:' + G.Model3D.state + ' ' + Math.round(G.Model3D.stats().coldMs || 0) + 'ms ' + (G.Model3D.bytes() / 1048576).toFixed(1) + 'MB' : ''), 4, G.Canvas.cssH - 2);
    }
    workAcc += performance.now() - t0;
    // 3D measurement mode (src/render/measure3d.js; opened from the menu): off = this one property read a frame
    const M3D = G.Measure3D;
    if (M3D && M3D.on) { try { M3D.frame(now, performance.now() - t0); } catch (e) { /* never break the loop */ } }
  }
  // tap diagnostics overlay (5 quick taps along the top edge toggle it): the green cross is where the game thinks you touched
  function drawTapDiag(g) {
    const C = G.Canvas, L = C.L, el = C.el, r = el.getBoundingClientRect(), vv = window.visualViewport, t = G.Input.lastTap;
    G.Canvas.setScreen(g);
    if (t) {
      const sx = L.frame.x + t.x * L.scale, sy = L.frame.y + t.y * L.scale;
      g.strokeStyle = '#6dff9a'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(sx - 18, sy); g.lineTo(sx + 18, sy); g.moveTo(sx, sy - 18); g.lineTo(sx, sy + 18); g.stroke();
      g.beginPath(); g.arc(sx, sy, 10, 0, Math.PI * 2); g.stroke();
    }
    const lines = [
      '点击诊断（在顶部连点 5 下关闭）',
      'inner ' + window.innerWidth + 'x' + window.innerHeight + '  screen ' + screen.width + 'x' + screen.height,
      'canvas css ' + C.cssW + 'x' + C.cssH + '  box ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' top ' + Math.round(r.top),
      'vv ' + (vv ? Math.round(vv.width) + 'x' + Math.round(vv.height) + ' off ' + Math.round(vv.offsetTop) : '-') + '  scrollY ' + Math.round(window.scrollY),
      'gap ' + (C.gap || 0) + '  safe ' + L.safe.top + '/' + L.safe.bottom + '  dpr ' + C.dpr + '  standalone ' + (!!navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches)),
      t ? 'tap client ' + Math.round(t.cx) + ',' + Math.round(t.cy) + ' -> logic ' + Math.round(t.x) + ',' + Math.round(t.y) : 'tap -',
    ];
    g.fillStyle = 'rgba(0,0,0,0.75)'; g.fillRect(0, C.cssH * 0.42, C.cssW, lines.length * 16 + 10);
    g.font = '12px monospace'; g.fillStyle = '#6dff9a'; g.textAlign = 'left'; g.textBaseline = 'top';
    lines.forEach((s, i) => g.fillText(s, 6, C.cssH * 0.42 + 5 + i * 16));
  }
  function drawRotatePrompt(g, L, t) {
    g.fillStyle = '#05050f'; g.fillRect(0, 0, L.W, L.H);
    const cx = L.W / 2, cy = L.H / 2 - 50;
    g.save(); g.translate(cx, cy); g.rotate(Math.sin(t * 2) * 0.5 - 0.5);
    g.strokeStyle = '#44eeff'; g.lineWidth = 4; g.shadowColor = '#44eeff'; g.shadowBlur = 16;
    g.beginPath(); g.roundRect ? g.roundRect(-40, -70, 80, 140, 12) : g.rect(-40, -70, 80, 140); g.stroke();
    g.beginPath(); g.arc(0, 56, 5, 0, Math.PI * 2); g.stroke();
    g.restore();
    g.font = G.font(30, '900'); g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#ffffff'; g.fillText('请竖着拿', cx, cy + 130);
    g.font = G.font(14, '600'); g.fillStyle = 'rgba(200,210,255,0.7)'; g.fillText('本游戏为竖屏设计', cx, cy + 168);
  }
  requestAnimationFrame(frame);
})();
