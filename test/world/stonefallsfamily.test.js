import test from 'node:test';
import assert from 'node:assert/strict';
import { LOCATION_TYPES as L } from '../../src/formats/mapsFile.js';
import { BUILDING_TYPES as B } from '../../src/world/buildingNames.js';
import { DOOR_TYPE } from '../../src/world/meshReader.js';
import { layoutRmbBlock } from '../../src/world/rmbLayout.js';
import { isStonefallsFamilyBuilding, isStonefallsFamilyLocation } from '../../src/world/tamriel/stonefallsFamily.js';
import { pictureToBay } from '../../src/world/tamriel/tamrielFrame.js';
import { game, skipReal } from '../lwRealTown.mjs';
import { openTowns } from '../fb1004dArena.mjs';

const location = locationType => ({ mapTableData: { locationType } });
const inZone = (point, loc) => isStonefallsFamilyLocation(...pictureToBay(...point).map(Math.floor), loc);

test('Helbenar and the eight rural settlement kinds of Stonefalls share an exterior family', () => {
  const stonefalls = [236, 70];
  for (const kind of [L.TownVillage, L.TownHamlet, L.HomeFarms, L.HomeWealthy, L.HomePoor, L.Tavern, L.ReligionTemple, L.ReligionCult])
    assert.ok(inZone(stonefalls, location(kind)));
  assert.ok(isStonefallsFamilyLocation(3269, 543, location(L.TownVillage)));
  for (const kind of [L.TownCity, L.DungeonRuin, L.Graveyard, L.DungeonKeep])
    assert.equal(inZone(stonefalls, location(kind)), false);
  for (const special of [{capital: {}}, {spawned: true}, {country: {dungeon: true}}, {superTier: 2}])
    assert.equal(inZone(stonefalls, {...location(L.HomeFarms), ...special}), false);
  assert.equal(inZone([270, 80], location(L.TownVillage)), false, 'Deshaan also uses Morrowind plaster');
  assert.equal(isStonefallsFamilyLocation(3269, 543, null), false);
});

test('the record and its own building door select the house, not a prop on the same RMB record', () => {
  const placed = {recordIndex: 0, modelIdNum: 213};
  const block = buildingType => ({ dfBlock: { rmbBlock: { fldHeader: { buildingDataList: [{buildingType}] } } } });
  const shell = {doors: [{ type: DOOR_TYPE.BUILDING }, { type: DOOR_TYPE.BUILDING }]};
  for (const type of [B.HouseForSale, B.House1, B.House2, B.House3, B.House4, B.Tavern, B.GeneralStore, B.ClothingStore])
    assert.ok(isStonefallsFamilyBuilding(placed, block(type), shell));
  for (const type of [B.Ship, B.GuildHall, B.Palace, B.Temple, B.Special1])
    assert.equal(isStonefallsFamilyBuilding(placed, block(type), shell), false);
  for (const cpu of [null, { doors: [] }, { doors: [{ type: DOOR_TYPE.DUNGEON_ENTRANCE }] }])
    assert.equal(isStonefallsFamilyBuilding(placed, block(B.House2), cpu), false);
  assert.equal(isStonefallsFamilyBuilding({...placed, recordIndex: undefined}, block(B.House2), shell), false);
  assert.equal(isStonefallsFamilyBuilding({...placed, enhancedOnly: true}, block(B.House2), shell), false);
});

test('all 39 Helbenar exteriors qualify and a rural temple estate keeps its shrine', { skip: skipReal }, async () => {
  const {modelOf} = game();
  const {blocks} = await openTowns();
  function eligible(blockName) {
    const dfBlock = blocks.getBlockByName(blockName);
    return layoutRmbBlock(dfBlock, {enhanced: true}).models.filter(placed =>
      Number.isInteger(placed.recordIndex) && isStonefallsFamilyBuilding(placed, {dfBlock}, modelOf(placed.modelIdNum)));
  }
  const town = ['CLOTAS02.RMB', 'GENRAS00.RMB', 'RESIAS06.RMB', 'RESIAS01.RMB'].flatMap(eligible);
  assert.equal(town.length, 39);
  assert.equal(town.filter(p => p.modelIdNum === 205).length, 2);
  assert.equal(town.some(p => p.modelIdNum === 340), true, 'three-door house');
  const estate = eligible('TEMPAAA0.RMB');
  assert.equal(estate.length, 19);
  assert.equal(estate.some(p => p.modelIdNum === 363), false, 'freestanding temple');
});
