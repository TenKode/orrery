/**
 * CRT overlay: drawn on a transparent canvas above the desktop. It can only darken or
 * faintly lighten what is beneath, so it adds scanlines, grain, vignette, a slow
 * refresh band and flicker without touching the DOM's own rendering.
 */

export const VERT = `
attribute vec2 p;
void main() { gl_Position = vec4(p, 0.0, 1.0); }
`;

export const FRAG = `
precision mediump float;
uniform vec2 res;
uniform float t;
uniform float strength;   // 0..1 overall effect amount
uniform float vignette;   // 0..1 edge darkening
uniform float animate;    // 0 or 1

float hash(vec2 q) {
  q = fract(q * vec2(443.897, 441.423));
  q += dot(q, q.yx + 19.19);
  return fract((q.x + q.y) * q.x);
}

void main() {
  vec2 frag = gl_FragCoord.xy;
  vec2 uv = frag / res;

  // Scanlines: every third device row darker.
  float scan = step(mod(frag.y, 3.0), 1.0) * 0.16;

  // Film grain, re-rolled ~24 times a second.
  float g = hash(frag + floor(t * 24.0) * animate * 17.0);
  float grain = (g - 0.5) * 0.07;

  // Refresh band crawling down the screen every 9 s.
  float bandPos = 1.0 - fract(t / 9.0);
  float band = smoothstep(0.06, 0.0, abs(uv.y - bandPos)) * 0.022 * animate;

  // Vignette with slightly curved corners to suggest tube geometry.
  vec2 c = uv - 0.5;
  c.x *= res.x / res.y * 0.82;
  float d = dot(c, c);
  float vig = smoothstep(0.12, 0.62, d) * vignette;

  // Mains-frequency flicker, very small.
  float flick = (sin(t * 377.0) * 0.5 + 0.5) * 0.012 * animate;

  float dark = clamp(scan + vig + flick + max(-grain, 0.0), 0.0, 0.95) * strength;
  float light = (max(grain, 0.0) + band) * strength;
  // Premultiplied output: darken toward black, then add a faint white lift.
  gl_FragColor = vec4(vec3(light), dark + light);
}
`;
