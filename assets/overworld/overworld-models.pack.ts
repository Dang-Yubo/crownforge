import {
  copyMeshAttribute,
  createBoxGeometry,
  createConeGeometry,
  createCylinderGeometry,
  createIcosahedronGeometry,
  createMeshBuilder,
  createOctahedronGeometry,
  createProfileSweepGeometry,
  createRevolutionGeometry,
  createSphereGeometry,
  createTorusGeometry,
  type MeshBuilderSection,
  type Vec2Point,
} from '@forgeax/engine/geometry';
import { mat4, quat, vec3 } from '@forgeax/engine/math';
import { definePack } from '@forgeax/engine/pack/source';
import type { AssetGuid, MeshAsset, MeshMaterialSlot } from '@forgeax/engine/types';
import { ok } from '@forgeax/engine/types';
import { assetGuid, PACKAGE_IDS } from '../shared/asset-refs.ts';
import {
  AEMBER_CONDUIT_PATHS,
  DIORAMA_BOARD_RADIUS,
  DIORAMA_MAHOGANY_RADIUS,
  DIORAMA_SLATE_TOP_Y,
  SANCTUM_BRIDGE_PATH,
  STAGE_ROAD_PATHS,
  type Vec3Tuple,
} from './overworld-layout.ts';

function mat(key: string): AssetGuid {
  return assetGuid(PACKAGE_IDS.overworldMaterials, `material/${key}`);
}

function slot(slotName: string, materialKey: string): MeshMaterialSlot {
  return {
    slotName,
    sourceKey: `crownforge:overworld:${slotName}`,
    defaultMaterial: mat(materialKey),
  };
}

interface MeshPart {
  readonly mesh: MeshAsset;
  readonly slot: number;
  readonly pos?: Vec3Tuple;
  readonly rot?: Vec3Tuple; // Euler XYZ radians
  readonly scale?: Vec3Tuple;
}

/**
 * Composes multiple procedural MeshAsset primitives into one multi-material MeshAsset,
 * grouping parts by material slot so each distinct finish draws in a single submesh.
 */
function composeMesh(parts: readonly MeshPart[], materialSlots: readonly MeshMaterialSlot[]): MeshAsset {
  const bySlot = new Map<number, { pos: number[]; norm: number[]; uv: number[]; idx: number[] }>();
  for (let i = 0; i < materialSlots.length; i += 1) {
    bySlot.set(i, { pos: [], norm: [], uv: [], idx: [] });
  }

  const m = mat4.create();
  const q = quat.create();
  const pIn = vec3.create();
  const pOut = vec3.create();
  const nIn = vec3.create();
  const nOut = vec3.create();

  for (const part of parts) {
    const bucket = bySlot.get(part.slot);
    if (!bucket) throw new Error(`Invalid material slot ${part.slot}`);
    const srcPos = copyMeshAttribute(part.mesh, 'position');
    if (!srcPos) throw new Error('Source primitive missing position attribute');
    const srcNorm = copyMeshAttribute(part.mesh, 'normal');
    const srcUv = copyMeshAttribute(part.mesh, 'uv');

    const offset = part.pos ?? ([0, 0, 0] as const);
    const rot = part.rot ?? ([0, 0, 0] as const);
    const scale = part.scale ?? ([1, 1, 1] as const);
    quat.fromEuler(q, rot[0], rot[1], rot[2], 'YXZ');
    mat4.compose(m, offset, q, scale);

    const invSx = Math.abs(scale[0]) > 1e-6 ? 1 / scale[0] : 1;
    const invSy = Math.abs(scale[1]) > 1e-6 ? 1 / scale[1] : 1;
    const invSz = Math.abs(scale[2]) > 1e-6 ? 1 / scale[2] : 1;

    const baseVertex = bucket.pos.length / 3;
    const vertexCount = srcPos.length / 3;

    for (let v = 0; v < vertexCount; v += 1) {
      const i3 = v * 3;
      pIn[0] = srcPos[i3] ?? 0;
      pIn[1] = srcPos[i3 + 1] ?? 0;
      pIn[2] = srcPos[i3 + 2] ?? 0;
      mat4.transformPoint(pOut, m, pIn);
      bucket.pos.push(pOut[0]!, pOut[1]!, pOut[2]!);

      if (srcNorm) {
        nIn[0] = (srcNorm[i3] ?? 0) * invSx;
        nIn[1] = (srcNorm[i3 + 1] ?? 1) * invSy;
        nIn[2] = (srcNorm[i3 + 2] ?? 0) * invSz;
        quat.transformVec3(nOut, q, nIn);
        vec3.normalize(nOut, nOut);
        bucket.norm.push(nOut[0]!, nOut[1]!, nOut[2]!);
      } else {
        bucket.norm.push(0, 1, 0);
      }

      if (srcUv) {
        const i2 = v * 2;
        bucket.uv.push(srcUv[i2] ?? 0, srcUv[i2 + 1] ?? 0);
      } else {
        bucket.uv.push(0, 0);
      }
    }

    if (part.mesh.indices) {
      for (let k = 0; k < part.mesh.indices.length; k += 1) {
        bucket.idx.push(baseVertex + (part.mesh.indices[k] ?? 0));
      }
    } else {
      for (let v = 0; v < vertexCount; v += 1) {
        bucket.idx.push(baseVertex + v);
      }
    }
  }

  const sections: MeshBuilderSection[] = [];
  for (let s = 0; s < materialSlots.length; s += 1) {
    const bucket = bySlot.get(s)!;
    if (bucket.idx.length === 0) continue;
    sections.push({
      materialSlot: s,
      attributes: {
        position: new Float32Array(bucket.pos),
        normal: new Float32Array(bucket.norm),
        uv: new Float32Array(bucket.uv),
      },
      indices: new Uint32Array(bucket.idx),
    });
  }

  return createMeshBuilder({ sections, materialSlots }).build().unwrap();
}

