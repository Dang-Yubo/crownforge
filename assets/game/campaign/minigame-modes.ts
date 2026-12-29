import type { HouseId } from '../../shared/keyforge-cards.ts';
import type {
  BossPhaseSpec,
  CharacterBustId,
  EnvironmentId,
  MinigameId,
} from '../../shared/campaign-contracts.ts';
import {
  addLog,
  chainDrawPenalty,
  ensureMatchStats,
  evaluateCustomOutcome,
  getCrownsToWin,
  getEngineApi,
  isOnFlank,
  otherSide,
  registerCampaignHookRunner,
  resolvePendingChoice,
} from '../battle-engine.ts';
import type {
  ArtifactInPlay,
  BattleFxEvent,
  BattleState,
  CampaignHookRunner,
  CardInstance,
  CreatureInPlay,
  PlayerSide,
  ScenarioHook,
} from '../battle-types.ts';
import { getCardByNumber } from '../decks.ts';
import type { CardEngineApi } from '../cards/card-api.ts';
import {
  advanceTutorialOnAction,
  applyTutorialStepGrants,
  isTutorialActionAllowed,
} from './tutorial-coach.ts';

/* ============================================================================
 * Serializable State Contracts (stored under `state.customState`)
 * ============================================================================ */

export type VaultCrateKind = 'green' | 'gold' | 'blessing' | 'black';

export interface VaultCrateSlot {
  readonly index: number;
  readonly kind: VaultCrateKind;
  /** Visual appearance on the stone altar BEFORE cracking ('gold' gilded urn vs 'mystery' mossy rune urn). */
  readonly appearance: 'mystery' | 'gold';
  opened: boolean;
  readonly cardNumber?: string;
  readonly rewardAmber?: number;
  readonly rewardLabel: string;
}

export type BoulderThrowKind = 'boulder' | 'barrel' | 'horn';

export interface ImpOffer {
  readonly index: number;
  readonly cardNumber: string;
  readonly name: string;
  readonly cost: number;
  readonly type: '生物' | '行动' | '升级';
  readonly label: string;
}

export interface DevilBargainOffer {
  readonly id: string;
  readonly turn: number;
  readonly title: string;
  readonly description: string;
  readonly playerAmber: number;
  readonly playerDraw: number;
  readonly playerChains: number;
  readonly aiHalfAmber: number;
  readonly aiHalfDraw: number;
  resolved: boolean;
  accepted?: boolean;
}

export interface BossCutscenePayload {
  readonly bossId: string;
  readonly phase: 1 | 2 | 3;
  readonly title: string;
  readonly quote: string;
  readonly speaker: string;
  readonly speakerCard?: string;
  readonly bustId?: CharacterBustId;
  readonly effectKey: string;
  readonly turn: number;
}

interface RelicRuntimeState {
  firstSparkUsed: boolean;
  bearCharmUsedThisTurn: boolean;
  bearCharmTotalUses: number;
  volcanicDrumUsedThisTurn: boolean;
  smugglerStealsThisTurn: number;
  marsReadyUsedCount: number;
  chainBreakerUsed: boolean;
  soulLanternUsedThisTurn: boolean;
  sovereignForgeUsed: boolean;
}

interface EnvRuntimeState {
  quantumSurgeUsedThisTurn: boolean;
  orbitalScanUsedThisTurn: boolean;
  soulTaxUsedThisTurn: boolean;
  holyBlessingUsedThisTurn: boolean;
  spireAllyTurnIndex: number;
  lastSpireAllyHouse?: HouseId;
  lastSpireBlessingDesc?: string;
}

/* ============================================================================
 * Module-level Fx Deduplication (WeakSets keep `state.customState` 100% JSON)
 * ============================================================================ */

const relicFxSeen = new WeakSet<BattleFxEvent>();
const fogFxSeen = new WeakSet<BattleFxEvent>();
const minecartFxSeen = new WeakSet<BattleFxEvent>();
const tutorialFxSeen = new WeakSet<BattleFxEvent>();

const ICONIC_SEVEN_HOUSE_POOL: readonly string[] = [
  '345', '347', '349', '351', '362', '325',
  '037', '001', '009', '031', '033', '046',
  '267', '273', '275', '302', '307', '314',
  '115', '139', '144', '145', '153', '154',
  '166', '172', '182', '192', '195', '206',
  '054', '059', '075', '083', '087', '093',
  '217', '225', '230', '231', '239', '246', '247', '248', '249',
];

const DEFAULT_ALLY_ROTATION: readonly HouseId[] = [
  'untamed',
  'brobnar',
  'shadows',
  'logos',
  'mars',
  'dis',
  'sanctum',
];

const DEFAULT_BOWLING_WAVES: readonly (readonly string[])[] = [
  ['351', '041', '350', '358'],
  ['351', '043', '350', '034'],
  ['350', '041', '358', '345'],
];

const DEFAULT_LAST_STAND_WAVES: readonly (readonly string[])[] = [
  ['255', '259', '032'],
  ['240', '258', '046'],
  ['252', '256', '205'],
];

const DEFAULT_IMP_OFFER_SPECS: readonly {
  readonly cardNumber: string;
  readonly cost: number;
  readonly type: '生物' | '行动' | '升级';
  readonly label: string;
}[] = [
  { cardNumber: '070', cost: 3, type: '行动', label: '赤热护甲 (破甲灼烧)' },
  { cardNumber: '083', cost: 2, type: '生物', label: '尘埃小鬼 (遗愿+2珀)' },
  { cardNumber: '105', cost: 4, type: '升级', label: '从属项圈 (夺取控制)' },
  { cardNumber: '058', cost: 3, type: '行动', label: '恐惧 (弹回守卫)' },
  { cardNumber: '363', cost: 3, type: '生物', label: '尼弗猿猴 (无视嘲讽)' },
  { cardNumber: '009', cost: 3, type: '行动', label: '熔岩火球 (4伤+溅射2伤)' },
];

const DEVIL_BARGAIN_TEMPLATES: readonly {
  readonly title: string;
  readonly description: string;
  readonly playerAmber: number;
  readonly playerDraw: number;
  readonly playerChains: number;
  readonly aiHalfAmber: number;
  readonly aiHalfDraw: number;
}[] = [
  {
    title: '恶魔金库契约',
    description: '接受：获得 +4 琥珀并抽 2 牌，背负 4 层枷锁；拒绝：敌方获得 +2 琥珀并抽 1 牌。',
    playerAmber: 4,
    playerDraw: 2,
    playerChains: 4,
    aiHalfAmber: 2,
    aiHalfDraw: 1,
  },
  {
    title: '冥火超频契约',
    description: '接受：获得 +2 琥珀并抽 2 牌，背负 3 层枷锁；拒绝：敌方获得 +1 琥珀并抽 1 牌。',
    playerAmber: 2,
    playerDraw: 2,
    playerChains: 3,
    aiHalfAmber: 1,
    aiHalfDraw: 1,
  },
  {
    title: '深渊血誓契约',
    description: '接受：获得 +4 琥珀，背负 3 层枷锁；拒绝：敌方获得 +2 琥珀。',
    playerAmber: 4,
    playerDraw: 0,
    playerChains: 3,
    aiHalfAmber: 2,
    aiHalfDraw: 0,
  },
];

/* ============================================================================
 * Shared Helpers
 * ============================================================================ */

function ensureCustomState(state: BattleState): Record<string, unknown> {
  if (!state.customState) {
    state.customState = {};
  }
  return state.customState;
}

function makeCardInstance(
  state: BattleState,
  cardNumber: string,
  owner: PlayerSide,
  prefix = 'camp',
): CardInstance {
  state.nextUid += 1;
  return {
    uid: `${prefix}-${state.nextUid}`,
    card: getCardByNumber(cardNumber),
    owner,
  };
}

function spawnCreatureForSide(
  api: CardEngineApi,
  state: BattleState,
  side: PlayerSide,
  cardNumber: string,
  options?: { ready?: boolean; flank?: 'left' | 'right'; prefix?: string },
): CreatureInPlay | null {
  const inst = makeCardInstance(state, cardNumber, side, options?.prefix ?? 'spawn');
  return api.putCreatureIntoPlay(state, side, inst, {
    ready: options?.ready,
    flank: options?.flank,
  });
}

function spawnArtifactForSide(
  state: BattleState,
  side: PlayerSide,
  cardNumber: string,
  exhausted = false,
): ArtifactInPlay {
  const inst = makeCardInstance(state, cardNumber, side, 'art');
  const art: ArtifactInPlay = {
    uid: inst.uid,
    card: inst.card,
    owner: side,
    exhausted,
  };
  state.players[side].artifacts.push(art);
  state.fxQueue.push({ kind: 'summon', uid: art.uid, side, cardType: '神器' });
  return art;
}

function archiveTopCards(state: BattleState, side: PlayerSide, count: number): number {
  const p = state.players[side];
  let archived = 0;
  for (let i = 0; i < count; i++) {
    if (p.deck.length === 0) break;
    const top = p.deck.pop();
    if (!top) break;
    p.archive.push(top);
    state.fxQueue.push({
      kind: 'deck-top-fx',
      side,
      cardNumber: top.card.number,
      cardName: top.card.name,
      mode: 'archive',
      hiddenFace: side === 'ai',
    });
    archived += 1;
  }
  return archived;
}

/* ============================================================================
 * LAYER A — All 14 Campaign Relics (`playerRelics` + `awakenedRelicId`)
 * ============================================================================ */

function getRelicState(state: BattleState): RelicRuntimeState {
  const bag = ensureCustomState(state);
  if (!bag.relicState || typeof bag.relicState !== 'object') {
    bag.relicState = {
      firstSparkUsed: false,
      bearCharmUsedThisTurn: false,
      bearCharmTotalUses: 0,
      volcanicDrumUsedThisTurn: false,
      smugglerStealsThisTurn: 0,
      marsReadyUsedCount: 0,
      chainBreakerUsed: false,
      soulLanternUsedThisTurn: false,
      sovereignForgeUsed: false,
    } satisfies RelicRuntimeState;
  }
  return bag.relicState as RelicRuntimeState;
}

function hasRelic(state: BattleState, relicId: string): boolean {
  return Boolean(state.matchConfig?.playerRelics?.includes(relicId));
}

function isRelicAwakened(state: BattleState, relicId: string): boolean {
  return (
    hasRelic(state, relicId) &&
    (state.matchConfig?.awakenedRelicId === relicId ||
      Boolean(state.matchConfig?.awakenedRelicIds?.includes(relicId)))
  );
}

export interface RelicHudStatus {
  /** Compact inline counter/badge shown on the HUD pill (e.g. `1/1`, `2/3`, `本局已用`). */
  readonly badge?: string;
  /** True when this relic has no remaining charges (for the match or for the current turn). */
  readonly spent: boolean;
  /** Extra status sentence appended to the hover tooltip. */
  readonly statusNote?: string;
}

/**
 * Decoupled read-only HUD status projector for equipped campaign relics.
 * UI consumes this contract without coupling to internal `customState.relicState` fields.
 */
