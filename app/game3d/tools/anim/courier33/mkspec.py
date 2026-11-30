"""mkspec.py: clips33.json / rigs33.json for retarget.py: the demo's spec (holds, sets, gates) with the
courier-anim-33 clips, all from lib "fa" (the authored library on the shipped Courier's own 25-bone skeleton)."""
import json, os
W = os.path.expanduser("~/cq-work/courier-anim-33")
D = os.path.expanduser("~/forge-anim-code/demo-20261119")
c = json.load(open(D + "/clips_demo.json"))
c["_doc"] = "courier-anim-33: the authored Courier clips, retargeted onto the shipped Courier (build 31 lod0/lod1)"
c["clips"] = json.load(open(W + "/gen/clips33_list.json"))
json.dump(c, open(W + "/gen/clips33.json", "w"), indent=1)
r = json.load(open(D + "/rigs_demo.json"))
fa = dict(r["fi_to_mixamo"]); fa["source"] = "courier-anim-33 clips authored on the shipped Courier (25 mixamo bones)"
json.dump({"_doc": "courier-anim-33", "kaykit_to_mixamo": r["kaykit_to_mixamo"], "fa_to_mixamo": fa}, open(W + "/gen/rigs33.json", "w"), indent=1)
print(list(c["clips"]))
