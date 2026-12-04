import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

const runtime = process.argv[2];
if (!runtime || !existsSync(path.join(runtime, 'DFO Online Mod.exe'))) throw new Error('Pass the unpacked 13.11 Windows runtime directory.');
const root = process.cwd();
const sha = execFileSync('git', ['-c', 'safe.directory=' + root.replaceAll('\\', '/'), 'rev-parse', '--short=12', 'HEAD'], {encoding:'utf8'}).trim();
const releaseDir = path.resolve('app/release');
mkdirSync(releaseDir, {recursive:true});
const work = mkdtempSync(path.join(releaseDir, '.0412-'));
const out = path.join(work, 'client');
const appDir = path.join(out, 'resources/app');
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const write = (file, value) => writeFileSync(file, JSON.stringify(value, null, 2));
execFileSync(process.execPath, ['.build-13.11-test-medium.mjs', '--stage-for-updates'], {
  stdio:'inherit', env:{...process.env, DFO_LOCAL_BUILD_SHA:sha, DFO_TEST_OUTPUT:work, DFO_TEST_PUBLIC:'0'},
});
mkdirSync(path.dirname(appDir), {recursive:true});
renameSync(path.join(work, 'stage'), appDir);
for (const name of readdirSync(runtime)) {
  if (name !== 'resources') cpSync(path.join(runtime, name), path.join(out, name), {recursive:true});
}
const lock = read('app/package-lock.json');
for (const [name, info] of Object.entries(lock.packages)) {
  if (!name || info.dev) continue;
  const source = path.join('app', name);
  if (!existsSync(source) && info.optional) continue;
  if (read(path.join(source, 'package.json')).version !== info.version) throw new Error('Desktop dependency does not match the lockfile: ' + name);
  cpSync(source, path.join(appDir, name), {recursive:true});
}
const pkg = read(path.join(appDir, 'package.json'));
Object.assign(pkg, {productName:'DFO 04.12 Build', version:'0.1.16336-mod.412', main:'local.cjs'});
write(path.join(appDir, 'package.json'), pkg);
writeFileSync(path.join(appDir, 'local.cjs'), "process.env.DAGGER_USER_DATA ||= require('node:path').join(process.resourcesPath, '../../04.12-profile');\nrequire('./main.cjs');\n");
const profile = path.join(releaseDir, '04.12-profile');
mkdirSync(profile, {recursive:true});
const cfg = {arena2Path:path.resolve('ARENA2')};
if (process.env.MORROWIND_PATH) cfg.morrowindPath = path.resolve(process.env.MORROWIND_PATH);
if (!existsSync(path.join(profile, 'config.json'))) write(path.join(profile, 'config.json'), cfg);
const final = path.join(releaseDir, 'DFO-04.12-' + path.basename(work).slice(6));
renameSync(out, final);
const launch = path.join(releaseDir, 'Start 04.12.cmd');
writeFileSync(launch + '.' + process.pid, '@echo off\r\nstart "" "%~dp0' + path.basename(final) + '\\DFO Online Mod.exe"\r\n');
renameSync(launch + '.' + process.pid, launch);
console.log('04.12 build:', path.join(final, 'DFO Online Mod.exe'));
