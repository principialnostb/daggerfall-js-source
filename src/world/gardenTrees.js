import { shrubGeometry, shrubSurfaces } from '../render/villageShrubs.js';
import { createMeshKit } from './eliteGates/meshKit.js';
import { paintFamily } from './paintFamily.js';

const FIRST_PIGMENT = 180, SHRUB_FIRST_PART = 23;
const BARK = FIRST_PIGMENT;
const PETALS = FIRST_PIGMENT + 5, PETAL_LIGHT = FIRST_PIGMENT + 6, FLOWER_CENTRE = FIRST_PIGMENT + 7;
const TREE_RECORDS = new Set(['213:16', '213:17']);
export const isGardenTree = id => TREE_RECORDS.has(id);

const surfaces = shrubSurfaces();
export const gardenTreePaints = paintFamily(surfaces.map(({ width, height, rgba }, i) =>
  [FIRST_PIGMENT + i, () => ({ width, height, colors: rgba })]));

function blossom(kit, [x, y, z], angle) {
  const across = [Math.cos(angle), -Math.sin(angle)];
  const out = [Math.sin(angle), Math.cos(angle)];
  const base = [x, y + .004, z];
  const point = (a, r, lift) => {
    const u = Math.cos(a) * r, v = Math.sin(a) * r;
    return [x + across[0] * u + out[0] * (v * .62 + lift * .78),
      base[1] + v * .78 + lift * .62, z + across[1] * u + out[1] * (v * .62 + lift * .78)];
  };
  const normal = [out[0] * .78, .62, out[1] * .78];
  for (let i = 0; i < 5; i++) {
    const a = i * Math.PI * .4;
    const left = point(a - .39, .027, .005), right = point(a + .39, .027, .005);
    kit.quad(i % 2 ? PETALS : PETAL_LIGHT, base, left, point(a, .038, .017), right, normal);
    kit.tri(FLOWER_CENTRE, point(a, 0, .009), point(a - .62, .009, .009), point(a + .62, .009, .009), normal);
  }
}

export function buildGardenTree(archive, id) {
  const flowering = id === '213:17';
  // Use the Helbenar shrub's lightest mesh as a crown. Both records retain a visible trunk.
  const crown = shrubGeometry(flowering ? 1 : 0, 2);
  const kit = createMeshKit();
  const root = [[-.027, -.022], [.011, -.029], [.030, -.014], [.026, .023], [-.019, .026]];
  const twig = root.map(([x, y]) => [x * .47, y * .47]);
  kit.sweep(BARK, root, [[0, 0, 0], [.014, .19, -.007], [-.018, .41, .011], [-.032, .56, .023]], { uvScale: 4 });
  kit.sweep(BARK, twig, [[.006, .30, 0], [.110, .47, .049], [.204, .61, .070]], { uvScale: 4 });
  kit.sweep(BARK, twig, [[-.011, .38, .005], [-.147, .51, -.072], [-.226, .64, -.102]], { uvScale: 4 });

  let low = Infinity, high = -Infinity, reach = 0;
  for (let i = 0; i < crown.length; i += 9) {
    low = Math.min(low, crown[i + 4]);
    high = Math.max(high, crown[i + 4]);
    reach = Math.max(reach, Math.abs(crown[i + 3]), Math.abs(crown[i + 5]));
  }
  const width = .465 / reach, height = .53 / (high - low);
  const corner = i => [crown[i + 3] * width, .47 + (crown[i + 4] - low) * height, crown[i + 5] * width];
  const uv = i => [crown[i], crown[i + 1]];
  const flowerSites = new Map();
  const sectors = 10;
  for (let i = 0; i < crown.length; i += 27) {
    const pigment = crown[i + 2] - SHRUB_FIRST_PART;
    const color = !flowering && pigment >= 5 ? (pigment === 5 ? 2 : 3) : pigment;
    const a = corner(i), b = corner(i + 9), c = corner(i + 18);
    kit.tri(FIRST_PIGMENT + color, a, b, c,
      [crown[i + 6], crown[i + 7], crown[i + 8]], true, uv(i), uv(i + 9), uv(i + 18));
    if (!flowering || pigment < 1 || pigment > 4) continue;
    const anchor = a.map((v, axis) => (v + b[axis] + c[axis]) / 3);
    const [x, y, z] = anchor;
    const reach = Math.hypot(x, z);
    if (reach < .16 || y < .63 || y > .93) continue;
    const angle = Math.atan2(x, z);
    const sector = Math.floor((angle + Math.PI) * sectors / (2 * Math.PI));
    const score = reach - .26 * Math.abs(y - (sector % 2 ? .76 : .88));
    if (score > (flowerSites.get(sector)?.score ?? 0)) flowerSites.set(sector, { anchor, angle, score });
  }
  for (const { anchor, angle } of flowerSites.values()) blossom(kit, anchor, angle);
  return kit.pack(archive);
}
