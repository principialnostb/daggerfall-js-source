import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { PNG } from 'pngjs';

// The store baker already uses Pillow for WebP. This is an offline build
// dependency; in the client both buildings sample one installed GPU texture.
export function loadHelbenarAtlas(file) {
  const bundled=join(homedir(),'.cache','codex-runtimes','codex-primary-runtime','dependencies','python','python.exe');
  const python=process.env.PYTHON || (existsSync(bundled)?bundled:process.platform==='win32'?'python':'python3');
  const program='from PIL import Image; import sys; Image.open(sys.argv[1]).convert("RGB").save(sys.stdout.buffer,format="PNG",compress_level=1)';
  const result=spawnSync(python,['-c',program,file],{maxBuffer:64*1024*1024,windowsHide:true});
  if(result.status!==0)throw Error('Decoding Helbenar material atlas: '+(result.error??String(result.stderr)));
  return PNG.sync.read(result.stdout);
}
