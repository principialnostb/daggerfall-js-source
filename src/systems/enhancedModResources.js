import { modDiagnostics } from './modDiagnostics.js';
import { appStorage } from './appStorage.js';
import { MOD_PACKS, packForPath } from './enhancedModCatalog.js';
const DB = 'dfo-enhanced-resources-v1';
const urls = new Map();
const records = new Map();
const bundled = new Map();
const registeredPatterns = new Map();
let database, pending;
const desktopPack = new Map();
// Manifests are immutable after mount. Each list shares its path strings with desktopPack
// and keeps manifest order, including distinct spellings of the same file.
const desktopFolders = new Map();
function indexDesktopPath(path) {
  const categoryEnd = path.indexOf('/', 'Mods/'.length);
  const folderEnd = categoryEnd < 0 ? -1 : path.indexOf('/', categoryEnd + 1);
  if (folderEnd < 0) return;
  const key = path.slice('Mods/'.length, folderEnd).toLowerCase();
  let paths = desktopFolders.get(key);
  if (!paths) desktopFolders.set(key, paths = []);
  paths.push(path);
}

// Narrow the scan only when every alternative requires the same literal ASCII package
// folder. Broad globs, mixed packages and custom alternations use the full manifest.
const packageGlob = /^Mods\/([a-z0-9 .'_()-]+\/[a-z0-9 .'_()-]+)\/(?:[^,{}]|\{[^{}]*\})*$/i;
function desktopGlobPaths(patterns, prefix) {
  if (!/^(?:\.\.\/)*$/.test(prefix)) return desktopPack.keys();
  let key;
  for (const pattern of patterns) {
    if (!pattern.startsWith(prefix)) return desktopPack.keys();
    const match = packageGlob.exec(pattern.slice(prefix.length));
    if (!match) return desktopPack.keys();
    const next = match[1].toLowerCase();
    if (key !== undefined && key !== next) return desktopPack.keys();
    key = next;
  }
  return desktopFolders.get(key) ?? [];
}
export const desktopEmcResource = (path) => desktopPack.get(path);
export let resourceError = '';
export let resourcesChanged = false;
const stateKey = 'enhanced-mod-groups-v1';
const read = key => { try { return JSON.parse(appStorage()?.getItem(key) || '{}'); } catch { return {}; } };
const write = (key, value) => { const storage=appStorage(); if (!storage) throw new Error('Хранилище недоступно.'); storage.setItem(key,JSON.stringify(value)); };
const disabled = read(stateKey);
const removedKey = 'enhanced-mod-removed-v1';
const removed = read(removedKey);
export const modGroupEnabled = id => disabled[id] !== false;
export const modResourceAllowed = path => {
  const pack=packForPath(path);
  return !pack || (modGroupEnabled(pack.group) && removed[pack.id] !== true);
};
// The manifest is immutable after mounting. Keep its identity out of every per-actor cache key.
let desktopManifestKey = '';
async function manifestKey(paths) {
  const json = JSON.stringify(paths);
  if (!globalThis.crypto?.subtle) return json;
  try {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(json));
    return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return json;
  }
}
let presentationRevision = 0;
export const noteModPresentationChanged = () => { presentationRevision++; };
export const modResourceSignature = () => JSON.stringify([
  presentationRevision,
  Object.entries(disabled).filter(([,value])=>value===false).sort(),
  Object.entries(removed).filter(([,value])=>value===true).sort(),
  desktopManifestKey,
  [...records.values()].map(pack=>[pack.id,pack.revision||0]).sort(),
]);

