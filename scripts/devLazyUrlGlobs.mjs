// During development Vite can emit glob keys without loading one URL module per asset.
// This plugin rewrites eager URL globs before Vite expands them. Appending the helper import keeps source line numbers.

const EAGER_URL_GLOB = /import\.meta\.glob\(\s*(\[[^\]]*\]|'[^']*'|"[^"]*")\s*,\s*\{\s*eager:\s*true,\s*query:\s*'\?url',\s*import:\s*'default',?\s*\}\s*\)/g;

/** The rewrite, pure: `code` of the module at `modulePath` (its path from the root), or null when it has no such glob. */
export function rewriteEagerUrlGlobs(code, modulePath) {
  if (!code.includes('import.meta.glob')) return null;
  let n = 0;
  const lines = (s) => s.split('\n').length - 1;
  const out = code.replace(EAGER_URL_GLOB, (match, patterns) => {
    n++;
    const keys = `__devGlobUrls(Object.keys(import.meta.glob(${patterns})), ${JSON.stringify(modulePath)})`;
    return keys + '\n'.repeat(Math.max(0, lines(match) - lines(keys)));   // the lines the options held, kept
  });
  if (!n) return null;
  return `${out}\nimport { devGlobUrls as __devGlobUrls } from '/src/systems/devGlobUrls.js';\n`;
}

/** The Vite plugin. */
export function devLazyUrlGlobs() {
  let root = '';
  return {
    name: 'dev-lazy-url-globs',
    apply: 'serve',
    enforce: 'pre',
    configResolved(config) { root = config.root.replace(/\\/g, '/'); },
    transform(code, id) {
      const file = id.split('?')[0].replace(/\\/g, '/');
      if (!file.startsWith(`${root}/src/`) || !/\.m?js$/.test(file)) return null;
      const out = rewriteEagerUrlGlobs(code, file.slice(root.length));
      return out === null ? null : { code: out, map: null };
    },
  };
}
