// MW-FIT1 (2026-10-09, a player's report Mac passed on, over the paperdoll in both sets: "the upper arm is still
// visible with the steel armor", "the ebony armor gets the same issue", "the helmet elevation is too much", "the coif
// has to cover the neck"): WHAT THE PLATE COVERS.
//
// A pauldron of either set is a sleeve - it closes round the upper arm from the shoulder to the elbow, where the
// gauntlet's cuff takes over - so it hides the upper arm's skin, as a gauntlet hides the forearm's; and only in the
// third person, because the first person draws no pauldron and would show a hole. A closed helm is the head, as
// retail's closed helmets are: the steel plate's closed helm and the ebony helm hide it and stand where Mac fitted them
// on the body, the coif hung to the collar; the open helm shows the face and keeps it. These pins hold the sleeve on
// the meshes, the shadows in both persons, the head under each helm, and the neck under the coif in retail's idle.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseNif } from '../../../src/formats/morrowind/mwNifFile.js';
import { flattenNif } from '../../../src/formats/morrowind/mwNifMesh.js';
import { assembleFirstPersonArm, bindPartsInto } from '../../../src/formats/morrowind/mwFirstPerson.js';
import { getPref, setPref } from '../../../src/systems/uiPrefs.js';
import { MOD_PACKS } from '../../../src/systems/enhancedModCatalog.js';
import { modResourceGlob } from '../../../src/systems/enhancedModResources.js';
import { fitGarmentClearance } from '../../../src/formats/morrowind/mwSkinTransfer.js';
import { composeWornArmor, fpWornAdds } from '../../../src/formats/morrowind/mwItemMap.js';
import { ARMOR_MATERIAL } from '../../../src/systems/armorMaterials.js';
import { CLASSIC_ARMOR_TEMPLATE, ownArmorModelFor, ownArmorParts, STEEL_HELM_STYLES } from '../../../src/characters/ownModels/ownArmorModels.js';
import { HELM_LIFT, SCENE_BODY, RETAIL_SKELETON, plateBind } from '../../../tools/bakeSteelPlate.mjs';