// The mod settings keep their answers by generation; a group switch moves the answers enabledModValue gives.
let groupsVersion = 0;
export const modGroupsVersion = () => groupsVersion;
export function setModGroupEnabled(id, enabled) { const next={...disabled,[id]:enabled}; write(stateKey,next); Object.assign(disabled,next); resourcesChanged=true; groupsVersion++; }
export function initEnhancedModResources() {
  if (pending) return pending;
  pending=(async()=>{
    if (globalThis.daggerShell?.testEmc) {
      try {
        const manifest = await fetch('dagger://game/test-emc', { cache: 'no-store' });
        if (!manifest.ok) throw new Error('EMC manifest HTTP ' + manifest.status);
        {
          const payload = await manifest.json();
          if (!Array.isArray(payload) || payload.some(name => typeof name !== 'string' || !name.startsWith('Mods/'))) throw new Error('Invalid EMC resource list');
          const stablePaths = manifest.headers?.get('X-DFO-EMC-Paths') === '1';
          const keyForManifest = await manifestKey(payload);
          payload.forEach((name, index) => {
            const key = stablePaths ? 'file/' + name.split('/').map(encodeURIComponent).join('/') : index;
            if (!desktopPack.has(name)) indexDesktopPath(name);
            desktopPack.set(name, 'dagger://game/test-emc/' + key);
          });
          desktopManifestKey = keyForManifest;
          modDiagnostics.record({ level: payload.length ? 'info' : 'warn', phase: 'emc', action: 'emc-mounted', details: { files: payload.length, stablePaths } });
        }
      } catch (error) { modDiagnostics.record({ level: 'error', phase: 'emc', action: 'emc-mount-failed', message: String(error) }); }
    }
    if (!globalThis.indexedDB) return;
    database=await new Promise((resolve,reject)=>{
      const request=indexedDB.open(DB,1);
      request.onupgradeneeded=()=>request.result.createObjectStore('packs',{keyPath:'id'});
      request.onsuccess=()=>resolve(request.result);
      request.onerror=()=>reject(request.error);
    });
    const packs=await new Promise((resolve,reject)=>{
      const request=database.transaction('packs').objectStore('packs').getAll();
      request.onsuccess=()=>resolve(request.result); request.onerror=()=>reject(request.error);
    });
    for(const pack of packs){
      records.set(pack.id,pack);
      for(const file of pack.files) urls.set(file.path,URL.createObjectURL(file.blob));
    }
  })().catch(error=>{resourceError=String(error?.message||error);});
  return pending;
}
export function globPattern(pattern) {
  let source='';
  for(let i=0;i<pattern.length;i++){
    const c=pattern[i];
    if(c==='*' && pattern[i+1]==='*') {i++; if(pattern[i+1]==='/'){i++;source+='(?:.*/)?';}else source+='.*';}
    else if(c==='*')source+='[^/]*';
    else if(c==='?')source+='[^/]';
    else if(c==='{')source+='(?:';
    else if(c==='}')source+=')';
    else if(c===',')source+='|';
    else source+=c.replace(/[.()+^$|[\]\\]/g,'\\$&');
  }
  return new RegExp('^'+source+'$','i');
}
export function modResourceGlob(patterns, original) {
  const list=Array.isArray(patterns)?patterns:[patterns];
  const matchers=list.map(globPattern);
  for (const pattern of list) {
    registeredPatterns.set(pattern, globPattern(pattern.slice(pattern.indexOf('Mods/'))));
  }
  const prefix=list[0].slice(0,list[0].indexOf('Mods/'));
  const originalKeys = Object.keys(original);
  for(const path of originalKeys){
    const pack=packForPath(path);
    if(pack){
      if(!bundled.has(pack.id))bundled.set(pack.id,new Set());
      bundled.get(pack.id).add(path.slice(path.toLowerCase().indexOf('/mods/')+1).toLowerCase());
    }
  }
  // Overrides compare paths case-insensitively. Preserve the old delete-and-append
  // order (the last spelling wins) without scanning the entire result for every file.
  const overrides = new Map();
  for (const source of [urls, desktopPack]) {
    const paths = source === desktopPack ? desktopGlobPaths(list, prefix) : source.keys();
    for (const path of paths) {
      const full = prefix + path;
      if (!matchers.some(re => re.test(full))) continue;
      const folded = full.toLowerCase();
      overrides.delete(folded);
      overrides.set(folded, [full, source.get(path)]);
      const pack = desktopPack.has(path) ? packForPath(full) : null;
      if (pack) {
        if (!bundled.has(pack.id)) bundled.set(pack.id, new Set());
        bundled.get(pack.id).add(path.toLowerCase());
      }
    }
  }
  const result = { ...original };
  if (overrides.size) {
    for (const key of originalKeys) if (overrides.has(key.toLowerCase())) delete result[key];
    for (const [path, url] of overrides.values()) result[path] = url;
  }
  if (Object.values(removed).includes(true)) {
    for (const path of Object.keys(result)) {
      const pack = packForPath(path);
      if (pack && removed[pack.id] === true) delete result[path];
    }
  }
  return result;
}
export function modPackState(id) {
  const builtIn = bundled.get(id) ?? new Set();
  const matchers = [...registeredPatterns.values()];
  const imported = [];
  for (const row of records.values()) {
    for (const file of row.files) {
      if (packForPath('/' + file.path)?.id === id && matchesModLoader(file.path, matchers)) imported.push(file.path);
    }
  }
  const state = resourceConnectionState({ count: imported.length ? combinedModFileCount(builtIn, imported) : builtIn.size, removed: removed[id] === true });
  return { ...state, imported: state.connected && imported.length > 0, bundled: state.connected && builtIn.size > 0 };
}
export const modGroupReady = id => modGroupEnabled(id) && MOD_PACKS.filter(pack=>pack.group===id).every(pack=>modPackState(pack.id).connected);
export function resourceConnectionState({ count = 0, removed = false } = {}) {
  return removed ? { connected: false, count: 0 } : { connected: count > 0, count };
}
export function combinedModFileCount(builtIn, imported) {
  return new Set([...builtIn, ...imported].map((path) => path.toLowerCase())).size;
}
const matchesModLoader = (path, matchers = [...registeredPatterns.values()]) => matchers.some((re) => re.test(path));
export function normalizeModFiles(pack, files) {
  const marker=pack.folder.toLowerCase()+'/';
  const accepted=[];
  for(const file of files){
    let path=(file.webkitRelativePath||file.name).replaceAll('\\','/');
    const at=path.toLowerCase().indexOf(marker);
    if (at >= 0) path = path.slice(at + marker.length);
    else if (!/^(?:Data Files|Meshes|Textures|00 Core)\//i.test(path)) path = path.slice(path.indexOf('/') + 1);
    if(path.split('/').some(p=>p==='..')||! /\.(kf|nif|dds|tga|esp)$/i.test(path))continue;
    accepted.push({path:'Mods/'+pack.folder+'/'+path,blob:file});
  }
  if(!accepted.length)throw new Error('В выбранной папке нет поддерживаемых ресурсов. Выберите распакованную папку мода.');
  return accepted.sort((a,b)=>a.path.localeCompare(b.path));
}
async function commitPack(id,value){
  await initEnhancedModResources();
  if(!database)throw new Error(resourceError||'Хранилище ресурсов недоступно.');
  await new Promise((resolve,reject)=>{
    const tx=database.transaction('packs','readwrite'); const store=tx.objectStore('packs');
    if(value)store.put(value);else store.delete(id);
    tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
  });
  if(value)records.set(id,value);else records.delete(id);
  resourcesChanged=true;
}
export async function attachModFolder(id,files){
  const pack=MOD_PACKS.find(p=>p.id===id); if(!pack)throw new Error('Неизвестная модификация.');
  const assets=normalizeModFiles(pack,files);
  const matchers = [...registeredPatterns.values()];
  const compatible = assets.filter((file) => matchesModLoader(file.path, matchers));
  if(!compatible.length)throw new Error('Структура папки не соответствует загрузчику. Выберите корневую папку распакованного мода.');
  for(const asset of compatible){
    const bytes=new Uint8Array(await asset.blob.slice(0,80).arrayBuffer());
    if(/\.(nif|kf)$/i.test(asset.path)){
      const header=new TextDecoder().decode(bytes);
      if(!/^(NetImmerse|Gamebryo) File Format/.test(header))throw new Error('Неверный формат: '+asset.path);
    }
    if(/\.dds$/i.test(asset.path) && String.fromCharCode(...bytes.slice(0,4))!=='DDS ')throw new Error('Неверная DDS-текстура: '+asset.path);
  }
  if(pack.group==='bodies' && (!compatible.some(f=>/\.nif$/i.test(f.path)) || !compatible.some(f=>/\.(dds|tga)$/i.test(f.path)))){
    if(pack.id!=='gauntlets')throw new Error('Для этого мода нужны модели и соответствующие текстуры.');
  }
  await commitPack(id,{id,revision:Date.now(),files:compatible});
  const next = {...removed}; delete next[id]; write(removedKey,next); delete removed[id];
}
export async function removeModResources(id){
  if(!MOD_PACKS.some(pack => pack.id === id))throw new Error('Неизвестная модификация.');
  // Disconnect built-in URLs without touching the owner's source files.
  await commitPack(id,null);
  const next = {...removed,[id]:true};
  write(removedKey,next); Object.assign(removed,next);
}
