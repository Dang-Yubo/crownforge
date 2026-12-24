import type { BattleState } from './battle-types.ts';

/**
 * Decoupled Rule of Six (六次规则) enforcement module.
 *
 * Official KeyForge rule:
 * During a single turn, a player cannot play and/or use the same card and/or
 * other copies of that card (by card name) more than 6 times total.
 * Note: passive/delayed triggered abilities (such as active Full Moon stacks
 * firing when creatures enter play) do NOT count as playing or using the card.
 */
export const RULE_OF_SIX_LIMIT = 6;

export function getRuleOfSixCount(state: BattleState, cardName: string): number {
  return state.ruleOfSixCounts[cardName] ?? 0;
}

export function canSatisfyRuleOfSix(state: BattleState, cardName: string): boolean {
  return getRuleOfSixCount(state, cardName) < RULE_OF_SIX_LIMIT;
}

export function recordRuleOfSix(state: BattleState, cardName: string): number {
  const next = getRuleOfSixCount(state, cardName) + 1;
  state.ruleOfSixCounts[cardName] = next;
  return next;
}

export function resetRuleOfSix(state: BattleState): void {
  state.ruleOfSixCounts = {};
}
