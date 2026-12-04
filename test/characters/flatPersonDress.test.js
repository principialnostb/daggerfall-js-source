import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FACTION_TYPES } from '../../src/formats/factionFile.js';
import { FlatsFile } from '../../src/formats/flatsFile.js';
import { GENDERS } from '../../src/characters/nameHelper.js';
import { drawnFlat, NUDE_FLAT_STAND_INS } from '../../src/characters/nudeFlats.js';
import { figureLook, personActor, personLook } from '../../src/characters/peopleBodies.js';
import { flatNudeMotion } from '../../src/characters/flatNudePose.js';
import { peerBuildOpts } from '../../src/net/peer/peerBodies.js';
import { RACES } from '../../src/systems/races.js';
import { getBool, setValue } from '../../src/systems/settings/settings.js';
import { parseNif } from '../../src/formats/morrowind/mwNifFile.js';
import { buildSkeleton, GRAPH_ROOT, poseSkeleton, skeletonSpaceMatrices } from '../../src/formats/morrowind/mwSkin.js';
import { retailSkeleton } from '../fixtures/mw/retailRig.mjs';
import { cityWatchUniform } from '../../src/characters/folkBodies.js';
import { isStandFlat } from '../../src/world/standFlats.js';

const root = process.env.ARENA2_PATH;
const temple = { type: FACTION_TYPES.Temple };
const clothes = look => peerBuildOpts(look).armor.map(piece => piece.mwRecord);

test('Kynareth keeps its two appearances through the standing and decoration builders', () => {
  const fixtures = new FlatsFile().load(
    '184 11\nnaked blonde woman\n?2\n0\n0\n0\n\n184 12\nnaked brunette\n?2\n0\n0\n0',
  );
  const original = getBool('ChildGuard', 'PlayerNudity');
  try {
    for (const [record, hair, expected] of [
      [11, '#d7ae68', ['war_misc_shirt02a', 'war_misc_skirt08a', 'common_shoes_02']],
      [12, '#503124', ['war_misc_shirt04a', 'war_misc_trsrs_02d', 'war_misc_boots_01a']],
    ]) {
      const data = { race: RACES.Breton, gender: GENDERS.Female, nameSeed: 661, hash: record,
        billboardArchiveIndex: 184, billboardRecordIndex: record };
      const readPerson = (pn = {}) => personLook(pn, data, temple, null, fixtures.getFlatData(184, record));
      const readFigure = (batch) => figureLook({ piece: { id: 'temple', flat: [184, record] }, batch }, { flats: fixtures });
      setValue('ChildGuard', 'PlayerNudity', false);
      const person = readPerson();
      assert.equal(person.npc.hairColor, hair);
      assert.equal(person.npc.role, 'priest');
      assert.deepEqual(clothes(person), expected);
      assert.deepEqual(clothes(readFigure()), expected);
      const [archive, shownRecord] = drawnFlat(184, record);
      setValue('ChildGuard', 'PlayerNudity', true);
      const appearance = look => {
        const opts = peerBuildOpts(look);
        return [opts.race, opts.appearanceHeadId, opts.appearanceHairId, opts.hairColor];
      };
      assert.equal(readPerson().flatNude, true);
      assert.equal(readFigure().flatNude, true);
      assert.deepEqual(readPerson().items, []);
      assert.ok(readPerson().fallbackItems.length);
      assert.ok(readFigure().fallbackItems.length);
      assert.deepEqual(appearance(readPerson()), appearance(person));
      assert.deepEqual(appearance(readFigure()), record === 11
        ? ['breton', 'b_n_breton_f_head_01', 'b_n_breton_f_hair_02', '#d7ae68']
        : ['redguard', 'b_n_redguard_f_head_02', 'b_n_breton_f_hair_02', '#161319']);
      assert.deepEqual(clothes(readPerson({ standBatch: { archive, record: shownRecord } })), expected);
      assert.deepEqual(clothes(readFigure({ archive, record: shownRecord })), expected);
    }
  } finally {
    setValue('ChildGuard', 'PlayerNudity', original);
  }
});

test('Unfinished adult figures use dressed 3D stand-ins in either nudity mode', { skip: !root && 'ARENA2_PATH not set' }, () => {
  const flats = new FlatsFile().load(readFileSync(join(root, 'FLATS.CFG')));
  const read = ([archive, record]) => figureLook({ piece: { id: 'classic', flat: [archive, record] } }, { flats });
  const originals = Object.keys(NUDE_FLAT_STAND_INS).map(key => key.split('_').map(Number));
  const original = getBool('ChildGuard', 'PlayerNudity');
  try {
    setValue('ChildGuard', 'PlayerNudity', true);
    const modelsWhenShown = originals.map(read).filter(look => look?.flatNude);
    assert.deepEqual(modelsWhenShown.map(look => look.flatIdentity), [11, 12, 13, 14]);
    assert.ok(modelsWhenShown.every(look => look.flatNude));
    assert.deepEqual(modelsWhenShown.map(look => [look.race, look.gender, look.items]), [
      ['Breton', 'female', []], ['Redguard', 'female', []],
      ['Breton', 'female', []], ['Redguard', 'female', []],
    ]);
    for (const flat of [[176, 4], [182, 30], [182, 33], [182, 57], [184, 8], [184, 9], [184, 10]]) {
      assert.ok(read(flat)?.items.length, flat.join(':'));
    }
    setValue('ChildGuard', 'PlayerNudity', false);
    for (const flat of originals) {
      assert.ok(read(flat)?.items.length, flat.join(':'));
      assert.equal(read(flat).flatNude, undefined);
    }
    assert.equal(read([182, 4]), null, 'the child keeps their sprite');
  } finally {
    setValue('ChildGuard', 'PlayerNudity', original);
  }
});

test('The shared seated pose plants both hands beside the body and keeps its facing', () => {
  const skeleton = buildSkeleton(parseNif(retailSkeleton()));
  const pose = poseSkeleton(skeleton, null, null, 0);
  flatNudeMotion(skeleton, pose, GRAPH_ROOT, skeletonSpaceMatrices);
  const bones = skeletonSpaceMatrices(skeleton, pose, GRAPH_ROOT);
  const sample = name => bones.get(skeleton.byName.get('bip01 ' + name)).t.map(Math.round);
  assert.deepEqual(['pelvis', 'head', 'l hand', 'r hand', 'l foot', 'r foot'].map(sample), [
    [0, 2, 3], [0, 4, 46], [-20, -3, 4], [20, -3, 4], [-18, 40, 6], [18, 40, 6],
  ]);
  const pn = {};
  const actor = personActor(pn, { flatNude: true }, [0, 0, 0], [0, 0, 1], 0);
  assert.equal(actor.yaw, 0);
  assert.equal(personActor(pn, actor.look, actor.feet, [1, 0, 0], 1).yaw, 0);
});

test('The palace guard flats wear the default steel uniform through both people builders', () => {
  const expected = cityWatchUniform();
  for (const [archive, record] of [[183, 2], [183, 3], [185, 2], [185, 3], [185, 4]]) {
    const data = { race: RACES.Breton, gender: GENDERS.Male, nameSeed: 661, hash: record,
      billboardArchiveIndex: archive, billboardRecordIndex: record };
    const look = personLook({}, data, null);
    assert.deepEqual(look.items, expected);
    assert.deepEqual(figureLook({ piece: { id: 'guard', flat: [archive, record] } }).items, expected);
    assert.equal(isStandFlat(archive, record), true);
  }
  assert.equal(isStandFlat(185, 1), false, 'a courtier is a separate art case');
});
