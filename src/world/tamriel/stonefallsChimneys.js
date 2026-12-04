import { MeshBuilder } from '../detStandIns.js';
import { invertAffine } from '../prefabColliders.js';
import { transformPoint } from '../mat4.js';
import { cross, sub, unit } from './stonefallsGeometryMesh.js';
import { STONEFALLS_ARCHIVE, STONEFALLS_MATERIAL, stonefallsFinish } from './stonefallsMaterials.js';

// Beautiful Villages/Beautiful Cities supply a complete stack as separate
// breast, flue sections and cap. A cap records the axis of one hearth.
export const isStonefallsFlue = (id) => id === 45074 || id === 45076 || id === 45077;
export function chimneyCapsByLot(placements) {
  const lots = new Map();
  for (const p of placements) {
    if (p.modelIdNum !== 45077 || !Number.isInteger(p.recordIndex)) continue;
    if (!lots.has(p.recordIndex)) lots.set(p.recordIndex, []);
    lots.get(p.recordIndex).push(p.matrix);
  }
  return lots;
}

const roofCache = new WeakMap();
function roofTriangles(model, finish) {
  if (roofCache.has(model)) return roofCache.get(model);
  const sheets = new Set([finish.thatch, finish.shingles, finish.tile, finish.slate]);
  const triangles = [],
    { indices, positions: p, normals } = model;
  for (const group of model.subMeshes) {
    if (group.textureArchive !== STONEFALLS_ARCHIVE || !sheets.has(group.textureRecord)) continue;
    const end = group.startIndex + group.primitiveCount * 3;
    for (let i = group.startIndex; i < end; i += 3) {
      const a = indices[i] * 3,
        b = indices[i + 1] * 3,
        c = indices[i + 2] * 3;
      if (normals[a + 1] <= 0.1) continue;
      const x = p[a],
        y = p[a + 1],
        z = p[a + 2],
        ux = p[b] - x,
        uz = p[b + 2] - z,
        vx = p[c] - x,
        vz = p[c + 2] - z;
      const det = ux * vz - uz * vx;
      if (Math.abs(det) < 1e-8) continue;
      triangles.push({
        x,
        y,
        z,
        ux,
        uz,
        vx,
        vz,
        uy: p[b + 1] - y,
        vy: p[c + 1] - y,
        det,
        cx: x + (ux + vx) / 3,
        cz: z + (uz + vz) / 3,
      });
    }
  }
  roofCache.set(model, triangles);
  return triangles;
}

function roofHeight(triangles, x, z) {
  let height = -Infinity;
  for (const t of triangles) {
    const dx = x - t.x,
      dz = z - t.z;
    const u = (dx * t.vz - dz * t.vx) / t.det,
      v = (dz * t.ux - dx * t.uz) / t.det;
    if (u >= -1e-6 && v >= -1e-6 && u + v <= 1.000001) height = Math.max(height, t.y + u * t.uy + v * t.vy);
  }
  return height;
}

const corners = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
];
const flashingRadius = 0.39,
  shaftRadius = 0.29;
function findSeat(roof, x, z, others, fixed = false) {
  // Sample the perimeter as well as the centre. A single downward ray
  // will fit a chimney halfway off an eave or across a storey-height step.
  const seat = (cx, cz) => {
    const clearance = 2 * flashingRadius + 0.12;
    if (others.some((s) => Math.abs(s.x - cx) < clearance && Math.abs(s.z - cz) < clearance)) return null;
    const centre = roofHeight(roof, cx, cz);
    if (!Number.isFinite(centre)) return null;
    for (const [dx, dz] of corners) {
      const edge = roofHeight(roof, cx + dx * 0.53, cz + dz * 0.53);
      if (!Number.isFinite(edge) || Math.abs(edge - centre) > 1.05) return null;
    }
    const ringHeights = (radius) => corners.map(([dx, dz]) => roofHeight(roof, cx + dx * radius, cz + dz * radius));
    const outer = ringHeights(flashingRadius),
      inner = ringHeights(shaftRadius);
    if ([...outer, ...inner].some((h) => !Number.isFinite(h) || Math.abs(h - centre) > 0.85)) return null;
    // At a ridge the four corners may all be supported while the peak cuts
    // through the middle of the stack. A folded iron flashing sits on one
    // pitch, including at midpoints on either side of a valley or a junction.
    const tolerance = 0.035;
    for (let i = 0; i < 4; i++) {
      const next = (i + 1) % 4;
      const dx = (corners[i][0] + corners[next][0]) / 2,
        dz = (corners[i][1] + corners[next][1]) / 2;
      const edge = roofHeight(roof, cx + flashingRadius * dx, cz + flashingRadius * dz);
      if (
        !Number.isFinite(edge) ||
        Math.abs(edge - (outer[i] + outer[next]) / 2) > tolerance ||
        Math.abs(centre - (outer[i] + outer[(i + 2) % 4]) / 2) > tolerance
      )
        return null;
    }
    return { x: cx, z: cz, outer, inner };
  };
  let best = seat(x, z);
  if (best || fixed) return best;
  for (const radius of [0.35, 0.7, 1.05, 1.4, 1.9, 2.5]) {
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 8;
      best = seat(x + radius * Math.cos(a), z + radius * Math.sin(a));
      if (best) return best;
    }
  }
  const distanceToHearth = (face) => (face.cx - x) ** 2 + (face.cz - z) ** 2;
  for (const face of [...roof].sort((a, b) => distanceToHearth(a) - distanceToHearth(b))) {
    best = seat(face.cx, face.cz);
    if (best) return best;
  }
  return null;
}

