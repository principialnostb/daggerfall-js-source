import { readFileSync, writeFileSync, mkdtempSync, renameSync, rmdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Exterior } from './exteriorMesh.mjs';
import { readGltf, bakeGltf } from '../../src/poi/gltfImport.js';
import { bakeElevations } from './house156Elevations.mjs';
import { buildRoof } from './house156Roof.mjs';
import { PNG } from 'pngjs';
import { loadHelbenarAtlas } from './loadHelbenarAtlas.mjs';
import { paintHouseGlass } from './house156Glass.mjs';
import { buildHouseWindows } from './house156Windows.mjs';
import { buildThreshold, thresholdCollider } from './house156Threshold.mjs';
import { buildWalls } from './house156Walls.mjs';
import { buildEntryDetails } from './house156Openings.mjs';

// The shell, collision and surface details are authored in ARCH3D metres.
// Both outputs use the same rigid change of basis at the native placement.
const native=([u,d,h])=>[d,h,-u];
const file=process.argv[2];
if(!file)throw Error('Usage: node tools/buildings/helbenar_house156.mjs <156/model.glb> [output directory]');
const model=readGltf(readFileSync(file)),parts=bakeGltf(model);
if(parts.length!==1 || parts[0].materials.length!==1 || !parts[0].mesh)throw Error('Expected the house 156 scan');
const production=fileURLToPath(new URL('../../src/assets/buildings/helbenar/',import.meta.url));
const store=loadHelbenarAtlas(join(production,'store245.webp'));
const light=PNG.sync.read(readFileSync(join(production,'store245-glow.png')));
const scan=parts[0].mesh;
const art=bakeElevations(join(dirname(file),'references'),store,
  (atlas,mask)=>paintHouseGlass(atlas,mask,store,light));
const body=new Exterior(native,1), collider=new Exterior(native,1);
buildWalls(body,scan);buildRoof(body);buildHouseWindows(body);
buildEntryDetails(body);
buildThreshold(body);
buildWalls(collider,scan,true);buildRoof(collider,true);
thresholdCollider(collider);
const output=process.argv[3]?resolve(process.argv[3]):production;
const files={'house156.mesh.gz':body.renderFile(),'house156.collision.bin':collider.collisionFile(),
  'house156-elevations.png':art.atlas,'house156-glow.png':art.glow};
const staging=mkdtempSync(join(output,'house156-'));
for(const [name,data] of Object.entries(files))writeFileSync(join(staging,name),data);
for(const name of Object.keys(files))renameSync(join(staging,name),join(output,name));
rmdirSync(staging);
console.log(body.positions.length/3+' vertices, '+body.groups.flat().length/3+' triangles');