export function getRelicHudStatus(state: BattleState, relicId: string): RelicHudStatus {
  const raw = (state.customState as { relicState?: Partial<RelicRuntimeState> } | undefined)?.relicState;
  const aw = isRelicAwakened(state, relicId);
  switch (relicId) {
    case 'relic-mars-stabilizer': {
      const cap = aw ? 2 : 1;
      const used = raw?.marsReadyUsedCount ?? 0;
      const left = Math.max(0, cap - used);
      return left > 0
        ? { badge: `${left}/${cap}`, spent: false, statusNote: `本局剩余 ${left}/${cap} 次（每局触发，非每回合）。` }
        : { badge: '本局已用', spent: true, statusNote: `本局已触发 ${cap}/${cap} 次（本局不再触发）。` };
    }
    case 'relic-first-spark': {
      const used = Boolean(raw?.firstSparkUsed);
      return used
        ? { badge: '本局已用', spent: true, statusNote: '本局首次熔铸减费已触发。' }
        : { badge: '待触发', spent: false, statusNote: '本局首次熔铸王冠碎片时自动生效。' };
    }
    case 'relic-bear-flute-charm': {
      const maxUses = aw ? 5 : 3;
      const total = raw?.bearCharmTotalUses ?? 0;
      const left = Math.max(0, maxUses - total);
      if (left === 0) return { badge: '本局已用', spent: true, statusNote: `本局已触发上限 ${maxUses}/${maxUses} 次。` };
      if (raw?.bearCharmUsedThisTurn) {
        return { badge: `${left}/${maxUses}`, spent: true, statusNote: `本回合已触发，本局仍余 ${left}/${maxUses} 次。` };
      }
      return { badge: `${left}/${maxUses}`, spent: false, statusNote: `本局剩余 ${left}/${maxUses} 次（每回合至多 1 次）。` };
    }
    case 'relic-volcanic-drum':
      return raw?.volcanicDrumUsedThisTurn
        ? { badge: '本回合已用', spent: true, statusNote: '本回合战斗击杀悬赏已触发，下回合重置。' }
        : { spent: false };
    case 'relic-smuggler-ledger': {
      const cap = aw ? 2 : 1;
      const used = raw?.smugglerStealsThisTurn ?? 0;
      const left = Math.max(0, cap - used);
      return left === 0
        ? { badge: '本回合已用', spent: true, statusNote: `本回合已触发 ${cap}/${cap} 次，下回合重置。` }
        : cap > 1
        ? { badge: `${left}/${cap}`, spent: false, statusNote: `本回合剩余 ${left}/${cap} 次。` }
        : { spent: false };
    }
    case 'relic-babble-bookmark':
      return { badge: '开局已生效', spent: true, statusNote: '已在第 1 回合开局自动归档牌库顶卡牌。' };
    case 'relic-quantum-lens':
      if (aw) return { spent: false };
      return state.turn > 6
        ? { badge: '已结束', spent: true, statusNote: '前 3 轮手牌扩容效果已结束。' }
        : { badge: '前3轮', spent: false };
    case 'relic-chain-breaker':
      return raw?.chainBreakerUsed
        ? { badge: '本局已用', spent: true, statusNote: '本局枷锁抵消已触发。' }
        : { badge: '待触发', spent: false };
    case 'relic-soul-lantern':
      return raw?.soulLanternUsedThisTurn
        ? { badge: '本回合已用', spent: true, statusNote: '本回合亡语续牌已触发，下回合重置。' }
        : { spent: false };
    case 'relic-sovereign-seal':
      return raw?.sovereignForgeUsed
        ? { badge: '本局已用', spent: true, statusNote: '开局归档与首次熔铸减费均已触发。' }
        : { badge: '减费待用', spent: false, statusNote: '本局首次熔铸减费 -1 琥珀尚未触发。' };
    default:
      return { spent: false };
  }
}

function syncRelicFx(state: BattleState): void {
  const relics = state.matchConfig?.playerRelics;
  if (!relics || relics.length === 0) return;

  const rs = getRelicState(state);
  const api = getEngineApi();

  for (const evt of state.fxQueue) {
    if (relicFxSeen.has(evt)) continue;
    relicFxSeen.add(evt);

    // 5. relic-shadow-cloak: opponent cannot steal your last 1 Æmber
    if (
      hasRelic(state, 'relic-shadow-cloak') &&
      evt.kind === 'amber-lose' &&
      evt.side === 'player' &&
      evt.reason === 'steal' &&
      evt.amount > 0 &&
      state.players.player.amber === 0
    ) {
      state.players.player.amber = 1;
      if (state.players.ai.amber > 0) {
        state.players.ai.amber -= 1;
      }
      addLog(state, 'player', '圣物「斯瓦尔暗篷」护住了你池中最后 1 枚琥珀！', 'amber');
    }

    // 6. relic-smuggler-ledger: first 1 (awakened: 2) steals per turn grant +1 bonus Æmber
    if (
      hasRelic(state, 'relic-smuggler-ledger') &&
      evt.kind === 'amber-gain' &&
      evt.toSide === 'player' &&
      evt.fromKind === 'steal' &&
      evt.amount > 0
    ) {
      const cap = isRelicAwakened(state, 'relic-smuggler-ledger') ? 2 : 1;
      if (rs.smugglerStealsThisTurn < cap) {
        rs.smugglerStealsThisTurn += 1;
        api.gainAmber(state, 'player', 1, '圣物「走私账本」黑市分红');
      }
    }

    // 11. relic-chain-breaker: negate up to 2 (awakened: 4) chains on first chain gain
    if (
      hasRelic(state, 'relic-chain-breaker') &&
      evt.kind === 'chain-fx' &&
      evt.side === 'player' &&
      evt.delta > 0 &&
      !rs.chainBreakerUsed
    ) {
      rs.chainBreakerUsed = true;
      const limit = isRelicAwakened(state, 'relic-chain-breaker') ? 4 : 2;
      const negated = Math.min(evt.delta, limit, state.players.player.chains);
      if (negated > 0) {
        state.players.player.chains -= negated;
        addLog(
          state,
          'player',
          `圣物「黑铁断链钳」震碎了 ${negated} 层枷锁（剩余 ${state.players.player.chains} 层）！`,
          'info',
        );
      }
    }
  }
}

function buildRelicsHook(state: BattleState): ScenarioHook | null {
  const relics = state.matchConfig?.playerRelics;
  if (!relics || relics.length === 0) return null;

  return {
    id: 'campaign-relics',

    onMatchStart(api, st) {
      getRelicState(st);

      // 5. relic-shadow-cloak: +1 (awakened: +2) starting Æmber
      if (hasRelic(st, 'relic-shadow-cloak')) {
        const bonus = isRelicAwakened(st, 'relic-shadow-cloak') ? 2 : 1;
        api.gainAmber(st, 'player', bonus, '圣物「斯瓦尔暗篷」开局赠珀');
      }

      // 7. relic-babble-bookmark: archive top 1 (awakened: 2) cards of deck
      if (hasRelic(st, 'relic-babble-bookmark')) {
        const count = isRelicAwakened(st, 'relic-babble-bookmark') ? 2 : 1;
        const moved = archiveTopCards(st, 'player', count);
        if (moved > 0) {
          addLog(st, 'player', `圣物「喋语书签」开局自动归档牌库顶 ${moved} 张卡牌！`, 'info');
        }
      }

      // 14. relic-sovereign-seal: archive top 1 card (+2 Æmber if awakened)
      if (hasRelic(st, 'relic-sovereign-seal')) {
        const moved = archiveTopCards(st, 'player', 1);
        if (moved > 0) {
          addLog(st, 'player', '圣物「原初共鸣印」开局自动归档牌库顶 1 张卡牌！', 'info');
        }
        if (isRelicAwakened(st, 'relic-sovereign-seal')) {
          api.gainAmber(st, 'player', 2, '觉醒圣物「原初共鸣印」真冠赠珀');
        }
      }
    },

    onTurnStart(_api, st) {
      const rs = getRelicState(st);
      rs.bearCharmUsedThisTurn = false;
      rs.volcanicDrumUsedThisTurn = false;
      rs.smugglerStealsThisTurn = 0;
      rs.soulLanternUsedThisTurn = false;
    },

    modifyForgeCost(st, side, baseCost) {
      if (side !== 'player') return baseCost;
      const rs = getRelicState(st);
      let cost = baseCost;
      // 1. relic-first-spark: -1 (awakened: -2) on first forge
      if (hasRelic(st, 'relic-first-spark') && !rs.firstSparkUsed) {
        cost -= isRelicAwakened(st, 'relic-first-spark') ? 2 : 1;
      }
      // 14. relic-sovereign-seal: -1 on first forge
      if (hasRelic(st, 'relic-sovereign-seal') && !rs.sovereignForgeUsed) {
        cost -= 1;
      }
      return Math.max(0, cost);
    },

    onAfterForge(_api, st, side) {
      if (side !== 'player') return;
      const rs = getRelicState(st);
      if (hasRelic(st, 'relic-first-spark')) rs.firstSparkUsed = true;
      if (hasRelic(st, 'relic-sovereign-seal')) rs.sovereignForgeUsed = true;
    },

    modifyAmberGain(st, side, amount, source) {
      if (side !== 'player' || amount <= 0) return amount;
      const rs = getRelicState(st);

      // 2. relic-bear-flute-charm: first reap each turn +1 Æmber (max 3; awakened: max 5)
      if (hasRelic(st, 'relic-bear-flute-charm') && source === 'reap' && !rs.bearCharmUsedThisTurn) {
        const maxUses = isRelicAwakened(st, 'relic-bear-flute-charm') ? 5 : 3;
        if (rs.bearCharmTotalUses < maxUses) {
          rs.bearCharmUsedThisTurn = true;
          rs.bearCharmTotalUses += 1;
          addLog(
            st,
            'player',
            `圣物「巨熊露瓶」触发：首次收获额外 +1 琥珀（${rs.bearCharmTotalUses}/${maxUses}）！`,
            'amber',
          );
          return amount + 1;
        }
      }

      return amount;
    },

    modifyCreaturePower(st, side, cr, basePower) {
      if (side !== 'player') return basePower;
      // 3. relic-crag-anvil: friendly flank creatures +1 (awakened: +2) power
      if (hasRelic(st, 'relic-crag-anvil')) {
        const bl = st.players.player.battleline;
        const idx = bl.indexOf(cr);
        if (idx >= 0 && isOnFlank(bl, idx)) {
          return basePower + (isRelicAwakened(st, 'relic-crag-anvil') ? 2 : 1);
        }
      }
      return basePower;
    },

    modifyCreatureArmor(st, side, cr, baseArmor) {
      if (side !== 'player') return baseArmor;
      // 13. relic-opened-eye: friendly flank creatures +1 armor (awakened: ALL friendly creatures +1 armor)
      if (hasRelic(st, 'relic-opened-eye')) {
        if (isRelicAwakened(st, 'relic-opened-eye')) {
          return baseArmor + 1;
        }
        const bl = st.players.player.battleline;
        const idx = bl.indexOf(cr);
        if (idx >= 0 && isOnFlank(bl, idx)) {
          return baseArmor + 1;
        }
      }
      return baseArmor;
    },

    onCardPlayed(api, st, side, inst) {
      syncRelicFx(st);
      if (side !== 'player') return;
      const rs = getRelicState(st);

      // 9. relic-mars-stabilizer: first 1 (awakened: 2) creatures played enter ready
      // Do not consume charge if the creature already entered ready from its own/other effect!
      if (hasRelic(st, 'relic-mars-stabilizer') && inst.card.type === '生物') {
        const cap = isRelicAwakened(st, 'relic-mars-stabilizer') ? 2 : 1;
        if (rs.marsReadyUsedCount < cap) {
          const found = api.findCreature(st, inst.uid);
          if (found && found.side === 'player' && found.creature.exhausted) {
            found.creature.exhausted = false;
            rs.marsReadyUsedCount += 1;
            addLog(
              st,
              'player',
              `圣物「赤星稳压器」疾速着陆：「${found.creature.card.name}」以重整状态入场（${rs.marsReadyUsedCount}/${cap}）！`,
              'info',
            );
          }
        }
      }

      // 10. relic-hive-crystal: playing an artifact grants +1 (awakened: +2) Æmber
      if (hasRelic(st, 'relic-hive-crystal') && inst.card.type === '神器') {
        const bonus = isRelicAwakened(st, 'relic-hive-crystal') ? 2 : 1;
        api.gainAmber(st, 'player', bonus, '圣物「蜂城晶核」神器共振');
      }
    },

    onCreatureDestroyed(api, st, ownerSide, cr, killerSide) {
      const rs = getRelicState(st);

      // 4. relic-volcanic-drum: first enemy destroyed in a fight each turn grants +1 (awakened: +2) Æmber
      if (
        hasRelic(st, 'relic-volcanic-drum') &&
        ownerSide === 'ai' &&
        killerSide === 'player' &&
        !rs.volcanicDrumUsedThisTurn
      ) {
        const inPlayerFight =
          st.players.player.enemyCreaturesDestroyedInFightThisTurn > 0 ||
          st.fxQueue.some(
            (e) => e.kind === 'fight-clash' && (e.defenderUid === cr.uid || e.attackerUid === cr.uid),
          );
        if (inPlayerFight) {
          rs.volcanicDrumUsedThisTurn = true;
          const bonus = isRelicAwakened(st, 'relic-volcanic-drum') ? 2 : 1;
          api.gainAmber(st, 'player', bonus, '圣物「火山战鼓」战斗击杀悬赏');
        }
      }

      // 12. relic-soul-lantern: first friendly creature destroyed each turn draws 1 (awakened: +1 Æmber too)
      if (
        hasRelic(st, 'relic-soul-lantern') &&
        ownerSide === 'player' &&
        !rs.soulLanternUsedThisTurn
      ) {
        rs.soulLanternUsedThisTurn = true;
        const drawn = api.drawCards(st, 'player', 1);
        if (isRelicAwakened(st, 'relic-soul-lantern')) {
          api.gainAmber(st, 'player', 1, '觉醒圣物「窃魂提灯」冥火回响');
        }
        if (drawn > 0) {
          addLog(st, 'player', '圣物「窃魂提灯」触发：抽 1 张牌！', 'info');
        }
      }
    },

    onTurnEnd(api, st, side) {
      syncRelicFx(st);
      if (side !== 'player') return;

      // 8. relic-quantum-lens: hand refill limit +1 on player turns 1..3 (awakened: permanent)
      if (hasRelic(st, 'relic-quantum-lens')) {
        const playerTurnNo = Math.ceil(st.turn / 2);
        const active = isRelicAwakened(st, 'relic-quantum-lens') || playerTurnNo <= 3;
        if (active) {
          const p = st.players.player;
          const opp = st.players.ai;
          const motherBonus = p.battleline.filter((c) => c.card.number === '145').length;
          const pitBonus =
            st.players.player.artifacts.filter((a) => a.card.number === '135').length +
            st.players.ai.artifacts.filter((a) => a.card.number === '135').length;
          const succubusPenalty = opp.battleline.filter((c) => c.card.number === '099').length;
          const configuredBaseHand = st.matchConfig?.baseHandLimit?.player ?? 6;
          const boonExtraHand = st.matchConfig?.playerBoons?.extraHandSize ?? 0;
          const targetLimit = Math.max(
            0,
            configuredBaseHand + boonExtraHand + motherBonus + pitBonus - succubusPenalty + 1 - chainDrawPenalty(p.chains),
          );
          if (p.hand.length < targetLimit) {
            const drawn = api.drawCards(st, 'player', 1);
            if (drawn > 0) {
              addLog(st, 'player', '圣物「量子透镜」视界扩容，额外补抽 1 张手牌！', 'info');
            }
          }
        }
      }
    },

    checkCustomOutcome(st) {
      syncRelicFx(st);
      return null;
    },
  };
}

