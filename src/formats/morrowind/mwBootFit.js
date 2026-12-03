import { affineMul } from './mwAffine.js';
import { mat33Apply } from './mwNifMesh.js';
import { skinPost } from './mwSkin.js';
import { invert33 } from './mwSkinTransfer.js';
import { rebuildNormals } from './mwCloakPhysics.js';

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const subtract = (a, b) => a.map((v, i) => v - b[i]);

// Sample the shaft in calf space. Requiring a full section skips low shoes,
// buckles and the raised plate in front of some boots.
function bootShaft(boots, calf, foot) {
  const inverse = invert33(calf.a);
  if (!inverse) return null;
  const height = mat33Apply(inverse, ...subtract(foot.t, calf.t))[0];
  if (height < 12) return null;
  const toCalf = (point) => mat33Apply(inverse, ...subtract(point, calf.t));
  const rings = Array.from({ length: 1 + Math.floor(height - 7) }, () => []);
  for (const piece of boots) {
    const local = Array.from({ length: piece.positions.length / 3 }, (_, i) => toCalf(piece.positions.subarray(i * 3, i * 3 + 3)));
    const indices = piece.indices;
    for (let i = 0; i < indices.length; i += 3) {
      for (let edge = 0; edge < 3; edge++) {
        const a = local[indices[i + edge]], b = local[indices[i + (edge + 1) % 3]];
        for (let x = Math.max(0, Math.ceil(Math.min(a[0], b[0]))); x < Math.min(rings.length, Math.max(a[0], b[0])); x++) {
          const t = (x - a[0]) / (b[0] - a[0]);
          const y = a[1] + (b[1] - a[1]) * t, z = a[2] + (b[2] - a[2]) * t;
          if (Math.hypot(y, z) < 11) rings[x].push([y, z]);
        }
      }
    }
  }
  const profiles = rings.map((ring) => {
    if (ring.length < 8) return null;
    const ys = ring.map((p) => p[0]), zs = ring.map((p) => p[1]);
    const [y0, y1, z0, z1] = [Math.min(...ys), Math.max(...ys), Math.min(...zs), Math.max(...zs)];
    const cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
    const quadrants = new Set(ring.map(([y, z]) => Number(y > cy) * 2 + Number(z > cz)));
    if (quadrants.size < 4 || Math.hypot(cy, cz) > 4 || Math.min(y1 - y0, z1 - z0) < 4) return null;
    // Use the inner circumference, leaving room for the different skin
    // weights of the boot and trousers around the ankle in motion.
    return [cy, cz, (y1 - y0) * 0.32, (z1 - z0) * 0.32];
  });
  const top = profiles.findIndex((ring, i) => ring && profiles[i + 2] && profiles[i + 4]);
  if (top < 0) return null;
  return { calf, toCalf, profiles, top, bottom: height + 2 };
}

function cuffTarget(point, shafts) {
  let shaft = null, local = null, nearest = 12;
  for (const candidate of shafts) {
    const v = candidate.toCalf(point);
    const distance = Math.hypot(v[1], v[2]);
    if (v[0] >= candidate.top - 1.5 && v[0] <= candidate.bottom && distance < nearest) {
      shaft = candidate;
      local = v;
      nearest = distance;
    }
  }
  if (!shaft) return null;
  const [x, y, z] = local;
  let ring = Math.max(shaft.top, Math.min(Math.round(x), shaft.profiles.length - 1));
  while (!shaft.profiles[ring]) ring--;
  const [cy, cz, ry, rz] = shaft.profiles[ring];
  const radius = Math.hypot((y - cy) / ry, (z - cz) / rz);
  if (radius <= 1) return null;
  const blend = Math.min(1, (x - shaft.top + 1.5) / 2.5);
  const scale = 1 - blend * (1 - 1 / radius);
  return mat33Apply(shaft.calf.a, 0, cy + (y - cy) * scale - y, cz + (z - cz) * scale - z);
}

