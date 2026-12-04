"""Run with blender --factory-startup --disable-autoexec --python test_capture.py (GUI)."""

import base64
import os
from pathlib import Path
import secrets
import struct
import sys
import traceback
import zlib


def pixels(frame):
    # capture.png emits one unfiltered RGBA IDAT; inspect real framebuffer samples.
    png = base64.b64decode(frame["data"])
    assert png.startswith(b"\x89PNG\r\n\x1a\n")
    start = png.index(b"IDAT")
    length, = struct.unpack(">I", png[start-4:start])
    raw = zlib.decompress(png[start+4:start+4+length])
    stride = frame["size"]*4 + 1
    rows = [raw[offset+1:offset+stride] for offset in range(0, len(raw), stride)]
    center = rows[len(rows)//2]
    return center[len(center)//2:len(center)//2+3], rows[0][:3]


def run():
    import bpy
    import addon
    try:
        addon.register()
        cube = bpy.data.objects["Cube"]
        options = {"mode": "silhouette", "views": ["front"], "size": 128,
                   "span": 5, "target": [0,0,0]}
        old = addon.dispatch("view", options)
        center, corner = pixels(old["images"][0])
        assert min(center) >= 200 and max(corner) <= 10, (center, corner)
        assert addon.dispatch("view", options)["images"][0]["cached"]
        cube.location.x += 1
        bpy.context.view_layer.update()
        try:
            addon.dispatch("view", dict(options, expected_revision=old["revision"]))
        except ValueError as exc:
            assert "Revision changed" in str(exc)
        else:
            raise AssertionError("Accepted an outdated revision after a manual edit")
        fresh = addon.dispatch("view", options)
        assert fresh["images"][0]["data"] != old["images"][0]["data"]
        before_selection = cube.select_get()
        bpy.ops.mesh.primitive_uv_sphere_add(location=(1,0,2))
        sphere = bpy.context.active_object
        cube.select_set(before_selection)
        bpy.context.view_layer.update()
        count = len(bpy.data.meshes)
        addon.dispatch("view", {"mode":"exploded", "size":128})
        assert len(bpy.data.meshes) == count and cube.visible_get() and sphere.visible_get()
        assert cube.select_get() == before_selection and sphere.select_get()
        selected = addon.dispatch("view", {"mode":"clay", "objects":[sphere.name], "size":128})
        assert selected["images"][0]["target"][2] > 1.9 and cube.visible_get()
        assert cube.select_get() == before_selection and bpy.context.active_object == sphere
        if os.environ.get("DFO_ARTIST_UPSTREAM_ADDON"):
            upstream = addon.dispatch("view", {"mode":"viewport", "views":["current"], "size":256})
            frame = upstream["images"][0]
            assert frame["width"] <= 256 and frame["data"] and frame["method"].startswith("upstream_")
        print("PASS: viewport pixels, native edit revisions, cache, isolation and exploded scene restoration", flush=True)
    except Exception:
        traceback.print_exc()
        sys.stderr.flush()
        os._exit(1)
    finally:
        addon.unregister()
    bpy.ops.wm.quit_blender()


if __name__ == "__main__":
    import bpy
    if "--factory-startup" not in sys.argv or bpy.data.filepath or bpy.app.background:
        raise RuntimeError("Run this test in a new factory-startup Blender UI")
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    os.environ["DFO_ARTIST_PORT"] = "0"
    os.environ["DFO_ARTIST_TOKEN"] = secrets.token_urlsafe(32)
    bpy.app.timers.register(run, first_interval=0.5)
