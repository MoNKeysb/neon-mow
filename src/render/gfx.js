// visual-1 画质 setting (render only - never read by src/core, src/engine or src/data, no RULES_VERSION change).
//   'high' (高): the visual-1 look - layered 2.5D enemy / unit / base art (G.EnemyArt and its sprite cache), contact
//                shadows, hover, the animated board, ground shockwaves, flares, debris, school kill signatures, the boss
//                entrance, the slam combo pop.
//   'low'  (低): the m5c look as it was before visual-1 - the geometric enemy sprites, the ring base, the triangle
//                units, the plain board, the old hit / kill / blast effects; G.EnemyArt is not touched (no art cache).
//                Doubles as the performance option.
// The draw-order fixes (hp bars / status overlays above every sprite, the aim preview above the enemies) hold in both.
// Stored as localStorage 'neon-settings-v1'.gfx = 'high' | 'low' (next to lang / reduceFlash, so export / import carry
// it). Default 高; with nothing saved, a device that reports <= 2 GB memory or <= 2 cores starts on 低 (not saved, so
// it follows the device until the player picks one). Switching takes effect on the next frame, mid-battle included.
//   G.Gfx.high            true = 高
//   G.Gfx.mode            'high' | 'low'
//   G.Gfx.source          'saved' | 'device' | 'default' | 'user'
//   G.Gfx.set(mode, opts) switch (opts.noSave: do not write the setting)
//   G.Gfx.toggle()
//   G.Gfx.art()           G.EnemyArt in 高, null in 低 (the render code asks this instead of G.EnemyArt)
//   G.Gfx.load()          re-read the saved setting (on launch and after a save import)
(function () {
  const SETTINGS_KEY = 'neon-settings-v1';
  function saved() {
    try { const st = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null'); return st && (st.gfx === 'high' || st.gfx === 'low') ? st.gfx : null; } catch (e) { return null; }
  }
  function weakDevice() {
    try {
      const n = typeof navigator !== 'undefined' ? navigator : {};
      return (n.deviceMemory > 0 && n.deviceMemory <= 2) || (n.hardwareConcurrency > 0 && n.hardwareConcurrency <= 2);
    } catch (e) { return false; }
  }
  const Gfx = G.Gfx = {
    mode: 'high', high: true, source: 'default',
    art() { return Gfx.high ? G.EnemyArt || null : null; },
    set(mode, opts) {
      mode = mode === 'low' ? 'low' : 'high';
      const was = Gfx.mode;
      Gfx.mode = mode; Gfx.high = mode === 'high';
      if (!(opts && opts.noSave)) {
        Gfx.source = 'user';
        try {
          let st = {};
          try { st = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {}; } catch (e) { st = {}; }
          st.gfx = mode;
          localStorage.setItem(SETTINGS_KEY, JSON.stringify(st));
        } catch (e) { /* storage blocked: the switch still holds for this session */ }
      }
      // 低 frees the art cache at once (it is rebuilt lazily when 高 comes back)
      if (was !== mode && mode === 'low' && G.EnemyArt && G.EnemyArt.purge) G.EnemyArt.purge();
      // 3D enemies: 低 frees every baked 3D frame and the WebGL renderer at once (G.Model3D.bytes() = 0 within the frame)
      if (was !== mode && mode === 'low' && G.Model3D && G.Model3D.purge) G.Model3D.purge();
      // 低 -> 高: the 3D controller re-arms (on 低 it polls nothing)
      if (was !== mode && mode === 'high' && G.Model3D && G.Model3D.wake) G.Model3D.wake();
      // 3D 阶段 1: 高 draws the perspective board, 低 the flat one (G.Layout.camFor) - a new layout for the new camera
      if (was !== mode && G.Canvas && G.Canvas.el) G.Canvas.resize();
      return mode;
    },
    toggle() { return Gfx.set(Gfx.high ? 'low' : 'high'); },
    load() {
      const s = saved();
      if (s) { Gfx.set(s, { noSave: true }); Gfx.source = 'saved'; }
      else if (weakDevice()) { Gfx.set('low', { noSave: true }); Gfx.source = 'device'; }
      else { Gfx.set('high', { noSave: true }); Gfx.source = 'default'; }
      return Gfx.mode;
    },
  };
  Gfx.load();
})();
