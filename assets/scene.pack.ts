import { quat } from '@forgeax/engine/math';
import { definePack, definePackageId } from '@forgeax/engine/pack/source';
import {
  ANTIALIAS_FXAA,
  Camera,
  DirectionalLight,
  MeshFilter,
  MeshRenderer,
  perspective,
  PointLight,
  Skylight,
  TONEMAP_ACES_FILMIC,
} from '@forgeax/engine/render';
import { Name, Transform } from '@forgeax/engine/scene';
import type { AssetGuid, SceneAsset, SceneEntity } from '@forgeax/engine/types';
import { ok } from '@forgeax/engine/types';
import { assetGuid, guidText, PACKAGE_IDS } from './shared/asset-refs.ts';

function meshEntity(
  key: string,
  name: string,
  mesh: AssetGuid,
  position: readonly [number, number, number],
): readonly [string, SceneEntity] {
  return [key, {
    components: {
      Name: { value: name },
      Transform: { pos: position, scale: [1, 1, 1], quat: [0, 0, 0, 1] },
      MeshFilter: { assetHandle: guidText(mesh) },
      MeshRenderer: { materials: [] },
    },
  }];
}

function keyed(key: string, entity: SceneEntity): readonly [string, SceneEntity] {
  return [key, entity];
}

function tavernTableScene(): SceneAsset {
  const cameraPosition = [0, 7.8, 6.2] as const;
  const target = [0, 0, 0] as const;
  const cameraRotation = quat.fromLookAt(quat.create(), cameraPosition, target, [0, 1, 0]);
  return {
    kind: 'scene',
    entities: Object.fromEntries([
      meshEntity('table-board', 'Mahogany Table', assetGuid(PACKAGE_IDS.geometry, 'mesh/table-board'), [0, -0.2, 0]),
      meshEntity('table-trim', 'Gilded Trim', assetGuid(PACKAGE_IDS.geometry, 'mesh/table-trim'), [0, 0.02, 0]),
      meshEntity('table-felt', 'Crimson Felt', assetGuid(PACKAGE_IDS.geometry, 'mesh/table-felt'), [0, 0.07, 0]),
      keyed('hearth-key', {
        components: {
          Name: { value: 'Hearth Key Light' },
          DirectionalLight: {
            direction: [-0.35, -0.82, -0.45],
            color: [1.0, 0.72, 0.38],
            intensity: 4.5,
          },
        },
      }),
      keyed('forge-glow', {
        components: {
          Name: { value: 'Forge Hearth Point' },
          Transform: { pos: [0, 3.6, 1.2] },
          PointLight: {
            color: [1.0, 0.56, 0.22],
            intensity: 24,
            range: 18,
          },
        },
      }),
      keyed('skylight', {
        components: {
          Name: { value: 'Warm Ambient' },
          Skylight: {
            color: [0.18, 0.06, 0.04],
            groundColor: [0.06, 0.02, 0.015],
            intensity: 0.7,
          },
        },
      }),
      keyed('camera', {
        components: {
          Name: { value: 'Table Camera' },
          Transform: {
            pos: cameraPosition,
            quat: [
              cameraRotation[0] ?? 0,
              cameraRotation[1] ?? 0,
              cameraRotation[2] ?? 0,
              cameraRotation[3] ?? 1,
            ],
          },
          Camera: {
            ...perspective({
              fov: Math.PI / 4,
              aspect: 16 / 9,
            }),
            tonemap: TONEMAP_ACES_FILMIC,
            antialias: ANTIALIAS_FXAA,
            clearColor: [0.07, 0.02, 0.014, 1],
          },
        },
      }),
    ]),
  };
}

export default definePack({
  schemaVersion: '2.0.0',
  packageId: definePackageId('019fb7ce-3400-7000-8000-000000000000'),
  name: 'CrownForge / Scene',
  sceneComponents: [
    Camera,
    DirectionalLight,
    MeshFilter,
    MeshRenderer,
    Name,
    PointLight,
    Skylight,
    Transform,
  ],
  build: () => ok({ 'scene/showcase': tavernTableScene() }),
});
