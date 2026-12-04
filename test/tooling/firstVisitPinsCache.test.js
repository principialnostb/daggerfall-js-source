import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { firstVisitPinsPlugin, pinsSource, PINS_PATH } from '../../scripts/firstVisitPins.mjs';
import { FIRST_VISIT_COMPUTATIONS, firstVisitPins } from '../../tools/computationPin.mjs';

test('dev reuses pins across pages and servers, then refreshes for file, import and directory changes without a watcher', t => {
  const root = mkdtempSync(join(tmpdir(), 'dfo-pin-cache-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (file, text) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  const declarations = new Map();
  for (const c of Object.values(FIRST_VISIT_COMPUTATIONS)) {
    for (const [file, name] of c.roots) {
      if (!declarations.has(file)) declarations.set(file, new Set());
      declarations.get(file).add(name);
    }
  }
  for (const [file, names] of declarations) write(file, [...names].map(n => 'export function '+n+'() { return 1; }').join('\n'));
  for (const file of ['package-lock.json','scripts/firstVisitPins.mjs','tools/computationPin.mjs','tools/hostScope.mjs']) write(file, '');
  write('src/world/portSites.js', "import { value } from './helper.js'; export function portSitesOn() { return value(); }");
  const dataFile = 'vendor/pack/WorldData/example.json';
  write(dataFile, '{"n": 1}');
  const earlier = new Date('2024-01-01T00:00:00Z');
  utimesSync(join(root, dataFile), earlier, earlier);
  const cacheDir = join(root, 'cache');
  const start = () => {
    const plugin = firstVisitPinsPlugin();
    plugin.configResolved({ root, cacheDir, command: 'serve', server: { watch: null } });
    return () => plugin.load(join(root, PINS_PATH));
  };
  let load = start();
  const fresh = () => pinsSource(firstVisitPins(root));
  const first = load();
  assert.equal(first, fresh());
  const stamp = join(cacheDir, 'first-visit-pins-v1.json');
  const id = () => statSync(stamp, {bigint:true}).ino;
  const identity = id();
  assert.equal(load(), first);
  load = start();
  assert.equal(load(), first);
  assert.equal(id(), identity, 'both cache hits leave the saved result in place');
  const changed = previous => {
    const result = load();
    assert.equal(result, fresh());
    assert.notEqual(result, previous);
    return result;
  };
  write(dataFile, '{"n": 2}');
  utimesSync(join(root, dataFile), earlier, earlier);
  const edited = changed(first);
  write('src/world/helper.js', 'export function value() { return 7; }');
  const foundImport = changed(edited);
  write('src/world/portSites.js', "import { value } from './peer.js'; export function portSitesOn() { return value(); }");
  write('src/world/peer.js', 'export function value() { return 4; }');
  const newImport = changed(foundImport);
  const extra = 'vendor/new-pack/nested/WorldData/data.json';
  write(extra, '{"added":true}');
  const added = changed(newImport);
  rmSync(join(root, extra));
  assert.equal(changed(added), newImport);
  writeFileSync(stamp, '{broken');
  assert.equal(start()(), newImport);
  assert.equal(JSON.parse(readFileSync(stamp)).pins.portSites, firstVisitPins(root).portSites);
});
