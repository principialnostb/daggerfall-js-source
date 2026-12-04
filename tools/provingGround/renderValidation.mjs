import {distanceRouteError} from './distanceRoute.mjs';
import {assessRouteCoverage,optionalPaths} from './routeCoverage.mjs';
import { WORLD_PIXEL_DEFAULTS } from '../../src/systems/worldPixelConfig.js';
import { frameCapRate } from '../../src/systems/frameCap.js';
/** Detect when a selected animation silently fell back to archive data, even on a native URL. */
export function animationAssetFailure(message) {
  const prefix = '[mod-diagnostics] ';
  if (!message.startsWith(prefix)) return null;
  let event;
  try {
    event = JSON.parse(message.slice(prefix.length));
  } catch {
    return null;
  }
  if (event?.level !== 'error' || event.action !== 'animation-clip-load-failed') return null;
  return [event.modId, event.resource, event.details?.rig].filter(Boolean).join(' / ') + ' (animation load failed)';
}

export const requiredSources = Object.freeze([
  'src/scenes/world.js', 'src/render/renderer.js', 'src/combat/fpArm.js', 'src/render/shadowPass.js',
  'src/render/characterTriangles.js', 'src/scenes/dataSource.js', 'src/formats/morrowind/mwTextureClient.js', 'src/combat/arrowFlight.js', 'src/scenes/droppedLoot.js',
  'src/scenes/homeYards.js', 'src/scenes/pixelBuild.js', 'src/player/collider.js',
  'src/render/staticBatch.js', 'src/render/lightClusters.js', 'src/render/windowLight.js',
  'src/formats/morrowind/mwRigClip.js', 'src/formats/morrowind/mwPackedClipKeys.js', 'src/formats/morrowind/mwNifFile.js',
  'src/formats/morrowind/mwCloakFit.js', 'src/formats/morrowind/mwFirstPerson.js', 'src/characters/bodyMotion/freshReturn.js',
  'src/formats/morrowind/mwSkin.js', 'src/characters/cloakPreparation.js', 'src/characters/hairPreparationClient.js',
]);

// Admission criteria for an installed EMC/steel route. The game owns settings and draw decisions.
export function equippedBodyErrors(submission) {
  const errors = [], source = submission?.betterBodiesSource;
  const wears = (slots, piece) => slots?.some(slot => slot.endsWith('(daggerfall_steel_' + piece + ')'));
  if (!steelParts.every(piece => submission?.worn?.some(item => wears(item.dressed, piece)))) errors.push('Missing equipped steel armour after route');
  if (![source?.model, source?.skin].every(url => typeof url === 'string' && url.startsWith('/__installed_emc/')) ||
      ![source?.modelBytes, source?.skinBytes].every(file => file?.bytes > 0 && file.signature && /^[a-f0-9]{64}$/.test(file.sha256))) {
    errors.push('Selected Better Bodies mesh or skin is not valid installed EMC data');
  }
  if (submission?.camera !== 'third' || !(submission.draws > 0) || !submission.texturedSlots?.includes('betterBodies') ||
      !steelParts.every(piece => wears(submission.texturedSlots, piece))) errors.push('Incomplete submitted third-person body, steel geometry or decoded materials');
  return errors;
}

export function chooseValidation(value, installed, armourOnly) {
  const policy=value ?? (installed && armourOnly ? 'installed-emc' : 'diagnostic');
  if (!['installed-emc','diagnostic'].includes(policy)) throw Error('--validation expects installed-emc or diagnostic');
  return policy;
}

export async function readRenderSettings(referenceKeys=[]) {
  const {getPref,PREF_DEFAULTS}=await import('/src/systems/uiPrefs.js');
  const {frameCapFps}=await import('/src/systems/frameCap.js');
  const {effectiveSettings}=await import('/src/systems/settings/settings.js');
  const {landViewRead}=await import('/src/world/landView.js');
  const {charPixelRows}=await import('/src/render/charPixelLayer.js');
  const keys=Object.keys(PREF_DEFAULTS).filter(k=>/^(?:morrowind|charPixel|worldPixel|mw|modelCustomization|retro|shadow|enhanced|landView|terrain|grass|weather|water)/i.test(k));
  for(const k of [...referenceKeys,'charPixelFp','charPixelPlayer','charPixelNpc','worldPixelLandscape','worldPixelObjects','morrowindThirdPersonOnly'])if(!keys.includes(k))keys.push(k);
  const storedPrefs=JSON.parse(localStorage.getItem('dagger.ui.v1')||'{}');
  const modProfile=JSON.parse(localStorage.getItem('enhanced-mod-profile-v1')||'{}');
  return {prefs:Object.fromEntries(keys.map(k=>[k,getPref(k)??null])),
    storedPrefs:Object.fromEntries(referenceKeys.map(k=>[k,storedPrefs[k]??null])),modProfile,cap:frameCapFps(),
    video:effectiveSettings().Video,landViewDistance:landViewRead(),charPixelRows:Object.fromEntries(['fp','player','npc'].map(k=>[k,charPixelRows(k)])),
    browser:{dpr:devicePixelRatio,width:innerWidth,height:innerHeight},shell:!!window.daggerShell,framesLifted:!!window.daggerShell?.framesLifted};
}

