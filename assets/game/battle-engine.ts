import type { BattleMatchConfig, BattleMatchStats, InitialSideSetup } from '../shared/campaign-contracts.ts';
import { KEYFORGE_HOUSES, type HouseId, type KeyforgeCard } from '../shared/keyforge-cards.ts';
import { getCardHandler, type CardEngineApi, type PromptOptions } from './cards/index.ts';
import {
  type AiPromptContext,
  type AiPromptResolver,
  type ArtifactInPlay,
  type BattleState,
  type BattleVisualEvent,
  type CampaignHookRunner,
  type CardInstance,
  type CreatureInPlay,
  type PendingChoice,
  type PlayerSide,
  type PlayerState,
  type ScenarioHook,
  type ScenarioRuntimeHooks,
} from './battle-types.ts';
import { getCardByNumber, type ArchonDeck } from './decks.ts';
import {
  canSatisfyRuleOfSix,
  recordRuleOfSix,
  resetRuleOfSix,
} from './rule-of-six.ts';
import {
  addTurnEffect,
  clearTurnEffects,
  consumeTurnEffect,
  createEmptyTurnEffects,
  dispatchTurnEffectsOnCardPlayed,
  dispatchTurnEffectsOnCreatureFought,
  dispatchTurnEffectsOnCreaturePlayed,
  dispatchTurnEffectsOnCreatureReaped,
  dispatchTurnEffectsOnEnemyDestroyed,
  getTurnEffectStacks,
  type TurnEffectRuntimeHooks,
} from './turn-effects.ts';

export const HOUSE_NAMES_ZH: Record<HouseId, string> = Object.fromEntries(
  KEYFORGE_HOUSES.map((h) => [h.id, h.name]),
) as Record<HouseId, string>;

export const SHARD_LABEL: Record<1 | 2 | 3, string> = {
  1: '左翼碎片',
  2: '右翼碎片',
  3: '中央核心（王冠圆满！）',
};

const seenArchiveUidsByState = new WeakMap<BattleState, Set<string>>();
const initialDefenderUidsByState = new WeakMap<BattleState, Set<string>>();
const aiEnteredCheckByState = new WeakMap<BattleState, boolean>();

export function ensureMatchStats(state: BattleState): BattleMatchStats {
  if (!state.matchStats) {
    state.matchStats = {
      turns: state.turn,
      playerCrowns: state.players.player.crowns,
      aiCrowns: state.players.ai.crowns,
      playerAmber: state.players.player.amber,
      aiAmber: state.players.ai.amber,
      playerChains: state.players.player.chains,
      reapCount: 0,
      fightCount: 0,
      enemiesDestroyed: 0,
      enemiesDestroyedInFight: 0,
      enemyArmoredOrTauntDestroyed: 0,
      enemyArtifactsDestroyed: 0,
      friendlyCreaturesLost: 0,
      actionCardsPlayed: 0,
      creaturesPlayed: 0,
      artifactsPlayed: 0,
      upgradesPlayed: 0,
      artifactActivations: 0,
      creatureActionActivations: 0,
      cardsDiscarded: 0,
      distinctHousesDeclared: [],
      distinctHousesPlayed: [],
      amberGainedThisTurn: 0,
      maxAmberInSingleTurn: 0,
      maxCardsInSingleTurn: 0,
      maxBattlelineCount: state.players.player.battleline.length,
      creatureBonusAmberTriggers: 0,
      amberStolen: 0,
      amberCaptured: 0,
      capturedAmberRecovered: 0,
      damageHealed: 0,
      cardsArchived: 0,
      enemyChecksDenied: 0,
      maxChainsHeld: state.players.player.chains,
      foreignCardsInAiArchiveAtEnd: 0,
      blackmarketTaxLeaks: 0,
      quantumSurgeDraws: 0,
      orbitalScanReadies: 0,
      soulTaxLosses: 0,
      holyBlessingGains: 0,
      vaultsOpened: 0,
      bowlingKills: 0,
      bowlingTripleKills: 0,
      fogRevealedCount: 0,
      minecartPlayerJackpots: 0,
      minecartFinalPos: 0,
      timeLoopArchivedSurvived: 0,
      saucersWhacked: 0,
      impEssenceLeft: 0,
      chainsAuctionAcceptedMaxChains: 0,
      lastStandInitialSurvivors: state.players.player.battleline.length,
      puzzleHintUsed: false,
    };
  }
  return state.matchStats;
}

export function markPuzzleHintUsed(state: BattleState): void {
  ensureMatchStats(state).puzzleHintUsed = true;
}

function syncNewPlayerArchives(state: BattleState): void {
  const stats = ensureMatchStats(state);
  let seen = seenArchiveUidsByState.get(state);
  if (!seen) {
    seen = new Set<string>();
    seenArchiveUidsByState.set(state, seen);
  }
  for (const inst of state.players.player.archive) {
    if (!seen.has(inst.uid)) {
      seen.add(inst.uid);
      stats.cardsArchived += 1;
    }
  }
}

/** Returns a fresh, synchronized snapshot of `BattleMatchStats` for live HUD & victory evaluation. */
export function getBattleMatchStats(state: BattleState): BattleMatchStats {
  syncNewPlayerArchives(state);
  const stats = ensureMatchStats(state);
  const p = state.players.player;
  const ai = state.players.ai;
  const bag = state.customState ?? {};

  stats.turns = state.turn;
  stats.playerCrowns = p.crowns;
  stats.aiCrowns = ai.crowns;
  stats.playerAmber = p.amber;
  stats.aiAmber = ai.amber;
  stats.playerChains = p.chains;
  stats.maxBattlelineCount = Math.max(stats.maxBattlelineCount, p.battleline.length);
  stats.maxChainsHeld = Math.max(stats.maxChainsHeld, p.chains);

  const aiForeign = ai.archiveForeignOwners ?? {};
  stats.foreignCardsInAiArchiveAtEnd = ai.archive.filter(
    (c) => (aiForeign[c.uid] ?? c.owner) === 'player',
  ).length;

  const initDefenders = initialDefenderUidsByState.get(state);
  if (initDefenders && initDefenders.size > 0) {
    stats.lastStandInitialSurvivors = p.battleline.filter((c) => initDefenders.has(c.uid)).length;
  } else {
    stats.lastStandInitialSurvivors = p.battleline.length;
  }

  if (typeof bag.vaultCratesOpened === 'number') stats.vaultsOpened = bag.vaultCratesOpened;
  if (typeof bag.bowlingTotalKills === 'number') stats.bowlingKills = bag.bowlingTotalKills;
  if (typeof bag.bowlingTripleKills === 'number') stats.bowlingTripleKills = bag.bowlingTripleKills;
  if (Array.isArray(bag.fogTotalEverRevealedUids)) {
    stats.fogRevealedCount = bag.fogTotalEverRevealedUids.length;
  } else if (Array.isArray(bag.fogRevealedUids)) {
    stats.fogRevealedCount = Math.max(stats.fogRevealedCount, bag.fogRevealedUids.length);
  }
  if (typeof bag.minecartPlayerJackpots === 'number') {
    stats.minecartPlayerJackpots = bag.minecartPlayerJackpots;
  }
  if (typeof bag.cartPos === 'number') stats.minecartFinalPos = bag.cartPos;
  if (typeof bag.timeLoopArchivedSurvived === 'number') {
    stats.timeLoopArchivedSurvived = bag.timeLoopArchivedSurvived;
  }
  if (typeof bag.saucersDestroyed === 'number') stats.saucersWhacked = bag.saucersDestroyed;
  if (typeof bag.essenceBudget === 'number') stats.impEssenceLeft = bag.essenceBudget;
  if (typeof bag.auctionChainsAcceptedTotal === 'number') {
    stats.chainsAuctionAcceptedMaxChains = bag.auctionChainsAcceptedTotal;
  }

  const pendingCheckDenial =
    Boolean(aiEnteredCheckByState.get(state)) && state.activeSide === 'player' && !isInCheck(state, 'ai') ? 1 : 0;

  return {
    ...stats,
    distinctHousesDeclared: [...stats.distinctHousesDeclared],
    distinctHousesPlayed: [...stats.distinctHousesPlayed],
    enemyChecksDenied: stats.enemyChecksDenied + pendingCheckDenial,
  };
}

/** Maximum creatures allowed on one player's battleline at a time (default). */
export const MAX_BATTLELINE_CREATURES = 9;

/** Target Crown Shards required for `side` to win (defaults to 3). */
export function getCrownsToWin(state: BattleState, side: PlayerSide): number {
  return state.matchConfig?.crownsToWin?.[side] ?? 3;
}

/** Maximum creatures allowed on `side`'s battleline (defaults to MAX_BATTLELINE_CREATURES). */
export function getBattlelineLimit(state: BattleState, side: PlayerSide): number {
  return state.matchConfig?.battlelineLimit?.[side] ?? MAX_BATTLELINE_CREATURES;
}

/** Whether `house` is currently active (supports `dualHousePerTurn`). */
export function isHouseActive(state: BattleState, house: HouseId | null | undefined): boolean {
  if (!house) return false;
  if (state.activeHouse === house) return true;
  if (state.matchConfig?.dualHousePerTurn && state.secondaryActiveHouse === house) return true;
  return false;
}

/** All currently active houses this turn (1 normally, up to 2 under `dualHousePerTurn`). */
export function getActiveHouses(state: BattleState): HouseId[] {
  const out: HouseId[] = [];
  if (state.activeHouse) out.push(state.activeHouse);
  if (state.matchConfig?.dualHousePerTurn && state.secondaryActiveHouse && state.secondaryActiveHouse !== state.activeHouse) {
    out.push(state.secondaryActiveHouse);
  }
  return out;
}

/* ==================== Scenario Hook Registry & AI Prompt Resolver ==================== */

let registeredScenarioHooks: ScenarioHook[] = [];
let campaignHookRunner: CampaignHookRunner | null = null;
let aiPromptResolver: AiPromptResolver | null = null;
let isCheckingCustomOutcome = false;
let activeWipeEffectCard: string | null = null;

/** Board-wide mass-destroy card numbers subject to `bossTraits.wipeDamageCap`. */
const MASS_WIPE_CARD_NUMBERS = new Set<string>(['059', '007', '229', '074']);

/** Register one or more ScenarioHooks active for the current match/session. */
export function registerScenarioHooks(hooks: ScenarioHook | ScenarioRuntimeHooks): void {
  const list: readonly ScenarioHook[] = Array.isArray(hooks) ? hooks : [hooks];
  for (const h of list) {
    if (h.id) {
      registeredScenarioHooks = registeredScenarioHooks.filter((existing) => existing.id !== h.id);
    }
    registeredScenarioHooks.push(h);
  }
}

/** Clear all manually registered ScenarioHooks (does not unset `campaignHookRunner`). */
export function clearScenarioHooks(): void {
  registeredScenarioHooks = [];
}

/** Install a dynamic hook resolver (used by M3 campaign runtime for relics/environments/minigames/bosses/tutorials). */
export function registerCampaignHookRunner(runner: CampaignHookRunner | null): void {
  campaignHookRunner = runner;
}

/** Install a smart AI targeting resolver for all 7 `engineApi.prompt*` calls (owned by `ai-player.ts`). */
export function setAiPromptResolver(resolver: AiPromptResolver | null): void {
  aiPromptResolver = resolver;
}

/** Access the internal `CardEngineApi` so external campaign modules can trigger engine primitives cleanly. */
export function getEngineApi(): CardEngineApi {
  return engineApi;
}

function getActiveHooks(state: BattleState): ScenarioHook[] {
  const hooks: ScenarioHook[] = [];
  if (registeredScenarioHooks.length > 0) hooks.push(...registeredScenarioHooks);
  if (campaignHookRunner) {
    const dynamic = campaignHookRunner(state);
    if (dynamic.length > 0) hooks.push(...dynamic);
  }
  return hooks;
}

/** Check whether any registered ScenarioHook blocks a player/AI action attempt. */
export function checkActionAttempt(
  state: BattleState,
  side: PlayerSide,
  cmd: string,
  val?: string,
): { blocked: boolean; reason?: string } {
  for (const hook of getActiveHooks(state)) {
    if (!hook.onActionAttempt) continue;
    const res = hook.onActionAttempt(state, side, cmd, val);
    if (res?.blocked) {
      return { blocked: true, reason: res.reason };
    }
  }
  return { blocked: false };
}

/** Evaluate all active `checkCustomOutcome` hooks; terminates the match immediately if one triggers. */
export function evaluateCustomOutcome(state: BattleState): boolean {
  if (state.phase === 'game-over' || state.winner !== null) return true;
  if (isCheckingCustomOutcome) return false;
  const hooks = getActiveHooks(state);
  if (hooks.length === 0) return false;
  isCheckingCustomOutcome = true;
  try {
    for (const hook of hooks) {
      if (!hook.checkCustomOutcome) continue;
      const outcome = hook.checkCustomOutcome(state);
      if (outcome) {
        state.winner = outcome.winner;
        state.phase = 'game-over';
        state.customOutcomeReason = outcome.reason;
        addLog(state, 'system', outcome.reason, 'forge');
        return true;
      }
    }
    return false;
  } finally {
    isCheckingCustomOutcome = false;
  }
}

export function otherSide(side: PlayerSide): PlayerSide {
  return side === 'player' ? 'ai' : 'player';
}

function shuffle<T>(arr: T[]): void {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
}

function nextUid(state: BattleState, prefix: string): string {
  state.nextUid += 1;
  return `${prefix}-${state.nextUid}`;
}

export function addLog(
  state: BattleState,
  side: PlayerSide | 'system',
  text: string,
  tone: 'forge' | 'combat' | 'amber' | 'info' = 'info',
): void {
  state.log.push({
    id: state.nextLogId++,
    turn: state.turn,
    side,
    text,
    tone,
  });
  if (state.log.length > 90) state.log.splice(0, state.log.length - 90);
}

function isAutomatedSide(state: BattleState, side: PlayerSide): boolean {
  return state.mode === 'pve' && side === 'ai';
}

function sideLabel(side: PlayerSide): string {
  return side === 'player' ? '{{P1}}' : '{{P2}}';
}

export function renderPerspectiveText(text: string, viewerSide: PlayerSide): string {
  if (!text || !text.includes('{{')) return text;
  const p1IsMe = viewerSide === 'player';
  return text
    .replaceAll('{{P1}}', p1IsMe ? '我方' : '敌方')
    .replaceAll('{{P2}}', p1IsMe ? '敌方' : '我方')
    .replaceAll('{{P1_YOU}}', p1IsMe ? '你' : '敌方')
    .replaceAll('{{P2_YOU}}', p1IsMe ? '敌方' : '你')
    .replaceAll('{{P1_FIRST}}', p1IsMe ? '你为先手（抽7张，首回合限出/弃1张）' : '敌方为先手（你抽6张）')
    .replaceAll('{{P2_FIRST}}', p1IsMe ? '敌方为先手（你抽6张）' : '你为先手（抽7张，首回合限出/弃1张）')
    .replaceAll('{{P1_WIN}}', p1IsMe ? '三枚碎片合一，王冠圆满！你赢得了本场对局！' : '敌方熔铸了全部三枚王冠碎片，遗憾落败。')
    .replaceAll('{{P2_WIN}}', p1IsMe ? '敌方熔铸了全部三枚王冠碎片，遗憾落败。' : '三枚碎片合一，王冠圆满！你赢得了本场对局！')
    .replaceAll('{{P1_HOUSE_SUB}}', p1IsMe ? '本回合可打出、弃置并使用该势力卡牌' : '敌方即将展开行动')
    .replaceAll('{{P2_HOUSE_SUB}}', p1IsMe ? '敌方即将展开行动' : '本回合可打出、弃置并使用该势力卡牌')
    .replaceAll('{{P1_NEXT_SUB}}', p1IsMe ? '轮到你行动' : '敌方即将行动')
    .replaceAll('{{P2_NEXT_SUB}}', p1IsMe ? '敌方即将行动' : '轮到你行动');
}

export function isBattlelineFull(state: BattleState, side: PlayerSide): boolean {
  return state.players[side].battleline.length >= getBattlelineLimit(state, side);
}

/** Chain penalty table from KeyForge Master Rulebook v17.1 */
export function chainDrawPenalty(chains: number): number {
  if (chains <= 0) return 0;
  if (chains <= 6) return 1;
  if (chains <= 12) return 2;
  if (chains <= 18) return 3;
  return 4;
}

/** Total Æmber stored on forge-spendable artifacts (131 袋中宇宙 / 289 安全场所). */
export function getStoredArtifactAmber(state: BattleState, side: PlayerSide): number {
  let total = 0;
  for (const art of state.players[side].artifacts) {
    if ((art.card.number === '131' || art.card.number === '289') && art.amberOnCard) {
      total += art.amberOnCard;
    }
  }
  return total;
}

/** Total spendable Æmber for forging (pool + 131 袋中宇宙 + 289 安全场所). */
export function getSpendableForgeAmber(state: BattleState, side: PlayerSide): number {
  return state.players[side].amber + getStoredArtifactAmber(state, side);
}

function spendForgeAmberWithSplit(state: BattleState, side: PlayerSide, cost: number, safeToSpend?: number): { fromPool: number; fromSafe: number } {
  const p = state.players[side];
  const safeTotal = getStoredArtifactAmber(state, side);
  const minSafe = Math.max(0, cost - p.amber);
  const maxSafe = Math.min(safeTotal, cost);
  // Default (AI or unspecified): spend pool first (keep safe amber protected!)
  const chosenSafe =
    safeToSpend !== undefined
      ? Math.max(minSafe, Math.min(maxSafe, safeToSpend))
      : minSafe;
  const fromPool = Math.min(p.amber, Math.max(0, cost - chosenSafe));
  p.amber -= fromPool;

  let remainSafe = chosenSafe;
  for (const art of p.artifacts) {
    if (remainSafe <= 0) break;
    if ((art.card.number === '131' || art.card.number === '289') && art.amberOnCard) {
      const take = Math.min(art.amberOnCard, remainSafe);
      art.amberOnCard -= take;
      remainSafe -= take;
    }
  }
  return { fromPool, fromSafe: chosenSafe };
}

/** Effective Crown Shard forge cost for `side` (default 6 + all continuous modifiers + scenario hooks). */
export function getForgeCost(state: BattleState, side: PlayerSide): number {
  const opp = state.players[otherSide(side)];
  let cost = (state.matchConfig?.baseForgeCost?.[side] ?? 6) + state.players[side].extraForgeCostNextTurn;

  // Opponent continuous cost increases
  for (const cr of opp.battleline) {
    if (cr.card.number === '193') cost += 1; // 抓攫干扰机
    if (cr.card.number === '361') cost += 1; // 魔壳蟹
    for (const up of cr.upgrades) {
      if (up.card.number === '210') cost += 2; // 干扰器背包
    }
  }
  // 023 方尖铁塔: +1 per damaged friendly Brobnar creature on opponent's board
  const obelisks = opp.artifacts.filter((a) => a.card.number === '023').length;
  if (obelisks > 0) {
    const damagedBrob = opp.battleline.filter((c) => c.card.houseId === 'brobnar' && c.damage > 0).length;
    cost += obelisks * damagedBrob;
  }

  // 154 泰坦型机工: while on a flank on EITHER board, ALL keys cost -1!
  for (const s of ['player', 'ai'] as const) {
    const bl = state.players[s].battleline;
    bl.forEach((cr, i) => {
      if (cr.card.number === '154' && isCreatureOnFlank(bl, i, cr)) cost -= 1;
    });
  }

  for (const hook of getActiveHooks(state)) {
    if (hook.modifyForgeCost) {
      cost = hook.modifyForgeCost(state, side, cost);
    }
  }

  return Math.max(0, cost);
}

/** Whether `side` currently has enough Æmber to forge a Crown Shard on their next Step 1 ("报将 / Check!"). */
export function isInCheck(state: BattleState, side: PlayerSide): boolean {
  const p = state.players[side];
  if (p.crowns >= getCrownsToWin(state, side) || p.skipForgeNextTurn) return false;
  if (p.artifacts.some((a) => a.card.number === '295')) return false; // 295 毒刺号 skips forge step
  return getSpendableForgeAmber(state, side) >= getForgeCost(state, side);
}

/**
 * Which Houses `side` is legally allowed to choose in Step 2:
 * - Official Glossary「控制」「选择势力」: includes your 3 identity houses PLUS the house of any permanent you currently control!
 * - Official Glossary「无法 VS 必须」: `无法` (094 弦爪魔) ALWAYS takes precedence over `必须` (093 深渊领主 / 055 控制弱者)!
 */
export function getEligibleHousesToChoose(state: BattleState, side: PlayerSide): HouseId[] {
  const p = state.players[side];
  const opp = state.players[otherSide(side)];

  // Base legal houses: 3 identity houses + any controlled permanent's house
  const poolSet = new Set<HouseId>(p.houses);
  for (const cr of p.battleline) poolSet.add(cr.card.houseId);
  for (const art of p.artifacts) poolSet.add(art.effectiveHouse ?? art.card.houseId);
  const allPossible = [...poolSet];

  // 094 弦爪魔 on opponent's board: locks chosen house(s) ("无法")
  const locked = new Set<HouseId>();
  for (const cr of opp.battleline) {
    if (cr.card.number === '094' && cr.lockedHouse) locked.add(cr.lockedHouse);
  }
  const unlocked = allPossible.filter((h) => !locked.has(h));
  if (unlocked.length === 0) return allPossible; // fallback if all locked

  // Collect "必须" requirements (093 深渊领主 -> dis, 055 控制弱者 -> forcedHouseThisTurn)
  // Per official rule: "无法" overrides "必须", so only honor forced houses that are NOT locked!
  const forcedList: HouseId[] = [];
  if (p.battleline.some((c) => c.card.number === '093') && unlocked.includes('dis')) {
    forcedList.push('dis');
  }
  if (p.forcedHouseThisTurn && unlocked.includes(p.forcedHouseThisTurn) && !forcedList.includes(p.forcedHouseThisTurn)) {
    forcedList.push(p.forcedHouseThisTurn);
  }
  if (forcedList.length > 0) return forcedList;

  return unlocked;
}

export function isOnFlank(battleline: readonly CreatureInPlay[], index: number): boolean {
  return index === 0 || index === battleline.length - 1;
}

function isCreatureOnFlank(battleline: readonly CreatureInPlay[], index: number, cr: CreatureInPlay): boolean {
  return Boolean(cr.tempFlankAndDrawReapThisTurn) || isOnFlank(battleline, index);
}

