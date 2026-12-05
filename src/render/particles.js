// Particle system: fixed pool (MAX 600), struct-of-arrays, batched drawing with 'lighter' blend.
// Kinds: 0 spark (streak), 1 shard (spinning triangle), 2 glow (soft sprite), 3 ember (rising glow),
// 4 edge (spinning glowing line segment: a shape's edge flying off when it shatters),
// 5 debris (visual-1 2.5D: a chunk on the ground plane with a height z - it arcs up, falls, bounces once and settles,
//   with a contact shadow that stays on the ground).
(function () {
  const MAX = 600;
  const x = new Float32Array(MAX), y = new Float32Array(MAX), vx = new Float32Array(MAX), vy = new Float32Array(MAX);
  const life = new Float32Array(MAX), maxLife = new Float32Array(MAX), size = new Float32Array(MAX);
  const rot = new Float32Array(MAX), vr = new Float32Array(MAX), grav = new Float32Array(MAX), drag = new Float32Array(MAX);
  const kind = new Uint8Array(MAX), col = new Uint16Array(MAX);
  const z = new Float32Array(MAX), vz = new Float32Array(MAX);
  let n = 0;
  const palette = [], palIndex = {};
  const KINDS = { spark: 0, shard: 1, glow: 2, ember: 3, edge: 4, debris: 5 };
  const ZG = 980; // debris gravity (px/s^2 on the height axis)

  function colorIdx(c) {
    let i = palIndex[c];
    if (i === undefined) { i = palIndex[c] = palette.length; palette.push(c); }
    return i;
  }
  const rnd = (a, b) => a + Math.random() * (b - a);

  const P = {
    MAX,
    quality: 1,             // lowered automatically if frame time is bad
    get count() { return n; },
    // opts: {n, color, kind, speed:[a,b], life:[a,b], size:[a,b], angle, spread, grav, drag, vx, vy, r}
    burst(px, py, o) {
      let want = (o.n || 8) * P.quality;
      // proportional reduction as the pool fills up
      const room = (MAX - n) / MAX;
      want = Math.floor(want * Math.max(0, Math.min(1, room * 1.15)) + Math.random());
      if (want <= 0) return 0;
      const k = KINDS[o.kind || 'spark'] || 0;
      const ci = colorIdx(o.color || '#ffffff');
      const sp = o.speed || [60, 220], lf = o.life || [0.3, 0.7], sz = o.size || [1.5, 3];
      const ang = o.angle === undefined ? 0 : o.angle, spread = o.spread === undefined ? Math.PI * 2 : o.spread;
      const R = o.r || 0;
      for (let i = 0; i < want && n < MAX; i++) {
        const a = ang + (Math.random() - 0.5) * spread;
        const s = rnd(sp[0], sp[1]);
        const j = n++;
        const off = R ? Math.random() * R : 0;
        x[j] = px + Math.cos(a) * off; y[j] = py + Math.sin(a) * off;
        vx[j] = Math.cos(a) * s + (o.vx || 0); vy[j] = Math.sin(a) * s + (o.vy || 0);
        life[j] = maxLife[j] = rnd(lf[0], lf[1]);
        size[j] = rnd(sz[0], sz[1]);
        rot[j] = Math.random() * 6.28; vr[j] = rnd(-12, 12);
        grav[j] = o.grav || 0; drag[j] = o.drag === undefined ? 2.2 : o.drag;
        kind[j] = k; col[j] = ci;
        if (k === 5) { vy[j] *= 0.5; z[j] = 4; vz[j] = o.up ? rnd(o.up[0], o.up[1]) : 220; } else { z[j] = 0; vz[j] = 0; }
      }
      return want;
    },
    // one explicit particle (used for geometric shatter edges); respects the pool limit
    add(px, py, pvx, pvy, plife, psize, prot, pvr, kindName, color, pgrav, pdrag) {
      if (n >= MAX) return false;
      if (n > MAX * 0.8 && Math.random() > (MAX - n) / (MAX * 0.2)) return false;
      const j = n++;
      x[j] = px; y[j] = py; vx[j] = pvx; vy[j] = pvy; life[j] = maxLife[j] = plife; size[j] = psize;
      rot[j] = prot; vr[j] = pvr; grav[j] = pgrav || 0; drag[j] = pdrag === undefined ? 2 : pdrag;
      kind[j] = KINDS[kindName] || 0; col[j] = colorIdx(color); z[j] = 0; vz[j] = 0;
      return true;
    },
    // re-tint every live particle (used by the "board cleared" moment)
    recolor(color, rise) {
      const ci = colorIdx(color);
      for (let i = 0; i < n; i++) { col[i] = ci; if (rise) { vy[i] -= rise; grav[i] = -40; life[i] = Math.max(life[i], 0.5); maxLife[i] = Math.max(maxLife[i], life[i]); } }
    },
    update(dt) {
      let i = 0;
      while (i < n) {
        life[i] -= dt;
        if (life[i] <= 0) { // swap-remove
          const last = --n;
          if (i !== last) {
            x[i] = x[last]; y[i] = y[last]; vx[i] = vx[last]; vy[i] = vy[last]; life[i] = life[last]; maxLife[i] = maxLife[last];
            size[i] = size[last]; rot[i] = rot[last]; vr[i] = vr[last]; grav[i] = grav[last]; drag[i] = drag[last]; kind[i] = kind[last]; col[i] = col[last];
            z[i] = z[last]; vz[i] = vz[last];
          }
          continue;
        }
        const d = Math.max(0, 1 - drag[i] * dt);
        vx[i] *= d; vy[i] = vy[i] * d + grav[i] * dt;
        x[i] += vx[i] * dt; y[i] += vy[i] * dt;
        rot[i] += vr[i] * dt;
        if (kind[i] === 5) {
          vz[i] -= ZG * dt; z[i] += vz[i] * dt;
          if (z[i] <= 0) { // land: one bounce, then it lies on the grid (sliding to a stop)
            z[i] = 0;
            if (vz[i] < -90) { vz[i] = -vz[i] * 0.32; vr[i] *= 0.5; } else { vz[i] = 0; vr[i] *= 0.2; }
            vx[i] *= 0.55; vy[i] *= 0.55;
          }
        }
        i++;
      }
    },
    clear() { n = 0; },
    draw(g) {
      if (!n) return;
      g.save();
      // debris contact shadows (on the ground, under the chunk; tighter + darker as it lands)
      let hasD = false;
      for (let i = 0; i < n; i++) if (kind[i] === 5) { hasD = true; break; }
      if (hasD) {
        g.globalCompositeOperation = 'source-over'; g.globalAlpha = 0.45; g.fillStyle = '#000000';
        g.beginPath();
        for (let i = 0; i < n; i++) {
          if (kind[i] !== 5) continue;
          const s = size[i] * (1.1 - Math.min(0.5, z[i] / 160)) * Math.min(1, life[i] / maxLife[i] * 3);
          g.moveTo(x[i] + s, y[i]); g.ellipse(x[i], y[i], s, s * 0.4, 0, 0, Math.PI * 2);
        }
        g.fill();
      }
      g.globalCompositeOperation = 'lighter';
      // batched streaks/shards: bucket by color & 4 alpha levels
      const buckets = {};
      for (let i = 0; i < n; i++) {
        const k = kind[i];
        if (k === 2 || k === 3) continue;
        const a = life[i] / maxLife[i];
        const ab = a > 0.75 ? 3 : a > 0.5 ? 2 : a > 0.25 ? 1 : 0;
        const key = k * 100000 + col[i] * 4 + ab;
        (buckets[key] || (buckets[key] = [])).push(i);
      }
      for (const key in buckets) {
        const kk = Math.floor(key / 100000), rem = key % 100000, ci = Math.floor(rem / 4), ab = rem % 4;
        const list = buckets[key];
        g.globalAlpha = 0.25 + ab * 0.25;
        g.beginPath();
        if (kk === 4) {
          g.strokeStyle = palette[ci];
          g.lineWidth = 2.2;
          g.lineCap = 'round';
          for (const i of list) {
            const c0 = Math.cos(rot[i]) * size[i], s0 = Math.sin(rot[i]) * size[i];
            g.moveTo(x[i] - c0, y[i] - s0); g.lineTo(x[i] + c0, y[i] + s0);
          }
          g.stroke();
        } else if (kk === 0) {
          g.strokeStyle = palette[ci];
          g.lineWidth = 2;
          g.lineCap = 'round';
          for (const i of list) {
            g.moveTo(x[i], y[i]);
            g.lineTo(x[i] - vx[i] * 0.035, y[i] - vy[i] * 0.035);
          }
          g.stroke();
        } else {
          g.fillStyle = palette[ci];
          for (const i of list) {
            const s = size[i], r = rot[i], py = kk === 5 ? y[i] - z[i] : y[i];
            const c0 = Math.cos(r), s0 = Math.sin(r), c1 = Math.cos(r + 2.3), s1 = Math.sin(r + 2.3), c2 = Math.cos(r + 4.1), s2 = Math.sin(r + 4.1);
            g.moveTo(x[i] + c0 * s * 1.4, py + s0 * s * 1.4);
            g.lineTo(x[i] + c1 * s, py + s1 * s);
            g.lineTo(x[i] + c2 * s * 0.8, py + s2 * s * 0.8);
            g.closePath();
          }
          g.fill();
        }
      }
      // glows: individual sprite draws
      for (let i = 0; i < n; i++) {
        if (kind[i] !== 2 && kind[i] !== 3) continue;
        const a = life[i] / maxLife[i];
        const s = size[i] * (kind[i] === 3 ? (0.6 + a * 0.6) : (0.5 + a * 0.8));
        g.globalAlpha = Math.min(1, a * 1.3);
        g.drawImage(G.Canvas.glow(palette[col[i]]), x[i] - s, y[i] - s, s * 2, s * 2);
      }
      g.restore();
    },
  };
  G.Particles = P;
})();
