import { MeshBuilder } from '../detStandIns.js';
import { nativeFaces, clip, cross, sub, dot, unit } from './stonefallsGeometryMesh.js';
import { STONEFALLS_ARCHIVE, STONEFALLS_MATERIAL as mat } from './stonefallsMaterials.js';

// The upright yard plaster is carried on local stone. Each garden takes one
// finish round its whole perimeter, including the return beside its gate.
const finishes = [mat.limewash, mat['sandstone-ashlar'], mat.chalkwash, mat.fieldstone, mat['earth-render']];
const plinth = mat['moss-plinth'],
  cap = mat['terrace-flags'],
  pierStone = mat['lichen-ashlar'];
const up = [0, 1, 0];

function wallUV(p, normal, record) {
  const u = Math.abs(normal[0]) > Math.abs(normal[2]) ? p[2] : p[0];
  if (record === plinth) return [u / 2.7, p[1] / 2.0]; // Same courses as the house footing it meets.
  if (record === pierStone || record === mat['sandstone-ashlar']) return [u / 2.8, p[1] / 2.4];
  if (record === cap) return [u / 2.5, p[1] / 1.65];
  return [u / 2.75, p[1] / 2.25];
}

function panel(mesh, vertices, outward, record, uv) {
  const normal = unit(
    vertices.reduce(
      (sum, p, i) => {
        const area = cross(sub(p, vertices[0]), sub(vertices[(i + 1) % vertices.length], vertices[0]));
        return sum.map((s, k) => s + area[k]);
      },
      [0, 0, 0],
    ),
  );
  if (dot(normal, normal) < 0.5) return;
  if (dot(normal, outward) < 0) for (let i = 0; i < 3; i++) normal[i] *= -1;
  const texture = [STONEFALLS_ARCHIVE, record];
  const coords = vertices.map((p) => (uv ? uv(p) : wallUV(p, outward, record)));
  for (let i = 1; i < vertices.length - 1; i++) {
    const area = cross(sub(vertices[i], vertices[0]), sub(vertices[i + 1], vertices[0]));
    if (dot(area, area) > 1e-14)
      mesh.tri(texture, vertices[0], vertices[i], vertices[i + 1], normal, coords[0], coords[i], coords[i + 1]);
  }
}

// The head's flags span the thickness of the wall. Their long joints line
// up with the coping courses along the run, including the two mitred halves.
const flagUV = (p) => [p[0] / 2.5, p[2] / 2.5];
const key = (p, y) => [Math.round(p[0] * 1000), Math.round(p[1] * 1000), Math.round(y * 1000)].join('/');

