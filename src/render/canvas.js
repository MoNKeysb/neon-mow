// Canvas setup: portrait logical frame (390 wide), devicePixelRatio, layout, cached glow sprites, side background.
(function () {
  const W = 390, H_BASE = 844, H_MIN = 680, H_MAX = 900;
  const COLS = G.COLS || 5, ROWS = G.ROWS || 7;
  // visual-2 A: the 战况 button in the top bar (logical units; dy from the top of the bar)
  const INTEL = { x: 222, dy: 4, w: 54, h: 28 };

  // ---------- board cameras (3D 阶段 1, docs/design/3d.md; advisor 2026-12-07-3d §4.1 / §4.2) ----------
  // The board is a ground plane in cell units: u 0..COLS across (left -> right), v 0..ROWS down the board (far row 0 ->
  // the contact row), h = height above the ground in cells. Every per-cell drawing and every board pick goes through
  // Layout.pt / cellCenter / cellQuad / rowScale / unproject / cellAt / pickAt below.
  //   BOARD_CAM_FLAT: straight down (the identity: u, v -> board.x + u * cell, board.y + v * cell; h is invisible) -
  //                   画质 低, and the reference the 低 screenshots are compared with.
  //   BOARD_CAM:      the perspective camera (画质 高). tilt = degrees down from the horizon; dist = camera distance to the
  //                   board centre in cells (it sets the far / near width ratio: 24 -> 0.842); fov = the matching vertical
  //                   field of view of the 3D sketch (documentation: the fit below sets the scale); height = the least
  //                   logical px kept free above the far edge (standing sprites + their labels; the fit gives it more
  //                   where the slot is tall); plinth = logical px of the board's front face kept free below the near
  //                   edge (it ends where the flat board ended: PIP_CLEAR below it starts the energy pip tray); nearW =
  //                   the widest the near edge may be (logical px; the 440x894 main device: far row 69 x 52, near row
  //                   80 CSS px wide; the smallest hud-overlap viewport 375x667: far row 53 x 40 CSS px).
  const BOARD_CAM = { tilt: 54, height: 22, dist: 24, fov: 40, plinth: 12, nearW: 360 };
  const BOARD_CAM_FLAT = { flat: true };
  const D2R = Math.PI / 180;
  // the camera L.cam holds: the constants above plus the fitted projection (F = focal length in logical px, cx / cy =
  // screen point of the board centre, D = dist, c / s = cos / sin of the tilt)
  function fitCam(cam, slot) {
    if (!cam || cam.flat) return { flat: true };
    const th = (cam.tilt || 54) * D2R, c = Math.cos(th), s = Math.sin(th), D = cam.dist || 20;
    const hc = ROWS / 2, hu = COLS / 2;
    const plinth = cam.plinth || 0, head = cam.height || 0;
    // near edge width = COLS * F / (D - hc c); board height = F s hc (1 / (D - hc c) + 1 / (D + hc c))
    const Fw = ((cam.nearW || slot.w) / COLS) * (D - hc * c);
    const Fh = Math.max(1, slot.h - plinth - head) / (s * hc * (1 / (D - hc * c) + 1 / (D + hc * c)));
    const F = Math.min(Fw, Fh);
    const nearY = slot.y + slot.h - plinth;
    const cy = nearY - F * hc * s / (D - hc * c);
    return { flat: false, tilt: cam.tilt, dist: D, fov: cam.fov, height: head, plinth, nearW: cam.nearW, c, s, D, F, cx: slot.x + slot.w / 2, cy, hu, hc };
  }

  // ---------- Layout ----------
  // frame is in CSS pixels (screen); every other rect is in logical units relative to the frame
  // (x in 0..W, y in 0..H). Logical -> screen: sx = frame.x + x * scale.
  const Layout = {
    W, H_BASE, INTEL, BOARD_CAM, BOARD_CAM_FLAT,
    // the camera a new layout uses: 画质 高 = the perspective board, 低 = the identity camera (G.Gfx.set re-lays the
    // canvas out when the mode changes); a debug / test override (Layout.camOverride = any camera) takes precedence
    camFor() { return Layout.camOverride || (G.Gfx && G.Gfx.high ? BOARD_CAM : BOARD_CAM_FLAT); },
    camOverride: null,
    // insets: CSS-px safe-area insets {top,bottom} (notch / home indicator), optional; cam: a board camera (default
    // camFor())
    compute(w, h, insets, camIn) {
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
      let board = { x: Math.round((W - bw) / 2), y: queue.y + queueH, cell, w: bw, h: bh, cols: COLS, rows: ROWS };
      // the board camera: the flat board's slot (everything around it stays where it is) holds the projected board.
      // board.{x,y,w,h} = the bounding box of the projected trapezoid; board.cell = the width of a middle-row cell
      // (v = ROWS / 2), so the many places that use `cell` as a size keep working
      const cam = fitCam(camIn === undefined ? Layout.camFor() : camIn, board);
      if (!cam.flat) {
        const wn = cam.F / (cam.D - cam.hc * cam.c), yf = cam.cy - cam.F * cam.hc * cam.s / (cam.D + cam.hc * cam.c), yn = cam.cy + wn * cam.hc * cam.s;
        board = { x: cam.cx - cam.hu * wn, y: yf, cell: cam.F / cam.D, w: COLS * wn, h: yn - yf, cols: COLS, rows: ROWS, slot: { x: board.x, y: board.y, w: bw, h: bh } };
      }
      const pcy = queue.y + queueH + bh + gap2 + playerH - 33;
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
      return { W, H, scale, frame, safe: { top: st, bottom: sb }, cam, topBar, queue, board, player, endBtn, pips, drawPile, discardPile, hand, intelBtn, intelHit, intelPanel };
    },
    toLogical(L, sx, sy) { return { x: (sx - L.frame.x) / L.scale, y: (sy - L.frame.y) / L.scale }; },
    // ----- board projection (pure; Node-loadable: tests/ui/projection.test.js) -----
    isFlat(L) { return !L.cam || L.cam.flat; },
    // board point (u, v, h) -> screen (logical) point; s = the scale there relative to board.cell (rowScale). Accepts
    // values outside the board (beam previews run past its edges). The identity camera ignores h (seen from straight
    // above, height does not move a point).
    pt(L, u, v, h) {
      const b = L.board, k = L.cam;
      if (!k || k.flat) return { x: b.x + u * b.cell, y: b.y + v * b.cell, s: 1 };
      const X = u - k.hu, Z = v - k.hc, hh = h || 0, w = k.D - hh * k.s - Z * k.c;
      return { x: k.cx + k.F * X / w, y: k.cy + k.F * (Z * k.s - hh * k.c) / w, s: k.D / w };
    },
    // the scale of row position v (ground) relative to board.cell: sprites and ground decals use it, labels do not
    rowScale(L, v) {
      const k = L.cam;
      if (!k || k.flat) return 1;
      return k.D / (k.D - (v - k.hc) * k.c);
    },
    // the vertical squash of a ground circle at row position v (a ring on the floor is an ellipse rx x rx * aspect)
    groundAspect(L, v) {
      const k = L.cam;
      if (!k || k.flat) return 1;
      const Z = v - k.hc, w = k.D - Z * k.c;
      // d(screen y) / dZ over d(screen x) / dX at that row = s D / w
      return k.s * k.D / w;
    },
    // the size base of a standing sprite at row position v: today's flat cell (the slot width / COLS) x rowScale, so the
    // near row is only rowScale(7) larger than the flat board's sprites (advisor R1: not the wider near cell)
    spriteCell(L, v) {
      const b = L.board;
      if (!L.cam || L.cam.flat) return b.cell;
      return (b.slot ? b.slot.w / COLS : b.cell) * Layout.rowScale(L, v);
    },
    cellCenter(L, col, row) {
      const b = L.board;
      if (!L.cam || L.cam.flat) return { x: b.x + (col + 0.5) * b.cell, y: b.y + (row + 0.5) * b.cell };
      return Layout.pt(L, col + 0.5, row + 0.5, 0);
    },
    // the ground quad u0..u1 x v0..v1 shrunk by `inset` logical px (negative grows it): { pts: [tl, tr, br, bl], x, y,
    // w, h (bounding box), flat }. Identity camera: the exact rect the old code drew (x = board.x + u0 * cell + inset).
    rectQuad(L, u0, v0, u1, v1, inset) {
      const b = L.board, i = inset || 0;
      if (!L.cam || L.cam.flat) {
        const x = b.x + u0 * b.cell + i, y = b.y + v0 * b.cell + i, w = (u1 - u0) * b.cell - 2 * i, h = (v1 - v0) * b.cell - 2 * i;
        return { pts: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], x, y, w, h, flat: true };
      }
      // the inset is measured on the ground at the quad's middle row (so it stays i px wide on screen there)
      const g = i / (b.cell * Layout.rowScale(L, (v0 + v1) / 2));
      const P = Layout.pt;
      const pts = [P(L, u0 + g, v0 + g, 0), P(L, u1 - g, v0 + g, 0), P(L, u1 - g, v1 - g, 0), P(L, u0 + g, v1 - g, 0)];
      const x0 = Math.min(pts[0].x, pts[3].x), x1 = Math.max(pts[1].x, pts[2].x), y0 = Math.min(pts[0].y, pts[1].y), y1 = Math.max(pts[2].y, pts[3].y);
      return { pts, x: x0, y: y0, w: x1 - x0, h: y1 - y0, flat: false };
    },
    cellQuad(L, col, row, inset) { return Layout.rectQuad(L, col, row, col + 1, row + 1, inset); },
    // adds the quad to the current path (no beginPath): the exact rect / round rect on the identity camera, a polygon
    // otherwise (r: corner radius, identity camera only)
    quadPath(g, q, r) {
      if (q.flat) {
        if (r && g.roundRect) g.roundRect(q.x, q.y, q.w, q.h, r);
        else g.rect(q.x, q.y, q.w, q.h);
        return;
      }
      const p = q.pts;
      g.moveTo(p[0].x, p[0].y); g.lineTo(p[1].x, p[1].y); g.lineTo(p[2].x, p[2].y); g.lineTo(p[3].x, p[3].y); g.closePath();
    },
    // corner bracket i (0 tl, 1 tr, 2 br, 3 bl) of a quad, k px along both edges (into the current path); rev = drawn
    // from the next corner's side
    quadCorner(g, q, i, k, rev) {
      const p = q.pts[i], a = q.pts[(i + 3) % 4], c = q.pts[(i + 1) % 4];
      const la = Math.hypot(a.x - p.x, a.y - p.y) || 1, lc = Math.hypot(c.x - p.x, c.y - p.y) || 1;
      const ax = p.x + (a.x - p.x) / la * k, ay = p.y + (a.y - p.y) / la * k, cx = p.x + (c.x - p.x) / lc * k, cy = p.y + (c.y - p.y) / lc * k;
      if (rev) { g.moveTo(cx, cy); g.lineTo(p.x, p.y); g.lineTo(ax, ay); } else { g.moveTo(ax, ay); g.lineTo(p.x, p.y); g.lineTo(cx, cy); }
    },
    // screen (logical) point -> ground (u, v): closed form, two steps (v from y, then u from the scale at v) - no
    // per-cell point-in-quad (advisor §4.2). Above the horizon -> v = -Infinity.
    unproject(L, x, y) {
      const b = L.board, k = L.cam;
      if (!k || k.flat) return { u: (x - b.x) / b.cell, v: (y - b.y) / b.cell };
      const q = (y - k.cy) / k.F, den = k.s + q * k.c;
      if (!(den > 1e-9)) return { u: NaN, v: -Infinity };
      const Z = q * k.D / den, w = k.D - Z * k.c;
      return { u: k.hu + (x - k.cx) * w / k.F, v: k.hc + Z };
    },
    cellAt(L, x, y) {
      const b = L.board;
      if (!L.cam || L.cam.flat) {
        const col = Math.floor((x - b.x) / b.cell), row = Math.floor((y - b.y) / b.cell);
        if (col < 0 || row < 0 || col >= COLS || row >= ROWS) return null;
        return { col, row };
      }
      const g = Layout.unproject(L, x, y);
      const col = Math.floor(g.u), row = Math.floor(g.v);
      if (!(col >= 0 && row >= 0 && col < COLS && row < ROWS)) return null;
      return { col, row };
    },
    // the cell a tap / drag / hover / long press means: first the visible boxes of the standing enemy sprites (boxes:
    // [{col, row, x, y, w, h}] in screen space, nearest row first - G.BattleRender.pickBoxes), then the ground cell.
    // The identity camera draws every enemy on its own cell, so there it is cellAt.
    pickAt(L, x, y, boxes) {
      if (boxes && boxes.length && !(!L.cam || L.cam.flat)) {
        for (const r of boxes) if (x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h) return { col: r.col, row: r.row };
      }
      return Layout.cellAt(L, x, y);
    },
    inRect(r, x, y, pad) { pad = pad || 0; return x >= r.x - pad && y >= r.y - pad && x <= r.x + r.w + pad && y <= r.y + r.h + pad; },
  };
  G.Layout = Layout;

  // ---------- Colors ----------
  G.Colors = {
    bg: '#05050f', cyan: '#44eeff', pink: '#ff33aa', yellow: '#ffee44', orange: '#ff8a2a', red: '#ff3b5c',
    blue: '#5ab8ff', ice: '#9fe6ff', violet: '#b37bff', green: '#6dff9a', white: '#ffffff',
    school: { lightning: '#ffe14a', fire: '#ff6a2a', frost: '#5fd4ff', mech: '#7dff8a', gravity: '#c46bff', laser: '#ff3d9a', time: '#f6e3b4', neutral: '#d8deff' }, // m5a gravity: electric violet; m5b laser: neon pink; time1: time = 金白 (pale gold)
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
    // fixes2 #4: canvas pixel ratio cap - 3 on 画质 高, 2 on 低 (the performance option: ~44% fewer pixels on a 3x phone).
    // G.Gfx.set() calls resize() on a switch, so the new cap applies on the next frame.
    maxDpr() { return G.Gfx && G.Gfx.high === false ? 2 : 3; },
    resize() {
      const el = C.el;
      const cw = Math.max(1, el.clientWidth || window.innerWidth), ch = Math.max(1, el.clientHeight || window.innerHeight);
      const dpr = Math.min(C.maxDpr(), window.devicePixelRatio || 1);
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
      const dpr = Math.min(C.maxDpr(), window.devicePixelRatio || 1);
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
