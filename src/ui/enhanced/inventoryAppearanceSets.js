import { BARBARIAN_SET, setColours, appearanceSetFor, barbarianSetAvailable, selectAppearanceSet } from '../../characters/ownModels/barbarianSet.js';
import { t } from '../../systems/textManager.js';
import { charPixelRows } from '../../render/charPixelLayer.js';
import { CHAR_PIXEL_TIERS } from '../../systems/charPixel.js';
import { editorPreviewRaster } from './previewPixelation.js';
import { emcText } from './emcLanguage.js';

function make(tag, className) {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

export function inventorySetsButton(entity, expanded, onToggle) {
  if (!entity?.isPlayer || !barbarianSetAvailable()) return null;
  const button = make('button', 'act inventory-sets-toggle');
  button.type = 'button';
  button.textContent = t('inventory.appearanceSets.title', 'Sets');
  button.setAttribute('aria-expanded', String(expanded));
  button.onclick = onToggle;
  return button;
}

export function inventoryAppearanceSets({ entity, rig, pixelOverride, onPixels, view, onClose, onChange }) {
  const selected = appearanceSetFor(entity);
  const root = make('section', 'inventory-appearance-sets');
  const panel = make('div', 'inventory-set-list');
  const heading = make('h3', 'inventory-sets-heading');
  heading.textContent = t('inventory.appearanceSets.title', 'Sets');
  panel.append(heading);
  root.append(panel);
  const choices = [[null,t('inventory.appearanceSets.none','No set')],[BARBARIAN_SET,t('inventory.appearanceSets.barbarian','Barbarian')]];
  for (const [value,name] of choices) {
    const card = make('button','inventory-set-card');
    card.type='button';
    card.textContent=name;
    card.setAttribute('aria-pressed',String(value ? !!selected : !selected));
    card.onclick=()=>{
      if (Boolean(value) === Boolean(appearanceSetFor(entity))) return;
      selectAppearanceSet(value);
      onChange();
    };
    panel.append(card);
  }
  if (!selected) {root.classList.add('no-set');return {root};}
  const label=make('label','inventory-set-pixels');
  label.textContent=emcText('Пикселизация превью');
  const select=make('select','act');
  const rows=pixelOverride ?? charPixelRows('player');
  for(const [value,name] of CHAR_PIXEL_TIERS) select.add(new globalThis.Option(emcText(name),String(value)));
  if(![...select.options].some(o=>Number(o.value)===rows)) select.add(new globalThis.Option(emcText('Как в игре'),String(rows)));
  select.value=String(rows);
  label.append(select);
  const hero=make('figure','inventory-set-hero');
  const frame=make('div','inventory-set-stage');
  const canvas=make('canvas','inventory-set-preview');
  const caption=make('figcaption','inventory-set-caption');
  const name=make('span','inventory-set-title');
  name.textContent=choices[1][1];
  caption.append(name);
  const close = make('button','inventory-set-close');
  close.type = 'button';
  close.title = emcText('Закрыть');
  close.setAttribute('aria-label',emcText('Закрыть'));
  close.onclick = onClose;
  caption.append(close);
  const palette = make('div','inventory-set-palette');
  palette.setAttribute('role','group');
  palette.setAttribute('aria-label',emcText('Расцветка'));
  for (const [i,colour] of setColours.entries()) {
    const button = make('button','inventory-set-swatch');
    button.type = 'button';
    button.style.setProperty('--swatch',['#b19776','#815638','#42434a'][i]);
    button.title = emcText(['Бежевый','Коричневый','Чёрный'][i]);
    button.setAttribute('aria-label',button.title);
    button.setAttribute('aria-pressed',String(colour === selected));
    button.onclick = () => {
      if (colour === selected) return;
      selectAppearanceSet(colour);
      onChange();
    };
    palette.append(button);
  }
  panel.append(palette);
  frame.append(canvas);
  hero.append(caption,frame,label);
  root.append(hero);
  let source,pending;
  function paint(){
    if(!root.isConnected || !rig?.figure || !frame.clientHeight || !frame.clientWidth)return;
    if(!source){
      const image=rig.figure({yaw:view.yaw,height:1024,neutral:true,stableFrame:true,force:true});
      if(!image?.data || !rig.thirdMesh()?.ranges.some(r=>r.slot==='cuirass (pixal_barbarian_cuirass)'))return;
      source=document.createElement('canvas');
      source.width=image.width;source.height=image.height;
      source.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(image.data),image.width,image.height),0,0);
    }
    const scale=Math.min(frame.clientWidth/source.width,frame.clientHeight/source.height);
    const raster=editorPreviewRaster(frame.clientWidth, frame.clientHeight,Number(select.value),rig.figureFrameInfo?.(),window.innerHeight,window.devicePixelRatio||1);
    canvas.width=raster.width;canvas.height=raster.height;
    canvas.style.imageRendering=raster.pixelated?'pixelated':'auto';
    const w = source.width*scale*view.zoom*raster.width/frame.clientWidth;
    const h = source.height*scale*view.zoom*raster.height/frame.clientHeight;
    canvas.getContext('2d').drawImage(source,(raster.width-w)/2,(raster.height-h)/2+view.pan*raster.height,w,h);
  }
  function queuePaint(){cancelAnimationFrame(pending);pending=requestAnimationFrame(paint);}
  function zoomAt(factor,y) {
    const next=Math.max(.6,Math.min(3.5,view.zoom*factor));
    view.pan=y-(y-view.pan)*next/view.zoom;
    view.zoom=next;
    queuePaint();
  }
  frame.onwheel=e=>{
    e.preventDefault();
    const rect=frame.getBoundingClientRect();
    const delta=e.deltaY*(e.deltaMode===1?16:e.deltaMode===2?rect.height:1);
    zoomAt(Math.exp(-Math.max(-200,Math.min(200,delta))*.002),(e.clientY-rect.top)/rect.height-.5);
  };
  const pointers=new Map();
  frame.onpointerdown=e=>{
    if(e.button!==0) return;
    frame.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId,[e.clientX,e.clientY]);
  };
  frame.onpointermove=e=>{
    const last=pointers.get(e.pointerId);
    if(!last) return;
    const other=[...pointers].find(([id])=>id!==e.pointerId)?.[1];
    pointers.set(e.pointerId,[e.clientX,e.clientY]);
    if(other){
      const rect=frame.getBoundingClientRect();
      const old=Math.hypot(last[0]-other[0],last[1]-other[1]);
      if(old>1) zoomAt(Math.hypot(e.clientX-other[0],e.clientY-other[1])/old,
        ((e.clientY+other[1])/2-rect.top)/rect.height-.5);
    } else {
      view.yaw+=(e.clientX-last[0])*.012;
      view.pan+=(e.clientY-last[1])/Math.max(1,frame.clientHeight);
      source=undefined;
      queuePaint();
    }
  };
  frame.onlostpointercapture=frame.onpointercancel=frame.onpointerup=e=>pointers.delete(e.pointerId);
  select.onchange=()=>{onPixels(Number(select.value));queuePaint();};
  const observer=new ResizeObserver(queuePaint);
  observer.observe(frame);queuePaint();
  return {root,dispose(){observer.disconnect();cancelAnimationFrame(pending);}};
}
