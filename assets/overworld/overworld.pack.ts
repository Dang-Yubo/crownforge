import type {} from '@forgeax/engine/app';
import { Update, type EntityHandle, type World } from '@forgeax/engine/ecs';
import { createMeshBuilder } from '@forgeax/engine/geometry';
import { box3, color, mat4, quat } from '@forgeax/engine/math';
import { definePack } from '@forgeax/engine/pack/source';
import type { Plugin } from '@forgeax/engine/plugin';
import {
  ANTIALIAS_FXAA,
  BLOOM_ENABLED,
  Camera,
  DirectionalLight,
  DirectionalShadowFilterValue,
  Instances,
  MeshFilter,
  MeshRenderer,
  PointLight,
  Points,
  PointShapeValue,
  PointSizeUnitsValue,
  ShadowParticipation,
  Skylight,
  TONEMAP_ACES_FILMIC,
  Visibility,
  VisibilityStateValue,
} from '@forgeax/engine/render';
import {
  ChildOf,
  GlobalTransform,
  Mobility,
  MobilityKindValue,
  Name,
  Transform,
} from '@forgeax/engine/scene';
import { addOnEnter, addOnExit, setNextState } from '@forgeax/engine/state';
import { ok, type AssetHandle } from '@forgeax/engine/types';
import { assetGuid, PACKAGE_IDS } from '../shared/asset-refs.ts';
import {
  OVERWORLD_PORT_CHANNEL,
  type CampaignChapterId,
  type GameScreenId,
  type OverworldNodeState,
  type OverworldStagePinStatus,
  type OverworldToEngineMsg,
  type OverworldToUiMsg,
} from '../shared/campaign-contracts.ts';
import {
  createOverworldController,
  createOverworldParticleField,
  GameScreenState,
  type StagePinEntityRecord,
} from './overworld-camera.ts';
import {
  BIOME_BY_CHAPTER,
  BIOME_PROPS,
  STAGE_PIN_LAYOUTS,
  type OverworldPinKind,
  type PropTransform,
  type Vec3Tuple,
} from './overworld-layout.ts';

function modelGuid(key: string) {
  return assetGuid(PACKAGE_IDS.overworldModels, `mesh/${key}`);
}

function materialGuid(key: string) {
  return assetGuid(PACKAGE_IDS.overworldMaterials, `material/${key}`);
}

function packInstanceTransforms(props: readonly PropTransform[]): Float32Array {
  const out = new Float32Array(props.length * 16);
  const m = mat4.create();
  const q = quat.create();
  for (let i = 0; i < props.length; i += 1) {
    const p = props[i]!;
    quat.fromEuler(q, p.tiltX ?? 0, p.rotY, p.tiltZ ?? 0, 'YXZ');
    mat4.compose(m, p.pos, q, p.scale);
    out.set(m, i * 16);
  }
  return out;
}

function pinMeshKeyForKind(kind: OverworldPinKind): string {
  switch (kind) {
    case 'chest':
      return 'pin-chest';
    case 'gear':
      return 'pin-gear';
    case 'puzzle':
      return 'pin-puzzle';
    case 'boss':
    case 'crown':
      return 'pin-boss';
    case 'banner':
    case 'elite':
    default:
      return 'pin-banner';
  }
}

function pinScaleForKind(kind: OverworldPinKind): number {
  switch (kind) {
    case 'crown':
      return 1.24;
    case 'boss':
      return 1.08;
    case 'elite':
      return 1.12;
    default:
      return 0.94;
  }
}

interface StarterSceneHandles {
  cameraEntity: EntityHandle | undefined;
  directionalLight: EntityHandle | undefined;
  skylight: EntityHandle | undefined;
  hearthPoint: EntityHandle | undefined;
  tableBoard: EntityHandle | undefined;
  tableFelt: EntityHandle | undefined;
  tableTrim: EntityHandle | undefined;
}

function locateStarterSceneEntities(world: World): StarterSceneHandles {
  const found: StarterSceneHandles = {
    cameraEntity: undefined,
    directionalLight: undefined,
    skylight: undefined,
    hearthPoint: undefined,
    tableBoard: undefined,
    tableFelt: undefined,
    tableTrim: undefined,
  };

  const camQuery = world.query({ read: [Camera, Transform] });
  if (camQuery.ok) {
    for (const row of camQuery.value) {
      found.cameraEntity = row.entity;
      break;
    }
  }

  const dirQuery = world.query({ read: [DirectionalLight] });
  if (dirQuery.ok) {
    for (const row of dirQuery.value) {
      found.directionalLight = row.entity;
      break;
    }
  }

  const skyQuery = world.query({ read: [Skylight] });
  if (skyQuery.ok) {
    for (const row of skyQuery.value) {
      found.skylight = row.entity;
      break;
    }
  }

  const namedQuery = world.query({ read: [Name] });
  if (namedQuery.ok) {
    for (const row of namedQuery.value) {
      const name = row.get(Name).value;
      if (name === 'Mahogany Table') found.tableBoard = row.entity;
      else if (name === 'Crimson Felt') found.tableFelt = row.entity;
      else if (name === 'Gilded Trim') found.tableTrim = row.entity;
      else if (name === 'Forge Hearth Point') found.hearthPoint = row.entity;
    }
  }

  return found;
}

