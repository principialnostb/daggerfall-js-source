import { bodyVertexMorph, isMorphedBodySlot, measureBodyFrame, weldMorphedNormals } from '../../characters/bodyShape.js';
import { resetClip, sampleTrack } from './mwAnim.js';
import { placeAtBone } from './mwBonePlacement.js';
import { bakeSourceDisplacement, fitThighPlates, fitTrouserCalves, fitTrouserHips, fitTrousersUnderGreaves, isGreavesPanel, tuckTrouserCuffs } from './mwBootFit.js';
import { fitMorphedEquipment, poseEquipmentMorph } from './mwEquipmentFit.js';
import { GRAPH_ROOT } from './mwSkin.js';

function maskWholeShirtChest(arm, piece) {
  const bone = (name) => arm.mats.get(arm.skeleton.byName.get('bip01 ' + name))?.t;
  const hips = bone('pelvis'), chest = bone('spine2'), neck = bone('neck');
  if (!hips || !chest || !neck) return;
  const collarHeight = neck[2] - chest[2];
  if (collarHeight <= 0) return;
  const isCovered = (vertex) => {
    const x = piece.positions[vertex * 3], z = piece.positions[vertex * 3 + 2];
    if (z <= hips[2] + 1 || z >= neck[2]) return false;
    // Keep skin at the open collar. The side panels cover more of the chest.
    const fromCollar = z - (chest[2] + 0.32 * collarHeight);
    return fromCollar < 0 || Math.abs(x - neck[0]) > 1.8 + 0.42 * fromCollar;
  };
  const indices = [];
  const skin = piece.indices;
  for (let i = 0; i < skin.length; i += 3) {
    const a = skin[i], b = skin[i + 1], c = skin[i + 2];
    if (!isCovered(a) || !isCovered(b) || !isCovered(c)) indices.push(a, b, c);
  }
  if (indices.length < skin.length) {
    const masked = skin.slice(0, indices.length);
    masked.set(indices);
    piece.indices = masked;
  }
}

export function prepareEquipmentFit(arm) {
  const slots = new Set(arm.legWear.filter(row => row.legWear === 'trousers' || row.legWear === 'footwear' || isGreavesPanel(row)).map(row => row.slot));
  fitBaseGarments(arm);
  // An exposed knee and its neighbours must bend from the same fitted
  // shape as the armour. Applying width in posed space shifts a raised knee
  // sideways through the poleyn, even when both fit in the standing pose.
  const fitLegs = arm.legWear.some(row => row.legWear === 'footwear' || isGreavesPanel(row));
  const fitArms = arm.pieces.some(piece => piece.prepareClearance === 'armGuard');
  const targets = arm.pieces.filter(piece => slots.has(piece.slot) || piece.prepareClearance);
  if (!targets.length) return;
  const shirtBones = new Set(targets.filter(piece => piece.prepareClearance === 'wholeShirt')
    .flatMap(piece => (piece.batch?.skin?.bones ?? []).filter(bone => bone.ref != null).map(bone => bone.name.toLowerCase())));
  if (['l upperarm', 'r upperarm', 'l forearm', 'r forearm'].every(bone => shirtBones.has(`bip01 ${bone}`))) {
    // Both arms are enclosed by the bound sleeves. Keep wrists and hands,
    // and leave the underlying skin surfaces available as fitting donors.
    arm.pieces = arm.pieces.filter(piece => !/^(?:upperarm|forearm)(?::|$)/.test(piece.bodySection ?? piece.slot));
    if (shirtBones.has('bip01 pelvis') && shirtBones.has('bip01 spine2')) {
      for (const piece of arm.pieces) {
        if ((piece.bodySection ?? piece.slot) === 'chest') maskWholeShirtChest(arm, piece);
      }
    }
  }
  // With only boots or one gauntlet equipped the skin can be continuous
  // all the way up to the chest. Keep both edges of every skin seam in the
  // same space even when one edge is several body sections from the armour.
  if (fitLegs || fitArms) targets.push(...arm.pieces.filter(piece => isMorphedBodySlot(piece.slot)));
  arm.preparedEquipmentFit = {
    pose: arm.pose, mats: arm.mats, targets,
    wholeTrouserSlots: new Set(arm.legWear.filter(row => row.wholeTrousers).map(row => row.slot)),
  };
}

function fitBaseGarments(arm) {
  // Cuirass-slot shirts can be rigid panels. Their neutral fit must be baked
  // before the NPC mesh is uploaded, even when no editor morph is active.
  const garments = arm.pieces.filter(piece => piece.bodyClearance?.trouserTop || piece.bodyClearance?.outfitChest ||
    piece.prepareClearance === 'shirtPanel' || piece.prepareClearance === 'jerkin');
  if (!garments.length) return;
  const { skeleton, fns, pose, mats } = arm;
  const bare = arm.pieces.filter(piece => isMorphedBodySlot(piece.slot));
  const frame = measureBodyFrame(bare.length ? bare : garments, skeleton, mats, garments.some(piece => piece.bodyClearance.trouserTop));
  if (!frame) return;
  const reference = garments.map(piece => {
    let fit = piece.bodyClearance;
    if (fit.outfitChest) {
      // Only the torso and upper arms support the collar. Using all the body's
      // sections would also expand boots, hems and the far side of the neckline.
      const sources = fit.sources.filter(batch => ['chest', 'upperarm', 'clavicle'].includes(batch.fitSlot));
      // Leave room between the collar vertices: the rounded shoulder can
      // cross the middle of a flat panel as the upper arm swings forward.
      fit = { ...fit, sources, clearance: 1.65, maxDistance: 5, maxPush: 4 };
    }
    return { ...piece, bodyClearance: fit, positions: piece.positions.slice(), normals: null };
  });
  fitMorphedEquipment(reference, false, frame, { skeleton, pose, mats, skinBatch: fns.skinBatch });
  for (const [i, piece] of garments.entries()) {
    const fitted = reference[i];
    if (!fitted.positions.some((value, j) => value !== piece.positions[j])) continue;
    Object.assign(piece, bakeSourceDisplacement(arm, fitted, piece.positions));
    piece.positions.set(fitted.positions);
  }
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
  const options = { poseOnly: true };
  fitThighPlates(rig, arm.legWear, options);
  if (fit.wholeTrouserSlots.size) {
    fitTrousersUnderGreaves(rig, arm.legWear, options);
    fitTrouserHips(rig, arm.legWear, options);
    fitTrouserCalves(rig, arm.legWear, options);
  }
  tuckTrouserCuffs(rig, arm.legWear, { ...options, fitSkin: true });
  const skin = targets.filter(piece => isMorphedBodySlot(piece.slot));
  if (skin.length) weldMorphedNormals(skin, measureBodyFrame(skin, skeleton, mats, false));
  fit.key = key;
  fit.sources = new Map(targets.map((piece, i) => [fit.targets[i], bakeSourceDisplacement(rig, piece, before[i],
    isMorphedBodySlot(piece.slot) ? piece.normals : null)]));
  finishShirtClearance(arm, fit, morph, fit.sources);
  return fit.sources;
}
