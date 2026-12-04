import { MW_BODY_PARTS, isFirstPersonId } from './mwEsmFile.js';

/** Windows-1252 is the ENGLISH release's default, not a property of the
 *  format - engine.cpp:373 seeds it and :1106 can change it, because
 *  localised releases ship other code pages (Part V). This decoder is
 *  therefore named for what it assumes. The five bytes Windows-1252 maps
 *  differently from Latin-1 in the 0x80-0x9F range are the ones a bone
 *  name would never use, so Latin-1 is the honest cheap approximation and
 *  is labelled as such rather than called a decode. */
export function latin1(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return s;
}

/** Rule: TES3 records are name[4] + uint32 size + 8 bytes of header/flags,
 *  then `size` bytes of subrecords, each name[4] + uint32 size + data.
 *  Unlike NIF every record carries its size, so an unknown type is
 *  skippable by design - which is why this walk cannot desynchronise. */
export function walkEsm(bytes, { limit = Infinity, types = null } = {}) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = [];
  let p = 0;
  while (p + 16 <= bytes.length && out.length < limit) {
    const size = dv.getUint32(p + 4, true);
    const body = p + 16;
    if (body + size > bytes.length) break;   // truncated tail, not a throw
    const type = types ? types.get(dv.getUint32(p, true)) : String.fromCharCode(bytes[p], bytes[p + 1], bytes[p + 2], bytes[p + 3]);
    if (type !== undefined) out.push({ type, start: body, size });
    p = body + size;
  }
  return out;
}

export function subrecords(bytes, rec) {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = [];
  let p = rec.start;
  const end = rec.start + rec.size;
  while (p + 8 <= end) {
    const name = String.fromCharCode(bytes[p], bytes[p + 1], bytes[p + 2], bytes[p + 3]);
    const len = dv.getUint32(p + 4, true);
    if (p + 8 + len > end) break;
    out.push({ name, start: p + 8, len });
    p = p + 8 + len;
  }
  return out;
}

const zstr = (bytes, s, n) => {
  let e = s;
  while (e < s + n && bytes[e] !== 0) e++;
  return latin1(bytes.subarray(s, e));
};

// MW-LOAD: every record reader below is ONE record off the walk, so the
// per-kind extractors and extractArmRecords (one pass, every kind)
// cannot disagree - they call the same function on the same bytes.
function readBodyPart(bytes, rec) {
  const e = { id: '', model: '', race: '', part: -1, female: false, playable: true, skin: false, vampire: false };
  for (const sub of subrecords(bytes, rec)) {
    if (sub.name === 'NAME') e.id = zstr(bytes, sub.start, sub.len);
    else if (sub.name === 'MODL') e.model = zstr(bytes, sub.start, sub.len).replace(/\\/g, '/').toLowerCase();
    else if (sub.name === 'FNAM') e.race = zstr(bytes, sub.start, sub.len).toLowerCase();
    else if (sub.name === 'BYDT' && sub.len >= 4) {
      e.part = bytes[sub.start];
      e.vampire = bytes[sub.start + 1] !== 0;   // MWNPC14: BYDT's second byte, the vampire flag (getVampireHead reads it)
      const flags = bytes[sub.start + 2];
      e.female = (flags & 1) !== 0;            // BPF_Female = 1
      e.playable = (flags & 2) === 0;          // BPF_NotPlayable = 2
      e.skin = bytes[sub.start + 3] === 0;     // MT_Skin = 0
      e.bodyKind = bytes[sub.start + 3];       // IG3: the raw MeshType - getShieldMesh gates on MT_Armor (2)
    }
  }
  e.slot = MW_BODY_PARTS[e.part] ?? `#${e.part}`;
  e.firstPerson = isFirstPersonId(e.id);
  return e;
}

export function bodyParts(bytes) {
  const out = [];
  for (const rec of walkEsm(bytes)) {
    if (rec.type === 'BODY') out.push(readBodyPart(bytes, rec));
  }
  return out;
}

