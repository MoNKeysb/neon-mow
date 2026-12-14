// visual-1: enemy / unit / player-base art. Every design is a stack of layers drawn in a 100x100 box (centre 0,0,
// +y = towards the player). Each layer is rendered ONCE per (design, logical size, device px) into an offscreen canvas
// (shadowBlur only happens there), then blitted every frame with a cheap motion (offset / rotation / alpha).
// Glowing cores are the shared radial glow sprite drawn with 'lighter'. Per-frame cost per enemy: 2-5 drawImage.
// Colours come from the data (def.color), so a recolour in src/data carries over.
(function () {
  const C = () => G.Canvas;
  const rgba = (h, a) => G.Colors.rgba(h, a);
  const cache = {};
  let SHADOW = null;
  G.Canvas.onResize(() => { for (const k in cache) delete cache[k]; bytes = 0; t3clear(); });
  // 3D enemies (integration commit 4): in a fight G.Model3D decided '3d', draw / tint / dissolve / materialize / prewarm
  // use the baked sprite (G.Model3D.sprite(def): frames of px x px spanning the 100-box x PAD, 1 still or 8 looping)
  // and build no 2D layer; rest() (icons) stays 2D. The tints of a sprite are made from its frame 0, carry __pad (the
  // sprite's PAD) and live in T3 (per sprite, outside the 2D cache and its budget; sized at most the frame's px).
  // t3Bytes counts them (tintBytes(): part of the 2D + 3D <= 64 MiB check); a sprite whose frames G.Model3D released
  // (0 x 0) takes its tints with it at the next tint3 / frame() / tintBytes().
  // blit(g, cv, cx, cy, w, h) draws any of them centred, w x h scaled by cv.__pad (a 2D canvas: the old drawImage).
  let T3 = new Map(), t3Bytes = 0;
  const cvBytes = (cv) => (cv ? (cv.width || 0) * (cv.height || 0) * 4 : 0);
  function t3clear() { T3 = new Map(); t3Bytes = 0; }
  function t3prune() {
    for (const [s, m] of T3) {
      const f0 = s.frames && s.frames[0];
      if (f0 && f0.width) continue;
      for (const cv of m.values()) t3Bytes -= cvBytes(cv);
      T3.delete(s);
    }
  }
  function spr(def) {
    if (!def) return null;
    // grunt-ship: the pre-rendered ship frames go first on 画质 高 (3D fight or not); null -> the 3D / 2D art as before
    const SA = G.ShipArt, ss = SA && SA.sprite ? SA.sprite(def) : null;
    if (ss) return ss;
    const M = G.Model3D;
    if (!M || typeof M.sprite !== 'function') return null;
    const s = M.sprite(def);
    return s && s.frames && s.frames.length && s.frames[0] && s.frames[0].width ? s : null;
  }
  const padOf = (s) => s.pad || 1.2;
  function tint3(s, logical, color) {
    let m = T3.get(s);
    if (!m) { t3prune(); T3.set(s, (m = new Map())); }
    const f0 = s.frames[0], dim = Math.max(4, Math.min(f0.width, Math.ceil(logical * padOf(s) * C().px()))), key = dim + '|' + color;
    let cv = m.get(key);
    if (cv && cv.width) return cv;
    cv = C().makeCanvas(dim, dim);
    const g = cv.getContext('2d');
    g.drawImage(f0, 0, 0, dim, dim);
    g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, dim, dim);
    cv.__pad = padOf(s);
    t3Bytes += cvBytes(cv) - cvBytes(m.get(key));
    m.set(key, cv);
    return cv;
  }
  // the frame of an animated sprite at time t: 8 frames, one loop in s.loop s (holds keep their slot), phase-shifted
  // by the seed; frozen -> frame 0; 减少闪光 -> frame 0 for the two whose loop pulses brightness (s.rfStill), plain
  // steps for the others.
  // Returns [k, f]: frame k, and f (0..1) of the cross-fade to frame k + 1 (Q1 A: adjacent frames cross-fade)
  function frameAt(s, o) {
    const n = s.frames.length, rf = !!(G.FX && G.FX.reduceFlash);
    if (n < 2 || o.frozen || (s.rfStill && rf)) return [0, 0];
    const loop = s.loop || 2.4, ph = ((o.seed || 0) * 0.6180339887) % 1;
    let u = ((o.t || 0) / loop + ph) * n;
    u = ((u % n) + n) % n;
    const k = Math.floor(u) % n;
    // 减少闪光: no cross-fade (k drawn full with k + 1 rising over it brightens the glow towards the switch: a 3 Hz pulse)
    return [k, rf ? 0 : u - Math.floor(u)];
  }
  function draw3D(g, s, x, y, dw, o) {
    const a0 = o.alpha == null ? 1 : o.alpha, w = dw * padOf(s), [k, f] = frameAt(s, o);
    g.save();
    g.translate(x, y); if (o.rot) g.rotate(o.rot); g.scale(o.sx || 1, o.sy || 1);
    g.globalAlpha = a0;
    // grunt-ship: o.empty -> the rail-empty frames (its missiles are in flight)
    const fr = o.empty && s.empty ? s.empty : s.frames;
    g.drawImage(fr[k], -w / 2, -w / 2, w, w);
    if (f > 0.004) { g.globalAlpha = a0 * f; g.drawImage(fr[(k + 1) % fr.length], -w / 2, -w / 2, w, w); }
    g.restore();
  }
  // death (dissolve) and spawn (materialize) of a sprite: the 2D motions on frame 0 and its tints, the square dw x PAD
  function dissolve3D(g, s, x, y, dw, logical, k, seed, c) {
    const cv = s.frames[0], wh = tint3(s, logical, light(c, 0.55)), D = dw * padOf(s);
    const n = 6, sh = cv.height / n;
    g.save(); g.translate(x, y);
    g.globalAlpha = Math.max(0, 1 - k * 1.25);
    for (let i = 0; i < n; i++) {
      const h = Math.sin((i + 1) * 91.7 + (seed || 0) * 13.1); const off = h * k * D * 0.45;
      g.drawImage(cv, 0, i * sh, cv.width, sh, -D / 2 + off, -D / 2 + i * D / n, D, D / n + 0.5);
    }
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = Math.max(0, 1 - k * 1.8) * 0.7;
    const ww = D * (1 + k * 0.35); g.drawImage(wh, -ww / 2, -ww / 2, ww, ww);
    g.globalCompositeOperation = 'source-over';
    g.restore();
  }
  function materialize3D(g, s, x, y, dw, logical, k, c) {
    const cv = s.frames[0], ho = tint3(s, logical, light(c, 0.35)), D = dw * padOf(s);
    const kk = Math.max(0.001, Math.min(1, k * 1.15)), cw = cv.width, ch = cv.height, top = -D / 2, ey = top + D * kk;
    g.save(); g.translate(x, y);
    g.globalAlpha = 0.75 + 0.25 * k;
    g.drawImage(cv, 0, 0, cw, ch * kk, -D / 2, top, D, D * kk);
    g.globalCompositeOperation = 'lighter';
    if (kk < 1) { g.globalAlpha = 0.28; g.drawImage(ho, 0, ho.height * kk, ho.width, ho.height * (1 - kk), -D / 2, ey, D, D * (1 - kk)); }
    const la = Math.max(0, 1 - Math.max(0, kk - 0.85) / 0.15);
    if (la > 0) {
      g.globalAlpha = 0.85 * la; g.drawImage(C().glow(c), -dw * 0.62, ey - dw * 0.07, dw * 1.24, dw * 0.14);
      g.fillStyle = light(c, 0.7); g.globalAlpha = 0.9 * la; g.fillRect(-dw * 0.46, ey - 0.75, dw * 0.92, 1.5);
    }
    g.globalCompositeOperation = 'source-over';
    g.restore();
  }
  // acceptance suggestion 3: the cache is bounded. Every entry remembers the frame it was last used (A.frame() ticks
  // once per drawn board); past BUDGET bytes the least recently used entries that have not been drawn for 2 s go, and
  // every 5 s anything unused for 30 s goes (the previous combat's enemies). Internal layers / tints are also shrunk to
  // 0x0 so iOS frees the backing store at once; the '#rest' icons may be held by UI code, so they are only dropped.
  const BUDGET = 32 * 1024 * 1024;
  let bytes = 0, useT = 0, COLLECT = null; // COLLECT: the keys made inside scratchIn (a Set) or null
  function drop(k) { const cv = cache[k]; bytes -= cv.__b || 0; delete cache[k]; if (k.indexOf('#rest') < 0) { cv.width = 0; cv.height = 0; } }
  function evict(force) {
    const ks = Object.keys(cache).filter((k) => useT - (cache[k].__u || 0) > (force ? 1800 : 120));
    if (!force) ks.sort((a, b) => (cache[a].__u || 0) - (cache[b].__u || 0));
    for (const k of ks) { if (!force && bytes <= BUDGET * 0.75) break; drop(k); }
  }
  const TAU = Math.PI * 2;
  const THEME_GLOW = (c) => G.Theme.enemyGlow(c);

  // ---------- colour + path helpers (100-unit space) ----------
  function mix(hex, to, k) {
    const a = parseInt(hex.slice(1), 16), b = parseInt(to.slice(1), 16);
    const ch = (s) => Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k);
    return '#' + ((1 << 24) + (ch(16) << 16) + (ch(8) << 8) + ch(0)).toString(16).slice(1);
  }
  const light = (c, k) => mix(c, '#ffffff', k == null ? 0.55 : k);
  function poly(g, pts) { g.beginPath(); for (let i = 0; i < pts.length; i++) g[i ? 'lineTo' : 'moveTo'](pts[i][0], pts[i][1]); g.closePath(); }
  function ngon(n, r, rot, cx, cy) { const o = []; for (let i = 0; i < n; i++) { const a = (rot || 0) + i * TAU / n; o.push([(cx || 0) + Math.cos(a) * r, (cy || 0) + Math.sin(a) * r]); } return o; }
  function starPts(n, r1, r2, rot) { const o = []; for (let i = 0; i < n * 2; i++) { const a = (rot || 0) + i * Math.PI / n, r = i % 2 ? r2 : r1; o.push([Math.cos(a) * r, Math.sin(a) * r]); } return o; }
  // dark body fill: colour-tinted centre fading to near black (hides the grid behind, makes the neon lines pop)
  function body(g, c, r, cx, cy, a) {
    const gr = g.createRadialGradient(cx || 0, (cy || 0) - r * 0.25, r * 0.05, cx || 0, cy || 0, r);
    gr.addColorStop(0, rgba(c, 0.5 * (a || 1))); gr.addColorStop(0.55, 'rgba(22,8,40,0.92)'); gr.addColorStop(1, 'rgba(8,3,18,0.95)');
    gr.__b = { r, cx: cx || 0, cy: cy || 0 }; // visual-1 2.5D: neon() lights this solid part (see shade)
    return gr;
  }
  // visual-1 2.5D: baked volumetric lighting of a solid part (the current path), key light from the top-left.
  // Runs once per cached layer canvas. Only the dark body is lit; the neon stroke drawn after it stays emissive.
  let LIT = true; // false while a spinning layer is baked (its light would rotate with it)
  function shade(g, c, b, lw) {
    const r = b.r, cx = b.cx, cy = b.cy, x0 = cx - r * 0.85, y0 = cy - r * 0.85, x1 = cx + r * 0.85, y1 = cy + r * 0.85;
    g.save(); g.clip();
    // form shading: lit top-left half, core shadow bottom-right
    const lg = g.createLinearGradient(x0, y0, x1, y1);
    lg.addColorStop(0, rgba(light(c, 0.35), 0.62)); lg.addColorStop(0.4, rgba(c, 0.12)); lg.addColorStop(0.6, 'rgba(0,0,0,0)'); lg.addColorStop(1, 'rgba(0,0,0,0.6)');
    g.fillStyle = lg; g.fillRect(cx - r * 1.4, cy - r * 1.4, r * 2.8, r * 2.8);
    // bevel: an inner band along the outline, bright on the edges facing the light, dark on the far ones
    const bg = g.createLinearGradient(x0, y0, x1, y1);
    bg.addColorStop(0, 'rgba(255,255,255,0.6)'); bg.addColorStop(0.45, rgba(c, 0.18)); bg.addColorStop(1, 'rgba(0,0,0,0.62)');
    g.strokeStyle = bg; g.lineWidth = lw * 2 + 6; g.stroke();
    // rim light: the neon bouncing back into the shadow side
    const rg = g.createLinearGradient(x0, y0, x1, y1);
    rg.addColorStop(0, rgba(c, 0)); rg.addColorStop(0.6, rgba(c, 0)); rg.addColorStop(1, rgba(light(c, 0.2), 0.6));
    g.strokeStyle = rg; g.lineWidth = lw + 2.5; g.stroke();
    // specular hot spot
    const sx = cx - r * 0.38, sy = cy - r * 0.44, sr = r * 0.34;
    const sg = g.createRadialGradient(sx, sy, 0, sx, sy, sr);
    sg.addColorStop(0, 'rgba(255,255,255,0.8)'); sg.addColorStop(0.35, 'rgba(255,255,255,0.22)'); sg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = sg; g.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
    g.restore();
  }
  // neon stroke of the current path: soft glow pass, coloured line, thin white-hot centre line
  function neon(g, k, c, lw, fill, blur, hot) {
    if (fill) { g.fillStyle = fill; g.fill(); if (fill.__b && LIT) shade(g, c, fill.__b, lw); }
    g.shadowColor = c; g.shadowBlur = (blur == null ? 9 : blur) * k;
    g.strokeStyle = c; g.lineWidth = lw; g.stroke();
    g.shadowBlur = 0;
    if (hot !== false) { g.strokeStyle = rgba(light(c, 0.75), 0.85); g.lineWidth = Math.max(0.8, lw * 0.32); g.stroke(); }
  }
  function line(g, k, c, lw, pts, blur) { g.beginPath(); g.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i][0], pts[i][1]); neon(g, k, c, lw, null, blur == null ? 5 : blur, false); }
  function dot(g, k, x, y, r, c, blur) { g.beginPath(); g.arc(x, y, r, 0, TAU); g.shadowColor = c; g.shadowBlur = (blur == null ? 8 : blur) * k; g.fillStyle = c; g.fill(); g.shadowBlur = 0; g.fillStyle = rgba('#ffffff', 0.85); g.beginPath(); g.arc(x - r * 0.25, y - r * 0.25, r * 0.45, 0, TAU); g.fill(); }
  function facet(g, pts, c, a) { poly(g, pts); g.fillStyle = rgba(c, a); g.fill(); }
  const hexP = (r, cx, cy) => ngon(6, r, Math.PI / 6, cx, cy);   // pointy top
  const hexF = (r, cx, cy) => ngon(6, r, 0, cx, cy);             // flat top
  function honey(g, k, c, cx, cy, r, filled) {
    const pts = [[0, 0]]; for (let i = 0; i < 6; i++) pts.push([Math.cos(i * TAU / 6 + Math.PI / 6) * r * 1.75, Math.sin(i * TAU / 6 + Math.PI / 6) * r * 1.75]);
    pts.forEach((p, i) => {
      poly(g, hexF(r * 0.92, cx + p[0], cy + p[1]));
      const f = filled && filled.indexOf(i) >= 0;
      g.fillStyle = f ? rgba(light(c, 0.3), 0.55) : 'rgba(10,4,20,0.6)'; g.fill();
      g.strokeStyle = rgba(c, f ? 0.95 : 0.6); g.lineWidth = 1.4; g.stroke();
    });
  }
  // motions: [dx, dy, rot, alpha, scale]
  const spin = (w, off) => { const f = (t, s) => [0, 0, t * w + (off || 0) + s, 1]; f.spins = true; return f; };
  const sway = (amp, w) => (t, s) => [0, 0, Math.sin(t * w + s) * amp, 1];

  // ---------- designs ----------
  // layers: [{ draw(g,k,c), mo(t,seed) }]; cores: pulsing glows [{x,y,r,c?,rate,ph,a}]; fx(g,t,seed,o): cheap per-frame extras
  const D = {};

  // 光点: swarm orb - bright nucleus, broken orbit ring with three satellites
  D.mote = {
    layers: [
      { draw(g, k, c) { g.beginPath(); g.arc(0, 0, 19, 0, TAU); neon(g, k, c, 3, body(g, c, 19)); g.beginPath(); g.arc(0, 0, 8, 0, TAU); g.fillStyle = light(c, 0.6); g.shadowColor = c; g.shadowBlur = 10 * k; g.fill(); g.shadowBlur = 0; } },
      { draw(g, k, c) { for (let i = 0; i < 3; i++) { const a = i * TAU / 3; g.beginPath(); g.arc(0, 0, 27, a + 0.35, a + 1.6); neon(g, k, c, 2.6, null, 6, false); dot(g, k, Math.cos(a - 0.2) * 27, Math.sin(a - 0.2) * 27, 3, light(c, 0.4), 6); } }, mo: spin(1.4) },
    ],
    cores: [{ x: 0, y: 0, r: 22, rate: 4, a: 0.55 }],
  };
  // 迅影: notched arrowhead diving at the player, with afterimages trailing behind (it moves 2 rows a turn)
  const dartPts = [[0, 33], [27, -15], [9, -5], [0, -21], [-9, -5], [-27, -15]];
  D.dart = {
    layers: [
      { draw(g, k, c) { poly(g, dartPts); neon(g, k, c, 2, null, 4, false); }, mo: (t, s) => [Math.sin(t * 23 + s) * 1.2, -13, 0, 0.22] },
      { draw(g, k, c) { poly(g, dartPts); neon(g, k, c, 2, null, 4, false); }, mo: (t, s) => [Math.sin(t * 19 + s) * 1.2, -7, 0, 0.42] },
      { draw(g, k, c) {
        poly(g, dartPts); neon(g, k, c, 3.2, body(g, c, 30, 0, 4));
        facet(g, [[0, 33], [9, -5], [0, -21]], light(c, 0.3), 0.28); facet(g, [[0, 33], [27, -15], [9, -5]], c, 0.16);
        line(g, k, light(c, 0.7), 2.6, [[0, -10], [0, 20]], 7);
        line(g, k, c, 1.6, [[-13, -7], [-4, 9]], 3); line(g, k, c, 1.6, [[13, -7], [4, 9]], 3);
      } },
    ],
    cores: [{ x: 0, y: 6, r: 16, rate: 7, a: 0.5 }],
  };
  // 棱兵: faceted gem infantry with a visor slit and shoulder spikes
  D.grunt = {
    layers: [
      { draw(g, k, c) {
        const v = [[0, -33], [25, 0], [0, 33], [-25, 0]];
        poly(g, [[25, 0], [34, -5], [30, 4]]); neon(g, k, c, 2, rgba(c, 0.5), 5, false);
        poly(g, [[-25, 0], [-34, -5], [-30, 4]]); neon(g, k, c, 2, rgba(c, 0.5), 5, false);
        poly(g, v); neon(g, k, c, 3.2, body(g, c, 32));
        facet(g, [[0, -33], [-25, 0], [0, 0]], light(c, 0.4), 0.32); facet(g, [[0, -33], [25, 0], [0, 0]], c, 0.2);
        facet(g, [[0, 33], [25, 0], [0, 0]], c, 0.08); facet(g, [[0, 33], [-25, 0], [0, 0]], c, 0.16);
        g.strokeStyle = rgba(light(c, 0.5), 0.5); g.lineWidth = 1; g.beginPath(); g.moveTo(0, -33); g.lineTo(0, 33); g.moveTo(-25, 0); g.lineTo(25, 0); g.stroke();
        poly(g, [[-13, -5], [13, -5], [10, 3], [-10, 3]]); g.fillStyle = 'rgba(6,2,14,0.95)'; g.fill();
        line(g, k, '#ffffff', 2.4, [[-9, -1], [9, -1]], 9);
      } },
    ],
    cores: [{ x: 0, y: -1, r: 15, rate: 3, a: 0.6 }],
  };
  // 盾卫: block body behind a curved tower shield (facing the player), rivets
  D.bulwark = {
    layers: [
      { draw(g, k, c) {
        const s = 23, ch = 7;
        poly(g, [[-s + ch, -s - 6], [s - ch, -s - 6], [s, -s + ch - 6], [s, s - 8], [-s, s - 8], [-s, -s + ch - 6]]); neon(g, k, c, 3, body(g, c, 28, 0, -6));
        poly(g, [[-10, -22], [10, -22], [10, -8], [-10, -8]]); neon(g, k, c, 1.6, rgba(c, 0.25), 4, false);
        line(g, k, '#ffffff', 2.2, [[-6, -15], [-1, -15]], 6); line(g, k, '#ffffff', 2.2, [[1, -15], [6, -15]], 6);
        g.beginPath(); g.moveTo(-31, 4); g.quadraticCurveTo(0, -4, 31, 4); g.lineTo(28, 22); g.quadraticCurveTo(0, 38, -28, 22); g.closePath();
        const sg = g.createLinearGradient(0, -2, 0, 34); sg.addColorStop(0, rgba(light(c, 0.35), 0.75)); sg.addColorStop(1, rgba(c, 0.35));
        neon(g, k, light(c, 0.25), 3.2, sg, 10);
        g.beginPath(); g.moveTo(-22, 12); g.quadraticCurveTo(0, 6, 22, 12); g.strokeStyle = rgba('#ffffff', 0.55); g.lineWidth = 1.4; g.stroke();
        for (const x of [-18, 0, 18]) dot(g, k, x, x ? 21 : 26, 2.1, '#ffffff', 4);
      } },
    ],
    cores: [{ x: 0, y: -15, r: 13, rate: 2.5, a: 0.5 }, { x: 0, y: 18, r: 24, rate: 2.5, ph: 1, a: 0.3 }],
  };
  // 裂变体: a hex cracked down the middle; the two halves breathe apart (it splits when it dies)
  const fault = [[0, -31], [5, -14], [-4, 0], [5, 14], [0, 31]];
  const hx = hexP(31);
  D.splitter = {
    layers: [
      { draw(g, k, c) { g.beginPath(); g.moveTo(0, -31); g.lineTo(5, -14); g.lineTo(-4, 0); g.lineTo(5, 14); g.lineTo(0, 31); g.shadowColor = '#ffffff'; g.shadowBlur = 10 * k; g.strokeStyle = rgba(light(c, 0.8), 0.9); g.lineWidth = 3; g.stroke(); g.shadowBlur = 0; } },
      { draw(g, k, c) { poly(g, [hx[4], hx[3], hx[2], hx[1], [5, 14], [-4, 0], [5, -14]]); neon(g, k, c, 3, body(g, c, 30, -12, 0)); facet(g, [[0, -31], hx[3], [-4, 0]], light(c, 0.3), 0.2); poly(g, hexP(5.5, -13, 0)); neon(g, k, light(c, 0.5), 1.8, rgba(light(c, 0.6), 0.9), 8, false); }, mo: (t, s) => [-(1.2 + Math.sin(t * 2.6 + s) * 1.4), 0, 0, 1] },
      { draw(g, k, c) { poly(g, fault.concat([hx[0], hx[5]])); neon(g, k, c, 3, body(g, c, 30, 12, 0)); facet(g, [[0, 31], hx[0], [5, 14]], c, 0.14); poly(g, hexP(5.5, 13, 0)); neon(g, k, light(c, 0.5), 1.8, rgba(light(c, 0.6), 0.9), 8, false); }, mo: (t, s) => [1.2 + Math.sin(t * 2.6 + s) * 1.4, 0, 0, 1] },
    ],
    cores: [{ x: -13, y: 0, r: 11, rate: 3, a: 0.6 }, { x: 13, y: 0, r: 11, rate: 3, ph: Math.PI, a: 0.6 }],
  };
  // 爆裂虫: a spiked mine - hazard-striped shell, white-hot core, slowly turning spikes
  D.volatile = {
    layers: [
      { draw(g, k, c) {
        for (let i = 0; i < 8; i++) { const a = i * TAU / 8, b = 0.2; poly(g, [[Math.cos(a - b) * 17, Math.sin(a - b) * 17], [Math.cos(a) * 33, Math.sin(a) * 33], [Math.cos(a + b) * 17, Math.sin(a + b) * 17]]); neon(g, k, c, 2.2, rgba(c, 0.55), 6, false); }
      }, mo: spin(0.7) },
      { draw(g, k, c) {
        g.beginPath(); g.arc(0, 0, 19, 0, TAU); neon(g, k, c, 3, body(g, c, 19));
        for (let i = 0; i < 12; i++) { const a = i * TAU / 12; g.beginPath(); g.arc(0, 0, 14.5, a, a + TAU / 24); g.strokeStyle = i % 2 ? '#ffd84a' : 'rgba(10,4,20,0.9)'; g.lineWidth = 4; g.stroke(); }
        g.beginPath(); g.arc(0, 0, 8, 0, TAU); g.fillStyle = '#fff2c0'; g.shadowColor = '#ffcf4a'; g.shadowBlur = 12 * k; g.fill(); g.shadowBlur = 0;
      } },
    ],
    cores: [{ x: 0, y: 0, r: 26, c: '#ffcf4a', rate: 9, a: 0.6 }],
  };
  // 激光哨: a sentry - armoured head, big lens eye, a long barrel aimed down at you, flickering laser sight
  D.sniper = {
    layers: [
      { draw(g, k, c) {
        poly(g, [[-30, -14], [-14, -22], [-12, 2], [-24, 6]]); neon(g, k, c, 2, rgba(c, 0.35), 5, false);
        poly(g, [[30, -14], [14, -22], [12, 2], [24, 6]]); neon(g, k, c, 2, rgba(c, 0.35), 5, false);
        poly(g, [[-4, 4], [4, 4], [3.2, 33], [-3.2, 33]]); neon(g, k, c, 2.2, rgba(light(c, 0.2), 0.7), 6, false);
        poly(g, [[-6, 30], [6, 30], [6, 35], [-6, 35]]); neon(g, k, light(c, 0.4), 1.6, rgba(c, 0.8), 6, false);
        poly(g, hexP(17, 0, -9)); neon(g, k, c, 3, body(g, c, 17, 0, -9));
        g.beginPath(); g.arc(0, -9, 9.5, 0, TAU); neon(g, k, light(c, 0.3), 2.2, 'rgba(6,2,14,0.95)', 6, false);
        g.beginPath(); g.arc(0, -9, 4.5, 0, TAU); g.fillStyle = '#ffe0e0'; g.shadowColor = c; g.shadowBlur = 10 * k; g.fill(); g.shadowBlur = 0;
      } },
    ],
    cores: [{ x: 0, y: -9, r: 15, rate: 5, a: 0.65 }],
    fx(g, t, s, o) { const a = 0.35 + 0.35 * Math.abs(Math.sin(t * 6 + s)); g.globalAlpha = o.alpha * a; g.strokeStyle = o.c; g.lineWidth = 1.2; g.beginPath(); g.moveTo(0, 36); g.lineTo(0, 58); g.stroke(); g.globalAlpha = o.alpha; },
  };
  // 修复者: rounded medic cross with a bright plus, a halo of four small crosses turning around it
  function crossPts(a, b) { return [[-a, -b], [a, -b], [a, -a], [b, -a], [b, a], [a, a], [a, b], [-a, b], [-a, a], [-b, a], [-b, -a], [-a, -a]]; }
  D.mender = {
    layers: [
      { draw(g, k, c) {
        g.beginPath(); g.arc(0, 0, 33, 0, TAU); g.setLineDash([3, 5]); g.strokeStyle = rgba(c, 0.55); g.lineWidth = 1.4; g.stroke(); g.setLineDash([]);
        for (let i = 0; i < 4; i++) { const a = Math.PI / 4 + i * TAU / 4, x = Math.cos(a) * 33, y = Math.sin(a) * 33; g.save(); g.translate(x, y); poly(g, crossPts(1.8, 5.2)); neon(g, k, light(c, 0.3), 1.4, rgba(c, 0.85), 6, false); g.restore(); }
      }, mo: spin(0.6) },
      { draw(g, k, c) {
        g.lineJoin = 'round'; poly(g, crossPts(9.5, 27)); neon(g, k, c, 3.4, body(g, c, 27));
        poly(g, crossPts(3.4, 12)); g.fillStyle = light(c, 0.7); g.shadowColor = c; g.shadowBlur = 12 * k; g.fill(); g.shadowBlur = 0;
      } },
    ],
    cores: [{ x: 0, y: 0, r: 24, rate: 2, a: 0.55 }],
  };
  // 母巢: a hex hive with a honeycomb belly and glowing eggs (spawns motes), knobbly vertices
  D.brood = {
    layers: [
      { draw(g, k, c) {
        for (const p of hexF(32)) dot(g, k, p[0], p[1], 3.4, c, 6);
        poly(g, hexF(31)); neon(g, k, c, 3.2, body(g, c, 31));
        honey(g, k, c, 0, 0, 6.6, [0, 2, 5]);
      } },
    ],
    cores: [{ x: 0, y: 0, r: 12, rate: 3, a: 0.7 }, { x: 11.5 * Math.cos(Math.PI / 6 + 2 * TAU / 6), y: 11.5 * Math.sin(Math.PI / 6 + 2 * TAU / 6), r: 10, rate: 3, ph: 2, a: 0.6 }, { x: 11.5 * Math.cos(Math.PI / 6 + 5 * TAU / 6), y: 11.5 * Math.sin(Math.PI / 6 + 5 * TAU / 6), r: 10, rate: 3, ph: 4, a: 0.6 }],
  };
  // 甲壳兽: armoured pill-bug - chamfered shell with overlapping plates, mandibles and eyes facing you
  D.carapace = {
    layers: [
      { draw(g, k, c) {
        g.beginPath(); g.moveTo(-20, 22); g.quadraticCurveTo(-24, 34, -12, 36); g.quadraticCurveTo(-16, 30, -12, 24); neon(g, k, light(c, 0.2), 2.2, rgba(c, 0.6), 6, false);
        g.beginPath(); g.moveTo(20, 22); g.quadraticCurveTo(24, 34, 12, 36); g.quadraticCurveTo(16, 30, 12, 24); neon(g, k, light(c, 0.2), 2.2, rgba(c, 0.6), 6, false);
        poly(g, [[-20, -30], [20, -30], [32, -18], [32, 16], [22, 28], [-22, 28], [-32, 16], [-32, -18]]); neon(g, k, c, 3.4, body(g, c, 34));
        for (const y of [-17, -4, 9]) { g.beginPath(); g.moveTo(-29, y + 4); g.quadraticCurveTo(0, y - 7, 29, y + 4); g.lineTo(29, y + 9); g.quadraticCurveTo(0, y - 2, -29, y + 9); g.closePath(); g.fillStyle = rgba(c, 0.22); g.fill(); g.strokeStyle = rgba(light(c, 0.3), 0.85); g.lineWidth = 1.6; g.stroke(); }
        line(g, k, c, 1.4, [[0, -28], [0, -21]], 3);
        dot(g, k, -9, 20, 2.8, '#fff0d0', 8); dot(g, k, 9, 20, 2.8, '#fff0d0', 8);
      } },
    ],
    cores: [{ x: 0, y: 20, r: 18, rate: 2, a: 0.45 }],
  };
  // 碎片: an irregular crystal splinter that tumbles
  D.shard = {
    layers: [
      { draw(g, k, c) {
        poly(g, [[0, -31], [17, 6], [5, 29], [-16, 9]]); neon(g, k, c, 3, body(g, c, 26));
        facet(g, [[0, -31], [17, 6], [2, 6]], light(c, 0.3), 0.35); facet(g, [[2, 6], [5, 29], [-16, 9]], c, 0.15);
        line(g, k, light(c, 0.6), 1.4, [[0, -31], [2, 6], [5, 29]], 4); line(g, k, light(c, 0.6), 1.2, [[-16, 9], [2, 6], [17, 6]], 4);
      }, mo: sway(0.45, 1.7) },
    ],
    cores: [{ x: 2, y: 4, r: 12, rate: 5, a: 0.5 }],
  };
  // 母巢女王 (elite): a crowned hive with a royal egg; three motes orbit her
  D.hive_queen = {
    layers: [
      { draw(g, k, c) { for (let i = 0; i < 3; i++) { const a = i * TAU / 3; const x = Math.cos(a) * 41, y = Math.sin(a) * 41; g.beginPath(); g.arc(x, y, 5, 0, TAU); neon(g, k, '#a8b8ff', 1.8, 'rgba(20,10,40,0.9)', 6, false); dot(g, k, x, y, 2.2, '#e0e6ff', 5); } g.beginPath(); g.arc(0, 0, 41, 0, TAU); g.strokeStyle = rgba(c, 0.25); g.lineWidth = 1; g.stroke(); }, mo: spin(0.9) },
      { draw(g, k, c) {
        for (const x of [-15, 0, 15]) { poly(g, [[x - 6, -24], [x, x ? -38 : -43], [x + 6, -24]]); neon(g, k, light(c, 0.2), 2, rgba(c, 0.7), 7, false); }
        for (const p of hexF(33)) dot(g, k, p[0], p[1], 3.4, c, 6);
        poly(g, hexF(32)); neon(g, k, c, 3.4, body(g, c, 32));
        honey(g, k, c, 0, 3, 6.4, [1, 3, 4, 6]);
        g.beginPath(); g.ellipse(0, 3, 6, 8, 0, 0, TAU); g.fillStyle = '#f6ffd0'; g.shadowColor = c; g.shadowBlur = 14 * k; g.fill(); g.shadowBlur = 0;
      } },
    ],
    cores: [{ x: 0, y: 3, r: 18, rate: 2.4, a: 0.8 }],
  };
  // 推土机 (elite): a tracked chassis with a toothed plough at the front and a turret hatch; the tracks roll
  D.juggernaut = {
    layers: [
      { draw(g, k, c) {
        for (const sx of [-1, 1]) { poly(g, [[sx * 29, -30], [sx * 38, -30], [sx * 38, 22], [sx * 29, 22]]); neon(g, k, light(c, 0.1), 2, 'rgba(14,6,10,0.95)', 5, false); }
        poly(g, [[-22, -32], [22, -32], [29, -25], [29, 18], [-29, 18], [-29, -25]]); neon(g, k, c, 3.2, body(g, c, 34, 0, -6));
        for (const y of [-20, -8]) { g.beginPath(); g.moveTo(-22, y); g.lineTo(22, y); g.strokeStyle = rgba(light(c, 0.3), 0.45); g.lineWidth = 1.2; g.stroke(); }
        g.beginPath(); g.arc(0, -6, 11, 0, TAU); neon(g, k, light(c, 0.2), 2.4, 'rgba(10,4,8,0.95)', 6, false);
        line(g, k, light(c, 0.5), 2.4, [[0, -6], [0, -24]], 6);
        poly(g, [[-36, 18], [36, 18], [31, 31], [-31, 31]]); neon(g, k, light(c, 0.25), 3, rgba(c, 0.6), 10);
        for (let i = 0; i < 6; i++) { const x = -27 + i * 10.8; poly(g, [[x - 4, 31], [x + 4, 31], [x, 37]]); g.fillStyle = light(c, 0.5); g.fill(); }
      } },
    ],
    cores: [{ x: 0, y: -6, r: 15, rate: 3, a: 0.7 }, { x: 0, y: 24, r: 30, rate: 1.5, a: 0.25 }],
    fx(g, t, s, o) {
      g.strokeStyle = o.c; g.lineWidth = 1.4; g.globalAlpha = o.alpha * 0.8; g.beginPath();
      const off = (t * 26) % 8;
      for (let y = -28 + off; y < 21; y += 8) { g.moveTo(-37, y); g.lineTo(-30, y); g.moveTo(30, y); g.lineTo(37, y); }
      g.stroke(); g.globalAlpha = o.alpha;
    },
  };
  // 棱镜术士 (elite): a floating faceted prism; three blade shards and a dotted halo counter-rotate around it
  D.prism_mage = {
    layers: [
      { draw(g, k, c) { for (let i = 0; i < 12; i++) { const a = i * TAU / 12; dot(g, k, Math.cos(a) * 42, Math.sin(a) * 42, i % 3 ? 1.3 : 2.4, c, 5); } }, mo: spin(-0.45) },
      { draw(g, k, c) { for (let i = 0; i < 3; i++) { const a = i * TAU / 3 - Math.PI / 2; g.save(); g.rotate(a); poly(g, [[31, -5], [40, 0], [31, 5], [26, 0]]); neon(g, k, light(c, 0.2), 2, rgba(c, 0.7), 8, false); g.restore(); } g.beginPath(); g.arc(0, 0, 31, 0, TAU); g.strokeStyle = rgba(c, 0.35); g.lineWidth = 1.2; g.stroke(); }, mo: spin(1.1) },
      { draw(g, k, c) {
        const v = [[0, -36], [16, -6], [11, 22], [0, 34], [-11, 22], [-16, -6]];
        poly(g, v); neon(g, k, c, 3.2, body(g, c, 32));
        facet(g, [[0, -36], [16, -6], [0, 0]], light(c, 0.5), 0.45); facet(g, [[0, -36], [-16, -6], [0, 0]], c, 0.25);
        facet(g, [[-16, -6], [-11, 22], [0, 0]], c, 0.12); facet(g, [[16, -6], [11, 22], [0, 0]], c, 0.2);
        g.strokeStyle = rgba(light(c, 0.6), 0.6); g.lineWidth = 1.1; g.beginPath(); for (const p of v) { g.moveTo(0, 0); g.lineTo(p[0], p[1]); } g.stroke();
        dot(g, k, 0, 0, 4.2, '#e0fffa', 12);
      }, mo: (t, s) => [0, Math.sin(t * 2 + s) * 1.6, 0, 1] },
    ],
    cores: [{ x: 0, y: 0, r: 20, rate: 3, a: 0.75 }],
  };
  // 霓虹巨眼 (boss): an almond eye ringed with lashes and a turning rune ring; the slit pupil follows you
  D.neon_eye = {
    layers: [
      { draw(g, k, c) {
        g.beginPath(); g.arc(0, 0, 45, 0, TAU); g.setLineDash([10, 4, 2, 4]); g.strokeStyle = rgba(c, 0.6); g.lineWidth = 1.6; g.stroke(); g.setLineDash([]);
        for (let i = 0; i < 8; i++) { const a = i * TAU / 8; g.save(); g.rotate(a); poly(g, [[45, -3], [49, 0], [45, 3], [41, 0]]); neon(g, k, light(c, 0.3), 1.2, rgba(c, 0.9), 6, false); g.restore(); }
      }, mo: spin(0.3) },
      { draw(g, k, c) {
        for (let i = 0; i < 14; i++) { const a = Math.PI + 0.25 + i * (Math.PI - 0.5) / 13, x = Math.cos(a) * 33, y = Math.sin(a) * 22 - 2; const ang = Math.atan2(y, x); poly(g, [[x - Math.sin(ang) * 2.5, y + Math.cos(ang) * 2.5], [x + Math.cos(ang) * 9, y + Math.sin(ang) * 9], [x + Math.sin(ang) * 2.5, y - Math.cos(ang) * 2.5]]); neon(g, k, c, 1.4, rgba(c, 0.8), 5, false); }
        g.beginPath(); g.moveTo(-40, 0); g.quadraticCurveTo(0, -34, 40, 0); g.quadraticCurveTo(0, 34, -40, 0); g.closePath(); neon(g, k, c, 3.6, body(g, c, 40), 14);
        g.beginPath(); g.arc(0, 0, 17, 0, TAU); const ig = g.createRadialGradient(0, 0, 3, 0, 0, 17); ig.addColorStop(0, rgba(light(c, 0.5), 0.9)); ig.addColorStop(0.7, rgba(c, 0.55)); ig.addColorStop(1, rgba(c, 0.2)); neon(g, k, light(c, 0.3), 2.4, ig, 10);
        g.strokeStyle = rgba(light(c, 0.7), 0.55); g.lineWidth = 0.9; g.beginPath();
        for (let i = 0; i < 24; i++) { const a = i * TAU / 24; g.moveTo(Math.cos(a) * 8, Math.sin(a) * 8); g.lineTo(Math.cos(a) * 16, Math.sin(a) * 16); } g.stroke();
      } },
    ],
    cores: [{ x: 0, y: 0, r: 30, rate: 1.6, a: 0.55 }],
    fx(g, t, s, o) {
      const px = Math.sin(t * 0.7 + s) * 4, py = 3 + Math.sin(t * 1.1 + s * 2) * 2;
      g.fillStyle = '#0a0214'; g.beginPath(); g.ellipse(px, py, 4.2, 11, 0, 0, TAU); g.fill();
      g.strokeStyle = o.c; g.lineWidth = 1.2; g.stroke();
      g.fillStyle = '#ffffff'; g.beginPath(); g.arc(px - 5, py - 6, 2.4, 0, TAU); g.fill();
    },
  };
  // 裂变核心 (boss): a vented hex reactor; nested frames counter-rotate around an unstable nucleus with electrons
  D.fission_core = {
    layers: [
      { draw(g, k, c) {
        poly(g, hexF(42)); neon(g, k, c, 3.8, body(g, c, 42), 14);
        poly(g, hexF(36)); g.strokeStyle = rgba(c, 0.55); g.lineWidth = 1.4; g.stroke();
        for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * TAU / 6; g.save(); g.rotate(a); poly(g, [[36.5, -6], [41, -6], [41, 6], [36.5, 6]]); g.fillStyle = light(c, 0.5); g.shadowColor = c; g.shadowBlur = 8 * k; g.fill(); g.shadowBlur = 0; g.restore(); }
      } },
      { draw(g, k, c) { const p = hexF(28); poly(g, p); neon(g, k, light(c, 0.2), 2.4, 'rgba(10,4,24,0.55)', 8); for (const q of p) dot(g, k, q[0], q[1], 2.4, light(c, 0.4), 6); }, mo: spin(0.6) },
      { draw(g, k, c) { poly(g, starPts(3, 19, 9.5, -Math.PI / 2)); neon(g, k, c, 2, rgba(c, 0.25), 6, false); poly(g, starPts(3, 19, 9.5, Math.PI / 2)); neon(g, k, c, 2, null, 6, false); }, mo: spin(-1.2) },
      { draw(g, k, c) { g.beginPath(); g.arc(0, 0, 6.5, 0, TAU); g.fillStyle = '#fbf0ff'; g.shadowColor = c; g.shadowBlur = 16 * k; g.fill(); g.fill(); g.shadowBlur = 0; } },
    ],
    cores: [{ x: 0, y: 0, r: 26, c: '#f0d8ff', rate: 7, a: 0.85 }, { x: 0, y: 0, r: 46, rate: 2, a: 0.25 }],
    fx(g, t, s, o) {
      g.strokeStyle = o.light; g.lineWidth = 1; g.globalAlpha = o.alpha * 0.7;
      for (let i = 0; i < 3; i++) { g.beginPath(); g.ellipse(0, 0, 14, 5, i * Math.PI / 3, 0, TAU); g.stroke(); }
      g.globalAlpha = o.alpha; g.fillStyle = '#ffffff';
      for (let i = 0; i < 3; i++) { const a = t * (3 + i * 0.7) + i * 2.1 + s, r = i * Math.PI / 3, ex = Math.cos(a) * 14, ey = Math.sin(a) * 5; g.beginPath(); g.arc(ex * Math.cos(r) - ey * Math.sin(r), ex * Math.sin(r) + ey * Math.cos(r), 1.9, 0, TAU); g.fill(); }
    },
  };
  // 虚空母舰 (boss): a winged carrier nosing down at you, glowing hangar bays, fighters circling it
  D.void_carrier = {
    layers: [
      { draw(g, k, c) { for (let i = 0; i < 5; i++) { const a = i * TAU / 5; g.save(); g.rotate(a); g.translate(46, 0); g.rotate(Math.PI / 2); poly(g, [[0, -5], [4, 4], [0, 2], [-4, 4]]); neon(g, k, light(c, 0.4), 1.4, rgba(c, 0.9), 6, false); g.restore(); } }, mo: spin(0.75) },
      { draw(g, k, c) {
        const hull = [[0, 42], [13, 14], [44, 2], [47, -9], [21, -10], [13, -31], [-13, -31], [-21, -10], [-47, -9], [-44, 2], [-13, 14]];
        poly(g, hull); neon(g, k, c, 3.6, body(g, c, 44, 0, -4), 14);
        facet(g, [[0, 42], [13, 14], [0, -6]], light(c, 0.4), 0.3); facet(g, [[0, 42], [-13, 14], [0, -6]], c, 0.15);
        g.strokeStyle = rgba(light(c, 0.4), 0.6); g.lineWidth = 1.1; g.beginPath(); g.moveTo(-40, -4); g.lineTo(-14, -2); g.moveTo(40, -4); g.lineTo(14, -2); g.moveTo(0, -31); g.lineTo(0, 42); g.stroke();
        for (const x of [-34, -24, 24, 34]) { poly(g, [[x - 3.5, -6], [x + 3.5, -6], [x + 3.5, -1], [x - 3.5, -1]]); g.fillStyle = light(c, 0.6); g.shadowColor = c; g.shadowBlur = 8 * k; g.fill(); g.shadowBlur = 0; }
        poly(g, [[0, -22], [7, -12], [0, -2], [-7, -12]]); neon(g, k, light(c, 0.4), 1.8, rgba(light(c, 0.5), 0.8), 8, false);
        for (const x of [-7, 7]) { poly(g, [[x - 4, -31], [x + 4, -31], [x + 3, -36], [x - 3, -36]]); neon(g, k, c, 1.6, 'rgba(10,4,24,0.9)', 4, false); }
      } },
    ],
    cores: [{ x: 0, y: -12, r: 16, rate: 2.2, a: 0.7 }, { x: -7, y: -38, r: 12, c: '#9fe6ff', rate: 13, a: 0.6 }, { x: 7, y: -38, r: 12, c: '#9fe6ff', rate: 11, ph: 1, a: 0.6 }, { x: -29, y: -3, r: 12, rate: 3, a: 0.4 }, { x: 29, y: -3, r: 12, rate: 3, ph: 2, a: 0.4 }],
  };

  // 攻城巨像 (boss, bosses-1): a siege engine seen from the front and a little above - a wide trapezoid hull on two short
  // piston legs that stamp in turn, a hexagonal ram pointing at you, an amber furnace core in the chest, two exhaust
  // stacks throwing sparks. Amber + gunmetal + white-hot core.
  const GUN = '#8a93a8';
  D.siege_colossus = {
    layers: [
      { draw(g, k, c) { poly(g, [[-34, 8], [-18, 8], [-16, 40], [-36, 40]]); neon(g, k, GUN, 2.4, body(g, GUN, 20, -26, 24), 5, false); poly(g, [[-38, 38], [-14, 38], [-14, 44], [-38, 44]]); neon(g, k, c, 2, rgba(c, 0.55), 6, false); },
        mo: (t, s) => [0, Math.max(0, Math.sin(t * 3.2 + s)) * -3, 0, 1] },
      { draw(g, k, c) { poly(g, [[18, 8], [34, 8], [36, 40], [16, 40]]); neon(g, k, GUN, 2.4, body(g, GUN, 20, 26, 24), 5, false); poly(g, [[14, 38], [38, 38], [38, 44], [14, 44]]); neon(g, k, c, 2, rgba(c, 0.55), 6, false); },
        mo: (t, s) => [0, Math.max(0, Math.sin(t * 3.2 + s + Math.PI)) * -3, 0, 1] },
      { draw(g, k, c) {
        for (const sx of [-1, 1]) { poly(g, [[sx * 25, -26], [sx * 35, -26], [sx * 33, -44], [sx * 27, -44]]); neon(g, k, GUN, 2, 'rgba(14,10,8,0.95)', 4, false); line(g, k, c, 1.6, [[sx * 26, -40], [sx * 34, -40]], 4); }
        poly(g, [[-36, -28], [36, -28], [44, 12], [30, 20], [-30, 20], [-44, 12]]); neon(g, k, c, 3.4, body(g, c, 44, 0, -4), 12);
        g.strokeStyle = rgba(GUN, 0.85); g.lineWidth = 1.3; g.beginPath();
        g.moveTo(-38, -14); g.lineTo(-20, -14); g.moveTo(38, -14); g.lineTo(20, -14); g.moveTo(-41, 2); g.lineTo(-22, 2); g.moveTo(41, 2); g.lineTo(22, 2); g.stroke();
        for (const [x, y] of [[-30, -21], [30, -21], [-34, 10], [34, 10]]) dot(g, k, x, y, 1.6, light(c, 0.4), 3);
        g.beginPath(); g.arc(0, -6, 13, 0, TAU); neon(g, k, light(c, 0.2), 2.6, 'rgba(26,10,0,0.95)', 8, false);
        g.strokeStyle = rgba(light(c, 0.5), 0.8); g.lineWidth = 1.4; g.beginPath(); for (const y of [-11, -6, -1]) { g.moveTo(-9, y); g.lineTo(9, y); } g.stroke();
      } },
      { draw(g, k, c) {
        const ram = [[-10, 16], [10, 16], [13, 32], [6, 44], [-6, 44], [-13, 32]];
        poly(g, ram); neon(g, k, light(c, 0.15), 2.8, body(g, GUN, 16, 0, 30), 8);
        facet(g, [[-10, 16], [0, 16], [0, 44], [-6, 44], [-13, 32]], '#ffffff', 0.1);
        line(g, k, light(c, 0.5), 1.6, [[-6, 44], [6, 44]], 8);
      }, mo: (t, s) => [0, Math.sin(t * 1.6 + s) * 1.2, 0, 1] },
    ],
    cores: [{ x: 0, y: -6, r: 22, c: '#fff0c0', rate: 4, a: 0.8 }, { x: 0, y: -6, r: 40, rate: 1.4, a: 0.25 }, { x: -30, y: -46, r: 9, rate: 9, a: 0.5 }, { x: 30, y: -46, r: 9, rate: 8, ph: 1.5, a: 0.5 }],
    fx(g, t, s, o) {
      g.fillStyle = o.light; g.globalAlpha = o.alpha * 0.9;
      for (let i = 0; i < 6; i++) {
        const q = (t * 0.9 + i / 6 + s) % 1, sx = i % 2 ? 30 : -30, x = sx + Math.sin(i * 7.3 + q * 6) * 4, y = -46 - q * 16;
        g.globalAlpha = o.alpha * (1 - q) * 0.9; g.beginPath(); g.arc(x, y, 1.6 * (1 - q * 0.5), 0, TAU); g.fill();
      }
      g.globalAlpha = o.alpha;
    },
  };

  // 霓虹君王 (act-3 boss, bosses-1): gold + magenta accents + deep purple. Three forms, picked by the phase
  // (battle.js draws D['neon_sovereign#2'] / '#3' while e.phase is 2 / 3).
  const MAG = '#ff2bd6';
  function crownPts(w, h, y) { return [[-w, y], [-w, y - h * 0.55], [-w * 0.5, y - h * 0.2], [-w * 0.25, y - h], [0, y - h * 0.3], [w * 0.25, y - h], [w * 0.5, y - h * 0.2], [w, y - h * 0.55], [w, y]]; }
  function gem(g, k, c, r, cy, cracked) {
    const v = [[0, cy - r * 1.15], [r, cy], [0, cy + r * 1.3], [-r, cy]];
    poly(g, v); neon(g, k, c, 3.4, body(g, MAG, r * 1.2, 0, cy), 14);
    facet(g, [v[0], v[1], [0, cy]], light(c, 0.5), 0.4); facet(g, [v[0], v[3], [0, cy]], c, 0.22); facet(g, [v[3], v[2], [0, cy]], MAG, 0.18); facet(g, [v[1], v[2], [0, cy]], MAG, 0.3);
    g.strokeStyle = rgba(light(c, 0.6), 0.6); g.lineWidth = 1.1; g.beginPath(); for (const p of v) { g.moveTo(0, cy); g.lineTo(p[0], p[1]); } g.stroke();
    if (cracked) {
      g.strokeStyle = MAG; g.lineWidth = 1.8; g.shadowColor = MAG; g.shadowBlur = 6 * k;
      for (const cr of [[[-4, cy - 6], [-12, cy - 14], [-10, cy - 22]], [[3, cy + 2], [12, cy + 8], [9, cy + 20]], [[-2, cy + 4], [-8, cy + 16], [-4, cy + 26]], [[5, cy - 4], [14, cy - 10]]]) {
        g.beginPath(); g.moveTo(cr[0][0], cr[0][1]); for (let i = 1; i < cr.length; i++) g.lineTo(cr[i][0], cr[i][1]); g.stroke();
      }
      g.shadowBlur = 0;
    }
    dot(g, k, 0, cy, 4, '#fff6d0', 12);
  }
  function crown(g, k, c, w, h, y) {
    poly(g, crownPts(w, h, y)); neon(g, k, c, 2.8, body(g, c, w, 0, y - h * 0.5), 10);
    line(g, k, light(c, 0.4), 1.6, [[-w, y - 3], [w, y - 3]], 4);
    for (const x of [-w * 0.25, w * 0.25]) dot(g, k, x, y - h, 2.4, MAG, 6);
    dot(g, k, 0, y - h * 0.3 - 3, 2.6, '#ffffff', 8);
  }
  D.neon_sovereign = {
    layers: [
      { draw(g, k, c) { for (let i = 0; i < 9; i++) { const x = -24 + i * 6, a = 0.5 - Math.abs(i - 4) * 0.08; g.beginPath(); g.moveTo(x, 12); g.lineTo(x * 1.25, 46); const lg = g.createLinearGradient(0, 12, 0, 46); lg.addColorStop(0, rgba(c, a)); lg.addColorStop(1, rgba(MAG, 0)); g.strokeStyle = lg; g.lineWidth = 2.6; g.stroke(); } },
        mo: (t, s) => [Math.sin(t * 1.3 + s) * 1.2, 0, 0, 1] },
      { draw(g, k, c) { g.beginPath(); g.arc(0, 0, 46, 0, TAU); g.setLineDash([3, 6]); g.strokeStyle = rgba(c, 0.55); g.lineWidth = 1.4; g.stroke(); g.setLineDash([]); for (let i = 0; i < 5; i++) { const a = i * TAU / 5 - Math.PI / 2; dot(g, k, Math.cos(a) * 46, Math.sin(a) * 46, 2.2, i % 2 ? MAG : c, 6); } }, mo: spin(0.35) },
      { draw(g, k, c) { gem(g, k, c, 25, 4, false); } },
      { draw(g, k, c) { crown(g, k, c, 24, 20, -28); }, mo: (t, s) => [0, Math.sin(t * 2 + s) * 2, 0, 1] },
    ],
    cores: [{ x: 0, y: 4, r: 30, rate: 1.8, a: 0.6 }, { x: 0, y: -36, r: 16, c: MAG, rate: 3, a: 0.45 }],
  };
  D['neon_sovereign#2'] = {
    layers: [
      { draw(g, k, c) { poly(g, [[-18, -8], [18, -8], [42, 40], [14, 32], [0, 42], [-14, 32], [-42, 40]]); neon(g, k, MAG, 2.2, body(g, MAG, 40, 0, 18), 8, false); g.strokeStyle = rgba(c, 0.5); g.lineWidth = 1.2; g.beginPath(); for (const x of [-24, -10, 10, 24]) { g.moveTo(x * 0.4, -4); g.lineTo(x, 36); } g.stroke(); },
        mo: (t, s) => [0, 0, Math.sin(t * 3 + s) * 0.05, 1] },
      { draw(g, k, c) { line(g, k, c, 4.2, [[-9, 18], [-13, 44]], 6); poly(g, [[-18, 42], [-8, 42], [-8, 46], [-18, 46]]); neon(g, k, c, 1.6, rgba(c, 0.7), 4, false); },
        mo: (t, s) => [0, Math.max(0, Math.sin(t * 3.4 + s)) * -3, 0, 1] },
      { draw(g, k, c) { line(g, k, c, 4.2, [[9, 18], [13, 44]], 6); poly(g, [[8, 42], [18, 42], [18, 46], [8, 46]]); neon(g, k, c, 1.6, rgba(c, 0.7), 4, false); },
        mo: (t, s) => [0, Math.max(0, Math.sin(t * 3.4 + s + Math.PI)) * -3, 0, 1] },
      { draw(g, k, c) { gem(g, k, c, 20, 2, false); } },
      { draw(g, k, c) { g.save(); g.translate(0, -20); g.scale(1, 0.82); crown(g, k, c, 22, 20, 0); g.restore(); }, mo: (t, s) => [0, Math.sin(t * 3.4 + s) * 1.5, 0, 1] },
    ],
    cores: [{ x: 0, y: 2, r: 26, rate: 2.6, a: 0.65 }, { x: 0, y: 30, r: 30, c: MAG, rate: 1.5, a: 0.25 }],
  };
  D['neon_sovereign#3'] = {
    layers: [
      { draw(g, k, c) { for (let i = 0; i < 5; i++) { const a = i * TAU / 5; g.save(); g.rotate(a); g.translate(40, 0); g.rotate(Math.PI / 2); poly(g, [[-5, 6], [0, -9], [5, 6]]); neon(g, k, c, 1.8, body(g, c, 8, 0, 0), 8, false); dot(g, k, 0, -9, 1.8, MAG, 5); g.restore(); } }, mo: spin(1.3) },
      { draw(g, k, c) { g.beginPath(); g.arc(0, 0, 30, 0, TAU); g.setLineDash([2, 5]); g.strokeStyle = rgba(MAG, 0.6); g.lineWidth = 1.6; g.stroke(); g.setLineDash([]); }, mo: spin(-0.9) },
      { draw(g, k, c) { gem(g, k, c, 25, 2, true); } },
    ],
    cores: [{ x: 0, y: 2, r: 30, rate: 9, a: 0.75 }, { x: 0, y: 2, r: 46, c: MAG, rate: 4, a: 0.35 }],
    fx(g, t, s, o) {
      if (((t * 14) | 0) % 4) return;
      g.strokeStyle = '#fff2c0'; g.lineWidth = 1.4; g.globalAlpha = o.alpha * 0.8;
      const a = (t * 5 + s) % TAU; g.beginPath(); g.moveTo(Math.cos(a) * 10, 2 + Math.sin(a) * 12); g.lineTo(Math.cos(a + 0.3) * 22, 2 + Math.sin(a + 0.3) * 24); g.stroke();
      g.globalAlpha = o.alpha;
    },
  };

  // ---------- units (player side, pointing up) ----------
  const U = {};
  U.scrap_bot = { layers: [{ draw(g, k, c) {
    line(g, k, c, 4, [[-14, 18], [-20, 34]], 5); line(g, k, c, 4, [[14, 18], [20, 34]], 5);
    poly(g, [[-26, -18], [26, -18], [26, 20], [-26, 20]]); neon(g, k, c, 5, body(g, c, 30));
    line(g, k, c, 3, [[0, -18], [0, -32]], 5); dot(g, k, 0, -34, 5, '#ff5a3d', 8);
    dot(g, k, -10, -2, 5.5, '#bff4ff', 10); dot(g, k, 10, -2, 5.5, '#bff4ff', 10);
  } }], cores: [{ x: 0, y: -2, r: 22, rate: 3, a: 0.4 }] };
  U.spark_drone = { layers: [
    { draw(g, k, c) { for (const [x, y] of [[-24, -24], [24, -24], [-24, 24], [24, 24]]) { line(g, k, c, 3, [[0, 0], [x, y]], 4); g.beginPath(); g.arc(x, y, 12, 0, TAU); neon(g, k, c, 3, 'rgba(10,8,0,0.6)', 6, false); g.strokeStyle = rgba(light(c, 0.5), 0.9); g.lineWidth = 3; g.beginPath(); g.moveTo(x - 10, y); g.lineTo(x + 10, y); g.stroke(); } } },
    { draw(g, k, c) { poly(g, [[0, -20], [16, 0], [0, 20], [-16, 0]]); neon(g, k, c, 4.5, body(g, c, 20)); dot(g, k, 0, 0, 6, '#fff6c0', 10); } },
  ], cores: [{ x: 0, y: 0, r: 22, rate: 6, a: 0.5 }] };
  U.rail_turret = { layers: [{ draw(g, k, c) {
    poly(g, [[-11, -40], [-4, -40], [-4, 4], [-11, 4]]); neon(g, k, c, 3, rgba(c, 0.5), 6, false);
    poly(g, [[4, -40], [11, -40], [11, 4], [4, 4]]); neon(g, k, c, 3, rgba(c, 0.5), 6, false);
    poly(g, hexF(26, 0, 12)); neon(g, k, c, 5, body(g, c, 26, 0, 12));
    dot(g, k, 0, 12, 7, '#dff6ff', 10);
  } }], cores: [{ x: 0, y: -38, r: 14, rate: 8, a: 0.55 }, { x: 0, y: 12, r: 18, rate: 3, a: 0.4 }] };
  U.mortar = { layers: [{ draw(g, k, c) {
    poly(g, [[-14, -34], [14, -34], [11, 4], [-11, 4]]); neon(g, k, c, 4.5, rgba(c, 0.45), 6, false);
    line(g, k, light(c, 0.4), 3, [[-13, -22], [13, -22]], 4); line(g, k, light(c, 0.4), 3, [[-12, -10], [12, -10]], 4);
    g.beginPath(); g.arc(0, 18, 24, 0, TAU); neon(g, k, c, 5, body(g, c, 24, 0, 18));
    g.beginPath(); g.ellipse(0, -34, 14, 4, 0, 0, TAU); g.fillStyle = '#1a0a00'; g.fill(); g.strokeStyle = light(c, 0.5); g.lineWidth = 2.5; g.stroke();
  } }], cores: [{ x: 0, y: 18, r: 20, rate: 2.5, a: 0.45 }] };
  U.tesla_tower = { layers: [{ draw(g, k, c) {
    poly(g, [[-22, 36], [22, 36], [10, -12], [-10, -12]]); neon(g, k, c, 4.5, body(g, c, 30, 0, 14));
    for (const y of [24, 12, 0]) { g.beginPath(); g.ellipse(0, y, 16 - (24 - y) * 0.3, 4, 0, 0, TAU); g.strokeStyle = light(c, 0.4); g.lineWidth = 2.6; g.stroke(); }
    g.beginPath(); g.arc(0, -26, 13, 0, TAU); neon(g, k, light(c, 0.3), 4, rgba(light(c, 0.5), 0.7), 12);
  } }], cores: [{ x: 0, y: -26, r: 26, rate: 9, a: 0.65 }],
  fx(g, t, s, o) { if (((t * 12) | 0) % 3) return; g.strokeStyle = '#f0e0ff'; g.lineWidth = 2; g.beginPath(); const a = (t * 7 + s) % TAU; g.moveTo(Math.cos(a) * 12, -26 + Math.sin(a) * 12); g.lineTo(Math.cos(a) * 22, -26 + Math.sin(a) * 18); g.lineTo(Math.cos(a + 0.4) * 30, -26 + Math.sin(a + 0.4) * 26); g.stroke(); } };
  U.cryo_drone = { layers: [
    { draw(g, k, c) { for (let i = 0; i < 6; i++) { const a = i * TAU / 6; g.save(); g.rotate(a); line(g, k, c, 4, [[0, 0], [0, -34]], 5); line(g, k, c, 3, [[0, -22], [-8, -30]], 4); line(g, k, c, 3, [[0, -22], [8, -30]], 4); g.restore(); } }, mo: spin(0.9) },
    { draw(g, k, c) { poly(g, hexP(14)); neon(g, k, c, 4, body(g, c, 14)); dot(g, k, 0, 0, 5.5, '#ffffff', 10); } },
  ], cores: [{ x: 0, y: 0, r: 22, rate: 3, a: 0.5 }] };
  U.flame_turret = { layers: [{ draw(g, k, c) {
    poly(g, [[-9, -26], [9, -26], [14, 0], [-14, 0]]); neon(g, k, c, 4, rgba(c, 0.5), 6, false);
    poly(g, [[-13, -32], [13, -32], [11, -24], [-11, -24]]); neon(g, k, light(c, 0.3), 3, rgba(c, 0.8), 6, false);
    poly(g, hexF(24, 0, 14)); neon(g, k, c, 5, body(g, c, 24, 0, 14));
    line(g, k, '#ffcf4a', 3, [[-10, 14], [10, 14]], 8);
  } }], cores: [{ x: 0, y: -36, r: 20, c: '#ffb04a', rate: 11, a: 0.6 }] };
  U.laser_turret = { layers: [{ draw(g, k, c) {
    poly(g, [[0, -40], [12, -18], [0, -8], [-12, -18]]); neon(g, k, light(c, 0.3), 3.5, rgba(light(c, 0.4), 0.6), 10);
    poly(g, [[-24, 32], [24, 32], [18, 0], [-18, 0]]); neon(g, k, c, 5, body(g, c, 28, 0, 16));
    line(g, k, c, 4, [[0, -8], [0, 4]], 6);
    dot(g, k, 0, 18, 6, '#ffe0f0', 10);
  } }], cores: [{ x: 0, y: -22, r: 20, rate: 5, a: 0.6 }] };

  // ---------- the player's base (fortress core) ----------
  const BASE_C = '#44eeff', BASE_P = '#ff33aa';
  const BASE = {
    layers: [
      { draw(g, k) {
        const h = hexF(46);
        // visual-1 2.5D: the bastion's side wall (extruded 7 units toward the viewer), darker, with lit edges
        const H = 7, sideG = g.createLinearGradient(-46, 0, 46, 0);
        sideG.addColorStop(0, 'rgba(30,70,96,0.98)'); sideG.addColorStop(0.5, 'rgba(10,26,44,0.98)'); sideG.addColorStop(1, 'rgba(4,8,18,0.98)');
        poly(g, [h[0], [h[0][0], h[0][1] + H], [h[1][0], h[1][1] + H], [h[2][0], h[2][1] + H], [h[3][0], h[3][1] + H], h[3], h[2], h[1]]);
        g.fillStyle = sideG; g.fill(); g.strokeStyle = rgba(BASE_C, 0.5); g.lineWidth = 1.4; g.stroke();
        g.strokeStyle = rgba(BASE_C, 0.35); g.lineWidth = 1; g.beginPath();
        for (const i of [1, 2]) { g.moveTo(h[i][0], h[i][1]); g.lineTo(h[i][0], h[i][1] + H); } g.stroke();
        poly(g, h); neon(g, k, BASE_C, 3.6, body(g, BASE_C, 46), 14);
        poly(g, hexF(39)); g.strokeStyle = rgba(BASE_C, 0.45); g.lineWidth = 1.3; g.stroke();
        g.strokeStyle = rgba(BASE_C, 0.22); g.lineWidth = 1; g.beginPath(); for (const p of h) { g.moveTo(p[0] * 0.5, p[1] * 0.5); g.lineTo(p[0] * 0.85, p[1] * 0.85); } g.stroke();
        for (let i = 0; i < 6; i++) { const p = h[i]; poly(g, hexF(6.5, p[0], p[1])); neon(g, k, i % 3 === 1 ? BASE_P : BASE_C, 2, 'rgba(6,10,24,0.95)', 7, false); dot(g, k, p[0], p[1], 2.2, i % 3 === 1 ? '#ffc0e8' : '#c8fbff', 5); }
        for (let i = 0; i < 6; i++) { const a = i * TAU / 6 + Math.PI / 6; g.beginPath(); g.arc(0, 0, 42.5, a - 0.18, a + 0.18); g.strokeStyle = BASE_P; g.lineWidth = 2.2; g.shadowColor = BASE_P; g.shadowBlur = 6 * k; g.stroke(); g.shadowBlur = 0; }
      } },
      { draw(g, k) { for (let i = 0; i < 6; i++) { const a = i * TAU / 6; g.beginPath(); g.arc(0, 0, 28, a + 0.12, a + TAU / 6 - 0.12); neon(g, k, BASE_C, 3, null, 8); } for (let i = 0; i < 3; i++) dot(g, k, Math.cos(i * TAU / 3) * 28, Math.sin(i * TAU / 3) * 28, 2.6, '#ffffff', 6); }, mo: spin(0.8) },
      { draw(g, k) { poly(g, starPts(3, 19, 9.5, -Math.PI / 2)); neon(g, k, BASE_P, 2.2, rgba(BASE_P, 0.2), 8, false); poly(g, starPts(3, 19, 9.5, Math.PI / 2)); neon(g, k, BASE_P, 1.6, null, 6, false); }, mo: spin(-1.3) },
      { draw(g, k) { g.beginPath(); g.arc(0, 0, 10, 0, TAU); const gr = g.createRadialGradient(0, -2, 1, 0, 0, 10); gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.6, '#9ff8ff'); gr.addColorStop(1, BASE_C); g.fillStyle = gr; g.shadowColor = BASE_C; g.shadowBlur = 16 * k; g.fill(); g.shadowBlur = 0; } },
    ],
    cores: [{ x: 0, y: 0, r: 30, c: BASE_C, rate: 2.2, a: 0.55 }],
  };
  // honeycomb energy shield (block): cached once
  function shieldDraw(g, k) {
    poly(g, hexF(48)); g.fillStyle = 'rgba(90,184,255,0.10)'; g.fill();
    g.save(); poly(g, hexF(48)); g.clip();
    g.strokeStyle = 'rgba(150,210,255,0.35)'; g.lineWidth = 1;
    for (let r = -6; r <= 6; r++) for (let q = -6; q <= 6; q++) { const x = q * 13 + (r & 1) * 6.5, y = r * 11.3; if (Math.hypot(x, y) < 52) { poly(g, hexP(6.6, x, y)); g.stroke(); } }
    g.restore();
    poly(g, hexF(48)); neon(g, k, '#5ab8ff', 2.6, null, 12);
  }
  // hairline cracks for low hp
  function cracksDraw(g, k) {
    g.strokeStyle = '#ff3b5c'; g.lineWidth = 1.6; g.shadowColor = '#ff3b5c'; g.shadowBlur = 6 * k;
    const cr = [[[-8, -6], [-20, -14], [-26, -12], [-36, -22]], [[6, 4], [18, 8], [22, 20], [34, 24]], [[2, -10], [6, -24], [-2, -32], [2, -42]], [[-6, 8], [-14, 22], [-24, 26]]];
    for (const c of cr) { g.beginPath(); g.moveTo(c[0][0], c[0][1]); for (let i = 1; i < c.length; i++) g.lineTo(c[i][0], c[i][1]); g.stroke(); }
    g.shadowBlur = 0;
  }

  // ---------- caching ----------
  function canvasFor(key, logical, draw, c) {
    const px = C().px(), full = key + '|' + logical + '|' + px.toFixed(3);
    let cv = cache[full];
    if (cv) { cv.__u = useT; return cv; }
    const dim = Math.max(4, Math.ceil(logical * px));
    cv = C().makeCanvas(dim, dim);
    cv.__u = useT; cv.__b = dim * dim * 4; bytes += cv.__b;
    if (COLLECT) COLLECT.add(full);
    if (bytes > BUDGET) evict(false);
    const g = cv.getContext('2d'), k = dim / 100;
    g.setTransform(k, 0, 0, k, dim / 2, dim / 2);
    g.lineJoin = 'round'; g.lineCap = 'round';
    draw(g, k, c);
    return (cache[full] = cv);
  }
  function specOf(id) { return D[id] || null; }
  function layer(spec, sid, i, logical, c) {
    const l = spec.layers[i];
    return canvasFor(sid + '#' + i + '|' + c, logical, (g, k, cc) => { LIT = !(l.mo && l.mo.spins); try { l.draw(g, k, cc); } finally { LIT = true; } }, c);
  }
  // all layers at rest in one canvas (icons, flash / death silhouettes)
  function rest(spec, sid, logical, c) {
    return canvasFor(sid + '#rest|' + c, logical, (g) => {
      g.setTransform(1, 0, 0, 1, 0, 0);
      for (let i = 0; i < spec.layers.length; i++) { const l = spec.layers[i]; if (l.mo && l.mo(0, 0)[3] < 0.9) continue; g.drawImage(layer(spec, sid, i, logical, c), 0, 0); }
    }, c);
  }
  function tinted(spec, sid, logical, c, color) {
    return canvasFor(sid + '#tint|' + c + '|' + color, logical, (g) => {
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(rest(spec, sid, logical, c), 0, 0);
      g.globalCompositeOperation = 'source-in'; g.fillStyle = color; g.fillRect(0, 0, 9999, 9999);
    }, c);
  }

  // draw a spec at (x,y), dw = drawn width of the 100-box. o: {t, seed, frozen, alpha, sx, sy, c}
  // o.rot: whole-sprite lean; o.hit (0..1): the parts rattle apart for a moment (hit reaction)
  const jit = (i, f) => { const v = Math.sin(i * 127.1 + f * 311.7) * 43758.5453; return v - Math.floor(v) - 0.5; };
  // glowOf (enemies only, visual-2 B): maps a core's glow colour to the act theme's mix (G.Theme.enemyGlow); the cached
  // layers keep the enemy's own colour, so only the glow shifts and every enemy stays recognisable
  function drawSpec(g, spec, sid, logical, c, x, y, dw, o, glowOf) {
    const a0 = o.alpha == null ? 1 : o.alpha, t = o.frozen ? 0 : o.t, s = o.seed || 0;
    const sc = dw / 100, hit = o.hit > 0.03 ? o.hit * 7 : 0, hf = hit ? Math.floor(o.t * 40) : 0;
    g.save();
    g.translate(x, y); if (o.rot) g.rotate(o.rot); g.scale(sc * (o.sx || 1), sc * (o.sy || 1));
    g.globalAlpha = a0;
    for (let i = 0; i < spec.layers.length; i++) {
      const l = spec.layers[i], cv = layer(spec, sid, i, logical, c);
      if (!l.mo && !hit) { g.drawImage(cv, -50, -50, 100, 100); continue; }
      const m = l.mo ? l.mo(t, s) : [0, 0, 0, 1];
      if (o.frozen && m[3] < 0.9) continue; // frozen: no afterimages
      if (hit) { m[0] += jit(i, hf) * hit * (i ? 1 : 0.4); m[1] += jit(i + 9, hf) * hit * (i ? 1 : 0.4); }
      g.save(); g.translate(m[0], m[1]); if (m[2]) g.rotate(m[2]); g.globalAlpha = a0 * m[3];
      g.drawImage(cv, -50, -50, 100, 100);
      g.restore();
    }
    if (spec.cores) {
      g.globalCompositeOperation = 'lighter';
      for (const q of spec.cores) {
        const p = o.frozen ? 0.35 : 0.65 + 0.35 * Math.sin(t * q.rate + (q.ph || 0) + s * 3);
        g.globalAlpha = a0 * q.a * p * (o.boost || 1);
        g.drawImage(C().glow(glowOf ? glowOf(q.c || c) : q.c || c), q.x - q.r, q.y - q.r, q.r * 2, q.r * 2);
      }
      g.globalCompositeOperation = 'source-over'; g.globalAlpha = a0;
    }
    if (spec.fx && !o.frozen) { o.c = c; o.light = light(c, 0.6); o.alpha = a0; spec.fx(g, t, s, o); }
    g.restore();
  }

  const A = {
    mix, light,
    has(def) { return !!(def && D[def.id]); },
    hasUnit(id) { return !!U[id]; },
    // enemies
    // o.d2: the 2D art even in a 3D fight (battle.js measures the 2D box with it)
    draw(g, def, x, y, dw, logical, o) {
      const s = !(o && o.d2) && spr(def);
      if (s) { draw3D(g, s, x, y, dw, o || {}); return; }
      drawSpec(g, D[def.id], 'e:' + def.id, logical, def.color || '#ff33aa', x, y, dw, o, G.Theme ? THEME_GLOW : null);
    },
    rest(def, logical) {
      const sr = G.ShipArt && G.ShipArt.rest ? G.ShipArt.rest(def, logical) : null; // grunt-ship icon (高)
      if (sr) return sr;
      return rest(D[def.id], 'e:' + def.id, logical, def.color || '#ff33aa');
    },
    frameAt(def, o) { const s = spr(def); return s ? frameAt(s, o || {})[0] : 0; },
    tint(def, logical, color) {
      const s = spr(def);
      if (s) return tint3(s, logical, color);
      return tinted(D[def.id], 'e:' + def.id, logical, def.color || '#ff33aa', color);
    },
    // draw a tint / layer canvas centred on (cx, cy), w x h - scaled by cv.__pad (a 3D tint spans the box x PAD)
    blit(g, cv, cx, cy, w, h) {
      const p = cv && cv.__pad;
      if (!p || p === 1) { g.drawImage(cv, cx - w / 2, cy - h / 2, w, h); return; }
      const W = w * p, H = h * p;
      g.drawImage(cv, cx - W / 2, cy - H / 2, W, H);
    },
    prewarm(def, logical) {
      const s = spr(def);
      if (s) { tint3(s, logical, '#ffffff'); return; }
      const sp = D[def.id]; if (!sp) return; const c = def.color || '#ff33aa'; for (let i = 0; i < sp.layers.length; i++) layer(sp, 'e:' + def.id, i, logical, c); tinted(sp, 'e:' + def.id, logical, c, '#ffffff');
    },
    // death: neon glitch-dissolve - the art splits into horizontal slices that slide apart and burn out to white
    dissolve(g, def, x, y, dw, logical, k, seed) {
      const s = spr(def);
      if (s) { dissolve3D(g, s, x, y, dw, logical, k, seed, s.color || def.color || '#ff33aa'); return; }
      const cv = A.rest(def, logical), wh = A.tint(def, logical, light(def.color || '#ff33aa', 0.55));
      const n = 6, sh = cv.height / n;
      g.save(); g.translate(x, y);
      g.globalAlpha = Math.max(0, 1 - k * 1.25);
      for (let i = 0; i < n; i++) {
        const h = Math.sin((i + 1) * 91.7 + (seed || 0) * 13.1); const off = h * k * dw * 0.45;
        const y0 = -dw / 2 + i * dw / n;
        g.drawImage(cv, 0, i * sh, cv.width, sh, -dw / 2 + off, y0, dw, dw / n + 0.5);
      }
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = Math.max(0, 1 - k * 1.8) * 0.7;
      const ww = dw * (1 + k * 0.35); g.drawImage(wh, -ww / 2, -ww / 2, ww, ww);
      g.globalCompositeOperation = 'source-over';
      g.restore();
    },
    // death v2: the design breaks into its parts - every layer flies off on its own arc, spinning and burning out,
    // over a hot silhouette flare (the shatter / debris particles in fx.js carry on from there). k: 0..1
    breakApart(g, def, x, y, dw, logical, k, seed) {
      if (spr(def)) { A.dissolve(g, def, x, y, dw, logical, k, seed); return; } // a sprite has no parts: it dissolves
      const sp = D[def.id], sid = 'e:' + def.id, c = def.color || '#ff33aa';
      const e = 1 - (1 - k) * (1 - k), sc = dw / 100, s = seed || 0;
      g.save(); g.translate(x, y); g.scale(sc, sc);
      let drawn = 0;
      for (let i = 0; i < sp.layers.length; i++) {
        const l = sp.layers[i];
        if (l.mo && l.mo(0, 0)[3] < 0.9) continue; // afterimages vanish at once
        const h1 = jit(i + s, 3) + 0.5, h2 = jit(i + s, 7) + 0.5, h3 = jit(i + s, 11);
        const a = drawn === 0 ? Math.PI / 2 + (h1 - 0.5) : h1 * TAU, d = e * (drawn === 0 ? 6 : 16 + 26 * h2);
        g.save();
        g.translate(Math.cos(a) * d, Math.sin(a) * d + e * e * 14);
        g.rotate(e * h3 * (drawn === 0 ? 0.6 : 2.6)); const ss = 1 - e * (drawn === 0 ? 0.3 : 0.15); g.scale(ss, ss);
        g.globalAlpha = Math.max(0, 1 - k * 1.15) * (drawn === 0 ? Math.max(0, 1 - k * 1.6) : 1);
        g.drawImage(layer(sp, sid, i, logical, c), -50, -50, 100, 100);
        g.restore(); drawn++;
      }
      g.globalCompositeOperation = 'lighter';
      const f = Math.max(0, 1 - k * 2.6);
      if (f > 0) { g.globalAlpha = f * 0.75; const w = 100 * (1 + k * 0.4); g.drawImage(tinted(sp, sid, logical, c, light(c, 0.55)), -w / 2, -w / 2, w, w); }
      g.globalAlpha = Math.max(0, 1 - k * 1.4) * 0.6; g.drawImage(C().glow(c), -45, -45, 90, 90);
      g.globalCompositeOperation = 'source-over';
      g.restore();
    },
    // spawn v2: the design is printed top to bottom by a scanning beam; the unbuilt part shows as a faint hologram
    materialize(g, def, x, y, dw, logical, k) {
      const s = spr(def);
      if (s) { materialize3D(g, s, x, y, dw, logical, k, s.color || def.color || '#ff33aa'); return; }
      const cv = A.rest(def, logical), c = def.color || '#ff33aa', ho = A.tint(def, logical, light(c, 0.35));
      const kk = Math.max(0.001, Math.min(1, k * 1.15)), cw = cv.width, ch = cv.height, top = -dw / 2, ey = top + dw * kk;
      g.save(); g.translate(x, y);
      g.globalAlpha = 0.75 + 0.25 * k;
      g.drawImage(cv, 0, 0, cw, ch * kk, -dw / 2, top, dw, dw * kk);
      g.globalCompositeOperation = 'lighter';
      if (kk < 1) { g.globalAlpha = 0.28; g.drawImage(ho, 0, ch * kk, cw, ch * (1 - kk), -dw / 2, ey, dw, dw * (1 - kk)); }
      const la = Math.max(0, 1 - Math.max(0, kk - 0.85) / 0.15);
      if (la > 0) {
        g.globalAlpha = 0.85 * la; g.drawImage(C().glow(c), -dw * 0.62, ey - dw * 0.07, dw * 1.24, dw * 0.14);
        g.fillStyle = light(c, 0.7); g.globalAlpha = 0.9 * la; g.fillRect(-dw * 0.46, ey - 0.75, dw * 0.92, 1.5);
      }
      g.globalCompositeOperation = 'source-over';
      g.restore();
    },
    // grounding: a soft contact shadow (source-over) - one shared 64 px sprite
    shadowSprite() {
      if (SHADOW) return SHADOW;
      const cv = C().makeCanvas(64, 64), x = cv.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(0,0,0,0.85)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.45)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
      return (SHADOW = cv);
    },
    // units
    drawUnit(g, id, color, x, y, dw, t, seed) { const sp = U[id]; drawSpec(g, sp, 'u:' + id, 30, color, x, y, dw, { t, seed }); },
    unitRest(id, color, logical) { return rest(U[id], 'u:' + id, logical, color); },
    // base
    // logical = the fixed cache size (never the animated draw size: a pulsing size would build a canvas per frame)
    drawBase(g, x, y, dw, logical, o) { drawSpec(g, BASE, 'base', logical, BASE_C, x, y, dw, o); },
    baseTint(logical, color) { return tinted(BASE, 'base', logical, BASE_C, color); },
    shield(logical) { return canvasFor('shield', logical, shieldDraw, '#5ab8ff'); },
    cracks(logical) { return canvasFor('cracks', logical, cracksDraw, '#ff3b5c'); },
    // old geometric look: find the enemy whose shape + colour matches (long-press panel / codex call enemySprite)
    byLook(shape, color) {
      const all = (G.Data && G.Data.enemies) || {};
      for (const id in all) { const d = all[id]; if (D[id] && d.shape === shape && d.color === color) return d; }
      return null;
    },
    ids: () => Object.keys(D), unitIds: () => Object.keys(U),
    cacheSize: () => Object.keys(cache).length,
    cacheBytes: () => bytes,
    tintBytes: () => { t3prune(); return t3Bytes; },
    // 3D 阶段 1: run fn (one-off drawing, e.g. measuring an art's box at a size the board never uses), then drop the
    // cache entries it created - what was cached before stays
    scratch(fn) {
      const had = new Set(Object.keys(cache));
      try { return fn(); } finally { for (const k of Object.keys(cache)) if (!had.has(k)) drop(k); }
    },
    // the same over several calls (a measurement split across tasks: battle.js artBox): the entries made inside
    // scratchIn(keys, fn) are added to keys; scratchDrop(keys) drops those still cached
    scratchIn(keys, fn) { const was = COLLECT; COLLECT = keys; try { return fn(); } finally { COLLECT = was; } },
    scratchDrop(keys) { for (const k of keys) if (cache[k]) drop(k); keys.clear(); },
    frame() { useT++; if (useT % 300 === 0) { evict(true); t3prune(); } },
    // 画质「低」(G.Gfx): drop the whole cache (the shadow sprite too); 高 rebuilds what it draws, lazily
    purge() { for (const k of Object.keys(cache)) drop(k); bytes = 0; SHADOW = null; t3clear(); },
  };
  G.EnemyArt = A;
})();
