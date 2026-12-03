import { groundcoverSurfaces } from '../render/villageGroundcover.js';
import { MeshBench, prism, scl } from './ships/galleonMesh.js';
import { addGardenLeaf, gardenVesselSkin } from './approvedGardenProps.js';
import { gardenCropAtlas, fitGardenCrop } from './gardenCropAtlas.js';
import { paintFamily } from './paintFamily.js';

const GREEN = 201, LIGHT_GREEN = 202, GOLD = 211, DARK = 212, BUD = 214;
const SUNFLOWER_ATLAS = 222, VINE_ATLAS = 223;
const tau = Math.PI * 2;
const sunSlots = [GREEN, LIGHT_GREEN, GOLD, DARK];
const vineSlots = [GREEN, LIGHT_GREEN, BUD];
const pigmentInfo = new Map([
  [GOLD, [11, [232, 173, 53]]], [DARK, [10, [104, 71, 41]]], [BUD, [9, [179, 125, 163]]],
]);

export function climbingCropSkin(record) {
  if (record === GREEN || record === LIGHT_GREEN) return gardenVesselSkin(record);
  const [tile, target] = pigmentInfo.get(record);
  const { width, height, rgba } = groundcoverSurfaces()[tile];
  const colors = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const luminance = (rgba[i] + rgba[i + 1] + rgba[i + 2]) / 3;
    let gain = .63 + luminance / 255 * .65 + Math.sin(i * 1.13) * .049;
    if (record === DARK) {
      const u = (i / 4 % width) / (width - 1) - .5, v = Math.floor(i / 4 / width) / (height - 1) - .5;
      const angle = Math.atan2(v, u), r = Math.hypot(u, v);
      const seeds = Math.sin(r * 123 + angle * 9) * Math.sin(r * 91 - angle * 13);
      gain += seeds * .15 + .21 * Math.max(0, 1 - Math.abs(r - .42) * 13);
    }
    colors.set([...target.map(c => c * gain), 255], i);
  }
  return { width, height, colors };
}

export const floweringCropPaints = paintFamily([
  [SUNFLOWER_ATLAS, () => gardenCropAtlas(sunSlots, climbingCropSkin)],
  [VINE_ATLAS, () => gardenCropAtlas(vineSlots, climbingCropSkin)],
]);

function blade(bench, slot, pos, a, reach, rise, droop, width, segments = 9) {
  addGardenLeaf(bench, slot, pos, a, reach, rise, droop, width, .015 * Math.sin(a * 2.3), segments);
}

function stalk(bench, start, end, size, slot = GREEN) {
  prism(bench, slot, start, end, size, size * .63, 6, { smooth: true, caps: [false, false] });
}

function sunflowerHead(bench, [x, y, z], size, yaw, compact) {
  const cx = Math.cos(yaw), cz = Math.sin(yaw), normal = [cz * .91, .39, cx * .91];
  const point = (angle, distance, depth) => {
    const across = Math.cos(angle) * size * distance, up = Math.sin(angle) * size * distance;
    return [x + cx * across + cz * (depth - up * .36), y + up * .93 + depth * .34,
      z - cz * across + cx * (depth - up * .36)];
  };
  const root = point(0, 0, 0), heart = point(0, 0, size * .20);
  const rays = compact ? 13 : 15, span = tau / rays;
  const discUv = angle => [.5 + .47 * Math.cos(angle), .5 + .47 * Math.sin(angle)];
  for (let i = 0; i < rays; i++) {
    const a = i * span;
    const end = 1.11 + .045 * Math.sin(i * 3.17);
    const left = point(a - span * .46, .74, -.004), right = point(a + span * .46, .78, -.012);
    const lipLeft = point(a - span * .31, end * .96, -.025), lipRight = point(a + span * .29, end, -.035);
    const inner = point(a, .48, .010), ridge = point(a, .82, .020);
    for (const n of [normal, scl(normal, -1)]) {
      bench.quad(GOLD, inner, left, lipLeft, ridge, [[.5, 0], [0, .58], [.23, 1], [.5, .65]], n);
      bench.quad(GOLD, inner, ridge, lipRight, right, [[.5, 0], [.5, .65], [.77, 1], [1, .61]], n);
      bench.tri(GOLD, ridge, lipLeft, lipRight, [.5, .65], [.23, 1], [.77, 1], n);
    }
    const start = a - span / 2, endAngle = a + span / 2;
    const l = point(start, .55, .013), r = point(endAngle, .55, .013);
    bench.tri(DARK, heart, l, r, [.5, .5], discUv(start), discUv(endAngle), normal);
    bench.tri(GREEN, root, l, r, [.5, .5], discUv(start), discUv(endAngle), scl(normal, -1));
    const sepal = point(a, .63, -.027);
    bench.tri(GREEN, root, l, sepal, [.5,.0], [0,.5], [.5,1], scl(normal,-1));
    bench.tri(GREEN, root, sepal, r, [.5,.0], [.5,1], [1,.5], scl(normal,-1));
  }
}

