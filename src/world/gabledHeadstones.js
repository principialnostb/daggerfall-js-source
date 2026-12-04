import { registerCustomModel } from './customModels.js';
import { createMeshKit } from './eliteGates/meshKit.js';

const FIRST_HEADSTONE = 43051;
const STONE_VARIANTS = [[41, 0], [41, 3], [141, 2], [341, 1]];
const STONE = 0, FACE = 1;

// Archive 43051–43054 share this footprint, gable and backward lean.
const outline = [
  [-.365, -.690], [.360, -.690], [.360, .417], [.336, .440],
  [.010, .510], [-.342, .440], [-.365, .417],
];
const contour = (xScale, yInset, depth) => outline.map(([x, y]) => [
  .010 + (x - .010) * xScale,
  y + (y < 0 ? yInset : -yInset),
  depth(y),
]);

export function buildGabledHeadstone(id) {
  const variant = id - FIRST_HEADSTONE;
  const stone = STONE_VARIANTS[variant];
  if (!stone) return null;
  const kit = createMeshKit();
  const lean = y => (y + .690) * .040;
  const frontRim = contour(1, 0, y => -.073 + lean(y));
  const backRim = contour(1, 0, y => .026 + lean(y) + .028 * (y + .690) / 1.2);
  const front = contour(.90, .022, y => -.098 + lean(y));
  const back = contour(.92, .020, y => .050 + lean(y));

  for (const [outer, inner, facing] of [[frontRim, front, -1], [backRim, back, 1]]) {
    for (let i = 0; i < outer.length; i++) {
      const j = (i + 1) % outer.length;
      kit.quad(STONE, outer[i], outer[j], inner[j], inner[i], [0, 0, facing]);
    }
  }
  for (let i = 0; i < outline.length; i++) {
    const j = (i + 1) % outline.length;
    const [x0, y0] = outline[i], [x1, y1] = outline[j];
    const span = Math.hypot(x1 - x0, y1 - y0);
    kit.quad(STONE, frontRim[i], frontRim[j], backRim[j], backRim[i], [y1 - y0, x0 - x1, 0], true,
      [[0, 0], [span, 0], [span, .13], [0, .13]]);
  }
  const faceUv = ([x, y], xScale, yInset) => [
    (x - .010) / (.725 * xScale) + .375 / .725,
    (y - (.510 - yInset)) / (1.20 - 2 * yInset),
  ];
  for (let i = 1; i < front.length - 1; i++) {
    const face = [front[0], front[i], front[i + 1]];
    kit.tri(FACE, face[0], face[1], face[2], [0, 0, -1], true,
      ...face.map(p => faceUv(p, .90, .022)));
    const rear = [back[0], back[i], back[i + 1]];
    kit.tri(FACE, rear[0], rear[1], rear[2], [0, 0, 1], true,
      ...rear.map(p => { const [u, v] = faceUv(p, .92, .020); return [1 - u, v]; }));
  }
  const model = kit.pack(0);
  for (const slot of model.subMeshes) {
    [slot.textureArchive, slot.textureRecord] = slot.textureRecord === FACE ? [73, variant] : stone;
  }
  return model;
}

export function registerGabledHeadstones() {
  for (const [variant] of STONE_VARIANTS.entries()) {
    const id = FIRST_HEADSTONE + variant;
    registerCustomModel(id, () => buildGabledHeadstone(id));
  }
}
