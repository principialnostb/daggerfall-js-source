import { clip, dot, quad } from './stonefallsGeometryMesh.js';
import { facadeBasis, nativeLights } from './stonefallsGeometryOpenings.js';

function area(poly) {
  let sum = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length];
    sum += a[0] * b[1] - b[0] * a[1];
  }
  return sum * 0.5;
}

function supportedByWall(rect, panels) {
  // Subtract real coplanar wall polygons from the space each pair needs.
  // An ARCH3D window tile can end beside its jamb even when the adjoining
  // plain panel continues for metres. A doorway does not provide support.
  let uncovered = [rect];
  for (const panel of panels) {
    const rest = [];
    for (const piece of uncovered) {
      let inside = piece;
      for (let i = 0; i < panel.length && inside.length >= 3; i++) {
        const a = panel[i],
          b = panel[(i + 1) % panel.length];
        const distance = (p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
        const outside = clip(inside, (p) => -distance(p));
        if (outside.length >= 3 && Math.abs(area(outside)) > 1e-5) rest.push(outside);
        inside = clip(inside, distance);
      }
    }
    uncovered = rest;
    if (!uncovered.length) return true;
  }
  return false;
}

function clearInFront(room, basis, faces, reach, bounds) {
  for (const [s, h] of room) {
    const tip = basis.position(s, h, reach);
    if (tip.some((p, i) => p < bounds[i][0] || p > bounds[i][1])) return false;
  }
  const [left, bottom] = room[0],
    [right, top] = room[2];
  const front = dot(basis.position(0, 0), basis.normal);
  const planes = [
    (p) => dot(p, basis.normal) - front - 0.012,
    (p) => reach + front - dot(p, basis.normal),
    (p) => dot(p, basis.horizontal) - left,
    (p) => right - dot(p, basis.horizontal),
    (p) => p[1] - bottom,
    (p) => top - p[1],
  ];
  return faces.every(({ points }) => {
    if (planes.some((inside) => points.every((p) => inside(p) < 0))) return true;
    let part = points;
    for (const inside of planes) {
      part = clip(part, inside);
      if (!part.length) return true;
    }
    return false;
  });
}

export function wallOpenings(walls, variant, faces = walls) {
  const layouts = new Map(),
    planes = new Map();
  const allowsShutters = variant === 0 || variant === 5;
  for (const face of walls) {
    const basis = facadeBasis(face),
      lights = nativeLights(face, basis);
    layouts.set(face, { basis, lights });
    const key = [...face.normal, dot(face.normal, face.points[0])].map((v) => Math.round(v * 1000)).join(',');
    if (!planes.has(key)) planes.set(key, { basis, panels: [], lights: [], eligible: [] });
    const group = planes.get(key);
    group.lights.push(...lights);
    if (!allowsShutters) continue;
    const panel = face.points.map((p) => [dot(p, basis.horizontal), p[1]]);
    group.panels.push(area(panel) < 0 ? panel.reverse() : panel);
    if ([12, 14, 26, 38, 64].includes(face.archive % 100)) group.eligible.push(...lights);
  }
  for (const { lights } of planes.values()) {
    const sorted = [...lights].sort((a, b) => a.l - b.l);
    for (let i = 0; i < sorted.length; i++) {
      const a = sorted[i];
      for (let j = i + 1; j < sorted.length; j++) {
        const b = sorted[j],
          gap = b.l - a.r;
        if (gap > 0.4) break;
        if (gap < 0 || Math.abs(a.sill - b.sill) > 0.08) continue;
        const extension = Math.max(0, gap / 2 - 0.013);
        a.rightWing = Math.min(a.rightWing ?? Infinity, extension);
        b.leftWing = Math.min(b.leftWing ?? Infinity, extension);
      }
    }
  }
  if (!allowsShutters) return layouts;
  const bounds = [
    [Infinity, -Infinity],
    [Infinity, -Infinity],
    [Infinity, -Infinity],
  ];
  for (const { points } of faces)
    for (const p of points)
      for (let axis = 0; axis < 3; axis++) {
        bounds[axis][0] = Math.min(bounds[axis][0], p[axis]);
        bounds[axis][1] = Math.max(bounds[axis][1], p[axis]);
      }
  for (const { basis, panels, lights, eligible } of planes.values()) {
    const dressedStoreys = new Set();
    for (const light of eligible) {
      const { l, r, sill, head } = light,
        width = r - l,
        storey = Math.floor(sill / 3.225);
      if (dressedStoreys.has(storey) || width < 0.65 || width > 1.55 || head - sill < 0.64) continue;
      const jamb = Math.min(0.135, width * 0.145) + 0.035,
        leaf = width * 0.47;
      for (const cosine of [1, 0.62, 0.45]) {
        const left = l - jamb - leaf * cosine,
          right = r + jamb + leaf * cosine;
        const room = quad(left - 0.1, sill - 0.08, right + 0.1, head + 0.095);
        if (
          lights.some(
            (other) =>
              other !== light &&
              other.head > sill - 0.2 &&
              other.sill < head + 0.2 &&
              other.r > left - 0.28 &&
              other.l < right + 0.28,
          )
        )
          continue;
        if (!supportedByWall(room, panels)) continue;
        const sine = Math.sqrt(1 - cosine * cosine);
        if (sine && !clearInFront(room, basis, faces, leaf * sine + 0.1, bounds)) continue;
        light.shutters = { jamb, leaf, cosine, sine };
        dressedStoreys.add(storey);
        break;
      }
    }
  }
  return layouts;
}
