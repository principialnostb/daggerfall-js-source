import { norm } from './ships/galleonMesh.js';

const TILE = 128, BORDER = 8;

export function gardenCropAtlas(slots, skin, columns = slots.length) {
  const width = columns * TILE, height = Math.ceil(slots.length / columns) * TILE;
  const colors = new Uint8ClampedArray(width * height * 4);
  const inner = TILE - 2 * BORDER;
  for (const [k, record] of slots.entries()) {
    const paint = skin(record);
    const column = k % columns, row = Math.floor(k / columns);
    for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
      const px = Math.min(inner - 1, Math.max(0, x - BORDER));
      const py = Math.min(inner - 1, Math.max(0, y - BORDER));
      const source = (Math.floor(py * paint.height / inner) * paint.width + Math.floor(px * paint.width / inner)) * 4;
      colors.set(paint.colors.subarray(source, source + 4), ((row * TILE + y) * width + column * TILE + x) * 4);
    }
  }
  return { width, height, colors };
}

// Align the mesh at the sprite's base. Heaps preserve their proportions at unit width.
export function fitGardenCrop(mesh, archive, atlas, slots, { widthForHeight = false, columns = slots.length } = {}) {
  const { center, extent } = mesh.aabb;
  const width = Math.max(extent[0], extent[2]) * 2;
  const height = widthForHeight ? width : extent[1] * 2;
  const bottom = center[1] - extent[1];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    mesh.positions[i] /= width;
    mesh.positions[i + 1] = (mesh.positions[i + 1] - bottom) / height;
    mesh.positions[i + 2] /= width;
    mesh.normals.set(norm([mesh.normals[i] * width, mesh.normals[i + 1] * height, mesh.normals[i + 2] * width]), i);
  }
  const span = TILE - 2 * BORDER - 1;
  const rows = Math.ceil(slots.length / columns);
  for (const [k, part] of mesh.subMeshes.entries()) {
    const tile = slots.indexOf(mesh.slots[k].record);
    for (let i = part.startIndex; i < part.startIndex + part.primitiveCount * 3; i++) {
      const j = mesh.indices[i] * 2;
      const u = Math.min(1, Math.max(0, mesh.uvs[j])), v = Math.min(1, Math.max(0, mesh.uvs[j + 1]));
      mesh.uvs[j] = ((tile % columns) * TILE + BORDER + .5 + u * span) / (TILE * columns);
      mesh.uvs[j + 1] = (Math.floor(tile / columns) * TILE + BORDER + .5 + v * span) / (TILE * rows);
    }
  }
  mesh.aabb = {
    center: [center[0] / width, extent[1] / height, center[2] / width],
    extent: [extent[0] / width, extent[1] / height, extent[2] / width],
  };
  mesh.subMeshes = [{ textureArchive: archive, textureRecord: atlas,
    startIndex: 0, primitiveCount: mesh.indices.length / 3 }];
  return mesh;
}
