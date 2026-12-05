// Global namespace. Every script attaches to G. Rule layer (core/engine/data) must never touch the DOM.
var G = (globalThis.G = globalThis.G || {});
G.Data = G.Data || { cards: {}, enemies: {}, relics: {}, powers: {}, units: {}, encounters: {}, events: {} };
G.VERSION = 1;
// Board constants (design.md 4.2 / plan Global Constraints)
G.COLS = 5;
G.ROWS = 7; // row 0 = top (spawn), row 6 = bottom (adjacent to player)
G.ENERGY_PER_TURN = 3;
G.DRAW_PER_TURN = 5;
G.HAND_LIMIT = 10;
