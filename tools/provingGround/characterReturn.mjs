import { frameFigures } from '../realGpu/realGpuProbe.mjs';

function timings(gaps) {
  const durationMs = gaps.reduce((sum, n) => sum + n, 0);
  return { ...frameFigures(gaps), durationMs, fps: gaps.length * 1000 / durationMs,
    over33: gaps.filter(n => n > 33).length };
}

// Use the ordinary walk/turn sampler immediately on arrival. It takes the last frame
// before teleport as the clock origin, including any interval when gameplay stops drawing.
export async function measureCharacterReturn(page, sampler, options) {
  const {arrival, camera} = options;
  if (options.profileFrames) {
    const {installReturnFrameProfile} = await import('./returnFrameProfile.mjs');
    await page.evaluate(installReturnFrameProfile);
  }
  let measured, frameProfile;
  try { measured = await page.evaluate(sampler, options); }
  finally {
    if (options.profileFrames) frameProfile = await page.evaluate(() => window.__returnFrameProfile.finish());
  }
  const {route, arrivalGaps, gaps, player} = measured;
  const coordinates = await page.evaluate(() => ({
    pixel: window.__currentPixel(), translation: Array.from(window.__dwStat().probe.t),
  }));
  const target = arrival.local.map((value,i) => value + coordinates.translation[i]);
  const startErrorM = Math.hypot(...route.start.pos.map((value,i) => value - target[i]));
  const validationErrors = [];
  if (!arrivalGaps.length || !gaps.length) validationErrors.push('Missing rendered frames');
  if (route.start.view !== camera || route.end.view !== camera) validationErrors.push('Wrong view');
  if (player.submissions < 1 || player.draws < 1) validationErrors.push('No player mesh submitted');
  if (coordinates.pixel !== arrival.pixel.join(',') || startErrorM > 0.4) validationErrors.push('Wrong street or landing');
  if ([route.start, route.end].some(edge => !(edge.health > 0) || edge.overlay === 'DeathScreen')) validationErrors.push('Player dead');
  const distance = Math.hypot(route.end.pos[0]-route.start.pos[0], route.end.pos[2]-route.start.pos[2]);
  if (distance < 0.15) validationErrors.push('Return walk failed to move');
  return {camera, valid: !validationErrors.length, validationErrors, pixel: coordinates.pixel, startErrorM, distance, start: route.start, end: route.end,
    ...(frameProfile ? {frameProfile} : {}), simulationMs: route.simulationMs, player, travel: timings(arrivalGaps), walk: timings(gaps),
    combined: timings([...arrivalGaps, ...gaps]), walkHitches: measured.hitches};
}
