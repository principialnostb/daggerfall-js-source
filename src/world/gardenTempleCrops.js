import { MeshBench, prism, scl } from './ships/galleonMesh.js';
import { addGardenLeaf, gardenVesselSkin } from './approvedGardenProps.js';
import { fromMeadow } from './gardenCereal.js';
import { climbingCropSkin } from './gardenFloweringCrops.js';
import { image, noiseField, putTexel, blendRgb } from './superDungeon/sdPixelKit.js';
import { gardenCropAtlas, fitGardenCrop } from './gardenCropAtlas.js';
import { paintFamily } from './paintFamily.js';

const GREEN = 201, LEAF_LIGHT = 202, STEM = 204, GOLD = 211;
const IVORY = 228, BERRY = 229, LILAC = 230, YELLOW = 231;
const tau = 2 * Math.PI;
const pigments = new Map([
  [IVORY, [[132, 145, 117], [233, 239, 209]]],
  [BERRY, [[89, 29, 33], [183, 58, 46]]],
  [LILAC, [[95, 64, 101], [189, 146, 179]]],
  [YELLOW, [[149, 103, 27], [244, 211, 78]]],
]);

export function templeConceptSkin(record) {
  if (record === GOLD) return climbingCropSkin(record);
  if (!pigments.has(record)) return gardenVesselSkin(record);
  const [low, high] = pigments.get(record);
  const size = 32, paint = image(size), grain = noiseField(record, 7, size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const rib = Math.cos((x - size / 2) * .44 + y * .067) * .052;
    const value = .27 + .34 * (1 - y / size) + .24 * grain(x, y) + rib;
    putTexel(paint, x, y, blendRgb(low, high, value));
  }
  return paint;
}

function branch(bench, a, b, r, record = GREEN) {
  prism(bench, record, a, b, r, r * .70, 5, { caps: [false, false], smooth: true });
}

function leaf(bench, node, i, angle, reach, width, compact) {
  addGardenLeaf(bench, i % 4 === 1 ? LEAF_LIGHT : GREEN, node, angle, reach, .091, .105,
    width, .015 * Math.sin(i * 3.17), compact ? 2 : 5);
}

function flower(bench, [x, y, z], radius, color, angle, depth, compact) {
  const cos = Math.cos(angle), sin = Math.sin(angle);
  const normal = [sin * depth, 1, cos * depth];
  const point = (a, r, h) => {
    const u = Math.cos(a) * r * radius, v = Math.sin(a) * r * radius;
    return [x + cos * u + sin * v, y + depth * v + h * radius, z - sin * u + cos * v];
  };
  const centre = [x, y, z], lobes = color === IVORY ? 4 : 5;
  for (let i = 0; i < lobes; i++) {
    const centreAngle = i * tau / lobes;
    const left = point(centreAngle - .37, .83, .14), right = point(centreAngle + .37, .83, .14);
    const lip = point(centreAngle, 1 + .057 * Math.sin(angle + i * 4.5), .37);
    const ridge = point(centreAngle,.53,.10);
    for (const n of [normal,scl(normal,-1)]) {
      if (compact) bench.quad(color, centre, left, lip, right, [[.5,0],[.05,.60],[.49,1],[.95,.60]], n);
      else {
        bench.quad(color, centre, left, lip, ridge, [[.5,0],[.05,.60],[.49,1],[.49,.43]], n);
        bench.quad(color, centre, ridge, lip, right, [[.5,0],[.51,.43],[.51,1],[.95,.60]], n);
      }
    }
    bench.tri(GOLD, point(centreAngle,0,.24), point(centreAngle-.63,.215,.17), point(centreAngle+.63,.215,.17),
      [.5,.2], [0,.82], [1,.82], normal);
  }
}

function berry(bench, [x,y,z], size, sides = 8) {
  const bottom = [x, y-size*.80, z], top = [x, y+size*.81, z];
  const point = i => [x+size*Math.cos(i*tau/sides), y, z+size*Math.sin(i*tau/sides)];
  for (let i = 0; i < sides; i++) {
    const a = i*tau/sides, b = (i+1)*tau/sides;
    const p = point(i), q = point(i+1), n = [Math.cos((a+b)/2),0,Math.sin((a+b)/2)];
    bench.tri(BERRY, bottom,p,q, [.5,0],[i/sides,.49],[(i+1)/sides,.49], n,
      [[0,-1,0],[Math.cos(a),0,Math.sin(a)],[Math.cos(b),0,Math.sin(b)]]);
    bench.tri(BERRY, p,top,q, [i/sides,.49],[.5,1],[(i+1)/sides,.49], n,
      [[Math.cos(a),0,Math.sin(a)],[0,1,0],[Math.cos(b),0,Math.sin(b)]]);
  }
}

