# The Body Editor - one nudity switch, sliders that hold the mesh, the gold editor, the beasts' own bodies

(NUDITY-SYNC, BODY-SHAPE, UV-EDITS-OFF, HD-BODY, EDITOR-B and BEASTS, Gleb, 2026-10-27, branch `equipment`)

> "у нас есть редактор персонажа ... пока он должен использовать better bodies из папки моды"

The Morrowind player's look is edited in `src/ui/appearanceEditor.js` and drawn on Better Bodies' whole-body meshes
(`Mods/Bodies/Better Bodies/{Underwear,Nude}`, one NIF of 19 "Tri *" shapes per race and sex). This page records the
work that made the editor's three promises true: the underwear switch shows what the body is painted with, the
sliders change the figure without tearing it, and the beasts get a body as good as the others'. Daggerfall Unity has no
counterpart (its player is a paperdoll); the departure is the Morrowind body itself (`04-Characters/Characters-Arc.md`).

## 1. NUDITY-SYNC - one switch, and the body is its own modesty

> "надо отключить вообще встроенную одежду которая надевается на персонажа когда отключена нагота и руководиться
> только логикой отрисовки модельки есть на ней отрисованное нижнее белье или моделька голая"

**One value.** The editor's «Нижнее бельё» and the settings' Show Nudity (`ChildGuard/PlayerNudity`, the paperdoll's
welds) are the same switch, underwear = !nudity (`bodyMorphs.js:"export function getUnderwearEnabled"`). The editor's
saved choice is the authority: on the first read it is written over a setting that disagrees, and a later change in
the settings screen is mirrored back into the editor's key - the last action wins and the two never read apart.

**Each variant its own skin name.** Textures resolve first-archive-wins, and the Better Bodies adapter is pushed last,
so `bb_skinf_no.dds` from the Underwear folder lost to the same name anywhere earlier - the nude mesh came up with the
underwear painted on. Every variant now has a name no other archive holds, the same length as the NIF's so the bytes
are rewritten in place (`mwBetterBodiesPaths.js:"export function betterBodiesTextureStem"`): `bu_` underwear, `bn_`
nude, `hu_`/`hn_`/`hh_` the HD pack's underwear, nude and body hair.

**No shirt over a Better Bodies body.** With Show Nudity off `composeWornModest` put the plainest shirt on a bare
woman - right for retail's body, which has no underwear of its own, wrong for Better Bodies, whose underwear skin IS
its modesty. `fpArm.js:"const ownModesty"` names the bodies that carry their own (Better Bodies on, not a werewolf or
a vampire, and for a beast only when Better Beasts has its body); both composes ask `bareChestShown()`.

## 2. BODY-SHAPE - the sliders, rebuilt on the mesh's own landmarks

> "грудь почему то настроена на спину, некоторые ползунки жопы и живота перепутаны друг с другом"

The old deform worked in the mesh's bounding box: the body's front was guessed (retail's `base_anim_female.nif` faces
+Y, Better Bodies' own skeleton -Y - the breasts grew on the back), the bands were fractions of the height (the
"breast" slider moved the belly), and each of the 19 shapes moved its own corners (the shoulders, hips and arms tore
apart at every seam). It is replaced by `src/characters/bodyShape.js`, run in `poseAssembly` after CPU skinning:

- **The frame from bones** (`bodyShape.js:"export function measureBodyFrame"`): heights from `bip01 neck`, `spine2`,
  `spine1`, `spine`, `pelvis`, the limbs' joints; the front from the toe bones, or - retail's skeleton has none - from
  the feet's vertices below the ankle. The torso's half-width and depth are the 90th percentile, so an arm hanging by
  the side does not widen the waist.
- **Regions from skin weights**, not from position: arm, hand, leg each side, and the tail (`TAIL_BONE`). A trunk
  slider moves `1 - arm - leg - tail` of a vertex, so a hand by the hip never follows the hips.
- **Seams welded** (`weldRegions`): the corners several shapes share take one weight and move as one. Measured on the
  retail skeleton, every slider at both ends, female and male, nude and underwear: the widest gap is 0.00.
- **Curves as spheres**: the breasts and the buttocks swell along the radius of a sphere set from the landmarks
  (projection and lift move the same sphere), a midline falloff keeping the cleavage and the cleft where they are.
- **Normals welded after the morph** (`bodyShape.js:"export function weldMorphedNormals"`): each shape re-lit its own
  edge, and a light line ran round the waist where the chest met the groin.

The 20 sliders (`bodyMorphs.js:"export const BODY_MORPH_FIELDS"`) each name what they visibly do, grouped chest,
waist, hips, legs, upper body, overall. Height, arm length and leg length are gone: the head, the hands and worn armour
hang from bones, so a vertex morph cannot lengthen them - that is the skeleton's scale, a change of its own. The storage
key moved to `-v2`: v1's values meant other things. While a morph is set the GPU skin path is skipped
(`thirdSkinReady`), since the morph runs on the CPU-skinned positions.

