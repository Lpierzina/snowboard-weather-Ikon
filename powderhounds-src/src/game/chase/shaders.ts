// GLSL for the follow camera. Every vector is (east, south, up), in world units; positions reach the vertex
// shaders relative to `uOrigin`, a whole-numbered point near Moxie, so 32-bit floats keep sub-unit precision
// anywhere on the mountain.

const CAMERA = /* glsl */ `
uniform mat4 uMatrix;
uniform vec3 uOrigin;
uniform vec3 uEye;
`;

const AIR = /* glsl */ `
uniform vec4 uFog;
uniform float uStorm;
uniform vec3 uGrade;     // the time of day over every lit colour
uniform vec3 uSunTint;   // and over the sun's light and the sky's fill on the snow
uniform vec3 uFillTint;
uniform vec4 uLamp;       // a lamp in the dark: where its pool is on the screen (pixels), how wide (pixels), how bright
uniform vec2 uLampReach;  // how far from the eye it lights anything, and how dark the night is
uniform vec4 uBeacon;     // a flashing amber light on the ground: where it is on the screen (pixels), how wide, how bright now
/** How much of the flashing light falls on this pixel: brightest over the lamps, and a wide faint wash round them. */
float beacon() {
  if (uBeacon.w <= 0.0) return 0.0;
  vec2 q = (gl_FragCoord.xy - uBeacon.xy) / uBeacon.z;
  q.y *= 1.5;
  float d = dot(q, q);
  return uBeacon.w * (exp(-d * 2.6) + 0.22 * exp(-d * 0.45));
}
const vec3 AMBER = vec3(1.0, 0.56, 0.10);
/** How much of the lamp falls on this pixel, dist from the eye. */
float lamp(float dist) {
  if (uLamp.w <= 0.0) return 0.0;
  vec2 q = (gl_FragCoord.xy - uLamp.xy) / uLamp.z;
  q.y *= 1.25;
  return uLamp.w * exp(-dot(q, q)) * (1.0 - smoothstep(uLampReach.x * 0.3, uLampReach.x, dist));
}
vec3 air(vec3 color, float dist) {
  float f = 1.0 - exp(-pow(dist * uFog.a, 1.35));
  float l = lamp(dist);
  // What the lamp falls on is its own colour again, warm; and the snow in the air between shows in the beam.
  float b = beacon();
  // The night's own light has already left the snow dark and blue, so the amber is laid on by how pale the thing is
  // and not through its blue: snow glows orange, a dark trunk barely. And what the lamps add is eased off at the
  // top, so a white heap of snow in the torch and the flashers is bright and still has a colour.
  vec3 added = color * vec3(1.0, 0.95, 0.82) * l + AMBER * b * 0.95 * (0.22 + max(color.r, max(color.g, color.b)));
  added /= 1.0 + max(added - 0.6, 0.0) * 0.8;
  vec3 lit = color * uGrade + added;
  // The falling snow between is lit by both: white in the beam, amber over the flashers.
  vec3 fog = uFog.rgb + vec3(0.34, 0.33, 0.30) * l * 0.5 + AMBER * b * 0.5;
  return mix(lit, fog, clamp(f, 0.0, 1.0));
}
float grain(vec2 p) {
  return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715))));
}
`;

const GROUND_OUT = /* glsl */ `
out vec3 vWorld;
out vec3 vNormal;
out float vDist;
`;

/** The mountain from the shared height grid: every vertex is a height the rules' own height function gave. */
export const GRID_VERT = /* glsl */ `#version 300 es
precision highp float;
${CAMERA}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
${GROUND_OUT}
void main() {
  vWorld = aPos;
  vNormal = vec3(aNormal.x, aNormal.z, aNormal.y);
  vec3 rel = aPos - uOrigin;
  vDist = distance(rel, uEye);
  gl_Position = uMatrix * vec4(rel, 1.0);
}
`;

