// Surface composition shared by the terrain shader's four snow regimes and exposed stone.
// The material frequencies are in world metres. Ledge snow is controlled by the geometric
// normal; the filtered noise only breaks up its edge, so it cannot make snow stick to a cliff.
export const SURFACE = /* glsl */ `
uniform sampler2D uDecal;
uniform sampler2D uShadow;
uniform sampler2D uNoise;
uniform vec4 uDrape;
uniform vec3 uSun;
uniform vec2 uShadowDetail; // inside-resort filler fade, high-detail filler weight

vec3 alpineSurface(vec3 world, vec4 normal, vec4 shade, float depth) {
  vec2 p = world.xy;
  float storm = uBounds.z;
  vec3 n = normalize(normal.xyz);
  float slope = 1.0 - n.y;
  float named = shade.g;
  float forest = shade.b;
  float shelter = 1.0 - shade.r;

  // Two non-aligned scales avoid a lattice or repeated cross-hatching across the whole slope.
  vec2 wind = vec2(dot(p, vec2(0.82, 0.57)), dot(p, vec2(-0.57, 0.82)));
  vec4 macro = texture(uNoise, wind / vec2(1470.0, 960.0) + 0.19);
  vec4 drift = texture(uNoise, wind / vec2(525.0, 146.0) + macro.r * 0.29);
  vec4 powder = texture(uNoise, p / 226.0 + vec2(0.67, -0.22));

  // Height and world position are combined along an oblique bedding plane. Irregular large
  // planes give way to a fine split only in the exposed parts. The rocks are not striped by y.
  vec2 face = vec2(p.x * 0.86 + p.y * 0.51, world.z + p.x * 0.28 - p.y * 0.17);
  vec4 slab = texture(uNoise, face / vec2(448.0, 310.0) + macro.r * 0.28);
  vec4 lamina = texture(uNoise, (face + vec2(68.0, 103.0) * slab.r) / vec2(980.0, 123.0) + 0.52);
  vec4 joint = texture(uNoise, vec2(face.x - face.y * 0.62, face.y) / vec2(176.0, 520.0) - 0.37);
  float lip = (lamina.r - 0.5) * 0.18 + (slab.r - 0.5) * 0.21;
  float hold = mix(mix(0.87, 0.31, normal.w), 0.115, named);
  float rock = smoothstep(hold - 0.045, hold + 0.16, slope + lip);
  float fluting = max(0.0, joint.r - 0.55) * 2.2;
  float ledgeSnow = (1.0 - smoothstep(0.19, 0.63, slope + lip)) * (0.32 + lamina.r * 0.56);

  vec2 uv = (p - uDrape.xy) * uDrape.zw;
  float onMap = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  vec4 decal = texture(uDecal, uv) * onMap;
  vec3 shadows = texture(uShadow, uv).rgb;
  bool inside = all(greaterThan(p, vec2(0.0))) && all(lessThan(p, uBounds.xy));
  float filler = inside ? uShadowDetail.x : 1.0;
  float thrown = min(1.0, shadows.r + (shadows.g + shadows.b * uShadowDetail.y) * filler) * onMap;
  rock *= 1.0 - decal.a * 0.93;

  float alpine = smoothstep(860.0, 1820.0, world.z);
  float packed = smoothstep(0.25, 0.85, alpine * 0.66 + slope * 0.61 + macro.r * 0.30 - shelter - forest);
  float driftStrength = mix(0.028, 0.106, packed);
  vec2 snowNormal = (drift.gb - 0.5) * driftStrength + (powder.gb - 0.5) * (0.10 - packed * 0.055);
  vec2 rockNormal = (slab.gb - 0.5) * 0.76 + (lamina.gb - 0.5) * 0.31 + (joint.gb - 0.5) * 0.31;
  vec2 surfaceNormal = mix(snowNormal * (1.0 - decal.a), rockNormal, rock);
  vec3 nd = normalize(n + vec3(surfaceNormal.x, rock * surfaceNormal.y * 0.25, surfaceNormal.y));

  vec3 loose = vec3(0.90, 0.943, 0.979) + (powder.r - 0.5) * 0.047;
  vec3 hard = vec3(0.962, 0.970, 0.978) + (drift.r - 0.5) * 0.076;
  vec3 snow = mix(loose, hard, packed);
  snow *= 1.0 - max(named * 0.12, rock * 0.11) * shelter;
  snow = mix(snow, vec3(0.54, 0.64, 0.70), forest * (0.34 + 0.13 * macro.r));
  snow = mix(snow, vec3(0.87, 0.93, 0.97), forest * smoothstep(0.48, 0.86, thrown) * 0.53);
  snow = snow * (1.0 - decal.a) + decal.rgb;

  vec3 granite = mix(vec3(0.23, 0.245, 0.275), vec3(0.56, 0.48, 0.40),
    clamp(0.55 * slab.r + 0.54 * lamina.r + 0.16 * macro.r - 0.05, 0.0, 1.0));
  granite *= 1.0 - fluting * 0.42;
  granite = mix(granite, vec3(0.89, 0.93, 0.99), ledgeSnow);
  vec3 albedo = mix(snow, granite, rock);

  float facing = dot(nd, uSun);
  float direct = mix(clamp(facing * 1.08 + 0.09, 0.0, 1.0), clamp(facing * 1.16, 0.0, 1.0), rock);
  float open = shade.a * (1.0 - thrown * (1.0 - rock * 0.38) * mix(0.80, 0.33, storm));
  vec3 sunlight = mix(vec3(0.85, 0.75, 0.62), vec3(0.19, 0.22, 0.27), storm);
  vec3 skyFill = mix(vec3(0.395, 0.49, 0.64), vec3(0.46, 0.51, 0.59), storm);
  vec3 bounce = vec3(0.075, 0.080, 0.081) * clamp(0.7 - facing, 0.0, 1.0);
  vec3 light = (skyFill * (0.72 + 0.28 * nd.y) + bounce) * mix(0.62, 1.0, shade.r) + sunlight * direct * open;
  vec3 color = albedo * light;
  color += vec3(1.0, 0.95, 0.86) * pow(max(0.0, facing), 18.0) * packed * open * (1.0 - storm) * (1.0 - rock) * 0.10;
  // Roll off sunlit whites but keep small differences in powder visible.
  color /= 1.0 + max(vec3(0.0), color - 0.84) * 0.78;
  return air(color, p, depth);
}
`;
