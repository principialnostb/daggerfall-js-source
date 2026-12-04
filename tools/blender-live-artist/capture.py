"""Render the evaluated viewport on Blender's UI thread. No render/camera files."""

import base64
from contextlib import ExitStack
from functools import lru_cache
import importlib.util
import math
import os
from pathlib import Path
import struct
import tempfile
import time
import zlib

import bpy
import gpu
from mathutils import Matrix, Vector


ANGLES = {"front": (0, 0), "back": (180, 0), "right": (90, 0),
          "left": (-90, 0), "top": (0, 90), "bottom": (0, -90),
          "three_quarter": (35, 16)}
MODES = {"clay", "wireframe", "silhouette", "material", "exploded", "game_preview", "viewport"}
GEOMETRY = {"MESH", "CURVE", "SURFACE", "FONT", "META", "CURVES", "POINTCLOUD", "VOLUME"}


def number(value, name, low, high):
    if type(value) not in (int, float) or not math.isfinite(value) or not low <= value <= high:
        raise ValueError(f"{name} must be a finite number in [{low}, {high}]")
    return value


def viewport():
    for window in bpy.context.window_manager.windows:
        for area in window.screen.areas:
            if area.type == "VIEW_3D":
                region = next((r for r in area.regions if r.type == "WINDOW"), None)
                if region:
                    return window, area, region
    raise RuntimeError("Open a 3D Viewport in the working Blender window")


def validate_options(options):
    size = options.get("size", 384)
    number(size, "size", 64, 1024)
    if type(size) is not int:
        raise ValueError("size must be an integer")
    mode = options.get("mode", "clay")
    if mode not in MODES:
        raise ValueError(f"Unknown mode. Choose one of {sorted(MODES)}")
    views = options.get("views", ["three_quarter"])
    if not isinstance(views, list) or not 1 <= len(views) <= 6:
        raise ValueError("views must contain one to six angles")
    for view in views:
        if isinstance(view, dict):
            number(view.get("azimuth"), "azimuth", -360, 360)
            number(view.get("elevation"), "elevation", -90, 90)
        elif view != "current" and view not in ANGLES:
            raise ValueError(f"Unknown view {view}")
    target = options.get("target")
    if target is not None:
        if not isinstance(target, list) or len(target) != 3:
            raise ValueError("target must be [x,y,z]")
        for value in target:
            number(value, "target", -1e8, 1e8)
    if "span" in options:
        number(options["span"], "span", 1e-7, 1e8)
    number(options.get("zoom", 1), "zoom", 0.05, 20)
    names = options.get("objects")
    if names is not None and (not isinstance(names, list) or not names or
                              any(not isinstance(name, str) for name in names)):
        raise ValueError("objects must be a nonempty array of object names or IDs")
    if "selected" in options and type(options["selected"]) is not bool:
        raise ValueError("selected must be a boolean")
    if names and options.get("selected"):
        raise ValueError("Choose explicit objects or the current selection")
    if mode == "viewport" and (views != ["current"] or any(
            key in options for key in ("zoom", "span", "target", "objects", "selected"))):
        raise ValueError("viewport uses views:['current'] and the active UI framing")
    return size, mode, views


def temporary(stack, item, attr, value):
    old = getattr(item, attr)
    if hasattr(old, "copy"):
        old = old.copy()
    elif type(old).__name__ == "bpy_prop_array":
        old = tuple(old)
    if old != value:
        setattr(item, attr, value)
        stack.callback(setattr, item, attr, old)


def bounds(objects):
    points = []
    graph = bpy.context.evaluated_depsgraph_get()
    for obj in objects:
        evaluated = obj.evaluated_get(graph)
        points.extend(evaluated.matrix_world @ Vector(v) for v in evaluated.bound_box)
    return points


def hide_temporarily(stack, obj, layer):
    # hide_set also deselects. Restore visibility before restoring the selection.
    if obj.select_get(view_layer=layer):
        stack.callback(obj.select_set, True, view_layer=layer)
    obj.hide_set(True, view_layer=layer)
    stack.callback(obj.hide_set, False, view_layer=layer)


