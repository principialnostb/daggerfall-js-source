"""Blender-side artist operations. Called synchronously by the add-on's main-thread timer."""
import math
import os
import re
import shutil
import uuid
from contextlib import ExitStack, contextmanager
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def number(value, low=-1e7, high=1e7):
    if type(value) not in (int, float) or not math.isfinite(value) or not low <= value <= high:
        raise ValueError(f"Expected finite number in [{low}, {high}]")
    return float(value)


def vec(value, size=3):
    if not isinstance(value, (tuple, list)) or len(value) != size:
        raise ValueError(f"Expected {size} coordinates")
    return Vector(tuple(number(x) for x in value))


def label(value):
    if not isinstance(value, str) or not value.strip() or len(value.encode("utf-8")) > 63:
        raise ValueError("Expected a nonempty name of at most 63 UTF-8 bytes")
    return value


def object_for(key):
    matches = [o for o in bpy.context.scene.objects if key and (o.name == key or o.get("bla_id") == key)]
    if len(matches) != 1:
        raise ValueError(f"Expected one scene object for {key!r}, found {len(matches)}. Use its exact name.")
    return matches[0]


def identify(obj):
    # Blender's Duplicate Object copies custom properties. Repair the selected copy on edit.
    uid = obj.get("bla_id")
    if not uid or any(o != obj and o.get("bla_id") == uid for o in bpy.context.scene.objects):
        obj["bla_id"] = uuid.uuid4().hex
    return obj["bla_id"]


def initialize_ids():
    """Assign permanent handles when the launcher detaches a working scene from its source."""
    editable_session()
    used = set()
    for obj in bpy.context.scene.objects:
        if obj.type not in ("MESH", "CURVE") or obj.library or obj.override_library:
            continue
        uid = obj.get("bla_id")
        if not isinstance(uid, str) or not uid or uid in used:
            uid = obj["bla_id"] = uuid.uuid4().hex
        used.add(uid)


def summary(obj):
    record = {"name": obj.name, "id": obj.get("bla_id") or obj.name, "type": obj.type}
    if obj.type == "MESH":
        record.update(vertices=len(obj.data.vertices), faces=len(obj.data.polygons))
    return record


def page(records, args):
    limit, offset = args.get("limit", 40), args.get("offset", 0)
    if type(limit) != int or not 1 <= limit <= 200 or type(offset) != int or offset < 0:
        raise ValueError("limit must be 1..200 and offset nonnegative")
    return {"total": len(records), "offset": offset, "items": records[offset:offset + limit]}


def state(args):
    if "object" not in args:
        objs = sorted(bpy.context.scene.objects, key=lambda obj: obj.name)
        query = args.get("query", "").casefold()
        result = page([summary(o) for o in objs if query in o.name.casefold()], args)
        result["file"] = bpy.data.filepath
        return result
    obj = object_for(args["object"])
    result = summary(obj)
    result.update(collections=[c.name for c in obj.users_collection], dimensions=list(obj.dimensions),
                  location=list(obj.location), modifiers=[m.name for m in obj.modifiers],
                  materials=[s.name for s in obj.material_slots])
    if obj.type == "MESH":
        result.update(local_bounds=[list(obj.bound_box[i]) for i in (0, 6)],
                      regions=[a.name[4:] for a in obj.data.attributes if a.name.startswith("bla:")],
                      groups=[g.name for g in obj.vertex_groups][:100])
    return result


