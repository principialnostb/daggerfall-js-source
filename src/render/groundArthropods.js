import tigerClips from '../assets/tiger/clips.json' with { type: 'json' };
import spiderClips from '../assets/spider/clips.json' with { type: 'json' };
import scorpionClips from '../assets/scorpion/clips.json' with { type: 'json' };

const deaths = new WeakMap();

export function markGroundCreature(foe, now) {
  if (!foe.dead) deaths.delete(foe);
  else if (!deaths.has(foe)) deaths.set(foe, now);
}

export function groundCreaturePose(foe, now) {
  const clips = foe.mobileType === 5 ? tigerClips : foe.mobileType === 6 ? spiderClips : scorpionClips;
  const m = foe.mobile;
  const hitAge = now/1000 - foe._hfAt;
  const recentHit = hitAge >= 0 && hitAge < .45;
  let clip, offset;
  if (foe.dead) {
    markGroundCreature(foe, now);
    const elapsed = Math.max(0, (now - deaths.get(foe)) * .03);
    const landing = clips.Fatal[1] - 1;
    clip = elapsed < landing ? 'Fatal' : 'Death';
    offset = clip === 'Fatal' ? elapsed : Math.min(clips.Death[1]-1, elapsed-landing);
  } else if (m.state === 'attack') {
    clip = m.groundGesture;
    const keys = m.groundKeys, i = m.groundStep;
    const fps = m._anims()[m.orientation].fps;
    const seconds = m.groundStepSeconds(Math.max(4, fps / (m.frameSpeedDivisor || 1)));
    const sub = Math.min(1, Math.max(0,m._timer / seconds));
    const held = (m._underHold && m._hold === true && m._attackFrames[m._iter] === -1) || (m._struck && m._hold==='spent');
    offset = keys[i] + (held ? 0 : sub) * (keys[i+1]-keys[i]);
  } else if (m.state === 'hurt' || recentHit) {
    clip = 'Hurt';
    if (recentHit) offset = Math.min(clips.Hurt[1]-1, hitAge*30);
    else {
      const anim = m._anims()[m.orientation];
      const progress = (m.frame + m._timer*anim.fps/(m.frameSpeedDivisor || 1))/Math.max(1,m.frameCount(anim.record));
      offset = Math.min(1,progress)*(clips.Hurt[1]-1);
    }
  } else {
    clip = m.state === 'move' ? 'Walk' : 'Idle';
    offset = (m.groundPhase ?? 0)*(clips[clip][1]-1);
  }
  return {clip, frame: clips[clip][0] + offset};
}

