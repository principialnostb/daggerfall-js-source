// Secondary motion for skinned Morrowind cloaks.
// The original OpenMW pack swaps three pre-bent meshes from Lua. This port keeps
// the rigged mesh and adds a bounded Verlet pass so the hem lags and sways while
// the GPU continues to skin it to the character's chest bone.

// Deliberately visible secondary motion in Morrowind's authored world units.
// The old 1.6-unit envelope and 0.28-unit step made the hem look nearly rigid.
import { bodyBackAt, clearCloakFaces, constrainCloakContact, meetCloakBody } from './mwCloakColliders.js';   // CLOAK-CONTACT, CLOAK-BODY
import { SHIELD_PRESS } from './mwCloakFit.js';
import { foldPieceBounds } from './mwFirstPerson.js';

const MAX_OFFSET = 5.0;
const MAX_STEP = 0.72;
const DAMPING = 0.972;
const GRAVITY = 22;
const ITERATIONS = 5;   // CLOAK-CONTACT: 7 cost a third more of the frame and held no tighter
const STIFFNESS = 0.68;
// CLOAK-CONTACT: the share of its way back to the fitted shape a vertex goes each sixtieth of a second, at the collar
// and at the hem. Measured without it: standing still the cloth drifted 3.5 units off its fit and stayed there. CLOAK-BODY:
// the hem's was 0.035, and its walk swing fell from 10.2 units to 8.6; at 0.015 it swings 10.0 and stands 0.5 off.
const MEMORY = Object.freeze([0.1, 0.015]);
// Morrowind is Z-up; negative Y is behind the actor. Keep shield-covered
// cloth slightly off the fitted body so a static cloak layer can sit there.
const STOWED_SHIELD_CLOAK_CLEARANCE = 0.38;
// SHIELD-SEAT: the most a seated shield presses the cloth under it toward the body, in units (the seat holds to it)

const distance3 = (p, a, b) => Math.hypot(
  p[a * 3] - p[b * 3],
  p[a * 3 + 1] - p[b * 3 + 1],
  p[a * 3 + 2] - p[b * 3 + 2],
);

/** Refresh the CPU stream after solving the current frame's bind vertices. */
export function poseSolvedCloth(arm, piece) {
  if (arm.cpuSkinned !== true || !arm.mats) return;
  arm.fns.skinBatch(piece.batch, arm.skeleton, arm.pose, arm.mats, piece.positions, piece.normals ?? null);
  foldPieceBounds([piece]);
}

/** Make a bounded cloth state from one skinned mesh, after its body-fit has been applied. */
export function createCloakPhysics(piece) {
  const positions = piece?.batch?.positions;
  const indices = piece?.indices;
  if (!(positions instanceof Float32Array) || positions.length < 9 || !indices?.length) return null;
  const count = positions.length / 3;
  const base = Float32Array.from(positions);
  const prev = Float32Array.from(positions);
  const pos = Float32Array.from(positions);
  const pinned = new Uint8Array(count);
  let minZ = Infinity, maxZ = -Infinity;
  for (let v = 0; v < count; v++) {
    const z = base[v * 3 + 2];
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  const span = Math.max(1e-4, maxZ - minZ);
  let pinThreshold = maxZ - span * 0.10;
  let pinCount = 0;
  for (let v = 0; v < count; v++) if (base[v * 3 + 2] >= pinThreshold) { pinned[v] = 1; pinCount++; }
  if (pinCount < 3) {
    pinThreshold = maxZ - span * 0.20;
    pinCount = 0;
    pinned.fill(0);
    for (let v = 0; v < count; v++) if (base[v * 3 + 2] >= pinThreshold) { pinned[v] = 1; pinCount++; }
  }
  if (!pinCount) {
    let top = 0;
    for (let v = 1; v < count; v++) if (base[v * 3 + 2] > base[top * 3 + 2]) top = v;
    pinned[top] = 1;
  }

  // One distance constraint per unique triangle edge preserves the authored fit.
  const seen = new Set();
  const edges = [];
  const addEdge = (a, b) => {
    if (a === b || a < 0 || b < 0 || a >= count || b >= count) return;
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const key = lo * count + hi;
    if (seen.has(key)) return;
    seen.add(key);
    const rest = distance3(base, lo, hi);
    if (rest > 1e-5) edges.push({ a: lo, b: hi, rest });
  };
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i], b = indices[i + 1], c = indices[i + 2];
    addEdge(a, b); addEdge(b, c); addEdge(c, a);
  }
  if (!edges.length) return null;
  return {
    base, pos, prev, pinned, shieldPinned: new Uint8Array(count), shieldClearance: new Float32Array(count), edges, minZ, maxZ, time: 0, maxOffset: MAX_OFFSET,
    baseNormals: piece.batch.normals ? Float32Array.from(piece.batch.normals) : null,
    normals: piece.batch.normals ?? null,
  };
}

