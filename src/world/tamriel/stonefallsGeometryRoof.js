import { dot, cross, sub, unit } from './stonefallsGeometryMesh.js';
import { pitchedCover, roofMaterial, roofingProfile } from './stonefallsRoofCourses.js';
import { STONEFALLS_MATERIAL as mat } from './stonefallsMaterials.js';
import { bargeboard } from './stonefallsEaves.js';

export function roofForm(faces) {
  const spans = faces
    .filter((f) => f.archive % 100 === 69)
    .map((f) => {
      const h = f.points.map((p) => p[1]);
      return { eave: Math.min(...h), ridge: Math.max(...h) };
    });
  const peak = Math.max(...spans.map((s) => s.ridge));
  // A low porch roof does not turn a three-storey merchant house into a cottage.
  const principal = spans.filter((s) => s.ridge >= peak - 0.1);
  if (peak >= 8 && principal.some((s) => s.eave >= 5.5)) return 245;
  return principal.some((s) => s.ridge - s.eave >= 3.65) ? 205 : 156;
}

export function coverRoof(mesh, face, finish, form, variant, peak = Infinity) {
  const { points, normal: n } = face;
  if (n[1] > 0.997) {
    mesh.face(points, n, (p) => [p[0] / 1.8, p[2] / 0.75], finish.sill);
    return;
  }
  const record = roofMaterial(finish, form, variant, face.record);
  if (n[1] < 0.04) {
    mesh.face(points, n, (p) => [p[0] / 2.8, p[2] / 2.4], record);
    return;
  }
  pitchedCover(mesh, face, record, peak);
}

export function coverPlannedRoof(mesh, face, finish, form, variant, paintArchive, peak = Infinity) {
  const { points, normal: n, kind } = face,
    horizontal = Math.hypot(n[0], n[2]);
  const along = horizontal > 0.01 ? [-n[2] / horizontal, 0, n[0] / horizontal] : [1, 0, 0];
  const roofing = roofMaterial(finish, form, variant, face.record);
  let record = finish.wood,
    uv = (p) => [dot(p, along) / 1.8, p[1] / 0.55],
    archive;
  if (kind === 'cover') {
    if (paintArchive === undefined) {
      pitchedCover(mesh, face, roofing, peak);
      return;
    }
    archive = face.paintArchive ?? paintArchive;
    record = face.paintRecord ?? face.record;
    uv = (p) => [dot(p, along) / 2.8, p[1] / (horizontal * 2.4)];
  } else if (kind === 'gableRake' || kind === 'gableSoffit' || kind === 'gableBoard') {
    const straw = roofingProfile(roofing).straw;
    record = kind === 'gableRake' && straw ? (mat['cut-thatch-eave'] ?? roofing) : bargeboard;
    const axis = face.axis,
      crossAxis = unit(cross(n, axis));
    uv =
      kind === 'gableRake' && straw
        ? (p, i) => [dot(p, axis) / 1.6, i < 2 ? 0.04 : 0.96]
        : (p) => [dot(p, axis) / 2.7, 0.45 + dot(sub(p.slice(0, 3), points[0]), crossAxis) / 1.55];
  } else if (kind === 'landing' || kind === 'soffit') {
    record = finish.boards;
    uv = (p) => [p[0] / 1.8, p[2] / 0.55];
  } else if (kind === 'wingWall') {
    record = finish.wall;
    uv = (p) => [dot(p, along) / 2.8, p[1] / 2.4];
  } else if (kind === 'flashing') {
    record = finish.iron;
  } else if (kind === 'wallPlate') {
    record = bargeboard;
    uv = (p) => [dot(p, along) / 2.75, 0.43 + (p[1] - points[0][1]) / 1.05];
  }
  if (paintArchive !== undefined && kind !== 'cover') {
    archive = face.paintArchive ?? 171;
    record = face.paintRecord ?? 4;
  }
  mesh.face(points, n, uv, record, archive);
}
