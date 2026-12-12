# Brief for ChatGPT: writing 3D model files for "Legend of Glory" (荣耀的传说)

You are the 3D modeller of a phone card roguelike. You do not make meshes in a 3D program: you write **one JavaScript file per model**
that builds the model with Three.js, using **only our frozen style kit**. Read this brief, then `kit-reference.txt` (uploaded with it:
JavaScript source saved as .txt - the kit + approved model files). Then do the task card the player gives you.

## 1. The game and how models are used

- Portrait phone game (iPhone home-screen web app), HTML/JS/Canvas. A 5 x 7 board of square cells; enemies walk down toward the
  player's base at the bottom. The bottom row (row 7, nearest the viewer) is the red "contact row".
- 3D is **baked**: each model is built once, rendered once (or 8 times if animated) into a small transparent sprite with our fixed
  lights, materials and GPU glow; the game then draws these sprites with Canvas 2D. So: no runtime animation code, no per-frame logic.
- **Camera**: looking down at **54 degrees below the horizon** from the front. World axes: **y up, +z toward the camera/player, +x right**.
  The camera sees the top and the **+z side**. On a hexagon with a face pointing at +z, the camera sees faces 5, 0, 1 (front-left,
  front, front-right); faces 2, 3, 4 (the back) are hidden - put no detail there.
  - Sprites (enemies, base, props) use an **orthographic** camera at 54 degrees, fitted to the model.
  - The board uses a **perspective** camera: tilt 54 deg, distance 24 cells from the board centre; on the main phone a near-row cell is
    about 72 pt wide, a far-row cell about 60 pt (ratio 0.842). Height h shows on screen as about h x cos(54) = 0.59 x h.
- Sizes on screen are SMALL: a normal enemy is drawn 80-107 pt, an elite 110-192 pt, the base about 65 x 70 pt, a cell 53-80 pt.
  Every detail must read at that size. Prefer a few big clear shapes and a few clean lines over many small parts.

## 2. Style language (approved: the hive queen v5, `hive_queen.js`)

- **Body = chiselled stone or dark gunmetal**: grey-green stone blocks with small gaps, edges pulled back (`chiselBox`), slightly
  rotated (a few hundredths of a radian). The body is **not saturated** (grey with a light tint) and **mid-dark** (not black, not white).
- **Light = thin neon circuit lines with a white core** (`glowPath` with `mat.line(colour)`): straight runs with 45/90 degree turns,
  steps that wrap corners, rings around tiers. Lines lie ON the faces the camera sees, never on hidden faces.
- **Glowing cores** (`glowCore`) and **crystal parts** (`mat.crystal`) are the hot spots; one main hot spot per model.
- One main colour per model (plus white). Gold (`mat.gold`, `COLOR.*`) only for elite/boss trims and rings.
- Clear silhouette; symmetric left/right unless there is a reason; nothing thin that disappears at 60 pt (thinnest part >= 2.5 pt).

## 3. The file contract (exact)

```js
// <one-line description> v<version>. <what changed since the last version, max 5 short lines>
import { THREE, mat, glowPath, glowPoly, glowCore, chiselBox, boxUV, boxMats, faceFrame, placeOnFace, facePt, rng, AP } from '../style-frozen.js';
import { bipyramid, plate } from '../style-ext.js';          // only if you use them

export const meta = { id: 'snake_case_id', kind: 'base', name: '中文名', version: 1, frames: { n: 8, what: '中文：什么在动' } };

export function build(o = {}) {
  const g = new THREE.Group(), r = rng(31);               // r() = the ONLY randomness (seeded)
  // ... add meshes to g ...
  const setFrame = (k) => { /* pose of frame k = 0..7; frame 8 must equal frame 0 */ g.updateMatrixWorld(true); };
  setFrame(0);
  g.userData = { setFrame, anchors: { core: [0, 1.2, 0], base: [0, 0, 0] } };
  return g;
}
```