// Index the posed cloth anew each call: either the cloth or a rigid attachment can move.
const contactScratch = new WeakMap();

function contactDepths(state, points, surfaces) {
  const count = points.length / 3;
  let grid = contactScratch.get(state);
  if (!grid || grid.depth.length !== count) {
    const side = Math.max(1, Math.min(32, Math.ceil(Math.sqrt(count / 4))));
    grid = { side, heads: new Int32Array(side * side), next: new Int32Array(count), depth: new Float64Array(count) };
    contactScratch.set(state, grid);
  }
  const { side, heads, next, depth } = grid;
  heads.fill(-1);
  depth.fill(-Infinity);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < points.length; i += 3) {
    const x = points[i], z = points[i + 2];
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z); maxZ = Math.max(maxZ, z);
  }
  if (minX === Infinity) return depth;
  const scaleX = maxX > minX ? side / (maxX - minX) : 0;
  const scaleZ = maxZ > minZ ? side / (maxZ - minZ) : 0;
  const cellX = x => Math.min(side - 1, Math.max(0, Math.floor((x - minX) * scaleX)));
  const cellZ = z => Math.min(side - 1, Math.max(0, Math.floor((z - minZ) * scaleZ)));
  for (let v = 0; v < count; v++) {
    const x = points[3*v], z = points[3*v + 2];
    if (!Number.isFinite(x) || !Number.isFinite(z)) continue;
    const cell = cellZ(z) * side + cellX(x);
    next[v] = heads[cell];
    heads[cell] = v;
  }
  for (const { positions, indices } of surfaces) {
    if (!positions || !indices) continue;
    for (let t = 0; t + 2 < indices.length; t += 3) {
      const a = indices[t] * 3, b = indices[t+1] * 3, c = indices[t+2] * 3;
      const ax = positions[a], az = positions[a+2], bx = positions[b], bz = positions[b+2];
      const cx = positions[c], cz = positions[c+2];
      const left = Math.min(ax,bx,cx), right = Math.max(ax,bx,cx);
      const bottom = Math.min(az,bz,cz), top = Math.max(az,bz,cz);
      if (right < minX || left > maxX || top < minZ || bottom > maxZ) continue;
      const abx = bx-ax, abz = bz-az, acx = cx-ax, acz = cz-az;
      const den = abx*acz - abz*acx;
      if (!(Math.abs(den) >= 1e-8)) continue;
      const ay = positions[a+1], by = positions[b+1], cy = positions[c+1];
      const x0 = cellX(left), x1 = cellX(right), z1 = cellZ(top);
      for (let iz = cellZ(bottom); iz <= z1; iz++) {
        for (let ix = x0; ix <= x1; ix++) {
          for (let v = heads[iz*side + ix]; v !== -1; v = next[v]) {
            const x = points[3*v], z = points[3*v + 2];
            if (x < left || x > right || z < bottom || z > top) continue;
            const wb = ((x-ax)*acz - (z-az)*acx) / den;
            const wc = (abx*(z-az) - abz*(x-ax)) / den;
            if (wb >= -1e-4 && wc >= -1e-4 && wb + wc <= 1.0001) {
              depth[v] = Math.max(depth[v], (1-wb-wc)*ay + wb*by + wc*cy);
            }
          }
        }
      }
    }
  }
  return depth;
}

