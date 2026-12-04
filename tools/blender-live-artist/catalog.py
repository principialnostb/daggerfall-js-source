"""Public MCP tool arguments for the equipment workbench."""
def obj(properties, required=()):
    return {"type": "object", "properties": properties, "required": list(required), "additionalProperties": False}


def choice(*values):
    return {"type": "string", "enum": list(values)}


def array(items):
    return {"type": "array", "items": items}


S = {"type": "string"}
I = {"type": "integer"}
N = {"type": "number"}
B = {"type": "boolean"}
V = {"type": "array", "items": N, "minItems": 3, "maxItems": 3}
page = {"offset": I, "limit": I}
guard = {"expected_revision": S}
view = {"views": array({"oneOf": [choice("front", "back", "left", "right", "top", "bottom",
    "three_quarter", "current"), obj({"azimuth": N, "elevation": N}, ["azimuth", "elevation"])]}),
    "size": I, "mode": choice("clay", "material", "wireframe", "exploded", "game_preview", "silhouette", "viewport"),
    "objects": array(S), "selected": B, "span": N, "target": V, "zoom": N}
observe = {**guard, "view": obj(view), "before": B}
region = obj({"center": V, "radius": N, "min": V, "max": V, "name": S, "group": S,
              **{domain: array(I) for domain in ["vertices", "edges", "faces"]}})
edit = obj({"object": S, "op": choice("move", "scale", "smooth", "inflate", "save_region", "transform",
          "curve_point", "thickness", "decimate", "bevel", "material", "uv_project"),
          "region": region, "delta": V, "pivot": V, "scale": V, "location": V, "rotation": V,
          "name": S, "value": N, "apply": B, "strength": N, "iterations": I, "distance": N,
          "material": S, "base_color": array(N), "metallic": N, "roughness": N,
          "axes": choice("xy", "xz", "yz"), "point": I, "spline": I, "co": V, "radius": N},
          ["object", "op"])
edit = {"oneOf": [edit, obj({"op": choice("batch"), "edits": array(edit)}, ["op", "edits"])]}
catalog = {}


def add(name, description, properties, required=()):
    catalog[name] = {"name": name, "description": description, "inputSchema": obj(properties, required)}


add("open_session", "Start a new local Blender working copy of a .blend, or an empty equipment set. The most recently opened session is the default. This server stays bound to the session it opens.", {"source": S})
add("state", "List objects or inspect a single object's dimensions, local bounds, groups and materials.", {**page, "object": S, "query": S})
add("view", "Capture viewport PNGs. Named and azimuth/elevation views are orthographic. Lock span and target across versions. Material shows the shader. Game preview increases viewing distance. The current native viewport mode uses the optional upstream adapter.", {**view, **guard})
add("library", "List local objects available to append from an absolute .blend file.", {"file": S, "query": S, **page}, ["file"])
add("import_piece", "Append named objects from a .blend into the working set and capture.", {**observe, "file": S, "objects": array(S)}, ["file", "objects"])
add("create_piece", "Add an editable mesh or curve to a set collection and capture it. Loft rows are rings or strips of XYZ coordinates.", {**observe, "shape": choice("cube","sphere","cylinder","curve","loft"), "name": S, "collection": S, "location": V, "points": array(V), "rows": array(array(V)), "wrap": B, "size": N, "radius": N}, ["name","shape"])
add("edit_and_view", "Edit a local mesh/curve and capture its new revision atomically. Region is a weighted sphere (center/radius), bounds (min/max), saved name, vertex group, or explicit indices. Coordinates are local. Use move/delta, scale/pivot/scale, inflate/distance or smooth/strength.", {**observe, "edit": edit}, ["edit","expected_revision"])
add("validate", "Count evaluated triangles, open edges, degenerates, UVs and material slots. Optionally check surface intersections against another mesh, e.g. the body.", {"object": S, "against": S}, ["object"])
add("checkpoint", "Save the working set as a uniquely named .blend checkpoint.", {"name": S, **guard}, ["name"])
add("checkpoints", "List this session's saved revisions and recovery checkpoints.", page)
add("restore", "Preserve the current state and open an editable branch from a checkpoint.", {"checkpoint": S, **guard}, ["checkpoint","expected_revision"])
add("reference", "Keep a local art image or grayscale mask in the session and return its artifact ID for comparison. Set show=false to skip the preview.", {"file": S, "show": B}, ["file"])
add("compare", "Compare previously captured images or references. Bounds normalizes scale; frame preserves location. Masks separate art from the body. Landmarks use source pixel coordinates.", {"reference": S, "current": S, "reference_mask": S, "current_mask": S, "size": I, "threshold": I,
        "alignment": choice("bounds","frame"), "reference_crop": array(I), "current_crop": array(I),
        "landmarks": {"type": "object", "additionalProperties": obj({"reference": array(N), "current": array(N)}, ["reference","current"])}}, ["reference","current"])
