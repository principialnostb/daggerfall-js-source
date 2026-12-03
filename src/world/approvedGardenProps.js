import { MeshBench, add, sub, cross, norm, dot, scl, prism } from './ships/galleonMesh.js';
import { noiseField } from './superDungeon/sdPixelKit.js';
import { paintFamily } from './paintFamily.js';

const CLAY = 198, SLIP = 199, SOIL = 200, LEAF = 201, PALE_LEAF = 202, FRUIT = 203, STEM = 204;
const tau = Math.PI * 2;

export function gardenVesselSkin(slot) {
  const tone = [[141, 91, 62], [83, 115, 98], [75, 58, 43], [76, 105, 50], [103, 126, 62], [168, 42, 30], [101, 75, 44]][slot - CLAY];
  const size = 96, colors = new Uint8ClampedArray(size * size * 4);
  const seed = slot - CLAY;
  const cloud = noiseField(10291 + seed, 7, size), pits = noiseField(0x536 + seed, 28, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const large = cloud(x, y), fine = pits(x, y);
    let light = .81 + .31 * large + .12 * fine;
    let warm = 0;
    if (slot === CLAY || slot === SLIP) {
      light += .035 * Math.sin(y * .43 + large * 2) + .023 * Math.sin(y * 1.65 + cloud(x, 3) * .8);
      if (fine > .72 && large < .51) light -= .17;
      if (y > 70 + large * 11) light -= .13;
      warm = slot === SLIP ? Math.max(0, large - .57) * 1.2 + (y < 7 ? .36 : 0) : 0;
    } else if (slot === SOIL) {
      light = .57 + .40 * large + .37 * fine + (fine > .73 ? .30 : 0);
    } else if (slot === LEAF || slot === PALE_LEAF) {
      const u = Math.abs(x / (size - 1) - .5);
      const midrib = Math.max(0, 1 - u * 45) * .22;
      const sides = Math.max(0, Math.cos(y * .42 + u * 26) - .79) * .28;
      light += midrib + sides - u * .14;
    } else if (slot === FRUIT) {
      const shoulder = Math.max(0, 1 - y / 66);
      const cheek = Math.cos((x / size - .39) * tau) * .5 + .5;
      warm = Math.min(.86, shoulder * (.26 + cheek * .55) + Math.max(0, large - .60) * .62);
      const streak = Math.sin(x / size * tau * 19 + large * 2.8 + y * .025);
      const speckle = (Math.imul(x + 17, 374761393) ^ Math.imul(y + 21, 668265263)) >>> 24;
      light = .90 + .15 * large + .09 * fine + streak * .027 + (speckle > 251 ? .15 : 0);
    }
    const target = slot === FRUIT ? [218, 150, 54] : [157, 111, 73];
    const color = tone.map((value, i) => (value + (target[i] - value) * warm) * light);
    colors.set([...color, 255], (y * size + x) * 4);
  }
  return { width: size, height: size, colors };
}

export function turnGardenSurface(bench, slot, profile, segments, shape = () => 1) {
  const rings = profile.map(([radius, y], i) => Array.from({ length: segments + 1 }, (_, j) => {
    const a = j / segments * tau, r = radius * shape(a, i);
    return [r * Math.cos(a), y, r * Math.sin(a)];
  }));
  const normals = rings.map((ring, i) => ring.map((point, j) => {
    const at = k => ring[(k + segments) % segments];
    const along = sub(rings[Math.min(i + 1, rings.length - 1)][j], rings[Math.max(i - 1, 0)][j]);
    const around = point[0] || point[2] ? sub(at(j + 1), at(j - 1)) : [-Math.sin(j / segments * tau), 0, Math.cos(j / segments * tau)];
    return norm(cross(along, around));
  }));
  const tri = ([i, j], [ii, jj], [iii, jjj]) => {
    const u = (row, column) => [column / segments, profile[row][1] / (slot === FRUIT ? .82 : .75)];
    const a = normals[i][j], b = normals[ii][jj], c = normals[iii][jjj];
    bench.tri(slot, rings[i][j], rings[ii][jj], rings[iii][jjj], u(i, j), u(ii, jj), u(iii, jjj), add(a, add(b, c)), [a, b, c]);
  };
  for (let i = 0; i + 1 < rings.length; i++) for (let j = 0; j < segments; j++) {
    tri([i, j], [i, j + 1], [i + 1, j + 1]);
    tri([i, j], [i + 1, j + 1], [i + 1, j]);
  }
}

