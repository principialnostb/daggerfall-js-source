# Morrowind NPCs

With Morrowind's data attached, the game draws its non-player actors in Morrowind bodies, as it draws the player and
the other players: foes, the watch, townsfolk, the people in buildings and dungeons, quest people, creatures, crews,
road parties, the siege's fighters and the gate court. The nearest ones take a body; the rest keep the classic sprite.
The player turns it on and sizes it under Settings, Combat > With Morrowind data.

## How it works

- **One lane per population.** Each host wires its actors through `createHostNpcBodies` or `createPopulationLane`
  (`src/characters/npcBodies.js`). A lane is a `PeerBodies` of its own (`src/net/peer/peerBodies.js`): the NPCs ride
  as synthetic peers (`npcPeerId`), built from a look and posed from the actor's state (`npcShown`). The host asks
  `has(lane, id)` and draws its own billboard for every actor that answers false: out of the cap, out of range,
  still building, or refused.
- **The pose is the actor's state.** `npcShown` maps feet, facing, gait, a drawn weapon, swings, casts, hits and death
  onto the pose fields the peer rig plays. Hit recoil and death are `hurt` and `die` in `src/combat/fpArm.js`.
  Humanoid enemies share the player's third-person animation providers and motion layer. Their movement choices
  follow the NPC preferences. The rig resolves movement groups from the sources allowed by that choice. Creatures
  use their own archive clips and compatible OpenMW Dynamic Animations clips.
  Daggerfall Unity's [CreateLootableCorpseMarker](https://github.com/Interkarma/daggerfall-unity/blob/master/Assets/Scripts/Utility/GameObjectHelper.cs#L723-L761)
  places the corpse marker at the ground position under the enemy. DFO also grounds the visible 3D death pose.
  `corpseMeshMinZ` measures the visible body once per rig and death. Weapons, shields and carried lights do not set its
  height. The visible body, offscreen shadow and light-culling sphere share the same support height.
- **First-person projection.** The walking and standing townsfolk adapters mark their passive population. These actors build one world rig. For combat-capable actors, family members and remote players, two-handed guard and spread depend on the first-person camera bone, the drawn idle clip and the blades bound to each hand. Their measurement rig keeps that skeleton, clip and weapon geometry. The visible body owns clothing, Better Bodies, lighting and textures in either camera. Changing equipment updates its measurements without repeating the 25 poses used for a player's first-person clipping plane.
- **Resident locomotion.** `ResidentWalker` updates the walking state before choosing which sprite animation to run. The world rig and the armed resident's sprite receive the same walking state when the resident moves or stops.
- **Looks.** Each population has an adapter that turns an actor into a look: foes `foeLook`
  (`src/characters/foeBodies.js`), walkers `folkLook` (`src/characters/folkBodies.js`), standing people `personLook`
  and placed figures `figureLook` (`src/characters/peopleBodies.js`), rosters and residents
  (`src/characters/rosterBodies.js`), creatures `creatureLook` (`src/characters/creatureBodies.js`).
- **The wardrobe.** `dressPerson` (`src/characters/wardrobe.js`) dresses a person from a role (commoner, tradesman,
  noble, priest, knight and others) off the person's own seed: a silhouette, Daggerfall garments, dyes, a cloak chance,
  armour kits for martial roles, and a wealth tier on Morrowind's clothing ladder. The look carries an `npc` hint so
  the build picks each garment's record and walks the head and hair off the seed. It is pure: every machine dresses
  the same person the same way.
- **Lower-leg seams.** Better Bodies can store both knees, ankles or feet in one named section. If equipment
  covers one side, the rig keeps the other side using the mesh's skin weights. Westly's full-length miscellaneous
  trousers and paired miscellaneous or Summerset boots cover the bare ankle when both meshes are present.
  The third-person rig fits trouser cuffs to the measured boot shafts during assembly. The fitted geometry keeps
  its skin weights and serves both the GPU and CPU render paths. Empty or failed trouser knee panels leave skin
  on the leg when the rest of the garment does not cover it. Whole trouser meshes stay beneath the hip panel of greaves
  and taper within the covered thigh. The taper fades out at the lower edge of the armour. Imperial chain greaves
  open slightly at the hem where they meet full trousers. The cloth fits by direction and keeps its width at the
  exposed knee. Separate knee panels keep
  their width when a greave replaces the thigh above them.
  Short Summerset robes leave the knees and ankles below their hems visible. Open steel, Dwemer and Daedric
  thigh plates fit their lower rims to the wearer's exposed knees during assembly. Player body morphs fit cuffs
  and thigh plates again against the posed legs after the body changes shape.
