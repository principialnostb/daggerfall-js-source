import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { createHash } from 'node:crypto';

export async function installCampfireReference(page, directory) {
  const hashes = {};
  for (const path of ['scenes/campfireVisual.js', 'world/campfireModel.js']) {
    const bytes = await readFile(directory ? join(directory,basename(path)) : new URL('../../src/'+path,import.meta.url));
    hashes[path] = createHash('sha256').update(bytes).digest('hex');
    if (directory) await page.route('**/src/'+path+'*', route => route.fulfill({contentType:'application/javascript',body:bytes}));
  }
  return hashes;
}

// Playwright serves only these ES modules from the reference. All other game
// code, the profile, the GPU and the asset URLs stay shared across the A/B.
export async function fixtureReference(page, directory) {
  const names = ['campfireBillboards.js','worldPixelLayer.js','charPixelLayer.js'];
  const files = new Map();
  const hashes = {};
  for (const name of names) {
    const bytes = await readFile(directory ? join(directory, name) : new URL('../../src/render/' + name, import.meta.url));
    hashes[name] = createHash('sha256').update(bytes).digest('hex');
    if (directory) files.set(name, bytes);
  }
  if (directory) {
    await page.route(/\/src\/render\/(campfireBillboards|worldPixelLayer|charPixelLayer)\.js(?:\?|$)/, route => {
      const file = basename(new URL(route.request().url()).pathname);
      return route.fulfill({body:files.get(file),contentType:'application/javascript'});
    });
  }
  return hashes;
}
