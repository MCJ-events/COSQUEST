extends RefCounted
## scene-32 (17 Dec 2026, Subomi: "the quality of the characters AND the environments still looks crappy"): the high
## tier's last 2D pass, under the HUD (its own CanvasLayer at layer 0, the HUD is on 1): a 5-tap unsharp mask (the MSAA
## resolve and the re-projected Forge textures both read soft at fight distance) and a gentle vignette that holds the eye
## on the fight. A canvas pass is not tonemapped, so it is colour-exact (a 3D full-screen quad is tonemapped again by
## Compatibility). One full-screen read of the back buffer copy and 5 taps: ~0.3 ms on a 2023 phone GPU (estimate).
## The grade is NOT here: it is the environment's colour-correction table (arena.gd sc_grade), which costs nothing more.
## Off: look {"sc_post": false}.

const SHADER := """
shader_type canvas_item;
render_mode unshaded;
uniform sampler2D screen : hint_screen_texture, filter_linear, repeat_disable;
uniform float sharp = 0.45;
uniform float vignette = 0.28;
uniform float vig_in = 0.30;
void fragment() {
	vec2 uv = SCREEN_UV;
	vec2 px = SCREEN_PIXEL_SIZE;
	vec3 c = texture(screen, uv).rgb;
	vec3 nb = texture(screen, uv + vec2(px.x, 0.0)).rgb + texture(screen, uv - vec2(px.x, 0.0)).rgb
		+ texture(screen, uv + vec2(0.0, px.y)).rgb + texture(screen, uv - vec2(0.0, px.y)).rgb;
	vec3 d = c - nb * 0.25;
	// limit the boost on hard edges (no halos round silhouettes)
	d = clamp(d, vec3(-0.08), vec3(0.08));
	c = clamp(c + d * sharp * 2.0, 0.0, 1.0);
	vec2 v = (uv - 0.5) * vec2(1.0, 1.15);
	c *= 1.0 - vignette * smoothstep(vig_in, 0.95, length(v) * 1.414);
	COLOR = vec4(c, 1.0);
}
"""
static var _shader: Shader


static func make(parent: Node, look: Dictionary) -> CanvasLayer:
	if _shader == null:
		_shader = Shader.new()
		_shader.code = SHADER
	var sm := ShaderMaterial.new()
	sm.shader = _shader
	for k: String in ["sharp", "vignette", "vig_in"]:
		if look.has("sc_" + k):
			sm.set_shader_parameter(k, float(look["sc_" + k]))
	var layer := CanvasLayer.new()
	layer.name = "ScenePostLayer"
	layer.layer = 0
	var r := ColorRect.new()
	r.name = "ScenePost"
	r.material = sm
	r.mouse_filter = Control.MOUSE_FILTER_IGNORE
	r.set_anchors_preset(Control.PRESET_FULL_RECT)
	layer.add_child(r)
	parent.add_child(layer)
	return layer
