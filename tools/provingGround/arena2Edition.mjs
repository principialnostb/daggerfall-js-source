import { createHash } from 'node:crypto';
import { closeSync, openSync, readFileSync, readdirSync, readSync, realpathSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const core = ['ARCH3D.BSA', 'BLOCKS.BSA', 'MAPS.BSA'];

function selectData({ override, installedDirectory, fallback }, name, variable) {
  if (override) return { source: variable, path: override };
  if (!installedDirectory) return { source: 'default', path: fallback };
  const file = resolve(installedDirectory, '..', 'config.json');
  const config = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  if (typeof config[name] !== 'string' || !config[name].trim()) throw Error('No ' + name + ' selected in ' + file);
  return { source: 'desktop-profile', path: config[name] };
}

export const selectArena2 = options => selectData(options, 'arena2Path', 'ARENA2_PATH');
export const selectMorrowind = options => selectData(options, 'morrowindPath', 'MORROWIND_DATA');

// The catalogue distinguishes retail editions without hashing hundreds of MB at every launch.
// Sample the geometry archives too, and check one whole texture through the game's actual byte reader.
export function describeArena2(selection) {
  const path = realpathSync(selection.path);
  const files = new Map();
  function catalogue(dir, prefix = '') {
    for (const entry of readdirSync(dir, {withFileTypes: true})) {
      const name = entry.name.toUpperCase(), file = join(dir, entry.name);
      if (!entry.isFile() && !entry.isSymbolicLink() && !(name === 'BOOKS' && !prefix)) continue;
      const stat = statSync(file);
      if (stat.isFile()) files.set(prefix + name, {file, size: stat.size});
      else if (!prefix && stat.isDirectory() && name === 'BOOKS') catalogue(file, 'BOOKS/');
    }
  }
  catalogue(path);
  const names = [...files.keys()].sort();
  const entries = names.map(name => [name, files.get(name).size]);
  const hash = createHash('sha256').update(JSON.stringify(entries));
  for (const name of core) {
    const item = files.get(name);
    if (!item?.size) throw Error('Missing ARENA2 archive ' + name + ' in ' + path);
    sampleArchive(hash, item.file, item.size);
  }
  const textures = names.filter(name => /^TEXTURE\.\d+$/.test(name));
  const name = files.has('TEXTURE.233') ? 'TEXTURE.233' : textures[0];
  if (!name) throw Error('No texture archives in ' + path);
  const witness = {name, sha256: digest(readFileSync(files.get(name).file))};
  hash.update(witness.sha256);
  return { schema: 'arena2-catalogue-v1', source: selection.source, path, files: names.length, textures: textures.length,
    books: names.filter(key => /^(?:BOOKS\/)?BOK\d+\.TXT$/.test(key)).length, witness, editionSha256: hash.digest('hex') };
}

function sampleArchive(hash, path, size) {
  const fd = openSync(path, 'r');
  try {
    const block = Buffer.alloc(Math.min(1024, size));
    const last = size - block.length;
    for (const offset of new Set([0, Math.floor(last / 2), last])) {
      if (readSync(fd, block, 0, block.length, offset) !== block.length) throw Error('Incomplete game archive ' + path);
      hash.update(block);
    }
  } finally { closeSync(fd); }
}

export function describeMorrowind(selection) {
  const path = realpathSync(selection.path);
  const files = readdirSync(path).filter(name => /^(Morrowind|Tribunal|Bloodmoon)\.(bsa|esm)$/i.test(name)).sort();
  const archives = files.map(file => {
    const src = join(path, file), stat = statSync(src), hash = createHash('sha256');
    if (!stat.isFile() || !stat.size) throw Error('Invalid Morrowind file ' + src);
    sampleArchive(hash, src, stat.size);
    return {name: file.toUpperCase(), bytes: stat.size, mtimeMs: stat.mtimeMs, sampleSha256: hash.digest('hex')};
  }).sort((a,b) => a.name.localeCompare(b.name, 'en'));
  if (!['MORROWIND.BSA','MORROWIND.ESM'].every(name => archives.some(a => a.name === name))) throw Error('Missing core Morrowind BSA/ESM in ' + path);
  const editionSha256 = digest(JSON.stringify(archives.map(a => [a.name, a.bytes, a.sampleSha256])));
  const cacheSha256 = digest(JSON.stringify([path, editionSha256, archives.map(a => a.mtimeMs)]));
  return {schema: 'morrowind-samples-v1', source: selection.source, path, archives, editionSha256, cacheSha256};
}

// Verify the game's attached IndexedDB Blobs by range, without opening a whole BSA or indexing its contents.
export async function verifyStoredMorrowind(page, edition) {
  const actual = await page.evaluate(async () => {
    const request = r => new Promise((resolve, reject) => { r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error); });
    const db = await request(indexedDB.open('project-dagger'));
    try {
      const store = db.transaction('morrowind').objectStore('morrowind');
      const keys = (await request(store.getAllKeys())).filter(key => /^(Morrowind|Tribunal|Bloodmoon)\.(bsa|esm)$/i.test(key));
      const result = {};
      for (const key of keys) {
        const blob = await request(db.transaction('morrowind').objectStore('morrowind').get(key));
        if (!(blob instanceof Blob) || !blob.size) throw Error('Missing ranged Morrowind storage for ' + key);
        const length = Math.min(1024, blob.size), last = blob.size - length;
        const samples = [];
        for (const offset of new Set([0, Math.floor(last / 2), last])) samples.push(blob.slice(offset, offset + length));
        const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await new Blob(samples).arrayBuffer()));
        result[String(key).toUpperCase()] = {bytes:blob.size, sha256:Array.from(hash, b => b.toString(16).padStart(2,'0')).join('')};
      }
      return result;
    } finally { db.close(); }
  });
  if (Object.keys(actual).length !== edition.archives.length || !edition.archives.every(a => actual[a.name]?.bytes === a.bytes && actual[a.name]?.sha256 === a.sampleSha256)) {
    throw Error('The attached core Morrowind BSA/ESM archives differ from ' + edition.path);
  }
  edition.storedSamples = actual;
}

export async function verifyServedArena2(page, edition) {
  const actual = await page.evaluate(async name => {
    const {getBytes} = await import('/src/scenes/dataSource.js');
    const bytes = await getBytes(name);
    const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
    return Array.from(hash, byte => byte.toString(16).padStart(2, '0')).join('');
  }, edition.witness.name);
  if (actual !== edition.witness.sha256) throw Error('Rendered ARENA2 texture differs from ' + edition.path + ': ' + edition.witness.name);
  edition.witness.servedSha256 = actual;
}
