import { storeUV } from './helbenarStoreUV.mjs';

const painted=([x,y])=>storeUV('backArt',x,y);
function paver(mesh,x,d,w,l,h,index) {
  const x0=65+(index*97)%240,y0=905+(index*5)%39;
  const x1=x0+w*244,y1=y0+l*154;
  const ring=[[-.50,-.31],[-.35,-.49],[.29,-.50],[.49,-.33],
    [.50,.31],[.30,.50],[-.35,.49],[-.49,.31]];
  const shape=ring.map(([a,b],k)=>{
    const r=1-.048*(1+Math.sin(k*17+index*3.4));
    return [a*r,b*r];
  });
  const pt=([a,b],scale,z)=>[x+a*w*scale,d+b*l*scale,z];
  const top=shape.map(p=>pt(p,.89,h)),bevel=shape.map(p=>pt(p,1,h*.63));
  const bottom=shape.map(p=>pt(p,1,.002));
  const uv=shape.map(([a,b])=>painted([x0+(x1-x0)*(.5+a),y0+(y1-y0)*(.5+b)]));
  const inner=shape.map(([a,b])=>painted([x0+(x1-x0)*(.5+a*.82),y0+(y1-y0)*(.5+b*.82)]));
  const hub=[x,d,h+.004],centre=painted([(x0+x1)*.5,(y0+y1)*.5]);
  for(let i=0;i<shape.length;i++){
    const j=(i+1)%shape.length, normal=[shape[i][0]+shape[j][0],shape[i][1]+shape[j][1],0];
    mesh.face([hub,top[i],top[j]],[0,0,1],[centre,uv[i],uv[j]],0);
    mesh.face([top[i],top[j],bevel[j],bevel[i]],[normal[0],normal[1],1],[uv[i],uv[j],inner[j],inner[i]],0);
    mesh.face([bevel[i],bevel[j],bottom[j],bottom[i]],normal,[inner[i],inner[j],uv[j],uv[i]],0);
  }
}

export function buildThreshold(mesh) {
  const rows=[
    {d:-.14,l:.255,x:[-.13,.27,.68,1.08,1.37]},
    {d:-.40,l:.247,x:[-.15,.08,.54,.91,1.36]},
    {d:-.66,l:.252,x:[-.09,.36,.78,1.16,1.31]},
    {d:-.87,l:.15,x:[.13,.53,.88,1.14]},
  ];
  let index=0;
  for(const row of rows)for(let k=1;k<row.x.length;k++){
    const a=row.x[k-1],b=row.x[k];
    paver(mesh,(a+b)*.5,row.d+.014*Math.sin(index*3.9),b-a-.006,row.l,.031+.011*Math.sin(index*2.3),index++);
  }

}

// One low walkable surface under the paving. Its plan also enters the
// village's planting exclusions through the ordinary solid-footprint path.
export function thresholdCollider(mesh) {
  mesh.face([[-.13,-.014,.033],[1.37,-.014,.033],[1.31,-.77,.029],
    [1.14,-.94,.014],[.13,-.94,.014],[-.13,-.77,.029]],[0,0,1]);
}
