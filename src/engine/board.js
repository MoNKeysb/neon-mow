// Board: 5 x 7 grid, grid[row][col] = enemy instance | null. row 0 = top (spawn), row ROWS-1 = bottom (player side).
(function () {
  function create() {
    const grid = [];
    for (let r = 0; r < G.ROWS; r++) {
      const row = [];
      for (let c = 0; c < G.COLS; c++) row.push(null);
      grid.push(row);
    }
    return { grid };
  }
  function inBounds(col, row) {
    return Number.isInteger(col) && Number.isInteger(row) && col >= 0 && col < G.COLS && row >= 0 && row < G.ROWS;
  }
  function get(board, col, row) { return inBounds(col, row) ? board.grid[row][col] : null; }
  function set(board, col, row, v) { if (inBounds(col, row)) board.grid[row][col] = v; }
  // All enemies, ordered bottom row first, then left to right (the order they act in).
  function enemies(board) {
    const out = [];
    for (let r = G.ROWS - 1; r >= 0; r--) for (let c = 0; c < G.COLS; c++) if (board.grid[r][c]) out.push(board.grid[r][c]);
    return out;
  }
  function count(board) {
    let n = 0;
    for (let r = 0; r < G.ROWS; r++) for (let c = 0; c < G.COLS; c++) if (board.grid[r][c]) n++;
    return n;
  }
  function emptyCols(board, row) {
    const out = [];
    for (let c = 0; c < G.COLS; c++) if (!board.grid[row][c]) out.push(c);
    return out;
  }
  function allCells() {
    const out = [];
    for (let r = 0; r < G.ROWS; r++) for (let c = 0; c < G.COLS; c++) out.push({ col: c, row: r });
    return out;
  }
  G.Board = { create, inBounds, get, set, enemies, count, emptyCols, allCells };
})();
