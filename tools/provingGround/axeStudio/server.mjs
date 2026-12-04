import {createServer} from 'node:http';
import {readFile,writeFile,rename} from 'node:fs/promises';

import {fileURLToPath,pathToFileURL} from 'node:url';
import {randomUUID} from 'node:crypto';
import {defaults,values} from './parameters.mjs';
const local=n=>fileURLToPath(new URL(n,import.meta.url));
const host='127.0.0.1';
const packed=process.argv.includes('--snapshot');
const data=name=>new URL((packed?'./':'../../../.proving-ground/')+name,import.meta.url);
const clip=packed?'./idle2w.kf':'../../../Mods/Animations/Morrowind Animation Overhaul/Data Files/Meshes/Xbase_anim.kf';
async function read(name){try{return JSON.parse(await readFile(local(name),'utf8'));}catch(e){if(e.code!=='ENOENT')throw e;return null;}}
export const bundle=async(entry='./studio.mjs')=> (await (await import('esbuild')).build({entryPoints:[local(entry)],bundle:true,write:false,format:'esm',platform:'browser',plugins:[{name:'game-modules',setup(b){b.onResolve({filter:/^\/src\//},a=>({path:local('../../..'+a.path)}));}}],logLevel:'silent'})).outputFiles[0].contents;
const routes=new Map([['/',['text/html; charset=utf-8','./studio.html']],['/rig',['application/json',data('axe-studio-rig.json')]],['/__art-study.kf',['application/octet-stream',clip]]]);
function finite(v,n){return Array.isArray(v)&&v.length===n&&v.every(Number.isFinite);}
function validGrip(g){return g==null||typeof g.two==='boolean'&&Number.isFinite(g.span)&&g.span>=0&&g.span<=62&&Number.isFinite(g.station)&&g.station<=32.001&&g.station-g.span>=-30.001&&Number.isFinite(g.roll)&&finite(g.relative?.a,9)&&finite(g.relative?.t,3);}
function valid(p){return p?.format===3&&p.base&&p.joints&&validGrip(p.grip)&&Object.keys(p.joints).length<=256&&Object.entries(p.joints).every(([id,t])=>/^\d+$/.test(id)&&finite(t.rotation,9)&&finite(t.translation,3)&&Number.isFinite(t.scale))&&(!p.weapon||finite(p.weapon.a,9)&&finite(p.weapon.t,3));}
export function serve(port=packed?5377:5378,targetName=data('axe-user-pose-v3.json')){
 const origin='http://'+host+':'+port,target=local(targetName);
 return createServer(async(req,res)=>{
 try{
  if(req.headers.host!==host+':'+port||(req.headers.origin&&req.headers.origin!==origin)){res.writeHead(403);return res.end();}
  res.setHeader('Cache-Control','no-store');
  if(req.method==='GET'){
   if (!packed && req.url==='/shields') {
    const [axe, shields] = await Promise.all([readFile(local('./studio.html'),'utf8'),readFile(local('./shields.html'),'utf8')]);
    res.setHeader('Content-Type','text/html; charset=utf-8');
    return res.end(shields.replace('<!-- studio styles -->',axe.match(/<style>[\s\S]*?<\/style>/)[0]));
   }
   if (!packed && req.url==='/shields.js') {
    res.setHeader('Content-Type','text/javascript');
    return res.end(await bundle('./shields.mjs'));
   }
   if(routes.has(req.url)){const [type,file]=routes.get(req.url);res.setHeader('Content-Type',type);return res.end(await readFile(local(file)));}
   if(req.url==='/studio.js'){res.setHeader('Content-Type','text/javascript');return res.end(packed?await readFile(local('./studio.js')):await bundle());}
   if(req.url==='/state'){

    const saved=await read(targetName);res.setHeader('Content-Type','application/json');
    return res.end(JSON.stringify({saved:saved??await read('./artist-pose.json'),defaults}));
   }
  }
  if (!packed && req.method==='POST' && req.url==='/shield-data' && req.headers.origin===origin && req.headers['content-type']==='application/json') {
   let body='';for await(const chunk of req){body+=chunk;if(body.length>16000){res.writeHead(413);return res.end();}}
   const { action,args }=JSON.parse(body);
   if(!['catalog','mesh','save'].includes(action)){res.writeHead(400);return res.end('Unknown shield action');}
   const relay=(name,payload)=>fetch('http://localhost:5310/__lab/command',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({command:'shield-'+name,args:payload})});
   let response=await relay(action,action==='mesh'?{...args,workshopBaseline:true}:args),result=await response.json();
   if(action==='save'&&result.error==='Сначала выбери щит'){
    const restored=await relay('select',{id:args.id,workshopBaseline:true});
    if(restored.ok){response=await relay(action,args);result=await response.json();}
   }
   res.writeHead(response.status,{'Content-Type':'application/json'});
   return res.end(JSON.stringify(result));
  }
  if(req.method==='POST'&&req.url==='/save'&&req.headers.origin===origin&&req.headers['content-type']==='application/json'){
   let body='';for await(const chunk of req){body+=chunk;if(body.length>64000){res.writeHead(413);return res.end();}}
   const payload=JSON.parse(body);if(!valid(payload)){res.writeHead(400);return res.end('Повреждённая поза');}
   const tmp=target+'.'+randomUUID()+'.tmp';await writeFile(tmp,JSON.stringify({...payload,base:values(payload.base)},null,2)+'\n');await rename(tmp,target);return res.end('ok');
  }
  res.writeHead(404);res.end();
 }catch(e){console.error(e.message);res.writeHead(500);res.end(e.message);}
}).listen(port,host,()=>console.log(origin));
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)serve();
