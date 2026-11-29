import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spherePlanes } from '../../src/render/bounds.js';
import { EL_LANE } from '../../src/render/enhancedLighting.js';
import { Renderer } from '../../src/render/renderer.js';
import { identity, lookAt, multiply, perspective } from '../../src/world/mat4.js';
import { farTreeRanges, farTreeFrame, farTreeSpan } from '../../src/render/farTreeRanges.js';

function uploaded(centers, scales) {
  const vertices = new Float32Array(20 * centers.length);
  centers.forEach(([x, y, z], i) => vertices.set([x, y, z, -0.5 * scales[i]], 20 * i));
  return vertices;
}

const right = [1,0,0], up = [0,1,0], zero = [0,0,0];
const view = identity();
const projection = perspective(Math.PI / 2, 1, 0.1, 500);
const planes = spherePlanes(multiply(projection, view));
const frame = farTreeFrame(right, up, null, null, view, new Float64Array(4));

test('the installed program set grants culling only to the default VS or extensions accepting its bounds', () => {
  const renderer = { _buildProgram() {}, _charSkinProgram() {} };
  const compiled = bbVs => Renderer.prototype._buildWorldSet.call(renderer, { ...EL_LANE, bbVs });
  assert.equal(compiled(undefined).preservesBillboardPosition, true);
  assert.equal(compiled(EL_LANE.bbVs).preservesBillboardPosition, true);
  assert.equal(compiled({ head: '', main: 'gl_Position.x += 0.5;' }).preservesBillboardPosition, false);
});

test('only wholly outside ends are trimmed; original internal holes and short last group survive', () => {
  const xs = [-100,0,-100,0,100], count = 69;
  const make = () => Array.from({length: count}, (_, i) => [xs[i >> 4],0,-10]);
  const pack = () => farTreeRanges(uploaded(make(), Array(count).fill(1)), count);
  const out = [];
  assert.deepEqual(farTreeSpan(pack(), planes, zero, 1, 1, 0, frame, out), [16,64]);
  xs[4] = 0;
  assert.deepEqual(farTreeSpan(pack(), planes, zero, 1, 1, 0, frame, out), [16,69]);
  xs.fill(-100);
  assert.deepEqual(farTreeSpan(pack(), planes, zero, 1, 1, 0, frame, out), [69,69]);
  assert.deepEqual(farTreeSpan(pack(), planes, [100,0,0], 1, 1, 0, frame, out), [0,69]);
  assert.equal(farTreeRanges(new Float32Array(21), 1), null);
  const invalid = uploaded(make(), Array(count).fill(1)); invalid[0] = NaN;
  assert.equal(farTreeRanges(invalid, count), null);
  assert.deepEqual(farTreeSpan(pack(), planes, zero, Infinity, 1, 0, frame, out), [0,69]);
});

test('every rejected quad is wholly outside one actual lateral clip plane for the full shader displacement', () => {
  const count = 517, w = 9, h = 14;
  const origin = [20333,7,-6611];
  const scales = Array.from({length: count}, (_, i) => (i % 11 + 1) / 8);
  const centers = Array.from({length: count}, (_, i) => [
    (i - count / 2) * 2.5 - origin[0], (i % 13) - 18 - origin[1], -55 - (i % 17) - origin[2],
  ]);
  const vertices = uploaded(centers, scales), ranges = farTreeRanges(vertices, count);
  const wind = [92,-54], windfall = [0.25,0.17,0,0,0.8,0.6,0,0];
  const out = [];
  let removed = 0;
  for (const yaw of [-0.55,0,0.49]) {
    const eye = [217,38,-9];
    const camera = lookAt(eye,[eye[0]+Math.sin(yaw),eye[1]-0.15,eye[2]-Math.cos(yaw)],up);
    const pv = multiply(projection,camera);
    const clipPlanes = spherePlanes(pv);
    for (let p = 0; p < 24; p += 4)
      assert.ok(Math.abs(Math.hypot(clipPlanes[p],clipPlanes[p+1],clipPlanes[p+2])-1) < 2e-6);
    const r = [1.3*Math.cos(yaw),0.2,1.3*Math.sin(yaw)], u = [0.23,1.31,-0.07];
    const f = farTreeFrame(r,u,wind,windfall,camera,new Float64Array(4));
    for (const share of [-3,0,0.77,2.4]) {
      const [first,end] = farTreeSpan(ranges,clipPlanes,origin,w,h,share,f,out);
      for (let i = 0; i < count; i++) {
        if (i >= first && i < end) continue;
        removed++;
        const disp = Math.max(share,0) * h * scales[i];
        const wfDot = windfall[4]*r[0] + windfall[5]*r[2];
        const wf = [0.15*windfall[4]+0.85*r[0]*wfDot,0.85*r[1]*wfDot,0.15*windfall[5]+0.85*r[2]*wfDot];
        // Extremes bound all phases and both shaders' sway/shiver terms.
        const winds = [[0,0,0], [0.00195*wind[0],0,0.00195*wind[1]],
          ...[-1,1].map(sign => wf.map(v => sign*v*(windfall[0]+windfall[1])*1.200001))];
        const root = [0,1,2].map(k => Math.fround(vertices[20*i+k]+origin[k]));
        let outsideEverywhere = 15;
        for (const lean of winds) for (const side of [-0.5,0.5]) for (const top of [0,1]) {
          const [x,y,z] = root.map((v,k) => v + r[k]*side*w*scales[i] + u[k]*top*h*scales[i] + lean[k]*top*disp);
          // Independent homogeneous clip-space tests (GPU projection * view).
          const clip = [0,1,2,3].map(k => pv[k]*x + pv[k+4]*y + pv[k+8]*z + pv[k+12]);
          const bits = (clip[0] < -clip[3] ? 1 : 0) | (clip[0] > clip[3] ? 2 : 0)
            | (clip[1] < -clip[3] ? 4 : 0) | (clip[1] > clip[3] ? 8 : 0);
          outsideEverywhere &= bits;
        }
        assert.ok(outsideEverywhere, 'a rejected quad must be completely outside');
      }
    }
  }
  assert.ok(removed > 2000);
});
