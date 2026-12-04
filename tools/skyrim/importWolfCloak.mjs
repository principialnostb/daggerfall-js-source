// --from-source bakes the game's three pelts using the authored mesh and paint.
// Run without the flag after changing the Blender pattern to refit and publish the mesh.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { plateBind } from '../bakeSteelPlate.mjs';
import { FEMALE_SKELETON } from './mwBody.mjs';
import { smoothNormals } from './importIronCuirass.mjs';
import { skinnedMeshesToNif } from '../nifWrite.mjs';
import { mipChain, writeDds } from '../meshTexture.mjs';
import { drawLook, thumbFile } from '../lookThumbs.mjs';
import { readPng, writePng } from '../pngIO.mjs';
import { isMain } from '../lib/isMain.mjs';

function save(path, bytes) {
  try {
    if (readFileSync(path).equals(bytes)) return;
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    writeFileSync(temporary, bytes);
    renameSync(temporary, path);
  } finally {
    rmSync(temporary, { force: true });
  }
}
export const WOLF_COLOURS = ['brown', 'white', 'black'];
export const wolfModel = (colour) => `wolf_pelt_${colour}.nif`;
const GEOMETRY_SOURCE = 'src/assets/mw/source/wolf_mantle_geometry.json.gz';
const PELT_SHAPES = ['Wolf_Back_Panel', 'Wolf_Back_Locks', 'Wolf_Upper_Drape', 'Wolf_Nape_Locks', 'Wolf_Shoulder_Locks'];

// Dark guard hairs, warm undercoat, and sun-bleached tips sampled along the lock.
const COATS = {
  brown: [[31, 20, 16], [105, 77, 58], [234, 205, 177]],
  white: [[57, 52, 50], [162, 154, 146], [247, 238, 220]],
  black: [[19, 18, 20], [67, 63, 64], [143, 132, 121]],
};

function coatPainting(source, colour, undercoat) {
  const image = source;
  const data = new Uint8ClampedArray(image.data);
  const ramp = COATS[colour];
  for (let i = 0; i < data.length; i += 4) {
    const luma = (.299 * data[i] + .587 * data[i+1] + .114 * data[i+2]) / 255;
    if (undercoat) {
      const x = (i / 4 % image.width) / image.width, t = Math.floor(i / 4 / image.width) / image.height;
      if (x > .918) {
        const grain = 6 * Math.sin(280*x + 1.4*Math.sin(8*t)) + 3*Math.sin(77*t);
        const shade = .72 + .20*t + .12*Math.min(1,t*12);
        for (let c=0;c<3;c++) data[i+c] = [222,194,146][c]*shade + grain;
      } else if (x > .818) {
        const ridge = 4*Math.cos(140*t+240*x);
        for (let c=0;c<3;c++) data[i+c] = [90,54,32][c] + ridge + 16*luma;
      } else if (colour === 'brown') {
        for (let c=0;c<3;c++) data[i+c] *= [1.07, .97, .89][c];
      } else {
        const band = luma < .5 ? 0 : 1, f = 2*luma - band;
        for (let c=0;c<3;c++) data[i+c] = (1-f)*ramp[band][c] + f*ramp[band+1][c];
      }
      data[i+3] = 255;
    } else if (colour === 'brown') {
      for (let c = 0; c < 3; c++) data[i+c] *= [1.045, 1.0, .985][c];
    } else {
      const band = luma < .5 ? 0 : 1, f = 2*luma - band;
      for (let c = 0; c < 3; c++) data[i+c] = (1-f)*ramp[band][c] + f*ramp[band+1][c];
    }
  }
  return { width: image.width, height: image.height, data };
}
function bakeTextures(blenderMaterials) {
  const mantle = readPng(readFileSync('src/assets/mw/source/wolf_mantle_groom.png'));
  const undercoat = readPng(readFileSync('src/assets/mw/source/wolf_mantle_undercoat.png'));
  for (const colour of WOLF_COLOURS) for (const kind of ['hide', 'clumps']) {
    const image = coatPainting(kind === 'hide' ? undercoat : mantle, colour, kind === 'hide');
    save(`src/assets/mw/textures/wolf_pelt_${colour}_${kind}.dds`, writeDds(mipChain(image)));
    if (blenderMaterials && colour === 'brown') save(`scratch/skyrim/wolf/${kind}.png`, writePng(image));
  }
}

async function fittedGeometry() {
  bakeTextures(true);
  const { prepareWolfCage } = await import('./wolfCloakCage.mjs');
  const cage = await prepareWolfCage();
  const geometry = 'scratch/skyrim/wolf/rebuilt.json';
  const blender = process.env.BLENDER ?? 'C:/Program Files/Blender Foundation/Blender 5.2/blender.exe';
  execFileSync(blender, ['-b', '--factory-startup', '--python-exit-code', '1', '--python', 'tools/skyrim/rebuildWolfCloak.py', '--', geometry, cage], { stdio: ['ignore', 'ignore', 'inherit'] });
  return JSON.parse(readFileSync(geometry, 'utf8'));
}

