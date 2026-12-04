// PROVING-GROUND (bible/05-Combat/Proving-Ground.md): THE GAME IN OPERATION, DRIVEN BY A SCRIPT.
//
//   node tools/provingGround/run.mjs boot [--lane fork|vanilla|new] [--headed]
//
// Starts its own dev server (installed EMC runs follow their desktop ARENA2, unless overridden by ARENA2_PATH), a Chromium
// with a profile of its own under .proving-ground/ (gitignored) - into which the owner's Morrowind Data Files are
// attached once, through the game's own door (dataSource.js storeMorrowindFiles) - lays the fixed clock
// (tools/provingGround/clock.js) and the lane's settings before the game's code, boots the game and runs the command.
// Nothing of the owner's data, settings or pictures is written outside .proving-ground/.

import { chromium } from 'playwright';
import { freemem } from 'node:os';
import { selectArena2, describeArena2, verifyServedArena2, selectMorrowind, describeMorrowind, verifyStoredMorrowind } from './arena2Edition.mjs';
import { createServer } from 'vite';
import { readFileSync, mkdirSync, existsSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const HOME = join(ROOT, '.proving-ground');
const OUT = join(HOME, 'out');
const PROFILE = join(HOME, 'profile');
const fallbackArena2 = existsSync(join(ROOT, 'ARENA2')) ? join(ROOT, 'ARENA2') : 'D:/Steam/steamapps/common/The Elder Scrolls Daggerfall/DF/DAGGER/ARENA2';
const MW_DATA = process.env.MORROWIND_DATA || (existsSync(join(ROOT, 'Morrowind models', 'Morrowind.bsa')) ? join(ROOT, 'Morrowind models') : 'D:/Steam/steamapps/common/Morrowind/Data Files');
const PORT = Number(process.env.PG_PORT || 5310);

const args = process.argv.slice(2);
const command = args.find((a) => !a.startsWith('--')) ?? 'boot';
const opt = (name, dflt = null) => { const i = args.indexOf(`--${name}`); return i >= 0 ? (args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : true) : dflt; };

/** THE LANES (Proving-Ground.md section 2): the settings each is booted with, laid into localStorage before the game. */
export function laneSeed(lane) {
  const fork = JSON.parse(readFileSync(join(HOME, 'fork-seed.json'), 'utf8'));
  const seed = Object.fromEntries(Object.entries(fork).map(([k, v]) => [k, JSON.stringify(v)]));
  const mods = fork['dfjs-mod-settings'];
  const ui = fork['dagger.ui.v1'];
  if (lane === 'vanilla') {
    // the original game's motion: Morrowind's own clips, no pack, no layer laid over them
    const anim = Object.fromEntries(Object.keys(mods['morrowind-animation']).filter((k) => !k.includes('@')).map((k) => [k, 0]));
    Object.assign(anim, { MotionDoctrine: 0, AnimationOverhaul: 0, OpenMWDynamicAnimations: 0, PlayerWalkSource: 0, PlayerRunSource: 0 });
    seed['dfjs-mod-settings'] = JSON.stringify({ ...mods, 'morrowind-animation': anim });
    seed['dagger.ui.v1'] = JSON.stringify({ ...ui, mwBodyMotion: false, mwFullGait: false });
  } else if (lane === 'new') {
    seed['dagger.ui.v1'] = JSON.stringify({ ...ui, mwFullGait: true });
  } else if (lane === 'smooth') {
    // the owner's build with the clips' corners rounded (loopSeam.js CLIP-SMOOTH) - his animations, smoother
    seed['dagger.ui.v1'] = JSON.stringify({ ...ui, mwFullGait: false, mwClipSmooth: true });
  } else if (lane === 'fork') {
    seed['dagger.ui.v1'] = JSON.stringify({ ...ui, mwFullGait: false, mwClipSmooth: false });
  }
  return seed;
}

async function main() {
  mkdirSync(OUT, { recursive: true });
  const perf = command === 'perf' ? await import('./performance.mjs') : null;
  const studio = command === 'axe-studio-export' ? await import('./axeStudio/capture.mjs') : null;
  const lab = command === 'lab' ? (await import('./lab/server.mjs')).createLabPlugin() : null;
  const shieldCapture = lab && opt('shield-capture') ? await import('./axeStudio/capture.mjs') : null;
  // LAB2: the ground serves the game alone. A second checkout or a data folder inside the root (a worktree, .dream-*)
  // is neither scanned for entries nor watched - one such copy cost the boot minutes and the server gigabytes.
  const aside = ['**/.proving-ground/**', '**/.claude/**', '**/.dream-*/**', '**/.git/**', '**/ARENA2/**', '**/Morrowind models/**', '**/Mods/**', '**/dist/**'];
  const host = perf ? '127.0.0.1' : 'localhost';
  const before = perf && opt('source-baseline');
  if (before && !existsSync(join(before, 'src'))) throw Error('Missing benchmark source directory: ' + before);
  const baseline = before && {name:'performance-baseline', enforce:'pre', load(id) {
    const file = id.replaceAll('\\','/').split('?')[0];
    const prefix = ROOT.replaceAll('\\','/')+'/src/';
    if (!file.toLowerCase().startsWith(prefix.toLowerCase()) || !file.endsWith('.js') || /[?&](?:raw|url)(?:&|$)/.test(id)) return null;
    // This helper is injected by the running Vite plugin and must use that plugin's input format.
    if (file.slice(prefix.length) === 'systems/devGlobUrls.js') return null;
    const source = join(before,'src',file.slice(prefix.length));
    return existsSync(source) ? readFileSync(source,'utf8') || null : null;
  }};
  const emcDir = perf && opt('emc-directory');
  const desktopRenderProfile = emcDir && opt('armour-only') && opt('validation') !== 'diagnostic' ?
    (await import('./desktopRenderProfile.mjs')).buildDesktopRenderSeed(emcDir) : null;
  const selection = selectArena2({ override: process.env.ARENA2_PATH, installedDirectory: desktopRenderProfile && emcDir, fallback: fallbackArena2 });
  const arena2 = desktopRenderProfile ? describeArena2(selection) : null;
  process.env.ARENA2_PATH = arena2?.path ?? selection.path;
  const morrowind = desktopRenderProfile ? describeMorrowind(selectMorrowind({ override: process.env.MORROWIND_DATA, installedDirectory: emcDir })) : null;
  const mount = emcDir ? (await import('./installedEmc.mjs')).installedEmc(emcDir) : null;
  const coldProbe = perf && opt('cold-slot') && { name: 'cold-street-view', enforce: 'pre',
    transform: (await import('./coldStreet.mjs')).coldViewProbe };
  // A timed route runs a fixed revision; watching the entire checkout costs memory during the measurement.
  const freeMiB = () => Math.floor(freemem() / (1024 * 1024));
  const reserve = perf ? Number(opt('min-free-mb', 3072)) : 0;
  if (!Number.isFinite(reserve) || reserve < 0) throw Error('Invalid --min-free-mb');
  if (freeMiB() < reserve) throw Error('Not enough available memory to start the route');
  const evidence = perf && (await import('./runEvidence.mjs')).createRunEvidence({ root: ROOT, directory: emcDir, baseline: before, arena2, morrowind });
  const evidenceFile = perf && join(OUT, 'perf-runtime-' + process.pid + '.json');
  await evidence?.snapshot?.checkpoint('before-vite');
  // Vite drops null inline overrides when merging vite.config.js. Set this on the merged config.
  const fixedRoute = perf && { name: 'performance-fixed-route', config(config) { config.server.watch = null; } };
  const server = await createServer({ root: ROOT, configFile: join(ROOT, 'vite.config.js'), logLevel: 'error', plugins: [evidence?.plugin, fixedRoute, mount?.plugin, (studio ?? shieldCapture)?.capturePlugin(), lab?.plugin, baseline, coldProbe, perf && opt('character-work') && (await import('./characterWork.mjs')).characterWorkPlugin()].filter(Boolean),
    // The measured client imports local ESM; a second Rolldown crawl discovers no packages here.
    optimizeDeps: perf ? { noDiscovery: true, include: [] } : { entries: ['play/index.html'] },
    server: { host, port: PORT, strictPort: true, hmr: false, watch: { ignored: aside }, ...(perf ? { preTransformRequests: false } : {}) } });
  const base = `http://${host}:${PORT}`;
  const perfProfile = opt('perf-profile', 'performance-profile');
  if (perf && !/^[a-z0-9][a-z0-9_-]*$/i.test(perfProfile)) throw Error('Invalid performance profile name');
  // ARENA2 and its derived maps are persisted in IndexedDB by origin. Keep different editions in separate test profiles.
  const profile = arena2 ? join(HOME, 'installed-perf-profiles', perfProfile, arena2.editionSha256.slice(0,32) + '-' + morrowind.cacheSha256.slice(0,32))
    : perf ? join(HOME, perfProfile) : studio ? join(HOME, 'axe-studio-profile') : PROFILE;
  let context, memoryGuard;
  try {
    await server.listen();
    context = await chromium.launchPersistentContext(profile, {
      headless: !opt('headed'),
      ...(perf && !opt('headed') ? { channel: 'chromium' } : {}),
      viewport: { width: 1280, height: 960 },
      args: ['--use-angle=d3d11', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--disable-background-timer-throttling', '--disable-renderer-backgrounding',
        ...(perf ? ['--disable-backgrounding-occluded-windows'] : []),
        ...(perf && opt('no-vsync') ? ['--disable-frame-rate-limit','--disable-gpu-vsync'] : [])],
    });
    if (reserve) {
      memoryGuard = setInterval(() => {
        const free = freeMiB();
        evidence.observeFree(free);
        if (free >= reserve) return;
        evidence.interrupt(free, reserve);
        clearInterval(memoryGuard);
        console.error('Stopping performance route with ' + free + ' MiB available; reserve ' + reserve + ' MiB');
        void context.close().catch(() => {});
      }, 1000);
      memoryGuard.unref();
    }
    // OFFLINE: the ground's game talks to its own server alone - the live services (accounts, POI feeds, the relay) are
    // no part of a run, and a run must not hang on them or tell them anything
    await context.route((url) => !/^(http|ws)s?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//.test(url.href) && !url.href.startsWith('data:') && !url.href.startsWith('blob:'), (route) => route.abort('blockedbyclient'));
    if (perf && !opt('headed')) {
      await context.addInitScript(() => {
        Element.prototype.requestPointerLock = async () => {};
        window.focus = () => {};
      });
    }
    const page = wire(context.pages()[0] ?? await context.newPage());
    lab?.watch(page);
    if (perf) {
      const setup = '/__performance_setup';
      const scenes = String(opt('scene', 'exterior')).split(',');
      const startingViews = String(opt('first-view', 'first')).split(',');
      if (startingViews.length !== 1 && startingViews.length !== scenes.length) throw Error('Supply one starting camera, or one per scene');
      if (scenes.length > 1 && opt('headed') && !opt('batch')) throw Error('Use --batch for multiple performance scenes');
      if (!scenes.every(name => ['exterior','dungeon','town'].includes(name))) throw Error('Unknown performance scene');
      if (opt('headed')) await page.bringToFront();
      await context.route(base + setup, route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Performance Lab</title>' }));
      await ensureMorrowind(page, base, setup, true, morrowind);
      if (morrowind) await verifyStoredMorrowind(page, morrowind);
      if (arena2) await verifyServedArena2(page, arena2);
      await page.reload(); // fresh settings modules for the measured profile
      let scenePage = page;
      for (const [index, scene] of scenes.entries()) {
        if (index) {
          const previous = scenePage;
          scenePage = wire(await context.newPage());
          await previous.close();
          await scenePage.goto(base + setup);
          if (opt('headed')) await scenePage.bringToFront();
        }
        await perf.runPerformance({ desktopRenderProfile, getRunEvidence: evidence.snapshot, installedPack: mount?.stats, page: scenePage, base, opt, scene, firstView:startingViews[index] ?? startingViews[0], out: join(HOME, 'performance') });
      }
      return;
    }
    await ensureMorrowind(page, base, studio ? '/__axe-probe' : lab ? '/__lab/blank' : '/', !!studio);
    const lane = opt('lane', 'fork');
    await context.addInitScript({ content: readFileSync(join(ROOT, 'tools', 'provingGround', 'clock.js'), 'utf8') });
    await context.addInitScript(({ seed }) => {
      if (sessionStorage.getItem('__pgSeeded')) return;
      for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
      sessionStorage.setItem('__pgSeeded', '1');
    }, { seed: studio ? await studio.captureSeed() : laneSeed(lane) });
    if (studio) await studio.capture(await boot(context, page, base, lane), opt('output', join(HOME, 'axe-studio-rig.json')));
    if (command === 'boot') await boot(context, page, base, lane);
    if (command === 'session') { const live = await boot(context, page, base, lane); await session(live, lane, server); }
    if (command === 'lab') {
      const live = await boot(context, page, base, lane, lab.watch);
      const { openLab } = await import('./lab/open.mjs');
      await openLab({ page: live, context, lab, base, out: join(HOME, 'lab') });
    }
  } finally {
    clearInterval(memoryGuard);
    try {
      try { await context?.close(); } finally { await server.close(); }
    } finally {
      if (evidence) {
        writeFileSync(evidenceFile, JSON.stringify(evidence.snapshot(), null, 2));
        console.log('Runtime evidence: ' + evidenceFile);
      }
    }
  }
}

/** A page's own reports in the ground's log: its errors, a failed request, a resource the server does not have. */
function wire(page) {
  page.on('pageerror', (e) => console.error('[page error]', e.message));
  page.on('console', (m) => { if (m.type() === 'error') console.error('[console]', m.text().slice(0, 300)); });
  page.on('requestfailed', (r) => { if (!/ERR_BLOCKED_BY_CLIENT/.test(r.failure()?.errorText ?? '')) console.error('[request failed]', r.url().slice(0, 200), r.failure()?.errorText); });
  page.on('response', (r) => { if (r.status() === 404) console.error('[404]', r.url().slice(0, 200)); });
  return page;
}

/** The owner's Morrowind data in this profile's IndexedDB, attached once through the game's own door. */
/** A page load that outlasts the dev server's first dependency pass (it restarts itself once while it optimises). */
async function load(page, url, tries = 4) {
  for (let i = 1; ; i++) {
    try { await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 120000 }); return; } catch (e) { if (i >= tries) throw e; console.log(`  (reload ${i}: ${e.message.split('\n')[0]})`); }
  }
}

async function ensureMorrowind(page, base, door = '/', coreFilesOnly = false, edition = null) {
  const directory = edition?.path ?? MW_DATA;
  await load(page, `${base}${door}`);
  await page.waitForTimeout(3000);
  const stored = await page.evaluate(async () => (await import('/src/scenes/dataSource.js')).storedMorrowindNames());
  const expected = edition ? edition.archives.map(a => a.name) : ['MORROWIND.ESM','MORROWIND.BSA'];
  const hasCore = expected.every(name => stored.some(path => path.toUpperCase() === name));
  if (coreFilesOnly ? hasCore : stored.length) {
    console.log(`Morrowind data: ${stored.length} files stored`);
    return;
  }
  if (!existsSync(directory)) throw new Error(`no Morrowind Data Files at ${directory} (MORROWIND_DATA)`);
  console.log(`attaching Morrowind data from ${directory} (once) ...`);
  await page.evaluate(coreOnly => { const i = document.createElement('input'); i.type = 'file'; i.id = '__pgDir'; i.webkitdirectory = !coreOnly; i.multiple = true; document.body.appendChild(i); }, coreFilesOnly);
  const files = coreFilesOnly ? readdirSync(directory).filter(f => /^(Morrowind|Tribunal|Bloodmoon)\.(bsa|esm)$/i.test(f)).map(f => join(directory, f)) : directory;
  if (coreFilesOnly && !files.length) throw Error('Set MORROWIND_DATA to the installed Morrowind Data Files directory');
  await page.setInputFiles('#__pgDir', files);
  const n = await page.evaluate(async () => {
    const files = [...document.getElementById('__pgDir').files];
    await (await import('/src/scenes/dataSource.js')).storeMorrowindFiles(files);
    return (await (await import('/src/scenes/dataSource.js')).storedMorrowindNames()).length;
  });
  console.log(`Morrowind data: ${n} files stored`);
}

async function boot(context, page, base, lane, observePage = null) {
  const url = `${base}/play/?shot&play&world&test=nord-warrior&tod=12:00&weather=sunny&wseed=1`;
  console.log(`[${lane}] ${url}`);
  observePage?.(page);
  for (let attempt = 1; ; attempt++) {
    if (attempt > 1) {   // a stuck boot's page is let go whole: a fresh tab, the same profile
      const old = page; page = wire(await context.newPage()); await old.close().catch(() => {});
      observePage?.(page);
    }
    await load(page, url);
    try { await page.waitForFunction(() => window.__shotReady === true, null, { timeout: command === 'lab' ? 600000 : 240000 }); break; } catch (e) {
      // a boot that never readies: its picture and its word kept, then once more from the start
      await page.screenshot({ path: join(OUT, `boot-${lane}-stuck-${attempt}.png`) }).catch(() => {});
      const why = await page.evaluate(() => ({ frame: window.__frame, idle: window.__streamIdle?.(), built: window.__builtCount?.(), title: document.title })).catch(() => null);
      console.log(`  boot not ready (attempt ${attempt}): ${JSON.stringify(why)}`);
      if (attempt >= 3) throw e;
    }
  }
  await page.evaluate(() => window.__pg.freeze());
  await page.evaluate(() => window.__pg.step(60));
  const file = join(OUT, `boot-${lane}.png`);
  await page.screenshot({ path: file });
  const state = await page.evaluate(() => ({ frame: window.__frame, pgFrames: window.__pg.frames(), pos: window.__player?.pos ?? null }));
  writeFileSync(join(OUT, `boot-${lane}.json`), JSON.stringify(state, null, 2));
  console.log(file, JSON.stringify(state));
  return page;
}

/**
 * THE SESSION: the game booted once, then driven by command files - each `.proving-ground/cmd/<name>.mjs` a module whose
 * default export is `async ({ page, step, shot, kit, out }) => result`, run once and answered in `<name>.result.json`
 * (and its pictures beside it). `stop.mjs` ends the session. Local files only: no port is opened for it.
 */
async function session(page, lane, server) {
  const { readdirSync, renameSync } = await import('node:fs');
  const { pathToFileURL } = await import('node:url');
  const CMD = join(HOME, 'cmd');
  mkdirSync(CMD, { recursive: true });
  await page.addScriptTag({ type: 'module', content: readFileSync(join(ROOT, 'tools', 'provingGround', 'kit.js'), 'utf8') });
  await page.waitForFunction(() => !!window.__pgKit);
  const step = (n = 1) => page.evaluate((k) => window.__pg.step(k), n);
  const shot = async (name) => { const file = join(OUT, `${name}.png`); await page.screenshot({ path: file }); return file; };
  const kit = (fn, ...a) => page.evaluate(([f, x]) => window.__pgKit[f](...x), [fn, a]);
  writeFileSync(join(CMD, 'READY'), new Date().toISOString());
  console.log('session ready: drop modules into', CMD);
  for (;;) {
    const jobs = readdirSync(CMD).filter((f) => f.endsWith('.mjs')).sort();
    if (!jobs.length) { await new Promise((r) => setTimeout(r, 300)); continue; }
    const job = jobs[0], name = job.replace(/\.mjs$/, ''), path = join(CMD, job);
    if (name === 'stop') { renameSync(path, path + '.done'); return; }
    let result;
    try {
      await page.addScriptTag({ type: 'module', content: readFileSync(join(ROOT, 'tools', 'provingGround', 'kit.js'), 'utf8') });   // the kit as it stands now
      const mod = await import(pathToFileURL(path).href + `?v=${Date.now()}`);
      result = { ok: true, value: await mod.default({ page, step, shot, kit, out: OUT, lane, server }) };
    } catch (e) { result = { ok: false, error: String(e?.stack ?? e) }; }
    writeFileSync(join(CMD, `${name}.result.json`), JSON.stringify(result, null, 2));
    renameSync(path, path + '.done');
    console.log(`[session] ${name}: ${result.ok ? 'ok' : 'FAILED'}`);
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
