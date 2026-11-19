#!/usr/bin/env python3
"""compare.py <move> <new mp4> <current mp4> <ref mp4> <out dir> [t0 t1]: the new clip over the current one (same review
rig, same plan, so the same game time), labelled, as <move>_compare.mp4; and a contact sheet <move>_sheet.jpg:
row 1 NEW, row 2 CURRENT (8 matching moments of the first real-speed rep), row 3 Wale's closest reference."""
import os, subprocess, sys
mv, new, cur, ref, od = sys.argv[1:6]
t0 = float(sys.argv[6]) if len(sys.argv) > 6 else 0.4
t1 = float(sys.argv[7]) if len(sys.argv) > 7 else 2.0
FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
os.makedirs(od, exist_ok=True)

def lab(txt, col):
    return f"drawbox=x=0:y=0:w=iw:h=44:color=black@0.75:t=fill,drawtext=fontfile={FONT}:text='{txt}':x=14:y=10:fontsize=26:fontcolor={col}"

out = f"{od}/{mv}_compare.mp4"
# the shorter of the two sets the length; both are 1920x720
fc = (f"[0:v]{lab('NEW  courier-anim-33 (authored)', '0x7CFC9A')}[a];[1:v]{lab('CURRENT  moves-fix-32 / build 31', '0xFFB15C')}[b];"
      f"[a][b]vstack=inputs=2,scale=1440:-2[v]")
subprocess.run(["nice", "-n", "19", "ffmpeg", "-loglevel", "error", "-y", "-i", new, "-i", cur, "-filter_complex", fc, "-map", "[v]",
                "-shortest", "-threads", "2", "-c:v", "libx264", "-crf", "23", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart", "-an", out], check=True)
# sheet: 8 moments
ts = [t0 + (t1 - t0) * k / 7.0 for k in range(8)]
rows = []
for i, (src, txt, col) in enumerate(((new, "NEW", "0x7CFC9A"), (cur, "CURRENT", "0xFFB15C"))):
    sel = "+".join(f"eq(n\\,{int(round(t * 30))})" for t in ts)
    p = f"{od}/.row{i}.jpg"
    subprocess.run(["nice", "-n", "19", "ffmpeg", "-loglevel", "error", "-y", "-i", src, "-vf",
                    f"select='{sel}',scale=480:-2,drawtext=fontfile={FONT}:text='{txt}':x=8:y=8:fontsize=22:fontcolor={col}:box=1:boxcolor=black@0.7,tile=8x1:padding=4:color=black",
                    "-frames:v", "1", "-q:v", "3", p], check=True)
    rows.append(p)
# reference row: 8 frames spread over the reference clip
dur = float(subprocess.check_output(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", ref]).decode())
p = f"{od}/.row2.jpg"
subprocess.run(["nice", "-n", "19", "ffmpeg", "-loglevel", "error", "-y", "-i", ref, "-vf",
                f"fps=8/{dur:.3f},scale=-2:180,pad=480:180:(ow-iw)/2:0:black,drawtext=fontfile={FONT}:text='WALE REF':x=8:y=8:fontsize=22:fontcolor=white:box=1:boxcolor=black@0.7,tile=8x1:padding=4:color=black",
                "-frames:v", "1", "-q:v", "3", p], check=True)
rows.append(p)
subprocess.run(["nice", "-n", "19", "ffmpeg", "-loglevel", "error", "-y"] + sum([["-i", r] for r in rows], []) +
               ["-filter_complex", "[0:v][1:v][2:v]vstack=inputs=3:shortest=0", "-q:v", "3", f"{od}/{mv}_sheet.jpg"], check=True)
for r in rows:
    os.remove(r)
print("WROTE", out, f"{od}/{mv}_sheet.jpg", "sheet_t", [round(t, 2) for t in ts])
