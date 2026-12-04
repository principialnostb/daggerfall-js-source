// Sample the wardrobe on the same skeleton and with the same morphs as the inventory.
// The Blender fitting scene uses these posed NIFs to place its high-resolution kit.
import { readFileSync, writeFileSync, mkdirSync, existsSync, openAsBlob } from 'node:fs';
import { resolve, basename, join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { MwBsaFile } from '../../src/formats/morrowind/mwBsaFile.js';
import { decodeTextureImage } from '../../src/formats/morrowind/mwTexture.js';
import { assembleFirstPersonArm, poseAssembly, clipReport, raceRecords } from '../../src/formats/morrowind/mwFirstPerson.js';
import { resetClip, sampleTrack } from '../../src/formats/morrowind/mwAnim.js';
import { applyAppearanceSet, BARBARIAN_SET } from '../../src/characters/ownModels/barbarianSet.js';
import { composeWornArmor } from '../../src/formats/morrowind/mwItemMap.js';
import { wornBodyMorphSlot } from '../../src/characters/bodyShape.js';
import { MALE_ATHLETIC_PRESET } from '../../src/characters/bodyMorphs.js';
import { setPref } from '../../src/systems/uiPrefs.js';
import { writePng } from '../pngIO.mjs';

const work = resolve(process.argv[2] || 'scratch/nord-fitting');
mkdirSync(work, { recursive: true });
const mw = process.env.MORROWIND_DATA || 'Morrowind models';
const archive = await MwBsaFile.open(await openAsBlob(join(mw, 'Morrowind.bsa')));
const bodyPack = 'Mods/Bodies/Better Bodies/Underwear/Data Files';
const facePack = "Mods/Textures/Westly's Faces Refurbished/Data Files";
const bodyModel = join(bodyPack, 'Meshes/bb/bb_skinm_no.nif');
const headModel = join(facePack, 'Meshes/b/b_n_nord_m_head12.nif');
const race = raceRecords(readFileSync(join(mw, 'Morrowind.esm'))).get('nord');
setPref('modelCustomization', true);
const pieces = [103, 105, 106, 107, 108, 145, 152].map(templateIndex => ({
  templateIndex, kind: templateIndex >= 145 ? 'clothing' : 'armor', ownStyle: 'barbarian', material: 513,
}));
const pixal = process.argv.includes('--pixal');
const worn = composeWornArmor({ pieces: pixal ? applyAppearanceSet([], BARBARIAN_SET, 'Nord') : pieces, armors: [], clothes: [], bodyPool: [] });
assert.equal(worn.adds.length, pixal ? 9 : 8);
const parts = worn.adds.map(add => ({
  ...add, morphSlot: wornBodyMorphSlot(add.partName), bytes: readFileSync(join('src/assets/mw/meshes', add.model)),
}));
parts.push({ slot: 'head', bones: ['head'], bytes: readFileSync(headModel) },
  { slot: 'betterBodies', bones: [], hideSlots: worn.shadows, bytes: readFileSync(bodyModel) });
const rig = await assembleFirstPersonArm({ skeletonBytes: await archive.load('meshes/base_anim.nif'), parts });
assert.ok(rig.ok, rig.error);
assert.deepEqual(rig.notes, []);
for (const part of parts) assert.ok(rig.pieces.some(p => p.slot === part.slot), part.slot);

const textureCache = new Map();
function exportTexture(file) {
  const key = file.replaceAll('\\', '/').replace(/^textures\//i, '');
  if (textureCache.has(key)) return textureCache.get(key);
  const path = ['src/assets/mw/textures', join(bodyPack, 'Textures'), join(facePack, 'Textures')]
    .map(dir => join(dir, key)).find(existsSync);
  assert.ok(path, 'Missing fitting texture ' + file);
  const { width, height, rgba } = decodeTextureImage(path, readFileSync(path), { levels: 1 }).mips[0];
  const png = join(work, basename(key) + '.png');
  writeFileSync(png, writePng({ width, height, data: rgba }));
  textureCache.set(key, png);
  return png;
}

poseAssembly(rig);
const rest = rig.pieces.map(p => Array.from(p.positions));
poseAssembly(rig, { bodyProportions: MALE_ATHLETIC_PRESET });
const shapes = rig.pieces.map((p, index) => {
  const material = p.material || p.batch.material;
  const row = parts.find(part => part.slot === p.slot);
  return {
    slot: row.model?.replace(/^barbarian_|\.nif$/g, '') || p.slot,
    name: p.shape || p.batch?.name || p.slot,
    rest: rest[index], positions: Array.from(p.positions), normals: Array.from(p.normals || []),
    uvs: Array.from(p.uvs || []), indices: Array.from(p.indices),
    png: exportTexture(material.textureFile), alpha: !!material.alphaTest, gloss: material.glossiness || 0,
  };
});
const motion = await clipReport({ kfBytes: await archive.load('meshes/xbase_anim.kf'), skeleton: rig.skeleton });
for (const group of ['idle', 'walkforward', 'runforward', 'turnleft']) {
  const clip = resetClip(motion.keys, group);
  assert.ok(clip.ok, group);
  for (const fraction of [0, .25, .5, .75, 1]) {
    poseAssembly(rig, { tracks: motion.trackMap, sampleTrack, accumRoot: motion.accumRoot,
      time: clip.startTime + fraction * (clip.stopTime - clip.startTime), bodyProportions: MALE_ATHLETIC_PRESET });
    for (const p of rig.pieces) assert.ok(p.positions.every(Number.isFinite), group + ' ' + p.slot);
    if (group === 'idle' && fraction === .5) {
      rig.pieces.forEach((p, index) => {
        shapes[index].idle = Array.from(p.positions);
        shapes[index].idleNormals = Array.from(p.normals || []);
      });
    }
  }
}
writeFileSync(join(work, 'fitting.json.gz'), gzipSync(JSON.stringify(shapes)));
// Also keep every section of the actor for undressed inspection. The inventory only
// hides covered sections. Those triangles still belong to the underlying body.
const uncovered = parts.filter(p => ['head', 'betterBodies'].includes(p.slot)).map(p => ({...p, hideSlots: []}));
const body = await assembleFirstPersonArm({ skeletonBytes: await archive.load('meshes/base_anim.nif'), parts: uncovered });
assert.ok(body.ok);
assert.deepEqual(body.notes, []);
poseAssembly(body);
const base = body.pieces.map(p => Array.from(p.positions));
const joints = [...body.skeleton.nodes].filter(([ref,node]) => body.mats.has(ref) && /^bip01\b/i.test(node.name))
  .map(([ref,node]) => ({name:node.name, parent:body.skeleton.nodes.get(node.parent)?.name,
    point:Array.from(body.mats.get(ref).t)}));
poseAssembly(body, { bodyProportions: MALE_ATHLETIC_PRESET });
const skin = body.pieces.map((p,i) => {
  const material = p.material || p.batch.material;
  const bones = (p.batch?.skin?.bones || []).map(b => ({
    name:body.skeleton.nodes.get(b.ref)?.name, indices:Array.from(b.indices), weights:Array.from(b.weights),
  }));
  return { slot:p.slot, name:p.shape || p.batch?.name || p.slot,
    file:p.slot === 'head' ? headModel : bodyModel, png:exportTexture(material.textureFile),
    alpha:!!material.alphaTest, gloss:material.glossiness || 0, bones,
    rest:base[i], positions:Array.from(p.positions), indices:Array.from(p.indices),
    normals:Array.from(p.normals || []), uvs:Array.from(p.uvs || []) };
});
const hash = path => createHash('sha256').update(readFileSync(path)).digest('hex');
writeFileSync(join(work, 'actor.json'), JSON.stringify({ weight: race.weight[0], height: race.height[0],
  headModel, bodyModel, headSha256:hash(headModel), bodySha256:hash(bodyModel), joints, skin }));
console.log('Nord male / male-athletic:', shapes.length, 'shapes,', shapes.reduce((n,s) => n+s.indices.length/3,0), 'triangles.');