const raw = (p) => readFileSync(new URL(`../../../${p}`, import.meta.url));
const sourceText = (p) => readFileSync(new URL(`../../../${p}`, import.meta.url), 'utf8');
const SKELETON = new Uint8Array(raw(RETAIL_SKELETON));
const BIND = plateBind(SKELETON);
const nif = (file) => flattenNif(parseNif(new Uint8Array(raw(`src/assets/mw/meshes/${file}`))));
const T = CLASSIC_ARMOR_TEMPLATE;
const piece = (templateIndex, metal) => ({ templateIndex, material: ARMOR_MATERIAL[metal] });
const compose = (pieces, helmStyle) => composeWornArmor({ pieces, armors: [], bodyPool: [], helmStyle });

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = Math.hypot(...a); return a.map((x) => x / l); };
/** Every triangle of a set of batches (positions as flattened, the file's own bind - the scene's placement). */
const triangles = (batches) => batches.flatMap((b) => Array.from({ length: b.indices.length / 3 }, (_, t) => [0, 1, 2].map((k) => {
  const v = b.indices[t * 3 + k];
  return [b.positions[v * 3], b.positions[v * 3 + 1], b.positions[v * 3 + 2]];
})));
/** Does a ray from `o` along `d` meet any of `tris` within `reach`? (Moller-Trumbore, both faces.) */
const meets = (o, d, tris, reach) => tris.some(([a, b, c]) => {
  const e1 = sub(b, a); const e2 = sub(c, a); const p = cross(d, e2); const det = dot(e1, p);
  if (Math.abs(det) < 1e-9) return false;
  const s = sub(o, a); const u = dot(s, p) / det; if (u < 0 || u > 1) return false;
  const q = cross(s, e1); const v = dot(d, q) / det; if (v < 0 || u + v > 1) return false;
  const t = dot(e2, q) / det;
  return t > 0 && t < reach;
});
/** How many of `n` rays square to the axis `ax`, out of `o`, meet `tris`. */
const ring = (o, ax, tris, n = 36, reach = 15) => {
  const u = unit(cross(ax, Math.abs(ax[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])); const w = cross(ax, u);
  let hit = 0;
  for (let k = 0; k < n; k++) {
    const th = (2 * Math.PI * k) / n;
    if (meets(o, u.map((x, i) => x * Math.cos(th) + w[i] * Math.sin(th)), tris, reach)) hit++;
  }
  return hit;
};

test('MW-FIT1: a pauldron is a sleeve - in both sets every ray out of the upper arm\'s bone line meets it from the shoulder to the elbow, where the gauntlet\'s cuff closes round the arm', () => {
  for (const metal of ['steel', 'ebony']) {
    for (const [side, S] of [['right', 'R'], ['left', 'L']]) {
      const pauldron = triangles(nif(`${metal}_plate_pauldron_${side}.nif`));
      const gauntlet = triangles(nif(`${metal}_plate_gauntlet_${side}.nif`));
      const shoulder = BIND.get(`Bip01 ${S} UpperArm`).t; const elbow = BIND.get(`Bip01 ${S} Forearm`).t;
      const ax = unit(sub(elbow, shoulder));
      for (let f = 0; f <= 1.0001; f += 0.1) {
        const o = shoulder.map((x, i) => x + (elbow[i] - x) * f);
        assert.equal(ring(o, ax, pauldron), 36, `${metal} ${side}: the pauldron round the upper arm ${(f * 100).toFixed(0)}% of the way to the elbow`);
      }
      assert.equal(ring(elbow, ax, gauntlet), 36, `${metal} ${side}: the gauntlet's cuff round the elbow`);
    }
  }
});

test('MW-FIT1: each worn pauldron sleeves and hides the corresponding upper arm in both views; a gauntlet hides its own skin, and a robe\'s reserve is both persons\'', () => {
  for (const metal of ['Steel', 'Ebony']) {
    const left = compose([piece(T.Left_Pauldron, metal)]);
    const right = compose([piece(T.Right_Pauldron, metal)]);
    assert.deepEqual([left.shadows, right.shadows], [['upperarm:left'], ['upperarm:right']], `${metal}: each pauldron its own side's upper arm`);
    assert.deepEqual([left.fpShadows, right.fpShadows], [left.shadows, right.shadows]);
    assert.deepEqual(fpWornAdds([...left.adds, ...right.adds]), [...left.adds, ...right.adds], 'both sleeves draw in first person');
    // a gauntlet is drawn in the first person, so what it hides is hidden there as well
    const hands = compose([piece(T.Gauntlets, metal)]);
    assert.deepEqual(hands.fpShadows, hands.shadows);
    assert.deepEqual(hands.shadows, ['hand:right', 'hand:left', 'wrist:right', 'wrist:left', 'forearm:right', 'forearm:left']);
  }
  // a reserve with nothing over it is the first person's too: a robe takes the arms in both (Morrowind-Rules.md, "In
  // first person a robe leaves hands and wrists but deletes the forearms and upper arms")
  const robe = composeWornArmor({ pieces: [{ kind: 'record', record: { id: 'robe', parts: [] }, reserve: 'robe' }, piece(T.Left_Pauldron, 'Steel')], armors: [], bodyPool: [] });
  assert.ok(robe.fpShadows.includes('upperarm:left') && robe.fpShadows.includes('upperarm:right'), 'the robe\'s upper arms, over the pauldron\'s');
  // the first person's skin reads its own shadows; the third person's the third person's
  const fp = sourceText('src/combat/fpArm.js');
  assert.match(fp, /const fpRows = shadowSkinRows\([\s\S]{0,200}?worn\.fpShadows \?\? worn\.shadows\);/);
  assert.match(fp, /let skinRows = shadowSkinRows\([\s\S]{0,200}?worn\.shadows\);/);
});

test('MW-FIT1: a closed helm is the head - the steel plate\'s closed helm and the ebony helm hide it, as retail\'s closed helmets fill its slot; the open helm shows the face and keeps it; each takes the hair', (t) => {
  for (const pack of MOD_PACKS.filter((entry) => entry.group === 'bodies')) {
    modResourceGlob('../../Mods/**/*', { [`../../Mods/${pack.folder}/test.nif`]: 'test-url' });
  }
  for (const key of ['modelCustomization', 'extraArmorLooks']) {
    const saved = getPref(key);
    setPref(key, true);
    t.after(() => setPref(key, saved));
  }
  const steelHelm = [piece(T.Helm, 'Steel')];
  assert.deepEqual(STEEL_HELM_STYLES, ['closed', 'open']);
  assert.deepEqual(compose(steelHelm).shadows, ['head', 'hair'], 'the closed steel helm, the default');
  assert.deepEqual(compose(steelHelm, 'closed').shadows, ['head', 'hair']);
  assert.deepEqual(compose(steelHelm, 'open').shadows, ['hair'], 'the open helm leaves the head');
  assert.deepEqual(compose(steelHelm, 'horned').shadows, ['head', 'hair']);
  assert.deepEqual(compose([piece(T.Helm, 'Ebony')]).shadows, ['head', 'hair'], 'the ebony helm is closed');
  // the helm's own mesh stays in the hair slot (its shapes are named for it - rule 15); the head is occupied with none
  for (const [metal, style] of [['Steel', 'closed'], ['Steel', 'open'], ['Ebony', undefined]]) {
    const worn = compose([piece(T.Helm, metal)], style);
    assert.deepEqual(worn.adds.map((a) => a.partName), ['hair'], `${metal} ${style ?? ''}: one add, the hair's`);
    assert.deepEqual(ownArmorParts(ownArmorModelFor(piece(T.Helm, metal)), { helmStyle: style }).map((p) => p.hides ?? []), [style === 'open' ? [] : ['head']]);
  }
});

test('MW-FIT1: the closed helms stand where Mac fitted them on the body - in retail\'s idle the ebony coif closes round the neck from the collar up, and the steel visor round most of it; raised as they were (HELM_LIFT), a band of neck shows under both', async () => {
  const worn = (metal) => compose([T.Cuirass, T.Greaves, T.Left_Pauldron, T.Right_Pauldron, T.Helm].map((t) => piece(t, metal)));
  const nb = SCENE_BODY.neck; const cx = (nb.min[0] + nb.max[0]) / 2; const cy = (nb.min[1] + nb.max[1]) / 2;
  const unbind = (m, p) => { const d = sub(p, m.t); return [0, 1, 2].map((c) => m.a[c] * d[0] + m.a[3 + c] * d[1] + m.a[6 + c] * d[2]); };
  const place = (m, p) => [0, 1, 2].map((r) => m.a[r * 3] * p[0] + m.a[r * 3 + 1] * p[1] + m.a[r * 3 + 2] * p[2] + m.t[r]);
  const covered = {};
  for (const metal of ['Ebony', 'Steel']) {
    const parts = worn(metal).adds.map((a) => ({ slot: a.slot, partName: a.partName, bones: [], bytes: new Uint8Array(raw(`src/assets/mw/meshes/${a.model}`)) }));
    const asm = await assembleFirstPersonArm({ skeletonBytes: SKELETON, parts });
    assert.ok(asm.ok, asm.error);
    const neckBind = BIND.get('Bip01 Neck'); const neck = asm.mats.get(asm.skeleton.byName.get('bip01 neck'));
    const head = asm.mats.get(asm.skeleton.byName.get('bip01 head'));
    const up = [head.a[0], head.a[3], head.a[6]];   // the head bone's own X - the way MW-STEEL5 raised the helms
    for (const lift of [0, HELM_LIFT]) {
      const tris = asm.pieces.flatMap((p) => {
        const helm = p.slot.startsWith('hair');
        return Array.from({ length: p.indices.length / 3 }, (_, t) => [0, 1, 2].map((k) => {
          const v = p.indices[t * 3 + k];
          return [0, 1, 2].map((c) => p.positions[v * 3 + c] + (helm ? up[c] * lift : 0));
        }));
      });
      // the scene's neck, carried on the neck bone into the idle: rays square to it, from the collar to the jaw
      covered[`${metal} ${lift}`] = [110, 111, 112, 113, 114, 115, 116, 117].map((z) => {
        const o = place(neck, unbind(neckBind, [cx, cy, z]));
        return ring(o, unit(sub(place(neck, unbind(neckBind, [cx, cy, z + 1])), o)), tris, 36, 20);
      });
    }
  }
  assert.ok(covered['Ebony 0'].slice(0, 6).every((n) => n === 36), `the ebony coif round the neck from 110 to 115: ${covered['Ebony 0']}`);
  // The breastplate follows Spine2 as one shell. Pin its coverage with the closed visor at each sampled height.
  assert.deepEqual(covered['Steel 0'], [36, 36, 36, 36, 36, 22, 29, 34]);
  assert.ok(covered[`Ebony ${HELM_LIFT}`].some((n) => n < 30), `raised, the ebony coif leaves the neck bare: ${covered[`Ebony ${HELM_LIFT}`]}`);
  assert.ok(covered[`Steel ${HELM_LIFT}`].some((n) => n < 10), `raised, the steel helm leaves a band of neck: ${covered[`Steel ${HELM_LIFT}`]}`);
});

test('MW-FIT2: trousers conform to the nearest body surface while preserving their own UVs and leaving the body unchanged', () => {
  const body = {
    positions: Float32Array.from([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]),
    indices: Uint16Array.from([0, 1, 2, 0, 2, 3]),
  };
  const garment = {
    positions: Float32Array.from([-0.5, -0.5, 1, 0.5, -0.5, 1, 0, 0.5, 1]),
    indices: Uint16Array.from([0, 1, 2]),
    uvs: Float32Array.from([0, 0, 1, 0, 0.5, 1]),
    material: { texture: 'pants.dds' },
  };
  const bodyBefore = Float32Array.from(body.positions);
  const uvBefore = Float32Array.from(garment.uvs);
  const ctx = { skinBatch: (batch, _skeleton, _pose, _mats, out) => out.set(batch.positions) };
  const fitted = fitGarmentClearance(garment, [body], ctx, {
    clearance: 0.18, maxDistance: 4, conform: true,
  });
  assert.notEqual(fitted, garment, 'the fitted garment receives its own adjusted position buffer');
  assert.ok(Array.from({ length: 3 }, (_, v) => fitted.positions[v * 3 + 2]).every((z) => Math.abs(z - 0.18) < 1e-5),
    'all garment vertices land on the body surface plus the 0.18 fabric clearance');
  assert.deepEqual(fitted.uvs, uvBefore, 'the garment keeps its authored UVs');
  assert.equal(fitted.material, garment.material, 'the garment keeps its authored material');
  assert.deepEqual(body.positions, bodyBefore, 'the body source geometry is never mutated');
});

test('MW-FIT2: left and right trouser panels only conform to their own leg surface even when the opposite leg is closer', () => {
  const plane = (x, fitBone) => ({
    positions: Float32Array.from([x, -2, -2, x, 2, -2, x, 2, 2, x, -2, 2]),
    indices: Uint16Array.from([0, 1, 2, 0, 2, 3]),
    fitSlot: 'upperleg',
    fitBone,
  });
  const left = plane(-1, 'Bip01 L Thigh');
  const right = plane(-0.85, 'Bip01 R Thigh'); // deliberately closer to the garment
  const garment = {
    positions: Float32Array.from([-0.9, -0.2, -0.2, -0.9, 0.2, -0.2, -0.9, 0, 0.2]),
    indices: Uint16Array.from([0, 1, 2]),
    uvs: Float32Array.from([0, 0, 1, 0, 0.5, 1]),
  };
  const ctx = { skinBatch: (batch, _skeleton, _pose, _mats, out) => out.set(batch.positions) };
  const fitted = fitGarmentClearance(garment, [left, right], ctx, {
    clearance: 0.18, maxDistance: 4, conform: true, side: 'left',
  });
  for (let i = 0; i < fitted.positions.length; i += 3) {
    assert.ok(Math.abs(fitted.positions[i] - (-0.82)) < 1e-5,
      'the left trouser panel follows the left thigh rather than the closer right thigh');
  }
  assert.deepEqual(fitted.uvs, garment.uvs, 'side-aware fitting preserves authored UVs');
});

test('equipment fitting binds a shared skin once per rig and poses each rest surface once', async () => {
  const bytes = raw('src/assets/mw/meshes/steel_plate_gauntlet_left.nif');
  const donorBytes = Uint8Array.from(bytes);
  const donor = parseNif(donorBytes);
  const arm = await assembleFirstPersonArm({
    skeletonBytes: SKELETON, parts: [], parseNif: data => data === donorBytes ? donor : parseNif(data),
  });
  // The vendored add-on skeleton carries the Bip01 nodes. Supply the attachment names from the base skeleton.
  arm.skeleton.byName.set('left hand', arm.skeleton.byName.get('bip01 l hand'));
  arm.skeleton.byName.set('right hand', arm.skeleton.byName.get('bip01 r hand'));
  let bindings = 0, poses = 0;
  const { bindPart, skinBatch } = arm.fns;
  arm.fns.bindPart = (skeleton, nif, opts) => {
    if (nif === donor) bindings++;
    return bindPart(skeleton, nif, opts);
  };
  arm.fns.skinBatch = (batch, ...args) => {
    if (batch.fitSlot === 'hand') poses++;
    return skinBatch(batch, ...args);
  };
  const part = { slot: 'hand', bones: ['left hand'], bytes, fitMode: 'clearance',
    fitSources: [{ slot: 'hand', path: 'hand.nif', bytes: donorBytes }] };
  bindPartsInto(arm, [part, part]);
  assert.equal(arm.pieces.length, 2);
  assert.equal(bindings, 1);
  assert.equal(poses, 1);
  assert.deepEqual(arm.pieces[0].batch.positions, arm.pieces[1].batch.positions);
  const replacement = { ...part, fitSources: [{ ...part.fitSources[0], bytes: Uint8Array.from(bytes) }] };
  bindPartsInto(arm, [part, replacement]);
  assert.equal(bindings, 2, 'a later equipment build binds its own donor');
  assert.equal(poses, 3, 'two donors with the same archive path have independent rest surfaces');
});

test('a part texture override leaves the parsed donor intact for another wearer', async () => {
  const bytes = raw('src/assets/mw/meshes/steel_plate_cuirass.nif');
  const donor = parseNif(bytes);
  const read = data => data === bytes ? donor : parseNif(data);
  const part = { slot: 'chest', bones: [], bytes };
  const build = item => assembleFirstPersonArm({ skeletonBytes: SKELETON, parts: [item], parseNif: read });
  const first = await build({ ...part, textureFiles: ['replacement.dds'] });
  const second = await build(part);
  assert.ok(first.ok && second.ok);
  assert.deepEqual(first.pieces.map(p => p.material.textureFile), ['replacement.dds', 'replacement.dds']);
  assert.deepEqual(second.pieces.map(p => p.material.textureFile), ['steel_plate_cuirass.dds', 'steel_plate_cuirass.dds']);
});
