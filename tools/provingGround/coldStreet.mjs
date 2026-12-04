import {sampleRouteCoverage} from './routeCoverage.mjs';
import {equippedBodyErrors, rowValidation, readRenderSettings} from './renderValidation.mjs';
export {equippedBodyErrors} from './renderValidation.mjs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import {createHash} from 'node:crypto';
import { frameFigures, judgeRun } from '../realGpu/realGpuProbe.mjs';

function summarizeFrameGaps(intervals, start, end) {
  const {frames:n,frameMs,over50,over100}=frameFigures(intervals);
  const measuredMs = intervals.reduce((total, gap) => total + gap, 0);
  return { start, end, measuredMs, n, fps: n ? 1000 * n / measuredMs : null,
    over33: intervals.filter(gap => gap > 33).length, over50, over100, frameMs, ...frameMs };
}

// Assign a complete game-frame interval to the window in which it ends. Include
// the frame crossing the requested stop in the final window, and report its actual duration.
export function coldWindows(gaps, seconds) {
  const stops = [30, 60].filter(stop => stop < seconds).concat(seconds);
  const rows = [];
  let start = 0, index = 0, elapsed = 0;
  for (const end of stops) {
    const begin = index;
    while (index < gaps.length && (end === seconds || elapsed + gaps[index] <= end * 1000)) {
      elapsed += gaps[index++];
    }
    rows.push(summarizeFrameGaps(gaps.slice(begin, index), start, end));
    start = end;
  }
  if (stops.length > 1) rows.push(summarizeFrameGaps(gaps, 0, seconds));
  return rows;
}

// These two overlapping measurements keep the interval crossing 30 s: a stall starting just
// before that boundary belongs in the cold result, with its real elapsed duration on the row.
export function coldExteriorWindows(gaps) {
  const totalMs = gaps.reduce((sum, gap) => sum + gap, 0);
  let count = 0, elapsed = 0;
  while (count < gaps.length && elapsed < 30000) elapsed += gaps[count++];
  return [
    { window: 'first30s', ...summarizeFrameGaps(gaps.slice(0, count), 0, Math.min(30, totalMs / 1000)) },
    { window: 'toRouteEnd', ...summarizeFrameGaps(gaps, 0, totalMs / 1000) },
  ];
}

const steelParts = ['helm', 'left_pauldron', 'right_pauldron', 'cuirass', 'gauntlets', 'greaves', 'boots'];

export function coldCameraSlot(slot, camera) {
  if (!['first', 'third'].includes(camera)) throw Error('Unknown cold camera');
  const data = JSON.parse(slot.data);
  if (!data.pose?.camera || typeof data.pose.camera.firstPerson !== 'boolean') throw Error('Cold save needs its native camera pose');
  data.pose.camera.firstPerson = camera === 'first';
  return { ...slot, data: JSON.stringify(data) };
}

// Observe the modules the game has already evaluated, without starting a body import before EMC is mounted.
export function coldViewProbe(source, id) {
  if (!id.split('?')[0].replaceAll('\\', '/').endsWith('/src/player/mwView.js') || /[?&](?:raw|url)\b/.test(id)) return null;
  return source + '\nglobalThis.__coldBindView?.(fpArm, mwViewThirdPerson, mwViewTogglePerspective);\n';
}