function setEntityVisibility(world: World, entity: EntityHandle | undefined, state: number): void {
  if (entity === undefined) return;
  if (world.hasComponent(entity, Visibility)) {
    world.set(entity, Visibility, { state });
  } else {
    world.addComponent(entity, { component: Visibility, data: { state } });
  }
}

function isOverworldToEngineMsg(value: unknown): value is OverworldToEngineMsg {
  if (typeof value !== 'object' || value === null) return false;
  const rec = value as Record<string, unknown>;
  return rec.channel === OVERWORLD_PORT_CHANNEL && typeof rec.kind === 'string';
}

interface BiomePointLightSpec {
  readonly name: string;
  readonly pos: Vec3Tuple;
  readonly hex: number;
  readonly intensity: number;
  readonly range: number;
}

function buildBiomePointLightSpecs(): readonly BiomePointLightSpec[] {
  const brobnar = BIOME_BY_CHAPTER[2].center;
  const shadows = BIOME_BY_CHAPTER[3].center;
  const mars = BIOME_BY_CHAPTER[5].center;
  const dis = BIOME_BY_CHAPTER[6].center;
  const sanctum = BIOME_BY_CHAPTER[7].center;
  return [
    { name: 'Spire Crown Glow', pos: [0, 4.35, 0], hex: 0xffc84a, intensity: 28, range: 11.5 },
    { name: 'Brobnar Magma Glow', pos: [brobnar[0], brobnar[1] + 1.85, brobnar[2]], hex: 0xff6220, intensity: 16, range: 7.0 },
    { name: 'Shadows Lantern Glow', pos: [shadows[0], shadows[1] + 1.5, shadows[2]], hex: 0xa44cff, intensity: 11, range: 6.0 },
    { name: 'Mars Tractor Glow', pos: [mars[0] + 0.12, mars[1] + 1.4, mars[2] - 0.04], hex: 0x36f088, intensity: 12, range: 6.2 },
    { name: 'Dis Soul Forge Glow', pos: [dis[0], dis[1] + 1.35, dis[2]], hex: 0xff2870, intensity: 15, range: 6.5 },
    { name: 'Sanctum Sky Glow', pos: [sanctum[0], sanctum[1] + 1.4, sanctum[2]], hex: 0x9ce8ff, intensity: 16, range: 7.5 },
  ];
}

const MESH_KEYS = [
  'board-base',
  'aember-conduits',
  'roads-trails',
  'island-untamed',
  'island-brobnar',
  'island-shadows',
  'island-logos',
  'island-mars',
  'island-dis',
  'island-sanctum',
  'sanctum-light-bridge',
  'prop-nepenthe-tree',
  'prop-glow-mushroom',
  'landmark-scout-tent',
  'landmark-brobnar-obelisk',
  'prop-crag-rock',
  'landmark-shadow-tower',
  'prop-shadow-lantern',
  'landmark-logos-observatory',
  'landmark-logos-rings',
  'landmark-mars-dome',
  'landmark-mars-saucer',
  'landmark-mars-beam',
  'landmark-dis-furnace',
  'prop-dis-fang',
  'landmark-sanctum-cathedral',
  'landmark-central-spire',
  'landmark-crown-halo',
  'pin-banner',
  'pin-chest',
  'pin-gear',
  'pin-puzzle',
  'pin-boss',
] as const;

type MeshKey = (typeof MESH_KEYS)[number];

/**
 * CrownForge 3D Miniature Diorama Overworld plugin.
 * Owns the overworldRoot hierarchy, single-camera tabletop rig, stage-pin raycast picking,
 * GameScreenState transitions, GameHost.port protocol, and Play read projection.
 */