// Match the chosen, playing animation to bytes actually served by the installed pack, not to a module's URL table.
const modPath = value => typeof value==='string' ? value.replaceAll('\\','/').toLowerCase().match(/(?:^|\/)(mods\/animations\/.+\.kf)$/)?.[1] : undefined;
const steelParts=['helm','left_pauldron','right_pauldron','cuirass','gauntlets','greaves','boots'];
const wearsPart=(slots,part)=>slots?.some(slot=>slot?.endsWith('(daggerfall_steel_'+part+')'));

export function rowValidation(camera,edges,submission,options) {
  const {files=[],walking=false,weapon=null}=options;
  const reasons=[];
  const served=new Set(files.map(modPath).filter(Boolean));
  if(!['first','third'].includes(camera) || edges.some(e=>!e?.ready||e.view!==camera))reasons.push('wrong camera or rig not ready');
  if(!submission || submission.camera!==camera || !(submission.frames>0 && submission.submissions>0 && submission.draws>0))reasons.push('no measured player mesh submission in requested camera');
  if(!edges.length || edges.some(e=>!e?.skeleton || !e.posedGroup))reasons.push('no active skeleton or pose');
  const active=edges.map(e=>e?.action || e?.movement || e?.idle).map(modPath).filter(Boolean);
  if(!active.some(p=>served.has(p)))reasons.push('active animation not traced to served EMC KF');
  if(walking && !edges.some(e=>e?.movement))reasons.push('no locomotion clip during walk');
  if(!Array.isArray(submission?.worn) || !steelParts.every(key=>submission.worn.some(w=>wearsPart(w.dressed,key))))reasons.push('incomplete worn steel set');
  const slots=submission?.texturedSlots??[];
  if(weapon && !slots.some(slot=>/^weapon(?:$|[ (])/i.test(slot)))reasons.push('readied requested weapon missing on submitted mesh');
  if(camera==='third'){
    if(!slots.includes('betterBodies')||!steelParts.every(id=>wearsPart(slots,id)))reasons.push('no decoded Better Bodies and seven steel items on submitted third-person mesh');
  }else if(camera==='first'){
    const hand=submission?.handState;
    if(!hand?.drew || hand.reason!=='morrowind-model-drew' || hand.sheathed!==false || hand.gate?.armActive!==true)reasons.push('first-person weapon draw gate did not draw the readied Morrowind rig');
    if(!slots.some(x=>/hand|gauntlet/i.test(x))||!slots.some(x=>/^weapon(?:$|[ (])/i.test(x)))reasons.push('no submitted textured first-person hand and weapon');
  }
  return {status:reasons.length?'rejected':'verified',reasons};
}

export function reportValidation(report) {
  const reasons=[];
  const scope={scenes:report.scene?[report.scene]:[],cameras:[],runtime:'isolated Chromium',desktopFrameRateVerified:false,wholeGameVerified:false,rows:[]};
  if (report.cloakFitReference) scope.cloakPreparation = 'forced local fallback';
  if(report.validationPolicy!=='installed-emc')return {version:2,status:'diagnostic',scope,reasons:['isolated diagnostic configuration']};
  if(!Array.isArray(report.substitutions) || report.substitutions.length || report.baseline || report.extraNpcCounts || report.poseShadowComparison || report.flatReference || report.pixelSources)reasons.push('missing native scene provenance or active geometry/actor substitution');
  if(!Array.isArray(report.requiredPaths) || !report.requiredPaths.every(k=>optionalPaths.includes(k)))reasons.push('missing or unknown requested scene coverage');
  if(report.failure || report.errors?.length || report.assetFailures?.length)reasons.push('run or asset failure');
  if(!report.emc?.packs?.some(p=>p.id==='bb'&&p.connected&&p.groupReady&&p.groupEnabled)||
     !report.emc?.packs?.some(p=>p.group==='animations'&&p.connected&&p.groupEnabled&&p.groupReady))reasons.push('installed EMC body/animation group not active');
  if(!report.emc?.effective?.['morrowind-animation']||!report.emc?.effective?.['morrowind-textures'])reasons.push('effective mod settings missing');
  if(!report.renderSettings||typeof report.renderSettings.prefs?.morrowindThirdPersonOnly!=='boolean'||!Number.isFinite(report.renderSettings.cap))reasons.push('effective rendering settings missing');
  const ref=report.desktopReference, live=report.renderSettings;
  if(!ref?.storedPrefs || !ref.video || !ref.modGroups || !ref.sha256 || !live?.video)reasons.push('desktop render reference missing');
  else {
    for(const [key,value] of Object.entries(ref.storedPrefs)) {
      const expected=key==='worldPixelLandscape' ? (Number(value)===0 ? 0 : WORLD_PIXEL_DEFAULTS.landscape) : value;
      if(JSON.stringify(live.storedPrefs?.[key])!==JSON.stringify(value) || JSON.stringify(live.prefs?.[key])!==JSON.stringify(expected))reasons.push('desktop preference mismatch: '+key);
    }
    if(ref.video.TargetFrameRate!=null && frameCapRate(Number(ref.video.TargetFrameRate))!==live.cap)reasons.push('effective desktop frame cap mismatch');
    if(JSON.stringify(ref.modProfile)!==JSON.stringify(live.modProfile))reasons.push('desktop EMC profile mismatch');
    for(const [key,value] of Object.entries(ref.video))if(JSON.stringify(live.video[key])!==JSON.stringify(value))reasons.push('desktop video setting mismatch: '+key);
    for(const pack of report.emc?.packs??[])if(pack.groupEnabled!==(ref.modGroups[pack.group]!==false))reasons.push('desktop mod-group mismatch: '+pack.group);
    if(ref.landViewDistance!=null && ref.landViewDistance!==live.landViewDistance)reasons.push('desktop land-view distance differs');
  }
  if(report.provenance?.memory?.interrupted)reasons.push('route interrupted by memory guard');
  if(!report.installedPack?.distinctFilesServed || !report.installedFilesBeforePostCheck)reasons.push('no runtime EMC files');
  reasons.push(...equippedBodyErrors(report.equippedBodyAfterRoute));
  const {source,emc,runtime}=report.provenance??{};
  const sha=value=>typeof value==='string' && /^[0-9a-f]{64}$/i.test(value);
  const arena=report.provenance?.arena2;
  if (arena?.schema !== 'arena2-catalogue-v1' || !['desktop-profile','ARENA2_PATH'].includes(arena.source) || !arena.path ||
      !(arena.files > 0 && arena.textures > 0) || !Number.isInteger(arena.books) || arena.books < 0 || !sha(arena.editionSha256) ||
      !/^TEXTURE\.\d+$/.test(arena.witness?.name) || !sha(arena.witness?.sha256) || arena.witness.servedSha256 !== arena.witness.sha256)
    reasons.push('missing or unverified ARENA2 edition and served texture');
  const mw=report.provenance?.morrowind;
  if (mw?.schema !== 'morrowind-samples-v1' || !['desktop-profile','MORROWIND_DATA'].includes(mw.source) || !mw.path || !sha(mw.editionSha256) ||
      !Array.isArray(mw.archives) || !['MORROWIND.BSA','MORROWIND.ESM'].every(n => mw.archives.some(a => a.name === n)) ||
      mw.archives.length !== Object.keys(mw.storedSamples ?? {}).length ||
      !mw.archives.every(a => a.bytes > 0 && sha(a.sampleSha256) && mw.storedSamples?.[a.name]?.bytes === a.bytes && mw.storedSamples[a.name].sha256 === a.sampleSha256))
    reasons.push('missing or unverified Morrowind core archive edition');
  const pack=report.installedPack, files=pack?.filesServed, fingerprints=pack?.fingerprints;
  if(!Array.isArray(files) || !files.length || !fingerprints || new Set(files).size!==files.length || files.length!==pack.distinctFilesServed ||
    report.installedFilesBeforePostCheck>files.length || !files.every(p=>typeof p==='string' && Object.hasOwn(fingerprints,p) && sha(fingerprints[p])))reasons.push('missing SHA-256 of one or more delivered EMC assets');
  const body=report.equippedBodyAfterRoute?.betterBodiesSource;
  for(const field of ['model','skin']) {
    const url=body?.[field],prefix='/__installed_emc/';
    if(typeof url!=='string' || !url.startsWith(prefix))continue;
    let path=null;
    try {path=new URL(url,'http://localhost').pathname.slice(prefix.length).split('/').map(decodeURIComponent).join('/');}catch{}
    if(!path || !fingerprints || !Object.hasOwn(fingerprints,path) || fingerprints[path]!==body[field+'Bytes']?.sha256)reasons.push('decoded Better Bodies '+field+' differs from the delivered EMC bytes');
  }
  const verifiedSources=new Set(source?.required?.filter(x=>x.match===true && sha(x.servedSha256) && x.servedSha256===x.diskSha256).map(x=>x.path));
  for(const path of requiredSources)if(!verifiedSources.has(path))reasons.push('missing runtime source witness: '+path);
  if(runtime!=='vite-chromium' || source?.branch!=='13.11-build' || !source?.head || !source?.worktreeRoot || source.baseline || !sha(source.servedDigest) ||
     !(source.servedModuleCount>0) || !source.required?.length || !source.required.every(x=>x.match===true&&sha(x.servedSha256)&&x.servedSha256===x.diskSha256))reasons.push('runtime sources not verified against the current working tree');
  if(!emc?.directory || !['emc.pack','faces.pack'].every(name=>emc.packs?.some(p=>p.file===name)) || !emc.packs.every(p=>p.file && sha(p.indexSha256) && p.size>0))reasons.push('installed EMC package identity missing');
  if(!report.rows?.length)reasons.push('no measured rows');
  if(!Array.isArray(report.views) || !report.views.length || !report.views.every(v=>['first','third'].includes(v)))reasons.push('missing declared camera scope');
  else if(report.coldSave) {
    if(report.views.length!==1 || report.views[0]!==report.firstView || report.rows?.some(r=>r.label))reasons.push('invalid cold route camera matrix');
  }else{
    const headings=report.headings??[], repeats=report.repeats;
    const rows=report.rows??[];
    if(!headings.length || !Number.isInteger(repeats) || repeats<=0 || rows.length!==report.views.length*headings.length*repeats)reasons.push('incomplete declared route matrix');
    else for(const view of report.views)for(const heading of headings) {
      const matches=rows.filter(r=>r.label==='armour-'+view && r.heading===heading && r.variant==='current');
      if(matches.length!==repeats || !Array.from({length:repeats},(_,n)=>n+1).every(n=>matches.some(r=>r.trial===n)))reasons.push('missing camera, heading or trial: '+view+' / '+heading);
    }
  }
  for(const row of report.rows??[]){
    if(report.routeClock === 'distance' && row.label !== 'manual') {
      const error = distanceRouteError(row, report.routeMetres);
      if (!report.walking || error) reasons.push(error ?? 'distance route did not walk');
    }
    if(report.routeClock === 'simulation' && row.label !== 'manual') {
      const timing = row.routeTiming, target = report.seconds * 1000;
      if (!report.walking || !(timing?.simulationMs >= target && timing.simulationMs < target + 100.001 && timing.wallMs + 0.001 >= timing.simulationMs) ||
          !Number.isInteger(row.start?.frame) || row.end?.frame - row.start.frame !== row.frames) reasons.push('invalid measured simulation route');
    }
    const environment=assessRouteCoverage(report,row);
    if(environment.status!=='verified')reasons.push(...environment.reasons);
    scope.rows.push({label:row.label??'cold',...environment,player:row.validation?.status??'incomplete'});
    if(environment.camera && !scope.cameras.includes(environment.camera))scope.cameras.push(environment.camera);
    if(row.validation?.status!=='verified'){
      reasons.push((row.label??'cold')+': '+(row.validation?.reasons??['unverified row']).join(', '));
    }else if(row.label){
      const view=row.label.startsWith('armour-')?row.label.slice(7):'';
      const check=rowValidation(view,[row.start,row.end],row.submission,{files:report.installedPack?.filesServed??[],walking:report.walking,weapon:report.requestedWeapon});
      if(check.status!=='verified')reasons.push(...check.reasons);
      if(!(row.timedPlayer?.submissions>0 && row.timedPlayer.draws>0))reasons.push('missing in-route player mesh draw');
    }else {
      const samples=row.cameraObservations??[];
      if(!(row.readyObservations>0) || samples.length!==row.readyObservations)reasons.push('missing cold-window camera observations');
      const check=rowValidation(report.firstView,samples,report.meshSubmission,{files:report.installedPack?.filesServed??[],walking:report.walking,weapon:report.requestedWeapon});
      reasons.push(...check.reasons);
      if(report.firstView==='first' && !samples.some(o=>o.handDrew && o.handSlots?.includes('weapon')))reasons.push('no drawn first-person hands in the measured window');
    }
  }
  return {version:2,status:reasons.length?'rejected':'verified',scope,reasons:[...new Set(reasons)]};
}