/** MW-D32: the RACE records the build needs - the beast flag decides
 *  the skeleton column (getActorSkeleton) and the height/weight pairs
 *  scale the rig (npc.cpp's race scaling). RADT is 140 bytes
 *  (loadrace.hpp:50-70): 7 skill pairs (56) + 8x2 attributes (64), then
 *  maleHeight/femaleHeight/maleWeight/femaleWeight floats at 120..135
 *  and the flags int32 at 136 (Playable 0x1, Beast 0x2). */
function readRace(bytes, rec) {
  const e = { id: '', beast: false, playable: false, height: [1, 1], weight: [1, 1], radt: false };
  for (const sub of subrecords(bytes, rec)) {
    if (sub.name === 'NAME') e.id = zstr(bytes, sub.start, sub.len).toLowerCase();
    else if (sub.name === 'RADT' && sub.len >= 140) {
      e.radt = true;
      const dv = new DataView(bytes.buffer, bytes.byteOffset + sub.start, 140);
      e.height = [dv.getFloat32(120, true), dv.getFloat32(124, true)];
      e.weight = [dv.getFloat32(128, true), dv.getFloat32(132, true)];
      const flags = dv.getInt32(136, true);
      e.playable = (flags & 1) !== 0;
      e.beast = (flags & 2) !== 0;
    }
  }
  return e.id ? e : null;
}

export function raceRecords(bytes) {
  const out = new Map();
  for (const rec of walkEsm(bytes)) {
    if (rec.type !== 'RACE') continue;
    const e = readRace(bytes, rec);
    if (e) out.set(e.id, e);
  }
  return out;
}

/**
 * MW-D9: THE WEAPON RECORDS.
 *
 * ESM::Weapon::Type, read off components/esm3/loadweap.hpp - explicit
 * values, every one of them, including the four NEGATIVE pseudo-types
 * that are not items at all. The reverted arc had FOUR weapon classes
 * where the reference has fourteen, so every one-hander was forced onto
 * one group; the whole table is here so that cannot recur by omission.
 */
export const MW_WEAPON_TYPE = Object.freeze({
  PickProbe: -4,
  HandToHand: -3,
  Spell: -2,
  None: -1,
  ShortBladeOneHand: 0,
  LongBladeOneHand: 1,
  LongBladeTwoHand: 2,
  BluntOneHand: 3,
  BluntTwoClose: 4,
  BluntTwoWide: 5,
  SpearTwoWide: 6,
  AxeOneHand: 7,
  AxeTwoHand: 8,
  MarksmanBow: 9,
  MarksmanCrossbow: 10,
  MarksmanThrown: 11,
  Arrow: 12,
  Bolt: 13,
});

/**
 * The WEAP records in a player's .esm.
 *
 * WPDT is a 32-byte struct and its layout is CITED, not guessed
 * (components/esm3/loadweap.hpp:64-74): float mWeight; int32 mValue; int16
 * mType; uint16 mHealth; float mSpeed, mReach; uint16 mEnchant; uchar
 * mChop[2], mSlash[2], mThrust[2]; int32 mFlags. Only the offset of
 * mType matters here - byte EIGHT (MW-D22) - and a short record is REFUSED rather
 * than read past, because a wrong offset silently yields a plausible
 * weapon type and this arc has already died of plausible.
 */