/**
 * Keep only the part of a back-mounted shield's cloak still covered by the
 * shield at its fitted rest pose. This intentionally does not simulate contact:
 * covered vertices are held at their authored positions, uncovered cloth keeps
 * the vanilla secondary motion. Inputs are posed only for the footprint test;
 * state positions remain in the simulation's local coordinate space.
 */
export function resolveCloakShieldContact(piece, posedCloth, shieldPositions, shieldIndices, posedBase = null) {
  const state = piece?.clothPhysics;
  const surfaces = Array.isArray(shieldPositions) && shieldPositions.length
    && shieldPositions[0]?.positions && shieldPositions[0]?.indices
    ? shieldPositions
    : [{ positions: shieldPositions, indices: shieldIndices }];
  if (!state || !posedCloth || !surfaces.length
      || posedCloth.length !== state.pos.length
      || !surfaces.some((surface) => surface.positions?.length && surface.indices?.length >= 3)) return 0;

  const pos = state.pos, prev = state.prev, base = state.base;
  // Remember last frame's footprint before rebuilding it. A vertex that leaves
  // the shield must be released to the authored fit, not carry the artificial
  // clearance offset into Verlet as a stale position/velocity.
  const wasShieldPinned = state.shieldPinned.slice();
  state.shieldPinned.fill(0);
  state.shieldClearance.fill(0);
  let held = 0;
  // SHIELD-SINK: the footprint and the press are read off the fitted cloth, posed - read off the pressed cloth, a press
  // undid itself every other footprint (2.38, 0.38, 2.00, 0.38 units a fifth of a second apart)
  const from = posedBase?.length === posedCloth.length ? posedBase : posedCloth;
  const depths = contactDepths(state, from, surfaces);
  for (let v = 0; v < posedCloth.length / 3; v++) {
    const o = v * 3;
    const shieldSurfaceY = depths[v];
    const covered = Number.isFinite(shieldSurfaceY);
    if (!covered) {
      if (wasShieldPinned[v]) {
        const o = v * 3;
        pos[o] = prev[o] = base[o];
        pos[o + 1] = prev[o + 1] = base[o + 1];
        pos[o + 2] = prev[o + 2] = base[o + 2];
      }
      continue;
    }
    state.shieldPinned[v] = 1;
    pos[o] = prev[o] = base[o];
    // Morrowind's back direction is -Y, so the cloth must remain on the
    // +Y/body side of the shield surface. Convert the posed-space penetration
    // into a bind-space offset, while preserving a minimum body/cloth gap.
    const posedClearance = Math.min(SHIELD_PRESS, Math.max(
      STOWED_SHIELD_CLOAK_CLEARANCE,
      shieldSurfaceY - from[o + 1] + STOWED_SHIELD_CLOAK_CLEARANCE,
    ));
    state.shieldClearance[v] = posedClearance;
    pos[o + 1] = prev[o + 1] = base[o + 1] + posedClearance;
    pos[o + 2] = prev[o + 2] = base[o + 2];
    held++;
  }

  if (held) {
    piece.batch.positions.set(pos);
    if (state.normals && piece.batch.normals === state.normals) {
      rebuildNormals(piece.batch.positions, piece.indices, state.normals, state.baseNormals);
    }
    piece.sourceGen = ((piece.sourceGen | 0) + 1) >>> 0;
  }
  return held;
}

/** Release the shield-covered cloth region when the shield returns to the arm. */
export function releaseCloakShieldContact(piece) {
  const state = piece?.clothPhysics;
  if (!state?.shieldPinned) return;
  // Only reset vertices that were compressed by the back-shield rule. The
  // rest of the cloak retains its Verlet history and resumes seamlessly.
  for (let v = 0; v < state.shieldPinned.length; v++) {
    if (!state.shieldPinned[v]) continue;
    const o = v * 3;
    state.pos[o] = state.prev[o] = state.base[o];
    state.pos[o + 1] = state.prev[o + 1] = state.base[o + 1];
    state.pos[o + 2] = state.prev[o + 2] = state.base[o + 2];
  }
  state.shieldPinned.fill(0);
  state.shieldClearance.fill(0);
}