function box(w: number, h: number, d: number): MeshAsset {
  return createBoxGeometry(w, h, d).unwrap();
}

function cyl(rt: number, rb: number, h: number, seg = 16): MeshAsset {
  return createCylinderGeometry(rt, rb, h, seg, 1, false).unwrap();
}

function cone(r: number, h: number, seg = 16, openEnded = false): MeshAsset {
  return createConeGeometry(r, h, seg, 1, openEnded).unwrap();
}

function sphere(r: number, wSeg = 16, hSeg = 12): MeshAsset {
  return createSphereGeometry(r, wSeg, hSeg).unwrap();
}

function torus(r: number, tube: number, rSeg = 12, tSeg = 36): MeshAsset {
  return createTorusGeometry(r, tube, rSeg, tSeg).unwrap();
}

function octa(r: number): MeshAsset {
  return createOctahedronGeometry(r, 0).unwrap();
}

function icosa(r: number, detail = 0): MeshAsset {
  return createIcosahedronGeometry(r, detail).unwrap();
}

function revolve(profile: readonly Vec2Point[], seg = 24): MeshAsset {
  return createRevolutionGeometry(profile, seg).unwrap();
}

function ribbonSweep(
  path: readonly Vec3Tuple[],
  halfW: number,
  halfH: number,
  capped = true,
): MeshAsset {
  const contour: Vec2Point[] = [
    { x: -halfW, y: -halfH },
    { x: halfW, y: -halfH },
    { x: halfW * 0.85, y: halfH },
    { x: -halfW * 0.85, y: halfH },
  ];
  return createProfileSweepGeometry({ contour }, path, {
    capped,
    up: [0, 1, 0],
  }).unwrap();
}

/* ==================== Board, Conduits & Roads ==================== */

function buildBoardBase(): MeshAsset {
  const mahoganyProfile: Vec2Point[] = [
    { x: 0.01, y: -0.24 },
    { x: DIORAMA_MAHOGANY_RADIUS + 0.16, y: -0.24 },
    { x: DIORAMA_MAHOGANY_RADIUS + 0.24, y: -0.14 },
    { x: DIORAMA_MAHOGANY_RADIUS + 0.08, y: 0.06 },
    { x: DIORAMA_MAHOGANY_RADIUS - 0.04, y: 0.18 },
    { x: DIORAMA_BOARD_RADIUS - 0.12, y: 0.18 },
    { x: DIORAMA_BOARD_RADIUS - 0.18, y: 0.1 },
    { x: 0.01, y: 0.1 },
  ];

  const parts: MeshPart[] = [
    // Carved mahogany tabletop plinth
    { mesh: revolve(mahoganyProfile, 56), slot: 0 },
    // Dark astrolabe slate sea floor
    { mesh: cyl(DIORAMA_BOARD_RADIUS - 0.14, DIORAMA_BOARD_RADIUS - 0.1, 0.08, 56), slot: 2, pos: [0, DIORAMA_SLATE_TOP_Y - 0.04, 0] },
    // Arcane shallow sea ring shimmer
    { mesh: cyl(DIORAMA_BOARD_RADIUS - 0.45, DIORAMA_BOARD_RADIUS - 0.42, 0.03, 48), slot: 3, pos: [0, DIORAMA_SLATE_TOP_Y + 0.005, 0] },
    // Burnished brass outer compass bezel ring
    { mesh: torus(DIORAMA_BOARD_RADIUS, 0.13, 14, 64), slot: 1, pos: [0, 0.22, 0], rot: [Math.PI / 2, 0, 0] },
    // Secondary inlaid brass astrolabe rings
    { mesh: torus(3.35, 0.045, 10, 48), slot: 1, pos: [0, DIORAMA_SLATE_TOP_Y + 0.02, 0], rot: [Math.PI / 2, 0, 0] },
    { mesh: torus(6.95, 0.035, 8, 56), slot: 1, pos: [0, DIORAMA_SLATE_TOP_Y + 0.02, 0], rot: [Math.PI / 2, 0, 0] },
  ];

  // 8 cardinal/ordinal brass compass rivets & pointers around the rim
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI) / 4;
    const isCardinal = i % 2 === 0;
    const rx = Math.cos(a) * DIORAMA_BOARD_RADIUS;
    const rz = Math.sin(a) * DIORAMA_BOARD_RADIUS;
    parts.push({
      mesh: isCardinal ? octa(0.2) : sphere(0.11, 10, 8),
      slot: 1,
      pos: [rx, 0.31, rz],
      rot: [0, -a, 0],
      scale: isCardinal ? [1.2, 0.65, 0.85] : [1, 0.7, 1],
    });
  }

  return composeMesh(parts, [
    slot('mahogany', 'board-mahogany'),
    slot('brass', 'board-brass'),
    slot('slate', 'board-slate'),
    slot('water', 'board-water'),
  ]);
}

function buildAemberConduits(): MeshAsset {
  const parts: MeshPart[] = [];
  for (const path of AEMBER_CONDUIT_PATHS) {
    // Brass channel bed slightly wider than glowing Æmber trench
    parts.push({ mesh: ribbonSweep(path, 0.17, 0.035, true), slot: 0, pos: [0, -0.01, 0] });
    // Glowing pulsing Æmber energy vein core
    parts.push({ mesh: ribbonSweep(path, 0.105, 0.045, true), slot: 1, pos: [0, 0.015, 0] });
  }
  return composeMesh(parts, [
    slot('brass-trim', 'board-brass'),
    slot('aember-vein', 'aember-conduit'),
  ]);
}

