import { equippedBodyAfterRoute, equippedBodyErrors, submittedPlayerMesh } from './coldStreet.mjs';
import { sampleRouteCoverage, waitForNativeTownBuilds } from './routeCoverage.mjs';

// Observe the native town lane in its normal frame. Only weak witnesses cross the capture.
async function captureTownOwners() {
  const { PeerBodies, BODY_LINGER_MS, SPARE_MS } = await import('/src/net/peer/peerBodies.js');
  const p = PeerBodies.prototype;
  const original = p.sync;
  const lanes = new WeakSet();
  const seen = new WeakSet();
  const owners = [];
  const laneRefs = [];
  const weak = (value) => (value && typeof value === 'object' ? new WeakRef(value) : null);
  const start = window.__frame;
  try {
    p.sync = function (...args) {
      const result = original.apply(this, args);
      if (this.renderer !== window.__renderer) {
        return result;
      }
      for (const [id, body] of this._bodies) {
        if (!/^npc:(folk|people|watch):/.test(id) || body.goneAt != null || body.far || body.state !== 'ok') {
          continue;
        }
        const rig = body.rig;
        const mesh = rig.thirdMesh();
        if (!mesh?.vao || seen.has(rig) || !mesh.ranges?.some((r) => !r.hidden && r.tex && r.slot === 'betterBodies')) {
          continue;
        }
        if (!lanes.has(this)) {
          lanes.add(this);
          laneRefs.push(weak(this));
        }
        seen.add(rig);
        const tex = new Set(mesh.ranges.map((r) => r.tex).filter(Boolean));
        owners.push({
          id,
          rig: weak(rig),
          mesh: weak(mesh),
          vao: weak(mesh.vao),
          buffers: mesh.buffers.map(weak),
          palette: weak(mesh.skin?.tex),
          materials: [...tex].map(weak),
        });
      }
      return result;
    };
    await new Promise((resolve, reject) => {
      let raf;
      const timeout = setTimeout(() => {
        cancelAnimationFrame(raf);
        reject(Error('Town rig capture stalled'));
      }, 10000);
      const tick = () => {
        if (window.__frame - start >= 3) {
          clearTimeout(timeout);
          resolve();
        } else {
          raf = requestAnimationFrame(tick);
        }
      };
      raf = requestAnimationFrame(tick);
    });
  } finally {
    p.sync = original;
  }
  if (!owners.length) {
    throw Error('No equipped native town rig captured');
  }
  window.__characterLifetimeWitness = { owners, laneRefs, renderer: weak(window.__renderer) };
  return { ids: owners.map((x) => x.id), ownerTimeoutMs: BODY_LINGER_MS + SPARE_MS + 15000 };
}

function ownedTownRigs() {
  const { owners, laneRefs } = window.__characterLifetimeWitness;
  const tracked = new Set(owners.map((item) => item.rig.deref()).filter(Boolean));
  let active = 0;
  let spare = 0;
  for (const ref of laneRefs) {
    const lane = ref.deref();
    if (!lane) {
      continue;
    }
    for (const b of lane._bodies.values()) {
      if (tracked.has(b.rig)) {
        active++;
      }
    }
    for (const b of lane._spares) {
      if (tracked.has(b.rig)) {
        spare++;
      }
    }
  }
  return { active, spare };
}

function survivingTownResources() {
  const { owners, renderer } = window.__characterLifetimeWitness;
  const gl = window.__renderer.gl;
  if (renderer.deref() !== window.__renderer || gl.isContextLost()) {
    throw Error('Renderer changed during town lifetime check');
  }
  const kinds = {};
  for (const [key, test] of Object.entries({
    rig: null,
    mesh: null,
    vao: 'isVertexArray',
    buffers: 'isBuffer',
    palette: 'isTexture',
    materials: 'isTexture',
  })) {
    const refs = owners.flatMap((o) => (Array.isArray(o[key]) ? o[key] : o[key] ? [o[key]] : []));
    const objects = new Set(refs.map((r) => r.deref()).filter(Boolean));
    kinds[key] = { references: refs.length, reachable: objects.size };
    if (test) {
      kinds[key].glLive = [...objects].filter((obj) => gl[test](obj)).length;
    }
  }
  return kinds;
}

