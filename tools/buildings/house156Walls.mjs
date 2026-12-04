import { elevationUV, panels, interpolate, wallUV } from './house156Elevations.mjs';
import { HOUSE156_WINDOW, house156Windows } from './house156WindowLayout.mjs';
import { buildQuoins, FOUNDATION } from './house156Masonry.mjs';
import { storeUV } from './helbenarStoreUV.mjs';
import { EAVE } from './house156Roof.mjs';

const walls=[
  {name:'street',axis:0,plane:0,sign:-1,scan:-.09},
  {name:'wing',axis:0,plane:-3.2,sign:-1,scan:-.309},
  {name:'rear',axis:0,plane:3.2,sign:1,scan:.295},
  {name:'west',axis:1,plane:-4.8,sign:-1,scan:-.40},
  {name:'east',axis:1,plane:4.8,sign:1,scan:.435},
  {name:'return',axis:1,plane:-1.6,sign:1,scan:-.144},
];
const clamp=(v,a,b)=>Math.max(a,Math.min(v,b));
function samples(knots,step) {
  const values=[...new Set(knots)].sort((a,b)=>a-b), out=[values[0]];
  for(let i=1;i<values.length;i++){
    const a=values[i-1],len=values[i]-a,count=Math.ceil(len/step);
    for(let n=1;n<=count;n++)out.push(n===count?values[i]:a+len*n/count);
  }
  return out;
}
function point(w,s,h,relief=0) {
  const depth=w.plane+w.sign*relief;
  return w.axis===0?[s,depth,h]:[depth,s,h];
}
function normal(w) {return w.axis===0?[0,w.sign,0]:[w.sign,0,0];}

// Resample the relief of the Pixal walls in calibrated wall coordinates. The
// native footprint controls the planes; deep scan holes cannot dent a corner.
function reliefMap(w,scan,cols,rows) {
  const grid=new Float32Array(cols*rows), count=new Uint16Array(grid.length);
  const p=panels[w.name], mid=(p.min+p.max)*.5;
  const span=p.max-p.min;
  const ranges={street:[-.135,.445],wing:[-.406,-.136],rear:[-.406,.445],
    west:[-.309,.295],east:[-.09,.295],return:[-.309,-.09]};
  const [lo,hi]=ranges[w.name];
  const axis=w.axis===0?0:2, depth=w.axis===0?2:0;
  for(let i=0;i<scan.positions.length;i+=3) {
    const p=scan.positions, s=p[i+axis], y=p[i+1];
    if(s<lo || s>hi || y<-.375 || y>.018 || w.sign*scan.normals[i+depth]<.6) continue;
    const protrusion=w.sign*(p[i+depth]-w.scan);
    if(Math.abs(protrusion)>.028) continue;
    const k=Math.round((s-lo)/(hi-lo)*(cols-1))+cols*Math.round((y+.375)/.393*(rows-1));
    grid[k]+=clamp(protrusion*5,-.025,.045);count[k]++;
  }
  for(let i=0;i<count.length;i++) if(count[i])grid[i]/=count[i];
  return (s,h)=>{
    const x=clamp(Math.round(((s-mid)/span+.5)*(cols-1)),1,cols-2);
    const y=clamp(Math.round(h/EAVE*(rows-1)),1,rows-2);
    let sum=0,n=0;
    for(const k of [y*cols+x,(y-1)*cols+x,(y+1)*cols+x,y*cols+x-1,y*cols+x+1]) {
      if(count[k]){sum+=grid[k];n++;}
    }
    return n?sum/n:0;
  };
}


const plinth=[[0,.061],[.278,.061],[.298,.042],[FOUNDATION-.020,.042],[FOUNDATION,.008],[FOUNDATION+.01,0],[EAVE,0]];
const cornerSigns={street:[1,1],wing:[-1,1],rear:[-1,1],west:[-1,1],east:[-1,1],return:[-1,-1]};

function wallOpenings(name) {
  const {halfWidth,sill,spring,rise}=HOUSE156_WINDOW;
  const openings=house156Windows.filter(w=>w.wall===name)
    .map(({centre})=>[centre-halfWidth,centre+halfWidth,sill,spring+rise]);
  if(name==='street')openings.push([0,1.25,0,2.25]);
  return openings;
}

