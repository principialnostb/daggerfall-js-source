// The desktop's bundled Python has Pillow for reference and silhouette comparisons.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const bundled = join(homedir(), '.cache', 'codex-runtimes', 'codex-primary-runtime',
    'dependencies', 'python', process.platform === 'win32' ? 'python.exe' : 'bin/python3');
const python = process.env.DFO_ARTIST_PYTHON || (existsSync(bundled) ? bundled : 'python');
const server = fileURLToPath(new URL('server.py', import.meta.url));
const child = spawn(python, ['-u', server], { stdio: 'inherit', windowsHide: true });
child.on('error', (error) => {
    console.error(error.message);
    process.exitCode = 1;
});
child.on('exit', (code) => { process.exitCode = code ?? 1; });
