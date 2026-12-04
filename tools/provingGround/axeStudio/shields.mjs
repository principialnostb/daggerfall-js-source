import { renderer } from './renderer.mjs';
import { lookAt, ortho, multiply, transformPoint } from '/src/world/mat4.js';
import { rotAxisAngle } from '/src/combat/climbRig.js';
import { algebra, apply, mul } from '/src/characters/bodyMotion/bodyKit.js';
import.meta.glob ??= () => ({});
const { add, sub, scale, dot } = algebra;
const X = [1,0,0], Y = [0,1,0], Z = [0,0,1], axes = [X,Z,Y];
const el = id => document.getElementById(id), stage = el('stage'), canvas = el('model');
const fields = Object.fromEntries(['move','rot'].map(key => [key,[...document.querySelectorAll(`[data-key="${key}"]`)]]));
const zero = () => ({move:[0,0,0],rot:[0,0,0]});
const clone = p => ({move:[...p.move],rot:[...p.rot]});
const limit = (key,value) => Math.max(key==='move'?-45:-180,Math.min(key==='move'?45:180,value));
const msg = text => { el('msg').textContent=text; };
let id, rig, gl, pose=zero(), saved={}, comparing=false, selecting=false, gesture, queued=0;
const drafts=new Map(), history=new Map();
let yaw=Math.PI/2,pitch=.06,half=72,center=[0,0,68],matrix,right,up,eye,units,shieldAffine;
let lastFit;
const cache=new Map();
async function request(action,args={}){
 const response=await fetch('/shield-data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,args})});
 const result=await response.json();
 if(!result.ok)throw Error(result.error);
 return result.value;
}
function camera(){
 const w=stage.clientWidth,h=stage.clientHeight,dpr=Math.min(devicePixelRatio,2);
 const width=Math.round(w*dpr),height=Math.round(h*dpr);
 if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
 eye=[Math.sin(yaw)*Math.cos(pitch),Math.cos(yaw)*Math.cos(pitch),Math.sin(pitch)];
 right=[-Math.cos(yaw),Math.sin(yaw),0];up=[-Math.sin(yaw)*Math.sin(pitch),-Math.cos(yaw)*Math.sin(pitch),Math.cos(pitch)];
 units=2*half/h;matrix=multiply(ortho(half*w/h,half,1,1700),lookAt(add(center,scale(eye,650)),center,Z));
}
function affine(p){
 const rad=Math.PI/180,[x,y,z]=p.rot.map(v=>v*rad);
 const a=mul(rotAxisAngle(Z,z),mul(rotAxisAngle(Y,-y),rotAxisAngle(X,-x)));
 const pivot=rig.pivot,t=add(sub(pivot,apply(a,pivot)),scale([p.move[0],p.move[2],p.move[1]],.6999125109));
 return {a,t};
}
const project=p=>{const q=transformPoint(matrix,...p);return [(q[0]+1)*stage.clientWidth*.5,(1-q[1])*stage.clientHeight*.5];};
function paint(){
 queued=0;if(!gl)return;
 camera();
 const fit=comparing?zero():pose,key=JSON.stringify(fit);
 if(key!==lastFit){lastFit=key;shieldAffine=affine(fit);gl.pose(null,null,new Map(),shieldAffine);}
 gl.draw(matrix);
 const pivot=project(add(shieldAffine.t,apply(shieldAffine.a,rig.pivot)));
 el('grip').style.transform=`translate(${pivot[0]}px,${pivot[1]}px) translate(-50%,-50%)`;
}
const draw=()=>{if(!queued)queued=requestAnimationFrame(paint);};
function controls(){
 const unavailable=selecting||!rig;
 el('shield').disabled=selecting;el('grip').hidden=unavailable||comparing;
 el('save').disabled=unavailable||comparing;
 el('undo').disabled=unavailable||comparing||!history.get(id)?.undo.length;
 el('redo').disabled=unavailable||comparing||!history.get(id)?.redo.length;
 for(const [key,list] of Object.entries(fields))list.forEach((input,i)=>{input.disabled=unavailable||comparing;input.value=+pose[key][i].toFixed(2);});
}
function remember(old){
 if(JSON.stringify(old)===JSON.stringify(pose))return;
 const h=history.get(id);h.undo.push(old);h.redo.length=0;drafts.set(id,clone(pose));controls();
}
async function select(next){
 if(selecting)return;
 selecting=true;controls();msg('Загрузка выбранного щита…');
 try{
  const response=cache.get(next)??await request('mesh',{id:next});
  if(cache.size>=4&&!cache.has(next))cache.delete(cache.keys().next().value);
  cache.set(next,response);
  gl?.dispose();gl=null;gl=await renderer(canvas,response.rig);rig=response.rig;lastFit=null;
  id=next;pose=clone(drafts.get(id)??saved[id]??response.pose);comparing=false;
  el('compare').textContent='Сравнить с исходной';el('compare').setAttribute('aria-pressed','false');
  if(!history.has(id))history.set(id,{undo:[],redo:[]});
  el('ready').textContent=response.mount.model??response.mount.slot;stage.dataset.ready='true';msg('');
 }catch(error){msg(error.message);if(id)el('shield').value=id;}
 finally{selecting=false;controls();draw();}
}
el('shield').onchange=()=>select(el('shield').value);
el('save').onclick=async()=>{
 const target=id;
 try{
  const response=await request('save',{id:target,...clone(pose)});
  saved[target]=response;
  const option=[...el('shield').options].find(row=>row.value===target);if(option&&!option.text.endsWith(' ✓'))option.text+=' ✓';
  msg('Посадка сохранена');
 }catch(error){msg(error.message);}
};
function travel(from,to){
 const h=history.get(id);
 if(comparing||!h?.[from].length)return;
 h[to].push(clone(pose));pose=h[from].pop();drafts.set(id,clone(pose));controls();draw();
}
el('undo').onclick=()=>travel('undo','redo');el('redo').onclick=()=>travel('redo','undo');
el('resetPose').onclick=()=>{if(!rig||comparing)return;const old=pose;pose=zero();remember(old);draw();};
el('compare').onclick=()=>{
 if(!rig||selecting)return;comparing=!comparing;
 el('compare').setAttribute('aria-pressed',String(comparing));el('compare').textContent=comparing?'Вернуть мою посадку':'Сравнить с исходной';
 controls();draw();
};
for(const [key,list] of Object.entries(fields))list.forEach((input,i)=>{input.onchange=()=>{
 const old=clone(pose);pose[key][i]=limit(key,Number(input.value)||0);remember(old);controls();draw();
};});
el('resetView').onclick=()=>{yaw=Math.PI/2;pitch=.06;half=72;center=[0,0,68];draw();};
el('view').onchange=e=>{if(e.target.value!==''){yaw=+e.target.value;pitch=.06;draw();}e.target.value='';};
const screenDelta=(x,y)=>add(scale(right,units*x),scale(up,-units*y));
function hit(e){
 const box=stage.getBoundingClientRect(),x=e.clientX-box.left,y=e.clientY-box.top;
 return rig.pieces.filter(p=>p.slot==='weapon').some(p=>{
  const points=[];
  for(let i=0;i<p.source.length;i+=3)points.push(project(add(shieldAffine.t,apply(shieldAffine.a,p.source.slice(i,i+3)))));
  for(let i=0;i<p.indices.length;i+=3){
   const [a,b,c]=p.indices.slice(i,i+3).map(k=>points[k]),den=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);
   if(Math.abs(den)<1e-6)continue;
   const u=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(y-c[1]))/den,v=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(y-c[1]))/den;
   if(u>=0&&v>=0&&u+v<=1)return true;
  }
  return false;
 });
}
stage.oncontextmenu=e=>e.preventDefault();
stage.onwheel=e=>{e.preventDefault();if(gesture||!rig)return;camera();const r=stage.getBoundingClientRect(),a=screenDelta(e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2),old=half;
 half=Math.max(6,Math.min(230,half*Math.exp(e.deltaY*.0012)));center=add(center,scale(a,1-half/old));draw();};
