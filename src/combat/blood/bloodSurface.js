// @ts-check
import { ATLAS_KINDS, BLOOD_BASE, DRIED_TINT } from './bloodArt.js';

const width = 512;
const height = 224;
let sheet = null;
let loading = null;

// Keep the first five rows on the procedural atlas's UV grid. A drop that
// lands while the file is loading can switch sheets without rewriting its quad.
const kinds = ATLAS_KINDS.flatMap(kind => Array(8).fill(kind));
kinds.push(...Array(12).fill('spatter'));
export const surfaceCells = { cells: kinds.map((kind, index) => {
  const x = (index % 8) * 128, y = Math.floor(index / 8) * 128;
  return { kind, u0: (x + 1) / 1024, u1: (x + 127) / 1024, v0: (y + 1) / 640, v1: (y + 127) / 640 };
}) };

export function loadBloodSurface() {
  if (!loading && typeof window !== 'undefined' && typeof DecompressionStream !== 'undefined') {
    loading = (async () => {
      const response = await fetch(new URL('../../assets/blood/surface-material.bin', import.meta.url));
      if (!response.ok || !response.body) return null;
      const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
      const colors = new Uint8Array(await new Response(stream).arrayBuffer());
      if (colors.length === width * height * 4) sheet = { colors, width, height };
      return sheet;
    })().catch(() => null);
  }
  return loading;
}

export const bloodSurface = () => sheet;

// The left half contains straight-alpha colour, the right half holds linear
// density, roughness and normal XY.
export const SURFACE_MATERIAL_GLSL = `
uniform bool uBloodSurface;
vec2 surfaceUV(vec2 uv) { return uBloodSurface ? uv * vec2(0.5, 5.0 / 7.0) : uv; }

vec3 surfaceBloodColour(vec3 colour, float wet, vec3 tint) {
  float dry = 1.0 - sqrt(clamp(wet, 0.0, 1.0));
  float shade = tint.r / mix(${BLOOD_BASE[0]}, ${DRIED_TINT[0]}, dry);
  return shade * mix(colour, colour.r * vec3(0.79, 0.28, 0.17), dry);
}
`;