/* ============================================================================
 * LAYER B — All 7 Regional Environments (`environmentId`)
 * ============================================================================ */

function getEnvState(state: BattleState): EnvRuntimeState {
  const bag = ensureCustomState(state);
  if (!bag.envState || typeof bag.envState !== 'object') {
    bag.envState = {
      quantumSurgeUsedThisTurn: false,
      orbitalScanUsedThisTurn: false,
      soulTaxUsedThisTurn: false,
      holyBlessingUsedThisTurn: false,
      spireAllyTurnIndex: 0,
    } satisfies EnvRuntimeState;
  }
  return bag.envState as EnvRuntimeState;
}

function applySpireAllyBlessing(api: CardEngineApi, state: BattleState, house: HouseId): string {
  const p = state.players.player;
  const opp = state.players.ai;
  switch (house) {
    case 'untamed': {
      api.gainAmber(state, 'player', 1, '狂兽盟友赐福');
      for (const cr of p.battleline) {
        if (cr.damage > 0) api.healCreature(cr, 2, state, 'player');
      }
      return '狂兽赐福：+1 琥珀并治疗全部友方生物 2 点伤害';
    }
    case 'brobnar': {
      const exhausted = p.battleline.find((c) => c.exhausted);
      if (exhausted) {
        exhausted.exhausted = false;
      } else if (p.battleline.length > 0) {
        p.battleline[0]!.powerCounters += 1;
      }
      if (opp.battleline.length > 0) {
        api.dealDamage(state, 'ai', opp.battleline[0]!, 2, { killerSide: 'player' });
      }
      return '蛮族赐福：重整友军（或 +1 力）并轰击敌军 2 点伤害';
    }
    case 'shadows': {
      const stolen = api.stealAmber(state, 'player', 1);
      if (stolen === 0) api.gainAmber(state, 'player', 1, '暗影盟友赐福');
      return '暗影赐福：窃取对手 1 琥珀（若对手无珀则获得 +1 琥珀）';
    }
    case 'logos': {
      api.drawCards(state, 'player', 1);
      archiveTopCards(state, 'player', 1);
      return '逻机赐福：抽取 1 张卡牌并归档牌库顶 1 张卡牌';
    }
    case 'mars': {
      for (const cr of p.battleline) {
        if (cr.card.houseId === 'mars') cr.exhausted = false;
      }
      api.addTurnEffect(state, 'player', 'soft-landing');
      api.gainAmber(state, 'player', 1, '火星盟友赐福');
      return '火星赐福：重整友方火星生物、下张生物重整入场且 +1 琥珀';
    }
    case 'dis': {
      api.loseAmber(state, 'ai', 1);
      api.discardRandomHandCard(state, 'ai');
      return '冥府赐福：敌方失去 1 琥珀并随机弃掉 1 张手牌';
    }
    case 'sanctum': {
      let healedAny = false;
      for (const cr of p.battleline) {
        if (cr.damage > 0) {
          api.healCreature(cr, 99, state, 'player');
          healedAny = true;
        }
      }
      api.gainAmber(state, 'player', healedAny ? 1 : 2, '圣堂盟友赐福');
      return '圣堂赐福：完全治疗友方生物并获得琥珀护佑';
    }
  }
}

function buildEnvironmentHook(state: BattleState): ScenarioHook | null {
  const envId: EnvironmentId | undefined = state.matchConfig?.environmentId;
  if (!envId || envId === 'none') return null;

  return {
    id: `campaign-env:${envId}`,

    onTurnStart(api, st, side) {
      const env = getEnvState(st);
      env.quantumSurgeUsedThisTurn = false;
      env.orbitalScanUsedThisTurn = false;
      env.soulTaxUsedThisTurn = false;
      env.holyBlessingUsedThisTurn = false;

      // 1. volcanic-rockfall: every 3rd turn, all non-flank creatures take 1 dmg
      if (envId === 'volcanic-rockfall' && st.turn % 3 === 0) {
        let hitCount = 0;
        for (const s of ['player', 'ai'] as const) {
          const bl = st.players[s].battleline;
          const nonFlanks = bl.filter((_cr, idx) => !isOnFlank(bl, idx));
          for (const cr of nonFlanks) {
            if (st.players[s].battleline.includes(cr)) {
              api.dealDamage(st, s, cr, 1);
              hitCount += 1;
            }
          }
        }
        addLog(
          st,
          'system',
          `🌋 环境「熔岩落石」轰落！${hitCount > 0 ? `${hitCount} 个非侧翼生物各受 1 点落石伤害！` : '战线中央暂无生物受袭。'}`,
          'combat',
        );
      }

      // 7. spire-allies: rotating 7-house ally blessings each player turn start
      if (envId === 'spire-allies' && side === 'player') {
        const customRot = st.matchConfig?.minigameParams?.allyRotation;
        const rotation: readonly HouseId[] =
          Array.isArray(customRot) && customRot.length > 0
            ? (customRot as HouseId[])
            : DEFAULT_ALLY_ROTATION;
        const house = rotation[env.spireAllyTurnIndex % rotation.length]!;
        env.spireAllyTurnIndex += 1;
        const desc = applySpireAllyBlessing(api, st, house);
        env.lastSpireAllyHouse = house;
        env.lastSpireBlessingDesc = desc;
        addLog(st, 'player', `✦ 锻塔盟友轮替赐福：${desc}`, 'forge');
      }
    },

    onCardPlayed(api, st, side, inst) {
      const env = getEnvState(st);

      // 3. quantum-surge: first Action card played each turn draws 1 card
      if (envId === 'quantum-surge' && !env.quantumSurgeUsedThisTurn && inst.card.type === '行动') {
        env.quantumSurgeUsedThisTurn = true;
        const drawn = api.drawCards(st, side, 1);
        if (drawn > 0) {
          if (side === 'player') ensureMatchStats(st).quantumSurgeDraws += 1;
          addLog(st, side, `⚡ 环境「量子涌动」触发：${api.sideLabel(side)}首个行动牌额外抽 1 牌！`, 'info');
        }
      }

      // 4. orbital-scan: first creature played enters ready if controller held >=4 cards of same house
      if (envId === 'orbital-scan' && !env.orbitalScanUsedThisTurn && inst.card.type === '生物') {
        env.orbitalScanUsedThisTurn = true;
        const counts = new Map<HouseId, number>();
        for (const c of st.players[side].hand) {
          counts.set(c.card.houseId, (counts.get(c.card.houseId) ?? 0) + 1);
        }
        counts.set(inst.card.houseId, (counts.get(inst.card.houseId) ?? 0) + 1);
        const qualifies = [...counts.values()].some((n) => n >= 4);
        if (qualifies) {
          const found = api.findCreature(st, inst.uid);
          if (found && found.side === side) {
            found.creature.exhausted = false;
            if (side === 'player') ensureMatchStats(st).orbitalScanReadies += 1;
            addLog(
              st,
              side,
              `🛰 环境「轨道扫描」锁定同源信号：「${found.creature.card.name}」以重整状态入场！`,
              'info',
            );
          }
        }
      }
    },

    onCreatureDestroyed(api, st, ownerSide) {
      const env = getEnvState(st);
      // 5. soul-tax: first creature destroyed each turn loses controller 1 Æmber, opp gains 1
      if (envId === 'soul-tax' && !env.soulTaxUsedThisTurn) {
        env.soulTaxUsedThisTurn = true;
        const opp = otherSide(ownerSide);
        const lost = api.loseAmber(st, ownerSide, 1);
        if (ownerSide === 'player' && lost > 0) ensureMatchStats(st).soulTaxLosses += lost;
        api.gainAmber(st, opp, 1, '环境「灵魂税」征收');
      }
    },

    onCreatureHealed(api, st, side, _cr, amount) {
      const env = getEnvState(st);
      // 6. holy-blessing: first creature healed each turn gains +1 Æmber
      if (envId === 'holy-blessing' && amount > 0 && !env.holyBlessingUsedThisTurn) {
        env.holyBlessingUsedThisTurn = true;
        const gained = api.gainAmber(st, side, 1, '环境「圣光赐福」治疗奖赏');
        if (side === 'player' && gained > 0) ensureMatchStats(st).holyBlessingGains += 1;
      }
    },

    onTurnEnd(api, st, side) {
      // 2. blackmarket-tax: end of turn >=8 Æmber leaks 1 to opponent
      if (envId === 'blackmarket-tax' && st.players[side].amber >= 8) {
        const lost = api.loseAmber(st, side, 1);
        if (side === 'player' && lost > 0) ensureMatchStats(st).blackmarketTaxLeaks += 1;
        api.gainAmber(st, otherSide(side), 1, '环境「黑市暗税」琥珀渗漏');
      }
    },
  };
}

/* ============================================================================
 * LAYER C — Multi-Phase Boss Powers (`boss`)
 * ============================================================================ */

function getTriggeredBossPhases(state: BattleState): number[] {
  const bag = ensureCustomState(state);
  if (!Array.isArray(bag.triggeredBossPhases)) {
    bag.triggeredBossPhases = [];
  }
  return bag.triggeredBossPhases as number[];
}

function recordBossCutscene(state: BattleState, bossId: string, spec: BossPhaseSpec): void {
  const bag = ensureCustomState(state);
  const payload: BossCutscenePayload = {
    bossId,
    phase: spec.phase,
    title: spec.title,
    quote: spec.quote,
    speaker: spec.speaker,
    speakerCard: spec.speakerCard,
    bustId: spec.bustId,
    effectKey: spec.effectKey,
    turn: state.turn,
  };
  bag.lastBossCutscene = payload;
  addLog(
    state,
    'ai',
    `👑【首领阶段 ${spec.phase} · ${spec.title}】${spec.speaker}：${spec.quote}`,
    'forge',
  );
}

