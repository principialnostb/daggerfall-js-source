import { getPref } from '../systems/uiPrefs.js';
import impClips from '../assets/imp/clips.json' with { type: 'json' };
import { GRAVITY } from '../player/motor.js';
import clips from '../assets/giant-bat/clips.json' with { type: 'json' };
import { trs } from '../world/mat4.js';
import { outOfView } from '../world/horseRig.js';
import { rgbaMips } from '../world/horseModel.js';
import { drawRigSpriteBox } from './characterSprite.js';
import { blockPixels, boxCorners, charPixelRows, drawPixelatedCharacters } from './charPixelLayer.js';

import { markGroundCreature, groundCreaturePose } from './groundArthropods.js';

const batModels = new WeakMap(), impModels = new WeakMap(), scorpionModels = new WeakMap();
const scorpionModel = new URL('../assets/scorpion/scorpion.glb', import.meta.url);
const scorpionPoses = new URL('../assets/scorpion/poses.bin', import.meta.url);
const impModel = new URL('../assets/imp/imp.glb', import.meta.url);
const impPoses = new URL('../assets/imp/poses.bin', import.meta.url);
const groundModels = {
  5: { label:'Sabertooth Tiger', models:new WeakMap(), model:new URL('../assets/tiger/tiger.glb', import.meta.url),
    poses:new URL('../assets/tiger/poses.bin', import.meta.url), height:.47, maxScale:3.25, floor:.245 },
  6: { label:'Spider', models:new WeakMap(), model:new URL('../assets/spider/spider.glb', import.meta.url),
    poses:new URL('../assets/spider/poses.bin', import.meta.url), height:.47, maxScale:2.9, floor:.190 },
  20: { label:'Scorpion', models:scorpionModels, model:scorpionModel, poses:scorpionPoses, height:.435, maxScale:3.65, floor:.135 },
};
const falls = new WeakMap();
const modelUrl = new URL('../assets/giant-bat/giant-bat.glb', import.meta.url);
const posesUrl = new URL('../assets/giant-bat/poses.bin', import.meta.url);

async function bytes(url) {
  const response = await fetch(url);
  if (!response.ok) throw Error(response.statusText);
  return response.arrayBuffer();
}