function buildStageRoadRibbons(): MeshAsset {
  const parts: MeshPart[] = [];
  for (const path of STAGE_ROAD_PATHS) {
    parts.push({ mesh: ribbonSweep(path, 0.075, 0.02, true), slot: 0 });
  }
  return composeMesh(parts, [slot('road', 'road-trail')]);
}

/* ==================== 7 Biome Terrain Islands ==================== */

function buildIslandUntamed(): MeshAsset {
  const baseProfile: Vec2Point[] = [
    { x: 2.38, y: -0.14 },
    { x: 2.28, y: -0.02 },
    { x: 2.05, y: 0.04 },
    { x: 1.55, y: 0.07 },
    { x: 0.01, y: 0.09 },
  ];
  const creekPath: Vec3Tuple[] = [
    [-1.4, 0.08, 0.65],
    [-0.45, 0.075, 0.2],
    [0.35, 0.075, -0.18],
    [1.35, 0.07, -0.78],
  ];
  return composeMesh(
    [
      // Lush stepped emerald meadow island
      { mesh: revolve(baseProfile, 28), slot: 0 },
      // Secondary moss knoll
      { mesh: cyl(0.95, 1.25, 0.14, 18), slot: 0, pos: [0.68, 0.06, -0.45] },
      // Sunken Logos crash crater earthen rim
      { mesh: torus(0.56, 0.09, 10, 22), slot: 1, pos: [-0.62, 0.09, 0.18], rot: [Math.PI / 2, 0, 0] },
      // Glowing amber forest creek winding across the basin
      { mesh: ribbonSweep(creekPath, 0.14, 0.025, true), slot: 2 },
    ],
    [
      slot('grass', 'untamed-grass'),
      slot('earth', 'untamed-bark'),
      slot('creek', 'untamed-creek'),
    ],
  );
}

function buildIslandBrobnar(): MeshAsset {
  const baseProfile: Vec2Point[] = [
    { x: 2.35, y: -0.44 },
    { x: 2.18, y: -0.1 },
    { x: 1.92, y: 0.04 },
    { x: 0.01, y: 0.08 },
  ];
  const volcanoProfile: Vec2Point[] = [
    { x: 1.28, y: 0.0 },
    { x: 0.92, y: 0.52 },
    { x: 0.52, y: 1.15 },
    { x: 0.3, y: 1.48 },
    { x: 0.22, y: 1.42 },
    { x: 0.02, y: 1.32 },
  ];
  return composeMesh(
    [
      // Dark volcanic basalt stepped base
      { mesh: revolve(baseProfile, 22), slot: 0 },
      // Jagged volcanic mountain body with pulsing magma fissures (custom surface shader!)
      { mesh: revolve(volcanoProfile, 14), slot: 1, pos: [0.05, 0.05, -0.05] },
      // Secondary lava shoulder ridge
      { mesh: cone(0.75, 0.95, 9), slot: 1, pos: [-0.72, 0.48, 0.32], rot: [0.08, 0.5, 0.12] },
      // Crisp snow-capped peak collar & flank frost
      { mesh: cyl(0.28, 0.49, 0.34, 14), slot: 2, pos: [0.05, 1.33, -0.05] },
      { mesh: cone(0.32, 0.38, 9), slot: 2, pos: [-0.72, 0.82, 0.32], rot: [0.08, 0.5, 0.12] },
    ],
    [
      slot('rock', 'brobnar-rock'),
      slot('lava', 'lava-vein'),
      slot('snow', 'brobnar-snow'),
    ],
  );
}

function buildIslandShadows(): MeshAsset {
  const baseProfile: Vec2Point[] = [
    { x: 2.25, y: -0.39 },
    { x: 2.08, y: -0.06 },
    { x: 1.85, y: 0.05 },
    { x: 0.01, y: 0.07 },
  ];
  const parts: MeshPart[] = [
    // Midnight slate cliff harbor
    { mesh: revolve(baseProfile, 20), slot: 0 },
    // Elevated crooked courtyard slab
    { mesh: cyl(1.22, 1.35, 0.14, 10), slot: 0, pos: [-0.15, 0.1, -0.1] },
    // Weathered timber dock pier jutting toward the arcane sea
    { mesh: box(1.25, 0.08, 0.58), slot: 1, pos: [0.85, 0.05, 0.45], rot: [0, -0.35, 0] },
    // Dock pilings
    { mesh: cyl(0.06, 0.07, 0.48, 8), slot: 1, pos: [1.32, -0.14, 0.28] },
    { mesh: cyl(0.06, 0.07, 0.48, 8), slot: 1, pos: [1.22, -0.14, 0.72] },
    // Twilight stone dock arches
    { mesh: torus(0.42, 0.08, 8, 18), slot: 0, pos: [0.55, 0.08, 0.35], rot: [0, -0.35, 0] },
    { mesh: torus(0.36, 0.07, 8, 18), slot: 0, pos: [0.95, 0.06, 0.5], rot: [0, -0.35, 0] },
  ];
  return composeMesh(parts, [
    slot('slate', 'shadows-slate'),
    slot('wood', 'shadows-wood'),
  ]);
}

function buildIslandLogos(): MeshAsset {
  const baseProfile: Vec2Point[] = [
    { x: 2.34, y: -0.74 },
    { x: 2.18, y: -0.16 },
    { x: 1.98, y: 0.04 },
    { x: 0.01, y: 0.06 },
  ];
  return composeMesh(
    [
      // Geometric octagonal metropolis foundation
      { mesh: revolve(baseProfile, 12), slot: 0 },
      // Tiered university upper deck
      { mesh: cyl(1.36, 1.48, 0.18, 12), slot: 0, pos: [0, 0.14, 0] },
      // Gleaming brass mechanical rings inlaid into plaza
      { mesh: torus(1.62, 0.055, 8, 36), slot: 1, pos: [0, 0.08, 0], rot: [Math.PI / 2, 0, 0] },
      { mesh: torus(1.08, 0.05, 8, 28), slot: 1, pos: [0, 0.24, 0], rot: [Math.PI / 2, 0, 0] },
    ],
    [
      slot('stone', 'logos-stone'),
      slot('brass', 'logos-brass'),
    ],
  );
}

