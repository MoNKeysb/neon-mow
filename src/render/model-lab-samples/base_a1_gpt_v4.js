// GPT-made candidate for the A1 base (task card A1), round 3 = meta.version 4, from D:\glory\tmp\modellab\gpt-base_a1-round3.js,
// unchanged below this header. Model lab: ALL PASS (2796 tris, 2.44 x 1.54, seamless 8 frames). A built-in sample of
// model-lab.html only: NOT used by the game until the player approves it.

// A1 六角台座 v4. Removed the filled cyan well disc.
// Vertical deep-toned terrace and crown walls eliminate pale strips.
// Retains the v3 diamond, core light, slim pylons and orbital animation.
import {
  THREE, mat, glowPath, glowPoly, glowCore, chiselBox,
  boxUV, boxMats, faceFrame, placeOnFace, facePt,
  rng, AP, mergeByMaterial
} from '../style-frozen.js';
import { bipyramid } from '../style-ext.js';

export const meta = {
  id: 'base_a1',
  kind: 'base',
  name: 'A1 六角台座',
  version: 4,
  frames: {
    n: 8,
    what: '六角钻核心旋转60°，粉色轨道上的三颗晶珠旋转120°'
  }
};

const CYAN = '#44eeff';
const PINK = '#ff33aa';
const ICE = '#c8faff';

const STEP = Math.PI / 3;
const HALF_STEP = Math.PI / 6;
const TAU = Math.PI * 2;
const VISIBLE = [5, 0, 1];

function vec(x, y, z) {
  return new THREE.Vector3(x, y, z);
}

function corner(radius, y, k) {
  const a = k * STEP - HALF_STEP;
  return vec(
    Math.sin(a) * radius,
    y,
    Math.cos(a) * radius
  );
}

function hexPoints(radius, y) {
  return Array.from({ length: 6 }, (_, k) => corner(radius, y, k));
}

function markGlow(mesh, part) {
  mesh.userData.glow = true;
  mesh.userData.part = part;
  return mesh;
}