- **Creatures.** `CREATURE_MATCH` names every creature mobile: a list of Morrowind creature ids (the first the
  attached masters carry wins) or a declared miss with its reason, which keeps the sprite. Flyers stand only in a
  record that flies. Spectral foes draw translucent under `SPECTRAL_VEIL`. A mod's monsters register their own rows
  with `registerCreatureMatches`.
- **Special foes.** Orc mobiles stand in Morrowind's Orc body (`ORC_MOBILES`), vampire foes take their race's vampire
  head (`VAMPIRE_MOBILES`), and the werewolf stands in Bloodmoon's wolf (`WOLF_MOBILE`).
  Humanoid enemy families have their own body proportions and palettes in `foeBodies.js` and `wardrobe.js`.
  Orcs are broad, with sergeants and warlords progressively larger and shamans lighter. Scouts wear muted cloth,
  and class spellcasters use robes when their chest and leg slots are free. The model transform scales the dressed
  body and its attachments together, so gameplay size is unaffected.
  The four Orc sprites guide the display kits in `enemySpriteKits.js`. The shaman's 3D body carries a staff,
  the sergeant and warlord carry axes, and the warlord wears a red cloak. Armor pieces approximate the visible
  shapes using the available Morrowind models. The Orc kits leave arms and legs exposed between pieces of armor.
  The regular Orc is barefoot and bareheaded, with an Orcish cuirass and iron pauldrons. The sergeant wears
  trollbone armor with Orcish greaves. The warlord wears a Nordic iron helm, Orcish armor and steel thigh plates. The barefoot shaman wears Westly's patterned robe in one of three
  colors chosen from the actor seed.
  A hostile Rogue's seed selects either a leather-armored road raider or a gray-cloaked ambusher. Both use
  Westly's charcoal trousers and keep their equipped weapons.

  Warriors and barbarians share a source sprite with metal shoulders and exposed arms. Warriors wear coordinated
  iron or steel armor with matching greaves and boots at the knee. Barbarians use Nordic chest pieces, open heads
  and Westly trousers and boots.
  A seed picks a complete kit, and the actor keeps its equipped weapons. Each new kit starts with the silhouette
  and visible layers of the source sprite, then varies materials and coordinated colors within the class.
  Every hostile career and both vampire ranks have two kits. Knights wear Imperial plate with a cape. Battlemages
  have bonemold armor, spellswords an asymmetric steel shoulder, and nightblades light chitin. The three cloth
  casters have distinct robe families. Scouts, archers and rangers differ by their layers, armor and cloak.
  Knights and warriors wear gauntlets matched to their plate. Other kits use leather gloves, fur gloves or bracers
  according to their role, with bare hands on some lighter variants. The iron warrior's open coif leaves the face visible.
  A seed varies the proportions within each enemy family and chooses hair colors by race. Human faces can show
  age or beards, and some monks have shaved heads. The rig scales the body and attachments together.
  The 3D compositor applies these kits to hostile actors. City watch uniforms and companion wardrobes use their own
  looks. DFU's `EnemyEntity.SetEnemy` equipment roll supplies combat equipment and loot.
  A humanoid's ranged attack selects a bow on the 3D rig, and a melee attack selects its melee weapon. The rig
  waits for the matching weapon before animating the attack. This visual swap uses a fallback bow or sidearm when
  the look carries no matching weapon. The enemy's combat and projectile timing use the host's existing clock.
- **Standing flats.** A person's flat that no StaticNPC holds, a boat crew's billboard and a town's standing horse
  count as standing flats (`isStandFlat`, `src/world/standFlats.js`). People stand in bodies; horses take the 3D horse
  (`createStandingHorses`, `src/world/standingHorses.js`).
- **Rendering.** The third-person skin runs in the vertex shader (`src/formats/morrowind/mwGpuSkin.js`): the stream
  uploads once, a pose sends one palette. Every seen body draws into tiles of one sprite target in one bind.
  `drawBodyPicture` (`src/render/characterSprite.js`) takes each body's picture through the main camera, cut to its
  window (`cropPicture`, `cropQuad`), so a body near the eye clips at the near plane rather than distorting. A body
  casts its own shadow shape and the billboard under it casts none.
- **Marks.** Over a standing person whose click leads somewhere other than talk, a small icon bobs: a yellow "!" for a
  live quest, an amber coin for a merchant, a blue gem for a guild service or an arena officer
  (`src/scenes/npcMarksHost.js`, `src/render/npcMarkPass.js`). The mark reads the click's own route
  (`staticNpcRouteIn`), so it never promises a door the click does not open. A quest mark wins over the others.

