// GLSL for the Dimensional Map. Three passes on one canvas: the sky and far ranges, the lit terrain
// mesh, and the sprites that stand on it. All three share one camera, written out in `CAMERA` exactly
// as MapProjection.project computes it on the CPU, so a click and a pixel agree.

import { SURFACE } from "./surface";

const CAMERA = /* glsl */ `
uniform vec4 uView;   // focus x, focus y, exaggerated height at the focus, camera distance
uniform vec3 uTilt;   // sin(pitch), cos(pitch), vertical exaggeration
uniform vec4 uCam;    // centre of the screen on the map (x, y), then clip units per map unit (x, y)
uniform float uT;     // 0 top-down, 1 dimensional

// A world point at a height: where it lands on the map (xy) and how far it is from the camera (z).
vec3 warp(vec2 p, float h) {
  float dy = p.y - uView.y;
  float dh = h * uTilt.z - uView.z;
  float depth = uView.w - dy * uTilt.y - dh * uTilt.x;
  float k = uView.w / depth;
  vec2 a = vec2(uView.x + (p.x - uView.x) * k, uView.y - (dh * uTilt.y - dy * uTilt.x) * k);
  return vec3(mix(p, a, uT), depth);
}

vec4 toClip(vec2 a, float depth) {
  return vec4((a.x - uCam.x) * uCam.z, -(a.y - uCam.y) * uCam.w, clamp((depth - uView.w) / 9000.0, -1.0, 1.0), 1.0);
}
`;

const AIR = /* glsl */ `
uniform vec4 uBounds; // world width, world height, storm 0..1, unused
const vec3 FOG = vec3(0.051, 0.086, 0.149);

// Distance haze, then the dark the foothills sink into at the edges of the map.
vec3 air(vec3 color, vec2 p, float depth) {
  float storm = uBounds.z;
  float distant = smoothstep(-900.0, 3400.0, depth - uView.w);
  vec3 haze = mix(vec3(0.62, 0.70, 0.86), vec3(0.50, 0.56, 0.66), storm);
  color = mix(color, haze, distant * mix(0.30, 0.6, storm) * uT);
  float side = max(smoothstep(-500.0, -2600.0, p.x), smoothstep(uBounds.x + 500.0, uBounds.x + 2600.0, p.x));
  float south = smoothstep(uBounds.y + 520.0, uBounds.y + 1380.0, p.y);
  float north = smoothstep(-420.0, -880.0, p.y) * (1.0 - uT);
  return mix(color, FOG, max(max(side, south), north));
}
`;

export const TERRAIN_VERT = /* glsl */ `#version 300 es
precision highp float;
${CAMERA}
layout(location = 0) in vec3 aPos;     // world x, world y, height
layout(location = 1) in vec4 aNormal;  // east, up, south, and how wild the ground is
layout(location = 2) in vec4 aShade;   // occlusion, rock, forest, sunlight
out vec3 vWorld;
out vec4 vNormal;
out vec4 vShade;
out float vDepth;
void main() {
  vec3 w = warp(aPos.xy, aPos.z);
  vWorld = aPos;
  vNormal = aNormal;
  vShade = aShade;
  vDepth = w.z;
  gl_Position = toClip(w.xy, w.z);
}
`;

export const TERRAIN_FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform vec4 uView;
uniform float uT;
${AIR}
${SURFACE}
in vec3 vWorld;
in vec4 vNormal;
in vec4 vShade;
in float vDepth;
out vec4 frag;

