import { gzipSync } from 'node:zlib';

const bytes = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength);

export class Exterior {
  positions = [];
  normals = [];
  uvs = [];
  groups = [[], []];
  constructor(native = (p) => p, material = 0) {
    this.native = native;
    this.material = material;
  }
  face(points, outward, tex, material = this.material) {
    const verts = points.map(this.native),
      a = verts[0],
      wanted = this.native(outward);
    const n = [0, 0, 0];
    for (let i = 1; i < verts.length - 1; i++) {
      const b = verts[i],
        c = verts[i + 1];
      for (let k = 0; k < 3; k++) {
        const j = (k + 1) % 3,
          l = (k + 2) % 3;
        n[k] += (b[j] - a[j]) * (c[l] - a[l]) - (b[l] - a[l]) * (c[j] - a[j]);
      }
    }
    const length = Math.hypot(...n);
    if (length < 1e-10) return;
    const sign = n.reduce((s, v, k) => s + v * wanted[k], 0) < 0 ? -1 : 1;
    const normal = n.map((v) => (v * sign) / length),
      start = this.positions.length / 3;
    for (let i = 0; i < points.length; i++) {
      const j = sign > 0 ? i : points.length - 1 - i;
      this.positions.push(...verts[j]);
      this.normals.push(...normal);
      if (tex) this.uvs.push(...tex[j]);
    }
    for (let i = 1; i < verts.length - 1; i++) this.groups[material].push(start, start + i, start + i + 1);
  }
  renderFile() {
    const count = this.positions.length / 3;
    if (this.uvs.length !== 2 * count || !this.groups[0].length || (this.material === 1 && !this.groups[1].length))
      throw Error('Missing house UV or material');
    const data = [
      new Uint32Array([count, ...this.groups.map((g) => g.length)]),
      ...[this.positions, this.normals, this.uvs].map((a) => Float32Array.from(a)),
      ...this.groups.map((a) => Uint32Array.from(a)),
    ];
    return gzipSync(Buffer.concat(data.map(bytes)), { level: 9 });
  }
  collisionFile() {
    const indices = this.groups.flat();
    if (this.positions.length / 3 >= 65536) throw Error('Collider exceeds index limit');
    return Buffer.concat(
      [
        new Uint32Array([this.positions.length / 3, indices.length]),
        Float32Array.from(this.positions),
        Uint16Array.from(indices),
      ].map(bytes),
    );
  }
}
