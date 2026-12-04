import { localAabb } from '../render/frustum.js';
import { meshPixelFootprint } from '../render/meshPixelFootprint.js';
import { addVendorTextures } from '../systems/textureReplacement.js';
import { packedArtBytes } from './packedArtBytes.js';
import { registerCustomModel } from './customModels.js';
import { isShopSignModel } from './houseSigns.js';

const ARCHIVE = 38419;
const CART_ARCHIVE = 38422;
export const HELBENAR_CART_MODEL = 931214;
const CART_ARCH3D = 41214;
const CART_BOUNDS = [-1.2, -.860254, -1.863184, 1.2, .914746, 1.836817];
const meshUrl = new URL('../assets/buildings/shop-props/shop-props.mesh.gz', import.meta.url);
const atlasUrl = new URL('../assets/buildings/shop-props/shop-props.png', import.meta.url);
const cartAtlasUrl = new URL('../assets/buildings/shop-props/cart-materials.png', import.meta.url);
const boxIndices = [0,2,1,1,2,3,4,5,6,5,7,6,0,1,4,1,5,4,2,6,3,3,6,7,0,4,2,2,4,6,1,3,5,3,7,5];
let assets;
let cart;

async function readAsset(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Town shop art: ${response.status} ${url.pathname}`);
  return new Uint8Array(await response.arrayBuffer());
}

function loadShopProps() {
  assets ??= readAsset(meshUrl).then(async bytes => {
    const input = new Blob([bytes]).stream();
    const decoded = bytes[0] === 31 && bytes[1] === 139 ? input.pipeThrough(new DecompressionStream('gzip')) : input;
    const table = await new Response(decoded).json();
    addVendorTextures([
      { archive: ARCHIVE, record: 0, standIn: true, load: () => readAsset(atlasUrl) },
      { archive: CART_ARCHIVE, record: 0, standIn: true, load: () => readAsset(cartAtlasUrl) },
    ]);
    return table;
  }).catch(error => {
    assets = null;
    throw error;
  });
  return assets;
}

export function shopSignArtRecord(modelId, subMeshes) {
  if (!isShopSignModel(modelId)) return null;
  const record = subMeshes.find(part => part.textureArchive === 333)?.textureRecord;
  return Number.isInteger(record) && record >= 0 && record < 19 ? record : null;
}

function collisionMesh(boxes, xform) {
  const positions = [], indices = [], sight = [];
  for (const [mode, x, y, z, x1, y1, z1] of boxes) {
    const start = positions.length / 3;
    for (const zz of [z, z1]) for (const yy of [y, y1]) for (const xx of [x, x1]) {
      positions.push(...xform(xx, yy, zz));
    }
    for (const index of boxIndices) indices.push(index + start);
    for (let i = 0; i < boxIndices.length / 3; i++) sight.push(mode);
  }
  return { positions: Float32Array.from(positions), indices: Uint16Array.from(indices), sight: Uint8Array.from(sight) };
}

function indexedBounds(positions, indices) {
  const points = [];
  for (const index of indices) points.push(...positions.subarray(index * 3, index * 3 + 3));
  return localAabb(points);
}

// Fit the carved board exactly. Map the support separately above, below and beside it,
// with a continuous join at each board edge to keep the chain and beam attached.
function signAxis(axis, panel, authored, target, original) {
  const lo = panel[axis], hi = panel[axis + 3], start = target[axis], end = target[axis + 3];
  const inner = (end - start) / (hi - lo);
  const below = lo - authored[axis], above = authored[axis + 3] - hi;
  const before = start - original[axis], after = original[axis + 3] - end;
  const lower = below > 1e-5 && before > 1e-5 ? before / below : inner;
  const upper = above > 1e-5 && after > 1e-5 ? after / above : inner;
  return value => value < lo ? [start + (value - lo) * lower, lower]
    : value > hi ? [end + (value - hi) * upper, upper]
    : [start + (value - lo) * inner, inner];
}

function fittedArt(entry, target, original = null) {
  const [geometry, normals, uv, faces, boxes, panelCount] = entry;
  const positions = new Float32Array(packedArtBytes(geometry).buffer);
  const indices = new Uint16Array(packedArtBytes(faces).buffer);
  if (original && (!Number.isInteger(panelCount) || panelCount <= 0 || panelCount >= indices.length)) {
    throw new Error('Town sign asset is missing its authored mount');
  }
  const authored = localAabb(positions);
  const width = (box, i) => box[i + 3] - box[i];
  const scale = Math.min(...[0, 1, 2].map(i => width(target, i) / width(authored, i)));
  const panel = original ? indexedBounds(positions, indices.subarray(0, panelCount)) : null;
  const axes = [0, 1, 2].map(axis => {
    if (original) return signAxis(axis, panel, authored, target, original);
    const shift = axis === 1 ? target[1] - authored[1] * scale
      : (target[axis] + target[axis + 3] - (authored[axis] + authored[axis + 3]) * scale) / 2;
    return value => [shift + value * scale, scale];
  });
  const normalsOut = Float32Array.from(new Int8Array(packedArtBytes(normals).buffer));
  for (let i = 0; i < positions.length; i += 3) {
    for (let axis = 0; axis < 3; axis++) {
      const [value, slope] = axes[axis](positions[i + axis]);
      positions[i + axis] = value;
      normalsOut[i + axis] /= slope;
    }
    const length = Math.hypot(normalsOut[i], normalsOut[i + 1], normalsOut[i + 2]) || 1;
    for (let axis = 0; axis < 3; axis++) normalsOut[i + axis] /= length;
  }
  return {
    positions, indices, normals: normalsOut,
    uvs: Float32Array.from(new Uint16Array(packedArtBytes(uv).buffer), n => n / 65535),
    subMeshes: [{ textureArchive: ARCHIVE, textureRecord: 0, startIndex: 0, primitiveCount: indices.length / 3 }],
    pixelKind: 'objects',
    pixelFootprint: original
      ? meshPixelFootprint(positions, { area: .045, minScale: .45 })
      : { ...meshPixelFootprint(positions, { area: .05, minScale: .65 }), softEdges: true },
    collision: collisionMesh(boxes, (...coords) => axes.map((apply, i) => apply(coords[i])[0])),
    doors: [],
  };
}
function originalPanelBounds(classic) {
  const panel = classic.subMeshes.find(part => part.textureArchive === 333);
  return indexedBounds(classic.positions, classic.indices.subarray(panel.startIndex, panel.startIndex + panel.primitiveCount * 3));
}

// RMBLayout.AddProps owns the transform; use the ARCH3D face record and its footprint at that placement.
export async function townShopSignArt(modelId, classic) {
  const record = shopSignArtRecord(modelId, classic.subMeshes);
  if (record == null) return null;
  try {
    const table = await loadShopProps();
    return fittedArt(table[record], originalPanelBounds(classic), localAabb(classic.positions));
  } catch (error) {
    console.warn('[Town signs] Using the ARCH3D sign:', error);
    return null;
  }
}

export function isHelbenarShopCart(placed, block) {
  return placed.modelIdNum === CART_ARCH3D && placed.recordIndex == null && block.blockName === 'GENRAS00.RMB'
    && Math.abs(placed.matrix[12] - 38.275) < .02 && Math.abs(placed.matrix[14] - 48.15) < .02;
}

export async function helbenarShopCart() {
  cart ??= loadShopProps().then(table => {
    const model = fittedArt(table.cart, CART_BOUNDS);
    // The cart samples only the bottom material row of the original shared atlas.
    for (let i = 1; i < model.uvs.length; i += 2) model.uvs[i] *= 5;
    model.subMeshes[0].textureArchive = CART_ARCHIVE;
    registerCustomModel(HELBENAR_CART_MODEL, () => model, () => true, { climateFree: true });
    return { modelId: HELBENAR_CART_MODEL, collision: model.collision };
  }).catch(error => {
    cart = null;
    throw error;
  });
  return cart;
}

