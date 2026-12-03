import { floweringShrubAtlas, floweringShrubGeometry, remainingSkin } from './gardenRemainingPlants.js';
import { fitGardenCrop, gardenCropAtlas } from './gardenCropAtlas.js';
import { treeMeshSource } from './lowPolyTrees.js';
import {
  pairedShrubGeometry, pairedShrubSummerSlots, pairedShrubWinterSkin, pairedShrubWinterSlots, snowyPairedShrubGeometry,
} from './pairedWildShrubs.js';
import { standingShrubGeometry, winterShrubGeometry, winterShrubSkin, winterShrubSlots } from './winterWildShrub.js';
import { snowyWildNatureSlots, wildNatureFamilies, wildNatureSkin, wildNatureSlots } from './wildNatureModels.js';

const cutRange = Object.freeze({ radius: 24, band: 8 });
const FLOWERING_SHRUB_ATLAS = 'dfo-flowering-shrub';
const WINTER_SHRUB_ATLAS = 'dfo-winter-shrub';
const PAIRED_SUMMER_ATLAS = 'dfo-paired-shrubs-summer';
const PAIRED_WINTER_ATLAS = 'dfo-paired-shrubs-winter';
const WILD_NATURE_ATLAS = 'dfo-wild-nature';
const SNOWY_NATURE_ATLAS = 'dfo-snowy-wild-nature';
const winterColumns = 9;
const pairedWinterColumns = 7;
const natureColumns = 8;
const pairedRecords = [
  { record: 27, aliases: ['506_27', '508_27'] },
  { record: 28, aliases: ['508_28'] },
];
const atlasBuilders = new Map([
  [FLOWERING_SHRUB_ATLAS, floweringShrubAtlas],
  [WINTER_SHRUB_ATLAS, () => gardenCropAtlas(winterShrubSlots, winterShrubSkin, winterColumns)],
  [PAIRED_SUMMER_ATLAS, () => gardenCropAtlas(pairedShrubSummerSlots, remainingSkin)],
  [PAIRED_WINTER_ATLAS, () => gardenCropAtlas(pairedShrubWinterSlots, pairedShrubWinterSkin, pairedWinterColumns)],
  [WILD_NATURE_ATLAS, () => gardenCropAtlas(wildNatureSlots, wildNatureSkin, natureColumns)],
  [SNOWY_NATURE_ATLAS, () => gardenCropAtlas(snowyWildNatureSlots, slot => wildNatureSkin(slot, true), natureColumns)],
]);

export function wildShrubPicture(atlas) {
  const build = atlasBuilders.get(atlas);
  if (!build) return null;
  const { width, height, colors } = build();
  const data = new Uint8Array(colors.length),
    stride = width * 4;
  for (let y = 0; y < height; y++) data.set(colors.subarray(y * stride, (y + 1) * stride), (height - 1 - y) * stride);
  return { width, height, data, missing: 0 };
}

// Keep the outdoor placement and culling dimensions of each Low Poly Trees shrub.
function fitShrubSource({ positions, normals, uvs, indices, aabb, vertexCount }, size) {
  const radius = Math.max(aabb.extent[0] + Math.abs(aabb.center[0]), aabb.extent[2] + Math.abs(aabb.center[2]));
  const width = size.w / (2 * radius),
    height = size.h;
  const vertexBytes = vertexCount * 32,
    buffer = new ArrayBuffer(vertexBytes + indices.length * 2);
  const verts = new Float32Array(buffer, 0, vertexCount * 8);
  new Uint16Array(buffer, vertexBytes).set(indices);
  for (let i = 0; i < vertexCount; i++) {
    const [x, y, z] = positions.subarray(3 * i, 3 * i + 3),
      [nx, ny, nz] = normals.subarray(3 * i, 3 * i + 3);
    const len = Math.hypot(nx / width, ny / height, nz / width) || 1;
    verts.set(
      [
        x * width,
        y * height,
        z * width,
        nx / (len * width),
        ny / (len * height),
        nz / (len * width),
        uvs[2 * i],
        uvs[2 * i + 1],
      ],
      8 * i,
    );
  }
  const bounds = [aabb.extent[0] * width, height * 0.5, aabb.extent[2] * width];
  const centre = [aabb.center[0] * width, height * 0.5, aabb.center[2] * width];
  const mesh = {
    vertex: 0,
    vertices: vertexCount,
    index: 0,
    subs: [[0, indices.length]],
    min: centre.map((v, i) => v - bounds[i]),
    max: centre.map((v, i) => v + bounds[i]),
  };
  return { mesh, bin: new Uint8Array(buffer), vertexBytes };
}

