// 3D enemies (docs/advisor/3d-integration.md section 2, commits 3-6; docs/design/3d.md 阶段 2; docs/design/3d-models/
// FINAL.md, cold-start-plan.md): loading, cold start, scheduler, frame cache, fallback, act prebake. The frames are drawn by
// enemy-art.js / battle.js (the fight is decided in battle.js boxFirst). A classic script (no modules, no import map):
// Three.js and the frozen kit come in through import() of src/render3d/style-frozen.js and src/render3d/models/<file>.js,
// only on 画质 高 with the 3D flag on, over http(s).
// Rules:
//   - nothing is built or baked on the battle screen; tasks run only on a quiet screen (QUIET: title, map, reward, shop,
//     rest, event) and never while a card flies or a screen transition runs (deps.busy); one task does one thing
//     (renderer, env upload, texture, program, model build, frame). The first task START_MS after creation; after an
//     input: on the title the chain goes on TITLE_INPUT_MS later, elsewhere it stops and waits IDLE_MS.
//   - the kit, the env and FIRST's model are requested in parallel START_MS after creation, input or not (prefetch:
//     network and module evaluation, no task of ours).
//   - a fight is decided once, at its start: '3d' only when every model it can show (bakeList) is fully baked, else the
//     whole fight is 2D. No swap mid-fight.
//   - frames count px * px * 4 bytes; over BUDGET (40 MiB) the cache drops what this act will not show again first, the
//     next fight's last. 画质 低 (purge()): every frame, the renderer (kit.reset()), the env data and module refs let go.
//   - a lost WebGL context keeps the baked frames; off the battle screen kit.reset(), then the cold start again. Any load
//     failure -> 'failed', every fight 2D, no error thrown at the game.
//   - plan: actPlan(run) = the act's normal / elite models, then its boss candidates (daily: its boss; endless: the next
//     pool); on the title with no run, the saved run. A new plan releases what it does not need first.
//   - async compile (KHR_parallel_shader_compile): compileStart one a task, a non-blocking poll every POLL_MS, then
//     compileProgram 0..5 once all are ready. resize(): every frame dropped and baked again (after a 3D fight).
// The flag (commit 6B: default ON): on unless the setting 'neon-settings-v1'.model3d is false (the menu pill, src/ui/menu.js).
// '#3d' / '#no3d' in the address force it on / off whatever is saved (the pill is then disabled).
// G.Model3D (in the node harness only the helpers):
//   MODELS, ANIMATED, PAD, LOOP, QUIET, quiet(screen), actPlan(run), fileOf(gameId), framesOf(fileId), frameBytes(px),
//   BUDGET, cacheKey(id, px), bakeList(enc), createCache({ budget }), create(deps)
//   instance: state, pump(), input(), prebake(ids), beginFight(enc), fightMode(), endFight(), sprite(def), endAct(),
//             purge(), resize(), compiling(), reprobe(), contextLost(), contextRestored(), bytes(), programs(), stats(), held();
//             in the page also wake(), flagged(), forced3d()
//   sprite(def) in a 3D fight: { frames, n, pad, loop, holds, rfStill, box, boxes, all, geo, anchors, color, ... }
//             (boxes from the pixels, kit box units)
(function () {
  const MODELS = ['neon_sovereign', 'neon_sovereign_2', 'neon_sovereign_3', 'neon_eye', 'siege_colossus', 'fission_core', 'void_carrier',
    'hive_queen', 'juggernaut', 'prism_mage', 'grunt', 'bulwark', 'mote', 'dart', 'splitter', 'shard', 'volatile', 'sniper', 'mender', 'brood', 'carapace'];
  // FINAL.md "8 frames": the 7 boss forms + volatile, mender, brood
  const ANIMATED = ['neon_sovereign', 'neon_sovereign_2', 'neon_sovereign_3', 'neon_eye', 'siege_colossus', 'fission_core', 'void_carrier', 'volatile', 'mender', 'brood'];
  const BUDGET = 40 * 1048576;
  const IDLE_MS = 1000;      // off the title: no task before this long after an input (it stops the chain)
  // commit 6B (launch -> ready; was 1000 ms after creation, input stopped the title too, a poll every 200 ms pump)
  const START_MS = 300, TITLE_INPUT_MS = 100, POLL_MS = 50, TITLE = 'menu';
  const NET_TIMEOUT = 10000; // a module / env request that does not answer in this long counts as failed
  const FIRST = 'mote';      // cold start step d: one small bake, after which nothing compiles any more
  const SETTINGS_KEY = 'neon-settings-v1';
  const TASK_LOG = 1000;     // stats().tasks keeps the last this many
  // commit 4 (drawing): the sprite square spans the 100-box plus 10 % a side (kit SPRITE.pad); an animated model loops
  // its 8 frames in LOOP s (3d.md 阶段 2 帧数表, Q1 A); with 减少闪光 these stay on frame 0 (core swells / bright egg rises)
  const PAD = 1.2, LOOP = 2.4, RF_STILL = ['volatile', 'brood'];
  // the box of a baked frame from its pixels (alpha >= 128), in kit box units (100-box, centre 0, +y down; the sprite
  // spans +-50 * PAD): what artBox uses (the kit's vertex box is up to 0.033 off for the sovereign). Read once, when the
  // frame is baked; a frame with no readable pixel keeps the kit's geometric box
  function pixelBox(c, fallback) {
    try {
      const W = c && c.width, H = c && c.height;
      if (!W || !H) return fallback;
      const d = c.getContext('2d').getImageData(0, 0, W, H).data;
      let x0 = W, y0 = H, x1 = -1, y1 = -1;
      for (let y = 0; y < H; y++) {
        const row = y * W * 4;
        let a = -1;
        for (let x = 0; x < W; x++) if (d[row + x * 4 + 3] >= 128) { a = x; break; }
        if (a < 0) continue;
        let b = a;
        for (let x = W - 1; x > a; x--) if (d[row + x * 4 + 3] >= 128) { b = x; break; }
        if (a < x0) x0 = a;
        if (b > x1) x1 = b;
        if (y < y0) y0 = y;
        y1 = y;
      }
      if (x1 < 0) return fallback;
      const u = (v, P) => v / P * 100 * PAD - 50 * PAD;
      return [u(x0, W), u(y0, H), u(x1 + 1, W), u(y1 + 1, H)];
    } catch (e) { return fallback; }
  }
  const unionBox = (bs) => [Math.min(...bs.map((b) => b[0])), Math.min(...bs.map((b) => b[1])), Math.max(...bs.map((b) => b[2])), Math.max(...bs.map((b) => b[3]))];

  // game id -> model file id ('neon_sovereign#2' -> 'neon_sovereign_2'); null when there is no model file
  function fileOf(id) {
    if (typeof id !== 'string') return null;
    const m = /^(.+)#(\d+)$/.exec(id);
    const f = m ? m[1] + '_' + m[2] : id;
    return MODELS.indexOf(f) >= 0 ? f : null;
  }
  function framesOf(id) { const f = fileOf(id) || id; return ANIMATED.indexOf(f) >= 0 ? 8 : 1; }
  const QUIET = ['menu', 'map', 'reward', 'shop', 'rest', 'event'];
  function quiet(name) { return QUIET.indexOf(name) >= 0; }
  function frameBytes(px) { return px * px * 4; }
  // the cache key: model file + sprite size; no theme or act (the kit's lights are fixed: no rebake per act)
  function cacheKey(id, px) { return (fileOf(id) || String(id)) + '@' + px; }

  // ---------- what one fight needs baked (pure: reads only G.Data.enemies) ----------
  // enc: an encounter as G.Run.pickEncounter / G.Bosses.encounter return it ({ waves: [{ enemies }], boss?, bossTune? })
  function bakeList(enc) {
    const E = (typeof G !== 'undefined' && G.Data && G.Data.enemies) || {};
    enc = enc || {};
    const ids = [], seen = new Set(), todo = [];
    const add = (id) => { if (typeof id === 'string' && !seen.has(id)) todo.push(id); };
    const addAll = (list) => { if (Array.isArray(list)) for (const x of list) add(x); };
    for (const w of enc.waves || []) addAll(w && w.enemies);
    if (enc.boss) add(enc.boss);
    while (todo.length) {
      const id = todo.shift();
      if (seen.has(id)) continue;
      seen.add(id); ids.push(id);
      const d = E[id];
      if (!d) continue;
      const tune = id === enc.boss && enc.bossTune ? enc.bossTune : {};
      const get = (k) => (tune[k] !== undefined ? tune[k] : d[k]);
      const phases = Array.isArray(d.phases) ? d.phases : [];
      const traits = new Set(d.traits || []);
      for (const p of phases) for (const t of (p && p.add) || []) traits.add(t);
      const sets = [{ get }].concat(phases.map((p) => ({ get: (k) => (p && p.set ? p.set[k] : undefined) })));
      for (const s of sets) {
        if (traits.has('split')) add(s.get('splitInto') || (s === sets[0] ? id : null));
        if (traits.has('spawner')) add(s.get('spawnId') || (s === sets[0] ? 'mote' : null));
        if (traits.has('fission')) addAll(s.get('fissionSpawn') || (s === sets[0] ? ['splitter', 'splitter', 'volatile'] : null));
        addAll(s.get('passiveSummonIds'));
      }
      if (traits.has('passiveSummon') && !get('passiveSummonIds')) add('mote');
      const patterns = [get('pattern')].concat(phases.map((p) => p && p.pattern), phases.map((p) => p && p.set && p.set.pattern));
      for (const pat of patterns) if (Array.isArray(pat)) for (const st of pat) addAll(st && st.summon);
      phases.forEach((p, i) => { const pid = id + '#' + (i + 2); if (!seen.has(pid)) { seen.add(pid); ids.push(pid); } });
    }
    const files = [], missing = [];
    for (const id of ids) {
      const f = fileOf(id);
      if (!f) missing.push(id);
      else if (files.indexOf(f) < 0) files.push(f);
    }
    return { ids, files, frames: files.reduce((s, f) => s + framesOf(f), 0), missing, whole2D: missing.length > 0 };
  }

  // ---------- what one act needs baked (pure: reads G.Data, G.Bosses, G.Run, G.Balance) ----------
  // common = the files of every easy / normal / elite fight of the act; bosses = the boss ids its boss node may still
  // draw, as G.Run.pickEncounter does (the act's boss table minus run.bossesSeen, all of it when every one was met;
  // run.daily.boss -> that one; run.endless -> G.Run.endlessBosses(run), rebuilt as G.Bosses.encounter does)
  function actPlan(run) {
    const D = G.Data, acts = (G.Balance && G.Balance.acts) || 3, T = (D.encounters && D.encounters[run.act]) || {};
    const common = [], bossFiles = [];
    const add = (list, f) => { if (list.indexOf(f) < 0) list.push(f); };
    for (const k of ['easy', 'normal', 'elite']) for (const e of T[k] || []) for (const f of bakeList(e).files) add(common, f);
    let encs;
    if (run.endless) encs = G.Run.endlessBosses(run).map((e) => (e.boss && D.enemies[e.boss] ? G.Bosses.encounter(e.boss, acts + 1) : e));
    else {
      encs = (T.boss || []).slice();
      if (run.daily && run.daily.boss) encs = encs.filter((e) => e.boss === run.daily.boss);
      else {
        const seen = run.bossesSeen || [], fresh = encs.filter((e) => !e.boss || seen.indexOf(e.boss) < 0);
        if (fresh.length) encs = fresh;
      }
    }
    for (const e of encs) for (const f of bakeList(e).files) if (common.indexOf(f) < 0) add(bossFiles, f);
    const files = common.concat(bossFiles);
    return { act: run.act, common, bosses: encs.map((e) => e.boss), bossFiles, files, frames: files.reduce((s, f) => s + framesOf(f), 0) };
  }

  // ---------- frame cache ----------
  function releaseFrame(c) {
    if (!c) return;
    try {
      if (typeof c.close === 'function') c.close();
      else { c.width = 0; c.height = 0; }
    } catch (e) { /* already gone */ }
  }
  const framesBytes = (frames) => frames.reduce((s, c) => s + (c ? (c.width || 0) * (c.height || 0) * 4 : 0), 0);
  // put(file, frames, info) / has / get / bytes / plan({ next, act }) / release(file) / releaseAll() / files()
  function createCache(o) {
    const budget = (o && o.budget) || BUDGET;
    const map = new Map(); // file -> { frames, bytes, info }
    let total = 0, next = new Set(), act = new Set();
    function release(file) {
      const e = map.get(file);
      if (!e) return false;
      map.delete(file);
      total -= e.bytes;
      for (const c of e.frames) releaseFrame(c);
      return true;
    }
    // drop order: not shown again this act, then this act's, the next fight's last; oldest first in each class
    function evict(keep) {
      while (total > budget) {
        let victim = null, rank = 9;
        for (const f of map.keys()) {
          if (f === keep) continue;
          const r = next.has(f) ? 2 : act.has(f) ? 1 : 0;
          if (r < rank) { rank = r; victim = f; }
        }
        if (victim == null) return;
        release(victim);
      }
    }
    return {
      put(file, frames, info) {
        if (map.has(file)) release(file);
        const e = { frames: frames.slice(), bytes: framesBytes(frames), info: info || {} };
        map.set(file, e);
        total += e.bytes;
        evict(file);
        return map.has(file);
      },
      has: (file) => map.has(file),
      get: (file) => map.get(file) || null,
      bytes: () => total,
      plan(p) {
        next = new Set((p && p.next) || []);
        act = new Set((p && p.act) || []);
      },
      release,
      releaseAll() { for (const f of Array.from(map.keys())) release(f); total = 0; },
      files: () => Array.from(map.keys()),
    };
  }

  // ---------- the controller ----------
  // deps: now, screen, defer(fn, ms), high, flag, protocol, webgl2, importKit, importModel(file); optional envBase()
  function create(deps) {
    const COLD = ['import', 'initRenderer', 'fetchEnv', 'uploadEnv', 'tex 0', 'tex 1', 'tex 2',
      'prog 0', 'prog 1', 'prog 2', 'prog 3', 'prog 4', 'prog 5'];
    const cache = createCache({ budget: BUDGET });
    const created = deps.now();
    let lastInput = -Infinity;
    let kit = null, R = null, lossEl = null, envData = null;
    let step = 0;           // next COLD step
    let warm = false;       // all COLD steps done for the current renderer
    let ready = false, failed = false, lost = false, needReset = false;
    let busy = false, netPending = false, token = 0;
    let gen = 0;            // purge() bumps it: an older request's answer / timeout is dropped
    const mods = new Map(), bad = new Set(), queue = [], actFiles = new Set();
    let nextFiles = [];
    let job = null;         // { file, mod, model, iter, frames, info }
    let fight = null;
    const st = { tasks: [], frames: 0, resets: 0, prebakes: [] };
    // commit 6 part A (the in-game measurement, src/render/measure3d.js): the bake of an act plan's normal + elite models
    // (the 35 frames of act 1) is timed: wall ms from its first task to its last model cached, the sum of the task ms
    // between (busy) and the longest task. pb = the plan bake in progress (null when nothing is left to bake)
    let pb = null;
    // commit 5: cold start clock, the run's plan key, async compile (asy: null = not decided yet; cst: { started, ready,
    // done } while the programs compile), a size change waiting for the end of a 3D fight
    let coldT0 = null, coldMs = null, readyAt = null, planKey = null, asy = null, cst = null, sizeDirty = false;
    // commit 6B: the network started early (prefetch(): { kit, env, models: { file: promise } }; null = not started)
    let pre = null, failWhy = null; // failWhy: why the controller failed (stats().failWhy)

    const safe = (f, d) => { try { return f(); } catch (e) { return d; } };
    function gate() {
      if (safe(() => deps.protocol(), '') === 'file:') return 'file';
      if (!safe(() => deps.high(), false) || !safe(() => deps.flag(), false)) return 'off';
      return null;
    }
    const screen = () => safe(() => deps.screen(), null);
    const isBusy = () => !!(deps.busy && safe(() => deps.busy(), false));
    const canWork = () => !gate() && !failed && quiet(screen()) && !isBusy();
    // ms still to wait before a task may start: START_MS after creation; after an input TITLE_INPUT_MS on the title, else IDLE_MS
    function idleWait() {
      const t = deps.now();
      return Math.max(0, created + START_MS - t, lastInput + (screen() === TITLE ? TITLE_INPUT_MS : IDLE_MS) - t);
    }
    const idleEnough = () => idleWait() <= 0;
    const hasWork = () => needReset || !warm || !!job || queue.some((f) => !cache.has(f) && !bad.has(f));
    function glLost() {
      const gl = R && typeof R.getContext === 'function' ? safe(() => R.getContext(), null) : null;
      return !!(gl && typeof gl.isContextLost === 'function' && gl.isContextLost());
    }
    function log(kind, t0) {
      const ms = deps.now() - t0;
      st.tasks.push({ kind, screen: screen(), ms, t: t0 });
      if (pb && (kind === 'build' || kind === 'frame')) { if (pb.t0 == null) pb.t0 = t0; pb.busy += ms; if (ms > pb.max) pb.max = ms; }
      if (st.tasks.length > TASK_LOG) st.tasks.splice(0, st.tasks.length - TASK_LOG);
    }
    function onLost(e) { if (e && e.preventDefault) e.preventDefault(); inst.contextLost(); }
    function detach() {
      if (lossEl && lossEl.removeEventListener) safe(() => lossEl.removeEventListener('webglcontextlost', onLost, false));
      lossEl = null;
    }
    function attach(r) {
      detach();
      const el = r && r.domElement;
      if (el && el.addEventListener) { el.addEventListener('webglcontextlost', onLost, false); lossEl = el; }
    }
    function dropJob(requeue) {
      if (!job) return;
      for (const c of job.frames) releaseFrame(c);
      disposeModel(job.model);
      if (requeue && queue.indexOf(job.file) < 0) queue.unshift(job.file);
      job = null;
    }
    function disposeModel(m) {
      if (m && typeof m.traverse === 'function') safe(() => m.traverse((o) => { if (o.isMesh && o.geometry && o.geometry.dispose) o.geometry.dispose(); }));
    }
    function kitReset() { detach(); if (kit && kit.reset) safe(() => kit.reset()); R = null; }
    function fail(why) {
      failWhy = String(why || 'error').slice(0, 80);
      failed = true; ready = false; busy = false; token++;
      dropJob(true);
      kitReset();
    }
    // a network / module request: resolves in a later task; 10 s without an answer counts as a failure
    function net(start, ok, ko) {
      const my = token, g = gen;
      netPending = true;
      let done = false;
      const finish = (f, v) => {
        if (done) return;
        done = true;
        if (g !== gen) return; // purged since
        netPending = false;
        f(v);
        if (my === token && !failed) deps.defer(() => run(my), 0);
        else if (my === token) busy = false;
      };
      let p;
      try { p = Promise.resolve(start()); } catch (e) { p = Promise.reject(e); }
      p.then((v) => finish(ok, v), (e) => finish(ko, e));
      deps.defer(() => finish(ko, new Error('timeout')), NET_TIMEOUT);
    }
    function checkReady() {
      if (warm && (cache.has(FIRST) || bad.has(FIRST))) {
        if (!ready && coldMs == null && coldT0 != null) { coldMs = deps.now() - coldT0; readyAt = deps.now(); }
        ready = true; lost = false;
      }
    }
    function warmDone() {
      step = COLD.length; warm = true; cst = null;
      if (!cache.has(FIRST) && !bad.has(FIRST)) { const i = queue.indexOf(FIRST); if (i >= 0) queue.splice(i, 1); queue.unshift(FIRST); }
      checkReady();
    }
    // the async compile (kit.parallelCompile()): 6 compileStart tasks, then poll tasks. A poll task asks each program not
    // known ready once (non-blocking); until all 6 are ready it is 'wait' (the chain ends, the next pump in 200 ms polls
    // again). Then compileProgram 0..5, one a task (cheap: linked; commit 3's order, so each leaves the same GL state).
    // Not one before all are ready: a draw while other programs still compile waited 0.25-1.2 s for them (Edge, 12-12)
    function compileStep() {
      const c = cst || (cst = { started: 0, ready: [], done: 0 });
      if (c.started < 6) {
        const i = c.started;
        if (unit('compileStart', () => kit.compileStart(i))) return 'err';
        c.started++;
        return 'next';
      }
      const t0 = deps.now();
      try { for (let i = 0; i < 6; i++) if (!c.ready[i]) c.ready[i] = !!kit.compileReady(i); } catch (e) { log('compilePoll', t0); return 'err'; }
      for (let i = 0; i < 6; i++) if (!c.ready[i]) { log('compilePoll', t0); return 'wait'; }
      const i = c.done;
      if (unit('compileProgram', () => kit.compileProgram(i))) return 'err';
      c.done++;
      if (c.done >= 6) warmDone();
      return 'next';
    }
    function unit(kind, f) {
      const t0 = deps.now();
      try { f(); } catch (e) { log(kind, t0); return e; }
      log(kind, t0);
      return null;
    }
    // one step of the chain; returns 'next' (defer another), 'net' (a request is out), 'stop'
    function stepOnce() {
      if (needReset) {
        const t0 = deps.now();
        kitReset();
        needReset = false; warm = false; ready = false; step = 0; cst = null; asy = null; coldT0 = null; coldMs = null;
        st.resets++;
        log('reset', t0);
        return 'next';
      }
      if (!warm) {
        const what = COLD[step];
        if (coldT0 == null) coldT0 = deps.now();
        if (what === 'import') {
          if (kit) { step++; return 'next'; }
          if (!safe(() => deps.webgl2(), false)) { fail('webgl2'); return 'stop'; }
          net(() => (pre ? pre.kit : deps.importKit()), (k) => { if (k) kit = k; else fail('import'); }, (e) => fail('import ' + (e && e.message))); // the step runs again and moves on
          return 'net';
        }
        if (what === 'fetchEnv') {
          if (envData) { step++; return 'next'; }
          const base = deps.envBase ? safe(() => deps.envBase(), '') : '';
          // the prefetched env (commit 6B); if that request failed, the kit's own fetch once more
          net(() => (pre && pre.env ? pre.env.catch(() => kit.fetchEnv(base)) : kit.fetchEnv(base)), (v) => { envData = v; }, (e) => fail('env ' + (e && e.message)));
          return 'net';
        }
        if (glLost()) { inst.contextLost(); return 'stop'; }
        if (what.startsWith('prog')) {
          if (asy === null) asy = !!(typeof kit.parallelCompile === 'function' && safe(() => kit.parallelCompile(), false));
          if (asy) {
            const r = compileStep();
            if (glLost()) { inst.contextLost(); return 'stop'; }
            if (r === 'err') { fail('compile'); return 'stop'; }
            return r;
          }
        }
        const err = unit(what === 'initRenderer' ? 'initRenderer' : what === 'uploadEnv' ? 'uploadEnv' : what.startsWith('tex') ? 'makeTexture' : 'compileProgram', () => {
          if (what === 'initRenderer') { R = kit.initRenderer(); attach(R); }
          else if (what === 'uploadEnv') kit.uploadEnv(envData);
          else if (what.startsWith('tex')) kit.makeTexture(+what.slice(4));
          else kit.compileProgram(+what.slice(5));
        });
        if (err || glLost()) { if (glLost()) inst.contextLost(); else fail(what + ' ' + (err && err.message)); return 'stop'; }
        step++;
        if (step >= COLD.length) warmDone();
        return 'next';
      }
      // baking: one model build or one frame per task
      if (!job) {
        while (queue.length && (cache.has(queue[0]) || bad.has(queue[0]))) queue.shift();
        if (!queue.length) return 'stop';
        job = { file: queue.shift(), mod: null, model: null, iter: null, frames: [], boxes: [], geo: [], info: null };
      }
      const j = job;
      if (!j.mod) {
        if (mods.has(j.file)) { j.mod = mods.get(j.file); return 'next'; }
        const early = pre && pre.models[j.file];
        if (early) delete pre.models[j.file];
        net(() => early || deps.importModel(j.file), (m) => {
          if (m && m.meta && typeof m.build === 'function') { mods.set(j.file, m); if (job === j) j.mod = m; }
          else { bad.add(j.file); if (job === j) job = null; checkReady(); }
        }, () => { bad.add(j.file); if (job === j) job = null; checkReady(); });
        return 'net';
      }
      if (glLost()) { inst.contextLost(); return 'stop'; }
      const meta = j.mod.meta;
      if (!j.model) {
        const err = unit('build', () => { j.model = j.mod.build(); });
        if (err || !j.model) { if (glLost()) { inst.contextLost(); return 'stop'; } bad.add(j.file); job = null; checkReady(); }
        return 'next';
      }
      const n = framesOf(j.file), o = { tier: meta.tier, size: meta.size, fit: meta.fit, px: meta.px };
      let doneInfo = null;
      const err = unit('frame', () => {
        if (n === 1) {
          const r = kit.bake(j.model, o);
          j.frames.push(r.sprite);
          j.geo.push(r.box);
          j.boxes.push(pixelBox(r.sprite, r.box));
          doneInfo = { anchors: r.anchors || {}, viewW: r.viewW };
          return;
        }
        if (!j.iter) j.iter = kit.bakeFramesIter(j.model, n, o);
        const r = j.iter.next();
        if (r.done) throw new Error('bakeFramesIter ended early');
        j.frames.push(r.value.sprite);
        j.geo.push(r.value.box);
        j.boxes.push(pixelBox(r.value.sprite, r.value.box));
        if (j.frames.length === n) { // the iterator's last step: its checks (box, edge pixels) and the union box
          const fin = j.iter.next();
          const v = fin.value || {};
          doneInfo = { anchors: v.anchors || {}, viewW: v.viewW };
        }
      });
      if (doneInfo) {
        // box = frame 0, boxes = every frame, all = their union (pixel boxes, kit units); geo = the kit's vertex boxes
        doneInfo.box = j.boxes[0];
        doneInfo.boxes = j.boxes.slice();
        doneInfo.all = unionBox(j.boxes);
        doneInfo.geo = { box: j.geo[0], boxes: j.geo.slice(), all: unionBox(j.geo) };
        doneInfo.n = n;
        doneInfo.pad = PAD;
        doneInfo.loop = LOOP;
        doneInfo.holds = (meta.frames && meta.frames.holds) || [];
        doneInfo.rfStill = RF_STILL.indexOf(j.file) >= 0;
      }
      if (glLost()) { inst.contextLost(); return 'stop'; } // a frame drawn on a lost context is blank: not kept
      if (err) { dropJob(false); bad.add(j.file); checkReady(); return 'next'; }
      st.frames++;
      if (doneInfo) {
        const info = Object.assign({ file: j.file, px: o.px, tier: meta.tier, color: meta.color, frames: j.frames.slice() }, doneInfo);
        cache.put(j.file, j.frames, info);
        disposeModel(j.model);
        job = null;
        checkReady();
        planBaked();
      }
      return 'next';
    }
    function planBaked() {
      if (!pb || !pb.need.every((f) => cache.has(f) || bad.has(f))) return;
      st.prebakes.push({ act: pb.act, files: pb.need.length, frames: pb.frames, wallMs: deps.now() - (pb.t0 == null ? deps.now() : pb.t0), busyMs: pb.busy, maxMs: pb.max, missing: pb.need.filter((f) => !cache.has(f)).length });
      if (st.prebakes.length > 10) st.prebakes.shift();
      pb = null;
    }
    function run(my) {
      if (my !== token) return;
      if (!canWork()) { busy = false; return; }
      const w = idleWait(); // an input on the title (the chain goes on, a little later)
      if (w > 0) { deps.defer(() => run(my), w); return; }
      const r = stepOnce();
      if (my !== token) return;
      if (r === 'next' && hasWork()) deps.defer(() => run(my), 0);
      else if (r === 'wait') deps.defer(() => run(my), POLL_MS); // the async compile: poll again soon (one poll a task)
      else if (r !== 'net') busy = false;
    }
    // commit 6B: the cold start's network in parallel and early - the kit (Three, its module evaluation), the env (deps.fetchEnv,
    // the same two requests as kit.fetchEnv) and FIRST's model file - on a quiet screen START_MS after creation, input or not
    // (no task of ours: the steps that use them still run one per task, after the idle rules)
    function prefetch() {
      if (pre || failed || warm || (kit && envData) || isBusy() || deps.now() - created < START_MS) return;
      if (!safe(() => deps.webgl2(), false)) { fail('webgl2'); return; } // again only by reprobe()
      const base = deps.envBase ? safe(() => deps.envBase(), '') : '';
      const early = (f) => { let p; try { p = Promise.resolve(f()); } catch (e) { p = Promise.reject(e); } p.catch(() => {}); return p; };
      pre = { kit: kit ? null : early(() => deps.importKit()), env: deps.fetchEnv && !envData ? early(() => deps.fetchEnv(base)) : null, models: {} };
      if (!pre.kit) pre.kit = Promise.resolve(kit);
      if (!mods.has(FIRST)) pre.models[FIRST] = early(() => deps.importModel(FIRST));
    }
    // the run's plan (quiet screens only: run.act / bossesSeen change around fights, never mid-plan on the battle screen).
    // A changed plan first releases every cached model, queued file and job it does not need, then queues the rest
    function plan() {
      const r = deps.run ? safe(() => deps.run(), null) : null;
      if (!r) return;
      const key = JSON.stringify([r.act, !!r.endless, r.lastBoss || null, r.bossesSeen || [], (r.daily && r.daily.boss) || null]);
      if (key === planKey) return;
      const p = safe(() => actPlan(r), null);
      if (!p) return;
      planKey = key;
      for (const f of cache.files()) if (p.files.indexOf(f) < 0) cache.release(f);
      if (job && p.files.indexOf(job.file) < 0) dropJob(false);
      for (let i = queue.length - 1; i >= 0; i--) if (p.files.indexOf(queue[i]) < 0) queue.splice(i, 1);
      actFiles.clear();
      inst.prebake(p.files);
      const need = p.common.filter((f) => !cache.has(f) && !bad.has(f));
      pb = need.length ? { act: p.act, need, frames: need.reduce((s, f) => s + framesOf(f), 0), t0: null, busy: 0, max: 0 } : null;
    }
    // a size change: every 3D frame dropped and baked again (what was cached or queued, in that order; with a run the
    // plan is made again). Never during a 3D fight: it waits for its end (no 2D / 3D swap mid-fight)
    function applyResize() {
      if (!sizeDirty || fight === '3d') return;
      sizeDirty = false;
      const again = cache.files();
      if (job) again.unshift(job.file);
      dropJob(false);
      for (const f of queue) if (again.indexOf(f) < 0) again.push(f);
      cache.releaseAll();
      queue.length = 0;
      for (const f of again) if (!bad.has(f)) queue.push(f);
      planKey = null;
    }

    const inst = {
      force2D: false, forced: false,
      get state() {
        const g = gate();
        if (g) return g;
        if (failed) return 'failed';
        if (lost) return 'lost';
        return ready ? 'ready' : 'loading';
      },
      pump() {
        if (!gate() && quiet(screen())) { applyResize(); plan(); prefetch(); }
        if (busy || netPending || !canWork() || !idleEnough() || !hasWork()) return;
        busy = true;
        const my = token;
        deps.defer(() => run(my), 0);
      },
      // an input: on the title the chain goes on after TITLE_INPUT_MS (commit 6B); elsewhere it stops after the current task
      input() { lastInput = deps.now(); if (screen() !== TITLE) { token++; busy = false; } },
      prebake(ids) {
        const files = [];
        for (const id of ids || []) {
          const f = fileOf(id);
          if (!f || files.indexOf(f) >= 0) continue;
          files.push(f); actFiles.add(f);
          if (cache.has(f) || bad.has(f) || queue.indexOf(f) >= 0 || (job && job.file === f)) continue;
          queue.push(f);
        }
        nextFiles = files;
        cache.plan({ next: nextFiles, act: Array.from(actFiles) });
      },
      beginFight(enc) {
        let mode = '2d';
        if (!gate()) {
          const l = bakeList(enc);
          if (!l.whole2D && l.files.length && l.files.every((f) => cache.has(f))) mode = '3d';
        }
        // measurement A / B (src/render/measure3d.js): a fight that could be 3D is played 2D when force2D is set
        inst.forced = mode === '3d' && !!inst.force2D;
        if (inst.forced) mode = '2d';
        fight = mode;
        return mode;
      },
      fightMode() { return fight; },
      endFight() { fight = null; applyResize(); },
      resize() { sizeDirty = true; applyResize(); },
      // the 6 programs compile asynchronously (first compileStart to last compileProgram) and this is a quiet screen, where
      // the compile goes on: battle.js holds its 2D box measurer meanwhile (its pixel reads waited 50-575 ms for the GPU
      // process compiling, Edge 12-12). Not on the battle screen: there the fight's own arts must be measured
      compiling() { return !!(cst && cst.started > 0) && !gate() && quiet(screen()); },
      sprite(def) {
        if (fight !== '3d' || !def) return null;
        const e = cache.get(fileOf(typeof def === 'string' ? def : def.id));
        return e ? e.info : null;
      },
      endAct() {
        for (const f of cache.files()) { const e = cache.get(f); if (e && e.info && e.info.tier === 'boss') cache.release(f); }
        actFiles.clear();
        cache.plan({ next: nextFiles, act: [] });
      },
      purge() {
        token++; gen++; busy = false; netPending = false;
        dropJob(false);
        queue.length = 0; actFiles.clear(); nextFiles = [];
        cache.releaseAll();
        kitReset();
        // commit 6B: nothing kept for a later 高 - the env data (~344 KB), the kit and model module refs, the prefetch; all
        // load again (import() / fetch, from the cache) on the next cold start
        kit = null; envData = null; mods.clear(); pre = null;
        step = 0; warm = false; ready = false; failed = false; failWhy = null; lost = false; needReset = false;
        cst = null; asy = null; planKey = null; sizeDirty = false; coldT0 = null; coldMs = null; pb = null;
      },
      // a failed WebGL 2 probe tried again (wake(), back to the page); other failures stay
      reprobe() {
        if (!failed || failWhy !== 'webgl2' || gate()) return false;
        if (!safe(() => deps.webgl2(), false)) return false;
        failed = false; failWhy = null; coldT0 = null;
        return true;
      },
      contextLost() {
        if (needReset || !kit) return;
        lost = true; needReset = true; ready = false;
        token++; busy = false;
        dropJob(true);
      },
      contextRestored() { /* the rebuild runs off the battle screen through pump() (kit.reset() first) */ },
      bytes() { return cache.bytes() + (job ? framesBytes(job.frames) : 0); },
      programs() {
        if (!kit || !R || lost) return 0;
        if (cst) return cst.done; // async compile in flight: the programs finished so far
        return safe(() => kit.programs().total, 0) || 0;
      },
      stats() {
        const queued = queue.filter((f) => !cache.has(f) && !bad.has(f)).length + (job ? 1 : 0);
        return { tasks: st.tasks.slice(), frames: st.frames, resets: st.resets, coldMs, readyAt, coldAt: coldT0, inputAt: lastInput === -Infinity ? null : lastInput,
          asyncCompile: asy, prebakes: st.prebakes.slice(), queued, failWhy };
      },
      // what the controller holds besides frames (commit 6B: 0 / false after purge())
      held() { return { kit: !!kit, envBytes: envData && envData.bin ? envData.bin.byteLength || 0 : 0, mods: mods.size, prefetch: !!pre }; },
    };
    return inst;
  }

  const api = { MODELS, ANIMATED, BUDGET, PAD, LOOP, QUIET, quiet, actPlan, fileOf, framesOf, frameBytes, cacheKey, bakeList, createCache, create };

  // ---------- in the page ----------
  const browser = typeof document !== 'undefined' && typeof location !== 'undefined' && typeof setTimeout === 'function' && typeof setInterval === 'function';
  if (!browser) { G.Model3D = api; return; }

  const siteUrl = (rel) => new URL(rel, document.baseURI).href;
  // the address: '#no3d' -> false (wins over everything, tests), '#3d' -> true, neither -> null (the setting decides)
  function urlFlag() {
    const parts = (String(location.search || '') + '&' + String(location.hash || '')).split(/[?#&]/);
    if (parts.some((p) => p === 'no3d' || p === 'no3d=1')) return false;
    if (parts.some((p) => p === '3d' || p === '3d=1')) return true;
    return null;
  }
  // commit 6B: default on - only a saved model3d false (the menu pill set to 关) turns it off
  function flagOn() {
    const u = urlFlag();
    if (u !== null) return u;
    try { const s = JSON.parse(G.LocalStore.getItem(SETTINGS_KEY) || 'null'); return !(s && s.model3d === false); } catch (e) { return true; }
  }
  // only a success is kept: a failure (maybe transient) is probed again by inst.reprobe() on wake() / back to the page
  let gl2 = false;
  function webgl2() {
    if (gl2) return true;
    try {
      if (typeof WebGL2RenderingContext === 'undefined') return false;
      const c = document.createElement('canvas');
      c.width = c.height = 1;
      const gl = c.getContext('webgl2');
      gl2 = !!gl;
      const lose = gl && gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
    } catch (e) { gl2 = false; }
    return gl2;
  }
  // the protocol and the flag are read once at load (and the flag again on wake()): nothing polls the address or the
  // settings afterwards (idle cost on 低 / flag off: commit 4, tests/render/model3d-idle.test.js)
  const protocol = String(location.protocol);
  let flag = flagOn(), titleRun;
  const high = () => !!(G.Gfx && G.Gfx.high);
  const inst = create({
    now: () => performance.now(),
    screen: () => (G.Screens ? G.Screens.currentName : null),
    defer: (fn, ms) => { setTimeout(fn, ms || 0); },
    high,
    flag: () => flag,
    protocol: () => protocol,
    webgl2,
    importKit: () => import(siteUrl('src/render3d/style-frozen.js')),
    importModel: (f) => import(siteUrl('src/render3d/models/' + f + '.js')),
    envBase: () => siteUrl('src/render3d/'),
    // the env, fetched early in parallel with the kit import (commit 6B): the same two requests and result as kit.fetchEnv
    fetchEnv: (base) => {
      const get = (f, how) => fetch(base + f).then((r) => { if (!r.ok) throw new Error(f + ' ' + r.status); return r[how](); });
      return Promise.all([get('env/room32.json', 'json'), get('env/room32.bin', 'arrayBuffer')]).then(([meta, bin]) => ({ meta, bin }));
    },
    // a card flying (deck / reward) or a screen transition: no task starts; the run whose act is planned
    busy: () => !!((G.UI && G.UI.flying && G.UI.flying.length > 0) || (G.Screens && G.Screens.transition < 1)),
    // (the measurement's 「测预烤」 holds the act plan while it times the 14 normal + elite models on the title)
    // commit 6B: on the title with no run yet, the saved run (read once a visit to the title), so its act bakes there
    run: () => {
      if (G.Model3D && G.Model3D.holdPlan) return null;
      const r = G.Flow ? G.Flow.run : null;
      const title = !!(G.Screens && G.Screens.currentName === 'menu');
      if (r || !title) { titleRun = undefined; return r || null; }
      if (titleRun === undefined) { titleRun = null; try { titleRun = G.Save && G.Save.load ? G.Save.load() : null; } catch (e) { titleRun = null; } }
      return titleRun;
    },
  });
  // a real size change (css size or dpr; not the safe-area insets alone) drops the 3D frames and bakes them again
  let sizeKey = null;
  if (G.Canvas && G.Canvas.onResize) {
    G.Canvas.onResize(() => {
      const C = G.Canvas, k = C.cssW + 'x' + C.cssH + '@' + C.dpr;
      if (sizeKey !== null && k !== sizeKey) inst.resize();
      sizeKey = k;
    });
  }

  // The fight is decided by battle.js boxFirst(cs) (endFight + beginFight at its start). The pump below runs only while
  // 3D can run at all (高 + flag + http(s)): armed at load or by wake() (gfx.js on 低 -> 高; a hash change), disarmed by
  // purge() (gfx.js on 高 -> 低) or as soon as a tick finds 3D impossible. Off the battle screen it ends a fight left over.
  let timer = 0;
  const possible = () => protocol !== 'file:' && flag && high();
  function tick() {
    if (!possible()) { clearInterval(timer); timer = 0; return; }
    try {
      if (inst.fightMode() && (G.Screens ? G.Screens.currentName : null) !== 'battle') inst.endFight();
      inst.pump();
    } catch (e) { /* never break the game loop */ }
  }
  function arm() { if (!timer && possible()) timer = setInterval(tick, 200); }
  const rawPurge = inst.purge;
  inst.purge = function () { if (timer) { clearInterval(timer); timer = 0; } return rawPurge(); };
  inst.wake = function () { flag = flagOn(); inst.reprobe(); arm(); return inst.state; };
  // the flag in force (address or the menu setting, read at load / wake())
  inst.flagged = function () { return !!flag; };
  // commit 6B: 'on' / 'off' when the address forces it ('#3d' / '#no3d'; the menu pill is then disabled), else null
  inst.forced3d = function () { const u = urlFlag(); return u === null ? null : u ? 'on' : 'off'; };

  const onInput = () => inst.input();
  for (const ev of ['keydown', 'pointerdown', 'mousedown', 'touchstart', 'wheel']) {
    try { window.addEventListener(ev, onInput, { capture: true, passive: true }); } catch (e) { /* old browser */ }
  }
  try { window.addEventListener('hashchange', () => inst.wake()); } catch (e) { /* old browser */ }
  // back to the page (iOS: from the background): probe again
  try { document.addEventListener('visibilitychange', () => { if (!document.hidden && inst.state === 'failed') inst.wake(); }); } catch (e) { /* old browser */ }
  arm();

  G.Model3D = Object.assign(inst, api);
})();