// Convert the measured displacement back into the garment's source space so
// the CPU and GPU use the same fitted geometry with the original UV and skin.
function sourceMatrices(piece, arm) {
  if (piece.kind !== 'skinned') return null;
  const { skin } = piece.batch;
  const matrices = new Float32Array(piece.batch.positions.length * 3);
  const post = skinPost(skin, arm.skeleton, arm.pose);
  for (const bone of skin.bones) {
    const at = arm.mats.get(bone.ref);
    if (!at) continue;
    const { a } = affineMul(post, affineMul(at, bone.invBind));
    for (let i = 0; i < bone.indices.length; i++) {
      const offset = bone.indices[i] * 9;
      for (let j = 0; j < 9; j++) matrices[offset + j] += bone.weights[i] * a[j];
    }
  }
  return matrices;
}

export function tuckTrouserCuffs(arm, wornAdds, { poseOnly = false } = {}) {
  const trousers = new Set(wornAdds.filter((row) => row.legWear === 'trousers').map((row) => row.slot));
  if (!trousers.size) return false;
  const footwear = new Set(wornAdds.filter((row) => row.legWear === 'footwear').map((row) => row.slot));
  const boots = arm.pieces.filter((piece) => footwear.has(piece.slot));
  if (!boots.length) return false;
  const bone = (name) => arm.mats.get(arm.skeleton.byName.get(name));
  const shafts = ['l', 'r'].flatMap((side) => {
    const calf = bone(`bip01 ${side} calf`), foot = bone(`bip01 ${side} foot`);
    const shaft = calf && foot && bootShaft(boots, calf, foot);
    return shaft ? [shaft] : [];
  });
  if (!shafts.length) return false;
  let fitted = false;
  for (const piece of arm.pieces.filter((p) => trousers.has(p.slot))) {
    fitted = moveVertices(arm, piece, (point) => cuffTarget(point, shafts), poseOnly) || fitted;
  }
  return fitted;
}

function moveVertices(arm, piece, target, poseOnly = false) {
  const targets = [];
  for (const vertex of new Set(piece.indices)) {
    const shift = target(piece.positions.subarray(vertex * 3, vertex * 3 + 3), vertex);
    if (shift) targets.push([vertex, shift]);
  }
  if (!targets.length) return false;
  const skinned = piece.kind === 'skinned';
  const at = skinned ? null : arm.mats.get(piece.attachRef);
  const rigidInverse = at ? invert33(at.a) : null;
  if (!poseOnly && !skinned && !rigidInverse) return false;
  const linear = !poseOnly && skinned ? sourceMatrices(piece, arm) : null;
  const positions = poseOnly ? piece.positions : (skinned ? piece.batch.positions : piece.source).slice();
  const originalNormals = poseOnly ? piece.normals : skinned ? piece.batch.normals : piece.sourceNormals;
  const normals = originalNormals?.slice();
  for (const [v, shift] of targets) {
    const inverse = linear ? invert33(linear.subarray(v * 9, v * 9 + 9)) : rigidInverse;
    if (!poseOnly && !inverse) continue;
    const delta = poseOnly ? shift : mat33Apply(inverse, ...shift);
    for (let axis = 0; axis < 3; axis++) positions[v * 3 + axis] += delta[axis] * (!poseOnly && piece.mirrored && axis === 0 ? -1 : 1);
  }
  if (normals) rebuildNormals(positions, piece.indices, normals, originalNormals, poseOnly && piece.mirrored ? -1 : 1);
  if (poseOnly) { if (normals) piece.normals.set(normals); }
  else if (skinned) piece.batch = { ...piece.batch, positions, normals };
  else {
    piece.source = positions;
    piece.sourceNormals = normals;
  }
  return true;
}

