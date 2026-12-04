import { STONEFALLS_MATERIAL as mat } from './stonefallsMaterials.js';

const masonry = new Set([mat.fieldstone, mat['sandstone-ashlar'], mat['lichen-ashlar'], mat['basalt-courses']]);
const clay = new Set([mat['ochre-brick'], mat['kiln-brick']]);

export function archMasonry(wall, finish, { l, r, rise, sill, head }) {
  const width = r - l;
  // The dressed ground-floor arcade sits below simpler, lighter upstairs
  // surrounds. This also keeps full stone returns out of distant attic rows.
  if (sill >= 3.225 || width < 0.78 || rise < 0.18 || head - sill < 0.58) return null;
  const brickWall = clay.has(wall);
  if (brickWall || (finish.quoin === mat['red-quoins'] && wall === mat.limewash)) {
    // Narrow fired units in render traditionally close with another brick.
    // A brick elevation gets a light dressed keystone at its centre instead.
    return {
      stone: mat['brick-face'],
      key: brickWall ? mat['sandstone-face'] : mat['brick-face'],
      stones: width < 1.05 ? 7 : 9,
      keyRise: brickWall ? 0.043 : 0.021,
      keyDepth: brickWall ? 0.025 : 0.014,
    };
  }
  if (!masonry.has(wall)) return null;
  // The cut limestone of a rubble opening reads separately from the rough
  // field; rectangular timber casements and small cottage lights stay plain.
  return {
    stone: wall === mat['sandstone-ashlar'] ? mat['sandstone-face'] : mat.sill,
    key: mat['sandstone-face'],
    stones: width < 1.06 ? 5 : 7,
    keyRise: 0.045,
    keyDepth: 0.025,
  };
}

// Each block follows the two existing chords of the glass head. Raking its
// radial bed back into mortar gives the bricks legible end faces in street
// light, without spending triangles on complete boxes hidden inside the wall.
export function dressWindowArch(mesh, basis, light, opening, outer, style, finish, glassDepth) {
  const along = (curve, i, t) => {
    const k = 2 * i + (t > 0.5 ? 1 : 0),
      f = 2 * t - (t > 0.5 ? 1 : 0);
    return curve[k].map((x, j) => x + (curve[k + 1][j] - x) * f);
  };
  const front = (p, d) => basis.position(p[0], p[1], d);
  const { normal, horizontal } = basis;
  const midpoint = (light.l + light.r) / 2,
    spring = light.head - light.rise;
  for (let i = 0; i < style.stones; i++) {
    const key = i === (style.stones - 1) / 2;
    const stone = key ? style.key : style.stone;
    const centre = along(opening, i, 0.5),
      angle = ((i + 0.5) * Math.PI) / style.stones;
    const index = Math.abs(Math.round(midpoint * 29 + light.sill * 19) + i * 13) % 31;
    const crown = key ? style.keyRise : 0;
    const proud = 0.078 + (index % 3) * 0.004 + (key ? style.keyDepth : 0);
    // Convert physical joint/chamfer widths into fractions of this voussoir.
    const first = opening[2 * i],
      last = opening[2 * i + 2];
    const length = Math.hypot(first[0] - last[0], first[1] - last[1]);
    const halfJoint = stone === mat['brick-face'] ? 0.006 : 0.008;
    const bevel = Math.min(0.15, halfJoint / length);
    const section = (t, depth, rise = 0) => {
      const a = along(opening, i, t),
        b = along(outer, i, t);
      return { a, b: [b[0], b[1] + rise], depth };
    };
    const tex = (q) => {
      const x = q[0] - centre[0],
        y = q[1] - centre[1];
      return [
        0.13 + (index % 7) * 0.09 + (-Math.sin(angle) * x + Math.cos(angle) * y) / 0.63,
        0.18 + (index % 5) * 0.11 + (Math.cos(angle) * x + Math.sin(angle) * y) / 0.68,
      ];
    };
    const middle = section(0.5, proud, crown);
    for (const end of [0, 1]) {
      const joint = section(end, 0.059),
        lip = section(end === 0 ? bevel : 1 - bevel, proud, crown);
      for (const [a, b, bed] of [
        [joint, lip, true],
        [lip, middle, false],
      ]) {
        const shape = [a.a, b.a, b.b, a.b];
        mesh.face(
          [front(a.a, a.depth), front(b.a, b.depth), front(b.b, b.depth), front(a.b, a.depth)],
          normal,
          (_, n) => (bed ? [0.45, 0.2 * (index % 5) + 0.003] : tex(shape[n])),
          bed ? finish.quoin : stone,
        );
      }
      // One triangulated side per chord closes all the way to the glass or
      // the wall. It shares the raked edge of the joint with the front face.
      for (const [part, sign, back] of [
        ['a', -1, glassDepth],
        ['b', 1, 0],
      ]) {
        const start = joint[part],
          mid = middle[part],
          shoulder = lip[part];
        const wanted = horizontal.map(
          (v, axis) =>
            sign * (axis === 1 ? (start[1] + mid[1]) / 2 - spring : v * ((start[0] + mid[0]) / 2 - midpoint)),
        );
        const side = [start, start, shoulder, mid, mid],
          depths = [back, joint.depth, lip.depth, middle.depth, back];
        mesh.face(
          side.map((p, j) => front(p, depths[j])),
          wanted,
          (_, j) => {
            const uv = tex(side[j]);
            return [uv[0], uv[1] + depths[j] / 0.65];
          },
          stone,
        );
      }
    }
  }
  // The head meets a bevelled jamb at either spring. Cover the short shelf
  // between the top of the jamb and the first raked bed.
  for (const end of [0, style.stones * 2]) {
    const a = opening[end],
      b = outer[end],
      lip = a.map((v, k) => v + 0.24 * (b[k] - v));
    mesh.face(
      [front(a, 0.024), front(lip, 0.059), front(b, 0.059), front(b, 0.025)],
      [0, 1, 0],
      (p) => [p[0] / 0.5, p[2] / 0.5],
      finish.stone,
    );
  }
}
