import { cross, norm, sub } from './ships/galleonMesh.js';
import { blendRgb, image, noiseField, putTexel } from './superDungeon/sdPixelKit.js';
import { paintFamily } from './paintFamily.js';

export const GROUND_SHOVEL = '214:1';
const paintRecords = [242, 243];

const STEEL = 0,
  WOOD = 1;
const cornerSteps = 5,
  flatSteps = 11,
  corners = 4;
const sections = [
  { x: -0.765, wide: 0.145, thick: 0.0026, y: 0.012, cup: 0.008, cut: 0.043 },
  { x: -0.748, wide: 0.163, thick: 0.0033, y: 0.013, cup: 0.01, cut: 0.029 },
  { x: -0.711, wide: 0.169, thick: 0.0041, y: 0.014, cup: 0.013, cut: 0.013 },
  { x: -0.604, wide: 0.169, thick: 0.0046, y: 0.02, cup: 0.017 },
  { x: -0.546, wide: 0.169, thick: 0.0048, y: 0.023, cup: 0.02, rib: 0.003 },
  { x: -0.519, wide: 0.169, thick: 0.0048, y: 0.024, cup: 0.02, rib: 0.014 },
  { x: -0.471, wide: 0.169, thick: 0.0049, y: 0.027, cup: 0.02, rib: 0.023 },
  { x: -0.407, wide: 0.169, thick: 0.0051, y: 0.028, cup: 0.018, rib: 0.028 },
  { x: -0.361, wide: 0.167, thick: 0.0052, y: 0.03, cup: 0.014, rib: 0.031 },
  { x: -0.35, wide: 0.163, thick: 0.0052, y: 0.031, cup: 0.013, rib: 0.031 },
  { x: -0.337, wide: 0.061, thick: 0.013, y: 0.037, cup: 0.004, rib: 0.02 },
  { x: -0.311, wide: 0.03, thick: 0.02, y: 0.044, cup: 0, rib: 0.009 },
  { x: -0.265, wide: 0.0235, thick: 0.022, y: 0.046, cup: 0 },
  { x: -0.201, wide: 0.0235, thick: 0.022, y: 0.046, cup: 0 },
  { x: -0.193, wide: 0.021, thick: 0.021, y: 0.046, cup: 0 },
  { x: 0.731, wide: 0.021, thick: 0.021, y: 0.046, cup: 0 },
  { x: 0.752, wide: 0.02, thick: 0.02, y: 0.046, cup: 0 },
  { x: 0.759, wide: 0.017, thick: 0.017, y: 0.046, cup: 0 },
];
const shoulder = 14;

const radius = 0.26;
const cornerProfiles = Array.from({ length: corners }, (_, corner) => {
  const centre = ((corner + 0.5) * Math.PI) / 2;
  return Array.from({ length: cornerSteps }, (_, i) => {
    const a = ((corner + i / (cornerSteps - 1)) * Math.PI) / 2;
    return [
      Math.sign(Math.cos(centre)) * (1 - radius) + radius * Math.cos(a),
      Math.sign(Math.sin(centre)) * (1 - radius) + radius * Math.sin(a),
    ];
  });
});
const profile = cornerProfiles.flatMap((points, k) => {
  const end = points.at(-1),
    start = cornerProfiles[(k + 1) % corners][0];
  return [
    ...points,
    ...Array.from({ length: flatSteps }, (_, i) => {
      const t = (i + 1) / (flatSteps + 1);
      return end.map((v, axis) => v * (1 - t) + start[axis] * t);
    }),
  ];
});
const perimeter = profile.length;

function perimeterOf({ x, wide, thick, y, cup, cut = 0, rib = 0 }) {
  return profile.map(([u, v]) => {
    const z = wide * v;
    // The short central ridge flows from the handle socket into the blade.
    // It is part of the upper skin of the same mesh.
    const reinforcement = u > 0 ? rib * u * Math.exp(-((z / 0.03) ** 2)) : 0;
    return [x + cut * Math.abs(v) ** 2.4, y + thick * u + cup * v * v + reinforcement, z];
  });
}

