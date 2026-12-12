// Screen registry. A screen: { enter(ctx), exit(), update(dt), draw(g), onTap(x,y), onLongPress(x,y), onSwipe(dx,dy,x0,y0,x1,y1),
//   onDown(x,y), onMove(x,y), onUp(x,y) }  — all coordinates are logical frame units (see G.Layout).
// draw(g) is called with the context already transformed to logical coordinates.
// Transitions (polish-1): go() switches the screen immediately (logic / tests see the new screen at once) and keeps a
// one-off snapshot of the last frame; for ~0.3s the snapshot is drawn on top of the new screen and animated away
// (slide-fade, warp-zoom into battle, white flash out of a victory). Time comes from update(dt) -> frame-rate independent.
// Taps in the first 0.16s of a transition are swallowed (a double tap can't fall through into the new screen).
// A pause / settings panel (G.Pause) sits above every screen; while it is open the screen gets no update or input.
(function () {
  const screens = {};
  let current = null, currentName = null;
  const T = { t: 9, dur: 0.3, kind: 'slide', snap: null, has: false, color: '#44eeff' };
  const INPUT = { onTap: 1, onDown: 1, onLongPress: 1, onSwipe: 1, onHover: 1, onWheel: 1 };
  function snapshot() {
    const el = G.Canvas && G.Canvas.el;
    if (!el || !el.width || typeof document === 'undefined') return false;
    try {
      let c = T.snap;
      if (!c || c.width !== el.width || c.height !== el.height) { c = T.snap = document.createElement('canvas'); c.width = el.width; c.height = el.height; }
      const x = c.getContext('2d');
      x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1;
      x.globalCompositeOperation = 'copy'; x.drawImage(el, 0, 0); x.globalCompositeOperation = 'source-over';
      return true;
    } catch (e) { return false; }
  }
  function drawTransition(g) {
    if (T.t >= T.dur) return;
    const k = Math.max(0, T.t / T.dur), e = 1 - Math.pow(1 - k, 3);
    const cv = g.canvas, W = cv.width, H = cv.height;
    g.save();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.globalCompositeOperation = 'source-over';
    if (T.has && T.snap) {
      if (T.kind === 'warp') {
        const s = 1 + 0.16 * e;
        g.globalAlpha = Math.max(0, 1 - e * 1.1);
        g.drawImage(T.snap, W / 2 - W * s / 2, H / 2 - H * s / 2, W * s, H * s);
      } else {
        g.globalAlpha = Math.max(0, 1 - e);
        g.drawImage(T.snap, 0, -H * 0.035 * e);
      }
    } else {
      g.globalAlpha = 1 - e; g.fillStyle = '#05050f'; g.fillRect(0, 0, W, H);
    }
    // neon sweep: a bright scan line running down the screen + a tinted flash for warp / victory
    g.globalCompositeOperation = 'lighter';
    if (T.kind === 'warp' || T.kind === 'flash') {
      g.globalAlpha = (1 - k) * (T.kind === 'flash' ? 0.55 : 0.3);
      g.fillStyle = T.kind === 'flash' ? '#fff6c8' : T.color; g.fillRect(0, 0, W, H);
    }
    if (G.Canvas && G.Canvas.glow) {
      const y = H * e, bh = Math.max(6, H * 0.012);
      g.globalAlpha = 0.85 * (1 - k);
      g.drawImage(G.Canvas.glow(T.color || (G.Theme ? G.Theme.active().frame : '#44eeff')), -W * 0.2, y - bh * 6, W * 1.4, bh * 12);
      g.fillStyle = '#ffffff'; g.globalAlpha = 0.6 * (1 - k); g.fillRect(0, y - bh * 0.25, W, bh * 0.5);
    }
    g.restore();
  }
  G.Screens = {
    register(name, s) { screens[name] = s; },
    has(name) { return !!screens[name]; },
    get(name) { return screens[name]; },
    get current() { return current; },
    get currentName() { return currentName; },
    get transition() { return T.t < T.dur ? T.t / T.dur : 1; },
    go(name, ctx) {
      const s = screens[name];
      if (!s) { console.warn('Screen not registered:', name); return false; }
      ctx = ctx || {};
      const had = !!current;
      if (current && current.exit) current.exit();
      current = s; currentName = name;
      if (!ctx.noTransition) {
        T.kind = ctx.transition || (name === 'battle' ? 'warp' : ctx.fresh ? 'flash' : 'slide');
        T.dur = T.kind === 'warp' ? 0.42 : 0.3;
        // visual-2 §B.10-2: a plain slide takes the act theme's frame colour at draw time (null = the theme)
        T.color = ctx.transitionColor || (T.kind === 'warp' ? '#ff33aa' : T.kind === 'flash' ? '#ffe14a' : null);
        T.has = had && snapshot();
        T.t = 0;
        if (had && G.Audio && G.Audio.play) G.Audio.play(T.kind === 'warp' ? 'swoosh' : 'whoosh');
      }
      if (G.Pause) G.Pause.close();
      if (s.enter) s.enter(ctx);
      return true;
    },
    // forward an input/update call to the current screen if it implements it
    call(method, a, b, c, d, e, f) {
      const P = G.Pause;
      if (method === 'update') { T.t += a || 0; if (P && P.open) { P.update(a); return; } }
      if (P && P.open && method !== 'draw' && method !== 'onUp') return P.input(method, a, b);
      if (INPUT[method] && T.t < 0.16 && T.t < T.dur) return method === 'onWheel' ? true : undefined;
      let r;
      if (current && typeof current[method] === 'function') r = current[method](a, b, c, d, e, f);
      if (method === 'draw') { drawTransition(a); if (P && P.open) P.draw(a); }
      return r;
    },
  };
})();