function readWeapon(bytes, rec) {
  const e = { id: '', model: '', name: '', type: MW_WEAPON_TYPE.None, enchanted: false, speed: 1 };
  for (const sub of subrecords(bytes, rec)) {
    if (sub.name === 'NAME') e.id = zstr(bytes, sub.start, sub.len).toLowerCase();
    else if (sub.name === 'MODL') e.model = zstr(bytes, sub.start, sub.len).replace(/\\/g, '/').toLowerCase();
    else if (sub.name === 'FNAM') e.name = zstr(bytes, sub.start, sub.len);
    else if (sub.name === 'ENAM') e.enchanted = true;
    else if (sub.name === 'WPDT') {
      if (sub.len < 32) continue;   // refused, not read past
      // MW-D22: mType is at byte EIGHT. loadweap.hpp's WPDTstruct is
      // float mWeight (0-3), int32 mValue (4-7), int16 mType (8-9),
      // uint16 mHealth (10-11), ... - 32 bytes. MW-D9 recorded "byte
      // 10" (4+4 does not make 10), the reader read 10, and the
      // fixture writer was authored FROM THE SAME GUESS - so every
      // pin passed while retail play read mHealth as the type:
      // a shortsword (type 0) found no record with health 0 and drew
      // EMPTY HANDS, and a staff (type 5) drew whatever record's
      // health is 5. Mac's play was the first retail check this
      // number ever got, which is the whole TEST-THE-SHAPE lesson
      // wearing bytes.
      const dv = new DataView(bytes.buffer, bytes.byteOffset + sub.start, 32);
      e.type = dv.getInt16(8, true);
      // MW-D28: mSpeed at byte 12 (loadweap.hpp:70, after mHealth's
      // uint16 at 10-11). It is the ONLY record field that changes an
      // attack's played speed: character.cpp:1326 reads it for the
      // drawn weapon and :1718/:1786/:1811 pass it as the speedmult of
      // exactly the three attack sections - equip and unequip play at
      // 1.0f (:1408, :1465).
      e.speed = dv.getFloat32(12, true);
    }
  }
  return e.id && e.model ? e : null;
}

/** MWNPC9: a CREA record's FLAG bits (OpenMW components/esm3/loadcrea.hpp `enum Flags`, at openmw-0.48.0; the
 *  reader keeps the low byte, `mFlags = flags & 0xFF` - loadcrea.cpp). */
export const CREA_FLAG = Object.freeze({ Bipedal: 0x01, Respawn: 0x02, Weapon: 0x04, Base: 0x08, Swims: 0x10, Flies: 0x20, Walks: 0x40, Essential: 0x80 });

/** MWNPC9: the CREA records - what a creature's body is built from: its id, its model (MODL, the path as the WEAP
 *  reader keeps one), its name, its flags (FLAG's low byte) and its scale (XSCL, 1 when absent - loadcrea.cpp). */
function readCreature(bytes, rec) {
  const e = { id: '', model: '', name: '', flags: 0, scale: 1 };
  for (const sub of subrecords(bytes, rec)) {
    if (sub.name === 'NAME') e.id = zstr(bytes, sub.start, sub.len).toLowerCase();
    else if (sub.name === 'MODL') e.model = zstr(bytes, sub.start, sub.len).replace(/\\/g, '/').toLowerCase();
    else if (sub.name === 'FNAM') e.name = zstr(bytes, sub.start, sub.len);
    else if (sub.name === 'FLAG' && sub.len >= 4) e.flags = new DataView(bytes.buffer, bytes.byteOffset + sub.start, 4).getInt32(0, true) & 0xff;
    else if (sub.name === 'XSCL' && sub.len >= 4) e.scale = new DataView(bytes.buffer, bytes.byteOffset + sub.start, 4).getFloat32(0, true);
  }
  return e.id && e.model ? e : null;
}

/** MWNPC9: the CREA records, one walk (extractArmRecords' `creatures`, by the same reader). */
export function creatureRecords(bytes) {
  const out = [];
  for (const rec of walkEsm(bytes)) {
    if (rec.type !== 'CREA') continue;
    const e = readCreature(bytes, rec);
    if (e) out.push(e);
  }
  return out;
}

export function weaponRecords(bytes) {
  const out = [];
  for (const rec of walkEsm(bytes)) {
    if (rec.type !== 'WEAP') continue;
    const e = readWeapon(bytes, rec);
    if (e) out.push(e);
  }
  return out;
}