// Runs in the headless page. All input is dispatched only to this document.
export function recordStreet({ pixel, seconds, camera, turn, turnCycle, walking, origin, steelParts }) {
  if (!new URLSearchParams(location.search).has('loadkey')) return;
  const now = performance.now.bind(performance);
  Date.now = () => origin + Math.floor(now());
  let seed = 1311;
  Math.random = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  let arm, readThird, toggle;
  window.__coldBindView = (rig, perspective, switchPerspective) => { arm = rig; readThird = perspective; toggle = switchPerspective; };
  let lastFrame, firstExterior, first, last, ctrl, nextObservation = 0;
  let firstCameraFrame, equipmentReady, lastRig, lastMesh, lastActive, lastWorn, lastPerspective;
  const cameraChanges = [];
  const observations = [], gaps = [], exteriorGaps = [], exteriorProgress = [];
  let firstExteriorFrame, lastExterior, tiles169 = null, nextExteriorObservation = 0;
  const key = (type, code) => document.dispatchEvent(new KeyboardEvent(type, {
    key: code === 'Enter' ? 'Enter' : code.slice(3).toLowerCase(), code, bubbles: true, cancelable: true,
  }));
  function sample(now) {
    const frame = window.__frame;
    const onRoute = window.__mode?.() === 'exterior' && window.__currentPixel?.() === pixel;
    if (firstExterior != null && (!onRoute || document.hidden)) {
      window.__coldFailure = 'Left the recorded map pixel, exterior or visible page'; return;
    }
    if (frame > 0 && frame !== lastFrame && onRoute) {
      lastFrame = frame;
      if (!readThird) { window.__coldFailure = 'Native camera observer missing at first exterior frame'; return; }
      const built = window.__builtCount?.();
      const perspective = readThird() ? 'third' : 'first';
      if (perspective !== lastPerspective) {
        cameraChanges.push({ frame, fromNavigationMs: now, view: perspective });
        lastPerspective = perspective;
      }
      if (firstExterior == null) {
        firstExterior = now;
        firstExteriorFrame = { at: now, frame, view: perspective, rigView: arm.viewMode(), rigReady: arm.ready(), pos: [...window.__player.pos], built, draws: window.__renderer.stats.draws };
      }
      if (lastExterior != null) exteriorGaps.push(now - lastExterior);
      lastExterior = now;
      const exteriorMs = now - firstExterior;
      if (tiles169 == null && built >= 169) tiles169 = { fromNavigationMs: now, fromExteriorMs: exteriorMs, frame, built };
      if (exteriorMs >= nextExteriorObservation) {
        exteriorProgress.push({ fromExteriorMs: exteriorMs, fromNavigationMs: now, frame, built });
        nextExteriorObservation = (Math.floor(exteriorMs / 1000) + 1) * 1000;
      }
      if (perspective !== camera) {
        if (first != null) { window.__coldFailure = 'Camera changed during recorded route'; return; }
        if (arm.canThirdPerson()) toggle();
      } else {
        if (first == null) {
          first = now;
          firstCameraFrame = { frame, view: perspective, fromNavigationMs: now, fromExteriorMs: exteriorMs };
        }
        const at = now - first;
        if (last != null) gaps.push(now - last);
        last = now;
        const finished = at >= seconds * 1000;
        const body = arm.built(), rig = body?.third, mesh = arm.thirdMesh(), active = arm.thirdActive();
        if (at >= nextObservation || finished || lastRig !== rig || lastMesh !== mesh || lastActive !== active || lastWorn !== body?.worn) {
          lastRig = rig; lastMesh = mesh; lastActive = active; lastWorn = body?.worn;
          const status = arm.status();
          const ranges = (mesh?.ranges ?? []).filter(range => range.tex && !range.hidden && range.count > 0);
          const hands = (arm.mesh()?.ranges ?? []).filter(range => range.tex && !range.hidden && range.count > 0);
          // First person can leave the assembled full body off the GPU. Third person must show its decoded ranges.
          const assembledSlots = [...new Set(camera === 'first' ? (rig?.arm?.pieces ?? []).filter(piece =>
            piece.indices?.length && rig.textures?.get(piece.material?.textureFile)?.ok).map(piece => piece.slot)
            : ranges.filter(range => rig?.textures?.get(range.textureFile)?.ok).map(range => range.slot))];
          const rigReady = arm.ready();
          const kitReady = !!(rigReady && status.viewMode === camera && (camera === 'first' || active) &&
            status.worn?.length === 7 && assembledSlots.includes('betterBodies') &&
            steelParts.every(piece => assembledSlots.some(slot => slot?.endsWith('(daggerfall_steel_' + piece + ')'))));
          if (kitReady && !equipmentReady) equipmentReady = { frame, fromNavigationMs: now, fromExteriorMs: exteriorMs, fromRouteMs: at };
          observations.push({ at, pos: [...window.__player.pos], frame, view: perspective, rigView: status.viewMode, rigReady,
            thirdActive: active, kitReady, assembledSlots, handSlots: [...new Set(hands.map(range => range.slot))], sheathed: status.sheathed,
            worn: status.worn?.length, body: ranges.length, better: ranges.some(r => r.slot === 'betterBodies'),
            skeleton: camera==='third'?status.third?.skeletonPath:status.skeletonPath, posedGroup:status.posedGroup,
            idle:status.idleSource, movement:status.movementSource, action:status.actionSource,
            handDrew:camera==='first'?(arm.drewLast?.()??false):null, built, streamIdle: window.__streamIdle?.(), draws: window.__renderer.stats.draws,
            overlay: window.__overlayKind?.() });
          if (finished) {
            if (ctrl) key('keyup', ctrl);
            const people = JSON.parse(window.__people?.() ?? '[]');
            window.__coldResult = { firstExteriorMs: firstExterior, firstExteriorFrame, firstFrameMs: first, firstCameraFrame, cameraChanges, equipmentReady, gaps, observations, exteriorGaps, exteriorProgress, tiles169,
              stats: window.__fpsStats?.(), worn: status.worn, texturedSlots: [...new Set(ranges.map(r => r.slot))],
              skeleton: status.third?.skeletonPath, clips: status.sources, idle: status.idleSource,
              movement: status.movementSource, activeTownsfolk: people.length, visibleTownsfolk: people.filter(p => p.visible).length };
            return;
          }
          if (/click or press (a|any) key/i.test(document.body.textContent)) {
            key('keydown', 'Enter'); key('keyup', 'Enter');
          }
          nextObservation = (Math.floor(at / 1000) + 1) * 1000;
        }
        const leg = Math.floor(at / 16000);
        const within = leg % 2 ? 16000 - at % 16000 : at % 16000;
        if (turn) {
          const t = Math.max(0, within - 1000);
          const ramp = Math.min(1, t % turnCycle / 400);
          window.__look(turn * Math.PI / 180 * (Math.floor(t / turnCycle) % 2 ? 1 - ramp : ramp), 0);
        }
        const move = leg % 2 ? 'KeyS' : 'KeyW';
        if (walking && move !== ctrl) {
          if (ctrl) key('keyup', ctrl);
          key('keydown', move); ctrl = move;
        }
      }
    }
    requestAnimationFrame(sample);
  }
  requestAnimationFrame(sample);
}