stage.onpointerdown=e=>{
 if(!rig||selecting||gesture)return;camera();
 const type=e.shiftKey||e.button===1?'pan':e.button===2||comparing||!(e.target.id==='grip'||e.ctrlKey||hit(e))?'orbit':'pose';
 gesture={type,id:e.pointerId,x:e.clientX,y:e.clientY,yaw,pitch,center:[...center],pose:clone(pose)};
 stage.setPointerCapture(e.pointerId);
};
stage.onpointermove=e=>{
 if(gesture?.id!==e.pointerId)return;
 const g=gesture,dx=e.clientX-g.x,dy=e.clientY-g.y;
 if(g.type==='orbit'){yaw=g.yaw+dx*.0075;pitch=Math.max(-1.52,Math.min(1.52,g.pitch+dy*.0075));}
 else if(g.type==='pan')center=sub(g.center,screenDelta(dx,dy));
 else{
  const key=el('mode').value,axis=e.altKey?'depth':el('axis').value,v=axes[axis];pose=clone(g.pose);
  if(key==='move'){
   let d=screenDelta(dx,dy);
   if(axis==='depth')d=scale(eye,-dy*units);
   if(v){const x=dot(v,right),y=-dot(v,up),length=x*x+y*y;d=scale(v,length>.04?(dx*x+dy*y)*units/length:-dy*units);}
   for(const [i,n] of [d[0],d[2],d[1]].entries())pose.move[i]=limit(key,g.pose.move[i]+n/.6999125109);
  }else{
   const d=v?scale(v,(dx-dy)*.5):axis==='depth'?scale(eye,(dx-dy)*.5):add(scale(up,dx*.5),scale(right,dy*.5));
   for(const [i,n] of [-d[0],-d[1],d[2]].entries())pose.rot[i]=limit(key,g.pose.rot[i]+n);
  }
  controls();
 }
 draw();
};
stage.onpointerup=e=>{if(gesture?.id!==e.pointerId)return;if(gesture.type==='pose')remember(gesture.pose);gesture=null;};
stage.onpointercancel=e=>{if(gesture?.id!==e.pointerId)return;if(gesture.type==='pose')pose=gesture.pose;gesture=null;controls();draw();};
document.onkeydown=e=>{if(e.ctrlKey&&e.code==='KeyZ'&&e.target.tagName!=='INPUT'){e.preventDefault();e.shiftKey?travel('redo','undo'):travel('undo','redo');}};
new ResizeObserver(draw).observe(stage);
async function start(){
 for(let attempt=0;;attempt++){
  try{const response=await request('catalog');saved=response.saved;
   const groups=new Map();
   for(const item of response.catalog){
    if(!groups.has(item.group)){const group=document.createElement('optgroup');group.label=item.group;groups.set(item.group,group);el('shield').append(group);}
    groups.get(item.group).append(new Option(item.label+(saved[item.id]?' ✓':''),item.id));
   }
   el('shield').value='skyrim-steel';await select(el('shield').value);break;
  }catch(error){if(attempt>=100)throw error;await new Promise(r=>setTimeout(r,1500));}
 }
}
start().catch(error=>msg(error.message));
