import { clip, dot, sub, unit } from './stonefallsGeometryMesh.js';
import { facadeBasis, nativeLights } from './stonefallsGeometryOpenings.js';
import { planRoofDeck } from './stonefallsRoofPlan.js';

// ARCH3D uses wall and terrace charts on these horizontal room ceilings.
// The small horizontal pieces of the 9:0 and 9:2 battlements are masonry.
const deckCharts = new Set(['171:3', '116:3', '160:3', '9:4']);
const tolerance = 0.0001;
const signedArea = (poly) =>
  poly.reduce((sum, p, i) => {
    const q = poly[(i + 1) % poly.length];
    return sum + p[0] * q[2] - q[0] * p[2];
  }, 0) / 2;
const area = (poly) => Math.abs(signedArea(poly));
function sides(poly) {
  const sign = Math.sign(signedArea(poly));
  return poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length];
    return (p) => sign * ((b[0] - a[0]) * (p[2] - a[2]) - (b[2] - a[2]) * (p[0] - a[0]));
  });
}

// Keep the pieces outside an existing pitched roof's vertical projection.
// Several roof faces can jointly shelter one walking surface (e.g. 340).
function uncovered(pieces, roof) {
  const outside = [],
    tests = sides(roof);
  for (let poly of pieces) {
    for (const distance of tests) {
      const rest = clip(poly, (p) => -distance(p));
      if (area(rest) > tolerance) outside.push(rest);
      poly = clip(poly, distance);
      if (area(poly) < tolerance) break;
    }
  }
  return outside;
}

// Portion of the outer wall's horizontal span above this wing. The outward
// probe distinguishes an abutment from an unrelated wall on the next wing.
function wallSpans(polys, walls, level, offset) {
  const result = [];
  for (const wall of walls) {
    const { points, normal } = wall,
      cuts = [];
    for (let i = 0; i < points.length; i++) {
      const a = points[i],
        b = points[(i + 1) % points.length];
      if (a[1] > level === b[1] > level) continue;
      const t = (level - a[1]) / (b[1] - a[1]);
      cuts.push([a[0] + t * (b[0] - a[0]), level, a[2] + t * (b[2] - a[2])]);
    }
    if (cuts.length !== 2) continue;
    const [a, b] = cuts,
      spans = [];
    const probe = (p) => [p[0] + offset * normal[0], level, p[2] + offset * normal[2]];
    for (const poly of polys) {
      let lo = 0,
        hi = 1;
      for (const d of sides(poly)) {
        const u = d(probe(a)),
          v = d(probe(b));
        if (u < 0 && v < 0) {
          hi = 0;
          break;
        }
        if (u < 0) lo = Math.max(lo, u / (u - v));
        if (v < 0) hi = Math.min(hi, u / (u - v));
      }
      if (hi - lo > tolerance) spans.push([lo, hi]);
    }
    const merged = [];
    for (const [lo, hi] of spans.sort((s, t) => s[0] - t[0])) {
      const last = merged.at(-1);
      if (last && lo < last[1] + tolerance) last[1] = Math.max(last[1], hi);
      else merged.push([lo, hi]);
    }
    const point = (t) => [a[0] + t * (b[0] - a[0]), level, a[2] + t * (b[2] - a[2])];
    for (const [lo, hi] of merged) result.push({ a: point(lo), b: point(hi), wall });
  }
  return result;
}

