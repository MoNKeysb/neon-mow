// Next-turn forecast (hotfix-bosses1 round 3, docs/advisor/2026-12-07-march-preview.md §1, docs/decisions.md
// 「首领走位预测：改为副本模拟」): what the engine does to every boss if the player ends the turn now. Pure, no DOM;
// loadable in Node. It only does k = G.Combat.clone(cs); G.Combat.endTurn(k); then reads k (its rows and its events,
// read with peek(), never drained). The clone has its own rng copy, an empty event queue and no save journal, so the
// real cs (and the shared cs.run, which combat never writes) is not touched.
//
// G.Forecast.nextTurn(cs) -> null (not the player's turn) or
//   { status, bosses: { [uid]: { row, col, dir, kind, lost, need } } }
//   status: the clone's status after the enemy turn; anything but 'playing' (the fight ends) -> bosses = {}
//   row / col: where the boss stands when the player's next turn starts; dir = sign(row - its row now)
//   kind (from the clone's events for that uid, in this order):
//     'stagger'     pushed back (a 'stagger' event and a smaller row; a smaller row alone counts too)
//     'staggerHeld' a 'stagger' event at the same row: enough damage, but already on its top row
//     'phase'       a 'phase' event: it changes phase in the enemy turn (and does not march)
//     'advance'     a bigger row
//     'stay'        anything else
//   lost / need: the round's damage / the push-back need the engine's move step saw (its 'stagger' event), else the
//     boss's numbers now (G.Bosses.staggerState); null for a boss that does not march
// The caller decides when to ask (player phase, FX idle) and caches the result (src/ui/battle-ui.js).
(function () {
  function nextTurn(cs) {
    if (!cs || cs.status !== 'playing' || cs.phase !== 'player' || !G.Combat || !G.Combat.clone) return null;
    const now = G.Combat.enemies(cs).filter((e) => e.tier === 'boss');
    const out = { status: 'playing', bosses: {} };
    if (!now.length) return out;
    const k = G.Combat.clone(cs);
    G.Combat.endTurn(k);
    out.status = k.status;
    if (k.status !== 'playing') return out;
    const evs = k.events.peek();
    for (const b of now) {
      const kb = G.Combat.enemies(k).find((x) => x.uid === b.uid);
      if (!kb || !kb.alive) continue;
      const mine = evs.filter((ev) => ev.uid === b.uid);
      const stg = mine.find((ev) => ev.type === 'stagger');
      const dir = Math.sign(kb.row - b.row);
      const kind = dir < 0 ? 'stagger' : stg ? 'staggerHeld' : mine.some((ev) => ev.type === 'phase') ? 'phase' : dir > 0 ? 'advance' : 'stay';
      const st = G.Bosses && G.Bosses.staggerState(b);
      out.bosses[b.uid] = {
        row: kb.row, col: kb.col, dir, kind,
        lost: stg ? stg.lost : st ? st.lost : null, need: stg ? stg.need : st ? st.need : null,
      };
    }
    return out;
  }
  G.Forecast = { nextTurn };
})();