function getNeighbors(battleline: readonly CreatureInPlay[], cr: CreatureInPlay): CreatureInPlay[] {
  const idx = battleline.indexOf(cr);
  if (idx < 0) return [];
  const res: CreatureInPlay[] = [];
  if (battleline[idx - 1]) res.push(battleline[idx - 1]!);
  if (battleline[idx + 1]) res.push(battleline[idx + 1]!);
  return res;
}

export function getCreaturePower(state: BattleState, side: PlayerSide, cr: CreatureInPlay): number {
  const p = state.players[side];
  const opp = state.players[otherSide(side)];
  const idx = p.battleline.indexOf(cr);
  const onFlank = idx >= 0 && isCreatureOnFlank(p.battleline, idx, cr);

  let power = (cr.card.power ?? 0) + cr.powerCounters;

  // 020 战斗旗帜: all friendly creatures +1 power
  for (const art of p.artifacts) {
    if (art.card.number === '020') power += 1;
    // 235 圆桌: each friendly Knight +1 power
    if (art.card.number === '235' && cr.card.traits.includes('骑士')) power += 1;
  }
  // 038 峭壁之王 on opponent's board: enemy Brobnar creatures -2 power
  if (cr.card.houseId === 'brobnar') {
    for (const e of opp.battleline) {
      if (e.card.number === '038') power -= 2;
    }
  }
  // 203 伊兹利劫掠者: +1 power per Æmber on it
  if (cr.card.number === '203') power += cr.capturedAmber;
  // 259 坚毅骑士: +2 power while on flank
  if (cr.card.number === '259' && onFlank) power += 2;
  // 362 蘑菇人: +3 power per unforged key
  if (cr.card.number === '362') power += Math.max(0, getCrownsToWin(state, side) - p.crowns) * 3;
  // 364 尼弗女王: each other friendly Beast +1, each other friendly Niffle +1
  for (const ally of p.battleline) {
    if (ally.uid !== cr.uid && ally.card.number === '364') {
      if (cr.card.traits.includes('野兽')) power += 1;
      if (cr.card.traits.includes('尼弗')) power += 1;
    }
  }

  // Upgrades
  for (const up of cr.upgrades) {
    if (up.card.number === '050') power += 5; // 泰坦之血
    else if (up.card.number === '106') power += 2; // 烈焰环绕
    else if (up.card.number === '266' && onFlank) power += 2; // 肩部护甲
    else {
      const m = up.card.effect.match(/\+(\d+)\s*力量/);
      if (m) power += Number(m[1]);
    }
  }

  for (const hook of getActiveHooks(state)) {
    if (hook.modifyCreaturePower) {
      power = hook.modifyCreaturePower(state, side, cr, power);
    }
  }

  return Math.max(0, power);
}

export function getCreatureArmor(state: BattleState, side: PlayerSide, cr: CreatureInPlay): number {
  if (cr.armorRemovedThisTurn) return 0; // 070 赤热护甲
  const p = state.players[side];
  const idx = p.battleline.indexOf(cr);
  const onFlank = idx >= 0 && isCreatureOnFlank(p.battleline, idx, cr);

  let armor = cr.card.armor ?? 0;
  // 244 灰袍修道士: all friendly creatures +1 armor
  for (const ally of p.battleline) {
    if (ally.card.number === '244') armor += 1;
  }
  // 238 堤垒: neighbors +2 armor
  if (idx >= 0) {
    const left = p.battleline[idx - 1];
    const right = p.battleline[idx + 1];
    if (left && left.card.number === '238') armor += 2;
    if (right && right.card.number === '238') armor += 2;
  }
  // Upgrades
  for (const up of cr.upgrades) {
    if (up.card.number === '265') armor += 1; // 保护弱者
    else if (up.card.number === '266' && onFlank) armor += 2; // 肩部护甲
    else {
      const m = up.card.effect.match(/\+(\d+)\s*护甲/);
      if (m) armor += Number(m[1]);
    }
  }

  const knightArmorBoon = side === 'player' ? (state.matchConfig?.playerBoons?.knightsEnterArmored ?? 0) : 0;
  if (knightArmorBoon > 0 && (cr.card.houseId === 'sanctum' || cr.card.traits.includes('骑士'))) {
    armor += knightArmorBoon;
  }

  for (const hook of getActiveHooks(state)) {
    if (hook.modifyCreatureArmor) {
      armor = hook.modifyCreatureArmor(state, side, cr, armor);
    }
  }

  return Math.max(0, armor);
}

/** Human-readable names of this match's declared core boss creatures. */
export function describeBossCoreCreatures(
  traits: BattleMatchConfig['bossTraits'] | undefined,
): string {
  const numbers = traits?.coreCreatureNumbers ?? [];
  if (numbers.length === 0) return '本关指定的核心首领生物';
  return [...new Set(numbers.map((n) => getCardByNumber(n).name))].join('、');
}

/**
 * Whether `cr` is one of this stage's declared core boss creatures.
 * Power is irrelevant: only `bossTraits.coreCreatureNumbers` / `coreCreatureTraits` count.
 */
export function isBossCenterpieceCreature(state: BattleState, side: PlayerSide, cr: CreatureInPlay): boolean {
  if (side !== 'ai') return false;
  const traits = state.matchConfig?.bossTraits;
  if (!traits) return false;
  if (traits.coreCreatureNumbers?.includes(cr.card.number)) return true;
  const coreTraits = traits.coreCreatureTraits;
  if (coreTraits && coreTraits.some((tag) => cr.card.traits.includes(tag))) return true;
  return false;
}

/** Apply Stun to a creature, honoring `bossTraits.stunImmune` for AI Boss centerpiece creatures. */
export function stunCreature(state: BattleState, targetSide: PlayerSide, cr: CreatureInPlay): boolean {
  if (
    targetSide === 'ai' &&
    state.matchConfig?.bossTraits?.stunImmune &&
    isBossCenterpieceCreature(state, targetSide, cr)
  ) {
    addLog(state, targetSide, `首领霸体：免疫击晕！（「${cr.card.name}」）`, 'combat');
    return false;
  }
  if (!cr.stunned) {
    cr.stunned = true;
    state.fxQueue.push({ kind: 'stun-fx', side: targetSide, targetUid: cr.uid, mode: 'apply' });
  }
  return true;
}

function enforceBossStunImmunity(state: BattleState, stunBefore: Set<string>): void {
  if (!state.matchConfig?.bossTraits?.stunImmune) return;
  for (const cr of state.players.ai.battleline) {
    if (!stunBefore.has(cr.uid) && cr.stunned && isBossCenterpieceCreature(state, 'ai', cr)) {
      cr.stunned = false;
      addLog(state, 'ai', `首领霸体：免疫击晕！（「${cr.card.name}」）`, 'combat');
    }
  }
}

export function getRemainingArmor(state: BattleState, side: PlayerSide, cr: CreatureInPlay): number {
  return Math.max(0, getCreatureArmor(state, side, cr) - cr.armorUsed);
}

function emitVisualEvent(state: BattleState, evt: Omit<BattleVisualEvent, 'id'>): void {
  state.lastVisualEvent = { ...evt, id: state.nextVisualEventId++ };
}

export function canCreatureEnterMiddle(_card: KeyforgeCard): boolean {
  return false;
}

export function creatureKeywords(cr: CreatureInPlay, state?: BattleState, side?: PlayerSide): {
  taunt: boolean;
  elusive: boolean;
  skirmish: boolean;
  poison: boolean;
  assault: number;
  hazardous: number;
} {
  const combinedText = [cr.card.effect, ...cr.upgrades.map((u) => u.card.effect)].join('\n');
  let taunt = /(?:^|[。\n，；\s])嘲讽/.test(combinedText) || combinedText.includes('获得嘲讽');
  let elusive = /(?:^|[。\n，；\s])遁行/.test(combinedText) || combinedText.includes('获得遁行');
  let skirmish = Boolean(cr.tempSkirmishThisTurn) || /(?:^|[。\n，；\s])游击/.test(combinedText) || combinedText.includes('获得游击') || combinedText.includes('和游击');
  let poison = /(?:^|[。\n，；\s])剧毒/.test(combinedText) || combinedText.includes('获得剧毒');
  let assault = 0;
  let hazardous = 0;

  for (const m of combinedText.matchAll(/突袭\s*(\d+)/g)) assault += Number(m[1]);
  for (const m of combinedText.matchAll(/危[险害]\s*(\d+)/g)) hazardous += Number(m[1]);

  if (state && side) {
    const p = state.players[side];
    // 235 圆桌: friendly Knights gain Taunt
    if (cr.card.traits.includes('骑士') && p.artifacts.some((a) => a.card.number === '235')) taunt = true;
    // 355 哈喇喀: friendly flank creatures gain Skirmish
    const idx = p.battleline.indexOf(cr);
    if (idx >= 0 && isCreatureOnFlank(p.battleline, idx, cr) && p.battleline.some((c) => c.card.number === '355')) {
      skirmish = true;
    }
    // 188 小嗅嗅: all creatures lose Elusive this turn
    if (state.players.player.noElusiveThisTurn || state.players.ai.noElusiveThisTurn) {
      elusive = false;
    }
  }

  return { taunt, elusive, skirmish, poison, assault, hazardous };
}

export function creatureHasActionAbility(cr: CreatureInPlay): boolean {
  const h = getCardHandler(cr.card.number);
  if (h?.hasAction || h?.hasOmni) return true;
  return cr.upgrades.some((u) => {
    const uh = getCardHandler(u.card.number);
    return Boolean(uh?.hasAction || uh?.hasOmni);
  });
}

export function creatureHasOmni(cr: CreatureInPlay): boolean {
  const h = getCardHandler(cr.card.number);
  if (h?.hasOmni) return true;
  return cr.upgrades.some((u) => Boolean(getCardHandler(u.card.number)?.hasOmni));
}

export function artifactHasOmni(art: ArtifactInPlay): boolean {
  return Boolean(getCardHandler(art.card.number)?.hasOmni);
}

export function artifactHasActionAbility(art: ArtifactInPlay): boolean {
  const h = getCardHandler(art.card.number);
  return Boolean(h?.hasAction || h?.hasOmni);
}

function creatureBelongsToHouse(cr: CreatureInPlay, house: HouseId | null): boolean {
  if (!house) return false;
  if (cr.upgrades.some((u) => u.card.number === '157')) return true; // 157 实验疗法: belongs to ALL houses
  if (cr.tempHouseThisTurn === house) return true; // 209 脑干天线
  return cr.card.houseId === house;
}

function creatureBelongsToActiveHouse(state: BattleState, cr: CreatureInPlay): boolean {
  if (state.matchConfig?.ignoreHouseRestriction) return true;
  if (creatureBelongsToHouse(cr, state.activeHouse)) return true;
  if (state.matchConfig?.dualHousePerTurn && creatureBelongsToHouse(cr, state.secondaryActiveHouse ?? null)) return true;
  return false;
}

function artifactBelongsToHouse(art: ArtifactInPlay, house: HouseId | null): boolean {
  if (!house) return false;
  return (art.effectiveHouse ?? art.card.houseId) === house;
}

function artifactBelongsToActiveHouse(state: BattleState, art: ArtifactInPlay): boolean {
  if (state.matchConfig?.ignoreHouseRestriction) return true;
  if (artifactBelongsToHouse(art, state.activeHouse)) return true;
  if (state.matchConfig?.dualHousePerTurn && artifactBelongsToHouse(art, state.secondaryActiveHouse ?? null)) return true;
  return false;
}

/** Valid enemy creatures that can be targeted for a Fight (enforcing Taunt, 346 粗枝, 363 尼弗猿猴!). */
export function getEligibleFightTargets(
  state: BattleState,
  attackerSide: PlayerSide,
  attacker?: CreatureInPlay,
): CreatureInPlay[] {
  const oppSide = otherSide(attackerSide);
  const bl = state.players[oppSide].battleline;
  const ignoreTaunt = attacker?.card.number === '363'; // 363 尼弗猿猴 ignores Taunt & Elusive
  const onlyStunned = attacker?.card.number === '346'; // 346 粗枝 can only fight stunned creatures

  return bl.filter((cr, idx) => {
    if (onlyStunned && !cr.stunned) return false;
    if (ignoreTaunt) return true;
    if (creatureKeywords(cr, state, oppSide).taunt) return true;
    const left = bl[idx - 1];
    const right = bl[idx + 1];
    const protectedByLeft = left !== undefined && creatureKeywords(left, state, oppSide).taunt;
    const protectedByRight = right !== undefined && creatureKeywords(right, state, oppSide).taunt;
    return !protectedByLeft && !protectedByRight;
  });
}

function allCreatures(state: BattleState): CreatureInPlay[] {
  return [...state.players.player.battleline, ...state.players.ai.battleline];
}

function allArtifacts(state: BattleState): ArtifactInPlay[] {
  return [...state.players.player.artifacts, ...state.players.ai.artifacts];
}

function findCreature(state: BattleState, uid: string): { side: PlayerSide; creature: CreatureInPlay; index: number } | null {
  for (const side of ['player', 'ai'] as const) {
    const idx = state.players[side].battleline.findIndex((c) => c.uid === uid);
    if (idx >= 0) return { side, creature: state.players[side].battleline[idx]!, index: idx };
  }
  return null;
}

function findArtifact(state: BattleState, uid: string): { side: PlayerSide; artifact: ArtifactInPlay; index: number } | null {
  for (const side of ['player', 'ai'] as const) {
    const idx = state.players[side].artifacts.findIndex((a) => a.uid === uid);
    if (idx >= 0) return { side, artifact: state.players[side].artifacts[idx]!, index: idx };
  }
  return null;
}

/** Draw `count` cards for `side`, reshuffling discard if deck runs out. */
export function drawCards(state: BattleState, side: PlayerSide, count: number): number {
  const p = state.players[side];
  let drawn = 0;
  for (let i = 0; i < count; i++) {
    if (p.deck.length === 0) {
      if (p.discard.length === 0) break;
      p.deck.push(...p.discard.splice(0, p.discard.length));
      shuffle(p.deck);
      state.fxQueue.push({ kind: 'deck-shuffle-fx', side, reason: '弃牌堆重组洗牌' });
      addLog(state, side, `${sideLabel(side)}牌库抽空，将弃牌堆洗混重组成新牌库。`, 'info');
    }
    const card = p.deck.pop();
    if (!card) break;
    p.hand.push(card);
    drawn += 1;
  }
  if (drawn > 0 && state.phase !== 'mulligan') {
    state.fxQueue.push({ kind: 'draw-cards', side, count: drawn });
  }
  return drawn;
}

/** Deal a scripted batch of tutorial cards directly into the player's hand with friendly story log & draw FX. */
export function grantTutorialCardsToHand(state: BattleState, cardNumbers: readonly string[]): void {
  if (cardNumbers.length === 0) return;
  const p = state.players.player;
  const names: string[] = [];
  for (const num of cardNumbers) {
    const inst: CardInstance = {
      uid: nextUid(state, 'tut'),
      card: getCardByNumber(num),
      owner: 'player',
    };
    p.hand.push(inst);
    names.push(`「${inst.card.name}」`);
  }
  state.fxQueue.push({ kind: 'draw-cards', side: 'player', count: cardNumbers.length });
  addLog(state, 'player', `✨ 剧情援军送达手牌：${names.join('、')}！`, 'info');
}

function gainAmber(
  state: BattleState,
  side: PlayerSide,
  amount: number,
  reason?: string,
  fxOpts?: { fromKind?: 'card-play' | 'reap' | 'steal' | 'effect'; sourceUid?: string },
): number {
  let adjusted = amount;
  const source = fxOpts?.fromKind ?? reason ?? 'effect';
  for (const hook of getActiveHooks(state)) {
    if (hook.modifyAmberGain) {
      adjusted = hook.modifyAmberGain(state, side, adjusted, source);
    }
  }
  if (adjusted <= 0) return 0;
  // 192 以太蜘蛛 on OPPONENT'S board: any Æmber that would be added to your pool is instead captured by Ether Spider!
  const oppSide = otherSide(side);
  const spider = state.players[oppSide].battleline.find((c) => c.card.number === '192');
  if (spider) {
    spider.capturedAmber += adjusted;
    state.fxQueue.push({ kind: 'amber-capture', fromSide: side, toSide: oppSide, targetUid: spider.uid, amount: adjusted });
    addLog(state, oppSide, `「以太蜘蛛」截获了本应属于${sideLabel(side)}的 ${adjusted} 琥珀！`, 'amber');
    return 0;
  }
  state.players[side].amber += adjusted;
  if (side === 'player') {
    const stats = ensureMatchStats(state);
    stats.amberGainedThisTurn += adjusted;
    stats.maxAmberInSingleTurn = Math.max(stats.maxAmberInSingleTurn, stats.amberGainedThisTurn);
  }
  state.fxQueue.push({
    kind: 'amber-gain',
    toSide: side,
    amount: adjusted,
    fromKind: fxOpts?.fromKind ?? 'effect',
    sourceUid: fxOpts?.sourceUid,
  });
  if (reason) addLog(state, side, `${sideLabel(side)}${reason}，获得 ${adjusted} 琥珀。`, 'amber');
  return adjusted;
}

function loseAmber(state: BattleState, side: PlayerSide, amount: number): number {
  const actual = Math.min(state.players[side].amber, Math.max(0, amount));
  state.players[side].amber -= actual;
  if (actual > 0) {
    state.fxQueue.push({ kind: 'amber-lose', side, amount: actual, reason: 'lose' });
  }
  return actual;
}

function stealAmber(state: BattleState, thiefSide: PlayerSide, amount: number): number {
  const victimSide = otherSide(thiefSide);
  // 261 秘库护使: your Æmber cannot be stolen!
  if (state.players[victimSide].battleline.some((c) => c.card.number === '261')) {
    addLog(state, victimSide, `「秘库护使」守护了${sideLabel(victimSide)}琥珀，阻止了窃取！`, 'info');
    return 0;
  }
  let cappedAmount = Math.max(0, amount);
  const bossStealCap = victimSide === 'ai' ? state.matchConfig?.bossTraits?.maxStealPerTurn : undefined;
  if (bossStealCap !== undefined && bossStealCap >= 0) {
    if (!state.customState) state.customState = {};
    const stolenSoFar = Number(state.customState.stolenFromBossThisTurn ?? 0);
    const remaining = Math.max(0, bossStealCap - stolenSoFar);
    if (remaining <= 0) {
      addLog(state, victimSide, `首领宝库护印生效：本回合最多窃取 ${bossStealCap} 琥珀！`, 'amber');
      return 0;
    }
    cappedAmount = Math.min(cappedAmount, remaining);
  }
  const actual = Math.min(state.players[victimSide].amber, cappedAmount);
  if (actual > 0) {
    if (bossStealCap !== undefined && bossStealCap >= 0) {
      if (!state.customState) state.customState = {};
      state.customState.stolenFromBossThisTurn = Number(state.customState.stolenFromBossThisTurn ?? 0) + actual;
    }
    state.players[victimSide].amber -= actual;
    state.fxQueue.push({ kind: 'amber-lose', side: victimSide, amount: actual, reason: 'steal' });
    // Respect 192 以太蜘蛛 on victim's board if any
    const spider = state.players[victimSide].battleline.find((c) => c.card.number === '192');
    if (spider) {
      spider.capturedAmber += actual;
      state.fxQueue.push({ kind: 'amber-capture', fromSide: thiefSide, toSide: victimSide, targetUid: spider.uid, amount: actual });
      addLog(state, victimSide, `「以太蜘蛛」拦截了${sideLabel(thiefSide)}窃取的 ${actual} 琥珀！`, 'amber');
    } else {
      state.players[thiefSide].amber += actual;
      if (thiefSide === 'player') {
        const stats = ensureMatchStats(state);
        stats.amberStolen += actual;
        stats.amberGainedThisTurn += actual;
        stats.maxAmberInSingleTurn = Math.max(stats.maxAmberInSingleTurn, stats.amberGainedThisTurn);
      }
      state.fxQueue.push({ kind: 'amber-gain', toSide: thiefSide, amount: actual, fromKind: 'steal' });
      addLog(state, thiefSide, `${sideLabel(thiefSide)}从${sideLabel(victimSide)}处窃取了 ${actual} 琥珀。`, 'amber');
    }
  }
  return actual;
}

function captureAmber(
  state: BattleState,
  captorSide: PlayerSide,
  cr: CreatureInPlay,
  amount: number,
  fromSide?: PlayerSide,
): number {
  const victimSide = fromSide ?? otherSide(captorSide);
  const actual = Math.min(state.players[victimSide].amber, Math.max(0, amount));
  if (actual > 0) {
    state.players[victimSide].amber -= actual;
    cr.capturedAmber += actual;
    if (captorSide === 'player' && victimSide === 'ai') {
      ensureMatchStats(state).amberCaptured += actual;
    }
    state.fxQueue.push({ kind: 'amber-capture', fromSide: victimSide, toSide: captorSide, targetUid: cr.uid, amount: actual });
    addLog(state, captorSide, `「${cr.card.name}」抢占了${sideLabel(victimSide)}的 ${actual} 琥珀。`, 'amber');
  }
  return actual;
}

function gainChains(state: BattleState, side: PlayerSide, amount: number): void {
  const p = state.players[side];
  const before = p.chains;
  p.chains = Math.min(24, p.chains + amount);
  if (side === 'player') {
    const stats = ensureMatchStats(state);
    stats.maxChainsHeld = Math.max(stats.maxChainsHeld, p.chains);
  }
  if (p.chains > before) {
    state.fxQueue.push({ kind: 'chain-fx', side, delta: p.chains - before });
  }
  addLog(state, side, `${sideLabel(side)}获得 ${amount} 层枷锁（当前 ${p.chains} 层）。`, 'info');
}

function discardRandomHandCard(state: BattleState, side: PlayerSide): CardInstance | null {
  const p = state.players[side];
  if (p.hand.length === 0) return null;
  const idx = Math.floor(Math.random() * p.hand.length);
  const [removed] = p.hand.splice(idx, 1);
  if (!removed) return null;
  p.discard.push(removed);
  state.fxQueue.push({
    kind: 'zone-fly',
    fromSide: side,
    toSide: side,
    fromZone: 'hand',
    cardNumber: removed.card.number,
    cardName: removed.card.name,
    dest: 'discard',
    detail: '随机弃牌',
  });
  addLog(state, side, `${sideLabel(side)}随机弃掉了手牌「${removed.card.name}」。`, 'info');
  return removed;
}