export function rebuildNormals(positions, indices, out, fallback, winding = 1) {
  if (!out || out.length !== positions.length) return;
  out.fill(0);
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i] * 3, b = indices[i + 1] * 3, c = indices[i + 2] * 3;
    const abx = positions[b] - positions[a], aby = positions[b + 1] - positions[a + 1], abz = positions[b + 2] - positions[a + 2];
    const acx = positions[c] - positions[a], acy = positions[c + 1] - positions[a + 1], acz = positions[c + 2] - positions[a + 2];
    const nx = aby * acz - abz * acy, ny = abz * acx - abx * acz, nz = abx * acy - aby * acx;
    out[a] += nx; out[a + 1] += ny; out[a + 2] += nz;
    out[b] += nx; out[b + 1] += ny; out[b + 2] += nz;
    out[c] += nx; out[c + 1] += ny; out[c + 2] += nz;
  }
  for (let i = 0; i < out.length; i += 3) {
    const x = out[i], y = out[i + 1], z = out[i + 2];
    const length = Math.sqrt(x * x + y * y + z * z);
    if (length > 1e-8) {
      out[i] *= winding / length; out[i + 1] *= winding / length; out[i + 2] *= winding / length;
    } else if (fallback?.length === out.length) {
      out[i] = fallback[i]; out[i + 1] = fallback[i + 1]; out[i + 2] = fallback[i + 2];
    }
  }
}

