import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { dungeonModelBuilders } from './dungeonRdbArtModels.mjs';
import { readLowPolyTrees, runSteps, treeMeshSource } from '../src/world/lowPolyTrees.js';
import { addVillageTreeLibrary, unpackWoodlandMesh, villageTreePicture } from '../src/world/tamriel/villageTrees.js';
import { replaceWildShrubs, wildShrubPicture } from '../src/world/floweringWildShrub.js';
import { replaceRegionalWoodland, regionalPlantAtlas } from '../src/world/woodlandReplacements.js';
import { fitGardenCrop, gardenCropAtlas } from '../src/world/gardenCropAtlas.js';
import { norm } from '../src/world/ships/galleonMesh.js';

const read = (file) => new Uint8Array(readFileSync(new URL('../' + file, import.meta.url)));
const vendor = 'vendor/low-poly-trees/Trees/',
  art = 'src/assets/trees/helbenar/';
const atlasColumns = 8,
  propAtlas = 'props';
const landscapeRecords = ['500:8', '500:9', '500:12', '500:13', '500:30', '501:20'];
const sourceIndex = JSON.parse(new TextDecoder().decode(read(vendor + 'trees.json')));
const sources = addVillageTreeLibrary(
  sourceIndex,
  read(vendor + 'trees.bin'),
  read(art + 'trees.bin'),
  await unpackWoodlandMesh(read(art + 'woodland.mesh.gz')),
  true,
);
const library = runSteps(
  replaceRegionalWoodland(
    runSteps(
      replaceWildShrubs(readLowPolyTrees(sources.json, sources.data, read(vendor + 'atlases.bin'), sources.sources)),
    ),
  ),
);
const encode = (buffer) => Buffer.from(buffer.buffer, buffer.byteOffset, buffer.byteLength).toString('base64');
const textures = new Map(),
  models = {};

function flipRows(data, width, height) {
  const flipped = new Uint8Array(data.length),
    stride = width * 4;
  for (let y = 0; y < height; y++) flipped.set(data.subarray(y * stride, (y + 1) * stride), (height - 1 - y) * stride);
  return flipped;
}

function packAtlas(name, { width, height, colors }, cutout = false) {
  const index = textures.size;
  textures.set(name, { index, width, height, cutout, pixels: encode(colors) });
  return index;
}

function landscapeAtlas(name, cutout) {
  const cached = textures.get(name);
  if (cached) return cached.index;
  const regional = regionalPlantAtlas(name);
  if (regional) return packAtlas(name, regional, cutout);
  const pic = name.startsWith('helbenar-woodland')
    ? villageTreePicture(name, read(art + 'study.idx'), read(art + 'woodland.idx'))
    : wildShrubPicture(name);
  assert.ok(pic, 'Expected a project-authored landscape atlas: ' + name);
  return packAtlas(name, { ...pic, colors: flipRows(pic.data, pic.width, pic.height) }, cutout);
}

function packModel(vertices, sourceIndices, parts) {
  const positions = [],
    normals = [],
    uvs = [],
    indices = [],
    verticesByValue = new Map();
  for (const index of sourceIndices) {
    const start = index * 8;
    const pos = [...vertices.subarray(start, start + 3)].map((v) => Math.round(v * 20000));
    const nor = [...vertices.subarray(start + 3, start + 6)].map((v) => Math.round(v * 127));
    const uv = [...vertices.subarray(start + 6, start + 8)].map((v) => Math.round(v * 8192));
    const key = [...pos, ...nor, ...uv].join(',');
    let packed = verticesByValue.get(key);
    if (packed === undefined) {
      packed = verticesByValue.size;
      verticesByValue.set(key, packed);
      positions.push(...pos);
      normals.push(...nor);
      uvs.push(...uv);
    }
    indices.push(packed);
  }
  assert.ok(verticesByValue.size < 65536 && parts.length && indices.length);
  assert.ok(positions.every((v) => Number.isInteger(v) && Math.abs(v) <= 32767));
  assert.ok(uvs.every((v) => Number.isInteger(v) && Math.abs(v) <= 32767));
  return [
    encode(Int16Array.from(positions)),
    encode(Int8Array.from(normals)),
    encode(Int16Array.from(uvs)),
    encode(Uint16Array.from(indices)),
    parts,
  ];
}

