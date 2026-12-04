import { clip, cross, dot, quad, shifted, sub, unit } from './stonefallsGeometryMesh.js';
import { archMasonry, dressWindowArch } from './stonefallsWindowArch.js';

// Extents of glass in the Stonefalls (dry) climate records, in the
// native 64 × 128 artwork. The 13/15 etc. snow records share their openings.
// Corners of the cottage archives have small openings; tavern casements are tall.
const profiles = {
  9: [22, 43, 19, 70, 0.24],
  10: [16, 48, 43, 80, 0.48],
  12: [8, 56, 36, 70, 0.66],
  13: [8, 56, 37, 70, 0.66],
  14: [8, 56, 36, 70, 0.66],
  15: [8, 56, 37, 70, 0.66],
  26: [24, 42, 49, 73, 0.56],
  27: [26, 41, 47, 69, 0.56],
  35: [6, 59, 38, 74, 0],
  38: [8, 56, 41, 75, 0.66],
  39: [7, 57, 36, 71, 0.66],
  42: [8, 56, 37, 71, 0.66],
  43: [8, 56, 36, 70, 0.66],
  58: [9, 54, 8, 83, 0],
  59: [8, 56, 10, 83, 0],
  61: [19, 43, 8, 60, 0.28],
  62: [17, 49, 15, 74, 0.28],
  64: [25, 42, 52, 75, 0.53],
  65: [25, 42, 47, 70, 0.53],
  72: [7, 56, 37, 70, 0],
};

export function facadeBasis(face) {
  const { points, normal } = face,
    a = points[0];
  const horizontal = unit([normal[2], 0, -normal[0]]);
  const position = (s, h, depth = 0) => {
    const delta = s - dot(horizontal, a);
    return [a[0] + horizontal[0] * delta + normal[0] * depth, h, a[2] + horizontal[2] * delta + normal[2] * depth];
  };
  return { horizontal, position, normal };
}

function parameterMap(points) {
  const a = points[0];
  for (let i = 1; i < points.length - 1; i++) {
    const b = points[i],
      c = points[i + 1],
      du = b[3] - a[3],
      dv = b[4] - a[4],
      su = c[3] - a[3],
      sv = c[4] - a[4];
    const det = du * sv - dv * su;
    if (Math.abs(det) < 1e-8) continue;
    return (u, v) =>
      a
        .slice(0, 3)
        .map(
          (ax, k) =>
            ax +
            (((u - a[3]) * sv - (v - a[4]) * su) / det) * (b[k] - ax) +
            (((v - a[4]) * du - (u - a[3]) * dv) / det) * (c[k] - ax),
        );
  }
  return null;
}

function inside(poly, u, v) {
  let positive = false,
    negative = false;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i],
      b = poly[(i + 1) % poly.length],
      e = (b[3] - a[3]) * (v - a[4]) - (b[4] - a[4]) * (u - a[3]);
    if (e > 1e-5) positive = true;
    if (e < -1e-5) negative = true;
  }
  return !(positive && negative);
}

export function nativeLights(face, basis) {
  const shape = profiles[face.archive % 100];
  if (face.record !== 3 || !shape) return [];
  const verts = face.points,
    locate = parameterMap(verts);
  if (!locate) return [];
  const loU = Math.min(...verts.map((p) => p[3])),
    hiU = Math.max(...verts.map((p) => p[3]));
  const loV = Math.min(...verts.map((p) => p[4])),
    hiV = Math.max(...verts.map((p) => p[4]));
  const lights = [];
  for (let ui = Math.floor(loU); ui < Math.ceil(hiU); ui++)
    for (let vi = Math.floor(loV); vi < Math.ceil(hiV); vi++) {
      const left = ui + shape[0] / 64,
        right = ui + shape[1] / 64,
        top = vi + shape[2] / 128,
        bottom = vi + shape[3] / 128;
      if (
        ![
          [left, top],
          [right, top],
          [left, bottom],
          [right, bottom],
        ].every(([u, v]) => inside(verts, u, v))
      )
        continue;
      const a = locate(left, bottom),
        b = locate(right, bottom),
        c = locate(left, top);
      if (Math.abs(a[1] - b[1]) > 0.07 || Math.abs(dot(basis.horizontal, sub(a, c))) > 0.07) continue;
      const s = [dot(basis.horizontal, a), dot(basis.horizontal, b)],
        h = [a[1], c[1]];
      const [l, r] = s.sort((x, y) => x - y),
        [sill, head] = h.sort((x, y) => x - y);
      if (r - l < 0.22 || head - sill < 0.28) continue;
      lights.push({ l, r, sill, head, rise: Math.min((head - sill) * shape[4], (r - l) * 0.53) });
    }
  return lights;
}

