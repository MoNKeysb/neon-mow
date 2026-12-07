// visual-2 B 每一幕的主题色 (docs/design/visual-2.md §B). Render only: nothing in src/core, src/engine or src/data reads
// it. The theme is a pure function of the run state (act, endless fight), G.Theme.pick(act, endlessFight); the render
// code asks G.Theme.active() once per frame (menu / codex / end / demo battle: act 1, so the main menu never changes).
// No DOM, no Math.random, no timers: tests/ui/theme.test.js loads this file in Node.
//   ACT_THEME[n]   the player's three colours (frame = 边框 / 格线, base = 背景底, glow = 光晕) plus what is derived from
//                  them for the cached layers. Act 1 keeps HEAD 93e058f's derived values (acceptance B-2: act 1 looks the
//                  same as before), so its frame is #3df0ff where HEAD drew #44eeff (a 7 / 2 / 0 channel difference).
//     accent       the second neon of the act (side grid, horizon sun, board data pulses): act 1 HEAD's magenta
//     lane         the alternate board lane tint (act 1 HEAD's violet)
//     danger       the contact-row (贴脸行) tint under the board's last row
//     bg           frame-interior radial gradient [centre, 55 %, edge] (act 1 = HEAD's stops; acts 2 / 3 around base)
//     sun          side-panel horizon glow [inner, middle] (only seen on wide screens, act 1 = HEAD)
//     enemyMix     share of the theme glow in an enemy's glow (0.3 = 70 % own colour + 30 % theme, B.5)
//   ENDLESS_EVERY  endless: the theme rotates 1 -> 2 -> 3 -> 1 ... every this many endless fights (B.2)
//   TEXT           every HUD / board / map text colour drawn over the theme background (acceptance B-1: WCAG >= 4.5
//                  against every theme surface - base and each bg stop); `on` = the colour's own opaque plate, if any
(function () {
  const ACT_THEME = {
    1: { id: 1, name: '霓虹街区', frame: '#3df0ff', base: '#0a1430', glow: '#9fb4ff',
      accent: '#ff33aa', lane: '#b45aff', danger: '#ff285a', bg: ['#170d3a', '#0a0820', '#05050f'], sun: ['#ff33aa', '#6e28c8'], enemyMix: 0.3 },
    2: { id: 2, name: '洋红工厂', frame: '#ff2bd6', base: '#1c0a2a', glow: '#ff8ad8',
      accent: '#ffa040', lane: '#ff7a3a', danger: '#ff7a2a', bg: ['#2e0f3e', '#1c0a2a', '#08040e'], sun: ['#ffa040', '#b01c7c'], enemyMix: 0.3 },
    3: { id: 3, name: '虚空深处', frame: '#9d7bff', base: '#0c0820', glow: '#d0c2ff',
      accent: '#4a6bff', lane: '#4a6bff', danger: '#ff3b7a', bg: ['#22125a', '#0c0820', '#030208'], sun: ['#4a6bff', '#3a1a90'], enemyMix: 0.3 },
  };
  const ENDLESS_EVERY = 3;
  // screens that are not part of a run's act (the main menu stays as it is: out of scope)
  const NEUTRAL = { menu: 1, codex: 1, end: 1 };
  const TEXT = [
    // battle top bar (src/render/battle.js drawTopBar)
    ['#ffffff', 'hp number / outlined labels'], ['#9fd4ff', 'block'], ['rgba(200,210,255,0.65)', 'turn'], ['#ffe0f8', 'power stacks'],
    ['#ff8af0', 'power +n'], ['#fff7c8', 'energy', '#1a1405'], ['#8a7f50', 'energy 0', '#1a1405'], ['rgba(255,230,120,0.8)', '能量'],
    ['#ff7ad0', 'wave / endless'], ['#ffe14a', 'gold / relic +n'],
    // queue strip (drawQueue)
    ['rgba(150,160,200,0.85)', '队列已空'], ['#ffd0ee', '排队 n'],
    // board labels (outlined(): hp, intents, statuses, traits, wells, units)
    ['#b6ff6a', 'board'], ['#d8ffe0', 'board'], ['#d8ffe4', 'board'], ['#e6eaff', 'board'], ['#e7c2ff', 'well turns'], ['#ff5a78', 'board'],
    ['#ff6a80', 'board'], ['#ffc2e0', 'board'], ['#ffd0d8', 'board'], ['#ffd23f', 'board'], ['#ffe0b0', 'board'], ['#ffe0f0', 'board'],
    ['#e6f4ff', 'shield chip'], ['#6dff9a', 'heal'], ['rgba(160,200,255,0.8)', 'trait hint'],
    // pile labels under the draw / discard piles (src/ui/battle-ui.js drawPiles; visual-2 §B.10-1)
    ['rgba(68,238,255,0.85)', '抽牌 label'], ['#ff33aa', '弃牌 label'],
    // map (src/ui/map-ui.js) + run header (src/ui/screens.js header)
    ['#44eeff', 'map: 战斗'], ['#ff8a2a', 'map: 精英'], ['#b37bff', 'map: 事件 / 牌组'], ['#ff5ad8', 'map: 商店 / act mark'], ['#ffcc33', 'map: 宝箱'],
    ['#ffd0dc', 'map: 首领'], ['rgba(200,210,255,0.7)', 'map hint'], ['rgba(220,228,255,0.85)', 'map act name'], ['rgba(200,210,255,0.75)', 'header act / floor'],
  ];

  // ---------- pure helpers ----------
  function parse(c) {
    if (c[0] === '#' && c.length === 4) c = '#' + c[1] + c[1] + c[2] + c[2] + c[3] + c[3];
    if (c[0] === '#') { const n = parseInt(c.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1]; }
    const m = /rgba?\(([^)]*)\)/.exec(c)[1].split(',').map(Number);
    return [m[0], m[1], m[2], m[3] == null ? 1 : m[3]];
  }
  function hex(r, g, b) { return '#' + ((1 << 24) + (Math.round(r) << 16) + (Math.round(g) << 8) + Math.round(b)).toString(16).slice(1); }
  // a + (b - a) * k, hex in / hex out
  function mix(a, b, k) { const p = parse(a), q = parse(b); return hex(p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k); }
  // WCAG 2 relative luminance / contrast ratio; a translucent foreground is composited over the background first
  function lum(c) {
    const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); };
    const p = parse(c); return 0.2126 * f(p[0]) + 0.7152 * f(p[1]) + 0.0722 * f(p[2]);
  }
  function contrast(fg, bg) {
    const f = parse(fg), b = parse(bg), a = f[3];
    const top = hex(f[0] * a + b[0] * (1 - a), f[1] * a + b[1] * (1 - a), f[2] * a + b[2] * (1 - a));
    const x = lum(top), y = lum(bg);
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
  }
  // theme id = f(act, endless fight): endless fight n >= 1 -> 1, 1, 1, 2, 2, 2, 3, 3, 3, 1 ...; else the act (1..3)
  function pick(act, endlessFight) {
    const n = endlessFight | 0;
    if (n > 0) return Math.floor((n - 1) / ENDLESS_EVERY) % 3 + 1;
    const a = act | 0;
    return a < 1 ? 1 : a > 3 ? 3 : a;
  }
  // the same from a run object (G.Run.endlessFight's rule, inlined so this file needs no engine)
  function idFor(run) {
    if (!run) return 1;
    const n = run.endless ? Math.max(run.endlessFight || 0, run.endlessDepth || 0) : 0;
    return pick(run.act, n);
  }

  // ---------- the active theme (render side) ----------
  const glowCache = { 1: {}, 2: {}, 3: {} }; // per theme id: enemy colour -> mixed glow
  const Theme = G.Theme = {
    ACT_THEME, ENDLESS_EVERY, TEXT, NEUTRAL,
    force: 0, // debug / e2e: 1..3 overrides the run's theme (0 = follow the run)
    pick, idFor, mix, parse, lum, contrast,
    get(id) { return ACT_THEME[id] || ACT_THEME[1]; },
    // which theme the current frame draws with
    activeId() {
      if (Theme.force) return Theme.get(Theme.force).id;
      const S = G.Screens, name = S && S.currentName;
      if (!name || NEUTRAL[name]) return 1;
      if (name === 'battle') {
        const B = G.BattleUI && G.BattleUI.state, src = B && B.src;
        if (!src || src.mode !== 'real') return 1; // the menu's demo battle
        return idFor((B.cs && B.cs.run) || (G.Flow && G.Flow.run));
      }
      return idFor(G.Flow && G.Flow.run);
    },
    active() { return ACT_THEME[Theme.activeId()]; },
    // an enemy's glow in the active theme: (1 - enemyMix) own colour + enemyMix theme glow (cached per theme + colour)
    enemyGlow(color, th) {
      th = th || Theme.active();
      const m = glowCache[th.id];
      return m[color] || (m[color] = th.enemyMix > 0 ? mix(color, th.glow, th.enemyMix) : color);
    },
  };
})();
