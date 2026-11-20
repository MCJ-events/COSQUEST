"""offhand.py <library glb> <clip>: how high the off (left) hand pumps: its highest point under the chin (Neck joint), cm
(negative = above the chin), and its lowest elbow bend."""
import sys, numpy as np
sys.path.insert(0, "repo/app/game3d/tools/anim")
from gltf import Glb, Pose
lib = Glb(sys.argv[1]); P = Pose(lib); ix = {n: i for i, n in enumerate(lib.names)}
an = lib.animations()[sys.argv[2]]
n = int(round(max(float(t[-1]) for _, _, t, _, _ in an["channels"]) * 30)) + 1
top, chest_gap, bend = -9.0, 9.0, 0.0
for k in range(n):
    G = P.globals_of(P.locals_at(an, k / 30.0))
    h, nk, s2 = (G[ix[b]][:3, 3] for b in ("LeftHand", "Neck", "Spine2"))
    a, e = G[ix["LeftArm"]][:3, 3], G[ix["LeftForeArm"]][:3, 3]
    u, f = (e - a) / np.linalg.norm(e - a), (h - e) / np.linalg.norm(h - e)
    bend = max(bend, float(np.degrees(np.arccos(np.clip(u @ f, -1, 1)))))
    chest_gap = min(chest_gap, float(nk[1] - h[1]))
print("%s highest off hand %.1f cm under the chin; elbow bend up to %.0f deg" % (sys.argv[2], chest_gap * 100, bend))