function notifyAnyCreatureDestroyed(
  state: BattleState,
  ownerSide: PlayerSide,
  cr: CreatureInPlay,
  killerSide?: PlayerSide,
  inFight?: boolean,
): void {
  const stats = ensureMatchStats(state);
  if (ownerSide === 'ai') {
    stats.enemiesDestroyed += 1;
    if (inFight && killerSide === 'player') {
      stats.enemiesDestroyedInFight += 1;
    }
    const hadArmor = getCreatureArmor(state, 'ai', cr) > 0;
    const hadTaunt = creatureKeywords(cr, state, 'ai').taunt;
    if (hadArmor || hadTaunt) {
      stats.enemyArmoredOrTauntDestroyed += 1;
    }
  } else {
    stats.friendlyCreaturesLost += 1;
  }

  const oppOfDead = otherSide(ownerSide);
  // 080 攫魂车 (either player controls): owner of destroyed creature gains 1 Æmber
  for (const s of ['player', 'ai'] as const) {
    const soulSnatchers = state.players[s].artifacts.filter((a) => a.card.number === '080').length;
    if (soulSnatchers > 0) gainAmber(state, ownerSide, soulSnatchers, '「攫魂车」灵魂收割');
  }
  // 103 鸿毛鬼 (on either board): opponent of destroyed creature gains 1 Æmber
  for (const s of ['player', 'ai'] as const) {
    const shaffles = state.players[s].battleline.filter((c) => c.card.number === '103').length;
    if (shaffles > 0) gainAmber(state, oppOfDead, shaffles, '「鸿毛鬼」响应摧毁');
  }
  // 010 搜刮尸体 / 041 地精搜刮者 on active player's turn when an enemy creature is destroyed
  if (ownerSide !== state.activeSide) {
    const activeP = state.players[state.activeSide];
    dispatchTurnEffectsOnEnemyDestroyed(turnEffectHooks, state, state.activeSide);
    // 025 颅骨堆 on active player's board: 1 friendly creature captures 1 Æmber
    const skullPiles = activeP.artifacts.filter((a) => a.card.number === '025').length;
    if (skullPiles > 0 && activeP.battleline.length > 0) {
      for (let i = 0; i < skullPiles; i++) {
        captureAmber(state, state.activeSide, activeP.battleline[0]!, 1);
      }
    }
    if (inFight && killerSide === state.activeSide) {
      activeP.enemyCreaturesDestroyedInFightThisTurn += 1;
    }
  }
  for (const hook of getActiveHooks(state)) {
    if (hook.onCreatureDestroyed) {
      hook.onCreatureDestroyed(engineApi, state, ownerSide, cr, killerSide);
    }
  }
  evaluateCustomOutcome(state);
}

function removeCreatureFromPlay(
  state: BattleState,
  targetSide: PlayerSide,
  cr: CreatureInPlay,
  destination: 'discard' | 'hand' | 'deck-top' | 'deck-shuffle' | 'purge' | 'archive',
  options?: { killerSide?: PlayerSide; inFight?: boolean; archiveToSide?: PlayerSide },
): void {
  const p = state.players[targetSide];
  const idx = p.battleline.indexOf(cr);
  if (idx < 0) return;

  // Boss rule-breaker: wipeDamageCap protects AI Boss centerpiece creatures from instant board wipes (#059/#007/#229/#074)
  const wipeCap = state.matchConfig?.bossTraits?.wipeDamageCap;
  if (
    activeWipeEffectCard !== null &&
    destination === 'discard' &&
    wipeCap !== undefined &&
    wipeCap > 0 &&
    targetSide === 'ai' &&
    isBossCenterpieceCreature(state, targetSide, cr)
  ) {
    addLog(
      state,
      targetSide,
      `首领结界抵御了毁灭冲击！「${cr.card.name}」改为承受 ${wipeCap} 点伤害！`,
      'combat',
    );
    const savedWipe = activeWipeEffectCard;
    activeWipeEffectCard = null;
    try {
      dealDamageToCreature(state, targetSide, cr, wipeCap, { killerSide: options?.killerSide });
    } finally {
      activeWipeEffectCard = savedWipe;
    }
    return;
  }

  // Trigger Destroyed: abilities BEFORE removal when heading to discard or purge-by-damage!
  if (destination === 'discard') {
    // Check upgrade replacement effects first (e.g. 263 末世披风 saves creature! 051 凤凰之心, 208 生物基质备份)
    for (const up of [...cr.upgrades]) {
      const uh = getCardHandler(up.card.number);
      if (uh?.onDestroyed) {
        const replaced = uh.onDestroyed(engineApi, state, targetSide, cr);
        if (replaced) {
          if (!state.players[targetSide].battleline.includes(cr)) {
            notifyAnyCreatureDestroyed(state, targetSide, cr, options?.killerSide, options?.inFight);
          }
          return;
        }
      }
    }
    const ch = getCardHandler(cr.card.number);
    if (ch?.onDestroyed) {
      const replaced = ch.onDestroyed(engineApi, state, targetSide, cr);
      if (replaced) {
        notifyAnyCreatureDestroyed(state, targetSide, cr, options?.killerSide, options?.inFight);
        return;
      }
    }
  }

  // Re-check index after Destroyed hooks
  const curIdx = p.battleline.indexOf(cr);
  if (curIdx < 0) return;

  // 072 歼灭仪式: creatures going to discard from play are purged instead!
  const hasAnnihilationRitual =
    state.players.player.artifacts.some((a) => a.card.number === '072') ||
    state.players.ai.artifacts.some((a) => a.card.number === '072');
  const finalDest = destination === 'discard' && hasAnnihilationRitual ? 'purge' : destination;

  if (finalDest === 'purge') {
    state.fxQueue.push({
      kind: 'purge-vortex',
      side: targetSide,
      targetUid: cr.uid,
      cardNumber: cr.card.number,
      rarity: cr.card.rarity,
    });
  } else if (finalDest === 'discard') {
    state.fxQueue.push({
      kind: 'destroy',
      targetUid: cr.uid,
      targetSide,
      cardNumber: cr.card.number,
      rarity: cr.card.rarity,
    });
  } else {
    const destSide = finalDest === 'archive' ? (options?.archiveToSide ?? cr.owner) : cr.owner;
    state.fxQueue.push({
      kind: 'zone-fly',
      fromSide: targetSide,
      toSide: destSide,
      fromUid: cr.uid,
      fromZone: 'board',
      cardNumber: cr.card.number,
      cardName: cr.card.name,
      dest: finalDest === 'deck-top' || finalDest === 'deck-shuffle' ? 'deck' : finalDest,
      detail: finalDest === 'deck-shuffle' ? '洗入牌库' : finalDest === 'deck-top' ? '放回牌库顶' : undefined,
    });
  }

  // Return captured Æmber to opponent of controller
  if (cr.capturedAmber > 0) {
    const oppSide = otherSide(targetSide);
    const recovered = cr.capturedAmber;
    state.players[oppSide].amber += recovered;
    if (oppSide === 'player') {
      const stats = ensureMatchStats(state);
      stats.capturedAmberRecovered += recovered;
      stats.amberGainedThisTurn += recovered;
      stats.maxAmberInSingleTurn = Math.max(stats.maxAmberInSingleTurn, stats.amberGainedThisTurn);
    }
    state.fxQueue.push({ kind: 'amber-gain', toSide: oppSide, amount: recovered, fromKind: 'effect', sourceUid: cr.uid });
    addLog(state, oppSide, `「${cr.card.name}」离场，其上抢占的 ${recovered} 琥珀归还给${sideLabel(oppSide)}。`, 'amber');
    cr.capturedAmber = 0;
  }

  // Remove from battleline
  p.battleline.splice(curIdx, 1);

  // Upgrades go to their owners' discard piles
  for (const up of cr.upgrades) {
    state.players[up.owner].discard.push({ uid: up.uid, card: up.card, owner: up.owner });
  }
  cr.upgrades = [];

  const inst: CardInstance = { uid: cr.uid, card: cr.card, owner: cr.owner };
  const ownerP = state.players[cr.owner];
  if (finalDest === 'discard') ownerP.discard.push(inst);
  else if (finalDest === 'hand') ownerP.hand.push(inst);
  else if (finalDest === 'deck-top') ownerP.deck.push(inst);
  else if (finalDest === 'deck-shuffle') {
    ownerP.deck.push(inst);
    shuffle(ownerP.deck);
    state.fxQueue.push({ kind: 'deck-shuffle-fx', side: cr.owner, reason: '洗回牌库' });
  }
  else if (finalDest === 'purge') ownerP.purged.push(inst);
  else if (finalDest === 'archive') {
    const arcSide = options?.archiveToSide ?? cr.owner;
    state.players[arcSide].archive.push(inst);
    if (arcSide !== cr.owner) {
      state.players[arcSide].archiveForeignOwners = {
        ...(state.players[arcSide].archiveForeignOwners ?? {}),
        [inst.uid]: cr.owner,
      };
    }
  }

  // Trigger Leaves Play hooks (303 老鼠麦格达, 143 哈兰·心锁)
  const lh = getCardHandler(cr.card.number);
  if (lh?.onLeavesPlay) lh.onLeavesPlay(engineApi, state, targetSide, cr.uid);

  if (destination === 'discard' || destination === 'purge') {
    notifyAnyCreatureDestroyed(state, targetSide, cr, options?.killerSide, options?.inFight);
  }
}

function removeArtifactFromPlay(
  state: BattleState,
  targetSide: PlayerSide,
  art: ArtifactInPlay,
  destination: 'discard' | 'hand' | 'deck-top' | 'purge' | 'archive',
): void {
  const p = state.players[targetSide];
  const idx = p.artifacts.indexOf(art);
  if (idx < 0) return;

  // Leaves play hook BEFORE splicing (132 斯潘格勒之盒 reads storedCards)
  const lh = getCardHandler(art.card.number);
  if (lh?.onLeavesPlay) lh.onLeavesPlay(engineApi, state, targetSide, art.uid);

  if (targetSide === 'ai' && (destination === 'discard' || destination === 'purge')) {
    ensureMatchStats(state).enemyArtifactsDestroyed += 1;
  }

  p.artifacts.splice(idx, 1);

  const inst: CardInstance = { uid: art.uid, card: art.card, owner: art.owner };
  const ownerP = state.players[art.owner];
  if (destination === 'discard') {
    ownerP.discard.push(inst);
    state.fxQueue.push({
      kind: 'destroy',
      targetSide,
      targetUid: art.uid,
      cardNumber: art.card.number,
      rarity: art.card.rarity,
    });
  } else if (destination === 'hand') {
    ownerP.hand.push(inst);
    state.fxQueue.push({ kind: 'zone-fly', fromSide: targetSide, toSide: art.owner, fromUid: art.uid, fromZone: 'board', cardNumber: art.card.number, cardName: art.card.name, dest: 'hand' });
  } else if (destination === 'deck-top') {
    ownerP.deck.push(inst);
    state.fxQueue.push({ kind: 'zone-fly', fromSide: targetSide, toSide: art.owner, fromUid: art.uid, fromZone: 'board', cardNumber: art.card.number, cardName: art.card.name, dest: 'deck', detail: '放回牌库顶' });
  } else if (destination === 'purge') {
    ownerP.purged.push(inst);
    state.fxQueue.push({ kind: 'purge-vortex', side: targetSide, targetUid: art.uid, cardNumber: art.card.number, rarity: art.card.rarity });
  } else if (destination === 'archive') {
    ownerP.archive.push(inst);
    state.fxQueue.push({ kind: 'zone-fly', fromSide: targetSide, toSide: art.owner, fromUid: art.uid, fromZone: 'board', cardNumber: art.card.number, cardName: art.card.name, dest: 'archive' });
  }
}

/** Apply damage with immunity, 310 自我之影 redirection, armor absorption, and destruction. */
function dealDamageToCreature(
  state: BattleState,
  targetSide: PlayerSide,
  cr: CreatureInPlay,
  rawAmount: number,
  options?: { ignoreArmor?: boolean; purgeIfDestroyed?: boolean; killerSide?: PlayerSide; inFight?: boolean },
): { dealt: number; destroyed: boolean } {
  if (rawAmount <= 0) return { dealt: 0, destroyed: false };

  // 225 正义护盾 / 234 无敌药剂 / 254 防护者特里克斯: cannot be dealt damage this turn!
  if (state.players[targetSide].shieldOfJusticeActive || cr.invulnerableThisTurn) {
    state.fxQueue.push({
      kind: 'damage',
      targetUid: cr.uid,
      targetSide,
      targetName: cr.card.name,
      dealt: 0,
      blocked: rawAmount,
      shieldImmune: true,
      destroyed: false,
    });
    addLog(state, targetSide, `「${cr.card.name}」受护盾庇护，免疫本次 ${rawAmount} 点伤害！`, 'info');
    return { dealt: 0, destroyed: false };
  }

  // Official FAQ (p.31 护甲): armor prevents damage on the target FIRST, then remaining actual damage redirects to adjacent 310 自我之影!
  const armorLeft = options?.ignoreArmor ? 0 : getRemainingArmor(state, targetSide, cr);
  const blocked = Math.min(armorLeft, rawAmount);
  cr.armorUsed += blocked;
  const dealt = rawAmount - blocked;

  if (dealt > 0 && cr.card.number !== '310' && !cr.card.traits.includes('鬼灵')) {
    const nbs = getNeighbors(state.players[targetSide].battleline, cr);
    const shadowSelf = nbs.find((nb) => nb.card.number === '310');
    if (shadowSelf) {
      if (blocked > 0) {
        addLog(state, targetSide, `「${cr.card.name}」护甲抵挡 ${blocked} 点后，剩余 ${dealt} 点伤害改由「自我之影」承受！`, 'combat');
      } else {
        addLog(state, targetSide, `「自我之影」替相邻生物「${cr.card.name}」承受了 ${dealt} 点伤害！`, 'combat');
      }
      return dealDamageToCreature(state, targetSide, shadowSelf, dealt, { ...options, ignoreArmor: true });
    }
  }

  cr.damage += dealt;

  const power = getCreaturePower(state, targetSide, cr);
  const destroyed = cr.damage >= power;

  state.fxQueue.push({
    kind: 'damage',
    targetUid: cr.uid,
    targetSide,
    targetName: cr.card.name,
    dealt,
    blocked,
    destroyed,
  });

  if (destroyed) {
    addLog(
      state,
      targetSide,
      `「${cr.card.name}」受到 ${dealt} 点伤害${blocked > 0 ? `（护甲抵挡 ${blocked}）` : ''}并被摧毁！`,
      'combat',
    );
    removeCreatureFromPlay(state, targetSide, cr, options?.purgeIfDestroyed ? 'purge' : 'discard', {
      killerSide: options?.killerSide,
      inFight: options?.inFight,
    });
    return { dealt, destroyed: true };
  }
  if (dealt > 0 || blocked > 0) {
    addLog(
      state,
      targetSide,
      `「${cr.card.name}」受到 ${dealt} 点伤害${blocked > 0 ? `（护甲抵挡 ${blocked}）` : ''}（剩余生命 ${power - cr.damage}/${power}）。`,
      'combat',
    );
  }
  return { dealt, destroyed: false };
}

function healCreature(cr: CreatureInPlay, maxAmount: number, state?: BattleState, side?: PlayerSide): number {
  const healed = Math.min(cr.damage, Math.max(0, maxAmount));
  cr.damage -= healed;
  if (healed > 0 && state && side) {
    if (side === 'player') {
      ensureMatchStats(state).damageHealed += healed;
    }
    state.fxQueue.push({ kind: 'heal', targetUid: cr.uid, targetSide: side, amount: healed });
    for (const hook of getActiveHooks(state)) {
      if (hook.onCreatureHealed) {
        hook.onCreatureHealed(engineApi, state, side, cr, healed);
      }
    }
  }
  return healed;
}

export { canSatisfyRuleOfSix, getRuleOfSixCount, RULE_OF_SIX_LIMIT } from './rule-of-six.ts';

export function isBlockedByFirstTurnRule(state: BattleState): boolean {
  if (state.matchConfig?.disableFirstTurnRule) return false;
  return state.turn === 1 && state.activeSide === state.firstPlayer && state.turn1CardsPlayedOrDiscarded >= 1;
}

/**
 * Single authoritative "Cannot > Must / May / Permission" (无法优先于必须/可以/许可权)
 * play-restriction guard shared by BOTH normal hand plays (`canPlayHandCard`) and
 * direct/effect-driven plays (`commitPlayHandCard` / `playCardDirectly`: e.g. Wild Wormhole,
 * Chaos Portal, Sacrificial Altar, Masterplan).
 *
 * Returns a Chinese reason string when a "Cannot" rule forbids playing `cardInst`, or `null` if allowed.
 */
export function getCannotPlayCardReason(
  state: BattleState,
  side: PlayerSide,
  cardInst: CardInstance,
): string | null {
  const p = state.players[side];
  const opp = state.players[otherSide(side)];

  if (!canSatisfyRuleOfSix(state, cardInst.card.name)) {
    return `受「六次规则」限制，本回合无法第 7 次打出「${cardInst.card.name}」！`;
  }
  if (p.cantPlayMoreCardsThisTurn) {
    return `受「藏宝地图」限制，本回合无法再打出「${cardInst.card.name}」！`;
  }
  // 085 余烬小鬼 on opponent's board: opponent cannot play more than 2 cards per turn
  if (opp.battleline.some((c) => c.card.number === '085') && p.cardsPlayedThisTurn >= 2) {
    return `受敌方「余烬小鬼」限制（无法优先于许可），本回合无法打出第 3 张牌「${cardInst.card.name}」！`;
  }
  if (cardInst.card.type === '行动' && p.cantPlayActionsThisTurn) {
    return `受「扰频风暴」限制，本回合无法打出行动牌「${cardInst.card.name}」！`;
  }
  if (cardInst.card.type === '生物') {
    if (p.cantPlayCreaturesThisTurn) {
      return `受「生灵结界」限制，本回合无法打出生物牌「${cardInst.card.name}」！`;
    }
    if (p.battleline.some((c) => c.card.number === '194')) {
      return `受「格罗米德」限制，无法打出生物牌「${cardInst.card.name}」！`;
    }
    const blLimit = getBattlelineLimit(state, side);
    if (blLimit <= 0 || (p.battleline.length >= blLimit && !state.matchConfig?.overflowBounceFlank)) {
      return `战线已达上限，无法打出生物牌「${cardInst.card.name}」！`;
    }
  }
  if (cardInst.card.type === '神器') {
    // 285 海关 on opponent's board: must pay 1 Æmber to play an artifact
    if (opp.artifacts.some((a) => a.card.number === '285') && p.amber < 1) {
      return `受敌方「海关」限制，琥珀不足无法打出神器「${cardInst.card.name}」！`;
    }
  }
  if (cardInst.card.type === '升级') {
    const anyCreature = state.players.player.battleline.length + state.players.ai.battleline.length > 0;
    if (!anyCreature) {
      return `场上没有生物，无法打出升级牌「${cardInst.card.name}」！`;
    }
  }
  // Per-card canPlay check (037 凯里菲巨龙 >=7 Æmber, 104 真祖魔 >=3 Æmber)
  const h = getCardHandler(cardInst.card.number);
  if (h?.canPlay && !h.canPlay(engineApi, state, side, cardInst)) {
    return `未满足「${cardInst.card.name}」的打出条件，无法打出！`;
  }
  return null;
}

/** Can `side` currently play this hand card? Enforces ALL KeyForge & 370-card play restrictions + off-house exceptions! */
export function canPlayHandCard(state: BattleState, side: PlayerSide, cardInst: CardInstance): boolean {
  if (state.phase !== 'main' || state.activeSide !== side || state.pending !== null) return false;
  const p = state.players[side];

  if (isBlockedByFirstTurnRule(state)) return false;
  if (getCannotPlayCardReason(state, side, cardInst) !== null) return false;

  // House check (including ignoreHouseRestriction, dualHousePerTurn, 117 相位变换 & 347 荒野森巫 off-house exceptions!)
  const matchesHouse = Boolean(state.matchConfig?.ignoreHouseRestriction) || isHouseActive(state, cardInst.card.houseId);
  const canPhaseShift = p.phaseShiftRemaining > 0 && cardInst.card.houseId !== 'logos';
  const canWildsWitch =
    !isHouseActive(state, 'untamed') &&
    cardInst.card.houseId === 'untamed' &&
    !p.witchOfWildsUsedThisTurn &&
    p.battleline.some((c) => c.card.number === '347');
  if (!matchesHouse && !canPhaseShift && !canWildsWitch) return false;

  return true;
}

export function canDiscardHandCard(state: BattleState, side: PlayerSide, cardInst: CardInstance): boolean {
  if (state.phase !== 'main' || state.activeSide !== side || state.pending !== null) return false;
  if (!state.matchConfig?.ignoreHouseRestriction && !isHouseActive(state, cardInst.card.houseId)) return false;
  if (isBlockedByFirstTurnRule(state)) return false;
  return true;
}

function creatureCanPassBaseUseChecks(state: BattleState, side: PlayerSide, cr: CreatureInPlay): boolean {
  if (state.phase !== 'main' || state.activeSide !== side || state.pending !== null) return false;
  const p = state.players[side];
  if (p.cantUseCardsThisTurn) return false; // 152 时间跃迁猪
  if (cr.exhausted) return false;
  if (!canSatisfyRuleOfSix(state, cr.card.name)) return false;
  // 354 巨型树懒: cannot be used unless you discarded an Untamed card this turn
  if (cr.card.number === '354' && !p.discardedUntamedThisTurn) return false;
  return true;
}

/** True when `cr` has full usability permission (Reap, Fight, and Action) this turn. */
function creatureHasFullUsePermission(state: BattleState, side: PlayerSide, cr: CreatureInPlay): boolean {
  const p = state.players[side];
  return (
    creatureBelongsToActiveHouse(state, cr) ||
    Boolean(cr.tempUsableThisTurn) ||
    cr.card.number === '302' || // 小刀麦克
    cr.upgrades.some((u) => u.card.number === '264') || // 狂徒罩衣
    (cr.card.houseId === 'mars' && p.marsUsableRemaining > 0) ||
    (cr.card.houseId === 'sanctum' && p.sanctumUsableThisTurn) ||
    (cr.card.houseId === 'untamed' && p.untamedUsableThisTurn)
  );
}

/** True when `cr` has fight-only off-house permission this turn (047 / 004 / 008 / 249). */
function creatureHasFightOnlyPermission(state: BattleState, side: PlayerSide, cr: CreatureInPlay): boolean {
  const p = state.players[side];
  return (
    cr.card.number === '047' || // 不倦的克罗凯格 (fight-only, cannot reap)
    p.warHorsemanActive ||
    p.fightAllowedHousesThisTurn.includes(cr.card.houseId)
  );
}

