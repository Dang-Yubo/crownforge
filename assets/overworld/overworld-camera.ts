import type { GameHost } from '@forgeax/engine/app';
import type { AssetRegistry } from '@forgeax/engine/assets-runtime';
import { defineSystem, Time, Update, type EntityHandle, type System, type World } from '@forgeax/engine/ecs';
import { INPUT_SNAPSHOT_RESOURCE_KEY } from '@forgeax/engine/input';
import { box3, easing, mat4, quat, ray, rng, vec2, vec3 } from '@forgeax/engine/math';
import { viewportToWorld } from '@forgeax/engine/picking';
import {
  Camera,
  DepthOfField,
  DepthOfFieldQualityValue,
  DepthOfFieldSideValue,
  Outline,
  OutlineOcclusionValue,
} from '@forgeax/engine/render';
import { PropagateTransforms, setTransformLookAt, Transform } from '@forgeax/engine/scene';
import { defineState, inState, type StateToken } from '@forgeax/engine/state';
import type { AssetHandle } from '@forgeax/engine/types';
import {
  OVERWORLD_PORT_CHANNEL,
  type CampaignChapterId,
  type GameScreenId,
  type OverworldNodeState,
  type OverworldToUiMsg,
} from '../shared/campaign-contracts.ts';
import {
  BIOME_BY_CHAPTER,
  CAMERA_MAX_DISTANCE,
  CAMERA_MAX_PITCH,
  CAMERA_MIN_DISTANCE,
  CAMERA_MIN_PITCH,
  CAMERA_PAN_LIMIT_RADIUS,
  CHAPTER_CAMERA_PRESETS,
  DEFAULT_OVERVIEW_CAMERA,
  STAGE_PIN_BY_ID,
  STAGE_PIN_LAYOUTS,
  type CameraPreset,
  type StagePinLayout,
  type Vec3Tuple,
} from './overworld-layout.ts';

/**
 * Module-level typed screen state machine (`menu` | `overworld3d` | `battle`), starting in `menu`.
 * Cached on a Symbol so Vite HMR reloads never collide with `state-already-defined`.
 * Note: DevKit already installs `statePlugin()`; NEVER install a duplicate instance.
 */
const GAME_SCREEN_STATE_SYM = Symbol.for('crownforge.GameScreenState');
type GameScreenStateToken = StateToken<'GameScreenState', GameScreenId>;
const stateGlobal = globalThis as Record<symbol, GameScreenStateToken | undefined>;
export const GameScreenState: GameScreenStateToken =
  stateGlobal[GAME_SCREEN_STATE_SYM] ??
  (stateGlobal[GAME_SCREEN_STATE_SYM] = defineState(
    'GameScreenState',
    ['menu', 'overworld3d', 'battle'] as const,
  ));

export interface StagePinEntityRecord {
  readonly layout: StagePinLayout;
  readonly entity: EntityHandle;
  readonly baseScale: number;
  state: OverworldNodeState;
  stars: number;
}

export interface OverworldAnimatedHandles {
  readonly logosRings?: EntityHandle;
  readonly marsSaucer?: EntityHandle;
  readonly marsBeam?: EntityHandle;
  readonly sanctumGroup?: EntityHandle;
  readonly crownHalo?: EntityHandle;
}

export interface OverworldParticleField {
  readonly meshHandle: AssetHandle<'mesh'>;
  readonly count: number;
  readonly positions: Float32Array;
  readonly colors: Float32Array;
  readonly basePositions: Float32Array;
  readonly baseColors: Float32Array;
  readonly phases: Float32Array;
  readonly speeds: Float32Array;
  readonly radii: Float32Array;
  readonly heights: Float32Array;
  readonly kinds: Uint8Array; // 0=spire ember, 1=untamed firefly, 2=brobnar spark, 3=shadows wisp, 4=dis ember, 5=sanctum mote
}

export interface OverworldControllerOptions {
  readonly world: World;
  readonly assets: AssetRegistry;
  readonly host?: GameHost;
  readonly cameraEntity: EntityHandle;
  readonly pins: readonly StagePinEntityRecord[];
  readonly animated: OverworldAnimatedHandles;
  readonly particles: OverworldParticleField;
  readonly getScreen: () => GameScreenId;
  readonly postUi: (msg: OverworldToUiMsg) => void;
}

export interface OverworldCameraSnapshot {
  readonly activeChapter: CampaignChapterId;
  readonly hoveredStageId: string | null;
  readonly selectedStageId: string | null;
  readonly cameraZoom: number;
  readonly cameraTarget: Vec3Tuple;
  readonly cameraYaw: number;
  readonly cameraPitch: number;
}

export interface OverworldController {
  readonly cameraSystem: System<readonly []>;
  readonly pickAndFxSystem: System<readonly []>;
  focusChapter(chapter: CampaignChapterId): void;
  focusStage(stageId: string): void;
  resetCamera(): void;
  snapToCurrent(): void;
  clearHoverAndOutline(): void;
  disablePostEffects(): void;
  enablePostEffects(): void;
  getSnapshot(): OverworldCameraSnapshot;
  emitState(): void;
}

