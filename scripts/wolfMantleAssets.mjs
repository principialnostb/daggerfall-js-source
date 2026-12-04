// The original mantle is generated into ignored files, before Vite indexes the assets.
import { parse } from 'acorn';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { FEMALE_SKELETON } from '../tools/skyrim/mwBody.mjs';

const baker = 'tools/skyrim/importWolfCloak.mjs';
const assets = 'src/assets/mw';
const inputs = [FEMALE_SKELETON, ...['geometry.json.gz', 'groom.png', 'undercoat.png']
  .map(name => `${assets}/source/wolf_mantle_${name}`)];
const outputs = ['brown', 'white', 'black'].flatMap(colour => {
  const stem = 'wolf_pelt_' + colour;
  return [`${assets}/meshes/${stem}.nif`, `${assets}/looks/${stem}.png`,
    ...['hide', 'clumps'].map(kind => `${assets}/textures/${stem}_${kind}.dds`)];
});

// --from-source uses static code only. Its dynamic Blender import belongs to the artist's refit command.
function recipeModules(root) {
  const paths = new Set([baker]);
  for (const file of paths) {
    if (!/\.[cm]?js$/i.test(file)) continue; // imported JSON is an input with no module imports
    const { body } = parse(readFileSync(join(root, file), 'utf8'), { ecmaVersion: 'latest', sourceType: 'module' });
    for (const node of body) {
      const dependency = node.source?.value;
      if (typeof dependency === 'string' && dependency.startsWith('.')) paths.add(join(dirname(file), dependency));
    }
  }
  return [...paths];
}

// Include the change time and file identity so replacing an output or restoring its mtime invalidates the cache.
function signature(root, files) {
  const entries = [root, process.version, process.platform, process.arch];
  for (const file of files) {
    const info = statSync(join(root, file), { bigint: true, throwIfNoEntry: false });
    if (!info?.isFile()) return null;
    entries.push([file, String(info.size), String(info.mtimeNs), String(info.ctimeNs), String(info.ino)]);
  }
  return JSON.stringify(entries);
}

export function ensureWolfMantleAssets(root, cacheDir) {
  const stamp = join(cacheDir, 'wolf-mantle-v1.json');
  let previous;
  try { previous = JSON.parse(readFileSync(stamp, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error; }
  const fixed = [...inputs, 'scripts/wolfMantleAssets.mjs', 'package-lock.json'];
  if (Array.isArray(previous?.modules) && previous.modules.includes(baker) && typeof previous.signature === 'string' &&
      previous.signature === signature(root, [...fixed, ...previous.modules, ...outputs])) return false;

  const modules = recipeModules(root);
  const sources = [...fixed, ...modules];
  const before = signature(root, sources);
  execFileSync(process.execPath, [baker, '--from-source', '--original-only'], { cwd: root, stdio: 'inherit' });
  if (before && before === signature(root, sources)) {
    const complete = signature(root, [...sources, ...outputs]);
    if (complete) {
      mkdirSync(cacheDir, { recursive: true });
      const temporary = stamp + '.' + randomUUID() + '.tmp';
      try {
        writeFileSync(temporary, JSON.stringify({ modules, signature: complete }));
        renameSync(temporary, stamp);
      } finally { rmSync(temporary, { force: true }); }
    }
  }
  return true;
}
