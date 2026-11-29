import test from 'node:test';
import assert from 'node:assert/strict';
import { globPattern, modResourceGlob, normalizeModFiles, modPackState, resourceConnectionState, combinedModFileCount } from '../../src/systems/enhancedModResources.js';
import { MOD_PACKS } from '../../src/systems/enhancedModCatalog.js';
test('the mounted desktop manifest has a compact identity and preserves indexed asset URLs', async t => {
  let paths;
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(paths)));
  const shell = globalThis.daggerShell;
  globalThis.daggerShell = { ...shell, testEmc: true };
  t.after(() => { if (shell === undefined) delete globalThis.daggerShell; else globalThis.daggerShell = shell; });
  async function mount(id, list) {
    paths = list;
    const resources = await import('../../src/systems/enhancedModResources.js?manifest=' + id);
    await resources.initEnhancedModResources();
    assert.equal(resources.desktopEmcResource(list[0]), 'dagger://game/test-emc/0');
    return resources.modResourceSignature();
  }
  const files = Array.from({ length: 8000 }, (_, i) => 'Mods/Bodies/' + i + '.nif');
  const first = await mount(1, files);
  assert.ok(first.length < 256);
  assert.equal(await mount(2, files), first);
  assert.notEqual(await mount(3, files.toReversed()), first);
});

test('runtime glob admits exactly the same subtrees and brace extensions',()=>{
 const re=globPattern('../../../Mods/Animations/Test/**/*.{kf,KF}');
 assert.ok(re.test('../../../Mods/Animations/Test/a.kf'));
 assert.ok(re.test('../../../Mods/Animations/Test/sub/a.KF'));
 assert.equal(re.test('../../../Mods/Animations/Test/a.nif'),false);
 assert.equal(re.test('../../../Mods/Animations/Other/a.kf'),false);
});
test('without imports the existing resources and ordering stay intact',()=>{
 const assets={'../../../Mods/Bodies/Better Bodies/Nude/Data Files/Meshes/a.nif':'first','../../../Mods/Bodies/Better Bodies/Underwear/Data Files/Meshes/a.nif':'second'};
 assert.deepEqual(modResourceGlob('../../../Mods/Bodies/Better Bodies/**/*.nif',assets),assets);
 assert.deepEqual(Object.keys(modResourceGlob('../../../Mods/Bodies/Better Bodies/**/*.nif',assets)),Object.keys(assets));
});
test('folder normalization preserves the mod package layout and rejects unrelated files',()=>{
 const pack=MOD_PACKS.find(p=>p.id==='bb');
 const file={webkitRelativePath:'Better Bodies/Nude/Data Files/Meshes/bb/a.nif'};
 assert.equal(normalizeModFiles(pack,[file])[0].path,'Mods/Bodies/Better Bodies/Nude/Data Files/Meshes/bb/a.nif');
 assert.throws(()=>normalizeModFiles(pack,[{webkitRelativePath:'Better Bodies/readme.txt'}]));
 const faces=MOD_PACKS.find(p=>p.id==='texture-westly-faces');
 const picked={webkitRelativePath:'Data Files/Meshes/b/face.nif'};
 assert.equal(normalizeModFiles(faces,[picked])[0].path,
  "Mods/Textures/Westly's Faces Refurbished/Data Files/Meshes/b/face.nif");
});

test('existing build resources are connected and repeated loader views do not inflate the file count',()=>{
 const source={'../../../Mods/Animations/Hit Reactions Animated v2 -- OpenMW/Animations/hit.kf':'url'};
 modResourceGlob('../../../Mods/Animations/Hit Reactions Animated v2 -- OpenMW/**/*.kf',source);
 modResourceGlob('../../../Mods/Animations/Hit Reactions Animated v2 -- OpenMW/**/*.kf',source);
 const state=modPackState('reactions');
 assert.equal(state.connected,true);
 assert.equal(state.imported,false);
 assert.equal(state.count,1);
 assert.equal(modPackState('not-installed').connected,false);
});
test('connection counts include the union of usable build resources and imports without duplicate overrides',()=>{
 assert.deepEqual(resourceConnectionState({count:3,removed:true}),{connected:false,count:0});
 const count=combinedModFileCount(new Set(['mods/skin.dds','mods/body.nif']), ['Mods/SKIN.DDS','Mods/Head.NIF']);
 assert.deepEqual(resourceConnectionState({count}),{connected:true,count:3});
});


