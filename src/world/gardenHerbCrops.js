import { groundcoverSurfaces } from '../render/villageGroundcover.js';
import { MeshBench, prism } from './ships/galleonMesh.js';
import { addGardenLeaf, gardenVesselSkin } from './approvedGardenProps.js';
import { climbingCropSkin } from './gardenFloweringCrops.js';
import { fromMeadow } from './gardenCereal.js';
import { gardenCropAtlas, fitGardenCrop } from './gardenCropAtlas.js';
import { paintFamily } from './paintFamily.js';

const GREEN = 201, LIGHT_GREEN = 202, GOLD = 211, BLUE = 213, BUD = 214, BLUE_SHADE = 224, BLUE_TIP = 225;
const LAVENDER_ATLAS = 226, BED_ATLAS = 227;
const tau = Math.PI * 2;
const lavenderSlots = [GREEN, LIGHT_GREEN, BLUE, BLUE_SHADE, BLUE_TIP];
const bedSlots = [GREEN, LIGHT_GREEN, BUD, GOLD];
const pigments = new Map([
  [BLUE, [8, [115, 145, 209]]],
  [BLUE_SHADE, [8, [74, 84, 146]]],
  [BLUE_TIP, [9, [133, 155, 224]]],
]);

export function herbCropSkin(record) {
  if (record === GREEN || record === LIGHT_GREEN) return gardenVesselSkin(record);
  if (record === GOLD || record === BUD) return climbingCropSkin(record);
  const [tile, target] = pigments.get(record);
  const { width, height, rgba } = groundcoverSurfaces()[tile];
  const colors = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const luminance = (rgba[i] + rgba[i + 1] + rgba[i + 2]) / 3;
    const gain = .63 + luminance / 255 * .65 + Math.sin(i * 1.13) * .049;
    colors.set([...target.map(c => c * gain), 255], i);
  }
  return { width, height, colors };
}

export const herbCropPaints = paintFamily([
  [LAVENDER_ATLAS, () => gardenCropAtlas(lavenderSlots, herbCropSkin)],
  [BED_ATLAS, () => gardenCropAtlas(bedSlots, herbCropSkin)],
]);

function blade(bench, slot, pos, a, reach, rise, droop, width, segments = 9) {
  addGardenLeaf(bench, slot, pos, a, reach, rise, droop, width, .015 * Math.sin(a * 2.3), segments);
}

function stalk(bench, start, end, size, slot = GREEN) {
  prism(bench, slot, start, end, size, size * .63, 6, { smooth: true, caps: [false, false] });
}

export function lavenderMesh(archive, compact = false) {
  const bench = new MeshBench(archive);
  const leaves = compact ? 2 : 3, whorls = compact ? 4 : 5;
  fromMeadow(bench, 8, [.67,.76,.62], [0,0,0], .79, () => GREEN, 2);
  const stems = [[-.24,.04,.77],[-.092,-.088,.96],[.069,-.184,.88],[.21,-.105,.94],[.236,.087,.73],
    [.065,.212,.85],[-.141,.186,.68],[-.028,.081,1.03]];
  for (const [i, [x,z,height]] of stems.entries()) {
    const root = [x * .35, .013, z * .33];
    const middle = [x * .71, height * .38, z * .69];
    const shoulder = [x * .92, height * .68, z * .91];
    const crown = [x, height, z];
    stalk(bench, root, middle, .012);
    stalk(bench, middle, shoulder, .009);
    stalk(bench, shoulder, crown, .007);
    for (let j = 0; j < leaves; j++) {
      const t = (j + 1) / 4;
      const node = root.map((v,k) => v * (1 - t) + middle[k] * t);
      for (const side of [-1,1]) blade(bench, j % 2 ? LIGHT_GREEN : GREEN, node,
        i * 2.39 + j * 1.43 + side * .88, .180 - j * .025, .081, .091, .022 - j * .002, compact ? 2 : 4);
    }
    for (let ring = 0; ring < whorls; ring++) {
      const t = (ring + .44) / whorls;
      const at = shoulder.map((v,k) => v * (1 - t) + crown[k] * t);
      const radius = (.046 - ring * .005) * (1 + .10 * Math.sin(i * 5 + ring));
      for (let lobe = 0; lobe < 3; lobe++) {
        const a = i * 2.39 + lobe * tau / 3 + ring * .85;
        const petal = [at[0] + Math.cos(a) * radius, at[1] + .029, at[2] + Math.sin(a) * radius];
        const paint = ring === whorls - 1 ? BLUE_TIP : (lobe + i + ring) % 4 === 0 ? BLUE_SHADE : BLUE;
        prism(bench, paint, at, petal, radius * .44, radius * .24, compact ? 4 : 5, { caps: [false, true], smooth: true });
      }
    }
  }
  return bench.finish();
}

export function kitchenBedMesh(archive, compact = false) {
  const bench = new MeshBench(archive);
  const leaves = compact ? 4 : 5;
  for (const [i, [x,z,s]] of [[-.30,.05,.67],[.17,-.11,.76],[.01,.11,.73]].entries()) {
    fromMeadow(bench, i % 2, [s,1.44,.58], [x,0,z], i * 2.45, tile => tile % 3 ? GREEN : LIGHT_GREEN, 2);
    for (let j = 0; j < leaves; j++) blade(bench, (j+i)%3 ? GREEN : LIGHT_GREEN, [x,.019,z],
      i * 1.4 + j * 2.399963, .20 + (j % 3) * .029, .091,.095,.055, compact ? 2 : 4);
  }
  const blossoms = [[-.32,-.036,.135], [-.16,.11,.207], [.057,.11,.174], [.273,.065,.185], [.133,-.15,.151], [-.31,-.136,.16]];
  for (const [i,[x,z,y]] of blossoms.entries()) {
    const tip = [x,y,z];
    const base = [x*.82,.026,z*.70];
    stalk(bench,base,tip,.008);
    for (let j = 0; j < 5; j++) blade(bench, BUD, tip, i + tau * j / 5,.064,.028,.016,.026, compact ? 2 : 4);
    prism(bench, GOLD, tip, [x, y + .014, z], .011, .013, 6, { caps: [false, true] });
  }
  return bench.finish();
}

export function herbCropRecord(archive, record) {
  if (archive === 10035) return record === 3 ? 15 : record === 2 ? 12 : null;
  return archive === 301 && (record === 12 || record === 15) ? record : null;
}

export function buildHerbCrop(archive, record) {
  if (record === 15) return fitGardenCrop(lavenderMesh(archive, true), archive, LAVENDER_ATLAS, lavenderSlots);
  return fitGardenCrop(kitchenBedMesh(archive, true), archive, BED_ATLAS, bedSlots);
}
