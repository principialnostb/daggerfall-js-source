import { clip, cross, dot, sub, unit } from './stonefallsGeometryMesh.js';
import { STONEFALLS_MATERIAL as mat } from './stonefallsMaterials.js';

export function roofMaterial(finish, form, variant, record) {
  if (form === 245) return [finish.tile, finish.slate, finish.shingles][variant % 3];
  return form === 205 && record !== 3 ? finish.thatch : finish.shingles;
}

export function roofingProfile(record) {
  const straw = record === mat['wheat-straw'] || record === mat['marsh-reed'];
  const tile = record === mat['fired-pantiles'],
    slate = record === mat['slate-roof'];
  if (straw) return { rows: 4, relief: 0.014, width: 0.23, straw: true };
  if (tile) return { rows: 7, relief: 0.031, width: 0.135, tile: true };
  if (slate) return { rows: 7, relief: 0.018, width: 0.135, slate: true };
  return { rows: 6, relief: 0.022, width: 0.15 };
}

// Each band is one exposed course across an entire face. No individual
// tile meshes. The cut is in the same V coordinates as the painted joint.
export function pitchedCover(mesh, face, record, peak = Infinity) {
  const { points, normal: n } = face,
    horizontal = Math.hypot(n[0], n[2]);
  const along = [-n[2] / horizontal, 0, n[0] / horizontal],
    { rows, relief, straw } = roofingProfile(record);
  const period = horizontal * 2.4,
    step = period / rows,
    uv = (p) => [dot(p, along) / 2.8, p[1] / period];
  const min = Math.min(...points.map((p) => p[1])),
    max = Math.max(...points.map((p) => p[1]));
  for (let k = Math.floor(min / step); k < Math.ceil(max / step); k++) {
    const lo = k * step,
      hi = (k + 1) * step,
      band = clip(
        clip(points, (p) => p[1] - lo),
        (p) => hi - p[1],
      );
    if (band.length < 3) continue;
    const height = (y) => relief * (1 - Math.max(0, Math.min(1, (y - lo) / step)));
    const skin = band.map((p) => [p[0], Math.min(peak, p[1] + height(p[1])), p[2]]);
    mesh.face(skin, n, (_, i) => uv(band[i]), record);
    for (let i = 0; i < band.length; i++) {
      const j = (i + 1) % band.length,
        a = band[i],
        b = band[j];
      if (Math.abs(a[1] - lo) + Math.abs(b[1] - lo) > 0.00001 || lo <= min + 0.00001) continue;
      const edge = [skin[i], skin[j], b, a];
      const cut = straw ? (mat['cut-thatch-eave'] ?? record) : record;
      mesh.face(
        edge,
        [n[0], 0, n[2]],
        (p, k) =>
          straw
            ? [dot(p, along) / 1.6, k < 2 ? 0.35 : 0.49]
            : [dot(p, along) / 2.8, lo / period + (k < 2 ? 0.02 : -0.05) / rows],
        cut,
      );
    }
  }
}

function centre(points) {
  return [0, 1, 2].map((k) => points.reduce((s, p) => s + p[k] / points.length, 0));
}
const quant = (v) => Math.round(v * 1000);
const offset = (p, d, s) => p.map((v, k) => v + d[k] * s);