export const overworld: Plugin = {
  name: 'crownforge/overworld',
  inject: ['world', 'assets', 'gameHost'],
  async apply(ctx) {
    const world = ctx.world;
    const assets = ctx.assets;
    const host = ctx.gameHost;
    if (!assets) throw new Error('crownforge/overworld requires assets');

    const starter = locateStarterSceneEntities(world);
    if (starter.cameraEntity === undefined) {
      throw new Error('crownforge/overworld requires the primary scene Camera entity');
    }
    const cameraEntity = starter.cameraEntity;

    // Capture original tavern scene pose & lights so exiting overworld3d restores the tavern cleanly.
    const origCamTransform = world.get(cameraEntity, Transform).unwrap();
    const origCamPos: Vec3Tuple = [origCamTransform.pos[0]!, origCamTransform.pos[1]!, origCamTransform.pos[2]!];
    const origCamQuat: readonly [number, number, number, number] = [
      origCamTransform.quat[0]!,
      origCamTransform.quat[1]!,
      origCamTransform.quat[2]!,
      origCamTransform.quat[3]!,
    ];
    const origCam = world.get(cameraEntity, Camera).unwrap();
    const origCamClear: readonly [number, number, number, number] = [
      origCam.clearColor[0]!,
      origCam.clearColor[1]!,
      origCam.clearColor[2]!,
      origCam.clearColor[3]!,
    ];
    const origDir = starter.directionalLight ? world.get(starter.directionalLight, DirectionalLight).unwrap() : null;
    const origSky = starter.skylight ? world.get(starter.skylight, Skylight).unwrap() : null;
    const origHearth = starter.hearthPoint ? world.get(starter.hearthPoint, PointLight).unwrap() : null;
    const origTableTransform = starter.tableBoard ? world.get(starter.tableBoard, Transform).unwrap() : null;

    const loading = new AbortController();
    ctx.effect(() => () => loading.abort(), 'crownforge/overworld-load');

    // Load cooked overworld meshes and dynamic pin/particle materials in parallel
    const meshHandles = new Map<MeshKey, AssetHandle<'mesh'>>();
    const releasedHandles: number[] = [];

    const meshLoadPromises = MESH_KEYS.map(async (key) => {
      const res = await assets.load(modelGuid(key), 'mesh', {
        usage: 'render',
        signal: loading.signal,
      });
      return [key, res] as const;
    });

    const [
      pinLockedRes,
      pinAvailRes,
      pinClearedRes,
      pinMasteredRes,
      particleMatRes,
      ...meshResults
    ] = await Promise.all([
      assets.load(materialGuid('pin-locked'), 'material', { signal: loading.signal }),
      assets.load(materialGuid('pin-available'), 'material', { signal: loading.signal }),
      assets.load(materialGuid('pin-cleared'), 'material', { signal: loading.signal }),
      assets.load(materialGuid('pin-mastered'), 'material', { signal: loading.signal }),
      assets.load(materialGuid('particle-ember'), 'material', { signal: loading.signal }),
      ...meshLoadPromises,
    ]);

    if (loading.signal.aborted) {
      if (pinLockedRes.ok) assets.release(pinLockedRes.value).unwrap();
      if (pinAvailRes.ok) assets.release(pinAvailRes.value).unwrap();
      if (pinClearedRes.ok) assets.release(pinClearedRes.value).unwrap();
      if (pinMasteredRes.ok) assets.release(pinMasteredRes.value).unwrap();
      if (particleMatRes.ok) assets.release(particleMatRes.value).unwrap();
      for (const [, r] of meshResults) {
        if (r.ok) assets.release(r.value).unwrap();
      }
      return;
    }

    if (!pinLockedRes.ok) throw pinLockedRes.error;
    if (!pinAvailRes.ok) throw pinAvailRes.error;
    if (!pinClearedRes.ok) throw pinClearedRes.error;
    if (!pinMasteredRes.ok) throw pinMasteredRes.error;
    if (!particleMatRes.ok) throw particleMatRes.error;

    const pinMaterials: Record<OverworldNodeState, AssetHandle<'material'>> = {
      locked: pinLockedRes.value,
      available: pinAvailRes.value,
      cleared: pinClearedRes.value,
      mastered: pinMasteredRes.value,
    };
    const particleMatHandle = particleMatRes.value;
    releasedHandles.push(
      pinLockedRes.value,
      pinAvailRes.value,
      pinClearedRes.value,
      pinMasteredRes.value,
      particleMatHandle,
    );

    for (const [key, res] of meshResults) {
      if (!res.ok) throw res.error;
      meshHandles.set(key, res.value);
      releasedHandles.push(res.value);
    }

    await ctx.effect(async function* () {
      yield () => {
        for (const h of releasedHandles) {
          assets.release(h);
        }
      };

      const spawned: EntityHandle[] = [];
      yield () => {
        for (let i = spawned.length - 1; i >= 0; i -= 1) {
          const e = spawned[i];
          if (e !== undefined) world.despawn(e);
        }
      };

      function spawnStaticMesh(
        name: string,
        meshKey: MeshKey,
        parent: EntityHandle,
        pos: Vec3Tuple = [0, 0, 0],
        scale: Vec3Tuple = [1, 1, 1],
        rotEuler: Vec3Tuple = [0, 0, 0],
        castShadow = true,
        receiveShadow = true,
      ): EntityHandle {
        const q = quat.fromEuler(quat.create(), rotEuler[0], rotEuler[1], rotEuler[2], 'YXZ');
        const e = world
          .spawn(
            { component: Name, data: { value: name } },
            {
              component: Transform,
              data: {
                pos: [pos[0], pos[1], pos[2]],
                quat: [q[0]!, q[1]!, q[2]!, q[3]!],
                scale: [scale[0], scale[1], scale[2]],
              },
            },
            { component: GlobalTransform, data: {} },
            { component: ChildOf, data: { parent } },
            { component: Mobility, data: { kind: MobilityKindValue.static } },
            { component: MeshFilter, data: { assetHandle: meshHandles.get(meshKey)! } },
            { component: MeshRenderer, data: { materials: [] } },
            { component: ShadowParticipation, data: { cast: castShadow, receive: receiveShadow } },
          )
          .unwrap();
        spawned.push(e);
        return e;
      }

      function spawnInstancedStatic(
        name: string,
        meshKey: MeshKey,
        parent: EntityHandle,
        props: readonly PropTransform[],
      ): EntityHandle {
        const e = world
          .spawn(
            { component: Name, data: { value: name } },
            { component: Transform, data: { pos: [0, 0, 0], quat: [0, 0, 0, 1], scale: [1, 1, 1] } },
            { component: GlobalTransform, data: {} },
            { component: ChildOf, data: { parent } },
            { component: Mobility, data: { kind: MobilityKindValue.static } },
            { component: MeshFilter, data: { assetHandle: meshHandles.get(meshKey)! } },
            { component: MeshRenderer, data: { materials: [] } },
            { component: Instances, data: { transforms: packInstanceTransforms(props) } },
          )
          .unwrap();
        spawned.push(e);
        return e;
      }

      // Single parent overworldRoot toggled via Visibility on GameScreenState transitions
      const overworldRoot = world
        .spawn(
          { component: Name, data: { value: 'Overworld Diorama Root' } },
          { component: Transform, data: { pos: [0, 0, 0], quat: [0, 0, 0, 1], scale: [1, 1, 1] } },
          { component: GlobalTransform, data: {} },
          { component: Visibility, data: { state: VisibilityStateValue.hidden } },
        )
        .unwrap();
      spawned.push(overworldRoot);

      // 1) Board base, 7 converging glowing Æmber conduits & stage spline road ribbons
      spawnStaticMesh('Diorama Astrolabe Board', 'board-base', overworldRoot);
      spawnStaticMesh('Aember Conduits', 'aember-conduits', overworldRoot, [0, 0, 0], [1, 1, 1], [0, 0, 0], false, true);
      spawnStaticMesh('Stage Road Trails', 'roads-trails', overworldRoot, [0, 0, 0], [1, 1, 1], [0, 0, 0], false, true);

      // 2) Grounded Biome Islands (Ch1..Ch6) & signature landmarks
      const untamed = BIOME_BY_CHAPTER[1].center;
      spawnStaticMesh('Ch1 Untamed Basin', 'island-untamed', overworldRoot, untamed);
      spawnStaticMesh(
        'Ch1 Logos Scout Tent',
        'landmark-scout-tent',
        overworldRoot,
        [untamed[0] - 0.62, untamed[1] + 0.08, untamed[2] + 0.18],
        [1, 1, 1],
        [0, 0.55, 0],
      );
      spawnInstancedStatic('Ch1 Nepenthe Trees', 'prop-nepenthe-tree', overworldRoot, BIOME_PROPS.nepentheTrees);
      spawnInstancedStatic('Ch1 Glow Mushrooms', 'prop-glow-mushroom', overworldRoot, BIOME_PROPS.glowMushrooms);

      const brobnar = BIOME_BY_CHAPTER[2].center;
      spawnStaticMesh('Ch2 Brobnar Crag', 'island-brobnar', overworldRoot, brobnar);
      spawnStaticMesh(
        'Ch2 Iron Obelisk',
        'landmark-brobnar-obelisk',
        overworldRoot,
        [brobnar[0] + 0.92, brobnar[1] + 0.04, brobnar[2] + 0.45],
        [0.92, 0.92, 0.92],
        [0, -0.4, 0],
      );
      spawnInstancedStatic('Ch2 Crag Rocks', 'prop-crag-rock', overworldRoot, BIOME_PROPS.cragRocks);

      const shadows = BIOME_BY_CHAPTER[3].center;
      spawnStaticMesh('Ch3 Shadows Port', 'island-shadows', overworldRoot, shadows);
      spawnInstancedStatic('Ch3 Thief Towers', 'landmark-shadow-tower', overworldRoot, BIOME_PROPS.shadowTowers);
      spawnInstancedStatic('Ch3 Violet Lanterns', 'prop-shadow-lantern', overworldRoot, BIOME_PROPS.shadowLanterns);

      const logos = BIOME_BY_CHAPTER[4].center;
      spawnStaticMesh('Ch4 Logos Metropolis', 'island-logos', overworldRoot, logos);
      spawnStaticMesh(
        'Ch4 Logos Observatory',
        'landmark-logos-observatory',
        overworldRoot,
        [logos[0], logos[1] + 0.22, logos[2]],
        [1, 1, 1],
        [0, -0.35, 0],
      );
      const logosRings = world
        .spawn(
          { component: Name, data: { value: 'Ch4 Logos Astrolabe Rings' } },
          {
            component: Transform,
            data: { pos: [logos[0], logos[1] + 1.05, logos[2]], quat: [0, 0, 0, 1], scale: [1, 1, 1] },
          },
          { component: GlobalTransform, data: {} },
          { component: ChildOf, data: { parent: overworldRoot } },
          { component: MeshFilter, data: { assetHandle: meshHandles.get('landmark-logos-rings')! } },
          { component: MeshRenderer, data: { materials: [] } },
        )
        .unwrap();
      spawned.push(logosRings);

      const mars = BIOME_BY_CHAPTER[5].center;
      spawnStaticMesh('Ch5 Mars Plateau', 'island-mars', overworldRoot, mars);
      for (let i = 0; i < BIOME_PROPS.marsDomes.length; i += 1) {
        const d = BIOME_PROPS.marsDomes[i]!;
        spawnStaticMesh(
          `Ch5 Mars Biodome ${i + 1}`,
          'landmark-mars-dome',
          overworldRoot,
          d.pos,
          d.scale,
          [0, d.rotY, 0],
          false,
          true,
        );
      }
      const marsSaucer = world
        .spawn(
          { component: Name, data: { value: 'Ch5 Mars Hovering Saucer' } },
          {
            component: Transform,
            data: { pos: [mars[0] + 0.12, mars[1] + 1.98, mars[2] - 0.04], quat: [0, 0, 0, 1], scale: [1, 1, 1] },
          },
          { component: GlobalTransform, data: {} },
          { component: ChildOf, data: { parent: overworldRoot } },
          { component: MeshFilter, data: { assetHandle: meshHandles.get('landmark-mars-saucer')! } },
          { component: MeshRenderer, data: { materials: [] } },
        )
        .unwrap();
      spawned.push(marsSaucer);

      const marsBeam = world
        .spawn(
          { component: Name, data: { value: 'Ch5 Mars Tractor Beam' } },
          { component: Transform, data: { pos: [0, -0.08, 0], quat: [0, 0, 0, 1], scale: [1, 1, 1] } },
          { component: GlobalTransform, data: {} },
          { component: ChildOf, data: { parent: marsSaucer } },
          { component: MeshFilter, data: { assetHandle: meshHandles.get('landmark-mars-beam')! } },
          { component: MeshRenderer, data: { materials: [] } },
          { component: ShadowParticipation, data: { cast: false, receive: false } },
        )
        .unwrap();
      spawned.push(marsBeam);

      const dis = BIOME_BY_CHAPTER[6].center;
      spawnStaticMesh('Ch6 Dis Abyssal Rift', 'island-dis', overworldRoot, dis);
      spawnStaticMesh(
        'Ch6 Soul Forge Furnace',
        'landmark-dis-furnace',
        overworldRoot,
        [dis[0] - 0.25, dis[1] + 0.04, dis[2] - 0.28],
        [1, 1, 1],
        [0, 0.7, 0],
      );
      spawnInstancedStatic('Ch6 Obsidian Fangs', 'prop-dis-fang', overworldRoot, BIOME_PROPS.disFangs);

      // 3) Ch7 Sanctum Floating Islands (floating high at y = 2.35!) + Golden Light Bridge to Central Spire
      const sanctum = BIOME_BY_CHAPTER[7].center;
      const sanctumGroup = world
        .spawn(
          { component: Name, data: { value: 'Ch7 Sanctum Floating Group' } },
          { component: Transform, data: { pos: [sanctum[0], sanctum[1], sanctum[2]], quat: [0, 0, 0, 1], scale: [1, 1, 1] } },
          { component: GlobalTransform, data: {} },
          { component: ChildOf, data: { parent: overworldRoot } },
        )
        .unwrap();
      spawned.push(sanctumGroup);

      const sanctumIsland = world
        .spawn(
          { component: Name, data: { value: 'Ch7 Sanctum Sky Island' } },
          { component: Transform, data: { pos: [0, 0, 0], quat: [0, 0, 0, 1], scale: [1, 1, 1] } },
          { component: GlobalTransform, data: {} },
          { component: ChildOf, data: { parent: sanctumGroup } },
          { component: MeshFilter, data: { assetHandle: meshHandles.get('island-sanctum')! } },
          { component: MeshRenderer, data: { materials: [] } },
        )
        .unwrap();
      spawned.push(sanctumIsland);

      const sanctumCathedral = world
        .spawn(
          { component: Name, data: { value: 'Ch7 Sanctum Cathedral & 4 Horsemen' } },
          { component: Transform, data: { pos: [0, 0.1, 0], quat: [0, 0.35, 0, 0.9367], scale: [0.95, 0.95, 0.95] } },
          { component: GlobalTransform, data: {} },
          { component: ChildOf, data: { parent: sanctumGroup } },
          { component: MeshFilter, data: { assetHandle: meshHandles.get('landmark-sanctum-cathedral')! } },
          { component: MeshRenderer, data: { materials: [] } },
        )
        .unwrap();
      spawned.push(sanctumCathedral);

      spawnStaticMesh(
        'Ch7 Sanctum Light Bridge',
        'sanctum-light-bridge',
        overworldRoot,
        [0, 0, 0],
        [1, 1, 1],
        [0, 0, 0],
        false,
        false,
      );

      // 4) Ch8 Central Crucible Forgespire + Floating Rotating 3-Part Golden Crown Halo
      spawnStaticMesh('Ch8 Central Crucible Spire', 'landmark-central-spire', overworldRoot, [0, 0.18, 0]);
      const crownHalo = world
        .spawn(
          { component: Name, data: { value: 'Ch8 Floating Crown Halo' } },
          { component: Transform, data: { pos: [0, 3.92, 0], quat: [0, 0, 0, 1], scale: [1, 1, 1] } },
          { component: GlobalTransform, data: {} },
          { component: ChildOf, data: { parent: overworldRoot } },
          { component: MeshFilter, data: { assetHandle: meshHandles.get('landmark-crown-halo')! } },
          { component: MeshRenderer, data: { materials: [] } },
          { component: ShadowParticipation, data: { cast: false, receive: false } },
        )
        .unwrap();
      spawned.push(crownHalo);

      // 5) All 52 Interactive Stage Pin Entities
      const pinRecords: StagePinEntityRecord[] = [];
      const pinRecordById = new Map<string, StagePinEntityRecord>();

      for (const layout of STAGE_PIN_LAYOUTS) {
        const initialState: OverworldNodeState = layout.stageId === '1-1' ? 'available' : 'locked';
        const baseScale = pinScaleForKind(layout.kind);
        const parent = layout.floatingSanctum ? sanctumGroup : overworldRoot;
        const localPos: Vec3Tuple = layout.floatingSanctum
          ? [layout.position[0] - sanctum[0], layout.position[1] - sanctum[1], layout.position[2] - sanctum[2]]
          : layout.position;

        // Orient banners toward the center / outward cleanly
        const faceYaw = Math.atan2(layout.position[0], layout.position[2]);
        const pinQ = quat.fromEuler(quat.create(), 0, faceYaw, 0, 'YXZ');

        const entity = world
          .spawn(
            { component: Name, data: { value: `Stage Pin ${layout.stageId}` } },
            {
              component: Transform,
              data: {
                pos: [localPos[0], localPos[1], localPos[2]],
                quat: [pinQ[0]!, pinQ[1]!, pinQ[2]!, pinQ[3]!],
                scale: [baseScale, baseScale, baseScale],
              },
            },
            { component: GlobalTransform, data: {} },
            { component: ChildOf, data: { parent } },
            { component: MeshFilter, data: { assetHandle: meshHandles.get(pinMeshKeyForKind(layout.kind) as MeshKey)! } },
            { component: MeshRenderer, data: { materials: [pinMaterials[initialState]] } },
          )
          .unwrap();
        spawned.push(entity);

        const rec: StagePinEntityRecord = {
          layout,
          entity,
          baseScale,
          state: initialState,
          stars: 0,
        };
        pinRecords.push(rec);
        pinRecordById.set(layout.stageId, rec);
      }

      // 6) Soft Additive `Points` Ambient Particle Field (160 diorama embers, fireflies, volcanic sparks & sky motes)
      const PARTICLE_COUNT = 160;
      const particlePositions = new Float32Array(PARTICLE_COUNT * 3);
      const particleColors = new Float32Array(PARTICLE_COUNT * 4);
      const particleUv1 = new Float32Array(PARTICLE_COUNT * 2);
      for (let i = 0; i < PARTICLE_COUNT; i += 1) {
        particleUv1[i * 2] = i < 55 ? 1.15 : i < 85 ? 0.85 : 1.0;
        particleUv1[i * 2 + 1] = 1.0;
      }

      const initialParticles = createOverworldParticleField(
        0 as AssetHandle<'mesh'>,
        PARTICLE_COUNT,
        particlePositions,
        particleColors,
      );

      const builtPointMesh = createMeshBuilder({
        attributes: {
          position: particlePositions,
          color: particleColors,
          uv1: particleUv1,
        },
        submeshes: [
          {
            indexOffset: 0,
            indexCount: 0,
            vertexCount: PARTICLE_COUNT,
            topology: 'point-list',
            materialSlot: 0,
          },
        ],
        materialSlots: [
          {
            slotName: 'points',
            sourceKey: 'crownforge:overworld:points',
            defaultMaterial: particleMatHandle,
          },
        ],
      })
        .build()
        .unwrap();

      const particleMeshHandle = assets
        .create({
          ...builtPointMesh,
          aabb: box3.create(-9.5, -0.5, -9.5, 9.5, 5.5, 9.5),
        })
        .unwrap();
      yield () => {
        assets.release(particleMeshHandle);
      };

      const particleField = {
        ...initialParticles,
        meshHandle: particleMeshHandle,
      };

      const particleEntity = world
        .spawn(
          { component: Name, data: { value: 'Overworld Ambient Particles' } },
          { component: Transform, data: { pos: [0, 0, 0], quat: [0, 0, 0, 1], scale: [1, 1, 1] } },
          { component: GlobalTransform, data: {} },
          { component: ChildOf, data: { parent: overworldRoot } },
          { component: MeshFilter, data: { assetHandle: particleMeshHandle } },
          { component: MeshRenderer, data: { materials: [particleMatHandle] } },
          {
            component: Points,
            data: {
              size: 0.16,
              minPixelSize: 2,
              sizeUnits: PointSizeUnitsValue.world,
              shape: PointShapeValue.soft,
            },
          },
          { component: ShadowParticipation, data: { cast: false, receive: false } },
        )
        .unwrap();
      spawned.push(particleEntity);

      // 7) Finite-Range Biome Accent PointLights (zero intensity outside overworld3d)
      const biomeLightSpecs = buildBiomePointLightSpecs();
      const biomeLightEntities: { entity: EntityHandle; spec: BiomePointLightSpec }[] = [];
      for (const spec of biomeLightSpecs) {
        const rgb = color.linearRgb(spec.hex);
        const le = world
          .spawn(
            { component: Name, data: { value: spec.name } },
            { component: Transform, data: { pos: [spec.pos[0], spec.pos[1], spec.pos[2]], quat: [0, 0, 0, 1], scale: [1, 1, 1] } },
            { component: GlobalTransform, data: {} },
            { component: ChildOf, data: { parent: overworldRoot } },
            {
              component: PointLight,
              data: {
                color: [rgb[0], rgb[1], rgb[2]],
                intensity: 0,
                range: spec.range,
              },
            },
          )
          .unwrap();
        spawned.push(le);
        biomeLightEntities.push({ entity: le, spec });
      }

      // 8) Campaign progress tracking & UI port bridge
      let currentScreen: GameScreenId = 'menu';
      let overworldVisible = false;
      let unlockedChapters: CampaignChapterId[] = [1];
      let currentStageId = '1-1';

      function postUi(msg: OverworldToUiMsg): void {
        host?.port?.postMessage(msg);
      }

      const controller = createOverworldController({
        world,
        assets,
        host,
        cameraEntity,
        pins: pinRecords,
        animated: {
          logosRings,
          marsSaucer,
          marsBeam,
          sanctumGroup,
          crownHalo,
        },
        particles: particleField,
        getScreen: () => currentScreen,
        postUi,
      });

      world.addSystem(Update, controller.cameraSystem).unwrap();
      yield () => {
        world.removeSystem(Update, controller.cameraSystem);
      };
      world.addSystem(Update, controller.pickAndFxSystem).unwrap();
      yield () => {
        world.removeSystem(Update, controller.pickAndFxSystem);
      };

      // 9) State-driven visibility, lighting, camera & post-process transitions
      const unsubEnter = addOnEnter(GameScreenState, 'overworld3d', (w) => {
        currentScreen = 'overworld3d';
        overworldVisible = true;
        setEntityVisibility(w, overworldRoot, VisibilityStateValue.visible);
        setEntityVisibility(w, starter.tableFelt, VisibilityStateValue.hidden);
        setEntityVisibility(w, starter.tableTrim, VisibilityStateValue.hidden);
        if (starter.tableBoard !== undefined) {
          w.set(starter.tableBoard, Transform, {
            pos: [0, -0.44, 0],
            scale: [1.55, 1.0, 2.25],
          });
        }
        if (starter.hearthPoint !== undefined) {
          w.set(starter.hearthPoint, PointLight, { intensity: 0 });
        }
        if (starter.directionalLight !== undefined) {
          w.set(starter.directionalLight, DirectionalLight, {
            direction: [-0.42, -0.78, -0.46],
            color: [1.0, 0.88, 0.68],
            intensity: 4.8,
            castShadow: true,
            shadowDistance: 28,
            shadowFilter: DirectionalShadowFilterValue.pcfVogel,
            staticShadowCache: true,
          });
        }
        if (starter.skylight !== undefined) {
          w.set(starter.skylight, Skylight, {
            color: [0.16, 0.22, 0.38],
            groundColor: [0.14, 0.08, 0.05],
            intensity: 0.55,
          });
        }
        for (const item of biomeLightEntities) {
          w.set(item.entity, PointLight, { intensity: item.spec.intensity });
        }
        w.set(cameraEntity, Camera, {
          tonemap: TONEMAP_ACES_FILMIC,
          antialias: ANTIALIAS_FXAA,
          exposure: 1.05,
          bloom: BLOOM_ENABLED,
          bloomThreshold: 1.0,
          bloomIntensity: 0.34,
          clearColor: [0.024, 0.02, 0.036, 1],
        });
        controller.enablePostEffects();
        controller.snapToCurrent();
        controller.emitState();
      });
      yield () => unsubEnter();

      const unsubExit = addOnExit(GameScreenState, 'overworld3d', (w) => {
        overworldVisible = false;
        setEntityVisibility(w, overworldRoot, VisibilityStateValue.hidden);
        setEntityVisibility(w, starter.tableFelt, VisibilityStateValue.inherited);
        setEntityVisibility(w, starter.tableTrim, VisibilityStateValue.inherited);
        if (starter.tableBoard !== undefined && origTableTransform !== null) {
          w.set(starter.tableBoard, Transform, {
            pos: [origTableTransform.pos[0]!, origTableTransform.pos[1]!, origTableTransform.pos[2]!],
            scale: [origTableTransform.scale[0]!, origTableTransform.scale[1]!, origTableTransform.scale[2]!],
          });
        }
        if (starter.hearthPoint !== undefined && origHearth !== null) {
          w.set(starter.hearthPoint, PointLight, { intensity: origHearth.intensity });
        }
        if (starter.directionalLight !== undefined && origDir !== null) {
          w.set(starter.directionalLight, DirectionalLight, {
            direction: [origDir.direction[0]!, origDir.direction[1]!, origDir.direction[2]!],
            color: [origDir.color[0]!, origDir.color[1]!, origDir.color[2]!],
            intensity: origDir.intensity,
            castShadow: origDir.castShadow,
          });
        }
        if (starter.skylight !== undefined && origSky !== null) {
          w.set(starter.skylight, Skylight, {
            color: [origSky.color[0]!, origSky.color[1]!, origSky.color[2]!],
            groundColor: [origSky.groundColor[0]!, origSky.groundColor[1]!, origSky.groundColor[2]!],
            intensity: origSky.intensity,
          });
        }
        for (const item of biomeLightEntities) {
          w.set(item.entity, PointLight, { intensity: 0 });
        }
        controller.clearHoverAndOutline();
        controller.disablePostEffects();
        w.set(cameraEntity, Transform, {
          pos: [origCamPos[0], origCamPos[1], origCamPos[2]],
          quat: [origCamQuat[0], origCamQuat[1], origCamQuat[2], origCamQuat[3]],
        });
        w.set(cameraEntity, Camera, {
          tonemap: origCam.tonemap,
          antialias: origCam.antialias,
          exposure: origCam.exposure,
          bloom: origCam.bloom,
          bloomThreshold: origCam.bloomThreshold,
          bloomIntensity: origCam.bloomIntensity,
          clearColor: [origCamClear[0], origCamClear[1], origCamClear[2], origCamClear[3]],
        });
        controller.emitState();
      });
      yield () => unsubExit();

      // Track menu / battle transitions so `currentScreen` stays authoritative even outside overworld3d
      const unsubMenu = addOnEnter(GameScreenState, 'menu', () => {
        currentScreen = 'menu';
        controller.emitState();
      });
      yield () => unsubMenu();

      const unsubBattle = addOnEnter(GameScreenState, 'battle', () => {
        currentScreen = 'battle';
        controller.emitState();
      });
      yield () => unsubBattle();

      function applyProgressSync(
        pinsStatus: readonly OverworldStagePinStatus[],
        chapters: readonly CampaignChapterId[],
        activeStage: string,
      ): void {
        unlockedChapters = [...chapters];
        currentStageId = activeStage;
        for (const item of pinsStatus) {
          const rec = pinRecordById.get(item.stageId);
          if (!rec) continue;
          rec.stars = item.stars;
          if (rec.state !== item.state) {
            rec.state = item.state;
            world.set(rec.entity, MeshRenderer, { materials: [pinMaterials[item.state]] });
          }
        }
      }

      // 10) Listen to `GameHost.port` (`OVERWORLD_PORT_CHANNEL`) — never close the borrowed port!
      const port = host?.port;
      if (port) {
        const onMessage = (event: MessageEvent) => {
          const msg = event.data;
          if (!isOverworldToEngineMsg(msg)) return;
          switch (msg.kind) {
            case 'sync':
              controller.emitState();
              break;
            case 'set-screen':
              currentScreen = msg.screen;
              setNextState(world, GameScreenState, msg.screen);
              break;
            case 'focus-chapter':
              controller.focusChapter(msg.chapter);
              break;
            case 'focus-stage':
              controller.focusStage(msg.stageId);
              break;
            case 'reset-camera':
              controller.resetCamera();
              break;
            case 'sync-progress':
              applyProgressSync(msg.pins, msg.unlockedChapters, msg.currentStageId);
              controller.emitState();
              break;
          }
        };
        port.addEventListener('message', onMessage);
        port.start?.();
        yield () => {
          port.removeEventListener('message', onMessage);
        };
      }

      // 11) Register Play read projection (`crownforge.overworld`) for automated playthrough inspection
      const unregRead = host?.gameProjection?.registerRead({
        id: 'crownforge.overworld',
        title: 'CrownForge 3D Diorama Overworld',
        description: 'Current screen state, active chapter, hovered/selected stage pin, and camera framing.',
        read: () => {
          const snap = controller.getSnapshot();
          return {
            screen: currentScreen,
            overworldVisible,
            activeChapter: snap.activeChapter,
            hoveredStageId: snap.hoveredStageId,
            selectedStageId: snap.selectedStageId,
            cameraZoom: snap.cameraZoom,
            cameraTarget: [...snap.cameraTarget],
            cameraYaw: snap.cameraYaw,
            cameraPitch: snap.cameraPitch,
            pinCount: pinRecords.length,
            currentStageId,
            unlockedChapters: [...unlockedChapters],
          };
        },
      });
      if (unregRead) yield () => unregRead();
    }, 'crownforge/overworld');
  },
};

export default definePack({
  schemaVersion: '2.0.0',
  plugins: true,
  packageId: PACKAGE_IDS.overworld,
  name: 'CrownForge / Overworld Plugin',
  build: () =>
    ok({
      'plugin/overworld': {
        kind: 'plugin',
        module: { specifier: './overworld.pack.ts', export: 'overworld' },
      },
    }),
});