function buildIslandMars(): MeshAsset {
  const baseProfile: Vec2Point[] = [
    { x: 2.28, y: -0.94 },
    { x: 2.08, y: -0.22 },
    { x: 1.92, y: 0.04 },
    { x: 0.01, y: 0.08 },
  ];
  return composeMesh(
    [
      // Rust-ochre Martian mesa plateau
      { mesh: revolve(baseProfile, 22), slot: 0 },
      // Crater rim mound
      { mesh: torus(1.32, 0.12, 10, 28), slot: 0, pos: [0, 0.08, 0], rot: [Math.PI / 2, 0, 0] },
      // Alien brushed titanium landing collar
      { mesh: cyl(0.92, 1.0, 0.07, 20), slot: 1, pos: [0.1, 0.09, -0.05] },
    ],
    [
      slot('sand', 'mars-sand'),
      slot('metal', 'mars-saucer'),
    ],
  );
}

function buildIslandDis(): MeshAsset {
  const parts: MeshPart[] = [
    // Sunken glowing crimson-magenta tectonic rift floor (custom surface shader!)
    { mesh: cyl(2.02, 2.15, 0.14, 18), slot: 1, pos: [0, -0.06, 0] },
    // Broken obsidian rift outer rim sectors (framing the sunken chasm)
    { mesh: torus(1.88, 0.24, 9, 20), slot: 0, pos: [0, 0.08, 0], rot: [Math.PI / 2, 0, 0], scale: [1, 1, 0.65] },
    // Blood-forged iron bridge arching across the abyssal rift
    { mesh: box(2.55, 0.1, 0.56), slot: 2, pos: [0, 0.12, 0.06], rot: [0, 0.38, 0] },
    // Bridge iron guard rails
    { mesh: box(2.5, 0.14, 0.06), slot: 2, pos: [-0.08, 0.21, -0.2], rot: [0, 0.38, 0] },
    { mesh: box(2.5, 0.14, 0.06), slot: 2, pos: [0.08, 0.21, 0.32], rot: [0, 0.38, 0] },
  ];
  return composeMesh(parts, [
    slot('obsidian', 'dis-obsidian'),
    slot('rift', 'dis-rift-vein'),
    slot('iron', 'dis-iron'),
  ]);
}

function buildIslandSanctum(): MeshAsset {
  const platformProfile: Vec2Point[] = [
    { x: 0.15, y: -0.58 },
    { x: 1.05, y: -0.35 },
    { x: 1.78, y: -0.14 },
    { x: 2.02, y: 0.0 },
    { x: 1.94, y: 0.08 },
    { x: 0.01, y: 0.1 },
  ];
  return composeMesh(
    [
      // Gleaming white alabaster floating island body
      { mesh: revolve(platformProfile, 24), slot: 0 },
      // Golden cathedral rim halo encircling the island
      { mesh: torus(1.98, 0.075, 10, 36), slot: 1, pos: [0, 0.05, 0], rot: [Math.PI / 2, 0, 0] },
      // Glowing underside sky-crystal core suspending the island aloft!
      { mesh: octa(0.56), slot: 2, pos: [0, -0.78, 0], scale: [0.75, 1.55, 0.75] },
      { mesh: octa(0.28), slot: 2, pos: [0.68, -0.52, 0.42], scale: [0.6, 1.3, 0.6] },
      { mesh: octa(0.24), slot: 2, pos: [-0.62, -0.48, -0.48], scale: [0.6, 1.3, 0.6] },
    ],
    [
      slot('marble', 'sanctum-marble'),
      slot('gold', 'sanctum-gold'),
      slot('crystal', 'sanctum-crystal'),
    ],
  );
}

function buildSanctumLightBridge(): MeshAsset {
  return composeMesh(
    [
      // Translucent radiant golden light-arch roadway
      { mesh: ribbonSweep(SANCTUM_BRIDGE_PATH, 0.34, 0.04, true), slot: 0 },
      // Sculpted golden filigree side rails
      { mesh: ribbonSweep(SANCTUM_BRIDGE_PATH, 0.045, 0.075, true), slot: 1, pos: [0.22, 0.06, -0.18] },
      { mesh: ribbonSweep(SANCTUM_BRIDGE_PATH, 0.045, 0.075, true), slot: 1, pos: [-0.22, 0.06, 0.18] },
    ],
    [
      slot('bridge-light', 'sanctum-bridge'),
      slot('bridge-gold', 'sanctum-gold'),
    ],
  );
}

/* ==================== Signature Biome Micro-Landmarks & Props ==================== */

function buildPropNepentheTree(): MeshAsset {
  return composeMesh(
    [
      // Gnarled tapered tree trunk
      { mesh: cyl(0.06, 0.12, 0.54, 8), slot: 0, pos: [0, 0.27, 0] },
      // Layered domed jade Nepenthe canopies
      { mesh: icosa(0.32, 1), slot: 1, pos: [0, 0.62, 0], scale: [1.15, 0.72, 1.15] },
      { mesh: icosa(0.22, 1), slot: 1, pos: [0.16, 0.74, -0.1], scale: [1.0, 0.7, 1.0] },
      { mesh: icosa(0.19, 1), slot: 1, pos: [-0.15, 0.56, 0.14], scale: [1.05, 0.65, 1.05] },
    ],
    [slot('bark', 'untamed-bark'), slot('canopy', 'untamed-canopy')],
  );
}