function buildStack(mesh, seat, variant, shared) {
  const { x, z, outer, inner } = seat,
    h = Math.max(...inner);
  const art = STONEFALLS_MATERIAL,
    brick = [STONEFALLS_ARCHIVE, [art['kiln-brick'], art['basalt-courses'], art['ochre-brick']][variant % 3]];
  const coping = [STONEFALLS_ARCHIVE, art.sill],
    lead = [STONEFALLS_ARCHIVE, art.iron];
  const ring = (w, level) =>
    corners.map(([dx, dz], i) => [x + dx * w, Array.isArray(level) ? level[i] : level, z + dz * w]);
  const join = (lower, upper, tex) => {
    for (let i = 0; i < 4; i++) {
      const k = (i + 1) % 4,
        a = lower[i],
        b = lower[k],
        c = upper[k],
        d = upper[i];
      // Traverse each ring counter-clockwise in plan, normal to the outside.
      const normal = unit(cross(sub(d, a), sub(b, a)));
      const uv = (p) => [(i % 2 ? p[2] - z : p[0] - x) / 2.0, (p[1] - h) / 2.0];
      const uvTop = (p) => [(p[0] - x) / 1.2, (p[2] - z) / 1.2];
      mesh.quad(tex, a, b, c, d, normal, [a, b, c, d].map(Math.abs(normal[1]) > 0.65 ? uvTop : uv));
    }
  };
  const edge = ring(
    flashingRadius,
    outer.map((y) => y - 0.055),
  );
  const shoe = ring(
    shaftRadius,
    inner.map((y) => y + 0.085),
  );
  const bodyTop = ring(shaftRadius, h + 0.87),
    apron = ring(0.36, h + 0.92),
    lip = ring(0.36, h + 1.01),
    opening = ring(0.19, h + 1.01),
    well = ring(0.19, h + 0.88);
  join(edge, shoe, lead);
  join(shoe, bodyTop, brick);
  join(bodyTop, apron, coping);
  join(apron, lip, coping);
  join(lip, opening, coping);
  join(opening, well, lead);
  mesh.quad(lead, ...well, [0, 1, 0]);
  // Two neighbouring hearths share the same masonry above the roof. Both
  // smoke channels continue up to the coping, with the feather below its lip.
  if (shared) {
    const alongX = Math.abs(shared[0]) > Math.abs(shared[1]);
    mesh.box(brick, [x, h + 0.935, z], alongX ? [0.048, 0.112, 0.39] : [0.39, 0.112, 0.048], 1.8);
  }
}

// A common outlet can serve two hearths within the same short roof bay.
// Trace the top surface between their recorded axes to screen out separate
// wings, valleys, steps or a branch that would have to cross a ridge.
function sharedOutlet(roof, first, second, seats) {
  const [x, y, z] = first,
    dx = second[0] - x,
    dz = second[2] - z;
  const span = Math.hypot(dx, dz);
  if (span > 1.8 || Math.abs(second[1] - y) > 0.25) return null;
  const a = roofHeight(roof, x, z),
    b = roofHeight(roof, second[0], second[2]);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  const steps = Math.ceil(span / 0.09);
  for (let i = 1; i < steps; i++) {
    const t = i / steps,
      h = roofHeight(roof, x + t * dx, z + t * dz);
    if (Math.abs(h - (a + t * (b - a))) > 0.035) return null;
  }
  return findSeat(roof, x + dx / 2, z + dz / 2, seats, true);
}

/** Place the visible stacks on the finished roof above their recorded hearths. */
export function stonefallsChimneys(model, houseMatrix, caps, variant) {
  if (!caps?.length) return null;
  const inverse = invertAffine(houseMatrix);
  if (!inverse) return null;
  const roof = roofTriangles(model, stonefallsFinish(variant)),
    seats = [],
    mesh = new MeshBuilder();
  const hearths = caps.map((cap) => transformPoint(inverse, cap[12], cap[13], cap[14]));
  while (hearths.length) {
    const first = hearths.shift();
    let seat, shared;
    for (let i = 0; i < hearths.length; i++) {
      const second = hearths[i];
      seat = sharedOutlet(roof, first, second, seats);
      if (seat) {
        shared = [second[0] - first[0], second[2] - first[2]];
        hearths.splice(i, 1);
        break;
      }
    }
    seat ??= findSeat(roof, first[0], first[2], seats);
    if (!seat) return null;
    seats.push(seat);
    buildStack(mesh, seat, variant, shared);
  }
  return mesh.build();
}