// ---------------------------------------------------------------------------------------------------------------
// G.UI: shared neon UI kit for the run screens (menu, map, reward, shop, rest, event, chest, end).
//  - immediate-mode buttons: drawn every frame, registered for hit-testing (and exposed to e2e via __debug.buttons)
//  - header (hp / gold / act / deck / relic row), panels, text wrapping
//  - code-generated relic / power icons (school colour + rarity frame + glyph picked by id hash)
//  - overlays: deck viewer (scrollable, optional pick), relic list, card detail, confirm (optional before/after cards)
//  - light juice: floating texts, particle bursts (G.Particles), button press pop, sounds
// Screens built with G.UI.screen(name, def) get the plumbing (overlay input, button dispatch, fx) for free.
(function () {
  const Col = G.Colors;
  const P = () => G.Particles;
  const iconCache = {};
  G.Canvas.onResize(() => { for (const k in iconCache) delete iconCache[k]; });

  const RARITY_NAME = { starter: '初始', common: '普通', uncommon: '稀有', rare: '史诗', boss: '首领', special: '特殊' };
  // power list (openPowers): what a power does at its current stack count, mirroring the hooks in src/data/relics.js.
  // Powers missing here just show their text.
  const POWER_NOW = {
    killing_rhythm: (s) => '每 4 杀得 ' + s + ' 能量（每回合最多 3）',
    chain_explosion: (s) => '爆炸 ' + 4 * s + ' 伤害',
    overload_core: (s) => '每回合 +' + s + ' 能量',
    echo: (s) => '还剩 ' + s + ' 次',
    cold_fracture: (s) => '伤害 ×' + (1 + s),
    ember_recycle: (s) => '每回合最多 ' + s + ' 次',
    catalyst: (s) => '受伤 +' + 50 * s + '%',
    high_voltage: (s) => '全场各 +' + s + ' 感电',
    storm_cloud: (s) => '每回合 ' + s + ' 道雷',
    storm_core: (s) => '闪电命中 ' + (s + 1) + ' 个',
    accelerant: (s) => '燃烧额外 +' + s + ' 层',
    brittle: (s) => '伤害 +' + 50 * s + '%',
    eternal_winter: (s) => '每回合冻结 ' + s + ' 个敌人',
    shatter: (s) => '碎裂伤害 +' + s,
    assembly_line: (s) => '每回合 ' + s + ' 架无人机',
    incendiary_rounds: (s) => '命中 +' + s + ' 层燃烧',
    overclock: (s) => '多开火 ' + s + ' 轮',
    high_gravity: (s) => '互撞伤害 +' + s,
    rime_armor: (s) => '冻结攻击者 ' + s + ' 层；冻住的敌人各 +' + s + ' 格挡（至多 ' + 4 * s + '）',  // m5b rework
    // integrate-m5b (acceptance-m5b suggestion 1): the numbers of the hooks in relics.js, per stack
    event_horizon: (s) => '奇点塌缩 ' + 5 * s + ' 起（至多 ' + 20 * s + '）',
    photon_reactor: (s) => '每回合开始 +' + 5 * s + ' 充能',
    laser_matrix: (s) => '每回合结束 ' + 12 * s + ' 伤害光束',
    charge: (s) => '下一张光束牌每个命中 +' + s + ' 伤害',
    // ns1a
    holo_mirror: (s) => '还剩 ' + s + ' 张',
    plasma_ignition: (s) => '闪电命中 ' + (s + 2) + ' 个，每击至多 ' + ((G.Balance && G.Balance.plasmaCap) || 20),
    // ovf1: 2+ stacks multiply every carry (G.Effects.overflowMul)
    overflow: (s) => {
      const mc = G.Balance && G.Balance.overflow && G.Balance.overflow.maxCarries;
      const m = s >= 2 && G.Effects && G.Effects.overflowMul ? Math.round(G.Effects.overflowMul(s) * 100) / 100 : 1;
      return (m > 1 ? '传递伤害 ×' + m + '，' : '') + '同列往后传，至多 ' + (typeof mc === 'number' ? mc : 6) + ' 次';
    },
    harvest: (s) => '每 3 杀抽 ' + s + ' 张（每回合最多 ' + (4 + 2 * (s - 1)) + '）',  // m5c: copies stack
  };
  // visual-2 C: kill-count powers - progress = this turn's kill combo mod n (relics.js: harvest combo % 3, killing_rhythm % 4)
  const POWER_PROGRESS = { harvest: 3, killing_rhythm: 4 };
  const RARITY_COLOR = { starter: '#8890b0', common: '#c8d0f0', uncommon: '#44eeff', rare: '#ffcc33', boss: '#ff3b8a', special: '#b37bff' };
  const SCHOOL_NAME = { lightning: '雷电', fire: '火焰', frost: '冰霜', mech: '机械', gravity: '引力', laser: '雷射', time: '时间', neutral: '通用' };

  function hashStr(s) { let h = 2166136261; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function rr(g, x, y, w, h, r) { g.beginPath(); if (g.roundRect) g.roundRect(x, y, w, h, r); else g.rect(x, y, w, h); }
  // hotfix-bosses1: a number token never breaks across lines: an optional sign or multiplier (+ - − × x ±) right before
  // the digits, the digits, an optional decimal part, an optional % (「+50%」, 「×1.5」, 「12%」, 「-3」). Returns, per
  // character of `chars`, true where a line must not break before it (inside a token, not at its start).
  const DIGIT = /[0-9]/;
  function numberGlue(chars) {
    const nb = new Array(chars.length).fill(false);
    for (let i = 0; i < chars.length;) {
      let j = i;
      if ('+-−×x±'.indexOf(chars[j]) >= 0 && DIGIT.test(chars[j + 1] || '')) j++;
      if (!DIGIT.test(chars[j] || '')) { i++; continue; }
      while (DIGIT.test(chars[j] || '')) j++;
      if (chars[j] === '.' && DIGIT.test(chars[j + 1] || '')) { j++; while (DIGIT.test(chars[j] || '')) j++; }
      if (chars[j] === '%') j++;
      for (let k = i + 1; k < j; k++) nb[k] = true;
      i = j;
    }
    return nb;
  }
  // planned break k inside `line` (its first character is chars[start]): moved back to the start of a number token it
  // would cut; a token that starts the line (wider than the line) still breaks where it overflows, never overflows
  function glueBreak(nb, start, k) {
    let j = k;
    while (j > 0 && nb[start + j]) j--;
    return j > 0 ? j : k;
  }
  // hotfix-bosses1: march placeholders in enemy texts (def.text, the trait label) filled in from a march tuning
  // {every, stagger} (in a fight: G.Traits.P(boss, 'march'), the act's live tuning): {stagger}% -> 「10%」,
  // {every} -> 「每回合」 / 「每 2 回合」. Without a march (no fight / act context) no number is stated.
  function marchText(s, m) {
    s = String(s || '');
    if (s.indexOf('{') < 0) return s;
    const ok = !!(m && m.stagger > 0 && m.every >= 1);
    if (!ok) s = s.replace(/ ?\{stagger\}% ?最大生命的伤害/g, '一定量的伤害');  // no context: 「受到一定量的伤害会被击退」
    return s.replace(/ ?\{stagger\}% ?/g, (x) => ok ? x.replace('{stagger}', Math.round(m.stagger * 100)) : '一定比例')
      .replace(/\{every\}/g, !ok ? '定期' : m.every === 1 ? '每回合' : '每 ' + m.every + ' 回合');
  }
  // ---------- line breaking (shared by G.UI.wrap and G.BattleUI.wrapText) ----------
  // lineBreaks(g, text, maxW) -> every line of `text` (already 简 / 繁 converted), each at most maxW wide (only a single
  // character wider than the box can overflow). '\n' starts a new line. Where a line breaks, in this order:
  //   1. number token (numberGlue): 「+50%」 / 「×1.5」 move down whole;
  //   2. bracket word (keepWord, bugsweep-2): a short bracketed word open at the end of the line, its open bracket at most
  //      6 characters back, moves down whole with its closing punctuation when that fits on one line;
  //   3. closing punctuation never starts a line and never hangs past the box: the character before it moves down with
  //      it - hotfix-bosses1 S3-7 (docs/advisor/2026-12-07-march-preview.md §2, option b): instead of splitting a word
  //      that way, the line breaks after the nearest 。，；、：！？ or closing bracket at most 4 characters before the
  //      original break (spaces do not count), if the shortened line keeps >= 75% of the box and the rest of the text
  //      then needs no more lines than with the carried character.
  // The layout of the text from a given character on is unique (a line always starts fresh there), so it is computed
  // once per start (memo) and the "no more lines" guard compares the two continuations directly.
  const NO_START = '，。、；：！？）》」』】,.;:!?)%';
  const OPEN = '「『（《【(';
  const CLOSE = '」』）》】)';
  const BREAK_AFTER = '。，；、：！？」』）》】)';
  function paraBreaks(g, chars, maxW) {
    const n = chars.length, nb = numberGlue(chars), memo = new Map();
    const W = (a, b) => g.measureText(chars.slice(a, b).join('')).width;
    // cs = the line's characters, k = planned break (cs[k..] moves down), i = index of the character that overflowed
    function keepWord(cs, i, k) {
      let j = k - 1;
      for (; j > 0 && j >= k - 6; j--) { if (OPEN.indexOf(cs[j]) >= 0) break; if (CLOSE.indexOf(cs[j]) >= 0) return k; }
      if (j <= 0 || OPEN.indexOf(cs[j]) < 0) return k;
      const rest = cs.slice(k).concat(chars.slice(i));
      let e = 0;
      while (e < rest.length && e < 8 && CLOSE.indexOf(rest[e]) < 0) e++;
      if (e >= rest.length || CLOSE.indexOf(rest[e]) < 0) return k;
      while (e + 1 < rest.length && NO_START.indexOf(rest[e + 1]) >= 0) e++;
      const word = cs.slice(j, k).join('') + rest.slice(0, e + 1).join('');
      return g.measureText(word).width <= maxW ? j : k;
    }
    // the lines of chars[s..]
    function from(s) {
      if (s >= n) return [];
      if (memo.has(s)) return memo.get(s);
      let i = s + 1;
      while (i < n && W(s, i + 1) <= maxW) i++;
      let res;
      if (i >= n) res = [chars.slice(s).join('')];
      else {
        const cs = chars.slice(s, i), ch = chars[i];
        let k = cs.length, carried = false;
        if (NO_START.indexOf(ch) >= 0) {
          k = cs.length - 1;
          while (k > 0 && NO_START.indexOf(cs[k]) >= 0) k--;
          if (k <= 0) k = cs.length; else carried = true;
        }
        const k0 = k;
        k = glueBreak(nb, s, k);
        k = keepWord(cs, i, k);
        // 3. back off to a break opportunity instead of carrying a character down (S3-7)
        if (carried && k === k0 && BREAK_AFTER.indexOf(cs[k - 1]) < 0) {
          for (let q = k - 1; q >= Math.max(1, k - 3); q--) {
            if (BREAK_AFTER.indexOf(cs[q - 1]) < 0) continue;
            if (W(s, s + q) >= 0.75 * maxW && from(s + q).length <= from(s + k).length) k = q;
            break;
          }
        }
        res = [cs.slice(0, k).join('')].concat(from(s + k));
      }
      memo.set(s, res);
      return res;
    }
    return from(0);
  }
  function lineBreaks(g, text, maxW) {
    const paras = String(text || '').split('\n'), out = [];
    paras.forEach((para, pi) => {
      let chars = Array.from(para);
      // a paragraph that starts with closing punctuation: it joins the line before when it fits there
      while (chars.length && out.length && NO_START.indexOf(chars[0]) >= 0 && g.measureText(out[out.length - 1] + chars[0]).width <= maxW) { out[out.length - 1] += chars[0]; chars = chars.slice(1); }
      const ls = paraBreaks(g, chars, maxW);
      if (ls.length) out.push(...ls);
      else if (pi < paras.length - 1) out.push('');
    });
    return out;
  }
  function wrap(g, text, maxW, maxLines) {
    if (G.I18n) text = G.I18n.t(text);  // 简 / 繁: convert the whole text first so a phrase split by a line break keeps its wording
    const out = lineBreaks(g, text, maxW);
    const res = maxLines && out.length > maxLines ? out.slice(0, maxLines) : out;
    if (res !== out) res[maxLines - 1] = res[maxLines - 1].slice(0, -1) + '…';
    if (G.I18n) for (const l of res) G.I18n.mark(l);  // already converted: fillText must not convert a cut line again
    return res;
  }
  function easeOutBack(t) { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }

  // ---------- glyphs for generated icons (drawn centered, radius s) ----------
  const GLYPHS = {
    // m5a gravity: orbit (planet + tilted ring), vortex (spiral arms), well (funnel rings), atom (3 orbits)
    orbit(g, s) { g.arc(0, 0, s * 0.36, 0, Math.PI * 2); g.fill(); g.beginPath(); g.ellipse(0, 0, s, s * 0.34, -0.45, 0, Math.PI * 2); g.stroke(); },
    vortex(g, s) { for (let k = 0; k < 3; k++) { g.moveTo(0, 0); for (let i = 1; i <= 16; i++) { const a = k * Math.PI * 2 / 3 + i * 0.22, r = s * i / 16; g.lineTo(Math.cos(a) * r, Math.sin(a) * r); } } g.stroke(); },
    well(g, s) { for (const k of [1, 0.66, 0.36]) { g.beginPath(); g.ellipse(0, s * (1 - k) * 0.55 - s * 0.2, s * k, s * k * 0.42, 0, 0, Math.PI * 2); g.stroke(); } g.beginPath(); g.arc(0, s * 0.3, s * 0.14, 0, Math.PI * 2); g.fill(); },
    // m5b laser: beam (ray + flare), lens (biconvex + focused rays), spectrum (prism fanning out), mirror (reflected ray)
    beam(g, s) { g.moveTo(-s, s * 0.55); g.lineTo(s, -s * 0.55); g.stroke(); g.beginPath(); g.arc(s * 0.35, -s * 0.19, s * 0.22, 0, Math.PI * 2); g.fill(); g.beginPath(); g.moveTo(s * 0.35, -s * 0.75); g.lineTo(s * 0.35, s * 0.37); g.moveTo(-s * 0.21, -s * 0.19); g.lineTo(s * 0.91, -s * 0.19); g.stroke(); },
    lens(g, s) { g.moveTo(0, -s * 0.9); g.quadraticCurveTo(s * 0.55, 0, 0, s * 0.9); g.quadraticCurveTo(-s * 0.55, 0, 0, -s * 0.9); g.stroke(); g.beginPath(); g.moveTo(-s, -s * 0.45); g.lineTo(0, -s * 0.45); g.lineTo(s, 0); g.moveTo(-s, s * 0.45); g.lineTo(0, s * 0.45); g.lineTo(s, 0); g.stroke(); },
    spectrum(g, s) { g.moveTo(-s * 0.3, -s * 0.7); g.lineTo(s * 0.25, s * 0.6); g.lineTo(-s * 0.85, s * 0.6); g.closePath(); g.stroke(); g.beginPath(); for (const a of [-0.5, -0.15, 0.2]) { g.moveTo(-s * 0.05, -s * 0.05); g.lineTo(s, a * s); } g.stroke(); },
    mirror(g, s) { g.moveTo(-s * 0.8, s * 0.8); g.lineTo(s * 0.8, -s * 0.8); g.stroke(); g.beginPath(); g.moveTo(-s, -s * 0.2); g.lineTo(-s * 0.1, -s * 0.2); g.lineTo(-s * 0.1, -s); g.stroke(); g.beginPath(); g.arc(-s * 0.1, -s * 0.2, s * 0.16, 0, Math.PI * 2); g.fill(); },
    atom(g, s) { for (let k = 0; k < 3; k++) { g.beginPath(); g.ellipse(0, 0, s, s * 0.32, k * Math.PI / 3, 0, Math.PI * 2); g.stroke(); } g.beginPath(); g.arc(0, 0, s * 0.16, 0, Math.PI * 2); g.fill(); },
    bolt(g, s) { g.moveTo(s * 0.18, -s); g.lineTo(-s * 0.5, s * 0.12); g.lineTo(-s * 0.02, s * 0.12); g.lineTo(-s * 0.2, s); g.lineTo(s * 0.52, -s * 0.16); g.lineTo(s * 0.04, -s * 0.16); g.closePath(); g.fill(); },
    bolt2(g, s) { for (const o of [-0.32, 0.32]) { g.moveTo(o * s + s * 0.1, -s * 0.9); g.lineTo(o * s - s * 0.22, 0); g.lineTo(o * s + s * 0.08, 0); g.lineTo(o * s - s * 0.1, s * 0.9); } g.stroke(); },
    coil(g, s) { for (let i = 0; i <= 40; i++) { const a = i / 40 * Math.PI * 5, r = s * (0.15 + 0.8 * i / 40); g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } g.stroke(); },
    battery(g, s) { g.rect(-s * 0.45, -s * 0.7, s * 0.9, s * 1.5); g.moveTo(-s * 0.18, -s * 0.85); g.lineTo(s * 0.18, -s * 0.85); g.stroke(); g.beginPath(); g.moveTo(s * 0.08, -s * 0.45); g.lineTo(-s * 0.2, s * 0.08); g.lineTo(s * 0.06, s * 0.08); g.lineTo(-s * 0.08, s * 0.55); g.stroke(); },
    flame(g, s) { g.moveTo(0, -s); g.quadraticCurveTo(s * 0.9, -s * 0.1, s * 0.5, s * 0.6); g.quadraticCurveTo(0, s * 1.05, -s * 0.5, s * 0.6); g.quadraticCurveTo(-s * 0.8, 0, -s * 0.15, -s * 0.35); g.quadraticCurveTo(-s * 0.1, -s * 0.7, 0, -s); g.fill(); },
    sun(g, s) { g.arc(0, 0, s * 0.42, 0, Math.PI * 2); g.fill(); g.beginPath(); for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; g.moveTo(Math.cos(a) * s * 0.62, Math.sin(a) * s * 0.62); g.lineTo(Math.cos(a) * s, Math.sin(a) * s); } g.stroke(); },
    bomb(g, s) { g.arc(-s * 0.1, s * 0.2, s * 0.62, 0, Math.PI * 2); g.fill(); g.beginPath(); g.moveTo(s * 0.3, -s * 0.3); g.quadraticCurveTo(s * 0.5, -s * 0.9, s * 0.9, -s * 0.8); g.stroke(); },
    drop(g, s) { g.moveTo(0, -s); g.quadraticCurveTo(s * 0.75, 0, s * 0.55, s * 0.45); g.arc(0, s * 0.35, s * 0.56, 0.2, Math.PI - 0.2); g.quadraticCurveTo(-s * 0.75, 0, 0, -s); g.fill(); },
    snow(g, s) { for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3; g.moveTo(Math.cos(a) * s, Math.sin(a) * s); g.lineTo(-Math.cos(a) * s, -Math.sin(a) * s); } for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3, x = Math.cos(a) * s * 0.6, y = Math.sin(a) * s * 0.6; g.moveTo(x, y); g.lineTo(x + Math.cos(a + 0.8) * s * 0.28, y + Math.sin(a + 0.8) * s * 0.28); g.moveTo(x, y); g.lineTo(x + Math.cos(a - 0.8) * s * 0.28, y + Math.sin(a - 0.8) * s * 0.28); } g.stroke(); },
    crystal(g, s) { g.moveTo(0, -s); g.lineTo(s * 0.55, -s * 0.2); g.lineTo(0, s); g.lineTo(-s * 0.55, -s * 0.2); g.closePath(); g.stroke(); g.beginPath(); g.moveTo(-s * 0.55, -s * 0.2); g.lineTo(s * 0.55, -s * 0.2); g.moveTo(0, -s); g.lineTo(0, s); g.stroke(); },
    shard(g, s) { g.moveTo(-s * 0.2, -s); g.lineTo(s * 0.35, -s * 0.1); g.lineTo(-s * 0.05, s); g.lineTo(-s * 0.4, 0); g.closePath(); g.fill(); g.beginPath(); g.moveTo(s * 0.45, -s * 0.8); g.lineTo(s * 0.75, -s * 0.3); g.lineTo(s * 0.5, -s * 0.2); g.closePath(); g.fill(); },
    gear(g, s) { const n = 8; for (let i = 0; i < n * 2; i++) { const a = i * Math.PI / n, r = i % 2 ? s * 0.68 : s; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); g.lineTo(Math.cos(a + Math.PI / n) * r, Math.sin(a + Math.PI / n) * r); } g.closePath(); g.stroke(); g.beginPath(); g.arc(0, 0, s * 0.3, 0, Math.PI * 2); g.stroke(); },
    chip(g, s) { g.rect(-s * 0.55, -s * 0.55, s * 1.1, s * 1.1); for (let i = -1; i <= 1; i++) { g.moveTo(i * s * 0.3, -s * 0.55); g.lineTo(i * s * 0.3, -s * 0.9); g.moveTo(i * s * 0.3, s * 0.55); g.lineTo(i * s * 0.3, s * 0.9); g.moveTo(-s * 0.55, i * s * 0.3); g.lineTo(-s * 0.9, i * s * 0.3); g.moveTo(s * 0.55, i * s * 0.3); g.lineTo(s * 0.9, i * s * 0.3); } g.stroke(); },
    bot(g, s) { g.rect(-s * 0.65, -s * 0.45, s * 1.3, s * 1.0); g.moveTo(0, -s * 0.45); g.lineTo(0, -s * 0.85); g.stroke(); g.beginPath(); g.arc(-s * 0.28, 0, s * 0.14, 0, Math.PI * 2); g.arc(s * 0.28, 0, s * 0.14, 0, Math.PI * 2); g.fill(); },
    wrench(g, s) { g.moveTo(-s * 0.7, s * 0.7); g.lineTo(s * 0.25, -s * 0.25); g.stroke(); g.beginPath(); g.arc(s * 0.45, -s * 0.45, s * 0.35, 2.4, 2.4 + Math.PI * 1.6); g.stroke(); },
    core(g, s) { g.arc(0, 0, s * 0.8, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(0, 0, s * 0.35, 0, Math.PI * 2); g.fill(); },
    eye(g, s) { g.moveTo(-s, 0); g.quadraticCurveTo(0, -s * 0.9, s, 0); g.quadraticCurveTo(0, s * 0.9, -s, 0); g.stroke(); g.beginPath(); g.arc(0, 0, s * 0.3, 0, Math.PI * 2); g.fill(); },
    star(g, s) { for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? s * 0.42 : s; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); g.fill(); },
    prism(g, s) { g.moveTo(0, -s); g.lineTo(s * 0.9, s * 0.7); g.lineTo(-s * 0.9, s * 0.7); g.closePath(); g.stroke(); g.beginPath(); g.moveTo(0, -s); g.lineTo(0, s * 0.7); g.stroke(); },
    heart(g, s) { g.moveTo(0, s * 0.75); g.bezierCurveTo(-s * 1.3, -s * 0.1, -s * 0.5, -s * 1.05, 0, -s * 0.35); g.bezierCurveTo(s * 0.5, -s * 1.05, s * 1.3, -s * 0.1, 0, s * 0.75); g.fill(); },
    coin(g, s) { g.arc(0, 0, s * 0.8, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.moveTo(0, -s * 0.45); g.lineTo(s * 0.35, 0); g.lineTo(0, s * 0.45); g.lineTo(-s * 0.35, 0); g.closePath(); g.fill(); },
    // time1 time school: clock (face + hands turning back), rewind (◀◀), sandglass (hourglass with sand), pendulum
    clock(g, s) { g.arc(0, 0, s * 0.85, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -s * 0.6); g.moveTo(0, 0); g.lineTo(-s * 0.42, s * 0.18); g.stroke(); g.beginPath(); g.arc(0, 0, s * 0.12, 0, Math.PI * 2); g.fill(); },
    rewind(g, s) { for (const o of [-0.05, 0.85]) { g.moveTo(o * s - s * 0.9, 0); g.lineTo(o * s, -s * 0.62); g.lineTo(o * s, s * 0.62); g.closePath(); } g.fill(); },
    sandglass(g, s) { g.moveTo(-s * 0.6, -s * 0.85); g.lineTo(s * 0.6, -s * 0.85); g.lineTo(-s * 0.6, s * 0.85); g.lineTo(s * 0.6, s * 0.85); g.closePath(); g.stroke(); g.beginPath(); g.moveTo(-s * 0.32, s * 0.85); g.lineTo(0, s * 0.42); g.lineTo(s * 0.32, s * 0.85); g.closePath(); g.fill(); },
    pendulum(g, s) { g.moveTo(-s * 0.7, -s * 0.9); g.lineTo(s * 0.7, -s * 0.9); g.moveTo(0, -s * 0.9); g.lineTo(s * 0.32, s * 0.4); g.stroke(); g.beginPath(); g.arc(s * 0.38, s * 0.55, s * 0.3, 0, Math.PI * 2); g.fill(); g.beginPath(); g.arc(0, -s * 0.9, s * 1.25, Math.PI * 0.38, Math.PI * 0.62); g.stroke(); },
    hourglass(g, s) { g.moveTo(-s * 0.6, -s * 0.85); g.lineTo(s * 0.6, -s * 0.85); g.lineTo(-s * 0.6, s * 0.85); g.lineTo(s * 0.6, s * 0.85); g.closePath(); g.stroke(); },
    sword(g, s) { g.moveTo(-s * 0.75, s * 0.75); g.lineTo(s * 0.75, -s * 0.75); g.moveTo(-s * 0.75, s * 0.15); g.lineTo(-s * 0.15, s * 0.75); g.stroke(); },
    shield(g, s) { g.moveTo(0, -s); g.lineTo(s * 0.8, -s * 0.6); g.lineTo(s * 0.68, s * 0.3); g.lineTo(0, s); g.lineTo(-s * 0.68, s * 0.3); g.lineTo(-s * 0.8, -s * 0.6); g.closePath(); g.stroke(); },
  };
  const SCHOOL_GLYPHS = {
    lightning: ['bolt', 'bolt2', 'coil', 'battery'], fire: ['flame', 'sun', 'bomb', 'drop'], frost: ['snow', 'crystal', 'shard', 'drop'],
    mech: ['gear', 'chip', 'bot', 'wrench'], gravity: ['orbit', 'vortex', 'well', 'atom'], laser: ['spectrum', 'lens', 'beam', 'mirror'], time: ['clock', 'rewind', 'sandglass', 'pendulum'], neutral: ['core', 'eye', 'star', 'prism', 'heart', 'coin', 'hourglass', 'shield'],
  };
  // time1: the time glyphs stay out of the hashed power pool (every older power keeps its icon); the new powers that
  // belong to the time school / heat get a fixed one
  const TIME_GLYPHS = ['clock', 'rewind', 'sandglass', 'pendulum'];
  const ALL_GLYPHS = Object.keys(GLYPHS).filter((k) => TIME_GLYPHS.indexOf(k) < 0);
  const POWER_GLYPH = { time_tear: 'clock', time_capsule: 'sandglass', eternal_corridor: 'rewind', doomsday_clock: 'clock', backburn: 'rewind', heat: 'flame' };
  function framePath(g, kind, r) {
    g.beginPath();
    if (kind === 'circle') g.arc(0, 0, r, 0, Math.PI * 2);
    else {
      const n = kind === 'hex' ? 6 : kind === 'oct' ? 8 : 4, off = kind === 'hex' ? Math.PI / 6 : kind === 'oct' ? Math.PI / 8 : 0;
      for (let i = 0; i < n; i++) { const a = off + i * Math.PI * 2 / n - (n === 4 ? Math.PI / 2 : 0); g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); }
      g.closePath();
    }
  }
  // icon sprite: frame by rarity, colour by school, glyph by school + id hash
  function iconSprite(kind, id, size) {
    const px = G.Canvas.px();
    const key = kind + '|' + id + '|' + size + '|' + px;
    if (iconCache[key]) return iconCache[key];
    const def = kind === 'relic' ? (G.Data.relics && G.Data.relics[id]) || {} : (G.Data.powers && G.Data.powers[id]) || {};
    const h = hashStr(id);
    const school = def.school && SCHOOL_GLYPHS[def.school] ? def.school : kind === 'power' ? ['lightning', 'fire', 'frost', 'mech'][h % 4] : 'neutral';
    const color = kind === 'power' ? ['#ff5ad8', '#b37bff', '#ff8af0', '#c58bff'][h % 4] : (def.school && Col.school[def.school]) || RARITY_COLOR[def.rarity] || '#d8deff';
    const pool = def.icon && GLYPHS[def.icon] ? [def.icon] : kind === 'power' && POWER_GLYPH[id] ? [POWER_GLYPH[id]] : kind === 'power' ? ALL_GLYPHS : SCHOOL_GLYPHS[school];
    const glyph = pool[(h >>> 3) % pool.length];
    const rarity = def.rarity || 'common';
    const frame = kind === 'power' ? 'square' : rarity === 'rare' ? 'oct' : rarity === 'uncommon' ? 'hex' : rarity === 'boss' ? 'square' : 'circle';
    const dim = Math.ceil(size * px * 1.5), c = G.Canvas.makeCanvas(dim, dim), g = c.getContext('2d');
    g.translate(dim / 2, dim / 2);
    const r = size * px * 0.48;
    g.lineJoin = 'round'; g.lineCap = 'round';
    // body
    g.shadowColor = color; g.shadowBlur = r * 0.5;
    framePath(g, frame, r);
    const fill = g.createRadialGradient(0, -r * 0.3, 0, 0, 0, r);
    fill.addColorStop(0, Col.rgba(color, 0.38)); fill.addColorStop(1, 'rgba(8,6,24,0.95)');
    g.fillStyle = fill; g.fill();
    g.strokeStyle = color; g.lineWidth = Math.max(1.2, r * 0.09); g.stroke();
    g.shadowBlur = 0;
    if (rarity === 'rare' || rarity === 'boss' || kind === 'power') {
      framePath(g, frame, r * 0.82); g.strokeStyle = Col.rgba(rarity === 'boss' ? '#ff3b8a' : color, 0.55); g.lineWidth = Math.max(1, r * 0.05); g.stroke();
    }
    // accent dots by hash (tells apart icons with the same glyph)
    const dots = (h >>> 7) % 4;
    g.fillStyle = Col.rgba(color, 0.9);
    for (let i = 0; i < dots; i++) { const a = -Math.PI / 2 + (i - (dots - 1) / 2) * 0.5; g.beginPath(); g.arc(Math.cos(a + Math.PI) * r * 0.72, -Math.sin(a + Math.PI) * r * 0.72 + r * 0.0, r * 0.07, 0, Math.PI * 2); g.fill(); }
    // glyph
    g.save();
    g.rotate((((h >>> 11) % 5) - 2) * 0.08);
    g.shadowColor = color; g.shadowBlur = r * 0.25;
    g.fillStyle = '#ffffff'; g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(1.3, r * 0.1);
    g.beginPath(); GLYPHS[glyph](g, r * 0.5);
    g.restore();
    const out = { cv: c, dim: dim / px, color };
    iconCache[key] = out;
    return out;
  }
  function drawIcon(g, kind, id, cx, cy, size, o) {
    o = o || {};
    const s = iconSprite(kind, id, size);
    const d = s.dim * (o.scale || 1);
    g.save();
    if (o.alpha != null) g.globalAlpha *= o.alpha;
    if (o.flash > 0) {
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = Math.min(1, o.flash);
      g.drawImage(G.Canvas.glow(s.color), cx - size * 1.3, cy - size * 1.3, size * 2.6, size * 2.6);
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
    }
    g.drawImage(s.cv, cx - d / 2, cy - d / 2, d, d);
    g.restore();
    return s;
  }

  // ---------- card drawing helpers ----------
  // daily-ui (docs/design/daily.md §3.4, A29): on a 减费 day every card face out of combat (reward, shop, deck, card
  // detail) resolves with the run's costCut, like the in-combat instances (combat.js makeCard)
  let ccRun = null, ccCut = 0;
  function runCostCut() {
    const r = G.Flow && G.Flow.run;
    if (r !== ccRun) { ccRun = r; ccCut = 0; try { if (r && r.daily && G.Daily) ccCut = G.Daily.mods(r).costCut || 0; } catch (e) { ccCut = 0; } }
    return ccCut;
  }
  function cardDef(card) {
    try {
      if (!(G.Cards && G.Cards.resolve)) return G.Data.cards[card.id];
      const cut = card && card.costCut == null ? runCostCut() : 0;
      return G.Cards.resolve(cut ? Object.assign({}, card, { costCut: cut }) : card);
    } catch (e) { return null; }
  }
  function drawCardAt(g, card, cx, cy, w, h, o) {
    o = o || {};
    const def = card && card.name ? card : cardDef(card);
    if (!def) return;
    if (o.glow) {
      const color = Col.school[def.school] || '#44eeff';
      g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = o.glow;
      g.drawImage(G.Canvas.glow(color), cx - w * 1.0, cy - h * 0.85, w * 2, h * 1.7);
      g.restore();
    }
    G.BattleUI.drawCard(g, def, cx, cy, w, h, o.rot || 0, o.scale || 1, o.alpha == null ? 1 : o.alpha, !!o.dim, o.hl || null);
    // changed numbers pulse softly (upgrade confirm / upgraded reward cards)
    if (o.hl && o.pulse && !o.dim) {
      const f = G.BattleUI.cardFace(def, w, h, o.hl), sc = o.scale || 1, k = w / 74;
      g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha = (o.alpha == null ? 1 : o.alpha) * (0.22 + 0.18 * Math.sin(UI.t * 5));
      if (o.hl.parts && o.hl.parts.some(Boolean)) g.drawImage(G.Canvas.glow('#ffe14a'), cx - w * 0.45 * sc, cy + (f.keyY - 10 * k) * sc, w * 0.9 * sc, (f.keyH + 20 * k) * sc);
      if (o.hl.cost) g.drawImage(G.Canvas.glow('#ffe14a'), cx + (-w / 2 + 12 * k - 16 * k) * sc, cy + (-h / 2 + 12.5 * k - 16 * k) * sc, 32 * k * sc, 32 * k * sc);
      g.restore();
    }
  }
  // which numbers an upgrade changes on the card face (gold) - null when nothing on the face changes
  function upgradeHl(card) {
    if (!card || !card.upgraded || !G.BattleUI.keyDiff) return null;
    try { return G.BattleUI.keyDiff(cardDef({ id: card.id, upgraded: false }), cardDef({ id: card.id, upgraded: true })); } catch (e) { return null; }
  }

  // What an upgrade changes, as short lines like "造成 6→9 点伤害" / "费用 2→1" (player asked: "不知道哪里升级了").
  function upgradeDiff(card) {
    const a = cardDef({ id: card.id, upgraded: false }), b = cardDef({ id: card.id, upgraded: true });
    if (!a || !b) return [];
    const out = [];
    if ((a.cost || 0) !== (b.cost || 0)) out.push('费用 ' + (a.cost || 0) + '→' + (b.cost || 0));
    const split = (t) => String(t || '').split(/[；;。，,]/).map((x) => x.trim()).filter(Boolean);
    const ca = split(a.text), cb = split(b.text);
    const num = /(\d+(?:\.\d+)?)/;
    if (ca.length === cb.length) {
      for (let i = 0; i < ca.length; i++) {
        if (ca[i] === cb[i]) continue;
        const ta = ca[i].split(num), tb = cb[i].split(num);
        if (ta.length === tb.length && ta.every((x, j) => (j % 2 === 1) || x === tb[j])) {
          out.push(tb.map((x, j) => (j % 2 === 1 && x !== ta[j]) ? ta[j] + '→' + x : x).join(''));
        } else out.push('新：' + cb[i]);
      }
      if (ca.length === 0 && b.text) out.push(b.text);
    } else {
      for (const c of cb) if (!ca.includes(c)) out.push('新：' + c);
      for (const c of ca) if (!cb.includes(c)) out.push('去掉：' + c);
    }
    return out.slice(0, 4);
  }

  // ---------- the kit ----------
  const UI = {
    t: 0, btns: [], layer: 0, overlay: null, texts: [], pops: {}, shake: 0, flying: [],
    RARITY_NAME, RARITY_COLOR, SCHOOL_NAME, GLYPHS, hashStr, rr, wrap, lineBreaks, numberGlue, glueBreak, marchText, easeOutBack, cardDef, upgradeDiff, upgradeHl, drawCard: drawCardAt,
    relicIcon: (g, id, cx, cy, size, o) => drawIcon(g, 'relic', id, cx, cy, size, o),
    powerIcon: (g, id, cx, cy, size, o) => drawIcon(g, 'power', id, cx, cy, size, o),
    L() { return G.Canvas.L; },
    // --- buttons ---
    // o: {color, enabled(true), primary, sub, size, data, hidden, align, radius, icon(fn(g,cx,cy))}
    button(g, id, x, y, w, h, label, o) {
      o = o || {};
      const enabled = o.enabled !== false;
      const b = { id, x, y, w, h, label, enabled, data: o.data, layer: UI.layer, hidden: !!o.hidden };
      UI.btns.push(b);
      if (o.hidden) return b;
      const color = o.color || '#44eeff';
      const pt = UI.pops[id] != null ? UI.t - UI.pops[id] : 9;
      const sc = pt < 0.25 ? 1 - 0.08 * Math.sin(Math.min(1, pt / 0.25) * Math.PI) : 1;
      g.save();
      g.translate(x + w / 2, y + h / 2); g.scale(sc, sc);
      const rad = o.radius != null ? o.radius : Math.min(12, h / 2);
      if (o.primary && enabled) {
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = 0.28 + 0.12 * Math.sin(UI.t * 3);
        g.drawImage(G.Canvas.glow(color), -w * 0.62, -h * 1.1, w * 1.24, h * 2.2);
        g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      }
      rr(g, -w / 2, -h / 2, w, h, rad);
      const gr = g.createLinearGradient(0, -h / 2, 0, h / 2);
      if (enabled) { gr.addColorStop(0, Col.rgba(color, o.primary ? 0.32 : 0.16)); gr.addColorStop(1, 'rgba(10,8,30,0.92)'); }
      else { gr.addColorStop(0, 'rgba(60,60,80,0.35)'); gr.addColorStop(1, 'rgba(12,12,22,0.9)'); }
      g.fillStyle = gr; g.fill();
      g.strokeStyle = enabled ? color : 'rgba(120,120,150,0.5)'; g.lineWidth = o.primary ? 2 : 1.4; g.stroke();
      if (pt < 0.3) { g.globalCompositeOperation = 'lighter'; g.globalAlpha = (1 - pt / 0.3) * 0.5; g.fillStyle = color; g.fill(); g.globalAlpha = 1; g.globalCompositeOperation = 'source-over'; }
      let tx = 0;
      if (o.icon) { o.icon(g, -w / 2 + 22, 0); tx = 14; }
      g.textAlign = 'center'; g.textBaseline = 'middle';
      const size = o.size || 16;
      g.font = G.font(size, '900');
      g.fillStyle = enabled ? '#ffffff' : 'rgba(170,170,190,0.7)';
      if (o.sub) {
        g.fillText(label, tx, -size * 0.38);
        g.font = G.font(11, '700'); g.fillStyle = enabled ? Col.rgba(color, 0.95) : 'rgba(150,150,170,0.7)';
        g.fillText(o.sub, tx, size * 0.62);
      } else g.fillText(label, tx, 1);
      g.restore();
      return b;
    },
    hit(x, y) {
      let top = 0;
      for (const b of UI.btns) top = Math.max(top, b.layer);
      for (let i = UI.btns.length - 1; i >= 0; i--) {
        const b = UI.btns[i];
        if (b.layer !== top) continue;
        if (x >= b.x - 2 && x <= b.x + b.w + 2 && y >= b.y - 2 && y <= b.y + b.h + 2) return b;
      }
      return null;
    },
    press(b) { UI.pops[b.id] = UI.t; },
    // CSS-px rects of the current top-layer buttons (for e2e tests)
    cssButtons() {
      const L = UI.L();
      let top = 0;
      for (const b of UI.btns) top = Math.max(top, b.layer);
      return UI.btns.filter(b => b.layer === top).map(b => ({
        id: b.id, label: b.label, enabled: b.enabled, hidden: !!b.hidden,
        x: L.frame.x + b.x * L.scale, y: L.frame.y + b.y * L.scale, w: b.w * L.scale, h: b.h * L.scale,
        cx: L.frame.x + (b.x + b.w / 2) * L.scale, cy: L.frame.y + (b.y + b.h / 2) * L.scale,
      }));
    },
    // --- drawing helpers ---
    panel(g, x, y, w, h, color, a) {
      rr(g, x, y, w, h, 12);
      g.fillStyle = 'rgba(10,10,32,' + (a == null ? 0.94 : a) + ')'; g.fill();
      g.strokeStyle = color || 'rgba(68,238,255,0.6)'; g.lineWidth = 1.5; g.stroke();
    },
    text(g, s, x, y, size, color, align, weight, base) {
      g.font = G.font(size, weight || '700'); g.textAlign = align || 'center'; g.textBaseline = base || 'middle';
      g.fillStyle = color || '#ffffff'; g.fillText(s, x, y);
    },
    neonText(g, s, x, y, size, color, align) {
      g.save();
      g.font = G.font(size, '900'); g.textAlign = align || 'center'; g.textBaseline = 'middle';
      g.shadowColor = color; g.shadowBlur = size * 0.6; g.fillStyle = color; g.fillText(s, x, y);
      g.shadowBlur = size * 0.2; g.fillStyle = '#ffffff'; g.globalAlpha = 0.9; g.fillText(s, x, y);
      g.restore();
    },
    // animated backdrop for non-battle screens: drifting grid + glow
    backdrop(g, L, color, t) {
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.16;
      g.drawImage(G.Canvas.glow(color || '#ff33aa'), -L.W * 0.4, L.H * 0.55, L.W * 1.8, L.H * 0.9);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      g.strokeStyle = Col.rgba(color || '#44eeff', 0.06); g.lineWidth = 1;
      const step = 39, off = (t * 12) % step;
      g.beginPath();
      for (let x = 0; x <= L.W; x += step) { g.moveTo(x, 0); g.lineTo(x, L.H); }
      for (let y = -step + off; y <= L.H; y += step) { g.moveTo(0, y); g.lineTo(L.W, y); }
      g.stroke();
      g.restore();
    },
    title(g, L, text, sub, color, y) {
      UI.neonText(g, text, L.W / 2, y, 26, color || '#44eeff');
      if (sub) UI.text(g, sub, L.W / 2, y + 26, 13, 'rgba(210,220,255,0.75)', 'center', '600');
    },
    // endless-1: 「无尽 · 第 N 战」 for a run in endless (N = the endless boss fight it is at), '' otherwise
    endlessLabel(run) { const n = run && run.endless && G.Run.endlessFight ? G.Run.endlessFight(run) : 0; return n ? '无尽 · 第 ' + n + ' 战' : ''; },
    // header for run screens: hp / gold / act-floor / deck button + relic row. Returns the y below it.
    header(g, L, run, o) {
      o = o || {};
      const st = L.safe ? L.safe.top : 0, H = 56;
      const bg = g.createLinearGradient(0, 0, 0, st + H);
      bg.addColorStop(0, 'rgba(10,6,30,0.96)'); bg.addColorStop(1, 'rgba(10,6,30,0.6)');
      g.fillStyle = bg; g.fillRect(0, 0, L.W, st + H);
      g.fillStyle = Col.rgba(G.Theme ? G.Theme.active().frame : '#44eeff', 0.45); g.fillRect(0, st + H - 1, L.W, 1); // visual-2 §B.10-2
      const R = G.BattleRender;
      const hx = 12, hy = st + 12, hw = 112, hh = 14;
      R.glyph(g, 'heart', hx + 7, hy + 7, 14, '#ff3b7a');
      const hpShow = o.hp != null ? o.hp : run.hp;
      const k = Math.max(0, Math.min(1, hpShow / run.maxHp));
      g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(hx + 18, hy, hw, hh);
      const hg = g.createLinearGradient(hx + 18, 0, hx + 18 + hw, 0); hg.addColorStop(0, '#ff2a6a'); hg.addColorStop(1, '#ff7a9a');
      g.fillStyle = hg; g.fillRect(hx + 18, hy, hw * k, hh);
      g.strokeStyle = 'rgba(255,90,140,0.8)'; g.lineWidth = 1; g.strokeRect(hx + 18.5, hy + 0.5, hw - 1, hh - 1);
      UI.text(g, Math.max(0, Math.round(hpShow)) + ' / ' + run.maxHp, hx + 18 + hw / 2, hy + hh / 2 + 0.5, 11, '#fff', 'center', '800');
      // gold + act/floor
      const gy = hy + 29;
      const gp = UI.pops.gold != null ? UI.t - UI.pops.gold : 9;
      const gs = gp < 0.35 ? 1 + 0.35 * Math.sin(gp / 0.35 * Math.PI) : 1;
      R.glyph(g, 'gold', hx + 7, gy, 12 * gs, '#ffe14a');
      UI.text(g, String(o.gold != null ? o.gold : run.gold), hx + 18, gy + 0.5, 13 * gs, '#ffe14a', 'left', '900');
      // endless-1: an endless run reads 「无尽 · 第 N 战」 (the boss fight it is at) instead of act / floor
      const ef = run.endless && G.Run.endlessFight ? G.Run.endlessFight(run) : 0;
      // daily-ui (§7.3): a daily run reads 「每日 · n/10 层」, a practice run 「练习 · n/10 层」
      if (run.daily) UI.text(g, (run.daily.practice ? '练习' : '每日') + ' · ' + (run.floor || 0) + '/' + ((G.Daily && G.Daily.MAP && G.Daily.MAP.floors) || 10) + ' 层', hx + 70, gy + 0.5, 11, run.daily.practice ? '#9aa3c8' : '#ff9a3c', 'left', '800');
      else UI.text(g, ef ? UI.endlessLabel(run) : '第 ' + run.act + ' 幕 · ' + (run.floor || 0) + '/' + ((G.Balance && G.Balance.map && G.Balance.map.floors) || 12) + ' 层', hx + 70, gy + 0.5, 11, ef ? '#ff7ad0' : 'rgba(200,210,255,0.75)', 'left', ef ? '900' : '700');
      // deck button (left of the speaker toggle)
      const dp = UI.pops.deck != null ? UI.t - UI.pops.deck : 9;
      const dk = o.deckCount != null ? o.deckCount : run.deck.length;
      UI.button(g, 'deck', L.W - 58 - 82, st + 4, 82, 48, '牌组 ' + dk, { size: 13, color: '#b37bff', enabled: o.deckEnabled !== false });
      if (dp < 0.5 && o.cardIn) { /* pulse handled by press pop */ }
      // relic row
      const ry = st + H + 4;
      UI.relicRow(g, L, o.hideRelic ? (run.relics || []).filter(id => id !== o.hideRelic) : (run.relics || []), ry, o.relicFlash);
      return st + H + (run.relics && run.relics.length ? 36 : 6);
    },
    relicRow(g, L, relics, y, flash) {
      if (!relics.length) return;
      const size = 26, gap = 31, maxN = Math.floor((L.W - 24 - 40) / gap);
      const n = Math.min(relics.length, relics.length > maxN ? maxN - 1 : maxN);
      for (let i = 0; i < n; i++) {
        const id = relics[i];
        const f = flash && flash[id] != null ? Math.max(0, 1 - (UI.t - flash[id]) / 0.6) : 0;
        UI.relicIcon(g, id, 12 + size / 2 + i * gap, y + size / 2, size, { flash: f, scale: 1 + f * 0.25 });
      }
      if (relics.length > n) UI.text(g, '+' + (relics.length - n), 12 + n * gap + 10, y + size / 2, 12, '#ffe14a', 'left', '900');
      // one wide hit target for the row (icons are small): opens the relic list
      UI.button(g, 'relics', 4, y - 11, Math.min(L.W - 60, Math.max(56, 12 + Math.min(relics.length, n + 1) * gap + 16)), 48, '遗物', { hidden: true });
    },
    // --- floating text / particles ---
    float(x, y, s, color, size, o) { UI.texts.push(Object.assign({ x, y, s, color: color || '#fff', size: size || 16, t: 0, life: 1.1, vy: -46 }, o || {})); },
    burst(x, y, color, n, o) {
      P().burst(x, y, Object.assign({ n: n || 14, color: color || '#44eeff', kind: 'spark', speed: [80, 280], life: [0.25, 0.6], drag: 3 }, o || {}));
    },
    // a card flying into the deck button (header), then a pop + sparks there
    flyCard(card, x, y, w, h) {
      const L = UI.L(), st = L.safe ? L.safe.top : 0;
      UI.flying.push({ card, x0: x, y0: y, x1: L.W - 58 - 41, y1: st + 28, w, h, t: 0, dur: 0.5 });
    },
    confetti(L, colors, n) {
      for (let i = 0; i < (n || 5); i++) P().burst(L.W * (0.15 + Math.random() * 0.7), L.H * (0.2 + Math.random() * 0.3), { n: 16, color: colors[i % colors.length], kind: 'shard', speed: [60, 260], grav: 180, life: [0.8, 1.5], drag: 1 });
    },
    update(dt) {
      UI.t += dt;
      for (let i = UI.texts.length - 1; i >= 0; i--) { const f = UI.texts[i]; f.t += dt; f.y += f.vy * dt; f.vy *= Math.pow(0.1, dt); if (f.t > f.life) UI.texts.splice(i, 1); }
      P().update(dt);
      for (let i = UI.flying.length - 1; i >= 0; i--) {
        const f = UI.flying[i]; f.t += dt;
        if (f.t >= f.dur) {
          UI.flying.splice(i, 1);
          UI.pops.deck = UI.t;
          UI.burst(f.x1, f.y1, '#b37bff', 12, { speed: [60, 200] });
        }
      }
      if (UI.overlay && UI.overlay.open < 1) UI.overlay.open = Math.min(1, UI.overlay.open + dt * 7);
    },
    drawFx(g) {
      for (const f of UI.flying) {
        const k = Math.min(1, f.t / f.dur), e = k * k * (3 - 2 * k);
        const x = f.x0 + (f.x1 - f.x0) * e, y = f.y0 + (f.y1 - f.y0) * e - Math.sin(k * Math.PI) * 60;
        drawCardAt(g, f.card, x, y, f.w, f.h, { scale: 1 - 0.8 * e, rot: e * 0.6, alpha: 1 - e * 0.3, glow: 0.6 });
      }
      P().draw(g);
      for (const f of UI.texts) {
        const k = f.t / f.life, pop = f.t < 0.18 ? easeOutBack(f.t / 0.18) : 1;
        g.save(); g.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
        g.translate(f.x, f.y); g.scale(pop, pop);
        g.font = G.font(f.size, '900'); g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
        g.lineWidth = 4; g.strokeStyle = 'rgba(8,2,18,0.95)'; g.strokeText(f.s, 0, 0);
        g.fillStyle = f.color; g.fillText(f.s, 0, 0);
        g.restore();
      }
    },
    // --- overlays ---
    openDeck(cards, o) {
      UI.overlay = Object.assign({ kind: 'deck', cards, scroll: 0, open: 0 }, o || {});
      G.Audio.play('select');
    },
    // visual-2 C: the rows of the relic / power lists. The long-press / tap lists (openRelics / openPowers) and the desktop
    // side panel (src/ui/side-panels.js) both build their text here - one copy. count = the relic's counter (raw).
    relicItems(ids, o) {
      o = o || {};
      return ids.map((id) => {
        const d = (G.Data.relics && G.Data.relics[id]) || { name: id, text: '' };
        const cnt = o.counters && o.counters[id];
        const has = cnt != null && typeof cnt !== 'object';
        return { icon: 'relic', id, name: d.name || id, text: d.text || '', tag: (RARITY_NAME[d.rarity] || '') + (d.school && d.school !== 'neutral' ? ' · ' + (SCHOOL_NAME[d.school] || '') : ''),
          color: RARITY_COLOR[d.rarity] || '#c8d0f0', extra: has ? '计数 ' + cnt : '', count: has ? cnt : null };
      });
    },
    powerItems(powers) {
      const ids = Object.keys(powers || {}).filter(id => powers[id]);
      return ids.map((id) => {
        const d = (G.Data.powers && G.Data.powers[id]) || { name: id, text: '' };
        // bugsweep-1: the power text is written for one copy of the base card ("落下 2 道雷"), but the effect scales with
        // the stacks (upgraded card / several copies): add what it does right now
        const nl = POWER_NOW[id] ? POWER_NOW[id](powers[id]) : '';
        const now = nl ? '\n当前：' + nl : '';
        return { icon: 'power', id, name: d.name || id, text: (d.text || '') + now, tag: '能力 ×' + powers[id], color: '#ff8af0', extra: '', stacks: powers[id] };
      });
    },
    // progress of a kill-count power this turn ({n, of}, e.g. 收割 2/3) from the turn's kill combo, or null
    powerProgress(id, combo) { const k = POWER_PROGRESS[id]; return k ? { n: (combo | 0) % k, of: k } : null; },
    listTitle: { relics: (n) => '遗物（' + n + ' 件）', powers: (n) => '能力（' + n + '）' },
    openRelics(ids, o) {
      o = o || {};
      const items = UI.relicItems(ids, o);
      UI.overlay = Object.assign({ kind: 'relics', ids: ids.slice(), items, scroll: 0, open: 0 }, o);
      G.Audio.play('select');
    },
    openPowers(powers, o) {
      const items = UI.powerItems(powers), ids = items.map((it) => it.id);
      UI.overlay = Object.assign({ kind: 'relics', ids, items, title: UI.listTitle.powers(ids.length), scroll: 0, open: 0 }, o || {});
      G.Audio.play('select');
    },
    openCard(card, o) { UI.overlay = Object.assign({ kind: 'card', card, scroll: 0, open: 0 }, o || {}); },
    // confirm: {title, text, before?, after?, ok, okColor, onOk, cancel}
    openConfirm(o) { UI.overlay = Object.assign({ kind: 'confirm', scroll: 0, open: 0 }, o); G.Audio.play('select'); },
    closeOverlay() { const o = UI.overlay; UI.overlay = null; if (o && o.onClose) o.onClose(); },
    drawOverlay(g, L) {
      const o = UI.overlay;
      if (!o) return;
      UI.layer = 1;
      const st = L.safe ? L.safe.top : 0, sb = L.safe ? L.safe.bottom : 0;
      const ease = easeOutBack(Math.min(1, o.open));
      g.save();
      g.fillStyle = 'rgba(3,3,12,' + ((o.kind === 'deck' || o.kind === 'relics' ? 0.95 : 0.86) * Math.min(1, o.open * 2)) + ')'; g.fillRect(0, 0, L.W, L.H);
      // swallow taps on the backdrop (a hidden full-screen button would steal real ones: handled in tap())
      if (o.kind === 'deck' || o.kind === 'relics') {
        const top = st + 14, bot = L.H - sb - 70;
        UI.text(g, o.title || (o.kind === 'deck' ? '牌组（' + o.cards.length + ' 张）' : UI.listTitle.relics(o.ids.length)), L.W / 2, top + 14, 17, o.titleColor || '#ffffff', 'center', '900');
        if (o.sub) UI.text(g, o.sub, L.W / 2, top + 36, 12, 'rgba(200,210,255,0.8)', 'center', '600');
        const y0 = top + (o.sub ? 52 : 36);
        g.save();
        g.beginPath(); g.rect(0, y0, L.W, bot - y0); g.clip();
        g.translate(0, (1 - ease) * 40);
        let contentH = 0;
        if (o.kind === 'deck') {
          const cols = 4, cw = 78, ch = Math.round(cw * 1.4), gx = (L.W - cols * cw) / (cols + 1), gy = 14;
          o.cells = [];
          o.cards.forEach((c, i) => {
            const col = i % cols, row = Math.floor(i / cols);
            const x = gx + col * (cw + gx), y = y0 + 10 + row * (ch + gy) - o.scroll;
            const ok = !o.filter || o.filter(c, i);
            o.cells.push({ i, x, y, w: cw, h: ch, ok });
            if (y + ch < y0 - 4 || y > bot + 4) return;
            drawCardAt(g, c, x + cw / 2, y + ch / 2, cw, ch, { dim: !ok, alpha: ok ? 1 : 0.45 });
            if (o.pick && ok) { UI.btns.push({ id: 'card:' + i, x, y, w: cw, h: ch, label: c.id, enabled: true, layer: 1, data: i }); }
          });
          contentH = 10 + Math.ceil(o.cards.length / cols) * (ch + gy);
          if (!o.cards.length) UI.text(g, '（空）', L.W / 2, y0 + 60, 14, 'rgba(200,210,255,0.6)');
        } else {
          let y = y0 + 8 - o.scroll;
          const pw = L.W - 32;
          for (const it of o.items) {
            g.font = G.font(12, '600');
            const lines = wrap(g, it.text || '', pw - 74, 5);
            const h = Math.max(64, 36 + lines.length * 17);
            UI.panel(g, 16, y, pw, h, Col.rgba(it.color || '#44eeff', 0.7), 0.9);
            if (it.icon === 'power') UI.powerIcon(g, it.id, 16 + 34, y + 32, 40); else UI.relicIcon(g, it.id, 16 + 34, y + 32, 40);
            UI.text(g, it.name, 16 + 64, y + 18, 15, '#ffffff', 'left', '900');
            if (it.tag) UI.text(g, it.tag, L.W - 28, y + 18, 11, it.color || '#c8d0f0', 'right', '700');
            g.font = G.font(12, '600'); g.fillStyle = 'rgba(220,228,255,0.92)'; g.textAlign = 'left'; g.textBaseline = 'top';
            lines.forEach((ln, i) => g.fillText(ln, 16 + 64, y + 32 + i * 17));
            if (it.extra) UI.text(g, it.extra, L.W - 28, y + h - 12, 11, '#ffe14a', 'right', '800');
            y += h + 8;
            contentH += h + 8;
          }
          if (!o.items.length) UI.text(g, '（空）', L.W / 2, y0 + 40, 14, 'rgba(200,210,255,0.6)');
          contentH += 8;
        }
        g.restore();
        o.maxScroll = Math.max(0, contentH - (bot - y0));
        if (o.maxScroll > 0) {
          const k = o.scroll / o.maxScroll, th = Math.max(30, (bot - y0) * (bot - y0) / contentH);
          g.fillStyle = 'rgba(68,238,255,0.35)'; g.fillRect(L.W - 5, y0 + k * (bot - y0 - th), 3, th);
        }
        UI.button(g, 'ov:close', L.W / 2 - 80, L.H - sb - 60, 160, 48, o.closeLabel || '关闭', { color: '#9aa3c8' });
      } else if (o.kind === 'card' && o.compare && o.card && upgradeDiff({ id: o.card.id, upgraded: true }).length) {
        // codex detail (meta-1): base card -> upgraded card side by side, then the text and what the upgrade changes
        const base = { id: o.card.id, upgraded: false }, up = { id: o.card.id, upgraded: true };
        const w = Math.min(150, Math.floor((L.H - st - sb - 360) / 1.4)), h = Math.round(w * 1.4), cy = st + 44 + h / 2;
        const gap = 26, lx = L.W / 2 - w / 2 - gap / 2 - 4, rx = L.W / 2 + w / 2 + gap / 2 + 4;
        g.save(); g.translate(L.W / 2, cy); g.scale(ease, ease); g.translate(-L.W / 2, -cy);
        drawCardAt(g, base, lx, cy, w, h, { glow: 0.35 });
        drawCardAt(g, up, rx, cy, w, h, { glow: 0.45 + 0.15 * Math.sin(UI.t * 4), hl: upgradeHl(up), pulse: true });
        g.fillStyle = '#ffe14a'; g.beginPath(); const ax = L.W / 2; g.moveTo(ax - 7, cy - 11); g.lineTo(ax + 8, cy); g.lineTo(ax - 7, cy + 11); g.closePath(); g.fill();
        g.restore();
        UI.text(g, '基础', lx, cy + h / 2 + 13, 12, 'rgba(200,210,255,0.75)', 'center', '800');
        UI.text(g, '升级后', rx, cy + h / 2 + 13, 12, '#ffe14a', 'center', '900');
        const d = cardDef(base) || {};
        const color = Col.school[d.school] || '#44eeff';
        g.font = G.font(14, '700');
        const lines = wrap(g, d.text || '', L.W - 64, 5);
        const upd = upgradeDiff(up);
        let y = cy + h / 2 + 30;
        const ph = 44 + lines.length * 20 + 8 + upd.length * 21;
        UI.panel(g, 20, y, L.W - 40, ph, color);
        UI.text(g, d.name || base.id, 34, y + 18, 16, '#ffffff', 'left', '900');
        UI.text(g, (RARITY_NAME[d.rarity] || '') + ' · ' + (SCHOOL_NAME[d.school] || '') + ' · 费用 ' + (d.cost || 0), L.W - 34, y + 18, 11, RARITY_COLOR[d.rarity] || '#c8d0f0', 'right', '800');
        g.fillStyle = 'rgba(230,236,255,0.95)'; g.textAlign = 'left'; g.textBaseline = 'top'; g.font = G.font(14, '700');
        lines.forEach((ln, i) => g.fillText(ln, 32, y + 36 + i * 20));
        y += 36 + lines.length * 20 + 6;
        g.fillStyle = 'rgba(255,225,74,0.35)'; g.fillRect(32, y, L.W - 64, 1);
        g.font = G.font(13, '900'); g.fillStyle = '#ffe14a';
        upd.forEach((ln, i) => {
          let t = '▲ 升级：' + ln;
          while (g.measureText(t).width > L.W - 64 && t.length > 6) t = t.slice(0, -2);
          if (t !== '▲ 升级：' + ln) t += '…';
          g.fillText(t, 32, y + 6 + i * 21);
        });
        UI.text(g, '点击任意处关闭', L.W / 2, st + 16, 12, 'rgba(180,190,230,0.8)');
      } else if (o.kind === 'card') {
        const w = 170, h = Math.round(w * 1.4), cy = st + 40 + h / 2;
        g.save(); g.translate(L.W / 2, cy); g.scale(ease, ease); g.translate(-L.W / 2, -cy);
        drawCardAt(g, o.card, L.W / 2, cy, w, h, { glow: 0.5, hl: upgradeHl(o.card) });
        g.restore();
        const d = cardDef(o.card) || {};
        g.font = G.font(14, '700');
        const upd = o.card && o.card.upgraded ? upgradeDiff(o.card) : [];
        const lines = wrap(g, d.text || '', L.W - 64, 6).concat(upd.map((x) => '▲ 已升级：' + x));
        let y = cy + h / 2 + 16;
        UI.panel(g, 20, y, L.W - 40, 24 + lines.length * 21, Col.school[d.school] || '#44eeff');
        g.fillStyle = '#ffffff'; g.textAlign = 'left'; g.textBaseline = 'top';
        lines.forEach((ln, i) => g.fillText(ln, 32, y + 12 + i * 21));
        UI.text(g, '点击任意处关闭', L.W / 2, st + 16, 12, 'rgba(180,190,230,0.8)');
      } else if (o.kind === 'confirm') {
        const hasCards = o.before || o.after;
        const pair = o.before && o.after && o.after.upgraded && !o.before.upgraded && o.before.id === o.after.id;
        // a single upgraded card (e.g. removing it at the shop): say what its upgrade gave, so nothing is lost silently
        const single = !(o.before && o.after) && (o.before || o.after);
        const diff = pair ? upgradeDiff(o.after) : single && single.upgraded ? upgradeDiff(single).map((x) => '已升级：' + x) : [];
        const cw = Math.min(128, Math.floor((L.H - 330 - diff.length * 24) / 1.4)), ch = Math.round(cw * 1.4);
        const ph = (hasCards ? ch + 30 : 0) + (diff.length ? diff.length * 24 + 12 : 0) + (o.relic ? 96 : 0) + 150;
        const py = Math.max(st + 20, (L.H - ph) / 2 - 20);
        g.save(); g.translate(L.W / 2, py + ph / 2); g.scale(0.85 + 0.15 * ease, 0.85 + 0.15 * ease); g.translate(-L.W / 2, -(py + ph / 2));
        UI.panel(g, 14, py, L.W - 28, ph, o.color || '#44eeff');
        UI.text(g, o.title || '确认', L.W / 2, py + 26, 18, '#ffffff', 'center', '900');
        let y = py + 48;
        if (hasCards) {
          const cy = y + ch / 2 + 4;
          if (o.before && o.after) {
            drawCardAt(g, o.before, L.W / 2 - cw / 2 - 18, cy, cw, ch, {});
            drawCardAt(g, o.after, L.W / 2 + cw / 2 + 18, cy, cw, ch, { glow: 0.45 + 0.15 * Math.sin(UI.t * 4), hl: upgradeHl(o.after), pulse: true });
            // arrow
            g.fillStyle = '#ffe14a'; g.beginPath(); const ax = L.W / 2; g.moveTo(ax - 8, cy - 12); g.lineTo(ax + 9, cy); g.lineTo(ax - 8, cy + 12); g.closePath(); g.fill();
            UI.text(g, '升级前', L.W / 2 - cw / 2 - 18, cy + ch / 2 + 12, 11, 'rgba(200,210,255,0.7)');
            UI.text(g, '升级后', L.W / 2 + cw / 2 + 18, cy + ch / 2 + 12, 11, '#ffe14a', 'center', '900');
          } else drawCardAt(g, single, L.W / 2, cy, cw, ch, { hl: upgradeHl(single) });
          y += ch + 30;
        }
        if (diff.length) {
          const pulse = 0.85 + 0.15 * Math.sin(UI.t * 5);
          diff.forEach((ln, i) => {
            g.font = G.font(15, '900');
            let t = ln; while (g.measureText(t).width > L.W - 70 && t.length > 4) t = t.slice(0, -2);
            if (t !== ln) t += '…';
            g.save(); g.globalAlpha = pulse;
            UI.text(g, '▲ ' + t, L.W / 2, y + 8 + i * 24, 15, '#ffe14a', 'center', '900');
            g.restore();
          });
          y += diff.length * 24 + 12;
        }
        if (o.relic) {
          const d = (G.Data.relics && G.Data.relics[o.relic]) || { name: o.relic, text: '' };
          UI.relicIcon(g, o.relic, 14 + 50, y + 40, 58, { flash: 0.3 + 0.2 * Math.sin(UI.t * 4) });
          UI.text(g, d.name || o.relic, 14 + 92, y + 16, 16, '#ffffff', 'left', '900');
          g.font = G.font(12, '600');
          wrap(g, d.text || '', L.W - 28 - 104, 3).forEach((ln, i) => UI.text(g, ln, 14 + 92, y + 40 + i * 17, 12, 'rgba(220,228,255,0.92)', 'left', '600'));
          y += 96;
        }
        if (o.text) {
          g.font = G.font(13, '600');
          const lines = wrap(g, o.text, L.W - 60, 2);
          lines.forEach((ln, i) => UI.text(g, ln, L.W / 2, y + 4 + i * 18, 13, 'rgba(220,228,255,0.92)', 'center', '600'));
        }
        g.restore();
        const by = py + ph - 62, bw = (L.W - 28 - 36) / 2;
        UI.button(g, 'ov:cancel', 14 + 12, by, bw, 48, o.cancel || '返回', { color: '#9aa3c8' });
        UI.button(g, 'ov:ok', 14 + 24 + bw, by, bw, 48, o.ok || '确认', { color: o.okColor || '#ffe14a', primary: true, enabled: o.okEnabled !== false });
      }
      g.restore();
      UI.layer = 0;
    },
    // returns true if the overlay consumed the tap
    overlayTap(x, y) {
      const o = UI.overlay;
      if (!o) return false;
      const b = UI.hit(x, y);
      if (o.kind === 'card') { UI.closeOverlay(); return true; }
      if (!b) { if (o.kind === 'confirm') return true; return true; }
      UI.press(b);
      if (b.id === 'ov:close' || b.id === 'ov:cancel') { G.Audio.play('click'); UI.closeOverlay(); return true; }
      if (b.id === 'ov:ok') { const fn = o.onOk; UI.overlay = null; if (fn) fn(); return true; }
      if (b.id.startsWith('card:')) { if (o.pick) o.pick(b.data, o.cards[b.data]); return true; }
      return true;
    },
    overlayDown(x, y) { const o = UI.overlay; if (o) { o.drag = { y0: y, s0: o.scroll || 0 }; } },
    overlayMove(x, y) {
      const o = UI.overlay; if (!o || !o.drag) return;
      o.scroll = Math.max(0, Math.min(o.maxScroll || 0, o.drag.s0 - (y - o.drag.y0)));
    },
    overlayUp() { const o = UI.overlay; if (o) o.drag = null; },
    overlayLong(x, y) {
      const o = UI.overlay;
      if (!o || o.kind !== 'deck' || !o.cells) return false;
      const c = o.cells.find(c => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h);
      if (c) { const back = o; UI.openCard(o.cards[c.i], { onClose() { UI.overlay = back; back.open = 1; } }); return true; }
      return false;
    },

    // ---------- screen wrapper ----------
    // def: { enter(ctx), exit(), update(dt), draw(g, L), onButton(id, b, x, y), onTap(x,y), onDown/onMove/onUp, onLongPress, onKey }
    screen(name, def) {
      const s = {
        def,
        enter(ctx) { UI.overlay = null; UI.texts.length = 0; UI.btns.length = 0; UI.flying.length = 0; P().clear(); if (def.enter) def.enter(ctx || {}); },
        exit() { UI.overlay = null; if (def.exit) def.exit(); },
        update(dt) { UI.update(dt); if (def.update) def.update(dt); },
        draw(g) {
          const L = UI.L();
          UI.btns.length = 0; UI.layer = 0;
          def.draw(g, L);
          UI.drawFx(g);
          UI.drawOverlay(g, L);
        },
        onTap(x, y) {
          if (UI.overlayTap(x, y)) return;
          const b = UI.hit(x, y);
          if (b) {
            if (b.id === 'relics' && def.run) { const run = def.run(); if (run) { UI.press(b); UI.openRelics(run.relics, { counters: run.relicState }); return; } }
            if (b.id === 'deck' && def.run && !def.ownDeck) { const run = def.run(); if (run && b.enabled) { UI.press(b); UI.openDeck(run.deck.slice()); return; } }
            if (!b.enabled) { G.Audio.play('deny'); if (def.onDisabled) def.onDisabled(b); return; }
            UI.press(b);
            if (def.onButton) def.onButton(b.id, b, x, y);
            return;
          }
          if (def.onTap) def.onTap(x, y);
        },
        onDown(x, y) { if (UI.overlay) return UI.overlayDown(x, y); if (def.onDown) def.onDown(x, y); },
        onMove(x, y) { if (UI.overlay) return UI.overlayMove(x, y); if (def.onMove) def.onMove(x, y); },
        onUp(x, y) { if (UI.overlay) return UI.overlayUp(); if (def.onUp) def.onUp(x, y); },
        onSwipe(dx, dy, x0, y0, x1, y1) {
          if (UI.overlay) return;
          // a short slide that starts and ends on the same button still counts as a tap
          if (!def.noSwipeTap && Math.hypot(dx, dy) < 40) { const a = UI.hit(x0, y0), b = UI.hit(x1, y1); if (a && b && a.id === b.id) return s.onTap(x1, y1); }
          if (def.onSwipe) def.onSwipe(dx, dy, x0, y0, x1, y1);
        },
        // fixes2 #2: true when the press opened an info view (G.Input then skips the tap on release)
        onLongPress(x, y) {
          if (UI.overlay) return !!UI.overlayLong(x, y);
          const b = UI.hit(x, y);
          if (b && b.data && b.data.card) { UI.openCard(b.data.card); return true; }
          if (b && b.data && b.data.relic) { UI.openRelics([b.data.relic]); return true; }
          if (def.onLongPress) return !!def.onLongPress(x, y);
          return false;
        },
        onHover(x, y) { if (def.onHover) def.onHover(x, y); },
        onWheel(dy, x, y) {
          const o = UI.overlay;
          if (o) { if (o.maxScroll != null) o.scroll = Math.max(0, Math.min(o.maxScroll, (o.scroll || 0) + dy)); return true; }
          if (def.onWheel) return def.onWheel(dy, x, y);
          return false;
        },
        onKey(k) { if (k === 'Escape' && UI.overlay) { UI.closeOverlay(); return; } if (def.onKey) def.onKey(k); },
      };
      G.Screens.register(name, s);
      return s;
    },
  };
  G.UI = UI;

  // 简 / 繁 switch pill (main menu top left, pause panel): the hit area is a hidden button (id), the pill is drawn like
  // the pause button (dark glass, thin cyan rim); the active script is bright, the other dim. G.I18n converts every
  // canvas string, so in 繁 mode it reads 簡 / 繁. data.lang tells e2e which script is on.
  UI.langPill = function (g, id, x, y, w, h) {
    const hant = !!(G.I18n && G.I18n.lang === 'hant');
    const b = UI.button(g, id, x, y, w, h, '', { hidden: true, data: { lang: hant ? 'hant' : 'hans' } });
    const pt = UI.pops[id] != null ? UI.t - UI.pops[id] : 9, k = pt < 0.25 ? 1 - 0.08 * Math.sin(Math.min(1, pt / 0.25) * Math.PI) : 1;
    const pw = Math.min(80, w - 8) * k, ph = (h - 6) * k, px = x + (w - pw) / 2, py = y + (h - ph) / 2;
    g.save();
    UI.rr(g, px, py, pw, ph, ph / 2);
    g.globalAlpha = 0.9; g.fillStyle = 'rgba(10,6,30,0.75)'; g.fill();
    g.lineWidth = 1; g.strokeStyle = 'rgba(68,238,255,0.55)'; g.stroke();
    g.restore();
    const cx = x + w / 2, cy = y + h / 2 + 1, on = '#ffffff', off = 'rgba(160,175,220,0.45)';
    UI.text(g, '简', cx - 20, cy, hant ? 15 : 18, hant ? off : on, 'center', '900');
    UI.text(g, '/', cx, cy, 14, 'rgba(68,238,255,0.6)', 'center', '700');
    UI.text(g, '繁', cx + 20, cy, hant ? 18 : 15, hant ? on : off, 'center', '900');
    return b;
  };
  // 画质 高 / 低 pill (G.Gfx, src/render/gfx.js): main menu (next to 简 / 繁) and the pause panel. Same glass pill; a
  // small 画质 label, then 高 / 低 with the active one bright. One tap switches at once (render only). data.gfx for e2e.
  UI.gfxPill = function (g, id, x, y, w, h) {
    const hi = !G.Gfx || G.Gfx.high;
    const b = UI.button(g, id, x, y, w, h, '', { hidden: true, data: { gfx: hi ? 'high' : 'low' } });
    const pt = UI.pops[id] != null ? UI.t - UI.pops[id] : 9, k = pt < 0.25 ? 1 - 0.08 * Math.sin(Math.min(1, pt / 0.25) * Math.PI) : 1;
    const pw = Math.min(96, w - 8) * k, ph = (h - 6) * k, px = x + (w - pw) / 2, py = y + (h - ph) / 2;
    g.save();
    UI.rr(g, px, py, pw, ph, ph / 2);
    g.globalAlpha = 0.9; g.fillStyle = 'rgba(10,6,30,0.75)'; g.fill();
    g.lineWidth = 1; g.strokeStyle = 'rgba(68,238,255,0.55)'; g.stroke();
    g.restore();
    const cx = x + w / 2 + 12, cy = y + h / 2 + 1, on = '#ffffff', off = 'rgba(160,175,220,0.45)';
    UI.text(g, '画质', x + w / 2 - 28, cy, 13, 'rgba(68,238,255,0.8)', 'center', '800');
    UI.text(g, '高', cx - 16, cy, hi ? 18 : 15, hi ? on : off, 'center', '900');
    UI.text(g, '/', cx, cy, 14, 'rgba(68,238,255,0.6)', 'center', '700');
    UI.text(g, '低', cx + 16, cy, hi ? 15 : 18, hi ? off : on, 'center', '900');
    return b;
  };

  // ---------- pause / settings panel (polish-1) ----------
  // Opened by the top-right button (G.Audio.drawButton / input.js) or Escape. Continue / sound on-off / volume /
  // reduce flash / 与其他音乐同时播放 (G.Audio.setMix, audio-mix) / give up the run (two-step confirm; clears the save
  // and returns to the menu).
  const RUN_SCREENS = { battle: 1, map: 1, reward: 1, shop: 1, rest: 1, event: 1, chest: 1, act: 1, starter: 1 };
  const SETTINGS_KEY = 'neon-settings-v1';
  // logical rect of a centered, middle-baseline line drawn by UI.text (the panel is drawn unscaled once open)
  function textRect(g, s, cx, cy, size) {
    let w = s.length * size;
    try { g.save(); g.font = G.font(size, '600'); w = g.measureText(s).width; g.restore(); } catch (e) { /* estimate */ }
    return { x: cx - w / 2, y: cy - size * 0.7, w, h: size * 1.4 };
  }
  const Pause = G.Pause = {
    open: false, t: 0, confirm: false, btns: [], hint: null, foot: null,
    toggle() { if (Pause.open) Pause.close(); else { Pause.open = true; Pause.t = 0; Pause.confirm = false; G.Audio.play('select'); } },
    close() { Pause.open = false; Pause.confirm = false; },
    // the act screen of the last act (final boss beaten, continue/end prompt pending) — a quit there is a victory
    finalPrompt() {
      const r = G.Flow && G.Flow.run;
      return !!(r && !r.over && G.Screens.currentName === 'act' && r.act >= ((G.Balance && G.Balance.acts) || 3));
    },
    canQuit() { return !!(G.Flow && G.Flow.run && RUN_SCREENS[G.Screens.currentName]); },
    // 「今日规则：{好处名} ＋ {代价名}」
    dailyRules(run) {
      const R = (G.Data && G.Data.dailyRules) || {}, ids = (run.daily && run.daily.rules) || [];
      return '今日规则：' + ids.map((id) => (R[id] ? R[id].name : id)).join(' ＋ ');
    },
    update(dt) { Pause.t += dt || 0; UI.t += dt || 0; },
    draw(g) {
      const L = UI.L(), st = L.safe ? L.safe.top : 0;
      const k = UI.easeOutBack(Math.min(1, Pause.t / 0.25));
      const saveBtns = UI.btns, saveLayer = UI.layer;
      UI.btns = Pause.btns; UI.btns.length = 0; UI.layer = 3;
      g.save();
      g.fillStyle = 'rgba(3,3,12,' + (0.86 * Math.min(1, Pause.t * 6)) + ')'; g.fillRect(0, 0, L.W, L.H);
      const quit = Pause.canQuit();
      // endless-1: a cleared run (endless) ends as a victory: 「结束本局」 instead of 放弃本局
      const won = quit && (!!(G.Flow.run && G.Flow.run.cleared && !G.Flow.run.over) || Pause.finalPrompt());
      // daily-ui (§7.3): a daily run shows the day's rules under the title
      const dr = quit && G.Flow.run.daily ? Pause.dailyRules(G.Flow.run) : '';
      const pw = L.W - 48, ph = (quit ? 482 : 418) + (dr ? 22 : 0), px = 24, py = Math.max(st + 64, (L.H - ph) / 2 - 10);
      g.translate(L.W / 2, py + ph / 2); g.scale(0.9 + 0.1 * k, 0.9 + 0.1 * k); g.translate(-L.W / 2, -(py + ph / 2));
      UI.panel(g, px, py, pw, ph, '#44eeff');
      UI.neonText(g, quit ? '暂 停' : '设 置', L.W / 2, py + 32, 24, '#44eeff');
      let y = py + 62;
      if (dr) { UI.text(g, dr, L.W / 2, py + 60, 12, '#ffcf9a', 'center', '800'); y += 22; }
      UI.button(g, 'p:resume', px + 16, y, pw - 32, 52, '继续游戏', { primary: true, color: '#44eeff', size: 17 });
      y += 66;
      const A = G.Audio;
      // sound on / off + 画质 高 / 低 share a row
      const gw = 104;
      UI.button(g, 'p:mute', px + 16, y, pw - 32 - gw - 8, 48, '音效：' + (A.muted ? '关' : '开'), { color: A.muted ? '#ff7a9a' : '#6dff9a', size: 15 });
      UI.gfxPill(g, 'p:gfx', px + pw - 16 - gw, y, gw, 48);
      y += 60;
      // volume: - [bar] +
      UI.button(g, 'p:vol-', px + 16, y, 52, 48, '−', { color: '#9aa3c8', size: 22 });
      UI.button(g, 'p:vol+', px + pw - 68, y, 52, 48, '+', { color: '#9aa3c8', size: 22 });
      const bx = px + 80, bw = pw - 160, v = A.muted ? 0 : A.volume;
      for (let i = 0; i < 10; i++) {
        const on = i < Math.round(v * 10);
        g.fillStyle = on ? Col.rgba('#44eeff', 0.5 + i * 0.05) : 'rgba(120,130,170,0.18)';
        const hh = 10 + i * 2.2, w = (bw - 18) / 10;
        g.fillRect(bx + i * (w + 2), y + 36 - hh, w, hh);
      }
      UI.text(g, '音量 ' + Math.round(v * 100) + '%', bx + bw / 2, y + 44, 11, 'rgba(200,210,255,0.75)', 'center', '700');
      y += 64;
      // reduce flash + 简 / 繁 (the same pill as on the main menu) share a row
      const lw = 96;
      UI.button(g, 'p:flash', px + 16, y, pw - 32 - lw - 8, 48, '减少闪光：' + (G.FX && G.FX.reduceFlash ? '开' : '关'), { color: '#9aa3c8', size: 13 });
      UI.langPill(g, 'p:lang', px + pw - 16 - lw, y, lw, 48);
      y += 60;
      // audio-mix: let Spotify / Apple Music keep playing (iOS 'ambient' session); the hint line below says the catch
      UI.button(g, 'p:mix', px + 16, y, pw - 32, 48, '与其他音乐同时播放：' + (A.mix ? '开' : '关'), { color: A.mix ? '#6dff9a' : '#9aa3c8', size: 14, data: { mix: !!A.mix } });
      const hintY = y + 60, hintS = '开启后，静音键会让游戏音效静音';
      UI.text(g, hintS, L.W / 2, hintY, 11, A.mix ? 'rgba(255,225,120,0.85)' : 'rgba(180,190,230,0.55)', 'center', '600');
      Pause.hint = textRect(g, hintS, L.W / 2, hintY, 11);
      y += 74;
      if (quit) {
        if (won) UI.button(g, 'p:quit', px + 16, y, pw - 32, 48, Pause.confirm ? '再点一次：确认结束本局' : '结束本局（算胜利）', { color: '#ffe14a', size: 15, primary: Pause.confirm });
        else {
          // daily-ui (§7.3): an official daily run is scored at its progress when given up
          const dq = G.Flow.run.daily && !G.Flow.run.daily.practice;
          UI.button(g, 'p:quit', px + 16, y, pw - 32, 48, Pause.confirm ? '再点一次：确认放弃本局' : dq ? '放弃本局（按目前进度计分）' : '放弃本局', { color: '#ff3b5c', size: dq && !Pause.confirm ? 14 : 15, primary: Pause.confirm });
        }
        y += 56;
      }
      const footS = '若没有声音：关闭手机侧边的静音开关';
      UI.text(g, footS, L.W / 2, py + ph - 14, 11, 'rgba(180,190,230,0.6)', 'center', '600');
      Pause.foot = textRect(g, footS, L.W / 2, py + ph - 14, 11);
      Pause.rect = { x: px, y: py, w: pw, h: ph };
      g.restore();
      UI.btns = saveBtns; UI.layer = saveLayer;
    },
    input(method, x, y) {
      if (method === 'onKey') { if (x === 'Escape') Pause.close(); return; }
      if (method === 'onWheel') return true;
      if (method !== 'onTap') return;
      let b = null;
      for (let i = Pause.btns.length - 1; i >= 0; i--) { const c = Pause.btns[i]; if (x >= c.x - 2 && x <= c.x + c.w + 2 && y >= c.y - 2 && y <= c.y + c.h + 2) { b = c; break; } }
      if (!b) { if (G.Audio.hitButton(x, y)) Pause.close(); return; }
      UI.pops[b.id] = UI.t;
      const A = G.Audio;
      if (b.id === 'p:resume') { G.Audio.play('click'); Pause.close(); }
      else if (b.id === 'p:mute') { A.toggleMute(); }
      else if (b.id === 'p:lang') { if (G.I18n) G.I18n.toggle(); A.play('click'); }
      else if (b.id === 'p:gfx') { if (G.Gfx) G.Gfx.toggle(); A.play('click'); }
      else if (b.id === 'p:mix') { if (A.setMix) A.setMix(!A.mix); A.play('click'); }
      else if (b.id === 'p:vol-' || b.id === 'p:vol+') { A.setVolume((A.muted ? 0 : A.volume) + (b.id === 'p:vol+' ? 0.1 : -0.1)); if (A.volume <= 0) A.setMuted(true); A.play('click'); }
      else if (b.id === 'p:flash') {
        let st = {}; try { st = JSON.parse(G.LocalStore.getItem(SETTINGS_KEY) || '{}') || {}; } catch (e) { st = {}; }
        st.reduceFlash = !(G.FX && G.FX.reduceFlash);
        try { G.LocalStore.setItem(SETTINGS_KEY, JSON.stringify(st)); } catch (e) { /* ignore */ }
        if (G.FX) G.FX.reduceFlash = st.reduceFlash;
        A.play('click');
      } else if (b.id === 'p:quit') {
        if (!Pause.confirm) { Pause.confirm = true; A.play('deny'); return; }
        Pause.close();
        // endless-1: ending a cleared (endless) run is a victory: the end screen settles it (record, unlock reveal)
        const fr = G.Flow && G.Flow.run;
        // acceptance-endless-1 S2-1: on the first continue/end prompt (final boss beaten, not yet cleared) 结束本局 is
        // the prompt's own 「结束」: settle the clear through nextAct, never abandonRun
        if (fr && !fr.cleared && Pause.finalPrompt()) {
          const res = G.Run.nextAct(fr);
          if (res && res.ok && res.victory) { A.play('victory'); G.Flow.route({ result: 'won' }); return; }
        }
        if (fr && fr.cleared && !fr.over && G.Run.endRun && G.Run.endRun(fr).ok) {
          A.play('victory');
          G.Flow.route({ result: 'won', ended: true });
          return;
        }
        // daily-ui (§3.4, A11): a daily run never reaches meta. Official: scored at the fights finished so far (the fight
        // in progress does not count); practice: 练习 · 不计分. Either way the end screen shows the result.
        if (fr && fr.daily) {
          try { if (G.DailyStore) G.DailyStore.settle(fr, 'quit'); } catch (e) { /* never block quitting */ }
          try { G.Save.clear(fr); } catch (e) { /* ignore */ }
          fr.over = 'lost'; fr.dailyQuit = true; fr.pending = null;
          A.play('defeat');
          G.Flow.route({ result: 'lost', dailyQuit: true });
          return;
        }
        // an abandoned run counts as a quit (G.Meta.abandonRun, acceptance-m5a-2 S2-1): st.quits + 1, never st.runs, never
        // a win, no per-run guarantee; only the gravity school accepts it. What it unlocks plays on the menu
        // (G.Meta.pendingReveal)
        try { if (G.Meta && G.Flow && G.Flow.run) G.Meta.abandonRun(G.Flow.run); } catch (e) { /* never block quitting */ }
        try { G.Save.clear(); } catch (e) { /* ignore */ }
        if (G.Flow) G.Flow.run = null;
        A.play('defeat');
        G.Screens.go('menu', {});
      }
    },
    // e2e / screenshots: CSS rects of the panel buttons
    cssButtons() {
      const L = UI.L();
      return Pause.btns.map(b => ({ id: b.id, label: b.label, x: L.frame.x + b.x * L.scale, y: L.frame.y + b.y * L.scale, w: b.w * L.scale, h: b.h * L.scale, cx: L.frame.x + (b.x + b.w / 2) * L.scale, cy: L.frame.y + (b.y + b.h / 2) * L.scale }));
    },
    // e2e: CSS rects of the panel itself and its two text lines (the audio-mix hint, the silent-switch footer)
    cssRects() {
      const L = UI.L(), c = (r) => r && { x: L.frame.x + r.x * L.scale, y: L.frame.y + r.y * L.scale, w: r.w * L.scale, h: r.h * L.scale };
      return { panel: c(Pause.rect), hint: c(Pause.hint), foot: c(Pause.foot) };
    },
  };
})();
