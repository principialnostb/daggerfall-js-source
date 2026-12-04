import { chooseCharacterRollSeed, verifyCharacterRoll } from './characterRoll.mjs';
import { parseRequiredPaths, sampleRouteCoverage, waitForNativeTownBuilds } from './routeCoverage.mjs';
import { animationAssetFailure, chooseValidation, readRenderSettings, rowValidation, reportValidation } from './renderValidation.mjs';
import { equippedBodyAfterRoute, equippedBodyErrors, runColdStreet, submittedPlayerMesh } from './coldStreet.mjs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createWriteStream, existsSync } from 'node:fs';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';
import { join } from 'node:path';
import { captureSeed } from './axeStudio/capture.mjs';
import { DRESS } from './lab/model.mjs';
import { frameFigures, judgeRun } from '../realGpu/realGpuProbe.mjs';
import { fixtureReference, installCampfireReference } from './fixtureReference.mjs';
import { installFlatPair, sampleFlatPass } from './flatCensus.mjs';
import { comparePerformance } from './comparePerformance.mjs';
import { sampleWorldCalls, verifyShellState } from './worldCensus.mjs';
import { verifyCharacterTiles } from './characterTiles.mjs';
import { captureLocalSpector } from './spectorFrame.mjs';
import { installActorControl } from './actorCensus.mjs';
import { installStreetCrowd, stageStreetCrowd } from './streetCrowd.mjs';
import { installPixelPair, compareFrozenView, compareActorPixels } from './pixelPair.mjs';

const scenes = { exterior: '&region=Daggerfall&loc=Privateer%27s%20Hold', town: '&region=Daggerfall&loc=Daggerfall', dungeon: '&classic' };

async function saveTrace(session, path) {
  const completed = once(session, 'Tracing.tracingComplete');
  await session.send('Tracing.end');
  const [{stream, dataLossOccurred}] = await completed;
  try {
    async function* chunks() {
      for (;;) {
        const part = await session.send('IO.read', {handle: stream});
        yield Buffer.from(part.data, part.base64Encoded ? 'base64' : 'utf8');
        if (part.eof) return;
      }
    }
    await pipeline(chunks(), createWriteStream(path));
    if (dataLossOccurred) throw Error('Incomplete CDP trace: ' + path);
  } finally {
    await session.send('IO.close', {handle: stream});
  }
}

async function sampleRouteAllocations(page, path, metadata, run) {
  const session = await page.context().newCDPSession(page);
  try {
    await session.send('HeapProfiler.enable');
    metadata.heapBefore = await session.send('Runtime.getHeapUsage');
    await session.send('HeapProfiler.startSampling', {
      samplingInterval: metadata.samplingInterval,
      includeObjectsCollectedByMajorGC: true,
      includeObjectsCollectedByMinorGC: true,
    });
    try {
      return await run();
    } finally {
      const { profile } = await session.send('HeapProfiler.stopSampling');
      metadata.heapAfter = await session.send('Runtime.getHeapUsage');
      metadata.samples = profile.samples.length;
      await writeFile(path, JSON.stringify(profile));
    }
  } finally {
    await session.detach();
  }
}

