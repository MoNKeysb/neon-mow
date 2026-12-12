// 冰块格 v1. Chamfered translucent ice over a dark frozen core.
// Double cyan-white top rim, four fixed frost cracks and faint front edges.
// Shared geometry for normal and red danger cells.
import { THREE, mat, glowPath, glowPoly } from '../src/render3d/style-frozen.js';

export const meta = {
  id: 'cell_ice',
  kind: 'cell',
  scene: 'ice',
  name: '冰块格',
  version: 1
};

const DANGER = '#ff285a';

const DEPTH = 0.34;
const GAP = 0.075;
const SIZE = 1 - 2 * GAP;
const HALF = SIZE / 2;
const INSET = 0.075;
const CORE_TOP = -0.05;
const BEVEL = 0.032;
const BEVEL_DEPTH = 0.035;

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// Fixed branching frost pattern shared by every board cell.
const CRACK = [
  [
    [-0.34, -0.18],
    [-0.12, -0.04],
    [0.02, -0.22],
    [0.20, -0.30]
  ],
  [
    [-0.12, -0.04],
    [0.06, 0.16],
    [0.30, 0.24]
  ],
  [
    [0.06, 0.16],
    [-0.14, 0.30]
  ],
  [
    [0.02, -0.22],
    [0.26, -0.06]
  ]
];

function square(half, y) {
  return [
    V3(-half, y, -half),
    V3(half, y, -half),
    V3(half, y, half),
    V3(-half, y, half)
  ];
}

// A single continuous shell with a shallow four-sided bevel.
// Three horizontal vertex levels form the top, shoulder and bottom.
function iceShellGeometry() {
  const geometry = new THREE.BoxGeometry(
    SIZE,
    DEPTH,
    SIZE,
    1,
    2,
    1
  );

  const position = geometry.attributes.position;
  const topScale = (HALF - BEVEL) / HALF;

  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);

    if (y > DEPTH * 0.25) {
      position.setXYZ(
        i,
        x * topScale,
        0,
        z * topScale
      );
    } else if (y < -DEPTH * 0.25) {
      position.setXYZ(i, x, -DEPTH, z);
    } else {
      position.setXYZ(i, x, -BEVEL_DEPTH, z);
    }
  }

  position.needsUpdate = true;
  geometry.computeVertexNormals();

  return geometry;
}

export function build(o = {}) {
  const g = new THREE.Group();
  const danger = !!o.danger;

  const up = V3(0, 1, 0);
  const front = V3(0, 0, 1);

  const coreSize = SIZE - 2 * INSET;
  const coreHeight = DEPTH + CORE_TOP - 0.012;

  // Faint ice shell with restrained reflections.
  const shell = danger
    ? mat.crystal('#ff5a80', 0.18, 0.34, 0.9, 0.6, 0.35)
    : mat.crystal('#6cc0ec', 0.07, 0.26, 0.6, 0.6, 0.35);

  // Matte interior preserves contrast for range highlights.
  const core = danger
    ? mat.gold('#3c0a1a', 0.6, 0.12, 0.1, 0.3)
    : mat.gold('#0d2c44', 0.55, 0.03, 0.1, 0.55);

  const frost = danger
    ? mat.line('#ffb4c4', 0.40, 0.3, 0.55)
    : mat.line('#c4f0ff', 0.26, 0.3, 0.5);

  const rim = danger
    ? mat.line(DANGER, 1.08, 0.4, 0.95)
    : mat.line('#9befff', 0.87, 0.42, 0.95);

  const innerBand = danger
    ? mat.line(DANGER, 0.56, 0.32, 0.6)
    : mat.line('#c8faff', 0.48, 0.38, 0.55);

  const edge = danger
    ? mat.line(DANGER, 0.70, 0.35, 0.85)
    : mat.line('#8fe2ff', 0.40, 0.35, 0.65);

  // Dark opaque centre beneath the translucent surface.
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(coreSize, coreHeight, coreSize),
    core
  );

  body.position.set(
    0,
    CORE_TOP - coreHeight / 2,
    0
  );

  body.userData.part = 'ice body';
  g.add(body);

  // Four fine frost fractures embedded beneath the shell.
  const crackScale = coreSize * 0.98;

  for (let i = 0; i < CRACK.length; i++) {
    const points = CRACK[i].map(([x, z]) =>
      V3(
        x * crackScale,
        CORE_TOP + 0.002,
        z * crackScale
      )
    );

    glowPath(
      g,
      points,
      up,
      {
        name: 'frost crack ' + i,
        part: 'frost',
        w: i < 2 ? 0.008 : 0.0065,
        d: 0.002,
        mat: frost,
        fringe: 0.6
      }
    );
  }

  // Soft interior danger illumination.
  if (danger) {
    const inner = new THREE.Mesh(
      new THREE.PlaneGeometry(SIZE * 0.95, SIZE * 0.95),
      mat.core(DANGER, 0.48)
    );

    inner.rotation.x = -Math.PI / 2;
    inner.position.set(0, CORE_TOP + 0.006, 0);
    inner.renderOrder = 10;
    inner.userData.glow = true;
    inner.userData.part = 'inner';

    g.add(inner);
  }

  // Continuous chamfered ice shell.
  const ice = new THREE.Mesh(
    iceShellGeometry(),
    shell
  );

  ice.userData.part = 'ice shell';
  g.add(ice);

  // Bright square rim along the top of the bevel.
  const rimHalf = HALF - BEVEL - 0.009;

  glowPoly(
    g,
    square(rimHalf, 0.002),
    up,
    {
      name: 'ice top rim',
      part: 'rim',
      w: danger ? 0.020 : 0.018,
      d: 0.003,
      mat: rim,
      fringe: danger ? 1.3 : 1.1
    }
  );

  // Narrow secondary reflection just inside the main rim.
  glowPoly(
    g,
    square(rimHalf - 0.026, 0.001),
    up,
    {
      name: 'ice inner reflection',
      part: 'inner band',
      w: 0.008,
      d: 0.002,
      mat: innerBand,
      fringe: 0
    }
  );

  // Faint vertical glints on the two visible front corners.
  const edgeX = HALF - 0.006;
  const edgeZ = HALF + 0.001;
  const edgeTop = -BEVEL_DEPTH - 0.004;
  const edgeBottom = -DEPTH + 0.012;

  for (const x of [-edgeX, edgeX]) {
    glowPath(
      g,
      [
        V3(x, edgeTop, edgeZ),
        V3(x, edgeBottom, edgeZ)
      ],
      front,
      {
        name: x < 0 ? 'front left edge' : 'front right edge',
        part: 'front edge',
        w: 0.011,
        d: 0.002,
        mat: edge,
        fringe: 0.8
      }
    );
  }

  // Subtle bottom line completes the front face.
  glowPath(
    g,
    [
      V3(-edgeX, edgeBottom, edgeZ),
      V3(edgeX, edgeBottom, edgeZ)
    ],
    front,
    {
      name: 'front bottom edge',
      part: 'front edge',
      w: 0.010,
      d: 0.002,
      mat: edge,
      fringe: 0.8
    }
  );

  g.userData = {
    anchors: {
      base: [0, 0, 0]
    }
  };

  return g;
}
