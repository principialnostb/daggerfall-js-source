import { clipGroups, collectTextKeys, extractTracks, normalizeTextKeys } from './mwAnim.js';
import { parseNif } from './mwNifFile.js';
import { trackBinding } from './mwSkin.js';

// A mount (or a bundled KF byte array) owns a file. Different mounts can supply the same virtual path.
// Actors read the same keyframes, while the matching bone references are specific to each rig.
export function bindRigClip(cache, owner, name, bytesOf, skeletonPath, skeleton) {
  let owners = cache?.get(name);
  let entry = owners?.get(owner);
  if (!entry) {
    const bytes = bytesOf();
    if (!bytes?.length) return { ok: false, error: 'no animation file - the archive carries no first-person .kf' };
    let nif;
    try { nif = parseNif(bytes, { packedClips: true }); }
    catch (error) { return { ok: false, error: error.message }; }
    const keys = normalizeTextKeys(collectTextKeys(nif));
    entry = { source: { ok: true, keys, groups: clipGroups(keys), trackMap: extractTracks(nif) }, rigs: new Map() };
    if (cache) {
      if (!owners) cache.set(name, (owners = new WeakMap()));
      owners.set(owner, entry);
    }
  }
  let bound = entry.rigs.get(skeletonPath);
  if (!bound) {
    bound = { ...entry.source, binding: skeleton ? trackBinding(skeleton, entry.source.trackMap) : null };
    if (cache) entry.rigs.set(skeletonPath, bound);
  }
  return bound;
}
