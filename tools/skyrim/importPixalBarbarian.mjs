// Write the fitted Pixal parts through the same skin and texture formats as the wardrobe.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { parseNif } from '../../src/formats/morrowind/mwNifFile.js';
import { buildSkeleton, poseSkeleton, skeletonSpaceMatrices, GRAPH_ROOT } from '../../src/formats/morrowind/mwSkin.js';
import { skinnedMeshesToNif } from '../nifWrite.mjs';
import { mipChain, writeDds } from '../meshTexture.mjs';
import { readPng } from '../pngIO.mjs';

const work = process.argv[2];
const parts = {
  cuirass: 'Chest', bracer_left: 'Left Forearm', bracer_right: 'Right Forearm',
  pauldron_left: 'Left Clavicle', pauldron_right: 'Right Clavicle', boots: 'Right Foot', breeches: 'Groin',
};
const skeleton = buildSkeleton(parseNif(readFileSync('vendor/weapon-sheathing/Data Files/Animations/xbase_anim/xbase_anim_sh.nif')));
const rest = skeletonSpaceMatrices(skeleton, poseSkeleton(skeleton, null, null, 0, {}), GRAPH_ROOT);
const bones = new Map([...skeleton.nodes].map(([ref, n]) => [n.name.toLowerCase(), { name: n.name, bind: rest.get(ref) }]));
const texture = 'pixal_barbarian.dds';

const helmetMesh = JSON.parse(gunzipSync(readFileSync(join(work, 'replacement-helm.json.gz'))));
const head = bones.get('bip01 head');
const helmetTexture = 'pixal_barbarian_helmet.dds';
const helmet = skinnedMeshesToNif([{
  name: 'Tri Hair horned helmet', mesh: helmetMesh, texture: helmetTexture,
  weights: Array.from({length: helmetMesh.positions.length / 3}, () => [[head.name, 1]]),
}], { node: 'Pixal horned helmet', bones: [head] });
writeFileSync('src/assets/mw/meshes/pixal_barbarian_helm.nif', helmet);
const paint = readPng(readFileSync(join(work, 'replacement-helm.png')));
writeFileSync('src/assets/mw/textures/' + helmetTexture, writeDds(mipChain(paint)));
const atlas = readPng(readFileSync(join(work, 'pixal_barbarian.png')));
const surface = readPng(readFileSync(join(work, 'barbarian-materials.png')));
if (atlas.width !== surface.width || atlas.height !== surface.height) throw Error('Material projection mismatch');
const metalCoverage = new Float32Array(atlas.width * atlas.height);
const ramp = (x, lo, hi) => Math.max(0,Math.min(1,(x-lo)/(hi-lo)));

function plateCoverage(part, x, z) {
  if (part === 'cuirass') return ramp(z,85,88)*(1-ramp(z,111,115))*(1-.75*ramp(Math.abs(x),8,11));
  if (part.startsWith('bracer')) return ramp(z,75,78)*(1-ramp(z,87,90));
  if (part.startsWith('pauldron')) return ramp(z,98,100)*(1-ramp(z,106,110));
  return 0;
}