def region_weights(obj, region):
    mesh = obj.data
    if not isinstance(region, dict):
        raise ValueError("region must be an object; {} selects the entire mesh")
    if not region:
        return {v.index: 1.0 for v in mesh.vertices}
    if set(region) == {"center", "radius"}:
        center = vec(region["center"])
        radius = number(region["radius"], 1e-9)
        weights = {}
        for v in mesh.vertices:
            t = max(0, 1 - (v.co - center).length / radius)
            if t:
                weights[v.index] = t * t * (3 - 2 * t)
        return weights
    if set(region) == {"min", "max"}:
        lo, hi = vec(region["min"]), vec(region["max"])
        return {v.index: 1.0 for v in mesh.vertices if all(lo[i] <= v.co[i] <= hi[i] for i in range(3))}
    if set(region) == {"name"}:
        attr = mesh.attributes.get("bla:" + label(region["name"]))
        if not attr or attr.domain != "POINT" or attr.data_type != "FLOAT":
            raise ValueError("Unknown saved mesh region")
        return {i: elem.value for i, elem in enumerate(attr.data) if elem.value > 0}
    if set(region) == {"group"}:
        group = obj.vertex_groups.get(region["group"])
        if group is None:
            raise ValueError("Unknown vertex group")
        return {v.index: g.weight for v in mesh.vertices for g in v.groups if g.group == group.index and g.weight > 0}
    if len(region) == 1:
        domain, indices = next(iter(region.items()))
        elements = {"vertices": mesh.vertices, "edges": mesh.edges, "faces": mesh.polygons}.get(domain)
        if elements is not None and isinstance(indices, list):
            if any(type(i) != int or not 0 <= i < len(elements) for i in indices):
                raise ValueError(f"Invalid {domain} index")
            if domain == "vertices":
                return dict.fromkeys(indices, 1.0)
            return {v: 1.0 for i in indices for v in elements[i].vertices}
    raise ValueError("Select by sphere, bounds, saved name, group or vertex/edge/face indices")


def deform(obj, args):
    op, mesh = args["op"], obj.data
    weights = region_weights(obj, args.get("region", {}))
    if not weights:
        raise ValueError("Region does not contain any vertices")
    if op == "save_region":
        name = "bla:" + label(args["name"])
        if len(name.encode()) > 63 or mesh.attributes.get(name):
            raise ValueError("Region name too long or already used")
        attr = mesh.attributes.new(name, "FLOAT", "POINT")
        for i, w in weights.items():
            attr.data[i].value = w
    elif op == "smooth":
        strength = number(args.get("strength", 0.5), 0, 1)
        iterations = args.get("iterations", 1)
        if type(iterations) != int or not 1 <= iterations <= 20:
            raise ValueError("iterations must be 1..20")
        neighbors = {i: [] for i in weights}
        for edge in mesh.edges:
            a, b = edge.vertices
            if a in neighbors:
                neighbors[a].append(b)
            if b in neighbors:
                neighbors[b].append(a)
        for _ in range(iterations):
            targets = {i: sum((mesh.vertices[j].co for j in adj), Vector()) / len(adj)
                       for i, adj in neighbors.items() if adj}
            for i, target in targets.items():
                v = mesh.vertices[i]
                v.co = v.co.lerp(target, weights[i] * strength)
    elif op == "scale":
        pivot, scale = vec(args["pivot"]), vec(args["scale"])
        for i, weight in weights.items():
            v = mesh.vertices[i]
            v.co = v.co.lerp(pivot + (v.co - pivot) * scale, weight)
    elif op == "inflate":
        strength = number(args["distance"])
        displacements = {i: mesh.vertices[i].normal * (w * strength) for i, w in weights.items()}
        for i, delta in displacements.items():
            mesh.vertices[i].co += delta
    else:
        delta = vec(args["delta"])
        for i, weight in weights.items():
            mesh.vertices[i].co += delta * weight
    mesh.update()
    return {"affected_vertices": len(weights)}


