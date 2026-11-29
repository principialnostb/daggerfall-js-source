import { PackedClipKeys } from './mwPackedClipKeys.js';
import { sampleTrack } from './mwAnim.js';
import { GRAPH_ROOT, poseSkeleton, skeletonSpaceMatrices, skinBatch, isRigidBatchSkin, enableRigidBatchSkin } from './mwSkin.js';
import { attachmentTransform, placeAtBone } from './mwBonePlacement.js';
import { foldPieceBounds, hangAffine, clipUnionBoundsSliced, distinctReachTimes } from './mwPoseBounds.js';

// Accessing rotationKeys/keys on a packed channel would expand the entire clip on the UI thread.
function keysForWorker(group, field) {
  if (!group) return null;
  const packed = group.packedKeys;
  return packed ? { packedKeys: { data: packed.data, dim: packed.dim } } : { [field]: group[field] };
}

function groupForWorker(group) {
  return group && { type: group.type, ...keysForWorker(group, 'keys') };
}

function trackForWorker(track) {
  return {
    rotationType: track.rotationType, axisOrder: track.axisOrder, ...keysForWorker(track, 'rotationKeys'),
    translations: groupForWorker(track.translations), scales: groupForWorker(track.scales),
    xyzRotations: track.xyzRotations?.map(groupForWorker),
  };
}

export function reachBones(skeleton, tracks, pieces) {
  const nodes = new Map(), boundTracks = new Map();
  function includePath(ref) {
    while (ref != null && skeleton.nodes.has(ref) && !nodes.has(ref)) {
      const node = skeleton.nodes.get(ref);
      nodes.set(ref, node);
      const name = node.name.toLowerCase(), track = tracks.get(name);
      if (track && !boundTracks.has(name)) boundTracks.set(name, track);
      ref = node.parent;
    }
  }
  for (const p of pieces) {
    if (p.kind !== 'skinned') includePath(p.attachRef);
    else {
      const { skin } = p.batch;
      includePath(skin.skeletonRoot);
      includePath(skin.rootBone);
      for (const bone of skin.bones) includePath(bone.ref);
    }
  }
  return { nodes, tracks: boundTracks };
}

export function makeReachJob(arm, tracks, times, accumRoot) {
  const binding = reachBones(arm.skeleton, tracks, arm.pieces);
  const boundTracks = new Map();
  for (const [name, track] of binding.tracks) boundTracks.set(name, trackForWorker(track));
  const pieces = arm.pieces.map(p => {
    if (p.kind !== 'skinned') {
      const h = p.hang;
      return { source: p.source, attachRef: p.attachRef, mirrored: p.mirrored, boneOffset: p.boneOffset,
        hang: h && { rot: h.rot, size: h.size, anchor: h.anchor, hookLocal: h.hookLocal } };
    }
    const { positions, skin } = p.batch;
    const bones = skin.bones.map(({ ref, invBind, indices, weights }) => {
      return { ref, invBind, indices, weights };
    });
    return { batch: { positions, skin: { bones, transform: skin.transform, shapeTransform: skin.shapeTransform,
      skeletonRoot: skin.skeletonRoot, rootBone: skin.rootBone } }, rigidSkin: isRigidBatchSkin(p.batch) };
  });
  return { kind: 'reachBounds', pieces, nodes: binding.nodes, tracks: boundTracks, times, accumRoot };
}

function restorePacked(group) {
  if (group?.packedKeys) {
    const { data, dim } = group.packedKeys;
    group.packedKeys = new PackedClipKeys(data, dim);
  }
}

export async function calculateReachBounds(job, options = {}) {
  for (const track of job.tracks.values()) {
    restorePacked(track);
    restorePacked(track.translations);
    restorePacked(track.scales);
    track.xyzRotations?.forEach(restorePacked);
  }
  const skeleton = { nodes: job.nodes }, pieces = job.pieces;
  for (const p of pieces) {
    if (p.rigidSkin) enableRigidBatchSkin(p.batch);
    p.positions = new Float32Array((p.batch?.positions ?? p.source).length);
  }
  const state = { bounds: null };
  const poseAt = time => {
    const pose = poseSkeleton(skeleton, job.tracks, sampleTrack, time, { accumRoot: job.accumRoot });
    const mats = skeletonSpaceMatrices(skeleton, pose, GRAPH_ROOT);
    for (const p of pieces) {
      if (p.batch) skinBatch(p.batch, skeleton, pose, mats, p.positions, null);
      else {
        const at = attachmentTransform(mats, p.attachRef);
        placeAtBone(p.source, p.hang ? hangAffine(at, p.hang) : at, p.mirrored, p.positions, p.boneOffset);
      }
    }
    state.bounds = foldPieceBounds(pieces);
  };
  return clipUnionBoundsSliced(state, poseAt, distinctReachTimes(job.tracks, job.times), options);
}