export function cutLights(poly, lights, horizontal) {
  let walls = [poly];
  for (const { l, r, sill, head } of lights) {
    const keep = [];
    for (const piece of walls) {
      const along = (p) => dot(p, horizontal);
      // A light cannot cut a piece on another row, or the next bay over.
      if (
        piece.every((p) => along(p) <= l + 1e-6) ||
        piece.every((p) => along(p) >= r - 1e-6) ||
        piece.every((p) => p[1] <= sill + 1e-6) ||
        piece.every((p) => p[1] >= head - 1e-6)
      ) {
        keep.push(piece);
        continue;
      }
      const middle = clip(
        clip(piece, (p) => along(p) - l),
        (p) => r - along(p),
      );
      keep.push(
        clip(piece, (p) => l - along(p)),
        clip(piece, (p) => along(p) - r),
        clip(middle, (p) => sill - p[1]),
        clip(middle, (p) => p[1] - head),
      );
    }
    walls = keep.filter((p) => p.length >= 3);
  }
  return walls;
}

// All opening geometry is drawn in a wall plane, s along its length, h
// in world metres and d positive towards the street.
function drawing(mesh, basis) {
  const { position: p, normal: n, horizontal } = basis;
  const front = (poly, d, rec, uv = (q) => [q[0] / 0.76, q[1] / 0.72]) =>
    mesh.face(
      poly.map(([s, h]) => p(s, h, d)),
      n,
      (_, i) => uv(poly[i]),
      rec,
    );
  const edge = (a, b, d, e, rec, side) => {
    let wanted = cross(sub(p(...b), p(...a)), n);
    if (side < 0) wanted = wanted.map((v) => -v);
    mesh.face(
      [p(...a, d), p(...b, d), p(...b, e), p(...a, e)],
      wanted,
      (_, i) =>
        [
          [0.14, 0.3],
          [0.14 + Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.9, 0.3],
          [0.14 + Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.9, 0.42],
          [0.14, 0.42],
        ][i],
      rec,
    );
  };
  const block = (poly, depth, rec, uv, back = 0) => {
    front(poly, depth, rec, uv);
    // Find exterior directions in wall space directly. A mirrored approach
    // must not turn a stone's underside into its top.
    const ms = poly.reduce((v, q) => v + q[0], 0) / poly.length,
      mh = poly.reduce((v, q) => v + q[1], 0) / poly.length;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i],
        b = poly[(i + 1) % poly.length],
        v = cross(sub(p(...b), p(...a)), n);
      const toward = dot(v, horizontal) * ((a[0] + b[0]) / 2 - ms) + v[1] * ((a[1] + b[1]) / 2 - mh);
      edge(a, b, back, depth, rec, toward >= 0 ? 1 : -1);
    }
  };
  return { front, block, edge };
}