function area(poly) {
  return (
    Math.abs(
      poly.reduce((sum, p, i) => {
        const q = poly[(i + 1) % poly.length];
        return sum + p[0] * q[2] - q[0] * p[2];
      }, 0),
    ) * 0.5
  );
}
function hull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[2] - b[2]);
  const chain = (ps) => {
    const out = [];
    for (const p of ps) {
      while (out.length >= 2) {
        const [a, b] = out.slice(-2);
        if ((b[0] - a[0]) * (p[2] - a[2]) - (b[2] - a[2]) * (p[0] - a[0]) > 1e-7) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...chain(sorted), ...chain(sorted.reverse())];
}

// Courses cross native panel subdivisions. Join adjacent coplanar convex
// pieces before the course cut, only when their hull adds no uncovered area.
export function mergeRoofSheets(sheets) {
  const groups = new Map();
  for (const f of sheets) {
    const key = [...f.normal, dot(f.normal, f.points[0])].map(quant).join('/') + '/' + f.record;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  }
  const result = [];
  for (const group of groups.values()) {
    const pieces = [];
    for (const face of group) {
      let joined = face;
      for (let i = 0; i < pieces.length;) {
        const other = pieces[i],
          boundary = hull([...joined.points, ...other.points]);
        if (Math.abs(area(boundary) - area(joined.points) - area(other.points)) > 0.00001) {
          i++;
          continue;
        }
        joined = { ...joined, points: boundary };
        pieces.splice(i, 1);
        i = 0;
      }
      pieces.push(joined);
    }
    result.push(...pieces);
  }
  return result;
}

// Split collinear edges at all endpoints: ARCH3D and the compound roof
// solver both produce T junctions. Only a convex fold gets a ridge, never
// a flat panel seam, a gable-wall flashing or an inward-draining valley.
export function roofJoints(sheets) {
  const lines = new Map(),
    edges = [];
  for (const f of sheets) {
    if (f.normal[1] <= 0.09 || f.normal[1] > 0.997) continue;
    const mid = centre(f.points);
    for (let i = 0; i < f.points.length; i++) {
      const a = f.points[i].slice(0, 3),
        b = f.points[(i + 1) % f.points.length].slice(0, 3),
        d = sub(b, a);
      if (dot(d, d) < 0.0001) continue;
      let axis = unit(d);
      if (axis.find((v) => Math.abs(v) > 0.001) < 0) axis = axis.map((v) => -v);
      const perpendicular = cross(axis, a),
        key = [...axis, ...perpendicular].map(quant).join('/');
      const line = lines.get(key) ?? { a, axis, runs: [] };
      lines.set(key, line);
      const u = dot(sub(a, line.a), line.axis),
        v = dot(sub(b, line.a), line.axis);
      line.runs.push({ l: Math.min(u, v), r: Math.max(u, v), face: f, mid });
    }
  }
  for (const { a, axis, runs } of lines.values()) {
    let previous;
    const append = (a, b, owners, mid) => {
      if (
        previous &&
        Math.hypot(...sub(previous.b, a)) < 0.001 &&
        previous.faces.length === owners.length &&
        owners.every((f) => previous.faces.some((p) => p.record === f.record && dot(p.normal, f.normal) > 0.99995))
      ) {
        previous.b = b;
        return;
      }
      previous = { a, b, faces: owners, mid };
      edges.push(previous);
    };
    const sorted = runs.flatMap((r) => [r.l, r.r]).sort((a, b) => a - b);
    const cuts = sorted.filter((v, i) => !i || v - sorted[i - 1] > 0.0001);
    for (let i = 1; i < cuts.length; i++) {
      const l = cuts[i - 1],
        r = cuts[i],
        middle = (l + r) / 2;
      if (r - l < 0.075) continue;
      const owners = runs.filter((t) => middle > t.l - 0.0005 && middle < t.r + 0.0005);
      const p = offset(a, axis, l),
        q = offset(a, axis, r);
      if (owners.length === 2) {
        const [u, v] = owners;
        if (dot(u.face.normal, v.face.normal) > 0.96 || dot(u.face.normal, sub(v.mid, p)) > -0.005) continue;
        append(p, q, [u.face, v.face], u.mid);
      } else if (owners.length === 1) {
        append(p, q, [owners[0].face], owners[0].mid);
      }
    }
  }
  return edges;
}

function finishCut(mesh, a, b, out, face, profile, record, peak) {
  const { straw, rows, relief } = profile,
    n = face.normal;
  const d = sub(b, a),
    axis = unit(d),
    pitch = Math.hypot(n[0], n[2]),
    step = (pitch * 2.4) / rows;
  const cuts = [0, 1],
    low = Math.min(a[1], b[1]),
    high = Math.max(a[1], b[1]);
  for (let k = Math.floor(low / step) + 1; k * step < high - 0.00001; k++) cuts.push((k * step - a[1]) / d[1]);
  cuts.sort((p, q) => p - q);
  const deep = straw && Math.abs(axis[1]) < 0.38;
  const underside = (p) => [
    p[0] - (deep ? 0.024 : 0) * out[0],
    p[1] - (deep ? 0.105 : 0),
    p[2] - (deep ? 0.024 : 0) * out[2],
  ];
  const cut = straw ? (mat['cut-thatch-eave'] ?? record) : record;
  const top = (p, k) => [p[0], Math.min(peak, p[1] + relief * (1 - Math.max(0, Math.min(1, p[1] / step - k)))), p[2]];
  for (let i = 1; i < cuts.length; i++) {
    const p = offset(a, d, cuts[i - 1]),
      q = offset(a, d, cuts[i]),
      k = Math.floor((p[1] + q[1]) / (2 * step));
    const pts = [top(p, k), top(q, k), underside(q), underside(p)];
    mesh.face(
      pts,
      out,
      (v, j) =>
        straw
          ? [dot(v, axis) / 1.6, j < 2 ? 0.04 : deep ? 0.95 : 0.3]
          : [dot(v, axis) / 2.8, (p[1] + q[1]) / (2 * pitch * 2.4) + (j < 2 ? 0.025 : -0.025) / rows],
      cut,
    );
  }
  if (deep) {
    const back = (p) => [p[0] - 0.12 * out[0], p[1] + (0.12 * dot(n, out)) / n[1], p[2] - 0.12 * out[2]];
    mesh.face(
      [underside(a), underside(b), back(b), back(a)],
      [0, -1, 0],
      (p, i) => [dot(p, axis) / 1.6, i < 2 ? 0.84 : 0.99],
      cut,
    );
  }
}

export function dressRoofJoints(mesh, edges, finish, form, variant, peak, limits) {
  for (const { a, b, faces, mid } of edges) {
    const record = roofMaterial(finish, form, variant, faces[0].record),
      profile = roofingProfile(record),
      { straw, tile, slate, width } = profile;
    const d = sub(b, a),
      axis = unit(d),
      length = Math.hypot(...d),
      out = unit([d[2], 0, -d[0]]);
    if (dot(out, sub(mid, a)) > 0) out.forEach((v, k) => (out[k] = -v));
    if (faces.length === 1) {
      finishCut(mesh, a, b, out, faces[0], profile, record, peak);
      continue;
    }
    const material =
      mat[straw ? 'bound-thatch-ridge' : tile ? 'pantile-ridge' : slate ? 'slate-ridge' : 'shake-ridge'] ?? record;
    const capLength = straw ? 1.15 : tile ? 0.52 : slate ? 0.43 : 0.62;
    const innerSign = (n) => (dot(n, out) > 0 ? 1 : -1);
    const crossSection = (p, w) => {
      if (w === 0) return Array(5).fill(p);
      const point = (side, amount, raise) => {
        const n = faces.find((f) => innerSign(f.normal) === side)?.normal ?? faces[0].normal;
        const x = out[0] * side * w * amount,
          z = out[2] * side * w * amount;
        return [
          Math.max(limits[0], Math.min(limits[1], p[0] + x)),
          Math.min(peak, p[1] - (n[0] * x + n[2] * z) / n[1] + raise),
          Math.max(limits[2], Math.min(limits[3], p[2] + z)),
        ];
      };
      return [
        point(-1, 1, -0.002),
        point(-1, 0.52, 0.061),
        [p[0], Math.min(peak, p[1] + (straw ? 0.11 : tile ? 0.085 : 0.071)), p[2]],
        point(1, 0.52, 0.061),
        point(1, 1, -0.002),
      ];
    };
    // At intersecting ridges the caps narrow to one point. No crossing
    // closed cylinders or overlapping coplanar runs at the ridge ends.
    const end = Math.min(0.18, length * 0.2),
      breaks = [0, end, length - end, length];
    const rows = breaks.map((s, i) =>
      crossSection(offset(a, axis, s), i === 0 || i === 3 ? 0 : Math.min(width, length * 0.28)),
    );
    const vertical = [0.02, 0.24, 0.5, 0.76, 0.98];
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 4; j++) {
        const pts = [rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]];
        mesh.face(
          pts,
          [0, 1, 0],
          (_, idx) => [
            (dot(a, axis) + (idx === 1 || idx === 2 ? breaks[i + 1] : breaks[i])) / capLength,
            vertical[idx < 2 ? j : j + 1],
          ],
          material,
        );
      }
  }
}
