import { execFileSync } from 'node:child_process';

import { launcherIndex } from './launcherIndex.mjs';

const repository = 'principialnostb/daggerfall-js-source';
const branch = '04.12-build';
const endpoint = 'repos/' + repository;
const path = endpoint + '/contents/test-channel/04.12-releases.json';
const api = (args, input) => JSON.parse(execFileSync('gh', ['api', ...args], { encoding: 'utf8', input, maxBuffer: 16 * 1024 * 1024 }));
const current = api([path + '?ref=' + branch]);
const saved = JSON.parse(Buffer.from(current.content, 'base64').toString('utf8'));
const releases = launcherIndex([...saved, ...api([endpoint + '/releases?per_page=100'])]);
const expected = 'dfo-0412-v' + process.env.VERSION;
if (!releases.some(r => r.tag_name === expected && r.assets.some(a => a.name === 'DFO-Online-game.json.gz')
    && r.assets.some(a => a.name === 'DFO-Online-game.pack.1'))) throw new Error('Published game assets missing for ' + expected);
const content = Buffer.from(JSON.stringify(releases) + '\n').toString('base64');
api(['--method', 'PUT', path, '--input', '-'], JSON.stringify({
  message: 'Update public 04.12 launcher index', branch, sha: current.sha, content,
}));
