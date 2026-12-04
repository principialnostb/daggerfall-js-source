import { packedArtBytes } from './packedArtBytes.js';
import { MeshBench, norm } from './ships/galleonMesh.js';
import { fitGardenCrop, gardenCropAtlas } from './gardenCropAtlas.js';
import { buildDungeonFurnishing } from './dungeonFurnishings.js';
import { buildDungeonChain, dungeonChainKind } from './dungeonChainModel.js';
import { buildTownYardProp } from './townYardProps.js';
import { readDungeonRemainsParts, loadRemainsPaints, dungeonRemainsKind, dungeonRemainsVariant, buildDungeonRemains } from './dungeonRemainsModel.js';
import { parseNif } from '../formats/morrowind/mwNifFile.js';
import { flattenNif } from '../formats/morrowind/mwNifMesh.js';
import { correctTexturePath, decodeTextureImage } from '../formats/morrowind/mwTexture.js';

let packedArt;
const remains = new WeakMap();
const identity = p => p;
const zUp = ([x, y, z]) => [x, z, -y];

async function inflate(encoded) {
  const blob = new Blob([packedArtBytes(encoded)]);
  const stream = blob.stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).json();
}

function loadArt() {
  packedArt ??= import('./art/rmbFurnishingArt.js')
    .then(({ default: { meshes, paints } }) => Promise.all([inflate(meshes), inflate(paints)]))
    .then(([meshes, paints]) => ({ meshes, paints, decodedPaints: new Map() }))
    .catch(error => {
      packedArt = null;
      throw error;
    });
  return packedArt;
}

function unpack([positions, uvs, normals, indices, materials]) {
  const geo = {
    positions: Float32Array.from(new Int16Array(packedArtBytes(positions).buffer), v => v / 20000),
    uvs: Float32Array.from(new Int16Array(packedArtBytes(uvs).buffer), (v, i) => i % 2 ? 1 - v / 8192 : v / 8192),
    normals: Float32Array.from(new Int8Array(packedArtBytes(normals).buffer), v => v / 127),
    indices: new Uint16Array(packedArtBytes(indices).buffer),
    slots: materials.map(([record]) => ({ record })),
    subMeshes: [],
  };
  let startIndex = 0;
  geo.subMeshes = materials.map(([, primitiveCount]) => {
    const part = { startIndex, primitiveCount };
    startIndex += primitiveCount * 3;
    return part;
  });
  return geo;
}

function packedPaint({ paints, decodedPaints }, record) {
  if (!Object.hasOwn(paints, record)) return null;
  if (!decodedPaints.has(record)) {
    const [width, height, input] = paints[record];
    const rgb = packedArtBytes(input), colors = new Uint8ClampedArray(width * height * 4);
    for (let i = 0, j = 0; i < rgb.length; i += 3, j += 4) {
      colors[j] = rgb[i];
      colors[j + 1] = rgb[i + 1];
      colors[j + 2] = rgb[i + 2];
      colors[j + 3] = 255;
    }
    decodedPaints.set(record, { width, height, colors });
  }
  return decodedPaints.get(record);
}

function vector(data, index, stride) {
  return Array.from(data.subarray(index * stride, (index + 1) * stride));
}

// Expand shared vertices before fitting the atlas. The atlas remaps UVs in place.
function append(bench, mesh, point = identity, normal = identity, material = identity) {
  for (const [j, span] of mesh.subMeshes.entries()) {
    const old = mesh.slots?.[j]?.record ?? span.textureRecord;
    const record = material(old);
    for (let i = span.startIndex; i < span.startIndex + span.primitiveCount * 3; i += 3) {
      const corners = vector(mesh.indices, i / 3, 3);
      const points = corners.map(v => point(vector(mesh.positions, v, 3)));
      const normals = corners.map(v => normal(vector(mesh.normals, v, 3)));
      const uvs = corners.map(v => vector(mesh.uvs, v, 2));
      bench.tri(record, ...points, ...uvs, normals[0], normals);
    }
  }
}

function pose(bench, mesh, offset, scale, angle, axis = identity, material = identity) {
  const c = Math.cos(angle), s = Math.sin(angle);
  const rotate = ([x, y, z]) => [x * c - z * s, y, x * s + z * c];
  const move = p => rotate(axis(p).map((v, k) => v * scale[k])).map((v, k) => v + offset[k]);
  const normal = p => norm(rotate(axis(p).map((v, k) => v / scale[k])));
  append(bench, mesh, move, normal, material);
}

function fit(bench, mesh, len, offset, scale, angle, material) {
  const { center, extent } = mesh.aabb;
  const factor = len / (2 * Math.max(...extent));
  const s = scale.map(v => v * factor);
  const c = Math.cos(angle), a = Math.sin(angle);
  const rotate = ([x, y, z]) => [x * c - z * a, y, x * a + z * c];
  const normal = p => norm(rotate(p.map((v, k) => v / s[k])));
  const base = [center[0], center[1] - extent[1], center[2]];
  const position = p => rotate(p.map((v, k) => (v - base[k]) * s[k])).map((v, k) => v + offset[k]);
  append(bench, mesh, position, normal, material);
}

