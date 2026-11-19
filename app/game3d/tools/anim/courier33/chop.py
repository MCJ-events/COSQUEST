"""chop.py: the Courier's third combo hit, the chop (courier-anim-33). 32 frames at 30 fps from the stance and back.
Wale's mace slam and his notes: a real wind-up (the weight goes back onto the right foot, the chest arches, the sword
goes up and back behind the head), then the weight shifts forward into the hit with a step of the left foot and a knee
drop, the blade leading the arc, through the contact (frame 11, the game's hit moment) and on down towards the floor
(follow-through), a settle, then the recovery to the stance (the tail).   python3 chop.py <round> [render]"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from moves33 import ST_L, ST_R, ST_LYAW, ST_RYAW, ST_HIPS, stance_key, run  # noqa: E402

h0 = ST_HIPS
def hip(dy, z):
    return [h0[0], h0[1] + dy, z]

BODY = [
    stance_key(1),
    {"f": 4, "hips": hip(0.03, -0.035), "lean": -3, "pel": -16, "chest": 4, "larm": (28, 12, 56), "rarm": (95, 18, 90), "blade": [0.0, 0.3, 0.95]},
    {"f": 7, "hips": hip(0.05, -0.03), "lean": -8, "pel": -20, "chest": 2, "chest_up": -3, "larm": (40, 12, 46), "rarm": (110, 20, 122), "blade": [-0.55, 0.45, -0.7], "head": 2},
    {"f": 8, "hips": hip(0.0, -0.05), "lean": 2, "pel": -14, "chest": 4, "larm": (36, 13, 52), "rarm": (114, 24, 95), "blade": None},   # the arm carries the blade over beside the head (no wrist flick, not through the head)
    {"f": 9, "hips": hip(-0.05, -0.08), "lean": 12, "pel": -6, "chest": 6, "larm": (30, 14, 60), "rarm": (108, 16, 44), "blade": [-0.05, -0.55, 0.83]},
    {"f": 11, "hips": hip(-0.13, -0.19), "lean": 34, "pel": 8, "chest": 6, "larm": (-15, 16, 75), "rarm": (72, 10, 12), "blade": [-0.2, -0.85, -0.5]},
    {"f": 13, "hips": hip(-0.14, -0.23), "lean": 38, "pel": 10, "chest": 4, "larm": (-24, 18, 80), "rarm": (28, 12, 10), "blade": [-0.38, -0.4, -0.83]},
    {"f": 16, "hips": hip(-0.135, -0.215), "lean": 35, "pel": 8, "chest": 4, "larm": (-18, 16, 74), "rarm": (32, 12, 12), "blade": [-0.36, -0.45, -0.82]},
    {"f": 20, "hips": hip(-0.10, -0.15), "lean": 28, "pel": 2, "chest": 5, "larm": (-4, 14, 66), "rarm": (40, 12, 24), "blade": [0.0, -0.75, -0.2]},
    {"f": 26, "hips": hip(-0.03, -0.065), "lean": 9, "pel": -6, "chest": 6, "larm": (10, 12, 62), "rarm": (30, 14, 55), "blade": [-0.1, -0.7, 0.5]},
    stance_key(32),
]
L_STEP = [-0.15, -0.34]   # the left foot steps forward 24 cm into the hit
SPEC = {"name": "chop", "clip": "FA_Chop", "f0": 1, "f1": 32, "body": BODY,
        "plants": [{"foot": "R", "start": -1, "end": 34, "at": ST_R, "yaw_deg": ST_RYAW, "blend": 1},
                   {"foot": "L", "start": -1, "end": 5, "at": ST_L, "yaw_deg": ST_LYAW, "blend": 1},
                   {"foot": "L", "start": 9, "end": 22, "at": [ST_L[0] + 0.01, L_STEP[1]], "yaw_deg": 6, "pivot": "heel", "heel_angles": [14, 5], "blend": 1},
                   {"foot": "L", "start": 26, "end": 34, "at": ST_L, "yaw_deg": ST_LYAW, "blend": 1}],
        "legs": {6: {"Left": (30, 50, -10)}, 7: {"Left": (46, 62, -6)}, 8: {"Left": (34, 34, 6)}, 23: {"Left": (32, 50, 0)}, 24: {"Left": (28, 52, 0)}, 25: {"Left": (20, 40, 0)}},
        "marks": {"wind_up": 7, "swing_start": 9, "contact": 11, "hold_end": 16, "recover": 20}}

if __name__ == "__main__":
    run(SPEC, sys.argv[1], len(sys.argv) > 2)