def edit(args):
    obj, op = object_for(args["object"]), args["op"]
    if op == "transform":
        if not any(k in args for k in ("location", "rotation", "scale")):
            raise ValueError("Set location, XYZ Euler rotation (radians), or scale")
        if "location" in args:
            obj.location = vec(args["location"])
        if "rotation" in args:
            obj.rotation_mode = "XYZ"
            obj.rotation_euler = vec(args["rotation"])
        if "scale" in args:
            obj.scale = vec(args["scale"])
        return {}
    if op == "curve_point" and obj.type == "CURVE":
        spline_index, point_index = args.get("spline", 0), args["point"]
        if type(spline_index) != int or not 0 <= spline_index < len(obj.data.splines):
            raise ValueError("Invalid spline index")
        spline = obj.data.splines[spline_index]
        is_bezier = spline.type == "BEZIER"
        points = spline.bezier_points if is_bezier else spline.points
        if type(point_index) != int or not 0 <= point_index < len(points):
            raise ValueError("Invalid control point index")
        point = points[point_index]
        co = vec(args["co"])
        point.co = co if is_bezier else (*co, point.co.w)
        if "radius" in args:
            point.radius = number(args["radius"], 0, 10000)
        return {"affected_points": 1}
    if obj.type != "MESH":
        raise ValueError("This edit requires a mesh")
    if op in ("move", "smooth", "scale", "inflate", "save_region"):
        return deform(obj, args)
    if op in ("thickness", "decimate", "bevel"):
        kind, field, low, high = {"thickness": ("SOLIDIFY", "thickness", -1000, 1000),
                                  "decimate": ("DECIMATE", "ratio", 0.001, 1),
                                  "bevel": ("BEVEL", "width", 0, 1000)}[op]
        value = number(args["value"], low, high)
        modifier = obj.modifiers.new("Artist " + op, kind)
        setattr(modifier, field, value)
        if args.get("apply"):
            if len(obj.modifiers) != 1:
                raise ValueError("Apply on a mesh with no preceding modifiers, or leave this modifier live")
            with bpy.context.temp_override(object=obj, active_object=obj):
                if "FINISHED" not in bpy.ops.object.modifier_apply(modifier=modifier.name):
                    raise RuntimeError("Could not apply modifier")
        return {"modifier": kind, "applied": bool(args.get("apply"))}
    if op == "material":
        name = label(args["material"])
        material = bpy.data.materials.get(name)
        if "base_color" in args:
            if material:
                raise ValueError("Choose an unused name for the new material, or omit base_color to reuse it")
            rgba = [number(x, 0, 1) for x in vec(args["base_color"], 4)]
            metallic = number(args.get("metallic", 0), 0, 1)
            roughness = number(args.get("roughness", 0.5), 0, 1)
            material = bpy.data.materials.new(name)
            material.diffuse_color = rgba
            material.metallic = metallic
            material.roughness = roughness
            material.use_nodes = True
            bsdf = material.node_tree.nodes.get("Principled BSDF")
            bsdf.inputs["Base Color"].default_value = rgba
            bsdf.inputs["Metallic"].default_value = metallic
            bsdf.inputs["Roughness"].default_value = roughness
        if material is None:
            raise ValueError("Supply base_color to create a material, or select an existing material")
        slots = obj.data.materials
        index = slots.find(material.name)
        if index < 0:
            slots.append(material)
            index = len(slots) - 1
        weights = region_weights(obj, args.get("region", {}))
        affected = 0
        for poly in obj.data.polygons:
            if all(i in weights for i in poly.vertices):
                poly.material_index = index
                affected += 1
        if not affected:
            raise ValueError("Region contains no whole faces")
        return {"affected_faces": affected}
    if op == "uv_project":
        axes = args.get("axes", "xz")
        if axes not in ("xy", "xz", "yz"):
            raise ValueError("axes must be xy, xz or yz")
        mesh = obj.data
        u, v = ("xyz".index(a) for a in axes)
        weights = region_weights(obj, args.get("region", {}))
        loops = [li for p in mesh.polygons if all(i in weights for i in p.vertices) for li in p.loop_indices]
        if not loops:
            raise ValueError("Region contains no whole faces")
        coords = [mesh.vertices[mesh.loops[li].vertex_index].co for li in loops]
        lo = [min(c[i] for c in coords) for i in (u, v)]
        span = max(max(c[u] for c in coords) - lo[0], max(c[v] for c in coords) - lo[1], 1e-12)
        uv = mesh.uv_layers.active or mesh.uv_layers.new(name="UVMap")
        for li, c in zip(loops, coords):
            uv.uv[li].vector = ((c[u]-lo[0])/span, (c[v]-lo[1])/span)
        return {"uv_loops": len(loops)}
    raise ValueError(f"Unknown edit {op!r}")


