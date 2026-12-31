import type { CampaignSaveState, HousePod } from '../../shared/campaign-contracts.ts';
import { cardCopyLimit, getCardBundle } from '../../shared/card-bundles.ts';
import { cardTier } from '../../shared/card-rarity.ts';
import { KEYFORGE_CARDS } from '../../shared/keyforge-cards.ts';
import { CAMPAIGN_PODS } from './campaign-pods.ts';

const cards = new Map(KEYFORGE_CARDS.map(card => [card.number, card]));
const values = { 普通: 10, 稀有: 20, 史诗: 50, 传说: 0 } as const;

export function overflowValue(number: string): number {
  const card = cards.get(number);
  return card && !getCardBundle(number) ? values[cardTier(card)] : 0;
}

function creditOverflow(save: CampaignSaveState, number: string) {
  const amber = overflowValue(number);
  if (!amber) return;
  save.crystalAmber += amber;
  (save.overflowReceipt ??= []).push(number);
}

function increment(counts: Record<string, number>, number: string): boolean {
  const count = counts[number] ?? 0;
  if (!cards.has(number) || count >= cardCopyLimit(number)) return false;
  counts[number] = count + 1;
  return true;
}

function podCounts(save: CampaignSaveState, onExcess?: (number: string) => void) {
  const counts: Record<string, number> = {};
  for (const pod of CAMPAIGN_PODS) {
    if (!save.unlockedPodIds.includes(pod.id)) continue;
    for (const n of pod.cards) if (!increment(counts, n)) onExcess?.(n);
  }
  return counts;
}

export function getOwnedCardCounts(save: CampaignSaveState): Record<string, number> {
  const counts = podCounts(save);
  for (const n of save.ownedBonusCards) increment(counts, n);
  return counts;
}

export function getOwnedCardCount(save: CampaignSaveState, number: string): number {
  return getOwnedCardCounts(save)[number] ?? 0;
}

export function addOwnedBonusCard(save: CampaignSaveState, number: string): boolean {
  if (!cards.has(number)) return false;
  if (getOwnedCardCount(save, number) >= cardCopyLimit(number)) {
    creditOverflow(save, number);
    return false;
  }
  save.ownedBonusCards.push(number);
  return true;
}

/** Pods remain immutable. Only newly acquired copies can generate a credit. */
export function grantPod(save: CampaignSaveState, pod: HousePod) {
  if (save.unlockedPodIds.includes(pod.id)) return;
  const counts = getOwnedCardCounts(save);
  for (const n of pod.cards) if (!increment(counts, n)) creditOverflow(save, n);
  save.unlockedPodIds.push(pod.id);
  const available = podCounts(save);
  save.ownedBonusCards = save.ownedBonusCards.filter(n => increment(available, n));
}

/** Reconcile existing grants once. Balance, receipt and marker are saved together. */
export function migrateCollection(save: CampaignSaveState) {
  if (save.collectionVersion === 2) return;
  const counts = podCounts(save, n => creditOverflow(save, n));
  save.ownedBonusCards = save.ownedBonusCards.filter(n => {
    if (increment(counts, n)) return true;
    creditOverflow(save, n);
    return false;
  });
  save.collectionVersion = 2;
}
