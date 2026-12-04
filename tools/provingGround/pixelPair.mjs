import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { PNG } from 'pngjs';

// Keep separate recursion guards and pixel targets for the two implementations.
// All game callers (including the flame's direct pixelWorldDraw call) go through
// the same module URL. Both versions render the very same live meshes and clock.
export async function installPixelPair(page, directory, candidateDirectory = null) {
  const path = '/src/render/';
  const hashes = {reference:{}, current:{}};
  for (const version of ['reference','current']) {
    for (const name of ['worldPixelLayer','charPixelLayer']) {
      const file = name+'.js';
      const sourceDirectory = version === 'reference' ? directory : candidateDirectory;
      const location = sourceDirectory ? join(sourceDirectory,file) : new URL('../../src/render/' + file, import.meta.url);
      let source = await readFile(location, 'utf8');
      hashes[version][file] = createHash('sha256').update(source).digest('hex');
      if (name==='worldPixelLayer') {
        if (!source.includes('./charPixelLayer.js')) throw Error('Missing pixel layer import');
        source=source.replace('./charPixelLayer.js','./__'+version+'_charPixelLayer.js');
      }
      await page.route('**'+path+'__'+version+'_'+file,route=>route.fulfill({contentType:'application/javascript',body:source}));
    }
  }
  const methods=['worldPixelActive','withFixturePixelTarget','pixelWorldDraw','pixelWorldMesh','pixelWorldTerrain','pixelWorldSnow'];
  const body=[
    "import * as current from './__current_worldPixelLayer.js';",
    "import * as reference from './__reference_worldPixelLayer.js';",
    "let active = current;",
    "window.__perfSetPixelPass = name => { window.__perfPixelReference = name === 'reference'; active = window.__perfPixelReference ? reference : current; };",
    ...methods.map(method=>method === 'withFixturePixelTarget'
      ? 'export const withFixturePixelTarget = (r,draw) => active.withFixturePixelTarget ? active.withFixturePixelTarget(r,draw) : draw();'
      : 'export const '+method+' = (...args) => active.'+method+'(...args);'),
  ].join('\n');
  await page.route(/\/src\/render\/worldPixelLayer\.js(?:\?|$)/,route=>route.fulfill({contentType:'application/javascript',body}));
  // Body callers import the character pass directly, outside the world layer.
  const character = [
    "export * from './__current_charPixelLayer.js';",
    "import {drawPixelatedCharacters as current} from './__current_charPixelLayer.js';",
    "import {drawPixelatedCharacters as reference} from './__reference_charPixelLayer.js';",
    "export function drawPixelatedCharacters(...args) { window.__perfCheckActor?.(args,reference,current); return (window.__perfPixelReference ? reference : current)(...args); }"
  ].join('\n');
  await page.route(/\/src\/render\/charPixelLayer\.js(?:\?|$)/,route=>route.fulfill({contentType:'application/javascript',body:character}));
  return hashes;
}

// End-of-run lab frame only. The drawing callback sees exactly the same live
// armour, posed vertices, camera and lights throughout this synchronous replay.
export function compareActorPixels() {
  return new Promise((resolve,reject) => {
    const timeout = setTimeout(() => { delete window.__perfCheckActor; reject(Error('No player mesh submitted')); },10000);
    window.__perfCheckActor = (args,reference,current) => {
      if (!args[1].some(d=>d.mesh===window.__perfArm.thirdMesh())) return;
      delete window.__perfCheckActor;
      clearTimeout(timeout);
      const gl = args[0].gl;
      const oldColor = gl.getParameter(gl.COLOR_CLEAR_VALUE);
      const scissor = gl.isEnabled(gl.SCISSOR_TEST), depth = gl.getParameter(gl.DEPTH_WRITEMASK);
      try {
        const [x,y,w,h]=gl.getParameter(gl.VIEWPORT);
        const type=gl.getParameter(gl.IMPLEMENTATION_COLOR_READ_TYPE);
        const ArrayType=type===gl.FLOAT ? Float32Array : type===gl.HALF_FLOAT ? Uint16Array : Uint8Array;
        if (![gl.UNSIGNED_BYTE,gl.FLOAT,gl.HALF_FLOAT].includes(type)) throw Error('Unsupported framebuffer type '+type);
        function capture(draw) {
          gl.disable(gl.SCISSOR_TEST);
          gl.depthMask(true);
          gl.clearColor(.25,0,.25,1);
          gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
          gl.depthMask(depth);
          if (scissor) gl.enable(gl.SCISSOR_TEST);
          if (draw) draw(...args);
          const rgba=new ArrayType(w*h*4);
          gl.readPixels(x,y,w,h,gl.RGBA,type,rgba);
          return rgba;
        }
        function differences(a,b) {
          let count=0;
          for(let i=0;i<a.length;i+=4) if(a[i]!==b[i]||a[i+1]!==b[i+1]||a[i+2]!==b[i+2]||a[i+3]!==b[i+3]) count++;
          return count;
        }
        const empty=capture(null), before=capture(reference);
        resolve({width:w,height:h,rows:args[2],draws:args[1].length,visible:differences(before,empty),
          difference:differences(before,capture(current)),repeat:differences(before,capture(reference))});
      } catch(error) {reject(error);}
      finally {
        gl.clearColor(...oldColor);gl.depthMask(depth);
        if (scissor) gl.enable(gl.SCISSOR_TEST); else gl.disable(gl.SCISSOR_TEST);
      }
    };
  });
}

export async function compareFrozenView(page, folder, view) {
  await page.evaluate(()=>window.__pg.freeze());
  try {
    // Allow the callback already scheduled on the real clock to enter the manual queue.
    await page.waitForFunction(() => {
      const previousFrame = window.__frame;
      window.__pg.step(1);
      return window.__frame > previousFrame;
    }, null, {polling:50, timeout:10000});
    const images=await page.evaluate(()=>{
      const canvas=window.__renderer.gl.canvas;
      window.__pg.step(2);
      const results=[];
      for(const version of ['reference','reference','current','current','reference']) {
        window.__perfSetPixelPass(version);
        const frame=window.__frame;
        window.__pg.step(1,0);
        if (window.__frame<=frame) throw Error('No game frame was rendered on the fixed clock');
        results.push(canvas.toDataURL('image/png').split(',')[1]);
      }
      return results;
    });
    const buffers=images.map(image=>Buffer.from(image,'base64'));
    const decoded=buffers.map(bytes=>PNG.sync.read(bytes));
    const diff=(a,b)=>{
      if (a.width!==b.width || a.height!==b.height) throw Error('Framebuffer size changed');
      let count=0;
      for(let i=0;i<a.data.length;i+=4) if(a.data.readUInt32LE(i)!==b.data.readUInt32LE(i)) count++;
      return count;
    };
    const [first,ref,candidate,repeat,back]=decoded;
    await writeFile(join(folder,view+'-reference.png'),buffers[1]);
    await writeFile(join(folder,view+'-current.png'),buffers[2]);
    let nonUniform=false;
    for (let i=4;i<ref.data.length;i+=4) {
      if (ref.data.readUInt32LE(i)!==ref.data.readUInt32LE(0)) { nonUniform=true; break; }
    }
    return {view,width:ref.width,height:ref.height,nonUniform,referenceRepeat:diff(first,ref),difference:diff(ref,candidate),
      candidateRepeat:diff(candidate,repeat),reverseDifference:diff(repeat,back)};
  } finally { await page.evaluate(()=>{window.__perfSetPixelPass('current');window.__pg.release();}); }
}