def create_piece(args):
    shape, name = args["shape"], label(args["name"])
    if shape == "curve":
        points = [vec(p) for p in args["points"]]
        if not 2 <= len(points) <= 5000:
            raise ValueError("Provide 2..5000 control points")
        data = bpy.data.curves.new(name, "CURVE")
        data.dimensions = "3D"
        data.bevel_depth = number(args.get("radius", 0.02), 0, 1000)
        spline = data.splines.new("BEZIER")
        spline.bezier_points.add(len(points) - 1)
        for point, co in zip(spline.bezier_points, points):
            point.co = co
            point.handle_left_type = point.handle_right_type = "AUTO"
    elif shape == "loft":
        rows = [[vec(p) for p in row] for row in args["rows"]]
        n = len(rows[0]) if rows else 0
        if len(rows) < 2 or n < 2 or len(rows)*n > 100000 or any(len(r) != n for r in rows):
            raise ValueError("Provide rectangular 2x2 or larger rows of XYZ points, at most 100000 vertices")
        wrap = args.get("wrap", False)
        if wrap and n < 3:
            raise ValueError("Closed section requires three or more points")
        faces = [(i*n+j, i*n+(j+1)%n, (i+1)*n+(j+1)%n, (i+1)*n+j)
                 for i in range(len(rows)-1) for j in range(n if wrap else n-1)]
        data = bpy.data.meshes.new(name)
        data.from_pydata([p for row in rows for p in row], [], faces)
        data.update()
    elif shape in ("cube", "sphere", "cylinder"):
        size = number(args.get("size", 1), 1e-6, 10000)
        data = bpy.data.meshes.new(name)
        bm = bmesh.new()
        try:
            if shape == "cube":
                bmesh.ops.create_cube(bm, size=size)
            elif shape == "sphere":
                bmesh.ops.create_uvsphere(bm, u_segments=32, v_segments=16, radius=size/2)
            else:
                bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=32,
                                      radius1=size/2, radius2=size/2, depth=size)
            bm.to_mesh(data)
        finally:
            bm.free()
    else:
        raise ValueError("Choose cube, sphere, cylinder, curve or loft")
    return data


def blend_path(args):
    path = Path(args["file"]).expanduser()
    if str(path).startswith(("//", "\\\\")) or not path.is_absolute():
        raise ValueError("Use an absolute local .blend file path")
    path = path.resolve(strict=True)
    if path.suffix.lower() != ".blend" or not path.is_file():
        raise ValueError("Expected a .blend file")
    return path


def library(args):
    with bpy.data.libraries.load(str(blend_path(args)), link=False) as (source, _):
        names = sorted(n for n in source.objects if args.get("query", "").casefold() in n.casefold())
    return page(names, args)


def import_piece(args):
    names = args["objects"]
    if not isinstance(names, list) or not 1 <= len(names) <= 200 or len(set(names)) != len(names):
        raise ValueError("Choose 1..200 distinct object names from library")
    with bpy.data.libraries.load(str(blend_path(args)), link=False) as (source, target):
        missing = set(names).difference(source.objects)
        if missing:
            raise ValueError(f"Unknown source objects: {sorted(missing)[:10]}")
        target.objects = names
    objects = list(target.objects)
    # A fitted mesh can depend on its armature or parent even when only the mesh was requested.
    for obj in objects:
        deps = [obj.parent] + [m.object for m in obj.modifiers if m.type == "ARMATURE"]
        objects.extend(d for d in deps if d and d not in objects and d.name not in bpy.context.scene.objects)
        if obj.name not in bpy.context.scene.objects:
            bpy.context.scene.collection.objects.link(obj)
        identify(obj)
    return {"imported": [summary(o) for o in objects]}