/** The ground round Moxie, from a lattice of heights sampled straight from the rules as she moves. */
export const PATCH_VERT = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2D;
${CAMERA}
layout(location = 0) in vec2 aCell;
uniform sampler2D uHeights;
uniform vec4 uLattice; // first column, first row, spacing, texture side
${GROUND_OUT}
float heightAt(vec2 cell) {
  vec2 wrapped = mod(cell, uLattice.w);
  return texelFetch(uHeights, ivec2(wrapped), 0).r;
}
void main() {
  vec2 cell = uLattice.xy + aCell;
  float d = uLattice.z;
  float h = heightAt(cell);
  float east = heightAt(cell + vec2(1.0, 0.0)) - heightAt(cell - vec2(1.0, 0.0));
  float south = heightAt(cell + vec2(0.0, 1.0)) - heightAt(cell - vec2(0.0, 1.0));
  vWorld = vec3(cell * d, h);
  vNormal = normalize(vec3(-east, -south, 2.0 * d));
  vec3 rel = vWorld - uOrigin;
  vDist = distance(rel, uEye);
  gl_Position = uMatrix * vec4(rel, 1.0);
}
`;

export const GROUND_FRAG = /* glsl */ `#version 300 es
precision highp float;
${AIR}
uniform sampler2D uDecal;
uniform sampler2D uShade;
uniform sampler2D uNoise;
uniform sampler2D uOverlay;
uniform vec4 uDrape;      // x, y, 1/w, 1/h of the painted runs and roads
uniform vec4 uShadeRect;  // x, y, 1/w, 1/h of the occlusion, sunlight and rock picture
uniform vec4 uOverlayRect; // x, y, 1/span, strength
uniform vec3 uSun;
uniform vec4 uHole;       // centre x, y, half side, on: ground a finer level draws instead
uniform vec4 uDog;        // x, y, heading, shadow strength
uniform vec4 uScent;      // x, y, strength, time
uniform vec4 uDig;        // x, y, progress, heading
uniform vec4 uSled[7];     // where each machine's shadow falls (three snowmobiles, the snowcat, two rescue sleds, the helicopter): x, y, strength
uniform vec4 uSledAxis[7]; // its length and its width as map directions, each over its half extent
in vec3 vWorld;
in vec3 vNormal;
in float vDist;
out vec4 frag;
void main() {
  vec2 p = vWorld.xy;
  if (uHole.w > 0.5 && max(abs(p.x - uHole.x), abs(p.y - uHole.y)) < uHole.z) discard;
  vec3 n = normalize(vNormal);
  float slope = 1.0 - n.z;
  vec4 shade = texture(uShade, (p - uShadeRect.xy) * uShadeRect.zw);
  float close = 1.0 - smoothstep(60.0, 420.0, vDist);

  vec2 wind = vec2(dot(p, vec2(0.82, 0.57)), dot(p, vec2(-0.57, 0.82)));
  vec4 macro = texture(uNoise, wind / vec2(1470.0, 960.0) + 0.19);
  vec4 drift = texture(uNoise, wind / vec2(525.0, 146.0) + macro.r * 0.29);
  vec4 powder = texture(uNoise, p / 226.0 + vec2(0.67, -0.22));
  vec4 fine = texture(uNoise, wind / vec2(61.0, 23.0) + 0.41);
  vec4 crystal = texture(uNoise, p / 11.0);
  vec2 face = vec2(p.x * 0.86 + p.y * 0.51, vWorld.z + p.x * 0.28 - p.y * 0.17);
  vec4 slab = texture(uNoise, face / vec2(448.0, 310.0) + macro.r * 0.28);
  vec4 lamina = texture(uNoise, (face + vec2(68.0, 103.0) * slab.r) / vec2(980.0, 123.0) + 0.52);
  vec4 crack = texture(uNoise, face / vec2(41.0, 67.0) + 0.13);

  float lip = (lamina.r - 0.5) * 0.18 + (slab.r - 0.5) * 0.21;
  float hold = mix(0.60, 0.20, shade.b);
  float rock = smoothstep(hold - 0.045, hold + 0.16, slope + lip);
  float ledge = (1.0 - smoothstep(0.19, 0.63, slope + lip)) * (0.32 + lamina.r * 0.56);

  vec2 uv = (p - uDrape.xy) * uDrape.zw;
  float onMap = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  vec4 decal = texture(uDecal, uv) * onMap;
  rock *= 1.0 - decal.a * 0.93;

  float alpine = smoothstep(860.0, 1820.0, vWorld.z);
  float packed = smoothstep(0.25, 0.85, alpine * 0.66 + slope * 0.61 + macro.r * 0.30);
  vec2 snowNormal = (drift.gb - 0.5) * mix(0.05, 0.13, packed) + (powder.gb - 0.5) * 0.07
    + ((fine.gb - 0.5) * 0.16 + (crystal.gb - 0.5) * 0.07) * close;
  vec2 rockNormal = (slab.gb - 0.5) * 0.76 + (lamina.gb - 0.5) * 0.31 + (crack.gb - 0.5) * 0.4 * close;
  vec2 bump = mix(snowNormal * (1.0 - decal.a * 0.7), rockNormal, rock);
  vec3 nd = normalize(n + vec3(bump, 0.0));

  vec3 loose = vec3(0.90, 0.943, 0.979) + (powder.r - 0.5) * 0.047;
  vec3 hard = vec3(0.962, 0.970, 0.978) + (drift.r - 0.5) * 0.076;
  vec3 snow = mix(loose, hard, packed) + (fine.r - 0.5) * 0.035 * close;
  snow = snow * (1.0 - decal.a) + decal.rgb;
  vec3 granite = mix(vec3(0.23, 0.245, 0.275), vec3(0.56, 0.48, 0.40),
    clamp(0.55 * slab.r + 0.54 * lamina.r + 0.16 * macro.r - 0.05, 0.0, 1.0));
  granite *= 1.0 - max(0.0, crack.r - 0.55) * 0.9 * close;
  granite = mix(granite, vec3(0.89, 0.93, 0.99), ledge);
  vec3 albedo = mix(snow, granite, rock);

  // What the scene has drawn on the snow here: debris, the search area, the route, tracks, the dig.
  vec2 ov = (p - uOverlayRect.xy) * uOverlayRect.z;
  vec2 edge = min(ov, 1.0 - ov);
  float within = smoothstep(0.0, 0.04, min(edge.x, edge.y)) * uOverlayRect.w;
  vec4 drawn = texture(uOverlay, ov) * within;
  albedo = albedo * (1.0 - drawn.a) + drawn.rgb;

  // Pawed-out snow under her forefeet, and the scent she has, warm on the snow at her nose.
  vec2 dug = p - uDig.xy;
  float pit = (1.0 - smoothstep(0.35, 1.0, length(dug) / (5.0 + 9.0 * uDig.z))) * step(0.001, uDig.z);
  albedo = mix(albedo, vec3(0.62, 0.70, 0.80), pit * (0.35 + 0.4 * uDig.z));
  float reach = length(p - uScent.xy);
  float pulse = 0.5 + 0.5 * sin(uScent.w * 3.6 - reach * 0.22);
  float scent = uScent.z * (1.0 - smoothstep(6.0, 34.0 + 30.0 * uScent.z, reach)) * (0.45 + 0.55 * pulse);
  albedo = mix(albedo, vec3(1.0, 0.70, 0.26), scent * 0.42);

  float facing = dot(nd, uSun);
  float direct = mix(clamp(facing * 1.08 + 0.09, 0.0, 1.0), clamp(facing * 1.16, 0.0, 1.0), rock);
  // Her own shadow: a soft pool on the snow, thrown a little away from the sun.
  vec2 off = p - uDog.xy + uSun.xy * 5.0;
  float c = cos(uDog.z);
  float s = sin(uDog.z);
  vec2 local = vec2(off.x * c + off.y * s, -off.x * s + off.y * c) / vec2(25.0, 10.5);
  float pool = (1.0 - smoothstep(0.35, 1.0, length(local))) * uDog.w;
  // A snowmobile's: squarer than hers, and nearly as dark as the machine under its tunnel.
  for (int i = 0; i < 7; i++) {
    vec2 from = p - uSled[i].xy;
    vec2 q = vec2(dot(from, uSledAxis[i].xy), dot(from, uSledAxis[i].zw));
    q *= q;
    pool = max(pool, (1.0 - smoothstep(0.16, 1.0, dot(q, q))) * uSled[i].z);
  }
  float open = shade.g * (1.0 - pool * mix(0.72, 0.3, uStorm));
  vec3 sunlight = mix(vec3(0.85, 0.75, 0.62), vec3(0.19, 0.22, 0.27), uStorm) * uSunTint;
  vec3 skyFill = mix(vec3(0.395, 0.49, 0.64), vec3(0.46, 0.51, 0.59), uStorm) * uFillTint;
  vec3 bounce = vec3(0.075, 0.080, 0.081) * clamp(0.7 - facing, 0.0, 1.0);
  vec3 light = (skyFill * (0.72 + 0.28 * nd.z) + bounce) * mix(0.62, 1.0, shade.r) * (1.0 - pool * 0.22) + sunlight * direct * open;
  vec3 color = albedo * light;
  float glint = pow(max(0.0, facing), 18.0) * packed * 0.10 + step(0.93, crystal.r) * close * max(0.0, facing) * 0.22;
  color += vec3(1.0, 0.95, 0.86) * glint * open * (1.0 - uStorm) * (1.0 - rock) * (1.0 - decal.a);
  color += vec3(1.0, 0.62, 0.2) * scent * 0.10;
  color /= 1.0 + max(vec3(0.0), color - 0.84) * 0.78;
  frag = vec4(air(color, vDist), 1.0);
}
`;

/** Buildings, the lift and boulders: the same solids the Dimensional Map stands on the mountain. */
export const SOLID_VERT = /* glsl */ `#version 300 es
precision highp float;
${CAMERA}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aMaterial;
out float vDist;
flat out vec3 vNormal;
flat out vec4 vMaterial;
void main() {
  vec3 rel = aPos - uOrigin;
  vDist = distance(rel, uEye);
  vNormal = vec3(aNormal.x, aNormal.z, aNormal.y);
  vMaterial = aMaterial;
  gl_Position = uMatrix * vec4(rel, 1.0);
}
`;

export const SOLID_FRAG = /* glsl */ `#version 300 es
precision highp float;
${AIR}
uniform vec3 uSun;
in float vDist;
flat in vec3 vNormal;
flat in vec4 vMaterial;
out vec4 frag;
void main() {
  float face = max(0.0, dot(vNormal, uSun));
  vec3 sky = vec3(0.44, 0.51, 0.60) * (0.82 + 0.18 * max(0.0, vNormal.z));
  vec3 sun = mix(vec3(0.81, 0.70, 0.56), vec3(0.22, 0.25, 0.30), uStorm);
  vec3 lit = vMaterial.rgb * (sky + sun * face);
  lit = mix(lit, vMaterial.rgb, vMaterial.a);
  vec3 seen = air(lit, vDist);
  // A lit window or a lamp is its own light: at night it shows for what it is, through whatever air is between.
  seen = max(seen, vMaterial.rgb * vMaterial.a * uLampReach.y * exp(-vDist * uFog.a * 0.6));
  frag = vec4(seen, 1.0);
}
`;

/** Moxie. Her mesh arrives relative to the snow under her. */
export const DOG_VERT = /* glsl */ `#version 300 es
precision highp float;
${CAMERA}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
uniform vec3 uBase;
out float vDist;
out vec3 vNormal;
out vec3 vColor;
out vec3 vLocal;
out vec3 vView;
void main() {
  vec3 rel = aPos + uBase - uOrigin;
  vDist = distance(rel, uEye);
  vNormal = aNormal;
  vColor = aColor;
  vLocal = aPos;
  vView = uEye - rel;
  gl_Position = uMatrix * vec4(rel, 1.0);
}
`;

export const DOG_FRAG = /* glsl */ `#version 300 es
precision highp float;
${AIR}
uniform vec3 uSun;
uniform float uSnowline;
uniform float uGrain;   // 1 her coat, 0 the smooth cloth of a rider
in float vDist;
in vec3 vNormal;
in vec3 vColor;
in vec3 vLocal;
in vec3 vView;
out vec4 frag;
void main() {
  // Diving, she is under the powder: whatever of her is below the snow is not seen.
  if (vLocal.z < uSnowline) discard;
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vView);
  float face = dot(n, uSun);
  // A coat, not a shell: the light wraps a little and the edge catches the sky.
  float wrapLight = clamp(face * 0.75 + 0.25, 0.0, 1.0);
  float rim = pow(1.0 - max(0.0, dot(n, v)), 2.5);
  float fur = mix(1.0, 0.94 + 0.12 * grain(floor(vLocal.xy * 3.1) + floor(vLocal.z * 3.1) * 7.0), uGrain);
  vec3 sky = mix(vec3(0.47, 0.55, 0.68), vec3(0.50, 0.54, 0.60), uStorm) * (0.74 + 0.26 * n.z);
  vec3 sun = mix(vec3(0.84, 0.74, 0.60), vec3(0.20, 0.23, 0.28), uStorm);
  // Snow-light from below keeps her belly out of black.
  vec3 bounce = vec3(0.20, 0.22, 0.25) * clamp(-n.z, 0.0, 1.0);
  vec3 lit = vColor * fur * (sky + bounce + sun * wrapLight) + vec3(0.55, 0.62, 0.72) * rim * 0.12;
  frag = vec4(air(lit, vDist), 1.0);
}
`;

/** A snowmobile and whoever is on it. The mesh arrives relative to the snow under the machine. */
export const SLED_VERT = /* glsl */ `#version 300 es
precision highp float;
${CAMERA}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aPaint;  // colour, and what it is made of: 0 matt to 1 polished, 2 a lamp
uniform vec3 uBase;
out float vDist;
out vec3 vNormal;
out vec4 vPaint;
out vec3 vLocal;
out vec3 vView;
void main() {
  vec3 rel = aPos + uBase - uOrigin;
  vDist = distance(rel, uEye);
  vNormal = aNormal;
  vPaint = aPaint;
  vLocal = aPos;
  vView = uEye - rel;
  gl_Position = uMatrix * vec4(rel, 1.0);
}
`;

export const SLED_FRAG = /* glsl */ `#version 300 es
precision highp float;
${AIR}
uniform vec3 uSun;
uniform vec3 uPack;   // snow packed onto the running gear: how much, the height it reaches, 1 for the glass pass
uniform vec3 uPlane;  // the snow round the machine: its rise east and south, and its height under the middle
in float vDist;
in vec3 vNormal;
in vec4 vPaint;
in vec3 vLocal;
in vec3 vView;
out vec4 frag;
void main() {
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vView);
  // Panels, skis and the flap are single sheets: whichever side is seen is the lit one.
  if (dot(n, v) < 0.0) n = -n;
  float lamp = step(1.5, vPaint.a);
  // Ice on the glass: matt, and lit partly by its own pale colour, the way rime catches the dash glow in the dark.
  float rime = step(1.2, vPaint.a) * (1.0 - lamp);
  float gloss = mix(clamp(vPaint.a, 0.0, 1.0), 0.12, rime);
  vec3 paint = vPaint.rgb;
  float over = vLocal.z - dot(uPlane.xy, vLocal.xy) - uPlane.z;
  // Clumps a hand across, soft at the edges: a checker of single cells reads as noise on a ski a few pixels wide.
  vec2 cell = vLocal.xy * 0.42 + vLocal.z * 0.29;
  vec2 into = fract(cell);
  into = into * into * (3.0 - 2.0 * into);
  cell = floor(cell);
  float clump = mix(mix(grain(cell), grain(cell + vec2(1.0, 0.0)), into.x), mix(grain(cell + vec2(0.0, 1.0)), grain(cell + vec2(1.0)), into.x), into.y);
  float packed = uPack.x * (1.0 - smoothstep(0.0, uPack.y, over)) * (0.6 + 0.4 * clump);
  packed = max(packed, uPack.x * 0.5 * smoothstep(0.55, 0.95, n.z) * (1.0 - smoothstep(uPack.y, uPack.y * 2.6, over)));
  packed *= 1.0 - lamp;
  paint = mix(paint, vec3(0.93, 0.955, 0.985), packed);
  gloss *= 1.0 - packed;
  float face = dot(n, uSun);
  float direct = clamp(face * 0.86 + 0.14, 0.0, 1.0);
  vec3 sky = mix(vec3(0.47, 0.55, 0.68), vec3(0.50, 0.54, 0.60), uStorm) * (0.72 + 0.28 * n.z);
  vec3 sun = mix(vec3(0.84, 0.74, 0.60), vec3(0.20, 0.23, 0.28), uStorm);
  vec3 bounce = vec3(0.22, 0.24, 0.27) * clamp(-n.z, 0.0, 1.0);
  float shine = pow(max(0.0, dot(n, normalize(uSun + v))), mix(10.0, 64.0, gloss)) * gloss * step(0.0, face) * (1.0 - 0.8 * uStorm);
  float rim = pow(1.0 - max(0.0, dot(n, v)), 3.0);
  vec3 lit = paint * (sky + bounce + sun * direct) + vec3(1.0, 0.95, 0.86) * shine * 0.6 + sky * rim * gloss * 0.22;
  lit = mix(lit, vPaint.rgb, lamp);
  // The glass gives back a little of the sky: brighter toward its top, and a soft streak slanting across each pane.
  float pane = uPack.z * (1.0 - rime) * (1.0 - lamp);
  float slant = fract((vLocal.x * 0.55 + vLocal.z * 0.9 + vLocal.y * 0.25) * 0.034);
  float streak = smoothstep(0.30, 0.44, slant) * (1.0 - smoothstep(0.44, 0.62, slant));
  float above = clamp((vLocal.z - 56.0) / 34.0, 0.0, 1.0);
  float glint = pane * (streak * 0.55 + above * 0.18) * (1.0 - 0.5 * uStorm);
  lit += sky * glint * 0.5;
  lit = mix(lit, lit * 0.55 + vPaint.rgb * 0.42, rime);
  float alpha = mix(1.0, mix(clamp(0.34 + rim * 0.4 + shine + glint * 0.25, 0.0, 0.92), 0.8, rime), uPack.z);
  frag = vec4(air(lit, vDist) * alpha, alpha);
}
`;

/** Trees: one upright cutout each, turned to the camera, thinned where it would stand between the lens and the dog. */
export const TREE_VERT = /* glsl */ `#version 300 es
precision highp float;
${CAMERA}
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec4 iPlace;  // x, y, ground height, scale
layout(location = 2) in vec4 iSize;   // width, height, ground contact, sway seed
layout(location = 3) in vec4 iUv;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uForward;
uniform vec4 uDogView;  // screen x, y in pixels, depth, on (2 when the camera looks through timber: Moxie's)
uniform vec3 uNear;     // where the camera's subject stands (east, south), and how far out trees are stood up solid
out vec2 vUv;
out float vDist;
out float vDepth;
out float vAhead;
out float vFar;
void main() {
  float down = 1.0 - aCorner.y;
  vec2 size = iSize.xy * iPlace.w;
  vec3 rel = iPlace.xyz - uOrigin;
  vec3 at = rel + uRight * (aCorner.x - 0.5) * size.x + uUp * (iSize.z - down) * size.y;
  vUv = mix(iUv.xy, iUv.zw, vec2(aCorner.x, down));
  vDist = distance(rel, uEye);
  vDepth = dot(rel - uEye, uForward);
  vAhead = min(uDogView.w, 1.0) * step(vDepth, uDogView.z - 9.0);
  // Near the subject the tree is a solid one (TREE3D below): the cutout hands over to it across a band.
  float out_ = distance(iPlace.xy, uNear.xy);
  vFar = smoothstep(uNear.z - 70.0, uNear.z, out_);
  gl_Position = out_ < uNear.z - 70.0 ? vec4(2.0, 2.0, 2.0, 1.0) : uMatrix * vec4(at, 1.0);
}
`;

export const TREE_FRAG = /* glsl */ `#version 300 es
precision highp float;
${AIR}
uniform sampler2D uSheet;
uniform vec4 uDogView;
uniform float uPixels;
in vec2 vUv;
in float vDist;
in float vDepth;
in float vAhead;
in float vFar;
out vec4 frag;
void main() {
  vec4 tex = texture(uSheet, vUv);
  if (tex.a < 0.5) discard;
  // Between the lens and Moxie a crown thins to a lattice, so she is never lost behind the timber she runs through.
  float away = distance(gl_FragCoord.xy, uDogView.xy) / uPixels;
  float keep = mix(1.0, 0.16 + 0.84 * smoothstep(0.09, 0.27, away), vAhead);
  keep *= smoothstep(14.0, 46.0, vDepth) * vFar;
  if (keep < 0.999 && grain(gl_FragCoord.xy) > keep) discard;
  vec3 light = mix(vec3(1.04, 1.0, 0.95), vec3(0.72, 0.75, 0.80), uStorm);
  frag = vec4(air(tex.rgb / max(tex.a, 0.001) * light, vDist), 1.0);
}
`;

/**
 * A tree near the camera's subject, stood up solid: a trunk and tiers of boughs (tree-mesh.ts), one mesh per kind,
 * placed once per tree with its own turn and shade. Lit as the dog and the riders are, from the same sun.
 */
export const TREE3D_VERT = /* glsl */ `#version 300 es
precision highp float;
${CAMERA}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in vec4 iPlace;  // x, y, ground height, scale
layout(location = 4) in vec3 iTurn;   // turn about the trunk, shade, and a giant's height over its girth (1 for any other)
uniform vec3 uForward;
uniform vec4 uDogView;
uniform vec3 uNear;
out float vDist;
out vec3 vNormal;
out vec3 vColor;
out vec3 vView;
out float vDepth;
out float vAhead;
out float vNearness;
out float vUpTree;
void main() {
  float c = cos(iTurn.x);
  float s = sin(iTurn.x);
  vec3 p = vec3(aPos.x * c - aPos.y * s, aPos.x * s + aPos.y * c, aPos.z * iTurn.z) * iPlace.w;
  vec3 root = iPlace.xyz - uOrigin;
  vec3 rel = root + p;
  vDist = distance(rel, uEye);
  vNormal = normalize(vec3(aNormal.x * c - aNormal.y * s, aNormal.x * s + aNormal.y * c, aNormal.z / iTurn.z));
  vColor = aColor * iTurn.y;
  vView = uEye - rel;
  // The whole tree thins together, by where its trunk stands. A tree she is standing under, its trunk level with her
  // or right behind her, is not ahead of her by that rule: of that one, whatever is on the lens's side of her thins.
  // Her camera looks through standing timber (see the rig), so the tree at her back is between the lens and her.
  vDepth = dot(root - uEye, uForward);
  float own = dot(rel - uEye, uForward);
  float under = step(1.5, uDogView.w) * (1.0 - smoothstep(uDogView.z - 10.0, uDogView.z - 2.0, own));
  vAhead = min(uDogView.w, 1.0) * max(step(vDepth, uDogView.z - 9.0), under);
  vNearness = 1.0 - smoothstep(uNear.z - 70.0, uNear.z, distance(iPlace.xy, uNear.xy));
  vUpTree = aPos.z;
  gl_Position = uMatrix * vec4(rel, 1.0);
}
`;
export const TREE3D_FRAG = /* glsl */ `#version 300 es
precision highp float;
${AIR}
uniform vec3 uSun;
uniform vec4 uDogView;
uniform float uPixels;
in float vDist;
in vec3 vNormal;
in vec3 vColor;
in vec3 vView;
in float vDepth;
in float vAhead;
in float vNearness;
in float vUpTree;
out vec4 frag;
void main() {
  // Between the lens and Moxie a crown thins to a lattice, as the cutouts do, and right at the lens it is gone.
  float away = distance(gl_FragCoord.xy, uDogView.xy) / uPixels;
  float keep = mix(1.0, 0.16 + 0.84 * smoothstep(0.09, 0.27, away), vAhead);
  keep *= smoothstep(10.0, 40.0, vDepth) * vNearness;
  if (keep < 0.999 && grain(gl_FragCoord.xy) > keep) discard;
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vView);
  vec3 color = vColor;
  // Seen from underneath, a bough is its own dark side: no snow, and lit by the snow below.
  if (dot(n, v) < 0.0) {
    n = -n;
    color = mix(color, vec3(0.07, 0.12, 0.10), 0.82);
  }
  float face = dot(n, uSun);
  float wrapLight = clamp(face * 0.6 + 0.4, 0.0, 1.0);
  // Deep in among the boughs less of the sky gets in: darker low in the crown.
  float open = 0.84 + 0.16 * smoothstep(0.0, 26.0, vUpTree);
  // The far trees are painted cutouts in their own even light, and a tree keeps its look as it comes near: the sun
  // shapes it, from a shaded side that is still green to a lit side a little brighter than the paint.
  float shade = mix(0.66, 1.1, wrapLight) * (0.9 + 0.1 * n.z) * open;
  vec3 light = mix(vec3(1.04, 1.0, 0.95), vec3(0.72, 0.75, 0.80), uStorm);
  frag = vec4(air(color * shade * light, vDist), 1.0);
}
`;

/** Everything the scene itself draws as a sprite: riders, guests, vehicles, posts, flags, thrown snow, prints. */
export const SPRITE_VERT = /* glsl */ `#version 300 es
precision highp float;
${CAMERA}
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUv;
layout(location = 2) in vec4 aColor;
uniform vec3 uForward;
out vec2 vUv;
out vec4 vColor;
out float vDist;
out float vDepth;
void main() {
  vUv = aUv;
  vColor = aColor;
  vDist = distance(aPos, uEye);
  vDepth = dot(aPos - uEye, uForward);
  gl_Position = uMatrix * vec4(aPos, 1.0);
}
`;

export const SPRITE_FRAG = /* glsl */ `#version 300 es
precision highp float;
${AIR}
uniform sampler2D uTexture;
uniform float uLit;
in vec2 vUv;
in vec4 vColor;
in float vDist;
in float vDepth;
out vec4 frag;
void main() {
  vec4 tex = texture(uTexture, vUv) * vColor;
  if (tex.a < 0.004) discard;
  vec3 light = mix(vec3(1.0), mix(vec3(1.0), vec3(0.76, 0.79, 0.84), uStorm), uLit);
  float f = (1.0 - exp(-pow(vDist * uFog.a, 1.35))) * uLit;
  // By day a painted figure is its own colours; at night it takes the dark and the lamp as everything else does.
  vec3 night = mix(vec3(1.0), uGrade + vec3(1.0, 0.95, 0.82) * lamp(vDist), uLampReach.y) + AMBER * beacon();
  frag = vec4(mix(tex.rgb * light * night, uFog.rgb * tex.a, clamp(f, 0.0, 1.0)), tex.a);
}
`;

/** Falling snow: flakes that keep their place in the air as the camera moves through them. */
export const SNOW_VERT = /* glsl */ `#version 300 es
precision highp float;
${CAMERA}
layout(location = 0) in vec4 aSeed;
uniform vec3 uBox;
uniform vec3 uDrift;
uniform vec3 uCentre;
uniform vec3 uForward;
uniform float uPoint;
out float vAlpha;
void main() {
  vec3 world = aSeed.xyz * uBox + uDrift * (0.7 + 0.6 * aSeed.w);
  vec3 rel = mod(world - uCentre + uBox * 0.5, uBox) - uBox * 0.5 + uCentre - uOrigin;
  float depth = dot(rel - uEye, uForward);
  gl_Position = uMatrix * vec4(rel, 1.0);
  float size = (0.9 + 1.5 * aSeed.w) * uPoint / max(depth, 1.0);
  gl_PointSize = clamp(size, 1.0, 26.0);
  vec3 edge = 1.0 - smoothstep(0.38, 0.5, abs(mod(world - uCentre + uBox * 0.5, uBox) / uBox - 0.5));
  vAlpha = smoothstep(8.0, 40.0, depth) * edge.x * edge.y * edge.z * min(1.0, size);
}
`;

export const SNOW_FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform float uStrength;
in float vAlpha;
out vec4 frag;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float a = (1.0 - smoothstep(0.12, 0.5, length(d))) * vAlpha * uStrength;
  frag = vec4(vec3(0.97, 0.98, 1.0) * a, a);
}
`;