export async function submittedPlayerMesh(request) {
  const camera = typeof request === 'string' ? request : request.camera;
  const { fpArm } = await import('/src/combat/fpArm.js');
  const renderer = window.__renderer;
  const original = renderer.drawCharacter;
  const target = () => camera === 'third' ? fpArm.thirdMesh() : fpArm.mesh();
  const startFrame = window.__frame;
  let draws = 0, submissions = 0;
  renderer.drawCharacter = function(mesh, ...args) {
    const before = this.stats.draws;
    const result = original.call(this, mesh, ...args);
    if (mesh && mesh === target()) { submissions++; draws += this.stats.draws - before; }
    return result;
  };
  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error('No validation frame')), 5000);
      const frame = () => {
        if (window.__frame < startFrame + 3) return requestAnimationFrame(frame);
        clearTimeout(timeout);
        resolve();
      };
      requestAnimationFrame(frame);
    });
  } finally {
    renderer.drawCharacter = original;
  }
  const rig = fpArm.built(), model = camera === 'third' ? rig?.third : rig;
  const ranges = (target()?.ranges ?? []).filter(r => r.tex && !r.hidden && r.count > 0);
  // A missing DDS also gets a GPU handle, as a magenta fallback. Check the real decoder verdict as well.
  const texturedSlots = [...new Set(ranges.filter(r => model?.textures?.get(r.textureFile)?.ok).map(r => r.slot))];
  const result = { camera, draws, submissions, texturedSlots, worn: fpArm.status().worn, frames: window.__frame - startFrame };
  if (camera === 'first') {
    const { morrowindFpDebug } = await import('/src/combat/weapon/weaponRig.js');
    const { lastGate, lastDraw } = morrowindFpDebug();
    result.handState = { sheathed: fpArm.status().sheathed, reason: lastDraw?.reason ?? null,
      drew: !!lastDraw?.drew, gate: lastGate };
  } else if (typeof request === 'string' || request.verifyInstalled) {
    const { betterBodiesAssetUrls } = await import('/src/formats/morrowind/mwBetterBodies.js');
    const actor = fpArm.builtFor();
    const asset = actor && betterBodiesAssetUrls(actor);
    const verifyBytes = async (url, type) => {
      if (typeof url !== 'string' || !url.startsWith('/__installed_emc/')) return null;
      const response = await fetch(url);
      if (!response.ok) throw Error('Installed ' + type + ' HTTP ' + response.status);
      const bytes = await response.arrayBuffer();
      const header = new TextDecoder().decode(bytes.slice(0, 48));
      const hash = await crypto.subtle.digest('SHA-256', bytes);
      return { bytes: bytes.byteLength, sha256: Array.from(new Uint8Array(hash), n => n.toString(16).padStart(2, '0')).join(''),
        signature: type === 'NIF' ? /^(NetImmerse|Gamebryo) File Format/.test(header) : header.startsWith('DDS ') };
    };
    result.betterBodiesSource = { actor, model: asset?.model ?? null, skin: asset?.texture ?? null, variant: asset?.variant ?? null,
      modelBytes: await verifyBytes(asset?.model, 'NIF'), skinBytes: await verifyBytes(asset?.texture, 'DDS') };
  }
  return result;
}