/** MW-D51: THE CARRIABLE LIGHTS - Morrowind's torch is a LIGH record
 *  with a mesh, carried in the left hand at the Shield Bone (the same
 *  slot a shield takes: PRT_Shield / Slot_CarriedLeft) and animated by
 *  the "torch" group on the LEFT ARM's blend mask. LHDT is 24 bytes
 *  (loadligh.hpp): float mWeight (0), int mValue (4), int mTime (8),
 *  int mRadius (12), uint32 mColor (16), int mFlags (20) - and the
 *  flags are Dynamic 0x1, CARRY 0x2, Negative 0x4, Flicker 0x8, Fire
 *  0x10, OffDefault 0x20, FlickerSlow 0x40, Pulse 0x80, PulseSlow
 *  0x100. Only a light the player can CARRY is a candidate for the
 *  hand; a wall sconce is a LIGH record too. */
export const MW_LIGHT_CARRY = 0x2;
export const MW_LIGHT_FIRE = 0x10;
function readLight(bytes, rec) {
  const e = { id: '', model: '', name: '', carry: false, fire: false, flags: 0 };
  for (const sub of subrecords(bytes, rec)) {
    if (sub.name === 'NAME') e.id = zstr(bytes, sub.start, sub.len).toLowerCase();
    else if (sub.name === 'MODL') e.model = zstr(bytes, sub.start, sub.len).replace(/\\/g, '/').toLowerCase();
    else if (sub.name === 'FNAM') e.name = zstr(bytes, sub.start, sub.len);
    else if (sub.name === 'LHDT') {
      if (sub.len < 24) continue;   // refused, not read past
      const dv = new DataView(bytes.buffer, bytes.byteOffset + sub.start, 24);
      e.flags = dv.getInt32(20, true);
      e.carry = (e.flags & MW_LIGHT_CARRY) !== 0;
      e.fire = (e.flags & MW_LIGHT_FIRE) !== 0;
    }
  }
  return e.id && e.model ? e : null;
}

/**
 * MW-SPELLFX1: A MAGIC EFFECT (MGEF - components/esm3/loadmgef.cpp MagicEffect::load): INDX the effect's index; MEDT its
 * 36 bytes - school, base cost, flags, red, green, blue, size, speed, size cap; then, in any order, the icon and the
 * particle texture, four sounds, the four visuals by id (CVFX casting, BVFX bolt, HVFX hit, AVFX area) and the
 * description. The effects layer reads the colour, the speed, the flags' NegativeLight, the particle texture and the
 * visuals (formats/morrowind/mwSpellFx.js); nothing else is kept. The legacy format's own rule on the flags (only the three
 * modifiable bits are the file's) stands: the hard-coded rest is not read here, so it is not stored.
 */
function readMagicEffect(bytes, rec) {
  const e = { index: -1, school: 0, flags: 0, color: [255, 255, 255], speed: 1, particle: '', casting: '', bolt: '', hit: '', area: '' };
  for (const sub of subrecords(bytes, rec)) {
    const dv = () => new DataView(bytes.buffer, bytes.byteOffset + sub.start, sub.len);
    if (sub.name === 'INDX' && sub.len >= 4) e.index = dv().getInt32(0, true);
    else if (sub.name === 'MEDT') {
      if (sub.len < 36) continue;   // refused, not read past
      const d = dv();
      e.school = d.getInt32(0, true);
      e.flags = d.getInt32(8, true) & (0x200 | 0x400 | 0x800);   // AllowSpellmaking | AllowEnchanting | NegativeLight
      e.color = [d.getInt32(12, true), d.getInt32(16, true), d.getInt32(20, true)];
      e.speed = d.getFloat32(28, true);
    } else if (sub.name === 'PTEX') e.particle = zstr(bytes, sub.start, sub.len);
    else if (sub.name === 'CVFX') e.casting = zstr(bytes, sub.start, sub.len).toLowerCase();
    else if (sub.name === 'BVFX') e.bolt = zstr(bytes, sub.start, sub.len).toLowerCase();
    else if (sub.name === 'HVFX') e.hit = zstr(bytes, sub.start, sub.len).toLowerCase();
    else if (sub.name === 'AVFX') e.area = zstr(bytes, sub.start, sub.len).toLowerCase();
  }
  return e.index >= 0 && e.index < 256 ? e : null;
}