Rules:
- An ES module. **Imports only from `'../style-frozen.js'` and `'../style-ext.js'`** (exactly these strings; named imports only).
  No other imports, no `import()`.
- Exports exactly `meta` (an object literal) and `build(o)`. `build` returns a `THREE.Group`, builds everything synchronously, and
  may be called several times: it must give the **same result every call** (seeded `rng(seed)` only).
- `meta.kind` is one of `'enemy' | 'base' | 'cell' | 'prop'` (see section 6). `meta.frames` is omitted for a static model, or
  `{ n: 8, what }` for an animated one (always exactly 8 frames, played as a loop in 2.4 s).
- **Animation** = `g.userData.setFrame(k, raw)` moves only parts that are their own `Group`/`Mesh` (rotate or translate them). Build
  once; setFrame only changes transforms. **Seamless loop**: frame 8 (`setFrame(8, true)`) must look exactly like frame 0. A ring of
  n identical items turns 360/n degrees over the 8 frames (so 1/8 of that per frame), e.g. 6-fold: 60 deg, 7.5 deg per frame.
  Accept and ignore an optional second argument `raw`. Call `g.updateMatrixWorld(true)` at the end of setFrame.
- `g.userData.anchors`: points in model units, at least `base` (the ground point the game stands on the cell / player spot).
- Mark every glowing mesh: `mesh.userData.glow = true; mesh.userData.part = 'name';` (the kit helpers do this for lines and cores).
  A material may be used by glow meshes OR non-glow meshes, never both.
- Model units: **1 unit = 1 board cell** for cells and props; for enemies and the base the camera is fitted to the model, but keep
  the proportions of the examples (base radius about 1.1-1.25, height about 1.5-1.7).

## 4. What you may use

From `style-frozen.js` (read their code in kit-reference.txt):
- `THREE` (the vendored three.js r170): geometry classes (`BoxGeometry`, `CylinderGeometry`, `ConeGeometry`, `OctahedronGeometry`,
  `TorusGeometry`, `ExtrudeGeometry` + `Shape`, `BufferGeometry` with your own positions + a zero `uv` attribute), `Group`, `Mesh`,
  `Vector3`, `Matrix4`, `Quaternion`, `Color`, `MathUtils`.
- **Materials - only these factories** (they are cached and white-listed; anything else is refused by the baker):
  - `mat.body(tone = 'side' | 'top' | 'deep', tint = '#93a39a', metal = 0.2)` - textured stone/metal body. `top` = upward faces.
  - `mat.groove()` - dark channel. `mat.gold(tint, rough, glow, metal, envK)`, `mat.goldWorn(tint)` - gold trims (elite/boss).
  - `mat.line(colour, k = 1, white = 0.5, halo = 1)` - neon line (glow). `mat.crystal(colour, glow = 0.6, opacity = 0.8, ...)` - glass
    (glow, transparent). `mat.core(colour, k)` - additive core (use `glowCore`, not directly).
- Geometry helpers: `chiselBox(w, h, d, r, segX, segY, amt)` (stone block, +z face chiselled; material groups `boxMats(side, top)`),
  `boxUV(geo, scale)` (call on Box/Cylinder geometry using `mat.body`), `faceFrame(k, apothem, y, tilt, phase, n)` +
  `placeOnFace(obj, frame, u, v, off)` + `facePt(frame, u, v, off)` (work on the faces of an n-gon prism), `planeFrame`,
  `stripGeometry`, `mirror`, `radial`, `goldberg(detail)` (faceted gem/egg), `AP` (= cos 30 deg, hexagon apothem/radius),
  `mergeByMaterial(group)` (merge static parts; never merge moving parts).
- Light helpers: `glowPath(parent, points, normal, { w | pt, d, off, mat, fringe, closed, name })` (line along a 3D polyline lying on
  a surface with the given normal; `w` = width in model units, `pt` = width in screen points - only for enemies after
  `screenFor(meta)`), `glowPoly(...)` (closed), `glowLine(parent, faceFrame, [[u, v], ...], opt)`, `edgeGlow(parent, mesh, angle)`,
  `glowCore(parent, pos, [[radius, colour, intensity], ...], part, toward)` (outer layer first).
