// Act map: 12 rows (row 0 = start, row 11 = boss), 2-4 nodes per row, non-crossing edges to the next row only.
// Numbers live in G.Balance.map (run.js); read at call time.
(function () {
  const SPECIAL = ['elite', 'rest', 'shop'];

  function weightedPick(rng, weights) {
    let total = 0;
    for (const k in weights) total += weights[k];
    let x = rng.next() * total;
    for (const k in weights) { x -= weights[k]; if (x < 0) return k; }
    return Object.keys(weights)[0];
  }

  // over (daily-1, optional): keys that replace G.Balance.map's for this map only (G.Daily.MAP); none = the normal map
  function generate(rng, act, over) {
    const M = over ? Object.assign({}, G.Balance.map, over) : G.Balance.map;
    const floors = M.floors;
    const bossRow = floors - 1;
    const rows = [];
    for (let r = 0; r < bossRow; r++) {
      const w = rng.int(M.minWidth, M.maxWidth);
      const cols = rng.shuffle(Array.from({ length: M.slots }, (_, i) => i)).slice(0, w).sort((a, b) => a - b);
      rows.push(cols.map((col, i) => ({ id: 'n' + r + '_' + i, type: null, row: r, col, next: [] })));
    }
    rows.push([{ id: 'boss', type: 'boss', row: bossRow, col: Math.floor(M.slots / 2), next: [] }]);

    // Edges: a monotone "staircase" walk between consecutive rows -> every node linked, no crossings.
    for (let r = 0; r < bossRow; r++) {
      const A = rows[r], B = rows[r + 1];
      let i = 0, j = 0;
      const link = (a, b) => { if (!a.next.includes(b.id)) a.next.push(b.id); };
      link(A[0], B[0]);
      while (i < A.length - 1 || j < B.length - 1) {
        if (i === A.length - 1) j++;
        else if (j === B.length - 1) i++;
        else {
          const x = rng.next();
          if (x < M.diagonalChance) { i++; j++; } else if (x < (1 + M.diagonalChance) / 2) i++; else j++;
        }
        link(A[i], B[j]);
      }
    }

    // Types, row by row. Fixed rows first; otherwise weighted, with min-row rules and no elite/rest/shop twice in a row.
    const parents = {};
    for (const row of rows) for (const n of row) for (const x of n.next) (parents[x] = parents[x] || []).push(n);
    for (let r = 0; r < bossRow; r++) {
      for (const n of rows[r]) {
        if (M.fixedRows[r]) { n.type = M.fixedRows[r]; continue; }
        const w = Object.assign({}, M.weights);
        if (r < M.eliteMinRow) delete w.elite;
        if (r < M.restMinRow) delete w.rest;
        if (r < M.shopMinRow) delete w.shop;
        // a fixed row right after this one: don't stack the same special type in front of it
        const nextFixed = M.fixedRows[r + 1];
        if (nextFixed && SPECIAL.includes(nextFixed)) delete w[nextFixed];
        for (const p of parents[n.id] || []) if (SPECIAL.includes(p.type)) delete w[p.type];
        n.type = Object.keys(w).length ? weightedPick(rng, w) : 'fight';
      }
    }

    enforcePaths(rows, rng, M);

    const nodes = [];
    for (const row of rows) for (const n of row) nodes.push(n);
    return { act, nodes };
  }

  // Path rules (qa 平衡请求 5, playtest-1 P2), checked over every start-to-boss path:
  //   - never more than M.maxEventRun events in a row,
  //   - at least M.minFights normal fights ('fight' nodes; the fixed row-0 fight counts).
  // Repairs only turn free (non-fixed-row) nodes into 'fight', which can't break the "no elite / rest / shop twice in a
  // row" rule. Event runs first (row by row: the node that would make the run too long becomes a fight); then, while the
  // poorest path has too few fights, one node on that path becomes a fight - an event if it has one, else a shop, rest,
  // elite (seeded pick among the nodes of the first type found).
  const CONVERT = ['event', 'shop', 'rest', 'elite'];
  function enforcePaths(rows, rng, M) {
    const bossRow = rows.length - 1;
    const byId = {};
    const parents = {};
    for (const row of rows) for (const n of row) { byId[n.id] = n; for (const x of n.next) (parents[x] = parents[x] || []).push(n); }
    const free = (n) => n.type !== 'boss' && !M.fixedRows[n.row];
    if (M.maxEventRun != null) {
      const run = {};
      for (let r = 0; r < bossRow; r++) {
        for (const n of rows[r]) {
          let k = 0;
          if (n.type === 'event') {
            for (const p of parents[n.id] || []) k = Math.max(k, run[p.id]);
            k++;
            if (k > M.maxEventRun && free(n)) { n.type = 'fight'; k = 0; }
          }
          run[n.id] = k;
        }
      }
    }
    if (!M.minFights) return;
    for (let guard = 0; guard < 200; guard++) {
      // down[id] = fewest fights from this node to the boss (inclusive)
      const down = {};
      for (let r = bossRow; r >= 0; r--) {
        for (const n of rows[r]) {
          let best = n.next.length ? Infinity : 0;
          for (const x of n.next) best = Math.min(best, down[x]);
          down[n.id] = best + (n.type === 'fight' ? 1 : 0);
        }
      }
      let start = null;
      for (const n of rows[0]) if (!start || down[n.id] < down[start.id]) start = n;
      if (down[start.id] >= M.minFights) return;
      // walk one poorest path
      const path = [];
      for (let n = start; n;) {
        path.push(n);
        const rest = down[n.id] - (n.type === 'fight' ? 1 : 0);
        n = n.next.map((x) => byId[x]).find((c) => down[c.id] === rest) || null;
      }
      let picked = null;
      for (const t of CONVERT) {
        const cand = path.filter((n) => n.type === t && free(n));
        if (cand.length) { picked = rng.pick(cand); break; }
      }
      if (!picked) return; // nothing convertible left (can't happen with 12 floors)
      picked.type = 'fight';
    }
  }

  function node(map, id) {
    for (const n of map.nodes) if (n.id === id) return n;
    return null;
  }

  G.Map = { generate, node, weightedPick, enforcePaths };
})();
