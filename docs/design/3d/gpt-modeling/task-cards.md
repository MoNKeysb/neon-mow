# Task cards for ChatGPT (English; the player pastes ONE card after the first message)

Each card is self-contained. The brief (brief-for-gpt.md) and kit-reference.txt (JavaScript saved as .txt) must already be uploaded in the same chat.

---

## Card A1 - the player's base: hexagonal pedestal (kind 'base')

**What it is.** The player's fortress at the bottom centre of the battle screen, below the board. Every scene uses this same base,
so it must fit ice, desert, city, space ... alike. Enemies march toward it. It is drawn as a 100 pt sprite (8 frames, loop 2.4 s);
the model itself fills about 65 x 70 pt of it. It must read as "my fortress, my glowing heart" at that size.

**Start from** `base_a1_mock.js` (the last file in kit-reference.txt). It already follows the contract and has the approved layout.
Keep the layout; make it the final, better-looking version:
- Hex footprint radius about 1.2 (x width 2.2-2.5 units), total height <= 1.7 units (the mock: 1.67 at the back pylon tips), origin = ground point under the centre, nothing
  below y = 0. A hexagon face points at +z (the camera).
- Two chiselled stone tiers (body tint `'#8fa6aa'`, `mat.body` side/top/deep), a feet ring, a top plate.
- 6 pylons on the lower tier corners: the 2 front ones lower with pink tips `'#ff33aa'`, the back ones taller with cyan-white tips
  `'#d8fcff'` (crystal + small `glowCore`).
- A floating hexagonal diamond core (cyan-white `'#e6feff'`, crystal) with a white `glowCore`, inside a flat pink ring (torus) with 3
  beads. Main line colour cyan `'#44eeff'`; pink only on the front pylons and the ring.

**Improve (this is the job):**
1. Circuit lines in the queen's language (`hive_queen.js`): white-core thin lines on the 3 camera faces (5, 0, 1) of both tiers - a
   ring along each tier's top edge, a step that wraps each front corner, one centre drop on face 0. About 8-12 runs in all, every
   run >= 3 pt long on screen, no dashes, no lines on faces 2, 3, 4. Lines lie 0.02-0.03 off the stone (`off`), width `w` 0.03-0.04.
2. Stone: the lower tier in 2-3 rows of blocks with visible gaps and a little tilt (as the mock), the upper tier 1-2 rows; low
   saturation, mid-dark (the gates: body median luminance 55-120, saturation 0.10-0.40).
3. Silhouette: the core floats clearly above the top plate (a visible gap of >= 4 pt, about 0.12 units); seen from 54 deg the front
   pylons must not cover the core or the ring.
4. Animation, 8 frames, seamless: the diamond turns 60 deg (6-fold: frame 8 = frame 0), the beads go 120 deg round the ring.
   Optional: the core light pulses `1 -> 1.06 -> 1` with `(1 - cos(2 pi k / 8)) / 2` (also seamless). Nothing else moves.
5. Speed: merge the static parts with `mergeByMaterial(g)` (the mock does this since its v2). Keep the movers (diamond, bead
   group, pulsing core) out of the merge: build them in their own Group, remove it from `g`, merge `g`, add it back.

**Contract specifics:**
- `export const meta = { id: 'base_a1', kind: 'base', name: 'A1 六角台座', version: 1, frames: { n: 8, what: '<中文：什么在动>' } };`
- `g.userData = { setFrame, anchors: { core: [x, y, z], base: [0, 0, 0] } }`; `setFrame(k, raw)` for k = 0..8.
- Budgets: <= 4000 triangles (the mock has 2944), one frame bake <= 12 ms (baked once per fight), light share 0.15-0.45, all 8 frames inside the
  sprite with a transparent 2 px border.

