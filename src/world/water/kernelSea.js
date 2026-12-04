// @ts-check
// THE KERNEL'S SEA AT A POINT. The world's
// lanes and raiders are laid on map pixels, and a pixel's square can hold land its four corner bytes never show: the
// kernel bends its ground through the 4 x 4 window about it (a lane's leg ran 307 m over it, a raider stood 225 m in).
// This answers the ground the game builds: the pixel's kernel (terrainSampler.js sampleKernel, with the landforms the
// world's own reader shapes) asked at the corner of its 129 x 129 grid nearest the point, water at the ocean's height
// or under - generateTileData's own law, the tiles' corners (99.3% of a coast's tiles agree; the rest its beach's
// transition). One sampler a pixel, kept KERNEL_SEA_PIXELS deep. Native units: 32768 a pixel, z north.
import { sampleKernel, HEIGHTMAP_DIMENSION, SCALED_OCEAN_ELEVATION, EXTRA_NOISE_SCALE } from '../terrain/terrainSampler.js';
import { isWaterHeight, sampleHeight } from '../terrain/terrainTiles.js';
import { createLandforms, groundTopOf } from '../landforms.js';
import { zeroSeaWindowOf, groundCacheEpoch } from '../tamriel/tamrielGround.js';
import { rumareSeaPixel } from '../rumareWaters.js'; // The Imperial City's lake, the sea's by its own stamp

const NP = 32768;
const WATER_PIXEL = Symbol('entire pixel below sea level');
/** Only the owning sampler can certify a whole pixel. Custom point predicates still see every sounding.
 * @type {WeakMap<Function, (x: number, z: number) => boolean | typeof WATER_PIXEL>} */
const pixelSamplers = new WeakMap();
/** The pixels whose kernels are kept at once. */
export const KERNEL_SEA_PIXELS = 4096;

/**
 * The kernel's sea at a native point - `(x, z) => boolean` over the reader `woodsOf()` hands (made again when it is
 * another, as the world's reader is rebound past the Bay). No reader: every point the sea (nothing to refuse it with).
 * @param {() => any} woodsOf
 */
export function createKernelSea(woodsOf) {
  let woods = null,
    landform = null;
  const kernels = new Map();
  let zeroWindow = null, epoch = -1;
  // the last pixel asked kept to hand - a leg asks one pixel 64 times running (kernelLine)
  let lastPx = NaN,
    lastRow = NaN,
    lastK = null;
  const sample = (/** @type {number} */ x, /** @type {number} */ z) => {
    const w = woodsOf();
    if (!w) return WATER_PIXEL;
    if (w !== woods || epoch !== groundCacheEpoch) {
      woods = w;
      epoch = groundCacheEpoch;
      zeroWindow = zeroSeaWindowOf(w);
      landform = createLandforms({ woods: w, sites: null, climates: null });
      kernels.clear();
      lastPx = NaN;
    }
    const px = Math.floor(x / NP),
      row = Math.floor(z / NP);
    let k = px === lastPx && row === lastRow ? lastK : null;
    if (!k) k = lastK = kernelOf(px, row);
    lastPx = px;
    lastRow = row;
    if (k === true) return WATER_PIXEL;
    const c = Math.round(((HEIGHTMAP_DIMENSION - 1) * (x - px * NP)) / NP),
      r = Math.round(((HEIGHTMAP_DIMENSION - 1) * (z - row * NP)) / NP);
    return isWaterHeight(sampleHeight(Math.fround(k(c, r))));
  };
  const sea = (/** @type {number} */ x, /** @type {number} */ z) => sample(x, z) !== false;
  pixelSamplers.set(sea, sample);
  return sea;
  /** A pixel's kernel, or true: the sea whole. @param {number} px @param {number} row */
  function kernelOf(px, row) {
    const py = 499 - row,
      key = `${px},${py}`;
    if (rumareSeaPixel(px, py)) return true; // its ground stamped the sea's (world/rumareWaters.js), past the kernel's word
    let k = kernels.get(key);
    if (!k) {
      if (kernels.size >= KERNEL_SEA_PIXELS) kernels.clear();
      // a pixel whose DFU ground is bounded at the sea (landforms.js groundTopOf) is the sea whole - the landforms lift no
      // ground that low (reliefLift's zero; none of 12,658 such pixels held land, sampled under them)
      k =
        (EXTRA_NOISE_SCALE <= SCALED_OCEAN_ELEVATION && zeroWindow?.(px, py)) || groundTopOf(woods, px, py, null) <= SCALED_OCEAN_ELEVATION
          ? true
          : sampleKernel(woods, px, py, HEIGHTMAP_DIMENSION, true, landform);
      kernels.set(key, k);
    }
    return k;
  }
}

/** How often (native units) a leg is asked of the kernel's sea: a sixty-fourth of a pixel, 12.8 m. */
export const KERNEL_SEA_STEP = NP / 64;

/**
 * Whether the kernel's sea (`sea`) holds the line between two native points, asked every KERNEL_SEA_STEP - or the first
 * point it does not (`{ x, z }`). `skipA`/`skipB` leave an end unasked (a way's own roadstead). Null `sea`: true.
 * @param {{ x: number, z: number }} a @param {{ x: number, z: number }} b
 * @param {((x: number, z: number) => boolean) | null | undefined} sea
 * @returns {true | { x: number, z: number }}
 */
export function kernelLine(a, b, sea, skipA = false, skipB = false) {
  if (!sea) return true;
  const dx = b.x - a.x, dz = b.z - a.z;
  const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / KERNEL_SEA_STEP));
  const end = skipB ? n - 1 : n;
  const sample = pixelSamplers.get(sea) ?? sea;
  for (let i = skipA ? 1 : 0; i <= end; i++) {
    const x = a.x + (dx * i) / n, z = a.z + (dz * i) / n;
    const water = sample(x, z);
    if (!water) return { x, z };
    if (water !== WATER_PIXEL || i === end) continue;

    // All soundings up to the next grid boundary belong to a certified pixel. Confirm the
    // last skipped index with the original interpolation, including negative/boundary coordinates.
    const px = Math.floor(x / NP), row = Math.floor(z / NP);
    const toX = dx ? (((dx > 0 ? px + 1 : px) * NP - x) * n) / dx : Infinity;
    const toZ = dz ? (((dz > 0 ? row + 1 : row) * NP - z) * n) / dz : Infinity;
    let last = Math.min(end, i + Math.floor(Math.min(toX, toZ)));
    while (last > i && (Math.floor((a.x + (dx * last) / n) / NP) !== px ||
                        Math.floor((a.z + (dz * last) / n) / NP) !== row)) last--;
    if (last > i) i = last;
  }
  return true;
}
