import { AssetGuid } from '@forgeax/engine/pack/guid';
import { definePackageId } from '@forgeax/engine/pack/source';
import type { PackageId } from '@forgeax/engine/pack/source';
import type { AssetGuid as AssetGuidType } from '@forgeax/engine/types';

export function guidText(value: AssetGuidType): string {
  return AssetGuid.format(value);
}

export function assetGuid(packageId: PackageId, sourceKey: string): AssetGuidType {
  return AssetGuid.derive(packageId, sourceKey);
}

export const PACKAGE_IDS = Object.freeze({
  materials: definePackageId('019fb7ce-3200-7000-8000-000000000000'),
  geometry: definePackageId('019fb7ce-3300-7000-8000-000000000000'),
  scene: definePackageId('019fb7ce-3400-7000-8000-000000000000'),
  ui: definePackageId('019fb7ce-3600-7000-8000-000000000000'),
  overworldMaterials: definePackageId('019fb7ce-4100-7000-8000-000000000000'),
  overworldModels: definePackageId('019fb7ce-4200-7000-8000-000000000000'),
  overworld: definePackageId('019fb7ce-4300-7000-8000-000000000000'),
});
