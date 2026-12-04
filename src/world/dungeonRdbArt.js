import { packedArtBytes } from './packedArtBytes.js';
import { TREASURE_ART } from './treasureModel.js';

export const dungeonRdbPropRecords = [
  ['100:13', 'Окровавленное древко'],
  ['207:3', 'Изношенный меч'], ['207:16', 'Стрела'], ['211:46', 'Свисающая зелень'],
  ['500:8', 'Осока'], ['500:9', 'Папоротник'], ['500:12', 'Пальма'], ['500:13', 'Изогнутая пальма'],
  ['500:30', 'Тропическое дерево'], ['501:20', 'Молодые деревья'],
];

export const fixedDungeonLootRecords = [
  [1, 'Горсть монет'], [3, 'Золотой слиток'], [6, 'Золотая корона'], [7, 'Серебряная корона'],
  [8, 'Флакон'], [10, 'Светлые камни'], [19, 'Цветные самоцветы'], [21, 'Золотое кольцо'],
  [26, 'Снаряжение'], [28, 'Снаряжение и монеты'], [33, 'Снаряжение, монеты и флакон'],
  [34, 'Монеты с самоцветами'], [36, 'Резная плитка и сокровища'], [39, 'Груда монет с самоцветами'],
  [40, 'Книги и свитки'],
];

const props = new Set(dungeonRdbPropRecords.map(([id]) => id));
const fixedLoot = new Set(fixedDungeonLootRecords.map(([id]) => id));
export const hasDungeonRdbProp = (id) => props.has(id);
export const hasFixedDungeonLootModel = (record) => fixedLoot.has(record);

const firstTexture = 24000;
const decodedTextures = new Map(), decodedModels = new Map();
let source = null, loading = null, retryAt = 0;

export async function loadDungeonRdbArt() {
  if (source) return source;
  if (!loading) {
    loading = import('./art/dungeonRdbArt.js')
      .then(async ({default: packed}) => {
        const stream = new Blob([packedArtBytes(packed.data)]).stream().pipeThrough(new DecompressionStream('gzip'));
        source = await new Response(stream).json();
        return source;
      })
      .finally(() => { loading = null; });
  }
  return loading;
}

function unpackTexture(index) {
  let picture = decodedTextures.get(index);
  if (!picture) {
    const { width, height, cutout, pixels } = source.textures[index];
    picture = { width, height, cutout, colors: packedArtBytes(pixels) };
    decodedTextures.set(index, picture);
  }
  return picture;
}

function unpackModel(id) {
  const packed = source.models[id];
  if (!packed) return null;
  const [xyz, normals, uv, indices, parts] = packed;
  const sharedPaints = new Map(), subMeshes = [];
  let startIndex = 0;
  for (const [atlas, primitiveCount, twoSided] of parts) {
    const textureRecord = firstTexture + atlas;
    sharedPaints.set(textureRecord, unpackTexture(atlas));
    subMeshes.push({ textureArchive: TREASURE_ART, textureRecord, startIndex, primitiveCount, twoSided });
    startIndex += primitiveCount * 3;
  }
  return {
    pixelKind: Number(id.split(':', 1)[0]) >= 500 || id === '211:46' ? 'landscape' : 'objects',
    positions: Float32Array.from(new Int16Array(packedArtBytes(xyz).buffer), i => i / 20000),
    normals: Float32Array.from(new Int8Array(packedArtBytes(normals).buffer), i => i / 127),
    uvs: Float32Array.from(new Int16Array(packedArtBytes(uv).buffer), i => i / 8192),
    indices: new Uint16Array(packedArtBytes(indices).buffer), subMeshes, sharedPaints,
  };
}

export function dungeonRdbAppearance(id) {
  if (!source) {
    if (!loading && performance.now() >= retryAt)
      loadDungeonRdbArt().catch(() => { retryAt = performance.now() + 2000; });
    return null;
  }
  if (!decodedModels.has(id)) decodedModels.set(id, unpackModel(id));
  return decodedModels.get(id);
}