async function readArchive(archives, path) {
  const archive = archives.find(a => a.has(path));
  const bytes = archive && (archive.load ? await archive.load(path) : archive.get(path));
  if (!bytes) throw new Error('Missing RMB furnishing asset ' + path);
  return bytes;
}

async function prepareNif(archives, file, laid, bank) {
  const shapes = flattenNif(parseNif(await readArchive(archives, 'meshes/' + file + '.nif')));
  if (!shapes.length) throw new Error('Empty RMB furnishing NIF ' + file);
  const saved = new Map();
  const bench = new MeshBench();
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  for (const s of shapes) {
    for (let i = 0; i < s.positions.length; i++) {
      const k = i % 3, value = s.positions[i];
      min[k] = Math.min(min[k], value);
      max[k] = Math.max(max[k], value);
    }
  }
  const span = max.map((v, k) => v - min[k]);
  const [long, mid, short] = [0, 1, 2].sort((a, b) => span[b] - span[a]);
  const axis = laid ? p => [p[long], p[short], p[mid]] : zUp;
  for (const s of shapes) {
    if (!s.indices?.length) continue;
    const path = correctTexturePath(s.material?.textureFile ?? '', p => archives.some(a => a.has(p)));
    if (!saved.has(path)) {
      const record = 16000 + saved.size;
      saved.set(path, record);
      if (path && archives.some(a => a.has(path))) {
        const { width, height, rgba } = decodeTextureImage(path, await readArchive(archives, path), { levels: 1 }).mips[0];
        bank.set(record, { width, height, colors: rgba });
      } else {
        bank.set(record, { width: 1, height: 1, colors: Uint8Array.of(103, 101, 93, 255) });
      }
    }
    const record = saved.get(path);
    append(bench, { ...s, slots: [{ record }], subMeshes: [{ startIndex: 0, primitiveCount: s.indices.length / 3 }] }, axis, axis);
  }
  return bench.finish();
}

async function prepareBones(archives, id, bank) {
  if (!remains.has(archives)) {
    remains.set(archives, (async () => {
      const parts = readDungeonRemainsParts(await readArchive(archives, 'meshes/r/skeleton.nif'));
      if (!parts) throw new Error('Missing RMB remains parts');
      return { parts, paints: await loadRemainsPaints(parts, archives) };
    })().catch(error => {
      remains.delete(archives);
      throw error;
    }));
  }
  const { parts, paints } = await remains.get(archives);
  for (const [slot, paint] of paints) bank.set(slot, paint);
  const [a, r] = id.split(':').map(Number);
  const kind = dungeonRemainsKind(a, r);
  return buildDungeonRemains(0, dungeonRemainsVariant(kind, 0.65, 0.4), parts);
}

function combineBounds(a, b) {
  if (!b) return a.aabb;
  const low = a.aabb.center.map((v, i) => Math.min(v - a.aabb.extent[i], b.aabb.center[i] - b.aabb.extent[i]));
  const high = a.aabb.center.map((v, i) => Math.max(v + a.aabb.extent[i], b.aabb.center[i] + b.aabb.extent[i]));
  return { center: high.map((v, i) => (v + low[i]) / 2), extent: high.map((v, i) => (v - low[i]) / 2) };
}

function join(solid, glass) {
  if (!glass) return solid;
  const vertexOffset = solid.vertexCount;
  const indexOffset = solid.indices.length;
  const cat = (left, right) => {
    const all = new left.constructor(left.length + right.length);
    all.set(left);
    all.set(right, left.length);
    return all;
  };
  return {
    ...solid,
    vertexCount: solid.vertexCount + glass.vertexCount,
    positions: cat(solid.positions, glass.positions),
    normals: cat(solid.normals, glass.normals),
    uvs: cat(solid.uvs, glass.uvs),
    indices: cat(solid.indices, glass.indices.map(i => i + vertexOffset)),
    aabb: combineBounds(solid, glass),
    slots: [...solid.slots, ...glass.slots],
    subMeshes: [
      ...solid.subMeshes,
      ...glass.subMeshes.map(p => ({ ...p, startIndex: p.startIndex + indexOffset })),
    ],
  };
}

