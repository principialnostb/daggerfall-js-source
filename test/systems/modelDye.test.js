import { clothReplacementPixels } from '../../src/systems/clothReplacementDye.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { dyeClothPixels, modelDyeMips, setModelDye, modelDyeOf, modelDyeKey, modelDyeRgb, MODEL_BLACK_DYE, MODEL_CLOTHING_DYES } from '../../src/systems/modelDye.js';
import { getPref, setPref } from '../../src/systems/uiPrefs.js';
import { changeDyeBitmap, DYE_COLORS } from '../../src/characters/dyes.js';

test('cloth colour preserves secondary hues, alpha, shading and source pixels', () => {
  const source = new Uint8Array([180, 50, 30, 255, 90, 25, 15, 180, 20, 30, 170, 255, 0, 0, 0, 0]);
  const original = source.slice();
  const dyed = dyeClothPixels(source, 9);
  assert.deepEqual(source, original);
  assert.ok(dyed[1] > dyed[0]);
  assert.ok(dyed[1] > dyed[5]);
  assert.deepEqual(dyed.slice(8), original.slice(8));
  assert.equal(dyed[7], 180);
});

test('3D colours are local preferences and cached copies, reset to authored texture', () => {
  const previous = getPref('mwItemDyes'), enabled = getPref('modelCustomization');
  try {
    setPref('modelCustomization', true); setPref('mwItemDyes', null);
    const mips = [{ width: 1, height: 1, rgba: new Uint8Array([180, 50, 30, 255]) }];
    assert.equal(setModelDye('shirt', 9), true);
    assert.equal(modelDyeOf('shirt'), 9);
    const dyed = modelDyeMips(mips, 'chest (shirt)', 'cloth.dds');
    assert.notEqual(dyed, mips);
    assert.equal(modelDyeMips(mips, 'chest (shirt)', 'cloth.dds'), dyed);
    assert.equal(modelDyeMips(mips, 'chest (shirt)', 'skin.dds'), mips);
    assert.equal(setModelDye('shirt', null), true);
    assert.equal(modelDyeMips(mips, 'chest (shirt)', 'cloth.dds'), mips);
    setModelDye('shirt', 2); setPref('modelCustomization', false);
    assert.equal(modelDyeMips(mips, 'chest (shirt)', 'cloth.dds'), mips);
  } finally { setPref('mwItemDyes', previous); setPref('modelCustomization', enabled); }
});

test('the 3D black swatch applies dark neutral shading and preserves trim', () => {
  const previous = getPref('mwItemDyes'), enabled = getPref('modelCustomization');
  try {
    setPref('modelCustomization', true); setPref('mwItemDyes', null);
    assert.ok(MODEL_CLOTHING_DYES.includes(MODEL_BLACK_DYE));
    assert.deepEqual(modelDyeRgb(MODEL_BLACK_DYE), [0, 0, 0]);
    assert.deepEqual(modelDyeRgb(DYE_COLORS.White), [222, 222, 215]);
    const mips = [{ width: 3, height: 1, rgba: new Uint8Array([180, 50, 30, 255, 90, 25, 15, 180, 20, 30, 170, 255]) }];
    assert.equal(setModelDye('shirt', MODEL_BLACK_DYE), true);
    const dyed = modelDyeMips(mips, 'chest (shirt)', 'cloth.dds');
    assert.deepEqual([...dyed[0].rgba], [31, 31, 31, 255, 23, 23, 23, 180, 20, 30, 170, 255]);
    assert.equal(setModelDye('shirt', null), true);
    assert.equal(modelDyeMips(mips, 'chest (shirt)', 'cloth.dds'), mips);
  } finally { setPref('mwItemDyes', previous); setPref('modelCustomization', enabled); }
});

test('3D dye follows the main neutral fabric and leaves colored trim in its authored color', () => {
  const mips = [{ width: 4, height: 1, rgba: Uint8Array.of(
    45, 45, 45, 255, 90, 90, 90, 255, 130, 130, 130, 255, 143, 82, 27, 255,
  ) }];
  const [{ rgba }] = modelDyeMips(mips, 'groin (trousers)', 'cloth.dds', DYE_COLORS.Blue);
  assert.deepEqual([...rgba.slice(4, 8)], [72, 103, 145, 255]);
  assert.ok(rgba[2] < rgba[6] && rgba[6] < rgba[10], 'cloth keeps shadows and highlights');
  assert.deepEqual(rgba.slice(12), mips[0].rgba.slice(12));
});

test('black linen removes the white cutout edge and carries the dye into authored mips', () => {
  const mips = [
    { width: 2, height: 2, rgba: Uint8Array.of(60, 90, 135, 255, 250, 250, 250, 180, 60, 90, 135, 255, 250, 250, 250, 0) },
    { width: 1, height: 1, rgba: Uint8Array.of(110, 132, 165, 172) },
  ];
  const result = modelDyeMips(mips, 'cloak (daggerfall_cloak)', 'textures/common_linen_cloak_blue.dds', MODEL_BLACK_DYE);
  assert.deepEqual([...result[0].rgba], [23, 23, 23, 255, 23, 23, 23, 180, 23, 23, 23, 255, 250, 250, 250, 0]);
  assert.ok(result[1].rgba[2] < 40);
  assert.equal(result[1].rgba[3], 172);
  assert.equal(modelDyeMips(mips, 'cloak (daggerfall_cloak)', 'textures/common_linen_cloak_blue_n.dds', MODEL_BLACK_DYE), mips);
});

