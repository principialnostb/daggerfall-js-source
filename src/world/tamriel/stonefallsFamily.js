import { BUILDING_TYPES as B } from '../buildingNames.js';
import { DOOR_TYPE } from '../meshReader.js';
import { COUNTRY_TYPES } from '../tamrielCountry.js';
import { isHelbernar } from './helbernar.js';
import { tamrielBiomeAt } from './tamrielBiomes.js';

// The countryside includes wayside taverns and temple estates. Their ordinary
// dwellings share the local style even when the main temple is a landmark.
export function isStonefallsFamilyLocation(px, py, location) {
  if (!location || location.capital || location.spawned || location.country?.dungeon || location.superTier) return false;
  return isHelbernar(px, py) || (COUNTRY_TYPES.includes(location.mapTableData?.locationType) &&
    tamrielBiomeAt(px, py)?.key === 'morrowindStonefalls');
}

const ordinaryTypes = new Set([
  B.Alchemist, B.HouseForSale, B.Armorer, B.Bank, B.Bookseller, B.ClothingStore,
  B.FurnitureStore, B.GemStore, B.GeneralStore, B.Library, B.PawnShop,
  B.WeaponSmith, B.Tavern, B.House1, B.House2, B.House3, B.House4, B.House5, B.House6,
]);

export function isStonefallsFamilyBuilding(placed, block, cpu) {
  if (!Number.isInteger(placed.recordIndex) || placed.enhancedOnly) return false;
  const record = block.dfBlock.rmbBlock.fldHeader.buildingDataList[placed.recordIndex];
  return ordinaryTypes.has(record?.buildingType) && !!cpu?.doors?.some(door => door.type === DOOR_TYPE.BUILDING);
}