// Inset ceilings under a parapet (462) or a deep eave (111) can lie a bay
// inside the supporting walls. A point inside that storey sees the backs
// of the exterior walls in every direction; a canopy on posts is open.
function enclosedBelow(poly, walls, level) {
  const centre = poly.reduce((p, q) => [p[0] + q[0] / poly.length, p[1] + q[2] / poly.length], [0, 0]);
  const dirs = [
    [1, 0.11],
    [-1, -0.11],
    [-0.13, 1],
    [0.13, -1],
  ];
  return dirs.every(([dx, dz]) => {
    let nearest = Infinity,
      outward = false;
    for (const f of walls) {
      const { normal: n, points } = f,
        dotXZ = dx * n[0] + dz * n[2];
      if (Math.abs(dotXZ) < tolerance) continue;
      const distance = ((points[0][0] - centre[0]) * n[0] + (points[0][2] - centre[1]) * n[2]) / dotXZ;
      if (distance <= 0 || distance >= nearest) continue;
      const at = [centre[0] + dx * distance, level, centre[1] + dz * distance];
      const tangent = [n[2], 0, -n[0]];
      let plus = false,
        minus = false;
      for (let i = 0; i < points.length; i++) {
        const a = points[i],
          b = points[(i + 1) % points.length];
        const edge = dot(sub(b, a), tangent) * (at[1] - a[1]) - (b[1] - a[1]) * dot(sub(at, a), tangent);
        plus ||= edge > tolerance;
        minus ||= edge < -tolerance;
      }
      if (plus && minus) continue;
      nearest = distance;
      outward = dotXZ > 0;
    }
    return outward;
  });
}

function leanTo(polys, base, abutments, doors, record) {
  if (!abutments.length || doors.some((d) => d.type === 1 && Math.abs(d.vert1.y - base) < 0.14)) return null;
  const n = abutments[0].wall.normal,
    origin = abutments[0].a;
  if (abutments.some(({ a, wall }) => dot(n, wall.normal) < 0.999 || Math.abs(dot(n, sub(a, origin))) > 0.01))
    return null;
  const depth = (p) => dot(n, sub(p, origin)),
    vertices = polys.flat();
  const run = Math.max(...vertices.map(depth));
  if (run < 0.8 || Math.min(...vertices.map(depth)) < -0.015) return null;
  const tangent = [n[2], 0, -n[0]],
    ts = vertices.map((p) => dot(p, tangent));
  const width = Math.max(...ts) - Math.min(...ts);
  if (Math.abs(run * width - polys.reduce((s, p) => s + area(p), 0)) > 0.02) return null;
  const along = abutments.reduce((s, { a, b }) => s + Math.hypot(b[0] - a[0], b[2] - a[2]), 0);
  if (Math.abs(along - width) > 0.02) return null;
  let clearance = Infinity;
  for (const { a, b, wall } of abutments) {
    const s = [dot(a, tangent), dot(b, tangent)].sort((u, v) => u - v);
    for (const light of nativeLights(wall, facadeBasis(wall))) {
      if (light.r > s[0] && light.l < s[1] && light.head > base)
        clearance = Math.min(clearance, light.sill - base - 0.22);
    }
    clearance = Math.min(clearance, Math.max(...wall.points.map((p) => p[1])) - base - 0.12);
  }
  const eave = base + 0.14,
    pitch = Math.min(0.48, (clearance - 0.14) / run);
  if (pitch < 0.25) return null;
  const h = (p) => eave + pitch * (run - depth(p)),
    normal = unit([n[0] * pitch, 1, n[2] * pitch]);
  const ramp = (p) => [p[0], h(p), p[2]];
  const surfaces = polys.map((poly) => ({ points: poly.map(ramp), normal, record, kind: 'cover' }));
  // Return the exterior finish up both cheeks. Only the raking verge and
  // the exposed eave are timber. The planks run parallel to their cut.
  const tMin = Math.min(...ts),
    tMax = Math.max(...ts),
    t0 = dot(origin, tangent);
  const corner = (s, d) => [
    origin[0] + (s - t0) * tangent[0] + d * n[0],
    base,
    origin[2] + (s - t0) * tangent[2] + d * n[2],
  ];
  const p = [corner(tMin, 0), corner(tMin, run), corner(tMax, run), corner(tMax, 0)];
  for (const [i, out] of [
    [0, tangent.map((v) => -v)],
    [1, n],
    [2, tangent],
  ]) {
    const a = p[i],
      b = p[i + 1],
      topA = ramp(a),
      topB = ramp(b);
    if (i === 1) {
      surfaces.push({ points: [a, b, topB, topA], normal: out, kind: 'wallPlate', record });
      continue;
    }
    const under = (point) => [point[0], point[1] - 0.14, point[2]],
      lowerA = under(topA),
      lowerB = under(topB);
    const highAtA = lowerA[1] > lowerB[1];
    surfaces.push({
      points: highAtA ? [a, b, lowerA] : [a, b, lowerB],
      normal: out,
      kind: 'wingWall',
      record,
      paintArchive: abutments[0].wall.archive,
      paintRecord: 1,
    });
    surfaces.push({
      points: [lowerA, lowerB, topB, topA],
      normal: out,
      axis: unit(sub(topB, topA)),
      kind: 'gableBoard',
      record,
    });
  }
  return surfaces;
}