const drawings = new Map(
  await Promise.all(Object.entries(dungeonModelBuilders).map(async ([id, build]) => [id, await build()])),
);
const paintOf = new Map();
for (const { mesh, paint, cutout } of drawings.values()) {
  if (cutout) continue;
  for (const { record } of mesh.slots) if (!paintOf.has(record)) paintOf.set(record, paint);
}
const slots = [...paintOf.keys()].sort((a, b) => a - b);
const main = packAtlas(
  propAtlas,
  gardenCropAtlas(slots, (slot) => paintOf.get(slot)(slot), atlasColumns),
);
for (const [id, { mesh, paint, cutout, fitHeight }] of drawings) {
  const materialSlots = cutout ? mesh.slots.map(({ record }) => record) : slots;
  const columns = cutout ? materialSlots.length : atlasColumns;
  const atlas = cutout ? packAtlas(id, gardenCropAtlas(materialSlots, paint, columns), true) : main;
  const { center, extent } = mesh.aabb;
  const reach = 2 * Math.max(Math.abs(center[0]) + extent[0], Math.abs(center[2]) + extent[2]);
  const height = 2 * extent[1];
  const cropWidth = 2 * Math.max(extent[0], extent[2]);
  assert.ok(reach > 0 && height > 0);
  // The tall props follow the flat's height. Other props keep their modeled proportions.
  const hanging = fitHeight || id === '211:46';
  const positionX = cropWidth / reach,
    positionY = hanging ? 1 : height / reach;
  const fitted = fitGardenCrop(mesh, 500, 0, materialSlots, { columns });
  const vertices = new Float32Array(fitted.vertexCount * 8);
  for (let i = 0; i < fitted.vertexCount; i++) {
    const p = fitted.positions.subarray(i * 3, i * 3 + 3),
      n = fitted.normals.subarray(i * 3, i * 3 + 3);
    vertices.set(
      [
        p[0] * positionX,
        p[1] * positionY,
        p[2] * positionX,
        ...norm([n[0] / positionX, n[1] / positionY, n[2] / positionX]),
        ...fitted.uvs.subarray(i * 2, i * 2 + 2),
      ],
      i * 8,
    );
  }
  models[id] = packModel(vertices, fitted.indices, [[atlas, fitted.indices.length / 3]]);
}
for (const id of landscapeRecords) {
  const key = id.replace(':', '_'),
    proto = library.protos.get(key + '_helbenar') ?? library.protos.get(key);
  assert.ok(proto, key);
  const { mesh, bin, vertexBytes } = treeMeshSource(library.json, library.treesBin, proto.mesh, library.meshSources);
  const src = new Float32Array(bin.buffer, bin.byteOffset + mesh.vertex * 32, mesh.vertices * 8);
  const indices = new Uint16Array(bin.buffer, bin.byteOffset + vertexBytes, (bin.byteLength - vertexBytes) / 2);
  const [sx, sy, sz] = proto.scale;
  const reach =
    2 *
    Math.max(
      Math.abs(mesh.min[0] * sx),
      Math.abs(mesh.max[0] * sx),
      Math.abs(mesh.min[2] * sz),
      Math.abs(mesh.max[2] * sz),
    );
  const height = (mesh.max[1] - mesh.min[1]) * sy;
  const x = sx / reach,
    y = sy / height,
    z = sz / reach;
  const scaled = src.slice();
  for (let i = 0; i < scaled.length; i += 8) {
    scaled[i] *= x;
    scaled[i + 1] = (scaled[i + 1] - mesh.min[1]) * y;
    scaled[i + 2] *= z;
    scaled.set(norm([scaled[i + 3] / x, scaled[i + 4] / y, scaled[i + 5] / z]), i + 3);
  }
  const spans = [],
    words = [];
  for (const [i, [at, n]] of mesh.subs.entries()) {
    const material = proto.subs[i];
    const part = indices.subarray(mesh.index + at, mesh.index + at + n);
    words.push(...part);
    const atlas = landscapeAtlas(material.atlas, !material.opaque);
    spans.push(material.cull === 2 ? [atlas, n / 3] : [atlas, n / 3, true]);
  }
  models[id] = packModel(scaled, words, spans);
}

assert.equal(Object.keys(models).length, Object.keys(dungeonModelBuilders).length + landscapeRecords.length);
const compressed = gzipSync(JSON.stringify({ models, textures: [...textures.values()] }), { level: 9 }).toString(
  'base64',
);
writeFileSync(
  new URL('../src/world/art/dungeonRdbArt.json', import.meta.url),
  JSON.stringify({ data: compressed }) + '\n',
);
console.log(Object.keys(models).length, 'RDB models;', textures.size, 'atlases;', compressed.length, 'base64 bytes');
