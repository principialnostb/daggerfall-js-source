"""Blender regression probe. Run in --background --factory-startup with an empty session workspace."""
import os
import sys
from pathlib import Path

import bpy

sys.path.insert(0, str(Path(__file__).resolve().parent))
import modeling as artist


def mutate(action, args):
    with artist.transaction(action, args):
        return artist.dispatch(action, args)


def fail_capture(action, args):
    try:
        with artist.transaction(action, args):
            artist.dispatch(action, args)
            raise RuntimeError("simulated capture failure")
    except RuntimeError as exc:
        assert str(exc) == "simulated capture failure"


root = Path(os.environ["DFO_ARTIST_WORKSPACE"])
assert root.is_dir() and not list(root.iterdir()), "Use a fresh empty scratch directory"
source_file = sys.argv[sys.argv.index("--") + 1]
assert "R | Swept horn" in artist.library({"file": source_file, "query": "horn"})["items"]
imported = mutate("import_piece", {"file": source_file, "objects": ["R | Swept horn"]})
uid = imported["imported"][0]["id"]
obj = artist.object_for(uid)
original = [v.co.copy() for v in obj.data.vertices]
change = {"op": "move", "object": uid, "region": {"center": [1.51, -0.11, 1.05], "radius": 0.32},
          "delta": [-0.07, 0, 0.05]}
fail_capture("edit", change)
assert all(a == b.co for a, b in zip(original, obj.data.vertices))
stats = mutate("edit", change)
assert 1 < stats["affected_vertices"] < len(original)
assert any(a != b.co for a, b in zip(original, obj.data.vertices))
saved = artist.checkpoint({"name": "horn test"})
for op in ["smooth", "scale", "inflate", "save_region", "material", "uv_project", "thickness", "bevel", "decimate"]:
    args = {"material": obj.data.materials[0].name, "pivot": [0, 0, 0], "scale": [1, 1, 1],
            "distance": 0.001, "value": 0.01, "name": "tip"}
    mutate("edit", dict(change, op=op, **args))
assert artist.validate({"object": uid})["triangles"] > 0
before_ids = set(bpy.data.user_map())
fail_capture("create_piece", {"name": "Discard", "shape": "cube", "collection": "Discard Group"})
assert set(bpy.data.user_map()) == before_ids
fail_capture("import_piece", {"file": source_file, "objects": ["L | Swept horn"]})
assert set(bpy.data.user_map()) == before_ids
for shape in ("cube", "sphere", "cylinder", "curve", "loft"):
    result = mutate("create_piece", {"name": shape, "shape": shape, "collection": "Workshop",
                    "rows": [[[0, 0, 0], [1, 0, 0]], [[0, 0, 1], [1, 0, 1]]], "points": [[0, 0, 0], [1, 0, 1]]})
    if shape == "curve":
        mutate("edit", {"object": result["id"], "op": "curve_point", "co": [1, 1, 1], "point": 0})
    if shape == "sphere":
        mutate("edit", {"object": result["id"], "op": "decimate", "value": 0.7, "apply": True})
assert artist.validate({"object": "cube", "against": "sphere"})["intersecting_face_pairs"] >= 0
restored = artist.restore(saved)
assert artist.object_for(uid) and restored["recovery"] in artist.checkpoints({})["items"]
assert len(artist.checkpoints({})["items"]) == 2
assert "Workshop" not in bpy.data.collections
artist.initialize_ids()
cube = bpy.data.objects["Cube"]
handle = cube["bla_id"]
cube.name = "Renamed default cube"
assert artist.object_for(handle) == cube
batch = {"op": "batch", "edits": [change, {"op": "transform", "object": handle, "location": [1, 2, 3]},
        {"op": "material", "object": handle, "material": "New Iron", "base_color": [0.3, 0.4, 0.5, 1],
         "metallic": 0.8}, {"op": "material", "object": uid, "material": "New Iron"}]}
original = [v.co.copy() for v in artist.object_for(uid).data.vertices]
fail_capture("edit", batch)
assert all(a == b.co for a, b in zip(original, artist.object_for(uid).data.vertices))
assert tuple(cube.location) == (0, 0, 0)
assert "New Iron" not in bpy.data.materials
assert len(mutate("edit", batch)["changes"]) == 4
assert bpy.data.materials["New Iron"].node_tree
print("Blender modeling probe passed", stats)