function addWall(mesh,w,scan,collision) {
  const p=panels[w.name],s0=p.min,s1=p.max,n=normal(w);
  if(collision) {
    mesh.face([point(w,s0,0),point(w,s1,0),point(w,s1,EAVE),point(w,s0,EAVE)],n);
    return;
  }
  const openings=wallOpenings(w.name);
  const along=samples([s0,s1,...openings.flatMap(([l,r])=>[l,r])],.16);
  const vertical=samples([...plinth.map(([h])=>h),...openings.flatMap(q=>q.slice(2))],.15);
  const depth=reliefMap(w,scan,72,32),[start,end]=cornerSigns[w.name];
  const grid=vertical.map(h=>along.map(s=>{
    let clearance=Math.min(s-s0,s1-s,h,EAVE-h);
    for(const [l,r,b,t] of openings)clearance=Math.min(clearance,
      Math.hypot(Math.max(0,l-s,s-r),Math.max(0,b-h,h-t)));
    const fade=clamp(clearance/.11,0,1),base=interpolate(h,plinth);
    const miter=base*(start*clamp(1-(s-s0)/.38,0,1)+end*clamp(1-(s1-s)/.38,0,1));
    // Keep fine earthen irregularity. The masonry and frames sit against a
    // quiet plaster plane, with exactly planar vertices on every opening.
    const relief=.20*fade*depth(s,h);
    return [point(w,s+miter,h,base+relief),wallUV(p,s,h)];
  }));
  for(let j=0;j<vertical.length-1;j++)for(let i=0;i<along.length-1;i++){
    if(openings.some(([l,r,b,t])=>along[i]>=l && along[i+1]<=r && vertical[j]>=b && vertical[j+1]<=t))continue;
    const quad=[grid[j][i],grid[j][i+1],grid[j+1][i+1],grid[j+1][i]];
    mesh.face(quad.map(v=>v[0]),n,quad.map(v=>v[1]));
  }
}

function brackets(mesh,w){
  const p=panels[w.name],count={street:5,wing:3,rear:8,west:6,east:4,return:3}[w.name];
  for(let i=0;i<count;i++){
    const s=p.min+.13+(p.max-p.min-.26)*i/(count-1),span=.089;
    const loop=[[.008,-.25],[.13,-.25],[.17,-.20],[.23,-.15],[.30,-.10],[.30,0],[.008,0]]
      .map(([d,offset])=>[d,EAVE+offset]);
    const ux=88+i*84,vy=90+i%3*212;
    const wood=(s,d,h)=>storeUV('wood',ux+240*d+125*(EAVE-h),vy+110*s);
    for(let j=0;j<loop.length;j++){
      const [d,h]=loop[j],[e,k]=loop[(j+1)%loop.length];
      const corners=[[-span,h,d],[span,h,d],[span,k,e],[-span,k,e]];
      const n=normal(w);n[2]=j<4?-1:0;
      mesh.face(corners.map(([u,z,v])=>point(w,s+u,z,v)),n,corners.map(([u,z,v])=>wood(u,v,z)),0);
    }
    for(const side of [-1,1]){
      const outward=w.axis===0?[side,0,0]:[0,side,0];
      mesh.face(loop.map(([d,h])=>point(w,s+side*span,h,d)),outward,
        loop.map(([d,h])=>storeUV('wood',ux+210*d,vy+(EAVE-h)*114)),0);
    }
  }
}

function door(mesh) {
  const leaf=[[0,.024,0],[1.25,.024,0],[1.25,.024,2.25],[0,.024,2.25]];
  const uv=[[262,447],[326,447],[326,307],[262,307]].map(p=>elevationUV('front',...p));
  mesh.face(leaf,[0,-1,0],uv);
  // A plain timber lining fits around the full native leaf. Follow its four
  // edges rather than projecting the decorative stone frame in the painting.
  for(const [s,sign] of [[0,-1],[1.25,1]]){
    const l=s,r=s+sign*.068,front=-.073,src=s?473:86;
    const timber=(h,v)=>storeUV('wood',src+h*154,184+v*270);
    mesh.face([[l,front,0],[r,front,0],[r,front,2.25],[l,front,2.25]],[0,-1,0],
      [timber(0,0),timber(0,.068),timber(2.25,.068),timber(2.25,0)],0);
    for(const [x,side,z] of [[l,-sign,.024],[r,sign,.006]]){
      mesh.face([[x,front,0],[x,z,0],[x,z,2.25],[x,front,2.25]],[side,0,0],
        [timber(0,0),timber(0,z-front),timber(2.25,z-front),timber(2.25,0)],0);
    }
  }
  const l=-.068,r=1.318,t=2.335,b=2.25,f=-.076,d=.026;
  const timber=(s,h,depth=0)=>storeUV('wood',82+175*s,416+(h-b-depth)*196);
  const beamFace=(pts,n)=>mesh.face(pts,n,pts.map(([s,z,h])=>timber(s,h,z-f)),0);
  beamFace([[l,f,b],[r,f,b],[r,f,t],[l,f,t]],[0,-1,0]);
  beamFace([[l,f,b],[r,f,b],[r,d,b],[l,d,b]],[0,0,-1]);
  beamFace([[l,f,t],[r,f,t],[r,d,t],[l,d,t]],[0,0,1]);
  beamFace([[l,f,b],[l,d,b],[l,d,t],[l,f,t]],[-1,0,0]);
  beamFace([[r,f,b],[r,d,b],[r,d,t],[r,f,t]],[1,0,0]);
}

export function buildWalls(mesh,scan,collision=false) {
  for(const w of walls){
    addWall(mesh,w,scan,collision);
    if(!collision)brackets(mesh,w);
  }
  if(!collision){door(mesh);buildQuoins(mesh);}
}
