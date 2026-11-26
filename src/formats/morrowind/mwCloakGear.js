import { holsterHidden, HOLSTER_SLOTS } from '../../systems/weaponSheathing.js';
import { isCloakSlot } from '../../characters/ownModels/ownClothingModels.js';
import { cloakGearDue } from './mwCloakColliders.js';
import { posePiecePositions } from './mwCloakFit.js';
import { releaseCloakShieldContact, resolveCloakShieldContact } from './mwCloakPhysics.js';

const caches = new WeakMap();
const hip = new Set(['bip01 shortbladeonehand', 'bip01 longbladeonehand', 'bip01 bluntonehand']);

export function backMount(arm, piece) {
  if (piece.kind !== 'rigid') return false;
  if (/^shield-back\b/i.test(piece.slot)) return true;
  if (!HOLSTER_SLOTS.includes(piece.slot)) return false;
  let node = arm.skeleton.nodes.get(piece.attachRef);
  if (hip.has(node?.name?.toLowerCase())) return false;
  while (node) {
    if (node.name?.toLowerCase() === 'bip01 spine1') return true;
    node = arm.skeleton.nodes.get(node.parent);
  }
  return false;
}

// A change of mount or drawn weapon invalidates the footprint immediately.
export function updateCloakGear(arm, dt, shieldBack, weaponShown, arrowShown = false) {
  let cache = caches.get(arm);
  if (!cache || cache.pieces !== arm.pieces) {
    cache = { pieces: arm.pieces, mounts: arm.pieces.filter(p => backMount(arm, p)),
      cloth: arm.pieces.filter(p => p.clothPhysics && isCloakSlot(p.slot)), flags: -1, visible: [] };
    caches.set(arm, cache);
  }
  const flags = Number(shieldBack) + 2 * Number(weaponShown) + 4 * Number(arrowShown);
  const changed = cache.flags !== flags;
  if (changed) {
    cache.flags = flags;
    cache.visible = cache.mounts.filter(p => /^shield-back\b/i.test(p.slot) ? shieldBack
      : !holsterHidden(p.slot, weaponShown, { arrowShown, tag: p.tag }));
    if (!cache.visible.length) for (const piece of cache.cloth) releaseCloakShieldContact(piece);
  }
  const mounts = cache.visible;
  if (mounts.length && cache.cloth.length && (changed || cloakGearDue(arm, dt))) {
    const posed = posePiecePositions(arm, arm.pose, [
      ...mounts.map(piece => ({ piece })),
      ...cache.cloth.map(piece => ({ piece, batch: { ...piece.batch, positions: piece.clothPhysics.base } })),
    ]);
    const surfaces = mounts.map((p, i) => ({ indices: p.indices, positions: posed[i] }));
    cache.cloth.forEach((piece, i) => resolveCloakShieldContact(piece, posed[mounts.length + i], surfaces, null, posed[mounts.length + i]));
  }
  return mounts;
}