export function templeBushMesh(archive, record, compact = false) {
  const bench = new MeshBench(archive);
  const kind = record === 16 ? YELLOW : record === 13 ? IVORY : BERRY;
  const fruit = kind === BERRY, pale = kind === IVORY;
  fromMeadow(bench, fruit ? 2 : 0, [.63,2.1,.55], [0,0,0], 1.12, tile => tile % 3 ? GREEN : LEAF_LIGHT, 2);
  const count = fruit ? 11 : pale ? 9 : 8;
  const stemLeaves = compact ? 4 : 5;
  for (let i = 0; i < count; i++) {
    const angle = i * 2.399963, ca = Math.cos(angle), sa = Math.sin(angle);
    const height = (fruit ? .58 : pale ? .66 : .75) * (.55 + .44 * (.5 + .5*Math.sin(i*3.1)));
    const radius = (fruit ? .38 : pale ? .27 : .32) * (.74 + .28*Math.cos(i*1.77));
    const root = [ca*.043,.014,sa*.043];
    const node = [ca*radius*.71,height*.57,sa*radius*.69];
    const top = [ca*radius,height,sa*radius];
    branch(bench,root,node,.013,fruit ? STEM : GREEN);
    branch(bench,node,top,.009);
    for (let j = 0; j < stemLeaves; j++) {
      const t = .16 + j * .169;
      const p = node.map((v,k) => v * (1-t) + top[k] * t);
      const a = angle + (j % 2 ? .96 : -1.02) + j * .48;
      leaf(bench,p,i+j,a,(fruit ? .185 : .156)*(1-.31*t),(fruit ? .071 : .056)*(1-.2*t),compact);
    }
    for (let j = 0; j < 2; j++) {
      const t = .38 + j * .28;
      const p = root.map((v,k) => v * (1-t) + node[k] * t);
      const a = angle + (j ? .63 : -.74);
      leaf(bench,p,i+j+2,a,fruit ? .168 : .146,fruit ? .068 : .057,compact);
    }
    if (fruit) {
      for (let j = 0; j < 3; j++) {
        const a = angle + j * tau / 3;
        const end = [top[0]+Math.cos(a)*.068,top[1]-.065-j*.028,top[2]+Math.sin(a)*.059];
        branch(bench,top,end,.0047);
        berry(bench,end,.026 + (i+j)%3*.006, compact ? 5 : 8);
      }
    } else {
      flower(bench,top,pale ? .066 : .078,kind,angle,pale ? .36 : .63,compact);
      if (i % 3 !== 2) {
        const bud = [top[0]+ca*.077,top[1]-.069,top[2]+sa*.077];
        branch(bench,node,bud,.006);
        flower(bench,bud,pale ? .048 : .055,kind,angle+.77,.45,compact);
      }
    }
  }
  return bench.finish();
}

export function templeLilacMesh(archive, compact = false) {
  const bench = new MeshBench(archive);
  const leaves = compact ? 3 : 4;
  fromMeadow(bench, 8, [.69,.53,.68], [0,0,0], 1.12, () => GREEN, 2);
  const spikes = [[-.133,.045,.85],[.088,-.086,1.019],[.153,.103,.75],[-.045,.109,.92],[-.094,-.095,.69]];
  for (const [i,[x,z,height]] of spikes.entries()) {
    const root = [x*.19,.01,z*.19], mid = [x*.59,height*.42,z*.66], shoulder = [x*.82,height*.68,z*.85], tip = [x,height,z];
    branch(bench,root,mid,.014);
    branch(bench,mid,shoulder,.011);
    branch(bench,shoulder,tip,.008);
    for (let j = 0; j < leaves; j++) {
      const t = .21 + j*.23, p = mid.map((v,k) => v*(1-t)+shoulder[k]*t);
      leaf(bench,p,i+j,i*2.39+j*2.17,.142-j*.011,.052-j*.007,compact);
    }
    for (let j = 0; j < 4; j++) {
      const t = (.38+j) / 4, a = i*2.41+j*2.18;
      const p = shoulder.map((v,k) => v*(1-t)+tip[k]*t);
      const bloom = [p[0]+.047*Math.cos(a),p[1]+.016,p[2]+.047*Math.sin(a)];
      branch(bench,p,bloom,.004);
      flower(bench,bloom,.062-j*.009,j===3?IVORY:LILAC,a,.83,compact);
    }
  }
  return bench.finish();
}

const YELLOW_ATLAS = 232, IVORY_ATLAS = 233, BERRY_ATLAS = 234, LILAC_ATLAS = 235;
const crops = new Map([
  [16, { atlas: YELLOW_ATLAS, slots: [GREEN, LEAF_LIGHT, GOLD, YELLOW] }],
  [13, { atlas: IVORY_ATLAS, slots: [GREEN, LEAF_LIGHT, GOLD, IVORY] }],
  [14, { atlas: BERRY_ATLAS, slots: [GREEN, LEAF_LIGHT, STEM, BERRY] }],
  [17, { atlas: LILAC_ATLAS, slots: [GREEN, LEAF_LIGHT, GOLD, IVORY, LILAC] }],
]);
const templeAliases = new Map([[4, 16], [5, 13], [6, 14], [7, 17]]);

export const templeCropPaints = paintFamily([...crops.values()].map(({ atlas, slots }) => [
  atlas, () => gardenCropAtlas(slots, templeConceptSkin),
]));

export function templeCropRecord(archive, record) {
  if (archive === 10035) return templeAliases.get(record) ?? null;
  return archive === 301 && crops.has(record) ? record : null;
}

export function buildTempleCrop(archive, record) {
  const { atlas, slots } = crops.get(record);
  const mesh = record === 17 ? templeLilacMesh(archive, true) : templeBushMesh(archive, record, true);
  return fitGardenCrop(mesh, archive, atlas, slots);
}
