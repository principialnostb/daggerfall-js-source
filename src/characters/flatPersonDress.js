// @ts-check
import { flatId } from '../formats/flatsFile.js';
import { isGuardFlat } from '../world/npcFlatArchives.js';
import { drawnFlat, isNudeFlat, showNudity } from './nudeFlats.js';
import { flatNudeBodyOf } from './flatNudePose.js';
import { cityWatchUniform } from './folkBodies.js';
import { isChildNPCTexture } from './staticNpc.js';
import { dressFlatPerson, FLAT_WARDROBE, npcHint } from './wardrobe.js';

/**
 * The born record still supplies identity. A scene can supply the pair it
 * has already selected for the billboard, including indoor visual swaps.
 * @param {{role: string, gender: string, seed: number, caption: string, archive: number, record: number}} person
 * @param {number} [drawArchive]
 * @param {number} [drawRecord]
 */
export function flatPersonDress(person, drawArchive, drawRecord) {
  const { archive, record, gender } = person;
  const [a, r] = Number.isInteger(drawArchive) && Number.isInteger(drawRecord)
    ? [drawArchive, drawRecord]
    : isNudeFlat(archive, record) ? drawnFlat(archive, record) : [archive, record];
  if (isChildNPCTexture(a, r)) return null;
  if (isGuardFlat(a, r)) {
    return { items: cityWatchUniform(), npc: npcHint(person.seed, 1), guard: true };
  }
  const dress = dressFlatPerson(person);
  if (isNudeFlat(a, r)) {
    const body = a === 184 && gender === 'female' ? flatNudeBodyOf(r) : null;
    if (!body || !showNudity()) return dress;
    return { ...dress, items: [], fallbackItems: dress.items, flatNude: true, flatIdentity: r,
      npc: { ...dress.npc, hairColor: body.hairColor } };
  }
  const wardrobeId = flatId(a, r);
  const appearance = FLAT_WARDROBE.get(wardrobeId);
  if (!appearance || gender !== (appearance.gender ?? 'female')) return dress;
  const group = gender === 'female' ? 'WomensClothing' : 'MensClothing';
  const items = appearance.clothes.map(([equipSlot, templateIndex, dye]) => ({
    equipSlot, templateIndex, group, dye,
  }));
  return { ...dress, items, npc: { ...dress.npc, cut: appearance.cut, flatWardrobe: wardrobeId } };
}