export function dressWindow(mesh, basis, light, finish, wallRecord, wallUV, framed) {
  const { l, r, sill, head, rise } = light,
    centre = (l + r) / 2,
    half = (r - l) / 2,
    spring = head - rise;
  const masonry = archMasonry(wallRecord, finish, light);
  const trim = masonry ? Math.min(0.158, half * 0.3) : Math.min(0.125, half * 0.26),
    depth = -Math.min(0.11, half * 0.22);
  const pen = drawing(mesh, basis);
  const frame = framed ? finish.wood : finish.quoin;
  const leftTrim = Math.min(light.leftWing ?? trim, trim),
    rightTrim = Math.min(light.rightWing ?? trim, trim);
  const arc = (a, fraction = 0) => {
    const side = Math.cos(a) >= 0 ? rightTrim : leftTrim;
    return [centre + (half + side * fraction) * Math.cos(a), spring + (rise + trim * fraction) * Math.sin(a)];
  };
  // Two facets per voussoir round the glass head while keeping the individual
  // masonry blocks large enough to read. An odd count puts a stone at the crown.
  const stones = masonry?.stones ?? Math.min(7, Math.max(3, 2 * Math.round((r - l) * 1.8) + 1));
  const count = rise ? stones * 2 : 1;
  const angles = Array.from({ length: count + 1 }, (_, i) => (Math.PI * i) / count);
  const crown = rise
    ? angles.map((a) => arc(a))
    : [
        [r, head],
        [l, head],
      ];
  const surround = (fraction) =>
    rise
      ? angles.map((a) => arc(a, fraction))
      : [
          [r + rightTrim * fraction, head + trim * fraction],
          [l - leftTrim * fraction, head + trim * fraction],
        ];
  const opening = [...crown, [l, sill], [r, sill]],
    ring = (fraction) => [...surround(fraction), [l - leftTrim * fraction, sill], [r + rightTrim * fraction, sill]],
    bevel = ring(0.24),
    outer = ring(1);
  if (masonry) dressWindowArch(mesh, basis, light, opening, outer, masonry, finish, depth);
  for (let i = 0; i < opening.length; i++) {
    if (i === crown.length) continue; // the sill closes the bottom of the surround
    const next = (i + 1) % opening.length;
    const a = opening[i],
      b = opening[next],
      A = outer[i],
      B = outer[next];
    if (i < count && rise) {
      const patch = [a, b, [b[0], head], [a[0], head]].map((q) => basis.position(...q));
      mesh.face(patch, basis.normal, wallUV, wallRecord);
      if (masonry) continue;
    }
    const faceBand = (inner, outside, d0, d1, u0, u1) => {
      const points = [inner[i], inner[next], outside[next], outside[i]];
      mesh.face(
        points.map((q, j) => basis.position(...q, j < 2 ? d0 : d1)),
        basis.normal,
        (_, j) => {
          const q = points[j];
          if (framed) return i === 0 ? [q[0] / 1.8, q[1] / 0.36] : [q[1] / 1.8, q[0] / 0.36];
          if (rise && i < count) return [j < 2 ? u0 : u1, (i + (j === 1 || j === 2 ? 1 : 0)) / 10];
          return [(q[0] - centre) * 0.75 + 0.5, (q[1] - sill) / 1.5];
        },
        frame,
      );
    };
    faceBand(opening, bevel, 0.024, 0.059, 0.12, 0.3);
    faceBand(bevel, outer, 0.059, 0.059, 0.3, 0.89);
    const toExterior = cross(sub(basis.position(...B), basis.position(...A)), basis.normal);
    const sign =
      dot(toExterior, basis.horizontal) * ((A[0] + B[0]) / 2 - centre) +
      toExterior[1] * ((A[1] + B[1] - sill - head) / 2);
    pen.edge(A, B, 0, 0.059, framed ? finish.wood : finish.stone, sign >= 0 ? 1 : -1);
  }
  pen.front(opening, depth, finish.glass, (q) => [(q[0] - centre) / 0.74 + 0.5, (q[1] - sill) / 0.84]);
  for (let i = 0; i < opening.length; i++) {
    if (masonry && i < count) continue;
    const a = opening[i],
      b = opening[(i + 1) % opening.length],
      v = cross(sub(basis.position(...b), basis.position(...a)), basis.normal);
    const toward = dot(v, basis.horizontal) * (centre - (a[0] + b[0]) / 2) + v[1] * ((head + sill - a[1] - b[1]) / 2);
    pen.edge(a, b, 0.024, depth, framed ? finish.wood : finish.stone, toward >= 0 ? 1 : -1);
  }
  const from = l - Math.min(light.leftWing ?? Infinity, trim + 0.046);
  const to = r + Math.min(light.rightWing ?? Infinity, trim + 0.046);
  // A sloping wash, vertical nose and bevelled underside. Leave a small joint
  // between adjacent stones in banks of windows instead of intersecting ledges.
  const section = [
    [0, -0.116],
    [0.097, -0.116],
    [0.148, -0.08],
    [0.148, -0.022],
    [0, 0.008],
  ];
  const point = (s, [out, y]) => basis.position(s, sill + y, out);
  for (let k = 1; k < section.length; k++) {
    const a = section[k - 1],
      b = section[k];
    const norm = basis.normal.map((n, j) => (j === 1 ? a[0] - b[0] : n * (b[1] - a[1])));
    mesh.face(
      [point(from, a), point(to, a), point(to, b), point(from, b)],
      norm,
      (p) => [dot(p, basis.horizontal) / 1.1, (p[1] - dot(p, basis.normal)) / 0.61],
      finish.sill,
    );
  }
  for (const [s, direction] of [
    [from, -1],
    [to, 1],
  ]) {
    mesh.face(
      section.map((q) => point(s, q)),
      basis.horizontal.map((x) => x * direction),
      (_, i) => [section[i][0] / 0.6, section[i][1] / 0.6],
      finish.sill,
    );
  }
  if (light.shutters) dressShutters(mesh, basis, light, finish);
}

