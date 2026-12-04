import { STONEFALLS_ARCHIVE } from './stonefallsMaterials.js';

export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const unit = (a) => {
  const length = Math.hypot(...a) || 1;
  return a.map((v) => v / length);
};
export const sub = (a, b) => a.map((v, k) => v - b[k]);
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const shifted = (p, n, by) => p.slice(0, 3).map((v, i) => v + n[i] * by);
export const quad = (l, b, r, t) => [
  [l, b],
  [r, b],
  [r, t],
  [l, t],
];

// DFU MeshReader gives each plane a private fan. Recover its ordered rim
// before clipping a row of windows or splitting a roof into courses.
export function* nativeFaces(mesh) {
  const { positions: p, normals: n, uvs, indices } = mesh;
  for (const sm of mesh.subMeshes) {
    let i = sm.startIndex;
    const end = i + sm.primitiveCount * 3;
    while (i < end) {
      const startIndex = i,
        first = indices[i],
        rim = [first, indices[i + 2]];
      do {
        rim.push(indices[i + 1]);
        i += 3;
      } while (i < end && indices[i] === first);
      const points = rim.map((k) => [p[k * 3], p[k * 3 + 1], p[k * 3 + 2], uvs[k * 2], -uvs[k * 2 + 1]]);
      yield {
        startIndex,
        indexCount: i - startIndex,
        points,
        normal: [n[3 * first], n[3 * first + 1], n[3 * first + 2]],
        archive: sm.textureArchive,
        record: sm.textureRecord,
      };
    }
  }
}

export function clip(points, value) {
  if (!points.length) return points;
  const result = [];
  let a = points.at(-1),
    da = value(a);
  for (const b of points) {
    const db = value(b);
    if ((da < 0 && db > 0) || (da > 0 && db < 0)) {
      const t = da / (da - db);
      result.push(a.map((v, i) => v + t * (b[i] - v)));
    }
    if (db >= 0) result.push(b);
    a = b;
    da = db;
  }
  return result;
}

export class StonefallsMesh {
  positions = [];
  normals = [];
  uvs = [];
  groups = new Map();
  face(points, wanted, uv, record, archive = STONEFALLS_ARCHIVE) {
    if (points.length < 3) return;
    const valid = [],
      start = this.positions.length / 3,
      a = points[0];
    let norm;
    for (let i = 1; i < points.length - 1; i++) {
      const n = cross(sub(points[i].slice(0, 3), a), sub(points[i + 1].slice(0, 3), a));
      if (dot(n, n) < 1e-14) continue;
      norm ??= unit(n);
      const flipped = dot(n, wanted) < 0;
      valid.push(start, start + i + (flipped ? 1 : 0), start + i + (flipped ? 0 : 1));
    }
    if (!norm) return;
    if (dot(norm, wanted) < 0) norm = norm.map((v) => -v);
    for (let i = 0; i < points.length; i++) {
      this.positions.push(points[i][0], points[i][1], points[i][2]);
      this.normals.push(...norm);
      this.uvs.push(...uv(points[i], i));
    }
    const key = archive * 256 + record;
    if (!this.groups.has(key)) this.groups.set(key, { textureArchive: archive, textureRecord: record, indices: [] });
    this.groups.get(key).indices.push(...valid);
  }
  finish(native, roofHeight = -Infinity, reliefEnd = this.positions.length) {
    // At a flush lot edge the deepest available build-up is the thickness
    // of the render. Taper only that last handbreadth of the finished face.
    // A hard clamp here would put the mortar, quoin and sill on one plane.
    const bounds = (positions) => {
      const lo = [Infinity, Infinity, Infinity],
        hi = [-Infinity, -Infinity, -Infinity];
      for (let i = 0; i < positions.length; i++) {
        const k = i % 3,
          value = positions[i];
        lo[k] = Math.min(lo[k], value);
        hi[k] = Math.max(hi[k], value);
      }
      return { lo, hi };
    };
    const lot = bounds(native.positions),
      detail = bounds(this.positions);
    lot.hi[1] = Math.max(lot.hi[1], roofHeight);
    for (const axis of [0, 1, 2])
      for (const direction of [-1, 1]) {
        const limit = direction > 0 ? lot.hi[axis] : -lot.lo[axis];
        const outer = direction > 0 ? detail.hi[axis] : -detail.lo[axis];
        if (outer <= limit + 0.00001) continue;
        const relief = Math.min(0.04, (outer - limit) * 0.5),
          inside = limit - 0.2;
        for (let i = axis; i < reliefEnd; i += 3) {
          const value = this.positions[i] * direction;
          if (value <= inside) continue;
          this.positions[i] =
            direction *
            (value < limit
              ? inside + ((value - inside) * (0.2 - relief)) / 0.2
              : limit - relief + ((value - limit) * relief) / (outer - limit));
        }
      }
    const subMeshes = [],
      indices = [];
    for (const g of this.groups.values()) {
      subMeshes.push({
        textureArchive: g.textureArchive,
        textureRecord: g.textureRecord,
        startIndex: indices.length,
        primitiveCount: g.indices.length / 3,
      });
      for (const index of g.indices) indices.push(index);
    }
    return {
      positions: Float32Array.from(this.positions),
      normals: Float32Array.from(this.normals),
      uvs: Float32Array.from(this.uvs),
      indices: Uint32Array.from(indices),
      subMeshes,
      doors: native.doors,
    };
  }
}
