// HUD rect probe (ns1a, docs/design/ns1a.md §11.2 + advisor review 2026-12-06-ns1a §1.1). Off by default: zero cost.
// When G.HudProbe.on is true, the battle screen records, for every frame it draws, the screen rect (CSS px, transform
// and device-pixel ratio applied) of each HUD element at the place it is drawn:
//   group 'chrome'    fixed screen parts (board frame, pip tray, piles, button, base, unit slots, hand cards, queue)
//   group 'top'       items inside the top bar (hp, turn line, power badges, energy orb, wave, gold): checked against
//                     each other and for staying inside the bar
//   group 'sprite'    an enemy's art (owner = uid): the union of the opaque part of every image drawn for it (alpha x
//                     globalAlpha >= 0.2, additive glows left out), so scale 1.5-2.2, hover lift, lunge and the ice
//                     shell are what was really drawn - never the cell rect
//   group 'label'     what the player reads on an enemy (owner = uid): hp bar + number, shield chip, status icons,
//                     intent / attack, crown, name plate, on-grid hints
//   group 'preview'   aiming texts / marks (ns1a: mirror mark, "中间列不投影", "没有可连的感电敌人", overflow arrows)
// Each record keeps its draw order (seq) so a test can check that every label is drawn after every sprite.
// tests/e2e/hud-overlap.e2e.js reads the last finished frame through window.__debug.hud().
(function () {
  const P = {
    on: false,
    cur: null,   // records of the frame being drawn
    last: [],    // records of the last finished frame
    seq: 0,
    _acc: null,
    begin() { if (!P.on) return; P.cur = []; P.seq = 0; },
    end() { if (!P.on || !P.cur) return; P.last = P.cur; P.cur = null; },
    // device-px box of a logical rect under the current transform -> CSS px {x, y, w, h}
    box(g, x, y, w, h) {
      const m = g.getTransform(), d = (G.Canvas && G.Canvas.dpr) || 1;
      const pts = [[x, y], [x + w, y], [x, y + h], [x + w, y + h]].map(([X, Y]) => [m.a * X + m.c * Y + m.e, m.b * X + m.d * Y + m.f]);
      const x0 = Math.min(...pts.map((p) => p[0])), y0 = Math.min(...pts.map((p) => p[1]));
      const x1 = Math.max(...pts.map((p) => p[0])), y1 = Math.max(...pts.map((p) => p[1]));
      return { x: x0 / d, y: y0 / d, w: (x1 - x0) / d, h: (y1 - y0) / d };
    },
    rec(g, id, group, owner, x, y, w, h, opts) {
      if (!P.on || !P.cur || !(w > 0) || !(h > 0)) return;
      const b = P.box(g, x, y, w, h);
      const r = { id, group, owner: owner == null ? null : owner, x: b.x, y: b.y, w: b.w, h: b.h, seq: ++P.seq };
      // rotated elements (hand cards): the 4 corners too, so a test can intersect the real quad, not its bounding box
      if (opts && opts.poly) {
        const m = g.getTransform(), d = (G.Canvas && G.Canvas.dpr) || 1;
        r.poly = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]].map(([X, Y]) => [(m.a * X + m.c * Y + m.e) / d, (m.b * X + m.d * Y + m.f) / d]);
      }
      P.cur.push(r);
    },
    // text rect: measured with the current font, textAlign / textBaseline (middle / top / alphabetic)
    text(g, id, group, owner, txt, x, y) {
      if (!P.on || !P.cur) return;
      const fm = /(\d+(\.\d+)?)px/.exec(g.font || '');
      const s = String(txt), w = g.measureText(s).width, fs = fm ? parseFloat(fm[1]) : 10;
      const al = g.textAlign, bl = g.textBaseline;
      const x0 = al === 'center' ? x - w / 2 : al === 'right' || al === 'end' ? x - w : x;
      const y0 = bl === 'middle' ? y - fs * 0.6 : bl === 'top' ? y : bl === 'bottom' ? y - fs * 1.2 : y - fs;
      P.rec(g, id, group, owner, x0, y0, w, fs * 1.2);
    },
    // ---- sprite extent: every drawImage between accBegin and accEnd, by its opaque part ----
    accBegin(g) {
      if (!P.on || !P.cur) return;
      const acc = P._acc = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      const proto = Object.getPrototypeOf(g).drawImage;
      g.drawImage = function (img, ...a) {
        try {
          if (g.globalCompositeOperation !== 'lighter' && g.globalAlpha >= 0.05) {
            let sx = 0, sy = 0, sw = img.width, sh = img.height, dx, dy, dw, dh;
            if (a.length >= 8) [sx, sy, sw, sh, dx, dy, dw, dh] = a;
            else if (a.length >= 4) [dx, dy, dw, dh] = a;
            else { [dx, dy] = a; dw = img.width; dh = img.height; }
            const o = opaque(img, g.globalAlpha);
            if (o) {
              // the opaque box in source px, cut to the source rect, mapped to the destination
              const ox0 = Math.max(o.x0, sx), oy0 = Math.max(o.y0, sy), ox1 = Math.min(o.x1, sx + sw), oy1 = Math.min(o.y1, sy + sh);
              if (ox1 > ox0 && oy1 > oy0) {
                const kx = dw / sw, ky = dh / sh;
                const b = P.box(g, dx + (ox0 - sx) * kx, dy + (oy0 - sy) * ky, (ox1 - ox0) * kx, (oy1 - oy0) * ky);
                acc.x0 = Math.min(acc.x0, b.x); acc.y0 = Math.min(acc.y0, b.y);
                acc.x1 = Math.max(acc.x1, b.x + b.w); acc.y1 = Math.max(acc.y1, b.y + b.h);
              }
            }
          }
        } catch (e) { /* measuring only */ }
        return proto.call(g, img, ...a);
      };
    },
    accEnd(g, id, owner) {
      if (!P._acc) return;
      delete g.drawImage;
      const a = P._acc; P._acc = null;
      if (!P.cur || !isFinite(a.x0)) return;
      P.cur.push({ id, group: 'sprite', owner, x: a.x0, y: a.y0, w: a.x1 - a.x0, h: a.y1 - a.y0, seq: ++P.seq });
    },
  };
  // opaque box of an image (source px) where alpha x ga >= 0.2; cached per image and globalAlpha step
  const cache = new WeakMap();
  function opaque(img, ga) {
    if (!img || !img.width || !img.height) return null;
    const lvl = Math.max(1, Math.min(20, Math.round(ga * 20)));
    let per = cache.get(img);
    if (!per) cache.set(img, (per = {}));
    if (per[lvl] !== undefined) return per[lvl];
    let out = null;
    try {
      let cx = img.getContext && img.getContext('2d');
      if (!cx) { const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; cx = c.getContext('2d'); cx.drawImage(img, 0, 0); }
      const d = cx.getImageData(0, 0, img.width, img.height).data, W = img.width, H = img.height;
      const th = Math.ceil(0.2 * 255 / (lvl / 20));
      let x0 = W, y0 = H, x1 = -1, y1 = -1;
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        if (d[(y * W + x) * 4 + 3] >= th) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
      if (x1 >= 0) out = { x0, y0, x1: x1 + 1, y1: y1 + 1 };
    } catch (e) { out = { x0: 0, y0: 0, x1: img.width, y1: img.height }; }
    per[lvl] = out;
    return out;
  }
  G.HudProbe = P;
})();