// Project the fitted plate boundaries back into their actual atlas islands.
// The source's metallic channel is nearly zero even on the chest plates.
function markPlates(part, mesh) {
  if (part === 'boots' || part === 'breeches') return;
  const w = atlas.width, h = atlas.height;
  for (let i=0;i<mesh.indices.length;i+=3) {
    const vertices=mesh.indices.slice(i,i+3);
    const coverage=vertices.map(v=>plateCoverage(part,mesh.positions[3*v],mesh.positions[3*v+2]));
    if (!coverage.some(Boolean)) continue;
    const [a,b,c]=vertices.map(v=>[mesh.uvs[2*v]*w-.5,(1-mesh.uvs[2*v+1])*h-.5]);
    const det=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);
    if (Math.abs(det)<1e-6) continue;
    const left=Math.max(0,Math.floor(Math.min(a[0],b[0],c[0]))),right=Math.min(w-1,Math.ceil(Math.max(a[0],b[0],c[0])));
    const top=Math.max(0,Math.floor(Math.min(a[1],b[1],c[1]))),bottom=Math.min(h-1,Math.ceil(Math.max(a[1],b[1],c[1])));
    for(let y=top;y<=bottom;y++) for(let x=left;x<=right;x++) {
      const u=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(y-c[1]))/det;
      const v=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(y-c[1]))/det;
      if (Math.min(u,v,1-u-v)<-.025) continue;
      const k=y*w+x;
      metalCoverage[k]=Math.max(metalCoverage[k],Math.min(1,u*coverage[0]+v*coverage[1]+(1-u-v)*coverage[2]));
    }
  }
}
for (const [part, prefix] of Object.entries(parts)) {
  const shapes = JSON.parse(gunzipSync(readFileSync(join(work, part + '.json.gz'))));
  for (const shape of shapes) {
    markPlates(part,shape);
    if (part === 'boots') {
      // The scan joins the fur cuffs. Each boot must follow just one calf.
      const triangles = [];
      for (let i = 0; i < shape.indices.length; i += 3) {
        const face = shape.indices.slice(i, i + 3);
        const sides = face.map(v => shape.weights[v][0][0].split(' ')[1]);
        if (sides.every(s => s === sides[0]) &&
            face.every(v => Math.abs(shape.positions[v * 3]) > 1.5)) triangles.push(...face);
      }
      shape.indices = triangles;
    }
  }
  const used = new Map();
  const batches = shapes.map(({ kind, weights, ...mesh }) => ({
    mesh,
    texture,
    name: 'Tri ' + prefix + ' ' + kind,
    material: kind === 'metal' ? { specular: [.18, .16, .14], glossiness: 21 } : { specular: [.04, .034, .028], glossiness: 7 },
    weights: weights.map(row => row.map(([name, weight]) => {
      const bone = bones.get(name);
      if (!bone?.bind) throw new Error('Missing bind for ' + name);
      used.set(name, bone);
      return [bone.name, weight];
    })),
  }));
  for (const colour of ['brown','black']) {
    const variant = batches.map(b => ({...b,texture:'pixal_barbarian_'+colour+'.dds'}));
    writeFileSync('src/assets/mw/meshes/pixal_barbarian_'+part+'_'+colour+'.nif',
      skinnedMeshesToNif(variant,{node:'Pixal barbarian '+part,bones:[...used.values()]}));
  }
  const nif = skinnedMeshesToNif(batches, { node: 'Pixal barbarian ' + part, bones: [...used.values()] });
  writeFileSync('src/assets/mw/meshes/pixal_barbarian_' + part + '.nif', nif);
}
// Recover short-range detail from the unlit source. Ignore silhouette pixels
// when sampling neighbours or transparent borders become light seams in the fur.
const reflectance = new Float32Array(atlas.width * atlas.height);
for (let k=0; k<reflectance.length; k++) {
  const linear = surface.data[4*k+2]/255;
  reflectance[k] = 255*(linear <= .00313 ? 12.92*linear : 1.055*Math.pow(linear,1/2.4)-.055);
}
function localDetail(k, radius) {
  const w=atlas.width, x=k%w, y=Math.floor(k/w);
  if (x<radius || y<radius || x>=w-radius || y>=atlas.height-radius) return 0;
  let total=0, count=0;
  for (const offset of [-radius,radius,-radius*w,radius*w]) {
    if (surface.data[4*(k+offset)+3]<240) continue;
    total+=reflectance[k+offset]; count++;
  }
  return count ? Math.max(-26,Math.min(26,reflectance[k]-total/count)) : 0;
}
const variants = ['brown','black'].map(() => ({...atlas,data:new Uint8Array(atlas.data.length)}));
for (let i = 0; i < atlas.data.length; i += 4) {
  const luminance = (.3 * atlas.data[i] + .59 * atlas.data[i + 1] + .11 * atlas.data[i + 2]) / 255;
  // Lower the mids most, retaining the highlights that separate fur strands.
  const gain = .82 + .14 * luminance;
  const metal = metalCoverage[i/4];
  // Recover the original plate engraving from the unlit linear base colour.
  // Blend it with the studio relief so lips and rivets keep their highlights.
  const k=i/4;
  const albedo = reflectance[k];
  const grain = .68*localDetail(k,2)+.42*localDetail(k,5);
  const fur = ramp(luminance,.53,.73);
  const cloth = ramp((atlas.data[i]-atlas.data[i+1])/255,.075,.16)*(1-fur);
  // The sash keeps a soft, dyed surface. On the leather the warm raised grain
  // and darker creases show the wear already present in the original GLB.
  const wear = grain*(.78+.35*fur) + (1-fur)*.10*(albedo-95);
  const value = .68*albedo + .32*luminance*255*gain;
  // Ivory trophies hang at belt height across all eight projections.
  const tileY = (Math.floor(k/atlas.width) % (atlas.height/2))/(atlas.height/2);
  const ivory = ramp(tileY,.435,.455)*(1-ramp(tileY,.55,.58))*ramp(luminance,.48,.63)*(1-cloth);
  const steel = [value*1.04+3, value*.94+1, value*.85];
  for (let c=0;c<3;c++) {
    const warm = [3.5,-.8,-3.2][c]*(1-fur);
    const dye = [6,-2,-1.5][c]*cloth;
    const leather = (1-fur)*(1-cloth);
    const original = atlas.data[i+c]*gain*(1-[.12,.23,.29][c]*leather) + wear + warm + dye;
    const brown = (1-fur)*(1-cloth)*[.80,.70,.60][c]+fur*[.80,.64,.49][c]+cloth*[.87,.71,.74][c]*(1-fur);
    const black = (1-fur)*(1-cloth)*[.53,.54,.57][c]+fur*[.35,.38,.42][c]+cloth*[.66,.48,.56][c]*(1-fur);
    variants[0].data[i+c]=Math.min(255,Math.max(0,(original*brown*(1-ivory)+atlas.data[i+c]*gain*ivory)*(1-metal)+(steel[c]*[1.06,.97,.86][c])*metal));
    variants[1].data[i+c]=Math.min(255,Math.max(0,((original*black+7)*(1-ivory)+atlas.data[i+c]*gain*ivory)*(1-metal)+(steel[c]*[.79,.85,.95][c])*metal));
    variants[0].data[i+3]=variants[1].data[i+3]=atlas.data[i+3];
    atlas.data[i+c] = Math.max(0, Math.min(255, Math.round(original*(1-metal)+steel[c]*metal)));
  }
}
for (const [index,colour] of ['brown','black'].entries())
  writeFileSync('src/assets/mw/textures/pixal_barbarian_'+colour+'.dds',writeDds(mipChain(variants[index])));
writeFileSync('src/assets/mw/textures/' + texture, writeDds(mipChain(atlas)));
