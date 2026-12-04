// Optional Vite-only character attribution. Keep the gameplay sources and worker transports untouched.
export function characterWorkPlugin() {
  const trace = 'globalThis.__pgCharacterWork';
  return { name: 'character-work', enforce: 'pre', transform(source, id) {
    const path = id.replaceAll('\\', '/').split('?')[0];
    let code = source;
    function replace(key, value) {
      if (code.split(key).length !== 2) throw Error('Character attribution anchor changed in ' + path + ': ' + key);
      code = code.replace(key, () => value);
    }
    if (path.endsWith('/src/net/peer/peerBodies.js')) {
      replace('const opts = this._buildOpts(look, b.wolf', trace + ".owner(b.rig, this._buildInRange ? 'npc' : 'peer', String(b.id)); const opts = this._buildOpts(look, b.wolf");
    } else if (path.endsWith('/src/combat/fpArm.js')) {
      replace('  const api = {', '  const api = { __pgWornAssemblies: () => ({first:built, third:thirdBuilt}),');
      const callback = '() => gen === buildGen && resourceProfile === modResourceSignature()';
      replace('buildFpArm(opts, ' + callback + ')', 'buildFpArm(opts, ' + trace + '.build(api, opts, ' + callback + ', playerAppearance))');
      const singleton = 'export const fpArm = createFpArm({ playerAppearance: true });';
      replace(singleton, singleton + trace + ".owner(fpArm,'local-player','player');");
      const swap = 'token.weaponFailed = null;';
      replace(swap, swap + trace + '.swap(api, wornKey, key, item, thirdBuilt?.arm?.skeleton);');
      const call = 'assembleFirstPersonArm({';
      let roles = ['body', 'body-fallback', 'body-retry', 'portrait', 'portrait-retry', 'hand'];
      const matches = [...code.matchAll(/assembleFirstPersonArm\(\{[^\n]+?\}\)/g)];
      if (matches.length !== roles.length) throw Error('Review new character assembly callers');
      code = code.replace(/assembleFirstPersonArm\(\{[^\n]+?\}\)/g, value => {
        const role = roles.shift();
        return call + ' __pgAssembly:' + trace + '.assembly(' + JSON.stringify(role) + ', ' +
          (role.startsWith('portrait') ? 'null' : 'buildCurrent') + ', skeletonPath), ' + value.slice(call.length);
      });
      const gear = 'const gear = fitStowedGear(arm, ';
      replace(gear, 'const markGear = '+trace+".gear(arm, underSlots); "+gear);
      const follow = 'const follow = vanillaAnimatedCloaksEnabled()';
      replace(follow, trace+'.end(markGear); '+follow);
    } else if (path.endsWith('/src/world/dungeonHumanBody.js')) {
      replace('assembleFirstPersonArm({ skeletonBytes, parts })', 'assembleFirstPersonArm({ __pgAssembly:'+trace+".assembly('dungeon-decor',null,'meshes/xbase_anim.nif'), skeletonBytes, parts })");
    } else if (path.endsWith('/src/formats/morrowind/mwFirstPerson.js')) {
      replace('export async function assembleFirstPersonArm({ skeletonBytes', 'export async function assembleFirstPersonArm({ __pgAssembly, skeletonBytes');
      const bind = 'bindPartsInto({ pieces, notes, effects, skeleton, fns: mod }, parts);';
      replace(bind,trace+'.select(__pgAssembly,arguments[0]); const markBind='+trace+'.bind(__pgAssembly, skeleton, parts, arguments[0].measurement === true); '+bind+trace+'.end(markBind);');
    } else return;
    return code;
  } };
}

