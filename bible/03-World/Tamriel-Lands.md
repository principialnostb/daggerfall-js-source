# The Lands Past the Bay

Every biome zone past the Iliac Bay wears its own ground, grows its own nature flats and stands its own landmarks, so
Skyrim, High Rock, Hammerfell, Summerset, Elsweyr, Black Marsh and Morrowind each look like their lore. Cyrodiil has
the Jungle of Bantha (`Bantha-Jungle.md`) and Valenwood its graht-oaks (`Graht-Oaks.md`); Black Marsh's Blackwood is one
country with Cyrodiil's. The zones themselves are `Tamriel-Biomes.md`'s. The table is
`src/world/tamriel/tamrielLands.js` (`LANDS`).

## How it works

- **The ground: a zone's dress** (`src/world/tamriel/groundDress.js`). Daggerfall grows its ground from four sets of 56
  tiles (TEXTURE.002, .102, .302, .402). A dress lays the zone's colours over the set as it is drawn (the classic records
  or the texture pack worn over them), keeping the set's grain, tile shapes and transitions. Each class (water, dirt,
  grass, stone, paving) has a prototype read off the set; transition texels share classes softly, then crisply. A
  dressed class is a gradient map: a four-colour ramp from the zone's research, read at the texel's luminance, with
  some of the texel's own noise kept, laid at an albedo that matches the renderer's light. Flecks (pumice, tundra
  cotton, petals) are single-texel cells. The dress runs on its own worker, the page's thread the fallback.
- **Never dressed:** water (its alpha carries the puddle mask), the town's paving, and every winter set. A snowless
  winter set is its summer's, dressed.
- **The growth** (`src/world/terrain/terrainNature.js` `layoutLands`). A zone's recipe lays Daggerfall's own nature
  flats (TEXTURE.500-510, any climate's) by the forest law, with the zone's woods share (the field's quantiles measured
  over the continent, `FOREST_QUANTILES`, `tools/landsMeasure.mjs`), its tree picks in a wood and cover picks on a plain.
  Flats are chosen as they stand: Low Poly Trees replaces most nature records with its own mesh, so dead trees come from
  `DEAD_TREES`. Skyrim's four Lands zones also grow the port's plant archive (`SKYRIM_FLORA_ARCHIVE` 38362,
  `src/world/tamriel/skyrimFlora.js` / `skyrimFloraArt.js`, pictures under `src/assets/skyrim/flora/`) as crossed cards and
  hanging moss (`skyrimFloraMesh.js`). Artists preview a full Lands pixel at `/2d-playground`
  (`src/tools/floraPlayground.js`).
- **The landmarks** (`src/world/lands/landProps.js`, `src/world/lands/landPropMesh.js`). Features no flat stands,
  procedural low-poly meshes from each kind's seed, flat-shaded, three LODs: Morrowind's parasols, pods and xylaria;
  spires, hoodoos, crags, standing stones and termite mounds; the Hist; reed beds and sugarcane; Summerset's vineyard
  rows. They stand off roads, water, steep faces and beaches, on the lowest ground, and flats keep off their feet.
- **The far views** (`src/render/farFlora.js`, `src/world/terrain/floraCover.js`, `src/render/farTrees.js`). With the
  row on, the far ring, middle ring and far field ask a pixel's zone for its woods, its trees' art (`landTreeArt`) and
  its dressed ground (`landGroundArt`). Only Trees among a recipe's picks count as canopy afar.

## Rules

- Each region gets proper landscape details, textures and refined detail, researched from the lore, without breaking
  anything; Cyrodiil and Valenwood excepted (the owner).
- The switch: the Features row `tamriel-lands` (Lands of Tamriel) in either interface, on by default, forced on
  online, because Logging's trees and the landmarks' bodies must stand where the room agrees.
  `?lands=off` is the offline kill door (`src/systems/landsSwitch.js` `tamrielLandsOn`). Off, every zone wears its
  climate's ground and flats as the biome zones lay them, byte for byte. Landforms, forests, road verges and climate
  blending follow their world settings in either interface. Grass, water, and terrain lighting follow their own settings.
- The ground is dressed, not repainted, so the player's texture pack still dresses the land past the Bay.
- The flats are Daggerfall's own, save Skyrim's four Lands zones which also grow the port's plant archive; landmarks are
  only what no record stands.
- The Tenmar and Murkmire stay off Bantha's storeys (the jungle is Cyrodiil's) and grow Daggerfall's rainforest and
  swamp instead.
- Winter is the snow's: no winter set is dressed and the landmarks wear no snow of their own.
- A zone's trees are the trees its lore names.
- On the Bay nothing changes.

## Daggerfall Unity

DFU shows no province past the Bay. The dressed ground, the zones' flats and the landmarks are the port's own departure
(THE LANDS PAST THE BAY).

## Code and tests

