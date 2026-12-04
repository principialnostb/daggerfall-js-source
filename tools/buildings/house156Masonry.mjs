import { storeUV } from './helbenarStoreUV.mjs';

// The 245 foundation map has ten courses across a roughly 3 m repeat. These
// two courses meet its real mortar beds at source y=815, 712 and 614.
export const FOUNDATION=.58;

function repeatTile(atlas,name,repeats,phase) {
  const size=512, tile=new Uint8Array(3*size*size);
  // area filter the shared 1016 px material to the receiving wall resolution
  const [u,v]=storeUV(name,0,0),x0=Math.round(u*atlas.width),y0=Math.round((1-v)*atlas.height);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const sx=x0+Math.floor(x*1016/size),sy=y0+Math.floor(y*1016/size);
    const i=4*(sy*atlas.width+sx),out=3*(y*size+x);
    for(let k=0;k<3;k++){
      const row=4*atlas.width;
      tile[out+k]=Math.round((atlas.data[i+k]+atlas.data[i+4+k]+atlas.data[i+row+k]+atlas.data[i+row+4+k])/4);
    }
  }
  // 32 m is the complete wall perimeter. Rounding the repeat count, as for
  // the shop, gives one continuous course with the same physical texel size
  // around the interior angle and every outside corner.
  const scale=repeats*size/32;
  return {sample(dst,i,perimeter,h){
    const x=173/2+perimeter*scale,y=phase/2-h*scale,ix=Math.floor(x),iy=Math.floor(y);
    const fx=x-ix,fy=y-iy;
    const a=3*((iy&511)*size+(ix&511)),b=3*((iy&511)*size+((ix+1)&511));
    const c=3*(((iy+1)&511)*size+(ix&511)),d=3*(((iy+1)&511)*size+((ix+1)&511));
    for(let k=0;k<3;k++)dst[i+k]=Math.round((tile[a+k]*(1-fx)+tile[b+k]*fx)*(1-fy)+(tile[c+k]*(1-fx)+tile[d+k]*fx)*fy);
    dst[i+3]=255;
  }};
}

export function wallMaterials(atlas) {
  if(atlas?.width!==4096 || atlas.height!==3072)throw Error('Expected the 4096 × 3072 Helbenar store material atlas');
  return {plaster:repeatTile(atlas,'plaster',7,803),stone:repeatTile(atlas,'stone',11,817)};
}

// Convex corners of the measured L. The inward fold by the native entrance
// remains plastered, like the inside return on an ordinary rural dwelling.
const corners=[[-4.8,-3.2,1,1],[-1.6,-3.2,-1,1],[4.8,0,-1,1],[4.8,3.2,-1,-1],[-4.8,3.2,1,-1]];
const beds=[.58,.86,1.18,1.44,1.73,2.045,2.32,2.62,2.89,3.208];

export function buildQuoins(mesh) {
  for(const [index,[u,d,sx,sd]] of corners.entries())for(let row=0;row<beds.length-1;row++){
    const h0=beds[row]+.011,h1=beds[row+1]-.012;
    const longer=.50+.035*Math.sin((index+1)*7+row*2),shorter=.29+.020*Math.cos(row+index);
    const [across,along]=(row+index)%2?[longer,shorter]:[shorter,longer];
    const proud=.041+.005*Math.cos(row*2+index),chip=.013;
    // The closed, bevelled corner has two visible returns. The projecting
    // parts share a clay face from the store's archive, wrapped round the fold.
    const shape=[[-proud,along-chip],[-proud,-proud+chip],[-proud+chip,-proud],
      [across-chip,-proud],[across,-proud+chip],[across,.012],[.012,.012],[.012,along],[-proud+chip,along]];
    const centre=[0,0], point=([x,z],h)=>[u+sx*x,d+sd*z,h];
    const sourceRow=14+(row+index)%8,cu=128+256*(index%4),cv=23+46*sourceRow;
    const uv=([x,z],h,cap=0)=>storeUV('corners',cu+(x-z)*104,
      cv+((h0+h1)*.5-h+cap*(Math.min(x,z)+proud))*104);
    for(let i=0;i<shape.length;i++){
      const a=shape[i],b=shape[(i+1)%shape.length],n=[sx*(b[1]-a[1]),sd*(a[0]-b[0]),0];
      mesh.face([point(a,h0),point(b,h0),point(b,h1),point(a,h1)],n,
        [uv(a,h0),uv(b,h0),uv(b,h1),uv(a,h1)],0);
      // The hidden inner elbow is concave. Its two body contacts share no
      // exposed top surface, and drawing a triangle across them cuts the wall.
      if(i===5 || i===6)continue;
      for(const [h,up] of [[h0,-1],[h1,1]])mesh.face([point(centre,h),point(a,h),point(b,h)],[0,0,up],
        [uv(centre,h,up),uv(a,h,up),uv(b,h,up)],0);
    }
  }
}
