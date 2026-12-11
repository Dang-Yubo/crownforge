import { rng } from '@forgeax/engine/math';
import type { CampaignChapterId } from '../shared/campaign-contracts.ts';

export type Vec3Tuple = readonly [number, number, number];

export type OverworldPinKind =
  | 'banner'
  | 'chest'
  | 'gear'
  | 'elite'
  | 'puzzle'
  | 'boss'
  | 'crown';

export interface BiomeZoneSpec {
  readonly chapter: CampaignChapterId;
  readonly key: string;
  readonly name: string;
  readonly angleDeg: number;
  readonly radius: number;
  readonly baseY: number;
  readonly islandRadius: number;
  readonly center: Vec3Tuple;
  readonly floating?: boolean;
}

export interface StagePinLayout {
  readonly stageId: string;
  readonly chapter: CampaignChapterId;
  readonly indexInChapter: number;
  readonly kind: OverworldPinKind;
  readonly position: Vec3Tuple;
  readonly halfExtents: Vec3Tuple;
  /** Offset from `position` used to anchor floating HUD tooltips cleanly above the pin top. */
  readonly tooltipOffsetY: number;
  readonly floatingSanctum: boolean;
}

export interface CameraPreset {
  readonly target: Vec3Tuple;
  readonly yaw: number;
  readonly pitch: number;
  readonly distance: number;
}

export interface PropTransform {
  readonly pos: Vec3Tuple;
  readonly rotY: number;
  readonly scale: Vec3Tuple;
  readonly tiltX?: number;
  readonly tiltZ?: number;
}

export interface BiomePropPlacement {
  readonly nepentheTrees: readonly PropTransform[];
  readonly glowMushrooms: readonly PropTransform[];
  readonly cragRocks: readonly PropTransform[];
  readonly shadowLanterns: readonly PropTransform[];
  readonly shadowTowers: readonly PropTransform[];
  readonly disFangs: readonly PropTransform[];
  readonly marsDomes: readonly PropTransform[];
}

export const DIORAMA_BOARD_RADIUS = 8.4;
export const DIORAMA_MAHOGANY_RADIUS = 8.78;
export const DIORAMA_SLATE_TOP_Y = 0.14;
export const CAMERA_MIN_PITCH = (28 * Math.PI) / 180;
export const CAMERA_MAX_PITCH = (70 * Math.PI) / 180;
export const CAMERA_MIN_DISTANCE = 6.5;
export const CAMERA_MAX_DISTANCE = 22.0;
export const CAMERA_PAN_LIMIT_RADIUS = 8.15;

export const DEFAULT_OVERVIEW_CAMERA: CameraPreset = Object.freeze({
  target: [0, 0.72, 0.35] as const,
  yaw: 0.0,
  pitch: (49 * Math.PI) / 180,
  distance: 15.8,
});

/**
 * Polar to XZ world coordinates:
 * East = 0 deg (+X), North = 90 deg (-Z), West = 180 deg (-X), South = 270 deg (+Z).
 */
export function polarToXZ(angleDeg: number, radius: number): readonly [number, number] {
  const rad = (angleDeg * Math.PI) / 180;
  return [Math.cos(rad) * radius, -Math.sin(rad) * radius] as const;
}

function makeBiomeZone(
  chapter: CampaignChapterId,
  key: string,
  name: string,
  angleDeg: number,
  radius: number,
  baseY: number,
  islandRadius: number,
  floating = false,
): BiomeZoneSpec {
  const [x, z] = radius > 0 ? polarToXZ(angleDeg, radius) : [0, 0];
  return Object.freeze({
    chapter,
    key,
    name,
    angleDeg,
    radius,
    baseY,
    islandRadius,
    center: [x, baseY, z] as const,
    floating,
  });
}

/**
 * 8 spiral-ascending biome zones arranged around the circular brass-rimmed astrolabe board:
 * Ch1 Untamed (270 deg S) -> Ch2 Brobnar (320 deg SE) -> Ch3 Shadows (15 deg E) ->
 * Ch4 Logos (75 deg N) -> Ch5 Mars (135 deg NW) -> Ch6 Dis (195 deg W) ->
 * Ch7 Sanctum Floating Islands (230 deg SW Sky, y = 2.35) -> Ch8 Central Forgespire (0, 0).
 */
