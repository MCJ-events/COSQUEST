"""run.py: the Courier's run (courier-anim-33). A 20-frame cycle at 30 fps, in place at V = 4.6 m/s (the hero's
full-stick speed, so the game plays it at 1x).

Key poses from Wale's run references: contact, compression (down), push-off with the back leg fully extended,
a flight phase with both feet off the floor, the heel folding up behind, the knee driving forward and high,
the shin reaching out and pawing back into the next contact. The arms pump against the legs a frame behind,
elbows near 90 degrees; the chest counters the pelvis. The sword arm, carrying the weight, pumps less and low, the blade forward and down.
Two passes: the plants' IK legs are read back and keyed as FK on the planted frames.

  python3 run.py <round> [render]
"""
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fal import W, LOD1, SWORD, GRIP, call  # noqa: E402
from gait import HIPS_REST, arm, cyc, leg, up  # noqa: E402

RND = sys.argv[1]
RENDER = len(sys.argv) > 2
S = W + "/sess/run"
N = 20
V = 4.6
LO, HI = -20, 44
STANCE = 5        # frames from the strike to the end of the push-off (6 planted frames), then 4 in the air

P = dict(strike_y=-0.28, foot_x=0.085,
         hip_strike=-0.055, hip_down=-0.088, hip_push=-0.045, hip_air=-0.006, hip_sway=0.012,
         pel_yaw=8.0, pel_drop=3.0, lean=11.0, lean_bob=1.5,
         swing_l=26.0, swing_r=24.0, elbow_l=90.0, elbow_r=34.0, r_base=-12.0,
         blade_down=28.0, blade_out=0.34, wrist_max=45.0,
         lhand=[10, -60, 0], toe=[12, 30, 50], toe_sign=-1.0, heel=[10, 3])
if os.path.exists(S + "_params.json"):
    P.update(json.load(open(S + "_params.json")))

# swing leg keys, frames after its own strike: (frame, thigh deg fwd, knee flex, foot pitch + toe up)
SWING = [(0, 27, 8, 8), (5, -30, 18, -50), (7, -24, 68, -46), (10, -6, 108, -32), (12, 24, 112, -20),
         (15, 50, 86, -6), (17, 46, 46, 4), (19, 31, 14, 9)]
# hips height through one step (frames after a strike)
HZ = [(0, "hip_strike"), (2, "hip_down"), (5, "hip_push"), (8, "hip_air"), (10, "hip_strike")]


def hips_z(q):
    for (a, na), (b, nb) in zip(HZ, HZ[1:]):
        if a <= q < b:
            u = 0.5 - 0.5 * math.cos(math.pi * (q - a) / float(b - a))
            return P[na] + (P[nb] - P[na]) * u
    return P["hip_strike"]