export function canUseCreature(state: BattleState, side: PlayerSide, cr: CreatureInPlay): boolean {
  if (!creatureCanPassBaseUseChecks(state, side, cr)) return false;
  if (creatureHasFullUsePermission(state, side, cr)) return true;
  // Omni (万能) permits ONLY using the Omni ability (or removing Stun via Omni) on off-house turns!
  if (creatureHasOmni(cr)) return true;
  const p = state.players[side];
  if (creatureHasFightOnlyPermission(state, side, cr)) {
    if (cr.stunned) return true;
    if (!p.cantFightThisTurn && getEligibleFightTargets(state, side, cr).length > 0) return true;
  }
  return false;
}

/** True ONLY when `cr` can Reap this turn (Omni alone does NOT grant off-house Reap!). */
export function canCreatureReap(state: BattleState, side: PlayerSide, cr: CreatureInPlay): boolean {
  if (!creatureCanPassBaseUseChecks(state, side, cr)) return false;
  if (cr.stunned) return false;
  if (cr.card.number === '047') return false; // 047 不倦的克罗凯格 cannot reap
  return creatureHasFullUsePermission(state, side, cr);
}

/** True when `cr` can activate its Action: or Omni: ability (Omni works off-house; Action requires full usability). */
export function canCreatureAction(state: BattleState, side: PlayerSide, cr: CreatureInPlay): boolean {
  if (!creatureCanPassBaseUseChecks(state, side, cr)) return false;
  if (cr.stunned) return false;
  if (!creatureHasActionAbility(cr)) return false;
  if (creatureHasOmni(cr)) return true;
  return creatureHasFullUsePermission(state, side, cr);
}

/** True ONLY when `cr` can Fight this turn (Omni alone does NOT grant off-house Fight!). */
export function canCreatureFight(state: BattleState, side: PlayerSide, cr: CreatureInPlay): boolean {
  if (!creatureCanPassBaseUseChecks(state, side, cr)) return false;
  if (state.players[side].cantFightThisTurn) return false;
  if (cr.stunned) return false;
  if (!creatureHasFullUsePermission(state, side, cr) && !creatureHasFightOnlyPermission(state, side, cr)) {
    return false;
  }
  return getEligibleFightTargets(state, side, cr).length > 0;
}

export function canUseArtifact(state: BattleState, side: PlayerSide, art: ArtifactInPlay): boolean {
  if (state.phase !== 'main' || state.activeSide !== side || state.pending !== null) return false;
  const p = state.players[side];
  const opp = state.players[otherSide(side)];
  if (p.cantUseCardsThisTurn) return false;
  if (art.exhausted) return false;
  if (!artifactHasActionAbility(art)) return false;
  if (!canSatisfyRuleOfSix(state, art.card.name)) return false;
  // 100 触手魔 on opponent's board: must pay 1 Æmber to use an artifact
  if (opp.battleline.some((c) => c.card.number === '100') && p.amber < 1) return false;

  if (artifactHasOmni(art)) return true;
  if (artifactBelongsToActiveHouse(state, art)) return true;
  if (art.card.houseId === 'mars' && p.marsUsableRemaining > 0) return true;
  return false;
}

function makeEmptyPlayerState(side: PlayerSide, deck: ArchonDeck): PlayerState {
  return {
    side,
    deckName: deck.name,
    deckRecord: deck,
    houses: deck.houses,
    crowns: 0,
    amber: 0,
    chains: 0,
    hand: [],
    deck: [],
    discard: [],
    archive: [],
    purged: [],
    battleline: [],
    artifacts: [],
    skipForgeNextTurn: false,
    extraForgeCostNextTurn: 0,
    forcedHouseNextTurn: null,
    cantPlayActionsNextTurn: false,
    cantPlayCreaturesNextTurn: false,
    cantFightNextTurn: false,
    cantUseCardsNextTurn: false,
    interdimensionalGraftNextTurn: false,
    forcedHouseThisTurn: null,
    cantPlayActionsThisTurn: false,
    cantPlayCreaturesThisTurn: false,
    cantFightThisTurn: false,
    cantUseCardsThisTurn: false,
    interdimensionalGraftThisTurn: false,
    cardsPlayedThisTurn: 0,
    creaturesPlayedThisTurn: 0,
    creaturesUsedThisTurn: 0,
    sanctumCardsPlayedThisTurn: 0,
    enemyCreaturesDestroyedInFightThisTurn: 0,
    discardedUntamedThisTurn: false,
    forgedKeyThisTurn: false,
    forgedKeyLastTurn: false,
    creaturesPlayedLastTurn: 0,
    turnEffects: createEmptyTurnEffects(),
    warHorsemanActive: false,
    dimensionDoorActive: false,
    phaseShiftRemaining: 0,
    witchOfWildsUsedThisTurn: false,
    shieldOfJusticeActive: false,
    noElusiveThisTurn: false,
    cantPlayMoreCardsThisTurn: false,
    marsUsableRemaining: 0,
    sanctumUsableThisTurn: false,
    untamedUsableThisTurn: false,
    fightAllowedHousesThisTurn: [],
  };
}

function hydrateSideDeckAndZones(
  state: BattleState,
  side: PlayerSide,
  preset: ArchonDeck,
  firstPlayer: PlayerSide,
  matchConfig?: BattleMatchConfig,
): void {
  const p = state.players[side];
  const setup: InitialSideSetup | undefined = matchConfig?.initialSetup?.[side];
  const makeInst = (num: string): CardInstance => ({
    uid: nextUid(state, 'c'),
    card: getCardByNumber(num),
    owner: side,
  });

  if (!setup) {
    const deckCards: CardInstance[] = preset.cards.map(makeInst);
    if (matchConfig?.preserveDeckOrder?.[side]) {
      // drawCards draws via deck.pop(), so reverse to pop index 0 first
      deckCards.reverse();
    } else {
      shuffle(deckCards);
    }
    p.deck = deckCards;
    const openSize = matchConfig?.openingHandSize?.[side] ?? (side === firstPlayer ? 7 : 6);
    drawCards(state, side, openSize);
    return;
  }

  if (setup.crowns !== undefined) p.crowns = setup.crowns;
  if (setup.amber !== undefined) p.amber = setup.amber;
  if (setup.chains !== undefined) p.chains = setup.chains;

  // Track cards explicitly placed in non-deck zones so fallback deck excludes duplicates
  const placedCounts = new Map<string, number>();
  const trackPlaced = (num: string) => placedCounts.set(num, (placedCounts.get(num) ?? 0) + 1);

  if (setup.battleline) {
    for (const cs of setup.battleline) {
      const inst = makeInst(cs.cardNumber);
      trackPlaced(cs.cardNumber);
      const upgrades = (cs.upgrades ?? []).map((uNum) => {
        trackPlaced(uNum);
        return { uid: nextUid(state, 'c'), card: getCardByNumber(uNum), owner: side };
      });
      p.battleline.push({
        uid: inst.uid,
        card: inst.card,
        owner: side,
        exhausted: cs.exhausted ?? false,
        damage: cs.damage ?? 0,
        armorUsed: 0,
        capturedAmber: cs.capturedAmber ?? 0,
        stunned: cs.stunned ?? false,
        powerCounters: cs.powerCounters ?? 0,
        elusiveUsedThisTurn: false,
        upgrades,
      });
    }
  }

  if (setup.artifacts) {
    for (const as of setup.artifacts) {
      const inst = makeInst(as.cardNumber);
      trackPlaced(as.cardNumber);
      p.artifacts.push({
        uid: inst.uid,
        card: inst.card,
        owner: side,
        exhausted: as.exhausted ?? false,
        amberOnCard: as.amberOnCard,
      });
    }
  }

  if (setup.hand !== undefined) {
    p.hand = setup.hand.map((num) => {
      trackPlaced(num);
      return makeInst(num);
    });
  }
  if (setup.archive !== undefined) {
    p.archive = setup.archive.map((num) => {
      trackPlaced(num);
      return makeInst(num);
    });
  }
  if (setup.discard !== undefined) {
    p.discard = setup.discard.map((num) => {
      trackPlaced(num);
      return makeInst(num);
    });
  }

  if (setup.deckOrder !== undefined) {
    // Explicit top-first draw order: index 0 = next card drawn via deck.pop()
    p.deck = [...setup.deckOrder].reverse().map(makeInst);
  } else {
    const remainingNums: string[] = [];
    for (const num of preset.cards) {
      const used = placedCounts.get(num) ?? 0;
      if (used > 0) {
        placedCounts.set(num, used - 1);
      } else {
        remainingNums.push(num);
      }
    }
    const deckCards = remainingNums.map(makeInst);
    if (matchConfig?.preserveDeckOrder?.[side]) {
      deckCards.reverse();
    } else {
      shuffle(deckCards);
    }
    p.deck = deckCards;
  }

  if (setup.hand === undefined) {
    const openSize = matchConfig?.openingHandSize?.[side] ?? (side === firstPlayer ? 7 : 6);
    drawCards(state, side, openSize);
  }

  // When a special stage defines an explicit fixed deckOrder, sync deckRecord & houses
  // to the actual cards hydrated in the match so house indicators and decklist always match reality.
  if (setup.deckOrder !== undefined) {
    const actualCards: string[] = [
      ...p.battleline.flatMap((cr) => [cr.card.number, ...cr.upgrades.map((u) => u.card.number)]),
      ...p.artifacts.map((a) => a.card.number),
      ...p.hand.map((c) => c.card.number),
      ...p.archive.map((c) => c.card.number),
      ...p.discard.map((c) => c.card.number),
      ...p.deck.map((c) => c.card.number),
    ];
    const actualHouses = [...new Set(actualCards.map((n) => getCardByNumber(n).houseId))];
    if (actualCards.length > 0 && actualHouses.length > 0) {
      (p as { deckRecord: ArchonDeck }).deckRecord = {
        ...preset,
        cards: actualCards,
        houses: actualHouses as unknown as ArchonDeck['houses'],
      };
      (p as { houses: readonly HouseId[] }).houses = actualHouses;
    }
  }
}

/** Create a brand new PvE, PvP, or Campaign match adhering strictly to KeyForge Setup rules (and optional `matchConfig`). */
export function createBattleState(
  playerDeckPreset: ArchonDeck,
  aiDeckPreset: ArchonDeck,
  firstPlayer: PlayerSide = 'player',
  mode: 'pve' | 'pvp' = 'pve',
  matchConfig?: BattleMatchConfig,
): BattleState {
  const startPhase = matchConfig?.initialSetup?.startPhase;
  const shouldSkipMulligan = Boolean(matchConfig?.skipMulligan) || (startPhase !== undefined && startPhase !== 'mulligan');

  const state: BattleState = {
    mode,
    turn: 1,
    activeSide: firstPlayer,
    firstPlayer,
    phase: 'mulligan',
    mulliganDone: {
      player: shouldSkipMulligan,
      ai: mode === 'pve' || shouldSkipMulligan,
    },
    activeHouse: null,
    secondaryActiveHouse: null,
    turn1CardsPlayedOrDiscarded: 0,
    ruleOfSixCounts: {},
    players: {
      player: makeEmptyPlayerState('player', playerDeckPreset),
      ai: makeEmptyPlayerState('ai', aiDeckPreset),
    },
    pending: null,
    winner: null,
    lastForgedEvent: null,
    lastVisualEvent: null,
    nextVisualEventId: 1,
    fxQueue: [],
    log: [],
    nextLogId: 1,
    nextUid: 1,
    ...(matchConfig ? { matchConfig, customState: {}, customOutcomeReason: null } : {}),
  };

  for (const side of ['player', 'ai'] as const) {
    const preset = side === 'player' ? playerDeckPreset : aiDeckPreset;
    hydrateSideDeckAndZones(state, side, preset, firstPlayer, matchConfig);
  }

  // Seed initial archive & defender sets BEFORE match-start hooks so pre-placed setup cards don't inflate player action counts
  seenArchiveUidsByState.set(state, new Set(state.players.player.archive.map((c) => c.uid)));
  initialDefenderUidsByState.set(state, new Set(state.players.player.battleline.map((c) => c.uid)));
  aiEnteredCheckByState.set(state, false);
  ensureMatchStats(state);

  if (matchConfig?.bossTraits?.maxStealPerTurn !== undefined) {
    if (!state.customState) state.customState = {};
    state.customState.stolenFromBossThisTurn = 0;
  }

  const startAmberBoon = matchConfig?.playerBoons?.startAmber ?? 0;
  if (startAmberBoon > 0) {
    gainAmber(state, 'player', startAmberBoon, '故事赐福 · 启程琥珀');
  }

  if (matchConfig?.boss) {
    const initialPhase = matchConfig.boss.phases
      .filter((ph) => ph.triggerPlayerCrowns <= state.players.player.crowns)
      .reduce((max, ph) => Math.max(max, ph.phase), 1);
    state.bossPhase = initialPhase;
  }

  const allowAiAutoMulligan =
    mode === 'pve' &&
    !shouldSkipMulligan &&
    !matchConfig?.preserveDeckOrder?.ai &&
    !matchConfig?.initialSetup?.ai;

  if (allowAiAutoMulligan) {
    const aiHandHouses = new Map<HouseId, number>();
    for (const c of state.players.ai.hand) {
      aiHandHouses.set(c.card.houseId, (aiHandHouses.get(c.card.houseId) ?? 0) + 1);
    }
    const maxSameHouse = Math.max(0, ...aiHandHouses.values());
    if (maxSameHouse <= 2) {
      const newCount = state.players.ai.hand.length - 1;
      state.players.ai.deck.push(...state.players.ai.hand);
      state.players.ai.hand = [];
      shuffle(state.players.ai.deck);
      drawCards(state, 'ai', newCount);
      addLog(state, 'ai', `${sideLabel('ai')}执行开局调度，重抽了 ${newCount} 张手牌。`, 'info');
    }
  }

  const playerTarget = getCrownsToWin(state, 'player');
  const aiTarget = getCrownsToWin(state, 'ai');
  const goalText =
    playerTarget === aiTarget
      ? `率先熔铸${playerTarget}枚王冠碎片者获胜！`
      : `我方目标熔铸${playerTarget}枚王冠碎片，敌方目标${aiTarget}枚！`;

  const startHeader = matchConfig?.disableFirstTurnRule
    ? `教学试炼开始！${firstPlayer === 'player' ? '你为先手（首回合无出牌上限）' : '敌方为先手'}。${goalText}`
    : `${mode === 'pvp' ? '双人对战开始！' : '对局开始！'}${firstPlayer === 'player' ? '{{P1_FIRST}}' : '{{P2_FIRST}}'}。${goalText}`;
  addLog(state, 'system', startHeader, 'forge');

  for (const hook of getActiveHooks(state)) {
    if (hook.onMatchStart) hook.onMatchStart(engineApi, state);
  }
  if (evaluateCustomOutcome(state)) return state;

  if (startPhase && startPhase !== 'mulligan') {
    if (startPhase === 'main' || startPhase === 'archive-choice') {
      state.activeHouse =
        matchConfig?.initialSetup?.activeHouse ??
        (matchConfig?.ignoreHouseRestriction ? null : state.players[state.activeSide].houses[0] ?? null);
      if (state.activeSide === 'player' && state.activeHouse) {
        const stats = ensureMatchStats(state);
        if (!stats.distinctHousesDeclared.includes(state.activeHouse)) {
          stats.distinctHousesDeclared.push(state.activeHouse);
        }
      }
      state.phase = startPhase;
      for (const hook of getActiveHooks(state)) {
        if (hook.onTurnStart) hook.onTurnStart(engineApi, state, state.activeSide);
      }
      evaluateCustomOutcome(state);
    } else {
      // startPhase === 'choose-house': bypass Step 1 auto-forge for scripted setups
      for (const hook of getActiveHooks(state)) {
        if (hook.onTurnStart) hook.onTurnStart(engineApi, state, state.activeSide);
      }
      if (!evaluateCustomOutcome(state)) {
        enterPostForgePhase(state);
      }
    }
  } else if (shouldSkipMulligan) {
    beginTurnStep1(state);
  }

  return state;
}

export function resolveMulligan(state: BattleState, doMulligan: boolean, side: PlayerSide = 'player'): void {
  if (state.phase !== 'mulligan' || state.mulliganDone[side]) return;
  const p = state.players[side];
  if (doMulligan) {
    const newCount = Math.max(1, p.hand.length - 1);
    p.deck.push(...p.hand);
    p.hand = [];
    shuffle(p.deck);
    state.fxQueue.push({ kind: 'deck-shuffle-fx', side, reason: '开局调度洗牌' });
    drawCards(state, side, newCount);
    addLog(state, side, `${sideLabel(side)}执行了开局调度，少抽1张并重抽 ${newCount} 张手牌。`, 'info');
  } else {
    addLog(state, side, `${sideLabel(side)}保留了起始手牌。`, 'info');
  }
  state.mulliganDone[side] = true;
  if (state.mulliganDone.player && state.mulliganDone.ai) {
    beginTurnStep1(state);
  }
}

/** Shared Crown Shard forge helper (supports interactive Pool vs Artifact-Stored Æmber split choice!). */
function forgeKeyNow(
  state: BattleState,
  side: PlayerSide,
  cost: number,
  reason?: string,
  opts?: { fromStep1?: boolean; forcedSafeSpend?: number },
): boolean {
  const p = state.players[side];
  const oppSide = otherSide(side);
  const opp = state.players[oppSide];
  const targetCrowns = getCrownsToWin(state, side);
  if (p.crowns >= targetCrowns) return false;
  if (getSpendableForgeAmber(state, side) < cost) return false;

  // If player has BOTH Pool Æmber and Safe Artifact Æmber (袋中宇宙 / 安全场所) with >1 legal split, let them choose!
  const safeTotal = getStoredArtifactAmber(state, side);
  if (opts?.forcedSafeSpend === undefined && safeTotal > 0 && p.amber > 0 && cost > 0 && !isAutomatedSide(state, side)) {
    const minSafe = Math.max(0, cost - p.amber);
    const maxSafe = Math.min(safeTotal, cost);
    if (maxSafe > minSafe) {
      const safeNames = [...new Set(
        p.artifacts
          .filter((a) => (a.card.number === '131' || a.card.number === '289') && (a.amberOnCard ?? 0) > 0)
          .map((a) => `「${a.card.name}」`),
      )].join('/');
      const validNumbers: number[] = [];
      for (let s = minSafe; s <= maxSafe; s++) validNumbers.push(s);
      state.pending = {
        kind: 'forge-split',
        prompt: `熔铸王冠碎片（费用 ${cost} 琥珀）：请选择消耗多少来自${safeNames}的存珀（池中 ${p.amber} / 神器存珀 ${safeTotal}）`,
        sourceUid: 'forge',
        sourceName: '熔铸王冠碎片',
        validNumbers,
        effectKey: 'forge-split',
        extra: {
          cost,
          fromStep1: Boolean(opts?.fromStep1),
          reason: reason ?? '',
          safeNames,
          poolBefore: p.amber,
          safeBefore: safeTotal,
        },
      };
      return false; // Waiting for player's forge-split selection!
    }
  }

  const split = spendForgeAmberWithSplit(state, side, cost, opts?.forcedSafeSpend);
  p.crowns += 1;
  p.forgedKeyThisTurn = true;
  const shard = Math.min(3, Math.max(1, p.crowns)) as 1 | 2 | 3;
  state.lastForgedEvent = { side, shard, turn: state.turn };
  state.fxQueue.push({ kind: 'forge-shard', side, shard, cost });
  const splitDesc = split.fromSafe > 0 ? `（池中 ${split.fromPool} + 神器存珀 ${split.fromSafe}）` : '';
  emitVisualEvent(state, {
    kind: 'forge',
    side,
    shard,
    title: `${sideLabel(side)}熔铸第 ${p.crowns} 枚王冠碎片`,
    subtitle: `${reason ? `${reason} · ` : ''}消耗 ${cost} 琥珀${splitDesc} · 点亮【${SHARD_LABEL[shard]}】`,
  });
  addLog(
    state,
    side,
    `★ ${sideLabel(side)}${reason ? `通过${reason}` : ''}消耗 ${cost} 琥珀${splitDesc}，成功熔铸第 ${p.crowns} 枚王冠碎片——【${SHARD_LABEL[shard]}】！`,
    'forge',
  );

  // 295 毒刺号 on opponent's board: opponent gets all Æmber you spent!
  if (cost > 0 && opp.artifacts.some((a) => a.card.number === '295')) {
    gainAmber(state, oppSide, cost, '「毒刺号」夺取对手锻造费用');
  }
  // 112 跨次元嫁接: give all remaining Æmber to opponent!
  if (p.interdimensionalGraftThisTurn && p.amber > 0) {
    const leftover = p.amber;
    p.amber = 0;
    gainAmber(state, oppSide, leftover, '「跨次元嫁接」截获全部剩余琥珀');
    p.interdimensionalGraftThisTurn = false;
  }
  // 028 比尔古姆·雪崩: after you forge, deal 2 damage to each enemy creature
  for (const cr of p.battleline) {
    if (cr.card.number === '028') {
      addLog(state, side, `「比尔古姆·雪崩」响应王冠熔铸，对每个${sideLabel(oppSide)}生物造成 2 点伤害！`, 'combat');
      for (const e of [...opp.battleline]) dealDamageToCreature(state, oppSide, e, 2, { killerSide: side });
    }
  }
  // 134 奇怪的小发明: after you forge, destroy all creatures and artifacts!
  if (p.artifacts.some((a) => a.card.number === '134')) {
    addLog(state, side, '「奇怪的小发明」引爆！摧毁全场所有生物和神器！', 'combat');
    for (const cr of allCreatures(state)) {
      const f = findCreature(state, cr.uid);
      if (f) removeCreatureFromPlay(state, f.side, f.creature, 'discard', { killerSide: side });
    }
    for (const s of ['player', 'ai'] as const) {
      for (const a of [...state.players[s].artifacts]) removeArtifactFromPlay(state, s, a, 'discard');
    }
  }

  // Advance boss encounter phase as player forges crowns
  if (side === 'player' && state.matchConfig?.boss && p.crowns < targetCrowns) {
    const nextPhase = state.matchConfig.boss.phases
      .filter((ph) => ph.triggerPlayerCrowns <= p.crowns)
      .reduce((max, ph) => Math.max(max, ph.phase), state.bossPhase ?? 1);
    if (nextPhase > (state.bossPhase ?? 1)) {
      state.bossPhase = nextPhase;
    }
  }

  if (p.crowns >= targetCrowns) {
    state.winner = side;
    state.phase = 'game-over';
    addLog(state, 'system', side === 'player' ? '{{P1_WIN}}' : '{{P2_WIN}}', 'forge');
  }

  for (const hook of getActiveHooks(state)) {
    if (hook.onAfterForge) {
      hook.onAfterForge(engineApi, state, side, p.crowns, cost);
    }
  }
  evaluateCustomOutcome(state);
  return true;
}

