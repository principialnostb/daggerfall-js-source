import { addClipKeyTimes } from '../formats/morrowind/mwPackedClipKeys.js';
import { loadGroundLootModel, THIRD_PERSON_HORIZONTAL_SCALE, THIRD_PERSON_HEIGHT_SCALE } from '../render/mwGroundLoot.js';
import { itemOwnStyle } from '../systems/item/itemAppearanceKey.js';
import { stepFittingCloth } from '../render/fittingCloth.js';
import { figureFraming } from '../render/figureFraming.js';
import { modelDyeMips } from '../systems/modelDye.js';
import { animatedCloaksEnabled } from '../systems/extraAppearance.js';
import { MW_ARM_PIXEL } from '../render/renderer.js';
import { modGroupEnabled, modGroupReady, modResourceSignature } from '../systems/enhancedModResources.js';
import { modResourceGlob } from '../systems/enhancedModResources.js';
import { isWolfCloakSlot } from '../characters/ownModels/wolfCloak.js';
import { createWolfPeltMotion, stepWolfPeltMotion } from '../formats/morrowind/mwWolfPeltMotion.js';
import { HAIR_SWATCHES, hairColorMips, hairMaterialCanTint } from '../characters/hairColor.js';
import { prepareHairGeometry, prepareHairTints, prepareCloakFit, prepareReachBounds } from '../characters/hairPreparationClient.js';
import { activeAppearanceIdentity, appearanceEditorEnabled } from '../characters/activeAppearance.js';
import { getBodyMorphs, setAppearanceIdentity } from '../characters/bodyMorphs.js';
import { setPlayerBusyProbe } from '../characters/playerBuildHold.js';   // LOAD-STALL 3
import { texturedPartBytes } from '../formats/morrowind/mwGarmentMaterials.js';
import { modDiagnostics } from '../systems/modDiagnostics.js';   // MOD-DIAG1: trace cloak resolution through the live third-person build
// MW-D8: THE MORROWIND FIRST-PERSON ARM, IN THE GAME.
//
// Seven stages of this arc shipped diagnostics and nothing touched the
// game. This is the wire. It owns no rules: every rule it applies is
// already ported and pinned in src/formats/morrowind/mwFirstPerson.js and
// src/formats/morrowind/mwAnim.js, and this file IMPORTS them rather than
// restating them. That is deliberate - MW7 failed by carrying a second
// port of one rule, and two copies of a rule drift.
//
// WHAT IT DRAWS, as of MW-D12: a TEXTURED pair of arms with the equipped
// weapon in hand, playing the stance the drawn weapon composes (rule 9),
// looping it the number of times rule 10's dice say, and running the
// equip / wind-up / release / follow / unequip sections of the weapon's
// own long group as the game asks for them. The scope boundary this note
// used to draw has moved; what is still outside it is in the STATUS
// block in bible/02-Formats/Morrowind-Rules.md, which is the one list.
//
// HOW IT DRAWS, and why this needs no renderer change at all: the port
// has ALREADY shipped a first-person pass. renderCharacterSprite
// (render/renderer.js:"this._perfOpen = false;   //") binds an offscreen target with its OWN depth
// renderbuffer, clears colour AND depth, swaps the frame's proj/view for
// ones the caller supplies, draws, and restores; drawScreenOverlayQuad
// (:987) composites it fullscreen with an alpha cut and no depth test.
// Two recorded rules fall out of that technique for free:
//
//   rule 29 - the first-person subtree renders with its OWN field of
//     view (60 degrees by default). We hand renderCharacterSprite its
//     own perspective, which is what the proj/view swap is for.
//   rule 52 - first person gets a bin whose draw CLEARS DEPTH first, so
//     the arms are never clipped by the world. Here that is structural
//     rather than emulated: no world geometry is ever drawn into that
//     framebuffer, so there is nothing to be clipped by.
//
// MW-D10: the framing constants this pass USED to borrow from the voxel
// viewmodel (render/characterSprite.js:"No consumer; kept") are gone with the mapper
// that needed them. Rule 54 places the camera inside the rig, so there
// is no distance to push, no drop to apply and no scale to solve - and
// the viewmodel's two hard-won laws do not transfer either: its camera
// looks level because ITS pitch is an animation channel, where this one
// takes the player's pitch through the neck the reference rotates.

import { createIdleReachMeasure } from './weapon/idleReach.js';
import { createReachSweeps } from './weapon/reachSweeps.js';
import { lookAt, multiply, ortho, perspective, transformPoint, trs, wrapAngle } from '../world/mat4.js';
import { ClimbPose, POSE } from '../player/climb/climbPose.js';   // CLIMB6: the climb's limbs, in the world; TWO-HANDS: its limb law (LIMB_TAU) eases the mirror's compositions
import { runWeightStep, runPhaseFollow, pumpTarget3D, RUN_3D, mirrorStrike, guardStep, GUARD, pairSpreadAngle, PAIR_SPREAD, easeTo } from './twoHands/handsLaw.js';   // TWO-HANDS: the run's pump, the sprite lane's stroke on the 3D body; a mirrored blow's way across the screen; the guard's weight; TWO-HANDS SPREAD: the pair's arms turned out
import { strikingSide, mirrorPlan, counterpartName } from './twoHands/mirrorRig.js';   // TWO-HANDS: which fist a hand-to-hand clip throws; the wrists, for the pins; a blade's own bone across
import { createHeldClips, spellHandLimbs, spellHandStanceStep, drawsIntoSpellHand } from './twoHands/spellHandArm.js';   // SPELL-HAND: a spell in the free hand beside the weapon - the arm it lends, the stance it keeps
import { gunArmOf, blowTypeOf, gunHoldOf, offStanceTypeOf, gunAimShooting, blowWeaponOf, muzzlePieceOf } from './twoHands/mixedArm.js';   // MIXED-PAIR: a blade and a Pistolet - each hand's blow in its own group, the gun held as a gun
import { climbRequestToRig, climbRequestToFirstPerson } from './climbRig.js';   // CLIMB6: ...and in each rig's space
import { seatRequestFor, seatedCamera, saddleRequestFor } from '../player/seatPose.js';   // CARDS2b: the seat in the rig's space; WAGONS3: and the body still on it; COATS3D: and astride
import { fieldOfView } from '../ui/viewSettings.js';   // CLIMB6: the world lens the arm's hands are matched to
import { CHAR_SPRITE_RT_SIZE } from '../render/renderer.js';
import { drawHorsePixelated } from '../render/npcPixel.js';
import { blockPixels, boxCorners, charPixelRows, drawPixelatedCharacters } from '../render/charPixelLayer.js';   // CHAR-PIX1
import {
  sampleTrack, resetClip, advanceClip, getTextKeyTime, getStartTime,
} from '../formats/morrowind/mwAnim.js';
import { accumRootRef, buildSkeleton, GRAPH_ROOT } from '../formats/morrowind/mwSkin.js';
import { nodeTransformOf } from '../formats/morrowind/mwCharacter.js';
import { normalizeBsaPath } from '../formats/morrowind/mwBsaFile.js';
import { parseNif } from '../formats/morrowind/mwNifFile.js';
import { bindRigClip } from '../formats/morrowind/mwRigClip.js';
import { flattenNif, markSharedPartNif } from '../formats/morrowind/mwNifMesh.js';
import {
  assembleFirstPersonArm, poseAssembly, armPieceRows, clipUnionBoundsSliced, sweepShadowOf, clipSweepTimes, distinctReachTimes, bindPartsInto,
  armReport, armMeshPaths, bodyParts,
  weaponRecords, dfWeaponToMw, dfWeaponShape, pickWeaponRecord, weaponAttachBone, MW_WEAPON_TYPE,
  ammoTypeFor, arrowAttachBone, ARROW_FALLBACK_NODE, reloadsItself, shootsRatherThanSwings,
  firstPersonCameraRef, composeStanceGroup, sneakIdleGroup, composeWeaponGroup, mwAttackType, attackKeys, MW_SHOOT_ATTACK, strikeReversed,
  weaponShortGroup, calculateWindUp, releaseStartPoint, EQUIP_KEYS, UNEQUIP_KEYS, isRealWeapon,
  aimingFactor, fpAnimSources, pickAnimSource, anySourceHasGroup, FP_BASE_MODEL, animSourceName,
  gmstValue, GMST_SNEAK_DELTA, sneakOffset,
  lightRecords, pickTorchRecord, blendMaskBones, overlayTracks, overlaySampler, weaponFlags, MW_TWO_HANDED,   // MW-D51: the held torch
  pickLanternRecord, hangAnchor, hookOnBone, hangAffine,   // HT-WAIST: the lantern at the waist, and the part that hangs
  tpAnimSources, TP_BASE_MODEL, playerBodyRows, werewolfHeadRows, MW_UNITS_PER_METER, resolveBodyParts, ARM_PARTS, raceRecords, armorRecords, clothingRecords,
  appearanceHairPool, distinctAppearanceModels, crowdHeadPool, facePools, femaleHairAsset, spriteHeadProfile, spriteHeadRecords, meshBounds, curatedAnswersFace,   // AUDIT MW-HEADS1: the match stands down where the curated table answers
  movementAnimState, composeMovementGroup, MOVEMENT_FALLBACK_SPEED, MOVEMENT_SPEED_CAP, turnAnimSpeed,
  jumpAnimState,
  sourcesKeyTime, sourceVelocityOf,
  magicEffectRecords, vfxStaticRecords,   // MW-SPELLFX1: the magic effects and the statics their visuals are
  assembleCreature, creatureAnimSources, creatureRecords, CREA_FLAG,   // MWNPC9: a creature's body
  posePartClocks, WEAPON_CLASS, MW_WEAPON_CLASS,   // MW-BOW1: the weapon's own clock
  placeAtBone,   // TWO-HANDS AUDIT 2: a blade placed at rest, for the pair's guard (bladePictureHeight)
} from '../formats/morrowind/mwFirstPerson.js';
import { PART_BONES, dfRaceKeyOf } from '../formats/morrowind/mwNpc.js';
import { wornBodyMorphSlot } from '../characters/bodyShape.js';
import { betterBodiesAssetUrls, betterBeastsAssetUrls, robertBodiesFirstPersonAssetUrls } from '../formats/morrowind/mwBetterBodies.js';
import { firstPersonHandsSource } from '../formats/morrowind/mwBetterBodiesPaths.js';
import { prepareThumbFist, FIST_GROUP } from '../formats/morrowind/mwThumbFist.js';   // THUMB-FIST: the clenched fist's thumb, Better Bodies'
import { isHandWraps } from '../characters/handWrapsIds.js';   // HAND-WRAPS: the empty hand, glowing
import { portraitFeatures, headFeatures, hairFeatures, matchFace, FACE_MATCH_VERSION } from '../formats/morrowind/mwFaceMatch.js';
import { CifRciFile } from '../formats/cifRciFile.js';
import { DFPalette } from '../formats/dfPalette.js';
import { raceArt } from '../systems/races.js';
import { appStorage } from '../systems/appStorage.js';   // DA1: the storage seam
import { modSetting } from '../systems/modSettings.js';
import { loadWalkAnimationAssets, loadFirstPersonAnimationAssets, loadHitReactionAnimationAssets, loadOpenMWDynamicThirdPersonAnimationAssets, selectOpenMWDynamicAnimationVariants, selectAnimationFamily, isWalkAnimationGroup, isRunAnimationGroup, isWalkVariantEnabled, isRunVariantEnabled, walkVariantForActor, runVariantForActor, remapAnimationGroupKeys, normalizeAnimationGroupKeys, hitReactionTargetGroup, hitReactionTransitionBlend } from '../formats/morrowind/mwWalkAnimationAssets.js';
import { drawBodyPicture, drawRigSpriteBox, MW_THIRD_PERSON_PIXEL } from '../render/characterSprite.js';
import { WEAPONS } from '../characters/weapons.js';
import { materialName } from '../systems/item/itemInfo.js';
import { modelLookFor } from '../systems/modelLookSource.js';   // MODEL-LOOKS: the player's own 3D look of a piece (a leaf)
import { ARMOR_MATERIAL } from '../systems/armorMaterials.js';
import { composeWornArmor, composeWornModest, shadowSkinRows, fpWornAdds, mwArmorRecords, mwClothingRecord, CLOTHING_NAME, werewolfRobeOf, firstPersonPartGroup } from '../formats/morrowind/mwItemMap.js';   // WEREWOLF1: the robe and its first-person ladder; NUDE-FLATS: the upper weld
import { fitThighPlates, fitTrouserCalves, fitTrouserHips, fitTrousersUnderGreaves, isArmourHipPanel, isGreavesPanel, tuckTrouserCuffs } from '../formats/morrowind/mwBootFit.js';
import { prepareEquipmentFit, preparedEquipmentSources, prepareShirtFitPoses } from '../formats/morrowind/mwPreparedEquipmentFit.js';
import { showNudity } from '../characters/nudeFlats.js';   // NUDE-FLATS: Show Nudity, the weld's switch
import { flatNudeMotion } from '../characters/flatNudePose.js';
import { getPref } from '../systems/uiPrefs.js';   // MW-STEEL1: the Steel Helm switch, read where the worn set is composed
import { skinMips, skinUseOf, skinUseKey } from '../characters/werewolfSkin.js';   // SHADOW-FANG: the werewolf's skin, a law over its own textures
import { correctTexturePath, correctActorModelPath, normalizeVfsPath, wrapModes, warningImage, decodeTextureImage } from '../formats/morrowind/mwTexture.js';
import { ddsAtMost } from '../formats/morrowind/mwDdsFile.js';

// Robert's Bodies Based Gauntlets (Pherim): use its finger/hand geometry as a temporary
// first-person donor for all gauntlets, while retaining the equipped model's texture path.
const robertIronGauntletFirstPersonUrls = typeof window !== 'undefined'
  ? modResourceGlob("../../Mods/Textures/Robert's Bodies Based Gauntlets/meshes/a/a_iron_hands.1st.nif", import.meta.glob("../../Mods/Textures/Robert's Bodies Based Gauntlets/meshes/a/a_iron_hands.1st.nif", {
      eager: true, query: '?url', import: 'default',
    }))
  : {};
const robertIronGauntletFirstPersonUrl = Object.values(robertIronGauntletFirstPersonUrls)[0] ?? null;

const animationDiagnosticStorageKey = 'morrowind-animation-diagnostics-v1';
const MAX_MEMORY_ANIMATION_DIAGNOSTICS = 1000;
const MAX_PERSISTED_ANIMATION_DIAGNOSTICS = 200;
let storedAnimationDiagnostics = [];
try {
  const saved = globalThis.localStorage?.getItem(animationDiagnosticStorageKey);
  if (saved) {
    const parsed = JSON.parse(saved);
    if (Array.isArray(parsed)) storedAnimationDiagnostics = parsed.slice(-MAX_MEMORY_ANIMATION_DIAGNOSTICS);
  }
} catch (error) {
  console.warn('[Morrowind animation diagnostic] Could not read persistent local diagnostics:', error);
}
const animationDiagnosticKeys = new Set(
  storedAnimationDiagnostics.map((entry) => entry?._diagnosticKey).filter(Boolean),
);
const animationDiagnosticLog = globalThis.__morrowindAnimationDiagnostics
  ?? (globalThis.__morrowindAnimationDiagnostics = storedAnimationDiagnostics);
const simplyCloakMode = () => animatedCloaksEnabled() ? 1 : 0;
const simplyAnimatedCloaksEnabled = () => simplyCloakMode() === 2;
const vanillaAnimatedCloaksEnabled = () => simplyCloakMode() === 1;

let animationDiagnosticsEnabled = false;
globalThis.setMorrowindAnimationDiagnosticsEnabled = (enabled = true) => {
  animationDiagnosticsEnabled = enabled === true;
};

function logAnimationDiagnostic(key, detail) {
  if (!animationDiagnosticsEnabled) return;
  if (animationDiagnosticKeys.has(key)) return;
  animationDiagnosticKeys.add(key);
  const entry = { timestamp: new Date().toISOString(), ...detail, _diagnosticKey: key };
  animationDiagnosticLog.push(entry);
  // Persist each event immediately in this browser profile, across reloads.
  // Bound both the in-memory log and the durable snapshot. Older builds wrote up to 5,000
  // detailed events on every event, which could permanently exceed the browser's storage quota.
  if (animationDiagnosticLog.length > MAX_MEMORY_ANIMATION_DIAGNOSTICS) {
    animationDiagnosticLog.splice(0, animationDiagnosticLog.length - MAX_MEMORY_ANIMATION_DIAGNOSTICS);
  }
  try {
    globalThis.localStorage?.setItem(animationDiagnosticStorageKey, JSON.stringify(animationDiagnosticLog.slice(-MAX_PERSISTED_ANIMATION_DIAGNOSTICS)));
  } catch {
    // Existing profiles may already be full. Retry with a smaller tail, and never let diagnostics
    // spam the console or interrupt animation/body assembly because storage is unavailable.
    try {
      globalThis.localStorage?.setItem(animationDiagnosticStorageKey, JSON.stringify(animationDiagnosticLog.slice(-25)));
    } catch { /* best effort only; the in-memory export remains available */ }
  }
  console.info('[Morrowind animation diagnostic]', entry);
}

// In DevTools, run copyMorrowindAnimationDiagnostics() to copy the accumulated
// JSON to the clipboard. Logs are persisted locally automatically; no download.
if (typeof globalThis.copyMorrowindAnimationDiagnostics !== 'function') {
  globalThis.copyMorrowindAnimationDiagnostics = async () => {
    const payload = JSON.stringify({
      generatedAt: new Date().toISOString(),
      count: animationDiagnosticLog.length,
      entries: animationDiagnosticLog,
    }, null, 2);
    try {
      if (!globalThis.navigator?.clipboard?.writeText) {
        console.info('[Morrowind animation diagnostic] Clipboard API unavailable. JSON follows:', payload);
        return payload;
      }
      await globalThis.navigator.clipboard.writeText(payload);
      console.info(`[Morrowind animation diagnostic] Copied ${animationDiagnosticLog.length} entries to clipboard.`);
      return payload;
    } catch (error) {
      console.warn('[Morrowind animation diagnostic] Clipboard copy failed; JSON follows:', error, payload);
      return payload;
    }
  };
}
if (typeof globalThis.clearMorrowindAnimationDiagnostics !== 'function') {
  globalThis.clearMorrowindAnimationDiagnostics = () => {
    animationDiagnosticLog.splice(0, animationDiagnosticLog.length);
    animationDiagnosticKeys.clear();
    try {
      globalThis.localStorage?.removeItem(animationDiagnosticStorageKey);
    } catch (error) {
      console.warn('[Morrowind animation diagnostic] Could not clear persistent local diagnostics:', error);
    }
    console.info('[Morrowind animation diagnostic] Local diagnostic log cleared.');
  };
}

/** Adapt ReAnimation's Alt/Sub group names to the runtime's canonical weapon groups. */
function normalizeReAnimationAttackSource(source) {
  const basename = String(source?.name ?? '').replace(/\\/g, '/').split('/').pop() ?? '';
  const stem = basename.replace(/\.kf$/i, '');
  const isAlt = /alt$/i.test(stem);
  const isSub = /sub\d*$/i.test(stem);
  let normalized = source;
  if (isAlt || isSub) {
    const token = isAlt ? /alt(?=extra$)|alt$/i : /sub\d*(?=extra$)|sub\d*$/i;
    const groupMap = new Map((source.groups ?? []).map((group) => {
      const name = String(group).toLowerCase();
      return [name, name.replace(token, '')];
    }));
    const groups = [...new Set(groupMap.values())];
    const keys = (source.keys ?? []).map((key) => {
      const text = String(key?.text ?? '');
      const colon = text.indexOf(':');
      if (colon < 0) return key;
      const group = text.slice(0, colon).trim().toLowerCase();
      const mapped = groupMap.get(group);
      return mapped ? { ...key, text: mapped + text.slice(colon) } : key;
    });
    normalized = { ...source, keys, groups, groupSet: new Set(groups) };
  }
  // This file contains both WeaponOneHand and WeaponOneHand1 windows. Split
  // them so the alternate window can be selected without hiding the base one.
  if (stem.toLowerCase() !== 'x1haltattacks') return [normalized];
  const variantGroups = (normalized.groups ?? []).filter((group) => /^weapononehand1(?:extra)?$/i.test(String(group)));
  if (!variantGroups.length) return [normalized];
  const groupOf = (key) => {
    const text = String(key?.text ?? '');
    const colon = text.indexOf(':');
    return colon < 0 ? '' : text.slice(0, colon).trim().toLowerCase();
  };
  const baseGroups = (normalized.groups ?? []).filter((group) => !variantGroups.includes(group));
  const baseKeys = (normalized.keys ?? []).filter((key) => !variantGroups.includes(groupOf(key)));
  const variantKeys = (normalized.keys ?? []).filter((key) => variantGroups.includes(groupOf(key))).map((key) => {
    const text = String(key.text);
    const colon = text.indexOf(':');
    const group = groupOf(key).replace(/^weapononehand1(?=extra$|$)/, 'weapononehand');
    return { ...key, text: group + text.slice(colon) };
  });
  const variantTargetGroups = variantGroups.map((group) => String(group).toLowerCase().replace(/^weapononehand1(?=extra$|$)/, 'weapononehand'));
  return [
    { ...normalized, name: `${normalized.name}#onehand-base`, keys: baseKeys, groups: baseGroups, groupSet: new Set(baseGroups) },
    { ...normalized, name: `${normalized.name}#onehand-variant1`, keys: variantKeys, groups: variantTargetGroups, groupSet: new Set(variantTargetGroups) },
  ];
}

const betterBodiesAssetByteCache = new Map();
async function loadBetterBodiesAssetBytes(url, label) {
  let pending = betterBodiesAssetByteCache.get(url);
  if (!pending) {
    pending = fetch(url).then(async (response) => {
      if (!response.ok) throw new Error(`${label} HTTP ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    }).catch((error) => {
      betterBodiesAssetByteCache.delete(url);
      throw error;
    });
    betterBodiesAssetByteCache.set(url, pending);
  }
  // BB-ONCE: THE SAME ARRAY EVERY CALL - read-only to every caller (a stem rewrite works on its own copy,
  // preparedBetterBodiesBytes), so parseNifOnce's identity memo answers the body's parse from the second build on
  return pending;
}

// Robert's first-person NIF is used as a temporary geometry donor for every gauntlet.
// Keep the equipped model's external texture path(s), so the mesh shape is shared while
// material appearance remains item-specific. Armor records can attach to hand OR wrist bones.
export function isRobertGauntletFirstPersonAdd(add) {
  const bones = new Set((add.bones ?? []).map((bone) => String(bone).toLowerCase()));
  // The donor NIF contains hands and fingers, not the forearm. A wrist-bound
  // vanilla part may include the cuff/forearm surface even when its declared
  // bone list does not say "forearm"; replacing it creates the cuff-to-elbow
  // hole. Only replace dedicated hand parts and always retain wrist geometry.
  if (['left forearm', 'right forearm', 'left wrist', 'right wrist'].some((bone) => bones.has(bone))) return false;
  const handPiece = ['left hand', 'right hand'].some((bone) => bones.has(bone));
  if (!handPiece) return false;

  const piece = add.piece;
  if (piece && Number.isFinite(piece.templateIndex)) return piece.templateIndex === 103;

  const identity = `${add.recordId ?? ''} ${add.model ?? ''} ${add.partName ?? ''} ${add.slot ?? ''}`
    .replaceAll(String.fromCharCode(92), '/')
    .toLowerCase();
  return /(gauntlet|glove|bracer|vambrace|hand)/.test(identity)
    && !/(shield|sleeve|forearm armor)/.test(identity);
}
const firstPersonHandsSettingEnabled = () => {
  const value = modSetting('morrowind-textures', 'FirstPersonHands');
  return value === true || firstPersonHandsSource(value) === 'better-hands';   // BETTER-HANDS: a retired "Better Bodies" (2) too
};

// Female actors share the Nord-female body geometry, but still need the DDS
// for their own race. NIF texture paths are embedded in the binary; rewrite
// the same-length race stem in this private byte copy before parsing it.
function rewriteBetterBodiesTextureStem(bytes, fromStem, toStem) {
  if (!bytes || fromStem === toStem) return bytes;
  const from = new TextEncoder().encode(fromStem);
  const to = new TextEncoder().encode(toStem);
  if (from.length !== to.length) return bytes;
  outer: for (let i = 0; i <= bytes.length - from.length; i++) {
    for (let j = 0; j < from.length; j++) {
      if (bytes[i + j] !== from[j]) continue outer;
    }
    bytes.set(to, i);
    i += from.length - 1;
  }
  return bytes;
}
/** BEASTS: rewriteBetterBodiesTextureStem, matching the name in any case - a NIF writes "TX_B_N_" and "Tx_B_N_" alike. */
function rewriteTextureStemCaseless(bytes, fromStem, toStem) {
  if (!bytes || fromStem.length !== toStem.length) return bytes;
  const from = new TextEncoder().encode(fromStem.toLowerCase());
  const to = new TextEncoder().encode(toStem);
  const lower = (c) => (c >= 65 && c <= 90 ? c + 32 : c);
  outer: for (let i = 0; i <= bytes.length - from.length; i++) {
    for (let j = 0; j < from.length; j++) {
      if (lower(bytes[i + j]) !== from[j]) continue outer;
    }
    bytes.set(to, i);
    i += from.length - 1;
  }
  return bytes;
}
/** BB-ONCE (the owner, 2026-10-28: every equip froze the game): THE BODY'S BYTES, PREPARED ONCE. The fetch memo hands
 *  a fresh view of one shared buffer each call, and the stem was rewritten INTO that buffer - so every build's body was
 *  a new array to parseNifOnce's identity memo (the whole Better Bodies mesh parsed again on every equip, every NPC's
 *  build), and a second race's rewrite searched a buffer the first had already rewritten. One private copy per
 *  (mesh, stem pair), rewritten once and kept: the same array every build, so the parse memo answers. */
const betterBodiesPartBytes = new Map();
function preparedBetterBodiesBytes(url, rawBytes, fromStem, toStem) {
  const key = `${url}|${fromStem}|${toStem}`;
  let bytes = betterBodiesPartBytes.get(key);
  if (!bytes) { bytes = rewriteBetterBodiesTextureStem(rawBytes.slice(), fromStem, toStem); betterBodiesPartBytes.set(key, bytes); }
  return bytes;
}
/** BB-ONCE / BEASTS: a beast body's NIF with each of its skins renamed (rewriteTextureStemCaseless), on its own copy,
 *  once per mesh and set of names - the same array every build, so the parse memo answers it. */
function betterBeastBytes(url, rawBytes, stems) {
  const key = `${url}|${stems.map(([a, b]) => `${a}>${b}`).join(',')}`;
  let bytes = betterBodiesPartBytes.get(key);
  if (!bytes) {
    bytes = rawBytes.slice();
    for (const [stem, own] of stems) bytes = rewriteTextureStemCaseless(bytes, stem, own);
    betterBodiesPartBytes.set(key, bytes);
  }
  return bytes;
}
const betterBodiesTextureBytes = new Map();
const pairedHandSources = new WeakMap();
const comparedHandSources = new WeakMap();

function sameDdsBytes(a, b) {
  if (a.byteLength !== b.byteLength) return false;
  if (a.buffer === b.buffer && a.byteOffset === b.byteOffset) return true;
  let i = 0;
  if (a.byteOffset % 4 === 0 && b.byteOffset % 4 === 0) {
    const length = Math.floor(a.byteLength / 4);
    const left = new Uint32Array(a.buffer, a.byteOffset, length);
    const right = new Uint32Array(b.buffer, b.byteOffset, length);
    for (let word = 0; word < length; word++) if (left[word] !== right[word]) return false;
    i = length * 4;
  }
  for (; i < a.byteLength; i++) if (a[i] !== b[i]) return false;
  return true;
}

function registeredHandNames(bytes) {
  let names = pairedHandSources.get(bytes);
  if (!names) pairedHandSources.set(bytes, names = new Map());
  return names;
}

// Both public material names remain resolvable when the two packs supply the same DDS.
export function registerBetterHandsTextures(archives, bodyPath, body, handPath, hand) {
  let checked = comparedHandSources.get(body);
  if (!checked) comparedHandSources.set(body, checked = new WeakMap());
  let equal = checked.get(hand);
  if (equal === undefined) {
    equal = sameDdsBytes(body, hand);
    checked.set(hand, equal);
  }
  const arms = registeredHandNames(body), hands = registeredHandNames(hand);
  const bodyName = normalizeVfsPath(bodyPath), handName = normalizeVfsPath(handPath);
  const armId = arms.get(bodyName) ?? (equal ? hands.get(handName) : null) ?? {};
  arms.set(bodyName, armId);
  hands.set(handName, equal ? armId : hands.get(handName) ?? {});
  registerBetterBodiesRaceTexture(archives, bodyPath, body);
  registerBetterBodiesRaceTexture(archives, handPath, hand);
}

// The return-route experiment opts in before this module loads. Normal play keeps RGBA.
const compactCharacterTextures = globalThis.__pgCompactCharacterTextures === true;
const betterBodiesTextureBasename = (path) => String(path || '')
  .replaceAll(String.fromCharCode(92), '/').split('/').pop().toLowerCase();
const BETTER_BODIES_FEMALE_SKIN_TONES = Object.freeze({
  br: [1.06, 0.91, 0.84], de: [0.73, 0.70, 0.88],
  he: [1.10, 0.94, 0.72], im: [1.04, 0.87, 0.78],
  no: [1.00, 0.98, 0.94], or: [0.70, 0.88, 0.62],
  rg: [0.92, 0.70, 0.54], we: [0.96, 0.82, 0.66],
});
const femaleSkinToneOf = textureFile => /b[bnu]_skinf_(br|de|he|im|no|or|rg|we)\.(?:dds|tga|targa|bmp)$/i.exec(   // NUDITY-SYNC: the variant names; the HD skins (h*) are coloured per race by their own authors
    String(textureFile || '').replaceAll(String.fromCharCode(92), '/'))?.[1]?.toLowerCase();
function tintBetterBodiesFemaleSkin(image, textureFile) {
  const raceKey = femaleSkinToneOf(textureFile);
  if (!raceKey || !image?.mips?.length) return image;
  const tone = BETTER_BODIES_FEMALE_SKIN_TONES[raceKey];
  if (!tone || raceKey === 'no') return image;
  for (const mip of image.mips) {
    const rgba = mip?.rgba;
    if (!rgba) continue;
    for (let i = 0; i + 3 < rgba.length; i += 4) {
      if (rgba[i + 3] === 0) continue;
      rgba[i] = Math.min(255, (rgba[i] * tone[0] + 0.5) | 0);
      rgba[i + 1] = Math.min(255, (rgba[i + 1] * tone[1] + 0.5) | 0);
      rgba[i + 2] = Math.min(255, (rgba[i + 2] * tone[2] + 0.5) | 0);
    }
  }
  return image;
}
/** Registers the skin's bytes under its basename; answers whether they CHANGED (BB-ONCE: the same file's bytes again -
 *  a view of the buffer the fetch memo already holds - keep the decoded picture). */
export function registerBetterBodiesRaceTexture(archives, texturePath, textureBytes) {
  const basename = betterBodiesTextureBasename(texturePath);
  const prev = betterBodiesTextureBytes.get(basename);
  const changed = !prev || prev.buffer !== textureBytes.buffer || prev.byteOffset !== textureBytes.byteOffset || prev.byteLength !== textureBytes.byteLength;
  betterBodiesTextureBytes.set(basename, textureBytes);
  if (changed) {
    if (prev) uncutTextureSources.delete(prev.buffer);
    uncutTextureSources.delete(textureBytes.buffer);
    for (const cache of [TEXTURE_CACHE, PENDING_TEXTURES]) {
      for (const key of cache.keys()) if (key.toLowerCase().endsWith(basename)) cache.delete(key);
    }
  }
  let adapter = archives.find((archive) => archive.__betterBodiesRaceTexture);
  if (!adapter) {
    adapter = {
      __betterBodiesRaceTexture: true,
      has: (path) => betterBodiesTextureBytes.has(betterBodiesTextureBasename(path)),
      loaded: () => true,
      load: async () => null,
      get: (path) => betterBodiesTextureBytes.get(betterBodiesTextureBasename(path)) ?? null,
    };
    archives.push(adapter);
  }
  return changed;
}

import { decodeTextureOffThread, prioritizeTextureDecode } from '../formats/morrowind/mwTextureClient.js';   // MW-TEXTHREAD: the preload's decodes, in the pool
import { diffuseAt, emissiveAt } from '../formats/morrowind/mwNifMesh.js';   // MWT2: the emission the pass has always resolved and never read
import { fpLightingOn } from './fpsWeapon.js';   // MAC-P: the first-person lighting switch, shared with the classic sprite it stands in for
import { createParticleSystem, packParticleQuads, particleDrawState, affineOfTransform, affineMul, affineApply, affineScale } from '../formats/morrowind/mwParticles.js';   // MAC-Q: the torch's flame, and any other particle system a part carries
import { boneSourcesFor, resolveHolsterParts, holsterPartPaths, holsterHidden, HOLSTER_SLOTS } from '../systems/weaponSheathing.js';   // WS1
import { fitCloakOver, applyPreparedCloakFit, fitStowedGear, followCloak, CLOAK_STILL_POSES, CLOAK_ANIMATED_FIT_POSES, HIP_PITCH_LIMIT, CLOAK_PUSH_LIMIT, SLUNG_MOVE_LIMIT } from '../formats/morrowind/mwCloakFit.js';   // MW-CLOAK1: the cloak over what the body wears, stowed gear against it; AUDIT MW-CLOAK: and going with it
import { createCloakPhysics, stepCloakPhysics, poseSolvedCloth } from '../formats/morrowind/mwCloakPhysics.js';
import { cloakColliders, foldClothPoseBounds } from '../formats/morrowind/mwCloakColliders.js';   // CLOAK-CONTACT
import { isCloakSlot, ownCloakFor, isOutfitSlot, isSimplyCloakModel } from '../characters/ownModels/ownClothingModels.js';   // MW-CLOAK1; AUDIT MW-CLOAK: and its picture; AUDIT MW-FOLK1: an outfit's add, by its label
import { injectSkeletonNodes } from '../formats/morrowind/mwSkin.js';   // WS1: the dry injection the holster's bone probe runs
// MAP3: THE HELD SHEET - the pose deltas over the idle, the paper piece
// the hands hold, and where its corners land on the composite
import { deltaTracks, heldSampler, paperPiece, refreshPaperSource, projectPaperCorners, normaliseHeldPose, HELD_POSE_DEFAULT } from './heldPose.js';
import { farthestVertexIndex, posedVertex, viewOffsetOf, worldPointOf } from './rigMuzzle.js';   // AUDIT FIELD-GUN-MW F2: where the barrel ends, off the posed piece
import { firstPersonLens, stepAxePlacement, axeReadyHold } from './weapon/axeViewPlacement.js';
import { armKickMatrix } from './gun/gunFeel.js';   // MW-GUN-FEEL: the gun's recoil and reload, as one pose over the viewmodel
import { rifleStanceStep } from './gun/rifleStance.js';   // RIFLE-STANCE: a long gun held in the hands - the low ready, the aim
import { applyGunStance } from './gun/gunHold.js';   // PISTOL-STANCE: the hold by the gun's kind - the rifle's or the pistol's
import { createHipLantern, HIP_LANTERN_HEIGHT } from '../systems/lanternSwing.js';   // HT-WAIST: the one swing law both bodies feed (BODY-MOTION: its rider moved there); HT-WAIST-SIZE: the one height they hang
import { createBodyWeight } from '../characters/bodyMotion/bodyWeight.js';   // BODY-WEIGHT: the trunk's answer to the body's mass and acceleration
import { createBodyMotion, motionWord } from '../characters/bodyMotion/bodyMotion.js';   // BODY-MOTION: the third-person body's gait, carry and blows
import { shieldGuardStance, carriesShield, isHandShieldSlot, shieldBashHold } from './shieldGuard.js';   // SHIELD-GUARD: the fists behind a shield - the stance, the bash
import { createLeftArmLayer, leftArmPlan, leftArmModeOf, loopWindow } from './leftArmLayer.js';   // LEFT-ARM: the shield's and the free hand's arm over the clip, by weight
import { guardMovementGroup, armedUpperPlan, fistStanceType } from './guardLocomotion.js';   // SHIELD-RUN-LEGS: the stance's legs, the armed upper body
import { createLowerBodyLayer, lowerBodyBones, upperBodyBones, withMirrorLocomotion } from './lowerBodyLayer.js';   // LOWER-BODY: the legs under a blow keep the stride (rule 26)
import { settleIdle, createTurnGate, blendSourceOf, createMoveGrace, carriesBlend } from './idleSettle.js';   // IDLE-SETTLE: a stop lands the idle where its legs are quiet
import { createFpInertia } from './fpInertia.js';   // FP-INERTIA: the first-person hands carry weight
import { createLoopSeam } from './loopSeam.js';   // LOOP-SEAM: a loop's stop carried to its start
import { hitResponse } from './hitResponse.js';   // HIT-RESPONSE: the striking arm's hitstop
import { BLOW_FLOW, CALM, holdFor, calmBlowPlan, driftRate, recoverRate, poseKindOf, blowBlendSeconds, blendWeightAt, flowStyle, createVariantCycle, bashesNow, stopsMoving, stopWeightAt } from './blowFlow.js';   // BLOW-FLOW: the window after a blow, the blends; MW-PACE2: the player's calm pace; SHIELD-BASH: in turn
import { spinePitchFactor, spineAimSlot } from './spineAim.js';   // BOW-AIM: the third-person body's ranged aim follows the look
import { vfxOf, createVfx, vfxCapacity, vfxTextures } from '../formats/morrowind/mwVfx.js';   // MW-SPELLFX1: an effect mesh, running
import { spellFxPlan } from '../formats/morrowind/mwSpellFx.js';   // MW-SPELLFX1: which visuals a spell wears
import { effectSchool } from '../systems/spellcost.js';   // MW-SPELLFX1: a family the mapping does not name is drawn as its school
import { createVfxGpu } from '../render/vfxGpu.js';   // MW-SPELLFX1: an effect's streams on the GPU
import { validCastRate } from '../systems/castSpeed.js';   // CAST-SPEED: the rate a cast is handed, made safe
import { skinLayout, morphSkinLayout, skinSamePieces, packSkinStream, writeSkinPalette, skinnedVertex, restreamMovedRows } from '../formats/morrowind/mwGpuSkin.js';   // MWNPC1: the third body's skin, on the GPU
import { pageParam } from '../systems/pageQuery.js';   // MWNPC1: the GPU skin's bisect door
import { t } from '../systems/textManager.js';   // L10N4: AUDIT MW-FOLK1's note in the player's language

// MW-LOAD (2026-09-08, Mac: "improve the load time when Morrowind assets
// are enabled"): THE ARCHIVE IS OPENED, NOT READ, AND THIS FILE IS ITS
// ONE READER.
//
// Every boot used to pull each stored .bsa out of IndexedDB as one whole
// ArrayBuffer - 150-300 MB apiece, three of them on a retail set, one to
// three seconds each measured - and hold them for the session, so that
// this file could read a few dozen entries out of them. dataSource now
// OPENS each archive off its stored Blob (MwBsaFile.open): the directory
// arrives by range, and an ENTRY's bytes arrive by range when somebody
// loads them.
//
// What that costs this file is one law. `get` is still synchronous and
// still answers what is in hand - the contract every reader here already
// speaks - but on a lazily opened archive it THROWS ("not loaded - await
// load(path) first") for an entry nobody asked for. So every synchronous
// read below is now preceded, IN THE SAME FUNCTION, by the load that
// brings its bytes in, and the two helpers here are the whole mechanism.
// There is no second copy of the `find` law in any preload: the archive
// a path is loaded from is the archive it is read from, by construction.
//
// The resident archives - every test fixture's {has, get} duck, the
// loose-file archive, a whole-buffer MwBsaFile - answer `loaded` true for
// everything they carry and `load` out of memory, so one body of code
// drives both and no fixture had to move.

/** MW-LOAD: bring in every path the archives carry, through the SAME
 *  `find` law the synchronous read uses - the first archive whose `has`
 *  answers owns the path. Deduped and CONCURRENT: one lazy entry is a
 *  ranged read of about a millisecond, and forty of them in a row is
 *  forty round trips, which is the load time this whole change is about.
 *  Never throws - a path that will not load is reported by the read that
 *  follows, in that read's own words. An archive with no `load` door is
 *  already resident, which is the old two-door duck. */
export async function loadFromArchives(archives, paths, urgent = false) {   // LOAD-STALL 4: `urgent` - the player's, ahead of the street's
  const seen = new Set();
  const jobs = [];
  for (const path of paths ?? []) {
    if (!path || seen.has(path)) continue;
    seen.add(path);
    const arc = (archives ?? []).find((a) => a.has(path));
    if (!arc || typeof arc.load !== 'function') continue;
    if (typeof arc.loaded === 'function' && arc.loaded(path)) continue;
    jobs.push(archiveRead(() => arc.load(path), urgent).catch(() => null));
  }
  if (jobs.length) await Promise.all(jobs);
}

// Same-path aliases collapse first. Compare rendered geometry across the remaining files.
function rangeHairMips(mips, slot, color, material, prepared) {
  if (slot !== 'hair' || !color || !hairMaterialCanTint(material)) return mips;
  return prepared?.get(mips) ?? hairColorMips(mips, slot, color, material);
}

async function appearanceHairChoices(archives, records, female) {
  const choices = distinctAppearanceModels(records);
  const paths = new Map(records.map(record => [record.id, normalizeBsaPath(`meshes/${record.model}`)]));
  await loadFromArchives(archives, [...new Set(paths.values())], true);
  const groups = new Map();
  for (const choice of choices) {
    const path = paths.get(choice.id);
    let key;
    try {
      const bytes = archives.find(archive => archive.has(path))?.get(path);
      const geometry = await prepareHairGeometry(bytes);
      if (!female && geometry.textures.some(file => femaleHairAsset(file))) continue;
      key = geometry.key;
    } catch { continue; }
    const existing = groups.get(key);
    if (existing) existing.aliases.push(...choice.aliases);
    else groups.set(key, { ...choice, bald: !key });
  }
  return [...groups.values()];
}

const npcHairPalettes = new WeakMap();
async function npcHairOf(archives, parts, race, female, walk, beast) {
  if (!walk || beast || /^(argonian|khajiit)$/i.test(race)) return null;
  const profile = spriteHeadProfile(walk.spriteArchive, race, female);
  const picturedHair = profile?.hairs ?? (female && race === 'breton' && walk.hairColor === '#d7ae68' ? ['02'] : null);
  const crowd = Number.isSafeInteger(walk.crowdFace);
  if (picturedHair && !crowd) {
    const has = archiveHas(archives);
    const candidates = spriteHeadRecords(facePools(parts, race, female).hairs, picturedHair, 'hair')
      .filter(p => p.model && has(normalizeBsaPath('meshes/' + p.model)));
    if (candidates.length) return { id: candidates[walk.hair % candidates.length].id, color: profile?.color ?? walk.hairColor };
  }
  let palettes = npcHairPalettes.get(parts);
  if (!palettes) npcHairPalettes.set(parts, (palettes = new Map()));
  const sex = !!female;
  const key = String(race).toLowerCase() + (sex ? ':female' : ':male');
  if (!palettes.has(key)) {
    const has = archiveHas(archives);
    const pool = facePools(parts, race, sex);
    const records = pool.hairs.filter(record => record.model && has(normalizeBsaPath('meshes/' + record.model)));
    const headCount = crowdHeadPool(pool.heads, has).length || 1;
    palettes.set(key, appearanceHairChoices(archives, records, sex).then(choices =>
      ({ choices: choices.filter(choice => !choice.bald), headCount })).catch(() => {
      palettes.delete(key);
      return { choices: [], headCount };
    }));
  }
  const { choices, headCount } = await palettes.get(key);
  let hair = walk.hair;
  if (crowd) {
    // Enumerate head/hair pairs without replacement, even for equal-sized pools.
    // Each new head also advances the hair so adjacent walkers vary in both.
    hair = Math.floor(walk.crowdFace / headCount) + walk.crowdFace % headCount;
  }
  const choice = choices[hair % choices.length];
  if (!choice) return null;
  const colors = HAIR_SWATCHES.slice(1);
  const color = walk.hairColor ?? profile?.color ?? colors[(Math.imul(walk.hair ^ walk.head, 0x9e3779b1) >>> 0) % colors.length][0];
  return { id: choice.id, color };
}

/** LOAD-STALL 4 (the owner, 2026-10-28: "[mw] weapon swap Claymore in 102187 ms - ... meshes 36508, textures 65357"):
 *  EVERY ARCHIVE READ THROUGH ONE QUEUE, THE PLAYER'S FIRST. The reads went out all at once - the street's bodies' meshes
 *  and pictures, the warm-up's, the player's sword - and the browser holds six connections to the dev server (the
 *  packs' files) and its own line for the store's (the .bsa's ranges, the loose files): the sword's few reads stood
 *  behind hundreds. At most ARCHIVE_READS_NORMAL ordinary reads run at once and ARCHIVE_READS_MAX in all, so an urgent
 *  read always finds a place, and the urgent line is served first. */
export const ARCHIVE_READS_MAX = 6;
export const ARCHIVE_READS_NORMAL = 4;
export const ARCHIVE_READ_LEASE_MS = 15000;
const archiveReads = { running: 0, urgent: [], normal: [] };
export function archiveRead(read, urgent = false) {
  return new Promise((resolve, reject) => {
    (urgent ? archiveReads.urgent : archiveReads.normal).push({ read, resolve, reject });
    pumpArchiveReads();
  });
}
function pumpArchiveReads() {
  for (;;) {
    const line = archiveReads.urgent.length && archiveReads.running < ARCHIVE_READS_MAX ? archiveReads.urgent
      : archiveReads.normal.length && archiveReads.running < ARCHIVE_READS_NORMAL ? archiveReads.normal : null;
    if (!line) return;
    const job = line.shift();
    archiveReads.running++;
    // LOAD-HOLD: a read that never answers gives its place back after ARCHIVE_READ_LEASE_MS and is answered as failed
    // (its caller reads a miss and says so; the read, if it lands later, is in the archive for the next load) - one
    // stalled read held its place for ever, and a few of them held every read behind them
    let settled = false;
    const done = () => { if (settled) return false; settled = true; clearTimeout(lease); archiveReads.running--; pumpArchiveReads(); return true; };
    const lease = setTimeout(() => { if (done()) job.reject(new Error('archive read timed out')); }, ARCHIVE_READ_LEASE_MS);
    /** @type {any} */ (lease)?.unref?.();
    let p;
    try { p = Promise.resolve(job.read()); } catch (e) { p = Promise.reject(e); }
    p.then((v) => { if (done()) job.resolve(v); }, (e) => { if (done()) job.reject(e); });
  }
}
/** Test seam: the queue's state. */
export const _archiveReadState = () => ({ running: archiveReads.running, urgent: archiveReads.urgent.length, normal: archiveReads.normal.length });

/** MW-LOAD: `find`, asserting the bytes are in hand. A path no archive
 *  carries answers null exactly as `find` does, and every caller already
 *  reports that as "not in your archives". A path an archive DOES carry
 *  and has not loaded is a missed preload - a defect in this file - and
 *  it is named here, with the path, rather than left to surface as a
 *  bare throw from inside MwBsaFile.get two frames down. */
function findLoaded(archives, path) {
  const arc = (archives ?? []).find((a) => a.has(path));
  if (arc && typeof arc.loaded === 'function' && !arc.loaded(path)) {
    throw new Error(`MW-LOAD: ${path} was read before it was loaded - the preload that covers this read missed it`);
  }
  return arc;
}

/** MW-LOAD: the texture bytes collectArmTextures reads synchronously.
 *  It walks rule 36's OWN ladder - correctTexturePath over the same
 *  `exists` probe, which is a DIRECTORY question and needs no bytes at
 *  all - and loads whatever the ladder lands on. A texture the archives
 *  do not carry loads nothing and stays the magenta warning image, which
 *  is collectArmTextures' own answer and not a new one. Skips what the
 *  decode memo already holds, so a rebuild loads nothing twice.
 *
 *  MW-TEXTHREAD: and it DECODES them, off this thread and several at
 *  once (formats/morrowind/mwTextureClient.js - the same decoder in a pool of
 *  workers), into the same generation memo collectArmTextures reads, so
 *  its synchronous decode finds every texture already answered. Only an
 *  image or the decoder's refusal is kept here (AUDIT MW-TEXTHREAD F4);
 *  a file the ladder cannot find is left for collectArmTextures to
 *  answer with the warning image and its reason, exactly as it always
 *  has. Without a generation there is no memo to fill, and
 *  collectArmTextures decodes as before. */
/** The largest texture a pixelated or distant body samples. A body's own memo key carries it (textureGen), so a capped
 *  body and a full one resolve their own mip levels. */
export const CHAR_TEXTURE_MAX = 1024;
const TEXTURE_CAP = /#tex(\d+)$/;
/** The texture memo's generation for a body capped at `max` (null or 0: the full file). */
export const textureGen = (gen, max) => (gen !== null && max > 0 ? `${gen}#tex${max}` : gen);
// A capped request that still reads the complete file can share its decode with the full-size body.
let uncutTextureSources = new WeakMap();
function uncutTextureSlot(arc, raw, bytes, gen, file, path) {
  if (gen == null || !raw?.buffer || typeof WeakRef !== 'function') return null;
  const pair = arc.__betterBodiesRaceTexture && path.endsWith('.dds') ? pairedHandSources.get(raw)?.get(path) : null;
  if (bytes !== raw && !pair) return null;
  const race = femaleSkinToneOf(file);
  if (race && race !== 'no') return null; // The synchronous collector may tint these pixels in place.
  // External archives can refill one scratch buffer. Only stable owners may intern across role keys.
  const owner = arc.__betterBodiesRaceTexture ? betterBodiesTextureBytes : arc.immutableEntryOwner;
  if (!owner || (typeof owner !== 'object' && typeof owner !== 'function')) return null;
  const source = pair ?? raw.buffer;
  let owners = uncutTextureSources.get(source);
  if (!owners) uncutTextureSources.set(source, owners = new WeakMap());
  let slots = owners.get(owner);
  if (!slots) owners.set(owner, slots = new Map());
  const generation = bytes === raw ? String(gen).replace(TEXTURE_CAP, '') : String(gen);
  const key = pair ? generation : JSON.stringify([generation, path, raw.byteOffset, raw.byteLength]);
  let slot = slots.get(key);
  if (!slot) slots.set(key, slot = { image: null, decode: null });
  return slot;
}
const textureCapOf = (gen) => Number((typeof gen === 'string' && TEXTURE_CAP.exec(gen)?.[1]) || 0);
/** A texture's bytes as its body reads them: a DDS cut to the generation's cap, anything else as it is. */
const cappedTexture = (path, bytes, gen) => {
  const max = textureCapOf(gen);
  return max > 0 && /\.dds$/i.test(path) ? ddsAtMost(bytes, max) : bytes;
};
/** A garment's colour is its picture's average: a 256 level measures it as the 2048 one does, at a sixtieth of the decode. */
const CLOTH_COLOUR_TEXTURE_MAX = 256;
const colourBytes = (path, bytes) => (/\.dds$/i.test(path) ? ddsAtMost(bytes, CLOTH_COLOUR_TEXTURE_MAX) : bytes);
/** The rig's texture generation: the build's, with the body's cap. */
const texGenOf = (token, gen) => token?.catalog?.texGen ?? gen;
export async function preloadArmTextures(pieces, archives, gen = null, urgent = false) {   // LOAD-STALL 3: `urgent` - the player's rig, ahead of the NPCs' in the pool
  const requestedGeneration = memoGen;
  const paths = [];
  const want = [];   // MW-TEXTHREAD: [file, path] - the memo is keyed by the file the piece names
  const seen = new Set();
  const exists = (p) => archives.some((a) => a.has(p));
  for (const piece of pieces ?? []) {
    const file = piece.material && piece.material.textureFile;
    if (!file || seen.has(file)) continue;
    seen.add(file);
    if (gen !== null && TEXTURE_CACHE.has(`${gen}:${file}`)) continue;
    const path = correctTexturePath(file, exists);
    paths.push(path);
    want.push([file, path]);
  }
  await loadFromArchives(archives, paths, urgent);
  if (gen === null || requestedGeneration !== memoGen) return;
  await Promise.all(want.map(([file, path]) => {
    const key = `${gen}:${file}`;
    if (TEXTURE_CACHE.has(key)) return;
    const pending = PENDING_TEXTURES.get(key);
    if (pending) {
      if (urgent) prioritizeTextureDecode(pending.decode);
      return pending.done;
    }
    const arc = archives.find((a) => a.has(path));
    if (!arc || (typeof arc.loaded === 'function' && !arc.loaded(path))) return;   // collectArmTextures says why
    // Every body waiting for this generation and authored texture shares one mip chain.
    // Replacing a skin or the data generation detaches its old job before it can publish.
    const job = { decode: null, done: null };
    PENDING_TEXTURES.set(key, job);
    job.done = (async () => {
      let shared = null;
      try {
        const raw = arc.get(path), bytes = cappedTexture(path, raw, gen);
        shared = uncutTextureSlot(arc, raw, bytes, gen, file, path);
        let image = shared?.image?.deref();
        if (!image) {
          job.decode = shared?.decode ?? decodeTextureOffThread(path, bytes, { urgent, compactOpaque: compactCharacterTextures });
          if (shared) {
            if (urgent && shared.decode) prioritizeTextureDecode(job.decode);
            shared.decode = job.decode;
          }
          image = await job.decode;
          if (shared) {
            const collected = shared.image?.deref();
            if (collected) image = collected;
            else shared.image = new WeakRef(image);
          }
        }
        if (PENDING_TEXTURES.get(key) === job && !TEXTURE_CACHE.has(key)) TEXTURE_CACHE.set(key, { ok: true, path, image });
      } catch (err) {
        if (err?.decoderError && PENDING_TEXTURES.get(key) === job && !TEXTURE_CACHE.has(key)) {
          TEXTURE_CACHE.set(key, { ok: false, path, error: err.message, image: warningImage() });
        }
      } finally {
        if (shared && shared.decode === job.decode) shared.decode = null;
        if (PENDING_TEXTURES.get(key) === job) PENDING_TEXTURES.delete(key);
      }
      // An older body's synchronous collector also needs the replacement pixels.
      return PENDING_TEXTURES.get(key)?.done;
    })();
    return job.done;
  }));
}

/** MW-LOAD: the stage clock. performance.now() where there is one (every
 *  browser and Node 16+), Date.now() as the floor. */
const mwNow = () => (typeof performance !== 'undefined' && performance && typeof performance.now === 'function'
  ? performance.now() : Date.now());

/** WEAPON-FIRST (the owner, 2026-10-28: a weapon's first equip "может и вовсе не прогрузиться"): a hand whose swap
 *  failed is asked again SWAP_RETRY_MAX times, SWAP_RETRY_MS further apart each time, then left as the card says. */
export const SWAP_RETRY_MAX = 3;
/** TEXTURE-HEAL: how many times, and how far apart (times the try), a picture that did not come is asked for again. */
export const TEXTURE_HEAL_TRIES = 3;
export const TEXTURE_HEAL_MS = 2000;
export const SWAP_RETRY_MS = 1500;
export function swapRetryDue(token, key, now = mwNow()) {
  const f = token?.weaponFailTry;
  return !!f && f.key === key && f.tries < SWAP_RETRY_MAX && now - f.at >= SWAP_RETRY_MS * f.tries;
}

/** WEREWOLF1 (2026-09-26, Mac: "it's the 3d model" - "it needs to be imported if its not"): THE WEREWOLF'S TWO
 *  SKELETONS, files/settings-default.cfg [Models] wolfskin and wolfskin1st. They ship with Bloodmoon, so a player
 *  with Bloodmoon.bsa attached has them; without it the build refuses at the skeleton, and the transformed player
 *  stands as Eye Of The Beholder's lycanthrope and the classic claws, as before. */
export const WOLFSKIN = 'meshes/wolf/skin.nif';
export const WOLFSKIN_1ST = 'meshes/wolf/skin.1st.nif';

/** Rule 6's table, as a decision rather than a list. The werewolf was out
 *  of scope here until WEREWOLF1 (it ships with Bloodmoon, and Part VI
 *  records it ABSENT from a vanilla archive). Daggerfall's Khajiit and Argonian reach the beast
 *  arm through the RADT bit (mwRaceId spells them as the ESM does) - a
 *  peer's body drives it from the wire (MWBODY1). A skeleton this archive lacks is REPORTED, never
 *  silently swapped: a silent fallback here is how an empty view got
 *  called a working one for four releases. */
export function fpSkeletonPath({ female = false, beast = false, werewolf = false } = {}) {
  // WEREWOLF1: getActorSkeleton asks for the werewolf FIRST, whatever the sex or the race (actorutil.cpp:23-24) -
  // [Models] wolfskin1st. The x-form (xskin.1st.nif) is correctActorModelPath's, when its .kf is there.
  if (werewolf) return WOLFSKIN_1ST;
  if (beast) return 'meshes/base_animkna.1st.nif';
  if (female) return 'meshes/base_anim_female.1st.nif';
  return 'meshes/xbase_anim.1st.nif';
}

/** MW-D24: rule 6's OTHER column - the THIRD-PERSON skeleton the same
 *  actor walks on (getActorSkeleton's !firstPerson branch,
 *  actorutil.cpp:8-19, through settings-default.cfg [Models]
 *  baseanim/baseanimfemale/baseanimkna). The werewolf asked first here
 *  too (WEREWOLF1): [Models] wolfskin. */
export function tpSkeletonPath({ female = false, beast = false, werewolf = false } = {}) {
  if (werewolf) return WOLFSKIN;   // WEREWOLF1: [Models] wolfskin (actorutil.cpp:12-13)
  if (beast) return 'meshes/base_animkna.nif';
  if (female) return 'meshes/base_anim_female.nif';
  return 'meshes/base_anim.nif';
}
/** Rule 6 again: the first-person animation source sits beside it. This
 *  is the BASE source every first-person actor gets (mXbaseanim1st with
 *  its extension swapped); MW-D14 added the SECOND one a female or beast
 *  actor also gets - see fpAnimSources. */
export const FP_CLIP_PATH = 'meshes/xbase_anim.1st.kf';

/** Rule 9's BASE, which the weapon's short group is suffixed onto:
 *  "idle" + "1h" = "idle1h". MW-D12 retired the hardcoded 'Idle' - a
 *  constant group is a constant STANCE, and the arm held a bare-handed
 *  idle with a longsword drawn. */
export const FP_IDLE_BASE = 'idle';
/** MW-D52: THE SNEAK IDLE. refreshIdleAnims takes the idle STATE, not a
 *  constant base: CharState_IdleSneak names "idlesneak" (and IdleSwim
 *  "idleswim", out of scope with the swim family), and only the plain
 *  CharState_Idle takes the weapon's short suffix and rule 10's 2-5
 *  loops - "idlesneak" has no "idlesneak1h" in any .kf and loops until
 *  told to stop. The state is sneaking and NOT in a jump (the jump owns
 *  the air); a rig whose sources carry no such group idles plain, which
 *  is what hasAnimation's miss does in the reference. The first-person
 *  .kf has no sneak idle - the arms sink by rule 32(a) instead - so the
 *  base changes nothing there; the THIRD-PERSON body, which shares the
 *  machine, is what stood upright while sneaking. */
/** MW-D51 / AUDIT MW-TORCH F1: NpcAnimation::updateCarriedLeftVisible,
 *  verbatim - `return !(getWeaponType(weaptype)->mFlags & TwoHanded)`.
 *  The first cut paired the bit with the class ("a real weapon"), so a
 *  readied spell and drawn fists kept the torch up; the reference
 *  hides the shield and the torch for BOTH (vanilla: ready magic and
 *  the shield vanishes), and the port's own flag table gives them the
 *  bit for exactly that reason. The rule is one line and it is the
 *  reference's line. */
export const carriedLeftVisible = (type) => !(weaponFlags(type) & MW_TWO_HANDED);
export const FP_IDLE_SNEAK = 'idlesneak';
/** MW-D51: the carried light's group - base_anim.kf's "Torch", played on the left arm. */
export const TORCH_GROUP = 'torch';
export function idleBaseFor({ sneaking = false, inJump = false, hasGroup = () => false, type = MW_WEAPON_TYPE.None } = {}) {
  // SNEAK-STANCE: a crouch the rig has for the drawn stance (sneakIdleGroup) is a crouch too
  return sneaking && !inJump && sneakIdleGroup(type, hasGroup) ? FP_IDLE_SNEAK : FP_IDLE_BASE;
}

/**
 * MW-D12 / RULE 10, and the arithmetic is worth spelling out because the
 * comment and the code count DIFFERENT THINGS.
 *
 *   numLoops = 1 + Misc::Rng::rollDice(4, prng);   character.cpp:808-810
 *   // play until the Loop Stop key 2 to 5 times, then play until the Stop key
 *
 * `rollDice(max)` is `uniform_int_distribution<int>(0, max - 1)`, so
 * numLoops is 1..4 - and that is the number of WRAPS, each of which costs
 * one decrement in advanceClip. One wrap is two traversals, so 1..4 wraps
 * is the comment's 2 to 5 plays. A port that reads "2 to 5" off the
 * comment and writes `2 + rollDice(4)` idles half again as long as
 * Morrowind does, which is the kind of error no screenshot can show.
 *
 * AND IT IS CONDITIONAL. numLoops starts at uint32 max - effectively
 * forever - and only becomes the dice roll when the actor HAS a weapon
 * short group (:800-812). A sheathed arm idles without end; a drawn one
 * runs to its stop key every few seconds. That condition is rule 10's
 * real content and the reason it is a first-person rule at all.
 */
export const FP_IDLE_LOOPS = () => 1 + Math.floor(Math.random() * 4);

/**
 * RULE 8's ANIMATION weapon type, which is NOT the item in your hand.
 *
 * `mWeaponType` is `ESM::Weapon::None` while nothing is drawn - the bare
 * "idle" group, no short suffix, and rule 10's endless loop - and it
 * becomes HandToHand the moment empty fists are RAISED (getWeaponType
 * returns HandToHand for an empty hand in a drawn stance, weapontype.cpp).
 * So the same empty hand is two different animation states, and the port
 * has both: playerWeapon.sheathed is the switch.
 *
 * Getting this wrong is not subtle: a sheathed player would idle in
 * "idlehh" with fists up, which is Morrowind's ready stance played while
 * Daggerfall says the weapon is away.
 */
export function animWeaponType(mwType, sheathed, spellReady = false) {
  // MW-D39 (Mac: Morrowind's spellcasting animations): A READIED SPELL IS
  // A STANCE. In the reference the spell is a WEAPON TYPE - Spell(-1),
  // whose short group is "spell" and long group "spellcast" - and
  // getWeaponType returns it whenever a spell is readied, before any
  // equipped weapon is consulted (weapontype.cpp / character.cpp's
  // getActiveWeapon). Daggerfall readies a spell the same way, so the
  // port asks the same question in the same order. The SHEATHED test
  // still comes first: a readied spell with the weapon put away is the
  // caster's own empty hands, which is exactly what the spellcast
  // animation wants, so the spell stance survives it.
  if (spellReady) return MW_WEAPON_TYPE.Spell;
  if (sheathed) return MW_WEAPON_TYPE.None;
  return mwType === MW_WEAPON_TYPE.None ? MW_WEAPON_TYPE.HandToHand : mwType;
}

/** CharacterController::UpperBodyState (character.hpp:107-117), in its own
 *  order. MW-D39 adds Casting, which the reference carries as
 *  UpperCharState_CastingSpell: the slice that reaches it is here now,
 *  so the member is no longer a lie the next reader has to disprove. */
export const UPPER_BODY = Object.freeze({
  None: 0,
  Equipping: 1,
  Unequipping: 2,
  WeaponEquipped: 3,
  AttackWindUp: 4,
  AttackRelease: 5,
  AttackEnd: 6,
  Casting: 7,
});

/** MW-D13: THE ORDER IS LOAD-BEARING, so these are numbers.
 *  `setAccurateAiming(mUpperBodyState > UpperBodyState::WeaponEquipped)`
 *  (character.cpp:1894) is a COMPARISON on this enum, and it is the only
 *  thing that decides whether the neck takes 0.75 of the look or all of
 *  it. A string enum cannot answer it. */
export const UPPER_BODY_NAME = Object.freeze(
  Object.fromEntries(Object.entries(UPPER_BODY).map(([k, v]) => [v, k])),
);

/**
 * Choose when a held 3D weapon is hidden during the first-person
 * unequip animation. Some animation packs omit the "unequip detach"
 * text key; in that case the weapon must remain visible through the
 * hand's return motion and disappear only when the section ends.
 */
export function unequipWeaponHideMode({ animationStarted, detachKeyTime, reversedEquipFallback = false }) {
  if (!animationStarted) return 'immediate';
  // A reversed equip clip has no unequip-detach marker semantics: its
  // equip-attach key is deliberately ignored while Unequipping, and the
  // weapon remains visible until the reverse section completes.
  if (reversedEquipFallback) return 'animation-end';
  return detachKeyTime >= 0 ? 'detach-key' : 'animation-end';
}

/**
 * Text keys only prove that a clip window exists; they do not prove that its
 * tracks move any bone in the active rig. A few KF providers ship valid
 * unequip markers around a static/foreign-rig window. Detect that before
 * accepting the window, so sheathing can fall back to the known-working
 * equip motion played backwards.
 */
export function animationWindowHasMotion(source, state, skeleton) {
  if (!state || !(state.stopTime > state.startTime)
    || typeof source?.trackMap?.get !== 'function' || !skeleton?.nodes) return false;

  const start = state.startTime;
  const span = state.stopTime - start;
  const sampleTimes = Array.from({ length: 9 }, (_, i) => start + span * i / 8);
  for (const [, node] of skeleton.nodes) {
    // A first-person KF can move a weapon attachment, root, or other
    // non-arm node while leaving the rendered hands static. That is not a
    // usable sheathing pose: the renderer's arm meshes are driven by the
    // left/right arm chain. Only let those tracks validate the unequip
    // window; otherwise setSheathed must use the known-working equip clip
    // in reverse instead of accepting a false-positive and snapping away.
    const boneName = String(node.name ?? '');
    if (!/(?:^|\s)[lr]\s+(?:clavicle|upper\s*arm|upperarm|fore\s*arm|forearm|hand|finger\d*)\b/i.test(boneName)) continue;
    const track = source.trackMap.get(boneName.toLowerCase());
    if (!track) continue;
    const times = new Set(sampleTimes);
    addClipKeyTimes(times, track, start, state.stopTime);
    const orderedTimes = [...times].sort((a, b) => a - b);
    let baseline = null;
    try {
      for (const time of orderedTimes) {
        const sample = sampleTrack(track, time);
        if (!baseline) { baseline = sample; continue; }
        const differs = (a, b, rotation = false) => {
          if (a == null || b == null) return a !== b;
          if (Array.isArray(a) && Array.isArray(b)) {
            if (a.length !== b.length) return true;
            if (rotation && a.length === 4) {
              const dot = a.reduce((sum, value, i) => sum + value * b[i], 0);
              const na = Math.hypot(...a), nb = Math.hypot(...b);
              return na > 0 && nb > 0 ? 1 - Math.min(1, Math.abs(dot) / (na * nb)) > 1e-5
                : a.some((value, i) => Math.abs(value - b[i]) > 1e-5);
            }
            return a.some((value, i) => Math.abs(value - b[i]) > 1e-5);
          }
          return Number.isFinite(a) && Number.isFinite(b)
            ? Math.abs(a - b) > 1e-5 : a !== b;
        };
        if (differs(baseline.rotation, sample.rotation, true)
          || differs(baseline.translation, sample.translation)
          || differs(baseline.scale, sample.scale)) return true;
      }
    } catch {
      // An unreadable track cannot establish that the window is animated.
    }
  }
  return false;
}

/** Choose a graceful first-person fallback when a provider has no unequip window. */
export function unequipActionPlan({ unequipStarted, equipStarted, detachKeyTime = -1 }) {
  if (unequipStarted) {
    return {
      kind: 'unequip',
      start: UNEQUIP_KEYS.start,
      stop: UNEQUIP_KEYS.stop,
      reversed: false,
      hideMode: unequipWeaponHideMode({ animationStarted: true, detachKeyTime }),
    };
  }
  if (equipStarted) {
    return {
      kind: 'reverse-equip',
      start: EQUIP_KEYS.start,
      stop: EQUIP_KEYS.stop,
      reversed: true,
      hideMode: unequipWeaponHideMode({ animationStarted: true, reversedEquipFallback: true }),
    };
  }
  return {
    kind: 'immediate',
    start: null,
    stop: null,
    reversed: false,
    hideMode: 'immediate',
  };
}

/** setAccurateAiming's argument, verbatim. Casting sits above
 *  AttackEnd in the reference's enum and is out of scope here, so the
 *  test is the same shape with one fewer state above the line. */
/** MW-D39: the spell's ATTACK TYPE, which names its key pair
 *  (character.cpp:1618-1636). Morrowind has three ranges; Daggerfall
 *  has five, and the two area forms cast like the point form they
 *  surround - an area at range is aimed, an area around the caster is
 *  not. */
export function spellAttackType(rangeType) {
  if (rangeType === 1) return 'touch';
  if (rangeType === 0 || rangeType === 3) return 'self';
  return 'target';
}

export const accurateAiming = (upper) => upper > UPPER_BODY.WeaponEquipped;

/** AnimState::getCompletion (animation.cpp:2160-2166) - the fraction of
 *  [startTime, stopTime] the playhead has covered. refreshIdleAnims
 *  feeds it straight back in as the next play's startPoint (:822-825),
 *  so a finished idle restarts AT ITS OWN END and the loop window
 *  immediately wraps it. That is not a bug being reproduced; it is why
 *  a re-armed idle does not visibly stutter back to the beginning.
 *
 *  MW-D33: the reference does NOT clamp the ratio, and a zero-length
 *  clip answers by whether it is still playing - `mPlaying ? 0.0f :
 *  1.0f` - a FINISHED zero-length clip is complete, not at its start.
 *  The port had clamped and answered 0 for both. */
export function clipCompletion(state) {
  if (!state) return 0;
  const span = state.stopTime - state.startTime;
  if (span > 0) return (state.time - state.startTime) / span;
  return state.playing ? 0 : 1;
}

/**
 * TWO-HANDS FIELD (Mac, of a pair in third person: "Both arms swing the same direction"): A STRIDE'S OTHER HALF - clip
 * `state`'s time half its repeating window on from `time` (its group's loop keys in `keys`, else the group's own start
 * to stop), or null with no window. One loop of a movement group is one whole stride - the hip sways once a loop
 * (systems/lanternSwing.js, `stride`) - so the right arm there is where the left arm swings now.
 */
export function strideOppositeTime(state, time = state?.time, keys = null) {
  if (!state || !Number.isFinite(time)) return null;
  // the window off the group's own keys, inside the block the state plays - never the state's running loop fields,
  // which take the loop stop only once it is crossed (a first loop read the whole group: the left arm jumped there)
  const keyIn = (name) => { for (const k of keys ?? []) if (k.text === `${state.group}: ${name}` && k.time >= state.startTime && k.time <= state.stopTime) return k.time; return NaN; };
  let a = keyIn('loop start'), b = keyIn('loop stop');
  if (!(b > a)) { a = state.startTime; b = state.stopTime; }
  const span = b - a;
  if (!(span > 0)) return null;
  return a + ((((time - a + span / 2) % span) + span) % span);
}

/** MW-PACE1: the fastest and the slowest a paced attack section runs (file seconds a second), and the least time
 *  left a section is fitted into - a blow already late finishes as fast as the cap lets it, never in one frame. */
export const BLOW_RATE_MAX = 12;
export const BLOW_RATE_MIN = 0.1;
export const BLOW_LEFT_MIN = 1 / 60;

/** MW-PACE1: a section's rate - its file span over the seconds left to it, held to the bounds. A span that is no
 *  span plays at 1 (it has nothing to fit). */
export function blowRate(span, left) {
  if (!(span > 0)) return 1;
  return Math.min(BLOW_RATE_MAX, Math.max(BLOW_RATE_MIN, span / Math.max(left, BLOW_LEFT_MIN)));
}

/**
 * THE RELEASE'S START POINT, resolved against the file's own key times.
 *
 * Split out of the runtime so it can be pinned without a GPU: it is the
 * three getTextKeyTime calls of character.cpp:1767-1783 and nothing else.
 * Every one of them is a PREFIX lookup that answers -1 when the key is
 * absent (rule 46), and releaseStartPoint's ordering tests are what
 * filter that - no sentinel test anywhere, exactly as the reference.
 */
export function releaseSkip(keys, group, attackType, strength) {
  const k = attackKeys(attackType, strength);
  const keyTime = (name) => getTextKeyTime(keys, `${group}: ${name}`);   // (not `t` - the text core's, imported here)
  return releaseStartPoint(strength, {
    minAttackTime: keyTime(k.minAttack),
    maxAttackTime: keyTime(k.maxAttack),
    minHitTime: keyTime(k.minHit),
    hitTime: keyTime(k.hitKey),
  });
}

/**
 * RULE 54, AND THE PORT MAPPER IS GONE.
 *
 * MW-D8 shipped an invented framing - fit the arm's clip bounds into a
 * fixed span, push it ARM_FORWARD metres ahead of the eye and ARM_DROP
 * below it, cast the lens down by a constant - and its own comment said
 * it was "a PORT DECISION, not a claim of parity" and that rule 54 was
 * the authentic answer. Mac's screenshot is what that decision looks
 * like on retail data: two forearms adrift at the horizon, detached,
 * wrong scale, wrong angle.
 *
 * The authentic law needs no framing at all, because the camera is
 * INSIDE THE RIG:
 *
 *   mTrackingNode = getNode("Camera") ?? getNode("Head")   camera.cpp:353
 *   position      = that node's world translation, and in first person
 *                   NO height term at all                  camera.cpp:96
 *   orientation   = the PLAYER's look                      camera.cpp:127
 *   the neck takes 0.75 of the pitch              npcanimation.cpp:719
 *   first person field of view = 60.0            settings-default.cfg
 *
 * Everything else follows. The arms sit where Morrowind authored them
 * relative to that node, at whatever scale the file uses, because the
 * camera and the arms are in the same rig. There is no metre to convert
 * into and no span to fit - which is why the invented version could
 * never have been made right by tuning its constants.
 *
 * AND THE BASIS CHANGE NOTHING IN THE CHAIN EVER MADE. A Morrowind NIF
 * is Z-UP with +Y forward; this renderer is Y-UP with -Z forward.
 * Neither the reader, the flattener, the assembly nor the pass converted
 * between them, so the rig was drawn lying on its side and pointing away
 * from the viewer - which is exactly the two end-on forearms in the
 * screenshot. The fit-to-span framing then scaled whatever bounds that
 * produced and landed it "plausibly", which is how a 90-degree error
 * survived three probes and a mutation campaign: every assertion was in
 * MODEL space, and model space cannot see the frame it is drawn in.
 */
export const NIF_TO_PASS = trs(0, 0, 0, -90, 0, 0);

/** COATS3D: two sprite-law boxes ({ center, halfW, halfH } - a vertical half-height and an azimuth-safe horizontal
 *  radius about the centre) as the one box that holds both: the rider's and the horse's, for the one picture. */
export function spriteBoxUnion(a, b) {
  const lo = Math.min(a.center[1] - a.halfH, b.center[1] - b.halfH), hi = Math.max(a.center[1] + a.halfH, b.center[1] + b.halfH);
  // the horizontal centre: midway along the line through both, the radius that reaches the far side of each
  const dx = b.center[0] - a.center[0], dz = b.center[2] - a.center[2], d = Math.hypot(dx, dz);
  let cx = a.center[0], cz = a.center[2], r = a.halfW;
  if (d + b.halfW <= a.halfW) { /* a holds b */ }
  else if (d + a.halfW <= b.halfW) { cx = b.center[0]; cz = b.center[2]; r = b.halfW; }
  else {
    r = (d + a.halfW + b.halfW) / 2;
    const k = (r - a.halfW) / (d || 1);
    cx = a.center[0] + dx * k; cz = a.center[2] + dz * k;
  }
  return { center: [cx, (lo + hi) / 2, cz], halfW: r, halfH: (hi - lo) / 2 };
}

/** files/settings-default.cfg: `first person field of view = 60.0`. */
export const FP_FIELD_OF_VIEW = Math.PI / 3;
/** MAC-R1 (2026-09-17, Mac: "Morrowind weapons that go above the screen
 *  show their blade clipped off") and DISC13-C (2026-09-23, Ilvi: "When
 *  I'm walking with torch it looks torn down. Half of it just
 *  dissapeared"): THE FRAME IS WHAT THE SCREEN SHOWS OF THE LENS'S GRID.
 *
 *  The Weapon Widget's channels (its bob, inertia and step - weaponRig.js's
 *  `setScreenTransform`) move the arm as they move the classic sprite. The
 *  pass used to render a frame exactly the screen's size and paste that
 *  picture into the widget's shifted rect, so whichever edge the shift
 *  pulled into the screen showed nothing past it: a straight cut. MAC-R1
 *  padded the frame ABOVE the screen for a raised blade (FP_TOP_PAD, 0.5);
 *  the sides were never padded, and the bob always pushes right (its x runs
 *  0 to twice its size), so a torch in the left hand was cut at the
 *  screen's left edge on every stride - up to 77 px of a 1920 screen
 *  walking and 126 running, and Diverse Weapons' preset (on since DW-CLIP)
 *  adds inertia that opens either side.
 *
 *  Now the pass renders exactly the frame pixels the SCREEN needs. The
 *  composite still lays the frame on the widget's rect at the rect's own
 *  pixel pitch (`rect.w / pw` screen pixels a frame pixel, so the arm
 *  slides as smoothly as it always did and scales with the rect), but the
 *  frame's pixel grid is extended past the lens's edges wherever the rect
 *  left the screen uncovered and cut short wherever it hangs off the
 *  screen: columns k0 .. k0 + nx - 1 and rows r0 .. r0 + ny - 1 of the
 *  symmetric lens's own grid, through the matching window of that lens.
 *  So no edge of the frame can come into the screen, whatever the widget
 *  does, and the target holds at most one column and one row more than
 *  the screen's own frame - not a pad (a side pad would have cost the 1024
 *  target a third of its columns on a 2560 screen). MAC-R1's top pad was
 *  the one-edge case of this and goes with it. A frame the target cannot
 *  hold (a rect scaled far down on a 4K screen) is cut at the target's
 *  size - about what the old frame left uncovered there.
 *
 *  Moving the LENS instead (a window the screen's size, composited
 *  fullscreen) also closes the cut, and was built and rejected: the arm
 *  draws at a third of the screen's resolution (MW_ARM_PIXEL), so a lens
 *  that moves re-rasterises it on that coarse grid and the bob steps it
 *  three pixels at a time where the paste slides it.
 *
 *  `fpFrameWindow` answers the grid's first column and row, its size, and
 *  where the composite lays it; the lens window is those pixels times the
 *  pixel's own extent on the near plane. A rect at rest is the screen's
 *  frame and the symmetric lens, exactly. */
export function fpFrameWindow(rect, W, H, pw, ph, cap = CHAR_SPRITE_RT_SIZE) {
  const cw = rect.w / pw, ch = rect.h / ph;   // screen pixels a frame pixel, as the composite lays it
  const k0 = Math.floor(-rect.x / cw + 1e-9), r0 = Math.floor(-rect.y / ch + 1e-9);   // the first column and row the screen shows (negative: past the lens's own edge)
  const nx = Math.min(cap, Math.ceil((W - rect.x) / cw - 1e-9) - k0);
  const ny = Math.min(cap, Math.ceil((H - rect.y) / ch - 1e-9) - r0);
  return { k0, r0, nx, ny, dst: { x: rect.x + k0 * cw, y: rect.y + r0 * ch, w: nx * cw, h: ny * ch } };
}
/** MAC-R1: the general GL frustum (glFrustum's matrix) - `perspective`
 *  (world/mat4.js) is its symmetric case (l = -r, b = -t). An OFF-CENTRE
 *  frame is the one thing perspective cannot say, and this pass is its
 *  one reader: DISC13-C's frame window (fpFrameWindow) sits off the axis
 *  whenever the widget has moved the arm. It lives HERE and not in
 *  world/mat4.js because the relay
 *  bundles that module (net/wire.js imports its wrapAngle) and every byte
 *  of the bundle is under RELAY_VERSION's hash law - a client-only lens
 *  must not bump the relay. */
export function frustum(left, right, bottom, top, near, far) {
  const out = new Float32Array(16);
  out[0] = (2 * near) / (right - left);
  out[5] = (2 * near) / (top - bottom);
  out[8] = (right + left) / (right - left);
  out[9] = (top + bottom) / (top - bottom);
  out[10] = (far + near) / (near - far);
  out[11] = -1;
  out[14] = (2 * far * near) / (near - far);
  return out;
}

// IG6 (Mac's final call, 2026-08-31): NO tilt constants. The IG5 tilt
// (an under-rotated draw lens) came out INVERTED on the played screen
// and Mac closed the question: "just make it where it follows the
// screen. Just like classic daggerfall." So the shipped mode is the
// pure glue - neck at aim 1, offset zeroed, lens taking the whole look
// - whose image is INVARIANT under pitch: the arms are fixed to the
// screen exactly the way drawFpsWeapon's classic sprite is.

/** MW-D11: nine floats became eleven - [pos.xyz, colour.rgb, normal.xyz,
 *  uv.xy]. Stated once, here, because the pack and the VAO have to agree
 *  and a second copy of the number is how they stop agreeing. */
// MWT2: 14, not 11 - three more for the EMISSION. An emissive surface's
// diffuse is forced BLACK by the reference's own law (rule 63's
// LightMode_Emissive arm), so without this channel a self-illuminated
// mesh - the torch's flame above all - is drawn black times a texture
// times the scene's light, which is black.
export const FP_FLOATS = 14;

/** Rule 54's placement, in the pass's axes: the camera node's rig-space
 *  translation, with the Z-up basis turned into the renderer's Y-up. */
export function firstPersonEye(mats, cameraRef) {
  const node = mats && mats.get(cameraRef);
  if (!node) return null;
  const [x, y, z] = node.t;
  return [x, z, -y];
}

/** How far the arm reaches from the camera node, in RIG units - all the
 *  near and far planes need, measured off the data instead of assuming a
 *  unit scale the file need not use. */
export function armReach(eye, unionBounds) {
  if (!eye || !unionBounds) return 1;
  let far = 0;
  for (const x of [unionBounds.minX, unionBounds.maxX]) {
    for (const y of [unionBounds.minY, unionBounds.maxY]) {
      for (const z of [unionBounds.minZ, unionBounds.maxZ]) {
        const d = Math.hypot(x - eye[0], z - eye[1], -y - eye[2]);
        if (d > far) far = d;
      }
    }
  }
  return far || 1;
}

/**
 * Pack indexed NIF triangles into the CPU vertex stream: position, colour and normal per corner.
 * The renderer submits its triangle ranges via renderer.js:"drawCharacterTriangles(gl, mesh, 0, mesh.count)".
 *
 * MW-SMOOTH (2026-10-09, Mac: "Can we also enable smooth shading for the
 * morrowind models?"): A PIECE'S OWN NORMALS, when its mesh authored them.
 * The reference lights every NIF by the per-vertex normals the file
 * carries and never makes any (Morrowind-Rules.md, "[C] Vertex/normal/
 * colour arrays are set from array EMPTINESS ... and OpenMW generates
 * nothing"); the port
 * read them, kept them through flattenNif, and then posed positions
 * alone and lit every triangle by its face - every surface faceted,
 * the smooth normals our own baked armour carries thrown away.
 * poseAssembly poses them now (`p.normals`: skinned by skinBatch, a
 * rigid part's turned and mirrored with it), and each corner writes its
 * vertex's normal, so a surface the modeller smoothed is lit smooth and
 * an edge he kept hard (the Thunderlock's faces) stays hard.
 *
 * A mesh with NO normals is lit by its faces, as everything was: one
 * cross product per triangle - and so is a corner whose normal is zero.
 *
 * AND RULE 13'S RENDERING CONSEQUENCE, which MW8 also lacked: a mirrored
 * piece has its X negated, which REVERSES its triangle winding, so its
 * computed face normal points inward. Negate it back. (A posed vertex
 * normal was mirrored with its vertex and needs nothing more.) Without this the
 * left arm is lit inside-out - dark where the right arm is bright - and
 * that is a lighting bug that reads as "the mesh is wrong" rather than
 * as "the mirror is wrong". drawCharacter disables back-face culling
 * (renderer.js:"const gl = canvas.getContext"), so the winding costs nothing else.
 */
export function packFpArm(pieces, out = null, poseOnly = false) {
  const stride = poseOnly ? 6 : FP_FLOATS;
  let tris = 0;
  for (const p of pieces) tris += (p.indices ? p.indices.length : 0) / 3;
  const buf = out && out.packed && out.packed.length === tris * 3 * stride
    ? out.packed : new Float32Array(tris * 3 * stride);
  // PERF-RIG1 (2026-09-21): THE FRAME PATH MINTS NOTHING PER VERTEX. This
  // ran every frame for the arm, the body and every peer's body, and per
  // CORNER it built `[a, b, c]` to index, and took an `[r, g, b]` from
  // diffuseAt and another from emissiveAt - three arrays a corner, some
  // ten thousand a frame for one body, none of which outlived the call.
  // And of the fourteen floats a corner, eight never change between
  // frames: the diffuse, the UV and the emission are the authored
  // vertex's, and only the position and the normal follow the pose (the
  // face normal then; since MW-SMOOTH the mesh's own, posed, where it has one).
  // So the static eight are resolved ONCE per piece (through the same
  // diffuseAt/emissiveAt - one home for the colour law) into a lane
  // buffer kept on the piece and keyed on what it was read from, and a
  // frame copies them beside the six it computes. The corner order, the
  // float order and every value written are the ones they were.
  //
  // The ranges are the piece list and carry the mesh's textures once
  // hung (uploadThirdMesh, the fp path): a per-frame pack that answered
  // a fresh array threw that identity away every frame and made the
  // caller keep the first. When the pieces are the ones `out` was packed
  // from, the same range objects come back, untouched.
  const ranges = sameRanges(out, pieces, poseOnly) ? out.ranges : [];
  let rangeIndex = 0;
  let materialsChanged = false;
  const rebuild = ranges.length === 0;
  let o = 0;
  let first = 0;
  for (const p of pieces) {
    const pos = p.positions;
    const idx = p.indices;
    if (!pos || !idx) continue;
    const lanes = pieceLanes(p);
    const flip = p.mirrored ? -1 : 1;
    const nrm = p.normals && p.normals.length === pos.length ? p.normals : null;   // MW-SMOOTH
    const textured = !!(p.uvs && p.material && p.material.textureFile);
    let l = 0;
    for (let i = 0; i + 2 < idx.length; i += 3) {
      const a = idx[i] * 3; const b = idx[i + 1] * 3; const c = idx[i + 2] * 3;
      // the face normal: a mesh with no normals is lit by it, and so is a corner whose normal is ZERO - a vertex
      // weighted only to bones the skeleton lacks collapses to one (rule 40), or a file authors one - which the
      // shader's normalize() cannot take (MW-SMOOTH)
      let nx = 0; let ny = 1; let nz = 0;
      if (!nrm || zeroAt(nrm, a) || zeroAt(nrm, b) || zeroAt(nrm, c)) {
        const ux = pos[b] - pos[a]; const uy = pos[b + 1] - pos[a + 1]; const uz = pos[b + 2] - pos[a + 2];
        const vx = pos[c] - pos[a]; const vy = pos[c + 1] - pos[a + 1]; const vz = pos[c + 2] - pos[a + 2];
        nx = (uy * vz - uz * vy) * flip;
        ny = (uz * vx - ux * vz) * flip;
        nz = (ux * vy - uy * vx) * flip;
        const len = Math.hypot(nx, ny, nz);
        if (len > 1e-8) { nx /= len; ny /= len; nz /= len; } else { nx = 0; ny = 1; nz = 0; }
      }
      for (let k = 0; k < 3; k++) {
        const v = k === 0 ? a : k === 1 ? b : c;
        buf[o++] = pos[v]; buf[o++] = pos[v + 1]; buf[o++] = pos[v + 2];
        if (!poseOnly) { buf[o++] = lanes[l]; buf[o++] = lanes[l + 1]; buf[o++] = lanes[l + 2]; }
        if (nrm && !zeroAt(nrm, v)) { buf[o++] = nrm[v]; buf[o++] = nrm[v + 1]; buf[o++] = nrm[v + 2]; } else { buf[o++] = nx; buf[o++] = ny; buf[o++] = nz; }
        if (!poseOnly) {
          buf[o++] = lanes[l + 3]; buf[o++] = lanes[l + 4];
          buf[o++] = lanes[l + 5]; buf[o++] = lanes[l + 6]; buf[o++] = lanes[l + 7];
          l += LANE_FLOATS;
        }
      }
    }
    const count = (idx.length / 3) * 3;
    if (rebuild) ranges.push({ first, count, slot: p.slot, piece: p, textureFile: textured ? p.material.textureFile : null, tex: null, hidden: false });
    if (poseOnly) {
      const range = ranges[rangeIndex++];
      range.poseMaterial = textured ? p.material : null;
      if (range.lanes !== lanes) { range.lanes = lanes; materialsChanged = true; }
    }
    first += count;
  }
  if (!poseOnly) return { packed: buf, ranges };
  if (!out) out = {};
  out.packed = buf;
  out.ranges = ranges;
  out.materialsChanged = materialsChanged;
  return out;
}

/** MW-SMOOTH: vertex `v`'s normal (its first float's index) is zero - no direction to light by. */
const zeroAt = (n, v) => n[v] === 0 && n[v + 1] === 0 && n[v + 2] === 0;

/** PERF-RIG1: the eight static floats a corner - diffuse rgb, uv, emissive
 *  rgb - in corner order, resolved once per piece through the pass's own
 *  colour laws and kept on the piece until the arrays they were read from
 *  change identity (a rebuilt wardrobe hands the piece new ones). */
const LANE_FLOATS = 8;
export function pieceLanes(p, firstCorners = null) {
  const idx = p.indices, uvs = p.uvs || null, cols = p.colors || null, mat = p.material || null;
  const have = p._packLanes;
  if (have && have.idx === idx && have.uvs === uvs && have.cols === cols && have.mat === mat) {
    // A full CPU cache serves both representations. The GPU packs unique vertices
    // in first-use order, which is stable for this authored index buffer.
    if (!have.compact || firstCorners) return have.lanes;
    if (idx.length % 3 === 0) {
      const lanes = new Float32Array(idx.length * LANE_FLOATS);
      const offsets = new Map();
      for (let i = 0; i < idx.length; i++) {
        const vertex = idx[i];
        let offset = offsets.get(vertex);
        if (offset === undefined) {
          offset = offsets.size * LANE_FLOATS;
          offsets.set(vertex, offset);
        }
        for (let k = 0; k < LANE_FLOATS; k++) lanes[i * LANE_FLOATS + k] = have.lanes[offset + k];
      }
      have.lanes = lanes;
      have.compact = false;
      return lanes;
    }
  }
  const count = firstCorners?.length ?? idx.length;
  const lanes = new Float32Array(count * LANE_FLOATS);
  let l = 0;
  for (let j = 0; j < count; j++) {
    const i = firstCorners ? firstCorners[j] : j;
    const vi = idx[i] * 2;
    const [dr, dg, db] = diffuseAt(mat, cols, idx[i]);
    lanes[l++] = dr; lanes[l++] = dg; lanes[l++] = db;
    lanes[l++] = uvs ? uvs[vi] : 0;
    lanes[l++] = uvs ? uvs[vi + 1] : 0;
    const [er, eg, eb] = emissiveAt(mat, cols, idx[i]);
    lanes[l++] = er; lanes[l++] = eg; lanes[l++] = eb;
  }
  p._packLanes = { idx, uvs, cols, mat, lanes, compact: !!firstCorners };
  return lanes;
}
// Only suppliers with vertex-invariant material lanes opt into this packing order.
pieceLanes.indexed = pieceLanes;

/** PERF-RIG1: true when `out.ranges` is the range list of exactly these
 *  pieces - one range per drawable piece, in order, on the same piece
 *  objects - so the frame can hand the same objects back. */
function sameRanges(out, pieces, poseOnly = false) {
  const r = out && out.ranges;
  if (!r) return false;
  let k = 0;
  for (const p of pieces) {
    if (!p.positions || !p.indices) continue;
    const range = r[k++];
    if (!range || range.piece !== p || range.count !== (p.indices.length / 3) * 3) return false;
    if (poseOnly) {
      const material = p.uvs && p.material?.textureFile ? p.material : null;
      if (range.poseMaterial !== material || range.textureFile !== (material?.textureFile ?? null)) return false;
    }
  }
  return k === r.length;
}

/** PR-BOW1 (2026-09-24, player report: "Equipping a bow enlarges your
 *  character"): each range's own box over its piece's POSED positions,
 *  refolded at every upload and kept ON the range - its owner: a range
 *  lives and dies with the mesh it indexes, and the same range objects
 *  come back pack after pack (sameRanges), so a frame mints nothing.
 *
 *  PR-BOW1b (2026-09-24): AND NO SECOND WALK. PR-BOW1 folded these by
 *  walking every posed vertex again, per body per posed frame, right
 *  after poseAssembly had walked every one of them for the assembly's
 *  bounds - the repeated walk AUDIT MWBODY A4 removed once already. The
 *  fold now happens INSIDE that walk (mwFirstPerson.js foldPieceBounds
 *  writes each piece's `box`), and a range copies its piece's six
 *  numbers. Only a piece no pose has touched yet - a part bound since
 *  the last pose, a hand-built range - is folded here, off its
 *  positions (meshBounds, the one fold). */
export function foldRangeBoxes(ranges) {
  for (const r of ranges) {
    const piece = r.piece;
    const p = piece && piece.positions;
    if (!p || p.length < 3) { r.box = null; continue; }
    const src = piece.box || meshBounds([piece]);   // PR-BOW1b: poseAssembly's own fold; the walk only for an unposed piece
    if (!src) { r.box = null; continue; }
    const b = r.box || (r.box = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 });
    b.minX = src.minX; b.minY = src.minY; b.minZ = src.minZ; b.maxX = src.maxX; b.maxY = src.maxY; b.maxZ = src.maxZ;
  }
}

/** PR-BOW1: the slots that are things the actor CARRIES rather than the
 *  actor - the hand's weapon and round, the torch, the held sheet, and
 *  Weapon Sheathing's three. The body's height is read without them, so a
 *  blade raised overhead does not move the point the sprite stands on. */
export const CARRIED_SLOTS = Object.freeze(['weapon', 'arrow', 'torch', 'paper', ...HOLSTER_SLOTS]);

/** PR-BOW1: the box over the ranges the pass will DRAW - rule 57 hides a
 *  sheathed weapon, the holster twin while the blade is out, an arrow off
 *  the string and an unlit torch by a per-range flag and keeps their
 *  vertices, so the assembly's own fold (poseAssembly's foldPieceBounds)
 *  still counts them. Written into `out` (the caller's, owned); null when
 *  nothing drawn has a box. `skip`: slots left out of the fold (drawThird
 *  asks once more without CARRIED_SLOTS, for the body's own height; the
 *  portrait too, for the scale it frames at - PR-BOW1b). */
export function visibleRangeBounds(ranges, out, skip = null) {
  if (!ranges) return null;
  let any = false;
  let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (const r of ranges) {
    const b = r.hidden || (skip && skip.includes(r.slot)) ? null : r.box;
    if (!b || !(b.maxX >= b.minX)) continue;
    any = true;
    if (b.minX < minX) minX = b.minX; if (b.maxX > maxX) maxX = b.maxX;
    if (b.minY < minY) minY = b.minY; if (b.maxY > maxY) maxY = b.maxY;
    if (b.minZ < minZ) minZ = b.minZ; if (b.maxZ > maxZ) maxZ = b.maxZ;
  }
  if (!any) return null;
  out.minX = minX; out.minY = minY; out.minZ = minZ; out.maxX = maxX; out.maxY = maxY; out.maxZ = maxZ;
  return out;
}

/** PR-BOW1b (2026-09-24): THE PORTRAIT'S WINDOW - what figure() frames.
 *  It framed a box over EVERY piece and then hid the unlit torch, the
 *  arrow off the string and the empty holster twin, so gear it does not
 *  show still moved the frame; and its width was the box's azimuth-safe
 *  diagonal, so a longsword pointing at the viewer, or a bow's stave,
 *  widened the picture past its 110:184 cell, and object-fit shrank the
 *  body in it (bare 0.943 of the cell, longsword 0.891, long bow 0.774
 *  on the pin's stand-in, test/formats/morrowind/prbow1b_followups.test.js).
 *
 *  THE WINDOW IS WHAT IS DRAWN, AT THE YAW ASKED - the tight box of every
 *  range the portrait SHOWS (the body, the held weapon, the lit torch,
 *  the quiver), corner by corner through `model`: a held item is drawn,
 *  never clipped, and widens the picture only by what it reaches at this
 *  yaw, on its own side. A hidden range is not in it at all. The first
 *  cut stood the window on the actor's axis and made it symmetric about
 *  it, so a weapon reaching out to ONE side widened BOTH, and at a turned
 *  yaw the contain fit shrank the body to 0.590 of the cell where the old
 *  azimuth-safe frame held 0.891 (the review's sweep) - the tight box is
 *  never wider than that frame, so no yaw draws the body smaller than it
 *  stood (the pins sweep it), at the price of the body sitting off the
 *  picture's centre when something reaches out beside it. Read off the
 *  ranges' posed boxes (foldRangeBoxes - no vertex walk). The portrait's
 *  camera looks down world -Z (figure()), so its x is world x and its y
 *  world y; the depth is the body's own axis (the drawn ranges less
 *  CARRIED_SLOTS, drawThird's anchor). Answers { center, halfW, halfH }
 *  in world units, unpadded; null when nothing drawn has a box.
 *  `bodyBox`: the caller's scratch (owned). */
export function portraitWindow(ranges, model, bodyBox) {
  const body = visibleRangeBounds(ranges, bodyBox, CARRIED_SLOTS) || visibleRangeBounds(ranges, bodyBox);
  if (!body) return null;
  const midZ = (body.minZ + body.maxZ) / 2;
  const cz = model[10] * midZ + model[14];
  let loX = Infinity, hiX = -Infinity, loY = Infinity, hiY = -Infinity;
  for (const r of ranges) {
    const b = r.hidden ? null : r.box;
    if (!b || !(b.maxX >= b.minX)) continue;
    for (let k = 0; k < 8; k++) {
      const x = k & 1 ? b.maxX : b.minX, y = k & 2 ? b.maxY : b.minY, z = k & 4 ? b.maxZ : b.minZ;
      const wx = model[0] * x + model[4] * y + model[8] * z + model[12];
      const wy = model[1] * x + model[5] * y + model[9] * z + model[13];
      if (wx < loX) loX = wx;
      if (wx > hiX) hiX = wx;
      if (wy < loY) loY = wy;
      if (wy > hiY) hiY = wy;
    }
  }
  return { center: [(loX + hiX) / 2, (loY + hiY) / 2, cz], halfW: (hiX - loX) / 2, halfH: (hiY - loY) / 2 };
}

/**
 * BUILD. Async, expensive, explicitly triggered, and NEVER in a frame.
 *
 * Returns a status object and never throws: every failure is a named
 * stage and a message the card prints, because "an empty box" was the
 * reverted rig's defining behaviour and the one outcome forbidden here.
 *
 * `archives` and the raw esm bytes are dropped before returning.
 * MwBsaFile.get hands back a zero-copy subarray of the whole archive
 * (mwBsaFile.js), so keeping one 40 KB hand mesh would pin a ~300 MB
 * Morrowind.bsa for the life of the tab. Copy what we need, release the
 * rest.
 */
/** MW-D16: the weapon mesh is parsed twice - once by the assembly and
 *  once here, for getArrowBone's fallback - so it is cached per call
 *  rather than parsed twice for the same bytes. */
function parseNifOnce(bytes, cache = parseNifOnce.cache) {
  if (cache.has(bytes)) return cache.get(bytes);
  const nif = parseNif(bytes);
  markSharedPartNif(nif);
  cache.set(bytes, nif);
  parseNifOnce.parses++;   // MWNPC3: the parses the memo could not answer - the pins' count of the one parse a mesh
  return nif;
}
parseNifOnce.cache = new WeakMap();
parseNifOnce.parses = 0;
/** MWNPC3: how many meshes the builds have PARSED (a memo hit is not one) - the shared parse's pins read it. */
export const nifParseCount = () => parseNifOnce.parses;

/**
 * MWNPC3 (2026-10-09, the MW-NPC arc's third slice, bible/04-Characters/Morrowind-NPCs.md section 8): ONE COPY OF A
 * MESH'S BYTES, FOR EVERY BODY. Every build copied each part's bytes out of its archive (`.slice()`) and parsed the
 * copy - a fresh copy a build, so parseNifOnce's memo (keyed by the bytes) never met the same mesh twice, and every
 * body re-parsed every mesh it wore: the player's on each equip, each peer's, and a crowd of NPCs wearing the same
 * dozen body parts. A mesh now uses one stable view per archive generation (a private copy for shared archive slabs), so the memo
 * answers the second body from the first's parse (a parsed NIF is read, never written - mwFirstPerson.js
 * assembleFirstPersonArm's note). Keyed by the archive object and the path (a whole-buffer archive answers a fresh
 * view each `get`; a lazy one its cached bytes - both key the same), the copy is kept per archive while it lives, the
 * oldest let go past NIF_COPY_CAP, and its parse with it (the memo is weak). A path the archive cannot answer is
 * `undefined`, as `find(path)?.get(path)?.slice()` was.
 */
/**
 * MWNPC3: ONE GL TEXTURE A PICTURE, FOR EVERY BODY. The decoded image was already shared (TEXTURE_CACHE, by data
 * generation and file; SKINNED_MIPS for a painted one) - but every mesh uploaded its own GL copy of every texture it
 * wore, one a range a body: a crowd in one outfit held the same skin, shirt and hair a body at a time on the GPU. A
 * texture is ACQUIRED now, per renderer, by the image it uploads (its mips array - the caches hand every body the same
 * one) and its wrap: the first range makes it, every later range holds it, and the mesh's release lets go of its
 * holds - the last hold deletes it. Answers the texture; `releaseCharacterTexture` answers whether it was deleted.
 */
const SHARED_TEXTURES = new WeakMap();   // renderer -> Map(mips -> Map(wrapKey -> { tex, holds }))
const TEXTURE_HOLDS = new WeakMap();     // texture -> { byWrap, key } - its slot, for the release
export function acquireCharacterTexture(renderer, mips, wrap) {
  let byMips = SHARED_TEXTURES.get(renderer);
  if (!byMips) SHARED_TEXTURES.set(renderer, (byMips = new Map()));
  let byWrap = byMips.get(mips);
  if (!byWrap) byMips.set(mips, (byWrap = new Map()));
  const key = `${wrap.wrapS}:${wrap.wrapT}`;
  let held = byWrap.get(key);
  if (!held) {
    held = { tex: renderer.createCharacterTexture(mips, wrap), holds: 0 };
    byWrap.set(key, held);
    if (held.tex && typeof held.tex === 'object') TEXTURE_HOLDS.set(held.tex, { byMips, mips, byWrap, key });
  }
  held.holds++;
  return held.tex;
}
export function releaseCharacterTexture(renderer, tex) {
  const slot = tex && typeof tex === 'object' ? TEXTURE_HOLDS.get(tex) : null;
  if (!slot) { renderer?.gl?.deleteTexture(tex); return true; }   // not one of ours: as before, deleted
  const held = slot.byWrap.get(slot.key);
  if (!held || held.tex !== tex) return false;
  if (--held.holds > 0) return false;
  slot.byWrap.delete(slot.key);
  if (!slot.byWrap.size) slot.byMips.delete(slot.mips);
  TEXTURE_HOLDS.delete(tex);
  renderer?.gl?.deleteTexture(tex);
  return true;
}

// Keep the browser's dynamic module request off subsequent rig builds. Each consumer
// still reads the current archive generation, settings and plugin list from that module.
function lazyRigModule(load) {
  let pending;
  return () => {
    pending ??= load().catch(error => {
      pending = undefined;
      throw error;
    });
    return pending;
  };
}

const loadRigDataSource = lazyRigModule(() => import('../scenes/dataSource.js'));
const loadRigModData = lazyRigModule(() => import('../systems/bundledMorrowindMods.js'));

/** The masters in their load order. */
const ESM_MASTERS = Object.freeze(['morrowind.esm', 'tribunal.esm', 'bloodmoon.esm']);
/**
 * AUDIT MW-NPC D6: THE MASTERS IN LOAD ORDER - Morrowind.esm, Tribunal.esm, Bloodmoon.esm, then any other (a mod, after
 * the masters it names), each run of them as stored. The store answers its keys alphabetically (Bloodmoon, Morrowind,
 * Tribunal), and both record walks below let the last record of an id win "as the engine's load order does" - so an
 * expansion's record lost to Morrowind's own. dataSource.js ranks the .bsa files by the same three names, the other way
 * round: there the first archive that has a path answers it.
 * @param {string[]} names
 */
/** Include bundled mod plugins after retail masters and before user overrides. */
async function morrowindRecordLoadOrder(d) {
  const stored = (await d.storedMorrowindNames()).filter((n) => /\.es[mp]$/i.test(n));
  if (!stored.some((n) => /\.esm$/i.test(n))) return [];
  const masters = stored.filter((n) => ['morrowind.esm', 'tribunal.esm', 'bloodmoon.esm'].includes(String(n).split(/[\\/]/).pop().toLowerCase()));
  const userMods = stored.filter((n) => !masters.includes(n));
  let bundled = [];
  try {
    const mods = await loadRigModData();
    bundled = mods.bundledMorrowindPluginNames();
  } catch {}
  return esmLoadOrder([...masters, ...bundled, ...userMods]);
}

export function esmLoadOrder(names) {
  // AUDIT MW-NPC II G2: the masters by their WHOLE names - by prefix, "Morrowind Patch.esm" ranked as Morrowind's own
  // and, stored before it (' ' sorts before '.'), lost every record it patched to the master it patches
  const rank = (n) => { const i = ESM_MASTERS.indexOf(String(n).split(/[\\/]/).pop().toLowerCase()); return i < 0 ? ESM_MASTERS.length : i; };
  return names.map((n, i) => [n, i]).sort((a, b) => rank(a[0]) - rank(b[0]) || a[1] - b[1]).map(([n]) => n);
}

export const NIF_COPY_CAP = 384;
const NIF_COPIES = new WeakMap();   // archive generation -> Map(path -> bytes), insertion-ordered: the oldest first
export function nifBytes(arc, path) {
  if (!arc) return undefined;
  const owner = arc.immutableEntryOwner ?? arc;
  let m = NIF_COPIES.get(owner);
  if (!m) NIF_COPIES.set(owner, (m = new Map()));
  let b = m.get(path);
  if (b) { m.delete(path); m.set(path, b); return b; }
  const src = arc.get(path);
  if (!src) return src;
  // The archive and the rig may share a complete immutable file allocation. The view has
  // its own identity so the bounded memo also bounds parseNifOnce's weak parse keys.
  // A view into a whole BSA, a pooled slice or a third-party adapter still gets a private copy.
  const standalone = owner !== arc && src instanceof Uint8Array && src.buffer instanceof ArrayBuffer
    && src.byteOffset === 0 && src.byteLength === src.buffer.byteLength;
  if (standalone) b = new Uint8Array(src.buffer);
  else b = src instanceof Uint8Array ? new Uint8Array(src) : src.slice();
  m.set(path, b);
  if (m.size > NIF_COPY_CAP) m.delete(m.keys().next().value);
  return b;
}

/** getArrowBone's FIRST branch: does the ACTOR's own skeleton carry the
 *  ammo type's attach bone? */
function skeletonHasBone(skeletonBytes, name) {
  try {
    const skel = buildSkeleton(parseNifOnce(skeletonBytes));
    return skel.byName.has(String(name).toLowerCase());
  } catch { return false; }
}
/** WS1: skeletonHasBone AFTER the bone addons - a dry injection over the
 *  same bytes, so the holster resolves against the skeleton the
 *  assembly will build. */
function boneProbe(skeletonBytes, boneSources) {
  let skeleton;
  return (name) => {
    if (skeleton === undefined) {
      try {
        skeleton = buildSkeleton(parseNifOnce(skeletonBytes));
        for (const src of boneSources ?? []) {
          try { injectSkeletonNodes(skeleton, parseNifOnce(src.bytes)); } catch { /* the assembly reports invalid addons */ }
        }
      } catch { skeleton = null; }
    }
    return !!skeleton && skeleton.byName.has(String(name).toLowerCase());
  };
}

/**
 * MW-D9's WEAPON RESOLUTION, one home (extracted at MW-D19 so a live
 * equip change resolves through the same door as the build).
 *
 * A Morrowind weapon is a RIGID part at a bone - rule 12's rigid half,
 * the same path armcuff has proved since MW-D6 - so it rides in as one
 * more part with an explicit `bones` override instead of the PART_BONES
 * table. Rule 17 is that override: the generic "Weapon Bone" is
 * replaced by the equipped type's own attach bone when the actor has
 * that node, which is how a bow reaches "Weapon Bone Left" (rule 8).
 *
 * AND THE BOW COMES OUT MIRRORED, which is faithful and surprising
 * enough to write down before someone "fixes" it. Rule 13's mirror is
 * a SUBSTRING TEST on the attach bone's name (SceneUtil::attach,
 * components/sceneutil/attach.cpp:166-181), and that function is the
 * generic attach path for every part - weapons included, not body parts
 * only. "Weapon Bone Left" contains "Left", so the bow is drawn with X
 * negated by exactly the same rule that mirrors the left hand. Nothing
 * here special-cases it.
 *
 * @returns {{mwType:number, parts:object[], weaponInfo:object|null,
 *   arrowInfo:object|null, notes:string[]}}
 */
/**
 * MW-D19: the identity a weapon swap compares. Everything that changes
 * WHICH mesh hangs on the bone is in it - the Morrowind type (two
 * Daggerfall templates mapping to one type are the same arm), the
 * material (pickWeaponRecord matches the record id on it), and whether
 * an arrow rides along. Two unknown items both fold to None and compare
 * equal, which is right: both draw nothing.
 */
/** MW-D32: the worn list as one comparable key - kind, template,
 *  material, in the readout's own order. */
/** MW-D32: see the walk memo in buildFpArm. Bounded by the handful of
 *  esm files a data set carries, times three record kinds. */
const ESM_WALK_CACHE = new Map();
// KF keyframes belong to the resolved file. Matching their tracks to named bones belongs to the rig.
const CLIP_REPORT_CACHE = new Map();
function cachedClipReport(gen, skeletonPath, name, owner, bytesOf, skeleton) {
  const cache = gen != null && gen === memoGen ? CLIP_REPORT_CACHE : null;
  return bindRigClip(cache, owner, name, bytesOf, skeletonPath, skeleton);
}
// IG2: decoded-texture memo, same generation key - a steel cuirass's
// texture does not change because a gauntlet did.
const TEXTURE_CACHE = new Map();
// Optional proving-ground snapshot. Count whole backing stores once, including shared mip views.
export function characterTextureCacheMemory(observedBacking = new Set()) {
  const stores = new Map(), compact = new Set();
  for (const [key, entry] of TEXTURE_CACHE) {
    const policy = textureCapOf(key.slice(0, key.lastIndexOf(':'))) > 0 ? 2 : 1;
    for (const level of entry.image?.mips ?? []) {
      const pixels = level.rgb ?? level.rgba;
      if (!ArrayBuffer.isView(pixels)) continue;
      const buffer = pixels.buffer;
      if (level.rgb) compact.add(buffer);
      stores.set(buffer, (stores.get(buffer) ?? 0) | policy);
    }
  }
  const count = () => ({ backingStores: 0, bytes: 0 });
  const totals = () => ({ ...count(), fullOnly: count(), cappedOnly: count(), both: count() });
  const all = totals(), represented = totals(), outsideObservedRanges = totals();
  for (const [buffer, policy] of stores) {
    const group = policy === 3 ? 'both' : policy === 2 ? 'cappedOnly' : 'fullOnly';
    const coverage = observedBacking.has(buffer) ? represented : outsideObservedRanges;
    for (const part of [all, all[group], coverage, coverage[group]]) {
      part.backingStores++;
      part.bytes += buffer.byteLength;
    }
  }
  let savedBytes = 0, outsideSavedBytes = 0;
  for (const buffer of compact) {
    const alphaBytes = buffer.byteLength / 3;
    savedBytes += alphaBytes;
    if (!observedBacking.has(buffer)) outsideSavedBytes += alphaBytes;
  }
  return { all, represented, outsideObservedRanges, opaqueStorage: { savedBytes, outsideSavedBytes } };
}
// Count decoded DDS levels that occur in both a full and a shorter image at the same resolved path.
// Only explicit RGBA buffers are examined. A compatibility getter might allocate an expanded image.
export function characterTextureMipOverlap() {
  const paths = new Map(), fullPaths = new Set(), cappedPaths = new Set();
  const namesByImage = new Map();
  for (const [key, entry] of TEXTURE_CACHE) {
    if (!entry.ok || !entry.path || !entry.image?.mips?.length) continue;
    const capped = textureCapOf(key.slice(0, key.lastIndexOf(':'))) > 0;
    (capped ? cappedPaths : fullPaths).add(entry.path);
    let names = namesByImage.get(entry.image);
    if (!names) namesByImage.set(entry.image, names = new Set());
    names.add(entry.path);
    if (!/\.dds$/i.test(entry.path)) continue;
    const matches = paths.get(entry.path) ?? { full: new Set(), capped: new Set() };
    paths.set(entry.path, matches);
    (capped ? matches.capped : matches.full).add(entry.image);
  }
  const data = level => Object.getOwnPropertyDescriptor(level, 'rgba')?.value;
  const same = (a, b) => {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  };
  const repeated = new Set(), files = new Set();
  let bytes = 0;
  for (const [path, { full, capped }] of paths) {
    for (const smaller of capped) for (const larger of full) {
      const skip = larger.mips.length - smaller.mips.length;
      if (skip <= 0) continue;
      for (let i = 0; i < smaller.mips.length; i++) {
        const low = smaller.mips[i], high = larger.mips[skip + i];
        if (low.width !== high.width || low.height !== high.height) continue;
        const a = data(low), b = data(high);
        if (!ArrayBuffer.isView(a) || !ArrayBuffer.isView(b) || a.buffer === b.buffer ||
            a.byteLength !== a.buffer.byteLength || repeated.has(a.buffer) || !same(a, b)) continue;
        repeated.add(a.buffer);
        bytes += a.byteLength;
        files.add(path);
      }
    }
  }
  const sharedImagePaths = [...namesByImage.values()].filter(names => names.size > 1).map(names => [...names].sort());
  return { files: [...files], levels: repeated.size, bytes,
    ...(sharedImagePaths.length ? { sharedImagePaths } : {}),
    residentPaths: { full: [...fullPaths].sort(), capped: [...cappedPaths].sort() } };
}
const PENDING_TEXTURES = new Map();
const reportedMaterials = new Set();
function noteMaterialIssue(model, slot, file, message) {
  const key = JSON.stringify([model, slot, file, message]);
  if (reportedMaterials.has(key)) return;
  if (reportedMaterials.size >= 1024) reportedMaterials.delete(reportedMaterials.values().next().value);
  reportedMaterials.add(key);
  modDiagnostics.record({ level: 'warn', phase: 'material', action: 'character-material-resolution',
    modId: 'morrowind-textures', resource: file, message, details: { model, slot } });
}
/** SHADOW-FANG (AUDIT D2/E5/F5): THE SKINNED COPIES, module-wide - keyed by the decoded image they paint (a
 *  TEXTURE_CACHE entry's, shared by every rig on the page: this body's and every peer's) and by the skin and its use
 *  (characters/werewolfSkin.js skinUseKey), so a rebuild, a peer's wolf and a second viewer's wolf in the same skin
 *  paint nothing twice. They were a per-rig map, cleared at every build and filled in the FRAME that first hung the
 *  mesh - a 1024-square texture was half a second's stall on every screen at every transformation. A generation's
 *  images go with their cache entries, and their copies with them. */
const SKINNED_MIPS = new WeakMap();   // decoded image -> Map(skinUseKey -> mips)
function skinnedMipsOf(image, skin, use) {
  let per = SKINNED_MIPS.get(image);
  if (!per) { per = new Map(); SKINNED_MIPS.set(image, per); }
  const key = skinUseKey(skin, use);
  let mips = per.get(key);
  if (!mips) { mips = skinMips(image.mips, skin, use); per.set(key, mips); }
  return mips;
}
/** ...painted IN THE BUILD, one texture a turn (a macrotask between two, so the frames keep drawing the body that
 *  still stands), for every piece the wolf's meshes will hang - the frame that hangs them finds them ready. */
async function preskinTextures(pieces, textures, skin) {
  if (!skin) return;
  for (const piece of pieces ?? []) {
    const file = piece?.material?.textureFile;
    const entry = file ? textures.get(file) : null;
    if (!entry?.image?.mips) continue;
    const use = skinUseOf(piece, file);
    if (SKINNED_MIPS.get(entry.image)?.has(skinUseKey(skin, use))) continue;
    skinnedMipsOf(entry.image, skin, use);
    await new Promise((r) => setTimeout(r, 0));
  }
}
/** AUDIT 32 F2: the face match per identity per data generation. */
const FACE_MATCH_CACHE = new Map();

/** MW-LOAD: the races Map of a derived record set, made once per set -
 *  the set is JSON and carries the races as entries. */
const RACES_MAP = new WeakMap();
/** MW-LOAD: one kind off a derived record set (extractArmRecords'
 *  shape), in the shape the walk's own reader returns for it - the
 *  races as raceRecords' Map, the GMST as the walk's `{ v }`. A kind
 *  the set does not carry is a thrown name, never an empty answer. */
export function armRecordsOf(records, kind) {
  switch (kind) {
    case 'parts': return records.parts;
    case 'races': {
      let m = RACES_MAP.get(records);
      if (!m) { m = new Map(records.races); RACES_MAP.set(records, m); }
      return m;
    }
    case 'armors': return records.armors;
    case 'clothes': return records.clothes;
    case 'weapons': return records.weapons;
    case 'lights': return records.lights;   // MW-D51
    case 'magicEffects': return records.magicEffects ?? [];   // MW-SPELLFX1
    case 'statics': return records.statics ?? [];   // MW-SPELLFX1
    case 'creatures': return records.creatures ?? [];   // MWNPC9
    case 'gmst-sneak': return { v: Object.hasOwn(records.gmst, GMST_SNEAK_DELTA) ? records.gmst[GMST_SNEAK_DELTA] : null };
    default: throw new Error(`fpArm: no derived answer for walk kind "${kind}" (MW-LOAD)`);
  }
}

/** MW-LOAD: FNV-1a of a string, for a derived key that names a set. */
const fnv = (str) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
};

/** MW-D37: the mean colour of a CLOT record's worn texture (its first
 *  part reference's BODY mesh, male side) - what the dye-aware garment
 *  pick compares against Daggerfall's dye band. Memoised per data
 *  generation; null when nothing measures. */
const CLOT_COLOUR_CACHE = new Map();
/** AUDIT 34 F1: LAZY AND SYNCHRONOUS. The first sampler pre-measured
 *  EVERY CLOT record in the master the first time a garment was worn -
 *  hundreds of texture decodes for a shirt - and the icon door could
 *  not reach it at all, so an icon and the worn piece could disagree.
 *  Now one record is measured when the resolver asks for it (the
 *  resolver only asks about its own type's pool), memoised per data
 *  generation, and the same function serves the build and the icon. */
/** MW-LOAD: the mesh a CLOT record's colour is measured off - its first
 *  part reference's BODY mesh, male side, falling back to the record's
 *  own model. Split out so the preload and the measure derive the path
 *  from ONE line of code and cannot drift apart. */
function clothingMeshPath(rec, parts) {
  const ref = (rec.parts ?? []).find((r) => r.male || r.female);
  const body = ref ? (parts ?? []).find((b) => String(b.id || '').toLowerCase() === (ref.male || ref.female)) : null;
  const model = body ? body.model : rec.model;
  return `meshes/${model}`;
}

/** AUDIT MW-TEXTHREAD F2: the texture a CLOT record's colour is measured
 *  off - the mesh clothingMeshPath names, parsed, and the first texture
 *  it carries, through rule 36's ladder. ONE derivation for the measure
 *  on this thread and the one in the pool, so the two cannot measure
 *  different files. Null when no archive carries the mesh or it names
 *  no texture; the mesh must be loaded (findLoaded says so, by name),
 *  and a throw is the caller's to answer. */
function clothingTexturePath(rec, parts, archives) {
  const path = clothingMeshPath(rec, parts);
  const arc = findLoaded(archives, path);
  if (!arc) return null;
  const batches = flattenNif(parseNif(arc.get(path).slice()));
  const file = batches.map((b) => b.material && b.material.textureFile).find(Boolean);
  return file ? correctTexturePath(file, (p) => archives.some((a) => a.has(p))) : null;
}
/** MW-D37: a garment's colour, off its texture's level 0 - the
 *  alpha-weighted mean, in bytes; null when nothing measures. */
function garmentColourOf(m0) {
  const f = hairFeatures(m0.rgba, m0.width, m0.height, 0);   // alpha-weighted mean
  return f && f.colour ? f.colour.map((v) => Math.round(v * 255)) : null;
}

function clothingColourOf(rec, parts, archives, gen) {
  const key = `${gen}:${rec.id}`;
  if (CLOT_COLOUR_CACHE.has(key)) return CLOT_COLOUR_CACHE.get(key);
  let rgb = null;
  try {
    // MW-LOAD: both reads below are covered by preloadClothingColour,
    // which prepareClothingColours runs over the resolver's own pool
    // before this synchronous callback is ever handed to it - and which
    // measures them in the pool (AUDIT MW-TEXTHREAD F2), so a prepared
    // candidate is the memo's answer above and never decodes here.
    const tpath = clothingTexturePath(rec, parts, archives);
    const tarc = tpath && findLoaded(archives, tpath);
    if (tarc) {
      // MW-TEXTHREAD: level 0 alone - the measure reads no other, and the chain below it is a third again of the
      // decode (MW-LOAD's face-match finding, the same measure)
      rgb = garmentColourOf(decodeTextureImage(tpath, colourBytes(tpath, tarc.get(tpath)).slice(), { levels: 1 }).mips[0]);
    }
  } catch (err) {
    // MW-LOAD: a measure that ran ahead of its bytes is NOT a null to
    // remember. The memo outlives the whole data generation, and a
    // cached null here would make the dye pick wrong for the session
    // even after the preload had brought the texture in.
    if (err && /^MW-LOAD:/.test(err.message || '')) return null;
    rgb = null;
  }
  CLOT_COLOUR_CACHE.set(key, rgb);
  return rgb;
}

/** MW-LOAD: the bytes clothingColourOf reads synchronously, brought in
 *  first - the part mesh, and THEN the texture the parsed mesh names,
 *  because which texture that is cannot be known until the mesh is
 *  parsed. Two loads deep, exactly as the measure is two reads deep.
 *
 *  AUDIT MW-TEXTHREAD F2: AND MEASURED, in the pool. MW-TEXTHREAD moved
 *  the build's texture decodes and the face match's off the frame's
 *  thread and left this one: every garment candidate's texture was
 *  still decoded synchronously in clothingColourOf, one after another,
 *  a dozen or more per worn type. The colour is measured here from the
 *  pool's level 0 into the memo clothingColourOf answers from; a
 *  refusal is its null, kept, as that measure keeps one. Anything this
 *  cannot measure is left to clothingColourOf, in its own words. */
async function preloadClothingColour(rec, parts, archives, gen, urgent = false) {
  const key = `${gen}:${rec.id}`;
  if (CLOT_COLOUR_CACHE.has(key)) return;
  await loadFromArchives(archives, [clothingMeshPath(rec, parts)], urgent);
  let tpath;
  try { tpath = clothingTexturePath(rec, parts, archives); } catch { return; }   // a mesh that did not load or parse
  if (!tpath) return;
  await loadFromArchives(archives, [tpath], urgent);
  const tarc = archives.find((a) => a.has(tpath));
  if (!tarc || (typeof tarc.loaded === 'function' && !tarc.loaded(tpath))) return;
  let rgb;
  try { rgb = garmentColourOf((await decodeTextureOffThread(tpath, colourBytes(tpath, tarc.get(tpath)), { levels: 1, urgent })).mips[0]); }
  catch (err) { if (!err?.decoderError) return; rgb = null; }
  if (!CLOT_COLOUR_CACHE.has(key)) CLOT_COLOUR_CACHE.set(key, rgb);
}

/** AUDIT MW-TEXTHREAD F5: THE MEASURES SIDE BY SIDE, A FEW AT A TIME -
 *  `fn` over `list` with at most `lanes` in flight, the answers in the
 *  list's own order (matchFace's ties read it). A measure pool is a
 *  garment type's every record or a race's every head and hair - dozens
 *  in the base game, hundreds under a head pack - and MW-TEXTHREAD ran
 *  all of them at once: that many ranged reads and that many texture
 *  copies queued for four workers, in the air together. The lanes are
 *  textureReplacement.js's preload shape. */
export const MEASURE_LANES = 8;
export async function inLanes(list, fn, lanes = MEASURE_LANES) {
  const out = new Array(list.length);
  let next = 0;
  const lane = async () => { while (next < list.length) { const i = next++; out[i] = await fn(list[i]); } };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(lanes, list.length)) }, lane));
  return out;
}

/** MW-LOAD: PREPARE THE COLOURS THE RESOLVER WILL ASK FOR, and do it
 *  WITHOUT a second copy of "which records are that garment's pool".
 *  `resolve` is the caller's own resolution, run once with a colourOf
 *  that RECORDS every candidate it is handed and answers from the memo
 *  alone - so the probe run is pure and its verdict is thrown away -
 *  and the recorded records are then measured asynchronously. The real
 *  run that follows finds every answer already in the memo.
 *  mwClothingRecord's pool law stays in mwItemMap, where it lives. */
async function prepareClothingColours(resolve, parts, archives, gen, urgent = false) {
  const asked = [];
  const probe = (rec) => {
    asked.push(rec);
    return CLOT_COLOUR_CACHE.get(`${gen}:${rec.id}`) ?? null;
  };
  try { resolve(probe); } catch { /* the real run reports what this cannot */ }
  // MW-TEXTHREAD: the candidates' reads side by side - each is two ranged reads, a parse and a decode in the pool, so
  // a pool of a dozen garments no longer waits on a dozen round trips. AUDIT MW-TEXTHREAD F5: each record ONCE (the
  // probe hears a candidate once per piece that asks, and the memo is only checked as a measure starts), and a few
  // at a time (inLanes)
  const seen = new Set();
  const once = asked.filter((rec) => !seen.has(rec.id) && seen.add(rec.id));
  await inLanes(once, (rec) => preloadClothingColour(rec, parts, archives, gen, urgent));
}

/** MW-D38: the icon cache, per data generation / record / size / dye. */
const ITEM_ICON_CACHE = new Map();

/** AUDIT 68 S08-fparm-gen-cache-leak: THE MEMOS HOLD ONE GENERATION - the
 *  store's current one. Every memo above keys on `${gen}:`, and nothing
 *  ever dropped an old generation, so each Remove data or re-attach left
 *  a whole decoded data set (every texture's mips, .kf reports, esm
 *  walks) reachable for the session - dataSource drops its own caches on
 *  the bump. A build adopts the generation its store reads now; unload()
 *  re-reads it (weaponRig's fpRecheck unloads after the bump), so the old
 *  set goes with the rig. A store with no generation (a test's deps)
 *  memoises nothing, as before. */
let memoGen = null;
let memoGenOf = null;
function adoptMemoGeneration(genOf) {
  if (typeof genOf !== 'function') return null;
  memoGenOf = genOf;
  const gen = JSON.stringify([genOf(), modResourceSignature()]);
  if (gen !== memoGen) {
    memoGen = gen;
    uncutTextureSources = new WeakMap();
    for (const m of [ESM_WALK_CACHE, CLIP_REPORT_CACHE, TEXTURE_CACHE, PENDING_TEXTURES, FACE_MATCH_CACHE, CLOT_COLOUR_CACHE, ITEM_ICON_CACHE, HEAD_PORTRAIT_CACHE, REACH_CACHE, ESM_MERGE_CACHE]) m.clear();
    headCatalog = null;   // PORTRAIT3D: and the catalogue the portraits read
  }
  return gen;
}
/** LOAD-STALL 2: the reach sweep's union, by the arm it measured (buildFpArm) - one generation, the newest
 *  REACH_CACHE_CAP arms. */
const REACH_CACHE = new Map();
/** LOAD-STALL 2: the load order's records joined, by generation and order (buildFpArm). */
const ESM_MERGE_CACHE = new Map();
const REACH_CACHE_CAP = 32;
function rememberReach(key, union) {
  REACH_CACHE.delete(key);
  REACH_CACHE.set(key, Object.freeze({ ...union }));
  while (REACH_CACHE.size > REACH_CACHE_CAP) REACH_CACHE.delete(REACH_CACHE.keys().next().value);
}
/** LOAD-STALL 2: WHICH ARM - each piece's slot, part, batch and size, and a few of its bind-pose floats (a gauntlet's
 *  for another of the same count is not the same arm). Read off the bind data, never the posed copy. */
export function armShapeKey(pieces) {
  const out = [];
  for (const p of pieces ?? []) {
    const pos = p.batch?.positions ?? null;
    let sample = '';
    if (pos && pos.length) {
      const step = Math.max(3, Math.floor(pos.length / 8 / 3) * 3);
      for (let i = 0; i < pos.length; i += step) sample += `${Math.round(pos[i] * 100)},`;
    }
    out.push(`${p.slot}/${p.partName ?? ''}/${p.batch?.name ?? ''}/${pos?.length ?? 0}/${p.indices?.length ?? 0}/${sample}`);
  }
  return out.sort().join(';');
}
/** Test seam: the entries the generation memos hold. */
export const _memoEntryCount = () => ESM_WALK_CACHE.size + CLIP_REPORT_CACHE.size + TEXTURE_CACHE.size
  + FACE_MATCH_CACHE.size + CLOT_COLOUR_CACHE.size + ITEM_ICON_CACHE.size + REACH_CACHE.size + ESM_MERGE_CACHE.size;

/** MW-MOUNT: THE FACE-ON FRAME a displayed item's picture is taken
 *  under - a thing hung flat on a wall is seen along its thinnest
 *  extent, so the camera looks along that axis with the LONGEST
 *  upright, orthographic round the box with a little air. `w`/`h` are
 *  the picture's extent in the box's own units (the pass frame's
 *  metres, which are the world's), `pw`/`ph` its pixels - the long
 *  side `px` (capped) and the other in proportion, so a texel is square.
 *  Pure; pinned. */
export function mountFrame(bounds, px, { air = 1.04, cap = CHAR_SPRITE_RT_SIZE } = {}) {
  const lo = [bounds.minX, bounds.minY, bounds.minZ];
  const hi = [bounds.maxX, bounds.maxY, bounds.maxZ];
  const ext = [0, 1, 2].map((k) => Math.max(hi[k] - lo[k], 1e-4));
  const [thin, mid, long] = [0, 1, 2].sort((a, b) => ext[a] - ext[b]);
  const centre = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2);
  const span = Math.hypot(ext[0], ext[1], ext[2]);
  const eye = centre.map((c, k) => (k === thin ? c + span * 2 : c));
  const up = [0, 0, 0];
  up[long] = 1;
  const halfW = (ext[mid] / 2) * air;
  const halfH = (ext[long] / 2) * air;
  const ph = Math.min(cap, Math.max(8, px | 0));   // the long side; the other is never longer (mid <= long)
  return {
    view: lookAt(eye, centre, up), proj: ortho(halfW, halfH, 0.01, span * 8),
    w: halfW * 2, h: halfH * 2, pw: Math.max(8, Math.round((ph * halfW) / halfH)), ph,
  };
}

/** MW-D38: frame a mesh's bounds for the icon camera: a three-quarter
 *  view from above-front-right, the ortho fitted to the projected
 *  corners with a little air. Pure; pinned. */
export function iconFrame(bounds, { air = 1.12 } = {}) {
  const cx = (bounds.minX + bounds.maxX) / 2; const cy = (bounds.minY + bounds.maxY) / 2; const cz = (bounds.minZ + bounds.maxZ) / 2;
  const dir = [0.55, 0.65, 0.85];
  const dl = Math.hypot(...dir);
  const d = dir.map((v) => v / dl);
  const span = Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, bounds.maxZ - bounds.minZ) || 1;
  const eye = [cx + d[0] * span * 2, cy + d[1] * span * 2, cz + d[2] * span * 2];
  const view = lookAt(eye, [cx, cy, cz], [0, 1, 0]);
  // project the eight corners into view space; the ortho half-extents
  // are the largest |x| and |y| seen, with air.
  let hw = 0; let hh = 0;
  for (const x of [bounds.minX, bounds.maxX]) for (const y of [bounds.minY, bounds.maxY]) for (const z of [bounds.minZ, bounds.maxZ]) {
    const p = transformPoint(view, x, y, z);
    hw = Math.max(hw, Math.abs(p[0])); hh = Math.max(hh, Math.abs(p[1]));
  }
  const half = Math.max(hw, hh) * air || 1;
  return { view, proj: ortho(half, half, 0.1, span * 8), eye };
}


/** MW-D35: MEASURE ONE MORROWIND BODY PART - its base texture's level-0
 *  RGBA and its mesh height - from the archives. Null-honest at every
 *  step; the matcher names the ones that could not be measured. */
async function measurePart(record, archives, kind) {
  const exists = (p) => archives.some((a) => a.has(p));
  const path = `meshes/${record.model}`;
  // MW-LOAD: covers this function's first synchronous read (the part
  // mesh); the texture's own load is below, once the parse names it.
  await loadFromArchives(archives, [path]);
  const arc = archives.find((a) => a.has(path));
  if (!arc) return null;
  let batches;
  try { batches = flattenNif(parseNif(arc.get(path).slice())); } catch { return null; }
  const file = batches.map((b) => b.material && b.material.textureFile).find(Boolean);
  if (!file) return null;
  const tpath = correctTexturePath(file, exists);
  // MW-LOAD: covers the decode below - the ladder's winning candidate,
  // which is only nameable now that the mesh has been parsed.
  await loadFromArchives(archives, [tpath]);
  const tarc = archives.find((a) => a.has(tpath));
  if (!tarc) return null;
  let img;
  // MW-D34: by extension - the ladder legitimately answers .tga/.bmp.
  // MW-LOAD: level 0 only - it is the one level measured below, and
  // the chain under it was a third again of the decode for nothing.
  // MW-TEXTHREAD: in the pool - the same decoder, off the frame's thread
  // (formats/morrowind/mwTextureClient.js), and a refusal is still a null.
  try { img = await decodeTextureOffThread(tpath, tarc.get(tpath), { levels: 1 }); } catch { return null; }
  const m0 = img.mips[0];
  if (kind === 'head') {
    // AUDIT 32 F1: sampled through the mesh's own UVs, so the texture's
    // layout is never assumed.
    return headFeatures(m0.rgba, m0.width, m0.height, batches.map((b) => ({ positions: b.positions, uvs: b.uvs })));
  }
  const shapes = batches.filter((b) => b.positions && b.positions.length);
  const bounds = shapes.length ? meshBounds(shapes) : null;
  return hairFeatures(m0.rgba, m0.width, m0.height, bounds ? bounds.maxZ - bounds.minZ : 0);
}

/** MW-D35: THE FACE, MATCHED. The classic portrait the player picked,
 *  measured; every playable head and hair of the race and sex,
 *  measured; the nearest of each chosen - all on the player's own data,
 *  at build time. Returns { head, hair, reasons } with nulls where a
 *  half could not be measured (the walk then stands for that half).
 *  AUDIT MW-HEADS1: `pools` are the build's (facePools over the archives'
 *  directory) - the ones the rows walk and the verdict's key names, so
 *  what is measured is what is chosen among, by construction. */
export async function matchFaceFor({ race, female, faceIndex, pools, archives, deps }) {
  const reasons = [];
  let portrait = null;
  try {
    const art = raceArt(dfRaceKeyOf(race), female ? 'female' : 'male');
    const cif = new CifRciFile();
    const bytes = await deps.fetchArena2Bytes(art.heads);
    const pal = new DFPalette();
    pal.load(await deps.fetchArena2Bytes(cif.paletteName || 'ART_PAL.COL'), cif.paletteName || 'ART_PAL.COL');
    cif.load(bytes, art.heads, pal);
    portrait = portraitFeatures(cif.getDFBitmap(faceIndex | 0, 0), pal);
  } catch (err) {
    reasons.push(`portrait unreadable: ${err.message}`);
  }
  if (!portrait) return { head: null, hair: null, reasons: [...reasons, 'the walk stands'] };
  // MW-TEXTHREAD: every candidate measured side by side - its reads concurrent and its decode in the pool - in the
  // pools' own order, which matchFace's ties read. AUDIT MW-TEXTHREAD F5: a few at a time (inLanes), heads and hairs
  // in one set of lanes
  const measured = await inLanes([...pools.heads.map((rec) => [rec, 'head']), ...pools.hairs.map((rec) => [rec, 'hair'])],
    async ([rec, kind]) => ({ id: rec.id, f: await measurePart(rec, archives, kind) }));
  const heads = measured.slice(0, pools.heads.length);
  const hairs = measured.slice(pools.heads.length);
  const m = matchFace(portrait, heads, hairs, { female });
  const hex = (c) => `#${c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
  reasons.push(`portrait ${faceIndex | 0}: skin ${hex(portrait.skin)}, hair ${portrait.bald ? 'none' : hex(portrait.hair)}, `
    + `length ${portrait.length.toFixed(2)}, beard ${portrait.beard.toFixed(2)}`);
  return { head: m.head, hair: m.hair, reasons: [...reasons, ...m.reasons] };
}

/** MW-D33: one line per worn piece for the card - what it resolved to
 *  and what it dressed, or why it kept its sprite. Pure over the
 *  composer's own output; the adds name their record in `slot`. */
export function wornVerdicts(pieces, worn) {
  const rows = [];
  for (const p of pieces ?? []) {
    const label = p.kind === 'clothing'
      ? (p.name ?? `garment ${p.templateIndex}`)
      : p.kind === 'outfit' ? `outfit ${p.id}`   // MW-FOLK1: a townsperson's whole outfit
        : `armor ${p.templateIndex} (material ${p.material ?? 0})`;
    const dressed = (worn?.adds ?? []).filter((a) => a.piece === p).map((a) => a.slot);
    const reason = (worn?.notes ?? []).find((n) => n.startsWith(label.split(' (')[0]) || (p.kind !== 'clothing' && n.startsWith(`armor ${p.templateIndex}:`)));
    rows.push({ label, dressed, reason: dressed.length ? null : (reason ?? 'no part reached the rig') });
  }
  return rows;
}

export function wornEquipKeyOf(pieces) {
  // MW-D37: the dye is part of a garment's identity now - a re-dyed
  // shirt resolves to a different MW shirt, so it is a change.
  return (pieces ?? []).map(p => {
    const base = `${p.kind || 'armor'}:${p.templateIndex ?? p.id}:${p.material ?? ''}:${p.dye ?? ''}`;
    return base + (p.ownStyle ? ':' + p.ownStyle : '') +
      (p.mwRecord ? ':record=' + p.mwRecord : '') + (p.cosmeticDye != null ? ':dye=' + p.cosmeticDye : '');
  }).join('|');
}

/** APPEARANCES: a build's hands as they are drawn - its opts themselves where neither hand wears a look. */
const drawnOpts = (o) => (o && (drawnPiece(o.weapon) !== o.weapon || drawnPiece(o.offWeapon) !== o.offWeapon) ? { ...o, weapon: drawnPiece(o.weapon), offWeapon: drawnPiece(o.offWeapon) } : o);
export function fpWeaponKey(item, hasAmmo) {
  // MW-D38: the MATERIAL IS READ, at last. `item.materialName` was a
  // field no item ever carried - the name lives behind itemInfo's
  // materialName(item) - so every weapon of a type keyed the same and
  // resolved to the type's first record: a daedric longsword drew as
  // the id-sorted first longsword, and swapping it for an iron one was
  // not a change. Found by MW-D37's question - "do the textures map to
  // the materials" - because no weapon's ever had.
  // WEREWOLF1 (AUDIT D3): THE CLAWS ARE THE EMPTY HAND. V4 hands a transformed player's rig the wereclaws
  // (lycanthropy.js WERECLAWS_ITEM, material 0) - to a Morrowind arm that is hand-to-hand, the bare fist - and keyed
  // as "Iron" they were a weapon swap on every transformation (the equip replayed on a body about to be replaced).
  const hand = item && (item.werecreatureClaws || isHandWraps(item)) ? null : item;   // HAND-WRAPS: the empty hand too - only a glow on the fists
  const type = dfWeaponToMw(hand, WEAPONS);
  const pick = modelLookFor(hand);
  // Only a resolved ammunition mesh changes the drawing, even if the pack contains arrows for another weapon.
  const drawsAmmo = hasAmmo && ammoTypeFor(type) !== MW_WEAPON_TYPE.None && (pick || !ownWeaponModelFor(hand));
  return `${type}:${hand ? materialName(hand) : ''}:${drawsAmmo ? 1 : 0}:${dfWeaponShape(hand, WEAPONS) ?? ''}${itemOwnStyle(hand) ? `:${itemOwnStyle(hand)}` : ''}${pick ? `:${pick}` : ''}`;   // MODEL-LOOKS: a chosen record is another weapon
}
/** HAND-WRAPS: the key of the empty hand - what the arm holds with the Hand Wraps on, or nothing. */
const EMPTY_HAND_KEY = fpWeaponKey(null, false);

/**
 * MW-D22: WHICH SIDE the weapon's attach bone rests on, made legible.
 * In Morrowind's basis an actor faces +Y with +Z up, so the actor's
 * right hand is +X (right = forward x up = y x z). The card prints this
 * beside the bone so a bug report can tell "the weapon hangs on the
 * wrong copy of the bone" (rule 16's duplicate trap) from "the view is
 * mirrored" without a screenshot argument.
 */
/** SHADOW-CLOAK: A RIG POINT IN THE BODY'S OWN FRAME - `t` [x, y, z] in the third-person rig's Morrowind units (x its
 *  right, y its forward, z up, its feet at the origin) to [right, up, forward] in metres, the race's `weight` across and
 *  `height` up: exactly where drawThird's model (its feet and yaw, NIF_TO_PASS) puts it about the feet. Pure. */
export function rigPointToBody(t, { weight = 1, height = 1 } = {}) {
  const u = 1 / MW_UNITS_PER_METER;
  return [t[0] * u * weight, t[2] * u * height, t[1] * u * weight];
}

/** SHADOW-CLOAK: a posed arm's named bones in the body's own frame (rigPointToBody) - its skeleton's byName and its
 *  pose's mats - null for a bone it lacks; null whole for an arm not posed. Pure. */
export function armBonesInBody(arm, names, raceScale = null) {
  if (!arm || !arm.mats || !arm.skeleton) return null;
  const rs = raceScale || { weight: 1, height: 1 }, out = {};
  for (const name of names) {
    const ref = arm.skeleton.byName.get(String(name).toLowerCase());
    const m = ref !== undefined ? arm.mats.get(ref) : null;
    out[name] = m ? rigPointToBody(m.t, rs) : null;
  }
  return out;
}

export function weaponRestSide(arm, bone) {
  const ref = arm && arm.skeleton && arm.skeleton.byName.get(String(bone || '').toLowerCase());
  const node = ref !== undefined && arm.mats ? arm.mats.get(ref) : null;
  if (!node) return 'unknown';
  const x = node.t[0];
  return x > 1e-4 ? 'right' : x < -1e-4 ? 'left' : 'centre';
}

/** Daggerfall's arrows in the pack. This test existed as THREE
 *  literals (the rig's out-of-arrows auto-sheathe, the card's build
 *  button, and the swap seam wanted a fourth) - one export now.
 *  AUDIT 68 S27-ammoCount-dup: and the COUNT under it is inventory.js's
 *  ammoCountFor, beside the spend law - this file carried a copy of it,
 *  and the copy was the one the rig read. */
export const hasDaggerfallArrows = (items) => ammoCountFor(items, null) > 0;
/** THE SAME QUESTION, ASKED OF THE WEAPON. A bow is out of ammunition
 *  when there are no Arrows; the Dwarven Thunderlock when there are no
 *  Dwemer Pellets. Everything that is not a ranged weapon answers with
 *  the arrow test it always did, so no caller has to know which it is
 *  holding to keep behaving. */
export const hasAmmoFor = (items, weapon) => ammoCountFor(items, weapon) > 0;

/**
 * MW-LOAD: THE ARCHIVE PATHS resolveWeaponParts WILL READ, before it
 * reads them - the picked weapon's model, and the ammunition's when the
 * type takes one and the player has it.
 *
 * It asks the SAME two record questions resolveWeaponParts asks, in the
 * same order, off the same records (dfWeaponToMw, then pickWeaponRecord
 * on the type; ammoTypeFor, then pickWeaponRecord on the ammo type), so
 * the preload cannot drift from the read. Everything else that function
 * decides - the attach bone, rule 13's mirror, getArrowBone's two
 * branches - is answered off skeleton bytes the caller already holds and
 * needs nothing from an archive.
 */
export function weaponPartPaths({ weapon, hasAmmo = false, allWeapons, has = null }) {
  const paths = [];
  // FIELD-GUN-MW2: the same first question resolveWeaponParts asks, in
  // the same order. A preload that skipped this would leave the read
  // below it calling `arc.get` on a lazy archive that had not loaded -
  // which MW-LOAD's findLoaded exists to catch and name, and which is a
  // defect in THIS file every time it fires.
  const pick = modelLookFor(weapon);   // MODEL-LOOKS: the player's chosen record stands over the port's own model too
  const own = pick ? null : ownWeaponModelFor(weapon);
  if (own) return [`meshes/${own.model}`];
  const mwType = dfWeaponToMw(weapon, WEAPONS);
  if (mwType === MW_WEAPON_TYPE.None) return paths;
  const rec = pickWeaponRecord(allWeapons, mwType, weapon ? materialName(weapon) : null, { has, shape: dfWeaponShape(weapon, WEAPONS), pick });   // MW-D50: a record the archives carry
  if (rec) paths.push(`meshes/${rec.model}`);
  const ammoType = ammoTypeFor(mwType);
  if (ammoType !== MW_WEAPON_TYPE.None && hasAmmo) {
    const ammoRec = pickWeaponRecord(allWeapons, ammoType, null, { has });
    if (ammoRec) paths.push(`meshes/${ammoRec.model}`);
  }
  return paths;
}

/** MW-D51: THE HELD TORCH's mesh paths, for the build's one preload
 *  round - weaponPartPaths' twin. */
export function torchPartPaths({ torch = false, allLights, has = null }) {
  if (!torch) return [];
  const rec = pickTorchRecord(allLights, { has });
  return rec ? [`meshes/${rec.model}`] : [];
}

/** MW-D51: THE HELD TORCH, resolveWeaponParts' twin for Slot_CarriedLeft.
 *  Mac: "Morrowind model needs a torch to hold when a torch is
 *  equipped." Daggerfall's lit light is PlayerEntity.LightSource (the
 *  Torch item, lit by use - and Handheld Torches' hand law stows it
 *  when no hand is free); Morrowind's is the carried-left slot, whose
 *  LIGH record is instanced under "Shield Bone" exactly as a shield is
 *  (sPartList's PRT_Shield; npcanimation.cpp's updateParts reads
 *  Slot_CarriedLeft for a Light the same way). The rig without the
 *  bone is REPORTED, not silently swapped (`hasBone` is the same
 *  skeletonHasBone test the weapon's typed bone takes, injectable for
 *  a fixture without the bone). */
export const TORCH_BONE = 'Shield Bone';
/**
 * MWT1 (2026-09-17, Mac: the Morrowind model's torch "is positioned
 * incorrectly") - THE ATTITUDE A HELD LIGHT IS GIVEN, AND ONLY A LIGHT.
 *
 * The bone was right and the rotation was missing. `SceneUtil::attach`
 * puts ONE PositionAttitudeTransform between the actor's bone and the
 * attached model, and the only rotation it can carry is the caller's
 * `attitude` - which `ActorAnimation::attach` passes for `isLight` ALONE
 * (actoranimation.cpp:97-103) and never for a weapon (:104-105). It is an
 * extra -90 degrees about X, and this port's own reference notes wrote it
 * down at `02-Formats/Morrowind-Rules.md:3228` ("a held light (the torch
 * in the player's left hand) gets an extra -90 deg X rotation passed as
 * attitude") beside the two engine-injected transforms it DID port. The
 * torch hung at Shield Bone unrotated: the right bone, the wrong way up.
 *
 * Rx(-90) row-major, which is the shape `preTransform` already takes for
 * the arrow (`{ a: 3x3, t: 3 }`, applied to the positions before the
 * bone) - the same place in the chain the reference's PAT sits, and the
 * bone carries no "Left" so no mirror intervenes.
 */
export const LIGHT_ATTITUDE = Object.freeze({
  a: Object.freeze([1, 0, 0, 0, 0, 1, 0, -1, 0]),
  t: Object.freeze([0, 0, 0]),
});
export function resolveTorchPart({ torch = false, allLights, find, skeletonBytes, has = null, hasBone = null }) {
  const notes = [];
  const parts = [];
  let torchInfo = null;
  if (!torch) return { parts, torchInfo, notes };
  const rec = pickTorchRecord(allLights, { has });
  if (!rec) { notes.push('torch: your archives carry no carriable Morrowind torch (a LIGH record named torch, with its mesh)'); return { parts, torchInfo, notes }; }
  const path = `meshes/${rec.model}`;
  const arc = find(path);
  if (!arc) { notes.push(`torch: ${path} (${rec.id}) is not in your archives`); return { parts, torchInfo, notes }; }
  const carries = hasBone ? hasBone(TORCH_BONE) : skeletonHasBone(skeletonBytes, TORCH_BONE);
  if (!carries) { notes.push(`torch: this skeleton has no "${TORCH_BONE}" - nowhere to hold it`); return { parts, torchInfo, notes }; }
  parts.push({ slot: 'torch', bones: [TORCH_BONE], bytes: nifBytes(arc, path), preTransform: LIGHT_ATTITUDE });   // MWT1
  torchInfo = { id: rec.id, name: rec.name, model: rec.model, bone: TORCH_BONE, fire: !!rec.fire, attitude: true };
  return { parts, torchInfo, notes };
}

/**
 * HT-WAIST (2026-09-24, Mac: "Let the lantern item be able to be hung at the waist instead of having to be held"
 * ... "Let it be a separate animated item on movement"): THE LANTERN AT THE WAIST, on the third-person body.
 *
 * Handheld Torches' port-own `Handling.LanternsAtWaist` hangs a lit lantern at the waist instead of the hand
 * (systems/playerTorch.js lanternAtWaist is the one question). Morrowind has no lantern on a belt either - its
 * carried lights ride Slot_CarriedLeft at the Shield Bone, which is MW-D51's torch - so every number here is the
 * port's own and says so:
 *
 *   the RECORD - pickLanternRecord, pickTorchRecord's own shape for a carriable light named lantern;
 *   the BONE   - `Bip01 Pelvis`, which the retail third-person skeleton carries (Weapon Sheathing's vendored
 *                xbase_anim_sh.nif copies its Bip01 chain: the pelvis at (0, 1.8, 76.4) in the actor's Z-up,
 *                +Y-forward, -X-left units - measured with this port's own buildSkeleton / poseSkeleton);
 *   the HOOK   - HIP_LANTERN_HOOK, off the pelvis in those same axes: the RIGHT hip, clear of the one-handed
 *                scabbard that hangs at the left (Bip01 LongBladeOneHand, (-10.8, 7.8, 86.5)) and of the thigh
 *                (Bip01 R Thigh at x 6.6), a little forward, at belt height (the scabbard's own 86.5);
 *   the HANG   - plumb from the hook, not the pelvis's rotation (mwFirstPerson.js hangAffine), times the swing
 *                law (systems/lanternSwing.js) stepped off the body's motion every frame it is drawn;
 *   the SIZE   - a belt lantern's (hipLanternSize, HT-WAIST-SIZE), whatever size the record's mesh was made at;
 *   the RIG    - the third-person body ALONE: the first-person arms have no hip to hang it on, and a lantern at
 *                the waist is exactly the light the arm does NOT hold.
 *
 * It is never hidden by the carried-left rule (a lantern at the waist is in no hand, so a two-hander, a bow or a
 * spell does not put it away) - only by not being lit.
 */
export const HIP_LIGHT_BONE = 'Bip01 Pelvis';
export const HIP_LIGHT_SLOT = 'hiplight';
export const HIP_LANTERN_HOOK = Object.freeze([14, 5, 9.5]);
/** The hang's rest attitude - and the portrait's: the figure stands still, so its lantern hangs straight down
 *  (the world frame writes the swing back into the hang before it next poses; the picture stays deterministic). */
const PLUMB = Object.freeze([1, 0, 0, 0, 1, 0, 0, 0, 1]);
export function hipLanternPartPaths({ hipLight = false, allLights, has = null }) {
  if (!hipLight) return [];
  const rec = pickLanternRecord(allLights, { has });
  return rec ? [`meshes/${rec.model}`] : [];
}
export function resolveHipLanternPart({ hipLight = false, allLights, find, skeletonBytes, has = null, hasBone = null }) {
  const notes = [];
  const parts = [];
  let hipInfo = null;
  if (!hipLight) return { parts, hipInfo, notes };
  const rec = pickLanternRecord(allLights, { has });
  if (!rec) { notes.push('hiplight: your archives carry no carriable Morrowind lantern (a LIGH record named lantern, with its mesh)'); return { parts, hipInfo, notes }; }
  const path = `meshes/${rec.model}`;
  const arc = find(path);
  if (!arc) { notes.push(`hiplight: ${path} (${rec.id}) is not in your archives`); return { parts, hipInfo, notes }; }
  const carries = hasBone ? hasBone(HIP_LIGHT_BONE) : skeletonHasBone(skeletonBytes, HIP_LIGHT_BONE);
  if (!carries) { notes.push(`hiplight: this skeleton has no "${HIP_LIGHT_BONE}" - nowhere to hang it`); return { parts, hipInfo, notes }; }
  // The hang is the part's own: the swing writes `rot` each frame, the bind fills the hook and the anchor.
  const hang = { rot: Float32Array.from(PLUMB), hookLocal: null, anchor: null };
  parts.push({ slot: HIP_LIGHT_SLOT, bones: [HIP_LIGHT_BONE], bytes: nifBytes(arc, path), hang });
  hipInfo = { id: rec.id, name: rec.name, model: rec.model, bone: HIP_LIGHT_BONE, fire: !!rec.fire };
  return { parts, hipInfo, notes };
}
/**
 * HT-WAIST-SIZE (2026-10-20, Mac: "the lantern attached to the waist in absolutely gigantic on the morrowind model"):
 * THE SCALE A LANTERN'S MESH HANGS AT, from its own height (rig units, mwFirstPerson.js hangAnchor's) - a belt
 * lantern's, systems/lanternSwing.js HIP_LANTERN_HEIGHT, the height Eye Of The Beholder's picture hangs at. Morrowind
 * hangs no lantern on a belt: its carriable lanterns are lights made to hang in a street or be held up in a hand, and
 * HT-WAIST hung the record's mesh at the size its author made it for that - nothing in the hang said how big a
 * lantern at the waist is. 1 for a part with no height to read.
 */
export const hipLanternSize = (height) => (height > 1e-6 ? (HIP_LANTERN_HEIGHT * MW_UNITS_PER_METER) / height : 1);
/** HT-WAIST: a bound hip lantern's hook, anchor and size, measured once on the assembly it hangs from. Answers the
 *  hang (null when none is bound). */
export function hangHipLight(arm) {
  const piece = arm?.pieces?.find((p) => p.slot === HIP_LIGHT_SLOT && p.hang);
  if (!piece) return null;
  const hang = piece.hang;
  hang.hookLocal = hookOnBone(arm, HIP_LIGHT_BONE, HIP_LANTERN_HOOK) ?? [...HIP_LANTERN_HOOK];
  hangAnchor(arm.pieces, hang);
  hang.size = hipLanternSize(hang.height);   // HT-WAIST-SIZE
  return hang;
}

/** MW-CLOAK1: THE CLOAK'S FITS on a third-person assembly (formats/morrowind/mwCloakFit.js) - the cloak eased back over every
 *  piece whose slot `underSlots` names (the body's skin parts and what it wears; null: the cloak is fitted already, as
 *  on a weapon swap), held over CLOAK_FIT_POSES; then each holster bone's pieces against it, slung gear over it and hip
 *  gear pitched under it; and (AUDIT MW-CLOAK) the gear tied to the cloak, every pose after (the assembly's afterPose).
 *  A beast's TAIL and a carried SHIELD are no part of what the cloak covers - each swings on its own through the pose,
 *  and a bulge fitted at rest round either would stand where it no longer is. A body with no cloak answers nulls and
 *  is not touched. Answers `{ cloak, gear, follow, notes }`. */
export function fitThirdPersonCloak(arm, underSlots) {
  const options = cloakBodyOptions(arm, underSlots);
  return fitCloakGear(arm, underSlots, options ? fitCloakOver(arm, options) : null);
}

const isCloakPiece = piece => isCloakSlot(piece.slot);
const cloakCovers = (underSlots, slot) => underSlots.has(slot) && slot !== 'tail' && !/^shield\b/.test(slot);

function cloakBodyOptions(arm, underSlots) {
  if (!underSlots || !arm.pieces.some(isCloakPiece) || arm.pieces.some(p => isWolfCloakSlot(p.slot))) return null;
  return { isCloak: isCloakPiece, isUnder: p => cloakCovers(underSlots, p.slot),
    poses: vanillaAnimatedCloaksEnabled() || simplyAnimatedCloaksEnabled() ? CLOAK_ANIMATED_FIT_POSES : CLOAK_STILL_POSES };
}

function fitCloakGear(arm, underSlots, cloak) {
  const isCloak = isCloakPiece;
  // Hip-mounted one-handed sheaths need a stable, one-time clearance fit,
  // but must not be continuously rotated by followCloak as the cloth animates.
  const hipSheathBones = new Set([
    'bip01 shortbladeonehand', 'bip01 longbladeonehand',
    'bip01 bluntonehand',
  ]);
  const isHipSheath = (p) => {
    if (!HOLSTER_SLOTS.includes(p.slot) || p.attachRef == null) return false;
    const name = String(arm.skeleton.nodes.get(p.attachRef)?.name ?? '').toLowerCase();
    return hipSheathBones.has(name);
  };
  // The stowed shield is rigid gear too: fit it outside the cloak in the rest pose,
  // rather than asking cloth collision to squeeze the cloak into the body/shield gap.
  // The hand-held shield remains excluded by its distinct `shield` slot.
  const isGear = (p) => HOLSTER_SLOTS.includes(p.slot) || /^shield-back\b/i.test(p.slot ?? '');
  const isFollowGear = (p) => isGear(p) && !isHipSheath(p) && !/^shield-back\b/i.test(p.slot ?? '');   // SHIELD-SEAT: the seated shield presses the cloth, it is not held clear of it
  // Give the back-mounted shield a real air gap from the torso, not just the
  // cloak's one-unit clearance. fitStowedGear moves rigid slung pieces along -Y
  // until they clear the cloak; the larger clearance is isolated to this call
  // so ordinary holsters keep their existing fit.
  const hasBackShield = arm.pieces.some((p) => /^shield-back\b/i.test(p.slot ?? ''));
  const gear = fitStowedGear(arm, { isCloak, isGear: underSlots ? isGear : (p) => HOLSTER_SLOTS.includes(p.slot), shieldClearance: hasBackShield ? 1.5 : undefined, pressed: vanillaAnimatedCloaksEnabled() || simplyAnimatedCloaksEnabled(), seatToBody: vanillaAnimatedCloaksEnabled() || simplyAnimatedCloaksEnabled(), compressPelt: vanillaAnimatedCloaksEnabled(), isUnder: (p) => (underSlots ? cloakCovers(underSlots, p.slot) : !/^(shield\b|tail$)/.test(p.slot ?? '')) });   // SHIELD-SEAT: animated cloth is pressed under the shield, the shield stops short of the body
  const follow = vanillaAnimatedCloaksEnabled() && arm.pieces.some((p) => isWolfCloakSlot(p.slot))
    ? null : followCloak(arm, { isCloak, isGear: isFollowGear });
  const notes = (gear ?? []).filter((r) => r.how === 'unresolved').map((r) => (r.slung
    ? `holster @ ${r.bone}: over the cloak it would hang more than ${SLUNG_MOVE_LIMIT} units off the back - it hangs as it was`
    : `holster @ ${r.bone}: no pitch within ${HIP_PITCH_LIMIT} degrees keeps it in front of the cloak - it hangs as it was`));
  if (cloak?.deep) notes.push(`cloak: something under it stands more than ${CLOAK_PUSH_LIMIT} units through it (${cloak.deep} points) - left through, not chased`);
  return { cloak, gear, follow, notes };
}

/** MW-D50: the archives' DIRECTORY - "is this path in any attached
 *  .bsa" - the one question pickWeaponRecord asks of them. Not
 *  findLoaded: that one throws for a path known but not yet read
 *  (MW-LOAD's guard), and a candidate's presence is asked BEFORE the
 *  preload that reads it. */
export const archiveHas = (archives) => (p) => (archives ?? []).some((a) => a.has(p));

/** MW-D50: said ONCE per reason, on the console, beside the card. A
 *  bow that resolves with ammunition in the pack and no arrow on it is
 *  a fault the player sees from the chair and could not name - the
 *  card's note is the same sentence, but the card is a menu away. */
import { ammoCountFor } from '../systems/inventory.js';   // AUDIT 68 S27-ammoCount-dup: the ammunition count's one home, beside the spend law
import { ownWeaponModelFor } from '../characters/ownModels/ownWeaponModels.js';   // FIELD-GUN-MW2: the weapons Morrowind does not have - a leaf too
import { glowUnit } from '../render/weaponGlowGlsl.js';   // WEAPON-GLOW1: the glow's unit off the lens's rows - a leaf
import { drawnPiece } from '../net/appearanceLaw.js';   // APPEARANCES: a worn piece's look - a leaf
import { ghostAlpha } from '../systems/toybox/toyboxGhost.js';   // the toybox's ghost: my own arms drawn see-through

const saidArrow = new Set();
function sayNoArrow(notes) {
  const why = notes.filter((n) => n.startsWith('arrow')).join('; ') || 'no reason recorded';
  if (saidArrow.has(why)) return;
  saidArrow.add(why);
  console.warn(`[mw] the bow carries no arrow - ${why}`);
}

/** TWO-HANDS (bible/05-Combat/Two-Hands.md): the node the LEFT hand's weapon hangs on - Morrowind's own, the bow's
 *  (WEAPON_ATTACH_BONE's MarksmanBow row). Rule 13 mirrors every part on a node whose name holds "Left" (attach.cpp's
 *  substring test - the bow is "the sword's own mesh with X negated", Morrowind-Rules.md section 8), so a sword hung
 *  here is the right hand's sword in the mirror, which is what a second hand holds. */
export const OFF_WEAPON_BONE = weaponAttachBone(MW_WEAPON_TYPE.MarksmanBow);
/**
 * TWO-HANDS AUDIT: THE PAIR'S GUARD ON THE BODY, sized as the sprite lane sizes it (handsLaw.js GUARD) - a share of the
 * arms' own picture, taken as the angle at the eye (FP_FIELD_OF_VIEW's height) and carried to the shoulder by the arm's
 * own proportions at rest (pairGuardDip). A hand that holds a blade drops GUARD.LOWER of THAT BLADE'S OWN height on the
 * picture (TWO-HANDS AUDIT 2: the sprite lane lowers a pair's weapon by LOWER of its drawn height - Mac: "the other weapon
 * in hand should lower slightly" - and the fists' nine pixels, which the first cut gave the 3D pair, "did not read" on a
 * weapon; guardLensDrop, measured once per bound blade); a hand that holds none, the fists' GUARD.DOWN design pixels of
 * DFU's 200-high surface (combat/climbHands.js NATIVE_H) - GUARD_LENS_DROP. No number about any skeleton or weapon: each
 * angle is read off the rig and the blade it holds.
 */
const GUARD_SURFACE_H = 200;
export const GUARD_LENS_DROP = Math.atan((GUARD.DOWN / GUARD_SURFACE_H) * 2 * Math.tan(FP_FIELD_OF_VIEW / 2));
/** TWO-HANDS AUDIT 2: the bone a blade piece is read on for the arms' picture (bladePictureHeight, bladeInnerEdge) - the
 *  left blade on the RIGHT hand's, its own bone's counterpart, unmirrored (a pair holds the left arm as the right's
 *  mirror, which stands its blade as the right stands it); the right blade on its own. */
const pictureBone = (sk, p) => (p.slot === 'offweapon' ? sk.byName.get(counterpartName(sk.nodes.get(p.attachRef)?.name)) : p.attachRef);
/**
 * TWO-HANDS AUDIT 2: a blade's height ON the arms' picture, in the lens's tangent units (the whole picture is
 * 2 tan(FP_FIELD_OF_VIEW / 2) high, as the sprite's surface is its 200 design pixels): rigid piece `p`'s vertices placed
 * on the RIGHT hand's bone at the pose `mats` (the left blade on the Weapon Bone, its own bone's counterpart, unmirrored -
 * a pair at rest holds the left arm as the right's mirror, which stands its blade exactly as tall), seen from the eye
 * (`cameraRef`: the arms' lens looks down the rig's +Y, +Z up), and only as far as the picture shows it - the sprite
 * lane's `h`, the drawn weapon's height, on the 3D body. 0 where none of it is on the picture.
 */
export function bladePictureHeight(arm, mats, cameraRef, p) {
  const eye = mats?.get(cameraRef)?.t;
  if (!eye || !p?.source || p.attachRef == null || !arm?.skeleton) return 0;
  const sk = arm.skeleton;
  const bone = pictureBone(sk, p);
  const at = bone != null ? mats.get(bone) : null;
  if (!at) return 0;
  const v = placeAtBone(p.source, at, false, undefined, p.boneOffset);
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < v.length; i += 3) {
    const ahead = v[i + 1] - eye[1];
    if (!(ahead > 1e-6)) continue;
    const up = (v[i + 2] - eye[2]) / ahead;
    if (up < lo) lo = up;
    if (up > hi) hi = up;
  }
  const edge = Math.tan(FP_FIELD_OF_VIEW / 2);
  const shown = Math.min(hi, edge) - Math.max(lo, -edge);
  return shown > 0 ? shown : 0;
}
/**
 * TWO-HANDS SPREAD: a blade's INNER EDGE on the arms' picture (handsLaw.js pairSpreadAngle) - the angle at the eye,
 * across the picture, from its middle (the eye's x) to the blade's point nearest it, positive on the right hand's own
 * side (the mirror plan's `outward`) - with the arm turned out by `spread` radians as mirrorRig.js turns it (at its top,
 * about the upright line through that top's joint). The weapon's rigid `pieces` are placed as bladePictureHeight places
 * one (the left blade on the RIGHT hand's bone, unmirrored: a pair holds the left arm as the right's mirror, so its edge
 * stands as far off the middle on its own side), seen from the eye (`cameraRef`; the lens looks down the rig's +Y, +Z
 * up), and only the part of it the picture shows top to bottom: each edge of each triangle is cut to the picture's
 * height before its ends are read, so a long blade whose tip runs off the top is measured where it leaves the picture.
 * Null where none of it is on the picture.
 */
export function bladeInnerEdge(arm, mats, cameraRef, pieces, spread = 0) {
  const eye = mats?.get(cameraRef)?.t;
  const sk = arm?.skeleton;
  const plan = eye && sk && arm.fns ? mirrorPlan(sk, GRAPH_ROOT, arm.fns.skelMats) : null;
  const pivot = plan && plan.arms.R.length ? mats.get(plan.arms.R[0])?.t : null;
  if (!pivot) return null;
  const out = plan.outward.R, edge = Math.tan(FP_FIELD_OF_VIEW / 2);
  // the arm's turn out: about the graph's up (+Z) through its top's joint
  const c = Math.cos(-out * spread), s = Math.sin(-out * spread);
  const turned = (at) => {
    const a = at.a, dx = at.t[0] - pivot[0], dy = at.t[1] - pivot[1];
    return {
      a: [c * a[0] - s * a[3], c * a[1] - s * a[4], c * a[2] - s * a[5], s * a[0] + c * a[3], s * a[1] + c * a[4], s * a[2] + c * a[5], a[6], a[7], a[8]],
      t: [pivot[0] + c * dx - s * dy, pivot[1] + s * dx + c * dy, at.t[2]],
    };
  };
  let inner = Infinity;
  for (const p of pieces ?? []) {
    if (!p?.source || p.attachRef == null) continue;
    const bone = pictureBone(sk, p);
    const at = bone != null ? mats.get(bone) : null;
    if (!at) continue;
    const v = placeAtBone(p.source, spread ? turned(at) : at, false, undefined, p.boneOffset);
    // each vertex on the picture, in the lens's tangents: across (out positive) and up; behind the eye, none
    const n = v.length / 3, across = new Float64Array(n), up = new Float64Array(n), ahead = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const d = v[i * 3 + 1] - eye[1];
      if (!(d > 1e-6)) continue;
      ahead[i] = 1;
      across[i] = (out * (v[i * 3] - eye[0])) / d;
      up[i] = (v[i * 3 + 2] - eye[2]) / d;
    }
    // a line in the world is a line on the picture: an edge cut to the picture's height has its nearest point at an end
    const edgeOf = (a, b) => {
      if (!ahead[a] || !ahead[b]) return;
      let lo = 0, hi = 1;
      const dy = up[b] - up[a];
      if (Math.abs(dy) > 1e-12) {
        const t0 = (-edge - up[a]) / dy, t1 = (edge - up[a]) / dy;
        lo = Math.max(0, Math.min(t0, t1));
        hi = Math.min(1, Math.max(t0, t1));
        if (lo > hi) return;
      } else if (Math.abs(up[a]) > edge) return;
      const dx = across[b] - across[a];
      inner = Math.min(inner, across[a] + dx * lo, across[a] + dx * hi);
    };
    const idx = p.indices;
    if (idx && idx.length >= 3) for (let t = 0; t + 2 < idx.length; t += 3) { edgeOf(idx[t], idx[t + 1]); edgeOf(idx[t + 1], idx[t + 2]); edgeOf(idx[t + 2], idx[t]); }
    else for (let i = 0; i < n; i++) edgeOf(i, i);
  }
  return Number.isFinite(inner) ? Math.atan(inner) : null;
}
/**
 * TWO-HANDS AUDIT 2 and SPREAD: A MEASURE OF THE PAIR'S BLADES, TAKEN ONCE PER BOUND BLADE - `measure(b, mats, right,
 * left)` on rig `b`'s build rest pose (`restMats`, the drawn idle's first frame) with each hand's blade (its first
 * piece: the right hand's 'weapon', the left's 'offweapon', null for a hand with none), kept in `memo` with the rig and
 * the pieces it was read off, and taken again only when a blade is bound anew (the pieces are the key). The memo as it
 * stands, a fresh one, or null with no rig.
 */
export function pairBladeMeasure(b, memo, measure) {
  if (!b || !b.ok || !b.arm) return null;
  const right = b.arm.pieces.find((p) => p.slot === 'weapon') ?? null, left = b.arm.pieces.find((p) => p.slot === 'offweapon') ?? null;
  if (memo && memo.of === b && memo.right === right && memo.left === left) return memo;
  return { of: b, right, left, ...measure(b, b.restMats ?? b.arm.mats, right, left) };
}
/** TWO-HANDS AUDIT 2: the guard's measure - each hand's drop on the picture at full guard (guardLensDrop: the blade it
 *  holds, the fists' tuck for a hand with none) and each arm's turn down at its shoulder for it (pairGuardDip). */
export function guardMeasure(b, mats, right, left) {
  const drop = { R: guardLensDrop(b.arm, mats, b.cameraRef, right), L: guardLensDrop(b.arm, mats, b.cameraRef, left) };
  return { drop, dip: pairGuardDip(b.arm, b.cameraRef, mats, drop) };
}
/** TWO-HANDS SPREAD: the spread's measure - the least turn out that stands the pair's blades PAIR_SPREAD.GAP apart on the
 *  picture (handsLaw.js pairSpreadAngle), each blade's inner edge (bladeInnerEdge, every piece of its hand's slot) read
 *  at each turn tried; and the two edges at that turn. */
export function spreadMeasure(b, mats) {
  const rights = b.arm.pieces.filter((p) => p.slot === 'weapon'), lefts = b.arm.pieces.filter((p) => p.slot === 'offweapon');
  const innerAt = (a) => ({ R: bladeInnerEdge(b.arm, mats, b.cameraRef, rights, a), L: bladeInnerEdge(b.arm, mats, b.cameraRef, lefts, a) });
  const angle = pairSpreadAngle(innerAt, FP_FIELD_OF_VIEW);
  return { angle, inner: innerAt(angle) };
}
/** TWO-HANDS SPREAD: the angle a frame on - eased toward `want` (what the pair's blades ask while a pair is held, else
 *  nothing) on PAIR_SPREAD.TAU, and nothing once it has eased all but away with nothing asked. */
export function pairSpreadStep(angle, want, dt) {
  const a = easeTo(angle, want, PAIR_SPREAD.TAU, dt);
  return want === 0 && a < 1e-5 ? 0 : a;
}
/** TWO-HANDS AUDIT 2: the drop on the picture, in radians at the eye, of a hand holding piece `p` at full guard - LOWER of
 *  the blade's own height (bladePictureHeight), or the fists' GUARD_LENS_DROP for a hand that holds none. */
export function guardLensDrop(arm, mats, cameraRef, p) {
  const h = p ? bladePictureHeight(arm, mats, cameraRef, p) : 0;
  return h > 0 ? Math.atan(GUARD.LOWER * h) : GUARD_LENS_DROP;
}
/**
 * The angle each arm turns down at its shoulder at full guard (combat/twoHands/mirrorRig.js `dip`): its drop on the picture
 * (`drop`, per side - guardLensDrop) times the eye's distance to the wrist over the shoulder's - a small turn at the
 * shoulder moves the wrist that many times farther than the same turn at the eye would, so on the picture the hand drops
 * `drop`. Read at the build's rest pose (`mats`, the idle's first frame), per side; the body takes the same angles (one
 * body, one guard). Zeros where a bone is missing.
 */
export function pairGuardDip(arm, cameraRef, mats = arm?.mats, drop = { L: GUARD_LENS_DROP, R: GUARD_LENS_DROP }) {
  const plan = arm?.skeleton && mats && arm.fns ? mirrorPlan(arm.skeleton, GRAPH_ROOT, arm.fns.skelMats) : null;
  const eye = mats?.get(cameraRef)?.t;
  const side = (s) => {
    const sh = plan?.uppers?.[s] != null ? mats.get(plan.uppers[s])?.t : null, wr = plan?.hands?.[s] != null ? mats.get(plan.hands[s])?.t : null;
    if (!eye || !sh || !wr) return 0;
    const reach = Math.hypot(wr[0] - sh[0], wr[1] - sh[1], wr[2] - sh[2]);
    return reach > 1e-6 ? drop[s] * Math.hypot(wr[0] - eye[0], wr[1] - eye[1], wr[2] - eye[2]) / reach : 0;
  };
  return { L: side('L'), R: side('R') };
}
/** A weapon slot's note when the skeleton has no node to hang it on, and when a swap to it fails - the right hand's
 *  sentences, the left hand's too (TWO-HANDS: one sentence, two slots). */
const noBoneNote = (slot, bone, what) => `${slot}: this skeleton has no "${bone}" bone to hang ${what} on`;
const swapFailedNote = (slot, msg) => `${slot}: the swap to this weapon failed - ${msg}`;
/**
 * TWO-HANDS: THE LEFT HAND'S WEAPON - the same record, the same mesh and the same door the right hand's takes
 * (resolveWeaponParts: the port's own models, Morrowind's records by type, material and shape), hung on the left hand's
 * node in a part of its own slot ('offweapon'). No arrow: a pair is two melee weapons (combat/twoHands/handsLaw.js DUAL_TYPES).
 * The node is asked of the skeleton AS ASSEMBLED (`hasBone`, as the holster asks - TWO-HANDS AUDIT): retail's carry no
 * Weapon Bone Left in their bytes, and the player's rigs are given one made by the mirror from their own Weapon Bone
 * (assembleFirstPersonArm's `offWeaponBone`, combat/twoHands/mirrorRig.js offWeaponBoneAddon). Without `hasBone` the bytes are
 * asked. A skeleton that has none even so draws no second weapon and says so - a sword hung anywhere else would hang
 * unmirrored, the wrong way round in the hand.
 */
export function resolveOffWeaponParts({ weapon, allWeapons, find, skeletonBytes, has = null, hasBone = null }) {
  if (!weapon) return { parts: [], info: null, notes: [] };
  const r = resolveWeaponParts({ weapon, hasAmmo: false, allWeapons, find, skeletonBytes, has });
  const main = r.parts.find((p) => p.slot === 'weapon');
  const notes = r.notes.filter((n) => /^weapon[ :@]/.test(n)).map((n) => n.replace(/^weapon/, 'offweapon'));
  if (!main) return { parts: [], info: null, notes };
  const carries = hasBone ? hasBone(OFF_WEAPON_BONE) : skeletonHasBone(skeletonBytes, OFF_WEAPON_BONE);
  if (!carries) {
    return { parts: [], info: null, notes: [...notes, noBoneNote('offweapon', OFF_WEAPON_BONE, r.weaponInfo?.name ?? main.slot)] };
  }
  // AUDIT PISTOLET C6: and the weapon's own attitude on its bone - the Pistolet's grip through the fist
  // (ownWeaponModels.js PISTOL_GRIP_ATTITUDE); the pair's left hung in the raw mesh frame without it. A weapon with none
  // (every Morrowind record's) is the part it always was.
  return { parts: [{ slot: 'offweapon', bones: [OFF_WEAPON_BONE], bytes: main.bytes, ...(main.preTransform ? { preTransform: main.preTransform } : {}) }], info: { ...r.weaponInfo, bone: OFF_WEAPON_BONE }, notes };
}

export function resolveWeaponParts({ weapon, hasAmmo = false, allWeapons, find, skeletonBytes, has = null, firstPerson = false }) {
  const notes = [];
  const parts = [];
  let weaponInfo = null;
  let arrowInfo = null;
  const mwType = dfWeaponToMw(weapon, WEAPONS);
  const pick = modelLookFor(weapon);   // MODEL-LOOKS: the player's chosen record (null on anyone else's weapon)
  // FIELD-GUN-MW2: authored models first. MW-SKY-AXE also uses this seam
  // for the owner's optional steel axe replacement, only when its local
  // mesh AND texture exist; absent files retain the normal record path.
  const own = pick ? null : ownWeaponModelFor(weapon);
  if (own) {
    const path = `meshes/${own.model}`;
    const arc = find(path);
    if (!arc) {
      // Not "your archives do not carry it": ours is SHIPPED, so a miss
      // here is the build's fault and not the player's, and saying so
      // is the difference between a bug report and a wild goose chase.
      notes.push(`weapon: ${path} comes with the game and did not load. This is a game problem, not your files`);
    } else if (!skeletonHasBone(skeletonBytes, own.bone)) {
      notes.push(noBoneNote('weapon', own.bone, own.name));
    } else {
      // RIFLE-STANCE: the row's attitude on the bone (a pistol grip through the fist - ownWeaponModels.js GUN_GRIP_ATTITUDE),
      // and how the arms hold it (combat/gun/rifleStance.js)
      const attitude = firstPerson && 'firstPersonAttitude' in own ? own.firstPersonAttitude : own.attitude;
      parts.push({ slot: 'weapon', bones: [own.bone], bytes: nifBytes(arc, path), ...(attitude ? { preTransform: attitude } : {}) });
      weaponInfo = { id: own.id, name: own.name, model: own.model, type: own.animateAs, bone: own.bone, speed: own.speed, own: true, holdAs: own.holdAs ?? null, attitude: own.attitude ?? null };
    }
    // THE BORROWED TYPE IS WHAT GOES BACK, not None, and it is the
    // difference between a rig and a mesh on a bone: every caller of
    // this function's `mwType` is an ANIMATION question - the stance
    // group, the wind-up and release keys, whether the left hand
    // carries anything - and `animWeaponType` turns None into
    // HandToHand, so the arms would punch while holding the gun.
    //
    // ITS AMMUNITION IS NOT BORROWED. `ammoTypeFor` of a crossbow is
    // Bolt, and the arm below would instance a Morrowind quarrel on
    // the arrow bone. Returning here is what stops it, and `borrowsAmmo`
    // on the row says so where somebody deciding to change this will
    // read it.
    return { mwType: own.animateAs, parts, weaponInfo, arrowInfo, notes };
  }
  if (mwType !== MW_WEAPON_TYPE.None) {
    const rec = pickWeaponRecord(allWeapons, mwType, weapon ? materialName(weapon) : null, { has, shape: dfWeaponShape(weapon, WEAPONS), pick });   // MW-D38; MW-D50: a record the archives carry; MODEL-LOOKS: the chosen one
    if (!rec) {
      notes.push(`weapon: your archives carry no unenchanted Morrowind weapon of type ${mwType}`);
    } else {
      const path = `meshes/${rec.model}`;
      const arc = find(path);
      if (!arc) notes.push(`weapon: ${path} (${rec.id}) is not in your archives`);
      else {
        // MW-D32: the TYPED bone only when the rig CARRIES it - the
        // reference starts from sPartList's "Weapon Bone" and switches
        // to the type's own mAttachBone only `if (found != nodeMap
        // .end())` (npcanimation.cpp:787-795). A rig without "Weapon
        // Bone Left" hangs the bow on "Weapon Bone" rather than
        // dropping it.
        const typed = weaponAttachBone(mwType);
        const bone = typed === 'Weapon Bone' || skeletonHasBone(skeletonBytes, typed)
          ? typed : 'Weapon Bone';
        const weaponBytes = nifBytes(arc, path);
        const attitude = firstPerson ? rec.firstPersonAttitude : rec.thirdPersonAttitude;
        parts.push({ slot: 'weapon', bones: [bone], bytes: weaponBytes, ...(attitude ? { preTransform: attitude } : {}) });
        weaponInfo = { id: rec.id, name: rec.name, model: rec.model, type: mwType, bone, ...(rec.enhancedAxe ? { enhancedAxe: true } : {}),
          // MW-D28: the record's own attack speed (character.cpp:1326).
          speed: rec.speed || 1 };

        // MW-D16 / RULE 24's ARROW. A drawn bow with no round on it is
        // what the port has been drawing; the reference instances the
        // AMMUNITION SLOT's model under getArrowBone() at the
        // "shoot attach" key.
        const ammoType = ammoTypeFor(mwType);
        if (ammoType !== MW_WEAPON_TYPE.None && hasAmmo) {
          const ammoRec = pickWeaponRecord(allWeapons, ammoType, null, { has });   // MW-D50
          if (!ammoRec) {
            notes.push(`arrow: your archives carry no unenchanted Morrowind ammunition of type ${ammoType}`);
          } else {
            const ammoPath = `meshes/${ammoRec.model}`;
            const ammoArc = find(ammoPath);
            if (!ammoArc) notes.push(`arrow: ${ammoPath} (${ammoRec.id}) is not in your archives`);
            else {
              // getArrowBone's two branches. The ACTOR's own bone
              // first; failing that, a node named "ArrowBone" inside
              // the WEAPON's mesh - which brings the weapon's whole
              // transform chain, and its MIRROR, along with it.
              const skelBone = arrowAttachBone(mwType);
              const onActor = skelBone && skeletonHasBone(skeletonBytes, skelBone);
              let pre = null;
              let preClip = null;
              let arrowBone = skelBone;
              if (!onActor) {
                const weaponNif = parseNifOnce(weaponBytes);
                pre = nodeTransformOf(weaponNif, ARROW_FALLBACK_NODE);
                arrowBone = pre ? bone : null;
                // MW-BOW1: and the node MOVES - the bow's own clock carries the ArrowBone from the quiver to the
                // string and back (formats/morrowind/mwPartClock.js). `pre` is its rest; the clock poses it each frame.
                if (pre) preClip = { nif: weaponNif, node: ARROW_FALLBACK_NODE };
              }
              if (!arrowBone) {
                notes.push(`arrow: neither this skeleton's "${skelBone}" bone nor an `
                  + `"${ARROW_FALLBACK_NODE}" node in ${weaponInfo.model} - nowhere to put it`);
              } else {
                parts.push({
                  // MW-D34: `ammo` marks the one part attachArrow
                  // instances BARE - no BoneOffset of its own
                  // (weaponanimation.cpp:87-93, getInstance direct).
                  slot: 'arrow', bones: [arrowBone], bytes: nifBytes(ammoArc, ammoPath), preTransform: pre, preClip,
                  ammo: true,
                });
                arrowInfo = {
                  id: ammoRec.id, name: ammoRec.name, model: ammoRec.model, type: ammoType,
                  bone: arrowBone, viaWeaponMesh: !onActor,
                };
              }
            }
          }
        }
      }
    }
  } else if (weapon) {
    notes.push('weapon: Morrowind has no weapon type for what you are holding');
  }
  // MW-D50: ammunition in the pack, a weapon that takes it, and no
  // arrow resolved - say so where the player can read it.
  if (hasAmmo && weaponInfo && ammoTypeFor(mwType) !== MW_WEAPON_TYPE.None && !arrowInfo) sayNoArrow(notes);
  return { mwType, parts, weaponInfo, arrowInfo, notes };
}

/** MW-BRIG2: THE BODY FILES A WORN MODEL SKINNED FROM THE BODY TAKES TO THE BINDER - the player's own third-person
 *  skin parts (`rows`, playerBodyRows) for the slots it is skinned from (`skinFrom`), SHADOWED OR NOT (the cuirass
 *  hides the very chest it copies; hidden is not drawn, and the skin is still the body's). Nothing for a retail add,
 *  nor for a model the port ships skinned (the steel plate, MW-STEEL4). */
export function ownBodyPaths(add, rows) {
  const slots = new Set([...(add.fitBodySlots ?? []), ...(add.skinFrom ?? [])]);
  return [...slots].flatMap((slot) => rows
    .filter((r) => r.record && r.slot === slot).map((r) => ({ slot, path: `meshes/${r.record.model}` })));
}

/** Resolve the wearer's body NIFs once. Geometry fitting keeps the garment's own renderer/material path;
 *  the legacy skinFrom path remains available for existing armor that explicitly opts into it. */
export function ownBodyPart(add, rows, find) {
  const sources = ownBodyPaths(add, rows).map((b) => ({ slot: b.slot, path: b.path, bytes: nifBytes(find(b.path), b.path) })).filter((b) => b.bytes);
  return {
    ...(add.fitBodySlots ? {
      fitMode: add.fitMode,
      fitBodySlots: add.fitBodySlots,
      ...(add.fitBothSides ? { fitBothSides: true } : {}),
      trouserEase: add.trouserEase,
      fitSources: sources.filter((b) => add.fitBodySlots.includes(b.slot)),
    } : {}),
    ...(add.skinFrom ? { skinFrom: sources.filter((b) => add.skinFrom.includes(b.slot)), fitTo: add.fitTo ?? null } : {}),
  };
}

/** HEAD-HELD: a worn add that covers the head and the hair it hid - a helm's head or hair part, or (MW-FOLK1) an add
 *  that hides them from a part of its own, a townsperson's hood (`hides`). */
const capsHead = (a) => a.partName === 'head' || a.partName === 'hair' || (a.hides ?? []).some((h) => h === 'head' || h === 'hair');

/**
 * HEAD-HELD (FIELD BUGS 2026-10-12b, "morrowind NPCs missing heads" - Boistun, a knight in iron, a nub of neck at his
 * collar): THE SKIN ROWS A HELM HID AND NEVER COVERED. composeWornArmor hides the head and the hair a helm takes
 * (worn.shadows) before the helm's own mesh is read or bound, and a helm that bound nothing - its mesh not in the
 * archives, no shape its bone takes, a parse that threw: each only a note - left the neck alone above the collar. A worn
 * add whose part is the head's or the hair's covers them only if a piece of it bound (`pieces`, the assembly's); when
 * none did, the rows they hid come back - the never-traps law, "every miss is a note and the skin stands". MW-FOLK1:
 * and so does an add that HIDES them from another part - a townsperson's hooded outfit, whose hood is no head or hair
 * part but hides the hair under it (`hides`): it covers them as a helm does, once a piece of it bound. Never the
 * wolf's (its hair is its head's own law, WEREWOLF1). Rows in the skin rows' shape ({ slot, bones, model }).
 */
function skinPartsOf(row) {
  const part = { slot: row.slot, bones: PART_BONES[row.slot] ?? [], model: row.record.model };
  if (row.earsOnly) return [{ ...part, hairMode: 'ears' }];
  return row.earRecord || row.splitHair ? [
    { ...part, hairMode: 'hair' },
    ...(row.earRecord ? [{ ...part, model: row.earRecord.model, hairMode: 'ears' }] : []),
  ] : [part];
}

export function bareHeadRows(rows, worn, pieces, werewolf = false) {
  if (werewolf) return [];
  const hidden = ['head', 'hair'].filter((slot) => (worn?.shadows ?? []).includes(slot));
  if (!hidden.length) return [];
  const caps = new Set((worn?.adds ?? []).filter(capsHead).map((a) => a.slot));
  if ((pieces ?? []).some((p) => caps.has(p.slot))) return [];
  return (rows ?? []).filter((r) => r.record && hidden.includes(r.slot)).flatMap(skinPartsOf);
}

/**
 * MW-D24: THE THIRD-PERSON BODY, built through the very same doors as
 * the arm - rule 6's other skeleton column (tpSkeletonPath), rules 1-3's
 * third-person BODY records (playerBodyRows), the one assembly seam
 * (assembleFirstPersonArm -> bindPartsInto), rule 8's weapon column on
 * THIS skeleton's own bones, and the third-person animation sources
 * (xbase_anim.kf first, npcanimation.cpp:529-533). Runs INSIDE the
 * arm's build while the archives are still open, because a second
 * multi-second walk for the same bytes is pure waste.
 *
 * A body that refuses does NOT refuse the arm: the player keeps first
 * person and the card names the reason the wheel cannot leave it.
 */
async function buildTpBody({
  race, female, beast, faceIndex, faceMatch, weapon, hasAmmo, worn, archives, parts, allWeapons, find, gen = null, texGen = gen,
  appearanceHeadId = null, appearanceHairId = null, hairColor = null, remoteBodySkin = null, remoteCosmetics = false, buildCurrent,
  torch = false, allLights = [],   // MW-D51
  sheathing = true, ammoCount = null,   // WS1: the holster, and the quiver's count (null: a full quiver when there is ammunition)
  hipLight = false,   // HT-WAIST: a lit lantern at the waist
  werewolf = false,   // WEREWOLF1: the transformed werewolf - the wolf's skeleton, head, hair and robe, and its own .kf
  skin = null,   // SHADOW-FANG (AUDIT D2): the wolf's skin, painted here
  vampire = false,   // MWNPC14: a vampire - the race's vampire head (getVampireHead)
  walk = null,   // MWNPC17: an NPC's own head and hair, walked off its seed ({ head, hair } - playerBodyRows)
  npcHint = null,   // MWNPC17: stable NPC seed/tier for deterministic animation variant selection
  flatNude = false,
  ownHeads = false,   // MW-HEADS2: a player's body - the port's own heads where its race has them
  urgent = false,   // LOAD-STALL 3: the player's rig - its pictures ahead of the NPCs' in the pool
}) {
  const exists = (p) => archives.some((a) => a.has(p));
  const cloakRows = (worn?.adds ?? []).filter((row) => isCloakSlot(row.slot));
  for (const row of cloakRows) {
    const resource = `meshes/${row.model}`;
    const assetAvailable = exists(resource);
    modDiagnostics.record({
      level: assetAvailable ? 'info' : 'error',
      phase: 'animation',
      action: 'cloak-resolution',
      modId: 'simply-animated-cloaks',
      resource,
      message: assetAvailable ? 'Worn cloak resolved to a runtime asset' : 'Worn cloak model is absent from all runtime archives',
      details: {
        slot: row.slot,
        selectedModel: row.model,
        assetAvailable,
        female: !!female,
        race: String(race ?? ''),
        selectedStyle: isSimplyCloakModel(row.model) ? 'simply-animated' : 'classic',
        enabled: simplyAnimatedCloaksEnabled(),
      },
    });
  }
  const settingsSkeleton = tpSkeletonPath({ female, beast, werewolf });
  const skeletonPath = correctActorModelPath(settingsSkeleton, exists);
  try {
    // MW-LOAD: covers the skeleton read on the next line.
    await loadFromArchives(archives, [skeletonPath], urgent);
    const skelArc = find(skeletonPath);
    if (!skelArc) return { ok: false, stage: 'skeleton', error: `${skeletonPath} is not in your archives` };
    const skeletonBytes = nifBytes(skelArc, skeletonPath);

    const missingLegMeshes = new Set(worn.adds.filter((row) => row.missingMeshSkin && !exists(`meshes/${row.model}`))
      .flatMap(row => row.pairedFootwear ? [row.missingMeshSkin, row.pairedFootwearShadow] : [row.missingMeshSkin]));
    if (missingLegMeshes.size) worn = { ...worn, shadows: worn.shadows.filter((slot) => !missingLegMeshes.has(slot)) };

    // WEREWOLF1: the wolf's head and hair, by id - every other skin slot is empty, the robe is the body
    const npcHair = werewolf ? null : await npcHairOf(archives, parts, race, female, walk, beast);
    const rows = werewolf ? werewolfHeadRows(parts) : playerBodyRows(parts, race, female, { beast, faceIndex, faceMatch, faceRace: race, vampire, walk, has: exists, ownHeads, appearanceHeadId, appearanceHairId: npcHair?.id ?? appearanceHairId });   // MWNPC14: a vampire's head; MWNPC17: an NPC's own; AUDIT MW-HEADS1: the port's own heads where these archives carry them
    const missing = [];
    // Better Bodies is selected by the actor's own race and sex. The matching
    // texture is registered by basename, so concurrent NPC builds cannot overwrite
    // one another's skin bytes through a shared "current texture" adapter.
    let betterBodiesPart = null;
    // BEASTS: the Argonian's and the Khajiit's whole body from Better Bodies 3.2 (mwBetterBodies.js betterBeastsAssetUrls)
    if (modSetting('morrowind-textures', 'BetterBodiesSource') === 2 && beast && !werewolf && !vampire) {
      try {
        const asset = betterBeastsAssetUrls({ race, female, ...(remoteBodySkin ? { underwear: !showNudity() || remoteBodySkin.underwear !== false } : {}) });
        if (!asset) throw new Error(`no Better Beasts body for race "${String(race)}" / ${female ? 'female' : 'male'}`);
        const [rawBytes, ...skins] = await Promise.all([
          loadBetterBodiesAssetBytes(asset.model, 'Better Beasts NIF'),
          ...asset.textures.map((tex) => loadBetterBodiesAssetBytes(tex.url, 'Better Beasts DDS')),
        ]);
        // its skins carry retail's own names (TX_B_N_Argonian_F_F...): each is renamed in the NIF, same length, to a
        // "b3" name no archive holds - else retail's feet and tail, cut for retail's mesh, answered first
        // BB-ONCE: the renamed copy made once per body (the fetch memo's array is every caller's, never written), and a
        // skin's decode dropped only when its bytes moved
        const stems = asset.textures.map((tex) => { const stem = tex.name.replace(/\.dds$/, ''); return [stem, 'b3' + stem.slice(2)]; });
        const bytes = betterBeastBytes(asset.model, rawBytes, stems);
        stems.forEach(([, own], k) => {
          registerBetterBodiesRaceTexture(archives, `textures/${own}.dds`, skins[k]);
        });
        betterBodiesPart = { slot: 'betterBodies', bones: [], bytes, uvEdits: [], hideSlots: worn.shadows, texturePath: null };
        console.info('[Better Bodies] beast body loaded', { raceKey: asset.raceKey, female, underwear: asset.underwear, skins: asset.textures.length });
      } catch (error) {
        const reason = 'Better Beasts body unavailable: ' + String(error?.message ?? error);
        missing.push(reason);
        console.warn('[Better Bodies] falling back to the standard beast body:', reason);
      }
    }
    if ((flatNude || modSetting('morrowind-textures', 'BetterBodiesSource') === 2) && !beast && !werewolf && !vampire) {
      try {
        const orcInArmor = race === 'orc' && npcHint?.spriteKit != null;
        const asset = betterBodiesAssetUrls({
          race, female,
          ...(flatNude ? { underwear: false, bodyHair: false, baseOnly: true }
            : remoteBodySkin ? { underwear: !showNudity() || remoteBodySkin.underwear !== false, bodyHair: remoteBodySkin.bodyHair === true } : {}),
          ...(orcInArmor ? { underwear: true } : {}),
        });
        if (!asset) throw new Error(`no Better Bodies asset for race "${String(race)}" / ${female ? 'female' : 'male'}`);
        // UV-EDITS-OFF (Gleb, 2026-10-27, from play: the bra at the waist, "stockings" at the thighs and knees): the
        // checked-in bb_skinf_no-uv-edits.json was cut to fit the high-resolution female skin onto Better Bodies' own
        // mesh - which never fits it (the pack ships its own mesh, now drawn with it: betterBodiesAssetUrls). On Better
        // Bodies' own skins it moved the underwear down the body and broke the legs' texture at every shape's edge.
        // Measured live with and without it: without, every skin lands where its painter put it. Kept loadable, not read.
        const uvEdits = [];
        const [rawBytes, textureBytes] = await Promise.all([
          loadBetterBodiesAssetBytes(asset.model, 'NIF'),
          loadBetterBodiesAssetBytes(asset.texture, 'DDS'),
        ]);
        const genderKey = female ? 'f' : 'm';
        const bytes = preparedBetterBodiesBytes(
          asset.model, rawBytes,
          `bb_skin${genderKey}_${asset.geometryRaceKey}`,
          asset.runtimeTextureStem,   // NUDITY-SYNC: the variant's own name, which no other archive answers
        );
        registerBetterBodiesRaceTexture(archives, asset.texturePath, textureBytes);
        betterBodiesPart = {
          slot: 'betterBodies', bones: [], bytes, uvEdits, hideSlots: worn.shadows,
          texturePath: asset.texturePath,
        };
        console.info('[Better Bodies] race/sex body asset loaded', {
          raceKey: asset.raceKey, female, modelBytes: bytes.byteLength,
          textureBytes: textureBytes.byteLength, uvEdits: uvEdits.length,
          wornAdds: worn.adds?.length ?? 0,
        });
      } catch (error) {
        const reason = 'Better Bodies race/sex skin unavailable: ' + String(error?.message ?? error);
        if (flatNude) return { ok: false, stage: 'body', error: reason };
        missing.push(reason);
        console.warn('[Better Bodies] falling back to standard Morrowind body:', reason);
      }
    }
    // MW-D29/D31: the worn verdicts arrive COMPOSED - one arbitration
    // in buildFpArm serves both rigs. shadowSkinRows applies the
    // shadows to the skin rows' bone lists so a right gauntlet hides
    // the right hand and leaves the left on the body. Never-traps:
    // every miss is a note and the skin stands.
    missing.push(...worn.notes);
    let skinRows = shadowSkinRows(
      rows.filter((r) => r.record).flatMap(skinPartsOf),
      worn.shadows);
    if (betterBodiesPart) {
      // The full-body NIF includes chest, groin, arms, legs, hands and feet;
      // only keep the separate head/hair pieces from the race skin set.
      skinRows = skinRows.filter((row) => row.slot === 'head' || row.slot === 'hair');
    }
    // WEREWOLF1: the wolf's hair only while its head is the skin's (npcanimation.cpp:654 - PRT_Head's priority <= 1)
    if (werewolf && worn.shadows.includes('head')) skinRows = skinRows.filter((r) => r.slot !== 'hair');
    for (const row of rows) {
      if (!row.record) missing.push(werewolf ? `${row.slot}: no Werewolf${row.slot === 'head' ? 'Head' : 'Hair'} BODY record - Bloodmoon.esm carries it` : `${row.slot}: no third-person record for this actor`);
    }
    // MW-LOAD: ONE round of ranged reads for everything the block below
    // reads synchronously - every third-person skin part and worn add
    // (the loop's own `meshes/${row.model}`), and the weapon and arrow
    // meshes resolveWeaponParts reads further down.
    // MW-BRIG2: the body a worn model is skinned from - the player's own skin parts for the slots it names, SHADOWED
    // OR NOT (the cuirass hides the very chest it copies; hidden is not drawn, and the skin is still the body's).
    const bodyUnder = (add) => ownBodyPaths(add, rows);
    await loadFromArchives(archives, [
      ...[...skinRows, ...worn.adds].map((row) => `meshes/${row.model}`),
      ...worn.adds.flatMap(bodyUnder).map((b) => b.path),   // MW-BRIG2
      ...weaponPartPaths({ weapon, hasAmmo, allWeapons, has: archiveHas(archives) }),   // MW-D50
      ...torchPartPaths({ torch, allLights, has: archiveHas(archives) }),   // MW-D51
      ...hipLanternPartPaths({ hipLight, allLights, has: archiveHas(archives) }),   // HT-WAIST
    ], urgent);
    const partBytes = [];
    if (betterBodiesPart) partBytes.push(betterBodiesPart);
    for (const row of [...skinRows, ...worn.adds]) {
      const path = `meshes/${row.model}`;
      const arc = find(path);
      if (!arc) { missing.push(`${row.slot}: ${path} is not in your archives`); continue; }
      // Keep each worn item's authored skin source and attach bones. The
      // full-body Better Bodies mesh is a render replacement, not a valid
      // universal weight-transfer source: nearest-surface skin transfer across
      // the whole body can assign cuirass/glove vertices to leg bones.
      partBytes.push({
        slot: row.hairMode === 'ears' ? 'ears' : row.slot, partName: row.hairMode ? 'hair' : row.partName, hairMode: row.hairMode, bones: row.bones, model: path,
        bytes: await texturedPartBytes(path, archives, arc, nifBytes, parseNifOnce, exists, file =>
          noteMaterialIssue(path, row.slot, file, 'Used a lower-priority model with available textures')),
        // Simply Animated Cloak has a foreign skin-root frame; retarget its unknown
        // cloak bones to the actor's chest (Bip01 Spine2), preserving the intended
        // attachment behavior from before the later coordinate experiments.
        ...(isCloakSlot(row.slot) && isSimplyCloakModel(row.model) ? { retargetSkinToBone: 'bip01 spine2' } : {}),
        ...(row.piece ? { morphSlot: wornBodyMorphSlot(row.partName) } : {}),
        ...(row.pairedFootwear ? { pairedFootwear: true } : {}),
        ...ownBodyPart(row, rows, find),
      });   // MW-BRIG2
    }
    if (!partBytes.length) {
      return { ok: false, stage: 'parts', error: werewolf ? 'no werewolf body mesh resolved - its robe, head and hair are Bloodmoon\'s' : `no third-person body mesh resolved for race "${race}"`, notes: missing, rows };
    }
    // Rule 8 on THIS skeleton: the third-person rig carries its own
    // Weapon Bone (vanilla parents it under Bip01 R Hand), so the same
    // record hangs off the same column with no new law.
    const resolvedWeapon = resolveWeaponParts({ weapon, hasAmmo, allWeapons, find, skeletonBytes, has: archiveHas(archives) });   // MW-D50
    partBytes.push(...resolvedWeapon.parts);
    // MW-D51: the held torch, at THIS rig's Shield Bone.
    const resolvedTorch = resolveTorchPart({ torch, allLights, find, skeletonBytes, has: archiveHas(archives) });
    partBytes.push(...resolvedTorch.parts);
    // WS1: THE BONE ADDONS and THE HOLSTER. Every .nif under the base
    // model's and this skeleton's animations/ folders joins the skeleton
    // (injectSkeletonNodes, inside the assembly); the sheathed weapon,
    // its scabbard and its quiver resolve against the skeleton AS IT
    // WILL BE, through a dry injection over the same bytes.
    // WEREWOLF1: the addons are the BASE model's and the wolf's own - and the wolf takes none: OpenMW reads a
    // skeleton's animations/ folder only under `use additional anim sources`, default off, and the base model is
    // not the wolf's (npcanimation.cpp:503-510)
    const boneSourcePaths = werewolf ? [] : boneSourcesFor(TP_BASE_MODEL, skeletonPath, archives);
    await loadFromArchives(archives, [...boneSourcePaths, ...holsterPartPaths({ weaponModel: resolvedWeapon.weaponInfo?.model })], urgent);
    const boneSources = boneSourcePaths.map((path) => ({ name: path, bytes: nifBytes(find(path), path) })).filter((b) => b.bytes);
    const hasSheathingBone = boneProbe(skeletonBytes, boneSources);
    const resolvedHolster = sheathing
      ? resolveHolsterParts({
        mwType: resolvedWeapon.mwType, weaponModel: resolvedWeapon.weaponInfo?.model,
        weaponBytes: resolvedWeapon.parts.find((p) => p.slot === 'weapon')?.bytes ?? null,
        ammo: resolvedWeapon.arrowInfo ? { bytes: resolvedWeapon.parts.find((p) => p.slot === 'arrow')?.bytes ?? null, type: resolvedWeapon.arrowInfo.type } : null,
        ammoCount: ammoCount ?? (hasAmmo ? Number.MAX_SAFE_INTEGER : 0),
        find, hasBone: hasSheathingBone, parseNif: parseNifOnce,
      })
      : { parts: [], info: null, notes: [] };
    partBytes.push(...resolvedHolster.parts);
    // HT-WAIST: the lantern at the waist, at THIS rig's pelvis - the third-person body alone - asked of the
    // skeleton AS IT WILL BE (the addons joined), as the holster is.
    const resolvedHip = resolveHipLanternPart({ hipLight, allLights, find, skeletonBytes, has: archiveHas(archives), hasBone: hasSheathingBone });
    partBytes.push(...resolvedHip.parts);

    if (!buildCurrent()) return { ok: false, stage: 'build', error: 'superseded third-person rig' };
    let arm = await assembleFirstPersonArm({ skeletonBytes, parts: partBytes, boneSources, parseNif: parseNifOnce, offWeaponBone: true });   // MWNPC3: one parse a mesh, every body; TWO-HANDS AUDIT: the left hand's weapon bone
    const hasBoundCloak = (built) => {
      if (!built?.ok) return false;
      return cloakRows.some((row) => {
        const piece = built.arm?.pieces?.find((candidate) => candidate.slot === row.slot);
        if (!piece || piece.kind !== 'skinned' || !(piece.batch?.positions?.length > 0) || !(piece.indices?.length > 0)) return false;
        // A shape can exist in the assembly while every skin influence was skipped because
        // its bone name did not bind. Such a cloak is effectively invisible; trigger the
        // alternate mesh fallback instead of accepting a slot-only false positive.
        const missingInfluence = (built.arm?.notes ?? []).some((note) =>
          note.startsWith(`${row.slot}:`) && /no bone .*influences are skipped/i.test(note));
        return !missingInfluence;
      });
    };
    // If the chosen cloak is absent from the assembled rig, try the other bundled style regardless of which
    // style was selected. This covers incompatible animated skin data and classic meshes rejected by a rig.
    // A fallback is successful only if the cloak piece itself survived assembly, not merely because the body did.
    if (cloakRows.some((row) => isSimplyCloakModel(row.model))
        && (!arm.ok || !hasBoundCloak({ ok: true, arm }))) {
      modDiagnostics.record({
        level: 'warn',
        phase: 'animation',
        action: 'cloak-selected-bind-rejected',
        modId: 'simply-animated-cloaks',
        resource: `meshes/${cloakRows.find((row) => isSimplyCloakModel(row.model))?.model ?? 'unknown'}`,
        message: 'The selected Simply Animated Cloak failed the rig acceptance check before fallback.',
        details: {
          assemblyOk: !!arm.ok,
          stage: arm.stage ?? null,
          error: String(arm.error ?? ''),
          requestedSlots: cloakRows.map((row) => row.slot),
          pieces: (arm.pieces ?? []).filter((piece) => cloakRows.some((row) => piece.slot === row.slot)).map((piece) => ({
            slot: piece.slot,
            kind: piece.kind ?? null,
            positionFloats: piece.batch?.positions?.length ?? piece.positions?.length ?? 0,
            indexCount: piece.indices?.length ?? 0,
            skinBoneCount: piece.batch?.skin?.bones?.length ?? piece.skin?.bones?.length ?? 0,
          })),
          cloakNotes: (arm.notes ?? []).filter((note) => cloakRows.some((row) => String(note).startsWith(`${row.slot}:`))),
        },
      });
    }
    if (cloakRows.length && (!arm.ok || !hasBoundCloak({ ok: true, arm }))) {
      const failures = [];
      const replacements = new Map();
      for (const row of cloakRows) {
        const piece = row.piece ?? {};
        const fallbackStyle = isSimplyCloakModel(row.model) ? 'classic' : 'simply-animated';
        const fallback = ownCloakFor({
          kind: 'clothing',
          name: piece.name ?? CLOTHING_NAME[piece.templateIndex],
          dye: piece.dye ?? 0,
        }, { style: fallbackStyle });
        const path = fallback && `meshes/${fallback.model}`;
        if (!path) { failures.push(`${row.slot}: cannot resolve ${fallbackStyle} cloak fallback`); continue; }
        await loadFromArchives(archives, [path], urgent);
        const arc = find(path);
        if (!arc) { failures.push(`${row.slot}: fallback missing at ${path}`); continue; }
        replacements.set(row.slot, { ...row, model: fallback.model, bytes: nifBytes(arc, path), style: fallbackStyle });
      }
      if (replacements.size === cloakRows.length) {
        const fallbackParts = partBytes.map((part) => replacements.has(part.slot)
          ? { ...part, bytes: replacements.get(part.slot).bytes }
          : part);
        for (const replacement of replacements.values()) {
          if (!fallbackParts.some((part) => part.slot === replacement.slot)) {
            fallbackParts.push({
              slot: replacement.slot, partName: replacement.partName, bones: replacement.bones,
              bytes: replacement.bytes, ...ownBodyPart(replacement, rows, find),
            });
          }
        }
        if (!buildCurrent()) return { ok: false, stage: 'build', error: 'superseded third-person rig' };
        const fallbackArm = await assembleFirstPersonArm({ skeletonBytes, parts: fallbackParts, boneSources, parseNif: parseNifOnce, offWeaponBone: true });
        if (fallbackArm.ok && hasBoundCloak({ ok: true, arm: fallbackArm })) {
          arm = fallbackArm;
          partBytes.splice(0, partBytes.length, ...fallbackParts);
          for (const row of cloakRows) row.model = replacements.get(row.slot).model;
          missing.push('Selected cloak mesh did not bind to this character rig; the alternate bundled cloak mesh was drawn instead');
          modDiagnostics.record({
            level: 'warn', phase: 'animation', action: 'cloak-style-fallback', modId: 'simply-animated-cloaks',
            resource: `meshes/${cloakRows[0].model}`,
            message: 'Selected cloak did not bind; the alternate cloak style was assembled',
            details: {
              race: String(race ?? ''), female: !!female, reasons: failures,
              fallbackModels: [...replacements.values()].map((row) => row.model),
            },
          });
        } else {
          modDiagnostics.record({
            level: 'error', phase: 'animation', action: 'cloak-fallback-failed', modId: 'simply-animated-cloaks',
            resource: `meshes/${cloakRows[0].model}`,
            message: 'Neither the selected cloak nor the alternate cloak mesh produced a bound rig piece',
            details: {
              selectedError: String(arm.error ?? ''), fallbackError: String(fallbackArm.error ?? ''),
              fallbackBound: hasBoundCloak({ ok: !!fallbackArm.ok, arm: fallbackArm }),
              race: String(race ?? ''), female: !!female, reasons: failures,
            },
          });
        }
      } else {
        modDiagnostics.record({
          level: 'error', phase: 'animation', action: 'cloak-fallback-assets-missing', modId: 'simply-animated-cloaks',
          resource: `meshes/${cloakRows[0].model}`,
          message: 'The selected cloak did not bind and an alternate cloak asset could not be resolved',
          details: { race: String(race ?? ''), female: !!female, reasons: failures },
        });
      }
    }
    if (!arm.ok) {
      if (cloakRows.length) modDiagnostics.record({
        level: 'error', phase: 'animation', action: 'cloak-assembly-failed', modId: 'simply-animated-cloaks',
        resource: `meshes/${cloakRows[0].model}`,
        message: 'The selected cloak asset was found but the character rig assembly failed',
        details: { stage: arm.stage || 'assembly', error: String(arm.error ?? ''), race: String(race ?? ''), female: !!female },
      });
      return { ok: false, stage: arm.stage || 'assembly', error: arm.error, notes: [...missing, ...(arm.notes || [])], rows };
    }
    if (cloakRows.length) {
      const bound = arm.pieces.filter((piece) => cloakRows.some((row) => piece.slot === row.slot));
      const cloakTextures = bound.map((piece) => piece.material?.textureFile).filter(Boolean);
      modDiagnostics.record({
        level: bound.length ? 'info' : 'error',
        phase: 'animation',
        action: bound.length ? 'cloak-bound-to-rig' : 'cloak-not-bound-to-rig',
        modId: 'simply-animated-cloaks',
        resource: `meshes/${cloakRows[0].model}`,
        message: bound.length ? 'Worn cloak mesh was accepted by the character rig' : 'Cloak asset was found but produced no bound rig piece',
        details: {
          selectedModel: cloakRows[0].model,
          requestedCloaks: cloakRows.length,
          boundPieces: bound.length,
          skinning: bound.map((piece) => piece.kind ?? (piece.skin ? 'skinned' : 'unknown')),
          textures: cloakTextures,
          skeletonBones: arm.skeleton?.byName?.size ?? null,
          race: String(race ?? ''),
          female: !!female,
        },
      });
    }
    // HEAD-HELD: a helm that bound nothing gives back the head and hair it hid - assembled again with them, never headless
    const bare = bareHeadRows(rows, worn, arm.pieces, werewolf);
    const boundSlots = new Set(arm.pieces.map((p) => p.slot));
    const failedLegwear = worn.adds.filter((row) => worn.shadows.includes(row.missingMeshSkin) && !boundSlots.has(row.slot));
    const bareLegs = new Set(failedLegwear
      .filter((row) => !worn.adds.some((other) => other.partName === row.partName && boundSlots.has(other.slot)))
      .flatMap(row => row.pairedFootwear ? [row.missingMeshSkin, row.pairedFootwearShadow] : [row.missingMeshSkin]));
    if (failedLegwear.some((row) => row.wholeTrousers)) {
      for (const slot of worn.shadows.filter((key) => /^(upperleg|knee):/.test(key))) {
        const [region, side] = slot.split(':');
        const part = `${side} ${region === 'upperleg' ? 'upper leg' : region}`;
        if (!worn.adds.some((row) => row.partName === part && boundSlots.has(row.slot))) bareLegs.add(slot);
      }
    }
    if (bare.length || bareLegs.size) {
      const recoveredLegs = betterBodiesPart ? [] : shadowSkinRows(
        rows.filter((row) => row.record && /^(groin|upperleg|knee|ankle|foot)$/.test(row.slot)).flatMap(skinPartsOf),
        worn.shadows.filter((slot) => !bareLegs.has(slot)),
      ).map((row) => ({ ...row, bones: row.bones.filter((bone) => bareLegs.has(`${row.slot}:${bone.split(' ')[0]}`) || bareLegs.has(row.slot)) }))
        .filter((row) => row.bones.length);
      await loadFromArchives(archives, [...bare, ...recoveredLegs].map((r) => `meshes/${r.model}`), urgent);
      const back = [...bare, ...recoveredLegs].flatMap((r) => {
        const path = `meshes/${r.model}`, arc = find(path);
        return arc ? [{ ...r, slot: r.hairMode === 'ears' ? 'ears' : r.slot, partName: r.hairMode ? 'hair' : undefined, bytes: nifBytes(arc, path) }] : [];
      });
      const revivedBody = betterBodiesPart && bareLegs.size;
      const retryParts = revivedBody ? partBytes.map((row) => row === betterBodiesPart
        ? { ...row, hideSlots: row.hideSlots.filter((slot) => !bareLegs.has(slot)) } : row) : partBytes;
      if (!buildCurrent()) return { ok: false, stage: 'build', error: 'superseded third-person rig' };
      const again = back.length || revivedBody ? await assembleFirstPersonArm({ skeletonBytes, parts: [...retryParts, ...back], boneSources, parseNif: parseNifOnce, offWeaponBone: true }) : null;
      if (again?.ok) {
        arm = again;
        skinRows.push(...bare, ...recoveredLegs);
        if (bare.length) {
          const cap = worn.adds.find(capsHead);
          missing.push(`${cap?.partName === 'outfit' ? cap.slot : 'helm'}: none of it bound - the ${bare.map((r) => r.slot).join(' and ')} drawn bare`);   // MW-FOLK1: a hood's outfit by its own name
        }
        if (bareLegs.size) missing.push(`legwear: panels did not bind - ${[...bareLegs].join(', ')} drawn bare`);
      }
    }
    arm.legWear = worn.adds.filter(row => row.legWear || isGreavesPanel(row) || isArmourHipPanel(row));
    const fittedCalves = fitTrouserCalves(arm, arm.legWear);
    if (fitThighPlates(arm, arm.legWear) || fittedCalves) poseAssembly(arm);
    if (fitTrousersUnderGreaves(arm, arm.legWear)) poseAssembly(arm);
    if (fitTrouserHips(arm, arm.legWear)) poseAssembly(arm);
    if (tuckTrouserCuffs(arm, arm.legWear)) poseAssembly(arm);
    prepareEquipmentFit(arm);
    hangHipLight(arm);   // HT-WAIST: the hook and the anchor, once, on the assembled skeleton
    const cloakUnderRows = [...skinRows, ...worn.adds, ...(betterBodiesPart ? [{ slot: 'betterBodies' }] : [])];
    if (!buildCurrent()) return { ok: false, stage: 'build', error: 'superseded third-person rig' };
    const underSlots = new Set(cloakUnderRows.map(row => row.slot));
    const fitOptions = cloakBodyOptions(arm, underSlots);
    let cloth = null;
    if (fitOptions) {
      const prepared = await prepareCloakFit(arm, fitOptions);
      if (!buildCurrent()) return { ok: false, stage: 'build', error: 'superseded third-person rig' };
      cloth = applyPreparedCloakFit(arm, prepared);
    }
    const cloakFit = fitCloakGear(arm, underSlots, cloth);
    // The layered heavy pelt owns one shared cage, not five disconnected cloth
    // solvers. It is animated only by the Vanilla Animated setting.
    if (vanillaAnimatedCloaksEnabled()) {
      arm.wolfPeltMotion = createWolfPeltMotion(arm.pieces);
      arm.wolfPeltUnderSlots = underSlots;
    }
    // Both animated modes share the same bounded secondary-cloth solver, but
    // retain their own source mesh and bind path. Vanilla Animated uses the classic
    // cloak unchanged; Simply mode uses the mod NIF and its authored skin binding
    // (including the compatibility retarget above). Physics is applied only after
    // the ordinary cloak fit, so it cannot be used to compensate for a bad rest pose.
    if (vanillaAnimatedCloaksEnabled() || simplyAnimatedCloaksEnabled()) {
      for (const row of cloakRows) {
        if (isWolfCloakSlot(row.slot)) continue;   // Shared heavy-pelt cage above; never the fabric solver.
        const simplyMesh = isSimplyCloakModel(row.model);
        if (simplyAnimatedCloaksEnabled() !== simplyMesh) continue;
        const piece = arm.pieces.find((candidate) => candidate.slot === row.slot
          && candidate.kind === 'skinned'
          && candidate.batch?.positions?.length
          && candidate.indices?.length);
        if (!piece) {
          modDiagnostics.record({
            level: 'warn',
            phase: 'animation',
            action: 'cloak-physics-piece-missing',
            modId: 'simply-animated-cloaks',
            resource: `meshes/${row.model}`,
            message: simplyMesh
              ? 'The Simply cloak did not produce a skinned piece; its normal bind path is left unchanged.'
              : 'The classic cloak did not produce a skinned piece; vanilla placement is left unchanged.',
            details: { slot: row.slot, model: row.model },
          });
          continue;
        }
        const physics = createCloakPhysics(piece);
        if (physics) {
          piece.clothPhysics = physics;
          piece.clothPhysicsMaxOffset = physics.maxOffset;
          // Retain the resolved asset so diagnostics identify the exact mesh and mode.
          piece.clothPhysicsResource = `meshes/${row.model}`;
          piece.clothPhysicsFallbackMesh = !simplyMesh;
          piece.clothPhysicsUnderSlots = new Set(cloakUnderRows.map((underRow) => underRow.slot));
          modDiagnostics.record({
            level: 'info',
            phase: 'animation',
            action: 'cloak-physics-created',
            modId: 'simply-animated-cloaks',
            resource: `meshes/${row.model}`,
            message: simplyMesh
              ? 'Secondary cloth motion was attached after binding the Simply cloak mesh; authored skin placement is retained.'
              : 'Secondary cloth motion was attached to the classic cloak mesh; its authored placement is retained.',
            details: {
              vertices: physics.pos.length / 3,
              constraints: physics.edges.length,
              pinnedVertices: physics.pinned.reduce((sum, pinned) => sum + pinned, 0),
              maxOffset: physics.maxOffset,
              fallbackMesh: !simplyMesh,
            },
          });
        } else {
          modDiagnostics.record({
            level: 'warn',
            phase: 'animation',
            action: 'cloak-physics-unavailable',
            modId: 'simply-animated-cloaks',
            resource: `meshes/${row.model}`,
            message: simplyMesh
              ? 'The Simply cloak piece could not initialize secondary cloth motion; its current skin binding is retained.'
              : 'The classic cloak piece could not initialize secondary cloth motion; its original placement is retained.',
            details: {
              fallbackMesh: !simplyMesh,
              positionsType: piece.batch?.positions?.constructor?.name ?? null,
              positionFloats: piece.batch?.positions?.length ?? 0,
              indexCount: piece.indices?.length ?? 0,
            },
          });
        }
      }
    }
    // MW-LOAD: covers collectArmTextures' synchronous reads - rule 36's
    // ladder over the names the assembled pieces carry, which are only
    // knowable now that the NIFs are parsed.
    await preloadArmTextures([...arm.pieces, ...(arm.effects ?? [])], archives, texGen, urgent);   // MAC-Q: and the flame's
    const textures = collectArmTextures([...arm.pieces, ...(arm.effects ?? [])], archives, texGen);
    const pendingSet = arm.pieces.filter(p => {
      const file = p.material?.textureFile;
      return file && /(?:^|[\\/])pixal_(?:barbarian|wolf_)/i.test(file) && !textures.get(file)?.ok;
    });
    if (pendingSet.length) {
      for (const p of pendingSet) {
        const key = texGen + ':' + p.material.textureFile;
        TEXTURE_CACHE.delete(key);
        PENDING_TEXTURES.delete(key);
      }
      await preloadArmTextures(pendingSet, archives, texGen, true);
      for (const [file,entry] of collectArmTextures(pendingSet, archives, texGen)) {
        if (!entry.ok) throw new Error('Outfit texture unavailable: '+file+' / '+entry.error);
        textures.set(file,entry);
      }
    }
    if (werewolf) await preskinTextures(arm.pieces, textures, skin);   // SHADOW-FANG (AUDIT D2): the skin, here and not in the frame

    const chosenHairColor = werewolf ? null : (npcHair?.color ?? hairColor);
    const hairTints = await prepareHairTints(arm.pieces, textures, chosenHairColor);
    if (flatNude) {
      // The Better Bodies archive uses untextured single triangles as
      // placeholders on one side. They have no visible ground contact.
      arm.pieces = arm.pieces.filter(piece =>
        piece.slot !== 'betterBodies' || piece.material?.textureFile || piece.indices.length !== 3);
      poseAssembly(arm, { motion: flatNudeMotion });
      if (!arm.motionFit || !arm.pieces.some(piece => piece.slot.startsWith('betterBodies'))) {
        return { ok: false, stage: 'body', error: 'the resting figure could not bind' };
      }
      return {
        ok: true, arm, flatNude, rows, textures, hairColor: chosenHairColor, hairTints,
        skeletonPath, settingsSkeleton, mwType: resolvedWeapon.mwType,
        sources: [], sourcePaths: [], groups: [], groupSet: new Set(), pieces: arm.pieces.length,
        notes: missing,
      };
    }
    const sourcePaths = tpAnimSources(skeletonPath, exists, { werewolf });   // WEREWOLF1: the wolf's .kf alone
    if (!sourcePaths.length) {
      return {
        ok: false, stage: 'clip',
        error: werewolf ? `no werewolf animation file - ${animSourceName(skeletonPath)} is not in your archives`
          : `no third-person animation file - neither ${animSourceName(TP_BASE_MODEL)} `
          + `nor ${animSourceName(skeletonPath)} is in your archives`,
        notes: missing, rows,
      };
    }
    // MW-LOAD: covers cachedClipReport's bytesOf below - the .kf
    // animation sources, read synchronously inside the callback.
    await loadFromArchives(archives, sourcePaths, urgent);
    if (!buildCurrent()) return { ok: false, stage: 'build', error: 'superseded third-person rig' };
    const sources = [];
    for (const p of sourcePaths) {
      const archive = find(p);
      const one = await cachedClipReport(gen, skeletonPath, p, archive.immutableEntryOwner ?? archive, () => archive.get(p), arm.skeleton);
      if (!one.ok) return { ok: false, stage: 'clip', error: `${p}: ${one.error}`, notes: missing, rows };
      sources.push({
        name: p, keys: one.keys, groups: one.groups, groupSet: new Set(one.groups),
        trackMap: one.trackMap, binding: one.binding,
        wouldAccumRoot: accumRootRef(arm.skeleton, one.trackMap),
      });
    }
    // OpenMW Dynamic Animations third-person catalog. The original OpenMW Lua
    // controller is not executable here; its KF variants are translated to the
    // runtime's canonical groups and one variant per group is chosen deterministically
    // from this actor's stable identity. Walk-only user selectors below retain priority.
    if (!werewolf) {
      const dynamicAssets = await loadOpenMWDynamicThirdPersonAnimationAssets({ skeletonPath, race });
      const seed = [npcHint?.seed ?? '', npcHint?.tier ?? '', skeletonPath, race, female ? 'female' : 'male', beast ? 'beast' : 'biped',
        faceIndex ?? '', appearanceHeadId ?? '', appearanceHairId ?? '',
        walk?.head?.model ?? walk?.head?.id ?? '', walk?.hair?.model ?? walk?.hair?.id ?? ''].join('|');
      const selectedDynamicAssets = selectOpenMWDynamicAnimationVariants(dynamicAssets, seed);
      for (const asset of selectedDynamicAssets) {
        const report = await cachedClipReport(gen, skeletonPath, asset.name, asset.bytes, () => asset.bytes, arm.skeleton);
        logAnimationDiagnostic(`odar|${skeletonPath}|${asset.name}`, {
          family: 'openmw-dynamic-third-person', rig: skeletonPath, file: asset.name,
          targetGroup: asset.targetGroup, ok: !!report.ok, error: report.ok ? null : report.error,
          groups: report.groups ?? [], keyCount: report.keys?.length ?? 0,
          matchedTracks: report.binding?.matched?.length ?? 0,
        });
        if (!report.ok) {
          missing.push(`OpenMW Dynamic Animations clip ${asset.name}: ${report.error}`);
          continue;
        }
        if (!(report.binding?.matched?.length)) {
          missing.push(`OpenMW Dynamic Animations clip ${asset.name}: no tracks bind to this rig; archive source retained`);
          continue;
        }
        const sourceGroup = String(asset.sourceGroup ?? '').toLowerCase();
        const targetGroup = String(asset.targetGroup ?? '').toLowerCase();
        let groups;
        let keys;
        if (targetGroup === 'armposes') {
          const poseGroups = report.groups.filter((name) => /^arms/i.test(name));
          const sourceGroups = poseGroups.length ? poseGroups : report.groups;
          groups = [...new Set(sourceGroups.map((name) => String(name).toLowerCase()))];
          keys = normalizeAnimationGroupKeys(report.keys, sourceGroups);
        } else {
          const aliases = new Set([sourceGroup, sourceGroup.replace(/^[xz]/, ''), targetGroup,
            `x${targetGroup}`, `z${targetGroup}`]);
          const sourceGroups = report.groups.filter((name) => aliases.has(String(name).toLowerCase()));
          keys = remapAnimationGroupKeys(report.keys, sourceGroups, targetGroup);
          groups = sourceGroups.length ? [targetGroup] : [];
        }
        if (!groups.length || !keys.length) {
          missing.push(`OpenMW Dynamic Animations clip ${asset.name}: no compatible ${targetGroup} group; archive source retained`);
          continue;
        }
        sourcePaths.push(asset.name);
        sources.push({
          name: asset.name, keys, groups, groupSet: new Set(groups),
          trackMap: report.trackMap, binding: report.binding,
          wouldAccumRoot: accumRootRef(arm.skeleton, report.trackMap),
          animationFamily: 'dynamic-third-person', animationPack: 'openmw-dynamic-animations',
        });
      }
    }
    // MW-ANIM-1: The uploaded Simply Walking set replaces WALK groups only.
    // The separate Feminine Walk Cycle is a female-only, walk-only override;
    // other actions keep the game's own sources and priority.
    if (!werewolf && !beast) {
      const walkAssets = await loadWalkAnimationAssets({ female, shield: carriesShield({ ok: arm.ok, arm }) });
      for (const asset of walkAssets) {
        const report = await cachedClipReport(gen, skeletonPath, asset.name, asset.bytes, () => asset.bytes, arm.skeleton);
        if (asset.animationOverhaul || asset.family === 'all') {
          logAnimationDiagnostic(`mao|${skeletonPath}|${asset.name}`, {
            family: 'morrowind-animation-overhaul', rig: skeletonPath, file: asset.name,
            ok: !!report.ok, error: report.ok ? null : report.error,
            groups: report.groups ?? [], keyCount: report.keys?.length ?? 0,
            matchedTracks: report.binding?.matched?.length ?? 0,
          });
        }
        if (!report.ok) {
          const reason = `walk animation ${asset.name}: ${report.error}`;
          missing.push(reason);
          console.warn('[Morrowind animations] replacement KF could not be parsed/bound; vanilla walk retained:', reason);
          continue;
        }
        const { isOverhaul, familyKeys, familyGroups } = selectAnimationFamily(asset, report);
        if (!familyGroups.length || !familyKeys.length) {
          const reason = `locomotion animation ${asset.name}: no usable ${asset.family || 'walk'} groups; vanilla source retained`;
          missing.push(reason);
          console.warn('[Morrowind animations] replacement KF has no recognised locomotion groups; vanilla source retained:', {
            asset: asset.name, family: asset.family || 'walk', groups: report.groups, keyCount: report.keys.length,
          });
          continue;
        }
        sources.push({
          name: asset.name,
          keys: familyKeys,
          groups: familyGroups,
          groupSet: new Set(familyGroups),
          trackMap: report.trackMap,
          binding: report.binding,
          wouldAccumRoot: accumRootRef(arm.skeleton, report.trackMap),
          walkOnly: asset.family === 'walk',
          runOnly: asset.family === 'run',
          animationOverhaul: isOverhaul,
          animationFamily: asset.family,
          walkVariant: asset.variant,
        });
      }
    }
    // Hit Reactions Animated v2: third-person human and beast rigs only, and
    // only reaction/death groups. Rig-folder filtering in the loader prevents
    // male, female, and beast clips from competing; locomotion/weapon groups stay untouched.
    if (!werewolf && !/\.1st\.nif$/i.test(skeletonPath)) {
      const assets = await loadHitReactionAnimationAssets({ skeletonPath });
      const reactionGroup = /^(?:x)?(?:hit|stagger|death)/i;
      let nextHitGroup = 1;
      let nextDeathGroup = 1;
      for (const asset of assets) {
        const report = await cachedClipReport(gen, skeletonPath, asset.name, asset.bytes, () => asset.bytes, arm.skeleton);
        logAnimationDiagnostic(`hit|${skeletonPath}|${asset.name}`, {
          family: 'hit-reactions-v2', rig: skeletonPath, file: asset.name,
          ok: !!report.ok, error: report.ok ? null : report.error,
          groups: report.groups ?? [], keyCount: report.keys?.length ?? 0,
          matchedTracks: report.binding?.matched?.length ?? 0,
        });
        if (!report.ok) { missing.push(`Hit reaction clip ${asset.name}: ${report.error}`); continue; }
        if (!(report.binding?.matched?.length)) {
          missing.push(`Hit reaction clip ${asset.name}: no tracks bind to this rig; archive reaction retained`);
          continue;
        }
        const sourceGroups = report.groups.filter((name) => reactionGroup.test(name));
        if (!sourceGroups.length) {
          missing.push(`Hit reaction clip ${asset.name}: no hit/stagger/death group; archive fallback retained`);
          continue;
        }
        // The OpenMW pack names clips HitReact/StaggerBack/DeathBack, while
        // this runtime requests hit1..hitN and death1..deathN. Adapt the
        // text-key group so the existing deterministic combat selector can play it.
        const target = hitReactionTargetGroup(asset.name, nextHitGroup, nextDeathGroup);
        if (!target) continue;
        const keys = remapAnimationGroupKeys(report.keys, sourceGroups, target.group);
        if (!keys.length) {
          missing.push(`Hit reaction clip ${asset.name}: no usable text keys for ${target.group}`);
          continue;
        }
        if (target.family === 'death') nextDeathGroup++;
        else nextHitGroup++;
        const groups = [target.group];
        sourcePaths.push(asset.name);
        sources.push({
          name: asset.name, keys, groups, groupSet: new Set(groups),
          trackMap: report.trackMap, binding: report.binding,
          wouldAccumRoot: accumRootRef(arm.skeleton, report.trackMap),
          animationFamily: 'hit-reaction', animationPack: 'hit-reactions-v2',
          reactionKind: /stagger/i.test(asset.name) ? 'stagger' : target.family,
        });
      }
    }
    const groupSet = new Set(sources.flatMap((so) => so.groups));
    const idleProbe = composeStanceGroup(FP_IDLE_BASE, animWeaponType(resolvedWeapon.mwType, true), (n) => groupSet.has(n));
    if (!idleProbe.group) {
      return { ok: false, stage: 'clip', error: `this .kf names no "${FP_IDLE_BASE}" group and no weapon-suffixed variant of one`, notes: missing, rows };
    }
    const idlePick = pickAnimSource(sources, idleProbe.group, resetClip, { loopFallback: true });
    if (!idlePick) {
      return { ok: false, stage: 'clip', error: `no source gives group "${idleProbe.group}" a start and a stop key`, notes: missing, rows };
    }
    const accumRoot = sources.reduce((acc, so) => (acc ?? so.wouldAccumRoot), null) ?? null;
    for (const so of sources) so.accumRoot = accumRoot;
    prepareShirtFitPoses(arm, sources, accumRoot);
    poseAssembly(arm, { tracks: idlePick.source.trackMap, sampleTrack, time: idlePick.state.startTime, accumRoot });

    return {
      ok: true,
      arm,
      tracks: idlePick.source.trackMap,
      accumRoot,
      keys: idlePick.source.keys,
      sources,
      sourcePaths,
      clip: idlePick.state,
      groups: [...groupSet].sort(),
      groupSet,
      mwType: resolvedWeapon.mwType,
      textures,
      hairColor: chosenHairColor, hairTints,
      cosmeticDyes: remoteCosmetics || worn.adds.some(row => row.piece?.cosmeticDye != null) ?
        new Map(worn.adds.filter(row => row.piece?.cosmeticDye != null).map(row => [row.slot, row.piece.cosmeticDye])) : null,
      skeletonPath,
      settingsSkeleton,
      weapon: resolvedWeapon.weaponInfo,
      arrow: resolvedWeapon.arrowInfo,
      torch: resolvedTorch.torchInfo,   // MW-D51
      hipLight: resolvedHip.hipInfo,   // HT-WAIST
      hipLightTried: !!hipLight,   // HT-WAIST: asked at the build - a refusal here is not asked again (MW-TORCH F3's law)
      holster: resolvedHolster.info,   // WS1
      boneSources: boneSourcePaths,   // WS1: the addons this skeleton took
      sheathing,
      werewolf: !!werewolf,   // WEREWOLF1
      leftArm: blendMaskBones(arm.skeleton),   // MW-D51: rule 25's LeftArm mask on THIS skeleton
      rows,
      notes: [...missing, ...resolvedWeapon.notes, ...resolvedTorch.notes, ...resolvedHip.notes, ...resolvedHolster.notes, ...cloakFit.notes, ...(arm.notes || [])],   // MW-CLOAK1: and the cloak's
      pieces: arm.pieces.length,
      // MW-D24: the live weapon swap re-resolves against THIS skeleton's
      // bones, exactly as the arm's swap does against its own.
      skeletonBytes,
    };
  } catch (err) {
    return { ok: false, stage: 'build', error: err && err.message ? err.message : String(err) };
  }
}

/**
 * MWNPC9 (bible/04-Characters/Morrowind-NPCs.md section 14b): A CREATURE'S BODY, BUILT. The CREA record by id (the
 * last master that carries it wins - the load order), its model through rule 18's actor path (the "x" variant when
 * its .kf is there), assembled as its own skeleton and body (formats/morrowind/mwFirstPerson.js assembleCreature), textured as a
 * body is, and animated from its sources - xbase_anim first for a Bipedal one, then its own (creatureanimation.cpp).
 * Nothing is worn, held, hung or faced, and there is no first person: the answer is the third-person body, shaped as
 * buildTpBody's so the rig, the GPU skin and the sprite take it unchanged, standing also as `built` (no arm), with the
 * record (`creature`) and XSCL as a uniform scale (Creature::adjustScale - weight and height alike).
 */
async function buildCreatureBody({ creature, flies = false, swims = false, glides = false, deps = null }) {
  const ids = [].concat(creature).map((c) => String(c || '').toLowerCase());   // the candidates, in the match's order (characters/creatureBodies.js)
  try {
    const d = deps || await loadRigDataSource();
    const archives = await d.loadMorrowindArchives();
    if (!archives.length) return { ok: false, stage: 'data', error: 'no Morrowind .bsa attached' };

    const esmNames = await morrowindRecordLoadOrder(d);   // AUDIT MW-NPC D6
    if (!esmNames.length) return { ok: false, stage: 'data', error: 'no Morrowind .esm attached - the creature records live there' };
    const gen = adoptMemoGeneration(d.morrowindDataGeneration);
    const found = new Map();
    for (const n of esmNames) {
      const records = typeof d.loadMorrowindArmRecords === 'function' ? await d.loadMorrowindArmRecords(n) : null;
      let list;
      if (records) list = armRecordsOf(records, 'creatures');
      else {
        const bytes = await d.loadMorrowindFile(n);
        const key = gen === null ? null : `${gen}:${n}:${bytes.byteLength}:creatures`;
        list = key ? ESM_WALK_CACHE.get(key) : undefined;
        if (list === undefined) { list = creatureRecords(bytes); if (key) ESM_WALK_CACHE.set(key, list); }
      }
      for (const c of list) if (ids.includes(c.id)) found.set(c.id, c);   // the last record wins - a later one in a master, a later master
    }
    const rec = ids.map((i) => found.get(i)).find(Boolean) ?? null;   // the first candidate the masters carry
    if (!rec) return { ok: false, stage: 'record', error: `no CREA record ${ids.map((i) => `"${i}"`).join(' or ')} in ${esmNames.join(', ')}` };
    // Winged Twilight has no flight cycle. The Seducer's motor translates its idle pose through the air.
    const glide = flies && glides && rec.id === 'winged twilight';
    if (swims && (rec.flags & CREA_FLAG.Swims) === 0) return { ok: false, stage: 'record', error: 'the creature record does not swim' };
    if (flies && !glide && (rec.flags & CREA_FLAG.Flies) === 0) return { ok: false, stage: 'record', error: 'the creature record does not fly' };
    const exists = (p) => archives.some((a) => a.has(p));
    const find = (p) => findLoaded(archives, p);
    const modelPath = correctActorModelPath(`meshes/${rec.model}`, exists);
    await loadFromArchives(archives, [modelPath]);
    const arc = find(modelPath);
    if (!arc) return { ok: false, stage: 'model', error: `${modelPath} is not in your archives` };
    const modelBytes = nifBytes(arc, modelPath);
    const arm = await assembleCreature({ modelBytes, parseNif: parseNifOnce });   // MWNPC3: one parse a mesh, every body
    if (!arm.ok) return { ok: false, stage: arm.stage || 'assembly', error: arm.error, notes: arm.notes || [] };
    if (ids.includes('skeleton warrior')) {
      // TEXTURE.270: an axe in the right hand and a round shield on the left.
      const kit = [
        ['creatureAxe', 'Weapon Bone', 'meshes/w/w_waraxe_iron.nif'],
        ['creatureShield', 'Shield Bone', 'meshes/a/shield_nordic_leather.nif'],
      ];
      for (const [slot, bone, path] of kit) {
        if (!arm.skeleton.byName.has(bone.toLowerCase()) || !exists(path)) continue;
        await loadFromArchives(archives, [path]);
        const archive = find(path);
        if (archive) bindPartsInto(arm, [{ slot, bones: [bone], bytes: nifBytes(archive, path) }]);
      }
    }
    const texGen = textureGen(gen, CHAR_TEXTURE_MAX);   // a creature is always another's body
    await preloadArmTextures([...arm.pieces, ...(arm.effects ?? [])], archives, texGen);
    const textures = collectArmTextures([...arm.pieces, ...(arm.effects ?? [])], archives, texGen);
    const bipedal = (rec.flags & CREA_FLAG.Bipedal) !== 0;
    const sourcePaths = creatureAnimSources(modelPath, exists, { bipedal });
    if (!sourcePaths.length) return { ok: false, stage: 'clip', error: `no animation file - ${animSourceName(modelPath)} is not in your archives`, notes: arm.notes };
    await loadFromArchives(archives, sourcePaths);
    const sources = [];
    for (const p of sourcePaths) {
      const archive = find(p);
      const one = await cachedClipReport(gen, modelPath, p, archive.immutableEntryOwner ?? archive, () => archive.get(p), arm.skeleton);
      if (!one.ok) return { ok: false, stage: 'clip', error: `${p}: ${one.error}`, notes: arm.notes };
      sources.push({ name: p, keys: one.keys, groups: one.groups, groupSet: new Set(one.groups), trackMap: one.trackMap, binding: one.binding,
        wouldAccumRoot: accumRootRef(arm.skeleton, one.trackMap) });
    }
    // OpenMW Dynamic Animations also ships rig-specific creature clips. Apply
    // the same deterministic group adapter used for bipedal bodies; a missing or
    // incompatible clip never replaces the creature's archive source.
    const dynamicAssets = await loadOpenMWDynamicThirdPersonAnimationAssets({ skeletonPath: modelPath, race: rec.id });
    const selectedDynamicAssets = selectOpenMWDynamicAnimationVariants(dynamicAssets, `${rec.id}|${modelPath}`);
    for (const asset of selectedDynamicAssets) {
      const report = await cachedClipReport(gen, modelPath, asset.name, asset.bytes, () => asset.bytes, arm.skeleton);
      if (!report.ok) {
        arm.notes?.push(`OpenMW Dynamic Animations creature clip ${asset.name}: ${report.error}`);
        continue;
      }
      if (!(report.binding?.matched?.length)) {
        arm.notes?.push(`OpenMW Dynamic Animations creature clip ${asset.name}: no tracks bind to this rig; archive source retained`);
        continue;
      }
      const sourceGroup = String(asset.sourceGroup ?? '').toLowerCase();
      const targetGroup = String(asset.targetGroup ?? '').toLowerCase();
      let groups;
      let keys;
      if (targetGroup === 'armposes') {
        const poseGroups = report.groups.filter((name) => /^arms/i.test(name));
        const sourceGroups = poseGroups.length ? poseGroups : report.groups;
        groups = [...new Set(sourceGroups.map((name) => String(name).toLowerCase()))];
        keys = normalizeAnimationGroupKeys(report.keys, sourceGroups);
      } else {
        const aliases = new Set([sourceGroup, sourceGroup.replace(/^[xz]/, ''), targetGroup,
          `x${targetGroup}`, `z${targetGroup}`]);
        const sourceGroups = report.groups.filter((name) => aliases.has(String(name).toLowerCase()));
        keys = remapAnimationGroupKeys(report.keys, sourceGroups, targetGroup);
        groups = sourceGroups.length ? [targetGroup] : [];
      }
      if (!groups.length || !keys.length) continue;
      sourcePaths.push(asset.name);
      sources.push({
        name: asset.name, keys, groups, groupSet: new Set(groups),
        trackMap: report.trackMap, binding: report.binding,
        wouldAccumRoot: accumRootRef(arm.skeleton, report.trackMap),
        animationFamily: 'dynamic-third-person', animationPack: 'openmw-dynamic-animations',
      });
    }
    const groupSet = new Set(sources.flatMap((so) => so.groups));
    const idlePick = groupSet.has(FP_IDLE_BASE) ? pickAnimSource(sources, FP_IDLE_BASE, resetClip, { loopFallback: true }) : null;
    if (!idlePick) return { ok: false, stage: 'clip', error: `no source gives "${FP_IDLE_BASE}" a start and a stop key`, notes: arm.notes };
    const accumRoot = sources.reduce((acc, so) => (acc ?? so.wouldAccumRoot), null) ?? null;
    for (const so of sources) so.accumRoot = accumRoot;
    poseAssembly(arm, { tracks: idlePick.source.trackMap, sampleTrack, time: idlePick.state.startTime, accumRoot });
    const third = {
      ok: true, arm, tracks: idlePick.source.trackMap, accumRoot, keys: idlePick.source.keys, sources, sourcePaths,
      clip: idlePick.state, groups: [...groupSet].sort(), groupSet, mwType: arm.pieces.some(p => p.slot === 'creatureAxe') ? MW_WEAPON_TYPE.AxeOneHand : MW_WEAPON_TYPE.None, textures,
      skeletonPath: modelPath, settingsSkeleton: modelPath,
      weapon: null, arrow: null, torch: null, hipLight: null, hipLightTried: false, holster: null, boneSources: [], sheathing: false,
      werewolf: false, leftArm: new Set(), rows: [], notes: [...(arm.notes || [])], pieces: arm.pieces.length, skeletonBytes: modelBytes,
    };
    const scale = Number.isFinite(rec.scale) && rec.scale > 0 ? rec.scale : 1;
    // its standing height, metres: the idle's first frame over its feet (Z up, the model's origin its feet), scaled - what
    // a host culls and labels it by, where a person is the capsule (PeerBodies)
    const bb = arm.bounds;
    const height = bb ? ((bb.maxZ - Math.min(bb.minZ, 0)) * scale) / MW_UNITS_PER_METER : null;
    return {
      ...third, third,
      creature: { id: rec.id, name: rec.name, flags: rec.flags, bipedal, scale, height, ...(glide ? { glides: true } : {}) },
      raceScale: { weight: scale, height: scale },
      catalog: null, cameraRef: -1, reach: 0, idleReach: 0, allWeapons: [], allLights: [], worn: [], face: null,
    };
  } catch (err) {
    return { ok: false, stage: 'build', error: err && err.message ? err.message : String(err) };
  }
}

/** MW-D35: THE FACE, MATCHED to the classic portrait on this data - the build's and (PORTRAIT3D) the head portrait's,
 *  one door: the same pools, the same curated table, the same kept verdicts. Null halves fall back to the walk inside
 *  playerBodyRows. */
async function faceMatchOf({ race, female, faceIndex, werewolf = false, npcFace = null, pools, archives, gen, d }) {
  // AUDIT 32 F2: memoised per identity per data generation - a
  // rebuild happens on every equip change now (D32), and the face
  // does not change when a gauntlet does; without this, every worn
  // swap re-parsed a dozen meshes and decoded a dozen textures.
  // AUDIT MW-HEADS1 (L2-F6): THE POOLS THE FACE IS CHOSEN AMONG, as the rows will choose (facePools, the archives'
  // directory: the port's own where they stand) - and where the curated table answers both halves among them, no
  // measured match is ever worn (playerBodyRows), so none is measured: every Breton man's ten portraits, which measured
  // all six of the port's parts on every build for a verdict the table overrode.
  let faceMatch;
  if (werewolf) {
    faceMatch = { head: null, hair: null, reasons: ['werewolf: the head is WerewolfHead'] };   // WEREWOLF1: no face to match
  } else if (npcFace) {
    faceMatch = { head: null, hair: null, reasons: ['an NPC: its head and hair walked off its seed'] };   // MWNPC17: no portrait is its own - nothing measured
  } else if (curatedAnswersFace(pools, race, female, faceIndex)) {
    faceMatch = { head: null, hair: null, reasons: [t('body.face.curated', 'the curated table names both halves - nothing measured')] };
  } else if (!d.fetchArena2Bytes) {
    faceMatch = { head: null, hair: null, reasons: ['no Daggerfall data door - the walk stands'] };
  } else {
    const measured = [...pools.heads, ...pools.hairs].map((r) => r.id).join('\n');
    const fkey = `${gen}:${race}:${female ? 'f' : 'm'}:${faceIndex | 0}:${fnv(measured)}`;   // MW-HEADS2: and the pools - a player's (the port's own) and an escort's (the data's) are two
    faceMatch = FACE_MATCH_CACHE.get(fkey);
    // MW-LOAD: AND KEPT ACROSS PAGE LOADS. The verdict is a function
    // of the stored set (every archive's heads and hairs), the
    // identity and the matcher - so it keys on the set's fingerprint
    // (names and sizes), the identity and FACE_MATCH_VERSION, in the
    // derived store, and a set that changes is measured again. The
    // measuring is a mesh parse and a texture decode per candidate,
    // a dozen or more of each, on every page load until now.
    // AUDIT MW-HEADS1 (L2-F6): AND ON THE CANDIDATES MEASURED. The
    // stored set's fingerprint is the player's files, and the pools
    // are not only theirs: the port's own heads ship with the page,
    // and stand only where their archive loaded (facePools) - a
    // verdict kept over the data's heads was read back over the
    // port's own, named no head of them, and the walk stood. The
    // ids measured are the key's, so another pool is measured anew.
    const print = typeof d.morrowindDataFingerprint === 'function' ? d.morrowindDataFingerprint() : null;
    const dkey = print !== null && typeof d.loadDerivedJson === 'function' && typeof d.storeDerivedJson === 'function'
      ? `mw-face-match:v${FACE_MATCH_VERSION}:${race}:${female ? 'f' : 'm'}:${faceIndex | 0}:${fnv(print)}:${fnv(measured)}` : null;
    if (!faceMatch && dkey) {
      const kept = await d.loadDerivedJson(dkey);
      if (kept && (kept.head || kept.hair)) { faceMatch = kept; FACE_MATCH_CACHE.set(fkey, kept); }
    }
    if (!faceMatch) {
      faceMatch = await matchFaceFor({ race, female, faceIndex, pools, archives, deps: d });
      if (dkey && (faceMatch.head || faceMatch.hair)) {
        try { await d.storeDerivedJson(dkey, faceMatch); } catch (e) { console.warn('[mw] face verdict could not be kept -', e?.message ?? e); }
      }
      // AUDIT 32 F3: a MISS is not memoised. The enhanced door opens
      // before ARENA2 is picked, so the first build of a session can
      // find no portrait archive at all; caching that verdict would
      // have pinned "the walk stands" onto every rebuild of the
      // session even after the data arrived.
      if (faceMatch.head || faceMatch.hair) FACE_MATCH_CACHE.set(fkey, faceMatch);
    }
  }
  return faceMatch;
}


// PORTRAIT3D (2026-10-15, the owner, of the faces: "can we do the other races with 3d portraits also?", then "#2 is
// exactly I wanted. Which also affects the talk window for npcs"; of what it left out: "Stop half assing this"): THE
// FACE IS A PICTURE OF THE MORROWIND HEAD - the head the body wears, as the body wears it. With Morrowind's data
// attached, a face Daggerfall paints - the player's portrait, an NPC's in the talk window - is the head, the hair and
// what is worn on them, assembled on the body's own skeleton through the body's own doors: the face (faceMatchOf - the
// curated table, the measured match, the walk; an NPC's walked off its seed), the curse (a vampire's head - getVampireHead;
// the transformed werewolf's Bloodmoon head and hair, its skin), the helm and the hood (composeWornArmor over what is
// worn, the shadows it casts on the skin rows, HEAD-HELD's bare head where a helm bound nothing). It reads its own
// catalogue (the archives, every .esm's BODY, ARMO and RACE records by the derived door the build takes), so it stands
// before any body is built - at character creation and on the title screen's saves. The assembly stands at rest and is
// framed face-on round the head, mirrored and lit as the inventory's figure is (figure(): x negated; the studio light of
// renderCharacterSpriteImage), read back once per skeleton, rows, worn parts, form and size per data generation, the
// promise shared; a miss is not kept (AUDIT 32 F3's law), and a caller holds the classic portrait until a picture lands,
// or for good when none does.
const HEAD_PORTRAIT_CACHE = new Map();
/** PORTRAIT3D: the catalogue the portraits read, one per data generation - `{ gen, promise }`. */
let headCatalog = null;

/** PORTRAIT3D: the archives and every .esm's BODY, ARMO and RACE records, in load order (the last race record wins, as
 *  the build reads it) - what facePools, playerBodyRows and composeWornArmor read. */
function headCatalogOf(d) {
  const gen = adoptMemoGeneration(d.morrowindDataGeneration);
  if (gen !== null && headCatalog && headCatalog.gen === gen) return headCatalog.promise;
  const promise = (async () => {
    const archives = await d.loadMorrowindArchives();
    if (!archives.length) return null;
    const esmNames = await morrowindRecordLoadOrder(d);
    if (!esmNames.length) return null;
    const parts = [], armors = [], races = new Map();
    for (const n of esmNames) {
      const records = typeof d.loadMorrowindArmRecords === 'function' ? await d.loadMorrowindArmRecords(n) : null;
      const bytes = records ? null : await d.loadMorrowindFile(n);
      parts.push(...(records ? armRecordsOf(records, 'parts') : bodyParts(bytes)));
      armors.push(...((records ? armRecordsOf(records, 'armors') : armorRecords(bytes)) ?? []));
      for (const [k, v] of (records ? (records.races ? armRecordsOf(records, 'races') : new Map()) : raceRecords(bytes))) races.set(k, v);
    }
    return { archives, parts, armors, races, gen };
  })();
  const forget = () => { if (headCatalog && headCatalog.promise === promise) headCatalog = null; };
  if (gen !== null) headCatalog = { gen, promise };
  promise.then((c) => { if (!c) forget(); }, forget);
  return promise;
}

/** PORTRAIT3D: THE PORTRAIT'S FRAME - face-on to a head in the pass frame (the body at rest faces +Z there, as the
 *  inventory's figure is seen), the orthographic window fitted to the projected corners with a little air, `aspect`
 *  (width over height) wide - a classic portrait's own shape, so no well stretches it. Pure; pinned. */
export function headFrame(bounds, { air = 1.08, aspect = 1 } = {}) {
  const c = [(bounds.minX + bounds.maxX) / 2, (bounds.minY + bounds.maxY) / 2, (bounds.minZ + bounds.maxZ) / 2];
  const span = Math.hypot(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, bounds.maxZ - bounds.minZ) || 1;
  const eye = [c[0], c[1], c[2] + span * 2];
  const view = lookAt(eye, c, [0, 1, 0]);
  let hw = 0; let hh = 0;
  for (const x of [bounds.minX, bounds.maxX]) for (const y of [bounds.minY, bounds.maxY]) for (const z of [bounds.minZ, bounds.maxZ]) {
    const p = transformPoint(view, x, y, z);
    hw = Math.max(hw, Math.abs(p[0])); hh = Math.max(hh, Math.abs(p[1]));
  }
  const a = aspect > 0 ? aspect : 1;
  const halfH = Math.max(hh, hw / a) * air || 1;
  return { view, proj: ortho(halfH * a, halfH, 0.1, span * 8), eye };
}

/** PORTRAIT3D: the model a portrait's assembly is drawn under - figure()'s own at yaw 0, x negated, in metres, Z-up
 *  stood Y-up, AND TURNED TO FACE THE EYE: figure()'s +180 (drawThird's), which stands the body's front on +Z where
 *  headFrame's eye is. PORTRAIT3D-FACE (2026-10-15, a player's screenshot via the owner - a Nord's card on the online
 *  characters page showing only his hair): the first cut took the transform and left the turn, so every portrait was
 *  of the back of the head. */
export const headPortraitModel = () => multiply(trs(0, 0, 0, 0, 180, 0, -1 / MW_UNITS_PER_METER, 1 / MW_UNITS_PER_METER, 1 / MW_UNITS_PER_METER), NIF_TO_PASS);

/** PORTRAIT3D: the box a portrait frames, in the pass frame - the head's pieces (`heads`, by slot: the skin's head and
 *  hair, a helm's parts) and, of a part that also hides the head and hangs from more than it (a townsperson's hooded
 *  outfit), only what lies round the head. Pure; pinned. */
export function headBounds(pieces, model, heads, hoods) {
  const box = () => ({ minX: Infinity, minY: Infinity, minZ: Infinity, maxX: -Infinity, maxY: -Infinity, maxZ: -Infinity });
  const grow = (b, q) => {
    if (q[0] < b.minX) b.minX = q[0]; if (q[0] > b.maxX) b.maxX = q[0];
    if (q[1] < b.minY) b.minY = q[1]; if (q[1] > b.maxY) b.maxY = q[1];
    if (q[2] < b.minZ) b.minZ = q[2]; if (q[2] > b.maxZ) b.maxZ = q[2];
  };
  const b = box();
  for (const p of pieces) {
    if (!heads.has(p.slot)) continue;
    for (let i = 0; i < p.positions.length; i += 3) grow(b, transformPoint(model, p.positions[i], p.positions[i + 1], p.positions[i + 2]));
  }
  if (!(b.maxX > b.minX)) return null;
  const c = [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2];
  const r = 0.75 * Math.hypot(b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ);
  for (const p of pieces) {
    if (!hoods.has(p.slot)) continue;
    for (let i = 0; i < p.positions.length; i += 3) {
      const q = transformPoint(model, p.positions[i], p.positions[i + 1], p.positions[i + 2]);
      if (Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]) < r) grow(b, q);
    }
  }
  return b;
}

/** PORTRAIT3D: the head as the body wears it - its skin rows, the parts worn on it, assembled on the skeleton at rest -
 *  rendered to a picture `pw` x `ph` (`{ width, height, data }` top-down RGBA, transparent round the head), or null when
 *  the skeleton, a mesh or a texture is not in hand or nothing of the head stands. */
async function renderHeadAssembly(renderer, cat, { skeletonPath, skinRows, heads, rows, worn, werewolf, skin, hairColor }, pw, ph) {
  const find = (p) => cat.archives.find((a) => a.has(p)) ?? null;
  await loadFromArchives(cat.archives, [skeletonPath, ...[...skinRows, ...heads].map((r) => `meshes/${r.model}`), ...heads.flatMap((a) => ownBodyPaths(a, rows)).map((b) => b.path)]);
  const skelArc = find(skeletonPath);
  if (!skelArc) return null;
  const skeletonBytes = nifBytes(skelArc, skeletonPath);
  const partOf = (row) => {
    const path = `meshes/${row.model}`, arc = find(path);
    return arc ? { slot: row.hairMode === 'ears' ? 'ears' : row.slot, partName: row.hairMode ? 'hair' : row.partName, hairMode: row.hairMode, bones: row.bones, bytes: nifBytes(arc, path), ...ownBodyPart(row, rows, find) } : null;
  };
  const parts = [...skinRows, ...heads].map(partOf).filter(Boolean);
  let arm = await assembleFirstPersonArm({ skeletonBytes, parts, parseNif: parseNifOnce });
  if (!arm.ok) return null;
  // HEAD-HELD: a helm that bound nothing gives back the head and hair it hid - never a headless portrait
  const given = bareHeadRows(rows, worn, arm.pieces, werewolf);
  if (given.length) {
    await loadFromArchives(cat.archives, given.map((r) => `meshes/${r.model}`));
    const again = await assembleFirstPersonArm({ skeletonBytes, parts: [...parts, ...given.map(partOf).filter(Boolean)], parseNif: parseNifOnce });
    if (again.ok) arm = again;
  }
  poseAssembly(arm);   // the rest
  const pieces = arm.pieces.filter((p) => p.positions && p.indices);
  const model = headPortraitModel();
  const headSlots = new Set(['head', 'hair', ...heads.filter((a) => !(a.hides ?? []).length).map((a) => a.slot)]);
  const hoodSlots = new Set(heads.filter((a) => (a.hides ?? []).length).map((a) => a.slot));
  const bounds = headBounds(pieces, model, headSlots, hoodSlots);
  if (!bounds) return null;
  await preloadArmTextures(pieces, cat.archives, cat.gen);
  if (texturesUnread(pieces, cat.archives, cat.gen)) return null;   // a texture whose bytes never came is no portrait (AUDIT DYE-ICON r3 2's law)
  const w = Math.min(CHAR_SPRITE_RT_SIZE, Math.max(16, pw | 0)), h = Math.min(CHAR_SPRITE_RT_SIZE, Math.max(16, ph | 0));
  const { view, proj } = headFrame(bounds, { aspect: w / h });
  const packed = packFpArm(pieces);
  const mesh = renderer.createCharacterMesh(packed.packed, { uv: true });
  mesh.ranges = packed.ranges;
  const textures = collectArmTextures(pieces, cat.archives, cat.gen);
  const hairTints = await prepareHairTints(pieces, textures, skin || werewolf ? null : hairColor);
  for (const r of mesh.ranges) {
    const entry = r.textureFile ? textures.get(r.textureFile) : null;
    if (!entry) continue;
    const m = r.piece.material;
    r.tex = acquireCharacterTexture(renderer, skin ? skinnedMipsOf(entry.image, skin, skinUseOf(r.piece, r.textureFile)) : rangeHairMips(entry.image.mips, r.slot, werewolf ? null : hairColor, m, hairTints), wrapModes(m ? m.clampMode : 3));   // SHADOW-FANG: the wolf in its skin
    r.alphaCut = m && m.alphaTest ? (m.alphaThreshold || 0) / 255 : 0;
  }
  try {
    return renderer.renderCharacterSpriteImage(mesh, model, proj, view, w, h);
  } finally {
    if (renderer.gl) {
      renderer.gl.deleteVertexArray(mesh.vao);
      for (const b of mesh.buffers || []) renderer.gl.deleteBuffer(b);
    }
    for (const r of mesh.ranges) if (r.tex) { releaseCharacterTexture(renderer, r.tex); r.tex = null; }
  }
}

/** BEAST-BOOTS: the viewer's two beast switches (systems/features.js, prefs `mwBeastFeet` and `mwBeastHelm`), in the
 *  shape composeWornArmor's `beastWear` takes (mwItemMap.js BEAST_WEAR_WORN). */
const beastWearPref = () => ({ feet: getPref('mwBeastFeet'), helm: getPref('mwBeastHelm') });

/** PORTRAIT3D: THE PORTRAIT OF A MORROWIND HEAD - the face of a race and sex as the body wears it: the player's by its
 *  portrait (`faceIndex`: the curated table, the measured match, the walk), an NPC's walked off its seed (`npcFace`,
 *  characters/wardrobe.js npcFaceOf); a vampire's head (`vampire`), the transformed werewolf's (`werewolf`, in its
 *  `skin`); and what is worn on it (`armor`, the build's own list - a helm, a hooded outfit); a player's (`ownHeads`) the
 *  port's own heads where its race has them, as a player's body wears them (MW-HEADS2). `{ width, height, data }`
 *  or null (no data attached, no renderer, no head for the race, the skeleton or a mesh or a texture not in hand).
 *  @param {{ renderer?: any, race?: string|null, female?: boolean, faceIndex?: number, npcFace?: { head: number, hair: number }|null, ownHeads?: boolean, vampire?: boolean, werewolf?: boolean, skin?: string|null, armor?: any[]|null, appearanceHeadId?: string|null, appearanceHairId?: string|null, hairColor?: string|null, px?: number, ph?: number, deps?: any }} [opts] */
export async function headPortrait({ renderer, race, female = false, faceIndex = 0, npcFace = null, vampire = false, werewolf = false, skin = null, armor = null, ownHeads = false, appearanceHeadId = null, appearanceHairId = null, hairColor = null, px = 128, ph = px, deps = null } = {}) {
  if (!getPref('morrowind3dPaperDoll')) return null;
  if (!renderer || !race) return null;
  const d = deps || await loadRigDataSource();
  const cat = await headCatalogOf(d);
  if (!cat) return null;
  const exists = archiveHas(cat.archives);
  const raceRec = cat.races.get(String(race).toLowerCase());
  const beast = !!(raceRec && raceRec.radt && raceRec.beast);   // AUDIT MW-A F1: the race record's own bit, as the build reads it
  const pools = werewolf || npcFace ? null : facePools(cat.parts, race, female, { has: exists, own: ownHeads });
  const faceMatch = await faceMatchOf({ race, female, faceIndex, werewolf, npcFace, pools, archives: cat.archives, gen: cat.gen, d });
  const npcHair = werewolf ? null : await npcHairOf(cat.archives, cat.parts, race, female, npcFace, beast);
  hairColor = npcHair?.color ?? hairColor;
  const rows = (werewolf ? werewolfHeadRows(cat.parts) : playerBodyRows(cat.parts, race, female, {
    beast, faceIndex, faceMatch, vampire, walk: npcFace, has: exists, ownHeads,
    appearanceHeadId: npcFace ? null : appearanceHeadId, appearanceHairId: npcHair?.id ?? (npcFace ? null : appearanceHairId),
  })).filter((r) => r.slot === 'head' || r.slot === 'hair');
  if (!rows.some((r) => r.slot === 'head' && r.record)) return null;
  // what is worn on the head, composed as the body composes it - the wolf wears nothing (WEREWOLF1), and the clothes
  // are no head's (a cloak, a robe: their dyes are measured for the body alone)
  const pieces = werewolf ? [] : (armor ?? []).filter((p) => p && p.kind !== 'clothing');
  const worn = pieces.length
    ? composeWornArmor({ pieces, armors: cat.armors, clothes: [], bodyPool: cat.parts, female, helmStyle: getPref('mwSteelHelm'), looks: getPref('mwArmorLooks'), cloakStyle: simplyAnimatedCloaksEnabled() ? 'simply-animated' : 'classic', cloakLooks: getPref('mwCloakLooks'), beast, beastWear: beastWearPref() })
    : { adds: [], shadows: [], notes: [] };
  const heads = worn.adds.filter((a) => capsHead(a) || (a.bones ?? []).some((b) => /^head$/i.test(b)));
  let skinRows = shadowSkinRows(rows.filter((r) => r.record).flatMap(skinPartsOf), worn.shadows);
  if (werewolf && worn.shadows.includes('head')) skinRows = skinRows.filter((r) => r.slot !== 'hair');
  const skeletonPath = correctActorModelPath(tpSkeletonPath({ female, beast, werewolf }), exists);
  const key = [cat.gen, skeletonPath, ...skinRows.map((r) => `${r.hairMode ?? r.slot}=${r.model}`), ...heads.map((a) => `${a.slot}=${a.model}`), werewolf ? 'wolf' : '', skin ?? '', hairColor ?? '', `${px | 0}x${ph | 0}`].join(':');
  const hit = HEAD_PORTRAIT_CACHE.get(key);
  if (hit) return hit;
  const picture = renderHeadAssembly(renderer, cat, { skeletonPath, skinRows, heads, rows, worn, werewolf, skin, hairColor }, px, ph).catch(() => null);
  HEAD_PORTRAIT_CACHE.set(key, picture);
  picture.then((img) => { if (!img && HEAD_PORTRAIT_CACHE.get(key) === picture) HEAD_PORTRAIT_CACHE.delete(key); });
  return picture;
}

export async function buildFpArm({
  race, female = false, beast = null, faceIndex = 0, appearanceHeadId = null, appearanceHairId = null, hairColor = null, remoteBodySkin = null, remoteCosmetics = false, weapon = null, hasAmmo = false, armor = null, deps = null,
  torch = false,   // MW-D51: a lit Daggerfall torch in hand at the build
  sheathing = true, ammoCount = null,   // WS1: the holster on the third-person body, and the quiver's count
  hipLight = false,   // HT-WAIST: a lit lantern hung at the waist at the build (the third-person body's alone)
  werewolf = false,   // WEREWOLF1: the transformed werewolf - Bloodmoon's wolf, in both views
  skin = null,   // SHADOW-FANG (AUDIT D2): the wolf's skin (characters/werewolfSkin.js), painted in the build - a person wears none
  worldModelOnly = false,
  measureWorldHands = false,  // World actors that can wield a pair use the original FP skeleton and blade projections.
  firstPersonLens = true,
  reachSweep = true,   // MWNPC3: PX27's every-clip reach sweep - the first-person far plane's; false for a rig that never draws first person
  creature = null,   // MWNPC9: a CREA id, or the match's candidates in order - a creature's body instead (buildCreatureBody)
  vampire = false,   // MWNPC14: a vampire's face - the race's vampire head
  flies = false,
  swims = false,
  glides = false,
  npcFrame = null,
  npcFace = null,   // MWNPC17: an NPC's head and hair, each walked off its seed ({ head, hair } - characters/wardrobe.js npcFaceOf): no portrait to match
  npcHint = null,   // MWNPC17: stable NPC seed/tier used by deterministic animation variant selection
  flatNude = false,
  ownHeads = false,   // MW-HEADS2 (the owner: "only the player Britons should recieve the new heads, not npcs"): a player's body - the local player's (weaponRig.js armBuildOptsOf) and a peer's (net/peer/peerBodies.js playerBuildOpts) - wears the port's own heads; every other the data's
  urgent = false,   // LOAD-STALL 3: the player's rig (createFpArm's playerAppearance) - its pictures ahead of the NPCs' in the pool
  textureMax = null,   // the body's largest texture (CHAR_TEXTURE_MAX), null for the full files
  offWeapon = null,   // TWO-HANDS AUDIT 2: a pair's left-hand weapon, bound in the build on both rigs - the rig's own rebuilds hand the one it holds (setOffWeapon records it)
} = {}, buildCurrent = () => true) {
  if (flatNude && (!worldModelOnly || !female || (race !== 'redguard' && race !== 'breton') || !showNudity())) {
    return { ok: false, stage: 'body', error: 'the resting figure is unavailable' };
  }
  if (creature) return buildCreatureBody({ creature, flies, swims, glides, deps });   // MWNPC9
  const d = deps || await loadRigDataSource();
  // WEREWOLF1: THE WOLF HOLDS NOTHING. setWerewolf's unequipAll empties both hands and every slot
  // (mechanicsmanagerimp.cpp:1896-1901), and the player's items are refused while transformed - so no weapon, no
  // arrow, no torch, no lantern at the hip and no holster, whatever the build was asked for.
  if (werewolf) { weapon = null; hasAmmo = false; ammoCount = null; torch = false; hipLight = false; sheathing = false; }
  if (werewolf) offWeapon = null;   // TWO-HANDS: nor a second weapon
  let settingsSkeleton = null;
  let skeletonPath = null;
  // MW-LOAD: THE STAGE CLOCK. Mac's question was "where does the time
  // go", and a single number cannot answer it. Four disjoint spans and
  // their total, in milliseconds, printed once at the end of a build
  // that succeeded and carried on the result as `timings` so a probe or
  // a pin can read them:
  //   archives - opening every stored .bsa (the ranged directory reads)
  //   esm      - reading the .esm bytes and walking their records
  //   meshes   - loading and parsing the skeleton, the body parts, the
  //              weapon, the .kf sources and the third-person body (the
  //              face match's own reads ride here)
  //   textures - loading and decoding every texture the arm's pieces
  //              name (the face match's and the garment colour
  //              measures' own decodes ride the mesh stage, where the
  //              records that need them are resolved)
  // ONE line, never per file: a log per entry is what makes a slow boot
  // slower and a console unreadable.
  const t0 = mwNow();
  const spans = { archives: 0, esm: 0, meshes: 0, textures: 0, third: 0, sweep: 0 };
  let stageMark = t0;
  const stage = (name) => { const n = mwNow(); spans[name] += n - stageMark; stageMark = n; };
  try {
    const archives = await d.loadMorrowindArchives();
    if (!buildCurrent()) return { ok: false, stage: 'build', error: 'superseded rig' };
    stage('archives');
    if (!archives.length) return { ok: false, stage: 'data', error: 'no Morrowind .bsa attached' };
    // The outfit's four shared maps can start loading before its skeleton and NIFs.
    const outfit = armor?.find(piece => /^pixal-barbarian(?:-brown|-black)?$/.test(piece?.ownStyle))?.ownStyle;
    if (outfit && !werewolf) {
      const suffix = outfit.slice('pixal-barbarian'.length).replace('-', '_');
      void loadFromArchives(archives, ['pixal_barbarian'+suffix,'pixal_barbarian_helmet',
        'pixal_wolf_hide'+suffix,'pixal_wolf_clumps'+suffix].map(name=>'textures/'+name+'.dds'), urgent);
    }

    // EVERY .esm, not the first one.
    //
    // THE DEFECT THIS REPLACES, reported by Mac with three archives
    // attached: `.find()` took whichever .esm the store listed first. An
    // expansion carries no base-race BODY records, so if Tribunal.esm or
    // Bloodmoon.esm sorted ahead of Morrowind.esm every arm slot came
    // back "no record for this actor" and the card had nothing more to
    // say. loadMorrowindArchives (dataSource.js) already RANKS the .bsa
    // files by name for exactly this reason; the .esm door simply never
    // got the same treatment.
    //
    // Reading all of them is also what the engine does - later masters
    // add to and override earlier ones - so this is the load order
    // rather than a workaround for it. AUDIT MW-NPC D6: in that order - the store answers alphabetically.
    const esmNames = await morrowindRecordLoadOrder(d);
    if (!esmNames.length) {
      return { ok: false, stage: 'data', error: 'no Morrowind .esm attached - the body records live there, not in the .bsa' };
    }
    // MW-LOAD: THE RECORDS COME THROUGH THE DERIVED DOOR when the deps
    // carry it - dataSource's loadMorrowindArmRecords: one pass of the
    // master, kept in the derived store, the master's bytes never read
    // again on a later boot. A deps without the door (a test's), or a
    // file the store cannot answer for, reads the bytes and walks them
    // as before, so every pin on the walk still runs the walk.
    const esmBytes = [];
    for (const n of esmNames) {
      const records = typeof d.loadMorrowindArmRecords === 'function' ? await d.loadMorrowindArmRecords(n) : null;
      esmBytes.push(records ? { name: n, records } : { name: n, bytes: await d.loadMorrowindFile(n) });
    }
    // MW-D32 / IG2: the ESM WALK MEMO, hoisted above every record scan
    // so ALL of them ride it - the records do not change between two
    // rebuilds of the same data, only the pieces do. Keyed on the
    // store's generation stamp, so a re-attached archive is a fresh
    // walk and never a stale one. IG2 routed the race, GMST and weapon
    // scans through it too: with the body following the equip table,
    // every swap re-walked tens of megabytes of .esm five ways.
    // A test's deps carry no generation: gen stays NULL there and the
    // clip/texture memos stand down (the walk memo below keys on the
    // byte length too, so it is collision-safe either way). Only the
    // real store's monotonic stamp turns the swap caches on.
    const gen = adoptMemoGeneration(d.morrowindDataGeneration);
    const walk = (e, kind, fn) => {
      // MW-LOAD: a derived record set answers by kind and never walks.
      if (e.records) return armRecordsOf(e.records, kind);
      // No generation (a test's deps) = no memo: two fixtures of the
      // same name AND length but different bytes are an everyday test
      // arrangement, and the byteLength fingerprint cannot tell them
      // apart - the mSpeed pin proved it the day the weapon walk
      // joined this memo.
      if (gen === null) return fn(e.bytes);
      const key = `${gen}:${e.name}:${e.bytes.byteLength}:${kind}`;
      let hit = ESM_WALK_CACHE.get(key);
      if (hit === undefined) { hit = fn(e.bytes); ESM_WALK_CACHE.set(key, hit); }
      return hit;
    };
    const raceKey = String(race || '').toLowerCase();
    // AUDIT MW-A F1: BEAST COMES FROM THE DATA. The skeleton switch
    // and the tail row both read this flag, and no production caller
    // ever set it - an Argonian player built on the human skeleton
    // with the tail silently skipped. The RACE record's own RADT bit
    // decides now, last esm wins (load order); an explicit option
    // still overrides, which is what the fixtures use.
    if (beast === null) {
      beast = false;
      for (const e of esmBytes) {
        const rrec = walk(e, 'races', raceRecords).get(raceKey);
        if (rrec && rrec.radt) beast = rrec.beast;   // raceBeastFlag's own rule, off the memo
      }
    }
    // MW-D34: Npc::adjustScale (npc.cpp:1102-1136) - the race record's
    // RADT carries per-gender height and weight, and the rendered body
    // scales x,y by WEIGHT and z by HEIGHT (:1124-1135). The player's
    // own FIRST-person meshes take uniform HEIGHT only - "Race weight
    // should not affect 1st-person meshes, otherwise it will change
    // hand proportions and can break aiming" (:1112-1121); in this
    // port's FP composition (rule 54: camera and rig share one space)
    // a uniform scale of both cancels exactly, so the carve-out is the
    // no-op the reference's comment wants. Collision never scales
    // (:1104-1106) - the classic motor's collider is untouched. Last
    // .esm wins, the load order as everywhere else.
    let raceScale = { weight: 1, height: 1 };
    for (const e of esmBytes) {
      const rrec = walk(e, 'races', raceRecords).get(raceKey);
      if (rrec && rrec.radt) {
        raceScale = { weight: rrec.weight[female ? 1 : 0], height: rrec.height[female ? 1 : 0] };
      }
    }
    if (npcFace && npcFrame && !werewolf) {
      raceScale.weight *= Math.min(1.25, Math.max(0.85, Number(npcFrame.width) || 1));
      raceScale.height *= Math.min(1.12, Math.max(0.90, Number(npcFrame.height) || 1));
    }
    // bodyParts(), not loadMorrowindEsm(). The store's parseEsm door
    // returns mwEsmFile's body shape; armReport wants bodyParts' shape;
    // there is no adapter and writing one by guess inside this slice is
    // exactly how MW7 died. Raw bytes through the pinned path instead.
    // LOAD-STALL 2: THE MERGE IS MEMOISED WITH THE WALKS - the load order's records joined (thousands of rows, five
    // ways) were joined again at every equip; one generation and one load order join once. Read-only downstream.
    const mergeKey = gen !== null ? `${gen}|${esmBytes.map((e) => e.name).join('|')}` : null;
    let merged = mergeKey ? ESM_MERGE_CACHE.get(mergeKey) : undefined;
    if (!merged) {
      const magicOf = { effects: new Map(), statics: new Map() };
      // MW-SPELLFX1: THE MAGIC EFFECTS AND THE STATICS THEIR VISUALS ARE, the same walk - a later master's record of an
      // index or an id replaces an earlier one's, which is the load order
      for (const e of esmBytes) {
        for (const m of walk(e, 'magicEffects', magicEffectRecords)) magicOf.effects.set(m.index, m);
        for (const st of walk(e, 'statics', vfxStaticRecords)) magicOf.statics.set(st.id, st.model);
      }
      merged = {
        parts: esmBytes.flatMap((e) => walk(e, 'parts', bodyParts)),
        // MW-D29: the ARMO records ride the same esm walk, load order and
        // all - the composer resolves DF pieces against them by token.
        armors: esmBytes.flatMap((e) => walk(e, 'armors', armorRecords)),
        clothes: esmBytes.flatMap((e) => walk(e, 'clothes', clothingRecords)),
        // MW-D9: THE WEAPON RECORDS. MW-LOAD hoisted them here, beside the
        // other three walks, because weaponPartPaths needs them to name the
        // weapon and arrow meshes BEFORE resolveWeaponParts reads them -
        // and because one stage of the clock should hold every esm walk.
        allWeapons: esmBytes.flatMap((e) => walk(e, 'weapons', weaponRecords)),
        // MW-D51: THE LIGHT RECORDS, the same walk - a lit torch's mesh is
        // named by a LIGH record the way a blade's is by a WEAP.
        allLights: esmBytes.flatMap((e) => walk(e, 'lights', lightRecords)),
        magic: magicOf,
      };
      if (mergeKey) ESM_MERGE_CACHE.set(mergeKey, merged);
    }
    const { parts, armors, clothes, allWeapons, allLights } = merged;
    const magic = { effects: merged.magic.effects, statics: merged.magic.statics };
    // RULE 32(a)'s GMST, read from the player's own data. Later masters
    // override earlier ones, so the LAST .esm that carries it wins -
    // which is the load order, not a preference.
    let sneakDelta = null;
    for (const e of esmBytes) {
      const g = walk(e, 'gmst-sneak', (b) => ({ v: gmstValue(b, GMST_SNEAK_DELTA) }));
      if (typeof g.v === 'number') sneakDelta = g.v;
    }

    stage('esm');
    // MW-LOAD: `find` asserts the bytes are in hand now. Every read it
    // serves below - the skeleton here, the skin parts, the worn adds,
    // the .kf sources, and the weapon inside resolveWeaponParts - has a
    // load ahead of it in this function, and findLoaded is what says so
    // out loud if one ever stops having one.
    const find = (p) => findLoaded(archives, p);
    // MW-D31: ONE COMPOSITION for both rigs. The worn arbitration runs
    // here, once, and the third person receives the verdicts instead
    // of re-arguing them - one seam, one law, two views.
    // MW-D37: the garments' measured colours, so the dye can choose -
    // lazily, one candidate at a time (AUDIT 34 F1).
    const colourOf = (c) => clothingColourOf(c, parts, archives, gen);
    // WEREWOLF1: THE WOLF WEARS ITS ROBE AND NOTHING ELSE - the CLOT "werewolfrobe" in the Robe slot, its part
    // references the whole body (getBodyParts answers nothing for a werewolf, npcanimation.cpp:1200-1203). No
    // Daggerfall piece is composed and no garment's colour is measured.
    const robe = werewolf ? werewolfRobeOf(clothes) : null;
    const helmStyle = ownHeads ? getPref('mwSteelHelm') : undefined;
    const looks = ownHeads ? getPref('mwArmorLooks') : null;
    const cloakLooks = ownHeads ? getPref('mwCloakLooks') : null;
    const beastWear = beastWearPref();   // BEAST-BOOTS: the two beast switches, the viewer's as the Steel Helm's is
    // MW-LOAD: covers clothingColourOf's two synchronous reads (a
    // garment's part mesh and its texture) for every candidate the
    // resolver will hand it - the pool is discovered by running the
    // very same composition with a recording probe, so this file does
    // not carry a second copy of mwClothingRecord's pool law.
    if (!werewolf) {
      await prepareClothingColours(
        (probe) => composeWornArmor({ pieces: armor ?? [], armors: armors ?? [], clothes: clothes ?? [], bodyPool: parts, female, colourOf: probe, helmStyle, looks, cloakStyle: simplyAnimatedCloaksEnabled() ? 'simply-animated' : 'classic', cloakLooks, beast, beastWear }),
        parts, archives, gen, urgent);
    }
    // NUDE-FLATS: and a woman's bare chest wears the upper weld while Show Nudity is off - this body is the
    // player's own figure and every peer's, each drawn by the viewer's setting as the classic doll is.
    // NUDITY-SYNC (Gleb, 2026-10-27: "no in-game clothing on top - only whether the model has its underwear painted
    // or is nude"): a Better Bodies body is its own modesty - Show Nudity off selects its underwear skin
    // (betterBodiesAssetUrls), so it never wears the weld's shirt over it.
    const ownModesty = modSetting('morrowind-textures', 'BetterBodiesSource') === 2 && !werewolf && !vampire && (!beast || !!betterBeastsAssetUrls({ race, female }));   // BEASTS: theirs too
    const bareChestShown = () => ownModesty || showNudity();
    const worn = werewolf
      ? composeWornArmor({ pieces: robe ? [{ kind: 'record', record: robe, reserve: 'robe' }] : [], armors: [], clothes: [], bodyPool: parts, female })
      : composeWornModest({ pieces: armor ?? [], armors: armors ?? [], clothes: clothes ?? [], bodyPool: parts, female, colourOf, helmStyle, looks, cloakStyle: simplyAnimatedCloaksEnabled() ? 'simply-animated' : 'classic', cloakLooks, beast, beastWear, hasMesh: archiveHas(archives) }, bareChestShown());
    // AUDIT C7: which of the two it is - Bloodmoon.esm not attached, or attached and naming no robe (a mod's master)
    if (werewolf && !robe) {
      worn.notes.push(esmNames.some((n) => /^bloodmoon\.esm$/i.test(n))
        ? 'werewolfrobe: Bloodmoon.esm is attached and no CLOT record here names it'
        : 'werewolfrobe: no CLOT record carries it - Bloodmoon.esm does, and it is not attached');
    }
    const pools = werewolf || npcFace ? null : facePools(parts, race, female, { has: archiveHas(archives), own: ownHeads });
    const faceMatch = await faceMatchOf({ race, female, faceIndex, werewolf, npcFace, pools, archives, gen, d });   // PORTRAIT3D: one seam, the head portrait's too

    const texGen = textureGen(gen, textureMax);
    // MW-D38: THE CATALOG the item icons resolve against - the same
    // archives and records this build used, kept on the result so an
    // icon never re-walks an esm.
    const clothingColour = record => CLOT_COLOUR_CACHE.get(`${gen}:${record.id}`) ?? null;
    const catalog = { archives, parts, armors, clothes, clothingColour, female, weapons: allWeapons, allLights, gen, texGen };
    catalog.magic = magic;   // MW-SPELLFX1: and the magic the world's spell effects draw with
    async function bindOffHand(r, measurement = false) {
      // The combined build preloads both weapons in its mesh batch.
      if (worldModelOnly) {
        await loadFromArchives(archives, weaponPartPaths({ weapon: offWeapon, allWeapons, has: archiveHas(archives) }), urgent);
        if (!buildCurrent()) return { parts: [], info: null, notes: [] };
      }
      const res = resolveOffWeaponParts({ weapon: offWeapon, allWeapons, find, skeletonBytes: r.skeletonBytes, has: archiveHas(archives), hasBone: (n) => r.arm.skeleton.byName.has(String(n).toLowerCase()) });
      bindPartsInto(r.arm, res.parts);
      if (measurement) return res;
      const fresh = r.arm.pieces.filter((p) => p.slot === 'offweapon');
      await preloadArmTextures(fresh, archives, texGen, urgent);
      for (const [file, tex] of collectArmTextures(fresh, archives, texGen)) if (!r.textures.has(file)) r.textures.set(file, tex);
      return res;
    }
    async function prepareWorldBody() {
      // MW-D24: the THIRD-PERSON BODY, while the same archives are open.
      // Its refusal is a note on the card, never the arm's refusal.
      const tpBody = (wornNow) => buildTpBody({ race, female, beast, faceIndex, faceMatch, weapon, hasAmmo, worn: wornNow, archives, parts, allWeapons, find, gen, texGen, torch, allLights, sheathing, ammoCount, hipLight, werewolf, skin: werewolf ? skin : null, vampire: !!vampire, walk: npcFace, npcHint, flatNude, ownHeads: !!ownHeads, appearanceHeadId, appearanceHairId, hairColor, remoteBodySkin, remoteCosmetics, urgent, buildCurrent });   // (the wolf's rows read no face)   // MW-D51; WS1; HT-WAIST; WEREWOLF1; SHADOW-FANG; MWNPC14; MWNPC17
      let third = await tpBody(worn);
      if (!buildCurrent()) return { third: { ok: false, stage: 'build', error: 'superseded third-person rig' }, wornCard: [] };
      // Make a third-person refusal explicit: a successful first-person arm build does
      // not mean the player body assembled. This is especially important for cloak
      // fallbacks, where a failed body build makes the renderer fall back to its sprite.
      if ((worn?.adds ?? []).some((row) => isCloakSlot(row.slot))) {
        modDiagnostics.record({
          level: third?.ok ? 'info' : 'error',
          phase: 'animation',
          action: 'third-person-body-build',
          modId: 'simply-animated-cloaks',
          resource: third?.skeletonPath ?? 'third-person-body',
          message: third?.ok
            ? 'Third-person body assembly succeeded with a cloak equipped.'
            : 'Third-person body assembly failed with a cloak equipped; inspect the stage and error.',
          details: {
            ok: !!third?.ok,
            stage: third?.stage ?? null,
            error: third?.error ?? null,
            pieces: third?.pieces ?? 0,
            cloakModels: (worn.adds ?? []).filter((row) => isCloakSlot(row.slot)).map((row) => row.model),
            notes: (third?.notes ?? []).slice(0, 12),
          },
        });
      }
      // AUDIT MW-FOLK1 (L2-F2): AN OUTFIT THAT BOUND NOTHING HIDES NOTHING AND DRESSES NOTHING. Its `hides` took the skin
      // under it and its `covers` stood the modesty shirt down at the composition, before its mesh was read; one whose mesh
      // was not in the archives (the port's own, its chunk not loaded), did not parse or bound no shape left the body with
      // holes where it hid - and a woman's chest bare with Show Nudity off. Composed again without it, and built again:
      // the skin it hid stands, the weld asks its shirt, and the card says why (wornVerdicts reads `outfit <id>:`).
      let wornBuilt = worn;
      const lost = third?.ok ? worn.adds.filter((a) => isOutfitSlot(a.slot) && !third.arm.pieces.some((p) => p.slot === a.slot)) : [];
      if (lost.length) {
        const without = composeWornModest({ pieces: (armor ?? []).filter((p) => !lost.some((a) => a.piece === p)), armors: armors ?? [], clothes: clothes ?? [], bodyPool: parts, female, colourOf, helmStyle, looks, cloakStyle: simplyAnimatedCloaksEnabled() ? 'simply-animated' : 'classic', cloakLooks, beast, beastWear, hasMesh: archiveHas(archives) }, bareChestShown());
        without.notes.push(...lost.map((a) => `outfit ${a.recordId}: ${t('body.outfit.unbound', 'none of it bound - drawn without it')}`));   // the label outside the language, as the composer's notes
        const again = await tpBody(without);
        if (again.ok) { third = again; wornBuilt = without; }
      }
      if (offWeapon && third.ok && buildCurrent()) {
        const off = await bindOffHand(third);
        third.offWeapon = off.info;
        third.notes = [...(third.notes || []), ...off.notes];
        third.pieces = third.arm.pieces.length;
      }
      return { third, wornCard: wornVerdicts(armor ?? [], wornBuilt) };
    }
    if (worldModelOnly) {
      const { third, wornCard } = await prepareWorldBody();
      if (!buildCurrent()) return { ok: false, stage: 'build', error: 'superseded world body' };
      if (!third.ok) return third;
      Object.assign(third, { worldModelOnly, catalog, allWeapons, allLights, face: faceMatch,
        worn: wornCard, raceScale, sneakDelta, cameraRef: -1,
        idleReach: 0, reach: 0, restMats: third.arm.mats });
      // Both accessors address the same live model after a gear swap. Keep the alias out of snapshots.
      Object.defineProperty(third, 'third', { value: third });
      return third;
    }

    // MW-D14 / RULE 18: the settings name is not the final name. The
    // x-form is used only when its .kf is in the archive, which for a
    // male is never (the entry is already x-form, so the insert yields
    // "xx") and for a female or a beast is the whole question - and
    // the beast answer now exists, which is why the skeleton resolves
    // HERE and not before the data (AUDIT MW-A F1).
    settingsSkeleton = fpSkeletonPath({ female, beast, werewolf });
    skeletonPath = correctActorModelPath(settingsSkeleton, (p) => archives.some((a) => a.has(p)));
    // MW-LOAD: covers the skeleton read on the next line.
    await loadFromArchives(archives, [skeletonPath], urgent);
    const skelArc = find(skeletonPath);
    if (!skelArc) return { ok: false, stage: 'skeleton', error: `${skeletonPath} is not in your archives` };
    const skeletonBytes = nifBytes(skelArc, skeletonPath);

    // WEREWOLF1: no race rows - getBodyParts answers nothing for a werewolf, in first person too
    const rows = (werewolf || measureWorldHands) ? [] : armReport(parts, race, female);
    const wanted = armMeshPaths(rows);
    // MW-D32: updateParts sweeps EVERY slot in first person too
    // (npcanimation.cpp:682, PRT_Neck..PRT_Count with
    // getBodyParts(firstPerson=true)) - non-hand slots take .1st
    // records only (:1258), which retail does not carry, so on vanilla
    // data this adds nothing; a mod's .1st neck now appears exactly as
    // the reference shows it. A missing non-arm slot is NOT noted -
    // the reference leaves those null silently.
    const fpAll = (werewolf || measureWorldHands) ? new Map() : resolveBodyParts(parts, race, female, { firstPerson: true });
    for (const [slot, rec] of fpAll) {
      if (ARM_PARTS.includes(slot)) continue;
      if (rec && rec.model) wanted.push({ slot, record: rec.id, firstPerson: true, path: `meshes/${rec.model}` });
    }
    // BETTER-HANDS (Mac, 2026-10-26: "one arm, not a Frankenstein"): the first-person arm is Robert's Bodies' - the wrist,
    // forearm and upper arm of its whole-body mesh, in its skin - and the hands are Better Hands' mesh (the geometry
    // Robert's Bodies' hands are), in the same skin. Before it the hands' arm was the RETAIL forearm (Robert's
    // first-person file carries hands alone), a different skin at the wrist. Better Bodies' own hand is read, never
    // drawn: the clenched fist's thumb is corrected against its thumb (formats/morrowind/mwThumbFist.js). None of it
    // touches the third-person body.
    let betterBodiesFpArms = null;
    let betterBodiesFpHands = null;
    let thumbReference = null;
    if (!measureWorldHands && firstPersonHandsSource(modSetting('morrowind-textures', 'FirstPersonHands')) === 'better-hands' && !beast && !werewolf && !vampire) {
      try {
        const body = betterBodiesAssetUrls({ race, female });
        const hands = robertBodiesFirstPersonAssetUrls({ race, female });
        if (!body?.handModel || !hands?.bodyModel || !hands?.bodyTexture || !hands?.handModel || !hands?.handTexture) {
          throw new Error(`Robert's Bodies / Better Hands assets missing for race "${String(race)}" / ${female ? 'female' : 'male'}`);
        }
        // (Mac: "the hand and the arm do not match - take the arms' texture from Robert's too, and smooth the hand into
        // the forearm"): the arm is Robert's Bodies' whole-body mesh's - its wrist, forearm and upper arm - in its own
        // skin, the very file Better Hands' hands wear (byte for byte), its wrist sat under the hand (mwCuffFit.js)
        const [armBytes, armTextureBytes, bodyHandBytes, rawHandBytes, handTextureBytes] = await Promise.all([
          loadBetterBodiesAssetBytes(hands.bodyModel, "Robert's Bodies body NIF for first-person arms"),
          loadBetterBodiesAssetBytes(hands.bodyTexture, "Robert's Bodies DDS for first-person arms"),
          loadBetterBodiesAssetBytes(body.handModel, 'Better Bodies hand NIF (the fist thumb reference)'),
          loadBetterBodiesAssetBytes(hands.handModel, 'Better Hands NIF'),
          loadBetterBodiesAssetBytes(hands.handTexture, 'Better Hands DDS'),
        ]);
        betterBodiesFpArms = {
          slot: 'betterBodies', partName: 'robertBodiesFirstPersonArms', bones: [],
          bytes: armBytes, modelUrl: hands.bodyModel,
          texturePath: hands.bodyTexturePath,
          showSlots: ['wrist:left', 'wrist:right', 'forearm:left', 'forearm:right', 'upperarm:left', 'upperarm:right'],
          hideSlots: worn.fpShadows ?? worn.shadows,
          cuffFit: 'skin',   // CUFF-FIT: its wrist sat under the bare hand
        };
        // Both packs name their DDS textures <race>_<sex>. Give Better Hands
        // a same-length, race-specific path so the two texture sets coexist.
        const handTextureStem = `x${hands.raceKey[0]}_${hands.genderKey}`;
        const handTexturePath = `textures/bbr/${handTextureStem}.dds`;
        const handBytes = preparedBetterBodiesBytes(   // BB-ONCE: its own copy, rewritten once
          hands.handModel, rawHandBytes,
          `${hands.raceKey}_${hands.genderKey}`,
          handTextureStem,
        );
        registerBetterHandsTextures(archives, hands.bodyTexturePath, armTextureBytes, handTexturePath, handTextureBytes);
        betterBodiesFpHands = {
          slot: 'betterBodies', partName: 'betterHandsFirstPersonHands', bones: [],
          bytes: handBytes, modelUrl: hands.handModel,
          texturePath: handTexturePath,
          showSlots: ['hand:left', 'hand:right'],
          hideSlots: worn.fpShadows ?? worn.shadows,
          cuffFit: 'bareHand',   // CUFF-FIT: the arm's wrist is sat under it
        };
        thumbReference = bodyHandBytes;
      } catch (error) {
        betterBodiesFpArms = null;
        betterBodiesFpHands = null;
        thumbReference = null;
        console.warn('[Better Hands] first-person arm/hand assets unavailable; using standard Morrowind arms:', String(error?.message ?? error));
      }
    }
    const partBytes = [];
    const missing = [];
    // The fp skin wears the same shadows: a right gauntlet hides the
    // right 1st-person hand exactly as it hides the right skin hand on
    // the body. MW-FIT1: less what a part the fp does not draw would
    // hide - a pauldron's upper arm stays the skin's here.
    const fpRows = shadowSkinRows(
      wanted.filter((w) => w.path).map((w) => ({ slot: w.slot, bones: PART_BONES[w.slot] ?? [], path: w.path })),
      worn.fpShadows ?? worn.shadows);
    for (const w of wanted) {
      if (!w.path) { missing.push(`${w.slot}: no record for this actor`); continue; }
    }
    // MW-D14: the SOURCE LIST, in push order, existence-filtered exactly
    // as addSingleAnimSource filters it. MW-LOAD resolved it here, one
    // block early, so its files ride the same round of ranged reads as
    // the meshes rather than costing a second round trip of their own.
    const sourcePaths = fpAnimSources(skeletonPath, (p) => archives.some((a) => a.has(p)), { werewolf });   // WEREWOLF1: the wolf's .kf alone
    // WEREWOLF1: THE ROBE IN FIRST PERSON, by addPartGroup's own ladder - a part's ".1st" record, else the plain one
    // for a hand, wrist, forearm or upper arm, else the slot reserved with nothing in it (mwItemMap
    // firstPersonPartGroup). A human's worn adds keep the arm-bone filter (fpWornAdds).
    // MW-STEEL4: the steel gauntlets ship skinned to the arm's own bones, as a retail gauntlet does, so the first
    // person binds them by those bones' names like any other add - nothing of the third person is read for them.
    const fpAdds = measureWorldHands ? [] : werewolf ? firstPersonPartGroup(robe, parts, female).adds : fpWornAdds(worn.adds);
    // MW-LOAD: ONE ROUND OF RANGED READS, concurrent, for every
    // synchronous read in the rest of this build - the first-person
    // skin parts (the fpRows loop), the worn adds the fp camera keeps
    // (the fpWornAdds loop), the weapon and its arrow (read inside
    // resolveWeaponParts, named by weaponPartPaths), and the .kf
    // animation sources (read by sourceBytes). Forty entries in
    // sequence is forty round trips; forty at once is one wait.
    await loadFromArchives(archives, [
      ...fpRows.map((w) => w.path),
      ...fpAdds.map((add) => `meshes/${add.model}`),
      ...weaponPartPaths({ weapon, hasAmmo, allWeapons, has: archiveHas(archives) }),   // MW-D50
      ...(offWeapon ? weaponPartPaths({ weapon: offWeapon, allWeapons, has: archiveHas(archives) }) : []),   // TWO-HANDS AUDIT 2: the left hand's, bound below on both rigs
      ...torchPartPaths({ torch, allLights, has: archiveHas(archives) }),   // MW-D51
      ...sourcePaths,
    ], urgent);
    if (betterBodiesFpArms) partBytes.push(betterBodiesFpArms);
    if (betterBodiesFpHands) partBytes.push(betterBodiesFpHands);
    for (const w of fpRows) {
      const arc = find(w.path);
      if (!arc) { missing.push(`${w.slot}: ${w.path} is not in your archives`); continue; }
      partBytes.push({ slot: w.slot, bones: w.bones, bytes: nifBytes(arc, w.path), fallbackBetterBodies: !!(betterBodiesFpArms || betterBodiesFpHands) && ARM_PARTS.includes(w.slot) });
    }
    // And the fp camera sees what the reference shows it: gauntlets,
    // sleeves, the shield - fpWornAdds' filter - never a helmet in
    // your face.
    missing.push(...worn.notes);
    const handsSettingValue = modSetting('morrowind-textures', 'FirstPersonHands');
    console.info("[Robert's Bodies Based Gauntlets] integration diagnostic", {
      setting: handsSettingValue,
      settingEnabled: firstPersonHandsSettingEnabled(),
      assetUrlResolved: !!robertIronGauntletFirstPersonUrl,
      firstPersonAdds: fpAdds.map((add) => ({
        recordId: add.recordId, model: add.model, partName: add.partName,
        slot: add.slot, bones: add.bones,
        candidate: isRobertGauntletFirstPersonAdd(add),
      })),
    });
    let robertGauntletAdded = false;
    for (const add of fpAdds) {
      const path = `meshes/${add.model}`;
      const handsSetting = firstPersonHandsSettingEnabled();
      const isRobertGauntlet = handsSetting
        && !!robertIronGauntletFirstPersonUrl
        && isRobertGauntletFirstPersonAdd(add);
      const arc = find(path);
      if (!arc) { missing.push(`${add.slot}: ${path} is not in your archives`); continue; }
      const originalBytes = nifBytes(arc, path);
      // The donor is hands and fingers only. A gauntlet's cuff-to-elbow lives in its HAND part's own file (retail
      // "Tri Left Hand 3", skinned to Bip01 L Forearm), so each side keeps those shapes of its original.
      const originalForearm = { slot: add.slot, partName: add.partName, bones: add.bones, bytes: originalBytes, forearmShapesOnly: true };
      if (isRobertGauntlet && robertGauntletAdded) {
        // The Robert NIF contains both hands; append the paired geometry once.
        partBytes.push(originalForearm);
        continue;
      }
      if (isRobertGauntlet) {
        try {
          const bytes = await loadBetterBodiesAssetBytes(
            robertIronGauntletFirstPersonUrl,
            "Robert's Bodies Based Gauntlets NIF",
          );
          parseNif(bytes);
          // Keep the equipped glove/gauntlet's texture references, but use Robert's
          // larger hand/finger geometry. This is intentionally a temporary UV fit:
          // material textures can look stretched until dedicated per-material meshes exist.
          const textureFiles = parseNif(originalBytes).records
            .filter((record) => record.type === 'NiSourceTexture' && record.external && record.fileName)
            .map((record) => record.fileName);
          partBytes.push({
            slot: add.slot, bones: ['left hand', 'right hand'], bytes,
            textureFiles,
            handShapesOnly: true,   // CUFF-FIT: its hands alone - the worn cuff is fitted onto them (mwCuffFit.js)
            modelUrl: robertIronGauntletFirstPersonUrl, source: "Robert's Bodies Based Gauntlets",
          });
          partBytes.push(originalForearm);
          robertGauntletAdded = true;
          console.info("[Robert's Bodies Based Gauntlets] first-person gauntlet geometry loaded", {
            slot: add.slot, recordId: add.recordId, bones: add.bones,
            model: robertIronGauntletFirstPersonUrl, textureFiles, bytes: bytes.byteLength,
          });
          continue;
        } catch (error) {
          missing.push(`${add.slot}: Robert-based gauntlet mesh unavailable; using archive model (${String(error?.message ?? error)})`);
        }
      }
      partBytes.push({ slot: add.slot, partName: add.partName, bones: add.bones, bytes: originalBytes });
    }
    // MW-D9: THE WEAPON - resolveWeaponParts above, the one home MW-D19
    // gave it so a live weapon swap resolves through the very same door
    // as the build. Its two reads are covered by the preload above,
    // through weaponPartPaths.
    const resolvedWeapon = resolveWeaponParts({ weapon, hasAmmo, allWeapons, find, skeletonBytes, has: archiveHas(archives), firstPerson: true });   // MW-D50
    partBytes.push(...resolvedWeapon.parts);
    // MW-D51: the held torch, at the first-person rig's Shield Bone -
    // the fp camera sees a shield (fpWornAdds keeps 'shield bone'), so
    // it sees the torch in the same hand.
    const resolvedTorch = resolveTorchPart({ torch, allLights, find, skeletonBytes, has: archiveHas(archives) });
    if (!measureWorldHands) partBytes.push(...resolvedTorch.parts);
    const weaponNotes = [...resolvedWeapon.notes, ...resolvedTorch.notes];
    const weaponInfo = resolvedWeapon.weaponInfo;
    const arrowInfo = resolvedWeapon.arrowInfo;
    const mwType = resolvedWeapon.mwType;

    const sourceBytes = sourcePaths.map(name => {
      const archive = find(name), owner = archive.immutableEntryOwner;
      const bytes = archive.get(name);
      // A third-party mutable reader can replace the payload while this rig awaits its other parts.
      return { name, owner: owner ?? archive, bytes: owner ? bytes : bytes.slice() };
    });

    if (!partBytes.length && !measureWorldHands) {
      // "no record for this actor" is a dead end for whoever reads it.
      // MW-D4's pattern: report the MEASUREMENT - what was asked for, and
      // what the data actually offers - so the next step is obvious
      // instead of a guess.
      return {
        ok: false,
        stage: 'parts',
        error: werewolf ? 'no werewolf arm mesh resolved - its robe is Bloodmoon\'s' : `no arm mesh resolved for race "${race}"`,
        notes: missing,
        rows: wanted,
        esm: esmDiagnosis(esmNames, parts, race),
      };
    }
    const arm = await assembleFirstPersonArm({ skeletonBytes, parts: partBytes, parseNif: parseNifOnce, offWeaponBone: true, measurement: measureWorldHands });   // MWNPC3: one parse a mesh, every body; TWO-HANDS AUDIT: the left hand's weapon bone
    // Do not silently claim the Better Bodies integration succeeded merely because
    // its NIF parsed: only recognized, drawable arm sections suppress the vanilla
    // fallback. Surface any sections that still came from the ordinary BODY meshes.
    if (betterBodiesFpArms && arm.ok) {
      const renderedSections = new Set((arm.pieces ?? [])
        .filter((piece) => piece.slot === 'betterBodies' && piece.bodySection)
        .map((piece) => piece.bodySection));
      const hiddenSections = new Set(worn.fpShadows ?? worn.shadows ?? []);
      const expectedSections = [
        'hand:left', 'hand:right', 'wrist:left', 'wrist:right',
        'forearm:left', 'forearm:right', 'upperarm:left', 'upperarm:right',
      ];
      const fallbackSections = expectedSections.filter((section) =>
        !renderedSections.has(section) && !hiddenSections.has(section));
      if (fallbackSections.length) {
        const sourceName = 'Better Hands';
        const note = `${sourceName} first-person mesh did not provide recognized sections for ${fallbackSections.join(', ')}; standard arm meshes remain as fallback for those sections.`;
        missing.push(note);
        console.warn(`[${sourceName}] first-person arm section fallback:`, fallbackSections);
      }
    }
    // Local-player diagnostic: distinguish a source-selection issue from a NIF section/binding issue.
    // NPC builds stay quiet; DevTools shows the selected asset, recognized sections and standard fallbacks.
    if (ownHeads && !measureWorldHands) {
      const sourceSetting = modSetting('morrowind-textures', 'FirstPersonHands');
      if (firstPersonHandsSource(sourceSetting) !== 'better-hands' && !betterBodiesFpArms) {
        console.warn('[Better Hands] first-person hand source is set to Standard Morrowind.', { sourceSetting });
      }
      console.info('[Better Hands] first-person arm integration', {
        race, female,
        sourceSetting,
        requested: firstPersonHandsSource(sourceSetting) === 'better-hands',
        assetLoaded: Boolean(betterBodiesFpArms),
        modelUrl: betterBodiesFpArms?.modelUrl ?? null,
        dedicatedHandAssetLoaded: Boolean(betterBodiesFpHands),
        handModelUrl: betterBodiesFpHands?.modelUrl ?? null,
        assemblyOk: Boolean(arm.ok),
        betterBodiesSections: (arm.pieces ?? [])
          .filter((piece) => piece.slot === 'betterBodies')
          .map((piece) => ({ name: piece.batch?.name ?? null, section: piece.bodySection ?? null, vertices: piece.batch?.positions?.length ? piece.batch.positions.length / 3 : 0 })),
        standardArmFallbacks: (arm.pieces ?? [])
          .filter((piece) => piece.slot !== 'betterBodies' && ARM_PARTS.includes(piece.slot))
          .map((piece) => ({ slot: piece.slot, bone: piece.bone ?? null })),
        notes: (arm.notes ?? []).filter((note) => /betterBodies|skin|bone|hand|wrist|forearm|upperarm/i.test(note)).slice(0, 20),
      });
    }
    stage('meshes');
    // MW-D11: the textures the assembled pieces NAME, resolved through
    // rule 36's path law and decoded now - while the archives are still
    // open. The release moved below this for that reason: which textures
    // a mesh wants is not knowable until the mesh is parsed, and parsing
    // twice to keep the release where it was would cost seconds.
    // MW-LOAD: and for the same reason the texture LOAD can only happen
    // here - preloadArmTextures covers every read collectArmTextures
    // makes, walking rule 36's ladder with `has` alone.
    // MAC-Q: the particle systems' textures ride the same catalog as the pieces'
    if (arm.ok && !measureWorldHands) await preloadArmTextures([...arm.pieces, ...(arm.effects ?? [])], archives, texGen, urgent);
    const textures = arm.ok && !measureWorldHands ? collectArmTextures([...arm.pieces, ...(arm.effects ?? [])], archives, texGen) : new Map();
    if (arm.ok && werewolf) await preskinTextures(arm.pieces, textures, skin);   // SHADOW-FANG (AUDIT D2): the skin, here and not in the frame
    stage('textures');
    const { third, wornCard } = arm.ok ? await prepareWorldBody() : { third: null, wornCard: [] };
    if (!buildCurrent()) return { ok: false, stage: 'build', error: 'superseded third-person rig' };
    stage('third');
    const offBound = offWeapon && arm.ok ? await bindOffHand({ arm, textures, skeletonBytes }, measureWorldHands) : null;
    stage('meshes');
    // IG2: the mapped archives are NO LONGER truncated here - they are
    // dataSource's generation-keyed cache now (the same array every
    // build gets), and emptying it made the NEXT swap re-read and
    // re-index every .bsa blob, which is exactly the seconds Mac felt.
    // Residency is the stated cost of instant swaps; an attach drops it.
    if (!arm.ok) {
      return { ok: false, stage: arm.stage || 'assembly', error: arm.error, notes: [...missing, ...(arm.notes || [])], rows: wanted };
    }
    // MW-D12: the report is asked for the BASE idle, and its `clip` is
    // not what drives the arm any more. Rule 9 composes the real group
    // from the drawn weapon's short suffix, and the drawn weapon changes
    // while the game runs - so the group is resolved LIVE, below, and
    // what the build needs from here is the key list and the group list.
    if (!sourceBytes.length) {
      return {
        ok: false, stage: 'clip',
        // AUDIT C7: the wolf takes no base .kf - its own is the one to name
        error: werewolf ? `no werewolf animation file - ${animSourceName(skeletonPath)} is not in your archives`
          : `no first-person animation file - neither ${animSourceName(FP_BASE_MODEL)} `
          + `nor ${animSourceName(skeletonPath)} is in your archives`,
        notes: [...missing, ...(arm.notes || [])], rows: wanted,
      };
    }
    const sources = [];
    for (const sb of sourceBytes) {
      const one = await cachedClipReport(gen, skeletonPath, sb.name, sb.owner, () => sb.bytes, arm.skeleton);
      if (!one.ok) {
        return {
          ok: false, stage: 'clip', error: `${sb.name}: ${one.error}`,
          notes: [...missing, ...(arm.notes || [])], rows: wanted,
        };
      }
      sources.push({
        name: sb.name, keys: one.keys, groups: one.groups, groupSet: new Set(one.groups),
        trackMap: one.trackMap, binding: one.binding,
        // What THIS source would choose. The Animation's actual accum
        // root is picked below, and it is not per-source.
        wouldAccumRoot: accumRootRef(arm.skeleton, one.trackMap),
      });
    }
    // First-person animation providers belong on this rig, after the archive source
    // list. ReAnimation contributes stance/weapon groups; OpenMW Dynamic Animations
    // contributes only canonical directional locomotion groups and can layer over it.
    if (!werewolf && /\.1st\.nif$/i.test(skeletonPath)) {
      const assets = await loadFirstPersonAnimationAssets({ skeletonPath });
      for (const asset of assets) {
        const report = await cachedClipReport(gen, skeletonPath, asset.name, asset.bytes, () => asset.bytes, arm.skeleton);
        logAnimationDiagnostic(`fp-v2|${skeletonPath}|${asset.name}`, {
          family: 'first-person', pack: asset.variant, rig: skeletonPath, file: asset.name,
          ok: !!report.ok, error: report.ok ? null : report.error,
          groups: report.groups ?? [], keyCount: report.keys?.length ?? 0,
          matchedTracks: report.binding?.matched?.length ?? 0,
          // Preserve the actual KF text keys so later analysis can distinguish
          // parse/bind success from the exact attack windows the runtime can play.
          textKeys: (report.keys ?? []).map((key) => String(key?.text ?? '')).filter(Boolean),
        });
        if (!report.ok) {
          missing.push(`First-person clip ${asset.name}: ${report.error}`);
          continue;
        }
        if (!(report.binding?.matched?.length)) {
          missing.push(`First-person clip ${asset.name}: no tracks bind to this rig; archive source retained`);
          continue;
        }
        const dynamicLocomotion = asset.variant === 'openmw-dynamic-first-person';
        let groups = report.groups.map((name) => String(name).toLowerCase());
        let keys = report.keys.map((key) => ({
          ...key,
          text: String(key?.text ?? '').split(/\r?\n/).map((line) => {
            const colon = line.indexOf(':');
            return colon <= 0 ? line : line.slice(0, colon).trim().toLowerCase() + line.slice(colon);
          }).join('\n'),
        }));
        if (dynamicLocomotion) {
          const targetGroup = String(asset.targetGroup ?? '').toLowerCase();
          const aliases = new Set([targetGroup, `${targetGroup}_base`, `x${targetGroup}`, `x${targetGroup}_base`]);
          const sourceGroups = report.groups.filter((name) => aliases.has(String(name).toLowerCase()));
          groups = sourceGroups.length ? [targetGroup] : [];
          keys = remapAnimationGroupKeys(report.keys, sourceGroups, targetGroup);
        }
        if (!groups.length || !keys.length) {
          missing.push(`First-person clip ${asset.name}: no compatible animation groups; archive fallback retained`);
          continue;
        }
        sourcePaths.push(asset.name);
        const source = {
          name: asset.name, keys, groups, groupSet: new Set(groups),
          trackMap: report.trackMap, binding: report.binding,
          wouldAccumRoot: accumRootRef(arm.skeleton, report.trackMap),
          animationFamily: 'first-person', animationPack: asset.variant,
        };
        sources.push(...(asset.variant === 'reanimation-v3'
          ? normalizeReAnimationAttackSource(source)
          : [source]));
      }
    }
    // hasAnimation: ANY source. The reverse search below picks WHICH.
    const groupSet = new Set(sources.flatMap((so) => so.groups));
    // Record the final source list for this specific build, not just the KF
    // parse result. A clip can parse successfully yet be excluded before it
    // becomes playable; the per-file event above cannot prove admission.
    if (!werewolf && /\\.1st\\.nif$/i.test(skeletonPath)) {
      logAnimationDiagnostic(`fp-source-inventory-v2|${gen}|${skeletonPath}`, {
        family: 'first-person-source-inventory-v2',
        rig: skeletonPath,
        generation: gen,
        providerChoice: Number(modSetting('morrowind-animation', 'FirstPersonSource') ?? 0),
        sourceCount: sources.length,
        reAnimationSourceCount: sources.filter((source) => source.animationPack === 'reanimation-v3').length,
        openMwFirstPersonSourceCount: sources.filter((source) => source.animationPack === 'openmw-dynamic-first-person').length,
        sourceInventory: sources.map((source) => ({
          file: source.name,
          pack: source.animationPack ?? 'archive-or-vanilla',
          groups: source.groups ?? [],
          keyCount: source.keys?.length ?? 0,
          matchedTracks: source.binding?.matched?.length ?? 0,
        })),
        notes: [...missing],
      });
    }
    // THE REFUSAL MOVES WITH THE RULE. MW-D8 refused when "Idle" did not
    // reset; that group need not exist at all in a first-person .kf that
    // only carries idle1h and friends. What must exist is SOME idle this
    // actor's stance can reach, and composeStanceGroup is the reference's
    // own ladder for finding it - asked group, short-group fallback, bare
    // base. Nothing below that: the reverted arc's "any idle in the file"
    // tail is what let it draw a plausible wrong animation.
    const idleProbe = composeStanceGroup(FP_IDLE_BASE, animWeaponType(mwType, true), (n) => groupSet.has(n));
    if (!idleProbe.group) {
      return {
        ok: false, stage: 'clip',
        error: `this .kf names no "${FP_IDLE_BASE}" group and no weapon-suffixed variant of one`,
        notes: [...missing, ...(arm.notes || [])], rows: wanted,
      };
    }
    const idlePick = pickAnimSource(sources, idleProbe.group, resetClip, { loopFallback: true });
    if (!idlePick) {
      return {
        ok: false, stage: 'clip',
        error: `no source gives group "${idleProbe.group}" a start and a stop key`,
        notes: [...missing, ...(arm.notes || [])], rows: wanted,
      };
    }
    const idleCheck = idlePick.state;
    const tracks = idlePick.source.trackMap;
    // RULE 56's STICKINESS. `if (!mAccumRoot)` guards the whole block in
    // addAnimSource, so the accum root is chosen by the FIRST source
    // that resolves one - in PUSH order - and later sources do not
    // re-pick it. It is ONE value for the whole rig, not one per clip:
    // a per-source accum root would move the extraction bone when the
    // player swung, which is a rig that walks away mid-blow.
    const accumRoot = sources.reduce((acc, so) => (acc ?? so.wouldAccumRoot), null) ?? null;
    for (const so of sources) so.accumRoot = accumRoot;
    // THUMB-FIST: the clenched fist's thumb laid on Better Bodies', fitted in the fists' stance's first frame
    const fistPick = thumbReference ? pickAnimSource(sources, FIST_GROUP, resetClip) : null;
    const thumbFist = fistPick ? prepareThumbFist(arm, { referenceBytes: thumbReference, handBytes: betterBodiesFpHands?.bytes,
      fist: { tracks: fistPick.source.trackMap, sampleTrack, time: fistPick.state.startTime, accumRoot } }) : null;
    const poseAt = (t) => poseAssembly(arm, { tracks, sampleTrack, time: t, accumRoot });
    // PX27 (Mac: the full arms do not show on a swing or a bow): THE
    // REACH IS SWEPT OVER EVERY CLIP THE ARM WILL EVER PLAY, not the
    // idle alone. `reach` sets the fp camera's near and far planes
    // (reach/200 and reach*4), and the idle is the SHORTEST pose the
    // arm ever holds - an attack extends it forward, a bow draw pulls
    // it back past the camera, and either can leave a box measured on
    // a resting hand. The far plane then cut the swing off mid-arm:
    // "your full arms don't show", exactly. Sweeping every source's
    // every clip costs one build-time pass over poses already
    // computable, and cannot under-measure a pose the rig can reach.
    stage('meshes');   // MF1: the sweep below is posing, not loading - it gets its own span
    // MWNPC3: A BODY NO ONE LOOKS OUT OF SWEEPS NOTHING. The sweep poses the first-person arm at nine samples of every
    // clip of every source - the build's one pure-posing span (MF1's `sweep`), and it frames only the first-person
    // lens. A peer's body, the family's, the card table's and every NPC's are drawn in third person alone, so their
    // builds (`reachSweep: false` - peerBuildOpts) take the idle's reach for both planes and skip the sweep.
    const sweep = reachSweep && firstPersonLens ? clipSweepTimes(sources, idleCheck) : null;
    // LOAD-STALL 2: the sweep's union is the arm's - its skeleton, the idle source's tracks, the samples and the
    // first-person pieces - and nothing else, so a worn change that leaves the arm alone (a cuirass, the legs, a helm,
    // a cloak) answers it from REACH_CACHE; a new one is swept in slices, the thread handed back between
    const reachKey = sweep && gen !== null ? `${gen}|${skeletonPath}|${idlePick.source.name}|${sweep.length}|${armShapeKey(arm.pieces)}` : null;
    // An arm not yet swept stands NOW on its idle's reach and is swept AFTER, beside the frames, on a shadow of itself
    // (sweepShadowOf) - the piece appears at once and the far plane widens when the sweep lands (createFpArm's build).
    // A test's deps carry no generation: there the sweep stands inside the build, as it always has.
    let union = reachKey ? REACH_CACHE.get(reachKey) ?? null : null;
    let sweepLater = null;
    if (sweep && !union) {
      if (gen === null) union = await clipUnionBoundsSliced(arm, poseAt, sweep);
      else {
        sweepLater = async (current = () => true) => {
          const local = () => {
            if (!current()) return null;
            const shadow = sweepShadowOf(arm);
            const shadowAt = t => poseAssembly(shadow, { tracks, sampleTrack, time: t, accumRoot });
            return clipUnionBoundsSliced(shadow, shadowAt, distinctReachTimes(tracks, sweep), { current });
          };
          const u = await prepareReachBounds(arm, tracks, sweep, accumRoot, current, local);
          if (!u || !current()) return null;
          rememberReach(reachKey, u);
          return u;
        };
      }
    }
    const c = idleCheck;
    poseAt(c.startTime);

    // RULE 54. No third fallback, and no invented camera: a rig with
    // neither node has no first-person view, and saying so is the whole
    // difference between this and the mapper it replaces.
    const cameraRef = firstPersonCameraRef(arm.skeleton);
    if (cameraRef < 0) {
      return {
        ok: false,
        stage: 'camera',
        error: 'this skeleton has no "Camera" bone and no "Head" bone '
          + 'for the view to follow',
        notes: [...missing, ...(arm.notes || [])],
        rows: wanted,
      };
    }
    // AUDIT 37 F1: TWO REACHES, because the two planes want opposite
    // answers. PX27 swept every clip so the FAR plane could not cut a
    // swing short - and both planes hang off the same number, so the
    // same change pushed the NEAR plane out with it (near = reach/200).
    // A rig whose widest pose is four times its idle would have started
    // clipping the knuckles off the camera to fix the elbow. The far
    // plane takes the SWEEP; the near plane keeps the IDLE's reach,
    // which is the pose it was tuned against and the one the arm holds
    // closest to the eye.
    const eye = firstPersonEye(arm.mats, cameraRef);
    // Population bodies use the world camera. Only a first-person lens consumes this 25-pose union.
    const measureIdleReach = firstPersonLens ? createIdleReachMeasure(arm, tracks, sampleTrack, accumRoot) : null;
    const idleReach = armReach(eye, measureIdleReach ? measureIdleReach(c.startTime, c.stopTime) : arm.bounds);
    const reach = union ? armReach(eye, union) : idleReach;   // MWNPC3: no sweep, the idle's (LOAD-STALL 2: or not yet)
    if (firstPersonLens) poseAt(c.startTime);
    if (weaponInfo) weaponInfo.side = weaponRestSide(arm, weaponInfo.bone);
    if (arrowInfo) arrowInfo.side = weaponRestSide(arm, arrowInfo.bone);

    stage('sweep');
    // MW-LOAD: the one line, at the end of a build that succeeded.
    // MF1: `sweep` is PX27's every-clip reach sweep (and the idle's),
    // which rode inside `meshes` and is pure posing - every equip
    // rebuilds, and "where does the time go" needs it on its own.
    const timings = {
      archives: Math.round(spans.archives),
      esm: Math.round(spans.esm),
      meshes: Math.round(spans.meshes),
      textures: Math.round(spans.textures),
      third: Math.round(spans.third),
      sweep: Math.round(spans.sweep),
      total: Math.round(mwNow() - t0),
    };
    console.log(`[mw] arm built in ${timings.total} ms - archives ${timings.archives}, `
      + `esm ${timings.esm}, meshes ${timings.meshes}, textures ${timings.textures}, third ${timings.third}, sweep ${timings.sweep}`);

    return {
      ok: true,
      arm,
      tracks,
      accumRoot,
      thumbFist,   // THUMB-FIST: eased by the fists' stance, frame by frame
      keys: idlePick.source.keys,
      // MW-D33: THE WORN VERDICTS, ON THE CARD. Mac's report - clothing
      // and armor not showing - arrived with nothing on screen saying
      // WHY, which is the reverted rig's defining failure wearing new
      // clothes. Every piece the equip table handed over, and what
      // became of it: the record it resolved to and the parts it
      // dressed, or the reason it kept its sprite.
      worn: wornCard,   // AUDIT MW-FOLK1: the composition the body was built from
      face: faceMatch,
      catalog,
      // MW-D14: every source, in PUSH order, each with its own keys AND
      // its own tracks - because the source that wins a group is the one
      // whose tracks must pose it.
      sources,
      sourcePaths,
      clip: c,
      // MW-D12: the file's own answer to "does this animation exist",
      // which rules 9 and 10 both consult. A Set, because
      // composeStanceGroup calls it up to three times per stance change
      // and composeWeaponGroup twice more.
      groups: [...groupSet].sort(),
      groupSet,
      // The Morrowind weapon type this arm was built holding. Rule 8's
      // ANIMATION type is derived from it live (animWeaponType), because
      // sheathing changes the answer without rebuilding anything.
      mwType,
      textures,
      cameraRef,
      reach,
      // LOAD-STALL 2: the sweep still owed this arm - the reach it lands on, or null (createFpArm's build runs it)
      sweepLater: sweepLater ? async current => { const u = await sweepLater(current); return u ? armReach(eye, u) : null; } : null,
      idleReach, measureIdleReach,
      skeletonPath,
      settingsSkeleton,
      sneakDelta,
      // MW-D4's PATTERN, applied forward: report the bone the NEXT slice
      // needs rather than guessing it. Rule 54 says the first-person
      // camera tracks a node named "Camera", falling back to "Head". This
      // slice does not implement that - it uses the port mapper above -
      // but it says whether the data would support it, so MW-D9 starts
      // from a measurement. A missing bone is REPORTED, never worked
      // around.
      cameraBone: arm.skeleton.byName.has('camera') ? 'Camera'
        : arm.skeleton.byName.has('head') ? 'Head (rule 54 fallback)' : null,
      rows: wanted,
      weapon: weaponInfo,
      arrow: arrowInfo,
      // MW-D19: what a live weapon swap needs without re-walking the
      // .esm - the parsed WEAP records and the skeleton bytes the arrow
      // branch tests bones against. The archives are NOT retained (they
      // are the memory cost); setWeapon reopens them for one fetch.
      allWeapons,
      // MW-D51: the torch's record and the LIGH set a live light swap
      // resolves against, allWeapons' twins; and rule 25's LeftArm mask
      // on this skeleton, which the "torch" overlay poses.
      torch: resolvedTorch.torchInfo,
      allLights,
      leftArm: blendMaskBones(arm.skeleton),
      skeletonBytes,
      esm: esmDiagnosis(esmNames, parts, race),
      notes: [...missing, ...weaponNotes, ...(offBound?.notes ?? []), ...(arm.notes || [])],
      offWeapon: offBound?.info ?? null,   // TWO-HANDS AUDIT 2: the left hand's, bound in the build (setOffWeapon's `offWeapon`)
      binding: idlePick.source.binding,
      pieces: arm.pieces.length,
      // MW-D34: adjustScale's factors for the drawn body and the
      // camera's focal height.
      raceScale,
      // TWO-HANDS AUDIT 2: this rest pose's matrices (the idle's first frame), which the pair's guard is measured on - once
      // per bound blade, the first time a pair guards (the rig's guardDipNow), never per build: an NPC's never holds a pair
      measureWorldHands, firstPersonLens,
      restMats: arm.mats,
      // MW-D24: the third-person body, or its named refusal.
      third,
      werewolf: !!werewolf,   // WEREWOLF1: this rig is the wolf
      // MW-LOAD: the stage clock's own numbers, in milliseconds, so a
      // probe or a pin reads exactly what the log line printed.
      timings,
    };
  } catch (err) {
    return { ok: false, stage: 'build', error: err && err.message ? err.message : String(err) };
  }
}

/**
 * MW-D11: RESOLVE AND DECODE EVERY TEXTURE THE ARM NAMES.
 *
 * One entry per distinct textureFile, because a Morrowind arm's four
 * pieces routinely share two textures and decoding a DDS twice is pure
 * waste. The path goes through correctTexturePath - the reference's four
 * probes over a re-rooted, .tga->.dds-swapped name - and a MISS is not a
 * refusal: it becomes the 8x8 magenta warning image, exactly as
 * ImageManager does, so a texture the archives do not carry SAYS SO on
 * the arm instead of quietly leaving it flat.
 */
export function collectArmTextures(pieces, archives, gen = null) {
  const out = new Map();
  const exists = (p) => archives.some((a) => a.has(p));
  for (const piece of pieces ?? []) {
    const file = piece.material && piece.material.textureFile;
    if (!file || out.has(file)) continue;
    // IG2: one decode per texture per data generation - the entry is
    // read-only downstream (mips feed createCharacterTexture), so the
    // memo is safe to share across rebuilds.
    if (gen !== null) {
      const memo = TEXTURE_CACHE.get(`${gen}:${file}`);
      if (memo) {
        if (!memo.ok) noteMaterialIssue(piece.model, piece.slot, memo.path, memo.error);
        out.set(file, memo); continue;
      }
    }
    const path = correctTexturePath(file, exists);
    const arc = archives.find((a) => a.has(path));
    if (!arc) {
      const entry = { ok: false, path, error: 'not in your archives', image: warningImage() };
      noteMaterialIssue(piece.model, piece.slot, path, entry.error);
      out.set(file, entry);
      if (gen !== null) TEXTURE_CACHE.set(`${gen}:${file}`, entry);
      continue;
    }
    try {
      // MW-D34: decode BY EXTENSION (imagemanager.cpp:104-118) - the
      // ladder legitimately answers the AUTHORED .tga/.bmp when the
      // .dds probe misses (resourcehelpers.cpp:112-114), and feeding
      // that to decodeDds turned a texture the archives DO carry into
      // the magenta warning.
      const raw = arc.get(path), bytes = cappedTexture(path, raw, gen);
      const shared = uncutTextureSlot(arc, raw, bytes, gen, file, path);
      const cached = shared?.image?.deref();
      const image = cached ?? tintBetterBodiesFemaleSkin(decodeTextureImage(path, bytes.slice()), file);
      if (shared && !cached) shared.image = new WeakRef(image);
      const entry = { ok: true, path, image };
      out.set(file, entry);
      if (gen !== null) TEXTURE_CACHE.set(`${gen}:${file}`, entry);
    } catch (err) {
      const entry = { ok: false, path, error: err.message, image: warningImage() };
      noteMaterialIssue(piece.model, piece.slot, path, entry.error);
      out.set(file, entry);
      // AUDIT 68 S08-fparm-gen-cache-leak: a texture whose load FAILED
      // (a lazy archive that never got the bytes) is not the
      // generation's answer - clothingColourOf's rule. Kept, a fetch
      // blip left the magenta warning on that piece for the session.
      if (gen !== null && !(typeof arc.loaded === 'function' && !arc.loaded(path))) TEXTURE_CACHE.set(`${gen}:${file}`, entry);
    }
  }
  return out;
}

/** AUDIT DYE-ICON r3 2: whether a texture the pieces name is one the archives carry and not in hand - neither loaded
 *  nor answered in the generation's decode memo: a read that failed. collectArmTextures draws it as the warning and
 *  does not keep it (the rule above); a picture drawn with it is no answer either. */
function texturesUnread(pieces, archives, gen = null) {
  const exists = (p) => archives.some((a) => a.has(p));
  for (const piece of pieces ?? []) {
    const file = piece.material && piece.material.textureFile;
    if (!file || (gen !== null && TEXTURE_CACHE.has(`${gen}:${file}`))) continue;
    const path = correctTexturePath(file, exists);
    const arc = archives.find((a) => a.has(path));
    if (arc && typeof arc.loaded === 'function' && !arc.loaded(path)) return true;
  }
  return false;
}

/** What the .esm layer actually saw, so a refusal names its own cause.
 *  A slot with no record is not information; the race that was asked
 *  for, beside the races the files carry, is. */
export function esmDiagnosis(names, parts, race) {
  const races = [...new Set((parts ?? []).filter((p) => p.skin && p.playable).map((p) => p.race))].sort();
  return {
    files: names,
    bodyRecords: (parts ?? []).length,
    firstPerson: (parts ?? []).filter((p) => p.firstPerson).length,
    raceWanted: race,
    racesFound: races,
    raceIsThere: races.includes(String(race || '').toLowerCase()),
  };
}

/**
 * IG4/IG5 (2026-08-31, Mac). A DECLARED DIVERGENCE, and it is the
 * OWNER'S. The reference DESIGNS the arms to trail the look -
 * rotateFactor is 0.75 at rest (npcanimation.cpp:719), so a quarter of
 * every glance moves the arms AGAINST it, and the first-person offset
 * hits the lens twice against the neck's once (camera.cpp:149-157), so
 * the sneak sink and the head bob slide them against the view too. The
 * port measured itself AT that law (the probe read the lag at 0.26 of
 * the look against the reference's 0.25) and Mac rejected the design
 * itself. IG5 tried a tilt (an under-rotated draw lens) whose direction
 * came out INVERTED on the played screen, and Mac closed the question
 * (IG6): "just make it where it follows the screen. Just like classic
 * daggerfall." So the shipped mode is the pure glue - aim 1 in the pose
 * (the reference's own aiming value, npcanimation.cpp:714-718), the
 * offset zeroed at both applications, the lens taking the whole look -
 * whose image is INVARIANT under pitch: the arms are fixed to the
 * screen exactly as the classic sprite is. The Morrowind feel stays in
 * the rig (setFollowCamera - the card's switch for it left at MWA4), and
 * the probe's law layers measure it with the flag OFF.
 */
// KEY BUMPED (IG6b): the v1 key ('dagger.mwArmsFollowCamera') can hold
// an ACCIDENTAL off - the toggle's first label named the mode you were
// IN ("Arms: follow the camera"), which reads as "click to enable", and
// one natural click switched the clicker to Morrowind look-lag and
// PERSISTED it. That stored off then overrode every later default and
// made the fixes look unshipped on the owner's own machine. The bump
// abandons the old value so every player lands back on the fixed
// default; the action-named button re-persists a deliberate choice
// under the new key.
// BUMPED AGAIN (MWA4): the assets card keeps Attach and Remove alone, so
// the look-lag button is gone - and a stored look-lag would be a mode no
// player can leave. The bump lands everyone on the fixed default.
const FOLLOW_CAMERA_KEY = 'dagger.mwArmsFollowCamera3';
/** WW1: a screen-space transform over the arms' composite, or null - set per frame by the rig from the weapon widget. */
let screenTransform = null;
// DA1: through the storage seam, not localStorage directly - the pin
// in test/systems/save/filestorage.test.js caught this landing bare on the merge,
// which would have split the toggle out of the desktop app's file
// store (the seam's whole reason). First firing of that pin, one
// merge after it was written.
function readFollowCamera() {
  try { return (appStorage()?.getItem(FOLLOW_CAMERA_KEY) ?? 'true') !== 'false'; }
  catch { return true; }
}

/**
 * THE LIVE ARM. One per game, module-level, because there is one player.
 *
 * active() is the whole safety story and every term earns its place: an
 * unbuilt arm, a missing GPU mesh, a host that forgot the camera dep, or
 * a clip that refused all answer FALSE, and weaponRig's branch then
 * falls straight through to the classic sprite. MWFIX2's failure was an
 * active() that stayed true when the group lookup returned null, so the
 * player got a frozen bind-pose arm where the sprite had been correct. A
 * frozen arm is not a reachable state here; the sprite is.
 */
/**
 * MAC-Q: THE AFFINE THAT CARRIES A PART'S PARTICLE SPACE ONTO THE RIG - the
 * very placement its rigid shapes take, composed rather than applied to
 * vertices. placeAtBone puts a shape's vertex at `at(mirror(v) + offset)`
 * over positions that were pre-transformed by the part's own attitude
 * (applyPre) and baked to the file's root by the flattener; a particle
 * lives in its NODE's space, so the file-root bake is the node's world
 * transform, taken here as the last term. Read right to left:
 * particle -> file root -> the part's attitude -> the mirror and rule 14's
 * offset -> the bone. One composition, so the flame cannot drift from the
 * torch it burns on.
 */
export function effectPlacement(effect, mats, attachmentTransform) {
  const bone = attachmentTransform(mats, effect.attachRef);
  const at = effect.hang ? hangAffine(bone, effect.hang) : bone;   // HT-WAIST: a hanging part's flame hangs with its shapes
  const mirror = {
    a: Float32Array.from([effect.mirrored ? -1 : 1, 0, 0, 0, 1, 0, 0, 0, 1]),
    t: effect.boneOffset ? [effect.boneOffset[0], effect.boneOffset[1], effect.boneOffset[2]] : [0, 0, 0],
  };
  let m = affineMul(at, mirror);
  if (effect.pre) m = affineMul(m, effect.pre);
  return affineMul(m, affineOfTransform(effect.desc.world));
}

/**
 * MAC-Q: ONE FRAME OF A RIG'S PARTICLE SYSTEMS - stepped on the part's
 * clock, placed on the posed rig, packed, and (with a renderer and a mesh)
 * uploaded onto the mesh's `effects`, one GL effect per system, created
 * on first sight and textured through the SAME catalog the ranges use.
 *
 * THE TWO REFERENCE FRAMES (nifloader.cpp:1476-1483): under LocalSpace
 * the particles are kept in the node's own space and PLACED at pack time,
 * so the flame rides the hand; without it they are kept in the rig's
 * space - the nearest thing a lens-local arm has to a world - so a swing
 * leaves them behind for their lifetime, which is Morrowind's own trailing
 * fire. The size is scaled by the placement's own scale either way,
 * because LOCAL_COORDINATES (:1486) sizes a particle in the file's units.
 *
 * `clock` null is a system with no source: frozen, as the reference
 * freezes a controller nobody drives (nifosg/controller.cpp:602-603).
 */
export function stepRigEffects(assembly, { dt, clock = null, hidden = () => false, renderer = null, mesh = null, textures = null } = {}) {
  const list = assembly && assembly.effects ? assembly.effects : [];
  if (!list.length || !assembly.mats || !assembly.fns) return 0;
  let live = 0;
  for (let i = 0; i < list.length; i++) {
    const eff = list[i];
    const m = effectPlacement(eff, assembly.mats, assembly.fns.attachmentTransform);
    if (!eff.sim) eff.sim = createParticleSystem(eff.desc);
    const local = eff.desc.localSpace;
    eff.sim.update(dt, clock, local ? null : m);
    const quads = eff.sim.quads();
    const packed = packParticleQuads(quads, eff.packed || null, {
      place: local ? (x, y, z) => affineApply(m, x, y, z) : null,
      sizeScale: affineScale(m),
    });
    eff.packed = packed.packed; eff.count = packed.count;
    live += quads.length;
    if (renderer && mesh) {
      if (!mesh.effects) mesh.effects = [];
      let gpu = mesh.effects[i];
      if (!gpu) {
        gpu = renderer.createParticleEffect(eff.sim.quota, particleDrawState(eff.material));
        const file = eff.material && eff.material.textureFile;
        const entry = file && textures ? textures.get(file) : null;
        if (entry && entry.image) gpu.tex = renderer.createCharacterTexture(entry.image.mips, wrapModes(eff.material.clampMode ?? 3));
        mesh.effects[i] = gpu;
      }
      gpu.hidden = !!hidden(eff);
      renderer.updateParticleEffect(gpu, packed.packed, packed.count);
    }
  }
  return live;
}

/** MW-SPELLFX1: A VISUAL'S MESH PATH, off the catalog: a STAT the masters name, or a WEAP - the reference makes a bolt
 *  out of whatever record its id names (projectilemanager.cpp launchMagicBolt). Null for an id nothing names. */
const CATALOG_WEAPONS = new WeakMap();
export function mwVisualModel(cat, id) {
  const key = String(id || '').toLowerCase();
  if (!cat || !key) return null;
  const st = cat.magic?.statics?.get(key);
  if (st) return `meshes/${st}`;
  let w = CATALOG_WEAPONS.get(cat);
  if (!w) { w = new Map((cat.weapons ?? []).map((r) => [r.id, r.model])); CATALOG_WEAPONS.set(cat, w); }
  return w.has(key) ? `meshes/${w.get(key)}` : null;
}

/** MW-SPELLFX1: A SPELL'S PLAN off the catalog (formats/morrowind/mwSpellFx.js spellFxPlan), its families read by their own
 *  Daggerfall school. Null without the magic records. */
export function mwSpellPlan(cat, spell) {
  if (!cat?.magic?.effects?.size) return null;
  return spellFxPlan(spell, cat.magic.effects, (id) => mwVisualModel(cat, id), { schoolOf: effectSchool });
}

/** MW-SPELLFX1: AN EFFECT MESH OUT OF THE ARM'S OWN ARCHIVES - read through the build's catalog, the bytes through
 *  loadFromArchives, the effect through formats/morrowind/mwVfx.js. Memoised per data generation and path; a read that did not
 *  land (a lazy archive that never got the bytes) is not the generation's answer and is asked again next time. */
const EFFECT_MESH_CACHE = new Map();
export function loadMwEffectMesh(cat, path) {
  if (!cat || !path) return Promise.resolve(null);
  const key = `${cat.gen}:${path}`;
  const hit = EFFECT_MESH_CACHE.get(key);
  if (hit) return hit;
  const job = (async () => {
    await loadFromArchives(cat.archives, [path]);
    const arc = (cat.archives ?? []).find((a) => a.has(path));
    if (!arc || (typeof arc.loaded === 'function' && !arc.loaded(path))) return null;
    try { return vfxOf(parseNif(arc.get(path).slice())); } catch { return null; }
  })();
  if (cat.gen !== null && cat.gen !== undefined) {
    EFFECT_MESH_CACHE.set(key, job);
    job.then((d) => { if (!d) EFFECT_MESH_CACHE.delete(key); });
  }
  return job;
}

/** MW-SPELLFX1: an effect's textures - the mesh's own and the particle texture it may wear - through the arm's two
 *  texture doors: preloadArmTextures (rule 36's ladder, decoded off the thread) and collectArmTextures (the warning
 *  image a texture the archives lack draws as). A Map from file to entry. */
export async function loadMwEffectTextures(cat, files) {
  const pieces = [...new Set((files ?? []).filter(Boolean))].map((f) => ({ material: { textureFile: f } }));
  if (!cat || !pieces.length) return new Map();
  await preloadArmTextures(pieces, cat.archives, cat.gen);
  return collectArmTextures(pieces, cat.archives, cat.gen);
}

/** MW-SPELLFX1: VFX_Hands' two bones (character.cpp :1606-1612). */
export const VFX_HAND_BONES = Object.freeze(['bip01 l hand', 'bip01 r hand']);

/**
 * MWNPC1: THE GPU SKIN'S DOOR. On wherever the renderer carries the skinned character path (renderer.js
 * createSkinnedCharacterMesh); `?gpuskin=off` is the bisect back to the CPU skin, the shape of `?ground=` - a body
 * that draws wrong one way and right the other names its own culprit. A stand-in renderer without the path (the
 * suite's counting renderers) keeps the CPU skin, so every pin written before this slice reads what it read.
 */
export function gpuSkinOn(renderer, search) {
  return !!(renderer && typeof renderer.createSkinnedCharacterMesh === 'function') && pageParam('gpuskin', search) !== 'off';
}

/**
 * Place a posed third-person body on its actor's feet without mutating the shared model matrix.
 * NIF Z is the source body's vertical axis; transform the measured lowest body point into world space,
 * then correct only the model translation along world Y.
 */
export function groundThirdPersonModel(model, bodyMinZ, feetY, inPlace = false) {
  if (!model || model.length < 16 || !Number.isFinite(bodyMinZ) || !Number.isFinite(feetY)) return model;
  const supportY = model[9] * bodyMinZ + model[13];
  if (!Number.isFinite(supportY)) return model;
  const grounded = inPlace ? model : model.slice();
  grounded[13] += feetY - supportY;
  return grounded;
}

/** A finished death pose has its own support height. Standing support
 * stays latched during the fall so the animation can play normally. */
export function thirdPersonSupportZ(body, standingZ, death) {
  if (death && death.time >= death.stopTime && Number.isFinite(body?.minZ)) return body.minZ;
  return Number.isFinite(standingZ) ? standingZ : body?.minZ;
}

function isCorpseSupportRange(range) {
  const { hidden, slot } = range;
  return !hidden && !CARRIED_SLOTS.includes(slot) && slot !== 'offweapon' && slot !== HIP_LIGHT_SLOT && !/^shield\b/i.test(slot ?? '');
}

/** Match the ground to the visible body of the settled corpse. */
export function corpseMeshMinZ(ranges, skin) {
  let minZ = Infinity;
  const point = [0, 0, 0];
  for (const range of ranges) {
    if (!isCorpseSupportRange(range) || range.box?.minZ >= minZ) continue;
    const piece = range.piece;
    for (let i = 0; i < range.count; i++) {
      const vertex = piece.indices[i];
      const z = skin ? skinnedVertex(skin, piece, vertex, skin.palette, point)?.[2] : piece.positions[vertex * 3 + 2];
      if (Number.isFinite(z)) minZ = Math.min(minZ, z);
    }
  }
  return minZ;
}

export function createFpArm({ playerAppearance = false } = {}) {
  let renderer = null;
  let groundLootOwner = null;
  let camera = null;
  let built = null;
  const listeners = new Set();   // MW-D36
  // MW-SPELLFX1: THE CASTING HANDS' GLOW - VFX_Hands on both hands, one running effect per hand, each on the view it
  // was cast in (`first` the arm, `third` the body) and the mesh it hangs on
  const castFx = [];
  let castFxGen = 0;   // bumped by a teardown: a glow still loading lands dead
  let pendingWorn = null;        // PX25: the worn table that arrived mid-build
  let pendingWerewolf = null;    // WEREWOLF1: the form that arrived mid-build
  let pendingVampire = null;     // PORTRAIT3D: the curse's face that arrived mid-build
  let pendingWeapon = null;      // PX26: the hand that arrived mid-build
  let pendingTorch = null;       // MW-D51: the light that arrived mid-build
  let pendingBuild = null;       // AUDIT MW-TORCH F6: the BUILD that arrived mid-build - an identity (a load over a load) is not dropped
  let buildingOpts = null;       // MW-EARLY: the opts of the build in flight - whom it is building for, before anything stands
  let buildGen = 0;              // AUDIT MW-TORCH F7: bumped by unload(); a build that lands after it is discarded, never installed over the unload
  const sweeps = createReachSweeps();
  let mesh = null;
  let packed = null;
  let reason = 'not built';
  let frames = 0;
  let busy = false;
  // MW-D19: the equip identity this arm currently wears, and the deps
  // seam it was built through - the swap resolves through the same one.
  let wornKey = null;
  // STANCE-FIRST: the hand the game last ASKED for (setWeapon's key, every frame through weaponRig's handArm) - the
  // swing waits while it is not the hand the mesh and the stance hold (handSettled)
  let wantKey = null;
  let buildDeps = null;
  // MW-D32: what the body last dressed in, and the opts to dress it
  // again. The equip table is read every frame by weaponRig; when the
  // worn list changes the rig rebuilds through the same door the card
  // pressed, with the new pieces - the body FOLLOWS THE EQUIP TABLE,
  // not the last time someone pressed Build.
  let wornEquipKey = null;
  let lastBuildOpts = null;
  // MW-ANIM-BLEND: transition source is the last raw third-person pose, not a stale clip clock.
  let thirdPoseState = null;
  let thirdPoseSource = null;
  let thirdBlendFromSource = null;
  let thirdBlendFrom = null;
  let thirdBlendElapsed = 0;
  // BLOW-FLOW (combat/blowFlow.js): the blows' serial and kinds the views' blends read, the first person's own blend, the
  // window held after a blow, the attack windows played in turn, and a thrust behind a shield that bashes
  let blowSerial = 0, thirdPoseKind = 'pose', thirdBlendSeconds = null, thirdBlendStop = false, recoverHeld = 0, blowBash = false, blowHit = false, seriesWanted = false, bashExit = 0;
  const blowVariants = createVariantCycle();
  const fpBlend = { state: null, kind: 'pose', from: null, elapsed: 0, seconds: 0, at: -1 };

  // MW-D12: TWO CLIP SLOTS, because Morrowind's first-person arm plays
  // TWO animations and the port had one.
  //
  // The reference keeps mCurrentIdle and mCurrentWeapon as separate
  // AnimStates on separate priorities and lets rule 26 resolve them per
  // bone group. In first person the weapon group is played on
  // BlendMask_All at priorityWeapon, and the idle at a lower priority on
  // the same mask, so the resolution is not a blend at all: WHILE A
  // WEAPON ANIMATION IS PLAYING IT WINS EVERY BONE. That is why this can
  // be two slots and a winner rather than the whole priority vector -
  // and it is stated here so that when a third animation arrives
  // (hit recoil, sneak) somebody ports rule 26 instead of adding a third
  // `if`.
  let idleState = null;
  let actionState = null;
  let idleGroup = null;
  let weaponGroup = null;
  // MW-D26: THE THIRD SLOT - MOVEMENT. The reference plays movement at
  // Priority_Movement, above the idle and below the weapon action, and
  // in first person everything rides BlendMask_All - so the two-slot
  // winner grows to three: action beats movement beats idle. The
  // per-bone-group blend (a swing on the torso OVER a walk on the legs,
  // rule 26's real vector) is NOT this - recorded in the bible as the
  // known gap, so nobody mistakes the ladder for the vector.
  let movementState = null;
  let movementGroup = null;
  let movementSource = null;
  let movementBase = null;
  let movementClipPreference = null;
  let movementStance = null;
  let movementRate = 1;
  // SHIELD-STRIDE, SHIELD-GUARD, LEFT-ARM (combat/leftArmLayer.js): forward/back clips keep their own body and weapon
  // hand, but the shield arm borrows the left strafe's pose - and the fists behind a shield and a one-hander's free hand
  // their own - laid over the clip by weight, eased on and off
  const leftArm = createLeftArmLayer({ pickAnimSource, resetClip, composeMovementGroup, composeStanceGroup, sampleTrack });
  const upperBody = createLeftArmLayer({ pickAnimSource, resetClip, composeMovementGroup, composeStanceGroup, sampleTrack });   // SHIELD-RUN-LEGS: the armed upper body over the stance's legs
  const lowerBody = createLowerBodyLayer({ sampleTrack });   // LOWER-BODY (combat/lowerBodyLayer.js)
  // MW-D39: THE FOURTH SLOT - JUMP. Priority_Jump sits BELOW
  // Priority_Movement in the reference's enum (character.hpp:34-35),
  // so the winner ladder reads action > movement > JUMP > idle - and
  // the jump still SHOWS in the air because the movestate ladder only
  // runs inside `if (!mInJump)` (character.cpp:2296): airborne, the
  // movement slot empties and the jump is the highest thing playing.
  // On the landing frame movement selects again, so a player who lands
  // holding W walks over the landing tail - the reference's own look.
  let jumpState = null;
  let jumpGroup = null;
  let jumpSource = null;
  let jumpStance = null;
  let jumpKind = null;          // mJumpState: null | 'inair' | 'landing'
  // character.cpp:2355-2366 - the turn animation HOLDS 0.05s past the
  // last actual rotation, so mouse jitter does not flicker it.
  let lastYaw = null;
  const turnGate = createTurnGate();   // TURN-GATE (combat/idleSettle.js)
  const moveGrace = createMoveGrace();   // MOVE-GRACE (combat/idleSettle.js)
  let turnDir = 0;
  let upper = UPPER_BODY.None;
  let spellReady = false;        // MW-D39: a spell is readied (the stance)
  let spellHand = false, spellInHand = false;   // SPELL-HAND: the spell goes in the free hand beside the weapon (the rig's word), and one is readied there
  let blowType = null;   // MIXED-PAIR: the blow in flight plays in the striking hand's own group (mixedArm.js blowTypeOf) - null, the arm's
  let unreadyAfterCast = false;  // MW-CAST1: the spell went (its ready cleared) mid-cast - the stance drops when the cast ends
  let castReleased = false;      // MW-CAST1: the cast crossed its "<type> release" - consumed by takeCastRelease
  let castRate = 1;              // CAST-SPEED: the rate this cast's spellcast group plays at (systems/castSpeed.js)
  let castPaced = false;         // RPT1026-MISC CAST-PACE: this cast's section was paced to bring its release to `releaseIn`
  let castPlan = null;           // MW-SHOT-PACE: a paced cast's own clock and when the classic hands come down ({ clock, endAt })
  // MW-D51: THE HELD TORCH. `torchLit` is the game's word (a lit
  // Daggerfall torch in PlayerEntity.LightSource, handed over per frame
  // by weaponRig's setTorch); the state/source/group triple is the
  // "torch" animation, a FIFTH slot beside action/movement/jump/idle -
  // and the first to win a blend mask of its own rather than
  // BlendMask_All: Priority_Torch on the LEFT ARM (character.cpp's
  // `mAnimation->play("torch", Priority_Torch, BlendMask_LeftArm, ...)`),
  // so the right arm keeps swinging while the left holds the light up.
  // MWNPC4 (bible/04-Characters/Morrowind-NPCs.md section 9): THE REACTIONS - the hit recoil and the death
  // (character.cpp refreshHitRecoilAnims, playRandomDeath/playDeath). Both play on BlendMask_All
  // (`playBlendedAnimation(mCurrentHit, priority, MWRender::BlendMask_All, ...)`, and playDeath's own), so they join the
  // winner ladder EXACTLY - the "third animation" the two-slot note above foresaw needs no per-bone vector, because
  // neither has a mask of its own: Priority_Death over everything, Priority_Hit between the weapon and the movement
  // (character.hpp's enum - Movement < Hit < Weapon < Block < Knockdown < Torch < Storm < Death). An NPC's body takes
  // them (net/peer/peerBodies.js `_arm`, the pose's `ht` and `dd`); the player's own never does.
  let hitState = null;
  let hitSource = null;
  let deathState = null;
  let deathSource = null;
  let posedGroup = null;        // MWNPC4: the frame's winner, by name - on the card
  let dead = false;              // MWNPC4: died - the reference stops refreshing a dead actor's states (character.cpp:"For dead actors, refreshCurrentAnims is no longer called")
  let torchLit = false;
  // WEAPON-GLOW1 (bible/05-Combat/Weapon-Glow.md): the held weapon's glow - `{ look, code, level, ramp }`
  // (systems/weaponGlow.js meshGlow, or glowFromWord for a peer's body) - laid on the mesh each draw; the renderer lights
  // the weapon's own ranges with it (renderer.js _drawWeaponGlow). Null draws none. AUDIT WEAPON-GLOW NET-1: the spec is
  // the weapon's it was asked of (`glowKey`, its fpWeaponKey with the quiver aside), and it is laid on the mesh only
  // while the mesh holds that weapon (`wornWeaponKey`) - a swap waits on its archives, and the arm still drawing the
  // last weapon must not wear the next one's glow; NET-2: and only while the weapon is in hand (a sheathed blade's
  // glow drew nothing, but it still grew a third-person picture's window).
  let weaponGlowSpec = null, glowItem = null, glowKey = null, wornWeaponKey = null;
  // TWO-HANDS AUDIT 2: and never on the stone, where both rigs hide the blade (the body's picture was padded for it)
  const glowShown = () => (climbHands ? null : weaponGlowSpec && glowKey === wornWeaponKey && weaponInHand() ? weaponGlowSpec : null);
  // TWO-HANDS: A PAIR'S LEFT BLADE GLOWS WITH ITS OWN ELEMENT - the same law for the second hand: the spec is the left
  // item's it was asked of (`offGlowKey`), laid on the 'offweapon' ranges only while that blade is the one bound
  // (`offKey`, setOffWeapon's) and the pair is drawn (the renderer lights each slot with its own - _drawWeaponGlows)
  let offGlowSpec = null, offGlowItem = null, offGlowKey = null;
  const offGlowShown = () => (offGlowSpec && offGlowKey != null && offGlowKey === offKey && !climbHands && handsMode === 'dual' && weaponInHand() ? offGlowSpec : null);
  // HAND-WRAPS (bible/05-Combat/Hand-Wraps.md): THE FISTS GLOW WITH THE WRAPS' - laid on the hands' ranges (renderer.js
  // _drawWeaponGlows 'hands') while the fists are up: drawn, empty (AUDIT C4: a swap done, no sheet held up before the
  // first person), no spell in them, not on the stone
  let handGlowSpec = null;
  const handGlowShown = () => (handGlowSpec && !climbHands && !(sheathed && viewMode === 'first') && !spellStance() && wornWeaponKey === EMPTY_HAND_KEY && !(viewMode === 'first' && held) ? handGlowSpec : null);   // WRAPS-AWAY: put away, the body's hands still glow
  let torchState = null;
  let torchSource = null;
  let torchGroup = null;
  let torchMissRig = null;       // the rig whose sources carry no "torch" group - asked once, not per frame
  // HT-WAIST: THE LANTERN AT THE WAIST - `hipLit` is the game's word (weaponRig's setHipLight, per frame, off
  // systems/playerTorch.js lanternAtWaist), the swing is the one law (systems/lanternSwing.js) stepped off the
  // body's motion while it hangs there - its rider (createHipLantern) keeps the swing and last frame's heading.
  let hipLit = false;
  let pendingHipLight = null;    // the lantern that arrived mid-build (MAC-S1's law, MW-D51's queue)
  const hipLantern = createHipLantern();
  // BODY-MOTION (characters/bodyMotion/bodyMotion.js; bible/04-Characters/Body-Motion.md): THE THIRD-PERSON BODY'S OWN
  // MOTION - its gait, its carry and a blow's body - one per rig, stepped below after the clips and laid on the pose
  // through poseAssembly's `motion` slot; the clips still decide every group, and it steps aside where they own the body
  const motion = createBodyMotion(undefined, lowerBody);   // LEG-CLOCK: the gait's stride on the movement clip's own feet
  const bodyWeight = createBodyWeight();   // BODY-WEIGHT (characters/bodyMotion/bodyWeight.js)
  const fpInertia = createFpInertia();   // FP-INERTIA (combat/fpInertia.js)
  const loopSeam = createLoopSeam({ sampleTrack, loopWindow });   // LOOP-SEAM (combat/loopSeam.js)
  // AUDIT MW-TORCH F4: THE OVERLAY ALLOCATES ONCE PER CHANGE, NOT PER
  // FRAME. update()'s contract is "no allocation after the first pack";
  // the merged track map is rebuilt only when the base tracks, the torch
  // source or the mask change (a slot switch, a view switch), and the
  // one sampler reads the torch's clock through a variable.
  let overlayMemo = null;        // { base, overlay, mask, tracks }
  let overlayClock = 0;
  const overlaySample = overlaySampler(sampleTrack, () => overlayClock);
  // MAP3: THE HELD SHEET. While the travel map holds it, the arms take
  // the held pose's deltas over whatever the four-slot winner does
  // (combat/heldPose.js - the torch's overlay idiom, a delta per bone
  // instead of a second clock), the weapon, the arrow and the torch are
  // hidden, and a parchment piece rides the rig root where the eye
  // looks. `heldMemo` keeps the frame allocation-free the way
  // overlayMemo does: one merged map and one sampler per (base, spec,
  // inner sampler), rebuilt only when one of them changes.
  let held = null;               // { spec, piece, aspect, eye, built, reach0 }
  // CLIMB6: THE CLIMB'S POSE. One law per rig instance (the own player's arm and body share it - the same hands on the
  // same stone in either view; a peer's has its own), stepped every update; `climbLast` the body's last request in the
  // rig's space, kept so the pose fades with the body as the hands let go; `climbHands` the hands on the stone this
  // frame (WeaponManager's climbing return: no weapon, no torch in them).
  const climbLaw = new ClimbPose();
  let climbLast = null;
  let climbHands = false;
  // TWO-HANDS (bible/05-Combat/Two-Hands.md): THE SECOND HAND. How the hands are held - the rig's word every frame
  // (setHands: combat/twoHands/handsLaw.js HANDS_MODE, and the hand that leads) - the hand of the blow in flight, the left
  // hand's weapon (setOffWeapon: its key, a request queued behind a build), the carry each rig's mirror eases its
  // compositions by (combat/twoHands/mirrorRig.js), which fist each hand-to-hand clip throws (measured once a clip), and the run.
  let handsMode = 'single', leadHand = 'R', attackHand = null;
  let offKey = null, pendingOff;
  const mirrorCarry = { first: {}, third: {} };
  const strikeSides = new Map();
  const runPump = { wanted: false, running: false, speed: 0, w: 0, phase: 0, given: null, targets: null };
  const pairGuard = { L: 0, R: 0 };   // TWO-HANDS AUDIT: each hand's guard weight - the arm lowered while the other strikes
  let guardDipMemo = null;   // TWO-HANDS AUDIT 2: the guard's angles, per rig and bound blades (guardDipNow)
  let pairSpread = 0, spreadMemo = null;   // TWO-HANDS SPREAD: the first-person pair's arms' turn out this frame, eased; and what its blades ask, per rig and bound blades (stepPairSpread)
  let heldMemo = null;           // { base, spec, inner, tracks, sampler }
  let lastFrame = null;          // { model, view, proj, rect } - what draw() last composed with
  /** MW-GUN-FEEL: the gun's kick and reload this frame - `{ pitch, back, down }` (combat/gun/gunFeel.js armGunPose), set by
   *  the rig (weaponRig.js thunderlockFeel) - or null. */
  let gunFeel = null;
  /** RIFLE-STANCE (combat/gun/rifleStance.js): the long gun's hold - its weight, the aim's share, the seconds since a shot -
   *  stepped once a frame (stepRifle); and the fight's own signal the rig hands it (setCombatReady: a foe's harm). */
  let rifle = { w: 0, ready: 0, since: Infinity };
  let rifleCombat = false;
  let lastThirdModel = null;   // AUDIT FIELD-GUN-MW F2: drawThird's model matrix, for the muzzle in the world
  let drawnArm = null, drawnMats = null;   // SHADOW-CLOAK (AUDIT): the arm and the pose drawThird last drew - a host that poses again before the auras (the dungeon) never hands a cape the next frame's
  /** The muzzle vertex of a weapon piece, found once off its unposed source and kept on the piece. */
  const muzzleIndexOf = (piece) => {
    if (piece.muzzleIndex == null) piece.muzzleIndex = farthestVertexIndex(piece.source);
    return piece.muzzleIndex;
  };
  let drewLast = false;          // AUDIT-MAP2: whether the LAST draw() call composed the arm
  /** Put (or re-put) the sheet on the rig at the camera node's translation.
   *  The reach - which sets the pass's far plane (rule 54: the planes come
   *  off the arm's own reach) - grows to cover the sheet's farthest corner
   *  and a quarter more, so a sheet tuned past the arm's sweep is not
   *  clipped while its corners still project; releasePaper restores it. */
  const placeSheet = (node) => {
    const eye = node.t;
    if (!held.piece || !built.arm.pieces.includes(held.piece)) {
      held.piece = paperPiece(eye, held.spec.paper, held.aspect);
      built.arm.pieces = built.arm.pieces.filter((p) => p.slot !== 'paper');
      built.arm.pieces.push(held.piece);
      releaseMesh(); packed = null;   // the ranges the textures hang on are the piece list; a new piece is a new list
    }
    const far = refreshPaperSource(held.piece, eye, held.spec.paper, held.aspect);
    held.eye = [eye[0], eye[1], eye[2]];
    if (held.built !== built) { held.built = built; held.reach0 = built.reach; }
    built.reach = Math.max(held.reach0, far * 1.25 / 4);
  };
  const heldTracksFor = (base, inner) => {
    if (!heldMemo || heldMemo.base !== base || heldMemo.spec !== held.spec || heldMemo.inner !== inner) {
      heldMemo = { base, spec: held.spec, inner, tracks: deltaTracks(base, held.spec, built.arm.skeleton), sampler: heldSampler(inner) };
    }
    return heldMemo;
  };
  const overlayFor = (base, mask) => {
    const overlay = torchSource.trackMap;
    if (!overlayMemo || overlayMemo.base !== base || overlayMemo.overlay !== overlay || overlayMemo.mask !== mask) {
      overlayMemo = { base, overlay, mask, tracks: overlayTracks(base, overlay, mask) };
    }
    return overlayMemo.tracks;
  };
  let attackType = null;
  // MS1: THE BACKHAND. A strike that runs the other way from Morrowind's
  // one slash (StrikeRight - mwFirstPerson.js's REVERSED_STRIKES) plays
  // the slash BACKWARDS, section by section: the follow-through reversed
  // is the wind-up (the arm crosses the body to the left), the release
  // reversed sweeps the blade left to right, the wind-up reversed
  // settles the arm. Same right arm, same hand, same keys - only the
  // playhead's direction. Set by attack(); read only while an attack
  // phase is up, so between blows it is inert and needs no clear site.
  let attackReversed = false;
  const ATTACK_PHASES = new Set([UPPER_BODY.AttackWindUp, UPPER_BODY.AttackRelease, UPPER_BODY.AttackEnd]);
  const reversedNow = () => attackReversed && ATTACK_PHASES.has(upper);
  /** The file time the pose samples: a reversed section runs its
   *  window from stop to start while the clip state (and every key it
   *  crosses, every completion it reports) still walks forward. */
  const poseTime = (state) => (state && state.reversed ? state.startTime + state.stopTime - state.time : state.time);
  let attackStrength = 1;
  let sheathed = true;
  let weaponShown = false;
  let hideWeaponAtUnequipEnd = false;
  let hideWeaponAtUnequipEndReason = null;
  let unequipDiagnosticSequence = 0;
  // ANIM-DIAG: distinguish selecting a KF window from actually advancing and sampling it.
  const actionPlaybackDiagnosticMarks = new WeakMap();
  // MW-D16: the held round. FALSE at build, because the reference does
  // not attach one until a "shoot attach" key fires - a freshly drawn bow
  // is empty until you start to draw it, and only the CROSSBOW reloads
  // itself at the end of a section.
  let arrowShown = false;
  // MW-D42: set at rule 24's "shoot release" key and CONSUMED by the
  // rig, so a host that never asks cannot accumulate a stale true.
  let shootReleased = false;
  let holdWindUp = false;
  let resetIdleOnAttackEnd = false;
  // MW-PACE1: the blow the classic machine is striking - its schedule (characters/weaponStates.js blowSchedule:
  // `hitAt` and `seconds` from its first frame), how far into it the arm is (`clock`), and the playing section's
  // `rate`. Null while the arm keeps the record's own pace (a bow, a peer with no schedule, a viewer).
  let blowPlan = null;
  // MW-BOW1: THE WEAPON CLOCK - WeaponAnimationTime (weaponanimation.cpp): the weapon group's playhead, from the
  // group's first key for a ranged weapon ("controllers for ranged weapon should use time for beginning of animation
  // to play shooting properly", character.cpp setWeaponGroup), the file's own time for the rest. The group's state
  // outlives its section (the reference plays equip and attacks with autodisable false), so the clock HOLDS where the
  // last section left it; a group with no state yet reads 0. `partClock` is frame time, an AutoPlay node's.
  let weaponClock = { group: null, value: 0 };
  let partClock = 0;
  const WEAPON_SECTIONS = new Set([UPPER_BODY.Equipping, UPPER_BODY.Unequipping, UPPER_BODY.AttackWindUp, UPPER_BODY.AttackRelease, UPPER_BODY.AttackEnd]);
  /** MW-BOW1: the weapon group's playhead, noted while one of its sections plays (a cast's is the spell's group). */
  function noteWeaponClock() {
    if (!actionState || !weaponGroup || !built || !built.ok || !WEAPON_SECTIONS.has(upper)) return;
    const ranged = WEAPON_CLASS[built.mwType] === MW_WEAPON_CLASS.Ranged;
    const start = ranged ? getStartTime((actionSource || rig()).keys, weaponGroup) : 0;
    weaponClock = { group: weaponGroup, value: poseTime(actionState) - start };
  }
  /** MW-BOW1: WeaponAnimationTime::getValue - the noted playhead while its group is still the weapon's, else 0. */
  const weaponClockValue = () => (weaponClock.group && weaponClock.group === weaponGroup ? weaponClock.value : 0);
  // mAimingFactor (npcanimation.cpp:712-719). It is STATE, not a
  // per-frame function: it snaps to 1 while aiming and ramps back down
  // at 0.5 a second, so it has to survive between frames.
  let aimFactor = 0;
  // IG4: follow-camera mode, the shipped default - see the module head
  // above createFpArm. Persisted so Mac's choice survives a reload.
  let followCam = readFollowCamera();
  // IG1: THE FIRST-PERSON OFFSET - the reference's ONE channel for
  // everything that moves the FP view against the arms. The sneak sink
  // feeds it (Camera::setSneakOffset -> (0,0,-delta), camera.cpp:312)
  // and so does the HEAD BOB (head_bobbing.lua:57 adds its zOffset to
  // the same setFirstPersonOffset vector). The neck takes the offset
  // ONCE (npcanimation.cpp:723) and the LENS adds it AGAIN on top of
  // the tracked camera bone (calculateFirstPersonPosition,
  // camera.cpp:149-157) - two applications against the arms' one,
  // which is exactly why you SEE your arms sink when you sneak and bob
  // when you walk. MW object-root space, MW units.
  let fpOffset = [0, 0, 0];
  // Rule 32(a): the Sneak STANCE, read off the camera dep beside the
  // pitch. It is DFU's Sneak binding and not its Crouch one - Morrowind
  // has one sneak stance, and Daggerfall's crouch is a height change the
  // collider owns rather than an animation state. A step change with no
  // smoothing, because the reference has none and adding one would be a
  // port decision wearing a rule's clothes.
  let sneaking = false;
  // The source each slot won, kept beside the clip because a clip and
  // the tracks that pose it come from the SAME file.
  let idleSource = null;
  let actionSource = null;
  const notes = [];

  // MW-D24: TWO RIGS, ONE MACHINE. The reference's CharacterController
  // never knows which view it is driving - setViewMode rebuilds the
  // NpcAnimation with the other skeleton and part set
  // (npcanimation.cpp:295-317) and the controller re-derives its state
  // on it (forceStateUpdate -> refreshCurrentAnims(force),
  // character.cpp:2798). Here both rigs are built up front (one archive
  // walk) and the machine's clip resolution reads THE ACTIVE one:
  // groups, sources and keys all come from rig(), so "idle1h" resolves
  // in xbase_anim.1st.kf in first person and xbase_anim.kf in third,
  // with one state machine between them - MW7 died of two copies.
  let viewMode = 'first';
  /** BEAST-SELF: the arm and the body stand aside for a transformed lycanthrope (setStandIn) - no Morrowind beast */
  let standIn = false;
  let thirdBuilt = null;
  // MW-TP-GROUND-SMOOTH: freeze the support height from a standing pose. A posed
  // range's minZ changes as the legs swing; grounding against that moving bound
  // translates the entire actor every frame and makes the pelvis/legs bob.
  let thirdGroundMinZ = null;
  let thirdCorpseMinZ = null;
  let thirdMesh = null;
  let thirdPacked = null;
  let thirdSkin = null;          // MWNPC1: the third body's GPU skin layout (formats/morrowind/mwGpuSkin.js), while it skins on the GPU
  let thirdSkinRefused = null;   // MWNPC1: the piece list a layout refused - the CPU skin for it, asked again when the pieces change
  const thirdDrawBox = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };   // PR-BOW1: drawThird's fold, owned by the rig - one object, rewritten per draw
  const thirdBodyBox = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };   // PR-BOW1: the same fold less CARRIED_SLOTS - the body's own height
  const figureBodyBox = { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };   // PR-BOW1b: the portrait's body fold, owned by the rig
  const rig = () => (viewMode === 'third' && thirdBuilt && thirdBuilt.ok ? thirdBuilt : built);
  /** MWNPC9: a CREATURE that is not Bipedal (built from its CREA record - buildCreatureBody). The reference gives it no
   *  weapon short group for its bare claws (getWeaponShortGroup: HandToHand on a non-biped is empty) and no spellcasting
   *  movement ("Non-biped creatures don't use spellcasting-specific movement animations"): its stances are the bare
   *  groups - idle, walkforward - whatever it has drawn or readied. A Bipedal creature animates as a person does. */
  const nonBiped = () => !!(built && built.ok && built.creature && !built.creature.bipedal);
  const stanceOf = () => {
    const t = animWeaponType(built.mwType, sheathed, spellReady);
    if (nonBiped() && !isRealWeapon(t)) return MW_WEAPON_TYPE.None;
    // CLIMB-STANCE (Mac: "the climbing hands and the combat stance's both show"): the fists on the stone stand bare - the
    // clip under the climb's hands is the idle's hands-down, not the boxer's guard up in the picture when a hold leaves it
    if (climbHands && t === MW_WEAPON_TYPE.HandToHand) return MW_WEAPON_TYPE.None;
    return shieldGuardStance(t, carriesShield(built) || carriesShield(thirdBuilt));
  };

  // Keep the Morrowind first-person rig independent from the Third-Person-only world-body/UI preference.
  // Inventory icons and PaperDoll have their own switches; this gate must not silently suppress 3D hands/weapons.
  // Keep the first-person rig drawable when an animation pack has no
  // playable bare-hand idle. update() deliberately leaves the last valid
  // assembled pose untouched when every animation slot is empty; requiring
  // an active clip here hid the entire arm mesh on sheathe, making hands and
  // weapon disappear together even though only the weapon range was hidden.
  const active = () => !standIn && !!(built && built.ok && mesh && renderer && camera
    && viewMode === 'first');
  // MWNPC4 (AUDIT, 2026-10-09): a body in its recoil or its death stands too - die() resets every other state, so a
  // dying body answered false here, its lane let it go (PeerBodies._standing) and its corpse flat drew instead
  const thirdActive = () => !standIn && !!(built && built.ok && thirdBuilt && thirdBuilt.ok && thirdMesh
    && renderer && (actionState || movementState || jumpState || idleState || hitState || deathState) && viewMode === 'third');

  /**
   * MW-D9f: THE UPDATE PREDICATE, WHICH IS NOT THE DRAW PREDICATE.
   *
   * active() is about DRAWING, and it requires a GPU mesh - correctly,
   * because drawing without one is the frozen-arm failure MWFIX2 shipped.
   * But the mesh is created BY update(), on its first run. Gate the
   * update on active() and the two deadlock: no mesh, so not active; not
   * active, so never updated; never updated, so no mesh. A built arm sat
   * at frames 0 forever and the classic sprite drew instead.
   *
   * Nothing could see it. The node pins drive update() directly and the
   * browser probe drives its own loop, so both skipped the one gate that
   * mattered - the seam, not the engine. THE MEASUREMENT HAS TO RUN THE
   * CALLER'S CONDITION, not a condition that reaches the same code.
   *
   * These are exactly update()'s own requirements: a camera is a DRAW
   * term, and posing without one is harmless work, not a wrong picture.
   */
  const ready = () => !!(built && built.ok && (actionState || movementState || jumpState || idleState || hitState || deathState) && renderer);

  function releaseGpu(m) {
    releaseCastFx((c) => c.mesh === m);   // MW-SPELLFX1: the glow on this mesh lets go of its own textures first
    releaseMeshResources(renderer, m);
  }
  function releaseMeshResources(renderer, m) {
    if (m && renderer && renderer.gl) {
      const gl = renderer.gl;
      gl.deleteVertexArray(m.vao);
      for (const b of m.buffers || []) gl.deleteBuffer(b);
      // MW-D11: the textures go with the mesh that owns them. An arm
      // rebuilt on every attach would otherwise leak one upload per
      // piece per build, which is the shape of NT1's teardown leaks.
      // AUDIT PERF-RIG1 F2: and the HANDLE goes with the texture. PERF-RIG1's
      // pack hands the same range objects back while the pieces stand, so a
      // range must never carry a deleted texture into the next mesh.
      for (const r of m.ranges || []) if (r.tex) { releaseCharacterTexture(renderer, r.tex); r.tex = null; }   // MWNPC3: a hold let go - the last one deletes
      for (const e of m.effects || []) renderer.releaseParticleEffect(e);   // MAC-Q: the flame's buffer and texture go with the mesh
      m.effects = null;
      if (m.skin) renderer.releaseCharacterSkin(m);   // MWNPC1: and a skinned body's palette
      m._dead = true;   // MWNPC16: a shadow record made before the release (replayed at the next frame's head) casts nothing
    }
  }
  function releaseMesh() { releaseGpu(mesh); mesh = null; }

  /** MW-SPELLFX1: release the glows `which` picks (all of them by default), GPU and all. */
  function releaseCastFx(which = () => true) {
    for (let i = castFx.length - 1; i >= 0; i--) {
      const c = castFx[i];
      if (!which(c)) continue;
      c.gpu?.release();
      castFx.splice(i, 1);
    }
  }

  /** MW-SPELLFX1: VFX_HANDS AT THE CAST'S START (character.cpp :1593-1613) - on both hands of the body the player is
   *  looking through, wearing the spell's LAST effect's particle texture. The mesh and its textures load through the
   *  catalog's doors; a glow that lands after the arm was torn down, or with the Morrowind spell effects switched off,
   *  is dropped. A spell this arm cannot plan (no magic records, no VFX_Hands) glows nothing. */
  function spawnCastHands(spell) {
    if (!spell || getPref('mwSpellEffects') === false) return;
    const cat = built && built.ok ? built.catalog : null;
    const plan = mwSpellPlan(cat, spell);
    if (!plan?.hands) return;
    const gen = castFxGen;
    const view = viewMode === 'third' && thirdBuilt && thirdBuilt.ok ? 'third' : 'first';
    (async () => {
      const desc = await loadMwEffectMesh(cat, plan.hands.model);
      if (!desc) return;
      const textures = await loadMwEffectTextures(cat, [...vfxTextures(desc), plan.hands.texture]);
      if (gen !== castFxGen || !built || built.catalog !== cat) return;
      for (const bone of VFX_HAND_BONES) {
        castFx.push({ view, bone, fx: createVfx(desc, { textureOverride: plan.hands.texture }), textures, capacity: vfxCapacity(desc), gpu: null, mesh: null });
      }
    })().catch(() => { /* a glow never costs the cast */ });
  }

  /** MW-SPELLFX1: one frame of the glows on `view`'s rig - each placed on its hand (the bone's own frame in the rig,
   *  which is the "world" its sparks are kept in, as the torch's are), packed, and hung on the mesh's effects AFTER the
   *  parts' own, which keep their slots (stepRigEffects indexes them). A glow whose hand the rig lacks, whose mesh
   *  changed, or whose clock ran out is released. */
  function stepCastFx(view, assembly, target, dt) {
    if (!castFx.length || !target) return;
    let changed = false;
    for (let i = castFx.length - 1; i >= 0; i--) {
      const c = castFx[i];
      if (c.view !== view) continue;
      const ref = assembly?.skeleton?.byName.get(c.bone);
      const bone = ref !== undefined ? assembly.mats?.get(ref) : null;
      if ((c.mesh && c.mesh !== target) || !bone) { c.gpu?.release(); castFx.splice(i, 1); changed = true; continue; }
      const r = c.fx.update(dt, { place: bone });
      if (r.done) { c.gpu?.release(); castFx.splice(i, 1); changed = true; continue; }
      if (!renderer) continue;
      if (!c.gpu) { c.gpu = createVfxGpu(renderer, c.textures, c.capacity); c.mesh = target; changed = true; }
      c.gpu.sync(r.streams);
    }
    const own = (assembly?.effects ?? []).length;
    const mine = castFx.filter((c) => c.view === view && c.mesh === target && c.gpu).flatMap((c) => c.gpu.effects());
    if (!changed && (target.effects?.length ?? 0) === own + mine.length) return;
    const head = Array.from({ length: own }, (_, i) => target.effects?.[i] ?? null);   // the parts' slots, filled or not
    target.effects = [...head, ...mine];
  }

  /** SHADOW-FANG: THE WEREWOLF'S SKIN, applied on the way to the GPU (characters/werewolfSkin.js). The decoded
   *  texture is TEXTURE_CACHE's and shared by every rig on the page - this body's and every peer's - so the skin
   *  paints a COPY: SKINNED_MIPS, module-wide, painted in the build (AUDIT D2), found here by the image, the skin and
   *  the piece's use of it (the head's eyes, a cut card's fringe, the texture's wrap). */
  /** The skin this rig's BODY wears: the wolf's, when the build was the wolf and named one - never an item icon's. */
  const bodySkin = () => (built && built.werewolf && lastBuildOpts && lastBuildOpts.skin) || null;

  /** MW-D11: the textures hung on a packed mesh's ranges, ONCE - a
   *  character texture per textured range with its NiTexturingProperty
   *  clamp (3, WRAP_S_WRAP_T, when there is no material), and the
   *  NiAlphaProperty threshold (0-255 in the file). One home for the
   *  icon, the body and the arm (AUDIT 68 S08-fparm-texture-hang-triplicate). */
  function hangRangeTextures(renderer, ranges, textures, { skin = null, hairColor = null, hairTints = null } = {}, cosmeticDyes = null) {
    for (const r of ranges) {
      if (!r.textureFile) continue;
      const entry = textures.get(r.textureFile);
      if (!entry) continue;
      const m = r.piece.material;
      const clothMips = entry.ok && !skin ? modelDyeMips(entry.image.mips, r.slot, entry.path ?? r.textureFile,
        cosmeticDyes?.get(r.slot) ?? null) : entry.image.mips;
      r.tex = acquireCharacterTexture(renderer, skin ? skinnedMipsOf(entry.image, skin, skinUseOf(r.piece, r.textureFile)) :
        rangeHairMips(clothMips, r.slot, hairColor, m, hairTints), wrapModes(m ? m.clampMode : 3));   // MWNPC3: one GL copy a picture, every body
      r.alphaCut = m && m.alphaTest ? (m.alphaThreshold || 0) / 255 : 0;
    }
  }

  /** MW-D38: one ground mesh, textured, rendered to an icon-sized image. */
  function renderGroundMesh(nifBytes, archives, gen, size, { face = false } = {}) {   // MW-MOUNT: `face` - a displayed item's picture, framed face-on at its own size
    let batches;
    try { batches = flattenNif(parseNif(nifBytes)); } catch { return null; }
    const pieces = batches.filter((b) => b.positions && b.indices).map((b) => ({ ...b, slot: 'item', mirrored: false }));
    if (!pieces.length) return null;
    // the pass frame: NIF Z-up tipped to Y-up, in metres
    const u = 1 / MW_UNITS_PER_METER;
    const model = multiply(trs(0, 0, 0, 0, 0, 0, u, u, u), NIF_TO_PASS);
    let minX = Infinity, minY = Infinity, minZ = Infinity, maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (const p of pieces) {
      for (let i = 0; i < p.positions.length; i += 3) {
        const q = transformPoint(model, p.positions[i], p.positions[i + 1], p.positions[i + 2]);
        if (q[0] < minX) minX = q[0]; if (q[0] > maxX) maxX = q[0];
        if (q[1] < minY) minY = q[1]; if (q[1] > maxY) maxY = q[1];
        if (q[2] < minZ) minZ = q[2]; if (q[2] > maxZ) maxZ = q[2];
      }
    }
    if (!(maxX > minX)) return null;
    const packed = packFpArm(pieces);
    const mesh = renderer.createCharacterMesh(packed.packed, { uv: true });
    mesh.ranges = packed.ranges;
    hangRangeTextures(renderer, mesh.ranges, collectArmTextures(pieces, archives, gen));
    const bounds = { minX, minY, minZ, maxX, maxY, maxZ };
    const f = face ? mountFrame(bounds, size) : null;
    const { view, proj } = f ?? iconFrame(bounds);
    const px = Math.min(CHAR_SPRITE_RT_SIZE, Math.max(8, size | 0));
    let img = null;
    try { img = renderer.renderCharacterSpriteImage(mesh, model, proj, view, f ? f.pw : px, f ? f.ph : px); }
    finally { releaseGpu(mesh); }
    if (!face) return img;
    return img ? { image: img, w: f.w, h: f.h } : null;
  }
  /** MW-D38: THE RECORD an item's icon draws, resolved through the ONE
   *  item map. Split out at MW-LOAD so the synchronous getter and the
   *  asynchronous preload in front of it ask the very same question of
   *  the very same catalogue, rather than two copies of it. */
  function iconRecordOf(cat, item, cloakLook = null, shieldLook = null) {
    try {
      if (item.group === 'Weapons') {
        // MW-ASSIGN (2026-09-27, Discord: "Some sprites not assigned morrowind skin"): a weapon of the port's OWN (the
        // Thunderlock) is its own shipped model on the icon and hung on a wall, as it is in the hand
        // (resolveWeaponParts) - Morrowind's records hold no type for it, so the ask below answered none and the
        // classic picture stood
        const own = !modelLookFor(item) && ownWeaponModelFor(item);   // MODEL-LOOKS: a chosen record stands over the port's own
        if (own) return { id: own.id, model: own.model };
        const mwType = dfWeaponToMw(item, WEAPONS);
        return mwType !== MW_WEAPON_TYPE.None ? pickWeaponRecord(cat.weapons, mwType, materialName(item), { shape: dfWeaponShape(item, WEAPONS), pick: modelLookFor(item) }) : null;
      }
      if (item.group === 'Armor') {
        return mwArmorRecords(cat.armors, item.templateIndex, item.material ?? 0, shieldLook === 'classic' ? null : getPref('mwArmorLooks'), modelLookFor(item), itemOwnStyle(item)).records[0] ?? null;   // MODEL-LOOKS
      }
      if (item.group === 'MensClothing' || item.group === 'WomensClothing') {
        // AUDIT MW-CLOAK: a cloak's picture is the cloak the body wears - the port's own, in its dye's painting - not the
        // Morrowind robe its row once dressed it as
        const cloak = ownCloakFor({ kind: 'clothing', name: CLOTHING_NAME[item.templateIndex], dye: item.dye ?? 0 }, { look: itemOwnStyle(item) ?? cloakLook ?? getPref('mwCloakLooks')?.[item.templateIndex] ?? 'classic' });
        if (cloak) return { id: `${cloak.id}_${cloak.painting}`, model: cloak.model };
        // AUDIT 34 F1: the icon measures through the same door the
        // build does, so the icon and the worn piece are ONE record.
        const colourOf = (c) => clothingColourOf(c, cat.parts, cat.archives, cat.gen);
        return mwClothingRecord(cat.clothes, CLOTHING_NAME[item.templateIndex], { dye: item.dye ?? 0, colourOf, recordId: modelLookFor(item) }).record;   // MODEL-LOOKS
      }
    } catch { return null; }
    return null;
  }

  // MW-LOAD: THE ICON'S TWO-PHASE DOOR, and it is here rather than in
  // itemIcon because itemIcon must stay synchronous - the pack asks it
  // per tile, per paint, and the frame-path pin forbids an await in
  // that whole region of this object.
  //
  // Everything the icon reads comes off the archives: the garment
  // colour measures that pick the record, the record's ground mesh, and
  // that mesh's textures. On a lazily opened archive none of it is in
  // hand when the pack first asks. So the FIRST ask kicks the loads and
  // answers null - which is already what every other miss here means,
  // and the classic sprite stands in the meantime - the kick notifies
  // the listeners exactly as a settled build does (the pack repaints on
  // that subscription, MW-D36), and the repaint's ask reads bytes in
  // hand. `iconPending` keeps it to ONE kick per icon rather than one
  // per paint; `iconReady` keeps it to one per icon for the session.
  //
  // A resident archive - every fixture, the loose-file duck, a
  // whole-buffer .bsa - never enters the door at all.
  const iconPending = new Set();
  const iconReady = new Set();
  const archivesAreLazy = (archives) => (archives ?? []).some((a) => a && a.lazy === true);
  function preloadIcon(cat, item, key, cloakLook = null, shieldLook = null) {
    if (iconPending.has(key) || iconReady.has(key)) return;
    iconPending.add(key);
    (async () => {
      try {
        if ((item.group === 'MensClothing' || item.group === 'WomensClothing') && !ownCloakFor({ kind: 'clothing', name: CLOTHING_NAME[item.templateIndex], dye: item.dye ?? 0 })) {
          // the dye pick measures textures; prepare its pool first, the
          // same probe run the build uses (a cloak picks no record: AUDIT MW-CLOAK)
          await prepareClothingColours(
            (probe) => mwClothingRecord(cat.clothes, CLOTHING_NAME[item.templateIndex], { dye: item.dye ?? 0, colourOf: probe }),
            cat.parts, cat.archives, cat.gen);
        }
        const rec = iconRecordOf(cat, item, cloakLook, shieldLook);
        if (rec && rec.model) {
          const path = `meshes/${rec.model}`;
          await loadFromArchives(cat.archives, [path]);
          const arc = cat.archives.find((a) => a.has(path));
          // renderGroundMesh parses this mesh and then asks
          // collectArmTextures for the names it carries: same two-deep
          // shape as every other texture preload here.
          if (arc) await preloadArmTextures(flattenNif(parseNif(arc.get(path).slice())), cat.archives, cat.gen);
        }
      } catch { /* the classic icon stands - itemIcon's own answer to a miss */ }
      finally {
        iconPending.delete(key);
        iconReady.add(key);
        for (const fn of listeners) { try { fn(); } catch { /* see build() */ } }
      }
    })();
  }

  function releaseThirdMesh() {
    releaseGpu(thirdMesh);
    thirdMesh = null;
    thirdSkin = null;
    thirdCorpseMinZ = null;
  }

  function thirdSupportZ(body) {
    if (Number.isFinite(thirdCorpseMinZ)) return thirdCorpseMinZ;
    return thirdPersonSupportZ(body, thirdGroundMinZ, thirdCorpseMinZ == null ? null : deathState);
  }

  /** TEXTURE-HEAL (the owner, 2026-10-28: "проверь ... качество загрузки что бы не пропадала текстура с оружия"): A
   *  PICTURE WHOSE BYTES NEVER CAME IS ASKED FOR AGAIN. A texture whose read failed or lagged (a store or a dev server
   *  answering late) stood as the warning image on the rig for its whole life - only a picture the FILE refused is kept
   *  in the memo (collectArmTextures, AUDIT MW-TEXTHREAD F4), so an entry that is not ok and not in the memo is a read
   *  that can still land. Both views are read again, a few times, further apart, and what lands replaces its warning
   *  on the standing rig (its meshes hang their ranges again at the next draw). Ends with the rig. */
  async function healTextures(token, tries = 0) {
    const gen = token?.catalog?.gen ?? null;
    if (gen === null || tries >= TEXTURE_HEAL_TRIES) return 0;
    const views = () => token.worldModelOnly ? [token] : [token, thirdBuilt && thirdBuilt.ok ? thirdBuilt : null].filter((v) => v && v.textures && v.arm);
    const missingOf = (v) => new Set([...v.textures].filter(([file, e]) => e && !e.ok && !TEXTURE_CACHE.has(`${texGenOf(token, gen)}:${file}`)).map(([file]) => file));
    if (!views().some((v) => missingOf(v).size)) return 0;
    await new Promise((r) => setTimeout(r, TEXTURE_HEAL_MS * (tries + 1)));
    if (built !== token) return 0;
    const d = buildDeps || await loadRigDataSource();
    const archives = await d.loadMorrowindArchives();
    let healed = 0;
    for (const v of views()) {
      const missing = missingOf(v);
      if (!missing.size) continue;
      const pieces = [...v.arm.pieces, ...(v.arm.effects ?? [])].filter((p) => missing.has(p.material?.textureFile));
      await preloadArmTextures(pieces, archives, texGenOf(token, gen), playerAppearance);
      if (built !== token) return healed;
      for (const [file, e] of collectArmTextures(pieces, archives, texGenOf(token, gen))) if (e.ok) { v.textures.set(file, e); healed++; }
    }
    if (healed) {
      releaseMesh(); packed = null; releaseThirdMesh(); thirdPacked = null;
      console.info(`[mw] ${healed} texture(s) that had not loaded are drawn now`);
    }
    if (views().some((v) => missingOf(v).size)) return healed + await healTextures(token, tries + 1);
    return healed;
  }
  /** AUDIT OW3 J6 / MWNPC16: metres a Morrowind unit, `grow` times (the travel view's OW-BIG, MWNPC10's larger body). */
  const thirdUnit = (grow) => (grow > 1 ? grow : 1) / MW_UNITS_PER_METER;
  // MWV2-PROPORTIONS: a coherent third-person body proportion pass.
  // Scale BOTH horizontal axes together so the silhouette gains body volume from
  // the front, side, and rear instead of looking wider in only one camera angle.
  // A very small height reduction balances the broader shoulders/torso without
  // changing animation tracks, first-person arms, race records, or source NIFs.
  /** MW-D24 / MWNPC16: the third body's world model matrix at `feet` facing `yaw`, `grow` times its size about its feet
   *  (drawThird's own placement, one home for the draw and the cast). */
  function thirdModel(feet, yaw, grow = 1) {
    const u = thirdUnit(grow);
    const yawDeg = (yaw * 180 / Math.PI) + 180;
    const rs = (built && built.raceScale) || { weight: 1, height: 1 };
    // Body width/height are vertex morphs in poseAssembly. Do not apply them
    // again to the actor transform: that double-scaled the body and scaled
    // attached equipment/placement with it.
    return multiply(trs(feet[0], feet[1], feet[2], 0, yawDeg, 0,
      -u * rs.weight * THIRD_PERSON_HORIZONTAL_SCALE,
      u * rs.height * THIRD_PERSON_HEIGHT_SCALE,
      u * rs.weight * THIRD_PERSON_HORIZONTAL_SCALE), NIF_TO_PASS);
  }
  /** PR-BOW1 / MWNPC16: the posed box drawThird folds over what it draws (the shown ranges'), else the assembly's. */
  function thirdBox() {
    let box = visibleRangeBounds(thirdMesh.ranges, thirdDrawBox);
    if (!(box && box.maxX > box.minX)) box = thirdBuilt.arm.bounds;
    if (!(box && box.maxX > box.minX)) box = meshBounds(thirdBuilt.arm.pieces);
    return box && box.maxX > box.minX ? box : null;
  }
  const castSphere = new Float32Array(4);   // MWNPC16: the body's world sphere, one a rig, rewritten per cast
  /** MWNPC16: THE BODY CASTS ITS OWN SHAPE - its mesh, posed as last drawn or skinned, recorded for the shadow maps alone
   *  (renderer.recordShadowBody) under a sphere about its box, `center` that box's middle in the world and `half` the
   *  box's half-width and half-height. AUDIT MWNPC16-18 A3: `anchored` - a body that never walks (the lane's word), which
   *  the lo tier's lamps take. */
  function castBody(model, center, halfW, halfH, anchored = false) {
    castSphere[0] = center[0]; castSphere[1] = center[1]; castSphere[2] = center[2];
    castSphere[3] = Math.hypot(halfW, halfH);
    renderer.recordShadowBody(thirdMesh, model, castSphere, anchored);
  }
  /** Pack the posed third-person pieces and put them on the GPU - the
   *  ONE upload both the wheel (update) and the inventory figure use.
   *  AUDIT 33 F1: the figure used to gate on thirdActive(), which
   *  demands viewMode === 'third' and a mesh the wheel had uploaded -
   *  so in first person, the default, the inventory showed the classic
   *  doll and the model never appeared. The body's pieces are posed at
   *  build regardless of view; only the upload was view-gated. */
  /**
   * MWNPC1: DOES THE THIRD BODY SKIN ON THE GPU THIS POSE? Asked BEFORE the pose (update's third arm, figure), since
   * the answer decides whether poseAssembly blends the pieces on the CPU at all. The body is laid out the first time
   * it is asked for a set of pieces (a weapon or torch swap hands the rig a new list, and releases the mesh); a
   * layout refused - a vertex past the shader's influences - answers false for that list, its sentence on the notes,
   * and the CPU skin draws it as it always did. The door shut mid-session lets a skinned mesh go.
   */
  function thirdSkinReady(t, bodyProportions = null, portrait = false) {
    const morphs = playerAppearance && appearanceEditorEnabled() && modGroupEnabled('bodies')
      ? (bodyProportions && typeof bodyProportions === 'object' ? bodyProportions : getBodyMorphs())
      : lastBuildOpts?.remoteBodyMorphs ?? null;
    const morphActive = !!morphs && Object.values(morphs).some((value) => Math.abs(Number(value) || 0) > 1e-6);
    const classicCloth = playerAppearance && vanillaAnimatedCloaksEnabled()
      && t.arm.pieces.some((piece) => piece.clothPhysicsFallbackMesh && piece.clothPhysics);
    t.arm.classicClothGpu = false;
    const inspecting = globalThis.__mwPoseAssemblyProbe || globalThis.__mwPoseAssemblyEdit;
    if ((morphActive && (portrait || inspecting)) || (classicCloth && (t.arm.wolfPeltMotion || inspecting))) {
      if (thirdMesh && thirdMesh.skin) releaseThirdMesh();
      thirdSkin = null;
      thirdSkinRefused = null;
      return false;
    }
    if (!gpuSkinOn(renderer)) { if (thirdMesh && thirdMesh.skin) releaseThirdMesh(); return false; }
    const fittedSources = morphActive ? preparedEquipmentSources(t.arm, morphs) : null;
    if (thirdSkin && !!thirdSkin.morph === morphActive && (!morphActive || (thirdSkin.morph.legWear === t.arm.legWear &&
        thirdSkin.morph.fittedSources === fittedSources)) && skinSamePieces(thirdSkin, t.arm.pieces)) {
      t.arm.classicClothGpu = classicCloth && !morphActive;
      return !morphActive;
    }
    if (thirdSkinRefused?.pieces === t.arm.pieces && thirdSkinRefused.morphActive === morphActive && thirdSkinRefused.fittedSources === fittedSources) return false;
    const layout = morphActive ? morphSkinLayout(t.arm, fittedSources) : skinLayout(t.arm.pieces, t.arm.wolfPeltMotion?.moving);
    if (!layout.ok) {
      if (thirdMesh?.skin) releaseThirdMesh();
      thirdSkin = null;
      thirdSkinRefused = { pieces: t.arm.pieces, morphActive, fittedSources };
      const say = `third body: skinned on the CPU - ${layout.reason}`;
      if (!notes.includes(say)) notes.push(say);
      return false;
    }
    if (thirdMesh) releaseThirdMesh();   // a CPU mesh, or a GPU one laid out of other pieces
    thirdSkinRefused = null;
    thirdSkin = layout;
    t.arm.classicClothGpu = classicCloth && !morphActive;
    return !morphActive;
  }

  function stepWornCloth(t, dt, cam) {
    // A second view or a paused rig can sample a pose without advancing its cloth.
    const pieces = t.arm.pieces;
    let firstCloth = dt > 0 ? 0 : pieces.length;
    while (firstCloth < pieces.length && !pieces[firstCloth].clothPhysics) firstCloth++;
    if (firstCloth === pieces.length && !t.arm.wolfPeltMotion) return;
    // Apply cloth after the pose has updated the rig, and before the mesh
    // upload. Running it before poseAssembly lets the pose overwrite the
    // simulated vertex positions in the same frame.
    const cloakGroup = String(movementState?.group ?? '').toLowerCase();
    const cloakStride = motion.stride();
    // Body-Motion can own the legs while movementState is an idle/weapon clip.
    // Use its live gait weight and phase first; the clip is only a fallback.
    const cloakRun = /run/.test(cloakGroup) || cloakStride.run > 0.5;
    const clipMove = /walk|sneak/.test(cloakGroup) ? 0.65 : 0;
    // Both walking and running reach full leg-layer weight. Only run blends
    // the cloth drive above walking strength.
    const clothGait = Math.max(/run/.test(cloakGroup) ? 1 : clipMove, cloakStride.move * (0.65 + 0.35 * cloakStride.run));
    const cloakMotion = cloakRun
      ? Math.max(0.9, cloakStride.move)
      : Math.max(clipMove, cloakStride.move);
    const cloakAttackGroup = attackType ?? '';
    const cloakAttack = attackingNow() && actionState ? 1 : 0;
    const cloakAttackProgress = cloakAttack && blowPlan?.seconds > 0
      ? blowPlan.clock / blowPlan.seconds
      : cloakAttack * ((upper === UPPER_BODY.AttackEnd ? 2 : upper === UPPER_BODY.AttackRelease ? 1 : 0)
        + clipCompletion(actionState)) / 3;
    const cloakPhase = cloakStride.move > 0.05 ? cloakStride.phase : movementState ? clipCompletion(movementState) % 1 : 0;
    const attackSide = attackType === 'slash' ? (attackReversed ? -1 : 1) : 0;
    const shieldCombatReadyNow = weaponInHand() && !sheathed && !spellStance() && !climbHands;
    const visibleHolster = (piece) => piece.kind === 'rigid' && HOLSTER_SLOTS.includes(piece.slot)
      && !holsterHidden(piece.slot, weaponShown, { arrowShown, tag: piece.tag });
    const backGear = (piece) => {
      if (/^shield-back\b/i.test(piece.slot ?? '')) return modGroupEnabled('bodies') && !shieldCombatReadyNow;
      if (!visibleHolster(piece)) return false;
      const bone = t.arm.skeleton.nodes.get(piece.attachRef);
      if (/^bip01 (shortblade|longblade|blunt)onehand$/i.test(bone?.name ?? '')) return false;
      for (let at = bone?.parent; at != null && at >= 0; at = t.arm.skeleton.nodes.get(at)?.parent) {
        if (/^bip01 spine1$/i.test(t.arm.skeleton.nodes.get(at)?.name ?? '')) return true;
      }
      return false;
    };
    const hasBackGear = firstCloth < pieces.length && pieces.some(backGear);
    for (let i = firstCloth; i < pieces.length; i++) {
      const piece = pieces[i];
      if (!piece.clothPhysics) continue;
      const stepped = stepCloakPhysics(piece, dt, {
        gait: clothGait,
        gaitPhase: cloakPhase,
        turn: cloakStride.hipYaw,
        attack: cloakAttack,
        attackProgress: cloakAttackProgress,
        attackGroup: cloakAttackGroup,
        attackSide,
        liveContact: true,
        colliders: cloakColliders(t.arm, piece, p => p !== piece && (
          (!p.hidden && cloakCovers(piece.clothPhysicsUnderSlots, p.slot)) || (visibleHolster(p) && !backGear(p))
        ), false, visibleHolster),
        gear: hasBackGear ? cloakColliders(t.arm, piece, backGear, true, visibleHolster) : null,
      });
      if (stepped) {
        poseSolvedCloth(t.arm, piece);
        // Keep the first sample and then one sample every 60 successful frames. A
        // one-shot first-frame measurement cannot show whether Verlet motion grows,
        // settles, or is continually reset by the pose/upload path.
        piece.clothPhysicsStepCount = (piece.clothPhysicsStepCount ?? 0) + 1;
        const sampleStep = piece.clothPhysicsStepCount;
        if (sampleStep === 1 || sampleStep % 60 === 0) {
          const cloth = piece.clothPhysics;
          let maxOffset = 0;
          let totalOffset = 0;
          let movedVertices = 0;
          let saturatedVertices = 0;
          const offsetLimit = cloth.maxOffset ?? 1.6;
          for (let i = 0; i < cloth.pos.length; i += 3) {
            const dx = cloth.pos[i] - cloth.base[i];
            const dy = cloth.pos[i + 1] - cloth.base[i + 1];
            const dz = cloth.pos[i + 2] - cloth.base[i + 2];
            const offset = Math.hypot(dx, dy, dz);
            maxOffset = Math.max(maxOffset, offset);
            totalOffset += offset;
            if (offset > 0.02) movedVertices++;
            if (offset >= offsetLimit * 0.995) saturatedVertices++;
          }
          modDiagnostics.record({
            level: 'info',
            phase: 'animation',
            action: 'cloak-physics-stepped',
            modId: 'simply-animated-cloaks',
            resource: piece.clothPhysicsResource ?? `meshes/${piece.slot}`,
            message: 'Dynamic cloak physics advanced during the third-person frame.',
            details: {
              slot: piece.slot,
              fallbackMesh: piece.clothPhysicsFallbackMesh ?? null,
              dt, motion: clothGait, gaitPhase: cloakPhase, runWeight: cloakStride.run,
              turn: cloakStride.hipYaw, attack: cloakAttack, attackProgress: cloakAttackProgress,
              step: sampleStep, vertices: cloth.pos.length / 3,
              pinnedVertices: cloth.pinned.reduce((sum, pinned) => sum + pinned, 0),
              maxOffset, meanOffset: totalOffset / (cloth.pos.length / 3),
              movedVertices, saturatedVertices, offsetLimit, sourceGen: piece.sourceGen | 0,
            },
          });
        }
      }
    }
    if (t.arm.wolfPeltMotion) {
      stepWolfPeltMotion(t.arm.wolfPeltMotion, t.arm, dt > 0 && Number.isFinite(dt) ? dt : 1 / 60, {
        gait: cloakMotion,
        gaitPhase: cloakPhase,
        yaw: cam?.yaw, attack: cloakAttack, attackProgress: cloakAttackProgress, attackGroup: cloakAttackGroup, attackSide,
      }, t.arm.wolfPeltUnderSlots, backGear);
    }
  }

  function uploadThirdMesh(t) {
    // MWNPC1: THE GPU SKIN'S UPLOAD - the static stream once, the palette every pose, the ranges' boxes off it
    if (thirdSkin && gpuSkinOn(renderer) && skinSamePieces(thirdSkin, t.arm.pieces)) {
      if (!thirdMesh) {
        const packed = packSkinStream(thirdSkin, pieceLanes, { indexed: renderer.indexedCharacterMeshes === true });
        thirdMesh = renderer.createSkinnedCharacterMesh(packed.stream, { floats: packed.floats, pairs: thirdSkin.pairs, width: thirdSkin.width, height: thirdSkin.height, mutablePositions: thirdSkin.mutablePositions, indices: packed.indices });
        thirdMesh.ranges = packed.ranges;
        hangRangeTextures(renderer, thirdMesh.ranges, t.textures, { skin: bodySkin(), hairColor: t.hairColor, hairTints: t.hairTints }, t.cosmeticDyes);   // SHADOW-FANG
      } else {
        // MW-BOW1 x MWNPC1: a part the weapon clock re-posed (the bow drawing, the arrow on its ArrowBone) - its corners alone
        for (const m of restreamMovedRows(thirdSkin, pieceLanes)) renderer.updateSkinStream(thirdMesh, m.offset, m.data, m.positionsOnly);
      }
      const exactClothBounds = t.arm.classicClothGpu && t.arm.cpuSkinned === false;
      if (exactClothBounds) foldClothPoseBounds(t.arm);
      writeSkinPalette(thirdSkin, t.arm, thirdSkin.palette, exactClothBounds);
      renderer.updateSkinPalette(thirdMesh, thirdSkin.palette);
      // This box encloses all pieces in the uploaded pose, including carried
      // equipment. A shadow replay may see a later upload than the colour draw.
      thirdMesh.posedShadowBox = thirdSkin.morph || t.arm.cpuSkinned === false ? t.arm.bounds : null;
      foldRangeBoxes(thirdMesh.ranges);   // PR-BOW1: off the palette's boxes (rule 42), or the CPU fold when it ran
      return thirdMesh;
    }
    if (thirdMesh && thirdMesh.skin) releaseThirdMesh();   // MWNPC1: back to the CPU skin - its mesh is the packed one
    const poseOnly = !!renderer.createPosedCharacterMesh;
    thirdPacked = packFpArm(t.arm.pieces, thirdPacked, poseOnly);
    if (thirdMesh && thirdMesh.ranges !== thirdPacked.ranges) releaseThirdMesh();
    if (!thirdMesh) {
      thirdMesh = poseOnly ? renderer.createPosedCharacterMesh(thirdPacked, false)
        : renderer.createCharacterMesh(thirdPacked.packed, { uv: true, bounds: false });   // MW-CROWD: drawn only through the sprite target (drawBodyPicture), which casts nothing - no sphere to walk at every pose
      thirdMesh.ranges = thirdPacked.ranges;
      hangRangeTextures(renderer, thirdMesh.ranges, t.textures, { skin: bodySkin(), hairColor: t.hairColor, hairTints: t.hairTints }, t.cosmeticDyes);   // SHADOW-FANG
    } else {
      if (poseOnly) renderer.updatePosedCharacterMesh(thirdMesh, thirdPacked);
      else renderer.updateCharacterMesh(thirdMesh, thirdPacked.packed);
    }
    foldRangeBoxes(thirdMesh.ranges);   // PR-BOW1: the per-range boxes drawThird folds over what it draws
    return thirdMesh;
  }

  // hasAnimation: ANY source names the group (animation.cpp). WHICH
  // source plays it is a separate question, answered in reverse below.
  const hasGroup = (n) => { const r = rig(); return !!r && !!r.sources && anySourceHasGroup(r.sources, n); };

  /** MF1: the third body's OWN idle for the drawn stance - the same
   *  ladder refreshIdle climbs (composeStanceGroup: asked group, short
   *  group, bare base) over the body's sources, not the arm's - and the
   *  pick kept per body and group, so a repaint picks nothing twice.
   *  Null when the body's .kf names no idle this stance can reach. */
  const portraitPicks = new WeakMap();   // third body -> Map(group -> pick)
  function portraitPose(t, { neutral = false } = {}) {
    if (!t || !t.ok || !t.sources) return null;
    // The appearance editor is not an inventory doll: it must not inherit
    // the weapon-derived combat idle/guard stance. Ask the body's own
    // animation sources for the unarmed base idle only.
    const type = animWeaponType(t.mwType ?? (built && built.mwType), false, spellReady);
    const composed = neutral
      ? { group: anySourceHasGroup(t.sources, FP_IDLE_BASE) ? FP_IDLE_BASE : null }
      : composeStanceGroup(FP_IDLE_BASE, type, (n) => anySourceHasGroup(t.sources, n));
    if (!composed.group) return null;
    let memo = portraitPicks.get(t);
    if (!memo) { memo = new Map(); portraitPicks.set(t, memo); }
    if (!memo.has(composed.group)) memo.set(composed.group, pickAnimSource(t.sources, composed.group, resetClip, { loopFallback: true }));
    return memo.get(composed.group);
  }

  /** MWNPC4: chooseRandomGroup (character.cpp): the groups `<prefix>1`, `<prefix>2`, ... counted while the body's
   *  sources carry each, one of them picked - by `roll`, where the reference rolls its world PRNG (a roll the caller
   *  keeps, so the same blow plays the same recoil on every machine, and no random stream of the port's is drawn).
   *  Null when the body carries none - the reference's roll then names a group that is not there,
   *  and plays nothing. */
  function chooseRandomGroup(prefix, roll) {
    const r = rig();
    if (!r || !r.sources) return null;
    let n = 0;
    while (anySourceHasGroup(r.sources, `${prefix}${n + 1}`)) n++;
    if (!n) return null;
    return `${prefix}${1 + ((((roll | 0) % n) + n) % n)}`;
  }

  /** The source currently posing the arm - the one that won the clip
   *  being drawn, because its tracks are the ones the pose reads. */
  let poseSource = null;

  /** The file's time for a key of the CURRENT weapon group, as
   *  getTextKeyTime is always called (character.cpp:1241): the group, a
   *  colon-space, and the action. -1 when the file has no such key. */
  // MW-D29: getTextKeyTime asks EVERY source in reverse
  // (animation.cpp:840-854), not the one the idle was picked from.
  const keyTime = (action) => (weaponGroup && rig()
    ? sourcesKeyTime(rig().sources, `${weaponGroup}: ${action}`) : -1);

  /** Play a section of the weapon group. Returns FALSE and leaves the
   *  slot empty when the file has no such window - it never substitutes
   *  a different one, because a substituted attack animation is the
   *  reverted arc's whole failure mode in miniature. */
  function playAction(start, stop, startPoint = 0, reversed = false) {
    if (!rig() || !weaponGroup) return false;
    const activeRig = rig();
    const sources = activeRig.sources ?? [];
    const options = { start, stop, startPoint };
    const providerChoice = Number(modSetting('morrowind-animation', 'FirstPersonSource') ?? 0);
    const reAnimationEnabled = providerChoice === 1 || providerChoice === 3;
    const actionType = String(start ?? '').match(/(?:^|\s)(chop|slash|thrust|shoot|throw)(?:\s|$)/i)?.[1]?.toLowerCase();
    let pick = null;
    let reAnimationCandidates = [];
    let fallbackReason = null;
    // ReAnimation clips are not a blanket replacement for every group. For
    // attacks, choose only a clip that contains this exact action window;
    // unsupported weapon/action combinations must keep the archive animation.
    if (reAnimationEnabled && ['chop', 'slash', 'thrust', 'shoot', 'throw'].includes(actionType)) {
      const vanillaSources = sources.filter((source) => source.animationPack !== 'reanimation-v3');
      const reAnimationSources = sources.filter((source) => source.animationPack === 'reanimation-v3');
      reAnimationCandidates = reAnimationSources.map((source) => {
        const candidatePick = pickAnimSource([source], weaponGroup, resetClip, options);
        const groupKeys = (source.keys ?? []).map((key) => String(key?.text ?? ''))
          .flatMap((value) => value.split(/\r?\n/))
          .filter((value) => value.toLowerCase().startsWith(`${String(weaponGroup).toLowerCase()}:`));
        const hasStart = groupKeys.some((value) => value.slice(value.indexOf(':') + 1).trim().toLowerCase() === String(start).toLowerCase());
        const hasStop = groupKeys.some((value) => value.slice(value.indexOf(':') + 1).trim().toLowerCase() === String(stop).toLowerCase());
        return {
          source, pick: candidatePick, hasGroup: (source.groups ?? []).some((group) => String(group).toLowerCase() === String(weaponGroup).toLowerCase()),
          hasStart, hasStop, groupKeys,
        };
      });
      const candidates = reAnimationCandidates.filter((candidate) => candidate.pick);
      if (candidates.length) {
        const seed = `${String(weaponGroup).toLowerCase()}|${actionType}`;
        let hash = 2166136261;
        for (let i = 0; i < seed.length; i++) {
          hash ^= seed.charCodeAt(i);
          hash = Math.imul(hash, 16777619);
        }
        candidates.sort((a, b) => String(a.source.name).localeCompare(String(b.source.name)));
        pick = candidates[(hash >>> 0) % candidates.length].pick;
      } else {
        fallbackReason = reAnimationSources.length
          ? 'no ReAnimation source can play this exact group/start/stop window'
          : 'no ReAnimation sources were added to this rig';
        pick = pickAnimSource(vanillaSources, weaponGroup, resetClip, options);
      }
    } else {
      if (['chop', 'slash', 'thrust', 'shoot', 'throw'].includes(actionType) && !reAnimationEnabled) {
        fallbackReason = 'ReAnimation provider disabled by FirstPersonSource setting';
      }
      pick = pickAnimSource(sources, weaponGroup, resetClip, options);
    }
    logAnimationDiagnostic(`fp-action-v2|${Date.now()}|${viewMode}|${activeRig.skeletonPath ?? activeRig.settingsSkeleton ?? 'unknown-rig'}|${weaponGroup}|${start}|${stop}`, {
      family: 'first-person-action-selection-v3', weaponGroup, start, stop,
      providerChoice, reAnimationEnabled, actionType,
      activeViewMode: viewMode,
      activeRigSkeleton: activeRig.skeletonPath ?? activeRig.settingsSkeleton ?? null,
      activeRigSourceCount: sources.length,
      activeRigPackCounts: {
        reanimation: sources.filter((source) => source.animationPack === 'reanimation-v3').length,
        openMwFirstPerson: sources.filter((source) => source.animationPack === 'openmw-dynamic-first-person').length,
        archiveOrVanilla: sources.filter((source) => !source.animationPack).length,
      },
      activeRigSourceInventory: sources.map((source) => ({
        file: source.name, pack: source.animationPack ?? 'archive-or-vanilla',
        groups: source.groups ?? [],
      })),
      reAnimationSourceCount: reAnimationCandidates.length,
      reAnimationCandidates: reAnimationCandidates.map(({ source, pick: candidatePick, hasGroup, hasStart, hasStop, groupKeys }) => ({
        file: source.name, groups: source.groups ?? [], hasGroup, hasStart, hasStop,
        windowPlayable: !!candidatePick,
        groupTextKeys: groupKeys,
        rejectionReason: candidatePick ? null
          : !hasGroup ? 'weapon group absent'
          : !hasStart ? `start marker missing: ${start}`
          : !hasStop ? `stop marker missing: ${stop}`
          : 'resetClip rejected the requested window (see raw text keys)',
      })),
      fallbackReason,
      selectedFile: pick?.source?.name ?? null,
      selectedPack: pick?.source?.animationPack ?? 'archive-or-vanilla',
      selectedGroups: pick?.source?.groups ?? [],
      found: !!pick,
    });
    if (!pick) {
      actionState = null;
      actionSource = null;
      notes.push(`${weaponGroup}: no source has "${weaponGroup}: ${start}" and "${weaponGroup}: ${stop}"`);
      return false;
    }
    actionState = pick.state;
    actionState.reversed = !!reversed;   // MS1: the pose reads this window backwards
    actionSource = pick.source;
    actionPlaybackDiagnosticMarks.set(actionState, new Set());
    logAnimationDiagnostic(`fp-action-playback-start|${Date.now()}|${weaponGroup}|${start}|${stop}|${actionSource?.name ?? 'unknown'}`, {
      family: 'first-person-action-playback-v1',
      event: 'action-playback-started',
      weaponGroup, start, stop,
      animationSource: actionSource?.name ?? null,
      activeViewMode: viewMode,
      activeRigSkeleton: activeRig.skeletonPath ?? activeRig.settingsSkeleton ?? null,
      clipStartTime: actionState.startTime,
      clipStopTime: actionState.stopTime,
      initialTime: actionState.time,
      initialPoseTime: poseTime(actionState),
      reversed: actionState.reversed,
      playing: actionState.playing,
    });
    return true;
  }

  /**
   * REFRESHIDLEANIMS, the first-person half (character.cpp:773-830).
   *
   * Called EVERY FRAME, exactly as the reference calls it, and its early
   * return is what keeps that cheap: the same group still playing is left
   * alone. What it is NOT is a one-shot at build time - the group depends
   * on the drawn weapon, so sheathing has to be able to change it without
   * anything else being torn down.
   */
  function refreshIdle(force = false, settle = false) {
    if (!built || !built.ok || dead) return;   // MWNPC4: a dead actor's states are no longer refreshed
    // MWNPC9: refreshIdleAnims' non-biped arm (character.cpp:680-685) - a creature lets its idle go while an upper-body
    // action, a movement or a recoil plays, and takes it up again from its start once none does
    if (nonBiped() && ((upper !== UPPER_BODY.None && upper !== UPPER_BODY.WeaponEquipped) || movementState || hitState)) {
      idleState = null; idleGroup = null; idleSource = null;
      return;
    }
    const type = stanceOf();   // MWNPC9: a non-biped's bare stance
    // MW-D52: the idle STATE picks the base - "idlesneak" while sneaking
    // on the ground where a source carries it, else the plain idle with
    // its weapon suffix. The sneak idle takes no loop dice; SNEAK-STANCE: and
    // it is the drawn stance's own crouch where a pack carries one (sneakIdleGroup).
    const base = idleBaseFor({ sneaking, inJump: !!jumpState, hasGroup, type });   // SNEAK-STANCE: the crouch of the drawn stance
    const compose = () => (base === FP_IDLE_SNEAK ? { group: sneakIdleGroup(type, hasGroup) } : composeStanceGroup(base, fistStanceType(type, viewMode === 'third' && modSetting('morrowind-animation', 'MotionDoctrine') !== 0), hasGroup));   // FIST-STANCE
    if (!force && idleState && idleState.playing) {
      // Only the GROUP can have gone stale; a playing idle of the right
      // group is left exactly where it is.
      const composed = compose();
      if (composed.group === idleGroup) return;
    }
    const composed = compose();
    if (!composed.group) { idleState = null; idleGroup = null; return; }
    // Rule 10's condition: the dice roll happens only when the stance HAS
    // a short group. Bare hands away idle forever.
    const short = base === FP_IDLE_SNEAK ? null : weaponShortGroup(type);
    const loopCount = short ? FP_IDLE_LOOPS() : Infinity;
    // :822-825 - a restart of the SAME group resumes from where it was.
    const startPoint = idleGroup === composed.group ? clipCompletion(idleState) : 0;
    const pick = pickAnimSource(rig().sources, composed.group, resetClip,
      { loopFallback: true, loopCount, startPoint });
    if (!pick) {
      idleState = null; idleGroup = null;
      notes.push(`idle: no source gives "${composed.group}" a start and a stop key`);
      return;
    }
    idleGroup = composed.group;
    idleState = pick.state;
    idleSource = pick.source;
    if (settle) settleIdle(idleState, idleSource, sampleTrack);   // IDLE-SETTLE: a stop lands in the idle's quiet legs
  }

  /** resetCurrentIdleState (:1850-1853 via mResetIdleOnAttackEnd): drop
   *  the idle so the next refresh replays it from its start with a fresh
   *  loop count, rather than resuming mid-swing-shaped. */
  function resetIdle(settle = false) { idleState = null; idleGroup = null; refreshIdle(true, settle); }
  /** SPELL-HAND: a spell readied in the free hand beside the weapon (readySpell's door while the spell hand is up): the arm
   *  keeps the weapon's stance - its left arm the Spell idle's (spellHandArm) - and a cast's latched Spell stance (castSpell)
   *  lets go as its cast ends (stepUpper's unreadyAfterCast), back to the weapon's. */
  function spellHandReady(want) {
    spellInHand = want;
    const step = spellHandStanceStep({ upper, spellReady }, UPPER_BODY);   // AUDIT SPELL-HAND L3-11: the law is spellHandArm.js's
    if (step === 'afterCast') unreadyAfterCast = true;
    if (step !== 'drop') return false;
    spellReady = false; refreshWeaponGroup(); resetIdle(); resetMovement();
    return true;
  }

  /** MW-D51: updateCarriedLeftVisible - "Shields/torches shouldn't be
   *  visible during any operation involving two hands": the carried
   *  light hides while the drawn type carries the TwoHanded bit -
   *  carriedLeftVisible below. Sheathed, the drawn type is None and the
   *  torch is up. */
  /** CLIMB6: the climb's request in the THIRD-PERSON body's space - the snapshot's body feet and yaw are the ones the
   *  hosts draw it at (drawThird: bodyFeetAt, bodyYawFor), the race's scales its own. Off the wall the last request
   *  fades with the law's weight, held where it was on the body (the hands leave the stone with it). */
  /** CARDS2b: the SEAT's request in the rig - the climb rig's own solver over player/seatPose.js's world request
   *  (`cam.seat`: { feet, yaw, top }), the hips on the chair and the hands on the table. A seated body never climbs, so
   *  the seat rides the climb's slot - and it wins it: a climb still easing out (climbLast, for up to its OUT_TAU tail)
   *  never holds a body that has sat down (AUDIT CARDS D5). */
  function thirdSeat(cam) {
    const rs = (built && built.raceScale) || { weight: 1, height: 1 };
    return seatRequestFor(cam && cam.seat, { unitsPerMetre: MW_UNITS_PER_METER, weight: rs.weight, height: rs.height });   // AUDIT CARDS D2: at this body's race
  }
  /** COATS3D: the SADDLE's request in the rig - player/seatPose.js saddleRequestFor over the horse's seat this frame
   *  (`cam.saddle`: { feet, seat, yaw, lean }), at this body's race: the hips on the seat, the feet in the stirrups,
   *  the hands on the reins. Astride, the body never climbs either. */
  function thirdSaddle(cam) {
    const rs = (built && built.raceScale) || { weight: 1, height: 1 };
    return saddleRequestFor(cam && cam.saddle, { unitsPerMetre: MW_UNITS_PER_METER, weight: rs.weight, height: rs.height });
  }
  function thirdClimb(cw, cam) {
    if (cam && cam.seat) { climbLast = null; return thirdSeat(cam); }   // CARDS2b: seated - the seat, over any climb's tail
    if (cam && cam.saddle) { climbLast = null; return thirdSaddle(cam); }   // COATS3D: astride - the saddle, over any climb's tail
    if (!(cw && cw.w > 0)) { climbLast = null; return null; }
    const snap = cam && cam.climb;
    if (snap && snap.feet) {
      const rs = (built && built.raceScale) || { weight: 1, height: 1 };
      climbLast = climbRequestToRig(cw, { feet: snap.feet, yaw: snap.yaw, unitsPerMetre: MW_UNITS_PER_METER, weight: rs.weight, height: rs.height });
      return climbLast;
    }
    return climbLast ? { ...climbLast, w: cw.w,
      // A completed vault may release after its last mapped frame (the motor already removed the snapshot).
      hands: cw.hands.L.w > 0 || cw.hands.R.w > 0 ? climbLast.hands : null,
    } : null;
  }
  /** CLIMB6: ...and the FIRST-PERSON arms' - the hands only, each reaching along the line from the rig's eye through
   *  where its hold stands on screen (the arms are laid over the world: the grip covers the stone in the picture). The
   *  rig's eye is its camera node, as the lens stands it (last frame's pose; the sneak's and the bob's offset with it). */
  function firstClimb(cw, cam) {
    if (!(cw && cw.w > 0) || !cam || !cam.pos || !built.arm.mats) return null;
    const node = built.arm.mats.get(built.cameraRef);
    if (!node) return null;
    const rigEye = [node.t[0] + fpOffset[0], node.t[1] + fpOffset[1], node.t[2] + fpOffset[2]];
    return climbRequestToFirstPerson(cw, { eye: cam.pos, yaw: cam.yaw || 0, pitch: cam.pitch || 0, fov: fieldOfView(), lensFov: FP_FIELD_OF_VIEW, lensPitch: followCam ? 0 : (cam.pitch || 0), rigEye, unitsPerMetre: MW_UNITS_PER_METER });
  }
  // ---- TWO-HANDS: the second hand on the body (combat/twoHands/mirrorRig.js) and the run's pump -----------------------------
  const attackingNow = () => upper === UPPER_BODY.AttackWindUp || upper === UPPER_BODY.AttackRelease || upper === UPPER_BODY.AttackEnd;
  // ---- RIFLE-STANCE: the long gun in the hands (combat/gun/rifleStance.js) ---------------------------------------------------
  /** The rig holds its weapon in a gun's own stance (the row's `holdAs` - the Thunderlock's long gun; PISTOL-STANCE: the
   *  Pistolet's pistol, combat/gun/gunHold.js). */
  const holdsRifle = (r) => !!gunHold(r);
  /** MIXED-PAIR / SPELL-HAND (combat/twoHands/mixedArm.js gunHoldOf): the gun stance's hand on rig `r` - the right's, a pair's
   *  two, a mixed pair's gun alone, or the one gun beside a spell hand's spell - or null with no gun held. */
  const gunHold = (r) => (r ? gunHoldOf({ weapon: r.weapon, offWeapon: r.offWeapon, dual: handsMode === 'dual', offShown: offShown(r), spellHand }) : null);
  /** The hold's state for the frame: wanted while the gun is in the hands and nothing else has them - not the draw or
   *  the sheathe (the clip carries the gun from the holster and back), not the stone, a seat, a saddle, a sheet, a spell
   *  or the dead; up to the aim while it shoots, for RIFLE_EASE.hold after, and while the fight's signal stands. */
  function stepRifle(cam, dt) {
    const wanted = holdsRifle(built) && weaponInHand() && !climbHands && !held && !deathState
      && upper !== UPPER_BODY.Equipping && upper !== UPPER_BODY.Unequipping && !(cam && (cam.seat || cam.saddle));
    const g = wanted ? gunHold(built) : null;
    // MIXED-PAIR: the gun's aim comes up for its own hand's shot, never the blade's swing beside it
    rifle = rifleStanceStep(rifle, { wanted, shooting: gunAimShooting({ attacking: attackingNow(), hold: g, dual: handsMode === 'dual', hand: attackHand }), combat: rifleCombat, free: !spellHand, dt });
  }
  /** The hold for rig `r` in `view` (poseAssembly's `hold`), or null while it weighs nothing. */
  const rifleHold = (view, r) => {
    const g = rifle.w > 0 ? gunHold(r) : null;
    // PISTOL-STANCE: a pair's left hand on its second pistol; MIXED-PAIR: a blade-and-gun pair's gun hand alone, on its own
    // row; SPELL-HAND: one gun's free hand left to the spell (mixedArm.js gunHoldOf)
    return g ? (sk, pose, root, sm) => applyGunStance(g.row.holdAs, sk, pose, root, sm, { w: rifle.w, ready: rifle.ready, view, eyeRef: view === 'first' ? r.cameraRef : null, attitude: g.row.attitude, pair: g.pair, only: g.lone ? 'R' : g.only, free: g.lone ? (rifle.free ?? 1) : 0 }) : null;
  };
  /** The left hand's weapon shows on rig `r`: a pair is held, a weapon is in hand (drawn, no spell), and the rig bound
   *  one on its Weapon Bone Left. The blade's alone - the arm's composition is pairHeld's. */
  const offShown = (r) => handsMode === 'dual' && weaponInHand() && !!(r && r.offWeapon);
  /**
   * TWO-HANDS AUDIT: THE PAIR IS IN THE HANDS - both weapons drawn, nothing else in them (handsTaken - AUDIT 2: a sheet,
   * the stone and death as well as a spell) - from the first frame of the right
   * hand's draw to the last of its sheathe (Equipping and Unequipping whole: the hands go to the hilts before the attach
   * key and leave them after the detach). The second arm is composed exactly then, on every rig, whether or not the rig
   * could hang the left blade (offShown, the blade's own, keeps the weapon's attach and detach keys). The draw was
   * composed only from its attach key, the sheathe to its end: the left arm drew unmirrored and was carried up mid-draw.
   */
  const pairHeld = () => handsMode === 'dual' && !handsTaken(built) && (weaponShown || upper === UPPER_BODY.Equipping || upper === UPPER_BODY.Unequipping);
  /**
   * TWO-HANDS AUDIT 2: SOMETHING ELSE HAS THE HANDS on rig `r` - a sheet held, the stone, a spell readied or cast, death,
   * a body with no arms to compose (a creature that is no biped, the beast) or no rig: no composition, and no pair in the
   * hands for the guard to lower (pairHeld). The guard read only the spell of these: a sheet raised mid-blow kept the
   * sheet's own hand lowered for the blow's whole length (112 frames), and the stone the climbing hand.
   */
  const handsTaken = (r) => !r || !r.ok || dead || nonBiped() || !!held || climbHands || spellStance() || !!r.werewolf;
  /** SPELL-HAND: the idle a stance would play on rig `r` - the weapon's, or the Spell stance's - held on its own clock. */
  const heldClips = createHeldClips({ pick: (r, g) => pickAnimSource(r.sources, g, resetClip, { loopFallback: true }), step: advanceClip, sampleTrack });
  const stanceIdle = (r, type, spell = false) => composeStanceGroup(FP_IDLE_BASE, animWeaponType(type, false, spell), (n) => anySourceHasGroup(r.sources, n)).group;
  /** SPELL-HAND: the spell hand's arm on rig `r` this frame (spellHandArm.js spellHandLimbs) - the cast's right arm the
   *  weapon's idle, a readied spell's left arm the Spell idle - or null: no spell hand, or the hands are something else's. */
  const spellHandArm = (r, dt) => (spellHand && !(!r || !r.ok || dead || nonBiped() || held || climbHands || r.werewolf) ? spellHandLimbs({
    casting: upper === UPPER_BODY.Casting, ready: spellInHand,
    weaponIdle: upper === UPPER_BODY.Casting ? heldClips.clip(r, stanceIdle(r, r.mwType ?? built.mwType), dt) : null,
    spellIdle: spellInHand && upper !== UPPER_BODY.Casting ? heldClips.clip(r, stanceIdle(r, r.mwType ?? built.mwType, true), dt) : null,
  }) : null);
  /** The idle clip as it stands - the hand at rest under the other's blow. Null with no idle playing. */
  const idleClip = () => (idleState && idleSource ? { tracks: idleSource.trackMap, sampleTrack, time: poseTime(idleState) } : null);
  /**
   * TWO-HANDS FIELD: THE STRIDE'S OTHER HALF - the movement clip that poses the body this frame (no blow, recoil or death
   * over it), at its time half a loop on (strideOppositeTime). Null standing, or under anything else.
   */
  const strideOpposite = () => {
    if (deathState || actionState || hitState || !movementState || !movementSource) return null;
    const time = strideOppositeTime(movementState, poseTime(movementState), movementSource.keys);
    return time == null ? null : { tracks: movementSource.trackMap, sampleTrack, time };
  };
  /**
   * Which fist attack `type`'s clip throws on rig `r` - measured, not assumed (Morrowind's hand-to-hand groups throw with
   * either hand by attack): the wrist that travels the farther from the attack's "start" to its "hit" (mirrorRig.js
   * strikingSide), in the source that carries both keys of the weapon group (the one the blow plays from), sampled once
   * per clip and kept. A backhand plays the same two poses, so it is the same answer (TWO-HANDS AUDIT: asked before the
   * blow is played - attack() picks the clip's way by it). Null where the keys or the bones are not there to measure.
   */
  function clipStrikeSide(rigKey, r, type) {
    const key = `${rigKey}:${weaponGroup}:${type}`;
    if (strikeSides.has(key)) return strikeSides.get(key);
    let side = null;
    const pick = weaponGroup && r.sources ? pickAnimSource(r.sources, weaponGroup, resetClip, { start: `${type} start`, stop: `${type} hit` }) : null;
    const t0 = pick ? getTextKeyTime(pick.source.keys, `${weaponGroup}: ${type} start`) : -1;
    const t1 = pick ? getTextKeyTime(pick.source.keys, `${weaponGroup}: ${type} hit`) : -1;
    if (t0 >= 0 && t1 >= 0 && r.arm && r.arm.fns && r.arm.skeleton) {
      const at = (time) => r.arm.fns.poseSkeleton(r.arm.skeleton, pick.source.trackMap, sampleTrack, time, { accumRoot: r.accumRoot });
      side = strikingSide(r.arm.skeleton, GRAPH_ROOT, r.arm.fns.skelMats, at(t0), at(t1));
    }
    strikeSides.set(key, side);
    return side;
  }
  /**
   * THE SECOND HAND'S COMPOSITION on rig `r` this frame (combat/twoHands/mirrorRig.js's request):
   *   a pair at rest   - the left arm the right's mirror: both weapons up, as the stance holds the one;
   *   the right's blow - the clip swings the right; the left holds the idle's right arm, mirrored;
   *   the left's blow  - the whole body in the mirror (the left swings the clip's blow, the torso turns with it) and the
   *                      right arm the idle's own;
   *   the fists        - as the clip has them, but a blow thrown by the hand its clip does not throw with: the whole body
   *                      in the mirror, the other fist held where the idle holds it.
   * Every composition change is carried from where the arms were (POSE.LIMB_TAU, ClimbPose's limb law - no pop). Nothing
   * for a sheet held, the stone, a spell, the dead, a beast.
   */
  function mirrorFor(rigKey, r, dt) {
    const req = withMirrorLocomotion({ carry: { key: 'none', dt, tau: POSE.LIMB_TAU, state: mirrorCarry[rigKey] }, dip: null }, rigKey === 'third' ? lowerBody.weight() : 0, r?.arm?.skeleton);
    // TWO-HANDS FIELD (Mac: "No left arm"): the first-person arms mirror across the PICTURE - the eye's own middle - not
    // the chest the clip posed (mirrorRig.js pictureMirrorArm): the lens is the camera node, moved fpOffset across
    if (rigKey === 'first' && r && r.cameraRef != null) req.plane = { ref: r.cameraRef, dx: fpOffset[0] };
    // SPELL-HAND (combat/twoHands/spellHandArm.js): a spell in the free hand beside the weapon - one arm in the other's stance
    const sh = spellHandArm(r, dt);
    if (sh) { req.limbs = sh.limbs; req.carry.key = sh.key; return req; }
    // TWO-HANDS AUDIT 2: hands something else has take neither a composition nor the guard - under a key of their own,
    // so whatever the pair had laid on the arms (its composition, its guard's dip) is CARRIED off them by the mirror's
    // carry, never dropped in a frame. The first cut kept the dip under every gate (to ease it away): the sheet's hand,
    // the stone's and the spell's were turned down at the shoulder by the pair's guard
    if (handsTaken(r)) { req.carry.key = 'taken'; return req; }
    req.dip = pairDip();   // TWO-HANDS AUDIT: the guard, over every composition below
    // TWO-HANDS SPREAD: the first-person pair's arms turned out (across the picture, so with its plane), over every
    // composition below - and eased off after the pair, whatever composition follows it
    if (req.plane && pairSpread > 0) req.spread = pairSpread;
    const idle = idleClip();
    if (pairHeld()) {   // TWO-HANDS AUDIT: the pair in the hands, not the left blade bound - a rig that cannot hang it still holds two
      // MIXED-PAIR (combat/twoHands/mixedArm.js): a blade-and-gun pair's left arm holds ITS weapon's own stance idle, in the
      // mirror - never the right weapon's
      const offType = r ? offStanceTypeOf(r) : null;
      const offIdle = offType != null ? heldClips.clip(r, stanceIdle(r, offType), dt) : null;
      if (attackingNow() && attackHand === 'L') {
        req.full = true;
        if (idle) req.limbs = { R: { clip: idle, side: 'R', mirror: false } };
        req.carry.key = 'dual:L';
      } else if (attackingNow()) {
        const offClip = offIdle ?? idle;
        req.limbs = { L: offClip ? { clip: offClip, side: 'R', mirror: true } : { pose: null, side: 'R', mirror: true } };
        req.carry.key = 'dual:R';
      } else {
        // TWO-HANDS FIELD (Mac: "Both arms swing the same direction"): on the move the left arm is the right's mirror
        // HALF A STRIDE ON (strideOpposite) - the arms swing against each other as the clip's own two do, each blade
        // still carried as the right carries its own. The frame's own right arm, mirrored, swung both arms together
        const stride = offIdle ? null : strideOpposite();
        const offClip = offIdle ?? stride;
        req.limbs = { L: offClip ? { clip: offClip, side: 'R', mirror: true } : { pose: null, side: 'R', mirror: true } };
        req.carry.key = offIdle ? 'dual:mixed' : stride ? 'dual:stride' : 'dual';
      }
      return req;
    }
    if (handsMode === 'fists' && attackingNow() && attackHand && attackType) {
      const side = clipStrikeSide(rigKey, r, attackType);
      if (side && side !== attackHand) {
        req.full = true;
        if (idle) req.limbs = { [side]: { clip: idle, side, mirror: false } };
        req.carry.key = `fists:${attackHand}`;
      }
    }
    // SHIELD-BASH: the shield throws the blow - the weapon arm (or the right fist) holds the stance's guard, as the
    // idle has it, while the left drives the shield out (shieldBash, the `hold` slot)
    // BASH-EXIT (Mac: "after the shield bash the one-hander in the right hand twitches"): and through the return to the
    // stance - that blend starts from the fists' clip, whose right arm is a fist's thrust; the stance's arm held over it
    if (modGroupEnabled('animations') && ((blowBash && attackingNow()) || bashExit > 0) && idle) { req.limbs = { R: { clip: idle, side: 'R', mirror: false } }; req.carry.key = 'bash'; }
    return req;
  }
  /**
   * TWO-HANDS AUDIT: THE PAIR'S GUARD (Mac: "When attacking with a weapon, the other weapon in hand should lower
   * slightly") - the sprite lane's law on the body: while one hand of a pair strikes, the OTHER arm is lowered, its weight
   * eased in fast and out slower (handsLaw.js guardStep: GUARD.IN_TAU, GUARD.OUT_TAU), one weight a hand, stepped once a
   * frame. Stepped whatever the composition, so an arm lowered as its pair is put away rises on the same law.
   */
  function stepPairGuard(dt) {
    for (const h of /** @type {const} */ (['L', 'R'])) {
      pairGuard[h] = guardStep(pairGuard[h], pairHeld() && attackingNow() && !!attackHand && attackHand !== h, dt);
      if (pairGuard[h] < 1e-3) pairGuard[h] = 0;
    }
  }
  /**
   * TWO-HANDS SPREAD (Mac: "For the morrowind first person, when duel wielding can we spread out the arms a bit more
   * sense it can make the weapons overlap"): the angle the pair's arms are turned out (mirrorRig.js's `spread`), stepped
   * once a frame in either view (pairSpreadStep), so a view switch finds it where it stands (A VIEW SWITCH CARRIES
   * NOTHING) - its blades measured the first frame a pair is held and again only when one is bound anew (spreadMeasure,
   * pairBladeMeasure: a body that never holds a pair never pays). The first person lays it; third person's body holds its
   * arms at its own sides.
   */
  function stepPairSpread(dt) {
    if (pairHeld()) spreadMemo = pairBladeMeasure(built, spreadMemo, spreadMeasure);
    pairSpread = pairSpreadStep(pairSpread, pairHeld() ? spreadMemo?.angle ?? 0 : 0, dt);
  }
  /** TWO-HANDS AUDIT: the angle each arm is lowered at its shoulder this frame (mirrorRig.js's `dip`), or null. */
  const pairDip = () => {
    if (!(pairGuard.L > 0 || pairGuard.R > 0)) return null;
    const d = guardDipNow();
    return { L: pairGuard.L * (d?.L ?? 0), R: pairGuard.R * (d?.R ?? 0) };
  };
  /**
   * TWO-HANDS AUDIT 2: THE GUARD'S ANGLES, MEASURED ONCE PER BOUND BLADE (guardMeasure, pairBladeMeasure). Asked the
   * first time a pair guards and again only when a blade is bound anew (the pieces are the memo's key): every build used
   * to measure it, an NPC's and a peer's too, which never hold a pair (the mirror's whole plan read for two numbers).
   */
  function guardDipNow() {
    guardDipMemo = pairBladeMeasure(built, guardDipMemo, guardMeasure);
    return guardDipMemo?.dip ?? null;
  }
  /** TWO-HANDS AUDIT: THE PORTRAIT'S PAIR (figure()) - a pair carried is a pair shown: the left arm the drawn stance's
   *  right in the mirror, as the world holds a pair at rest (mirrorFor's 'dual'); still - no carry, a portrait has no last
   *  frame. Null with one hand. The portrait posed without it showed one arm up and the left blade by whatever the last
   *  world frame of the body had flagged. */
  const portraitMirror = () => (handsMode === 'dual' ? { limbs: { L: { pose: null, side: 'R', mirror: true } } } : null);
  /** The run's pump, stepped once a frame: its weight (up as a run starts, away as it ends, at once for a punch - the
   *  sprite lane's law) and its stride's phase - FOLLOWING the rig's own when it hands one (setRunHands' `phase`: the head
   *  bob's clock, so the hands stroke with the steps the camera bobs on; TWO-HANDS AUDIT 2: never jumping when the bob's
   *  clock does - handsLaw.js runPhaseFollow, the sprite lane's law too), else walked by the speed. First person alone:
   *  the body's own run group swings its arms. */
  function stepRunPump(dt) {
    const fresh = !(runPump.w > 0);   // nothing of the pump drawn: the bob's phase at once
    runPump.w = runWeightStep(runPump.w, runPump.wanted && viewMode === 'first', attackingNow(), dt);
    if (!runPump.wanted && runPump.w < 1e-3) runPump.w = 0;
    if (runPump.wanted || runPump.w > 0) runPump.phase = runPhaseFollow(runPump.phase, runPump.given, runPump.speed, dt, fresh);
  }
  /**
   * THE RUNNING HANDS, the first-person arms' (handsLaw.js RUN_3D): each hand at its stroke's place on the arms' own
   * picture - a line from the rig's eye (the camera node, as firstClimb takes it) through its share of the frame, the
   * point `d` metres out along it - reached by the climb's solver (combat/climbRig.js) with the fist clenched, the palm
   * turned in and the elbow out and back. Every line and way is laid in the arm LENS's frame (TWO-HANDS AUDIT, as
   * climbRequestToFirstPerson lays the climb's): pitched with the look where the arms follow the law (follow-camera
   * off), so the stroke stands where it does on the picture whichever way the player looks - laid on the unpitched
   * frame, a look half a radian down lifted the hands 0.4 rad up the picture. At the pump's own weight: it is solved
   * UNDER the climb's request (poseAssembly's `run`), which takes the hands on from wherever the run put them. Null
   * while the pump has no weight.
   */
  function firstRun(cam) {
    runPump.targets = null;
    // FORK-FP-RUN: the procedural fist pump is only for empty hands. When a
    // weapon is held, its native first-person run clip owns the wrist and
    // fingers; overlaying screen-space hand targets distorts the grip.
    if (weaponShown && !spellStance()) return null;
    if (!(runPump.w > 0) || !cam || !built.arm.mats) return null;
    const node = built.arm.mats.get(built.cameraRef);
    if (!node) return null;
    const eye = [node.t[0] + fpOffset[0], node.t[1] + fpOffset[1], node.t[2] + fpOffset[2]];
    const tanV = Math.tan(FP_FIELD_OF_VIEW / 2);
    const aspect = lastFrame && lastFrame.rect && lastFrame.rect.h > 0 ? lastFrame.rect.w / lastFrame.rect.h : 16 / 9;
    const lensPitch = followCam ? 0 : (cam.pitch || 0);
    const cl = Math.cos(lensPitch), sl = Math.sin(lensPitch);
    // across, ahead and up on the lens (its right [1,0,0], its forward [0,cl,sl], its up [0,-sl,cl]) in the rig's space
    const lens = (x, y, z) => [x, y * cl - z * sl, y * sl + z * cl];
    const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    const hand = (side) => {
      const p = pumpTarget3D(runPump.phase, side);
      const out = side === 'R' ? 1 : -1;
      const dir = unit(lens(out * p.x * tanV * aspect, 1, p.y * tanV));
      const k = p.d * MW_UNITS_PER_METER;
      return {
        at: [eye[0] + dir[0] * k, eye[1] + dir[1] * k, eye[2] + dir[2] * k],
        fingers: unit(lens(-out * 0.25, 0.9, 0.35)), palm: lens(-out, 0, 0), pole: unit(lens(out * 0.5, -0.6, -0.6)),
        curl: RUN_3D.CURL, w: 1,
      };
    };
    const hands = { L: hand('L'), R: hand('R') };
    runPump.targets = { eye, L: hands.L.at, R: hands.R.at };   // what the hands were asked to reach, for the card and the pins
    return { w: runPump.w, hands };
  }
  function torchVisible() {
    if (!torchLit || !built || !built.ok) return false;
    // AUDIT MW-TORCH F2: a light that resolved to NOTHING on this rig
    // (no LIGH record, its mesh not attached, no Shield Bone) is not in
    // the carried-left slot - the reference conditions "torch" on a
    // Light actually instanced there. Per rig: the arm and the body
    // resolve independently.
    const r = rig();
    if (!r || !r.torch) return false;
    return carriedLeftVisible(animWeaponType(built.mwType, sheathed, spellReady));
  }
  /** HT-WAIST: the lantern at the waist shows while it is lit and bound on the body - and NOT by the carried-left
   *  rule: it is in no hand, so no two-handed operation puts it away. */
  function hipVisible() {
    return hipLit && !!(thirdBuilt && thirdBuilt.ok && thirdBuilt.hipLight);
  }
  /** MW-D51: the "torch" slot's refresh, the reference's own lines
   *  (character.cpp, update(): a Light in Slot_CarriedLeft and the
   *  carried-left visible -> play "torch" at Priority_Torch on
   *  BlendMask_LeftArm, start to stop, looping; else disable it). The
   *  group lives in base_anim.kf (mwAnim.js's LOOPING_ANIMATIONS names
   *  it) - a rig whose sources lack it is asked once and holds the
   *  torch in the idle's own left hand. */
  /** MAC-Q: an effect hides with the part it was authored on - the torch's
   *  flame with the torch (MW-D51's carried-left rule), a weapon's with
   *  the weapon. Anything else is always drawn. */
  function effectHidden(eff) {
    if (eff.slot === 'torch') return !torchVisible();
    // TWO-HANDS AUDIT 2: a blade's effect hides where its blade does (the ranges' rule, update()): the stone takes the hands
    // in either view, a sheet the first person's - its effect drew on in the air where the hidden blade would hang
    const bladeAway = climbHands || (viewMode === 'first' && !!held);
    if (eff.slot === 'offweapon') return !offShown(rig()) || bladeAway;   // TWO-HANDS
    if (eff.slot === HIP_LIGHT_SLOT) return !hipVisible();   // HT-WAIST
    if (eff.slot === 'weapon') return !weaponInHand() || bladeAway;
    return false;
  }
  /** MW-CAST1: THE HANDS CAST EMPTY. OpenMW shows no weapon for the Spell stance - showWeapons is false while the
   *  weapon type is Spell (character.cpp: the equip of a spell never attaches one; Morrowind-Rules.md [C] "equip
   *  attach") - so a readied spell, and a cast still in the hands, put the weapon out of them on both rigs. */
  const spellStance = () => spellReady || upper === UPPER_BODY.Casting;
  const weaponInHand = () => weaponShown && (!spellStance() || spellHand);   // SPELL-HAND: the weapon stays in its hand beside the spell's
  function refreshTorch(force = false) {
    if (!torchVisible()) { torchState = null; torchSource = null; torchGroup = null; return; }
    if (!force && torchState && torchState.playing) return;
    const r = rig();
    if (!force && torchMissRig === r) return;
    const pick = r ? pickAnimSource(r.sources, TORCH_GROUP, resetClip, { loopFallback: true }) : null;
    if (!pick) {
      torchState = null; torchSource = null; torchGroup = null; torchMissRig = r;
      const say = `torch: no source gives "${TORCH_GROUP}" a start and a stop key - the light hangs in the idle's left hand`;
      if (!notes.includes(say)) notes.push(say);
      return;
    }
    torchMissRig = null;
    torchGroup = TORCH_GROUP; torchState = pick.state; torchSource = pick.source;
  }

  function resetMovement() {
    movementState = null; movementGroup = null; movementSource = null; movementBase = null; movementClipPreference = null;
    movementStance = null;
  }

  /** SHIELD-GUARD: the fists drawn behind a shield (shieldGuardStance's stance), nothing else in the hand - either view. */
  const shieldGuardNow = () => modGroupEnabled('animations') && !sheathed && !spellStance() && !climbHands && !held && !!built?.ok
    && animWeaponType(built.mwType, sheathed, spellReady) === MW_WEAPON_TYPE.HandToHand && carriesShield(rig()) && !torchVisible();
  /** SHIELD-GUARD / SHIELD-BASH: a blow that bashes (attack()'s blowBash - the fists' thrust behind a shield, whose
   *  release drives the LEFT fist out in both clips, and a one-hander's thrust in turn with its own) as a bash from
   *  where the guard holds the shield (combat/shieldGuard.js); poseAssembly's `hold` slot, or null. */
  const shieldBash = () => (modGroupEnabled('animations') && blowBash && actionState && attackingNow() && !climbHands && !held
    // (the shield comes home over the recovery - BLOW-FLOW - home by its follow-through's end or the window's, not in a frame)
    ? shieldBashHold(UPPER_BODY_NAME[upper], upper === UPPER_BODY.AttackEnd && blowPlan?.lead ? Math.min(1, Math.max(recoverHeld / holdFor(attackType, blowPlan?.fists), clipCompletion(actionState))) : clipCompletion(actionState), viewMode) : null);
  /** LEFT-ARM: who holds the left arm this frame (combat/leftArmLayer.js leftArmModeOf). */
  const leftArmMode = () => leftArmModeOf({ view: viewMode, type: animWeaponType(built?.mwType, sheathed, spellReady), shield: carriesShield(rig()),
    dual: handsMode === 'dual', free: !!built?.ok && !sheathed && !spellStance() && !climbHands && !held && !torchVisible() });

  /** resetCurrentJumpState (character.cpp:350-354). */
  function resetJump() {
    jumpState = null; jumpGroup = null; jumpSource = null; jumpStance = null;
    jumpKind = null;
  }

  /** The velocity the clip itself travels at, so the played speed can
   *  scale to the actor's real speed (character.cpp:743-752): the
   *  accum root's horizontal displacement over the clip, falling back
   *  to the reference's own constants when a clip carries none. */
  let movementAnimSpeed = MOVEMENT_FALLBACK_SPEED.walk;

  /**
   * MW-D26: REFRESHMOVEMENTANIMS + the movestate selection, per frame
   * (character.cpp:639-759, :2297-2330). The state derives from the
   * frame's movement INPUT (the reference's movement-settings vector)
   * carried on the camera dep; the group composes the weapon's short
   * suffix through the same one ladder the idle rides, plus movement's
   * own run->walk swap; a same-group refresh resumes from where it was
   * (:711-713); and a group nothing serves RESETS the slot rather than
   * substituting a wrong clip (:701-707).
   *
   * TURNING (character.cpp:2321-2329, 2355-2366): third person only,
   * never sneaking; the state holds 0.05s past the last rotation so
   * per-frame mouse deltas do not flicker it. The reference's
   * isTurning() reads the movement-settings rotation channel; this
   * port's yaw is mouse-driven per frame, so the hold IS the port of
   * the threshold, stated rather than smuggled.
   */
  /**
   * MW-D39: REFRESHJUMPANIMS (character.cpp:494-532), fed by the
   * frame's derived JumpState (jumpAnimState above the fold in
   * mwFirstPerson.js - update()'s :2195-2296, animation half).
   *
   * The reference's laws, kept in its own order:
   *   - the early-out is `jump == mJumpState` unless forced (:496);
   *     the force here is the weapon-stance transition, MW-D29's law
   *     carried over from movement - a sword drawn mid-air recomposes
   *     jump -> jump1h THAT frame;
   *   - None resets the jump slot AND the idle (:499-505 - the idle
   *     replays from its start when a jump ends over it);
   *   - the group is "jump" + the weapon short suffix through
   *     fallbackShortWeaponGroup's ladder (:508-513), which
   *     composeStanceGroup already IS (MW-D26's one-home law); a name
   *     nothing serves resets both, exactly as None does (:515-520);
   *   - startAtLoop (:522): a forced re-pick in the SAME state starts
   *     at "loop start" (resetClip carries Animation::reset's own
   *     ": start" fallback for it, :986-991), so a mid-air stance
   *     change does not replay the takeoff;
   *   - InAir plays start -> stop with unbounded loops and NO
   *     loopfallback (:528-529 - a group with real loop keys loops
   *     forever, one without plays once and HOLDS its last pose, which
   *     is the reference's autodisable=false falling pose);
   *   - Landing plays ONCE from "loop stop" to "stop" (:531). A group
   *     with no "jump: loop stop" key fails the pick - which is
   *     Animation::reset:992 returning false and the reference's play
   *     silently doing nothing: no landing animation is the correct
   *     outcome for data that carries none.
   *
   * Returns the frame's inJump, which gates the movestate ladder
   * (character.cpp:2296 - it runs only inside `if (!mInJump)`).
   */
  function refreshJump(mv) {
    if (!built || !built.ok || dead) return false;   // MWNPC4: nor its jump
    const derived = jumpAnimState({
      grounded: mv ? mv.grounded !== false : true,
      swimming: !!(mv && mv.swimming),
      levitating: !!(mv && mv.levitating),
      jumpQueued: !!(mv && mv.jumping),
      priorInAir: jumpKind === 'inair',
      jumpPlaying: !!(jumpState && jumpState.playing),
    });
    const stance = stanceOf();   // MWNPC9
    const force = !!jumpState && jumpStance !== stance;
    if (!force && derived.jump === jumpKind) return derived.inJump;   // :496
    if (!derived.jump) {
      if (jumpState) { resetJump(); resetIdle(); }   // :499-505
      else resetJump();
      return derived.inJump;
    }
    const composed = composeStanceGroup('jump', stance, hasGroup);   // :508-513
    if (!composed.group) {
      if (jumpState) { resetJump(); resetIdle(); }   // :515-520
      else resetJump();
      return derived.inJump;
    }
    const startAtLoop = derived.jump === jumpKind;   // :522
    const pick = derived.jump === 'inair'
      ? pickAnimSource(rig().sources, composed.group, resetClip,
        { start: startAtLoop ? 'loop start' : 'start', stop: 'stop', loopCount: Infinity })
      : pickAnimSource(rig().sources, composed.group, resetClip,
        { start: 'loop stop', stop: 'stop', loopCount: 0 });
    if (!pick) {
      // The Landing arm lands here on loop-key-less data; the InAir arm
      // on a group hasGroup approved whose keys resetClip refuses.
      // Either way the reference's outcome is a jump slot with nothing
      // playing (:515-520 / Animation::reset:992).
      if (jumpState) { resetJump(); resetIdle(); }
      else resetJump();
      return derived.inJump;
    }
    jumpState = pick.state;
    jumpSource = pick.source;
    jumpGroup = composed.group;
    jumpStance = stance;
    jumpKind = derived.jump;
    return derived.inJump;
  }

  function refreshMovement(cam, dt, inJump = false) {
    if (!built || !built.ok || dead) return;   // MWNPC4: nor its movement
    const yaw = cam ? (cam.yaw || 0) : 0;
    let yawRate = 0;
    if (lastYaw != null && dt > 0) {
      // ONCRASH1: one step, not a loop. A PEER's rig reads this camera
      // (net/peer/peerBodies.js peerCamera), so `yaw` is the wire's there.
      const d = wrapAngle(yaw - lastYaw);
      yawRate = d / dt;
      turnDir = turnGate.step(d, dt, modSetting('morrowind-animation', 'MotionDoctrine') !== 0);   // TURN-GATE (combat/idleSettle.js): a stop's twitch is no turn
    }
    lastYaw = yaw;
    const mv = (cam && cam.move) || null;
    // MW-D39: the movestate ladder runs only inside `if (!mInJump)`
    // (character.cpp:2296) - airborne, the movement slot EMPTIES and
    // the jump slot beneath it is what shows. The null flows into the
    // existing empty-movement branch, which already carries the
    // reset-both law (:646-651).
    const base = inJump || built.creature?.glides ? null : movementAnimState({
      forward: mv ? mv.forward : 0,
      strafe: mv ? mv.strafe : 0,
      running: !!(mv && mv.running),
      sneaking,
      turning: turnDir,
      thirdPerson: viewMode === 'third' && !nonBiped(),   // MWNPC9: turning animations are a biped's (character.cpp:2178)
    });
    const keepMove = moveGrace.step(!base, dt, modSetting('morrowind-animation', 'MotionDoctrine') !== 0);   // MOVE-GRACE (combat/idleSettle.js)
    if (!base) {
      // MW-D29: the frame the movement EMPTIES while one was playing,
      // the idle resets with it (character.cpp:646-651) - so it replays
      // from its start with freshly rolled loop dice (:824, :811)
      // instead of resuming mid-clip on a stale counter.
      if (movementState && !keepMove) { resetMovement(); resetIdle(modSetting('morrowind-animation', 'MotionDoctrine') !== 0); }   // IDLE-SETTLE (combat/idleSettle.js)
      return;
    }
    const isTurn = base.startsWith('turn');
    // MW-D29: the STANCE is part of the early-out key. The reference
    // forces refreshMovementAnims on every weapon-type transition
    // (forcestateupdate at character.cpp:1361/:1372/:1431 flows into
    // refreshCurrentAnims -> refreshMovementAnims(force)), so drawing a
    // sword mid-walk re-composes walkforward -> walkforward1h THAT
    // frame - the port's old gate keyed on the movestate name alone and
    // kept the bare-handed walk playing with the sword out.
    const stance = stanceOf();   // MWNPC9: a non-biped's bare walk
    const isWalkingGroup = isWalkAnimationGroup(base);
    const isRunningGroup = isRunAnimationGroup(base);
    const actorOptions = {
      player: playerAppearance,
      ownHeads: !!lastBuildOpts?.ownHeads,
      female: !!lastBuildOpts?.female,
    };
    const movementPreference = built.creature ? null : isWalkingGroup ? walkVariantForActor({
      ...actorOptions,
      playerChoice: modSetting('morrowind-animation', 'PlayerWalkSource') ?? 0,
      npcMaleChoice: modSetting('morrowind-animation', 'NpcMaleWalk') ?? 0,
      npcFemaleChoice: modSetting('morrowind-animation', 'NpcFemaleWalk') ?? 0,
    }) : isRunningGroup ? runVariantForActor({
      ...actorOptions,
      playerChoice: modSetting('morrowind-animation', 'PlayerRunSource') ?? 0,
      npcMaleChoice: 0,
      npcFemaleChoice: modSetting('morrowind-animation', 'NpcFemaleRun') ?? 0,
    }) : null;
    const preferenceKey = isWalkingGroup ? `walk:${movementPreference}`
      : isRunningGroup ? `run:${movementPreference}` : null;
    const preferenceChanged = movementClipPreference !== preferenceKey;
    const fresh = preferenceChanged || !(movementState && movementState.playing
      && movementBase === base && movementStance === stance);
    if (fresh) movementClipPreference = preferenceKey;
    if (fresh) {
      const movementSources = rig().sources.filter((source) => {
        if (isWalkingGroup) return isWalkVariantEnabled(source, movementPreference ?? 'vanilla');
        if (isRunningGroup) return isRunVariantEnabled(source, movementPreference ?? 'vanilla');
        return !source?.walkOnly && !source?.runOnly;
      });
      const composed = guardMovementGroup(base, stance, (group) => anySourceHasGroup(movementSources, group),
        viewMode === 'third' && modSetting('morrowind-animation', 'MotionDoctrine') !== 0);
      if (!composed.group) {
        if (movementState) { resetMovement(); resetIdle(); }   // :701-707 resets BOTH
        movementBase = base; movementStance = stance;
        return;
      }
      if (!(movementState && movementState.playing && movementGroup === composed.group && !preferenceChanged)) {
        const startPoint = movementGroup === composed.group ? clipCompletion(movementState) : 0;
        const pick = pickAnimSource(movementSources, composed.group, resetClip,
          { loopFallback: true, loopCount: Infinity, startPoint });
        // Record the actual gameplay resolver result, not just successful
        // replacement-pack loads. This distinguishes a selected archive clip
        // from a replacement candidate that was discovered but rejected.
        const diagnosticRig = rig()?.skeletonPath ?? (viewMode === 'third' ? TP_BASE_MODEL : FP_BASE_MODEL);
        const diagnosticActor = playerAppearance ? 'player'
          : lastBuildOpts?.ownHeads ? 'peer-player'
            : lastBuildOpts?.female ? 'female-npc' : 'male-or-unknown-npc';
        if (!pick) {
          logAnimationDiagnostic(
            `movement-selection-v1|${diagnosticRig}|${diagnosticActor}|${composed.group}|no-compatible-source`,
            {
              family: 'movement-source-selection',
              rig: diagnosticRig,
              actor: diagnosticActor,
              group: composed.group,
              preference: movementPreference ?? 'vanilla',
              candidateCount: movementSources.length,
              selected: false,
              fallback: 'no-compatible-source',
            },
          );
          resetMovement();
          notes.push(`movement: no source gives "${composed.group}" a start and a stop key`);
          movementBase = base; movementStance = stance;   // AUDIT MWBODY A14: remembered, or the note is pushed again every frame
          return;
        }
        logAnimationDiagnostic(
          `movement-selection-v1|${diagnosticRig}|${diagnosticActor}|${composed.group}|${pick.source?.name ?? 'unknown-source'}`,
          {
            family: 'movement-source-selection',
            rig: diagnosticRig,
            actor: diagnosticActor,
            group: composed.group,
            preference: movementPreference ?? 'vanilla',
            candidateCount: movementSources.length,
            file: pick.source?.name ?? null,
            sourcePack: pick.source?.walkVariant ?? pick.source?.variant ?? 'archive-or-unlabelled',
            animationFamily: pick.source?.animationFamily ?? pick.source?.family ?? 'archive-or-unlabelled',
            selected: true,
          },
        );
        movementGroup = composed.group;
        movementState = pick.state;
        movementSource = pick.source;
        if (pick.source?.walkOnly) {
          const diagnosticRig = rig()?.skeletonPath ?? (viewMode === 'third' ? TP_BASE_MODEL : FP_BASE_MODEL);
          logAnimationDiagnostic(`locomotion-selection|${diagnosticRig}|${composed.group}|${pick.source.name}`, {
            family: 'replacement-locomotion-selection',
            rig: diagnosticRig,
            group: composed.group,
            file: pick.source.name,
            selected: true,
          });
          console.info('[Morrowind animations] playing replacement locomotion group:', composed.group, 'from', pick.source.name);
        }
      }
      movementBase = base; movementStance = stance;
      // MW-D29: the clip speed refreshes on EVERY state change, not only
      // a re-pick - the reference assigns mMovementAnimSpeed whenever
      // refreshMovementAnims runs (character.cpp:743-752), and the
      // fallback constant reads the FRESH state's run/sneak, which is
      // exactly the run->walk-swap case where the clip stays put and
      // the state does not. That half stands.
      //
      // PX29 - REVERTED AT MAC'S DIRECTION, and recorded as the
      // DECLARED DIVERGENCE it is. MW-D29 also changed WHICH source
      // answers for the velocity: from the one source that won the
      // group pick to getVelocity's multi-source walk
      // (animation.cpp:1267-1338). In first person that is invisible -
      // the .1st clips carry no accumulation-root movement, every
      // source answers 0, and the fallback constants decide. In THIRD
      // person the body's clips carry real movement, so the walk can
      // answer with a DIFFERENT source's velocity than the clip
      // actually playing, and the divisor changes under a sprint that
      // did not change: Mac watched the third-person sprint alter and
      // asked for it back. The picked source's own velocity is the
      // number that matches the clip on screen, which is the property
      // that matters more here than the citation. If a future 1:1
      // sweep wants the multi-source walk again it must come with
      // Mac's eye on the sprint, not a line number.
      const vel = movementSource ? sourceVelocityOf(movementSource, movementGroup) : 0;
      movementAnimSpeed = vel > 1 ? vel
        : sneaking ? MOVEMENT_FALLBACK_SPEED.sneak
          : (mv && mv.running) ? MOVEMENT_FALLBACK_SPEED.run : MOVEMENT_FALLBACK_SPEED.walk;
    }
    // The rate follows the LIVE speed every frame (character.cpp:2392-2408),
    // AFTER the pick so a fresh clip's own velocity is what divides: a
    // turn plays at min(1.5, |rot|/dt/pi); everything else at actual
    // speed / clip speed, capped at 10 - the port's meters crossing to
    // MW units through the one bridge, because the clip's velocity is
    // in MW units.
    movementRate = isTurn
      ? turnAnimSpeed(yawRate)
      : bodyWeight.moveRate(Math.min(MOVEMENT_SPEED_CAP,   // RUN-STRIDE (characters/bodyMotion/stride.js): a run's rate capped, its stride the rest
        ((mv && mv.speed ? mv.speed : 0) * MW_UNITS_PER_METER) / movementAnimSpeed), movementGroup);
  }

  /** Rule 9's long group for the CURRENT stance, and the equip/unequip
   *  and attack sections all live in it. */
  function refreshWeaponGroup() {
    if (!built || !built.ok) { weaponGroup = null; return; }
    const type = animWeaponType(blowType ?? built.mwType, sheathed, spellReady);   // MIXED-PAIR: a blow of the other kind plays its own hand's group
    weaponGroup = composeWeaponGroup(type, hasGroup).group;
  }

  /** ANIMATION::HANDLETEXTKEY's first-person consequences. Rule 47's
   *  group test is `mine` - a key of another group crossed by this
   *  playhead is not this animation's business. */
  function onActionKey(text, time, mine) {
    if (!mine || !weaponGroup) return;
    const action = text.slice(weaponGroup.length + 2);
    // showWeapons(true/false) at the attach/detach keys - the
    // listener's own branches (CharacterController::handleTextKey,
    // character.cpp:1074-1087), gated there on Equipping/Unequipping
    // exactly as the machine is here.
    if (action === EQUIP_KEYS.attach && upper === UPPER_BODY.Equipping) weaponShown = true;
    else if (action === UNEQUIP_KEYS.detach && upper === UPPER_BODY.Unequipping) {
      weaponShown = false;
      hideWeaponAtUnequipEnd = false;
      hideWeaponAtUnequipEndReason = null;
      logAnimationDiagnostic(`fp-unequip-detach|${Date.now()}|${weaponGroup}|${actionSource?.name ?? 'unknown'}`, {
        family: 'first-person-weapon-sheathing-v1',
        event: 'weapon-hidden-at-detach-key',
        weaponGroup,
        animationSource: actionSource?.name ?? null,
        keyTime: time,
      });
    }
    // RULE 24's ranged actions (character.cpp:1153-1165). Two keys
    // attach and one releases, and "shoot follow attach" is the second
    // attach - the round that goes on the string during the
    // follow-through, which is why a bow looks loaded again before the
    // animation has finished.
    else if (action === 'shoot attach' || action === 'shoot follow attach') arrowShown = true;
    // MW-D42 (Mac: the arrow damages ON CLICK instead of following the
    // bow animation): the release is now SIGNALLED, not just drawn.
    // Rule 24's note at Morrowind-Rules.md:246-255 kept every gameplay
    // key with Daggerfall's machine so two clocks could not disagree
    // about when a blow lands, and it was right that they must not -
    // but it settled the disagreement by making the ARM follow nothing.
    // The shot left on frame 4 of the classic clock while the arm was
    // still drawing. One clock still decides, and it is still
    // Daggerfall's machine that owns damage; what changes is WHEN it is
    // allowed to say so for a bow the arm is animating.
    else if (action === 'shoot release') { arrowShown = false; shootReleased = true; }
    // MW-CAST1: THE SPELL LEAVES HERE - "<type> release" in the spellcast group, where OpenMW casts it
    // (character.cpp handleTextKey: `groupname == "spellcast" && action == mAttackType + " release"`). Signalled, as
    // MW-D42 signals the bow's; Daggerfall's engine still resolves the spell (fpsSpellCasting holds its release for it).
    else if (upper === UPPER_BODY.Casting && attackType && action === `${attackType} release`) {
      castReleased = true;
      // MW-SHOT-PACE: and the hands come down with the classic ones (castSpell's `endIn`), as a blow's follow-through
      // ends with the machine's (beginFollow) - the record's tail held the hands up after the spell had gone
      if (castPlan && actionState) castRate = blowRate(actionState.stopTime - time, castPlan.endAt - castPlan.clock);
    }
  }

  /** PREPAREHIT's strength half (character.cpp:1250-1259), which is the
   *  ONLY thing that decides which of small/medium/large follow keys the
   *  blow ends on and how much of the release it skips. */
  function windUpStrength() {
    if (!actionState) return 1;
    const f = calculateWindUp(actionState.time, keyTime(`${attackType} min attack`),
      keyTime(`${attackType} max attack`));
    // The sentinel is NOT zero: a group with no wind-up window gets a
    // random 0.1..1.0 blow, which is how creature attacks with no
    // min/max keys still vary.
    return f === -1 ? Math.min(1, 0.1 + Math.random()) : f;
  }

  /** UpperBodyState::AttackWindUp -> AttackRelease (:1725-1790). */
  function beginRelease() {
    attackStrength = windUpStrength();
    upper = UPPER_BODY.AttackRelease;
    const k = attackKeys(attackType, attackStrength, { reversed: attackReversed });
    const startPoint = releaseSkip(rig().keys, weaponGroup, attackType, attackStrength);
    if (!playAction(k.release.start, k.release.stop, startPoint, k.reversed)) beginFollow();
    // MW-PACE1: the release ENDS on the blow - "<type> hit" - so it is fitted to the machine's hit, from where the
    // arm is now: a wind-up that ran a frame long is made up here, not carried into the damage.
    else if (blowPlan && !blowPlan.lead) blowPlan.rate = blowRate(actionState.stopTime - actionState.time, blowPlan.hitAt - blowPlan.clock);   // MW-PACE2: the player's keeps its one speed
    else if (blowPlan) blowPlan.rate = blowPlan.relRate;   // MW-PACE3: the player's release snaps (combat/blowFlow.js PACE)
  }

  /** AttackRelease -> AttackEnd (:1793-1812): the follow-through, whose
   *  key names carry the strength word for a melee blow and do not for a
   *  shot. */
  function beginFollow() {
    upper = UPPER_BODY.AttackEnd;
    const k = attackKeys(attackType, attackStrength, { reversed: attackReversed });
    recoverHeld = 0;   // BLOW-FLOW: the window after this blow is counted from its follow-through's end
    blowHit = true;   // MW-PACE2: the release is done - the arm's blow has landed (takeBlowHit)
    if (!playAction(k.follow.start, k.follow.stop, 0, k.reversed)) endAttack();
    // MW-PACE1: and the follow-through ends where the machine's blow does, so the next blow finds the arm ready.
    else if (blowPlan && !blowPlan.lead) blowPlan.rate = blowRate(actionState.stopTime - actionState.time, blowPlan.seconds - blowPlan.clock);
    // MW-PACE3: the player's recovers with inertia (combat/blowFlow.js recoverRate) - SERIES-FLOW: a series still going
    // spreads its follow-through over the time the machine still takes, so the next blow takes a moving arm
    else if (blowPlan) {
      blowPlan.seriesBase = driftRate(actionState.stopTime - actionState.startTime, blowPlan.seconds - blowPlan.clock, recoverRate(blowPlan, 0, false));
      blowPlan.rate = recoverRate(blowPlan, 0, seriesWanted);
    }
  }

  /** AttackEnd -> WeaponEquipped (:1821-1856). */
  function endAttack() {
    actionState = null;
    actionSource = null;
    reloadCrossbow();
    upper = UPPER_BODY.WeaponEquipped;
    attackType = null;
    attackHand = null;   // TWO-HANDS
    blowPlan = null;
    // SHIELD-BASH: the weapon's own group again; BASH-EXIT: the stance's right arm held through the return (mirrorFor),
    // its idle carried on rather than restarted under it
    if (blowBash) { blowBash = false; bashExit = BLOW_FLOW.exit; resetIdleOnAttackEnd = false; refreshWeaponGroup(); }
    if (blowType != null) { blowType = null; refreshWeaponGroup(); }   // MIXED-PAIR: the arm's own group again
    if (resetIdleOnAttackEnd) { resetIdleOnAttackEnd = false; resetIdle(); }
  }
  /** MIXED-PAIR: and a blow cut short by something else - a sheathe, a weapon swapped in the hand, a death - hands the arm
   *  its own group back as its end does, so the stance that follows is never the struck hand's. */
  function dropBlowType() { if (blowType != null) { blowType = null; refreshWeaponGroup(); } }

  /**
   * MWNPC9: A NON-BIPED CREATURE'S BLOW (character.cpp:1355-1363 and :1529-1532): "Randomize attacks for non-bipedal
   * creatures" - one of its attack groups by the roll (chooseRandomAttackAnimation: "attack" + chooseRandomGroup), played
   * "start" to "stop" in ONE section, its blow landing on the group's "hit" key (on its start, when it has none -
   * handleTextKey). The section stands as the follow-through (AttackEnd), so the machine's next blow cuts it as it cuts
   * a person's, and stepUpper's endAttack frees the claws at its stop. Paced to the machine's blow: the playhead reaches
   * "hit" at the hit (MW-PACE1), or - with no hit key - the stop at the blow's end.
   */
  function creatureAttack(roll, blow) {
    if (dead) return null;
    if (upper === UPPER_BODY.AttackEnd) endAttack();
    if (upper !== UPPER_BODY.WeaponEquipped) return null;
    const g = chooseRandomGroup('attack', roll);
    const pick = g ? pickAnimSource(rig().sources, g, resetClip, { start: 'start', stop: 'stop', loopCount: 0 }) : null;
    if (!pick) return null;
    actionState = pick.state; actionSource = pick.source;
    upper = UPPER_BODY.AttackEnd;
    attackType = g; holdWindUp = false; attackStrength = 1;
    resetIdleOnAttackEnd = true;
    blowPlan = null;
    if (blow && blow.hitAt > 0 && blow.seconds >= blow.hitAt && Number.isFinite(blow.seconds)) {
      const st = actionState;
      const hit = getTextKeyTime(pick.source.keys, `${g}: hit`);
      const rate = hit > st.startTime ? blowRate(hit - st.startTime, blow.hitAt) : blowRate(st.stopTime - st.startTime, blow.seconds);
      blowPlan = { seconds: blow.seconds, hitAt: blow.hitAt, clock: 0, rate };
    }
    refreshIdle();   // a non-biped lets its idle go
    return g;
  }
  let creatureCasts = 0;   // MWNPC9: the roll a non-biped's casts pick their attack by

  /**
   * MW-PACE1: A BLOW'S PACE, said ahead. The machine has begun a strike and `blow` says when its hit lands and when
   * it is done; the wind-up runs at the rate that brings the playhead from "<type> start" through the release to its
   * "<type> hit" by `hitAt`, and each later section is re-fitted from where the arm stands when it begins (beginRelease,
   * beginFollow). Null - the record's pace - for a held wind-up or a schedule that says nothing. MW-SHOT-PACE: a shot
   * too (shotSchedule): its "shoot release" at the classic loose, not a long bow's 1.5 s draw.
   */
  function blowPace(blow, k) {
    // MW-DRAW-PACE: a held draw (Bow Drawback) is fitted to the classic draw alone - its loose is paced at release()
    if (blow?.draw && holdWindUp && actionState && blow.hitAt > 0) return { seconds: blow.seconds, hitAt: blow.hitAt, clock: 0, rate: blowRate(actionState.stopTime - actionState.startTime, blow.hitAt) };
    if (!blow || holdWindUp) return null;
    if (!(blow.hitAt > 0) || !(blow.seconds >= blow.hitAt) || !Number.isFinite(blow.seconds)) return null;
    const span = (a, b) => { const t0 = keyTime(a); const t1 = keyTime(b); return t0 >= 0 && t1 > t0 ? t1 - t0 : 0; };
    const wind = actionState ? actionState.stopTime - actionState.startTime : 0, release = span(k.release.start, k.release.stop);
    const toHit = wind + release;
    if (!(toHit > 0)) return null;
    // MW-PACE3: the player's own blow, led by its arm, plays each section at its own speed (combat/blowFlow.js calmBlowPlan)
    if (blow.lead) return { ...calmBlowPlan(blow, wind, release, animWeaponType(built?.mwType, sheathed, spellReady) === MW_WEAPON_TYPE.HandToHand && !carriesShield(rig())), flow: flowStyle(modSetting('morrowind-animation', 'BlowStyle')) };   // BLOW-STYLE
    return { seconds: blow.seconds, hitAt: blow.hitAt, clock: 0, rate: blowRate(toHit, blow.hitAt) };
  }

  /** character.cpp:1827-1829 - the end of Equipping, AttackEnd or
   *  Casting. The condition is reloadsItself's; see its header for why
   *  Daggerfall can never satisfy it. */
  function reloadCrossbow() {
    if (built && built.ok && built.arrow && reloadsItself(built.mwType)) arrowShown = true;
  }

  /** UPDATEWEAPONSTATE's tail, run once per frame: every transition here
   *  is "the section that was playing has finished". */
  function stepUpper(dt = 0) {
    const playing = !!(actionState && actionState.playing);
    const recovering = upper === UPPER_BODY.AttackEnd && blowPlan?.lead;
    if (recovering) recoverHeld += dt;
    bashExit = Math.max(0, bashExit - dt);   // BASH-EXIT: the return to the stance after a bash (mirrorFor)
    // BLOW-FLOW: a series ended - the recovery gives way to the stance at the window's end, wherever it is (the exit blend)
    if (playing && !(recovering && !seriesWanted && recoverHeld >= holdFor(attackType, blowPlan?.fists))) return;
    switch (upper) {
      case UPPER_BODY.Equipping:
        actionState = null; actionSource = null;
        // MW-D28: attachArrow runs when Equipping OR AttackEnd finishes
        // (character.cpp:1824-1828) - the crossbow comes up LOADED, not
        // empty until the first shot's follow-through.
        reloadCrossbow();
        upper = UPPER_BODY.WeaponEquipped;
        if (resetIdleOnAttackEnd) { resetIdleOnAttackEnd = false; resetIdle(); }
        break;
      case UPPER_BODY.Unequipping:
        // :1857-1859 - THIS is where the weapon type becomes None, and
        // with it the stance drops to the bare "idle" of rule 10's
        // endless loop. If this animation pack has no detach text key,
        // keep the weapon visible until this exact boundary instead of
        // making it vanish at the beginning of the hand's return motion.
        if (hideWeaponAtUnequipEnd) {
          weaponShown = false;
          hideWeaponAtUnequipEnd = false;
          logAnimationDiagnostic(`fp-unequip-end-hide|${weaponGroup}|${actionSource?.name ?? 'unknown'}`, {
            family: 'first-person-weapon-sheathing-v1',
            event: 'weapon-hidden-at-unequip-end',
            weaponGroup,
            animationSource: actionSource?.name ?? null,
            animationStopTime: actionState?.stopTime ?? null,
            fallbackReason: hideWeaponAtUnequipEndReason ?? 'missing unequip detach text key',
          });
        }
        actionState = null; actionSource = null;
        hideWeaponAtUnequipEndReason = null;
        upper = UPPER_BODY.None;
        sheathed = true;
        refreshWeaponGroup();
        refreshIdle(true);
        break;
      case UPPER_BODY.AttackWindUp:
        // THE BOW HOLDS HERE and nothing else does. The reference leaves
        // AttackWindUp when getAttackingOrSpell() goes false - the button
        // came up - so a weapon the player cannot charge leaves it the
        // instant the wind-up section ends, at full strength. Daggerfall's
        // melee swing is exactly that: uncharged, so released at max.
        if (!holdWindUp) beginRelease();
        break;
      case UPPER_BODY.AttackRelease:
        // BLOW-FLOW / MW-PACE3 (Mac: "a frozen last frame instead of the weapon easing back"): every blow plays its
        // follow-through after the hit, braking (beginFollow, recoverRate) - never a still frame at the hit.
        beginFollow();
        break;
      case UPPER_BODY.AttackEnd:
        // the follow-through done (or the window spent, above), the stance takes the arm back - blended (blowBlendSeconds);
        // SERIES-FLOW: while the series goes on, the arm waits for the next blow instead (BLOW_FLOW.wait at most)
        if (recovering && seriesWanted && recoverHeld < BLOW_FLOW.wait && !blowPlan?.fists) break;   // PUNCH-READY: a fist waits for the next punch in its guard, cocked - not frozen in its follow-through
        endAttack();
        break;
      case UPPER_BODY.Casting:
        // MW-D39: the cast's section finished - back to the stance, and
        // the idle replays from its start (the reference's own
        // resetCurrentIdleState on leaving an upper-body action).
        // AUDIT WORLD C2: the stance a sheathed caster came from is None.
        actionState = null;
        actionSource = null;
        upper = sheathed ? UPPER_BODY.None : UPPER_BODY.WeaponEquipped;
        attackType = null;
        if (resetIdleOnAttackEnd) { resetIdleOnAttackEnd = false; resetIdle(); }
        // MW-CAST1: the spell went while the hands still cast - the stance it left drops now, not mid-motion
        if (unreadyAfterCast) { unreadyAfterCast = false; spellReady = false; refreshWeaponGroup(); resetIdle(); resetMovement(); }
        castPlan = null;   // MW-SHOT-PACE
        break;
      default:
        if (actionState) actionState = null;
        break;
    }
  }

  /**
   * MAC-S1 (Mac: "Shields sometimes do not show up in the morrowind
   * paperdoll"): THE COALESCED TABLE AND HAND GO THE MOMENT THE RIG IS
   * FREE, WHICHEVER PATH FREED IT - the one home for the flush, so a
   * third door that takes `busy` cannot forget half of it.
   *
   * PX25 and PX26 F3 each gave their own setter the "a change mid-build
   * is not dropped" law and each wired the flush into build()'s finally
   * alone. But build() is not the only thing that holds `busy`:
   * setWeapon's incremental swap takes it too (it reopens the archives
   * and fetches the weapon's NIFs), and its finally cleared the flag and
   * notified the listeners WITHOUT ever looking at what had queued up
   * behind it. So a worn change that landed while a weapon swap was in
   * flight was stored in pendingWorn and never applied - Home.md's ASYNC
   * NEVER DROPS, the same defect refreshPaperDoll's re-entrancy guard
   * had.
   *
   * A SHIELD is what a player notices, because a shield is the worn
   * piece that travels with a hand: equipping one bumps a held
   * two-hander (systems/equip.js's `a shield bumps a held 2H`,
   * ItemEquipTable.EquipItem), and the pack hands the rig the table and
   * the hand on every action - so "equip a weapon, then equip a shield"
   * is two actions with an archive fetch running between them, and the
   * shield's table is the one that lands in the gap. Outside a window
   * weaponRig's frame tick re-reads the equip table every frame and the
   * loss heals itself unseen; while the inventory is up the frame does
   * not reach that tick (PX25's own note), which is exactly where the
   * paperdoll is being looked at. Hence "sometimes".
   */
  function flushPending() {
    if (pendingBuild) {   // AUDIT MW-TORCH F6: a queued build supersedes what was queued for the rig it replaces
      const o = pendingBuild; pendingBuild = null; pendingWorn = null; pendingWeapon = null; pendingTorch = null; pendingHipLight = null; pendingWerewolf = null; pendingVampire = null; pendingOff = undefined;
      api.build(o);
      return;
    }
    if (pendingWerewolf !== null) { const w = pendingWerewolf; pendingWerewolf = null; api.setWerewolf(w.want, { skin: w.skin }); }   // WEREWOLF1: the form first - the table below waits on its build
    if (pendingVampire !== null) { const v = pendingVampire; pendingVampire = null; api.setVampire(v); }   // PORTRAIT3D: and the curse's face
    if (pendingWorn) { const p = pendingWorn; pendingWorn = null; api.setWorn(p); }
    if (pendingWeapon) { const w = pendingWeapon; pendingWeapon = null; api.setWeapon(w.item, { hasAmmo: w.hasAmmo, ammoCount: w.ammoCount }); }   // AUDIT 68 X7-pendingweapon-drops-ammocount: the quiver's count rides the queue
    if (pendingOff !== undefined) { const o = pendingOff; pendingOff = undefined; api.setOffWeapon(o); }   // TWO-HANDS: the left hand's, after the right's
    if (pendingTorch !== null) { const l = pendingTorch; pendingTorch = null; api.setTorch(l); }   // MW-D51
    if (pendingHipLight !== null) { const l = pendingHipLight; pendingHipLight = null; api.setHipLight(l); }   // HT-WAIST
  }

  const api = {
    attach(r, cam) {
      const next = r || null;
      if (renderer !== next) groundLootOwner = next ? { renderer: next } : null;
      renderer = next;
      camera = cam || null;
    },
    /**
     * Build an editor-owned copy of this actor's current body/head/hair identity.
     * It shares only the renderer and source asset/dependency references; the
     * skeleton, assembled meshes, animation state and render target work are owned
     * by a new rig. Equipment is intentionally omitted so the editor previews nude.
     */
    /**
     * Rebuild the live actor after a global body-asset preference changes.
     * buildFpArm resolves the Better Bodies underwear/nude asset at build time,
     * so a stored preference alone cannot change the already assembled meshes.
     */
    async refreshBodyVariant() {
      if (!lastBuildOpts) return { ok: false, error: 'The live character has not finished building.' };
      return this.build({ ...lastBuildOpts });
    },
    /** Save and rebuild the live player's appearance-only race/face selection. */
    async applyAppearanceIdentity(identity = {}) {
      const saved = setAppearanceIdentity(identity);
      if (!saved) return { ok: false, error: 'Invalid appearance selection.' };
      if (!lastBuildOpts) return { ok: false, error: 'The live character has not finished building.' };
      return this.build({
        ...lastBuildOpts, race: saved.race, faceIndex: saved.faceIndex, beast: null,
        ...(typeof saved.female === 'boolean' ? { female: saved.female } : {}),
        appearanceHeadId: saved.headId, appearanceHairId: saved.hairId, hairColor: saved.hairColor ?? null,
      });
    },
    async getAppearanceChoices({ race = null, female = false, faceIndex = 0 } = {}) {
      const d = await loadRigDataSource();
      const cat = await headCatalogOf(d);
      if (!cat) return { ok: false, error: 'Morrowind data is not loaded.' };
      const raceKey = String(race || lastBuildOpts?.race || 'nord');
      const exists = archiveHas(cat.archives);
      const pools = facePools(cat.parts, raceKey, !!female, { has: exists, own: true });
      const index = Number.isInteger(faceIndex) ? faceIndex : 0;
      const faceMatch = await faceMatchOf({ race: raceKey, female: !!female, faceIndex: index, pools, archives: cat.archives, gen: cat.gen, d });
      const rows = playerBodyRows(cat.parts, raceKey, !!female, { faceIndex: index, faceMatch, has: exists, ownHeads: true });
      return {
        ok: true,
        heads: distinctAppearanceModels(pools.heads, exists),
        hairs: await appearanceHairChoices(cat.archives, appearanceHairPool(cat.parts, female, exists), female),
        selected: {
          headId: rows.find((row) => row.slot === 'head')?.record?.id ?? null,
          hairId: rows.find((row) => row.slot === 'hair')?.record?.id ?? null,
        },
      };
    },
    async createAppearancePreviewRig({ race = null, female = null, faceIndex = null, headId = null, hairId = null, hairColor = null } = {}) {
      if (!lastBuildOpts || !renderer) return { ok: false, error: 'The live character has not finished building.' };
      const previewRig = createFpArm({ playerAppearance: true });
      previewRig.attach(renderer, camera);
      const opts = {
        ...lastBuildOpts,
        // Identity is the editor's draft, never inherited from the currently built actor.
        // Do not let a live transformation/creature/NPC face mask the chosen player race.
        race: String(race || lastBuildOpts.race || 'nord'),
        female: typeof female === 'boolean' ? female : !!lastBuildOpts.female,
        faceIndex: Number.isInteger(faceIndex) ? faceIndex : (lastBuildOpts.faceIndex | 0),
        appearanceHeadId: headId || null,
        appearanceHairId: hairId || null, hairColor,
        beast: null,
        werewolf: false,
        vampire: false,
        creature: null,
        npcFace: null,
        ownHeads: true,
        // The editor preview must render the draft identity, not the saved/live identity.
        // build() normally applies the persisted identity to player-appearance rigs.
        appearanceIdentityDraft: true,
        armor: [],
        weapon: null,
        offWeapon: null,
        hasAmmo: false,
        ammoCount: 0,
        torch: false,
        hipLight: false,
        spellReady: false,
        reachSweep: false,   // LOAD-STALL 2: the editor's figure is the third body alone - no first-person far plane to sweep (MWNPC3's door)
      };
      const builtPreview = await previewRig.build(opts);
      if (!builtPreview?.ok) {
        previewRig.unload();
        return { ok: false, error: builtPreview?.error || builtPreview?.stage || 'Could not build the preview model.' };
      }
      return { ok: true, rig: previewRig, frameInfo: () => renderer?.frameInfo };
    },
    active,
    ready,
    /** MWA3: WHO the standing arm was built for - the identity third
     *  of the last build's opts (race, sex, face), or null before any
     *  build. autoBuildArms (weaponRig.js) compares it against the
     *  entity at every door, because this rig is a module singleton
     *  and `ready()` alone says only that SOME arm stands - an
     *  Argonian save loaded over a human's standing arm kept the
     *  human's body until the pack was toggled off and on. */
    /** STANCE-FIRST (the owner, 2026-10-28: "машет двуручником из одноручной стойки"): IS THE HAND THE GAME ASKED FOR
     *  THE ONE THE ARM HOLDS? The swap is async (its meshes and pictures load) and a rebuild in flight holds it queued,
     *  while the game's weapon changed at once - a blow started in the gap was the new weapon's, thrown from the old
     *  stance. While this is false the arm draws no blow (attack) and leads none (weaponRig's armLed) - the game's blow
     *  is never held for a picture: the client draws, the game decides (LOAD-STALL's MECHANICS-UNTOUCHED). True with no
     *  standing arm, for the wolf (it holds nothing) and for a swap this rig refused (nothing is coming). */
    handSettled() {
      if (!built || !built.ok || built.werewolf || wantKey === null) return true;
      return wantKey === wornKey || built.weaponFailed === wantKey;
    },
    builtFor() { return built && built.ok && lastBuildOpts ? { race: lastBuildOpts.race ?? null, female: !!lastBuildOpts.female, faceIndex: lastBuildOpts.faceIndex | 0, werewolf: !!lastBuildOpts.werewolf, vampire: !!lastBuildOpts.vampire } : null; },   // WEREWOLF1: and the form; PORTRAIT3D: and the curse's face   // AUDIT MW-TORCH: null when nothing stands - an unloaded or refused rig was built for no one
    /** MW-EARLY: WHO THE ARM IS BEING BUILT FOR - the identity third of
     *  the build that will stand once the queue drains (the queued one,
     *  else the one in flight), or null when no build is under way. The
     *  world's load door starts the build off the save before the world
     *  is read (weaponRig.js prebuildArmsForSave), and the restore's
     *  autoBuildArms reaches its door while that build still runs: this
     *  is how it knows the build under way IS its build, rather than
     *  queueing a second of the same body behind it. */
    buildingFor() {
      const o = pendingBuild ?? buildingOpts;
      return o ? { race: o.race ?? null, female: !!o.female, faceIndex: o.faceIndex | 0, werewolf: !!o.werewolf, vampire: !!o.vampire } : null;   // WEREWOLF1 (the merge): and the form; PORTRAIT3D: and the curse's face
    },
    get frames() { return frames; },

    async build(opts) {
      // The appearance editor stores an appearance-only identity. Apply it to every
      // subsequent player rig rebuild (equipment changes included), so closing the
      // editor or rebuilding the rig cannot silently restore the original face/race.
      if (playerAppearance && opts && !opts.werewolf && !opts.appearanceIdentityDraft) {
        const appearanceIdentity = activeAppearanceIdentity();
        if (appearanceIdentity) opts = {
          ...opts, race: appearanceIdentity.race, faceIndex: appearanceIdentity.faceIndex, beast: null,
          ...(typeof appearanceIdentity.female === 'boolean' ? { female: appearanceIdentity.female } : {}),
          appearanceHeadId: appearanceIdentity.headId, appearanceHairId: appearanceIdentity.hairId, hairColor: appearanceIdentity.hairColor ?? null,
        };
      }
      opts = drawnOpts(opts);   // APPEARANCES (bible/04-Characters/Wardrobe.md): the hands hold what their pieces are drawn as
      // AUDIT MW-TORCH F6: A BUILD THAT ARRIVES MID-BUILD IS QUEUED, the
      // law PX25/PX26 gave the worn table and the hand. autoBuildArms's
      // door is reached by a load landing while the last load's build
      // still runs (seconds long), and a refusal there left the NEW
      // character on the OLD one's body until the next door - MWA3's
      // report by another road. The latest opts wait and run the moment
      // the in-flight build settles; the worn/hand/light queued for the
      // rig being replaced go with it (the build's opts carry theirs).
      // LOAD-STALL 3: the player's own bodies (the live one, the editor's preview) decode ahead of the NPCs'
      if (playerAppearance && opts && !opts.urgent) opts = { ...opts, urgent: true };
      // Another's body never fills the screen, and the player's is drawn in coarse blocks when both its dials are on:
      // neither samples a texture past CHAR_TEXTURE_MAX. A player in HD keeps the full files.
      if (opts && opts.textureMax === undefined) {
        const pixelated = charPixelRows('fp') > 0 && charPixelRows('player') > 0;
        opts = { ...opts, textureMax: !playerAppearance || pixelated ? CHAR_TEXTURE_MAX : null };
      }
      if (busy) { pendingBuild = opts; return { ok: false, stage: 'build', error: 'already building - queued behind it', queued: true }; }
      busy = true;
      buildingOpts = opts ?? null;   // MW-EARLY
      const gen = buildGen;
      const resourceProfile = modResourceSignature();
      try {
        const res = await buildFpArm(opts, () => gen === buildGen && resourceProfile === modResourceSignature());
        if (resourceProfile !== modResourceSignature()) {
          pendingBuild = pendingBuild || opts;
          return { ok: false, stage: 'build', error: 'resource profile changed while building', queued: true };
        }
        // AUDIT MW-TORCH F7: unloaded while the archives were open (the
        // pack's Off, Remove data): the result is dead on arrival, not
        // installed over the unload.
        if (gen !== buildGen) return { ok: false, stage: 'build', error: 'unloaded while building' };
        if (res?.third?.error?.includes('Outfit texture unavailable:')) {
          return {ok:false, stage:'textures', error:res.third.error};
        }
        releaseMesh();
        releaseThirdMesh();
        built = res;
        packed = null;
        thirdPacked = null;
        // MW-D24: the body rides the same build. A refused body is a
        // named note, and the machine stands back up in first person -
        // the one view that cannot be missing.
        thirdBuilt = res && res.ok ? res.third || null : null;
        thirdGroundMinZ = null; // a rebuilt body/equipment set needs a fresh standing support height
        viewMode = res && res.ok && (res.creature || res.worldModelOnly || res.measureWorldHands) && thirdBuilt ? 'third' : 'first';   // World-only rigs start in their sole drawable view.
        wornKey = fpWeaponKey(opts && opts.weapon, !!(opts && opts.hasAmmo));
        // TWO-HANDS: a new rig measures its clips afresh, and holds the left hand's weapon the build bound (AUDIT 2: the one
        // the rig's own rebuild carried over - `offWeapon`), or binds it at the next frame's door
        offKey = res && res.ok && !res.werewolf && opts && opts.offWeapon ? fpWeaponKey(opts.offWeapon, false) : null;
        strikeSides.clear(); mirrorCarry.first = {}; mirrorCarry.third = {};
        wornWeaponKey = fpWeaponKey(opts && opts.weapon, false);   // WEAPON-GLOW1 (AUDIT NET-1): the hand the mesh holds
        wornEquipKey = wornEquipKeyOf(opts && opts.armor);
        lastBuildOpts = opts ? { ...opts } : null;
        buildDeps = (opts && opts.deps) || null;
        // LOAD-STALL 2: the sweep the build owes, beside the frames; it lands on this rig alone, and only while the arm
        // it measured still stands (a hand swapped since reset the reach itself), through the held sheet's floor
        sweeps.schedule(res, () => built, () => held);
        idleState = null; actionState = null; idleGroup = null; weaponGroup = null; weaponClock = { group: null, value: 0 };   // MW-BOW1: no group, no state
        movementState = null; movementGroup = null; movementSource = null; movementBase = null;
        jumpState = null; jumpGroup = null; jumpSource = null; jumpStance = null; jumpKind = null;   // MW-D39
        lastYaw = null; turnDir = 0; turnGate.reset();
        upper = UPPER_BODY.None; attackType = null; holdWindUp = false;
        blowType = null; attackHand = null;   // AUDIT MIXED-PAIR L3-7: a blow a rebuild cuts takes its hand and group with it
        weaponShown = false; arrowShown = false; notes.length = 0; aimFactor = 0; sneaking = false;
        idleSource = null; actionSource = null; poseSource = null;
        // A REBUILT ARM STARTS SHEATHED, whatever the last one was doing.
        // The build is triggered by a button, and the player is not
        // mid-swing when they press it; carrying a stale AttackRelease
        // across a rebuild would leave the machine waiting for a clip
        // that no longer exists.
        sheathed = true;
        // MW-D51: the light the build was asked for is the light in
        // hand; the torch slot re-picks on the new rig's sources.
        torchLit = !!(opts && opts.torch);
        torchState = null; torchSource = null; torchGroup = null; torchMissRig = null;
        // HT-WAIST: likewise the lantern at the waist; the new body's hang starts plumb and still.
        hipLit = !!(opts && opts.hipLight);
        if (thirdBuilt && thirdBuilt.ok) thirdBuilt.hipHang = thirdBuilt.arm.pieces.find((p) => p.slot === HIP_LIGHT_SLOT)?.hang ?? null;
        hipLantern.reset();
        if (!res.ok) { reason = `${res.stage}: ${res.error}`; built = res; return res; }
        healTextures(res).catch(() => 0);   // TEXTURE-HEAL: a picture that did not come is asked for again
        if (res.flatNude) {
          reason = 'built';
          return res;
        }
        refreshWeaponGroup();
        refreshIdle(true);
        refreshTorch(true);
        if (!idleState) {
          built = null;
          reason = 'clip: no idle group this stance can reach';
          return { ok: false, stage: 'clip', error: reason };
        }
        reason = 'built';
        return res;
      } finally {
        busy = false;
        buildingOpts = null;   // MW-EARLY: settled - `built` says who stands now
        // MW-D36: whoever shows the body (the pack's figure) repaints
        // when a build settles, ok or not - D32 rebuilds on every equip
        // change, asynchronously, and a panel drawn before the rebuild
        // lands would show the old clothes on the new equip table.
        for (const fn of listeners) { try { fn(); } catch { /* a dead panel is not the rig's problem */ } }
        // PX25/PX26: the table and the hand that arrived mid-build go now.
        flushPending();
      }
    },

    /** MW-D36: subscribe to build/unload settlements; returns the
     *  unsubscribe. */
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },

    unload() {
      buildGen += 1;   // AUDIT MW-TORCH F7: a build in flight lands dead
      adoptMemoGeneration(memoGenOf);   // AUDIT 68 S08-fparm-gen-cache-leak: a bumped generation's memos go with the rig
      pendingBuild = null; lastBuildOpts = null;
      buildingOpts = null;   // MW-EARLY: the build in flight lands dead, so it stands for nobody - a door after this builds again
      castFxGen += 1; releaseCastFx();   // MW-SPELLFX1: the casting hands' glow goes with the rig, and one still loading lands dead
      releaseMesh(); built = null; packed = null;
      offKey = null; pendingOff = undefined; strikeSides.clear(); mirrorCarry.first = {}; mirrorCarry.third = {};   // TWO-HANDS
      held = null; heldMemo = null; lastFrame = null; drewLast = false;   // MAP3: the sheet goes with the rig
      releaseThirdMesh(); thirdBuilt = null; thirdGroundMinZ = null; thirdPacked = null; viewMode = 'first';
      movementState = null; movementGroup = null; movementSource = null; movementBase = null;
      jumpState = null; jumpGroup = null; jumpSource = null; jumpStance = null; jumpKind = null;   // MW-D39
      lastYaw = null; turnDir = 0; turnGate.reset();
      idleState = null; actionState = null; idleGroup = null; weaponGroup = null; weaponClock = { group: null, value: 0 };   // MW-BOW1: no group, no state
      upper = UPPER_BODY.None; attackType = null; holdWindUp = false;
      blowType = null; attackHand = null;   // AUDIT MIXED-PAIR L3-7
      weaponShown = false; arrowShown = false;
      notes.length = 0; aimFactor = 0; sneaking = false;
      idleSource = null; actionSource = null; poseSource = null;
      torchLit = false; torchState = null; torchSource = null; torchGroup = null; torchMissRig = null;   // MW-D51
      hipLit = false; pendingHipLight = null; hipLantern.reset();   // HT-WAIST
      pendingWerewolf = null;   // WEREWOLF1
      pendingVampire = null;   // PORTRAIT3D
      reason = 'unloaded';
      for (const fn of listeners) { try { fn(); } catch { /* see build() */ } }
    },

    /**
     * THE DRAWN/SHEATHED SWITCH, which is a whole animation state and not
     * a boolean the draw path reads.
     *
     * Rule 8: sheathed is weapon type None - the bare "idle" group with
     * rule 10's endless loop and no weapon in shot. Drawn is the weapon's
     * own type, its "idle<short>" stance, and the equip section played
     * once on the way in. The reference reaches this through
     * updateWeaponState comparing `weaptype` to `mWeaponType`
     * (character.cpp:1382-1500); here the caller says which it wants and
     * the same two sections play.
     */
    setSheathed(next) {
      const want = !!next;
      if (!built || !built.ok) return false;
      if (want === sheathed) return false;
      // THE TWO HALVES ARE NOT SYMMETRIC, and that asymmetry is the rule.
      //
      // Drawing sets mWeaponType to the new type AS THE EQUIP ANIMATION
      // STARTS (character.cpp:1495-1496), so the stance becomes "idle1h"
      // immediately. Sheathing does NOT: mWeaponType stays the old type
      // for the whole unequip section and only becomes None when it
      // finishes (:1857-1859). Flipping it early would compose the
      // unequip section's group name from a weapon that is already gone -
      // the animation would look for "unequip start" in the bare-handed
      // group and find nothing, and the weapon would vanish rather than
      // be put away.
      if (want) {
        // :1384 - the guard against restarting the unequip we are
        // already playing, which the per-frame sync makes load-bearing.
        if (upper === UPPER_BODY.Unequipping) return false;
        // MW-D28: the OTHER half of :1383-1384's guard, which the port
        // had dropped - `mUpperBodyState <= UpperBodyState::AttackWindUp`.
        // The wind-up may be interrupted by a sheathe; the release and
        // the follow-through may NOT: the attack runs out first and the
        // per-frame sync starts the unequip on the next frame, exactly
        // as the reference's per-frame updateWeaponState does.
        if (upper === UPPER_BODY.AttackRelease || upper === UPPER_BODY.AttackEnd) return false;
        dropBlowType();   // MIXED-PAIR: a wind-up put away unequips in the arm's own group
        if (upper === UPPER_BODY.None || !weaponGroup) {
          sheathed = true; weaponShown = false; arrowShown = false;
          refreshWeaponGroup(); refreshIdle(true);
          return true;
        }
        upper = UPPER_BODY.Unequipping;
        const detach = keyTime(UNEQUIP_KEYS.detach);
        const unequipStarted = playAction(UNEQUIP_KEYS.start, UNEQUIP_KEYS.stop, 0);
        const unequipHasMotion = unequipStarted
          && animationWindowHasMotion(actionSource, actionState, built.arm.skeleton);
        if (unequipStarted && !unequipHasMotion) {
          logAnimationDiagnostic(`fp-unequip-static-window|${weaponGroup}|${actionSource?.name ?? 'unknown'}`, {
            family: 'first-person-weapon-sheathing-v1',
            event: 'unequip-window-has-no-matching-bone-motion',
            weaponGroup,
            animationSource: actionSource?.name ?? null,
            activeRigSkeleton: built.arm.skeletonPath ?? null,
            clipStartTime: actionState?.startTime ?? null,
            clipStopTime: actionState?.stopTime ?? null,
            fallback: 'play equip section backwards',
          });
        }
        // A window with text markers but no changing transforms is not a usable
        // sheathing animation. Use the working equip motion in reverse instead.
        const equipStarted = !unequipHasMotion && playAction(EQUIP_KEYS.start, EQUIP_KEYS.stop, 0, true);
        const plan = unequipActionPlan({ unequipStarted: unequipHasMotion, equipStarted, detachKeyTime: detach });
        if (plan.kind === 'immediate') {
          hideWeaponAtUnequipEnd = false;
          hideWeaponAtUnequipEndReason = null;
          upper = UPPER_BODY.None; sheathed = true; weaponShown = false; arrowShown = false;
          logAnimationDiagnostic(`fp-unequip-no-clip|${weaponGroup}|${++unequipDiagnosticSequence}`, {
            family: 'first-person-weapon-sheathing-v1',
            event: 'unequip-animation-unavailable',
            weaponGroup,
            animationSource: actionSource?.name ?? null,
            fallbackReason: 'neither unequip nor reversible equip section is playable',
            weaponHiddenImmediately: true,
          });
          refreshWeaponGroup(); refreshIdle(true);
          return true;
        }
        const hideMode = plan.hideMode;
        hideWeaponAtUnequipEnd = hideMode === 'animation-end';
        hideWeaponAtUnequipEndReason = hideWeaponAtUnequipEnd
          ? (plan.kind === 'reverse-equip' ? 'reversed equip fallback completed' : 'missing unequip detach text key')
          : null;
        if (hideMode === 'detach-key') hideWeaponAtUnequipEnd = false;
        if (plan.kind === 'reverse-equip') {
          logAnimationDiagnostic(`fp-unequip-reverse-equip|${weaponGroup}|${++unequipDiagnosticSequence}`, {
            family: 'first-person-weapon-sheathing-v1',
            event: 'unequip-using-reversed-equip-clip',
            weaponGroup,
            animationSource: actionSource?.name ?? null,
            animationStartTime: actionState?.startTime ?? null,
            animationStopTime: actionState?.stopTime ?? null,
            fallback: 'play equip section backwards; hide weapon when the section completes',
          });
        } else if (hideMode === 'animation-end') {
          // The clip exists but does not declare when the blade leaves
          // the hand. Defer hiding until stepUpper observes completion.
          logAnimationDiagnostic(`fp-unequip-missing-detach|${weaponGroup}|${++unequipDiagnosticSequence}`, {
            family: 'first-person-weapon-sheathing-v1',
            event: 'unequip-detach-key-missing',
            weaponGroup,
            animationSource: actionSource?.name ?? null,
            animationStartTime: actionState?.startTime ?? null,
            animationStopTime: actionState?.stopTime ?? null,
            fallback: 'hide weapon at animation end',
          });
        }
        // A real detach marker hides the weapon at the intended point.
        // detachArrow() is unconditional at section start in the reference.
        arrowShown = false;
        return true;
      }
      hideWeaponAtUnequipEnd = false;
      sheathed = false;
      // AUDIT SPELL-HAND L3-3: drawn with the spell kept in the free hand, the weapon comes up in ITS stance - the two-handed
      // Spell stance the sheathed hands held is let go first, never the spellcast group's own equip played for the blade
      if (drawsIntoSpellHand({ spellHand, spellReady, casting: upper === UPPER_BODY.Casting })) { spellReady = false; spellInHand = true; }
      refreshWeaponGroup();
      upper = UPPER_BODY.Equipping;
      resetIdleOnAttackEnd = true;
      const attach = keyTime(EQUIP_KEYS.attach);
      if (!playAction(EQUIP_KEYS.start, EQUIP_KEYS.stop, 0)) { upper = UPPER_BODY.WeaponEquipped; weaponShown = true; }
      // :1468-1472 - no "equip attach" key means show the weapon now.
      if (attach < 0) weaponShown = true;
      refreshIdle(true);
      return true;
    },

    /**
     * MW-D19: THE WEAPON FOLLOWS THE HAND. The arm was a one-shot
     * snapshot of the equip state at build time - the ONLY caller of
     * build() is the card's button, so a weapon equipped after it was
     * pressed never reached the hand, and one equipped before it never
     * left. The reference re-resolves the weapon whenever the equip
     * slot changes (updateEquippedWeapon destroys and re-creates the
     * weapon's PartHolder; rule 57's hide-not-remove is for
     * draw/sheathe of the SAME weapon, which weaponShown still does).
     *
     * The fast path is synchronous and per-frame cheap: the caller
     * hands in what the hand holds every frame, and nothing happens
     * until fpWeaponKey says the identity changed. The slow path
     * reopens the stored archives for the one mesh fetch, resolves
     * through resolveWeaponParts - the build's own door - swaps the
     * weapon and arrow pieces on the live assembly, and re-equips if
     * the old weapon was drawn.
     */
    /** MW-D32: THE BODY FOLLOWS THE EQUIP TABLE. One key compare per
     *  frame, exactly setWeapon's shape; a change rebuilds the whole
     *  rig through build() with the new worn list, because worn
     *  verdicts reshape the SKIN rows (shadows) and not just an
     *  attachment - an in-place rebind cannot express "the right hand
     *  skin is gone now". The rebuild runs while the inventory is open
     *  and the game paused, which is when equipment changes. */
    setWorn(pieces) {
      if (!built || !built.ok || !lastBuildOpts) return false;
      // PX25: A CHANGE DURING A REBUILD IS NOT DROPPED. The pack hands
      // over the table on every action now, and two quick equips land
      // the second while the first is still building; returning false
      // here left the key unmoved and the body one change behind until
      // something else asked. The latest table waits and is applied the
      // moment the in-flight build settles.
      // AUDIT 68 S08-fparm-busy-queue-drops-latest: queued BEFORE the
      // key compare - mid-build the key is the in-flight table's, so
      // X->Y->X compared X equal and left Y queued. The flush compares.
      if (busy) { pendingWorn = pieces; return false; }
      const key = wornEquipKeyOf(pieces);
      if (key === wornEquipKey) return false;
      wornEquipKey = key;
      // WEREWOLF1: THE WOLF WEARS NONE OF IT - the table is kept for the way back, and the wolf is not rebuilt
      if (lastBuildOpts.werewolf) { lastBuildOpts = { ...lastBuildOpts, armor: pieces }; return false; }
      return this.build({ ...lastBuildOpts, armor: pieces, weapon: lastBuildOpts.weapon });
    },
    /**
     * WEREWOLF1: THE BODY FOLLOWS THE CURSE. weaponRig hands the rig, every frame, whether the player is a
     * transformed werewolf; a change rebuilds the whole rig through build() as the wolf or back as the person,
     * as OpenMW's updateParts does when the NPC type changes (npcanimation.cpp:578-584 -> rebuild()). The fast path
     * is one boolean compare. It does not need a standing rig: a wolf refused (no Bloodmoon attached) must still be
     * able to turn back into the person it was, and a person refused must not be asked again each frame - the
     * compare is against the last build's opts, which a refusal keeps.
     */
    setWerewolf(on, { skin = null } = {}) {
      const want = !!on;
      // SHADOW-FANG: the wolf's skin rides the form - a person wears none; a skin that changes under a standing wolf
      // (its holder signed in mid-change) rebuilds it too
      const wantSkin = want ? (skin ?? null) : null;
      // AUDIT D6: queued BEFORE the opts are asked for - a form asked during the very first build waits for it.
      // AUDIT D4: a build already queued behind the one in flight (a door: a load, the pack, the sheathing tile)
      // TAKES the form - it is the newer word, and a queued build clears whatever else was queued for the rig it
      // replaces; kept apart, the door's stale form was built and the turn back was lost.
      if (busy) {
        if (pendingBuild) pendingBuild = { ...pendingBuild, werewolf: want, skin: wantSkin };
        else pendingWerewolf = { want, skin: wantSkin };
        return false;
      }
      if (!lastBuildOpts) return false;
      if (want === !!lastBuildOpts.werewolf && wantSkin === (lastBuildOpts.skin ?? null)) return false;
      return this.build({ ...lastBuildOpts, werewolf: want, skin: wantSkin });
    },
    /**
     * PORTRAIT3D (the owner: "Do this" - the curse's face): THE FACE FOLLOWS THE CURSE. A vampire's body wears the
     * race's vampire head (MWNPC14, getVampireHead), the cure gives the face back - setWerewolf's law: one boolean
     * compare against the last build's opts, a change one build; asked mid-build, a queued build takes it, else it
     * waits for the build in flight.
     */
    setVampire(on) {
      const want = !!on;
      if (busy) {
        if (pendingBuild) pendingBuild = { ...pendingBuild, vampire: want };
        else pendingVampire = want;
        return false;
      }
      if (!lastBuildOpts) return false;
      if (want === !!lastBuildOpts.vampire) return false;
      return this.build({ ...lastBuildOpts, vampire: want });
    },
    setWeapon(item, { hasAmmo = false, ammoCount = null } = {}) {
      item = drawnPiece(item);   // APPEARANCES: a weapon wearing a look is held as the look - the player's arms, the pack's figure, every peer's body
      if (!built || !built.ok) return false;
      // PX26 F3: A SWAP DURING A BUILD IS NOT DROPPED, the same law
      // PX25 gave the worn table. The pack now hands the hand over on
      // every action, and a sword swapped while the body is rebuilding
      // for the cloak before it would have been lost with the key
      // unmoved - the wheel would show the old blade until something
      // else changed. The latest hand waits and goes when the build
      // settles.
      // AUDIT 68 S08-fparm-busy-queue-drops-latest: the WHOLE request,
      // queued before the key compare (wornKey is the old hand until a
      // swap lands, so switching back mid-swap was dropped).
      wantKey = fpWeaponKey(item, hasAmmo);
      if (busy) { pendingWeapon = { item, hasAmmo, ammoCount }; return false; }
      // AUDIT SPELL-HAND L3-9: A CAST FINISHES BEFORE THE HAND CHANGES - OpenMW's equip waits for the upper body to come
      // back to WeaponEquipped (character.cpp updateWeaponState); the swap cut the cast's motion and let its spell go at
      // once. The rig hands the hand in every frame, so the swap lands the frame the cast ends.
      if (upper === UPPER_BODY.Casting) return false;
      // WEREWOLF1 (AUDIT D7/C5): THE WOLF HOLDS NOTHING, whatever the hand the game hands it (the claws, a debug
      // weapon) - setTorch's and setHipLight's law; the person's hand waits in the build opts for the way back
      if (built.werewolf) return false;
      const key = fpWeaponKey(item, hasAmmo);
      if (key === wornKey) return false;
      // AUDIT 68 X7-fparm-swap-rejection-unhandled: a swap that failed on
      // THIS rig is not retried by the per-frame door; another weapon, a
      // rebuild or a re-attach (a new rig) asks again.
      // WEAPON-FIRST: a failed swap is asked again, a few times, further apart each time - a read that failed once (a
      // file the store answered late) left the hand empty for the rig's whole life
      if (built.weaponFailed === key && !swapRetryDue(built, key)) return false;
      busy = true;
      const token = built;
      token.weaponFailed = null;
      const clock = { t0: mwNow(), at: mwNow(), spans: { archives: 0, meshes: 0, textures: 0, third: 0 } };   // WEAPON-FIRST: the swap's own line
      const span = (name) => { const n = mwNow(); clock.spans[name] += n - clock.at; clock.at = n; };
      return (async () => {
        try {
          const d = buildDeps || await loadRigDataSource();
          const archives = await d.loadMorrowindArchives();
          span('archives');
          // Unloaded or rebuilt while the archives opened: this swap's
          // target is gone, and the newer state already carries its own
          // wornKey. Walk away.
          if (built !== token) return false;
          const find = (p) => findLoaded(archives, p);
          // MW-LOAD: covers the weapon and arrow meshes both resolves
          // below read synchronously - this rig's and, further down, the
          // third-person one's. The two resolves pick the SAME records
          // off the same allWeapons, so one load serves both.
          await loadFromArchives(archives, weaponPartPaths({ weapon: item, hasAmmo, allWeapons: token.allWeapons, has: archiveHas(archives) }), playerAppearance);   // MW-D50
          // MW-D24: the SAME swap on the third-person body - same door
          // (resolveWeaponParts), this rig's own skeleton bytes, so the
          // bow lands on ITS "Weapon Bone Left" and the arrow test runs
          // against bones this rig actually has.
          // AUDIT 68 X7-fparm-swap-rejection-unhandled: RESOLVED HERE,
          // before either rig changes - findLoaded throws for a load that
          // failed, and a throw after the first-person rebind left that
          // rig half-swapped.
          const t = thirdBuilt && thirdBuilt.ok ? thirdBuilt : null;
          let tResolved = null;
          let tHolster = null;
          if (t) {
            tResolved = resolveWeaponParts({
              weapon: item, hasAmmo, allWeapons: token.allWeapons, find,
              skeletonBytes: t.skeletonBytes, has: archiveHas(archives),   // MW-D50
            });
            // WS1: the holster follows the hand - the scabbard preloaded,
            // the parts resolved against THIS rig's skeleton (its addons
            // already in it), the old three slots dropped with the weapon's.
            await loadFromArchives(archives, holsterPartPaths({ weaponModel: tResolved.weaponInfo?.model }), playerAppearance);
            tHolster = t.sheathing !== false
              ? resolveHolsterParts({
                mwType: tResolved.mwType, weaponModel: tResolved.weaponInfo?.model,
                weaponBytes: tResolved.parts.find((p) => p.slot === 'weapon')?.bytes ?? null,
                ammo: tResolved.arrowInfo ? { bytes: tResolved.parts.find((p) => p.slot === 'arrow')?.bytes ?? null, type: tResolved.arrowInfo.type } : null,
                ammoCount: ammoCount ?? (hasAmmo ? Number.MAX_SAFE_INTEGER : 0),
                find, hasBone: (n) => t.arm.skeleton.byName.has(String(n).toLowerCase()), parseNif: parseNifOnce,
              })
              : { parts: [], info: null, notes: [] };
          }
          const gen = token.catalog?.gen ?? null;   // AUDIT 68 S08-fparm-gen-cache-leak: the swap rides the build's decode memo
          const oldType = token.mwType;
          if (!token.worldModelOnly) {
            const resolved = resolveWeaponParts({
              weapon: item, hasAmmo, allWeapons: token.allWeapons, find,
              skeletonBytes: token.skeletonBytes, has: archiveHas(archives), firstPerson: true,   // MW-D50
            });
            const arm = token.arm;
            arm.pieces = arm.pieces.filter((p) => p.slot !== 'weapon' && p.slot !== 'arrow');
            bindPartsInto(arm, resolved.parts);
            span('meshes');
            // Textures the NEW pieces name, resolved while the archives
            // are open; what the arm already decoded stays.
            const fresh = token.measureWorldHands ? [] : arm.pieces.filter((p) => p.slot === 'weapon' || p.slot === 'arrow');
            // MW-LOAD: covers collectArmTextures' reads for the new pieces.
            await preloadArmTextures(fresh, archives, texGenOf(token, gen), playerAppearance);   // LOAD-STALL 3: the player's swap goes first
            for (const [file, tex] of collectArmTextures(fresh, archives, texGenOf(token, gen))) {
              if (!token.textures.has(file)) token.textures.set(file, tex);
            }
            span('textures');
            token.mwType = resolved.mwType;
            token.weapon = resolved.weaponInfo;
            token.arrow = resolved.arrowInfo;
            token.notes = [
              ...(token.notes || []).filter((n) => !/^(weapon|arrow)[ :@]/.test(n)),
              ...resolved.notes,
            ];
            token.pieces = arm.pieces.length;
            // Reach follows the new silhouette - the build's own 25-pose
            // sweep, same arithmetic.
            const poseAt = (t) => poseAssembly(arm, {
              tracks: token.tracks, sampleTrack, time: t, accumRoot: token.accumRoot,
            });
            const c = token.clip;
            if (token.firstPersonLens !== false && token.measureIdleReach) {
              token.reach = armReach(firstPersonEye(arm.mats, token.cameraRef), token.measureIdleReach(c.startTime, c.stopTime));
            }
            poseAt(c.startTime);
            if (token.weapon) token.weapon.side = weaponRestSide(arm, token.weapon.bone);
            if (token.arrow) token.arrow.side = weaponRestSide(arm, token.arrow.bone);
          }
          if (t) {
            const swapped = new Set(['weapon', 'arrow', ...HOLSTER_SLOTS]);
            t.arm.pieces = t.arm.pieces.filter((p) => !swapped.has(p.slot));
            bindPartsInto(t.arm, [...tResolved.parts, ...tHolster.parts]);
            const tFit = fitThirdPersonCloak(t.arm, null);   // MW-CLOAK1: the new holster against the cloak already fitted
            t.holster = tHolster.info;
            t.notes = [...(t.notes || []).filter((n) => !/^holster[ :@]/.test(n)), ...tHolster.notes, ...tFit.notes];
            const tFresh = t.arm.pieces.filter((p) => swapped.has(p.slot));
            // MW-LOAD: same cover for the third-person rig's new pieces.
            await preloadArmTextures(tFresh, archives, texGenOf(token, gen), playerAppearance);
            for (const [file, tex] of collectArmTextures(tFresh, archives, texGenOf(token, gen))) {
              if (!t.textures.has(file)) t.textures.set(file, tex);
            }
            t.mwType = tResolved.mwType;
            t.weapon = tResolved.weaponInfo;
            t.arrow = tResolved.arrowInfo;
            t.pieces = t.arm.pieces.length;
            releaseThirdMesh();
            thirdPacked = null;
          }
          span('third');
          const ms = (v) => Math.round(v);
          console.log(`[mw] weapon swap ${item?.name ?? 'bare hands'} in ${ms(mwNow() - clock.t0)} ms - archives ${ms(clock.spans.archives)}, `
            + `meshes ${ms(clock.spans.meshes)}, textures ${ms(clock.spans.textures)}, third ${ms(clock.spans.third)}`);
          token.weaponFailTry = null;
          healTextures(token).catch(() => 0);   // TEXTURE-HEAL: and the new hand's
          releaseMesh();
          packed = null;
          // The old action clip belonged to the old weapon's group.
          actionState = null; actionSource = null; attackType = null; holdWindUp = false;
          blowType = null;   // MIXED-PAIR: and the blow's group with it (both branches below re-resolve the group)
          wornKey = key;
          wornWeaponKey = fpWeaponKey(item, false);   // WEAPON-GLOW1 (AUDIT NET-1): the hand the mesh now holds
          if (lastBuildOpts) { lastBuildOpts.weapon = item; lastBuildOpts.hasAmmo = hasAmmo; lastBuildOpts.ammoCount = ammoCount; }   // AUDIT MW-TORCH F5: setWorn's rebuild carries the hand that is IN it (AUDIT 68 S08-fparm-ammocount-dropped: and its quiver)
          const wasDrawn = !sheathed;
          // MW-D28: isStillWeapon (character.cpp:1364) - a DRAWN hand
          // swapping one real weapon for another plays NO unequip and NO
          // equip: "We should not play equipping animation and sound
          // during weapon->weapon transition". The unequip block is
          // gated `&& !isStillWeapon` (:1385) and the whole equip body
          // is wrapped `if (!isStillWeapon)` (:1445); only the group
          // and the stance re-resolve (:1443, :1495-1496), and a
          // mid-attack swap is forced to WeaponEquipped with the weapon
          // SHOWN first (:1370-1377). The mesh swaps in the hand.
          const stillWeapon = wasDrawn && isRealWeapon(oldType) && isRealWeapon(token.mwType);
          if (stillWeapon) {
            weaponShown = true;    // :1377 showWeapons(true)
            arrowShown = false;    // a fresh round attaches at its own shoot keys (MW-D16)
            upper = UPPER_BODY.WeaponEquipped;
            refreshWeaponGroup();
            resetIdle();           // forcestateupdate (:1372) - the new stance's idle
          } else {
            weaponShown = false; arrowShown = false;
            sheathed = true;
            upper = UPPER_BODY.None;
            refreshWeaponGroup();
            refreshIdle(true);
            // A drawn hand equips the NEW weapon - the same section the
            // reference plays when the equip slot changes mid-draw
            // (real-weapon-to-real-weapon never reaches here any more).
            if (wasDrawn) { busy = false; api.setSheathed(false); }
          }
          return true;
        } catch (err) {
          // AUDIT 68 X7-fparm-swap-rejection-unhandled: every caller drops
          // this promise (the per-frame door, the flush, the peers), so a
          // throw here was an unhandled rejection - the CRASH overlay -
          // once a frame. The rig's own verdict instead, as buildFpArm
          // gives one: the old weapon stands, the card says why, and the
          // key is remembered so the frame door does not ask again.
          const msg = err?.message ?? String(err);
          token.weaponFailed = key;
          const prior = token.weaponFailTry;
          token.weaponFailTry = { key, tries: prior && prior.key === key ? prior.tries + 1 : 1, at: mwNow() };   // WEAPON-FIRST
          token.notes = [...(token.notes || []).filter((n) => !/^weapon: the swap /.test(n)), swapFailedNote('weapon', msg)];
          console.warn(`[mw] weapon swap failed - ${msg}`);
          return false;
        } finally {
          busy = false;
          // PX33 (Mac: the bow "doesn't equip instantly visually in the
          // inventory"): THE SWAP LANDS SILENTLY, and that was the whole
          // bug. build() ends by notifying every listener - MW-D36's
          // law, "whoever shows the body repaints when a build settles,
          // ok or not, because a panel drawn before the rebuild lands
          // would show the old clothes on the new equip table" - and
          // this path, which is the INCREMENTAL swap and never touches
          // build(), never did. The pack calls setWeapon and render()
          // back to back; render() draws first, the swap resolves its
          // NIFs an async tick later, and nothing asks the panel to
          // look again. The new weapon then appears at the next repaint
          // for any other reason, which is exactly what "not instantly"
          // looks like from the chair.
          //
          // Same notify, same shape, same guard: a dead panel is not
          // the rig's problem. It runs in the finally so a swap that
          // THREW still repaints - a panel showing a weapon the rig
          // failed to bind is the state most worth redrawing.
          for (const fn of listeners) { try { fn(); } catch { /* see build() */ } }
          // MAC-S1: and the table that queued behind this swap goes now.
          // build()'s finally is not the only exit from `busy`, and this
          // one used to drop what it was holding - a shield equipped
          // while the last weapon's meshes were still loading never
          // reached the body.
          flushPending();
        }
      })();
    },

    /** TECH-CANCEL: a technique cuts the blow the arm is in - its wind-up, release or follow-through - so its own
     *  strike's clip starts at once - asked whenever a technique's strike began (PlayerWeapon.techniqueStrike). */
    cutAttack() {
      if (upper === UPPER_BODY.AttackWindUp || upper === UPPER_BODY.AttackRelease || upper === UPPER_BODY.AttackEnd) endAttack();
    },
    /**
     * A BLOW STARTS. `strike` is Daggerfall's own six-way gesture result,
     * which rule 11's recorded divergence maps onto Morrowind's three
     * attack types by the SHAPE OF THE MOTION.
     *
     * The wind-up is all that is played here. What follows it is decided
     * by the machine: a bow HOLDS at full draw until release() (which is
     * what the port's own StrikeUp draw frame does), and everything else
     * runs straight on into the release at full strength - because
     * Daggerfall's swing has no charge, so the button is never "still
     * held at max attack".
     */
    attack(strike, { hold = false, blow = null, roll = 0, hand = null, peerPlayer = false } = {}) {   // TWO-HANDS: `hand` - the hand the law gave the blow
      if (!built || !built.ok || sheathed || dead) return null;   // MWNPC4: the dead swing nothing
      // STANCE-FIRST: no blow drawn with a hand the game has already put away - the new one is still loading; the blow
      // itself is the game's and lands on its own clock (weaponRig's armLed leads none while this is so)
      if (!api.handSettled()) return null;
      if (nonBiped()) return creatureAttack(roll, blow);   // MWNPC9: claws and jaws - one of its attacks by the roll
      // MW-PACE1: A BLOW IN THE FOLLOW-THROUGH IS CUT FOR THE NEXT. The machine starts a strike only from Idle, so
      // a strike arriving here is a blow it has already finished; refusing it (the reference's gate, which knows no
      // second clock) drew one blow in two at a high Speed, the second landing on an arm at rest. The wind-up and the
      // release are still never cut - the blow they carry has not landed.
      if (upper === UPPER_BODY.AttackEnd) endAttack();
      if (upper !== UPPER_BODY.WeaponEquipped) return null;
      // MW-D16: the SHOOT test is the weapon CLASS, not a flag the
      // caller passes:
      //   if (weapclass == Ranged || weapclass == Thrown)
      //       mAttackType = "shoot";            character.cpp:1676-1677
      // The arm already knows its weapon type, so asking the caller was
      // a second source of truth for a question the data answers - and
      // the port's own `isBow` would have missed MarksmanThrown, which
      // shoots without being a bow.
      const blowHand = hand === 'L' || hand === 'R' ? hand : leadHand;   // TWO-HANDS: the blow's hand - the clip's, or its mirror's
      // MIXED-PAIR (combat/twoHands/mixedArm.js): a blade-and-gun pair's left hand strikes in ITS weapon's group - a shot's
      // "shoot" and its release, a swing's own hit - for the blow's length (endAttack hands the arm its own back)
      const bt = blowTypeOf({ gunArm: gunArmOf({ dual: handsMode === 'dual', weapon: built.weapon, offWeapon: built.offWeapon }), hand: blowHand, offType: built.offWeapon?.type });
      if (bt !== blowType) { blowType = bt; refreshWeaponGroup(); }
      const type = mwAttackType(strike, {
        bow: shootsRatherThanSwings(animWeaponType(blowType ?? built.mwType, sheathed)),
      });
      if (!type) { if (blowType != null) { blowType = null; refreshWeaponGroup(); } return null; }
      attackType = type;
      attackHand = blowHand;
      // BLOW-FLOW: a new blow - its own serial (its sections one pose kind), its window chosen afresh, and a thrust
      // behind a shield the bash (the fists' always, a one-hander's in turn with its own thrust)
      blowSerial++; blowHit = false; bashExit = 0;
      blowBash = handsMode !== 'dual' && !torchVisible() && bashesNow({ thrust: type === 'thrust', shield: carriesShield(rig()),
        fists: animWeaponType(built.mwType, sheathed, spellReady) === MW_WEAPON_TYPE.HandToHand, cycle: blowVariants });
      attackStrength = 1;
      resetIdleOnAttackEnd = true;
      // `hold` is the caller's machine, not a guess about bows. The
      // port's in-game bow is DFU's BowDrawback-OFF instant shot
      // (playerWeapon.gesture:105-111), so it does NOT hold and does not
      // ask to; the drawn-and-holding StrikeUp state exists in the same
      // machine and the paperdoll viewer drives it. Coupling the hold to
      // `bow` would hang the arm at full draw waiting for a release the
      // game path never sends.
      holdWindUp = !!hold;
      upper = UPPER_BODY.AttackWindUp;
      // SHIELD-BASH: a one-hander's bash is the fists' own blow - the hand-to-hand thrust's body under it (the right arm
      // holds the stance's guard, mirrorFor; the shield is the `hold` slot's), so it looks as the fists' bash does;
      // the weapon's group comes back as the blow ends (endAttack)
      if (blowBash && animWeaponType(built.mwType, sheathed, spellReady) !== MW_WEAPON_TYPE.HandToHand) weaponGroup = composeWeaponGroup(MW_WEAPON_TYPE.HandToHand, hasGroup).group ?? weaponGroup;
      // MS1: the backhand - the slash alone has a side. TWO-HANDS AUDIT: A BLOW THE BODY THROWS IN THE MIRROR (its
      // composition the whole body mirrored - a pair's left hand, the fist its clip does not throw with: mirrorFor, the
      // one law) KEEPS THE WAY THE PLAYER ASKED across the screen - the sprite lane's law (handsLaw.js mirrorStrike):
      // its clip is the MIRROR strike's, so a left hand's sweep to the left is the right hand's backhand in the glass.
      // The clip was picked for the strike unmirrored and then mirrored: every left-hand slash swept the other way.
      const inMirror = !!mirrorFor(viewMode, rig(), 0).full;
      attackReversed = type === 'slash' && strikeReversed(inMirror ? mirrorStrike(strike) : strike, animWeaponType(built.mwType, sheathed, spellReady));   // SHIELD-GUARD: never a fist's
      const k = attackKeys(type, 1, { reversed: attackReversed });
      // MW-D42 (Mac: the arrow is not shown on the bow during the
      // animation): THE NOCK HAS A FLOOR AT THE DRAW. Rule 24's "shoot
      // attach" still drives it - the key is authoritative wherever the
      // data carries it - but the arrow may no longer DEPEND on that
      // key existing. It is a text key inside the user's own .kf, and
      // when it is absent or named otherwise, arrowShown stayed false
      // through the entire shot and the bow drew empty with nothing
      // anywhere saying why. That is the never-traps law: a missing
      // asset degrades, it does not silently delete the feature.
      // The floor is not a departure from the reference either. MW-D16
      // records the surprise as "a freshly drawn BOW is empty-handed
      // UNTIL YOU BEGIN TO DRAW IT", and this line is exactly that
      // moment - attack() IS the beginning of the draw. What it must
      // not do is nock a bow at rest, which is why it lives here and
      // not in the equip section, and why reloadCrossbow stays the
      // only other way in.
      if (type === MW_SHOOT_ATTACK && built.arrow) arrowShown = true;
      // BOW-CLOCK: and a release this draw has not reached is not this draw's. A shot the rig let go on its ceiling
      // leaves its own release key to land later, unasked - and the next draw's arrow took it and left at the click.
      if (type === MW_SHOOT_ATTACK) shootReleased = false;
      if (!playAction(k.windUp.start, k.windUp.stop, 0, attackReversed)) {
        upper = UPPER_BODY.WeaponEquipped;
        attackType = null;
        attackHand = null;
        holdWindUp = false;
        blowPlan = null;
        if (blowType != null) { blowType = null; refreshWeaponGroup(); }   // MIXED-PAIR
        return null;
      }
      // A missing side-channel sample must not stretch a player's melee clip to packet intervals.
      const playback = peerPlayer && type !== 'shoot' && !blow?.lead
        ? { seconds: CALM.max, hitAt: CALM.max, lead: true }
        : blow;
      blowPlan = blowPace(playback, k);
      return type;
    },

    /** MW-D39: A SPELL IS READIED. The stance changes and the idle,
     *  the movement and the weapon group all re-compose to the
     *  spellcast family on the next frame - the same path a drawn
     *  sword takes. Idempotent; false when nothing changed, so a host
     *  may call it every frame. */
    /**
     * MW-D51: THE LIGHT FOLLOWS THE HAND, setWeapon's shape. weaponRig
     * hands over "is a Daggerfall torch lit" every frame; the fast path
     * is one boolean compare. A torch lit for the first time on a rig
     * built without one binds the LIGH record's mesh at the Shield
     * Bone of BOTH rigs (the slow path, archives reopened for the one
     * fetch, exactly as a weapon swap does); a torch doused keeps the
     * mesh and hides it (rule 57's hide-not-remove, the weapon's own
     * law here) and drops the "torch" state, so re-lighting is the fast
     * path from then on. Returns the slow path's promise, true on the
     * fast path, false when nothing changed or nothing stands.
     */
    /** CLIMB6: are the hands on the stone - the climb's pose holding them (its weight at least half), the first-person
     *  arms posed on the lip or the face this frame. The weapon rig keeps the arms ON the screen then (CLIMB4 lowered
     *  them out of it: an arm with no pose for the climb had nothing better to show). */
    climbPosed() { return climbHands && viewMode === 'first' && !held; },
    /** FP-SHEATHE (Mac: "putting the two-hander away it just vanishes, hands and all"): the first-person arms are putting
     *  the weapon away - the unequip section (or the equip played backwards) running from the sheathe to its stop. The
     *  weapon is already sheathed to the machine (playerWeapon.sheathed), so the rig's weapon gate is shut; this keeps the
     *  arms on the screen until the section is done, as a run's arms already were. */
    sheathing() { return upper === UPPER_BODY.Unequipping && viewMode === 'first' && !!built?.ok; },
    /** MAP3: HOLD THE SHEET. The travel map's holder calls this when it
     *  opens on a drawn Morrowind arm: the pose deltas go over the idle,
     *  the weapon/arrow/torch hide, and a parchment piece of `aspect`
     *  (the sheet's width over its height) is placed where the eye is
     *  looking. Answers false until the rig has been posed once (the eye
     *  is read off the last pose); the caller asks again next frame. A
     *  second call re-places the sheet (a new spec, a new aspect). */
    holdPaper(spec = null, { aspect = 1.6 } = {}) {
      if (!built || !built.ok || viewMode !== 'first') return false;   // AUDIT-MAP2: the third-person body holds nothing
      const node = built.arm.mats && built.arm.mats.get(built.cameraRef);
      if (!node) return false;
      const s = normaliseHeldPose(spec, held ? held.spec : HELD_POSE_DEFAULT);   // a partial spec changes only what it names
      const prev = held;
      held = { spec: s, piece: null, aspect, eye: null, built: prev?.built ?? null, reach0: prev?.reach0 ?? 0 };
      heldMemo = null;
      placeSheet(node);
      return true;
    },
    /** MAP3: the sheet goes and the arms return to whatever they were doing. */
    releasePaper() {
      if (!held) return false;
      if (built && built.ok) {
        built.arm.pieces = built.arm.pieces.filter((p) => p.slot !== 'paper');
        if (held.built === built) built.reach = held.reach0;   // the far plane is the arm's own again
      }
      held = null; heldMemo = null;
      if (built && built.ok) { releaseMesh(); packed = null; }
      return true;
    },
    /** AUDIT-MAP2: whether the last draw() call composed the arm - false
     *  after a draw that returned early (no canvas, no camera, no eye) and
     *  before any draw. weaponRig.armsDrawn() folds this in. */
    drewLast() { return drewLast; },
    /** MAP3: the pose in force (null when nothing is held), and the live
     *  tuning door (window.__heldPose) - a new spec re-places the sheet. */
    heldPose() { return held ? held.spec : null; },
    /** MAP-FIELD: whether a sheet is up - the draw seam asks, because a
     *  held map draws the arms whatever the WEAPON's own `shown()` says. */
    holdingPaper() { return !!held; },
    setHeldPose(spec) { return held ? api.holdPaper(spec, { aspect: held.aspect }) : false; },
    /** AUDIT FIELD-GUN-MW F2: WHERE THE BARREL ENDS, off the posed weapon
     *  piece - the vertex farthest from the grip (the bake's origin),
     *  through the pass the last draw of THIS view composed. First person
     *  answers the classic muzzle's own shape, a lens-local offset in
     *  metres ({ right, up, forward }); third person answers the world
     *  point ({ world }), because the camera is behind the body and a lens
     *  offset would put the orb in the air beside it. Null before a draw,
     *  without a weapon piece, or under a rig that has not built. */
    weaponMuzzle(hand = 'R') {
      // AUDIT MIXED-PAIR L3-6: a pair's LEFT hand shoots from its own piece (mixedArm.js muzzlePieceOf) - a gun beside a
      // blade, a gun pair's left pistol - never the right weapon's tip
      if (viewMode === 'third') {
        const t = thirdBuilt;
        const piece = t && t.ok ? muzzlePieceOf(t.arm.pieces, hand) : null;
        if (!piece || !piece.positions || !piece.source || !lastThirdModel) return null;
        // MWNPC1: a GPU-skinned body has no posed vertices on the CPU - the one point is skinned by the shader's law
        const at = thirdMesh && thirdMesh.skin && thirdSkin ? skinnedVertex(thirdSkin, piece, muzzleIndexOf(piece)) : posedVertex(piece.positions, muzzleIndexOf(piece));
        if (!at) return null;
        return { world: worldPointOf(at, lastThirdModel) };
      }
      const piece = built && built.ok ? muzzlePieceOf(built.arm.pieces, hand) : null;
      if (!piece || !piece.positions || !piece.source || !lastFrame) return null;
      return viewOffsetOf(posedVertex(piece.positions, muzzleIndexOf(piece)), lastFrame.model, lastFrame.view, MW_UNITS_PER_METER);
    },
    /** MAP3: the sheet's four corners on the composite, in CSS px of the
     *  canvas (top-left, top-right, bottom-right, bottom-left), through
     *  the model, view and projection the last draw composed with - or
     *  null before the first draw, without a sheet, or with a corner
     *  behind the lens. */
    paperCorners() {
      if (!held || !lastFrame || !mesh) return null;
      return projectPaperCorners(held.piece.positions, lastFrame, lastFrame.rect);
    },

    /** TWO-HANDS (bible/05-Combat/Two-Hands.md): how the hands are held this frame - 'single', 'fists' or 'dual'
     *  (combat/twoHands/handsLaw.js HANDS_MODE) - and the hand that leads. The rig says so every frame; two writes. */
    setHands({ mode = 'single', lead = 'R' } = {}) {
      handsMode = mode === 'fists' || mode === 'dual' ? mode : 'single';
      leadHand = lead === 'L' ? 'L' : 'R';
    },
    /** SPELL-HAND (combat/twoHands/spellHandArm.js): the spell goes in the free hand beside the weapon - the rig's word
     *  every frame, ahead of readySpell (which then keeps the weapon's stance). */
    setSpellHand(on) { spellHand = !!on; if (!spellHand) spellInHand = false; },
    /** TWO-HANDS: the run's pump - wanted (handsLaw.js runHandsWanted: a run on the feet with nothing in either hand),
     *  the metres a second over the ground its stride walks by, and - when the rig has one - the stride's `phase` itself
     *  (the head bob's clock as the stroke's, handsLaw.js: one step one stroke, the right forward as the left foot falls),
     *  which the pump then takes as it stands instead of walking its own. Every frame; a frame without a phase walks. */
    setRunHands(wanted, { speed = 0, phase = null, running = false } = {}) {
      runPump.wanted = !!wanted;
      runPump.running = !!running;
      runPump.speed = Number.isFinite(speed) ? speed : 0;
      runPump.given = Number.isFinite(phase) ? phase : null;
    },
    /** TWO-HANDS: the first-person arms are posed on the run - the pump's weight on the hands, no sheet in them, no stone
     *  under them. The rig opens its draw gate on it (a sheathed run is the everyday one), as it does for the climb. */
    runPosed() { return viewMode === 'first' && runPump.w >= 0.5 && !held && !climbHands; },
    // The first-person rig must remain drawable on physical runs and jumps
    // even when the current race/stance has no usable run clip. The run pump
    // can pose Better Bodies hands independently of the animation source.
    movementPosed() {
      if (viewMode !== 'first' || dead || held || climbHands) return false;
      const group = String(movementState?.group ?? '');
      // Physical running is an independent draw reason: some race/stance
      // animation sets lack a usable first-person run clip, but the hands
      // still belong on screen and the run pump may pose them separately.
      return runPump.running || runPump.wanted || runPump.w >= 0.5 || /^run/i.test(group) || !!jumpState?.playing;
    },
    /** TWO-HANDS: the pins' read. */
    handsState() {
      const arm = built && built.ok ? built.arm : null;
      const plan = arm && arm.mats && arm.fns ? mirrorPlan(arm.skeleton, GRAPH_ROOT, arm.fns.skelMats) : null;
      const wrist = (s) => (plan && plan.hands[s] != null ? arm.mats.get(plan.hands[s])?.t?.slice() ?? null : null);
      return {
        mode: handsMode, lead: leadHand, attackHand, offKey, offWeapon: arm ? built.offWeapon ?? null : null,
        pair: pairHeld(),   // TWO-HANDS AUDIT: the pair in the hands - what the second arm's composition stands on
        composed: mirrorCarry[viewMode]?.key ?? null,   // TWO-HANDS AUDIT: the composition the view's rig was last posed with ('none', 'dual', 'dual:L', ...)
        guard: { ...pairGuard },   // TWO-HANDS AUDIT: each arm's guard weight (lowered while the other strikes)
        guardDrop: guardDipMemo && guardDipMemo.of === built ? { ...guardDipMemo.drop } : null,   // TWO-HANDS AUDIT 2: each hand's drop on the picture at full guard, once measured (guardDipNow)
        spread: pairSpread, spreadInner: spreadMemo && spreadMemo.of === built ? { ...spreadMemo.inner } : null,   // TWO-HANDS SPREAD: the arms' turn out this frame; each blade's inner edge at rest turned out by what its blades ask, once measured
        offPieces: arm ? arm.pieces.filter((p) => p.slot === 'offweapon').length : 0,
        offHidden: mesh && mesh.ranges ? mesh.ranges.filter((r) => r.slot === 'offweapon').map((r) => !!r.hidden) : [],
        mirrored: arm ? arm.mirrored ?? null : null,
        wrists: { L: wrist('L'), R: wrist('R') }, run: { ...runPump },
      };
    },
    /**
     * TWO-HANDS: THE LEFT HAND'S WEAPON FOLLOWS THE LEFT HAND - setWeapon's shape for the second hand: the rig hands the
     * left hand's item every frame (null unless a pair is held), the fast path is one key compare, and a change binds the
     * record's mesh on both rigs' Weapon Bone Left (resolveOffWeaponParts) - no equip section of its own: a pair is
     * drawn and sheathed by the right hand's stance, and the left shows exactly while it is drawn (offShown). A request
     * that arrives mid-build waits and goes when the build settles; a new rig binds afresh (build() clears the key).
     */
    setOffWeapon(item) {
      item = drawnPiece(item);   // APPEARANCES: the left blade's look, as setWeapon's
      if (!built || !built.ok) return false;
      if (busy) { pendingOff = item ?? null; return false; }
      if (built.werewolf) return false;   // WEREWOLF1: the wolf holds nothing
      const key = item ? fpWeaponKey(item, false) : null;
      if (key === offKey) return false;
      if (key && built.offFailed === key) return false;   // a swap that failed on THIS rig is not asked again (setWeapon's law)
      busy = true;
      const token = built;
      token.offFailed = null;   // TWO-HANDS AUDIT: setWeapon's law whole - another weapon asks, and the one that failed may ask again after it
      return (async () => {
        try {
          const d = buildDeps || await loadRigDataSource();
          const archives = await d.loadMorrowindArchives();
          if (built !== token) return false;
          const find = (p) => findLoaded(archives, p);
          if (item) await loadFromArchives(archives, weaponPartPaths({ weapon: item, hasAmmo: false, allWeapons: token.allWeapons, has: archiveHas(archives) }), playerAppearance);
          // TWO-HANDS AUDIT: the left hand's node asked of each skeleton AS ASSEMBLED (the holster's law) - the one the mirror
          // made where the bytes have none (assembleFirstPersonArm's `offWeaponBone`)
          const boneOf = (r) => (n) => r.arm.skeleton.byName.has(String(n).toLowerCase());
          const res = resolveOffWeaponParts({ weapon: item, allWeapons: token.allWeapons, find, skeletonBytes: token.skeletonBytes, has: archiveHas(archives), hasBone: boneOf(token) });
          const t = thirdBuilt && thirdBuilt !== token && thirdBuilt.ok ? thirdBuilt : null;
          const tRes = t ? resolveOffWeaponParts({ weapon: item, allWeapons: token.allWeapons, find, skeletonBytes: t.skeletonBytes, has: archiveHas(archives), hasBone: boneOf(t) }) : null;
          const gen = token.catalog?.gen ?? null;
          for (const [r, parts] of t ? [[token, res.parts], [t, tRes.parts]] : [[token, res.parts]]) {
            r.arm.pieces = r.arm.pieces.filter((p) => p.slot !== 'offweapon');
            bindPartsInto(r.arm, parts);
            const fresh = r.measureWorldHands ? [] : r.arm.pieces.filter((p) => p.slot === 'offweapon');
            await preloadArmTextures(fresh, archives, texGenOf(token, gen), playerAppearance);   // LOAD-STALL 3: the player's swap goes first
            for (const [file, tex] of collectArmTextures(fresh, archives, texGenOf(token, gen))) if (!r.textures.has(file)) r.textures.set(file, tex);
            r.pieces = r.arm.pieces.length;
          }
          token.offWeapon = res.info;
          token.notes = [...(token.notes || []).filter((n) => !/^offweapon[ :@]/.test(n)), ...res.notes];
          if (t) {
            t.offWeapon = tRes.info;
            t.notes = [...(t.notes || []).filter((n) => !/^offweapon[ :@]/.test(n)), ...tRes.notes];   // TWO-HANDS AUDIT: the body's card says why too
          }
          if (t || token.worldModelOnly) { releaseThirdMesh(); thirdPacked = null; }
          releaseMesh();
          packed = null;
          offKey = key;
          if (lastBuildOpts) lastBuildOpts.offWeapon = item ?? null;
          return true;
        } catch (err) {
          const msg = err?.message ?? String(err);
          token.offFailed = key;
          token.notes = [...(token.notes || []).filter((n) => !/^offweapon: the swap /.test(n)), swapFailedNote('offweapon', msg)];   // TWO-HANDS
          console.warn(`[mw] left-hand weapon swap failed - ${msg}`);
          return false;
        } finally {
          busy = false;
          for (const fn of listeners) { try { fn(); } catch { /* see build() */ } }
          flushPending();
        }
      })();
    },
    /** WEAPON-GLOW1: the held weapon's glow (systems/weaponGlow.js meshGlow / glowFromWord), or null - a value read at
     *  the next draw, so its fast path is the assignment. */
    setWeaponGlow(spec, item = null) {
      item = drawnPiece(item);   // APPEARANCES: the weapon it is OF is the one the hand holds - its look (one copy a look, so the key below is asked once)
      weaponGlowSpec = spec ?? null;
      if (item !== glowItem) { glowItem = item; glowKey = fpWeaponKey(item, false); }   // AUDIT WEAPON-GLOW NET-1: the weapon it is OF
    },
    /** WEAPON-GLOW1: the glow the next draw lays on the weapon, for a pin. */
    weaponGlow() { return glowShown(); },
    /** TWO-HANDS: a pair's left blade's glow (setWeaponGlow's shape for the second hand), or null with no pair. */
    setOffWeaponGlow(spec, item = null) {
      item = drawnPiece(item);   // APPEARANCES: setWeaponGlow's
      offGlowSpec = item ? spec ?? null : null;
      if (item !== offGlowItem) { offGlowItem = item; offGlowKey = item ? fpWeaponKey(item, false) : null; }
    },
    /** TWO-HANDS: the glow the next draw lays on the left blade, for a pin. */
    offWeaponGlow() { return offGlowShown(); },
    /** HAND-WRAPS: the Hand Wraps' glow on the fists (systems/weaponGlow.js meshGlow / glowFromWord), or null. */
    setHandGlow(spec) { handGlowSpec = spec ?? null; },
    /** HAND-WRAPS: the glow the next draw lays on the fists, for a pin. */
    handGlow() { return handGlowShown(); },

    setTorch(lit) {
      const want = !!lit;
      if (!built || !built.ok) return false;
      if (busy) { pendingTorch = want; return false; }   // AUDIT 68 S08-fparm-busy-queue-drops-latest: the latest light, before the compare
      if (built.werewolf) { if (lastBuildOpts) lastBuildOpts.torch = want; return false; }   // WEREWOLF1: the wolf holds no torch; kept for the way back
      if (torchLit === want) return false;
      torchLit = want;
      if (lastBuildOpts) lastBuildOpts.torch = want;   // AUDIT MW-TORCH F5: the equip-follow rebuild carries the light, not the build's stale flag
      // AUDIT MW-TORCH F3: a bind that failed once on this rig (the mesh
      // not attached, no Shield Bone) is remembered on it - or every
      // light-up reopened the archives and repacked both meshes for the
      // same refusal.
      const lightModel = built.measureWorldHands ? thirdBuilt : built;
      if (!want || lightModel?.torch || lightModel?.torchTried || !pickTorchRecord(built.allLights)) {
        // Doused, the mesh already hanging there, or no LIGH record to
        // hang (the build's own note says so): the state and the hide
        // flag do the rest on the next frame - no archive reopens.
        refreshTorch(true);
        for (const fn of listeners) { try { fn(); } catch { /* see build() */ } }
        return true;
      }
      busy = true;
      const token = built;
      return (async () => {
        try {
          const d = buildDeps || await loadRigDataSource();
          const archives = await d.loadMorrowindArchives();
          if (built !== token) return false;
          const find = (p) => findLoaded(archives, p);
          await loadFromArchives(archives, torchPartPaths({ torch: true, allLights: token.allLights, has: archiveHas(archives) }), playerAppearance);
          const resolveFor = (rigBuilt) => resolveTorchPart({ torch: true, allLights: token.allLights, find, skeletonBytes: rigBuilt.skeletonBytes, has: archiveHas(archives) });
          // AUDIT 68 X7-fparm-swap-rejection-unhandled: both rigs resolve
          // (the reads that can throw) before either changes.
          const tRig = thirdBuilt && thirdBuilt.ok ? thirdBuilt : null;
          const fpResolved = (token.worldModelOnly || token.measureWorldHands) ? null : resolveFor(token);
          const tpResolved = tRig ? resolveFor(tRig) : null;
          const gen = token.catalog?.gen ?? null;   // AUDIT 68 S08-fparm-gen-cache-leak: the build's decode memo
          const bindTorch = async (rigBuilt, resolved) => {
            rigBuilt.arm.pieces = rigBuilt.arm.pieces.filter((p) => p.slot !== 'torch');
            rigBuilt.arm.effects = (rigBuilt.arm.effects ?? []).filter((e) => e.slot !== 'torch');   // MAC-Q: the old flame goes with the old torch
            bindPartsInto(rigBuilt.arm, resolved.parts);
            const fresh = [...rigBuilt.arm.pieces.filter((p) => p.slot === 'torch'), ...rigBuilt.arm.effects.filter((e) => e.slot === 'torch')];
            await preloadArmTextures(fresh, archives, texGenOf(token, gen), playerAppearance);   // LOAD-STALL 3: the player's swap goes first
            for (const [file, tex] of collectArmTextures(fresh, archives, texGenOf(token, gen))) {
              if (!rigBuilt.textures.has(file)) rigBuilt.textures.set(file, tex);
            }
            rigBuilt.torch = resolved.torchInfo;
            rigBuilt.torchTried = true;   // AUDIT MW-TORCH F3: asked once per rig, whatever the answer
            rigBuilt.notes = [...(rigBuilt.notes || []).filter((n) => !/^torch[ :]/.test(n)), ...resolved.notes];
            rigBuilt.pieces = rigBuilt.arm.pieces.length;
          };
          if (fpResolved) await bindTorch(token, fpResolved);
          if (tRig) await bindTorch(tRig, tpResolved);
          // The ranges the textures hang on are the piece list; a new
          // piece is a new list, so the meshes repack.
          releaseMesh(); packed = null;
          releaseThirdMesh(); thirdPacked = null;
          refreshTorch(true);
          return true;
        } catch (err) {
          // AUDIT 68 X7-fparm-swap-rejection-unhandled: setWeapon's catch -
          // the per-frame door drops this promise. The flag stays lit, so
          // that door does not ask again; a douse and re-light retries.
          const msg = err?.message ?? String(err);
          token.notes = [...(token.notes || []).filter((n) => !/^torch: the light /.test(n)), `torch: the light could not be hung - ${msg}`];
          console.warn(`[mw] torch bind failed - ${msg}`);
          return false;
        } finally {
          busy = false;
          for (const fn of listeners) { try { fn(); } catch { /* see build() */ } }
          flushPending();
        }
      })();
    },

    /**
     * HT-WAIST: THE LANTERN AT THE WAIST FOLLOWS THE LIGHT, setTorch's shape and its audit's fixes with it. weaponRig
     * hands over "is a lantern lit at the waist" every frame; the fast path is one boolean compare. A lantern lit
     * for the first time on a body built without one binds the LIGH record's mesh at the third-person body's
     * pelvis (the slow path, the archives reopened for the one fetch); put out, the mesh stays and hides. A bind
     * that failed on this body (no lantern record, its mesh not attached, no pelvis) is remembered on it
     * (`hipLightTried`, MW-TORCH F3); the light rides the opts an equip-follow rebuild spreads (F5); a light that
     * arrives mid-build is queued, never dropped (S08). Returns the slow path's promise, true on the fast path,
     * false when nothing changed or nothing stands.
     */
    setHipLight(lit) {
      const want = !!lit;
      if (!built || !built.ok) return false;
      if (busy) { pendingHipLight = want; return false; }
      if (built.werewolf) { if (lastBuildOpts) lastBuildOpts.hipLight = want; return false; }   // WEREWOLF1: nor a lantern at the hip
      if (hipLit === want) return false;
      hipLit = want;
      if (lastBuildOpts) lastBuildOpts.hipLight = want;
      if (want) hipLantern.reset();   // lit afresh: it hangs still, then swings
      const tRig = thirdBuilt && thirdBuilt.ok ? thirdBuilt : null;
      if (!want || !tRig || tRig.hipLight || tRig.hipLightTried || !pickLanternRecord(built.allLights)) {
        for (const fn of listeners) { try { fn(); } catch { /* see build() */ } }
        return true;
      }
      busy = true;
      const token = built;
      return (async () => {
        try {
          const d = buildDeps || await loadRigDataSource();
          const archives = await d.loadMorrowindArchives();
          if (built !== token || thirdBuilt !== tRig) return false;
          const find = (p) => findLoaded(archives, p);
          await loadFromArchives(archives, hipLanternPartPaths({ hipLight: true, allLights: token.allLights, has: archiveHas(archives) }), playerAppearance);
          const resolved = resolveHipLanternPart({ hipLight: true, allLights: token.allLights, find, skeletonBytes: tRig.skeletonBytes, has: archiveHas(archives), hasBone: (b) => tRig.arm.skeleton.byName.has(String(b).toLowerCase()) });   // the body's own skeleton, addons and all
          const gen = token.catalog?.gen ?? null;
          tRig.arm.pieces = tRig.arm.pieces.filter((p) => p.slot !== HIP_LIGHT_SLOT);
          tRig.arm.effects = (tRig.arm.effects ?? []).filter((e) => e.slot !== HIP_LIGHT_SLOT);
          bindPartsInto(tRig.arm, resolved.parts);
          tRig.hipHang = hangHipLight(tRig.arm);
          const fresh = [...tRig.arm.pieces.filter((p) => p.slot === HIP_LIGHT_SLOT), ...tRig.arm.effects.filter((e) => e.slot === HIP_LIGHT_SLOT)];
          await preloadArmTextures(fresh, archives, texGenOf(token, gen), playerAppearance);   // LOAD-STALL 3: the player's swap goes first
          for (const [file, tex] of collectArmTextures(fresh, archives, texGenOf(token, gen))) {
            if (!tRig.textures.has(file)) tRig.textures.set(file, tex);
          }
          tRig.hipLight = tRig.hipHang ? resolved.hipInfo : null;
          tRig.hipLightTried = true;
          tRig.notes = [...(tRig.notes || []).filter((n) => !/^hiplight[ :]/.test(n)), ...resolved.notes];
          tRig.pieces = tRig.arm.pieces.length;
          releaseThirdMesh(); thirdPacked = null;   // a new piece is a new list: the body repacks
          return true;
        } catch (err) {
          const msg = err?.message ?? String(err);
          tRig.notes = [...(tRig.notes || []).filter((n) => !/^hiplight: the lantern /.test(n)), `hiplight: the lantern could not be hung - ${msg}`];
          console.warn(`[mw] hip lantern bind failed - ${msg}`);
          return false;
        } finally {
          busy = false;
          for (const fn of listeners) { try { fn(); } catch { /* see build() */ } }
          flushPending();
        }
      })();
    },

    readySpell(ready) {
      const want = !!ready;
      // WEREWOLF1 (AUDIT E6): "Werewolfs can not cast spells" - MechanicsManager::setWerewolf drops a readied spell
      // (mechanicsmanagerimp.cpp:1888-1890), and the wolf readies none
      if (!built || !built.ok || (want && built.werewolf)) return false;
      if (spellHand) return spellHandReady(want);   // SPELL-HAND: the spell in the free hand - the weapon's stance stands
      // AUDIT SPELL-HAND L3-3: no stance flips under an equip or an unequip - its keys are its group's (onActionKey), and a
      // group changed mid-section never crossed "unequip detach": the blade stood in the sheathed hand. OpenMW waits the
      // same (character.cpp updateWeaponState, mUpperBodyState != Unequipping); the rig asks again every frame
      if (upper === UPPER_BODY.Equipping || upper === UPPER_BODY.Unequipping) return false;
      if (want) unreadyAfterCast = false;
      if (spellReady === want) return false;
      // MW-CAST1: A CAST IN FLIGHT FINISHES. Daggerfall clears the readied spell AT the release
      // (EntityEffectManager.PlayerSpellCasting_OnReleaseFrame :2136-2141), so this un-ready arrives mid-cast on every
      // spell that goes - and the arm used to take it for an abort and drop the cast there, two tenths of a second into
      // Morrowind's motion. A cast plays to its "<type> stop" in the reference whatever its spell did; the stance it
      // came from drops when it ends (stepUpper). An abort cannot reach here mid-cast: the cast is not begun until the
      // click, and from the click Daggerfall's own castInProgress holds the ready to the release.
      if (!want && upper === UPPER_BODY.Casting) { unreadyAfterCast = true; return false; }
      spellReady = want;
      refreshWeaponGroup();
      resetIdle();
      resetMovement();
      return true;
    },

    /** MWNPC4: A HIT RECOIL (character.cpp refreshHitRecoilAnims, the `recovery` arm): "hit" + one of the body's hitN
     *  (chooseRandomGroup, by `roll`), played start to stop, once, at Priority_Hit - under a weapon action, over the
     *  movement and the idle. A body that carries none plays none (mCurrentHit cleared); the dead recoil from nothing;
     *  and a recoil still playing takes no other (refreshHitRecoilAnims returns while `isPlaying(mCurrentHit)`). */
    hurt(roll = 0) {
      if (!built || !built.ok || dead || hitState) return false;
      const g = chooseRandomGroup('hit', roll);
      const pick = g ? pickAnimSource(rig().sources, g, resetClip, {}) : null;
      if (!pick) return false;
      hitState = pick.state; hitSource = pick.source;
      return true;
    },

    /** MWNPC4: THE DEATH (playRandomDeath, playDeath): one of the body's deathN by `roll`, played once at
     *  Priority_Death and held at its last frame; every other state reset (movement, weapon, hit, idle, jump) and no
     *  longer refreshed. `startPoint` 1 stands a body already dead in its last frame - the reference's own startpoint,
     *  which a loaded game hands a corpse. A body that carries no death stops where it stood. */
    die(roll = 0, { startPoint = 0 } = {}) {
      if (!built || !built.ok) return false;
      const g = chooseRandomGroup('death', roll);
      const pick = g ? pickAnimSource(rig().sources, g, resetClip, { startPoint, loopCount: 0 }) : null;   // playDeath's loops: 0
      dead = true;
      actionState = null; actionSource = null; holdWindUp = false; attackType = null; blowPlan = null;
      dropBlowType();   // MIXED-PAIR
      upper = sheathed ? UPPER_BODY.None : UPPER_BODY.WeaponEquipped;
      movementState = null; movementSource = null; movementGroup = null;
      jumpState = null; jumpSource = null; jumpKind = null;
      hitState = null; hitSource = null;
      idleState = null; idleSource = null; idleGroup = null;
      deathState = pick ? pick.state : null; deathSource = pick ? pick.source : null;
      thirdCorpseMinZ = null;
      return !!pick;
    },

    /** MWNPC4: back from the dead - a body handed to a living actor (a spare, a pooled walker re-rolled in place). */
    revive() {
      if (!dead && !deathState) return;
      dead = false; deathState = null; deathSource = null; hitState = null; hitSource = null;
      thirdCorpseMinZ = null;
      refreshIdle(true);
    },

    /** MWNPC4: has this body died? */
    isDead: () => dead,

    /** MW-D39: THE SPELL GOES. The key pair is THE SPELL'S RANGE, not a
     *  single "cast": character.cpp:1618-1636 sets mAttackType from the
     *  first effect's range - self / touch / target - and plays
     *  "<type> start" ... "<type> stop" in the spellcast group. A first
     *  draft here guessed "cast start", which no Morrowind animation
     *  carries, and every cast would have been a silent note. The
     *  Daggerfall range byte maps onto the reference's three
     *  (spellcast.js TARGET_TYPES): CasterOnly and AreaAroundCaster are
     *  SELF, ByTouch is TOUCH, SingleTargetAtRange and AreaAtRange are
     *  TARGET. Lands back in the stance through the upper-body machine.
     *  Never a gate: a missing clip is a note on the card and the spell
     *  still flies.
     *
     *  CAST-SPEED: `rate` is the cast's own (systems/castSpeed.js - the live Speed and the castSpeed loot line), the
     *  speed its spellcast group plays at from "<type> start" to "<type> stop", as the classic frames step at it.
     *
     *  RPT1026-MISC CAST-PACE (a private report: the Morrowind look cast slower than the Daggerfall one): `releaseIn`, when given,
     *  is the seconds from now the spell leaves (combat/fpsSpellCasting.js castReleaseS - the classic hands' frame 5), and
     *  the section plays at the pace that brings its "<type> release" there - MW-PACE1's fit of a blow to the machine's
     *  hit (blowRate, its bounds), here a cast's to the classic clock. The cast's time is then the same whatever the
     *  hands look like; castPaced() says the fit was made. A group with no release key plays at `rate`, unpaced. */
    castSpell(rangeType = 2, rate = 1, releaseIn = 0, endIn = 0) {   // MW-SHOT-PACE: `endIn`, the classic hands' end (castEndS)
      castPaced = false;   // RPT1026-MISC CAST-PACE: this cast's own word
      castPlan = null;     // MW-SHOT-PACE: and its own clock
      if (dead) return false;   // MWNPC4: the dead cast nothing
      // MWNPC9: a non-biped casts in one of its attacks ("No 'release' text key to use, so cast immediately" -
      // character.cpp:1459-1464: its spellcast group is a random attack, played start to stop)
      if (nonBiped()) return creatureAttack(++creatureCasts, null) !== null;
      // WEREWOLF1 (AUDIT E6): nor casts one - the turn back is cast in beast form, and on the wolf it latched a spell
      // stance the next frame's readySpell(false) tore down again
      if (!built || !built.ok || built.werewolf) return false;
      // AUDIT WORLD C2: a SHEATHED arm casts too. Sheathed the stance is None, which the gate below refused, so a
      // caster with nothing drawn - the peer whose wd is 0, and the player's own arm alike - never played a cast,
      // though animWeaponType composes the spellcast group for the stance regardless (the spell survives the
      // sheath). The cast plays from None and stepUpper hands the arm back to None when it ends.
      if (upper === UPPER_BODY.AttackEnd) endAttack();   // AUDIT SPELL-HAND L3-2: a blow's follow-through is cut for the cast, as attack() cuts it for the next blow - a shot's outlasts the machine, and a cast pressed then played on no arm
      if (upper !== UPPER_BODY.WeaponEquipped && upper !== UPPER_BODY.Casting && !(upper === UPPER_BODY.None && sheathed)) return false;
      // AUDIT 36 F2 (severe): THE CAST LATCHES ITS OWN STANCE. A
      // CasterOnly spell is readied and cast in ONE synchronous call -
      // hostMagic's readySpell runs castInput immediately for
      // rangeType 0 - so no frame ticked between them, the rig had
      // never read spellArmed() as true, and spellReady was still
      // false here. The old gate refused outright; worse, had it not,
      // playAction would have played "self start" in the SWORD's group,
      // because weaponGroup is composed from the stance. Every instant
      // self-cast - the healing and buff spells a player casts most -
      // was silent. The cast is proof enough that a spell is going, so
      // it latches the stance and composes the group before it plays.
      if (!spellReady) { spellReady = true; refreshWeaponGroup(); resetIdle(); resetMovement(); }
      const type = spellAttackType(rangeType);
      attackType = type;
      castReleased = false;   // MW-CAST1: this cast's own release, not a stale one
      castRate = validCastRate(rate);
      unreadyAfterCast = false;
      attackReversed = false;   // MS1: a cast has no side
      attackStrength = 1;
      resetIdleOnAttackEnd = true;
      const from = upper;   // C2: None while sheathed
      upper = UPPER_BODY.Casting;
      if (!playAction(`${type} start`, `${type} stop`, 0)) {
        // no keys for this range in this group: the stance stands, and
        // the note on the card says which group could not answer.
        upper = from;
        attackType = null;
        return false;
      }
      const lead = releaseIn > 0 ? keyTime(`${type} release`) - actionState.startTime : 0;   // RPT1026-MISC CAST-PACE: start to release, file seconds (-1 with no key)
      if (lead > 0) {
        castRate = blowRate(lead, releaseIn); castPaced = true;
        if (endIn > releaseIn) castPlan = { clock: 0, endAt: endIn };   // MW-SHOT-PACE
      }
      return true;
    },

    /** RPT1026-MISC CAST-PACE: was the cast just started paced to the spell's moment (castSpell's `releaseIn`)? */
    castPaced: () => castPaced,

    /** MW-SPELLFX1: VFX_Hands for the cast that just started - the world's spell effects (scenes/mwMagicFx.js) hand
     *  the spell over at the cast's own start, which is where the reference adds it (character.cpp :1593-1613). Only
     *  while a cast is in flight: hands that did not start one do not glow. */
    castHands(spell) {
      if (!built || !built.ok || upper !== UPPER_BODY.Casting) return false;
      spawnCastHands(spell);
      return true;
    },

    /** MW-SPELLFX1: the catalog the world's spell effects draw with (scenes/mwMagicFx.js) - the build's archives, its
     *  decode memo and its magic records - or null for an arm with none. */
    mwMagicCatalog() { return built && built.ok && built.catalog?.magic?.effects?.size ? built.catalog : null; },
    /** MW-SPELLFX1: the glows running, for a pin. */
    castFxCount() { return castFx.length; },

    /** MW-CAST1: has the cast crossed its "<type> release" since last asked? CONSUMING, as takeShootRelease is. */
    takeCastRelease() {
      if (!castReleased) return false;
      castReleased = false;
      return true;
    },

    /** MW-CAST1: are the hands still in a cast - the section between "<type> start" and "<type> stop"? */
    castInFlight() { return !!built && built.ok && upper === UPPER_BODY.Casting; },

    /** The held bow comes up. Everything else releases itself. */
    /** MW-D42: has the arm crossed "shoot release" since last asked?
     *  CONSUMING, because the rig asks once per frame and a flag that
     *  is only ever set is a second shot waiting to happen. Answers
     *  false for an arm that is not driving, which is what lets the
     *  rig fall through to the classic frame rather than trap the
     *  shot (the never-traps law). */
    takeShootRelease() {
      if (!shootReleased) return false;
      shootReleased = false;
      return true;
    },

    /** BOW-CLOCK: the hands cannot begin a draw yet - the weapon still coming up, or the last shot still drawn or
     *  loosed ("shoot start" through "shoot release"; attack() takes only an idle or following-through arm). The rig
     *  starts no shot while it answers true, so one click is one draw and one arrow. Every state it names ends as its
     *  section plays out: a rig that waits on it waits for the arm, never for ever. */
    shotBusy() {
      if (!built || !built.ok) return false;
      return upper === UPPER_BODY.Equipping || upper === UPPER_BODY.AttackWindUp || upper === UPPER_BODY.AttackRelease;
    },
    /** SERIES-FLOW: the player is still attacking (combat/weapon/attackSeries.js) - the rig says so every frame. */
    setSeriesWanted(on) { seriesWanted = !!on; },
    /** MW-PACE2: has the player's led blow landed (its release done) since last asked? CONSUMING, as takeShootRelease. */
    takeBlowHit() { const hit = blowHit; blowHit = false; return hit; },
    /** MW-PACE2: the hands still throw a blow - drawing, winding up, releasing. The rig starts no blow while it answers
     *  true; the series' window, held where the blow struck (BLOW_FLOW.hold), is free, so an exchange continues from
     *  there. Every state it names ends as its section plays out. */
    blowBusy() {
      if (!built || !built.ok) return false;
      return upper === UPPER_BODY.Equipping || upper === UPPER_BODY.AttackWindUp || upper === UPPER_BODY.AttackRelease;
    },

    release(blow = null) {
      if (upper !== UPPER_BODY.AttackWindUp) return false;
      const held = holdWindUp;
      holdWindUp = false;
      // MW-DRAW-PACE: a held draw let go - the loose the classic machine now times (shotSchedule), as an unheld shot's
      blowPlan = held && blow && !blow.draw && blow.hitAt > 0 && blow.seconds >= blow.hitAt ? { seconds: blow.seconds, hitAt: blow.hitAt, clock: 0, rate: 1 } : held ? null : blowPlan;
      if (actionState && actionState.playing) {
        if (held && blowPlan) blowPlan.rate = blowRate(actionState.stopTime - actionState.time, blowPlan.hitAt);
        return true;   // still winding up; the machine takes it
      }
      beginRelease();
      return true;
    },

    /** PER FRAME. Synchronous, no allocation after the first pack, no
     *  await and no dynamic import - a promise per frame in a rAF body
     *  is a stutter you cannot profile out.
     *
     *  PEER-CADENCE (2026-09-22): `pose: false` steps the CLOCKS and
     *  not the SKIN - the four-slot machine advances, the movement
     *  refresh reads the camera, the keys fire - and the third-person
     *  frame stops short of poseAssembly, the mesh upload and the
     *  particle step, which are the frame's cost (PERF-RIG1: ~0.3 ms a
     *  body at 3,000 vertices, per body). A body posed from a 10 Hz
     *  wire and drawn as a 3-px sprite does not need its skin every
     *  frame; net/peer/peerBodies.js decides which frames, by distance. The
     *  particle systems are stepped by `effectsDt` on the frame that
     *  poses - the caller banks the skipped frames' dt and hands it
     *  over, so a puff's clock keeps wall time. The first-person arm
     *  never takes `pose: false` (the held sheet reads the posed
     *  camera node every frame). */
    update(dt, { pose = true, effectsDt = dt } = {}) {
      if (!built || !built.ok || !renderer) return;
      if (built.flatNude) {
        if (!thirdMesh) uploadThirdMesh(built);
        return;
      }
      if (playerAppearance) dt = hitResponse.armDt(dt);   // HIT-RESPONSE: the striking arm holds its beat (combat/hitResponse.js)
      partClock += dt;   // MW-BOW1: frame time, an AutoPlay node's clock
      const cam = seatedCamera(camera && camera());   // WAGONS3: seated (a wagon's bench), the body plays no stride under the seat
      sneaking = !!(cam && cam.sneaking);
      // CLIMB6: the climb's limbs, every frame (a frame that does not pose still walks the gait: a peer's travel)
      const climbWorld = climbLaw.update(dt, (cam && cam.climb) || null);
      climbHands = climbWorld.w >= 0.5 && !!(cam && cam.climb);
      stepRunPump(dt);   // TWO-HANDS: the running hands' weight and stride
      stepPairGuard(dt);   // TWO-HANDS AUDIT: the pair's guard
      stepPairSpread(dt);   // TWO-HANDS SPREAD: the pair's arms turned out
      stepRifle(cam, dt);   // RIFLE-STANCE: the long gun's hold
      // refreshCurrentAnims' order, and it is not arbitrary: the weapon
      // state is stepped FIRST because the idle refresh below depends on
      // it - "idle handled last as it can depend on the other states"
      // (character.cpp:842) - and MW-D26's movement sits between them,
      // exactly where refreshMovementAnims runs (:842-845).
      // MW-D29: EACH clip advances against ITS OWN source's text keys -
      // a state minted from one .kf and stepped through another's key
      // list crosses the wrong markers the moment two sources serve
      // different groups (the base .kf plus a skeleton's own is the
      // everyday retail case for a female or beast actor).
      if (actionState) {
        // MW-D28: the weapon record's mSpeed scales EXACTLY the three
        // attack sections - wind-up, release, follow - and nothing else
        // (character.cpp:1718/:1786/:1811 pass weapSpeed as speedmult;
        // the equip/unequip plays at :1408/:1465 pass 1.0f). A dagger
        // swings fast and a warhammer slow, off the record, not a guess.
        const attacking = upper === UPPER_BODY.AttackWindUp
          || upper === UPPER_BODY.AttackRelease || upper === UPPER_BODY.AttackEnd;
        // AUDIT MIXED-PAIR L3-8: the STRIKING weapon's record - a pair's left blow plays at its own weapon's mSpeed, as
        // character.cpp reads the weapon that strikes (a blade's pace on a gun's shot was the right hand's)
        const striking = blowWeaponOf({ hand: attackHand, weapon: built.weapon, offWeapon: built.offWeapon });
        const weapSpeed = attacking && striking && Number.isFinite(striking.speed)
          ? striking.speed : 1;
        // MW-PACE1: a blow with a schedule runs on the MACHINE's clock instead - the section's fitted rate, the
        // blow's own clock advanced beside it (blowPace). The record's pace is the fallback, unchanged.
        const paced = attacking && blowPlan;
        if (paced) blowPlan.clock += dt;
        if (paced && blowPlan.lead && upper === UPPER_BODY.AttackEnd) blowPlan.rate = recoverRate(blowPlan, clipCompletion(actionState), seriesWanted);   // MW-PACE3
        // CAST-SPEED: a cast plays at its own rate, where OpenMW plays the spellcast group at 1
        if (castPlan && upper === UPPER_BODY.Casting) castPlan.clock += dt;   // MW-SHOT-PACE: the cast's own clock
        const speed = paced ? blowPlan.rate : upper === UPPER_BODY.Casting ? castRate : weapSpeed;
        const steppedAction = actionState;
        advanceClip(steppedAction, (actionSource || rig()).keys, dt * speed, onActionKey);
        // Log only meaningful milestones, not every render frame. A selection event alone
        // cannot prove that the KF playhead advanced or that poseTime moved across the clip.
        const marks = actionPlaybackDiagnosticMarks.get(steppedAction) ?? new Set();
        actionPlaybackDiagnosticMarks.set(steppedAction, marks);
        const duration = steppedAction.stopTime - steppedAction.startTime;
        const progress = duration > 0 ? (steppedAction.time - steppedAction.startTime) / duration : 1;
        for (const threshold of [0.25, 0.5, 0.75, 1]) {
          if (progress + 1e-6 < threshold || marks.has(threshold)) continue;
          marks.add(threshold);
          logAnimationDiagnostic(`fp-action-playback-progress|${Date.now()}|${weaponGroup}|${steppedAction.group}|${threshold}`, {
            family: 'first-person-action-playback-v1',
            event: threshold === 1 ? 'action-playback-ended' : 'action-playback-progress',
            weaponGroup, animationGroup: steppedAction.group,
            animationSource: actionSource?.name ?? null,
            activeViewMode: viewMode,
            clipStartTime: steppedAction.startTime,
            clipStopTime: steppedAction.stopTime,
            clipTime: steppedAction.time,
            poseTime: poseTime(steppedAction),
            progress: Math.min(1, progress),
            reversed: !!steppedAction.reversed,
            playing: steppedAction.playing,
            dt, playbackRate: speed,
          });
        }
        noteWeaponClock();   // MW-BOW1: before stepUpper ends the section - the group's state keeps its last time
        stepUpper(dt);   // BLOW-FLOW: the window after a blow is counted in seconds
      }
      // MWNPC4: the recoil plays once and lets go (refreshHitRecoilAnims - the first of refreshCurrentAnims' refreshes:
      // `!isPlaying(mCurrentHit)` clears the hit state); the death plays once and HOLDS its last frame - playDeath's autodisable is false
      if (hitState) { advanceClip(hitState, (hitSource || rig()).keys, dt, null); if (!hitState.playing) { hitState = null; hitSource = null; } }
      if (deathState) advanceClip(deathState, (deathSource || rig()).keys, dt, null);
      // MW-D39: jump refreshes BEFORE movement, the reference's own
      // order (refreshCurrentAnims, character.cpp:841-844: hit recoil,
      // jump, movement, idle last), and its inJump is what gates the
      // movestate ladder this frame.
      const inJump = refreshJump((cam && cam.move) || null);
      refreshMovement(cam, dt, inJump);
      if (movementState) advanceClip(movementState, (movementSource || rig()).keys, dt * movementRate, null);
      // LEFT-ARM: the shield's or the free hand's arm, on the stride the movement now stands at
      leftArm.step(dt, { plan: leftArmPlan({ mode: leftArmMode(), view: viewMode, moving: !!movementState, base: movementBase, attacking: attackingNow(), jumping: !!jumpState, bashing: blowBash && attackingNow() }),
        sources: rig()?.sources, hasGroup, stance: movementState ? movementStance : stanceOf(), movement: movementState, movementSource, walkPref: movementClipPreference });   // SHIELD-STRAFE-SOURCE

      upperBody.step(dt, { plan: armedUpperPlan({ on: viewMode === 'third' && modSetting('morrowind-animation', 'MotionDoctrine') !== 0, shield: carriesShield(rig()), type: animWeaponType(built?.mwType, sheathed, spellReady), base: movementBase, moving: !!movementState, attacking: attackingNow() }), sources: rig()?.sources, hasGroup, stance: movementStance, movement: movementState, movementSource, walkPref: movementClipPreference });   // SHIELD-RUN-LEGS
      // The jump plays at speedmult 1.0 (character.cpp:528-531 pass
      // 1.0f) - no rate scaling, unlike movement.
      if (jumpState) advanceClip(jumpState, (jumpSource || rig()).keys, dt, null);
      if (idleState) advanceClip(idleState, (idleSource || rig()).keys, dt, null);
      refreshIdle();
      // MW-D51: the torch's own clock, on its own keys - it is not the
      // frame's winner, it is the LEFT ARM's, and it plays through
      // whatever the four-slot winner does with the rest of the body.
      refreshTorch();
      if (torchState) advanceClip(torchState, (torchSource || rig()).keys, dt, null);
      aimFactor = aimingFactor(aimFactor, accurateAiming(upper), dt);
      // LOWER-BODY: under a third-person blow the legs are the movement's or the jump's, at their clocks (rule 26)
      lowerBody.stepRig(dt, modSetting('morrowind-animation', 'MotionDoctrine') !== 0 && viewMode === 'third', thirdBuilt, actionState, hitState, deathState, movementState, movementSource, jumpState, jumpSource, !!attackType && attackingNow());
      // BODY-MOTION: its clocks, after the clips so a blow reads this frame's section (a frame that does not pose still walks)
      // the word the layer reads, a line for each of what it says: the body, its blow, its hands (AUDIT BODY-MOTION RIG-10)
      motion.step(dt, motionWord({
        cam, third: viewMode === 'third', rig: thirdBuilt, built, dead, hit: !!hitState && !actionState, climb: climbWorld.w, upper: UPPER_BODY_NAME[upper],
        attackType, reversed: attackReversed, hand: attackHand, progress: actionState ? clipCompletion(actionState) : 0, strength: attackStrength,
        shown: weaponInHand(), hands: handsMode, torch: torchVisible(), spell: spellStance(), spellHand: spellHand && spellInHand, rifle: rifle.w, guard: pairDip(),
      }));
      bodyWeight.stepRig(dt, modSetting('morrowind-animation', 'MotionDoctrine') !== 0 && viewMode === 'third', cam, lastBuildOpts?.armor, thirdBuilt?.mwType, dead, motion.word(), movementState, movementSource, movementAnimSpeed);   // BODY-WEIGHT; BLOW-LEGS; RUN-STRIDE
      fpInertia.stepRig(dt, modSetting('morrowind-animation', 'MotionDoctrine') !== 0 && viewMode === 'first', cam, lastBuildOpts?.armor, built?.mwType, dead);   // FP-INERTIA
      if (!actionState && !movementState && !jumpState && !idleState && !hitState && !deathState) return;
      // THE WINNER, not a blend. See the two-slot note above: in first
      // person both animations are played on BlendMask_All, so the higher
      // priority takes every bone for as long as it is playing.
      // THE FOUR-SLOT WINNER (MW-D26, MW-D39): weapon action, then
      // movement, then jump, then idle - the reference's priority order
      // (character.hpp:30-43: Jump below Movement below Weapon) with
      // BlendMask_All everywhere. The jump wins the air because the
      // movement slot empties there, not by outranking it. The
      // per-bone-group vector is the recorded gap.
      const state = deathState || actionState || hitState || movementState || jumpState || idleState;   // MWNPC4: death over all, the recoil under the weapon
      posedGroup = state.group;
      // MW-D14: and the TRACKS come from the same file as the clip. A
      // female actor can win her idle from xbase_anim_female.1st.kf and
      // her swing from the base xbase_anim.1st.kf, and posing one with
      // the other's tracks is a bind pose with no error.
      poseSource = deathState ? deathSource : actionState ? actionSource : hitState ? hitSource : (movementState ? movementSource : (jumpState ? jumpSource : idleSource));
      // Rule 54's neck: the camera node hangs off "bip01 neck", so the
      // pitch has to be in the pose before any matrix is composed - the
      // eye MOVES with the look, it is not a lens tilt.
      // MW-D24: THE THIRD-PERSON FRAME. One machine advanced the clip
      // above; which ASSEMBLY takes the pose is the view's question.
      // The body takes NO neck pitch and no sneak delta: rule 54's neck
      // rotation and rule 32(a)'s i1stPersonSneakDelta are first-person
      // laws by name (npcanimation.cpp:719 runs the pitch controller
      // only in VM_FirstPerson; the GMST is "1stPerson"), and vanilla's
      // visible body stands level however the player looks.
      if (viewMode === 'third') {
        const t = thirdBuilt;
        if (!t || !t.ok) return;
        // MW-D51: the torch overlay on the body's own LeftArm mask.
        const tBase = poseSource ? poseSource.trackMap : t.tracks;
        // LEFT-ARM (combat/leftArmLayer.js): the shield's or the free hand's arm over the clip, by its weight - never over
        // the recoil or the fall, which move the whole body. The shield and carried torch share the left-hand slot; never
        // nest their clocked overlays. The original torch path is otherwise unchanged.
        const thirdTracks = state !== hitState && state !== deathState ? leftArm.tracks(upperBody.tracks(tBase, upperBodyBones(t.arm.skeleton)), t.leftArm) : tBase;   // SHIELD-RUN-LEGS: under the shield's arm
        const tOverlay = thirdTracks === tBase && torchState && torchSource && !deathState && t.leftArm && t.leftArm.size;
        if (tOverlay) overlayClock = torchState.time;
        // HT-WAIST: the lantern at the waist swings on the frame's motion before the body is posed around it - on the
        // body motion's stride while it walks the legs (BODY-MOTION), else on the walk clip's
        if (hipVisible() && thirdBuilt.hipHang) hipLantern.step(cam, dt, motion.stride().move > 0.5 ? motion.stride().phase : movementState ? clipCompletion(movementState) % 1 : null, thirdBuilt.hipHang.rot, motion.stride().hipYaw);
        // PEER-CADENCE: a frame that does not pose keeps last frame's
        // skin, upload and bounds; the clips above advanced all the
        // same, so the next posing frame lands where the clock is.
        // A peer can skip the skin while its clip changes. Start the fade on that tick and count every elapsed step.
        // MW-ANIM-BLEND: cross-fade every third-person clip transition (walk/idle/run/jump/attack) over a short fixed window.
        if (thirdPoseState !== state || thirdPoseSource !== poseSource) {
          // BLOW-FLOW: a blow's change of pose blends by its own law (combat/blowFlow.js) - the sections of one blow
          // never (one clip), a blow cut by the next briefly, the return to the stance slowly
          const kindNow = poseKindOf(state === actionState && attackingNow(), blowSerial), seconds = blowBlendSeconds(thirdPoseKind, kindNow, thirdPoseState, state, animWeaponType(built?.mwType, sheathed, spellReady) === MW_WEAPON_TYPE.HandToHand && !carriesShield(rig()));   // SECTION-SEAM; FIST-SNAP
          if (!carriesBlend(seconds, thirdBlendFrom, thirdBlendElapsed, thirdBlendSeconds, modSetting('morrowind-animation', 'MotionDoctrine') !== 0)) {   // BLEND-CARRY (combat/idleSettle.js)
            thirdBlendFrom = blendSourceOf(t.arm, modSetting('morrowind-animation', 'MotionDoctrine') !== 0);   // SHOWN-POSE (combat/idleSettle.js)
            thirdBlendFromSource = thirdPoseState === null ? null : thirdPoseSource;
            thirdBlendElapsed = 0; thirdBlendSeconds = seconds; thirdBlendStop = seconds == null && stopsMoving(thirdPoseState, state) && modSetting('morrowind-animation', 'MotionDoctrine') !== 0;   // STOP-EASE
          }
          thirdPoseState = state; thirdPoseSource = poseSource; thirdPoseKind = kindNow;
        }
        thirdBlendElapsed += Math.max(0, dt);
        if (pose) {
          posePartClocks(t.arm, weaponClockValue(), { frameTime: partClock });   // MW-BOW1: the bow draws, the arrow with it
          const blendChoice = Math.max(0, Math.min(3, Number(modSetting('morrowind-animation', 'AnimationBlendDuration')) || 0));
          const reactionRule = hitReactionTransitionBlend(thirdBlendFromSource, poseSource, 1);
          const blendDuration = reactionRule?.duration ?? thirdBlendSeconds ?? [0, 0.16, 0.25, 0.4][blendChoice];
          const blendProgress = thirdBlendFrom && blendDuration > 0
            ? Math.min(1, thirdBlendElapsed / blendDuration)
            : 1;
          const easedReactionRule = hitReactionTransitionBlend(thirdBlendFromSource, poseSource, blendProgress);
          const thirdBlendWeight = thirdBlendFrom && blendDuration > 0
            ? (easedReactionRule?.weight ?? (thirdBlendSeconds != null ? blendWeightAt(thirdBlendElapsed, blendDuration) : thirdBlendStop ? stopWeightAt(thirdBlendElapsed, blendDuration) : blendProgress))
            : 1;
          if (globalThis.__armTrace?.on) globalThis.__armTrace.clip = { g: state?.group, time: +Number(poseTime(state)).toFixed(4), win: [state?.startTime, state?.stopTime], src: poseSource?.name, blendW: +Number(thirdBlendWeight).toFixed(3), blendFrom: !!thirdBlendFrom, la: [leftArm.group?.(), +leftArm.weight().toFixed(3)], ub: [upperBody.group?.(), +upperBody.weight().toFixed(3)] };   // TEMP ARM-TRACE
          poseAssembly(t.arm, {
            tracks: lowerBody.tracks(tOverlay ? overlayFor(thirdTracks, t.leftArm) : thirdTracks, lowerBodyBones(t.arm.skeleton)),   // LOWER-BODY
            sampleTrack: loopSeam.sampler(lowerBody.sampler(thirdTracks !== tBase ? leftArm.sampler(upperBody.sampler()) : tOverlay ? overlaySample : sampleTrack), state, poseSource, modSetting('morrowind-animation', 'MotionDoctrine') !== 0),   // LOOP-SEAM
            time: poseTime(state),   // MS1: a backhand's window runs backwards
            blendFrom: thirdBlendFrom,
            blendWeight: thirdBlendWeight,
            accumRoot: t.accumRoot,
            climb: thirdClimb(climbWorld, cam),   // CLIMB6
            mirror: mirrorFor('third', t, dt),   // TWO-HANDS: the second hand - the pair's left arm, a left-hand blow
            hold: rifleHold('third', t) ?? shieldBash(),   // RIFLE-STANCE: the long gun in the hands; SHIELD-GUARD: else the bash
            motion: bodyWeight.slot(motion.slot),   // ARM-CLEARANCE (bodyWeight.js's slot) over BODY-MOTION: third-person gait, weapon carry and melee body layered over the clip
            bodyProportions: playerAppearance && appearanceEditorEnabled() && modGroupEnabled('bodies') ? getBodyMorphs() : lastBuildOpts?.remoteBodyMorphs ?? false,
            // BOW-AIM (combat/spineAim.js): a ranged weapon drawn, the spine pitched by the look - rot[0] is + down, cam.pitch + up.
            // Asked only while the look pitches and the upper body is past WeaponEquipped (the factor's own first test): every
            // peer's and townsperson's body runs this rig at pitch 0
            aim: cam?.pitch && upper > UPPER_BODY.WeaponEquipped ? spineAimSlot(-cam.pitch * spinePitchFactor({ upper: UPPER_BODY_NAME[upper], weaponType: stanceOf(), group: weaponGroup, time: actionState ? actionState.time : -1, startTime: keyTime(attackKeys(attackType).windUp.start), minAttackTime: keyTime(attackKeys(attackType).minAttack), completion: clipCompletion(actionState) })) : null,
            skin: !thirdSkinReady(t),   // MWNPC1: the skin in the vertex shader - the pose is the skeleton alone
            morphRender: thirdSkin?.morph,
            // The pelt is skinned after its cloth solve, on the same frame before upload.
            deferSkin: dt > 0 && Number.isFinite(dt) && !globalThis.__mwPoseAssemblyProbe && !globalThis.__mwPoseAssemblyEdit
              ? t.arm.wolfPeltMotion?.moving : null,
          });
          // TEMP POSE-AUDIT: per-frame bones and layers for the automated check - never committed
          const AUD = globalThis.__poseAudit;
          if (AUD?.on && t.arm.mats && AUD.frames.length < (AUD.max ?? 30000)) {
            const sk = t.arm.skeleton;
            if (AUD.sk !== sk) { AUD.sk = sk; AUD.refs = {}; for (const [ref, n] of sk.nodes) AUD.refs[String(n.name ?? '').toLowerCase()] = ref; }
            const P = {}, R = {};
            for (const nm of ['bip01', 'bip01 pelvis', 'bip01 spine2', 'bip01 l thigh', 'bip01 l calf', 'bip01 l foot', 'bip01 r thigh', 'bip01 r calf', 'bip01 r foot', 'bip01 l upperarm', 'bip01 l forearm', 'bip01 l hand', 'bip01 r upperarm', 'bip01 r forearm', 'bip01 r hand', 'weapon bone']) {
              const m = t.arm.mats.get(AUD.refs[nm]); if (!m) continue;
              P[nm] = [m.t[0], m.t[1], m.t[2]];
              if (/hand|foot|forearm|weapon|calf|thigh|upperarm/.test(nm)) R[nm] = Array.from(m.a);
            }
            AUD.frames.push({ t: performance.now(), dt, upper: UPPER_BODY_NAME[upper], move: movementState?.group ?? null, base: movementBase, act: actionState?.group ?? null, actT: actionState ? actionState.time : null,
              type: thirdBuilt?.mwType, shield: carriesShield(rig()), ms: motion.status?.(), legs: bodyWeight.legs?.(), la: { w: leftArm.weight(), g: leftArm.group() }, bw: thirdBlendWeight, cam: cam?.move ? { speed: cam.move.speed, running: !!cam.move.running, fwd: cam.move.forward, str: cam.move.strafe, grounded: cam.move.grounded } : null, P, R, stage: AUD.stage ? JSON.parse(JSON.stringify(AUD.stage)) : null, ub: { w: upperBody.weight(), g: upperBody.group() } });
          }
          stepWornCloth(t, dt, cam);
          if (thirdBlendWeight >= 1) thirdBlendFrom = null;
          uploadThirdMesh(t);
          // MAC-Q: the body's particle systems, on the clock its parts ride
          stepRigEffects(t.arm, { dt: effectsDt, clock: tOverlay ? overlayClock : poseTime(state), renderer, mesh: thirdMesh, textures: t.textures, hidden: effectHidden });
          stepCastFx('third', t.arm, thirdMesh, effectsDt);   // MW-SPELLFX1: the casting hands' glow
          frames++;   // the POSED frames - a skipped one is not a frame the skin saw
        }
        if (!thirdMesh) return;   // never posed yet: nothing to hide
        // Rule 57 hides on the SAME flags: sheathed vanilla shows no
        // weapon on the body, and the arrow follows the shoot keys.
        // A back-mounted copy exists only when this skeleton carries the
        // Weapon Sheathing AttachShield bone. Fall back to the original hand
        // shield on rigs without the addon rather than making the shield vanish.
        const shieldBackAvailable = modGroupEnabled('bodies') && !!t.arm?.pieces?.some((piece) => /^shield-back\b/i.test(piece.slot ?? ''));
        const shieldCombatReady = weaponInHand() && !sheathed && !spellStance() && !climbHands;
        for (const r of thirdMesh.ranges) {
          if (/^shield-back\b/i.test(r.slot ?? '')) r.hidden = !shieldBackAvailable || shieldCombatReady;
          else if (/^shield\b/i.test(r.slot ?? '')) r.hidden = shieldBackAvailable && !shieldCombatReady;
          else if (r.slot === 'weapon') r.hidden = !weaponInHand() || climbHands;   // CLIMB6: no weapon in hands on the stone; MW-CAST1: nor in casting ones
          else if (r.slot === 'offweapon') r.hidden = !offShown(t) || climbHands;   // TWO-HANDS: the left hand's, while a pair is drawn
          else if (r.slot === 'arrow') r.hidden = !arrowShown;
          else if (r.slot === 'torch') r.hidden = !torchVisible();   // MW-D51
          else if (r.slot === HIP_LIGHT_SLOT) r.hidden = !hipVisible();   // HT-WAIST: lit, and never the carried-left rule
          else if (HOLSTER_SLOTS.includes(r.slot)) r.hidden = holsterHidden(r.slot, weaponShown, { arrowShown, tag: r.piece?.tag });   // WS1: the holster while the hand is empty, the scabbard always, the quiver less the round on the string
        }
        // Anchor only after the final pose has been uploaded. The GPU's
        // conservative boxes can extend below the mesh and would lift it off the floor.
        if (pose && deathState && deathState.time >= deathState.stopTime && !thirdBlendFrom && thirdCorpseMinZ == null) {
          thirdCorpseMinZ = corpseMeshMinZ(thirdMesh.ranges, thirdMesh.skin ? thirdSkin : null);
        }
        return;
      }
      // MW-D51: RULES 25+26 FOR ONE MASK - the "torch" state wins the
      // left arm (Priority_Torch outranks every slot above) and the
      // frame's winner keeps the rest, through overlayTracks' track map
      // and the sampler that reads the overlay at the torch's own
      // clock. The arm's LeftArm set is rule 25's walk on THIS
      // skeleton; a rig without "Bip01 L Clavicle" overlays nothing.
      const fBase = poseSource ? poseSource.trackMap : built.tracks;
      const fOverlay = torchState && torchSource && !deathState && built.leftArm && built.leftArm.size;   // MWNPC4: and here
      if (fOverlay) overlayClock = torchState.time;
      let fTracks = fOverlay ? overlayFor(fBase, built.leftArm) : fBase;
      let fSampler = fOverlay ? overlaySample : sampleTrack;
      // LEFT-ARM / SHIELD-GUARD: the fists' blow behind a shield keeps the stance's shield arm (their clip raised it across
      // half the picture), by the layer's weight - never over a lit torch's overlay, a recoil or a fall
      if (!fOverlay && state !== hitState && state !== deathState && leftArm.tracks(fBase, built.leftArm) !== fBase) { fTracks = leftArm.tracks(fBase, built.leftArm); fSampler = leftArm.sampler(); }
      if (held) {
        // MAP3: a rebuild (an equip's follow) mints a piece list without
        // the sheet; it is put back where the eye is now. AUDIT-MAP2: the
        // eye MOVES (the neck's pitch and offset, the bob), and the sheet
        // follows it - its source is refreshed whenever the camera node's
        // translation moved since it was placed (last frame's pose: one
        // frame of lag on a node that moves a millimetre a frame). A rig
        // with no camera node cannot hold: the sheet is let go.
        const node = built.arm.mats && built.arm.mats.get(built.cameraRef);
        if (!node) { held = null; heldMemo = null; }
        else if (!built.arm.pieces.includes(held.piece)) placeSheet(node);
        else if (node.t[0] !== held.eye[0] || node.t[1] !== held.eye[1] || node.t[2] !== held.eye[2]) placeSheet(node);
      }
      if (held) {
        const hm = heldTracksFor(fTracks, fSampler);
        fTracks = hm.tracks; fSampler = hm.sampler;
      }
      const fClimb = held ? null : firstClimb(climbWorld, cam);   // CLIMB6: the hands reach the stone they hold (the sheet's hands are the sheet's)
      // BLOW-FLOW: the first person blends a blow's change of pose as the third does (combat/blowFlow.js) - into a blow,
      // a blow cut by the next, and back to the stance; any other change is the clip's own, as it always was
      const fKind = poseKindOf(state === actionState && attackingNow(), blowSerial);
      // (from the pose of the frame before alone - a view switch carries nothing: TWO-HANDS AUDIT finding 6)
      if (fpBlend.state !== state) Object.assign(fpBlend, { from: fpBlend.state && fpBlend.at === frames ? blendSourceOf(built.arm, modSetting('morrowind-animation', 'MotionDoctrine') !== 0) : null, seconds: blowBlendSeconds(fpBlend.kind, fKind, fpBlend.state, state) ?? 0, elapsed: 0, state, kind: fKind });
      fpBlend.at = frames + 1;
      fpBlend.elapsed += Math.max(0, dt);
      posePartClocks(built.arm, weaponClockValue(), { frameTime: partClock });   // MW-BOW1: the bow draws, the arrow with it
      built.thumbFist?.step(dt, animWeaponType(built.mwType, sheathed, spellReady) === MW_WEAPON_TYPE.HandToHand);   // THUMB-FIST: the fist's thumb
      stepAxePlacement(built, weaponInHand() && !handsTaken(built) && !cam?.seat && !cam?.saddle, dt, attackingNow(), !!movementState, UPPER_BODY_NAME[upper], actionState, actionSource, movementState || idleState, movementState ? movementSource : idleSource);
      poseAssembly(built.arm, {
        tracks: fTracks,
        sampleTrack: fSampler,
        time: poseTime(state),   // MS1: a backhand's window runs backwards
        blendFrom: fpBlend.seconds > 0 ? fpBlend.from : null,   // BLOW-FLOW
        blendWeight: blendWeightAt(fpBlend.elapsed, fpBlend.seconds),
        climb: fClimb,
        // TWO-HANDS AUDIT: the running hands, UNDER the climb's request - the run solved at its weight, the climb over it
        // at its own, each wrist eased by the climb from where the run put it: (1 - c) . run + c . climb, so the run
        // weighs run.w . (1 - climb.w) and the climb climb.w; under a sheet raised, the run's weight alone, easing out.
        // No choosing: the slot took the climb OR the run, and the frame a climb started (a sheet came up) the run's
        // hands were dropped whole - a wrist 1.0 units in a frame where the stroke moves it 0.08 - and came back whole
        // FORK-FP-RUN: let the native first-person run clip pose the bare hands.
        // The procedural fist-pump IK produces malformed-looking hands on this rig.
        run: null,
        mirror: mirrorFor('first', built, dt),   // TWO-HANDS: the second hand - the pair's left arm, a left-hand blow
        hold: axeReadyHold(built, rifleHold('first', built) ?? shieldBash()),   // RIFLE-STANCE: the long gun in the hands, the low ready or the aim; SHIELD-GUARD: else the bash
        // Rule 56's accum root is STICKY and rig-wide, so it does not
        // follow the source the way the tracks do.
        accumRoot: built.accumRoot,
        // NEGATED, and the sign is a real difference between the two
        // engines rather than a fudge: Morrowind's rot[0] counts pitch
        // DOWNWARD (the controller takes `Quat(rot[0] * 0.75, (-1,0,0))`
        // and a positive angle tips the rig's +Y forward axis toward
        // -Z), while this port's cam.pitch counts UPWARD - world.js
        // SUBTRACTS the mouse's y delta. Passed unconverted, the neck
        // rotates the arms the wrong way and DOUBLES the loss: measured,
        // a 0.25 look-up put every vertex out of frame instead of
        // sliding them a tenth of the way down it.
        // IG6c: in FIXED mode the look does not enter the arms pass AT
        // ALL - not here, not at the lens. The earlier glue relied on
        // the neck rotation and the lens rotation cancelling, which is
        // exact on the fixtures and was STILL moving on Mac's retail
        // data - a cancellation can only be as good as both of its
        // halves, and a half this bench cannot verify (the retail
        // skeleton's own bones) must not be load-bearing. Zero in, zero
        // out cannot move, on any data, by construction.
        neckPitch: (followCam || !cam) ? 0 : -(cam.pitch || 0),
        // MW-D13: and the factor that pitch is multiplied by, which is
        // not the constant 0.75 this passed before. Stepped HERE, once
        // per frame, because mAimingFactor is a decaying state.
        // IG4: glued arms hold the reference's own aiming glue (aim 1 is
        // rotateFactor 1.0) on EVERY frame; the law path still steps
        // aimFactor above so flipping the toggle lands mid-decay exactly
        // where the reference would be.
        neckAim: followCam ? 1 : aimFactor,
        // Rule 32(a): the whole body sinks by i1stPersonSneakDelta in -Z
        // while sneaking, through the neck - and IG1 adds the head bob
        // to the SAME vector, the reference's own channel (the module
        // head on fpOffset carries the citations). The lens adds this
        // offset a second time in draw(), per calculateFirstPersonPosition.
        neckOffset: (() => {
          // IG4: glued arms take NO offset at EITHER of its two
          // applications - zeroing one side alone would smuggle the
          // slide back in through the other.
          if (followCam) { fpOffset[0] = 0; fpOffset[1] = 0; fpOffset[2] = 0; return null; }
          const sneak = sneakOffset(sneaking, built.sneakDelta);
          const bobZ = cam && cam.bob ? (cam.bob[1] || 0) * MW_UNITS_PER_METER : 0;
          fpOffset = [sneak[0], sneak[1], sneak[2] + bobZ];
          return fpOffset;
        })(),
      });
      const poseOnly = !!renderer.createPosedCharacterMesh;
      packed = packFpArm(built.arm.pieces, packed, poseOnly);
      if (!mesh || mesh.ranges !== packed.ranges) {
        if (mesh) releaseGpu(mesh);
        mesh = poseOnly ? renderer.createPosedCharacterMesh(packed, true)
          : renderer.createCharacterMesh(packed.packed, { uv: true });
        // MW-D11: the ranges are the piece list, and the textures are
        // resolved ONCE and hung on them - the per-frame path re-uploads
        // vertices and touches nothing else.
        mesh.ranges = packed.ranges;
        hangRangeTextures(renderer, mesh.ranges, built.textures, { skin: bodySkin() });   // SHADOW-FANG
      } else {
        if (poseOnly) renderer.updatePosedCharacterMesh(mesh, packed);
        else renderer.updateCharacterMesh(mesh, packed.packed);
      }
      // MAC-Q: the arm's particle systems - the torch's flame - on the
      // same clock the pose took, placed on the rig that was just posed
      stepRigEffects(built.arm, { dt, clock: fOverlay ? overlayClock : poseTime(state), renderer, mesh, textures: built.textures, hidden: effectHidden });
      stepCastFx('first', built.arm, mesh, dt);   // MW-SPELLFX1: the casting hands' glow
      // NpcAnimation::showWeapons - the reference REMOVES the part
      // (removeIndividualPart(PRT_Weapon), npcanimation.cpp:981) and
      // re-adds it on show. This port keeps the vertices and flips a
      // per-range flag instead - a DECLARED mechanism divergence with
      // the same visible behaviour: repacking without the weapon would
      // change the buffer's length every time you drew or sheathed,
      // orphaning the ranges the textures hang on.
      for (const r of mesh.ranges) {
        if (r.slot === 'weapon') r.hidden = !weaponInHand();   // MW-CAST1: the casting hands are empty
        else if (r.slot === 'offweapon') r.hidden = !offShown(built);   // TWO-HANDS: the left hand's, while a pair is drawn
        else if (r.slot === 'arrow') r.hidden = !arrowShown;
        else if (r.slot === 'torch') r.hidden = !torchVisible();   // MW-D51: the same hide-not-remove, on the carried-left rule
        else if (r.slot === 'paper') r.hidden = !held;
        // MAP3: the hands hold the sheet and nothing else while it is up
        if (held && (r.slot === 'weapon' || r.slot === 'arrow' || r.slot === 'torch')) r.hidden = true;
        // CLIMB6: ...and the stone while they climb (WeaponManager's climbing return, ShowWeapons(false))
        if (climbHands && (r.slot === 'weapon' || r.slot === 'arrow' || r.slot === 'torch')) r.hidden = true;
        // TWO-HANDS: and the left hand's weapon with them - a sheet held, the stone
        if ((held || climbHands) && r.slot === 'offweapon') r.hidden = true;
        // ...and the shield: the third person slings it on the back for the climb (shieldCombatReady's !climbHands),
        // which the first person cannot see - here it leaves the hand
        if (isHandShieldSlot(r.slot)) r.hidden = !!(held || climbHands);
      }
      frames++;
    },

    draw(canvas) {
      drewLast = false;   // AUDIT-MAP2: true again only past every early return below
      // MW-D24: in third person the first-person overlay does not exist
      // - the reference masks the whole FP root out of the scene
      // (Mask_FirstPerson, npcanimation.cpp:542-546 - setViewMode's
      // setNodeMask on the whole object root). active() is already false in that mode; the guard here
      // keeps the sentence readable at the call site.
      if (!active() || !canvas) return false;
      const cam = camera();
      if (!cam) return false;
      // MW-D43: the ARM's dial, not the sprite pass's. See MW_ARM_PIXEL. CHAR-PIX1: the player's own now, in rows per
      // screen height (render/charPixelLayer.js) - its 360 is MW_ARM_PIXEL's 3 on a 1080p screen.
      const armPixel = modGroupReady('bodies') ? blockPixels(canvas.clientHeight, charPixelRows('fp')) : MW_ARM_PIXEL;
      const wantW = canvas.clientWidth / armPixel;
      const wantH = canvas.clientHeight / armPixel;
      // DISC13-C: no pad to fit in the target - a moved frame needs one column and one row more at most (fpFrameWindow's note).
      const spare = screenTransform ? 1 : 0;
      // MW-DETAIL: the target grows to the screen's frame where it can (Sharp's is the screen's own size)
      const edge = renderer.charSpriteRoom?.(Math.ceil(Math.max(wantW, wantH)) + spare) ?? CHAR_SPRITE_RT_SIZE;
      const s = Math.min(1, (edge - spare) / wantW, (edge - spare) / wantH);
      const pw = Math.max(2, Math.round(wantW * s));
      const ph = Math.max(2, Math.round(wantH * s));

      // RULE 54: THE WHOLE PASS LIVES IN THE RIG'S OWN SPACE.
      //
      // The camera is a node of this rig, so the player's world position
      // and heading do not enter into it at all - turning your head does
      // not move your arms relative to your eyes. What is left is the
      // camera node's translation, the player's pitch, and the basis
      // change from the file's Z-up axes into this renderer's Y-up.
      const eye = firstPersonEye(built.arm.mats, built.cameraRef);
      if (!eye) return false;
      // IG1: calculateFirstPersonPosition adds the first-person offset
      // ON TOP of the tracked bone (camera.cpp:149-157) - the bone
      // already moved once with the neck, so the lens moves twice and
      // the arms visibly shift against the view: the sink you see when
      // you sneak, the bob you see when you walk. MW z is the pass's
      // up, MW y its -Z forward.
      eye[0] += fpOffset[0];
      eye[1] += fpOffset[2];
      eye[2] -= fpOffset[1];
      // The neck has already taken 0.75 of the pitch (poseAssembly), so
      // the eye has MOVED with the look; the lens takes all of it, which
      // is the lag you feel when you glance down at your hands.
      // IG6c: in FIXED mode the lens never pitches, matching the pose
      // that never pitched - the look is simply not an input to this
      // pass, so the picture cannot depend on it, on any skeleton. The
      // rotate-and-cancel glue this replaces was exact on the fixtures
      // and still moved on Mac's retail data; classic-sprite semantics
      // ("the weapon ignores the look") are now taken literally.
      const pitch = followCam ? 0 : (cam.pitch || 0);
      const lens = firstPersonLens(eye, pitch, built);
      // MW-GUN-FEEL (combat/gun/gunFeel.js): THE GUN'S RECOIL AND ITS RELOAD, over the WHOLE viewmodel in the eye's own axes -
      // turned about the shoulder, moved back and down - laid in front of the lens, so the arms and the gun move as one
      // and nothing else in the pass does. Not through the neck (poseAssembly's neckPitch/neckOffset): glued arms take
      // no look there by IG4's construction, and a kick is not a look. The frame record below carries it, so the muzzle
      // (weaponMuzzle) and a held sheet's corners stand where the eye sees them.
      const view = fpInertia.view(gunFeel ? multiply(armKickMatrix(gunFeel, MW_UNITS_PER_METER), lens, new Float32Array(16)) : lens, MW_UNITS_PER_METER);   // FP-INERTIA over the kick

      // MW-D23: NO MIRROR. THIS PASS IS ALREADY CHIRALITY-TRUE, and the
      // mirror MW-D9 borrowed from the world pass is what put Mac's
      // sword in the LEFT hand - the one object in the frame that can
      // betray a mirror, because a mirrored PAIR of hands looks exactly
      // like a correct pair.
      //
      // The measured law, through THIS pass's own composition
      // (NIF_TO_PASS is Rx(-90), det +1; this lookAt faces -Z with +Y
      // up; perspective is standard GL): a point one unit to the
      // ACTOR'S RIGHT (+X in Morrowind's basis - actors face +Y with
      // +Z up, right = forward x up) lands at POSITIVE NDC x, which is
      // SCREEN-RIGHT, with no mirror at all.
      //
      // MW-D9's contrary measurement built its probe camera looking
      // toward +Z while this pass looks toward -Z; through a +Z-facing
      // camera the viewer's right is -X, so its "one metre to the
      // player's right" test point was actually on the player's LEFT,
      // and the mirror it demanded flipped a correct pass. The world's
      // mirror belongs to the WORLD pass's own composition (Daggerfall
      // content, its own yaw convention - towns and signage verify it
      // visually); it was never a law about lookAt, and borrowing it
      // across compositions is how a fix becomes a bug.
      //
      // The planes are in RIG UNITS and come off the arm's own reach, so
      // a file authored at any scale is framed by its own geometry
      // rather than by a constant that assumes metres.
      // AUDIT 37 F1: the near plane off the IDLE reach, the far off the
      // swept one - see the build's note.
      const near = Math.max((built.idleReach ?? built.reach) / 200, 1e-4);
      // DISC13-C: the SCREEN's lens is the symmetric perspective it always
      // was (FP_FIELD_OF_VIEW vertical, pw/ph). Under a transform the pass
      // renders the pixels of that lens's grid the moved rect shows on the
      // screen (fpFrameWindow) - columns past the lens's edges where the
      // rect left the screen bare, none where it hangs off - through the
      // matching window of the same lens, so no frame edge is inside the
      // screen to cut the arm. A rect with no area shows nothing, as its
      // composite did.
      const far = built.reach * 4;
      const hh = near * Math.tan(FP_FIELD_OF_VIEW / 2);
      const hw = hh * (pw / ph);
      const W = canvas.clientWidth || canvas.width, H = canvas.clientHeight || canvas.height;
      const rect = screenTransform ? screenTransform({ x: 0, y: 0, w: W, h: H }) : null;
      if (rect && !(rect.w > 0 && rect.h > 0)) return false;
      const win = rect ? fpFrameWindow(rect, W, H, pw, ph, edge) : null;
      const fw = win ? win.nx : pw, fh = win ? win.ny : ph;   // the frame the pass renders
      const px = (2 * hw) / pw, py = (2 * hh) / ph;   // one frame pixel on the near plane
      const proj = win ? frustum(-hw + win.k0 * px, -hw + (win.k0 + fw) * px, hh - (win.r0 + fh) * py, hh - win.r0 * py, near, far) : perspective(FP_FIELD_OF_VIEW, pw / ph, near, far);
      // MAC-P: the room's own light on the arm (render/renderer.js's
      // viewmodel borrow), off the SAME `flatLightAt` the classic sprites
      // take under MAC-I - one answer, both lanes. Null keeps the frame's
      // light exactly as it was, which is what the switch off means.
      const vmLight = fpLightingOn() ? (renderer.flatLightAt?.() ?? null) : null;
      // MAP3: what this frame composed with, so paperCorners() can put the
      // sheet's corners where the composite puts them. DISC13-C: through
      // the frame's own window, into the rect the composite lays it on.
      lastFrame = { model: NIF_TO_PASS, view, proj, rect: win ? win.dst : { x: 0, y: 0, w: W, h: H } };
      drewLast = true;
      mesh.handGlow = handGlowShown();   // HAND-WRAPS
      mesh.offWeaponGlow = offGlowShown();   // TWO-HANDS: the left blade's own
      mesh.weaponGlow = glowShown();   // WEAPON-GLOW1
      mesh.glowUnit = glowUnit(ph);   // AUDIT WEAPON-GLOW MW-8: the LENS's rows - a Weapon Widget scale grows the outline with the arm
      const tex = renderer.renderCharacterSprite(mesh, NIF_TO_PASS, proj, view, fw, fh, { lensLocal: true, viewmodelLight: vmLight });   // VC5 review: lens-local - no cloud deck on the arm   // DISC13-C: fw x fh - the grid the screen shows
      // WW1: Weapon Widget's channels move the composite as they move the
      // classic sprite - a screen-space rect in place of the fullscreen
      // overlay when a transform is set, the same alpha cut either way
      // (the overlay samples v from 0 at the bottom; drawScreenQuad's dst
      // is top-left, so its v runs from the top: 1 - fh/RT down to 1).
      // DISC13-C: the rect is the frame window's, which covers the screen
      // and slides with the widget's own sub-pixel position.
      const seeThrough = ghostAlpha();   // the toybox's ghost: my own arms see-through
      if (win) {
        if (seeThrough < 1) renderer.drawScreenQuad(tex, win.dst, { u0: 0, v0: fh / edge, u1: fw / edge, v1: 0 }, [1, 1, 1, seeThrough], { blend: true });
        else renderer.drawScreenQuad(tex, win.dst, { u0: 0, v0: fh / edge, u1: fw / edge, v1: 0 });
        return true;
      }
      renderer.drawScreenOverlayQuad(tex, pw / edge, ph / edge, seeThrough);
      return true;
    },

    /**
     * MW-D24: THE VIEW SWITCH, the port's setViewMode + forceStateUpdate
     * (npcanimation.cpp:295-317; character.cpp:2798). The camera machine
     * only crosses the first-person boundary when upperBodyReady() - the
     * reference queues otherwise (camera.cpp:225-232) - so by the time
     * this runs the machine is in a stable state (None or
     * WeaponEquipped) and the re-derivation is exactly a force refresh:
     * the action slot empties ("Changing the view will stop all playing
     * animations") and the stance re-resolves on the new rig's sources.
     * A forced switch during draw or sheathe settles the interrupted transition.
     */
    setViewMode(mode) {
      const want = mode === 'third' ? 'third' : 'first';
      if (want === viewMode) return true;
      if (want === 'third' && standIn) return false;   // BEAST-SELF: no Morrowind body for a beast - refused, and no refusal on the card
      if (want === 'first' && (built?.creature || built?.worldModelOnly || built?.measureWorldHands)) return false;   // World-only rigs have no first-person geometry.
      if (want === 'third' && !(thirdBuilt && thirdBuilt.ok)) {
        notes.push(`view: no third-person body - ${thirdBuilt ? `${thirdBuilt.stage}: ${thirdBuilt.error}` : 'not built'}`);
        return false;
      }
      viewMode = want;
      actionState = null; actionSource = null; attackType = null; holdWindUp = false;
      blowType = null; attackHand = null;   // AUDIT MIXED-PAIR L3-7: the blow the switch cut takes its hand's group with it (refreshWeaponGroup below)
      // TWO-HANDS AUDIT: each rig's carry starts afresh - the rig now drawn was not drawn in the other view, so there is
      // nothing on the screen for a composition change to carry from (a carry kept across the switch eased the arms in
      // from where they stood when the player LEFT this view); a fresh carry takes its first composition as it stands
      mirrorCarry.first = {}; mirrorCarry.third = {};
      resetMovement();
      resetJump();   // MW-D39: the clip state came from the OTHER rig's sources; the next frame re-derives
      if (upper === UPPER_BODY.Equipping || upper === UPPER_BODY.Unequipping) {
        // The wheel waits for a stable pose, but the forced POV key cuts the old rig's
        // animation immediately. Its pending attach/detach key can no longer fire.
        weaponShown = upper === UPPER_BODY.Equipping;
        stepUpper();
      } else if (upper !== UPPER_BODY.None && upper !== UPPER_BODY.WeaponEquipped) {
        upper = weaponShown ? UPPER_BODY.WeaponEquipped : UPPER_BODY.None;
      }
      refreshWeaponGroup();
      resetIdle();
      refreshTorch(true);   // MW-D51: the torch clip came from the OTHER rig's sources too
      return true;
    },
    viewMode: () => viewMode,
    /** IG4: follow-camera mode - the shipped default. See the module
     *  head above createFpArm; the pause card's toggle flips it live. */
    followCamera: () => followCam,
    /** WW1: the rig sets the weapon widget's transform over the composite (null: the fullscreen overlay). */
    setScreenTransform(fn) { screenTransform = typeof fn === 'function' ? fn : null; },
    /** MW-GUN-FEEL: the gun's kick and reload for the next first-person draw (combat/gun/gunFeel.js armGunPose) - a pose
     *  that moves nothing is none. */
    setGunFeel(pose) { gunFeel = pose && (pose.pitch || pose.back || pose.down) ? { pitch: +pose.pitch || 0, back: +pose.back || 0, down: +pose.down || 0 } : null; },
    /** RIFLE-STANCE: the fight's own signal for a long gun's aim (weaponRig.js: a foe's harm on the player stands), every
     *  frame; a peer's body is never handed one - its own shots raise its aim. */
    setCombatReady(on) { rifleCombat = !!on; },
    /** RIFLE-STANCE: the long gun's hold as it stands - `{ w, ready, since }`. */
    rifleState: () => ({ ...rifle }),
    gunFeel: () => gunFeel,
    screenTransform: () => screenTransform,
    setFollowCamera(v) {
      followCam = !!v;
      try { appStorage()?.setItem(FOLLOW_CAMERA_KEY, followCam ? 'true' : 'false'); } catch { /* a full store still keeps the in-session choice */ }
      return followCam;
    },
    thirdActive,
    /** TORCH-VIS: whether the carried light is REALLY in this arm's hand this frame - `torchVisible()`, which is
     *  the reference's own three conditions at once: a Light resolved into the carried-left slot (a rig with no
     *  LIGH record, no attached mesh or no Shield Bone has none), the light lit, and the stance's carried-left
     *  visible. The weapon rig's draw ladder asks it before it lets a sheathed player through on this lane: the
     *  ENTITY knowing a light is equipped is not the same question, and answering the wrong one paints empty
     *  hands (a lantern, whose held art is the classic lane's alone, is exactly that case). `status()` has carried
     *  this as `torchShown` all along - this is the same read without building a thirty-field card for it. */
    torchShown: () => torchVisible(),
    /** Animation::upperBodyReady (animation.cpp:1846-1857), which is
     *  what the camera's queued-mode gate consults (camera.cpp:135):
     *  a stable stance, no action section in flight, no build in
     *  flight. */
    /**
     * WEAPON-FIRST (the owner, 2026-10-28: a weapon's FIRST equip "может достигать и 30 секунд", a second one quick):
     * what a first swap waits on is the weapon's own files - its meshes read out of the archives, its pictures decoded -
     * and nothing of it needs the hand. The pack hands the carried weapons over when it opens (and the rig when it
     * stands), and each is read and decoded beside the frames, one at a time, in the pool's ordinary line - so the click
     * finds it in hand. Once a weapon a standing rig; answers how many were warmed.
     */
    async prewarmWeapons(items) {
      if (!built || !built.ok || built.werewolf) return 0;
      const token = built;
      const seen = (token.prewarmed ??= new Set());
      const d = buildDeps || await loadRigDataSource();
      const archives = await d.loadMorrowindArchives();
      const gen = token.catalog?.gen ?? null;
      let warmed = 0;
      for (const item of items ?? []) {
        if (built !== token) break;
        const key = fpWeaponKey(item, false);
        if (seen.has(key)) continue;
        seen.add(key);
        const paths = weaponPartPaths({ weapon: item, hasAmmo: false, allWeapons: token.allWeapons, has: archiveHas(archives) });
        if (!paths.length) continue;
        try {
          await loadFromArchives(archives, paths);
          const pieces = [];
          for (const path of paths) {
            const arc = archives.find((a) => a.has(path));
            if (!arc || (typeof arc.loaded === 'function' && !arc.loaded(path))) continue;
            pieces.push(...flattenNif(parseNif(arc.get(path).slice())));   // the icon's own read (renderGroundMesh's preload)
          }
          await preloadArmTextures(pieces, archives, texGenOf(token, gen));
          warmed++;
        } catch { /* the swap reads it again and says why */ }
        await new Promise((r) => setTimeout(r, 0));
      }
      return warmed;
    },
    /** LOAD-STALL 3: is a build or a swap under way (the body queue waits on the player's - playerBuildHold.js)? */
    rigBusy: () => busy,
    upperBodyReady: () => !busy && !actionState
      && (upper === UPPER_BODY.None || upper === UPPER_BODY.WeaponEquipped),
    /** What the wheel may cross INTO: a body that refused keeps the
     *  player in first person with the reason on the card. */
    canThirdPerson: () => !standIn && !!(thirdBuilt && thirdBuilt.ok),
    /** MW-SHOULDER (player/mwCamera.js stepShoulder): third_person.lua's two questions of the actor (:89-92) - a weapon
     *  or a spell out (Actor.getStance), else swimming (Actor.isSwimming, the frame's motion bag) - or null. */
    shoulderStance: () => (spellReady || !sheathed ? 'combat' : camera?.()?.move?.swimming ? 'swimming' : null),
    /**
     * BEAST-SELF (2026-09-26, Mac: "You dont see your self transform less your in paperdoll style (morrowind models
     * need their vampire/werewolf forms)"): STAND ASIDE. Morrowind's data holds no beast for a Daggerfall lycanthrope,
     * so while the player is transformed the arm and the body draw nothing and the wheel has no body to cross into:
     * the first person is the classic claws (the weapon rig's own draw), the third Eye Of The Beholder's lycanthrope
     * (player/mwView.js's other lane) - what the transformed player without Morrowind data sees, and what everyone
     * else already sees. The rig keeps stepping (ready() is untouched), so the arm is there again at once when the
     * player turns back. Set by the weapon rig from the curse every frame; answers whether it changed.
     * SHADOW-FANG (the merge): Bloodmoon's wolf is the one Morrowind beast (WEREWOLF1, setWerewolf) - while it is what
     * stands for a werewolf the rig does not stand aside; the weapon rig asks wolfStanding().
     */
    setStandIn(v) { const was = standIn; standIn = !!v; return was !== standIn; },
    standingIn: () => standIn,
    /** SHADOW-FANG (the merge): whether the rig standing is Bloodmoon's wolf - built, and built as the wolf. */
    wolfStanding: () => !!(built && built.ok && built.werewolf),
    /** SHADOW-CLOAK: THE BODY'S BONES WHERE THEY STAND THIS FRAME - each named bone's origin in the third-person body's
     *  own frame, [right, up, forward] in metres from its feet (drawThird places that frame in the world by its feet and
     *  yaw: the rig's x is its right, y its forward and z up, the race's weight across and height up), null for a bone its
     *  skeleton lacks; null whole while no third-person body is posed (first person, a stand-in, nothing built). The pose
     *  it was last DRAWN in (drawnArm, drawnMats), so a host that poses again before its auras are drawn (the dungeon's) never
     *  hands a cape the next frame's. Do not keep it: the next pose answers anew. */
    thirdBones(names) {
      if (!thirdActive() || !thirdBuilt) return null;
      const arm = thirdBuilt.arm, drawn = drawnArm === arm ? drawnMats : null;   // the pose it was drawn in, while it is this arm's
      return armBonesInBody(drawn ? { skeleton: arm.skeleton, mats: drawn } : arm, names, built && built.raceScale);
    },

    /** MW-D34: the race's HEIGHT factor (adjustScale's z, npc.cpp:1127/
     *  1134), which is what the camera's focal height rides - the
     *  tracked node sits on the scaled actor. mwViewFrame passes it so
     *  no host re-derives the seam (MW-D25's law). */
    raceHeightScale: () => (built && built.ok && built.raceScale ? built.raceScale.height : 1),
    /** MWNPC9: a creature's own standing height in metres (its build's measure), null for a person - who is the capsule. */
    bodyHeight: () => (built && built.ok && built.creature && built.creature.height > 0 ? built.creature.height : null),

    /**
     * MW-D24: THE THIRD-PERSON DRAW - the body composited into the world
     * through the pixelize standard (drawRigSpriteBox, the same law the
     * voxel foes ride; BODY-CROP: drawBodyPicture, the main camera's own
     * picture of it, unless a card is asked for). The assembly is in Morrowind's Z-up units; the
     * model matrix stands it at the player's feet with the player's
     * heading and ONE scale, the reference's own unit bridge
     * (constants.hpp:10) - a Morrowind body is 1.83m tall in this
     * port's meters because that is what 128 units IS, not because it
     * was fitted to anything.
     *
     * Yaw: the port's world forward is [sin yaw, 0, cos yaw]; a
     * Morrowind actor faces +Y in model space, which Rx(-90) sends to
     * -Z... so the rig needs an extra half-turn to face the player's
     * forward, folded into the yaw term below and pinned by the probe's
     * facing layer rather than trusted.
     *
     * MW-D34, THE MEASURED CHIRALITY (mwArmProbe L5b, through the REAL
     * composite - MW-D23's law): this pass composites through the
     * WORLD's lens, which is mirrorProjectionX (dungeon.js:"const kb = keyboardLook" et al.),
     * and the port's world convention puts the player's RIGHT at +X at
     * yaw 0 (motor.js:"if (this.riding === was)") - a LEFT-handed convention the mirror turns
     * into correct screen imagery. A right-handed NIF actor placed with
     * a pure rotation therefore reads MIRRORED on screen (measured:
     * sword ink Δleft 1701 vs Δright -127 with the motor's +X anchor
     * projecting screen-right). The -u on the local x axis is the SAME
     * basis adaptation every Daggerfall asset already carries via that
     * mirror: it puts the actor's right hand at the motor's right
     * (+X), and through the lens, on SCREEN-RIGHT - where the FP pass
     * (chirality-true by MW-D23's measurement) already shows it.
     * Winding is safe: drawCharacter disables CULL_FACE.
     */
    drawThird(canvas, { proj, view, eye, feet, yaw, hitFlash = 0, conceal = null, grow = 1, up = null, fx = null, cast = false, anchored = false, horse = null, who = 'npc' }) {   // MWNPC5: `fx` a foe's tells (renderer.js drawCharacterSpriteQuad); MWNPC16: `cast` - the body's own shadow (AUDIT MWNPC16-18 A3: `anchored` one that never walks); COATS3D: `horse` the one under the body
      if (!thirdActive() || !canvas || !feet) return false;
      const t = thirdBuilt;
      // AUDIT OW3 J6: `grow` - the travel view's OW-BIG, the body drawn that many times its size ABOUT ITS FEET (the root
      // trs stands MW 0,0,0 on them at any scale), its box and so its picture with it; 1 everywhere else
      const u = thirdUnit(grow);
      // MW-D34: adjustScale on the rendered body (npc.cpp:1124-1135):
      // x,y take the race's WEIGHT, z its HEIGHT. In this frame the
      // local x/z pair is the MW horizontal (side/forward through
      // Rx(-90)) and local y is the MW vertical.
      const rs = (built && built.raceScale) || { weight: 1, height: 1 };
      const model = thirdModel(feet, yaw, grow);   // MWNPC16: one home with castThird's
      lastThirdModel = model;   // AUDIT FIELD-GUN-MW F2: the body's frame, for the muzzle behind the camera
      drawnArm = t.arm; drawnMats = t.arm.mats;   // SHADOW-CLOAK (AUDIT): the pose this body was drawn in
      // The box the sprite law needs, measured off the POSED pieces in
      // MW axes and mapped: MW z is world up, MW x/y are the horizontal
      // pair. The azimuth-safe half-width holds under yaw for free,
      // exactly as the voxel rigs' does.
      // AUDIT MWBODY A4: the POSED assembly's own bounds (poseAssembly sets
      // them every step) - the per-piece table walked every vertex again
      // per frame, and per body once the peers stood in the same pass.
      // PR-BOW1 (2026-09-24, player report: "Equipping a bow enlarges
      // your character"): and only over what the pass DRAWS - the ranges
      // rule 57 left shown, off the per-range boxes the upload folded
      // (visibleRangeBounds). A sheathed blade, the holster twin, an
      // arrow off the string and an unlit torch are hidden, not removed,
      // and the assembly's fold still counted them. The assembly's fold
      // stands in when nothing drawn has a box.
      const box = thirdBox();   // AUDIT 68: poseAssembly's own fold, over the pieces, when nothing drawn has a box
      if (!box) return false;
      const { minX, minY, minZ, maxX, maxY, maxZ } = box;
      // WEAPON-GLOW1: the weapon's glow on the body's own picture; its outline's room is the picture's pad, in texels
      // (render/characterSprite.js drawRigSpriteBox `glowLook` - AUDIT WEAPON-GLOW MW-3)
      const glow = glowShown();
      thirdMesh.weaponGlow = glow;
      const glowLook = glow ? glow.look : null;
      // TWO-HANDS: the left blade's own, and the picture's pad room for both outlines (drawRigSpriteBox takes the larger)
      const offGlow = offGlowShown();
      thirdMesh.offWeaponGlow = offGlow;
      const handGlow = handGlowShown();   // HAND-WRAPS: the fists' own, padded as a blade's
      thirdMesh.handGlow = handGlow;
      const halfH = ((maxZ - minZ) * u * rs.height * THIRD_PERSON_HEIGHT_SCALE) / 2;
      const halfW = (Math.hypot(maxX - minX, maxY - minY) * u * rs.weight * THIRD_PERSON_HORIZONTAL_SCALE) / 2;
      // MW-TP-GROUND: use the same foot correction for BOTH render paths.
      // Previously only the close/pitched 3D path grounded the posed mesh;
      // the distance/angle-dependent sprite path kept the uncorrected matrix.
      // That made the feet jump vertically when the camera crossed the path
      // switch, even though the pose and actor feet had not changed.
      const body = visibleRangeBounds(thirdMesh.ranges, thirdBodyBox, CARRIED_SLOTS);
      // Capture support height only from a standing pose, then keep it stable through
      // the gait. Recomputing it from every animated frame makes the root bounce as
      // the feet alternately rise and fall. Until a standing pose is seen, retain the
      // current bound so first-frame rendering still has a valid ground correction.
      if (playerAppearance && body && thirdGroundMinZ == null && !movementState && !jumpState) thirdGroundMinZ = body.minZ;
      // MW-TP-GROUND-NPC: NPCs do not necessarily get a standing frame before
      // they start walking. Latch their first posed support height once instead
      // of feeding each animated frame's changing leg minimum back into the root
      // transform; that feedback makes the feet/pelvis bob and the legs appear to
      // twitch, especially from a low upward camera angle.
      if (!playerAppearance && body && thirdGroundMinZ == null) thirdGroundMinZ = body.minZ;
      const supportMinZ = thirdSupportZ(body);
      const groundedModel = !horse && body && Number.isFinite(supportMinZ) ? groundThirdPersonModel(model, supportMinZ, feet[1]) : model;
      const center = transformPoint(groundedModel, (minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);
      // MWNPC16: the shape it casts, where it is asked (an NPC's lane - net/peer/peerBodies.js `casts`, which never asks it of a
      // body the travel view grows: OW-BIG's law, no giant's shadow), at its size (MWNPC10's boss stands larger, and casts
      // so); never a veiled body's - a concealed foe and a ghost cast nothing, as their flats never did
      if (cast && !conceal && renderer.recordShadowBody) castBody(groundedModel, center, halfW, halfH, anchored);
      const meshesReady = modGroupReady('bodies');
      if (meshesReady && !conceal) {
        if (horse?.mesh && horse.model && horse.box) drawHorsePixelated(renderer, horse.mesh, horse.model, horse.box);
        const rows = charPixelRows(who);
        // Full-resolution NPCs go straight to the world mesh, without projecting a sprite or constructing screen corners.
        if (who !== 'player' && !(rows > 0)) {
          renderer.drawCharacter(thirdMesh, groundedModel);
          return true;
        }
        const draws = [{ mesh: thirdMesh, model: groundedModel }];
        const corners = boxCorners(box, (x, y, z) => transformPoint(groundedModel, x, y, z));
        if (who === 'player') {
          // The live rig has no mesh bounds. Use the posed world-space box so only lights that reach it replay the body.
          castSphere[0] = center[0]; castSphere[1] = center[1]; castSphere[2] = center[2];
          castSphere[3] = 0;
          for (const [x, y, z] of corners) castSphere[3] = Math.max(castSphere[3], Math.hypot(x - center[0], y - center[1], z - center[2]) + 1e-4);
          drawPixelatedCharacters(renderer, draws, rows, corners, (d) => renderer.drawCharacter(d.mesh, d.model, castSphere));
        } else {
          drawPixelatedCharacters(renderer, draws, rows, corners);
        }
        return true;
      }
      const padLooks = offGlow || handGlow ? [glowLook, offGlow?.look, handGlow?.look].filter(Boolean) : glowLook;
      // PR-BOW1: THE PICTURE IS OF THE BODY. The sprite is true world
      // size, so its size on screen is set by where its quad stands -
      // and that was the box centre, which is not the body: a longsword
      // on the weapon bone moved it a third of a metre off the actor,
      // away from a camera behind him, and drew him ~10% small; a bow,
      // gripped mid-stave, a few centimetres - so a bow "enlarged" the
      // character. The picture is now taken along the eye's ray to the
      // actor's own axis (MW x = y = 0, the root trs puts at `feet`) at
      // the BODY's mid-height - the drawn ranges less CARRIED_SLOTS, so
      // gear moves neither coordinate; the whole box when no body range
      // is drawn - and stood so that point lands on itself
      // (characterSprite.js drawRigSpriteBox's `anchor`): the box is the
      // window, never the size. Every host's body and every peer's draws
      // through here.
      // MWHEAD-LEVEL: aim the sprite camera at the upper body/head, not the torso midpoint.
      // When the third-person camera gets close, aiming at the midpoint creates a steep downward
      // ray from the player's eye to the NPC's chest. The camera-facing card then leans with that
      // ray and makes the head visually collapse toward the shoulders. Keep the aim near head
      // height so close-range viewing preserves the familiar eye-level silhouette without scaling
      // the model or distorting its skeleton. Use the body-only bounds so carried weapons cannot
      // move this point.
      const anchor = transformPoint(groundedModel, 0, 0, body
        ? body.minZ + (body.maxZ - body.minZ) * 0.88
        : minZ + (maxZ - minZ) * 0.88);
      // MW-D43b: the body is a Morrowind MESH, so it takes the arm's
      // dial, not the sprite standard - the same fix MW-D43 made for
      // the first-person pass and missed here (MW-DETAIL: the viewer's
      // dial now, mwModelPixel). BODY-CROP: the picture is the main
      // camera's own, cut to the body's window (drawBodyPicture), so the
      // anchor only sets the quad's depth there; it lands the card as
      // above under the Billboard Look and the travel view's lean.
      // INVIS-LOOK: `conceal` a concealed peer's draw (ECV1's visual, net/peer/peerBodies.js drawVeiled) - the quad blends.
      // AUDIT OW4 J6: `up` the travel view's leaned vertical (player/mwView.js, face.up) - the quad leans with the flats and
      // the sprite lane's body, so the picture taken down the pitched ray is not foreshortened a second time
      // COATS3D: ASTRIDE, ONE PICTURE. `horse` ({ mesh, model, box } - world/horseRig.js, stepped this frame) is drawn in
      // the body's own picture, under the same depth: the window grows to hold the horse's box as well, and the picture
      // is OF the horse - its middle is the anchor, so the figure is the rider on it, sized where the horse stands
      // MW-TP-MESH-ALL: non-concealed Morrowind actors and mounts stay on
      // the posed world mesh at every distance. Sprite composition is reserved
      // for effects such as concealment, whose fade is implemented in that pass.
      // MW-TP-MESH-ALL: Morrowind actors use their posed mesh at every distance and pitch.
      // The old distance/pitch LOD switched between a perspective mesh and a camera-facing
      // sprite. Around the threshold, leg depth and grounding visibly popped; at distance,
      // the sprite's finite render target made skin and limbs pixelate. Do not switch
      // representations based on camera position: keep the exact same skinned pose.
      // Mounted pairs must stay in one representation too. Draw the horse first, then the
      // rider with its grounded model, rather than baking both into a camera-facing card.
      // CHAR-PIX1: through the pixel pass, at the player's dial or everyone else's (render/charPixelLayer.js).
      if (!meshesReady) {
        const fallbackBox = horse?.box ? spriteBoxUnion({ center, halfW, halfH }, horse.box) : { center, halfW, halfH };
        drawBodyPicture(renderer, canvas, thirdMesh, groundedModel, { ...fallbackBox, anchor: horse?.box?.anchor ?? anchor, hitFlash, conceal, up, fx, ...(horse?.mesh ? { also: [{mesh:horse.mesh,model:horse.model}] } : {}), glowLook: padLooks }, proj, view, eye);
        return true;
      }
      // Concealment still uses the sprite compositor because its dissolve/fade contract
      // is implemented there. This is an explicit effect path, not a camera-distance LOD.
      if (horse && horse.mesh && horse.model && horse.box) {
        const u = spriteBoxUnion({ center, halfW, halfH }, horse.box);
        drawRigSpriteBox(renderer, canvas, thirdMesh, groundedModel, { ...u, anchor: horse.box.anchor, hitFlash, conceal, up, fx, also: [{ mesh: horse.mesh, model: horse.model }], glowLook: padLooks }, proj, view, eye, MW_THIRD_PERSON_PIXEL);
        return true;
      }
      drawRigSpriteBox(renderer, canvas, thirdMesh, groundedModel, { center, halfW, halfH, anchor, hitFlash, conceal, up, fx, glowLook: padLooks }, proj, view, eye, MW_THIRD_PERSON_PIXEL);   // HITFLASH1: a struck peer's body flashes
      return true;
    },

    /** MWNPC16: A BODY OUT OF THE VIEW STILL CASTS INTO IT - SHADOW-REACH's law for the flats (an NPC's billboard the view
     *  cull rejected was recorded for the maps alone), kept for the body that stands where it stood: at `feet` facing
     *  `yaw`, in the pose its skin last took (a body out of the view skins nothing - WB9h), recorded only where its
     *  sphere reaches a map this frame draws (renderer.shadowReachSphere), `grow` times its size as drawThird's. Answers
     *  whether it was recorded. AUDIT MWNPC16-18 N3: asked first of a sphere about its FEET that holds the box's own
     *  wherever the yaw turns it (the box's reach plus its middle's distance from the feet) - the matrix and the middle
     *  are made only for a body that may reach, never a frame's garbage for each body standing out of every map.
     *  `anchored` drawThird's. */
    castThird({ feet, yaw, grow = 1, anchored = false }) {
      if (!thirdActive() || !feet || !renderer || !renderer.recordShadowBody) return false;
      const box = thirdBox();
      if (!box) return false;
      const rs = (built && built.raceScale) || { weight: 1, height: 1 };
      const u = thirdUnit(grow);
      const { minX, minY, minZ, maxX, maxY, maxZ } = box;
      const halfH = ((maxZ - minZ) * u * rs.height * THIRD_PERSON_HEIGHT_SCALE) / 2;
      const halfW = (Math.hypot(maxX - minX, maxY - minY) * u * rs.weight * THIRD_PERSON_HORIZONTAL_SCALE) / 2;
      const reach = renderer.shadowReachSphere;
      const supportZ = thirdSupportZ(null) ?? thirdSupportZ(visibleRangeBounds(thirdMesh.ranges, thirdBodyBox, CARRIED_SLOTS));
      const mid = Math.hypot(((minX + maxX) / 2) * u * rs.weight * THIRD_PERSON_HORIZONTAL_SCALE, ((minY + maxY) / 2) * u * rs.weight * THIRD_PERSON_HORIZONTAL_SCALE, ((minZ + maxZ) / 2 - (supportZ ?? 0)) * u * rs.height * THIRD_PERSON_HEIGHT_SCALE);
      if (reach && !renderer.shadowReachSphere(feet[0], feet[1], feet[2], Math.hypot(halfW, halfH) + mid)) return false;
      const rawModel = thirdModel(feet, yaw, grow);
      const model = groundThirdPersonModel(rawModel, supportZ, feet[1], true);
      const center = transformPoint(model, (minX + maxX) / 2, (minY + maxY) / 2, (minZ + maxZ) / 2);
      if (reach && !renderer.shadowReachSphere(center[0], center[1], center[2], Math.hypot(halfW, halfH))) return false;
      castBody(model, center, halfW, halfH, anchored);
      return true;
    },

    /** MW-D38: THE ITEM ICON - a Daggerfall item's Morrowind GROUND
     *  mesh, the thing Morrowind itself draws for an icon and a dropped
     *  item, rendered under a three-quarter ortho camera as an image.
     *  Resolves through the ONE item map (weapon type + material, armor
     *  template + material, garment name + dye), so an icon and the
     *  worn piece are the same record. Synchronous: the catalog is the
     *  build's, the parse and the decode are in-memory, the render is
     *  one sprite pass - and the pack can ask per tile without an
     *  onReady dance. Null when no build stands or nothing resolves:
     *  the classic icon stands (never traps). Cached per record, size
     *  and dye per data generation. */
    modelCatalog() { return built && built.ok ? built.catalog : null; },   // MODEL-LOOKS: the records the 3D tab offers (systems/modelLooks.js)
    itemIcon(item, { size = 96, cloakLook = null, shieldLook = null, force = false } = {}) {
      if (!force && !getPref('morrowind3dInventoryIcons')) return null;
      if (!(built && built.ok && built.catalog && renderer) || !item) return null;
      const cat = built.catalog;
      // MW-LOAD: the door above. A lazily opened archive holds none of
      // what this getter reads until it is asked to; the first ask kicks
      // those loads and answers null, and the repaint the kick triggers
      // asks again with everything in hand.
      const askKey = `${cat.gen}:${itemOwnStyle(item) ?? ''}:${modelLookFor(item) ?? ''}:${item.group ?? ''}:${item.templateIndex}:${item.material ?? ''}:${item.dye ?? ''}:${cloakLook ?? ''}:${shieldLook ?? ''}`;
      if (archivesAreLazy(cat.archives) && !iconReady.has(askKey)) {
        preloadIcon(cat, item, askKey, cloakLook, shieldLook);
        return null;
      }
      const dye = (item.group === 'MensClothing' || item.group === 'WomensClothing') ? String(item.dye ?? 0) : '';
      const rec = iconRecordOf(cat, item, cloakLook, shieldLook);
      if (!rec || !rec.model) return null;
      const ckey = `${cat.gen}:${rec.id}:${rec.model ?? ''}:${size}:${dye}`;
      if (ITEM_ICON_CACHE.has(ckey)) return ITEM_ICON_CACHE.get(ckey);
      let img = null;
      try {
        // MW-LOAD: covered by preloadIcon above on a lazy archive, and
        // resident by construction on every other kind.
        const path = `meshes/${rec.model}`;
        const arc = cat.archives.find((a) => a.has(path));
        if (arc) img = renderGroundMesh(arc.get(path).slice(), cat.archives, cat.gen, size);
      } catch { img = null; }
      ITEM_ICON_CACHE.set(ckey, img);
      return img;
    },

    /** MW-MOUNT (Mac: "Morrowind models if activated should show" - the
     *  house's hung weapons and displayed armour): A DISPLAYED ITEM'S
     *  MORROWIND PICTURE. The icon's own record (the one item map:
     *  weapon type + material, armour template + material - so a
     *  Daedric cuirass is Morrowind's daedric one), its ground mesh
     *  rendered FACE-ON at its own size (mountFrame) rather than the
     *  icon's three-quarter view, since it hangs flat on a surface:
     *  `{ key, image, w, h }`, `w`/`h` in metres, or null - no build
     *  stands, nothing resolves, or the file will not read - and the
     *  classic picture stands. Asynchronous where the icon is not: it
     *  loads what a lazy archive has not (the mesh, then the textures
     *  the parse names) before it renders. Cached per record and size
     *  per data generation, with the icons. */
    async mountPicture(item, { px = 256 } = {}) {
      if (!getPref('morrowind3dInventoryIcons')) return null;
      if (!(built && built.ok && built.catalog && renderer) || !item) return null;
      const cat = built.catalog;
      const stamp = api.mountPictureStamp();   // AUDIT DYE-ICON 4: what the picture is good for - the host's own question
      const rec = iconRecordOf(cat, item);
      if (!rec || !rec.model) return null;
      const ckey = `mount:${cat.gen}:${rec.id}:${px | 0}`;
      if (ITEM_ICON_CACHE.has(ckey)) return ITEM_ICON_CACHE.get(ckey);
      const path = `meshes/${rec.model}`;
      await loadFromArchives(cat.archives, [path]);
      const arc = cat.archives.find((a) => a.has(path));
      if (!arc || (typeof arc.loaded === 'function' && !arc.loaded(path))) return null;
      let pic = null;
      try {
        const bytes = arc.get(path).slice();
        const pieces = flattenNif(parseNif(bytes.slice()));
        await preloadArmTextures(pieces, cat.archives, cat.gen);   // what renderGroundMesh's collectArmTextures reads
        if (api.mountPictureStamp() !== stamp) return null;   // the build went, or another generation landed, under the load: the host asks again (AUDIT DYE-ICON 4: by the stamp - a rebuild on the same data leaves it, and this picture, good)
        // AUDIT DYE-ICON r3 2: a texture whose bytes never came (a read that failed) would be drawn as the warning and
        // was kept with the picture for the generation - one blip, a magenta mount until the data changed. None now,
        // nothing kept (the mesh's own failed load above answers so): the pack's picture hangs, the next ask loads again
        if (texturesUnread(pieces, cat.archives, cat.gen)) return null;
        pic = renderGroundMesh(bytes, cat.archives, cat.gen, px, { face: true });
      } catch { pic = null; }
      if (pic) pic.key = ckey;
      ITEM_ICON_CACHE.set(ckey, pic);
      return pic;
    },

    groundLootModel(item, decorModel = null) {
      const owner = groundLootOwner;
      if (!owner) return Promise.resolve(null);
      const stamp = () => groundLootOwner === owner ? api.mountPictureStamp() : null;
      const generation = stamp();
      return loadGroundLootModel(item, built?.ok ? built.catalog : null, owner.renderer, {
        iconRecordOf, loadFromArchives, flattenNif, parseNif, preloadArmTextures, texturesUnread,
        NIF_TO_PASS, packFpArm, collectArmTextures,
        stamp,
        hangRangeTextures: (ranges, textures) => hangRangeTextures(owner.renderer, ranges, textures),
        releaseGpu: mesh => releaseMeshResources(owner.renderer, mesh),
      }, decorModel).then(model => {
        if (!model || stamp() === generation) return model;
        model.release();
        return null;
      });
    },

    /** MW-MOUNT: the stamp a displayed item's picture is good for - the
     *  build's data generation while one stands, else null. A host that
     *  hangs pictures asks again when it changes (a build landed, the
     *  data went): the room's mounts turn Morrowind, or back. AUDIT
     *  DYE-ICON 4: the generation, as a string (a store without one - a
     *  test's deps - still stands a build), never the catalogue object:
     *  every build makes a new one, setWorn's rebuild on any change of
     *  armour or clothing among them, so the host re-hung every mount on
     *  each (a frame with none drawn), and kept the last catalogue - its
     *  records and archives - alive after Remove data. */
    mountPictureStamp() { return built && built.ok && built.catalog ? String(built.catalog.gen) : null; },

    /** MW-D36: THE FIGURE - the third-person body as an image for the
     *  enhanced inventory's panel. Same pieces, same textures, same
     *  race scale as drawThird, framed full-height under a front ortho
     *  camera at the yaw asked for (0 = facing the viewer). Returns
     *  {width, height, data} or null when no third-person body stands -
     *  the panel then keeps the classic doll (never traps). Display
     *  only by Mac's decision: unequip stays with the item list. */
    figure({ yaw = 0, height = 384, force = false, neutral = false, bodyProportions = null, stableFrame = false } = {}) {
      // The editor explicitly asks for a preview; do not let the inventory-display preference
      // suppress it. The built rig and renderer are still required below.
      if (!force && !getPref('morrowind3dPaperDoll')) return null;
      // AUDIT 33 F1: a built body, not an ACTIVE wheel - the inventory
      // is opened from first person, where the wheel is off.
      if (!(built && built.ok && thirdBuilt && thirdBuilt.ok && renderer)) return null;
      const t = thirdBuilt;
      // PX32 (Mac: the 3D paperdoll "sometimes shows in your last
      // animated state"): THE PORTRAIT POSES ITSELF. poseAssembly for
      // this body runs in ONE place - stepUpper's `viewMode === 'third'`
      // arm - and the inventory is opened from FIRST person, where that
      // arm never runs. So figure() uploaded whatever bone matrices
      // happened to be in t.arm from the last time the wheel was in
      // third person, or from the build if it never was. Not a stale
      // frame: a stale SESSION.
      //
      // MF1 (Mac: the model in the inventory "takes time to ... change
      // stances and is just overall clunky"): THE PORTRAIT STANDS.
      // PX32 posed the body at the wheel's live playhead, and in first
      // person that playhead is a FIRST-PERSON clip: idleSource is the
      // .1st.kf, its trackMap the ARM's tracks, its time the arm's
      // time. The body took those tracks by bone name and stood in the
      // arm's pose - the hands held up before a camera - shifting with
      // the arm's idle loop and jumping on every rebuild, which is what
      // "changes stances" looks like from the chair. The body is posed
      // with ITS OWN sources now: the stance's idle (the DRAWN stance,
      // since a paperdoll holds what it carries - PX26) at that clip's
      // START, the standing frame Morrowind's own inventory doll holds.
      // Deterministic, so the panel's cache is exact and two renders of
      // one wardrobe are one picture.
      const pose = portraitPose(t, { neutral });
      // A portrait must be posed even when this race/rig has no named idle group.
      // Previously a null portraitPose skipped poseAssembly entirely, so sliders changed
      // saved values but the preview kept uploading the last unmodified mesh.
      thirdSkinReady(t, bodyProportions, true);   // MWV2-APPEARANCE: draft morphs require CPU skinning
      if (t.hipHang) t.hipHang.rot.set(PLUMB);   // HT-WAIST: a still portrait, a plumb lantern (stepHipSwing re-swings it)
      poseAssembly(t.arm, {
        tracks: pose?.source?.trackMap ?? null,
        sampleTrack,
        time: pose?.state?.startTime ?? 0,
        accumRoot: t.accumRoot,
        bodyProportions: playerAppearance && appearanceEditorEnabled() && modGroupEnabled('bodies') ? (bodyProportions && typeof bodyProportions === 'object' ? bodyProportions : getBodyMorphs()) : false,   // MWV2-APPEARANCE: editor draft or persisted player proportions
        mirror: portraitMirror(),   // TWO-HANDS AUDIT
        skin: true,   // portraits must apply CPU vertex morphs before upload
      });
      uploadThirdMesh(stepFittingCloth(t, stableFrame));
      // PX26 F1 (Mac: weapons and shields are not on the menu sprite):
      // THE FIGURE IS A PORTRAIT, NOT THE WORLD. The wheel hides the
      // weapon when it is sheathed - rule 57, right for a body standing
      // in the world - and the inventory panel inherited that, so the
      // sword you just equipped was invisible because you had not drawn
      // it. A paperdoll shows what you carry. The arrow still follows
      // its own shoot keys: a nocked arrow on a portrait is a pose, not
      // an inventory.
      for (const r of thirdMesh.ranges) {
        if (/^shield-back\b/i.test(r.slot ?? '')) r.hidden = true;   // portrait shows the carried shield in its hand, not the world stow mount
        else if (r.slot === 'weapon') r.hidden = false;
        else if (r.slot === 'offweapon') r.hidden = !(handsMode === 'dual' && t.offWeapon);   // TWO-HANDS AUDIT: the left hand's, while a pair is carried - never the last world frame's flag
        else if (r.slot === 'arrow') r.hidden = !arrowShown;
        else if (r.slot === 'torch') r.hidden = !torchLit;   // MW-D51: a portrait shows what you carry - the lit light, whatever the hand holds
        else if (r.slot === HIP_LIGHT_SLOT) r.hidden = !hipLit;   // HT-WAIST: and the lantern at the waist, lit
        else if (HOLSTER_SLOTS.includes(r.slot)) r.hidden = holsterHidden(r.slot, true, { arrowShown, tag: r.piece?.tag });   // WS1: the weapon is in the hand here, so the holster is empty; the scabbard and quiver show
      }
      const u = 1 / MW_UNITS_PER_METER;
      const rs = (built && built.raceScale) || { weight: 1, height: 1 };
      // The same body-vertex morphs are already applied by poseAssembly.
      // Keep the portrait transform limited to race scale and portrait framing.
      // Applying width/height here too made those controls act twice and
      // incorrectly scaled any attached geometry.
      // feet at the origin, facing the viewer: drawThird's +180 makes yaw
      // 0 face -Z in pass space, and the eye below sits on +Z.
      const yawDeg = (yaw * 180 / Math.PI) + 180;
      const model = multiply(trs(0, 0, 0, 0, yawDeg, 0,
        -u * rs.weight, u * rs.height, u * rs.weight), NIF_TO_PASS);
      // PR-BOW1b (2026-09-24): FRAMED ON WHAT IT DRAWS, AT THE BODY'S
      // SCALE - after the flags above, off the per-range boxes the upload
      // just folded (portraitWindow). It framed meshBounds over EVERY
      // piece, the hidden ones included (AUDIT 68 had moved it off
      // arm.bounds for a swap's sake; the ranges are the swap's too), at
      // the box's azimuth-safe width - so a held weapon shrank the body
      // in its cell. The window is what is drawn at this yaw, and no wider.
      const win = figureFraming(thirdMesh.ranges, model, figureBodyBox, stableFrame, portraitWindow, visibleRangeBounds, CARRIED_SLOTS);
      if (!(win && win.halfW > 0 && win.halfH > 0)) return null;
      // The framing module retains ordinary padding and fixes fitting scale.
      const halfH = win.halfH;
      const halfW = win.halfW;
      const ph = Math.min(CHAR_SPRITE_RT_SIZE, Math.max(2, Math.round(height)));
      const pw = Math.min(CHAR_SPRITE_RT_SIZE, Math.max(2, Math.round(ph * halfW / halfH)));
      const eye = [win.center[0], win.center[1], win.center[2] + 4];
      const view = lookAt(eye, win.center, [0, 1, 0]);
      return renderer.renderCharacterSpriteImage(thirdMesh, model, ortho(halfW, halfH, 0.1, 8), view, pw, ph, { softStudio: neutral });
    },

    /** PROFILE-SLOTS (bible/04-Characters/Aura-Armory.md section 10): THE PORTRAIT ON A STAGE - figure()'s body, posed and
     *  shown as it is there, its feet at the origin, drawn `width` by `height` by the camera `frame(bones)` answers for
     *  `names`' bones as posed (pass space - the model's; render/characterStage.js stageCameraOfBones). Answers the
     *  pixels with that camera (`proj`, `view`, `eye`) and the bones, so the stage's passes draw on the same body. Null
     *  where figure() is, or with no camera. */
    stage({ width = 320, height = 420, names = [], frame = (/** @type {any} */ _b) => null } = {}) {
      const t = posePortrait();
      if (!t) return null;
      const model = portraitModel(0);   // front on: its bones in the body's frame are the model's (armBonesInBody)
      const bones = armBonesInBody(t.arm, names, built && built.raceScale) ?? {};
      const cam = frame(bones);
      if (!cam?.proj || !cam.view || !cam.eye) return null;
      const ph = Math.min(CHAR_SPRITE_RT_SIZE, Math.max(2, Math.round(height)));
      const pw = Math.min(CHAR_SPRITE_RT_SIZE, Math.max(2, Math.round(width)));
      const img = renderer.renderCharacterSpriteImage(thirdMesh, model, cam.proj, cam.view, pw, ph);
      return img && { ...img, proj: cam.proj, view: cam.view, eye: cam.eye, bones };
    },

    status() {
      return {
        active: active(),
        reason: active() ? 'built' : reason,
        skeletonPath: built && built.skeletonPath,
        pieces: built && built.ok ? built.pieces : 0,
        rows: built && built.rows,
        notes: built && built.notes,
        binding: built && built.binding,
        weapon: built && built.ok ? built.weapon : null,
        // MW-FP-DIAG: distinguish a genuinely late NIF/texture swap from the animation's attach key.
        weaponSwapBusy: !!busy,
        ...sweeps.status,
        weaponSwapQueued: !!pendingWeapon,
        weaponFailed: built && built.weaponFailed ? String(built.weaponFailed) : null,
        weaponVisible: !!weaponShown,
        sheathed: !!sheathed,
        spellReady,                       // MW-D39
        casting: upper === UPPER_BODY.Casting,
        weaponInHand: weaponInHand(),     // MW-CAST1: the casting hands are empty
        unreadyAfterCast,                 // MW-CAST1: the spell went mid-cast - the stance drops at the cast's end
        raceScale: built && built.ok ? built.raceScale : null,
        worn: built && built.ok ? built.worn : null,
        face: built && built.ok ? built.face : null,
        esm: built && built.esm ? built.esm : null,
        cameraBone: built && built.ok ? built.cameraBone : null,
        reach: built && built.ok ? built.reach : null,
        idleReach: built && built.ok ? built.idleReach ?? null : null,   // MWNPC3: the near plane's - and a sweepless build's far plane too
        clip: built && built.ok ? { start: built.clip.startTime, stop: built.clip.stopTime } : null,
        // MW-D12: the card reports the ANIMATION state, because "built"
        // stopped being the whole question the moment there were two
        // clips and a machine between them. A frozen arm now has a name.
        idleGroup,
        weaponGroup,
        // MWNPC4: the reactions - the recoil playing, the death (held at its stop), and the frame's winner
        hit: hitState ? { group: hitState.group, time: hitState.time } : null,
        death: deathState ? { group: deathState.group, time: deathState.time, stop: deathState.stopTime } : null,
        dead,
        posedGroup,
        upper,
        upperName: UPPER_BODY_NAME[upper],
        weaponClock: weaponClockValue(),   // MW-BOW1: the time the weapon's own controllers read
        aimFactor,
        attackType,
        attackReversed: reversedNow(),   // MS1: the backhand in flight
        blow: blowPlan ? { ...blowPlan } : null,   // MW-PACE1: the machine's blow this one is paced to, and how far in
        castPlan: castPlan ? { ...castPlan } : null,   // MW-SHOT-PACE: the paced cast's clock and its end
        sneaking,
        sneakDelta: built && built.ok ? built.sneakDelta : null,
        weaponShown,
        arrowShown,
        arrow: built && built.ok ? built.arrow : null,
        // MW-D51: the carried light, on the card like the weapon.
        torch: built && built.ok ? built.torch : null,
        torchLit,
        torchShown: torchVisible(),
        torchGroup,
        torchSource: torchSource && torchSource.name,
        // HT-WAIST: the lantern at the waist, on the card beside the torch.
        hipLight: thirdBuilt && thirdBuilt.ok ? thirdBuilt.hipLight ?? null : null,
        hipLit,
        hipShown: hipVisible(),
        hipSwing: { fore: hipLantern.swing.fore, side: hipLantern.swing.side },
        motion: { ...motion.status(), legs: bodyWeight.legs() },   // BODY-MOTION; BLOW-LEGS
        loopsLeft: idleState && Number.isFinite(idleState.loopCount) ? idleState.loopCount : null,
        groups: built && built.ok ? built.groups : null,
        sources: built && built.ok ? built.sourcePaths : null,
        idleSource: idleSource && idleSource.name,
        actionSource: actionSource && actionSource.name,
        // MW-D26: the movement slot, on the card like the others.
        movementGroup,
        movementRate: movementState ? +movementRate.toFixed(3) : null,
        movementSource: movementSource && movementSource.name,
        // MW-D39: the jump slot, on the card like the others.
        jumpGroup,
        jumpKind,
        jumpSource: jumpSource && jumpSource.name,
        clipNotes: notes.slice(-6),
        time: actionState ? actionState.time : (idleState ? idleState.time : null),
        poseTime: actionState ? poseTime(actionState) : (idleState ? idleState.time : null),   // MS1: what the pose sampled
        frames,
        // MW-D24: which rig the machine is driving, and the body's own
        // build verdict - a refusal is a sentence on the card, exactly
        // like the arm's.
        viewMode,
        third: thirdBuilt
          ? (thirdBuilt.ok
            ? { ok: true, pieces: thirdBuilt.pieces, skeletonPath: thirdBuilt.skeletonPath,
                weapon: thirdBuilt.weapon, groups: thirdBuilt.groups ? thirdBuilt.groups.length : 0,
                offWeapon: thirdBuilt.offWeapon ?? null,   // TWO-HANDS AUDIT: the left hand's, on the body's own skeleton
                skin: thirdMesh ? (thirdMesh.skin ? 'gpu' : 'cpu') : null }   // MWNPC1: where the body's skin runs
            : { ok: false, stage: thirdBuilt.stage, error: thirdBuilt.error })
          : null,
      };
    },

    /** Probe readbacks. Every one runs THIS module's own code - a probe
     *  with its own copy measures the copy. */
    rows: () => (built && built.ok ? armPieceRows(built.arm.pieces).map((r) => ({ ...r })) : null),
    /** The GPU mesh, for the pins that have to see the RANGES - which
     *  piece is hidden, and that the list never changes length. */
    mesh: () => mesh,
    /** HT-WAIST: the third-person body's GPU mesh, mesh()'s twin - the pins that must see ITS ranges (the lantern
     *  at the waist is on this body alone). */
    figureFrameInfo: () => renderer?.frameInfo,
    thirdMesh: () => thirdMesh,
    // Read on demand by the lifecycle probe, outside frame timings.
    skinInfluenceMemory() {
      let bytes = 0, vertices = 0;
      for (const row of thirdSkin?.rows ?? []) {
        bytes += row.infE.byteLength + row.infW.byteLength + row.postE.byteLength;
        vertices += row.n;
      }
      return { bytes, vertices };
    },
    /** The build result, for pins that must pose the REAL assembly
     *  rather than a re-implementation of it. A probe with its own copy
     *  measures the copy. */
    built: () => built,
    trace({ dt = 0.2, steps = 40, loopCount = 2, group = null } = {}) {
      if (!built || !built.ok) return null;
      const s2 = resetClip(built.keys, group || idleGroup, { loopCount, loopFallback: true });
      if (!s2.ok) return null;
      const out = [];
      for (let i = 0; i < steps && s2.playing; i++) {
        advanceClip(s2, built.keys, dt, null);
        poseAssembly(built.arm, {
          tracks: built.tracks, sampleTrack, time: s2.time, accumRoot: built.accumRoot,
        });
        const rh = armPieceRows(built.arm.pieces).find((r) => r.bone === 'right hand');
        out.push({
          time: s2.time,
          playing: s2.playing,
          loopStartTime: s2.loopStartTime,
          loopStopTime: Number.isFinite(s2.loopStopTime) ? s2.loopStopTime : null,
          rightHandMaxX: rh && rh.bounds ? rh.bounds.maxX : null,
        });
      }
      return out;
    },
  };

  /** PROFILE-SLOTS: THE PORTRAIT POSED AND SHOWN - figure()'s and stage()'s one start (its laws are written where they
   *  stand). The third-person build, posed in its stance's first frame with what a paperdoll shows shown, or null where
   *  no body stands. */
  function posePortrait() {
    // AUDIT 33 F1: a built body, not an ACTIVE wheel - the inventory
    // is opened from first person, where the wheel is off.
    if (!(built && built.ok && thirdBuilt && thirdBuilt.ok && renderer)) return null;
    const t = thirdBuilt;
    // PX32 (Mac: the 3D paperdoll "sometimes shows in your last
    // animated state"): THE PORTRAIT POSES ITSELF. poseAssembly for
    // this body runs in ONE place - stepUpper's `viewMode === 'third'`
    // arm - and the inventory is opened from FIRST person, where that
    // arm never runs. So figure() uploaded whatever bone matrices
    // happened to be in t.arm from the last time the wheel was in
    // third person, or from the build if it never was. Not a stale
    // frame: a stale SESSION.
    //
    // MF1 (Mac: the model in the inventory "takes time to ... change
    // stances and is just overall clunky"): THE PORTRAIT STANDS.
    // PX32 posed the body at the wheel's live playhead, and in first
    // person that playhead is a FIRST-PERSON clip: idleSource is the
    // .1st.kf, its trackMap the ARM's tracks, its time the arm's
    // time. The body took those tracks by bone name and stood in the
    // arm's pose - the hands held up before a camera - shifting with
    // the arm's idle loop and jumping on every rebuild, which is what
    // "changes stances" looks like from the chair. The body is posed
    // with ITS OWN sources now: the stance's idle (the DRAWN stance,
    // since a paperdoll holds what it carries - PX26) at that clip's
    // START, the standing frame Morrowind's own inventory doll holds.
    // Deterministic, so the panel's cache is exact and two renders of
    // one wardrobe are one picture.
    const pose = portraitPose(t);
    thirdSkinReady(t, null, true);   // MWNPC1: posed on the CPU (its exact boxes frame it), drawn through the palette
    if (pose) {
      if (t.hipHang) t.hipHang.rot.set(PLUMB);   // HT-WAIST: a still portrait, a plumb lantern (the hip lantern's rider re-swings it)
      poseAssembly(t.arm, {
        tracks: pose.source.trackMap,
        sampleTrack,
        time: pose.state.startTime,
        accumRoot: t.accumRoot,
        mirror: portraitMirror(),   // TWO-HANDS AUDIT
      });
    }
    uploadThirdMesh(t);
    // PX26 F1 (Mac: weapons and shields are not on the menu sprite):
    // THE FIGURE IS A PORTRAIT, NOT THE WORLD. The wheel hides the
    // weapon when it is sheathed - rule 57, right for a body standing
    // in the world - and the inventory panel inherited that, so the
    // sword you just equipped was invisible because you had not drawn
    // it. A paperdoll shows what you carry. The arrow still follows
    // its own shoot keys: a nocked arrow on a portrait is a pose, not
    // an inventory.
    for (const r of thirdMesh.ranges) {
      if (/^shield-back\b/i.test(r.slot ?? '')) r.hidden = true;   // a portrait shows the carried shield in its hand, not the world stow mount
      else if (r.slot === 'weapon') r.hidden = false;
      else if (r.slot === 'offweapon') r.hidden = !(handsMode === 'dual' && t.offWeapon);   // TWO-HANDS AUDIT: the left hand's, while a pair is carried - never the last world frame's flag
      else if (r.slot === 'arrow') r.hidden = !arrowShown;
      else if (r.slot === 'torch') r.hidden = !torchLit;   // MW-D51: a portrait shows what you carry - the lit light, whatever the hand holds
      else if (r.slot === HIP_LIGHT_SLOT) r.hidden = !hipLit;   // HT-WAIST: and the lantern at the waist, lit
      else if (HOLSTER_SLOTS.includes(r.slot)) r.hidden = holsterHidden(r.slot, true, { arrowShown, tag: r.piece?.tag });   // WS1: the weapon is in the hand here, so the holster is empty; the scabbard and quiver show
    }
    return t;
  }
  /** PROFILE-SLOTS: the portrait's model at `yaw` (0 facing the viewer), feet at the origin, at the race's scale. */
  function portraitModel(yaw) {
    const u = 1 / MW_UNITS_PER_METER;
    const rs = (built && built.raceScale) || { weight: 1, height: 1 };
    // feet at the origin, facing the viewer: drawThird's +180 makes yaw
    // 0 face -Z in pass space, and the eye below sits on +Z.
    const yawDeg = (yaw * 180 / Math.PI) + 180;
    const model = multiply(trs(0, 0, 0, 0, yawDeg, 0, -u * rs.weight, u * rs.height, u * rs.weight), NIF_TO_PASS);
    return model;
  }
  return api;
}

export const fpArm = createFpArm({ playerAppearance: true });
setPlayerBusyProbe(() => fpArm.rigBusy());   // LOAD-STALL 3: the street's bodies wait while the player's builds

/** SHADOW-FANG (AUDIT D2) test seam: has the build already painted `image` in `skin` for `use` (the frame then only
 *  finds it)? */
export const _skinPainted = (image, skin, use) => !!SKINNED_MIPS.get(image)?.has(skinUseKey(skin, use));