function dressShutters(mesh, basis, light, finish) {
  const {
    l,
    r,
    sill,
    head,
    rise,
    shutters: { jamb, leaf, cosine, sine },
  } = light;
  for (const [hinge, side] of [
    [l - jamb, -1],
    [r + jamb, 1],
  ]) {
    const pivot = basis.position(hinge, 0, 0.042);
    const horizontal = basis.horizontal.map((u, i) => side * u * cosine + basis.normal[i] * sine);
    const normal = basis.normal.map((n, i) => n * cosine - side * basis.horizontal[i] * sine);
    const position = (s, h, depth = 0) => [
      pivot[0] + horizontal[0] * s + normal[0] * depth,
      h,
      pivot[2] + horizontal[2] * s + normal[2] * depth,
    ];
    const pen = drawing(mesh, { horizontal, normal, position });
    const foot = sill + 0.025;
    // Each open leaf is one complementary half of the head, hinged at
    // its short edge. The two outer edges rise together when closed.
    const panel = [
      [0, foot],
      [leaf, foot],
      [leaf, head - 0.016],
      [leaf * 0.5, head - rise * 0.18],
      [0, head - rise * 0.68],
    ];
    const boards = (q) => [q[0] / 1.26, q[1] / 1.8];
    pen.block(panel, 0.026, finish.boards, boards, -0.018);
    if (sine)
      mesh.face(
        panel.map((q) => position(...q, -0.018)),
        normal.map((n) => -n),
        (_, i) => boards(panel[i]),
        finish.boards,
      );
    for (const fraction of [0.22, 0.7]) {
      const y = sill + (head - rise * 0.68 - sill) * fraction;
      const strap = [
        [-0.02, y - 0.027],
        [leaf * 0.76, y - 0.021],
        [leaf * 0.85, y],
        [leaf * 0.76, y + 0.021],
        [-0.02, y + 0.027],
      ];
      pen.front(strap, 0.032, finish.iron, (q) => [q[0] / 0.6, q[1] / 0.35]);
    }
  }
}

export function dressDoor(mesh, face, basis, finish) {
  const { points, normal } = face,
    { horizontal } = basis;
  // Some small native door faces use only the top-left portion of their
  // bitmap. Fit the full new leaf, including its hardware, into that jamb.
  const us = points.map((p) => p[3]),
    vs = points.map((p) => p[4]);
  const u0 = Math.min(...us),
    v0 = Math.min(...vs);
  const du = Math.max(...us) - u0 || 1,
    dv = Math.max(...vs) - v0 || 1;
  mesh.face(
    points.map((p) => shifted(p, normal, -0.045)),
    normal,
    (_, i) => [(us[i] - u0) / du, 1 - (vs[i] - v0) / dv],
    finish.door,
  );
  const s = points.map((p) => dot(p, horizontal)),
    y = points.map((p) => p[1]),
    l = Math.min(...s),
    r = Math.max(...s),
    b = Math.min(...y),
    t = Math.max(...y);
  const pen = drawing(mesh, basis),
    th = 0.082,
    back = -0.085;
  // The head and both jambs reach past the recessed leaf. The continuous
  // back of the lining also closes the mitres at grazing camera angles.
  pen.front(quad(l - th, b, r + th, t + 0.116), back, finish.wood, (q) => [q[1] / 1.7, q[0] / 0.32]);
  for (const [a, c] of [
    [l - th, l],
    [r, r + th],
  ]) {
    pen.block(quad(a, b, c, t), 0.075, finish.wood, (q) => [(q[1] - b) / 1.7, (q[0] - a) / 0.32], back);
  }
  pen.block(quad(l - th, t, r + th, t + 0.116), 0.085, finish.wood, (q) => [(q[0] - l) / 1.7, (q[1] - t) / 0.32], back);
  pen.block(quad(l - 0.075, b + 0.005, r + 0.075, b + 0.044), 0.16, finish.sill, undefined, back);
}
