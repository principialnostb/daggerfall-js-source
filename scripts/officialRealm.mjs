import { readFileSync, mkdirSync, existsSync, mkdtempSync, renameSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rollup, VERSION } from 'rollup';
import channel from '../app/lib/gameChannel.cjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const version = '0.1.16336';
const release = 'app-v' + version;
const files = [
  ['DFO-Online-game.json.gz', 'fd428443dd2d389e47bad9d1d772d5a6dd87e224c5a365ad8ba62e33724e1b38'],
  ['DFO-Online-game.pack', '8ba679cf2fcf854e7800c41389234479c89ab00c0ff15e716b6c51758b0277d7'],
];
const target = path.join(root, 'public/official-realm', version);

async function readAsset(name, hash) {
  const cache = path.resolve(process.env.DFO_OFFICIAL_CACHE || path.join(root, '.proving-ground/official-online'));
  const filename = path.join(cache, release + '-' + name);
  if (existsSync(filename)) {
    const bytes = readFileSync(filename);
    if (channel.sha256(bytes) === hash) return bytes;
    throw new Error('Invalid release asset in cache: ' + filename);
  }
  const response = await fetch('https://github.com/JaeTheBoo/dfo-online-releases/releases/download/' + release + '/' + name);
  if (!response.ok) throw new Error(name + ': HTTP ' + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (channel.sha256(bytes) !== hash) throw new Error('Invalid official release digest: ' + name);
  mkdirSync(cache, {recursive:true});
  writeFileSync(filename + '.' + process.pid, bytes);
  renameSync(filename + '.' + process.pid, filename);
  return bytes;
}

// Keep the release's networking implementation and its ESM dependencies separate from the game's modded modules.
export async function prepareOfficialRealm() {
  const index = path.join(target, 'realm-and-account.json');
  const recipe = VERSION + ':' + channel.sha256(readFileSync(fileURLToPath(import.meta.url)));
  if (existsSync(index)) {
    const saved = JSON.parse(readFileSync(index, 'utf8'));
    if (saved.recipe === recipe && saved.files.every(([file, hash]) => existsSync(path.join(target, file)) && channel.sha256(readFileSync(path.join(target, file))) === hash)) return;
  }
  const [header, pack] = await Promise.all(files.map(([name, hash]) => readAsset(name, hash)));
  const manifest = channel.parseManifestFile(header, {version});
  const entries = new Map(manifest.files.map(entry => [entry.path, entry]));
  const bundle = await rollup({
    input: 'realm-entry',
    external: ['node:zlib'], // The release uses this only in Node, after checking DecompressionStream.
    treeshake: {moduleSideEffects:false},
    onwarn(warning, report) {
      if (warning.code === 'UNRESOLVED_IMPORT') throw new Error(warning.message);
      if (warning.code !== 'CIRCULAR_DEPENDENCY') report(warning);
    },
    plugins: [{
      name:'official-game-pack',
      resolveId(id, importer) {
        if (id === 'realm-entry' || id === 'character-sessions' || id === 'assets/original-text-manager.js') return id;
        const name = id.startsWith('./') ? path.posix.join(path.posix.dirname(importer), id) : id;
        return entries.has(name) ? name : null;
      },
      load(id) {
        if (id === 'character-sessions') return 'export { openCharacter, attachCharacter } from "assets/world-C9ZtcBcp.js";';
        if (id === 'realm-entry') return 'export const characterSessions = () => import("character-sessions"); export { Fy as OnlineSession } from "assets/worldTick-D4tsyU5g.js"; export { O as AccountFlow, n as accountCard } from "assets/enhancedAccount-CGPsTb6y.js"; export { bindLanguage } from "assets/textManager-iTFX0q4J.js"; export { V as accountTokenMinter, Ut as sessionPassFor, Ot as noteSessionPass, ft as forgetSessionPass } from "assets/accountClient-YyVCFYlR.js";';
        // Use the modded game's current language for account and relay messages.
        const textManager = 'assets/textManager-iTFX0q4J.js';
        if (id === textManager) return [
          'export * from "assets/original-text-manager.js";',
          'import { U as fallback } from "assets/original-text-manager.js";',
          'let translate = fallback;',
          'export function bindLanguage(t) { translate = t; }',
          'export function U(...args) { return translate(...args); }',
        ].join('\n');
        const f = entries.get(id === 'assets/original-text-manager.js' ? textManager : id);
        if (!f) return null;
        const source = channel.decodeFile(f, pack.subarray(f.offset, f.offset + f.length)).toString('utf8');
        // These two release functions share the socket acquired during character selection.
        if (id === 'assets/world-C9ZtcBcp.js') return source + '\nexport { ntn as openCharacter, itn as attachCharacter };';
        return source;
      },
    }],
  });
  mkdirSync(path.dirname(target), {recursive:true});
  const stage = mkdtempSync(target + '.');
  try {
    const {output} = await bundle.write({dir:stage, format:'es', entryFileNames:'session.mjs', chunkFileNames:'[name]-[hash].mjs'});
    const hashes = output.map(({fileName}) => [fileName, channel.sha256(readFileSync(path.join(stage, fileName)))]);
    writeFileSync(path.join(stage, 'realm-and-account.json'), JSON.stringify({recipe, files:hashes}));
    const cache = path.join(root, '.proving-ground/official-realm-backups');
    mkdirSync(cache, {recursive:true});
    const previous = path.join(cache, path.basename(stage));
    if (existsSync(target)) renameSync(target, previous);
    try {
      renameSync(stage, target);
    } catch (error) {
      if (!existsSync(target) && existsSync(previous)) renameSync(previous, target);
      throw error;
    }
    rmSync(previous, {recursive:true, force:true});
  } finally {
    await bundle.close();
    rmSync(stage, {recursive:true, force:true});
  }
}
