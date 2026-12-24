import type { KeyforgeCard } from '../shared/keyforge-cards.ts';
import type { BattleState, CreatureInPlay, PlayerSide, PlayerState, TurnEffectId, TurnEffectMap } from './battle-types.ts';
import type { CardEngineApi } from './cards/card-api.ts';

/**
 * Decoupled Per-Turn Stackable Effects Registry & Dispatcher.
 *
 * Every per-turn triggered effect or consumable charge is tracked as an integer stack count
 * inside `player.turnEffects` (never a boolean!), so playing/activating multiple copies of
 * Full Moon (#323), Crystal Hive (#182), Soft Landing (#177), Billy Pip (#190), Charge (#214),
 * Warsong (#018), Loot the Bodies (#010), Library Access (#115), or Take Hostages (#226)
 * always stacks cleanly and independently without cross-feature coupling.
 */

export interface TurnEffectRuntimeHooks {
  readonly gainAmber: (
    state: BattleState,
    side: PlayerSide,
    amount: number,
    reason?: string,
    fx?: { fromKind?: 'reap' | 'card-play' | 'effect' | 'steal'; sourceUid?: string },
  ) => number;
  readonly captureAmber: (state: BattleState, side: PlayerSide, cr: CreatureInPlay, amount: number) => number;
  readonly drawCards: (state: BattleState, side: PlayerSide, count: number) => number;
  readonly addLog: (state: BattleState, side: PlayerSide | 'system', text: string, tone?: 'forge' | 'combat' | 'amber' | 'info') => void;
  readonly recordCreatureBonusAmberTrigger: (state: BattleState, side: PlayerSide, count: number) => void;
  readonly engineApi: CardEngineApi;
}

export function createEmptyTurnEffects(): TurnEffectMap {
  return {};
}

export function clearTurnEffects(player: PlayerState): void {
  player.turnEffects = {};
}

export function getTurnEffectStacks(player: PlayerState, id: TurnEffectId): number {
  const n = player.turnEffects[id];
  return typeof n === 'number' && n > 0 ? n : 0;
}

export function addTurnEffect(player: PlayerState, id: TurnEffectId, stacks = 1): number {
  if (stacks <= 0) return getTurnEffectStacks(player, id);
  const next = getTurnEffectStacks(player, id) + stacks;
  player.turnEffects[id] = next;
  return next;
}

export function consumeTurnEffect(player: PlayerState, id: TurnEffectId, count = 1): boolean {
  const cur = getTurnEffectStacks(player, id);
  if (cur < count || count <= 0) return false;
  const rem = cur - count;
  if (rem <= 0) delete player.turnEffects[id];
  else player.turnEffects[id] = rem;
  return true;
}

/** Dispatches per-turn effects triggered when ANY card is played (e.g. #115 图书馆通行证). */
export function dispatchTurnEffectsOnCardPlayed(
  hooks: TurnEffectRuntimeHooks,
  state: BattleState,
  side: PlayerSide,
  card: KeyforgeCard,
): void {
  const p = state.players[side];
  const libStacks = getTurnEffectStacks(p, 'library-access');
  if (libStacks > 0 && card.number !== '115') {
    const drawn = hooks.drawCards(state, side, libStacks);
    if (drawn > 0) {
      hooks.addLog(state, side, `「图书馆通行证」${libStacks > 1 ? `×${libStacks} ` : ''}触发：抽取 ${drawn} 张牌！`, 'info');
    }
  }
}

