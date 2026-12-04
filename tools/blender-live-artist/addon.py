"""DFO Live Artist bridge. Run this in the isolated working copy via the launcher."""

bl_info = {"name": "DFO Blender Live Artist", "author": "DFO", "version": (1, 0, 0),
           "blender": (5, 2, 0), "category": "Development"}

import hmac
import json
import os
from pathlib import Path
import secrets
import socket
import sys
import time

import bpy
from bpy.app.handlers import persistent

MODULE_DIR = str(Path(__file__).resolve().parent)
if MODULE_DIR not in sys.path:
    sys.path.insert(0, MODULE_DIR)
import capture

listener = None
peers = {}
token = ""
session = secrets.token_hex(8)
generation = 0
busy = False
cache = {}
display_signature = None
LIMIT = 512 * 1024


def revision():
    return f"{session}-{generation}"


def invalidate():
    global generation
    generation += 1
    cache.clear()


@persistent
def scene_update(scene, graph):
    if not busy and any(graph.updates):
        invalidate()


@persistent
def new_file(*unused):
    invalidate()


def check_viewport_changes():
    # UI visibility and selection may change without touching any mesh ID.
    global display_signature
    try:
        window, area, _ = capture.viewport()
    except RuntimeError:
        return
    layer, space = window.view_layer, area.spaces.active
    view = window.scene.view_settings
    signature = (
        window.scene.as_pointer(), layer.name, space.as_pointer(), window.scene.frame_current_final,
        view.view_transform, view.look, view.exposure, view.gamma, bpy.context.mode,
        tuple((o.as_pointer(), o.select_get(view_layer=layer)) for o in layer.objects
              if o.visible_get(view_layer=layer, viewport=space)),
        space.shading.studio_light, space.shading.studiolight_rotate_z,
        bool(space.local_view), space.clip_start, space.clip_end,
    )
    if display_signature is not None and signature != display_signature:
        invalidate()
    display_signature = signature


def images(options, stage=None):
    # Refresh the active view matrix every time. Standard views can reuse a
    # frame until a depsgraph/file/undo event or bridge mutation intervenes.
    window, area, region = capture.viewport()
    space = area.spaces.active
    key = (window.scene.as_pointer(), window.view_layer.name, space.as_pointer(),
           bool(space.local_view), window.scene.frame_current, json.dumps(options, sort_keys=True))
    allow_cache = "current" not in options.get("views", []) and bpy.context.mode == "OBJECT"
    if allow_cache and key in cache:
        frames = cache[key]
        hit = True
    else:
        frames = capture.capture(options)
        hit = False
        if allow_cache:
            # Bound the number of retained image bytes as well as cache entries.
            if len(cache) >= 8 or sum(len(x["data"]) for v in cache.values() for x in v) > 12*1024*1024:
                cache.clear()
            cache[key] = frames
    return [dict(frame, revision=revision(), cached=hit, stage=stage) for frame in frames]


def dispatch(tool, arguments):
    global busy
    if not isinstance(arguments, dict):
        raise ValueError("arguments must be an object")
    if tool == "ping":
        return {"revision": revision(), "blender": bpy.app.version_string}
    # Flush native UI edits before testing the caller's revision.
    bpy.context.view_layer.update()
    check_viewport_changes()
    guard = arguments.get("expected_revision")
    if guard is not None and guard != revision():
        raise ValueError(f"Revision changed; request state or view again (current {revision()})")
    if tool not in ("view", "state", "validate", "checkpoint", "checkpoints", "library", "restore", "edit_and_view",
                    "import_piece", "create_piece"):
        raise ValueError(f"Unknown tool: {tool}")
    busy = True
    try:
        if tool == "view":
            return {"images": images(arguments), "revision": revision()}
        import modeling
        action = "edit" if tool == "edit_and_view" else tool
        if action in ("edit", "create_piece", "import_piece"):
            opts = arguments.get("view", {})
            capture.validate_options(opts)
            args = arguments["edit"] if action == "edit" else arguments
            before = images(opts, "before") if arguments.get("before") else []
            mutation_start = time.perf_counter()
            try:
                with modeling.transaction(action, args):
                    change = modeling.dispatch(action, args)
                    bpy.context.view_layer.update()
                    check_viewport_changes()
                    edit_ms = round((time.perf_counter() - mutation_start)*1000, 2)
                    invalidate()
                    after = images(opts, "after")
            except Exception:
                invalidate()
                raise
            # Commit may release a replaced mesh datablock. Drain notifications
            # before publishing the revision the next edit will compare against.
            bpy.context.view_layer.update()
            check_viewport_changes()
            for frame in after:
                frame["revision"] = revision()
            return {"change": change, "images": before + after, "revision": revision(), "edit_ms": edit_ms}
        if action == "restore":
            invalidate()
        result = modeling.dispatch(action, arguments)
        bpy.context.view_layer.update()
        check_viewport_changes()
        return dict(result, revision=revision())
    finally:
        busy = False