function buildPropGlowMushroom(): MeshAsset {
  return composeMesh(
    [
      { mesh: cyl(0.025, 0.04, 0.18, 8), slot: 0, pos: [0, 0.09, 0] },
      { mesh: sphere(0.11, 12, 8), slot: 1, pos: [0, 0.19, 0], scale: [1.15, 0.58, 1.15] },
    ],
    [slot('stem', 'untamed-tent'), slot('cap', 'untamed-mushroom')],
  );
}

function buildLandmarkScoutTent(): MeshAsset {
  return composeMesh(
    [
      // Pitched triangular Logos scout canvas tent
      { mesh: cone(0.38, 0.42, 4), slot: 0, pos: [0, 0.21, 0], rot: [0, Math.PI / 4, 0] },
      // Brass expedition radio mast + glowing cyan beacon tip
      { mesh: cyl(0.02, 0.028, 0.62, 8), slot: 1, pos: [0.24, 0.31, -0.18] },
      { mesh: sphere(0.055, 10, 8), slot: 2, pos: [0.24, 0.64, -0.18] },
    ],
    [
      slot('canvas', 'untamed-tent'),
      slot('brass', 'logos-brass'),
      slot('beacon', 'logos-glow'),
    ],
  );
}

function buildLandmarkBrobnarObelisk(): MeshAsset {
  return composeMesh(
    [
      // Stepped iron pedestal
      { mesh: cyl(0.28, 0.36, 0.16, 6), slot: 0, pos: [0, 0.08, 0] },
      // Tapered Iron Obelisk shaft
      { mesh: cyl(0.11, 0.22, 1.08, 6), slot: 0, pos: [0, 0.68, 0] },
      // Pyramidion apex
      { mesh: cone(0.13, 0.26, 6), slot: 0, pos: [0, 1.35, 0] },
      // Glowing molten rune collar & core
      { mesh: torus(0.19, 0.032, 8, 18), slot: 1, pos: [0, 0.78, 0], rot: [Math.PI / 2, 0, 0] },
      { mesh: octa(0.09), slot: 1, pos: [0, 1.54, 0] },
    ],
    [slot('iron', 'brobnar-iron'), slot('lava', 'lava-vein')],
  );
}

function buildPropCragRock(): MeshAsset {
  return composeMesh(
    [
      { mesh: cone(0.24, 0.52, 6), slot: 0, pos: [0, 0.26, 0] },
      { mesh: cone(0.16, 0.34, 5), slot: 0, pos: [0.14, 0.16, 0.08], rot: [0.18, 0.6, -0.22] },
    ],
    [slot('rock', 'brobnar-rock')],
  );
}

function buildLandmarkShadowTower(): MeshAsset {
  return composeMesh(
    [
      // Narrow lower stone base
      { mesh: box(0.36, 0.62, 0.36), slot: 0, pos: [0, 0.31, 0] },
      // Overhanging crooked upper timber story
      { mesh: box(0.48, 0.44, 0.48), slot: 1, pos: [0.03, 0.82, 0.02], rot: [0.04, 0.12, -0.07] },
      // Tall pointed witch-hat slate roof
      { mesh: cone(0.42, 0.68, 4), slot: 0, pos: [0.05, 1.36, 0.02], rot: [0.05, Math.PI / 4 + 0.12, -0.08] },
      // Glowing violet thief-guild window & eave lantern
      { mesh: box(0.14, 0.18, 0.51), slot: 2, pos: [0.03, 0.84, 0.02], rot: [0.04, 0.12, -0.07] },
      { mesh: sphere(0.065, 8, 6), slot: 2, pos: [0.3, 0.62, 0.18] },
    ],
    [
      slot('slate', 'shadows-slate'),
      slot('wood', 'shadows-wood'),
      slot('lantern', 'shadows-lantern'),
    ],
  );
}

function buildPropShadowLantern(): MeshAsset {
  return composeMesh(
    [
      { mesh: cyl(0.02, 0.032, 0.38, 6), slot: 0, pos: [0, 0.19, 0] },
      { mesh: octa(0.065), slot: 1, pos: [0, 0.42, 0] },
    ],
    [slot('post', 'shadows-slate'), slot('glow', 'shadows-lantern')],
  );
}

function buildLandmarkLogosObservatory(): MeshAsset {
  return composeMesh(
    [
      // Drum rotunda base
      { mesh: cyl(0.74, 0.82, 0.52, 16), slot: 0, pos: [0, 0.26, 0] },
      // Brass cornice collar
      { mesh: torus(0.76, 0.055, 8, 28), slot: 2, pos: [0, 0.52, 0], rot: [Math.PI / 2, 0, 0] },
      // Gleaming verdigris-copper observatory dome
      { mesh: sphere(0.72, 20, 12), slot: 1, pos: [0, 0.52, 0], scale: [1, 0.85, 1] },
      // Brass telescope barrel poking from dome
      { mesh: cyl(0.08, 0.11, 0.65, 12), slot: 2, pos: [0.42, 0.94, 0.24], rot: [0.45, 0.5, -0.78] },
      // Library of Babble slender flanking spire
      { mesh: cyl(0.18, 0.26, 1.48, 10), slot: 0, pos: [-0.82, 0.74, -0.32] },
      { mesh: cone(0.22, 0.52, 10), slot: 2, pos: [-0.82, 1.72, -0.32] },
      // Quantum cyan beacon orb atop Library of Babble
      { mesh: sphere(0.12, 12, 10), slot: 3, pos: [-0.82, 2.06, -0.32] },
    ],
    [
      slot('stone', 'logos-stone'),
      slot('copper', 'logos-copper'),
      slot('brass', 'logos-brass'),
      slot('glow', 'logos-glow'),
    ],
  );
}