// Intersect a ray from the thigh axis with the knee surface at the same
// height. Projecting onto (height, perpendicular) gives barycentric weights.
function legSurfaceRadius(triangles, height, y, z) {
  let radius = 0;
  for (const triangle of triangles) {
    if (height < triangle.min || height > triangle.max) continue;
    const [a, b, c] = triangle.points;
    const pa = y * a[2] - z * a[1];
    const pb = y * b[2] - z * b[1] - pa, pc = y * c[2] - z * c[1] - pa;
    const bx = b[0] - a[0], cx = c[0] - a[0], x = height - a[0];
    const determinant = bx * pc - pb * cx;
    if (Math.abs(determinant) < 1e-5) continue;
    const u = (x * pc + pa * cx) / determinant, v = (-bx * pa - pb * x) / determinant;
    if (Math.min(u, v, 1 - u - v) < -1e-5) continue;
    radius = Math.max(radius, y * (a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]))
      + z * (a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2])));
  }
  return radius;
}

/** Fit the lower rim of an open thigh plate to its wearer's exposed knee.
 * Move the whole rim coherently so the plate keeps its shape and the knee
 * can stay visible below and behind it. The fitted source serves GPU skinning.
 */
export function fitThighPlates(arm, wornAdds, { poseOnly = false } = {}) {
  const slots = new Set(wornAdds.filter((row) => row.legWear === 'thighPlate').map((row) => row.slot));
  if (!slots.size) return false;
  const knees = arm.pieces.filter(p => /^knee:|^knee$/.test(p.bodySection ?? p.slot));
  if (!knees.length) return false;
  let fitted = false;
  for (const piece of arm.pieces.filter(p => slots.has(p.slot))) {
    const side = /^left/i.test(piece.slot) ? 'l' : 'r';
    const thigh = arm.mats.get(arm.skeleton.byName.get(`bip01 ${side} thigh`));
    const calf = arm.mats.get(arm.skeleton.byName.get(`bip01 ${side} calf`));
    const inverse = thigh && invert33(thigh.a);
    if (!calf || !inverse) continue;
    const local = (point) => mat33Apply(inverse, ...subtract(point, thigh.t));
    const length = local(calf.t)[0];
    if (length <= 0) continue;
    const triangles = [];
    for (const knee of knees) {
      const vertices = Array.from({ length: knee.positions.length / 3 }, (_, v) => local(knee.positions.subarray(v * 3, v * 3 + 3)));
      for (let i = 0; i < knee.indices.length; i += 3) {
        const points = [vertices[knee.indices[i]], vertices[knee.indices[i + 1]], vertices[knee.indices[i + 2]]];
        if (points.some(([, y, z]) => Math.hypot(y, z) > length * 0.34)) continue;
        const heights = points.map(v => v[0]);
        triangles.push({ points, min: Math.min(...heights), max: Math.max(...heights) });
      }
    }
    let overlap = 0;
    for (const v of new Set(piece.indices)) {
      const [x, y, z] = local(piece.positions.subarray(v * 3, v * 3 + 3)), radius = Math.hypot(y, z);
      if (x < length * 0.45 || radius < 0.5) continue;
      overlap = Math.max(overlap, legSurfaceRadius(triangles, x, y / radius, z / radius) - radius);
    }
    if (overlap < 0.1) continue;
    const clearance = Math.min(length * 0.12, overlap + 0.9);
    fitted = moveVertices(arm, piece, (point) => {
      const [x, y, z] = local(point), radius = Math.hypot(y, z);
      const blend = Math.min(1, Math.max(0, (x / length - 0.30) / 0.38));
      if (!blend || radius < 0.5) return null;
      const shift = clearance * blend / radius;
      return mat33Apply(thigh.a, 0, y * shift, z * shift);
    }, poseOnly) || fitted;
  }
  return fitted;
}

function legRings(pieces, local, count, maxRadius = Infinity) {
  const rings = Array.from({ length: count }, () => []);
  for (const piece of pieces) {
    const vertices = Array.from({ length: piece.positions.length / 3 }, (_, i) => local(piece.positions.subarray(i * 3, i * 3 + 3)));
    for (let i = 0; i < piece.indices.length; i += 3) {
      const points = [vertices[piece.indices[i]], vertices[piece.indices[i + 1]], vertices[piece.indices[i + 2]]];
      if (points.some(([, y, z]) => Math.hypot(y, z) > maxRadius)) continue;
      const [a, b, c] = points.map(point => point[0]);
      const triangle = { points, min: Math.min(a, b, c), max: Math.max(a, b, c) };
      for (let height = Math.max(0, Math.floor(triangle.min)); height <= Math.min(count - 1, Math.floor(triangle.max)); height++) {
        rings[height].push(triangle);
      }
    }
  }
  return rings;
}

