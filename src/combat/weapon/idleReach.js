import { clipUnionBounds, distinctReachTimes, poseAssembly, sweepShadowOf } from '../../formats/morrowind/mwFirstPerson.js';
import { reachBones } from '../../formats/morrowind/mwReachPreparation.js';

function include(bounds, box) {
  if (!box) return bounds;
  if (!bounds) return { ...box };
  bounds.minX = Math.min(bounds.minX, box.minX);
  bounds.minY = Math.min(bounds.minY, box.minY);
  bounds.minZ = Math.min(bounds.minZ, box.minZ);
  bounds.maxX = Math.max(bounds.maxX, box.maxX);
  bounds.maxY = Math.max(bounds.maxY, box.maxY);
  bounds.maxZ = Math.max(bounds.maxZ, box.maxZ);
  return bounds;
}

// The lens must have its exact near plane when the hand first draws. A weapon swap keeps the
// same idle clip and the same worn meshes. Only new or rebound pieces need their 25 poses.
export function createIdleReachMeasure(arm, tracks, sampleTrack, accumRoot) {
  let known = new WeakMap(), clipStart, clipStop, nodeCount;
  return (start, stop) => {
    const times = Array.from({ length: 25 }, (_, i) => start + ((stop - start) * i) / 24);
    if (globalThis.__mwPoseAssemblyEdit || globalThis.__mwPoseAssemblyProbe || arm.afterPose) {
      return clipUnionBounds(arm, time => poseAssembly(arm, { tracks, sampleTrack, time, accumRoot }), times);
    }
    if (clipStart !== start || clipStop !== stop || nodeCount !== arm.skeleton.nodes.size) {
      known = new WeakMap();
      clipStart = start;
      clipStop = stop;
      nodeCount = arm.skeleton.nodes.size;
    }
    const missing = [];
    let union = null;
    for (const p of arm.pieces) {
      const c = known.get(p);
      if (c && c.source === p.batch?.positions && c.skin === p.batch?.skin && c.gen === p.sourceGen) union = include(union, c.box);
      else missing.push(p);
    }
    if (missing.length) {
      const binding = reachBones(arm.skeleton, tracks, missing);
      const shadow = sweepShadowOf({ ...arm, pieces: missing, skeleton: { ...arm.skeleton, nodes: binding.nodes } });
      const boxes = [];
      for (const time of distinctReachTimes(binding.tracks, times)) {
        poseAssembly(shadow, { tracks: binding.tracks, sampleTrack, time, accumRoot });
        for (let i = 0; i < missing.length; i++) boxes[i] = include(boxes[i], shadow.pieces[i].box);
      }
      for (let i = 0; i < missing.length; i++) {
        const p = missing[i];
        union = include(union, boxes[i]);
        // Rigid hanging or keyframed attachments can change their placement in place.
        if (p.kind === 'skinned') known.set(p, { source: p.batch.positions, skin: p.batch.skin, gen: p.sourceGen, box: boxes[i] });
      }
    }
    return union && Number.isFinite(union.minX) ? union : null;
  };
}
