// Display identity can differ from the item's original gender. Use matching art
// on that body's sheet; never move an item's gameplay template or dye.
import { clothingKind } from './clothingKinds.js';
export function clothingDisplayLook(template, gender, templates, variant = 0) {
  const sheet = gender === 'female' ? 235 : gender === 'male' ? 239 : null;
  if (!sheet || ![235, 239].includes(template?.playerTextureArchive) || template.playerTextureArchive === sheet) return { template, variant };
  const kind = clothingKind(template, variant);
  const matches = kind ? templates.filter(t => t.playerTextureArchive === sheet) : [];
  const named = matches.filter(t => t.name === template.name && clothingKind(t) === kind);
  const display = named.find(t => t.playerTextureRecord === template.playerTextureRecord) ?? named[0]
    ?? matches.find(t => clothingKind(t) === kind);
  if (display) {
    const style = Math.max(0, Math.min(variant, (display.variants || 1) - 1));
    return { template: display, variant: clothingKind(display, style) === kind ? style : 0 };
  }
  for (const candidate of matches) {
    for (let style = 1; style < candidate.variants; style++) {
      if (clothingKind(candidate, style) === kind) return { template: candidate, variant: style };
    }
  }
  return { template, variant };
}

export const clothingDisplayTemplate = (template, gender, templates, variant = 0) =>
  clothingDisplayLook(template, gender, templates, variant).template;
