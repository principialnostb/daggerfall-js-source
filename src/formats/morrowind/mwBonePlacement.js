/** MW-D24: the reference's own unit bridge - constants.hpp:10,
 *  UnitsPerMeter. The camera's distances and the body's world scale
 *  both cross it, so it lives here in the format layer, once. */
export const MW_UNITS_PER_METER = 69.99125109;

/**
 * Where an attached (unskinned) part sits this frame: the attach bone's
 * skeleton-space affine. Geometry stays as flattened (part-root
 * relative); the renderer applies this on top.
 * @param {Map} skelMats - skeletonSpaceMatrices(...) for the frame.
 */
export function attachmentTransform(skelMats, attachRef) {
  return skelMats.get(attachRef) ?? { a: Float32Array.from([1, 0, 0, 0, 1, 0, 0, 0, 1]), t: [0, 0, 0] };
}

/** RULE 13, alone and directly testable: place a rigid part's vertices at
 *  a bone, mirroring x first when the part is going on the LEFT.
 *
 *  Extracted because the mirror could not be reached end-to-end - no
 *  fixture skeleton carries a bone whose name contains "left", so an
 *  assembly test simply never took this branch and three mutants survived
 *  a full sweep. A rule that cannot be exercised is not pinned, whatever
 *  the test output says.
 */
export function placeAtBone(positions, at, mirror, out = new Float32Array(positions.length), offset = null) {
  // RULE 14's OFFSET RIDES THE SAME TRANSFORM AS THE MIRROR, and the
  // ORDER is decided by OSG rather than chosen here: both are set on one
  // PositionAttitudeTransform, whose matrix is
  // T(position) * R(attitude) * S(scale). So the mirror scales the
  // vertex, the offset translates the result, and only then does the
  // bone place it. Adding the offset BEFORE the mirror would negate its
  // x on every left-hand part - the bow, among others.
  const ox = offset ? offset[0] : 0;
  const oy = offset ? offset[1] : 0;
  const oz = offset ? offset[2] : 0;
  for (let v = 0; v < positions.length; v += 3) {
    const x = (mirror ? -positions[v] : positions[v]) + ox;
    const y = positions[v + 1] + oy;
    const z = positions[v + 2] + oz;
    out[v] = at.a[0] * x + at.a[1] * y + at.a[2] * z + at.t[0];
    out[v + 1] = at.a[3] * x + at.a[4] * y + at.a[5] * z + at.t[1];
    out[v + 2] = at.a[6] * x + at.a[7] * y + at.a[8] * z + at.t[2];
  }
  return out;
}

/**
 * MW-SMOOTH (2026-10-09, Mac: "Can we also enable smooth shading for the morrowind models?"): A RIGID PART'S NORMALS,
 * PLACED AS ITS VERTICES ARE (placeAtBone) - mirrored with them (rule 13's X negated: a reflection takes a normal to
 * the reflected surface's normal, so no flip follows) and turned by the bone. Rule 14's offset is a translation and
 * leaves a normal alone. Renormalised, so a bone's uniform scale does not dim the light.
 */
export function placeNormalsAtBone(normals, at, mirror, out = new Float32Array(normals.length)) {
  const a = at.a;
  for (let v = 0; v < normals.length; v += 3) {
    const x = mirror ? -normals[v] : normals[v];
    const y = normals[v + 1];
    const z = normals[v + 2];
    const nx = a[0] * x + a[1] * y + a[2] * z;
    const ny = a[3] * x + a[4] * y + a[5] * z;
    const nz = a[6] * x + a[7] * y + a[8] * z;
    const len = Math.hypot(nx, ny, nz) || 1;
    out[v] = nx / len; out[v + 1] = ny / len; out[v + 2] = nz / len;
  }
  return out;
}