export function* replaceWildShrubs(library) {
  const summer = library.protos.get('504_1'), winter = library.protos.get('505_1');
  const existing = keys => keys.map(key => library.protos.get(key)).filter(Boolean);
  const pairs = pairedRecords.map(({ record, aliases }) => ({
    record,
    temperate: existing([`504_${record}`, ...aliases]),
    winter: library.protos.get(`505_${record}`),
  }));
  const families = wildNatureFamilies.map(({ geometry, temperate, snowy = [] }) =>
    ({ geometry, temperate: existing(temperate), snowy: existing(snowy) }));
  if (!summer && !winter && !pairs.some(pair => pair.temperate.length || pair.winter)
    && !families.some(family => family.temperate.length || family.snowy.length)) return library;
  const meshSources =
    library.meshSources?.slice() ?? library.meshes.map((_, i) => treeMeshSource(library.json, library.treesBin, i));
  const meshes = library.meshes.slice(), protos = new Map(library.protos);
  const bind = (legacy, mesh, atlas, seasonalFallback) => {
    protos.set(legacy.key, {
      ...legacy,
      mesh,
      scale: [1, 1, 1],
      cutRange,
      seasonalFallback,
      subs: [{ atlas, opaque: true, cutoff: 0.5, cull: 2, color: [1, 1, 1] }],
    });
  };
  const addMesh = (geometry, size) => {
    const source = fitShrubSource(geometry, size);
    const index = meshSources.length;
    meshSources.push(source);
    meshes.push(source.mesh);
    return index;
  };
  const add = (legacy, geometry, atlas, seasonalFallback) =>
    bind(legacy, addMesh(geometry, legacy.size), atlas, seasonalFallback);
  function* addFamily(variants, geometryFor, atlas, seasonalFallbackArchive = 0) {
    // Archive aliases with the same original size reuse the same packed vertex and index buffer.
    const sizes = new Map();
    for (const legacy of variants) {
      const { w, h } = legacy.size, sizeKey = `${w}:${h}`;
      let index = sizes.get(sizeKey);
      if (index == null) {
        index = addMesh(geometryFor(legacy), legacy.size);
        sizes.set(sizeKey, index);
        yield;
      }
      bind(legacy, index, atlas, legacy.archive === seasonalFallbackArchive ? legacy : null);
    }
  }
  if (summer) add(summer, floweringShrubGeometry(summer.archive), FLOWERING_SHRUB_ATLAS, summer);
  if (winter) {
    const geometry = winterShrubGeometry(winter.archive, winter.size);
    add(winter, fitGardenCrop(geometry, winter.archive, 0, winterShrubSlots, { columns: winterColumns }), WINTER_SHRUB_ATLAS, null);
    yield;
  }
  for (const { record, temperate, winter } of pairs) {
    if (!temperate.length && !winter) continue;
    const canopy = pairedShrubGeometry(record);
    if (winter) {
      const snow = snowyPairedShrubGeometry(canopy, winter.archive, winter.size);
      const fitted = fitGardenCrop(snow, winter.archive, 0, pairedShrubWinterSlots, { columns: pairedWinterColumns });
      add(winter, fitted, PAIRED_WINTER_ATLAS, null);
      yield;
    }
    if (temperate.length) {
      const fitted = fitGardenCrop(canopy, temperate[0].archive, 0, pairedShrubSummerSlots);
      yield* addFamily(temperate, () => fitted, PAIRED_SUMMER_ATLAS, 504);
    }
  }
  for (const { geometry, temperate, snowy } of families) {
    if (!temperate.length && !snowy.length) continue;
    const raw = geometry();
    yield;
    yield* addFamily(temperate, ({ archive, size }) => fitGardenCrop(
      standingShrubGeometry(raw, archive, size, slot => slot), archive, 0, wildNatureSlots, { columns: natureColumns }),
    WILD_NATURE_ATLAS);
    yield* addFamily(snowy, ({ archive, size }) => fitGardenCrop(
      snowyPairedShrubGeometry(raw, archive, size), archive, 0, snowyWildNatureSlots, { columns: natureColumns }),
    SNOWY_NATURE_ATLAS);
  }
  return { ...library, json: { ...library.json, meshes }, meshes, meshSources, protos };
}
