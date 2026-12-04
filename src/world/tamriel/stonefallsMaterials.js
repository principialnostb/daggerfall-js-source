import { addVendorTextures } from '../../systems/textureReplacement.js';

export const STONEFALLS_ARCHIVE = 8260;

// Keep each tile in its own repeatable texture. A sloping gable or long rear
// wall can cross any number of UV repeats without sampling another material.
const files = [
  'limewash', 'chalkwash', 'earth-render', 'wattle-render', 'fieldstone', 'sandstone-ashlar', 'kiln-brick',
  'moss-plinth', 'split-slate-plinth', 'dressed-plinth', 'cedar-shakes', 'silver-shakes', 'marsh-reed', 'wheat-straw',
  'fired-pantiles', 'slate-roof', 'oak-beam', 'weathered-beam', 'elm-boards', 'brick-face', 'stone-face',
  'sandstone-face', 'sill', 'iron', 'strap-door', 'ledged-door', 'arched-strap-door', 'diamond-glass', 'quarry-glass', 'casement-glass',
  'basalt-courses', 'lichen-ashlar', 'ochre-brick', 'red-quoins', 'grey-quoins', 'ochre-quoins', 'terrace-flags',
  'bound-thatch-ridge', 'cut-thatch-eave', 'pantile-ridge', 'slate-ridge', 'shake-ridge',
  'fence-oak', 'fence-endgrain',
];
const [
  limewash, chalkwash, earthRender, wattleRender, fieldstone, ashlar, kilnBrick,
  mossPlinth, slatePlinth, dressedPlinth, cedar, silver, reed, straw, firedTile, slateRoof,
  oak, weatheredWood, elm, clay, stone, sandstone, sill, iron, strap, ledged, archedStrap, diamonds, quarries, casement,
] = files.map((_, record) => record);

export const STONEFALLS_MATERIAL = Object.freeze(Object.fromEntries(files.map((file, record) => [file, record])));
const common = { boards: elm, iron, sill, tile: firedTile, slate: slateRoof };
const { 'red-quoins': redQuoins, 'grey-quoins': greyQuoins, 'ochre-quoins': ochreQuoins } = STONEFALLS_MATERIAL;

// Exposed stone has a complete bond; returns and voussoirs sample a single
// stone face so an arch never acquires a second set of joints.
const finishes = [
  { name: 'ochre limewash', wall: limewash, plaster: limewash, foundation: mossPlinth, brick: clay, quoin: redQuoins, stone, wood: oak,
    door: strap, glass: diamonds, shingles: cedar, thatch: straw, timbered: false },
  { name: 'grey fieldstone', wall: fieldstone, plaster: chalkwash, foundation: slatePlinth, brick: stone, quoin: greyQuoins, stone, wood: weatheredWood,
    door: ledged, glass: quarries, shingles: silver, thatch: reed, timbered: false },
  { name: 'fired brick', wall: kilnBrick, plaster: limewash, foundation: dressedPlinth, brick: clay, quoin: redQuoins, stone: sandstone, wood: oak,
    door: archedStrap, glass: casement, shingles: cedar, thatch: reed, timbered: false },
  { name: 'sandstone ashlar', wall: ashlar, plaster: chalkwash, foundation: dressedPlinth, brick: sandstone, quoin: ochreQuoins, stone: sandstone, wood: weatheredWood,
    door: archedStrap, glass: diamonds, shingles: silver, thatch: straw, timbered: false },
  { name: 'oak and chalk daub', wall: wattleRender, plaster: wattleRender, foundation: mossPlinth, brick: sandstone, quoin: greyQuoins, stone, wood: oak,
    door: ledged, glass: casement, shingles: silver, thatch: reed, timbered: true },
  { name: 'earth render', wall: earthRender, plaster: earthRender, foundation: slatePlinth, brick: clay, quoin: ochreQuoins, stone: sandstone, wood: weatheredWood,
    door: strap, glass: quarries, shingles: cedar, thatch: straw, timbered: false },
].map((finish) => Object.freeze({ ...common, ...finish }));

export const STONEFALLS_FINISH_COUNT = finishes.length;
export const stonefallsFinish = (index) => finishes[index];
const lit = new Set([diamonds, quarries, casement]);
export const isStonefallsLitFacade = (archive, record) => archive === STONEFALLS_ARCHIVE && lit.has(record);

let registered = false;
export function installStonefallsMaterials() {
  if (registered) return;
  const entries = [];
  for (const [record, file] of files.entries()) {
    const albedo = new URL(`../../assets/buildings/stonefalls/${file}.webp`, import.meta.url);
    entries.push({ archive: STONEFALLS_ARCHIVE, record, standIn: true, load: () => readArt(albedo) });
    if (lit.has(record)) {
      const emission = new URL(`../../assets/buildings/stonefalls/${file}-glow.png`, import.meta.url);
      entries.push({ archive: STONEFALLS_ARCHIVE, record, map: 'Emission', load: () => readArt(emission) });
    }
  }
  addVendorTextures(entries);
  registered = true;
}

async function readArt(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Stonefalls masonry and glazing: ${response.status} ${url.pathname}`);
  return new Uint8Array(await response.arrayBuffer());
}
