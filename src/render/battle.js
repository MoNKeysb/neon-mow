// Battle scene renderer: board grid, enemies (pre-rendered glowing geometry sprites), player ring, top bar, queue strip.
// Reads the FX display model (G.FX.model), never the engine state directly.
(function () {
  const C = () => G.Canvas;
  const Col = G.Colors;
  const spriteCache = {};
  let gridCache = null, gridKey = '';
  let ringCache = null, ringKey = '';
  // 画质 (src/render/gfx.js): G.EnemyArt in 高, null in 低 - every visual-1 art path asks this, so 低 draws the m5c look
  const ART = () => (G.Gfx ? G.Gfx.art() : G.EnemyArt);
  const HI = () => !G.Gfx || G.Gfx.high;
  // ns1a HUD probe (src/render/hud-probe.js): labels an enemy's readable parts (group 'label', owner = uid)
  const HP = () => G.HudProbe;
  // visual-2 B 每一幕的主题色 (src/render/theme.js): the board grid / frame / contact row, the living-board pulses and
  // the enemy glows follow the act theme. The grid and board-fx caches are keyed by the theme, so they are rebuilt once
  // when it changes (R.gridBuilds counts it), never per frame.
  const THEME = () => (G.Theme ? G.Theme.active() : null);
  const TG = (c) => (G.Theme ? G.Theme.enemyGlow(c) : c);
  // visual-2 A (acceptance S3-3): while an enemy with a 战况 ⚔ plate is drawn, its label rects are collected here so the
  // plate takes a slot clear of them (the "自爆!" warning, its status icons, its hp number)
  let occ = null;
  function textRect(g, txt, x, y) {
    const fm = /(\d+(\.\d+)?)px/.exec(g.font || ''), fs = fm ? parseFloat(fm[1]) : 10, w = g.measureText(String(txt)).width;
    const al = g.textAlign, bl = g.textBaseline;
    return { x: al === 'center' ? x - w / 2 : al === 'right' || al === 'end' ? x - w : x, y: bl === 'middle' ? y - fs * 0.6 : bl === 'top' ? y : bl === 'bottom' ? y - fs * 1.2 : y - fs, w, h: fs * 1.2 };
  }
  function lab(g, id, uid, x, y, w, h) { if (occ) occ.push({ x, y, w, h }); if (HP() && HP().on) HP().rec(g, id + ':' + uid, 'label', uid, x, y, w, h); }
  function labText(g, id, uid, txt, x, y) { if (occ) occ.push(textRect(g, txt, x, y)); if (HP() && HP().on) HP().text(g, id + ':' + uid, 'label', uid, txt, x, y); }

  G.Canvas.onResize(() => { for (const k in spriteCache) delete spriteCache[k]; gridCache = null; ringCache = null; boardFx = null; });

  const FALLBACK_ENEMY = { id: '?', name: '未知', shape: 'diamond', color: '#ff33aa', hp: 1, atk: 1, tier: 'normal', size: 1 };
  function resolveEnemy(def) {
    if (def && typeof def === 'object') return def;
    const d = (G.Data && G.Data.enemies && G.Data.enemies[def]) || (G.Demo && G.Demo.enemies && G.Demo.enemies[def]);
    return d || Object.assign({}, FALLBACK_ENEMY, { id: def, name: String(def) });
  }

  function shapePath(g, shape, r) {
    g.beginPath();
    switch (shape) {
      case 'triangle': g.moveTo(-r * 0.95, -r * 0.62); g.lineTo(r * 0.95, -r * 0.62); g.lineTo(0, r * 0.95); g.closePath(); break;
      case 'hex': for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * r, Math.sin(a) * r); } g.closePath(); break;
      case 'square': g.rect(-r * 0.72, -r * 0.72, r * 1.44, r * 1.44); break;
      case 'circle': g.arc(0, 0, r * 0.85, 0, Math.PI * 2); break;
      case 'cross': { const a = r * 0.32, b = r * 0.9; g.moveTo(-a, -b); g.lineTo(a, -b); g.lineTo(a, -a); g.lineTo(b, -a); g.lineTo(b, a); g.lineTo(a, a); g.lineTo(a, b); g.lineTo(-a, b); g.lineTo(-a, a); g.lineTo(-b, a); g.lineTo(-b, -a); g.lineTo(-a, -a); g.closePath(); break; }
      case 'star': for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? r * 0.45 : r; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr); } g.closePath(); break;
      default: g.moveTo(0, -r); g.lineTo(r * 0.78, 0); g.lineTo(0, r); g.lineTo(-r * 0.78, 0); g.closePath();
    }
  }

  // Glowing enemy sprite: rendered once per (shape,color,size,variant) with shadowBlur, then blitted.
  function enemySprite(shape, color, logicalSize, variant, pattern) {
    const px = C().px();
    pattern = variant === 'base' ? (pattern | 0) : 0;
    if (variant === 'white') color = '#fff'; // silhouette: one cache entry per shape/size
    // visual-1: callers that still ask for the old geometric look of a real enemy (long-press panel, queue strip,
    // codex) get its new layered art at rest
    if (variant === 'base' && ART()) { const d = ART().byLook(shape, color); if (d) return ART().rest(d, logicalSize); }
    const key = shape + '|' + color + '|' + logicalSize + '|' + variant + '|' + pattern;
    let s = spriteCache[key];
    if (s) return s;
    const dim = Math.ceil(logicalSize * px);
    s = C().makeCanvas(dim, dim);
    const g = s.getContext('2d');
    g.translate(dim / 2, dim / 2);
    const r = dim * 0.27;
    const lw = Math.max(1.5, dim * 0.05);
    const c = variant === 'white' ? '#ffffff' : variant === 'ice' ? '#bff4ff' : color;
    g.lineJoin = 'round';
    if (variant === 'ice') {
      shapePath(g, shape, r * 1.12);
      g.fillStyle = 'rgba(150,230,255,0.35)'; g.fill();
      g.shadowColor = '#9fe6ff'; g.shadowBlur = dim * 0.12;
      g.strokeStyle = '#dff9ff'; g.lineWidth = lw * 0.8; g.stroke();
      g.shadowBlur = 0;
      g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = lw * 0.4;
      g.beginPath(); g.moveTo(-r * 0.3, -r * 0.5); g.lineTo(r * 0.1, -r * 0.1); g.moveTo(r * 0.2, r * 0.1); g.lineTo(r * 0.45, r * 0.4); g.stroke();
      return (spriteCache[key] = s);
    }
    // outer glow passes
    g.shadowColor = c; g.shadowBlur = dim * 0.16;
    shapePath(g, shape, r);
    g.fillStyle = variant === 'white' || variant === 'tint' ? Col.rgba(c, 0.9) : Col.rgba(c, 0.16);
    g.fill();
    g.strokeStyle = c; g.lineWidth = lw; g.stroke();
    g.shadowBlur = dim * 0.06; g.stroke();
    g.shadowBlur = 0;
    // inner pattern: tells apart different enemies that share a shape/color family
    if (variant === 'base') {
      g.strokeStyle = Col.rgba(c, 0.75); g.lineWidth = lw * 0.6; g.lineCap = 'round';
      g.fillStyle = '#ffffff';
      switch (pattern % 6) {
        case 1: // cross
          g.beginPath(); g.moveTo(-r * 0.42, 0); g.lineTo(r * 0.42, 0); g.moveTo(0, -r * 0.42); g.lineTo(0, r * 0.42); g.stroke();
          g.globalAlpha = 0.9; g.beginPath(); g.arc(0, 0, lw * 0.6, 0, Math.PI * 2); g.fill(); break;
        case 2: // three dots
          g.globalAlpha = 0.9;
          for (let i = 0; i < 3; i++) { const a = -Math.PI / 2 + i * Math.PI * 2 / 3; g.beginPath(); g.arc(Math.cos(a) * r * 0.32, Math.sin(a) * r * 0.32, lw * 0.6, 0, Math.PI * 2); g.fill(); }
          break;
        case 3: // rotated inner echo, hollow
          g.save(); g.rotate(Math.PI / 4); g.scale(0.55, 0.55); shapePath(g, shape, r); g.restore(); g.stroke(); break;
        case 4: // bars
          g.beginPath(); g.moveTo(-r * 0.38, -r * 0.16); g.lineTo(r * 0.38, -r * 0.16); g.moveTo(-r * 0.38, r * 0.16); g.lineTo(r * 0.38, r * 0.16); g.stroke(); break;
        case 5: // eye: ring + pupil
          g.beginPath(); g.arc(0, 0, r * 0.3, 0, Math.PI * 2); g.stroke();
          g.globalAlpha = 0.95; g.beginPath(); g.arc(0, 0, lw * 0.9, 0, Math.PI * 2); g.fill(); break;
        default: // inner echo + core
          g.save(); g.scale(0.5, 0.5); shapePath(g, shape, r); g.restore();
          g.stroke();
          g.globalAlpha = 0.85;
          g.beginPath(); g.arc(0, 0, lw * 0.75, 0, Math.PI * 2); g.fill();
      }
      g.globalAlpha = 1;
    }
    return (spriteCache[key] = s);
  }

  function buildGrid(L, th) {
    const px = C().px(), b = L.board, pad = 12, rgba = Col.rgba;
    th = th || { frame: '#44eeff', lane: '#b45aff', danger: '#ff285a' };
    const F = th.frame;
    const cv = C().makeCanvas((b.w + pad * 2) * px, (b.h + pad * 2) * px);
    const g = cv.getContext('2d');
    g.scale(px, px); g.translate(pad, pad);
    const cell = b.cell;
    // lanes
    for (let c = 0; c < b.cols; c++) {
      const lg = g.createLinearGradient(0, 0, 0, b.h);
      lg.addColorStop(0, rgba(F, 0.015)); lg.addColorStop(1, c % 2 ? rgba(F, 0.05) : rgba(th.lane, 0.05));
      g.fillStyle = lg; g.fillRect(c * cell + 1, 0, cell - 2, b.h);
    }
    // danger row (contact row)
    const dg = g.createLinearGradient(0, (b.rows - 1) * cell, 0, b.h);
    dg.addColorStop(0, rgba(th.danger, 0.02)); dg.addColorStop(1, rgba(th.danger, 0.14));
    g.fillStyle = dg; g.fillRect(0, (b.rows - 1) * cell, b.w, cell);
    // cell lines
    g.strokeStyle = rgba(F, 0.10); g.lineWidth = 1;
    g.beginPath();
    for (let c = 1; c < b.cols; c++) { g.moveTo(c * cell, 0); g.lineTo(c * cell, b.h); }
    for (let r = 1; r < b.rows; r++) { g.moveTo(0, r * cell); g.lineTo(b.w, r * cell); }
    g.stroke();
    // intersection crosses
    g.strokeStyle = rgba(F, 0.45); g.lineWidth = 1.2;
    g.beginPath();
    for (let c = 0; c <= b.cols; c++) for (let r = 0; r <= b.rows; r++) {
      const x = c * cell, y = r * cell, k = 4;
      g.moveTo(x - k, y); g.lineTo(x + k, y); g.moveTo(x, y - k); g.lineTo(x, y + k);
    }
    g.stroke();
    // outer frame with glow
    g.shadowColor = F; g.shadowBlur = 10;
    g.strokeStyle = rgba(F, 0.55); g.lineWidth = 1.5;
    g.strokeRect(0, 0, b.w, b.h);
    g.shadowBlur = 0;
    // defense line under the last row
    g.shadowColor = '#ff3b5c'; g.shadowBlur = 12;
    g.strokeStyle = 'rgba(255,59,92,0.9)'; g.lineWidth = 2;
    g.setLineDash([8, 6]);
    g.beginPath(); g.moveTo(0, b.h + 0.5); g.lineTo(b.w, b.h + 0.5); g.stroke();
    g.setLineDash([]);
    g.shadowBlur = 0;
    return { cv, pad };
  }

  // 3D 阶段 1 (docs/design/3d.md; sketch docs/design/3d/sketch-25d-board.js): the perspective board, one cached
  // canvas (<= 8 MB; rebuilt with the act theme, the size or the camera): ground perspective lines on the floor around
  // it (no horizon), the slab (a thin top margin, a front face that ends where the flat board's slot ends - the plinth
  // budget, never into the energy pip tray), raised tiles lit from the top left (the contact row red), a neon rim, the
  // corner pylons (the near pair short) and the depth fog over the far rows. No ctx.filter: shadowBlur only.
  const BOARD_BYTES = 8e6;
  function buildBoard3D(L, th) {
    const LO = G.Layout, b = L.board, slot = b.slot || b, rgba = Col.rgba, COLS = b.cols, ROWS = b.rows;
    th = th || { frame: '#44eeff', lane: '#b45aff', danger: '#ff285a', accent: '#ff33aa', base: '#0a1430', glow: '#9fb4ff', bg: ['#170d3a', '#0a0820', '#05050f'] };
    const mix = G.Theme ? G.Theme.mix : (a) => a;
    const P = (u, v, h) => LO.pt(L, u, v, h);
    const M = 0.12, TT = 0.06, GAP = 0.05;
    // the front face: from the slab top (h = -TT) down to the bottom of the flat board's slot
    const yBot = slot.y + slot.h - 0.5;
    let lo = -TT, hi = -TT - 4;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (P(COLS / 2, ROWS, m).y > yBot) hi = m; else lo = m; }
    const HB = lo; // the slab's underside (floor level)
    // pylons [u, v, height in cells]; the far pair never reaches the queue strip
    const pyl = [[-M, -M, 0.75], [COLS + M, -M, 0.75], [-M, ROWS, 0.3], [COLS + M, ROWS, 0.3]].map(([u, v, h]) => {
      let ht = h; while (ht > 0.1 && P(u, v, ht).y < slot.y + 3) ht -= 0.05;
      return [u, v, ht];
    });
    const y0 = Math.floor(Math.min(P(-M, -M, pyl[0][2]).y, P(0, -M, -TT).y) - 7), y1 = Math.ceil(yBot + 1.5);
    const H = y1 - y0, W = L.W;
    let px = C().px();
    if (Math.ceil(W * px) * Math.ceil(H * px) * 4 > BOARD_BYTES) px = Math.sqrt(BOARD_BYTES / (4 * W * H)) * 0.995;
    const cv = C().makeCanvas(W * px, H * px), g = cv.getContext('2d');
    g.setTransform(px, 0, 0, px, 0, -y0 * px);
    const poly = (pts) => { g.beginPath(); g.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y); g.closePath(); };
    const F = th.frame;
    // ---- floor: ground perspective lines (u = const converge, v = const horizontal), fading out upward ----
    g.lineWidth = 1;
    g.beginPath();
    for (let i = -12; i <= COLS + 12; i++) { const a = P(i, -9, HB), z = P(i, ROWS + 1, HB); g.moveTo(a.x, a.y); g.lineTo(z.x, z.y); }
    g.strokeStyle = rgba(F, 0.09); g.stroke();
    g.beginPath();
    for (let j = -9; j <= ROWS + 1; j++) { const a = P(-14, j, HB), z = P(COLS + 14, j, HB); g.moveTo(a.x, a.y); g.lineTo(z.x, z.y); }
    g.strokeStyle = rgba(th.accent || F, 0.07); g.stroke();
    // fade: gone at the top of the cache, full near the far edge of the board
    const fe = P(0, -M, -TT).y;
    let gr = g.createLinearGradient(0, y0, 0, fe + 30);
    gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalCompositeOperation = 'destination-out'; g.fillStyle = gr; g.fillRect(0, y0, W, fe + 30 - y0);
    g.globalCompositeOperation = 'source-over';
    // ---- slab ----
    const s00 = P(-M, -M, -TT), s10 = P(COLS + M, -M, -TT), s11 = P(COLS + M, ROWS, -TT), s01 = P(-M, ROWS, -TT);
    const d11 = P(COLS + M, ROWS, HB), d01 = P(-M, ROWS, HB);
    // its shadow on the floor, cast down-right of the key light
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.85)'; g.shadowBlur = 14 * px; g.shadowOffsetX = 4 * px; g.shadowOffsetY = 3 * px;
    poly([s00, s10, d11, d01]); g.fillStyle = '#03040c'; g.fill();
    g.restore();
    // front face (the only side the camera sees) with a row of vents
    gr = g.createLinearGradient(0, s01.y, 0, d01.y);
    gr.addColorStop(0, mix(th.base, F, 0.26)); gr.addColorStop(1, mix(th.base, '#000000', 0.55));
    poly([s01, s11, d11, d01]); g.fillStyle = gr; g.fill();
    g.strokeStyle = rgba(F, 0.45); g.lineWidth = 1; g.stroke();
    const hv0 = -TT + (HB + TT) * 0.3, hv1 = -TT + (HB + TT) * 0.72;
    g.beginPath();
    for (let i = 0; i < 9; i++) { const u0 = 0.3 + i * 0.52, u1 = u0 + 0.26; poly([P(u0, ROWS, hv0), P(u1, ROWS, hv0), P(u1, ROWS, hv1), P(u0, ROWS, hv1)]); g.fillStyle = rgba(F, 0.14); g.fill(); }
    // top surface under the tiles
    poly([s00, s10, s11, s01]); g.fillStyle = mix(th.base, '#000000', 0.35); g.fill();
    // ---- tiles: raised blocks lit from the top left; the contact row red ----
    const cA = mix(th.base, th.glow || F, 0.12), cB = mix(th.base, th.glow || F, 0.2), cD = mix(th.base, th.danger, 0.26);
    const lipC = mix(th.base, '#000000', 0.5), sideC = mix(th.base, '#000000', 0.62);
    const scaleRGB = (hex, k) => { const n = parseInt(hex.slice(1), 16); return 'rgb(' + [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => Math.min(255, Math.round(v * k))).join(',') + ')'; };
    for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
      const u0 = c + GAP, u1 = c + 1 - GAP, v0 = r + GAP, v1 = r + 1 - GAP;
      const t00 = P(u0, v0, 0), t10 = P(u1, v0, 0), t11 = P(u1, v1, 0), t01 = P(u0, v1, 0);
      // the side the camera sees (left of the centre line: the right side; right of it: the left side), then the front lip
      if (u1 < COLS / 2) { poly([t10, t11, P(u1, v1, -TT), P(u1, v0, -TT)]); g.fillStyle = sideC; g.fill(); }
      else if (u0 > COLS / 2) { poly([t00, t01, P(u0, v1, -TT), P(u0, v0, -TT)]); g.fillStyle = sideC; g.fill(); }
      poly([t01, t11, P(u1, v1, -TT), P(u0, v1, -TT)]); g.fillStyle = lipC; g.fill();
      const danger = r === ROWS - 1, base = danger ? cD : (r + c) % 2 ? cB : cA;
      const lit = 1.12 - c * 0.04 - (ROWS - 1 - r) * 0.025;
      gr = g.createLinearGradient(t00.x, t00.y, t11.x, t11.y);
      gr.addColorStop(0, scaleRGB(base, lit * 1.35)); gr.addColorStop(1, scaleRGB(base, lit * 0.8));
      poly([t00, t10, t11, t01]); g.fillStyle = gr; g.fill();
      g.strokeStyle = danger ? rgba(th.danger, 0.55) : rgba(F, 0.24); g.lineWidth = 1; g.stroke();
      g.strokeStyle = 'rgba(210,240,255,0.16)'; g.beginPath(); g.moveTo(t01.x, t01.y); g.lineTo(t00.x, t00.y); g.lineTo(t10.x, t10.y); g.stroke();
    }
    // ---- depth fog over the far rows ----
    const fogTop = s00.y - 4, fogBot = P(0, ROWS * 0.55, 0).y;
    gr = g.createLinearGradient(0, fogTop, 0, fogBot);
    gr.addColorStop(0, rgba(th.bg ? th.bg[0] : '#170d3a', 0.55)); gr.addColorStop(1, rgba(th.bg ? th.bg[0] : '#170d3a', 0));
    poly([s00, s10, P(COLS + M, ROWS * 0.55, -TT), P(-M, ROWS * 0.55, -TT)]); g.fillStyle = gr; g.fill();
    // ---- neon rim on the slab top, the defense line along the contact row's front edge ----
    g.save();
    g.shadowColor = F; g.shadowBlur = 8 * px;
    poly([s00, s10, s11, s01]); g.strokeStyle = rgba(F, 0.7); g.lineWidth = 1.5; g.stroke();
    g.shadowColor = '#ff3b5c'; g.shadowBlur = 10 * px;
    const n0 = P(0, ROWS, 0), n1 = P(COLS, ROWS, 0);
    g.strokeStyle = 'rgba(255,59,92,0.9)'; g.lineWidth = 2; g.setLineDash([8, 6]);
    g.beginPath(); g.moveTo(n0.x, n0.y + 0.5); g.lineTo(n1.x, n1.y + 0.5); g.stroke();
    g.setLineDash([]);
    g.restore();
    // ---- corner pylons: a dark post and a glowing tip ----
    for (const [u, v, h] of pyl) {
      const bot = P(u, v, -TT), top = P(u, v, h), w = Math.max(1.5, b.cell * LO.rowScale(L, Math.max(0, Math.min(ROWS, v))) * 0.05);
      gr = g.createLinearGradient(bot.x - w, 0, bot.x + w, 0);
      gr.addColorStop(0, mix(th.base, F, 0.35)); gr.addColorStop(0.5, mix(th.base, '#000000', 0.2)); gr.addColorStop(1, mix(th.base, '#000000', 0.6));
      g.fillStyle = gr; g.fillRect(bot.x - w, top.y, w * 2, bot.y - top.y);
      g.save(); g.shadowColor = th.accent || '#ff2bd6'; g.shadowBlur = 10 * px; g.fillStyle = mix(th.accent || '#ff2bd6', '#ffffff', 0.35);
      g.beginPath(); g.arc(top.x, top.y, w * 1.1, 0, Math.PI * 2); g.fill(); g.restore();
    }
    // plinth: the front face's height on screen (logical px, the near edge of the slab top to its bottom)
    return { cv, x: 0, y: y0, w: W, h: H, px, bytes: cv.width * cv.height * 4, plinth: yBot - Math.max(s01.y, s11.y), bottom: yBot };
  }
  let boardFx = null, boardFxKey = '';
  function buildBoardFx(L, th) {
    const px = C().px(), b = L.board, rgba = Col.rgba, F = th ? th.frame : '#44eeff';
    const vig = C().makeCanvas(b.w * px / 2, b.h * px / 2), vg = vig.getContext('2d');
    const w = vig.width, h = vig.height;
    const gr = vg.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.35, w / 2, h * 0.45, Math.max(w, h) * 0.75);
    gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(2,0,10,0.55)');
    vg.fillStyle = gr; vg.fillRect(0, 0, w, h);
    const band = C().makeCanvas(8, 64), bg = band.getContext('2d');
    const lg = bg.createLinearGradient(0, 0, 0, 64);
    // the band's hot edge: HEAD's (160,250,255) is the frame colour 60 % of the way to white
    lg.addColorStop(0, rgba(F, 0)); lg.addColorStop(0.75, rgba(F, 0.07)); lg.addColorStop(0.93, rgba(G.Theme ? G.Theme.mix(F, '#ffffff', 0.6) : '#a0faff', 0.16)); lg.addColorStop(1, rgba(F, 0));
    bg.fillStyle = lg; bg.fillRect(0, 0, 8, 64);
    return { vig, band };
  }
  function buildRing(L) {
    const px = C().px(), R = L.player.r, size = R * 4;
    const cv = C().makeCanvas(size * px, size * px);
    const g = cv.getContext('2d');
    g.scale(px, px); g.translate(size / 2, size / 2);
    g.shadowColor = '#44eeff'; g.shadowBlur = 18;
    g.strokeStyle = '#44eeff'; g.lineWidth = 3;
    g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.stroke();
    g.shadowBlur = 8; g.lineWidth = 1.5; g.strokeStyle = '#c8fbff';
    g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.stroke();
    g.shadowBlur = 0;
    const ig = g.createRadialGradient(0, 0, 0, 0, 0, R);
    ig.addColorStop(0, 'rgba(68,238,255,0.35)'); ig.addColorStop(0.7, 'rgba(68,238,255,0.06)'); ig.addColorStop(1, 'rgba(68,238,255,0.18)');
    g.fillStyle = ig; g.beginPath(); g.arc(0, 0, R, 0, Math.PI * 2); g.fill();
    return { cv, size };
  }

  // ----- small vector glyphs -----
  function glyph(g, kind, x, y, s, color) {
    g.save(); g.translate(x, y);
    g.strokeStyle = color; g.fillStyle = color; g.lineWidth = Math.max(1, s * 0.16); g.lineJoin = 'round'; g.lineCap = 'round';
    g.beginPath();
    switch (kind) {
      case 'burn': g.moveTo(0, -s * 0.6); g.quadraticCurveTo(s * 0.55, -s * 0.05, s * 0.32, s * 0.4); g.quadraticCurveTo(0, s * 0.62, -s * 0.32, s * 0.4); g.quadraticCurveTo(-s * 0.5, 0, 0, -s * 0.6); g.fill(); break;
      case 'freeze': for (let i = 0; i < 3; i++) { const a = i * Math.PI / 3; g.moveTo(Math.cos(a) * s * 0.55, Math.sin(a) * s * 0.55); g.lineTo(-Math.cos(a) * s * 0.55, -Math.sin(a) * s * 0.55); } g.stroke(); break;
      case 'shock': g.moveTo(s * 0.15, -s * 0.6); g.lineTo(-s * 0.3, s * 0.05); g.lineTo(s * 0.05, s * 0.05); g.lineTo(-s * 0.15, s * 0.6); g.lineTo(s * 0.35, -s * 0.1); g.lineTo(0, -s * 0.1); g.closePath(); g.fill(); break;
      case 'weak': g.arc(0, 0, s * 0.42, 0, Math.PI * 2); g.moveTo(-s * 0.3, s * 0.3); g.lineTo(s * 0.3, -s * 0.3); g.stroke(); break;
      case 'shield': g.moveTo(0, -s * 0.6); g.lineTo(s * 0.5, -s * 0.35); g.lineTo(s * 0.42, s * 0.2); g.lineTo(0, s * 0.62); g.lineTo(-s * 0.42, s * 0.2); g.lineTo(-s * 0.5, -s * 0.35); g.closePath(); g.stroke(); break;
      case 'energy': g.moveTo(s * 0.12, -s * 0.62); g.lineTo(-s * 0.32, s * 0.08); g.lineTo(0, s * 0.08); g.lineTo(-s * 0.12, s * 0.62); g.lineTo(s * 0.32, -s * 0.08); g.lineTo(0, -s * 0.08); g.closePath(); g.fill(); break;
      case 'heart': g.moveTo(0, s * 0.5); g.bezierCurveTo(-s * 0.9, -s * 0.1, -s * 0.35, -s * 0.75, 0, -s * 0.25); g.bezierCurveTo(s * 0.35, -s * 0.75, s * 0.9, -s * 0.1, 0, s * 0.5); g.fill(); break;
      case 'gold': g.moveTo(0, -s * 0.55); g.lineTo(s * 0.45, 0); g.lineTo(0, s * 0.55); g.lineTo(-s * 0.45, 0); g.closePath(); g.fill(); break;
      case 'sword': g.moveTo(-s * 0.45, s * 0.45); g.lineTo(s * 0.45, -s * 0.45); g.moveTo(-s * 0.45, s * 0.05); g.lineTo(-s * 0.05, s * 0.45); g.stroke(); break;
      // time1 (new-skills v2.1 §6): 引信 bomb, 停摆 pause bars, 时间免疫 / 末日钟 clock, 封雷 caged bolt, 延后 / 倒带 ◀◀
      case 'fuse': g.arc(-s * 0.08, s * 0.1, s * 0.4, 0, Math.PI * 2); g.fill(); g.beginPath(); g.moveTo(s * 0.18, -s * 0.2); g.quadraticCurveTo(s * 0.3, -s * 0.55, s * 0.55, -s * 0.5); g.stroke(); break;
      case 'halt': g.fillRect(-s * 0.38, -s * 0.45, s * 0.26, s * 0.9); g.fillRect(s * 0.12, -s * 0.45, s * 0.26, s * 0.9); break;
      case 'tguard': case 'clock': g.arc(0, 0, s * 0.46, 0, Math.PI * 2); g.moveTo(0, 0); g.lineTo(0, -s * 0.3); g.moveTo(0, 0); g.lineTo(s * 0.22, s * 0.08); g.stroke(); break;
      case 'sealed': g.rect(-s * 0.45, -s * 0.5, s * 0.9, s); g.stroke(); g.beginPath(); g.moveTo(s * 0.1, -s * 0.36); g.lineTo(-s * 0.18, s * 0.04); g.lineTo(s * 0.04, s * 0.04); g.lineTo(-s * 0.1, s * 0.36); g.lineTo(s * 0.2, -s * 0.06); g.lineTo(0, -s * 0.06); g.closePath(); g.fill(); break;
      case 'rewind': g.moveTo(-s * 0.55, 0); g.lineTo(-s * 0.05, -s * 0.42); g.lineTo(-s * 0.05, s * 0.42); g.closePath(); g.moveTo(0, 0); g.lineTo(s * 0.5, -s * 0.42); g.lineTo(s * 0.5, s * 0.42); g.closePath(); g.fill(); break;
    }
    g.restore();
  }
  const STATUS_COLOR = { burn: '#ff7a2a', freeze: '#9fe6ff', shock: '#c58bff', weak: '#a0a0c0' };
  const STATUS_KEYS = ['burn', 'freeze', 'shock', 'weak'];
  // time1 (new-skills v2.1 §6): display-only states FX keeps in the status map (src/render/fx.js enemyTime, from cs on
  // load): 引信 = turns left, 封雷 = stored lightning, 停摆 / 时间免疫 = no number (the faded clock = immune)
  const TIME_COL = '#f6e3b4';
  Object.assign(STATUS_COLOR, { fuse: '#ffb347', halt: TIME_COL, tguard: 'rgba(246,227,180,0.5)', sealed: '#b98cff' });
  STATUS_KEYS.push('fuse', 'halt', 'tguard', 'sealed');
  const STATUS_NONUM = { halt: 1, tguard: 1 };
  const snum = (e, k) => (STATUS_NONUM[k] ? '' : String(e.status[k]));
  // polish-2: frozen = encased in ice. Blue cast on the sprite, a shape-matching ice shell slightly larger than it,
  // a sparkle running around the rim. (The cell keeps its frost outline + corners.)
  function drawIce(g, e, x, y, dw, logical, shape, rot, time, def) {
    g.save();
    g.translate(x, y); if (rot) g.rotate(rot);
    g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.3;
    if (def) ART().blit(g, ART().tint(def, logical, '#6fd8ff'), 0, 0, dw, dw); // 3D: a sprite tint spans dw x PAD
    else g.drawImage(enemySprite(shape, '#6fd8ff', logical, 'tint'), -dw / 2, -dw / 2, dw, dw);
    g.globalCompositeOperation = 'source-over'; g.globalAlpha = 0.92;
    const sw = dw * 1.14;
    g.drawImage(enemySprite(shape, '#bff4ff', logical, 'ice'), -sw / 2, -sw / 2, sw, sw);
    const a = time * 1.3 + e.seed, rr = sw * 0.3, s = 2.5 + 1.5 * Math.abs(Math.sin(time * 3 + e.seed));
    const sx = Math.cos(a) * rr, sy = Math.sin(a) * rr;
    g.globalCompositeOperation = 'lighter'; g.globalAlpha = 0.9;
    g.strokeStyle = '#ffffff'; g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(sx - s, sy); g.lineTo(sx + s, sy); g.moveTo(sx, sy - s); g.lineTo(sx, sy + s); g.stroke();
    g.restore();
  }
  // fx-3 骤融: the ice shell melts into fire over ~0.5 s (e.thawT 1 -> 0, set by FX): it swells, goes orange-hot
  // from the bottom up and fades, leaving the sprite with an orange glow.
  function drawThaw(g, e, x, y, dw, logical, shape, rot) {
    const k = e.thawT, m = 1 - k;
    g.save();
    g.translate(x, y); if (rot) g.rotate(rot);
    const sw = dw * (1.14 + m * 0.3);
    g.globalAlpha = 0.85 * k * k;
    g.drawImage(enemySprite(shape, '#bff4ff', logical, 'ice'), -sw / 2, -sw / 2, sw, sw);
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = Math.sin(Math.min(1, m * 1.3) * Math.PI) * 0.55;
    g.drawImage(enemySprite(shape, '#ff7a1a', logical, 'tint'), -sw / 2, -sw / 2, sw, sw);
    g.globalAlpha = 0.5 * k;
    g.drawImage(C().glow('#ff8a2a'), -dw * 0.8, -dw * 0.8 - m * dw * 0.3, dw * 1.6, dw * 1.6);
    g.restore();
  }
  function shieldChip(g, x, y, v) {
    const txt = String(v);
    g.font = G.font(10, '900');
    const w = g.measureText(txt).width + 17, h = 14;
    g.save();
    g.fillStyle = 'rgba(12,40,90,0.94)'; g.strokeStyle = '#5ab8ff'; g.lineWidth = 1;
    g.beginPath(); g.roundRect ? g.roundRect(x, y - h / 2, w, h, 7) : g.rect(x, y - h / 2, w, h); g.fill(); g.stroke();
    glyph(g, 'shield', x + 7, y, 8, '#9fd4ff');
    g.fillStyle = '#e6f4ff'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText(txt, x + 12, y + 0.5);
    g.restore();
    return { x, y: y - h / 2, w, h };
  }

  function easeOutBack(t) { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); }
  function easeInOut(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

  // Current animated position of an enemy view (handles move tweens and attack lunge)
  const shieldAnim = { k: 0, t: 0 };
  const depthBuf = [], depthY = new Map();
  function depthOrder(L, list) {
    depthBuf.length = 0; depthY.clear();
    for (let i = 0; i < list.length; i++) { const e = list[i]; depthBuf.push(e); depthY.set(e, enemyPos(L, e).y + (e.dying > 0 ? -0.5 : 0)); }
    depthBuf.sort((a, b) => depthY.get(a) - depthY.get(b) || a.col - b.col);
    return depthBuf;
  }
  function enemyPos(L, e) {
    let p = G.Layout.cellCenter(L, e.col, e.row);
    if (e.mv) {
      const a = G.Layout.cellCenter(L, e.mv.from.col, e.mv.from.row);
      const k = easeInOut(Math.min(1, e.mv.t / e.mv.dur));
      p = { x: a.x + (p.x - a.x) * k, y: a.y + (p.y - a.y) * k };
    }
    if (e.lunge > 0 && !HI()) {
      const k = Math.sin(e.lunge * Math.PI) * 0.35 * L.board.cell; // m5c lunge (画质 低)
      const dx = L.player.x - p.x, dy = L.player.y - p.y, d = Math.hypot(dx, dy) || 1;
      p = { x: p.x + dx / d * k, y: p.y + dy / d * k };
    } else if (e.lunge > 0 && !(SHIP() && SHIP().rigid(e.defObj))) {
      // Ship recoil belongs to the hull only; keep the label anchor fixed.
      // visual-1: wind-up (pull back) then the lunge at the base and the spring back
      const q = e.lunge, u = (q - 0.3) / 0.7;
      const k = (q < 0.3 ? -0.1 * Math.sin(q / 0.3 * Math.PI / 2) : -0.1 * (1 - u) + 0.45 * Math.sin(u * Math.PI)) * L.board.cell;
      const dx = L.player.x - p.x, dy = L.player.y - p.y, d = Math.hypot(dx, dy) || 1;
      p = { x: p.x + dx / d * k, y: p.y + dy / d * k };
    }
    // knockback along the impact direction (fast out, spring back)
    if (e.knock > 0) { const k = Math.sin(e.knock * Math.PI * 0.5) * L.board.cell * 0.13; p = { x: p.x + (e.kdx || 0) * k, y: p.y + (e.kdy != null ? e.kdy : -0.5) * k }; }
    return p;
  }

  // pattern index: def.lowPattern (bosses-1: the old bosses pin 0, advisor must-fix 5), a numeric def.pattern (boss
  // defs use `pattern` for their action list - never read that as an index), else order of appearance among enemy defs
  // sharing the same shape
  let patIdx = null, patN = -1;
  function patternOf(def) {
    if (def.lowPattern != null) return def.lowPattern | 0;
    if (def.pattern != null && !Array.isArray(def.pattern)) return def.pattern | 0;
    const all = Object.assign({}, (G.Demo && G.Demo.enemies) || {}, (G.Data && G.Data.enemies) || {});
    const ids = Object.keys(all);
    if (!patIdx || patN !== ids.length) {
      patIdx = {}; patN = ids.length;
      const per = {};
      for (const id of ids) { const sh = all[id].shape || 'diamond'; per[sh] = (per[sh] || 0); patIdx[id] = per[sh]++; }
    }
    return patIdx[def.id] || 0;
  }
  function hash(n) { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); }
  function outlined(g, txt, x, y, size, color, align) {
    g.font = G.font(size, '800'); g.textAlign = align || 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
    g.lineWidth = 3; g.strokeStyle = 'rgba(8,2,18,0.95)'; g.strokeText(txt, x, y);
    g.fillStyle = color; g.fillText(txt, x, y);
  }
  function traitName(t) { return typeof t === 'string' ? t : t && (t.id || t.type || t.name) || ''; }
  function drawTraits(g, e, x, y, r, cell, time, color) {
    const tr = e.traits && e.traits.length ? e.traits : (e.defObj.traits || []);
    if (!tr.length) return;
    const art = ART() && ART().has(e.defObj);
    g.save();
    for (const t0 of tr) {
      const t = traitName(t0);
      if (t === 'explodeOnDeath') {
        // fuse: orange sparking dot on top
        const fx = x + r * 0.5, fy = y - r * 0.72;
        g.strokeStyle = '#ffb04a'; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(x + r * 0.2, y - r * 0.45); g.quadraticCurveTo(x + r * 0.55, y - r * 0.5, fx, fy); g.stroke();
        g.globalCompositeOperation = 'lighter';
        const s = 9 + 4 * Math.sin(time * 16 + e.seed);
        g.drawImage(C().glow('#ffb04a'), fx - s / 2, fy - s / 2, s, s);
        g.globalCompositeOperation = 'source-over';
      } else if (art && (t === 'split' || t === 'armor' || t === 'armored')) {
        // visual-1: the art already shows the crack / the plates; armour keeps a small steel plate badge with its value
        if (t !== 'split') {
          const ax = x + r * 0.78, ay = y + r * 0.2, v = e.armor != null ? e.armor : e.defObj.armor || 1;
          g.fillStyle = 'rgba(20,24,44,0.92)'; g.strokeStyle = '#c8d0ff'; g.lineWidth = 1.2;
          g.beginPath(); for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3; g[i ? 'lineTo' : 'moveTo'](ax + Math.cos(a) * 7, ay + Math.sin(a) * 7); } g.closePath(); g.fill(); g.stroke();
          outlined(g, v, ax, ay + 0.5, 9, '#e6eaff', 'center');
        }
      } else if (t === 'split') {
        g.strokeStyle = 'rgba(255,255,255,0.75)'; g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(x - r * 0.05, y - r * 0.55); g.lineTo(x + r * 0.08, y - r * 0.15); g.lineTo(x - r * 0.06, y + r * 0.1); g.lineTo(x + r * 0.05, y + r * 0.5); g.stroke();
      } else if (t === 'armor' || t === 'armored') {
        g.strokeStyle = Col.rgba('#c8d0ff', 0.8); g.lineWidth = 1.4;
        g.strokeRect(x - r * 0.95, y - r * 0.95, r * 1.9, r * 1.9);
        g.strokeRect(x - r * 0.83, y - r * 0.83, r * 1.66, r * 1.66);
      } else if (t === 'heal' || t === 'healer' || t === 'regen') {
        const hx = x - r * 0.7, hy = y + r * 0.55;
        g.fillStyle = '#6dff9a';
        g.fillRect(hx - 4.5, hy - 1.5, 9, 3); g.fillRect(hx - 1.5, hy - 4.5, 3, 9);
      } else if (t === 'summon' || t === 'summoner') {
        g.fillStyle = color; g.globalCompositeOperation = 'lighter';
        for (let i = 0; i < 3; i++) { const a = time * 2.2 + i * 2.094; g.beginPath(); g.arc(x + Math.cos(a) * r * 1.05, y + Math.sin(a) * r * 1.05, 2.2, 0, Math.PI * 2); g.fill(); }
        g.globalCompositeOperation = 'source-over';
      } else if (t === 'slow') {
        g.fillStyle = 'rgba(160,200,255,0.8)';
        g.fillRect(x - r * 0.5, y + r * 0.78, r, 2);
      }
    }
    g.restore();
  }

  // fx-3: 6 unit slots (balance-2 cap 8 -> 6), 3 per side flanking the player: an inner pair stacked with more room
  // (y ±17) and one outer slot on the centre line, alternating right / left so the bar fills symmetrically.
  // Outer edge stays clear of the piles (x <= 108) and the end-turn button (x >= 278).
  const SLOT_ORDER = [[1, 0, -1], [-1, 0, -1], [1, 0, 1], [-1, 0, 1], [1, 1, 0], [-1, 1, 0]];
  function unitSlot(L, i) {
    const s = SLOT_ORDER[i % SLOT_ORDER.length], p = L.player;
    return { x: p.x + s[0] * (s[1] ? 66 : 42), y: p.y + s[2] * 17 };
  }
  function crown(g, x, y, w, color) {
    g.save();
    g.fillStyle = color; g.strokeStyle = 'rgba(8,2,18,0.9)'; g.lineWidth = 1.5; g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(x - w / 2, y + w * 0.3); g.lineTo(x - w / 2, y - w * 0.15); g.lineTo(x - w / 4, y + w * 0.08); g.lineTo(x, y - w * 0.32);
    g.lineTo(x + w / 4, y + w * 0.08); g.lineTo(x + w / 2, y - w * 0.15); g.lineTo(x + w / 2, y + w * 0.3); g.closePath();
    g.stroke(); g.fill();
    g.restore();
  }
  // bosses-1: the phase pips of a phase boss (the current one lit), inside its name plate right of the name (boss1-n
  // hud-overlap: below the plate they reached the labels of the enemy in the next row)
  const PIP_SP = 9, PIP_R = 3;
  function bossPhasePips(g, x, y, phase, total, color) {
    g.save();
    for (let i = 0; i < total; i++) {
      const px = x + (i - (total - 1) / 2) * PIP_SP;
      g.beginPath(); g.arc(px, y, PIP_R, 0, Math.PI * 2);
      g.fillStyle = i + 1 === phase ? color : i + 1 < phase ? 'rgba(120,110,140,0.9)' : 'rgba(10,4,20,0.9)';
      g.fill(); g.strokeStyle = i + 1 === phase ? '#ffffff' : color; g.lineWidth = 1; g.stroke();
    }
    g.restore();
  }
  // bosses-1 march: the stagger gauge (an arc on the boss's left: damage taken this round / the push-back line, with
  // "lost/need"; gold + 击退! once reached) and the next move (a chevron on its right: down = advance, up = pushed back)
  // hotfix-bosses1: 击退! and the chevron follow the UI's next-turn forecast `fc` ({dir}, G.Forecast via battle-ui):
  // 击退! / up only when the engine really pushes it back, down only when it really advances, no chevron otherwise
  // ang (3D 阶段 1): the screen angle of the boss's column (its projected direction, 0 = straight down) - the chevron
  // points along it; ty0 / tx0: where the read-out starts (default y + 2 / inside the sprite's left edge); mx / my
  // (3D 阶段 1 验收修正): where the chevron sits (its box's centre x, its top + 6.5; default the sprite's upper right)
  function staggerGauge(g, e, x, y, r0, time, cell, fc, ang, ty0, tx0, mx, my) {
    const need = e.need || 0;
    if (!(need > 0)) return;
    const lost = Math.max(0, (e.hpMark != null ? e.hpMark : e.hp) - e.hp), k = Math.min(1, lost / need), done = !!(fc && fc.dir < 0);
    const rr = r0 * 1.02, a0 = Math.PI * 0.62, a1 = Math.PI * 1.38;
    g.save();
    g.lineCap = 'round';
    g.strokeStyle = 'rgba(10,4,20,0.85)'; g.lineWidth = 6;
    g.beginPath(); g.arc(x, y, rr, a0, a1); g.stroke();
    g.strokeStyle = done ? '#ffd23f' : '#ffb43a'; g.lineWidth = 3.5;
    if (k > 0) { g.beginPath(); g.arc(x, y, rr, a1 - (a1 - a0) * k, a1); g.stroke(); }
    // read-out inside the sprite's left edge, next to the arc (boss1-n hud-overlap: outside the sprite it sat on the hp
    // bar / number of the enemy in the next column)
    const tx = tx0 != null ? tx0 : x - rr + 5, ty = ty0 != null ? ty0 : y + 2;
    outlined(g, done ? '击退!' : lost + '/' + need, tx, ty, 10, done ? '#ffd23f' : '#ffe0b0', 'left');
    labText(g, 'stagger', e.uid, done ? '击退!' : lost + '/' + need, tx, ty);
    // next move chevron
    // inside the right edge (same reason), and left of the status row of the enemy in the next column (x + 0.62 cell)
    // hotfix-bosses1: the up chevron (pushed back) sits in the same 13 x 15 box as the down one, 3 px further in than
    // before: now that it follows the forecast it also shows in row 6 / beside a row-6 「下回合自爆」 warning
    const cx = mx != null ? mx : x + Math.min(rr - 7, cell * 0.62 - 9) - 3, up = done, bob = Math.sin(time * 5) * 2;
    if (my != null) y = my; else y -= r0 * 0.5; // upper right: clear of the armour badge
    if (!fc || !fc.dir) { g.restore(); return; }
    g.strokeStyle = up ? '#ffd23f' : '#ff5a78'; g.lineWidth = 2.4;
    lab(g, 'march', e.uid, cx - 6.5, y + bob - 4.5, 13, 15);
    if (ang) { const oy = y + bob + 3; g.translate(cx, oy); g.rotate(-ang); g.translate(-cx, -oy); }
    g.beginPath();
    for (const o of [0, 6]) {
      const yy = y + (up ? 6 - o : o) + bob;
      g.moveTo(cx - 5, yy + (up ? 3 : -3)); g.lineTo(cx, yy + (up ? -2 : 2)); g.lineTo(cx + 5, yy + (up ? 3 : -3));
    }
    g.stroke();
    g.restore();
  }
  // boss intent plate (pattern step): [name] [sword N] [summon xN] [shield N]
  function intentPlate(g, L, x, y, it, color, time, delayed) {
    const a = it.action || {};
    const parts = [];
    if (delayed) parts.push({ k: 'rewind', v: '延后', c: TIME_COL }); // time1 E5: this move comes a turn late
    if (a.attack) parts.push({ k: 'sword', v: a.attack, c: '#ff5a78' });
    if (a.summon && a.summon.length) parts.push({ k: 'summon', v: '×' + a.summon.length, c: '#ff8af0' });
    if (a.shieldSelf) parts.push({ k: 'shield', v: a.shieldSelf, c: '#9fd4ff' });
    if (a.shieldAll) parts.push({ k: 'shield', v: '全体' + a.shieldAll, c: '#9fd4ff' });
    const name = it.name || a.name || '';
    g.font = G.font(11, '900');
    let w = 10;
    const widths = parts.map(p => { const tw = g.measureText(String(p.v)).width + 18; w += tw; return tw; });
    g.font = G.font(10, '800');
    const nw = name ? g.measureText(name).width + 10 : 0;
    w = Math.max(w, nw + 8, 30);
    const h = name ? 30 : 18;
    const bx = Math.max(4, Math.min(L.W - w - 4, x - w / 2)), by = y - h;
    const fresh = Math.max(0, 1 - (time - (it.at || 0)) * 2);
    g.save();
    g.fillStyle = 'rgba(14,4,22,0.92)';
    g.beginPath(); g.roundRect ? g.roundRect(bx, by, w, h, 6) : g.rect(bx, by, w, h); g.fill();
    g.strokeStyle = parts.some(p => p.k === 'sword') ? '#ff3b5c' : color; g.lineWidth = 1.2 + fresh * 2; g.stroke();
    let cy = by + h - 9;
    if (name) { outlined(g, name, bx + w / 2, by + 8, 10, '#ffe0f0', 'center'); }
    let cx = bx + (w - widths.reduce((a, b) => a + b, 0)) / 2 + 4;
    parts.forEach((p, i) => {
      if (p.k === 'summon') { g.fillStyle = p.c; for (let k = 0; k < 3; k++) { g.beginPath(); g.arc(cx + 2 + k * 3, cy, 1.8, 0, Math.PI * 2); g.fill(); } }
      else glyph(g, p.k, cx + 5, cy, 10, p.c);
      outlined(g, p.v, cx + 13, cy + 0.5, 11, '#ffffff', 'left');
      cx += widths[i];
    });
    g.restore();
    return { x: bx, y: by, w, h };
  }

  // 3D 阶段 1 验收修正 (docs/design/3d.md): the labels of a standing enemy on the perspective board - screen space,
  // never scaled, laid out as on the release build, in two groups:
  //   head (above the sprite): a boss's crown with its "+n" and the intent plate above them; an elite's crown; the 自爆
  //         warning
  //   feet (under the sprite, top to bottom): the hp line (a boss: number over a wide bar; else bar + number), a boss's
  //         name plate (+ phase pips), the status row (shield chip + icons; a boss's is centred and wraps to a 2nd line
  //         rather than showing "…"), a marching boss's read-out + next-move chevron, the attack number / ⚔ plate / "+n"
  //         (at the status row's right end when they fit, else a line of their own), and last a boss's intent plate when
  //         there is no room for it above the crown under the queue strip
  // Around its own sprite (the opaque box of its art over its animation: stand() / artBox): a normal / elite's hp line
  // stays out of the top 75 % of the box; a boss's labels stay out of the box's central 40 % x 40 % and cover <= ~7.5 %
  // of it (board3d-labels L2 / L3: the feet group may reach a little into the bottom of the box, no further).
  // plan3D measures the groups (rects relative to the group's anchor: a feet group's top, a head group's bottom);
  // placeLabels3D places them - bosses first, then the feet groups far rows first, then the head groups - each where it
  // belongs unless that meets a label already placed, else at the nearest free place in its range (a feet group: lower
  // down, or above the head when the feet are taken; a head group: higher, or lower into its own sprite's top), so the
  // labels of different enemies (hud-overlap R3) and of one enemy (R3s / L1) never meet; draw3D draws them there.
  const EPS3 = 0.3;
  function intentSize(g, it) {
    const a = it.action || {}, vs = [];
    if (a.attack) vs.push(a.attack);
    if (a.summon && a.summon.length) vs.push('×' + a.summon.length);
    if (a.shieldSelf) vs.push(a.shieldSelf);
    if (a.shieldAll) vs.push('全体' + a.shieldAll);
    const name = it.name || a.name || '';
    g.font = G.font(11, '900');
    let w = 10;
    for (const v of vs) w += g.measureText(String(v)).width + 18;
    g.font = G.font(10, '800');
    const nw = name ? g.measureText(name).width + 10 : 0;
    return { w: Math.max(w, nw + 8, 30), h: name ? 30 : 18 };
  }
  // the box of the art around its rest position, over its animation (pulse 3 %, hover bob 0.04 sprite cell): tHi / bLo
  // the highest top / lowest bottom it reaches, tLo / bHi the lowest top / highest bottom (a margin under the one-moment
  // box), x0 / x1 its widest sides; area: the smallest area it has; head: the top of its body at the top of the bob
  // (one moment's box: a flame / rattling part may reach above it)
  function artExtent(st) {
    const ab = st.ab, ax = ab.all, d = st.dwR, bob = st.sc * 0.04;
    return {
      tHi: st.cy - ax.t * d * 1.03 - bob, tLo: st.cy - ab.t * d * 0.95 + bob,
      bLo: st.cy + Math.max(ab.b, ax.b) * d * 1.03 + bob, bHi: st.cy + ab.b * d * 0.95 - bob,
      x0: st.cx - ax.l * d * 1.03, x1: st.cx + ax.r * d * 1.03, head: st.cy - ab.t * d - bob,
      area: (ab.l + ab.r) * d * 0.95 * (ab.t + ab.b) * d * 0.95,
    };
  }
  function plan3D(g, L, model, e, def, tier, st, sz, frozen) {
    const LO = G.Layout, cw = L.board.cell * LO.rowScale(L, st.vr), lastRow = L.board.rows - 1;
    const slotY = L.board.slot ? L.board.slot.y : L.board.y;
    const boss = tier === 'boss', x = st.cx, ext = artExtent(st);
    const trs = e.traits && e.traits.length ? e.traits : (def.traits || []);
    let it = model.intents && model.intents[e.uid];
    if (it && boss) it = liveIntent(e.uid, it);
    const thr = R.threats && !it ? R.threats.get(e.uid) : null;
    const warn = !frozen && trs.indexOf('selfDestruct') >= 0 && e.row >= lastRow - 1;
    let spawnN = 0;
    if (!frozen && trs.indexOf('spawner') >= 0) {
      const max = def.spawnMax != null ? def.spawnMax : Infinity, left = max - (e.spawned || 0);
      spawnN = Math.max(0, Math.min(def.spawnCount != null ? def.spawnCount : 1, left));
    }
    const atk = thr == null && (e.row === lastRow || def.ranged || e.ranged) && !frozen && !it ? (e.atk != null ? e.atk : def.atk) : 0;
    const xs = x - cw * 0.46, xr = x + cw * 0.46;
    g.font = G.font(10, '900');
    const chipW = e.shield > 0 ? g.measureText(String(e.shield)).width + 17 : 0;
    let rightW = 0;
    if (thr != null) { g.font = G.font(11, '900'); rightW = Math.max(18.5, g.measureText(String(thr)).width + 15); }
    else if (atk) { g.font = G.font(11, '800'); rightW = Math.max(18.5, g.measureText(String(atk)).width); }
    else if (spawnN && !boss) { g.font = G.font(11, '800'); rightW = g.measureText('+' + spawnN).width; }
    // status icons: [key, drawn width] (glyph + number: the rect the probe records), 18 px apart
    const stats = [];
    g.font = G.font(10, '800');
    for (const k of STATUS_KEYS.concat(Object.keys(e.status).filter(k => !STATUS_COLOR[k]))) if (e.status[k] > 0) stats.push([k, 10.5 + g.measureText(snum(e, k)).width + 1.5]);
    const dotsW = g.measureText('…').width;
    const pl = { cw, x, xs, xr, it, thr, warn, spawnN, atk, chipW, rightW, boss, tier, slotY, ext, rows: [] };
    const F = { rel: [] }, H = { rel: [] };
    pl.F = F; pl.H = H;
    const R4 = (x0, x1, y0, y1) => ({ x0, x1, y0, y1 });
    let cur = 0;
    // ---- feet: the hp line
    if (e.maxHp > 0) {
      const hpTxt = String(Math.max(0, Math.ceil(e.hp)));
      const bw = boss ? st.sc * 0.62 * Math.min(1.3, sz) : cw * (tier === 'normal' ? 0.4 : 0.46);
      const bx = boss ? x - bw / 2 : x - bw / 2 - cw * 0.08;
      pl.hp = { bw, bx, txt: hpTxt };
      if (boss) {
        g.font = G.font(11, '800');
        const nw = g.measureText(hpTxt).width;
        pl.hp.by = 12.6;
        F.rel.push(R4(x - nw / 2, x + nw / 2, 0, 13.2), R4(bx - 1, bx + bw + 1, 11.6, 16.6));
        cur = 16.6;
      } else {
        g.font = G.font(10, '800');
        const nw = g.measureText(hpTxt).width;
        pl.hp.by = 4.5;
        F.rel.push(R4(bx - 1, bx + bw + 1, 3.5, 8.5), R4(bx + bw + 2.5, bx + bw + 2.5 + nw, 0, 12));
        cur = 12;
      }
    }
    // ---- feet: a boss's name plate (+ phase pips)
    if (boss && def.name) {
      g.font = G.font(10, '800');
      const pt = e.phase ? e.phaseTotal || 3 : 0, pipsW = pt ? (pt - 1) * PIP_SP + 2 * PIP_R : 0;
      const nw = g.measureText(def.name).width + 12, tw = nw + (pipsW ? pipsW + 5 : 0);
      const top = cur ? cur + 1.5 : 0;
      pl.name = { nw, tw, pt, pipsW, y: top + 7 };
      F.rel.push(R4(x - tw / 2, x + tw / 2, top, top + 14));
      cur = top + 14;
    }
    // ---- feet: the status row (+ the right item at its end when it fits)
    const items = [];
    if (chipW) items.push({ k: 'shield', w: chipW, adv: chipW + 2 });
    for (const [k, w] of stats) items.push({ k, w, adv: 18 });
    if (boss) {
      // centred, up to 2 lines as wide as the sprite (at least 2 cells' worth), "…" only past that
      const W = Math.max(cw * 0.92, Math.min(2 * cw, ext.x1 - ext.x0));
      const lines = [];
      let ln = [], lw = 0;
      for (const q of items) {
        const nwid = ln.length ? lw - ln[ln.length - 1].w + ln[ln.length - 1].adv + q.w : q.w;
        if (ln.length && nwid > W) { lines.push(ln); ln = []; lw = 0; }
        lw = ln.length ? lw - ln[ln.length - 1].w + ln[ln.length - 1].adv + q.w : q.w;
        ln.push(q);
      }
      if (ln.length) lines.push(ln);
      if (lines.length > 2) {
        const keep = lines.slice(0, 2), last = keep[1];
        // "…" at the end of the 2nd line, in place of what does not fit
        const width = (arr) => arr.reduce((s, q, i) => s + (i < arr.length - 1 ? q.adv : q.w), 0);
        while (last.length > 1 && width(last) + 1 + dotsW > W) last.pop();
        last.more = true;
        lines.length = 0; lines.push(...keep);
      }
      for (const lq of lines) {
        let w = lq.reduce((s, q, i) => s + (i < lq.length - 1 ? q.adv : q.w), 0);
        if (lq.more) w += 1 + dotsW;
        const top = cur ? cur + 1.5 : 0, ys = top + 7;
        const lx = Math.max(2, Math.min(L.W - 2 - w, x - w / 2));
        pl.rows.push({ items: lq, x: lx, y: ys, more: !!lq.more });
        F.rel.push(R4(lx, lx + w, top, top + 14));
        cur = top + 14;
      }
    } else {
      // from the cell's left edge (chip, icons) to its right edge (the right item), "…" when the icons do not fit
      const lim0 = xr;
      let ix = xs + (chipW ? chipW + 2 : 0), end = chipW ? xs + chipW : -Infinity;
      const fit = (lim) => {
        let i = 0, xx = ix, e2 = end;
        for (; i < stats.length; i++) {
          const w = stats[i][1], last = i === stats.length - 1;
          if (xx + w > lim || (!last && xx + 18 + 1 + dotsW > lim)) break;
          e2 = xx + w; xx += 18;
        }
        return { n: i, end: i < stats.length ? xx + 1 + dotsW : e2 };
      };
      let f = fit(rightW ? xr - rightW - 1 : lim0);
      pl.rightOn1 = !rightW || (f.n === stats.length && (stats.length ? f.end : chipW ? xs + chipW : -Infinity) <= xr - rightW - 1);
      if (!pl.rightOn1) f = fit(lim0);
      if (chipW || stats.length || (rightW && pl.rightOn1)) {
        const top = cur ? cur + 1 : 0, ys = top + 7;
        pl.rows.push({ x: ix, y: ys, n: f.n });
        const rs = [];
        if (chipW) rs.push(R4(xs, xs + chipW, top, top + 14));
        if (stats.length) rs.push(R4(ix, f.end, ys - 6, ys + 6));
        if (rightW && pl.rightOn1) { rs.push(R4(xr - rightW, xr, ys - 6.6, ys + 6.6)); pl.yR = ys; }
        F.rel.push(...rs);
        cur = top + 14;
      }
      if (rightW && !pl.rightOn1) {
        const top = cur + 1, ys = top + 7;
        F.rel.push(R4(xr - rightW, xr, ys - 6.6, ys + 6.6)); pl.yR = ys;
        cur = top + 14;
      }
    }
    // (a boss's attack number / ⚔ plate - no intent: a line of its own under the status row)
    if (boss && rightW) {
      const top = cur ? cur + 1.5 : 0, ys = top + 7;
      F.rel.push(R4(xr - rightW, xr, ys - 6.6, ys + 6.6)); pl.yR = ys;
      cur = top + 14;
    }
    // ---- feet: a marching boss's read-out (lost / need, 击退!) + next-move chevron, side by side
    pl.stag = boss && !frozen && trs.indexOf('march') >= 0 && e.need > 0;
    if (pl.stag) {
      const lost = Math.max(0, (e.hpMark != null ? e.hpMark : e.hp) - e.hp);
      g.font = G.font(10, '800');
      const tw = Math.max(g.measureText('击退!').width, g.measureText(lost + '/' + e.need).width);
      const top = cur ? cur + 1.5 : 0, w = tw + 4 + 13;
      const tx = x - w / 2;
      pl.stagL = { tx, ty: top + 9.5, mx: tx + tw + 4 + 6.5, my: top + 6.5 };
      F.rel.push(R4(tx, tx + tw, top + 3.5, top + 15.5), R4(tx + tw + 4, tx + tw + 17, top, top + 19));
      cur = top + 19;
    }
    // ---- head: crown (+ "+n"), the 自爆 warning; a boss's intent above its crown when there is room
    let hb = 0;
    if (boss) {
      pl.crownY = -6.2;
      H.rel.push(R4(x - 9.75, x + 9.75, -12.7, 0));
      if (spawnN) { g.font = G.font(11, '800'); const sw = g.measureText('+' + spawnN).width; H.rel.push(R4(x + 14, x + 14 + sw, -12.8, 0.4)); }
      hb = -12.8;
    } else {
      if (tier === 'elite') { pl.crownY = -4.35; H.rel.push(R4(x - 6.75, x + 6.75, -8.94, 0)); hb = -8.94; }
      if (warn) {
        g.font = G.font(10, '800');
        const wt = e.row >= lastRow ? '自爆!' : '下回合自爆', ww = g.measureText(wt).width;
        pl.warnY = hb - (hb ? 1 : 0) - 6; pl.warnT = wt;
        H.rel.push(R4(x - ww / 2, x + ww / 2, pl.warnY - 6, pl.warnY + 6));
        hb = pl.warnY - 6;
      }
    }
    // the intent plate: above the crown while it stays under the queue strip (head at its place), else last in the feet
    if (it) {
      const is = intentSize(g, it), bx = Math.max(4, Math.min(L.W - is.w - 4, x - is.w / 2));
      pl.itSize = is;
      const top0 = Math.max(slotY + 1 - hb, ext.head - 1) + hb - 2 - is.h;
      pl.itAbove = boss && top0 >= slotY + 1;
      if (pl.itAbove || !boss) {
        // (a normal enemy with an intent: none in the game; drawn above its head like a boss's)
        pl.itRel = { g: 'H', y: hb - 2 };
        H.rel.push(R4(bx, bx + is.w, hb - 2 - is.h, hb - 2));
        hb = hb - 2 - is.h;
      } else {
        const top = cur ? cur + 2 : 0;
        pl.itRel = { g: 'F', y: top + is.h };
        F.rel.push(R4(bx, bx + is.w, top, top + is.h));
        cur = top + is.h;
      }
    }
    F.h = cur; H.h = -hb;
    return pl;
  }
  // overlap beyond EPS3 on both axes
  const hit3 = (a, b) => Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > EPS3 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > EPS3;
  // place one group: at pref when free, else the free place nearest to it in [lo, hi] (alt: a second range, scored
  // with a penalty); none free -> pref
  function place3D(placed, grp) {
    if (!grp.rel.length) { grp.a = grp.pref; return; }
    const at = (a) => grp.rel.map((r) => ({ x0: r.x0, x1: r.x1, y0: r.y0 + a, y1: r.y1 + a }));
    const free = (a) => { const rs = at(a); return !rs.some((r) => placed.some((p) => hit3(r, p))); };
    let best = null, bs = Infinity;
    const tryA = (a, lo, hi, pref, pen) => {
      if (!(a >= lo - 1e-6 && a <= hi + 1e-6)) return;
      const s = Math.abs(a - pref) + pen;
      if (s < bs && free(a)) { best = a; bs = s; }
    };
    const ranges = [[grp.lo, grp.hi, grp.pref, 0]];
    if (grp.alt) ranges.push(grp.alt);
    for (const [lo, hi, pref, pen] of ranges) {
      tryA(Math.max(lo, Math.min(hi, pref)), lo, hi, pref, pen);
      for (const p of placed) for (const r of grp.rel) {
        if (!(Math.min(p.x1, r.x1) - Math.max(p.x0, r.x0) > EPS3)) continue;
        tryA(p.y0 - r.y1 - EPS3, lo, hi, pref, pen);
        tryA(p.y1 - r.y0 + EPS3, lo, hi, pref, pen);
      }
    }
    grp.a = best != null ? best : Math.max(grp.lo, Math.min(grp.hi, grp.pref));
    placed.push(...at(grp.a));
  }
  // the area of a group's rects inside a box (rects of one group overlap little: a sum)
  function cover3D(grp, a, box) {
    let s = 0;
    for (const r of grp.rel) {
      const w = Math.min(r.x1, box.x1) - Math.max(r.x0, box.x0), h = Math.min(r.y1 + a, box.y1) - Math.max(r.y0 + a, box.y0);
      if (w > 0 && h > 0) s += w * h;
    }
    return s;
  }
  // bosses first (their groups are the largest and stay at the boss), then the feet groups far rows first (a nearer
  // one has room to move down), then the head groups. A feet group never reaches past the board's near edge (the
  // units / base / pip tray are below it: hud-overlap R4), a head group never into the queue strip
  // 阶段 1 帧时修正: the layout is the same frame after frame while nothing it reads changes (an idle board), so it is
  // kept and re-used. The key holds every input of plan3D / placeLabels3D: the layout (L, its size, the near edge y),
  // the language and font, and per enemy (in draw order) its uid, def (phase), skip flags, where it stands (stand():
  // move / lunge / knock / clamps), hp, shield, statuses, traits, spawn / march counters, attack, its intent (a boss's
  // live one) and its 战况 threat number. Any difference -> laid out again.
  const lab3 = { L: null, key: [], tmp: [], plans: null, font: '' };
  function labelKey3D(k, L, model, ord, nearY, sts) {
    const I = G.I18n, thrs = R.threats, ints = model.intents;
    k.length = 0;
    k.push(L.W, L.scale, L.board.cell, L.board.y, L.board.rows, L.board.slot ? L.board.slot.y : -1, nearY, I ? I.lang : '', G.FONT, ord.length);
    for (let i = 0; i < ord.length; i++) {
      const e = ord[i];
      k.push(e.uid);
      if (e.dying > 0 || e.spawnT < 0.6) { k.push(-1); continue; }
      const def = e.phase > 1 ? phaseDef(e.defObj, e.phase) : e.defObj, sz = sizeOf(e, def), st = sts && sts[i] || stand(L, e, def, sz);
      const tr = e.traits;
      k.push(def, sz, st.cx, st.cy, st.sc, st.dwR, st.vr, e.row, e.col, e.hp, e.maxHp, e.shield, e.status.freeze > 0,
        tr, tr ? tr.length : -1, e.spawned, e.need, e.hpMark, e.phase, e.phaseTotal, e.atk, e.ranged);
      for (const s in e.status) if (e.status[s] > 0) k.push(s, e.status[s]);
      const it0 = ints && ints[e.uid], it = it0 && def.tier === 'boss' ? liveIntent(e.uid, it0) : it0;
      if (it) {
        const a = it.action || {};
        k.push(it0, it.name, a.name, a.attack, a.summon ? a.summon.length : -1, a.shieldSelf, a.shieldAll);
      } else k.push(null);
      k.push(thrs ? thrs.get(e.uid) : undefined, '|');
    }
    return k;
  }
  function placeLabels3D(g, L, model, ord, sts) {
    const nearY = G.Layout.pt(L, 0, L.board.rows, 0).y;
    const k = labelKey3D(lab3.tmp, L, model, ord, nearY, sts), old = lab3.key;
    let same = lab3.plans && lab3.L === L && k.length === old.length;
    for (let i = 0; same && i < k.length; i++) if (!Object.is(k[i], old[i])) same = false;
    if (same) { g.font = lab3.font; return lab3.plans; }
    lab3.tmp = old; lab3.key = k; lab3.L = L;
    lab3.plans = layLabels3D(g, L, model, ord, nearY, sts);
    lab3.font = g.font;
    return lab3.plans;
  }
  function layLabels3D(g, L, model, ord, nearY, sts) {
    const plans = new Map(), placed = [], list = [];
    for (let i = 0; i < ord.length; i++) {
      const e = ord[i];
      if (e.dying > 0 || e.spawnT < 0.6) continue;
      const def = e.phase > 1 ? phaseDef(e.defObj, e.phase) : e.defObj, tier = def.tier || 'normal';
      const sz = sizeOf(e, def), st = sts && sts[i] || stand(L, e, def, sz), pl = plan3D(g, L, model, e, def, tier, st, sz, e.status.freeze > 0);
      list.push({ e, pl, st });
      plans.set(e.uid, pl);
    }
    const topY = (pl) => pl.slotY + 1;
    for (const { pl } of list) {
      const x = pl.ext, F = pl.F, H = pl.H;
      if (pl.boss) {
        // head: just above the art (highest point of its animation); down into the sprite's top while it stays out of
        // the box's core (and the feet group then gives up as much cover)
        const coreTop = 0.7 * x.tHi + 0.3 * x.bHi;
        H.pref = x.head - 1; H.lo = topY(pl) + H.h; H.hi = Math.max(H.lo, coreTop - 1);
        // feet: as high as the box's core and a cover of ~7.5 % of the box allow, at most 12 px into it
        const coreBot = 0.3 * x.tLo + 0.7 * x.bLo + 1;
        F.lo = coreBot; F.hi = Math.max(F.lo, nearY - F.h);
        F.pref = Math.max(coreBot, x.bLo - 12);
      } else {
        const x75 = 0.25 * x.tLo + 0.75 * x.bLo + 1;
        F.pref = x75; F.lo = x75; F.hi = Math.max(x75, nearY - F.h);
        // the feet taken (a boss's feet group in front): above its head, its whole group out of the box
        const ahi = x.tHi - 1 - F.h;
        if (ahi >= topY(pl)) F.alt = [topY(pl), ahi, ahi, 24];
        H.pref = x.head - 1; H.lo = topY(pl) + H.h; H.hi = Math.max(H.lo, 0.5 * (x.tLo + x.bLo));
      }
    }
    for (const { pl } of list) if (pl.boss) {
      const x = pl.ext, box = { x0: x.x0, x1: x.x1, y0: x.tHi, y1: x.bLo };
      place3D(placed, pl.H);
      const budget = 0.075 * x.area - cover3D(pl.H, pl.H.a, box);
      let a = pl.F.pref;
      while (a < x.bLo && cover3D(pl.F, a, box) > budget) a += 0.5;
      pl.F.pref = pl.F.lo = Math.min(Math.max(a, pl.F.lo), pl.F.hi);
      place3D(placed, pl.F);
    }
    const rest = list.filter((q) => !q.pl.boss);
    rest.sort((p, q) => p.st.vr - q.st.vr);
    for (const { pl } of rest) place3D(placed, pl.F);
    for (let i = rest.length - 1; i >= 0; i--) place3D(placed, rest[i].pl.H);
    return plans;
  }
  function draw3D(g, L, model, e, def, st, pl, x, y, r0, sz, time, fcs, frozen, marching, color) {
    const LO = G.Layout, tier = pl.tier, boss = pl.boss, normal = tier === 'normal';
    const cw = pl.cw, xs = pl.xs, xr = pl.xr, x0 = pl.x, Fa = pl.F.a, Ha = pl.H.a;
    drawTraits(g, e, x, y, r0, st.sc, time, color);
    if (e.shield > 0) {
      g.save(); g.globalCompositeOperation = 'lighter';
      g.strokeStyle = 'rgba(90,184,255,0.85)'; g.lineWidth = 2;
      g.beginPath(); g.arc(x, y, st.sc * 0.44 * Math.min(1.3, sz), 0, Math.PI * 2); g.stroke();
      g.restore();
    }
    // hp line
    if (pl.hp) {
      const k = Math.max(0, Math.min(1, e.hp / e.maxHp)), hpTxt = pl.hp.txt, bw = pl.hp.bw, bx = pl.hp.bx, by = Fa + pl.hp.by;
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(bx - 1, by - 1, bw + 2, 5);
      if (e.hpGhost > e.hp) { g.fillStyle = 'rgba(255,255,255,0.75)'; g.fillRect(bx, by, bw * Math.min(1, e.hpGhost / e.maxHp), 3); }
      g.fillStyle = k > 0.5 ? '#5dff9a' : k > 0.25 ? '#ffd44a' : '#ff4a6a';
      g.fillRect(bx, by, bw * k, 3);
      if (boss) { outlined(g, hpTxt, x0, by - 6, 11, '#ffffff', 'center'); labText(g, 'hpNum', e.uid, hpTxt, x0, by - 6); }
      else { outlined(g, hpTxt, bx + bw + 2.5, by + 1.5, 10, k < 1 ? '#ffffff' : '#d8ffe4', 'left'); labText(g, 'hpNum', e.uid, hpTxt, bx + bw + 2.5, by + 1.5); }
      lab(g, 'hpBar', e.uid, bx - 1, by - 1, bw + 2, 5);
    }
    // name plate (+ phase pips)
    if (pl.name) {
      const n = pl.name, tw = n.tw, ny = Fa + n.y;
      g.font = G.font(10, '800');
      g.fillStyle = 'rgba(10,4,20,0.85)'; g.fillRect(x0 - tw / 2, ny - 7, tw, 14);
      g.strokeStyle = color; g.lineWidth = 1; g.strokeRect(x0 - tw / 2 + 0.5, ny - 6.5, tw - 1, 13);
      g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(def.name, x0 - tw / 2 + n.nw / 2, ny + 0.5);
      lab(g, 'name', e.uid, x0 - tw / 2, ny - 7, tw, 14);
      if (n.pipsW) bossPhasePips(g, x0 + tw / 2 - 5 - n.pipsW / 2, ny + 0.5, e.phase, n.pt, color);
    }
    // status row(s)
    const icon = (k, ix, ys) => {
      const v = e.status[k];
      if (STATUS_COLOR[k]) glyph(g, k, ix + 5, ys, 10, STATUS_COLOR[k]);
      else glyph(g, 'gold', ix + 5, ys, 9, '#d8deff');
      if (!STATUS_NONUM[k]) outlined(g, v, ix + 10.5, ys + 1, 10, '#ffffff', 'left');
      if ((HP() && HP().on) || occ) { g.font = G.font(10, '800'); const tw = g.measureText(snum(e, k)).width; lab(g, 'status-' + k, e.uid, ix, ys - 6, 10.5 + tw + 1.5, 12); }
    };
    if (boss) {
      for (const row of pl.rows) {
        let ix = row.x;
        const ys = Fa + row.y;
        for (const q of row.items) {
          if (q.k === 'shield') { const sc = shieldChip(g, ix, ys, e.shield); lab(g, 'shield', e.uid, sc.x, sc.y, sc.w, sc.h); }
          else icon(q.k, ix, ys);
          ix += q.adv;
        }
        if (row.more) { ix += -row.items[row.items.length - 1].adv + row.items[row.items.length - 1].w; outlined(g, '…', ix + 1, ys, 10, '#ffffff', 'left'); labText(g, 'status-more', e.uid, '…', ix + 1, ys); }
      }
    } else if (pl.rows.length) {
      const row = pl.rows[0], ys = Fa + row.y;
      if (pl.chipW) { const sc = shieldChip(g, xs, ys, e.shield); lab(g, 'shield', e.uid, sc.x, sc.y, sc.w, sc.h); }
      let ix = row.x, shown = 0;
      const ks = [];
      for (const k of STATUS_KEYS.concat(Object.keys(e.status).filter(k => !STATUS_COLOR[k]))) if (e.status[k] > 0) ks.push(k);
      for (; shown < row.n; shown++) { icon(ks[shown], ix, ys); ix += 18; }
      if (shown < ks.length) { outlined(g, '…', ix + 1, ys, 10, '#ffffff', 'left'); labText(g, 'status-more', e.uid, '…', ix + 1, ys); }
    }
    // a marching boss: stagger gauge (arc round the sprite), its read-out + the next-move chevron under the status row
    if (boss && marching && !frozen && pl.stagL) {
      const a0 = LO.pt(L, e.col + 0.5, e.row + 0.5, 0), a1 = LO.pt(L, e.col + 0.5, e.row + 1.5, 0), s = pl.stagL;
      staggerGauge(g, e, x, y, r0, time, st.sc, fcs && fcs[e.uid], Math.atan2(a1.x - a0.x, a1.y - a0.y), Fa + s.ty, s.tx, s.mx, Fa + s.my);
    }
    // head: crown (+ "+n" beside a boss's), the 自爆 warning (and its red cell frame on the ground)
    if (boss) {
      const yc = Ha + pl.crownY;
      crown(g, x0, yc, 18, '#ff5ad8'); lab(g, 'crown', e.uid, x0 - 9.75, yc - 18 * 0.32 - 0.75, 19.5, 18 * 0.62 + 1.5);
      if (pl.spawnN) { outlined(g, '+' + pl.spawnN, x0 + 14, yc, 11, '#b6ff6a', 'left'); labText(g, 'spawn', e.uid, '+' + pl.spawnN, x0 + 14, yc); }
    } else if (tier === 'elite') {
      const yc = Ha + pl.crownY;
      crown(g, x0, yc, 12, '#ffcc33'); lab(g, 'crown', e.uid, x0 - 6.75, yc - 12 * 0.32 - 0.75, 13.5, 12 * 0.62 + 1.5);
    }
    if (pl.warn) {
      const blink = 0.5 + 0.5 * Math.sin(time * 12);
      g.save(); g.globalAlpha = 0.5 + 0.5 * blink;
      g.strokeStyle = '#ff3b5c'; g.lineWidth = 2;
      g.beginPath(); LO.quadPath(g, LO.cellQuad(L, e.col, e.row, 2), 6); g.stroke();
      g.restore();
      const wy = Ha + pl.warnY;
      outlined(g, pl.warnT, x0, wy, 10, blink > 0.5 ? '#ff5a78' : '#ffd0d8', 'center');
      labText(g, 'selfDestruct', e.uid, pl.warnT, x0, wy);
    }
    if (def.ranged || e.ranged) {
      const cx0 = x - r0 * 0.95, cy0 = y + r0 * 0.55, cr = 4.5;
      g.save(); g.strokeStyle = '#ff6a80'; g.lineWidth = 1.3;
      g.beginPath(); g.arc(cx0, cy0, cr, 0, Math.PI * 2);
      g.moveTo(cx0 - cr - 2, cy0); g.lineTo(cx0 - 1.5, cy0); g.moveTo(cx0 + 1.5, cy0); g.lineTo(cx0 + cr + 2, cy0);
      g.moveTo(cx0, cy0 - cr - 2); g.lineTo(cx0, cy0 - 1.5); g.moveTo(cx0, cy0 + 1.5); g.lineTo(cx0, cy0 + cr + 2);
      g.stroke(); g.restore();
    }
    if (pl.it) {
      const iy = (pl.itRel.g === 'H' ? Ha : Fa) + pl.itRel.y;
      const ib = intentPlate(g, L, x0, iy, pl.it, color, time, e.delayed || !!(R.previewDelay && R.previewDelay.has(e.uid)));
      lab(g, 'intent', e.uid, ib.x, ib.y, ib.w, ib.h);
    }
    if (model.lockUid === e.uid) {
      g.save(); g.translate(x, y); g.rotate(time * 2);
      g.strokeStyle = '#ff3b5c'; g.lineWidth = 2; const rr = r0 * 1.15;
      g.beginPath();
      for (let k = 0; k < 4; k++) { g.rotate(Math.PI / 2); g.moveTo(rr, -rr * 0.35); g.lineTo(rr, rr * 0.35); g.moveTo(rr + 2, 0); g.lineTo(rr + 7, 0); }
      g.stroke(); g.restore();
    }
    // the right item at the status row's right end (or on its own line under it): "+n" / ⚔ plate / attack number
    const yR = pl.yR != null ? Fa + pl.yR : null;
    if (yR != null && pl.spawnN && !boss && pl.thr == null && !pl.atk) {
      outlined(g, '+' + pl.spawnN, xr, yR, 11, '#b6ff6a', 'right'); labText(g, 'spawn', e.uid, '+' + pl.spawnN, xr, yR);
    }
    const mine = occ; occ = null;
    if (pl.thr != null && yR != null) {
      const thr = pl.thr;
      g.font = G.font(11, '900');
      const tw = g.measureText(String(thr)).width, pw = Math.max(18.5, tw + 15);
      const clear = (cy, x1) => !mine || !mine.some((r) => r.x < x1 && r.x + r.w > x1 - pw && r.y < cy + 6.5 && r.y + r.h > cy - 6.5);
      const slots = [[yR, xr], [yR, x0 + cw * 0.5 + 1.5]];
      const sl = (!R.threatTopOnly && slots.find((q) => clear(q[0], q[1]))) || slots[0];
      const cy = sl[0], x1 = sl[1], ty = cy - 6.5;
      const av = R.threatAvoid;
      if (!av || x1 < av.x || x1 - pw > av.x + av.w || ty + 13 < av.y - 2 || ty > av.y + av.h + 2) {
        g.fillStyle = 'rgba(120,8,30,0.94)'; g.strokeStyle = '#ff3b5c'; g.lineWidth = 1;
        g.beginPath(); g.roundRect ? g.roundRect(x1 - pw, ty, pw, 13, 4) : g.rect(x1 - pw, ty, pw, 13); g.fill(); g.stroke();
        glyph(g, 'sword', x1 - pw + 7, cy, 8, '#ffd0d8');
        outlined(g, thr, x1 - 2.5, cy + 1, 11, '#ffffff', 'right');
        lab(g, 'threat', e.uid, x1 - pw, ty, pw, 13);
      }
    } else if (pl.atk && yR != null) {
      const atk = pl.atk;
      outlined(g, atk, xr, yR + 1, 11, '#ff6a80', 'right');
      if (HP() && HP().on) { const tw = g.measureText(String(atk)).width; const aw = Math.max(18.5, tw); lab(g, 'atk', e.uid, xr - aw, yR - 6.5, aw, 13); }
      glyph(g, 'sword', xr - 14, yR, 9, '#ff3b5c');
    }
  }

  // bosses-1: the art def of a phase form (D['<id>#<phase>']), else the def itself; cached per def + phase
  const phaseDefs = {};
  function phaseDef(def, phase) {
    if (!(phase > 1) || !ART()) return def;
    const k = def.id + '#' + phase;
    if (!(k in phaseDefs)) phaseDefs[k] = ART().has({ id: k }) ? Object.assign({}, def, { id: k }) : null;
    return phaseDefs[k] || def;
  }
  // bosses-1 (advisor must-fix 6): boss intent numbers come from the live combat state (pure G.Bosses.resolveStep), so
  // a value that depends on the board is right without the engine re-sending the intent. Only while no animation is
  // pending (the engine is ahead of the picture then) and only for the step the plate shows.
  function liveIntent(uid, it) {
    const S = G.BattleUI && G.BattleUI.state, cs = S && S.cs;
    if (!cs || !cs.board || !G.Bosses || (G.FX && G.FX.busy)) return it;
    let ce = null;
    for (const row of cs.board.grid) for (const x of row) if (x && x.uid === uid) ce = x;
    if (!ce || !ce.alive) return it;
    const cur = G.Bosses.currentStep(cs, ce);
    if (!cur || cur.index !== it.step) return it;
    const a = cur.action, b = it.action || {};
    if (a.attack === b.attack && a.shieldSelf === b.shieldSelf && a.shieldAll === b.shieldAll) return it;
    return { step: it.step, name: it.name, at: it.at, action: a };
  }
  // build the sprites an enemy will need (base, hit/death silhouette) when it spawns, not on its first hit
  function prewarm(def) {
    const L = C().L; if (!L || !def) return;
    const tier = def.tier || 'normal', ts = tier === 'boss' ? 1.35 : tier === 'elite' ? 1.12 : 1;
    const flat = G.Layout.isFlat(L);
    const logical = flat ? Math.round(L.board.cell * 1.3 * Math.min(def.drawCap || 1.6, (def.size || 1) * ts)) : logicalOf(L, Math.min(def.drawCap || 1.6, (def.size || 1) * ts), tier);
    const shape = def.shape || 'diamond';
    if (ART() && ART().has(def)) {
      ART().prewarm(def, logical);
      // bosses-1: phase forms (霓虹君王 #2 / #3); the marching form is drawn at the usual 1.6 cap
      for (const n of [2, 3]) { const pd = phaseDef(def, n); if (pd !== def) ART().prewarm(pd, n === 2 ? (flat ? Math.round(L.board.cell * 1.3 * Math.min(1.6, (def.size || 1) * ts)) : logicalOf(L, Math.min(1.6, (def.size || 1) * ts), tier)) : logical); }
      // 3D: its box (artBox) - measured in the background (boxTick), this art first; still unmeasured when it is drawn:
      // artBox measures it then
      if (!flat) { for (const n of [3, 2]) { const pd = phaseDef(def, n); if (pd !== def) boxQueue(pd, true); } boxQueue(def, true); boxKick(); }
      return;
    }
    enemySprite(shape, def.color || '#ff33aa', logical, 'base', patternOf(def));
    enemySprite(shape, '#fff', logical, 'white');
  }

  // ----- 3D 阶段 1: standing sprites on the perspective board -----
  // the opaque box of an enemy's art as fractions of its draw size (l / r / t / b from the centre), measured once per
  // art (phase forms included) from a 100 px drawing; the sprite stands with that bottom on its cell centre
  const artBoxes = {};
  // 3D (integration commit 4): in a fight decided 3D the box is the baked sprite's - frame 0's alpha >= 128 box, .all the
  // union over its frames (kit box units / 100: the same fractions of the draw size as the 2D box), once per sprite
  const M3 = () => G.Model3D || null;
  const spriteBoxes = new WeakMap();
  function box3(s) {
    let bx = spriteBoxes.get(s);
    if (bx) return bx;
    const f = (b) => ({ l: -b[0] / 100, r: b[2] / 100, t: -b[1] / 100, b: b[3] / 100 });
    bx = f(s.box);
    bx.all = s.all ? f(s.all) : bx;
    spriteBoxes.set(s, bx);
    return bx;
  }
  const SHIP = () => G.ShipArt || null;
  function artBox(def) {
    const s = (SHIP() && SHIP().sprite(def)) || (M3() && M3().sprite ? M3().sprite(def) : null);
    if (s && s.box) return box3(s);
    const id = (def && def.id) || '?';
    let bx = artBoxes[id];
    if (bx) return bx;
    bx = { l: 0.4, r: 0.4, t: 0.4, b: 0.4 };
    bx.all = bx;
    try {
      // (ART().scratch: the 100 px layers drawn to measure leave the art cache again - kept, they were ~7 MB of a 32 MB
      // budget the board never draws at, and pushed the cache into LRU eviction mid-clear)
      if (ART() && ART().has(def)) (ART().scratch || ((f) => f()))(() => {
        const job = boxJob(def);
        for (let s = 0; s < 4; s++) boxStep(job);
        if (job.bx) bx = job.bx;
      });
    } catch (e) { /* keep the default */ }
    return (artBoxes[id] = bx);
  }
  // the measurement, in 4 steps: 0 draw one moment of the idle animation; 1 read its box (pick boxes); 2 draw 8 more
  // moments over it, noting every layer's opaque rect through its transform; 3 read the union (.all: flames / rattling
  // parts reach higher at some moments - the clamps that keep the art on screen). artBox runs them at once; the
  // background measurer (below) runs them in separate tasks with frames between them, so the GPU has drawn the layers
  // before a read (the read then costs ~10 ms, not the 30-150 ms of a read that waits for the drawing)
  function boxMeasure(g) {
    const im = g.getImageData(0, 0, 200, 200).data;
    let x0 = 999, y0 = 999, x1 = -1, y1 = -1;
    for (let y = 0; y < 200; y++) for (let x = 0; x < 200; x++) if (im[(y * 200 + x) * 4 + 3] >= 51) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    return x1 > x0 && y1 > y0 ? { l: (100 - x0) / 100, r: (x1 + 1 - 100) / 100, t: (100 - y0) / 100, b: Math.min(0.5, (y1 + 1 - 100) / 100) } : null;
  }
  function boxJob(def) {
    const cv = C().makeCanvas(200, 200);
    return { def, id: def.id, px: C().px(), cv, g: cv.getContext('2d'), step: 0, one: null, lay: [999, 999, -999, -999], bx: null };
  }
  function boxStep(job) {
    const g = job.g, def = job.def;
    if (job.step === 0) ART().draw(g, def, 100, 100, 100, 100, { t: 0.5, seed: 1, d2: true }); // d2: the 2D art in a 3D fight too
    else if (job.step === 1) job.one = boxMeasure(g);
    else if (job.step === 2) {
      // .all is the box of every layer as drawn (its opaque rect through the layer's transform - a rattling part
      // reaches past its pixels' outline), the measure the HUD probe / board-layer recorders apply to the sprite
      const ob = new WeakMap(), lay = job.lay, draw = g.drawImage;
      g.drawImage = function (img, ...a) {
        try {
          if (g.globalCompositeOperation !== 'lighter' && g.globalAlpha >= 0.05 && img.width && img.height) {
            const th = Math.min(255, Math.ceil(51 / Math.max(0.05, g.globalAlpha))), key = Math.round(th / 8);
            let m = ob.get(img); if (!m) ob.set(img, (m = {}));
            if (m[key] === undefined) {
              const iw = img.width, ih = img.height, d = img.getContext ? img.getContext('2d').getImageData(0, 0, iw, ih).data : null;
              let x0 = iw, y0 = ih, x1 = -1, y1 = -1;
              if (d) for (let y = 0; y < ih; y++) for (let x = 0; x < iw; x++) if (d[(y * iw + x) * 4 + 3] >= th) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
              m[key] = d ? (x1 < 0 ? null : [x0, y0, x1 + 1, y1 + 1]) : [0, 0, iw, ih];
            }
            const o = m[key];
            if (o) {
              const [sx, sy, sw, sh] = a.length === 8 ? a.slice(0, 4) : [0, 0, img.width, img.height];
              const [dx, dy, dw, dh] = a.length === 8 ? a.slice(4) : a.length === 4 ? a : [a[0], a[1], img.width, img.height];
              const kx = dw / sw, ky = dh / sh, T = g.getTransform();
              for (const [X, Y] of [[o[0], o[1]], [o[2], o[1]], [o[0], o[3]], [o[2], o[3]]]) {
                const ux = dx + (X - sx) * kx, uy = dy + (Y - sy) * ky, px = T.a * ux + T.c * uy + T.e, py = T.b * ux + T.d * uy + T.f;
                lay[0] = Math.min(lay[0], px); lay[1] = Math.min(lay[1], py); lay[2] = Math.max(lay[2], px); lay[3] = Math.max(lay[3], py);
              }
            }
          }
        } catch (e) { /* measuring only */ }
        return draw.call(g, img, ...a);
      };
      try { for (let k = 0; k < 8; k++) ART().draw(g, def, 100, 100, 100, 100, { t: 0.5 + k * 0.37, seed: 1 + k, d2: true }); } finally { g.drawImage = draw; }
    } else if (job.step === 3) {
      const one = job.one, all = boxMeasure(g), lay = job.lay;
      if (all && lay[2] > lay[0]) { all.l = Math.max(all.l, (100 - lay[0]) / 100); all.r = Math.max(all.r, (lay[2] - 100) / 100); all.t = Math.max(all.t, (100 - lay[1]) / 100); }
      if (one && all) job.bx = Object.assign(one, { all });
      job.cv.width = job.cv.height = 0;
    }
    job.step++;
  }
  // 3D 阶段 1 卡顿修正 (board3d-hitch): measuring an art on the frame it first shows took 20-150 ms (a pixel read that
  // waits for the GPU to draw the 9 moments). On 画质 高 every enemy art (phase forms included) is measured in the
  // background instead, from launch on: one step per task (setTimeout, between frames - never inside a frame
  // callback), at most one pixel read per task, BOX_JOBS arts at a time, >= BOX_GAP ms between an art's draw and its
  // read. Same drawing, same reads, same canvases as artBox: the same numbers. An art still unmeasured when it is
  // needed is measured at once by artBox (as before). The layers it draws stay in the art cache only until its last
  // read (ART().scratchIn / scratchDrop). A change of the art resolution (C().px(): resize) restarts the arts in work.
  const BOX_JOBS = 2, BOX_GAP = 50, boxQ = [], boxWork = [];
  // The first art drawn and the first pixel read of a page cost 250-450 ms while the GPU process is still starting: the
  // work starts BOX_WAIT ms after launch (or when a fight starts, boxFirst). A read waits for everything the GPU still
  // has to draw: while a screen transition runs (the warp into a fight: 100-600 ms reads) the work pauses.
  const BOX_WAIT = 600;
  let boxTimer = 0, boxKeys = null, boxAll = false, boxFrom = Date.now() + BOX_WAIT;
  function boxQueue(def, first) {
    if (!def || !def.id || artBoxes[def.id] || boxWork.some((j) => j.id === def.id)) return;
    const i = boxQ.findIndex((d) => d.id === def.id);
    if (i >= 0) { if (!first) return; boxQ.splice(i, 1); }
    if (first) boxQ.unshift(def); else boxQ.push(def);
  }
  function boxKick() {
    if (boxTimer || typeof setTimeout === 'undefined') return;
    boxTimer = setTimeout(boxTick, 16);
  }
  function boxTick() {
    boxTimer = 0;
    if (Date.now() < boxFrom) { boxTimer = setTimeout(boxTick, boxFrom - Date.now()); return; }
    if (G.Screens && G.Screens.transition < 1) { boxTimer = setTimeout(boxTick, 50); return; }
    // nor while 3D shader programs compile in the background: its reads waited 50 to 575 ms for that GPU work
    if (G.Model3D && G.Model3D.compiling && G.Model3D.compiling()) { boxTimer = setTimeout(boxTick, 50); return; }
    const A = ART();
    if (!A || !A.scratchIn || !C().L) { boxAbort(true); return; } // 画质 低: nothing to measure (resumes on the switch back)
    if (!boxAll) {
      // every art the game has (phase forms included): the encounter's and the queue's first (prewarm), then the rest
      boxAll = true;
      const all = Object.assign({}, (G.Demo && G.Demo.enemies) || {}, (G.Data && G.Data.enemies) || {});
      for (const id in all) { const d = all[id]; if (!A.has(d)) continue; boxQueue(d); for (const n of [2, 3]) { const pd = phaseDef(d, n); if (pd !== d) boxQueue(pd); } }
    }
    const px = C().px(), now = Date.now();
    if (boxWork.some((j) => j.px !== px)) boxAbort(true);
    if (!boxKeys) boxKeys = new Set();
    let read = false;
    try {
      A.scratchIn(boxKeys, () => {
        // start arts (step 0: drawing only, no read), then one ready step: at most one read per task
        while (boxWork.length < BOX_JOBS && boxQ.length) {
          const d = boxQ.shift();
          if (artBoxes[d.id]) continue;
          const j = boxJob(d); boxStep(j); j.at = now + BOX_GAP; boxWork.push(j);
        }
        for (const j of boxWork) {
          if (j.at > now) continue;
          const isRead = j.step === 1 || j.step === 3;
          if (isRead && read) continue;
          boxStep(j); read = read || isRead;
          j.at = j.step === 2 ? now : now + BOX_GAP;
          if (read) break;
        }
      });
    } catch (e) { boxAbort(true); }
    for (let i = boxWork.length - 1; i >= 0; i--) {
      const j = boxWork[i];
      if (j.step < 4) continue;
      boxWork.splice(i, 1);
      if (!artBoxes[j.id]) artBoxes[j.id] = j.bx || (() => { const b = { l: 0.4, r: 0.4, t: 0.4, b: 0.4 }; b.all = b; return b; })();
    }
    if (!boxWork.length && boxKeys) A.scratchDrop(boxKeys);
    if (boxWork.length || boxQ.length) boxKick();
  }
  // stop the arts in work (their layers leave the cache); again: put them back at the front of the queue
  function boxAbort(again) {
    for (const j of boxWork) { j.cv.width = j.cv.height = 0; if (again) boxQ.unshift(j.def); }
    boxWork.length = 0;
    if (boxKeys && ART() && ART().scratchDrop) ART().scratchDrop(boxKeys);
  }
  // the encounter of a fight as G.Model3D.bakeList reads it: its waves, the board and queue as they are now (a resumed
  // fight, debug boards), its boss and boss tuning
  function fightEnc(cs) {
    const ids = [], add = (id) => { if (typeof id === 'string') ids.push(id); };
    for (const w of cs.waves || []) for (const id of (w && w.enemies) || []) add(id);
    if (cs.board && G.Board) for (const e of G.Board.enemies(cs.board)) add(e.def);
    for (const q of cs.queue || []) add(typeof q === 'string' ? q : q && (q.id || q.def));
    const enc = { waves: [{ enemies: ids }] };
    if (cs.bossTune && cs.bossTune.id) { enc.boss = cs.bossTune.id; enc.bossTune = cs.bossTune; }
    return enc;
  }
  // a fight starts (battle-ui enter): 3D integration - the whole fight is decided 2D or 3D here, once (G.Model3D: '3d'
  // only when everything it can show is baked); then its board's arts (they show ~0.5 s later), then its queue's, go to
  // the front of the 2D box measurer (not needed in a 3D fight: the boxes are the sprites')
  function boxFirst(cs) {
    if (SHIP() && SHIP().load) SHIP().load(); // grunt-ship: a fight entered within the launch delay loads the ship now
    const M = M3();
    let mode = null;
    if (cs && M && M.beginFight) {
      try { if (M.endFight) M.endFight(); mode = M.beginFight(fightEnc(cs)); } catch (e) { mode = null; }
    }
    if (!cs || !ART() || mode === '3d') return;
    boxFrom = 0;
    const ids = [];
    if (cs.board && G.Board) for (const e of G.Board.enemies(cs.board)) ids.push(e.def);
    for (const q of cs.queue || []) ids.push(typeof q === 'string' ? q : q && (q.id || q.def));
    for (let i = ids.length - 1; i >= 0; i--) {
      const d = ids[i] && G.Data && G.Data.enemies[ids[i]];
      if (!d || !ART().has(d)) continue;
      for (const n of [3, 2]) { const pd = phaseDef(d, n); if (pd !== d) boxQueue(pd, true); }
      boxQueue(d, true);
    }
    if (boxTimer) { clearTimeout(boxTimer); boxTimer = 0; }
    boxKick();
  }
  // from launch, and again after a resize / a 画质 switch (Gfx.set resizes the canvas)
  G.Canvas.onResize(boxKick);
  boxKick();
  // the draw box of a standing sprite per sprite cell (the flat board: 1.3): smaller, so the units stand on their cells
  // with room around them (the target picture) and the big ones in rows 0 / 1 keep under the queue strip.
  // 验收修正: bosses / elites at K3B - in row 2 they stand >= 95 % as high as on the release build (board3d-labels L5;
  // at K3 they were 87-91 %)
  const K3 = 1.15, K3B = 1.29;
  function kOf(tier) { return tier === 'boss' || tier === 'elite' ? K3B : K3; }
  function tierScaleOf(tier) { return tier === 'boss' ? 1.35 : tier === 'elite' ? 1.12 : 1; }
  // the size factor an enemy is drawn at (bosses-1: drawCap lifts the 1.6 cap while it stands still)
  function sizeOf(e, def) {
    const marching = (e.traits || []).indexOf('march') >= 0;
    return Math.min(def.drawCap && !marching ? def.drawCap : 1.6, (def.size || 1) * tierScaleOf(def.tier || 'normal'));
  }
  // the logical size the art of a standing enemy is cached at (the near row's size: farther rows are drawn smaller)
  function logicalOf(L, sz, tier) { return Math.round(G.Layout.spriteCell(L, L.board.rows) * kOf(tier) * sz); }
  // where a standing enemy is drawn (perspective camera): p = its ground point (enemyPos: move, lunge, knock), vr = its
  // row position, sc = the sprite cell there (Layout.spriteCell), dwR = its draw size at rest, cx / cy = the centre of
  // the art at rest (hover lift 0.1 sc above its shadow; the art's bottom on the ground point), pushed down so its top
  // stays 3 px below the queue strip, and in so it never leaves the screen (a row-6 elite in column 0 / 4); foot = the
  // ground y of its shadow (moved with that push)
  function stand(L, e, def, sz) {
    const LO = G.Layout;
    let vr = e.row + 0.5;
    if (e.mv) { const k = easeInOut(Math.min(1, e.mv.t / e.mv.dur)); vr = e.mv.from.row + 0.5 + (e.row - e.mv.from.row) * k; }
    const sc = LO.spriteCell(L, vr), dwR = sc * kOf(def.tier || 'normal') * sz, ab = artBox(def), ax = ab.all, p = enemyPos(L, e);
    // clamps with the art's extent over its animation, its 3 % pulse and its hover bob (0.04 cell): the top never
    // reaches the queue strip, the sides never leave the frame
    const cy0 = p.y - ab.b * dwR - sc * 0.1, top = (L.board.slot ? L.board.slot.y : L.board.y) + 3;
    const cy = Math.max(cy0, top + ax.t * dwR * 1.03 + sc * 0.04);
    const cx = Math.max(ax.l * dwR * 1.03 + 1, Math.min(L.W - ax.r * dwR * 1.03 - 1, p.x));
    return { p, vr, sc, dwR, ab, cx, cy, foot: p.y + (cy - cy0) };
  }
  // the centre of an enemy's body (effects aim at it): the art centre on the perspective board, enemyPos on the flat one;
  // foot = the ground under it (ground rings, stains)
  function bodyPos(L, e) {
    if (G.Layout.isFlat(L)) return enemyPos(L, e);
    const def = e.phase > 1 ? phaseDef(e.defObj, e.phase) : e.defObj, st = stand(L, e, def, sizeOf(e, def));
    return { x: st.cx, y: st.cy, foot: st.foot };
  }
  // the centre of the upper-right quarter of a standing enemy's art (one moment's box, hover bob included): where its
  // carried prism floats (drawPrisms)
  function prismAt3D(L, e, time) {
    const def = e.phase > 1 ? phaseDef(e.defObj, e.phase) : e.defObj, st = stand(L, e, def, sizeOf(e, def)), ab = st.ab, d = st.dwR;
    const bobN = e.status && e.status.freeze > 0 ? 0 : Math.sin(time * 2.6 + e.seed), cy = st.cy - bobN * st.sc * 0.04;
    return { x: st.cx + d * (3 * ab.r - ab.l) / 4, y: cy + d * (ab.b - 3 * ab.t) / 4, sc: st.sc };
  }
  // 3D 阶段 1 (advisor R4): the visible box of an enemy's sprite (the middle 70 % of its width, from its feet up 85 % of
  // its height, capped below), for G.Layout.pickAt - a tap on a standing enemy's body means its cell, not the cell behind it
  function spriteBox(L, e) {
    const def = e.phase > 1 ? phaseDef(e.defObj, e.phase) : e.defObj, sz = sizeOf(e, def);
    if (G.Layout.isFlat(L)) {
      const p = enemyPos(L, e), dw = L.board.cell * 1.3 * sz;
      return { col: e.col, row: e.row, uid: e.uid, x: p.x - dw * 0.35, y: p.y - dw * 0.35, w: dw * 0.7, h: dw * 0.85 };
    }
    const st = stand(L, e, def, sz), ab = st.ab, w = (ab.l + ab.r) * st.dwR * 0.7;
    const bot = st.cy + ab.b * st.dwR, cx = st.cx + (ab.r - ab.l) * st.dwR / 2;
    // the top never above the body centre of a plain enemy standing right behind (row - 1): a big sprite (a boss in row
    // 1) would otherwise cover the whole of the enemy behind it, which no tap could then reach
    let top = bot - (ab.t + ab.b) * st.dwR * 0.85;
    // 验收修正: a boss's box stops at the body centre of an elite / boss standing right behind - that one is larger (K3B)
    // and, in row 0, pushed down under the queue strip (else the boss covers all of it, and its head zone, which pickAt
    // tries first, takes the boss's own visible top)
    if (e.row > 0) {
      const LO = G.Layout, vb = e.row - 0.5, sb = LO.spriteCell(L, vb);
      top = Math.max(top, LO.pt(L, e.col + 0.5, vb, 0).y - sb * (K3 * 0.5 + 0.1) + 2);
      const m = def.tier === 'boss' && G.FX && G.FX.model, bh = m && m.enemies ? [...m.enemies.values()].find((q) => q.col === e.col && q.row === e.row - 1 && !(q.dying > 0) && !q.mv) : null;
      const bd = bh && (bh.phase > 1 ? phaseDef(bh.defObj, bh.phase) : bh.defObj);
      if (def.tier === 'boss' && bd && (bd.tier === 'elite' || bd.tier === 'boss')) top = Math.max(top, stand(L, bh, bd, sizeOf(bh, bd)).cy + 2);
    }
    return { col: e.col, row: e.row, uid: e.uid, x: cx - w / 2, y: top, w, h: Math.max(4, bot - top) };
  }

  // time1 E30 时间轨 (new-skills v2.1 §3.4): a capsule at the right end of the queue strip - 末日钟's face with its
  // countdown on the left, then one ghost card per queued 重演 (at most 6). Only while either exists; dimmed while the
  // combo counter (same corner, FX overlay) is up. Returns its rect (or null): R.timeTrack, for tests
  function drawTimeTrack(g, L, model, time) {
    R.timeTrack = null;
    const q = L.queue, k = model.clock, rr = model.reruns || [];
    if (!k && !rr.length) return null;
    const n = Math.min(6, rr.length), h = 18, cy = q.y + q.h / 2;
    g.font = G.font(10, '900');
    const numW = k ? g.measureText(String(k.n)).width : 0;
    const w = 6 + (k ? 16 + numW + (n ? 5 : 0) : 0) + (n ? n * 8 + 2 : 0) + 4;
    const x = q.x + q.w - w - 2, y = cy - h / 2;
    const comboUp = G.FX && G.FX.model && G.FX.model.combo >= 5 && G.FX.model.comboT < 2.5;
    g.save();
    g.globalAlpha = comboUp ? 0.25 : 1;
    g.fillStyle = 'rgba(24,18,8,0.88)'; g.strokeStyle = 'rgba(246,227,180,0.7)'; g.lineWidth = 1;
    g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, 8) : g.rect(x, y, w, h); g.fill(); g.stroke();
    let cx = x + 6;
    if (k) {
      const pulse = Math.max(0, k.pulse || 0), r = 6.5 + pulse * 1.2, ccx = cx + 7;
      g.strokeStyle = TIME_COL; g.lineWidth = 1.4;
      g.beginPath(); g.arc(ccx, cy, r, 0, Math.PI * 2); g.stroke();
      // the remaining time as a filled wedge, the hand at "now"
      const frac = k.max > 0 ? Math.max(0, Math.min(1, k.n / k.max)) : 0, a0 = -Math.PI / 2;
      g.fillStyle = 'rgba(246,227,180,0.35)';
      g.beginPath(); g.moveTo(ccx, cy); g.arc(ccx, cy, r - 1.5, a0, a0 + frac * Math.PI * 2); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(ccx, cy); g.lineTo(ccx + Math.cos(a0 + frac * Math.PI * 2) * (r - 1.5), cy + Math.sin(a0 + frac * Math.PI * 2) * (r - 1.5)); g.stroke();
      g.fillStyle = k.n <= 2 ? '#ffb0a0' : '#fff4dc'; g.textAlign = 'left'; g.textBaseline = 'middle';
      g.fillText(String(k.n), cx + 16, cy + 0.5);
      cx += 16 + numW + (n ? 5 : 0);
    }
    for (let i = 0; i < n; i++) {
      const bob = Math.sin(time * 3 + i) * 0.6;
      g.fillStyle = 'rgba(246,227,180,' + (0.35 + 0.1 * Math.sin(time * 4 + i)) + ')'; g.strokeStyle = TIME_COL; g.lineWidth = 0.8;
      g.beginPath(); g.rect(cx + i * 8, cy - 5 + bob, 6, 10); g.fill(); g.stroke();
    }
    g.restore();
    R.timeTrack = { x, y, w, h };
    return R.timeTrack;
  }
  const R = {
    timeTrack: null,
    resolveEnemy, patternOf, prewarm, enemySprite, glyph, enemyPos, bodyPos, shapePath, STATUS_COLOR, STATUS_NONUM, unitSlot, crown, spriteBox, artBox, boxFirst,
    relicRect: null, powerRect: null, gridBuilds: 0,
    // the sprite boxes G.Layout.pickAt tries before the ground cell, nearest row first (null on the identity camera:
    // there every enemy is drawn on its own cell)
    // An enemy whose box lies (all but a sliver) under nearer ones (on small boards a row-0 enemy right behind a row-1 boss: both
    // tops are held under the queue strip, so they stand almost on the same spot) keeps the top 25 % of its box (above
    // its body centre and the boss's): that head zone comes first.
    pickBoxes(L) {
      const m = G.FX && G.FX.model;
      if (!L || G.Layout.isFlat(L) || !m || !m.enemies) return null;
      const out = [];
      for (const e of m.enemies.values()) if (!(e.dying > 0)) out.push(spriteBox(L, e));
      out.sort((a, b) => b.row - a.row || a.col - b.col);
      const heads = [];
      out.forEach((r, i) => {
        const near = out.slice(0, i), inN = (x, y) => near.some((q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h);
        // under nearer boxes but for a sliver: fewer than 3 of 36 sample points free
        let free = 0;
        for (let a = 0; a < 6; a++) for (let b = 0; b < 6; b++) if (!inN(r.x + r.w * (a + 0.5) / 6, r.y + r.h * (b + 0.5) / 6)) free++;
        if (free >= 3) return;
        heads.push({ col: r.col, row: r.row, uid: r.uid, x: r.x, y: r.y, w: r.w, h: r.h * 0.25, head: true });
      });
      return heads.concat(out);
    },
    // the cell under a board point (taps, drags, hover, long press)
    pickAt(L, x, y) { return G.Layout.pickAt(L, x, y, R.pickBoxes(L)); },
    threats: null, threatAvoid: null, hpLoss: 0, // visual-2 A 战况 (set by battle-ui each frame)
    drawBoard(g, L, shakeX, shakeY) {
      const px = C().px();
      const th = THEME(), key = px + '|' + L.board.cell + '|' + L.board.x + '|' + (th ? th.id : 0);
      const b = L.board;
      if (!G.Layout.isFlat(L)) return R.drawBoard3D(g, L, th, key + '|' + b.y + '|' + b.w);
      if (!gridCache || gridKey !== key) { gridCache = buildGrid(L, th); gridKey = key; R.gridBuilds++; }
      g.drawImage(gridCache.cv, b.x - gridCache.pad, b.y - gridCache.pad, b.w + gridCache.pad * 2, b.h + gridCache.pad * 2);
      if (!HI()) return; // 画质 低: the m5c board (static grid only)
      // visual-1 living board: an inner vignette for depth, a slow scan band sweeping toward you, and data pulses
      // running along the grid lines (3 sprites + 2 images a frame)
      const t = (G.FX && G.FX.time) || 0, cell = b.cell;
      if (!boardFx || boardFxKey !== key) { boardFx = buildBoardFx(L, th); boardFxKey = key; }
      g.drawImage(boardFx.vig, b.x, b.y, b.w, b.h);
      g.globalCompositeOperation = 'lighter';
      const per = 5.5, ph = (t % per) / per, by = b.y - cell * 1.5 + ph * (b.h + cell * 3);
      g.globalAlpha = Math.sin(ph * Math.PI) * 0.9;
      g.drawImage(boardFx.band, b.x, by - cell * 0.75, b.w, cell * 1.5);
      for (let i = 0; i < 4; i++) {
        const seg = Math.floor(t / 2.2 + i * 0.37), k = (t / 2.2 + i * 0.37) - seg, hsh = hash(seg * 7.13 + i * 3.1);
        const vert = hsh < 0.5, li = Math.floor(hash(seg * 1.7 + i) * (vert ? b.cols - 1 : b.rows - 1)) + 1;
        const pp = G.Layout.pt(L, vert ? li : k * b.cols, vert ? k * b.rows : li, 0);
        g.globalAlpha = Math.sin(k * Math.PI) * 0.7;
        g.drawImage(C().glow(i % 2 ? (th ? th.accent : '#ff33aa') : (th ? th.frame : '#44eeff')), pp.x - 7, pp.y - 7, 14, 14);
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    },
    // 3D 阶段 1: the perspective board (画质 高): the cached slab (buildBoard3D, in gridCache: still one board cache),
    // then the living board - the scan band (clipped to the board top) and the data pulses on the tile seams
    drawBoard3D(g, L, th, key) {
      const b = L.board;
      if (!gridCache || gridKey !== key) { gridCache = buildBoard3D(L, th); gridKey = key; R.gridBuilds++; R.boardBytes = gridCache.bytes; R.boardGeom = { plinth: gridCache.plinth, bottom: gridCache.bottom, bytes: gridCache.bytes, px: gridCache.px }; }
      g.drawImage(gridCache.cv, gridCache.x, gridCache.y, gridCache.w, gridCache.h);
      const t = (G.FX && G.FX.time) || 0, cell = b.cell, P = (u, v) => G.Layout.pt(L, u, v, 0);
      if (!boardFx || boardFxKey !== key) { boardFx = buildBoardFx(L, th); boardFxKey = key; }
      g.save();
      const q = [P(0, 0), P(b.cols, 0), P(b.cols, b.rows), P(0, b.rows)];
      g.beginPath(); g.moveTo(q[0].x, q[0].y); for (let i = 1; i < 4; i++) g.lineTo(q[i].x, q[i].y); g.closePath(); g.clip();
      g.globalCompositeOperation = 'lighter';
      const per = 5.5, ph = (t % per) / per, by = b.y - cell * 1.5 + ph * (b.h + cell * 3);
      g.globalAlpha = Math.sin(ph * Math.PI) * 0.9;
      g.drawImage(boardFx.band, b.x, by - cell * 0.75, b.w, cell * 1.5);
      g.restore();
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 4; i++) {
        const seg = Math.floor(t / 2.2 + i * 0.37), k = (t / 2.2 + i * 0.37) - seg, hsh = hash(seg * 7.13 + i * 3.1);
        const vert = hsh < 0.5, li = Math.floor(hash(seg * 1.7 + i) * (vert ? b.cols - 1 : b.rows - 1)) + 1;
        const pp = G.Layout.pt(L, vert ? li : k * b.cols, vert ? k * b.rows : li, 0), s = 14 * pp.s;
        g.globalAlpha = Math.sin(k * Math.PI) * 0.7;
        g.drawImage(C().glow(i % 2 ? (th ? th.accent : '#ff33aa') : (th ? th.frame : '#44eeff')), pp.x - s / 2, pp.y - s / 2, s, s);
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
    },
    // m5a gravity wells (model.wells from G.FX): dark core, rotating accretion ring, pull radius, turns left.
    // Drawn under the enemies (after the board decals) so the pulled units sit on top of it.
    drawWells(g, L, model, time) {
      const ws = model && model.wells;
      if (!ws || !ws.length) return;
      const cell = L.board.cell, violet = (Col.school && Col.school.gravity) || '#c46bff';
      for (const w of ws) {
        const p = G.Layout.cellCenter(L, w.col, w.row);
        const grow = Math.min(1, (w.t || 0) / 0.35), R0 = cell * (w.big ? 0.46 : 0.36) * (0.4 + 0.6 * grow) * (1 + 0.12 * (w.pulse || 0));
        const spin = time * (w.big ? 2.2 : 3) + w.uid;
        g.save();
        // pull radius: faint dashed square of the cells it reaches (3 px inside their outer edges)
        const wr = w.r || 1, rq = G.Layout.rectQuad(L, w.col - wr, w.row - wr, w.col + wr + 1, w.row + wr + 1, 3);
        g.globalAlpha = 0.22 + 0.15 * (w.pulse || 0); g.strokeStyle = violet; g.lineWidth = 1.2; g.setLineDash([4, 5]);
        g.beginPath(); G.Layout.quadPath(g, rq); g.stroke(); g.setLineDash([]);
        // 3D 阶段 1: on the perspective board the core and the ring lie on the floor (squashed by the camera, ga)
        const ga = G.Layout.isFlat(L) ? 0 : G.Layout.groundAspect(L, w.row + 0.5);
        // dark core (normal blending: it eats the light)
        g.globalAlpha = 0.85 * grow;
        const gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, R0 * 1.25);
        gr.addColorStop(0, '#000000'); gr.addColorStop(0.6, 'rgba(8,0,18,0.95)'); gr.addColorStop(1, 'rgba(8,0,18,0)');
        if (ga) { g.save(); g.translate(p.x, p.y); g.scale(1, ga); g.translate(-p.x, -p.y); }
        g.fillStyle = gr; g.beginPath(); g.arc(p.x, p.y, R0 * 1.25, 0, Math.PI * 2); g.fill();
        if (ga) g.restore();
        // accretion ring: tilted ellipse arcs, brighter on the near side, spinning
        g.globalCompositeOperation = 'lighter';
        g.translate(p.x, p.y); if (!ga) g.rotate(-0.35);
        for (let i = 0; i < 3; i++) {
          const a0 = spin + i * 2.09, rx = R0 * (1.55 + i * 0.12), ry = rx * (ga || 0.42);
          g.globalAlpha = (0.75 - i * 0.18) * grow; g.strokeStyle = i === 0 ? '#f2e0ff' : violet; g.lineWidth = i === 0 ? 2 : 3;
          g.beginPath(); g.ellipse(0, 0, rx, ry, 0, a0, a0 + 2.4); g.stroke();
        }
        g.globalAlpha = 0.35 * grow; g.drawImage(G.Canvas.glow(violet), -R0 * 1.6, -R0 * 1.6, R0 * 3.2, R0 * 3.2);
        g.restore();
        g.save();
        // turns left: small counter under the core
        if (w.turns != null) outlined(g, String(w.turns), p.x - cell * 0.36, p.y - cell * 0.34, Math.round(cell * 0.2), '#e7c2ff'); // top-left: clear of the hp bar
        g.restore();
      }
    },
    // m5b laser prisms (model.prisms from G.FX): a spinning pink crystal. Carried prisms float at the top-right corner of
    // their enemy (drawn after the enemies so the sprite never hides them); dropped ones sit larger in the cell centre.
    drawPrisms(g, L, model, time) {
      const ps = model && model.prisms;
      if (!ps || !ps.length) return;
      const cell = L.board.cell, pink = (Col.school && Col.school.laser) || '#ff3d9a';
      for (const p of ps) {
        const e = p.on != null && model.enemies ? model.enemies.get(p.on) : null;
        const carried = !!(e && e.dying <= 0);
        // 3D 阶段 1 验收修正: on the perspective board a carried prism floats at the centre of the upper-right quarter of
        // its owner's art (its box at rest, with the hover bob), sized by its sprite cell
        const q3 = carried && !G.Layout.isFlat(L) ? prismAt3D(L, e, time) : null;
        const c = q3 || (carried ? enemyPos(L, e) : G.Layout.cellCenter(L, p.col, p.row)), ck = q3 ? q3.sc : cell;
        const grow = Math.min(1, (p.t || 0) / 0.25), fade = 1 - Math.min(1, p.fade || 0);
        const s = ck * (carried ? 0.13 : 0.2) * (0.4 + 0.6 * grow) * (1 + 0.35 * (p.pulse || 0)) * (0.5 + 0.5 * fade);
        const x = c.x + (carried && !q3 ? cell * 0.3 : 0), y = c.y - (carried && !q3 ? cell * 0.3 : 0) + Math.sin(time * 2.6 + p.uid) * ck * 0.03;
        const spin = time * 1.8 + p.uid * 1.3, wx = s * (0.35 + 0.5 * Math.abs(Math.cos(spin)));
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = (0.35 + 0.4 * (p.pulse || 0)) * fade;
        g.drawImage(G.Canvas.glow(pink), x - s * 2.6, y - s * 2.6, s * 5.2, s * 5.2);
        g.globalCompositeOperation = 'source-over';
        // crystal: a diamond that turns (its width breathes), a bright facet line sweeping across it
        g.globalAlpha = 0.95 * fade;
        g.beginPath(); g.moveTo(x, y - s * 1.3); g.lineTo(x + wx, y); g.lineTo(x, y + s * 1.3); g.lineTo(x - wx, y); g.closePath();
        const gr = g.createLinearGradient(x - wx, y - s, x + wx, y + s);
        gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.45, pink); gr.addColorStop(1, '#6a2cff');
        g.fillStyle = gr; g.fill();
        g.strokeStyle = '#ffe6f2'; g.lineWidth = 1.1; g.stroke();
        const fxl = x + Math.sin(spin) * wx * 0.7;
        g.globalAlpha = 0.8 * fade; g.strokeStyle = '#ffffff'; g.lineWidth = 1;
        g.beginPath(); g.moveTo(x, y - s * 1.3); g.lineTo(fxl, y); g.lineTo(x, y + s * 1.3); g.stroke();
        // turns left (dropped prisms only: on an enemy the counter would crowd its hp / status row)
        if (!carried && p.turns != null) outlined(g, String(p.turns), x + s * 1.1, y + s * 1.1, Math.round(cell * 0.17), '#ffc2e0');
        g.restore();
      }
    },
    // highlight cells: map "c,r" -> true ; style: {color, pulse}
    drawCellHighlights(g, L, cells, color, alpha, t) {
      if (!cells || !cells.length) return;
      const LO = G.Layout, s = L.board.cell;
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = Col.rgba(color, Math.min(0.5, 0.16 * alpha));
      g.strokeStyle = Col.rgba(color, Math.min(1, 0.9 * alpha));
      g.lineWidth = 1.5;
      g.beginPath();
      for (const c of cells) LO.quadPath(g, LO.cellQuad(L, c.col, c.row, 3));
      g.fill(); g.stroke();
      // corner brackets
      g.lineWidth = 2.5; g.beginPath();
      for (const c of cells) {
        const q = LO.cellQuad(L, c.col, c.row, 4), k = s * 0.2 * LO.rowScale(L, c.row + 0.5);
        for (let i = 0; i < 4; i++) LO.quadCorner(g, q, i, k);
      }
      g.stroke();
      g.restore();
    },
    // visual-1 acceptance S2-2: outline + corner brackets only (no fill) - the aim preview is redrawn with this
    // after the enemies, so an opaque elite / boss sprite never hides which cells the card will hit
    drawCellFrames(g, L, cells, color, alpha) {
      if (!cells || !cells.length) return;
      const LO = G.Layout, s = L.board.cell;
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.strokeStyle = Col.rgba(color, Math.min(1, 0.9 * alpha));
      g.lineWidth = 2; g.beginPath();
      for (const c of cells) LO.quadPath(g, LO.cellQuad(L, c.col, c.row, 3));
      g.stroke();
      g.lineWidth = 3; g.beginPath();
      for (const c of cells) {
        const q = LO.cellQuad(L, c.col, c.row, 4), k = s * 0.2 * LO.rowScale(L, c.row + 0.5);
        for (let i = 0; i < 4; i++) LO.quadCorner(g, q, i, k);
      }
      g.stroke();
      g.restore();
    },
    // opts.forecast: { [uid]: {dir, ...} } from the battle UI's next-turn forecast (the marching bosses' chevron / 击退!)
    drawEnemies(g, L, model, time, opts) {
      // 3D 阶段 1: the perspective camera draws through drawEnemies3D; the identity camera (画质 低, and 高 with a flat
      // camOverride) keeps the pre-3D code as it was (d85ce92): 低 stays pixel-identical by construction, and the one
      // shared function grown with the 3D branches measured 5-7 % slower per frame on 低 (fx-perf, paired A/B)
      if (!G.Layout.isFlat(L)) return R.drawEnemies3D(g, L, model, time, opts);
      const cell = L.board.cell, fcs = (opts && opts.forecast) || null;
      if (ART() && ART().frame) ART().frame(); // sprite-cache clock (LRU budget)
      const list = model.enemyList;
      const lastRow = L.board.rows - 1;
      // pass 1: contact-row danger glow (under everything)
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (e.dying > 0 || e.spawnT < 1 || e.status.freeze > 0) continue;
        if (e.row !== lastRow && !(e.defObj.ranged || e.ranged)) continue;
        const p = enemyPos(L, e);
        g.globalAlpha = 0.22 + 0.16 * Math.sin(time * 5 + e.seed);
        g.drawImage(C().glow('#ff2050'), p.x - cell * 0.62, p.y - cell * 0.3, cell * 1.24, cell * 1.05);
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      // visual-1 acceptance S2-1: three passes, so nothing the player reads is covered by a neighbour's opaque sprite:
      // 0 = floor (glow pools + contact shadows), 1 = the sprites in depth order (far rows first, so nearer ones overlap
      // them), 2 = hp bars / numbers, shield chips, status icons, trait badges, crowns, intents - on top of every sprite.
      // R.traceOrder = true records [pass, uid] in R.drawOrder (e2e: tests/e2e/visual-order.e2e.js).
      const ord = depthOrder(L, list), trace = R.traceOrder ? (R.drawOrder = []) : null;
      // R.labelsSinglePass (debug only, the hud-overlap self-check): the old one-pass order (sprite, then its labels,
      // enemy by enemy) - a neighbour's sprite then covers labels; the e2e must catch it
      const NE = ord.length, one = !!R.labelsSinglePass;
      for (let s = 0; s < 3 * NE; s++) {
        const ph = one ? s % 3 : Math.floor(s / NE), i = one ? Math.floor(s / 3) : s % NE;
        const e = ord[i];
        const def = e.phase > 1 ? phaseDef(e.defObj, e.phase) : e.defObj;
        const p = enemyPos(L, e);
        const tier = def.tier || 'normal';
        const tierScale = tier === 'boss' ? 1.35 : tier === 'elite' ? 1.12 : 1;
        // bosses-1: def.drawCap lifts the 1.6 cap (霓虹君王 1.8) while it stands still; never while it marches (must-fix 3)
        const marching = (e.traits || []).indexOf('march') >= 0;
        const sz = Math.min(def.drawCap && !marching ? def.drawCap : 1.6, (def.size || 1) * tierScale);
        let scale = 1, alpha = 1, yOff = 0;
        if (e.spawnT < 1) { const k = Math.min(1, e.spawnT); scale = Math.max(0.01, easeOutBack(k)); yOff = -(1 - k) * cell * 0.7; alpha = Math.min(1, k * 2); }
        if (e.dying > 0) { scale = e.silent ? Math.max(0.2, 1 - e.dying * 2) : 1 + e.dying * 2.5; alpha = Math.max(0, 1 - e.dying * 5.5); }
        const frozen = e.status.freeze > 0;
        const bob = frozen || e.dying > 0 ? 0 : Math.sin(time * 3 + e.seed) * cell * 0.03;
        // grunt-ship: a ship is rigid - no breathing, no swell on the charge / hit, no squash and stretch
        const rigid = !!(SHIP() && SHIP().rigid(def));
        const pulse = frozen || rigid ? 1 : 1 + Math.sin(time * 4 + e.seed * 2) * 0.03;
        const chg = e.charge > 0 ? e.charge : 0;
        const logical = Math.round(cell * 1.3 * sz);
        const dw = logical * scale * pulse * (rigid ? 1 : 1 + chg * 0.18) * (rigid ? 1 : 1 + Math.min(1, e.flash || 0) * 0.08);
        const art = ART() && ART().has(def);
        // visual-1 2.5D hover (art enemies): lifted off the grid, bobbing; the contact shadow tightens as it rises
        const idle = rigid ? SHIP().idleTime(e, time) : time;
        const kick = rigid ? SHIP().recoil(e) : 0;
        const bobN = frozen || e.dying > 0 ? 0 : Math.sin(idle * 2.6 + e.seed);
        const lift = cell * (frozen ? 0.04 : 0.1) + bobN * cell * 0.04 + kick;
        // bosses-1: a drawCap above 1.6 grows the sprite downward (its top stays where a 1.6 boss's top is), so a row-1
        // boss never paints over the queue strip
        const grow = sz > 1.6 ? (sz - 1.6) * cell * 1.3 * 0.5 + cell * 0.06 : 0; // + 0.06: the phase-3 flames reach higher
        const x = p.x, y = (art ? p.y - lift : p.y + bob + yOff) + grow;
        const shape = def.shape || 'diamond', color = def.color || '#ff33aa';
        const pat = patternOf(def);
        const r0 = cell * 0.44 * sz;
        // boss / elite aura
        if (ph === 1 && e.dying <= 0 && tier !== 'normal') {
          g.save(); g.translate(x, y); g.globalCompositeOperation = 'lighter';
          if (tier === 'boss') {
            g.globalAlpha = 0.35 + 0.1 * Math.sin(time * 2);
            g.drawImage(C().glow(TG(color)), -r0 * 1.9, -r0 * 1.9, r0 * 3.8, r0 * 3.8);
            g.globalAlpha = 0.85; g.strokeStyle = color; g.lineWidth = 2;
            g.setLineDash([6, 5]); g.rotate(time * 0.8);
            g.beginPath(); g.arc(0, 0, r0 * 1.12, 0, Math.PI * 2); g.stroke();
            g.rotate(-time * 1.8); g.setLineDash([2, 7]); g.globalAlpha = 0.6;
            g.beginPath(); g.arc(0, 0, r0 * 1.25, 0, Math.PI * 2); g.stroke();
            g.setLineDash([]);
          } else {
            g.globalAlpha = 0.55; g.strokeStyle = color; g.lineWidth = 1.2;
            g.beginPath(); g.arc(0, 0, r0 * 1.05, 0, Math.PI * 2); g.stroke();
          }
          g.restore();
        }
        // status outline (qa Q7: icon + outline + stack count; never tint the whole enemy)
        if (ph === 1 && e.dying <= 0 && e.spawnT >= 1) {
          const sc = frozen ? STATUS_COLOR.freeze : e.status.burn > 0 ? STATUS_COLOR.burn : e.status.shock > 0 ? STATUS_COLOR.shock : null;
          if (sc) {
            const bx0 = L.board.x + e.col * cell + 3, by0 = L.board.y + e.row * cell + 3, bs = cell - 6;
            g.save();
            g.strokeStyle = sc; g.lineWidth = frozen ? 2 : 1.5;
            g.globalAlpha = frozen ? 0.9 : 0.55 + 0.25 * Math.sin(time * 8 + e.seed);
            g.beginPath(); g.roundRect ? g.roundRect(bx0, by0, bs, bs, 6) : g.rect(bx0, by0, bs, bs); g.stroke();
            if (frozen) { // frost corners
              g.lineWidth = 2.5; g.globalAlpha = 1; const k = bs * 0.22;
              g.beginPath();
              g.moveTo(bx0, by0 + k); g.lineTo(bx0, by0); g.lineTo(bx0 + k, by0);
              g.moveTo(bx0 + bs - k, by0 + bs); g.lineTo(bx0 + bs, by0 + bs); g.lineTo(bx0 + bs, by0 + bs - k);
              g.stroke();
            }
            g.restore();
          } else if (e.thawGuard) {
            // balance-3 解冻免疫: thin dashed cyan box + a struck-through snowflake in the top-left corner
            const bx0 = L.board.x + e.col * cell + 3, by0 = L.board.y + e.row * cell + 3, bs = cell - 6;
            g.save();
            g.strokeStyle = '#9fe6ff'; g.lineWidth = 1.2; g.globalAlpha = 0.6;
            g.setLineDash([4, 4]); g.lineDashOffset = -time * 8;
            g.beginPath(); g.roundRect ? g.roundRect(bx0, by0, bs, bs, 6) : g.rect(bx0, by0, bs, bs); g.stroke();
            g.setLineDash([]); g.globalAlpha = 0.95;
            const ix = bx0 + 8, iy = by0 + 8;
            glyph(g, 'freeze', ix, iy, 9, '#9fe6ff');
            g.strokeStyle = '#ff5a78'; g.lineWidth = 1.6;
            g.beginPath(); g.moveTo(ix - 5, iy + 5); g.lineTo(ix + 5, iy - 5); g.stroke();
            g.restore();
          }
        }
        g.globalAlpha = alpha;
        if (ph === 0 && !art) continue;
        if (trace && ph < 2) trace.push([ph, e.uid]);
        // ns1a HUD probe: the sprite's real drawn extent (every image drawn for it in pass 1, ice shell included)
        const probeSpr = ph === 1 && HP() && HP().on && e.dying <= 0 && e.spawnT >= 1;
        if (probeSpr) HP().accBegin(g);
        if (art && ph < 2) {
          // visual-1: layered art. Hit = squash-and-stretch + rattling parts + white-hot silhouette; death = the parts
          // break apart. 2.5D: hovering over a contact shadow + glow pool, nearer rows a touch larger / brighter.
          const A = ART(), rf = G.FX.reduceFlash;
          const fl = Math.min(1, e.flash || 0);
          const dep = Math.max(0, Math.min(1, (p.y - L.board.y) / Math.max(1, L.board.h)));
          const dsc = 0.93 + 0.07 * dep, dal = 0.8 + 0.2 * dep;
          const spawnK = e.spawnT < 1 ? Math.max(0, Math.min(1, e.spawnT)) : 1;
          const dieL = tier === 'boss' ? 0.85 : 0.38, dieK = e.dying > 0 ? Math.min(1, e.dying / dieL) : 0;
          const dw2 = logical * (e.spawnT < 1 ? 1 : scale) * pulse * (rigid ? 1 : 1 + chg * 0.18) * dsc;
          const gx = p.x, gy = p.y + cell * 0.36 * Math.min(1.25, sz);
          const ax = x, ay = y;
          const shA = (e.dying > 0 ? 1 - dieK : alpha * spawnK) * dal;
          if (e.dying <= 0) { alpha *= 0.9 + 0.1 * dep; g.globalAlpha = alpha; } // far rows recede into the haze
          if (ph === 0) {
            if (shA > 0.02 && !e.silent) {
            const sw = dw2 * 0.7 * (1 - bobN * 0.1), shh = sw * 0.32, ox = cell * 0.05;
            // glow pool first (the neon lighting the floor), then the contact shadow cast down-right of the key light
            g.globalCompositeOperation = 'lighter';
            g.globalAlpha = shA * (frozen ? 0.2 : 0.46 - 0.08 * bobN);
            g.drawImage(C().glow(frozen ? '#6fd8ff' : TG(color)), gx - sw * 0.8, gy - shh * 0.85, sw * 1.6, shh * 1.7);
            g.globalCompositeOperation = 'source-over';
            g.globalAlpha = shA * (0.95 - bobN * 0.12);
            g.drawImage(A.shadowSprite(), gx + ox - sw * 0.36, gy - shh * 0.34, sw * 0.72, shh * 0.68);
            }
            g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
            continue;
          }
          // motion: a smooth slide with lean + stretch + a trailing glow; attack = squash wind-up, stretch into the lunge
          let sx = rigid ? 1 : 1 + fl * 0.14, sy = rigid ? 1 : 1 - fl * 0.1, rot = 0;
          if (e.mv && e.dying <= 0) {
            const a0 = G.Layout.cellCenter(L, e.mv.from.col, e.mv.from.row), b0 = G.Layout.cellCenter(L, e.col, e.row);
            let mx = b0.x - a0.x, my = b0.y - a0.y; const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
            const v = Math.sin(Math.min(1, e.mv.t / e.mv.dur) * Math.PI);
            // a ship banks into the move: the nose (down) turns towards where it goes; straight down / up it rolls a little
            if (rigid) rot = (-mx * 0.32 + (Math.abs(my) > 0.7 ? (Math.floor(e.seed * 7) % 2 ? 0.08 : -0.08) : 0)) * v;
            else {
              rot = mx * 0.2 * v;
              sx *= 1 + 0.1 * v * Math.abs(mx) - 0.06 * v * Math.abs(my); sy *= 1 + 0.1 * v * Math.abs(my) - 0.06 * v * Math.abs(mx);
            }
            if (v > 0.05) {
              const tc = A.tint(def, logical, color);
              g.globalCompositeOperation = 'lighter';
              for (let j = 1; j <= 2; j++) {
                g.globalAlpha = alpha * v * (j === 1 ? 0.3 : 0.14);
                const tx = ax - mx * cell * 0.17 * j, ty = ay - my * cell * 0.17 * j, tw = dw2 * (1 - j * 0.06);
                A.blit(g, tc, tx, ty, tw, tw);
              }
              g.globalCompositeOperation = 'source-over'; g.globalAlpha = alpha;
            }
          }
          if (e.lunge > 0 && e.dying <= 0 && !rigid) {
            const q = e.lunge, wind = q < 0.3 ? Math.sin(q / 0.3 * Math.PI / 2) : Math.max(0, 1 - (q - 0.3) / 0.15), strike = q >= 0.3 ? Math.sin((q - 0.3) / 0.7 * Math.PI) : 0;
            sx *= 1 + 0.1 * wind - 0.08 * strike; sy *= 1 - 0.12 * wind + 0.16 * strike;
          }
          if (e.dying > 0 && !e.silent) A.breakApart(g, def, ax, ay, dw2, logical, dieK, e.seed);
          else if (e.spawnT < 1 && e.dying <= 0) A.materialize(g, def, ax, ay, dw2, logical, spawnK);
          else {
            // under-glow by status (burn smoulders orange under the art, shock crackles violet) - never covers the art
            if (e.dying <= 0 && e.spawnT >= 1 && !frozen && (e.status.burn > 0 || e.status.shock > 0)) {
              g.globalCompositeOperation = 'lighter';
              g.globalAlpha = 0.32 + 0.14 * Math.sin(time * 9 + e.seed);
              const gs = dw2 * 0.95;
              g.drawImage(C().glow(e.status.burn > 0 ? '#ff6a1a' : '#a46bff'), x - gs / 2, y - gs / 2 + dw2 * 0.06, gs, gs);
              g.globalCompositeOperation = 'source-over'; g.globalAlpha = alpha;
            }
            ART().draw(g, def, x, y, dw2, logical, { t: idle, seed: e.seed, frozen, alpha, sx, sy, rot, hit: frozen ? 0 : fl * (rf ? 0.5 : 1), boost: 0.85 + 0.15 * dep, empty: e.emptyT > 0 });
            // grunt-ship: where the ship is drawn (its missiles launch from its wingtips: G.ShipFX.launch)
            if (rigid) e._dr = { x, y, dw: dw2, rot, k: ART().frameAt ? ART().frameAt(def, { t: idle, seed: e.seed, frozen }) : 0 };
            if (frozen && e.dying <= 0 && e.spawnT >= 1) drawIce(g, e, x, y, dw2, logical, shape, 0, time, def);
            else if (e.thawT > 0 && e.dying <= 0) drawThaw(g, e, x, y, dw2, logical, shape, 0);
            if (chg > 0.02 && e.dying <= 0) {
              g.globalCompositeOperation = 'lighter'; g.globalAlpha = chg * 0.85;
              ART().blit(g, ART().tint(def, logical, '#ff2040'), x, y, dw2, dw2);
              g.globalCompositeOperation = 'source-over';
            }
            if (e.flash > 0.02 && e.dying <= 0) {
              g.globalCompositeOperation = 'lighter';
              const fw = rigid ? dw2 : dw2 * (1 + Math.min(1.8, e.flash) * 0.1);
              const rfk = rf ? 0.45 : 1; // acceptance suggestion 2: 减少闪光 dims the white-hot hit silhouette
              g.globalAlpha = fl * alpha * rfk;
              ART().blit(g, ART().tint(def, logical, e.flashColor || '#ffffff'), x, y, fw * (rigid ? 1 : 1 + fl * 0.14), fw * (rigid ? 1 : 1 - fl * 0.1));
              if (e.flash > 1) { g.globalAlpha = Math.min(1, e.flash - 1) * 0.6 * alpha * rfk; g.drawImage(C().glow('#ffffff'), x - fw * 0.55, y - fw * 0.55, fw * 1.1, fw * 1.1); }
              g.globalCompositeOperation = 'source-over';
            }
          }
        } else if (ph === 1 && !art) {
          const variant = e.dying > 0 && !e.silent ? 'white' : 'base';
          const spr = enemySprite(shape, color, logical, variant, pat);
          const rotA = shape === 'hex' || shape === 'star' ? time * 0.6 + e.seed : 0;
          if (rotA) { g.save(); g.translate(x, y); g.rotate(frozen ? e.seed : rotA); g.drawImage(spr, -dw / 2, -dw / 2, dw, dw); g.restore(); }
          else g.drawImage(spr, x - dw / 2, y - dw / 2, dw, dw);
          // bosses-1 画质 低: a phase boss's outline thickens with the phase (1 / 2 / 3 px), the old look otherwise
          if (e.phase > 1 && e.dying <= 0) {
            g.save(); g.translate(x, y); g.strokeStyle = color; g.lineWidth = e.phase; g.globalAlpha = alpha * 0.9;
            shapePath(g, shape, dw * 0.3); g.stroke(); g.restore();
          }
          if (frozen && e.dying <= 0 && e.spawnT >= 1) drawIce(g, e, x, y, dw, logical, shape, rotA ? e.seed : 0, time);
          else if (e.thawT > 0 && e.dying <= 0) drawThaw(g, e, x, y, dw, logical, shape, rotA ? e.seed : 0);
          // attack wind-up: red overdrive
          if (chg > 0.02 && e.dying <= 0) {
            g.globalCompositeOperation = 'lighter'; g.globalAlpha = chg * 0.9;
            g.drawImage(enemySprite(shape, '#ff2040', logical, 'tint'), x - dw / 2, y - dw / 2, dw, dw);
            g.globalCompositeOperation = 'source-over';
          }
          // hit flash: white-hot (flash > 1 = extra bright second pass)
          if (e.flash > 0.02 && e.dying <= 0) {
            g.globalCompositeOperation = 'lighter';
            const fw = dw * (1 + Math.min(1.8, e.flash) * 0.12);
            const rfk = G.FX && G.FX.reduceFlash ? 0.45 : 1;
            g.globalAlpha = Math.min(1, e.flash) * alpha * rfk;
            g.drawImage(enemySprite(shape, e.flashColor || '#ffffff', logical, 'white'), x - fw / 2, y - fw / 2, fw, fw);
            if (e.flash > 1) { g.globalAlpha = Math.min(1, e.flash - 1) * 0.6 * alpha * rfk; g.drawImage(C().glow('#ffffff'), x - fw * 0.55, y - fw * 0.55, fw * 1.1, fw * 1.1); }
            g.globalCompositeOperation = 'source-over';
          }
        }
        if (probeSpr) HP().accEnd(g, 'sprite:' + e.uid, e.uid);
        if (ph === 1 && e.status.shock > 0 && e.dying <= 0 && ((time * 20 + e.seed * 7) | 0) % 3 === 0) {
          g.globalAlpha = 0.9; g.globalCompositeOperation = 'lighter';
          g.strokeStyle = '#d6a6ff'; g.lineWidth = 1.3;
          g.beginPath();
          const ph = Math.floor(time * 20);
          for (let k = 0; k < 2; k++) {
            const a = hash(e.seed * 13 + ph * 7 + k) * 6.28, ra = cell * 0.28, rb = cell * 0.48;
            g.moveTo(x + Math.cos(a) * ra, y + Math.sin(a) * ra);
            g.lineTo(x + Math.cos(a + 0.3) * (ra + rb) / 2 + (hash(ph + k * 3 + e.seed) - 0.5) * 6, y + Math.sin(a + 0.3) * (ra + rb) / 2);
            g.lineTo(x + Math.cos(a) * rb, y + Math.sin(a) * rb);
          }
          g.stroke();
          g.globalCompositeOperation = 'source-over';
        }
        g.globalAlpha = 1;
        if (ph !== 2 || e.dying > 0 || e.spawnT < 0.6) continue;
        if (trace) trace.push([2, e.uid]);
        occ = R.threats && R.threats.has(e.uid) ? [] : null;
        // trait badges (explode fuse, split cracks, armor frame, heal cross, summon orbit, slow bar)
        drawTraits(g, e, x, y, r0, cell, time, color);
        // enemy shield bubble; its number sits on a blue chip at the bubble's left edge (playtest-2 N-c: as a plain
        // number next to the hp it read as "16 8")
        if (e.shield > 0) {
          g.save(); g.globalCompositeOperation = 'lighter';
          g.strokeStyle = 'rgba(90,184,255,0.85)'; g.lineWidth = 2;
          g.beginPath(); g.arc(x, y, cell * 0.44 * Math.min(1.3, sz), 0, Math.PI * 2); g.stroke();
          g.restore();
          const sc = shieldChip(g, x - cell * 0.5 + 2, p.y - cell * 0.05, e.shield);
          lab(g, 'shield', e.uid, sc.x, sc.y, sc.w, sc.h);
        }
        // hp: always visible (playtest: 7 hp and 5 hp enemies must look different). Normal enemies: thin bar + the
        // number at its right end; elites / boss: wider bar with the number above it.
        const normal = tier === 'normal';
        const bw = normal ? cell * 0.42 : cell * 0.62 * Math.min(1.3, sz);
        // ns1a (hud-overlap R4): never below the bottom row's resting bar - the row-6 attack lunge used to carry the bar and
        // number into the pip tray, which clips them out; and (small boards) an elite's wide bar stays clear of the status
        // row of the enemy below (that row starts at 0.62 cell - 6 under this centre). bosses-1: + grow (a drawCap above
        // 1.6 grows the sprite downward, the bar follows it). boss1-n (hud-overlap R3): a big normal enemy's number (right of
        // the bar, 8 px below it) also ends above that status row (- 16, was - 11: a marching 霓虹君王 in row 3 under a
        // carapace); a boss / elite in rows 4-5 lifts its bar clear of the "自爆!" / "下回合自爆" warning, which sits above
        // the sprite of a self-destructer in the next row (攻城巨像 marching over a volatile)
        const bx = normal ? x - bw / 2 - cell * 0.09 : x - bw / 2, by = Math.min(p.y + grow + cell * 0.36 * Math.min(1.25, sz), L.board.y + L.board.h - cell * 0.14, p.y + grow + cell * 0.62 - (normal ? 16 : 11), !normal && e.row >= lastRow - 2 ? p.y + grow + cell * 0.56 - 15 : Infinity);
        if (e.maxHp > 0) {
          const k = Math.max(0, Math.min(1, e.hp / e.maxHp));
          g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(bx - 1, by - 1, bw + 2, 5);
          if (e.hpGhost > e.hp) { g.fillStyle = 'rgba(255,255,255,0.75)'; g.fillRect(bx, by, bw * Math.min(1, e.hpGhost / e.maxHp), 3); }
          g.fillStyle = k > 0.5 ? '#5dff9a' : k > 0.25 ? '#ffd44a' : '#ff4a6a';
          g.fillRect(bx, by, bw * k, 3);
          const hpTxt = Math.max(0, Math.ceil(e.hp));
          if (!normal) { outlined(g, hpTxt, x, by - 6, 11, '#ffffff', 'center'); labText(g, 'hpNum', e.uid, hpTxt, x, by - 6); }
          else { outlined(g, hpTxt, bx + bw + 2.5, by + 1.5, 10, k < 1 ? '#ffffff' : '#d8ffe4', 'left'); labText(g, 'hpNum', e.uid, hpTxt, bx + bw + 2.5, by + 1.5); }
          lab(g, 'hpBar', e.uid, bx - 1, by - 1, bw + 2, 5);
        }
        // boss / elite name plate
        if (tier === 'boss' && def.name) {
          g.font = G.font(10, '800');
          const pt = e.phase ? e.phaseTotal || 3 : 0, pipsW = pt ? (pt - 1) * PIP_SP + 2 * PIP_R : 0;
          const nw = g.measureText(def.name).width + 12, tw = nw + (pipsW ? pipsW + 5 : 0), ny = by + 11;
          g.fillStyle = 'rgba(10,4,20,0.85)'; g.fillRect(x - tw / 2, ny - 7, tw, 14);
          g.strokeStyle = color; g.lineWidth = 1; g.strokeRect(x - tw / 2 + 0.5, ny - 6.5, tw - 1, 13);
          g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(def.name, x - tw / 2 + nw / 2, ny + 0.5);
          lab(g, 'name', e.uid, x - tw / 2, ny - 7, tw, 14);
          if (pipsW) bossPhasePips(g, x + tw / 2 - 5 - pipsW / 2, ny + 0.5, e.phase, pt, color);
        }
        if (tier === 'boss' && marching && !frozen) staggerGauge(g, e, x, p.y, r0, time, cell, fcs && fcs[e.uid]);
        // on-grid hints (qa Q7 / enemies.md "提示")
        const trs = e.traits && e.traits.length ? e.traits : (def.traits || []);
        if (!frozen && trs.indexOf('selfDestruct') >= 0 && e.row >= lastRow - 1) {
          const blink = 0.5 + 0.5 * Math.sin(time * 12);
          g.save(); g.globalAlpha = 0.5 + 0.5 * blink;
          g.strokeStyle = '#ff3b5c'; g.lineWidth = 2;
          g.beginPath(); g.roundRect ? g.roundRect(L.board.x + e.col * cell + 2, L.board.y + e.row * cell + 2, cell - 4, cell - 4, 6) : g.rect(L.board.x + e.col * cell + 2, L.board.y + e.row * cell + 2, cell - 4, cell - 4); g.stroke();
          g.restore();
          outlined(g, e.row >= lastRow ? '自爆!' : '下回合自爆', x, p.y - r0 - 4, 10, blink > 0.5 ? '#ff5a78' : '#ffd0d8', 'center');
          labText(g, 'selfDestruct', e.uid, e.row >= lastRow ? '自爆!' : '下回合自爆', x, p.y - r0 - 4);
        }
        if (!frozen && trs.indexOf('spawner') >= 0) {
          const max = def.spawnMax != null ? def.spawnMax : Infinity, left = max - (e.spawned || 0);
          const n = Math.min(def.spawnCount != null ? def.spawnCount : 1, left);
          if (n > 0) { outlined(g, '+' + n, x + r0 * 0.9, p.y - r0 * 0.75, 11, '#b6ff6a', 'center'); labText(g, 'spawn', e.uid, '+' + n, x + r0 * 0.9, p.y - r0 * 0.75); }
        }
        if (def.ranged || e.ranged) {
          const cx0 = x - r0 * 0.95, cy0 = p.y + r0 * 0.55, cr = 4.5;
          g.save(); g.strokeStyle = '#ff6a80'; g.lineWidth = 1.3;
          g.beginPath(); g.arc(cx0, cy0, cr, 0, Math.PI * 2);
          g.moveTo(cx0 - cr - 2, cy0); g.lineTo(cx0 - 1.5, cy0); g.moveTo(cx0 + 1.5, cy0); g.lineTo(cx0 + cr + 2, cy0);
          g.moveTo(cx0, cy0 - cr - 2); g.lineTo(cx0, cy0 - 1.5); g.moveTo(cx0, cy0 + 1.5); g.lineTo(cx0, cy0 + cr + 2);
          g.stroke(); g.restore();
        }
        // tier marks: elite = gold crown, boss = big pink crown
        if (tier === 'elite') { crown(g, x, p.y - r0 - 8, 12, '#ffcc33'); lab(g, 'crown', e.uid, x - 6.75, p.y - r0 - 8 - 12 * 0.32 - 0.75, 13.5, 12 * 0.62 + 1.5); }
        else if (tier === 'boss') { crown(g, x, p.y + grow - r0 - 8, 18, '#ff5ad8'); lab(g, 'crown', e.uid, x - 9.75, p.y + grow - r0 - 8 - 18 * 0.32 - 0.75, 19.5, 18 * 0.62 + 1.5); }
        // boss intent (pattern step announced at the start of the player turn)
        let it = model.intents && model.intents[e.uid];
        if (it && tier === 'boss') it = liveIntent(e.uid, it);
        if (it) {
          let iy = p.y + grow - r0 - (tier === 'boss' ? 18 : 10);
          if (iy - 30 < L.board.y) iy = by + (tier === 'boss' ? 50 : 34); // bosses-1: never over the queue strip (tests/e2e/bosses); boss1-n: the phase pips sit in the name plate, so 50 clears it
          const ib = intentPlate(g, L, x, iy, it, color, time, e.delayed || !!(R.previewDelay && R.previewDelay.has(e.uid)));
          lab(g, 'intent', e.uid, ib.x, ib.y, ib.w, ib.h);
        }
        // lock-on reticle
        if (model.lockUid === e.uid) {
          g.save(); g.translate(x, p.y); g.rotate(time * 2);
          g.strokeStyle = '#ff3b5c'; g.lineWidth = 2; const rr = r0 * 1.15;
          g.beginPath();
          for (let k = 0; k < 4; k++) { g.rotate(Math.PI / 2); g.moveTo(rr, -rr * 0.35); g.lineTo(rr, rr * 0.35); g.moveTo(rr + 2, 0); g.lineTo(rr + 7, 0); }
          g.stroke(); g.restore();
        }
        // status icons (stack counts outlined, >= 10px)
        let ix = x - cell * 0.38;
        const iy = p.y - cell * 0.38;
        for (const st of STATUS_KEYS.concat(Object.keys(e.status).filter(k => !STATUS_COLOR[k]))) {
          const v = e.status[st];
          // ns1a (hud-overlap R3): the last icon also has to end before the neighbour's first one (small boards)
          if (!(v > 0) || ix > x + cell * 0.3 || ix + 18 > x + cell * 0.62) continue;
          if (STATUS_COLOR[st]) glyph(g, st, ix + 5, iy, 10, STATUS_COLOR[st]);
          else glyph(g, 'gold', ix + 5, iy, 9, '#d8deff'); // status the renderer doesn't know yet: neutral diamond + count
          if (!STATUS_NONUM[st]) outlined(g, v, ix + 10.5, iy + 1, 10, '#ffffff', 'left');
          if ((HP() && HP().on) || occ) { g.font = G.font(10, '800'); const tw = g.measureText(snum(e, st)).width; lab(g, 'status-' + st, e.uid, ix, iy - 6, 10.5 + tw + 1.5, 12); }
          ix += 18;
        }
        // visual-2 A 战况 open (R.threats, set by battle-ui from src/ui/intel.js): an enemy that hits you next turn shows a
        // red ⚔ plate with the damage it will deal, in the attack number's slot (same box height, right edge; a little
        // wider for 2-digit numbers). Not drawn where the 战况 panel lies (R.threatAvoid): the panel lists it.
        // acceptance S3-3: when that slot would cover one of the enemy's own labels (the "自爆!" warning of a bottom-row
        // self-destructer, a 3rd status icon) the plate moves down to the middle of the cell's right side
        const thr = R.threats && !it ? R.threats.get(e.uid) : null;
        const mine = occ; occ = null;
        if (thr != null) {
          g.font = G.font(11, '900');
          const tw = g.measureText(String(thr)).width, pw = Math.max(18.5, tw + 15);
          const clear = (cy, x1) => !mine || !mine.some((r) => r.x < x1 && r.x + r.w > x1 - pw && r.y < cy + 6.5 && r.y + r.h > cy - 6.5);
          // slots: the attack number's (top right), the middle of the right side, the same pushed to the cell edge + 1.5
          // (a neighbour's leftmost label, its shield chip, starts 2 px inside its cell); none clear -> the first.
          // R.threatTopOnly: debug only (the hud-overlap self-check pins the plate to its top slot)
          const slots = [[iy, x + cell * 0.46], [p.y, x + cell * 0.46], [p.y, x + cell * 0.5 + 1.5], [iy, x + cell * 0.5 + 1.5]];
          const sl = (!R.threatTopOnly && slots.find((q) => clear(q[0], q[1]))) || slots[0];
          const cy = sl[0], x1 = sl[1], ty = cy - 6.5;
          const av = R.threatAvoid;
          if (!av || x1 < av.x || x1 - pw > av.x + av.w || ty + 13 < av.y - 2 || ty > av.y + av.h + 2) {
            g.fillStyle = 'rgba(120,8,30,0.94)'; g.strokeStyle = '#ff3b5c'; g.lineWidth = 1;
            g.beginPath(); g.roundRect ? g.roundRect(x1 - pw, ty, pw, 13, 4) : g.rect(x1 - pw, ty, pw, 13); g.fill(); g.stroke();
            glyph(g, 'sword', x1 - pw + 7, cy, 8, '#ffd0d8');
            outlined(g, thr, x1 - 2.5, cy + 1, 11, '#ffffff', 'right');
            lab(g, 'threat', e.uid, x1 - pw, ty, pw, 13);
          }
        } else if ((e.row === lastRow || def.ranged || e.ranged) && !frozen && !it) {
          // intent: contact-row / ranged attacker shows its attack
          const atk = e.atk != null ? e.atk : def.atk;
          if (atk) {
            outlined(g, atk, x + cell * 0.46, iy + 1, 11, '#ff6a80', 'right');
            if (HP() && HP().on) { const tw = g.measureText(String(atk)).width; const aw = Math.max(18.5, tw); lab(g, 'atk', e.uid, x + cell * 0.46 - aw, iy - 6.5, aw, 13); }
            glyph(g, 'sword', x + cell * 0.46 - 14, iy, 9, '#ff3b5c');
          }
        }
      }
      g.globalAlpha = 1;
    },
    // the perspective camera's enemies: sprites stand on their cells (stand()), labels laid out per block (labels3D)
    drawEnemies3D(g, L, model, time, opts) {
      const cell = L.board.cell, fcs = (opts && opts.forecast) || null;
      if (ART() && ART().frame) ART().frame(); // sprite-cache clock (LRU budget)
      const list = model.enemyList;
      const lastRow = L.board.rows - 1;
      // 3D 阶段 1: on the perspective board every enemy stands on its cell (stand()): sizes around the sprite follow its
      // sprite cell (cellS), the labels are laid out by labels3D
      const P3 = !G.Layout.isFlat(L);
      // pass 1: contact-row danger glow (under everything)
      g.globalCompositeOperation = 'lighter';
      for (let i = 0; i < list.length; i++) {
        const e = list[i];
        if (e.dying > 0 || e.spawnT < 1 || e.status.freeze > 0) continue;
        if (e.row !== lastRow && !(e.defObj.ranged || e.ranged)) continue;
        const p = enemyPos(L, e);
        g.globalAlpha = 0.22 + 0.16 * Math.sin(time * 5 + e.seed);
        if (P3) { const c3 = G.Layout.spriteCell(L, e.row + 0.5), ga = G.Layout.groundAspect(L, e.row + 0.5); g.drawImage(C().glow('#ff2050'), p.x - c3 * 0.62, p.y - c3 * 0.5 * ga, c3 * 1.24, c3 * 1.05 * ga); }
        else g.drawImage(C().glow('#ff2050'), p.x - cell * 0.62, p.y - cell * 0.3, cell * 1.24, cell * 1.05);
      }
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      // visual-1 acceptance S2-1: three passes, so nothing the player reads is covered by a neighbour's opaque sprite:
      // 0 = floor (glow pools + contact shadows), 1 = the sprites in depth order (far rows first, so nearer ones overlap
      // them), 2 = hp bars / numbers, shield chips, status icons, trait badges, crowns, intents - on top of every sprite.
      // R.traceOrder = true records [pass, uid] in R.drawOrder (e2e: tests/e2e/visual-order.e2e.js).
      const ord = depthOrder(L, list), trace = R.traceOrder ? (R.drawOrder = []) : null;
      // R.labelsSinglePass (debug only, the hud-overlap self-check): the old one-pass order (sprite, then its labels,
      // enemy by enemy) - a neighbour's sprite then covers labels; the e2e must catch it
      const NE = ord.length, one = !!R.labelsSinglePass;
      let plans3D = null;
      const sts = P3 ? new Array(NE) : null; // stand() of each enemy, once per frame (阶段 1 帧时修正)
      for (let s = 0; s < 3 * NE; s++) {
        const ph = one ? s % 3 : Math.floor(s / NE), i = one ? Math.floor(s / 3) : s % NE;
        const e = ord[i];
        const def = e.phase > 1 ? phaseDef(e.defObj, e.phase) : e.defObj;
        const tier = def.tier || 'normal';
        const tierScale = tier === 'boss' ? 1.35 : tier === 'elite' ? 1.12 : 1;
        // bosses-1: def.drawCap lifts the 1.6 cap (霓虹君王 1.8) while it stands still; never while it marches (must-fix 3)
        const marching = (e.traits || []).indexOf('march') >= 0;
        const sz = Math.min(def.drawCap && !marching ? def.drawCap : 1.6, (def.size || 1) * tierScale);
        const st = P3 ? sts[i] || (sts[i] = stand(L, e, def, sz)) : null, p = P3 ? st.p : enemyPos(L, e), cellS = P3 ? st.sc : cell;
        let scale = 1, alpha = 1, yOff = 0;
        if (e.spawnT < 1) { const k = Math.min(1, e.spawnT); scale = Math.max(0.01, easeOutBack(k)); yOff = -(1 - k) * cellS * 0.7; alpha = Math.min(1, k * 2); }
        if (e.dying > 0) { scale = e.silent ? Math.max(0.2, 1 - e.dying * 2) : 1 + e.dying * 2.5; alpha = Math.max(0, 1 - e.dying * 5.5); }
        const frozen = e.status.freeze > 0;
        const bob = frozen || e.dying > 0 ? 0 : Math.sin(time * 3 + e.seed) * cellS * 0.03;
        // grunt-ship: a ship is rigid - no breathing, no swell on the charge / hit, no squash and stretch
        const rigid = !!(SHIP() && SHIP().rigid(def));
        const pulse = frozen || rigid ? 1 : 1 + Math.sin(time * 4 + e.seed * 2) * 0.03;
        const chg = e.charge > 0 ? e.charge : 0;
        // 3D: the art is cached at the near row's size (logicalOf) and drawn at its row's size (st.dwR)
        const logical = P3 ? logicalOf(L, sz, tier) : Math.round(cell * 1.3 * sz), dwBase = P3 ? st.dwR : logical;
        const dw = dwBase * scale * pulse * (rigid ? 1 : 1 + chg * 0.18) * (rigid ? 1 : 1 + Math.min(1, e.flash || 0) * 0.08);
        const art = ART() && ART().has(def);
        // visual-1 2.5D hover (art enemies): lifted off the grid, bobbing; the contact shadow tightens as it rises
        const idle = rigid ? SHIP().idleTime(e, time) : time;
        const kick = rigid ? SHIP().recoil(e) : 0;
        const bobN = frozen || e.dying > 0 ? 0 : Math.sin(idle * 2.6 + e.seed);
        const lift = cellS * (frozen ? 0.04 : 0.1) + bobN * cellS * 0.04 + kick;
        // bosses-1: a drawCap above 1.6 grows the sprite downward (its top stays where a 1.6 boss's top is), so a row-1
        // boss never paints over the queue strip (3D: stand() keeps every top below the queue strip)
        const grow = P3 ? 0 : sz > 1.6 ? (sz - 1.6) * cell * 1.3 * 0.5 + cell * 0.06 : 0; // + 0.06: the phase-3 flames reach higher
        const x = P3 ? st.cx : p.x, y = P3 ? (art ? st.cy + cellS * 0.1 - lift : st.cy + cellS * 0.1 + bob + yOff) : (art ? p.y - lift : p.y + bob + yOff) + grow;
        const shape = def.shape || 'diamond', color = def.color || '#ff33aa';
        // (阶段 1 帧时修正: patternOf only where the m5c shape sprite needs it - it rebuilds the enemy table per call)
        const r0 = cellS * 0.44 * sz;
        // boss / elite aura
        if (ph === 1 && e.dying <= 0 && tier !== 'normal') {
          g.save(); g.translate(x, y); g.globalCompositeOperation = 'lighter';
          if (tier === 'boss') {
            g.globalAlpha = 0.35 + 0.1 * Math.sin(time * 2);
            g.drawImage(C().glow(TG(color)), -r0 * 1.9, -r0 * 1.9, r0 * 3.8, r0 * 3.8);
            g.globalAlpha = 0.85; g.strokeStyle = color; g.lineWidth = 2;
            g.setLineDash([6, 5]); g.rotate(time * 0.8);
            g.beginPath(); g.arc(0, 0, r0 * 1.12, 0, Math.PI * 2); g.stroke();
            g.rotate(-time * 1.8); g.setLineDash([2, 7]); g.globalAlpha = 0.6;
            g.beginPath(); g.arc(0, 0, r0 * 1.25, 0, Math.PI * 2); g.stroke();
            g.setLineDash([]);
          } else if (!(M3() && M3().sprite && M3().sprite(def))) { // 3D: no thin 2D ring around an elite's baked sprite
            g.globalAlpha = 0.55; g.strokeStyle = color; g.lineWidth = 1.2;
            g.beginPath(); g.arc(0, 0, r0 * 1.05, 0, Math.PI * 2); g.stroke();
          }
          g.restore();
        }
        // status outline (qa Q7: icon + outline + stack count; never tint the whole enemy)
        if (ph === 1 && e.dying <= 0 && e.spawnT >= 1) {
          const sc = frozen ? STATUS_COLOR.freeze : e.status.burn > 0 ? STATUS_COLOR.burn : e.status.shock > 0 ? STATUS_COLOR.shock : null;
          if (sc) {
            const q = G.Layout.cellQuad(L, e.col, e.row, 3);
            g.save();
            g.strokeStyle = sc; g.lineWidth = frozen ? 2 : 1.5;
            g.globalAlpha = frozen ? 0.9 : 0.55 + 0.25 * Math.sin(time * 8 + e.seed);
            g.beginPath(); G.Layout.quadPath(g, q, 6); g.stroke();
            if (frozen) { // frost corners
              g.lineWidth = 2.5; g.globalAlpha = 1; const k = (cell - 6) * 0.22 * G.Layout.rowScale(L, e.row + 0.5);
              g.beginPath();
              G.Layout.quadCorner(g, q, 0, k); G.Layout.quadCorner(g, q, 2, k, true);
              g.stroke();
            }
            g.restore();
          } else if (e.thawGuard) {
            // balance-3 解冻免疫: thin dashed cyan box + a struck-through snowflake in the top-left corner
            const q = G.Layout.cellQuad(L, e.col, e.row, 3);
            g.save();
            g.strokeStyle = '#9fe6ff'; g.lineWidth = 1.2; g.globalAlpha = 0.6;
            g.setLineDash([4, 4]); g.lineDashOffset = -time * 8;
            g.beginPath(); G.Layout.quadPath(g, q, 6); g.stroke();
            g.setLineDash([]); g.globalAlpha = 0.95;
            const ix = q.pts[0].x + 8, iy = q.pts[0].y + 8;
            glyph(g, 'freeze', ix, iy, 9, '#9fe6ff');
            g.strokeStyle = '#ff5a78'; g.lineWidth = 1.6;
            g.beginPath(); g.moveTo(ix - 5, iy + 5); g.lineTo(ix + 5, iy - 5); g.stroke();
            g.restore();
          }
        }
        g.globalAlpha = alpha;
        if (ph === 0 && !art) continue;
        if (trace && ph < 2) trace.push([ph, e.uid]);
        // ns1a HUD probe: the sprite's real drawn extent (every image drawn for it in pass 1, ice shell included)
        const probeSpr = ph === 1 && HP() && HP().on && e.dying <= 0 && e.spawnT >= 1;
        if (probeSpr) HP().accBegin(g);
        if (art && ph < 2) {
          // visual-1: layered art. Hit = squash-and-stretch + rattling parts + white-hot silhouette; death = the parts
          // break apart. 2.5D: hovering over a contact shadow + glow pool, nearer rows a touch larger / brighter.
          const A = ART(), rf = G.FX.reduceFlash;
          const fl = Math.min(1, e.flash || 0);
          const dep = Math.max(0, Math.min(1, (p.y - L.board.y) / Math.max(1, L.board.h)));
          const dsc = P3 ? 1 : 0.93 + 0.07 * dep, dal = 0.8 + 0.2 * dep; // 3D: the camera already shrinks the far rows
          const spawnK = e.spawnT < 1 ? Math.max(0, Math.min(1, e.spawnT)) : 1;
          const dieL = tier === 'boss' ? 0.85 : 0.38, dieK = e.dying > 0 ? Math.min(1, e.dying / dieL) : 0;
          // Fit once per layout, independent of current bob and kick. The nose is
          // measured over the full sprite loop; leave 3 logical points to our own HP bar.
          let hullScale = 1;
          if (rigid && P3) {
            if (!plans3D) plans3D = placeLabels3D(g, L, model, ord, sts);
            const pl = plans3D.get(e.uid);
            if (pl && pl.hp) {
              const barTop = pl.F.a + pl.hp.by - 1;
              const highY = st.cy - cellS * 0.04 - 6;
              const nose = SHIP().sprite(def).all[3] * dwBase / 100;
              hullScale = Math.min(1, Math.max(0.85, (barTop - highY - 3.01) / nose));
            }
          }
          const dw2 = dwBase * hullScale * (e.spawnT < 1 ? 1 : scale) * pulse * (rigid ? 1 : 1 + chg * 0.18) * dsc;
          const gx = P3 ? st.cx : p.x, gy = P3 ? st.foot : p.y + cell * 0.36 * Math.min(1.25, sz);
          const ax = x, ay = y;
          const shA = (e.dying > 0 ? 1 - dieK : alpha * spawnK) * dal;
          if (e.dying <= 0) { alpha *= 0.9 + 0.1 * dep; g.globalAlpha = alpha; } // far rows recede into the haze
          if (ph === 0) {
            if (shA > 0.02 && !e.silent) {
            const sw = dw2 * 0.7 * (1 - bobN * 0.1), shh = P3 ? sw * 0.5 * G.Layout.groundAspect(L, st.vr) : sw * 0.32, ox = cellS * 0.05;
            // glow pool first (the neon lighting the floor), then the contact shadow cast down-right of the key light
            g.globalCompositeOperation = 'lighter';
            g.globalAlpha = shA * (frozen ? 0.2 : 0.46 - 0.08 * bobN);
            g.drawImage(C().glow(frozen ? '#6fd8ff' : TG(color)), gx - sw * 0.8, gy - shh * 0.85, sw * 1.6, shh * 1.7);
            g.globalCompositeOperation = 'source-over';
            g.globalAlpha = shA * (0.95 - bobN * 0.12);
            g.drawImage(A.shadowSprite(), gx + ox - sw * 0.36, gy - shh * 0.34, sw * 0.72, shh * 0.68);
            }
            g.globalCompositeOperation = 'source-over'; g.globalAlpha = 1;
            continue;
          }
          // motion: a smooth slide with lean + stretch + a trailing glow; attack = squash wind-up, stretch into the lunge
          let sx = rigid ? 1 : 1 + fl * 0.14, sy = rigid ? 1 : 1 - fl * 0.1, rot = 0;
          if (e.mv && e.dying <= 0) {
            const a0 = G.Layout.cellCenter(L, e.mv.from.col, e.mv.from.row), b0 = G.Layout.cellCenter(L, e.col, e.row);
            let mx = b0.x - a0.x, my = b0.y - a0.y; const ml = Math.hypot(mx, my) || 1; mx /= ml; my /= ml;
            const v = Math.sin(Math.min(1, e.mv.t / e.mv.dur) * Math.PI);
            // a ship banks into the move: the nose (down) turns towards where it goes; straight down / up it rolls a little
            if (rigid) rot = (-mx * 0.32 + (Math.abs(my) > 0.7 ? (Math.floor(e.seed * 7) % 2 ? 0.08 : -0.08) : 0)) * v;
            else {
              rot = mx * 0.2 * v;
              sx *= 1 + 0.1 * v * Math.abs(mx) - 0.06 * v * Math.abs(my); sy *= 1 + 0.1 * v * Math.abs(my) - 0.06 * v * Math.abs(mx);
            }
            if (v > 0.05) {
              const tc = A.tint(def, logical, color);
              g.globalCompositeOperation = 'lighter';
              for (let j = 1; j <= 2; j++) {
                g.globalAlpha = alpha * v * (j === 1 ? 0.3 : 0.14);
                const tx = ax - mx * cellS * 0.17 * j, ty = ay - my * cellS * 0.17 * j, tw = dw2 * (1 - j * 0.06);
                A.blit(g, tc, tx, ty, tw, tw);
              }
              g.globalCompositeOperation = 'source-over'; g.globalAlpha = alpha;
            }
          }
          if (e.lunge > 0 && e.dying <= 0 && !rigid) {
            const q = e.lunge, wind = q < 0.3 ? Math.sin(q / 0.3 * Math.PI / 2) : Math.max(0, 1 - (q - 0.3) / 0.15), strike = q >= 0.3 ? Math.sin((q - 0.3) / 0.7 * Math.PI) : 0;
            sx *= 1 + 0.1 * wind - 0.08 * strike; sy *= 1 - 0.12 * wind + 0.16 * strike;
          }
          if (e.dying > 0 && !e.silent) A.breakApart(g, def, ax, ay, dw2, logical, dieK, e.seed);
          else if (e.spawnT < 1 && e.dying <= 0) A.materialize(g, def, ax, ay, dw2, logical, spawnK);
          else {
            // under-glow by status (burn smoulders orange under the art, shock crackles violet) - never covers the art
            if (e.dying <= 0 && e.spawnT >= 1 && !frozen && (e.status.burn > 0 || e.status.shock > 0)) {
              g.globalCompositeOperation = 'lighter';
              g.globalAlpha = 0.32 + 0.14 * Math.sin(time * 9 + e.seed);
              const gs = dw2 * 0.95;
              g.drawImage(C().glow(e.status.burn > 0 ? '#ff6a1a' : '#a46bff'), x - gs / 2, y - gs / 2 + dw2 * 0.06, gs, gs);
              g.globalCompositeOperation = 'source-over'; g.globalAlpha = alpha;
            }
            ART().draw(g, def, x, y, dw2, logical, { t: idle, seed: e.seed, frozen, alpha, sx, sy, rot, hit: frozen ? 0 : fl * (rf ? 0.5 : 1), boost: 0.85 + 0.15 * dep, empty: e.emptyT > 0 });
            // grunt-ship: where the ship is drawn (its missiles launch from its wingtips: G.ShipFX.launch)
            if (rigid) e._dr = { x, y, dw: dw2, rot, k: ART().frameAt ? ART().frameAt(def, { t: idle, seed: e.seed, frozen }) : 0 };
            if (frozen && e.dying <= 0 && e.spawnT >= 1) drawIce(g, e, x, y, dw2, logical, shape, 0, time, def);
            else if (e.thawT > 0 && e.dying <= 0) drawThaw(g, e, x, y, dw2, logical, shape, 0);
            if (chg > 0.02 && e.dying <= 0) {
              g.globalCompositeOperation = 'lighter'; g.globalAlpha = chg * 0.85;
              A.blit(g, A.tint(def, logical, '#ff2040'), x, y, dw2, dw2);
              g.globalCompositeOperation = 'source-over';
            }
            if (e.flash > 0.02 && e.dying <= 0) {
              g.globalCompositeOperation = 'lighter';
              const fw = rigid ? dw2 : dw2 * (1 + Math.min(1.8, e.flash) * 0.1);
              const rfk = rf ? 0.45 : 1; // acceptance suggestion 2: 减少闪光 dims the white-hot hit silhouette
              g.globalAlpha = fl * alpha * rfk;
              A.blit(g, A.tint(def, logical, e.flashColor || '#ffffff'), x, y, fw * (rigid ? 1 : 1 + fl * 0.14), fw * (rigid ? 1 : 1 - fl * 0.1));
              if (e.flash > 1) { g.globalAlpha = Math.min(1, e.flash - 1) * 0.6 * alpha * rfk; g.drawImage(C().glow('#ffffff'), x - fw * 0.55, y - fw * 0.55, fw * 1.1, fw * 1.1); }
              g.globalCompositeOperation = 'source-over';
            }
          }
        } else if (ph === 1 && !art) {
          const variant = e.dying > 0 && !e.silent ? 'white' : 'base';
          const spr = enemySprite(shape, color, logical, variant, patternOf(def));
          const rotA = shape === 'hex' || shape === 'star' ? time * 0.6 + e.seed : 0;
          if (rotA) { g.save(); g.translate(x, y); g.rotate(frozen ? e.seed : rotA); g.drawImage(spr, -dw / 2, -dw / 2, dw, dw); g.restore(); }
          else g.drawImage(spr, x - dw / 2, y - dw / 2, dw, dw);
          // bosses-1 画质 低: a phase boss's outline thickens with the phase (1 / 2 / 3 px), the old look otherwise
          if (e.phase > 1 && e.dying <= 0) {
            g.save(); g.translate(x, y); g.strokeStyle = color; g.lineWidth = e.phase; g.globalAlpha = alpha * 0.9;
            shapePath(g, shape, dw * 0.3); g.stroke(); g.restore();
          }
          if (frozen && e.dying <= 0 && e.spawnT >= 1) drawIce(g, e, x, y, dw, logical, shape, rotA ? e.seed : 0, time);
          else if (e.thawT > 0 && e.dying <= 0) drawThaw(g, e, x, y, dw, logical, shape, rotA ? e.seed : 0);
          // attack wind-up: red overdrive
          if (chg > 0.02 && e.dying <= 0) {
            g.globalCompositeOperation = 'lighter'; g.globalAlpha = chg * 0.9;
            g.drawImage(enemySprite(shape, '#ff2040', logical, 'tint'), x - dw / 2, y - dw / 2, dw, dw);
            g.globalCompositeOperation = 'source-over';
          }
          // hit flash: white-hot (flash > 1 = extra bright second pass)
          if (e.flash > 0.02 && e.dying <= 0) {
            g.globalCompositeOperation = 'lighter';
            const fw = dw * (1 + Math.min(1.8, e.flash) * 0.12);
            const rfk = G.FX && G.FX.reduceFlash ? 0.45 : 1;
            g.globalAlpha = Math.min(1, e.flash) * alpha * rfk;
            g.drawImage(enemySprite(shape, e.flashColor || '#ffffff', logical, 'white'), x - fw / 2, y - fw / 2, fw, fw);
            if (e.flash > 1) { g.globalAlpha = Math.min(1, e.flash - 1) * 0.6 * alpha * rfk; g.drawImage(C().glow('#ffffff'), x - fw * 0.55, y - fw * 0.55, fw * 1.1, fw * 1.1); }
            g.globalCompositeOperation = 'source-over';
          }
        }
        if (probeSpr) HP().accEnd(g, 'sprite:' + e.uid, e.uid);
        if (ph === 1 && e.status.shock > 0 && e.dying <= 0 && ((time * 20 + e.seed * 7) | 0) % 3 === 0) {
          g.globalAlpha = 0.9; g.globalCompositeOperation = 'lighter';
          g.strokeStyle = '#d6a6ff'; g.lineWidth = 1.3;
          g.beginPath();
          const ph = Math.floor(time * 20);
          for (let k = 0; k < 2; k++) {
            const a = hash(e.seed * 13 + ph * 7 + k) * 6.28, ra = cellS * 0.28, rb = cellS * 0.48;
            g.moveTo(x + Math.cos(a) * ra, y + Math.sin(a) * ra);
            g.lineTo(x + Math.cos(a + 0.3) * (ra + rb) / 2 + (hash(ph + k * 3 + e.seed) - 0.5) * 6, y + Math.sin(a + 0.3) * (ra + rb) / 2);
            g.lineTo(x + Math.cos(a) * rb, y + Math.sin(a) * rb);
          }
          g.stroke();
          g.globalCompositeOperation = 'source-over';
        }
        g.globalAlpha = 1;
        if (ph !== 2 || e.dying > 0 || e.spawnT < 0.6) continue;
        if (trace) trace.push([2, e.uid]);
        occ = R.threats && R.threats.has(e.uid) ? [] : null;
        if (P3) {
          if (!plans3D) plans3D = placeLabels3D(g, L, model, ord, sts);
          const pl = plans3D.get(e.uid);
          if (pl) draw3D(g, L, model, e, def, st, pl, x, y, r0, sz, time, fcs, frozen, marching, color);
          occ = null;
          continue;
        }
        // trait badges (explode fuse, split cracks, armor frame, heal cross, summon orbit, slow bar)
        drawTraits(g, e, x, y, r0, cell, time, color);
        // enemy shield bubble; its number sits on a blue chip at the bubble's left edge (playtest-2 N-c: as a plain
        // number next to the hp it read as "16 8")
        if (e.shield > 0) {
          g.save(); g.globalCompositeOperation = 'lighter';
          g.strokeStyle = 'rgba(90,184,255,0.85)'; g.lineWidth = 2;
          g.beginPath(); g.arc(x, y, cell * 0.44 * Math.min(1.3, sz), 0, Math.PI * 2); g.stroke();
          g.restore();
          const sc = shieldChip(g, x - cell * 0.5 + 2, p.y - cell * 0.05, e.shield);
          lab(g, 'shield', e.uid, sc.x, sc.y, sc.w, sc.h);
        }
        // hp: always visible (playtest: 7 hp and 5 hp enemies must look different). Normal enemies: thin bar + the
        // number at its right end; elites / boss: wider bar with the number above it.
        const normal = tier === 'normal';
        const bw = normal ? cell * 0.42 : cell * 0.62 * Math.min(1.3, sz);
        // ns1a (hud-overlap R4): never below the bottom row's resting bar - the row-6 attack lunge used to carry the bar and
        // number into the pip tray, which clips them out; and (small boards) an elite's wide bar stays clear of the status
        // row of the enemy below (that row starts at 0.62 cell - 6 under this centre). bosses-1: + grow (a drawCap above
        // 1.6 grows the sprite downward, the bar follows it). boss1-n (hud-overlap R3): a big normal enemy's number (right of
        // the bar, 8 px below it) also ends above that status row (- 16, was - 11: a marching 霓虹君王 in row 3 under a
        // carapace); a boss / elite in rows 4-5 lifts its bar clear of the "自爆!" / "下回合自爆" warning, which sits above
        // the sprite of a self-destructer in the next row (攻城巨像 marching over a volatile)
        const bx = normal ? x - bw / 2 - cell * 0.09 : x - bw / 2, by = Math.min(p.y + grow + cell * 0.36 * Math.min(1.25, sz), L.board.y + L.board.h - cell * 0.14, p.y + grow + cell * 0.62 - (normal ? 16 : 11), !normal && e.row >= lastRow - 2 ? p.y + grow + cell * 0.56 - 15 : Infinity);
        if (e.maxHp > 0) {
          const k = Math.max(0, Math.min(1, e.hp / e.maxHp));
          g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(bx - 1, by - 1, bw + 2, 5);
          if (e.hpGhost > e.hp) { g.fillStyle = 'rgba(255,255,255,0.75)'; g.fillRect(bx, by, bw * Math.min(1, e.hpGhost / e.maxHp), 3); }
          g.fillStyle = k > 0.5 ? '#5dff9a' : k > 0.25 ? '#ffd44a' : '#ff4a6a';
          g.fillRect(bx, by, bw * k, 3);
          const hpTxt = Math.max(0, Math.ceil(e.hp));
          if (!normal) { outlined(g, hpTxt, x, by - 6, 11, '#ffffff', 'center'); labText(g, 'hpNum', e.uid, hpTxt, x, by - 6); }
          else { outlined(g, hpTxt, bx + bw + 2.5, by + 1.5, 10, k < 1 ? '#ffffff' : '#d8ffe4', 'left'); labText(g, 'hpNum', e.uid, hpTxt, bx + bw + 2.5, by + 1.5); }
          lab(g, 'hpBar', e.uid, bx - 1, by - 1, bw + 2, 5);
        }
        // boss / elite name plate
        if (tier === 'boss' && def.name) {
          g.font = G.font(10, '800');
          const pt = e.phase ? e.phaseTotal || 3 : 0, pipsW = pt ? (pt - 1) * PIP_SP + 2 * PIP_R : 0;
          const nw = g.measureText(def.name).width + 12, tw = nw + (pipsW ? pipsW + 5 : 0), ny = by + 11;
          g.fillStyle = 'rgba(10,4,20,0.85)'; g.fillRect(x - tw / 2, ny - 7, tw, 14);
          g.strokeStyle = color; g.lineWidth = 1; g.strokeRect(x - tw / 2 + 0.5, ny - 6.5, tw - 1, 13);
          g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(def.name, x - tw / 2 + nw / 2, ny + 0.5);
          lab(g, 'name', e.uid, x - tw / 2, ny - 7, tw, 14);
          if (pipsW) bossPhasePips(g, x + tw / 2 - 5 - pipsW / 2, ny + 0.5, e.phase, pt, color);
        }
        if (tier === 'boss' && marching && !frozen) staggerGauge(g, e, x, p.y, r0, time, cell, fcs && fcs[e.uid]);
        // on-grid hints (qa Q7 / enemies.md "提示")
        const trs = e.traits && e.traits.length ? e.traits : (def.traits || []);
        if (!frozen && trs.indexOf('selfDestruct') >= 0 && e.row >= lastRow - 1) {
          const blink = 0.5 + 0.5 * Math.sin(time * 12);
          g.save(); g.globalAlpha = 0.5 + 0.5 * blink;
          g.strokeStyle = '#ff3b5c'; g.lineWidth = 2;
          g.beginPath(); G.Layout.quadPath(g, G.Layout.cellQuad(L, e.col, e.row, 2), 6); g.stroke();
          g.restore();
          outlined(g, e.row >= lastRow ? '自爆!' : '下回合自爆', x, p.y - r0 - 4, 10, blink > 0.5 ? '#ff5a78' : '#ffd0d8', 'center');
          labText(g, 'selfDestruct', e.uid, e.row >= lastRow ? '自爆!' : '下回合自爆', x, p.y - r0 - 4);
        }
        if (!frozen && trs.indexOf('spawner') >= 0) {
          const max = def.spawnMax != null ? def.spawnMax : Infinity, left = max - (e.spawned || 0);
          const n = Math.min(def.spawnCount != null ? def.spawnCount : 1, left);
          if (n > 0) { outlined(g, '+' + n, x + r0 * 0.9, p.y - r0 * 0.75, 11, '#b6ff6a', 'center'); labText(g, 'spawn', e.uid, '+' + n, x + r0 * 0.9, p.y - r0 * 0.75); }
        }
        if (def.ranged || e.ranged) {
          const cx0 = x - r0 * 0.95, cy0 = p.y + r0 * 0.55, cr = 4.5;
          g.save(); g.strokeStyle = '#ff6a80'; g.lineWidth = 1.3;
          g.beginPath(); g.arc(cx0, cy0, cr, 0, Math.PI * 2);
          g.moveTo(cx0 - cr - 2, cy0); g.lineTo(cx0 - 1.5, cy0); g.moveTo(cx0 + 1.5, cy0); g.lineTo(cx0 + cr + 2, cy0);
          g.moveTo(cx0, cy0 - cr - 2); g.lineTo(cx0, cy0 - 1.5); g.moveTo(cx0, cy0 + 1.5); g.lineTo(cx0, cy0 + cr + 2);
          g.stroke(); g.restore();
        }
        // tier marks: elite = gold crown, boss = big pink crown
        if (tier === 'elite') { crown(g, x, p.y - r0 - 8, 12, '#ffcc33'); lab(g, 'crown', e.uid, x - 6.75, p.y - r0 - 8 - 12 * 0.32 - 0.75, 13.5, 12 * 0.62 + 1.5); }
        else if (tier === 'boss') { crown(g, x, p.y + grow - r0 - 8, 18, '#ff5ad8'); lab(g, 'crown', e.uid, x - 9.75, p.y + grow - r0 - 8 - 18 * 0.32 - 0.75, 19.5, 18 * 0.62 + 1.5); }
        // boss intent (pattern step announced at the start of the player turn)
        let it = model.intents && model.intents[e.uid];
        if (it && tier === 'boss') it = liveIntent(e.uid, it);
        if (it) {
          let iy = p.y + grow - r0 - (tier === 'boss' ? 18 : 10);
          if (iy - 30 < L.board.y) iy = by + (tier === 'boss' ? 50 : 34); // bosses-1: never over the queue strip (tests/e2e/bosses); boss1-n: the phase pips sit in the name plate, so 50 clears it
          const ib = intentPlate(g, L, x, iy, it, color, time, e.delayed || !!(R.previewDelay && R.previewDelay.has(e.uid)));
          lab(g, 'intent', e.uid, ib.x, ib.y, ib.w, ib.h);
        }
        // lock-on reticle
        if (model.lockUid === e.uid) {
          g.save(); g.translate(x, p.y); g.rotate(time * 2);
          g.strokeStyle = '#ff3b5c'; g.lineWidth = 2; const rr = r0 * 1.15;
          g.beginPath();
          for (let k = 0; k < 4; k++) { g.rotate(Math.PI / 2); g.moveTo(rr, -rr * 0.35); g.lineTo(rr, rr * 0.35); g.moveTo(rr + 2, 0); g.lineTo(rr + 7, 0); }
          g.stroke(); g.restore();
        }
        // status icons (stack counts outlined, >= 10px)
        let ix = x - cell * 0.38;
        const iy = p.y - cell * 0.38;
        for (const st of STATUS_KEYS.concat(Object.keys(e.status).filter(k => !STATUS_COLOR[k]))) {
          const v = e.status[st];
          // ns1a (hud-overlap R3): the last icon also has to end before the neighbour's first one (small boards)
          if (!(v > 0) || ix > x + cell * 0.3 || ix + 18 > x + cell * 0.62) continue;
          if (STATUS_COLOR[st]) glyph(g, st, ix + 5, iy, 10, STATUS_COLOR[st]);
          else glyph(g, 'gold', ix + 5, iy, 9, '#d8deff'); // status the renderer doesn't know yet: neutral diamond + count
          if (!STATUS_NONUM[st]) outlined(g, v, ix + 10.5, iy + 1, 10, '#ffffff', 'left');
          if ((HP() && HP().on) || occ) { g.font = G.font(10, '800'); const tw = g.measureText(snum(e, st)).width; lab(g, 'status-' + st, e.uid, ix, iy - 6, 10.5 + tw + 1.5, 12); }
          ix += 18;
        }
        // visual-2 A 战况 open (R.threats, set by battle-ui from src/ui/intel.js): an enemy that hits you next turn shows a
        // red ⚔ plate with the damage it will deal, in the attack number's slot (same box height, right edge; a little
        // wider for 2-digit numbers). Not drawn where the 战况 panel lies (R.threatAvoid): the panel lists it.
        // acceptance S3-3: when that slot would cover one of the enemy's own labels (the "自爆!" warning of a bottom-row
        // self-destructer, a 3rd status icon) the plate moves down to the middle of the cell's right side
        const thr = R.threats && !it ? R.threats.get(e.uid) : null;
        const mine = occ; occ = null;
        if (thr != null) {
          g.font = G.font(11, '900');
          const tw = g.measureText(String(thr)).width, pw = Math.max(18.5, tw + 15);
          const clear = (cy, x1) => !mine || !mine.some((r) => r.x < x1 && r.x + r.w > x1 - pw && r.y < cy + 6.5 && r.y + r.h > cy - 6.5);
          // slots: the attack number's (top right), the middle of the right side, the same pushed to the cell edge + 1.5
          // (a neighbour's leftmost label, its shield chip, starts 2 px inside its cell); none clear -> the first.
          // R.threatTopOnly: debug only (the hud-overlap self-check pins the plate to its top slot)
          const slots = [[iy, x + cell * 0.46], [p.y, x + cell * 0.46], [p.y, x + cell * 0.5 + 1.5], [iy, x + cell * 0.5 + 1.5]];
          const sl = (!R.threatTopOnly && slots.find((q) => clear(q[0], q[1]))) || slots[0];
          const cy = sl[0], x1 = sl[1], ty = cy - 6.5;
          const av = R.threatAvoid;
          if (!av || x1 < av.x || x1 - pw > av.x + av.w || ty + 13 < av.y - 2 || ty > av.y + av.h + 2) {
            g.fillStyle = 'rgba(120,8,30,0.94)'; g.strokeStyle = '#ff3b5c'; g.lineWidth = 1;
            g.beginPath(); g.roundRect ? g.roundRect(x1 - pw, ty, pw, 13, 4) : g.rect(x1 - pw, ty, pw, 13); g.fill(); g.stroke();
            glyph(g, 'sword', x1 - pw + 7, cy, 8, '#ffd0d8');
            outlined(g, thr, x1 - 2.5, cy + 1, 11, '#ffffff', 'right');
            lab(g, 'threat', e.uid, x1 - pw, ty, pw, 13);
          }
        } else if ((e.row === lastRow || def.ranged || e.ranged) && !frozen && !it) {
          // intent: contact-row / ranged attacker shows its attack
          const atk = e.atk != null ? e.atk : def.atk;
          if (atk) {
            outlined(g, atk, x + cell * 0.46, iy + 1, 11, '#ff6a80', 'right');
            if (HP() && HP().on) { const tw = g.measureText(String(atk)).width; const aw = Math.max(18.5, tw); lab(g, 'atk', e.uid, x + cell * 0.46 - aw, iy - 6.5, aw, 13); }
            glyph(g, 'sword', x + cell * 0.46 - 14, iy, 9, '#ff3b5c');
          }
        }
      }
      g.globalAlpha = 1;
    },
    drawPlayer(g, L, model, time) {
      const p = L.player, px = C().px();
      const key = px + '|' + p.r;
      if (!ringCache || ringKey !== key) { ringCache = buildRing(L); ringKey = key; }
      // visual-1 2.5D: the fortress sits on the grid - a contact shadow under its plinth, then the ground glow
      if (ART()) {
        const sw = p.r * 3.3, sh = p.r * 1.1;
        g.globalAlpha = 0.7; g.drawImage(ART().shadowSprite(), p.x - sw / 2, p.y + p.r * 0.55 - sh / 2, sw, sh);
      }
      // ground glow
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.35;
      g.drawImage(C().glow('#44eeff'), p.x - p.r * 2.6, p.y - p.r * 1.2, p.r * 5.2, p.r * 2.4);
      g.globalAlpha = 1;
      g.globalCompositeOperation = 'source-over';
      const A = ART(), rf = G.FX && G.FX.reduceFlash;
      const pulse = model.playerPulse || 0, hurt = model.playerFlash || 0;
      const low = model.maxHp > 0 && model.hp > 0 && model.hp / model.maxHp < 0.3;
      if (A) {
        // visual-1 fortress core: hex bastion with six towers, turning reactor rings, white-hot core.
        // card play = the core flares and energy runs out to the towers; hit = red flash + recoil; low hp = cracks + red pulse
        const lB = Math.round(p.r * 2.95), dwB = lB * (1 + pulse * 0.06);
        const jx = hurt > 0.05 ? (hash(Math.floor(time * 60)) - 0.5) * (rf ? 2 : 5) * hurt : 0;
        const bx = p.x + jx, by = p.y + hurt * 2;
        A.drawBase(g, bx, by, dwB, lB, { t: time, seed: 0, boost: 1 + pulse * 1.6 });
        if (pulse > 0.02) {
          g.save(); g.translate(bx, by); g.globalCompositeOperation = 'lighter';
          g.globalAlpha = pulse; g.strokeStyle = '#c8fbff'; g.lineWidth = 2;
          const R = dwB * 0.46;
          g.beginPath();
          for (let i = 0; i < 6; i++) { const a = i * Math.PI / 3, k = 1 - pulse; g.moveTo(Math.cos(a) * R * k * 0.9, Math.sin(a) * R * k * 0.9); g.lineTo(Math.cos(a) * R * Math.min(1, k + 0.35), Math.sin(a) * R * Math.min(1, k + 0.35)); }
          g.stroke();
          const gs = dwB * (0.5 + pulse * 0.5); g.globalAlpha = pulse * 0.7;
          g.drawImage(C().glow('#9ff8ff'), -gs / 2, -gs / 2, gs, gs);
          g.restore();
        }
        if (low) {
          g.globalCompositeOperation = 'lighter';
          g.globalAlpha = rf ? 0.22 : 0.16 + 0.14 * Math.sin(time * 5);
          g.drawImage(A.baseTint(lB, '#ff2040'), bx - dwB / 2, by - dwB / 2, dwB, dwB);
          g.globalCompositeOperation = 'source-over'; g.globalAlpha = 0.85;
          g.drawImage(A.cracks(lB), bx - dwB / 2, by - dwB / 2, dwB, dwB);
          g.globalAlpha = 1;
        }
        if (hurt > 0.02) {
          g.globalCompositeOperation = 'lighter'; g.globalAlpha = hurt * (rf ? 0.4 : 0.75);
          g.drawImage(A.baseTint(lB, '#ff3b5c'), bx - dwB / 2, by - dwB / 2, dwB, dwB);
          g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
        }
      } else {
        // 画质 低: the m5c core ring + its counter-rotating arcs
        const sr = ringCache.size * (1 + pulse * 0.12);
        g.drawImage(ringCache.cv, p.x - sr / 2, p.y - sr / 2, sr, sr);
        g.save(); g.translate(p.x, p.y);
        g.globalCompositeOperation = 'lighter';
        g.strokeStyle = 'rgba(68,238,255,0.8)'; g.lineWidth = 2;
        g.rotate(time * 1.6);
        g.beginPath(); g.arc(0, 0, p.r + 7, 0, 1.1); g.stroke();
        g.beginPath(); g.arc(0, 0, p.r + 7, Math.PI, Math.PI + 1.1); g.stroke();
        g.rotate(-time * 3.4);
        g.strokeStyle = 'rgba(255,51,170,0.7)'; g.lineWidth = 1.5;
        g.beginPath(); g.arc(0, 0, p.r - 7, 0.4, 1.6); g.stroke();
        g.beginPath(); g.arc(0, 0, p.r - 7, Math.PI + 0.4, Math.PI + 1.6); g.stroke();
        g.restore();
        g.globalCompositeOperation = 'source-over';
      }
      // hurt flash
      if (model.playerFlash > 0) {
        g.globalCompositeOperation = 'lighter';
        g.globalAlpha = model.playerFlash * (rf ? 0.5 : 1);
        g.drawImage(C().glow('#ff3b5c'), p.x - p.r * 2.2, p.y - p.r * 2.2, p.r * 4.4, p.r * 4.4);
        g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      }
      // block: honeycomb energy shield over the fortress, the number on a chip above it.
      // visual-1: the shield powers up (grows in with an overshoot) and powers down (swells and fades) instead of popping
      const dtS = Math.max(0, Math.min(0.1, time - (shieldAnim.t || time))); shieldAnim.t = time;
      const sOn = model.block > 0;
      shieldAnim.k = sOn ? Math.min(1, shieldAnim.k + dtS / 0.22) : Math.max(0, shieldAnim.k - dtS / 0.3);
      if (A && shieldAnim.k > 0.01 && (sOn || shieldAnim.k < 1)) {
        const k = shieldAnim.k, grow = sOn ? 0.62 + 0.38 * easeOutBack(k) : 1 + (1 - k) * 0.22;
        const rr = (p.r + 12 + (model.blockPulse || 0) * 6) * grow;
        g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.min(1, (0.75 + 0.15 * Math.sin(time * 2.5) + (model.blockPulse || 0) * 0.3) * (sOn ? Math.min(1, k * 1.5) : k));
        const ss = rr * 2 * 100 / 96;
        g.drawImage(A.shield(Math.round((p.r + 12) * 2 * 100 / 96)), p.x - ss / 2, p.y - ss / 2, ss, ss);
        g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      }
      if (model.block > 0) {
        const rr = p.r + (A ? 12 : 14) + (model.blockPulse || 0) * 6;
        if (A) {
          // drawn above
        } else {
          g.save(); g.translate(p.x, p.y);
          g.globalCompositeOperation = 'lighter';
          g.strokeStyle = 'rgba(90,184,255,0.9)'; g.lineWidth = 2.5;
          g.fillStyle = 'rgba(90,184,255,0.08)';
          g.beginPath();
          for (let i = 0; i < 6; i++) { const a = Math.PI / 6 + i * Math.PI / 3; g[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr); }
          g.closePath(); g.fill(); g.stroke();
          g.restore();
          g.globalCompositeOperation = 'source-over';
        }
        // acceptance suggestion 1: a badge on the fortress's lower edge (above the fortress it sat on the bottom-row
        // enemy's hp number; below it, small phones have the hand right there). Kept in 画质 低 too (readability fix).
        g.font = G.font(10, '900');
        const bc = shieldChip(g, p.x - (g.measureText(String(model.block)).width + 17) / 2, p.y + p.r * 0.9, model.block);
        if (HP() && HP().on) HP().rec(g, 'base:block', 'chrome', 'base', bc.x, bc.y, bc.w, bc.h);
      }
      // ns1a HUD probe: the fortress body (its shield bubble is additive light, like the enemies' auras)
      if (HP() && HP().on) { const br = p.r + 4; HP().rec(g, 'base', 'chrome', 'base', p.x - br, p.y - br, br * 2, br * 2); }
      // units (up to 6): fixed slots flanking the player, fly out from the core when summoned
      if (model.units && model.units.length) {
        for (const u of model.units) {
          const ud = G.Data && G.Data.units && G.Data.units[u.unit];
          const slot = unitSlot(L, u.slot || 0);
          const k = Math.min(1, u.spawnT == null ? 1 : u.spawnT), e = easeOutBack(k);
          const ux = p.x + (slot.x - p.x) * Math.min(1, e), uy = p.y + (slot.y - p.y) * Math.min(1, e) + Math.sin(time * 3 + (u.slot || 0) * 1.7) * 1.5 + (u.recoil || 0) * 3;
          u.x = ux; u.y = uy;
          // overflow summon (fx-3): the unit swells for a moment (u.pop)
          const pop = u.pop > 0 ? 1 + Math.sin(Math.min(1, (1 - u.pop) * 1.6) * Math.PI) * 0.45 : 1;
          const color = (ud && ud.color) || '#7dff8a', size = 25 * Math.max(0.2, e) * pop;
          if (u.flash > 0) {
            g.globalCompositeOperation = 'lighter'; g.globalAlpha = Math.min(1, u.flash) * 0.8;
            const gs = 20 * Math.min(1.5, Math.max(1, u.flash));
            g.drawImage(C().glow(color), ux - gs, uy - gs, gs * 2, gs * 2);
            g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
          }
          if (ART() && ART().hasUnit(u.unit)) {
            g.globalAlpha = 0.5 * Math.min(1, k); g.drawImage(ART().shadowSprite(), ux - size * 0.45, slot.y + size * 0.42 - size * 0.12, size * 0.9, size * 0.24); g.globalAlpha = 1;
          }
          if (ART() && ART().hasUnit(u.unit)) ART().drawUnit(g, u.unit, color, ux, uy, size * 1.2, time, (u.slot || 0) * 1.3);
          else g.drawImage(enemySprite((ud && ud.shape) || 'triangle', color, 25, 'base', 3), ux - size / 2, uy - size / 2, size, size);
          const atk = (u.atk || 0) + (u.tempAtk || 0);
          if (k >= 1 && atk) outlined(g, atk, ux + 10, uy + 9, u.pop > 0 ? 11 : 9, u.tempAtk || u.pop > 0 ? '#ffe14a' : '#d8ffe0', 'center');
          if (HP() && HP().on && k >= 1) { // ns1a HUD probe: the unit's art (高 draws it at 1.2x) and its attack number
            const us = ART() && ART().hasUnit(u.unit) ? size * 1.2 : size, own = 'unit' + (u.slot || 0);
            HP().rec(g, 'unit:' + (u.slot || 0), 'chrome', own, ux - us / 2, uy - us / 2, us, us);
            if (atk) HP().text(g, 'unit:' + (u.slot || 0) + ':atk', 'chrome', own, atk, ux + 10, uy + 9);
          }
        }
      }
    },
    drawTopBar(g, L, model, time) {
      const t = L.topBar;
      const bg = g.createLinearGradient(0, 0, 0, t.y + t.h);
      bg.addColorStop(0, 'rgba(10,6,30,0.95)'); bg.addColorStop(1, 'rgba(10,6,30,0.55)');
      g.fillStyle = bg; g.fillRect(0, 0, t.w, t.y + t.h);
      // visual-2 §B.10-2: the divider follows the act theme (act 1 #3df0ff ~ the old #44eeff)
      g.fillStyle = G.Colors.rgba(G.Theme ? G.Theme.active().frame : '#44eeff', 0.5); g.fillRect(0, t.y + t.h - 1, t.w, 1);
      const probe = HP() && HP().on;
      if (probe) HP().rec(g, 'topbar', 'chrome', null, 0, t.y, t.w, t.h);
      g.save(); g.translate(0, t.y);
      // HP
      const hx = 12, hy = 14, hw = 128, hh = 14;
      glyph(g, 'heart', hx + 7, hy + 7, 14, '#ff3b7a');
      const k = model.maxHp ? Math.max(0, Math.min(1, model.hp / model.maxHp)) : 0;
      g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(hx + 18, hy, hw, hh);
      if (model.hpGhost > model.hp) { g.fillStyle = 'rgba(255,255,255,0.6)'; g.fillRect(hx + 18, hy, hw * Math.min(1, model.hpGhost / model.maxHp), hh); }
      const hg = g.createLinearGradient(hx + 18, 0, hx + 18 + hw, 0);
      hg.addColorStop(0, '#ff2a6a'); hg.addColorStop(1, '#ff7a9a');
      g.fillStyle = hg; g.fillRect(hx + 18, hy, hw * k, hh);
      // visual-2 A 战况 open (R.hpLoss = damage after block next turn, from src/ui/intel.js): the part of the bar it
      // takes is hatched (acceptance S3-4: soft lines and an outlined hp number, so "60 / 75" stays readable over it)
      const hatched = R.hpLoss > 0 && model.maxHp;
      if (hatched) {
        const k0 = Math.max(0, model.hp - R.hpLoss) / model.maxHp, x0 = hx + 18 + hw * k0, x1 = hx + 18 + hw * k;
        if (x1 > x0) {
          g.save(); g.beginPath(); g.rect(x0, hy, x1 - x0, hh); g.clip();
          g.fillStyle = 'rgba(40,0,16,0.6)'; g.fillRect(x0, hy, x1 - x0, hh);
          g.strokeStyle = 'rgba(255,235,240,0.45)'; g.lineWidth = 1.2;
          g.beginPath();
          for (let sx = x0 - hh; sx < x1 + hh; sx += 5) { g.moveTo(sx, hy + hh); g.lineTo(sx + hh, hy); }
          g.stroke(); g.restore();
          g.strokeStyle = '#ffffff'; g.lineWidth = 1; g.beginPath(); g.moveTo(x0 + 0.5, hy); g.lineTo(x0 + 0.5, hy + hh); g.stroke();
        }
      }
      g.strokeStyle = 'rgba(255,90,140,0.8)'; g.lineWidth = 1; g.strokeRect(hx + 18.5, hy + 0.5, hw - 1, hh - 1);
      g.font = G.font(11, '800'); g.textAlign = 'center'; g.textBaseline = 'middle';
      const hpStr = Math.max(0, model.hp | 0) + ' / ' + (model.maxHp | 0);
      if (hatched) { g.lineJoin = 'round'; g.lineWidth = 3; g.strokeStyle = 'rgba(20,4,14,0.95)'; g.strokeText(hpStr, hx + 18 + hw / 2, hy + hh / 2 + 0.5); }
      g.fillStyle = '#fff'; g.fillText(hpStr, hx + 18 + hw / 2, hy + hh / 2 + 0.5);
      if (probe) HP().rec(g, 'top:hp', 'top', null, hx, hy, hw + 18, hh);
      // block + turn line
      g.textAlign = 'left'; g.font = G.font(11, '700');
      let lx = hx + 18;
      if (model.block > 0) { glyph(g, 'shield', lx + 5, hy + 27, 11, '#5ab8ff'); g.fillStyle = '#9fd4ff'; g.fillText(model.block, lx + 13, hy + 27.5); lx += 38; }
      if (probe && model.block > 0) HP().rec(g, 'top:block', 'top', null, hx + 18, hy + 21, 36, 13);
      g.fillStyle = 'rgba(200,210,255,0.65)';
      g.fillText('回合 ' + (model.turn || 1), lx, hy + 27.5);
      if (probe) HP().text(g, 'top:turn', 'top', null, '回合 ' + (model.turn || 1), lx, hy + 27.5);
      // powers: small icons with stack counts after the turn label (tap -> list)
      const pids = Object.keys(model.powers || {}).filter(id => model.powers[id]);
      R.powerRect = null;
      if (pids.length && G.UI) {
        let px0 = lx + g.measureText('回合 ' + (model.turn || 1)).width + 8;
        const maxN = Math.max(1, Math.floor((168 - px0) / 22));
        const n = Math.min(pids.length, pids.length > maxN ? maxN - 1 : maxN);
        const x0 = px0;
        for (let i = 0; i < n; i++) {
          const id = pids[i], ft = model.powerFlash && model.powerFlash[id] != null ? Math.max(0, 1 - (time - model.powerFlash[id]) / 0.6) : 0;
          G.UI.powerIcon(g, id, px0 + 8, hy + 27, 16, { flash: ft });
          outlined(g, model.powers[id], px0 + 15, hy + 32, 9, '#ffe0f8', 'center');
          // time1 E30 热量条: heat against 炉心's threshold, a thin bar under the badge (orange -> white when full)
          if (id === 'heat' && model.heatCap > 0) {
            const k = Math.min(1, model.powers.heat / model.heatCap);
            g.fillStyle = 'rgba(40,16,8,0.9)'; g.fillRect(px0 + 1, hy + 35, 14, 2.5);
            g.fillStyle = k >= 1 ? '#fff4e0' : '#ff8a2a'; g.fillRect(px0 + 1, hy + 35, 14 * k, 2.5);
          }
          if (probe) { const cw = g.measureText(String(model.powers[id])).width; HP().rec(g, 'top:power:' + i, 'top', null, px0, hy + 19, Math.max(16, 15 + cw / 2), 18.5); }
          px0 += 22;
        }
        if (pids.length > n) {
          g.font = G.font(10, '900'); g.fillStyle = '#ff8af0'; g.textAlign = 'left'; g.fillText('+' + (pids.length - n), px0, hy + 27.5);
          if (probe) HP().text(g, 'top:power:more', 'top', null, '+' + (pids.length - n), px0, hy + 27.5);
          px0 += 18;
        }
        R.powerRect = { x: x0 - 4, y: t.y + hy + 4, w: Math.max(48, px0 - x0 + 8), h: 48 };
      }
      // energy orb (center)
      // bugsweep-2: orb 2 px higher / 1 px smaller and the 能量 label kept inside the top bar (it reached 2 px past it and the turn banner,
      // which starts at the queue strip, covered its lower half on screens with no gap under the top bar)
      const ex = 195, ey = 26, er = 18;
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.6 + 0.25 * Math.sin(time * 3) + (model.energyPulse || 0);
      g.drawImage(C().glow('#ffd84a'), ex - er * 1.9, ey - er * 1.9, er * 3.8, er * 3.8);
      g.globalAlpha = 1; g.globalCompositeOperation = 'source-over';
      g.fillStyle = '#1a1405'; g.beginPath(); g.arc(ex, ey, er, 0, Math.PI * 2); g.fill();
      g.strokeStyle = model.energy > 0 ? '#ffe14a' : '#776a30'; g.lineWidth = 2.5; g.stroke();
      g.font = G.font(17, '900'); g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillStyle = model.energy > 0 ? '#fff7c8' : '#8a7f50';
      g.fillText(model.energy, ex, ey + 1);
      g.font = G.font(10, '700'); g.fillStyle = 'rgba(255,230,120,0.8)';
      g.fillText('能量', ex, ey + er + 5);
      if (probe) HP().rec(g, 'top:energy', 'top', null, ex - er - 1.25, ey - er - 1.25, er * 2 + 2.5, er * 2 + 1.25 + 11);
      // right: wave + gold (the corner speaker button sits at the far right, see G.Audio.drawButton)
      const rx = t.w - 60;
      g.textAlign = 'right';
      g.font = G.font(12, '800'); g.fillStyle = '#ff7ad0';
      g.fillText('波次 ' + (model.wave || 1) + '/' + (model.waveTotal || 1), rx, 20);
      if (probe) HP().text(g, 'top:wave', 'top', null, '波次 ' + (model.wave || 1) + '/' + (model.waveTotal || 1), rx, 20);
      g.font = G.font(12, '800'); g.fillStyle = '#ffe14a';
      const gs = String(model.gold | 0);
      g.fillText(gs, rx, 40);
      const gw = g.measureText(gs).width;
      glyph(g, 'gold', rx - 8 - gw, 40, 11, '#ffe14a');
      if (probe) HP().rec(g, 'top:gold', 'top', null, rx - 14 - gw, 33, gw + 14, 14);
      // endless-1: 「无尽 · 第 N 战」 on the gold line, between the energy orb and the gold (shorter / left out when the
      // gold number leaves no room). R.endlessRect: its box in logical units (tests/e2e/endless.e2e.js overlap check)
      R.endlessRect = null;
      const fr = G.Flow && G.Flow.run;
      if (fr && fr.endless && G.UI && G.UI.endlessLabel && G.BattleUI && G.BattleUI.state && G.BattleUI.state.cs && G.BattleUI.state.cs.run === fr) {
        const right = rx - 8 - gw - 12, left = ex + er + 6;
        g.font = G.font(10, '900');
        let s = G.UI.endlessLabel(fr);
        if (g.measureText(s).width > right - left) s = s.replace(' · ', ' ');
        if (g.measureText(s).width > right - left) s = s.replace(/^无尽 /, '');
        const w = g.measureText(s).width;
        if (w <= right - left) {
          g.fillStyle = '#ff7ad0'; g.textAlign = 'right';
          g.fillText(s, right, 40);
          R.endlessRect = { x: right - w, y: t.y + 40 - 7, w, h: 14 };
        }
      }
      g.restore();
    },
    drawQueue(g, L, model, time) {
      const q = L.queue;
      if (HP() && HP().on) HP().rec(g, 'queue', 'chrome', null, q.x, q.y, q.w, q.h);
      const n = model.queueCount | 0;
      // relic bar: small icons at the left end of the strip (tap -> list), flash when they trigger
      const rel = model.relics || [];
      R.relicRect = null;
      if (rel.length && G.UI) {
        const maxN = 4, shown = Math.min(rel.length, rel.length > maxN ? maxN - 1 : maxN);
        for (let i = 0; i < shown; i++) {
          const id = rel[i], ft = model.relicFlash && model.relicFlash[id] != null ? Math.max(0, 1 - (time - model.relicFlash[id]) / 0.7) : 0;
          G.UI.relicIcon(g, id, q.x + 9 + i * 21, q.y + q.h / 2, 18, { flash: ft, scale: 1 + ft * 0.35 });
        }
        if (rel.length > shown) { g.font = G.font(10, '900'); g.fillStyle = '#ffe14a'; g.textAlign = 'left'; g.textBaseline = 'middle'; g.fillText('+' + (rel.length - shown), q.x + shown * 21 + 1, q.y + q.h / 2); }
        R.relicRect = { x: q.x - 4, y: q.y - 13, w: Math.max(48, shown * 21 + (rel.length > shown ? 22 : 4)), h: 48 };
      }
      g.textBaseline = 'middle';
      if (n <= 0) {
        g.font = G.font(10, '600'); g.textAlign = 'center';
        g.fillStyle = 'rgba(150,160,200,0.85)'; // visual-2 B-1: was 0.4 (WCAG 2.1:1); 0.85 >= 4.5:1 in every act theme
        g.fillText('— 队列已空 —', q.x + q.w / 2, q.y + q.h / 2);
        drawTimeTrack(g, L, model, time);
        return;
      }
      // chevrons pulsing toward the board
      const a = 0.4 + 0.3 * Math.sin(time * 5);
      g.strokeStyle = 'rgba(255,51,170,' + a + ')'; g.lineWidth = 1.5;
      g.beginPath();
      for (let c = 0; c < L.board.cols; c++) {
        const cx = G.Layout.pt(L, c + 0.5, 0, 0).x, cy = q.y + q.h - 6;
        g.moveTo(cx - 6, cy - 3); g.lineTo(cx, cy + 2); g.lineTo(cx + 6, cy - 3);
      }
      g.stroke();
      // centered pill: mini shapes + count
      const prev = model.queuePreview || [];
      const shown = Math.min(prev.length, 5);
      const label = '排队 ' + n;
      g.font = G.font(11, '800');
      const tw = g.measureText(label).width;
      const pw = tw + 16 + shown * 13, ph = 16;
      const px0 = q.x + q.w / 2 - pw / 2, py0 = q.y + 1;
      g.fillStyle = 'rgba(20,6,30,0.9)';
      g.strokeStyle = 'rgba(255,51,170,0.8)'; g.lineWidth = 1;
      g.beginPath(); g.roundRect ? g.roundRect(px0, py0, pw, ph, 8) : g.rect(px0, py0, pw, ph); g.fill(); g.stroke();
      for (let i = 0; i < shown; i++) {
        const d = resolveEnemy(prev[i]);
        g.drawImage(enemySprite(d.shape || 'diamond', d.color || '#ff33aa', 16, 'base'), px0 + 6 + i * 13, py0, 14, 14);
      }
      g.fillStyle = '#ffd0ee'; g.textAlign = 'left';
      g.fillText(label, px0 + 9 + shown * 13, py0 + ph / 2 + 0.5);
      drawTimeTrack(g, L, model, time); // over the strip's chevrons
    },
  };
  G.BattleRender = R;
})();