// MeshBench emits separate corners for every triangle. Share corners only after the atlas UVs are final.
function indexPlacedCorners(mesh) {
  const { vertexCount, indices } = mesh;
  const streams = [
    [mesh.positions, 3], [mesh.normals, 3], [mesh.uvs, 2],
  ].map(([data, stride]) => ({ data, stride, bits: new Uint32Array(data.buffer, data.byteOffset, data.length) }));
  const capacity = 2 ** Math.ceil(Math.log2(vertexCount * 2));
  const mask = capacity - 1;
  const table = new Uint32Array(capacity);
  const remap = new Uint32Array(vertexCount);
  const unique = [];
  const equal = (a, b) => streams.every(({ bits, stride }) => {
    for (let i = 0; i < stride; i++) if (bits[a * stride + i] !== bits[b * stride + i]) return false;
    return true;
  });
  for (let vertex = 0; vertex < vertexCount; vertex++) {
    let hash = 0x811c9dc5;
    for (const { bits, stride } of streams) {
      const start = vertex * stride;
      for (let i = 0; i < stride; i++) {
        const word = bits[start + i];
        hash = Math.imul(hash ^ word ^ (word >>> 16), 0x01000193);
      }
    }
    let slot = (hash ^ (hash >>> 16)) & mask;
    while (table[slot] && !equal(vertex, unique[table[slot] - 1])) slot = (slot + 1) & mask;
    if (!table[slot]) table[slot] = unique.push(vertex);
    remap[vertex] = table[slot] - 1;
  }
  if (unique.length === vertexCount) return mesh;
  const [positions, normals, uvs] = streams.map(({ data, stride }) => {
    const compact = new Float32Array(unique.length * stride);
    for (const [i, vertex] of unique.entries()) {
      for (let part = 0; part < stride; part++) compact[i * stride + part] = data[vertex * stride + part];
    }
    return compact;
  });
  return { ...mesh, vertexCount: unique.length, positions, normals, uvs, indices: indices.map(i => remap[i]) };
}

export async function buildPlacedRmbProp(archive, material, id, spec, archives) {
  const { TreasurePaintBank, buildTreasureModel } = await import('./treasureModel.js');
  const paints = new Map(), fallback = new TreasurePaintBank();
  const art = spec.asset || spec.part ? await loadArt() : null;
  const b = new MeshBench(), glassBench = new MeshBench();
  if (spec.asset) {
    const [solid, glass] = art.meshes[spec.asset];
    append(b, unpack(solid));
    if (glass) append(glassBench, unpack(glass));
  }
  const [a, r] = id.split(':').map(Number);
  switch (spec.kind) {
    case 'furnishing':
      append(b, buildDungeonFurnishing(archive, id));
      break;
    case 'chain':
      pose(b, buildDungeonChain(archive, dungeonChainKind(a, r)), [0, 0, 0], [0.28, 1, 0.28], 0);
      break;
    case 'woodpile':
      append(b, buildTownYardProp(archive, '212:11'));
      break;
    case 'treasure':
      append(b, buildTreasureModel(r));
      break;
    case 'bones': {
      const source = await prepareBones(archives, id, paints);
      if (spec.part === 'charred') pose(b, source, [0, 0.033, 0], [0.69, 0.55, 0.72], 0.68, identity, () => 907);
      else append(b, source);
      break;
    }
    case 'nif': {
      const source = await prepareNif(archives, spec.file, spec.laid, paints);
      if (spec.part === 'helm') {
        const scaled = new MeshBench();
        pose(scaled, source, [0, 0, 0], [1, 0.86, 1], 0);
        fit(b, scaled.finish(), 0.38, [-0.19, 0.025, 0], [1, 1, 1], -0.19);
      } else if (spec.part === 'root') fit(b, source, 0.49, [0, 0.02, 0], [1.09, 0.79, 0.78], -0.38, () => 985);
      else if (spec.part === 'ectoplasm') {
        fit(b, source, 0.574, [0, 0.004, 0], [1, 0.57, 0.97], -0.19, () => 986);
        fit(glassBench, source, 0.65, [0, 0.012, 0], [1, 0.69, 0.97], -0.19, () => 987);
      } else append(b, source);
      break;
    }
    default:
      break;
  }
  const solid = b.finish();
  if (!solid) throw new Error('Empty RMB furnishing ' + id);
  const glass = glassBench.finish();
  const combined = join(solid, glass);
  const slots = [...new Set(combined.slots.map(({ record }) => record))];
  const columns = Math.min(6, slots.length);
  const mask = slot => paints.get(slot) ?? (art ? packedPaint(art, slot) : null) ?? fallback.get(slot);
  const paint = gardenCropAtlas(slots, mask, columns);
  const mesh = fitGardenCrop(combined, archive, material, slots, { widthForHeight: spec.flat, columns });
  if (glass) {
    const [part] = mesh.subMeshes;
    const from = solid.indices.length;
    mesh.glassRange = { startIndex: from, primitiveCount: glass.indices.length / 3 };
    mesh.glassOpacity = 0.21;
    mesh.subMeshes = [
      { ...part, primitiveCount: from / 3 },
      { ...part, ...mesh.glassRange },
    ];
  }
  return { mesh: indexPlacedCorners(mesh), paint };
}

