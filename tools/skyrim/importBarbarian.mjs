// Export a fitted Blender scene, pack the material atlases and bind the wardrobe assets.
import { readFileSync, writeFileSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { randomUUID } from 'node:crypto';
import { parseNif } from '../../src/formats/morrowind/mwNifFile.js';
import { buildSkeleton, poseSkeleton, skeletonSpaceMatrices, GRAPH_ROOT } from '../../src/formats/morrowind/mwSkin.js';
import { skinnedMeshesToNif } from '../nifWrite.mjs';
import { drawLook, thumbFile } from '../lookThumbs.mjs';
import { writePng } from '../pngIO.mjs';
import { isMain } from '../lib/isMain.mjs';

const prefixes = {
  helm: 'Hair', bracer_left: 'Left Forearm', bracer_right: 'Right Forearm',
  pauldron_left: 'Left Clavicle', pauldron_right: 'Right Clavicle',
  breeches: 'Groin', boots: 'Right Foot', trophy_belt: 'Groin',
};
const skeletonPath = 'vendor/weapon-sheathing/Data Files/Animations/xbase_anim/xbase_anim_sh.nif';

function save(path, bytes) {
  try { if (readFileSync(path).equals(bytes)) return; }
  catch (err) { if (err.code !== 'ENOENT') throw err; }
  mkdirSync(dirname(path), { recursive: true });
  const temp = path + '.' + randomUUID() + '.tmp';
  try { writeFileSync(temp, bytes); renameSync(temp, path); }
  finally { rmSync(temp, { force: true }); }
}

export function importBarbarian({ scene, work, python = 'python', blender = 'blender', fromBake = false, parts = Object.keys(prefixes) }) {
  if (!work || (!fromBake && !scene)) throw new Error('Pass --work=<bake directory> and --scene=<Blender file> or --from-bake');
  mkdirSync(work, { recursive: true });
  const skeleton = buildSkeleton(parseNif(readFileSync(skeletonPath)));
  const rest = skeletonSpaceMatrices(skeleton, poseSkeleton(skeleton, null, null, 0, {}), GRAPH_ROOT);
  const boneMap = new Map([...skeleton.nodes].map(([ref, node]) => [node.name.toLowerCase(), { name: node.name, bind: rest.get(ref) }]));
  const reports = [];
  const sharedTextures = new Set();
  for (const part of parts) {
    if (!prefixes[part]) throw new Error('Unknown wardrobe asset ' + part);
    if (!fromBake) execFileSync(blender, ['-b', resolve(scene), '--python-exit-code', '1', '--python', 'tools/skyrim/exportBarbarian.py', '--', resolve(work), part], { stdio: 'inherit' });
    const stem = 'barbarian_' + part;
    const texture = stem + '.dds';
    const geos = JSON.parse(gunzipSync(readFileSync(join(work, part + '.json.gz'))));
    const used = new Map();
    const shapes = geos.map(({kind, weights, sourceTexture, ...mesh}) => ({
      mesh, name: 'Tri ' + prefixes[part] + ' ' + kind, texture: sourceTexture ?? texture, alphaTest: kind === 'fur',
      material: kind === 'metal' ? { specular: [.27,.25,.23], glossiness: 23 }
        : kind === 'horn' ? { specular: [.20,.16,.11], glossiness: 31 }
        : { specular: [.045,.038,.03], glossiness: 6 },
      weights: weights.map(row => row.map(([name, weight]) => {
        const bone = boneMap.get(name);
        if (!bone) throw new Error(stem + ' requests missing bone ' + name);
        used.set(bone.name, bone);
        return [bone.name, weight];
      })),
    }));
    execFileSync(python, ['tools/skyrim/compressBarbarian.py', join(work, stem + '.png'), join(work, texture), shapes.some(s => s.alphaTest) ? 'cutout' : 'opaque']);
    save('src/assets/mw/textures/' + texture, readFileSync(join(work, texture)));
    if (shapes.some(s => s.texture === 'barbarian_guardhair.dds') && !sharedTextures.has('barbarian_guardhair.dds')) {
      const guard = 'barbarian_guardhair';
      execFileSync(python, ['tools/skyrim/compressBarbarian.py', join(work, guard + '.png'), join(work, guard + '.dds'), 'guardhair']);
      save('src/assets/mw/textures/' + guard + '.dds', readFileSync(join(work, guard + '.dds')));
      sharedTextures.add(guard + '.dds');
    }
    const model = stem + '.nif';
    const bytes = skinnedMeshesToNif(shapes, {node: 'Barbarian ' + part, bones: [...used.values()]});
    save('src/assets/mw/meshes/' + model, bytes);
    save(thumbFile(model), writePng(drawLook([model], { yaw: -.17 })));
    reports.push({ part, ...JSON.parse(readFileSync(join(work, part + '.stats.json'))), nifBytes: bytes.length, ddsBytes: readFileSync(join(work, texture)).length, bones: [...used.keys()] });
  }
  return reports;
}

if (isMain(import.meta.url)) {
  const args=process.argv.slice(2);
  const get=k=>args.find(s=>s.startsWith('--'+k+'='))?.slice(k.length+3);
  const stats=importBarbarian({scene:get('scene'),work:get('work'),python:get('python')??process.env.PYTHON,blender:get('blender')??process.env.BLENDER,fromBake:args.includes('--from-bake'),parts:get('parts')?.split(',')});
  console.table(stats.map(({bones,...r})=>({...r,bones:bones.length})));
  writeFileSync(join(get('work'),'game-export.json'), JSON.stringify(stats,null,2));
}