export const BIOME_ZONES: readonly BiomeZoneSpec[] = Object.freeze([
  makeBiomeZone(1, 'untamed', '翡翠林海 · Untamed Basin', 270, 5.35, 0.25, 2.25),
  makeBiomeZone(2, 'brobnar', '火山峭壁 · Brobnar Crag', 320, 5.4, 0.55, 2.2),
  makeBiomeZone(3, 'shadows', '暮影黑港 · Shadows Port', 15, 5.45, 0.5, 2.15),
  makeBiomeZone(4, 'logos', '逻机星城 · Logos Metropolis', 75, 5.4, 0.85, 2.2),
  makeBiomeZone(5, 'mars', '火星穹顶 · Mars Biodomes', 135, 5.45, 1.05, 2.15),
  makeBiomeZone(6, 'dis', '冥府裂谷 · Dis Abyssal Rift', 195, 5.35, 0.15, 2.15),
  makeBiomeZone(7, 'sanctum', '圣堂浮岛 · Sanctum Floating Islands', 230, 5.15, 2.35, 2.05, true),
  makeBiomeZone(8, 'spire', '中央熔炉尖塔 · Central Forgespire', 0, 0, 0.5, 2.0),
]);

export const BIOME_BY_CHAPTER: Readonly<Record<CampaignChapterId, BiomeZoneSpec>> = Object.freeze({
  1: BIOME_ZONES[0]!,
  2: BIOME_ZONES[1]!,
  3: BIOME_ZONES[2]!,
  4: BIOME_ZONES[3]!,
  5: BIOME_ZONES[4]!,
  6: BIOME_ZONES[5]!,
  7: BIOME_ZONES[6]!,
  8: BIOME_ZONES[7]!,
});

/**
 * Local trail coordinates (u = tangent along spiral, v = outward radial from board center, dy = rise above baseY)
 * carefully spaced so every stage pin within a biome sits >= 0.92m from every neighbor and frames the landmark!
 */
interface LocalPinOffset {
  readonly u: number;
  readonly v: number;
  readonly dy: number;
  readonly kind: OverworldPinKind;
}

const CHAPTER_1_TO_7_PIN_PATTERN: readonly LocalPinOffset[] = Object.freeze([
  { u: -1.42, v: 0.78, dy: 0.04, kind: 'banner' },  // X-1
  { u: -1.18, v: -0.22, dy: 0.08, kind: 'banner' }, // X-2
  { u: -0.45, v: 0.96, dy: 0.1, kind: 'chest' },    // X-3 (System Unlock / Vault)
  { u: 0.56, v: 1.06, dy: 0.12, kind: 'gear' },     // X-4 (Minigame)
  { u: 1.38, v: 0.42, dy: 0.16, kind: 'elite' },    // X-5 (Elite)
  { u: 1.15, v: -0.62, dy: 0.2, kind: 'puzzle' },   // X-6 (Lethal Puzzle / Auction)
  { u: 0.06, v: -1.16, dy: 0.26, kind: 'boss' },    // X-7 (Chapter Boss overlooking Spire)
]);

const BIOME_PIN_VARIATIONS: Readonly<Record<1 | 2 | 3 | 4 | 5 | 6 | 7, readonly [number, number, number]>> =
  Object.freeze({
    // [uScale, vScale, extraDyScale]
    1: [1.04, 1.0, 0.85],  // Untamed gentle basin
    2: [1.0, 0.98, 1.35],  // Brobnar steep crag ascent
    3: [1.02, 0.94, 0.95], // Shadows crooked harbor piers
    4: [1.02, 1.0, 1.1],   // Logos tiered geometric terraces
    5: [1.0, 0.96, 1.0],   // Mars crater ridge around domes
    6: [0.98, 0.96, 1.2],  // Dis sunken rift rim & iron bridge
    7: [0.92, 0.92, 0.95], // Sanctum floating alabaster island
  });

function pinHalfExtents(kind: OverworldPinKind): Vec3Tuple {
  if (kind === 'crown') return [0.42, 0.62, 0.42] as const;
  if (kind === 'boss') return [0.36, 0.54, 0.36] as const;
  if (kind === 'elite') return [0.33, 0.48, 0.33] as const;
  return [0.3, 0.44, 0.3] as const;
}

function pinTooltipOffset(kind: OverworldPinKind): number {
  if (kind === 'crown') return 1.15;
  if (kind === 'boss') return 0.98;
  if (kind === 'elite') return 0.88;
  return 0.78;
}

