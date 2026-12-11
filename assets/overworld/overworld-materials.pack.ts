import { color } from '@forgeax/engine/math';
import { definePack } from '@forgeax/engine/pack/source';
import { Materials } from '@forgeax/engine/render';
import { ok, RenderQueue, type MaterialParameter } from '@forgeax/engine/types';
import { PACKAGE_IDS } from '../shared/asset-refs.ts';

function rgb(hex: number): readonly [number, number, number] {
  return color.linearRgb(hex);
}

function rgba(hex: number, alpha = 1): readonly [number, number, number, number] {
  const [r, g, b] = color.linearRgb(hex);
  return [r, g, b, alpha] as const;
}

const EMBER_VEIN_PARAMETERS: readonly MaterialParameter[] = [
  { name: 'rockColor', type: 'color' },
  { name: 'veinCore', type: 'color' },
  { name: 'veinRim', type: 'color' },
  { name: 'pulseSpeed', type: 'f32' },
  { name: 'veinScale', type: 'f32' },
  { name: 'veinWidth', type: 'f32' },
  { name: 'emissiveStrength', type: 'f32' },
  { name: 'metallicValue', type: 'f32' },
  { name: 'roughnessValue', type: 'f32' },
];

export default definePack({
  schemaVersion: '2.0.0',
  packageId: PACKAGE_IDS.overworldMaterials,
  name: 'CrownForge / Overworld Materials',
  build: () =>
    ok({
      /* ==================== Board & Astrolabe Frame ==================== */
      'material/board-mahogany': Materials.standard({
        baseColor: rgba(0x34160c),
        metallic: 0.05,
        roughness: 0.54,
      }),
      'material/board-brass': Materials.standard({
        baseColor: rgba(0xdba748),
        metallic: 0.9,
        roughness: 0.26,
      }),
      'material/board-slate': Materials.standard({
        baseColor: rgba(0x1b2333),
        metallic: 0.1,
        roughness: 0.74,
      }),
      'material/board-water': Materials.standard({
        baseColor: rgba(0x163d4f),
        metallic: 0.16,
        roughness: 0.18,
        emissive: rgb(0x0b3648),
        emissiveIntensity: 0.35,
      }),

      /* ==================== Custom Surface Shader: Pulsing Veins & Conduits ==================== */
      'material/lava-vein': Materials.standard({
        surfaceModule: 'crownforge::ember_vein_surface',
        parameters: EMBER_VEIN_PARAMETERS,
        values: {
          rockColor: rgba(0x2d2424),
          veinCore: rgba(0xffb838),
          veinRim: rgba(0xe84214),
          pulseSpeed: 1.4,
          veinScale: 1.35,
          veinWidth: 0.55,
          emissiveStrength: 1.5,
          metallicValue: 0.08,
          roughnessValue: 0.82,
        },
      }),
      'material/aember-conduit': Materials.standard({
        surfaceModule: 'crownforge::ember_vein_surface',
        parameters: EMBER_VEIN_PARAMETERS,
        values: {
          rockColor: rgba(0x3a2a14),
          veinCore: rgba(0xffe066),
          veinRim: rgba(0xf08c18),
          pulseSpeed: 2.1,
          veinScale: 1.9,
          veinWidth: 1.15,
          emissiveStrength: 3.1,
          metallicValue: 0.55,
          roughnessValue: 0.34,
        },
      }),
      'material/dis-rift-vein': Materials.standard({
        surfaceModule: 'crownforge::ember_vein_surface',
        parameters: EMBER_VEIN_PARAMETERS,
        values: {
          rockColor: rgba(0x1a1322),
          veinCore: rgba(0xff3e88),
          veinRim: rgba(0x9a104a),
          pulseSpeed: 1.65,
          veinScale: 1.45,
          veinWidth: 0.65,
          emissiveStrength: 1.55,
          metallicValue: 0.22,
          roughnessValue: 0.48,
        },
      }),

      /* ==================== Ch1: Untamed Basin ==================== */
      'material/untamed-grass': Materials.standard({
        baseColor: rgba(0x2f6f3e),
        metallic: 0.02,
        roughness: 0.84,
      }),
      'material/untamed-bark': Materials.standard({
        baseColor: rgba(0x4c301c),
        metallic: 0.02,
        roughness: 0.88,
      }),
      'material/untamed-canopy': Materials.standard({
        baseColor: rgba(0x1e5c34),
        metallic: 0.04,
        roughness: 0.72,
      }),
      'material/untamed-mushroom': Materials.standard({
        baseColor: rgba(0x32ebd0),
        metallic: 0.05,
        roughness: 0.32,
        emissive: rgb(0x26e8cc),
        emissiveIntensity: 1.4,
      }),
      'material/untamed-tent': Materials.standard({
        baseColor: rgba(0xdccdb4),
        metallic: 0.02,
        roughness: 0.76,
      }),
      'material/untamed-creek': Materials.standard({
        baseColor: rgba(0xf0a626),
        metallic: 0.14,
        roughness: 0.18,
        emissive: rgb(0xe89618),
        emissiveIntensity: 1.15,
      }),

      /* ==================== Ch2: Brobnar Crag ==================== */
      'material/brobnar-rock': Materials.standard({
        baseColor: rgba(0x423532),
        metallic: 0.08,
        roughness: 0.86,
      }),
      'material/brobnar-snow': Materials.standard({
        baseColor: rgba(0xeaf0f7),
        metallic: 0.02,
        roughness: 0.62,
      }),
      'material/brobnar-iron': Materials.standard({
        baseColor: rgba(0x464b54),
        metallic: 0.84,
        roughness: 0.38,
      }),

      /* ==================== Ch3: Shadows Port ==================== */
      'material/shadows-slate': Materials.standard({
        baseColor: rgba(0x2a2d3d),
        metallic: 0.14,
        roughness: 0.72,
      }),
      'material/shadows-wood': Materials.standard({
        baseColor: rgba(0x422f26),
        metallic: 0.04,
        roughness: 0.82,
      }),
      'material/shadows-lantern': Materials.standard({
        baseColor: rgba(0xb45eff),
        metallic: 0.1,
        roughness: 0.2,
        emissive: rgb(0xa848ff),
        emissiveIntensity: 2.8,
      }),

      /* ==================== Ch4: Logos Metropolis ==================== */
      'material/logos-stone': Materials.standard({
        baseColor: rgba(0x5d6a7e),
        metallic: 0.18,
        roughness: 0.52,
      }),
      'material/logos-copper': Materials.standard({
        baseColor: rgba(0x3a8f87),
        metallic: 0.72,
        roughness: 0.32,
      }),
      'material/logos-brass': Materials.standard({
        baseColor: rgba(0xe8bc5a),
        metallic: 0.92,
        roughness: 0.22,
      }),
      'material/logos-glow': Materials.standard({
        baseColor: rgba(0x52dcff),
        metallic: 0.1,
        roughness: 0.2,
        emissive: rgb(0x40d4ff),
        emissiveIntensity: 2.4,
      }),

      /* ==================== Ch5: Mars Biodomes ==================== */
      'material/mars-sand': Materials.standard({
        baseColor: rgba(0xa6492e),
        metallic: 0.04,
        roughness: 0.85,
      }),
      'material/mars-glass': Materials.surface({
        shadingModel: 'thin-translucent',
        transmittanceColor: rgb(0xd94555),
        baseColor: rgba(0xf08c96),
        surfaceCoverage: 0.56,
        coatingOpacity: 0.14,
        roughness: 0.08,
        ior: 1.48,
        renderState: { cullMode: 'none' },
      }),
      'material/mars-saucer': Materials.standard({
        baseColor: rgba(0xb4c0cc),
        metallic: 0.92,
        roughness: 0.2,
      }),
      'material/mars-beam': Materials.unlit([0.14, 1.35, 0.52, 0.34], {
        blendMode: 'additive',
        renderState: { cullMode: 'none', depthWriteEnabled: false },
      }),

      /* ==================== Ch6: Dis Abyssal Rift ==================== */
      'material/dis-obsidian': Materials.standard({
        baseColor: rgba(0x1b1526),
        metallic: 0.28,
        roughness: 0.24,
      }),
      'material/dis-iron': Materials.standard({
        baseColor: rgba(0x4d2c37),
        metallic: 0.82,
        roughness: 0.4,
      }),
      'material/dis-furnace': Materials.standard({
        baseColor: rgba(0xff3878),
        metallic: 0.1,
        roughness: 0.18,
        emissive: rgb(0xff246c),
        emissiveIntensity: 2.9,
      }),

      /* ==================== Ch7: Sanctum Floating Islands ==================== */
      'material/sanctum-marble': Materials.standard({
        baseColor: rgba(0xf2eee6),
        metallic: 0.04,
        roughness: 0.34,
      }),
      'material/sanctum-gold': Materials.standard({
        baseColor: rgba(0xf4c752),
        metallic: 0.94,
        roughness: 0.18,
        emissive: rgb(0xdca028),
        emissiveIntensity: 0.28,
      }),
      'material/sanctum-crystal': Materials.standard({
        baseColor: rgba(0x88ecff),
        metallic: 0.18,
        roughness: 0.14,
        emissive: rgb(0x66e0ff),
        emissiveIntensity: 2.3,
      }),
      'material/sanctum-bridge': Materials.standard({
        baseColor: rgba(0xffdf80, 0.82),
        metallic: 0.4,
        roughness: 0.16,
        emissive: rgb(0xffca48),
        emissiveIntensity: 1.4,
        renderState: {
          cullMode: 'none',
          depthWriteEnabled: false,
          blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          },
        },
        queue: RenderQueue.Transparent,
      }),

      /* ==================== Ch8: Central Crucible Forgespire ==================== */
      'material/spire-stone': Materials.standard({
        baseColor: rgba(0x32292d),
        metallic: 0.32,
        roughness: 0.46,
      }),
      'material/spire-gold': Materials.standard({
        baseColor: rgba(0xf6c44a),
        metallic: 0.95,
        roughness: 0.16,
        emissive: rgb(0xe09822),
        emissiveIntensity: 0.35,
      }),
      'material/spire-crown-glow': Materials.standard({
        baseColor: rgba(0xffdc66),
        metallic: 0.88,
        roughness: 0.14,
        emissive: rgb(0xffc038),
        emissiveIntensity: 2.6,
      }),

      /* ==================== 4 Stage-Pin State Materials ==================== */
      'material/pin-locked': Materials.standard({
        baseColor: rgba(0x353944),
        metallic: 0.68,
        roughness: 0.64,
      }),
      'material/pin-available': Materials.standard({
        baseColor: rgba(0xf5be44),
        metallic: 0.88,
        roughness: 0.22,
        emissive: rgb(0xffae26),
        emissiveIntensity: 1.45,
      }),
      'material/pin-cleared': Materials.standard({
        baseColor: rgba(0x38c8f4),
        metallic: 0.58,
        roughness: 0.24,
        emissive: rgb(0x28b6f0),
        emissiveIntensity: 1.15,
      }),
      'material/pin-mastered': Materials.standard({
        baseColor: rgba(0xffe26a),
        metallic: 0.96,
        roughness: 0.14,
        emissive: rgb(0xffcf3c),
        emissiveIntensity: 2.15,
      }),

      /* ==================== Stage Roads & Ambient Particles ==================== */
      'material/road-trail': Materials.standard({
        baseColor: rgba(0x9a845c),
        metallic: 0.22,
        roughness: 0.62,
        emissive: rgb(0x886220),
        emissiveIntensity: 0.28,
      }),
      'material/particle-ember': Materials.unlit([1, 1, 1, 1], {
        blendMode: 'additive',
        renderState: { cullMode: 'none', depthWriteEnabled: false },
      }),
    }),
});