export async function importWolfCloak({ fromSource = false, includeOutfit = true } = {}) {
  const rebuilt = fromSource
    ? JSON.parse(gunzipSync(readFileSync(GEOMETRY_SOURCE)).toString('utf8'))
    : await fittedGeometry();
  if (rebuilt.length !== PELT_SHAPES.length || rebuilt.some((shape, i) => shape.name !== PELT_SHAPES[i])) {
    throw new Error('Expected the five authored wolf pelt shapes in export order');
  }
  const bind = plateBind(readFileSync(FEMALE_SKELETON));
  if (fromSource) bakeTextures(false);
  const shapes = rebuilt.map((s) => ({
    name: s.name, kind: s.kind, alphaTest: s.kind !== 'hide',
    mesh: { positions: s.positions.flat(), colors: s.colors?.flat(), normals: smoothNormals(s.positions, s.indices).flat(), uvs: s.uvs.flat(), indices: s.indices },
    weights: s.positions.map(() => [['Bip01 Spine2', 1]]),
  }));
  for (const colour of WOLF_COLOURS) {
    const baked = shapes.map(({ kind, ...shape }) => ({ ...shape, texture: `wolf_pelt_${colour}_${kind}.dds` }));
    save(`src/assets/mw/meshes/${wolfModel(colour)}`, skinnedMeshesToNif(baked, { node: 'Wolf Pelt Cloak', bones: [{ name: 'Bip01 Spine2', bind: bind.get('Bip01 Spine2') }], keepV: true }));
    if (includeOutfit && colour === 'brown') {
      const mantle = shapes.map(({kind, mesh, ...shape}) => ({
        ...shape,
        texture: 'pixal_wolf_' + kind + '.dds',
        mesh: { ...mesh, colors: mesh.colors?.map((c,i) => i%4 === 3 ? c : .88 + .12*c) },
      }));
      for (const kind of ['hide','clumps']) {
        const source = kind === 'hide' ? 'undercoat' : 'groom';
        const coat = coatPainting(readPng(readFileSync('src/assets/mw/source/wolf_mantle_' + source + '.png')), 'brown', kind === 'hide');
        for (let i=0; i<coat.data.length; i+=4) {
          const gray = .30*coat.data[i]+.59*coat.data[i+1]+.11*coat.data[i+2];
          const strand = (kind === 'clumps' ? .39 : .30) * (gray - 128);
          coat.data[i] = 179 + strand;
          coat.data[i+1] = 160 + strand;
          coat.data[i+2] = 141 + strand;
        }
        for (const [colour,base] of [['brown',[135,99,69]],['black',[58,57,60]]]) {
          const data = new Uint8ClampedArray(coat.data);
          for (let i=0;i<data.length;i+=4) for(let c=0;c<3;c++) data[i+c]=base[c]+coat.data[i]-179;
          save('src/assets/mw/textures/pixal_wolf_'+kind+'_'+colour+'.dds',writeDds(mipChain({...coat,data})));
        }
        save('src/assets/mw/textures/pixal_wolf_' + kind + '.dds', writeDds(mipChain(coat)));
      }
      for (const colour of ['brown','black']) {
        const variant=mantle.map(s=>({...s,texture:s.texture.replace('.dds','_'+colour+'.dds')}));
        save('src/assets/mw/meshes/pixal_wolf_cloak_'+colour+'.nif',skinnedMeshesToNif(variant,{
          node:'Wolf Pelt Cloak',bones:[{name:'Bip01 Spine2',bind:bind.get('Bip01 Spine2')}],keepV:true}));
      }
      save('src/assets/mw/meshes/pixal_wolf_cloak.nif', skinnedMeshesToNif(mantle, {
        node: 'Wolf Pelt Cloak', bones: [{ name: 'Bip01 Spine2', bind: bind.get('Bip01 Spine2') }], keepV: true,
      }));
    }
    save(thumbFile(wolfModel(colour)), writePng(drawLook([wolfModel(colour)], { yaw: 148 * Math.PI / 180 })));
  }
  if (!fromSource) {
    const mesh = rebuilt.map(({ name, kind, positions, uvs, indices, colors }) => ({ name, kind, positions, uvs, indices, colors }));
    save(GEOMETRY_SOURCE, gzipSync(JSON.stringify(mesh), { level: 9 }));
  }
  const report = shapes.map((s) => ({ shape: s.name, kind: s.kind, vertices: s.mesh.positions.length / 3, triangles: s.mesh.indices.length / 3 }));
  console.table(report);
  return report;
}
if (isMain(import.meta.url)) await importWolfCloak({ fromSource: process.argv.includes('--from-source'), includeOutfit: !process.argv.includes('--original-only') });