/** Dispatches per-turn effects triggered when a creature is played (e.g. #323 满月, #214 冲锋陷阵). */
export function dispatchTurnEffectsOnCreaturePlayed(
  hooks: TurnEffectRuntimeHooks,
  state: BattleState,
  side: PlayerSide,
  creature: CreatureInPlay,
): void {
  const p = state.players[side];
  const opp = state.players[side === 'player' ? 'ai' : 'player'];

  // #323 满月: each active Full Moon triggers independently (+1 Æmber per stack)
  const fullMoonStacks = getTurnEffectStacks(p, 'full-moon');
  if (fullMoonStacks > 0) {
    let totalGained = 0;
    for (let i = 0; i < fullMoonStacks; i += 1) {
      const label = fullMoonStacks > 1 ? `「满月」效果 (${i + 1}/${fullMoonStacks})` : '「满月」效果';
      const gained = hooks.gainAmber(state, side, 1, label, { fromKind: 'effect', sourceUid: creature.uid });
      if (gained > 0) totalGained += gained;
    }
    if (totalGained > 0) {
      hooks.recordCreatureBonusAmberTrigger(state, side, fullMoonStacks);
    }
  }

  // #214 冲锋陷阵: each active stack deals 2 damage to an enemy creature
  const chargeStacks = getTurnEffectStacks(p, 'charge-damage');
  if (chargeStacks > 0 && opp.battleline.length > 0 && p.battleline.includes(creature)) {
    const prompt =
      chargeStacks > 1
        ? `「冲锋陷阵」(1/${chargeStacks})：选择造成 2 点伤害的敌方生物`
        : '「冲锋陷阵」：选择造成 2 点伤害的敌方生物';
    hooks.engineApi.promptCreature(state, side, creature.uid, '冲锋陷阵', opp.battleline, '214', 'charge-2', prompt, {
      extra: { remaining: chargeStacks, total: chargeStacks },
    });
  }
}

/** Dispatches per-turn effects triggered when a creature reaps (e.g. #182 水晶蜂城). */
export function dispatchTurnEffectsOnCreatureReaped(
  hooks: TurnEffectRuntimeHooks,
  state: BattleState,
  side: PlayerSide,
  creature: CreatureInPlay,
): void {
  const p = state.players[side];
  const hiveStacks = getTurnEffectStacks(p, 'crystal-hive');
  if (hiveStacks > 0) {
    for (let i = 0; i < hiveStacks; i += 1) {
      const label = hiveStacks > 1 ? `「水晶蜂城」收获加成 (${i + 1}/${hiveStacks})` : '「水晶蜂城」收获加成';
      hooks.gainAmber(state, side, 1, label, { fromKind: 'reap', sourceUid: creature.uid });
    }
  }
}

/** Dispatches per-turn effects triggered when a friendly creature fights (e.g. #018 战歌, #226 扣押人质). */
export function dispatchTurnEffectsOnCreatureFought(
  hooks: TurnEffectRuntimeHooks,
  state: BattleState,
  attackerSide: PlayerSide,
  attacker: CreatureInPlay,
): void {
  const p = state.players[attackerSide];

  const warsongStacks = getTurnEffectStacks(p, 'warsong');
  if (warsongStacks > 0) {
    hooks.gainAmber(
      state,
      attackerSide,
      warsongStacks,
      warsongStacks > 1 ? `「战歌」×${warsongStacks} 战斗激励` : '「战歌」战斗激励',
      { fromKind: 'effect', sourceUid: attacker.uid },
    );
  }

  const hostageStacks = getTurnEffectStacks(p, 'take-hostages');
  if (hostageStacks > 0) {
    hooks.captureAmber(state, attackerSide, attacker, hostageStacks);
  }
}

/** Dispatches per-turn effects triggered when an enemy creature is destroyed during the active turn (e.g. #010 搜刮尸体, #041 地精搜刮者). */
export function dispatchTurnEffectsOnEnemyDestroyed(
  hooks: TurnEffectRuntimeHooks,
  state: BattleState,
  activeSide: PlayerSide,
): void {
  const activeP = state.players[activeSide];
  const lootStacks = getTurnEffectStacks(activeP, 'loot-bodies');
  if (lootStacks > 0) {
    hooks.gainAmber(
      state,
      activeSide,
      lootStacks,
      lootStacks > 1 ? `「搜刮尸体」×${lootStacks} 战利品` : '「搜刮尸体」战利品',
    );
  }
}