function addGatePier(mesh, node) {
  const {
    p: [x, z],
    y,
    height,
    radius,
  } = node;
  // Where a tall alley meets a lower fence, the stone return stays square
  // up to the coping so the taller side has a seat all the way to its peak.
  const girth = node.fullHeight
    ? [
        [-0.065, radius, plinth],
        [0.31, radius, pierStone],
        [height - 0.13, radius, cap],
        [height, radius, cap],
      ]
    : [
        [-0.065, radius, plinth],
        [0.31, radius, pierStone],
        [height - 0.21, radius, pierStone],
        [height - 0.16, radius - 0.012, cap],
        [height - 0.12, radius + 0.027, cap],
        [height - 0.045, radius + 0.027, cap],
        [height, radius - 0.008, cap],
      ];
  const signs = [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ];
  const rings = girth.map(([h, r]) => signs.map(([a, b]) => [x + a * r, y + h, z + b * r]));
  for (let i = 1; i < rings.length; i++) {
    const material = girth[i - 1][2];
    for (let j = 0; j < 4; j++) {
      const k = (j + 1) % 4,
        a = signs[j],
        b = signs[k];
      panel(
        mesh,
        [rings[i - 1][j], rings[i - 1][k], rings[i][k], rings[i][j]],
        [(a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2],
        material,
      );
    }
  }
  panel(mesh, rings.at(-1), up, cap, flagUV);
}

function dressRun(mesh, run) {
  const {
    segment: { a, b, length },
    y,
    dead,
    finish,
    ends,
    spec,
  } = run;
  const t = [(b[0] - a[0]) / length, (b[1] - a[1]) / length],
    n = [-t[1], t[0]];
  const half = spec.t / 2,
    head = dead ? spec.h : spec.h + spec.copingH;
  const capR = dead ? half : half + spec.coping;
  const bodyR = dead ? half - 0.052 : half;
  const footR = Math.min(capR, bodyR + 0.028);
  const body = dead ? mat.fieldstone : finish;
  const baseHeight = dead ? 0.42 : 0.32;
  const rings = [
    [-0.065, footR, plinth],
    [baseHeight, footR, plinth],
    [baseHeight + 0.035, bodyR, body],
    [head - 0.156, bodyR, cap],
    [head - 0.13, capR, cap],
    [head - 0.047, capR, cap],
    [head, capR - 0.027, cap],
  ];
  function corner(end, offset, h) {
    const node = ends[end],
      dir = end ? [-t[0], -t[1]] : t;
    const neighbor = node.arms.find((arm) => arm.run !== run);
    const trim = node.radius ?? (neighbor ? offset * (n[0] * neighbor.d[0] + n[1] * neighbor.d[1]) : 0);
    return [node.p[0] + offset * n[0] + trim * dir[0], y + h, node.p[1] + offset * n[1] + trim * dir[1]];
  }
  const rows = rings.map(([h, r]) => [corner(0, -r, h), corner(1, -r, h), corner(1, r, h), corner(0, r, h)]);
  for (let i = 1; i < rows.length; i++) {
    const lo = rows[i - 1],
      hi = rows[i],
      record = rings[i - 1][2];
    for (const [j, k, side] of [
      [0, 1, -1],
      [2, 3, 1],
    ]) {
      panel(mesh, [lo[j], lo[k], hi[k], hi[j]], [side * n[0], 0, side * n[1]], record);
    }
    for (const [end, j, k, sign] of [
      [0, 3, 0, -1],
      [1, 1, 2, 1],
    ]) {
      if (ends[end].arms.length === 1 && !ends[end].radius)
        panel(mesh, [lo[j], lo[k], hi[k], hi[j]], [sign * t[0], 0, sign * t[1]], record);
    }
  }
  panel(mesh, rows.at(-1), up, cap, flagUV);
}

export function* stonefallsBoundaryWallSteps(yardRuns, gates, deadRuns, wall, deadWall, breatheEvery) {
  const mesh = new MeshBuilder(),
    nodes = new Map();
  function junction(p, y) {
    const k = key(p, y);
    if (!nodes.has(k)) nodes.set(k, { p, y, arms: [], neighbors: [], gate: false });
    return nodes.get(k);
  }
  for (const {
    segment: { a, b },
    y,
  } of gates) {
    const start = junction(a, y),
      end = junction(b, y);
    start.gate = true;
    end.gate = true;
    start.neighbors.push(end);
    end.neighbors.push(start);
  }
  const runs = [...yardRuns, ...deadRuns];
  for (const run of runs) {
    const {
      segment: { a, b, length },
      y,
    } = run;
    run.spec = run.dead ? deadWall : wall;
    const dir = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    run.ends = [junction(a, y), junction(b, y)];
    for (let i = 0; i < 2; i++) {
      run.ends[i].arms.push({ run, d: i ? dir.map((v) => -v) : dir });
      run.ends[i].neighbors.push(run.ends[1 - i]);
    }
  }
  const seen = new Set();
  for (const start of nodes.values()) {
    if (seen.has(start)) continue;
    const group = [start];
    let anchor = start.p;
    seen.add(start);
    for (const node of group) {
      if (node.p[0] < anchor[0] || (node.p[0] === anchor[0] && node.p[1] < anchor[1])) anchor = node.p;
      for (const next of node.neighbors)
        if (!seen.has(next)) {
          seen.add(next);
          group.push(next);
        }
    }
    const finish = finishes[Math.abs(Math.round(anchor[0] * 73 + anchor[1] * 101)) % finishes.length];
    for (const node of group) for (const arm of node.arms) arm.run.finish = finish;
  }
  for (const node of nodes.values()) {
    const mixed = node.arms.some((arm) => arm.run.dead !== node.arms[0].run.dead);
    if (node.gate || mixed || node.arms.length > 2) {
      node.fullHeight = node.arms.some((a) => a.run.dead);
      node.radius = node.gate ? wall.pillar / 2 - 0.027 : deadWall.t / 2;
      node.height = Math.max(wall.pillarH, ...node.arms.map((a) => (a.run.dead ? deadWall.h : wall.h)));
      addGatePier(mesh, node);
    }
  }
  for (let i = 0; i < runs.length; i++) {
    if (i && i % breatheEvery === 0) yield 'fences';
    dressRun(mesh, runs[i]);
  }
  return mesh.groups.size ? mesh.build() : null;
}

// Exterior pieces made entirely of the two rubble records of TEXTURE.029
// (Desert Fences). The cap of 520 descends towards its off-centre gateway.
// Both the opening and the native steps in the end posts belong to the lot.
const rubbleFences = new Set([517, 518, 520, 21104, 21107]);
export const isStonefallsMasonryFence = (id) => rubbleFences.has(id);

export function stonefallsMasonryFence(id, source, variation = 0) {
  if (!source || !isStonefallsMasonryFence(id)) return null;
  const mesh = new MeshBuilder(),
    faces = [...nativeFaces(source)];
  const walls = [mat.fieldstone, mat['lichen-ashlar'], mat['sandstone-ashlar']];
  const body = walls[variation % walls.length];
  for (const f of faces) {
    const norm = f.normal;
    const shape = f.points.map((p) => p.slice(0, 3));
    if (norm[1] > 0.6) {
      panel(mesh, shape, norm, cap, flagUV);
      continue;
    }
    // At every turn in the top profile split off one planar band below its
    // coping. Work inside the native polygon, including the cut beside each
    // raised post. Add nothing across a gate or the meeting of two modules.
    const axis = Math.abs(norm[0]) > Math.abs(norm[2]) ? 2 : 0;
    const cuts = [...new Set(shape.map((p) => p[axis]))].sort((a, b) => a - b);
    for (let i = 1; i < cuts.length; i++) {
      const lo = cuts[i - 1],
        hi = cuts[i],
        mid = (lo + hi) * 0.5;
      if (hi - lo < 0.001) continue;
      let head,
        highest = -Infinity;
      for (let j = 0; j < shape.length; j++) {
        const a = shape[j],
          b = shape[(j + 1) % shape.length];
        if (a[axis] > mid === b[axis] > mid) continue;
        const yAt = (t) => a[1] + ((b[1] - a[1]) * (t - a[axis])) / (b[axis] - a[axis]);
        if (yAt(mid) > highest) {
          head = yAt;
          highest = yAt(mid);
        }
      }
      if (!head) continue;
      const strip = clip(
        clip(shape, (p) => p[axis] - lo),
        (p) => hi - p[axis],
      );
      const belowLip = (p) => head(p[axis]) - 0.075 - p[1];
      for (const [polygon, record] of [
        [clip(strip, (p) => 0.18 - p[1]), plinth],
        [
          clip(
            clip(strip, (p) => p[1] - 0.18),
            belowLip,
          ),
          f.record === 1 ? pierStone : body,
        ],
        [clip(strip, (p) => -belowLip(p)), cap],
      ])
        if (polygon.length >= 3) panel(mesh, polygon, norm, record);
    }
  }
  return { ...mesh.build(), doors: source.doors };
}
