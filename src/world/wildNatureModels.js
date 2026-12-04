import { MeshBench, prism, norm } from './ships/galleonMesh.js';
import { addGardenLeaf } from './approvedGardenProps.js';
import { remainingSkin } from './gardenRemainingPlants.js';
import { pairedShrubGeometry, pairedShrubWinterSkin } from './pairedWildShrubs.js';
import { SHRUB_FROST } from './winterWildShrub.js';
import { image, noiseField, putTexel, blendRgb } from './superDungeon/sdPixelKit.js';

const LEAF = 201, LIGHT = 202, SHADE = 304, SAGE = 313, WAX = 314;
const BARK = 610, OLD_BARK = 611, SPLINTER = 612, ENDWOOD = 613, SOIL = 614;
const SLATE = 620, SLATE_DARK = 621, SLATE_LIGHT = 622, OCHRE = 623, OCHRE_DARK = 624;
const CAP = 630, CAP_EDGE = 631, GILLS = 632, STIPE = 633, PETAL = 634, PETAL_PALE = 635, POLLEN = 636;
const TAU = Math.PI * 2, SPIRAL = 2.39996323;
const foliage = [LEAF, LIGHT, SHADE, SAGE, WAX];
const wave = n => .5 + .5 * Math.sin(n * 78.233 + 1.947);
const mix = (a,b,t) => a.map((v,i)=>v*(1-t)+b[i]*t);
const polar = ([x,y,z],a,r,h=0)=>[x+Math.cos(a)*r,y+h,z+Math.sin(a)*r];

const colors = new Map([
  [BARK,[[42,28,20],[128,89,55]]], [OLD_BARK,[[43,42,38],[121,116,93]]],
  [SPLINTER,[[72,42,23],[193,145,95]]], [ENDWOOD,[[89,55,34],[181,135,88]]],
  [SOIL,[[38,38,25],[93,83,48]]], [SLATE,[[34,43,51],[115,132,143]]],
  [SLATE_DARK,[[27,35,38],[79,91,97]]], [SLATE_LIGHT,[[65,79,85],[148,159,165]]],
  [OCHRE,[[61,45,33],[156,126,82]]], [OCHRE_DARK,[[48,38,31],[123,96,64]]], [CAP,[[74,46,26],[181,133,76]]],
  [CAP_EDGE,[[98,67,47],[213,174,113]]], [GILLS,[[65,43,38],[169,130,103]]],
  [STIPE,[[57,53,44],[169,157,129]]], [PETAL,[[113,56,112],[218,130,181]]],
  [PETAL_PALE,[[143,100,124],[232,188,207]]], [POLLEN,[[141,108,33],[240,207,110]]],
]);

export function wildNatureSkin(slot, winter = false) {
  if (winter && (slot === PETAL || slot === PETAL_PALE || slot === POLLEN)) {
    const {width,height,colors} = wildNatureSkin(slot);
    return {width,height,colors:colors.map((value,i)=>i%4===3 ? value : Math.round(value*.59+[208,209,211][i%4]*.41))};
  }
  if (!colors.has(slot)) return slot>=SHRUB_FROST ? pairedShrubWinterSkin(slot) : remainingSkin(slot);
  const size=56, tile=image(size), [dark,light]=colors.get(slot);
  const broad=noiseField(slot+19,7,size), fine=noiseField(slot+65,25,size);
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
    const u=x/size, v=y/size;
    const wood=slot===BARK||slot===OLD_BARK||slot===SPLINTER;
    const thread=wood ? .23*Math.sin(x*1.24+.52*Math.sin(v*4+u*7))+.13*Math.cos(x*2.7+v*3) : 0;
    const growth=slot===ENDWOOD ? .19*Math.sin(Math.hypot(u-.5,v-.49)*61+broad(x,y)*1.3) : 0;
    const lamella=slot===GILLS ? .27*Math.sin(x*1.6)+.09*Math.sin(x*3.1+y*.18) : 0;
    const stripe=slot===CAP || slot===CAP_EDGE ? .07*Math.sin(x*2.3+v)+.10*(1-v) : 0;
    const strata=slot>=SLATE&&slot<=OCHRE_DARK ? .15*Math.sin(v*34+u*6+broad(x,y)*2.5) + .09*Math.cos(u*50-v*34) : 0;
    const value=.18+broad(x,y)*.53+fine(x,y)*.20+thread+growth+lamella+stripe+strata;
    putTexel(tile,x,y,blendRgb(dark,light,Math.max(0,Math.min(1,value))));
  }
  return tile;
}

