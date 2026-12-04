import assert from 'node:assert/strict';
import {reportValidation} from './renderValidation.mjs';
import {distanceRouteError} from './distanceRoute.mjs';
import { readFileSync } from 'node:fs';
import { isMain } from '../lib/isMain.mjs';

function groupSamples(report) {
  assert.ok(!report.failure && !report.errors.length && !report.assetFailures.length, 'Incomplete run or failed assets');
  const samples = new Map();
  for (const row of report.rows.filter(row => row.label !== 'manual')) {
    const key = row.label + '@' + (row.heading ?? 0);
    if (!samples.has(key)) samples.set(key, []);
    samples.get(key).push(row);
  }
  for (const heading of report.headings ?? [report.heading ?? 0]) {
    for (const dress of report.loadouts ?? ['bare', 'armour']) for (const view of report.views ?? ['first', 'third']) {
      assert.equal(samples.get(dress + '-' + view + '@' + heading)?.length, report.repeats ?? 1, 'Missing samples');
    }
  }
  return samples;
}

function median(values) {
  const sorted = values.slice().sort((a,b) => a-b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid-1]+sorted[mid])/2;
}

function comparisonRow(scenario,base,candidate,maxEndGap,diagnostic,scene) {
  const rounded=n=>Number.isFinite(n)?+n.toFixed(1):null;
  const fps=rows=>median(rows.map(r=>r.fps));
  const a=fps(base),b=fps(candidate);
  const out={scenario,scene,verification:diagnostic?'diagnostic':'installed-emc sampled route',samples:base.length,
    maxEndGapM:rounded(maxEndGap),fpsBefore:rounded(a),fpsAfter:rounded(b),fpsGainPct:rounded(100*(b/a-1)),meanFrameSavedPct:rounded(100*(1-a/b))};
  for(const key of ['p50','p95','p99']) {
    const percentile=rows=>rows.every(r=>Number.isFinite(r.frameMs?.[key]))?median(rows.map(r=>r.frameMs[key])):null;
    const before=percentile(base),after=percentile(candidate);
    out[key+'Before']=rounded(before);out[key+'After']=rounded(after);
    if(key==='p95')out.p95SavedPct=before>0 && after!=null?rounded(100*(1-after/before)):null;
  }
  for(const key of ['over33','over50','over100']) {
    const count=rows=>rows.every(r=>Number.isInteger(r[key]))?rows.reduce((sum,r)=>sum+r[key],0):null;
    out[key+'Before']=count(base);out[key+'After']=count(candidate);
  }
  // A fixed route can take different wall times when live character speed changes.
  // Count hitches alongside their exposure, and retain the active population in the sample.
  for (const [suffix, rows] of [['Before', base], ['After', candidate]]) {
    const frames = rows.every(r => Number.isInteger(r.frames) && r.frames > 0)
      ? rows.reduce((total, r) => total + r.frames, 0) : null;
    out['frames' + suffix] = frames;
    out['wallMs' + suffix] = rows.every(r => Number.isFinite(r.routeTiming?.wallMs))
      ? rounded(rows.reduce((total, r) => total + r.routeTiming.wallMs, 0)) : null;
    out['over50Pct' + suffix] = frames && out['over50' + suffix] != null
      ? rounded(100 * out['over50' + suffix] / frames) : null;
    const population = rows.map(r => r.worldCoverage?.people);
    out['activePeopleRange' + suffix] = population.every(Number.isInteger)
      ? [Math.min(...population), Math.max(...population)] : null;
  }
  return out;
}

