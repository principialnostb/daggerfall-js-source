import { lstatSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';

const nativeRequire = createRequire(import.meta.url);
const largeDirectories = ['src', 'public', 'Mods', 'vendor', 'tools', 'test', 'app', 'locales', 'ARENA2'];
const compatibleIgnores = new Set(['**/.proving-ground/**', '**/.claude/worktrees/**', '**/.dream-*/**', '**/scratch/**', '**/scratch/release-*/**']);
const defaults = ['**/.git/**', '**/node_modules/**', '**/test-results/**'];
const normalize = path => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path);
const inside = (path, root) => path.startsWith(root + sep);

function ignoredDirectories(rules) {
  const alternatives = rules.map(rule => rule.slice(3, -3).split('*')
    .map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('[^/]*'));
  return new RegExp('(?:^|/)(?:' + alternatives.join('|') + ')(?:/|$)');
}

// Read directory entries, without a stat or watch handle per file. Windows reports a moved
// directory once; its old children must still be removed from Vite's public-file and glob indexes.
function directoryEvents(root, ignored, emit) {
  const children = new Map();
  function add(path, info, notify) {
    if (ignored.test(relative(root, path).split(sep).join('/'))) return;
    if (info.isSymbolicLink()) throw new Error('nested symbolic link: ' + path);
    children.get(dirname(path))?.add(basename(path));
    if (info.isDirectory()) {
      if (notify) notify('addDir', path);
      children.set(path, new Set());
      for (const item of readdirSync(path, { withFileTypes: true })) add(join(path, item.name), item, notify);
    } else if (notify) notify('add', path);
  }
  function remove(path, notify) {
    const entries = children.get(path);
    if (entries) {
      for (const item of entries) remove(join(path, item), notify);
      children.delete(path);
    }
    children.get(dirname(path))?.delete(basename(path));
    notify(entries ? 'unlinkDir' : 'unlink', path);
  }
  add(root, statSync(root), null);
  return events => {
    const sent = new Set();
    const notify = (type, path) => {
      const key = type + ':' + path;
      if (path === root || sent.has(key)) return;
      sent.add(key);
      emit(type, path);
    };
    // A rename may differ only in case, or replace a directory with a file of the same name.
    for (const event of events.filter(e => e.type === 'delete').sort((a,b) => a.path.length - b.path.length)) {
      if (!ignored.test(relative(root, event.path).split(sep).join('/')) && !sent.has('unlinkDir:' + event.path) && !sent.has('unlink:' + event.path)) remove(event.path, notify);
    }
    for (const event of events.filter(e => e.type !== 'delete').sort((a,b) => a.path.length - b.path.length)) {
      const path = event.path;
      if (ignored.test(relative(root, path).split(sep).join('/')) || sent.has('add:' + path) || sent.has('addDir:' + path)) continue;
      const info = lstatSync(path, { throwIfNoEntry: false });
      if (!info) continue;
      if (event.type === 'create' || info.isSymbolicLink()) add(path, info, notify);
      else if (!info.isDirectory()) notify('change', path);
    }
  };
}

