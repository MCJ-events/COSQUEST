"""merge_lib.py <library.glb> <new clips.glb> <out.glb> [clip ...]: add (or replace) clips from a skeleton-only clip
library into another one for the same skeleton (channels matched by node name). Everything else in the library is
kept as it is (its own clips are re-encoded only in position, not in value). Run with Blender's bundled Python."""
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from gltf import Glb, write_glb  # noqa: E402


def main():
    lib_p, new_p, out_p = sys.argv[1:4]
    want = sys.argv[4:]
    lib, new = Glb(lib_p), Glb(new_p)
    j = json.loads(json.dumps(lib.json))
    blob = bytearray(lib.bin)
    lib_idx = {lib.names[i]: i for i in range(len(lib.nodes))}

    def add(arr, typ, minmax=False):
        arr = np.ascontiguousarray(arr, dtype=np.float32)
        while len(blob) % 4:
            blob.append(0)
        off = len(blob)
        blob.extend(arr.tobytes())
        j["bufferViews"].append({"buffer": 0, "byteOffset": off, "byteLength": arr.nbytes})
        acc = {"bufferView": len(j["bufferViews"]) - 1, "componentType": 5126, "count": int(arr.shape[0]), "type": typ}
        if minmax:
            acc["min"], acc["max"] = [float(arr.min())], [float(arr.max())]
        j["accessors"].append(acc)
        return len(j["accessors"]) - 1

    typ = {1: "SCALAR", 3: "VEC3", 4: "VEC4"}
    names = want or [a["name"] for a in new.json.get("animations", [])]
    j["animations"] = [a for a in j.get("animations", []) if a["name"] not in names]
    for an in new.json.get("animations", []):
        if an["name"] not in names:
            continue
        samplers, channels = [], []
        for ch in an["channels"]:
            nm = new.names[ch["target"]["node"]]
            if nm not in lib_idx:
                print("skip channel on", nm)
                continue
            sm = an["samplers"][ch["sampler"]]
            tin = new.accessor(sm["input"]).reshape(-1, 1)
            out = new.accessor(sm["output"])
            out = out.reshape(len(tin), -1)
            samplers.append({"input": add(tin, "SCALAR", True), "output": add(out, typ[out.shape[1]]),
                             "interpolation": sm.get("interpolation", "LINEAR")})
            channels.append({"sampler": len(samplers) - 1, "target": {"node": lib_idx[nm], "path": ch["target"]["path"]}})
        j["animations"].append({"name": an["name"], "samplers": samplers, "channels": channels})
        print("ADDED", an["name"], len(channels), "channels")
    j["buffers"][0]["byteLength"] = len(blob)
    write_glb(out_p, j, bytes(blob))
    print("WROTE", out_p, len(j["animations"]), "clips", os.path.getsize(out_p), "bytes")


main()
