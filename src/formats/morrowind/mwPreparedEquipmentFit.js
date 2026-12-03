import { bodyVertexMorph, isMorphedBodySlot } from '../../characters/bodyShape.js';
import { resetClip, sampleTrack } from './mwAnim.js';
import { placeAtBone } from './mwBonePlacement.js';
import { bakeSourceDisplacement, fitTrouserCalves, fitTrousersUnderGreaves, tuckTrouserCuffs } from './mwBootFit.js';
import { poseEquipmentMorph } from './mwEquipmentFit.js';
import { GRAPH_ROOT } from './mwSkin.js';

export function prepareEquipmentFit(arm) {
  const slots = new Set(arm.legWear.filter(row => row.wholeTrousers).map(row => row.slot));
  const targets = arm.pieces.filter(piece => slots.has(piece.slot) || piece.prepareClearance);
  if (!targets.length) return;
  const sleeveBones = new Set(targets.filter(piece => piece.prepareClearance === 'wholeShirt')
    .flatMap(piece => (piece.batch?.skin?.bones ?? []).filter(bone => bone.ref != null).map(bone => bone.name.toLowerCase())));
  if (['l upperarm', 'r upperarm', 'l forearm', 'r forearm'].every(bone => sleeveBones.has(`bip01 ${bone}`))) {
    // Both arms are enclosed by the bound sleeves. Keep wrists and hands,
    // and leave the underlying skin surfaces available as fitting donors.
    arm.pieces = arm.pieces.filter(piece => !/^(?:upperarm|forearm)(?::|$)/.test(piece.bodySection ?? piece.slot));
  }
  arm.preparedEquipmentFit = {
    pose: arm.pose, mats: arm.mats, targets, trouserSlots: slots,
    otherLegWear: arm.legWear.filter(row => !row.wholeTrousers),
  };
}

export function prepareShirtFitPoses(arm, sources, accumRoot) {
  const fit = arm.preparedEquipmentFit;
  if (!fit?.targets.some(piece => piece.prepareClearance === 'wholeShirt')) return;
  fit.shirtPoses = ['walkforward', 'runforward', 'idle2', 'idle9'].flatMap(group => {
    for (const source of sources) {
      if (!source.groupSet.has(group)) continue;
      const clip = resetClip(source.keys, group);
      if (!clip.ok) continue;
      const time = clip.startTime + (clip.stopTime - clip.startTime) * 0.25;
      const { skeleton, fns } = arm;
      const pose = fns.poseSkeleton(skeleton, source.trackMap, sampleTrack, time, { accumRoot });
      return [{ pose, mats: fns.skelMats(skeleton, pose, GRAPH_ROOT) }];
    }
    return [];
  });
}

function referencePiece(piece, { skeleton, fns, pose, mats }) {
  const positions = new Float32Array(piece.positions.length);
  if (piece.kind === 'skinned') fns.skinBatch(piece.batch, skeleton, pose, mats, positions, null);
  else placeAtBone(piece.source, fns.attachmentTransform(mats, piece.attachRef), piece.mirrored, positions, piece.boneOffset);
  return { ...piece, positions, normals: null };
}

function easeShirtBack(arm, piece) {
  // The chest skin can cross the back panel between fitted vertices when an arm swings forward.
  const spine = arm.mats.get(arm.skeleton.byName.get('bip01 spine2'));
  if (!spine) return;
  const [cx, cy, cz] = spine.t;
  const positions = piece.positions;
  for (let i = 0; i < positions.length; i += 3) {
    const side = Math.abs(positions[i] - cx);
    const ribs = Math.max(0, 1 - Math.abs(positions[i + 2] - cz) / 10);
    const back = Math.min(1, Math.max(0, (cy - positions[i + 1] - 4) / 5));
    const edge = Math.min(1, Math.max(0, (16 - side) / 7));
    positions[i + 1] -= 2.2 * ribs * back * edge;
  }
}

function finishShirtClearance(arm, fit, morph, sources) {
  if (!fit.shirtPoses?.length) return;
  const shirts = fit.targets.filter(piece => piece.prepareClearance === 'wholeShirt');
  const skin = arm.pieces.filter(piece => isMorphedBodySlot(piece.slot));
  const { skeleton, fns } = arm;
  for (const { pose, mats } of fit.shirtPoses) {
    const ctx = { skeleton, fns, pose, mats, skinBatch: fns.skinBatch };
    const reference = shirts.map(piece => referencePiece({
      ...piece, ...sources.get(piece),
      bodyClearance: { ...piece.bodyClearance, clearance: 0.65 },
    }, ctx));
    const before = reference.map(piece => piece.positions.slice());
    poseEquipmentMorph([...skin.map(piece => referencePiece(piece, ctx)), ...reference], morph, {
      ...ctx, preMorphed: new Set(reference),
    });
    for (const [i, piece] of reference.entries()) sources.set(shirts[i], bakeSourceDisplacement(ctx, piece, before[i]));
  }
}

// Fit these garments in the bind pose for each body shape. Animation skins
// the fitted source without searching the same body surfaces each frame.
export function preparedEquipmentSources(arm, morph) {
  const fit = arm.preparedEquipmentFit;
  if (!fit || !morph) return null;
  const shape = bodyVertexMorph(morph);
  if (!shape) return null;
  const key = JSON.stringify(shape);
  if (fit.key === key) return fit.sources;
  const { skeleton, fns } = arm;
  const { pose, mats } = fit;
  const reference = arm.pieces.map(piece => referencePiece(piece, { skeleton, fns, pose, mats }));
  const rig = { pieces: reference, skeleton, pose, mats };
  const targets = fit.targets.map(piece => reference[arm.pieces.indexOf(piece)]);
  const before = targets.map(piece => piece.positions.slice());
  poseEquipmentMorph(reference, morph, { skeleton, pose, mats, skinBatch: fns.skinBatch });
  for (const piece of targets) if (piece.prepareClearance === 'wholeShirt') easeShirtBack(rig, piece);
  if (fit.trouserSlots.size) {
    const options = { poseOnly: true };
    fitTrousersUnderGreaves(rig, arm.legWear, options);
    fitTrouserCalves(rig, arm.legWear, options);
    tuckTrouserCuffs(rig, arm.legWear, options);
  }
  fit.key = key;
  fit.sources = new Map(targets.map((piece, i) => [fit.targets[i], bakeSourceDisplacement(rig, piece, before[i])]));
  finishShirtClearance(arm, fit, morph, fit.sources);
  return fit.sources;
}
