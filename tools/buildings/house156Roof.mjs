import { WALL_HEIGHT } from './house156Elevations.mjs';
import { storeUV } from './helbenarStoreUV.mjs';
import { shingles, DECK_DROP } from './house156Shingles.mjs';

export const EAVE = WALL_HEIGHT, RIDGE = 5.225;
const low = EAVE;
const P = (u,d,h=low) => [u,d,h];
const A=P(-5.2,3.6), B=P(5.2,3.6), C=P(5.2,-.4), D=P(-1.2,-.4),
      E=P(-1.2,-3.6), F=P(-5.2,-3.6);
const J=P(-3.2,1.6,RIDGE), H=P(3.2,1.6,RIDGE), T=P(-3.2,-1.6,RIDGE);
const top = [0,0,1];
const lerp = (a,b,t)=>a.map((v,k)=>v+(b[k]-v)*t);
const rows=5,courseHeight=(RIDGE-low)/rows;

function pitch(mesh,corners,seed,collision) {
  if(collision) { mesh.face(corners,top); return; }
  const decking=corners.map(([u,d,h])=>[u,d,h-DECK_DROP]);
  const underside=decking.map(([u,d,h])=>[u,d,h-.022]);
  // The roof boards have one upper skin under the shakes and one lower soffit.
  const boards=corners.map(([u,d])=>storeUV('wood',502+92*u,482+110*d));
  mesh.face(underside,[0,0,-1],boards,0);
  mesh.face(decking,top,boards,0);
  shingles(mesh,corners,low,courseHeight,rows,seed);
}

function eaves(mesh,collision) {
  const outer=[A,B,C,D,E,F];
  const inner=[[-4.8,3.2],[4.8,3.2],[4.8,0],[-1.6,0],[-1.6,-3.2],[-4.8,-3.2]];
  const normals=[[0,1,0],[1,0,0],[0,-1,0],[1,0,0],[0,-1,0],[-1,0,0]];
  const bottom=p=>[p[0],p[1],collision?EAVE:EAVE-.09];
  for(let i=0;i<6;i++) {
    const j=(i+1)%6,a=outer[i],b=outer[j];
    if(collision) {
      mesh.face([bottom(inner[i]),bottom(inner[j]),bottom(b),bottom(a)],[0,0,-1]);
      continue;
    }
    // At door height the exposed soffit reads as planks behind the corbels.
    // Grain length follows the eave and is sampled at a fixed world density.
    const count=Math.ceil(Math.hypot(a[0]-b[0],a[1]-b[1])/.84);
    for(let n=0;n<count;n++){
      const start=lerp(a,b,n/count),end=lerp(a,b,(n+1)/count);
      const inside=lerp(inner[i],inner[j],n/count),next=lerp(inner[i],inner[j],(n+1)/count);
      const x=65+((53*i+97*n)%800), y=36+((3*i+n)%10)*89;
      const grain=(u,v)=>storeUV('wood',x+u,y+v);
      const plank=Math.hypot(end[0]-start[0],end[1]-start[1])*133;
      // The end grain of the first shingle course fills the eave down to
      // the deck. Start the fascia at that joint, including on the short hips.
      const fasciaTop=([u,d])=>[u,d,EAVE-DECK_DROP];
      mesh.face([bottom(start),bottom(end),fasciaTop(end),fasciaTop(start)],normals[i],
        [grain(0,12),grain(plank,12),grain(plank,DECK_DROP*133),grain(0,DECK_DROP*133)],0);
      mesh.face([bottom(inside),bottom(next),bottom(end),bottom(start)],[0,0,-1],
        [grain(0,0),grain(plank,0),grain(plank,45),grain(0,45)],0);
    }
  }
}

function capTiles(mesh,a,b,radius) {
  const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
  const sx=-dy/len,sy=dx/len;
  const count=Math.ceil(Math.hypot(len,b[2]-a[2])/.40);
  function profile(t,r) {
    const [u,d,h]=lerp(a,b,t);
    return [[-r,-r-.022],[-.65*r,-.49*r],[0,0],[.65*r,-.49*r],[r,-r-.022]]
      .map(([s,y])=>[Math.max(-5.2,Math.min(5.2,u+sx*s)),
        Math.max(-3.6,Math.min(3.6,d+sy*s)),h+y]);
  }
  for(let n=0;n<count;n++) {
    const start=profile(n/count,radius), end=profile((n+1)/count,radius*.92);
    const u=22+(43*n)%935, band=[32,19,3,19,32];
    const grain=(x,y)=>storeUV('shingles',x,y);
    for(let k=0;k<4;k++) {
      mesh.face([start[k],end[k],end[k+1],start[k+1]],top,
        [grain(u,band[k]),grain(u+42,band[k]),grain(u+42,band[k+1]),grain(u,band[k+1])],0);
    }
    const cut=[grain(u,31),grain(u+4,20),grain(u+11,8),grain(u+17,20),grain(u+21,31)];
    mesh.face(start,[-dx,-dy,a[2]-b[2]],cut,0);
    mesh.face(end,[dx,dy,b[2]-a[2]],cut,0);
    mesh.face([start[0],end[0],end[4],start[4]],[0,0,-1],
      [grain(u,31),grain(u+42,31),grain(u+42,35),grain(u,35)],0);
  }
}

// The ARCH3D roof is six hipped planes. The four long faces meet both
// short ends and bridge the inner valley of the L-shaped footprint.
export function buildRoof(mesh,collision=false) {
  const faces=[[A,B,H,J],[B,C,H],[C,D,J,H],[D,E,T,J],[E,F,T],[F,A,J,T]];
  faces.forEach((face,i)=>pitch(mesh,face,19+i,collision));
  eaves(mesh,collision);
  if(collision)return;
  for(const [a,b,r] of [[J,H,.13],[J,T,.13],[A,J,.095],[T,F,.095],[T,E,.095],
    [C,H,.095],[H,B,.095]])capTiles(mesh,a,b,r);
}