export function groundShovelGeometry(archive) {
  const rings = sections.map(perimeterOf),
    vertices = rings.flat();
  const byMaterial = [[], []];
  const addTriangle = (slot, a, b, c) => {
    byMaterial[slot].push(a, b, c);
  };
  for (let k = 0; k < rings.length - 1; k++) {
    const slot = k < shoulder ? STEEL : WOOD;
    for (let i = 0; i < perimeter; i++) {
      const j = (i + 1) % perimeter;
      const a = k * perimeter + i,
        b = (k + 1) * perimeter + i,
        c = (k + 1) * perimeter + j,
        d = k * perimeter + j;
      addTriangle(slot, a, c, b);
      addTriangle(slot, a, d, c);
    }
  }
  const base = (rings.length - 1) * perimeter;
  const left = vertices.length,
    right = left + 1;
  vertices.push([sections[0].x, sections[0].y, 0], [sections.at(-1).x, sections.at(-1).y, 0]);
  for (let i = 0; i < perimeter; i++) {
    const j = (i + 1) % perimeter;
    addTriangle(STEEL, left, j, i);
    addTriangle(WOOD, right, base + i, base + j);
  }
  const normals = vertices.map(() => [0, 0, 0]);
  for (const faces of byMaterial)
    for (let i = 0; i < faces.length; i += 3) {
      const a = faces[i],
        b = faces[i + 1],
        c = faces[i + 2];
      const n = cross(sub(vertices[b], vertices[a]), sub(vertices[c], vertices[a]));
      for (const j of [a, b, c]) for (let axis = 0; axis < 3; axis++) normals[j][axis] += n[axis];
    }
  const indices = [],
    subMeshes = [];
  for (const [slot, faces] of byMaterial.entries()) {
    subMeshes.push({
      textureArchive: archive,
      textureRecord: paintRecords[slot],
      startIndex: indices.length,
      primitiveCount: faces.length / 3,
    });
    indices.push(...faces);
  }
  const min = [0, 1, 2].map((axis) => Math.min(...vertices.map((v) => v[axis]))),
    max = [0, 1, 2].map((axis) => Math.max(...vertices.map((v) => v[axis])));
  // Both materials can share the same index along their flush joint.
  const uvs = vertices.flatMap(([x, y, z]) => [
    0.5 + (z + 0.1 * (y - 0.045)) / 0.364,
    (x - min[0]) / (max[0] - min[0]),
  ]);
  return {
    positions: Float32Array.from(vertices.flat()),
    normals: Float32Array.from(normals.flatMap(norm)),
    uvs: Float32Array.from(uvs),
    indices: Uint32Array.from(indices),
    subMeshes,
    slots: [
      { archive, record: STEEL },
      { archive, record: WOOD },
    ],
    aabb: { center: min.map((v, k) => (v + max[k]) * 0.5), extent: min.map((v, k) => (max[k] - v) * 0.5) },
  };
}

export function groundShovelPaint(slot) {
  const size = 128,
    out = image(size);
  const cloudy = noiseField(93 + slot, 8, size),
    grit = noiseField(218 + slot, 32, size),
    patina = noiseField(712 + slot, 14, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      let c;
      if (slot === WOOD) {
        const grain = Math.sin(x * 0.98 + 0.27 * Math.sin(y * 0.19 + x * 0.36));
        const wear = 0.32 + 0.24 * cloudy(x, y) + 0.18 * grit(x, y) + 0.1 * grain;
        c = blendRgb([60, 43, 27], [142, 104, 64], wear);
      } else {
        const tone = 0.25 + 0.31 * cloudy(x, y) + 0.21 * grit(x, y) + 0.08 * Math.sin(y * 0.43 + x * 0.13);
        const oxidation = Math.max(0, (patina(x, y) - 0.48) * 0.62);
        const edgeWear = Math.max(0, (y / size - 0.95) * 5.5);
        const iron = blendRgb([37, 37, 35], [96, 91, 77], tone + edgeWear);
        c = blendRgb(iron, [102, 73, 54], oxidation);
      }
      putTexel(out, x, y, c);
    }
  return out;
}

export const groundShovelPaints = paintFamily(
  paintRecords.map((record, slot) => [record, () => groundShovelPaint(slot)]),
);

export function buildGroundShovel(archive) {
  const mesh = groundShovelGeometry(archive),
    { center, extent } = mesh.aabb;
  const length = 2 * extent[0],
    base = center[1] - extent[1];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    mesh.positions[i] = (mesh.positions[i] - center[0]) / length;
    mesh.positions[i + 1] = (mesh.positions[i + 1] - base) / length;
    mesh.positions[i + 2] /= length;
  }
  mesh.aabb = { center: [0, extent[1] / length, center[2] / length], extent: extent.map((v) => v / length) };
  return mesh;
}
