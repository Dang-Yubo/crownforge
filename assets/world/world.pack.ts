import { definePack, definePackageId } from '@forgeax/engine/pack/source';
import { ok } from '@forgeax/engine/types';
import { assetGuid, guidText, PACKAGE_IDS } from '../shared/asset-refs.ts';
import { joinPluginFiber, mountPluginAsset, type Plugin } from '@forgeax/engine/plugin';
import { worldDespawnScene } from '@forgeax/engine/scene';

export const scene: Plugin.Object<{ readonly scene: string; readonly children: readonly string[] }> = {
  name: 'crownforge/scene',
  inject: ['world', 'assets', 'pluginPrograms'],
  async apply(ctx, config) {
    const assets = ctx.assets;
    if (!assets) throw new Error('scene owner requires assets');
    const loading = new AbortController();
    ctx.effect(() => () => loading.abort(), 'crownforge/scene-load');
    const children = config.children.map(async (guid) => {
      await assets.readPluginDefinition(guid).catch(() => undefined);
      return guid;
    });
    const loaded = await assets.load(assets.parseGuid(config.scene), 'scene', {
      usage: 'render',
      signal: loading.signal,
    });
    if (loading.signal.aborted) {
      if (loaded.ok) assets.release(loaded.value).unwrap();
      return;
    }
    if (!loaded.ok) throw loaded.error;
    await ctx.effect(async function* () {
      const handle = loaded.value;
      yield () => {
        assets.release(handle).unwrap();
      };
      const root = assets.instantiate(handle, ctx.world).unwrap();
      yield () => worldDespawnScene(ctx.world, root).unwrap();
      for (const definition of children) {
        const child = await mountPluginAsset(ctx, await definition);
        if (!child.ok) throw child.error;
        yield joinPluginFiber(child.value);
      }
    });
  },
};

export default definePack({
  schemaVersion: '2.0.0', plugins: true,
  packageId: definePackageId('019fb7ce-3a00-7000-8000-000000000000'),
  build: () => ok({
    'plugin/scene': {
      kind: 'plugin',
      module: { specifier: './world.pack.ts', export: 'scene' },
      config: {
        scene: { $asset: guidText(assetGuid(PACKAGE_IDS.scene, 'scene/showcase')) },
        children: [
          { $asset: guidText(assetGuid(PACKAGE_IDS.overworld, 'plugin/overworld')) },
        ],
      },
    },
  }),
});
