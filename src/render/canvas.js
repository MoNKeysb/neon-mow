// Canvas setup: portrait logical frame (390 wide), devicePixelRatio, layout, cached glow sprites, side background.
(function () {
  const W = 390, H_BASE = 844, H_MIN = 680, H_MAX = 900;
  const COLS = G.COLS || 5, ROWS = G.ROWS || 7;
  // visual-2 A: the 战况 button in the top bar (logical units; dy from the top of the bar)
  const INTEL = { x: 222, dy: 4, w: 54, h: 28 };

  // ---------- Layout ----------
  // frame is in CSS pixels (screen); every other rect is in logical units relative to the frame
  // (x in 0..W, y in 0..H). Logical -> screen: sx = frame.x + x * scale.
  const Layout = {
    W, H_BASE, INTEL,
    // insets: CSS-px safe-area insets {top,bottom} (notch / home indicator), optional
    compute(w, h, insets) {
      w = Math.max(1, w); h = Math.max(1, h);
      insets = insets || { top: 0, bottom: 0 };
      const ratioH = h * W / w;
      // phones: logical height follows the aspect ratio (680..900);
      // wide screens (desktop/tablet): letterbox, using the window height (680..844) so short windows stay legible
      const H = ratioH < H_MIN ? Math.round(Math.max(H_MIN, Math.min(H_BASE, h))) : Math.round(Math.min(H_MAX, ratioH));
      const scale = Math.min(w / W, h / H);
      const fw = W * scale, fh = H * scale;
      const frame = { x: Math.round((w - fw) / 2), y: Math.round((h - fh) / 2), w: fw, h: fh };
      // safe area only matters where the frame touches the screen edge
      const st = frame.y < (insets.top || 0) ? Math.ceil(((insets.top || 0) - frame.y) / scale) : 0;
      const sb = (h - frame.y - fh) < (insets.bottom || 0) ? Math.ceil(((insets.bottom || 0) - (h - frame.y - fh)) / scale) : 0;
      const Hc = H - st - sb;

      const topBar = { x: 0, y: st, w: W, h: 56 };
      // player row: PIP_CLEAR (energy-pip acceptance S1-1: big bottom-row enemies - juggernaut - hang ~13-17 below the
      // board, so the pip strip starts that far down) + the pip strip + the 66 px row of piles / base / units / button
      const PIP_CLEAR = 14, PIP_H = 14;
      // = clearance, strip, 3 gap, 48 button, 3 above the hand; piles / base / units fill pcy +- 33 = its lower 66 px
      const queueH = 22, playerH = PIP_CLEAR + PIP_H + 54;
      const cardW = Hc < 760 ? 64 : 74, cardH = Math.round(cardW * 1.4);
      const handH = cardH + 46;
      const avail = Hc - topBar.h - queueH - playerH - handH;
      const cell = Math.max(40, Math.floor(Math.min((W - 20) / COLS, avail / ROWS)));
      const extra = Math.max(0, Hc - (topBar.h + queueH + cell * ROWS + playerH + handH));
      const gap1 = Math.round(extra * 0.3), gap2 = Math.round(extra * 0.4);
      const bw = cell * COLS, bh = cell * ROWS;
      const queue = { x: Math.round((W - bw) / 2), y: st + topBar.h + gap1, w: bw, h: queueH };
      const board = { x: Math.round((W - bw) / 2), y: queue.y + queueH, cell, w: bw, h: bh, cols: COLS, rows: ROWS };
      const pcy = board.y + bh + gap2 + playerH - 33;
      const player = { x: W / 2, y: pcy, r: 22 };
      // 手牌旁能量格 (decisions 12-06): the end-turn button sits 6 px lower than the piles (its bottom stays 3 px above
      // the hand strip, clear of a two-row hand's back row) and the strip above it, from right of the base's unit slots
      // to the button's right edge, is reserved for the energy pips (battle-ui.js drawPips). Nothing else is drawn
      // there: the upper unit slots end at x ~259 (slot 0 at 237 +- 15, plus spawn overshoot / pop), the unit slot beside
      // the button (261 +- 15) stays below pcy - 20, the base's shield bubble ends at ~245, toasts sit above the strip,
      // a raised card's top stays below the button's top; the strip starts PIP_CLEAR below the board, and the board
      // layers (enemy art that hangs further: elite orbiters / ice) are clipped out of the pip tray
      // (battle-ui.js clipOutPips; tests/e2e/energy-pips.e2e.js).
      const endBtn = { x: W - 12 - 100, y: Math.round(pcy - 18), w: 100, h: 48 };
      const pips = { x: 262, y: Math.round(pcy - 21 - PIP_H), w: endBtn.x + endBtn.w - 262, h: PIP_H };
      const drawPile = { x: 8, y: Math.round(pcy - 24), w: 48, h: 48 };
      const discardPile = { x: 60, y: Math.round(pcy - 24), w: 48, h: 48 };
      const hand = { x: 0, y: H - sb - handH, w: W, h: handH, cardW, cardH };
      // visual-2 A 战况 button (docs/design/visual-2.md §A): in the top bar between the energy orb (ends x 214) and the
      // wave text (starts x ~280, right-aligned at 330), above the gold / endless line (y 33..47 of the bar). The rect
      // is the full extent incl. the warning ring; intelHit is the (larger) tap area; intelPanel = where the expanded
      // panel starts (it drops down over the queue strip and the top rows of the board, never past the board).
      const intelBtn = { x: INTEL.x, y: st + INTEL.dy, w: INTEL.w, h: INTEL.h };
      // acceptance S3-6: at least 44 CSS px tall where the screen is small (scale < 1.1), down over the gold / endless
      // text line (nothing tappable there), never past the bar
      const intelHit = { x: INTEL.x - 6, y: st, w: INTEL.w + 12, h: Math.min(topBar.h, Math.max(INTEL.dy + INTEL.h + 8, Math.ceil(44 / scale))) };
      const intelPanel = { x: 8, y: st + topBar.h + 4, w: W - 16 };
      return { W, H, scale, frame, safe: { top: st, bottom: sb }, topBar, queue, board, player, endBtn, pips, drawPile, discardPile, hand, intelBtn, intelHit, intelPanel };
    },
    toLogical(L, sx, sy) { return { x: (sx - L.frame.x) / L.scale, y: (sy - L.frame.y) / L.scale }; },
    cellCenter(L, col, row) {
      const b = L.board;
      return { x: b.x + (col + 0.5) * b.cell, y: b.y + (row + 0.5) * b.cell };
    },
    cellAt(L, x, y) {
      const b = L.board;
      const col = Math.floor((x - b.x) / b.cell), row = Math.floor((y - b.y) / b.cell);
      if (col < 0 || row < 0 || col >= COLS || row >= ROWS) return null;
      return { col, row };
    },
    inRect(r, x, y, pad) { pad = pad || 0; return x >= r.x - pad && y >= r.y - pad && x <= r.x + r.w + pad && y <= r.y + r.h + pad; },
  };
  G.Layout = Layout;

  // ---------- Colors ----------
  G.Colors = {
    bg: '#05050f', cyan: '#44eeff', pink: '#ff33aa', yellow: '#ffee44', orange: '#ff8a2a', red: '#ff3b5c',
    blue: '#5ab8ff', ice: '#9fe6ff', violet: '#b37bff', green: '#6dff9a', white: '#ffffff',
    school: { lightning: '#ffe14a', fire: '#ff6a2a', frost: '#5fd4ff', mech: '#7dff8a', gravity: '#c46bff', laser: '#ff3d9a', neutral: '#d8deff' }, // m5a gravity: electric violet; m5b laser: neon pink
    rgba(hex, a) {
      const n = parseInt(hex.slice(1), 16);
      const r = hex.length === 4 ? ((n >> 8) & 15) * 17 : (n >> 16) & 255;
      const g = hex.length === 4 ? ((n >> 4) & 15) * 17 : (n >> 8) & 255;
      const b = hex.length === 4 ? (n & 15) * 17 : n & 255;
      return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
    },
  };
  G.FONT = '"Segoe UI","PingFang SC","Hiragino Sans GB","Microsoft YaHei","Noto Sans SC",sans-serif';
  G.font = (size, weight) => (weight || '600') + ' ' + size + 'px ' + G.FONT;

  // ---------- Canvas ----------
  const glowCache = {};
  const C = {
    el: null, ctx: null, cssW: 0, cssH: 0, dpr: 1, L: null, bg: null, listeners: [],
    // visual-2 B: the cached background belongs to one act theme (G.Theme); bgBuilds counts every rebuild (acceptance
    // B-4: it grows only on a resize or a theme change, never per frame - tests/e2e/act-theme.e2e.js)
    bgTheme: 0, bgBuilds: 0,
    isTouch: false,
    init(el) {
      C.el = el;
      C.ctx = el.getContext('2d');
      C.isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints || 0) > 0;
      C.resize();
      window.addEventListener('resize', C.resize);
      window.addEventListener('orientationchange', () => setTimeout(C.resize, 120));
      // iOS home-screen app: the standalone viewport (status bar / safe areas) can settle after launch or after
      // returning from the background WITHOUT a window resize event; the canvas' CSS box then no longer matches the
      // bitmap and taps land off the drawn buttons (playtest 12-05). Watch the element itself, plus the visual viewport.
      if (typeof ResizeObserver === 'function') new ResizeObserver(() => C.syncSize()).observe(el);
      if (window.visualViewport) window.visualViewport.addEventListener('resize', () => C.syncSize());
      window.addEventListener('pageshow', () => C.syncSize());
      document.addEventListener('visibilitychange', () => { if (!document.hidden) setTimeout(() => C.syncSize(), 60); });
    },
    // iOS 26 home-screen app with a black-translucent status bar: the web view can end one status bar ABOVE the
    // bottom of the screen (playtest 12-05: inner 440x894, screen 440x956). Nothing below innerHeight is shown (a
    // canvas stretched to screen.height got its bottom 62px cut off), so keep the canvas at the viewport size and only
    // drop the bottom safe-area inset: the home indicator lives in that dead strip, not over our canvas.
    standaloneGap() {
      const sa = navigator.standalone === true || !!(window.matchMedia && matchMedia('(display-mode: standalone)').matches);
      if (!sa || !window.screen) return 0;
      const sw = screen.width, sh = screen.height, iw = window.innerWidth, ih = window.innerHeight;
      const gap = sh - ih;
      return (sh > sw && Math.abs(iw - sw) <= 1 && gap > 0 && gap <= 100) ? gap : 0;
    },
    resize() {
      const el = C.el;
      const cw = Math.max(1, el.clientWidth || window.innerWidth), ch = Math.max(1, el.clientHeight || window.innerHeight);
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      C.cssW = cw; C.cssH = ch; C.dpr = dpr;
      el.width = Math.round(cw * dpr); el.height = Math.round(ch * dpr);
      const ins = C.safeInsets();
      C.insKey = ins.top + '/' + ins.bottom;
      C.gap = C.standaloneGap();
      if (C.gap > 0) ins.bottom = 0;
      C.L = Layout.compute(cw, ch, ins);
      C.bg = null;
      for (const k in glowCache) delete glowCache[k];
      for (const fn of C.listeners) fn(C.L);
    },
    // re-layout only when the element's CSS size really changed (cheap; safe to call from input handlers)
    syncSize() {
      const el = C.el;
      if (!el) return false;
      const cw = Math.max(1, el.clientWidth || window.innerWidth), ch = Math.max(1, el.clientHeight || window.innerHeight);
      const dpr = Math.min(3, window.devicePixelRatio || 1);
      // iOS can also update env(safe-area-inset-*) or the standalone dead strip without any size change
      const ins = C.safeInsets();
      if (cw === C.cssW && ch === C.cssH && dpr === C.dpr && ins.top + '/' + ins.bottom === C.insKey && C.standaloneGap() === C.gap) return false;
      C.resize();
      return true;
    },
    onResize(fn) { C.listeners.push(fn); },
    // CSS env(safe-area-inset-*) measured with a hidden probe element
    safeInsets() {
      try {
        let d = C._probe;
        if (!d) {
          d = C._probe = document.createElement('div');
          d.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)';
          document.body.appendChild(d);
        }
        const cs = getComputedStyle(d);
        return { top: parseFloat(cs.paddingTop) || 0, bottom: parseFloat(cs.paddingBottom) || 0 };
      } catch (e) { return { top: 0, bottom: 0 }; }
    },
    // landscape phone -> "please hold upright"
    landscapeBlocked() { return C.isTouch && C.cssW > C.cssH && C.cssH < 600; },
    // pixel ratio from logical units to device pixels
    px() { return C.L.scale * C.dpr; },
    setScreen(g) { g.setTransform(C.dpr, 0, 0, C.dpr, 0, 0); },
    setLogical(g) { const s = C.px(); g.setTransform(s, 0, 0, s, C.L.frame.x * C.dpr, C.L.frame.y * C.dpr); },
    drawBackground(g) {
      const th = G.Theme ? G.Theme.active() : null, tid = th ? th.id : 1;
      if (!C.bg || C.bgTheme !== tid) { C.bg = buildBackground(th); C.bgTheme = tid; C.bgBuilds++; }
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      g.drawImage(C.bg, 0, 0);
    },
    // Radial glow sprite (64x64 white-hot core fading to color). Draw with 'lighter'.
    glow(color) {
      let s = glowCache[color];
      if (s) return s;
      s = document.createElement('canvas'); s.width = s.height = 64;
      const x = s.getContext('2d');
      const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, G.Colors.rgba(color, 1));
      gr.addColorStop(0.25, G.Colors.rgba(color, 0.55));
      gr.addColorStop(0.6, G.Colors.rgba(color, 0.15));
      gr.addColorStop(1, G.Colors.rgba(color, 0));
      x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
      glowCache[color] = s;
      return s;
    },
    makeCanvas(w, h) { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; },
  };

  // th: the act theme (src/render/theme.js); act 1 draws exactly what HEAD drew apart from the frame neon (#3df0ff)
  function buildBackground(th) {
    const L = C.L, dpr = C.dpr, rgba = G.Colors.rgba;
    th = th || { frame: '#44eeff', accent: '#ff33aa', bg: ['#170d3a', '#0a0820', '#05050f'], sun: ['#ff33aa', '#6e28c8'] };
    const F = th.frame, A = th.accent;
    const c = C.makeCanvas(C.cssW * dpr, C.cssH * dpr);
    const g = c.getContext('2d');
    g.fillStyle = '#030309'; g.fillRect(0, 0, c.width, c.height);
    const f = { x: L.frame.x * dpr, y: L.frame.y * dpr, w: L.frame.w * dpr, h: L.frame.h * dpr };
    const sideW = f.x, sideH = c.height - f.h;
    if (sideW > 4 || sideH > 4) {
      // neon perspective grid on the sides (desktop / tablet)
      const cx = c.width / 2, horizon = c.height * 0.58;
      g.save();
      g.lineWidth = Math.max(1, dpr);
      for (let i = -40; i <= 40; i++) {
        const xb = cx + i * 90 * dpr;
        g.strokeStyle = i % 2 ? rgba(A, 0.13) : rgba(F, 0.13);
        g.beginPath(); g.moveTo(cx + i * 14 * dpr, horizon); g.lineTo(xb, c.height); g.stroke();
      }
      for (let k = 0; k < 18; k++) {
        const y = horizon + Math.pow(k / 18, 2.2) * (c.height - horizon);
        g.strokeStyle = rgba(A, 0.05 + 0.14 * k / 18);
        g.beginPath(); g.moveTo(0, y); g.lineTo(c.width, y); g.stroke();
      }
      // upper flat grid
      g.strokeStyle = rgba(F, 0.06);
      const step = 48 * dpr;
      for (let x = (cx % step); x < c.width; x += step) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, horizon); g.stroke(); }
      for (let y = horizon; y > 0; y -= step) { g.beginPath(); g.moveTo(0, y); g.lineTo(c.width, y); g.stroke(); }
      // horizon sun glow
      const sg = g.createRadialGradient(cx, horizon, 0, cx, horizon, c.width * 0.5);
      sg.addColorStop(0, rgba(th.sun[0], 0.22)); sg.addColorStop(0.4, rgba(th.sun[1], 0.10)); sg.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = sg; g.fillRect(0, 0, c.width, c.height);
      g.restore();
      // frame glow border
      g.save();
      g.shadowColor = F; g.shadowBlur = 30 * dpr;
      g.strokeStyle = rgba(F, 0.7); g.lineWidth = 2 * dpr;
      g.strokeRect(f.x - 1 * dpr, f.y - 1 * dpr, f.w + 2 * dpr, f.h + 2 * dpr);
      g.restore();
    }
    // frame interior
    const fg = g.createRadialGradient(f.x + f.w * 0.5, f.y + f.h * 0.35, 0, f.x + f.w * 0.5, f.y + f.h * 0.35, f.h * 0.75);
    fg.addColorStop(0, th.bg[0]); fg.addColorStop(0.55, th.bg[1]); fg.addColorStop(1, th.bg[2]);
    g.fillStyle = fg; g.fillRect(f.x, f.y, f.w, f.h);
    // faint scanlines
    g.fillStyle = 'rgba(255,255,255,0.018)';
    for (let y = f.y; y < f.y + f.h; y += 4 * dpr) g.fillRect(f.x, y, f.w, dpr);
    return c;
  }

  G.Canvas = C;
})();
