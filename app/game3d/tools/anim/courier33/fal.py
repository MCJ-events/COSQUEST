"""fal.py: call the gated Forge animator tools (fa.sh) from a generator script; prints a compact summary."""
import json, os, subprocess, sys
W = os.path.expanduser("~/cq-work/courier-anim-33")
LOD1 = W + "/lib/forge_courier_lod1.glb"
LOD0 = W + "/lib/forge_courier_lod0.glb"
GAMELIB = W + "/repo/app/game3d/anim/forge_courier.glb"
SWORD = os.path.expanduser("~/fightanim/weapons/knight_sword.glb")
GRIP = [-0.571253, -0.009528, 0.820719, 0.0, -0.820635, -0.011795, -0.571332, 0.0, 0.015124, -0.999885, -0.001081, 0.0, 0.0, 0.0, 0.0, 1.0]


def call(session, ops, quiet=False):
    p = subprocess.run([W + "/fa.sh", session] + [json.dumps(o) for o in ops], capture_output=True, text=True)
    try:
        r = json.loads(p.stdout)
    except Exception:
        print("FA FAILED", p.returncode, p.stdout[-2000:], p.stderr[-2000:])
        sys.exit(1)
    for x in r:
        if not x.get("ok"):
            print("OP FAILED", x.get("op"), x.get("error"), x.get("trace", "")[-800:])
            sys.exit(1)
        if not quiet and x["op"] in ("measure", "tear", "playblast", "export", "prop_game", "load", "get_pose"):
            print(x["op"], json.dumps(x["result"])[:1800])
    return r