/** Advance one frame. Accepts the legacy gait number or a gait/attack state object. */
export function stepCloakPhysics(piece, dt, motion = 0) {
  const state = piece?.clothPhysics;
  const positions = piece?.batch?.positions;
  const indices = piece?.indices;
  if (!state || !positions || positions.length !== state.pos.length || !indices?.length) return false;
  const step = Math.max(0, Math.min(0.05, Number(dt) || 0));
  if (step <= 0) return false;
  state.time += step;
  const { base, pos, prev, pinned, shieldPinned, shieldClearance, edges } = state;
  const fixed = (v) => pinned[v] || shieldPinned?.[v];
  // Vanilla Animated keeps the same bounded Verlet model, with a little more
  // room for the hem to yield on large leg/attack motions. Simply Animated
  // retains the authored tuning below.
  const vanillaFallback = !!piece.clothPhysicsFallbackMesh;
  const maxOffset = vanillaFallback ? MAX_OFFSET + 0.2 : MAX_OFFSET;
  if (vanillaFallback) state.maxOffset = maxOffset;
  // The fallback cloak's coarse authored mesh has no replacement animation to
  // supply visible folds. Dense edge constraints were absorbing most of the
  // small per-frame impulses, making it read as rigid during attacks and turns.
  // Let only this mesh yield more per solve; Simply Animated keeps its tuning.
  const maxStep = vanillaFallback ? MAX_STEP + 0.1 : MAX_STEP;
  const stiffness = vanillaFallback ? STIFFNESS - 0.18 : STIFFNESS;
  const contact = typeof motion === 'object' && motion !== null ? motion : null;
  const liveContact = contact?.liveContact === true;
  const gait = typeof motion === 'object' && motion !== null ? motion.gait : motion;
  const move = Math.max(0, Math.min(1, Number(gait) || 0));
  // Briefly absorb more inertia as the gait fades, then resume the idle tuning.
  const run = Math.max(0, Math.min(1, (move - 0.65) / 0.35));
  const gaitDrop = Math.max(0, (state.previousGait ?? move) - move);
  state.previousGait = move;
  state.stopDamping = Math.min(1, (state.stopDamping ?? 0) * Math.exp(-step / 0.16) + gaitDrop);
  const damping = DAMPING - 0.045 * state.stopDamping;
  const gaitPhase = typeof motion === 'object' && motion !== null
    ? Number(motion.gaitPhase) || 0
    : state.time * 0.32;
  const turn = typeof motion === 'object' && motion !== null
    ? Math.max(-1, Math.min(1, Number(motion.turn) || 0))
    : 0;
  const attack = typeof motion === 'object' && motion !== null ? Math.max(0, Math.min(1, Number(motion.attack) || 0)) : 0;
  const attackProgress = typeof motion === 'object' && motion !== null ? Math.max(0, Math.min(1, Number(motion.attackProgress) || 0)) : 0;
  // The clip clock drives alternating steps; idle uses a separate, low-energy
  // sway. This keeps the cape from looking like it is receiving random gusts.
  const stride = gaitPhase * Math.PI * 2;
  const idleWeight = 1 - move;
  // Attack impulse peaks mid-swing, then Verlet inertia supplies the follow-through
  // and damped return after the action slot releases.
  const attackPulse = attack * Math.sin(Math.PI * attackProgress);
  const attackGroup = typeof motion === 'object' && motion !== null ? String(motion.attackGroup ?? '').toLowerCase() : '';
  const overhead = /overhead|chop|two.?hand|2.?hand|greatsword|weapon.*(2|two)/.test(attackGroup) ? 1 : 0.65;
  const strikeSide = contact?.attackSide ?? 0;
  const dt2 = step * step;

  for (let v = 0; v < pinned.length; v++) {
    const o = v * 3;
    if (fixed(v)) {
      pos[o] = prev[o] = base[o];
      pos[o + 1] = prev[o + 1] = base[o + 1] + (shieldPinned?.[v] ? (shieldClearance?.[v] || STOWED_SHIELD_CLOAK_CLEARANCE) : 0);
      pos[o + 2] = prev[o + 2] = base[o + 2];
      continue;
    }
    const x = pos[o], y = pos[o + 1], z = pos[o + 2];
    // NIF positions are in Morrowind world units (the cloak is tens of units tall), not metres.
    // The previous sub-3-unit/s² wind produced only thousandths of a unit per frame and looked rigid.
    // Keep Verlet's dt² integration, but use accelerations scaled to the mesh's authored coordinate space.
    const hemWeight = Math.max(0, Math.min(1, (state.maxZ - base[o + 2]) / Math.max(1e-4, state.maxZ - state.minZ)));
    const vertexPhase = base[o] * 0.11 + hemWeight * 0.75;
    const walkWave = Math.sin(stride + vertexPhase);
    const idleWave = Math.sin(state.time * 1.35 + vertexPhase);
    let dx = (x - prev[o]) * damping
      // Calm, slowly decaying-looking idle sway; walking and running are
      // phase-locked to the stride and alternate left/right instead of jittering.
      + (idleWave * idleWeight * 18 + walkWave * move * (42 + 36 * Math.max(0, (move - 0.65) / 0.35))
        + turn * (16 + 38 * hemWeight) + strikeSide * attackPulse * 90 * hemWeight) * dt2;
    // Running has a stronger sustained backward drag and a larger hem wave.
    let dy = (y - prev[o + 1]) * damping
      + (Math.cos(state.time * 1.8 + vertexPhase) * idleWeight * 8
        + Math.cos(stride + vertexPhase) * move * (14 + 14 * run)) * dt2
      - move * move * (18 + 34 * run) * dt2
      - attackPulse * overhead * (70 + 105 * hemWeight) * dt2;
    let dz = (z - prev[o + 2]) * damping - GRAVITY * dt2
      - move * (3 + 7 * run) * dt2
      - attackPulse * overhead * (18 + 28 * hemWeight) * dt2;
    const length = Math.hypot(dx, dy, dz);
    if (length > maxStep) { const scale = maxStep / length; dx *= scale; dy *= scale; dz *= scale; }
    prev[o] = x; prev[o + 1] = y; prev[o + 2] = z;
    const home = Math.min(1, (MEMORY[0] + (MEMORY[1] - MEMORY[0]) * hemWeight) * step * 60);
    const field = liveContact ? contact.colliders?.field : null;
    const back = field && hemWeight < 0.6 ? bodyBackAt(field, base[o], base[o + 2]) : Infinity;
    const drape = Number.isFinite(back)
      ? Math.min(4.5, Math.max(0, back - base[o + 1] - 1.5)) * Math.min(1, hemWeight * 7, (0.6 - hemWeight) * 7)
      : 0;
    pos[o] = x + dx + (base[o] - x) * home;
    pos[o + 1] = y + dy + (base[o + 1] + drape - y) * home;
    pos[o + 2] = z + dz + (base[o + 2] - z) * home;
  }

  // Apply gait and strike targets before the cloth constraints.
  for (let v = 0; v < pinned.length; v++) {
    if (fixed(v)) continue;
    const o = v * 3;
    const hem = Math.max(0, Math.min(1, (state.maxZ - base[o + 2]) / Math.max(1e-4, state.maxZ - state.minZ)));
    const hemCurve = hem * hem;
    // Recompute per-vertex phase here: the integration-loop locals are out of scope.
    const vertexPhase = base[o] * 0.11 + hem * 0.75;
    const idleWave = Math.sin(state.time * 1.35 + vertexPhase);
    const walkWave = Math.sin(stride + vertexPhase);
    const strideX = walkWave * move * (0.9 + 0.18 * run);
    const strideY = move * move * (0.18 + 0.67 * run);
    const lateral = (idleWave * idleWeight * 0.12 + strideX
      + turn * (0.35 + 0.95 * hem) + strikeSide * attackPulse * 0.75);
    const backward = (strideY
      + attackPulse * overhead * (0.45 + 1.15 * hem));
    const hemLift = Math.sin(stride * 2 + vertexPhase) * move * (0.16 + 0.39 * run);
    // Gait offsets are authored displacements. Carry only the inertial solve
    // into the next step so a stride does not accelerate the hem twice.
    prev[o] += strideX * hemCurve;
    prev[o + 1] -= strideY * hemCurve;
    prev[o + 2] += hemLift * hemCurve;
    pos[o] += lateral * hemCurve;
    pos[o + 1] -= backward * hemCurve;
    pos[o + 2] += hemLift * hemCurve;
    // Morrowind is Z-up and the cape hangs behind the actor on -Y. Keep it
    // from moving materially forward through the fitted back surface.
    pos[o + 1] = Math.min(pos[o + 1], base[o + 1] + (liveContact ? maxOffset : 0.22));
    let dx = pos[o] - base[o], dy = pos[o + 1] - base[o + 1], dz = pos[o + 2] - base[o + 2];
    const length = Math.hypot(dx, dy, dz);
    if (length > maxOffset) {
      const scale = maxOffset / length;
      pos[o] = base[o] + dx * scale;
      pos[o + 1] = base[o + 1] + dy * scale;
      pos[o + 2] = base[o + 2] + dz * scale;
    }
  }

  for (let iteration = 0; iteration < ITERATIONS; iteration++) {
    for (const edge of edges) {
      const a = edge.a * 3, b = edge.b * 3;
      let dx = pos[b] - pos[a], dy = pos[b + 1] - pos[a + 1], dz = pos[b + 2] - pos[a + 2];
      const length = Math.hypot(dx, dy, dz) || 1e-6;
      const correction = ((length - edge.rest) / length) * 0.5 * stiffness;
      dx *= correction; dy *= correction; dz *= correction;
      if (!fixed(edge.a)) { pos[a] += dx; pos[a + 1] += dy; pos[a + 2] += dz; }
      if (!fixed(edge.b)) { pos[b] -= dx; pos[b + 1] -= dy; pos[b + 2] -= dz; }
    }
    if (liveContact) constrainCloakContact(state, contact.colliders, contact.gear, fixed, iteration === ITERATIONS - 1);
  }
  if (liveContact) clearCloakFaces(state, contact.colliders, indices);
  else if (contact) meetCloakBody(state, contact.colliders, fixed);

  positions.set(pos);
  if (state.normals && piece.batch.normals === state.normals) rebuildNormals(positions, indices, state.normals, state.baseNormals);
  piece.sourceGen = ((piece.sourceGen | 0) + 1) >>> 0;
  return true;
}