export function devAssetWatch() {
  const plans = new WeakMap();
  // Vite resolves the replacement config before closing the previous server. Keep their subscriptions separate.
  const failed = globalThis[Symbol.for('dfo.devAssetWatch.failed')] ??= new Set();
  return {
    name: 'dev-asset-watch',
    apply: 'serve',
    configResolved(config) {
      const options = config.server.watch;
      if (config.isWorker || config.isPreview || config.experimental?.bundledDev || options === null ||
          (process.env.CHOKIDAR_USEPOLLING && !/^(false|0)$/i.test(process.env.CHOKIDAR_USEPOLLING)) ||
          Object.keys(options ?? {}).some(k => k !== 'ignored')) return;
      const custom = [].concat(options?.ignored ?? []);
      if (custom.some(rule => !compatibleIgnores.has(rule))) return;
      let subscribe;
      try { ({ subscribe } = nativeRequire('@parcel/watcher')); } catch { return; }
      const scopes = new Map();
      const outputs = [].concat(config.build.rolldownOptions?.output ?? []).filter(o => o?.dir).map(o => resolve(config.root,o.dir));
      const excluded = [config.cacheDir, resolve(config.root, config.build.outDir), ...outputs].map(normalize);
      for (const name of largeDirectories) {
        const root = resolve(config.root, name), key = normalize(root);
        if (failed.has(key) || excluded.some(p => p === key || inside(p, key))) continue;
        try {
          const info = statSync(root, { bigint: true, throwIfNoEntry: false });
          if (!info?.isDirectory()) continue;
          const real = realpathSync.native(root);
          scopes.set(key, { root, real, key, realKey: normalize(real), ino: info.ino, dev: info.dev });
        } catch { /* A missing or unreadable mount is left to the project's usual watcher. */ }
      }
      if (!scopes.size) return;
      config.server.watch = { ...options, ignored: [...custom, path => {
        const key = normalize(path);
        for (const scope of scopes.values()) if (inside(key, scope.key) || inside(key, scope.realKey)) return true;
        return false;
      }] };
      plans.set(config, { scopes, subscribe, rules: [...defaults, ...custom] });
    },
    async configureServer(server) {
      const plan = plans.get(server.config);
      if (!plan) return;
      const { scopes, subscribe, rules } = plan, { watcher } = server;
      let ended = false, closing;
      const close = watcher.close.bind(watcher);
      watcher.close = () => {
        if (!closing) {
          ended = true;
          closing = Promise.all([close(), ...[...scopes.values()].map(s => s.subscription?.unsubscribe())]).then(() => {});
        }
        return closing;
      };
      const dispatch = (type, path) => {
        watcher.emit(type, path);
        watcher.emit('all', type, path);
      };
      const fallback = (scope, error) => {
        if (ended || !scopes.has(scope.key)) return;
        failed.add(scope.key);
        server.config.logger.warn('Using the standard file watcher for ' + scope.root + ': ' + error.message);
        ended = true;
        void server.restart().catch(e => server.config.logger.error(String(e)));
      };
      for (const scope of scopes.values()) {
        let consume;
        const queued = [];
        try {
          scope.subscription = await subscribe(scope.real, (err, events) => {
            if (ended) return;
            if (err) return fallback(scope, err);
            try {
              if (consume) consume(events);
              else queued.push(...events);
            } catch (error) { fallback(scope, error); }
          }, { ignore: rules.flatMap(r => [r.slice(0,-3), r]) });
          consume = directoryEvents(scope.real, ignoredDirectories(rules), (type, path) => {
            const logical = join(scope.root, relative(scope.real, path));
            dispatch(type, logical);
            if (scope.key !== scope.realKey) dispatch(type, path);
          });
          if (queued.length) consume(queued);
        } catch (error) {
          await scope.subscription?.unsubscribe();
          scopes.delete(scope.key);
          server.config.logger.warn('Using the standard file watcher for ' + scope.root + ': ' + error.message);
          if (statSync(scope.root, { throwIfNoEntry: false })?.isDirectory()) {
            watcher.add([scope.root, ...readdirSync(scope.root).map(name => join(scope.root, name))]);
          } else watcher.add(scope.root);
        }
      }
      // A top-level directory or junction replaced between two Chokidar scans can keep the same
      // name while the native subscription still points at the old target. The root is observed by Chokidar.
      watcher.on('raw', (event, name, details) => {
        if (ended || !name || (event !== 'rename' && event !== 'moved' && event !== 'deleted' && event !== 'created')) return;
        const path = resolve(details?.watchedPath ?? server.config.root, name);
        const scope = scopes.get(normalize(path));
        if (!scope) return;
        try {
          const now = statSync(scope.root, { bigint: true, throwIfNoEntry: false });
          if (now?.ino === scope.ino && now.dev === scope.dev && normalize(realpathSync.native(scope.root)) === scope.realKey) return;
        } catch { /* A replaced junction may briefly have no target. */ }
        fallback(scope, new Error('watched directory replaced'));
      });
      watcher.on('unlinkDir', path => {
        const scope = scopes.get(normalize(path));
        if (scope) fallback(scope, new Error('watched directory removed'));
      });
    },
  };
}
