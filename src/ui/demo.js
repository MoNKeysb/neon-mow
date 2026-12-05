// Demo mode: a tiny stand-in combat engine that produces a CombatState-shaped object (architecture.md §6)
// and pushes events in the exact §7 format. Used for index.html?demo=1, and as a fallback while G.Combat
// does not exist. The battle UI talks to it through the same "source" adapter it uses for G.Combat.
(function () {
  const COLS = G.COLS || 5, ROWS = G.ROWS || 7;

  const enemies = {
    drone: { id: 'drone', name: '霓虹无人机', tier: 'normal', hp: 10, atk: 2, shape: 'diamond', color: '#ff33aa', traits: [], text: '最常见的菱形小怪，成群出现。' },
    spike: { id: 'spike', name: '尖刺', tier: 'normal', hp: 7, atk: 3, shape: 'triangle', color: '#ffb020', traits: [], text: '很脆，但打人疼。' },
    hexa: { id: 'hexa', name: '六角盾卫', tier: 'normal', hp: 22, atk: 2, shape: 'hex', color: '#a66bff', traits: [], text: '皮厚的六边形。' },
    bomber: { id: 'bomber', name: '爆裂球', tier: 'normal', hp: 8, atk: 2, shape: 'circle', color: '#ff5a3c', traits: ['explodeOnDeath'], text: '死亡时爆炸，波及周围 8 格。' },
    archer: { id: 'archer', name: '星芒射手', tier: 'normal', hp: 16, atk: 2, shape: 'star', color: '#4d8bff', ranged: true, traits: [], text: '远程：在后排也能攻击。' },
    brute: { id: 'brute', name: '方块巨像', tier: 'elite', hp: 70, atk: 6, shape: 'square', color: '#3dffb0', traits: [], text: '精英。血厚、攻击高。' },
  };

  const cards = {
    d_chain: { id: 'd_chain', name: '连锁闪电', cost: 1, type: 'attack', school: 'lightning', rarity: 'common', target: 'cell', text: '造成 7 点伤害，连锁 6 次，每跳伤害 +1。', effects: [{ op: 'chain', jumps: 6, amount: 7, grow: 1 }], upgrade: { text: '造成 8 点伤害，连锁 9 次，每跳伤害 +2。', effects: [{ op: 'chain', jumps: 9, amount: 8, grow: 2 }] } },
    d_beam: { id: 'd_beam', name: '冰晶光束', cost: 1, type: 'attack', school: 'frost', rarity: 'common', target: 'lane', text: '对一整列造成 11 点伤害，并冻结 1 回合。', effects: [{ op: 'damage', area: 'lane', amount: 11 }, { op: 'status', area: 'lane', status: 'freeze', stacks: 1 }] },
    d_fire: { id: 'd_fire', name: '烈焰新星', cost: 1, type: 'attack', school: 'fire', rarity: 'uncommon', target: 'cell', text: '对目标及周围 8 格造成 7 点伤害并施加 3 层燃烧。燃烧的敌人死亡时爆炸。', effects: [{ op: 'status', area: 'splash', status: 'burn', stacks: 3 }, { op: 'damage', area: 'splash', amount: 7 }] },
    d_row: { id: 'd_row', name: '横扫激光', cost: 1, type: 'attack', school: 'mech', rarity: 'common', target: 'row', text: '对一整行造成 9 点伤害，两次。', effects: [{ op: 'damage', area: 'row', amount: 9, times: 2 }] },
    d_frost: { id: 'd_frost', name: '冰封十字', cost: 1, type: 'attack', school: 'frost', rarity: 'common', target: 'cell', text: '十字范围 8 点伤害，冻结 2 回合。', effects: [{ op: 'damage', area: 'cross', amount: 8 }, { op: 'status', area: 'cross', status: 'freeze', stacks: 2 }] },
    d_nova: { id: 'd_nova', name: '霓虹湮灭', cost: 2, type: 'attack', school: 'neutral', rarity: 'rare', target: 'none', text: '对全场所有敌人造成 12 点伤害。', effects: [{ op: 'damage', area: 'all', amount: 12 }] },
    d_storm: { id: 'd_storm', name: '雷暴', cost: 1, type: 'attack', school: 'lightning', rarity: 'uncommon', target: 'none', text: '随机 10 次，每次 6 点伤害，并施加 1 层感电。', effects: [{ op: 'status', area: { type: 'random', n: 4 }, status: 'shock', stacks: 1 }, { op: 'damage', area: { type: 'random', n: 10 }, amount: 6 }] },
    d_over: { id: 'd_over', name: '过载', cost: 0, type: 'skill', school: 'neutral', rarity: 'common', target: 'none', text: '获得 2 点能量，抽 2 张牌。', effects: [{ op: 'energy', n: 2 }, { op: 'draw', n: 2 }], exhaust: true },
    d_block: { id: 'd_block', name: '相位护盾', cost: 1, type: 'skill', school: 'neutral', rarity: 'starter', target: 'none', text: '获得 8 点格挡。', effects: [{ op: 'block', amount: 8 }] },
  };

  const WAVE_MIX = [['drone', 43], ['spike', 20], ['bomber', 15], ['hexa', 10], ['archer', 10]];
  function makeWaves(rng) {
    const out = [];
    for (let w = 0; w < 4; w++) {
      const list = w >= 2 ? ['brute'] : [];
      while (list.length < 30) {
        let r = rng.next() * 100;
        for (const [id, wt] of WAVE_MIX) { r -= wt; if (r <= 0) { list.push(id); break; } }
      }
      out.push(list);
    }
    return out;
  }
  const DECK = ['d_chain', 'd_chain', 'd_chain', 'd_fire', 'd_fire', 'd_fire', 'd_beam', 'd_beam', 'd_row', 'd_row', 'd_frost', 'd_nova', 'd_storm', 'd_storm', 'd_over', 'd_over', 'd_block'];
  const OPENING = [['d_chain', 'd_fire', 'd_beam', 'd_over', 'd_row'], ['d_nova', 'd_fire', 'd_chain', 'd_storm', 'd_frost']];

  function makeRng(seed) {
    if (G.RNG && G.RNG.create) return G.RNG.create(seed);
    let s = seed >>> 0;
    const next = () => { s += 0x6D2B79F5; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return { next, int: (a, b) => a + Math.floor(next() * (b - a + 1)), pick: a => a[Math.floor(next() * a.length)], shuffle: a => { const r = a.slice(); for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; } return r; }, chance: p => next() < p, getState: () => s };
  }
  function resolveCard(card) {
    const d = cards[card.id];
    if (!d) return null;
    return card.upgraded && d.upgrade ? Object.assign({}, d, d.upgrade, { upgraded: true }) : d;
  }

  // ---------- targeting (architecture §5.3) ----------
  function inB(c, r) { return c >= 0 && r >= 0 && c < COLS && r < ROWS; }
  function cells(cs, area, t) {
    const out = [];
    const type = typeof area === 'object' ? area.type : area;
    if (type === 'all') { for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) out.push({ col: c, row: r }); return out; }
    if (type === 'random') {
      const alive = enemiesOf(cs);
      for (let i = 0; i < area.n && alive.length; i++) { const e = cs.rng.pick(alive); out.push({ col: e.col, row: e.row }); }
      return out;
    }
    if (!t) return out;
    if (type === 'single') out.push({ col: t.col, row: t.row });
    else if (type === 'lane') for (let r = 0; r < ROWS; r++) out.push({ col: t.col, row: r });
    else if (type === 'row') for (let c = 0; c < COLS; c++) out.push({ col: c, row: t.row });
    else if (type === 'cross') [[0, 0], [0, -1], [0, 1], [-1, 0], [1, 0]].forEach(([dc, dr]) => { if (inB(t.col + dc, t.row + dr)) out.push({ col: t.col + dc, row: t.row + dr }); });
    else if (type === 'splash') { for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) if (inB(t.col + dc, t.row + dr)) out.push({ col: t.col + dc, row: t.row + dr }); }
    else if (type === 'pierce') { let n = area.n || 3; for (let r = ROWS - 1; r >= 0 && n > 0; r--) { out.push({ col: t.col, row: r }); if (cs.board.grid[r][t.col]) n--; } }
    return out;
  }
  function enemiesOf(cs) { const out = []; for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) { const e = cs.board.grid[r][c]; if (e && !e.dead) out.push(e); } return out; }

  // ---------- mini engine ----------
  function emit(cs, type, data) { cs.events.push(type, data); }
  function spawnAt(cs, id, col, row) {
    const d = enemies[id];
    const hp = Math.round(d.hp * (1 + 0.2 * Math.max(0, cs.wave - 1)));
    const e = { uid: cs._uid++, def: id, hp, maxHp: hp, atk: d.atk, col, row, status: { burn: 0, freeze: 0, shock: 0, weak: 0 }, shield: 0, ranged: !!d.ranged, traits: d.traits || [] };
    cs.board.grid[row][col] = e;
    emit(cs, 'spawn', { uid: e.uid, def: id, col, row, hp: e.hp, maxHp: e.maxHp });
    return e;
  }
  function fillTop(cs) {
    const order = cs.rng.shuffle([0, 1, 2, 3, 4]);
    for (const c of order) if (!cs.board.grid[0][c] && cs.queue.length) spawnAt(cs, cs.queue.shift(), c, 0);
  }
  function releaseWave(cs, prefill) {
    if (cs.wave >= cs.waves.length) return false;
    cs.wave++;
    const list = cs.waves[cs.wave - 1].slice();
    emit(cs, 'waveStart', { wave: cs.wave, total: cs.waves.length });
    cs.queue = cs.queue.concat(list);
    cs.waveTimer = 4;
    // demo flourish: a fresh wave pours into the upper rows at once
    for (let r = (prefill || 0) - 1; r >= 0; r--) {
      const cols = cs.rng.shuffle([0, 1, 2, 3, 4]);
      for (const c of cols) if (!cs.board.grid[r][c] && cs.queue.length && cs.rng.chance(0.85)) spawnAt(cs, cs.queue.shift(), c, r);
    }
    return true;
  }
  function drawN(cs, n) {
    let k = 0;
    for (let i = 0; i < n; i++) {
      if (cs.hand.length >= (G.HAND_LIMIT || 10)) break;
      if (!cs.draw.length) { cs.draw = cs.rng.shuffle(cs.discard); cs.discard = []; }
      if (!cs.draw.length) break;
      cs.hand.push(cs.draw.pop()); k++;
    }
    if (k) emit(cs, 'draw', { n: k });
  }
  function damage(cs, e, amount, source) {
    if (!e || e.dead) return;
    const crit = cs.rng.next() < 0.12;
    let amt = (crit ? amount * 2 : amount) + (e.status.shock || 0);
    e.hp -= amt;
    emit(cs, 'hit', { uid: e.uid, col: e.col, row: e.row, amount: amt, hpAfter: Math.max(0, e.hp), crit, source: source || 'card' });
    if (e.hp <= 0 && !e.dead) { e.dead = true; cs._kills.push(e); }
  }
  function resolveKills(cs) {
    let n = 0;
    while (cs._kills.length && n++ < 2000) {
      const e = cs._kills.shift();
      if (cs.board.grid[e.row][e.col] === e) cs.board.grid[e.row][e.col] = null;
      emit(cs, 'kill', { uid: e.uid, col: e.col, row: e.row });
      cs.combo++; cs.stats.kills++;
      emit(cs, 'combo', { count: cs.combo });
      if (e.status.burn > 0 || e.traits.indexOf('explodeOnDeath') >= 0) {
        const area = cells(cs, 'splash', e);
        emit(cs, 'explode', { col: e.col, row: e.row, cells: area });
        const dmg = 5 + e.status.burn;
        for (const c of area) { const t = cs.board.grid[c.row][c.col]; if (t && !t.dead) damage(cs, t, dmg, 'trigger'); }
      }
    }
  }
  function applyEffect(cs, ef, target) {
    switch (ef.op) {
      case 'damage': {
        const area = cells(cs, ef.area, target);
        const kind = typeof ef.area === 'object' ? ef.area.type : ef.area;
        emit(cs, 'area', { cells: area, kind });
        for (let k = 0; k < (ef.times || 1); k++) {
          for (const c of area) { const e = cs.board.grid[c.row][c.col]; if (e && !e.dead) damage(cs, e, ef.amount, 'card'); }
        }
        resolveKills(cs);
        break;
      }
      case 'chain': {
        const first = target && cs.board.grid[target.row][target.col];
        if (!first) break;
        const path = [first], used = new Set([first.uid]);
        let cur = first;
        for (let j = 0; j < ef.jumps; j++) {
          let best = null, bd = 1e9;
          for (const e of enemiesOf(cs)) {
            if (used.has(e.uid)) continue;
            const d = Math.hypot(e.col - cur.col, e.row - cur.row) + cs.rng.next() * 0.2;
            if (d < bd) { bd = d; best = e; }
          }
          if (!best) break;
          path.push(best); used.add(best.uid); cur = best;
        }
        emit(cs, 'chain', { path: path.map(e => ({ col: e.col, row: e.row })) });
        path.forEach((e, i) => damage(cs, e, ef.amount + (ef.grow || 0) * i, 'card'));
        resolveKills(cs);
        break;
      }
      case 'status': {
        for (const c of cells(cs, ef.area, target)) {
          const e = cs.board.grid[c.row][c.col];
          if (!e || e.dead) continue;
          e.status[ef.status] = (e.status[ef.status] || 0) + ef.stacks;
          emit(cs, 'status', { uid: e.uid, status: ef.status, stacks: e.status[ef.status], added: ef.stacks });
        }
        break;
      }
      case 'block': cs.block += ef.amount; emit(cs, 'block', { amount: ef.amount, total: cs.block }); break;
      case 'draw': drawN(cs, ef.n); break;
      case 'energy': cs.energy += ef.n; emit(cs, 'energy', { value: cs.energy }); break;
    }
  }
  function checkEnd(cs) {
    if (cs.status !== 'playing') return;
    if (enemiesOf(cs).length === 0 && cs.queue.length === 0) {
      if (!releaseWave(cs, 3)) { cs.status = 'won'; emit(cs, 'won', {}); }
    }
  }

  const Demo = {
    enemies, cards, resolveCard, cells,
    createCombat(seed) {
      const rng = makeRng(seed || 7);
      const grid = []; for (let r = 0; r < ROWS; r++) grid.push(new Array(COLS).fill(null));
      let n = 1;
      const deck = DECK.map(id => ({ uid: 'c' + (n++), id, upgraded: id === 'd_chain' && n === 2 }));
      // scripted opening hands on top of the pile
      const pile = rng.shuffle(deck);
      const top = [];
      for (const hand of OPENING) for (const id of hand) {
        const i = pile.findIndex(c => c.id === id && top.indexOf(c) < 0);
        if (i >= 0) top.push(pile.splice(i, 1)[0]);
      }
      const cs = {
        run: { gold: 137, hp: 60, maxHp: 60 }, rng, events: G.Events.create(), board: { grid },
        queue: [], wave: 0, waves: makeWaves(rng), waveTimer: 4,
        hand: [], draw: pile.concat(top.reverse()), discard: [], exhaust: [],
        energy: G.ENERGY_PER_TURN || 3, block: 0, hp: 60, maxHp: 60, powers: {}, units: [], relics: [], relicState: {},
        turn: 1, combo: 0, status: 'playing', stats: { kills: 0, cardsPlayed: 0, attackCardsPlayed: 0, killsByCard: [], maxClearRatio: 0 },
        _uid: 1, _kills: [],
      };
      emit(cs, 'combatStart', {});
      releaseWave(cs, 5);
      drawN(cs, G.DRAW_PER_TURN || 5);
      emit(cs, 'energy', { value: cs.energy });
      emit(cs, 'turnStart', { turn: 1 });
      return cs;
    },
    playCard(cs, i, target) {
      if (cs.status !== 'playing') return { ok: false, reason: 'status' };
      const card = cs.hand[i];
      if (!card) return { ok: false, reason: 'target' };
      const d = resolveCard(card);
      if (cs.energy < d.cost) return { ok: false, reason: 'energy' };
      if (d.target !== 'none') {
        const ok = target && Demo.validTargets(cs, i).some(c => c.col === target.col && c.row === target.row);
        if (!ok) return { ok: false, reason: 'target' };
      } else target = null;
      cs.energy -= d.cost;
      emit(cs, 'energy', { value: cs.energy });
      cs.hand.splice(i, 1);
      emit(cs, 'cardPlayed', { card: { id: card.id, upgraded: !!card.upgraded }, target });
      cs.stats.cardsPlayed++;
      for (const ef of d.effects) applyEffect(cs, ef, target);
      (d.exhaust ? cs.exhaust : cs.discard).push(card);
      checkEnd(cs);
      return { ok: true };
    },
    endTurn(cs) {
      if (cs.status !== 'playing') return;
      emit(cs, 'enemyTurn', {});
      cs.discard = cs.discard.concat(cs.hand); cs.hand = [];
      // burn
      for (const e of enemiesOf(cs)) {
        if (e.status.burn > 0) {
          const amt = e.status.burn;
          emit(cs, 'burnTick', { uid: e.uid, amount: amt });
          e.hp -= amt;
          emit(cs, 'hit', { uid: e.uid, col: e.col, row: e.row, amount: amt, hpAfter: Math.max(0, e.hp), crit: false, source: 'burn' });
          if (e.hp <= 0) { e.dead = true; cs._kills.push(e); }
          else { e.status.burn--; emit(cs, 'status', { uid: e.uid, status: 'burn', stacks: e.status.burn, added: 0 }); }
        }
      }
      resolveKills(cs);
      // attacks
      for (const e of enemiesOf(cs)) {
        if (e.status.freeze > 0) continue;
        if (e.row === ROWS - 1 || e.ranged) {
          const amount = e.atk;
          const blocked = Math.min(cs.block, amount);
          cs.block -= blocked; cs.hp -= amount - blocked;
          emit(cs, 'enemyAttack', { uid: e.uid, amount });
          emit(cs, 'playerHit', { amount: amount - blocked, blocked, hpAfter: cs.hp, uid: e.uid });
          if (cs.hp <= 0) { cs.status = 'lost'; emit(cs, 'lost', {}); return; }
        }
      }
      // advance bottom-up
      for (let r = ROWS - 2; r >= 0; r--) for (let c = 0; c < COLS; c++) {
        const e = cs.board.grid[r][c];
        if (!e || e.status.freeze > 0 || cs.board.grid[r + 1][c]) continue;
        cs.board.grid[r][c] = null; cs.board.grid[r + 1][c] = e; e.row = r + 1;
        emit(cs, 'move', { uid: e.uid, from: { col: c, row: r }, to: { col: c, row: r + 1 } });
      }
      for (const e of enemiesOf(cs)) { if (e.status.freeze > 0) e.status.freeze--; if (e.status.weak > 0) e.status.weak--; }
      // demo pressure: the horde keeps pouring into the upper rows
      for (const r of [3, 2, 1]) { const cols = cs.rng.shuffle([0, 1, 2, 3, 4]); for (const c of cols) if (!cs.board.grid[r][c] && cs.queue.length && cs.rng.chance(r === 3 ? 0.55 : 0.85)) spawnAt(cs, cs.queue.shift(), c, r); }
      fillTop(cs);
      if (--cs.waveTimer <= 0 || cs.queue.length < 12) releaseWave(cs, 0);
      checkEnd(cs);
      if (cs.status !== 'playing') return;
      cs.turn++; cs.combo = 0; cs.block = 0; cs.energy = G.ENERGY_PER_TURN || 3;
      emit(cs, 'energy', { value: cs.energy });
      drawN(cs, G.DRAW_PER_TURN || 5);
      emit(cs, 'turnStart', { turn: cs.turn });
    },
    validTargets(cs, i) {
      const d = cs.hand[i] && resolveCard(cs.hand[i]);
      if (!d || d.target === 'none') return [];
      const al = enemiesOf(cs), out = [];
      if (d.target === 'cell') return al.map(e => ({ col: e.col, row: e.row }));
      if (d.target === 'lane') { const cols = new Set(al.map(e => e.col)); cols.forEach(c => { for (let r = 0; r < ROWS; r++) out.push({ col: c, row: r }); }); }
      if (d.target === 'row') { const rows = new Set(al.map(e => e.row)); rows.forEach(r => { for (let c = 0; c < COLS; c++) out.push({ col: c, row: r }); }); }
      return out;
    },
    // greedy autoplay: maximize (kills*2 + hits) per energy
    ai(cs) {
      let best = null;
      const al = enemiesOf(cs);
      const hpAt = (c) => { const e = cs.board.grid[c.row][c.col]; return e && !e.dead ? e.hp : 0; };
      cs.hand.forEach((card, i) => {
        const d = resolveCard(card);
        if (!d || d.cost > cs.energy) return;
        let opts = [];
        if (d.target === 'none') opts = [null];
        else {
          const seen = new Set();
          for (const t of Demo.validTargets(cs, i)) {
            const key = d.target === 'lane' ? 'c' + t.col : d.target === 'row' ? 'r' + t.row : t.col + ',' + t.row;
            if (seen.has(key)) continue; seen.add(key);
            opts.push(t);
          }
        }
        for (const t of opts) {
          let score = 0;
          for (const ef of d.effects) {
            if (ef.op === 'damage') {
              const typ = typeof ef.area === 'object' ? ef.area.type : ef.area;
              if (typ === 'random') { score += Math.min(ef.area.n, al.length) * 1.2; continue; }
              for (const c of cells(cs, ef.area, t)) { const hp = hpAt(c); if (hp) score += hp <= ef.amount * (ef.times || 1) ? 3 : 1; }
            } else if (ef.op === 'chain') {
              const n = Math.min(ef.jumps + 1, al.length);
              score += n * 2.4;
            } else if (ef.op === 'energy') score += cs.hand.length > 1 ? 6 : 0;
            else if (ef.op === 'block') score += 0.5;
          }
          score = score / Math.max(0.6, d.cost);
          if (!best || score > best.score) best = { index: i, target: t, score };
        }
      });
      return best && best.score > 0.4 ? best : null;
    },
    // source adapter consumed by battle-ui.js
    createSource(opts) {
      opts = opts || {};
      const seed = opts.seed || 7;
      const cs = Demo.createCombat(seed);
      const src = {
        mode: 'demo', cs, autoplay: opts.autoplay !== false, label: opts.label || '演示',
        playCard: (i, t) => Demo.playCard(cs, i, t),
        endTurn: () => Demo.endTurn(cs),
        validTargets: (i) => Demo.validTargets(cs, i),
        cardDef: (card) => resolveCard(card),
        enemyDef: (def) => (typeof def === 'object' ? def : enemies[def]),
        ai: () => Demo.ai(cs),
        cells: (area, t) => cells(cs, area, t),
        restart: () => Demo.createSource(Object.assign({}, opts, { seed: seed + 1 })),
      };
      return src;
    },
  };
  G.Demo = Demo;
})();