const CLICK_DRAG_SLOP_PX = 6;
const UP_AXIS = vec3.create(0, 1, 0);

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapAngleDelta(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

function clampBoardTarget(target: Float32Array): void {
  const x = target[0] ?? 0;
  const z = target[2] ?? 0;
  const r = Math.hypot(x, z);
  if (r > CAMERA_PAN_LIMIT_RADIUS && r > 1e-6) {
    const s = CAMERA_PAN_LIMIT_RADIUS / r;
    target[0] = x * s;
    target[2] = z * s;
  }
  target[1] = clamp(target[1] ?? 0.5, 0.15, 3.2);
}

function computeOrbitEye(
  out: Float32Array,
  target: ArrayLike<number>,
  yaw: number,
  pitch: number,
  distance: number,
): void {
  const cosPitch = Math.cos(pitch);
  out[0] = (target[0] ?? 0) + Math.sin(yaw) * cosPitch * distance;
  out[1] = (target[1] ?? 0) + Math.sin(pitch) * distance;
  out[2] = (target[2] ?? 0) + Math.cos(yaw) * cosPitch * distance;
}

function intersectHorizontalPlane(
  out: Float32Array,
  r: ray.RayLike,
  planeY: number,
): boolean {
  const oy = r[1] ?? 0;
  const dy = r[4] ?? 0;
  if (Math.abs(dy) < 1e-5) return false;
  const t = (planeY - oy) / dy;
  if (t <= 0 || t > 250) return false;
  out[0] = (r[0] ?? 0) + (r[3] ?? 0) * t;
  out[1] = planeY;
  out[2] = (r[2] ?? 0) + (r[5] ?? 0) * t;
  return true;
}

function nearestChapterToTarget(tx: number, tz: number, ty: number): CampaignChapterId {
  if (Math.hypot(tx, tz) < 2.25) return 8;
  let best: CampaignChapterId = 1;
  let bestDistSq = Infinity;
  for (let ch = 1 as CampaignChapterId; ch <= 8; ch = (ch + 1) as CampaignChapterId) {
    const z = BIOME_BY_CHAPTER[ch];
    const dx = z.center[0] - tx;
    const dz = z.center[2] - tz;
    const dy = (z.baseY - ty) * 0.7;
    const dSq = dx * dx + dz * dz + dy * dy;
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = ch;
    }
  }
  return best;
}

/**
 * Deterministically initializes the 160-particle soft additive Points buffer across all diorama biomes.
 */
export function createOverworldParticleField(
  meshHandle: AssetHandle<'mesh'>,
  count: number,
  positions: Float32Array,
  colors: Float32Array,
): OverworldParticleField {
  const r = rng.create('crownforge-overworld-particles-v1');
  const basePositions = new Float32Array(count * 3);
  const baseColors = new Float32Array(count * 4);
  const phases = new Float32Array(count);
  const speeds = new Float32Array(count);
  const radii = new Float32Array(count);
  const heights = new Float32Array(count);
  const kinds = new Uint8Array(count);

  const untamed = BIOME_BY_CHAPTER[1].center;
  const brobnar = BIOME_BY_CHAPTER[2].center;
  const shadows = BIOME_BY_CHAPTER[3].center;
  const dis = BIOME_BY_CHAPTER[6].center;
  const sanctum = BIOME_BY_CHAPTER[7].center;

  for (let i = 0; i < count; i += 1) {
    let kind = 0;
    let cx = 0;
    let cy = 0.6;
    let cz = 0;
    let rad = 1.2;
    let heightSpan = 3.8;
    let cr = 1.0;
    let cg = 0.74;
    let cb = 0.22;

    if (i < 55) {
      // Golden Central Forgespire embers
      kind = 0;
      cx = 0;
      cy = 0.55;
      cz = 0;
      rad = r.range(0.35, 2.05);
      heightSpan = r.range(2.8, 4.1);
      cr = 1.15;
      cg = r.range(0.62, 0.92);
      cb = 0.16;
    } else if (i < 85) {
      // Emerald/cyan Untamed fireflies
      kind = 1;
      cx = untamed[0];
      cy = untamed[1] + 0.25;
      cz = untamed[2];
      rad = r.range(0.25, 1.9);
      heightSpan = r.range(0.45, 1.15);
      cr = 0.18;
      cg = 1.1;
      cb = r.range(0.65, 1.0);
    } else if (i < 110) {
      // Volcanic Brobnar sparks
      kind = 2;
      cx = brobnar[0];
      cy = brobnar[1] + 0.95;
      cz = brobnar[2];
      rad = r.range(0.15, 1.2);
      heightSpan = r.range(1.2, 2.3);
      cr = 1.3;
      cg = r.range(0.28, 0.58);
      cb = 0.08;
    } else if (i < 130) {
      // Violet Shadows wisps
      kind = 3;
      cx = shadows[0];
      cy = shadows[1] + 0.35;
      cz = shadows[2];
      rad = r.range(0.2, 1.65);
      heightSpan = r.range(0.6, 1.45);
      cr = 0.72;
      cg = 0.28;
      cb = 1.25;
    } else if (i < 145) {
      // Crimson-magenta Dis abyssal sparks
      kind = 4;
      cx = dis[0];
      cy = dis[1] + 0.2;
      cz = dis[2];
      rad = r.range(0.2, 1.6);
      heightSpan = r.range(0.9, 1.9);
      cr = 1.25;
      cg = 0.14;
      cb = 0.52;
    } else {
      // Radiant sky-gold Sanctum motes
      kind = 5;
      cx = sanctum[0];
      cy = sanctum[1] - 0.55;
      cz = sanctum[2];
      rad = r.range(0.35, 1.95);
      heightSpan = r.range(1.1, 2.2);
      cr = 0.95;
      cg = 0.92;
      cb = 1.25;
    }

    kinds[i] = kind;
    phases[i] = r.range(0, Math.PI * 2);
    speeds[i] = r.range(0.22, 0.56);
    radii[i] = rad;
    heights[i] = heightSpan;

    const i3 = i * 3;
    basePositions[i3] = cx;
    basePositions[i3 + 1] = cy;
    basePositions[i3 + 2] = cz;

    const i4 = i * 4;
    baseColors[i4] = cr;
    baseColors[i4 + 1] = cg;
    baseColors[i4 + 2] = cb;
    baseColors[i4 + 3] = 0.85;

    positions[i3] = cx + Math.cos(phases[i]!) * rad;
    positions[i3 + 1] = cy;
    positions[i3 + 2] = cz + Math.sin(phases[i]!) * rad;
    colors[i4] = cr;
    colors[i4 + 1] = cg;
    colors[i4 + 2] = cb;
    colors[i4 + 3] = 0.6;
  }

  return {
    meshHandle,
    count,
    positions,
    colors,
    basePositions,
    baseColors,
    phases,
    speeds,
    radii,
    heights,
    kinds,
  };
}

