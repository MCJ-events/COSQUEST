extends SkeletonModifier3D
## Foot locking (realism-20261111, presentation only). A clip is made in place and the game moves and
## turns the fighter, so a foot that the clip holds on the ground still drifts over the paving
## whenever the two disagree: a turn on the spot, a hit-stop shudder, a knockback shove, a
## locomotion clip a little faster or slower than the body. While a foot is down this modifier
## pins its ankle (and the foot's own heading) where it touched, in the world, and bends the leg
## to it with a two-bone IK. A foot that is low is always pinned: it never travels along the
## ground. When the pin drifts too far from where the clip wants the foot (a blend into another
## stance, a shove), the foot takes a short step to the clip's place, with a small lift, so a
## change of stance reads as steps, not as a slide.
##
## It runs after the pose layer and before the secondary sim (cloth hangs from the final legs).
## Cost: two legs, a handful of vector operations a frame; no physics, no ray casts. Gated by
## device tier in combat_animator.gd (config "foot_ik", default on from 5 GiB of reported RAM).
## The simulation never reads bones: the fight's outcome is unchanged (seeded fights identical).

const LEGS: Array = [["LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase"], ["RightUpLeg", "RightLeg", "RightFoot", "RightToeBase"]]
const DOWN_H: float = 0.030        # m at size 1: a foot this close to its standing height is down
const UP_H: float = 0.07          # ... and this far over it has left the ground (hysteresis)
const REACH: float = 0.16          # m at size 1: the pin lets go when the clip's foot is this far from it
const REACH_LOCO: float = 0.34     # the same while walking or running (a stride carries the foot back)
const STEP_TIME: float = 0.12      # s: the shortest step to the clip's place (a longer one takes up to 2.2x)
const STEP_LIFT: float = 0.09      # m at size 1: how high that step lifts
const BLEND_IN: float = 0.05       # s: a pin that is dropped (not stepped) eases off
## fight-motion-31: a pin or a step that is dropped (pinning off: a dash, a spin, a dodge, death) used to put the
## foot back on the clip's foot in one frame (the drop's target was the clip's own foot, so the 0.05 s fade had
## nothing to fade: a 20 to 40 cm jump of the foot, the largest snaps the probe found). The drawn foot now eases
## from where it was drawn onto the clip's foot over RELEASE_TIME (smoothstep, so it leaves with no jerk).
const RELEASE_TIME: float = 0.16
## fight-motion-31: the hips sank "at once" as far as a planted leg needed (up to 14 cm in one frame when a pin
## strained); they now sink with a fast critically damped follow (most of it in 3 to 4 frames at 60 fps)
const HIP_SINK_RATE: float = 30.0
const PIN_SPEED: float = 0.45      # m/s at size 1: the settle clock only runs while the clip holds the foot this still
const SETTLE_ERR: float = 0.15     # m at size 1: a standing pin this far from the clip's foot ...
const SETTLE_TIME: float = 0.6    # ... for this long takes a step to it (the stance follows a turn)
const DOWN_REL: float = 0.045      # m at size 1: ... or this close to the floor it has learnt for itself
const FLOOR_CREEP: float = 0.20    # m/s at size 1: how fast a foot's learnt floor rises again (one dip is forgotten in a quarter of a second)
const FLOOR_MAX: float = 0.12      # m at size 1: a foot higher than this over its rest height is never "down"
const HIP_DROP_MAX: float = 0.14   # m at size 1: the most the hips sink to let a planted leg reach
const KNEE_CLEAR: float = 0.06     # forge-real: a knee this far off the clip's hip-to-ankle line (x thigh) has a clear side
const HIP_RISE: float = 0.5        # m/s at size 1: how fast they come back up
# round 3: a standing fighter stands. While it is not walking or running, a pin that is off by less
# than STAND_ABSORB is never stepped away: the hips shift over the feet (a slow weight shift) and
# sink a little, and the feet stay where they are. A larger offset takes one clean step, and only
# once the clip has stopped moving the foot (a blend back to the stance is waited out), so a shove
# is answered by one step a foot, not a shuffle.
const STAND_ABSORB: float = 0.15   # m at size 1
const STAND_FAR: float = 0.40      # m at size 1: this far off, the step does not wait for the clip to settle
const STAND_SHIFT: float = 0.5     # the share of the feet's mean offset the hips move over them
const STAND_SHIFT_MAX: float = 0.09   # m at size 1
const STAND_SHIFT_RATE: float = 3.5   # 1/s: slow, it reads as weight moving
const STAND_UP_H: float = 0.11     # m at size 1: standing, the clip must lift a foot this far to release it
const STRETCH: float = 0.995
## fight-motion-31: a planted foot keeps its heading while the body turns only this far (rad); past HEAD_STEP it steps
## round. Build 30 held it whatever the turn: after a turn on the spot the foot was twisted half a turn on its ankle
## (hidden by the old pose guard's lag, a 180 degree flip of the foot when anything reset it)
const HEAD_MAX: float = 0.7
const HEAD_STEP: float = 0.8       # the leg never straightens past this share of its length

