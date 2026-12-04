# Rendering

The renderer draws the world in WebGL2: terrain, buildings, flats, characters, water, sky and effects, from
Daggerfall's own data. Presentation is ours (Port-Doctrine): DFU is the reference for what is drawn and with which
numbers, and the renderer is our own code. The player sees it as every frame of the game; the **Graphics** settings
(view distance, grass, ground sharpness, render scale, frame rate cap) and the enhanced rows tune it.

## How it works

### The renderer (`src/render/renderer.js`)

- One `Renderer` per page (`src/main.js`), built once and shared by every scene. The hosts issue every world draw
  themselves, in their own order, from their own culled lists; there is no scene graph.
- **Programs.** Lit solid meshes; Y-locked billboards expanded in the vertex shader (flats, sprites, trees); characters;
  and one tilemap pass, `drawTerrain`, for all ground, exterior blocks and terrain alike. A terrain program has a clip
  variant for pixels Deep Waters' cap patched.
- **Textures** are per (archive, record), uploaded bottom-up as `getColor32` emits them (GL's own texel order),
  REPEAT-wrapped because DFU's UVs run negative, NEAREST because indexed colour means hard pixels. Alpha-0 texels are
  cutouts and are discarded.
- **Classic lighting** happens in display space, on palette bytes: ambient plus the sun's `N.L` (defaults reproduce
  `0.45 + 0.55 * diffuse`), up to 16 point lights with a `(1 - d/range)^2` falloff, a moonlight term on the
  normal-bearing programs (zero by default, so interiors, dungeons and the classic sky are untouched), Better
  Ambience's trilight, emission added after the light, and fog in four modes (`src/render/fogGlsl.js` `FOG_GLSL`).
- **The lighting lane** replaces the world fragment shaders with linear-light ones (`Enhanced-Lighting-Arc.md`).
- **Handedness.** The scene is DFU's left-handed frame (x east, y up, z north). The projection is mirrored once
  (`src/world/mat4.js` `mirrorProjectionX`), and every other consumer, audio included, keeps scene coordinates.
- **State.** The renderer keeps a bind shadow (`_use`, `_bindVao`) and resets it at `beginFrame` and at
  `markForeignPass`, which every pass that changes programs behind its back calls. `renderer.stats` counts draws and
  binds per frame. `src/render/contract.js` types the renderer's contract.

### The frame

- **Smooth motion.** The motor steps at a fixed rate and the camera reads an interpolated eye (`src/player/motor.js`
  `eyeAt(alpha)`); a recentre shifts the previous position with the current one, so no frame lerps across the floating
  origin.
- **Culling.** Pure plane extraction and box tests (`src/render/frustum.js`); every pixel's terrain, placement and
  billboard batch is tested. `?cull=off` is the escape hatch.
- **Batching.** A streamed pixel's static RMB models are one mesh with one sub-mesh per texture
  (`src/render/staticBatch.js`); a dungeon level and an interior room batch the same way. A streamed pixel's batch also
  keeps its triangles by ground column for the near shadow maps (`Performance-Exterior.md`).
- **Depth first.** A dungeon level is one mesh drawn a texture at a time, so a pixel can be lit once for each wall
  drawn over it. Its shadow cells in the view are drawn first, with colour off and depth pushed a little back
  (`src/render/depthPrepass.js`). The lit draw after them is unchanged. On a GPU that tests depth before shading, a
  hidden wall then fails the test before it is lit. This runs only when no lit fragment can be discarded: no cutout
  picture, dissolve, automap slice, view-out pane or glass cut to the view out. It is off by default; `?prepass` or
  `?prepass=on` turns it on for an A/B on real hardware. The pass adds a draw for each run of cells in the view, and
  program and vertex-array binds, so compare the two by GPU time, not by the draw and bind counts.
- **Order.** Opaque meshes first, then the ground (so hidden ground fails the depth test), then the sky passes and the
  far ring at the far plane, shading only the pixels nothing nearer claimed. Water, flats, grass and falling weather
  compose after them.
- **The stream** builds pixel terrain on a worker (`src/world/terrain/terrainGenClient.js`, `generatePixelTerrain`);
  the worker gets its own copy of WOODS.WLD's bytes. `?terrainthread=off` runs the same kernel on the main thread. GL uploads,
  layout, collider and the pixel's publish stay on the main thread and breathe between frames.
- **Compiles** start at boot and are queued so no pass waits on its program (`Performance-Priority.md`).

### Distance

