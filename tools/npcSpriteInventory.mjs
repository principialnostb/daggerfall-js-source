// Inventory the actor art on disk, including unlabelled records and frames.
// ARENA2_PATH=... node tools/npcSpriteInventory.mjs [output.json]
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { VANILLA_ENEMY_BASICS } from '../src/characters/enemy/enemyBasics.js';
import { GUARD_TEXTURE, PERSON_TEXTURES } from '../src/characters/mobile/mobilePerson.js';
import { MOBILE_TYPES } from '../src/characters/mobile/mobileTypes.js';
import { drawnFlat, NUDE_FLAT_STAND_INS } from '../src/characters/nudeFlats.js';
import { townsfolkOutfitOf } from '../src/characters/ownModels/ownClothingModels.js';
import { isChildNPCTexture } from '../src/characters/staticNpc.js';
import { FlatsFile, flatCensored, flatGender } from '../src/formats/flatsFile.js';
import { TextureFile } from '../src/formats/textureFile.js';
import { NPC_FLAT_ARCHIVES } from '../src/world/npcFlatArchives.js';

const root = process.env.ARENA2_PATH;
if (!root) throw new Error('Set ARENA2_PATH to the installed classic game data.');
const files = new Map(readdirSync(root).flatMap(name => {
  const id = /^TEXTURE\.(\d+)$/i.exec(name);
  return id ? [[Number(id[1]), name]] : [];
}));
const flats = new FlatsFile().load(readFileSync(join(root, 'FLATS.CFG')));
const kinds = new Map();
const add = (archive, type, details = {}) => {
  if (!kinds.has(archive)) kinds.set(archive, []);
  kinds.get(archive).push({ type, ...details });
};

for (const [race, sexes] of Object.entries(PERSON_TEXTURES)) {
  for (const [sex, archives] of Object.entries(sexes)) {
    for (const archive of archives) {
      add(archive, 'walker', { race, sex, outfit: townsfolkOutfitOf(archive)?.id ?? null });
    }
  }
}
add(GUARD_TEXTURE, 'watch');
for (const archive of NPC_FLAT_ARCHIVES) add(archive, 'staticNpc');
for (const { archive } of flats.flats.values()) {
  if (!kinds.get(archive)?.some(kind => kind.type === 'staticNpc' || kind.type === 'flatConfig')) add(archive, 'flatConfig');
}
for (const archive of files.keys()) {
  if (Array.from({ length: 128 }, (_, record) => record).some(record => isChildNPCTexture(archive, record))) {
    add(archive, 'childRecords');
  }
}
const mobileNames = new Map(Object.entries(MOBILE_TYPES).map(([name, id]) => [String(id), name]));
for (const [id, enemy] of Object.entries(VANILLA_ENEMY_BASICS)) {
  const mobile = mobileNames.get(id) ?? id;
  for (const [sex, archive] of [['male', enemy.maleTexture], ['female', enemy.femaleTexture]]) {
    if (archive > 0) add(archive, 'combatMobile', { mobile, sex, affinity: enemy.affinity });
  }
  const { archive, record } = enemy.corpseTexture ?? {};
  if (archive > 0) add(archive, 'corpse', { mobile, record });
}

for (const id of Object.keys(NUDE_FLAT_STAND_INS)) {
  const [archive, record] = id.split('_').map(Number);
  add(archive, 'nudityRule', { record });
  const [replacementArchive, replacementRecord] = drawnFlat(archive, record, false);
  add(replacementArchive, 'clothedStandIn', { record: replacementRecord, original: [archive, record] });
}

const archives = [...kinds.entries()].sort(([a], [b]) => a - b).map(([archive, uses]) => {
  const file = files.get(archive);
  if (!file) return { archive, uses, missing: true, records: [] };
  const texture = new TextureFile();
  if (!texture.load(readFileSync(join(root, file)), file)) throw new Error(`Cannot read ${file}`);
  const records = Array.from({ length: texture.recordCount }, (_, record) => {
    const flat = flats.getFlatData(archive, record);
    const [a, r] = drawnFlat(archive, record, false);
    return {
      record, frames: texture.getFrameCount(record),
      caption: flat?.caption ?? null, sex: flatGender(flat?.gender),
      child: isChildNPCTexture(archive, record), classicHidden: flatCensored(flat?.gender),
      clothedStandIn: a === archive && r === record ? null : [a, r],
      namedUses: uses.filter(use => use.record === record).map(use => use.type),
    };
  });
  return { archive, uses, records };
});

const report = JSON.stringify({ archives }, null, 2) + '\n';
if (process.argv[2]) writeFileSync(process.argv[2], report);
else process.stdout.write(report);
