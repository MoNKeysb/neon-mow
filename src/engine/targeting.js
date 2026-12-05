// Area shapes -> cell lists, via a registry (G.Targeting.register). Also which cells a card may target (validTargets).
(function () {
  const areas = {};

  function areaType(area) {
    if (!area) return 'single';
    return typeof area === 'string' ? area : area.type;
  }
  function inB(c, r) { return G.Board.inBounds(c, r); }
  function hasTarget(t) { return !!(t && inB(t.col, t.row)); }
  // area.n may be a dynamic value ({base, per, ...}); resolved through G.Effects.value.
  function areaN(cs, area, ctx) { return area && area.n != null ? G.Effects.value(cs, area.n, ctx, 'area.n') : 1; }

  // fn(cs, area, target, ctx) -> [{col,row}]
  function register(type, fn) { areas[type] = fn; }

  register('single', (cs, a, t) => (hasTarget(t) ? [{ col: t.col, row: t.row }] : []));
  register('lane', (cs, a, t) => {
    const out = [];
    if (hasTarget(t)) for (let r = 0; r < G.ROWS; r++) out.push({ col: t.col, row: r });
    return out;
  });
  register('row', (cs, a, t) => {
    const out = [];
    if (hasTarget(t)) for (let c = 0; c < G.COLS; c++) out.push({ col: c, row: t.row });
    return out;
  });
  register('cross', (cs, a, t) => {
    const out = [];
    if (!hasTarget(t)) return out;
    for (const [dc, dr] of [[0, 0], [0, -1], [-1, 0], [1, 0], [0, 1]]) {
      if (inB(t.col + dc, t.row + dr)) out.push({ col: t.col + dc, row: t.row + dr });
    }
    return out;
  });
  register('splash', (cs, a, t) => {
    const out = [];
    if (!hasTarget(t)) return out;
    for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
      if (inB(t.col + dc, t.row + dr)) out.push({ col: t.col + dc, row: t.row + dr });
    }
    return out;
  });
  register('all', () => G.Board.allCells());
  // pierce{n}: the first n enemies of the target's column, counted from the bottom.
  register('pierce', (cs, a, t, ctx) => {
    const out = [];
    if (!hasTarget(t)) return out;
    const n = areaN(cs, a, ctx);
    for (let r = G.ROWS - 1; r >= 0 && out.length < n; r--) {
      if (G.Board.get(cs.board, t.col, r)) out.push({ col: t.col, row: r });
    }
    return out;
  });
  // random{n, unique?}: n occupied cells picked with cs.rng; repeats allowed unless unique:true (then at most one per
  // enemy, as many as there are).
  register('random', (cs, a, t, ctx) => {
    const out = [];
    const es = G.Board.enemies(cs.board);
    if (!es.length) return out;
    const n = areaN(cs, a, ctx);
    if (a && a.unique) return cs.rng.shuffle(es).slice(0, n).map((e) => ({ col: e.col, row: e.row }));
    for (let i = 0; i < n; i++) { const e = cs.rng.pick(es); out.push({ col: e.col, row: e.row }); }
    return out;
  });
  // marked{status}: every enemy with status > 0, bottom row first, then left to right.
  register('marked', (cs, a) => {
    if (!a || !a.status) throw new Error('marked area needs a status');
    return G.Board.enemies(cs.board).filter((e) => e.status[a.status] > 0).map((e) => ({ col: e.col, row: e.row }));
  });

  // within{r=1} (m5a gravity): every cell within Chebyshev distance r of the target (r=1 = splash, r=2 = 5x5).
  register('within', (cs, a, t, ctx) => {
    const out = [];
    if (!hasTarget(t)) return out;
    const r = a && a.r != null ? G.Effects.value(cs, a.r, ctx, 'area.r') : 1;
    for (let dr = -r; dr <= r; dr++) for (let dc = -r; dc <= r; dc++) {
      if (inB(t.col + dc, t.row + dr)) out.push({ col: t.col + dc, row: t.row + dr });
    }
    return out;
  });
  // packed{n=1} (m5a gravity): every enemy with at least n other enemies in its 8 surrounding cells (bottom row first).
  register('packed', (cs, a, t, ctx) => {
    const n = areaN(cs, a, ctx);
    return G.Board.enemies(cs.board).filter((e) => G.Gravity.crowdAt(cs, e) >= n).map((e) => ({ col: e.col, row: e.row }));
  });

  function cells(cs, area, target, ctx) {
    const type = areaType(area);
    const fn = areas[type];
    if (!fn) throw new Error('unknown area: ' + type);
    return fn(cs, area, target, ctx || null);
  }

  // Cells the player may tap for a card with the given target type.
  //  'cell': every occupied cell; 'lane': every cell of a column with an enemy; 'row': every cell of a row with an enemy; 'none': [].
  function validTargets(cs, card) {
    const es = G.Board.enemies(cs.board);
    switch (card.target) {
      case 'cell':
        return es.map((e) => ({ col: e.col, row: e.row }));
      case 'lane': {
        const out = [];
        for (let c = 0; c < G.COLS; c++) {
          if (!es.some((e) => e.col === c)) continue;
          for (let r = 0; r < G.ROWS; r++) out.push({ col: c, row: r });
        }
        return out;
      }
      case 'row': {
        const out = [];
        for (let r = 0; r < G.ROWS; r++) {
          if (!es.some((e) => e.row === r)) continue;
          for (let c = 0; c < G.COLS; c++) out.push({ col: c, row: r });
        }
        return out;
      }
      default:
        return [];
    }
  }

  G.Targeting = { cells, validTargets, areaType, register, has: (t) => !!areas[t], types: () => Object.keys(areas) };
})();