void main() {
  frag = vec4(alpineSurface(vWorld, vNormal, vShade, vDepth), 1.0);
}
`;

export const SPRITE_VERT = /* glsl */ `#version 300 es
precision highp float;
${CAMERA}
layout(location = 0) in vec2 aCorner; // unit quad, origin top left
layout(location = 1) in vec4 aPlace;  // world x, world y, height, scale
layout(location = 2) in vec4 aFrame;  // u0, v0, u1, v1
layout(location = 3) in vec4 aSize;   // width, height, origin x, origin y
layout(location = 4) in vec4 aMisc;   // growth limit, fill class, sunlight, inside the resort
uniform vec4 uCrowd; // growth wanted, highest fill class drawn, opacity of fill inside the resort, tree height
out vec2 vUv;
out vec2 vWorld;
out float vDepth;
out float vSun;
out float vAlpha;
out float vUp;
void main() {
  vec3 w = warp(aPlace.xy, aPlace.z);
  float closer = mix(1.0, uView.w / w.z, uT);
  float filler = step(0.5, aMisc.y);
  float s = aPlace.w * closer * clamp(uCrowd.x, 1.0, aMisc.x);
  vec2 size = aSize.xy * s;
  // Standing things are seen more side-on than the ground they stand on: let them stand a little taller.
  size.y *= mix(1.0, uCrowd.w, uT);
  vec2 a = w.xy + (aCorner - aSize.zw) * size;
  float shown = step(aMisc.y, uCrowd.y) * mix(1.0, mix(1.0, uCrowd.z, aMisc.w), filler);
  vUv = mix(aFrame.xy, aFrame.zw, aCorner);
  vWorld = aPlace.xy;
  vDepth = w.z;
  vSun = aMisc.z;
  vAlpha = shown;
  vUp = 1.0 - aCorner.y;
  // Sorted with the ground it stands on, pulled a little toward the camera so its foot is not buried.
  gl_Position = toClip(a, w.z - 40.0);
  if (shown < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export const SPRITE_FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform vec4 uView;
uniform float uT;
${AIR}
uniform sampler2D uSheet;
in vec2 vUv;
in vec2 vWorld;
in float vDepth;
in float vSun;
in float vAlpha;
in float vUp;
out vec4 frag;
void main() {
  vec4 texel = texture(uSheet, vUv);
  if (texel.a < 0.02) discard;
  float storm = uBounds.z;
  vec3 color = texel.rgb / texel.a;
  // In the mountain's shadow a tree goes cool and dim; in the sun it warms. Its skirt is always darker.
  vec3 lit = mix(vec3(0.50, 0.58, 0.80), mix(vec3(1.10, 1.03, 0.94), vec3(0.78, 0.82, 0.90), storm), vSun);
  color *= lit * mix(0.80, 1.04, smoothstep(0.0, 0.6, vUp));
  color = air(color, vWorld, vDepth);
  float alpha = texel.a * vAlpha;
  frag = vec4(color * alpha, alpha);
}
`;

export const SKY_VERT = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
void main() {
  gl_Position = vec4(aCorner * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const SKY_FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform vec4 uCam;     // centre of the screen on the map (x, y), then clip units per map unit (x, y)
uniform vec2 uSize;    // drawing buffer size in pixels
uniform vec4 uSky;     // map y of the skyline, storm 0..1, blend t, unused
uniform sampler2D uNoise;
out vec4 frag;
const vec3 FOG = vec3(0.051, 0.086, 0.149);

float ridge(float x, float scale, float seed) {
  float a = texture(uNoise, vec2(x / scale, seed)).r;
  float b = texture(uNoise, vec2(x / (scale * 0.37), seed + 0.37)).r;
  float c = texture(uNoise, vec2(x / (scale * 0.11), seed + 0.71)).r;
  return a * 0.7 + (0.5 - abs(b - 0.5)) * 0.5 + c * 0.07;
}

void main() {
  vec2 ndc = gl_FragCoord.xy / uSize * 2.0 - 1.0;
  vec2 a = vec2(uCam.x + ndc.x / uCam.z, uCam.y - ndc.y / uCam.w);
  float storm = uSky.y;
  // Height above the top of the mountain, in map units: the sky is painted on the same sheet as the mountain.
  float up = uSky.x - a.y;
  float v = clamp((up + 500.0) / 1900.0, 0.0, 1.0);
  vec3 glow = mix(vec3(0.96, 0.72, 0.56), vec3(0.50, 0.55, 0.64), storm);
  vec3 high = mix(vec3(0.09, 0.15, 0.29), vec3(0.16, 0.19, 0.26), storm);
  vec3 sky = mix(glow, mix(mix(vec3(0.45, 0.52, 0.72), vec3(0.34, 0.38, 0.47), storm), high, smoothstep(0.3, 1.0, v)), smoothstep(0.0, 0.5, v));
  // Cloud streaks low in the sky.
  float cloud = texture(uNoise, vec2(a.x / 6200.0, up / 1100.0 + 0.2)).r;
  sky = mix(sky, mix(vec3(1.0, 0.84, 0.72), vec3(0.62, 0.66, 0.74), storm), smoothstep(0.5, 0.8, cloud) * (1.0 - smoothstep(0.25, 0.75, v)) * 0.6);

  // Three far ranges, the farthest first: blue silhouettes, snow caught on their upper faces, haze at their feet.
  vec3 color = sky;
  vec3 mist = mix(vec3(0.58, 0.65, 0.82), vec3(0.46, 0.50, 0.58), storm);
  for (int i = 0; i < 3; i++) {
    float f = float(i);
    float base = 330.0 - f * 230.0;
    float tall = 760.0 - f * 120.0;
    float top = base + (ridge(a.x + f * 2300.0, 7400.0 - f * 1500.0, 0.13 + f * 0.29) - 0.36) * tall;
    float inside = smoothstep(0.0, 8.0, top - up);
    float below = clamp((top - up) / 520.0, 0.0, 1.0);
    vec3 rockface = mix(vec3(0.30, 0.37, 0.56), vec3(0.22, 0.28, 0.46), f * 0.5);
    float streak = texture(uNoise, vec2(a.x / 420.0 + up / 700.0, up / 300.0 + f * 0.3)).r;
    float snowcap = smoothstep(0.62, 0.38, streak + below * 0.9) * (1.0 - storm * 0.5);
    vec3 range = mix(rockface, vec3(0.86, 0.88, 0.96), snowcap * 0.8);
    range = mix(range, sky, 0.58 - f * 0.17);
    range = mix(range, mist, smoothstep(0.25, 1.0, below) * 0.85);
    color = mix(color, range, inside);
  }
  // Off the sides of the modelled mountain the picture sinks into the dark, as the foothills do.
  float side = smoothstep(2700.0, 4700.0, abs(a.x - 1600.0));
  float under = smoothstep(-2500.0, -4200.0, up);
  color = mix(color, FOG, max(side, under));
  frag = vec4(mix(FOG, color, uSky.z), 1.0);
}
`;