export function coldKitErrors(camera, raw, submission) {
  const errors = [];
  const wears = (slots, piece) => slots?.some(slot => slot.endsWith('(daggerfall_steel_' + piece + ')'));
  if (!steelParts.every(piece => raw.worn?.some(item => wears(item.dressed, piece)))) errors.push('Missing equipped steel armour');
  if (!raw.observations.length || raw.observations.some(sample => sample.view !== camera || !(sample.draws > 0))) {
    errors.push('Camera or exterior draws missing during route');
  }
  let firstReady;
  for (const sample of raw.observations) {
    const full = sample.rigReady && sample.rigView === camera && sample.worn === steelParts.length &&
      (camera === 'first' || (sample.better && sample.thirdActive)) && sample.assembledSlots?.includes('betterBodies') &&
      steelParts.every(piece => wears(sample.assembledSlots, piece));
    if (full) firstReady ??= sample;
    else if (firstReady) { errors.push('Equipped body or decoded steel lost after first assembly'); break; }
  }
  if (!firstReady || firstReady.frame !== raw.equipmentReady?.frame) errors.push('Fully equipped EMC body never confirmed during the route');
  if (raw.firstCameraFrame?.view !== camera || raw.firstCameraFrame.frame !== raw.observations[0]?.frame ||
      raw.cameraChanges?.find(sample => sample.view === camera)?.frame !== raw.firstCameraFrame.frame) {
    errors.push('Route missed the first exterior frame in the selected camera');
  }
  return errors.concat(equippedBodyErrors(submission));
}

