import { loadMorrowindArchives, morrowindDataCount, morrowindDataGeneration } from '../scenes/dataSource.js';
import { buildRareMarketNif, rareMarketNif } from '../world/marketRareProps.js';
import { placedRmbProp } from '../world/placedRmbProps.js';
import { TREASURE_ART } from '../world/treasureModel.js';

const appearances = new Map();
let nextMaterial = 10000;

export function rareMarketAppearance(id, allowLoad) {
  const rmb = placedRmbProp(id);
  const spec = rmb ?? rareMarketNif(id);
  const { flat } = spec;
  const needsMorrowind = rmb ? (rmb.kind === 'nif' && rmb.part !== 'helm') || rmb.kind === 'bones' : !spec.bundled;
  const usesOwnArchive = rmb ? rmb.part === 'helm' : spec.bundled;
  if (needsMorrowind && !morrowindDataCount()) return null;
  const generation = needsMorrowind ? morrowindDataGeneration() : 0;
  let state = appearances.get(id);
  if (state?.generation !== generation || state.retry <= Date.now()) {
    if (!allowLoad()) return null;
    state = { generation, flat, retry: Infinity, data: null };
    appearances.set(id, state);
    const material = nextMaterial++;
    const archives = usesOwnArchive
      ? import('../systems/ownMwAssets.js').then(({ ownMwArchive }) => [ownMwArchive()])
      : needsMorrowind ? loadMorrowindArchives() : Promise.resolve([]);
    archives
      .then(async parts => {
        if (!rmb) return buildRareMarketNif(TREASURE_ART, material, id, parts);
        const { buildPlacedRmbProp } = await import('../world/placedRmbMesh.js');
        return buildPlacedRmbProp(TREASURE_ART, material, id, rmb, parts);
      })
      .then(({ mesh, paint }) => {
        state.data = { ...mesh, ownedPaints: new Map([[material, paint]]) };
      })
      .catch(() => {
        state.retry = Date.now() + 10000;
      });
  }
  return state.data ? state : null;
}