- `src/world/tamriel/tamrielLands.js` - the zones' table
- `src/world/tamriel/groundDress.js` - the dress
- `src/world/terrain/terrainNature.js` `layoutLands` - the growth
- `src/world/tamriel/skyrimFlora.js` / `skyrimFloraArt.js` / `skyrimFloraMesh.js` - Skyrim's plant archive
- `src/tools/floraPlayground.js` - `/2d-playground` Lands pixel preview
- `src/world/lands/` - the landmarks
- `test/world/tesalands_ground.test.js` - the dress, its worker and the ground sets
- `test/world/tesalands_flora.test.js` - the recipes, borders, woods shares and far views
- `test/world/tesalands_props.test.js` - the landmarks' meshes, placement and laws
- `test/world/skyrim_flora.test.js` - the Skyrim plant catalog and meshes
- `test/tools/flora_playground.test.js` - the playground entry

### Helbenar and rural Stonefalls

The Enhanced architecture family covers Helbenar (3269, 543) and ordinary dwellings, shops and taverns in rural settlements of the Stonefalls biome. A temple estate can have both local cottages and a landmark temple. The RMB building type and the presence of a native building entrance select the individual shell. The original footprint, eave line and door targets locate each building. Flat roofs receive pitched covers fitted to the outline of each wing. Raised entrances keep an exterior landing. The three local showcase models take precedence in Helbenar. Player home decoration uses the same roof profile as the street. [Geographic and building selection](../../src/world/tamriel/stonefallsFamily.js) · [Roof profiles](../../src/world/tamriel/stonefallsRoofPlan.js)

The other exteriors take their framing, thatch or urban roof treatment from forms 156, 205 and 245. The dry-climate wall record supplies the local masonry and window profile. Repeated copies of an ARCH3D building cycle through six finish sets within a town. Material archive 8260 supplies metric wall and roofing tiles, fitted doors, projecting plinths, bonded corner stones and separate window light masks. Ordinary exteriors share the town's static draw batch. Overlapping courses and convex ridge caps follow each roof material. Exposed room ceilings on lower wings receive pitched roofs fitted around upstairs openings. The original shell handles walls and entrances. Replacement roofs take over collision where the native gable or deck has been removed. Two nearby hearths under one continuous pitch can share a masonry stack with two flues. [Geometry](../../src/world/tamriel/stonefallsGeometry.js) · [Material records](../../src/world/tamriel/stonefallsMaterials.js) · [Chimneys](../../src/world/tamriel/stonefallsChimneys.js)

Enhanced yard boundaries use local oak, lime render and stone. The RMB pieces retain their recorded placement and collision. Open rails have pegged posts, board screens have ledges on the yard side, and timber end grain runs across the cut. Native rubble fences retain their stepped crests and gateways. The town fabric follows the same yard and walking plan in both skins. A connected enclosure carries one finish around its corners, with a plinth, coping and capped gateposts. This regional finish extends the placements supplied by DFU’s RMB layout. [Fence selection](../../src/world/tamriel/stonefallsFences.js) · [Yard walls](../../src/world/tamriel/stonefallsBoundaryWall.js) · [DFU RMBLayout](https://github.com/Interkarma/daggerfall-unity/blob/master/Assets/Scripts/Utility/RMBLayout.cs)

Helbenar’s Enhanced exteriors use the original RMB placement and entrance on each lot. The two cottages of ARCH3D model 205 in `RESIAS06.RMB` share a thatched exterior with a separate masonry chimney at each recorded hearth. The plaster, fieldstone, straw and leaded glass have their own cottage atlas. Its emission mask admits the evening light through the panes. The two residences retain their individual building records and interiors. `src/world/tamriel/helbenarStore.js` selects the local exteriors. `tools/buildings/house205.mjs` fits the cottage to its original wings and roof ridges.

Enhanced shop signs use the placements from DFU's `RMBLayout.AddProps` and the board dimensions from the original mesh. `src/world/townShopArt.js` supplies the new boards and mounts. The general store has carved lettering on oak planks and a metal rim. The parked Helbenar cart has its own material archive, loaded before the mesh is drawn. Its pixel blocks get smaller at a distance and blend partial coverage around the spokes and rims.

Enhanced settlements finish placed hills from the RMB resource pack with the local ground set and exposed stone on steeper faces. `src/world/townHillFinishes.js` fits their lower slopes, keeps the crests and supplies the same geometry to collision and the streamed world's grass placer. Where the ground supports a meadow, it grows on the hills' soil and turf and respects roads and building clearance.

The enhanced landscape at (3269, 543) dresses the summer ground with loam, turf and stony relief and mixes deciduous trees, conifers, undergrowth and rocks. Its dry green turf samples the pond lip's fine sod and stubble scales, fading with the grass share at mixed edges. The village meadow mixes low sod, arching blades and seeded stems in patches with clover and sparse blossoms. Within twelve metres, the village meadow adds six folded mesh blades around a textured core of fixed height. The colour, normal and depth maps bake the same folded, overlapping leaves. At short range the interior texture shifts with the view inside a fixed silhouette. Opaque leaves cast contact shadows in the colour map. Each blade bends at the midrib and responds to the shared gust with its own stiffness. Flowering tufts carry two cupped blossoms on their stems. Tufts follow the grassy side of road transitions and resume on the dry upper quarter of water-grass banks. The distant meadow uses its simpler cards. Tree roots carry irregular leaf or needle litter over turf, and village trees vary in height. Near pines have uneven tiers and the deciduous crowns turn above the fork. At three-material bank corners, the dry sides use their neighbouring turf, soil or rock and the water corner takes the bed mask. Adjacent map pixels retain their regional recipes.
