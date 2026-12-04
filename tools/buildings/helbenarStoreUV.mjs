// Same slot order, wrapped gutters and vertical origin as helbenar_surfaces.py.
const slots = ['front','back','side','frontArt','sideArt','plaster','brick','stone',
  'wood','shingles','corners','backArt'];
export function storeUV(name,x,y) {
  const index=slots.indexOf(name);
  if(index<0)throw Error('Unknown Helbenar material '+name);
  return [((index%4)*1024+4+x*(1016/1024))/4096,
    1-(Math.floor(index/4)*1024+4+y*(1016/1024))/3072];
}