// The Blender export uses tightly packed accessors. Joint order is shared with bakeGiantBat.py.
async function load(renderer, imp, ground) {
  const [file, poses] = await Promise.all([bytes(ground?.model ?? (imp ? impModel : modelUrl)), bytes(ground?.poses ?? (imp ? impPoses : posesUrl))]);
  const length = new DataView(file).getUint32(12, true);
  const doc = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 20, length)));
  const start = length + 28;
  const primitive = doc.meshes[0].primitives[0];
  const arrays = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  function attribute(index, size) {
    const a = doc.accessors[index], view = doc.bufferViews[a.bufferView];
    return new arrays[a.componentType](file, start + (view.byteOffset || 0) + (a.byteOffset || 0), a.count * size);
  }
  const a = primitive.attributes;
  const pos = attribute(a.POSITION, 3), normals = attribute(a.NORMAL, 3), uv = attribute(a.TEXCOORD_0, 2);
  const joints = attribute(a.JOINTS_0, 4), weights = attribute(a.WEIGHTS_0, 4);
  const indices = Uint32Array.from(attribute(primitive.indices, 1));
  const stream = new Float32Array(pos.length / 3 * 23);
  const faceJoints = doc.skins[0].joints.map(j => !ground && !imp && /^(Head|Ear|Jaw)/.test(doc.nodes[j].name));
  for (let i = 0; i < pos.length / 3; i++) {
    const at = i * 23;
    stream.set(pos.subarray(i*3,i*3+3), at);
    let skin = 0;
    for (let j=0; j<4; j++) if (faceJoints[joints[i*4+j]]) skin += weights[i*4+j];
    stream[at+3] = 1+.85*skin;
    stream[at+4] = 1+.95*skin;
    stream[at+5] = 1+.7*skin;
    stream.set(normals.subarray(i*3,i*3+3), at+6);
    stream.set(uv.subarray(i*2,i*2+2), at+9);
    for (let j = 0; j < 4; j++) stream[at+14+j] = joints[i*4+j]+1;
    stream.set(weights.subarray(i*4,i*4+4), at+18);
  }
  const image = doc.images[0], view = doc.bufferViews[image.bufferView];
  const bitmap = await createImageBitmap(new Blob([new Uint8Array(file,start+view.byteOffset,view.byteLength)], {type:image.mimeType}));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const rgba = ctx.getImageData(0,0,canvas.width,canvas.height).data;
  if (!imp && !ground) {
    // Preserve the bat's classic palette without quantising its painted detail.
    const ramp = [[35,35,35],[66,54,41],[254,245,185]];
    for (let i=0; i<rgba.length; i+=4) {
      const value = (rgba[i]*.299 + rgba[i+1]*.587 + rgba[i+2]*.114)/255;
      const band = value < .45 ? 0 : 1;
      const mix = band ? (value-.45)/.55 : value/.45;
      for (let c=0; c<3; c++) {
        const classic = ramp[band][c] + (ramp[band+1][c]-ramp[band][c])*mix;
        rgba[i+c] = rgba[i+c]*.32 + classic*.68;
      }
    }
  }
  const tex = renderer.createCharacterTexture(rgbaMips(canvas.width,canvas.height,rgba));
  const shape = {pairs:1,width:3*(1+doc.skins[0].joints.length),height:1};
  const base = renderer.createSkinnedCharacterMesh(stream,{...shape,floats:23,indices});
  base.ranges = [{first:0,count:indices.length,tex,twoSidedLight:imp ? .55 : 0}];
  renderer.releaseCharacterSkin(base);
  const data = new Float32Array(poses);
  const stride = shape.width * 4;
  // Four samples per baked frame give a flying bat over 200 poses per second.
  // Immutable palette textures avoid rewriting a texture the GPU is still drawing.
  const flightSamples = new Map();
  function flightPose(frame) {
    const key = Math.round(frame * 4);
    let sample = flightSamples.get(key);
    if (!sample) {
      const index = Math.floor(key / 4), alpha = (key % 4) / 4;
      const start = index * stride;
      const palette = data.slice(start,start+stride);
      if (alpha) {
        for (let i=0; i<stride; i++) palette[i] += alpha*(data[start+stride+i]-palette[i]);
      }
      const mesh = {...base, skin: renderer.createSkinPalette(shape)};
      renderer.updateSkinPalette(mesh,palette);
      sample = {mesh,palette};
      flightSamples.set(key,sample);
    }
    return sample;
  }
  // Wing motion in chest space. Retain the active gesture's torso rotation
  // while sampling the same wingbeat clock through the entire gesture.
  const jointNames = doc.skins[0].joints.map(j=>doc.nodes[j].name);
  const chest = (jointNames.indexOf('Chest')+1)*12;
  const hand = (jointNames.indexOf('Hand.L')+1)*12;
  const wings = jointNames.flatMap((name,i)=>/^(Wing|Spar|Fan)\./.test(name) ? [(i+1)*12] : []);
  const [hoverStart,hoverCount] = impClips.Hover;
  const wingCycle = imp ? new Float32Array(hoverCount*wings.length*12) : null;
  if (imp) for (let k=0;k<hoverCount;k++) {
    const base=(hoverStart+k)*stride, c=base+chest;
    for (let w=0;w<wings.length;w++) {
      const b=base+wings[w], out=(k*wings.length+w)*12;
      for (let r=0;r<3;r++) for (let col=0;col<4;col++) {
        for (let j=0;j<3;j++) wingCycle[out+r*4+col] += data[c+j*4+r] *
          (data[b+j*4+col]-(col===3 ? data[c+j*4+3] : 0));
      }
    }
  }
  return (batch, foe, frame, clip, now) => {
    let pose = batch.batPose;
    if (!pose) {
      const previous = lastPose.get(foe);
      pose = batch.batPose = {
        mesh: {...base, skin: renderer.createSkinPalette(shape)},
        current: previous ? previous.current.slice() : new Float32Array(stride),
        motion: batch.batMotion, from: new Float32Array(stride), clip: previous?.clip, since: -Infinity,
        frame: -1,
      };
      lastPose.set(foe, pose);
    }
    if (batch.batMotion) pose.motion = batch.batMotion;
    if (pose.clip !== clip || (clip === 'Hurt' && pose.hitAt !== foe._hfAt)) {
      pose.from.set(pose.current);
      // The fall ends at the exact first impact pose; another fade softens the hit.
      const continuous = pose.clip === 'Fatal' && (clip === 'Fall' || (ground && clip === 'Death')) || pose.clip === 'Fall' && clip === 'Death';
      pose.since = clip !== 'Cast' && pose.clip && !continuous ? now : -Infinity;
      pose.clip = clip;
      pose.hitAt = foe._hfAt;
    }
    const blendMs = clip === 'Hurt' ? 45 : clip === 'Approach' || clip === 'Pursuit' ? 180 : 85;
    const transition = Math.min(1, (now - pose.since) / blendMs);
    const contact = frame === clips.Swoop[0] + 15 && clip === 'Swoop';
    const mix = contact ? 1 : transition * transition * (3 - 2*transition);
    const groundCycle = ground && (clip === 'Idle' || clip === 'Walk');
    if (mix === 1 && (groundCycle || clip === 'Hover' || clip === 'Pursuit' || clip === 'Approach')) {
      const sample = flightPose(frame);
      if (pose.flight !== sample) pose.current.set(sample.palette);
      pose.flight = sample;
      return sample.mesh;
    }
    const gesture = imp && ['Claw','Backhand','CastReady','Cast'].includes(clip);
    const phase = foe.mobile.flightPhase ?? 0;
    if (!pose.flight && frame === pose.frame && mix === pose.mix && (!gesture || pose.phase===phase)) return pose.mesh;
    pose.flight = null;
    const index = Math.floor(frame);
    const alpha = frame - index;
    const left = index * stride;
    const right = alpha ? left + stride : left;
    for (let i=0; i<stride; i++) {
      const target = data[left+i] + alpha*(data[right+i]-data[left+i]);
      pose.current[i] = pose.from[i] + mix*(target-pose.from[i]);
    }
    if (gesture) {
      const sample=phase*(hoverCount-1), k=Math.floor(sample), t=sample-k;
      for (let w=0;w<wings.length;w++) {
        const a=(k*wings.length+w)*12, b=a+wings.length*12;
        for (let r=0;r<3;r++) for (let col=0;col<4;col++) {
          const c=chest+r*4;
          let value=col===3 ? pose.current[c+3] : 0;
          for (let j=0;j<3;j++) {
            const n=j*4+col;
            value+=pose.current[c+j]*(wingCycle[a+n]+t*(wingCycle[b+n]-wingCycle[a+n]));
          }
          pose.current[wings[w]+r*4+col]=value;
        }
      }
      pose.phase=phase;
    }
    // The imp's attack record shows a blue-white spark growing at the hand.
    const charge = clip==='CastReady' ? foe.caster.windup.progress :
      (imp && clip==='Cast' ? Math.max(0,1-(frame-impClips.Cast[0])/7) : 0);
    if (charge>0) {
      if (!pose.spark) {
        pose.spark=renderer.createParticleEffect(4,{depthWrite:false,blend:true});
        pose.sparkVerts=new Float32Array(24*12);
        pose.mesh.effects=[pose.spark];
      }
      const m=pose.current, p=pose.sparkVerts;
      // Fingertips of Hand.L in the exported mesh's bind space.
      for (let tri=0;tri<8;tri++) for (let corner=0;corner<3;corner++) {
        const at=(tri*3+corner)*12, tip=(tri+corner-1)%8;
        for (let r=0;r<3;r++) {
          const j=hand+r*4;
          p[at+r]=m[j]*.268+m[j+1]*.12+m[j+2]*.012+m[j+3];
        }
        const radius=corner===0 ? 0 : (tip%2===0 ? 1 : .24);
        p[at+3]=radius*Math.cos(tip*Math.PI/4);
        p[at+4]=radius*Math.sin(tip*Math.PI/4);
        p[at+7]=corner===0 ? 1 : .25;
        p[at+8]=corner===0 ? 1 : .73;
        p[at+9]=p[at+10]=1;
        p[at+11]=.036*charge;
      }
      renderer.updateParticleEffect(pose.spark,p,24);
    } else if (pose.spark) pose.spark.count=0;
    renderer.updateSkinPalette(pose.mesh,pose.current);
    pose.frame = frame;
    pose.mix = mix;
    return pose.mesh;
  };
}