export async function equippedBodyAfterRoute(page) {
  const originalThird = await page.evaluate(async () => (await import('/src/player/mwView.js')).mwViewThirdPerson());
  if (originalThird) return page.evaluate(submittedPlayerMesh, 'third');
  const setView = async wanted => page.evaluate(async third => {
    const view = await import('/src/player/mwView.js');
    return view.mwViewThirdPerson() === third || view.mwViewTogglePerspective();
  }, wanted);
  if (!await setView(true)) throw Error('Cannot enter third person to verify the equipped body');
  try {
    await page.waitForFunction(async () => {
      const { fpArm } = await import('/src/combat/fpArm.js');
      return fpArm.thirdActive();
    }, null, { timeout: 15000, polling: 100 });
    return await page.evaluate(submittedPlayerMesh, 'third');
  } finally {
    if (!await setView(false)) throw Error('Cannot restore first person after verifying the equipped body');
  }
}

export async function runColdStreet({ page, url, routeStart, folder, report, save, opt, installedPack, assetFailures, readEMC }) {
  if (report.scene !== 'town' || !routeStart || !installedPack || report.views.length !== 1 ||
      report.loadouts.length !== 1 || report.loadouts[0] !== 'armour' || report.repeats !== 1 ||
      (report.turn && !report.turnCycle)) {
    throw Error('Cold street requires a town route reference, installed EMC, a single camera/armour sample and a cycle for turns');
  }
  const slot = coldCameraSlot(JSON.parse(await readFile(opt('cold-slot'), 'utf8')), report.firstView);
  const key = 989811; // Dedicated test slot within the proving ground's profile.
  const address = new URL(url);
  address.searchParams.delete('test');
  address.searchParams.set('load', '');
  address.searchParams.set('loadkey', key);
  await page.evaluate(({ slot, key }) => {
    localStorage.setItem('dagger.save.' + key, slot.data);
    localStorage.setItem('dagger.saveinfo.' + key, slot.info);
  }, { slot, key });
  report.coldSave = opt('cold-slot');
  report.coldSaveSha256=createHash('sha256').update(slot.data).digest('hex');
  report.routeSource = opt('route-from');
  report.routeStart = routeStart.pos;
  report.url = address.href;
  await page.addInitScript(recordStreet, { ...report, camera: report.firstView, steelParts, pixel: routeStart.pixel, origin: Date.UTC(2026, 10, 26, 2, 56) });
  const cpu = opt('profile') ? await page.context().newCDPSession(page) : null;
  let postCheckStarted;
  try {
    if (cpu) {
      await cpu.send('Performance.enable');
      await cpu.send('Profiler.enable');
      await cpu.send('Profiler.setSamplingInterval', { interval: 2000 });
      await cpu.send('Profiler.start');
    }
    await page.goto(address.href, { waitUntil: 'domcontentloaded', timeout: 180000 });
    await page.waitForFunction(() => window.__coldResult || window.__coldFailure, null, { timeout: 300000 + report.seconds * 1000, polling: 1000 });
    const failure = await page.evaluate(() => window.__coldFailure);
    if (failure) throw Error(failure);
    if (cpu) {
      const { profile } = await cpu.send('Profiler.stop');
      await writeFile(join(folder, 'cold.cpuprofile'), JSON.stringify(profile));
      const { metrics } = await cpu.send('Performance.getMetrics');
      report.navigationStartUs = metrics.find(metric => metric.name === 'NavigationStart').value * 1e6;
    }
    const raw = await page.evaluate(() => window.__coldResult);
    await writeFile(join(folder, 'cold.json'), JSON.stringify(raw));
    report.initial = raw.observations[0];
    report.final = raw.observations.at(-1);
    report.firstFrameMs = raw.firstFrameMs;
    report.firstExteriorMs = raw.firstExteriorMs;
    report.firstExteriorFrame = raw.firstExteriorFrame;
    report.firstCameraFrame = raw.firstCameraFrame;
    report.cameraChanges = raw.cameraChanges;
    report.equipmentReady = raw.equipmentReady;
    report.cameraDelayMs = raw.firstFrameMs - raw.firstExteriorMs;
    report.gpu = raw.stats?.gpu;
    report.tiles169 = raw.tiles169;
    report.rowsFromExterior = coldExteriorWindows(raw.exteriorGaps);
    // Capture timing before changing camera, even when post-route validation fails.
    report.rows = coldWindows(raw.gaps, report.seconds);
    postCheckStarted = performance.now();
    report.installedFilesBeforePostCheck = installedPack().distinctFilesServed;
    report.emc = await readEMC();
    report.renderSettings = await page.evaluate(readRenderSettings,Object.keys(report.desktopReference?.storedPrefs??{}));
    report.landViewDistance=report.renderSettings.landViewDistance;
    if(report.validationPolicy==='installed-emc') report.distance=report.landViewDistance;
    report.meshSubmission = await page.evaluate(submittedPlayerMesh, report.firstView);
    if(report.validationPolicy==='installed-emc')report.endCoverage=await page.evaluate(sampleRouteCoverage,report.scene);
    report.equippedBodyAfterRoute = report.firstView === 'third' ? report.meshSubmission : await equippedBodyAfterRoute(page);
    for(const row of report.rows) {
      const windowSamples=raw.observations.filter(o=>o.at>=row.start*1000 && o.at<=row.end*1000 && o.kitReady);
      row.readyObservations=windowSamples.length;
      row.cameraObservations=windowSamples.map(o=>({view:o.view,ready:o.rigReady,skeleton:o.skeleton,posedGroup:o.posedGroup,action:o.action,movement:o.movement,idle:o.idle,handDrew:o.handDrew,handSlots:o.handSlots}));
      const edges=windowSamples.map(o=>({...o,ready:o.rigReady}));
      const validation=rowValidation(report.firstView,edges,report.meshSubmission,{files:installedPack().filesServed,walking:report.walking});
      if(report.firstView==='first' && !windowSamples.some(o=>o.handDrew && o.handSlots?.includes('weapon'))) {
        validation.status='rejected';validation.reasons.push('no active hands and weapon observed in the cold window');
      }
      row.validation=report.validationPolicy==='installed-emc'?validation:{status:'diagnostic',reasons:['diagnostic configuration']};
    }
    report.worn = raw.worn;
    report.texturedSlots = raw.texturedSlots;
    report.activeTownsfolk = raw.activeTownsfolk;
    report.visibleTownsfolk = raw.visibleTownsfolk;
    const errors = judgeRun({ backend: report.gpu ? { renderer: report.gpu } : null,
      phases: { cold: { frames: raw.gaps.length } }, errors: report.errors });
    const start = report.initial.pos;
    if (Math.hypot(...start.map((v, i) => v - routeStart.pos[i])) > 1) errors.push('Cold save starts away from the reference');
    if (report.walking && !raw.observations.some(p => Math.hypot(p.pos[0] - start[0], p.pos[2] - start[2]) > 0.15)) errors.push('Route did not move');
    errors.push(...coldKitErrors(report.firstView, raw, report.equippedBodyAfterRoute));
    if (!raw.clips?.some(clip => /mods[\\/]animations/i.test(clip)) || !raw.skeleton) errors.push('Missing mod animation clips or character skeleton');
    if (!report.emc.packs.some(pack => pack.id === 'bb' && pack.connected && pack.groupEnabled) ||
        !installedPack().distinctFilesServed || assetFailures.size) errors.push('Installed EMC or Better Bodies failed verification');
    if (errors.length) throw Error(errors.join(', '));
    console.log('COLD', folder, JSON.stringify(report.rows));
  } catch (error) {
    report.failure = String(error);
    throw error;
  } finally {
    if (postCheckStarted != null) report.postCheckMs = performance.now() - postCheckStarted;
    await cpu?.detach();
    await save();
  }
}
