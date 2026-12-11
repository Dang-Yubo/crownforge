#define_import_path crownforge::ember_vein_surface

#import forgeax_material::parameters::{material}
#import forgeax_material::surface_v1::{SurfaceData, SurfaceInput}

fn hash31(p : vec3<f32>) -> f32 {
  var q = fract(p * 0.1031);
  q = q + dot(q, q.yzx + vec3<f32>(33.33));
  return fract((q.x + q.y) * q.z);
}

fn valueNoise(p : vec3<f32>) -> f32 {
  let cell = floor(p);
  let local = fract(p);
  let blend = local * local * (vec3<f32>(3.0) - 2.0 * local);
  let x00 = mix(hash31(cell), hash31(cell + vec3<f32>(1.0, 0.0, 0.0)), blend.x);
  let x10 = mix(hash31(cell + vec3<f32>(0.0, 1.0, 0.0)), hash31(cell + vec3<f32>(1.0, 1.0, 0.0)), blend.x);
  let x01 = mix(hash31(cell + vec3<f32>(0.0, 0.0, 1.0)), hash31(cell + vec3<f32>(1.0, 0.0, 1.0)), blend.x);
  let x11 = mix(hash31(cell + vec3<f32>(0.0, 1.0, 1.0)), hash31(cell + vec3<f32>(1.0, 1.0, 1.0)), blend.x);
  return mix(mix(x00, x10, blend.y), mix(x01, x11, blend.y), blend.z);
}

fn fbm3(p : vec3<f32>) -> f32 {
  var pos = p;
  var amp = 0.54;
  var total = 0.0;
  for (var i = 0u; i < 3u; i = i + 1u) {
    total = total + valueNoise(pos) * amp;
    pos = pos * 2.07 + vec3<f32>(11.3, 5.9, 17.1);
    amp = amp * 0.48;
  }
  return total;
}

fn evaluate_surface(input : SurfaceInput) -> SurfaceData {
  let ws = input.positionWS;
  let t = input.frameTime * material.pulseSpeed;
  let p = ws * material.veinScale;

  // Domain-warped ridge field yields crisp molten lava fissures & arcane conduit veins.
  let warp = fbm3(p * 0.72 + vec3<f32>(3.1, 7.4, 2.3));
  let ridgeField = fbm3(p * 1.45 + vec3<f32>(warp * 2.1, -t * 0.14, warp * 1.8));
  let distToCrack = abs(ridgeField - 0.52);

  let coreMask = 1.0 - smoothstep(0.015, 0.075 + material.veinWidth * 0.04, distToCrack);
  let rimMask = 1.0 - smoothstep(0.05, 0.18 + material.veinWidth * 0.08, distToCrack);

  // Traveling inward pulse toward the Central Forgespire (0, 0) plus organic ember breath.
  let radial = length(ws.xz);
  let travelWave = 0.72 + 0.28 * sin(radial * 1.85 + t * 2.2 - warp * 3.5);
  let breath = 0.82 + 0.18 * sin(t * 1.35 + ws.x * 0.9 - ws.z * 0.7);
  let pulse = travelWave * breath;

  // Subtle surface grain on the dark rock / bronze housing.
  let grain = valueNoise(p * 4.5 + vec3<f32>(9.2, 1.7, 4.6));
  let crust = material.rockColor.rgb * mix(0.76, 1.14, grain);
  let heatedCrust = mix(crust, material.veinRim.rgb * 0.55, rimMask * 0.6);
  let albedo = mix(heatedCrust, material.veinCore.rgb, coreMask * 0.45);

  let glowColor = mix(material.veinRim.rgb, material.veinCore.rgb, coreMask);
  let emissiveMask = max(coreMask * 1.0, rimMask * 0.36);
  let emissive = glowColor * (emissiveMask * material.emissiveStrength * pulse);

  let metallic = mix(material.metallicValue, 0.05, coreMask);
  let roughness = mix(material.roughnessValue, 0.22, coreMask);
  let reactive = clamp(emissiveMask * 0.7, 0.0, 1.0);

  return SurfaceData(
    albedo,
    input.vertexNormalWS,
    metallic,
    roughness,
    emissive,
    1.0,
    1.0,
    0.0,
    reactive,
  );
}