## smooth-34 (17 Dec 2026, mid/high, config "smooth_soft_ik"): soft IK. Two-bone IK clamped hard at full reach turns
## a centimetre of goal into tens of degrees of knee in one frame as a planted leg straightens; the probe at 60 fps put
## most of the hero's >300 deg/s joint-velocity jumps on the legs, on pinned legs near full reach. The reach is now
## approached on an exponential over the last `soft_ik` of the leg, and the hips sink for the shorter reach so the
## foot does not hover (+0.3 cm pinned height at 0.06). 0 = off (scene-32 to the frame).
static var soft_ik: float = 0.0
var frame_root: Node3D             # the fighter's model holder (its scale is the character's size)
var floor_y: float = 0.0           # the paving under the fighter, world
var size: float = 1.0
var pinning: bool = true           # false: every pin eases off (death, dodge, a spin, no clip)
var loco: bool = false             # walking or running: the longer reach
var dt: float = 1.0 / 30.0         # set by the animator each frame (0 in a hit-stop)
var strength: float = 1.0          # tier switch: 0 = off
var _legs: Array = []              # per leg: {up, lo, foot, toe, base_a, base_t, pinned, pin: Transform3D, w, step_t, step_from}
var stats: Dictionary = {"pins": 0, "steps": 0}
var _hips: int = -1
var _drop: float = 0.0
var _shift: Vector3 = Vector3.ZERO     # the hips' weight shift over the pinned feet (world, horizontal)


## How far the lock holds foot `i` (0 left, 1 right) from where the clip has it, in the world, on
## the last drawn frame (fighter.gd moves the foot's contact shadow with it).
func offset(i: int) -> Vector3:
	if i < 0 or i >= _legs.size():
		return Vector3.ZERO
	return (_legs[i] as Dictionary).get("off", Vector3.ZERO)


## For the motion probe: per leg [pinned, stepping].
func debug_state() -> Array:
	var out: Array = []
	for l: Dictionary in _legs:
		out.append([1 if bool(l["pinned"]) else 0, 1 if float(l["step_t"]) >= 0.0 else 0, snappedf(float(l.get("err", 0.0)), 0.001),
			snappedf(float(l.get("dbg_h", 0.0)), 0.001), snappedf(float(l.get("base", 0.0)), 0.001), 1 if pinning else 0, snappedf(float(l.get("w", 0.0)), 0.01), 1 if (float(l["step_t"]) >= 0.0 and float(l.get("step_lift", 0.0)) > 0.0) else 0])
	return out


func setup(sk: Skeleton3D) -> int:
	_legs.clear()
	if sk == null:
		return 0
	_hips = sk.find_bone("Hips")
	for names: Array in LEGS:
		var ids: Array = []
		for n: String in names:
			ids.append(sk.find_bone(n))
		if ids[0] < 0 or ids[1] < 0 or ids[2] < 0:
			continue
		# standing heights from the rest pose (skeleton space, metres before the holder's scale)
		var a_rest: float = sk.get_bone_global_rest(ids[2]).origin.y
		var t_rest: float = sk.get_bone_global_rest(ids[3]).origin.y if ids[3] >= 0 else a_rest
		_legs.append({"up": ids[0], "lo": ids[1], "foot": ids[2], "toe": ids[3], "a_rest": a_rest, "t_rest": t_rest,
			"pinned": false, "pin": Transform3D.IDENTITY, "w": 0.0, "step_t": -1.0, "step_from": Vector3.ZERO, "cool": 0.0})
	return _legs.size()