function buildLandmarkLogosRings(): MeshAsset {
  return composeMesh(
    [
      // Outer tilted brass astrolabe gimbal ring
      { mesh: torus(1.12, 0.042, 10, 40), slot: 0, rot: [0.58, 0.2, 0.35] },
      // Inner counter-tilted brass astrolabe ring
      { mesh: torus(0.92, 0.036, 10, 36), slot: 0, rot: [-0.62, 0.8, -0.25] },
      // 4 glowing quantum dial beads on outer ring
      { mesh: sphere(0.075, 10, 8), slot: 1, pos: [1.12, 0, 0] },
      { mesh: sphere(0.075, 10, 8), slot: 1, pos: [-1.12, 0, 0] },
    ],
    [slot('brass', 'logos-brass'), slot('glow', 'logos-glow')],
  );
}

function buildLandmarkMarsDome(): MeshAsset {
  return composeMesh(
    [
      // Translucent crimson-tinted glass geodesic biodome hemisphere
      { mesh: sphere(0.68, 22, 14), slot: 0, pos: [0, 0.02, 0], scale: [1, 0.86, 1] },
      // Metallic base collar & geodesic rib rings
      { mesh: torus(0.68, 0.045, 8, 28), slot: 1, pos: [0, 0.04, 0], rot: [Math.PI / 2, 0, 0] },
      { mesh: torus(0.48, 0.024, 6, 24), slot: 1, pos: [0, 0.42, 0], rot: [Math.PI / 2, 0, 0] },
    ],
    [slot('glass', 'mars-glass'), slot('metal', 'mars-saucer')],
  );
}

function buildLandmarkMarsSaucer(): MeshAsset {
  return composeMesh(
    [
      // Sleek hovering metallic saucer hull
      { mesh: sphere(0.56, 24, 12), slot: 0, scale: [1.15, 0.26, 1.15] },
      // Rim ring
      { mesh: torus(0.62, 0.035, 8, 28), slot: 0, rot: [Math.PI / 2, 0, 0] },
      // Glowing emerald cockpit dome
      { mesh: sphere(0.24, 14, 10), slot: 1, pos: [0, 0.14, 0], scale: [1, 0.72, 1] },
    ],
    [slot('hull', 'mars-saucer'), slot('cockpit', 'untamed-mushroom')],
  );
}

function buildLandmarkMarsBeam(): MeshAsset {
  return composeMesh(
    [{ mesh: cone(0.58, 1.48, 24, true), slot: 0, pos: [0, -0.76, 0] }],
    [slot('beam', 'mars-beam')],
  );
}

function buildLandmarkDisFurnace(): MeshAsset {
  return composeMesh(
    [
      // Jagged obsidian soul-forge housing
      { mesh: cyl(0.46, 0.68, 0.82, 7), slot: 0, pos: [0, 0.41, 0] },
      // 4 horned obsidian chimney prongs
      { mesh: cone(0.14, 0.65, 5), slot: 0, pos: [0.36, 0.96, 0], rot: [0, 0, -0.25] },
      { mesh: cone(0.14, 0.65, 5), slot: 0, pos: [-0.36, 0.96, 0], rot: [0, 0, 0.25] },
      { mesh: cone(0.14, 0.65, 5), slot: 0, pos: [0, 0.96, 0.36], rot: [0.25, 0, 0] },
      { mesh: cone(0.14, 0.65, 5), slot: 0, pos: [0, 0.96, -0.36], rot: [-0.25, 0, 0] },
      // Iron forge furnace bands
      { mesh: torus(0.58, 0.055, 8, 20), slot: 1, pos: [0, 0.36, 0], rot: [Math.PI / 2, 0, 0] },
      // Roaring crimson-magenta Soul Forge core
      { mesh: icosa(0.32, 1), slot: 2, pos: [0, 0.68, 0], scale: [1, 1.35, 1] },
    ],
    [
      slot('obsidian', 'dis-obsidian'),
      slot('iron', 'dis-iron'),
      slot('core', 'dis-furnace'),
    ],
  );
}

function buildPropDisFang(): MeshAsset {
  return composeMesh(
    [{ mesh: cone(0.17, 0.82, 5), slot: 0, pos: [0, 0.41, 0] }],
    [slot('obsidian', 'dis-obsidian')],
  );
}

function buildLandmarkSanctumCathedral(): MeshAsset {
  const parts: MeshPart[] = [
    // Alabaster cathedral nave & transept
    { mesh: box(0.76, 0.56, 1.12), slot: 0, pos: [0, 0.28, 0] },
    { mesh: box(1.16, 0.46, 0.52), slot: 0, pos: [0, 0.23, -0.05] },
    // Radiant golden central spire & twin flanking bell spires
    { mesh: cyl(0.22, 0.28, 0.88, 12), slot: 0, pos: [0, 0.72, -0.05] },
    { mesh: cone(0.26, 0.78, 12), slot: 1, pos: [0, 1.54, -0.05] },
    { mesh: cyl(0.13, 0.16, 0.76, 10), slot: 0, pos: [-0.42, 0.64, 0.34] },
    { mesh: cone(0.16, 0.52, 10), slot: 1, pos: [-0.42, 1.28, 0.34] },
    { mesh: cyl(0.13, 0.16, 0.76, 10), slot: 0, pos: [0.42, 0.64, 0.34] },
    { mesh: cone(0.16, 0.52, 10), slot: 1, pos: [0.42, 1.28, 0.34] },
    // Floating golden rose-window halo
    { mesh: torus(0.32, 0.032, 8, 24), slot: 1, pos: [0, 0.96, 0.42] },
  ];

  // 4 Horsemen monolith pedestals standing in cardinal symmetry around the cathedral
  const horsemanOffsets: readonly Vec3Tuple[] = [
    [-1.08, 0.06, -0.78],
    [1.08, 0.06, -0.78],
    [-1.08, 0.06, 0.78],
    [1.08, 0.06, 0.78],
  ];
  for (const hPos of horsemanOffsets) {
    parts.push({ mesh: box(0.24, 0.14, 0.24), slot: 0, pos: [hPos[0], hPos[1] + 0.07, hPos[2]] });
    parts.push({ mesh: cyl(0.06, 0.09, 0.42, 6), slot: 1, pos: [hPos[0], hPos[1] + 0.35, hPos[2]] });
    parts.push({ mesh: octa(0.085), slot: 2, pos: [hPos[0], hPos[1] + 0.64, hPos[2]] });
  }

  return composeMesh(parts, [
    slot('marble', 'sanctum-marble'),
    slot('gold', 'sanctum-gold'),
    slot('crystal', 'sanctum-crystal'),
  ]);
}

