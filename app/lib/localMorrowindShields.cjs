const fs = require('node:fs');
const path = require('node:path');

// Optional owner-provided shields in an explicitly selected profile use the same read-only
// protocol as loose Morrowind files. The selected data folder wins filename collisions.
function addProfileShields(files, directory) {
  for (const [folder, pattern] of [['meshes', /^shield_sky_[a-z0-9_]+\.nif$/i],
    ['textures', /^shield_sky_[a-z0-9_]+\.dds$/i], ['looks', /^shield_sky_[a-z0-9_]+\.png$/i]]) {
    const base = path.join(directory, folder);
    let entries;
    try { entries = fs.readdirSync(base, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (!entry.isFile() || !pattern.test(entry.name)) continue;
      const key = folder + '/' + entry.name.toLowerCase();
      if (!files.has(key)) files.set(key, path.join(base, entry.name));
    }
  }
}
module.exports = { addProfileShields };
