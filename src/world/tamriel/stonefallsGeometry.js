import { stonefallsFinish } from './stonefallsMaterials.js';
import { nativeFaces, StonefallsMesh } from './stonefallsGeometryMesh.js';
import { facadeBasis, dressDoor } from './stonefallsGeometryOpenings.js';
import { roofForm, coverRoof, coverPlannedRoof } from './stonefallsGeometryRoof.js';
import { planStonefallsRoof, roofCollisionMesh } from './stonefallsRoofPlan.js';
import { refitGableEnds } from './stonefallsGableEnds.js';
import { planCoveredWings } from './stonefallsCoveredWings.js';
import { dressRoofJoints, roofJoints, mergeRoofSheets } from './stonefallsRoofCourses.js';
import { bargeboard, eaveBoards, finishEave, vergeCharts } from './stonefallsEaves.js';
import { dressWall, isFamilyWall, masonryCorners } from './stonefallsGeometryWalls.js';
import { wallOpenings } from './stonefallsGeometryShutters.js';
import { dressWallCourses } from './stonefallsWallCourses.js';

export function stonefallsBuildingForm(native) {
  return roofOf(native).form;
}

const shapes = new WeakMap();
function roofOf(native) {
  let shape = shapes.get(native);
  if (!shape) {
    const faces = [...nativeFaces(native)],
      roofs = faces.filter((f) => f.archive % 100 === 69);
    const plan = planStonefallsRoof(
      roofs,
      native.doors,
      faces.filter((f) => Math.abs(f.normal[1]) < 0.05),
    );
    const gables = refitGableEnds(faces, roofs);
    const wings = planCoveredWings(faces, native.doors);
    const replaced = new Set([...plan.skip].map((i) => roofs[i]));
    let baseCollision;
    if (gables.replaced.size || wings.replaced.size) {
      for (const f of gables.replaced) replaced.add(f);
      for (const f of wings.replaced) replaced.add(f);
      plan.surfaces.push(...gables.surfaces, ...wings.surfaces);
      plan.height = Math.max(plan.height, wings.height, ...gables.surfaces.flatMap((f) => f.points.map((p) => p[1])));
      plan.collision = roofCollisionMesh(plan.surfaces);
      const indices = [];
      for (const f of faces)
        if (!replaced.has(f))
          for (let j = f.startIndex; j < f.startIndex + f.indexCount; j++) indices.push(native.indices[j]);
      baseCollision = { positions: native.positions, indices: Uint32Array.from(indices) };
    }
    const nativeSleeves = roofs.filter((f) => !replaced.has(f) && f.normal[1] > 0.04 && f.normal[1] < 0.997);
    const sheets = mergeRoofSheets([...nativeSleeves, ...plan.surfaces.filter((f) => f.kind === 'cover')]);
    const peak = Math.max(-Infinity, ...sheets.flatMap((f) => f.points.map((p) => p[1])));
    const points = faces.flatMap((f) => f.points),
      limits = [0, 2].flatMap((k) => [Math.min(...points.map((p) => p[k])), Math.max(...points.map((p) => p[k]))]);
    shape = {
      faces,
      plan,
      replaced,
      baseCollision,
      peak,
      limits,
      sheets,
      joints: roofJoints(sheets),
      eaves: eaveBoards(faces, roofs),
      verges: vergeCharts(faces, roofs),
      archive: roofs[0]?.archive ?? 69,
      form: roofs.length ? roofForm(roofs) : peak >= 8 ? 245 : 156,
    };
    shapes.set(native, shape);
  }
  return shape;
}

/** The exterior painter needs the original wall and window charts over the
 * same walkable roof as the street. Construct this mesh only for painted homes. */
export function buildStonefallsPaintExterior(native) {
  const { faces, plan, replaced, archive, form } = roofOf(native);
  if (!plan.collision) return null;
  const mesh = new StonefallsMesh();
  for (const f of faces) if (!replaced.has(f)) mesh.face(f.points, f.normal, (p) => [p[3], -p[4]], f.record, f.archive);
  const finish = stonefallsFinish(0);
  for (const f of plan.surfaces) coverPlannedRoof(mesh, f, finish, form, 0, archive);
  return mesh.finish(native, plan.height);
}

/** Retain native lots, eaves and entry planes in metres, including joined wings.
 * Unique temple, shop and guild artwork shares the same climate remap as its source. */
export function buildStonefallsExterior(native, { variant = 0 } = {}) {
  const { faces, plan, replaced, eaves, verges, form, peak, limits, sheets, joints, baseCollision } = roofOf(native),
    finish = stonefallsFinish(variant);
  const mesh = new StonefallsMesh(),
    walls = faces.filter(isFamilyWall);
  const openings = wallOpenings(walls, variant, faces);
  for (const face of faces) {
    if (replaced.has(face)) continue;
    const { points, normal, archive, record } = face;
    if (openings.has(face)) {
      dressWall(mesh, face, finish, variant, openings.get(face));
    } else if (archive % 100 === 74 && Math.abs(normal[1]) < 0.08) {
      dressDoor(mesh, face, facadeBasis(face), finish);
    } else if (eaves.has(face)) {
      finishEave(mesh, face, eaves.get(face), finish, verges.get(face));
    } else if (verges.has(face)) {
      mesh.face(points, normal, verges.get(face), bargeboard);
    } else if (archive % 100 === 69) {
      if (normal[1] <= 0.04 || normal[1] >= 0.997) coverRoof(mesh, face, finish, form, variant, peak);
    } else if (
      (archive === 0 && (record === 74 || record === 75)) ||
      (archive % 100 === 71 && (record === 3 || record === 4))
    ) {
      const wall = Math.abs(normal[1]) < 0.65;
      const uv = wall
        ? (p) => [(p[0] * normal[2] - p[2] * normal[0]) / 1.8, p[1] / 0.66]
        : (p) => [p[0] / 1.8, p[2] / 0.66];
      mesh.face(points, normal, uv, record === 3 ? finish.sill : finish.wood);
    } else {
      mesh.face(points, normal, (p) => [p[3], -p[4]], record, archive);
    }
  }
  masonryCorners(mesh, walls, finish, variant);
  dressWallCourses(mesh, walls, faces, openings, finish, form);
  // The new roof is already inside the lot. Preserve its exact collider
  // coordinates while fitting raised masonry at the native boundary.
  const reliefEnd = mesh.positions.length;
  for (const f of plan.surfaces)
    if (f.kind !== 'cover') coverPlannedRoof(mesh, f, finish, form, variant, undefined, peak);
  for (const f of sheets) coverRoof(mesh, f, finish, form, variant, peak);
  dressRoofJoints(mesh, joints, finish, form, variant, peak, limits);
  const model = mesh.finish(native, Math.max(peak, plan.height), reliefEnd);
  if (baseCollision) model.baseCollision = baseCollision;
  if (plan.collision) model.roofCollision = plan.collision;
  return model;
}