export function magicEffectRecords(bytes) {
  const out = [];
  for (const rec of walkEsm(bytes)) {
    if (rec.type !== 'MGEF') continue;
    const e = readMagicEffect(bytes, rec);
    if (e) out.push(e);
  }
  return out;
}

/** MW-SPELLFX1: a STAT's id and mesh - kept for the statics an effect is drawn with: every id that begins VFX_ (each
 *  visual the masters' MGEFs name, OpenMW's VFX_Default* and VFX_Hands among them) and any other id an MGEF in the
 *  SAME file names. A mod's MGEF naming a non-VFX_ static of another file is not found - recorded. */
function readStatic(bytes, rec) {
  const e = { id: '', model: '' };
  for (const sub of subrecords(bytes, rec)) {
    if (sub.name === 'NAME') e.id = zstr(bytes, sub.start, sub.len).toLowerCase();
    else if (sub.name === 'MODL') e.model = zstr(bytes, sub.start, sub.len).replace(/\\/g, '/').toLowerCase();
  }
  return e.id && e.model ? e : null;
}
export const VFX_STATIC_PREFIX = 'vfx_';
/** The statics kept, out of a file's STATs (`byId`, last record of an id wins) and the ids its MGEFs name. */
function vfxStatics(byId, effects) {
  const named = new Set(effects.flatMap((m) => [m.casting, m.bolt, m.hit, m.area]).filter(Boolean));
  return [...byId.values()].filter((e) => e.id.startsWith(VFX_STATIC_PREFIX) || named.has(e.id));
}

export function vfxStaticRecords(bytes) {
  const byId = new Map();
  const effects = [];
  for (const rec of walkEsm(bytes)) {
    if (rec.type === 'STAT') { const e = readStatic(bytes, rec); if (e) byId.set(e.id, e); }
    else if (rec.type === 'MGEF') { const m = readMagicEffect(bytes, rec); if (m) effects.push(m); }
  }
  return vfxStatics(byId, effects);
}

export function lightRecords(bytes) {
  const out = [];
  for (const rec of walkEsm(bytes)) {
    if (rec.type !== 'LIGH') continue;
    const e = readLight(bytes, rec);
    if (e) out.push(e);
  }
  return out;
}

/** MW-D29: THE WORN HALF, loadarmo.hpp's PartReferenceList - ONE
 *  structure on ARMO and CLOT, so one reader (AUDIT 68
 *  S11-armo-clot-parts-dup). An ARMO/CLOT MODL is the GROUND mesh - the
 *  thing a dropped cuirass looks like - and the worn shape is a list of
 *  PART REFERENCES: INDX (one byte, the sided PartReferenceType enum)
 *  opens a reference, then BNAM names the male BODY record and CNAM the
 *  female one, either optional. Reading MODL as the worn mesh would
 *  dress the player in ground clutter, which is this format's byte-eight
 *  trap. Any other subrecord is not this reader's. */
function readPartRef(bytes, sub, e, kind) {
  if (sub.name === 'INDX') {
    if (sub.len !== 1) throw new Error(`${kind} ${e.id}: INDX is ${sub.len} bytes`);
    e.parts.push({ part: bytes[sub.start], male: null, female: null });
  } else if (sub.name === 'BNAM' && e.parts.length) {
    e.parts[e.parts.length - 1].male = zstr(bytes, sub.start, sub.len).toLowerCase();
  } else if (sub.name === 'CNAM' && e.parts.length) {
    e.parts[e.parts.length - 1].female = zstr(bytes, sub.start, sub.len).toLowerCase();
  }
}

/** MW-D30: the CLOT records - the ARMO reader's twin, plus CTDT's
 *  TYPE, which the composer needs twice over: DF garments resolve to
 *  MW clothing BY TYPE (a shirt is any CLOT of type 2, id-sorted),
 *  and the robe/skirt types trigger the reference's slot RESERVES.
 *  CTDT is 12 bytes - u32 type, f32 weight, u16 value, u16 enchant
 *  points (loadclot.hpp) - refused at any other size. The part
 *  references are the same INDX/BNAM/CNAM list armor carries, and
 *  MODL is the ground mesh here too. */