export function comparePerformance(before, after, {diagnostic=false}={}) {
  assert.equal(before.routeClock ?? 'wall', after.routeClock ?? 'wall', 'Different route clocks');
  assert.equal(before.routeMetres ?? null, after.routeMetres ?? null, 'Different route distances');
  if(!diagnostic){
    for(const input of [before,after]){
      const check=reportValidation(input);
      assert.equal(check.status,'verified','Unverified EMC report: '+check.reasons.join(', '));
    }
    assert.equal(before.provenance.arena2.editionSha256,after.provenance.arena2.editionSha256,'Different ARENA2 editions');
    assert.equal(before.provenance.morrowind.editionSha256,after.provenance.morrowind.editionSha256,'Different Morrowind core archive editions');
    assert.deepEqual(before.requiredPaths,after.requiredPaths,'Different required render paths');
    assert.deepEqual(before.renderSettings,after.renderSettings,'Different effective render settings');
    const identity=r=>r.provenance.emc.packs.map(({file,indexSha256,size})=>[file,indexSha256,size]).sort();
    assert.deepEqual(identity(before),identity(after),'Different installed EMC packages');
    const original=before.installedPack.fingerprints, changed=after.installedPack.fingerprints;
    for(const path of before.installedPack.filesServed)if(Object.hasOwn(changed,path)) {
      assert.equal(changed[path],original[path],'Different delivered EMC bytes: '+path);
    }
    const bodies=r=>{const s=r.equippedBodyAfterRoute.betterBodiesSource;return [s.variant,s.modelBytes.sha256,s.skinBytes.sha256];};
    assert.deepEqual(bodies(before),bodies(after),'Different Better Bodies model or DDS');
    assert.equal(before.requestedWeapon,after.requestedWeapon,'Different requested weapon');
  }
  const route=r=>{const u=new URL(r.url);if(['localhost','127.0.0.1'].includes(u.hostname))u.port='';return u.href;};
  if(before.url||after.url)assert.equal(route(before),route(after),'Different route URL');
  assert.equal(before.turn ?? 0, after.turn ?? 0, 'Different turn angle');
  assert.equal(before.turnCycle ?? 0, after.turnCycle ?? 0, 'Different turn cadence');
  assert.equal(!!before.noVsync, !!after.noVsync, 'Different browser refresh limit');
  for (const key of ['scene','desktopMedium','profile','emc','landViewDistance','walking','seconds','angle','cpuProfiling']) {
    assert.deepEqual(after[key], before[key], 'Different ' + key);
  }
  assert.equal(!!after.settled, !!before.settled, 'Different warm-up');
  assert.equal(!!after.sustain, !!before.sustain, 'Different player sustain setting');
  if(before.coldSave || after.coldSave){
    assert.ok(before.coldSave && after.coldSave,'Different cold/warm route');
    assert.deepEqual(before.views,after.views,'Different cold camera');
    assert.deepEqual(before.routeStart,after.routeStart,'Different cold route origin');
    if(!diagnostic)assert.ok(/^[a-f0-9]{64}$/.test(before.coldSaveSha256),'Missing cold save identity');
    assert.equal(before.coldSaveSha256,after.coldSaveSha256,'Different cold save');
    assert.equal(before.gpu,after.gpu,'Different cold GPU');
    assert.deepEqual(before.rows.map(r=>[r.start,r.end]),after.rows.map(r=>[r.start,r.end]),'Different cold windows');
    const pos=before.final?.pos,other=after.final?.pos;
    const gap=Array.isArray(pos)&&Array.isArray(other)?Math.hypot(...pos.map((v,i)=>v-other[i])):null;
    if(!diagnostic){
      assert.ok(Array.isArray(before.routeStart) && gap!==null && Number.isFinite(gap),'Missing cold route endpoint');
      const distance=Math.hypot(...pos.map((v,i)=>v-before.routeStart[i]));
      assert.ok(gap<Math.max(.25,distance*.05),'Different cold route endpoint');
    }
    return before.rows.map((r,i)=>comparisonRow('cold-'+before.firstView+' '+r.start+'–'+r.end+'s',[r],[after.rows[i]],gap,diagnostic,before.scene));
  }
  const original = groupSamples(before), changed = groupSamples(after);
  assert.deepEqual(new Set(changed.keys()), new Set(original.keys()), 'Different scenarios');
  const results = [];
  for (const [scenario, base] of original) {
    const candidate = changed.get(scenario);
    assert.equal(base.length, candidate.length, 'Different sample counts');
    let maxEndGap = 0;
    for (let i = 0; i < base.length; i++) {
      if (before.routeClock === 'distance') {
        const mismatch = distanceRouteError(candidate[i], after.routeMetres, base[i]);
        assert.ok(!mismatch, scenario + ': ' + mismatch);
      }
      for (const edge of ['start','end']) {
        const a = base[i][edge], b = candidate[i][edge];
        for (const key of ['pixel','mode','view','identity','orbit','skin','worn','skeleton','clips','hands','body']) {
          assert.deepEqual(b[key], a[key], scenario + ': different ' + key);
        }
        for (const key of ['gpu','world','canvas','scale','dpr','retro']) {
          assert.deepEqual(b.stats[key], a.stats[key], scenario + ': different ' + key);
        }
        if(!diagnostic){
          assert.ok(a.cameraForward?.length===3 && b.cameraForward?.length===3,scenario+': missing camera direction');
          assert.deepEqual(a.weapon,b.weapon,scenario+': different weapon');
          assert.deepEqual(a.sheathed,b.sheathed,scenario+': different weapon state');
        }
        if (a.cameraForward && b.cameraForward) {
          assert.ok(a.cameraForward.every((v,j)=>Math.abs(v-b.cameraForward[j]) < .02), scenario + ': different direction');
        }
        const gap = Math.hypot(...a.pos.map((v,j)=>v-b.pos[j]));
        if (edge === 'start') assert.ok(gap < .25, scenario + ': different origin');
        else {
          maxEndGap = Math.max(maxEndGap, gap);
          const origin=base[i].start.pos;
          const distance=Math.hypot(...a.pos.map((v,j)=>v-origin[j]));
          if(!diagnostic)assert.ok(gap<Math.max(.25,distance*.05),scenario+': different route endpoint');
        }
      }
    }
    results.push(comparisonRow(scenario,base,candidate,maxEndGap,diagnostic,before.scene));
  }
  return results;
}

if (isMain(import.meta.url)) {
  const args=process.argv.slice(2);
  const diagnostic=args.includes('--diagnostic');
  const [before,after]=args.filter(arg=>arg!=='--diagnostic');
  if (!before || !after) throw Error('Pass the two report.json files: before, then after');
  console.table(comparePerformance(...[before,after].map(file => JSON.parse(readFileSync(file,'utf8'))),{diagnostic}));
}