**Answer:** one complete JS file in one ```js block (the whole file, nothing omitted), at most 5 lines before it.

---

## Card ICE-1 - the ice-cube board cell (ice scene)

**Start from:** `src/render/model-lab-samples/cell_ice_v3.js` in kit-reference.txt (our design-round cube, kind `'cell'`; it passes
every lab gate). Keep its contract and proportions; the job is the LOOK.

**What it is:** in the ice scene the board itself is made of ice cubes: each of the 5 x 7 cells is one cube sunk into a dark frozen
lake. The game builds your cell 35 times (34 normal + the 5 of the front row as the red danger variant), places them edge to edge
(1 unit = 1 cell) and bakes the whole board once per fight as one picture, under the enemies. The lake, the snow, the aurora and the
range highlights are drawn by the game, not by you.

**The look (player's reference image: a Gemini painting of the ice board):** chunky translucent ice cubes with rounded-looking
edges; frosted cracks inside; a bright cyan-white rim along the top edges; faint lit front edges; the front row the same cubes
glowing red from inside. What we keep from the painting: cube read, frost, bright top rim, red front row. What we do NOT copy:
the painting's tall cubes (ours must stay low, see below), the crystals on top of some cubes (enemies stand there), cubes that
differ from each other (every cell must look the same, none may read as special).

**Improve (this is the job), in order:**
1. Chunky ice: a slightly bevelled / chamfered top edge (a second, slightly smaller box or a 4-sided frustum lip) so the cube
   does not read as a flat glass tile; a thin brighter band just inside the top rim.
2. Frost: keep ONE crack pattern for every cube (no per-cube randomness: `rng(seed)` with a fixed seed is fine, the same in every
   build). Cracks lie on the dark core under the shell, thin (`w` 0.006-0.01), pale (`'#c4f0ff'`), 3-5 runs, never touching the rim.
3. Rim: top rim bright cyan-white (`'#86e8ff'` .. `'#c8faff'`), width 0.015-0.02, the full square; front verticals and the front
   bottom edge fainter. No line on the back or side faces (the camera barely sees them).
4. Danger variant `build({ danger: true })`: the SAME shape; shell tinted red (`'#ff5a80'`), rim and edges theme red `'#ff285a'`,
   a soft red inner glow (one `mat.core('#ff285a', <= 0.6)` plane just above the core, as v3). It must read as "danger" at 60 pt,
   but not brighter than an enemy.

**Contract specifics (the lab checks all of these):**
- `export const meta = { id: 'cell_ice', kind: 'cell', scene: 'ice', name: '冰块格', version: 1 };` - no `frames`: nothing
  moves in a cell. `export function build(o = {})`, `o.danger` = the red variant. `g.userData = { anchors: { base: [0, 0, 0] } }`.
- Origin = the centre of the cell top. **Top plane at y = 0**: nothing above y = 0.012 (enemies and highlights sit on y = 0); the
  cube grows DOWN from there. Lowest point >= -0.6.
- Footprint: x and z inside -0.45..0.45 (a gap of >= 0.05 each side between cubes; v3 uses 0.075). The danger variant has the same
  box (within 0.02).
- **Front face <= 12 pt** on the near row of the board (that is the board's own front-edge budget): with the perspective camera
  this means a depth of about 0.55 at most; v3 uses 0.34 (7 pt). Do not make the cubes taller to look like the painting.
- **<= 300 triangles per cell** (the board has 35 of them); v3 has 248. Boxes (12 tris), glowPath / glowPoly runs, one inner plane.
- Materials: only the kit's - `mat.crystal` for the translucent shell (keep it faint: opacity 0.2-0.35, glow <= 0.2), a dark
  opaque core (v3: `mat.gold('#0d2c44', 0.55, 0.03, 0.1, 0.55)`, a matte dark navy) so the white range highlight stays readable,
  `mat.line` for rim / edges / frost, `mat.core` only for the danger glow plane. No `glowCore` sprites per cell (35 x would wash
  the board), no textures.
- Pixel gates on the baked 5 x 7 board: shell + body median saturation <= 0.55 (v3: 0.50); the median luminance of the inner half
  of every normal cell top <= 160 (v3: 143; above that the white range highlight is lost); the whole board bakes in <= 30 ms.

**Answer:** one complete JS file in one ```js block (the whole file, nothing omitted), at most 5 lines before it.

---

## Cards P1 / P2 - boss-scene props (kind `'prop'`)

Each boss fights in its own scene. Props are the 3D pieces that stand AROUND the board (beside it, in the backdrop band above it):
they set the place, they never stand on a cell, and they must not compete with the boss. The game bakes a prop once per fight
and draws it at about 66 pt per unit (a 2-unit-tall prop is about 130 pt on the main phone) beside the board, behind the enemies.
There is no starting file: build from the kit, in the queen's language (`hive_queen.js`), like the A1 base.

**Shared contract (the lab checks these):**
- `export const meta = { id, kind: 'prop', scene, name, version: 1 }` (+ `frames: { n: 8, what }` only if something moves);
  origin = the ground point under the centre; nothing below y = -0.05; footprint inside x, z -1..1 (2 x 2 cells); height <= 2.5.
- <= 3000 triangles; light share 0.15-0.45; body median luminance 55-120, saturation 0.10-0.40; one frame bake <= 12 ms (merge the
  static parts with `mergeByMaterial(g)`, keep movers out); if animated: 8 frames, frame 8 = frame 0, the mover moves >= 3 pt.
- Seen from 54 deg at the left or right of the board: put the detail on the faces toward +z and toward the board side.
- Dark and quiet next to the boss: glow only on the main lines and one small focal light. No glowCore larger than 0.3.

### P1 - 监视之塔 (scene of the boss 霓虹巨眼 neon_eye, main colour magenta `'#ff2bd6'`, second colour cyan `'#3df0ff'`)
- `meta = { id: 'prop_eye_strut', kind: 'prop', scene: 'neon_eye', name: '监视支架', version: 1, frames: { n: 8, what: '镜头左右扫视' } }`
- A dark steel surveillance strut: a tapered 4-sided mast (1.8-2.2 high) on a small chiselled stone footing, two short cross
  arms, at the top a camera head with one round lens (magenta glass `mat.crystal`, a small white-core `glowCore` <= 0.2) and
  a thin magenta circuit line running up the mast's front face. Steel = `mat.body` with a cool grey tint (`'#98a0aa'`).
- Animation (8 frames, seamless): the camera head pans left-right, yaw = 25 deg x sin(2 pi k / 8) (frame 8 = frame 0); nothing else.

### P2 - 废墟要塞 (scene of the boss 攻城巨像 siege_colossus, main colour amber `'#ffb24a'`)
- `meta = { id: 'prop_ruin_tower', kind: 'prop', scene: 'siege_colossus', name: '断塔', version: 1 }` - static (no frames).
- A broken battlement tower: a square stone tower (footprint about 1.4 x 1.4, height 1.8-2.3) in 4-5 courses of chiselled blocks
  (`chiselBox`, the queen's stone, warm grey tint `'#a3a7a0'`), the top broken off at a slant with 2-3 fallen blocks at the foot,
  one arrow slit on the +z face, and an amber rune band (one `glowPath` ring, `'#ffb24a'`) around the second course, broken where
  the stone is broken. A faint amber glow from the arrow slit (one small `glowCore` <= 0.15).

**Answer:** one complete JS file in one ```js block per card (the whole file, nothing omitted), at most 5 lines before it.
