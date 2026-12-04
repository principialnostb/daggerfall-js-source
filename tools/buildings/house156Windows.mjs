import { storeUV } from './helbenarStoreUV.mjs';
import { panels, wallUV } from './house156Elevations.mjs';
import { paneUV } from './house156Glass.mjs';
import { HOUSE156_WINDOW, house156Windows } from './house156WindowLayout.mjs';

const {halfWidth,sill,spring,rise}=HOUSE156_WINDOW;
const crown=spring+rise, recess=.087, segments=11;
const rect=(l,b,r,t)=>[[l,b],[r,b],[r,t],[l,t]];
const arc=(angle,w,h)=>[Math.cos(angle)*w,spring+Math.sin(angle)*h];
const rim=Array.from({length:segments+1},(_,i)=>arc(Math.PI*i/segments,halfWidth,rise));
const mean=outline=>outline.reduce(([x,z],p)=>[x+p[0]/outline.length,z+p[1]/outline.length],[0,0]);

// Offset every edge along its actual inward normal. A keystone and a jamb
// receive the same mortar joint and bevel width even with different angles.
function inset(poly,distance) {
  const winding=Math.sign(poly.reduce((sum,[x,y],i)=>{
    const [u,v]=poly[(i+1)%poly.length]; return sum+x*v-u*y;
  },0));
  const inward=poly.map(([x,y],i)=>{
    const [u,v]=poly[(i+1)%poly.length],len=Math.hypot(u-x,v-y);
    return [winding*(y-v)/len,winding*(u-x)/len];
  });
  return poly.map(([x,y],i)=>{
    const a=inward[(i+poly.length-1)%poly.length],b=inward[i],s=distance/(1+a[0]*b[0]+a[1]*b[1]);
    return [x+s*(a[0]+b[0]),y+s*(a[1]+b[1])];
  });
}

function buildWindow(mesh,opening,variant) {
  const front=opening.wall==='street', sign=front?-1:1, plane=front?0:3.2;
  const tangent=front?1:-1, u=x=>opening.centre+x*tangent;
  const point=([x,h],depth)=>[u(x),plane+sign*depth,h];
  const ahead=[0,sign,0];
  function face(poly,depth,uv,material) {
    mesh.face(poly.map(p=>point(p,depth)),ahead,uv,material);
  }
  function join(a,da,b,db,i,j,n,uv) {
    mesh.face([point(a[i],da),point(a[j],da),point(b[j],db),point(b[i],db)],
      [n[0]*tangent,n[1]*sign,n[2]],uv,0);
  }
  function stone(poly,depth,seed,isSill=false) {
    const edge=inset(poly,.003),top=inset(poly,isSill?.017:.014);
    const [cx,cy]=mean(poly), index=seed%8;
    const sx=isSill?225:134+(index%4)*252, sy=isSill?932:597+Math.floor(index/4)*178;
    const texel=isSill?300:320;
    const texture=([x,y])=>storeUV('backArt',sx+(x-cx)*texel,sy-(y-cy)*texel);
    const mortar=storeUV('backArt',134+(index%4)*252,507+Math.floor(index/4)*178);
    face(poly,.012,poly.map(()=>mortar),0);
    face(top,depth,top.map(texture),0);
    for(let i=0;i<poly.length;i++) {
      const j=(i+1)%poly.length,x=(edge[i][0]+edge[j][0])/2-cx,y=(edge[i][1]+edge[j][1])/2-cy;
      const norm=Math.hypot(x,y), inward=[-x/norm,-y/norm];
      const fold=p=>texture([p[0]+inward[0]*.046,p[1]+inward[1]*.046]);
      join(edge,-.001,edge,depth-.012,i,j,[x,0,y],[fold(edge[i]),fold(edge[j]),texture(edge[j]),texture(edge[i])]);
      join(edge,depth-.012,top,depth,i,j,[x,1,y],[texture(edge[i]),texture(edge[j]),texture(top[j]),texture(top[i])]);
    }
  }

  // Fill the two spandrels above the opening in the continuous wall texture.
  // Each triangle strip follows the raked edge of the plaster and arch.
  const wall=p=>wallUV(panels[opening.wall],u(p[0]),p[1]);
  for(let i=0;i<segments;i++){
    const a=rim[i],b=rim[i+1],strip=[a,b,[b[0],crown],[a[0],crown]];
    face(strip,0,strip.map(wall),1);
  }
  const outline=[...rim,[-halfWidth,sill],[halfWidth,sill]];
  const glazing=p=>paneUV(.5+p[0]/(2*halfWidth),(crown-p[1])/(crown-sill),variant);
  face(outline,-recess,outline.map(glazing),1);

  // An oak lining closes the reveal all the way from the plaster to the glass.
  // Its small inner bead casts a shadow independently of the leaded texture.
  const bead=inset(outline,.018);
  for(let i=0;i<outline.length;i++) {
    const j=(i+1)%outline.length,a=outline[i],b=outline[j];
    const x=(a[0]+b[0])/2,y=(a[1]+b[1])/2-(sill+crown)/2;
    const length=Math.hypot(a[0]-b[0],a[1]-b[1]);
    const wood=(s,d)=>storeUV('wood',112+i*17+s*260,135+d*220);
    join(outline,-recess,outline,.02,i,j,[-x,0,-y],[wood(0,0),wood(length,0),wood(length,.107),wood(0,.107)]);
    join(outline,-.054,bead,-.058,i,j,[-x,1,-y],[wood(0,.02),wood(length,.02),wood(length,.04),wood(0,.04)]);
    join(bead,-.058,bead,-recess,i,j,[-x,0,-y],[wood(0,.04),wood(length,.04),wood(length,.07),wood(0,.07)]);
  }
  // A lead light this wide is tied to a saddle bar bedded into both jambs.
  const barHeight=spring-.014, barDepth=-.041;
  for(let i=0;i<8;i++){
    const rod=(side,k)=>{
      const a=k*Math.PI/4;
      return point([side*(halfWidth+.008),barHeight+.009*Math.sin(a)],barDepth+.009*Math.cos(a));
    };
    const a=(i+.5)*Math.PI/4;
    mesh.face([rod(-1,i),rod(1,i),rod(1,i+1),rod(-1,i+1)],[0,sign*Math.cos(a),Math.sin(a)],
      [[486,784],[536,784],[536,786],[486,786]].map(([x,y])=>storeUV('frontArt',x,y)),0);
  }
  // Eleven separate voussoirs follow the arch. The low residential windows
  // have shorter jambs and a shallower sill than the store's tall windows.
  for(let i=0;i<segments;i++){
    const a=Math.PI*i/segments,b=Math.PI*(i+1)/segments;
    stone([rim[i],arc(a,halfWidth+.126,rise+.12),arc(b,halfWidth+.126,rise+.12),rim[i+1]],
      .072+((i+variant)%3)*.006+(i===5?.016:0),i+variant*3);
  }
  for(const s of [-1,1]) {
    const l=s<0?-halfWidth-.126:halfWidth;
    const joint=sill+(spring-sill)*.49;
    stone(rect(l,sill,l+.126,joint),.076,3+variant);
    stone(rect(l,joint,l+.126,spring),.082,7-variant);
  }
  const mid=variant===0?.054:-.067;
  for(const [a,b,n] of [[-.739,mid,1],[mid,.739,4]])
    stone(rect(a,1.255,b,sill),.148,n+variant,true);
}

export function buildHouseWindows(mesh) {
  house156Windows.forEach((opening,i)=>buildWindow(mesh,opening,i%2));
}
