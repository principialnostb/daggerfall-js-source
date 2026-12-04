const helbenarArt = new URL('../../../app/launcher/helbenar.png', import.meta.url).href;

export function helbenarBackdrop(doc) {
  const backdrop = doc.createElement('div');
  backdrop.className = 'helbenar-backdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  backdrop.style.setProperty('--helbenar-art', `url("${helbenarArt}")`);
  return backdrop;
}

export const HELBENAR_BACKDROP_CSS = `
.helbenar-backdrop {
  position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(180deg, #090d1880, transparent 26%, transparent 62%, #080b14bd),
    radial-gradient(ellipse at 50% 56%, #070b1480, transparent 72%),
    #0a0c11 var(--helbenar-art) center top / cover no-repeat;
}
@media (orientation: portrait) {
  .helbenar-backdrop { background-position: center, center, center top; }
}
`;
