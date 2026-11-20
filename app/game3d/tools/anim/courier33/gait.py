"""gait.py: key-pose helpers for the Courier's authored moves (courier-anim-33). World: forward -Y, +X = his left, Z up."""
import math

HIPS_REST = (-0.009, -0.01, 0.919)


def sag(a, x=0.0):
    """a direction a degrees from straight down, + forward (thigh, shin, upper arm hanging)"""
    r = math.radians(a)
    return [x, -math.sin(r), -math.cos(r)]


def up(a, x=0.0, y=0.0):
    """a direction a degrees from straight up, + leaning forward (spine, neck)"""
    r = math.radians(a)
    return [x, -math.sin(r) + y, math.cos(r)]


def leg(side, thigh, knee, foot_up, x=0.0):
    """FK leg: thigh angle from down (+fwd), knee flex, foot pitch vs the ground (+ toe up); side 'Left'/'Right'"""
    sx = 1.0 if side == "Left" else -1.0
    return {side + "UpLeg": sag(thigh, sx * x), side + "Leg": sag(thigh - knee, sx * x * 0.5),
            side + "Foot": sag(63.6 + foot_up, 0.0)}


def arm(side, shoulder_fwd, out_deg, elbow, fore_out=0.0):
    """upper arm swung shoulder_fwd degrees (+fwd), out_deg away from the body; forearm bent elbow degrees forward"""
    sx = 1.0 if side == "Left" else -1.0
    a, o = math.radians(shoulder_fwd), math.radians(out_deg)
    ua = [sx * math.sin(o), -math.sin(a) * math.cos(o), -math.cos(a) * math.cos(o)]
    b = math.radians(shoulder_fwd + elbow)
    fo = math.radians(fore_out)
    fa = [sx * math.sin(fo), -math.sin(b) * math.cos(fo), -math.cos(b) * math.cos(fo)]
    return {side + "Arm": ua, side + "ForeArm": fa}


def cyc(f, n, lo, hi):
    """every copy of frame f (cycle n) inside [lo, hi]"""
    out = []
    k = f
    while k - n >= lo:
        k -= n
    while k <= hi:
        if k >= lo:
            out.append(k)
        k += n
    return out
