import sys, json, numpy as np
sys.path.insert(0, "repo/app/game3d/tools/anim")
from gltf import Glb, Pose
clip = sys.argv[1]
rep = json.load(open("out/ret_lod1_report.json"))
caps = rep["capsules"]
lib = Glb("out/ret_lod1.glb"); P = Pose(lib); an = lib.animations()[clip]
GRIP = [-0.571253, -0.009528, 0.820719, 0.0, -0.820635, -0.011795, -0.571332, 0.0, 0.015124, -0.999885, -0.001081, 0.0, 0.0, 0.0, 0.0, 1.0]
gm = np.array(GRIP).reshape(4, 4).T
hb = lib.names.index("RightHand")
def seg_dist(p, a, b):
    ab = b - a; t = np.clip(((p - a) @ ab) / max(1e-9, ab @ ab), 0, 1)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1)
n = int(round(max(float(t[-1]) for _, _, t, _, _ in an["channels"]) * 30)) + 1
for k in range(n):
    G = P.globals_of(P.locals_at(an, k / 30.0))
    W = G[hb] @ gm
    pts = np.array([(W @ np.array([0, y, 0, 1.0]))[:3] for y in np.linspace(0.18, 0.95, 9)])
    worst = (0, "")
    for a, b, r in caps:
        d = seg_dist(pts, G[lib.names.index(a)][:3, 3], G[lib.names.index(b)][:3, 3])
        if r - d.min() > worst[0]: worst = (round(float(r - d.min()), 3), a + "-" + b)
    if worst[0] > 0.0: print(clip, "frame", k, worst)
