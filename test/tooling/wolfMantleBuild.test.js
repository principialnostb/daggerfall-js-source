import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { decodeDds } from '../../src/formats/morrowind/mwDdsFile.js';
import { parseNif } from '../../src/formats/morrowind/mwNifFile.js';
import { flattenNif } from '../../src/formats/morrowind/mwNifMesh.js';
import { readPng } from '../../tools/pngIO.mjs';
import { FEMALE_SKELETON } from '../../tools/skyrim/mwBody.mjs';

test('the authored wolf mantle bakes three wearable palettes from a clean directory', (t) => {
  const parent = realpathSync(tmpdir());
  const dir = mkdtempSync(join(parent, 'wolf-mantle-'));
  t.after(() => {
    const target = realpathSync(dir);
    assert.equal(dirname(target), parent);
    assert.ok(basename(target).startsWith('wolf-mantle-'));
    rmSync(target, { recursive: true });
  });
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const assets = 'src/assets/mw';
  const inputs = ['wolf_mantle_geometry.json.gz', 'wolf_mantle_groom.png', 'wolf_mantle_undercoat.png'];
  for (const path of [FEMALE_SKELETON, ...inputs.map((name) => join(assets, 'source', name))]) {
    const dest = join(dir, path);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(root, path), dest);
  }
  execFileSync(process.execPath, [join(root, 'tools/skyrim/importWolfCloak.mjs'), '--from-source'], {
    cwd: dir, env: { ...process.env, BLENDER: join(dir, 'absent-blender') },
  });

  const asset = (folder, name) => readFileSync(join(dir, assets, folder, name));
  const shapes = ['Wolf_Back_Panel', 'Wolf_Back_Locks', 'Wolf_Upper_Drape', 'Wolf_Nape_Locks', 'Wolf_Shoulder_Locks'];
  for (const [folder, count] of [['meshes', 3], ['textures', 6], ['looks', 3]]) {
    assert.equal(readdirSync(join(dir, assets, folder)).length, count, folder);
  }
  const thumbHashes = new Set();
  for (const colour of ['brown', 'white', 'black']) {
    const stem = `wolf_pelt_${colour}`;
    const nif = asset('meshes', `${stem}.nif`);
    if (colour === 'brown') {
      assert.equal(createHash('sha256').update(nif).digest('hex'), '8fade029b879b01b1c74380ca4e129c90c8a4fd4cc6011d83a92746af790fa3a');
    }
    const batches = flattenNif(parseNif(nif));
    assert.deepEqual(batches.map((b) => b.name), shapes);
    for (const { name, skinned, material } of batches) {
      const locks = name.endsWith('_Locks');
      assert.ok(skinned, name);
      assert.equal(material.alphaTest, locks, name);
      assert.equal(material.textureFile, `${stem}_${locks ? 'clumps' : 'hide'}.dds`);
    }
    for (const [kind, width] of [['hide', 512], ['clumps', 2048]]) {
      const dds = decodeDds(asset('textures', `${stem}_${kind}.dds`));
      assert.deepEqual([dds.width, dds.height], [width, 1024]);
      const last = dds.mips.at(-1);
      assert.deepEqual([last.width, last.height], [1, 1]);
    }
    const thumb = readPng(asset('looks', `${stem}.png`));
    assert.deepEqual([thumb.width, thumb.height], [96, 96]);
    thumbHashes.add(createHash('sha256').update(thumb.data).digest('hex'));
  }
  assert.equal(thumbHashes.size, 3, 'the three inventory previews show distinct palettes');
});
