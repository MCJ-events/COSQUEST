"""stop.py: the Courier's run stop (courier-anim-33). 36 frames at 30 fps, in place.

The game stops the hero dead the frame the stick is let go (fight.gd HERO_SPEED: no ramp), so the feet stay
where they land and the momentum is the body's: a braking step on the right, the hips and trunk carrying on
forward over it, the arms swinging through, the left foot stepping up beside, then the body settling back in
decaying bounces (Wale's weighted-step reference: each dip smaller and sooner).

  python3 stop.py <round> [render]
"""
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fal import W, LOD1, SWORD, GRIP, call  # noqa: E402
from gait import HIPS_REST, arm, leg, up  # noqa: E402

RND = sys.argv[1]
RENDER = len(sys.argv) > 2
S = W + "/sess/stop"
F0, F1 = 1, 36

P = dict(r_foot=[-0.115, -0.07], l_foot=[0.115, 0.03], l_back=[0.10, 0.40], wrist_max=45.0, blade_out=0.2)
if os.path.exists(S + "_params.json"):
    P.update(json.load(open(S + "_params.json")))

# body keys: frame, hips offset [x, y, z], lean, left arm (swing, elbow), right arm (swing, elbow), blade down deg
BODY = [
    (1, [-0.01, 0.07, -0.070], 13.0, (26, 80), (-8, 34), 30),
    (4, [-0.02, -0.035, -0.092], 19.0, (34, 70), (12, 40), 18),
    (7, [-0.01, -0.050, -0.080], 16.0, (24, 46), (14, 34), 14),
    (10, [0.00, -0.030, -0.062], 9.0, (8, 26), (4, 24), 26),
    (14, [0.005, 0.012, -0.034], 1.5, (-8, 16), (-6, 16), 40),
    (19, [0.00, -0.012, -0.055], 6.5, (4, 20), (2, 20), 32),
    (25, [0.00, 0.004, -0.040], 3.0, (8, 40), (14, 46), [-0.15, -0.75, 0.4]),
    (31, [0.00, -0.002, -0.047], 2.4, (15, 60), (25, 70), [-0.12, -0.57, 0.81]),
    (36, [0.00, 0.000, -0.045], 2.0, (16, 62), (26, 72), [-0.12, -0.55, 0.83]),   # ends in the fight stance's guard
]
# the left leg's step up beside the right (FK while it is in the air): frame, thigh, knee, foot pitch
L_STEP = [(6, -18, 46, -30), (8, 6, 58, -14), (10, 14, 22, 2)]


