import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isMain } from '../lib/isMain.mjs';

// Charge only the overlap with the missed frame. Keep the caller of native
// WebGL calls so two different render passes don't look like one hot site.
export function profileInterval(profile, fromUs, toUs) {
  if (!(profile.startTime <= fromUs && fromUs < toUs && toUs <= profile.endTime)) {
    throw Error('Frame lies outside the CPU profile');
  }
  const nodes = new Map(profile.nodes.map(node => [node.id, node]));
  const parents = new Map();
  for (const node of profile.nodes) for (const child of node.children ?? []) parents.set(child, node.id);
  const times = new Map();
  let stamp = profile.startTime;
  let prev = null;
  function charge(end) {
    const us = Math.min(end,toUs) - Math.max(stamp,fromUs);
    if (us <= 0 || prev === null) return;
    const stack = [];
    for (let id = prev; id != null && stack.length < 6; id = parents.get(id)) {
      const frame = nodes.get(id).callFrame;
      const name = frame.functionName || '(anonymous)';
      const source = frame.url?.split('?')[0].split('/').at(-1);
      stack.push(source ? name + '@' + source : name);
    }
    const key = stack.join(' ← ');
    times.set(key, (times.get(key) ?? 0) + us);
  }
  for (let i = 0; i < profile.samples.length; i++) {
    const end = stamp + profile.timeDeltas[i];
    charge(end);
    stamp = end;
    prev = profile.samples[i];
  }
  charge(profile.endTime);
  return [...times].sort((a,b) => b[1]-a[1]).map(([stack, us]) => ({ stack, ms:Math.round(us/100)/10 }));
}

if (isMain(import.meta.url)) {
  const file = process.argv[2];
  const report = JSON.parse(readFileSync(file,'utf8'));
  for (const [index,row] of report.rows.entries()) {
    for (const hitch of row.hitches ?? []) {
      const profile = JSON.parse(readFileSync(join(dirname(file),index+'-'+row.label+'.cpuprofile'),'utf8'));
      const end = report.navigationStartUs + (row.firstFrameMs + hitch.atMs)*1000;
      console.log(row.label, 'trial', row.trial, 'at', Math.round(hitch.atMs), 'ms, gap', Math.round(hitch.gapMs), 'ms');
      console.table(profileInterval(profile,end-hitch.gapMs*1000,end).slice(0,4));
    }
  }
}
