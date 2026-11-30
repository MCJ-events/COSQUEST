"""walk.py: the Courier's walk (courier-anim-33). A 32-frame cycle at 30 fps, in place at V m/s.

Key poses from Wale's foot-roll and walk references: heel strike, loading, passing, toe-off. The arms swing
against the legs two frames behind them, the forearms two more; the pelvis turns with the forward leg and
drops on the swing side; the chest counters the pelvis; the sword is carried low, blade forward and down.
Two passes: the plants' IK legs are read back and keyed as FK on the planted frames, so IK and FK agree
where they hand over (no knee pop at the strike or the toe-off).

  python3 walk.py <round> [render]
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
S = W + "/sess/walk"
N = 32            # frames per cycle (two steps)
V = 1.25          # m/s ground speed
LO, HI = -24, 58  # keyed range (the clip is 1..33; keys either side keep the loop's curves continuous)
STANCE = 17       # frames from heel strike to the end of the toe-off

P = dict(strike_y=-0.27, foot_x=0.105,
         hip_strike=-0.040, hip_load=-0.056, hip_mid=-0.014, hip_late=-0.024, hip_sway=0.022,
         pel_yaw=6.0, pel_drop=4.0, lean=6.5, lean_bob=1.2,
         swing_l=22.0, swing_r=20.0,
         blade_down=38.0, blade_k=6.0, blade_out=0.32, wrist_max=42.0,
         toe=[8, 18, 30, 44], toe_sign=-1.0, heel=[22, 13, 5])
if os.path.exists(S + "_params.json"):
    P.update(json.load(open(S + "_params.json")))

# swing leg keys, frames after its own heel strike: (frame, thigh deg fwd, knee flex, foot pitch + toe up)
SWING = [(0, 25, 4, 16), (17, -17, 32, -38), (19, -12, 48, -36), (21, -3, 60, -26), (24, 13, 55, -8),
         (27, 23, 34, 2), (30, 26, 9, 12)]
# hips height through one step (frames after a heel strike)
HZ = [(0, "hip_strike"), (3, "hip_load"), (8, "hip_mid"), (12, "hip_late"), (16, "hip_strike")]


def hips_z(q16):
    for (a, na), (b, nb) in zip(HZ, HZ[1:]):
        if a <= q16 < b:
            u = 0.5 - 0.5 * math.cos(math.pi * (q16 - a) / float(b - a))
            return P[na] + (P[nb] - P[na]) * u
    return P["hip_strike"]


def build(bake, final):
    ops = [{"op": "load", "glb": LOD1, "frames": N + 1}, {"op": "prop_game", "glb": SWORD, "matrix": GRIP},
           {"op": "frames", "start": 1, "end": N + 1}]
    for f in range(LO, HI + 1):
        ph = (f - 1) % N             # frame 1 = right heel strike
        q16 = ph % 16                # phase inside the step
        s = 1.0 if ph < 16 else -1.0  # +1 while the right leg carries the body
        body_key = ph % 2 == 0
        legs = {}
        for side, off in (("Right", 0), ("Left", 16)):
            qq = (ph - off) % N
            for (kf, t, kn, fu) in SWING:
                if kf == qq and not (bake and kf in (0, STANCE)):
                    legs.update(leg(side, t, kn, fu))
            if bake and f in bake[side]:
                legs.update(bake[side][f])
        if not body_key and not legs:
            continue
        aims = dict(legs)
        hips = None
        if body_key:
            # the chest and head trail the pelvis by a frame or two (overlap)
            sway = -P["hip_sway"] * s * math.sin(math.pi * q16 / 16.0)     # toward the carrying leg (right = -X)
            hips = [sway, 0.0, hips_z(q16)]
            yaw = P["pel_yaw"] * math.cos(2 * math.pi * ph / N)              # + = right hip forward
            drop = -P["pel_drop"] * s * math.sin(math.pi * q16 / 16.0)      # the swing side's hip drops
            zero = {b: [0, 0, 0] for b in ["Spine", "Spine1", "Spine2", "Neck", "Head", "LeftArm", "LeftForeArm",
                                             "RightArm", "RightForeArm", "LeftHand", "RightHand"]}
            zero["Hips"] = [P["lean"] * 0.4, yaw, drop]
            ops.append({"op": "pose", "frame": f, "bones": zero})
            bob = P["lean_bob"] * math.cos(2 * math.pi * ((q16 - 4) % 16) / 16.0)   # dips into the loading
            ln = P["lean"] + bob
            aims.update({"Spine": up(ln * 0.8, -sway * 0.3), "Spine1": up(ln), "Spine2": up(ln * 0.7),
                         "Neck": up(5.0 - bob * 0.5), "Head": up(-1.0 - bob * 0.8)})
            al = math.cos(2 * math.pi * (ph - 2) / N)       # +1: left arm fully forward (two frames after the right strike)
            el = math.cos(2 * math.pi * (ph - 4) / N)       # the forearms trail two frames more
            aims.update(arm("Left", 3 + P["swing_l"] * al, 9, 18 + 10 * el, fore_out=4))
            aims.update(arm("Right", -2 - P["swing_r"] * al, 16, 12 - 8 * el, fore_out=10))   # round 3: a real swing, the blade out past the shin
        ops.append({"op": "aim", "frame": f, "bones": aims, **({"hips": hips} if hips else {})})
        if body_key:
            yaw = P["pel_yaw"] * math.cos(2 * math.pi * (ph - 1) / N)
            ops.append({"op": "pose", "frame": f, "add": True, "bones": {"Spine1": [0, -0.8 * yaw, 0], "Spine2": [0, -1.0 * yaw, 0],
                                                                          "Neck": [0, 0.8 * yaw, 0]}})
            ops.append({"op": "pose", "frame": f, "bones": {"LeftHand": [8, 0, 6]}})
            ar = -math.cos(2 * math.pi * (ph - 2) / N)
            e = math.radians(P["blade_down"] - P["blade_k"] * ar)
            ops.append({"op": "blade", "frame": f, "dir": [-P["blade_out"], -math.cos(e), -math.sin(e)], "max_deg": P["wrist_max"]})
    ops.append({"op": "interp", "type": "bezier", "easing": "auto"})
    plants = []
    for side, s0 in (("R", 1), ("L", 17)):
        x = (-P["foot_x"] if side == "R" else P["foot_x"]) + HIPS_REST[0]
        for st in cyc(s0, N, LO + 2, HI - 20):
            plants.append((side, st, st + STANCE))
            ops.append({"op": "plant", "foot": side, "start": st, "end": st + STANCE, "at": [x, P["strike_y"]], "pivot": "heel+toe",
                        "speed": V, "blend": 2, "toe_angles": P["toe"], "heel_angles": P["heel"]})
    # the toes bend at the ball through the toe-off (the foot rolls over them, they stay on the floor), then relax
    for (sd, st, en) in plants:
        tb = ("Left" if sd == "L" else "Right") + "ToeBase"
        ta = P["toe"]
        k0 = en - (len(ta) - 1)
        ops.append({"op": "pose", "frame": k0 - 1, "bones": {tb: [0, 0, 0]}})
        for k, ang in enumerate(ta):
            ops.append({"op": "pose", "frame": k0 + k, "bones": {tb: [P["toe_sign"] * ang, 0, 0]}})
        ops.append({"op": "pose", "frame": en + 3, "bones": {tb: [P["toe_sign"] * ta[-1] * 0.4, 0, 0]}})
        ops.append({"op": "pose", "frame": en + 7, "bones": {tb: [0, 0, 0]}})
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
    ops.append({"op": "export", "library": out if os.path.exists(out) else LOD1, "clip": "FA_Walk", "out_glb": out, "fps": 30, "inplace": False})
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