**UV-EDITS-OFF** (`fpArm.js:"const uvEdits = []"`): `bb_skinf_no-uv-edits.json` was cut to fit the HD female skin onto
Better Bodies' mesh, which it never fits. On Better Bodies' own skins it slid the bra to the waist and broke the legs'
texture at every shape's edge ("stockings" at the thighs and knees). Measured live with and without it; it stays
loadable and is not read.

## 3. HD-BODY - the high-resolution female skin, as a test

`Morrowind-Assets.md` excluded the HD pack after a blurry first try. The cause was a skin without its mesh: the pack's
chest and groin are its own topology. It is now a pair - its mesh and its 2048 px skin, both or neither
(`mwBetterBodies.js:"export function betterBodiesAssetUrls"`) - behind the editor's «HD-кожа · тест» switch
(`HighResolutionBetterBodyFemaleTexturesSource` 2), women only. Checked on one race; it scales to the rest by
the same glob when the owner judges it in play.

## 4. EDITOR-B - dark gold, three columns, figure presets

The owner chose B of the drawn designs ("тёмное золото с пресетами фигуры"; then "редактор прикольный. пойдет"). Three
columns: the look (sex, race, face, hair, the switches) with the figure presets; the model; the body's zones as tabs,
one at a time (`appearanceEditor.js:"const GROUPS = ["`). Three presets per sex set the whole draft.
The men's panel hides breast controls and uses neutral values for them in the preview and on confirmation.
A slider's touch unmarks the preset, and «Сбросить» returns every slider to 0.
Breakpoints at 1100 px and 860 px (one column). The hair picker shows only color swatches.

The November 14 hourglass preset uses the owner's screenshots. Chest size,
projection, lift and spacing are +52%, -61%, -21% and -54%. Waist width and
depth are -9% and -100%. Hip width and buttock volume are +46% and +26%.
Thigh and calf fullness are +61% and +59%. Every other slider is zero.

### Dev editor controls

EMC's character editor card credits BLOODBATH and controls the saved appearance override.
Open the editor from «Внешность» in the inventory with Better Bodies and Better Hands connected
and the «Тела и руки» group enabled. Turning off the editor suspends the saved identity and
body sliders. The underwear selector shares Show Nudity as described above. The experimental
HD skin and body hair controls from section 3 were removed from the editor.

«Общее» opens first. The editor opens with the effective third-person player pixel
setting. Its local HD/Light/Medium/Classic/Retro selector lasts until the editor
closes. The preview uses the world target's height and its presented CSS height
to match the third-person block size (`previewPixelation.js:"export function editorPreviewRaster"`).
Zoom changes the projected character size at a fixed screen block size. Dragging
rotates the character horizontally and pans the view vertically. The wheel zooms
toward the pointer, and reset restores the centered front view.

DFU's `DaggerfallEntity.GetRaceGenderAttackSound` and `PlayerDeath.GetRaceGenderPain3Sound`
select clips by gameplay identity. DFO's local attack, strain, pain and combat-voice death
playback use the confirmed appearance's sex with the character's original race. The shared
voice selectors serve world.js, exterior.js, worldModes.js and dungeonContext.js.

The local appearance editor offers both arrow navigation and a list. Faces remain
race- and sex-specific. The hair list combines installed playable records of the
selected sex across races, excluding Argonian and Khajiit hair slots. Matching
mesh paths or matching rendered geometry collapse to one entry, including
texture variants of the same haircut. Saved aliases reopen on that entry. The hair palette contains
natural swatches and the original color. Previously saved colors outside the palette fall back to the original. The chosen color
is stored with the local appearance and used on the 3D body and head portrait.
Some Morrowind hair-slot meshes contain ears. The tint skips explicit skin,
head and ear materials as well as separately textured pins, wraps and bands.
The editor splits identifiable ear batches from the selected hair and binds the
ear batches of the race's face-derived default hair in a separate untinted slot.
The split uses material metadata and the side-band bounds of retail ear shapes. The donor contributes only lateral triangles so its nape cannot cover the selected hair.
A single batch with inseparable hair and ear geometry still needs asset authoring.
The haircut list compares the remaining triangles independently of vertex and
batch order. Binding drops coincident surfaces repeated between hair batches.
Hair meshes with no remaining triangles share a single bald choice and keep
their old record IDs as aliases. The random NPC palette excludes that choice.
Male palettes check the BODY flag, record and model names, and the rendered
hair material for female markers. The actor keeps its own ear geometry.
Tinting anchors each texture to the palette using its alpha-weighted mean
luminance, with gradual compression of shadows and highlights and the original alpha. Saved
light blond and the two former white swatches resolve to their muted replacements. This extends
DFU's classic `FaceDetails.faceIndex` portrait selection with independent 3D parts
and a local color override.

