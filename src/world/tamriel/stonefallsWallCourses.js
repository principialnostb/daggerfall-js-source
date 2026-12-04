import { dot } from './stonefallsGeometryMesh.js';

export const PLINTH_TOP = 0.53;
const tolerance = 0.001;
const key = (v) => v.map((x) => Math.round(x / tolerance)).join(',');
const planeKey = ({ normal, points }) => key([...normal, dot(normal, points[0])]);

// Intersect the actual wall panels with a level. The RMB mesh often divides
// even a straight elevation into a dozen pieces on different materials.
function section(points, horizontal, level) {
  const hits = [];
  for (let i = 0; i < points.length; i++) {
    const a = points[i],
      b = points[(i + 1) % points.length];
    const aboveA = a[1] > level,
      aboveB = b[1] > level;
    if (aboveA === aboveB) continue;
    const av = dot(a, horizontal),
      bv = dot(b, horizontal);
    hits.push(av + ((bv - av) * (level - a[1])) / (b[1] - a[1]));
  }
  return hits.length ? [Math.min(...hits), Math.max(...hits)] : null;
}

function contiguous(intervals) {
  const spans = [];
  for (const [l, r] of intervals.sort((a, b) => a[0] - b[0])) {
    const last = spans.at(-1);
    if (last && last[1] + tolerance >= l) last[1] = Math.max(last[1], r);
    else spans.push([l, r]);
  }
  return spans;
}

function traces(walls, doors, openings, bottom, top) {
  const planes = new Map(),
    runs = [],
    ends = new Map();
  for (const wall of walls) {
    // Keep freestanding steps and raised landings at their own ground line.
    if (bottom === 0 && (!wall.points.some((p) => p[1] < 0.06) || wall.points.every((p) => p[1] < top))) continue;
    const { basis, lights } = openings.get(wall);
    const span = section(wall.points, basis.horizontal, (bottom + top) / 2);
    if (!span) continue;
    const k = planeKey(wall);
    if (!planes.has(k)) planes.set(k, { basis, spans: [], gaps: [] });
    const plane = planes.get(k);
    plane.spans.push(span);
    for (const { l, r, sill, head } of lights)
      if (sill - 0.14 < top && head + 0.14 > bottom) plane.gaps.push([l - 0.18, r + 0.18]);
  }
  for (const door of doors) {
    const plane = planes.get(planeKey(door));
    if (!plane || door.points.every((p) => p[1] <= bottom) || door.points.every((p) => p[1] >= top)) continue;
    const ss = door.points.map((p) => dot(p, plane.basis.horizontal));
    plane.gaps.push([Math.min(...ss) - 0.082, Math.max(...ss) + 0.082]);
  }
  for (const { basis, spans, gaps } of planes.values()) {
    let solid = contiguous(spans);
    for (const [l, r] of contiguous(gaps)) {
      solid = solid.flatMap(([a, b]) =>
        r <= a || l >= b
          ? [[a, b]]
          : [
              [a, l],
              [r, b],
            ].filter(([x, y]) => y - x > tolerance),
      );
    }
    for (const [l, r] of solid) {
      if (r - l < tolerance) continue;
      const joints = [l, r].map((s) => {
        const p = basis.position(s, 0),
          k = key([p[0], p[2]]);
        const joint = { p, normal: basis.normal, offset: basis.normal };
        if (!ends.has(k)) ends.set(k, []);
        ends.get(k).push(joint);
        return joint;
      });
      runs.push({ joints, basis });
    }
  }
  for (const group of ends.values()) {
    if (group.length !== 2) continue;
    const [a, b] = group,
      cos = dot(a.normal, b.normal);
    if (cos < -0.85) continue;
    // Intersection of the two offset planes, for both outward and re-entrant
    // corners. The cap and the front course use the very same mitre.
    const offset = a.normal.map((v, i) => (v + b.normal[i]) / (1 + cos));
    a.offset = b.offset = offset;
    a.joined = b.joined = true;
  }
  return runs;
}

function course(mesh, runs, profile, finish, plinth) {
  const point = (joint, h, out) => [joint.p[0] + joint.offset[0] * out, h, joint.p[2] + joint.offset[2] * out];
  for (const {
    joints: [a, b],
    basis,
  } of runs) {
    for (let i = 1; i < profile.length; i++) {
      const [y0, d0] = profile[i - 1],
        [y1, d1] = profile[i];
      const normal = [basis.normal[0] * (y1 - y0), d0 - d1, basis.normal[2] * (y1 - y0)];
      const field = plinth && i === 1;
      mesh.face(
        [point(a, y0, d0), point(b, y0, d0), point(b, y1, d1), point(a, y1, d1)],
        normal,
        (p) => [
          dot(p, basis.horizontal) / (field ? 2.7 : 1.55),
          field ? p[1] / 2.0 : (p[1] - dot(p, basis.normal)) / 0.52,
        ],
        field ? finish.foundation : finish.sill,
      );
    }
    for (const [joint, sign] of [
      [a, -1],
      [b, 1],
    ]) {
      if (joint.joined) continue;
      const back = point(joint, profile[0][0], 0);
      for (let i = 1; i < profile.length; i++) {
        mesh.face(
          [back, point(joint, ...profile[i - 1]), point(joint, ...profile[i])],
          basis.horizontal.map((x) => x * sign),
          (p) => [dot(p, basis.normal) / 0.9, p[1] / 1.25],
          finish.stone,
        );
      }
    }
  }
}

export function dressWallCourses(mesh, walls, faces, openings, finish, form) {
  const doors = faces.filter((f) => f.archive % 100 === 74 && Math.abs(f.normal[1]) < 0.08);
  const plinth = traces(walls, doors, openings, 0, PLINTH_TOP);
  // The battered face carries the corner stones (36 mm) and posts (40 mm).
  // A bevel below the coping and a sloping weather edge read in grazing light.
  course(
    mesh,
    plinth,
    [
      [0, 0.105],
      [0.435, 0.093],
      [0.453, 0.118],
      [0.507, 0.118],
      [PLINTH_TOP, 0.099],
      [PLINTH_TOP, 0],
    ],
    finish,
    true,
  );
  if (form !== 245 || finish.timbered) return;
  const eave = Math.max(...walls.flatMap((f) => f.points.map((p) => p[1])));
  for (let level = 3.225; level < eave - 2.7; level += 3.225) {
    const lower = level - 0.17,
      upper = level - 0.045;
    const runs = traces(walls, doors, openings, lower, upper);
    // At a storey the band turns onto an adjoining elevation. Higher up the
    // two isolated gable triangles end against the slates on both sides.
    // Keep pieces interrupted by a window if their elevation still returns.
    const turning = new Set(
      runs.filter(({ joints }) => joints.some((joint) => joint.joined)).map(({ basis }) => basis),
    );
    course(
      mesh,
      runs.filter(({ basis }) => turning.has(basis)),
      [
        [lower, 0],
        [lower + 0.04, 0.07],
        [upper - 0.02, 0.07],
        [upper, 0],
      ],
      finish,
      false,
    );
  }
}