function branch(bench, material, a,b,r0,r1=r0*.54,sides=7) {
  prism(bench,material,a,b,r0,r1,sides,{smooth:true,caps:[false,false],tileV:.6});
}

function addCanopyFlowers(bench,crown) {
  const anchors = [];
  for (let sector=0;sector<20;sector++) {
    const angle=sector*SPIRAL, distance=.13+.33*Math.sqrt((sector+.4)/20);
    const x=distance*Math.cos(angle),z=distance*Math.sin(angle);
    let anchor, best=-Infinity;
    for(let i=0;i<crown.positions.length;i+=3) {
      const px=crown.positions[i], y=crown.positions[i+1], pz=crown.positions[i+2];
      if(crown.normals[i+1]<.28 || y<.38) continue;
      const score=y-4.1*Math.hypot(px-x,pz-z);
      if(score>best) { best=score; anchor=[px,y,pz]; }
    }
    if(!anchor || anchors.some(p=>Math.hypot(p[0]-anchor[0],p[2]-anchor[2])<.060)) continue;
    anchors.push(anchor);
    for(let bloom=0;bloom<2;bloom++) {
      const seed=sector*17+bloom*6, foot=polar(anchor,angle+bloom*1.7,.025+.016*bloom,.025);
      const center=polar(foot,angle+.6,.019,.016+.018*wave(seed));
      branch(bench,SAGE,anchor,center,.003,.0015,4);
      for(let p=0;p<5;p++) {
        const a=angle+p*TAU/5;
        addGardenLeaf(bench,(sector+bloom)%3 ? PETAL : PETAL_PALE,center,a,
          .043+.012*wave(seed+p),.018,.006,.017,.003,4);
      }
      prism(bench,POLLEN,[center[0],center[1]-.001,center[2]],[center[0],center[1]+.009,center[2]],.012,.009,7);
    }
  }
}

function floweringCrown() {
  const source=pairedShrubGeometry(27), bench=new MeshBench(506);
  const v=(array,index,width)=>array.subarray(index*width,(index+1)*width);
  for(const [part,{startIndex,primitiveCount}] of source.subMeshes.entries()) {
    for(let i=startIndex;i<startIndex+primitiveCount*3;i+=3) {
      const [a,b,c]=source.indices.subarray(i,i+3);
      const normals=[a,b,c].map(k=>v(source.normals,k,3));
      bench.tri(source.slots[part].record,v(source.positions,a,3),v(source.positions,b,3),v(source.positions,c,3),
        v(source.uvs,a,2),v(source.uvs,b,2),v(source.uvs,c,2),normals[0],normals);
    }
  }
  addCanopyFlowers(bench,source);
  return bench.finish();
}

function sapling() {
  const bench=new MeshBench(504);
  const leaders=[
    [[-.21,0,.03],[-.12,.28,.05],[-.22,.58,.02],[-.37,.96,.04]],
    [[.06,0,.08],[.20,.20,.09],[.30,.42,.13],[.37,.62,.18]],
    [[-.03,0,-.17],[.04,.15,-.16],[-.02,.37,-.21],[-.10,.54,-.27]],
  ];
  for(const [stem,points] of leaders.entries()) {
    for(let i=0;i<points.length-1;i++) branch(bench,BARK,points[i],points[i+1],(.039-i*.009)/(stem*.56+1),(.029-i*.009)/(stem*.56+1));
    for(let i=0;i<8;i++) {
      const start=mix(points[1+Math.floor(i/5)],points[2+Math.floor(i/5)],.15+(i%5)*.178);
      const angle=i*SPIRAL+stem*.7;
      const tip=polar(start,angle,(.16+.11*wave(i*7+stem))/(stem*.20+1),.115+.068*wave(i+22));
      branch(bench,BARK,start,tip,.008,.003,6);
      for(let j=0;j<5;j++) {
        const time=.26+j*.155, p=mix(start,tip,time), direction=angle+(j%2 ? 1 : -1)*(.64+.16*wave(i+j));
        addGardenLeaf(bench,foliage[(i*3+j)%foliage.length],p,direction,
          .127+.060*wave(i*9+j*14),.036+.022*wave(j*3),.056,.042,.005,5);
      }
    }
  }
  addGroundSprigs(bench,12,.37,.09);
  return bench.finish();
}