- `rng(seed)` - seeded random, returns a function giving 0..1. `COLOR` (fixed golds), `LINE`, `screenFor(meta)`.
- From `style-ext.js`: `bipyramid(n, r, hTop, hBot, belt, phase)` (gems, spikes), `plate(w, h, d)` (flat panel), `pxOf`, `ptAt`,
  `eliteRing` (enemies only).

## 5. Forbidden (the checker refuses the file)

- `new THREE.*Material`, `ShaderMaterial`, `RawShaderMaterial`, `onBeforeCompile`, any texture (`Texture`, `CanvasTexture`,
  `DataTexture`, `TextureLoader`), lights, cameras, scenes, fog, renderers, post-processing. The kit owns all of these.
- `Math.random`, `Date`, `performance`, time-based anything. Use `rng(seed)`.
- `document`, `window`, `globalThis`, `localStorage`, `navigator`, `fetch`, `XMLHttpRequest`, `WebSocket`, `import()`, `eval`,
  `Function`, `setTimeout`, `setInterval`, `requestAnimationFrame`, `async`/`await`, `console` spam.
- Editing or re-implementing kit code (copying `style-frozen.js` functions into your file). Use the exports.
- Detail on hidden faces; parts that move outside the frame-0 view; a loop that jumps between frame 7 and frame 0.

## 6. Kinds and budgets (the checker measures all of these)