/** Clear visible calves under the long wraps of a one-piece trouser mesh. */
export function fitTrouserCalves(arm, wornAdds, { poseOnly = false } = {}) {
  const slots = new Set(wornAdds.filter(row => row.wholeTrousers).map(row => row.slot));
  if (!slots.size) return false;
  const trousers = arm.pieces.filter(piece => slots.has(piece.slot));
  const skin = arm.pieces.filter(piece => /^ankle(?::|$)/.test(piece.bodySection ?? piece.slot));
  if (!trousers.length || !skin.length) return false;
  const bone = name => arm.mats.get(arm.skeleton.byName.get(name));
  const calves = ['l', 'r'].flatMap(side => {
    const calf = bone(`bip01 ${side} calf`), foot = bone(`bip01 ${side} foot`);
    const inverse = calf && invert33(calf.a);
    if (!inverse || !foot) return [];
    const local = point => mat33Apply(inverse, ...subtract(point, calf.t));
    const height = local(foot.t)[0];
    if (height < 12) return [];
    const count = Math.ceil(height + 1);
    const rings = legRings(skin.map(piece => piece.calfFitIndices ? { ...piece, indices: piece.calfFitIndices } : piece), local, count, 11);
    const cloth = legRings(trousers, local, count, 11);
    const enclosed = [];
    // Sample the triangle interiors too. Checking only the trouser vertices
    // misses the strip of calf that can cross a long triangle between them.
    const profile = rings.map((section, x) => {
      if (!cloth[x].length) return 0;
      let push = 0;
      let directions = 0;
      for (const [y, z] of LEG_DIRECTIONS) {
        const outer = legSurfaceRadius(cloth[x], x, y, z);
        if (outer > 0.8) directions++;
        const inner = legSurfaceRadius(section, x, y, z);
        if (outer > 0.8 && inner > outer - 0.65) push = Math.max(push, inner + 0.65 - outer);
      }
      enclosed[x] = directions === LEG_DIRECTIONS.length;
      return push;
    });
    return [{ calf, local, rings, profile, enclosed }];
  });
  if (!poseOnly) for (const piece of skin) {
    // Skin and fabric bend with different weights. Omit only triangles wholly
    // inside a closed trouser leg, retaining the original surface for morph fitting.
    const indices = piece.calfFitIndices ?? piece.indices;
    const keep = [];
    const heights = calves.map(({ local, enclosed }) => {
      const vertices = Array.from({ length: piece.positions.length / 3 }, (_, v) => {
        const [x, y, z] = local(piece.positions.subarray(v * 3, v * 3 + 3));
        return Math.hypot(y, z) <= 11 ? x : NaN;
      });
      return { vertices, enclosed };
    });
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      const covered = heights.some(({ vertices, enclosed }) => {
        const lo = Math.floor(Math.min(vertices[a], vertices[b], vertices[c]));
        const hi = Math.ceil(Math.max(vertices[a], vertices[b], vertices[c]));
        if (!enclosed[lo] || !enclosed[hi]) return false;
        for (let h = lo + 1; h < hi; h++) if (!enclosed[h]) return false;
        return true;
      });
      if (!covered) keep.push(a, b, c);
    }
    if (keep.length < indices.length) {
      piece.calfFitIndices = indices;
      piece.indices = indices.slice(0, keep.length);
      piece.indices.set(keep);
    }
  }
  let fitted = false;
  for (const piece of trousers) {
    fitted = moveVertices(arm, piece, point => {
      let fit = null, nearest = 10;
      for (const candidate of calves) {
        const [x, y, z] = candidate.local(point);
        const radius = Math.hypot(y, z);
        if (x < 4 || x >= candidate.rings.length || radius < 0.5 || radius >= nearest) continue;
        fit = { candidate, x, y, z, radius };
        nearest = radius;
      }
      if (!fit) return null;
      const { candidate, x, y, z, radius } = fit;
      const surface = legSurfaceRadius(candidate.rings[Math.floor(x)], x, y / radius, z / radius);
      let clearance = surface ? surface + 0.65 - radius : 0;
      for (let i = Math.max(4, Math.ceil(x - 4)); i < Math.min(candidate.profile.length, x + 4); i++) {
        clearance = Math.max(clearance, candidate.profile[i] * Math.min(1, (4 - Math.abs(x - i)) / 2));
      }
      const push = Math.min(4, clearance) * Math.min(1, (x - 4) / 5);
      return push > 0 ? mat33Apply(candidate.calf.a, 0, y * push / radius, z * push / radius) : null;
    }, poseOnly) || fitted;
  }
  return fitted;
}

