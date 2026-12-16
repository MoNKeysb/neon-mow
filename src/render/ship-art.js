// 棱兵 interceptor (grunt-ship): pre-rendered ship frames + its missile attack and the missile-hit explosion.
// 画质 高 only - on 低 (and before the frames have loaded, or if they fail) every caller falls back to what it drew before.
//   Frames: assets/ships/grunt-a0..7.webp (armed: a missile under each wingtip), grunt-e0..7.webp (rails empty),
//   256 px, the game's sprite space (the 100-box, centre 0, +y towards the player) x PAD 1.2; 8 frames loop in LOOP s
//   (roll +-4.5 deg, a float, engine flicker); baked by tools/bake-ship.js. fireball.webp: FB_N frames of FB_PX in a row.
//   G.ShipArt.sprite(def)   a sprite object in G.Model3D.sprite's shape ({ frames, n, pad, loop, box, all, ... }) plus
//                           .empty (the rail-empty frames) and .ship = true; null on 低 / not loaded / not a ship.
//                           enemy-art.js and battle.js ask it before G.Model3D.sprite (it goes first on 高, 3D fight or not).
//   G.ShipArt.rigid(def)    true when def draws as a ship now: no squash / stretch / swell (battle.js), a bank when it moves,
//                           a small recoil (not a lunge) when it fires.
//   G.ShipArt.rest(def, logical)  the icon (frame 0, the 100-box at logical px x device px) - codex / long-press / queue.
//   G.ShipArt.attackDur(def)      ATTACK_DUR for a ship (fx.js annotate: the enemyAttack beat before its playerHit), else null.
//   G.ShipArt.ready / state / load() / preload()
// G.ShipFX (driven by fx.js: update(dt) after its hit-stop, draw(g) at the end of drawWorld, clear() with FX.reset):
//   launch(e, dur, target)  the two wingtip missiles of enemy view e: they drop out sideways for POP s (unlit), then light
//                           up and accelerate along an arc, trailing smoke, onto target ({ x, y } - the player's base)
//                           so they arrive dur s after the launch (= the enemyAttack beat: the playerHit lands then).
//   impact(uid)             playerHit from that enemy: its missiles in flight arrive now (fast-forward keeps them in sync).
//   explode(x, y, R)        white flash 0.12 s + shockwave 0.2 s + fireball sequence 0.85 s (random turn) + 12 debris 0.45 s.
//   count()                 live missiles + explosions (tests).
(function () {
  const SHIPS = {
    // missiles: the wingtip missiles' centres in sprite units (frame 0, before roll / float)
    grunt: { file: 'assets/ships/grunt-', n: 8, loop: 2.4, color: '#ff3fa4', missiles: [[-39.5, -13.5], [39.5, -13.5]] },
  };
  const PAD = 1.2, ROLL = 4.5 * Math.PI / 180, FLOAT = 1.4;
  const ATTACK_DUR = 0.42, POP = 0.11;
  const FB_N = 14, FB_PX = 128, FB_LIFE = 0.85, FLASH = 0.12, WAVE = 0.2, DEBRIS = 0.45, DEBRIS_N = 12;
  const browser = typeof document !== 'undefined' && typeof Image !== 'undefined';
  const high = () => !!(G.Gfx && G.Gfx.high);
  const idOf = (def) => (typeof def === 'string' ? def : def && def.id) || null;

  // the frame-k roll / float the bake used (tools/bake-ship.js drawShip), for points on the ship (missile anchors)
  function pose(k) { const th = k / 8 * Math.PI * 2; return { roll: ROLL * Math.sin(th), fy: FLOAT * Math.sin(th + Math.PI / 2) }; }

  // the box of a frame from its pixels (alpha >= 128) in sprite units; BOX when the pixels cannot be read (file://)
  const BOX = [-46, -42, 46, 42];
  function pixelBox(c) {
    let d;
    try { d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; } catch (e) { return BOX.slice(); }
    const W = c.width, H = c.height;
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (d[(y * W + x) * 4 + 3] >= 128) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) return BOX.slice();
    const u = (v, P) => v / P * 100 * PAD - 50 * PAD;
    return [u(x0, W), u(y0, H), u(x1 + 1, W), u(y1 + 1, H)];
  }

  const S = {}; // id -> sprite object (one per ship: WeakMaps in enemy-art / battle key on it)
  let state = 'idle', fireball = null;
  function loadImg(src) {
    return new Promise((res, rej) => {
      const im = new Image();
      im.onload = () => res(im); im.onerror = () => rej(new Error('ship frame ' + src));
      im.src = src;
    });
  }
  function toCanvas(im) {
    const c = G.Canvas && G.Canvas.makeCanvas ? G.Canvas.makeCanvas(im.width, im.height) : Object.assign(document.createElement('canvas'), { width: im.width, height: im.height });
    c.getContext('2d').drawImage(im, 0, 0);
    return c;
  }
  // file:// (local test pages): a frame drawn on the board would taint the canvas (getImageData throws) - no ships there,
  // like G.Model3D's 'file' state; http(s) (Pages, the artifact) is same-origin
  const fileUrl = browser && typeof location !== 'undefined' && location.protocol === 'file:';
  if (fileUrl) state = 'file';
  let started = false; // the launch delay has passed (sprite() may then start a load: 低 -> 高 later)
  function load() {
    started = true;
    if (!browser || state !== 'idle' || !high()) return;
    state = 'loading';
    const jobs = [];
    for (const id in SHIPS) {
      const d = SHIPS[id];
      const list = (v) => Array.from({ length: d.n }, (_, i) => loadImg(d.file + v + i + '.webp'));
      jobs.push(Promise.all([Promise.all(list('a')), Promise.all(list('e'))]).then(([a, e]) => {
        const frames = a.map(toCanvas), empty = e.map(toCanvas);
        const boxes = frames.map(pixelBox);
        const all = [Math.min(...boxes.map((b) => b[0])), Math.min(...boxes.map((b) => b[1])), Math.max(...boxes.map((b) => b[2])), Math.max(...boxes.map((b) => b[3]))];
        S[id] = { id, frames, empty, n: d.n, pad: PAD, loop: d.loop, holds: [], rfStill: false, box: boxes[0], boxes, all, color: d.color, tier: 'normal', ship: true };
      }));
    }
    jobs.push(loadImg('assets/ships/fireball.webp').then((im) => { fireball = toCanvas(im); }));
    Promise.all(jobs).then(() => { state = 'ready'; }, (err) => { state = 'failed'; try { console.warn('ShipArt', err && err.message); } catch (e) { /* */ } });
  }

  const icons = new Map();
  const ShipArt = G.ShipArt = {
    SHIPS, PAD, ATTACK_DUR, POP, FB_N, FB_LIFE,
    get state() { return state; },
    get ready() { return state === 'ready'; },
    load,
    has(def) { return !!SHIPS[idOf(def)]; },
    sprite(def) {
      if (state !== 'ready' || !high()) { if (state === 'idle' && high() && started) load(); return null; }
      return S[idOf(def)] || null;
    },
    // Match the missile clock; the idle loop resumes exactly where ignition paused it.
    idleTime(e, time) { return time - (e.shipPause || 0); },
    recoil(e) {
      const t = e.shipKick;
      if (!(t > 0 && t < 0.17)) return 0;
      return 6 * (t < 0.05 ? t / 0.05 : (0.17 - t) / 0.12);
    },
    rigid(def) { return !!ShipArt.sprite(def); },
    attackDur(def) { return ShipArt.sprite(def) ? ATTACK_DUR : null; },
    rest(def, logical) {
      const s = ShipArt.sprite(def);
      if (!s) return null;
      const px = (G.Canvas && G.Canvas.px && G.Canvas.px()) || 1, dim = Math.max(4, Math.ceil(logical * px)), key = s.id + '|' + dim;
      let cv = icons.get(key);
      if (cv && cv.width) return cv;
      cv = G.Canvas.makeCanvas(dim, dim);
      const f0 = s.frames[0], cut = f0.width / PAD, o = (f0.width - cut) / 2;
      const g = cv.getContext('2d'); g.imageSmoothingQuality = 'high';
      g.drawImage(f0, o, o, cut, cut, 0, 0, dim, dim);
      icons.set(key, cv);
      return cv;
    },
    // where wingtip missile i of a ship drawn at (x, y), dw wide (the 100-box), turned rot, on frame k sits on screen
    anchor(def, i, x, y, dw, rot, k) {
      const d = SHIPS[idOf(def)]; if (!d) return { x, y };
      const m = d.missiles[i], p = pose(k || 0), a = p.roll + (rot || 0), sc = dw / 100;
      const ux = m[0], uy = m[1] + p.fy;
      return { x: x + (ux * Math.cos(a) - uy * Math.sin(a)) * sc, y: y + (ux * Math.sin(a) + uy * Math.cos(a)) * sc };
    },
    fireball: () => fireball,
    icons: () => icons.size,
  };
  if (browser) {
    // start loading LOAD_MS after launch - on 高 only (a later switch to 高 loads on the first ask): not during the
    // launch itself, where it pushed the 3D cold start (probe at ~460 ms) back by ~600 ms; the title outlasts it
    const LOAD_MS = 1500;
    if (typeof setTimeout === 'function') setTimeout(() => { if (typeof requestIdleCallback === 'function') requestIdleCallback(load, { timeout: 800 }); else load(); }, LOAD_MS);
  }

  // ---------------- missiles + explosion ----------------
  const missiles = [], booms = [], trails = [], kicks = [];
  let dot;
  function smokeDot() {
    if (dot) return dot;
    dot = G.Canvas.makeCanvas(32, 32);
    const g = dot.getContext('2d'), grad = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    grad.addColorStop(0, '#c5b4c3'); grad.addColorStop(0.4, '#b5a7b7'); grad.addColorStop(1, 'rgba(157,145,162,0)');
    g.fillStyle = grad; g.fillRect(0, 0, 32, 32);
    return dot;
  }
  const rnd = (a, b) => a + Math.random() * (b - a);
  function bez(p0, c, p1, u) { const v = 1 - u; return { x: v * v * p0.x + 2 * v * u * c.x + u * u * p1.x, y: v * v * p0.y + 2 * v * u * c.y + u * u * p1.y }; }
  function bezD(p0, c, p1, u) { return { x: 2 * (1 - u) * (c.x - p0.x) + 2 * u * (p1.x - c.x), y: 2 * (1 - u) * (c.y - p0.y) + 2 * u * (p1.y - c.y) }; }
  const FX = G.ShipFX = {
    // e: the enemy view (fx.js model); its last drawn pose is e._dr = { x, y, dw, rot, k } (battle.js); dur: seconds to
    // the hit; target { x, y, r }
    launch(e, dur, target) {
      const def = e.defObj || {}, dr = e._dr;
      if (!SHIPS[def.id] || !dr || !target) return false;
      dur = Math.max(0.12, dur || ATTACK_DUR);
      const pop = Math.min(POP, dur * 0.3);
      e.shipKick = -pop;
      kicks.push({ e, fresh: true });
      for (let i = 0; i < 2; i++) {
        const side = i ? 1 : -1, a = ShipArt.anchor(def, i, dr.x, dr.y, dr.dw, dr.rot, dr.k);
        const out = { x: a.x + side * dr.dw * 0.13, y: a.y - dr.dw * 0.05 };
        const tgt = { x: target.x + side * (target.r || 20) * 0.18, y: target.y - (target.r || 20) * 0.05 };
        const dx = tgt.x - out.x, dy = tgt.y - out.y, dist = Math.hypot(dx, dy) || 1;
        // the arc: out to its own side first, curving in onto the base
        const ctl = { x: out.x + side * Math.min(dist * 0.42, dr.dw * 1.6) + dx * 0.25, y: out.y + dy * 0.35 };
        // keep the whole flight on screen (an edge column's outer missile would arc out of view): the curve stays in the
        // hull of its three points, so clamping them is enough
        if (target.x0 != null) {
          const lo = target.x0, hi = target.x1;
          out.x = Math.max(lo, Math.min(hi, out.x)); ctl.x = Math.max(lo, Math.min(hi, ctl.x));
        }
        const trail = [];
        trails.push(trail);
        missiles.push({ trail, fresh: true, uid: e.uid, side, t: 0, dur, pop, a, out, ctl, tgt, x: a.x, y: a.y, ang: Math.PI / 2, puffT: 0, len: Math.max(6, dr.dw * 0.2), lead: !i, done: false, R: (target.r || 20) });
      }
      return true;
    },
    // the hit lands now: its missiles arrive and explode on this frame (not on the next update - a hit-stop would delay it)
    impact(uid) {
      for (let i = missiles.length - 1; i >= 0; i--) {
        const m = missiles[i];
        if (m.done || (uid != null && m.uid !== uid)) continue;
        m.trail.done = m.done = true; m.t = m.dur; m.x = m.tgt.x; m.y = m.tgt.y;
        if (m.lead) FX.explode(m.tgt.x - m.side * m.R * 0.18, m.tgt.y + m.R * 0.05, m.R * 1.25);
        missiles.splice(i, 1);
      }
    },
    explode(x, y, R) {
      // All ship missiles converge on the same player base. Replace, never stack.
      const rapid = booms.length > 0 && booms[0].t < 0.30;
      booms.length = 0;
      const deb = [];
      for (let i = 0; !rapid && i < DEBRIS_N; i++) {
        const a = (i / DEBRIS_N) * Math.PI * 2 + rnd(-0.25, 0.25), sp = R * rnd(3.2, 7.5);
        deb.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - R * 1.2, len: R * rnd(0.12, 0.26), hot: Math.random() < 0.5 });
      }
      booms.push({ rapid, x, y, R, t: 0, rot: Math.random() * Math.PI * 2, flip: Math.random() < 0.5 ? -1 : 1, deb });
    },
    update(dt) {
      for (let i = kicks.length - 1; i >= 0; i--) {
        const k = kicks[i], e = k.e;
        if (k.fresh) { k.fresh = false; continue; }
        const before = Math.max(0, e.shipKick);
        e.shipKick = Math.min(0.17, e.shipKick + dt);
        e.shipPause = (e.shipPause || 0) + Math.max(0, e.shipKick - before);
        if (e.shipKick >= 0.17) kicks.splice(i, 1);
      }
      for (let i = trails.length - 1; i >= 0; i--) {
        const trail = trails[i];
        for (const p of trail) p.t += dt;
        while (trail.length && trail[0].t >= 0.14) trail.shift();
        if (trail.done && !trail.length) trails.splice(i, 1);
      }
      for (let i = missiles.length - 1; i >= 0; i--) {
        const m = missiles[i];
        // launched during this frame's event pass: its clock starts now (the beat it must fill was measured from here)
        if (m.fresh) { m.fresh = false; continue; }
        m.t += dt;
        let px = m.x, py = m.y;
        if (m.t < m.pop) {
          // drop out sideways, unlit, a slight tumble
          const u = m.t / m.pop, k = 1 - (1 - u) * (1 - u);
          m.x = m.a.x + (m.out.x - m.a.x) * k; m.y = m.a.y + (m.out.y - m.a.y) * k;
          m.ang = Math.PI / 2 + m.side * 0.25 * u;
        } else {
          const u = Math.min(1, (m.t - m.pop) / Math.max(0.01, m.dur - m.pop)), w = u * u * (0.35 + 0.65 * u); // accelerates
          const q = Math.min(1, w + 0.0001), p = bez(m.out, m.ctl, m.tgt, q), d = bezD(m.out, m.ctl, m.tgt, q);
          m.x = p.x; m.y = p.y; m.ang = Math.atan2(d.y, d.x);
          // smoke: puffs dropped behind the motor while lit
          m.puffT -= dt;
          const sp = Math.hypot(m.x - px, m.y - py);
          if (m.puffT <= 0 || sp > m.len * 0.6) {
            m.puffT = 0.012;
            const steps = Math.max(1, Math.min(4, Math.round(sp / (m.len * 0.35))));
            for (let s = 0; s < steps; s++) {
              const f = (s + 1) / steps, tx = px + (m.x - px) * f - Math.cos(m.ang) * m.len * 0.5, ty = py + (m.y - py) * f - Math.sin(m.ang) * m.len * 0.5;
              if (m.trail.length === 8) m.trail.shift();
              m.trail.push({ x: tx, y: ty, t: 0 });
            }
          }
        }
        if (m.t >= m.dur && !m.done) {
          m.trail.done = m.done = true;
          if (m.lead) FX.explode(m.tgt.x - m.side * m.R * 0.18, m.tgt.y + m.R * 0.05, m.R * 1.25);
          missiles.splice(i, 1);
        }
      }
      for (let i = booms.length - 1; i >= 0; i--) {
        const b = booms[i]; b.t += dt;
        for (const d of b.deb) { d.x += d.vx * dt; d.y += d.vy * dt; d.vx *= Math.max(0, 1 - dt * 2.2); d.vy = d.vy * Math.max(0, 1 - dt * 2.2) + b.R * 9 * dt; }
        if (b.t >= Math.max(FB_LIFE, FLASH, WAVE, DEBRIS) + 0.05) booms.splice(i, 1);
      }
    },
    draw(g) {
      if (!missiles.length && !booms.length && !trails.length) return;
      if (!high()) { FX.clear(); return; } // switched to 低 mid-flight
      const rf = !!(G.FX && G.FX.reduceFlash), glow = (c) => G.Canvas.glow(c);
      g.save();
      g.globalCompositeOperation = 'source-over';
      for (const trail of trails) for (const p of trail) {
        const k = p.t / 0.14, d = 4 + 5 * k;
        g.globalAlpha = 0.24 * (1 - k);
        g.drawImage(smokeDot(), p.x - d / 2, p.y - d / 2, d, d);
      }
      // missiles
      for (const m of missiles) {
        const lit = m.t >= m.pop;
        g.save(); g.translate(m.x, m.y); g.rotate(m.ang);
        const L = m.len, W = Math.max(1.6, L * 0.17);
        if (lit) {
          g.globalCompositeOperation = 'lighter';
          const fl = rf ? 1 : 0.8 + 0.4 * Math.random(); // 减少闪光: a steady flame
          g.globalAlpha = 0.9; g.drawImage(glow('#ff9a4a'), -L * 0.5 - L * 0.9 * fl, -L * 0.45, L * 1.2 * fl, L * 0.9);
          g.globalAlpha = 1; g.fillStyle = '#fff4d0';
          g.beginPath(); g.moveTo(-L * 0.5, -W * 0.45); g.lineTo(-L * (0.5 + 0.55 * fl), 0); g.lineTo(-L * 0.5, W * 0.45); g.closePath(); g.fill();
          g.globalAlpha = 0.7; g.drawImage(glow('#ff3fa4'), -L * 0.45, -L * 0.45, L * 0.9, L * 0.9);
          g.globalCompositeOperation = 'source-over';
        }
        g.globalAlpha = 1;
        g.fillStyle = '#4a2048'; // tail fins
        g.beginPath(); g.moveTo(-L * 0.5, -W * 1.15); g.lineTo(-L * 0.28, -W * 0.5); g.lineTo(-L * 0.28, W * 0.5); g.lineTo(-L * 0.5, W * 1.15); g.closePath(); g.fill();
        g.fillStyle = '#efe6f2'; g.fillRect(-L * 0.5, -W / 2, L * 0.82, W);
        g.fillStyle = '#ff3fa4'; g.beginPath(); g.moveTo(L * 0.32, -W / 2); g.lineTo(L * 0.5, 0); g.lineTo(L * 0.32, W / 2); g.closePath(); g.fill();
        g.restore();
      }
      // explosions
      for (const b of booms) {
        const t = b.t, R = b.R;
        // fireball sequence (source-over: its smoke darkens), turned by b.rot
        if (!b.rapid && fireball && t < FB_LIFE) {
          const first = rf ? 6 : 0, u = first + t / FB_LIFE * (FB_N - 1 - first), k = Math.min(FB_N - 1, Math.floor(u)), f = u - k, S2 = R * 2.9;
          g.save(); g.translate(b.x, b.y); g.rotate(b.rot + b.flip * t * 0.6); g.scale(b.flip, 1);
          g.globalCompositeOperation = 'source-over';
          g.globalAlpha = 1; g.drawImage(fireball, k * FB_PX, 0, FB_PX, FB_PX, -S2 / 2, -S2 / 2, S2, S2);
          if (f > 0.02 && k + 1 < FB_N) { g.globalAlpha = f; g.drawImage(fireball, (k + 1) * FB_PX, 0, FB_PX, FB_PX, -S2 / 2, -S2 / 2, S2, S2); }
          g.restore();
        }
        g.globalCompositeOperation = 'lighter';
        // debris: hot streaks flying out under gravity
        if (!rf && t < DEBRIS) {
          const k = t / DEBRIS;
          g.lineCap = 'round';
          for (const d of b.deb) {
            const sp = Math.hypot(d.vx, d.vy) || 1;
            g.globalAlpha = (1 - k) * 0.95; g.strokeStyle = d.hot ? '#fff0b0' : '#ff8a3a'; g.lineWidth = Math.max(1, R * 0.06 * (1 - k * 0.5));
            g.beginPath(); g.moveTo(d.x, d.y); g.lineTo(d.x - d.vx / sp * d.len, d.y - d.vy / sp * d.len); g.stroke();
          }
        }
        // shockwave ring
        if (t < WAVE) {
          const k = t / WAVE, r = R * (0.35 + 1.35 * (1 - (1 - k) * (1 - k)));
          g.globalAlpha = (1 - k) * (rf ? 0.2 : 0.85); g.strokeStyle = '#ffe0c0'; g.lineWidth = Math.max(1, R * 0.12 * (1 - k));
          g.beginPath(); g.arc(b.x, b.y, r, 0, Math.PI * 2); g.stroke();
        }
        // Single impact light, including the base response.
        if (!b.rapid && t < FLASH) {
          const k = t / FLASH, r = R * (1.2 + 0.6 * k);
          g.globalAlpha = (1 - k) * (rf ? 0.2 : 1); g.drawImage(glow(rf ? '#ffb779' : '#ffffff'), b.x - r, b.y - r, r * 2, r * 2);
        }
      }
      g.restore();
    },
    clear() { missiles.length = 0; booms.length = 0; trails.length = 0; for (const k of kicks) k.e.shipKick = 0; kicks.length = 0; },
    count() { return missiles.length + booms.length; },
    _state: () => ({ missiles: missiles.map((m) => ({ t: m.t, dur: m.dur, pop: m.pop, x: m.x, y: m.y, lit: m.t >= m.pop })), booms: booms.map((b) => ({ t: b.t, x: b.x, y: b.y, R: b.R })), puffs: trails.reduce((n, t) => n + t.length, 0) }),
  };
})();