function buildAllStagePins(): readonly StagePinLayout[] {
  const pins: StagePinLayout[] = [];
  const pinJitterRng = rng.create('crownforge-overworld-pins-v1');

  for (let ch = 1 as 1 | 2 | 3 | 4 | 5 | 6 | 7; ch <= 7; ch = (ch + 1) as 1 | 2 | 3 | 4 | 5 | 6 | 7) {
    const zone = BIOME_BY_CHAPTER[ch];
    const [uScale, vScale, dyScale] = BIOME_PIN_VARIATIONS[ch];
    const rad = (zone.angleDeg * Math.PI) / 180;
    // Outward radial unit vector in XZ
    const rx = Math.cos(rad);
    const rz = -Math.sin(rad);
    // Counter-clockwise spiral tangent unit vector in XZ (direction of increasing angleDeg)
    const tx = -Math.sin(rad);
    const tz = -Math.cos(rad);

    for (let i = 0; i < CHAPTER_1_TO_7_PIN_PATTERN.length; i += 1) {
      const slot = CHAPTER_1_TO_7_PIN_PATTERN[i]!;
      const jx = pinJitterRng.range(-0.06, 0.06);
      const jz = pinJitterRng.range(-0.06, 0.06);
      const u = slot.u * uScale;
      const v = slot.v * vScale;
      let wx = zone.center[0] + tx * u + rx * v + jx;
      let wz = zone.center[2] + tz * u + rz * v + jz;

      // Clamp gracefully inside the brass astrolabe rim (max radius 7.75m)
      const rNow = Math.hypot(wx, wz);
      if (rNow > 7.75) {
        const s = 7.75 / rNow;
        wx *= s;
        wz *= s;
      }

      const wy = zone.baseY + slot.dy * dyScale;
      pins.push(
        Object.freeze({
          stageId: `${ch}-${i + 1}`,
          chapter: ch,
          indexInChapter: i + 1,
          kind: slot.kind,
          position: [wx, wy, wz] as const,
          halfExtents: pinHalfExtents(slot.kind),
          tooltipOffsetY: pinTooltipOffset(slot.kind),
          floatingSanctum: ch === 7,
        }),
      );
    }
  }

  // Chapter 8: Central Crucible Forgespire (3 ascending stages)
  const [s81x, s81z] = polarToXZ(230, 1.72); // Sanctum Light Bridge landing terrace
  const [s82x, s82z] = polarToXZ(318, 1.18); // Mid-Spire Crucible balcony
  const ch8Specs: readonly { id: string; idx: number; kind: OverworldPinKind; pos: Vec3Tuple }[] = [
    { id: '8-1', idx: 1, kind: 'gear', pos: [s81x, 1.66, s81z] },
    { id: '8-2', idx: 2, kind: 'boss', pos: [s82x, 2.46, s82z] },
    { id: '8-3', idx: 3, kind: 'crown', pos: [0, 3.28, 0] },
  ];

  for (const spec of ch8Specs) {
    pins.push(
      Object.freeze({
        stageId: spec.id,
        chapter: 8,
        indexInChapter: spec.idx,
        kind: spec.kind,
        position: spec.pos,
        halfExtents: pinHalfExtents(spec.kind),
        tooltipOffsetY: pinTooltipOffset(spec.kind),
        floatingSanctum: false,
      }),
    );
  }

  return Object.freeze(pins);
}

export const STAGE_PIN_LAYOUTS: readonly StagePinLayout[] = buildAllStagePins();

export const STAGE_PIN_BY_ID: ReadonlyMap<string, StagePinLayout> = new Map(
  STAGE_PIN_LAYOUTS.map((p) => [p.stageId, p]),
);

/**
 * Chapter focus camera presets (target, yaw, pitch, distance).
 * Yaw = 0 puts the camera on +Z looking toward -Z (South -> North);
 * positive yaw rotates camera counter-clockwise around Y when viewed from above.
 */
