// The dev server serves each asset URL at its project path. Resolve Vite's glob keys relative to the importing module
// so boot can build the URL table without fetching the individual URL modules.

/** `{ globKey: url }` from Vite's glob keys (`'../../vendor/x/y.png'`) resolved against `modulePath`, the importing
 *  module's path from the project root (`/src/player/x.js`) - the dev server's own answer for each `?url`. */
export function devGlobUrls(keys, modulePath) {
  const base = new URL(modulePath, 'http://dev.invalid');
  const out = {};
  // A running dev server can still serve modules rewritten by the previous plugin.
  const paths = Array.isArray(keys) ? keys : Object.keys(keys ?? {});
  for (const key of paths) out[key] = decodeURI(new URL(key, base).pathname);
  return out;
}
