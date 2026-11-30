#!/usr/bin/env bash
# ret.sh <lod glb> <report name> [only]: the game's own retarget (tools/anim/retarget.py) of the authored clips onto
# the shipped Courier: skeleton-only library out/<name>.glb + the report (tear on that LOD, feet, weapon depth)
W=$HOME/cq-work/courier-anim-33; G=$W/repo/app/game3d
BPY=$HOME/cq-work/tools/blender-dl/blender-4.2.9-linux-x64/4.2/python/bin/python3.11
S=$HOME/cq-work/243-characters-relift-pod-prep/clipsrc
while pgrep -f "lookfight/bin/god[o]t|forge/blender/blend[e]r" >/dev/null; do sleep 5; done
cd $G/tools/anim
choom -n 500 -- nice -n 19 $BPY retarget.py --src $S/kaykit/Knight.glb --libs fa=$W/out/fa_courier33.glb --target $1 --key forge_courier \
  --clips $W/gen/clips33.json --rigs $W/gen/rigs33.json --attach $G/data/attach.json --weapons $G/tools/weapons/weapons.json \
  --out $W/out/$2.glb --report $W/out/$2_report.json --check_every 1 ${3:+--only $3} 2>&1 | tail -4