function buildChapterCameraPresets(): Readonly<Record<CampaignChapterId, CameraPreset>> {
  const presets = {} as Record<CampaignChapterId, CameraPreset>;
  for (const zone of BIOME_ZONES) {
    if (zone.chapter === 8) {
      presets[8] = Object.freeze({
        target: [0, 2.15, 0] as const,
        yaw: 0.25,
        pitch: (38 * Math.PI) / 180,
        distance: 9.2,
      });
      continue;
    }
    // Look from slightly outside the biome inward so both the biome landmark and the Central Spire frame together.
    const rad = (zone.angleDeg * Math.PI) / 180;
    // Camera eye direction from target is (+sin(yaw), +cos(yaw)) horizontally in our orbit convention:
    // eye = target + [sin(yaw)*cos(pitch), sin(pitch), cos(yaw)*cos(pitch)] * distance
    // Outward vector from center is (cos(rad), -sin(rad)), so atan2(cos(rad), -sin(rad)) aims camera from outside looking inward!
    const outwardYaw = Math.atan2(Math.cos(rad), -Math.sin(rad));
    const isSanctum = zone.chapter === 7;
    presets[zone.chapter] = Object.freeze({
      target: [
        zone.center[0] * 0.92,
        zone.baseY + (isSanctum ? 0.55 : 0.42),
        zone.center[2] * 0.92,
      ] as const,
      yaw: outwardYaw + 0.16,
      pitch: ((isSanctum ? 36 : 44) * Math.PI) / 180,
      distance: isSanctum ? 8.8 : 8.4,
    });
  }
  return Object.freeze(presets);
}

export const CHAPTER_CAMERA_PRESETS: Readonly<Record<CampaignChapterId, CameraPreset>> =
  buildChapterCameraPresets();

/**
 * 7 converging glowing Æmber conduit paths sweeping from each biome into the Central Forgespire base.
 */
export const AEMBER_CONDUIT_PATHS: readonly (readonly Vec3Tuple[])[] = Object.freeze(
  BIOME_ZONES.filter((z) => z.chapter <= 7).map((zone) => {
    const startR = zone.chapter === 7 ? 3.55 : 3.75;
    const midR = 2.55;
    const endR = 1.42;
    const [sx, sz] = polarToXZ(zone.angleDeg, startR);
    const [mx, mz] = polarToXZ(zone.angleDeg + 7, midR);
    const [ex, ez] = polarToXZ(zone.angleDeg + 2, endR);
    const startY = zone.chapter === 7 ? 0.2 : Math.min(0.42, zone.baseY + 0.04);
    const midY = 0.22;
    const endY = 0.42;
    return Object.freeze([
      [sx, startY, sz] as const,
      [mx, midY, mz] as const,
      [ex, endY, ez] as const,
    ]);
  }),
);

/**
 * Graceful golden Sanctum Light Bridge curve arching from the floating Sanctum island (Ch7)
 * directly onto the Central Forgespire lower landing plaza (Stage 8-1).
 */
export const SANCTUM_BRIDGE_PATH: readonly Vec3Tuple[] = Object.freeze(
  (() => {
    const sanctum = BIOME_BY_CHAPTER[7];
    const stage81 = STAGE_PIN_BY_ID.get('8-1')!;
    const p0: Vec3Tuple = [
      sanctum.center[0] * 0.72,
      sanctum.baseY + 0.1,
      sanctum.center[2] * 0.72,
    ];
    const p3: Vec3Tuple = [stage81.position[0], stage81.position[1] - 0.04, stage81.position[2]];
    const pts: Vec3Tuple[] = [];
    const steps = 10;
    for (let i = 0; i <= steps; i += 1) {
      const t = i / steps;
      const arch = Math.sin(t * Math.PI) * 0.42;
      pts.push([
        p0[0] + (p3[0] - p0[0]) * t,
        p0[1] + (p3[1] - p0[1]) * t + arch,
        p0[2] + (p3[2] - p0[2]) * t,
      ] as const);
    }
    return pts;
  })(),
);

/**
 * Consecutive stage trail polylines connecting all 52 stages in campaign order:
 * intra-chapter segments (1-1..1-7, ..., 7-1..7-7, 8-1..8-3) and inter-chapter causeways.
 */