// Bend the exposed apron over the individual pitches, stopping at an upper
// door's landing. Its high edge laps the wall and its low edge sheds water
// onto the tiles. The diagonal seam between two hips has no overlapping foil.
function counterflashing(abutments, wing, record) {
  const surfaces = [],
    width = 0.16,
    rise = 0.13,
    lip = 0.016;
  for (const { a, b, wall } of abutments) {
    const n = wall.normal;
    const step = (p, d) => [p[0] + d * n[0], p[1], p[2] + d * n[2]];
    const strip = [step(a, 0.004), step(b, 0.004), step(b, width), step(a, width)];
    for (const f of wing) {
      if (f.kind !== 'cover') continue;
      const { normal, points } = f;
      const patch = sides(points).reduce((p, d) => clip(p, d), strip);
      if (area(patch) < tolerance) continue;
      const gradient = (rise - lip) / (width - 0.004);
      const sheet = patch.map((p) => {
        const height =
          points[0][1] - (normal[0] * (p[0] - points[0][0]) + normal[2] * (p[2] - points[0][2])) / normal[1];
        const distance = (p[0] - a[0]) * n[0] + (p[2] - a[2]) * n[2];
        return [p[0], height + rise - gradient * (distance - 0.004), p[2]];
      });
      surfaces.push({
        points: sheet,
        normal: unit([normal[0] / normal[1] + gradient * n[0], 1, normal[2] / normal[1] + gradient * n[2]]),
        kind: 'flashing',
        record,
      });
    }
  }
  return surfaces;
}

export function planCoveredWings(faces, doors = []) {
  const levels = new Map(),
    replaced = new Set(),
    surfaces = [];
  for (const f of faces) {
    const h = f.points[0][1];
    if (f.normal[1] < 0.999 || h < 2.2 || !deckCharts.has(f.archive + ':' + f.record) || area(f.points) < 0.08)
      continue;
    if (!levels.has(h)) levels.set(h, []);
    levels.get(h).push(f);
  }
  if (!levels.size) return { surfaces, replaced, height: -Infinity };
  const roofs = faces.filter((f) => f.archive % 100 === 69 && f.normal[1] > 0.03);
  const walls = faces.filter((f) => Math.abs(f.normal[1]) < 0.04);
  const record = roofs.find((f) => f.normal[1] < 0.999)?.record ?? 3;
  for (const [base, panels] of levels) {
    const shadows = roofs
      .map((f) => clip(f.points, (p) => p[1] - base + 0.02))
      .filter((poly) => area(poly) > tolerance);
    const visible = panels.filter((f) => {
      let open = [f.points];
      for (const poly of shadows) {
        open = uncovered(open, poly);
        if (!open.length) break;
      }
      return open.reduce((s, p) => s + area(p), 0) > 0.04 && enclosedBelow(f.points, walls, base - 0.24);
    });
    if (!visible.length) continue;
    const polys = visible.map((f) => f.points);
    const abutments = wallSpans(polys, walls, base + 0.24, 0.022);
    const wing = leanTo(polys, base, abutments, doors, record) ?? planRoofDeck(polys, base, record, doors, walls);
    for (const f of visible) replaced.add(f);
    surfaces.push(...wing, ...counterflashing(abutments, wing, record));
  }
  const height = Math.max(-Infinity, ...surfaces.flatMap((f) => f.points.map((p) => p[1])));
  return { surfaces, replaced, height };
}
