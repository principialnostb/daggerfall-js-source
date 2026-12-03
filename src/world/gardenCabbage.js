import { MeshBench, scl, sub, norm, cross, add, dot } from './ships/galleonMesh.js';
import { groundcoverSurfaces } from '../render/villageGroundcover.js';
import { turnGardenSurface } from './approvedGardenProps.js';
import { paintFamily } from './paintFamily.js';

const CABBAGE = 215, CABBAGE_HEART = 217;
const tau = Math.PI * 2;

export const isGardenCabbage = (archive, record) => (archive === 301 && record === 18) || (archive === 10035 && record === 1);

export function cabbageSkin(record) {
  const heart = record === CABBAGE_HEART;
  const tone = heart ? [138, 160, 112] : [91, 128, 100];
  const { width, height, rgba } = groundcoverSurfaces()[heart ? 1 : 0];
  const colors = new Uint8ClampedArray(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const luminance = (rgba[i] + rgba[i + 1] + rgba[i + 2]) / 3;
    const u = Math.abs((i / 4 % width) / (width - 1) - .5) * 2;
    const v = 1 - Math.floor(i / 4 / width) / (height - 1);
    const midrib = Math.max(0, 1 - u * (12 + 22 * v)) * .42 * (1 - .52 * v);
    const veins = Math.max(0, Math.cos(v * 49 - u * 7 - u * u * 3) - .77) * .44 * (1 - .38 * u);
    const gain = .63 + luminance / 255 * .65 + Math.sin(i * 1.13) * .049 + midrib + veins + u * .079;
    colors.set([...tone.map(c => c * gain), 255], i);
  }
  return { width, height, colors };
}

export const cabbagePaints = paintFamily([
  [CABBAGE, () => cabbageSkin(CABBAGE)],
  [CABBAGE_HEART, () => cabbageSkin(CABBAGE_HEART)],
]);

export function cabbageMesh(archive, compact = false) {
  const bench = new MeshBench(archive);
  const rows = compact ? 6 : 8, strips = compact ? 2 : 4;
  const head = [[0,.009],[.12,.016],[.235,.06],[.304,.128],[.313,.215],[.286,.306],
    [.246,.371],[.17,.415],[.083,.444],[0,.446]];
  turnGardenSurface(bench, CABBAGE_HEART, head, compact ? 16 : 24, (a,i) => 1 + .022 * Math.cos(a * 5 + i * .49));
  const rings = [
    { count: 7, angle: .13, r: .46, h: .19, width: .225, curl: 1.64, slot: CABBAGE },
    { count: 6, angle: .58, r: .340, h: .344, width: .238, curl: 2.34, slot: CABBAGE },
    { count: 5, angle: 1.19, r: .318, h: .411, width: .209, curl: 2.83, slot: CABBAGE_HEART },
  ];
  for (const [layer, ring] of rings.entries()) {
    for (let i = 0; i < ring.count; i++) {
      const angle = ring.angle + i * tau / ring.count + .125 * Math.sin(i * 4.3 + layer);
      const gain = 1 + (layer ? .035 : .09) * Math.sin(i * 3.17 + layer * 1.53);
      const point = (t,u) => {
        const sf = Math.sin(t * 2.86) ** .78;
        const spread = u * ring.width * sf * gain;
        const flutter = Math.sin(t * 21 + i * 2.7 + u * 4.8) * .014 * Math.abs(u) ** 2 * t;
        const skew = u * .185 * sf + .075 * Math.sin(t * 2.8 + i) * t;
        const r = (.024 + ring.r * Math.sin(t * ring.curl)) * gain + u * u * t * (layer ? .037 : -.058);
        const y = .025 + ring.h * (layer ? Math.sin(t * 1.57) : Math.sin(t * 1.99)) * gain
          + flutter - Math.abs(u) * sf * (layer ? .038 : .068);
        return [r * Math.cos(angle + skew) - Math.sin(angle) * spread, y,
          r * Math.sin(angle + skew) + Math.cos(angle) * spread];
      };
      const normal = (t,u) => {
        const along = sub(point(Math.min(1,t+.012),u),point(Math.max(0,t-.012),u));
        const across = sub(point(t,u+.05),point(t,u-.05));
        return norm(cross(across,along));
      };
      const tri = ([a,u],[b,v],[c,w]) => {
        const vertices = [point(a,u),point(b,v),point(c,w)];
        const tex = [[(u+1)/2,a],[(v+1)/2,b],[(w+1)/2,c]];
        let normals = [normal(a,u),normal(b,v),normal(c,w)];
        let face = normals.reduce(add);
        const outside = [Math.cos(angle), .65, Math.sin(angle)];
        if (dot(face,outside) < 0) {
          face = scl(face,-1);
          normals = normals.map(n => scl(n,-1));
        }
        bench.tri(ring.slot, ...vertices, ...tex, face, normals);
        bench.tri(ring.slot, ...vertices, ...tex, scl(face,-1), normals.map(n => scl(n,-1)));
      };
      for (let row = 0; row < rows; row++) for (let strip = 0; strip < strips; strip++) {
        const a = row / rows, b = (row + 1) / rows;
        const u = -1 + 2 * strip / strips, v = u + 2 / strips;
        tri([a,u],[b,u],[b,v]);
        tri([a,u],[b,v],[a,v]);
      }
    }
  }
  return bench.finish();
}

export function buildGardenCabbage(archive) {
  const mesh = cabbageMesh(archive, true);
  const { center, extent } = mesh.aabb;
  const width = Math.max(extent[0], extent[2]) * 2, height = extent[1] * 2, base = center[1] - extent[1];
  for (let i = 0; i < mesh.positions.length; i += 3) {
    mesh.positions[i] /= width;
    mesh.positions[i + 1] = (mesh.positions[i + 1] - base) / height;
    mesh.positions[i + 2] /= width;
    mesh.normals.set(norm([mesh.normals[i] * width, mesh.normals[i + 1] * height, mesh.normals[i + 2] * width]), i);
  }
  mesh.subMeshes = mesh.subMeshes.map((slot, i) => ({
    ...slot, textureArchive: archive, textureRecord: mesh.slots[i].record,
  }));
  return mesh;
}
