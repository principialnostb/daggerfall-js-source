import {readFile,writeFile,rename} from 'node:fs/promises';
import equip from './equip.mjs';
export async function capture(page,output){
 const file=name=>new URL(name,import.meta.url);
 await page.addScriptTag({type:'module',content:await readFile(file('../kit.js'),'utf8')});
 await page.waitForFunction(()=>window.__pgKit);
 const step=n=>page.evaluate(n=>window.__pg.step(n),n);
 const kit=(fn,...args)=>page.evaluate(([f,a])=>window.__pgKit[f](...a),[fn,args]);
 await page.evaluate(()=>{window.__axeExportTextures=t=>window.__axeTextures=t;});
 await equip({page,step,kit});
 const data=await page.evaluate(async()=>{
  const {fpArm}=await import('/src/combat/fpArm.js');
  const a=window.__stockAxeAssembly;
  const subset=(o,keys)=>Object.fromEntries(keys.filter(k=>o[k]!=null).map(k=>[k,o[k]]));
  const textures={};
  const pieces=fpArm.thirdMesh().ranges.filter(r=>!r.hidden).map(r=>{
   const p=r.piece,out=subset(p,['kind','slot','indices','uvs','source','sourceNormals','hang','mirrored','attachRef','boneOffset','colors','material']);
   if(p.batch)out.batch=subset(p.batch,['positions','normals','skin']);
   out.texture=r.textureFile;
   if(out.texture&&!textures[out.texture]){
    const m=window.__axeTextures.get(out.texture)?.image?.mips?.[0];
    if(m?.rgba){const c=document.createElement('canvas');c.width=m.width;c.height=m.height;const ctx=c.getContext('2d');ctx.putImageData(new ImageData(new Uint8ClampedArray(m.rgba),m.width,m.height),0,0);textures[out.texture]=c.toDataURL('image/png');}
   }
   return out;
  });
  if(!pieces.some(p=>p.slot==='betterBodies')||!pieces.some(p=>p.slot==='weapon')||!Object.keys(textures).length)throw Error('Incomplete character');
  return JSON.stringify({nodes:[...a.skeleton.nodes],names:[...a.skeleton.byName],pieces,textures},(k,v)=>ArrayBuffer.isView(v)?Array.from(v):v);
 });
 const tmp=output+'.'+process.pid+'.tmp';await writeFile(tmp,data);await rename(tmp,output);console.log('Character ready',data.length);
}

// Vite hook confined to the lab process. Read the resolved texture table at the player draw.
export function capturePlugin(){
 return {name:'axe-studio-capture',enforce:'pre',transform(code,id){
  if(id.replaceAll('\\','/').endsWith('/src/formats/morrowind/mwCloakFit.js')){
   const seat='if (tuneSeat) move = workshopShieldSeat';
   return code.replace(seat,'if (tuneSeat && !globalThis.__shieldStudioOldMount) move = workshopShieldSeat');
  }
  if(!id.replaceAll('\\','/').endsWith('/src/combat/fpArm.js'))return;
  const anchor='lastThirdModel = model;';
  if(!code.includes(anchor))throw Error('Player texture capture no longer matches fpArm');
  return code.replace(anchor,anchor+" if(who==='player') globalThis.__axeExportTextures?.(t.textures);");
 },configureServer(server){
  server.middlewares.use('/__axe-probe',(_req,res)=>{res.setHeader('Content-Type','text/html');res.end('<!doctype html><title>Character export</title>');});
 }};
}

export async function captureSeed(){
 const settings=JSON.parse(await readFile(new URL('./wardrobe.json',import.meta.url),'utf8'));
 return Object.fromEntries(Object.entries(settings).map(([key,value])=>[key,JSON.stringify(value)]));
}