- **View distance.** Land view distance (`landViewDistance`, default 5; DFU's 3 on All off) sets the streamed grid.
  The fog's end scales with the live terrain distance over DFU's 2400 rows (Dynamic Skies' authored rows install
  verbatim). Outer-ring chunks build at a coarser stride; ghost rows give true central-difference normals at chunk edges.
- **Past the grid:** the middle ring (`src/render/midRing.js`), the far province ring of real heights with its own
  projection (`src/render/farRing.js`), the far field to the horizon (`src/render/farField.js`), trees carried a ring
  past the grid (`src/render/farTrees.js`, `src/render/farFlora.js`), landmark silhouettes
  (`src/render/farLandmarks.js`), and one haze law for every surface past the grid's fog (`src/render/horizonHaze.js`).
  A just-built pixel's tint eases in (`src/render/pixelFade.js`).

### The ground

Both terrain programs (classic and lane) are built from shared GLSL chunks, each the twin of a CPU module:

- **Ecotone** (`src/render/ecotoneGlsl.js`, `src/world/ecotone.js`): where two climates meet, a wandering, patchy border
  replaces the map pixel's straight edge; the neighbour's ground comes in as islands that grow toward the seam.
- **Roads** blend into their ground (`src/render/roadEdgeGlsl.js`); **coasts** blend their kinds and cut the sea on a
  wandering line (`src/render/groundEdgeGlsl.js`, `Water-Arc.md`).
- **Snow** lies by the snowpack's cover (`src/render/snowCoverGlsl.js`, `Biome-Precipitation.md`); a steep face over the
  snow cap's line is bare rock (`src/render/snowCapGlsl.js`).
- **The water bed** under enhanced water (`src/render/waterBedGlsl.js`).
- **Filtering.** The ground's tile array is mipped on both lanes, as DFU mips terrain. **Ground sharpness**
  (`groundSharpness`): Off (point over the chain), Default (4x anisotropy), Maximum.

### Small forms in exterior terrain

`src/world/terrain/groundRelief.js` shapes selected near-ground tiles from their grass, dirt, shore and rock corners. World-coordinate patches leave open ground between groups. Meadow hummocks have broad backs. Transition shelves turn their sharper sides towards bare soil or rock, with the exposed face taking that climate's ground art. The path mask leaves painted routes clear. The additions share the terrain draw, sun and seasonal cover. Walk heights use the original triangles. The streamed world and fixed exterior use the same rule. `?groundrelief=off` shows the underlying surface.

### Wind, grass and the sky

- **Wind** (`src/systems/wind/wind.js`, `windDrive.js`) is its own model in game minutes: a calm a day, a front at each
  weather change that rises over a three-hour lead, holds and rolls away, and gusts shaped by strength. One drift
  integral drives the clouds, shadows, grass, rain and windmills. Enhanced only.
- **Wisps** show the wind as faint streaks (`src/render/windWisps.js`); flats sway with it, or by Windfall's law while
  that mod is on (`Windfall.md`).
- **Grass** (`grassDensity`: Full, Half, Quarter, Off; style `grassStyle`, the meadow by default): the prototype's
  instanced field (`src/render/labGrass.js`), with the pixel-tuft style (`src/render/grassPixelArt.js`) and the owner's
  meadow art (`src/render/grassMeadow.js`). With Tamriel Lands, Meadow uses the solid tufts and understorey from the landscape's vegetation library. The jungle floor uses its own plants. Old profiles start with Meadow and keep their density. Grass dims at night.
- **Skies:** the classic painted panorama (`src/render/skyRenderer.js`); the port's dome (`src/render/enhancedSky.js`);
  Dynamic Skies; volumetric clouds; the aurora (`Dynamic-Skies.md`, `Volumetric-Clouds-Arc.md`, `Skyrim-Aurora.md`).

### Picture size and pace

- Consecutive opaque furnishings can share a pixel target when their screen blocks are disjoint and their shader and grid match. Each object keeps its own clear, depth and composite rectangle. Overlapping objects use separate passes.
- **Render scale** (`renderScale`: 100, 85, 75, 67 or 50%) draws the world into an image and presents it linear; it
  shares the retro image, and Retro Mode wins when both are on (`Retro-Mode.md`). The classic skin stays at 100%.
- **Frame rate cap** is DFU's `Video/TargetFrameRate`, applied when 30 or more and VSync is off, as DFU does
  (`src/systems/frameCap.js`).

## Rules

- A shader change is gated by `tools/bootProbe.mjs` and `tools/worldRenderGate.mjs`, not by lint or the node suite
  (`Enhanced-Environments-Arc.md`).
- An upload creates, fills and parameterises; it never draws or leaves a binding behind. Every foreign pass calls
  `markForeignPass`.
- A GLSL block shared by several programs lives in one leaf module and is interpolated, never copied.
- The classic lane keeps DFU's numbers; enhanced looks sit behind their switches.

## Daggerfall Unity

DFU draws through Unity: materials, a billboard batch, terrain tile arrays, Unity's lights and its own linear pipeline,
and interpolated transforms over a fixed simulation step. Departures: our own WebGL2 renderer with display-space classic
lighting (its falloff a recorded equivalence to Unity's point light); the fixed step's camera interpolated by hand; the
far rings, horizon haze and ecotone, which DFU does not draw.

## Code and tests

Core: `src/render/renderer.js`, `src/render/contract.js`, `src/render/glProgram.js`, `src/render/renderTarget.js`,
`src/render/frustum.js`, `src/render/bounds.js`, `src/render/staticBatch.js`, `src/render/depthPrepass.js`,
`src/render/billboardKey.js`, `src/render/flatAnimation.js` (DFU's animated flats), `src/render/windowEmission.js`,
`src/render/fogGlsl.js`, `src/render/orderedDither.js`, `src/render/perfMeter.js`, `src/render/glRelease.js`,
`src/render/gpuTrail.js` (the desktop app's crash trail).

Compile scheduling: `src/render/bootPrograms.js`, `src/render/warmPrograms.js`, `src/render/playPrograms.js`,
`src/render/mountPrograms.js`, `src/render/idleTurn.js`.

Lighting and post: `src/render/enhancedLighting.js`, `src/render/shadowPass.js`, `src/render/classicShadowLane.js`,
`src/render/airPass.js`, `src/render/lightClusters.js`, `src/render/lightId.js`, `src/render/cloudShadow.js`,
`src/render/retroPass.js`.

Ground, water and distance: the GLSL chunks above, `src/render/waterSurface.js`, `src/render/underwaterFog.js`,
`src/render/deepWatersRender.js`, `src/render/oceanHolesRender.js`, `src/render/columnGlsl.js`, the far modules above.

Sky and weather: `src/render/skyRenderer.js`, `src/render/enhancedSky.js`, `src/render/dynamicSkiesRenderer.js`,
`src/render/volumetricClouds.js`, `src/render/cloudNoise.js`, `src/render/cloudsArrival.js`, `src/render/auroraPass.js`,
`src/render/precipitation.js`, `src/render/rainCurtains.js`, `src/render/dryFall.js`, `src/render/lightningBolts.js`,
`src/render/windWisps.js`, `src/render/heatHaze.js`, `src/render/sunbabySkyRenderer.js`.

Characters: `src/render/characterMesh.js`, `src/render/characterSprite.js`, `src/render/skinPalette.js`,
`src/render/portraitRenderer.js`, `src/render/characterStage.js`.

Effects and events: `src/render/spellImpactFx.js`, `src/render/vfxGpu.js`, `src/render/killFx.js`,
`src/render/foeTelegraph.js`, `src/render/telegraphStyle.js`, `src/render/weaponGlowGlsl.js`, `src/render/auraRing.js`,
`src/render/auraPixel.js`, `src/render/armoryPass.js`; the gate (`src/render/gate/`), the Elite Gates (`src/render/eliteGates/`), the Super
dungeon (`src/render/superDungeon/`), the Starfall (`src/render/starfall/`), the dragon (`src/render/dragon/`), the
Sky-Ketch (`src/render/ketch/`), and the event passes (`src/render/rocketPass.js`, `src/render/newEraPass.js`,
`src/render/riteSmoke.js`, `src/render/serpentRender.js`, `src/render/deadlands.js`, `src/render/courtCrystals.js`,
`src/render/spoilsGlow.js`).

World pieces: `src/render/labGrass.js`, `src/render/grassPixelArt.js`, `src/render/grassMeadow.js`,
`src/render/lowPolyTreesRender.js`, `src/render/realWindows.js`, `src/render/windowLight.js`, `src/render/bannerPass.js`,
`src/render/shipFlagPass.js`, `src/render/navalRender.js`, `src/render/comeSailAwayRender.js`,
`src/render/ambientLifePass.js`, `src/render/nodeGlow.js`, `src/render/nodeGlint.js`, `src/render/npcMarkPass.js`,
`src/render/partyPingDraw.js`, `src/render/poiGizmoPass.js`, `src/render/meshAlpha.js`, the card tables
(`src/render/cardTableDraw.js`, `src/render/iliacTableDraw.js`, `src/render/gambitTableDraw.js`).

**The auras in Daggerfall's pixels** (`src/render/auraPixel.js`). Every aura look is answered at the middle of its
texel, a Daggerfall flat's pixel at most (`GLOBAL_SCALE`, 2.5 cm) and half of it at least, a power of two to a unit of
its surface. The ground and the strips measure it off the screen's derivatives. A card is at least 32 texels a side, the
cloth 256 each way, a wing's strand 64 along it and none across. A texel no bigger than the screen's pixel is answered
per pixel. A look's own line widths are at least a texel (`auraPx`), so a fine line is never lost between texels.

The light is cut to ten levels, the squares of tenths, its hue kept, by the ordered dither weighed in light so its mean
holds. A look that covers keeps its colour and has its cover cut to tenths. The Crystal Resonance's squares are its own
pixels and are never resampled. Aura Armory pieces take the levels alone. The passes set `uPixel` to 1; a probe's
`pixel = false` reads the designs per pixel and `'levels'` the levels without the snap (`PIXEL=1 node
tools/auraProbe.mjs` reads every design with the law on). No aura floats its third draw's cards over a rider: a horse,
a cart, a wagon's bench, a dragon, an Admin's /dragon (`src/scenes/auraHost.js` peerMounted). Pinned by
`test/render/aurapixel.test.js` and `test/render/auditaurapixel.test.js`.

Tests: `test/render/glstate.test.js` (every uniform declared where used), `test/render/boot2.test.js` (the entry's
static reach), `test/render/shadermount.test.js`, `test/render/perfface.test.js`, `test/render/retro1.test.js`,
`test/render/depthprepass.test.js` (the level drawn depth first, replayed pixel by pixel beside a twin drawn without).

## Open

- Character meshes draw with back-face culling off, because the rig's faces have inconsistent winding
  (`drawCharacter`); a stronger key light shows their back faces.

## Added on Dev (merged 2026-11-13)

- `campfireBillboards.js` - shared solid campfire and torch replacement, batch movement and resource ownership (HEARTH-LAYOUT, TORCH-3D).
- `treasurePiles.js` - solid dungeon loot and chains, shared mesh ownership, and per-prop pixel profiles (TREASURE-3D, DUNGEON-PROPS-3D).
- `charPixelLayer.js` - CHAR-PIX1 (2026-10-27, the owner: "сделай эту пикселизацию грамотно"; `04-Characters/Look-Bench.md`): the Morrowind bodies pixelated in place - drawn under the world's camera into a low colour + depth target, written back block by block with each texel's depth, on a grid locked to the screen. CHAR-PIX-AVG (2026-11-07, the owner: grey and white pixels on a black bra): a block was one point of the texture, so a fine-grained one (the underwear's fur hem, its grey stitching) gave a light grain the whole never shows; the low target is now drawn up to four times finer each way (src/render/charPixelLayer.js:"export const PIX_SUB_MAX = 4;") and a block is the mean of the body texels it holds, taken where the body covers half of it, at its nearest depth. Tests: test/render/charpixavg.test.js.
- Authored interior and dungeon wall torches probe their static collision geometry. A hit seats the bracket on the wall and tilts the torch about its collar. A torch without a nearby wall stands upright.
- Object pixelation applies to marked props and decor, including furniture and campfires. Terrain, snow and building geometry render directly. The NPC setting controls character meshes, standing horses, and billboard animals and enemies. The billboard shader samples on the same screen grid without a separate render target for each creature. These independent presentation controls depart from DFU DaggerfallBillboard.SetMaterial. The renderer and shared horse rig serve exterior.js, world.js, worldModes.js and dungeonContext.js.
- The player’s world mesh passes a bounding sphere from its posed box to `src/render/renderer.js` `drawCharacter`. This lets each light reject the body before replaying its depth. The same body is drawn through the character pixelation pass at the selected resolution.
## TORCH-3D (2026-11-11)
The owner requested the campfire approach for wall and floor torches in Dev.
Archive 210 records 6, 16, 17, 18 and 20 now draw original solid shafts,
metal cups, collars and cage prongs, with the campfire's sixteen volumetric
flame poses narrowed to the cup. The original record art was inspected from
the local freeware data to distinguish torches from candles and lanterns.
DFU reference: `DaggerfallBillboard.Update`, `SetMaterial` and `AnimateBillboard`
(Assets/Scripts/Internal/DaggerfallBillboard.cs). Fixed geometry deliberately
replaces camera-facing art; placement, point lights and the 12 fps fire cadence
remain shared. This follows the existing enhancedCampfire preference.
The renderer seam covers exterior.js, world.js, worldModes.js and
dungeonContext.js without growing those hosts, throughout Tamriel.
`src/world/torchModel.js` owns the variants; `src/scenes/torchVisual.js` owns
shared GPU leases and frees meshes, textures and emission on the last release.
Dungeon and interior batches fit wall fixtures to the nearest vertical face
of the static collider at collar height. The bracket spans from that face to
the collar, and the flame clears the stone even if the sprite pivot was
embedded. The shaft leans 18 degrees out about its collar, and the flame
rises vertically from the shifted cup. The wall probe samples above and below
the collar when it misses at collar height. If those short probes miss, a
wider search accepts inclined faces and seats the support at the actual hit
height. It ranks contacts by distance, height shift and slope, adapts the
bracket depth to the slope, and rejects a blocked bracket. A fixture without a verified wall
draws its 3D shaft and flame at the authored position without a bracket. A probe against the static colliders of twelve original
dungeons fitted 831 of 866 wall torches. The menu uses the existing saved preference key.
The dungeon static batch groups world-space models by material and cell. The main draw skips groups whose full geometry lies outside the camera frustum. Shadow replay still receives the full mesh and uses its own bounds.

`src/render/campfireBillboards.js` skips torch geometry outside the camera frustum using the mounted position and a bound that includes the bracket and flame. The billboard still owns the light and interaction. `test/world/torch3d.test.js` checks selection, frustum culling and shared resource lifecycle;
`tools/torchProbe.mjs` renders local front/back views using the game renderer.

In dense fixture batches, `src/render/fixtureDepth.js` reads the farthest existing scene depth in each 16-pixel-square tile once per batch. A flame layer skips its pixel pass only if its nearest possible depth is behind every tile its projected bounds and pixel blocks can cover. Near-plane intersections, uncovered tiles and unavailable scene depth keep the regular draw. The test uses the current camera and depth buffer. The two translucent shells of a flame share one snapshot of the incoming blend and depth-write state. Each shell restores it. A direct mesh fallback clears the snapshot.
## FIXTURE-3D (2026-11-11)
The owner requested the remaining dungeon lights. Archive 210 now has original
3D art for all thirty records, including braziers, candles, chandeliers,
hanging lanterns and floor posts. Unlit records keep dark materials.
This extends the departure from DFU DaggerfallBillboard.SetMaterial and
AnimateBillboard recorded above. Light positions, ranges and gameplay use
the authored flats. The shared switch is called 3D Light Fixtures.
Dungeon and interior placement reuse the static collider to bridge short
gaps between a hanging fixture and its ceiling. Exterior.js and world.js
inherit the geometry through the renderer and use authored suspension
lengths. WorldModes.js inherits the interior and dungeon placement.
There is no province gate. The fixture draw culls against the view before
creating a mesh or drawing its flames. The shared visual lease frees the
fixture meshes and materials with the last user.
The art revision leaves candles and floor lamps as they were. Braziers use
dark forged bowls with a recessed coal bed and rolled rims. Chandeliers use
iron hoops, candle cups and shaped straps. Unlit fixtures have no flame or
emissive material.
The reference art pass adds bent claws, ribs and rivets to both braziers. The
pedestal also carries inlaid marks and torn cloth. Chandeliers have wax runs.
The owner approved Blender model 03 as the shared pendant lamp. Records 8,
11, 12, 13, 22 and 24–27 use the same mesh and its five authored textures.
The packed GLB geometry keeps its UVs and uses a fixed model scale of 1.05 m for the pendant.
Linked chain geometry spans the authored suspension height and the measured
ceiling gap, so a long lantern sprite does not enlarge the housing or flame.
Record 12 uses a dark pane and omits the flame. Lit lamps use the shared animated candle flame and draw a separate
translucent pane over it. The renderer shares one GPU mesh
across these records and releases it with the last fixture user. Chandeliers
retain their wheel and candle geometry. The record selector is the seam
for adding distinct lamp variants later.
The classic street lantern replaces archive 210 records 14, 15, 28 and 29 through
`src/world/classicStreetLantern.js` `createClassicStreetLantern`. It retains the
authored flat height and ground position. Record 21 remains a candle stand.
The square post and stepped pedestal carry two opposing arms with six-sided amber
lanterns on town streets. There is no candle or flame inside. The single-arm
fixture uses the same mesh buffers and textures, released by the last fixture owner.
This departs from DFU `DaggerfallBillboard.SetMaterial` and `Update`: a fixed
solid mesh replaces the camera-facing quad. `src/world/streetLanternPlacement.js`
places a point light in each housing using the post’s position, angle and height.
`src/world/townLanternLayout.js` `layoutTownFlats` uses the authored town-block
positions as anchors. It omits elevated posts and looks for dry verges along
the town’s built streets, paved tiles and connected dirt lanes. In the streamed
world the finished terrain and path mask keep the post’s foot beyond the dirt
shoulder, including blended dirt and grass. It uses verges
clear of buildings and other posts in the block. The crossbar runs across the
road. A clear off-road anchor can stand when there is no suitable verge nearby.
DFU `RMBLayout.AddLight` places one light above each authored flat. The street-surface lift applies to both lights as to the post. Each
light has its own identity and uses the city-light budget, night schedule and
range. The two lights share the post's flicker. Classic sprite mode retains
DFU's original single light position.
The shared fixture path serves `src/scenes/exterior.js`, `src/scenes/world.js`,
`src/scenes/worldModes.js` and `src/scenes/dungeonContext.js`. The fixed and
streamed town builds mark their double-arm fixtures, including those in the
first town block (index zero). Interiors, dungeons and
other fixture placements use the single-arm mesh view.
`tools/blender/classicStreetLantern.py` reproduces the mesh, packed runtime data,
editable Blender scene and GLB exports. The winter GLB includes separate snow;
the runtime asset is bare. `test/world/classicStreetLantern.test.js` checks the
selector, authored bounds, geometry and pooled lifetime.

## TREASURE-3D
The separate 3D Loot card controls the dungeon pile presentation through
`enhancedTreasurePiles`, enabled by default. It takes effect on the next draw
and is independent of 3D Light Fixtures and static dungeon props. Turning
it off draws the existing sprite batches, preserving pickup and saved loot.
Scene-authored dungeon treasure uses eleven owner-selected solid props. Random
piles keep approved rolls and deterministically remap the others. Fixed
placements use their authored record,
and its billboard still owns the pickup, visibility and save state. Other
records use their packed RDB appearance when present. The fifteen fixed models in `src/world/dungeonRdbArt.js` do not
enter the random loot presentation pool. This changes only the presentation of DFU
GameObjectHelper.CreateLootContainer and its DaggerfallBillboard.
DungeonContext opts in both initial placement and restore. WorldModes
inherits dungeon presentation. World and Exterior share the renderer
but their unmarked piles keep their existing presentation. The renderer
shares mesh and paint resources across marked batches and releases them
when the batches retire. No ARENA2 art is included in the solid props.
Sacks have uneven gathered cloth, a double cord wrap, a knot with two
loose ends, and stitches following a fold. The tall sack and the shorter
sacks in mixed piles use distinct proportions. The pile appearance is
stable by dungeon and placement in offline and online play. Treasure paint
uses 16px tiles and the blades use narrow bevels on a flat silhouette. Vessel tops
use planar UVs to keep pixel blocks from stretching across the lid. Large
projected treasure bounds increase object pixel size according to the pile
profile. Weapon piles keep their established response. Coin piles cap growth
earlier and chests use a coarser grid up close with a denser wood texture.
Small piles use the selected tier directly and HD still bypasses the pass.
## DUNGEON-PROPS-3D

Authored RDB billboards may use existing placed-furnishing models through `src/world/dungeonFurnishingDonors.js`.
Their render gate is 3D Dungeon Props. Their source batch keeps its placement and draws while an external model
is unavailable. Record 206:11 shares the hanging skeleton and fits its hook and feet to the original sprite's height.
The packed RDB set also binds six regional plants and four standalone props through the same gate. Landscape meshes
keep their authored cutout foliage and fit the RDB sprite's dimensions. The Woodborne Hall stake (100:13) also fits the
sprite's height and uses the blood surface atlas for the stains and the pool at its base. `tools/bakeDungeonRdbArt.mjs`
builds the pack from project meshes and painted textures.

Standalone 3D replacements in dungeons and settlements use their projected model bounds for the pixel grid.
Small or distant props use the selected tier. Approaching a large model increases its block size up to the
family limit. Trees, flowers and the packed dungeon vegetation use Landscape. Furnishings, loot and potted
decor use Objects and decor. Crop cells and the instanced landscape keep a shared grid across their batches.
Translucent glass on a placed prop uses the same grid as its frame and keeps its material opacity on resolve.
Two-sided RDB foliage stores each triangle once and draws with back-face culling disabled for that material.
Placed RMB models index identical corners after fitting the texture atlas. Positions, normals and UV seams
are preserved, along with triangle order and the glass material range.

- **Burials.** Wooden coffins have joined inner and outer walls, solid rims and thick lids. Stone sarcophagi preserve the original lid poses and ankh. Open cavities place the skeleton on its back and fit nearby treasure where space permits.
- **Furniture and storage.** Tables, seats, chests and crates use distinct plank, grain and end-grain treatments. Closed storage chests keep their searchable identity. Open loot chests show their contents.
- **Cells and devices.** Standing cages have solid bars, doors and plank decks. Torture devices use distinct frames, stone or iron surfaces, and solid fittings. Blood marks are part of the material.
- **Placed tableware and tools.** Daggerfall Unity's [GameObjectHelper.CreateDaggerfallBillboardGameObject](https://github.com/Interkarma/daggerfall-unity/blob/master/Assets/Scripts/Utility/GameObjectHelper.cs) supplies the archive and record billboard reference. DFO draws selected authored flats with models from the player's attached Morrowind data through the same NIF loader as dropped loot. The model uses the flat's base. Established goblet, bottle and flask records use their authored flat dimensions with the original object pixelation path. Books and selected new tabletop objects cap the flat's size. Quartos use a 0.30 m cap, two thirds of the authored 0.45 m height of goblet TEXTURE.200 record 0. Capped tabletop NIFs and assembled props use the Objects pixel grid at the furniture setting without the adaptive ground-loot footprint. HD bypasses pixelation. Standalone closed and open books, scrolls, parchment and bread use corresponding Morrowind meshes. Book and parchment stacks, scroll pairs and bottle clusters preserve their multiple objects. Each stack uses the fitted height of each lower mesh for contact. Assemblies keep the authored flat visible until all components are ready. Barrels pick an alternate by authored position and fit within 0.78 m, based on the 0.777 m ARCH3D barrel 41822. The two standalone wicker baskets fit within 0.58 m, based on the small ARCH3D crate 41818 at 0.577 m wide. Storage meshes retain their object pixelation path. Placed tableware includes the silver goblets from archive 200 and the bottles, flasks and wide jars from archive 205. The 3D Ground Loot preference controls placed replacements too, and selected furnishings fall back to shared low-poly meshes when the Morrowind model is unavailable. Other selected records retain their flats until their models are ready. The streamed world uses pixelBuild, the standalone exterior uses exterior, and worldModes uses interiorContext. dungeonContext has its own furnishing pass.
- **Basin water.** The well and fountain meshes use the living ponds' wind ripples and sky reflection from `src/render/pondSurfaceGlsl.js`. Basin UVs control the depth tint at the edge. The roof shelters the well's surface. Fountain jets still send out small rings where they land. The streamed world and standalone exterior pass the current sky and wind to the mesh shader. Interiors and dungeons use the calm fallback.
- **Street fountain.** The port replaces ARCH3D model 41220 with its own octagonal basin, moulded rim and low spout. Daggerfall Unity's [GameObjectHelper.CreateDaggerfallMeshGameObject](https://github.com/Interkarma/daggerfall-unity/blob/master/Assets/Scripts/Utility/GameObjectHelper.cs) uses the original ARCH3D geometry. The replacement retains the original basin footprint, water level, placement ID and water-source interaction. Its mesh is built by `src/world/streetFountain.js` `buildStreetFountain`. The two pentagonal variants (41221 and 41222) retain their own ARCH3D footprint and waterline, with a broad bevelled coping above the waterline, a stepped plinth and a filled upper bowl. Their water and the octagonal pool share narrow falling streams and basin-local animated ripples in the classic and enhanced mesh shaders. The streamed world and building interiors keep the fountains out of the static merge so their material and Objects pixelation survive. The standalone exterior draws them through the same data pipeline.
- **Courtyard fountain.** Daggerfall Unity lays this outdoor flat through [RMBLayout.AddMiscBlockFlats](https://github.com/Interkarma/daggerfall-unity/blob/master/Assets/Scripts/Utility/RMBLayout.cs). DFO replaces TEXTURE.212 record 2 with its own low-poly model through the placed-furnishing path. The octagonal basin, coping, pedestal and plinth share a 64 by 64 atlas of weathered grey-brown stone with dark joints and damp faces. The street fountain shader uses the two stream impact points for muted ripples and small splashes on the dark pool. Placement, collision and drinking still use the original record. The streamed world and standalone exterior use the common furnishing path. worldModes and dungeonContext need no separate placement. The treasure3d test checks the selected record, the dry variant, the placement and the water materials.
- **Wells, pumps and dry fountains.** `src/world/placedWaterSources.js` `buildPlacedWaterSource` replaces the default billboards from [RMBLayout.AddMiscBlockFlats](https://github.com/Interkarma/daggerfall-unity/blob/master/Assets/Scripts/Utility/RMBLayout.cs) for TEXTURE.212 records 0, 3, 8 and 9. The covered well has a stone shaft, a braced gable roof and a timber winch. The rope wraps around the winch drum and hangs from it to the iron bail of a hooped wooden bucket. The two hand pumps use green and dark metal. The dry fountain uses the working fountain's stonework and spouts with a bare, stained basin. The shared placed-furnishing path retains the original flat's scale, collision and interaction in the streamed world and standalone exterior. worldModes and dungeonContext use the same renderer without separate placement. The texture used for open water (85:0) remains a material. The streamed world keeps grass roots and their sway outside the stone rims of the well and courtyard fountains.
- **Town signs.** `src/world/townSignModels.js` `buildTownSign` replaces the default billboards from [RMBLayout.AddMiscBlockFlats](https://github.com/Interkarma/daggerfall-unity/blob/master/Assets/Scripts/Utility/RMBLayout.cs) for TEXTURE.212 records 4–6. Two hanging signs share timber boards and a wrought iron bracket. Record 4 adds ivy. The signpost carries four wooden arrows. The shared furnishing path retains the placement, collision and original fallback in the streamed world and standalone exterior. worldModes and dungeonContext have no separate sign placement.
- **Building signboards and the Helbenar cart.** Enhanced exteriors fit the 19 carved panels and their borders to the size and position of the original TEXTURE.333 panels. The timber mounts, braces, metalwork and suspension come from the same authored mesh. Their feet sit at the original ground level. The posts are solid and the boards are ray-only. The cart stands on its recorded lot in Helbenar, outside the Bay. `src/world/townShopArt.js` assigns both a projected footprint for Objects pixelation. The signboards, street lanterns, covered wells and shore timbers use smaller blocks as their projected footprint shrinks. The streamed world and standalone exterior share the sign models. This departs from RMBLayout.AddProps, which draws the original ARCH3D meshes.
- **Shore posts.** `src/world/shorePost.js` `buildShorePost` replaces the default billboard from [RMBLayout.AddMiscBlockFlats](https://github.com/Interkarma/daggerfall-unity/blob/master/Assets/Scripts/Utility/RMBLayout.cs) for TEXTURE.212 records 13 and 14. Both use hewn timber and an iron pin. Record 14 has damp wood and a tuft at the foot. The shared placed-prop pass keeps the flat's collision and fits the post to the pond floor through the rack path in the streamed world. The standalone exterior shares that renderer. worldModes and dungeonContext need no separate placement.
- **Town yard props.** `src/world/townYardProps.js` `buildTownYardProp` replaces the default billboards from [RMBLayout.AddMiscBlockFlats](https://github.com/Interkarma/daggerfall-unity/blob/master/Assets/Scripts/Utility/RMBLayout.cs) for the bundled net (TEXTURE.212 record 7), two piles of split firewood (212 records 11 and 12), the rubble heap and the scarecrow (TEXTURE.211 records 3 and 20). The net has uneven rope cells and wooden floats. The existing haystack (212 record 1) uses lopsided bundles and short straw fringes. The shared furnishing path uses the authored base, dimensions and collision in the streamed world and standalone exterior. worldModes and dungeonContext need no separate yard-prop placement.
- **Town market props.** `src/world/townMarketProps.js` `buildTownMarketProp` replaces the default billboards from [RMBLayout.AddMiscBlockFlats](https://github.com/Interkarma/daggerfall-unity/blob/master/Assets/Scripts/Utility/RMBLayout.cs) for the filled wicker basket and two-wheel handcart (TEXTURE.205 records 10 and 28). The basket has a loop handle and packed crops. The cart has an open plank bed, paired wheels and resting feet. The shared furnishing path keeps the original flat's placement and collision in the streamed world and standalone exterior. worldModes and dungeonContext need no separate market-prop placement.
- **Waterside racks.** The two TEXTURE.212 records 15 and 16 use original low-poly wooden frames in place of the billboard stood by Daggerfall Unity's [GameObjectHelper.CreateDaggerfallBillboardGameObject](https://github.com/Interkarma/daggerfall-unity/blob/master/Assets/Scripts/Utility/GameObjectHelper.cs). The `src/world/waterRack.js` `buildWaterRack` builder shares square weathered timber, offset diagonal bracing and a compressed reed bed under overlapping fans with drooping outer leaves across both records and adds the tall pole to record 16. The replacement keeps the authored base and uses the existing placed-prop switch and Objects pixelation. The streamed world and standalone exterior use their common placed-furnishing path. Interior and dungeon placement need no separate rack wiring.
- **Spear bundles.** TEXTURE.211 record 14 uses the shared `buildDungeonFurnishing` model at its authored base and size in exterior layouts. The placed-prop pass retains the billboard as a fallback under the 3D Ground Loot preference.
- **Fluted column and loose wheel.** TEXTURE.203 record 5 reuses the carved dungeon column at the authored width and height. TEXTURE.211 record 17 reuses the dungeon furnishing's rim, spokes and axle as a loose wheel resting on the ground. Its diameter follows the authored sprite width, and the wheel retains its model proportions. Both use the shared placed-prop pass.
- **Gabled headstones.** ARCH3D 43051–43054 share a beveled stone profile with the original footprint, lean and four inscription variants. `src/world/gabledHeadstones.js` registers the new models under their existing placement IDs. Both faces use TEXTURE.073, and the edges use the original stone materials.
- **Helbenar general store.** In enhanced Helbenar at (3269, 543), the general store with ARCH3D model 245 uses a stepped exterior built from its painted elevations. The roof has a level ridge and overlapping shingle courses. The arched windows have solid amber panes, raised stone surrounds and sills. The window glass and porch lantern follow the town's window light after dusk. The porch has timber posts and a separate cutout for its flowering vine. The atlas combines the elevations with the supplied plaster, brick, wood, stone and shingle textures. The brickwork and stone foundation wrap continuously around all four corners. `tools/buildings/helbenar_store.py` builds the visible exterior and a simpler collision mesh from the same walls, roof, porch and threshold. The original RMB record supplies the shop entrance and interior.
- **Garden trees.** TEXTURE.213 records 16 and 17 use a forked trunk and a crown adapted from the Helbenar shrub meshes and pigments. The flowering record retains pink blooms. The shared placed-prop pass fits the trees to their original placement and dimensions and uses the existing 3D Ground Loot preference.
- **Fallen branches and garden flowers.** TEXTURE.213 records 11 and 12 use forked limbs and the woodpile's bark and end grain. The weathered variant uses cooler bark and a different arrangement. Heights account for the sprite's painted perspective. The nine garden flowers in TEXTURE.254 use Helbenar groundcover leaves, curved stems and folded flower heads with distinct silhouettes and colors.
- **Apple and potted plants.** TEXTURE.213 records 1 through 3 use the apple and two pots in `src/world/approvedGardenProps.js`. The apple retains its original 0.125 m width. The round vessels have separate rims and soil, with long or broad curved leaves. The placed-prop pass retains the authored base and dimensions and uses the existing 3D Ground Loot preference.
- **Hanging plants.** TEXTURE.213 records 13 and 14 use the trailing plant and the three-cord planter in `src/world/approvedGardenProps.js`. They use the authored width and height, with the highest point of the hanger at the top of the original flat and the trailing foliage below the pot.
- **Potted foliage.** TEXTURE.213 records 4 and 5 use the rounded shrub and the tall three-stem plant in `src/world/approvedGardenProps.js`. The duplicate pictures at TEXTURE.205 records 38 and 40 share the broad-leaf and tall meshes from TEXTURE.213, with each placement scaled from its own sprite record.
- **Cabbage beds.** TEXTURE.301 record 18 and the temple garden alias 10035 record 1 share the cabbage in `src/world/gardenCabbage.js`. `src/render/placedGardenCrops.js` merges plants of one record within each eight-metre cell, limits uploads per pass, and retains the original sprite while a cell is distant or waiting for its mesh. The replacement uses the 3D Ground Loot preference.
- **Cereal fields.** TEXTURE.301 records 19 and 21 use the golden and green cereals in `src/world/gardenCereal.js`. The approved silhouettes reuse Helbenar stems with modeled ears. Each cereal uses a padded material atlas so a cell of one record draws as one material. The close meshes use the same positions and dimensions as the field's sprite records.
- **Sunflowers and vines.** TEXTURE.301 records 3 and 4 use two arrangements of sunflower heads, and records 7 and 8 use the narrow fruiting vine and the broad-leaf vine in `src/world/gardenFloweringCrops.js`. Their fitted meshes use the same cell pass as cereals, with a single padded texture atlas per family and the original sprites at distance.
- **Temple herbs and flowering beds.** TEXTURE.301 records 12 and 15 and their temple aliases 10035 records 2 and 3 share the fitted low flowering bed and lavender in `src/world/gardenHerbCrops.js`. They retain their authored placements, use low-detail geometry with one atlas per plant, and return to the original pictures at distance.
- **Temple shrubs and tall flowers.** TEXTURE.301 records 13, 14, 16 and 17 and their temple aliases 10035 records 5, 6, 4 and 7 share the white-flowered shrub, red-berry shrub, yellow-flowered shrub and tall lilac plant in `src/world/gardenTempleCrops.js`. They use the same near-cell meshes and distant sprite fallback as the other temple beds.
- **Field crops and garden groundcover.** All 24 TEXTURE.301 records have a mesh in the nearby outdoor pass. `src/world/gardenRemainingPlants.js` covers the mountain bundles, desert stalk, sheaf, berry plants and low groundcover, plus the Sentinel rosette 213:15 and earth mound 253:21. Each family shares one padded atlas. The cells follow the authored bases, flat dimensions and field spacing and keep their original distant pictures.
- **Standing stones, basin and shovel.** `src/world/outdoorStoneProps.js` fits the plain and lichen-covered standing stones (212:17 and 212:18) and the carved limestone basin (212:10) to the authored flat bases and dimensions. `src/world/groundShovel.js` gives 214:1 a low, continuous blade and shaft. Its placement scales uniformly from the sprite's width to keep the shovel flat at the original base.
- **Storage props.** `src/world/outdoorStorageProps.js` fits the tied reed bundle 211:30 and hanging fish 211:11 to their authored sprites. The coal heap 200:17 and spilled grain 10024:1 scale uniformly from their sprite widths so their height follows the shaped heap. Each model uses a padded material atlas.
- **Loose fish and pipes.** `src/world/outdoorFishAndPipes.js` reuses the storage fish mesh for the pile 211:8 and single fish 211:10. Both use a uniform scale from the sprite's width to keep their profile on the floor. The single pipe 211:24 and pipe pair 211:25 share the bent stem, hollow bowl and wood atlas, fitted to their respective sprites.
- **Yard tools.** `src/world/outdoorYardTools.js` fits the twig broom 214:10, open wooden bucket 200:19, cloth tripod 211:13 and broom in a wooden mortar 214:5 to their original sprite bases and dimensions. The broom shaft rests against the inner rim of the mortar. Each prop uses one padded material atlas.
- **Market goods and fixtures.** `src/world/outdoorMarketProps.js` replaces 48 placed records, including carpets and hats 204:2–8, cheese 10021:6–9, food and vessels, the scythe 214:7, broken column bases 203:2–3 and a framed picture with candles 211:51. The shared exterior and room furnishing pass retains the authored sprite bases. The carpet uses the dungeon mesh as its basis and has its own exterior materials. Peach 10021:3, olives 10021:4, grapes 10021:14, cabbage 10021:16 and the grain sack 10024:2 share the atlas in `src/world/outdoorProduceProps.js`. The quill and inkwell 211:1, pale grapes 10021:15, soft cheese 10021:10, porridge 10021:12 and fruits 10021:0–2 share the atlas in `src/world/marketTableProps.js`. The olive dish, grain sack, scythe, single fish 211:9, cheese rounds and porridge scale uniformly from the sprite width.
- **Small table props.** `src/world/marketMiscProps.js` covers the hourglass 208:6, scales 208:3, mirrors 208:1 and 208:5, brush 214:12, flower vase 213:6, cushions 200:11 and 200:13, folded fabrics 204:0, skillet 218:4 and the two pots 218:2–3. The hourglass draws its glass as a translucent range of the same mesh after the solid frame and sand. Flat pieces preserve their proportions using the sprite width.
- **Wooden tables.** Models 41108, 41109, 41112 and 41121 use the board and leg grain from `src/world/timberTableFinish.js` in the classic model loader. Their vertices, collision and authored tabletop height come from the original mesh.
- **Rare tabletop props.** `src/world/marketRareProps.js` adds the sack, long pipes, house miniature, wooden tablet, mace, ingots, pendant and ring. DET 10025:2 reuses the fitted planter from TEXTURE.213 record 4. `src/render/rareMarketAppearance.js` loads the bundled steel helmet and fits the attached Morrowind steel pauldron and book meshes, with the original sprites visible while their replacements are unavailable. The placement pass uses the existing 3D Ground Loot preference in the streamed world, standalone exterior and interiors. The decorations from TEXTURE.216 are keyed by placed record. The dungeon's random treasure renderer keeps its independent selection.
- **RMB decor catalogue.** `src/world/placedRmbProps.js` `placedRmbProp` lists the placements covered by the furnishing pass, including old DET aliases, the grave cross, furniture, implements and ingredients. `src/world/placedRmbMesh.js` `buildPlacedRmbProp` draws the authored art, reuses shared dungeon meshes for chains and remains, and reads any required Morrowind meshes from attached data. Transparent glass shares its solid model's buffers and draws after the solid submesh. The original sprite covers an unloaded or unavailable model. Visible replacements enter the render pass in bounded groups. RMB placement stays separate from dungeon treasure selection and dropped inventory.
- **Sprite replacements.** Chains, remains, suspended cages, furnishings and cave props retain the authored placement role. Morrowind remains use the player's attached assets. Floor stains stay flat.
- **Pixelation.** Classic prop families have fixed object profiles. Stone burial shells and their skeletons share a fixed 1.5 multiplier. Loot uses its own bounded footprint profile.
- **Review in game.** In a local Dev offline dungeon, press backquote (ё) to open the spawner. Choose a family and place a model or a part of the family. Camera mode uses Alt+Shift+Enter for the selected prop. Previews are scene-owned and clear together with their collision.
- **Scope.** The reviewed furniture is wired in DungeonContext. WorldModes and the standalone dungeon draw it through the shared renderer. Exterior, World and Interior keep their existing furniture. Burial placement departs from DFU RDBLayout.AddModels and AssignFixedTreasure by fitting the visible shell and treasure to the cavity. Sprite replacements depart from RDBLayout.AddFlats.
- **Open review.** Burial accessories, unclassified furniture and storage, banners, statues, columns and the miscellaneous RDB group retain their original models. Moving instances, loot clearance and camera-motion review remain open where listed in the audit.
The [dungeon decor audit](../../docs/Dungeon-3D-Decor-Audit.md) tracks model IDs, example RDB blocks and visual acceptance.
