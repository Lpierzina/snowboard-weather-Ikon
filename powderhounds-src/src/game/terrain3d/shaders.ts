// World passes share the camera equation in MapProjection, so a click and a pixel agree.

import { SURFACE } from './surface';
export { SKY_FRAG } from './atmosphere';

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
  return vec4((a.x - uCam.x) * uCam.z, -(a.y - uCam.y) * uCam.w, clamp((depth - uView.w) / 9000.0, -0.999, 0.999), 1.0);
}
`;

const AIR = /* glsl */ `
uniform vec4 uBounds; // world width, world height, storm 0..1, unused
const vec3 FOG = vec3(0.051, 0.086, 0.149);

// Distance haze, then the dark the foothills sink into at the edges of the map.
vec3 air(vec3 color, vec2 p, float depth) {
  float storm = uBounds.z;
  float distant = smoothstep(-420.0, 3900.0, depth - uView.w);
  vec3 haze = mix(vec3(0.60, 0.70, 0.80), vec3(0.49, 0.56, 0.66), storm);
  color = mix(color, haze, distant * mix(0.23, 0.59, storm) * uT);
  float side = max(1.0 - smoothstep(-2640.0, -650.0, p.x), smoothstep(uBounds.x + 590.0, uBounds.x + 2640.0, p.x));
  float south = smoothstep(uBounds.y + 400.0, uBounds.y + 1460.0, p.y);
  float north = (1.0 - smoothstep(-890.0, -420.0, p.y)) * (1.0 - uT);
  // Valley mist is restricted to the scenery skirt, away from playable hazard boundaries.
  float mist = side * (0.25 + 0.13 * sin(p.y * 0.0035 + p.x * 0.0007)) * uT;
  return mix(mix(color, haze, mist), FOG, max(max(side * side, south), north));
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
layout(location = 1) in vec4 aPlace;  // world x, world y, height, scale
layout(location = 2) in vec4 aFrame;  // u0, v0, u1, v1
layout(location = 3) in vec4 aSize;   // width, height, rotation, origin y
layout(location = 4) in vec4 aMisc;   // width variance, fill class, sunlight, tint
uniform float uFill;
uniform vec4 uBounds;
uniform vec3 uSun;
out vec2 vUv;
out vec2 vWorld;
out float vDepth;
out float vSun;
out float vAlpha;
out float vUp;
out float vTint;
out float vSide;
void main() {
  int id = gl_VertexID % 6;
  vec2 corner = vec2(float(id == 1 || id == 3 || id == 5), float(id >= 2 && id != 3));
  bool crossed = gl_VertexID >= 6;
  vec2 shape = (corner - vec2(0.5, aSize.w)) * aSize.xy * aPlace.w;
  float yaw = aSize.z + (crossed ? 1.43 : 0.0);
  vec2 axis = vec2(cos(yaw), sin(yaw));
  vec2 p = aPlace.xy + axis * shape.x * aMisc.x * (crossed ? 0.81 : 1.0);
  vec3 w = warp(p, aPlace.z - shape.y);
  vec2 a = w.xy + vec2(0.0, shape.y) * (1.0 - uT);
  bool inside = all(greaterThan(aPlace.xy, vec2(0.0))) && all(lessThan(aPlace.xy, uBounds.xy));
  float shown = inside && aMisc.y > 0.5 ? uFill : 1.0;
  vSide = abs(dot(vec2(-axis.y, axis.x), uSun.xz)) * 0.32 + 0.68;
  vUv = mix(aFrame.xy, aFrame.zw, vec2(crossed ? 1.0 - corner.x : corner.x, corner.y));
  vWorld = p;
  vDepth = w.z;
  vSun = aMisc.z;
  vAlpha = shown;
  vUp = 1.0 - corner.y;
  vTint = aMisc.w;
  gl_Position = toClip(a, w.z);
  if (shown < 0.10) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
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
in float vTint;
in float vSide;
out vec4 frag;
void main() {
  vec4 texel = texture(uSheet, vUv);
  if (texel.a < 0.27) discard;
  float storm = uBounds.z;
  vec3 color = texel.rgb / texel.a;
  // In the mountain's shadow a tree goes cool and dim; in the sun it warms. Its skirt is always darker.
  vec3 lit = mix(vec3(0.52, 0.65, 0.80), mix(vec3(1.17, 1.09, 0.96), vec3(0.76, 0.84, 0.92), storm), vSun * vSide);
  color *= lit * mix(0.73, 1.1, smoothstep(0.0, 0.7, vUp)) * mix(0.88, 1.21, vTint);
  color = air(color, vWorld, vDepth);
  float alpha = texel.a * vAlpha;
  frag = vec4(color * alpha, alpha);
}
`;

export const SKY_VERT = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
void main() {
  gl_Position = vec4(aCorner * 2.0 - 1.0, 1.0, 1.0);
}
`;

export const STRUCTURE_VERT = /* glsl */ `#version 300 es
precision highp float;
${CAMERA}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aMaterial;
out vec2 vWorld;
out float vDepth;
flat out vec3 vNormal;
flat out vec4 vMaterial;
void main() {
  vec3 w = warp(aPos.xy, aPos.z);
  vWorld = aPos.xy;
  vDepth = w.z;
  vNormal = normalize(vec3(aNormal.x / uTilt.z, aNormal.y, aNormal.z / uTilt.z));
  vMaterial = aMaterial;
  gl_Position = toClip(w.xy, w.z);
}
`;

export const STRUCTURE_FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform vec4 uView;
uniform float uT;
uniform vec3 uSun;
${AIR}
in vec2 vWorld;
in float vDepth;
flat in vec3 vNormal;
flat in vec4 vMaterial;
out vec4 frag;
void main() {
  float storm = uBounds.z;
  float face = max(0.0, dot(vNormal, uSun));
  vec3 sky = vec3(0.44, 0.51, 0.60) * (0.82 + 0.18 * max(0.0, vNormal.y));
  vec3 sun = mix(vec3(0.81, 0.70, 0.56), vec3(0.22, 0.25, 0.30), storm);
  vec3 lit = vMaterial.rgb * (sky + sun * face);
  lit = mix(lit, vMaterial.rgb, vMaterial.a);
  frag = vec4(air(lit, vWorld, vDepth), 1.0);
}
`;
