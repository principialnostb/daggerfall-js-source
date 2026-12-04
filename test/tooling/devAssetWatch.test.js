import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { test } from 'node:test';
import { devAssetWatch } from '../../scripts/devAssetWatch.mjs';

test('native changes, case renames and moved public trees reach ordinary Vite and all listeners; close ends delivery', async t => {
  const parent = realpathSync(tmpdir()), root = mkdtempSync(join(parent, 'dfo-dev-watch-'));
  t.after(() => {
    const target = realpathSync(root);
    assert.equal(dirname(target), parent);
    assert.ok(basename(target).startsWith('dfo-dev-watch-'));
    rmSync(target, { recursive: true, force: true });
  });
  const pub = join(root, 'public'), source = join(root, 'src'), before = join(pub, 'before');
  mkdirSync(before, { recursive: true });
  mkdirSync(source);
  writeFileSync(join(before, 'p.png'), 'old');
  const config = { root, server: { watch: { ignored: ['**/scratch/**'] } }, cacheDir: join(root, 'node_modules/.vite'),
    build: { outDir: 'dist' }, logger: { warn: m => assert.fail(m), error: m => assert.fail(m) } };
  const watcher = new EventEmitter(), received = [], all = [], listeners = new EventEmitter();
  for (const name of ['add', 'addDir', 'change', 'unlink', 'unlinkDir']) watcher.on(name, file => received.push([name,file]));
  watcher.on('all', (name,file) => { all.push([name,file]); listeners.emit('event'); });
  function until(name, file) {
    const has = () => all.some(([type,path]) => type === name && path === file);
    if (has()) return Promise.resolve();
    return new Promise((resolve,reject) => {
      function done() { if (has()) { clearTimeout(timer); listeners.off('event',done); resolve(); } }
      const timer = setTimeout(() => { listeners.off('event',done); reject(Error('missing '+name+' '+file+': '+JSON.stringify(all))); },4000);
      listeners.on('event', done);
    });
  }
  const plugin = devAssetWatch();
  plugin.configResolved(config);
  const skip = config.server.watch.ignored.at(-1);
  if (typeof skip !== 'function') { t.skip('Native subscription unavailable or polling requested'); return; }
  assert.equal(skip(join(source,'render.js')),true);
  assert.equal(skip(source),false);
  assert.equal(skip(join(root,'scripts','source.js')),false);
  watcher.close = async () => { watcher.closed = true; };
  t.after(() => watcher.close());
  await plugin.configureServer({ config, watcher });
  const folder = join(pub,'After'), target = join(folder,'p.png');
  renameSync(before,folder);
  await Promise.all([until('unlink',join(before,'p.png')),until('add',target)]);
  const plain = join(source,'clip.js'), renamed = join(source,'Clip.js');
  writeFileSync(plain,'1');
  await until('add',plain);
  writeFileSync(plain,'222');
  await until('change',plain);
  renameSync(plain,renamed);
  await Promise.all([until('unlink',plain),until('add',renamed)]);
  const excluded = join(source,'node_modules');
  mkdirSync(excluded);
  writeFileSync(join(excluded,'ignored.js'),'nothing');
  rmSync(target);
  await until('unlink',target);
  assert.equal(all.some(([,p]) => p.includes(excluded)),false);
  assert.deepEqual(received,all);
  await watcher.close();
  const count = all.length;
  writeFileSync(target,'after close');
  await new Promise(resolve => setTimeout(resolve,100));
  assert.equal(all.length,count);
  for (const watch of [null,{usePolling:true},{ignored:/custom/},{ignored:['**/src/private/**']}]) {
    const cfg = { ...config, server:{watch} };
    devAssetWatch().configResolved(cfg);
    assert.equal(cfg.server.watch,watch);
  }
});
