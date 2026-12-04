import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGltf, bakeGltf } from '../../src/poi/gltfImport.js';
import { Arch3dFile } from '../../src/formats/arch3dFile.js';
import { GLOBAL_SCALE } from '../../src/world/meshReader.js';
import { Exterior } from './exteriorMesh.mjs';
import { buildWalls, buildSoffits } from './house205Walls.mjs';
import { buildRoof, chimneyColliders } from './house205Roof.mjs';
import { buildOpenings, buildCottageThreshold } from './house205Openings.mjs';

const [file, arena = process.env.ARENA2_PATH, output] = process.argv.slice(2);
if (!file || !arena)
  throw Error('Usage: node tools/buildings/house205.mjs <205/model.glb> <ARENA2 directory> [output directory]');
const archive = new Arch3dFile();
if (!archive.load(readFileSync(join(arena, 'ARCH3D.BSA')))) throw Error('Cannot read ARCH3D');
const classic = archive.getMesh(archive.getRecordIndex(205));
if (classic?.objectId !== 205) throw Error('Cannot find ARCH3D model 205');
const parts = bakeGltf(readGltf(readFileSync(file)));
if (parts.length !== 1 || !parts[0].mesh) throw Error('Expected the Pixal cottage mesh');

const faces = classic.subMeshes.flatMap((sm) =>
  sm.planes.map(({ points }) => {
    const { nx, ny, nz } = points[0],
      length = Math.hypot(nx, ny, nz);
    return {
      archive: sm.textureArchive,
      normal: [nx / length, -ny / length, nz / length],
      points: points.map((p) => [p.x * GLOBAL_SCALE, -p.y * GLOBAL_SCALE, p.z * GLOBAL_SCALE]),
    };
  }),
);
const visual = new Exterior(),
  physical = new Exterior();
buildWalls(visual);
buildRoof(visual, faces, parts[0].mesh);
buildSoffits(visual, faces);
buildOpenings(visual);
for (const f of faces) physical.face(f.points, f.normal);
chimneyColliders(physical);
buildCottageThreshold(physical);
const target = output
  ? resolve(output)
  : fileURLToPath(new URL('../../src/assets/buildings/helbenar/', import.meta.url));
const body = visual.renderFile(),
  collision = physical.collisionFile();
writeFileSync(join(target, 'house205.mesh.gz'), body);
writeFileSync(join(target, 'house205.collision.bin'), collision);
console.log(
  'House 205:',
  visual.positions.length / 3,
  'vertices,',
  visual.groups[0].length / 3,
  'visible triangles,',
  physical.groups[0].length / 3,
  'collision triangles',
);