## Rules

- Performance is not traded for bodies (Mac). The NPC lanes share one frame budget, `NPC_FRAME_TIERS`: 24 bodies and
  8 skins a frame at Near, 48 and 16 at All, nearest first across every lane (`createFrameBudget`,
  `NPC_FRAME_BUDGET`). A body holds its place `NPC_BUDGET_HYSTERESIS` past the cut so the edge does not flicker.
- Each lane has its own caps under the tier (`NPC_BODY_TIERS`, `WATCH_BODY_TIERS`). NPCs never take a body from a
  player: the peers keep their own cap (`BODIES_MAX` in `src/net/peer/peerBodies.js`).
- One build queue serves every lane (`BODY_BUILD_GATE`).
- The setting `mwNpcBodies` (Off, Near, All) defaults to All (`NPC_BODIES_DEFAULT`; `mw-npc-bodies` in
  `src/systems/features.js`).
- Barely any two NPCs look alike: people are dressed procedurally by role and seed (Mac).
- Morrowind Model Detail (`mwModelDetail`): Pixelated, the default and the owner's look, draws a Morrowind texel
  `MW_ARM_PIXEL` (3) screen pixels; Sharp draws one. The sprite target grows on demand up to `CHAR_SPRITE_RT_MAX`
  (`src/render/renderer.js`).
- The Billboard Look (`mwBillboardLook`) stands bodies as flat upright pictures, taken along the level ray so a body
  keeps its true height.
- Marks are on by default (`npcMarks`) and show only with Morrowind people on (the owner).
- Children keep their sprite (no Morrowind body is a child's), and so do a vampire clan's standing people and the
  Daedra Princes (`DAEDRA_PRINCES_ARCHIVE`). The arena crowd stays flats. Click and talk boxes keep the billboard's
  size.
- "No weapon" is `MW_WEAPON_TYPE.None` (-1), never 0.
- Every memo stands down when the Morrowind data generation moves, and a pooled actor re-rolled in place keys its body
  by identity, not by object.

## Tamriel

Past the Bay, walkers, residents, keepers and foes take the province's own races (`PROVINCE_FOLK`,
`src/characters/provinceFolk.js`). Inside the Bay, a standing person whose host names no race is a Breton.

## Daggerfall Unity

DFU draws every NPC and foe as a billboard (`MobilePersonBillboard`, `DaggerfallMobileUnit`). The bodies are our
departure, made possible by Morrowind's data the player attaches. Without it, or past a lane's caps, the actor is
DFU's billboard. The marks have no DFU counterpart: DFU's billboards show who a person is by their picture, and a
wardrobe-dressed body does not.

## Code and tests

- `src/characters/npcBodies.js` - lanes, tiers, frame budget, `npcShown`
- `src/characters/foeBodies.js`, `folkBodies.js`, `peopleBodies.js`, `rosterBodies.js`, `creatureBodies.js` - looks
- `src/characters/wardrobe.js` - who wears what
- `src/net/peer/peerBodies.js` - the shared body layer and build gate
- `src/formats/morrowind/mwGpuSkin.js` - GPU skin stream and palette
- `src/render/characterSprite.js` - body pictures and the crop
- `src/scenes/npcMarksHost.js`, `src/render/npcMarkPass.js` - marks
- `src/world/standFlats.js`, `src/world/standingHorses.js` - flats that stand
- `test/characters/` (`mwnpc*`) - each population, the budget, wardrobe, orcs, spectral, vampires, werewolf
- `test/formats/morrowind/mwnpc1_gpuskin.test.js`, `test/render/mwnpc2_onepass.test.js`,
  `test/render/mwnpc16_bodyshadow.test.js` - skin, one pass, shadows
- `test/render/bodycrop.test.js`, `test/systems/bodycard.test.js` - crop and billboard look
- `test/scenes/npcmarks.test.js`, `test/world/standflats.test.js` - marks and standing flats
- `tools/mwNpcLaneProbe.mjs` - counts skins, uploads, binds and builds a frame across the lanes

## Open

- Slaughterfish and Dreugh use their Morrowind bodies. The aquatic motor places them by the Daggerfall sprite's center and drives the native movement and attack clips. The transformed Seducer uses Winged Twilight. Her Daggerfall flight motor moves the body through the air in its idle pose, with the creature's native attacks. Her mortal guise keeps its sprite.
- Not checked here: the game itself with Morrowind's data, frame by frame.

### Enhanced enemies and NPCs