const lastPose = new WeakMap();

export function releaseFlyingPose(renderer,batch) {
  if (batch?.batPose) {
    if (batch.batPose.spark) renderer.releaseParticleEffect(batch.batPose.spark);
    renderer.releaseCharacterSkin(batch.batPose.mesh);
    batch.batPose = null;
  }
}

export function markFlyingCreature(batch, foe, scale=1) {
  if (batch && groundModels[foe.mobileType]) {
    markGroundCreature(foe, performance.now());
    if (foe.mobileType===5) batch.tiger3d=foe;
    else if (foe.mobileType===6) batch.spider3d=foe;
    else batch.scorpion3d=foe;
    batch.batScale = scale;
    return batch;
  }
  if (!batch || (foe.mobileType !== 3 && foe.mobileType !== 1)) return batch;
  const imp = foe.mobileType === 1;
  if (imp) batch.imp3d = foe; else batch.giantBat = foe;
  batch.batScale = scale;
  if (foe.dead) fallFor(foe,scale,performance.now());
  else falls.delete(foe);
  return batch;
}

function fallFor(foe, scale, now) {
  const existing = falls.get(foe);
  if (existing) return existing;
  const imp = foe.mobileType === 1;
  const previous = lastPose.get(foe)?.motion;
  const floor = foe.corpsePos || foe.corpseMarker?.pos || foe.ai?.feet || [0,0,0];
  const start = previous && now-previous.time < 250 ? previous.pos : foe.ai?.feet || floor;
  // Integrate the body in world space. Only the landing pose determines
  // the height at impact; folding a wing cannot lift a falling body.
  const height = start[1]+(foe.idleH ?? 2.1)/2-floor[1];
  const distance = Math.max(0,height-(imp ? 2.15 : 1.86)*scale*(imp ? impClips : clips).fallSupport.at(-1));
  const reaction = ((imp ? impClips : clips).Fatal[1]-1)/30;
  // Lift fades during the broken stroke. Carry both position and velocity
  // through the pose boundary, then accelerate freely until first contact.
  // The imp loses support with the torso hit; the bat still attempts a stroke.
  const sinkPower = imp ? 2 : 3;
  const sink = Math.min(distance*(imp ? .57 : .48), GRAVITY*reaction*reaction/(sinkPower*(sinkPower-1)));
  const speed = sinkPower*sink/reaction;
  const impactSpeed = Math.sqrt(speed*speed+2*GRAVITY*(distance-sink));
  const seconds = impactSpeed ? 2*(distance-sink)/(impactSpeed+speed) : 0;
  const fall = {start:now,dropAt:now+reaction*1000,pos:Array.from(start),height,
    reaction,sink,sinkPower,speed,impactSpeed,distance,seconds};
  falls.set(foe,fall);
  return fall;
}