// The clock and the GC checkpoint both stand outside this short observation.
async function characterMemory() {
  const { PeerBodies } = await import('/src/net/peer/peerBodies.js');
  const proto = PeerBodies.prototype;
  const original = proto.sync;
  const rigs = new Set();
  const start = window.__frame;
  try {
    proto.sync = function (...args) {
      const value = original.apply(this, args);
      if (this.renderer === window.__renderer) {
        for (const [id, b] of this._bodies) {
          if (
            /^npc:(folk|people|watch):/.test(id) &&
            b.state === 'ok' &&
            b.goneAt == null &&
            !b.far &&
            b.rig.thirdMesh()?.vao
          ) {
            rigs.add(b.rig);
          }
        }
      }
      return value;
    };
    await new Promise((resolve, reject) => {
      let raf;
      const timeout = setTimeout(() => {
        cancelAnimationFrame(raf);
        reject(Error('NPC memory observation stalled'));
      }, 10000);
      const tick = () => {
        if (window.__frame - start >= 2) {
          clearTimeout(timeout);
          resolve();
        } else {
          raf = requestAnimationFrame(tick);
        }
      };
      raf = requestAnimationFrame(tick);
    });
  } finally {
    proto.sync = original;
  }
  const influence = { npc: { rigs: 0, vertices: 0, bytes: 0 }, player: { rigs: 0, vertices: 0, bytes: 0 } };
  const groups = new Map();
  const allImages = new Set();
  const backing = new Set();
  const glMaterials = new Set();
  let uniqueMipBytes = 0;
  function inspect(rig, stats) {
    const memory = rig.skinInfluenceMemory?.();
    if (!Number.isFinite(memory?.bytes) || !Number.isFinite(memory.vertices)) {
      throw Error('Missing influence memory from an active rig');
    }
    stats.rigs++;
    stats.vertices += memory.vertices;
    stats.bytes += memory.bytes;
    const built = rig.built?.();
    const mesh = rig.thirdMesh?.();
    for (const r of mesh?.ranges ?? []) {
      const entry = built?.third?.textures?.get(r.textureFile);
      const image = entry?.image;
      if (!entry?.ok || !image?.mips?.length || !r.tex || !window.__renderer.gl.isTexture(r.tex)) {
        continue;
      }
      const key = [entry.path ?? r.textureFile, image.width, image.height, image.mips.length].join('|');
      let group = groups.get(key);
      if (!group) {
        group = new Map();
        groups.set(key, group);
      }
      if (!group.has(image)) {
        group.set(image, new Set());
      }
      group.get(image).add(r.tex);
      glMaterials.add(r.tex);
      if (allImages.has(image)) {
        continue;
      }
      allImages.add(image);
      for (const level of image.mips) {
        const pixels = level.rgb ?? level.rgba;
        if (!ArrayBuffer.isView(pixels)) {
          throw Error('Missing decoded mip backing');
        }
        if (!backing.has(pixels.buffer)) {
          backing.add(pixels.buffer);
          uniqueMipBytes += pixels.buffer.byteLength;
        }
      }
    }
  }
  for (const rig of rigs) {
    inspect(rig, influence.npc);
  }
  inspect(window.__perfArm, influence.player);
  const equal = (a, b) =>
    a.mips.length === b.mips.length &&
    a.mips.every((m, i) => {
      const o = b.mips[i];
      if (m.width !== o.width || m.height !== o.height) return false;
      const left = m.rgb ?? m.rgba, right = o.rgb ?? o.rgba;
      if (left === right) return true;
      if (left.length === right.length) return left.every((value, j) => value === right[j]);
      const rgb = m.rgb ?? o.rgb, rgba = m.rgb ? right : left;
      if (!rgb || rgb.length * 4 !== rgba.length * 3) return false;
      for (let a = 0, b = 0; a < rgb.length; a += 3, b += 4) {
        if (rgb[a] !== rgba[b] || rgb[a+1] !== rgba[b+1] || rgb[a+2] !== rgba[b+2] || rgba[b+3] !== 255) return false;
      }
      return true;
    });
  const duplicateGroups = [];
  for (const [pathAndSize, group] of groups) {
    if (group.size < 2) {
      continue;
    }
    const variants = [];
    for (const image of group.keys()) {
      const same = variants.find((a) => equal(a[0], image));
      if (same) {
        same.push(image);
      } else {
        variants.push([image]);
      }
    }
    for (const items of variants) {
      if (items.length > 1) {
        const textures = new Set(items.flatMap((im) => [...group.get(im)]));
        duplicateGroups.push({
          pathAndSize,
          images: items.length,
          textures: textures.size,
          mipBytesPerImage: items[0].mips.reduce((n, m) => n + (m.rgb ?? m.rgba).byteLength, 0),
        });
      }
    }
  }
  return {
    influence,
    materials: {
      sampledMaterials: [...groups.keys()].sort(),
      uniqueImages: allImages.size,
      backingStores: backing.size,
      backingStoreBytes: uniqueMipBytes,
      liveTextureHandles: glMaterials.size,
      duplicateGroups,
      // This is the cache outside the sampled mesh range set. Other consumers can still use those mips.
      strongTextureCache: (await import('/src/combat/fpArm.js')).characterTextureCacheMemory?.(backing) ?? null,
    },
  };
}