The neutral figure uses a softer studio key and a stronger fill. A visible
inner hair layer facing away from the camera gets less directional contrast,
and highlights stay below the clipping point of the studio light. This applies
with the original texture and with every swatch.

Recoloring retains more of the fine strand marks from the original texture
with a bounded local luminance adjustment. Transparent atlas pixels do not
contribute to the detail boost, and the swatch still sets the base color. The tint retains deeper strand shadows and blends highlights toward a neutral reflection. The palette includes a dark blond inspired by the reference portrait, and lighter swatches gradually reduce the reflection strength.

In the world, hair ranges receive two-sided diffuse light. Scattering between
strands softens the transition through grazing angles, with less light on the
back of a lock than on its lit side. World light colors, attenuation and
shadow visibility still apply. The shared character draw serves the local
player, NPCs and peers. Studio readbacks retain their own light.

3D NPCs with a wardrobe seed pick from the editor's installed, deduplicated
catalog for their sex. The existing head pick and racial ear donor stay tied
to that seed, and an independent mix of the head and hair seeds selects a
natural swatch. The body and portrait resolve the same pick. Beast races
and werewolves use their authored head parts.

## 5. BEASTS - Better Bodies 3.2's Argonians and Khajiit

> "давай наверное зверей добавим все таки, они щас самое слабое место думаю"

The beasts kept retail's body under a Better Bodies head - the weakest look in the editor. Better Bodies 3.2's
"Better Beasts" ships a whole body per race and sex, `bb_n_<race>_<f|m>_skins.nif`: torso, legs, arms, hands, the tail
and the digitigrade feet, skinned for retail's `base_animkna.nif` as it stands. Only what the beasts use is carried, in
`Mods/Bodies/Better Bodies 3.2 Beasts/` (8 meshes, 16 skins, 2.6 MB of the 37 MB archive):

- `Underwear/Meshes/bb/` is the smoothed mesh, `Nude/Meshes/bb/` the anatomical one - the switch picks the mesh,
  since **no underwear is painted on scale or fur**. The pack's male Argonian is the same mesh in both.
- Its skins carry retail's own names (`TX_B_N_Argonian_F_F` ...), so retail's, cut for retail's mesh, answered first.
  Each is renamed in the NIF to `b3` + the rest of its name, same length, matched in any case
  (`fpArm.js:"function rewriteTextureStemCaseless"`) - the NIFs write `TX_B_N_` and `Tx_B_N_` alike.
- `mwBetterBodies.js:"export function betterBeastsAssetUrls"` returns the mesh and every skin of the race and sex;
  `fpArm.js` loads them on Better Bodies 2, never for a werewolf or a vampire, and falls back to retail's body naming
  the reason when one is missing.
- The tail is its own region (section 2): the hips and buttocks leave it where it stands. On the Khajiit's 511 seams no
  slider opens one.

## Not done

- **The beasts' first-person hands** are still retail's: the pack's `bb_n_<race>_<sex>_hds.1st.nif` are not carried.
- With active body morphs, third-person worn equipment uses posed anatomical surface regions from the wearer, including covered skin. Cloth and flexible armour push away from the body surface locally. Torso and limb plates take the cross-section of the wearer in the bind pose and keep their authored joint weights during animation. Smaller rigid attachments follow the position and scale of their donor region. Helmets follow head scale through the head bone. Cloaks check near the shoulders and keep their drape and physics. Held items and shields use their attachment instead. Local and remote players use the same fit with their own proportions.
- **Curvybody** (in `Mods/Bodies`, unpacked) is not tried; the other archives there (the 3.2 `.7z`, Body Options, MEL
  Hair) are sources, not loaded.
- **The HD skin** is checked on one race only (section 3).

## Files

`src/characters/bodyMorphs.js` (the fields, the one nudity switch), `src/characters/bodyShape.js` (the deform),
`src/formats/morrowind/mwFirstPerson.js` (`poseAssembly` runs it), `src/formats/morrowind/mwBetterBodies.js` and
`mwBetterBodiesPaths.js` (the variants, HD, the beasts), `src/combat/fpArm.js` (the loads, the modesty),
`src/ui/appearanceEditor.js` (the editor), `Mods/Bodies/Better Bodies 3.2 Beasts/`.

## Tests

