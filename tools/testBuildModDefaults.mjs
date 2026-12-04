// The 13.11 package selects the named EMC texture packs. The working branch can already
// have that setting. Count declarations separately so a missing or duplicate key fails the build.
const textureKeys = [
  'IntelligentTextures', 'VurtsBetterClothes', 'BetterClothesRetextured', 'BetterMorrowindArmor',
  'CompleteArmorJoints', 'WestlysFineClothiers', 'WestlysFacesRefurbished',
];
const values = new Map(textureKeys.flatMap(key => [
  [key, ['false', 'true']], [key + 'Source', ['1', '2']],
]));

export function applyMediumTextureDefaults(source) {
  const seen = new Set();
  const declarations = /^([ \t]*)(\w+): Object\.freeze\(\{(\r?\n[ \t]+default: ([^,\r\n]+),)?/gm;
  const result = source.replace(declarations, (declaration, indent, key, line, value) => {
    const accepted = values.get(key);
    if (!accepted) return declaration;
    if (seen.has(key)) throw new Error('Duplicate build default: ' + key);
    seen.add(key);
    if (!accepted.includes(value)) throw new Error('Unexpected build default for ' + key + ': ' + (value ?? 'missing'));
    if (value === accepted[1]) return declaration;
    return declaration.slice(0, -(value.length + 1)) + accepted[1] + ',';
  });
  for (const key of values.keys()) if (!seen.has(key)) throw new Error('Build default missing: ' + key);
  return result;
}
