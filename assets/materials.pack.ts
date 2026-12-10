import { definePack } from '@forgeax/engine/pack/source';
import { Materials } from '@forgeax/engine/render';
import { ok } from '@forgeax/engine/types';
import { PACKAGE_IDS } from './shared/asset-refs.ts';

export default definePack({
  schemaVersion: '2.0.0',
  packageId: PACKAGE_IDS.materials,
  name: 'CrownForge / Materials',
  build: () =>
    ok({
      'material/table-wood': Materials.standard({
        baseColor: [0.16, 0.055, 0.025, 1],
        metallic: 0.04,
        roughness: 0.72,
      }),
      'material/table-felt': Materials.standard({
        baseColor: [0.24, 0.028, 0.036, 1],
        metallic: 0.0,
        roughness: 0.88,
      }),
      'material/table-gold': Materials.standard({
        baseColor: [0.88, 0.64, 0.24, 1],
        metallic: 0.86,
        roughness: 0.3,
      }),
    }),
});