/** Transitions from Step 1 into Step 2 (or directly into archive-choice/main under campaign rules). */
function enterPostForgePhase(state: BattleState): void {
  if ((state.phase as string) === 'game-over') return;
  const side = state.activeSide;
  const p = state.players[side];

  if (state.matchConfig?.ignoreHouseRestriction) {
    state.phase = p.archive.length > 0 ? 'archive-choice' : 'main';
    return;
  }

  state.phase = 'choose-house';
  if (state.matchConfig?.autoChooseSingleHouse) {
    const eligible = getEligibleHousesToChoose(state, side);
    if (eligible.length === 1) {
      chooseHouse(state, eligible[0]!);
    }
  }
}

/** Step 1: Promote next-turn locks, reset per-turn counters, and forge a Crown Shard if able. */
export function beginTurnStep1(state: BattleState): void {
  const side = state.activeSide;
  const p = state.players[side];
  state.activeHouse = null;
  state.secondaryActiveHouse = null;
  state.pending = null;
  resetRuleOfSix(state);
  state.lastForgedEvent = null;

  // Promote next-turn locks into this turn's active locks
  p.forcedHouseThisTurn = p.forcedHouseNextTurn;
  p.cantPlayActionsThisTurn = p.cantPlayActionsNextTurn;
  p.cantPlayCreaturesThisTurn = p.cantPlayCreaturesNextTurn;
  p.cantFightThisTurn = p.cantFightNextTurn;
  p.cantUseCardsThisTurn = p.cantUseCardsNextTurn;
  p.interdimensionalGraftThisTurn = p.interdimensionalGraftNextTurn;
  p.forcedHouseNextTurn = null;
  p.cantPlayActionsNextTurn = false;
  p.cantPlayCreaturesNextTurn = false;
  p.cantFightNextTurn = false;
  p.cantUseCardsNextTurn = false;
  p.interdimensionalGraftNextTurn = false;

  // Reset per-turn counters
  p.cardsPlayedThisTurn = 0;
  p.creaturesPlayedThisTurn = 0;
  p.creaturesUsedThisTurn = 0;
  p.sanctumCardsPlayedThisTurn = 0;
  p.enemyCreaturesDestroyedInFightThisTurn = 0;
  p.discardedUntamedThisTurn = false;
  p.forgedKeyThisTurn = false;

  if (side === 'player') {
    ensureMatchStats(state).amberGainedThisTurn = 0;
  }

  // Reset per-turn armor usage and elusive/temp flags for BOTH sides at start of turn
  for (const s of ['player', 'ai'] as const) {
    for (const cr of state.players[s].battleline) {
      cr.armorUsed = 0;
      cr.elusiveUsedThisTurn = false;
      cr.usedThisTurn = false;
      cr.invulnerableThisTurn = false;
      cr.tempSkirmishThisTurn = false;
      cr.tempFlankAndDrawReapThisTurn = false;
      cr.tempHouseThisTurn = null;
      cr.tempUsableThisTurn = false;
      cr.tempFightOnlyThisTurn = false;
      cr.armorRemovedThisTurn = false;
    }
  }

  if (state.customState) {
    state.customState.stolenFromBossThisTurn = 0;
  }
  if (side === 'ai') {
    const passiveAmber = state.matchConfig?.bossTraits?.passiveAmberPerTurn ?? 0;
    if (passiveAmber > 0) {
      gainAmber(state, 'ai', passiveAmber, '王座共鸣');
    }
  }

  for (const hook of getActiveHooks(state)) {
    if (hook.onTurnStart) hook.onTurnStart(engineApi, state, side);
  }
  if (evaluateCustomOutcome(state) || (state.phase as string) === 'game-over') return;

  // Step 1: Forge Crown Shard
  if (p.artifacts.some((a) => a.card.number === '295')) {
    addLog(state, side, `${sideLabel(side)}因「毒刺号」跳过本回合熔铸王冠阶段！`, 'forge');
    p.skipForgeNextTurn = false;
    p.extraForgeCostNextTurn = 0;
  } else if (p.skipForgeNextTurn) {
    addLog(state, side, `${sideLabel(side)}受「瘴气」影响，跳过本回合熔铸王冠阶段！`, 'forge');
    p.skipForgeNextTurn = false;
    p.extraForgeCostNextTurn = 0;
  } else {
    const cost = getForgeCost(state, side);
    p.extraForgeCostNextTurn = 0;
    if (getSpendableForgeAmber(state, side) >= cost && p.crowns < getCrownsToWin(state, side)) {
      forgeKeyNow(state, side, cost, undefined, { fromStep1: true });
      if ((state.phase as string) === 'game-over') return;
      if (state.pending !== null) {
        state.phase = 'choose-house';
        return;
      }
    }
  }

  enterPostForgePhase(state);
}

/** Step 2: Choose active house (enforcing 055/093/094 + triggering 250 官僚耶胡 + scenario hooks). */
export function chooseHouse(state: BattleState, house: HouseId): void {
  if (state.phase !== 'choose-house') return;
  const side = state.activeSide;
  const attempt = checkActionAttempt(state, side, 'choose-house', house);
  if (attempt.blocked) {
    if (attempt.reason) addLog(state, side, attempt.reason, 'info');
    return;
  }
  const p = state.players[side];
  const eligible = getEligibleHousesToChoose(state, side);
  if (!eligible.includes(house)) return;
  state.activeHouse = house;
  if (side === 'player') {
    const stats = ensureMatchStats(state);
    if (!stats.distinctHousesDeclared.includes(house)) {
      stats.distinctHousesDeclared.push(house);
    }
  }
  emitVisualEvent(state, {
    kind: 'house',
    side,
    houseId: house,
    title: `${sideLabel(side)}激活势力 · ${HOUSE_NAMES_ZH[house]}`,
    subtitle: side === 'player' ? '{{P1_HOUSE_SUB}}' : '{{P2_HOUSE_SUB}}',
  });
  addLog(state, side, `第 ${state.turn} 回合：${sideLabel(side)}选择了激活势力【${HOUSE_NAMES_ZH[house]}】。`, 'info');

  // 250 官僚耶胡: after you choose Sanctum as your active house, gain 2 Æmber!
  if (house === 'sanctum') {
    const jehus = p.battleline.filter((c) => c.card.number === '250').length;
    if (jehus > 0) gainAmber(state, side, jehus * 2, '「官僚耶胡」选择圣堂奖励');
  }

  if (p.archive.length > 0) {
    state.phase = 'archive-choice';
  } else {
    state.phase = 'main';
  }

  for (const hook of getActiveHooks(state)) {
    if (hook.onHouseChosen) hook.onHouseChosen(engineApi, state, side, house);
  }
  evaluateCustomOutcome(state);
}

/** Eligible secondary houses for Twin-House Gravity Anomaly (`matchConfig.dualHousePerTurn`). */
export function getEligibleSecondaryHouses(state: BattleState, side: PlayerSide): HouseId[] {
  if (!state.matchConfig?.dualHousePerTurn) return [];
  if (!state.activeHouse || state.secondaryActiveHouse) return [];
  return getEligibleHousesToChoose(state, side).filter((h) => h !== state.activeHouse);
}

/** Pick a 2nd active house when `matchConfig.dualHousePerTurn` is enabled; both houses act as active this turn. */
export function chooseSecondaryHouse(state: BattleState, house: HouseId): boolean {
  if (!state.matchConfig?.dualHousePerTurn) return false;
  if (state.phase !== 'main' && state.phase !== 'archive-choice') return false;
  if (!state.activeHouse || state.secondaryActiveHouse) return false;
  const side = state.activeSide;
  const attempt = checkActionAttempt(state, side, 'choose-secondary-house', house);
  if (attempt.blocked) {
    if (attempt.reason) addLog(state, side, attempt.reason, 'info');
    return false;
  }
  const eligible = getEligibleSecondaryHouses(state, side);
  if (!eligible.includes(house)) return false;

  state.secondaryActiveHouse = house;
  if (side === 'player') {
    const stats = ensureMatchStats(state);
    if (!stats.distinctHousesDeclared.includes(house)) {
      stats.distinctHousesDeclared.push(house);
    }
  }
  emitVisualEvent(state, {
    kind: 'house',
    side,
    houseId: house,
    title: `${sideLabel(side)}双势超载 · 副势力 ${HOUSE_NAMES_ZH[house]}`,
    subtitle: `【${HOUSE_NAMES_ZH[state.activeHouse]}】与【${HOUSE_NAMES_ZH[house]}】本回合同时激活`,
  });
  addLog(state, side, `⚡ 双势超载：${sideLabel(side)}额外激活了第二势力【${HOUSE_NAMES_ZH[house]}】！`, 'info');

  if (house === 'sanctum') {
    const jehus = state.players[side].battleline.filter((c) => c.card.number === '250').length;
    if (jehus > 0) gainAmber(state, side, jehus * 2, '「官僚耶胡」选择圣堂奖励');
  }

  for (const hook of getActiveHooks(state)) {
    if (hook.onHouseChosen) hook.onHouseChosen(engineApi, state, side, house);
  }
  evaluateCustomOutcome(state);
  return true;
}

/** Step 2b: Decide whether to take all archived cards into hand (returning foreign abducted cards to their owners!). */
export function resolveArchiveChoice(state: BattleState, takeAll: boolean): void {
  if (state.phase !== 'archive-choice') return;
  const side = state.activeSide;
  const attempt = checkActionAttempt(state, side, 'archive-choice', takeAll ? 'take' : 'keep');
  if (attempt.blocked) {
    if (attempt.reason) addLog(state, side, attempt.reason, 'info');
    return;
  }
  const p = state.players[side];
  if (takeAll && p.archive.length > 0) {
    const foreignMap = p.archiveForeignOwners ?? {};
    const items = p.archive.splice(0, p.archive.length);
    let myCount = 0;
    let oppCount = 0;
    for (const inst of items) {
      const trueOwner = foreignMap[inst.uid] ?? inst.owner;
      state.players[trueOwner].hand.push(inst);
      if (trueOwner === side) myCount += 1;
      else oppCount += 1;
    }
    p.archiveForeignOwners = {};
    addLog(
      state,
      side,
      `${sideLabel(side)}提取了归档区：${myCount} 张回到${sideLabel(side)}手牌${oppCount > 0 ? `（另有 ${oppCount} 张敌方卡牌归还对手手牌）` : ''}！`,
      'info',
    );
  }
  state.phase = 'main';
}

/** Discard a card from hand (triggers 044 抛石巨人 & 354 巨型树懒 tracking!). */
export function discardHandCard(state: BattleState, side: PlayerSide, uid: string): boolean {
  const attempt = checkActionAttempt(state, side, 'discard-hand', uid);
  if (attempt.blocked) {
    if (attempt.reason) addLog(state, side, attempt.reason, 'info');
    return false;
  }
  const p = state.players[side];
  const idx = p.hand.findIndex((c) => c.uid === uid);
  if (idx < 0) return false;
  const inst = p.hand[idx]!;
  if (!canDiscardHandCard(state, side, inst)) return false;
  p.hand.splice(idx, 1);
  p.discard.push(inst);
  if (side === 'player') {
    ensureMatchStats(state).cardsDiscarded += 1;
  }
  if (state.turn === 1 && side === state.firstPlayer) state.turn1CardsPlayedOrDiscarded += 1;
  if (inst.card.houseId === 'untamed') p.discardedUntamedThisTurn = true; // 354 巨型树懒
  state.fxQueue.push({
    kind: 'zone-fly',
    fromSide: side,
    toSide: side,
    fromUid: inst.uid,
    fromZone: 'hand',
    cardNumber: inst.card.number,
    cardName: inst.card.name,
    dest: 'discard',
    manual: side === 'player',
  });
  addLog(state, side, `${sideLabel(side)}弃置了手牌「${inst.card.name}」。`, 'info');

  // 044 抛石巨人: whenever you discard a Brobnar card during your turn, you may deal 4 damage to a creature!
  if (inst.card.houseId === 'brobnar' && p.battleline.some((c) => c.card.number === '044')) {
    const all = allCreatures(state);
    if (all.length > 0) {
      engineApi.promptCreature(state, side, '044', '抛石巨人', all, '044', 'rock-hurler', '「抛石巨人」响应弃置蛮族牌：可选择造成 4 点伤害的生物（或跳过）', { optional: true, skipLabel: '跳过不发动' });
    }
  }
  evaluateCustomOutcome(state);
  return true;
}

/** Play an active-house (or off-house exception) card from hand. */
export function playHandCard(state: BattleState, side: PlayerSide, uid: string, autoFlank?: 'left' | 'right'): boolean {
  const attempt = checkActionAttempt(state, side, 'play-hand', uid);
  if (attempt.blocked) {
    if (attempt.reason) addLog(state, side, attempt.reason, 'info');
    return false;
  }
  const p = state.players[side];
  const idx = p.hand.findIndex((c) => c.uid === uid);
  if (idx < 0) return false;
  const inst = p.hand[idx]!;
  if (!canPlayHandCard(state, side, inst)) return false;

  if (inst.card.type === '生物' && p.battleline.length > 0 && !autoFlank) {
    state.pending = {
      kind: 'flank',
      prompt: `请选择「${inst.card.name}」入场位置：战线左翼 或 战线右翼`,
      sourceUid: inst.uid,
      sourceName: inst.card.name,
      effectKey: 'play-creature-flank',
    };
    return true;
  }

  return commitPlayHandCard(state, side, inst, autoFlank ?? 'right', false);
}

function notifyCardPlayedHooks(state: BattleState, side: PlayerSide, inst: CardInstance): void {
  for (const hook of getActiveHooks(state)) {
    if (hook.onCardPlayed) hook.onCardPlayed(engineApi, state, side, inst);
  }
  evaluateCustomOutcome(state);
}

function commitPlayHandCard(
  state: BattleState,
  side: PlayerSide,
  inst: CardInstance,
  flank: 'left' | 'right',
  freePlay: boolean,
): boolean {
  const p = state.players[side];
  const oppSide = otherSide(side);
  const opp = state.players[oppSide];

  // Official KeyForge "Cannot > Must / May / Permission" rule:
  // ALL cannot-play restrictions (Ember Imp, Rule of Six, Treasure Map, Scrambler Storm,
  // Lifeward, Grommid, Customs Office, per-card canPlay, etc.) apply to EVERY card play,
  // including direct/free plays from deck, archive, or discard!
  const cannotReason = getCannotPlayCardReason(state, side, inst);
  if (cannotReason !== null) {
    addLog(state, side, cannotReason, 'info');
    return false;
  }

  if (!freePlay) {
    const idx = p.hand.findIndex((c) => c.uid === inst.uid);
    if (idx < 0) return false;
    p.hand.splice(idx, 1);

    // Consume off-house play allowance if played outside active house(s)
    if (!state.matchConfig?.ignoreHouseRestriction && !isHouseActive(state, inst.card.houseId)) {
      if (!isHouseActive(state, 'untamed') && inst.card.houseId === 'untamed' && !p.witchOfWildsUsedThisTurn && p.battleline.some((c) => c.card.number === '347')) {
        p.witchOfWildsUsedThisTurn = true;
      } else if (p.phaseShiftRemaining > 0) {
        p.phaseShiftRemaining -= 1;
      }
    }
    if (state.turn === 1 && side === state.firstPlayer) state.turn1CardsPlayedOrDiscarded += 1;
  }
  recordRuleOfSix(state, inst.card.name);

  // 285 海关: playing an artifact pays 1 Æmber to opponent
  if (inst.card.type === '神器' && opp.artifacts.some((a) => a.card.number === '285') && p.amber > 0) {
    p.amber -= 1;
    gainAmber(state, oppSide, 1, '「海关」征收神器关税');
  }

  p.cardsPlayedThisTurn += 1;
  if (inst.card.houseId === 'sanctum') p.sanctumCardsPlayedThisTurn += 1;

  const card = inst.card;
  if (side === 'player') {
    const stats = ensureMatchStats(state);
    stats.maxCardsInSingleTurn = Math.max(stats.maxCardsInSingleTurn, p.cardsPlayedThisTurn);
    if (!stats.distinctHousesPlayed.includes(card.houseId)) {
      stats.distinctHousesPlayed.push(card.houseId);
    }
    if (card.type === '行动') stats.actionCardsPlayed += 1;
    else if (card.type === '生物') stats.creaturesPlayed += 1;
    else if (card.type === '神器') stats.artifactsPlayed += 1;
    else if (card.type === '升级') stats.upgradesPlayed += 1;
  }
  emitVisualEvent(state, {
    kind: 'card-play',
    side,
    cardNumber: card.number,
    houseId: card.houseId,
    title: `${sideLabel(side)}打出「${card.name}」`,
    subtitle: `${card.house} · ${card.type}${card.amber > 0 ? ` · +${card.amber}琥珀` : ''}${card.type === '生物' ? (flank === 'left' ? ' · 置于左翼' : ' · 置于右翼') : ''}`,
  });
  addLog(state, side, `${sideLabel(side)}打出了${card.type}「${card.name}」${card.amber > 0 ? `（+${card.amber} 琥珀）` : ''}。`, 'info');

  // Resolve printed bonus Æmber immediately (respecting 192 以太蜘蛛!)
  if (card.amber > 0) {
    gainAmber(state, side, card.amber, undefined, { fromKind: 'card-play', sourceUid: inst.uid });
  }

  dispatchTurnEffectsOnCardPlayed(turnEffectHooks, state, side, card);

  if (card.type === '生物') {
    const blLimit = getBattlelineLimit(state, side);
    if (state.matchConfig?.overflowBounceFlank && p.battleline.length >= blLimit && p.battleline.length > 0) {
      const opposite = flank === 'left' ? p.battleline[p.battleline.length - 1]! : p.battleline[0]!;
      addLog(state, side, `战线已达上限（${blLimit}），对侧侧翼「${opposite.card.name}」被引力弹射进归档区！`, 'info');
      removeCreatureFromPlay(state, side, opposite, 'archive');
    }

    const readyByMars = card.houseId === 'mars' && consumeTurnEffect(p, 'next-mars-ready');
    const readyBySoftLanding = !readyByMars && consumeTurnEffect(p, 'soft-landing');
    const readyBySpeedSigil =
      p.creaturesPlayedThisTurn === 0 &&
      (p.artifacts.some((a) => a.card.number === '293') || opp.artifacts.some((a) => a.card.number === '293'));
    const cfgEnterReady =
      state.matchConfig?.creaturesEnterReady === true ||
      (state.matchConfig?.creaturesEnterReady === 'player' && side === 'player');
    const enterReady =
      cfgEnterReady ||
      readyBySoftLanding ||
      readyByMars ||
      readyBySpeedSigil ||
      card.number === '311';

    const entersStunned = card.number === '191' || card.number === '205' || card.number === '206';
    const creature: CreatureInPlay = {
      uid: inst.uid,
      card,
      owner: inst.owner,
      exhausted: !enterReady,
      damage: 0,
      armorUsed: 0,
      capturedAmber: 0,
      stunned: entersStunned,
      powerCounters: 0,
      elusiveUsedThisTurn: false,
      upgrades: [],
    };
    if (flank === 'left') p.battleline.unshift(creature);
    else p.battleline.push(creature);
    p.creaturesPlayedThisTurn += 1;
    if (side === 'player') {
      ensureMatchStats(state).maxBattlelineCount = Math.max(
        ensureMatchStats(state).maxBattlelineCount,
        p.battleline.length,
      );
    }
    state.fxQueue.push({ kind: 'summon', uid: creature.uid, side, cardType: '生物' });

    // Trigger enter-play & creature-played listeners!
    dispatchTurnEffectsOnCreaturePlayed(turnEffectHooks, state, side, creature);
    // 367 猎手森巫: each time you play another creature, gain 1 Æmber
    const witches = p.battleline.filter((c) => c.uid !== creature.uid && c.card.number === '367').length;
    if (witches > 0) {
      const gained = gainAmber(state, side, witches, '「猎手森巫」召唤奖励');
      if (side === 'player' && gained > 0) ensureMatchStats(state).creatureBonusAmberTriggers += witches;
    }
    // 366 泰莉嘉 on opponent's board: each time opponent plays a creature, gain 1 Æmber
    const teligas = opp.battleline.filter((c) => c.card.number === '366').length;
    if (teligas > 0) gainAmber(state, oppSide, teligas, '「泰莉嘉」响应敌方入场');
    // 019 自动火炮 (on either board): deal 1 dmg to each creature that enters play
    for (const s of ['player', 'ai'] as const) {
      const autocannons = state.players[s].artifacts.filter((a) => a.card.number === '019').length;
      for (let i = 0; i < autocannons; i++) {
        if (p.battleline.includes(creature)) dealDamageToCreature(state, side, creature, 1, { killerSide: s });
      }
    }
    // 043 烦人鬼宾戈 on opponent's board: deal 1 dmg to each enemy creature entering play
    const bingos = opp.battleline.filter((c) => c.card.number === '043').length;
    for (let i = 0; i < bingos; i++) {
      if (p.battleline.includes(creature)) dealDamageToCreature(state, side, creature, 1, { killerSide: oppSide });
    }
    // 199 扣击者 & 209 脑干天线 when playing a Mars creature
    if (card.houseId === 'mars') {
      for (const ally of p.battleline) {
        if (ally !== creature && ally.card.number === '199' && ally.damage > 0) {
          healCreature(ally, 999, state, side);
          addLog(state, side, '「扣击者」触发火星协同，完全恢复了生命！', 'info');
        }
        if (ally !== creature && ally.upgrades.some((u) => u.card.number === '209')) {
          ally.exhausted = false;
          ally.tempHouseThisTurn = 'mars';
          addLog(state, side, `「脑干天线」重整了「${ally.card.name}」，本回合视为火星势力！`, 'info');
        }
      }
    }
    if (p.battleline.includes(creature)) {
      const stunBefore = snapshotStunned(state);
      const fxStart = state.fxQueue.length;
      const h = getCardHandler(card.number);
      if (h?.onPlay) h.onPlay(engineApi, state, side, { card, sourceUid: creature.uid, creature });
      finalizeActionFx(state, side, card.houseId, creature.uid, stunBefore, fxStart);
    }
    checkBoardStateEffects(state);
    notifyCardPlayedHooks(state, side, inst);
    return true;
  }

  if (card.type === '神器') {
    const enterReady = consumeTurnEffect(p, 'soft-landing');
    const art: ArtifactInPlay = {
      uid: inst.uid,
      card,
      owner: inst.owner,
      exhausted: !enterReady,
    };
    p.artifacts.push(art);
    state.fxQueue.push({ kind: 'summon', uid: art.uid, side, cardType: '神器' });
    // 245 商人海耶尔: whenever you play an artifact, gain 1 Æmber
    const hayyels = p.battleline.filter((c) => c.card.number === '245').length;
    if (hayyels > 0) gainAmber(state, side, hayyels, '「商人海耶尔」神器交易');
    // 298 卡洛·幻影: whenever you play an artifact, steal 1 Æmber
    const carlos = p.battleline.filter((c) => c.card.number === '298').length;
    if (carlos > 0) stealAmber(state, side, carlos);

    const h = getCardHandler(card.number);
    if (h?.onPlay) h.onPlay(engineApi, state, side, { card, sourceUid: art.uid, artifact: art });
    checkBoardStateEffects(state);
    notifyCardPlayedHooks(state, side, inst);
    return true;
  }

  if (card.type === '升级') {
    const targets = allCreatures(state);
    if (targets.length === 0) {
      p.discard.push(inst);
      notifyCardPlayedHooks(state, side, inst);
      return true;
    }
    // For 105 从属项圈, prefer enemy creatures; for beneficial upgrades, prefer friendly
    const preferred =
      card.number === '105'
        ? (opp.battleline.length > 0 ? opp.battleline : targets)
        : (p.battleline.length > 0 ? p.battleline : targets);

    if (isAutomatedSide(state, side) || preferred.length === 1) {
      let target = preferred[0]!;
      if (isAutomatedSide(state, side) && aiPromptResolver?.pickUpgradeTarget) {
        const pickedUid = aiPromptResolver.pickUpgradeTarget(state, side, card.number, targets);
        const matched = pickedUid ? targets.find((c) => c.uid === pickedUid) : undefined;
        if (matched) target = matched;
      }
      const tf = findCreature(state, target.uid);
      if (tf) {
        const stunBefore = snapshotStunned(state);
        tf.creature.upgrades.push({ uid: inst.uid, card, owner: inst.owner });
        addLog(state, side, `升级「${card.name}」已附着到「${tf.creature.card.name}」。`, 'info');
        const h = getCardHandler(card.number);
        if (h?.onPlay) h.onPlay(engineApi, state, side, { card, sourceUid: inst.uid, attachedTo: { side: tf.side, creature: tf.creature } });
        enforceBossStunImmunity(state, stunBefore);
      }
      notifyCardPlayedHooks(state, side, inst);
      return true;
    }

    state.pending = {
      kind: 'creature-target',
      prompt: `请选择升级「${card.name}」要附着的生物`,
      sourceUid: inst.uid,
      sourceName: card.name,
      validCreatureUids: targets.map((c) => c.uid),
      effectKey: `attach-upgrade:${card.number}`,
    };
    notifyCardPlayedHooks(state, side, inst);
    return true;
  }

  const stunBefore = snapshotStunned(state);
  const fxStart = state.fxQueue.length;

  // Action card: resolve Play: effect then send to discard (115 图书馆通行证 errata: Purge itself!)
  const h = getCardHandler(card.number);
  if (h?.onPlay) {
    const prevWipe = activeWipeEffectCard;
    if (MASS_WIPE_CARD_NUMBERS.has(card.number)) activeWipeEffectCard = card.number;
    try {
      h.onPlay(engineApi, state, side, { card, sourceUid: inst.uid });
    } finally {
      activeWipeEffectCard = prevWipe;
    }
  }
  if (card.number === '115') {
    p.purged.push(inst);
    state.fxQueue.push({ kind: 'purge-vortex', side, targetUid: inst.uid, cardNumber: card.number, rarity: card.rarity });
  } else {
    p.discard.push(inst);
  }
  checkBoardStateEffects(state);
  finalizeActionFx(state, side, card.houseId, inst.uid, stunBefore, fxStart);
  notifyCardPlayedHooks(state, side, inst);
  return true;
}

