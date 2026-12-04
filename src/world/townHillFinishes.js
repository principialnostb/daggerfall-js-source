import { MeshBuilder } from './detStandIns.js';
import { registerCustomModel } from './customModels.js';
import { RMBRP_HILL_SHAPES, SHAPE_BEARINGS } from './rmbrpHillShapes.js';
import { regionalGroundForms, regionalGroundPaint } from './regionalGroundModels.js';
import { addVendorTextures } from '../systems/textureReplacement.js';
import { toColor32Order } from '../formats/color32Order.js';
import { blockHillSeat, RMBRP_HILLS } from './townStandIns.js';
import { walkGroundAt } from './terrain/terrainSurface.js';

const ARCHIVE_BASE = 39000;
const TURF = 0, SOIL = 1, STONE = 2, STONE_EDGE = 3;
const MODEL_BASE = 9100000;
const groundSets = new Map();

const topDown = ({ width, height, colors }) => toColor32Order({ width, height, data: colors });

export function holdTownHillGround(key, layers) {
  if (groundSets.has(key) || !layers[1] || !layers[2]) return;
  const archive = ARCHIVE_BASE + groundSets.size;
  groundSets.set(key, { archive, models: new Map(), pending: [layers[2], layers[1]] });
}

function registerGround({ archive, pending }) {
  addVendorTextures([...pending, regionalGroundPaint(851), regionalGroundPaint(852)].map((texture, record) => ({
    archive, record, standIn: true, build: () => topDown(texture),
  })));
}

// DFU's RMBLayout.AddProps leaves these meshes to the resource pack.
// The enhanced exterior finishes them with the same ground set as the location.
export function townHillFor(id, groundKey) {
  const ground = groundSets.get(groundKey) ?? groundSets.get(`exterior:${groundKey}`);
  if (!ground || !RMBRP_HILLS[id]) return null;
  return () => {
    if (ground.pending) {
      registerGround(ground);
      ground.pending = null;
    }
    const { archive, models } = ground;
    const modelId = MODEL_BASE + (archive - ARCHIVE_BASE) * 1000 + id - 52000;
    let art = models.get(id);
    if (!art) {
      art = buildTownHill(id, archive);
      models.set(id, art);
      registerCustomModel(modelId, () => art, () => true, { climateFree: true });
    }
    return { modelId, collision: art, hill: art };
  };
}

export async function standaloneTownHills(ids, archive, pipeline, groundLayers) {
  const hillIds = [...ids].filter(id => RMBRP_HILLS[id] && pipeline.cpuModels.get(id)?.positions.length);
  const result = new Map();
  if (!hillIds.length) return result;
  const key = `exterior:${archive}`;
  if (!groundSets.has(key)) {
    const tex = await pipeline.getTexture(archive);
    const layers = await groundLayers(archive, tex);
    holdTownHillGround(key, layers ?? [null, ...[1, 2].map(record => tex.getColor32(tex.getDFBitmap(record, 0), 0))]);
  }
  for (const id of hillIds) {
    const make = townHillFor(id, key);
    if (!make) continue;
    const art = make();
    if (await pipeline.getGpuMesh(art.modelId)) result.set(id, art);
  }
  return result;
}

export function townHillGrass(models, meshes, ox, oy, oz) {
  const hill = blockHillSeat(models, id => meshes.get(id));
  const grass = blockHillSeat(models, id => {
    const art = meshes.get(id);
    if (!art) return null;
    const indices = art.subMeshes.filter(part => part.textureRecord === TURF || part.textureRecord === SOIL)
      .flatMap(part => Array.from(art.indices.subarray(part.startIndex, part.startIndex + part.primitiveCount * 3)));
    return { positions: art.positions, indices };
  });
  if (!hill) return null;
  return (x, z) => {
    const y = hill.topAt(x - ox, z - oz);
    if (y == null) return null;
    const grassY = grass?.topAt(x - ox, z - oz);
    return { y: y + oy, grows: grassY != null && y - grassY < .01 };
  };
}

export function hillSurfaceForGrass(pixel, x, z) {
  if (!pixel.hillGrass) return null;
  let highest = null;
  for (const at of pixel.hillGrass) {
    const surface = at?.(x, z);
    if (surface && (!highest || surface.y > highest.y)) highest = surface;
  }
  return highest && highest.y > walkGroundAt(pixel.samples, x, z) + .015 ? highest : null;
}

