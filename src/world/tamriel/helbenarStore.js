import { helbenarShopCart, isHelbenarShopCart } from '../townShopArt.js';
import { BUILDING_TYPES } from '../buildingNames.js';
import { isHelbenarCottage } from './helbenarCottageLots.js';
import { registerCustomModel } from '../customModels.js';
import { addVendorTextures } from '../../systems/textureReplacement.js';

const STORE_MESH = 9120245;
const STORE_ARCHIVE = 8245;
const COTTAGE_ARCHIVE = 8205;
const geometry = new URL('../../assets/buildings/helbenar/store245.mesh.gz', import.meta.url);
const collider = new URL('../../assets/buildings/helbenar/store245.collision.bin', import.meta.url);
const atlas = new URL('../../assets/buildings/helbenar/store245.webp', import.meta.url);
const ivy = new URL('../../assets/buildings/helbenar/store245-ivy.webp', import.meta.url);
const glassGlow = new URL('../../assets/buildings/helbenar/store245-glow.png', import.meta.url);
let installation;
let houseInstallation;
let cottageInstallation;
let sharedSurfacesRegistered=false;
const houseGeometry = new URL('../../assets/buildings/helbenar/house156.mesh.gz', import.meta.url);
const houseCollider = new URL('../../assets/buildings/helbenar/house156.collision.bin', import.meta.url);
const houseElevations = new URL('../../assets/buildings/helbenar/house156-elevations.png', import.meta.url);
const houseGlow = new URL('../../assets/buildings/helbenar/house156-glow.png', import.meta.url);
const cottageGeometry = new URL('../../assets/buildings/helbenar/house205.mesh.gz', import.meta.url);
const cottageCollider = new URL('../../assets/buildings/helbenar/house205.collision.bin', import.meta.url);
const cottageAtlas = new URL('../../assets/buildings/helbenar/house205.webp', import.meta.url);
const cottageGlow = new URL('../../assets/buildings/helbenar/house205-glow.png', import.meta.url);

export const isHelbenarLitFacade = (archive, record) =>
  ((archive === STORE_ARCHIVE || archive === COTTAGE_ARCHIVE) && record === 0) || (archive === 8156 && record === 1);

async function readAsset(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Helbenar store: ${response.status} ${url.pathname}`);
  return response.arrayBuffer();
}

function readCollision(bytes) {
  const [vertices, count] = new Uint32Array(bytes, 0, 2);
  if (!vertices || !count || count % 3 || bytes.byteLength !== 8 + vertices * 12 + count * 2)
    throw new Error('Invalid Helbenar store collider dimensions');
  const positions = new Float32Array(bytes, 8, vertices * 3);
  const indices = new Uint16Array(bytes, 8 + vertices * 12, count);
  if (!positions.every(Number.isFinite) || indices.some(i => i >= vertices))
    throw new Error('Invalid Helbenar store collider geometry');
  return { positions, indices };
}

async function installExterior(meshUrl, collisionUrl, modelId, solidArchive, detailArchive, maps) {
  const [file, collisionFile] = await Promise.all([readAsset(meshUrl), readAsset(collisionUrl)]);
  const collision = readCollision(collisionFile);
  const header = new Uint8Array(file, 0, 2);
  // Asset servers may already have applied Content-Encoding: gzip.
  const bytes = header[0] === 0x1f && header[1] === 0x8b
    ? await new Response(new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()
    : file;
  const [vertices, solidCount, detailCount] = new Uint32Array(bytes, 0, 3);
  const positions = new Float32Array(bytes, 12, vertices * 3);
  const normals = new Float32Array(bytes, 12 + vertices * 12, vertices * 3);
  const uvs = new Float32Array(bytes, 12 + vertices * 24, vertices * 2);
  const indices = new Uint32Array(bytes, 12 + vertices * 32, solidCount + detailCount);
  const subMeshes = [
    { textureArchive: solidArchive, textureRecord: 0, startIndex: 0, primitiveCount: solidCount / 3 },
  ];
  if (detailCount) subMeshes.push({ textureArchive: detailArchive, textureRecord: 1, startIndex: solidCount, primitiveCount: detailCount / 3 });
  if (solidArchive === STORE_ARCHIVE && !sharedSurfacesRegistered) {
    addVendorTextures([
      { archive: STORE_ARCHIVE, record: 0, standIn: true, load: async () => new Uint8Array(await readAsset(atlas)) },
      { archive: STORE_ARCHIVE, record: 0, map: 'Emission', load: async () => new Uint8Array(await readAsset(glassGlow)) },
    ]);
    sharedSurfacesRegistered=true;
  }
  addVendorTextures(maps);
  registerCustomModel(modelId, () => ({ positions, normals, uvs, indices, subMeshes }), () => true, { climateFree: true });
  return { modelId, collision };
}

function installStore() {
  return installExterior(geometry, collider, STORE_MESH, STORE_ARCHIVE, STORE_ARCHIVE, [
    { archive: STORE_ARCHIVE, record: 1, standIn: true, cutout: true, load: async () => new Uint8Array(await readAsset(ivy)) },
  ]);
}

export function helbenarHouseExterior() {
  return houseInstallation ??= installExterior(houseGeometry, houseCollider, 9120156, STORE_ARCHIVE, 8156, [
    { archive: 8156, record: 1, standIn: true, load: async () => new Uint8Array(await readAsset(houseElevations)) },
    { archive: 8156, record: 1, map: 'Emission', load: async () => new Uint8Array(await readAsset(houseGlow)) },
  ]).catch(error => {
    houseInstallation = null;
    throw error;
  });
}

export function helbenarCottageExterior() {
  return cottageInstallation ??= installExterior(cottageGeometry, cottageCollider, 9120205, COTTAGE_ARCHIVE, COTTAGE_ARCHIVE, [
    { archive: COTTAGE_ARCHIVE, record: 0, standIn: true, load: async () => new Uint8Array(await readAsset(cottageAtlas)) },
    { archive: COTTAGE_ARCHIVE, record: 0, map: 'Emission', load: async () => new Uint8Array(await readAsset(cottageGlow)) },
  ]).catch(error => {
    cottageInstallation = null;
    throw error;
  });
}

// DFU's RMBLayout places the exterior and its props separately. These local
// shells keep the recorded entrance and replace the cottage chimney parts.
export function helbenarExteriorFor(placed, block) {
  if (isHelbenarShopCart(placed, block)) return helbenarShopCart;
  if (isHelbenarCottage(placed, block)) return helbenarCottageExterior;
  if (placed.modelIdNum === 156 && block.blockName === 'GENRAS00.RMB' && placed.recordIndex === 3)
    return helbenarHouseExterior;
  return isHelbenarStore(placed, block.dfBlock) ? helbenarStoreExterior : null;
}

export function isHelbenarStore(placed, block) {
  const record = block.rmbBlock.fldHeader.buildingDataList[placed.recordIndex];
  return placed.modelIdNum === 245 && record?.buildingType === BUILDING_TYPES.GeneralStore;
}

export function helbenarStoreExterior() {
  return installation ??= installStore().catch(error => {
    installation = null;
    throw error;
  });
}