## Forget every pin (a teleport, a new model).
func reset() -> void:
	for l: Dictionary in _legs:
		l["pinned"] = false
		l["w"] = 0.0
		l["step_t"] = -1.0


func _process_modification_with_delta(_delta: float) -> void:
	if _legs.is_empty() or strength <= 0.0:
		return
	var sk: Skeleton3D = get_skeleton()
	if sk == null or not sk.is_inside_tree():
		return
	var xf: Transform3D = sk.global_transform
	# fid29 combat: the last frames of a Guardian's dissolve (fighter.gd) are zero width; nothing to lock, and
	# inverting that transform only logs "det == 0" (once a fight in build 28, each remaining frame in fid29 pop runs)
	if absf(xf.basis.determinant()) < 1e-12:
		return
	var inv: Transform3D = xf.affine_inverse()
	var k: float = maxf(0.05, size)
	# ---- pass 1: where each foot should be this frame (pins, steps), from the clip's pose
	var need_drop: float = 0.0
	for li in _legs.size():
		var l: Dictionary = _legs[li]
		var foot: int = l["foot"]
		var g: Transform3D = sk.get_bone_global_pose(foot)
		var world: Transform3D = xf * g
		# how far over its standing height the clip holds this foot (ankle, or the toe joint if lower)
		if not l.has("a_h"):
			# the standing heights of the ankle and the toe joint over the fighter's origin, from
			# the rest pose as the holder places it (once)
			var rel: Transform3D = frame_root.transform * (frame_root.global_transform.affine_inverse() * xf) if frame_root != null and frame_root.is_inside_tree() else xf
			l["a_h"] = (rel * sk.get_bone_global_rest(foot).origin).y
			l["t_h"] = (rel * sk.get_bone_global_rest(int(l["toe"])).origin).y if int(l["toe"]) >= 0 else float(l["a_h"])
		var h: float = world.origin.y - floor_y - float(l["a_h"])
		if int(l["toe"]) >= 0:
			var tw: Vector3 = xf * sk.get_bone_global_pose(int(l["toe"])).origin
			h = minf(h, tw.y - floor_y - float(l["t_h"]))
		# round 2: each foot's own floor. A captured clip holds one foot 3 to 5 cm higher than the
		# other (marker offsets), so against the rest height that foot never counted as down and
		# was left to drift. The floor is the lowest the clip has held this foot lately (it creeps
		# up 10 cm a second, so one dip is forgotten and a new clip's stance is learnt within a second).
		var base: float = minf(h, float(l.get("base", h)) + FLOOR_CREEP * k * dt)
		l["base"] = base
		var hr: float = h - base
		var is_down: bool = (hr < DOWN_REL * k or h < DOWN_H * k) and h < FLOOR_MAX * k
		l["dbg_h"] = h
		l["cool"] = maxf(0.0, float(l["cool"]) - dt)
		# how fast the clip moves this foot under the body (skeleton space)
		var sp: float = 0.0
		if l.has("prev") and dt > 0.0:
			sp = ((g.origin - (l["prev"] as Vector3)) * xf.basis.get_scale().y).length() / dt
		if dt > 0.0:
			l["prev"] = g.origin
		var head_now: float = _heading(sk, xf, l)
		var other: Dictionary = _legs[1 - li] if _legs.size() == 2 else l
		var pinned: bool = l["pinned"]
		if not pinning:
			if (pinned or float(l["step_t"]) >= 0.0) and l.has("drawn"):
				# fight-motion-31: ease off from where the foot is drawn (see RELEASE_TIME)
				# in the body's own frame: it turns with the body (a WHIRL spins it twice: an offset held in the world
				# ended up across the body and the leg flipped to reach it)
				l["rel_off"] = inv.basis * ((l["drawn"] as Vector3) - world.origin)
				l["rel_t"] = 0.0
			pinned = false
			l["step_t"] = -1.0
		elif pinned and hr > (UP_H if loco else STAND_UP_H) * k and h > DOWN_H * k:
			# the clip lifts the foot (a real step): ease from the pin to the clip's foot, no extra lift
			pinned = false
			l["step_t"] = 0.0
			l["step_from"] = (l["pin"] as Transform3D).origin
			l["step_head"] = float(l.get("pin_head", head_now))
			l["step_lift"] = 0.0
			# fight-motion-31: this ease had no length of its own (it took the last step's, 0.12 s and up, however
			# far the pin was from the clip's foot); it now takes RELEASE_TIME, longer for a longer way, and rides on
			# the clip's own foot path (see the step below), so the lifted foot swings the clip's arc, not a straight line
			var rel_d: float = Vector2(world.origin.x - (l["pin"] as Transform3D).origin.x, world.origin.z - (l["pin"] as Transform3D).origin.z).length()
			l["step_len"] = clampf(RELEASE_TIME * (0.8 + rel_d / (0.3 * k)), RELEASE_TIME, RELEASE_TIME * 1.8)
			l["step_off"] = inv.basis * ((l["pin"] as Transform3D).origin - world.origin)
		elif not pinned and is_down and float(l["cool"]) <= 0.0 and float(l["step_t"]) < 0.0 \
				and l.has("prev"):
			pinned = true
			l["err_t"] = 0.0
			l["pin"] = world.orthonormalized()
			l.erase("pin_toe")
			l["pin_head"] = head_now
			# a foot that touches down flat keeps its whole orientation (the toe stays put too); one
			# caught tilted (toe down in a blend) keeps only its heading and the clip's pitch and roll
			l["pin_full"] = int(l["toe"]) < 0 or absf((xf * sk.get_bone_global_pose(int(l["toe"])).origin).y - floor_y - float(l["t_h"]) - (world.origin.y - floor_y - float(l["a_h"]))) < 0.03 * k
			stats["pins"] = int(stats["pins"]) + 1
		if pinned:
			var err: Vector3 = world.origin - (l["pin"] as Transform3D).origin
			err.y = 0.0
			l["err"] = err.length()
			if not loco and err.length() > SETTLE_ERR * k and sp < PIN_SPEED * k:
				l["err_t"] = float(l.get("err_t", 0.0)) + dt
			else:
				l["err_t"] = 0.0
			var reach: float = (REACH_LOCO if loco else REACH) * k
			var want_step: bool = err.length() > reach or float(l["err_t"]) > SETTLE_TIME
			if loco and bool(l.get("strain", false)) and err.length() > 0.06 * k:
				# fight-motion-31: running, a pin the leg cannot reach is let go at once (it was held at the end of a
				# straight leg and dragged along, then let go with a jump)
				want_step = true
			if not loco:
				# standing: small offsets are absorbed; a real step waits for the clip to hold still
				want_step = err.length() > STAND_ABSORB * k and (float(l["err_t"]) > SETTLE_TIME * 0.5 or err.length() > STAND_FAR * k)
				# ... unless the leg cannot reach its pin even with the hips sunk: then the foot would
				# be dragged at the end of a straight leg, and a step now is the honest answer
				if bool(l.get("strain", false)) and err.length() > 0.06 * k:
					want_step = true
			# fight-motion-31: the body has turned far round a planted foot (the foot would be twisted on its ankle,
			# up to half a turn): it steps round instead
			if absf(wrapf(float(l.get("pin_head", head_now)) - head_now, -PI, PI)) > HEAD_STEP:
				want_step = true
			# round 2: one foot at a time. While the other foot is in the air this one carries the
			# body and stays down (the hips sink to reach it), unless it is hopelessly far.
			if want_step and float(other["step_t"]) >= 0.0 and other != l and err.length() < reach * 2.0:
				want_step = false
			if want_step:
				# too far from where the clip wants it: a step to there
				pinned = false
				l["step_t"] = 0.0
				l["step_from"] = (l["pin"] as Transform3D).origin
				l["step_head"] = float(l.get("pin_head", head_now))
				l["step_lift"] = STEP_LIFT
				l.erase("step_off")
				# a longer step takes longer and lifts higher (a real step, not a flick)
				l["step_len"] = clampf(STEP_TIME * (0.8 + err.length() / (0.3 * k)), STEP_TIME, STEP_TIME * 2.2)
				stats["steps"] = int(stats["steps"]) + 1
				if not loco:
					stats["stand_steps"] = int(stats.get("stand_steps", 0)) + 1
		l["pinned"] = pinned
		var w: float = float(l["w"])
		var target: Transform3D = world
		if pinned:
			w = 1.0       # at once: the pin starts where the foot is, so there is nothing to ease into
			# the pin holds the place and the heading; the foot keeps the clip's own pitch and roll,
			# and rides at the height the clip holds it (the body's own plant moves it)
			target.origin = (l["pin"] as Transform3D).origin
			target.origin.y = world.origin.y
			if bool(l.get("pin_full", false)):
				target.basis = (l["pin"] as Transform3D).basis
			else:
				target.basis = Basis(Vector3.UP, clampf(wrapf(float(l["pin_head"]) - head_now, -PI, PI), -HEAD_MAX, HEAD_MAX)) * world.basis.orthonormalized()
			if int(l["toe"]) >= 0:
				# round 2: the contact point is pinned, not always the ankle. When the clip raises
				# the heel (a weight shift, a toe-off) the ball of the foot is what stays put, and
				# the ankle swings over it; the pin slides from ankle to ball with the heel's lift.
				var toe_clip: Vector3 = xf * sk.get_bone_global_pose(int(l["toe"])).origin
				var toe_off: Vector3 = target.basis * (world.basis.orthonormalized().inverse() * (toe_clip - world.origin))
				if not l.has("pin_toe"):     # a new pin of this foot (the other foot's pins do not touch it)
					l["pin_toe"] = target.origin + toe_off
				var heel: float = (world.origin.y - floor_y - float(l["a_h"])) - (toe_clip.y - floor_y - float(l["t_h"]))
				# round 3: a pin that does not hold the whole foot holds the ball of the foot, always
				# (switching between ankle and ball as the heel rose and fell moved the ankle of a
				# hoofed leg, whose "ankle" is the hock, 20 cm at a time)
				var c: float = 1.0 if heel > -1.0e9 else 0.0
				if not bool(l.get("pin_full", false)):
					var on_toe: Vector3 = (l["pin_toe"] as Vector3) - toe_off
					target.origin.x = lerpf(target.origin.x, on_toe.x, c)
					target.origin.z = lerpf(target.origin.z, on_toe.z, c)
		elif float(l["step_t"]) >= 0.0:
			var st: float = float(l["step_t"]) + dt
			var u: float = clampf(st / float(l.get("step_len", STEP_TIME)), 0.0, 1.0)
			# across by 70 % of the step, then straight down: the foot is over its place before it is low
			var ua: float = minf(1.0, u / 0.7)
			var e: float = ua * ua * (3.0 - 2.0 * ua)
			target.origin = (l["step_from"] as Vector3).lerp(world.origin, e)
			if float(l.get("step_lift", 0.0)) <= 0.0 and l.has("step_off"):
				# fight-motion-31: an unlifted ease rides on the clip's foot with the pin's offset fading out
				var ue: float = u * u * (3.0 - 2.0 * u)
				target.origin = world.origin + xf.basis * (l["step_off"] as Vector3) * (1.0 - ue)
			target.origin.y = world.origin.y + sin(u * PI) * float(l.get("step_lift", 0.0)) * k
			target.basis = Basis(Vector3.UP, clampf(wrapf(float(l["step_head"]) - head_now, -PI, PI), -HEAD_MAX, HEAD_MAX) * (1.0 - e)) * world.basis.orthonormalized()
			w = 1.0
			if float(l.get("step_lift", 0.0)) <= 0.0 and is_down and pinning and l.has("drawn") and u < 1.0:
				# an unlifted ease (the clip had raised the foot) and the clip has put the foot down
				# again before it finished: the foot stays where it was drawn last frame, and a
				# lifted step takes up whatever is left (it never eases along the ground)
				l["step_t"] = -1.0
				l["pinned"] = true
				l["err_t"] = 0.0
				target.origin = l["drawn"]
				target.origin.y = world.origin.y
				l["pin"] = Transform3D(target.basis, target.origin)
				l.erase("pin_toe")
				l["pin_full"] = false
				l["pin_head"] = wrapf(head_now + wrapf(float(l["step_head"]) - head_now, -PI, PI) * (1.0 - e), -PI, PI)
				stats["pins"] = int(stats["pins"]) + 1
			elif u > 0.5 and u < 1.0 and h + sin(u * PI) * float(l.get("step_lift", 0.0)) * k - base < DOWN_REL * k and pinning:
				# (the lower of ankle and toe: a foot that comes down toe first has landed too)
				# the stepping foot has come down: it lands here, whatever the clip's foot still does
				# (a foot never travels along the ground; the next step takes up what is left)
				l["step_t"] = -1.0
				l["pinned"] = true
				l["err_t"] = 0.0
				l["pin"] = Transform3D(target.basis, target.origin)
				l.erase("pin_toe")
				l["pin_full"] = false
				l["pin_head"] = wrapf(head_now + wrapf(float(l["step_head"]) - head_now, -PI, PI) * (1.0 - e), -PI, PI)
				stats["pins"] = int(stats["pins"]) + 1
			elif u >= 1.0:
				l["step_t"] = -1.0
				l["cool"] = 0.0
				w = 0.0
				if is_down and pinning:
					# the step ends on the ground: pinned on the same frame (no free frame between)
					l["pinned"] = true
					l["err_t"] = 0.0
					l["pin"] = world.orthonormalized()
					l.erase("pin_toe")
					l["pin_head"] = head_now
					l["pin_full"] = false
					w = 1.0
					stats["pins"] = int(stats["pins"]) + 1
			else:
				l["step_t"] = st
		elif float(l.get("rel_t", -1.0)) >= 0.0:
			# fight-motion-31: a dropped pin eases onto the clip's foot (RELEASE_TIME)
			var rt: float = float(l["rel_t"]) + dt
			var ru: float = clampf(rt / RELEASE_TIME, 0.0, 1.0)
			var keep: float = 1.0 - ru * ru * (3.0 - 2.0 * ru)
			target.origin = world.origin + xf.basis * (l["rel_off"] as Vector3) * keep
			w = 1.0 if keep > 0.001 else 0.0
			l["rel_t"] = rt if ru < 1.0 else -1.0
		else:
			w = maxf(0.0, w - dt / BLEND_IN) if dt > 0.0 else w
		if pinned or float(l["step_t"]) >= 0.0:
			l["rel_t"] = -1.0
		l["w"] = w
		l["off"] = Vector3.ZERO
		l["ww"] = 0.0
		if w <= 0.001:
			l["drawn"] = world.origin
			continue
		var ww: float = w * clampf(strength, 0.0, 1.0)
		l["ww"] = ww
		l["off"] = (target.origin - world.origin) * ww    # where the foot really is, for its contact shadow
		l["goal_w"] = world.origin.lerp(target.origin, ww)
		l["drawn"] = l["goal_w"]
		l["tbasis"] = target.basis
		l["g0"] = g
		# round 2: can the leg reach it? If not, the hips sink (a weight shift) rather than the
		# foot being dragged along the ground at the end of a straight leg.
		if bool(l["pinned"]):
			var ha: Vector3 = xf * sk.get_bone_global_pose(int(l["up"])).origin
			var kn: Vector3 = xf * sk.get_bone_global_pose(int(l["lo"])).origin
			var leg: float = ((kn - ha).length() + (world.origin - kn).length()) * STRETCH
			if soft_ik > 0.0:
				leg *= 1.0 - soft_ik * 0.6   # smooth-34: the hips sink for the soft IK's shorter reach (no hovering foot)
			var gw: Vector3 = l["goal_w"]
			var dx: float = Vector2(gw.x - ha.x, gw.z - ha.z).length()
			var dy: float = ha.y - gw.y
			l["strain"] = false
			if dx * dx + dy * dy > leg * leg and dy > 0.0:
				var nd: float = dy - sqrt(maxf(0.0, leg * leg - dx * dx))
				need_drop = maxf(need_drop, nd)
				l["strain"] = nd > HIP_DROP_MAX * k * 0.85 or dx >= leg
	# ---- standing: the hips move over the feet (half the feet's mean offset, slowly)
	var mean := Vector3.ZERO
	var n_pin: int = 0
	if not loco and pinning:
		for l2: Dictionary in _legs:
			if bool(l2["pinned"]) and l2.has("goal_w") and float(l2.get("ww", 0.0)) > 0.5:
				var o: Vector3 = l2["off"]
				mean += Vector3(o.x, 0.0, o.z)
				n_pin += 1
	var want_shift: Vector3 = (mean / float(n_pin)) * STAND_SHIFT if n_pin > 0 else Vector3.ZERO
	if want_shift.length() > STAND_SHIFT_MAX * k:
		want_shift = want_shift.normalized() * STAND_SHIFT_MAX * k
	_shift = _shift.lerp(want_shift, 1.0 - exp(-dt * STAND_SHIFT_RATE)) if dt > 0.0 else _shift
	if _shift.length() > 0.0005 and _hips >= 0:
		var gs: Transform3D = sk.get_bone_global_pose(_hips)
		gs.origin += inv.basis * _shift
		sk.set_bone_global_pose(_hips, gs)
	# ---- the hips: sink at once as far as a planted leg needs (capped), rise back slowly
	var drop_want: float = minf(need_drop, HIP_DROP_MAX * k)
	if drop_want > _drop:
		_drop = lerpf(_drop, drop_want, 1.0 - exp(-dt * HIP_SINK_RATE))   # fight-motion-31: no one-frame sink
	else:
		_drop = maxf(drop_want, _drop - HIP_RISE * k * dt)
	if _drop > 0.0005 and _hips >= 0:
		var gh: Transform3D = sk.get_bone_global_pose(_hips)
		gh.origin += inv.basis * Vector3(0.0, -_drop, 0.0)
		sk.set_bone_global_pose(_hips, gh)
	# ---- pass 2: bend the legs to the goals
	for l: Dictionary in _legs:
		var ww2: float = float(l.get("ww", 0.0))
		if ww2 <= 0.001:
			continue
		var foot2: int = l["foot"]
		_solve(sk, int(l["up"]), int(l["lo"]), foot2, inv * (l["goal_w"] as Vector3), l)
		# the foot keeps the heading it was planted with (no pivot on the spot)
		var g2: Transform3D = l["g0"]
		var gf: Transform3D = sk.get_bone_global_pose(foot2)
		var want: Basis = (inv.basis * (l["tbasis"] as Basis)).orthonormalized()
		var sc: Vector3 = g2.basis.get_scale()
		gf.basis = g2.basis.orthonormalized().slerp(want, ww2).scaled(sc)
		sk.set_bone_global_pose(foot2, gf)
		l["goal_s"] = inv * (l["goal_w"] as Vector3)
		l["fb_s"] = gf.basis
	_repin_frame = Engine.get_process_frames()