test('nested texture add-on resources belong to their own card', async()=>{
 const { packForPath } = await import('../../src/systems/enhancedModCatalog.js');
 const base='../../Mods/Textures/Better Morrowind Armor/';
 assert.equal(packForPath(base+'Data Files/Textures/armor.dds').id,'texture-better-armor');
 assert.equal(packForPath(base+'Complete Armor Joints/Data Files/Textures/joint.dds').id,'texture-armor-joints');
 modResourceGlob('../../Mods/Textures/Better Morrowind Armor/**/*.dds',{
  [base+'Data Files/Textures/armor.dds']:'base',
  [base+'Complete Armor Joints/Data Files/Textures/joint.dds']:'addon',
 });
 assert.equal(modPackState('texture-better-armor').count,1);
 assert.equal(modPackState('texture-armor-joints').count,1);
});

test('EMC overrides remove every old spelling and retain last-write order', async (t) => {
  const prefix = '../../';
  const a = 'Mods/Bodies/Better Bodies/Meshes/A.nif';
  const b = 'Mods/Bodies/Better Bodies/Meshes/B.nif';
  const last = a.replace('/A.', '/a.');
  const keep = 'Mods/Bodies/Better Bodies/Meshes/keep.nif';
  const shell = Object.getOwnPropertyDescriptor(globalThis, 'daggerShell');
  Object.defineProperty(globalThis, 'daggerShell', { configurable: true, value: { testEmc: true } });
  t.after(() => { if (shell) Object.defineProperty(globalThis, 'daggerShell', shell); else delete globalThis.daggerShell; });
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify([a, b, last]), { status: 200 }));
  const { initEnhancedModResources, modResourceGlob } = await import('../../src/systems/enhancedModResources.js?case-override-test');
  await initEnhancedModResources();
  const result = modResourceGlob('../../Mods/**/*.nif', {
    [prefix + a]: 'old', [prefix + a.toUpperCase()]: 'also old', [prefix + keep]: 'kept',
  });
  assert.deepEqual(Object.entries(result), [
    [prefix + keep, 'kept'], [prefix + b, 'dagger://game/test-emc/1'], [prefix + last, 'dagger://game/test-emc/2'],
  ]);
});

test('installed EMC narrows literal folder queries and keeps arbitrary globs, precedence and disconnects', async (t) => {
  const base = 'Mods/Bodies/Better Bodies/';
  const a = base + 'a.nif';
  const b = 'Mods/bodies/better bodies/b.KF';
  const armor = 'Mods/Textures/Better Morrowind Armor/Meshes/b.nif';
  const foreign = 'Mods/Fans/My additions/mesh.nif';
  const custom = 'Mods/Fans/Σ/name.nif';
  const manifest = [a, armor, b, a, foreign, custom];
  const prefix = '../../';
  const storage = { getItem: key => key === 'enhanced-mod-removed-v1' ? '{"texture-better-armor":true}' : null };
  const shell = Object.getOwnPropertyDescriptor(globalThis, 'daggerShell');
  Object.defineProperty(globalThis, 'daggerShell', { configurable: true, value: { testEmc: true, storage } });
  t.after(() => { if (shell) Object.defineProperty(globalThis, 'daggerShell', shell); else delete globalThis.daggerShell; });
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify(manifest)));
  const { initEnhancedModResources, modResourceGlob: glob, modPackState: state } =
    await import('../../src/systems/enhancedModResources.js?desktop-folder-filter-test');
  await initEnhancedModResources();
  const builtIn = { [prefix + a.toUpperCase()]: 'old', [prefix + armor]: 'removed', 'kept.nif': 'local' };
  const url = n => 'dagger://game/test-emc/' + n;
  assert.deepEqual(Object.entries(glob([prefix + base + '**/*.{nif,KF}', prefix + base + '*.KF'], builtIn)), [
    ['kept.nif', 'local'], [prefix + a, url(3)], [prefix + b, url(2)],
  ]);
  assert.equal(state('bb').count, 2);
  // Unknown and multiple package folders retain the original manifest order, even for overlapping patterns.
  assert.deepEqual(Object.keys(glob([prefix + 'Mods/Fans/**/*', prefix + base + '*'], {})),
    [a, b, foreign, custom].map(path => prefix + path));
  assert.deepEqual(Object.entries(glob(prefix + 'Mods/Fans/My additions/*.nif', {})), [[prefix + foreign, url(4)]]);
  // Commas outside brace groups are top-level alternatives under the existing parser.
  assert.deepEqual(Object.keys(glob(prefix + base + '*.kf,**/My additions/*.nif', {})),
    [b, foreign].map(path => prefix + path));
  // Unicode regexp /i accepts both Greek final/lowercase sigma, which do not share a lowercased folder key.
  assert.deepEqual(Object.keys(glob(prefix + 'Mods/Fans/ς/*.nif', {})), [prefix + custom]);
});
