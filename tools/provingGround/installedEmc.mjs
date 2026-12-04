import { Readable } from 'node:stream';
import { createHash } from 'node:crypto';
import emc from '../../app/lib/emcReleasePack.cjs';

const endpoint = '/__installed_emc';
const desktopFeature = 'globalThis.daggerShell?.testEmc';
const gameManifest = 'dagger://game/test-emc';
const emcConsumers = ['/src/testBuildEntry.js', '/src/main.js', '/src/systems/enhancedModResources.js', '/src/systems/testBuildPaperdoll.js'];

// Model only the desktop preload's EMC capability. In particular the entry must await the
// manifest before importing main, whose dependency graph constructs the body URL tables.
export function installedEmcModule(source, id) {
  const path = id.split('?')[0].replaceAll('\\', '/');
  if (!emcConsumers.some(name => path.endsWith(name))) return null;
  if (!source.includes(desktopFeature)) throw Error('Desktop EMC feature gate missing in ' + path);
  if (path.endsWith('/enhancedModResources.js') && !source.includes(gameManifest)) throw Error('Missing desktop EMC manifest URL');
  return source.replaceAll(desktopFeature, 'true').replaceAll(gameManifest, endpoint);
}

// Serve the installed pack offsets and compression formats through the shell's own reader.
export function installedEmc(directory) {
  if (typeof directory !== 'string') throw Error('--emc-directory requires a path');
  const pack = emc.emcStore(directory, null, { requireFaces: true });
  if (!pack.ready()) throw Error('Both the base and face EMC packs must be installed');
  const served = new Map();
  return {
    stats: () => ({ distinctFilesServed: served.size, filesServed: [...served.keys()].sort(), fingerprints: Object.fromEntries(served) }),
    plugin: {
      name: 'performance-installed-emc',
      enforce: 'pre',
      configureServer(server) {
        server.middlewares.use(endpoint, (req, res, next) => {
          try {
            const names = new URL(req.url, 'http://localhost').pathname.split('/').filter(Boolean).map(decodeURIComponent);
            const response = pack.serve(['test-emc', ...names]);
            res.writeHead(response.status, Object.fromEntries(response.headers));
            if (!response.body) return res.end();
            const body = Readable.fromWeb(response.body);
            const path = names.join('/');
            if (response.ok && path && !served.has(path)) {
              // Hash the decompressed bytes already heading to the game. An interrupted response is not evidence.
              const digest = createHash('sha256');
              body.on('data', chunk => digest.update(chunk));
              res.once('finish', () => served.set(path, digest.digest('hex')));
            }
            res.once('close', () => body.destroy());
            body.on('error', error => res.destroy(error)).pipe(res);
          } catch (error) { next(error); }
        });
      },
      transform: installedEmcModule,
    },
  };
}