def validate(args):
    obj = object_for(args["object"])
    if obj.type != "MESH":
        raise ValueError("validate requires a mesh")
    dg = bpy.context.evaluated_depsgraph_get()

    def mesh_tree(source):
        evaluated = source.evaluated_get(dg)
        mesh = evaluated.to_mesh()
        try:
            return BVHTree.FromPolygons([evaluated.matrix_world @ v.co for v in mesh.vertices],
                                        [p.vertices[:] for p in mesh.polygons])
        finally:
            evaluated.to_mesh_clear()

    evaluated = obj.evaluated_get(dg)
    mesh = evaluated.to_mesh()
    bm = bmesh.new()
    try:
        bm.from_mesh(mesh)
        result = {"object": obj.name, "evaluated_vertices": len(mesh.vertices),
                  "triangles": sum(len(p.vertices) - 2 for p in mesh.polygons),
                  "degenerate_faces": sum(p.calc_area() < 1e-12 for p in bm.faces),
                  "boundary_edges": sum(e.is_boundary for e in bm.edges),
                  "nonmanifold_nonboundary_edges": sum(not e.is_manifold and not e.is_boundary for e in bm.edges),
                  "uv_layers": [uv.name for uv in mesh.uv_layers],
                  "material_slots": len(mesh.materials)}
    finally:
        bm.free()
        evaluated.to_mesh_clear()
    if "against" in args:
        other = object_for(args["against"])
        if other == obj or other.type != "MESH":
            raise ValueError("against requires a different mesh object")
        overlaps = mesh_tree(obj).overlap(mesh_tree(other))
        result.update(against=other.name, intersecting_face_pairs=len(overlaps), face_pair_sample=overlaps[:8])
    return result


def workspace():
    raw = os.environ.get("DFO_ARTIST_WORKSPACE")
    if not raw or not Path(raw).is_absolute():
        raise ValueError("Launcher must set an absolute DFO_ARTIST_WORKSPACE")
    return Path(raw).resolve(strict=True)


def editable_session():
    root = workspace()
    if bpy.data.filepath:
        current = Path(bpy.data.filepath).resolve()
        if not current.is_relative_to(root) or (current.parent == root / "checkpoints" and not current.name.startswith("branch-")):
            raise ValueError("Open an editable session working copy or restore a checkpoint to edit")
    if bpy.context.mode != "OBJECT":
        raise ValueError("Finish the current interactive edit and return to Object Mode")
    return root


@contextmanager
def transaction(action, args):
    """Rollback the geometry if the change, dependency update, or its requested image fails."""
    editable_session()
    if action in ("import_piece", "create_piece"):
        existing = set(bpy.data.user_map())
        try:
            yield
        except Exception:
            new_ids = set(bpy.data.user_map()).difference(existing)
            if new_ids:
                bpy.data.batch_remove(ids=new_ids)
            raise
        return
    if action != "edit":
        raise ValueError("Unsupported transaction action")
    if args.get("op") == "batch":
        edits = args["edits"]
        if not isinstance(edits, list) or not 1 <= len(edits) <= 32:
            raise ValueError("A batch requires 1..32 edits")
        grouped = {}
        for item in edits:
            if not isinstance(item, dict) or item.get("op") == "batch":
                raise ValueError("A batch contains individual edits")
            grouped.setdefault(object_for(item["object"]).name, []).append(item["op"])
        with ExitStack() as stack:
            for name, ops in grouped.items():
                # A single working mesh per object even when several brush strokes hit it.
                op = "transform" if all(o == "transform" for o in ops) else "mixed"
                stack.enter_context(transaction("edit", {"object": name, "op": op}))
            yield
        return
    obj = object_for(args["object"])
    if obj.type not in ("MESH", "CURVE") or obj.library or obj.override_library:
        raise ValueError("Edit a local mesh or curve in the session scene")
    uid = obj.get("bla_id")
    # Keep all external users (and linked duplicates) on their original data.
    original = obj.data
    copy_data = args.get("op") != "transform"
    data_set = bpy.data.meshes if obj.type == "MESH" else bpy.data.curves
    modifiers = {m.as_pointer() for m in obj.modifiers}
    materials = set(bpy.data.materials) if args["op"] in ("mixed", "material") else None
    transforms = (obj.location.copy(), obj.scale.copy(), obj.rotation_mode, obj.rotation_euler.copy(),
                  obj.rotation_quaternion.copy(), tuple(obj.rotation_axis_angle))
    if copy_data:
        obj.data = original.copy()
    try:
        yield
    except Exception:
        for m in list(obj.modifiers):
            if m.as_pointer() not in modifiers:
                obj.modifiers.remove(m)
        if copy_data:
            discarded = obj.data
            obj.data = original
            if discarded.users == 0:
                data_set.remove(discarded)
        if materials is not None:
            for material in set(bpy.data.materials).difference(materials):
                if material.users == 0:
                    bpy.data.materials.remove(material)
        if args.get("op") in ("mixed", "transform"):
            obj.location, obj.scale, obj.rotation_mode, obj.rotation_euler, obj.rotation_quaternion, obj.rotation_axis_angle = transforms
        if uid is None:
            if "bla_id" in obj:
                del obj["bla_id"]
        else:
            obj["bla_id"] = uid
        raise
    else:
        if copy_data and original.users == 0 and not original.library:
            old_name = original.name
            data_set.remove(original)
            obj.data.name = old_name


