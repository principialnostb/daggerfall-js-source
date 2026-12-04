import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { Collider } from '../../src/player/collider.js';
import { EXIT_DOOR_OFFSET } from '../../src/player/enterExit.js';
import { modelFootRects } from '../../src/scenes/homeYards.js';
import { trs } from '../../src/world/mat4.js';
import { customModelFor, hasCustomModel } from '../../src/world/customModels.js';
import { helbenarHouseExterior, helbenarStoreExterior } from '../../src/world/tamriel/helbenarStore.js';

test('all six eaves of 156 have a single exposed joint between fascia and shake ends', async t => {
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const { modelId } = await helbenarHouseExterior();
  const { indices, positions, uvs, subMeshes } = customModelFor(modelId);
  const span = subMeshes[0].primitiveCount * 3;
  for (const [axis, plane, from, to] of [
    [0, 3.6, -5.2, 5.2], [2, -5.2, -.4, 3.6], [0, -.4, -5.2, 1.2],
    [2, 1.2, -3.6, -.4], [0, -3.6, 1.2, 5.2], [2, 5.2, -3.6, 3.6],
  ]) {
    let fasciaTop = -Infinity, shakeBottom = Infinity;
    for (let i = 0; i < span; i += 3) {
      const tri = [indices[i], indices[i+1], indices[i+2]];
      if (!tri.every(k => Math.abs(positions[3*k+axis]-plane) < 1e-5)) continue;
      const along = tri.reduce((v,k) => v+positions[3*k+2-axis]/3, 0);
      if (along < from+.5 || along > to-.5) continue;
      const first = tri[0], chart = Math.floor(uvs[2*first]*4)+4*Math.floor((1-uvs[2*first+1])*3);
      const heights = tri.map(k => positions[3*k+1]);
      if (chart === 8) fasciaTop = Math.max(fasciaTop, ...heights);
      if (chart === 9) shakeBottom = Math.min(shakeBottom, ...heights);
    }
    assert.ok(Math.abs(fasciaTop-shakeBottom) < 1e-5, `eave ${axis}=${plane}: wood ends at ${fasciaTop}, shakes start at ${shakeBottom}`);
  }
});

