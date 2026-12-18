import { definePack } from '@forgeax/engine/pack/source';
import type { Plugin } from '@forgeax/engine/plugin';
import { ok } from '@forgeax/engine/types';
import {
  OVERWORLD_PORT_CHANNEL,
  type CampaignChapterId,
  type GameScreenId,
  type OverworldToEngineMsg,
} from '../shared/campaign-contracts.ts';
import { PACKAGE_IDS } from '../shared/asset-refs.ts';

export const overworld: Plugin.Object = {
  name: 'crownforge/overworld',
  inject: ['gameHost'],
  apply(ctx) {
    const host = ctx.gameHost;
    let screen: GameScreenId = 'menu';
    let activeChapter: CampaignChapterId = 1;
    let selectedStageId: string | null = null;
    let currentStageId = '1-1';
    let unlockedChapters: readonly CampaignChapterId[] = [1];

    ctx.effect(() => {
      const port = host?.port;
      const receive = (event: MessageEvent<OverworldToEngineMsg>) => {
        const msg = event.data;
        if (msg?.channel !== OVERWORLD_PORT_CHANNEL) return;
        switch (msg.kind) {
          case 'set-screen':
            screen = msg.screen;
            break;
          case 'focus-chapter':
            activeChapter = msg.chapter;
            break;
          case 'focus-stage':
            selectedStageId = msg.stageId;
            activeChapter = msg.chapter;
            break;
          case 'sync-progress':
            currentStageId = msg.currentStageId;
            unlockedChapters = msg.unlockedChapters;
            break;
        }
      };
      port?.addEventListener('message', receive);
      port?.start?.();
      const unregister = host?.gameProjection?.registerRead({
        id: 'crownforge.overworld',
        title: 'CrownForge Campaign Map',
        description: 'Campaign screen, active chapter, selected landmark and campaign progress.',
        read: () => ({ screen, activeChapter, selectedStageId, currentStageId, unlockedChapters: [...unlockedChapters] }),
      });
      return () => {
        unregister?.();
        port?.removeEventListener('message', receive);
      };
    }, 'crownforge/overworld');
  },
};

export default definePack({
  schemaVersion: '2.0.0',
  plugins: true,
  packageId: PACKAGE_IDS.overworld,
  name: 'CrownForge / Overworld Plugin',
  build: () => ok({
    'plugin/overworld': {
      kind: 'plugin',
      module: { specifier: './overworld.pack.ts', export: 'overworld' },
    },
  }),
});