function snapshotStunned(state: BattleState): Set<string> {
  const set = new Set<string>();
  for (const s of ['player', 'ai'] as const) {
    for (const cr of state.players[s].battleline) {
      if (cr.stunned) set.add(cr.uid);
    }
  }
  return set;
}

/**
 * Automatically synthesizes symmetric Stun apply/remove lightning FX, AOE shockwaves,
 * and single-target spell/ability projectiles across ALL 370 cards!
 */
function finalizeActionFx(
  state: BattleState,
  actorSide: PlayerSide,
  houseId: HouseId,
  sourceUid: string | undefined,
  stunBefore: Set<string>,
  fxStart: number,
): void {
  // 1. Enforce Boss stun immunity first, then emit Stun diff -> stun-fx apply / remove
  enforceBossStunImmunity(state, stunBefore);
  for (const s of ['player', 'ai'] as const) {
    for (const cr of state.players[s].battleline) {
      const was = stunBefore.has(cr.uid);
      if (!was && cr.stunned) {
        state.fxQueue.push({ kind: 'stun-fx', side: s, targetUid: cr.uid, mode: 'apply' });
      } else if (was && !cr.stunned) {
        state.fxQueue.push({ kind: 'stun-fx', side: s, targetUid: cr.uid, mode: 'remove' });
      }
    }
  }

  // 2. Inspect newly added events for non-melee AOE waves or single-target projectiles
  const added = state.fxQueue.slice(fxStart);
  const hasFightClash = added.some((e) => e.kind === 'fight-clash');
  if (hasFightClash) return;

  const hitTargets = new Map<string, PlayerSide>();
  for (const e of added) {
    if (e.kind === 'damage' || e.kind === 'destroy') hitTargets.set(e.targetUid, e.targetSide);
    else if (e.kind === 'purge-vortex') hitTargets.set(e.targetUid, e.side);
    else if (e.kind === 'stun-fx' && e.mode === 'apply') hitTargets.set(e.targetUid, e.side);
  }

  if (hitTargets.size >= 2) {
    const sides = new Set(hitTargets.values());
    const scope: 'all' | 'enemy' | 'friendly' =
      sides.size > 1 ? 'all' : sides.has(actorSide) ? 'friendly' : 'enemy';
    state.fxQueue.splice(fxStart, 0, { kind: 'aoe-wave', side: actorSide, houseId, scope });
  } else if (hitTargets.size === 1) {
    const [[toUid, toSide]] = [...hitTargets.entries()];
    if (toUid && toUid !== sourceUid) {
      state.fxQueue.splice(fxStart, 0, {
        kind: 'projectile',
        fromSide: actorSide,
        fromUid: sourceUid,
        toSide,
        toUid,
        houseId,
      });
    }
  }
}

/** Check continuous state-based rules (047 不倦的克罗凯格 + Official FAQ: 0-power / lethal-damage creatures are destroyed). */
function checkBoardStateEffects(state: BattleState): void {
  let changed = true;
  let guard = 0;
  while (changed && guard < 10) {
    changed = false;
    guard += 1;
    for (const s of ['player', 'ai'] as const) {
      const opp = state.players[otherSide(s)];
      if (opp.battleline.length === 0) {
        for (const cr of state.players[s].battleline.filter((c) => c.card.number === '047')) {
          addLog(state, s, '敌方场上已无生物，「不倦的克罗凯格」自行摧毁！', 'combat');
          removeCreatureFromPlay(state, s, cr, 'discard');
          changed = true;
        }
      }
      for (const cr of [...state.players[s].battleline]) {
        const pwr = getCreaturePower(state, s, cr);
        if (cr.damage >= pwr) {
          addLog(state, s, `「${cr.card.name}」力量降至 ${pwr}（已受伤害 ${cr.damage}），被摧毁！`, 'combat');
          removeCreatureFromPlay(state, s, cr, 'discard');
          changed = true;
        }
      }
    }
  }
}

function consumeOffHouseUseAllowance(state: BattleState, side: PlayerSide, houseId: HouseId): void {
  const p = state.players[side];
  if (!state.matchConfig?.ignoreHouseRestriction && !isHouseActive(state, houseId) && houseId === 'mars' && p.marsUsableRemaining > 0) {
    p.marsUsableRemaining -= 1;
  }
}

/** Reap with a ready creature (or un-stun if stunned). */
export function reapWithCreature(state: BattleState, side: PlayerSide, uid: string): boolean {
  const attempt = checkActionAttempt(state, side, 'reap', uid);
  if (attempt.blocked) {
    if (attempt.reason) addLog(state, side, attempt.reason, 'info');
    return false;
  }
  const p = state.players[side];
  const cr = p.battleline.find((c) => c.uid === uid);
  if (!cr) return false;
  // Stunned creatures usable via fight-only effects (008 追随领袖 / 004 铁血战友 / 249 战争天启骑士) can still exhaust to remove Stun!
  if (cr.stunned) {
    if (!canUseCreature(state, side, cr)) return false;
    cr.exhausted = true;
    cr.usedThisTurn = true;
    p.creaturesUsedThisTurn += 1;
    consumeOffHouseUseAllowance(state, side, cr.card.houseId);
    recordRuleOfSix(state, cr.card.name);
    cr.stunned = false;
    state.fxQueue.push({ kind: 'stun-fx', side, targetUid: cr.uid, mode: 'remove' });
    addLog(state, side, `「${cr.card.name}」横置并解除了击晕状态。`, 'info');
    evaluateCustomOutcome(state);
    return true;
  }
  if (!canCreatureReap(state, side, cr)) return false;

  cr.exhausted = true;
  const isFirstUse = !cr.usedThisTurn;
  cr.usedThisTurn = true;
  p.creaturesUsedThisTurn += 1;
  if (side === 'player') {
    ensureMatchStats(state).reapCount += 1;
  }
  consumeOffHouseUseAllowance(state, side, cr.card.houseId);
  recordRuleOfSix(state, cr.card.name);

  state.fxQueue.push({ kind: 'reap-burst', side, sourceUid: cr.uid, cardName: cr.card.name });

  // 108 次元门: reap steals instead of gaining!
  if (p.dimensionDoorActive) {
    const stolen = stealAmber(state, side, 1);
    if (stolen === 0) addLog(state, side, `「${cr.card.name}」在「次元门」下收获，但对手已无琥珀可窃取。`, 'info');
  } else {
    gainAmber(state, side, 1, `「${cr.card.name}」收获`, { fromKind: 'reap', sourceUid: cr.uid });
  }

  // 182 水晶蜂城: +1 Æmber whenever any creature reaps
  dispatchTurnEffectsOnCreatureReaped(turnEffectHooks, state, side, cr);

  // 133 光谱隧道掘进机: draw 1 card on reap
  if (cr.tempFlankAndDrawReapThisTurn) {
    drawCards(state, side, 1);
    addLog(state, side, `「${cr.card.name}」通过「光谱隧道掘进机」收获抽 1 牌！`, 'info');
  }

  // Trigger creature + upgrade Reap effects
  const stunBefore = snapshotStunned(state);
  const fxStart = state.fxQueue.length;
  triggerReapEffects(state, side, cr);
  finalizeActionFx(state, side, cr.card.houseId, cr.uid, stunBefore, fxStart);

  // 158 火箭长靴: ready on first use this turn!
  if (isFirstUse && cr.upgrades.some((u) => u.card.number === '158') && p.battleline.includes(cr)) {
    cr.exhausted = false;
    addLog(state, side, `「火箭长靴」触发：本回合首次使用「${cr.card.name}」，将其重整！`, 'info');
  }

  checkBoardStateEffects(state);
  evaluateCustomOutcome(state);
  return true;
}

function triggerReapEffects(state: BattleState, side: PlayerSide, cr: CreatureInPlay): void {
  const h = getCardHandler(cr.card.number);
  if (h?.onReap) h.onReap(engineApi, state, side, cr);
  for (const up of cr.upgrades) {
    const uh = getCardHandler(up.card.number);
    if (uh?.onReap) uh.onReap(engineApi, state, side, cr);
  }
}

/** Initiate a Fight with a ready friendly creature. */
export function fightWithCreature(state: BattleState, side: PlayerSide, attackerUid: string, targetUid?: string): boolean {
  const attempt = checkActionAttempt(state, side, 'fight', attackerUid);
  if (attempt.blocked) {
    if (attempt.reason) addLog(state, side, attempt.reason, 'info');
    return false;
  }
  const p = state.players[side];
  const cr = p.battleline.find((c) => c.uid === attackerUid);
  if (!cr || !canUseCreature(state, side, cr)) return false;

  if (cr.stunned) {
    cr.exhausted = true;
    cr.stunned = false;
    recordRuleOfSix(state, cr.card.name);
    addLog(state, side, `「${cr.card.name}」横置并解除了击晕状态。`, 'info');
    evaluateCustomOutcome(state);
    return true;
  }

  if (!canCreatureFight(state, side, cr)) return false;
  const targets = getEligibleFightTargets(state, side, cr);
  if (targets.length === 0) return false;

  if (!targetUid) {
    state.pending = {
      kind: 'fight-target',
      prompt: `请为「${cr.card.name}」选择要战斗的敌方生物${targets.length < state.players[otherSide(side)].battleline.length ? '（嘲讽/条件生效中）' : ''}`,
      sourceUid: cr.uid,
      sourceName: cr.card.name,
      validCreatureUids: targets.map((t) => t.uid),
      effectKey: 'fight-resolve',
      optional: true,
      skipLabel: '取消战斗',
    };
    return true;
  }

  const target = targets.find((t) => t.uid === targetUid);
  if (!target) return false;
  resolveFight(state, side, cr, target);
  return true;
}

function resolveFight(state: BattleState, attackerSide: PlayerSide, attacker: CreatureInPlay, defender: CreatureInPlay): void {
  const p = state.players[attackerSide];
  if (p.cantUseCardsThisTurn) {
    addLog(state, attackerSide, `受「时间跃迁猪」限制（无法优先于许可），本回合无法使用「${attacker.card.name}」！`, 'info');
    return;
  }
  if (p.cantFightThisTurn) {
    addLog(state, attackerSide, `受不可战斗效果限制（无法优先于许可），本回合无法使用「${attacker.card.name}」发起战斗！`, 'info');
    return;
  }
  if (!canSatisfyRuleOfSix(state, attacker.card.name)) {
    addLog(state, attackerSide, `受「六次规则」限制，本回合无法第 7 次使用「${attacker.card.name}」！`, 'info');
    return;
  }
  const defSide = otherSide(attackerSide);

  // 286 闪避法印 (on EITHER board): before a creature fights, discard top of its deck; if active house, exhaust with no effect!
  const hasEvasionSigil =
    state.players.player.artifacts.some((a) => a.card.number === '286') ||
    state.players.ai.artifacts.some((a) => a.card.number === '286');
  if (hasEvasionSigil) {
    if (p.deck.length === 0 && p.discard.length > 0) {
      p.deck.push(...p.discard.splice(0));
      shuffle(p.deck);
    }
    const top = p.deck.pop();
    if (top) {
      p.discard.push(top);
      state.fxQueue.push({ kind: 'deck-top-fx', side: attackerSide, cardNumber: top.card.number, cardName: top.card.name, mode: 'discard' });
      if (isHouseActive(state, top.card.houseId)) {
        attacker.exhausted = true;
        recordRuleOfSix(state, attacker.card.name);
        addLog(state, attackerSide, `「闪避法印」触发！弃掉牌库顶「${top.card.name}」属于当前势力，「${attacker.card.name}」战斗被取消！`, 'info');
        return;
      }
    }
  }

  attacker.exhausted = true;
  const isFirstUse = !attacker.usedThisTurn;
  attacker.usedThisTurn = true;
  p.creaturesUsedThisTurn += 1;
  if (attackerSide === 'player') {
    ensureMatchStats(state).fightCount += 1;
  }
  consumeOffHouseUseAllowance(state, attackerSide, attacker.card.houseId);
  recordRuleOfSix(state, attacker.card.name);

  dispatchTurnEffectsOnCreatureFought(turnEffectHooks, state, attackerSide, attacker);

  state.fxQueue.push({
    kind: 'fight-clash',
    attackerUid: attacker.uid,
    attackerSide,
    defenderUid: defender.uid,
    defenderSide: defSide,
  });
  addLog(state, attackerSide, `${sideLabel(attackerSide)}「${attacker.card.name}」向${sideLabel(defSide)}「${defender.card.name}」发起战斗！`, 'combat');

  const atkKw = creatureKeywords(attacker, state, attackerSide);
  const defKw = creatureKeywords(defender, state, defSide);

  // Before Fight handler
  let attackerDealsNormalDmg = true;
  const atkHandler = getCardHandler(attacker.card.number);
  const fightStunBefore = snapshotStunned(state);
  if (atkHandler?.onBeforeFight) {
    const res = atkHandler.onBeforeFight(engineApi, state, attackerSide, attacker, defender);
    if (res === false) attackerDealsNormalDmg = false;
    enforceBossStunImmunity(state, fightStunBefore);
  }

  if (atkKw.assault > 0 && state.players[defSide].battleline.includes(defender)) {
    addLog(state, attackerSide, `「${attacker.card.name}」触发突袭 ${atkKw.assault}！`, 'combat');
    const r = dealDamageToCreature(state, defSide, defender, atkKw.assault, { killerSide: attackerSide, inFight: true });
    if (r.destroyed && atkHandler?.onDestroyEnemyInFight) {
      atkHandler.onDestroyEnemyInFight(engineApi, state, attackerSide, attacker, defender, defSide);
    }
  }
  if (defKw.hazardous > 0 && state.players[attackerSide].battleline.includes(attacker) && state.players[defSide].battleline.includes(defender)) {
    addLog(state, defSide, `「${defender.card.name}」触发危险 ${defKw.hazardous}！`, 'combat');
    dealDamageToCreature(state, attackerSide, attacker, defKw.hazardous, { killerSide: defSide, inFight: true });
  }

  const atkAliveBefore = state.players[attackerSide].battleline.includes(attacker);
  const defAliveBefore = state.players[defSide].battleline.includes(defender);

  if (atkAliveBefore && defAliveBefore) {
    const ignoreElusive = attacker.card.number === '363'; // 363 尼弗猿猴
    if (defKw.elusive && !defender.elusiveUsedThisTurn && !ignoreElusive) {
      defender.elusiveUsedThisTurn = true;
      state.fxQueue.push({
        kind: 'damage',
        targetUid: defender.uid,
        targetSide: defSide,
        targetName: defender.card.name,
        dealt: 0,
        blocked: 0,
        dodged: true,
        destroyed: false,
      });
      addLog(state, defSide, `「${defender.card.name}」触发遁行，闪避了本次力量伤害！`, 'combat');
    } else {
      // 192 以太蜘蛛 & 310 自我之影 deal NO damage when fighting!
      const fightPowerBoon = attackerSide === 'player' ? (state.matchConfig?.playerBoons?.bonusFightPower ?? 0) : 0;
      let atkPwr =
        !attackerDealsNormalDmg || attacker.card.number === '192' || attacker.card.number === '310'
          ? 0
          : getCreaturePower(state, attackerSide, attacker) + fightPowerBoon;
      // 029 瓦尔达: +2 damage when attacking an enemy flank creature!
      if (attacker.card.number === '029' && atkPwr > 0) {
        const dIdx = state.players[defSide].battleline.indexOf(defender);
        if (dIdx >= 0 && isCreatureOnFlank(state.players[defSide].battleline, dIdx, defender)) atkPwr += 2;
      }
      const defPwr =
        defender.card.number === '192' || defender.card.number === '310'
          ? 0
          : getCreaturePower(state, defSide, defender);

      const resDef = dealDamageToCreature(state, defSide, defender, atkPwr, { killerSide: attackerSide, inFight: true });
      let defDied = resDef.destroyed;
      if (atkKw.poison && resDef.dealt > 0 && !defDied && state.players[defSide].battleline.includes(defender)) {
        addLog(state, attackerSide, `「${attacker.card.name}」剧毒生效，直接摧毁「${defender.card.name}」！`, 'combat');
        removeCreatureFromPlay(state, defSide, defender, 'discard', { killerSide: attackerSide, inFight: true });
        defDied = true;
      }

      let atkDied = false;
      if (!atkKw.skirmish && defPwr > 0) {
        const resAtk = dealDamageToCreature(state, attackerSide, attacker, defPwr, { killerSide: defSide, inFight: true });
        atkDied = resAtk.destroyed;
        if (defKw.poison && resAtk.dealt > 0 && !atkDied && state.players[attackerSide].battleline.includes(attacker)) {
          addLog(state, defSide, `「${defender.card.name}」剧毒反击，摧毁「${attacker.card.name}」！`, 'combat');
          removeCreatureFromPlay(state, attackerSide, attacker, 'discard', { killerSide: defSide, inFight: true });
          atkDied = true;
        }
      } else if (atkKw.skirmish) {
        addLog(state, attackerSide, `「${attacker.card.name}」具有游击，免受反击伤害！`, 'combat');
      }

      // Per Official Glossary「战斗」: "after an enemy creature is destroyed fighting this creature" ONLY triggers if THIS creature survived!
      if (defDied && !atkDied && state.players[attackerSide].battleline.includes(attacker) && atkHandler?.onDestroyEnemyInFight) {
        atkHandler.onDestroyEnemyInFight(engineApi, state, attackerSide, attacker, defender, defSide);
      }
      const defHandler = getCardHandler(defender.card.number);
      if (atkDied && !defDied && state.players[defSide].battleline.includes(defender) && defHandler?.onDestroyEnemyInFight) {
        defHandler.onDestroyEnemyInFight(engineApi, state, defSide, defender, attacker, attackerSide);
      }
    }
  }

  // Trigger Fight: abilities ONLY if attacker survived!
  if (state.players[attackerSide].battleline.includes(attacker)) {
    const postFightStunBefore = snapshotStunned(state);
    if (atkHandler?.onFight) atkHandler.onFight(engineApi, state, attackerSide, attacker, defender);
    for (const up of attacker.upgrades) {
      const uh = getCardHandler(up.card.number);
      if (uh?.onFight) uh.onFight(engineApi, state, attackerSide, attacker, defender);
    }
    enforceBossStunImmunity(state, postFightStunBefore);
    // 158 火箭长靴: ready on first use this turn
    if (isFirstUse && attacker.upgrades.some((u) => u.card.number === '158') && state.players[attackerSide].battleline.includes(attacker)) {
      attacker.exhausted = false;
      addLog(state, attackerSide, `「火箭长靴」触发：本回合首次使用「${attacker.card.name}」，将其重整！`, 'info');
    }
  }
  checkBoardStateEffects(state);
  evaluateCustomOutcome(state);
}