function batClip(f, now, batch) {
  if (f.dead) {
    const fall = fallFor(f,batch.batScale ?? 1,now);
    if (now < fall.dropAt) return 'Fatal';
    return now-fall.dropAt < fall.seconds*1000 ? 'Fall' : 'Death';
  }
  if (f.mobileType === 1 && f.mobile.state === 'spell') return 'Cast';
  if (f.mobile.state === 'attack') return f.mobileType === 1 ? (f.mobile.impBackhand ? 'Backhand' : 'Claw') : 'Swoop';
  const hitAge = now * .001 - f._hfAt;
  if ((hitAge >= 0 && hitAge < .5) || f.mobile.state === 'hurt') return 'Hurt';
  if (f.mobileType === 1 && f.caster?.windup) return 'CastReady';
  if (f.ai?.inSight && f.ai._dist <= (f.ai.stopDistance ?? 2.25) + .65) return 'Approach';
  return f.mobile.state === 'move' ? 'Pursuit' : 'Hover';
}

export function batFrame(f, batch, now, clip = batClip(f, now, batch)) {
  const [first, count] = (f.mobileType === 1 ? impClips : clips)[clip === 'CastReady' ? 'Cast' : clip];
  if (clip === 'CastReady') return first+(count-1)*(1-f.caster.windup.progress);
  if (clip !== 'Swoop') batch.batHeld = null;
  if (f.dead) {
    const fall = fallFor(f,batch.batScale ?? 1,now);
    if (clip === 'Fatal') return first+Math.max(0,Math.min(count-1,(now-fall.start)*.03));
    const elapsed = Math.max(0,now-fall.dropAt)*.001;
    if (clip === 'Fall') return first + Math.min(1,elapsed/fall.seconds)*(count-1);
    return first + Math.min(count-1,Math.max(0,elapsed-fall.seconds)*30);
  }
  const m = f.mobile;
  const speed = Math.max(1,m.frameSpeedDivisor || 1);
  if (clip === 'Claw' || clip === 'Backhand' || clip === 'Cast') {
    const anim = m._anims()[m.orientation];
    const sub = Math.min(.999,m._timer*Math.max(4,anim.fps/speed));
    if (clip === 'Cast') return first+(count-1)*Math.min(1,(m.frame+sub)/Math.max(1,m.frameCount(anim.record)));
    // Imp: 0,1,2,-1,3,1. The combat marker leads into frame 3;
    // the repeated frame 1 at the end is recovery, not another wind-up.
    const keys = [0,5,11,18,22,24];
    const i = m._iter >= 6 ? 4 : Math.min(3,m.frame);
    if (i===2 && m._underHold && m._hold===true) return first+keys[i];
    if (i===3 && m._struck && m._hold==='spent') return first+keys[i];
    return first+keys[i]+(keys[i+1]-keys[i])*sub;
  }
  if (clip === 'Swoop') {
    const keys = [0,7,15,20,24], i = Math.min(3,m.frame);
    const sub = Math.min(.999,m._timer*Math.max(4,m._anims()[m.orientation].fps/speed));
    const raw = keys[i] + (keys[i+1]-keys[i])*sub;
    // The classic sub-frame timer wraps even while the combat machine holds a frame.
    if (batch.batHeld?.frame !== i) batch.batHeld = null;
    const holding = i === 1 && m._underHold && m._hold === true;
    const spent = m._struck && m._hold === 'spent';
    if (holding || spent || batch.batHeld) {
      // A held tell stays drawn back. Reserve the extension for the release.
      const sample = holding ? 7 + 2*sub : raw;
      batch.batHeld ??= { frame: i, sample };
      batch.batHeld.sample = Math.max(batch.batHeld.sample,sample);
      return first + batch.batHeld.sample;
    }
    return first+raw;
  }
  if (clip === 'Hurt') {
    const age = now*.001-f._hfAt;
    if (age >= 0) return first + Math.min(count-1,age*30);
    const fps = m._anims()[m.orientation].fps/speed;
    const frames = Math.max(1,m.frameCount(m._anims()[m.orientation].record));
    return first + Math.min(1,(m.frame+Math.min(.999,m._timer*fps))/frames)*(count-1);
  }
  const phase = m.flightPhase ?? 0;
  return first + phase*(count-1);
}

