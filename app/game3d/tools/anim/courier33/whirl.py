"""whirl.py: the Courier's whirl (courier-anim-33). 30 frames at 30 fps (exported at 60): the spin is frames
1..16 (the game's 0.5 s WHIRL), frames 16..30 are the tail he plays while standing still.

Choreography: a coil to his left with the sword drawn across the body and the hips dropping, then a clockwise
turn (seen from above, as the game's whirl ring turns) of a full 360 on the ball of the left foot while the right
foot steps round twice (lands behind at half turn, then back to its place), the sword arm out to the right at
waist height sweeping the blade round, the off arm tucked to the chest (never out to a T), the head spotting
ahead of the body; a small overshoot past the front, then the recovery to the stance in the tail. It starts
and ends in the fight stance (stance.py: upright, weight over the feet, the sword in a mid guard).

  python3 whirl.py <round> [render]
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
S = W + "/sess/whirl"
F0, F1 = 1, 34
OUT = 16

# courier-anim-33 round 3 (19 Nov): the wind-up was 3 frames. The game gives the whirl 0.5 s (fight.gd SKILL_LEN, rules,
# untouched); inside it the coil now takes 6 frames and the spin ends facing front at frame 15, and the overshoot and
# settle play in the tail (frames past 16 play only while he stands still). Tables below are authored on the old
# 30-frame timeline and moved onto the new one by RM.
_RM = [(-4, -4), (1, 1), (3, 5), (5, 7), (13, 15), (16, 19), (21, 25), (30, 34), (40, 44)]


def RM(f):
    for (a, x), (b, y) in zip(_RM, _RM[1:]):
        if a <= f <= b:
            return int(round(x + (y - x) * (f - a) / float(b - a)))
    return f


def _rmt(tab):
    return {RM(k): v for k, v in tab.items()}

P = dict(l_ball=[0.161, -0.252], r_ankle=[-0.17, 0.08], wrist_max=50.0, twist_max=75.0, twist_min=-5.0)
if os.path.exists(S + "_params.json"):
    P.update(json.load(open(S + "_params.json")))

# body yaw per frame (deg, + = counter-clockwise from above; the spin goes clockwise to -360)
YAW = {1: 0, 2: 10, 3: 26, 4: 22, 5: -6, 6: -52, 7: -104, 8: -158, 9: -210, 10: -256, 11: -296, 12: -328, 13: -350,
       14: -363, 15: -367, 16: -365, 18: -362, 21: -360, 30: -360}
# hips height, lean (deg fwd), spine extra twist (deg), orbit radius share
HZ = {1: -0.045, 3: -0.075, 5: -0.085, 8: -0.095, 11: -0.09, 13: -0.085, 15: -0.1, 17: -0.09, 21: -0.06, 25: -0.05, 30: -0.045}
LEAN = {1: 2, 3: 10, 6: 12, 11: 12, 14: 15, 16: 13, 21: 5, 30: 2}
TWIST = {1: 0, 3: 22, 5: 6, 7: -14, 10: -18, 13: -16, 15: -10, 17: -2, 21: 0, 30: 0}
ORBIT = {1: 1.0, 4: 0.85, 7: 0.55, 12: 0.55, 15: 0.8, 21: 1.0, 30: 1.0}
# arms in the chest's frame: frame -> (left (swing, out, elbow), right (swing, out, elbow), blade local dir)
ARMS = {
    1: ((16, 12, 62), (26, 14, 72), (-0.12, -0.55, 0.83)),     # the fight stance's guard (stance.py)
    2: ((13, 13, 82), (20, -12, 46), (0.35, -0.2, -0.92)),          # the blade drops and crosses on its way into the coil
    3: ((10, 14, 100), (34, -38, 72), (0.45, 0.85, -0.2)),       # coil: sword across the body to his left, blade back
    5: ((14, 12, 112), (26, 30, 40), (-0.6, 0.2, -0.05)),
    7: ((16, 10, 118), (12, 72, 18), (-0.35, -0.9, 0.05)),       # spin: arm out to the right, blade sweeping
    10: ((16, 10, 118), (8, 78, 14), (-0.3, -0.92, 0.05)),
    13: ((16, 10, 116), (14, 74, 16), (-0.3, -0.92, 0.02)),
    15: ((14, 10, 104), (28, 52, 22), (0.15, -0.97, -0.08)),      # follow-through past the front
    17: ((10, 10, 80), (24, 36, 30), (0.0, -0.9, -0.35)),
    21: ((12, 11, 56), (22, 16, 60), (-0.2, -0.7, 0.4)),
    30: ((16, 12, 62), (26, 14, 72), (-0.12, -0.55, 0.83)),
}
HANDFIX = None
HF0, HF1 = 1, 8
TWIST_RANGE = {1: (15, 30), 2: (20, 30), 3: (32, 40), 4: (44, 55), 5: (56, 66), 6: (62, 75)}
# the right leg's two steps (FK while it is in the air): frame -> (thigh, knee, foot pitch, out)
R_SWING = {5: (0, 50, -4, 0.2), 6: (12, 64, -10, 0.35), 7: (6, 56, -6, 0.3),
           10: (2, 50, -6, 0.3), 11: (12, 62, -10, 0.35), 12: (10, 40, 2, 0.25)}


YAW = _rmt(YAW)
HZ, LEAN, TWIST, ORBIT, ARMS, TWIST_RANGE, R_SWING = (_rmt(HZ), _rmt(LEAN), _rmt(TWIST), _rmt(ORBIT), _rmt(ARMS),
                                                     _rmt(TWIST_RANGE), _rmt(R_SWING))


def interp(tab, f):
    ks = sorted(tab)
    if f <= ks[0]:
        return tab[ks[0]]
    for a, b in zip(ks, ks[1:]):
        if a <= f <= b:
            u = (f - a) / float(b - a)
            u = 0.5 - 0.5 * math.cos(math.pi * u)
            va, vb = tab[a], tab[b]
            if isinstance(va, tuple):
                return tuple(tuple(x + (y - x) * u for x, y in zip(p, q)) for p, q in zip(va, vb))
            return va + (vb - va) * u
    return tab[ks[-1]]


def yaw_at(f):
    ks = sorted(YAW)
    for a, b in zip(ks, ks[1:]):
        if a <= f <= b:
            return YAW[a] + (YAW[b] - YAW[a]) * (f - a) / float(b - a)
    return YAW[ks[-1]]


def rz(v, deg):
    c, s = math.cos(math.radians(deg)), math.sin(math.radians(deg))
    return [v[0] * c - v[1] * s, v[0] * s + v[1] * c, v[2]]


def build(bake, final):
    ops = [{"op": "load", "glb": LOD1, "frames": F1}, {"op": "prop_game", "glb": SWORD, "matrix": GRIP},
           {"op": "frames", "start": F0, "end": F1}]
    lb = P["l_ball"]
    h0 = [HIPS_REST[0] - lb[0], HIPS_REST[1] - lb[1]]
    for f in range(F0 - 2, F1 + 3):
        ff = min(max(f, F0), F1)
        th = yaw_at(ff)
        k = interp(ORBIT, ff)
        orb = rz([h0[0] * k, h0[1] * k, 0], th)
        hips = [lb[0] + orb[0] - HIPS_REST[0], lb[1] + orb[1] - HIPS_REST[1], interp(HZ, ff)]
        ln = interp(LEAN, ff)
        tw = interp(TWIST, ff)
        zero = {b: [0, 0, 0] for b in ["Spine", "Spine1", "Spine2", "Neck", "Head", "LeftArm", "LeftForeArm",
                                         "RightArm", "RightForeArm", "LeftHand", "RightHand"]}
        zero["Hips"] = [ln * 0.4, th, 0]
        ch = th + tw
        aims = {"Spine": rz(up(ln * 0.8), th + tw * 0.3), "Spine1": rz(up(ln), th + tw * 0.7), "Spine2": rz(up(ln * 0.8), ch),
                "Neck": rz(up(4), ch), "Head": rz(up(-2), ch)}
        la, ra, bl = interp(ARMS, ff)
        for side, (sw, out, el) in (("Left", la), ("Right", ra)):
            for b, v in arm(side, sw, out, el).items():
                aims[b] = rz(v, ch)
        if ff in R_SWING:
            t, kn, fu, xo = R_SWING[ff]
            for b, v in leg("Right", t, kn, fu, x=xo).items():
                aims[b] = rz(v, th)
        if bake:
            for side in ("Left", "Right"):
                if f in bake[side]:
                    aims.update(bake[side][f])
        for b in aims:
            if "Leg" in b or "Foot" in b:
                zero[b] = [0, 0, 0]          # start every leg aim from the hips' own frame (no twist carried over)
        ops.append({"op": "pose", "frame": f, "bones": zero})
        ops.append({"op": "aim", "frame": f, "bones": aims, "hips": hips})
        # spine twist about its own axis follows the chest's yaw (aim keeps the parent's twist: hips yaw = th)
        ops.append({"op": "pose", "frame": f, "add": True, "bones": {"Spine1": [0, tw * 0.4, 0], "Spine2": [0, tw * 0.6, 0],
                                                                      "Neck": [0, -tw * 0.5, 0]}})
        ops.append({"op": "pose", "frame": f, "bones": {"LeftHand": [10, -40, 0]}})
        # the forearm turns from the coil into the spin over four frames, never in one (a one-frame turn is a snap)
        tlo, thi = TWIST_RANGE.get(ff, (P["twist_min"], P["twist_max"]))
        if HANDFIX and HF0 < f < HF1:
            # the coil: the hand and the forearm's turn go smoothly from the carry's to the spin's (solved at HF0 and
            # HF1 in the first pass); the arm swinging across carries the blade, the wrist does not flick
            u = (f - HF0) / float(HF1 - HF0)
            u = 0.5 - 0.5 * math.cos(math.pi * u)
            tw_ = HANDFIX["tw"][0] + (HANDFIX["tw"][1] - HANDFIX["tw"][0]) * u
            ops.append({"op": "blade", "frame": f, "dir": rz(list(bl), ch), "max_deg": 0.001, "twist_max": tw_, "twist_min": tw_})
            e0, e1 = HANDFIX["eul"]
            ops.append({"op": "pose", "frame": f, "bones": {"RightHand": [e0[i] + (e1[i] - e0[i]) * u for i in range(3)]}})
        else:
            ops.append({"op": "blade", "frame": f, "dir": rz(list(bl), ch), "max_deg": P["wrist_max"], "twist_max": thi, "twist_min": tlo})
    ops.append({"op": "interp", "type": "bezier", "easing": "auto"})
    # feet: the left turns on its ball through the spin, flat before and after; the right steps twice
    x0 = HIPS_REST[0]
    plants = [("L", F0 - 2, 4), ("L", 5, 16), ("L", 17, F1 + 2), ("R", F0 - 2, 6), ("R", 10, 11), ("R", 15, F1 + 2)]
    ops.append({"op": "plant", "foot": "L", "start": F0 - 2, "end": 4, "blend": 1})
    yl = [yaw_at(f) * 1.0 for f in range(5, 17)]
    lift = [10, 22, 28, 30, 30, 30, 30, 30, 28, 22, 12, 4]
    ops.append({"op": "pivot", "foot": "L", "start": 5, "end": 16, "ball": lb, "yaw_deg": yl, "lift": lift, "blend": 1})
    ops.append({"op": "plant", "foot": "L", "start": 17, "end": F1 + 2, "blend": 1})
    # the left toes stay on the floor while the foot turns on its ball
    for i, f in enumerate(range(5, 17)):
        ops.append({"op": "pose", "frame": f, "bones": {"LeftToeBase": [-lift[i], 0, 0]}})
    ops.append({"op": "pose", "frame": 4, "bones": {"LeftToeBase": [0, 0, 0]}})
    ops.append({"op": "pose", "frame": 17, "bones": {"LeftToeBase": [0, 0, 0]}})
    ra = P["r_ankle"]
    ops.append({"op": "plant", "foot": "R", "start": F0 - 2, "end": 6, "at": [ra[0], ra[1]], "pivot": "toe", "toe_angles": [6, 14], "blend": 1})
    # first step: lands behind him at half turn, placed by turning its start spot round the left ball
    rel = [ra[0] - lb[0], ra[1] - lb[1]]
    p1 = rz(rel + [0], -190)
    ops.append({"op": "plant", "foot": "R", "start": 10, "end": 11, "at": [lb[0] + p1[0] * 0.95, lb[1] + p1[1] * 0.95], "yaw_deg": -190, "blend": 1})
    ops.append({"op": "plant", "foot": "R", "start": 15, "end": F1 + 2, "at": [ra[0], ra[1]], "pivot": "heel", "heel_angles": [8, 2], "blend": 1})
    ops.append({"op": "quat_fix"})
    if not final:
        ops.append({"op": "get_pose", "frame": HF0, "bones": ["RightHand"]})
        ops.append({"op": "get_pose", "frame": HF1, "bones": ["RightHand"]})
        for f in range(F0 - 2, F1 + 3):
            ops.append({"op": "get_pose", "frame": f, "bones": [sd + b for sd in ("Left", "Right") for b in ("UpLeg", "Leg", "Foot", "ToeBase")]})
        return call(S, ops, quiet=True), plants
    ops += [{"op": "measure", "start": F0, "end": F1, "speed": 0}, {"op": "tear", "start": F0, "end": F1}]
    if RENDER:
        ops.append({"op": "path", "bones": ["LeftToeBase", "RightToeBase", "TIP", "Hips"]})
        for v in ("side", "front", "three_quarter"):
            ops.append({"op": "playblast", "out": S + "/%s_%s" % (RND, v), "view": v})
        ops.append({"op": "playblast", "out": S + "/%s_top" % RND, "view": "front", "elev_deg": 80, "scale": 3.0})
    ops.append({"op": "mark", "name": "wind_up", "frame": 5})
    ops.append({"op": "mark", "name": "swing_start", "frame": 8})
    ops.append({"op": "mark", "name": "hold_end", "frame": OUT})
    out = W + "/out/fa_courier33.glb"
    ops.append({"op": "export", "library": out if os.path.exists(out) else LOD1, "clip": "FA_Whirl", "out_glb": out, "fps": 60, "inplace": False})
    r = call(S, ops)
    bl = [x["result"] for x in r if x["op"] == "blade"]
    print("wrist", max(b["wrist_deg"] for b in bl), "wanted", min(b["wanted_deg"] for b in bl), max(b["wanted_deg"] for b in bl))
    return r, plants


def bake_from(r, plants):
    poses = [x["result"] for x in r if x["op"] == "get_pose"][2:]
    out = {"Left": {}, "Right": {}}
    for k, f in enumerate(range(F0 - 2, F1 + 3)):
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
    tw = {x["result"]["frame"]: x["result"]["twist_deg"] for x in r1 if x["op"] == "blade"}
    gp = [x["result"] for x in r1 if x["op"] == "get_pose"]
    HANDFIX = {"tw": [tw[HF0], tw[HF1]], "eul": [gp[0]["RightHand"]["euler_deg"], gp[1]["RightHand"]["euler_deg"]]}
    print("HANDFIX", HANDFIX)
    build(bake_from(r1, plants), True)
