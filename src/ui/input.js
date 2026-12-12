// Unified pointer input (touch + mouse). Converts to logical coordinates and dispatches to the current screen:
//   onDown/onMove/onUp (raw), then exactly one of: onLongPress (held 400ms without moving),
//   onSwipe(dx,dy,x0,y0,x1,y1) (moved > 12px), onTap(x,y).
// fixes2 #2: a long press replaces the tap only when the screen's onLongPress returned a truthy value (it really opened a
// card / enemy / map node / codex card info). A hold of any length on an ordinary button still taps on release.
(function () {
  const LONG_MS = 400, MOVE_TOL = 12;
  let active = null; // {id, x0, y0, x, y, t0, timer, long, moved}
  const I = {
    enabled: true,
    lastInputAt: -1e9,
    init(canvas) {
      canvas.addEventListener('pointerdown', down, { passive: false });
      window.addEventListener('pointermove', move, { passive: false });
      window.addEventListener('pointerup', up, { passive: false });
      window.addEventListener('pointercancel', cancel);
      canvas.addEventListener('contextmenu', e => e.preventDefault());
      // stop iOS double-tap zoom / scroll bounce
      canvas.addEventListener('touchstart', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
      document.addEventListener('gesturestart', e => e.preventDefault());
      window.addEventListener('keydown', key);
      // audio unlock must happen inside a user-activation event. Which events count differs per browser
      // (iOS: touchend/click; Chrome touch: pointerup; desktop: pointerdown/mousedown/keydown) -> listen to all of them.
      const unlock = () => { try { G.Audio.unlock(); } catch (e) { /* ignore */ } };
      for (const ev of ['pointerdown', 'pointerup', 'touchstart', 'touchend', 'mousedown', 'click', 'keydown']) {
        window.addEventListener(ev, unlock, { capture: true, passive: true });
      }
      // mouse hover (desktop only) -> optional range preview; never required
      // visual-2 C: over a desktop side panel the panel takes the hover and the screen hears that the mouse left it
      canvas.addEventListener('pointermove', (e) => {
        if (active || e.pointerType !== 'mouse' || blocked()) return;
        const SP = G.SidePanels;
        if (SP && SP.on) { const q = toS(e); if (SP.mouse(q.x, q.y)) { G.Screens.call('onHover', -1e4, -1e4); return; } }
        const p = toL(e);
        G.Screens.call('onHover', p.x, p.y);
      });
      canvas.addEventListener('pointerleave', () => { if (G.SidePanels) G.SidePanels.leave(); G.Screens.call('onHover', -1e4, -1e4); });
      // mouse wheel / trackpad: scrollable screens (map, deck viewer)
      canvas.addEventListener('wheel', (e) => {
        if (blocked()) return;
        const p = toL(e);
        const scale = G.Canvas.L ? G.Canvas.L.scale : 1;
        const dy = (e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY) / scale;
        if (G.Screens.call('onWheel', dy, p.x, p.y) !== false) e.preventDefault();
      }, { passive: false });
    },
  };
  // CSS px on the canvas (layout size)
  function toS(e) {
    G.Canvas.syncSize(); // the canvas box may have changed size without a resize event (iOS standalone app)
    const r = G.Canvas.el.getBoundingClientRect();
    // map through the displayed box -> layout size ratio, so a tap lands on what is drawn even mid-resize
    const sx = r.width > 0 ? G.Canvas.cssW / r.width : 1, sy = r.height > 0 ? G.Canvas.cssH / r.height : 1;
    return { x: (e.clientX - r.left) * sx, y: (e.clientY - r.top) * sy };
  }
  function toL(e) { const q = toS(e); return G.Layout.toLogical(G.Canvas.L, q.x, q.y); }
  function blocked() { return !I.enabled || G.Canvas.landscapeBlocked(); }
  function down(e) {
    if (blocked()) return;
    if (active) return; // single-pointer only
    e.preventDefault();
    const p = toL(e);
    // tap diagnostics (playtest 12-05 tap offset): 5 quick taps along the top edge toggle an overlay that marks where each
    // tap is mapped and shows the viewport numbers; harmless otherwise. Counted on release (diagTap): taps only.
    I.lastTap = { cx: e.clientX, cy: e.clientY, x: p.x, y: p.y };
    // pause / settings button sits above every screen (G.Pause; volume, mute, give up)
    if (G.Audio.hitButton && G.Audio.hitButton(p.x, p.y) && !(G.Pause && G.Pause.open)) {
      G.Audio.unlock();
      if (G.Pause) G.Pause.toggle(); else G.Audio.toggleMute();
      active = { id: e.pointerId, swallow: true, x0: p.x, y0: p.y, x: p.x, y: p.y, t0: performance.now() };
      return;
    }
    // visual-2 C: a press on a desktop side panel belongs to the panel (like the pause button): the screen never sees it
    const SP = G.SidePanels, q = SP && SP.on ? toS(e) : null;
    if (q && SP.hit(q.x, q.y)) {
      SP.press(q.x, q.y);
      active = { id: e.pointerId, swallow: true, side: true, x0: p.x, y0: p.y, x: p.x, y: p.y, t0: performance.now() };
      return;
    }
    I.lastInputAt = performance.now();
    active = { id: e.pointerId, x0: p.x, y0: p.y, x: p.x, y: p.y, t0: performance.now(), long: false, moved: false };
    const a = active;
    a.timer = setTimeout(() => {
      if (active !== a || a.moved) return;
      a.long = true;
      a.handled = !!G.Screens.call('onLongPress', a.x, a.y);
      if (a.handled && navigator.vibrate) { try { navigator.vibrate(12); } catch (err) { /* ignore */ } }
    }, LONG_MS);
    G.Screens.call('onDown', p.x, p.y);
  }
  function move(e) {
    if (!active || e.pointerId !== active.id || active.swallow) return;
    e.preventDefault();
    const p = toL(e);
    active.x = p.x; active.y = p.y;
    if (!active.moved && Math.hypot(p.x - active.x0, p.y - active.y0) > MOVE_TOL) { active.moved = true; clearTimeout(active.timer); }
    G.Screens.call('onMove', p.x, p.y);
  }
  // bugsweep-2 (round-1 leftover 4): only real taps count toward the diagnostics toggle: pressed in the top 15%, released
  // within DIAG_MS and DIAG_TOL of where it went down. A swipe (scrolling the map / codex from the top) or a long press
  // resets the count instead of adding to it.
  const DIAG_MS = 350, DIAG_TOL = 10;
  function diagTap(a, p) {
    const now = performance.now();
    const tap = !a.moved && !a.long && now - a.t0 < DIAG_MS && Math.hypot(p.x - a.x0, p.y - a.y0) <= DIAG_TOL;
    I._taps = (I._taps || []).filter((t) => now - t < 2000);
    // taps on a drawn button (e.g. the 画质 / 简繁 pills, the pause button) are not diagnostics taps (acceptance-visual-1 R1)
    const onBtn = a.side || (G.UI && G.UI.hit && G.UI.hit(a.x0, a.y0)) || (G.Audio.hitButton && G.Audio.hitButton(a.x0, a.y0));
    if (tap && !onBtn && a.y0 < G.Canvas.L.H * 0.15) I._taps.push(now); else I._taps = [];
    if (I._taps.length >= 5) { I._taps = []; I.diag = !I.diag; }
  }
  function up(e) {
    if (!active || e.pointerId !== active.id) return;
    e.preventDefault();
    const a = active; active = null;
    clearTimeout(a.timer);
    const p = toL(e);
    diagTap(a, p);
    if (a.swallow) return;
    I.lastInputAt = performance.now();
    G.Screens.call('onUp', p.x, p.y);
    if (a.long && a.handled) return;
    if (a.moved) G.Screens.call('onSwipe', p.x - a.x0, p.y - a.y0, a.x0, a.y0, p.x, p.y);
    else G.Screens.call('onTap', p.x, p.y);
  }
  function cancel(e) {
    if (!active || e.pointerId !== active.id) return;
    const sw = active.swallow;
    clearTimeout(active.timer); active = null; I._taps = [];
    if (sw) return;
    G.Screens.call('onUp', -1e4, -1e4);
  }
  function key(e) {
    if (e.key === 'm' || e.key === 'M') { G.Audio.toggleMute(); return; }
    G.Screens.call('onKey', e.key);
  }
  G.Input = I;
})();