function readClothing(bytes, rec) {
  const e = { id: '', model: '', name: '', type: -1, enchanted: false, parts: [] };
  for (const sub of subrecords(bytes, rec)) {
    if (sub.name === 'NAME') e.id = zstr(bytes, sub.start, sub.len).toLowerCase();
    else if (sub.name === 'MODL') e.model = zstr(bytes, sub.start, sub.len).replace(/\\/g, '/').toLowerCase();
    else if (sub.name === 'FNAM') e.name = zstr(bytes, sub.start, sub.len);
    else if (sub.name === 'ENAM') e.enchanted = true;
    else if (sub.name === 'CTDT') {
      if (sub.len !== 12) throw new Error(`CLOT ${e.id}: CTDT is ${sub.len} bytes`);
      e.type = new DataView(bytes.buffer, bytes.byteOffset + sub.start, 4).getUint32(0, true);
    } else readPartRef(bytes, sub, e, 'CLOT');
  }
  // WEREWOLF1 (AUDIT C2): A GARMENT WORN BY ITS PARTS NEEDS NO GROUND MESH. Clothing::load requires NAME and CTDT and
  // reads MODL as optional (components/esm3/loadclot.cpp), and "werewolfrobe" is a technical item - never shown, never
  // dropped - so a record with part references and no MODL is kept; dropped, the whole wolf was refused on data that
  // carries it. The Daggerfall garment pool still asks for a model (mwItemMap mwClothingRecord).
  return e.id && (e.model || e.parts.length) ? e : null;
}

export function clothingRecords(bytes) {
  const out = [];
  for (const rec of walkEsm(bytes)) {
    if (rec.type !== 'CLOT') continue;
    const e = readClothing(bytes, rec);
    if (e) out.push(e);
  }
  return out;
}

/** AUDIT MW-A F1: IS THIS RACE A BEAST? Read from the RACE record's
 *  own RADT flags (bit 2), the WEAP way - a targeted walk, lenient of
 *  fixtures, because the one consumer is a boolean and parseEsm's
 *  full door throws on headerless test bytes. Later masters override
 *  earlier ones, so the caller feeds esms IN ORDER and the last RACE
 *  with this id wins - the load order, not a preference.
 *
 *  THE DEFECT THIS CLOSES: fpSkeletonPath/tpSkeletonPath switch on
 *  `beast`, playerBodyRows hides the tail row on `!beast` - and no
 *  production caller ever SET it. An Argonian or Khajiit player built
 *  on the human skeleton (base_anim, not base_animkna) with the tail
 *  slot silently skipped, and nothing on screen said so. The flag was
 *  in the player's own data the whole time. */
export function raceBeastFlag(bytes, raceId) {
  // ONE HOME: the full RACE reader below answers; this stays as the
  // narrow question its callers ask. null = this esm does not know.
  const rec = raceRecords(bytes).get(String(raceId || '').toLowerCase());
  return rec && rec.radt ? rec.beast : null;
}

/** MW-D28: the ARMO records, read the WEAP way - id, model, display
 *  name, enchantment flag. AODT is not decoded: nothing this port
 *  draws needs Morrowind's armor class, and a struct nobody consumes
 *  is a guess waiting for its own MW-D22 (the byte-eight lesson, one
 *  screen up). mwItemMap resolves DF armor against these by token. */
function readArmor(bytes, rec) {
  const e = { id: '', model: '', name: '', enchanted: false, parts: [] };
  for (const sub of subrecords(bytes, rec)) {
    if (sub.name === 'NAME') e.id = zstr(bytes, sub.start, sub.len).toLowerCase();
    else if (sub.name === 'MODL') e.model = zstr(bytes, sub.start, sub.len).replace(/\\/g, '/').toLowerCase();
    else if (sub.name === 'FNAM') e.name = zstr(bytes, sub.start, sub.len);
    else if (sub.name === 'ENAM') e.enchanted = true;
    else readPartRef(bytes, sub, e, 'ARMO');   // MW-D29: the worn half
  }
  return e.id && e.model ? e : null;
}