function buildLandmarkCentralSpire(): MeshAsset {
  const spireProfile: Vec2Point[] = [
    { x: 2.08, y: 0.0 },
    { x: 1.92, y: 0.32 },
    { x: 1.66, y: 0.56 },
    { x: 1.48, y: 1.22 },
    { x: 1.32, y: 1.44 },
    { x: 1.02, y: 2.15 },
    { x: 0.86, y: 2.38 },
    { x: 0.56, y: 3.05 },
    { x: 0.68, y: 3.24 },
    { x: 0.01, y: 3.28 },
  ];

  const parts: MeshPart[] = [
    // Carved basalt-bronze tiered Crucible Spire body
    { mesh: revolve(spireProfile, 16), slot: 0 },
    // Glowing Æmber conduit rings wrapping the ascending Spire
    { mesh: torus(1.74, 0.065, 10, 36), slot: 2, pos: [0, 0.54, 0], rot: [Math.PI / 2, 0, 0] },
    { mesh: torus(1.36, 0.06, 10, 32), slot: 2, pos: [0, 1.44, 0], rot: [Math.PI / 2, 0, 0] },
    { mesh: torus(0.92, 0.055, 10, 28), slot: 2, pos: [0, 2.38, 0], rot: [Math.PI / 2, 0, 0] },
    // Imperial gold summit collar & terrace rims
    { mesh: torus(0.68, 0.06, 10, 28), slot: 1, pos: [0, 3.22, 0], rot: [Math.PI / 2, 0, 0] },
    { mesh: torus(1.56, 0.05, 8, 32), slot: 1, pos: [0, 1.26, 0], rot: [Math.PI / 2, 0, 0] },
  ];

  // 7 sweeping golden-bronze architectural buttresses aligned to the 7 Houses
  for (let i = 0; i < 7; i += 1) {
    const a = (i * Math.PI * 2) / 7;
    const rx = Math.cos(a);
    const rz = Math.sin(a);
    parts.push({
      mesh: box(0.18, 2.55, 0.42),
      slot: 1,
      pos: [rx * 1.24, 1.28, rz * 1.24],
      rot: [0, -a + Math.PI / 2, 0.28],
    });
  }

  return composeMesh(parts, [
    slot('stone', 'spire-stone'),
    slot('gold', 'spire-gold'),
    slot('conduit', 'aember-conduit'),
  ]);
}

function buildLandmarkCrownHalo(): MeshAsset {
  const parts: MeshPart[] = [
    // Part 1: Inner imperial golden Crown band
    { mesh: torus(0.76, 0.065, 12, 40), slot: 0, rot: [Math.PI / 2, 0, 0] },
    // Part 2: Tilted outer radiant astrolabe halo
    { mesh: torus(1.16, 0.045, 10, 44), slot: 1, rot: [Math.PI / 2 + 0.34, 0, 0.22] },
    // Part 3: Counter-tilted golden ring
    { mesh: torus(0.96, 0.036, 10, 40), slot: 0, rot: [Math.PI / 2 - 0.38, 0.5, -0.26] },
  ];

  // 3 sovereign floating Æmber crown spikes/jewels (symbolizing the 3 forged Crowns of KeyForge!)
  for (let i = 0; i < 3; i += 1) {
    const a = (i * Math.PI * 2) / 3;
    parts.push({
      mesh: octa(0.18),
      slot: 1,
      pos: [Math.cos(a) * 0.76, 0.22, Math.sin(a) * 0.76],
      scale: [0.75, 1.55, 0.75],
    });
  }

  return composeMesh(parts, [
    slot('gold', 'spire-gold'),
    slot('glow', 'spire-crown-glow'),
  ]);
}

/* ==================== 5 Distinct Sculptural Stage Pin Meshes ==================== */

function buildPinBanner(): MeshAsset {
  return composeMesh(
    [
      { mesh: cyl(0.2, 0.25, 0.09, 14), slot: 0, pos: [0, 0.045, 0] },
      { mesh: cyl(0.032, 0.038, 0.62, 8), slot: 0, pos: [-0.04, 0.36, 0] },
      { mesh: sphere(0.055, 10, 8), slot: 0, pos: [-0.04, 0.7, 0] },
      // Heraldic pennant banner flag
      { mesh: box(0.32, 0.22, 0.04), slot: 0, pos: [0.13, 0.52, 0] },
      { mesh: cone(0.11, 0.18, 4), slot: 0, pos: [0.32, 0.52, 0], rot: [0, 0, -Math.PI / 2] },
    ],
    [slot('pin', 'pin-available')],
  );
}

function buildPinChest(): MeshAsset {
  return composeMesh(
    [
      { mesh: cyl(0.22, 0.27, 0.09, 12), slot: 0, pos: [0, 0.045, 0] },
      // Treasure chest base box
      { mesh: box(0.36, 0.22, 0.26), slot: 0, pos: [0, 0.2, 0] },
      // Arched vaulted lid
      { mesh: cyl(0.13, 0.13, 0.36, 12), slot: 0, pos: [0, 0.31, 0], rot: [0, 0, Math.PI / 2] },
      // Front lock clasp emblem
      { mesh: box(0.09, 0.11, 0.06), slot: 0, pos: [0, 0.25, 0.14] },
    ],
    [slot('pin', 'pin-available')],
  );
}

