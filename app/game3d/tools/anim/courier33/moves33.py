"""moves33.py: a shared builder for the Courier's authored one-shot moves (courier-anim-33: chop, split slam).

A move is a table of body keys (hips offset, lean, chest twist, both arms, blade direction, optional left-hand grip),
foot plants (flat, heel strike, toe-off) with FK leg keys between them, then the usual two passes: the plants' IK legs
read back and keyed as FK on the planted frames, so IK and FK agree where they hand over. The stance (stance.py) is the
first and last pose of every move. World: forward -Y, +X = his left, Z up.
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from fal import W, LOD0, LOD1, SWORD, GRIP, call  # noqa: E402
from gait import HIPS_REST, arm, leg, up  # noqa: E402

# the fight stance (stance.py), the pose every move starts from and ends in
ST_L, ST_R = [0.15, -0.10], [-0.17, 0.08]
ST_LYAW, ST_RYAW = 8.0, -18.0
ST_HIPS = [(ST_L[0] + ST_R[0]) / 2.0 - HIPS_REST[0], (ST_L[1] + ST_R[1]) / 2.0 - HIPS_REST[1], -0.045]
ST_LEAN, ST_PEL, ST_CHEST = 2.0, -10.0, 7.0
ST_LARM, ST_RARM = (16, 12, 62), (26, 14, 72)
ST_BLADE = [-0.12, -0.55, 0.83]
BONES_UP = ["Spine", "Spine1", "Spine2", "Neck", "Head", "LeftArm", "LeftForeArm", "RightArm", "RightForeArm", "LeftHand", "RightHand"]


def stance_key(f):
    return {"f": f, "hips": list(ST_HIPS), "lean": ST_LEAN, "pel": ST_PEL, "chest": ST_CHEST, "chest_up": -1.0,
            "larm": ST_LARM, "rarm": ST_RARM, "blade": ST_BLADE}


def _lerp(a, b, u):
    if isinstance(a, (list, tuple)):
        return [_lerp(x, y, u) for x, y in zip(a, b)]
    return a + (b - a) * u


def build(spec, bake=None, final=False, rnd="r", render=False):
    """spec: name, clip, f0, f1, body (list of keys), plants (list of plant op dicts), legs ({frame: {side: (thigh, knee, foot)}}),
    grip2 ([start, end] or None), marks ({name: frame}), fps (export), toe ([(foot, frame, angle)])"""
    S = W + "/sess/" + spec["name"]
    f0, f1 = spec["f0"], spec["f1"]
    # authored on lod0, the heaviest mesh and the one that tears first (the hood and the jacket shoulders)
    ops = [{"op": "load", "glb": spec.get("glb", LOD0), "frames": f1}, {"op": "prop_game", "glb": SWORD, "matrix": GRIP},
           {"op": "frames", "start": f0, "end": f1}]
    keys = sorted(spec["body"], key=lambda k: k["f"])
    legk = spec.get("legs", {})
    frames = sorted(set([k["f"] for k in keys] + list(legk) + (sorted(set(bake["Left"]) | set(bake["Right"])) if bake else [])))
    kmap = {k["f"]: k for k in keys}
    for f in frames:
        aims = {}
        for side, v in legk.get(f, {}).items():
            aims.update(leg(side, *v))
        if bake:
            for side in ("Left", "Right"):
                if f in bake[side]:
                    aims.update(bake[side][f])
        zero = {}
        k = kmap.get(f)
        if k:
            zero = {b: [0, 0, 0] for b in BONES_UP}
            if k.get("blade") is None:
                # no blade aim here: the sword hand and forearm turn carry on from the keys either side (no wrist flick)
                zero.pop("RightHand"); zero.pop("RightForeArm")
            zero["Hips"] = [k["lean"] * 0.45, k.get("pel", ST_PEL), k.get("roll", 0.0)]
            ln = k["lean"]
            aims.update({"Spine": up(ln * 0.85), "Spine1": up(ln), "Spine2": up(ln * 0.9 + k.get("chest_up", 0.0)),
                         "Neck": up(ln * 0.45 + 3.0), "Head": up(k.get("head", ln * 0.3 - 1.0))})   # the head follows the trunk part way: no hard neck bend into the hood
            aims.update(arm("Left", *k["larm"]))
            aims.update(arm("Right", *k["rarm"]))
        for b in aims:
            if "Leg" in b or "Foot" in b:
                zero[b] = [0, 0, 0]
        if zero:
            ops.append({"op": "pose", "frame": f, "bones": zero})
        if not aims:
            continue
        ops.append({"op": "aim", "frame": f, "bones": aims, **({"hips": k["hips"]} if k else {})})
        if k:
            ch = k.get("chest", ST_CHEST)
            pel = k.get("pel", ST_PEL)
            ops.append({"op": "pose", "frame": f, "add": True, "bones": {"Spine1": [0, ch * 0.4, 0], "Spine2": [0, ch * 0.6, 0],
                                                                          "Head": [0, -(pel + ch), 0]}})
            ops.append({"op": "pose", "frame": f, "bones": {"LeftHand": [10, -30, 0]}})
            if k.get("blade") is None:
                continue
            ops.append({"op": "blade", "frame": f, "dir": k["blade"], "max_deg": k.get("wrist", 48.0),
                        "twist_max": k.get("tw", (20, 75))[1], "twist_min": k.get("tw", (20, 75))[0]})
    ops.append({"op": "interp", "type": "bezier", "easing": "auto"})
    plants = []
    for p in spec["plants"]:
        ops.append(dict(p, op="plant"))
        plants.append(({"L": "L", "R": "R"}[p["foot"]], p["start"], p["end"]))
    for (foot, f, ang) in spec.get("toe", []):
        ops.append({"op": "pose", "frame": f, "bones": {("Left" if foot == "L" else "Right") + "ToeBase": [-ang, 0, 0]}})
    if spec.get("grip2"):
        g0, g1 = spec["grip2"]
        ops.append({"op": "grip2", "start": g0, "end": g1, "along": spec.get("grip_along", -0.11)})
    ops.append({"op": "quat_fix"})
    if not final:
        for f in range(f0, f1 + 1):
            ops.append({"op": "get_pose", "frame": f, "bones": [sd + b for sd in ("Left", "Right") for b in ("UpLeg", "Leg", "Foot", "ToeBase")]})
        return call(S, ops, quiet=True), plants
    ops += [{"op": "measure", "start": f0, "end": f1, "speed": 0}, {"op": "tear", "start": f0, "end": f1}]
    for name, fr in spec.get("marks", {}).items():
        ops.append({"op": "mark", "name": name, "frame": fr})
    if render:
        ops.append({"op": "path", "bones": ["LeftToeBase", "RightToeBase", "TIP", "Hips"]})
        for v in ("side", "front", "three_quarter"):
            ops.append({"op": "playblast", "out": S + "/%s_%s" % (rnd, v), "view": v})
    out = W + "/out/fa_courier33.glb"
    ops.append({"op": "export", "library": out if os.path.exists(out) else LOD1, "clip": spec["clip"], "out_glb": out,
                "fps": spec.get("fps", 30), "inplace": False})
    r = call(S, ops)
    bl = [x["result"] for x in r if x["op"] == "blade"]
    print("wrist", max(b["wrist_deg"] for b in bl), "wanted max", max(b["wanted_deg"] for b in bl))
    return r, plants


def bake_from(spec, r, plants):
    poses = [x["result"] for x in r if x["op"] == "get_pose"]
    out = {"Left": {}, "Right": {}}
    for k, f in enumerate(range(spec["f0"], spec["f1"] + 1)):
        p = poses[k]
        for side, sd in (("Left", "L"), ("Right", "R")):
            if not any(st - 1 <= f <= en + 1 for (s_, st, en) in plants if s_ == sd):
                continue
            w = {b: p[side + b]["world"] for b in ("UpLeg", "Leg", "Foot", "ToeBase")}

            def d(a, b):
                return [w[b][i] - w[a][i] for i in range(3)]
            out[side][f] = {side + "UpLeg": d("UpLeg", "Leg"), side + "Leg": d("Leg", "Foot"), side + "Foot": d("Foot", "ToeBase")}
    return out


def run(spec, rnd, render):
    r1, plants = build(spec)
    return build(spec, bake_from(spec, r1, plants), True, rnd, render)
