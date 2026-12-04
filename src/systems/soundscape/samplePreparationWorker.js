import { synthArenaSounds } from '../arena/arenaSound.js';
import { windBedSamples } from '../wind/windBed.js';

globalThis.onmessage = ({ data }) => {
  if (data.kind === 'wind') {
    const samples = windBedSamples();
    globalThis.postMessage(samples, [samples.buffer]);
  } else if (data.kind === 'arena') {
    const sounds = synthArenaSounds(data.voices);
    globalThis.postMessage(sounds, Object.values(sounds).map(samples => samples.buffer));
  } else throw new Error('Unknown sound preparation job');
};
