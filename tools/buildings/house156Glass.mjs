import { storeUV } from './helbenarStoreUV.mjs';

// Two-glass chart area shared by the street and rear windows. The colour and
// the transmission mask are sampled with the same UV, as on the general store.
const width=3120, height=2080, size=442, pad=5, x0=2156, y0=1060;
const chartX=variant=>x0+variant*(size+2*pad);
export const paneUV=(s,t,variant)=>[(chartX(variant)+s*size)/width,1-(y0+t*size)/height];
const clamp=(v,lo,hi)=>Math.max(lo,Math.min(hi,v));
function rgb(im,u,v) {
  const i=4*(Math.floor(u*im.width)+im.width*Math.floor((1-v)*im.height));
  return im.data.subarray(i,i+3);
}

export function paintHouseGlass(atlas,mask,store,storeLight) {
  if(atlas.width!==width||atlas.height!==height||mask.width!==width/2||mask.height!==height/2)
    throw Error('House 156 glazing does not fit facade atlas');
  for(let variant=0;variant<2;variant++){
    const ox=chartX(variant), sourceX=variant===0?544:16;
    for(let j=-pad;j<size+pad;j++)for(let i=-pad;i<size+pad;i++){
      const u=clamp((i+.5)/size,0,1),v=clamp((j+.5)/size,0,1);
      const uv=storeUV('backArt',sourceX+464*u,16+464*v);
      const [r,g,b]=rgb(store,...uv), [transmission]=rgb(storeLight,...uv);
      const z=4*(ox+i+width*(y0+j));
      // The clear area keeps the waviness of the store's mouth-blown glass.
      // Lead preserves its edge highlights and solder. A neutral mask lets
      // DFO supply the colour of the light at the current time of day.
      const glass=clamp(transmission/28,0,1);
      const value=clamp((.36*r+.54*g+.10*b-74)/142,0,1);
      const metal=(r*.38+g*.49+b*.13)*.78+16;
      const clear=[40+34*value,67+38*value,78+39*value];
      for(let k=0;k<3;k++)atlas.data[z+k]=Math.round(metal*(1-glass)+clear[k]*glass);
      atlas.data[z+3]=255;
    }
    // Average each 2x2 transmission footprint to keep the fine lead edges
    // registered with the half-resolution nighttime mask.
    for(let j=0;j<size/2;j++)for(let i=0;i<size/2;i++){
      let sum=0;
      for(const dy of [.5,1.5])for(const dx of [.5,1.5]){
        const uv=storeUV('backArt',sourceX+(2*i+dx)*464/size,16+(2*j+dy)*464/size);
        sum+=rgb(storeLight,...uv)[0];
      }
      const z=4*(ox/2+i+mask.width*(y0/2+j)), light=Math.round(sum/4);
      mask.data.set([light,light,light,255],z);
    }
  }
}
