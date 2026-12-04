"""Build the Helbenar exterior from its measured elevations and material sheets."""

import argparse
import gzip
import struct
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np

import helbenar_collision
import helbenar_openings
import helbenar_porch
import helbenar_shell
from helbenar_glass import bake_glass
from helbenar_surfaces import ATLAS_SIZE, SLOT, GUTTER, MAPS, TILES, bake


PIXEL_METRES = 14.875 / (963 - 8)


def site_coordinates(points):
    """Register the traced elevations to the ARCH3D 245 street and lot."""
    x, y, z = points.T
    # The source door lies off-centre in the native 12.8 × 16 m footprint.
    # The street wall stays at -7; adding the missing depth moves the rear
    # wall to its fence, without extending the porch further into the street.
    across = -6.6 + (x - 173) * (12.8 / (839 - 173))
    depth = -7 + np.where(z >= 0, z * (16 / 680), z * PIXEL_METRES)
    height = np.interp(y, [8, 335, 502, 690, 963], [14.875, 9.675, 6.45, 3.225, 0])
    return np.column_stack((across, height, depth))


def entry_coordinates(points):
    """Map the traced door rectangle (468,752)–(570,949) onto door 74:0."""
    x, y, z = points.T
    across = .775 + (x - 519) * (1.25 / 102)
    # The five-centimetre tread occupies its own strip below the leaf.
    height = np.where(y <= 949, .05 + (949 - y) * (2.25 / 197), .05 * (962 - y) / 13)
    return np.column_stack((across, height, -7 + z * PIXEL_METRES))


def clip(poly, coordinate, boundary, keep_above):
    """Clip both positions and UVs at an atlas tile boundary before wrapping."""
    result = []
    prev = poly[-1]
    for curr in poly:
        prev_in = (prev[coordinate] >= boundary) if keep_above else (prev[coordinate] <= boundary)
        curr_in = (curr[coordinate] >= boundary) if keep_above else (curr[coordinate] <= boundary)
        if prev_in != curr_in:
            t = (boundary - prev[coordinate]) / (curr[coordinate] - prev[coordinate])
            result.append(prev + (curr - prev) * t)
        if curr_in:
            result.append(curr)
        prev = curr
    return result


def tile_indices(values):
    low = int(np.floor(min(values) / 1024))
    high = int(np.ceil(max(values) / 1024)) - 1
    return range(low, max(low, high) + 1)


class Mesh:
    def __init__(self):
        self.positions = []
        self.normals = []
        self.uvs = []
        self.groups = [[], []]
        self.to_world = site_coordinates

    def use_entry_frame(self):
        self.to_world = entry_coordinates

    @staticmethod
    def facade(side, s, y, offset=0):
        tier = 0 if y >= 690 else 1 if y >= 502 else 2
        if side == "front":
            return s, y, (0, 20, 36)[tier] - offset
        if side == "back":
            return 1024 - s, y, (680, 651, 634)[tier] + offset
        if side == "right":
            return (839, 800, 785)[tier] + offset, y, s - 182
        if side == "left":
            return (173, 215, 237)[tier] - offset, y, s - 182
        raise ValueError(side)

    def face(self, points, mat, uv, outward):
        if len(points) != len(uv) or len(points) < 3:
            raise ValueError(f"Invalid {mat} polygon")
        # Reflection in Y changes winding. Use the actual geometric normal in
        # game space and the supplied exterior direction to orient each face.
        points = np.asarray(points, dtype=float)
        world = self.to_world(points)
        poly = np.column_stack((world, uv))
        target = np.asarray(outward) * [1, -1, 1]
        normal = np.cross(world - world[0], np.roll(world, -1, axis=0) - world[0]).sum(axis=0)
        length = np.linalg.norm(normal)
        if length < 1e-10:
            return
        normal /= length
        if normal @ target < 0:
            poly = poly[::-1]
            normal = -normal
        if mat not in TILES:
            self._emit(poly, normal, mat, 0, 0)
            return
        for u in tile_indices(poly[:, 3]):
            strip = clip(poly, 3, 1024 * u, True)
            if strip:
                strip = clip(strip, 3, 1024 * (u + 1), False)
            if len(strip) < 3:
                continue
            for v in tile_indices([p[4] for p in strip]):
                piece = clip(strip, 4, 1024 * v, True)
                if piece:
                    piece = clip(piece, 4, 1024 * (v + 1), False)
                if len(piece) >= 3:
                    self._emit(np.asarray(piece), normal, mat, u, v)

    def _emit(self, poly, normal, mat, u, v):
        indices = self.groups[int(mat == "ivy")]
        start = len(self.positions)
        pixels = np.clip(poly[:, 3:5] - [u * 1024, v * 1024], 0, 1024)
        if mat == "ivy":
            uv = pixels / 1024
        else:
            slot = MAPS.index(mat)
            origin = np.array([slot % 4, slot // 4]) * SLOT + GUTTER
            uv = (origin + pixels * ((SLOT - 2 * GUTTER) / 1024)) / ATLAS_SIZE
        self.positions.extend(poly[:, :3])
        self.normals.extend([normal] * len(poly))
        self.uvs.extend(uv * [1, -1] + [0, 1])
        for j in range(1, len(poly) - 1):
            cross = np.cross(poly[j, :3] - poly[0, :3], poly[j + 1, :3] - poly[0, :3])
            if np.linalg.norm(cross) > 1e-11:
                indices.extend((start, start + j, start + j + 1))

    def write(self, dest):
        counts = [len(indices) for indices in self.groups]
        if not all(counts):
            raise ValueError("Both the solid exterior and the porch foliage must have faces")
        data = bytearray(struct.pack("<III", len(self.positions), *counts))
        for values in (self.positions, self.normals, self.uvs):
            array = np.asarray(values, dtype="<f4")
            if not np.isfinite(array).all():
                raise ValueError("Non-finite mesh attributes")
            data.extend(array.tobytes())
        for indices in self.groups:
            data.extend(np.asarray(indices, dtype="<u4").tobytes())
        dest.write_bytes(gzip.compress(data, compresslevel=9, mtime=0))
        print(f"{len(self.positions):,} vertices; {sum(counts) // 3:,} triangles")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("references", type=Path, help="Directory with the front, back and side elevations")
    parser.add_argument("--textures", type=Path, help="Material sheets (default: Textures beside the elevations)")
    parser.add_argument("--out", type=Path, default=Path(__file__).resolve().parents[2] / "src/assets/buildings/helbenar")
    args = parser.parse_args()
    model = Mesh()
    for module in (helbenar_shell, helbenar_openings, helbenar_porch):
        module.build(model)
    model.use_entry_frame()
    helbenar_openings.build_entry(model)
    args.out.mkdir(parents=True, exist_ok=True)
    # Finish every map and both meshes before replacing the playable assets.
    with TemporaryDirectory(dir=args.out) as folder:
        staging = Path(folder)
        bake(args.references, args.textures or args.references / "Textures", staging)
        bake_glass(args.references, staging)
        foliage = helbenar_porch.ivy_texture(args.references)
        foliage.save(staging / "store245-ivy.webp", lossless=True, method=5)
        model.write(staging / "store245.mesh.gz")
        helbenar_collision.write(staging, Mesh())
        for asset in staging.iterdir():
            asset.replace(args.out / asset.name)