const LEG_DIRECTIONS = Array.from({ length: 16 }, (_, i) => {
  const angle = i * Math.PI / 8;
  return [Math.cos(angle), Math.sin(angle)];
});

export function isGreavesPanel(row) {
  return row.legWear === 'thighPlate' || (row.piece?.kind === 'armor' && / (?:upper leg|knee)$/.test(row.partName));
}

function chainHemOpening(armour, cloth, rim) {
  let overlap = 0;
  for (let x = Math.max(0, rim - 8); x <= rim; x++) {
    for (const [y, z] of LEG_DIRECTIONS) {
      const shell = legSurfaceRadius(armour[x], x, y, z);
      if (shell < 0.8) continue;
      const fabric = legSurfaceRadius(cloth[x], x, y, z);
      if (fabric < 14) overlap = Math.max(overlap, fabric * 0.8 + 0.65 - shell);
    }
  }
  const opening = Math.min(2, overlap);
  return x => opening * Math.max(0, Math.min(1, (x - rim + 14) / 12));
}

export function bakeSourceDisplacement(arm, piece, original) {
  moveVertices(arm, piece, (point, v) => {
    const shift = subtract(point, original.subarray(v * 3, v * 3 + 3));
    return shift.some(Boolean) ? shift : null;
  });
  return piece.kind === 'skinned' ? { batch: piece.batch } : { source: piece.source, sourceNormals: piece.sourceNormals };
}