def build(bake, final):
    ops = [{"op": "load", "glb": LOD1, "frames": N + 1}, {"op": "prop_game", "glb": SWORD, "matrix": GRIP},
           {"op": "frames", "start": 1, "end": N + 1}]
    for f in range(LO, HI + 1):
        ph = (f - 1) % N              # frame 1 = right foot strike
        q = ph % 10                   # phase inside the step
        s = 1.0 if ph < 10 else -1.0  # +1 while the right leg carries (or last pushed)
        legs = {}
        for side, off in (("Right", 0), ("Left", 10)):
            qq = (ph - off) % N
            for (kf, t, kn, fu) in SWING:
                if kf == qq and not (bake and kf in (0, STANCE)):
                    legs.update(leg(side, t, kn, fu))
            if bake and f in bake[side]:
                legs.update(bake[side][f])
        aims = dict(legs)
        sway = -P["hip_sway"] * s * math.sin(math.pi * min(q, 6) / 6.0)
        hips = [sway, 0.0, hips_z(q)]
        yaw = P["pel_yaw"] * math.cos(2 * math.pi * ph / N)               # + = right hip forward
        drop = -P["pel_drop"] * s * math.sin(math.pi * min(q, 6) / 6.0)
        zero = {b: [0, 0, 0] for b in ["Spine", "Spine1", "Spine2", "Neck", "Head", "LeftArm", "LeftForeArm",
                                         "RightArm", "RightForeArm", "LeftHand", "RightHand"]}
        zero["Hips"] = [P["lean"] * 0.5, yaw, drop]
        ops.append({"op": "pose", "frame": f, "bones": zero})
        bob = P["lean_bob"] * math.cos(2 * math.pi * ((q - 3) % 10) / 10.0)     # folds a little into the compression
        ln = P["lean"] + bob
        aims.update({"Spine": up(ln * 0.9, -sway * 0.3), "Spine1": up(ln), "Spine2": up(ln * 0.85),
                     "Neck": up(ln * 0.3), "Head": up(-3.0 - bob)})
        al = math.cos(2 * math.pi * (ph - 1) / N)        # +1: left arm forward, a frame after the right strike
        el = math.cos(2 * math.pi * (ph - 2) / N)        # the forearm trails one more
        aims.update(arm("Left", -16 + P["swing_l"] * al, 12, P["elbow_l"] - 6 * el, fore_out=-6))   # round 3: chest height, a tighter elbow
        aims.update(arm("Right", P["r_base"] - P["swing_r"] * al, 19, P["elbow_r"] - 8 * el, fore_out=8))
        ops.append({"op": "aim", "frame": f, "bones": aims, "hips": hips})
        yaw2 = P["pel_yaw"] * math.cos(2 * math.pi * (ph - 1) / N)
        ops.append({"op": "pose", "frame": f, "add": True, "bones": {"Spine1": [0, -0.9 * yaw2, 0], "Spine2": [0, -1.2 * yaw2, 0],
                                                                      "Neck": [0, 1.0 * yaw2, 0]}})
        ops.append({"op": "pose", "frame": f, "bones": {"LeftHand": P["lhand"]}})
        # the blade forward and down, a little lower as the arm drives back
        e = math.radians(P["blade_down"] + 6 * al)
        ops.append({"op": "blade", "frame": f, "dir": [-P["blade_out"], -math.cos(e), -math.sin(e)], "max_deg": P["wrist_max"]})
    ops.append({"op": "interp", "type": "bezier", "easing": "auto"})
    plants = []
    for side, s0 in (("R", 1), ("L", 11)):
        x = (-P["foot_x"] if side == "R" else P["foot_x"]) + HIPS_REST[0]
        for st in cyc(s0, N, LO + 2, HI - 8):
            plants.append((side, st, st + STANCE))
            ops.append({"op": "plant", "foot": side, "start": st, "end": st + STANCE, "at": [x, P["strike_y"]], "pivot": "heel+toe",
                        "speed": V, "blend": 1, "toe_angles": P["toe"], "heel_angles": P["heel"]})
    for (sd, st, en) in plants:
        tb = ("Left" if sd == "L" else "Right") + "ToeBase"
        ta = P["toe"]
        k0 = en - (len(ta) - 1)
        ops.append({"op": "pose", "frame": k0 - 1, "bones": {tb: [0, 0, 0]}})
        for k, ang in enumerate(ta):
            ops.append({"op": "pose", "frame": k0 + k, "bones": {tb: [P["toe_sign"] * ang, 0, 0]}})
        ops.append({"op": "pose", "frame": en + 2, "bones": {tb: [P["toe_sign"] * ta[-1] * 0.4, 0, 0]}})
        ops.append({"op": "pose", "frame": en + 5, "bones": {tb: [0, 0, 0]}})
    if not final:
        for f in range(LO, HI + 1):
            ops.append({"op": "get_pose", "frame": f, "bones": [sd + b for sd in ("Left", "Right") for b in ("UpLeg", "Leg", "Foot", "ToeBase")]})
        return call(S, ops, quiet=True), plants
    ops += [{"op": "measure", "start": 1, "end": N + 1, "speed": V}, {"op": "tear", "start": 1, "end": N + 1}]
    if RENDER:
        ops.append({"op": "path", "bones": ["LeftToeBase", "RightToeBase", "RightHand", "TIP", "Hips"]})
        for v in ("side", "front", "three_quarter"):
            ops.append({"op": "playblast", "out": S + "/%s_%s" % (RND, v), "view": v})
    out = W + "/out/fa_courier33.glb"
    ops.append({"op": "export", "library": out if os.path.exists(out) else LOD1, "clip": "FA_Run", "out_glb": out, "fps": 30, "inplace": False})
    r = call(S, ops)
    bl = [x["result"] for x in r if x["op"] == "blade"]
    print("wrist", max(b["wrist_deg"] for b in bl), "wanted", min(b["wanted_deg"] for b in bl), max(b["wanted_deg"] for b in bl))
    return r, plants


def bake_from(r, plants):
    poses = [x["result"] for x in r if x["op"] == "get_pose"]
    out = {"Left": {}, "Right": {}}
    for k, f in enumerate(range(LO, HI + 1)):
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