export function sunflowerMesh(archive, paired = false, compact = false) {
  const bench = new MeshBench(archive);
  const segments = compact ? 4 : 6;
  const tips = paired ? [[-.11,.847,.015,.218,.14], [.171,.932,.073,.150,-.56], [.227,.552,-.091,.089,-.87]]
    : [[.105,.919,.046,.218,-.28], [-.208,.687,-.072,.141,.46], [.239,.54,-.093,.096,-.88]];
  for (const [i,[x,y,z,r,angle]] of tips.entries()) {
    const base = [x * .26, .008, z * .29], mid = [x * .59, y * .50, z * .90], tip = [x,y,z];
    stalk(bench, base, mid, .024 - i * .003);
    stalk(bench, mid, tip, .017 - i * .003);
    blade(bench, GREEN, mid, i * 2.4 + 2.4, .265, .126, .135, .089, segments);
    blade(bench, LIGHT_GREEN, [x * .46,y * .38,z * .68], i * 2.4 - .11, .234, .108, .158, .078, segments);
    if (i === 0) blade(bench, GREEN, [x * .22,y * .22,z * .42], paired ? .95 : 1.83, .285, .129, .151, .099, segments);
    sunflowerHead(bench, tip, r, angle + Math.PI, compact);
  }
  return bench.finish();
}

export function vineMesh(archive, broad = false, compact = false) {
  const bench = new MeshBench(archive), top = broad ? .88 : .97;
  const centre = t => [.047 * Math.sin(t * 8.19) - .023 * t, .016 + top * t, .044 * Math.sin(t * 6.29 + .3)];
  for (let i = 0; i < 6; i++) stalk(bench, centre(i / 6), centre((i + 1) / 6), (broad ? .020 : .013) * (1 - i * .111));
  const nodes = broad ? 11 : 10;
  for (let i = 0; i < nodes; i++) {
    const t = (.51 + i) / nodes, yaw = i * 2.399963 + (broad ? .9 : .2);
    const base = centre(t), r = (broad ? .295 : .186) * (1 - .66 * t) + .032;
    const joint = [base[0] + Math.cos(yaw) * r * .40, base[1] + .043, base[2] + Math.sin(yaw) * r * .40];
    stalk(bench, base, joint, .008 - .004 * t);
    for (let j = -1; j <= 1; j++) {
      const tint = (i + j + 4) % (broad ? 3 : 4) ? GREEN : LIGHT_GREEN;
      blade(bench, tint, joint, yaw + j * 1.16, r * (.91 - Math.abs(j) * .18), .066,
        (broad ? .126 : .084) - .038 * t, (broad ? .060 : .045) - t * .021, compact ? 3 : 5);
    }
    if (!broad && (i % 3 !== 2)) {
      const end = [joint[0] + Math.cos(yaw) * .030, joint[1] - .079, joint[2] + Math.sin(yaw) * .030];
      stalk(bench, joint, end, .0052);
      prism(bench, BUD, end, [end[0], end[1] - .021, end[2]], .017, .011, 5, { caps: [true, true] });
    }
  }
  return bench.finish();
}


export const isFloweringCrop = (archive, record) => archive === 301 && (record === 3 || record === 4 || record === 7 || record === 8);

export function buildFloweringCrop(archive, record) {
  const sunflower = record === 3 || record === 4;
  const mesh = sunflower ? sunflowerMesh(archive, record === 4, true) : vineMesh(archive, record === 8, true);
  return fitGardenCrop(mesh, archive, sunflower ? SUNFLOWER_ATLAS : VINE_ATLAS, sunflower ? sunSlots : vineSlots);
}