/** Fit the cloth under an armour panel, including trousers carried on the groin slot. */
export function fitTrousersUnderGreaves(arm, wornAdds, { poseOnly = false } = {}) {
  // Segmented trousers have already yielded their covered slots to the armour.
  // Their remaining panels need the original profile to meet the calf and boot.
  const trousers = new Set(wornAdds.filter(row => row.wholeTrousers).map(row => row.slot));
  const clothes = arm.pieces.filter(piece => trousers.has(piece.slot));
  if (!clothes.length) return false;
  const fittings = [];
  let fitted = false;
  for (const [side, boneSide] of [['left', 'l'], ['right', 'r']]) {
    const panels = wornAdds.filter(row => isGreavesPanel(row) && (row.partName ?? row.slot).startsWith(side + ' '));
    const slots = new Set(panels.map(row => row.slot));
    const plates = arm.pieces.filter(piece => slots.has(piece.slot));
    const thigh = arm.mats.get(arm.skeleton.byName.get('bip01 ' + boneSide + ' thigh'));
    const calf = arm.mats.get(arm.skeleton.byName.get('bip01 ' + boneSide + ' calf'));
    const inverse = thigh && invert33(thigh.a);
    if (!calf || !inverse) continue;
    const local = point => mat33Apply(inverse, ...subtract(point, thigh.t));
    const length = local(calf.t)[0];
    if (length <= 0) continue;
    const count = Math.ceil(length + 5);
    if (!plates.length) {
      fittings.push({ thigh, local, count, rings: null });
      continue;
    }
    const armour = legRings(plates, local, count);
    const cloth = legRings(clothes, local, count);
    const lastCovered = armour.findLastIndex(section => section.length);
    const chain = panels.some(row => row.slot.endsWith(' (imperial_chain_greaves)'));
    // The mail hem can open over the knee while the upper leg keeps its cut.
    // Shape variants start from this fitted source and only refit the cloth.
    const opening = chain && !poseOnly ? chainHemOpening(armour, cloth, lastCovered) : () => 0;
    if (opening(lastCovered) > 0) for (const plate of plates) {
      fitted = moveVertices(arm, plate, point => {
        const [x, y, z] = local(point), radius = Math.hypot(y, z);
        const push = opening(x);
        return push > 0 && radius > 0.5 ? mat33Apply(thigh.a, 0, y * push / radius, z * push / radius) : null;
      }) || fitted;
    }
    let needsFit = false;
    const rings = armour.map((section, height) => {
      if (!section.length) return 1;
      const scales = chain ? [] : null;
      const margin = 0.65 - opening(height);
      let tightest = 1;
      for (const [y, z] of LEG_DIRECTIONS) {
        const outside = legSurfaceRadius(section, height, y, z);
        const inside = outside < 0.8 ? 0 : legSurfaceRadius(cloth[height], height, y, z);
        const clearance = outside - margin;
        const scale = inside > 0 && inside > clearance && inside < 14 ? Math.max(0.35, clearance / inside) : 1;
        scales?.push(scale);
        tightest = Math.min(tightest, scale);
      }
      needsFit ||= tightest < 1;
      return scales ?? tightest;
    });
    fittings.push({
      thigh, local, count, lastCovered, chain,
      rings: needsFit ? rings : null,
    });
  }
  if (!fittings.some(fit => fit.rings)) return fitted;
  for (const piece of clothes) {
    fitted = moveVertices(arm, piece, point => {
      let fit = null, nearest = 14;
      for (const candidate of fittings) {
        const [x, y, z] = candidate.local(point);
        const radius = Math.hypot(y, z);
        if (x < -2 || x > candidate.count + 1 || radius >= nearest) continue;
        fit = { candidate, x, y, z };
        nearest = radius;
      }
      if (!fit?.candidate.rings) return null;
      const { candidate, x, y, z } = fit;
      const rimDistance = candidate.lastCovered - x;
      // Carry some of the tuck past the chain hem. Releasing it at the
      // edge leaves a visible step on trousers with a wide knee.
      const coveredBlend = Math.max(0, Math.min(1, rimDistance / (candidate.chain ? 8 : 3)));
      const seamBlend = candidate.chain ? 0.55 * Math.max(0, 1 - Math.abs(rimDistance) / 6) : 0;
      const rimBlend = Math.max(coveredBlend, seamBlend);
      if (!rimBlend) return null;
      // Spread the tightest neighbouring profile into the seam so long cloth
      // triangles cannot bridge two fitted rings and cross the plate.
      let scale = 1;
      const direction = candidate.chain ? (Math.atan2(z, y) * 8 / Math.PI + 16) % 16 : 0;
      const sector = Math.floor(direction), next = (sector + 1) % 16;
      const sampleHeight = candidate.chain ? Math.min(x, candidate.lastCovered - 2) : x;
      for (let i = Math.max(0, Math.ceil(sampleHeight - 4)); i <= Math.min(candidate.rings.length - 1, Math.floor(sampleHeight + 4)); i++) {
        const weight = Math.min(1, (4 - Math.abs(sampleHeight - i)) / 2);
        const ring = candidate.rings[i];
        const localScale = typeof ring === 'number' ? ring : ring[sector] + (ring[next] - ring[sector]) * (direction - sector);
        scale = Math.min(scale, 1 - (1 - localScale) * weight);
      }
      if (candidate.chain) {
        // The soft chain hem should meet the knee without pinching the
        // entire trouser leg at a narrow point on the armour mesh.
        const kneeBlend = Math.max(0, Math.min(1, (18 - rimDistance) / 10));
        scale = Math.max(scale, 0.35 + (0.78 - 0.35) * kneeBlend);
      }
      return scale < 1 ? mat33Apply(candidate.thigh.a, 0, y * (scale - 1) * rimBlend, z * (scale - 1) * rimBlend) : null;
    }, poseOnly) || fitted;
  }
  return fitted;
}