`test/formats/morrowind/bodyMorphs.test.js` drives the deform over fixtures shaped like Better Bodies' mesh: every
slider moves the body; the breasts swell the front and not the back or the belly; the waist leaves the chest and hips;
the buttocks push back and never forward; skin weights keep the limbs and the trunk apart; the frame's heights come
from the bones and its front from the feet when no toes are named; a seam's corner moves as one and its normal is one;
the tail is no slider's; the nudity switch and Show Nudity are one value; every skin variant's name is unique and as
long as the NIF's; the beast's mesh by race, sex and underwear and all its skins.
`test/formats/nudeflats.test.js` pins `ownModesty` and `bareChestShown`. Failures in `fparm`,
`better_bodies_first_person`, `nudeflats` and `mwnpc_audit` that were on the branch before this work are not made by it
(16 now, 17 before).

Visible rigid skin segments use their attachment bone to participate in the same morph and seam pass as skinned segments. The width and depth controls carry the hand with its wrist displacement. Shoulder displacement follows the weighted arm side, including when an arm crosses the torso. Third-person trousers only hide the skin at a named mesh slot when that mesh is present in the loaded archives. A meshless armour knee reservation preserves the underlying knee, bare or clothed. Open boot caps tuck the underlying surface only where the cap has faces. Under an open greave each direction of the trouser leg fits independently. A solid armour knee part has priority over trousers when its mesh is available. Shoulder spread and leg spacing use a skeletal length, keeping their amplitude independent of which skin pieces clothing covers.

Equipment fitting recognizes both full side names and skeleton abbreviations (Bip01 L/R). Better Bodies supplies its own anatomical sections for fitting, including covered sections and slots without matching retail BODY records. Rigid equipment selects donors on its own side. Cloth clearance uses the same side parser. Shirt fronts check the shoulder and neck surfaces, and full-length trousers check through the ankle. This continues the 3D equipment departure from DFU ItemHelper.GetItemImage, whose paper-doll images do not fit a posed skeleton.

With greaves or footwear, the exposed leg sections and the fitted armour bend from the same reference pose. A raised knee retains its clearance inside the boot cap. Shoulder, elbow and wrist guards likewise share their reference pose with the exposed arm. The CPU and GPU reuse each fit until the wearer changes shape. A boot that reserves an ankle and draws its shaft from the foot slot can hide the shin only when its foot mesh is available on that side.

The town watch wears a shirt and one-piece trousers under its steel plates. A fold on the inside of a knee can be closer to the opposite shin. Trouser vertices with leg skin weights follow their own greave and boot during fitting. The waist fits under the actual metal panels of an armoured skirt. Include the watch's underclothes when checking the kit in motion.

The brigandine fits its lower panels against the wearer's hips when assembled and when proportions change. The skin below its open hem keeps its own geometry. The barbarian breeches and boots share their authored skinning throughout the knee bend.

The light armour and mail from Roleplay & Realism Items use the fitting and slot priority of their corresponding body part. When a single boot or gauntlet is worn, connected skin sections share the same reference pose and their lighting normals meet at the seam.

Westly's blacksmith shirt carries the torso and both sleeves in one mesh attached to the left forearm. Its fit uses
the torso and both arms. One-piece trousers with long wraps check the visible calves in cross-section so that skin
between cloth vertices stays below the wraps. The blacksmith shirt, other shirt torso panels and the one-piece trousers
are fitted in the bind pose for the current body proportions and equipment. Animation skins the fitted mesh without
recalculating its clearance on each frame. The blacksmith shirt also checks several animation poses during preparation.
Fully bound sleeves cover the arm skin, while the wrists and hands remain visible. Its back panel has extra clearance
around the shoulder blades for poses with the arms forward.


## Visual motion over the cosmetics service (2026-11-17)

The owner approved sending jump, swim, levitation, crouch and strike timing through the configured HTTPS cosmetics service because the public relay cannot be updated. The payload includes the room and update stamp, but no coordinates. The existing profile endpoint accepts the additional motion object. Clients refresh it at most every 100 ms, with eight peer reads per cycle. Appearance capture remains every five seconds and motion does not change the appearance cache key. Motion expires after 1.5 seconds without a new stamp and only applies in the same room. A strike waits at most 250 ms for matching timing, then uses the existing fallback. This is DFO multiplayer behavior; DFU has no corresponding peer transport.

Tests: test/net/cosmeticProfile.test.js exercises two HTTP clients, motion expiry, room isolation and matching strike timing. test/net/peer/motionTransport.test.js checks the relay path. Live rendering on two player clients still needs confirmation.

The retail Netch Leather Boots and Extravagant Pants 01 composition was checked against the owner's Morrowind.esm. Both ankle slots belong to the boots; the pants retain groin, knee and upper-leg panels. This establishes slot coverage, not the absence of intersections in animated geometry. The reported left-heel flicker remains unverified in the rendered game. Casual Pants use the authored seams of the default record on both local and peer bodies. The separately fitted thigh could move away from the fixed knee panel. Body proportions still deform these parts.