export function buildStageRoadPaths(): readonly (readonly Vec3Tuple[])[] {
  const paths: (readonly Vec3Tuple[])[] = [];
  for (let i = 0; i < STAGE_PIN_LAYOUTS.length - 1; i += 1) {
    const a = STAGE_PIN_LAYOUTS[i]!;
    const b = STAGE_PIN_LAYOUTS[i + 1]!;
    // Skip raw straight line from 6-7 (sunken Dis) to 7-1 (sky Sanctum) — replaced with graceful rising arc.
    const sameChapter = a.chapter === b.chapter;
    const isSanctumBridge = a.stageId === '7-7' && b.stageId === '8-1';
    if (isSanctumBridge) continue; // Handled visually by the golden Sanctum Light Bridge!

    const p0 = a.position;
    const p1 = b.position;
    const midX = (p0[0] + p1[0]) * 0.5;
    const midZ = (p0[2] + p1[2]) * 0.5;
    const arcLift = sameChapter ? 0.03 : a.chapter === 6 && b.chapter === 7 ? 0.55 : 0.14;
    const midY = (p0[1] + p1[1]) * 0.5 + arcLift;

    const seg: Vec3Tuple[] = [];
    const steps = sameChapter ? 5 : 8;
    for (let s = 0; s <= steps; s += 1) {
      const t = s / steps;
      const omt = 1 - t;
      // Quadratic Bezier for silky curved miniature footpaths
      const x = omt * omt * p0[0] + 2 * omt * t * midX + t * t * p1[0];
      const y = omt * omt * p0[1] + 2 * omt * t * midY + t * t * p1[1] + 0.025;
      const z = omt * omt * p0[2] + 2 * omt * t * midZ + t * t * p1[2];
      seg.push([x, y, z] as const);
    }
    paths.push(Object.freeze(seg));
  }
  return Object.freeze(paths);
}

export const STAGE_ROAD_PATHS: readonly (readonly Vec3Tuple[])[] = buildStageRoadPaths();

/**
 * Deterministic biome decorative prop transforms generated solely via `rng.create` forks.
 * Keeps every prop clear of stage pins so pins stay visually unmistakable and easily clickable.
 */
