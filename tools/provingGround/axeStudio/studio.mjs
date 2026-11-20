import {createActor} from './actor.mjs';
import {renderer} from './renderer.mjs';
import {lookAt,ortho,multiply,transformPoint} from '/src/world/mat4.js';
import {algebra,mul,apply as applyRotation} from '/src/characters/bodyMotion/bodyKit.js';
import {rotAxisAngle} from '/src/combat/climbRig.js';
// The studio loads its owned, already-resolved wardrobe from /rig. Game modules also register optional Vite catalogs on import.
import.meta.glob ??= ()=>({});
const {add,sub,scale,dot}=algebra, axes={x:[1,0,0],y:[0,1,0],z:[0,0,1]};
const el=id=>document.getElementById(id),stage=el('stage'),canvas=el('model');
const status=s=>el('msg').textContent=s;
const fetchJSON=async url=>{const r=await fetch(url);if(!r.ok)throw Error(await r.text());return r.json();};
async function start(){
 const [rig,state]=await Promise.all([fetchJSON('/rig'),fetchJSON('/state')]);
 const [actor,gl]=await Promise.all([createActor(rig),renderer(canvas,rig)]);
 let doc=state.saved,frame=actor.resolve(doc),id='Rhand',showMarks=true,comparison=false,dirty=false;
 const reference={format:3,base:state.defaults,joints:{},weapon:null};
 const pins=new Map(),undo=[],redo=[],marks=new Map(),axeMarks=new Map();
 for(const [tool,label] of [['shaft','Древко'],['blade','Лезвие'],['R',''],['L','']]){
  const mark=document.createElement(label?'button':'span');mark.className=label?'lever':'socket';
  if(label){mark.dataset.axeTool=tool;mark.textContent=label;}
  axeMarks.set(tool,mark);el('markers').append(mark);
 }
 const shaftStation=g=>g?.two?g.station-g.span*.5:0;
 let yaw=0,pitch=.06,half=72,center=[0,0,65],matrix,right,up,eyeDir,units;
 let queued=0,gesture=null,needsSkin=true,lastInput=null;
 const inv=k=>el(k).checked?-1:1;
 for(const k of ['invX','invY']){el(k).checked=localStorage.getItem(k)==='1';el(k).onchange=()=>localStorage.setItem(k,el(k).checked?'1':'0');}
 function camera(){
  const w=stage.clientWidth,h=stage.clientHeight,dpr=Math.min(devicePixelRatio,2);
  if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);}
  eyeDir=[Math.sin(yaw)*Math.cos(pitch),Math.cos(yaw)*Math.cos(pitch),Math.sin(pitch)];
  right=[-Math.cos(yaw),Math.sin(yaw),0];up=[-Math.sin(yaw)*Math.sin(pitch),-Math.cos(yaw)*Math.sin(pitch),Math.cos(pitch)];
  units=2*half/h;matrix=multiply(ortho(half*w/h,half,1,1700),lookAt(add(center,scale(eyeDir,650)),center,[0,0,1]));
 }
 const project=p=>{const q=transformPoint(matrix,...p);return [(q[0]+1)*stage.clientWidth*.5,(1-q[1])*stage.clientHeight*.5];};
 function paint(){
  if(needsSkin){gl.pose(actor.sk,frame.local,frame.mats,frame.weapon);needsSkin=false;}
  camera();gl.draw(matrix);
  for(const [k,b] of marks){const hidden=!showMarks||(id==='axe'&&k==='axe')||(k.startsWith('digit')&&!pins.has(k)&&k!==id);
   b.hidden=hidden;if(hidden)continue;const [x,y]=project(actor.point(frame,k));b.style.transform='translate('+x.toFixed(2)+'px,'+y.toFixed(2)+'px) translate(-50%,-50%)';}
  for(const [tool,b] of axeMarks){
   b.hidden=id!=='axe'||comparison;if(b.hidden)continue;
   const p=tool==='shaft'?actor.along(frame.weapon,shaftStation(doc.grip)):tool==='blade'?actor.along(frame.weapon,44):actor.palm(frame,tool);
   const [x,y]=project(p);b.style.transform='translate('+x+'px,'+y+'px) translate(-50%,-50%)';
  }
  stage.dataset.frames=String((+stage.dataset.frames||0)+1);
 }
 function tick(){queued=0;if(lastInput&&gesture){const e=lastInput;lastInput=null;updateGesture(e);}paint();}
 function draw(){if(!queued)queued=requestAnimationFrame(tick);}
 function useFrame(f){frame=f;needsSkin=true;draw();}
 function block(f){for(const [k,s] of pins){const t=actor.signature(f,k);if(t.some((n,i)=>Math.abs(n-s[i])>(i%12<3?.09:.004)))return k;}return null;}
 function ui(){
  const p=actor.parts.get(id);
  el('mode').options[0].disabled=p.mode!=='move';el('part').value=id;
  el('carrylabel').hidden=id!=='axe'||!!doc.grip;
  el('pin').textContent=id==='axe'?(pins.has(id)?'Разрешить движение':'Заблокировать в пространстве'):(pins.has(id)?'Открепить':'Закрепить');
  el('pin').setAttribute('aria-pressed',pins.has(id));
  el('locks').textContent=Array.from(pins.keys(),k=>actor.parts.get(k).label).join(' · ');
  el('hint').textContent=el('mode').value==='rotate'?'Тяни для вращения. Выбери X, Y или Z для поворота вокруг одной оси.':/elbow|knee/.test(id)?'Тяни сустав вокруг линии сгиба. Кисть или стопа сохраняет своё положение.':'Тяни в плоскости экрана. Alt + движение вверх приближает выбранную часть к камере.';
  el('undo').disabled=comparison||!undo.length;el('redo').disabled=comparison||!redo.length;el('save').disabled=comparison||!!gesture;
  el('compare').textContent=comparison?'Вернуть мою позу':'Сравнить с исходной';el('pin').disabled=comparison;
  for(const key of ['mode','axis']){el(key).hidden=id==='axe';document.querySelector('label[for='+key+']').hidden=id==='axe';}
  el('chooseAxe').hidden=id==='axe';el('gripTools').hidden=comparison;
  el('holdState').textContent=doc.grip?(doc.grip.two?'Закреплена в обеих ладонях':'Закреплена в правой ладони'):'Секира свободна';
  el('bindBoth').hidden=!!doc.grip?.two;el('bindRight').hidden=doc.grip&&!doc.grip.two;
  el('gripAdjust').hidden=el('unbind').hidden=!doc.grip;
  if(doc.grip){const g=doc.grip;el('shaftSlide').min=-actor.top;el('shaftSlide').max=-actor.bottom-g.span;el('shaftSlide').value=-g.station;el('shaftRoll').value=g.roll;
   el('slideValue').value=(-g.station).toFixed(1);el('rollValue').value=Math.round(g.roll)+'°';}
  if(id==='axe')el('hint').textContent=doc.grip?'Тяни «Древко», чтобы переместить хват. Тяни «Лезвие», чтобы наклонить секиру вокруг правой ладони. Alt меняет глубину.':'Тяни за древко для перемещения или за лезвие для наклона. Кнопка «Вложить в обе ладони» совмещает хват в трёх измерениях.';
  for(const [k,b] of marks){b.setAttribute('aria-pressed',id===k);b.classList.toggle('pinned',pins.has(k));}
 }
 function select(k){id=k;el('mode').value=actor.parts.get(id).mode;ui();draw();}
 for(const [k,p] of actor.parts){
  el('part').add(new Option(p.label,k));const b=document.createElement('button');b.className='dot';b.dataset.key=k;b.title=p.label;b.setAttribute('aria-label',p.label);b.onclick=()=>{if(!gesture&&id!==k)select(k);};marks.set(k,b);el('markers').append(b);
 }
 function record(old){undo.push(old);if(undo.length>150)undo.shift();redo.length=0;dirty=true;ui();}
 function acceptGrip(next){
  const f=actor.resolve(next),locked=block(f);
  if(locked){status('Правку ограничивает закреплённая часть · '+actor.parts.get(locked).label);ui();return false;}
  doc=next;useFrame(f);ui();return true;
 }
 function bind(two){
  if(comparison||gesture)return;
  try{const old=doc;if(!acceptGrip(actor.attach(doc,two)))return;record(old);select('axe');status(two?'Древко уложено в обе ладони.':'Точка вращения теперь в правой ладони.');}
  catch(e){status(e.message);}
 }
 el('chooseAxe').onclick=()=>select('axe');el('bindBoth').onclick=()=>bind(true);el('bindRight').onclick=()=>bind(false);
 el('unbind').onclick=()=>{if(!doc.grip)return;const old=doc;if(acceptGrip(actor.release(doc))){record(old);status('Секира освобождена.');}};
 for(const key of ['shaftSlide','shaftRoll']){
  const input=el(key);let before=null;
  input.oninput=()=>{if(!doc.grip)return;before??=doc;const g=before.grip;
   const next=actor.adjustGrip(before,key==='shaftSlide'?-Number(input.value):g.station,key==='shaftRoll'?Number(input.value):g.roll);
   if(acceptGrip(next)){dirty=true;status('');}};
  input.onchange=()=>{if(before&&before!==doc)record(before);before=null;};
 }
 function history(from,to){if(!from.length||comparison||gesture)return;const next=from.at(-1),f=actor.resolve(next),locked=block(f);if(locked){status('Закреплено · '+actor.parts.get(locked).label);return;}to.push(doc);doc=from.pop();dirty=true;useFrame(f);ui();}
 el('undo').onclick=()=>history(undo,redo);el('redo').onclick=()=>history(redo,undo);
 el('pin').onclick=()=>{if(pins.has(id))pins.delete(id);else pins.set(id,actor.signature(frame,id));ui();};
 el('part').onchange=e=>select(e.target.value);el('mode').onchange=()=>{ui();};
 el('compare').onclick=()=>{comparison=!comparison;useFrame(actor.resolve(comparison?reference:doc));ui();};
 el('dots').onclick=()=>{showMarks=!showMarks;el('dots').setAttribute('aria-pressed',showMarks);draw();};
 el('reset').onclick=()=>{yaw=0;pitch=.06;half=72;center=[0,0,65];draw();};
 el('view').onchange=e=>{if(e.target.value!==''){yaw=+e.target.value;pitch=.06;draw();}e.target.value='';};
 el('save').onclick=async()=>{const current=doc;try{const r=await fetch('/save',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(current)});if(!r.ok)throw Error(await r.text());dirty=doc!==current;status('Сохранено · axe-user-pose-v3.json');}catch(e){status(e.message);}};
 window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue='';}});
 function screenDelta(dx,dy){return add(scale(right,units*dx),scale(up,-units*dy));}
 const prop=rig.pieces.find(p=>p.slot==='weapon');
 function pickAxe(e){
  if(e.target.dataset.axeTool)return e.target.dataset.axeTool;
  if(e.target.dataset.key)return null;
  const box=stage.getBoundingClientRect(),x=e.clientX-box.left,y=e.clientY-box.top;
  const corners=[],src=prop.source;
  for(let i=0;i<src.length;i+=3){
   const p=add(frame.weapon.t,applyRotation(frame.weapon.a,src.slice(i,i+3)));
   corners.push([...project(p),dot(p,eyeDir),src[i+1]]);
  }
  let depth=-Infinity,tool=null;
  for(let i=0;i<prop.indices.length;i+=3){
   const [a,b,c]=prop.indices.slice(i,i+3).map(k=>corners[k]);
   const det=(b[1]-c[1])*(a[0]-c[0])+(c[0]-b[0])*(a[1]-c[1]);if(Math.abs(det)<1e-6)continue;
   const u=((b[1]-c[1])*(x-c[0])+(c[0]-b[0])*(y-c[1]))/det;
   const v=((c[1]-a[1])*(x-c[0])+(a[0]-c[0])*(y-c[1]))/det,w=1-u-v;
   if(Math.min(u,v,w)<0)continue;const z=u*a[2]+v*b[2]+w*c[2];
   if(z>depth){depth=z;tool=u*a[3]+v*b[3]+w*c[3]>35?'blade':'shaft';}
  }
  return tool;
 }
 function pick(e){
  if(e.target.dataset.key)return e.target.dataset.key;
  const rect=stage.getBoundingClientRect(),x=e.clientX-rect.left,y=e.clientY-rect.top;
  let chosen=null,best=17;
  for(const [k,b] of marks){if(k.startsWith('digit')&&b.hidden)continue;const p=project(actor.point(frame,k)),dist=Math.hypot(x-p[0],y-p[1]);if(dist<best){chosen=k;best=dist;}}
  if(chosen)return chosen;
  const segment=(key,a,b)=>{
   const vx=b[0]-a[0],vy=b[1]-a[1],t=Math.max(0,Math.min(1,((x-a[0])*vx+(y-a[1])*vy)/(vx*vx+vy*vy||1)));
   const d=Math.hypot(a[0]+vx*t-x,a[1]+vy*t-y);if(d<best){chosen=key;best=d;}
  };
  const at=k=>project(actor.point(frame,k));
  const shaft=frame.weapon,a=project(shaft.t),b=at('axe'),offset=t=>a.map((v,i)=>v+(b[i]-v)*t);
  best=10;segment('axe',offset(-2.0),offset(2.5));
  for(const s of ['L','R'])for(const [from,to] of [['shoulder','elbow'],['elbow','hand'],['hip','knee'],['knee','foot']])segment(s+from,at(s+from),at(s+to));
  segment('chest',at('chest'),at('pelvis'));segment('head',at('head'),at('neck'));
  return chosen;
 }
 stage.oncontextmenu=e=>e.preventDefault();
 stage.onwheel=e=>{e.preventDefault();if(gesture)return;camera();const r=stage.getBoundingClientRect(),a=screenDelta(e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2),old=half;
  half=Math.max(6,Math.min(230,half*Math.exp(e.deltaY*.0012)));center=add(center,scale(a,1-half/old));draw();};
 stage.onpointerdown=e=>{
  if(gesture)return;camera();
  const tool=e.ctrlKey?null:pickAxe(e);
  const key=tool?'axe':e.ctrlKey?id:pick(e),type=e.shiftKey||e.button===1?'pan':e.button===2||!key?'orbit':'pose';
  if(type==='pose'){if(comparison)return;if(key!==id)select(key);if(pins.has(key)){status('Закреплено · '+actor.parts.get(key).label);return;}}
  gesture={type,tool:tool??'shaft',id:e.pointerId,x:e.clientX,y:e.clientY,yaw,pitch,center:[...center],doc,startFrame:frame,changed:false};
  stage.setPointerCapture(e.pointerId);ui();
 };
 function updateGesture(e){
  const g=gesture,dx=e.clientX-g.x,dy=e.clientY-g.y;
  if(g.type==='orbit'){yaw=g.yaw+dx*.0075*inv('invX');pitch=Math.max(-1.52,Math.min(1.52,g.pitch+dy*.0075*inv('invY')));return;}
  if(g.type==='pan'){center=sub(g.center,screenDelta(dx,dy));return;}
  if(Math.hypot(dx,dy)<.3){doc=g.doc;g.changed=false;useFrame(actor.resolve(doc));return;}
  const axis=e.altKey?'depth':el('axis').value,v=axes[axis],d=screenDelta(dx,dy);let translation=d,rotation=null;
  const pivot=id==='axe'?actor.along(g.startFrame.weapon,g.doc.grip?.station??shaftStation(null)):null;
  if(id==='axe'&&g.tool==='blade'){
   const reach=sub(actor.along(g.startFrame.weapon,44),pivot),sx=dot(reach,right),sy=dot(reach,up);
   if(e.altKey){
    const horizontal=algebra.norm(add(scale(right,sx),scale(up,sy))),hinge=algebra.cross(horizontal,eyeDir);
    rotation=rotAxisAngle(algebra.len(hinge)>.1?hinge:right,-dy*.01);
   }else if(Math.hypot(sx,sy)>units*5){
    const rect=stage.getBoundingClientRect(),origin=project(pivot);
    const x=g.x-rect.left-origin[0],y=origin[1]-(g.y-rect.top),tx=x+dx,ty=y-dy;
    rotation=rotAxisAngle(eyeDir,Math.atan2(x*ty-y*tx,x*tx+y*ty));
   }else{rotation=rotAxisAngle(algebra.norm(algebra.cross(reach,d)),Math.atan2(algebra.len(d),algebra.len(reach)));}
  }else if(id==='axe'){
   if(e.altKey)translation=scale(eyeDir,-dy*units);
  }else if(el('mode').value==='rotate'){
   if(v||axis==='depth')rotation=rotAxisAngle(v??eyeDir,(dx-dy)*.009);
   else rotation=mul(rotAxisAngle(up,dx*.009),rotAxisAngle(right,dy*.009));
  }else if(axis==='depth')translation=scale(eyeDir,-dy*units);
  else if(v){const sx=dot(v,right),sy=-dot(v,up),length=sx*sx+sy*sy;
   translation=scale(v,length>.04?(dx*sx+dy*sy)*units/length:-dy*units);}
  const next=actor.edit(g.doc,id,translation,rotation,el('carry').checked,pivot),f=actor.resolve(next),locked=block(f);
  if(locked){status('Движение ограничивает закреплённая часть · '+actor.parts.get(locked).label);return;}
  if(actor.gripError(next,f)>.12){status('Предел закреплённого хвата. Подвинь секиру ближе к корпусу или освободи её.');return;}
  if(id==='axe'&&(el('carry').checked||doc.grip)){
   for(const hand of doc.grip&&!doc.grip.two?['Rhand']:['Rhand','Lhand']){
    const w=actor.point(g.startFrame,hand),expected=rotation?add(pivot,applyRotation(rotation,sub(w,pivot))):add(w,translation);
    if(Math.hypot(...sub(expected,actor.point(f,hand)))>.14){status('Секира достигла предела досягаемости руки');return;}
   }
  }
  const limited=!rotation&&/hand|foot/.test(id)&&Math.hypot(...sub(add(actor.point(g.startFrame,id),translation),actor.point(f,id)))>.35;
  doc=next;g.changed=true;status(limited?'Достигнут предел длины конечности':'');useFrame(f);
 }
 stage.onpointermove=e=>{if(gesture?.id!==e.pointerId)return;lastInput={clientX:e.clientX,clientY:e.clientY,altKey:e.altKey};draw();};
 function end(e,cancel){if(gesture?.id!==e.pointerId)return;const g=gesture;lastInput=null;
  if(cancel&&g.type==='pose'){doc=g.doc;useFrame(actor.resolve(doc));}else if(!cancel){updateGesture(e);if(g.type==='pose'&&g.changed)record(g.doc);}
  gesture=null;ui();draw();
 }
 stage.onpointerup=e=>end(e,false);stage.onpointercancel=e=>end(e,true);
 document.onkeydown=e=>{if(e.ctrlKey&&e.code==='KeyZ'){e.preventDefault();if(e.shiftKey)history(redo,undo);else history(undo,redo);}};
 new ResizeObserver(draw).observe(stage);select(id);paint();el('ready').textContent='Better Bodies  /  Better Axes';stage.dataset.ready='true';
}
start().catch(e=>{console.error(e);el('ready').textContent='Ошибка загрузки';status(e.message);});
