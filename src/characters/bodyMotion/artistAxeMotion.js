import { axeArtistGuard } from './axeArtistGuard.js';
import { algebra, apply, bodyOf, clamp, ease, mul, smooth, transpose } from './bodyKit.js';
import { rotationPart, rotFromTo, solveReach } from '../../combat/climbRig.js';
import { mat33ToQuat } from '../../combat/heldPose.js';
import { nlerpQuat } from '../../combat/leftArmLayer.js';
import { quatToMat33 } from '../../formats/morrowind/mwSkin.js';

const { add, sub, norm, len, scale, lerp3 } = algebra;
const mount = axeArtistGuard.mount;
const support = axeArtistGuard.support;
const supportRotation = quatToMat33(support.rotation);
const joints = Object.entries(axeArtistGuard.rotations).map(([name, q]) => ({
  name, q, rotation: quatToMat33(q), finger: name.includes('finger'),
  axial: /spine|neck|head/.test(name),
}));

export function artistAxeActive(word) {
  return !!word?.enhancedAxe && word.shown && !word.equip && !word.busy && !word.spell && !word.spellHand
    && !word.torch && !word.rifle && !word.swimming && !word.levitating;
}

function blendRotation(transform, q, weight) {
  return quatToMat33(nlerpQuat(mat33ToQuat(transform.rotation), q, weight));
}

// Solve in the elbow plane of the animation being played. The arm has a direct
// shoulder-elbow-wrist chain, so both world-space turns can be composed from one FK sample.
function reach(sk, pose, mats, arm, target, wristRotation) {
  const a = mats.get(arm.upper).t, b = mats.get(arm.fore).t, c = mats.get(arm.hand).t;
  const world = ref => rotationPart(mats.get(ref).a);
  const write = (ref, parent, desired) => {
    const local = pose.get(ref) ?? sk.nodes.get(ref).rest;
    pose.set(ref, { ...local, rotation: mul(transpose(parent), desired) });
  };
  let fore = world(arm.fore);
  if (len(sub(target, c)) > 0.0001) {
    const ba = sub(b, a), cb = sub(c, b);
    const fit = solveReach(a, len(ba), len(cb), target, ba, 0.99995);
    const swing = rotFromTo(norm(ba), norm(sub(fit.mid, a)));
    const upper = mul(swing, world(arm.upper));
    write(arm.upper, world(sk.nodes.get(arm.upper).parent), upper);
    const bend = rotFromTo(norm(apply(swing, cb)), norm(sub(fit.end, fit.mid)));
    fore = mul(bend, mul(swing, fore));
    write(arm.fore, upper, fore);
  }
  write(arm.hand, fore, wristRotation);
}

function within(point, center, radius) {
  const d = sub(point, center), length = len(d);
  return length > radius ? add(center, scale(d, radius / length)) : point;
}

function lockGrip(sk, pose, root, skelMats, body, weight) {
  const { L, R } = body.bones;
  const mats = skelMats(sk, pose, root, [L.hand, R.hand]);
  const left = mats.get(L.hand), right = mats.get(R.hand);
  const offset = apply(right.a, support.translation);
  const radius = arm => 0.995 * (len(sub(mats.get(arm.fore).t, mats.get(arm.upper).t))
    + len(sub(mats.get(arm.hand).t, mats.get(arm.fore).t)));
  const leftCenter = sub(mats.get(L.upper).t, offset), rightCenter = mats.get(R.upper).t;
  const lr = radius(L), rr = radius(R);
  let lead = right.t;
  // Share the displacement when a wide swing puts the lower grip out of reach.
  for (let i = 0; i < 12; i++) {
    const next = within(within(lead, leftCenter, lr), rightCenter, rr);
    if (len(sub(next, lead)) < 0.0001) break;
    lead = next;
  }
  const rightRotation = rotationPart(right.a);
  if (len(sub(lead, right.t)) > 0.0001) reach(sk, pose, mats, R, lerp3(right.t, lead, weight), rightRotation);
  const desired = mul(rightRotation, supportRotation);
  const orientation = weight === 1 ? desired : quatToMat33(nlerpQuat(mat33ToQuat(rotationPart(left.a)), mat33ToQuat(desired), weight));
  reach(sk, pose, mats, L, lerp3(left.t, add(lead, offset), weight), orientation);
}

export function createArtistAxeMotion() {
  let weight = 0, ready = 1, traveling = 0;
  return {
    step(dt, word, dead) {
      if (dead || !artistAxeActive(word)) {
        weight = 0;
        ready = 1;
        traveling = 0;
        return;
      }
      weight = Math.min(1, weight + dt / 0.14);
      const blow = word.blow;
      let goal = 1;
      if (blow?.section === 'windup') goal = 1 - smooth(blow.progress);
      if (blow?.section === 'release') goal = 0;
      if (blow?.section === 'follow') goal = smooth((blow.progress - 0.18) / 0.82);
      ready += clamp(goal - ready, -dt * 14, dt * 10);
      traveling = ease(traveling, word.grounded === false ? 0 : Math.min(1, Math.abs(word.speed || 0) / 5), 0.12, dt);
    },
    apply(sk, pose, root, skelMats) {
      if (weight <= 0) return;
      const body = bodyOf(sk, root, skelMats);
      if (body?.wb == null || sk.nodes.get(body.wb)?.parent !== body.bones.R.hand) return;
      // Keep more of the keyed torso movement as the gait accelerates.
      // The upper arms ride that same chest, so the axe gets its bob from the runner's feet.
      let hipTurn = null;
      for (const joint of joints) {
        const ref = sk.byName.get(joint.name);
        if (ref == null) continue;
        const local = pose.get(ref) ?? sk.nodes.get(ref).rest;
        const gait = joint.axial ? 1 - 0.72 * traveling : 1;
        const w = weight * (joint.finger ? 1 : ready * gait);
        if (w <= 0) continue;
        const rotation = w === 1 ? joint.rotation : blendRotation(local, joint.q, w);
        if (ref === body.hipBone) hipTurn = mul(transpose(local.rotation), rotation);
        else pose.set(ref, { ...local, rotation });
      }
      // On this biped both thighs hang from the lowest spine joint. Transfer its
      // authored turn to the chest branch so even a planted foot keeps its clip transform.
      const chestRoot = body.trunk[0];
      if (hipTurn && sk.nodes.get(chestRoot).parent === body.hipBone) {
        const chest = pose.get(chestRoot) ?? sk.nodes.get(chestRoot).rest;
        pose.set(chestRoot, { ...chest, rotation: mul(hipTurn, chest.rotation), translation: apply(hipTurn, chest.translation) });
      }
      const socket = pose.get(body.wb) ?? sk.nodes.get(body.wb).rest;
      pose.set(body.wb, { ...socket, rotation: blendRotation(socket, mount.rotation, weight),
        translation: lerp3(socket.translation, mount.translation, weight) });
      lockGrip(sk, pose, root, skelMats, body, weight);
    },
  };
}
