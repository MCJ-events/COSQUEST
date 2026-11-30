#!/usr/bin/env bash
# rebuild.sh: author all four clips again (fresh library), retarget onto lod0 and lod1, merge into the game library
set -e
W=$HOME/cq-work/courier-anim-33; cd $W
BPY=$HOME/cq-work/tools/blender-dl/blender-4.2.9-linux-x64/4.2/python/bin/python3.11
rm -f out/fa_courier33.glb out/fa_courier33.glb.events.json
for m in walk run stop whirl stance; do python3 gen/$m.py final 2>&1 | grep -E "^(measure|tear|wrist|OP|FA|export)" | cut -c1-400; done
python3 gen/mkspec.py
gen/ret.sh $W/lib/forge_courier_lod1.glb ret_lod1 | cut -c1-200
gen/ret.sh $W/lib/forge_courier_lod0.glb ret_lod0 | cut -c1-200
$BPY gen/merge_lib.py out/forge_courier_b32.glb out/ret_lod1.glb repo/app/game3d/anim/forge_courier.glb | tail -1
$BPY gen/spikes.py out/ret_lod1.glb
rsync -a --exclude .godot --exclude tools/anim/moves_rec.gd --exclude tools/anim/moves $W/repo/app/game3d/ $W/render/app/game3d/
echo REBUILD_DONE
