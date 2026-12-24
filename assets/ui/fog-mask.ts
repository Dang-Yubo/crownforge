import type { KeyforgeCard } from '../shared/keyforge-cards.ts';
import type { BattleState, BattleVisualEvent, CreatureInPlay, PlayerSide } from '../game/battle-types.ts';

/**
 * Decoupled Fog-of-Shadows (Stage 3-4) Masking Module.
 *
 * Guarantees zero information leakage for unrevealed AI creatures across:
 * 1. Board creature art & rarity frames (`isCreatureHiddenByFog`)
 * 2. Center card-play flight showcase (`shouldMaskVisualCardEvent` + `FOG_SHROUD_CARD_SVG`)
 * 3. Right-hand battle activity log (`maskLogTextForFog`)
 */

export const FOG_SHROUD_CARD_SVG =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 220 308">` +
      `<defs>` +
        `<radialGradient id="fg" cx="50%" cy="44%" r="62%">` +
          `<stop offset="0%" stop-color="#5d2b8a"/>` +
          `<stop offset="58%" stop-color="#250f3d"/>` +
          `<stop offset="100%" stop-color="#0d0518"/>` +
        `</radialGradient>` +
        `<linearGradient id="rim" x1="0%" y1="0%" x2="100%" y2="100%">` +
          `<stop offset="0%" stop-color="#c996ff"/>` +
          `<stop offset="50%" stop-color="#6b3fa0"/>` +
          `<stop offset="100%" stop-color="#e2c2ff"/>` +
        `</linearGradient>` +
      `</defs>` +
      `<rect width="220" height="308" rx="14" fill="url(#fg)" stroke="url(#rim)" stroke-width="5"/>` +
      `<rect x="12" y="12" width="196" height="284" rx="9" fill="none" stroke="#9e6fd6" stroke-opacity="0.45" stroke-width="1.5" stroke-dasharray="6 4"/>` +
      `<circle cx="110" cy="144" r="54" fill="#170828" fill-opacity="0.72" stroke="#c794ff" stroke-opacity="0.65" stroke-width="2"/>` +
      `<text x="110" y="164" text-anchor="middle" font-family="PingFang SC, sans-serif" font-size="68" font-weight="900" fill="#ebd3ff">？</text>` +
      `<text x="110" y="248" text-anchor="middle" font-family="PingFang SC, sans-serif" font-size="16" font-weight="800" fill="#cfa6f7">迷雾潜伏</text>` +
    `</svg>`,
  );

/** Returns true whenever Fog of Shadows is actively shrouding unrevealed enemy units. */
export function isFogOfShadowsActive(state: BattleState | null | undefined): boolean {
  if (!state || state.matchConfig?.minigameId !== 'fog-of-shadows') return false;
  return state.customState?.lightningActive !== true;
}

/** Returns true if a specific board creature is currently hidden under Fog of Shadows. */
export function isCreatureHiddenByFog(
  state: BattleState,
  side: PlayerSide,
  cr: CreatureInPlay,
): boolean {
  if (side !== 'ai' || !isFogOfShadowsActive(state)) return false;
  const bag = state.customState ?? {};
  const revealed = Array.isArray(bag.fogRevealedUids) ? (bag.fogRevealedUids as string[]) : [];
  return !revealed.includes(cr.uid);
}

/** Collects names of all AI creatures currently concealed by Fog of Shadows. */
export function getFogHiddenEnemyCreatureNames(state: BattleState): Set<string> {
  const hidden = new Set<string>();
  if (!isFogOfShadowsActive(state)) return hidden;
  for (const cr of state.players.ai.battleline) {
    if (isCreatureHiddenByFog(state, 'ai', cr)) {
      hidden.add(cr.card.name);
    }
  }
  return hidden;
}

/** Returns true if a `card-play` visual showcase event must be masked by Fog of Shadows. */
export function shouldMaskVisualCardEvent(
  state: BattleState,
  evt: BattleVisualEvent,
  lookupCard: (cardNumber: string) => KeyforgeCard | undefined,
): boolean {
  if (!isFogOfShadowsActive(state)) return false;
  if (evt.kind !== 'card-play' || evt.side !== 'ai' || !evt.cardNumber) return false;
  const card = lookupCard(evt.cardNumber);
  return card?.type === '生物';
}

/** Masks any currently concealed enemy creature names & summon details in the battle activity log. */
export function maskLogTextForFog(state: BattleState, localizedText: string): string {
  const hiddenNames = getFogHiddenEnemyCreatureNames(state);
  if (hiddenNames.size === 0) return localizedText;

  let out = localizedText;
  for (const name of hiddenNames) {
    const token = `「${name}」`;
    if (out.includes(token)) {
      out = out.split(token).join('「迷雾潜影」');
    }
  }
  // Also conceal printed Æmber/play phrasing when a hidden creature enters the fog
  out = out.replace(/敌方打出了生物「迷雾潜影」(?:（\+?\d+\s*琥珀）)?。?/g, '敌方有 1 名未知生物潜入了迷雾战线！');
  return out;
}
