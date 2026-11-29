import { fitCloakOver } from '../formats/morrowind/mwCloakFit.js';
import { attachmentTransform } from '../formats/morrowind/mwBonePlacement.js';
import { poseSkeleton, skeletonSpaceMatrices, skinBatch, isRigidBatchSkin, enableRigidBatchSkin } from '../formats/morrowind/mwSkin.js';

const fns = { poseSkeleton, skelMats: skeletonSpaceMatrices, skinBatch, attachmentTransform };

/** Retain the authored bind data for the fit. A subarray may point into a much larger source mesh or archive. */
export function makeCloakFitJob(arm, { isCloak, isUnder, poses }) {
  if (!arm.pieces.some(piece => piece.kind === 'skinned' && isCloak(piece))) return null;
  const slices = new WeakMap();
  function field(value) {
    if (!ArrayBuffer.isView(value) || value.byteLength === value.buffer.byteLength) return value;
    let copy = slices.get(value);
    if (!copy) {
      copy = value instanceof Uint8Array ? Uint8Array.from(value) : value.slice();
      slices.set(value, copy);
    }
    return copy;
  }
  const transform = t => t && ({ rotation: field(t.rotation), translation: field(t.translation), scale: t.scale });
  const nodes = new Map();
  for (const [ref, node] of arm.skeleton.nodes) {
    nodes.set(ref, { name: node.name, parent: node.parent, rest: transform(node.rest) });
  }
  const pieces = [];
  for (let index = 0; index < arm.pieces.length; index++) {
    const piece = arm.pieces[index];
    const cloak = piece.kind === 'skinned' && isCloak(piece);
    if (!cloak && !isUnder(piece)) continue;
    const data = { index, cloak, kind: piece.kind, indices: field(piece.indices) };
    if (piece.kind === 'skinned') {
      const { batch } = piece, { skin } = batch;
      const bones = skin.bones.map(bone => ({
        ref: bone.ref, indices: field(bone.indices), weights: field(bone.weights),
        invBind: bone.invBind && { a: field(bone.invBind.a), t: field(bone.invBind.t) },
      }));
      data.rigidSkin = isRigidBatchSkin(batch);
      data.batch = {
        positions: field(batch.positions), normals: cloak ? field(batch.normals) : null,
        skin: {
          bones, skeletonRoot: skin.skeletonRoot, rootBone: skin.rootBone,
          transform: transform(skin.transform), shapeTransform: transform(skin.shapeTransform),
        },
      };
    } else {
      data.source = field(piece.source);
      data.attachRef = piece.attachRef;
      data.mirrored = piece.mirrored;
      data.boneOffset = field(piece.boneOffset);
    }
    pieces.push(data);
  }
  return { kind: 'cloakFit', skeleton: { nodes, byName: arm.skeleton.byName }, pieces, poses };
}

export function calculateCloakFit(job) {
  if (!job) return { fit: null, changes: [] };
  // Each invocation owns the scratch attached by skinBatch and the batch object replaced by fitCloakOver.
  const pieces = job.pieces.map(p => {
    if (!p.batch) return p;
    const batch = { ...p.batch };
    if (p.rigidSkin) enableRigidBatchSkin(batch);
    return { ...p, batch };
  });
  const fit = fitCloakOver({ pieces, skeleton: job.skeleton, fns }, {
    isCloak: p => p.cloak, isUnder: p => !p.cloak, poses: job.poses, updatePosed: false,
  });
  const changes = [];
  for (let i = 0; i < pieces.length; i++) {
    const p = pieces[i];
    if (!p.cloak || p.batch.positions === job.pieces[i].batch.positions) continue;
    const { positions, normals } = p.batch;
    changes.push({ index: p.index, positions, normals });
  }
  return { fit, changes };
}