export function addGardenLeaf(bench, slot, base, angle, reach, rise, droop, width, curl = .02, segments = 9) {
  const axis = [Math.cos(angle), 0, Math.sin(angle)], across = [-axis[2], 0, axis[0]];
  const point = (t, u) => {
    const shape = Math.sin(Math.PI * t) ** .77;
    const span = u * width * shape;
    const dx = reach * t ** 1.06;
    const dy = rise * Math.sin(Math.PI * t * .70) - droop * t * t;
    return add(base, add(scl(axis, dx), add(scl(across, span + curl * t * t), [0, dy - Math.abs(span) * .40 + u * curl * t, 0])));
  };
  const normal = (t, u) => {
    const a = sub(point(Math.min(t + .01, 1), u), point(Math.max(0, t - .01), u));
    const b = sub(point(t, u + .10), point(t, u - .10));
    const n = norm(cross(b, a));
    return dot(n, [0, 1, 0]) >= 0 ? n : scl(n, -1);
  };
  const tri = ([t, u], [v, w], [s, r]) => {
    const ns = [normal(t, u), normal(v, w), normal(s, r)];
    const vs = [point(t, u), point(v, w), point(s, r)];
    const ts = [[(u + 1) / 2, t], [(w + 1) / 2, v], [(r + 1) / 2, s]];
    const facing = ns.reduce(add);
    bench.tri(slot, ...vs, ...ts, facing, ns);
    bench.tri(slot, ...vs, ...ts, scl(facing, -1), ns.map(n => scl(n, -1)));
  };
  for (let i = 0; i < segments; i++) for (const u of [-1, 0]) {
    const t = i / segments, next = (i + 1) / segments;
    tri([t, u], [next, u], [next, u + 1]);
    tri([t, u], [next, u + 1], [t, u + 1]);
  }
}

export function gardenVessel(archive, slip) {
  const bench = new MeshBench(archive);
  const profile = slip
    ? [[0, .013], [.225, .013], [.246, .023], [.252, .049], [.270, .065], [.303, .174],
      [.324, .308], [.332, .384], [.345, .409], [.341, .443], [.327, .457], [.304, .457], [.291, .442], [.292, .410], [.275, .24], [.223, .075], [0, .073]]
    : [[0, .010], [.211, .010], [.232, .022], [.235, .053], [.255, .069], [.283, .161], [.308, .277], [.337, .389],
      [.353, .392], [.361, .410], [.360, .439], [.347, .456], [.321, .458], [.305, .446], [.305, .413], [.277, .327], [.220, .117], [0, .094]];
  const hand = (a, i) => 1 + .013 * Math.sin(3 * a + .09 * i) + .010 * Math.sin(7 * a + .13 * i);
  const radius = slip ? .77 : .65, vesselHeight = slip ? .76 : .66;
  const fit = points => points.map(([r, y]) => [r * radius, y * vesselHeight]);
  turnGardenSurface(bench, slip ? SLIP : CLAY, fit(profile), 40, hand);
  turnGardenSurface(bench, SOIL, fit([[.299, .416], [.232, .402], [.111, .407], [0, .413]]), 28, hand);
  const count = slip ? 16 : 12;
  for (let i = 0; i < count; i++) {
    const angle = i * 2.399963, gain = .78 + (i % 5) * .09;
    const reach = (slip ? .55 : .53) * gain;
    const rise = (slip ? .66 : .36) * gain;
    const stalk = [Math.cos(angle) * .058, .427 * vesselHeight + (i % 3) * .016, Math.sin(angle) * .058];
    addGardenLeaf(bench, i % 4 === 1 ? PALE_LEAF : LEAF, stalk, angle, reach, rise, (slip ? .37 : .17) * gain,
      (slip ? .047 : .107) * gain, (i % 2 ? -.02 : .03));
  }
  return bench.finish();
}

export function orchardApple(archive) {
  const bench = new MeshBench(archive);
  // The shoulders flare slightly above the equator. Both poles turn inward,
  // and a subtle five-lobe pattern concentrates around the stem and blossom end.
  const profile = [[0, .054], [.076, .036], [.155, .021], [.240, .038], [.312, .085], [.372, .152],
    [.415, .241], [.445, .335], [.461, .432], [.457, .524], [.421, .612], [.367, .685],
    [.300, .729], [.227, .751], [.166, .737], [.117, .706], [.076, .667], [.045, .643], [.021, .638], [0, .640]];
  turnGardenSurface(bench, FRUIT, profile, 56, (a, i) => {
    const lobes = .009 + .027 * Math.abs(i / (profile.length - 1) * 2 - 1) ** 2;
    return 1 + lobes * Math.cos(a * 5 + i * .039) + .019 * Math.cos(a + .57) + .014 * Math.sin(a * 2 + i * .064);
  });
  prism(bench, STEM, [0, .640, 0], [.024, .715, -.016], .015, .012, 8, { caps: [false, false], smooth: true });
  prism(bench, STEM, [.024, .715, -.016], [.072, .819, -.040], .013, .010, 8, { caps: [false, true], smooth: true });
  addGardenLeaf(bench, LEAF, [.046, .774, -.031], .29, .208, .070, .075, .047, .019);
  return bench.finish();
}