function executeBossPhaseEffect(api: CardEngineApi, state: BattleState, effectKey: string): void {
  const ai = state.players.ai;
  const player = state.players.player;

  switch (effectKey) {
    /* ---- Chapter 1 Boss: Mushroom Man & Bigtwig ---- */
    case 'ch1-boss-p1': {
      spawnCreatureForSide(api, state, 'ai', '362', { prefix: 'boss' }); // 蘑菇人
      addLog(state, 'ai', '🍄 蘑菇人踏碎菌毯登场！', 'combat');
      break;
    }
    case 'ch1-boss-p2': {
      spawnCreatureForSide(api, state, 'ai', '346', { prefix: 'boss' }); // 粗枝
      if (player.battleline.length > 0) {
        player.battleline[0]!.stunned = true;
      }
      addLog(state, 'ai', '🌿 粗枝降临！藤蔓缠住了我方左翼前排生物！', 'combat');
      break;
    }
    case 'ch1-boss-p3': {
      api.gainAmber(state, 'ai', 1, '双生古灵·翡翠狂潮');
      for (const cr of ai.battleline) {
        if (cr.damage > 0) api.healCreature(cr, 2, state, 'ai');
      }
      addLog(state, 'ai', '🌳 翡翠狂潮爆发：双生古灵回复 2 点生命并凝聚 +1 琥珀！', 'combat');
      break;
    }

    /* ---- Chapter 2 Boss: King of the Crag & Kelifi Dragon ---- */
    case 'ch2-boss-p1': {
      spawnCreatureForSide(api, state, 'ai', '038', { prefix: 'boss' }); // 峭壁之王
      break;
    }
    case 'ch2-boss-p2': {
      spawnArtifactForSide(state, 'ai', '023', false); // 方尖铁塔
      const bl = player.battleline;
      for (const cr of bl.filter((_c, idx) => !isOnFlank(bl, idx))) {
        api.dealDamage(state, 'player', cr, 1, { killerSide: 'ai' });
      }
      api.gainAmber(state, 'ai', 1, '熔岩喷发');
      addLog(state, 'ai', '🌋 熔岩喷发！敌方竖起「方尖铁塔」并灼伤我方非侧翼生物！', 'combat');
      break;
    }
    case 'ch2-boss-p3': {
      spawnCreatureForSide(api, state, 'ai', '037', { ready: true, prefix: 'boss' }); // 凯里菲巨龙 #037!
      api.gainAmber(state, 'ai', 2, '凯里菲巨龙苏醒');
      if (player.battleline.length > 0) {
        api.dealDamage(state, 'player', player.battleline[0]!, 2, { killerSide: 'ai' });
      }
      addLog(state, 'ai', '🐉 12 力传说巨兽「凯里菲巨龙」破岩降临战场！', 'forge');
      break;
    }

    /* ---- Chapter 3 Boss: Old Bruno ---- */
    case 'ch3-boss-p1': {
      const bruno = spawnCreatureForSide(api, state, 'ai', '307', { prefix: 'boss' }); // 老布鲁诺
      if (bruno && player.amber > 0) {
        api.captureAmber(state, 'ai', bruno, Math.min(2, player.amber));
      } else {
        api.gainAmber(state, 'ai', 1, '老布鲁诺坐镇矿道');
      }
      break;
    }
    case 'ch3-boss-p2': {
      spawnArtifactForSide(state, 'ai', '295', false); // 毒刺号 #295!
      api.stealAmber(state, 'ai', 1);
      addLog(state, 'ai', '🚢 老布鲁诺展开「毒刺号」封锁轨道并窃取 1 琥珀！', 'amber');
      break;
    }
    case 'ch3-boss-p3': {
      spawnCreatureForSide(api, state, 'ai', '303', { prefix: 'boss' }); // 老鼠麦格达
      api.stealAmber(state, 'ai', 1);
      if (state.matchConfig?.minigameId === 'minecart-tug') {
        pushMinecart(state, 'ai', 2, false);
      }
      addLog(state, 'ai', '💰 黑市清盘：老布鲁诺派出麦格达并强拉琥珀矿车！', 'amber');
      break;
    }

    /* ---- Chapter 4 Boss: Mother & Neutron Shark ---- */
    case 'ch4-boss-p1': {
      spawnCreatureForSide(api, state, 'ai', '145', { prefix: 'boss' }); // 母机
      break;
    }
    case 'ch4-boss-p2': {
      spawnCreatureForSide(api, state, 'ai', '146', { prefix: 'boss' }); // 中子鲨鱼
      api.drawCards(state, 'ai', 2);
      addLog(state, 'ai', '🦈 母机释放「中子鲨鱼」并过牌 2 张！', 'combat');
      break;
    }
    case 'ch4-boss-p3': {
      archiveTopCards(state, 'ai', 2);
      api.gainAmber(state, 'ai', 2, '母机奇点过载');
      for (const cr of ai.battleline) cr.exhausted = false;
      addLog(state, 'ai', '⚡ 母机奇点过载：归档 2 牌、+2 琥珀并重整全体敌军！', 'forge');
      break;
    }

    /* ---- Chapter 5 Boss: Zorg Flagship ---- */
    case 'zorg-p1-deploy': {
      spawnCreatureForSide(api, state, 'ai', '193', { prefix: 'boss' }); // 抓攫干扰机
      break;
    }
    case 'zorg-p2-emp-stun': {
      spawnCreatureForSide(api, state, 'ai', '206', { prefix: 'boss' }); // 佐格 #206
      let stunned = 0;
      for (const cr of player.battleline) {
        if (!cr.stunned && stunned < 2) {
          cr.stunned = true;
          stunned += 1;
        }
      }
      addLog(state, 'ai', `🛸 佐格主炮发射电磁脉冲击晕波！击晕了我方 ${stunned} 个生物！`, 'combat');
      break;
    }
    case 'zorg-p3-orbital-barrage': {
      spawnCreatureForSide(api, state, 'ai', '205', { prefix: 'boss' }); // 伊兹利克斯支配者
      spawnCreatureForSide(api, state, 'ai', '195', { prefix: 'boss' }); // “约翰·史密斯”
      for (const cr of [...player.battleline]) {
        api.dealDamage(state, 'player', cr, 2, { killerSide: 'ai' });
      }
      addLog(state, 'ai', '☄️ 火星母舰轨道齐射：火星增援空降且对我方全军造成 2 点轰炸伤害！', 'combat');
      break;
    }

    /* ---- Chapter 6 Boss: Pitlord ---- */
    case 'pitlord-p1-lash': {
      spawnCreatureForSide(api, state, 'ai', '093', { prefix: 'boss' }); // 深渊领主 #093
      spawnArtifactForSide(state, 'ai', '075', false); // 碎梦鞭梢 #075
      break;
    }
    case 'pitlord-p2-hammer': {
      player.extraForgeCostNextTurn += 3;
      const hammerInst = makeCardInstance(state, '066', 'ai', 'boss'); // 碎钥铁锤 #066
      ai.hand.push(hammerInst);
      if (player.battleline.length > 0) {
        api.dealDamage(state, 'player', player.battleline[0]!, 2, { killerSide: 'ai' });
      }
      addLog(
        state,
        'ai',
        '🔨 深渊领主挥动「碎梦鞭梢」令下回合熔铸费 +3，并握紧「碎钥铁锤」伺机而动！',
        'forge',
      );
      break;
    }
    case 'pitlord-p3-gateway': {
      spawnCreatureForSide(api, state, 'ai', '099', { prefix: 'boss' }); // 魅魔
      spawnCreatureForSide(api, state, 'ai', '085', { prefix: 'boss' }); // 余烬小鬼
      api.gainChains(state, 'player', 2);
      addLog(state, 'ai', '⛓ 冥府通路决堤：魅魔与余烬小鬼齐降，并对你施加 2 层枷锁！', 'combat');
      break;
    }

    /* ---- Chapter 7 Boss: Four Horsemen (#247, #248, #249, #246) ---- */
    case 'horsemen-p1-famine-pestilence': {
      spawnCreatureForSide(api, state, 'ai', '247', { prefix: 'boss' }); // 饥荒天启骑士
      spawnCreatureForSide(api, state, 'ai', '248', { prefix: 'boss' }); // 瘟疫天启骑士
      addLog(state, 'ai', '⚔ 饥荒与瘟疫双天启骑士列阵圣殿！', 'forge');
      break;
    }
    case 'horsemen-p2-war-joins': {
      spawnCreatureForSide(api, state, 'ai', '249', { ready: true, prefix: 'boss' }); // 战争天启骑士 #249!
      ai.warHorsemanActive = true;
      api.gainAmber(state, 'ai', 1, '战争骑士总攻号角');
      addLog(state, 'ai', '🔥 战争天启骑士重整降临战线，吹响跨势力总攻号角！', 'forge');
      break;
    }
    case 'horsemen-p3-death-revive': {
      spawnCreatureForSide(api, state, 'ai', '246', { ready: true, prefix: 'boss' }); // 死亡天启骑士 #246!
      const horsemanNums = new Set(['247', '248', '249']);
      let revived = 0;

      // Revive fallen Horsemen from AI discard pile directly back onto the battleline!
      const keepDiscard: CardInstance[] = [];
      for (const c of ai.discard) {
        if (horsemanNums.has(c.card.number) || c.card.traits.includes('天启者')) {
          const placed = api.putCreatureIntoPlay(state, 'ai', c, { ready: false });
          if (placed) {
            revived += 1;
            continue;
          }
        }
        keepDiscard.push(c);
      }
      ai.discard = keepDiscard;

      // Also recover any purged Horsemen
      const keepPurged: CardInstance[] = [];
      for (const c of ai.purged) {
        if (horsemanNums.has(c.card.number) || c.card.traits.includes('天启者')) {
          const placed = api.putCreatureIntoPlay(state, 'ai', c, { ready: false });
          if (placed) {
            revived += 1;
            continue;
          }
        }
        keepPurged.push(c);
      }
      ai.purged = keepPurged;

      // Guarantee fallen Horsemen missing from battleline return to join Death's final stand
      for (const num of ['247', '248', '249']) {
        if (!ai.battleline.some((c) => c.card.number === num)) {
          const summoned = spawnCreatureForSide(api, state, 'ai', num, { prefix: 'boss-revive' });
          if (summoned) revived += 1;
        }
      }

      addLog(
        state,
        'ai',
        `💀 死亡天启骑士降临！召回了 ${revived} 名陨落的天启骑士重返战场！`,
        'forge',
      );
      break;
    }

    /* ---- Chapter 8-2 Boss: Pure White Mirror ---- */
    case 'mirror-p1-sync': {
      spawnCreatureForSide(api, state, 'ai', '150', { prefix: 'boss' }); // 复刻体
      api.drawCards(state, 'ai', 1);
      break;
    }
    case 'mirror-p2-refract': {
      let bestCardNum = '239';
      let bestPower = -1;
      for (const cr of player.battleline) {
        const pw = api.getCreaturePower(state, 'player', cr);
        if (pw > bestPower) {
          bestPower = pw;
          bestCardNum = cr.card.number;
        }
      }
      spawnCreatureForSide(api, state, 'ai', bestCardNum, { prefix: 'mirror' });
      api.gainAmber(state, 'ai', 2, '纯白倒影·秩序折射');
      addLog(
        state,
        'ai',
        `🪞 纯白倒影复刻了「${getCardByNumber(bestCardNum).name}」并凝聚 +2 琥珀！`,
        'forge',
      );
      break;
    }
    case 'mirror-p3-convergence': {
      spawnCreatureForSide(api, state, 'ai', '251', { prefix: 'mirror' }); // 玛可西娜女士
      if (player.battleline.length > 0) {
        let strongest = player.battleline[0]!;
        for (const cr of player.battleline) {
          if (api.getCreaturePower(state, 'player', cr) > api.getCreaturePower(state, 'player', strongest)) {
            strongest = cr;
          }
        }
        strongest.stunned = true;
      }
      api.gainAmber(state, 'ai', 2, '纯白终局裁定');
      addLog(state, 'ai', '⚖ 纯白终局裁定：击晕我方最强生物并增援玛可西娜女士！', 'forge');
      break;
    }

    /* ---- Chapter 8-3 Final Boss: Architect's Echo ---- */
    case 'architect-p1-genesis': {
      spawnCreatureForSide(api, state, 'ai', '153', { prefix: 'boss' }); // 时间旅行者
      addLog(state, 'ai', '🌌 创世初律启动：建筑师回响召出时间旅行者，七族传送带共振共鸣！', 'forge');
      break;
    }
    case 'architect-p2-entropy': {
      for (const s of ['player', 'ai'] as const) {
        for (const cr of [...state.players[s].battleline]) {
          api.dealDamage(state, s, cr, 2, { killerSide: 'ai' });
        }
      }
      archiveTopCards(state, 'ai', 1);
      player.extraForgeCostNextTurn += 1;
      addLog(state, 'ai', '🌪 熵律重构：法则风暴席卷全场造成 2 伤，且下回合熔铸费 +1！', 'forge');
      break;
    }
    case 'architect-p3-coronation': {
      spawnCreatureForSide(api, state, 'ai', '249', { ready: true, prefix: 'boss' });
      for (const cr of ai.battleline) cr.exhausted = false;
      api.gainAmber(state, 'ai', 2, '终极加冕法则');
      addLog(state, 'ai', '👑 真王冠终极试炼：建筑师回响唤醒战争骑士并重整全军！', 'forge');
      break;
    }
  }
}

function triggerBossPhaseIfNeeded(
  api: CardEngineApi,
  state: BattleState,
  maxAllowedCrowns: number,
): void {
  const boss = state.matchConfig?.boss;
  if (!boss || state.winner !== null) return;
  const triggered = getTriggeredBossPhases(state);

  const duePhases = boss.phases
    .filter((ph) => ph.triggerPlayerCrowns <= maxAllowedCrowns && !triggered.includes(ph.phase))
    .sort((a, b) => a.phase - b.phase);

  for (const ph of duePhases) {
    triggered.push(ph.phase);
    state.bossPhase = Math.max(state.bossPhase ?? 1, ph.phase);
    recordBossCutscene(state, boss.id, ph);
    executeBossPhaseEffect(api, state, ph.effectKey);
  }
}

