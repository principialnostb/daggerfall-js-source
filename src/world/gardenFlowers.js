import { groundcoverGeometry, groundcoverSurfaces } from '../render/villageGroundcover.js';
import { createMeshKit } from './eliteGates/meshKit.js';
import { paintFamily } from './paintFamily.js';
import { blendRgb, image, noiseField, putTexel } from './superDungeon/sdPixelKit.js';

const GREEN = 189, VERMILION = 190, CRIMSON = 191, GOLD = 192, HEART = 193;
const IVORY = 194, YELLOW = 195, LILAC = 196, BUTTER = 197;
const upright = [[-.17, .68, .10, .15], [.06, .83, -.09, .23], [.24, .61, .09, .13]];
const rose = [[-.04, .81, .02, .29], [.27, .61, -.08, .14]];
const species = new Map([
  ['254:11', { petal: VERMILION, centre: GOLD, heads: [[-.26, .71, .12, .13], [.02, .87, -.08, .15], [.25, .66, .05, .11]], lobes: 5, cup: .52 }],
  ['254:12', { petal: YELLOW, centre: HEART, heads: upright, lobes: 6, cup: .25 }],
  ['254:26', { petal: VERMILION, centre: HEART, heads: [[-.15, .81, .02, .28], [.25, .65, -.10, .14]], lobes: 4, cup: .32 }],
  ['254:27', { petal: YELLOW, centre: GOLD, heads: rose, lobes: 7, cup: .52 }],
  ['254:28', { petal: LILAC, centre: GOLD, heads: rose, lobes: 6, cup: .43 }],
  ['254:29', { petal: IVORY, centre: GOLD, heads: rose, lobes: 7, cup: .58 }],
  ['254:30', { petal: CRIMSON, centre: HEART, heads: [[-.26, .65, .10, .16], [.02, .84, -.10, .22], [.26, .72, .07, .16]], lobes: 6, cup: .48 }],
  ['254:31', { petal: LILAC, centre: HEART, heads: [[-.18, .78, .08, .16], [.12, .85, -.09, .18], [.26, .58, .08, .11]], lobes: 5, cup: .31 }],
  ['254:33', { petal: BUTTER, centre: GOLD, heads: upright, lobes: 5, cup: .64 }],
]);
export const isGardenFlower = id => species.has(id);

export const gardenFlowerPaints = paintFamily([
  [GREEN, () => { const { width, height, rgba } = groundcoverSurfaces()[6]; return { width, height, colors: rgba }; }],
  [VERMILION, () => flowerPaint(190, [90, 22, 16], [219, 72, 39])],
  [CRIMSON, () => flowerPaint(191, [66, 14, 23], [163, 47, 54])],
  [GOLD, () => flowerPaint(192, [130, 77, 20], [246, 184, 67])],
  [HEART, () => flowerPaint(193, [48, 25, 22], [112, 82, 44])],
  [IVORY, () => flowerPaint(194, [138, 101, 64], [249, 226, 173])],
  [YELLOW, () => flowerPaint(195, [128, 83, 10], [249, 208, 46])],
  [LILAC, () => flowerPaint(196, [92, 83, 108], [206, 191, 212])],
  [BUTTER, () => flowerPaint(197, [151, 100, 50], [252, 218, 148])],
]);

function flowerPaint(seed, dark, light) {
  const paint = image(16), grain = noiseField(seed, 5, 16);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const vein = .11 * Math.sin(x * 1.5 + y * .21);
    const value = .19 + y * .037 + .22 * grain(x, y) + vein;
    putTexel(paint, x, y, blendRgb(dark, light, value));
  }
  return paint;
}

function addBloom(kit, centre, radius, turn, { petal, centre: eye, lobes, cup }) {
  const [x, y, z] = centre;
  const point = (angle, distance, lift) => {
    const dx = Math.cos(angle) * radius * distance, dz = Math.sin(angle) * radius * distance;
    return [x + dx, y + lift * radius + dx * .28 + dz * .35, z + dz];
  };
  for (let i = 0; i < lobes; i++) {
    const step = Math.PI * 2 / lobes;
    const angle = turn + i * step;
    const left = point(angle - step * .47, .77, cup * .42);
    const right = point(angle + step * .47, .77, cup * .42);
    const lipLeft = point(angle - step * .21, .99, cup * .83);
    const lipRight = point(angle + step * .21, .99, cup * .83);
    const shoulder = point(angle, .53, cup * .19);
    const rim = point(angle, 1.04, cup);
    // The widened lip rounds the petal while leaving a fold down its centre.
    const up = [0, 1, 0];
    kit.quad(petal, centre, left, lipLeft, shoulder, up, true, [[.5, 0], [0, .66], [.24, .93], [.49, .43]]);
    kit.quad(petal, centre, shoulder, lipRight, right, up, true, [[.5, 0], [.51, .43], [.76, .93], [1, .66]]);
    kit.tri(petal, shoulder, lipLeft, rim, up, true, [.49, .43], [.24, .93], [.49, 1]);
    kit.tri(petal, shoulder, rim, lipRight, up, true, [.51, .43], [.51, 1], [.76, .93]);
    kit.tri(eye, point(angle, 0, .18), point(angle - step / 2, .24, .12),
      point(angle + step / 2, .24, .12), [0, 1, 0]);
  }
}

// DFU's exterior layout uses a camera-facing flat. Reuse the Helbenar low
// groundcover leaves under separate stems and folded flower heads.
export function buildGardenFlower(archive, id) {
  const spec = species.get(id);
  const kit = createMeshKit();
  const leaves = groundcoverGeometry(4, 2);
  const leaf = i => [leaves[i + 3] * 1.18 - .045, leaves[i + 4] * 2.4, leaves[i + 5] * 1.50];
  const uv = i => [leaves[i], leaves[i + 1]];
  for (let i = 0; i < leaves.length; i += 27) {
    const a = leaf(i), b = leaf(i + 9), c = leaf(i + 18);
    const facing = [leaves[i + 6], leaves[i + 7], leaves[i + 8]];
    kit.tri(GREEN, a, b, c, facing, true, uv(i), uv(i + 9), uv(i + 18));
    kit.tri(GREEN, a, b, c, facing, false, uv(i), uv(i + 9), uv(i + 18));
  }
  for (const [i, [x, y, z, radius]] of spec.heads.entries()) {
    const end = [x, y, z];
    const crossSection = [[-.013, -.007], [.009, -.009], [.012, .008], [-.009, .009]];
    kit.sweep(GREEN, crossSection, [[x * .31, .012, z * .33], [x * .54 - .035, y * .56, z * .78], end]);
    addBloom(kit, end, radius, i * .79, spec);
  }
  const model = kit.pack(archive);
  let base = Infinity, tip = -Infinity;
  for (let i = 1; i < model.positions.length; i += 3) {
    base = Math.min(base, model.positions[i]);
    tip = Math.max(tip, model.positions[i]);
  }
  for (let i = 1; i < model.positions.length; i += 3) model.positions[i] = (model.positions[i] - base) / (tip - base);
  return model;
}