function addGroundSprigs(bench,count,radius,height) {
  for(let i=0;i<count;i++) {
    const a=i*SPIRAL, root=polar([0,.004,0],a,radius*(.55+.47*wave(i*4)));
    for(let j=0;j<3;j++) addGardenLeaf(bench,j===1?LIGHT:SHADE,root,a+(j-1)*.84,
      .08+.08*wave(i*7+j),height*(.45+.50*wave(i+j)),.025,.018,.004,4);
  }
}

function rings(bench,points,material,{smooth=0,vertical=1}={}) {
  const count=points[0].length, last=points.length-1;
  const difference=(a,b)=>a.map((v,k)=>v-b[k]);
  const cross=([ax,ay,az],[bx,by,bz])=>[ay*bz-az*by,az*bx-ax*bz,ax*by-ay*bx];
  const normal=(y,j)=>{
    const around=difference(points[y][(j+1)%count],points[y][(j+count-1)%count]);
    const higher=difference(points[Math.min(last,y+1)][j],points[Math.max(0,y-1)][j]);
    return norm(cross(higher,around));
  };
  for(let y=0;y<last;y++) for(let j=0;j<count;j++) {
    const next=(j+1)%count, u=j/count, u1=(j+1)/count, v=y/last*vertical, v1=(y+1)/last*vertical;
    const a=points[y][j],b=points[y][next],c=points[y+1][next],d=points[y+1][j];
    const facing=norm([Math.cos((j+.5)*TAU/count),0,Math.sin((j+.5)*TAU/count)]);
    const slot=material(y,j);
    const faceA=norm(cross(difference(c,a),difference(b,a)));
    const faceB=norm(cross(difference(d,a),difference(c,a)));
    const shade=(face,t,q)=>norm(mix(face,normal(t,q),smooth));
    bench.tri(slot,a,b,c,[u,v],[u1,v],[u1,v1],facing,[shade(faceA,y,j),shade(faceA,y,next),shade(faceA,y+1,next)]);
    bench.tri(slot,a,c,d,[u,v],[u1,v1],[u,v1],facing,[shade(faceB,y,j),shade(faceB,y+1,next),shade(faceB,y+1,j)]);
  }
}