def center_of(points):
    return Vector([(min(p[i] for p in points) + max(p[i] for p in points)) / 2 for i in range(3)])


def explode(stack, objects, layer, space):
    # Bake evaluated shapes into temporary display copies to preserve rigs and constraints.
    graph = bpy.context.evaluated_depsgraph_get()
    center = center_of(bounds(objects))
    copies = []
    for obj in objects:
        evaluated = obj.evaluated_get(graph)
        matrix = evaluated.matrix_world.copy()
        center_world = center_of([matrix @ Vector(p) for p in evaluated.bound_box])
        mesh = bpy.data.meshes.new_from_object(evaluated, depsgraph=graph)
        stack.callback(bpy.data.meshes.remove, mesh)
        copy = bpy.data.objects.new("Artist exploded preview", mesh)
        stack.callback(bpy.data.objects.remove, copy, do_unlink=True)
        bpy.context.scene.collection.objects.link(copy)
        if space.local_view:
            copy.local_view_set(space, True)
        matrix.translation += (center_world - center) * 0.8
        copy.matrix_world = matrix
        copies.append(copy)
    for obj in objects:
        hide_temporarily(stack, obj, layer)
    layer.update()
    return copies


def png(size, pixels):
    stride = 4 * size
    rows = b"".join(b"\0" + pixels[y*stride:(y+1)*stride] for y in reversed(range(size)))

    def chunk(kind, payload):
        return struct.pack(">I", len(payload)) + kind + payload + struct.pack(">I", zlib.crc32(kind + payload))

    header = struct.pack(">2I5B", size, size, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows, 3)) + chunk(b"IEND", b"")


def camera(view, points, target, options, space):
    if view == "current":
        return space.region_3d.view_matrix.copy(), space.region_3d.window_matrix.copy(), None
    azimuth, elevation = ((view["azimuth"], view["elevation"]) if isinstance(view, dict) else ANGLES[view])
    a, e = math.radians(azimuth), math.radians(elevation)
    direction = Vector((math.sin(a)*math.cos(e), -math.cos(a)*math.cos(e), math.sin(e)))
    # Explicit basis keeps the top/bottom views aligned to the front axis.
    right = Vector((math.cos(a), math.sin(a), 0))
    up = direction.cross(right)
    radius = max((p-target).length for p in points)
    eye = target + direction * (2*radius + 1)
    rotation = Matrix((right, up, direction)).to_4x4()
    view_matrix = rotation @ Matrix.Translation(-eye)
    auto_span = max(1e-5, 2.20 * max(max(abs((p-target).dot(axis)) for p in points) for axis in (right, up)))
    span = options.get("span", auto_span) / options.get("zoom", 1)
    if options.get("mode") == "game_preview" and "span" not in options:
        span *= 2.6
    depth = 4*radius + 2
    projection = Matrix(((2/span,0,0,0), (0,2/span,0,0), (0,0,-2/depth,-1), (0,0,0,1)))
    return view_matrix, projection, span