export function build(o = {}) {
  const g = new THREE.Group();
  const r = rng(31);
  const up = vec(0, 1, 0);

  const deep = mat.body('deep', '#839b9e', 0.28);
  const side = mat.body('side', '#8fa6aa', 0.25);
  const side2 = mat.body('side', '#99aaa5', 0.22);
  const top = mat.body('top', '#8fa6aa', 0.25);
  const well = mat.body('deep', '#718b91', 0.35);
  const groove = mat.groove();

  const cyanLine = mat.line(CYAN, 1.0, 0.5, 1.0);
  const pinkLine = mat.line(PINK, 1.0, 0.48, 1.0);

  const coreY = 1.195;
  const orbitY = 0.925;
  const orbitRadius = 0.495;

  const lowerR = 1.12;
  const lowerBottom = 0.12;
  const lowerTop = 0.555;
  const lowerMid = (lowerBottom + lowerTop) / 2;

  const upperR = 0.805;
  const upperBottom = 0.555;
  const upperTop = 0.775;
  const upperMid = (upperBottom + upperTop) / 2;

  function add(geometry, material, position, yaw = 0) {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.copy(position);
    mesh.rotation.y = yaw;
    g.add(mesh);
    return mesh;
  }

  function hex(bottomR, topR, y0, y1, wall, roof) {
    const geometry = boxUV(
      new THREE.CylinderGeometry(topR, bottomR, y1 - y0, 6),
      1.6
    );

    return add(
      geometry,
      [wall, roof, deep],
      vec(0, (y0 + y1) / 2, 0),
      HALF_STEP
    );
  }

  function lineOptions(name, width, extra = {}) {
    return {
      name,
      part: 'circuit',
      w: width,
      d: 0.012,
      off: 0.025,
      mat: cyanLine,
      fringe: 1.15,
      ...extra
    };
  }

  function faceCircuit(f, points, name, width, extra = {}) {
    return glowPath(
      g,
      points.map(([u, v]) => facePt(f, u, v)),
      f.n,
      lineOptions(name, width, extra)
    );
  }

  function stoneTier(radius, y0, y1, columns, rows, amount) {
    const mid = (y0 + y1) / 2;
    const gap = 0.019;
    const depth = 0.165;
    const width = (radius - gap * (columns + 1)) / columns;
    const faces = [];

    hex(radius * 0.973, radius * 0.973, y0, y1, deep, top);

    for (const k of VISIBLE) {
      const f = faceFrame(k, radius * AP, mid);
      faces[k] = f;

      for (let i = 0; i < columns; i++) {
        const u = -radius / 2 + gap + width / 2 + i * (width + gap);

        for (let j = 0; j < rows.length - 1; j++) {
          const v0 = rows[j] + gap / 2;
          const v1 = rows[j + 1] - gap / 2;
          const height = v1 - v0;
          const stone = (i + j + k) % 2 === 0 ? side : side2;
          const roof = j === rows.length - 2 ? top : deep;

          const geometry = chiselBox(
            width,
            height,
            depth,
            r,
            2,
            2,
            amount
          );

          const block = new THREE.Mesh(
            geometry,
            boxMats(stone, roof, deep)
          );

          placeOnFace(
            block,
            f,
            u,
            (v0 + v1) / 2,
            -depth / 2 + 0.018
          );

          block.rotateX((r() - 0.5) * 0.024);
          block.rotateY((r() - 0.5) * 0.032);
          g.add(block);
        }
      }
    }

    return faces;
  }

  // Broad, dark foundation with a bevel along the ground.
  hex(1.22, 1.165, 0, 0.095, deep, side);
  hex(1.165, 1.135, 0.095, lowerBottom, side, top);

  // Lower masonry belt.
  const lowerHalf = (lowerTop - lowerBottom) / 2;

  const lower = stoneTier(
    lowerR,
    lowerBottom,
    lowerTop,
    4,
    [-lowerHalf, 0.071, lowerHalf],
    1.28
  );

  // Continuous illuminated seam across the three visible faces.
  const seamPoints = [5, 0, 1, 2].map(
    k => corner(lowerR, lowerMid + 0.071, k)
  );

  const seamNormals = [
    lower[5].n,
    lower[5].n.clone().add(lower[0].n).normalize(),
    lower[0].n.clone().add(lower[1].n).normalize(),
    lower[1].n
  ];

  glowPath(
    g,
    seamPoints,
    i => seamNormals[i],
    lineOptions('lower continuous seam', 0.045, {
      off: 0.029
    })
  );

  // Stepped traces connected to the masonry seams.
  for (const k of VISIBLE) {
    const f = lower[k];

    faceCircuit(
      f,
      [
        [-0.53, -0.124],
        [-0.345, -0.124],
        [-0.275, -0.054],
        [-0.275, 0.071]
      ],
      'lower left step ' + k,
      0.041
    );

    faceCircuit(
      f,
      [
        [0.275, 0.071],
        [0.275, -0.054],
        [0.345, -0.124],
        [0.53, -0.124]
      ],
      'lower right step ' + k,
      0.041
    );

    faceCircuit(
      f,
      [
        [0, 0.071],
        [0, -0.161]
      ],
      'lower centre drop ' + k,
      0.043
    );
  }

  // v4: vertical dark terrace walls and roof.
  hex(1.125, 1.125, 0.531, 0.565, deep, deep);

  glowPath(
    g,
    [5, 0, 1, 2].map(k => corner(1.052, 0.568, k)),
    up,
    lineOptions('terrace rim', 0.037, {
      off: 0.003,
      d: 0.009
    })
  );

  // Upper tier with a restrained circuit pattern.
  const upperHalf = (upperTop - upperBottom) / 2;

  const upper = stoneTier(
    upperR,
    upperBottom,
    upperTop,
    2,
    [-upperHalf, upperHalf],
    1.02
  );

  for (const k of VISIBLE) {
    const f = upper[k];

    const path = k === 0
      ? [
          [-0.305, 0.028],
          [-0.226, 0.028],
          [-0.159, -0.039],
          [0.159, -0.039],
          [0.226, 0.028],
          [0.305, 0.028]
        ]
      : [
          [-0.306, -0.012],
          [0.306, -0.012]
        ];

    faceCircuit(
      f,
      path,
      'upper inset ' + k,
      0.039,
      { off: 0.026 }
    );

    faceCircuit(
      f,
      [
        [0, k === 0 ? -0.039 : -0.012],
        [0, 0.084]
      ],
      'upper riser ' + k,
      0.035,
      { off: 0.026 }
    );
  }

  // v4: vertical dark crown walls surrounding the energy well.
  hex(0.805, 0.805, 0.765, 0.814, deep, deep);
  hex(0.677, 0.653, 0.814, 0.834, deep, well);

  glowPoly(
    g,
    hexPoints(0.613, 0.835),
    up,
    lineOptions('well boundary', 0.034, {
      off: 0.003,
      d: 0.009,
      fringe: 1.1
    })
  );

  // v4: open dark socket with its original luminous outline.
  glowPoly(
    g,
    hexPoints(0.335, 0.851),
    up,
    lineOptions('core socket', 0.032, {
      off: 0.002,
      d: 0.008,
      fringe: 1.08
    })
  );

  // Six slender pylons seated directly on the terrace.
  // Retain the original tip elevations and front/back hierarchy.
  for (let k = 0; k < 6; k++) {
    const c = corner(0.985, 0, k);
    const front = c.z > 0.3;
    const back = c.z < -0.3;

    const shaftBottom = 0.565;
    const shaftTop = front ? 0.995 : back ? 1.245 : 1.155;
    const shaftHeight = shaftTop - shaftBottom;

    const shaftTopRadius = 0.075;
    const shaftBottomRadius = 0.10;

    const capHeight = 0.073;
    const capTop = shaftTop + capHeight;

    const tipColor = front ? PINK : ICE;
    const tipLine = front ? pinkLine : cyanLine;

    const shaft = add(
      boxUV(
        new THREE.CylinderGeometry(
          shaftTopRadius,
          shaftBottomRadius,
          shaftHeight,
          4
        ),
        2
      ),
      [side, top, deep],
      vec(c.x, (shaftBottom + shaftTop) / 2, c.z),
      Math.PI / 4
    );

    shaft.userData.part = 'pylon';

    const cap = add(
      chiselBox(0.20, capHeight, 0.20, r, 1, 1, 0.38),
      boxMats(deep, deep, deep),
      vec(c.x, shaftTop + capHeight / 2, c.z)
    );

    cap.userData.part = 'pylon cap';

    // Follow the narrower shaft's actual front face.
    if (!back) {
      const zBottom = c.z + shaftBottomRadius * Math.SQRT1_2;
      const zTop = c.z + shaftTopRadius * Math.SQRT1_2;
      const slope = (zBottom - zTop) / shaftHeight;
      const normal = vec(0, slope, 1).normalize();

      glowPath(
        g,
        [
          vec(
            c.x,
            shaftBottom + 0.028,
            zBottom - slope * 0.028
          ),
          vec(
            c.x,
            shaftTop - 0.021,
            zTop + slope * 0.021
          )
        ],
        normal,
        lineOptions('pylon inlay ' + k, 0.036, {
          mat: tipLine,
          off: 0.004,
          d: 0.009,
          groove: 0.3,
          grooveMat: groove
        })
      );
    }

    const tipY = capTop + 0.085;

    const tip = add(
      bipyramid(4, 0.07, 0.135, 0.086, 0.008, Math.PI / 4),
      mat.crystal(tipColor, 0.72, 0.84, 1.0, 0.36, 0.55),
      vec(c.x, tipY, c.z)
    );

    markGlow(tip, 'tip');
    tip.renderOrder = 3;

    glowCore(
      g,
      [c.x, tipY, c.z],
      [
        [0.147, front ? PINK : CYAN, 0.13],
        [0.068, '#ffffff', 0.34]
      ],
      'tipcore',
      0.105
    );
  }

  // Horizontal orbit mounted above the recessed well.
  const orbit = add(
    new THREE.TorusGeometry(orbitRadius, 0.024, 5, 48),
    pinkLine,
    vec(0, orbitY, 0)
  );

  orbit.rotation.x = Math.PI / 2;
  markGlow(orbit, 'orbit');

  // Original four-layer core light.
  glowCore(
    g,
    [0, coreY, 0],
    [
      [0.415, CYAN, 0.105],
      [0.258, '#86f7ff', 0.13],
      [0.155, '#d7fdff', 0.20],
      [0.088, '#ffffff', 0.30]
    ],
    'corelight',
    0.325
  );

  // Keep animated geometry outside the static merge.
  const paths = g.userData.paths || [];
  mergeByMaterial(g);

  // Ice-white shell around the white-hot centre.
  const diamond = new THREE.Mesh(
    bipyramid(6, 0.21, 0.327, 0.302, 0.026, HALF_STEP),
    mat.crystal('#c8faff', 0.43, 0.70, 1.0, 0.31, 0.58)
  );

  diamond.position.set(0, coreY, 0);
  diamond.renderOrder = 3;
  markGlow(diamond, 'core');
  g.add(diamond);

  const beadMaterial = mat.crystal(
    '#ffb6e4',
    0.88,
    0.91,
    1.0,
    0.3,
    0.5
  );

  const beadGeometry = new THREE.OctahedronGeometry(0.07);
  const beads = [];

  for (let i = 0; i < 3; i++) {
    const bead = new THREE.Mesh(beadGeometry, beadMaterial);
    bead.renderOrder = 4;
    markGlow(bead, 'bead');
    beads.push(bead);
    g.add(bead);
  }

  const setFrame = (k, raw) => {
    const frame = ((k % 8) + 8) % 8;
    const phase = frame / 8;

    diamond.rotation.y = phase * STEP;

    for (let i = 0; i < beads.length; i++) {
      const a = i * TAU / 3 + phase * TAU / 3;

      beads[i].position.set(
        Math.sin(a) * orbitRadius,
        orbitY,
        Math.cos(a) * orbitRadius
      );
    }

    g.updateMatrixWorld(true);
  };

  g.userData = {
    setFrame,
    anchors: {
      base: [0, 0, 0],
      core: [0, coreY, 0],
      top: [0, coreY + 0.34, 0],
      orbit: [0, orbitY, 0]
    },
    paths,
    color: CYAN
  };

  setFrame(o.frame ?? 0);

  return g;
}