| | enemy | base (player's fortress) | cell (one board cell) | prop (scene decoration) |
|---|---|---|---|---|
| triangles | normal <= 4000 (aim <= 1500), elite <= 6000, boss <= 12000 | <= 4000 | <= 300 per cell | <= 3000 |
| origin | ground under the centre | ground under the centre | centre of the cell top | ground under the centre |
| size | camera fitted to `meta.size`/`fit` (see examples) | sprite 100 pt; aim 2.2-2.5 wide, <= 1.7 high (units, solid parts; cores not counted) | x, z inside -0.5..0.5 with a gap >= 0.05 each side; top at y = 0 | footprint <= 2 x 2 cells, height <= 2.5 |
| animation | 1 or 8 frames | 8 frames (something turns or pulses) | none (static) | 1 or 8 frames |
| meta extra | `tier, size, fit, cls, color, preview, px` like the examples | - | `scene`, and `build({ danger: true })` = contact-row version | `scene`, `place` (where it stands) |

Measured gates (all must pass in the model lab; numbers are from our approved models):
- **Bake time**: one frame <= 8 ms on desktop for an enemy, <= 12 ms for a base / prop (baked once per fight), a whole cell board <= 30 ms; the lab scales these by the approved queen's time on the same device. Fewer meshes = faster: merge static parts with `mergeByMaterial(g)` at
  the end (keep moving parts out of the merge: remove them, merge, add them back - see mender.js).
- **Frame**: every frame stays inside the sprite; the outer 2 px of every frame are fully transparent (a glow cut by the edge fails).
- **Brightness**: the body (pixels > 4 pt away from any light) has a median luminance of **55-120** (0-255).
- **Saturation**: body median saturation **0.10-0.40** (grey with a tint; not a coloured plastic body). Cells: <= 0.55 (translucent ice is allowed more colour), and the inner half of a cell top median luminance <= 160 (the white range highlight is drawn there).
- **Light share**: glowing pixels / all opaque pixels (a pixel glows when its luminance >= 235, or saturation >= 0.35 with luminance >= min(153, 0.9 x the main colour's) and hue within 20 deg of `meta.color`; for base / cell / prop any hue counts) - normal 0.15-0.30 (crystal class 0.30-0.50), elite/boss 0.30-0.45 (crystal 0.35-0.60), base/prop 0.15-0.45.
  Too little reads as dead stone, too much reads as a blob.
- **Animation**: frame 8 = frame 0 (max 0.5 pt off); the step 7 -> 8 is not larger than 1.5 x the largest other step; the moving
  part moves >= 3 pt over the loop. Nothing moves in a cell.
- **Determinism**: two `build()` calls give identical vertices. **Materials**: only `mat.*`. **Shader programs**: the kit's 4 only.

## 7. Worked example: `grunt.js` (approved, normal enemy, static) - read it in kit-reference.txt, here is what each part does

```js
import { THREE, mat, glowPath, glowCore, mergeByMaterial, screenFor } from '../style-frozen.js'; // kit only
import { pxOf, ptAt, bipyramid, plate } from '../style-ext.js';
export const meta = { id: 'grunt', name: '棱兵', tier: 'normal', dataSize: 1, size: 1, fit: 0.9, cls: 'crystal',
  defColor: '#ff3fa4', color: '#ff3fa4', shape: 'diamond', preview: [80, 107], version: 2 };   // preview = [far, near] pt
meta.px = pxOf(meta);                                    // sprite pixels, computed from tier + size (never hand-typed)
export function build(o = {}) {
  const C = meta.color, g = new THREE.Group(); screenFor(meta);   // screenFor: line widths in screen points from now on
  const PT = ptAt(meta, o.pt ?? 1.2), line = mat.line(C, 1.0, undefined, 1.0);        // 1.2 pt line core at the far size
  const side = mat.body('side', '#98a0aa', 0.6), deep = mat.body('deep', '#98a0aa', 0.6);  // grey gunmetal, low saturation
  const gem = new THREE.Mesh(bipyramid(4, 0.46, 1.15, 0.85, 0, 0), mat.crystal('#d02c62', 0.8, 0.85, 1.0, 0.4, 0.6));
  gem.position.y = 0.9; gem.userData.glow = true; gem.userData.part = 'crystal'; gem.renderOrder = 3; g.add(gem); // glass = glow part
  // ... two dark shoulder spikes (bipyramid, side material), a dark visor band (plate, deep) with a white slit (mat.line white) ...
  // the front ridge line: points on the gem edge, normal pointing out of that face (+z), lifted 0.005 off the surface
  glowPath(g, ridgePoints, (i, p) => new THREE.Vector3(0, 0, 1), { pt: PT, d: 0.01, off: 0.005, mat: line, fringe: 1.15, name: 'front ridge' });
  glowCore(g, [0, 0.95, 0.05], [[0.32, C, 0.06], [0.2, '#ffd0e8', 0.12], [0.16, '#ffffff', 0.22]], 'core', 0.45); // outer -> inner
  mergeByMaterial(g);                                    // static model: merge everything opaque (fewer draw calls = faster bake)
  g.userData = { anchors: { core: [0, 1.0, 0.3], top: [0, 2.05, 0], base: [0, 0, 0] }, paths: g.userData.paths, color: C };
  return g;
}
```

Animated examples: `mender.js` (a ring turning 90 deg in 8 frames, the mover merged on its own), `neon_eye.js` (runes turning 60
deg), `siege_colossus.js` (legs stamping, with hold frames), and the base mock `base_a1_mock.js` (core 60 deg + beads 120 deg).

## 8. How to answer

- Answer with **one complete JavaScript file in a single ```js code block**, nothing omitted ("..." or "same as before" is not
  allowed: the player pastes the block as-is into the model lab). Before the block, at most 5 lines: what you built and which
  numbers you aimed for. No other files, no HTML, no test code.
- First line of the file: a comment with the model name and version; bump `meta.version` on every new answer.
- The player will paste your file into our **model lab** page, which renders it with the real kit at game size and runs every gate
  above. You cannot see renders, so the player sends back the lab's report (pass / fail lines with numbers, maybe a screenshot).
  Fix exactly what failed, keep what passed, and answer with the whole file again.
- Self-check before answering: only the two kit imports; `meta` + `build` exported; no forbidden word from section 5; every glowing
  mesh flagged; moving parts are separate objects; frame 8 = frame 0; triangle count estimated under budget; nothing on hidden faces.