## fight-motion-31: the pose guard (dead_blend.gd, after this modifier) smooths the legs, which leaves a planted foot a
## little off its pin while it rounds a kink off. It calls this at its end: each pinned or stepping leg is solved onto
## the same goal again from the smoothed pose (the knee keeps the smoothed pose's side, so the correction is small and
## never flips), so the legs move smoothly AND the feet stay planted.
var _repin_frame: int = -1
func repin(sk: Skeleton3D) -> void:
	if sk == null or _repin_frame != Engine.get_process_frames():
		return
	for l: Dictionary in _legs:
		if float(l.get("ww", 0.0)) <= 0.001 or not l.has("goal_s"):
			continue
		if not bool(l["pinned"]) and float(l["step_t"]) < 0.0:
			continue   # a dropped pin easing off (a spin, a dash): the follower's smoothed leg is shown as it is
		var foot: int = l["foot"]
		_solve(sk, int(l["up"]), int(l["lo"]), foot, l["goal_s"], l)
		# the foot back on its planted orientation, as a local rotation under the re-solved shin (written as a global
		# pose it flipped half a turn on some frames)
		var par: int = sk.get_bone_parent(foot)
		if par >= 0:
			var pb: Basis = sk.get_bone_global_pose(par).basis.orthonormalized()
			var want_l: Quaternion = (pb.inverse() * (l["fb_s"] as Basis).orthonormalized()).get_rotation_quaternion()
			var have_l: Quaternion = sk.get_bone_pose_rotation(foot)
			if want_l.dot(have_l) < 0.0:
				want_l = -want_l
			sk.set_bone_pose_rotation(foot, want_l.normalized())