// Executed in the page. A browser refresh while the game skips a beat is part of
// the same game-frame interval, including when the player's FPS cap is enabled.
export function sampleGameFrames(duration) {
  const {ms, turn, heading, recordHitches, turnCycle, camera, simulationRoute, routeMetres, arrival} = typeof duration === 'number' ? {ms:duration} : duration;
  return new Promise((resolve, reject) => {
    let frame = window.__frame, first, last, raf;
    let moving = false, simMs = 0, startEdge;
    // The native motor owns position, speed and collision. Sample its actual world path at equal horizontal distances.
    let walked = 0, previousPosition;
    const checkpoints = [];
    function trackPosition() {
      const position = window.__player.pos;
      const dx = position[0] - previousPosition[0], dz = position[2] - previousPosition[2];
      const step = Math.hypot(dx, dz);
      while (step > 0 && checkpoints.length <= 32) {
        const crossing = routeMetres * checkpoints.length / 32;
        if (crossing > walked + step) break;
        const t = (crossing - walked) / step;
        checkpoints.push(previousPosition.map((v,i) => v + t * (position[i] - v)));
      }
      walked += step;
      for (let i = 0; i < 3; i++) previousPosition[i] = position[i];
    }
    let returnStart = null, lastReturnFrame, landed = false, closed = false;
    const arrivalGaps = arrival ? [] : null;
    const phaseProfile = arrival && window.__returnFrameProfile;
    const key = type => document.dispatchEvent(new KeyboardEvent(type, { key:'w', code:'KeyW', bubbles:true, cancelable:true }));
    function routeEdge() {
      const view = window.__renderer._view, arm = window.__perfArm?.status();
      return { frame:window.__frame, pos:[...window.__player.pos], liveSpeed:window.__pgLiveSpeed?.(),
        ...(arrival && window.__returnCharacterGuard ? {health:window.__playerEntity.health, overlay:window.__overlayKind?.() ?? null,
          attemptedHits:window.__returnCharacterGuard.attemptedHits} : {}),
        ...(view ? {cameraForward:[-view[2],-view[6],-view[10]]} : {}),
        ...(arm ? {view:arm.viewMode, posedGroup:arm.posedGroup, movement:arm.movementSource, action:arm.actionSource, idle:arm.idleSource} : {}) };
    }
    let draws = 0, binds = 0, culled = 0, shadowDraws = 0;
    const gaps = [];
    const hitches = [];
    const renderer=window.__renderer, target=camera && (camera==='third' ? window.__perfArm.thirdMesh() : window.__perfArm.mesh());
    const original=renderer?.drawCharacter, own=renderer && Object.hasOwn(renderer,'drawCharacter');
    const player={submissions:0,draws:0};
    if(target && original)renderer.drawCharacter=function(mesh,...args){
      const previous=this.stats.draws, result=original.call(this,mesh,...args);
      const actual = arrival && moving ? (camera === 'third' ? window.__perfArm.thirdMesh() : window.__perfArm.mesh()) : target;
      if(mesh && (!arrival || moving) && mesh===actual){player.submissions++;player.draws+=this.stats.draws-previous;}
      return result;
    };
    let lastProgress = Date.now();
    function watchdog() {
      const remaining = simulationRoute ? 30000 - (Date.now() - lastProgress) : 0;
      if (remaining > 0) timeout = setTimeout(watchdog, remaining);
      else fail('Game frames stalled');
    }
    let timeout = setTimeout(watchdog, simulationRoute ? 30000 : ms + 30000);
    function cleanup() {
      phaseProfile?.stop?.();
      closed = true;
      if (moving) { moving = false; key('keyup'); }
      if(target && original){if(own)renderer.drawCharacter=original;else delete renderer.drawCharacter;}
      clearTimeout(timeout);
      cancelAnimationFrame(raf);
      document.removeEventListener('visibilitychange', visibility);
      if (simulationRoute) window.removeEventListener('pagehide', leaving);
    }
    function fail(reason) { cleanup(); reject(reason instanceof Error ? reason : Error(reason)); }
    function leaving() { fail('Game page left'); }
    function visibility() { if (document.hidden) fail('Game tab hidden'); }
    function tick(now) {
      try { sample(now); } catch (error) { fail(error); }
    }
    function sample(now) {
      if (frame !== window.__frame) {
        // Start before teleport and switch to the ordinary walking route on the first
        // actual game frame at the requested street, without a driver round trip.
        if (arrival && !startEdge) {
          if (returnStart === null) {
            returnStart = lastReturnFrame = now;
            phaseProfile?.start?.();
            frame = window.__frame;
            Promise.resolve(window.__tesaJump(...arrival.pixel)).then(() => {
              if (closed) return;
              if (window.__currentPixel() !== arrival.pixel.join(',')) throw Error('Wrong return pixel');
              const translation = window.__dwStat().probe.t;
              const pos = arrival.local.map((x, i) => x + translation[i]);
              window.__pose(...pos, heading * Math.PI / 180, 0);
              window.__look(heading * Math.PI / 180, 0);
              landed = true;
            }).catch(fail);
            raf = requestAnimationFrame(tick);
            return;
          }
          phaseProfile?.take?.('travel', window.__frame, now, now-lastReturnFrame);
          arrivalGaps.push(now - lastReturnFrame);
          lastReturnFrame = now;
          lastProgress = Date.now();
          if (!landed) {
            if (now - returnStart > 180000) throw Error('Town teleport timed out');
            frame = window.__frame;
            raf = requestAnimationFrame(tick);
            return;
          }
        }
        if (simulationRoute) {
          if (window.__frame !== frame + 1) throw Error('Skipped simulation frame');
          lastProgress = Date.now();
          if (last == null) {
            startEdge = routeEdge();
            if (routeMetres) {
              previousPosition = [...startEdge.pos];
              checkpoints.push([...startEdge.pos]);
            }
            moving = true;
            key('keydown');
          } else {
            // world.frame caps the movement step at 0.1 s; RAFs skipped by the cap do not advance it.
            simMs += Math.min(100, now - last);
            if (routeMetres) {
              trackPosition();
              if (simMs > Math.max(ms * 10, 30000)) throw Error('Native walker did not cover the requested distance');
            }
          }
        }
        frame = window.__frame;
        first ??= now;
        if (last != null) {
          phaseProfile?.take?.('walk', window.__frame, now, now-last);
          gaps.push(now - last);
          if ((turn || recordHitches || simulationRoute) && now - last > 50) hitches.push({atMs:now-first, gapMs:now-last, pos:[...window.__player.pos], draws:window.__renderer.stats.draws});
          draws += window.__renderer.stats.draws;
          binds += window.__renderer.stats.texBinds;
          culled += window.__renderer.stats.bbCulled ?? 0;
          shadowDraws += window.__renderer.stats.shadowDraws ?? 0;
        }
        last = now;
        // A distance route maps the turn schedule onto the street itself; clock time remains available as a result.
        const elapsedMs = routeMetres ? ms * walked / routeMetres : simulationRoute ? simMs : now - first;
        if (elapsedMs >= ms) {
          const route = simulationRoute ? { start:startEdge, end:routeEdge(), simulationMs:simMs, wallMs:now-first, ...(routeMetres ? {walked,checkpoints} : {}) } : null;
          cleanup();
          resolve({ gaps, player, route, ...(arrival ? {arrivalGaps} : {}), firstFrameMs: first, draws: draws / gaps.length, binds: binds / gaps.length,
            billboardsCulled: culled / gaps.length, shadowDraws: shadowDraws / gaps.length, hitches });
          return;
        }
        if (turn) {
          const elapsed = Math.max(0, elapsedMs-1000);
          const leg = turnCycle ? Math.floor(elapsed/turnCycle) : 0;
          const ramp = Math.min(1,(turnCycle ? elapsed%turnCycle : elapsed)/400);
          const progress = leg % 2 ? 1-ramp : ramp;
          window.__look((heading + turn*progress)*Math.PI/180, 0);
        }
      }
      raf = requestAnimationFrame(tick);
    }
    document.addEventListener('visibilitychange', visibility);
    if (simulationRoute) window.addEventListener('pagehide', leaving);
    if (document.hidden) visibility();
    else raf = requestAnimationFrame(tick);
  });
}

