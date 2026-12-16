// FX: turns engine events (architecture.md §7) into a display model + timed animations.
//   G.FX.reset(cs, {withEnemies})  build the display model from a CombatState
//   G.FX.consume(events)           queue engine events (array from cs.events.drain())
//   G.FX.update(dt)                play queued events in order, advance animations (respects hit-stop / slow-mo)
//   G.FX.sync(cs)                  reconcile display model with cs once animations finished
//   G.FX.busy                      true while events/animations are pending
//   G.FX.model                     display model read by G.BattleRender
//
// Timing: every batch passed to consume() is annotated up front (annotate()): each event gets __d (delay after it)
// and optionally __pre (delay before it). Area hits are re-ordered by distance from the area's origin so a wave
// front sweeps across the board; explosions of the same chain generation play together. The whole batch is then
// scaled to a time budget (card play <= ~1.3s) so big turns never turn into "waiting for animations".
(function () {
  const Col = G.Colors;
  const P = G.Particles;
  const L = () => G.Canvas.L;
  const cc = (c, r) => G.Layout.cellCenter(L(), c, r);
  const rnd = (a, b) => a + Math.random() * (b - a);
  const hash01 = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

  const BUDGET_CARD = 0.8, BUDGET_ENEMY = 2.2, BUDGET_OTHER = 1.6;
  const BEAM_SPEED = 2200;       // logical px/s, beam head + hit sweep
  const KILL_TIERS = [5, 12, 20, 30];
  const TIER_WORDS = ['割草！', '横扫！', '屠场！', '清屏！'];
  const COMBO_TIERS = [[35, '清屏', '#ff33aa'], [20, '屠场', '#ff8a2a'], [10, '割草', '#ffe14a'], [0, '', '#ffe14a']];

  let queue = [], wait = 0, hitstopT = 0;
  let shakeA = 0, shakeT = 0, shakeDur = 0, shakeDX = 0, shakeDY = 0, zoomT = 0, zoomA = 0;
  let slowT = 0, slowScale = 1;
  let effects = [], texts = [], banners = [], orbs = [], words = [];
  let action = newAction('enemy', null, '#ff8a2a');
  let flashA = 0, flashColor = '#ffffff', vignette = 0, tintA = 0, tintColor = '#ffffff', borderA = 0;
  let time = 0;
  let sumText = null;
  let decal = null, decalKey = '', decalLive = 0;

  const SCHOOL = Col.school;
  const GRAV = SCHOOL.gravity || '#c46bff'; // m5a gravity violet
  const LASER = SCHOOL.laser || '#ff3d9a'; // m5b laser neon pink
  const TIME = SCHOOL.time || '#f6e3b4'; // time1 时间 gold-white
  const CELL_T = 0.035; // m5b laser: seconds the light needs per cell step (hits land when the light reaches them)
  const BEAM_TAIL = { kill: 1, combo: 1, relicTrigger: 1, dailyTrigger: 1, prism: 1, prismFade: 1, power: 1, energy: 1, draw: 1, block: 1, heal: 1, shuffle: 1, handFull: 1, discard: 1 };
  function newAction(source, target, color, school) { return { source, target, color, school: school || '', hits: 0, kills: 0, dmg: 0, tier: -1, big: false, hs: 0 }; }
  const HITSTOP_PER_ACTION = 0.2; // total freeze-frame budget for one card / enemy turn (keeps plays <= ~1.5s)
  function emptyModel() {
    return {
      enemies: new Map(), enemyList: [], hp: 0, maxHp: 1, hpGhost: 0, block: 0, energy: 0, gold: 0,
      wave: 1, waveTotal: 1, queueCount: 0, queuePreview: [], combo: 0, comboT: 9, comboPulse: 0, comboPopT: 9, turn: 1,
      status: 'playing', units: [], playerFlash: 0, playerPulse: 0, blockPulse: 0, energyPulse: 0,
      drawCount: 0, discardCount: 0, warnT: 0,
      intents: {}, lockUid: null, powers: {}, relics: [], relicFlash: {}, relicCounters: {},
      wells: [], // m5a gravity: [{uid, col, row, turns, r, absorbed, t, pulse, big}] (drawn by BattleRender.drawWells)
      prisms: [], // m5b laser: [{uid, col, row, on, turns, t, pulse, fade}] (drawn by BattleRender.drawPrisms)
      // time1 (new-skills v2.1 E30): queued 重演 ghosts [{id, seq, kind, col, row, uid}], 末日钟 {n, max, amount, pulse},
      // 炉心 threshold (BattleRender.drawQueue / drawTopBar)
      reruns: [], clock: null, heatCap: 0,
    };
  }

  function addEnemy(uid, def, col, row, hp, maxHp, ev) {
    let defObj = FX.enemyDef(def) || {};
    if (ev && (ev.shape || ev.color || ev.tier || ev.name)) {
      defObj = Object.assign({}, defObj);
      for (const k of ['shape', 'color', 'size', 'tier', 'name', 'ranged']) if (ev[k] != null) defObj[k] = ev[k];
    }
    const v = {
      uid, def, defObj, col, row, hp: hp != null ? hp : (defObj.hp || 1), maxHp: maxHp || hp || defObj.hp || 1,
      hpGhost: 0, status: { burn: 0, freeze: 0, shock: 0, weak: 0 }, flash: 0, dying: 0, spawnT: 0, mv: null, lunge: 0, knock: 0, charge: 0,
      atk: ev && ev.atk != null ? ev.atk : defObj.atk, ranged: !!defObj.ranged, seed: Math.random() * 10, shield: (ev && ev.shield) || 0,
      traits: (ev && ev.traits) || defObj.traits || [],
    };
    v.hpGhost = v.hp;
    try { G.BattleRender.prewarm(defObj); } catch (e) { /* ignore */ }
    FX.model.enemies.set(uid, v);
    return v;
  }
  // m5a gravity: display wells follow cs.wells (keeps each well's spin phase)
  function syncWells(m, cs) {
    const src = cs.wells || [];
    m.wells = src.map((w) => {
      const v = m.wells.find((x) => x.uid === w.uid) || { uid: w.uid, t: 1, pulse: 0 };
      return Object.assign(v, { col: w.col, row: w.row, turns: w.turns, r: w.r, absorbed: w.absorbed, big: (w.r || 1) >= 2 });
    });
  }
  // m5b laser: display prisms follow cs.prisms (keeps each prism's spin / grow phase)
  function syncPrisms(m, cs) {
    const src = cs.prisms || [];
    m.prisms = src.map((p) => {
      const v = m.prisms.find((x) => x.uid === p.uid) || { uid: p.uid, t: 1, pulse: 0, fade: 0 };
      return Object.assign(v, { col: p.col, row: p.row, on: p.on, turns: p.turns, fade: 0 });
    });
  }
  // time1 E30: what the time school keeps in cs, mirrored on the display model so a reload (journal replay, then
  // FX.reset + sync) draws the same as the live fight
  function syncTime(m, cs) {
    m.reruns = (cs.reruns || []).map((r) => ({ id: r.id, seq: r.seq, kind: r.kind, col: r.col, row: r.row, uid: r.uid }));
    const k = cs.clock;
    m.clock = k ? Object.assign(m.clock || { pulse: 0 }, { n: k.n, max: k.max || 8, amount: k.amount }) : null;
    m.heatCap = cs.heatCap || 0;
  }
  // per enemy: 引信 (turns left) / 封雷 (stored lightning) / 停摆 / 时间免疫 as display-only status keys (drawn in the
  // status row, BattleRender STATUS_KEYS), a delayed boss (延后 on its intent). Immunity is not shown while halted: the
  // halt icon already says this turn's state, the faded clock appears once the halt is spent.
  function enemyTime(v, e, cs) {
    const T = G.Time;
    const halted = e.halt != null && e.halt === cs.turn;
    const imm = T && T.immune ? T.immune(cs, e) : e.timeGuard != null && cs.turn <= e.timeGuard;
    v.status.halt = halted ? 1 : 0;
    v.status.tguard = imm && !halted ? 1 : 0;
    v.status.sealed = e.sealed || 0;
    const f = (cs.fuses || []).find((x) => x.on === e.uid);
    v.status.fuse = f ? f.turns : 0; v.fuseAmt = f ? f.amount : 0;
    v.delayed = e.delayed != null && e.delayed === cs.turn;
  }
  function waveTotal(cs) { return Array.isArray(cs.waves) ? cs.waves.length : (cs.waves | 0) || 1; }
  // the body of an enemy (hits, sparks, numbers): on the perspective board the centre of its standing art, with .foot =
  // the ground under it (G.BattleRender.bodyPos); enemyPos on the flat board
  function enemyXY(e) { return G.BattleRender.bodyPos(L(), e); }
  // 3D 阶段 1: the ground y under a point from enemyXY / cc (rings lying on the floor, stains, flares rising off it);
  // on the flat board (no .foot) the point itself, as before
  function groundY(p) { return p.foot != null ? p.foot : p.y; }
  // 3D 阶段 1: lay a ring / vortex on the floor at a ground point (the camera's squash there; nothing on the flat board)
  function onGround(f, p) { const Lr = L(); if (f && !G.Layout.isFlat(Lr)) f.ga = f.flat = G.Layout.groundAspect(Lr, Math.max(0, Math.min(Lr.board.rows, G.Layout.unproject(Lr, p.x, p.y).v))); return f; }
  function posOf(ev) {
    const e = ev.uid != null ? FX.model.enemies.get(ev.uid) : null;
    if (e) return enemyXY(e);
    if (ev.col != null) return cc(ev.col, ev.row);
    return { x: L().player.x, y: L().board.y + L().board.h / 2 };
  }
  function aliveCount() { let n = 0; for (const e of FX.model.enemies.values()) if (e.dying <= 0) n++; return n; }

  // ---------- effect primitives ----------
  const MAX_NUMS = 26; // live damage numbers on screen; beyond this only crits / kills get their own (Σ carries the rest)
  function liveNums() { let n = 0; for (const t of texts) if (t.merge) n++; return n; }
  function addText(x, y, str, o) {
    if (o.uid != null || o.ck != null) {
      // merge repeated damage on the same enemy within 150ms, or on the same cell within ~one frame, into one growing number
      for (let i = texts.length - 1; i >= 0; i--) {
        const t = texts[i];
        if (t.merge && ((o.uid != null && t.uid === o.uid && t.t < 0.15) || (o.ck != null && t.ck === o.ck && t.t < 0.05))) { t.val += o.val; t.str = String(t.val) + (o.crit || t.crit ? '!' : ''); t.t = 0; t.pt = 0.04; t.size = Math.max(t.size, o.size) + 1.5; if (o.crit) { t.crit = true; t.color = o.color; t.glow = o.glow; } if (o.kill) t.color = o.color; return t; }
      }
    }
    if (texts.length > 90) texts.shift();
    const arc = o.arc !== false && o.val != null;
    if (o.val != null && !o.crit && !o.kill && liveNums() >= MAX_NUMS) return null;
    const t = { x: x + rnd(-7, 7), y, str: String(str), size: o.size || 15, color: o.color || '#ffffff', stroke: o.stroke || 'rgba(20,0,30,0.9)', t: 0, pt: 0, life: o.life || 0.85, vy: arc ? (o.crit ? -190 : -150) - rnd(0, 30) : (o.vy || -46), vx: arc ? rnd(-45, 45) : 0, grav: arc ? 420 : 0, el: o.crit ? 1 : 0.65, glow: o.glow, alpha: o.alpha || 1, uid: o.uid, ck: o.ck, val: o.val, merge: o.val != null, crit: o.crit };
    texts.push(t);
    return t;
  }
  function fx(o) { o.t = o.delay ? -o.delay : 0; effects.push(o); return o; }
  function ring(x, y, r0, r1, life, color, width, delay) { return fx({ k: 'ring', x, y, r0, r1, life, color, width: width || 4, delay }); }
  // visual-1 2.5D: a shockwave lying on the ground plane (flattened ellipse) under an enemy, and a vertical flare
  // column rising out of a blast / kill
  // 画质 (src/render/gfx.js): HI() = 高. In 低 every visual-1 addition below falls back to the m5c effect (a plain ring,
  // no flare / debris / school signature / boss entrance / slam combo pop) and ART() is null (no G.EnemyArt colours)
  const HI = () => !G.Gfx || G.Gfx.high;
  const ART = () => (G.Gfx ? G.Gfx.art() : G.EnemyArt);
  // 3D 阶段 1: on the perspective board y is the ground itself (groundY) and the ring is squashed by the camera there
  // (Layout.groundAspect: the far rows flatter than the near ones)
  function groundRing(x, y, r0, r1, life, color, width, delay) {
    if (!HI()) return ring(x, y, r0, r1, life, color, width, delay);
    const Lr = L();
    if (!G.Layout.isFlat(Lr)) { const f = ring(x, y, r0, r1, life, color, width, delay); f.flat = G.Layout.groundAspect(Lr, Math.max(0, Math.min(Lr.board.rows, G.Layout.unproject(Lr, x, y).v))); return f; }
    const f = ring(x, y + Lr.board.cell * 0.28, r0, r1, life, color, width, delay); f.flat = 0.42; return f;
  }
  function flare(x, y, h, w, color, life) { if (!HI()) return null; return fx({ k: 'flare', x, y: G.Layout.isFlat(L()) ? y + L().board.cell * 0.28 : y, h, w, color, life: life || 0.36 }); }
  // debris chunks that arc up, fall, bounce once and settle with a contact shadow (particles.js kind 'debris')
  function debris(x, y, color, n, cell) { if (HI()) P.burst(x, y + cell * 0.2, { n, color, kind: 'debris', speed: [50, 190], up: [170, 360], size: [2.5, 5], life: [0.65, 1], drag: 1.2 }); }
  function cellFlash(cells, color, life) { return fx({ k: 'cells', cells: cells.map(c => ({ col: c.col, row: c.row })), color, life: life || 0.35 }); }
  function lightning(points, color, hop) { return fx({ k: 'bolt', pts: points, color, hop, life: hop * points.length + 0.3, jit: [], jt: -1 }); }
  function projectile(x0, y0, x1, y1, color, dur) { return fx({ k: 'proj', x0, y0, x1, y1, color, life: dur || 0.16 }); }
  // beam whose head travels from (x0,y0) to (x1,y1) at BEAM_SPEED, then fades with an afterglow
  function beam(x0, y0, x1, y1, width, color) {
    const head = Math.max(0.06, Math.hypot(x1 - x0, y1 - y0) / BEAM_SPEED);
    return fx({ k: 'beam', x0, y0, x1, y1, width, color, head, life: head + 0.45 });
  }
  function banner(text, sub, color, life, big, priority, delay, yk) {
    // mutually exclusive per slot; a priority banner (清屏 / 首领击破) is never cut: later ones queue behind it.
    // delay: extra wait (the victory banner waits for the combo pop / tier word to finish instead of stacking on them)
    let wait = delay || 0;
    for (const b of banners) {
      if (!!b.big !== !!big) continue;
      if (b.priority) wait = Math.max(wait, b.life - b.t - 0.1);
      else if (!priority || b.t >= 0) b.t = Math.max(b.t, b.life - 0.12);
    }
    banners.push({ text, sub, color, t: -wait, life: life || 1.1, big, priority, yk }); // yk: big banner height (board fraction)
  }
  function bigWord(text, x, y, color) {
    if (words.length > 3) words.shift();
    const Lr = L();
    words.push({ text, x: Math.max(70, Math.min(Lr.W - 70, x)), y: Math.max(Lr.board.y + 30, y), color, t: 0, life: 0.65 });
  }

  // shake: optional direction (unit vector) makes it a directional kick with fast spring-back
  function shake(a, d, dx, dy) {
    if (FX.reduceFlash) a *= 0.6;
    const cur = shakeT > 0 ? shakeA * (shakeT / shakeDur) : 0;
    if (a >= cur) { shakeA = a; shakeT = shakeDur = d; shakeDX = dx || 0; shakeDY = dy || 0; }
  }
  function hitstop(s) {
    const room = HITSTOP_PER_ACTION - action.hs;
    if (room <= 0.005) return;
    s = Math.min(s, room);
    if (s > hitstopT) { action.hs += s - Math.max(0, hitstopT); hitstopT = s; }
  }
  function zoomPunch(a) { if (FX.reduceFlash) a *= 0.5; zoomA = Math.max(zoomA * (zoomT / 0.12), a); zoomT = 0.12; } // visual-1: 减少闪光 halves the camera punch
  function slowmo(scale, dur) { slowScale = scale; slowT = dur; }

  function areaKind(ev) {
    let k = ev.kind;
    if (k && typeof k === 'object') k = k.type;
    if (k) return k;
    const cs = ev.cells || [];
    if (cs.length >= 20) return 'all';
    if (cs.length > 1 && cs.every(c => c.col === cs[0].col)) return 'lane';
    if (cs.length > 1 && cs.every(c => c.row === cs[0].row)) return 'row';
    return 'cells';
  }
  function unitDef(ev) {
    const u = FX.model.units.find(x => x.uid === ev.uid);
    return (G.Data && G.Data.units && G.Data.units[(u && u.unit) || ev.unit]) || null;
  }
  // a unit whose shot is a whole-column status spray (flame_turret: fire [{op:'status', area:'lane', status:'burn'}])
  function jetUnit(ev) {
    const d = unitDef(ev), f = d && (Array.isArray(d.fire) ? d.fire[0] : d.fire);
    if (!f || f.area !== 'lane') return false;
    return f.op === 'status' || d.id === 'flame_turret';
  }
  const STATUS_FX = { freeze: '#7fe8ff', burn: '#ff8a2a', shock: '#c58bff' };
  const PLASMA = '#ff6ad0', HOLO = '#5ff8ff', OVERFLOW = '#ffb066'; // ns1a
  function cardSchool(card) { try { const d = card && FX.cardDef(card); return (d && d.school) || ''; } catch (e) { return ''; } }
  // visual-1: each school leaves its own signature in every kill (cheap: a few particles / one effect; thinned when mowing)
  function schoolKill(p, color, cell, many, kdx, kdy) {
    const sc = HI() ? action.school : '', n = many ? 0.5 : 1;
    if (sc === 'fire') {
      P.burst(p.x, p.y, { n: 5 * n, color: '#ffb04a', kind: 'ember', speed: [20, 80], size: [5, 10], grav: -160, life: [0.45, 0.9], angle: -Math.PI / 2, spread: 1.8 });
      if (action.kills < 6) P.burst(p.x, p.y, { n: 1, color: '#e8501a', kind: 'glow', speed: [0, 0], life: [0.35, 0.45], size: [cell * 0.8, cell] });
    } else if (sc === 'frost') {
      P.burst(p.x, p.y, { n: 6 * n, color: '#dff8ff', kind: 'shard', speed: [120, 320], size: [3, 6], life: [0.35, 0.7], drag: 2.5 });
      if (!many) fx({ k: 'crack', x: p.x, y: p.y, r: cell * 0.6, n: 5, seed: Math.random() * 100, life: 0.35 });
    } else if (sc === 'lightning') {
      if (effects.length < 140) { const a = Math.random() * 6.28, r = cell * (0.7 + Math.random() * 0.4); lightning([{ x: p.x, y: p.y }, { x: p.x + Math.cos(a) * r * 0.5 + rnd(-6, 6), y: p.y + Math.sin(a) * r * 0.5 + rnd(-6, 6) }, { x: p.x + Math.cos(a) * r, y: p.y + Math.sin(a) * r }], '#fff27a', 0.02); }
      P.burst(p.x, p.y, { n: 6 * n, color: '#ffe14a', kind: 'spark', speed: [260, 620], life: [0.08, 0.22], drag: 3 });
    } else if (sc === 'mech') {
      for (let i = 0; i < (many ? 2 : 4); i++) P.add(p.x, p.y, rnd(-160, 160) + kdx * 120, rnd(-260, -80), rnd(0.5, 0.8), rnd(3, 6), rnd(0, 6), rnd(-18, 18), 'edge', i % 2 ? '#c8d4e8' : '#7dff8a', 620, 1.2);
      P.burst(p.x, p.y, { n: 4 * n, color: '#ffcf4a', kind: 'spark', speed: [200, 480], life: [0.1, 0.25], drag: 3 });
    } else if (sc === 'gravity') {
      ring(p.x, p.y, cell * 0.95, 3, 0.22, GRAV, 4);
      P.burst(p.x, p.y, { n: 1, color: '#1a0030', kind: 'glow', speed: [0, 0], life: [0.25, 0.3], size: [cell * 0.5, cell * 0.6] });
    } else if (sc === 'laser') {
      P.burst(p.x, p.y, { n: 4 * n, color: '#ff9ad0', kind: 'spark', speed: [380, 700], life: [0.1, 0.22], angle: 0, spread: 0.15 });
      P.burst(p.x, p.y, { n: 4 * n, color: '#ff9ad0', kind: 'spark', speed: [380, 700], life: [0.1, 0.22], angle: Math.PI, spread: 0.15 });
    }
  }
  function cardColor(card) {
    try { const d = card && FX.cardDef(card); if (d) return SCHOOL[d.school] || '#44eeff'; } catch (e) { /* ignore */ }
    return '#44eeff';
  }

  // ---------- geometric shatter ----------
  function shapeVerts(shape, r) {
    const v = [];
    switch (shape) {
      case 'triangle': v.push([-r * 0.95, -r * 0.62], [r * 0.95, -r * 0.62], [0, r * 0.95]); break;
      case 'hex': for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; v.push([Math.cos(a) * r, Math.sin(a) * r]); } break;
      case 'square': v.push([-r * 0.72, -r * 0.72], [r * 0.72, -r * 0.72], [r * 0.72, r * 0.72], [-r * 0.72, r * 0.72]); break;
      case 'circle': for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; v.push([Math.cos(a) * r * 0.85, Math.sin(a) * r * 0.85]); } break;
      case 'star': for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; v.push([Math.cos(a) * rr, Math.sin(a) * rr]); } break;
      case 'cross': { const a = r * 0.32, b = r * 0.9; v.push([-a, -b], [a, -b], [b, -a], [b, a], [a, b], [-a, b], [-b, a], [-b, -a]); break; }
      default: v.push([0, -r], [r * 0.78, 0], [0, r], [-r * 0.78, 0]);
    }
    return v;
  }
  function shatter(x, y, shape, color, r, bx, by, spd) {
    const v = shapeVerts(shape, r);
    bx = (bx || 0) * 140; by = (by || 0) * 140; spd = spd || 1;
    for (let i = 0; i < v.length; i++) {
      const a = v[i], b = v[(i + 1) % v.length];
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const d = Math.hypot(mx, my) || 1, sp = rnd(170, 340) * spd;
      P.add(x + mx, y + my, mx / d * sp + bx + rnd(-40, 40), my / d * sp + by + rnd(-40, 40), rnd(0.45, 0.85), len / 2 * 1.15, Math.atan2(b[1] - a[1], b[0] - a[0]), rnd(-14, 14), 'edge', color, 120, 2.2);
    }
  }

  // ---------- decals (residue left on the board, fades over ~2.5s) ----------
  function decalCanvas() {
    const Lr = L(), px = G.Canvas.px(), b = Lr.board;
    const key = px.toFixed(3) + '|' + b.cell;
    if (!decal || decalKey !== key) {
      decal = G.Canvas.makeCanvas(b.w * px, b.h * px);
      decal.g = decal.getContext('2d');
      decalKey = key; decalLive = 0;
    }
    return decal;
  }
  function stain(x, y, color, rad, dots) {
    const d = decalCanvas(), g = d.g, Lr = L(), b = Lr.board, px = G.Canvas.px();
    g.setTransform(px, 0, 0, px, -b.x * px, -b.y * px);
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.28;
    // 3D 阶段 1: a stain lies on the floor - squashed by the camera on the perspective board
    const ga = G.Layout.isFlat(Lr) ? 1 : G.Layout.groundAspect(Lr, Math.max(0, Math.min(b.rows, G.Layout.unproject(Lr, x, y).v)));
    g.drawImage(G.Canvas.glow(color), x - rad, y - rad * ga, rad * 2, rad * 2 * ga);
    g.globalAlpha = 0.8; g.fillStyle = color;
    for (let i = 0; i < (dots || 0); i++) { const a = Math.random() * 6.28, r = Math.random() * rad * 0.9; g.fillRect(x + Math.cos(a) * r, y + Math.sin(a) * r * ga, 1.6, 1.6); }
    g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    decalLive = 3;
  }

  // ---------- batch annotation (timing) ----------
  const BASE = {
    waveStart: 0.45, push: 0.03, cardPlayed: 0.1, status: 0, burnTick: 0.02, kill: 0, combo: 0, explode: 0, shatter: 0,
    enemyAttack: 0.13, playerHit: 0.12, block: 0.08, heal: 0.06, shuffle: 0.04, power: 0.12, summon: 0.12, unitFire: 0.12,
    turnStart: 0.25, enemyTurn: 0.35, won: 0.3, lost: 0.3, relicTrigger: 0.05, dailyTrigger: 0.05, draw: 0, discard: 0, energy: 0, combatStart: 0,
    gravity: 0.08, collide: 0.02, wellSpawn: 0.25, wellTick: 0.12, wellCollapse: 0.3, // m5a gravity
    prism: 0.04, prismFade: 0.02, // m5b laser (beam timing comes from annotate)
    mirror: 0.16, overflow: 0.12, evolve: 0.08, // ns1a 全息投影 / 溢流 / 演化弹头
    // time1 (new-skills v2.1): moves read one after another, blasts / the clock get a beat
    rewind: 0.06, rewindFail: 0.03, timeImmune: 0.02, bossDelay: 0.1, halt: 0.04, haltImmune: 0.02, advance: 0.05,
    rerun: 0.14, replay: 0.12, rerunQueued: 0.04, fuse: 0.03, fuseBlast: 0.12, clockRing: 0.25, overheat: 0.1,
    slide: 0.08, slideHit: 0.02, unitScrap: 0.06, unitBlast: 0.12, repelWave: 0.08, repel: 0.04, launch: 0.1,
    launchHit: 0.02, knockback: 0.04, rotate: 0.2, sealed: 0.02,
  };
  const AREA_LEAD = { all: 0.14, lane: 0.05, pierce: 0.05, row: 0.05 };
  function annotate(batch) {
    const Lr = L();
    const out = [];
    let target = null, i = 0;
    // 1) reorder hit groups after each area event by distance from its origin
    while (i < batch.length) {
      const ev = batch[i++];
      out.push(ev);
      if (ev.type === 'cardPlayed') target = ev.target || null;
      // fx-3: a lane unit (flame turret) sweeps its column like a lane beam: unitFire{cells} + status events, no area
      const jet = ev.type === 'unitFire' && jetUnit(ev);
      if (jet) ev.__jet = true;
      // m5b laser: each hit lands when the light reaches it (hits[].at = cell steps from the origin, CELL_T per step);
      // relic pings from onRefract come before the first hit
      if (ev.type === 'beam') {
        const at = {};
        for (const h of ev.hits || []) at[h.uid] = h.at;
        const units = [];
        while (i < batch.length) {
          const t = batch[i].type;
          if (t === 'hit' || t === 'status') {
            const u = [batch[i++]];
            while (i < batch.length && BEAM_TAIL[batch[i].type]) u.push(batch[i++]);
            units.push(u);
          } else if (!units.length && BEAM_TAIL[t]) out.push(batch[i++]);
          else break;
        }
        ev.__cellT = CELL_T;
        if (!units.length) { let end = 0; for (const s of ev.segs || []) end = Math.max(end, s.at + s.len); ev.__d = Math.min(0.3, end * CELL_T * 0.6); continue; }
        const keyed = units.map((u, idx) => ({ u, idx, d: at[u[0].uid] != null ? at[u[0].uid] : 0 }));
        keyed.sort((a, c) => a.d - c.d || a.idx - c.idx);
        ev.__d = Math.max(0.03, keyed[0].d * CELL_T);
        let prev = null;
        keyed.forEach((x) => { if (prev) prev.u[prev.u.length - 1].__d = (x.d - prev.d) * CELL_T; prev = x; });
        prev.u[prev.u.length - 1].__d = 0.02;
        for (const x of keyed) for (const e of x.u) { out.push(e); if (e.__d == null) e.__d = 0; }
        continue;
      }
      if ((ev.type !== 'area' && !jet) || !ev.cells || !ev.cells.length) continue;
      const k = jet ? 'lane' : areaKind(ev);
      const units = [];
      while (i < batch.length && (batch[i].type === 'hit' || batch[i].type === 'status')) {
        const u = [batch[i++]];
        while (i < batch.length && (batch[i].type === 'kill' || batch[i].type === 'combo')) u.push(batch[i++]);
        units.push(u);
      }
      if (!units.length) continue;
      // fx-3: thaw_burst (convert freeze -> burn) = freeze status with a negative delta right after the area
      if (ev.type === 'area' && units.some(u => u[0].type === 'status' && u[0].status === 'freeze' && u[0].added < 0)) ev.__thaw = true;
      const pl = Lr.player, b = Lr.board;
      let dist, speed = 700;
      const cpos = (e) => cc(e.col != null ? e.col : (FX.model.enemies.get(e.uid) || {}).col || 0, e.row != null ? e.row : (FX.model.enemies.get(e.uid) || {}).row || 0);
      if (k === 'all') { dist = (e) => { const p = cpos(e); return Math.hypot(p.x - pl.x, p.y - pl.y); }; speed = 1100; }
      else if (k === 'lane' || k === 'pierce') { dist = (e) => b.y + b.h - cpos(e).y; speed = BEAM_SPEED; }
      else if (k === 'row') { dist = (e) => cpos(e).x - b.x; speed = BEAM_SPEED; }
      else if (k === 'random' || !target) { dist = null; }
      else { const tp = cc(target.col, target.row); dist = (e) => { const p = cpos(e); return Math.hypot(p.x - tp.x, p.y - tp.y); }; speed = 520; }
      ev.__origin = k;
      if (dist) {
        const keyed = units.map((u, idx) => ({ u, idx, d: dist(u[0]) }));
        keyed.sort((a, c) => a.d - c.d || a.idx - c.idx);
        let prev = null;
        keyed.forEach((x) => { if (prev) prev.u[prev.u.length - 1].__d = Math.max(0, (x.d - prev.d) / speed); prev = x; });
        prev.u[prev.u.length - 1].__d = 0.02;
        // jets: the first status lands when the flame head reaches the first enemy
        if (jet) ev.__d = Math.min(0.3, 0.04 + keyed[0].d / BEAM_SPEED);
        for (const x of keyed) for (const e of x.u) { out.push(e); if (e.__d == null) e.__d = 0; }
      } else {
        for (const u of units) { for (const e of u) { out.push(e); if (e.__d == null) e.__d = 0; } u[u.length - 1].__d = 0.03; }
      }
    }
    // 2) default delays, chain hop timing, explosion generations
    let chainLeft = 0, gen = 0, lastExplGen = -1;
    const killGen = {};
    for (let j = 0; j < out.length; j++) {
      const ev = out[j], next = out[j + 1];
      if (ev.type === 'cardPlayed' || ev.type === 'enemyTurn' || ev.type === 'turnStart') { gen = 0; lastExplGen = -1; }
      if (ev.type === 'area') { gen = 0; if (ev.__d == null) ev.__d = AREA_LEAD[areaKind(ev)] || 0.03; continue; }
      if (ev.type === 'chain') {
        gen = 0; chainLeft = (ev.path || []).length; ev.__d = 0.05;
        // fx-3: chain{status} (frost_arc / plasma_arc): each jump is status then hit; tint the bolt by that status
        // (scan the chain's own events; a status counts only when it lands on a cell of the path, so a resisted
        // first jump or an unrelated trigger doesn't decide the colour)
        const onPath = new Set((ev.path || []).map(c => c.col + ',' + c.row));
        for (let q = j + 1, hits = 0; q < out.length && hits < chainLeft; q++) {
          const n = out[q];
          if (n.type === 'hit') { hits++; continue; }
          if (n.type === 'chain' || n.type === 'cardPlayed' || n.type === 'area') break;
          if (n.type === 'status' && n.added > 0) {
            const e = FX.model.enemies.get(n.uid);
            if (!e || onPath.has(e.col + ',' + e.row)) { ev.__st = n.status; break; }
          }
        }
        continue;
      }
      if (ev.type === 'explode' || ev.type === 'shatter') {
        const g = (killGen[ev.col + ',' + ev.row] || 0) + 1;
        ev.__gen = g;
        if (ev.type === 'shatter' && g !== lastExplGen) ev.__newGen = true;
        ev.__pre = g === lastExplGen ? 0.02 : 0.075;
        lastExplGen = g; gen = g;
        ev.__d = 0;
        continue;
      }
      if (ev.type === 'kill') { killGen[ev.col + ',' + ev.row] = gen; }
      if (ev.type === 'hit') {
        if (chainLeft > 0) { chainLeft--; ev.__d = 0.065; continue; }
        if (ev.__d == null) ev.__d = gen > 0 ? 0.004 : 0.012;
        continue;
      }
      if (ev.__d != null) continue;
      if (ev.type === 'spawn') { ev.__d = next && next.type === 'spawn' ? (out.length > 30 ? 0.012 : 0.018) : 0.24; continue; }
      if (ev.type === 'move') { ev.__d = next && next.type === 'move' ? 0 : 0.26; continue; }
      // m5a gravity: a pull sweep slides together; the last one waits for the slide before the collisions land
      if (ev.type === 'pull') { ev.__d = next && next.type === 'pull' ? 0.01 : 0.17; continue; }
      ev.__d = BASE[ev.type] != null ? BASE[ev.type] : 0;
      // grunt-ship: a ship's attack is its missiles' flight (drop out, light, arc in) - the playerHit after it waits for them
      if (ev.type === 'enemyAttack' && G.ShipArt) {
        // (only a ship that has been drawn - its wingtips are known - and is not spawning: else the old bolt, old beat)
        const ae = FX.model.enemies.get(ev.uid), ad = ae && ae._dr && ae.spawnT >= 1 && HI() && G.ShipArt.attackDur(ae.defObj);
        if (ad) ev.__d = ad;
      }
    }
    // 3) time budget
    let est = 0;
    for (const ev of out) est += (ev.__d || 0) + (ev.__pre || 0);
    const budget = out.some(e => e.type === 'cardPlayed') ? BUDGET_CARD : out.some(e => e.type === 'enemyTurn') ? BUDGET_ENEMY : BUDGET_OTHER;
    if (est > budget) {
      const k = budget / est;
      for (const ev of out) { if (ev.__d) ev.__d *= k; if (ev.__pre) ev.__pre *= k; if (ev.__cellT) ev.__cellT *= k; }
    }
    // fx-3: shatter chains are the frost climax: every new generation keeps a readable beat (<= +0.75 s in total)
    const sg = out.filter(e => e.__newGen);
    if (sg.length > 1) {
      const floor = Math.min(0.085, 0.75 / sg.length);
      for (const e of sg) e.__pre = Math.max(e.__pre || 0, floor);
    }
    return out;
  }

  // ---------- event handlers (side effects only; timing comes from annotate) ----------
  function killTier(p) {
    const n = action.kills;
    let t = -1;
    for (let i = 0; i < KILL_TIERS.length; i++) if (n >= KILL_TIERS[i]) t = i;
    if (t <= action.tier) return;
    action.tier = t;
    action.hs = Math.max(0, action.hs - 0.06); // tier moments always get their freeze
    hitstop([0.05, 0.07, 0.09, 0.12][t]);
    const Lr = L(), o = action.target ? cc(action.target.col, action.target.row) : { x: Lr.player.x, y: Lr.player.y };
    const dx = p.x - o.x, dy = p.y - o.y, d = Math.hypot(dx, dy) || 1;
    shake(6 + t * 3.5, 0.24 + t * 0.06, dx / d, dy / d);
    zoomPunch(0.015 + 0.01 * t);
    // shockwave pushing out from the tier kill, bigger every tier
    const cell = Lr.board.cell;
    groundRing(p.x, groundY(p), 8, cell * (2 + t * 1.3), 0.4 + t * 0.05, action.color, 8 + t * 3);
    ring(p.x, p.y, 4, cell * (1.3 + t * 0.9), 0.3, '#ffffff', 3 + t);
    if (t >= 1 && !FX.reduceFlash) { flashA = Math.max(flashA, 0.35 + t * 0.15); flashColor = action.color; }
    bigWord(TIER_WORDS[t], p.x, p.y - 20, action.color);
    G.Audio.play('tier', { tier: t });
    if (!FX.reduceFlash) { tintA = 0.35; tintColor = action.color; }
  }
  function clearMoment() {
    const Lr = L(), b = Lr.board;
    slowmo(0.5, 0.24);
    ring(Lr.player.x, Lr.player.y, 10, Math.hypot(b.w, b.h) * 1.1, 0.7, '#ffd84a', 12);
    ring(Lr.player.x, Lr.player.y, 10, Math.hypot(b.w, b.h) * 0.9, 0.55, '#ffffff', 4);
    borderA = 1;
    P.recolor('#ffd84a', 60);
    for (let i = 0; i < 4; i++) P.burst(rnd(b.x, b.x + b.w), rnd(b.y, b.y + b.h), { n: 6, color: '#ffd84a', kind: 'ember', speed: [10, 50], size: [6, 10], grav: -90, life: [0.6, 1.1] });
    banner('清  屏', action.kills + ' 杀', '#ffd84a', 1.3, true, true);
    zoomPunch(0.035);
    shake(10, 0.35);
    G.Audio.play('clear');
    clearAt = time;
  }
  let clearAt = -9;
  // boss kill (polish-1): freeze-frame, then slow motion while the boss outline breaks into glowing edges
  function bossDown(p, e) {
    const Lr = L(), cell = Lr.board.cell, color = e.defObj.color || '#ff33aa', shape = e.defObj.shape || 'star';
    FX.model.bossDown = true;
    hitstopT = Math.max(hitstopT, 0.16);
    slowmo(0.3, 0.75);
    for (let i = 0; i < 3; i++) shatter(p.x, p.y, shape, i === 1 ? '#ffffff' : color, cell * (0.7 + i * 0.35), 0, 0, 1.4 + i * 0.4);
    groundRing(p.x, groundY(p), 10, Math.hypot(Lr.board.w, Lr.board.h), 0.9, color, 14);
    flare(p.x, groundY(p), cell * 4, cell * 1.4, color, 0.8);
    debris(p.x, p.y, color, 22, cell);
    ring(p.x, p.y, 6, Math.hypot(Lr.board.w, Lr.board.h) * 0.7, 0.7, '#ffffff', 5, 0.08);
    P.burst(p.x, p.y, { n: 40, color, kind: 'shard', speed: [160, 620], size: [4, 9], life: [0.6, 1.3], drag: 1.5 });
    P.burst(p.x, p.y, { n: 2, color: '#ffffff', kind: 'glow', speed: [0, 0], life: [0.4, 0.5], size: [140, 170] });
    if (!FX.reduceFlash) { flashA = 1; flashColor = '#ffffff'; tintA = 0.6; tintColor = color; }
    borderA = 1;
    shake(14, 0.55);
    zoomPunch(0.05);
    banner('首领击破', e.defObj.name || '', '#ff33aa', 1.6, true, true);
    G.Audio.play('bossDown');
  }

  // fx-3 骤融 on one enemy: the ice shell melts (battle.js draws it fading / swelling / turning orange while thawT > 0),
  // shards drop, steam puffs rise; the burn status right after adds the flame
  function thawAt(e) {
    const p = enemyXY(e), cell = L().board.cell;
    e.thawT = 1;
    P.burst(p.x, p.y, { n: 6, color: '#bff4ff', kind: 'shard', speed: [30, 110], size: [2, 4], grav: 320, life: [0.35, 0.6], angle: Math.PI / 2, spread: 2.4 });
    P.burst(p.x, p.y - 4, { n: 3, color: '#cfeaff', kind: 'glow', speed: [10, 40], size: [cell * 0.22, cell * 0.32], grav: -70, life: [0.45, 0.75], angle: -Math.PI / 2, spread: 1.3, drag: 1.5 });
    ring(p.x, p.y, cell * 0.2, cell * 0.62, 0.26, '#9fe6ff', 3);
    ring(p.x, p.y, cell * 0.1, cell * 0.78, 0.32, '#ff8a2a', 4, 0.08);
  }
  // fx-3 flame turret: a fire jet climbing the whole column (the burn statuses follow the head, see annotate)
  function flameJet(ev, u, color) {
    const Lr = L(), b = Lr.board, cell = b.cell;
    const col = ev.cells[0].col, top = Math.min.apply(null, ev.cells.map(c => c.row));
    // 3D 阶段 1: the column's foot (near edge) and the top cell's far edge, through the board camera
    const foot = G.Layout.pt(Lr, col + 0.5, b.rows, 0), tip = G.Layout.pt(Lr, col + 0.5, top, 0);
    const x = foot.x, by = foot.y, y1 = tip.y + 4;
    const sx = u ? u.x : Lr.player.x, sy = u ? u.y - 6 : Lr.player.y;
    fx({ k: 'muzzle', x0: sx, y0: sy, x1: x, y1: by, color, life: 0.16 });
    const head = Math.max(0.06, (by - y1) / BEAM_SPEED);
    fx({ k: 'flame', x, x1: tip.x, y0: by, y1, w: cell * 0.46, color, head, life: head + 0.5, seed: Math.random() * 100 });
    P.burst(x, by - 6, { n: 8, color: '#ffcf4a', kind: 'spark', speed: [120, 320], life: [0.12, 0.3], angle: -Math.PI / 2, spread: 1.6 });
    P.burst(x, by, { n: 1, color, kind: 'glow', speed: [0, 0], life: [0.25, 0.3], size: [cell * 0.9, cell] });
    for (let i = 0; i < 7; i++) {
      const yy = rnd(y1, by);
      P.burst(x + rnd(-cell * 0.3, cell * 0.3), yy, { n: 1, color: i % 2 ? '#ff7a1a' : '#ffcf4a', kind: 'ember', speed: [10, 40], size: [5, 10], grav: -150, life: [0.4, 0.8], angle: -Math.PI / 2, spread: 1 });
    }
    for (const c of ev.cells) { const m = FX.model; for (const e of m.enemies.values()) if (e.col === c.col && e.row === c.row && e.dying <= 0) { const q = enemyXY(e); stain(q.x, groundY(q), '#ff5a1a', cell * 0.5, 4); } }
    shake(3.5, 0.14, 0, -1);
    G.Audio.play('flame');
  }
  let lastFullToast = -9;

  // time1: an enemy moved by the time / slide / repel ops - the sprite glides from the old cell (v.mv), with a trail
  function timeMove(ev, dur, color, rewound) {
    const v = FX.model.enemies.get(ev.uid);
    if (!v || !ev.from || !ev.to) return;
    v.mv = { from: ev.from, t: 0, dur }; v.col = ev.to.col; v.row = ev.to.row;
    if (!color) return;
    const a = cc(ev.from.col, ev.from.row), b = cc(ev.to.col, ev.to.row);
    fx({ k: 'trail', x0: a.x, y0: a.y, x1: b.x, y1: b.y, color, life: 0.34 });
    if (rewound) P.burst(a.x, a.y, { n: 4, color, kind: 'spark', speed: [40, 110], life: [0.15, 0.3], angle: Math.atan2(b.y - a.y, b.x - a.x), spread: 0.6 });
  }
  // a short word over an enemy's cell (倒带失败 / 免疫 / 已满), at most a few per play
  function cellWord(ev, word, color) {
    if ((action.words = (action.words || 0) + 1) > 4) return;
    const v = ev.uid != null ? FX.model.enemies.get(ev.uid) : null;
    const p = v ? enemyXY(v) : ev.col != null ? cc(ev.col, ev.row) : null;
    if (p) addText(p.x, p.y - 16, word, { size: 11, color, life: 0.8, arc: false, vy: -26 });
  }
  // 重演 / 回放: a new action (its hits, kills and combo count on their own), a gold clock ring at the target
  function replayStart(ev, word) {
    const card = { id: ev.id };
    action = newAction('card', ev.target || null, TIME, cardSchool(card));
    sumText = null;
    const Lr = L(), t = ev.target ? cc(ev.target.col, ev.target.row) : { x: Lr.player.x, y: Lr.player.y };
    ring(t.x, t.y, Lr.board.cell * 0.7, 4, 0.3, TIME, 3);
    const d = FX.cardDef && (() => { try { return FX.cardDef(card); } catch (e) { return null; } })();
    addText(Lr.player.x, Lr.player.y - 50, word + (d && d.name ? '·' + d.name : ''), { size: 13, color: TIME, life: 1 });
    G.Audio.play('card');
  }
  const H = {
    combatStart() { },
    waveStart(ev) {
      const m = FX.model;
      // let the clear moment breathe before the next wave pours in
      if (time - clearAt < 0.6) wait += 0.45 - (time - clearAt) * 0.5;
      m.wave = ev.wave; if (ev.total) m.waveTotal = ev.total;
      if (ev.queue != null) {
        if (Array.isArray(ev.queue)) { m.queueCount = ev.queue.length; m.queuePreview = ev.queue.slice(0, 5); }
        else m.queueCount = ev.queue | 0;
      } else if (ev.count != null) m.queueCount += ev.count | 0;
      banner('第 ' + ev.wave + ' 波', ev.total ? '共 ' + ev.total + ' 波' : '', '#ff33aa', 1.1, true);
      m.warnT = 0.7;
      G.Audio.play('wave');
    },
    spawn(ev) {
      const m = FX.model;
      let v = m.enemies.get(ev.uid);
      if (!v) v = addEnemy(ev.uid, ev.def, ev.col, ev.row, ev.hp, ev.maxHp || ev.hp, ev);
      v.col = ev.col; v.row = ev.row; v.spawnT = 0; v.dying = 0;
      if (m.queueCount > 0) { m.queueCount--; if (m.queuePreview.length) m.queuePreview.shift(); }
      const p = cc(ev.col, ev.row), cell = L().board.cell, color = v.defObj.color || '#ff33aa';
      P.burst(p.x, p.y - cell * 0.4, { n: 3, color, kind: 'spark', speed: [30, 90], life: [0.2, 0.4], angle: Math.PI / 2, spread: 1.2 });
      ring(p.x, p.y + cell * 0.2, 4, cell * 0.45, 0.25, color, 2, 0.22);
      // fx-3: deep deploys (act 1 opens on rows 4-5): a short warp streak from the queue strip down to the cell says
      // where they came from, without a long fall (the sprite itself only drops 0.7 cell)
      if (ev.row >= 2 && effects.length < 120) fx({ k: 'warp', x: p.x, y0: L().board.y - 4, y1: p.y, w: cell * 0.36, color, life: 0.34 });
      // visual-1 boss entrance: a beat of space, a wide warp pillar, shockwaves and a name banner
      if (v.defObj.tier === 'boss' && !m.bossIntro && HI()) {
        m.bossIntro = true;
        const Lr = L();
        fx({ k: 'warp', x: p.x, y0: Lr.board.y - 30, y1: p.y + cell * 0.6, w: cell * 1.5, color, life: 0.7 });
        ring(p.x, p.y, 10, cell * 2.6, 0.7, color, 10, 0.15);
        ring(p.x, p.y, 6, cell * 1.8, 0.55, '#ffffff', 3, 0.22);
        P.burst(p.x, p.y, { n: 30, color, kind: 'shard', speed: [120, 420], size: [3, 7], life: [0.5, 1], drag: 2 });
        if (!FX.reduceFlash) { tintA = Math.max(tintA, 0.45); tintColor = color; }
        shake(9, 0.45, 0, 1); zoomPunch(0.03);
        // acceptance suggestion 5: the banner keeps clear of the boss and the row above it (lower-middle board when the
        // boss is in the upper half, otherwise the usual upper slot)
        banner('首领降临', v.defObj.name || '', color, 1.6, true, true, 0.15, p.y < Lr.board.y + Lr.board.h * 0.5 ? 0.66 : 0.24);
        G.Audio.play('wave');
        wait += 0.5;
      }
    },
    move(ev) {
      const v = FX.model.enemies.get(ev.uid);
      if (v) { v.mv = { from: ev.from, t: 0, dur: 0.24 }; v.col = ev.to.col; v.row = ev.to.row; }
    },
    push(ev) {
      const v = FX.model.enemies.get(ev.uid);
      if (v) { v.mv = { from: ev.from, t: 0, dur: 0.16 }; v.col = ev.to.col; v.row = ev.to.row; }
      const p = cc(ev.to.col, ev.to.row);
      P.burst(p.x, p.y + L().board.cell * 0.4, { n: 5, color: '#9fe6ff', speed: [40, 120], angle: Math.PI / 2, spread: 1 });
    },
    cardPlayed(ev) {
      action = newAction('card', ev.target || null, cardColor(ev.card), cardSchool(ev.card));
      sumText = null;
      G.Audio.play('card');
      const t = ev.target ? cc(ev.target.col, ev.target.row) : { x: L().player.x, y: L().player.y };
      ring(t.x, t.y, 4, L().board.cell * 0.55, 0.25, action.color, 3);
      FX.model.playerPulse = 1;
      FX.model.discardCount++;
    },
    area(ev) {
      const k = areaKind(ev), color = action.color, Lr = L(), b = Lr.board, pl = Lr.player;
      const cells = ev.cells || [];
      if (!cells.length) return;
      if (ev.__thaw) {
        // fx-3 骤融: an ice ring goes out first, the fire ring chases it; the board flashes orange, steam rises
        const R = Math.hypot(b.w, b.h);
        ring(pl.x, pl.y, 10, R * 0.95, 0.5, '#9fe6ff', 7);
        ring(pl.x, pl.y, 10, R * 1.05, 0.6, '#ff8a2a', 11, 0.1);
        ring(pl.x, pl.y, 10, R * 0.8, 0.45, '#ffe0b0', 3, 0.12);
        if (!FX.reduceFlash) { flashA = Math.max(flashA, 0.7); flashColor = '#ff8a2a'; tintA = 0.3; tintColor = '#ff6a2a'; }
        cellFlash(cells, '#ff7a2a', 0.45);
        shake(6, 0.3, 0, -1); hitstop(0.03); zoomPunch(0.02);
        if (cells.length >= 3) { const c0 = cc(2, 3); bigWord('骤融！', c0.x, c0.y - b.cell, '#ff8a2a'); }
        G.Audio.play('thaw');
        return;
      }
      if (k === 'all') {
        ring(pl.x, pl.y, 10, Math.hypot(b.w, b.h) * 1.05, 0.6, color, 10);
        ring(pl.x, pl.y, 10, Math.hypot(b.w, b.h) * 0.8, 0.5, '#ffffff', 4);
        if (!HI()) { if (!FX.reduceFlash) { flashA = 1; flashColor = color; } cellFlash(cells, color, 0.5); } // m5c strobe
        else {
          if (!FX.reduceFlash) { flashA = 0.55; flashColor = color; }
          const cf = cellFlash(cells, color, 0.36 + Math.hypot(b.w, b.h) / 1400);
          cf.sweep = { x: pl.x, y: pl.y, v: 1400 };
        }
        shake(8, 0.35, 0, -1); hitstop(0.04); zoomPunch(0.03);
        G.Audio.play('nova');
        return;
      }
      if (k === 'lane' || k === 'pierce') {
        const col = cells[0].col;
        const top = k === 'pierce' ? Math.min.apply(null, cells.map(c => c.row)) : 0;
        // 3D 阶段 1: the column's foot (near edge) and the far edge of its top cell, through the board camera
        const foot = G.Layout.pt(Lr, col + 0.5, b.rows, 0), tip = G.Layout.pt(Lr, col + 0.5, top, 0);
        const x = foot.x, by = foot.y;
        // muzzle: short slanted bolt from the player ring to the column foot, then the beam climbs the lane
        fx({ k: 'muzzle', x0: pl.x, y0: pl.y - pl.r, x1: x, y1: by, color, life: 0.18 });
        ring(pl.x, pl.y, 8, 40, 0.25, color, 3);
        beam(x, by, tip.x, tip.y - 6, b.cell * 0.72, color);
        for (let i = 0; i < 8; i++) { const yy = rnd(tip.y, by), lx = x + (tip.x - x) * (by - yy) / Math.max(1, by - tip.y), sx = lx + (Math.random() < 0.5 ? -1 : 1) * b.cell * 0.45; P.burst(sx, yy, { n: 2, color, kind: 'spark', speed: [80, 200], life: [0.15, 0.35], angle: sx < lx ? Math.PI : 0, spread: 1.2 }); }
        G.Audio.play('beam'); shake(6, 0.18, 0, -1); hitstop(0.03);
        return;
      }
      if (k === 'row') {
        // 3D 阶段 1: the row's left / right ends through the board camera
        const ra = G.Layout.pt(Lr, 0, cells[0].row + 0.5, 0), rz = G.Layout.pt(Lr, b.cols, cells[0].row + 0.5, 0);
        const fromLeft = !action.target || action.target.col <= 2;
        beam(fromLeft ? ra.x - 10 : rz.x + 10, fromLeft ? ra.y : rz.y, fromLeft ? rz.x + 10 : ra.x - 10, fromLeft ? rz.y : ra.y, b.cell * 0.66, color);
        G.Audio.play('beam'); shake(6, 0.18, fromLeft ? 1 : -1, 0); hitstop(0.03);
        return;
      }
      if (k === 'shockLines') {
        // ns1a 电网连线: a crackling bolt along every line (endpoints = the outer shocked enemies), the line cells flash
        const vio = STATUS_FX.shock;
        for (const ln of ev.lines || []) {
          const a = cc(ln.c0, ln.r0), z = cc(ln.c1, ln.r1), n = Math.max(1, Math.abs(ln.c1 - ln.c0) + Math.abs(ln.r1 - ln.r0));
          const pts = [];
          for (let i = 0; i <= n; i++) pts.push({ x: a.x + (z.x - a.x) * i / n, y: a.y + (z.y - a.y) * i / n });
          lightning(pts, vio, 0.03);
          if (HI()) { ring(a.x, a.y, 4, b.cell * 0.45, 0.25, vio, 3); ring(z.x, z.y, 4, b.cell * 0.45, 0.25, vio, 3); }
        }
        cellFlash(cells, vio, 0.3);
        if ((ev.lines || []).length) { G.Audio.play('zap'); shake(4, 0.14); hitstop(0.02); }
        return;
      }
      cellFlash(cells, color, 0.35);
      if (k === 'splash' || k === 'cross') {
        const tp = action.target ? cc(action.target.col, action.target.row) : cc(cells[0].col, cells[0].row);
        ring(tp.x, tp.y, 4, b.cell * 1.6, 0.35, color, 5);
      }
    },
    chain(ev) {
      const pts = (ev.path || []).map(c => cc(c.col, c.row));
      if (!pts.length) return;
      const Lr = L();
      if (ev.kind === 'plasma') {
        // ns1a 等离子点火: the arc leaves the dead enemy's cell (not the player), orange-violet, with a small burst there
        const o = ev.from ? cc(ev.from.col, ev.from.row) : pts[0];
        pts.unshift(o);
        const bolt = lightning(pts, PLASMA, 0.06);
        bolt.st = 'burn';
        ring(o.x, o.y, 4, Lr.board.cell * 0.7, 0.3, PLASMA, 4);
        if (HI()) {
          P.burst(o.x, o.y, { n: 8, color: '#ffb066', kind: 'spark', speed: [90, 240], life: [0.15, 0.35] });
          P.burst(o.x, o.y, { n: 1, color: '#c58bff', kind: 'glow', speed: [0, 0], life: [0.25, 0.3], size: [Lr.board.cell * 0.8, Lr.board.cell] });
        }
        G.Audio.play('zap');
        return;
      }
      pts.unshift({ x: Lr.player.x, y: Lr.player.y - Lr.player.r });
      // fx-3: status chains take the status colour (霜弧 cyan, 等离子弧 orange); the hits / kills of this card follow it
      const sc = ev.__st && STATUS_FX[ev.__st];
      if (sc && action.source === 'card') action.color = sc;
      const bolt = lightning(pts, sc || '#ffe94a', 0.065);
      if (sc) bolt.st = ev.__st;
      G.Audio.play('zap');
    },
    hit(ev) {
      const m = FX.model, e = m.enemies.get(ev.uid);
      const p = posOf(ev);
      if (e) {
        if (e.hpGhost < e.hp) e.hpGhost = e.hp;
        e.hp = ev.hpAfter != null ? ev.hpAfter : e.hp - ev.amount;
        if (ev.shield != null) e.shield = ev.shield;
      }
      const crit = !!ev.crit, src = ev.source;
      const hot = src === 'burn' || src === 'explode';
      const shown = ev.amount - (ev.shielded || 0);
      const kill = ev.hpAfter === 0;
      action.hits++; action.dmg += Math.max(0, shown);
      const crowd = action.hits >= 8;
      // impact direction: away from the action origin (card target / player)
      const Lr0 = L(), cell = Lr0.board.cell;
      const o0 = action.target && (action.target.col !== ev.col || action.target.row !== ev.row) ? cc(action.target.col, action.target.row) : { x: Lr0.player.x, y: Lr0.player.y };
      let dx = p.x - o0.x, dy = p.y - o0.y; const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
      const ang = Math.atan2(dy, dx);
      if (e) { e.flash = crit ? 1.8 : crowd ? 0.9 : 1.4; e.knock = 1; e.kdx = dx; e.kdy = dy; }
      if (ev.shielded && HI()) { const rr = ring(p.x, p.y, cell * 0.25, cell * 0.62, 0.24, '#9fd4ff', 3); rr.hex = true; }
      if (ev.shielded) addText(p.x + 12, p.y - L().board.cell * 0.4, '护盾 -' + ev.shielded, { size: 11, color: '#9fd4ff' });
      if (shown > 0 || !ev.shielded) {
        let o;
        if (crit) o = { size: 30 + Math.min(16, shown / 5), color: '#ffe94a', stroke: '#7a1d00', life: 1.05, glow: '#ff8a2a', crit: true };
        else if (kill) o = { size: (crowd ? 17 : 23) + Math.min(10, shown / 8), color: action.color, stroke: '#14001e', life: 0.9 };
        else if (hot) o = { size: 16 + Math.min(8, shown / 8), color: '#ffb066', stroke: '#4a1200' };
        else o = { size: (crowd ? 13 : 19) + Math.min(10, shown / 8), color: '#ffffff', alpha: crowd ? 0.8 : 1 };
        o.uid = ev.uid; o.ck = ev.col + ',' + ev.row; o.val = shown; o.kill = kill;
        if (crowd && action.hits > 40 && !crit) o.life = 0.6; // huge sweeps: numbers clear out faster
        addText(p.x, p.y - L().board.cell * 0.25, crit ? shown + '!' : shown, o);
      }
      if (crowd) {
        const Lr = L();
        if (!sumText || sumText.t > sumText.life - 0.2) sumText = addText(Lr.W / 2, Lr.board.y + 44, '', { size: 24, color: '#ffffff', stroke: '#1a0030', life: 1.1, vy: -4, glow: action.color });
        sumText.str = 'Σ ' + action.dmg; sumText.t = Math.min(sumText.t, 0.1); sumText.x = Lr.W / 2;
      }
      // spray away from the impact + chunky shards + hot core flash
      const ecol = e ? (e.defObj.color || '#ff33aa') : action.color;
      P.burst(p.x, p.y, { n: crit ? 18 : crowd ? 5 : 11, color: crit ? '#ffe94a' : crowd && ART() ? ART().light(ecol, 0.7) : '#ffffff', kind: 'spark', speed: [160, 480], life: [0.12, 0.32], angle: ang, spread: 1.9, drag: 4 });
      if (!crowd || crit) P.burst(p.x, p.y, { n: crit ? 6 : 3, color: ecol, kind: 'shard', speed: [110, 300], size: [3, 6], life: [0.25, 0.5], angle: ang, spread: 1.4, drag: 3.5 });
      // visual-1: in a crowd (8+ hits) even crits pop in colour - thirty white glows at once read as a blank sheet
      // acceptance suggestion 2: 减少闪光 = the white-hot pops at ~45% (an additive grey is a dimmer white)
      if (!crowd || (crit && !HI())) P.burst(p.x, p.y, { n: 1, color: FX.reduceFlash ? '#737373' : '#ffffff', kind: 'glow', speed: [0, 0], life: [0.08, 0.1], size: crit ? [40, 46] : [24, 28] });
      else if (crit) P.burst(p.x, p.y, { n: 1, color: ART() ? ART().light(action.color, 0.35) : '#ffffff', kind: 'glow', speed: [0, 0], life: [0.08, 0.1], size: [28, 32] });
      P.burst(p.x, p.y, { n: 1, color: action.color, kind: 'glow', speed: [0, 0], life: [0.14, 0.2], size: crit ? [56, 64] : crowd ? [24, 28] : [34, 40] });
      if (!crowd) {
        fx({ k: 'slash', x: p.x, y: p.y, a: ang + Math.PI / 2 + rnd(-0.5, 0.5), len: cell * (crit ? 1.5 : 1.05), color: crit ? '#ffe94a' : action.color, life: crit ? 0.18 : 0.13 });
        hitstop(crit ? 0.06 : kill ? 0.035 : 0.025);
        shake(crit ? 7 : 3.5, crit ? 0.2 : 0.12, dx, dy);
        if (crit) zoomPunch(0.025);
      } else if (action.hits % 4 === 0) shake(3, 0.1, dx, dy);
      G.Audio.play(crit ? 'crit' : 'hit');
      if (action.hits === 8 && !action.big) { action.big = true; shake(6, 0.25); hitstop(0.04); }
    },
    status(ev) {
      const e = FX.model.enemies.get(ev.uid);
      if (!e) return;
      // engine contract: stacks = total after the change, added = delta (0 for natural decay)
      e.status[ev.status] = Math.max(0, ev.stacks || 0);
      // fx-3 骤融 (convert): freeze -N immediately followed by burn +M on the same enemy = the ice melts into fire
      const nx = queue[0];
      if (ev.status === 'freeze' && ev.added < 0 && nx && nx.type === 'status' && nx.uid === ev.uid && nx.status === 'burn' && nx.added > 0) {
        nx.__thawed = true;
        thawAt(e);
        return;
      }
      if (ev.added === 0 || ev.added < 0) return;
      const p = enemyXY(e);
      if (ev.status === 'freeze') { P.burst(p.x, p.y, { n: 8, color: '#bff4ff', kind: 'shard', speed: [40, 140], size: [2, 4], life: [0.3, 0.6] }); G.Audio.play('freeze'); }
      else if (ev.status === 'burn' && ev.__thawed) {
        const cell = L().board.cell;
        P.burst(p.x, p.y + cell * 0.15, { n: 10, color: '#ff7a1a', kind: 'ember', speed: [20, 80], size: [6, 11], grav: -170, life: [0.4, 0.8], angle: -Math.PI / 2, spread: 1.4 });
        P.burst(p.x, p.y, { n: 1, color: '#ff8a2a', kind: 'glow', speed: [0, 0], life: [0.3, 0.36], size: [cell * 0.55, cell * 0.65] });
        addText(p.x, p.y - cell * 0.42, '燃烧 +' + ev.added, { size: 12, color: '#ffb066', stroke: '#4a1200', life: 0.8, arc: false, vy: -34 });
        G.Audio.play('burn');
      }
      else if (ev.status === 'burn') { P.burst(p.x, p.y, { n: 6, color: '#ff7a1a', kind: 'ember', speed: [10, 50], size: [5, 9], grav: -120, life: [0.3, 0.7] }); G.Audio.play('burn'); }
      else if (ev.status === 'shock') { P.burst(p.x, p.y, { n: 6, color: '#c58bff', kind: 'spark', speed: [80, 200], life: [0.12, 0.3] }); }
    },
    // announcement only: the damage itself follows as a hit{source:'burn'}
    burnTick(ev) {
      const p = posOf(ev);
      P.burst(p.x, p.y, { n: 5, color: '#ff7a1a', kind: 'ember', speed: [10, 60], size: [4, 8], grav: -140, life: [0.3, 0.6] });
      G.Audio.play('burn');
    },
    kill(ev) {
      const m = FX.model, e = m.enemies.get(ev.uid);
      if (ev.silent) {
        // silent removal (self-destruct / crushed / boss clear): fade out, no burst, no combo
        if (e) { e.dying = 0.001; e.silent = true; e.hp = 0; }
        delete m.intents[ev.uid];
        if (m.lockUid === ev.uid) m.lockUid = null;
        return;
      }
      const p = posOf(ev), cell = L().board.cell;
      const color = e ? (e.defObj.color || '#ff33aa') : '#ff33aa';
      const shape = e ? (e.defObj.shape || 'diamond') : 'diamond';
      if (e) { e.dying = 0.001; e.hp = 0; }
      delete m.intents[ev.uid];
      if (m.lockUid === ev.uid) m.lockUid = null;
      const sz = e ? Math.min(1.6, (e.defObj.size || 1)) : 1;
      const many = action.kills >= 12;           // big sweeps: lighter per-kill cost, the tier moments carry the weight
      const kdx = e && e.kdx || 0, kdy = e && e.kdy || 0;
      // frozen when it died: the ice shell breaks too (the engine's own 'shatter' event follows with the blast)
      const iced = e && e.status && e.status.freeze > 0;
      const hi = HI(), hot = ART() ? ART().light(color, 0.6) : '#ffffff';
      shatter(p.x, p.y, shape, color, cell * 0.42 * sz, kdx, kdy, 1);
      if (!many) shatter(p.x, p.y, shape, iced ? '#bff4ff' : hot, cell * (iced ? 0.5 : 0.22) * sz, kdx, kdy, 1.3);
      if (iced) P.burst(p.x, p.y, { n: many ? 4 : 8, color: '#dff8ff', kind: 'shard', speed: [160, 420], size: [3, 6], life: [0.35, 0.7], drag: 2.5 });
      P.burst(p.x, p.y, { n: many ? 5 : 10, color, kind: 'shard', speed: [140, 440], size: [3, 6], life: [0.3, 0.7], drag: 3, angle: Math.atan2(kdy, kdx), spread: kdx || kdy ? 2.6 : 6.3 });
      P.burst(p.x, p.y, { n: hi ? (many ? 4 : 8) : many ? 5 : 10, color: hot, kind: 'spark', speed: [220, 560], life: [0.12, 0.32], drag: 4 });
      // the white-hot pop only for the first kills of an action: in a mass clear twenty white blobs wash the board out
      // (画质 低: the m5c rule, every kill unless mowing)
      if (hi ? action.kills < 4 : !many) P.burst(p.x, p.y, { n: 1, color: FX.reduceFlash ? '#737373' : '#ffffff', kind: 'glow', speed: [0, 0], life: [0.1, 0.12], size: [36, 42] });
      schoolKill(p, color, cell, many, kdx, kdy);
      P.burst(p.x, p.y, { n: 1, color, kind: 'glow', speed: [0, 0], life: [0.28, 0.34], size: many && hi ? [30, 36] : [50, 58] });
      groundRing(p.x, groundY(p), 6, cell * (hi ? 1.05 : 0.95), hi ? 0.3 : 0.26, color, 5);
      if (!many) ring(p.x, p.y, 4, cell * 0.6, 0.16, '#ffffff', 2.5);
      if (!many) flare(p.x, groundY(p), cell * 1.25, cell * 0.42, color, 0.32);
      debris(p.x, p.y, color, many ? 2 : 5, cell);
      stain(p.x, groundY(p), color, cell * 0.5, 6);
      if (action.kills < 3) { hitstop(0.04); shake(5, 0.15, kdx, kdy); }
      m.combo++; m.comboT = 0;
      G.Audio.play('kill', { combo: m.combo });
      if (orbs.length < 40) orbs.push({ x: p.x, y: p.y, t: 0, dur: 0.3 + Math.random() * 0.12, color });
      if (m.combo === 5 || m.combo === 10 || m.combo === 20 || m.combo === 35) m.comboPopT = 0;
      if (m.combo >= 12 && Math.random() < (hi ? 0.3 : 0.5)) fx({ k: 'bloom', x: p.x, y: p.y, r: cell * (hi ? 1.1 : 1.5), color: action.color, life: 0.3 });
      action.kills++;
      if (e && e.defObj && e.defObj.tier === 'boss') bossDown(p, e);
      killTier(p);
      if (action.source === 'card' && action.kills >= 8 && !action.cleared && aliveCount() === 0) { action.cleared = true; clearMoment(); }
    },
    // balance-2 base rule "碎裂": a frozen enemy that dies shatters, {uid, col, row, cells, amount}; the damage follows
    // as hits (source 'explode'). Visual: G.FX.shatter (also callable directly by future content).
    // fx-3: the first shatter of an action is the big one (ice-white flash, kick, "碎裂！"); every new chain generation
    // gets its own beat (small flash, shake, rising pitch) and a resident "碎裂连锁 ×N" counter climbs.
    shatter(ev) {
      const p = ev.col != null ? cc(ev.col, ev.row) : posOf(ev);
      const first = !action.shat;
      action.shat = (action.shat || 0) + 1;
      const newGen = first || !!ev.__newGen;
      if (newGen) action.shatGens = (action.shatGens || 0) + 1;
      FX.shatter(p.x, p.y, { cells: ev.cells, amount: ev.amount, gen: action.shatGens, quiet: !newGen });
      const Lr = L(), cell = Lr.board.cell;
      if (first) {
        if (!FX.reduceFlash) { flashA = Math.max(flashA, 1); flashColor = '#e6fbff'; tintA = Math.max(tintA, 0.25); tintColor = '#5fd4ff'; }
        action.hs = Math.max(0, action.hs - 0.05); // the first shatter always gets its freeze-frame
        hitstop(0.05); shake(8, 0.24); zoomPunch(0.022);
        ring(p.x, p.y, 6, cell * 2.4, 0.42, '#9fe6ff', 7);
        bigWord('碎裂！', p.x, p.y - cell * 0.5, '#9fe6ff');
        G.Audio.play('iceBurst');
      } else if (newGen) {
        const g = action.shatGens;
        if (!FX.reduceFlash) { flashA = Math.max(flashA, g <= 6 ? 0.32 : 0.18); flashColor = '#bff4ff'; }
        shake(Math.min(9, 4 + g * 0.6), 0.14);
        ring(p.x, p.y, 4, cell * (1.6 + Math.min(1, g * 0.1)), 0.32, '#dff8ff', 3);
      }
      if (action.shat >= 2) {
        if (!action.shatText || action.shatText.t > action.shatText.life - 0.15 || texts.indexOf(action.shatText) < 0) {
          action.shatText = addText(Lr.W / 2, Lr.board.y + 76, '', { size: 22, color: '#dff8ff', stroke: '#06283a', life: 1.2, vy: -3, glow: '#5fd4ff' });
        }
        const t = action.shatText;
        t.str = '碎裂连锁 ×' + action.shat; t.t = Math.min(t.t, 0.1); t.x = Lr.W / 2;
        if (newGen) { t.pt = 0.08; t.size = Math.min(32, 21 + action.shatGens * 0.8); } // pt 0.08 = the elastic overshoot (1.2x) without the initial dip
      }
    },
    explode(ev) {
      const p = cc(ev.col, ev.row), cell = L().board.cell;
      if (HI()) groundRing(p.x, p.y, 4, cell * 1.8, 0.42, '#ff8a2a', 6); else ring(p.x, p.y, 4, cell * 1.6, 0.4, '#ff8a2a', 6);
      ring(p.x, p.y, 2, cell * 1.1, 0.3, '#fff0c0', 3);
      // overlapping additive cell flashes saturate to white in chain reactions: cap the live ones
      if (ev.cells && effects.filter(f => f.boom).length < 3) cellFlash(ev.cells, '#ff6a1a', 0.3).boom = true;
      // visual-1: chain reactions stack dozens of additive glows into a white sheet - thin them after the first few,
      // so a 20-blast chain still reads as orange fire with distinct blasts
      const nb = HI() ? (action.booms = (action.booms || 0) + 1) : 1, thin = nb > 5 ? 0.45 : 1;
      P.burst(p.x, p.y, { n: 12 * thin, color: '#ff8a2a', kind: 'spark', speed: [120, 380], life: [0.2, 0.5] });
      P.burst(p.x, p.y, { n: 4 * thin, color: nb > 5 ? '#ff7a1a' : '#ffcf4a', kind: 'ember', speed: [20, 90], size: [8, 14], life: [0.3, 0.6], grav: -60 });
      P.burst(p.x, p.y, { n: 1, color: nb > 5 ? '#d8401a' : '#ff8a2a', kind: 'glow', speed: [0, 0], life: [0.3, 0.35], size: nb > 5 ? [cell * 0.7, cell * 0.77] : [cell, cell * 1.1] });
      stain(p.x, p.y, '#ff6a1a', cell * 0.9, 8);
      if (nb <= 5) { flare(p.x, p.y, cell * 1.9, cell * 0.7, '#ff8a2a', 0.42); debris(p.x, p.y, '#ffb04a', 4, cell); }
      shake(4, 0.18);
      G.Audio.play('explode');
    },
    enemyAttack(ev) {
      const e = FX.model.enemies.get(ev.uid);
      if (!e) return;
      e.lunge = 0.001; e.charge = 1; e.lungeDur = 0; e.shipAtk = false;
      G.Audio.play('enemyAtk');
      const p = enemyXY(e), Lr = L(), d = e.defObj || {}, cell = Lr.board.cell, col = d.color || '#ff3b5c';
      // grunt-ship (画质 高): the wingtip missiles - no bolt, no lunge (a recoil over the beat), the rails stay empty a while
      if (HI() && G.ShipArt && G.ShipArt.rigid(d) && G.ShipFX) {
        // the time to the playerHit: the beat minus what this frame already ran past the attack's own moment (wait <= 0)
        const dur = Math.max(0.05, (ev.__d || G.ShipArt.ATTACK_DUR) + Math.min(0, wait));
        const m8 = Math.max(6, cell * 0.12);
        if (G.ShipFX.launch(e, dur, { x: Lr.player.x, y: Lr.player.y, r: Lr.player.r, x0: m8, x1: Lr.W - m8 })) {
          e.lungeDur = dur; e.charge = 0.35; e.emptyT = dur + 0.55; e.shipAtk = true;
          return;
        }
      }
      if (!HI()) projectile(p.x, p.y, Lr.player.x, Lr.player.y, '#ff3b5c', 0.14); // 画质 低: the m5c bolt
      else if (d.tier === 'boss') {
        // telegraph: a ring collapses onto the boss, a reticle locks on the base, then the heavy bolt
        ring(p.x, p.y, cell * 1.3, cell * 0.3, 0.16, col, 4);
        fx({ k: 'reticle', x: Lr.player.x, y: Lr.player.y, r: Lr.player.r * 1.5, color: '#ff3b5c', life: 0.34 });
        const b = projectile(p.x, p.y, Lr.player.x, Lr.player.y, ART() ? ART().light(col, 0.35) : col, 0.16); b.heavy = true;
        shake(4, 0.14);
      } else if (d.ranged) {
        fx({ k: 'muzzle', x0: p.x, y0: p.y, x1: p.x + (Lr.player.x - p.x) * 0.08, y1: p.y + (Lr.player.y - p.y) * 0.08, color: col, life: 0.12 });
        projectile(p.x, p.y, Lr.player.x, Lr.player.y, ART() ? ART().light(col, 0.3) : col, 0.14);
      } else projectile(p.x, p.y, Lr.player.x, Lr.player.y, '#ff3b5c', 0.14);
    },
    playerHit(ev) {
      const m = FX.model, Lr = L();
      const attacker = ev.uid != null && m.enemies.get(ev.uid);
      const shipHit = attacker && attacker.shipAtk && HI() && G.ShipArt.rigid(attacker.defObj);
      if (attacker) attacker.shipAtk = false;
      if (G.ShipFX && ev.uid != null) G.ShipFX.impact(ev.uid); // grunt-ship: its missiles land with the hit
      if (m.hpGhost < m.hp) m.hpGhost = m.hp;
      if (ev.hpAfter != null) m.hp = ev.hpAfter;
      if (ev.blocked) m.block = Math.max(0, m.block - ev.blocked);
      const dmg = ev.amount; // engine contract: amount = hp actually lost, blocked = absorbed
      if (dmg > 0) {
        // Keep both ship hits readable through the damage-number pop and random x jitter.
        const offset = shipHit && texts.some(t => t.shipBase && t.t < 0.30);
        const number = addText(Lr.player.x + (offset ? 90 : 30), Lr.player.y - (offset ? 44 : 26), '-' + dmg, { size: 26, color: ev.self ? '#d08bff' : '#ff4a6a', stroke: '#300010', life: 1, arc: false, vy: -60 });
        if (shipHit && !offset) number.shipBase = true;
        if (!shipHit) m.playerFlash = 1;
        vignette = 1;
        shake(9, 0.3, 0, 1); hitstop(0.05);
        G.Audio.play('playerHit');
        if (!shipHit) {
          P.burst(Lr.player.x, Lr.player.y, { n: 18, color: '#ff3b5c', kind: 'spark', speed: [120, 360], drag: 3 });
          P.burst(Lr.player.x, Lr.player.y, { n: 1, color: '#ff3b5c', kind: 'glow', speed: [0, 0], life: [0.2, 0.25], size: [70, 80] });
        }
      }
      if (ev.blocked) {
        addText(Lr.player.x - 34, Lr.player.y - 20, '挡 ' + ev.blocked, { size: 13, color: '#9fd4ff' });
        m.blockPulse = 1; G.Audio.play('shield');
        if (m.block <= 0 && HI()) { // the honeycomb shield shatters
          P.burst(Lr.player.x, Lr.player.y, { n: 16, color: '#9fd4ff', kind: 'shard', speed: [120, 320], size: [3, 6], life: [0.35, 0.7], drag: 3 });
          ring(Lr.player.x, Lr.player.y, Lr.player.r + 8, Lr.player.r + 34, 0.3, '#5ab8ff', 3);
        }
      }
    },
    block(ev) {
      const m = FX.model, Lr = L();
      // time1 loseBlock (全反射): block{amount 0, total 0, lost} - the shield breaks, never "+0 格挡"
      if (ev.lost != null) {
        m.block = ev.total || 0; m.blockPulse = 1;
        if (ev.lost > 0) {
          addText(Lr.player.x, Lr.player.y - 34, '-' + ev.lost + ' 格挡', { size: 13, color: '#9fd4ff' });
          P.burst(Lr.player.x, Lr.player.y, { n: 12, color: '#9fd4ff', kind: 'shard', speed: [120, 300], size: [3, 6], life: [0.3, 0.6], drag: 3 });
        }
        return;
      }
      m.block = ev.total != null ? ev.total : m.block + ev.amount; m.blockPulse = 1;
      addText(Lr.player.x, Lr.player.y - 34, '+' + ev.amount + ' 格挡', { size: 13, color: '#9fd4ff' });
      ring(Lr.player.x, Lr.player.y, Lr.player.r, Lr.player.r + 26, 0.3, '#5ab8ff', 3);
      G.Audio.play('shield');
    },
    heal(ev) {
      const m = FX.model, Lr = L();
      if (ev.hpAfter != null) m.hp = ev.hpAfter; else m.hp = Math.min(m.maxHp, m.hp + ev.amount);
      addText(Lr.player.x, Lr.player.y - 34, '+' + ev.amount, { size: 15, color: '#6dff9a' });
      P.burst(Lr.player.x, Lr.player.y, { n: 10, color: '#6dff9a', kind: 'ember', speed: [10, 50], size: [4, 7], grav: -90 });
    },
    draw(ev) { const m = FX.model; m.drawCount = Math.max(0, m.drawCount - (ev.n || 0)); },
    discard(ev) { FX.model.discardCount += ev.n || 0; },
    shuffle(ev) {
      const m = FX.model, d = L().drawPile;
      m.drawCount += ev.n || m.discardCount; m.discardCount = 0;
      addText(d.x + d.w / 2, d.y - 6, '洗牌', { size: 12, color: '#44eeff', life: 0.8 });
    },
    power(ev) {
      const Lr = L(), d = G.Data && G.Data.powers && G.Data.powers[ev.power];
      FX.model.powerFlash = FX.model.powerFlash || {}; FX.model.powerFlash[ev.power] = time;
      // m5b charge: +n (stacks = total) / spent by a card beam (stacks 0: the badge goes away)
      if (ev.power === 'charge') {
        if (ev.stacks > 0) FX.model.powers.charge = ev.stacks; else delete FX.model.powers.charge;
        if (ev.added > 0) {
          addText(Lr.player.x, Lr.player.y - 44, '充能 +' + ev.added + (ev.stacks !== ev.added ? '（' + ev.stacks + '）' : ''), { size: 13, color: '#ffc2e0', life: 1.1 });
          ring(Lr.player.x, Lr.player.y, Lr.player.r + 30, Lr.player.r, 0.35, LASER, 3);
        }
        return;
      }
      // time1 热量: +n while cards are played, 散热 when released (stacks 0: the badge goes away)
      if (ev.power === 'heat') {
        if (ev.stacks > 0) FX.model.powers.heat = ev.stacks; else delete FX.model.powers.heat;
        if (ev.added > 0) addText(Lr.player.x, Lr.player.y - 44, '热量 +' + ev.added + (ev.stacks !== ev.added ? '（' + ev.stacks + '）' : ''), { size: 13, color: '#ffb066', life: 1 });
        else if (ev.spent > 0) {
          addText(Lr.player.x, Lr.player.y - 44, '散热 ' + ev.spent, { size: 13, color: '#ffb066', life: 1.1 });
          P.burst(Lr.player.x, Lr.player.y, { n: 10, color: '#ff8a2a', kind: 'ember', speed: [20, 90], size: [5, 9], grav: -120, life: [0.4, 0.8] });
        }
        return;
      }
      // a power used up (时光胶囊 0 layers): its badge goes, no "×0"
      if (!(ev.stacks > 0)) { delete FX.model.powers[ev.power]; return; }
      FX.model.powers[ev.power] = ev.stacks;
      addText(Lr.player.x, Lr.player.y - 44, (d ? d.name : ev.power) + ' ×' + ev.stacks, { size: 13, color: '#ff8af0', life: 1.2 });
      ring(Lr.player.x, Lr.player.y, Lr.player.r, Lr.player.r + 34, 0.4, '#ff33aa', 3);
    },
    energy(ev) {
      const m = FX.model;
      if (ev.value > m.energy) m.energyPulse = 0.6;
      m.energy = ev.value;
    },
    summon(ev) {
      const m = FX.model, Lr = L();
      const used = new Set(m.units.map(u => u.slot));
      let slot = 0; while (used.has(slot)) slot++;
      const p = G.BattleRender.unitSlot(Lr, slot);
      const u = { uid: ev.uid, unit: ev.unit, atk: ev.atk, slot, x: p.x, y: p.y, spawnT: 0, recoil: 0, flash: 0 };
      m.units.push(u);
      const ud = G.Data && G.Data.units && G.Data.units[ev.unit];
      const color = (ud && ud.color) || '#7dff8a';
      ring(p.x, p.y, 3, 26, 0.3, color, 3);
      P.burst(p.x, p.y, { n: 8, color, kind: 'spark', speed: [60, 180], life: [0.15, 0.35] });
      addText(p.x, p.y - 20, ud ? ud.name : '单位', { size: 11, color, life: 0.8, arc: false, vy: -30 });
      G.Audio.play('shield');
    },
    unitFire(ev) {
      const m = FX.model, Lr = L();
      const u = m.units.find(x => x.uid === ev.uid);
      const ud = G.Data && G.Data.units && G.Data.units[(u && u.unit) || ev.unit];
      const color = (ud && ud.color) || '#7dff8a';
      const sx = u ? u.x : Lr.player.x, sy = u ? u.y - 6 : Lr.player.y;
      const cells = ev.cells && ev.cells.length ? ev.cells : ev.target ? [ev.target] : [];
      if (ev.__jet || (cells.length && jetUnit(ev))) flameJet(ev, u, color);
      else if (ud && [].concat(ud.fire || []).some(f => f.op === 'beam')) { /* m5b laser turret: the beam event draws the shot */ }
      else for (const c of cells.slice(0, 12)) { const p = cc(c.col, c.row); projectile(sx, sy, p.x, p.y, color, 0.11); }
      if (u) { u.recoil = 1; u.flash = 1; }
      P.burst(sx, sy, { n: 3, color: '#ffffff', kind: 'spark', speed: [80, 200], life: [0.06, 0.14], angle: -Math.PI / 2, spread: 0.9 });
      G.Audio.play('click');
      action = newAction('unit', null, color);
    },
    unitBuff(ev) {
      const m = FX.model;
      if (ev.overflow) {
        // fx-3: summoned with a full bar (6): the new unit folds into the weakest one. A spark flies from the core,
        // the unit swells, a big "+N" floats over it, and a toast explains why no new unit appeared.
        const Lr = L(), u = m.units.find(x => ev.uids && ev.uids.indexOf(x.uid) >= 0);
        if (u) {
          u.atk = (u.atk || 0) + (ev.atk || 0);
          u.flash = 2; u.pop = 1;
          projectile(Lr.player.x, Lr.player.y - 6, u.x, u.y, '#7dff8a', 0.16);
          ring(u.x, u.y, 4, 30, 0.35, '#7dff8a', 3, 0.14);
          ring(u.x, u.y, 2, 18, 0.25, '#ffffff', 2, 0.14);
          P.burst(u.x, u.y, { n: 8, color: '#7dff8a', kind: 'spark', speed: [60, 180], life: [0.15, 0.35] });
          addText(u.x, u.y - 24, '+' + (ev.atk || 1), { size: 18, color: '#7dff8a', stroke: '#06240e', life: 0.8, arc: false, vy: -50, glow: '#2aff6a' });
        }
        if (time - lastFullToast > 0.9) {
          lastFullToast = time;
          if (FX.onToast) FX.onToast('单位已满（上限 ' + ((G.Combat && G.Combat.LIMITS && G.Combat.LIMITS.units) || 6) + '），改为强化最弱单位', '#7dff8a', 0.55);
          else addText(Lr.W / 2, Lr.player.y - 60, '单位已满', { size: 15, color: '#7dff8a', life: 1.1, arc: false, vy: -30 });
        }
        G.Audio.play('shield');
        return;
      }
      for (const u of m.units) {
        if (ev.uids && ev.uids.indexOf(u.uid) < 0) continue;
        if (!ev.temp) u.atk = (u.atk || 0) + (ev.atk || 0);
        else u.tempAtk = (u.tempAtk || 0) + (ev.atk || 0);
        u.flash = 1.4;
        addText(u.x, u.y - 18, '+' + ev.atk, { size: 12, color: ev.temp ? '#ffe14a' : '#7dff8a', life: 0.8, arc: false, vy: -40 });
        ring(u.x, u.y, 4, 20, 0.25, ev.temp ? '#ffe14a' : '#7dff8a', 2);
      }
      G.Audio.play('shield');
    },
    lockOn(ev) {
      const m = FX.model;
      m.lockUid = ev.uid; m.lockT = 0;
      const e = m.enemies.get(ev.uid), p = e ? enemyXY(e) : cc(ev.col, ev.row), cell = L().board.cell;
      ring(p.x, p.y, cell * 1.4, cell * 0.45, 0.3, '#ff3b5c', 3);
      addText(p.x, p.y - cell * 0.6, '锁定', { size: 13, color: '#ff5a78', life: 0.9, arc: false, vy: -30 });
      G.Audio.play('select');
    },
    pushBlocked(ev) {
      const m = FX.model, a = m.enemies.get(ev.uid), b = m.enemies.get(ev.blocker);
      if (!a) return;
      const pa = enemyXY(a), pb = b ? enemyXY(b) : { x: pa.x, y: pa.y - L().board.cell };
      const mx = (pa.x + pb.x) / 2, my = (pa.y + pb.y) / 2;
      P.burst(mx, my, { n: 10, color: '#9fe6ff', kind: 'spark', speed: [100, 300], life: [0.12, 0.3] });
      ring(mx, my, 3, L().board.cell * 0.5, 0.2, '#ffffff', 3);
      a.knock = 0.6; if (b) b.knock = 0.6;
      addText(mx, my - 8, '撞击', { size: 12, color: '#9fe6ff', life: 0.7, arc: false, vy: -30 });
      shake(3, 0.12, 0, -1); hitstop(0.02);
      G.Audio.play('hit');
    },
    // ---- m5a gravity: gravity (vortex at the anchor) -> pull (slide + trail) -> collide (sparks) ----
    gravity(ev) {
      const p = cc(ev.col, ev.row), cell = L().board.cell;
      onGround(fx({ k: 'swirl', x: p.x, y: p.y, r: cell * (ev.axis === 'col' ? 1.2 : 1.7), life: 0.45, color: GRAV, seed: Math.random() * 9 }), p);
      onGround(ring(p.x, p.y, cell * 1.5, cell * 0.2, 0.35, GRAV, 3), p);
      G.Audio.play('select');
    },
    pull(ev) {
      const v = FX.model.enemies.get(ev.uid);
      const a = cc(ev.from.col, ev.from.row), b = cc(ev.to.col, ev.to.row);
      if (v) { v.mv = { from: ev.from, t: 0, dur: 0.2 }; v.col = ev.to.col; v.row = ev.to.row; }
      fx({ k: 'trail', x0: a.x, y0: a.y, x1: b.x, y1: b.y, color: GRAV, life: 0.32 });
      P.burst(a.x, a.y, { n: 4, color: GRAV, kind: 'spark', speed: [40, 120], life: [0.15, 0.3], angle: Math.atan2(b.y - a.y, b.x - a.x), spread: 0.8 });
    },
    collide(ev) {
      const m = FX.model, a = m.enemies.get(ev.uid), bl = m.enemies.get(ev.blocker), cell = L().board.cell;
      const pa = a ? enemyXY(a) : cc(ev.from.col, ev.from.row), pb = bl ? enemyXY(bl) : cc(ev.to.col, ev.to.row);
      const mx = (pa.x + pb.x) / 2, my = (pa.y + pb.y) / 2, ang = Math.atan2(pb.y - pa.y, pb.x - pa.x);
      P.burst(mx, my, { n: 8, color: '#e7c2ff', kind: 'spark', speed: [120, 320], life: [0.12, 0.28], angle: ang + Math.PI / 2, spread: 1.4 });
      P.burst(mx, my, { n: 8, color: GRAV, kind: 'spark', speed: [120, 320], life: [0.12, 0.28], angle: ang - Math.PI / 2, spread: 1.4 });
      ring(mx, my, 3, cell * 0.45, 0.2, '#ffffff', 2.5);
      if (a) a.knock = 0.6; if (bl) bl.knock = 0.6;
      if (ev.damage > 0 && (action.coll = (action.coll || 0) + 1) <= 3) addText(mx, my - 10, '互撞', { size: 11, color: '#e7c2ff', life: 0.6, arc: false, vy: -28 });
      shake(2.5, 0.1); hitstop(0.012);
      G.Audio.play('hit');
    },
    // ---- wells (奇点 / 黑洞): spawn -> tick (pulse, counter) -> collapse (implode + shockwave) ----
    wellSpawn(ev) {
      const m = FX.model, p = cc(ev.col, ev.row), cell = L().board.cell, big = (ev.r || 1) >= 2;
      m.wells = m.wells.filter(w => w.uid !== ev.uid);
      m.wells.push({ uid: ev.uid, col: ev.col, row: ev.row, turns: ev.turns, r: ev.r || 1, absorbed: 0, t: 0, pulse: 1, big });
      onGround(fx({ k: 'swirl', x: p.x, y: p.y, r: cell * (big ? 2.4 : 1.5), life: 0.6, color: GRAV, seed: Math.random() * 9 }), p);
      onGround(ring(p.x, p.y, cell * (big ? 2.4 : 1.5), cell * 0.25, 0.45, GRAV, 4), p);
      addText(p.x, p.y - cell * 0.62, big ? '黑洞' : '奇点', { size: big ? 17 : 14, color: '#e7c2ff', life: 0.9, arc: false, vy: -26 });
      shake(big ? 4 : 2, 0.2); if (big) zoomPunch(0.015);
      G.Audio.play(big ? 'nova' : 'zap');
    },
    wellTick(ev) {
      const w = FX.model.wells.find(x => x.uid === ev.uid);
      if (!w) return;
      w.turns = ev.turns; w.absorbed = ev.absorbed; w.pulse = 1;
      const p = cc(w.col, w.row), cell = L().board.cell;
      onGround(ring(p.x, p.y, cell * (w.big ? 1.8 : 1.2), cell * 0.2, 0.35, GRAV, 3), p);
    },
    wellCollapse(ev) {
      const m = FX.model, p = cc(ev.col, ev.row), cell = L().board.cell;
      const w = m.wells.find(x => x.uid === ev.uid), big = w ? w.big : ev.amount >= 12;
      m.wells = m.wells.filter(x => x.uid !== ev.uid);
      onGround(fx({ k: 'implode', x: p.x, y: p.y, r: cell * (big ? 1.9 : 1.3), life: 0.5, color: GRAV }), p);
      onGround(ring(p.x, p.y, 4, cell * (big ? 2.2 : 1.6), 0.5, GRAV, big ? 9 : 6, 0.12), p);
      onGround(ring(p.x, p.y, 2, cell * (big ? 1.6 : 1.1), 0.4, '#f2e0ff', 3, 0.14), p);
      if (ev.cells && effects.filter(f => f.boom).length < 3) fx({ k: 'cells', cells: ev.cells.map(c => ({ col: c.col, row: c.row })), color: GRAV, life: 0.4, delay: 0.12, boom: true });
      // matter falling in, then thrown out
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * Math.PI * 2, d = cell * (1 + Math.random() * 0.8);
        P.add(p.x + Math.cos(a) * d, p.y + Math.sin(a) * d, -Math.cos(a) * d * 4, -Math.sin(a) * d * 4, 0.22, 2.2, 0, 0, 'spark', '#e7c2ff', 0, 0.5);
      }
      P.burst(p.x, p.y, { n: big ? 16 : 10, color: GRAV, kind: 'spark', speed: [140, 420], life: [0.25, 0.55], drag: 2.5 });
      stain(p.x, p.y, GRAV, cell * 0.9, 6);
      shake(big ? 7 : 4, big ? 0.3 : 0.18); hitstop(big ? 0.05 : 0.03);
      if (big) zoomPunch(0.025);
      if (big && !FX.reduceFlash) { flashA = Math.max(flashA, 0.45); flashColor = GRAV; tintA = Math.max(tintA, 0.18); tintColor = GRAV; }
      if (big || ev.absorbed >= 3) bigWord('塌缩', p.x, p.y - cell, '#e7c2ff');
      if (ev.amount > 0) addText(p.x, p.y + cell * 0.2, String(ev.amount), { size: big ? 20 : 15, color: '#f2e0ff', life: 0.8, arc: false, vy: -40 });
      G.Audio.play('explode');
    },
    // ---- m5b laser: beam (the light runs every segment, CELL_T per cell step; sparks + flare where it refracts) ----
    beam(ev) {
      const m = FX.model, Lr = L(), b = Lr.board, cell = b.cell, cT = ev.__cellT || CELL_T;
      const segs = ev.segs || [];
      if (!segs.length) return;
      // 3D 阶段 1: segment ends through the board camera (cc); the light's run time counts cell steps, not screen px
      const nRef = (ev.refracts || []).length, big = segs.length >= 6, charged = ev.charge > 0;
      const S = segs.map((s) => {
        const a = cc(s.c0, s.r0), z = cc(s.c1, s.r1), len = Math.hypot(z.x - a.x, z.y - a.y);
        const steps = Math.hypot(s.c1 - s.c0, s.r1 - s.r0) / (s.c0 !== s.c1 && s.r0 !== s.r1 ? Math.SQRT2 : 1);
        return { x0: a.x, y0: a.y, ang: Math.atan2(z.y - a.y, z.x - a.x), len, t0: Math.max(0, s.at) * cT, dur: Math.max(0.03, steps * cT), gen: s.gen || 0, edge: !s.gen && s.at === 0 };
      });
      let end = 0;
      for (const s of S) end = Math.max(end, s.t0 + s.dur);
      // dens: many rays overlap additively and would burn the board white, so each strip gets dimmer / thinner as the web grows
      const dens = Math.max(0.4, Math.min(1, 1 / Math.sqrt(Math.max(1, S.length / 4))));
      const f = fx({ k: 'laser', segs: S, dens, w: cell * (charged ? 0.36 : 0.28) * (ev.source === 'card' ? 1 : 0.85) * (0.6 + 0.4 * dens), color: LASER, end, life: end + 0.42, sched: [] });
      // muzzle: from the player (or the turret) to where each first-generation ray enters
      const u = ev.unit != null ? m.units.find(x => x.uid === ev.unit) : null;
      const sx = u ? u.x : Lr.player.x, sy = u ? u.y - 6 : Lr.player.y - Lr.player.r;
      let mz = 0;
      for (const s of S) if (!s.gen && mz++ < 5) fx({ k: 'muzzle', x0: sx, y0: sy, x1: s.x0, y1: s.y0, color: LASER, life: 0.2 });
      if (u) { u.recoil = 1; u.flash = 1; }
      ring(sx, sy, 6, charged ? 52 : 36, 0.25, LASER, 3);
      if (charged) { ring(sx, sy, 10, 80, 0.4, '#ffffff', 2); addText(sx, sy - 30, '释放充能 +' + ev.charge, { size: 15, color: '#ffc2e0', life: 0.9, arc: false, vy: -40, glow: LASER }); }
      // refraction flares: scheduled at the moment the light arrives at the prism
      for (const r of ev.refracts || []) {
        f.sched.push({ t: Math.max(0, r.at) * cT, fn: () => {
          const p = cc(r.col, r.row), col = r.frozen ? '#9fe6ff' : LASER;
          P.burst(p.x, p.y, { n: big ? 6 : 10, color: '#ffffff', kind: 'spark', speed: [160, 420], life: [0.1, 0.26], drag: 4 });
          P.burst(p.x, p.y, { n: 1, color: col, kind: 'glow', speed: [0, 0], life: [0.2, 0.26], size: [cell * 0.9, cell * 1.1] });
          ring(p.x, p.y, 3, cell * 0.62, 0.22, col, 3);
          const pr = m.prisms.find(x => x.col === r.col && x.row === r.row);
          if (pr) pr.pulse = 1;
          shake(big ? 1.8 : 2.5, 0.08);
          G.Audio.play('zap');
        } });
      }
      // the climax of a big refraction web: one pink flash when the light has spread out (reduce-flash: none)
      if (big) f.sched.push({ t: end * 0.7, fn: () => {
        if (!FX.reduceFlash) { flashA = Math.max(flashA, 0.45); flashColor = LASER; tintA = Math.max(tintA, 0.2); tintColor = LASER; }
        shake(6, 0.22); zoomPunch(0.015);
      } });
      if (nRef >= 4) { const c0 = cc(2, 3); bigWord('折射 ×' + nRef, c0.x, c0.y - cell, LASER); }
      G.Audio.play('beam');
      shake(big ? 5 : 4, 0.16, 0, -1); hitstop(0.025);
    },
    prism(ev) {
      const m = FX.model;
      let p = m.prisms.find(x => x.uid === ev.uid);
      if (!p) { p = { uid: ev.uid, t: 0, pulse: 1, fade: 0 }; m.prisms.push(p); }
      Object.assign(p, { col: ev.col, row: ev.row, on: ev.on, turns: ev.turns, pulse: 1, fade: 0 });
      const e = ev.on != null ? m.enemies.get(ev.on) : null, q = e ? enemyXY(e) : cc(ev.col, ev.row), cell = L().board.cell;
      ring(q.x, q.y, cell * 0.55, cell * 0.12, 0.25, LASER, 2.5);
      if (!ev.refresh) P.burst(q.x, q.y, { n: 6, color: '#ffc2e0', kind: 'spark', speed: [50, 140], life: [0.15, 0.35] });
    },
    prismFade(ev) {
      const p = FX.model.prisms.find(x => x.uid === ev.uid);
      if (!p) return;
      p.fade = 0.001;
      const e = p.on != null ? FX.model.enemies.get(p.on) : null, q = e ? enemyXY(e) : cc(p.col, p.row);
      P.burst(q.x, q.y, { n: 5, color: '#ffc2e0', kind: 'shard', speed: [30, 90], size: [2, 3], grav: 120, life: [0.25, 0.45] });
    },
    enemyHeal(ev) {
      const e = FX.model.enemies.get(ev.uid);
      if (!e) return;
      if (ev.hpAfter != null) e.hp = ev.hpAfter; else e.hp = Math.min(e.maxHp, e.hp + (ev.amount || 0));
      if (e.hpGhost < e.hp) e.hpGhost = e.hp;
      const p = enemyXY(e), cell = L().board.cell;
      addText(p.x, p.y - cell * 0.35, '+' + ev.amount, { size: 14, color: '#6dff9a', life: 0.8, arc: false, vy: -40 });
      P.burst(p.x, p.y, { n: 6, color: '#6dff9a', kind: 'ember', speed: [10, 50], size: [3, 6], grav: -90, life: [0.3, 0.6] });
      e.flash = 0.5; e.flashColor = '#6dff9a';
    },
    // balance-3 解冻免疫: on = the freeze just ran out and this enemy can't be frozen through its next enemy turn
    thawGuard(ev) {
      const e = FX.model.enemies.get(ev.uid);
      if (!e) return;
      e.thawGuard = !!ev.on;
      if (!ev.on) return;
      const p = enemyXY(e), cell = L().board.cell;
      P.burst(p.x, p.y, { n: 6, color: '#bff4ff', kind: 'shard', speed: [40, 120], size: [2, 4], grav: 160, life: [0.3, 0.5] });
      addText(p.x, p.y - cell * 0.38, '解冻', { size: 11, color: '#bff4ff', life: 0.7, arc: false, vy: -30 });
    },
    // a freeze bounced off a thaw-guarded enemy: snowflakes flick away, no ice shell
    freezeImmune(ev) {
      const e = FX.model.enemies.get(ev.uid);
      if (!e) return;
      e.thawGuard = true;
      if (ev.chill) return; // balance-4: a chill{} follows and says "冻僵" instead of "免疫"
      const p = enemyXY(e), cell = L().board.cell;
      P.burst(p.x, p.y, { n: 7, color: '#9fe6ff', kind: 'spark', speed: [90, 220], life: [0.15, 0.32], drag: 3 });
      ring(p.x, p.y, cell * 0.25, cell * 0.5, 0.2, '#9fe6ff', 1.5);
      addText(p.x, p.y - cell * 0.38, '免疫', { size: 11, color: '#9fe6ff', life: 0.7, arc: false, vy: -30 });
    },
    // balance-4 冻不住就冻僵: the freeze couldn't land (thaw guard / freeze resist) -> weak instead. Same grey-violet as
    // the weak status icon, a few slow frost motes, no ring / no freeze sound: quieter than a real freeze.
    // ns1a 全息投影: a light plane stands on the middle column; a ghost of the card's hit point flies across it to the
    // mirror cell, where the copy resolves (its own area / hit events follow). 低: plane + ring only; 减少闪光: dimmer
    mirror(ev) {
      const Lr = L(), b = Lr.board, cell = b.cell;
      const a = cc(ev.from.col, ev.from.row), z = cc(ev.to.col, ev.to.row), mx = G.Layout.pt(Lr, b.cols / 2, 0, 0).x;
      const y0 = ev.kind === 'lane' ? b.y : Math.max(b.y, a.y - cell * 1.1), y1 = ev.kind === 'lane' ? b.y + b.h : Math.min(b.y + b.h, a.y + cell * 1.1);
      fx({ k: 'holo', x: mx, y0, y1, w: cell * 0.5, color: HOLO, life: 0.55 });
      if (HI()) {
        fx({ k: 'trail', x0: a.x, y0: a.y, x1: z.x, y1: z.y, color: HOLO, life: 0.3 });
        P.burst(mx, (y0 + y1) / 2, { n: 10, color: '#c8fdff', kind: 'spark', speed: [40, 160], life: [0.2, 0.45], spread: 6.3 });
      }
      ring(z.x, z.y, 4, cell * 0.75, 0.32, HOLO, 4);
      addText(z.x, z.y - cell * 0.62, '镜像', { size: 12, color: '#bffcff', life: 0.8 });
      G.Audio.play('beam');
    },
    // ns1a 溢流: the leftover damage shoots up the column as an amber bolt carrying its number
    overflow(ev) {
      const cell = L().board.cell, a = cc(ev.from.col, ev.from.row);
      if (!ev.to) { ring(a.x, a.y, 4, cell * 0.4, 0.2, OVERFLOW, 2); return; }
      const z = cc(ev.to.col, ev.to.row);
      const pr = projectile(a.x, a.y, z.x, z.y, OVERFLOW, 0.14); pr.heavy = true;
      addText((a.x + z.x) / 2 + cell * 0.32, (a.y + z.y) / 2, '溢 ' + ev.amount, { size: 13, color: '#ffd2a0', life: 0.7, glow: HI() ? OVERFLOW : null });
      if (HI()) P.burst(a.x, a.y - cell * 0.3, { n: 6, color: OVERFLOW, kind: 'spark', speed: [80, 200], life: [0.12, 0.3], angle: -Math.PI / 2, spread: 0.8 });
    },
    // ns1a 演化弹头: the battle level went up (the hand faces redraw from cs; battle-ui flashes the cards)
    evolve(ev) {
      const Lr = L(), R = G.Cards && G.Cards.ROMAN;
      FX.model.evolveT = time; FX.model.evolveId = ev.id;
      // one line above the power banner ("全息投影 ×0" etc. sit at player.y - 44 and may come in the same play)
      addText(Lr.player.x, Lr.player.y - 70, '演化 ' + (R ? R[ev.level - 1] : ev.level) + (ev.level >= 5 ? ' 满级' : ''), { size: 14, color: '#fff1a8', life: 1.1, glow: HI() ? '#ffd84a' : null });
      ring(Lr.player.x, Lr.player.y, Lr.player.r, Lr.player.r + 40, 0.4, '#ffd84a', 3);
    },
    chill(ev) {
      const e = FX.model.enemies.get(ev.uid);
      if (!e) return;
      if (ev.stacks != null) e.status.weak = Math.max(0, ev.stacks);
      const p = enemyXY(e), cell = L().board.cell;
      if (ev.rest) {
        // chilled a moment ago: this freeze does nothing at all, say "免疫" like the thaw guard (quiet, no burst)
        addText(p.x, p.y - cell * 0.38, '免疫', { size: 11, color: '#a0a0c0', life: 0.6, arc: false, vy: -30 });
        return;
      }
      if (ev.added > 0) e.chillRest = true;
      P.burst(p.x, p.y, { n: 4, color: '#a0a0c0', kind: 'shard', speed: [20, 60], size: [2, 3], grav: 80, life: [0.25, 0.45] });
      addText(p.x, p.y - cell * 0.38, '冻僵', { size: 11, color: '#a0a0c0', life: 0.7, arc: false, vy: -30 });
    },
    enemyShield(ev) {
      const e = FX.model.enemies.get(ev.uid);
      if (!e) return;
      e.shield = ev.shield != null ? ev.shield : (e.shield || 0) + (ev.added || 0);
      const p = enemyXY(e), cell = L().board.cell;
      if (ev.expired) return; // entry shield ran out: value update only
      ring(p.x, p.y, cell * 0.2, cell * 0.55, 0.25, ev.entry ? '#c8f0ff' : '#5ab8ff', 3);
      if (ev.added) addText(p.x, p.y - cell * 0.35, (ev.entry ? '入场护盾 +' : '+') + ev.added + (ev.entry ? '' : ' 护盾'), { size: 11, color: ev.entry ? '#e6f7ff' : '#9fd4ff', life: 0.8, arc: false, vy: -36 });
    },
    intent(ev) {
      const m = FX.model;
      m.intents[ev.uid] = { step: ev.step, action: ev.action || {}, name: ev.name || (ev.action && ev.action.name) || '', at: time };
      const e = m.enemies.get(ev.uid);
      if (e) { const p = enemyXY(e); ring(p.x, p.y, 6, L().board.cell * 0.9, 0.3, (e.defObj && e.defObj.color) || '#ff3b5c', 2); }
    },
    // bosses-1 phases: lit pip, traits (march -> gauge, 1.6 cap), the next art form; a real switch gets the wave-banner
    // style banner "第二阶段 · <name>", the crown cracking (burst + ring) and a shake (no flash with 减少闪光)
    phase(ev) {
      const e = FX.model.enemies.get(ev.uid);
      if (!e) return;
      e.phase = ev.phase; e.phaseTotal = ev.total || 3;
      if (ev.traits) e.traits = ev.traits.slice();
      if (ev.initial) return;
      const p = enemyXY(e), cell = L().board.cell, fc = (e.defObj && e.defObj.color) || '#ffd23f';
      const N = ['', '一', '二', '三', '四', '五'];
      banner('第' + (N[ev.phase] || ev.phase) + '阶段 · ' + (ev.name || ''), e.defObj.name || '', fc, 1.5, true, true, 0.1, p.y < L().board.y + L().board.h * 0.5 ? 0.66 : 0.24);
      ring(p.x, p.y, 8, cell * 2.6, 0.5, fc, 8, 0.05);
      P.burst(p.x, p.y - cell * 0.5, { n: HI() ? 28 : 12, color: fc, kind: 'shard', speed: [120, 380], life: [0.35, 0.8], drag: 2 });
      e.flash = 1.5;
      if (HI()) { hitstop(0.06); zoomPunch(0.02); if (!FX.reduceFlash) { tintA = Math.max(tintA, 0.35); tintColor = fc; } }
      shake(7, 0.3);
      G.Audio.play('wave');
      wait += 0.35;
    },
    // bosses-1 march: the round's window starts again (gauge back to 0) / the boss was pushed back a row
    staggerMark(ev) {
      const e = FX.model.enemies.get(ev.uid);
      if (e) { e.hpMark = ev.mark; e.need = ev.need; }
    },
    stagger(ev) {
      const e = FX.model.enemies.get(ev.uid);
      if (!e) return;
      const p = enemyXY(e), cell = L().board.cell;
      e.knock = 1; e.kdx = 0; e.kdy = -1;
      addText(p.x, p.y - cell * 0.8, '击退!', { size: 18, color: '#ffd23f', life: 0.9, arc: false, vy: -30, glow: '#ffb43a' });
      ring(p.x, p.y, 6, cell * 1.4, 0.3, '#ffd23f', 4);
      shake(5, 0.2, 0, -1);
      G.Audio.play('hit');
    },
    fission(ev) {
      const e = FX.model.enemies.get(ev.uid);
      if (!e) return;
      const p = enemyXY(e), cell = L().board.cell;
      const fc = (e.defObj && e.defObj.color) || '#ff33aa';
      ring(p.x, p.y, 6, cell * 1.8, 0.4, fc, 5);
      if (!HI()) { // 画质 低: the m5c split burst
        P.burst(p.x, p.y, { n: 16, color: fc, kind: 'shard', speed: [120, 320], life: [0.3, 0.6], drag: 2 });
        addText(p.x, p.y - cell * 0.7, '裂变！', { size: 16, color: '#ff8af0', life: 1, arc: false, vy: -30 });
        shake(5, 0.2); G.Audio.play('explode');
        return;
      }
      // visual-1 phase moment: the core blows a shockwave, freezes a beat, the board tints its colour
      ring(p.x, p.y, 10, cell * 3.2, 0.6, fc, 9, 0.05);
      ring(p.x, p.y, 4, cell * 1.2, 0.3, '#ffffff', 3);
      P.burst(p.x, p.y, { n: 26, color: fc, kind: 'shard', speed: [140, 420], life: [0.35, 0.75], drag: 2 });
      e.flash = 1.8;
      hitstop(0.08); zoomPunch(0.025);
      if (!FX.reduceFlash) { tintA = Math.max(tintA, 0.4); tintColor = fc; }
      addText(p.x, p.y - cell * 0.7, '裂变！', { size: 22, color: '#ff8af0', life: 1.1, arc: false, vy: -30, glow: fc });
      shake(8, 0.3); G.Audio.play('explode');
    },
    turnStart(ev) {
      const m = FX.model;
      m.turn = ev.turn; m.combo = 0; m.comboT = 9; m.block = ev.block != null ? ev.block : 0;
      m.lockUid = null;
      for (const u of m.units) u.tempAtk = 0;
      // time1: a halt holds for the enemy phase it was set for; its immunity (faded clock) lasts this turn too
      for (const v of m.enemies.values()) if (v.status.halt) { v.status.halt = 0; v.status.tguard = 1; }
      banner('你的回合 · 第 ' + ev.turn + ' 回合', '', '#44eeff', 0.9);
      G.Audio.play('turn');
    },
    // balance-4 顺延: energy / cards earned by kills outside your turn, paid out now (after the normal reset and draw)
    carryOver(ev) {
      const Lr = L(), parts = [];
      if (ev.energy > 0) parts.push('+' + ev.energy + ' 能量');
      if (ev.draw > 0) parts.push('+' + ev.draw + ' 张');
      if (!parts.length) return;
      // hotfix-m5a (acceptance-m5a suggestion 3): bigger (17) and longer (fully visible ~1.2 s, then fades), just above
      // the player row instead of over the hand, where the drawn cards fly in. Same colour, no glow: no brighter than the
      // other hints.
      const y = Math.max(Lr.board.y + Lr.board.h + 12, Lr.player.y - Lr.player.r - 18);
      addText(Lr.W / 2, y, '延续 ' + parts.join(' '), { size: 17, color: '#ffe14a', life: 1.85, arc: false, vy: -8 });
    },
    enemyTurn() {
      const m = FX.model;
      banner(m.combo >= 5 ? '敌方回合 · 本回合 ' + m.combo + ' 连杀' : '敌方回合', '', '#ff3b5c', 0.8);
      action = newAction('enemy', null, '#ff8a2a');
    },
    combo(ev) {
      const m = FX.model;
      if (ev.count > m.combo) { m.combo = ev.count; m.comboT = 0; }
    },
    handFull(ev) {
      const m = FX.model, Lr = L(), d = L().discardPile;
      m.discardCount++;
      if (time - (m.fullAt || -9) > 0.6) {
        m.fullAt = time;
        if (FX.onToast) FX.onToast('手牌已满，抽到的牌进入弃牌堆', '#ffb04a');
        else addText(Lr.W / 2, Lr.hand.y - 30, '手牌已满', { size: 16, color: '#ffb04a', life: 1.1, arc: false, vy: -30 });
        G.Audio.play('full');
      }
      P.burst(d.x + d.w / 2, d.y + d.h / 2, { n: 8, color: '#ffb04a', kind: 'spark', speed: [60, 180], life: [0.2, 0.4] });
    },
    // ---- time1 (new-skills v2.1 E30): moves (the sprite follows), time states, 重演, 引信, 末日钟, 热量, 冰壶, 殉爆, 斥力 ----
    rewind(ev) { timeMove(ev, 0.28, TIME, true); },
    advance(ev) { timeMove(ev, 0.22, '#ff8a9a', false); },
    rewindFail(ev) { cellWord(ev, '无处可退', '#b8bcd8'); },
    timeImmune(ev) {
      const v = FX.model.enemies.get(ev.uid);
      if ((action.imm = (action.imm || 0) + 1) <= 3) cellWord(ev, '时间免疫', 'rgba(246,227,180,0.8)');
      if (v) { const p = enemyXY(v); ring(p.x, p.y, L().board.cell * 0.5, L().board.cell * 0.3, 0.25, TIME, 2); }
    },
    timeGuard(ev) { const v = FX.model.enemies.get(ev.uid); if (v) v.status.tguard = ev.on && !v.status.halt ? 1 : 0; },
    halt(ev) {
      const v = FX.model.enemies.get(ev.uid);
      if (!v) return;
      v.status.halt = 1; v.status.tguard = 0;
      const p = enemyXY(v);
      ring(p.x, p.y, L().board.cell * 0.7, L().board.cell * 0.35, 0.3, TIME, 3);
      if ((action.halts = (action.halts || 0) + 1) <= 3) addText(p.x, p.y - 18, '停摆', { size: 12, color: TIME, life: 0.8, arc: false, vy: -30 });
      G.Audio.play('select');
    },
    haltImmune(ev) { cellWord(ev, '首领不受影响', '#b8bcd8'); },
    bossDelay(ev) {
      const v = FX.model.enemies.get(ev.uid);
      if (v) v.delayed = true;
      const p = v ? enemyXY(v) : cc(ev.col, ev.row), cell = L().board.cell;
      ring(p.x, p.y, cell * 1.2, cell * 0.4, 0.4, TIME, 4);
      addText(p.x, p.y - cell * 0.6, '延后 1 回合', { size: 14, color: TIME, life: 1.1, arc: false, vy: -26 });
      G.Audio.play('select');
    },
    bossDelayed(ev) { const v = FX.model.enemies.get(ev.uid); if (v) v.delayed = false; },
    rerunQueued(ev) {
      const m = FX.model;
      if (!m.reruns.some((r) => r.seq === ev.seq)) m.reruns.push({ id: ev.id, seq: ev.seq });
      const q = L().queue;
      addText(q.x + q.w - 40, q.y + q.h + 10, '重演 +1', { size: 11, color: TIME, life: 0.8, arc: false, vy: -20 });
    },
    rerunFull() { const q = L().queue; addText(q.x + q.w - 40, q.y + q.h + 10, '重演已满', { size: 11, color: '#b8bcd8', life: 0.9, arc: false, vy: -20 }); },
    rerun(ev) { replayStart(ev, '重演'); FX.model.reruns = FX.model.reruns.filter((r) => r.seq !== ev.seq); },
    replay(ev) { replayStart(ev, '回放'); },
    fuse(ev) {
      const v = FX.model.enemies.get(ev.on);
      if (!v) return;
      v.status.fuse = ev.turns; v.fuseAmt = ev.amount;
      const p = enemyXY(v);
      P.burst(p.x, p.y - 8, { n: 6, color: '#ffb347', kind: 'spark', speed: [60, 160], life: [0.15, 0.3] });
    },
    fuseTick(ev) { const v = FX.model.enemies.get(ev.on); if (v) v.status.fuse = ev.turns; },
    fuseDrop(ev) { const v = FX.model.enemies.get(ev.on); if (v) v.status.fuse = 0; },
    fuseFull(ev) { cellWord(ev, '引信已满', '#b8bcd8'); },
    fuseBlast(ev) {
      const v = FX.model.enemies.get(ev.on);
      if (v) v.status.fuse = 0;
      H.explode({ col: ev.col, row: ev.row, cells: ev.cells });
    },
    sealed(ev) {
      const v = FX.model.enemies.get(ev.uid);
      if (v) v.status.sealed = ev.amount || 0;
      if (v && ev.released > 0) { const p = enemyXY(v); P.burst(p.x, p.y, { n: 10, color: '#ffe14a', kind: 'spark', speed: [200, 480], life: [0.1, 0.25], drag: 3 }); }
    },
    clock(ev) {
      const m = FX.model;
      m.clock = Object.assign(m.clock || { max: 8 }, { n: ev.n, amount: ev.amount, pulse: 1 });
      if (m.clock.max == null || ev.n > m.clock.max) m.clock.max = ev.n;
    },
    clockRing(ev) {
      const Lr = L(), b = Lr.board, m = FX.model;
      if (m.clock) m.clock.pulse = 1.5;
      const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
      ring(cx, cy, 6, Math.max(b.w, b.h) * 0.6, 0.6, TIME, 6);
      if (!FX.reduceFlash) { flashA = Math.max(flashA, 0.35); flashColor = TIME; }
      banner('末日时钟', ev.amount ? '全场 ' + ev.amount + ' 伤害' : '', TIME, 1.1, false, false);
      shake(5, 0.2);
      G.Audio.play('explode');
    },
    overheat() {
      const Lr = L();
      ring(Lr.player.x, Lr.player.y, Lr.player.r, Lr.player.r + 60, 0.45, '#ff8a2a', 5);
      if (!FX.reduceFlash) { tintA = Math.max(tintA, 0.3); tintColor = '#ff6a2a'; }
      addText(Lr.player.x, Lr.player.y - 56, '过热！', { size: 15, color: '#ff8a2a', life: 1 });
    },
    slide(ev) { timeMove(ev, 0.3, '#9fe6ff', false); },
    slideHit(ev) { H.pushBlocked({ uid: ev.uid, blocker: ev.blocker }); },
    launch(ev) { timeMove(ev, 0.3, '#ffd27a', false); },
    launchHit(ev) { H.pushBlocked({ uid: ev.uid, blocker: ev.blocker }); },
    knockback(ev) { timeMove(ev, 0.16, null, false); },
    repel(ev) { timeMove(ev, 0.22, '#9fe6ff', false); },
    repelWave(ev) {
      const p = cc(ev.col, ev.row), cell = L().board.cell;
      onGround(ring(p.x, p.y, cell * 0.3, cell * 2.2, 0.35, '#9fe6ff', 4), p);
      G.Audio.play('select');
    },
    rotate(ev) {
      const p = cc(ev.col, ev.row), cell = L().board.cell;
      onGround(fx({ k: 'swirl', x: p.x, y: p.y, r: cell * 1.5, life: 0.45, color: GRAV, seed: Math.random() * 9 }), p);
      for (const mv of ev.moves || []) {
        const v = FX.model.enemies.get(mv.uid);
        if (v) { v.mv = { from: mv.from, t: 0, dur: 0.3 }; v.col = mv.to.col; v.row = mv.to.row; }
      }
      G.Audio.play('select');
    },
    unitScrap(ev) {
      const m = FX.model, u = m.units.find((x) => x.uid === ev.uid);
      if (u) {
        P.burst(u.x, u.y, { n: 10, color: '#c8d4e8', kind: 'spark', speed: [80, 260], life: [0.15, 0.35] });
        m.unitScrapAt = { x: u.x, y: u.y };
        m.units = m.units.filter((x) => x !== u);
      }
    },
    unitBlast(ev) {
      const m = FX.model, p = cc(ev.col, ev.row), from = m.unitScrapAt;
      if (from) projectile(from.x, from.y, p.x, p.y, '#7dff8a', 0.16);
      m.unitScrapAt = null;
      H.explode({ col: ev.col, row: ev.row, cells: ev.cells });
    },
    relicTrigger(ev) {
      const d = G.Data && G.Data.relics && G.Data.relics[ev.relic];
      const Lr = L();
      FX.model.relicFlash[ev.relic] = time;
      G.Audio.play('relicPing');
      // bugsweep-2: several triggers in a row used to print on top of each other (unreadable): the same relic again
      // counts up ("… 触发 ×2"), a different one goes on the next line up
      const name = (d ? d.name : ev.relic) + ' 触发';
      const live = texts.filter((t) => t.relic && t.t < t.life * 0.7);
      const same = live.find((t) => t.relic === ev.relic);
      if (same) { same.n = (same.n || 1) + 1; same.str = name + ' ×' + same.n; same.t = Math.min(same.t, 0.2); return; }
      const t = addText(Lr.player.x, Lr.player.y - 50 - live.length * 16, name, { size: 12, color: '#ffe14a', life: 1.1 });
      if (t) { t.relic = ev.relic; t.x = Lr.player.x; }
    },
    // daily-ui: a daily rule doing something (汲取 heal, 失血 loss): the relic trigger's light text, in the rule's colour
    // (boon green, bane red); no flash
    dailyTrigger(ev) {
      const d = G.Data && G.Data.dailyRules && G.Data.dailyRules[ev.rule];
      const Lr = L(), key = 'daily:' + ev.rule;
      G.Audio.play('relicPing');
      const name = (d ? d.name : ev.rule) + ' 触发';
      const live = texts.filter((t) => t.relic && t.t < t.life * 0.7);
      const same = live.find((t) => t.relic === key);
      if (same) { same.n = (same.n || 1) + 1; same.str = name + ' ×' + same.n; same.t = Math.min(same.t, 0.2); return; }
      const t = addText(Lr.player.x, Lr.player.y - 50 - live.length * 16, name, { size: 12, color: d && d.kind === 'bane' ? '#ff7a9a' : '#7dff8a', life: 1.1 });
      if (t) { t.relic = key; t.x = Lr.player.x; }
    },
    won() {
      FX.model.status = 'won';
      // queue behind the combo pop / tier words so "屠场" / "267!" / "胜利" never pile up on each other
      let d = 0;
      for (const w of words) d = Math.max(d, w.life - w.t);
      if (FX.model.combo >= 5) d = Math.max(d, (HI() ? 0.55 : 0.4) - FX.model.comboPopT);
      if (sumText) d = Math.max(d, Math.min(0.5, sumText.life - sumText.t));
      for (const t of texts) if (t.merge) t.life = Math.min(t.life, t.t + 0.45);
      banner('胜 利', FX.model.bossDown ? '首领已被击破' : '战场已清空', '#ffe14a', 2.4, true, false, Math.max(0, d));
      const Lr = L();
      for (let i = 0; i < 5; i++) {
        P.burst(rnd(40, Lr.W - 40), rnd(Lr.board.y, Lr.board.y + Lr.board.h), { n: 20, color: ['#ffe14a', '#44eeff', '#ff33aa', '#6dff9a', '#ffffff'][i], kind: 'shard', speed: [60, 260], grav: 160, life: [0.8, 1.6], drag: 1 });
      }
      G.Audio.play('victory');
    },
    lost() {
      FX.model.status = 'lost';
      banner('失 败', '', '#ff3b5c', 3, true);
      G.Audio.play('defeat');
    },
  };

  function comboStyle(n) { for (const t of COMBO_TIERS) if (n >= t[0]) return t; return COMBO_TIERS[COMBO_TIERS.length - 1]; }

  const FX = {
    busy: false,
    model: emptyModel(),
    reduceFlash: false,
    // resolvers set by the battle UI (demo or real data)
    cardDef: (card) => (G.Cards && G.Cards.resolve ? G.Cards.resolve(card) : G.Data.cards[card.id]),
    enemyDef: (def) => G.BattleRender.resolveEnemy(def),
    onEvent: null,
    get time() { return time; },
    get pending() { return queue.length; },
    get zoom() { return zoomT > 0 ? 1 + zoomA * (zoomT / 0.12) : 1; },
    shake, hitstop, annotate,
    // Ice shatter at logical (x, y): ice-blue shards + frost ring + crack lines, optional cell flash on o.cells and
    // the shatter damage number (o.amount). o.small: lighter version (many at once). Used by the 'shatter' event.
    // fx-3: ice shards + an ice lance fly at every neighbour cell (o.cells) that holds an enemy, so the spread of the
    // shatter damage reads before the hits land. o.gen: chain generation (pitch rises), o.quiet: same-generation sibling.
    shatter(x, y, o) {
      o = o || {};
      const cell = L().board.cell, iceLive = effects.filter(f => f.ice).length;
      const many = o.small || action.kills >= 12 || iceLive >= 4;
      const r = cell * (o.r || 0.5);
      shatter(x, y, 'hex', '#bff4ff', r, 0, 0, 1.15);
      if (!many) shatter(x, y, 'diamond', '#ffffff', r * 0.6, 0, 0, 1.5);
      const cells = Array.isArray(o.cells) ? o.cells : [];
      let lances = effects.filter(f => f.lance).length;
      for (const c of cells) {
        const q = cc(c.col, c.row), dx = q.x - x, dy = q.y - y, d = Math.hypot(dx, dy) || 1, a = Math.atan2(dy, dx);
        let hit = false;
        for (const e of FX.model.enemies.values()) if (e.col === c.col && e.row === c.row && e.dying <= 0) { hit = true; break; }
        // speed ~ 4x distance with drag 2.6 over ~0.4 s: the shards come to rest around the neighbour cell
        P.burst(x, y, { n: many ? (hit ? 1 : 0.5) : hit ? 3 : 1.5, color: hit ? '#bff4ff' : '#7fd8ff', kind: 'shard', speed: [d * 3.2, d * 4.4], size: [3, 6], life: [0.34, 0.46], angle: a, spread: 0.32, drag: 2.6 });
        // playtest-3 N3: big chains turned the top rows white; fewer lances, dimmer once there are several
        if (hit && lances < 14) { lances++; const ln = fx({ k: 'lance', x0: x, y0: y, x1: q.x, y1: q.y, life: 0.22 }); ln.lance = true; ln.dim = many || lances > 5; }
      }
      P.burst(x, y, { n: many ? 4 : 10, color: '#9fe6ff', kind: 'shard', speed: [120, 380], size: [3, 6], life: [0.3, 0.6], drag: 2.4 });
      P.burst(x, y, { n: many ? 3 : 8, color: '#dff8ff', kind: 'spark', speed: [240, 620], life: [0.1, 0.26], drag: 4 });
      P.burst(x, y, { n: 1, color: '#7fdcff', kind: 'glow', speed: [0, 0], life: [0.26, 0.32], size: many ? [cell * 0.7, cell * 0.8] : [cell * 1.2, cell * 1.4] });
      ring(x, y, 4, cell * 1.45, 0.32, '#bff4ff', 5).ice = true;
      if (!many) ring(x, y, 2, cell * 0.9, 0.22, '#ffffff', 2.5);
      fx({ k: 'crack', x, y, r: cell * 1.35, life: 0.42, seed: Math.random() * 100, n: many ? 5 : 8 }).ice = true;
      if (cells.length && effects.filter(f => f.boom).length < 3) cellFlash(cells, '#7fd8ff', 0.28).boom = true;
      stain(x, y, '#9fe6ff', cell * 0.7, many ? 4 : 10);
      if (!many) { shake(4, 0.16); hitstop(0.03); }
      if (!o.quiet || !many) G.Audio.play('shatter', { gen: o.gen || 1 });
    },
    comboAnchor() { const q = L().queue; return { x: q.x + q.w - 6, y: q.y + q.h / 2 }; },
    reset(cs, opts) {
      queue = []; wait = 0; hitstopT = 0; shakeA = 0; shakeT = 0; zoomT = 0; slowT = 0; slowScale = 1;
      effects = []; texts = []; banners = []; orbs = []; words = [];
      if (G.ShipFX) G.ShipFX.clear(); flashA = 0; vignette = 0; tintA = 0; borderA = 0; sumText = null;
      if (decal) decal.g.clearRect(0, 0, decal.width, decal.height);
      action = newAction('enemy', null, '#ff8a2a');
      P.clear();
      const m = FX.model = emptyModel();
      if (!cs) return;
      m.hp = m.hpGhost = cs.hp; m.maxHp = cs.maxHp || cs.hp || 1; m.block = cs.block || 0; m.energy = cs.energy || 0;
      m.gold = (cs.run && cs.run.gold) || 0; m.wave = cs.wave || 1; m.waveTotal = waveTotal(cs);
      m.queueCount = (cs.queue || []).length; m.queuePreview = (cs.queue || []).slice(0, 5);
      m.turn = cs.turn || 1; m.status = cs.status || 'playing';
      m.drawCount = (cs.draw || []).length + (cs.hand || []).length; m.discardCount = (cs.discard || []).length;
      m.relics = (cs.relics || []).slice(); m.relicCounters = cs.relicState || {}; m.powers = Object.assign({}, cs.powers || {});
      syncWells(m, cs);
      syncPrisms(m, cs);
      syncTime(m, cs);
      if (opts && opts.withEnemies) FX.sync(cs, true);
      // resumed after a refresh: show the boss intents the replay produced (engine-fixes-2)
      if (cs.resumed && Array.isArray(cs.resumed.intents)) {
        for (const ev of cs.resumed.intents) m.intents[ev.uid] = { step: ev.step, action: ev.action || {}, name: ev.name || (ev.action && ev.action.name) || '', at: time };
      }
    },
    consume(events) {
      if (!events || !events.length) return;
      // a new batch while the previous is still playing (buffered input): hurry the backlog along
      if (queue.length) for (const ev of queue) { if (ev.__d) ev.__d *= 0.5; if (ev.__pre && !ev.__preDone) ev.__pre *= 0.5; if (ev.__cellT) ev.__cellT *= 0.5; }
      const out = annotate(events);
      for (const ev of out) queue.push(ev);
      FX.busy = true;
    },
    // Reconcile with authoritative state (after animations finished).
    sync(cs, instant) {
      const m = FX.model;
      if (!cs) return;
      const seen = new Set();
      const grid = cs.board && cs.board.grid;
      if (grid) {
        for (let r = 0; r < grid.length; r++) for (let c = 0; c < grid[r].length; c++) {
          const e = grid[r][c];
          if (!e) continue;
          seen.add(e.uid);
          let v = m.enemies.get(e.uid);
          if (!v) { v = addEnemy(e.uid, e.def, c, r, e.hp, e.maxHp, e); if (instant) v.spawnT = 1; }
          if (v.col !== c || v.row !== r) { v.mv = instant ? null : { from: { col: v.col, row: v.row }, t: 0, dur: 0.2 }; v.col = c; v.row = r; }
          v.hp = e.hp; v.maxHp = e.maxHp || v.maxHp; if (e.atk != null) v.atk = e.atk; v.shield = e.shield || 0;
          if (e.traits) v.traits = e.traits;
          if (e.phase) v.phase = e.phase; // bosses-1
          if (e.hpMark != null) { v.hpMark = e.hpMark; if (G.Bosses) v.need = G.Bosses.staggerNeed(e); }
          v.spawned = e.spawned || 0; if (e.speed != null) v.speed = e.speed;
          if (e.status) { for (const k in v.status) v.status[k] = e.status[k] || 0; for (const k in e.status) if (typeof e.status[k] === 'number') v.status[k] = e.status[k]; }
          v.thawGuard = e.thawGuard != null; // balance-3 解冻免疫
          v.chillRest = e.chillRest != null && cs.turn <= e.chillRest; // balance-4 刚冻僵
          enemyTime(v, e, cs); // time1 E30
        }
        for (const v of m.enemies.values()) if (!seen.has(v.uid) && v.dying <= 0) v.dying = 0.001;
      }
      m.hp = cs.hp; m.maxHp = cs.maxHp || m.maxHp; m.block = cs.block || 0; m.energy = cs.energy;
      m.queueCount = (cs.queue || []).length; m.queuePreview = (cs.queue || []).slice(0, 5);
      m.drawCount = (cs.draw || []).length; m.discardCount = (cs.discard || []).length;
      if (cs.run) m.gold = cs.run.gold || 0;
      if (cs.wave) m.wave = cs.wave;
      m.waveTotal = Math.max(m.waveTotal, waveTotal(cs));
      if (cs.turn) m.turn = cs.turn;
      if (cs.units) {
        const old = m.units;
        const used = new Set();
        m.units = cs.units.map(u => {
          let v = old.find(o => o.uid === u.uid);
          if (!v) { let slot = 0; while (used.has(slot) || old.some(o => o.slot === slot && cs.units.some(c => c.uid === o.uid))) slot++; const p = G.BattleRender.unitSlot(L(), slot); v = { uid: u.uid, unit: u.id, slot, x: p.x, y: p.y, spawnT: instant ? 1 : 0, recoil: 0, flash: 0 }; }
          used.add(v.slot);
          v.atk = u.atk;
          return v;
        });
      }
      if (cs.powers) { m.powers = Object.assign({}, cs.powers); }
      if (cs.relics) { m.relics = cs.relics.slice(); m.relicCounters = cs.relicState || {}; }
      syncWells(m, cs);
      syncPrisms(m, cs);
      syncTime(m, cs);
      for (const uid in m.intents) { const v = m.enemies.get(+uid) || m.enemies.get(uid); if (!v || v.dying > 0) delete m.intents[uid]; }
    },
    update(dt) {
      time += dt;
      const m = FX.model;
      m.energyPulse = Math.max(0, m.energyPulse - dt * 2);
      if (m.clock && m.clock.pulse > 0) m.clock.pulse = Math.max(0, m.clock.pulse - dt * 2);
      for (const w of m.wells) { w.t += dt; w.pulse = Math.max(0, w.pulse - dt * 2.5); }
      // m5b prisms: a carried prism keeps its enemy's cell (so it stays there when the enemy dies); faded ones go
      for (let i = m.prisms.length - 1; i >= 0; i--) {
        const p = m.prisms[i];
        p.t = (p.t || 0) + dt; p.pulse = Math.max(0, (p.pulse || 0) - dt * 3);
        if (p.on != null) { const e = m.enemies.get(p.on); if (e && e.dying <= 0) { p.col = e.col; p.row = e.row; } else p.on = null; }
        if (p.fade > 0) { p.fade += dt / 0.3; if (p.fade >= 1) m.prisms.splice(i, 1); }
      }
      if (zoomT > 0) zoomT = Math.max(0, zoomT - dt);
      if (hitstopT > 0) { hitstopT -= dt; return; }
      if (slowT > 0) { slowT -= dt; dt *= slowScale; }
      // event scheduler
      wait -= dt;
      let guard = 0;
      while (queue.length && guard++ < 600) {
        const ev = queue[0];
        if (ev.__pre && !ev.__preDone) { ev.__preDone = true; wait += ev.__pre; }
        if (wait > 0) break;
        queue.shift();
        const h = H[ev.type];
        if (h) { try { h(ev); } catch (err) { console.error('FX handler', ev.type, err); } }
        if (FX.onEvent) FX.onEvent(ev);
        wait += ev.__d || 0;
        if (hitstopT > 0) break;
      }
      if (!queue.length && wait < 0) wait = 0;
      // units
      for (const u of m.units) {
        if (u.spawnT < 1) u.spawnT = Math.min(1, (u.spawnT || 0) + dt / 0.3);
        if (u.recoil > 0) u.recoil = Math.max(0, u.recoil - dt * 6);
        if (u.flash > 0) u.flash = Math.max(0, u.flash - dt * 4);
        if (u.pop > 0) u.pop = Math.max(0, u.pop - dt * 2.5);
      }
      // enemies
      let blocking = false;
      const list = m.enemyList; list.length = 0;
      const hiG = HI(); // 画质 低: the m5c 0.2 s death flash (高: the art breaks apart over 0.4 s / a boss over 0.9 s)
      for (const e of m.enemies.values()) {
        if (e.spawnT < 1) { e.spawnT += dt / 0.28; blocking = true; }
        if (e.mv) { e.mv.t += dt; if (e.mv.t >= e.mv.dur) e.mv = null; else blocking = true; }
        if (e.lunge > 0) { e.lunge += dt / (e.lungeDur || 0.22); if (e.lunge >= 1) e.lunge = 0; }
        if (e.emptyT > 0) e.emptyT = Math.max(0, e.emptyT - dt);
        if (e.charge > 0) e.charge = Math.max(0, e.charge - dt * 4);
        if (e.flash > 0) e.flash = Math.max(0, e.flash - dt * 7);
        if (e.knock > 0) e.knock = Math.max(0, e.knock - dt * 9);
        if (e.thawT > 0) e.thawT = Math.max(0, e.thawT - dt / 0.5);
        if (e.hpGhost > e.hp) e.hpGhost = Math.max(e.hp, e.hpGhost - dt * e.maxHp * 1.6);
        if (e.dying > 0) { e.dying += dt; if (e.dying > (!hiG ? 0.2 : e.defObj.tier === 'boss' && !e.silent ? 0.9 : 0.4)) { m.enemies.delete(e.uid); continue; } }
        if (e.dying <= 0 && e.status.burn > 0 && Math.random() < dt * 6) {
          const p = enemyXY(e);
          P.burst(p.x + rnd(-8, 8), p.y + 6, { n: 1, color: '#ff7a1a', kind: 'ember', speed: [5, 20], size: [3, 6], grav: -110, life: [0.4, 0.7], angle: -Math.PI / 2, spread: 0.8 });
        }
        // frozen: a frost mote now and then drifts off the ice shell
        if (e.dying <= 0 && e.status.freeze > 0 && Math.random() < dt * 2.5) {
          const p = enemyXY(e);
          P.burst(p.x + rnd(-12, 12), p.y + rnd(-10, 6), { n: 1, color: '#dff8ff', kind: 'shard', speed: [4, 16], size: [1.5, 3], grav: 30, life: [0.5, 0.9], angle: Math.PI / 2, spread: 1.2 });
        }
        list.push(e);
      }
      list.sort((a, b) => a.row - b.row || a.col - b.col);
      m.playerFlash = Math.max(0, m.playerFlash - dt * 3);
      m.playerPulse = Math.max(0, m.playerPulse - dt * 4);
      m.blockPulse = Math.max(0, m.blockPulse - dt * 4);
      m.warnT = Math.max(0, m.warnT - dt);
      if (m.hpGhost > m.hp) m.hpGhost = Math.max(m.hp, m.hpGhost - dt * m.maxHp * 0.5); else m.hpGhost = m.hp;
      m.comboT += dt; m.comboPopT += dt; m.comboPulse = Math.max(0, m.comboPulse - dt * 5);
      if (G.ShipFX) G.ShipFX.update(dt); // grunt-ship missiles / explosions (frozen by the hit-stop like the rest)
      for (let i = effects.length - 1; i >= 0; i--) {
        const f = effects[i]; f.t += dt;
        // m5b: timed side effects of one effect (laser refraction flares)
        if (f.sched) for (const s of f.sched) if (!s.done && f.t >= s.t) { s.done = true; try { s.fn(); } catch (err) { console.error('FX sched', err); } }
        if (f.t >= f.life) effects.splice(i, 1);
      }
      for (let i = texts.length - 1; i >= 0; i--) {
        const t = texts[i]; t.t += dt; t.pt += dt;
        if (t.grav) { t.vy += t.grav * dt; t.x += t.vx * dt; t.y += t.vy * dt; t.vx *= Math.max(0, 1 - dt * 3); }
        else { t.y += t.vy * dt; t.vy *= Math.max(0, 1 - dt * 2.5); }
        if (t.t >= t.life) texts.splice(i, 1);
      }
      for (let i = banners.length - 1; i >= 0; i--) { const b = banners[i]; b.t += dt; if (b.t >= b.life) banners.splice(i, 1); }
      for (let i = words.length - 1; i >= 0; i--) { const w = words[i]; w.t += dt; if (w.t >= w.life) words.splice(i, 1); }
      for (let i = orbs.length - 1; i >= 0; i--) { const o = orbs[i]; o.t += dt; if (o.t >= o.dur) { orbs.splice(i, 1); m.comboPulse = 1; } }
      if (sumText && sumText.t >= sumText.life) sumText = null;
      flashA = Math.max(0, flashA - dt * 8);
      vignette = Math.max(0, vignette - dt * 2);
      tintA = Math.max(0, tintA - dt * 1.2);
      borderA = Math.max(0, borderA - dt * 1.4);
      if (shakeT > 0) shakeT -= dt;
      // decal fade
      if (decal && decalLive > 0) {
        decalLive -= dt;
        const g = decal.g;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalCompositeOperation = 'destination-out';
        g.fillStyle = 'rgba(0,0,0,' + Math.min(1, 1 - Math.pow(0.03, dt / 2.5)) + ')';
        g.fillRect(0, 0, decal.width, decal.height);
        g.globalCompositeOperation = 'source-over';
        if (decalLive <= 0) g.clearRect(0, 0, decal.width, decal.height);
      }
      P.update(dt);
      FX.busy = queue.length > 0 || wait > 0.001 || blocking;
    },
    shakeOffset() {
      if (shakeT <= 0) return { x: 0, y: 0 };
      const k = shakeA * (shakeT / shakeDur);
      // noise sampled at a fixed 60Hz so 120Hz screens don't shake twice as frantically
      const f = Math.floor(time * 60), n1 = hash01(f), n2 = hash01(f + 7.31);
      if (shakeDX || shakeDY) {
        // directional kick with damped spring-back plus a little noise
        const ph = (shakeDur - shakeT) * 55;
        const s = Math.cos(ph) * k;
        return { x: shakeDX * s + (n1 - 0.5) * k * 0.4, y: shakeDY * s + (n2 - 0.5) * k * 0.4 };
      }
      return { x: (n1 - 0.5) * 2 * k, y: (n2 - 0.5) * 2 * k };
    },
    // residue layer, drawn under the enemies
    drawDecals(g) {
      if (!decal || decalLive <= 0) return;
      const b = L().board;
      g.save(); g.globalCompositeOperation = 'lighter';
      g.drawImage(decal, b.x, b.y, b.w, b.h);
      g.restore();
    },
    // World-space effects (drawn inside the shaken layer)
    drawWorld(g) {
      const Lr = L(), b = Lr.board;
      g.save();
      g.globalCompositeOperation = 'lighter';
      for (const f of effects) {
        if (f.t < 0) continue;
        const k = f.t / f.life;
        if (f.k === 'cells' && f.sweep) {
          // visual-1: whole-board hits light up as the wave front passes each cell instead of one board-wide strobe
          const sw = f.sweep, cl = 0.36, amax = FX.reduceFlash ? 0.22 : 0.45;
          g.fillStyle = f.color;
          for (const c of f.cells) {
            const cp = cc(c.col, c.row);
            const lk = (f.t - Math.hypot(cp.x - sw.x, cp.y - sw.y) / sw.v) / cl;
            if (lk <= 0 || lk >= 1) continue;
            g.globalAlpha = (lk < 0.15 ? lk / 0.15 : 1 - (lk - 0.15) / 0.85) * amax;
            g.beginPath(); G.Layout.quadPath(g, G.Layout.cellQuad(Lr, c.col, c.row, 2)); g.fill();
          }
        } else if (f.k === 'cells') {
          g.globalAlpha = (1 - k) * (FX.reduceFlash ? 0.3 : 0.5);
          g.fillStyle = f.color;
          g.beginPath();
          for (const c of f.cells) G.Layout.quadPath(g, G.Layout.cellQuad(Lr, c.col, c.row, 2));
          g.fill();
        } else if (f.k === 'ring') {
          const e = 1 - Math.pow(1 - k, 3);
          g.globalAlpha = 1 - k;
          g.strokeStyle = f.color; g.lineWidth = Math.max(0.5, f.width * (1 - k));
          const rr = f.r0 + (f.r1 - f.r0) * e;
          g.beginPath();
          if (f.flat) g.ellipse(f.x, f.y, rr, rr * f.flat, 0, 0, Math.PI * 2);
          else if (f.hex) { for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; g[i ? 'lineTo' : 'moveTo'](f.x + Math.cos(a) * rr, f.y + Math.sin(a) * rr); } g.closePath(); }
          else g.arc(f.x, f.y, rr, 0, Math.PI * 2);
          g.stroke();
        } else if (f.k === 'flare') {
          // visual-1 2.5D: a column of light rising off the ground plane (tall squashed glow + hot spine)
          const e = 1 - Math.pow(1 - Math.min(1, k * 2.4), 2), a = (1 - k) * (FX.reduceFlash ? 0.4 : 0.65), h = f.h * (0.4 + 0.6 * e);
          g.globalAlpha = a; g.drawImage(G.Canvas.glow(f.color), f.x - f.w / 2, f.y - h, f.w, h * 1.15);
          g.globalAlpha = a * 0.8; g.drawImage(G.Canvas.glow('#ffffff'), f.x - f.w * 0.14, f.y - h * 0.85, f.w * 0.28, h * 0.9);
          g.globalAlpha = a * 0.6; g.drawImage(G.Canvas.glow(f.color), f.x - f.w * 0.9, f.y - f.w * 0.2, f.w * 1.8, f.w * 0.4);
        } else if (f.k === 'reticle') {
          // boss attack telegraph: a lock-on reticle closing on the base
          const e = 1 - Math.pow(1 - Math.min(1, k * 2), 3), rr = f.r * (1.6 - 0.6 * e);
          g.globalAlpha = (k < 0.7 ? 1 : (1 - k) / 0.3) * 0.9; g.strokeStyle = f.color; g.lineWidth = 2.5;
          g.save(); g.translate(f.x, f.y); g.rotate((1 - e) * 1.2);
          g.beginPath(); g.arc(0, 0, rr, 0, Math.PI * 2); g.stroke();
          g.beginPath(); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; g.moveTo(Math.cos(a) * rr * 0.7, Math.sin(a) * rr * 0.7); g.lineTo(Math.cos(a) * rr * 1.25, Math.sin(a) * rr * 1.25); } g.stroke();
          g.restore();
        } else if (f.k === 'crack') {
          // frost cracks shooting out from a shatter: jagged spokes that grow fast, then fade
          const e = 1 - Math.pow(1 - Math.min(1, k * 2.2), 2);
          g.globalAlpha = 1 - k;
          g.strokeStyle = '#dff8ff'; g.lineWidth = 1.6; g.lineJoin = 'round';
          g.beginPath();
          for (let i = 0; i < f.n; i++) {
            const a0 = (i / f.n) * Math.PI * 2 + hash01(f.seed + i) * 0.6, len = f.r * (0.55 + 0.45 * hash01(f.seed * 3 + i)) * e;
            let x = f.x, y = f.y;
            g.moveTo(x, y);
            for (let s2 = 1; s2 <= 3; s2++) {
              const a = a0 + (hash01(f.seed + i * 7 + s2) - 0.5) * 0.7, d = len * s2 / 3;
              x = f.x + Math.cos(a) * d; y = f.y + Math.sin(a) * d;
              g.lineTo(x, y);
            }
          }
          g.stroke();
        } else if (f.k === 'lance') {
          // ice lance from a shatter to a neighbour that is about to take the shatter damage
          const e = 1 - Math.pow(1 - Math.min(1, k * 2.6), 2), w = 1 - k;
          const hx = f.x0 + (f.x1 - f.x0) * e, hy = f.y0 + (f.y1 - f.y0) * e;
          const tx = f.x0 + (f.x1 - f.x0) * Math.max(0, e - 0.55), ty = f.y0 + (f.y1 - f.y0) * Math.max(0, e - 0.55);
          g.globalAlpha = w * (f.dim ? 0.45 : 0.85); g.lineCap = 'round';
          g.strokeStyle = '#7fe8ff'; g.lineWidth = (f.dim ? 3 : 5) * w + 1;
          g.beginPath(); g.moveTo(tx, ty); g.lineTo(hx, hy); g.stroke();
          g.strokeStyle = '#ffffff'; g.lineWidth = 1.6 * w + 0.4;
          g.beginPath(); g.moveTo(tx, ty); g.lineTo(hx, hy); g.stroke();
          if (!f.dim) g.drawImage(G.Canvas.glow('#bff4ff'), hx - 9, hy - 9, 18, 18);
        } else if (f.k === 'warp') {
          // spawn warp streak: thin column of light from the queue strip down to the cell, fading from the top
          const a = 1 - k, w = f.w * (1 - k * 0.7);
          const gr = g.createLinearGradient(0, f.y0, 0, f.y1);
          gr.addColorStop(0, Col.rgba(f.color, 0)); gr.addColorStop(0.75, Col.rgba(f.color, 0.22 * a)); gr.addColorStop(1, Col.rgba('#ffffff', 0.45 * a));
          g.globalAlpha = 1; g.fillStyle = gr;
          g.fillRect(f.x - w / 2, f.y0, w, f.y1 - f.y0);
          g.fillRect(f.x - 1, f.y0, 2, f.y1 - f.y0);
        } else if (f.k === 'flame') {
          // flame turret jet: licking blobs + hot core climbing the column, then burning down
          // 3D 阶段 1: on the perspective board the column is slanted (foot f.x, top f.x1): the jet is drawn upright under
          // a shear that carries it onto the column (the flat board's columns are upright: no shear)
          const shx = f.x1 != null && Math.abs(f.x1 - f.x) >= 0.5;
          if (shx) { const kx = (f.x1 - f.x) / (f.y1 - f.y0); g.save(); g.transform(1, 0, kx, 1, -kx * f.y0, 0); }
          const hp = Math.min(1, f.t / f.head);
          const hy = f.y0 + (f.y1 - f.y0) * hp;
          const after = Math.max(0, (f.t - f.head) / (f.life - f.head));
          const fade = hp < 1 ? 1 : 1 - after;
          const jf = Math.floor(time * 30);
          const step = f.w * 0.62, n = Math.max(1, Math.floor((f.y0 - hy) / step));
          g.globalAlpha = 0.7 * fade;
          const cw = f.w * (0.55 + 0.6 * fade);
          const gr = g.createLinearGradient(f.x - cw, 0, f.x + cw, 0);
          gr.addColorStop(0, Col.rgba(f.color, 0)); gr.addColorStop(0.28, Col.rgba(f.color, 0.7)); gr.addColorStop(0.5, '#ffd36a');
          gr.addColorStop(0.72, Col.rgba(f.color, 0.7)); gr.addColorStop(1, Col.rgba(f.color, 0));
          g.fillStyle = gr; g.fillRect(f.x - cw, hy, cw * 2, f.y0 - hy);
          const outer = G.Canvas.glow(f.color), inner = G.Canvas.glow('#ffcf4a'), red = G.Canvas.glow('#ff3b1a');
          for (let i = 0; i <= n; i++) {
            const y = f.y0 - i * step, h1 = hash01(f.seed + i * 3.1 + jf * 0.37), h2 = hash01(f.seed * 1.7 + i + jf * 0.61);
            const s = f.w * (0.95 + 0.85 * h1) * (0.5 + 0.5 * fade) * (i === n && hp < 1 ? 1.5 : 1);
            const xx = f.x + (h2 - 0.5) * f.w * 0.9, yy = y - h1 * step * 0.5 - after * f.w * 1.2;
            g.globalAlpha = 0.55 * fade; g.drawImage(i % 2 ? red : outer, xx - s, yy - s * 1.25, s * 2, s * 2.5);
            g.globalAlpha = 0.6 * fade; g.drawImage(inner, xx - s * 0.45, yy - s * 0.6, s * 0.9, s * 1.2);
            // side tongue licking out of the jet
            if (h2 > 0.55) { const sx = f.x + (h2 > 0.78 ? 1 : -1) * f.w * (0.7 + h1 * 0.4), ss = s * 0.55; g.globalAlpha = 0.45 * fade; g.drawImage(outer, sx - ss, yy - ss * 1.6, ss * 2, ss * 3); }
          }
          if (hp < 1) { const s = f.w * 1.6; g.globalAlpha = 1; g.drawImage(G.Canvas.glow('#ffffff'), f.x - s / 2, hy - s / 2, s, s); g.drawImage(inner, f.x - s, hy - s, s * 2, s * 2); }
          if (shx) g.restore();
        } else if (f.k === 'swirl') {
          // m5a gravity vortex: spiral arms winding in toward the anchor (3D: lying on the floor, f.ga)
          const a = Math.sin(Math.min(1, k * 1.6) * Math.PI) * 0.8, rot = f.seed + k * 5;
          if (f.ga) { g.save(); g.translate(f.x, f.y); g.scale(1, f.ga); g.translate(-f.x, -f.y); }
          g.globalAlpha = a; g.strokeStyle = f.color; g.lineWidth = 2.2; g.lineCap = 'round';
          for (let arm = 0; arm < 4; arm++) {
            g.beginPath();
            for (let s2 = 0; s2 <= 14; s2++) {
              const u = s2 / 14, rr = f.r * (1 - u) * (1 - k * 0.5), an = rot + arm * Math.PI / 2 + u * 2.6;
              const x = f.x + Math.cos(an) * rr, y = f.y + Math.sin(an) * rr;
              if (s2) g.lineTo(x, y); else g.moveTo(x, y);
            }
            g.stroke();
          }
          g.globalAlpha = a * 0.6; g.drawImage(G.Canvas.glow(f.color), f.x - f.r * 0.5, f.y - f.r * 0.5, f.r, f.r);
          if (f.ga) g.restore();
        } else if (f.k === 'trail') {
          // m5a gravity pull trail: a violet streak from the old cell to the new one, the tail shrinking toward the head
          const e = Math.min(1, k * 2.2), w = 1 - k;
          const hx = f.x0 + (f.x1 - f.x0) * e, hy = f.y0 + (f.y1 - f.y0) * e;
          const tx = f.x0 + (f.x1 - f.x0) * Math.max(0, k * 1.6 - 0.3), ty = f.y0 + (f.y1 - f.y0) * Math.max(0, k * 1.6 - 0.3);
          g.globalAlpha = 0.75 * w; g.lineCap = 'round';
          g.strokeStyle = f.color; g.lineWidth = 9 * w + 1;
          g.beginPath(); g.moveTo(tx, ty); g.lineTo(hx, hy); g.stroke();
          g.strokeStyle = '#f2e0ff'; g.lineWidth = 2 * w + 0.5;
          g.beginPath(); g.moveTo(tx, ty); g.lineTo(hx, hy); g.stroke();
        } else if (f.k === 'implode') {
          // m5a well collapse: the ring sucks in to a point (first 40%), then the core pops
          const inK = Math.min(1, k / 0.4), out = Math.max(0, (k - 0.4) / 0.6);
          if (f.ga) { g.save(); g.translate(f.x, f.y); g.scale(1, f.ga); g.translate(-f.x, -f.y); }
          if (out <= 0) {
            const rr = f.r * (1 - inK * inK);
            g.globalAlpha = 0.9; g.strokeStyle = f.color; g.lineWidth = 3 + inK * 4;
            g.beginPath(); g.arc(f.x, f.y, Math.max(1, rr), 0, Math.PI * 2); g.stroke();
            g.globalAlpha = 0.5 + inK * 0.4; const s = f.r * (0.3 + inK * 0.4);
            g.drawImage(G.Canvas.glow(f.color), f.x - s, f.y - s, s * 2, s * 2);
          } else {
            const s = f.r * (0.7 + out * 0.9);
            g.globalAlpha = (1 - out) * (FX.reduceFlash ? 0.5 : 0.8);
            g.drawImage(G.Canvas.glow('#f2e0ff'), f.x - s * 0.5, f.y - s * 0.5, s, s);
            g.drawImage(G.Canvas.glow(f.color), f.x - s, f.y - s, s * 2, s * 2);
          }
          if (f.ga) g.restore();
        } else if (f.k === 'holo') {
          // ns1a mirror plane: a vertical sheet of light on the middle column with scan lines; 减少闪光 halves it
          const a = (k < 0.2 ? k / 0.2 : 1 - (k - 0.2) / 0.8) * (FX.reduceFlash ? 0.45 : 0.9);
          g.globalAlpha = a * 0.35; g.fillStyle = f.color;
          g.fillRect(f.x - f.w / 2, f.y0, f.w, f.y1 - f.y0);
          g.globalAlpha = a; g.strokeStyle = f.color; g.lineWidth = 2;
          g.beginPath(); g.moveTo(f.x, f.y0); g.lineTo(f.x, f.y1); g.stroke();
          if (HI()) {
            g.globalAlpha = a * 0.6; g.strokeStyle = '#e8feff'; g.lineWidth = 1;
            const off = (f.t * 120) % 10;
            g.beginPath();
            for (let y = f.y0 + off; y < f.y1; y += 10) { g.moveTo(f.x - f.w / 2, y); g.lineTo(f.x + f.w / 2, y); }
            g.stroke();
          }
        } else if (f.k === 'bloom') {
          g.globalAlpha = 0.5 * (1 - k);
          g.drawImage(G.Canvas.glow(f.color), f.x - f.r, f.y - f.r, f.r * 2, f.r * 2);
        } else if (f.k === 'muzzle') {
          g.globalAlpha = 1 - k;
          g.strokeStyle = f.color; g.lineWidth = 5 * (1 - k) + 1; g.lineCap = 'round';
          g.beginPath(); g.moveTo(f.x0, f.y0); g.lineTo(f.x1, f.y1); g.stroke();
          g.strokeStyle = '#ffffff'; g.lineWidth = 1.5;
          g.beginPath(); g.moveTo(f.x0, f.y0); g.lineTo(f.x1, f.y1); g.stroke();
          g.drawImage(G.Canvas.glow(f.color), f.x0 - 22, f.y0 - 22, 44, 44);
        } else if (f.k === 'beam') {
          const hp = Math.min(1, f.t / f.head);
          const hx = f.x0 + (f.x1 - f.x0) * hp, hy = f.y0 + (f.y1 - f.y0) * hp;
          const after = Math.max(0, (f.t - f.head) / (f.life - f.head));
          const w = f.width * (hp < 1 ? 0.75 : Math.max(0.12, 1 - after * 1.4));
          let vert = Math.abs(f.x1 - f.x0) < 1;
          // 3D 阶段 1: a lane beam on the perspective board runs along the column's slanted projection - drawn as the
          // vertical beam under a shear that carries x0 onto the slanted line (the flat board never takes this path)
          const slant = !vert && Math.abs(f.y1 - f.y0) > Math.abs(f.x1 - f.x0);
          if (slant) { const kx = (f.x1 - f.x0) / (f.y1 - f.y0); g.save(); g.transform(1, 0, kx, 1, -kx * f.y0, 0); vert = true; }
          g.globalAlpha = hp < 1 ? 1 : Math.max(0.25, 1 - after);
          let gr;
          if (vert) gr = g.createLinearGradient(f.x0 - w, 0, f.x0 + w, 0);
          else gr = g.createLinearGradient(0, f.y0 - w, 0, f.y0 + w);
          gr.addColorStop(0, Col.rgba(f.color, 0)); gr.addColorStop(0.35, Col.rgba(f.color, 0.55));
          gr.addColorStop(0.5, '#ffffff'); gr.addColorStop(0.65, Col.rgba(f.color, 0.55)); gr.addColorStop(1, Col.rgba(f.color, 0));
          g.fillStyle = gr;
          if (vert) g.fillRect(f.x0 - w, Math.min(f.y0, hy), w * 2, Math.abs(hy - f.y0));
          else g.fillRect(Math.min(f.x0, hx), f.y0 - w, Math.abs(hx - f.x0), w * 2);
          if (slant) g.restore();
          if (hp < 1) { const s = f.width * 2.2; g.globalAlpha = 1; g.drawImage(G.Canvas.glow('#ffffff'), hx - s / 2, hy - s / 2, s, s); g.drawImage(G.Canvas.glow(f.color), hx - s, hy - s, s * 2, s * 2); }
          else { const s = f.width * 1.4; g.globalAlpha = 1 - after; g.drawImage(G.Canvas.glow(f.color), f.x1 - s, f.y1 - s, s * 2, s * 2); }
        } else if (f.k === 'laser') {
          // m5b laser: every segment is a rotated strip (haze + hot core) whose head runs out at the light's speed;
          // later generations are thinner; once the last head lands the whole web burns down together
          const after = Math.max(0, (f.t - f.end) / (f.life - f.end)), rf = FX.reduceFlash, dn = (f.dens || 1) * (rf ? 0.6 : 1);
          const gw = G.Canvas.glow('#ffffff'), gc = G.Canvas.glow(f.color);
          for (const s of f.segs) {
            const lt = f.t - s.t0;
            if (lt <= 0) continue;
            const hp = Math.min(1, lt / s.dur), len = s.len * hp;
            const flick = 1 + 0.1 * Math.sin(time * 70 + s.t0 * 90);
            const w = f.w * (s.gen ? Math.max(0.5, 0.8 - 0.1 * s.gen) : 1) * (hp < 1 ? 0.85 : Math.max(0.12, 1 - after * 1.2)) * flick;
            const a = hp < 1 ? 1 : Math.max(0, 1 - after);
            g.save(); g.translate(s.x0, s.y0); g.rotate(s.ang);
            const haze = g.createLinearGradient(0, -w * 2.4, 0, w * 2.4);
            haze.addColorStop(0, Col.rgba(f.color, 0)); haze.addColorStop(0.5, Col.rgba(f.color, 0.32)); haze.addColorStop(1, Col.rgba(f.color, 0));
            g.globalAlpha = a * dn * dn; g.fillStyle = haze; g.fillRect(0, -w * 2.4, len, w * 4.8);
            g.globalAlpha = a * (0.35 + 0.65 * dn);
            const core = g.createLinearGradient(0, -w, 0, w);
            core.addColorStop(0, Col.rgba(f.color, 0)); core.addColorStop(0.3, Col.rgba(f.color, 0.75));
            core.addColorStop(0.5, rf ? '#ffd6ea' : '#ffffff'); core.addColorStop(0.7, Col.rgba(f.color, 0.75)); core.addColorStop(1, Col.rgba(f.color, 0));
            g.fillStyle = core; g.fillRect(0, -w, len, w * 2);
            g.restore();
            const hx = s.x0 + Math.cos(s.ang) * len, hy = s.y0 + Math.sin(s.ang) * len;
            if (hp < 1) {
              // racing head: white-hot point inside a pink bloom
              const z = b.cell * (s.gen ? 0.55 : 0.8);
              g.globalAlpha = rf ? 0.6 : 1; g.drawImage(gw, hx - z / 2, hy - z / 2, z, z);
              g.globalAlpha = 0.8; g.drawImage(gc, hx - z, hy - z, z * 2, z * 2);
            } else if (after < 1) {
              // exit flare where the segment leaves the board / origin flare at the board edge
              const z = b.cell * 0.5 * (1 - after);
              g.globalAlpha = 0.7 * (1 - after); g.drawImage(gc, hx - z, hy - z, z * 2, z * 2);
            }
            if (s.edge && lt < 0.25) { const z = b.cell * 0.9 * (1 - lt / 0.25); g.globalAlpha = rf ? 0.4 : 0.85; g.drawImage(gw, s.x0 - z / 2, s.y0 - z / 2, z, z); g.drawImage(gc, s.x0 - z, s.y0 - z, z * 2, z * 2); }
          }
        } else if (f.k === 'slash') {
          const e = Math.min(1, k * 3), w = 1 - k;
          const cx = Math.cos(f.a) * f.len / 2 * e, cy = Math.sin(f.a) * f.len / 2 * e;
          g.globalAlpha = w; g.lineCap = 'round';
          g.strokeStyle = f.color; g.lineWidth = 7 * w + 1;
          g.beginPath(); g.moveTo(f.x - cx, f.y - cy); g.lineTo(f.x + cx, f.y + cy); g.stroke();
          g.strokeStyle = '#ffffff'; g.lineWidth = 2.5 * w + 0.5;
          g.beginPath(); g.moveTo(f.x - cx, f.y - cy); g.lineTo(f.x + cx, f.y + cy); g.stroke();
        } else if (f.k === 'bolt') {
          const n = f.pts.length;
          const shown = Math.min(n - 1, Math.floor(f.t / f.hop) + 1);
          const jframe = Math.floor(f.t * 30); // re-jitter at 30Hz regardless of display refresh rate
          if (jframe !== f.jt || f.jit.length !== n * 4) { f.jt = jframe; f.jit = []; for (let i = 0; i < n * 4; i++) f.jit.push((Math.random() - 0.5) * 16); }
          const fade = Math.max(0, 1 - Math.max(0, f.t - f.hop * (n - 1)) / 0.3);
          g.beginPath(); g.moveTo(f.pts[0].x, f.pts[0].y);
          for (let i = 1; i <= shown; i++) {
            const a = f.pts[i - 1], c = f.pts[i];
            const dx = c.x - a.x, dy = c.y - a.y, len = Math.hypot(dx, dy) || 1, nx = -dy / len, ny = dx / len;
            for (let s = 1; s <= 3; s++) { const j = f.jit[i * 4 + s] || 0; g.lineTo(a.x + dx * s / 4 + nx * j, a.y + dy * s / 4 + ny * j); }
            g.lineTo(c.x, c.y);
          }
          g.lineJoin = 'round'; g.lineCap = 'round';
          g.globalAlpha = 0.25 * fade; g.strokeStyle = f.color; g.lineWidth = 10; g.stroke();
          g.globalAlpha = 0.8 * fade; g.lineWidth = 3.5; g.stroke();
          g.globalAlpha = fade; g.strokeStyle = f.st === 'freeze' ? '#e6fbff' : f.st === 'burn' ? '#fff0c0' : '#ffffff'; g.lineWidth = f.st ? 1.8 : 1.4; g.stroke();
          const gs = f.st ? 23 : 18;
          for (let i = 1; i <= shown; i++) { const p = f.pts[i]; g.globalAlpha = 0.7 * fade; g.drawImage(G.Canvas.glow(f.color), p.x - gs, p.y - gs, gs * 2, gs * 2); }
        } else if (f.k === 'proj') {
          const e = Math.min(1, k * 1.15);
          const x = f.x0 + (f.x1 - f.x0) * e, y = f.y0 + (f.y1 - f.y0) * e;
          const tx = f.x0 + (f.x1 - f.x0) * Math.max(0, e - 0.25), ty = f.y0 + (f.y1 - f.y0) * Math.max(0, e - 0.25);
          g.globalAlpha = 1; g.strokeStyle = f.color; g.lineWidth = f.heavy ? 7 : 3; g.lineCap = 'round';
          g.beginPath(); g.moveTo(tx, ty); g.lineTo(x, y); g.stroke();
          if (f.heavy) { g.strokeStyle = '#ffffff'; g.lineWidth = 2; g.stroke(); }
          const gs = f.heavy ? 22 : 10; g.drawImage(G.Canvas.glow(f.color), x - gs, y - gs, gs * 2, gs * 2);
        }
      }
      // column warning bars when a wave arrives
      if (FX.model.warnT > 0) {
        const a = FX.model.warnT / 0.7 * (0.5 + 0.5 * Math.sin(time * 30));
        g.globalAlpha = a; g.fillStyle = '#ff3b5c';
        for (let c = 0; c < b.cols; c++) { const p0 = G.Layout.pt(Lr, c, 0, 0), p1 = G.Layout.pt(Lr, c + 1, 0, 0); g.fillRect(p0.x + 6, p0.y - 3, p1.x - p0.x - 12, 3); }
      }
      g.restore();
      P.draw(g);
      if (G.ShipFX) G.ShipFX.draw(g); // grunt-ship: missiles, their smoke, the hit explosion (over the base)
      // damage numbers
      g.save();
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineJoin = 'round';
      for (const t of texts) {
        if (!t.str) continue;
        const k = t.t / t.life;
        // elastic pop: starts small, overshoots, wobbles to rest (time-based, frame-rate independent)
        const pop = t.el ? Math.max(0.2, 1 - t.el * Math.exp(-11 * t.pt) * Math.cos(30 * t.pt)) : (k < 0.12 ? 1.6 - (k / 0.12) * 0.6 : 1);
        const a = (k > 0.65 ? 1 - (k - 0.65) / 0.35 : 1) * t.alpha;
        const size = Math.round(t.size * pop);
        g.globalAlpha = a;
        if (t.glow) {
          g.globalCompositeOperation = 'lighter';
          g.drawImage(G.Canvas.glow(t.glow), t.x - size * 1.4, t.y - size, size * 2.8, size * 2);
          g.globalCompositeOperation = 'source-over';
        }
        g.font = G.font(size, '900');
        g.strokeStyle = t.stroke; g.lineWidth = Math.max(3, size * 0.2);
        g.strokeText(t.str, t.x, t.y);
        g.fillStyle = t.color; g.fillText(t.str, t.x, t.y);
      }
      // tier words ("割草！" ...)
      for (const w of words) {
        const k = w.t / w.life;
        const s = k < 0.15 ? 0.6 + k / 0.15 * 0.7 : 1.3 - Math.min(0.3, (k - 0.15) * 0.6);
        g.globalAlpha = k > 0.7 ? 1 - (k - 0.7) / 0.3 : 1;
        g.save(); g.translate(w.x, w.y - k * 18); g.transform(1, 0, -0.22, 1, 0, 0); g.scale(s, s);
        g.globalCompositeOperation = 'lighter';
        g.drawImage(G.Canvas.glow(w.color), -70, -26, 140, 52);
        g.globalCompositeOperation = 'source-over';
        g.font = G.font(30, '900');
        g.lineWidth = 7; g.strokeStyle = '#ffffff'; g.strokeText(w.text, 0, 0);
        g.lineWidth = 3; g.strokeStyle = '#14001e'; g.strokeText(w.text, 0, 0);
        g.fillStyle = w.color; g.fillText(w.text, 0, 0);
        g.restore();
      }
      g.restore();
    },
    // Screen-space overlays: flash, vignette, combo counter, banners (not shaken)
    drawOverlay(g) {
      const Lr = L(), m = FX.model, b = Lr.board;
      if (flashA > 0.01) {
        g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = flashA * 0.35;
        g.fillStyle = flashColor; g.beginPath(); G.Layout.quadPath(g, G.Layout.rectQuad(Lr, 0, 0, b.cols, b.rows, 0)); g.fill(); g.restore();
      }
      if (tintA > 0.01) {
        const vg = g.createRadialGradient(Lr.W / 2, Lr.H / 2, Lr.H * 0.3, Lr.W / 2, Lr.H / 2, Lr.H * 0.75);
        vg.addColorStop(0, Col.rgba(tintColor, 0)); vg.addColorStop(1, Col.rgba(tintColor, 0.35 * tintA));
        g.save(); g.globalCompositeOperation = 'lighter'; g.fillStyle = vg; g.fillRect(0, 0, Lr.W, Lr.H); g.restore();
      }
      if (vignette > 0.01) {
        const vg = g.createRadialGradient(Lr.W / 2, Lr.H / 2, Lr.H * 0.25, Lr.W / 2, Lr.H / 2, Lr.H * 0.7);
        vg.addColorStop(0, 'rgba(255,0,40,0)'); vg.addColorStop(1, 'rgba(255,0,40,' + 0.45 * vignette + ')');
        g.fillStyle = vg; g.fillRect(0, 0, Lr.W, Lr.H);
      }
      if (borderA > 0.01) {
        g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = borderA;
        g.strokeStyle = '#ffd84a'; g.lineWidth = 4; g.beginPath(); G.Layout.quadPath(g, G.Layout.rectQuad(Lr, 0, 0, b.cols, b.rows, -2)); g.stroke();
        g.globalAlpha = borderA * 0.4; g.lineWidth = 12; g.beginPath(); G.Layout.quadPath(g, G.Layout.rectQuad(Lr, 0, 0, b.cols, b.rows, -4)); g.stroke();
        g.restore();
      }
      // combo: orbs flying into the resident counter
      const an = FX.comboAnchor();
      if (orbs.length) {
        g.save(); g.globalCompositeOperation = 'lighter';
        for (const o of orbs) {
          const k = o.t / o.dur, e = k * k;
          const x = o.x + (an.x - 20 - o.x) * e, y = o.y + (an.y - o.y) * e;
          g.globalAlpha = 0.9;
          g.drawImage(G.Canvas.glow(o.color), x - 7, y - 7, 14, 14);
        }
        g.restore();
      }
      // resident counter (right side of the queue strip) + short center pop on milestones
      if (m.combo >= 5 && m.comboT < 2.5) {
        const st = comboStyle(m.combo);
        const a = m.comboT > 1.8 ? 1 - (m.comboT - 1.8) / 0.7 : 1;
        g.save();
        g.globalAlpha = a;
        g.textAlign = 'right'; g.textBaseline = 'middle'; g.lineJoin = 'round';
        const size = 17 * (1 + m.comboPulse * 0.3);
        g.font = G.font(Math.round(size), '900');
        const label = m.combo + ' 连杀' + (st[1] ? ' · ' + st[1] : '');
        g.globalCompositeOperation = 'lighter'; g.globalAlpha = a * 0.5;
        g.drawImage(G.Canvas.glow(st[2]), an.x - 120, an.y - 18, 130, 36);
        g.globalCompositeOperation = 'source-over'; g.globalAlpha = a;
        g.lineWidth = 4; g.strokeStyle = 'rgba(20,0,20,0.9)'; g.strokeText(label, an.x, an.y);
        g.fillStyle = st[2]; g.fillText(label, an.x, an.y);
        g.restore();
      }
      if (m.combo >= 5 && !HI() && m.comboPopT < 0.4) {
        // 画质 低: the m5c milestone pop
        const k = m.comboPopT / 0.4, st = comboStyle(m.combo);
        const cx = Lr.W / 2 + (an.x - 40 - Lr.W / 2) * k * k, cy = b.y + b.h * 0.45 + (an.y - b.y - b.h * 0.45) * k * k;
        const size = 64 * (1 - k * 0.7);
        g.save(); g.globalAlpha = 0.85 * (1 - k * 0.6);
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
        g.font = G.font(Math.round(size), '900');
        g.lineWidth = 6; g.strokeStyle = 'rgba(30,0,20,0.85)'; g.strokeText(m.combo, cx, cy);
        g.fillStyle = '#ffffff'; g.fillText(m.combo, cx, cy);
        g.font = G.font(Math.round(size * 0.3), '900'); g.fillStyle = st[2];
        g.fillText(st[1] || '连杀', cx, cy + size * 0.62);
        g.restore();
      } else if (m.combo >= 5 && HI() && m.comboPopT < 0.55) {
        // visual-1: the milestone pop slams in big with an RGB split (none with 减少闪光), a neon slash behind it,
        // holds a beat, then flies into the resident counter
        const T = 0.55, k = m.comboPopT / T, st = comboStyle(m.combo);
        const tierN = m.combo >= 35 ? 3 : m.combo >= 20 ? 2 : m.combo >= 10 ? 1 : 0;
        const fly = k < 0.45 ? 0 : (k - 0.45) / 0.55, f2 = fly * fly;
        const slam = k < 0.12 ? 1.6 - (k / 0.12) * 0.6 : 1;
        const cx = Lr.W / 2 + (an.x - 40 - Lr.W / 2) * f2, cy = b.y + b.h * 0.45 + (an.y - b.y - b.h * 0.45) * f2;
        const size = (62 + tierN * 12) * slam * (1 - fly * 0.7);
        const a0 = 0.95 * (1 - fly * 0.6);
        g.save();
        g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
        // slash bar
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = a0 * 0.55 * (1 - fly);
        g.translate(cx, cy); g.rotate(-0.12);
        const bw = Lr.W * 0.9 * Math.min(1, k * 6);
        const bar = g.createLinearGradient(-bw / 2, 0, bw / 2, 0);
        bar.addColorStop(0, Col.rgba(st[2], 0)); bar.addColorStop(0.5, Col.rgba(st[2], 0.8)); bar.addColorStop(1, Col.rgba(st[2], 0));
        g.fillStyle = bar; g.fillRect(-bw / 2, -size * 0.36, bw, size * 0.72);
        g.globalAlpha = a0 * 0.7;
        g.drawImage(G.Canvas.glow(st[2]), -size * 1.3, -size * 0.8, size * 2.6, size * 1.6);
        g.rotate(0.12);
        g.font = G.font(Math.round(size), '900');
        const txt = '×' + m.combo;
        if (!FX.reduceFlash && fly < 1) {
          const d = 3 + 5 * (1 - Math.min(1, k * 3));
          g.globalAlpha = a0 * 0.8;
          g.fillStyle = '#00e5ff'; g.fillText(txt, -d, 0);
          g.fillStyle = '#ff2d95'; g.fillText(txt, d, 0);
        }
        g.globalCompositeOperation = 'source-over'; g.globalAlpha = a0;
        g.lineWidth = Math.max(4, size * 0.1); g.strokeStyle = 'rgba(30,0,20,0.9)'; g.strokeText(txt, 0, 0);
        g.fillStyle = '#ffffff'; g.fillText(txt, 0, 0);
        g.font = G.font(Math.round(size * 0.3), '900');
        g.lineWidth = 4; g.strokeText(st[1] || '连杀', 0, size * 0.62);
        g.fillStyle = st[2]; g.fillText(st[1] || '连杀', 0, size * 0.62);
        g.restore();
      }
      // banners: big ones in the upper board, small ones at the board top edge
      for (const bn of banners) {
        if (bn.t < 0) continue;
        const k = bn.t / bn.life;
        const inK = Math.min(1, bn.t / 0.18), outK = k > 0.75 ? (k - 0.75) / 0.25 : 0;
        const a = inK * (1 - outK);
        // big: upper board; small (turn banners): the queue strip above the board, so the top row stays readable
        const cy = bn.big ? b.y + b.h * (bn.yk || 0.24) : Lr.queue.y + Lr.queue.h / 2;
        const h = bn.big ? 64 : Lr.queue.h; // small: exactly the queue strip, never over the top bar (能量 label)
        g.save();
        g.globalAlpha = a * 0.85;
        const bg = g.createLinearGradient(0, 0, Lr.W, 0);
        bg.addColorStop(0, 'rgba(5,5,15,0)'); bg.addColorStop(0.5, 'rgba(5,5,15,0.85)'); bg.addColorStop(1, 'rgba(5,5,15,0)');
        g.fillStyle = bg; g.fillRect(0, cy - h / 2, Lr.W, h);
        g.fillStyle = bn.color;
        const lw = Lr.W * inK;
        g.fillRect(Lr.W / 2 - lw / 2, cy - h / 2, lw, 1.5); g.fillRect(Lr.W / 2 - lw / 2, cy + h / 2 - 1.5, lw, 1.5);
        g.textAlign = 'center'; g.textBaseline = 'middle';
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = a * 0.5;
        g.drawImage(G.Canvas.glow(bn.color), Lr.W / 2 - 120, cy - h * 0.6, 240, h * 1.2);
        g.globalCompositeOperation = 'source-over';
        g.globalAlpha = a;
        g.fillStyle = '#ffffff';
        const dx = (1 - inK) * 40;
        g.font = G.font(bn.big ? 34 : 15, '900');
        g.fillText(bn.text, Lr.W / 2 - dx, bn.sub && bn.big ? cy - 7 : cy);
        if (bn.sub && bn.big) { g.font = G.font(12, '700'); g.fillStyle = bn.color; g.fillText(bn.sub, Lr.W / 2 + dx, cy + 19); }
        g.restore();
      }
    },
  };
  G.FX = FX;
})();
