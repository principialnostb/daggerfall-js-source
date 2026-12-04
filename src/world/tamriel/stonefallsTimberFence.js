import { localAabb } from '../../render/frustum.js';
import { StonefallsMesh } from './stonefallsGeometryMesh.js';
import { STONEFALLS_MATERIAL } from './stonefallsMaterials.js';

const oak = STONEFALLS_MATERIAL['fence-oak'];
const cut = STONEFALLS_MATERIAL['fence-endgrain'];
const UP = [0, 1, 0];
const DOWN = [0, -1, 0];
const fract = (x) => x - Math.floor(x);

export const isStonefallsTimberFence = (id) => (id >= 41200 && id <= 41208) || id === 41901;

// An axe-dressed rectangle in cross section. The unequal arrises leave a
// broad cut face to read in the street light.
function section(a, b, c, d, bevel) {
  return [
    [a + bevel, b],
    [c - bevel, b],
    [c, b + bevel],
    [c, d - bevel],
    [c - bevel, d],
    [a + bevel, d],
    [a, d - bevel],
    [a, b + bevel],
  ];
}

function hewnTimber(mesh, rings, axis, seed) {
  const across = axis === 1 ? 2 : 1;
  const centre = (ring, k) => ring.reduce((s, p) => s + p[k], 0) / ring.length;
  const cx = centre(rings[0], 0),
    cy = centre(rings[0], across);
  const u = fract(seed * 0.618),
    v = fract(seed * 0.347);
  let distance = 0;
  for (let i = 0; i < rings[0].length; i++) {
    const j = (i + 1) % rings[0].length;
    const a = rings[0][i],
      b = rings[0][j];
    const width = Math.hypot(b[0] - a[0], b[across] - a[across]);
    const outward = [0, 0, 0];
    outward[0] = (a[0] + b[0]) / 2 - cx;
    outward[across] = (a[across] + b[across]) / 2 - cy;
    for (let r = 1; r < rings.length; r++) {
      mesh.face(
        [rings[r - 1][i], rings[r - 1][j], rings[r][j], rings[r][i]],
        outward,
        (p, index) => [u + p[axis] / 2.4, v + (distance + (index === 1 || index === 2 ? width : 0)) / 0.9],
        oak,
      );
    }
    distance += width;
  }
  const uvEnd = (p) => [0.43 + u * 0.14 + (p[0] - cx) / 0.4, 0.44 + v * 0.12 + (p[across] - cy) / 0.4];
  const tip = [0, 0, 0];
  tip[axis] = 1;
  mesh.face(rings.at(-1), tip, uvEnd, cut);
  mesh.face(
    rings[0],
    tip.map((x) => -x),
    uvEnd,
    cut,
  );
}

// A slightly proud, faceted end of the wooden pin driven through the joint.
function drawbore(mesh, x, y, z, seed) {
  const head = [x, y, z],
    radius = 0.019;
  const vertex = (i) => [x - 0.008, y + radius * Math.cos((i * Math.PI) / 3), z + radius * Math.sin((i * Math.PI) / 3)];
  const uv = (p) => [0.5 + (p[1] - y) / 0.4 + seed * 0.021, 0.47 + (p[2] - z) / 0.4];
  for (let i = 0; i < 6; i++) mesh.face([head, vertex(i), vertex(i + 1)], [1, 0, 0], uv, cut);
}

function hewnPost(mesh, box, pins, seed) {
  const [x0, foot, z0, x1, crown, z1] = box;
  const w = x1 - x0,
    d = z1 - z0;
  const outer = pins.length ? x1 - 0.008 : x1;
  const low = section(x0, z0, outer, z1, 0.022),
    top = section(x0 + 0.027, z0 + 0.026, outer - 0.023, z1 - 0.027, 0.018);
  // The head is a sloping cut made in the post itself. The bevel and the
  // tool-cut top sit within its ARCH3D bounds on all three axes.
  const fall = (x) => ((x - (x0 + 0.027)) / w) * 0.036;
  hewnTimber(
    mesh,
    [
      low.map(([x, z]) => [x, foot, z]),
      low.map(([x, z]) => [x, crown - 0.08 - fall(x), z]),
      top.map(([x, z]) => [x, crown - fall(x), z]),
    ],
    1,
    seed,
  );
  for (const [i, y] of pins.entries()) drawbore(mesh, x1, y, z0 + d * (i ? 0.48 : 0.52), (i + seed) % 7);
}

function rail(mesh, box, seed) {
  const [x0, y0, z0, x1, y1, z1] = box,
    w = x1 - x0,
    h = y1 - y0;
  // A split rail has a deep fair face, two axe facets at its wane and a
  // narrow underside. Both ends are closed for the terminal bays at gates.
  const cross = [
    [x0 + 0.18 * w, y0],
    [x1, y0],
    [x1, y1],
    [x0 + 0.26 * w, y1 - 0.04 * h],
    [x0, y1 - 0.31 * h],
    [x0, y0 + 0.29 * h],
  ];
  hewnTimber(
    mesh,
    [z0, z1].map((z) => cross.map(([x, y]) => [x, y, z])),
    2,
    seed,
  );
}