export async function runPerformance({ page, base, opt, out, installedPack, getRunEvidence, desktopRenderProfile, scene = opt('scene', 'exterior'), firstView = opt('first-view', 'first') }) {
  if (!Object.hasOwn(scenes, scene)) throw Error('Choose --scene exterior, town or dungeon');
  const seconds = Number(opt('seconds', 8));
  if (!Number.isFinite(seconds) || seconds < 2 || seconds > 120) throw Error('--seconds must be 2–120');
  const repeats = Number(opt('repeats', 1));
  if (!['first','third'].includes(firstView)) throw Error('--first-view expects first or third');
  const onlyView = opt('measure-view', opt('single-view') ? firstView : null);
  if (onlyView && !['first', 'third'].includes(onlyView)) throw Error('--measure-view expects first or third');
  const cameras = onlyView ? [onlyView] : firstView === 'third' ? ['third','first'] : ['first','third'];
  const loadouts = opt('armour-only') ? ['armour'] : ['bare','armour'];
  if (!Number.isInteger(repeats) || repeats < 1 || repeats > 20) throw Error('--repeats expects 1–20 samples per loadout and view');
  const angle = Number(opt('angle', 0));
  if (!Number.isFinite(angle)) throw Error('--angle expects degrees around the third-person character');
  const headings = String(opt('heading', 0)).split(',').map(value => value.trim() ? Number(value) : NaN);
  if (!headings.every(Number.isFinite)) throw Error('--heading expects degrees for both views, e.g. 0,90');
  const walking = !!opt('walk');
  const distanceOption = opt('route-metres');
  const routeMetres = distanceOption === null ? null : Number(distanceOption);
  if (distanceOption !== null && (distanceOption === true || !Number.isFinite(routeMetres) || routeMetres <= 0)) {
    throw Error('--route-metres expects a positive distance');
  }
  if (routeMetres && (opt('character-return') || opt('cold-slot'))) throw Error('--route-metres expects a continuous walking route');
  const simulationRoute = !!opt('simulation-route') || routeMetres !== null;
  const turn = Number(opt('turn',0));
  const turnCycle = Number(opt('turn-cycle-ms',0));
  if (!Number.isFinite(turnCycle) || turnCycle < 0 || (turnCycle && (!turn || turnCycle < 400))) throw Error('Repeated turns need --turn and at least 400 ms per leg');
  if (!Number.isFinite(turn)) throw Error('Invalid turn angle');
  const distance = Number(opt('distance', 1));
  if (!Number.isInteger(distance) || distance < 1 || distance > 6) throw Error('--distance expects 1–6 map squares');
  const policy = chooseValidation(opt('validation'), !!installedPack, !!opt('armour-only'));
  const strict = policy === 'installed-emc';
  const cloakFitReference = !!opt('cloak-fit-reference');
  if (cloakFitReference) {
    if (!strict) throw Error('--cloak-fit-reference needs the installed EMC profile');
    // Exercise the shipped local fallback only for the cloth job. Hair jobs and all other workers keep running.
    await page.addInitScript(() => {
      const send = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function(message, ...args) {
        if (message?.job?.kind === 'cloakFit') throw new DOMException('Cloth transport control', 'DataCloneError');
        return send.call(this, message, ...args);
      };
    });
  }
  const requiredPaths=parseRequiredPaths(opt('require-paths'));
  const substitutions=['fixture-reference','campfire-reference','source-baseline','pose-shadow-ab','flat-ab','pixel-ab','extra-npcs','actor-control'].filter(key=>!!opt(key));
  if(simulationRoute && (!walking || substitutions.length || opt('cold-slot'))) throw Error('--simulation-route requires a native --walk route without substitutions or --cold-slot');
  if(strict && substitutions.length)throw Error('Scene substitutions need --validation diagnostic: '+substitutions.join(', '));
  const requestedWeapon = opt('first-person-weapon') || null;
  if (requestedWeapon && (typeof requestedWeapon !== 'string' || !requestedWeapon.trim())) throw Error('--first-person-weapon expects an inventory item');
  if (strict && (!installedPack || !opt('armour-only'))) throw Error('installed-emc validation needs --emc-directory and --armour-only');
  if(strict && !desktopRenderProfile?.seed) throw Error('Missing desktop render preferences for installed-emc validation');
  if(strict && opt('distance') && desktopRenderProfile.reference?.landViewDistance!=null && distance!==desktopRenderProfile.reference.landViewDistance)throw Error('--distance differs from the desktop render profile');
  const seed = strict ? desktopRenderProfile.seed : await captureSeed();
  if (!strict && opt('desktop-medium')) {
    const key = 'dagger.ui.v1';
    seed[key] = JSON.stringify({...JSON.parse(seed[key]),morrowindThirdPersonOnly:true,
      charPixelPlayer:360,charPixelNpc:360,worldPixelObjects:360});
  }
  await page.evaluate(async ({ settings, distance, strict, clearKeys }) => {
    for(const key of clearKeys) localStorage.removeItem(key);
    for (const [key, value] of Object.entries(settings)) localStorage.setItem(key, value);
    if(!strict){
      const {landViewWrite}=await import('/src/world/landView.js');
      landViewWrite(distance);
    }
    // New benchmark characters should not have their movement or draw-weapon input consumed
    // by the multi-page tutorial. This preference is local to the isolated route profile.
    const {setTutorialPopups}=await import('/src/systems/tutorials.js');
    setTutorialPopups(false);
  }, {settings:seed,distance,strict,clearKeys:strict?desktopRenderProfile.clearKeys:[]});
  const viewport = opt('viewport');
  if (viewport) {
    const size = /^(\d+)x(\d+)$/.exec(viewport);
    if (!size || !Number(size[1]) || !Number(size[2])) throw Error('--viewport expects widthxheight');
    await page.setViewportSize({width:Number(size[1]), height:Number(size[2])});
  }
  const compactCharacterTextures = !!opt('character-texture-rgb');
  if (compactCharacterTextures) await page.addInitScript(() => { globalThis.__pgCompactCharacterTextures = true; });
  const location = opt('location');
  if (location && scene !== 'town') throw Error('--location requires --scene town');
  const target = location ? '&' + new URLSearchParams({region:opt('region','Daggerfall'), loc:location}) : scenes[scene];
  const clock = opt('perf-clock', 'cpu');
  if (!['cpu', 'zones'].includes(clock)) throw Error('--perf-clock expects cpu or zones');
  const url = base + '/play/?world&test=nord-warrior&shot&play&fps&perf=' + clock + '&novideo&tod=12:00&weather=sunny&wseed=1' + target;
  let routeStart = null, referenceRoll = null, referenceWalk = null;
  if (opt('route-from')) {
    const recorded = JSON.parse(await readFile(opt('route-from'), 'utf8'));
    referenceRoll = recorded.characterRoll ?? null;
    if ((recorded.routeMetres ?? null) !== routeMetres) throw Error('Different route distances');
    if (routeMetres) referenceWalk = recorded;
    const first = recorded.rows?.[0]?.start;
    const recordedUrl = new URL(recorded.url);
    const targetUrl = new URL(url);
    // Each local stand can use a free port. The game route, pixel and camera setup identify the replay.
    if (!first || recordedUrl.hostname !== targetUrl.hostname || recordedUrl.protocol !== targetUrl.protocol ||
        recordedUrl.pathname !== targetUrl.pathname || recordedUrl.search !== targetUrl.search ||
        first.mode !== (scene === 'dungeon' ? 'dungeon' : 'exterior') ||
        !Array.isArray(first.pos) || first.pos.length !== 3 || !first.pos.every(Number.isFinite)) {
      throw Error('Incompatible route reference');
    }
    routeStart = first;
  }
  const characterRollSeed = chooseCharacterRollSeed(opt('character-roll-seed'), referenceRoll?.seed);
  await page.addInitScript(seed => { window.__pgCharacterRoll = {seed, preset:'nord-warrior'}; }, characterRollSeed);
  const folder = join(out, new Date().toISOString().replace(/[:.]/g, '-'));
  await mkdir(folder, { recursive: true });
  const errors = [];
  const assetFailures = new Set();
  let zones = null;
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    if (response.status() >= 400 && /\/Mods\//i.test(response.url())) assetFailures.add(response.status() + ' ' + response.url());
  });
  page.on('console', msg => {
    const message = msg.text();
    if (zones && message.startsWith('[perf]')) zones.push(message);
    if (strict) {
      const failure = animationAssetFailure(message);
      if (failure) assetFailures.add(failure);
    }
  });
  const mode = scene === 'dungeon' ? 'dungeon' : 'exterior';
  const settled = !!opt('settled');
  const flatPair = opt('flat-ab');
  const pixelPair = opt('pixel-ab');
  const actorControl = !!opt('actor-control');
  const shadowPair = !!opt('pose-shadow-ab');
  if (shadowPair && (!pixelPair || actorControl)) throw Error('--pose-shadow-ab requires a pixel A/B without actor masking');
  const crowd = opt('extra-npcs') ? String(opt('extra-npcs')).split(',').map(Number) : null;
  if (crowd && (actorControl || flatPair || pixelPair || scene !== 'town' || walking || turn ||
    crowd.some(n=>!Number.isInteger(n) || n<0 || n>12))) throw Error('--extra-npcs needs a fixed town view and counts between 0 and 12');
  const countActors = actorControl || shadowPair || !!crowd;
  if (actorControl && (flatPair || pixelPair)) throw Error('Run actor controls separately from renderer comparisons');
  if (pixelPair && (flatPair || opt('fixture-reference'))) throw Error('Select a single renderer A/B comparison');
  const flatCandidate = opt('flat-candidate');
  if (flatCandidate && !flatPair) throw Error('--flat-candidate requires --flat-ab');
  const sustain = !!opt('sustain');
  const report = { scene, url, characterTextureStorage: compactCharacterTextures ? 'rgb-when-opaque' : 'rgba', seconds, repeats, headings, angle, walking, distance, settled, sustain, transitions: [], sourceRoot: process.cwd(), baseline:opt('source-baseline'), profile: 'axe studio wardrobe', cpuProfiling: !!opt('profile'), emc: null, rows: [], errors };
  report.fixtureModules = await fixtureReference(page, opt('fixture-reference'));
  report.campfireModules = await installCampfireReference(page, opt('campfire-reference'));
  report.workers = [];
  page.on('worker', worker => report.workers.push(new URL(worker.url()).pathname));
  report.loadouts = loadouts;
  report.validationPolicy = policy;
  if (cloakFitReference) report.cloakFitReference = true;
  report.substitutions=substitutions;
  report.requiredPaths=requiredPaths;
  report.requestedWeapon = requestedWeapon;
  report.firstView = firstView;
  report.views = cameras;
  report.turn = turn;
  report.turnCycle = turnCycle;
  report.routeClock = routeMetres ? 'distance' : simulationRoute ? 'simulation' : 'wall';
  if (routeMetres) report.routeMetres = routeMetres;
  report.noVsync = !!opt('no-vsync');
  report.desktopMedium = !strict && !!opt('desktop-medium');
  report.profile = strict ? 'installed desktop render preferences in Chromium' : 'axe studio wardrobe';
  report.desktopReference = strict ? desktopRenderProfile.reference : null;
  report.settingsSource = strict ? 'desktop preferences' : 'independent proving-ground preferences';
  report.poseShadowComparison = shadowPair;
  if (crowd) { report.extraNpcCounts = crowd; await installStreetCrowd(page); }
  if (pixelPair) report.pixelSources = await installPixelPair(page,pixelPair,opt('pixel-candidate'));
  const save = () => {
    report.installedPack = installedPack?.();
    report.assetFailures = [...assetFailures];
    report.provenance = getRunEvidence?.() ?? null;
    report.validation = reportValidation(report);
    return writeFile(join(folder, 'report.json'), JSON.stringify(report, null, 2));
  };
  const charWork = opt('character-work') ? await import('./characterWork.mjs') : null;
  if (opt('character-bind-reference') && !charWork) throw Error('--character-bind-reference requires --character-work');
  if (charWork) await page.addInitScript(charWork.initCharacterWork, !!opt('character-bind-reference'));
  const finishValidation = async () => {
    if (charWork) {
      report.characterWork = charWork.summarizeCharacterWork(await page.evaluate(() => window.__pgCharacterWork.events), report.rows);
      report.characterWork.equipped = await page.evaluate(charWork.captureWornGeometry);
      if (opt('character-bind-reference')) {
        report.characterWork.equivalence = await charWork.compareReferenceBindings(page,opt('character-bind-reference'));
        await save();
        if (Object.values(report.characterWork.equivalence.rigs).some(rig=>rig.differences.length)) throw Error('Reference character geometry diverges');
      }
    }
    if (strict) report.cloakPreparation = await page.evaluate(async () => {
      const client = await import('/src/characters/hairPreparationClient.js');
      return client.getCloakPreparationCounts?.() ?? null;
    });
    if (cloakFitReference && !(report.cloakPreparation?.fallback > 0 && report.cloakPreparation.worker === 0)) throw Error('Cloth reference route did not execute the local fallback');
    await getRunEvidence?.checkpoint?.('after-route',page);
    await save();
    if (strict && report.validation.status !== 'verified') throw Error('Unverified EMC route: '+report.validation.reasons.join(', '));
    if (referenceWalk) {
      // Compare the exact saved representation of each run. Optional outfit fields disappear in JSON.
      const recorded = JSON.parse(await readFile(join(folder, 'report.json'), 'utf8'));
      comparePerformance(referenceWalk, recorded, {diagnostic:!strict});
    }
  };
  await getRunEvidence?.checkpoint?.('before-route',page);
  console.log('Loading', url, '\nReport:', folder);
  const readEMC = () => page.evaluate(async () => {
    const { MOD_PACKS } = await import('/src/systems/enhancedModCatalog.js');
    const { modPackState, modGroupReady, modGroupEnabled } = await import('/src/systems/enhancedModResources.js');
    const { modSettingsOf } = await import('/src/systems/modSettings.js');
    const packs = MOD_PACKS.map(({ id, group }) => ({ id, group, ...modPackState(id),
      groupEnabled: modGroupEnabled(group), groupReady: modGroupReady(group) }));
    const effective = Object.fromEntries(['morrowind-animation', 'morrowind-textures'].map(vendor => [vendor, modSettingsOf(vendor)]));
    return { packs, effective };
  });
  const spectorBundle = opt('spector-bundle');
  const spectorCheck = async () => {
    if (spectorBundle && scene === String(opt('scene', 'exterior')).split(',').at(-1)) {
      report.spector = await captureLocalSpector(page, spectorBundle);
      await save();
    }
  };
  if (opt('cold-slot')) {
    await runColdStreet({ page, url, routeStart, folder, report, save, opt, installedPack, assetFailures, readEMC });
    await finishValidation();
    await spectorCheck();
    return;
  }
  const bootState = () => page.evaluate(() => ({
    frame: window.__frame, mode: window.__mode?.(), idle: window.__streamIdle?.(),
    built: window.__builtCount?.(), title: document.title, hidden: document.hidden, text: document.body.innerText.slice(-300),
  }));
  const progress = setInterval(() => { bootState().then(state => console.log('Loading scene', state)).catch(() => {}); }, 30000);
  const bootHeap = opt('sample-boot-memory') ? await page.context().newCDPSession(page) : null;
  try {
    if (bootHeap) {
      await bootHeap.send('HeapProfiler.enable');
      await bootHeap.send('HeapProfiler.startSampling', { samplingInterval: 1024 * 1024 });
    }
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.waitForFunction(mode => {
      if (document.body.textContent.startsWith('boot failed:')) throw Error(document.body.textContent.slice(0, 500));
      return window.__playerEntity && window.__mode?.() === mode && (mode === 'dungeon' ? window.__frame > 5 : window.__shotReady);
    }, mode, { timeout: 600000, polling: 300 });
  } catch (error) {
    report.failure = String(error);
    report.boot = await bootState().catch(() => null);
    await save();
    throw error;
  } finally {
    clearInterval(progress);
    if (bootHeap) {
      try {
        const { profile } = await bootHeap.send('HeapProfiler.stopSampling');
        await writeFile(join(folder, 'boot-heap.json'), JSON.stringify(profile));
      } catch (error) {
        report.bootMemoryError = String(error);
        console.warn('Boot heap sample unavailable:', report.bootMemoryError);
      } finally { await bootHeap.detach().catch(() => {}); }
    }
  }
  const dismissNotices = async () => {
    const hint = page.getByText(/^click or press (a|any) key$/i).first();
    for (let i = 0; i < 12 && await hint.isVisible(); i++) {
      await page.keyboard.press('Enter');
      // A notice can change pages in place and ignores early presses for 400 ms.
      // Its game frame may be paused; wait on the actual UI between presses.
      try { await hint.waitFor({ state: 'hidden', timeout: 450 }); }
      catch (error) { if (error.name !== 'TimeoutError') throw error; }
    }
  };
  await dismissNotices();
  await getRunEvidence?.checkpoint?.('world-ready',page);
  console.log('Loaded scene', await bootState(), errors);
  await save();
  for (const file of ['./kit.js', './lab/labKit.js']) {
    await page.addScriptTag({ type: 'module', content: await readFile(new URL(file, import.meta.url), 'utf8') });
  }
  await page.waitForFunction(() => !!window.__pgKit && !!window.__labKit);
  if (characterRollSeed !== null) await page.waitForFunction(() => window.__pgCharacterRoll?.applied, null, {timeout:30000});
  report.characterRoll = await page.evaluate(async () => {
    const {liveStat} = await import('/src/systems/statMods.js');
    const e = window.__playerEntity, f = window.__pgCharacterRoll;
    window.__pgLiveSpeed = () => liveStat(e,'speed');
    return {seed:f?.seed ?? null, applied:f?.applied ?? null,
      baseSpeed:e.stats?.speed ?? null, liveSpeed:window.__pgLiveSpeed()};
  });
  verifyCharacterRoll(report.characterRoll, referenceRoll);
  if (sustain) await page.evaluate(() => window.__pgKit.god(true));
  if (flatPair) report.flatReference = await installFlatPair(page, flatPair, flatCandidate);
  await page.evaluate(async () => {
    window.__perfArm = (await import('/src/combat/fpArm.js')).fpArm;
    window.__perfView = await import('/src/player/mwView.js');
    window.__perfSwing = (await import('/src/player/lookAround.js')).lookAroundSwing;
    window.__perfBuild = (await import('/src/combat/weapon/weaponRig.js')).buildArmsFor;
  });
  report.renderSettings = await page.evaluate(readRenderSettings,Object.keys(report.desktopReference?.storedPrefs??{}));
  report.landViewDistance = report.renderSettings.landViewDistance;
  if(strict)report.distance=report.landViewDistance;
  if (countActors) await page.evaluate(installActorControl);
  const equip = async dress => {
    await page.evaluate(async names => {
      const worn = await window.__labKit.outfit(names);
      if (worn.some(item => !item.found)) throw Error('Incomplete loadout: ' + JSON.stringify(worn));
      const result = await window.__perfBuild(window.__playerEntity);
      if (!result?.ok && !result?.queued) throw Error('Rig: ' + (result?.error ?? 'build failed'));
    }, requestedWeapon ? [...DRESS[dress],requestedWeapon] : DRESS[dress]);
    await page.waitForFunction(count => {
      const arm = window.__perfArm, s = arm.status();
      return arm.ready() && arm.canThirdPerson() && !s.weaponSwapBusy && s.worn?.length === count && s.worn.every(item => item.dressed.length);
    }, DRESS[dress].length, { timeout: 180000, polling: 250 });
    if (requestedWeapon && await page.evaluate(()=>window.__perfArm.status().sheathed)) {
      for (let attempt = 0; attempt < 2; attempt++) {
        // The dungeon can post its opening quest notice while the armour is being built.
        await dismissNotices();
        if (!await page.evaluate(() => window.__perfArm.status().sheathed)) break;
        await page.keyboard.down('KeyZ');
        try {
          await page.waitForFunction(() => !window.__perfArm.status().sheathed, null, { timeout: 2500 });
          break;
        } catch (error) {
          if (error.name !== 'TimeoutError' || attempt === 1) throw error;
        } finally { await page.keyboard.up('KeyZ'); }
      }
      await page.waitForFunction(()=>!window.__perfArm.status().sheathed && window.__perfArm.handSettled(),null,{timeout:15000});
    }
  };
  const view = async (wanted, angle = 0) => {
    await page.evaluate(wanted => {
      if (window.__perfView.mwViewThirdPerson() !== (wanted === 'third')) window.__perfView.mwViewTogglePerspective();
    }, wanted);
    await page.waitForFunction(wanted => window.__perfArm.status().viewMode === wanted && window.__perfView.mwViewThirdPerson() === (wanted === 'third') && window.__perfArm.handSettled(), wanted, { timeout: 60000 });
    if (wanted === 'third') {
      const actual = await page.evaluate(yaw => window.__pgKit.orbit(yaw), angle);
      if (Math.abs(actual[0] - angle) > 0.01) throw Error('Orbit refused: ' + actual);
    }
  };
  const snapshot = () => page.evaluate(async () => {
    const client = await import('/src/characters/hairPreparationClient.js');
    const cloakPreparation = client.getCloakPreparationCounts?.() ?? null;
    const arm = window.__perfArm, s = arm.status();
    const renderer=window.__renderer, view=renderer._view;
    const mesh=arm.thirdMesh(), visible=mesh?.ranges?.filter(r=>!r.hidden && r.count>0)??[];
    const paths={worldProgram:renderer._worldSet?.key??renderer._lane?.key??null, streamedCells:window.__builtCount?.()??null,streamIdle:window.__streamIdle?.()??null,
      shadowDraws:renderer.stats.shadowDraws, meshSkin:mesh?.skin?(mesh.skinIndexed?'indexed GPU':'expanded GPU'):'CPU or absent',
      morphRanges:visible.filter(r=>r.piece?.kind==='posed').length, cloakRanges:visible.filter(r=>/cloak/i.test(r.slot)).length};
    const pieces = mesh => (mesh?.ranges ?? []).map(r => ({ slot: r.slot, part: r.piece?.partName, texture: r.textureFile, bound: !!r.tex, visible: !r.hidden, vertices: r.count }));
    return { paths, cloakPreparation, liveSpeed:window.__pgLiveSpeed?.(), view: s.viewMode, mode: window.__mode(), pos: [...window.__player.pos], pixel: window.__currentPixel(), ready: arm.ready(),
      cameraForward: [-view[2], -view[6], -view[10]], reachSweeps: s.reachSweeps, obsoleteSweepsStopped: s.obsoleteSweepsStopped,
      orbit: window.__perfSwing(), identity: arm.builtFor(), skin: s.third?.skin, worn: s.worn, skeleton: s.viewMode==='third' ? s.third?.skeletonPath : s.skeletonPath, idle: s.idleSource, movement: s.movementSource,
      action: s.actionSource, posedGroup: s.posedGroup, weapon: s.weapon?.model, sheathed: s.sheathed,
      clips: s.sources, body: pieces(arm.thirdMesh()), hands: pieces(arm.mesh()), stats: window.__fpsStats?.() };
  });
  const profiler = opt('profile') ? await page.context().newCDPSession(page) : null;
  const tracer = opt('trace') ? await page.context().newCDPSession(page) : null;
  await profiler?.send('Profiler.enable');
  if (profiler) {
    await profiler.send('Performance.enable');
    const { metrics } = await profiler.send('Performance.getMetrics');
    // rAF timestamps are relative to navigation. V8 profiles use monotonic microseconds.
    report.navigationStartUs = metrics.find(metric => metric.name === 'NavigationStart').value * 1e6;
  }
  const waitSettled = () => page.waitForFunction(mode => (window.__perfArm.status().reachSweeps ?? 0) === 0 &&
    (mode === 'dungeon' || window.__streamIdle()), mode, { timeout: 300000, polling: 250 });
  const sample = async (label, walk = false, heading = null, trial = null, variant = 'current') => {
    const prefs=report.renderSettings?.prefs;
    const waitForNpcs=settled && label!=='manual' && scene==='town' && prefs?.enhancedNpcs===true && ['near','all'].includes(prefs.mwNpcBodies);
    const npcWarmup=waitForNpcs ? await page.evaluate(waitForNativeTownBuilds) : null;
    const start = await snapshot();
    if (label !== 'manual' && start.view === 'third' && Math.abs(start.orbit[0] - angle * Math.PI / 180) > 0.01) {
      throw Error('Orbit changed during warm-up: ' + start.orbit);
    }
    zones = [];
    await tracer?.send('Tracing.start', {categories:'devtools.timeline,v8,v8.execute,blink.user_timing,gpu,cc', transferMode:'ReturnAsStream'});
    await profiler?.send('Profiler.start');
    if (walk && !simulationRoute) await page.keyboard.down('KeyW');
    let measured, end;
    try {
      if (countActors) await page.evaluate(() => window.__perfActorControl.reset());
      const run = () => page.evaluate(sampleGameFrames, {ms:seconds*1000,heading,turn,turnCycle,recordHitches:!!profiler,camera:strict?start.view:null,simulationRoute:simulationRoute && walk, routeMetres:walk ? routeMetres : null});
      if (opt('allocation-profile')) {
        const file = report.rows.length + '-' + label + '.heapprofile';
        const allocationProfile = {
          file, samplingInterval: 1024 * 1024, includesCollectedObjects: true,
          note: 'Diagnostic run with allocation sampling overhead. Sampled stacks include collected and surviving objects together. Heap usage is recorded without forcing GC.',
        };
        measured = await sampleRouteAllocations(page, join(folder, file), allocationProfile, run);
        measured.allocationProfile = allocationProfile;
      } else {
        measured = await run();
      }
      if (countActors) measured.actorCounts = await page.evaluate(() => window.__perfActorControl.counts());
      end = await snapshot();
      if (measured.route) {
        Object.assign(start, measured.route.start);
        Object.assign(end, measured.route.end);
      }
    } finally {
      if (walk && !simulationRoute) await page.keyboard.up('KeyW');
      if (tracer) await saveTrace(tracer, join(folder, report.rows.length + '-' + label + '.trace.json'));
      if (profiler) {
        const { profile } = await profiler.send('Profiler.stop');
        await writeFile(join(folder, report.rows.length + '-' + label + '.cpuprofile'), JSON.stringify(profile));
      }
    }
    const { gaps, draws, binds, billboardsCulled, shadowDraws } = measured;
    const sampledZones = zones;
    zones = null;
    const figures = frameFigures(gaps);
    figures.over25 = gaps.filter(gap=>gap>25).length;
    figures.over33 = gaps.filter(gap=>gap>33).length;
    const problems = judgeRun({ backend: end.stats?.gpu ? { renderer: end.stats.gpu } : null, phases: { sample: figures }, errors });
    if (problems.length) throw Error(problems.join(', '));
    if (walk && start.pixel !== end.pixel) throw Error('Walking route crossed a map pixel');
    if (walk && Math.hypot(end.pos[0] - start.pos[0], end.pos[2] - start.pos[2]) < 0.15) throw Error('Walk produced no measurable displacement');
    if (!end.ready || !(draws > 0) || start.mode !== end.mode || end.mode !== mode || start.view !== end.view) throw Error('Scene, view, rig readiness or draw count changed during the sample');
    const fps = 1000 * gaps.length / gaps.reduce((a,b) => a+b, 0);
    const capture = opt('capture') ? report.rows.length + '-' + label + '.png' : null;
    if (capture) await page.screenshot({ path: join(folder, capture) });
    const flatCensus = opt('inspect-flats') ? await page.evaluate(sampleFlatPass, 12) : null;
    const worldCensus = opt('inspect-world') ? await page.evaluate(sampleWorldCalls, 20) : undefined;
    const shellState = opt('verify-shells') ? await page.evaluate(verifyShellState, 3) : undefined;
    const turnTiming = turn || profiler || measured.route ? { firstFrameMs:measured.firstFrameMs, hitches:measured.hitches } : {};
    const checkCamera = strict && label !== 'manual' && ['reference','current'].includes(variant);
    const submission = checkCamera ? await page.evaluate(submittedPlayerMesh,{camera:end.view}) : null;
    const worldCoverage=checkCamera?await page.evaluate(sampleRouteCoverage,scene):null;
    const validation = checkCamera ? rowValidation(end.view,[start,end],submission,{files:installedPack().filesServed,walking:walk,weapon:requestedWeapon})
      : {status:'diagnostic',reasons:['diagnostic configuration or actor masking']};
    if(checkCamera && !(measured.player?.submissions>0 && measured.player.draws>0)){
      validation.status='rejected';validation.reasons.push('no player draw inside measured route');
    }
    const routeTiming = measured.route ? {simulationMs:measured.route.simulationMs, wallMs:measured.route.wallMs, ...(routeMetres ? {walked:measured.route.walked, checkpoints:measured.route.checkpoints} : {})} : undefined;
    report.rows.push({ label, heading, trial, variant, start, end, routeTiming, npcWarmup, validation, submission, worldCoverage, timedPlayer:measured.player, ...figures, fps, draws, binds, billboardsCulled, shadowDraws, capture, flatCensus, worldCensus, shellState, actorCounts:measured.actorCounts, allocationProfile:measured.allocationProfile, ...turnTiming, zones: sampledZones });
    await save();
    if (shellState && (!shellState.checked || shellState.mismatches)) throw Error('Shell state mismatch or no visible shell in ' + label);
    console.log(label, heading, variant, fps.toFixed(1), 'fps, p95', figures.frameMs.p95.toFixed(1), 'ms');
    return fps.toFixed(1) + ' FPS · p95 ' + figures.frameMs.p95.toFixed(1) + ' мс';
  };
  try {
    if (opt('street')) {
      if (scene !== 'town') throw Error('--street requires --scene town');
      report.street = await page.evaluate(async () => {
        const pixel = window.__currentPixel();
        const [px,py] = pixel.split(',').map(Number);
        await window.__tesaJump(px,py);
        if (window.__currentPixel() !== pixel) throw Error('Fast travel landed on another map pixel');
        const pos = window.__player.pos;
        const { DOOR_TYPE } = await import('/src/world/meshReader.js');
        const doors = window.__doors().filter(d => d.type === DOOR_TYPE.BUILDING && Math.hypot(d.pos[0]-pos[0],d.pos[2]-pos[2]) < 700);
        const arrival = {doors:doors.length,pixel,place:window.__tesaPlace(px,py),landing:[...pos]};
        if (!doors.length) throw Error('Street route has no nearby building entrance at ' + pixel);
        const avg = axis => doors.reduce((sum,d) => sum+d.pos[axis],0)/doors.length;
        const x = avg(0), z = avg(2);
        const distance = d => Math.hypot(d.pos[0]-x,d.pos[2]-z);
        const door = doors.sort((a,b)=>distance(a)-distance(b))[0];
        const [dx,dy,dz] = door.pos, n = door.normal;
        window.__pose(dx+7*n[0],dy+0.2,dz+7*n[2],0,0);
        return {...arrival,door:door.pos};
      });
      const frame = await page.evaluate(() => window.__frame);
      await page.waitForFunction(f => window.__frame >= f+30, frame);
    }
    const home = await page.evaluate(async moveInland => {
      if (moveInland) {
        // Leave the origin-shift seam at the edge of the 819.2 m map square.
        const [x, y, z] = window.__player.pos;
        const [ix, iz] = await window.__pgKit.inPixel();
        const inset = v => Math.max(80, Math.min(739, v)) - v;
        window.__pose(x + inset(ix), y, z + inset(iz), 0, 0);
        const ground = JSON.parse(window.__standing()).ground;
        window.__pose(x + inset(ix), ground + 0.5, z + inset(iz), 0, 0);
      }
      return [...window.__player.pos];
    }, walking && mode === 'exterior' && !opt('street'));
    if (routeStart) {
      const first = routeStart;
      const pixel = await page.evaluate(() => window.__currentPixel());
      if (pixel !== first.pixel) throw Error('Route reference belongs to another map pixel');
      home.splice(0, home.length, ...first.pos);
      report.routeSource = opt('route-from');
    }
    for (const dress of loadouts) {
      console.log('Fitting', dress);
      const equipStart = performance.now();
      await equip(dress);
      const readyMs = performance.now() - equipStart;
      const sweepsAtReady = await page.evaluate(() => window.__perfArm.status().reachSweeps);
      await dismissNotices();
      report.emc = await readEMC();
      await view('third');
      await page.waitForFunction(() => window.__perfArm.thirdMesh()?.ranges?.some(r => r.slot === 'betterBodies' && r.tex && !r.hidden), null, { timeout: 60000 });
      if (settled) await waitSettled();
      report.transitions.push({ dress, readyMs, sweepsAtReady, settledMs: settled ? performance.now() - equipStart : null });
      for (let trial = 0; trial < repeats; trial++) {
        // Alternate which camera goes first, and reset the route before each sample.
        for (const heading of headings) {
          for (const pov of trial % 2 ? [...cameras].reverse() : cameras) {
            const controls = pov === 'third' ? ['current','player','playerShadows','others'] : ['current','others'];
            const variants = actorControl ? (trial % 2 ? controls.reverse() : controls) : !(flatPair || pixelPair) ? ['current'] : trial % 2 ? ['current','reference'] : ['reference','current'];
            for (const variant of variants) {
              if (countActors) await page.evaluate(v => window.__perfActorControl.select(v), variant);
              if (flatPair) await page.evaluate(v => window.__perfSetFlatPass(v), variant);
              if (pixelPair) await page.evaluate(v => window.__perfSetPixelPass(v), variant);
              await page.evaluate(({ home: [x,y,z], yaw }) => window.__pose(x, y, z, yaw, 0), { home, yaw: heading * Math.PI / 180 });
              await view(pov, angle * Math.PI / 180);
              const frame = await page.evaluate(() => window.__frame);
              await page.waitForFunction(f => window.__frame >= f + 30, frame, { timeout: 60000 });
              if (settled) await waitSettled();
              if (crowd) {
                for (const count of trial % 2 ? [...crowd].reverse() : crowd) {
                  await page.evaluate(stageStreetCrowd,{count,heading});
                  await page.waitForFunction(n=>window.__perfStreetCrowd.ready === n,count,{timeout:180000});
                  const startFrame = await page.evaluate(()=>window.__frame);
                  await page.waitForFunction(f=>window.__frame>=f+45,startFrame);
                  await sample(dress + '-' + pov, false, heading, trial + 1, variant);
                  report.rows.at(-1).extraNpcs = count;
                  const ready = await page.evaluate(()=>window.__perfStreetCrowd.ready);
                  if (ready !== count) throw Error('Crowd changed during measurement');
                  await save();
                }
              } else await sample(dress + '-' + pov, walking, heading, trial + 1, variant);
            }
          }
        }
      }
    }
    if (countActors) await page.evaluate(() => window.__perfActorControl.select('current'));
    const meanMs = label => {
      const rows = report.rows.filter(row => row.label === label && row.variant === 'current');
      return rows.reduce((sum, row) => sum + 1000 * row.frames / row.fps, 0) / rows.reduce((sum, row) => sum + row.frames, 0);
    };
    if (loadouts.includes('bare')) report.armourDeltaMs = Object.fromEntries(cameras.map(pov=>[pov,meanMs('armour-'+pov)-meanMs('bare-'+pov)]));
    if (flatPair || pixelPair) {
      if (flatPair) await page.evaluate(() => window.__perfSetFlatPass('live'));
      else await page.evaluate(() => window.__perfSetPixelPass('current'));
      const part = variant => ({ ...report, assetFailures:[...assetFailures], rows:report.rows.filter(row=>row.variant === variant) });
      report[flatPair?'flatComparison':'pixelComparison'] = comparePerformance(part('reference'),part('current'),{diagnostic:true});
    }
    await save();
    if (pixelPair && opt('actor-proof')) {
      await view('third');
      report.actorPixels = await page.evaluate(compareActorPixels);
      await save();
      if (!report.actorPixels.visible || report.actorPixels.repeat || report.actorPixels.difference) throw Error('Actor pixel comparison failed');
    }
    if (pixelPair && !opt('timings-only')) {
      await page.addScriptTag({content:await readFile(new URL('./clock.js',import.meta.url),'utf8')});
      report.pixelImages=[];
      for (const pov of cameras) {
        await page.evaluate(([x,y,z])=>window.__pose(x,y,z,0,0),home);
        await view(pov);
        const f=await page.evaluate(()=>window.__frame);
        await page.waitForFunction(value=>window.__frame>=value+30,f);
        report.pixelImages.push(await compareFrozenView(page,folder,pov));
        await save();
      }
      if (report.pixelImages.some(p => !p.nonUniform || p.referenceRepeat || p.candidateRepeat || p.difference || p.reverseDifference)) {
        throw Error('Frozen framebuffer comparison failed; see pixelImages and the saved PNGs');
      }
    }
    if (opt('color-timing-reference')) {
      const { measureColorPair } = await import('./colorTimingPair.mjs');
      await measureColorPair(page, opt('color-timing-reference'), cameras, view, angle * Math.PI / 180, report, save);
    }
    if (opt('verify-color-state')) {
      const {verifyColorState} = await import('./verifyColorState.mjs');
      report.colorStateProof = {};
      for (const camera of cameras) {
        await view(camera, angle * Math.PI / 180);
        await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
        const sample = await page.evaluate(verifyColorState);
        report.colorStateProof[camera] = sample;
        await save();
        if (sample.staticMeshCoverage.omittedVisible) throw Error('Missing visible static color material in '+camera);
        if (sample.meshProof.mismatches || sample.billboardProof.mismatches) throw Error('World color material mismatch in '+camera);
      }
    }
    if (opt('verify-shadow-cells') || opt('verify-shadow-programs')) {
      const {verifyShadowCells} = await import('./verifyShadowCells.mjs');
      const useCells = !!opt('verify-shadow-cells') && existsSync(new URL('../../src/render/shadowCellBlocks.js',import.meta.url));
      report.shadowCellProof = {};
      for (const camera of cameras) {
        await view(camera, angle * Math.PI / 180);
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        report.shadowCellProof[camera] = await page.evaluate(verifyShadowCells,{useCells});
        await save();
        if (report.shadowCellProof[camera].status === 'mismatch') throw Error('Shadow projection, cell visibility or depth command mismatch for '+camera);
      }
    }

    if (opt('verify-character-tiles')) {
      report.characterTiles = await page.evaluate(verifyCharacterTiles);
      await save();
      if (!report.characterTiles.passed) throw Error('Native NPC pixel-layer comparison failed; see characterTiles');
    }
    if (installedPack && opt('armour-only')) {
      const started = performance.now();
      report.installedFilesBeforePostCheck = installedPack().distinctFilesServed;
      try {
        report.equippedBodyAfterRoute = await equippedBodyAfterRoute(page);
        const errors = equippedBodyErrors(report.equippedBodyAfterRoute);
        if (!report.emc?.packs.some(pack => pack.id === 'bb' && pack.connected && pack.groupEnabled) || assetFailures.size) {
          errors.push('Installed EMC or Better Bodies failed verification');
        }
        if (errors.length) throw Error(errors.join(', '));
      } finally {
        report.postCheckMs = performance.now() - started;
      }
    }
    if (opt('character-lifetime') || opt('character-return')) {
      if (!strict || scene !== 'town' || !opt('street')) throw Error('--character-lifetime needs an installed EMC town street');
      const {probeCharacterLifetime} = await import('./characterLifetime.mjs');
      if (opt('character-return')) {
        if (!walking || !simulationRoute || loadouts.length !== 1 || loadouts[0] !== 'armour' || !requestedWeapon ||
            headings.length !== 1 || repeats !== 1) throw Error('--character-return requires one equipped simulation walk with a weapon');
        const {measureCharacterReturn} = await import('./characterReturn.mjs');
        report.characterReturns = {};
        for (const camera of cameras) {
          const measure = arrival => measureCharacterReturn(page, sampleGameFrames, {
            arrival, camera, ms: seconds * 1000, simulationRoute: true, heading: headings[0], turn, turnCycle,
            profileFrames: !!opt('return-frame-profile'),
          });
          await probeCharacterLifetime(page, home, view, async partial => {
            report.characterReturns[camera] = partial;
            await save();
          }, {camera, measure});
        }
        const bad = cameras.filter(camera => report.characterReturns[camera]?.returnRoute?.valid !== true);
        if (bad.length) throw Error('Invalid return walk in ' + bad.join(', ') + '; see saved returnRoute.validationErrors');
      } else {
        await probeCharacterLifetime(page, home, view, async partial => {
          report.characterLifetime = partial;
          await save();
        });
      }
    }
    await finishValidation();
    await spectorCheck();
    console.table(report.rows.map(({ label, fps, frameMs, draws }) => ({ label, fps: +fps.toFixed(1), p95: +frameMs.p95.toFixed(1), draws: Math.round(draws) })));
    console.log(join(folder, 'report.json'));
    if (opt('headed') && !opt('batch') && !opt('headless')) {
      await page.exposeFunction('__recordPerf', () => sample('manual'));
      await page.exposeFunction('__changePerfArmour', async () => {
        const before = await snapshot();
        const dress = before.worn?.length ? 'bare' : 'armour';
        await equip(dress);
        await view(before.view, before.orbit[0]);
        return dress === 'bare' ? 'Броня снята' : 'Стальные доспехи';
      });
      await page.evaluate(() => {
        const hint = document.createElement('output');
        hint.style.cssText = 'position:fixed;bottom:8px;right:8px;padding:6px;background:#181818;color:white;z-index:9999;pointer-events:none';
        const help = 'F6 — вид • F7 — ракурс • F8 — замер • F9 — броня';
        hint.textContent = help;
        document.body.append(hint);
        let busy = false, angle = 0;
        window.addEventListener('keydown', async e => {
          if (!['F6','F7','F8','F9'].includes(e.key)) return;
          e.preventDefault();
          e.stopImmediatePropagation();
          if (busy || e.repeat) return;
          busy = true;
          try {
            let result = '';
            if (e.key === 'F6') window.__perfView.mwViewTogglePerspective();
            else if (e.key === 'F7') { await window.__pgKit.third(); await window.__pgKit.orbit(++angle * Math.PI / 2); }
            else if (e.key === 'F9') { hint.textContent = 'Смена экипировки…'; result = await window.__changePerfArmour(); }
            else { hint.textContent = 'Идёт замер…'; result = await window.__recordPerf(); }
            hint.textContent = result ? result + ' · ' + help : help;
          } catch (err) { hint.textContent = String(err); }
          finally { busy = false; }
        }, true);
      });
      await page.waitForEvent('close', { timeout: 0 });
    }
  } catch (err) {
    report.failure = String(err);
    report.lastState = await snapshot().catch(() => null);
    report.screen = await page.evaluate(() => ({ title: document.title, overlay: window.__overlayKind?.(), hp: window.__playerEntity?.health, text: document.body.innerText.slice(0, 1600) })).catch(() => null);
    await save();
    throw err;
  }
}
