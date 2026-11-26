// Original pelt mesh: the existing cloak solver drives its connected support,
// transfers motion to the fur, and spring-bends the free ends of each tuft.
import { isWolfCloakSlot } from '../../characters/ownModels/wolfCloak.js';
import { rebuildNormals, createCloakPhysics, stepCloakPhysics } from './mwCloakPhysics.js';
import { foldPieceBounds } from './mwFirstPerson.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const finite = (v) => Number.isFinite(v) ? v : 0;
const FIXED = 1 / 120;
const ROOT = 100, HEM = 22;
const mobile = (p) => /Back_Panel|Back_Locks/.test(p.batch?.name ?? p.name ?? '');

export function createWolfPeltMotion(pieces, fitted = null) {
  const layers = pieces.filter((p) => isWolfCloakSlot(p.slot) && p.kind === 'skinned' && p.batch?.positions?.length)
    .map((piece) => ({ piece, base: Float32Array.from(piece.batch.positions), movable: mobile(piece),
      fur: /Locks/.test(piece.batch.name),
      tips: new Float32Array(/Locks/.test(piece.batch.name) ? piece.batch.positions.length / 105 : 0),
      tipVelocity: new Float32Array(/Locks/.test(piece.batch.name) ? piece.batch.positions.length / 105 : 0),
      normals: piece.batch.normals ? Float32Array.from(piece.batch.normals) : null }));
  if (!layers.length) return null;
  const panel = layers.find((l) => /Back_Panel/.test(l.piece.batch.name));
  if (!panel) return null;
  // Parsed NIF data can be shared by several bodies. Each moving coat owns
  // the source streams it writes before skinning.
  for (const layer of layers) {
    const piece = layer.piece;
    piece.batch = { ...piece.batch, positions: layer.base.slice(), normals: layer.normals?.slice() };
  }
  const proxy = { batch: { positions: Float32Array.from(panel.base) }, indices: panel.piece.indices, clothPhysicsFallbackMesh: true };
  proxy.clothPhysics = createCloakPhysics(proxy);
  // Use the existing fabric solver on the connected support only. Solving
  // disconnected fur cards separately would detach them from the hide.
  for (let v = 0; v < proxy.clothPhysics.pinned.length; v++) proxy.clothPhysics.pinned[v] = panel.base[v*3+2] >= ROOT ? 1 : 0;
  for (const layer of layers.filter((l) => l.movable)) {
    const source = fitted?.layers.find(l => l.piece.batch.name === layer.piece.batch.name);
    if (source) {
      layer.links = source.links;
      layer.contactSamples = source.contactSamples;
      continue;
    }
    layer.links = [];
    layer.contactSamples = [];
    for (let i = 0; i < layer.base.length; i += 3) {
      // Sample the connected hide and the outer, middle and inner shafts of
      // each free fur strip. Some of these tips reach far below the hide.
      const vertex = (i / 3) % 35;
      const row = Math.floor(vertex / 5), column = vertex % 5;
      if (layer.base[i + 2] < 104 && (!layer.fur || row === 6 || (row % 2 === 0 && column % 2 === 0))) {
        layer.contactSamples.push(i);
      }
      if (layer === panel) { layer.links[i/3] = [[i,1]]; continue; }
      // A lock follows the hide at its root. All 35 vertices share that attachment.
      if (layer.fur && vertex !== 2) continue;
      const nearest = [];
      for (let j = 0; j < panel.base.length; j += 3) {
        const d = (layer.base[i]-panel.base[j])**2 + (layer.base[i+2]-panel.base[j+2])**2;
        if (nearest.length < 4 || d < nearest[3].d) {
          nearest.push({ j, d }); nearest.sort((a,b) => a.d-b.d); nearest.length = Math.min(4,nearest.length);
        }
      }
      const sum = nearest.reduce((s,n) => s + 1/(n.d+.05),0);
      layer.links[i/3] = nearest.map((n) => [n.j,1/(n.d+.05)/sum]);
    }
  }
  return { layers, nodes: Array.from({ length: 3 }, () => ({ x: 0, y: 0, vx: 0, vy: 0 })),
    proxy, activity: 0, windTime: 0, windEnergy: 0, wavePhase: 0, waveEnergy: 0, waveOffsets: new Float32Array(panel.base.length),
    accumulator: 0, gait: 0, yaw: null, contacts: 0, contactBands: new Float32Array(ROWS*COLS), contactTargets: new Float32Array(ROWS*COLS),
    pieces: layers.map((l) => l.piece) };
}

