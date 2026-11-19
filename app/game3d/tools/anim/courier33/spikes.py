"""spikes.py <clip library .glb>: the one-frame snaps the game would smooth on load (anim_library.gd despike: a bone
turn over SPIKE_DEG in one frame and SPIKE_RATIO times its neighbours), for the FA_ clips, and each clip's largest
one-frame bone turn. Run with Blender's bundled Python from the farm work dir (courier-anim-33)."""
import os, sys, re, numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
from gltf import Glb
src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "anim_library.gd")).read()
SD = float(re.search(r"const SPIKE_DEG: float = ([\d.]+)", src).group(1)); SR = float(re.search(r"const SPIKE_RATIO: float = ([\d.]+)", src).group(1))
g = Glb(sys.argv[1]); n_sp = 0
def ang(a, b):
    return np.degrees(2 * np.arccos(min(1.0, abs(float(np.dot(a, b))))))
for an in g.json["animations"]:
    if not an["name"].startswith("FA_"): continue
    worst = 0
    for ch in an["channels"]:
        if ch["target"]["path"] != "rotation": continue
        q = g.accessor(an["samplers"][ch["sampler"]]["output"]).reshape(-1, 4); n = len(q); k = 1
        for i in range(n - 1): worst = max(worst, ang(q[i], q[i+1]))
        while k < n - 2:
            d = ang(q[k], q[k+1]); nb = max(5.0, ang(q[k-1], q[k]), ang(q[k+1], q[k+2]))
            if d > SD and d > SR * nb:
                print("SPIKE", an["name"], g.names[ch["target"]["node"]], k, round(d, 1)); n_sp += 1; k += 3
            else: k += 1
    print(an["name"], "largest one-frame bone turn %.1f deg" % worst)
print("spikes", n_sp)
