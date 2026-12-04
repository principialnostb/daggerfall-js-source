import { groundcoverGeometry, groundcoverSurfaces } from '../render/villageGroundcover.js';
import { MeshBench, prism } from './ships/galleonMesh.js';
import { addGardenLeaf, gardenVesselSkin } from './approvedGardenProps.js';
import { paintFamily } from './paintFamily.js';
import { gardenCropAtlas, fitGardenCrop } from './gardenCropAtlas.js';

const GREEN = 201, SEED = 210, DRY_LEAF = 216, GREEN_SEED = 218;
const DRY_ATLAS = 220, GREEN_ATLAS = 221;
const pigmentInfo = new Map([
  [SEED, [10, [200, 161, 82]]],
  [DRY_LEAF, [2, [148, 127, 71]]],
  [GREEN_SEED, [10, [147, 155, 74]]],
]);
const drySlots = [GREEN, SEED, DRY_LEAF], greenSlots = [GREEN, GREEN_SEED];
export const isGardenCereal = (archive, record) => archive === 301 && (record === 19 || record === 21);

export function cerealSkin(record) {
  if (record === GREEN) return gardenVesselSkin(record);
  const [tile, target] = pigmentInfo.get(record);
  const { width, height, rgba } = groundcoverSurfaces()[tile];
  const colors = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const luminance = (rgba[i] + rgba[i + 1] + rgba[i + 2]) / 3;
    const gain = .63 + luminance / 255 * .65 + Math.sin(i * 1.13) * .049;
    colors.set([...target.map(c => c * gain), 255], i);
  }
  return { width, height, colors };
}

export const cerealPaints = paintFamily([
  [DRY_ATLAS, () => gardenCropAtlas(drySlots, cerealSkin)],
  [GREEN_ATLAS, () => gardenCropAtlas(greenSlots, cerealSkin)],
]);

// Reuse the compact Helbenar seed stems and broadleaf meshes, including normals.
export function fromMeadow(bench, form, size, offset, yaw, pigment, lod = 1) {
  const source = groundcoverGeometry(form, lod);
  const [sx, sy, sz] = size, ca = Math.cos(yaw), sa = Math.sin(yaw);
  const vertex = i => {
    const x = source[i + 3] * sx, z = source[i + 5] * sz;
    return [offset[0] + x * ca - z * sa, offset[1] + source[i + 4] * sy, offset[2] + x * sa + z * ca];
  };
  const normal = i => {
    const x = source[i + 6] / sx, z = source[i + 8] / sz;
    return [x * ca - z * sa, source[i + 7] / sy, x * sa + z * ca];
  };
  const uv = i => [source[i], source[i + 1]];
  for (let i = 0; i < source.length; i += 27) {
    const a = i, b = i + 9, c = i + 18, n = normal(a), slot = pigment(source[i + 2] - 31);
    bench.tri(slot, vertex(a), vertex(b), vertex(c), uv(a), uv(b), uv(c), n, [n, normal(b), normal(c)]);
  }
}

function blade(bench, slot, pos, a, reach, rise, droop, width, segments) {
  addGardenLeaf(bench, slot, pos, a, reach, rise, droop, width, .015 * Math.sin(a * 2.3), segments);
}

function stalk(bench, start, end, size, slot = GREEN) {
  prism(bench, slot, start, end, size, size * .63, 6, { smooth: true, caps: [false, false] });
}

function grainEar(bench, base, angle, length, radius, slot, compact) {
  const [x,y,z] = base, ca = Math.cos(angle), sa = Math.sin(angle);
  const point = (r,t) => [x + ca * (r + t * .045), y + length * t, z + sa * (r + t * .045)];
  stalk(bench, point(0,0), point(0,1.14), .008, slot);
  for (let level = 0; level < 4; level++) {
    const t = level * .205 + .10;
    const reach = radius * (1.01 - level * .103);
    const n = level % 2 ? [-sa, 0, ca] : [ca, 0, sa];
    for (const sign of [-1,1]) {
      const origin = point(0,t), next = point(0,t+.21);
      const shoulder = [next[0] + n[0] * reach * sign, next[1], next[2] + n[2] * reach * sign];
      prism(bench, slot, origin, shoulder, reach * .51, reach * .055, compact ? 4 : 5, { caps: [false, false], smooth: true });
    }
  }
}

export function cerealMesh(archive, green = false, compact = false) {
  const bench = new MeshBench(archive);
  const leafSegments = compact ? 5 : 9;
  const tufts = green ? [[-.112,.036,1], [.092,-.088,.94], [.038,.09,.84]]
    : [[-.123,.036,.89], [.097,-.074,.96], [.052,.104,.83]];
  for (const [i,[x,z,scale]] of tufts.entries()) {
    const seed = green ? GREEN_SEED : SEED;
    const leaf = green ? GREEN : DRY_LEAF;
    const spread = green ? .57 : .69;
    fromMeadow(bench, 10 + (i + Number(green)) % 2, [spread, 1.10 * scale, spread], [x, 0, z], i * 2.39,
      tile => tile === 10 ? seed : leaf, 2);
    for (let j = 0; j < 2; j++) {
      blade(bench, j === 0 && !green ? GREEN : leaf, [x, .11 + .14 * j, z],
        (j * 2.39 + i), green ? .158 : .184, green ? .291 : .218, green ? .083 : .156, green ? .020 : .025, leafSegments);
    }
    const heading = i * 2.39 + (green ? .17 : -.32);
    const shoulder = [x + .066 * Math.cos(heading), .57 * scale, z + .064 * Math.sin(heading)];
    const tip = [shoulder[0] + .033 * Math.cos(heading), .78 * scale, shoulder[2] + .031 * Math.sin(heading)];
    stalk(bench, [x, .006, z], shoulder, .012, leaf);
    stalk(bench, shoulder, tip, .009, leaf);
    grainEar(bench, tip, heading, green ? .19 : .152, green ? .033 : .038, seed, compact);
    blade(bench, leaf, shoulder, heading + 1.91, green ? .19 : .191, .128, .15, .026, leafSegments);
  }
  return bench.finish();
}


// The cell pass uses one material per cereal record. Map its pigments to
// padded atlas tiles while preserving the original field placement and scale.
export function buildGardenCereal(archive, record) {
  const green = record === 21;
  const mesh = cerealMesh(archive, green, true);
  const slots = green ? greenSlots : drySlots;
  return fitGardenCrop(mesh, archive, green ? GREEN_ATLAS : DRY_ATLAS, slots);
}
