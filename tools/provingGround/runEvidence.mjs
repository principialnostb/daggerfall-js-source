import { createHash } from 'node:crypto';
import { execFile, execFileSync } from 'node:child_process';
import { closeSync, fstatSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { freemem } from 'node:os';
import { resolve, relative, sep } from 'node:path';
import { promisify } from 'node:util';

const exec = promisify(execFile);
const mib = 1024 ** 2;
import {requiredSources} from './renderValidation.mjs';
const stageSourceFiles = [...requiredSources, 'src/formats/morrowind/mwBonePlacement.js', 'src/render/mwGroundLoot.js',
  'src/characters/bodyMotion/armClearance.js', 'src/formats/morrowind/mwAffine.js', 'src/formats/morrowind/mwGpuSkin.js', 'src/formats/morrowind/mwWolfPeltMotion.js',
  'src/render/charPixelLayer.js', 'src/render/worldPixelLayer.js'];
const renderPassSources = ['furnishingMorrowind', 'furnishingPixelBatch', 'shadowPass', 'farTrees', 'villageShrubFlats', 'villageShrubs']
  .map(name => 'src/render/' + name + '.js');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');

function gitState(root) {
  const git = (...args) => execFileSync('git', ['-c', 'safe.directory=' + root.replaceAll('\\', '/'), '-c', 'core.bare=false', '--no-optional-locks', ...args],
    { cwd: root, encoding: 'utf8', windowsHide: true, timeout: 20000 }).trimEnd();
  try {
    const status = git('status', '--porcelain=v1', '--no-renames', '--untracked-files=normal', '--', 'src', 'app', 'tools', 'vite.config.js', 'package.json');
    const entries = status ? status.split(/\r?\n/) : [];
    return { branch: git('branch', '--show-current'), head: git('rev-parse', 'HEAD'), worktreeRoot: git('rev-parse', '--show-toplevel'),
      dirtyTrackedCount: entries.filter(entry => !entry.startsWith('??')).length, sourceChanges: entries, statusDigest: sha(status) };
  } catch (error) { return { branch: null, head: null, worktreeRoot: root, error: error.message.split('\n')[0] }; }
}

function packIndex(root, file) {
  const fd = openSync(resolve(root, file), 'r');
  try {
    const { size, mtimeMs } = fstatSync(fd);
    const word = Buffer.alloc(4);
    if (readSync(fd, word, 0, 4, 0) !== 4) throw Error('Incomplete pack header');
    const length = word.readUInt32LE();
    if (!length || length > 32 * mib || length >= size - 4) throw Error('Invalid pack index length');
    const index = Buffer.alloc(length);
    if (readSync(fd, index, 0, length, 4) !== length) throw Error('Incomplete pack index');
    return { file, size, mtimeMs, indexSha256: sha(index) };
  } finally { closeSync(fd); }
}

// A whole-process census runs outside the timed routes. Exclude the short-lived census helper and
// its descendants. Working sets can share pages; private bytes indicate commitment, not physical RAM.
async function ownProcesses() {
  if (process.platform !== 'win32') return { processes: null, reason: 'Windows process census unavailable' };
  const script = [
    '$tree=@{}', '$tree[' + process.pid + ']=1',
    '$all=@(Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,CommandLine,WorkingSetSize,PrivatePageCount)',
    'do { $added=0; foreach ($p in $all) { $id=[int]$p.ProcessId; if ($id -ne $PID -and !$tree.ContainsKey($id) -and $tree.ContainsKey([int]$p.ParentProcessId)) { $tree[$id]=1; $added++ } } } while ($added)',
    '$rows=@(foreach ($p in $all) { $id=[int]$p.ProcessId; if ($tree.ContainsKey($id)) { $role=$p.Name; if ($id -eq ' + process.pid + ') { $role="stand/vite" } elseif ($p.CommandLine -match "--type=([a-z0-9-]+)") { $role=$matches[1] }; [pscustomobject]@{pid=$id;role=$role;workingSetBytes=[long]$p.WorkingSetSize;privateBytes=[long]$p.PrivatePageCount} } })',
    '$vram=$null; try { $vram=@(foreach ($g in (Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUProcessMemory -ErrorAction Stop)) { if ($g.Name -match "^pid_(\\d+)_" -and $tree.ContainsKey([int]$matches[1])) { [pscustomobject]@{instance=$g.Name;dedicatedBytes=[long]$g.DedicatedUsage;sharedBytes=[long]$g.SharedUsage} } }) } catch {}',
    '[pscustomobject]@{processes=$rows;gpuAllocations=$vram} | ConvertTo-Json -Depth 4 -Compress',
  ].join('\n');
  try {
    const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 8000 });
    return JSON.parse(stdout.trim());
  } catch (error) { return { processes: null, reason: error.killed ? 'census timeout' : error.code ?? 'census unavailable' }; }
}

export function createRunEvidence({ root, directory, baseline, arena2 = null, morrowind = null }) {
  root = resolve(root);
  const revision = gitState(root);
  const emc = { directory: directory ? resolve(directory) : null,
    packs: directory ? ['emc.pack', 'faces.pack'].map(file => packIndex(directory, file)) : [] };
  const modules = new Map(), disk = new Map(), samples = [];
  let servedDigest, lowestFreeMiB = Math.floor(freemem() / mib), interrupted = null;
  function observeFree(availableMiB) { lowestFreeMiB = Math.min(lowestFreeMiB, availableMiB); }
  const plugin = { name: 'proving-ground-served-source', enforce: 'pre', transform: { order: 'pre', handler(code, id) {
    if (id.includes('?') || !id.endsWith('.js')) return;
    const path = relative(root, id).split(sep).join('/');
    if (!path.startsWith('src/')) return;
    const digest = sha(code);
    if (modules.get(path) !== digest) { modules.set(path, digest); servedDigest = undefined; }
  } } };
  function witness(path) {
    const file = resolve(root, path);
    try {
      const stat = statSync(file);
      let record = disk.get(path);
      if (!record || stat.mtimeMs !== record.time || stat.size !== record.size) {
        record = { time: stat.mtimeMs, size: stat.size, digest: sha(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) };
        disk.set(path, record);
      }
      const servedSha256 = modules.get(path) ?? null;
      return { path, servedSha256, diskSha256: record.digest, match: servedSha256 === record.digest };
    } catch { return { path, servedSha256: modules.get(path) ?? null, diskSha256: null, match: false }; }
  }
  function snapshot() {
    servedDigest ??= sha(JSON.stringify([...modules].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)));
    return { runtime: 'vite-chromium', source: { ...revision, baseline: baseline || null, servedModuleCount: modules.size, servedDigest, required: stageSourceFiles.map(witness), renderPasses: renderPassSources.map(witness) },
      emc, arena2, morrowind, memory: { samples: [...samples], lowestFreeMiB, interrupted } };
  }
  snapshot.checkpoint = async (label, page) => {
    const sample = { label, time: new Date().toISOString(), availableMiB: Math.floor(freemem() / mib), node: process.memoryUsage() };
    observeFree(sample.availableMiB);
    if (page && !page.isClosed()) {
      let session;
      try { session = await page.context().newCDPSession(page); sample.rendererHeap = await session.send('Runtime.getHeapUsage'); }
      catch { sample.rendererHeap = null; }
      finally { await session?.detach().catch(() => {}); }
    }
    Object.assign(sample, await ownProcesses());
    samples.push(sample);
  };
  return { plugin, snapshot, observeFree, interrupt(freeMiB, reserveMiB) {
    interrupted = { at: new Date().toISOString(), freeMiB, reserveMiB, node: process.memoryUsage() };
  } };
}