test('house 156 occupies the ARCH3D 156 lot, roof and door in native metres', async t => {
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const { modelId, collision } = await helbenarHouseExterior();
  const model = customModelFor(modelId);
  assert.deepEqual(model.subMeshes.map(s => [s.textureArchive,s.textureRecord]), [[8245,0],[8156,1]]);
  const door = new Collider(() => 0);
  door.addMesh('visible', model.positions, model.indices, trs(0,0,0,0,0,0));
  const body = new Collider(() => 0);
  body.addMesh('solid', collision.positions, collision.indices, trs(0,0,0,0,0,0));
  for (const z of [-1,-.25]) {
    const eye = [-1,1.3,z];
    assert.ok(Math.abs(door.raycast(eye,[1,0,0],4) - 1) < .12);
    assert.ok(Math.abs(body.raycast(eye,[1,0,0],4) - 1) < .2);
  }
  // The six ground walls follow the L in ARCH3D 156. The open part of the L
  // at the street door and the yard outside the walls must stay walkable.
  for (const [eye,direction,distance] of [
    [[-6,1,3],[1,0,0],2.8], [[-6,1,-2],[1,0,0],6],
    [[-2,1,-1],[0,0,1],2.6], [[6,1,0],[-1,0,0],2.8],
    [[2,1,8],[0,0,-1],3.2], [[2,1,-8],[0,0,1],3.2],
  ]) {
    assert.ok(Math.abs(body.raycast(eye,direction,12)-distance)<.001, 'wall position');
    assert.ok(Math.abs(door.raycast(eye,direction,12)-distance)<.14, 'visible wall position');
  }
  const mins=[Infinity,Infinity,Infinity], maxes=mins.map(v=>-v);
  for(let i=0;i<model.positions.length;i++){
    const axis=i%3, value=model.positions[i];
    mins[axis]=Math.min(mins[axis],value);
    maxes[axis]=Math.max(maxes[axis],value);
  }
  for(const [axis,[lo,hi]] of [[-3.6,3.6],[0,5.225],[-5.2,5.2]].entries()) {
    assert.ok(Math.abs(maxes[axis]-hi)<.01 && Math.abs(mins[axis]-lo)<.01, 'native exterior bounds');
  }
  // Main ridge, transverse ridge, two hips and the long front and rear pitches.
  for(const [x,z,height] of [
    [1.6,-2.8,5.225],[1.6,0,5.225],[1.6,2.8,5.225],[-1.2,3.2,5.225],
    [-2.6,3.2,4.225],[1.6,-4.2,4.225],[.6,0,4.225],[2.6,0,4.225],
  ]) {
    assert.ok(Math.abs(8-body.raycast([x,8,z],[0,-1,0],8)-height)<.002,'ARCH3D roof collision');
    assert.ok(Math.abs(8-door.raycast([x,8,z],[0,-1,0],8)-height)<.09,'roof finish follows ARCH3D');
  }
  for(const z of [-1.25,0]) for(const y of [0,2.25]) {
    let found=false;
    for(let i=0;i<model.positions.length;i+=3) {
      if(Math.abs(model.positions[i]-.024)<.001 && Math.abs(model.positions[i+1]-y)<.001 &&
         Math.abs(model.positions[i+2]-z)<.001) {found=true;break;}
    }
    assert.ok(found,'full native door leaf, centred on the RMB entrance');
  }
  // The original street window sits about 1.8 m to the right of the door
  // centre. Its projecting sill must be there even on the wider native wall.
  assert.ok(door.raycast([-1,1.30,-2.42],[1,0,0],2)<.88,'street window sill');
  assert.ok(door.raycast([-1,1.30,-3.48],[1,0,0],2)>.93,'plaster beyond the window');
  // Each native opening has solid glass 87 mm inside its reveal. A painted
  // wall, an unsealed hole, or the omitted pair on the rear gives another hit.
  for (const [x,dx,z] of [[-1,1,-2.4],[4.2,-1,-.8],[4.2,-1,.8]]) {
    for (const h of [1.58,2.01]) {
      assert.ok(Math.abs(door.raycast([x,h,z],[dx,0,0],3)-1.087)<.003,'recessed leaded glass');
    }
    assert.ok(door.raycast([x,1.32,z],[dx,0,0],3)<.88,'stone sill projects from the wall');
  }
  assert.ok(Math.abs(door.raycast([-1,1.97,.70],[1,0,0],2)-1)<.05,'clear plaster at the former lantern');
  assert.ok(Math.abs(door.raycast([-1.8,1.74,.65],[0,0,1],2)-.95)<.05,'clear wall in the return');
  assert.equal(body.sphereOverlaps([-EXIT_DOOR_OFFSET,.35,-.625],.35),false);
});