function stump(twisted) {
  const bench=new MeshBench(504), n=14;
  const shaft=twisted ? .22 : .36, tall=twisted ? 1.12 : .70, bend=twisted ? -.24 : .095;
  const tier=[[.013,1.46,0],[.15,1.04,-.015],[.46,.88,bend*.35],[tall,twisted ? .80 : 1.01,bend]];
  const profile=tier.map(([y,r,x],level)=>Array.from({length:n},(_,i)=>{
    const a=i*TAU/n+(twisted ? level*.085 : 0);
    const radial=shaft*r*(.84+.23*wave(i*2+4)+.09*wave(i+level*5));
    const top=level===tier.length-1 ? (twisted ? .29 : .17)*wave(i*4+13) : 0;
    return polar([x,y+top,0],a,radial);
  }));
  rings(bench,profile,(y,j)=>(y===0&&j%7===0) ? SOIL : twisted&&j%5===1 ? OLD_BARK : BARK,{smooth:.65});
  const top=profile.at(-1), hollow=[bend,tall-.15,-.03];
  for(let i=0;i<n;i++) {
    const j=(i+1)%n;
    const uv=p=>[.5+(p[0]-bend)/(shaft*2),.5+p[2]/(shaft*2)];
    bench.tri(i%4===0 ? SPLINTER : ENDWOOD,top[i],top[j],hollow,uv(top[i]),uv(top[j]),[.5,.5],[0,1,0]);
  }
  for(let i=0;i<8;i++) {
    const a=i*TAU/8+.15, r=shaft*(1.55+.6*wave(i*4));
    const end=polar([0,.018,0],a,r), base=polar([0,.13+.07*wave(i),0],a,shaft*.62);
    const elbow=mix(base,end,.58);
    branch(bench,i%3 ? BARK : OLD_BARK,base,elbow,shaft*.36,shaft*.20);
    prism(bench,BARK,elbow,end,shaft*.20,.015,7,{smooth:true,caps:[false,true]});
  }
  for(let i=0;i<(twisted?3:2);i++) {
    const a=.66+i*2.27, base=polar([bend*.61,tall*(.61+i*.12),0],a,shaft*.6);
    const knee=polar(base,a,.18+.07*wave(i),twisted ? .13 : .076);
    const end=polar(knee,a,.09+.14*wave(i+2),(twisted ? .15 : .07)+.09*wave(i+9));
    branch(bench,BARK,base,knee,.079,.063);
    prism(bench,BARK,knee,end,.063,.029,8,{capRec:SPLINTER,smooth:true,caps:[false,true]});
  }
  for(let i=0;i<6;i++) {
    const edge=top[(i*3)%n];
    const base=mix(edge,hollow,.17), tip=polar(edge,i*1.8,.028,(twisted ? .11 : .04)+.14*wave(i+5));
    branch(bench,SPLINTER,base,tip,.038,.003,5);
  }
  if(twisted) {
    for(let i=0;i<8;i++) {
      const y=i*.145, a=i*.83;
      const base=polar([bend*y/1.26,y,0],a,shaft*.89);
      for(let j=0;j<3;j++) addGardenLeaf(bench,j%2?LEAF:WAX,base,a+j*.45,.09,.028,.045,.030,.005,4);
    }
    addGroundSprigs(bench,13,.44,.095);
  }
  return bench.finish();
}

function boulderForm(bench,center,[rx,h,rz],seed,warm) {
  const n=12;
  const levels=[[.015,.70],[.25,.98],[.52,1],[.78,.76],[.94,.45]];
  const points=levels.map(([height,radius],y)=>Array.from({length:n},(_,i)=>{
    const angle=TAU*i/n+.16+.095*(wave(i*4+y*7+seed)-.5), curve=radius*(.78+.30*wave(i*7+seed)+.18*wave(y*8+i*6+seed));
    return [center[0]+rx*Math.cos(angle)*curve+rx*.15*height,
      center[1]+h*(height+(y===0?0:.14*(wave(i*4+y*7+seed)-.5))),
      center[2]+rz*Math.sin(angle)*curve-rz*.13*height];
  }));
  const main=warm?OCHRE:SLATE, shadow=warm?OCHRE_DARK:SLATE_DARK;
  rings(bench,points,(y,i)=>y===0&&(i+seed)%3!==0 ? shadow : !warm&&y>=2&&(i+seed)%5===0 ? SLATE_LIGHT : main,{smooth:.49});
  const last=points.at(-1), top=[center[0]+rx*.13,center[1]+h*.987,center[2]-rz*.10];
  const map=p=>[.5+(p[0]-center[0])/rx*.42,.5+(p[2]-center[2])/rz*.42];
  for(let i=0;i<n;i++) {
    const j=(i+1)%n;
    const side=p=>norm([(p[0]-top[0])*.48,.86,(p[2]-top[2])*.48]);
    bench.tri(main,last[i],last[j],top,map(last[i]),map(last[j]),map(top),[0,1,0],[side(last[i]),side(last[j]),[0,1,0]]);
  }
  return points;
}