// Shared cubic displacement by height; roots have exactly zero displacement.
function offset(nodes, z) {
  const h = clamp((ROOT - z) / (ROOT - HEM), 0, 1) * 3;
  const i = Math.min(2, Math.floor(h)), t = h - i, w = t * t * (3 - 2 * t);
  const a = i ? nodes[i - 1] : { x: 0, y: 0 }, b = nodes[i];
  return [a.x + (b.x - a.x) * w, a.y + (b.y - a.y) * w];
}

// Coarse rear contact envelope from live posed body/armour triangles. This is
// a bounded body-contact approximation, not self collision or fur simulation.
function posedSurface(state, layers, pieces, gear = false) {
  const cell = gear ? 1 : 3;
  const sign = gear ? -1 : 1;
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const { piece } of layers) {
    const p = piece.positions;
    for (let i = 0; i < p.length; i += 3) {
      minX = Math.min(minX, p[i]); maxX = Math.max(maxX, p[i]);
      minZ = Math.min(minZ, p[i+2]); maxZ = Math.max(maxZ, p[i+2]);
    }
  }
  const ox = Math.floor(minX/cell), oz = Math.floor(minZ/cell);
  const w = Math.ceil(maxX/cell) - ox + 2, h = Math.ceil(maxZ/cell) - oz + 2;
  const key = gear ? 'gearGrid' : 'bodyGrid';
  if (!state[key] || state[key].length < w*h) state[key] = new Float32Array(w*h);
  const grid = state[key];
  grid.fill(Infinity, 0, w*h);
  for (const piece of pieces) {
    const p = piece.positions, idx = piece.indices;
    if (!p || !idx) continue;
    if (gear) for (let i = 0; i < p.length; i += 3) {
      const x = Math.round(p[i]/cell)-ox, z = Math.round(p[i+2]/cell)-oz;
      if (x >= 0 && x < w && z >= 0 && z < h) grid[z*w+x] = Math.min(grid[z*w+x], -p[i+1]);
    }
    for (let k = 0; k < idx.length; k += 3) {
      const a = idx[k]*3, b = idx[k+1]*3, c = idx[k+2]*3;
      const ax = p[a]/cell-ox, az = p[a+2]/cell-oz;
      const bx = p[b]/cell-ox, bz = p[b+2]/cell-oz, cx = p[c]/cell-ox, cz = p[c+2]/cell-oz;
      const den = (bx-ax)*(cz-az)-(cx-ax)*(bz-az);
      if (Math.abs(den)<1e-6) continue;
      const x0 = Math.max(0, Math.ceil(Math.min(ax,bx,cx))), x1 = Math.min(w-1, Math.floor(Math.max(ax,bx,cx)));
      const z0 = Math.max(0, Math.ceil(Math.min(az,bz,cz))), z1 = Math.min(h-1, Math.floor(Math.max(az,bz,cz)));
      for (let z=z0; z<=z1; z++) for (let x=x0; x<=x1; x++) {
        const u = ((bx-x)*(cz-z)-(cx-x)*(bz-z))/den;
        const v = ((cx-x)*(az-z)-(ax-x)*(cz-z))/den;
        if (u < -1e-5 || v < -1e-5 || u+v > 1.00001) continue;
        const y = sign * (p[a+1]*u + p[b+1]*v + p[c+1]*(1-u-v));
        const at = z*w+x;
        if (y < grid[at]) grid[at] = y;
      }
    }
  }
  return (x,z) => {
    const col = Math.floor(x/cell)-ox, row = Math.floor(z/cell)-oz;
    if (col<0 || row<0 || col+1>=w || row+1>=h) return sign*Infinity;
    const at = row*w + col;
    return sign * Math.min(grid[at], grid[at+1], grid[at+w], grid[at+w+1]);
  };
}