The two appearance cards in Enhanced Mod Compatibility > Bodies independently select
models or classic sprites. The Morrowind People tier still limits their shared range
and budget. Skeletal Warrior follows Daggerfall TEXTURE.270 with a one-handed iron
war axe and a round shield attached to its animated weapon and shield bones.
Walkers with a dedicated sprite-derived costume wear it. Other civilians choose a coordinated set from Westly's Fine Clothiers by occupation, cut and a stable seed. The walking sprites without dedicated outfits carry their archive in the look. The wardrobe uses that archive to choose a nearby color palette and preserve the visible cut. Smiths wear an apron, travellers can carry a backpack sewn into their robe, and formal gowns and temple robes have matching footwear. Some standing priests and merchants wear a sprite-derived costume. The pack defaults on. If its clothing records are absent, garments resolve by type, dye and wealth tier.

Westly’s Faces Refurbished supplies head and hair replacements by default. A humanoid NPC and their dialogue portrait select the same available hairstyle from their race and sex. The selected mesh includes its authored ears and hairline. The walking sprite profiles also guide the choice of head, hairstyle and hair color. The seed varies the face within that profile. Standing townsfolk, quest NPCs, placed figures and resident stalls use FLATS.CFG descriptions for clothing colors and cut when described. Standing characters without a walking identity also use captioned hair color and visible face traits. A resident keeps their walking face when changing into work clothes. A resident watchman also keeps that face when putting on their uniform. Player and merchant ship crews use work clothes chosen from the mod wardrobe, with the armor and weapons of their class. A merchant ship selects a shared family of colors for its crew. City watchmen wear the same seven-piece steel plate on patrol, in combat and in a roster. The clothing beneath takes local colors based on the town's map ID. A summoned watchman who replaces a resident keeps the resident's face. Named sailors use the same identity and work wardrobe ashore. Work clothes fill open visual slots on their companions, and companions respond to the NPC appearance card. Better Bodies supplies the race- and sex-specific body when selected. The town boots cover the ankle where the fitted leg meets the shoe.

`src/characters/flatPersonDress.js` `flatPersonDress` selects the clothes for standing and placed figures from the
displayed archive and record. The original record still supplies identity, including hair and face cues. Show Nudity
chooses the original flat or the clothed substitute through `drawnFlat`. Reviewed clothed figures in `FLAT_WARDROBE`
use fixed garments. Figures whose pose, dress or props still need their own model keep the displayed sprite. This
includes figures in underwear and the seated beggar. Children retain their own sprites.
The selection is cached with the look for the life of the figure.

The four adult figures at `184:11–14` use a shared seated pose on the existing skeleton
(`src/characters/flatNudePose.js` `flatNudeMotion`) with Show Nudity enabled. The two brunettes use a Redguard
appearance and the two blondes a Breton appearance. The pose and facing stay fixed and the rig uploads the posed
mesh once. Other nude variants keep their original art. With Show Nudity disabled, the billboard choice supplies the
clothed substitute.

The palace guards in `183:2–3` and `185:2–4` use the existing steel watch uniform where these flats stand as people.

Giant Bat uses its bundled skinned model in the dungeon and exterior foe pools. The flight centre follows the mobile, the bite meets the classic melee marker and the death pose settles at the corpse marker. Visible bats share the mesh, texture and baked poses. Steady flight reuses immutable GPU palettes sampled at quarter-frame intervals. Attacks, recoil, death and transitions use each actor’s interpolated palette. Each bat blends from its last displayed pose when it changes clips or takes another hit. The death clip uses a per-frame floor offset measured from the deformed mesh so the spread wings settle with the body. The NPC pixel setting applies to the group through `src/render/giantBat.js` `drawFlyingCreatures`.

The flying Imp uses the same skinned character and NPC pixel pass. In melee range it raises its guard. Claw and Backhand alternate after a completed strike and reach contact at the classic melee marker; On the authoritative caster, an imp's spell decision starts a 0.4-second hand gesture and growing spark before release. Leaving reach or losing sight interrupts the preparation. The imp samples its wingbeat in chest space throughout its melee and spell gestures. The two visuals do not apply damage or spawn missiles. Build its assets with Blender using tools/blender/prepareImp.py and the source GLB after '--', then tools/blender/bakeGiantBat.py with '-- imp'.

The [Pixal creature and equipment integration guide](../../docs/Pixal-Creatures-and-Equipment.md) covers authoring, combat timing, floor contact and in-game acceptance.

The EMC Enhanced enemies and Enhanced NPCs switches select custom appearances. With a switch off, the actor lane keeps available Morrowind bodies and ordinary equipment. The giant bat, imp, giant scorpion, spider and sabertooth tiger use animated replacements with Enhanced enemies enabled and their classic sprites otherwise.
