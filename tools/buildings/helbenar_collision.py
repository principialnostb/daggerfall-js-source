"""Export the walkable structure using the render mesh's placement and winding."""

import struct
import numpy as np

import helbenar_openings
import helbenar_porch
import helbenar_shell


def write(output, mesh):
    helbenar_shell.build(mesh, collision=True)
    helbenar_porch.build(mesh, collision=True)
    mesh.use_entry_frame()
    helbenar_openings.threshold(mesh)
    indices = np.asarray(mesh.groups[0])
    positions, merged = np.unique(np.asarray(mesh.positions, dtype="<f4")[indices],
                                  axis=0, return_inverse=True)
    if len(positions) > 65535:
        raise ValueError("Too many collision vertices for a 16-bit index")
    payload = struct.pack("<II", len(positions), len(indices))
    (output / "store245.collision.bin").write_bytes(
        payload + positions.tobytes() + merged.astype("<u2").tobytes())
