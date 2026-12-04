import { readFile } from 'node:fs/promises';

// Attribute sampled time to leaf frames. The first delta also includes profiler
// startup and cannot be attributed to a preceding sample.
for (const path of process.argv.slice(2)) {
  const profile = JSON.parse(await readFile(path, 'utf8'));
  const nodes = new Map(profile.nodes.map(node => [node.id, node.callFrame]));
  const costs = new Map();
  for (let i = 1; i < profile.samples.length; i++) {
    const frame = nodes.get(profile.samples[i - 1]);
    const url = frame.url.replace(/^https?:\/\/[^/]+/, '').split('?')[0];
    const key = (frame.functionName || '(anonymous)') + ' ' + url + ':' + (frame.lineNumber + 1);
    costs.set(key, (costs.get(key) ?? 0) + profile.timeDeltas[i]);
  }
  console.log(path);
  for (const [key, us] of [...costs].sort((a, b) => b[1] - a[1]).slice(0, 20)) {
    console.log((us / 1000).toFixed(1).padStart(8), 'ms', key);
  }
}
