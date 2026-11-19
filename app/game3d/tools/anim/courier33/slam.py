"""slam.py: the Courier's SPLIT, a leap slam (courier-anim-33). 40 frames at 30 fps from the stance and back.
Wale's mace slam: the anticipation (a deep crouch, the arms swung back), the take-off (the legs drive, the arms swing
up, the sword goes up and back), real air time (7 frames, the hips 30 cm up, the knees tucked), the blade leading
down into the slam with the weight behind it, the contact on landing (frame 16, the game's hit moment) with a squash
(the knees take the landing, the trunk folds over the blade), a held beat, then the recovery to the stance (the tail).
python3 slam.py <round> [render]"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from moves33 import ST_L, ST_R, ST_LYAW, ST_RYAW, ST_HIPS, stance_key, run  # noqa: E402

h0 = ST_HIPS
def hip(dy, z):
    return [h0[0], h0[1] + dy, z]

BODY = [
    stance_key(1),
    {"f": 4, "hips": hip(0.03, -0.13), "lean": 22, "pel": -8, "chest": 4, "larm": (-30, 14, 30), "rarm": (-34, 16, 30), "blade": [-0.1, 0.6, -0.8]},
    {"f": 6, "hips": hip(0.01, -0.15), "lean": 26, "pel": -6, "chest": 4, "larm": (-40, 14, 26), "rarm": (-42, 16, 26), "blade": [-0.1, 0.8, -0.6]},
    {"f": 8, "hips": hip(-0.02, 0.02), "lean": 6, "pel": -6, "chest": 4, "larm": (55, 14, 50), "rarm": (95, 16, 70), "blade": [0.0, 0.2, 0.98]},
    {"f": 11, "hips": hip(-0.05, 0.30), "lean": -4, "pel": -4, "chest": 2, "chest_up": -3, "larm": (40, 16, 60), "rarm": (108, 18, 115), "blade": [0.0, 0.6, -0.8], "head": 2},
    {"f": 13, "hips": hip(-0.08, 0.20), "lean": 10, "pel": -2, "chest": 2, "larm": (50, 16, 50), "rarm": (106, 18, 52), "blade": [0.0, -0.2, 0.98]},
    {"f": 15, "hips": hip(-0.12, -0.08), "lean": 24, "pel": 0, "chest": 2, "larm": (20, 16, 45), "rarm": (78, 14, 24), "blade": [0.0, -0.95, -0.3]},
    {"f": 16, "hips": hip(-0.13, -0.19), "lean": 34, "pel": 0, "chest": 2, "larm": (-10, 18, 50), "rarm": (55, 12, 10), "blade": [0.0, -0.75, -0.66]},
    {"f": 18, "hips": hip(-0.14, -0.26), "lean": 38, "pel": 0, "chest": 2, "larm": (-22, 18, 60), "rarm": (42, 12, 10), "blade": [0.0, -0.6, -0.8]},
    {"f": 22, "hips": hip(-0.135, -0.235), "lean": 36, "pel": 0, "chest": 2, "larm": (-18, 16, 60), "rarm": (44, 12, 12), "blade": [0.0, -0.62, -0.78]},
    {"f": 28, "hips": hip(-0.08, -0.14), "lean": 24, "pel": -4, "chest": 4, "larm": (10, 12, 50), "rarm": (40, 14, 30), "blade": [-0.05, -0.8, -0.1]},
    {"f": 34, "hips": hip(-0.03, -0.07), "lean": 9, "pel": -8, "chest": 6, "larm": (14, 12, 60), "rarm": (30, 14, 58), "blade": [-0.1, -0.68, 0.6]},
    stance_key(40),
]
L_LAND = [ST_L[0] + 0.02, -0.27]   # the left foot lands a step forward
SPEC = {"name": "slam", "clip": "FA_Slam", "f0": 1, "f1": 40, "body": BODY,
        "plants": [{"foot": "R", "start": -1, "end": 8, "at": ST_R, "yaw_deg": ST_RYAW, "pivot": "toe", "toe_angles": [14, 30, 46], "blend": 1},
                   {"foot": "L", "start": -1, "end": 8, "at": ST_L, "yaw_deg": ST_LYAW, "pivot": "toe", "toe_angles": [14, 30, 46], "blend": 1},
                   {"foot": "R", "start": 15, "end": 42, "at": [ST_R[0], ST_R[1] + 0.02], "yaw_deg": ST_RYAW, "blend": 1},
                   {"foot": "L", "start": 15, "end": 30, "at": L_LAND, "yaw_deg": 6, "blend": 1},
                   {"foot": "L", "start": 34, "end": 42, "at": ST_L, "yaw_deg": ST_LYAW, "blend": 1}],
        "legs": {9: {"Left": (8, 22, -44), "Right": (0, 20, -44)}, 10: {"Left": (30, 60, -30), "Right": (16, 60, -30)}, 11: {"Left": (58, 100, -20), "Right": (40, 105, -25)},
                 13: {"Left": (35, 50, -5), "Right": (20, 55, -10)}, 31: {"Left": (10, 50, -4)}, 32: {"Left": (14, 56, 0)}},
        "toe": [("L", 5, 0), ("L", 6, 14), ("L", 7, 30), ("L", 8, 46), ("L", 10, 14), ("L", 12, 0), ("R", 5, 0), ("R", 6, 14), ("R", 7, 30), ("R", 8, 46), ("R", 10, 14), ("R", 12, 0)],
        "marks": {"wind_up": 6, "takeoff": 8, "swing_start": 13, "contact": 16, "land": 16, "hold_end": 22, "recover": 28}}

if __name__ == "__main__":
    run(SPEC, sys.argv[1], len(sys.argv) > 2)
