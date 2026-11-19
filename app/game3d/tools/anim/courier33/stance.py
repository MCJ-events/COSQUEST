"""stance.py: the Courier's fight stance (courier-anim-33), the idle every move starts from and ends in.
A 90-frame loop at 30 fps (3 s). Wale, 19 Nov: "The stance is really bad... the character is leaning forward".
Upright spine and pelvis, the weight over the feet (hips centred between them), a slight knee bend, the chest up,
the head level; the left foot a little forward, the sword held in a mid guard towards the foe, the off hand in.
Life: breathing in the chest (rise and fall), a slow weight shift side to side and a small settle, all looping.

  python3 stance.py <round> [render]
"""
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fal import W, LOD1, SWORD, GRIP, call  # noqa: E402
from gait import HIPS_REST, arm, up  # noqa: E402

RND = sys.argv[1]
RENDER = len(sys.argv) > 2
S = W + "/sess/stance"
N = 90
LO, HI = -10, 100

P = dict(l_foot=[0.15, -0.10], r_foot=[-0.17, 0.08], hip_z=-0.045, lean=2.0, pel_yaw=-10.0, chest_yaw=7.0,
         r_arm=(26, 14, 72), l_arm=(16, 12, 62), blade=[-0.12, -0.55, 0.83], wrist_max=45.0, twist_max=40.0)
if os.path.exists(S + "_params.json"):
    P.update(json.load(open(S + "_params.json")))


def build():
    ops = [{"op": "load", "glb": LOD1, "frames": N + 1}, {"op": "prop_game", "glb": SWORD, "matrix": GRIP},
           {"op": "frames", "start": 1, "end": N + 1}]
    x0, y0 = HIPS_REST[0], HIPS_REST[1]
    mid = [(P["l_foot"][0] + P["r_foot"][0]) / 2.0, (P["l_foot"][1] + P["r_foot"][1]) / 2.0]
    for f in range(LO, HI + 1, 5):
        u = 2 * math.pi * (f - 1) / N
        br = math.sin(2 * u)                 # two breaths a loop (1.5 s each)
        sh = math.sin(u)                     # one weight shift a loop
        hips = [mid[0] + 0.012 * sh, mid[1] + 0.004 * math.sin(2 * u + 0.6), P["hip_z"] - 0.004 * (1 + math.cos(2 * u + 0.8)) * 0.5]
        zero = {b: [0, 0, 0] for b in ["Spine", "Spine1", "Spine2", "Neck", "Head", "LeftArm", "LeftForeArm",
                                         "RightArm", "RightForeArm", "LeftHand", "RightHand"]}
        zero["Hips"] = [0.0, P["pel_yaw"] + 1.5 * sh, -1.2 * sh]
        ops.append({"op": "pose", "frame": f, "bones": zero})
        ln = P["lean"]
        ra, la = P["r_arm"], P["l_arm"]
        aims = {"Spine": up(ln, -0.004 * sh), "Spine1": up(ln * 0.6), "Spine2": up(-1.0 - 0.8 * br),   # chest up, rising on the in-breath
                "Neck": up(4.0 + 0.6 * br), "Head": up(-1.0)}
        aims.update(arm("Left", la[0] + 1.5 * br, la[1], la[2] + 2 * br))
        aims.update(arm("Right", ra[0] + 1.0 * br, ra[1], ra[2] + 1.5 * br))
        ops.append({"op": "aim", "frame": f, "bones": aims, "hips": [hips[0] - x0, hips[1] - y0, hips[2]]})
        ops.append({"op": "pose", "frame": f, "add": True, "bones": {"Spine1": [0, P["chest_yaw"] * 0.4, 0], "Spine2": [0, P["chest_yaw"] * 0.6, 0],
                                                                      "Neck": [0, -(P["chest_yaw"] + P["pel_yaw"]) * 0.5 * 0, 0],
                                                                      "Head": [0, -(P["pel_yaw"] + P["chest_yaw"]), 0]}})
        ops.append({"op": "pose", "frame": f, "bones": {"LeftHand": [10, -30, 0]}})
        ops.append({"op": "blade", "frame": f, "dir": P["blade"], "max_deg": P["wrist_max"], "twist_max": P["twist_max"], "twist_min": -P["twist_max"]})
    ops.append({"op": "interp", "type": "bezier", "easing": "auto"})
    ops.append({"op": "plant", "foot": "L", "start": LO + 2, "end": HI - 2, "at": [P["l_foot"][0] + x0 * 0, P["l_foot"][1]], "yaw_deg": 8, "blend": 1})
    ops.append({"op": "plant", "foot": "R", "start": LO + 2, "end": HI - 2, "at": [P["r_foot"][0], P["r_foot"][1]], "yaw_deg": -18, "blend": 1})
    ops += [{"op": "measure", "start": 1, "end": N + 1, "speed": 0}, {"op": "tear", "start": 1, "end": N + 1}]
    ops.append({"op": "get_pose", "frame": 1, "bones": ["Hips", "LeftFoot", "RightFoot", "Head", "Spine2"]})
    if RENDER:
        for v in ("side", "front", "three_quarter"):
            ops.append({"op": "playblast", "out": S + "/%s_%s" % (RND, v), "view": v})
    out = W + "/out/fa_courier33.glb"
    ops.append({"op": "export", "library": out if os.path.exists(out) else LOD1, "clip": "FA_Stance", "out_glb": out, "fps": 30, "inplace": False})
    r = call(S, ops)
    bl = [x["result"] for x in r if x["op"] == "blade"]
    print("wrist", max(b["wrist_deg"] for b in bl), "twist", min(b["twist_deg"] for b in bl), max(b["twist_deg"] for b in bl))
    return r


if __name__ == "__main__":
    build()