test('light dyes lift dark cloth folds on blacksmith shirts and Indoril trousers', () => {
  const mips = [{ width: 5, height: 1, rgba: Uint8Array.of(
    0, 0, 0, 255, 75, 12, 12, 255, 150, 30, 30, 255, 91, 79, 29, 255, 0, 0, 0, 0,
  ) }];
  const slot = 'left forearm (war_blacksmith_shirt01e)';
  const file = 'war_blksmth_01fe_shirt.tga';
  for (const [part, texture] of [[slot, file], ['left upper leg (expensive_pants_02)', 'TX_C_UL_pantsIndoril.bmp']]) {
    const [{ rgba }] = modelDyeMips(mips, part, texture, DYE_COLORS.White);
    assert.ok(rgba[0] > 95 && rgba[0] < rgba[4] && rgba[4] < rgba[8]);
    assert.deepEqual(rgba.slice(12), mips[0].rgba.slice(12));
    assert.equal(modelDyeMips(mips, part, texture, null), mips);
  }
});

test('custom 2D dye can replace brown cloth without touching a secondary palette band', () => {
  const bitmap = { data: new Uint8Array([0, 0x40, 0x41, 0x42, 0x80]) };
  assert.deepEqual([...changeDyeBitmap(bitmap, 9, 2).data], [0, 0xa0, 0xa1, 0xa2, 0x80]);
  assert.deepEqual([...changeDyeBitmap(bitmap, 9, 0).data], [...bitmap.data]);
});


test('classic and fur cloaks have colour keys, animated _skins cloth is not body skin', () => {
  const enabled = getPref('modelCustomization'), previous = getPref('mwItemDyes');
  try {
    setPref('modelCustomization', true); setPref('mwItemDyes', null);
    const classicItem = { templateIndex: 154 }; const classicKey = modelDyeKey(classicItem, { value: 'classic' }); assert.ok(classicKey.startsWith('local:'));
    assert.notEqual(modelDyeKey({ templateIndex: 154 }, { value: 'wolf-black' }), classicKey);
    assert.ok(modelDyeKey({ templateIndex: 165 }, { records: [{ id: 'shirt' }] }).startsWith('local:'));
    const mips = [{ width: 1, height: 1, rgba: new Uint8Array([180, 50, 30, 255]) }];
    setModelDye('daggerfall_cloak', 9);
    const dyed = modelDyeMips(mips, 'cloak (daggerfall_cloak)', 'textures/simply_cape_red_skins.dds');
    assert.notEqual(dyed, mips);
    assert.ok(dyed[0].rgba[1] > dyed[0].rgba[0]);
    assert.equal(modelDyeMips(mips, 'cloak (daggerfall_cloak)', 'textures/skin.dds'), mips);
  } finally { setPref('modelCustomization', enabled); setPref('mwItemDyes', previous); }
});


test('duplicate mod dye pictures recolour without replacing authored colour variants', () => {
  const colors = new Uint8ClampedArray([180, 50, 30, 255, 20, 30, 170, 255]);
  const image = { width: 2, height: 1, colors };
  const duplicate = { ...image, colors: colors.slice() };
  const result = clothReplacementPixels(image, duplicate, 9, 2);
  assert.notEqual(result, image);
  assert.ok(result.colors[1] > result.colors[0]);
  assert.deepEqual(result.colors.slice(4), colors.slice(4));
  assert.deepEqual(image.colors, colors);
  const authored = { ...image, colors: new Uint8ClampedArray([20, 150, 20, 255, 20, 30, 170, 255]) };
  assert.equal(clothReplacementPixels(authored, duplicate, 9, 2), authored);
  assert.equal(clothReplacementPixels(image, duplicate, 9, 0), image);
});

test('custom 2D grey recovers crushed cloth folds from the matching dye variant', () => {
  const picture = pixels => ({ width: 5, height: 1, colors: Uint8ClampedArray.from(pixels.flat()) });
  const gold = [190, 145, 22, 255], outline = [18, 18, 18, 255], clear = [90, 50, 20, 0];
  const grey = picture([[26, 26, 27, 255], [26, 26, 27, 180], gold, outline, clear]);
  const white = picture([[85, 85, 85, 255], [165, 165, 165, 190], gold, outline, clear]);
  const paint = input => clothReplacementPixels(input, white, DYE_COLORS.Grey, 2, true);
  const result = paint(grey);
  assert.deepEqual([...result.colors.slice(0, 8)], [66, 66, 66, 255, 129, 129, 129, 180]);
  assert.deepEqual(result.colors.slice(8), grey.colors.slice(8));
  assert.equal(paint(grey), result);
  const balanced = picture([[90, 90, 90, 255], [130, 130, 130, 180], gold, outline, clear]);
  assert.equal(paint(balanced), balanced);
  assert.equal(clothReplacementPixels(grey, white, DYE_COLORS.Grey, 0), grey);
});
