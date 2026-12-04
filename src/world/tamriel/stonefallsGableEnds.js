import { cross, dot, sub, unit } from './stonefallsGeometryMesh.js';

const same = (a, b) => a.slice(0, 3).every((v, k) => Math.abs(v - b[k]) < 0.007);
const mid = (a, b, t) => a.slice(0, 3).map((v, k) => v + t * (b[k] - v));

// 202/203 and related houses fold three triangles over a real gable wall.
// The flat raised hem sticks almost two metres past the glazing. Let the
// two main slopes run out onto timber purlins with a swept verge instead.
export function refitGableEnds(faces, roofs) {
  const replaced = new Set(),
    surfaces = [];
  for (const cap of roofs) {
    if (cap.points.length !== 3 || cap.normal[1] < 0.35 || cap.normal[1] > 0.52) continue;
    const [a, b, apex] = [...cap.points].sort((p, q) => p[1] - q[1]);
    if (Math.abs(a[1] - b[1]) > 0.015 || apex[1] - b[1] < 2) continue;
    const n = unit([cap.normal[0], 0, cap.normal[2]]),
      side = [n[2], 0, -n[0]];
    const gable = faces.find(
      (f) =>
        f.points.length === 3 &&
        dot(f.normal, n) > 0.995 &&
        f.points.some(
          (p) => Math.hypot(p[0] - apex[0], p[2] - apex[2]) < 0.04 && apex[1] - p[1] > 0.15 && apex[1] - p[1] < 0.55,
        ),
    );
    if (!gable) continue;
    const projection = (p) => dot(sub(p.slice(0, 3), apex), n);
    const depth = projection(a);
    if (depth < 1 || depth > 2.6) continue;
    const cheeks = [a, b].map((knee) =>
      roofs.find(
        (f) =>
          f !== cap &&
          f.points.length === 3 &&
          f.normal[1] > 0.4 &&
          f.points.some((p) => same(p, apex)) &&
          f.points.some((p) => same(p, knee)) &&
          f.points.some((p) => p[1] < knee[1] - 0.65),
      ),
    );
    if (cheeks.some((f) => !f)) continue;
    const feet = cheeks.map((f) => f.points.reduce((low, p) => (p[1] < low[1] ? p : low)));
    const half = Math.max(...feet.map((p) => Math.abs(dot(sub(p.slice(0, 3), apex), side))));
    for (const f of [cap, ...cheeks]) replaced.add(f);
    for (const f of faces) {
      if (!(f.archive === 0 && (f.record === 74 || f.record === 75)) && !(f.archive % 100 === 71 && f.record === 4))
        continue;
      if (
        f.normal[1] >= 0 ||
        f.points.some((p) => projection(p) < -0.04 || Math.abs(dot(sub(p.slice(0, 3), apex), side)) > half + 0.035)
      )
        continue;
      if (f.points.some((p) => projection(p) > 0.65)) replaced.add(f);
    }
    const move = (p, d, h = 0) => [p[0] + d * n[0], p[1] + h, p[2] + d * n[2]];
    const onWall = (p) => move(p, -projection(p));
    const put = (points, normal, kind, axis) => surfaces.push({ points, normal, kind, record: cap.record, axis });
    const lower = (p) => move(p, 0, -0.17);
    const tip = move(apex, depth);
    for (const foot of feet) {
      const heel = move(foot, Math.max(0, 0.52 - projection(foot)));
      const top = [foot, apex, tip, heel],
        run = unit(sub(heel, tip)),
        normal = unit(cross(sub(apex.slice(0, 3), foot), sub(tip, foot)));
      if (normal[1] < 0) normal.forEach((v, k) => (normal[k] = -v));
      put(top, normal, 'cover');
      // The old roof's inner heel is already 20 cm forward of the wall.
      // Take the underside back to the masonry plane all along the rake.
      put(
        [onWall(lower(foot)), onWall(lower(apex)), lower(tip), lower(heel)],
        normal.map((v) => -v),
        'gableSoffit',
        unit(sub(foot.slice(0, 3), apex)),
      );
      put([heel, tip, lower(tip), lower(heel)], n, 'gableRake', run);
      put(
        [foot, heel, lower(heel), lower(foot)],
        normal.map((v, k) => (k === 1 ? 0 : v)),
        'gableRake',
        n,
      );
      const wallBase = gable.points.reduce((m, p) =>
        Math.hypot(p[0] - foot[0], p[2] - foot[2]) < Math.hypot(m[0] - foot[0], m[2] - foot[2]) ? p : m,
      );
      const wallTop = gable.points.reduce((m, p) => (p[1] > m[1] ? p : m));
      // Board the small wedge between the original masonry and rafters.
      put(
        [wallTop, wallBase, onWall(lower(foot)), onWall(lower(apex))],
        n,
        'gableBoard',
        unit(sub(foot.slice(0, 3), apex)),
      );
      for (const t of foot === feet[0] ? [0, 0.38, 0.74] : [0.38, 0.74]) {
        const outer = mid(tip, heel, t),
          end = move(outer, -0.12, -0.17),
          begin = move(end, -projection(end) - 0.03);
        const corner = (p, s, h) => [p[0] + side[0] * s, p[1] + h, p[2] + side[2] * s];
        const w = 0.08,
          h = 0.16;
        const strip = (p, s) => [corner(p, s, 0), corner(p, s, -h)];
        for (const s of [-w, w])
          put(
            [...strip(begin, s), ...strip(end, s).reverse()],
            side.map((v) => v * Math.sign(s)),
            'gableBoard',
            n,
          );
        put(
          [corner(begin, -w, -h), corner(begin, w, -h), corner(end, w, -h), corner(end, -w, -h)],
          [0, -1, 0],
          'gableBoard',
          n,
        );
        put([...strip(end, -w), ...strip(end, w).reverse()], n, 'gableBoard', side);
      }
    }
  }
  return { replaced, surfaces };
}