export function armorRecords(bytes) {
  const out = [];
  for (const rec of walkEsm(bytes)) {
    if (rec.type !== 'ARMO') continue;
    const e = readArmor(bytes, rec);
    if (e) out.push(e);
  }
  return out;
}

/**
 * MW-D15 / RULE 32(a): the GMST the SNEAK SINK is measured in.
 *
 * `MWWorld::Player::update` reads `i1stPersonSneakDelta` ONCE, statically,
 * and Camera::setSneakOffset pushes `osg::Vec3f(0, 0, -offset)` into the
 * neck controller while the player has the Sneak stance and is neither
 * swimming nor flying. It is a STEP change with no smoothing.
 *
 * Read from the player's own .esm rather than hardcoded, because it is a
 * GMST and a mod may move it - and because a constant here would be the
 * fourth time this arc invented a number the data already carries.
 * GMST layout: NAME is the id, and the value rides INTV / FLTV / STRV by
 * the id's first letter (i / f / s), which is Morrowind's own convention
 * and the reason the type does not need to be stored.
 *
 * @returns the number, or null when the .esm does not carry it - the
 *   caller decides, and a missing GMST is not a reason to refuse an arm.
 */
function readGmst(bytes, rec) {
  let name = '';
  let value = null;
  for (const sub of subrecords(bytes, rec)) {
    if (sub.name === 'NAME') name = zstr(bytes, sub.start, sub.len).toLowerCase();
    else if (sub.name === 'INTV' && sub.len >= 4) {
      value = new DataView(bytes.buffer, bytes.byteOffset + sub.start, 4).getInt32(0, true);
    } else if (sub.name === 'FLTV' && sub.len >= 4) {
      value = new DataView(bytes.buffer, bytes.byteOffset + sub.start, 4).getFloat32(0, true);
    } else if (sub.name === 'STRV') value = zstr(bytes, sub.start, sub.len);
  }
  return { name, value };
}

export function gmstValue(bytes, id) {
  const want = String(id).toLowerCase();
  for (const rec of walkEsm(bytes)) {
    if (rec.type !== 'GMST') continue;
    const g = readGmst(bytes, rec);
    if (g.name === want) return g.value;
  }
  return null;
}

/** The GMST id, spelled once. */
export const GMST_SNEAK_DELTA = 'i1stpersonsneakdelta';

/** MW-LOAD: the GMSTs the arm build reads. Spelled once so the derived
 *  record set carries exactly what buildFpArm asks for and a new
 *  question here is a version bump there. */
export const ARM_GMST_IDS = Object.freeze([GMST_SNEAK_DELTA]);

/** MW-LOAD: the SHAPE of extractArmRecords' answer. Bumped whenever a
 *  reader above changes what it returns, so a derived set written by
 *  an older build is refused and re-extracted rather than read wrong. */
export const ARM_RECORDS_VERSION = 6;   // MWNPC14: + the BODY vampire flag (a set without it is re-extracted); MW-D51: + the LIGH records (a set without them is re-extracted); WEREWOLF1 (AUDIT C2): a CLOT with parts and no MODL is kept; MW-SPELLFX1: + the MGEF records and the VFX statics; MWNPC9: + the CREA records

const ARM_RECORD_TYPES = new Map(['BODY', 'RACE', 'ARMO', 'CLOT', 'WEAP', 'CREA', 'LIGH', 'MGEF', 'STAT', 'GMST'].map(tag => [
  tag.charCodeAt(0) + tag.charCodeAt(1) * 256 + tag.charCodeAt(2) * 65536 + tag.charCodeAt(3) * 16777216, tag,
]));