// Installed before navigating to the game, so boot builds are attributed too. Only successful
// build/swap requests and expensive operations are recorded. No per-frame hook or model retention.
export function initCharacterWork(keepSamples = false) {
  const samples = new Map();
  const owners = new WeakMap(), builds = new WeakMap(), skeletons = new WeakMap(), swaps = new WeakMap();
  const events = [];
  let rigSerial = 0, buildSerial = 0;
  const stack = () => (new Error().stack ?? '').split('\n').slice(3, 9).map(s => s.trim().replace(location.origin, ''));
  function record(kind, detail) {
    const row = { kind, start: performance.now(), frame: window.__frame ?? null, camera: window.__perfArm?.status()?.viewMode ?? null, ...detail };
    events.push(row);
    return row;
  }
  function end(row) { row.end = performance.now(); }
  function owner(rig, role, id) { owners.set(rig, { role, id }); }
  function build(rig, opts, callback, local) {
    if (!owners.has(rig)) owner(rig, local ? 'player-preview' : 'other-rig', ++rigSerial);
    const detail = { owner: owners.get(rig), build: ++buildSerial,
      worldModelOnly: !!opts.worldModelOnly, measureWorldHands: !!opts.measureWorldHands,
      appearance: [opts.race, !!opts.female, opts.faceIndex, opts.npcHint?.seed, opts.weapon?.name, !!opts.firstPersonLens],
      caller: stack() };
    builds.set(callback, detail); record('build',detail); return callback;
  }
  function assembly(role, build, skeletonPath) {
    const detail = builds.get(build) ?? {owner:{role: role.startsWith('portrait') ? 'portrait' : role === 'dungeon-decor' ? 'dungeon-decor' : 'unmapped', id:null}, caller: stack()};
    return {...detail, assembly:role, skeleton:skeletonPath};
  }
  function select(info, options) {
    const role = info?.owner?.role;
    if (!keepSamples || info?.assembly !== 'body' || !['npc','local-player'].includes(role) || samples.has(role)) return;
    const parts = options.parts;
    if (!parts.some(p=>p.slot === 'weapon') || !parts.some(p=>p.slot === 'betterBodies')) return;
    if (role === 'local-player' && !parts.some(p=>p.slot.includes('daggerfall_steel_greaves'))) return;
    if (role === 'npc' && !parts.some(p=>p.slot.includes('shirt'))) return;
    const {skeletonBytes, boneSources, offWeaponBone} = options;
    samples.set(role, {owner:info.owner, options:{skeletonBytes, parts, boneSources, offWeaponBone}});
  }
  function bind(info, skeleton, parts, measurement) {
    if (measurement && info?.assembly === 'hand') info = {...info, assembly:'weapon-calibration'};
    const detail = info ?? {owner:{role:'unmapped', id:null},caller:stack()};
    skeletons.set(skeleton, detail);
    return record('bindPartsInto',{...detail, parts:parts.map(p => [p.slot, p.model ?? p.recordId ?? null, p.bytes?.byteLength])});
  }
  function swap(rig, previous, key, item, skeleton) {
    const detail = {owner:owners.get(rig), previous, key, item:item?.name ?? null, caller:stack()};
    if (skeleton) swaps.set(skeleton,detail);
    record('weaponSwap',detail);
  }
  function gear(arm, under) {
    const detail = skeletons.get(arm.skeleton) ?? {};
    const swap = !under && swaps.get(arm.skeleton);
    return record('fitStowedGear',{...detail, owner: detail.owner ?? swap?.owner, source:under ? 'body-build' : 'holster-refit',
      weaponKey:swap?.key, cloak:arm.pieces.filter(p=>/cloak/i.test(p.slot)).map(p=>p.slot), caller:stack()});
  }
  window.__pgCharacterWork = {events, samples, owner, build, assembly, select, bind, swap, gear, end};
}

export function summarizeCharacterWork(events, rows) {
  const phases = [];
  for (const row of rows) {
    const start = row.firstFrameMs, end = start + (row.routeTiming?.wallMs ?? 0);
    phases.push({label:row.label, start, end, counts:count(start,end),
      hitches:(row.hitches ?? []).map(h => {
        const until = start + h.atMs;
        return {atMs:h.atMs, gapMs:h.gapMs, overlapping:events.flatMap((e,i) =>
          e.start <= until && (e.end ?? e.start) >= until - h.gapMs ? [i] : [])};
      })});
  }
  function count(start,end) {
    const result={};
    for(const e of events) if(e.start>=start && e.start<end) {
      const key=[e.owner?.role ?? 'unmapped', e.kind, e.assembly ?? e.source ?? ''].join('/');
      result[key]=(result[key] ?? 0)+1;
    }
    return result;
  }
  return {events, phases, beforeFirstRoute:count(0,phases[0]?.start ?? Infinity)};
}


// Read immutable rest data after the route. The animation may keep writing posed positions.
export async function captureWornGeometry() {
  const rigs = window.__perfArm.__pgWornAssemblies();
  const sums = new WeakMap(), out = {};
  async function hash(a) {
    if (!a || !a.length) return null;
    if (!sums.has(a)) {
      const buffer = ArrayBuffer.isView(a) ? a : Float64Array.from(a);
      const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', buffer));
      sums.set(a, Array.from(bytes, v => v.toString(16).padStart(2, '0')).join(''));
    }
    return sums.get(a);
  }
  for (const [role, rig] of Object.entries(rigs)) {
    if (!rig?.arm) continue;
    const pieces = [], textures = {};
    for (const p of rig.arm.pieces) {
      const rest = p.source ?? p.batch?.positions;
      pieces.push({slot:p.slot, section:p.bodySection, model:p.model, kind:p.kind, bone:p.bone,
        texture:p.material?.textureFile, vertices:(rest?.length ?? 0)/3, rest:await hash(rest),
        uv:await hash(p.uvs), indices:await hash(p.indices), normal:await hash(p.sourceNormals ?? p.batch?.normals)});
    }
    for (const [key, entry] of rig.textures ?? []) {
      textures[key] = {path:entry.path, ok:entry.ok, mips:[]};
      for (const mip of entry.image?.mips ?? [])
        textures[key].mips.push([mip.width, mip.height, await hash(mip.rgba)]);
    }
    out[role] = {pieces, textures};
  }
  return out;
}