function buildBossHook(state: BattleState): ScenarioHook | null {
  if (!state.matchConfig?.boss) return null;

  return {
    id: `campaign-boss:${state.matchConfig.boss.id}`,

    onMatchStart(api, st) {
      triggerBossPhaseIfNeeded(api, st, st.players.player.crowns);
    },

    onAfterForge(api, st, side) {
      if (side !== 'player' || st.winner !== null) return;
      triggerBossPhaseIfNeeded(api, st, st.players.player.crowns);
    },
  };
}

/* ============================================================================
 * LAYER D — All 12 Off-Framework PvZ Minigames (`minigameId`)
 * ============================================================================ */

/* ---------- 1. vault-cracker (Turn-Start 6-Choose-3 Ancient Pottery Jars) ---------- */

const DEFAULT_VAULT_TREASURE_POOL: readonly string[] = [
  '351', '360', '345', '350', '338', '139', '124', '144', '323', '347',
];
const DEFAULT_VAULT_AMBUSH_POOL: readonly string[] = [
  '358', '363', '350', '348',
];

function shuffleIndices(n: number): number[] {
  const arr = Array.from({ length: n }, (_, i) => i);
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
  return arr;
}

/**
 * Generates a fresh wave of 6 ancient pottery jars on the stone altar (4 treasures + 2 ambushes),
 * shuffled in order. Player chooses 3 jars at the start of every player turn (replacing traditional draw!).
 */
export function refreshVaultWave(state: BattleState): VaultCrateSlot[] {
  const bag = ensureCustomState(state);
  const params = state.matchConfig?.minigameParams ?? {};
  const treasurePool =
    Array.isArray(params.treasureCards) && params.treasureCards.length > 0
      ? (params.treasureCards as string[])
      : DEFAULT_VAULT_TREASURE_POOL;
  const ambushPool =
    Array.isArray(params.ambushCards) && params.ambushCards.length > 0
      ? (params.ambushCards as string[])
      : DEFAULT_VAULT_AMBUSH_POOL;

  const waveNum = Number(bag.vaultWave ?? 0) + 1;
  const picksPerTurn = Math.max(1, Math.min(6, Number(params.picksPerTurn ?? 3)));
  const rewardAmberPerVault = Number(params.rewardAmberPerVault ?? 1);

  // Balanced 6-jar wave: 2 green treasure, 1 gilded gold treasure, 1 amber blessing, 2 dark-iron ambushes
  const baseKinds: readonly VaultCrateKind[] = [
    'green',
    'green',
    'gold',
    'blessing',
    'black',
    'black',
  ];
  const order = shuffleIndices(baseKinds.length);

  let tCursor = Number(bag.vaultTreasureCursor ?? 0);
  let aCursor = Number(bag.vaultAmbushCursor ?? 0);

  const crates: VaultCrateSlot[] = order.map((srcIdx, slotIndex) => {
    const kind = baseKinds[srcIdx]!;
    if (kind === 'green') {
      const cardNumber = treasurePool[tCursor % treasurePool.length]!;
      tCursor += 1;
      return {
        index: slotIndex,
        kind,
        appearance: 'mystery',
        opened: false,
        cardNumber,
        rewardAmber: rewardAmberPerVault,
        rewardLabel: `秘宝「${getCardByNumber(cardNumber).name}」+${rewardAmberPerVault} 琥珀`,
      };
    }
    if (kind === 'gold') {
      const cardNumber = treasurePool[tCursor % treasurePool.length]!;
      tCursor += 1;
      return {
        index: slotIndex,
        kind,
        appearance: 'gold',
        opened: false,
        cardNumber,
        rewardAmber: 2,
        rewardLabel: `黄金秘藏 +2 琥珀 &「${getCardByNumber(cardNumber).name}」`,
      };
    }
    if (kind === 'blessing') {
      const cardNumber = '350';
      return {
        index: slotIndex,
        kind,
        appearance: 'mystery',
        opened: false,
        cardNumber,
        rewardAmber: 2,
        rewardLabel: '灵珀祝福 +2 琥珀（全员回满血或赠「露珠妖精」）',
      };
    }
    const cardNumber = ambushPool[aCursor % ambushPool.length]!;
    aCursor += 1;
    return {
      index: slotIndex,
      kind,
      appearance: 'mystery',
      opened: false,
      cardNumber,
      rewardAmber: 1,
      rewardLabel: `伏兵「${getCardByNumber(cardNumber).name}」跳出（掉落 +1 战利品琥珀）`,
    };
  });

  bag.crates = crates;
  bag.vaultWave = waveNum;
  bag.vaultTreasureCursor = tCursor;
  bag.vaultAmbushCursor = aCursor;
  bag.vaultTurnLimit = Number(params.vaultTurnLimit ?? 6);
  bag.vaultPicksPerTurn = picksPerTurn;
  bag.vaultPicksThisTurn = 0;
  bag.vaultModalDismissed = false;
  if (typeof bag.vaultCratesOpened !== 'number') bag.vaultCratesOpened = 0;
  return crates;
}

/** Open jar `idx` (0..5) in the current turn's 6-choose-3 `vault-cracker` altar (Stage 1-4). */
export function crackVaultCrate(
  state: BattleState,
  idx: number,
): { ok: boolean; kind?: VaultCrateKind; cardNumber?: string; rewardAmber?: number; picksLeft?: number; message: string } {
  if (state.phase === 'game-over' || state.winner !== null) {
    return { ok: false, message: '对局已结束，无法继续敲破陶罐。' };
  }
  const bag = ensureCustomState(state);
  const crates = Array.isArray(bag.crates) ? (bag.crates as VaultCrateSlot[]) : refreshVaultWave(state);
  const picksPerTurn = Number(bag.vaultPicksPerTurn ?? 3);
  const picksUsed = Number(bag.vaultPicksThisTurn ?? 0);
  if (picksUsed >= picksPerTurn) {
    return { ok: false, picksLeft: 0, message: `本回合已敲满 ${picksPerTurn} 个陶罐，请收起石台开始出牌！` };
  }
  const crate = crates[idx];
  if (!crate) return { ok: false, message: `无效的陶罐位置：${idx}` };
  if (crate.opened) return { ok: false, message: '该陶罐已经被敲碎啦！' };

  const api = getEngineApi();
  crate.opened = true;
  bag.vaultPicksThisTurn = picksUsed + 1;
  bag.vaultCratesOpened = Number(bag.vaultCratesOpened ?? 0) + 1;
  const picksLeft = Math.max(0, picksPerTurn - (picksUsed + 1));

  let message = '';
  let rewardAmber = crate.rewardAmber ?? 1;
  if (crate.kind === 'green') {
    const cardNum = crate.cardNumber ?? '351';
    if (state.players.player.hand.length < 10) {
      state.players.player.hand.push(makeCardInstance(state, cardNum, 'player', 'vault'));
    }
    api.gainAmber(state, 'player', rewardAmber, '翡翠秘罐收获');
    message = `敲碎翡翠秘罐：获得「${getCardByNumber(cardNum).name}」与 +${rewardAmber} 琥珀！`;
  } else if (crate.kind === 'gold') {
    const cardNum = crate.cardNumber ?? '360';
    if (state.players.player.hand.length < 10) {
      state.players.player.hand.push(makeCardInstance(state, cardNum, 'player', 'vault'));
    }
    rewardAmber = 2;
    api.gainAmber(state, 'player', 2, '黄金古坛暴富');
    message = `敲碎黄金古坛：暴富 +2 琥珀，并获得「${getCardByNumber(cardNum).name}」！`;
  } else if (crate.kind === 'blessing') {
    rewardAmber = 2;
    api.gainAmber(state, 'player', 2, '灵珀古罐赐福');
    let healedAny = false;
    for (const cr of state.players.player.battleline) {
      if (cr.damage > 0) {
        api.healCreature(cr, 999, state, 'player');
        healedAny = true;
      }
    }
    if (!healedAny && state.players.player.hand.length < 10) {
      state.players.player.hand.push(makeCardInstance(state, '350', 'player', 'vault'));
      message = '敲碎灵珀祝福罐：+2 琥珀，并额外获赠「露珠妖精」！';
    } else {
      message = '敲碎灵珀祝福罐：+2 琥珀，并让我方受伤伙伴全员满血复活！';
    }
  } else {
    const cardNum = crate.cardNumber ?? '358';
    rewardAmber = 1;
    spawnCreatureForSide(api, state, 'ai', cardNum, { prefix: 'vault-guard' });
    api.gainAmber(state, 'player', 1, '伏兵罐碎落战利品');
    message = `伏兵罐炸裂！敌方「${getCardByNumber(cardNum).name}」跳出阻拦，但你趁乱捡到 +1 琥珀！`;
  }

  addLog(state, 'player', `🏺 ${message}`, crate.kind === 'black' ? 'combat' : 'amber');
  evaluateCustomOutcome(state);
  return { ok: true, kind: crate.kind, cardNumber: crate.cardNumber, rewardAmber, picksLeft, message };
}

/* ---------- 3. boulder-bowling ---------- */

function spawnBowlingWave(api: CardEngineApi, state: BattleState, waveIndex: number): void {
  const wavePool = DEFAULT_BOWLING_WAVES[(waveIndex - 1) % DEFAULT_BOWLING_WAVES.length]!;
  const waveSize = Math.min(5, Math.max(3, Number(state.matchConfig?.minigameParams?.waveSize ?? 4)));
  for (let i = 0; i < waveSize; i++) {
    const num = wavePool[i % wavePool.length]!;
    spawnCreatureForSide(api, state, 'ai', num, { prefix: 'bowling-pin' });
  }
  addLog(state, 'system', `🎳 巨石保龄球第 ${waveIndex} 波靶队进场（${waveSize} 名敌方生物）！`, 'info');
}

function refillBowlingHand(state: BattleState): BoulderThrowKind[] {
  const bag = ensureCustomState(state);
  const hand: BoulderThrowKind[] = ['boulder', 'barrel', 'horn'];
  bag.bowlingHand = hand;
  return hand;
}

/** Throw a special `boulder`, `barrel`, or `horn` in `boulder-bowling` minigame (Stage 2-4). */
export function useBoulderThrow(
  state: BattleState,
  throwKind: BoulderThrowKind,
  targetIdx: number,
  swapIdx2?: number,
): { ok: boolean; kills: number; bonusAmber: number; message: string } {
  if (state.phase === 'game-over' || state.winner !== null) {
    return { ok: false, kills: 0, bonusAmber: 0, message: '对局已结束。' };
  }
  const bag = ensureCustomState(state);
  const hand = Array.isArray(bag.bowlingHand)
    ? (bag.bowlingHand as BoulderThrowKind[])
    : refillBowlingHand(state);

  const handIdx = hand.indexOf(throwKind);
  if (handIdx < 0) {
    return { ok: false, kills: 0, bonusAmber: 0, message: `本回合已无可用的「${throwKind}」投掷道具！` };
  }

  const aiBl = state.players.ai.battleline;
  if (targetIdx < 0 || targetIdx >= aiBl.length) {
    return { ok: false, kills: 0, bonusAmber: 0, message: `无效的目标战线索引：${targetIdx}` };
  }

  const api = getEngineApi();
  hand.splice(handIdx, 1);

  let kills = 0;
  let bonusAmber = 0;
  let message = '';

  if (throwKind === 'horn') {
    const idx2 =
      swapIdx2 !== undefined && swapIdx2 >= 0 && swapIdx2 < aiBl.length && swapIdx2 !== targetIdx
        ? swapIdx2
        : targetIdx + 1 < aiBl.length
          ? targetIdx + 1
          : Math.max(0, targetIdx - 1);
    if (idx2 !== targetIdx && aiBl[targetIdx] && aiBl[idx2]) {
      const a = aiBl[targetIdx]!;
      const b = aiBl[idx2]!;
      [aiBl[targetIdx], aiBl[idx2]] = [b, a];
      message = `吹响蛮族号角：将敌方「${a.card.name}」与「${b.card.name}」互换位置！`;
    } else {
      message = '吹响蛮族号角，敌方阵型仅剩单个目标，无法交换！';
    }
    addLog(state, 'player', `📯 ${message}`, 'info');
  } else if (throwKind === 'barrel') {
    const center = aiBl[targetIdx]!;
    const left = targetIdx > 0 ? aiBl[targetIdx - 1] : undefined;
    const right = targetIdx + 1 < aiBl.length ? aiBl[targetIdx + 1] : undefined;
    const targets = [center, left, right].filter((c): c is CreatureInPlay => Boolean(c));
    for (const cr of targets) {
      if (!state.players.ai.battleline.includes(cr)) continue;
      const res = api.dealDamage(state, 'ai', cr, 3, { killerSide: 'player' });
      if (res.destroyed) kills += 1;
    }
    message = `掷出熔岩炸药桶：主目标与相邻目标各受 3 点伤害，击破 ${kills} 个敌方生物！`;
    addLog(state, 'player', `🛢 ${message}`, 'combat');
  } else {
    // 'boulder': 6-damage overflow cascade from flank (or target onward)
    let remaining = 6;
    const dir = targetIdx === aiBl.length - 1 && targetIdx > 0 ? -1 : 1;
    const rollPath: CreatureInPlay[] = [];
    for (let i = targetIdx; i >= 0 && i < aiBl.length; i += dir) {
      rollPath.push(aiBl[i]!);
    }
    for (const cr of rollPath) {
      if (remaining <= 0) break;
      if (!state.players.ai.battleline.includes(cr)) continue;
      const effPower = api.getCreaturePower(state, 'ai', cr);
      const remArmor = Math.max(0, api.getCreatureArmor(state, 'ai', cr) - cr.armorUsed);
      const lethalNeed = Math.max(1, effPower - cr.damage + remArmor);
      const applied = Math.min(remaining, lethalNeed);
      const res = api.dealDamage(state, 'ai', cr, applied, { killerSide: 'player' });
      remaining -= applied;
      if (res.destroyed) kills += 1;
    }
    message = `滚出 6 伤贯穿巨石：碾压击破 ${kills} 个敌方生物！`;
    addLog(state, 'player', `🪨 ${message}`, 'combat');
  }

  bag.bowlingTotalKills = Number(bag.bowlingTotalKills ?? 0) + kills;
  if (kills >= 3) {
    bag.bowlingTripleKills = Number(bag.bowlingTripleKills ?? 0) + 1;
  }

  if (kills >= 2) {
    const tripleBonus = Number(state.matchConfig?.minigameParams?.bonusAmberOnTripleKill ?? 2);
    bonusAmber = kills >= 3 ? tripleBonus + 1 : 2;
    api.gainAmber(state, 'player', bonusAmber, `巨石保龄球 ${kills} 连倒全中奖赏`);
  }

  // Spawn fresh wave when enemy line is wiped clean
  if (state.players.ai.battleline.length === 0 && state.winner === null) {
    const nextWave = Number(bag.bowlingWave ?? 1) + 1;
    bag.bowlingWave = nextWave;
    spawnBowlingWave(api, state, nextWave);
  }

  evaluateCustomOutcome(state);
  return { ok: true, kills, bonusAmber, message };
}