## The heading of a foot in the world: ankle to toe joint on the ground plane (0 with no toe bone).
func _heading(sk: Skeleton3D, xf: Transform3D, l: Dictionary) -> float:
	if int(l["toe"]) < 0:
		return 0.0
	var d: Vector3 = xf * sk.get_bone_global_pose(int(l["toe"])).origin - xf * sk.get_bone_global_pose(int(l["foot"])).origin
	return atan2(d.x, d.z)


## Two-bone IK in skeleton space: the ankle to `goal`, the knee kept on the side it bends to.
func _solve(sk: Skeleton3D, up: int, lo: int, foot: int, goal: Vector3, l: Dictionary = {}) -> void:
	var ga: Transform3D = sk.get_bone_global_pose(up)
	var gb: Transform3D = sk.get_bone_global_pose(lo)
	var gc: Transform3D = sk.get_bone_global_pose(foot)
	var a: Vector3 = ga.origin
	var b: Vector3 = gb.origin
	var c: Vector3 = gc.origin
	var l1: float = (b - a).length()
	var l2: float = (c - b).length()
	if l1 < 1e-5 or l2 < 1e-5:
		return
	var to: Vector3 = goal - a
	var d: float = clampf(to.length(), absf(l1 - l2) + 1e-4, (l1 + l2) * STRETCH)
	if soft_ik > 0.0:
		# smooth-34: soft IK (the reach is approached on an exponential, never hit): near a straight leg a hard clamp
		# turns a centimetre of the goal into tens of degrees of knee in one frame
		var lmax: float = (l1 + l2) * STRETCH
		var ls: float = lmax * (1.0 - soft_ik)
		var raw: float = to.length()
		if raw > ls:
			var sl: float = lmax - ls
			d = ls + sl * (1.0 - exp(-(raw - ls) / sl))
	if to.length_squared() < 1e-10:
		return
	var dir: Vector3 = to.normalized()
	# the knee's side: what the clip's knee has, measured against the clip's OWN hip-to-ankle line, then taken square
	# to the new one (forge-real 15 Dec). Measured against the new line, a nearly straight clip knee landed "behind" it
	# whenever the pin held the ankle ahead of the clip's, and the knee bent backwards for a frame or two (the probe's
	# 60 to 135 degree leg pops on Forge characters). Where the clip's leg is nearly straight its side is noise, so the
	# leg keeps the side it last had clearly bent.
	var cdir: Vector3 = (c - a).normalized() if (c - a).length_squared() > 1e-10 else dir
	var side0: Vector3 = (b - a) - cdir * (b - a).dot(cdir)
	if side0.length() > KNEE_CLEAR * l1:
		side0 = side0.normalized()
		if l.size() > 0:
			l["knee_side"] = side0
	elif l.has("knee_side"):
		side0 = l["knee_side"]
	elif side0.length_squared() < 1e-8:
		side0 = ga.basis.z
	var bend: Vector3 = side0 - dir * side0.dot(dir)
	if bend.length_squared() < 1e-10:
		return
	bend = bend.normalized()
	var along: float = (l1 * l1 - l2 * l2 + d * d) / (2.0 * d)
	var side: float = sqrt(maxf(0.0, l1 * l1 - along * along))
	var knee: Vector3 = a + dir * along + bend * side
	var ankle: Vector3 = a + dir * d
	# turn the thigh onto the new knee
	var r1: Quaternion = _arc(b - a, knee - a)
	ga.basis = Basis(r1) * ga.basis
	sk.set_bone_global_pose(up, ga)
	# the shin follows the thigh; turn it onto the ankle
	gb = sk.get_bone_global_pose(lo)
	var c2: Vector3 = sk.get_bone_global_pose(foot).origin
	var r2: Quaternion = _arc(c2 - gb.origin, ankle - gb.origin)
	gb.basis = Basis(r2) * gb.basis
	sk.set_bone_global_pose(lo, gb)


static func _arc(from: Vector3, to: Vector3) -> Quaternion:
	var f: Vector3 = from.normalized()
	var t: Vector3 = to.normalized()
	var d: float = f.dot(t)
	if d > 0.999999:
		return Quaternion.IDENTITY
	if d < -0.999999:
		var ax: Vector3 = f.cross(Vector3.UP)
		if ax.length_squared() < 1e-6:
			ax = f.cross(Vector3.RIGHT)
		return Quaternion(ax.normalized(), PI)
	return Quaternion(f.cross(t).normalized(), acos(d))
