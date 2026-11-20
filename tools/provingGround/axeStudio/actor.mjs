import installPose from './basePose.mjs';
import {GRAPH_ROOT,poseSkeleton,skeletonSpaceMatrices as compose} from '/src/formats/morrowind/mwSkin.js';
import {affineMul,affineInverse,affineApply} from '/src/formats/morrowind/mwParticles.js';
import {climbBones,rotationPart,rotFromTo,rotAxisAngle,solveReach} from '/src/combat/climbRig.js';
import {algebra,apply,mul,transpose} from '/src/characters/bodyMotion/bodyKit.js';
const {add,sub,len,norm}=algebra;
const plainTransform=t=>({rotation:Array.from(t.rotation),translation:Array.from(t.translation),scale:t.scale});
const plainAffine=m=>({a:Array.from(m.a),t:Array.from(m.t)});
export async function createActor(rig){
 const sk={nodes:new Map(rig.nodes),byName:new Map(rig.names)};
 const assembly={pieces:rig.pieces,skeleton:sk,fns:{skelMats:compose,poseSkeleton}};
 window.__stockAxeAssembly=assembly;await installPose();
 const bones=climbBones(sk), axe=rig.pieces.find(p=>p.slot==='weapon');
 const parts=new Map(),chains=new Map();
 function part(id,label,ref,mode='rotate'){if(ref!=null)parts.set(id,{id,label,ref,mode});}
 part('axe','Секира',axe.attachRef,'move');
 for(const [s,suffix] of [['R','справа'],['L','слева']]){
  const b=bones[s];
  for(const [id,label,ref,mode] of [['hand','Кисть',b.hand,'move'],['elbow','Локоть',b.fore,'move'],['shoulder','Плечо',b.upper],['collar','Ключица',b.clavicle],['hip','Бедро',b.thigh],['knee','Колено',b.calf,'move'],['foot','Стопа',b.foot,'move']])part(s+id,label+' '+suffix,ref,mode);
  for(const [label,chain] of [['Большой палец',b.thumb],...b.fingers.map((chain,i)=>['Пальцы · цепочка '+(i+1),chain])]){
   chain?.forEach((r,i)=>part('digit'+r,label+' '+suffix+' · '+(i+1),r));
  }
  for(const [end,mid,refs] of [['hand','elbow',[b.upper,b.fore,b.hand]],['foot','knee',[b.thigh,b.calf,b.foot]]]){
   chains.set(s+end,{refs,pole:false});chains.set(s+mid,{refs,pole:true});
  }
 }
 part('pelvis','Таз',bones.pelvis,'move');part('chest','Корпус',bones.spine.at(-1));part('neck','Шея',bones.neck);part('head','Голова',bones.head);
 const cache=new Map();
 function base(values){const key=JSON.stringify(values);if(cache.has(key))return cache.get(key);
  window.editAxe(values);const pose=new Map();window.__mwPoseAssemblyEdit(assembly,pose);
  const mats=compose(sk,pose,GRAPH_ROOT),weapon=affineMul(axe.labFit,mats.get(axe.attachRef));
  const result={pose,weapon};cache.set(key,result);return result;
 }
 function resolve(doc){
  const original=base(doc.base),local=new Map(original.pose);
  for(const [r,t] of Object.entries(doc.joints))local.set(+r,t);
  const mats=compose(sk,local,GRAPH_ROOT);
  let weapon=doc.weapon??original.weapon;
  if(doc.grip){
   const mount=mats.get(axe.attachRef);
   weapon=affineMul(mount,doc.grip.relative);
   if(doc.grip.two)weapon=seat(weapon,mount.t,mats.get(leftMount).t,doc.grip.station);
  }
  return {local,mats,weapon};
 }
 const leftMount=sk.byName.get('weapon bone left');
 const palm=(f,s)=>f.mats.get(s==='R'?axe.attachRef:leftMount).t;
 const along=(weapon,y)=>affineApply(weapon,0,y,0);
 const shaftAxis=w=>[w.a[1],w.a[4],w.a[7]];
 // Working section of this enhanced axe, inside the butt (-32.7) and blade socket (+35.8).
 const bottom=-30,top=32;
 function seat(w,r,l,station){
  const aim=l?rotFromTo(norm(shaftAxis(w)),norm(sub(r,l))):null;
  const a=aim?mul(aim,w.a):w.a;
  return {a,t:sub(r,apply(a,[0,station,0]))};
 }
 function rememberGrip(doc,f,weapon,grip){
  const relative=plainAffine(affineMul(affineInverse(f.mats.get(axe.attachRef)),weapon));
  return {...doc,weapon:plainAffine(weapon),grip:{...grip,relative}};
 }
 function attach(doc,two){
  const f=resolve(doc),r=palm(f,'R'),l=palm(f,'L'),size=len(shaftAxis(f.weapon));
  const span=two?len(sub(r,l))/size:0;
  if(two&&(span<.2||span>top-bottom))throw Error('Расстояние между ладонями выходит за длину древка.');
  const guess=affineApply(affineInverse(f.weapon),...r)[1];
  const station=Math.max(bottom+span,Math.min(top,guess));
  return rememberGrip(doc,f,seat(f.weapon,r,two?l:null,station),{two,station,span,roll:0});
 }
 function adjustGrip(doc,station,roll){
  const f=resolve(doc),g=doc.grip;
  const twist=rotAxisAngle(norm(shaftAxis(f.weapon)),(roll-g.roll)*Math.PI/180);
  const w=seat({a:mul(twist,f.weapon.a)},palm(f,'R'),null,station);
  return rememberGrip(doc,f,w,{...g,station,roll});
 }
 const release=doc=>({...doc,weapon:plainAffine(resolve(doc).weapon),grip:null});
 const point=(frame,id)=>id==='axe'?along(frame.weapon,16):frame.mats.get(parts.get(id).ref).t;
 function edit(doc,id,delta,rotation,carry,center){
  const result={...doc,joints:{...doc.joints}},f=resolve(doc);
  function set(ref,t){result.joints[ref]=plainTransform(t);f.local.set(ref,t);f.mats=compose(sk,f.local,GRAPH_ROOT);}
  function worldRot(ref,desired){const parent=sk.nodes.get(ref).parent,parentRot=rotationPart(f.mats.get(parent).a);set(ref,{...f.local.get(ref),rotation:mul(transpose(parentRot),desired)});}
  function turn(ref,r){worldRot(ref,mul(r,rotationPart(f.mats.get(ref).a)));}
  function moveChain(chain,d,orient=null){
   const [upper,mid,end]=chain.refs,at=r=>f.mats.get(r).t;
   const a=at(upper),b=at(mid),c=at(end),oldRot=rotationPart(f.mats.get(end).a);
   const target=chain.pole?c:add(c,d),pole=sub(chain.pole?add(b,d):b,a);
   const fit=solveReach(a,len(sub(b,a)),len(sub(c,b)),target,pole,.99999);
   turn(upper,rotFromTo(norm(sub(b,a)),norm(sub(fit.mid,a))));
   turn(mid,rotFromTo(norm(sub(at(end),at(mid))),norm(sub(fit.end,at(mid)))));
   worldRot(end,orient?mul(orient,oldRot):oldRot);
  }
  if(id==='axe'){
   const pivot=center??point(f,id),t=rotation?add(pivot,apply(rotation,sub(f.weapon.t,pivot))):add(f.weapon.t,delta);
   result.weapon=plainAffine({a:rotation?mul(rotation,f.weapon.a):f.weapon.a,t});
   if(carry||doc.grip)for(const side of doc.grip&&!doc.grip.two?['R']:['R','L']){
    const chain=chains.get(side+'hand'),w=f.mats.get(chain.refs[2]).t;
    moveChain(chain,rotation?sub(add(pivot,apply(rotation,sub(w,pivot))),w):delta,rotation);
   }
  }else{
   const {ref}=parts.get(id);
   if(!rotation&&doc.grip?.two&&id.endsWith('hand')){
    const s=id[0],fixed=palm(f,s==='R'?'L':'R'),p=palm(f,s),ray=sub(p,fixed),dest=add(ray,delta);
    if(len(dest)<.001)return doc;
    const turnTo=rotFromTo(norm(ray),norm(dest)),w=f.mats.get(ref).t;
    moveChain(chains.get(id),sub(add(fixed,apply(turnTo,sub(w,fixed))),w),turnTo);
   }else if(rotation)turn(ref,rotation);
   else if(chains.has(id))moveChain(chains.get(id),delta);
   else if(id==='pelvis'){const parent=f.mats.get(sk.nodes.get(ref).parent),d=apply(affineInverse(parent).a,delta);set(ref,{...f.local.get(ref),translation:add(f.local.get(ref).translation,d)});}
  }
  return result;
 }
 function signature(frame,id){
  if(id==='axe')return [...frame.weapon.t,...frame.weapon.a];
  const p=parts.get(id),refs=[p.ref];
  if(id.endsWith('hand')){const b=bones[id[0]];refs.push(...b.fingers.flat(),...(b.thumb??[]));}
  return refs.flatMap(r=>{const m=frame.mats.get(r);return [...m.t,...m.a];});
 }
 function gripError(doc,f){
  if(!doc.grip?.two)return 0;
  return len(sub(palm(f,'L'),along(f.weapon,doc.grip.station-doc.grip.span)));
 }
 return {sk,resolve,parts,point,edit,signature,attach,adjustGrip,release,gripError,palm,along,bottom,top};
}
