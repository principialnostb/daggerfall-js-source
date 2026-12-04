import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import { ensureWolfMantleAssets } from '../../scripts/wolfMantleAssets.mjs';
import { FEMALE_SKELETON } from '../../tools/skyrim/mwBody.mjs';

test('Vite reuses complete baked mantles and rebuilds changed inputs, indirect helpers and individual products', t => {
  const temp = realpathSync(tmpdir());
  const root = mkdtempSync(join(temp, 'dfo-mantle-cache-'));
  t.after(() => {
    const directory = realpathSync(root);
    assert.equal(dirname(directory), temp);
    assert.ok(basename(directory).startsWith('dfo-mantle-cache-'));
    rmSync(directory, { recursive: true });
  });
  const put = (name, contents) => {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
  };
  const asset = 'src/assets/mw';
  const cache = join(root, 'cache');
  const build = () => ensureWolfMantleAssets(root, cache);
  const source = asset + '/source/wolf_mantle_groom.png';
  for (const path of ['scripts/wolfMantleAssets.mjs', 'package-lock.json', FEMALE_SKELETON, source,
    asset + '/source/wolf_mantle_undercoat.png', asset + '/source/wolf_mantle_geometry.json.gz']) put(path, 'test');
  put('tools/skyrim/library.mjs', "export { paint } from './shade.mjs';");
  put('tools/skyrim/palette.json', '{"tone":1}');
  put('tools/skyrim/shade.mjs', "import palette from './palette.json' with { type: 'json' }; export const paint = palette.tone;");
  put('tools/skyrim/importWolfCloak.mjs', `
    import { writeFileSync, mkdirSync, existsSync } from 'node:fs';
    import { dirname } from 'node:path';
    import { paint } from './library.mjs';
    if (!process.argv.includes('--from-source') || !process.argv.includes('--original-only')) throw Error('wrong recipe');
    if (existsSync('fail')) process.exit(1);
    for (const colour of ['brown', 'white', 'black']) {
      const name = 'wolf_pelt_' + colour;
      for (const path of ['meshes/' + name + '.nif', 'looks/' + name + '.png',
        'textures/' + name + '_hide.dds', 'textures/' + name + '_clumps.dds']) {
        const file = 'src/assets/mw/' + path;
        mkdirSync(dirname(file), { recursive: true });
        writeFileSync(file, String(paint));
      }
    }`);
  assert.equal(build(), true);
  assert.equal(build(), false);
  put('tools/skyrim/palette.json', '{"tone":12}');
  assert.equal(build(), true);
  put('tools/skyrim/shade.mjs', 'export const paint = 22;');
  assert.equal(build(), true);
  const texture = asset + '/textures/wolf_pelt_black_clumps.dds';
  assert.equal(readFileSync(join(root, texture), 'utf8'), '22');
  put(texture, '00');
  assert.equal(build(), true);
  assert.equal(readFileSync(join(root, texture), 'utf8'), '22');
  const thumbnail = join(root, asset, 'looks/wolf_pelt_white.png');
  rmSync(thumbnail);
  put('fail', '');
  assert.throws(build);
  assert.equal(existsSync(thumbnail), false);
  rmSync(join(root, 'fail'));
  assert.equal(build(), true);
  assert.ok(existsSync(thumbnail));
  put(source, 'repainted');
  assert.equal(build(), true);
  assert.equal(build(), false);
});