/**
 * MW-LOAD: EVERY record the arm build reads, in ONE pass of the master.
 *
 * buildFpArm asked six questions of each .esm - bodies, races, armors,
 * clothes, weapons, one GMST - and each was its own walk of the whole
 * file: 1.0-2.7 s per walk on Morrowind.esm measured, times six, times
 * the three retail masters, on EVERY page load (the memo was
 * per-session). The records do not change between two loads of the
 * same bytes, so they are extracted once here and kept (dataSource's
 * derived store) against the file's name, size and a sample stamp.
 *
 * The answer is plain data - arrays, an entries list for the races (a
 * Map does not survive JSON), a name-to-value object for the GMSTs -
 * and each list is exactly what the per-kind extractor returns for the
 * same bytes: same readers, same order, same filters. `races` is the
 * last-id-wins Map as entries; `gmst` holds the FIRST record of each
 * asked id (gmstValue's rule) and omits ids the file does not carry.
 */
export function extractArmRecords(bytes, options = {}) {
  const chunks = armRecordChunks(bytes, options);
  let step;
  do { step = chunks.next(); } while (!step.done);
  return step.value;
}

// The fallback shares the worker's parser. Each chunk is a small run of records in source order;
// only the main-thread caller yields, when it has exhausted this turn's time budget.
export async function extractArmRecordBlob(blob, yieldNow = null) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (!yieldNow) return extractArmRecords(bytes);
  const chunks = armRecordChunks(bytes);
  let turn = performance.now();
  for (;;) {
    const step = chunks.next();
    if (step.done) return step.value;
    if (performance.now() - turn >= 4) {
      await yieldNow();
      turn = performance.now();
    }
  }
}

function* armRecordChunks(bytes, { gmst = ARM_GMST_IDS } = {}) {
  const want = new Set(gmst.map((id) => String(id).toLowerCase()));
  const out = { version: ARM_RECORDS_VERSION, parts: [], races: [], armors: [], clothes: [], weapons: [], lights: [], magicEffects: [], statics: [], creatures: [], gmst: {} };
  const races = new Map();
  const statics = new Map();   // MW-SPELLFX1: every STAT, until the file's MGEFs have said which they name
  // Other TES3 record types carry their own size. Skip their headers without materializing a name or a record object.
  let visited = 0;
  for (const rec of walkEsm(bytes, { types: ARM_RECORD_TYPES })) {
    switch (rec.type) {
      case 'BODY': out.parts.push(readBodyPart(bytes, rec)); break;
      case 'RACE': { const e = readRace(bytes, rec); if (e) races.set(e.id, e); break; }
      case 'ARMO': { const e = readArmor(bytes, rec); if (e) out.armors.push(e); break; }
      case 'CLOT': { const e = readClothing(bytes, rec); if (e) out.clothes.push(e); break; }
      case 'WEAP': { const e = readWeapon(bytes, rec); if (e) out.weapons.push(e); break; }
      case 'CREA': { const e = readCreature(bytes, rec); if (e) out.creatures.push(e); break; }   // MWNPC9
      case 'LIGH': { const e = readLight(bytes, rec); if (e) out.lights.push(e); break; }   // MW-D51
      case 'MGEF': { const e = readMagicEffect(bytes, rec); if (e) out.magicEffects.push(e); break; }   // MW-SPELLFX1
      case 'STAT': { const e = readStatic(bytes, rec); if (e) statics.set(e.id, e); break; }   // MW-SPELLFX1
      case 'GMST': {
        const g = readGmst(bytes, rec);
        if (want.has(g.name) && !Object.hasOwn(out.gmst, g.name)) out.gmst[g.name] = g.value;
        break;
      }
      default: break;
    }
    if (++visited % 128 === 0) yield;
  }
  out.races = [...races.entries()];
  out.statics = vfxStatics(statics, out.magicEffects);   // MW-SPELLFX1: the VFX_ family and whatever this file's MGEFs name
  return out;
}

/** MW-LOAD: is this a record set this build can read - the shape it
 *  writes, every list present? A derived set from another version, or
 *  a torn one, answers false and is re-extracted. */
export function isArmRecords(r) {
  return !!r && typeof r === 'object' && r.version === ARM_RECORDS_VERSION
    && ['parts', 'races', 'armors', 'clothes', 'weapons', 'lights', 'magicEffects', 'statics', 'creatures'].every((k) => Array.isArray(r[k]))
    && !!r.gmst && typeof r.gmst === 'object';
}