/* ---------- 4. fog-of-shadows ---------- */

function getFogRevealed(state: BattleState): string[] {
  const bag = ensureCustomState(state);
  if (!Array.isArray(bag.fogRevealedUids)) {
    bag.fogRevealedUids = [];
  }
  return bag.fogRevealedUids as string[];
}

/** Reveal an AI creature and its immediate battleline neighbors in `fog-of-shadows` (Stage 3-4). */
export function revealFogAroundCreature(state: BattleState, targetUid: string): void {
  const revealed = getFogRevealed(state);
  const aiBl = state.players.ai.battleline;
  const idx = aiBl.findIndex((c) => c.uid === targetUid);
  const toAdd = [targetUid];
  if (idx >= 0) {
    if (idx > 0) toAdd.push(aiBl[idx - 1]!.uid);
    if (idx + 1 < aiBl.length) toAdd.push(aiBl[idx + 1]!.uid);
  }
  for (const uid of toAdd) {
    if (!revealed.includes(uid)) revealed.push(uid);
  }
  const bag = ensureCustomState(state);
  const ever = Array.isArray(bag.fogTotalEverRevealedUids)
    ? (bag.fogTotalEverRevealedUids as string[])
    : [];
  for (const uid of toAdd) {
    if (!ever.includes(uid)) ever.push(uid);
  }
  bag.fogTotalEverRevealedUids = ever;
}

function syncFogFx(state: BattleState): void {
  if (state.matchConfig?.minigameId !== 'fog-of-shadows') return;
  for (const evt of state.fxQueue) {
    if (fogFxSeen.has(evt)) continue;
    fogFxSeen.add(evt);

    if (evt.kind === 'damage' && evt.targetSide === 'ai') {
      revealFogAroundCreature(state, evt.targetUid);
    } else if (evt.kind === 'fight-clash') {
      if (evt.defenderSide === 'ai') revealFogAroundCreature(state, evt.defenderUid);
      if (evt.attackerSide === 'ai') revealFogAroundCreature(state, evt.attackerUid);
    }
  }
}

/* ---------- 5. minecart-tug ---------- */

function ensureMinecartState(state: BattleState): { cartPos: number; cartBrake: Record<PlayerSide, number> } {
  const bag = ensureCustomState(state);
  if (typeof bag.cartPos !== 'number') {
    bag.cartPos = 0;
  }
  if (!bag.cartBrake || typeof bag.cartBrake !== 'object') {
    bag.cartBrake = { player: 0, ai: 0 };
  }
  return {
    cartPos: bag.cartPos as number,
    cartBrake: bag.cartBrake as Record<PlayerSide, number>,
  };
}

/**
 * Push the minecart in `minecart-tug` (Stage 3-7).
 * `player` pushes toward `+6`, `ai` pushes toward `-6`; steals apply 2x push;
 * hitting `+6` or `-6` immediately forges a Crown and resets `cartPos` to `0`.
 */
export function pushMinecart(
  state: BattleState,
  side: PlayerSide,
  amount: number,
  isSteal = false,
): number {
  if (amount <= 0 || state.phase === 'game-over' || state.winner !== null) {
    return Number(ensureCustomState(state).cartPos ?? 0);
  }
  const bag = ensureCustomState(state);
  const { cartBrake } = ensureMinecartState(state);

  const rawPush = isSteal ? amount * 2 : amount;
  const opp = otherSide(side);
  let effectivePush = rawPush;
  if (cartBrake[opp] > 0) {
    const absorbed = Math.min(cartBrake[opp], effectivePush);
    cartBrake[opp] -= absorbed;
    effectivePush -= absorbed;
    if (absorbed > 0) {
      addLog(state, opp, `🛑 抢占琥珀矿车手刹抵消了 ${absorbed} 格推进！`, 'info');
    }
  }

  let nextPos = Number(bag.cartPos ?? 0) + (side === 'player' ? effectivePush : -effectivePush);
  nextPos = Math.max(-6, Math.min(6, nextPos));
  bag.cartPos = nextPos;

  if (effectivePush > 0) {
    addLog(
      state,
      side,
      `⛏ 琥珀矿车${isSteal ? '（窃珀双倍加速！）' : ''}向${side === 'player' ? '我方' : '敌方'}滑动 ${effectivePush} 格（当前坐标 ${nextPos > 0 ? `+${nextPos}` : nextPos} / ±6）！`,
      'amber',
    );
  }

  const api = getEngineApi();
  if (nextPos >= 6) {
    bag.cartPos = 0;
    bag.minecartPlayerJackpots = Number(bag.minecartPlayerJackpots ?? 0) + 1;
    api.forgeKeyNow(state, 'player', 0, '琥珀矿车冲线（+6）免费锻冠');
  } else if (nextPos <= -6) {
    bag.cartPos = 0;
    api.forgeKeyNow(state, 'ai', 0, '敌方矿车冲线（-6）免费锻冠');
  }

  return Number(bag.cartPos ?? 0);
}

function syncMinecartFx(state: BattleState): void {
  if (state.matchConfig?.minigameId !== 'minecart-tug') return;
  const { cartBrake } = ensureMinecartState(state);

  for (const evt of state.fxQueue) {
    if (minecartFxSeen.has(evt)) continue;
    minecartFxSeen.add(evt);

    if (evt.kind === 'amber-gain' && evt.fromKind === 'steal' && evt.amount > 0) {
      pushMinecart(state, evt.toSide, evt.amount, true);
    } else if (evt.kind === 'amber-capture' && evt.amount > 0) {
      cartBrake[evt.toSide] += evt.amount;
      addLog(state, evt.toSide, `🛑 抢占 ${evt.amount} 琥珀，矿车制动刹车 +${evt.amount}！`, 'info');
    }
  }
}

/* ---------- 6. time-loop ---------- */

function resetTimeLoopBoard(api: CardEngineApi, state: BattleState): void {
  const bag = ensureCustomState(state);
  const savedPlayerArchive = [...state.players.player.archive];
  const savedForeignOwners = { ...(state.players.player.archiveForeignOwners ?? {}) };
  const recycledByOwner: Record<PlayerSide, CardInstance[]> = { player: [], ai: [] };

  const collect = (inst: CardInstance): void => {
    recycledByOwner[inst.owner].push(inst);
  };

  for (const side of ['player', 'ai'] as const) {
    const p = state.players[side];
    for (const c of p.deck) collect(c);
    for (const c of p.hand) collect(c);
    for (const c of p.discard) collect(c);
    for (const c of p.purged) collect(c);

    for (const cr of p.battleline) {
      collect({ uid: cr.uid, card: cr.card, owner: cr.owner });
      for (const up of cr.upgrades) {
        collect({ uid: up.uid, card: up.card, owner: up.owner });
      }
    }
    for (const art of p.artifacts) {
      collect({ uid: art.uid, card: art.card, owner: art.owner });
    }
    if (side === 'ai') {
      for (const c of p.archive) collect(c);
      p.archive = [];
    }

    p.battleline = [];
    p.artifacts = [];
    p.hand = [];
    p.discard = [];
    p.purged = [];
    p.amber = 0;
    p.crowns = 0;
    p.chains = 0;
  }

  for (const side of ['player', 'ai'] as const) {
    const p = state.players[side];
    p.deck = recycledByOwner[side];
    api.shuffle(p.deck);
    api.drawCards(state, side, 6);
  }

  state.players.player.archive = savedPlayerArchive;
  state.players.player.archiveForeignOwners = savedForeignOwners;
  state.pending = null;
  state.lastForgedEvent = null;

  bag.loopCount = Number(bag.loopCount ?? 0) + 1;
  bag.timeLoopArchivedSurvived = Number(bag.timeLoopArchivedSurvived ?? 0) + savedPlayerArchive.length;
  bag.loopTurn = 1;

  addLog(
    state,
    'system',
    `🌀 时空悖论触发！第 ${bag.loopCount} 次逆流轮回开始——棋盘、手牌、琥珀与王冠全部重置，你的归档区 ${savedPlayerArchive.length} 张王牌安然保留！`,
    'forge',
  );
}

/* ---------- 9. i-imp ---------- */

function initImpOffers(state: BattleState): ImpOffer[] {
  const bag = ensureCustomState(state);
  const offers: ImpOffer[] = DEFAULT_IMP_OFFER_SPECS.map((spec, index) => ({
    index,
    cardNumber: spec.cardNumber,
    name: getCardByNumber(spec.cardNumber).name,
    cost: spec.cost,
    type: spec.type,
    label: spec.label,
  }));
  bag.essenceBudget = Number(state.matchConfig?.minigameParams?.essenceBudget ?? 10);
  bag.impOffers = offers;
  bag.impDeployCount = 0;
  return offers;
}

/** Deploy a ready creature or immediately fire a spell from the Imp Essence menu in `i-imp` (Stage 6-4). */
export function deployImpOffer(
  state: BattleState,
  offerIdx: number,
  targetUid?: string,
): { ok: boolean; remainingEssence: number; message: string } {
  const bag = ensureCustomState(state);
  if (!Array.isArray(bag.impOffers)) initImpOffers(state);
  const offers = bag.impOffers as ImpOffer[];
  const budget = Number(bag.essenceBudget ?? 0);

  if (state.phase === 'game-over' || state.winner !== null) {
    return { ok: false, remainingEssence: budget, message: '对局已结束。' };
  }
  const offer = offers[offerIdx];
  if (!offer) {
    return { ok: false, remainingEssence: budget, message: `无效的精魄召唤项：${offerIdx}` };
  }
  if (budget < offer.cost) {
    return {
      ok: false,
      remainingEssence: budget,
      message: `冥府精魄不足（需要 ${offer.cost}，当前 ${budget}）！`,
    };
  }

  const api = getEngineApi();
  const nextBudget = budget - offer.cost;
  bag.essenceBudget = nextBudget;
  bag.impDeployCount = Number(bag.impDeployCount ?? 0) + 1;

  const inst = makeCardInstance(state, offer.cardNumber, 'player', 'imp');
  api.playCardDirectly(state, 'player', inst, { ready: true, free: true });

  if (targetUid && state.pending) {
    resolvePendingChoice(state, targetUid);
  }

  const message = `消耗 ${offer.cost} 精魄，立即施展「${offer.name}」（剩余精魄 ${nextBudget}）！`;
  addLog(state, 'player', `😈 ${message}`, 'combat');
  evaluateCustomOutcome(state);
  return { ok: true, remainingEssence: nextBudget, message };
}

