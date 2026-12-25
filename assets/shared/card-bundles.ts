import type { HouseId } from './keyforge-cards.ts';

export const LOGOS_TIME_BUNDLE = ['111', '153'] as const;
export const SANCTUM_HORSEMEN_BUNDLE = ['246', '247', '248', '249'] as const;
export const DIS_SIN_LORDS_BUNDLE = ['089', '090', '091'] as const;

export interface CardBundle {
  readonly house: HouseId;
  readonly name: string;
  readonly cards: readonly string[];
  /** Chance to include the entire group when generating a random house pod. */
  readonly podChance: number;
}

export const CARD_BUNDLES: readonly CardBundle[] = [
  { house: 'logos', name: '穿越自助与时间旅行者', cards: LOGOS_TIME_BUNDLE, podChance: 0.35 },
  { house: 'sanctum', name: '天启四骑士', cards: SANCTUM_HORSEMEN_BUNDLE, podChance: 0.32 },
  { house: 'dis', name: '一、二、三宗罪之主', cards: DIS_SIN_LORDS_BUNDLE, podChance: 0.32 },
];

const BY_CARD = new Map(CARD_BUNDLES.flatMap((bundle) => bundle.cards.map((n) => [n, bundle] as const)));

export function getCardBundle(number: string): CardBundle | undefined {
  return BY_CARD.get(number);
}

/** Works for a single pod and for a full deck, including legacy saves. */
export function bundleError(cards: readonly string[]): string | undefined {
  const counts = new Map<string, number>();
  for (const n of cards) {
    if (BY_CARD.has(n)) counts.set(n, (counts.get(n) ?? 0) + 1);
  }
  for (const bundle of CARD_BUNDLES) {
    if (bundle.cards.some((n) => counts.has(n)) && !bundle.cards.every((n) => counts.get(n) === 1)) {
      return `「${bundle.name}」须整组加入，每种限 1 张`;
    }
  }
}