function boardScreen(mesh, box, seed, capped = false) {
  const [outside, bottom, near, back, top, far] = box;
  const x = outside + (capped ? 0.012 : 0),
    inner = x + 0.059;
  const count = Math.max(1, Math.round((far - near) / 0.24)),
    width = (far - near) / count;
  const height = (i) => (capped ? top - 0.053 : top - 0.016 * fract((seed + i) * 0.619));
  // Overlapping feather edges give each board one ridge and a shallow
  // reveal. The two sides of the fence meet at every board joint.
  for (let i = 0; i < count; i++) {
    const lo = near + i * width,
      hi = near + (i + 1) * width;
    const u = fract((seed + i) * 0.585),
      v = fract((seed + i) * 0.435);
    const a = height(i),
      b = height(i + 1),
      bevel = 0.008 / width;
    const front = [
      [x + 0.007, bottom, lo],
      [x, bottom, hi - 0.008],
      [x + 0.007, bottom, hi],
    ];
    const crest = [
      [x + 0.007, a, lo],
      [x, b + (a - b) * bevel, hi - 0.008],
      [x + 0.007, b, hi],
    ];
    const left = [inner, a, lo],
      right = [inner, b, hi],
      baseL = [inner, bottom, lo],
      baseR = [inner, bottom, hi];
    const uv = (p) => [u + p[1] / 2.4, v + (p[2] - lo) / 0.9];
    const end = (p) => [0.5 + (p[0] - x - 0.03) / 0.4, 0.48 + (p[2] - lo - width / 2) / 0.4];
    for (let j = 0; j < 2; j++) {
      mesh.face([front[j], front[j + 1], crest[j + 1], crest[j]], [-1, 0, 0], uv, oak);
    }
    mesh.face([baseL, baseR, right, left], [1, 0, 0], uv, oak);
    if (!capped) mesh.face([left, right, crest[2], crest[1], crest[0]], UP, end, cut);
    if (i === 0 || i === count - 1) {
      const first = i === 0,
        k = first ? 0 : 2;
      mesh.face(
        [front[k], first ? baseL : baseR, first ? left : right, crest[k]],
        [0, 0, first ? -1 : 1],
        (p) => [u + p[1] / 2.4, v + (p[0] - x) / 0.9],
        oak,
      );
    }
  }
  mesh.face(
    [
      [x, bottom, near],
      [inner, bottom, near],
      [inner, bottom, far],
      [x, bottom, far],
    ],
    DOWN,
    (p) => [(p[0] - x) / 0.4 + 0.42, p[2] / 0.4],
    cut,
  );
  const levels = [0.24, 0.76].map((t) => bottom + t * (top - bottom));
  // The ledges tying the boards together show only on the yard side. Water
  // sheds off the bevel of the capping plank on the stockade runs 41200–2.
  for (const [i, y] of levels.entries())
    rail(mesh, [inner - 0.006, y - 0.063, near, back, y + 0.063, far], seed + 12 + i);
  if (capped) rail(mesh, [outside, top - 0.073, near, back, top, far], seed + 24);
  return levels;
}

/** Dress an RMB fence in its own local frame. Both a native mesh and the
 * general weathered finish retain ARCH3D's separation at x=.005: the boards
 * and rails lie on the low side and the post's vertices on the high side.
 * The caller continues to use the source solid for walking and sight. */
export function stonefallsTimberFence(id, source, variation = 0) {
  if (!isStonefallsTimberFence(id) || !source?.positions?.length) return null;
  const mesh = new StonefallsMesh(),
    seed = (id % 17) + 7 * (variation & 3);
  if (id === 41901) {
    hewnPost(mesh, localAabb(source.positions), [], seed);
  } else if (id <= 41202) {
    const [x0, y0, z0, x1, y1, z1] = localAabb(source.positions);
    boardScreen(mesh, [-z1, y0, x0, -z0, y1, x1], seed, true);
    // These simple panel runs span local X; the rail and post modules span Z.
    for (const array of [mesh.positions, mesh.normals]) {
      for (let i = 0; i < array.length; i += 3) [array[i], array[i + 2]] = [array[i + 2], -array[i]];
    }
  } else {
    const post = [],
      span = [];
    for (let i = 0; i < source.positions.length; i += 3) {
      const [x, y, z] = source.positions.subarray(i, i + 3);
      (x > 0.005 ? post : span).push(x, y, z);
    }
    if (!post.length || !span.length) return null;
    const postBox = localAabb(post),
      spanBox = localAabb(span);
    const levels = [];
    if (id <= 41205) {
      levels.push(...boardScreen(mesh, spanBox, seed));
    } else {
      const mid = (spanBox[1] + spanBox[4]) / 2,
        bottom = [],
        upper = [];
      for (let i = 0; i < span.length; i += 3)
        (span[i + 1] < mid ? bottom : upper).push(span[i], span[i + 1], span[i + 2]);
      if (!bottom.length || !upper.length) return null;
      for (const [i, points] of [bottom, upper].entries()) {
        const box = localAabb(points);
        rail(mesh, box, seed + 7 * i);
        levels.push((box[1] + box[4]) / 2);
      }
    }
    // Mortise the rails into a full post. In ARCH3D the side seen from the
    // yard is only a triangular half-post and just clears the rail edge.
    postBox[0] = spanBox[0] + (id <= 41205 ? 0.04 : 0.058);
    hewnPost(mesh, postBox, levels, seed + 4);
  }
  return mesh.finish(source);
}