def build(bake, final):
    ops = [{"op": "load", "glb": LOD1, "frames": F1}, {"op": "prop_game", "glb": SWORD, "matrix": GRIP},
           {"op": "frames", "start": F0, "end": F1}]
    keys = sorted(set([b[0] for b in BODY] + [s[0] for s in L_STEP] + (sorted(set(bake["Left"]) | set(bake["Right"])) if bake else [])))
    bodyk = {b[0]: b for b in BODY}
    for f in keys:
        aims = {}
        for (kf, t, kn, fu) in L_STEP:
            if kf == f:
                aims.update(leg("Left", t, kn, fu))
        if bake:
            for side in ("Left", "Right"):
                if f in bake[side]:
                    aims.update(bake[side][f])
        hips = None
        if f in bodyk:
            _, hp, ln, la, ra, bd = bodyk[f]
            hips = hp
            zero = {b: [0, 0, 0] for b in ["Spine", "Spine1", "Spine2", "Neck", "Head", "LeftArm", "LeftForeArm",
                                             "RightArm", "RightForeArm", "LeftHand", "RightHand"]}
            zero["Hips"] = [ln * 0.45, 0, 0]
            ops.append({"op": "pose", "frame": f, "bones": zero})
            aims.update({"Spine": up(ln * 0.85), "Spine1": up(ln), "Spine2": up(ln * 0.9), "Neck": up(ln * 0.35 + 2), "Head": up(-2.0)})
            aims.update(arm("Left", la[0], 9, la[1], fore_out=-2))
            aims.update(arm("Right", ra[0], 14, ra[1], fore_out=6))
        if not aims and hips is None:
            continue
        ops.append({"op": "aim", "frame": f, "bones": aims, **({"hips": hips} if hips is not None else {})})
        if f in bodyk:
            ops.append({"op": "pose", "frame": f, "bones": {"LeftHand": [8, -30, 4]}})
            bd = bodyk[f][5]
            if isinstance(bd, list):
                ops.append({"op": "blade", "frame": f, "dir": bd, "max_deg": P["wrist_max"], "twist_max": 40, "twist_min": -10})
            else:
                e = math.radians(bd)
                ops.append({"op": "blade", "frame": f, "dir": [-P["blade_out"], -math.cos(e), -math.sin(e)], "max_deg": P["wrist_max"]})
    ops.append({"op": "interp", "type": "bezier", "easing": "auto"})
    x0 = HIPS_REST[0]
    plants = [("R", 1, F1), ("L", -2, 4), ("L", 11, F1)]
    ops.append({"op": "plant", "foot": "R", "start": 1, "end": F1, "at": [x0 + P["r_foot"][0], P["r_foot"][1]], "pivot": "heel", "heel_angles": [14, 5], "blend": 1})
    ops.append({"op": "plant", "foot": "L", "start": -2, "end": 4, "at": [x0 + P["l_back"][0], P["l_back"][1]], "pivot": "toe",
                "toe_angles": [30, 34, 38, 42, 46, 50, 55], "blend": 1})
    ops.append({"op": "plant", "foot": "L", "start": 11, "end": F1, "at": [x0 + P["l_foot"][0], P["l_foot"][1]], "pivot": "heel", "heel_angles": [8, 2], "blend": 2})
    # the left toes bend while it stands on its ball, then relax in the air
    for f, a in ((-2, 30), (4, 55), (6, 20), (9, 0)):
        ops.append({"op": "pose", "frame": f, "bones": {"LeftToeBase": [-a, 0, 0]}})
    if not final:
        for f in range(F0, F1 + 1):
            ops.append({"op": "get_pose", "frame": f, "bones": [sd + b for sd in ("Left", "Right") for b in ("UpLeg", "Leg", "Foot", "ToeBase")]})
        return call(S, ops, quiet=True), plants
    ops += [{"op": "measure", "start": F0, "end": F1, "speed": 0}, {"op": "tear", "start": F0, "end": F1}]
    if RENDER:
        ops.append({"op": "path", "bones": ["LeftToeBase", "RightToeBase", "RightHand", "TIP", "Hips"]})
        for v in ("side", "front", "three_quarter"):
            ops.append({"op": "playblast", "out": S + "/%s_%s" % (RND, v), "view": v})
    out = W + "/out/fa_courier33.glb"
    ops.append({"op": "export", "library": out if os.path.exists(out) else LOD1, "clip": "FA_RunStop", "out_glb": out, "fps": 30, "inplace": False})
    r = call(S, ops)
    bl = [x["result"] for x in r if x["op"] == "blade"]
    print("wrist", max(b["wrist_deg"] for b in bl), "wanted", min(b["wanted_deg"] for b in bl), max(b["wanted_deg"] for b in bl))
    return r, plants


def bake_from(r, plants):
    poses = [x["result"] for x in r if x["op"] == "get_pose"]
    out = {"Left": {}, "Right": {}}
    for k, f in enumerate(range(F0, F1 + 1)):
        p = poses[k]
        for side, sd in (("Left", "L"), ("Right", "R")):
            if not any(st - 1 <= f <= en + 1 for (s_, st, en) in plants if s_ == sd):
                continue
            w = {b: p[side + b]["world"] for b in ("UpLeg", "Leg", "Foot", "ToeBase")}

            def d(a, b):
                return [w[b][i] - w[a][i] for i in range(3)]
            out[side][f] = {side + "UpLeg": d("UpLeg", "Leg"), side + "Leg": d("Leg", "Foot"), side + "Foot": d("Foot", "ToeBase")}
    return out


if __name__ == "__main__":
    r1, plants = build(None, False)
    build(bake_from(r1, plants), True)
