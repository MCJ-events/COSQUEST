#!/usr/bin/env python3
"""feet.py <rec log> [rep]: foot slide measured in the game (review rig CQFT lines: toe and ankle world positions
per frame). A foot is planted while its toe is within 2.5 cm of the 10th percentile of its height in the rep (the floor); each
planted run's slide is the farthest the toe gets, along the floor, from where it touched. Real-speed reps only."""
import math, re, sys
log = open(sys.argv[1], errors="replace").read().splitlines()
reps = [(int(a), int(b), float(s)) for s, a, b in re.findall(r"CQMOVE rep \d+ speed ([\d.]+) from=(\d+) to=(\d+)", "\n".join(log))]
rows = {}
for ln in log:
    m = re.match(r"CQFT f=(\d+) st=(\S+) (\S+) (\S+) (\S+) (\S+)", ln)
    if m and "nan" not in ln:
        f = int(m.group(1)); rows[f] = (m.group(2), [tuple(map(float, m.group(i).split(","))) for i in range(3, 7)])
out = []
for ri, (a, b, sp) in enumerate(reps):
    if sp < 1.0:
        continue
    fr = [f for f in range(a, b + 1) if f in rows]
    for side, ti in (("L toe", 0), ("R toe", 1), ("L ankle", 2), ("R ankle", 3)):
        ys = [rows[f][1][ti][1] for f in fr]
        if not ys:
            continue
        floor = sorted(ys)[len(ys) // 10]   # the 10th percentile: one dip under the paving does not move the floor
        run, st0 = [], None
        res = []
        for f in fr + [None]:
            down = f is not None and rows[f][1][ti][1] - floor < 0.02
            if down:
                run.append(f)
            elif run:
                if len(run) >= 3:
                    p0 = rows[run[0]][1][ti]
                    d = max(math.hypot(rows[g][1][ti][0] - p0[0], rows[g][1][ti][2] - p0[2]) for g in run)
                    sts = sorted(set(rows[g][0] for g in run))
                    res.append((round(d * 100, 1), len(run), "/".join(sts)))
                    if len(sys.argv) > 2: print(side, run[0], run[-1], round(d * 100, 1), "/".join(sts))
                run = []
        out.append((ri, side, res))
by = {}
for ri, side, res in out:
    for d, n, st in res:
        by.setdefault(st + " " + side.split()[1], []).append(d)
for st, ds in sorted(by.items()):
    ds.sort()
    print("%-22s contacts %2d  slide cm: median %.1f  worst %.1f" % (st, len(ds), ds[len(ds) // 2], ds[-1]))