@lru_cache(maxsize=1)
def upstream_adapter(path):
    if not path or not Path(path).is_absolute() or not Path(path).is_file():
        raise ValueError("viewport requires the launcher's trusted DFO_ARTIST_UPSTREAM_ADDON path")
    spec = importlib.util.spec_from_file_location("dfo_trusted_blender_mcp", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    # No listener is started, and upstream's operators are never registered.
    return module.BlenderMCPServer()


def upstream_viewport(size):
    start = time.perf_counter()
    adapter = upstream_adapter(os.environ.get("DFO_ARTIST_UPSTREAM_ADDON"))
    window, area, region = viewport()
    with tempfile.TemporaryDirectory(prefix="dfo-viewport-") as directory:
        output = Path(directory) / "viewport.png"
        with bpy.context.temp_override(window=window, area=area, region=region):
            result = adapter.get_viewport_screenshot(max_size=size, filepath=str(output), format="png")
        if not result.get("success"):
            raise RuntimeError(result.get("error", "Upstream viewport capture failed"))
        return [{"view": "current", "mode": "viewport", "method": "upstream_" + result["method"],
                 "width": result["width"], "height": result["height"], "size": size,
                 "mimeType": "image/png", "data": base64.b64encode(output.read_bytes()).decode("ascii"),
                 "capture_ms": round((time.perf_counter()-start)*1000, 2)}]


def capture(options):
    size, mode, views = validate_options(options)
    if mode == "viewport":
        return upstream_viewport(size)
    window, area, region = viewport()
    space = area.spaces.active
    layer = window.view_layer
    images = []
    with bpy.context.temp_override(window=window, area=area, region=region), ExitStack() as stack:
        layer.update()
        geometry = [o for o in layer.objects if o.type in GEOMETRY and o.visible_get(view_layer=layer, viewport=space)]
        names = options.get("objects")
        if options.get("selected"):
            names = [o.name for o in geometry if o.select_get(view_layer=layer)]
            if not names:
                raise ValueError("Select visible geometry in Blender to frame it")
        if names:
            requested = set(names)
            matches = {key for o in geometry for key in (o.name, o.get("bla_id")) if key in requested}
            if matches != requested:
                raise ValueError(f"Unknown or hidden geometry: {sorted(requested - matches)}")
            selected = [o for o in geometry if o.name in requested or o.get("bla_id") in requested]
            for obj in geometry:
                if obj not in selected:
                    hide_temporarily(stack, obj, layer)
            geometry = selected
        if not geometry:
            raise ValueError("No visible geometry to frame")
        temporary(stack, space.overlay, "show_overlays", False)
        temporary(stack, space, "show_gizmo", False)
        shading = space.shading
        style = {"wireframe": "WIREFRAME", "material": "MATERIAL"}.get(mode, "SOLID")
        temporary(stack, shading, "type", style)
        temporary(stack, shading, "light", "FLAT" if mode == "silhouette" else "STUDIO")
        temporary(stack, shading, "color_type", "TEXTURE" if mode in ("material", "game_preview") else "SINGLE")
        temporary(stack, shading, "single_color", (1.,1.,1.) if mode == "silhouette" else (.62,.61,.59))
        temporary(stack, shading, "show_object_outline", False)
        temporary(stack, shading, "show_shadows", mode != "silhouette")
        temporary(stack, shading, "show_specular_highlight", mode != "silhouette")
        temporary(stack, shading, "show_cavity", False)
        temporary(stack, shading, "show_xray", False)
        temporary(stack, shading, "background_type", "VIEWPORT")
        temporary(stack, shading, "background_color", (.08,.085,.10) if mode != "silhouette" else (0.,0.,0.))
        if mode == "exploded":
            geometry = explode(stack, geometry, layer, space)
        layer.update()
        points = bounds(geometry)
        target = Vector(options["target"]) if "target" in options else center_of(points)
        offscreen = gpu.types.GPUOffScreen(size, size)
        stack.callback(offscreen.free)
        for angle in views:
            started = time.perf_counter()
            view, projection, span = camera(angle, points, target, options, space)
            # The current view keeps the original aspect ratio inside a square frame.
            if angle == "current":
                if region.width >= region.height:
                    projection[1] *= region.height / region.width
                else:
                    projection[0] *= region.width / region.height
            offscreen.draw_view3d(window.scene, layer, space, region, view, projection,
                                  do_color_management=True, draw_background=True)
            with offscreen.bind():
                frame = gpu.state.active_framebuffer_get()
                raw = bytes(frame.read_color(0, 0, size, size, 4, 0, "UBYTE"))
            data = base64.b64encode(png(size, raw)).decode("ascii")
            images.append({"view": angle, "mode": mode, "size": size, "mimeType": "image/png",
                           "target": list(target), "span": span, "data": data,
                           "capture_ms": round((time.perf_counter() - started)*1000, 2)})
    layer.update()
    return images
