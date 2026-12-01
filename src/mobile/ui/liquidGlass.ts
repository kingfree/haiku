/** Opacity of the tab artwork sampled by the lens. */
export const inactiveOpacity = 0.7;

/** Refracts and tints the tab artwork over the separately composited system material. */
export const liquidGlass = `
struct Uniforms {
  centerX: f32,
  width: f32,
  height: f32,
  radius: f32,
  press: f32,
  stretch: f32,
  tint: vec4f,
  pill: vec4f,
  highlight: vec4f,
}

const PRESS_SCALE = vec2f(1.20, 1.35);
const MAGNIFICATION = 1.15;
const TRAVEL_STRETCH = 0.10;
const EDGE_DEPTH = 8.0;
const REFRACTION = 3.0;
const RIM_WIDTH = 1.2;
const RIM_STRENGTH = 0.225;
const GLINT_INSET = 2.4;
const GLINT_WIDTH = 1.4;
const GLINT_STRENGTH = 0.40;

fn over(front: vec4f, back: vec4f) -> vec4f {
  let behind = back.a * (1.0 - front.a);
  let alpha = front.a + behind;
  return vec4f((front.rgb * front.a + back.rgb * behind) / max(alpha, 0.00001), alpha);
}

fn shade(uv: vec2f) -> vec4f {
  let original = sample_content(uv);
  let press = clamp(uniforms.press, 0.0, 1.0);
  let scale = mix(vec2f(1.0), PRESS_SCALE, press) + vec2f(TRAVEL_STRETCH * uniforms.stretch, 0.0);
  let halfSize = 0.5 * vec2f(uniforms.width, uniforms.height) * scale;
  let radius = min(uniforms.radius * scale.y, min(halfSize.x, halfSize.y));
  let center = vec2f(uniforms.centerX, 0.5 * nsh.size.y);
  let local = uv * nsh.size - center;
  let q = abs(local) - halfSize + radius;
  let distance = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - radius;
  let coverage = clamp(0.5 - distance * nsh.scale, 0.0, 1.0);
  if (coverage == 0.0) { return original; }

  var inkAlpha = original.a;
  if (press > 0.0) {
    let edge = smoothstep(-EDGE_DEPTH, 0.0, distance) * press;
    let outward = sign(local) * max(q, vec2f(0.0));
    let normal = outward / max(length(outward), 0.001);
    let samplePoint = center + local / mix(1.0, MAGNIFICATION, press) - normal * REFRACTION * edge;
    inkAlpha = sample_content(samplePoint / nsh.size).a;
  }

  // Undo the item's opacity while preserving antialiased glyph and icon edges.
  let ink = vec4f(uniforms.tint.rgb, min(inkAlpha / ${inactiveOpacity}, 1.0));
  let rim = 1.0 - smoothstep(0.0, RIM_WIDTH, abs(distance));
  let upperArc = max(-local.y / halfSize.y, 0.0) * (1.0 - smoothstep(0.2, 1.0, abs(local.x) / halfSize.x));
  let glint = upperArc * (1.0 - smoothstep(0.0, GLINT_WIDTH, abs(distance + GLINT_INSET)));
  let light = (rim * RIM_STRENGTH + glint * GLINT_STRENGTH) * uniforms.highlight.a * press;
  let lens = over(ink, over(vec4f(uniforms.highlight.rgb, light), uniforms.pill));
  let alpha = mix(original.a, lens.a, coverage);
  let rgb = mix(original.rgb * original.a, lens.rgb * lens.a, coverage);
  return vec4f(rgb / max(alpha, 0.00001), alpha);
}
`;
