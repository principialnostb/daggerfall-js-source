// Put independent local actors through the same population lane as the
// settlement's standing NPCs. Nothing is sent to a service or put in a save.
export async function installStreetCrowd(page) {
  await page.route(/\/src\/characters\/npcBodies\.js(?:\?t=\d+)?$/, route => route.fulfill({
    contentType: 'application/javascript',
    body: `
export * from './npcBodies.js?street-crowd-original';
import {createPopulationLane as createLane} from './npcBodies.js?street-crowd-original';
export function createPopulationLane(options) {
  const lane = createLane(options);
  if (options.laneName !== 'people') return lane;
  const draw = lane.draw;
  let look = null;
  const offer = lane.offer;
  lane.offer = function(actor,...rest) {
    look ??= actor.look;
    return offer.call(this,actor,...rest);
  };
  lane.draw = function(...args) {
    const stage = window.__perfStreetCrowd;
    if (stage) for (const actor of stage.actors) {
      actor.look ??= look ?? {race:'Breton',gender:'male',faceIndex:0,items:[]};
      offer.call(this,actor,null);
    }
    draw.apply(this,args);
    if (stage) stage.ready = stage.actors.filter(a=>lane.has(a.id)).length;
  };
  return lane;
}`,
  }));
}

export function stageStreetCrowd({count,heading}) {
  const a = heading * Math.PI/180;
  const [x,y,z] = window.__player.pos;
  const actors = Array.from({length:count},(_,i) => {
    const side = (i%3-1)*1.8, forward = 7+2.5*Math.floor(i/3);
    return {id:'lab-street-'+i, feet:[x+Math.sin(a)*forward+Math.cos(a)*side,y,z+Math.cos(a)*forward-Math.sin(a)*side],yaw:a+Math.PI};
  });
  window.__perfStreetCrowd = {actors,ready:0};
}
