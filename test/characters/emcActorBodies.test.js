import { test } from 'node:test';
import assert from 'node:assert/strict';
import { baseActorLook } from '../../src/characters/baseActorLook.js';
import { createNpcBodies } from '../../src/characters/npcBodies.js';
import { setPref, getPref } from '../../src/systems/uiPrefs.js';
import { drawFlyingCreatures, markFlyingCreature } from '../../src/render/giantBat.js';

test('EMC off keeps Morrowind actors and passes all five replacement batches to the sprite renderer', () => {
  const enemyPref = getPref('enhancedEnemies'), npcPref = getPref('enhancedNpcs');
  try {
    setPref('enhancedEnemies', false);
    setPref('enhancedNpcs', false);
    const lane = createNpcBodies({ renderer: {} });
    lane.begin();
    const creature = { creature: ['rat'] };
    lane.stand('foe', { id: 1, look: creature, feet: [0,0,0] });
    const dressed = { race: 'Breton', gender: 'male', items: [], outfit: 'townsfolk_381', npc: {seed: 17, tier: 1, lo: 0, hi: 3, spriteKit: 128} };
    lane.stand('folk', { id: 2, look: dressed, feet: [0,0,0] });
    assert.equal(lane.offered, 2);
    assert.equal(baseActorLook(creature), creature);
    const ordinary = baseActorLook(dressed);
    assert.ok(ordinary.items.length);
    assert.equal(ordinary.outfit, undefined);
    assert.equal(ordinary.npc.spriteKit, undefined);
    assert.equal(baseActorLook(dressed), ordinary);
    assert.equal(dressed.outfit, 'townsfolk_381');
    const batches = [1,3,5,6,20].map(mobileType => markFlyingCreature({}, {mobileType}));
    assert.equal(drawFlyingCreatures({}, batches), batches);
  } finally {
    setPref('enhancedEnemies', enemyPref);
    setPref('enhancedNpcs', npcPref);
  }
});