// Each source is served at the original module depth. All other modules and assets are shared with the live client.
export async function compareReferenceBindings(page, directory) {
  const {readFile} = await import('node:fs/promises'), {join} = await import('node:path');
  const {createHash} = await import('node:crypto');
  const names = ['mwFirstPerson','mwSkinTransfer','mwCharacter'], routes = [], hashes = {};
  try {
    for (const name of names) {
      let code = await readFile(join(directory,'src/formats/morrowind',name+'.js'),'utf8');
      hashes[name] = createHash('sha256').update(code).digest('hex');
      for (const dep of names) code = code.replaceAll('./'+dep+'.js','./__pg_reference_'+dep+'.js');
      const pattern = '**/src/formats/morrowind/__pg_reference_'+name+'.js';
      const serve = route => route.fulfill({contentType:'application/javascript',body:code});
      await page.route(pattern, serve); routes.push([pattern,serve]);
    }
    return {hashes, rigs:await page.evaluate(replayBindings)};
  } finally { for (const [pattern,serve] of routes) await page.unroute(pattern,serve); }
}

export async function replayBindings() {
  const samples = window.__pgCharacterWork.samples;
  const modules = await Promise.all([
    import('/src/formats/morrowind/__pg_reference_mwFirstPerson.js'),
    import('/src/formats/morrowind/mwFirstPerson.js'),
  ]);
  const {parseNif} = await import('/src/formats/morrowind/mwNifFile.js');
  const results = {};
  try {
    for (const role of ['local-player','npc']) {
      const sample = samples.get(role);
      if (!sample) throw Error('No real equipped assembly in '+role);
      const outputs = [];
      for (const {assembleFirstPersonArm} of modules) {
        // Use a private NIF parse cache and cloned descriptors/geometry for each build.
        // Discard build outputs before returning to play.
        const parsed = new WeakMap(), opts = structuredClone(sample.options);
        opts.parseNif = bytes => {
          if (!parsed.has(bytes)) parsed.set(bytes,parseNif(bytes));
          return parsed.get(bytes);
        };
        const out = await assembleFirstPersonArm(opts);
        if (!out.ok || !out.pieces.length) throw Error('Assembly unavailable for '+role);
        outputs.push(out);
      }
      const [a,b] = outputs;
      const seen = new WeakMap(), differences = [], coverage = {bytes:0, scalarValues:0, typedArrays:0};
      function equal(x,y,path) {
        if (differences.length >= 8) return;
        if (x == null || y == null || typeof x !== 'object' || typeof y !== 'object') {
          coverage.scalarValues++;
          if (!Object.is(x,y)) differences.push(path);
          return;
        }
        let peers=seen.get(x);
        if (peers?.has(y)) return;
        if (!peers) seen.set(x, peers=new WeakSet());
        peers.add(y);
        if (x.constructor!==y.constructor) { differences.push(path+'.type'); return; }
        if (ArrayBuffer.isView(x)) {
          coverage.typedArrays++; coverage.bytes+=x.byteLength;
          if(x.byteLength!==y.byteLength){differences.push(path+'.length');return;}
          const left=new Uint8Array(x.buffer,x.byteOffset,x.byteLength),right=new Uint8Array(y.buffer,y.byteOffset,y.byteLength);
          for(let i=0;i<left.length;i++) if(left[i]!==right[i]) {differences.push(path+'@byte'+i); break;}
          return;
        }
        if (x instanceof Map || x instanceof Set) {equal([...x],[...y],path);return;}
        if (Array.isArray(x)) {
          if (x.length!==y.length){differences.push(path+'.length');return;}
          for(let i=0;i<x.length;i++) equal(x[i],y[i],path+'['+i+']');
          return;
        }
        const xk=Object.keys(x);
        if(xk.length!==Object.keys(y).length){differences.push(path+'.keys');return;}
        for(const k of xk) if(Object.hasOwn(y,k)) equal(x[k],y[k],path+'.'+k); else differences.push(path+'.'+k);
      }
      const semantics = p => ({ slot:p.slot, model:p.model, bone:p.bone, source:p.source, normal:p.sourceNormals,
        attach:p.attachRef, offset:p.boneOffset, kind:p.kind, mirrored:p.mirrored, material:p.material,
        positions:p.positions, normals:p.normals, indices:p.indices, uvs:p.uvs, colors:p.colors,
        batch:p.batch && {positions:p.batch.positions,normals:p.batch.normals,skin:p.batch.skin,material:p.batch.material},
        bodySection:p.bodySection, hang:p.hang, preClip:p.preClip, cloth:p.cloth });
      equal(a.pieces.map(semantics),b.pieces.map(semantics),'pieces');
      for (const k of ['bounds','effects','notes','injected','mats']) equal(a[k],b[k],k);
      results[role] = { owner:sample.owner, inputParts:sample.options.parts.length, weapon:sample.options.parts.some(p=>p.slot==='weapon'),
        pieces:a.pieces.length, vertices:a.pieces.reduce((s,p)=>s+p.positions.length/3,0), fitted:a.pieces.filter(p=>p.batch?.skin).length,
        effects:a.effects.length, coverage, differences };
    }
  } finally { samples.clear(); }
  return results;
}
