import type { CampaignChapterId, StageConfig } from '../../shared/campaign-contracts.ts';
import { STAGES_CH1_4 } from './stages-ch1-4.ts';
import { MASTER_TRIAL_STAGES, STAGES_CH5_8 } from './stages-ch5-8.ts';

export * from './campaign-pods.ts';
export * from './campaign-relics.ts';
export * from './campaign-storage.ts';
export * from './campaign-dialogues.ts';
export * from './tutorial-coach.ts';
export * from './minigame-modes.ts';
export { STAGES_CH1_4 } from './stages-ch1-4.ts';
export { MASTER_TRIAL_STAGES, STAGES_CH5_8 } from './stages-ch5-8.ts';

/** All 52 CrownForge Story Campaign stages (7 Houses × 7 stages + Ch8 Forgespire × 3 stages). */
export const ALL_CAMPAIGN_STAGES: readonly StageConfig[] = [
  ...STAGES_CH1_4,
  ...STAGES_CH5_8,
];

const STAGE_MAP = new Map<string, StageConfig>(
  [...ALL_CAMPAIGN_STAGES, ...MASTER_TRIAL_STAGES].map((s) => [s.id, s]),
);

export function getStageById(stageId: string): StageConfig {
  const found = STAGE_MAP.get(stageId);
  if (!found) throw new Error(`Unknown CrownForge campaign stage: ${stageId}`);
  return found;
}

export function getStagesByChapter(chapter: CampaignChapterId): readonly StageConfig[] {
  return ALL_CAMPAIGN_STAGES.filter((s) => s.chapter === chapter);
}

export function getNextStageId(stageId: string): string | null {
  const idx = ALL_CAMPAIGN_STAGES.findIndex((s) => s.id === stageId);
  if (idx < 0 || idx + 1 >= ALL_CAMPAIGN_STAGES.length) return null;
  return ALL_CAMPAIGN_STAGES[idx + 1]!.id;
}