/* ---------- 10. chains-auction ---------- */

function generateAuctionOffer(state: BattleState): DevilBargainOffer {
  const bag = ensureCustomState(state);
  const idx = Number(bag.auctionTurnIndex ?? 0);
  bag.auctionTurnIndex = idx + 1;
  const tpl = DEVIL_BARGAIN_TEMPLATES[idx % DEVIL_BARGAIN_TEMPLATES.length]!;
  const offer: DevilBargainOffer = {
    id: `bargain-t${state.turn}-${idx}`,
    turn: state.turn,
    title: tpl.title,
    description: tpl.description,
    playerAmber: tpl.playerAmber,
    playerDraw: tpl.playerDraw,
    playerChains: tpl.playerChains,
    aiHalfAmber: tpl.aiHalfAmber,
    aiHalfDraw: tpl.aiHalfDraw,
    resolved: false,
  };
  bag.auctionOffer = offer;
  addLog(state, 'system', `⚖ 恶魔拍卖官亮出【${offer.title}】：${offer.description}`, 'forge');
  return offer;
}

/** Accept (big boon + chains) or refuse (AI receives half boon) the current Devil's Bargain in `chains-auction` (Stage 6-6). */
export function resolveDevilBargain(
  state: BattleState,
  accept: boolean,
): { ok: boolean; accepted: boolean; message: string } {
  const bag = ensureCustomState(state);
  const offer = bag.auctionOffer as DevilBargainOffer | undefined;
  if (!offer || offer.resolved) {
    return { ok: false, accepted: accept, message: '当前没有待决的恶魔契约！' };
  }

  const api = getEngineApi();
  offer.resolved = true;
  offer.accepted = accept;

  let message = '';
  if (accept) {
    if (offer.playerAmber > 0) {
      api.gainAmber(state, 'player', offer.playerAmber, `接受「${offer.title}」`);
    }
    if (offer.playerDraw > 0) {
      api.drawCards(state, 'player', offer.playerDraw);
    }
    if (offer.playerChains > 0) {
      api.gainChains(state, 'player', offer.playerChains);
      bag.auctionChainsAcceptedTotal = Number(bag.auctionChainsAcceptedTotal ?? 0) + offer.playerChains;
    }
    message = `你签下「${offer.title}」：+${offer.playerAmber} 琥珀、抽 ${offer.playerDraw} 牌，并背负 ${offer.playerChains} 层枷锁！`;
  } else {
    if (offer.aiHalfAmber > 0) {
      api.gainAmber(state, 'ai', offer.aiHalfAmber, `拒签「${offer.title}」·敌方分润`);
    }
    if (offer.aiHalfDraw > 0) {
      api.drawCards(state, 'ai', offer.aiHalfDraw);
    }
    message = `你拒绝了「${offer.title}」，敌方收获一半红利（+${offer.aiHalfAmber} 琥珀、抽 ${offer.aiHalfDraw} 牌）！`;
  }

  addLog(state, 'player', `📜 ${message}`, 'amber');
  evaluateCustomOutcome(state);
  return { ok: true, accepted: accept, message };
}

/* ---------- 11. last-stand ---------- */

function spawnLastStandWave(api: CardEngineApi, state: BattleState, waveNum: number): number {
  const params = state.matchConfig?.minigameParams ?? {};
  const configured = Array.isArray(params.waveReinforcements)
    ? (params.waveReinforcements as readonly (readonly string[])[])
    : DEFAULT_LAST_STAND_WAVES;
  const waveCards = configured[waveNum - 1] ?? DEFAULT_LAST_STAND_WAVES[(waveNum - 1) % DEFAULT_LAST_STAND_WAVES.length]!;
  let spawned = 0;
  for (const num of waveCards) {
    if (spawnCreatureForSide(api, state, 'ai', num, { prefix: `wave${waveNum}` })) {
      spawned += 1;
    }
  }
  addLog(state, 'ai', `⚔ 孤城死守第 ${waveNum} 波圣骑狂潮袭来（增援 ${spawned} 名敌军）！`, 'combat');
  return spawned;
}

/** Finalize the 5-slot defender formation prep phase in `last-stand` (Stage 7-4). */
export function finishLastStandPrep(state: BattleState): { ok: boolean; wave: number; message: string } {
  const bag = ensureCustomState(state);
  if (bag.prepDone === true) {
    return { ok: true, wave: Number(bag.wave ?? 1), message: '布阵阶段已结束。' };
  }
  bag.prepDone = true;
  if (typeof bag.wave !== 'number') bag.wave = 1;
  for (const cr of state.players.player.battleline) {
    cr.exhausted = false;
  }
  const api = getEngineApi();
  api.gainAmber(state, 'player', 1, '孤城防线布阵就绪奖励');
  const message = `五槽铁壁布阵完成！全军重整迎战第 ${bag.wave} 波突击！`;
  addLog(state, 'player', `🛡 ${message}`, 'forge');
  evaluateCustomOutcome(state);
  return { ok: true, wave: Number(bag.wave), message };
}

/* ---------- 12. puzzle-lethal ---------- */

/** Return the golden hint string for the active puzzle stage, or `null` if unavailable. */
export function getPuzzleHint(state: BattleState): string | null {
  return state.matchConfig?.initialSetup?.puzzleHint ?? null;
}

/* ---------- Minigame Hook Builder ---------- */

function buildMinigameHook(state: BattleState): ScenarioHook | null {
  const minigameId: MinigameId | undefined = state.matchConfig?.minigameId;
  if (!minigameId) return null;

  return {
    id: `campaign-minigame:${minigameId}`,

    onMatchStart(api, st) {
      const bag = ensureCustomState(st);
      const params = st.matchConfig?.minigameParams ?? {};

      switch (minigameId) {
        case 'vault-cracker': {
          bag.vaultWave = 0;
          bag.vaultCratesOpened = 0;
          bag.vaultTreasureCursor = 0;
          bag.vaultAmbushCursor = 0;
          break;
        }
        case 'conveyor-blitz': {
          bag.conveyorCursor = 0;
          bag.lastConveyorCards = [];
          break;
        }
        case 'boulder-bowling': {
          bag.bowlingWave = 1;
          bag.bowlingTotalKills = 0;
          refillBowlingHand(st);
          if (st.players.ai.battleline.length < 3) {
            spawnBowlingWave(api, st, 1);
          }
          break;
        }
        case 'fog-of-shadows': {
          bag.fogRevealedUids = [];
          bag.lightningActive = false;
          break;
        }
        case 'minecart-tug': {
          bag.cartPos = 0;
          bag.cartBrake = { player: 0, ai: 0 };
          break;
        }
        case 'time-loop': {
          bag.loopCount = 0;
          bag.loopTurn = 1;
          bag.loopMaxTurns = Number(params.maxLoopTurns ?? 4);
          break;
        }
        case 'twin-gravity': {
          st.matchConfig = {
            ...st.matchConfig,
            dualHousePerTurn: true,
            creaturesEnterReady: true,
            overflowBounceFlank: true,
            battlelineLimit: st.matchConfig?.battlelineLimit ?? { player: 5, ai: 5 },
          };
          bag.twinGravityActive = true;
          bag.battlelineLimit = st.matchConfig.battlelineLimit?.player ?? 5;
          addLog(
            st,
            'system',
            '⚡ 双势超载·引力异常启动：每回合双势力宣言、生物重整入场、5 槽侧翼挤出弹射！',
            'forge',
          );
          break;
        }
        case 'saucer-whack': {
          bag.tractorBeamIndices = [0];
          bag.saucerUids = st.players.ai.battleline.map((c) => c.uid);
          bag.saucersDestroyed = 0;
          break;
        }
        case 'i-imp': {
          addLog(
            st,
            'system',
            '😈 小鬼突袭启动：本关统领纯冥府牌组，我方所有「小鬼」生物均以重整状态入场！击破敌方两名「秘库护使」可夺回 6 颗被囚琥珀！',
            'forge',
          );
          break;
        }
        case 'chains-auction': {
          bag.auctionTurnIndex = 0;
          break;
        }
        case 'last-stand': {
          bag.wave = 1;
          bag.maxWaves = Number(params.waves ?? 3);
          bag.prepDone = false;
          bag.wavesSpawned = [1];
          bag.wave3Survived = false;
          if (st.players.ai.battleline.length === 0) {
            spawnLastStandWave(api, st, 1);
          }
          break;
        }
        case 'puzzle-lethal': {
          bag.puzzleTurnLimit = st.matchConfig?.initialSetup?.turnLimit ?? 1;
          break;
        }
      }
    },

    onTurnStart(api, st, side) {
      const bag = ensureCustomState(st);
      const params = st.matchConfig?.minigameParams ?? {};

      switch (minigameId) {
        case 'vault-cracker': {
          if (side === 'player') {
            refreshVaultWave(st);
            addLog(
              st,
              'player',
              `🏺 翡翠藏库第 ${bag.vaultWave} 轮石台开启：请从 6 个古代陶罐中任选 ${bag.vaultPicksPerTurn} 个敲碎获取手牌与琥珀！`,
              'amber',
            );
          }
          break;
        }
        case 'conveyor-blitz': {
          if (side !== 'player') break;
          const pool: readonly string[] =
            Array.isArray(params.conveyorPool) && params.conveyorPool.length > 0
              ? (params.conveyorPool as string[])
              : Array.isArray(params.pool) && params.pool.length > 0
                ? (params.pool as string[])
                : ICONIC_SEVEN_HOUSE_POOL;
          const isSevenHouse = Boolean(params.sevenHouseConveyor);
          const desired = isSevenHouse ? 4 : Math.max(3, Number(params.bonusCardsPerTurn ?? 3));
          const handCap = 7;
          const room = Math.max(0, handCap - st.players.player.hand.length);
          const toPush = Math.min(desired, room);
          let cursor = Number(bag.conveyorCursor ?? 0);
          const delivered: string[] = [];

          for (let i = 0; i < toPush; i++) {
            const num = pool[cursor % pool.length]!;
            cursor += 1;
            st.players.player.hand.push(makeCardInstance(st, num, 'player', 'conv'));
            delivered.push(num);
          }
          bag.conveyorCursor = cursor;
          bag.lastConveyorCards = delivered;
          if (delivered.length > 0) {
            addLog(
              st,
              'player',
              `🎞 跨势力传送带送达 ${delivered.length} 张援军：${delivered.map((n) => `「${getCardByNumber(n).name}」`).join('、')}！`,
              'info',
            );
          }
          break;
        }

        case 'boulder-bowling': {
          if (side === 'player') {
            refillBowlingHand(st);
          } else if (st.players.ai.battleline.length < 2) {
            const nextWave = Number(bag.bowlingWave ?? 1) + 1;
            bag.bowlingWave = nextWave;
            spawnBowlingWave(api, st, nextWave);
          }
          break;
        }

        case 'fog-of-shadows': {
          const revealed = getFogRevealed(st);
          const liveAiUids = new Set(st.players.ai.battleline.map((c) => c.uid));
          bag.fogRevealedUids = revealed.filter((uid) => liveAiUids.has(uid));

          if (st.turn % 3 === 0) {
            bag.lightningActive = true;
            bag.fogRevealedUids = st.players.ai.battleline.map((c) => c.uid);
            addLog(st, 'system', '⚡ 闪电照亮迷雾战线！本回合全部敌方生物现形！', 'info');
          } else {
            bag.lightningActive = false;
          }
          break;
        }

        case 'saucer-whack': {
          if (side === 'player') {
            const pLen = st.players.player.battleline.length;
            const beams: number[] = pLen >= 3 ? [0, pLen - 1] : [0];
            bag.tractorBeamIndices = beams;
            addLog(
              st,
              'system',
              `🛸 飞碟牵引光束已锁定我方战线槽位 [${beams.map((b) => b + 1).join(', ')}]！`,
              'combat',
            );
          } else {
            // AI turn start: abduct un-dodged creatures at locked tractor beam slots
            const beams = Array.isArray(bag.tractorBeamIndices)
              ? [...new Set(bag.tractorBeamIndices as number[])].sort((a, b) => b - a)
              : [];
            for (const slotIdx of beams) {
              const victim = st.players.player.battleline[slotIdx];
              if (!victim) continue;
              const num = victim.card.number;
              const name = victim.card.name;
              api.archivePermanent(st, 'ai', 'player', victim.uid, false);
              if (num === '034' || num === '083') {
                api.gainAmber(st, 'player', 2, `诱饵「${name}」飞碟舱内爆破`);
                api.loseAmber(st, 'ai', 2);
                addLog(
                  st,
                  'player',
                  `💥 诱饵反制成功！「${name}」被绑架后在飞碟舱引爆：我方 +2 琥珀、敌方 -2 琥珀！`,
                  'amber',
                );
              } else {
                addLog(st, 'ai', `🛸 火星牵引光束将「${name}」绑架至敌方归档区！`, 'combat');
              }
            }

            // Spawn fresh scout saucer reinforcement if board has room
            const saucerPool = Array.isArray(params.saucerCards) && params.saucerCards.length > 0
              ? (params.saucerCards as string[])
              : ['195', '201', '204', '193'];
            const saucerUids = Array.isArray(bag.saucerUids) ? (bag.saucerUids as string[]) : [];
            if (st.players.ai.battleline.length < 4) {
              const num = saucerPool[st.turn % saucerPool.length]!;
              const spawned = spawnCreatureForSide(api, st, 'ai', num, { prefix: 'saucer' });
              if (spawned) saucerUids.push(spawned.uid);
            }
            bag.saucerUids = saucerUids;
          }
          break;
        }

        case 'chains-auction': {
          if (side === 'player') {
            generateAuctionOffer(st);
          }
          break;
        }

        case 'last-stand': {
          const maxWaves = Number(bag.maxWaves ?? 3);
          const currentWave = Number(bag.wave ?? 1);
          const spawned = Array.isArray(bag.wavesSpawned) ? (bag.wavesSpawned as number[]) : [1];

          if (side === 'ai' && (bag.prepDone === true || st.turn >= 2)) {
            if (currentWave < maxWaves) {
              const nextWave = currentWave + 1;
              bag.wave = nextWave;
              if (!spawned.includes(nextWave)) {
                spawned.push(nextWave);
                bag.wavesSpawned = spawned;
                spawnLastStandWave(api, st, nextWave);
              }
            }
          } else if (side === 'player' && currentWave >= maxWaves && spawned.includes(maxWaves)) {
            bag.wave3Survived = true;
          }
          break;
        }
      }
    },

    modifyAmberGain(st, side, amount, source) {
      if (minigameId === 'minecart-tug' && amount > 0) {
        pushMinecart(st, side, amount, source === 'steal');
      }
      return amount;
    },

    onCardPlayed(api, st, side, inst) {
      if (
        minigameId === 'i-imp' &&
        side === 'player' &&
        inst.card.type === '生物' &&
        inst.card.traits.includes('小鬼')
      ) {
        const found = api.findCreature(st, inst.uid);
        if (found && found.side === 'player' && found.creature.exhausted) {
          found.creature.exhausted = false;
          addLog(st, 'player', `😈 小鬼突袭：「${found.creature.card.name}」以重整状态疾速入场！`, 'info');
        }
      }
    },

    onCreatureDestroyed(api, st, ownerSide, cr) {
      if (minigameId === 'saucer-whack' && ownerSide === 'ai') {
        const bag = ensureCustomState(st);
        const saucerUids = Array.isArray(bag.saucerUids) ? (bag.saucerUids as string[]) : [];
        const isSaucer = saucerUids.includes(cr.uid) || cr.card.houseId === 'mars';
        if (isSaucer) {
          bag.saucerUids = saucerUids.filter((id) => id !== cr.uid);
          bag.saucersDestroyed = Number(bag.saucersDestroyed ?? 0) + 1;
          api.gainAmber(st, 'player', 1, '击落火星侦察飞碟赏金');
        }
      }
    },

    onTurnEnd(api, st, side) {
      const bag = ensureCustomState(st);

      if (minigameId === 'vault-cracker' && side === 'player' && st.winner === null) {
        const limit = Number(bag.vaultTurnLimit ?? 3);
        const playerTurnsCompleted = Math.ceil(st.turn / 2);
        if (playerTurnsCompleted >= limit && st.players.player.crowns < getCrownsToWin(st, 'player')) {
          st.winner = 'ai';
          st.phase = 'game-over';
          st.customOutcomeReason = `未能在 ${limit} 回合内敲破秘匣并熔铸圣冠，秘匣试炼失败。`;
          addLog(st, 'system', st.customOutcomeReason, 'forge');
        }
      }

      if (minigameId === 'time-loop' && side === 'player' && st.winner === null) {
        const loopTurn = Number(bag.loopTurn ?? 1);
        const maxTurns = Number(bag.loopMaxTurns ?? 4);
        if (loopTurn >= maxTurns) {
          resetTimeLoopBoard(api, st);
        } else {
          bag.loopTurn = loopTurn + 1;
        }
      }

      if (minigameId === 'puzzle-lethal' && side === 'player' && st.winner === null) {
        const limit = Number(st.matchConfig?.initialSetup?.turnLimit ?? 1);
        const playerTurnsCompleted = Math.ceil(st.turn / 2);
        if (playerTurnsCompleted >= limit) {
          st.winner = 'ai';
          st.phase = 'game-over';
          st.customOutcomeReason = `未能在限定 ${limit} 回合内完成残局一回合斩杀！`;
          addLog(st, 'system', st.customOutcomeReason, 'forge');
        }
      }
    },

    onActionAttempt(st, side, cmd) {
      if (minigameId === 'chains-auction' && side === 'player' && cmd !== 'mulligan') {
        const offer = st.customState?.auctionOffer as DevilBargainOffer | undefined;
        if (offer && !offer.resolved) {
          return {
            blocked: true,
            reason: '请先向占星魔拍卖官表态（签订或拒绝恶魔契约），再选择本回合激活势力！',
          };
        }
      }
      return undefined;
    },

    checkCustomOutcome(st) {
      syncFogFx(st);
      syncMinecartFx(st);

      if (minigameId === 'last-stand') {
        const bag = ensureCustomState(st);
        const maxWaves = Number(bag.maxWaves ?? 3);
        if (
          Number(bag.wave ?? 1) >= maxWaves &&
          bag.wave3Survived === true &&
          st.players.player.crowns >= 1
        ) {
          return {
            winner: 'player',
            reason: '🏆 成功抵御光桥三波圣骑狂潮并熔铸王冠碎片，孤城死守大捷！',
          };
        }
      }

      return null;
    },
  };
}