export function buildTownHill(id, archive = ARCHIVE_BASE) {
  const shape = RMBRP_HILL_SHAPES[id], stony = RMBRP_HILLS[id] === 'rock';
  const [cx, cz] = shape.c;
  const bearings = SHAPE_BEARINGS, rings = shape.rings[0].length;
  const grid = Array.from({ length: rings }, (_, j) => shape.reach.map((reach, k) => {
    const a = k * Math.PI * 2 / bearings, r = (j + 1) / rings;
    const h = shape.rings[k][j];
    const adjacent = (shape.rings[(k + bearings - 1) % bearings][j] + shape.rings[(k + 1) % bearings][j]) / 2;
    // Keep the crest and shelves carrying RMB objects. Blend the lower slope and sink the skirt.
    const fade = Math.max(0, (r - .58) / .42);
    const y = j === rings - 1 ? Math.min(h, -.36) : h + (adjacent - h) * .32 * fade - .23 * fade ** 2;
    const span = reach * r * (1 + .045 * fade);
    return [cx + Math.cos(a) * span, y, cz + Math.sin(a) * span];
  }));
  const m = new MeshBuilder(), faceNormals = new Map(), faces = [], exposed = [];
  function face(a, b, c, k, row) {
    const [ux, uy, uz] = b.map((v, i) => v - a[i]), [vx, vy, vz] = c.map((v, i) => v - a[i]);
    let n = [uy*vz - uz*vy, uz*vx - ux*vz, ux*vy - uy*vx];
    if (n[1] < 0) { [b, c] = [c, b]; n = n.map(v => -v); }
    const up = n[1] / (Math.hypot(...n) || 1);
    const seam = .5 + .5 * Math.sin(k * 1.17 + row * .54);
    if (row > 1 && row < rings - 1 && up > .4) exposed.push({ a, b, c, n, k, row, up });
    const tex = row >= rings - 2 && seam < .3 ? SOIL : TURF;
    faces.push({ a, b, c, n, tex });
    for (const p of [a, b, c]) {
      const sum = faceNormals.get(p) ?? [0, 0, 0];
      faceNormals.set(p, sum.map((v, i) => v + n[i]));
    }
  }
  const peak = [cx, shape.top, cz];
  for (let k = 0; k < bearings; k++) {
    const next = (k + 1) % bearings;
    face(peak, grid[0][k], grid[0][next], k, 0);
    for (let j = 1; j < rings; j++) {
      const a = grid[j-1][k], b = grid[j][k], c = grid[j][next], d = grid[j-1][next];
      face(a,b,c,k,j);
      face(a,c,d,k,j);
    }
  }
  const smooth = new Map([...faceNormals].map(([p, n]) => [p.map(Math.fround).join(','), n.map(v => v / (Math.hypot(...n) || 1))]));
  for (const { a, b, c, n, tex } of faces) {
    const uv = ([x, , z]) => [x / 6.4, -z / 6.4];
    m.tri([archive, tex], a, b, c, n.map(v => v / (Math.hypot(...n) || 1)), uv(a), uv(b), uv(c));
  }
  const sectors = stony ? 4 : 3;
  for (let sector = 0; sector < sectors; sector++) {
    const bearing = (id % bearings + Math.floor(sector * bearings / sectors)) % bearings;
    const middle = Math.floor(rings * .63);
    const best = exposed.filter(f => f.k === bearing || f.k === (bearing + 1) % bearings)
      .sort((a, b) => Math.abs(a.row - middle) - Math.abs(b.row - middle) || a.up - b.up)[0];
    if (best) addHillOutcrop(m, archive, best, Math.min(4.3, shape.reach[best.k] * .18), id + sector);
  }
  const built = m.build();
  for (let i = 0; i < built.positions.length; i += 3) {
    const p = Array.from(built.positions.subarray(i, i + 3));
    const n = smooth.get(p.join(','));
    if (n) built.normals.set(n, i);
  }
  return built;
}

const slabForms = [];

function addHillOutcrop(builder, archive, { a, b, c, n }, width, seed) {
  const [cx, cy, cz] = a.map((v, i) => (v + b[i] + c[i]) / 3);
  const gx = -n[0] / n[1], gz = -n[2] / n[1];
  const rise = width * .73;
  const variation = seed % 4;
  const mesh = slabForms[variation] ??= regionalGroundForms.stone({ variation, shape: 'slab', color: 'slate' });
  for (const [part, slot] of mesh.subMeshes.entries()) {
    const material = mesh.slots[part].record === 851 ? STONE : STONE_EDGE;
    const end = slot.startIndex + slot.primitiveCount * 3;
    for (let i = slot.startIndex; i < end; i += 3) {
      const corners = mesh.indices.subarray(i, i + 3);
      const points = Array.from(corners, key => {
        const [x, y, z] = mesh.positions.subarray(key * 3, key * 3 + 3);
        return [cx + x * width, cy + (gx * x + gz * z) * width + (y - .12) * rise, cz + z * width];
      });
      const [x, y, z] = mesh.normals.subarray(corners[0] * 3, corners[0] * 3 + 3);
      const normal = [(x - gx * y * width / rise), y * width / rise, (z - gz * y * width / rise)];
      const length = Math.hypot(...normal) || 1;
      const uv = Array.from(corners, key => Array.from(mesh.uvs.subarray(key * 2, key * 2 + 2)));
      builder.tri([archive, material], points[0], points[1], points[2], normal.map(v => v / length), uv[0], uv[1], uv[2]);
    }
  }
}
