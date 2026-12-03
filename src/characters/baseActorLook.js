import { dressPerson, npcHint } from './wardrobe.js';

const baseLooks = new WeakMap();

/** Resolve an actor's ordinary Morrowind body and equipment once per source look. */
export function baseActorLook(look) {
  if (!look || look.creature || !look.npc) return look;
  let base = baseLooks.get(look);
  if (!base) {
    const { seed, tier, lo, hi } = look.npc;
    const items = look.outfit ? dressPerson({ gender: look.gender, seed }).items : look.fallbackItems ?? look.items;
    base = { ...look, items, npc: npcHint(seed, tier, lo, hi) };
    for (const key of ['outfit', 'flatIdentity', 'flatNude', 'npcFrame', 'cosmetic']) delete base[key];
    baseLooks.set(look, base);
  }
  return base;
}
