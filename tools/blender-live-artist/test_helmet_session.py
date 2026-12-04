"""Exercise the real stdio toolchain on the project's archived horned helmet.

Run inspect, read the pictures, then shape and verify. Each stage writes only to
the new Blender session directory. Arguments to inspect identify local sources.
"""
import argparse
import base64
import json
from pathlib import Path
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
LOCKED = dict(views=["front","three_quarter"], target=[0,0,.3], span=4.2, size=512, mode="clay")


class Probe:
    def __init__(self):
        self.server = subprocess.Popen(["node",str(HERE / "mcp.mjs")],
            stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        self.sequence = 0
        self.out = None
        self.timings = []
        self.rpc("initialize", {"protocolVersion":"2025-06-18","capabilities":{},
                                "clientInfo":{"name":"helmet-probe","version":"1"}})
        self.server.stdin.write(b'{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
        self.server.stdin.flush()
        assert any(t["name"] == "view" for t in self.rpc("tools/list",{})["tools"])

    def rpc(self, method, params):
        self.sequence += 1
        payload = {"jsonrpc":"2.0","id":self.sequence,"method":method,"params":params}
        self.server.stdin.write(json.dumps(payload).encode() + b"\n")
        self.server.stdin.flush()
        reply = json.loads(self.server.stdout.readline())
        return reply["result"]

    def call(self, name, args, label=None):
        began = time.perf_counter()
        reply = self.rpc("tools/call", {"name":name,"arguments":args})
        if reply.get("isError"):
            raise RuntimeError(reply["content"][0]["text"])
        elapsed = round((time.perf_counter()-began)*1000,2)
        meta = json.loads(reply["content"][0]["text"])
        self.timings.append({"tool":name,"roundtrip_ms":elapsed,"result":meta})
        if self.out and label:
            for i, image in enumerate(reply["content"][1:]):
                assert image["type"] == "image" and image["mimeType"] == "image/png"
                (self.out / f"{label}-{i}.png").write_bytes(base64.b64decode(image["data"],validate=True))
        return meta

    def close(self):
        self.server.stdin.close()
        self.server.wait(timeout=10)


def inspect(p, args):
    session = p.call("open_session", {"source":str(args.source.resolve(strict=True))})
    p.out = Path(session["workspace"])
    base = p.call("checkpoint", {"name":"Original silhouette"})
    state = p.call("state", {"query":"Swept horn"})
    assert state["total"] == 2
    front = p.call("view", LOCKED,"original")
    warm = p.call("view", LOCKED)
    assert warm["frames"][0]["cached"]
    reference = p.call("reference", {"file":str(args.art.resolve(strict=True)),"show":False})["image_id"]
    mask = p.call("reference", {"file":str(args.mask.resolve(strict=True)),"show":False})["image_id"] if args.mask else None
    comparison = {"reference":reference,"size":320}
    if mask:
        comparison["reference_mask"] = mask
    p.call("compare", {**comparison,"current":front["frames"][0]["image_id"]},"reference-original")
    return dict(base=base["checkpoint"], comparison=comparison,
                original=front["frames"][0]["image_id"], revision=warm["revision"])


def shape(p, saved):
    changes = [{"op":"move","object":f"{side} | Swept horn",
        "region":{"center":[s*1.51,-.11,1.05],"radius":.65},"delta":[-s*.25,0,.48]}
        for s,side in [(1,"R"),(-1,"L")]]
    r = p.call("edit_and_view", {"edit":{"op":"batch","edits":changes},"view":LOCKED,
        "expected_revision":saved["revision"]},"variant")
    saved["new"] = r["frames"][0]["image_id"]
    p.call("compare", {"reference":saved["original"],"current":saved["new"],"alignment":"frame","size":320},"change")
    p.call("compare", {**saved["comparison"],"current":saved["new"]},"reference-variant")
    saved["variant"] = p.call("checkpoint", {"name":"Raised inward horn tips","expected_revision":r["revision"]})["checkpoint"]
    saved["revision"] = r["revision"]


def verify(p, saved):
    p.call("validate", {"object":"R | Swept horn"})
    result = p.call("restore", {"checkpoint":saved["base"],"expected_revision":saved["revision"]})
    restored = p.call("view",LOCKED)
    assert restored["frames"][0]["image_id"] == saved["original"], "Restored pixels differ from baseline"
    p.call("restore",{"checkpoint":saved["variant"],"expected_revision":restored["revision"]})
    restored = p.call("view",LOCKED)
    assert restored["frames"][0]["image_id"] == saved["new"], "Restored pixels differ from candidate"
    p.call("view",{**LOCKED,"mode":"material","views":["three_quarter"]},"material")
    print("Both checkpoint branches reproduced their original front PNGs.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=["inspect","shape","verify"])
    for key in ["source","art","mask","session"]:
        parser.add_argument("--"+key, type=Path)
    args = parser.parse_args()
    probe = Probe()
    try:
        if args.stage == "inspect":
            if not args.source or not args.art:
                parser.error("inspect needs --source and --art")
            saved = inspect(probe,args)
        else:
            if not args.session:
                parser.error("choose --session from inspect")
            probe.out = args.session.resolve(strict=True)
            active = Path(probe.call("state",{"limit":1})["file"]).resolve()
            if not active.is_relative_to(probe.out):
                raise ValueError("Active scene differs from the requested session")
            saved = json.loads((probe.out / "pilot.json").read_text())
            (shape if args.stage == "shape" else verify)(probe,saved)
        (probe.out / "pilot.json").write_text(json.dumps(saved,indent=2))
        (probe.out / (args.stage+"-timings.json")).write_text(json.dumps(probe.timings,indent=2))
        print(probe.out)
        print([(t["tool"],t["roundtrip_ms"]) for t in probe.timings])
    finally:
        probe.close()