export function hangingPlant(archive, basket) {
  const bench = new MeshBench(archive);
  const rim = basket ? .59 : .69;
  if (basket) {
    turnGardenSurface(bench, SLIP, [[0, .28], [.11, .28], [.16, .32], [.205, .42], [.229, .55],
      [.247, .565], [.247, .602], [.235, .617], [.210, .617], [.201, .595], [.20, .54], [.153, .39], [0, .36]], 32);
    turnGardenSurface(bench, SOIL, [[.207, .578], [.13, .57], [0, .575]], 24);
    for (let i = 0; i < 3; i++) {
      const a = i * Math.PI * 2 / 3, x = Math.cos(a) * .224, z = Math.sin(a) * .224;
      const elbow = [x * .56, .80, z * .56];
      prism(bench, STEM, [x, .594, z], elbow, .005, .005, 5, { caps: [false, false] });
      prism(bench, STEM, elbow, [0, .991, 0], .005, .006, 5, { caps: [false, false] });
    }
    prism(bench, STEM, [0, .979, 0], [-.008, 1.024, 0], .009, .008, 6);
  } else {
    turnGardenSurface(bench, SOIL, [[0, .44], [.085, .45], [.127, .51], [.137, .65], [.129, .68], [0, .67]], 24);
    prism(bench, STEM, [0, .675, 0], [.014, .96, -.015], .006, .005, 5);
  }
  for (let i = 0; i < 8; i++) {
    const a = i * 2.399963, ca = Math.cos(a), sa = Math.sin(a);
    const length = (basket ? .41 : .53) * (.68 + (i % 5) * .082);
    const spread = (basket ? .24 : .18) + (i % 4) * .041;
    const stem = [0, .28, .52, .75, 1].map(t => [ca * (.035 + spread * Math.sin(t * 1.37)),
      rim + .072 * Math.sin(t * Math.PI) - length * t ** 1.43, sa * (.035 + spread * Math.sin(t * 1.37))]);
    for (let j = 1; j < stem.length; j++) {
      const gain = (1 - (j - 1) / stem.length);
      prism(bench, LEAF, stem[j - 1], stem[j], .009 * gain, .006 * gain, 5, { caps: [false, j === 4] });
      for (const sign of [-1, 1]) addGardenLeaf(bench, (i + j) % 4 === 0 ? PALE_LEAF : LEAF, stem[j],
        a + sign * .71, (.166 - j * .018) * (basket ? 1 : .86), .049, .065 + j * .008,
        (basket ? .055 : .032) * gain, .012 * sign);
    }
    addGardenLeaf(bench, LEAF, [ca * .075, rim, sa * .075], a, basket ? .31 : .25, .155, .097,
      basket ? .072 : .036, -.023);
  }
  return bench.finish();
}

