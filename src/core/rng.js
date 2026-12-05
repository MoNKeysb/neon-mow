// Seeded RNG (mulberry32). State is a single uint32 so it can be saved with the run.
(function () {
  function make(state) {
    let s = state >>> 0;
    const rng = {
      next() {
        s = (s + 0x6d2b79f5) >>> 0;
        let t = s;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      },
      int(lo, hi) { return lo + Math.floor(rng.next() * (hi - lo + 1)); },
      pick(arr) { return arr.length ? arr[Math.floor(rng.next() * arr.length)] : undefined; },
      shuffle(arr) {
        const a = arr.slice();
        for (let i = a.length - 1; i > 0; i--) {
          const j = Math.floor(rng.next() * (i + 1));
          const tmp = a[i]; a[i] = a[j]; a[j] = tmp;
        }
        return a;
      },
      chance(p) { return rng.next() < p; },
      getState() { return s; },
    };
    return rng;
  }
  G.RNG = {
    create(seed) { return make((seed >>> 0) ^ 0x9e3779b9); },
    fromState(state) { return make(state); },
  };
})();