function buildBiomeProps(): BiomePropPlacement {
  const root = rng.create('crownforge-overworld-props-v1');

  function clearOfPins(x: number, z: number, minDist = 0.62): boolean {
    for (const pin of STAGE_PIN_LAYOUTS) {
      if (pin.floatingSanctum) continue;
      const dx = pin.position[0] - x;
      const dz = pin.position[2] - z;
      if (dx * dx + dz * dz < minDist * minDist) return false;
    }
    return true;
  }

  // Ch1 Untamed Nepenthe trees & cyan glowing mushrooms
  const untamed = BIOME_BY_CHAPTER[1];
  const treeRng = root.fork('untamed-trees');
  const nepentheTrees: PropTransform[] = [];
  for (let attempt = 0; attempt < 48 && nepentheTrees.length < 11; attempt += 1) {
    const a = treeRng.range(0, Math.PI * 2);
    const r = treeRng.range(0.55, 1.95);
    const x = untamed.center[0] + Math.cos(a) * r;
    const z = untamed.center[2] + Math.sin(a) * r;
    if (Math.hypot(x, z) > 7.8 || !clearOfPins(x, z, 0.58)) continue;
    const s = treeRng.range(0.78, 1.28);
    nepentheTrees.push({
      pos: [x, untamed.baseY + 0.04, z],
      rotY: treeRng.range(0, Math.PI * 2),
      scale: [s, s * treeRng.range(0.9, 1.18), s],
    });
  }

  const mushRng = root.fork('untamed-mushrooms');
  const glowMushrooms: PropTransform[] = [];
  for (let attempt = 0; attempt < 40 && glowMushrooms.length < 12; attempt += 1) {
    const a = mushRng.range(0, Math.PI * 2);
    const r = mushRng.range(0.3, 1.85);
    const x = untamed.center[0] + Math.cos(a) * r;
    const z = untamed.center[2] + Math.sin(a) * r;
    if (Math.hypot(x, z) > 7.75 || !clearOfPins(x, z, 0.44)) continue;
    const s = mushRng.range(0.7, 1.35);
    glowMushrooms.push({
      pos: [x, untamed.baseY + 0.05, z],
      rotY: mushRng.range(0, Math.PI * 2),
      scale: [s, s, s],
    });
  }

  // Ch2 Brobnar jagged crag rocks
  const brobnar = BIOME_BY_CHAPTER[2];
  const cragRng = root.fork('brobnar-rocks');
  const cragRocks: PropTransform[] = [];
  for (let attempt = 0; attempt < 44 && cragRocks.length < 10; attempt += 1) {
    const a = cragRng.range(0, Math.PI * 2);
    const r = cragRng.range(0.85, 1.95);
    const x = brobnar.center[0] + Math.cos(a) * r;
    const z = brobnar.center[2] + Math.sin(a) * r;
    if (Math.hypot(x, z) > 7.8 || !clearOfPins(x, z, 0.58)) continue;
    const sx = cragRng.range(0.72, 1.28);
    const sy = cragRng.range(0.8, 1.55);
    cragRocks.push({
      pos: [x, brobnar.baseY + 0.02, z],
      rotY: cragRng.range(0, Math.PI * 2),
      scale: [sx, sy, sx * cragRng.range(0.8, 1.15)],
    });
  }

  // Ch3 Shadows crooked thief towers & violet dock lanterns
  const shadows = BIOME_BY_CHAPTER[3];
  const shadowRng = root.fork('shadows-port');
  const shadowTowers: PropTransform[] = [
    {
      pos: [shadows.center[0] - 0.18, shadows.baseY + 0.06, shadows.center[2] - 0.12],
      rotY: 0.45,
      scale: [1.05, 1.18, 1.05],
      tiltZ: 0.08,
    },
    {
      pos: [shadows.center[0] + 0.55, shadows.baseY + 0.04, shadows.center[2] + 0.34],
      rotY: 2.1,
      scale: [0.82, 0.92, 0.82],
      tiltX: -0.07,
    },
    {
      pos: [shadows.center[0] - 0.58, shadows.baseY + 0.04, shadows.center[2] + 0.52],
      rotY: 4.3,
      scale: [0.76, 0.84, 0.76],
      tiltZ: -0.09,
    },
  ];

  const shadowLanterns: PropTransform[] = [];
  for (let attempt = 0; attempt < 36 && shadowLanterns.length < 9; attempt += 1) {
    const a = shadowRng.range(0, Math.PI * 2);
    const r = shadowRng.range(0.65, 1.85);
    const x = shadows.center[0] + Math.cos(a) * r;
    const z = shadows.center[2] + Math.sin(a) * r;
    if (Math.hypot(x, z) > 7.75 || !clearOfPins(x, z, 0.45)) continue;
    shadowLanterns.push({
      pos: [x, shadows.baseY + 0.05, z],
      rotY: shadowRng.range(0, Math.PI * 2),
      scale: [1, shadowRng.range(0.88, 1.18), 1],
    });
  }

  // Ch5 Mars crimson geodesic biodomes (1 hero dome + 2 smaller flank domes)
  const mars = BIOME_BY_CHAPTER[5];
  const marsDomes: PropTransform[] = [
    { pos: [mars.center[0] + 0.1, mars.baseY + 0.06, mars.center[2] - 0.05], rotY: 0.2, scale: [1.15, 1.15, 1.15] },
    { pos: [mars.center[0] - 0.78, mars.baseY + 0.05, mars.center[2] + 0.45], rotY: 1.4, scale: [0.68, 0.68, 0.68] },
    { pos: [mars.center[0] + 0.72, mars.baseY + 0.05, mars.center[2] + 0.62], rotY: 2.8, scale: [0.58, 0.58, 0.58] },
  ];

  // Ch6 Dis jagged obsidian fangs encircling the abyssal rift
  const dis = BIOME_BY_CHAPTER[6];
  const disRng = root.fork('dis-fangs');
  const disFangs: PropTransform[] = [];
  for (let attempt = 0; attempt < 48 && disFangs.length < 11; attempt += 1) {
    const a = disRng.range(0, Math.PI * 2);
    const r = disRng.range(0.75, 1.9);
    const x = dis.center[0] + Math.cos(a) * r;
    const z = dis.center[2] + Math.sin(a) * r;
    if (Math.hypot(x, z) > 7.8 || !clearOfPins(x, z, 0.54)) continue;
    const s = disRng.range(0.75, 1.35);
    disFangs.push({
      pos: [x, dis.baseY + 0.02, z],
      rotY: a + Math.PI * 0.5,
      scale: [s, s * disRng.range(0.95, 1.55), s],
      tiltX: disRng.range(-0.22, 0.22),
      tiltZ: disRng.range(-0.22, 0.22),
    });
  }

  return Object.freeze({
    nepentheTrees: Object.freeze(nepentheTrees),
    glowMushrooms: Object.freeze(glowMushrooms),
    cragRocks: Object.freeze(cragRocks),
    shadowLanterns: Object.freeze(shadowLanterns),
    shadowTowers: Object.freeze(shadowTowers),
    disFangs: Object.freeze(disFangs),
    marsDomes: Object.freeze(marsDomes),
  });
}

export const BIOME_PROPS: BiomePropPlacement = buildBiomeProps();