def close_peer(conn):
    peers.pop(conn, None)
    conn.close()


def handle(payload):
    start = time.perf_counter()
    try:
        request = json.loads(payload)
        supplied = request.get("token")
        if not isinstance(supplied, str) or not supplied.isascii() or not hmac.compare_digest(token, supplied):
            raise ValueError("Unauthorized")
        result = dispatch(request["tool"], request.get("arguments", {}))
        result["operation_ms"] = round((time.perf_counter() - start)*1000, 2)
        response = {"ok": True, "result": result}
    except Exception as exc:
        response = {"ok": False, "error": str(exc) or type(exc).__name__, "revision": revision()}
    return memoryview(json.dumps(response, separators=(",", ":")).encode() + b"\n")


def tick():
    # Nonblocking, bounded socket IO and all bpy work run on Blender's timer.
    # Each accepted connection submits exactly one delimited request.
    if listener is None:
        return None
    try:
        conn, _ = listener.accept()
        if len(peers) >= 8:
            conn.close()
        else:
            conn.setblocking(False)
            peers[conn] = [bytearray(), None, time.monotonic()]
    except BlockingIOError:
        pass
    for conn, peer in list(peers.items()):
        try:
            if time.monotonic() - peer[2] > 20:
                close_peer(conn)
                continue
            if peer[1] is None:
                data = conn.recv(65536)
                if not data:
                    close_peer(conn)
                    continue
                peer[0].extend(data)
                if len(peer[0]) > LIMIT:
                    close_peer(conn)
                    continue
                if b"\n" not in peer[0]:
                    continue
                peer[1] = handle(peer[0].partition(b"\n")[0])
                peer[2] = time.monotonic()
            sent = conn.send(peer[1][:1024*1024])
            peer[1] = peer[1][sent:]
            if not peer[1]:
                close_peer(conn)
        except BlockingIOError:
            continue
        except OSError:
            close_peer(conn)
    return 0.01 if peers else 0.025


def register():
    global listener, token
    if listener is not None:
        return
    token = os.environ.get("DFO_ARTIST_TOKEN", "")
    if len(token) < 24 or not token.isascii():
        raise RuntimeError("Use the launcher to supply a private DFO_ARTIST_TOKEN of at least 24 ASCII characters")
    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        server.bind(("127.0.0.1", int(os.environ.get("DFO_ARTIST_PORT", "9877"))))
        server.listen(8)
        server.setblocking(False)
    except Exception:
        server.close()
        raise
    listener = server
    bpy.app.handlers.depsgraph_update_post.append(scene_update)
    for hooks in (bpy.app.handlers.load_post, bpy.app.handlers.undo_post, bpy.app.handlers.redo_post):
        hooks.append(new_file)
    bpy.app.timers.register(tick, persistent=True)
    print(f"DFO Live Artist listening locally on port {listener.getsockname()[1]}", flush=True)


def unregister():
    global listener
    if bpy.app.timers.is_registered(tick):
        bpy.app.timers.unregister(tick)
    if listener is not None:
        listener.close()
        listener = None
    for conn in list(peers):
        close_peer(conn)
    for hooks, handler in ((bpy.app.handlers.depsgraph_update_post, scene_update),
                           (bpy.app.handlers.load_post, new_file), (bpy.app.handlers.undo_post, new_file),
                           (bpy.app.handlers.redo_post, new_file)):
        if handler in hooks:
            hooks.remove(handler)
    invalidate()


if __name__ == "__main__":
    register()