test('the Helbenar exterior installs its body and art together and keeps the yard and entrance usable', async t => {
  let missing = true;
  t.mock.method(globalThis, 'fetch', async url => {
    if (missing && url.pathname.endsWith('.collision.bin')) return new Response(null, { status: 404 });
    return new Response(await readFile(url));
  });
  await assert.rejects(helbenarStoreExterior(), /404/);
  assert.equal(hasCustomModel(9120245), false);
  missing = false;
  const pending = helbenarStoreExterior();
  assert.equal(helbenarStoreExterior(), pending);
  const { modelId, collision } = await pending;
  assert.equal(hasCustomModel(modelId), true);

  const world = new Collider(() => 0);
  world.addMesh('store', collision.positions, collision.indices, trs(0, 0, 0, 0, 0, 0));
  const near = (a, b) => assert.ok(Math.abs(a-b) < .02, `${a} vs ${b}`);
  // ARCH3D 245 street wall z=-7, yard wall z=9, side walls x=-6.6 and +6.2.
  near(world.raycast([2, 1.8, -11], [0, 0, 1], 20), 4);
  near(world.raycast([-10, 1.8, 0], [1, 0, 0], 20), 3.4);
  near(world.raycast([10, 1.8, 0], [-1, 0, 0], 20), 3.8);
  near(world.raycast([0, 1.8, 12], [0, 0, -1], 20), 3);
  const walk = x => {
    const feet = [x, 0, -11];
    for (let i = 0; i < 80; i++) world.move(feet, 0, -.02, .10, 1.8, true, false, false, true);
    return feet;
  };
  assert.ok(walk(-5.72)[2] < -8.85, 'the porch post catches the capsule');
  near(walk(-4.0)[2], -7.35); // between the posts, up to the facade
  near(walk(.775)[2], -7.35); // approach the shop door from the street
  near(world.raycast([.775, 1, -7.12], [0, -1, 0], 2), .95); // five-centimetre tread
  assert.equal(world.sphereOverlaps([.775, .35, -7 - EXIT_DOOR_OFFSET], .35), false);
  const rects = modelFootRects(collision.positions, collision.indices);
  const occupied = (x, z) => rects.some(([x0,z0,x1,z1]) => x >= x0 && x <= x1 && z >= z0 && z <= z1);
  assert.ok(occupied(0, -1));
  assert.equal(occupied(0, 8.9), true, 'the shop reaches the original yard boundary');
  assert.equal(occupied(0, 9.2), false, 'the yard beyond the rear wall is walkable');

  // The actual painted quad must match the ARCH3D leaf, independently of
  // the padded activation box. The plinth stands 4.7 cm proud of the wall.
  const { positions, normals } = customModelFor(modelId);
  for (const x of [.15, 1.4]) for (const y of [.05, 2.3]) {
    let found = false;
    for (let i = 0; i < positions.length; i += 3) {
      if (Math.abs(positions[i] - x) < .001 && Math.abs(positions[i+1] - y) < .001 &&
          Math.abs(positions[i+2] + 7.0654) < .001 && normals[i+2] < -.999) found = true;
    }
    assert.ok(found, `missing visible door corner at ${x},${y}`);
  }
});

test('both gables of 245 close the shingle ends against the soffit across the whole pitch', async t => {
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const { modelId } = await helbenarStoreExterior();
  const { indices, positions, normals, uvs, subMeshes } = customModelFor(modelId);
  for (const z of [-7+3*16/680, -7+657*16/680]) {
    const soffit = [], rake = [];
    for (let i = 0; i < subMeshes[0].primitiveCount*3; i += 3) {
      const tri = indices.subarray(i, i+3), a = tri[0];
      const slot = Math.floor(uvs[2*a]*4) + 4*Math.floor((1-uvs[2*a+1])*3);
      const deck = slot === 8 && normals[3*a+1] < -.5;
      const end = slot === 3 && Math.abs(normals[3*a+2]) > .999;
      if (!deck && !end) continue;
      for (let j = 0; j < 3; j++) {
        const from = 3*tri[j], to = 3*tri[(j+1)%3];
        if (Math.abs(positions[from+2]-z) > 1e-5 || Math.abs(positions[to+2]-z) > 1e-5) continue;
        if (Math.min(positions[from+1], positions[to+1]) < 9) continue;
        (deck ? soffit : rake).push([positions[from], positions[from+1], positions[to], positions[to+1]]);
      }
    }
    const lowerEdge = (segments, x) => Math.min(...segments
      .filter(([a,,b]) => x > Math.min(a,b) && x < Math.max(a,b))
      .map(([a,h,b,k]) => h + (k-h)*(x-a)/(b-a)));
    for (const x of [-5.7,-4.5,-3,-1.5,1.5,3,4.5,5.7]) {
      const deckY = lowerEdge(soffit,x), rakeY = lowerEdge(rake,x);
      assert.ok(Math.abs(deckY-rakeY) < 1e-5, `at ${x},${z} soffit ends at ${deckY}, rake at ${rakeY}`);
    }
  }
});