// A local patch shares its correction across hide and fur. One raised heel
// bends the coat around that leg while the opposite side can finish its step.
const COLS = 9, ROWS = 24;
const coatX = x => clamp((x+24)/6, 0, COLS-1);
const coatZ = z => clamp((ROOT-z)/(ROOT-HEM)*(ROWS-1), 0, ROWS-1);
/** Called AFTER poseAssembly, BEFORE upload; only owned wolf layers are changed. */
export function stepWolfPeltMotion(state, arm, dt, motion = {}, underSlots = new Set(), gear = []) {
  if (!state || !arm.pose || !arm.mats || !Number.isFinite(dt) || dt <= 0) return false;
  const gait = clamp(finite(motion.gait), 0, 1);
  const yaw = Number.isFinite(motion.yaw) ? motion.yaw : null;
  let yawRate = 0;
  if (yaw != null && state.yaw != null && dt < .25) {
    yawRate = clamp(Math.atan2(Math.sin(yaw - state.yaw), Math.cos(yaw - state.yaw)) / dt, -3, 3);
  }
  state.yaw = yaw;
  // A tab resume must not replay seconds of forces or create a large start kick.
  if (dt > .25) {
    state.nodes.forEach((n) => { n.x = n.y = n.vx = n.vy = 0; });
    state.accumulator = 0;
    state.gait = gait;
    state.contactBands.fill(0);
    state.activity = 0;
    state.wavePhase = state.waveEnergy = 0;
    state.windEnergy = 0;
    state.waveOffsets.fill(0);
    const cloth = state.proxy.clothPhysics;
    cloth.pos.set(cloth.base); cloth.prev.set(cloth.base);
    state.layers.forEach((l) => { l.tips.fill(0); l.tipVelocity.fill(0); });
  }
  state.accumulator += Math.min(dt, .1);
  const acceleration = clamp((gait - state.gait) / Math.max(dt, FIXED), -3, 3);
  const phase = finite(motion.gaitPhase) * Math.PI * 2;
  const attack = clamp(finite(motion.attack),0,1) * Math.sin(Math.PI*clamp(finite(motion.attackProgress),0,1));
  state.activity = Math.max(gait, Math.abs(yawRate)/3, attack, state.activity*Math.exp(-Math.min(dt,.1)*4));
  while (state.accumulator >= FIXED) {
    if (state.activity > .002) stepCloakPhysics(state.proxy, FIXED, { ...motion, gait, turn: yawRate/3 });
    // Keep crests travelling during the release after a stop. The stride drives
    // strength/cadence, rather than freezing every crest at its last step phase.
    const beat = Number.isFinite(motion.gaitPhase) && gait > .05
      ? Math.atan2(Math.sin(phase-state.wavePhase), Math.cos(phase-state.wavePhase)) : 0;
    state.wavePhase = (state.wavePhase + FIXED*(Math.PI*2*(.85+gait*.65)+beat*gait*4)) % (Math.PI*2);
    state.waveEnergy += (state.activity-state.waveEnergy)*(1-Math.exp(-FIXED*8));
    // Ambient wind has its own clock and persists while the actor stands still.
    // Two slow gust rhythms avoid locking the fur ripple to footsteps.
    state.windTime += FIXED;
    const gust = .65+.18*Math.sin(state.windTime*.73)+.12*Math.sin(state.windTime*1.37);
    state.windEnergy += (gust-state.windEnergy)*(1-Math.exp(-FIXED*2));
    for (const layer of state.layers) for (let lock = 0; lock < layer.tips.length; lock++) {
      const root = lock*105;
      const edge = Math.min(1,Math.abs(layer.base[root])/24);
      const strength = layer.movable ? 1.5+edge*1.0 : 1.25;
      const height = clamp((ROOT-layer.base[root+2])/(ROOT-HEM),0,1);
      // Same travelling field as the hide, with a delayed guard-hair response.
      const wave = state.wavePhase-height*7.5+layer.base[root]*.13-.65;
      const wind = state.windTime*2.8-height*5.5+layer.base[root]*.09-.8;
      const target = state.waveEnergy * strength * Math.sin(wave)
        + state.windEnergy*strength*1.15*Math.sin(wind) + yawRate*.16 + attack*.6;
      // Faster, more flexible guard hairs on the slower, heavier hide.
      layer.tipVelocity[lock] += ((target-layer.tips[lock])*625 - 35*layer.tipVelocity[lock])*FIXED;
      layer.tips[lock] = clamp(layer.tips[lock]+layer.tipVelocity[lock]*FIXED,-2.6,2.6);
    }
    for (let i = 0; i < state.nodes.length; i++) {
      const n = state.nodes[i], weight = (i + 1) / 3;
      const lag = i * .48;
      const swing = /left/i.test(motion.attackGroup ?? '') ? -1 : 1;
      const targetX = weight * (gait * .75 * Math.sin(phase - lag) - yawRate * .65 + swing*attack*1.7);
      const targetY = -weight * (gait * (1.5 + .65 * Math.sin(phase * 2 - lag)) + Math.max(0, acceleration) * .35 + attack*2);
      const omega = 7 - i * .8;
      n.vx += ((targetX - n.x) * omega * omega - 1.85 * omega * n.vx) * FIXED;
      n.vy += ((targetY - n.y) * omega * omega - 1.85 * omega * n.vy) * FIXED;
      n.x = clamp(n.x + n.vx * FIXED, -3.2, 3.2);
      n.y = clamp(n.y + n.vy * FIXED, -4, .15);
    }
    state.accumulator -= FIXED;
  }
  // Two-dimensional travelling bend on the connected support. The same field
  // is interpolated onto every back-fur vertex, so the pelt remains assembled.
  // Crests move outwards from the fitted back, avoiding a forward body shove.
  const rest = state.proxy.clothPhysics.base, wave = state.waveOffsets;
  for (let i = 0; i < rest.length; i += 3) {
    const h = clamp((ROOT-rest[i+2])/(ROOT-HEM),0,1);
    const pin = Math.min(1,h*5), edge = clamp(Math.abs(rest[i])/22,0,1);
    const angle = state.wavePhase-h*7.5+rest[i]*.13;
    const amplitude = state.waveEnergy*(1.3+gait*1.8)*pin*(.5+.5*edge);
    wave[i] = Math.sin(angle-.5)*amplitude*.23;
    wave[i+1] = -(1+Math.sin(angle))*amplitude*.5;
    wave[i+2] = Math.cos(angle)*amplitude*.16;
    // Broad rolls must move the contour at ordinary game-camera distance.
    // A sub-unit displacement is lost once the actor is only ~150px tall.
    const windAngle = state.windTime*2.8-h*5.5+rest[i]*.09;
    const windAmplitude = state.windEnergy*pin*(1.8+1.6*edge);
    wave[i] += Math.sin(windAngle-.4)*windAmplitude*.65;
    wave[i+1] -= (1+Math.sin(windAngle))*windAmplitude;
    wave[i+2] += Math.cos(windAngle)*windAmplitude*.2;
  }
  state.gait = gait;
  const body = arm.pieces.filter(p => underSlots.has(p.slot) && !isWolfCloakSlot(p.slot)
    && !p.hidden && !/^(shield|weapon|tail)/.test(p.slot));
  const hasContact = body.length > 0 || gear.length > 0;
  for (const layer of state.layers) {
    const { piece, base } = layer;
    const p = piece.batch.positions;
    p.set(base);
    if (layer.movable) for (let start = 0; start < p.length; start += layer.fur ? 105 : 3) {
      const i = layer.fur ? start+6 : start;
      let [x, y] = offset(state.nodes, base[i + 2]);
      x *= .65; y *= .6;
      const weight = clamp((ROOT-base[i+2])/18,0,1)*state.activity;
      let lift = 0;
      for (const [j,w] of layer.links[i/3]) {
        x += (state.proxy.clothPhysics.pos[j]-state.proxy.clothPhysics.base[j])*w*weight*.35;
        y += (state.proxy.clothPhysics.pos[j+1]-state.proxy.clothPhysics.base[j+1])*w*weight*.35;
        // The wave is already faded/pinned on the support; do not multiply its
        // energy a second time or the visible ripple disappears at walking pace.
        const supported = clamp((ROOT-base[i+2])/12,0,1);
        x += wave[j]*w*supported;
        y += wave[j+1]*w*supported;
        lift += wave[j+2]*w*supported;
      }
      lift += (x*x + y*y) / (2*(ROOT-HEM));
      const end = start + (layer.fur ? 105 : 3);
      for (let j=start; j<end; j+=3) {
        if (base[j+2]>=ROOT) continue;
        p[j]+=x; p[j+1]+=y; p[j+2]+=lift;
      }
    }
    // Keep each tuft root anchored; bend its free rows. This also animates the
    // shoulder/nape tips without moving their fitted attachment to the armour.
    if (layer.fur) for (let lock=0; lock<layer.tips.length; lock++) {
      const root = lock*105+6;
      const height = clamp((ROOT-base[root+2])/(ROOT-HEM),0,1);
      const wind = state.windTime*2.8-height*5.5+base[root]*.09-.8;
      // Rotate a tuft cross-section as a unit. Vertices on opposite faces of the
      // same hair card can have opposite normals, but must keep their common width.
      const angle = state.windEnergy*.18*Math.sin(wind-.3) + layer.tips[lock]*.09;
      const first = lock*105, last = first+12;
      const x=p[last]-p[first], y=p[last+1]-p[first+1], z=p[last+2]-p[first+2];
      const length = Math.hypot(x,y,z) || 1;
      const nx=x/length, ny=y/length, nz=z/length;
      const c=Math.cos(angle), sn=Math.sin(angle);
      for (let i=first+15; i<first+105; i+=3) {
        const dx=p[i]-p[root], dy=p[i+1]-p[root+1], dz=p[i+2]-p[root+2];
        const axial=(nx*dx+ny*dy+nz*dz)*(1-c);
        p[i]=p[root]+dx*c+(ny*dz-nz*dy)*sn+nx*axial;
        p[i+1]=p[root+1]+dy*c+(nz*dx-nx*dz)*sn+ny*axial;
        p[i+2]=p[root+2]+dz*c+(nx*dy-ny*dx)*sn+nz*axial;
      }
    }
    if (!hasContact && layer.normals) rebuildNormals(p, piece.indices, piece.batch.normals, layer.normals);
    arm.fns.skinBatch(piece.batch, arm.skeleton, arm.pose, arm.mats, piece.positions, hasContact ? null : piece.normals ?? null);
    piece.sourceGen = ((piece.sourceGen | 0) + 1) >>> 0;
  }

  const rear = body.length ? posedSurface(state, state.layers, body) : null;
  const mount = gear.length ? posedSurface(state, state.layers, gear, true) : null;
  const targets = state.contactTargets, held = state.contactBands;
  targets.fill(0);
  state.contacts = 0;
  state.maxContactDemand = 0;
  if (rear) for (const layer of state.layers) {
    if (!layer.movable) continue;
    const p = layer.piece.positions;
    for (const i of layer.contactSamples) {
      const demand = p[i+1] - rear(p[i], p[i+2]) + (layer.base[i+2] < 50 ? 2 : .9);
      if (!(demand > 0)) continue;
      state.contacts++;
      state.maxContactDemand = Math.max(state.maxContactDemand, demand);
      const x = Math.round(coatX(layer.base[i])), z = Math.round(coatZ(layer.base[i+2]));
      const at = z*COLS+x;
      targets[at] = Math.max(targets[at], demand);
    }
  }
  // A hide carries local pressure into its neighbours. Limit the change in depth per
  // unit of hide so a heel can lift a panel without pulling a few fur cards into spikes.
  const along = .39 * (ROOT-HEM)/(ROWS-1), across = .42 * 6;
  for (let z=0; z<ROWS; z++) for (let x=0; x<COLS; x++) {
    const k=z*COLS+x;
    if (x) targets[k] = Math.max(targets[k], targets[k-1]-across);
    if (z) targets[k] = Math.max(targets[k], targets[k-COLS]-along);
  }
  const release = 1-Math.exp(-Math.min(dt,.1)*8);
  for (let z=ROWS-1; z>=0; z--) for (let x=COLS-1; x>=0; x--) {
    const k=z*COLS+x;
    if (x+1<COLS) targets[k]=Math.max(targets[k],targets[k+1]-across);
    if (z+1<ROWS) targets[k]=Math.max(targets[k],targets[k+COLS]-along);
    held[k] += (targets[k]-held[k])*(targets[k]>held[k] ? 1 : release);
  }
  for (const layer of state.layers) {
    const { piece, base, movable } = layer;
    if (!rear && !gear.length) continue;
    const p = piece.positions;
    const rigidTuft = layer.fur && movable;
    const stride = rigidTuft ? 105 : 3;
    for (let start=0; start<p.length; start+=stride) {
      const i = rigidTuft ? start+6 : start;
      // The shoulder mantle wraps onto the front of the chest.
      if (!movable && base[i+1] >= -2) continue;
      const x=coatX(base[i]), z=coatZ(base[i+2]);
      const left=Math.floor(x), low=Math.floor(z), right=Math.min(COLS-1,left+1), high=Math.min(ROWS-1,low+1);
      const u=x-left, v=z-low;
      const near=held[low*COLS+left]*(1-u)+held[low*COLS+right]*u;
      const far=held[high*COLS+left]*(1-u)+held[high*COLS+right]*u;
      const pin = movable ? clamp((106-base[i+2])/15,0,1) : 0;
      const bodyY = rear ? rear(p[i],p[i+2]) : Infinity;
      // Let the panel settle into the space left by lighter clothing. Keep
      // room for the fur pile and taper the pull to zero at the loose hem.
      const reserve = layer.fur ? 4 : 1.2;
      const slack = Number.isFinite(bodyY) ? Math.max(0,bodyY-p[i+1]-reserve) : 0;
      const settle = Math.min(2.4,slack*.35)*pin*(1-z/(ROWS-1));
      const bend = ((1-v)*near+v*far)*pin;
      // The hide swings about its supported upper back. Lift the hem along the arc
      // as it swings out, keeping the lower coat from growing longer at each stride.
      const length = Math.max(12, ROOT-base[i+2]);
      const lift = bend*bend/(Math.hypot(length,bend)+length);
      let shift = settle - bend;
      if (rigidTuft && rear) {
        // Move a contacting lock with its root. Preserve the card width and
        // the spacing of the shafts even where the boot ends within this tuft.
        for (let j=start; j<start+stride; j+=3) {
          shift = Math.min(shift, rear(p[j],p[j+2]+lift)-.8-p[j+1]);
        }
      }
      for (let j=start; j<start+stride; j+=3) {
        if (movable) p[j+2] += lift;
        const gearY = mount ? mount(p[j],p[j+2]) : -Infinity;
        let y = Math.max(p[j+1]+shift, gearY + (layer.fur ? .35 : .7));
        if (rear && (!rigidTuft || Number.isFinite(gearY)) && (pin>0 || !movable || Number.isFinite(gearY))) {
          const limit = rear(p[j],p[j+2])-.8;
          y = Math.min(y, limit < p[j+1] ? p[j+1]+(limit-p[j+1])*(movable ? pin : 1) : limit);
        }
        p[j+1]=y;
      }
    }
    if (piece.normals) rebuildNormals(p, piece.indices, piece.normals, null);
  }
  foldPieceBounds(state.pieces);
  return true;
}