function buildPinGear(): MeshAsset {
  const parts: MeshPart[] = [
    { mesh: cyl(0.21, 0.26, 0.09, 14), slot: 0, pos: [0, 0.045, 0] },
    { mesh: cyl(0.05, 0.06, 0.18, 8), slot: 0, pos: [0, 0.16, 0] },
    // Vertical mechanical cogwheel rim + hub
    { mesh: torus(0.19, 0.055, 8, 20), slot: 0, pos: [0, 0.44, 0] },
    { mesh: cyl(0.09, 0.09, 0.09, 12), slot: 0, pos: [0, 0.44, 0], rot: [Math.PI / 2, 0, 0] },
  ];
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI * 2) / 8;
    parts.push({
      mesh: box(0.075, 0.1, 0.08),
      slot: 0,
      pos: [Math.cos(a) * 0.25, 0.44 + Math.sin(a) * 0.25, 0],
      rot: [0, 0, a],
    });
  }
  return composeMesh(parts, [slot('pin', 'pin-available')]);
}

function buildPinPuzzle(): MeshAsset {
  return composeMesh(
    [
      { mesh: cyl(0.21, 0.26, 0.09, 12), slot: 0, pos: [0, 0.045, 0] },
      // Floating faceted crystal prism
      { mesh: octa(0.18), slot: 0, pos: [0, 0.46, 0], scale: [0.85, 1.55, 0.85] },
      // Tilted arcane puzzle ring
      { mesh: torus(0.24, 0.028, 8, 22), slot: 0, pos: [0, 0.46, 0], rot: [0.85, 0.4, 0.3] },
    ],
    [slot('pin', 'pin-available')],
  );
}

function buildPinBoss(): MeshAsset {
  const parts: MeshPart[] = [
    // Broad octagonal boss dais
    { mesh: cyl(0.3, 0.36, 0.12, 8), slot: 0, pos: [0, 0.06, 0] },
    // Fortress beacon tower shaft
    { mesh: cyl(0.14, 0.22, 0.46, 8), slot: 0, pos: [0, 0.34, 0] },
    // Sovereign crown ring + apex spire
    { mesh: torus(0.22, 0.045, 8, 20), slot: 0, pos: [0, 0.62, 0], rot: [Math.PI / 2, 0, 0] },
    { mesh: octa(0.16), slot: 0, pos: [0, 0.84, 0], scale: [0.82, 1.45, 0.82] },
  ];
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    parts.push({
      mesh: cone(0.065, 0.24, 5),
      slot: 0,
      pos: [Math.cos(a) * 0.21, 0.72, Math.sin(a) * 0.21],
      rot: [Math.sin(a) * 0.28, 0, -Math.cos(a) * 0.28],
    });
  }
  return composeMesh(parts, [slot('pin', 'pin-available')]);
}

export default definePack({
  schemaVersion: '2.0.0',
  packageId: PACKAGE_IDS.overworldModels,
  name: 'CrownForge / Overworld Models',
  build: () =>
    ok({
      // Board, conduits & stage roads
      'mesh/board-base': buildBoardBase(),
      'mesh/aember-conduits': buildAemberConduits(),
      'mesh/roads-trails': buildStageRoadRibbons(),

      // 7 Biome terrain islands + Sanctum Light Bridge
      'mesh/island-untamed': buildIslandUntamed(),
      'mesh/island-brobnar': buildIslandBrobnar(),
      'mesh/island-shadows': buildIslandShadows(),
      'mesh/island-logos': buildIslandLogos(),
      'mesh/island-mars': buildIslandMars(),
      'mesh/island-dis': buildIslandDis(),
      'mesh/island-sanctum': buildIslandSanctum(),
      'mesh/sanctum-light-bridge': buildSanctumLightBridge(),

      // Biome micro-landmarks & instanced props
      'mesh/prop-nepenthe-tree': buildPropNepentheTree(),
      'mesh/prop-glow-mushroom': buildPropGlowMushroom(),
      'mesh/landmark-scout-tent': buildLandmarkScoutTent(),
      'mesh/landmark-brobnar-obelisk': buildLandmarkBrobnarObelisk(),
      'mesh/prop-crag-rock': buildPropCragRock(),
      'mesh/landmark-shadow-tower': buildLandmarkShadowTower(),
      'mesh/prop-shadow-lantern': buildPropShadowLantern(),
      'mesh/landmark-logos-observatory': buildLandmarkLogosObservatory(),
      'mesh/landmark-logos-rings': buildLandmarkLogosRings(),
      'mesh/landmark-mars-dome': buildLandmarkMarsDome(),
      'mesh/landmark-mars-saucer': buildLandmarkMarsSaucer(),
      'mesh/landmark-mars-beam': buildLandmarkMarsBeam(),
      'mesh/landmark-dis-furnace': buildLandmarkDisFurnace(),
      'mesh/prop-dis-fang': buildPropDisFang(),
      'mesh/landmark-sanctum-cathedral': buildLandmarkSanctumCathedral(),
      'mesh/landmark-central-spire': buildLandmarkCentralSpire(),
      'mesh/landmark-crown-halo': buildLandmarkCrownHalo(),

      // 5 Distinct sculptural stage pin meshes
      'mesh/pin-banner': buildPinBanner(),
      'mesh/pin-chest': buildPinChest(),
      'mesh/pin-gear': buildPinGear(),
      'mesh/pin-puzzle': buildPinPuzzle(),
      'mesh/pin-boss': buildPinBoss(),
    }),
});
