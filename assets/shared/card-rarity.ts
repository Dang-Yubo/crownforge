import type { KeyforgeCard, RarityZh } from './keyforge-cards.ts';

/** Keep the printed set metadata intact; gameplay and UI use these tiers. */
const PRINTED_TIER = {
  普通: '普通',
  罕见: '稀有',
  稀有: '史诗',
  变体: '传说',
  固定: '传说',
} as const satisfies Record<RarityZh, string>;

export type CardTier = typeof PRINTED_TIER[RarityZh];
export const TIER_SYMBOL = { 普通: '●', 稀有: '◆', 史诗: '★', 传说: '✧' } as const satisfies Record<CardTier, string>;

// Only Time Traveller and Pestilence override their printed star. Bundle membership
// controls deck construction and draws, not the rarity of individual cards.
const LEGENDARY_OVERRIDES = new Set(['153', '248']);

export function cardTier(card: Pick<KeyforgeCard, 'number' | 'rarity'>): CardTier {
  return LEGENDARY_OVERRIDES.has(card.number) ? '传说' : PRINTED_TIER[card.rarity];
}

export function rarityLabel(card: KeyforgeCard): string {
  const tier = cardTier(card);
  return `${TIER_SYMBOL[tier]} ${tier}`;
}