/** Use a creature's Action: or Omni: ability (including upgrade-granted Actions like 159 易位便鞋!). */
export function useCreatureAction(state: BattleState, side: PlayerSide, uid: string): boolean {
  const attempt = checkActionAttempt(state, side, 'creature-action', uid);
  if (attempt.blocked) {
    if (attempt.reason) addLog(state, side, attempt.reason, 'info');
    return false;
  }
  const p = state.players[side];
  const cr = p.battleline.find((c) => c.uid === uid);
  if (!cr) return false;
  if (cr.stunned) {
    if (!canUseCreature(state, side, cr)) return false;
  } else if (!canCreatureAction(state, side, cr)) {
    return false;
  }
  const fullPerm = creatureHasFullUsePermission(state, side, cr);

  cr.exhausted = true;
  cr.usedThisTurn = true;
  p.creaturesUsedThisTurn += 1;
  if (fullPerm) consumeOffHouseUseAllowance(state, side, cr.card.houseId);
  recordRuleOfSix(state, cr.card.name);

  if (cr.stunned) {
    cr.stunned = false;
    addLog(state, side, `「${cr.card.name}」横置并解除了击晕状态。`, 'info');
    evaluateCustomOutcome(state);
    return true;
  }

  const h = getCardHandler(cr.card.number);
  if (side === 'player') {
    ensureMatchStats(state).creatureActionActivations += 1;
  }
  const actLabel: '行动' | '万能' = creatureHasOmni(cr) ? '万能' : '行动';
  state.fxQueue.push({ kind: 'card-activate', side, uid: cr.uid, cardNumber: cr.card.number, cardName: cr.card.name, actionType: actLabel });
  emitVisualEvent(state, {
    kind: 'card-play',
    side,
    cardNumber: cr.card.number,
    houseId: cr.card.houseId,
    title: `${sideLabel(side)}发动「${cr.card.name}」`,
    subtitle: `${cr.card.house} · 生物${actLabel}异能`,
  });
  const stunBefore = snapshotStunned(state);
  const fxStart = state.fxQueue.length;
  if (h?.onCreatureAction && (fullPerm || h.hasOmni)) h.onCreatureAction(engineApi, state, side, cr);
  for (const up of cr.upgrades) {
    const uh = getCardHandler(up.card.number);
    if (uh?.onCreatureAction && (fullPerm || uh.hasOmni)) uh.onCreatureAction(engineApi, state, side, cr);
  }
  checkBoardStateEffects(state);
  finalizeActionFx(state, side, cr.card.houseId, cr.uid, stunBefore, fxStart);
  evaluateCustomOutcome(state);
  return true;
}

/** Use a ready artifact's Action: or Omni: ability. */
export function useArtifactAction(state: BattleState, side: PlayerSide, uid: string): boolean {
  const attempt = checkActionAttempt(state, side, 'artifact-action', uid);
  if (attempt.blocked) {
    if (attempt.reason) addLog(state, side, attempt.reason, 'info');
    return false;
  }
  const p = state.players[side];
  const oppSide = otherSide(side);
  const art = p.artifacts.find((a) => a.uid === uid);
  if (!art || !canUseArtifact(state, side, art)) return false;

  // 100 触手魔 on opponent's board: pay 1 Æmber to opponent to use an artifact
  if (state.players[oppSide].battleline.some((c) => c.card.number === '100') && p.amber > 0) {
    p.amber -= 1;
    gainAmber(state, oppSide, 1, '「触手魔」征收神器使用费');
  }

  art.exhausted = true;
  if (side === 'player') {
    ensureMatchStats(state).artifactActivations += 1;
  }
  consumeOffHouseUseAllowance(state, side, art.card.houseId);
  recordRuleOfSix(state, art.card.name);

  // 156 维兰鉴定师: whenever you use an artifact, gain 1 Æmber!
  const appraisers = p.battleline.filter((c) => c.card.number === '156').length;
  if (appraisers > 0) gainAmber(state, side, appraisers, '「维兰鉴定师」神器鉴定');

  const h = getCardHandler(art.card.number);
  const actLabel: '行动' | '万能' = artifactHasOmni(art) ? '万能' : '行动';
  state.fxQueue.push({ kind: 'card-activate', side, uid: art.uid, cardNumber: art.card.number, cardName: art.card.name, actionType: actLabel });
  emitVisualEvent(state, {
    kind: 'card-play',
    side,
    cardNumber: art.card.number,
    houseId: art.card.houseId,
    title: `${sideLabel(side)}发动「${art.card.name}」`,
    subtitle: `${art.card.house} · 神器${actLabel}异能`,
  });
  const stunBefore = snapshotStunned(state);
  const fxStart = state.fxQueue.length;
  if (h?.onArtifactAction) {
    const prevWipe = activeWipeEffectCard;
    if (MASS_WIPE_CARD_NUMBERS.has(art.card.number)) activeWipeEffectCard = art.card.number;
    try {
      h.onArtifactAction(engineApi, state, side, art);
    } finally {
      activeWipeEffectCard = prevWipe;
    }
  }
  checkBoardStateEffects(state);
  finalizeActionFx(state, side, art.card.houseId, art.uid, stunBefore, fxStart);
  evaluateCustomOutcome(state);
  return true;
}

/** Cancel a cancellable or optional ("可以..." / "最多N个..." / manual fight) pending prompt. */
export function cancelPendingChoice(state: BattleState): void {
  if (!state.pending) return;
  if (state.pending.kind === 'flank' || state.pending.optional) {
    if (state.pending.optional && state.pending.kind !== 'fight-target') {
      addLog(state, state.activeSide, `${sideLabel(state.activeSide)}结束了「${state.pending.sourceName}」的可选选择。`, 'info');
    }
    state.pending = null;
  }
}

/** Resolve any active `state.pending` interactive player choice. */
export function resolvePendingChoice(state: BattleState, choiceValue: string): void {
  const pending = state.pending;
  if (!pending) return;
  const side = state.activeSide;
  const p = state.players[side];
  state.pending = null;

  if (pending.kind === 'forge-split') {
    const cost = Number(pending.extra?.cost ?? 6);
    const fromStep1 = Boolean(pending.extra?.fromStep1);
    const reason = pending.extra?.reason ? String(pending.extra.reason) : undefined;
    const safeSpend = Number(choiceValue);
    forgeKeyNow(state, side, cost, reason || undefined, { fromStep1, forcedSafeSpend: Number.isFinite(safeSpend) ? safeSpend : 0 });
    if (fromStep1 && (state.phase as string) !== 'game-over') {
      enterPostForgePhase(state);
    }
    return;
  }

  if (pending.kind === 'flank') {
    const flank = choiceValue === 'left' ? 'left' : 'right';
    const inst = p.hand.find((c) => c.uid === pending.sourceUid);
    if (inst) commitPlayHandCard(state, side, inst, flank, false);
    return;
  }

  if (pending.kind === 'fight-target') {
    const attacker = p.battleline.find((c) => c.uid === pending.sourceUid);
    const defender = state.players[otherSide(side)].battleline.find((c) => c.uid === choiceValue);
    if (attacker && defender) {
      resolveFight(state, side, attacker, defender);

      // Handle chained fights (223 以寡敌众, 013 无情突袭, 334 侦察)
      const remFights = Number(pending.extra?.fightCountRemaining ?? 0) - 1;
      const foughtSet = new Set(String(pending.extra?.foughtUids ?? '').split(',').filter(Boolean));
      foughtSet.add(defender.uid);
      if (remFights > 0 && p.battleline.includes(attacker)) {
        const nextTargets = getEligibleFightTargets(state, side, attacker).filter((t) => !foughtSet.has(t.uid));
        if (nextTargets.length > 0) {
          attacker.exhausted = false;
          engineApi.readyAndFight(state, side, attacker, {
            fightCountRemaining: remFights,
            onDoneKey: pending.extra?.onDoneKey ? String(pending.extra.onDoneKey) : undefined,
          });
          const nextPending = state.pending as PendingChoice | null;
          if (nextPending) {
            state.pending = {
              ...nextPending,
              validCreatureUids: nextTargets.map((t) => t.uid),
              extra: { ...(nextPending.extra ?? {}), foughtUids: [...foughtSet].join(',') },
            };
          }
          return;
        }
      }
      const onDoneKey = pending.extra?.onDoneKey ? String(pending.extra.onDoneKey) : '';
      const chainSourceUid = String(pending.extra?.originSourceUid ?? '') || 'action-hand-origin';
      if (onDoneKey.startsWith('013:')) {
        const [, stepStr, usedCsv] = onDoneKey.split(':');
        const step = Number(stepStr || 2);
        const usedSet = new Set((usedCsv || '').split(',').filter(Boolean));
        const nextAllies = p.battleline.filter((c) => !usedSet.has(c.uid));
        if (step <= 3 && nextAllies.length > 0) {
          engineApi.promptCreature(state, side, chainSourceUid, '无情突袭', nextAllies, '013', 'assault-pick', `「无情突袭」(${step}/3)：可继续选择要重整并战斗的友方生物（或结束）`, {
            optional: true,
            skipLabel: '结束选择',
            extra: { step, used: [...usedSet].join(','), originSourceUid: chainSourceUid },
          });
        }
      } else if (onDoneKey.startsWith('334:')) {
        const firstUid = onDoneKey.slice(4);
        const nextAllies = p.battleline.filter((c) => c.uid !== firstUid);
        if (nextAllies.length > 0) {
          engineApi.promptCreature(state, side, chainSourceUid, '侦察', nextAllies, '334', 'scout-2', '「侦察」(2/2)：可继续选择第 2 个获得游击并战斗的友方生物（或结束）', {
            optional: true,
            skipLabel: '结束选择',
            extra: { originSourceUid: chainSourceUid },
          });
        }
      }
    }
    return;
  }

  if (pending.effectKey.startsWith('attach-upgrade:')) {
    const upNum = pending.effectKey.slice('attach-upgrade:'.length);
    const tf = findCreature(state, choiceValue);
    if (tf) {
      const stunBefore = snapshotStunned(state);
      const card = getCardByNumber(upNum);
      tf.creature.upgrades.push({ uid: pending.sourceUid, card, owner: side });
      addLog(state, side, `升级「${card.name}」已附着到「${tf.creature.card.name}」。`, 'info');
      const h = getCardHandler(upNum);
      if (h?.onPlay) h.onPlay(engineApi, state, side, { card, sourceUid: pending.sourceUid, attachedTo: { side: tf.side, creature: tf.creature } });
      enforceBossStunImmunity(state, stunBefore);
    }
    evaluateCustomOutcome(state);
    return;
  }

  // Dispatch to card handler's onResolvePending
  if (pending.handlerCardNumber) {
    const stunBefore = snapshotStunned(state);
    const fxStart = state.fxQueue.length;
    const h = getCardHandler(pending.handlerCardNumber);
    if (h?.onResolvePending) h.onResolvePending(engineApi, state, side, pending, choiceValue);
    const srcHouse = getCardByNumber(pending.handlerCardNumber).houseId;
    finalizeActionFx(state, side, srcHouse, pending.sourceUid, stunBefore, fxStart);
  }
  checkBoardStateEffects(state);
  evaluateCustomOutcome(state);
}

/** End of Step 3 -> Step 4 (Ready Cards) -> Step 5 (Draw to hand limit + modifiers + chains) -> Next Turn! */
export function endTurn(state: BattleState): void {
  if (state.phase !== 'main' || state.pending !== null) return;
  const side = state.activeSide;
  const attempt = checkActionAttempt(state, side, 'end-turn', '');
  if (attempt.blocked) {
    if (attempt.reason) addLog(state, side, attempt.reason, 'info');
    return;
  }
  const oppSide = otherSide(side);
  const p = state.players[side];
  const opp = state.players[oppSide];

  // Remember turn stats for opponent's upcoming turn checks (064, 066, 326)
  p.forgedKeyLastTurn = p.forgedKeyThisTurn;
  p.creaturesPlayedLastTurn = p.creaturesPlayedThisTurn;

  // End-of-turn creature hooks (045 游荡食人魔, 095 跛行鬼) BEFORE resetting counters!
  for (const cr of [...p.battleline]) {
    const h = getCardHandler(cr.card.number);
    if (h?.onTurnEnd) h.onTurnEnd(engineApi, state, side, cr);
  }

  // Clear per-turn active modifiers (single decoupled call clears ALL stackable turnEffects!)
  clearTurnEffects(p);
  p.warHorsemanActive = false;
  p.dimensionDoorActive = false;
  p.phaseShiftRemaining = 0;
  p.witchOfWildsUsedThisTurn = false;
  p.shieldOfJusticeActive = false;
  p.noElusiveThisTurn = false;
  p.cantPlayMoreCardsThisTurn = false;
  p.marsUsableRemaining = 0;
  p.sanctumUsableThisTurn = false;
  p.untamedUsableThisTurn = false;
  p.fightAllowedHousesThisTurn = [];
  p.forcedHouseThisTurn = null;
  p.cantPlayActionsThisTurn = false;
  p.cantPlayCreaturesThisTurn = false;
  p.cantFightThisTurn = false;
  p.cantUseCardsThisTurn = false;
  p.interdimensionalGraftThisTurn = false;

  // Step 4: Ready all friendly creatures & artifacts
  for (const cr of p.battleline) cr.exhausted = false;
  for (const art of p.artifacts) art.exhausted = false;

  // Step 5: Draw cards up to hand limit (default 6 + boon extraHandSize + 145 母机 + 135 嚎叫的坑洞 - 099 魅魔 - chain penalty)
  const motherBonus = p.battleline.filter((c) => c.card.number === '145').length;
  const pitBonus =
    state.players.player.artifacts.filter((a) => a.card.number === '135').length +
    state.players.ai.artifacts.filter((a) => a.card.number === '135').length;
  const succubusPenalty = opp.battleline.filter((c) => c.card.number === '099').length;
  const configuredBaseHand = state.matchConfig?.baseHandLimit?.[side] ?? 6;
  const boonExtraHand = side === 'player' ? (state.matchConfig?.playerBoons?.extraHandSize ?? 0) : 0;
  const baseLimit = Math.max(0, configuredBaseHand + boonExtraHand + motherBonus + pitBonus - succubusPenalty);
  const penalty = chainDrawPenalty(p.chains);
  const effectiveLimit = Math.max(0, baseLimit - penalty);
  const wouldDrawWithoutChains = Math.max(0, baseLimit - p.hand.length);
  const rawToDraw = Math.max(0, effectiveLimit - p.hand.length);
  const turnDrawCap = state.matchConfig?.drawPerTurnCap?.[side];
  const actualToDraw = turnDrawCap !== undefined ? Math.min(rawToDraw, Math.max(0, turnDrawCap)) : rawToDraw;

  if (actualToDraw > 0) {
    const drawn = drawCards(state, side, actualToDraw);
    addLog(state, side, `${sideLabel(side)}重整所有卡牌并补充抽取了 ${drawn} 张手牌（手牌 ${p.hand.length} 张）。`, 'info');
  } else {
    addLog(state, side, `${sideLabel(side)}重整了所有卡牌。`, 'info');
  }

  if (p.chains > 0 && wouldDrawWithoutChains > rawToDraw) {
    p.chains -= 1;
    state.fxQueue.push({ kind: 'chain-fx', side, delta: -1 });
    addLog(state, side, `${sideLabel(side)}因枷锁少抽牌，卸除了 1 层枷锁（剩余 ${p.chains} 层）。`, 'info');
  }

  // Scenario end-of-turn hooks & custom outcome checks (before Check alert & puzzle turnLimit)
  for (const hook of getActiveHooks(state)) {
    if (hook.onTurnEnd) hook.onTurnEnd(engineApi, state, side);
  }
  if (evaluateCustomOutcome(state) || (state.phase as string) === 'game-over') return;

  // Puzzle / timed scenario turn limit: if player finishes `turnLimit` player turns without winning, AI wins
  const turnLimit = state.matchConfig?.initialSetup?.turnLimit;
  if (turnLimit !== undefined && turnLimit > 0 && side === 'player' && state.winner === null) {
    const playerTurnsCompleted = Math.ceil(state.turn / 2);
    if (playerTurnsCompleted >= turnLimit) {
      state.winner = 'ai';
      state.phase = 'game-over';
      state.customOutcomeReason = `未能在限定 ${turnLimit} 回合内达成胜利目标，残局挑战失败。`;
      addLog(state, 'system', state.customOutcomeReason, 'forge');
      return;
    }
  }

  if (isInCheck(state, side)) {
    state.fxQueue.push({ kind: 'check-alert', side });
    addLog(state, side, `⚡ ${sideLabel(side)}报将（Check）！下回合将满足熔铸王冠碎片条件！`, 'forge');
    if (side === 'ai') {
      aiEnteredCheckByState.set(state, true);
    }
  } else if (side === 'ai') {
    aiEnteredCheckByState.set(state, false);
  }

  if (side === 'player' && aiEnteredCheckByState.get(state)) {
    // Check whether Player denied AI's Check during Player's turn (via steal/capture/loss, +cost, or Miasma skip)!
    const aiCanStillForge =
      !opp.skipForgeNextTurn &&
      !opp.artifacts.some((a) => a.card.number === '295') &&
      isInCheck(state, 'ai');
    if (!aiCanStillForge) {
      ensureMatchStats(state).enemyChecksDenied += 1;
    }
    aiEnteredCheckByState.set(state, false);
  }

  syncNewPlayerArchives(state);

  const endedSide = side;
  state.activeSide = oppSide;
  state.turn += 1;
  beginTurnStep1(state);
  if (!state.lastForgedEvent && (state.phase as string) !== 'game-over') {
    emitVisualEvent(state, {
      kind: 'turn-end',
      side: endedSide,
      title: `${sideLabel(endedSide)}回合结束`,
      subtitle: `第 ${state.turn} 回合 · ${oppSide === 'player' ? '{{P1_NEXT_SUB}}' : '{{P2_NEXT_SUB}}'}`,
    });
  }
}

function unpackPromptOpts(
  arg?: Readonly<Record<string, string | number | boolean>> | PromptOptions,
): { optional?: boolean; skipLabel?: string; extra?: Readonly<Record<string, string | number | boolean>> } {
  if (!arg) return {};
  if ('optional' in arg || 'skipLabel' in arg || 'extra' in arg) {
    const o = arg as PromptOptions;
    return { optional: o.optional, skipLabel: o.skipLabel, extra: o.extra };
  }
  return { extra: arg as Readonly<Record<string, string | number | boolean>> };
}

