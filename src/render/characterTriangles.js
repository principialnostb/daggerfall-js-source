import { isCloakSlot } from '../characters/ownModels/ownClothingModels.js';

export function fiberScatter(slot, studio) {
  if (studio) return 0;
  return slot === 'hair' ? 0.7 : isCloakSlot(slot) ? 0.55 : 0;
}

/** Adjacent complete triangles in one VAO already share its program, palette and GL state.
 * The visible range uniforms below are the remaining boundaries of the base colour pass. */
export function lastCharacterRange(mesh, index, studio) {
  const ranges = mesh.ranges, first = ranges[index];
  if (!Number.isInteger(first.first) || first.first < 0 || first.count <= 0 || first.count % 3 !== 0) return index;
  let end = first.first + first.count;
  while (index + 1 < ranges.length) {
    const next = ranges[index + 1];
    if (next.hidden || next.first !== end || next.count <= 0 || next.count % 3 !== 0 ||
        !(end + next.count <= mesh.count) || next.tex !== first.tex ||
        (next.alphaCut || 0) !== (first.alphaCut || 0) ||
        (!studio && (next.slot === 'hair') !== (first.slot === 'hair')) ||
        fiberScatter(next.slot, studio) !== fiberScatter(first.slot, studio) ||
        next.twoSidedLight !== first.twoSidedLight ||
        (mesh.skin && !!next.piece?.mirrored !== !!first.piece?.mirrored)) break;
    end += next.count;
    index++;
  }
  return index;
}

/** Ranges keep their triangle-list offsets in all passes, including shadow replay. */
export function drawCharacterTriangles(gl, mesh, first, count) {
  if (mesh.skinIndexed) gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, first * 4);
  else gl.drawArrays(gl.TRIANGLES, first, count);
}

export function drawCharacterInstances(gl, mesh, first, count, instances) {
  if (mesh.skinIndexed) gl.drawElementsInstanced(gl.TRIANGLES, count, gl.UNSIGNED_INT, first * 4, instances);
  else gl.drawArraysInstanced(gl.TRIANGLES, first, count, instances);
}
