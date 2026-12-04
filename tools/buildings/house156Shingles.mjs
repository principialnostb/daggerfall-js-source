import { storeUV } from './helbenarStoreUV.mjs';

// Complete individual shakes in the store's archival roof_shingles sheet.
// Vertical joints are traced along each course so every worn edge belongs
// to the corresponding piece of wood, including clipped hips and valleys.
const courses = [
  [223,283,[10,104,172,218,263,324,427,514,569,655,742,829,886,961]],
  [283,343,[65,124,196,281,341,398,461,537,626,703,769,861,918,983]],
  [343,405,[29,115,146,213,258,312,400,483,575,661,735,829,893,971]],
  [405,466,[15,66,115,156,230,291,375,449,508,568,627,711,770,830,927,1003]],
  [466,527,[25,104,182,246,320,374,415,490,557,589,666,744,791,869,961]],
  [527,588,[48,135,222,281,339,404,450,523,620,709,774,835,921,1000]],
  [588,649,[16,90,169,226,257,309,391,474,524,579,660,748,807,884,969]],
  [649,708,[56,138,240,312,352,428,497,569,634,704,781,869,951]],
  [708,766,[3,92,174,261,328,391,474,543,609,675,737,831,898,962]]
];
const up=[0,0,1];
export const DECK_DROP=.038;
const mix=(a,b,t)=>a.map((v,k)=>v+(b[k]-v)*t);
function cutRoofPolygon(points,coordinate,limit,keepGreater) {
  const result=[];
  let a=points.at(-1);
  for(const b of points) {
    const da=(a[coordinate]-limit)*(keepGreater?1:-1), db=(b[coordinate]-limit)*(keepGreater?1:-1);
    if((da<0 && db>0)||(da>0 && db<0)) result.push(mix(a,b,da/(da-db)));
    if(db>=0) result.push(b);
    a=b;
  }
  return result;
}

function hash(r,c,seed) {
  let n=Math.imul(c+1031,2246822519)^Math.imul(seed+31*r,3266489917);
  n=Math.imul(n^(n>>>16),2246822519);
  return (n^(n>>>13))>>>0;
}
const shakeLip=(row,column,seed)=>.024+((hash(row,column,seed)>>>16)%10)*.001;

export function shingles(mesh,corners,low,courseHeight,rows,seed) {
  const [a,b,c]=corners;
  // Horizontal level lines of each ARCH3D pitch run parallel to its courses.
  const bx=b[0]-a[0], by=b[1]-a[1], bz=b[2]-a[2];
  const cx=c[0]-a[0], cy=c[1]-a[1], cz=c[2]-a[2];
  const nx=by*cz-bz*cy, ny=bz*cx-bx*cz, span=Math.hypot(nx,ny);
  const axis=[ny/span,-nx/span], sign=bx*cy-by*cx<0?-1:1;
  const out=[sign*nx/span,sign*ny/span,0];
  const outline=corners.map(p=>[...p,p[0]*axis[0]+p[1]*axis[1]]);
  const density=108;
  for(let row=0;row<rows;row++){
    const foot=low+courseHeight*row, head=foot+courseHeight;
    const course=cutRoofPolygon(cutRoofPolygon(outline,2,foot,true),2,head,false);
    if(course.length<3)continue;
    const start=Math.min(...course.map(p=>p[3])),end=Math.max(...course.map(p=>p[3]));
    const [yTop,yFoot,joints]=courses[(row+3*seed)%courses.length];
    const phase=37*seed+193*row, period=joints.at(-1)-joints[0];
    const firstRepeat=Math.floor((start*density+phase)/period);
    const lastRepeat=Math.floor((end*density+phase)/period);
    for(let repeat=firstRepeat;repeat<=lastRepeat;repeat++)for(let i=1;i<joints.length;i++) {
      const x0=joints[i-1], x1=joints[i];
      const left=(repeat*period+x0-joints[0]-phase)/density, right=left+(x1-x0)/density;
      if(right<=start || left>=end)continue;
      const tile=cutRoofPolygon(cutRoofPolygon(course,3,left,true),3,right,false);
      if(tile.length<3)continue;
      const lip=shakeLip(row,i,seed);
      // The visible lip sits on the ARCH3D plane and the head slips under
      // the course above. Even the top row stays inside the measured crest.
      const raised=tile.map(([x,y,z])=>[x,y,z-lip*(z-foot)/courseHeight]);
      const tex=tile.map(p=>{
        const t=(p[2]-foot)/courseHeight, s=(p[3]-left)/(right-left);
        return [x0+.5+(x1-x0-1)*s,(1-t)*(yFoot-2)+t*(yTop+3)];
      });
      mesh.face(raised,up,tex.map(v=>storeUV('shingles',...v)),0);
      for(let j=0;j<tile.length;j++) {
        const k=(j+1)%tile.length, p=tile[j], q=tile[k];
        if(Math.abs(p[2]-head)+Math.abs(q[2]-head)<1e-6)continue;
        const side=Math.abs(p[3]-q[3])<1e-7;
        const leftEdge=Math.abs(p[3]-left)<1e-6;
        const facing=side?axis.map(v=>v*(leftEdge?-1:1)).concat(0):out;
        // The two shakes share one joint. Only the exposed difference in
        // height needs an end face; the lower shake already closes the rest.
        const other=leftEdge?(i===1?joints.length-1:i-1):(i===joints.length-1?1:i+1);
        const adjacent=side?shakeLip(row,other,seed):0;
        if(side && adjacent<=lip)continue;
        const base=([x,y,z])=>[x,y,z-(side?adjacent*(z-foot)/courseHeight:DECK_DROP)];
        const edge=[tex[j],tex[k],[tex[k][0],tex[k][1]+3],[tex[j][0],tex[j][1]+3]];
        mesh.face([raised[j],raised[k],base(q),base(p)],facing,edge.map(v=>storeUV('shingles',...v)),0);
      }
    }
  }
}