export const SKY_VERT = /* glsl */ `#version 300 es
precision highp float;
out vec2 vNdc;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)) * 2.0 - 1.0;
  vNdc = p;
  gl_Position = vec4(p, 1.0, 1.0);
}
`;

export const SKY_FRAG = /* glsl */ `#version 300 es
precision highp float;
uniform vec4 uFog;
uniform float uStorm;
uniform float uDawn;
uniform float uNoon;
uniform float uNight;
uniform vec3 uRight;
uniform vec3 uUp;
uniform vec3 uForward;
uniform vec4 uLens;   // 1/sx, 1/sy, principal point x, y
uniform vec3 uSun;
uniform vec4 uCloud;  // cover, drift x, drift y, time
uniform sampler2D uNoise;
in vec2 vNdc;
out vec4 frag;
void main() {
  vec3 dir = normalize(uForward + uRight * (vNdc.x - uLens.z) * uLens.x + uUp * (vNdc.y - uLens.w) * uLens.y);
  float up = dir.z;
  vec3 zenith = mix(vec3(0.27, 0.47, 0.78), vec3(0.50, 0.54, 0.60), uStorm);
  zenith = mix(zenith, vec3(0.31, 0.37, 0.59), uDawn);
  zenith = mix(zenith, vec3(0.13, 0.38, 0.84), uNoon);
  zenith = mix(zenith, vec3(0.015, 0.02, 0.045), uNight);
  vec3 color = mix(uFog.rgb, zenith, pow(clamp(up, 0.0, 1.0), 0.55));
  vec2 plane = dir.xy / max(up, 0.04);
  float bank = texture(uNoise, plane * 0.035 + uCloud.yz).r * 0.62 + texture(uNoise, plane * 0.11 - uCloud.yz * 1.7).r * 0.38;
  float cloud = smoothstep(0.78 - uCloud.x * 0.62, 0.98 - uCloud.x * 0.5, bank) * smoothstep(0.0, 0.16, up);
  vec3 cloudColor = mix(vec3(0.97, 0.98, 1.0), vec3(0.62, 0.65, 0.70), uStorm);
  cloudColor = mix(cloudColor, vec3(1.0, 0.79, 0.71), uDawn);
  cloudColor = mix(cloudColor, vec3(0.07, 0.08, 0.12), uNight);
  color = mix(color, cloudColor, cloud * 0.85);
  float glow = pow(max(0.0, dot(dir, uSun)), 90.0) + 0.25 * pow(max(0.0, dot(dir, uSun)), 9.0);
  color += vec3(1.0, 0.93, 0.80) * glow * (1.0 - uStorm) * (1.0 - cloud * 0.8) * (0.55 + 0.25 * uNoon) * (1.0 - uNight);
  frag = vec4(color, 1.0);
}
`;
