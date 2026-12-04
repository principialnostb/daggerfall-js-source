import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PNG } from 'pngjs';
import { FOUNDATION, wallMaterials } from './house156Masonry.mjs';

const width=3120, height=2080, gutter=8, density=150;
const packedUV=(x,y)=>[x/width,1-y/height];

export function elevationUV(name,x,y) {
  if(name!=='front')throw Error('Unknown house 156 detail chart: '+name);
  return packedUV(gutter+2*x,gutter+2*y);
}

export function interpolate(v,knots) {
  for(let i=1;i<knots.length;i++){
    const [a,p]=knots[i-1],[b,q]=knots[i];
    if(v<=b)return p+(q-p)*Math.max(0,(v-a)/(b-a));
  }
  return knots.at(-1)[1];
}

export const WALL_HEIGHT=3.225;
export const heights=[[0,447.4],[.72,402],[2.25,307],[2.62,284],[WALL_HEIGHT,246]];
export const panels={
  street:{x:8,y:1050,min:-1.6,max:4.8,origin:8,sign:1},
  wing:{x:987,y:1050,min:-4.8,max:-1.6,origin:4.8,sign:1},
  east:{x:1488,y:1050,min:0,max:3.2,origin:12.8,sign:1},
  rear:{x:8,y:1560,min:-4.8,max:4.8,origin:20.8,sign:-1},
  west:{x:1472,y:1560,min:-3.2,max:3.2,origin:28.8,sign:-1},
  return:{x:2450,y:1560,min:-3.2,max:0,origin:6.4,sign:1},
};

export function wallUV(p,s,h) {return packedUV(p.x+(s-p.min)*density,p.y+(WALL_HEIGHT-h)*density);}

export function bakeElevations(dir,storeAtlas,decorate) {
  const door=PNG.sync.read(readFileSync(join(dir,'front.png')));
  if(door.width!==1024 || door.height!==1024)throw Error('Expected the 1024px house 156 door plate');
  const atlas=new PNG({width,height}),glow=new PNG({width:width/2,height:height/2});
  for(let i=3;i<glow.data.length;i+=4)glow.data[i]=255;
  // The door leaf and its ironwork are the only parts of the original street
  // painting displayed in this style. Keep a margin for the frame and mipmaps.
  PNG.bitblt(door,atlas,511,601,154,300,gutter+511,gutter+601);
  const materials=wallMaterials(storeAtlas);
  for(const panel of Object.values(panels)) {
    const cols=Math.round((panel.max-panel.min)*density),rows=Math.round(WALL_HEIGHT*density);
    for(let row=-gutter;row<rows+gutter;row++) {
      const h=WALL_HEIGHT-Math.max(0,Math.min(rows,row+.5))/density;
      const material=h<FOUNDATION?materials.stone:materials.plaster;
      for(let col=-gutter;col<cols+gutter;col++){
        // Each corner and its two gutters agree even under bilinear filtering.
        const position=col<=0?0:col>=cols-1?cols:col+.5;
        const s=panel.min+position/density,perimeter=panel.origin+panel.sign*s;
        const dst=4*((panel.y+row)*width+panel.x+col);
        material.sample(atlas.data,dst,perimeter,h);
      }
    }
  }
  decorate?.(atlas,glow);
  return {atlas:PNG.sync.write(atlas),glow:PNG.sync.write(glow)};
}