/** Concrete CardEngineApi passed to all 370 card handlers in `assets/game/cards/`. */
const engineApi: CardEngineApi = {
  otherSide,
  sideLabel,
  isAutomated: isAutomatedSide,
  addLog,
  addTurnEffect: (state, side, effectId, stacks = 1) => addTurnEffect(state.players[side], effectId, stacks),
  getTurnEffectStacks: (state, side, effectId) => getTurnEffectStacks(state.players[side], effectId),
  shuffle,
  isOnFlank,
  getNeighbors,
  getCreaturePower,
  getCreatureArmor,
  getForgeCost,
  getCrownsToWin,
  getBattlelineLimit,
  creatureKeywords: (state, side, cr) => creatureKeywords(cr, state, side),
  allCreatures,
  allArtifacts,
  findCreature,
  findArtifact,
  drawCards,
  gainAmber,
  loseAmber,
  stealAmber,
  captureAmber,
  gainChains,
  discardRandomHandCard,
  archiveCardFromHand(state, side, cardUid) {
    const p = state.players[side];
    const idx = p.hand.findIndex((c) => c.uid === cardUid);
    if (idx < 0) return null;
    const [inst] = p.hand.splice(idx, 1);
    if (!inst) return null;
    p.archive.push(inst);
    state.fxQueue.push({
      kind: 'zone-fly',
      fromSide: side,
      toSide: side,
      fromZone: 'hand',
      cardNumber: inst.card.number,
      cardName: inst.card.name,
      dest: 'archive',
      hiddenFace: side === 'ai',
    });
    addLog(state, side, `${sideLabel(side)}归档了 1 张手牌（当前归档区 ${p.archive.length} 张）。`, 'info');
    return inst;
  },
  archivePermanent(state, archiveOwner, targetSide, uid, isArtifact) {
    if (isArtifact) {
      const af = findArtifact(state, uid);
      if (!af || af.side !== targetSide) return false;
      removeArtifactFromPlay(state, targetSide, af.artifact, 'archive');
      return true;
    }
    const cf = findCreature(state, uid);
    if (!cf || cf.side !== targetSide) return false;
    removeCreatureFromPlay(state, targetSide, cf.creature, 'archive', { archiveToSide: archiveOwner });
    return true;
  },
  purgeFromDiscard(state, discardOwner, cardUid) {
    const p = state.players[discardOwner];
    const idx = p.discard.findIndex((c) => c.uid === cardUid);
    if (idx < 0) return null;
    const [inst] = p.discard.splice(idx, 1);
    if (!inst) return null;
    p.purged.push(inst);
    return inst;
  },
  purgeFromHand(state, side, cardUid) {
    const p = state.players[side];
    const idx = p.hand.findIndex((c) => c.uid === cardUid);
    if (idx < 0) return null;
    const [inst] = p.hand.splice(idx, 1);
    if (!inst) return null;
    p.purged.push(inst);
    return inst;
  },
  purgeCreature(state, targetSide, cr) {
    removeCreatureFromPlay(state, targetSide, cr, 'purge');
  },
  dealDamage: dealDamageToCreature,
  healCreature,
  removeCreature: removeCreatureFromPlay,
  removeArtifact: removeArtifactFromPlay,
  takeControlOfCreature(state, newController, oldController, cr, stolenByUid) {
    if (newController === oldController) return;
    const oldBl = state.players[oldController].battleline;
    const idx = oldBl.indexOf(cr);
    if (idx < 0) return;
    const limit = getBattlelineLimit(state, newController);
    if (state.players[newController].battleline.length >= limit) return;
    oldBl.splice(idx, 1);
    cr.exhausted = true;
    if (stolenByUid !== undefined) cr.stolenByUid = stolenByUid;
    state.players[newController].battleline.push(cr);
    state.fxQueue.push({ kind: 'control-steal', fromSide: oldController, toSide: newController, targetUid: cr.uid });
  },
  takeControlOfArtifact(state, newController, oldController, art, forceShadowIfOffDeck) {
    if (newController === oldController) return;
    const oldArts = state.players[oldController].artifacts;
    const idx = oldArts.indexOf(art);
    if (idx < 0) return;
    oldArts.splice(idx, 1);
    art.exhausted = true;
    if (forceShadowIfOffDeck && !state.players[newController].houses.includes(art.card.houseId)) {
      art.effectiveHouse = 'shadows';
    }
    state.players[newController].artifacts.push(art);
    state.fxQueue.push({ kind: 'control-steal', fromSide: oldController, toSide: newController, targetUid: art.uid });
  },
  swapFriendlyCreatures(state, side, uidA, uidB) {
    const bl = state.players[side].battleline;
    const iA = bl.findIndex((c) => c.uid === uidA);
    const iB = bl.findIndex((c) => c.uid === uidB);
    if (iA >= 0 && iB >= 0 && iA !== iB) {
      [bl[iA], bl[iB]] = [bl[iB]!, bl[iA]!];
    }
  },
  readyAndFight(state, side, cr, extra) {
    const p = state.players[side];
    // Step 1: Always ready the friendly creature first
    cr.exhausted = false;

    const triggerChainedNext = (): void => {
      const onDoneKey = extra?.onDoneKey ?? '';
      const chainSourceUid = extra?.originSourceUid || 'action-hand-origin';
      if (onDoneKey.startsWith('013:')) {
        const [, stepStr, usedCsv] = onDoneKey.split(':');
        const step = Number(stepStr || 2);
        const usedSet = new Set((usedCsv || '').split(',').filter(Boolean));
        const nextAllies = p.battleline.filter((c) => !usedSet.has(c.uid));
        if (step <= 3 && nextAllies.length > 0) {
          engineApi.promptCreature(
            state,
            side,
            chainSourceUid,
            '无情突袭',
            nextAllies,
            '013',
            'assault-pick',
            `「无情突袭」(${step}/3)：可继续选择要重整并战斗的友方生物（或结束）`,
            {
              optional: true,
              skipLabel: '结束选择',
              extra: { step, used: [...usedSet].join(','), originSourceUid: chainSourceUid },
            },
          );
        }
      } else if (onDoneKey.startsWith('334:')) {
        const firstUid = onDoneKey.slice(4);
        const nextAllies = p.battleline.filter((c) => c.uid !== firstUid);
        if (nextAllies.length > 0) {
          engineApi.promptCreature(
            state,
            side,
            chainSourceUid,
            '侦察',
            nextAllies,
            '334',
            'scout-2',
            '「侦察」(2/2)：可继续选择第 2 个获得游击并战斗的友方生物（或结束）',
            {
              optional: true,
              skipLabel: '结束选择',
              extra: { originSourceUid: chainSourceUid },
            },
          );
        }
      }
    };

    // Step 2: Check whether this creature can legally trigger a fight right now (Rule of Six: "cannot" beats "must"!)
    if (!canSatisfyRuleOfSix(state, cr.card.name)) {
      addLog(state, side, `「${cr.card.name}」已重整，但受「六次规则」限制本回合无法再次战斗，保持重整状态。`, 'info');
      triggerChainedNext();
      return;
    }
    const targets = p.cantFightThisTurn ? [] : getEligibleFightTargets(state, side, cr);
    if (targets.length === 0) {
      // Cannot fight -> stay READY (exhausted = false); player can still use it normally if it matches active house!
      addLog(state, side, `「${cr.card.name}」已重整（当前无可战斗目标，保持重整状态）。`, 'info');
      triggerChainedNext();
      return;
    }

    if (cr.stunned) {
      cr.stunned = false;
      cr.exhausted = true;
      recordRuleOfSix(state, cr.card.name);
      addLog(state, side, `「${cr.card.name}」重整后尝试战斗，改为解除击晕并横置。`, 'info');
      triggerChainedNext();
      return;
    }

    // Step 3: Can fight -> MUST fight a legal enemy creature (mandatory, non-cancellable!)
    if (isAutomatedSide(state, side)) {
      let chosen = targets[0]!;
      if (aiPromptResolver?.pickReadyAndFightTarget) {
        const pickedUid = aiPromptResolver.pickReadyAndFightTarget(state, side, cr, targets);
        const matched = pickedUid ? targets.find((t) => t.uid === pickedUid) : undefined;
        if (matched) chosen = matched;
      }
      resolveFight(state, side, cr, chosen);
      triggerChainedNext();
      return;
    }
    state.pending = {
      kind: 'fight-target',
      prompt: `「${cr.card.name}」已重整，必须选择 1 个敌方生物进行战斗`,
      sourceUid: cr.uid,
      sourceName: cr.card.name,
      validCreatureUids: targets.map((t) => t.uid),
      effectKey: 'fight-resolve',
      optional: false,
      extra: {
        forcedFight: 1,
        ...(extra?.fightCountRemaining ? { fightCountRemaining: extra.fightCountRemaining } : {}),
        ...(extra?.onDoneKey ? { onDoneKey: extra.onDoneKey } : {}),
        ...(extra?.originSourceUid ? { originSourceUid: extra.originSourceUid } : {}),
      },
    };
  },
  forceFightTarget(state, attackerSide, attacker, defender) {
    resolveFight(state, attackerSide, attacker, defender);
  },
  playCardDirectly(state, side, inst, options) {
    const ok = commitPlayHandCard(state, side, inst, 'right', Boolean(options?.free));
    if (ok && options?.ready) {
      const f = findCreature(state, inst.uid);
      if (f) f.creature.exhausted = false;
    }
    return ok;
  },
  putCreatureIntoPlay(state, side, inst, options) {
    const p = state.players[side];
    const limit = getBattlelineLimit(state, side);
    if (limit <= 0) return null;
    const flank = options?.flank ?? 'right';
    if (p.battleline.length >= limit) {
      if (!state.matchConfig?.overflowBounceFlank || p.battleline.length === 0) return null;
      const opposite = flank === 'left' ? p.battleline[p.battleline.length - 1]! : p.battleline[0]!;
      addLog(state, side, `战线已达上限（${limit}），对侧侧翼「${opposite.card.name}」被引力弹射进归档区！`, 'info');
      removeCreatureFromPlay(state, side, opposite, 'archive');
    }
    const cfgEnterReady =
      state.matchConfig?.creaturesEnterReady === true ||
      (state.matchConfig?.creaturesEnterReady === 'player' && side === 'player');
    const enterReady = Boolean(options?.ready || cfgEnterReady);
    const cr: CreatureInPlay = {
      uid: inst.uid,
      card: inst.card,
      owner: inst.owner,
      exhausted: !enterReady,
      damage: 0,
      armorUsed: 0,
      capturedAmber: 0,
      stunned: false,
      powerCounters: 0,
      elusiveUsedThisTurn: false,
      upgrades: [],
    };
    if (flank === 'left') p.battleline.unshift(cr);
    else p.battleline.push(cr);
    state.fxQueue.push({ kind: 'summon', uid: cr.uid, side, cardType: '生物' });
    return cr;
  },
  useArtifactAsController(state, actorSide, _artSide, art) {
    if (state.players[actorSide].cantUseCardsThisTurn) {
      addLog(state, actorSide, `受「时间跃迁猪」限制（无法优先于许可），本回合无法借用神器「${art.card.name}」！`, 'info');
      return;
    }
    if (!canSatisfyRuleOfSix(state, art.card.name)) {
      addLog(state, actorSide, `受「六次规则」限制，本回合无法再次借用「${art.card.name}」！`, 'info');
      return;
    }
    art.exhausted = true;
    recordRuleOfSix(state, art.card.name);
    const h = getCardHandler(art.card.number);
    if (h?.onArtifactAction) {
      addLog(state, actorSide, `${sideLabel(actorSide)}借用了神器「${art.card.name}」的效果！`, 'info');
      const prevWipe = activeWipeEffectCard;
      if (MASS_WIPE_CARD_NUMBERS.has(art.card.number)) activeWipeEffectCard = art.card.number;
      try {
        h.onArtifactAction(engineApi, state, actorSide, art);
      } finally {
        activeWipeEffectCard = prevWipe;
      }
    }
  },
  forgeKeyNow(state, side, cost, reason) {
    return forgeKeyNow(state, side, cost, reason);
  },
  unforgeOpponentKey(state, oppSide, reason) {
    const opp = state.players[oppSide];
    if (opp.crowns <= 0) return false;
    opp.crowns -= 1;
    state.fxQueue.push({ kind: 'unforge-shard', side: oppSide, remainingCrowns: opp.crowns });
    addLog(state, otherSide(oppSide), `${reason}熔毁了${sideLabel(oppSide)}的 1 枚王冠碎片（剩余 ${opp.crowns}/${getCrownsToWin(state, oppSide)}）！`, 'forge');
    return true;
  },
  triggerReapEffect: triggerReapEffects,
  triggerPlayEffect(state, side, card, sourceUid) {
    const h = getCardHandler(card.number);
    if (h?.onPlay) {
      const prevWipe = activeWipeEffectCard;
      if (MASS_WIPE_CARD_NUMBERS.has(card.number)) activeWipeEffectCard = card.number;
      try {
        h.onPlay(engineApi, state, side, { card, sourceUid });
      } finally {
        activeWipeEffectCard = prevWipe;
      }
    }
  },
  emitDeckTopFx(state, side, card, mode, detail, options) {
    state.fxQueue.push({
      kind: 'deck-top-fx',
      side,
      cardNumber: card.number,
      cardName: card.name,
      mode,
      detail,
      hiddenFace: options?.hiddenFace,
    });
  },
  emitZoneFly(state, evt) {
    state.fxQueue.push({ kind: 'zone-fly', ...evt });
  },
  emitShuffleFx(state, side, reason) {
    state.fxQueue.push({ kind: 'deck-shuffle-fx', side, reason });
  },
  emitArtifactAmberStore(state, side, artUid, amount) {
    state.fxQueue.push({ kind: 'amber-capture', fromSide: side, toSide: side, targetUid: artUid, amount });
  },
  promptCreature(state, side, sourceUid, sourceName, candidates, handlerCardNumber, effectKey, prompt, extraOrOpts) {
    if (candidates.length === 0) return;
    const { optional, skipLabel, extra } = unpackPromptOpts(extraOrOpts);
    if (isAutomatedSide(state, side)) {
      const ctx: AiPromptContext = { sourceUid, sourceName, handlerCardNumber, effectKey, prompt, optional, extra };
      let pick: CreatureInPlay | undefined;
      if (aiPromptResolver?.pickCreature) {
        const pickedUid = aiPromptResolver.pickCreature(state, side, candidates, ctx);
        if (pickedUid === null && optional) return;
        if (pickedUid) pick = candidates.find((c) => c.uid === pickedUid);
      }
      if (!pick) {
        const oppSide = otherSide(side);
        const isPositive = /heal|ready|cap|inspire|buff|terix|smith|ulik|remiel|spymaster|bauble|slippers|hounds|tunneler|swap/i.test(effectKey);
        const preferred = candidates.filter((c) => {
          const f = findCreature(state, c.uid);
          return f ? (isPositive ? f.side === side : f.side === oppSide) : false;
        });
        if (optional && preferred.length === 0) return;
        pick = preferred[0] ?? candidates[0]!;
      }
      const h = getCardHandler(handlerCardNumber);
      if (h?.onResolvePending) {
        h.onResolvePending(engineApi, state, side, {
          kind: 'creature-target', prompt, sourceUid, sourceName, effectKey, handlerCardNumber, optional, skipLabel, extra,
        }, pick.uid);
      }
      return;
    }
    state.pending = {
      kind: 'creature-target',
      prompt,
      sourceUid,
      sourceName,
      validCreatureUids: candidates.map((c) => c.uid),
      effectKey,
      handlerCardNumber,
      optional,
      skipLabel,
      extra,
    };
  },
  promptArtifact(state, side, sourceUid, sourceName, candidates, handlerCardNumber, effectKey, prompt, extraOrOpts) {
    if (candidates.length === 0) return;
    const { optional, skipLabel, extra } = unpackPromptOpts(extraOrOpts);
    if (isAutomatedSide(state, side)) {
      const ctx: AiPromptContext = { sourceUid, sourceName, handlerCardNumber, effectKey, prompt, optional, extra };
      let pick: ArtifactInPlay | undefined;
      if (aiPromptResolver?.pickArtifact) {
        const pickedUid = aiPromptResolver.pickArtifact(state, side, candidates, ctx);
        if (pickedUid === null && optional) return;
        if (pickedUid) pick = candidates.find((a) => a.uid === pickedUid);
      }
      if (!pick) {
        const oppSide = otherSide(side);
        const oppPick = candidates.find((a) => findArtifact(state, a.uid)?.side === oppSide);
        if (optional && !oppPick) return;
        pick = oppPick ?? candidates[0]!;
      }
      const h = getCardHandler(handlerCardNumber);
      if (h?.onResolvePending) {
        h.onResolvePending(engineApi, state, side, {
          kind: 'artifact-target', prompt, sourceUid, sourceName, effectKey, handlerCardNumber, optional, skipLabel, extra,
        }, pick.uid);
      }
      return;
    }
    state.pending = {
      kind: 'artifact-target',
      prompt,
      sourceUid,
      sourceName,
      validArtifactUids: candidates.map((a) => a.uid),
      effectKey,
      handlerCardNumber,
      optional,
      skipLabel,
      extra,
    };
  },
  promptPermanent(state, side, sourceUid, sourceName, creatures, artifacts, handlerCardNumber, effectKey, prompt, extraOrOpts) {
    if (creatures.length === 0 && artifacts.length === 0) return;
    const { optional, skipLabel, extra } = unpackPromptOpts(extraOrOpts);
    if (isAutomatedSide(state, side)) {
      const ctx: AiPromptContext = { sourceUid, sourceName, handlerCardNumber, effectKey, prompt, optional, extra };
      const oppSide = otherSide(side);
      const isFriendlySelfSac = /friendly/i.test(effectKey);
      let pickedUid: string | null = null;
      if (!isFriendlySelfSac) {
        if (creatures.length > 0 && aiPromptResolver?.pickCreature) {
          pickedUid = aiPromptResolver.pickCreature(state, side, creatures, ctx);
        }
        if (!pickedUid && creatures.length > 0) {
          const sorted = [...creatures].sort((a, b) => getCreaturePower(state, oppSide, b) - getCreaturePower(state, oppSide, a));
          pickedUid = sorted[0]?.uid ?? null;
        }
        if (!pickedUid && artifacts.length > 0) {
          pickedUid = aiPromptResolver?.pickArtifact?.(state, side, artifacts, ctx) ?? artifacts[0]!.uid;
        }
      } else {
        // When choosing a friendly permanent to destroy (e.g. Neutron Shark):
        // if opponent has no targets left, destroy Neutron Shark itself to stop wiping own board;
        // otherwise sacrifice weakest non-source friendly permanent first.
        const opp = state.players[oppSide];
        const selfCr = creatures.find((c) => c.uid === sourceUid);
        if (opp.battleline.length + opp.artifacts.length === 0 && selfCr) {
          pickedUid = selfCr.uid;
        } else {
          const otherCreatures = creatures.filter((c) => c.uid !== sourceUid);
          if (otherCreatures.length > 0) {
            const sorted = [...otherCreatures].sort((a, b) => getCreaturePower(state, side, a) - getCreaturePower(state, side, b));
            pickedUid = sorted[0]!.uid;
          } else if (artifacts.length > 0) {
            pickedUid = artifacts[0]!.uid;
          } else if (selfCr) {
            pickedUid = selfCr.uid;
          }
        }
      }
      if (!pickedUid) return;
      const h = getCardHandler(handlerCardNumber);
      if (h?.onResolvePending) {
        h.onResolvePending(engineApi, state, side, {
          kind: 'permanent-target',
          prompt,
          sourceUid,
          sourceName,
          validCreatureUids: creatures.map((c) => c.uid),
          validArtifactUids: artifacts.map((a) => a.uid),
          effectKey,
          handlerCardNumber,
          optional,
          skipLabel,
          extra,
        }, pickedUid);
      }
      return;
    }
    state.pending = {
      kind: 'permanent-target',
      prompt,
      sourceUid,
      sourceName,
      validCreatureUids: creatures.map((c) => c.uid),
      validArtifactUids: artifacts.map((a) => a.uid),
      effectKey,
      handlerCardNumber,
      optional,
      skipLabel,
      extra,
    };
  },
  promptHand(state, side, sourceUid, sourceName, candidates, handlerCardNumber, effectKey, prompt, extraOrOpts) {
    if (candidates.length === 0) return;
    const { optional, skipLabel, extra } = unpackPromptOpts(extraOrOpts);
    if (isAutomatedSide(state, side)) {
      const ctx: AiPromptContext = { sourceUid, sourceName, handlerCardNumber, effectKey, prompt, optional, extra };
      let pick: CardInstance | undefined;
      if (aiPromptResolver?.pickHand) {
        const pickedUid = aiPromptResolver.pickHand(state, side, candidates, ctx);
        if (pickedUid === null && optional) return;
        if (pickedUid) pick = candidates.find((c) => c.uid === pickedUid);
      }
      if (!pick) {
        pick = candidates.find((c) => !isHouseActive(state, c.card.houseId)) ?? candidates[0]!;
      }
      const h = getCardHandler(handlerCardNumber);
      if (h?.onResolvePending) {
        h.onResolvePending(engineApi, state, side, {
          kind: 'hand-archive', prompt, sourceUid, sourceName, effectKey, handlerCardNumber, optional, skipLabel, extra,
        }, pick.uid);
      }
      return;
    }
    state.pending = {
      kind: 'hand-archive',
      prompt,
      sourceUid,
      sourceName,
      validHandUids: candidates.map((c) => c.uid),
      effectKey,
      handlerCardNumber,
      optional,
      skipLabel,
      extra,
    };
  },
  promptDiscard(state, side, discardOwnerSide, sourceUid, sourceName, candidates, handlerCardNumber, effectKey, prompt, extraOrOpts) {
    if (candidates.length === 0) return;
    const { optional, skipLabel, extra } = unpackPromptOpts(extraOrOpts);
    if (isAutomatedSide(state, side)) {
      const ctx: AiPromptContext = { sourceUid, sourceName, handlerCardNumber, effectKey, prompt, optional, extra };
      let pick: CardInstance | undefined;
      if (aiPromptResolver?.pickDiscard) {
        const pickedUid = aiPromptResolver.pickDiscard(state, side, discardOwnerSide, candidates, ctx);
        if (pickedUid === null && optional) return;
        if (pickedUid) pick = candidates.find((c) => c.uid === pickedUid);
      }
      if (!pick) {
        const sorted = [...candidates].sort((a, b) => (b.card.power ?? b.card.amber * 3) - (a.card.power ?? a.card.amber * 3));
        pick = sorted[0]!;
      }
      const h = getCardHandler(handlerCardNumber);
      if (h?.onResolvePending) {
        h.onResolvePending(engineApi, state, side, {
          kind: 'discard-creature-return', prompt, sourceUid, sourceName, discardOwnerSide, effectKey, handlerCardNumber, optional, skipLabel, extra,
        }, pick.uid);
      }
      return;
    }
    state.pending = {
      kind: 'discard-creature-return',
      prompt,
      sourceUid,
      sourceName,
      discardOwnerSide,
      validDiscardUids: candidates.map((c) => c.uid),
      effectKey,
      handlerCardNumber,
      optional,
      skipLabel,
      extra,
    };
  },
  promptHouse(state, side, sourceUid, sourceName, houses, handlerCardNumber, effectKey, prompt, extraOrOpts) {
    if (houses.length === 0) return;
    const { optional, skipLabel, extra } = unpackPromptOpts(extraOrOpts);
    if (isAutomatedSide(state, side)) {
      const ctx: AiPromptContext = { sourceUid, sourceName, handlerCardNumber, effectKey, prompt, optional, extra };
      let pick: HouseId | undefined;
      if (aiPromptResolver?.pickHouse) {
        const pickedHouse = aiPromptResolver.pickHouse(state, side, houses, ctx);
        if (pickedHouse === null && optional) return;
        if (pickedHouse && houses.includes(pickedHouse)) pick = pickedHouse;
      }
      if (!pick) pick = houses[0]!;
      const h = getCardHandler(handlerCardNumber);
      if (h?.onResolvePending) {
        h.onResolvePending(engineApi, state, side, {
          kind: 'house-choice', prompt, sourceUid, sourceName, validHouses: houses, effectKey, handlerCardNumber, optional, skipLabel, extra,
        }, pick);
      }
      return;
    }
    state.pending = {
      kind: 'house-choice',
      prompt,
      sourceUid,
      sourceName,
      validHouses: houses,
      effectKey,
      handlerCardNumber,
      optional,
      skipLabel,
      extra,
    };
  },
  promptNumber(state, side, sourceUid, sourceName, numbers, handlerCardNumber, effectKey, prompt, extraOrOpts) {
    if (numbers.length === 0) return;
    const { optional, skipLabel, extra } = unpackPromptOpts(extraOrOpts);
    if (isAutomatedSide(state, side)) {
      const ctx: AiPromptContext = { sourceUid, sourceName, handlerCardNumber, effectKey, prompt, optional, extra };
      let chosenNum: number | undefined;
      if (aiPromptResolver?.pickNumber) {
        const picked = aiPromptResolver.pickNumber(state, side, numbers, ctx);
        if (picked === null && optional) return;
        if (picked !== null && numbers.includes(picked)) chosenNum = picked;
      }
      const pick = String(chosenNum !== undefined ? chosenNum : numbers[numbers.length - 1]!);
      const h = getCardHandler(handlerCardNumber);
      if (h?.onResolvePending) {
        h.onResolvePending(engineApi, state, side, {
          kind: 'number-choice', prompt, sourceUid, sourceName, validNumbers: numbers, effectKey, handlerCardNumber, optional, skipLabel, extra,
        }, pick);
      }
      return;
    }
    state.pending = {
      kind: 'number-choice',
      prompt,
      sourceUid,
      sourceName,
      validNumbers: numbers,
      effectKey,
      handlerCardNumber,
      optional,
      skipLabel,
      extra,
    };
  },
  promptBinary(state, side, sourceUid, sourceName, options, handlerCardNumber, effectKey, prompt, extra) {
    if (isAutomatedSide(state, side)) {
      const ctx: AiPromptContext = { sourceUid, sourceName, handlerCardNumber, effectKey, prompt, extra };
      const pick: '0' | '1' = aiPromptResolver?.pickBinary
        ? aiPromptResolver.pickBinary(state, side, options, ctx)
        : '0';
      const h = getCardHandler(handlerCardNumber);
      if (h?.onResolvePending) {
        h.onResolvePending(engineApi, state, side, {
          kind: 'choice-binary', prompt, sourceUid, sourceName, options, effectKey, handlerCardNumber, extra,
        }, pick);
      }
      return;
    }
    state.pending = {
      kind: 'choice-binary',
      prompt,
      sourceUid,
      sourceName,
      options,
      effectKey,
      handlerCardNumber,
      extra,
    };
  },
};

const turnEffectHooks: TurnEffectRuntimeHooks = {
  gainAmber,
  captureAmber,
  drawCards,
  addLog,
  recordCreatureBonusAmberTrigger(state, side, count) {
    if (side === 'player') {
      ensureMatchStats(state).creatureBonusAmberTriggers += count;
    }
  },
  engineApi,
};
