// Shop: shop = { items: [{kind:'card'|'relic', id, price, sold, discount?}], removeCost, removeUsed }.
// Rules: docs/content/balance.md §2.3. Numbers come from G.Balance.shop (run.js).
(function () {
  function shopOf(run) { return run.pending && run.pending.kind === 'shop' ? run.pending.payload : null; }

  function create(run) {
    const S = G.Balance.shop;
    return G.Run.useRng(run, (rng) => {
      const items = [];
      const skip = G.Rewards.lockedCards(run); // meta unlocks
      const main = G.Rewards.mainSchool(run);
      // m5a: random school slots only pick schools that still have a card to offer (a school whose cards are all locked
      // is skipped, so locking a whole new school replays the old rng stream exactly)
      const open = G.Rewards.openSchools(run);
      const schools = open.length ? open : G.Rewards.SCHOOLS;
      // m5b: the random school slots lean away from unrelated schools like the reward slots (G.Rewards.schoolBias);
      // with only the 4 base schools open this is a plain rng.pick, as before
      const bias = G.Rewards.schoolBias(run, open);
      const pickSchool = () => {
        if (!bias) return rng.pick(schools);
        const w = {};
        for (const s of schools) w[s] = bias[s] != null ? bias[s] : 1;
        return G.Map.weightedPick(rng, w);
      };
      // card slots: 'main' (main school, random school if none), 'school' (a random school), 'neutral'
      for (const slot of S.cardSlots) {
        let school = null;
        if (slot === 'main') school = main || pickSchool();
        else if (slot === 'school') school = pickSchool();
        else if (slot === 'neutral') school = 'neutral';
        const id = G.Rewards.pickCard(rng, S.cardRarity, school, skip, run.act, run.seenCards);
        if (!id) continue;
        G.Rewards.markSeen(run, [id]); // freshness: shop offers count as seen too
        skip.add(id);
        const range = S.cardPrice[G.Data.cards[id].rarity] || S.cardPrice.common;
        items.push({ kind: 'card', id, price: rng.int(range[0], range[1]), sold: false });
      }
      if (items.length && S.discounts) {
        const cards = rng.shuffle(items.map((_, i) => i)).slice(0, S.discounts);
        for (const i of cards) { items[i].price = Math.floor(items[i].price * S.discountMult); items[i].discount = true; }
      }
      const tmp = { relics: run.relics.slice(), deck: run.deck, locked: run.locked, lockedRelics: run.lockedRelics, starterSchool: run.starterSchool }; // m5b: + locked (schoolBias counts the open schools)
      for (const slot of S.relicSlots) {
        const rarity = typeof slot === 'string' ? slot : G.Map.weightedPick(rng, slot);
        const id = G.Rewards.randomRelic(tmp, rng, rarity, null);
        if (!id) continue;
        tmp.relics.push(id);
        const range = S.relicPrice[G.Data.relics[id].rarity] || S.relicPrice.common;
        items.push({ kind: 'relic', id, price: rng.int(range[0], range[1]), sold: false });
      }
      return { items, removeCost: removeCost(run), removeUsed: false };
    });
  }

  // Only the shop the run is standing in (run.pending.payload) can be used.
  function buy(run, shop, index) {
    if (!shop || shopOf(run) !== shop) return false;
    const it = shop.items[index];
    if (!it || it.sold || run.gold < it.price) return false;
    if (it.kind === 'relic' && run.relics.includes(it.id)) return false;
    run.gold -= it.price;
    it.sold = true;
    if (it.kind === 'card') run.deck.push({ id: it.id, upgraded: false });
    else G.Run.addRelic(run, it.id);
    G.Save.save(run);
    return true;
  }

  function removeCost(run) {
    const S = G.Balance.shop;
    return S.removeBase + (run.removals || 0) * S.removeStep;
  }

  // Remove a card from the deck: only inside a shop, once per visit.
  function remove(run, deckIndex) {
    const shop = shopOf(run);
    if (!shop || shop.removeUsed) return false;
    const cost = removeCost(run);
    if (!run.deck[deckIndex] || run.gold < cost) return false;
    run.gold -= cost;
    run.deck.splice(deckIndex, 1);
    run.removals = (run.removals || 0) + 1;
    shop.removeUsed = true;
    shop.removeCost = removeCost(run);
    G.Save.save(run);
    return true;
  }

  G.Shop = { create, buy, remove, removeCost };
})();
