"""DFO equipment workbench. MCP JSON-RPC over stdio, with native image content."""
import base64
import hashlib
import io
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import time

from catalog import catalog
from session import current, request, start

endpoint = None
MAX_FILE = 32 * 1024 * 1024


def connection():
    global endpoint
    if endpoint is None:
        endpoint = current()
    return endpoint


def record(data):
    digest = hashlib.sha256(data).hexdigest()
    directory = Path(connection()["workspace"]) / "images"
    directory.mkdir(exist_ok=True)
    path = directory / (digest + ".png")
    if not path.exists():
        with tempfile.NamedTemporaryFile(dir=directory, delete=False) as temp:
            temp.write(data)
        os.replace(temp.name, path)
    return digest


def load_image(key):
    if not isinstance(key, str) or not re.fullmatch(r"[0-9a-f]{64}", key):
        raise ValueError("Expected an image ID returned by view, edit_and_view or reference")
    return (Path(connection()["workspace"]) / "images" / (key + ".png")).read_bytes()


def reference(args):
    from PIL import Image, ImageOps
    path = Path(args["file"])
    if not path.is_absolute() or str(path).startswith(("//", "\\\\")) or path.stat().st_size > MAX_FILE:
        raise ValueError("Choose a local image up to 32 MiB")
    with Image.open(path, formats=("PNG", "JPEG", "WEBP")) as im:
        if im.width * im.height > 16_000_000:
            raise ValueError("Choose PNG, JPEG or WebP of at most 16 megapixels")
        # Store both the thumbnail and the comparison artifact in display coordinates.
        oriented = ImageOps.exif_transpose(im).convert("RGBA")
        out = io.BytesIO()
        oriented.save(out, format="PNG")
        raw = out.getvalue()
        if len(raw) > MAX_FILE:
            raise ValueError("Decoded reference PNG exceeds 32 MiB")
        key = record(raw)
        result = {"image_id": key, "name": path.name, "dimensions": list(oriented.size)}
        if args.get("show", True):
            oriented.thumbnail((512, 512))
            out = io.BytesIO()
            oriented.save(out, format="PNG")
            result["images"] = [{"view": "reference thumbnail", "mimeType": "image/png",
                                 "data": base64.b64encode(out.getvalue()).decode("ascii")}]
        return result


def compare(args):
    from comparison import compare_images
    args = dict(args)
    for key in ("reference_mask", "current_mask"):
        if key in args:
            args[key] = load_image(args[key])
    ref, current = args.pop("reference"), args.pop("current")
    picture, metrics = compare_images(load_image(ref), load_image(current), **args)
    return {"reference": ref, "current": current, "metrics": metrics,
            "images": [{"view": "comparison","mimeType": "image/png",
                        "data": base64.b64encode(picture).decode("ascii")}]}


def call(name, args):
    global endpoint
    spec = catalog[name]["inputSchema"]
    if not isinstance(args,dict) or set(args) - spec["properties"].keys() or set(spec["required"]) - args.keys():
        raise ValueError(f"Invalid arguments for {name}. See tools/list.")
    began = time.perf_counter()
    if name == "open_session":
        result = start(args.get("source"))
        endpoint = result.pop("_connection")
    elif name == "reference":
        result = reference(args)
    elif name == "compare":
        result = compare(args)
    else:
        result = request(connection(), name, args)
    content, frames = [], []
    for img in result.pop("images", []):
        data = img.pop("data")
        img["image_id"] = record(base64.b64decode(data, validate=True))
        frames.append(img)
        content.append({"type":"image", "mimeType":img["mimeType"], "data":data})
    if frames:
        result["frames"] = frames
    result["elapsed_ms"] = round((time.perf_counter()-began)*1000,1)
    content.insert(0, {"type":"text","text":json.dumps(result, ensure_ascii=False)})
    return {"content":content}


def handle(msg):
    if not isinstance(msg, dict) or msg.get("jsonrpc") != "2.0":
        return {"jsonrpc":"2.0", "id":None, "error":{"code":-32600,"message":"Invalid Request"}}
    if "id" not in msg:
        return None
    method, params = msg.get("method"), msg.get("params", {})
    response = {"jsonrpc":"2.0","id":msg["id"]}
    if method == "initialize":
        versions = ("2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05")
        v = params.get("protocolVersion")
        response["result"] = {"protocolVersion":v if v in versions else versions[0], "capabilities":{"tools":{}},
                              "serverInfo":{"name":"dfo-live-artist","version":"1.0.0"}}
    elif method == "ping":
        response["result"] = {}
    elif method == "tools/list":
        response["result"] = {"tools":list(catalog.values())}
    elif method == "tools/call":
        try:
            response["result"] = call(params.get("name"), params.get("arguments",{}))
        except Exception as exc:
            response["result"] = {"content":[{"type":"text","text":str(exc) or type(exc).__name__}], "isError":True}
    else:
        response["error"] = {"code":-32601,"message":"Method not found"}
    return response


def main():
    for raw in sys.stdin.buffer:
        try:
            response = handle(json.loads(raw))
        except (ValueError, TypeError, AttributeError):
            response = {"jsonrpc":"2.0","id":None,"error":{"code":-32700,"message":"Invalid JSON-RPC message"}}
        if response is not None:
            sys.stdout.buffer.write(json.dumps(response,separators=(",", ":")).encode() + b"\n")
            sys.stdout.buffer.flush()


if __name__ == "__main__":
    main()
