import { fitGardenCrop, gardenCropAtlas } from './gardenCropAtlas.js';
import { treeMeshSource } from './lowPolyTrees.js';
import { norm } from './ships/galleonMesh.js';
import { woodlandPlantPaint } from './woodlandPlantModels.js';
import { regionalGroundPaint } from './regionalGroundModels.js';
import { regionalGroundFamilies, regionalGroundSizes, regionalGroundSlots } from './regionalGroundRecords.js';
import {
  woodlandDonors,
  woodlandFlatSizes,
  woodlandPlantFamilies,
  woodlandPlantSlots,
} from './woodlandReplacementRecords.js';

export const WOODLAND_PLANT_ATLAS = 'dfo-woodland-plants';
export const REGIONAL_GROUND_ATLAS = 'dfo-regional-ground';
const columns = 8;
const shrubCutRange = { radius: 24, band: 8 };
const plantMaterial = { atlas: WOODLAND_PLANT_ATLAS, opaque: true, cutoff: 0.5, cull: 2, color: [1, 1, 1] };
const groundMaterial = { ...plantMaterial, atlas: REGIONAL_GROUND_ATLAS };

export function woodlandPlantAtlas() {
  return gardenCropAtlas(woodlandPlantSlots, woodlandPlantPaint, columns);
}

export function regionalPlantAtlas(name) {
  if (name === WOODLAND_PLANT_ATLAS) return woodlandPlantAtlas();
  return name === REGIONAL_GROUND_ATLAS ? gardenCropAtlas(regionalGroundSlots, regionalGroundPaint, columns) : null;
}

function packGeometry(vertices, indices, subs) {
  const min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < vertices.length; i += 8) {
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], vertices[i + axis]);
      max[axis] = Math.max(max[axis], vertices[i + axis]);
    }
  }
  const height = max[1] - min[1];
  const width = 2 * Math.max(Math.abs(min[0]), Math.abs(max[0]), Math.abs(min[2]), Math.abs(max[2]));
  if (!(height > 0 && width > 0) || vertices.length / 8 > 65536) throw new RangeError('Invalid woodland geometry');
  for (let i = 1; i < vertices.length; i += 8) vertices[i] -= min[1];
  max[1] = height;
  min[1] = 0;
  const vertexBytes = vertices.byteLength,
    buffer = new ArrayBuffer(vertexBytes + indices.length * 2);
  new Float32Array(buffer, 0, vertices.length).set(vertices);
  new Uint16Array(buffer, vertexBytes).set(indices);
  const mesh = { vertex: 0, vertices: vertices.length / 8, index: 0, subs, min, max };
  return { mesh, bin: new Uint8Array(buffer), vertexBytes, width, height };
}

function packPlant(raw, slots) {
  const mesh = fitGardenCrop(raw, 500, 0, slots, { columns });
  const vertices = new Float32Array(mesh.vertexCount * 8);
  for (let i = 0; i < mesh.vertexCount; i++) {
    vertices.set(mesh.positions.subarray(i * 3, i * 3 + 3), i * 8);
    vertices.set(mesh.normals.subarray(i * 3, i * 3 + 3), i * 8 + 3);
    vertices.set(mesh.uvs.subarray(i * 2, i * 2 + 2), i * 8 + 6);
  }
  return packGeometry(vertices, mesh.indices, [[0, mesh.indices.length]]);
}

function packDonor(library, donor, airySize) {
  const { mesh, bin, vertexBytes } = treeMeshSource(library.json, library.treesBin, donor.mesh, library.meshSources);
  const source = new Float32Array(bin.buffer, bin.byteOffset + mesh.vertex * 32, mesh.vertices * 8);
  const words = new Uint16Array(bin.buffer, bin.byteOffset + vertexBytes, (bin.byteLength - vertexBytes) / 2);
  const vertices = source.slice();
  const [sx, sy, sz] = donor.scale;
  let minY = Infinity,
    maxY = -Infinity;
  for (let i = 0; i < vertices.length; i += 8) {
    vertices[i] *= sx;
    vertices[i + 1] *= sy;
    vertices[i + 2] *= sz;
    vertices.set(norm([vertices[i + 3] / sx, vertices[i + 4] / sy, vertices[i + 5] / sz]), i + 3);
    minY = Math.min(minY, vertices[i + 1]);
    maxY = Math.max(maxY, vertices[i + 1]);
  }
  if (airySize) {
    for (let i = 0; i < vertices.length; i += 8) {
      const t = (vertices[i + 1] - minY) / (maxY - minY);
      vertices[i] = vertices[i] * (0.74 + 0.22 * Math.sin(t * 7.7)) + 0.12 * airySize.w * Math.sin(t * 5.2) * t;
      vertices[i + 2] *= 0.82 + 0.14 * Math.cos(t * 10.2);
    }
  }
  const indices = new Uint16Array(mesh.subs.reduce((sum, [, count]) => sum + count, 0));
  let offset = 0;
  const subs = mesh.subs.map(([start, count]) => {
    const span = [offset, count];
    indices.set(words.subarray(mesh.index + start, mesh.index + start + count), offset);
    offset += count;
    return span;
  });
  return packGeometry(vertices, indices, subs);
}

// Draw the approved shapes through the same near mesh and distant impostor as the original nature set.
export function* replaceRegionalWoodland(library) {
  const protos = new Map(library.protos),
    meshes = library.meshes.slice();
  const meshSources =
    library.meshSources?.slice() ?? meshes.map((_, i) => treeMeshSource(library.json, library.treesBin, i));
  const sizeOf = (key) => regionalGroundSizes[key] ?? woodlandFlatSizes[key] ?? library.protos.get(key)?.size;
  const add = ({ width, height, ...source }) => {
    const index = meshes.length;
    meshes.push(source.mesh);
    meshSources.push(source);
    return { index, width, height };
  };
  const bind = (key, shape, subs, spruceFoliage = 0) => {
    const size = sizeOf(key);
    if (!size) throw new Error('Missing woodland dimensions for ' + key);
    const [archive, record] = key.split('_').map(Number);
    const width = size.w / shape.width,
      height = size.h / shape.height;
    protos.delete(key + '_helbenar');
    protos.set(key, {
      key,
      archive,
      record,
      size,
      mesh: shape.index,
      subs,
      spruceFoliage,
      fitNormals: true,
      scale: [width, height, width],
      ...(size.h < 4 ? { cutRange: shrubCutRange } : {}),
    });
  };
  function* addPlantFamilies(families, slots, material) {
    for (const [keys, build] of families) {
      const shape = add(packPlant(build(), slots));
      for (const key of keys.split(' ')) bind(key, shape, [material]);
      yield;
    }
  }
  yield* addPlantFamilies(woodlandPlantFamilies, woodlandPlantSlots, plantMaterial);
  yield* addPlantFamilies(regionalGroundFamilies, regionalGroundSlots, groundMaterial);
  const donors = new Map();
  for (const { keys, donor: donorKey, airy } of woodlandDonors) {
    const donor = library.protos.get(donorKey + '_helbenar') ?? library.protos.get(donorKey);
    if (!donor) continue;
    for (const key of keys.split(' ')) {
      const cacheKey = airy ? key : donor.mesh;
      let shape = donors.get(cacheKey);
      if (!shape) {
        shape = add(packDonor(library, donor, airy ? sizeOf(key) : null));
        donors.set(cacheKey, shape);
        yield;
      }
      bind(key, shape, donor.subs, donor.spruceFoliage);
    }
  }
  return { ...library, json: { ...library.json, meshes }, meshes, meshSources, protos };
}