export function pottedFoliage(archive, round) {
  const bench = new MeshBench(archive);
  const pot = [[0, .009], [.141, .009], [.164, .025], [.173, .065], [.190, .137], [.209, .237],
    [.226, .256], [.230, .286], [.218, .301], [.195, .298], [.185, .285], [.183, .251], [.133, .065], [0, .061]];
  const potFit = round ? .86 : 1;
  turnGardenSurface(bench, CLAY, pot.map(([r,y]) => [r * potFit,y]), 36, a => 1 + .014 * Math.sin(3 * a) + .008 * Math.cos(7 * a));
  for (let i = 0; i < 30; i++) {
    const point = side => { const a = side * Math.PI / 15; return [.183 * potFit * Math.cos(a), .269 + .004 * Math.cos(a * 5), .183 * potFit * Math.sin(a)]; };
    const uv = p => [.5 + p[0] * 2.67, .5 + p[2] * 2.67];
    const a = point(i), b = point(i + 1);
    bench.tri(SOIL, [0, .274, 0], a, b, [.5, .5], uv(a), uv(b), [0, 1, 0]);
  }
  const stem = (start, end, foot, tip) => prism(bench, round ? STEM : LEAF, start, end, foot, tip, 6,
    { smooth: true, caps: [false, true] });
  const leaf = (i, start, angle, reach, rise, droop, width) =>
    addGardenLeaf(bench, i % 5 === 3 ? PALE_LEAF : LEAF, start, angle, reach, rise, droop, width, .015 * Math.sin(i * 3.17));
  if (round) {
    const root = [-.010, .272, -.004], fork = [.018, .423, -.008];
    stem(root, fork, .033, .028);
    stem(fork, [-.017, .603, .018], .027, .015);
    for (let i = 0; i < 19; i++) {
      const a = i * 2.399963, ca = Math.cos(a), sa = Math.sin(a);
      const ring = i % 3, gain = .78 + .19 * Math.sin(i * 2.41 + .3) + .15;
      const r = [.36, .34, .18][ring] * gain, y = [.59, .73, .84][ring] + .043 * Math.sin(i * 1.09);
      const origin = ring === 2 ? [-.017, .602, .018] : fork;
      const joint = [r * ca * .55, y - .10, r * sa * .53], tip = [r * ca, y, r * sa];
      stem(origin, joint, .013, .008);
      stem(joint, tip, .008, .003);
      for (let j = 0; j < 5; j++) {
        const t = j / 5;
        const node = joint.map((v, k) => v * (1 - t) + tip[k] * t);
        const b = a + j * 2.399963 + .27 * Math.sin(i + j);
        leaf(i + j, node, b, (.174 - .012 * j) * gain, .091 - .010 * ring, .094, (.056 + .007 * (j % 2)) * gain);
      }
    }
  } else {
    for (let i = 0; i < 3; i++) {
      const angle = i * 2.399963, ca = Math.cos(angle), sa = Math.sin(angle);
      const height = [.97, .81, .70][i], bend = [0, .13, .20][i];
      const centre = t => [ca * (.037 + bend * t ** 1.6), .268 + t * (height - .268), sa * (.037 + bend * t ** 1.6)];
      stem(centre(0), centre(.47), .026 - i * .004, .018 - i * .003);
      stem(centre(.47), centre(.79), .017 - i * .003, .011 - i * .002);
      stem(centre(.79), centre(1), .010 - i * .002, .004);
      for (let j = 0; j < 6; j++) {
        const t = .25 + j * .132;
        const a = angle + j * 2.06 + .24 * Math.sin(j * 3 + i);
        const reach = (.32 - t * .14) * (1 - .14 * i);
        leaf(i + j, centre(t), a, reach, .094 + .036 * t, .050 + .055 * (1 - t), .079 - t * .026);
        leaf(i + j + 2, centre(t - .031), a + 2.6, reach * .74, .068, .075, .048 - t * .012);
      }
      leaf(i, centre(.96), angle + .31, .092, .139, .009, .025);
    }
  }
  return bench.finish();
}

export const approvedGardenPaints = paintFamily([CLAY, SLIP, SOIL, LEAF, PALE_LEAF, FRUIT, STEM]
  .map(slot => [slot, () => gardenVesselSkin(slot)]));

const approved = new Map([
  ['213:1', orchardApple],
  ['213:2', archive => gardenVessel(archive, true)],
  ['213:3', archive => gardenVessel(archive, false)],
  ['213:4', archive => pottedFoliage(archive, true)],
  ['213:5', archive => pottedFoliage(archive, false)],
  ['213:13', archive => hangingPlant(archive, false)],
  ['213:14', archive => hangingPlant(archive, true)],
]);
export const isApprovedGardenProp = id => approved.has(id);
const approvedGardenAliases = new Map([['205:38', '213:3'], ['205:40', '213:5'], ['10025:2', '213:4']]);
export const approvedGardenPropId = id => approvedGardenAliases.get(id) ?? (isApprovedGardenProp(id) ? id : null);

// RMBLayout places these records as authored flats. Fit the approved model's
// height and width to the same record, with its lowest vertex at the base.
export function buildApprovedGardenProp(archive, id) {
  const mesh = approved.get(id)(archive);
  const { center, extent } = mesh.aabb;
  const width = Math.max(extent[0], extent[2]) * 2;
  const height = extent[1] * 2;
  const bottom = center[1] - extent[1];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    mesh.positions[i] /= width;
    mesh.positions[i + 1] = (mesh.positions[i + 1] - bottom) / height;
    mesh.positions[i + 2] /= width;
    const normal = norm([mesh.normals[i] * width, mesh.normals[i + 1] * height, mesh.normals[i + 2] * width]);
    mesh.normals.set(normal, i);
  }
  mesh.aabb = { center: [center[0] / width, .5, center[2] / width], extent: [extent[0] / width, .5, extent[2] / width] };
  mesh.subMeshes = mesh.subMeshes.map((slot, i) => ({
    ...slot, textureArchive: archive, textureRecord: mesh.slots[i].record,
  }));
  return mesh;
}