/**
 * Worker-safe tabletop diorama camera controller, stage-pin raycast picker,
 * ambient animation driver, and soft-sprite particle updater.
 * All systems are gated via `runIf: inState(GameScreenState, 'overworld3d')`.
 */
export function createOverworldController(options: OverworldControllerOptions): OverworldController {
  const { world, assets, host, cameraEntity, pins, animated, particles, getScreen, postUi } = options;

  // Live & goal orbit state
  const target = vec3.create(
    DEFAULT_OVERVIEW_CAMERA.target[0],
    DEFAULT_OVERVIEW_CAMERA.target[1],
    DEFAULT_OVERVIEW_CAMERA.target[2],
  );
  const goalTarget = vec3.create(
    DEFAULT_OVERVIEW_CAMERA.target[0],
    DEFAULT_OVERVIEW_CAMERA.target[1],
    DEFAULT_OVERVIEW_CAMERA.target[2],
  );
  const eye = vec3.create();
  let yaw = DEFAULT_OVERVIEW_CAMERA.yaw;
  let goalYaw = DEFAULT_OVERVIEW_CAMERA.yaw;
  let pitch = DEFAULT_OVERVIEW_CAMERA.pitch;
  let goalPitch = DEFAULT_OVERVIEW_CAMERA.pitch;
  let distance = DEFAULT_OVERVIEW_CAMERA.distance;
  let goalDistance = DEFAULT_OVERVIEW_CAMERA.distance;

  // Focus flight interpolation state (`easing.cubicInOut`)
  interface FlightState {
    readonly fromTarget: Vec3Tuple;
    readonly toTarget: Vec3Tuple;
    readonly fromYaw: number;
    readonly deltaYaw: number;
    readonly fromPitch: number;
    readonly toPitch: number;
    readonly fromDist: number;
    readonly toDist: number;
    readonly duration: number;
    elapsed: number;
  }
  let flight: FlightState | null = null;

  // Ground-plane drag & click-slop state
  let isLeftDragging = false;
  let dragTravelPx = 0;
  let prevMouseX = 0;
  let prevMouseY = 0;
  let dragPlaneY = 0.35;
  const dragAnchorWorld = vec3.create();
  let pendingClickPos: { x: number; y: number } | null = null;

  // Selection & hover state
  let activeChapter: CampaignChapterId = 1;
  let hoveredStageId: string | null = null;
  let selectedStageId: string | null = null;
  let lastHoverScreenX = -9999;
  let lastHoverScreenY = -9999;
  let lastStateEmitZoom = -1;
  let lastStateEmitChapter: CampaignChapterId = 1;
  let sanctumFloatOffsetY = 0;

  // Reusable scratch math buffers (zero per-frame allocations)
  const scratchView = mat4.create();
  const scratchProj = mat4.create();
  const scratchVP = mat4.create();
  const scratchEye = vec3.create();
  const scratchRay = ray.create(new Float32Array(6));
  const scratchPlaneHit = vec3.create();
  const scratchAnchor3 = vec3.create();
  const scratchScreen2 = vec2.create();
  const scratchQuat = quat.create();
  const pinAabb = box3.create();

  function getViewport(): { width: number; height: number } {
    const size = host?.drawingBufferSize?.();
    if (size && size.width > 0 && size.height > 0) {
      return { width: size.width, height: size.height };
    }
    return { width: 1280, height: 720 };
  }

  function getCameraFovAndClip(): { fov: number; near: number; far: number } {
    const camRes = world.get(cameraEntity, Camera);
    if (!camRes.ok) return { fov: Math.PI / 4, near: 0.1, far: 200 };
    return {
      fov: camRes.value.fov > 0 ? camRes.value.fov : Math.PI / 4,
      near: camRes.value.near > 0 ? camRes.value.near : 0.1,
      far: camRes.value.far > 1 ? camRes.value.far : 200,
    };
  }

  function startFlight(preset: CameraPreset, duration = 0.82): void {
    const clampedPitch = clamp(preset.pitch, CAMERA_MIN_PITCH, CAMERA_MAX_PITCH);
    const clampedDist = clamp(preset.distance, CAMERA_MIN_DISTANCE, CAMERA_MAX_DISTANCE);
    flight = {
      fromTarget: [target[0] ?? 0, target[1] ?? 0.5, target[2] ?? 0],
      toTarget: preset.target,
      fromYaw: yaw,
      deltaYaw: wrapAngleDelta(yaw, preset.yaw),
      fromPitch: pitch,
      toPitch: clampedPitch,
      fromDist: distance,
      toDist: clampedDist,
      duration: Math.max(0.15, duration),
      elapsed: 0,
    };
  }

  function syncOutline(): void {
    const entities: EntityHandle[] = [];
    if (hoveredStageId !== null) {
      const rec = pins.find((p) => p.layout.stageId === hoveredStageId);
      if (rec) entities.push(rec.entity);
    }
    if (selectedStageId !== null && selectedStageId !== hoveredStageId) {
      const rec = pins.find((p) => p.layout.stageId === selectedStageId);
      if (rec) entities.push(rec.entity);
    }
    if (!world.hasComponent(cameraEntity, Outline)) return;
    world
      .set(cameraEntity, Outline, {
        entities,
        visibleColor: [1.0, 0.85, 0.28],
        hiddenColor: [0.95, 0.62, 0.14],
        width: entities.length > 0 ? 3 : 0,
        occlusion: OutlineOcclusionValue.all,
      })
      .unwrap();
  }

  function emitState(): void {
    const zoomNorm = Number(
      clamp(
        1 - (distance - CAMERA_MIN_DISTANCE) / (CAMERA_MAX_DISTANCE - CAMERA_MIN_DISTANCE),
        0,
        1,
      ).toFixed(3),
    );
    lastStateEmitZoom = zoomNorm;
    lastStateEmitChapter = activeChapter;
    postUi({
      channel: OVERWORLD_PORT_CHANNEL,
      kind: 'state',
      screen: getScreen(),
      activeChapter,
      hoveredStageId,
      selectedStageId,
      cameraZoom: zoomNorm,
    });
  }

  function applyCameraPose(): void {
    computeOrbitEye(eye, target, yaw, pitch, distance);
    setTransformLookAt(world, cameraEntity, eye, target, UP_AXIS).unwrap();
    if (world.hasComponent(cameraEntity, DepthOfField)) {
      const focusDist = Math.max(2.0, vec3.distance(eye, target));
      world
        .set(cameraEntity, DepthOfField, {
          focusDistance: focusDist,
          fStop: 2.8,
          sensorHeight: 0.024,
          maxRadiusPixels: 7.5,
          quality: DepthOfFieldQualityValue.medium,
          blurSide: DepthOfFieldSideValue.both,
        })
        .unwrap();
    }
  }

  function enablePostEffects(): void {
    const focusDist = Math.max(2.0, distance);
    if (world.hasComponent(cameraEntity, DepthOfField)) {
      world
        .set(cameraEntity, DepthOfField, {
          focusDistance: focusDist,
          fStop: 2.8,
          sensorHeight: 0.024,
          maxRadiusPixels: 7.5,
          quality: DepthOfFieldQualityValue.medium,
          blurSide: DepthOfFieldSideValue.both,
        })
        .unwrap();
    } else {
      world
        .addComponent(cameraEntity, {
          component: DepthOfField,
          data: {
            focusDistance: focusDist,
            fStop: 2.8,
            sensorHeight: 0.024,
            maxRadiusPixels: 7.5,
            quality: DepthOfFieldQualityValue.medium,
            blurSide: DepthOfFieldSideValue.both,
          },
        })
        .unwrap();
    }
    if (!world.hasComponent(cameraEntity, Outline)) {
      world
        .addComponent(cameraEntity, {
          component: Outline,
          data: {
            entities: [],
            visibleColor: [1.0, 0.85, 0.28],
            hiddenColor: [0.95, 0.62, 0.14],
            width: 0,
            occlusion: OutlineOcclusionValue.all,
          },
        })
        .unwrap();
    }
    syncOutline();
  }

  function disablePostEffects(): void {
    if (world.hasComponent(cameraEntity, DepthOfField)) {
      world.set(cameraEntity, DepthOfField, { maxRadiusPixels: 0 }).unwrap();
    }
    if (world.hasComponent(cameraEntity, Outline)) {
      world.set(cameraEntity, Outline, { entities: [], width: 0 }).unwrap();
    }
  }

  function clearHoverAndOutline(): void {
    const hadHover = hoveredStageId !== null;
    hoveredStageId = null;
    isLeftDragging = false;
    pendingClickPos = null;
    syncOutline();
    if (hadHover) {
      postUi({
        channel: OVERWORLD_PORT_CHANNEL,
        kind: 'node-hovered',
        stageId: null,
        screenX: 0,
        screenY: 0,
      });
    }
  }

  function castPinRay(worldRay: ray.RayLike): StagePinEntityRecord | null {
    let best: StagePinEntityRecord | null = null;
    let bestT = Infinity;
    for (const rec of pins) {
      const p = rec.layout.position;
      const h = rec.layout.halfExtents;
      const yOff = rec.layout.floatingSanctum ? sanctumFloatOffsetY : 0;
      const cy = p[1] + yOff + h[1] * 0.85;
      pinAabb[0] = p[0] - h[0];
      pinAabb[1] = cy - h[1];
      pinAabb[2] = p[2] - h[2];
      pinAabb[3] = p[0] + h[0];
      pinAabb[4] = cy + h[1];
      pinAabb[5] = p[2] + h[2];
      const hit = ray.rayAabbIntersects(worldRay, pinAabb);
      if (hit.hit && hit.tmin < bestT) {
        bestT = hit.tmin;
        best = rec;
      }
    }
    return best;
  }

  function projectPinAnchor(
    rec: StagePinEntityRecord,
    vpW: number,
    vpH: number,
  ): { x: number; y: number; visible: boolean } {
    const { fov, near, far } = getCameraFovAndClip();
    const aspect = vpW / Math.max(1, vpH);
    mat4.computeViewProj(scratchVP, eye, target, UP_AXIS, fov, aspect, near, far);
    const p = rec.layout.position;
    const yOff = rec.layout.floatingSanctum ? sanctumFloatOffsetY : 0;
    scratchAnchor3[0] = p[0];
    scratchAnchor3[1] = p[1] + yOff + rec.layout.tooltipOffsetY;
    scratchAnchor3[2] = p[2];
    const res = ray.worldToScreen(scratchScreen2, scratchAnchor3, scratchVP, vpW, vpH);
    return {
      x: Math.round(scratchScreen2[0] ?? 0),
      y: Math.round(scratchScreen2[1] ?? 0),
      visible: !res.behind,
    };
  }

  // System 1 (before PropagateTransforms): tabletop camera input, smooth damping, focus flight & diorama animation
  const cameraSystem = defineSystem({
    name: 'crownforge/overworld-camera',
    before: [PropagateTransforms],
    queries: [],
    runIf: inState(GameScreenState, 'overworld3d'),
    fn: () => {
      const timeRes = world.getResource(Time);
      const dt = clamp(timeRes.delta, 0, 0.1);
      const elapsed = timeRes.elapsed;
      const vp = getViewport();
      const { fov, near, far } = getCameraFovAndClip();
      const aspect = vp.width / Math.max(1, vp.height);

      // 1) Read Worker-safe InputSnapshot
      if (world.hasResource(INPUT_SNAPSHOT_RESOURCE_KEY)) {
        const snap = world.getResource(INPUT_SNAPSHOT_RESOURCE_KEY);
        const kb = snap.keyboard;
        const mouse = snap.mouse;
        const mPos = mouse.position;

        // Keyboard Q / E orbit
        const orbitLeft = kb.down('q') || kb.down('Q') || kb.downCode('KeyQ');
        const orbitRight = kb.down('e') || kb.down('E') || kb.downCode('KeyE');
        if (orbitLeft || orbitRight) {
          flight = null;
          const dir = (orbitLeft ? 1 : 0) - (orbitRight ? 1 : 0);
          goalYaw += dir * 1.45 * dt;
        }

        // Keyboard WASD / Arrow keys camera-relative board pan
        const moveF =
          (kb.down('w') || kb.down('W') || kb.downCode('KeyW') || kb.downCode('ArrowUp') ? 1 : 0) -
          (kb.down('s') || kb.down('S') || kb.downCode('KeyS') || kb.downCode('ArrowDown') ? 1 : 0);
        const moveR =
          (kb.down('d') || kb.down('D') || kb.downCode('KeyD') || kb.downCode('ArrowRight') ? 1 : 0) -
          (kb.down('a') || kb.down('A') || kb.downCode('KeyA') || kb.downCode('ArrowLeft') ? 1 : 0);
        if (moveF !== 0 || moveR !== 0) {
          flight = null;
          const len = Math.hypot(moveF, moveR) || 1;
          const nf = moveF / len;
          const nr = moveR / len;
          const panSpeed = distance * 0.65 * dt;
          const fwdX = -Math.sin(yaw);
          const fwdZ = -Math.cos(yaw);
          const rightX = Math.cos(yaw);
          const rightZ = -Math.sin(yaw);
          goalTarget[0] = (goalTarget[0] ?? 0) + (fwdX * nf + rightX * nr) * panSpeed;
          goalTarget[2] = (goalTarget[2] ?? 0) + (fwdZ * nf + rightZ * nr) * panSpeed;
          clampBoardTarget(goalTarget);
        }

        // Right or middle mouse drag -> orbit yaw & pitch
        if (mouse.button(2) || mouse.button(1)) {
          const dx = mouse.movementDelta.x;
          const dy = mouse.movementDelta.y;
          if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) {
            flight = null;
            goalYaw -= dx * 0.0055;
            goalPitch = clamp(goalPitch + dy * 0.0045, CAMERA_MIN_PITCH, CAMERA_MAX_PITCH);
          }
        }

        // Wheel zoom
        const wheel = mouse.wheelDelta;
        if (Math.abs(wheel) > 1e-4) {
          flight = null;
          const step = Math.abs(wheel) > 10 ? wheel * 0.013 : wheel * 1.1;
          goalDistance = clamp(goalDistance + step, CAMERA_MIN_DISTANCE, CAMERA_MAX_DISTANCE);
        }

        // Left mouse press -> lock world ground-plane anchor for zero-slip pan
        if (mouse.justPressed(0) && mPos !== undefined) {
          isLeftDragging = true;
          dragTravelPx = 0;
          prevMouseX = mPos.x;
          prevMouseY = mPos.y;
          dragPlaneY = clamp(goalTarget[1] ?? 0.35, 0.2, 2.5);
          computeOrbitEye(scratchEye, goalTarget, goalYaw, goalPitch, goalDistance);
          mat4.lookAt(scratchView, scratchEye, goalTarget, UP_AXIS);
          mat4.perspective(scratchProj, fov, aspect, near, far);
          ray.screenToRay(scratchRay, mPos.x, mPos.y, vp.width, vp.height, scratchView, scratchProj);
          if (!intersectHorizontalPlane(dragAnchorWorld, scratchRay, dragPlaneY)) {
            dragAnchorWorld[0] = goalTarget[0] ?? 0;
            dragAnchorWorld[1] = dragPlaneY;
            dragAnchorWorld[2] = goalTarget[2] ?? 0;
          }
        }

        // Left mouse hold -> ground-plane locked board pan (zero slip!)
        if (isLeftDragging && mouse.button(0) && mPos !== undefined) {
          dragTravelPx += Math.hypot(mPos.x - prevMouseX, mPos.y - prevMouseY);
          prevMouseX = mPos.x;
          prevMouseY = mPos.y;
          if (dragTravelPx >= CLICK_DRAG_SLOP_PX) {
            flight = null;
            computeOrbitEye(scratchEye, goalTarget, goalYaw, goalPitch, goalDistance);
            mat4.lookAt(scratchView, scratchEye, goalTarget, UP_AXIS);
            mat4.perspective(scratchProj, fov, aspect, near, far);
            ray.screenToRay(scratchRay, mPos.x, mPos.y, vp.width, vp.height, scratchView, scratchProj);
            if (intersectHorizontalPlane(scratchPlaneHit, scratchRay, dragPlaneY)) {
              goalTarget[0] = (goalTarget[0] ?? 0) + ((dragAnchorWorld[0] ?? 0) - (scratchPlaneHit[0] ?? 0));
              goalTarget[2] = (goalTarget[2] ?? 0) + ((dragAnchorWorld[2] ?? 0) - (scratchPlaneHit[2] ?? 0));
              clampBoardTarget(goalTarget);
            }
          }
        }

        // Left mouse release -> trigger pin click if total travel < 6px slop
        if (mouse.justReleased(0)) {
          if (isLeftDragging && dragTravelPx < CLICK_DRAG_SLOP_PX && mPos !== undefined) {
            pendingClickPos = { x: mPos.x, y: mPos.y };
          }
          isLeftDragging = false;
        }
      }

      // 2) Advance focus flight OR smooth-damp toward manual goals
      if (flight !== null) {
        flight.elapsed += dt;
        const u = clamp(flight.elapsed / flight.duration, 0, 1);
        const eased = easing.cubicInOut(u);
        target[0] = flight.fromTarget[0] + (flight.toTarget[0] - flight.fromTarget[0]) * eased;
        target[1] = flight.fromTarget[1] + (flight.toTarget[1] - flight.fromTarget[1]) * eased;
        target[2] = flight.fromTarget[2] + (flight.toTarget[2] - flight.fromTarget[2]) * eased;
        yaw = flight.fromYaw + flight.deltaYaw * eased;
        pitch = flight.fromPitch + (flight.toPitch - flight.fromPitch) * eased;
        distance = flight.fromDist + (flight.toDist - flight.fromDist) * eased;
        goalTarget[0] = target[0]!;
        goalTarget[1] = target[1]!;
        goalTarget[2] = target[2]!;
        goalYaw = yaw;
        goalPitch = pitch;
        goalDistance = distance;
        if (u >= 1) flight = null;
      } else {
        const targetDecay = isLeftDragging && dragTravelPx >= CLICK_DRAG_SLOP_PX ? 26 : 11;
        vec3.smoothDamp(target, target, goalTarget, targetDecay, dt);
        const k = 1 - Math.exp(-12 * dt);
        yaw += (goalYaw - yaw) * k;
        pitch += (goalPitch - pitch) * k;
        distance += (goalDistance - distance) * k;
      }

      // 3) Commit camera pose & tilt-shift DoF
      applyCameraPose();

      // 4) Animate diorama hero landmarks & available stage pins
      if (animated.logosRings !== undefined) {
        quat.fromEuler(scratchQuat, Math.sin(elapsed * 0.5) * 0.12, elapsed * 0.48, 0, 'YXZ');
        world.set(animated.logosRings, Transform, {
          quat: [scratchQuat[0]!, scratchQuat[1]!, scratchQuat[2]!, scratchQuat[3]!],
        });
      }

      if (animated.marsSaucer !== undefined) {
        const mars = BIOME_BY_CHAPTER[5].center;
        const hoverY = mars[1] + 1.98 + Math.sin(elapsed * 2.0) * 0.12;
        quat.fromEuler(scratchQuat, Math.sin(elapsed * 1.1) * 0.06, elapsed * 0.85, Math.cos(elapsed * 0.9) * 0.06, 'YXZ');
        world.set(animated.marsSaucer, Transform, {
          pos: [mars[0] + 0.12, hoverY, mars[2] - 0.04],
          quat: [scratchQuat[0]!, scratchQuat[1]!, scratchQuat[2]!, scratchQuat[3]!],
        });
        if (animated.marsBeam !== undefined) {
          const pulse = 0.94 + 0.07 * Math.sin(elapsed * 4.1);
          world.set(animated.marsBeam, Transform, { scale: [pulse, 1, pulse] });
        }
      }

      sanctumFloatOffsetY = Math.sin(elapsed * 1.15) * 0.09;
      if (animated.sanctumGroup !== undefined) {
        const s = BIOME_BY_CHAPTER[7].center;
        world.set(animated.sanctumGroup, Transform, {
          pos: [s[0], s[1] + sanctumFloatOffsetY, s[2]],
        });
      }

      if (animated.crownHalo !== undefined) {
        const haloY = 3.92 + Math.sin(elapsed * 1.6) * 0.06;
        quat.fromEuler(scratchQuat, 0, elapsed * 0.55, 0, 'YXZ');
        world.set(animated.crownHalo, Transform, {
          pos: [0, haloY, 0],
          quat: [scratchQuat[0]!, scratchQuat[1]!, scratchQuat[2]!, scratchQuat[3]!],
        });
      }

      // Gently pulse & bob playable `'available'` stage pins so the player's frontier stands out
      for (let i = 0; i < pins.length; i += 1) {
        const rec = pins[i]!;
        const p = rec.layout.position;
        const sanctumBase = BIOME_BY_CHAPTER[7].center;
        const localX = rec.layout.floatingSanctum ? p[0] - sanctumBase[0] : p[0];
        const localY = rec.layout.floatingSanctum ? p[1] - sanctumBase[1] : p[1];
        const localZ = rec.layout.floatingSanctum ? p[2] - sanctumBase[2] : p[2];

        if (rec.state === 'available') {
          const wave = Math.sin(elapsed * 3.1 + i * 0.7);
          const bob = 0.035 + wave * 0.035;
          const sc = rec.baseScale * (1.03 + wave * 0.045);
          world.set(rec.entity, Transform, {
            pos: [localX, localY + bob, localZ],
            scale: [sc, sc, sc],
          });
        } else {
          const hoverBoost =
            rec.layout.stageId === hoveredStageId || rec.layout.stageId === selectedStageId ? 1.12 : 1.0;
          const sc = rec.baseScale * hoverBoost;
          world.set(rec.entity, Transform, {
            pos: [localX, localY, localZ],
            scale: [sc, sc, sc],
          });
        }
      }
    },
  });

  // System 2 (after PropagateTransforms): exact viewportToWorld pin raycasting, worldToScreen HUD anchors & Points VFX
  const pickAndFxSystem = defineSystem({
    name: 'crownforge/overworld-pick-and-vfx',
    after: [PropagateTransforms],
    queries: [],
    runIf: inState(GameScreenState, 'overworld3d'),
    fn: () => {
      const timeRes = world.getResource(Time);
      const elapsed = timeRes.elapsed;
      const vp = getViewport();

      // 1) Hover & click raycast strictly over the 52 stage pin world AABBs
      if (world.hasResource(INPUT_SNAPSHOT_RESOURCE_KEY)) {
        const snap = world.getResource(INPUT_SNAPSHOT_RESOURCE_KEY);
        const mPos = snap.mouse.position;
        const draggingBoard = isLeftDragging && dragTravelPx >= CLICK_DRAG_SLOP_PX;

        if (mPos !== undefined && !draggingBoard) {
          const wRay = viewportToWorld(world, cameraEntity, mPos.x, mPos.y, vp.width, vp.height);
          const hitRec = wRay ? castPinRay(wRay) : null;
          const nextHoverId = hitRec ? hitRec.layout.stageId : null;

          if (nextHoverId !== hoveredStageId) {
            hoveredStageId = nextHoverId;
            syncOutline();
            if (hitRec) {
              const proj = projectPinAnchor(hitRec, vp.width, vp.height);
              lastHoverScreenX = proj.x;
              lastHoverScreenY = proj.y;
              postUi({
                channel: OVERWORLD_PORT_CHANNEL,
                kind: 'node-hovered',
                stageId: nextHoverId,
                screenX: proj.x,
                screenY: proj.y,
              });
            } else {
              lastHoverScreenX = -9999;
              lastHoverScreenY = -9999;
              postUi({
                channel: OVERWORLD_PORT_CHANNEL,
                kind: 'node-hovered',
                stageId: null,
                screenX: 0,
                screenY: 0,
              });
            }
            emitState();
          } else if (hitRec) {
            const proj = projectPinAnchor(hitRec, vp.width, vp.height);
            if (Math.abs(proj.x - lastHoverScreenX) >= 2 || Math.abs(proj.y - lastHoverScreenY) >= 2) {
              lastHoverScreenX = proj.x;
              lastHoverScreenY = proj.y;
              postUi({
                channel: OVERWORLD_PORT_CHANNEL,
                kind: 'node-hovered',
                stageId: nextHoverId,
                screenX: proj.x,
                screenY: proj.y,
              });
            }
          }
        }

        if (pendingClickPos !== null) {
          const click = pendingClickPos;
          pendingClickPos = null;
          const cRay = viewportToWorld(world, cameraEntity, click.x, click.y, vp.width, vp.height);
          const clicked = cRay ? castPinRay(cRay) : null;
          if (clicked) {
            selectedStageId = clicked.layout.stageId;
            activeChapter = clicked.layout.chapter;
            syncOutline();
            const proj = projectPinAnchor(clicked, vp.width, vp.height);
            postUi({
              channel: OVERWORLD_PORT_CHANNEL,
              kind: 'node-selected',
              stageId: clicked.layout.stageId,
              screenX: proj.x,
              screenY: proj.y,
            });
            emitState();
          }
        }
      }

      // 2) Track nearest active chapter & zoom updates for HUD (avoid flickering during flights or full overview)
      const tx = target[0] ?? 0;
      const tz = target[2] ?? 0;
      const ty = target[1] ?? 0.5;
      const shouldAutoDetectChapter =
        flight === null && (distance <= 12.5 || Math.hypot(tx, tz) >= 2.6);
      const nextChapter = shouldAutoDetectChapter ? nearestChapterToTarget(tx, tz, ty) : activeChapter;
      const zoomNorm = Number(
        clamp(
          1 - (distance - CAMERA_MIN_DISTANCE) / (CAMERA_MAX_DISTANCE - CAMERA_MIN_DISTANCE),
          0,
          1,
        ).toFixed(3),
      );
      if (nextChapter !== activeChapter || Math.abs(zoomNorm - lastStateEmitZoom) >= 0.025) {
        activeChapter = nextChapter;
        emitState();
      }

      // 3) Update soft additive Points particle cloud via assets.writeRange
      const { count, positions, colors, basePositions, baseColors, phases, speeds, radii, heights, kinds } =
        particles;
      for (let i = 0; i < count; i += 1) {
        const i3 = i * 3;
        const i4 = i * 4;
        const phase = phases[i]!;
        const speed = speeds[i]!;
        const rad = radii[i]!;
        const hSpan = heights[i]!;
        const kind = kinds[i]!;
        const cx = basePositions[i3]!;
        const cy = basePositions[i3 + 1]!;
        const cz = basePositions[i3 + 2]!;

        if (kind === 1) {
          // Untamed fireflies: gentle horizontal figure-8 hover
          const a = elapsed * speed * 1.4 + phase;
          positions[i3] = cx + Math.cos(a) * rad;
          positions[i3 + 1] = cy + (0.5 + 0.5 * Math.sin(elapsed * speed * 2.1 + phase)) * hSpan;
          positions[i3 + 2] = cz + Math.sin(a * 1.3) * rad;
          const twinkle = 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(elapsed * 3.2 + phase * 3));
          colors[i4] = baseColors[i4]! * twinkle;
          colors[i4 + 1] = baseColors[i4 + 1]! * twinkle;
          colors[i4 + 2] = baseColors[i4 + 2]! * twinkle;
          colors[i4 + 3] = 0.85 * twinkle;
        } else {
          // Rising embers / volcanic sparks / sky motes looping cleanly via fract
          const cycle = (elapsed * speed * 0.28 + phase / (Math.PI * 2)) % 1;
          const swirlAngle = phase + elapsed * speed * (kind === 0 ? 0.9 : 0.45);
          const taper = kind === 0 ? 1 - cycle * 0.45 : 1 + cycle * 0.15;
          positions[i3] = cx + Math.cos(swirlAngle) * rad * taper;
          positions[i3 + 1] = cy + cycle * hSpan + (kind === 5 ? sanctumFloatOffsetY : 0);
          positions[i3 + 2] = cz + Math.sin(swirlAngle) * rad * taper;
          const fade = Math.sin(cycle * Math.PI);
          colors[i4] = baseColors[i4]! * fade;
          colors[i4 + 1] = baseColors[i4 + 1]! * fade;
          colors[i4 + 2] = baseColors[i4 + 2]! * fade;
          colors[i4 + 3] = 0.9 * fade;
        }
      }

      assets.writeRange(particles.meshHandle, [
        { attribute: 'position', first: 0, values: positions },
        { attribute: 'color', first: 0, values: colors },
      ]);
    },
  });

  return {
    cameraSystem,
    pickAndFxSystem,
    focusChapter(chapter: CampaignChapterId) {
      activeChapter = chapter;
      startFlight(CHAPTER_CAMERA_PRESETS[chapter], 0.85);
      emitState();
    },
    focusStage(stageId: string) {
      const pin = STAGE_PIN_BY_ID.get(stageId);
      if (!pin) return;
      selectedStageId = stageId;
      activeChapter = pin.chapter;
      const chPreset = CHAPTER_CAMERA_PRESETS[pin.chapter];
      startFlight(
        {
          target: [pin.position[0], pin.position[1] + 0.35, pin.position[2]],
          yaw: chPreset.yaw,
          pitch: pin.chapter === 7 || pin.chapter === 8 ? 0.64 : 0.74,
          distance: 7.4,
        },
        0.78,
      );
      syncOutline();
      emitState();
    },
    resetCamera() {
      startFlight(DEFAULT_OVERVIEW_CAMERA, 0.85);
      emitState();
    },
    snapToCurrent() {
      flight = null;
      applyCameraPose();
    },
    clearHoverAndOutline,
    disablePostEffects,
    enablePostEffects,
    getSnapshot(): OverworldCameraSnapshot {
      const zoomNorm = Number(
        clamp(
          1 - (distance - CAMERA_MIN_DISTANCE) / (CAMERA_MAX_DISTANCE - CAMERA_MIN_DISTANCE),
          0,
          1,
        ).toFixed(3),
      );
      return {
        activeChapter,
        hoveredStageId,
        selectedStageId,
        cameraZoom: zoomNorm,
        cameraTarget: [
          Number((target[0] ?? 0).toFixed(3)),
          Number((target[1] ?? 0).toFixed(3)),
          Number((target[2] ?? 0).toFixed(3)),
        ],
        cameraYaw: Number(yaw.toFixed(3)),
        cameraPitch: Number(pitch.toFixed(3)),
      };
    },
    emitState,
  };
}