test('the masonry uses the same atlas coordinate on both faces of each corner', async t => {
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const { modelId } = await helbenarStoreExterior();
  const { positions, normals, uvs } = customModelFor(modelId);
  // Physical corners (metres) at the plinth and the three wall bands.
  // Hard normals meet at one UV, without pulling the studio backdrop into the masonry.
  for (const [left, right, near, far, y] of [
    [-6.65766, 6.25766, -7.04673, 9.07059, 0], [-6.6, 6.2, -7, 9, 3.14231],
    [-5.79279, 5.45045, -6.52941, 8.31765, 6.32992], [-5.36997, 5.16216, -6.15294, 7.91765, 9.13428],
  ]) {
    for (const x of [left, right]) for (const z of [near, far]) {
      const xyz = [x, y, z];
      const across = new Set(), along = new Set();
      for (let i = 0; i < positions.length / 3; i++) {
        if (!xyz.every((v, axis) => Math.abs(positions[3*i+axis] - v) < 1e-5)) continue;
        const uv = `${uvs[2*i]},${uvs[2*i+1]}`;
        if (Math.abs(normals[3*i]) > .9999) across.add(uv);
        if (Math.abs(normals[3*i+2]) > .9999) along.add(uv);
      }
      assert.ok([...across].some(uv => along.has(uv)), `split masonry UV at ${x},${y},${z}`);
    }
  }
});

test('all four façades keep the traced window proportions on the registered lot', async t => {
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const { modelId } = await helbenarStoreExterior();
  const { positions, normals, uvs, indices, subMeshes } = customModelFor(modelId);
  const panes = new Map();
  function isGlassVertex(i) {
    // Both glass samples occupy the upper half of the back detail slot.
    const u = (uvs[2*i] * 4096 - 3072 - 4) * 1024 / 1016;
    const v = ((1-uvs[2*i+1]) * 3072 - 2048 - 4) * 1024 / 1016;
    return v >= 15.9 && v <= 480.1 && ((u >= 15.9 && u <= 480.1) || (u >= 543.9 && u <= 1008.1));
  }
  // The writer triangulates each opaque polygon as a fan with its own vertices.
  for (let k = 0; k < subMeshes[0].primitiveCount * 3; k += 3) {
    const [a, b, c] = indices.subarray(k, k+3);
    if (![a,b,c].every(isGlassVertex)) continue;
    if (!panes.has(a)) panes.set(a, new Set());
    for (const i of [a,b,c]) panes.get(a).add(i);
  }
  const counts = { front:0, back:0, left:0, right:0 };
  for (const [a, verts] of panes) {
    const sideWall = Math.abs(normals[3*a]) > .99;
    const side = sideWall ? (normals[3*a] > 0 ? 'right' : 'left') : (normals[3*a+2] > 0 ? 'back' : 'front');
    const span = axis => {
      const values = Array.from(verts, i => positions[3*i+axis]);
      return Math.max(...values) - Math.min(...values);
    };
    const width = span(sideWall ? 2 : 0), height = span(1);
    assert.ok(width > .94 && width < 1.20 && height > .93 && height < 1.24, side + ' pane size');
    assert.ok(width / height > .88 && width / height < 1.07, side + ' pane aspect');
    counts[side]++;
  }
  assert.deepEqual(counts, { front:9, back:12, left:9, right:9 });
});

test('the wall behind the porch and the left shutter samples plain plaster', async t => {
  t.mock.method(globalThis, 'fetch', async url => new Response(await readFile(url)));
  const { modelId } = await helbenarStoreExterior();
  const { positions, normals, uvs, indices, subMeshes } = customModelFor(modelId);
  const plaster = i => Math.floor(uvs[2*i] * 4) === 1 && Math.floor((1-uvs[2*i+1]) * 3) === 1;
  for (const [label, x, y, z] of [
    ['former painted sign', -3.87, 1.69, -7],
    ['former painted shutter beside the ivy', -3.02, 4.81, -7 + 20*16/680],
  ]) {
    let hits = 0;
    for (let k = 0; k < subMeshes[0].primitiveCount * 3; k += 3) {
      const a = indices[k], b = indices[k+1], c = indices[k+2];
      if (normals[3*a+2] > -.999 || Math.abs(positions[3*a+2] - z) > .0001) continue;
      const edge = (i, j) => (positions[3*j] - positions[3*i]) * (y - positions[3*i+1])
                           - (positions[3*j+1] - positions[3*i+1]) * (x - positions[3*i]);
      const edges = [edge(a,b), edge(b,c), edge(c,a)];
      if (Math.min(...edges) < -1e-6 && Math.max(...edges) > 1e-6) continue;
      assert.ok([a,b,c].every(plaster), label + ' has painted art on the wall');
      hits++;
    }
    assert.ok(hits > 0, label + ' has no wall surface');
  }
});
