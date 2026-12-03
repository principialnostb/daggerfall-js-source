import { addGardenLeaf } from './approvedGardenProps.js';
import { MeshBench, prism } from './ships/galleonMesh.js';
import { SHRUB_FROST, standingShrubGeometry, winterShrubSkin } from './winterWildShrub.js';

const LEAF = 201, LIGHT = 202, BARK = 204, SHADE = 304, SAGE = 313, WAX = 314;
const foliage = [LEAF, LIGHT, SHADE, SAGE, WAX];
export const pairedShrubSummerSlots = [...foliage, BARK];
export const pairedShrubWinterSlots = [
  ...pairedShrubSummerSlots,
  ...[1, 2, 3].flatMap(level => foliage.map(slot => slot + level * SHRUB_FROST)),
];
export const pairedShrubWinterSkin = slot => winterShrubSkin(slot, [-15, 0, 4]);

const turn = Math.PI * 2, turnStep = 2.39996323;
const wave = n => .5 + .5*Math.sin(n*78.233+1.947);
const mix = (a,b,t) => a.map((v,i)=>v*(1-t)+b[i]*t);
const polar = (p,a,r,h=0) => [p[0]+Math.cos(a)*r,p[1]+h,p[2]+Math.sin(a)*r];

function stem(bench, slot, a,b,r,tip = r*.55) {
  prism(bench,slot,a,b,r,tip,6,{smooth:true,caps:[false,false]});
}

export function pairedShrubGeometry(record) {
  const wide = record === 28;
  const bench = new MeshBench(504);
  const height = wide ? .74 : .83, crownRadius = wide ? .67 : .48;
  const trunk = [.012, wide ? .115 : .146, -.017];
  const root = [-.025, .009, .018];
  const leafSlots = [LEAF, LEAF, WAX, SAGE, LIGHT, SHADE];
  stem(bench, BARK, root, trunk, wide ? .060 : .055, .029);

  for (let i=0; i<5; i++) {
    const angle = i*turn/5+.14, toe = polar([0, .003, 0], angle, .102+.06*wave(i+4));
    stem(bench, BARK, mix(root,trunk,.34), toe, .019, .005);
  }
  for (let leader=0; leader<6; leader++) {
    const angle = leader*turn/6+.19*(wave(leader+9)-.5);
    const spread = crownRadius*(.75+.16*wave(leader+2));
    const axis = wide ? spread*(.98+.27*Math.abs(Math.cos(angle))) : spread;
    const knee = polar(trunk,angle,axis*(wide ? .43 : .31),height*(wide ? .34 : .44));
    const tip = polar(trunk,angle,axis*(wide ? .94 : .65),height*(wide ? .59 : .61)+.078*wave(leader+11));
    stem(bench,BARK,trunk,knee,.026,.014);
    stem(bench,BARK,knee,tip,.014,.006);

    for (let shoot=0; shoot<5; shoot++) {
      const key = leader*29+shoot*7;
      const ratio = .1+shoot*.18;
      const sprout = mix(knee,tip,ratio);
      const side = shoot%2 ? 1 : -1;
      const heading = angle+side*(.83+.24*wave(key+16))+.37*(wave(key)-.5);
      const reach = (wide ? .25 : .20)*(.75+.46*wave(key+2));
      const lift = (wide ? .02 : .12)+(wide ? .10 : .18)*wave(key+12);
      const end = polar(sprout,heading,reach,lift);
      stem(bench,BARK,sprout,end,.006,.003);
      for (let leaf=0; leaf<6; leaf++) {
        const seed = key+leaf*39;
        const leafSide = leaf%2 ? 1 : -1;
        const p = mix(sprout,end,.16+leaf*.153);
        const dir = heading+leafSide*(.66+.48*wave(seed+1));
        const length = (.137+.069*wave(seed+3))*(1.12-.07*leaf);
        const rise = .033+.045*wave(seed+5), droop = .046+.067*wave(seed+7);
        const blade = (.034+.017*wave(seed+9))*(wide ? 1.05 : 1);
        addGardenLeaf(bench,leafSlots[(leader+shoot+leaf*5)%leafSlots.length],p,dir,length,rise,droop,blade,.018*(wave(seed+11)-.5),5);
      }
    }

    // Side shoots connect the upper canopy to the skirt in overlapping clusters.
    for (let shoot=0; shoot<3; shoot++) {
      const key = leader*41+shoot*17;
      const base = shoot===0 ? mix(trunk,knee,.75) : mix(knee,tip,.20+.25*shoot);
      const heading = angle+(shoot%2 ? -.52 : .49)+.30*(wave(key)-.5);
      const end = polar(base,heading,(wide ? .23 : .19)*(.84+.27*wave(key+7)),.045+.024*wave(key+4));
      stem(bench,BARK,base,end,.007,.003);
      for (let leaf=0; leaf<5; leaf++) {
        const p = mix(base,end,.23+leaf*.16);
        const dir = heading+(leaf%2 ? -.75 : .75);
        addGardenLeaf(bench,leafSlots[(leader+shoot+leaf)%leafSlots.length],p,dir,
          .17+.047*wave(key+leaf*8),.025,.082,.046,.006,4);
      }
    }

    // Lower branchlets fill the skirt and keep the main stems visible near the ground.
    const shoulder = mix(trunk,knee,.79);
    for (const side of [-1,1]) {
      const heading = angle+side*.44;
      const end = polar(shoulder,heading,wide ? .29 : .17,wide ? -.004 : .058);
      stem(bench,BARK,shoulder,end,.009,.004);
      for (let leaf=0; leaf<4; leaf++) {
        const p = mix(shoulder,end,.31+leaf*.2);
        addGardenLeaf(bench,leaf%2 ? WAX : SHADE,p,heading+(leaf%2 ? .77 : -.69),
          wide ? .204 : .166,.049,.097,.046,.006,5);
      }
    }
  }

  for (let i=0; i<12; i++) {
    const angle = i*turnStep, r = (wide ? .32 : .25)*Math.sqrt((i+.3)/12);
    const base = polar(trunk,angle,r*.6,height*.26);
    const tip = polar(trunk,angle,r,height*(wide ? .81 : .95)-r*.34+.062*wave(i+52));
    stem(bench,BARK,base,tip,.009,.004);
    for (let j=0; j<5; j++) {
      const p = mix(base,tip,.52+j*.104);
      const dir = angle+(j%2 ? .78 : -.83);
      addGardenLeaf(bench,j%3===0 ? LIGHT : LEAF,p,dir,.15+.046*wave(i*4+j),.047,.063,.043,.005,4);
    }
  }
  return bench.finish();
}

export function snowyPairedShrubGeometry(mesh, archive, size) {
  return standingShrubGeometry(mesh, archive, size, (slot,points,normals)=>{
    if (!foliage.includes(slot)) return slot;
    const [x,y,z] = points[0].map((value,axis)=>(value+points[1][axis]+points[2][axis])/3);
    const up = normals.reduce((sum,n)=>sum+n[1]/Math.hypot(...n),0)/3;
    const patch = .14*Math.sin(x*5.7+z*2.9)+.12*Math.cos(z*5.3-x*2.2);
    const snow = .70*y/size.h+.24*Math.max(0,up)+patch;
    const layer = snow>.75 ? 3 : snow>.59 ? 2 : snow>.46 ? 1 : 0;
    return slot+layer*SHRUB_FROST;
  });
}
