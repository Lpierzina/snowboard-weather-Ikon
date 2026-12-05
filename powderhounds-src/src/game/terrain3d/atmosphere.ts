// Three independent mountain profiles at successively closer depths. This impostor has no terrain
// geometry and cannot intercept a pick. Pan moves the farther ranges less than the playable hill.
export const SKY_FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform vec4 uCam; // panorama centre x/y, then clip units per panorama unit x/y
uniform vec2 uSize;
uniform vec4 uSky; // summit y, storm, map blend, unused
uniform vec3 uSun;
uniform sampler2D uNoise;
out vec4 frag;
const vec3 FOG = vec3(0.051, 0.086, 0.149);

float random(float id) {
  float p = fract(id * 0.1031);
  p *= p + 33.33;
  return fract(p * (p + 13.17));
}

// Returns an asymmetric ridge height and the signed flank of the contributing summit.
vec2 crest(float x, float scale, float seed) {
  float v = x / scale;
  float k = floor(v);
  float summit = 0.0;
  float flank = 0.0;
  float weights = 0.0;
  for (int d = -1; d <= 1; d++) {
    float index = k + float(d);
    float center = index + 0.19 + random(index + seed) * 0.66;
    float r = random(index + seed + 84.4);
    float dx = v - center;
    float width = dx < 0.0 ? 0.48 + 0.55 * r : 1.03 - 0.48 * r;
    float rise = max(0.0, (0.32 + r * 0.64) * (1.0 - abs(dx) / width));
    summit = max(summit, rise);
    float weight = rise * rise * rise;
    flank += dx / width * weight;
    weights += weight;
  }
  float jagged = texture(uNoise, vec2(x / (scale * 1.14), seed)).r - 0.5;
  return vec2(summit + jagged * 0.17, flank / max(weights, 0.001));
}

void main() {
  vec2 ndc = gl_FragCoord.xy / uSize * 2.0 - 1.0;
  vec2 a = vec2(uCam.x + ndc.x / uCam.z, uCam.y - ndc.y / uCam.w);
  float storm = uSky.y;
  float up = uSky.x - a.y;
  float v = smoothstep(-420.0, 1700.0, up);
  float towardsSun = smoothstep(-2800.0, 3500.0, (a.x - 1600.0) * uSun.x);
  vec3 horizon = mix(vec3(0.65, 0.74, 0.84), vec3(0.98, 0.81, 0.67), towardsSun);
  horizon = mix(horizon, vec3(0.55, 0.61, 0.68), storm);
  vec3 zenith = mix(vec3(0.17, 0.32, 0.52), vec3(0.23, 0.30, 0.42), storm);
  vec3 sky = mix(horizon, zenith, v);
  vec2 cloudy = vec2((a.x - uCam.x * 0.25) / 4900.0, up / 820.0);
  float cloud = 0.77 * texture(uNoise, cloudy + 0.23).r + 0.23 * texture(uNoise, cloudy * vec2(1.7, 0.65) - 0.32).r;
  vec3 cloudTop = mix(vec3(0.98, 0.94, 0.87), vec3(0.63, 0.67, 0.72), storm);
  sky = mix(sky, cloudTop, smoothstep(0.51, 0.76, cloud) * (0.40 + 0.28 * towardsSun));

  vec3 color = sky;
  for (int i = 0; i < 3; i++) {
    float f = float(i);
    float x = a.x - (uCam.x - 1600.0) * (0.65 - f * 0.21) + f * 413.0;
    vec2 ridge = crest(x, 1000.0 + f * 214.0, 2.31 + f * 8.53);
    float top = 215.0 - f * 216.0 + ridge.x * (510.0 + f * 125.0);
    float below = top - up;
    float face = smoothstep(-0.26, 0.35, ridge.y * uSun.x);
    float gullies = texture(uNoise, vec2((x + below * (face - 0.45)) / 535.0, up / 1230.0 + 0.3 + f)).r;
    float snow = 1.0 - smoothstep(0.21, 0.92, gullies * 0.64 + max(0.0, below) / (630.0 + f * 160.0));
    vec3 blue = mix(vec3(0.37, 0.49, 0.67), vec3(0.21, 0.34, 0.50), f * 0.5);
    vec3 lit = mix(vec3(0.69, 0.78, 0.88), vec3(0.95, 0.84, 0.71), face * (1.0 - storm));
    vec3 peak = mix(blue * (0.81 + 0.35 * face), lit, snow * (0.6 + 0.2 * face));
    vec3 haze = mix(horizon, vec3(0.53, 0.65, 0.77), 0.66);
    peak = mix(peak, haze, clamp(0.46 - f * 0.15 + storm * 0.22 + smoothstep(80.0, 940.0, below) * 0.69, 0.0, 1.0));
    color = mix(color, peak, smoothstep(-3.0, 11.0, below));
  }

  float across = abs(a.x - 1600.0);
  float side = smoothstep(2500.0, 5200.0, across);
  float atSkirt = smoothstep(2650.0, 3900.0, across) * (1.0 - smoothstep(-560.0, 480.0, up));
  float valley = 1.0 - smoothstep(-3300.0, -850.0, up);
  float wisps = texture(uNoise, vec2(a.x / 3900.0, up / 690.0 - 0.3)).r;
  vec3 mist = mix(vec3(0.51, 0.63, 0.75), vec3(0.48, 0.55, 0.66), storm);
  color = mix(color, mist, smoothstep(0.42, 0.79, wisps) * side * 0.62);
  color = mix(color, FOG, max(max(side * 0.74, valley), atSkirt));
  frag = vec4(mix(FOG, color, uSky.z), 1.0);
}
`;
