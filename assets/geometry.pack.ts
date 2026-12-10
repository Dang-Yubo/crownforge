import { createBoxGeometry } from '@forgeax/engine/geometry';
import { definePack } from '@forgeax/engine/pack/source';
import type { AssetGuid, MeshAsset } from '@forgeax/engine/types';
import { ok } from '@forgeax/engine/types';
import { assetGuid, PACKAGE_IDS } from './shared/asset-refs.ts';

function withMaterial(mesh: MeshAsset, material: AssetGuid, sourceKey: string): MeshAsset {
  return {
    ...mesh,
    materialSlots: [{ slotName: 'surface', sourceKey, defaultMaterial: material }],
  };
}

export default definePack({
  schemaVersion: '2.0.0',
  packageId: PACKAGE_IDS.geometry,
  name: 'CrownForge / Geometry',
  build: () => {
    const board = createBoxGeometry(16, 0.4, 10);
    if (!board.ok) return board;
    const felt = createBoxGeometry(12.4, 0.08, 7.2);
    if (!felt.ok) return felt;
    const rail = createBoxGeometry(13.0, 0.14, 7.8);
    if (!rail.ok) return rail;
    return ok({
      'mesh/table-board': withMaterial(board.value, assetGuid(PACKAGE_IDS.materials, 'material/table-wood'), 'crownforge:table-board'),
      'mesh/table-felt': withMaterial(felt.value, assetGuid(PACKAGE_IDS.materials, 'material/table-felt'), 'crownforge:table-felt'),
      'mesh/table-trim': withMaterial(rail.value, assetGuid(PACKAGE_IDS.materials, 'material/table-gold'), 'crownforge:table-trim'),
    });
  },
});
