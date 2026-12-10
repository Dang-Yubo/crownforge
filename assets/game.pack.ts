import type {} from '@forgeax/engine/app';
import { definePack, definePackageId } from '@forgeax/engine/pack/source';
import { ok } from '@forgeax/engine/types';
import { joinPluginFiber, mountPluginAsset, type Plugin } from '@forgeax/engine/plugin';

/** CrownForge engine root: disables pointer lock for cursor-driven card UI and mounts world children. */
export const game: Plugin.Object<{ readonly children: readonly string[] }> = {
  name: 'crownforge/engine',
  inject: ['assets', 'pluginPrograms', 'gameHost'],
  async apply(ctx, config) {
    const definitions = config.children.map(async (guid) => {
      await ctx.assets?.readPluginDefinition(guid).catch(() => undefined);
      return guid;
    });
    await ctx.effect(async function* () {
      ctx.gameHost?.setPointerLockAllowed?.(false);
      for (const definition of definitions) {
        const result = await mountPluginAsset(ctx, await definition);
        if (!result.ok) throw result.error;
        yield joinPluginFiber(result.value);
      }
    });
  },
};

export default definePack({
  schemaVersion: '2.0.0', plugins: true,
  packageId: definePackageId('019fb7ce-3800-7000-8000-000000000000'),
  build: () => ok({
    'plugin/engine': {
      kind: 'plugin',
      module: { specifier: './game.pack.ts', export: 'game' },
      config: {
        children: [
          { $asset: 'ad08daa6-fd56-5e2e-8ada-26fc233183ec' },
        ],
      },
    },
  }),
});