function boulders(kind) {
  const bench=new MeshBench(500), amber=kind==='amber';
  const face=boulderForm(bench,[.06,0,.013],amber?[.62,.65,.44]:[.58,.81,.45],amber?34:6,amber);
  boulderForm(bench,[-.43,0,.13],amber?[.38,.34,.31]:[.29,.34,.23],amber?19:31,amber);
  boulderForm(bench,[.44,0,-.23],amber?[.22,.24,.21]:[.18,.22,.15],amber?25:38,amber);
  if(kind==='ivy') {
    for(let vine=0;vine<4;vine++) {
      let last;
      for(let i=0;i<face.length;i++) {
        const level=i, index=(vine*3+Math.floor(i/2))%face[0].length;
        const p=face[level][index].map((v,j)=>j===1?v+.014:v*1.045);
        if(last) branch(bench,SAGE,last,p,.008,.006,5);
        for(let l=0;l<3;l++) addGardenLeaf(bench,l%2?WAX:LEAF,p,index*TAU/face[0].length+l*.93,
          .102+.067*wave(i*5+l*12+vine),.048,.043,.039,.004,5);
        last=p;
      }
    }
    addGroundSprigs(bench,16,.68,.052);
  }
  return bench.finish();
}

function mushroom() {
  const bench=new MeshBench(504), n=19;
  const trunk=[[.008,.003,.006],[.009,.12,.005],[-.025,.29,.012],[-.046,.50,.017]];
  const stemRadii=[.079,.066,.060,.043];
  const stemRings=trunk.map((p,j)=>Array.from({length:13},(_,i)=>polar(p,i*TAU/13,stemRadii[j])));
  rings(bench,stemRings,()=>STIPE,{smooth:1});
  const tiers=[[.385,.27],[.434,.29],[.51,.246],[.63,.213],[.76,.168],[.87,.108],[.918,.044],[.929,.003]];
  const points=tiers.map(([y,r],tier)=>Array.from({length:n},(_,i)=>{
    const a=i*TAU/n, s=r*(1+.10*Math.sin(3*a+.3)+.044*wave(i*3+tier));
    const scallop=.041*Math.sin(i*2.3+.29)*(tier<2?1:.14);
    return polar([-.053-.019*y,y+scallop,.018],a,s);
  }));
  rings(bench,points,(y,j)=>y===0||y===1&&j%3===0?CAP_EDGE:CAP,{smooth:.93});
  const edge=points[0], root=trunk.at(-1);
  for(let i=0;i<n;i++) {
    const j=(i+1)%n;
    bench.tri(GILLS,root,edge[i],edge[j],[.5,0],[0,1],[1,1],[0,-1,0]);
    const mid=mix(edge[i],edge[j],.48), ridge=[mid[0],mid[1]-.018,mid[2]];
    bench.tri(CAP_EDGE,root,mix(root,edge[i],.88),mix(root,ridge,.88),[.5,0],[0,.8],[1,.8],[0,-1,0]);
  }
  return bench.finish();
}


export const wildNatureSlots = [...foliage, 204, ...colors.keys()];
export const snowyWildNatureSlots = [
  ...foliage, 204, BARK, PETAL, PETAL_PALE, POLLEN,
  ...[1, 2, 3].flatMap(level => foliage.map(slot => slot + level * SHRUB_FROST)),
];

// Each list shares a form and palette. Different standing sizes are fitted by the tree library.
export const wildNatureFamilies = [
  { geometry: floweringCrown, temperate: ['506_9'], snowy: ['507_9', '511_23'] },
  { geometry: sapling, temperate: ['504_10', '501_20', '506_10', '508_10', '510_10'], snowy: ['507_10', '509_10', '511_10'] },
  { geometry: () => stump(true), temperate: ['501_19', '502_19'] },
  { geometry: () => stump(false), temperate: ['504_20', '506_20', '508_20', '510_20'] },
  { geometry: () => boulders('ivy'), temperate: ['500_28', '502_22'] },
  { geometry: () => boulders('bare'), temperate: ['500_29', '502_2'] },
  { geometry: () => boulders('amber'), temperate: ['503_3'] },
  { geometry: mushroom, temperate: ['504_23', '508_23'] },
];