// A streamed pixel is translated relative to the current world origin. Use the actual
// streaming translation and the player's scene-space feet for the return, including altitude.
function streetCoordinates() {
  const pixel = window.__currentPixel();
  const translation = Array.from(window.__dwStat().probe.t);
  const pos = Array.from(window.__player.pos);
  const m = window.__renderer._view;
  return { pixel, translation, local: pos.map((x, i) => x - translation[i]), pos, forward: [-m[2], -m[6], -m[10]] };
}

export async function probeCharacterLifetime(page, home, view, persist, returnProbe = null) {
  const camera = returnProbe?.camera ?? 'third';
  const decodeCounts = () => page.evaluate(async () =>
    (await import('/src/formats/morrowind/mwTextureClient.js')).characterTextureDecodeCounts(true));
  const origin = await page.evaluate(() => window.__currentPixel());
  const away = await page.evaluate((origin) => {
    const [cx, cy] = origin.split(',').map(Number);
    const places = new Set(window.__locationPixels());
    // Pick inland from the Daggerfall coast and outside the entire loaded ring.
    for (const radius of [4, 2, 1, 0]) {
      for (let off = 16; off <= 40; off += 2) {
        for (const dy of [0, 4, -4, 8, -8, 12, -12]) {
          const x = cx + off;
          const y = cy + dy;
          if (window.__tesaPlace(x, y).built) {
            continue;
          }
          let clear = true;
          for (let i = -radius; i <= radius && clear; i++) {
            for (let j = -radius; j <= radius; j++) {
              if (places.has([x + i, y + j].join(','))) {
                clear = false;
                break;
              }
            }
          }
          if (clear) {
            return [x, y];
          }
        }
      }
    }
    throw Error('No empty destination outside the town ring');
  }, origin);
  const cdp = await page.context().newCDPSession(page);
  const stages = [];
  const result = { kind: 'native-town-character-lifetime', origin, away, home, stages };
  const checkpoint = async (label, details) => {
    const characterResources = await page.evaluate(characterMemory);
    if (returnProbe && label === 'wilderness') {
      characterResources.mipOverlap = await page.evaluate(async () =>
        (await import('/src/combat/fpArm.js')).characterTextureMipOverlap());
    }
    await cdp.send('HeapProfiler.collectGarbage');
    const heap = await cdp.send('Runtime.getHeapUsage');
    const resources = await page.evaluate(survivingTownResources);
    const ownership = await page.evaluate(ownedTownRigs);
    stages.push({ label, heap, resources, ownership, characterResources, ...details });
    await saveProgress(label + '-measured');
    console.log('Character lifetime checkpoint', label, details.pixel);
  };
  const saveProgress = async (phase, details = {}) => {
    result.progress = { phase, ...details };
    await persist(result);
  };
  const street = async (label, previous = null) => {
    const atLanding = await page.evaluate(streetCoordinates);
    if (atLanding.pixel !== origin) throw Error('Wrong street landing: ' + JSON.stringify(atLanding));
    const target = previous ? previous.local.map((x, i) => x + atLanding.translation[i]) : home;
    await page.evaluate(([x, y, z]) => {
      window.__pose(x, y, z, 0, 0);
      window.__look(0, 0);
    }, target);
    await view(camera, 0);
    await page.waitForFunction(() => window.__streamIdle() && window.__perfArm.ready(), null, {
      timeout: 180000,
      polling: 250,
    });
    const frame = await page.evaluate(() => window.__frame);
    await page.waitForFunction((n) => window.__frame >= n + 12, frame);
    const started = Date.now();
    let attempt = 0;
    let last;
    for (;;) {
      const ready = await page.evaluate(waitForNativeTownBuilds, 5000);
      const route = await page.evaluate(sampleRouteCoverage, 'town');
      const pose = await page.evaluate(streetCoordinates);
      const peak = (key) => Math.max(0, ...route.crowd.map((row) => row[key]));
      const equipped = peak('equippedEligibleTownActors');
      const expectedLocal = previous?.local ?? target.map((x, i) => x - atLanding.translation[i]);
      const offset = Math.hypot(...pose.local.map((x, i) => x - expectedLocal[i]));
      // On the first spawn the motor settles vertically; the baseline is the first real standing pose.
      const sameStreet = pose.pixel === origin && route.pixel === origin && route.place?.built && route.place.name &&
        (previous ? offset <= 0.4 && route.place.name === previous.place &&
          pose.forward.every((x, i) => Math.abs(x - previous.forward[i]) <= 0.02) :
          Math.hypot(pose.local[0] - expectedLocal[0], pose.local[2] - expectedLocal[2]) <= 0.4);
      const elapsedMs = Date.now() - started;
      last = { attempt: ++attempt, elapsedMs, ...pose, place: route.place, sameStreet: !!sameStreet, offset,
        streamIdle: route.idle, people: route.people, visiblePeople: route.visiblePeople, eligible: peak('eligibleTownActors'),
        bodyMeshes: peak('humanoidMeshes'), equippedMeshes: peak('equippedHumanoidMeshes'), equipped, ready };
      if (sameStreet && route.idle && ready.state === 'settled' && equipped > 0) {
        const submission = await page.evaluate(submittedPlayerMesh, camera);
        if (submission.draws < 1 || submission.submissions < 1 ||
            (camera === 'first' && (!submission.handState?.drew || !submission.texturedSlots.includes('weapon')))) {
          throw Error('Missing player mesh in ' + camera + ' at ' + label);
        }
        const errors = equippedBodyErrors(camera === 'third' ? submission : await equippedBodyAfterRoute(page));
        if (errors.length) throw Error('Steel set at street: ' + errors.join(', '));
        return { equippedTownActors: equipped, ...pose, place: route.place.name, populationWait: last };
      }
      console.log('Waiting for native street', label, JSON.stringify(last));
      await saveProgress(label + '-waiting-for-street', last);
      if (elapsedMs >= 90000) break;
      // A late origin shift or walk-mode landing can move the motor after the initial pose.
      // Reapply the same local position once the original pixel is active, without moving NPCs.
      if (!sameStreet && pose.pixel === origin && attempt <= 2) {
        const expected = expectedLocal.map((x, i) => x + pose.translation[i]);
        await page.evaluate(([x, y, z]) => {
          window.__pose(x, y, z, 0, 0);
          window.__look(0, 0);
        }, expected);
        await view(camera, 0);
      }
      // The native street can be empty before the first NPC is admitted. Sample later
      // without spawning actors, rotating the camera or running another route.
      await new Promise((resolve) => setTimeout(resolve, Math.min(8000, 1500 * attempt, 90000 - elapsedMs)));
    }
    throw Error('Native street was not verified (' + label + '): ' + JSON.stringify(last));
  };
  const jump = async (pixel) => {
    await page.evaluate((xy) => window.__tesaJump(...xy), pixel);
    await page.waitForFunction(
      (key) =>
        window.__mode() === 'exterior' &&
        window.__currentPixel() === key &&
        window.__tesaPlace(...key.split(',').map(Number)).built &&
        window.__streamIdle(),
      pixel.join(','),
      { timeout: 180000, polling: 250 },
    );
  };
  let guardInstalled = false;
  try {
    if (returnProbe) {
      result.survival = await page.evaluate(async () => {
        const { setStaffPowers, staffPowers, registerPlayerDoorOpen } = await import('/src/characters/playerEntity.js');
        const hp = window.__playerEntity?.health, overlay = window.__overlayKind?.();
        if (!(hp > 0) || overlay === 'DeathScreen') throw Error('Return fixture already dead at start: ' + hp);
        const guard = { previousGod: staffPowers().god, attemptedHits: 0 };
        window.__returnCharacterGuard = guard;
        registerPlayerDoorOpen('proving-ground-character-return', () => guard.attemptedHits++);
        setStaffPowers({god: true});
        return { hp, overlay, previousGod: guard.previousGod };
      });
      guardInstalled = true;
    }
    await saveProgress('town-arrival');
    const city = await street('town');
    const capture = await page.evaluate(captureTownOwners);
    result.captured = capture.ids;
    await checkpoint('town', city);
    if (returnProbe) {
      result.camera = camera;
      result.decodes = {beforeExit: await decodeCounts()};
    }
    await saveProgress('jump-to-wilderness');
    await jump(away);
    const unloaded = await page.evaluate(
      ({ origin, away }) => {
        const town = window.__tesaPlace(...origin.split(',').map(Number));
        const wild = window.__tesaPlace(...away);
        return !town.built && wild.built && !wild.name && !wild.location;
      },
      { origin, away },
    );
    if (!unloaded) {
      throw Error('Town did not unload to an empty streamed pixel');
    }
    const until = Date.now() + capture.ownerTimeoutMs;
    let ownership = await page.evaluate(ownedTownRigs);
    while (ownership.active || ownership.spare) {
      if (Date.now() > until) {
        throw Error('Original town ownership did not expire: ' + JSON.stringify(ownership));
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
      ownership = await page.evaluate(ownedTownRigs);
    }
    await checkpoint('wilderness', await page.evaluate(streetCoordinates));
    await saveProgress('jump-to-town');
    if (returnProbe) {
      await view(camera, 0);
      result.decodes.beforeReturn = await decodeCounts();
      result.returnRoute = await returnProbe.measure({pixel: origin.split(',').map(Number), local: city.local});
      result.decodes.afterWalk = await decodeCounts();
      await saveProgress('returned-walk-measured');
    } else {
      await jump(origin.split(',').map(Number));
    }
    const returned = await street('town-return', city);
    if (returnProbe) result.decodes.afterPopulation = await decodeCounts();
    if (
      returned.place !== city.place ||
      Math.hypot(...returned.local.map((x, i) => x - city.local[i])) > 0.4 ||
      returned.forward.some((x, i) => Math.abs(x - city.forward[i]) > 0.02)
    ) {
      throw Error('Town return does not match original street/view');
    }
    await checkpoint('town-return', returned);
    await saveProgress('complete');
    return result;
  } catch (error) {
    result.failure = { phase: result.progress?.phase, message: String(error) };
    await persist(result);
    throw error;
  } finally {
    try {
      await page.evaluate(async ([counted, guarded]) => {
        if (guarded) {
          const { setStaffPowers, registerPlayerDoorOpen } = await import('/src/characters/playerEntity.js');
          registerPlayerDoorOpen('proving-ground-character-return', null);
          setStaffPowers({god: window.__returnCharacterGuard.previousGod});
          delete window.__returnCharacterGuard;
        }
        delete window.__characterLifetimeWitness;
        if (counted) (await import('/src/formats/morrowind/mwTextureClient.js')).stopCharacterTextureDecodeTrace();
      }, [!!returnProbe, guardInstalled]);
    } finally {
      await cdp.detach();
    }
  }
}
