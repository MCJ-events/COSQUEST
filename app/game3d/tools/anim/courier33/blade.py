"""blade.py <library glb> <clip>...: the held sword in a clip, with the game grip: its nearest approach to the shins
(blade points to the knee-ankle segments, cm) and its smallest angle to straight up (deg; 0 = pointing straight up),
plus the sword hand's swing fore and aft (cm). Run with Blender's Python from the farm work dir."""
import sys, numpy as np
sys.path.insert(0, "repo/app/game3d/tools/anim")
from gltf import Glb, Pose
lib = Glb(sys.argv[1]); P = Pose(lib)
GRIP = [-0.571253, -0.009528, 0.820719, 0.0, -0.820635, -0.011795, -0.571332, 0.0, 0.015124, -0.999885, -0.001081, 0.0, 0.0, 0.0, 0.0, 1.0]
gm = np.array(GRIP).reshape(4, 4).T
ix = {n: i for i, n in enumerate(lib.names)}
def seg_dist(p, a, b):
    ab = b - a; t = np.clip(((p - a) @ ab) / max(1e-9, ab @ ab), 0, 1)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1)
for clip in sys.argv[2:]:
    an = lib.animations()[clip]
    n = int(round(max(float(t[-1]) for _, _, t, _, _ in an["channels"]) * 30)) + 1
    dmin, upmin, hz = 9.0, 180.0, []
    for k in range(n):
        G = P.globals_of(P.locals_at(an, k / 30.0))
        W = G[ix["RightHand"]] @ gm
        pts = np.array([(W @ np.array([0, y, 0, 1.0]))[:3] for y in np.linspace(0.1, 0.95, 12)])
        for s in ("Left", "Right"):
            dmin = min(dmin, float(seg_dist(pts, G[ix[s + "Leg"]][:3, 3], G[ix[s + "Foot"]][:3, 3]).min()))
        d = W[:3, :3] @ np.array([0, 1.0, 0]); d = d / np.linalg.norm(d)
        upmin = min(upmin, float(np.degrees(np.arccos(np.clip(d[1], -1, 1)))))
        hz.append(G[ix["RightHand"]][2, 3] - G[ix["Hips"]][2, 3])
    print("%-12s blade to shin min %.1f cm, closest to straight up %.0f deg, sword hand swing %.1f cm" % (clip, dmin * 100, upmin, (max(hz) - min(hz)) * 100))
