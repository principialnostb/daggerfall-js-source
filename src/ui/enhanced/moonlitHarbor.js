const harborArt = new URL('../../assets/branding/moonlit-harbor.png', import.meta.url).href;

export function moonlitHarbor(doc) {
  const backdrop = doc.createElement('div');
  backdrop.className = 'moonlit-harbor';
  backdrop.setAttribute('aria-hidden', 'true');
  backdrop.style.setProperty('--harbor-art', `url("${harborArt}")`);
  return backdrop;
}

export const MOONLIT_HARBOR_CSS = `
.moonlit-harbor {
  position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(180deg, #090d1880, transparent 26%, transparent 62%, #080b14bd),
    radial-gradient(ellipse at 50% 56%, #070b1480, transparent 72%),
    #0a0c11 var(--harbor-art) center / cover no-repeat;
}
@media (orientation: portrait) {
  .moonlit-harbor { background-position: center, center, calc(50% - 8.884dvh) center; }
}
.px-harbor-title {
  position: absolute; top: var(--intro-title-y, 38dvh); left: 50%; margin: 0;
  transform: translate(-50%, -50%); pointer-events: none;
}
.px-harbor-title img {
  display: block; width: var(--intro-title-w, min(55vw, 350px, 52dvh));
  height: auto; filter: drop-shadow(0 3px 12px #080b14);
}
`;