/* ============================================================================
 * Tutorial Auto-Advancement Bridge (syncs real engine events into tutorial-coach)
 * ============================================================================ */

function lookupPlayerCardNumber(state: BattleState, uid: string): string | undefined {
  const p = state.players.player;
  const cr = p.battleline.find((c) => c.uid === uid);
  if (cr) return cr.card.number;
  const disc = p.discard.find((c) => c.uid === uid);
  if (disc) return disc.card.number;
  const hand = p.hand.find((c) => c.uid === uid);
  if (hand) return hand.card.number;
  const art = p.artifacts.find((a) => a.uid === uid);
  if (art) return art.card.number;
  return undefined;
}

function syncTutorialFx(state: BattleState): void {
  if (!state.matchConfig?.tutorialId) return;
  const bag = ensureCustomState(state);

  if (typeof bag.pendingTutorialPlayCard === 'string' && state.pending === null) {
    const deferredCardNumber = bag.pendingTutorialPlayCard;
    delete bag.pendingTutorialPlayCard;
    advanceTutorialOnAction(state, 'play-card', deferredCardNumber);
  }

  for (const evt of state.fxQueue) {
    if (tutorialFxSeen.has(evt)) continue;
    tutorialFxSeen.add(evt);

    if (evt.kind === 'reap-burst' && evt.side === 'player') {
      const cardNumber = lookupPlayerCardNumber(state, evt.sourceUid);
      advanceTutorialOnAction(state, 'reap', cardNumber);
    } else if (evt.kind === 'fight-clash' && evt.attackerSide === 'player') {
      const cardNumber = lookupPlayerCardNumber(state, evt.attackerUid);
      advanceTutorialOnAction(state, 'fight', cardNumber);
    } else if (evt.kind === 'card-activate' && evt.side === 'player') {
      advanceTutorialOnAction(state, 'use-artifact', evt.cardNumber);
    } else if (
      evt.kind === 'zone-fly' &&
      evt.fromSide === 'player' &&
      evt.toSide === 'player' &&
      evt.dest === 'discard' &&
      state.activeSide === 'player' &&
      state.phase === 'main'
    ) {
      advanceTutorialOnAction(state, 'discard', evt.cardNumber);
    }
  }
}

function buildTutorialHook(state: BattleState): ScenarioHook | null {
  if (!state.matchConfig?.tutorialId) return null;

  return {
    id: `campaign-tutorial:${state.matchConfig.tutorialId}`,

    onMatchStart(_api, st) {
      const bag = ensureCustomState(st);
      if (typeof bag.tutorialStepIndex !== 'number') {
        bag.tutorialStepIndex = 0;
      }
      applyTutorialStepGrants(st);
    },

    onActionAttempt(st, side, cmd, val) {
      if (side !== 'player') return;
      let check: { allowed: boolean; reason?: string };
      switch (cmd) {
        case 'choose-house':
          check = isTutorialActionAllowed(st, { kind: 'choose-house', house: val as HouseId });
          break;
        case 'play-hand': {
          const inst = st.players.player.hand.find((c) => c.uid === val);
          check = isTutorialActionAllowed(st, { kind: 'play', cardNumber: inst?.card.number });
          break;
        }
        case 'discard-hand': {
          const inst = st.players.player.hand.find((c) => c.uid === val);
          check = isTutorialActionAllowed(st, { kind: 'discard', cardNumber: inst?.card.number });
          break;
        }
        case 'reap': {
          const cr = st.players.player.battleline.find((c) => c.uid === val);
          check = isTutorialActionAllowed(st, { kind: 'reap', cardNumber: cr?.card.number });
          break;
        }
        case 'fight': {
          const cr = st.players.player.battleline.find((c) => c.uid === val);
          check = isTutorialActionAllowed(st, { kind: 'fight', cardNumber: cr?.card.number });
          break;
        }
        case 'creature-action': {
          const cr = st.players.player.battleline.find((c) => c.uid === val);
          check = isTutorialActionAllowed(st, { kind: 'action', cardNumber: cr?.card.number });
          break;
        }
        case 'artifact-action': {
          const art = st.players.player.artifacts.find((a) => a.uid === val);
          check = isTutorialActionAllowed(st, { kind: 'action', cardNumber: art?.card.number });
          break;
        }
        case 'end-turn':
          check = isTutorialActionAllowed(st, { kind: 'end-turn' });
          break;
        default:
          return;
      }
      if (!check.allowed) {
        return { blocked: true, reason: check.reason };
      }
    },

    onHouseChosen(_api, st, side, house) {
      if (side === 'player') {
        advanceTutorialOnAction(st, 'choose-house', house);
      }
    },

    onCardPlayed(_api, st, side, inst) {
      if (side === 'player') {
        if (st.pending !== null) {
          const bag = ensureCustomState(st);
          bag.pendingTutorialPlayCard = inst.card.number;
        } else {
          advanceTutorialOnAction(st, 'play-card', inst.card.number);
        }
      }
    },

    onAfterForge(_api, st, side) {
      if (side === 'player') {
        advanceTutorialOnAction(st, 'forge');
      }
    },

    onTurnEnd(_api, st, side) {
      if (side === 'player') {
        advanceTutorialOnAction(st, 'end-turn');
      }
    },

    checkCustomOutcome(st) {
      syncTutorialFx(st);
      return null;
    },
  };
}

/* ============================================================================
 * Composed Campaign Hook Runner & Registration
 * ============================================================================ */

let cachedRunner: CampaignHookRunner | null = null;

/**
 * Create the unified CampaignHookRunner composing all 4 campaign runtime layers:
 * Layer A (14 Relics), Layer B (7 Regional Environments), Layer C (Multi-Phase Bosses),
 * Layer D (12 Off-Framework PvZ Minigames), plus Tutorial Coach synchronization.
 */
export function createCampaignHookRunner(): CampaignHookRunner {
  return (state: BattleState): readonly ScenarioHook[] => {
    if (!state.matchConfig) return [];
    const hooks: ScenarioHook[] = [];

    const relicHook = buildRelicsHook(state);
    if (relicHook) hooks.push(relicHook);

    const envHook = buildEnvironmentHook(state);
    if (envHook) hooks.push(envHook);

    const bossHook = buildBossHook(state);
    if (bossHook) hooks.push(bossHook);

    const minigameHook = buildMinigameHook(state);
    if (minigameHook) hooks.push(minigameHook);

    const tutorialHook = buildTutorialHook(state);
    if (tutorialHook) hooks.push(tutorialHook);

    return hooks;
  };
}

/** Explicitly ensure the unified CampaignHookRunner is registered with `battle-engine.ts`. */
export function ensureCampaignHooksRegistered(): CampaignHookRunner {
  if (!cachedRunner) {
    cachedRunner = createCampaignHookRunner();
  }
  registerCampaignHookRunner(cachedRunner);
  return cachedRunner;
}

// Auto-register on module import so campaign stages work immediately out of the box
ensureCampaignHooksRegistered();