def history_dir():
    root = workspace()
    directory = root / "checkpoints"
    if directory.resolve().parent != root or directory.is_symlink():
        raise ValueError("Checkpoint directory must be inside the session workspace")
    directory.mkdir(exist_ok=True)
    return directory


def checkpoint(args):
    editable_session()
    name = args.get("name", "checkpoint")
    if not isinstance(name, str) or not re.fullmatch(r"[\w -]{1,60}", name):
        raise ValueError("Use 1..60 letters, digits, spaces, hyphens or underscores")
    key = f"{uuid.uuid4().hex}-{name}"
    dest = history_dir() / (key + ".blend")
    try:
        status = bpy.ops.wm.save_as_mainfile(filepath=str(dest), copy=True, relative_remap=True)
        if "FINISHED" not in status or not dest.stat().st_size:
            raise RuntimeError("Blender failed to write checkpoint")
    except Exception:
        dest.unlink(missing_ok=True)
        raise
    return {"checkpoint": key, "name": name}


def checkpoints(args):
    files = sorted((f for f in history_dir().glob("*.blend") if re.fullmatch(r"[0-9a-f]{32}-[\w -]{1,60}", f.stem)),
                   key=lambda f: f.stat().st_mtime_ns, reverse=True)
    return page([f.stem for f in files], args)


def restore(args):
    key = args["checkpoint"]
    if not isinstance(key, str) or not re.fullmatch(r"[0-9a-f]{32}-[\w -]{1,60}", key):
        raise ValueError("Invalid checkpoint ID")
    directory = history_dir()
    source = (directory / (key + ".blend")).resolve(strict=True)
    if source.parent != directory:
        raise ValueError("Checkpoint outside session history")
    recovery = checkpoint({"name": "before restore"})["checkpoint"]
    # Keep identical relative-path resolution when opening the editable branch.
    branch = directory / f"branch-{uuid.uuid4().hex}.blend"
    shutil.copyfile(source, branch)
    if "FINISHED" not in bpy.ops.wm.open_mainfile(filepath=str(branch), load_ui=False, use_scripts=False):
        raise RuntimeError(f"Blender failed to load checkpoint. Recovery: {recovery}")
    return {"restored": key, "recovery": recovery, "working_file": str(branch)}


def dispatch(action, args):
    if action == "edit":
        if args.get("op") == "batch":
            return {"op": "batch", "changes": [dispatch("edit", item) for item in args["edits"]]}
        changes = edit(args)
        obj = object_for(args["object"])
        identify(obj)
        return dict(summary(obj), op=args["op"], **changes)
    if action == "create_piece":
        data = create_piece(args)
        obj = bpy.data.objects.new(label(args["name"]), data)
        group = bpy.context.scene.collection
        if "collection" in args:
            group_name = label(args["collection"])
            group = group.children.get(group_name) or bpy.data.collections.new(group_name)
            if group.name not in bpy.context.scene.collection.children:
                bpy.context.scene.collection.children.link(group)
        group.objects.link(obj)
        obj.location = vec(args.get("location", [0, 0, 0]))
        identify(obj)
        return summary(obj)
    calls = {"state": state, "validate": validate, "import_piece": import_piece, "library": library,
             "checkpoint": checkpoint, "checkpoints": checkpoints, "restore": restore}
    if action not in calls:
        raise ValueError(f"Unknown artist operation: {action}")
    return calls[action](args)