function flightTransform(batch, feet, yaw, now) {
  let motion = batch.batMotion;
  if (!motion || now - motion.time > 200 ||
      Math.hypot(feet[0]-motion.pos[0],feet[1]-motion.pos[1],feet[2]-motion.pos[2]) > 1.5) {
    motion = batch.batMotion = { pos: Array.from(feet), yaw, bank: 0, time: now };
  } else {
    const dt = now - motion.time;
    const advance = -Math.expm1(-dt/24);
    for (let i=0; i<3; i++) motion.pos[i] += (feet[i]-motion.pos[i])*advance;
    const turn = yaw-motion.yaw;
    const angle = Math.atan2(Math.sin(turn),Math.cos(turn));
    motion.yaw += angle * -Math.expm1(-dt/65);
    const bank = Math.max(-18,Math.min(18,angle*65));
    motion.bank += (bank-motion.bank) * -Math.expm1(-dt/95);
    motion.time = now;
  }
  return motion;
}

export function drawFlyingCreatures(renderer,batches) {
  if (getPref('enhancedEnemies') === false) return batches;
  if (!batches.some(b=>b?.giantBat || b?.imp3d || b?.scorpion3d || b?.spider3d || b?.tiger3d)) return batches;
  const draws=[], corners=[], rest=[];
  const now=performance.now();
  for (const b of batches) {
    const f=b?.giantBat || b?.imp3d || b?.scorpion3d || b?.spider3d || b?.tiger3d;
    if (!f || b.castOnly) { rest.push(b); continue; }
    const imp=f.mobileType===1, records=imp ? impClips : clips;
    const ground=groundModels[f.mobileType];
    const models=ground?.models ?? (imp ? impModels : batModels);
    let state=models.get(renderer);
    if (!state || state.retryAt<=now) {
      state={}; models.set(renderer,state);
      load(renderer,imp,ground).then(get=>{state.get=get}).catch(e=>{
        state.retryAt=performance.now()+30000;
        console.warn(ground ? ground.label+' model' : imp ? 'Imp model' : 'Giant Bat model',e);
      });
    }
    if (!state.get) {rest.push(b);continue;}
    const motion = f.dead || ground ? null : flightTransform(b,f.ai.feet,f.ai.yaw,now);
    let p=f.dead ? (f.corpsePos || f.corpseMarker?.pos || f.ai.feet) : motion?.pos ?? f.ai.feet;
    // The full-depth pincers extend toward the viewer beyond the classic flat.
    const s=(ground ? Math.min((f.idleH ?? 2.1)/ground.height, ground.maxScale) : imp ? 2.15 : 1.86)*b.batScale;
    const groundPose = ground ? groundCreaturePose(f,now) : null;
    const clip = groundPose?.clip ?? batClip(f,now,b);
    const frame = groundPose?.frame ?? batFrame(f,b,now,clip);
    const hoverY = (motion?.pos[1] ?? f.ai.feet[1]) + (f.idleH ?? 2.1)/2;
    let y = ground ? p[1]+ground.floor*s : hoverY;
    if (f.dead && !ground) {
      const fall = fallFor(f,b.batScale ?? 1,now);
      const time = frame-records[clip][0];
      const heights = clip === 'Fatal' ? records.fatalSupport : clip === 'Fall' ? records.fallSupport : records.deathSupport;
      const i = Math.floor(time), j = Math.min(i+1,heights.length-1);
      const support = heights[i] + (time-i)*(heights[j]-heights[i]);
      const elapsed = Math.max(0,now-fall.dropAt)*.001;
      y = p[1]+support*s;
      if (clip === 'Fatal' || clip === 'Fall') {
        const t = Math.max(0,now-fall.start)*.001;
        const loss = clip === 'Fatal' ? fall.sink*(t/fall.reaction)**fall.sinkPower :
          fall.sink+fall.speed*elapsed+.5*GRAVITY*elapsed*elapsed;
        y = Math.max(y,p[1]+fall.height-loss);
        const travel = fall.distance ? Math.min(1,loss/fall.distance) : 1;
        p = [fall.pos[0]+(p[0]-fall.pos[0])*travel,p[1],fall.pos[2]+(p[2]-fall.pos[2])*travel];
      } else {
        // A small recoil loses its energy on the first contact with stone.
        const after = elapsed-fall.seconds;
        const rebound = Math.min(.95,fall.impactSpeed*(imp ? .055 : .14));
        y += Math.max(0,after*(rebound-.5*GRAVITY*after));
      }

    }
    const center=[p[0],y,p[2]], radius=(ground ? .86 : .65)*s;
    if (outOfView(center,radius,renderer._view,renderer._proj)) continue;
    const mesh=state.get(b,f,frame,clip,now);
    // Keep the bite clock running through a hit; recoil the body about its centre.
    const age = now*.001-f._hfAt;
    const recoil = clip === 'Swoop' && age>=0 && age<.30 ? Math.sin(Math.PI*age/.30)**2 : 0;
    const model = trs(p[0],y,p[2],6*recoil,180+(motion?.yaw ?? f.ai.yaw)*180/Math.PI,4*recoil+(motion?.bank ?? 0),s,s,s);
    if (b.hitFlash || b.conceal || b.dissolve?.[0] || b.glint?.[3] || b.eliteGlow) {
      const fx = {glint:b.glint, elite:b.eliteGlow, time:b.eliteTime, dissolve:b.dissolve};
      const canvas = renderer.gl.canvas;
      drawRigSpriteBox(renderer,canvas,mesh,model,{center,halfW:radius,halfH:radius,hitFlash:b.hitFlash,conceal:b.conceal,fx},
        renderer._proj,renderer._view,renderer._camPos,blockPixels(canvas.clientHeight,charPixelRows('npc')));
      continue;
    }
    draws.push({mesh,model});
    corners.push(...boxCorners({minX:p[0]-radius,maxX:p[0]+radius,minY:y-radius,maxY:y+radius,minZ:p[2]-radius,maxZ:p[2]+radius},(x,y,z)=>[x,y,z]));
  }
  if (draws.length) drawPixelatedCharacters(renderer,draws,charPixelRows('npc'),corners);
  return rest;
}

