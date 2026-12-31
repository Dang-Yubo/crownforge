import type { HouseId } from './keyforge-cards.ts';

/** Canonical chapter order: 7 Houses (7 stages each) + Chapter 8 Central Forgespire (3 stages) = 52 stages. */
export type CampaignChapterId = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

export type StageKind =
  | 'tutorial'
  | 'standard'
  | 'environment'
  | 'unlock'
  | 'minigame'
  | 'elite'
  | 'puzzle'
  | 'boss';

export type AiTier = 'novice' | 'adept' | 'elite' | 'boss';

export type AiArchetype =
  | 'tutorial-gentle'
  | 'balanced'
  | 'aggro'
  | 'control'
  | 'steal'
  | 'archive-combo'
  | 'swarm'
  | 'horsemen-boss'
  | 'boss-custom';

export interface AiProfile {
  readonly tier: AiTier;
  readonly archetype: AiArchetype;
  /** 0..1 chance Novice AI picks suboptimal house or delays aggressive trades. */
  readonly mistakeRate?: number;
  /** Minimum fight score threshold (higher = more passive). */
  readonly fightThreshold?: number;
  /** If true, AI skips Check-denial prioritization (used in Ch1 early tutorials). */
  readonly ignoreCheckDenial?: boolean;
  /** Optional boss identifier for custom multi-phase behavior. */
  readonly bossId?: string;
}

export type MinigameId =
  | 'vault-cracker'    // 1-4 秘匣盲破 (Vasebreaker)
  | 'conveyor-blitz'   // 1-7 / 8-3 全能传送带闪电战
  | 'boulder-bowling'  // 2-4 巨石保龄球
  | 'fog-of-shadows'   // 3-4 暗影迷雾战线
  | 'minecart-tug'     // 3-7 琥珀矿车拔河
  | 'time-loop'        // 4-4 时间悖论：逆流轮回
  | 'twin-gravity'     // 4-7 / 8-1 双势超载·引力异常
  | 'saucer-whack'     // 5-4 飞碟打地鼠：反绑架防线
  | 'i-imp'            // 6-4 我是冥府小鬼 (I, Zombie)
  | 'chains-auction'   // 6-6 枷锁拍卖·恶魔契约
  | 'last-stand'       // 7-4 孤城死守：光桥防线
  | 'puzzle-lethal';   // X-6 / 8-2 一回合锻冠残局

export type EnvironmentId =
  | 'none'
  | 'volcanic-rockfall' // 2-2: Every 3rd turn non-flank creatures take 1 dmg
  | 'blackmarket-tax'   // 3-2: End of turn >=8 Æmber leaks 1 to opponent
  | 'quantum-surge'     // 4-2: First Action played each turn draws 1 card
  | 'orbital-scan'      // 5-2: First creature enters ready if >=4 same-house cards in hand
  | 'soul-tax'          // 6-2: First creature destroyed each turn loses controller 1 Æmber, opp +1
  | 'holy-blessing'     // 7-2: First heal each turn gains +1 Æmber
  | 'spire-allies';     // 8-1: Seven faction allies bestow rotating turn-start blessings

export type SystemUnlockId =
  | 'codex-lore'     // 1-3 熔炉秘典
  | 'amber-workshop' // 2-3 蝰蜳琥珀工坊 + 圣物槽1
  | 'arcade-hall'    // 3-3 秘境试炼馆
  | 'pod-tuner'      // 4-3 势力舱单卡微调台 + 秘库盲匣
  | 'relic-slot-2'   // 5-3 圣物槽2 + 2x倍速
  | 'relic-awaken'   // 6-3 圣物觉醒铭刻 + 高难悬赏
  | 'relic-slot-3'   // 7-3 真王冠共鸣圣物槽3
  | 'master-crown';  // 8-3 宗师圣冠外观

export interface InitialCreatureSetup {
  readonly cardNumber: string;
  readonly exhausted?: boolean;
  readonly damage?: number;
  readonly capturedAmber?: number;
  readonly stunned?: boolean;
  readonly powerCounters?: number;
  readonly upgrades?: readonly string[];
}

export interface InitialArtifactSetup {
  readonly cardNumber: string;
  readonly exhausted?: boolean;
  readonly amberOnCard?: number;
}

export interface InitialSideSetup {
  readonly crowns?: number;
  readonly amber?: number;
  readonly chains?: number;
  readonly hand?: readonly string[];
  readonly archive?: readonly string[];
  readonly discard?: readonly string[];
  /** Explicit top-first draw order (index 0 = next card drawn). */
  readonly deckOrder?: readonly string[];
  readonly battleline?: readonly InitialCreatureSetup[];
  readonly artifacts?: readonly InitialArtifactSetup[];
}

export interface ScenarioSetup {
  readonly player?: InitialSideSetup;
  readonly ai?: InitialSideSetup;
  readonly startPhase?: 'mulligan' | 'choose-house' | 'archive-choice' | 'main';
  readonly activeHouse?: HouseId | null;
  readonly turnLimit?: number;
  /** Puzzle golden solution hint text (shown on request if stuck). */
  readonly puzzleHint?: string;
}

export type CharacterBustId =
  | 'bust-archon'
  | 'bust-bookton'
  | 'bust-quixo'
  | 'bust-timetraveller'
  | 'bust-witch'
  | 'bust-bear'
  | 'bust-faerie'
  | 'bust-snufflegator'
  | 'bust-kindrith'
  | 'bust-niffle-queen'
  | 'bust-mushroom'
  | 'bust-bigtwig'
  | 'bust-chief'
  | 'bust-crag'
  | 'bust-dragon'
  | 'bust-gluk'
  | 'bust-bruno'
  | 'bust-mack'
  | 'bust-ruth'
  | 'bust-mother'
  | 'bust-smyth'
  | 'bust-zorg'
  | 'bust-pitlord'
  | 'bust-imp'
  | 'bust-remiel'
  | 'bust-maxena'
  | 'bust-horsemen'
  | 'bust-claudius'
  | 'bust-hoke';

export type ComicEmotion = 'normal' | 'exclaim' | 'laugh' | 'idea' | 'angry' | 'shock';

export type TutorialCursorMode =
  | 'drag-card-to-board'
  | 'drag-card-to-friendly'
  | 'drag-card-to-enemy'
  | 'drag-creature-fight'
  | 'click-creature-reap'
  | 'click-artifact-action'
  | 'click-card-discard'
  | 'click-house-orb'
  | 'click-end-turn';

const CARD_TO_BUST_MAP: Readonly<Record<string, CharacterBustId>> = {
  '139': 'bust-bookton',
  '144': 'bust-quixo',
  '145': 'bust-mother',
  '153': 'bust-timetraveller',
  '345': 'bust-bear',
  '346': 'bust-bigtwig',
  '347': 'bust-witch',
  '367': 'bust-witch',
  '368': 'bust-witch',
  '350': 'bust-faerie',
  '351': 'bust-faerie',
  '357': 'bust-kindrith',
  '358': 'bust-snufflegator',
  '362': 'bust-mushroom',
  '364': 'bust-niffle-queen',
  '033': 'bust-chief',
  '038': 'bust-crag',
  '037': 'bust-dragon',
  '307': 'bust-bruno',
  '302': 'bust-mack',
  '312': 'bust-ruth',
  '195': 'bust-smyth',
  '206': 'bust-zorg',
  '093': 'bust-pitlord',
  '083': 'bust-imp',
  '085': 'bust-imp',
  '241': 'bust-remiel',
  '251': 'bust-maxena',
  '246': 'bust-horsemen',
  '247': 'bust-horsemen',
  '248': 'bust-horsemen',
  '249': 'bust-horsemen',
};

/** Clean borderless official card-art portrait crops (`images/story/portrait-<num>.webp`) for distinct stage enemies & speakers. */
const CARD_PORTRAIT_SET = new Set<string>([
  '348', '349', '359',
  '030', '044', '036', '041', '032', '035', '042', '046',
  '306', '309', '314', '303', '297', '300', '315',
  '142', '140', '156', '152', '154', '136', '147', '155',
  '202', '201', '169', '192', '197', '166',
  '092', '099', '059', '087', '094', '104',
  '238', '239', '244', '256', '261', '231',
]);

const HOUSE_TO_BUST_FALLBACK: Readonly<Record<HouseId, CharacterBustId>> = {
  untamed: 'bust-witch',
  brobnar: 'bust-chief',
  shadows: 'bust-bruno',
  logos: 'bust-bookton',
  mars: 'bust-smyth',
  dis: 'bust-pitlord',
  sanctum: 'bust-remiel',
};

/** Resolves any speaker or stage enemy to their exact matching painted bust (`bust-*.webp`) or borderless character portrait (`portrait-<num>.webp`). */
export function resolveCharacterBustPath(
  bustId?: CharacterBustId,
  portraitCard?: string,
  house?: HouseId | 'neutral',
  speakerName?: string,
): string {
  if (bustId) return `images/story/${bustId}.webp`;
  if (portraitCard && CARD_TO_BUST_MAP[portraitCard]) {
    return `images/story/${CARD_TO_BUST_MAP[portraitCard]}.webp`;
  }
  if (portraitCard && CARD_PORTRAIT_SET.has(portraitCard)) {
    return `images/story/portrait-${portraitCard}.webp`;
  }
  if (speakerName) {
    if (/霍克/.test(speakerName)) return 'images/story/bust-hoke.webp';
    if (/时间旅行者|破表/.test(speakerName)) return 'images/story/bust-timetraveller.webp';
    if (/格鲁克|蝰蜳|行商/.test(speakerName)) return 'images/story/bust-gluk.webp';
    if (/克劳狄|蜥蜴/.test(speakerName)) return 'images/story/bust-claudius.webp';
    if (/书顿/.test(speakerName)) return 'images/story/bust-bookton.webp';
    if (/吉诃/.test(speakerName)) return 'images/story/bust-quixo.webp';
    if (/蘑菇/.test(speakerName)) return 'images/story/bust-mushroom.webp';
    if (/粗枝/.test(speakerName)) return 'images/story/bust-bigtwig.webp';
    if (/尼弗女王/.test(speakerName)) return 'images/story/bust-niffle-queen.webp';
    if (/嗅鼻鳄/.test(speakerName)) return 'images/story/bust-snufflegator.webp';
    if (/金德里丝/.test(speakerName)) return 'images/story/bust-kindrith.webp';
    if (/妖精|仙子|林萤/.test(speakerName)) return 'images/story/bust-faerie.webp';
    if (/巨熊/.test(speakerName)) return 'images/story/bust-bear.webp';
    if (/森巫/.test(speakerName)) return 'images/story/bust-witch.webp';
    if (/巨龙|凯里菲/.test(speakerName)) return 'images/story/bust-dragon.webp';
    if (/峭壁/.test(speakerName)) return 'images/story/bust-crag.webp';
    if (/酋长/.test(speakerName)) return 'images/story/bust-chief.webp';
    if (/麦克/.test(speakerName)) return 'images/story/bust-mack.webp';
    if (/露丝/.test(speakerName)) return 'images/story/bust-ruth.webp';
    if (/布鲁诺/.test(speakerName)) return 'images/story/bust-bruno.webp';
    if (/母机/.test(speakerName)) return 'images/story/bust-mother.webp';
    if (/佐格/.test(speakerName)) return 'images/story/bust-zorg.webp';
    if (/史密斯/.test(speakerName)) return 'images/story/bust-smyth.webp';
    if (/小鬼/.test(speakerName)) return 'images/story/bust-imp.webp';
    if (/深渊领主/.test(speakerName)) return 'images/story/bust-pitlord.webp';
    if (/玛可西娜/.test(speakerName)) return 'images/story/bust-maxena.webp';
    if (/天启/.test(speakerName)) return 'images/story/bust-horsemen.webp';
    if (/雷米尔/.test(speakerName)) return 'images/story/bust-remiel.webp';
    if (/统御者|降临者|你|我|纯白|镜像|建筑师|旁白/.test(speakerName)) return 'images/story/bust-archon.webp';
  }
  if (house && house !== 'neutral' && HOUSE_TO_BUST_FALLBACK[house]) {
    return `images/story/${HOUSE_TO_BUST_FALLBACK[house]}.webp`;
  }
  return 'images/story/bust-archon.webp';
}

export type TutorialHudFocus =
  | 'player-amber'
  | 'player-crown'
  | 'player-forge-cost'
  | 'end-turn'
  | 'player-hand'
  | 'battleline';

export interface TutorialPendingGuide {
  readonly pendingKind: 'flank' | 'creature-target' | 'fight-target' | 'artifact-target' | 'choice-binary';
  readonly title: string;
  readonly whyText: string;
  readonly howText: string;
  readonly ctaLabel?: string;
}

export interface TutorialStep {
  readonly id: string;
  readonly turn?: number;
  readonly phase?: 'choose-house' | 'archive-choice' | 'main';
  readonly bannerTitle: string;
  readonly bannerText: string;
  /** Structured "Why are we doing this / what rule is this?" shown in the center-screen briefing modal. */
  readonly whyText?: string;
  /** Structured "What exact click/drag to perform next?" shown in the center-screen briefing modal. */
  readonly howText?: string;
  /** Optional card number whose real card artwork & stat badges are showcased inside the center-screen modal. */
  readonly cardPreviewNumber?: string;
  /** Optional HUD area to pulse-spotlight while explaining Amber / Crown Shards / Forge Cost. */
  readonly focusHudPart?: TutorialHudFocus;
  /** Custom CTA button text on the center-screen modal. */
  readonly ctaLabel?: string;
  /** Sub-step center-screen modals automatically triggered when this step opens a `state.pending` choice! */
  readonly pendingGuides?: readonly TutorialPendingGuide[];
  /** Optional card number or command highlight selector. */
  readonly highlightCardNumber?: string;
  readonly highlightAction?: 'play' | 'reap' | 'fight' | 'action' | 'discard' | 'end-turn' | 'choose-house';
  /** If true, locks ALL player interactions except the exact guided card/action/house! */
  readonly strictLock?: boolean;
  /** Required house when strictLock is active during choose-house. */
  readonly requiredHouse?: HouseId;
  /** Animated cursor gesture to show on screen. */
  readonly cursorMode?: TutorialCursorMode;
  /** Scripted batch of card numbers dealt directly into player's hand when this step activates! */
  readonly grantCardsToHand?: readonly string[];
  /** Mid-battle Crazy-Dave-style comic speaker bust & emotion! */
  readonly speakerName?: string;
  readonly speakerBust?: CharacterBustId;
  readonly emotion?: ComicEmotion;
  /** Declarative trigger key evaluated by tutorial-coach.ts to advance step. */
  readonly completeOn:
    | 'any-play'
    | 'play-card'
    | 'reap'
    | 'fight'
    | 'use-artifact'
    | 'discard'
    | 'choose-house'
    | 'end-turn'
    | 'forge'
    | 'manual';
  readonly targetCardNumber?: string;
}

export interface BossTraits {
  /** Boss centerpiece creatures cannot be Stunned. */
  readonly stunImmune?: boolean;
  /** Board-wide destroy effects deal at most N damage to Boss centerpiece creatures instead of destroying them. */
  readonly wipeDamageCap?: number;
  /**
   * Explicit card numbers that count as this stage's core boss creatures.
   * `stunImmune` and `wipeDamageCap` apply only to these cards (plus `coreCreatureTraits`).
   */
  readonly coreCreatureNumbers?: readonly string[];
  /** Optional trait tags that also mark a creature as a stage core (e.g. 「天启者」). */
  readonly coreCreatureTraits?: readonly string[];
  /** Maximum Æmber player can steal from Boss per turn. */
  readonly maxStealPerTurn?: number;
  /** Passive Æmber generated by Boss at the start of each Boss turn. */
  readonly passiveAmberPerTurn?: number;
}

export interface PlayerBoons {
  /** Extra power during player-initiated fights (e.g. 2-1 Brobnar Arena). */
  readonly bonusFightPower?: number;
  /** Extra armor granted to friendly Sanctum/Knight creatures (e.g. 7-3 Remiel pact). */
  readonly knightsEnterArmored?: number;
  /** Bonus starting Æmber for player. */
  readonly startAmber?: number;
  /** Extra hand draw limit for player. */
  readonly extraHandSize?: number;
}

export interface BossPhaseSpec {
  readonly phase: 1 | 2 | 3;
  readonly triggerPlayerCrowns: 0 | 1 | 2;
  readonly title: string;
  readonly quote: string;
  readonly speaker: string;
  readonly speakerCard?: string;
  readonly bustId?: CharacterBustId;
  readonly effectKey: string;
}

export interface BossSpec {
  readonly id: string;
  readonly name: string;
  readonly title: string;
  readonly portraitCard: string;
  readonly bustId?: CharacterBustId;
  readonly passiveDesc: string;
  readonly phases: readonly BossPhaseSpec[];
}

export interface BattleMatchConfig {
  readonly stageId?: string;
  readonly stageName?: string;
  readonly crownsToWin?: { readonly player: number; readonly ai: number };
  readonly baseForgeCost?: { readonly player: number; readonly ai: number };
  readonly baseHandLimit?: { readonly player: number; readonly ai: number };
  /** Optional cap on how many cards can be drawn in Step 5 per turn (for bite-sized tutorial hands or Boss tuning). */
  readonly drawPerTurnCap?: { readonly player?: number; readonly ai?: number };
  readonly battlelineLimit?: { readonly player: number; readonly ai: number };
  readonly openingHandSize?: { readonly player: number; readonly ai: number };
  readonly skipMulligan?: boolean;
  readonly disableFirstTurnRule?: boolean;
  readonly autoChooseSingleHouse?: boolean;
  readonly ignoreHouseRestriction?: boolean;
  readonly dualHousePerTurn?: boolean;
  readonly creaturesEnterReady?: boolean | 'player';
  readonly overflowBounceFlank?: boolean;
  readonly preserveDeckOrder?: { readonly player?: boolean; readonly ai?: boolean };
  readonly initialSetup?: ScenarioSetup;
  readonly environmentId?: EnvironmentId;
  readonly minigameId?: MinigameId;
  readonly minigameParams?: Record<string, unknown>;
  readonly playerRelics?: readonly string[];
  readonly awakenedRelicId?: string | null;
  readonly awakenedRelicIds?: readonly string[];
  readonly boss?: BossSpec;
  readonly bossTraits?: BossTraits;
  readonly playerBoons?: PlayerBoons;
  readonly aiProfile?: AiProfile;
  readonly tutorialId?: string;
}

/* ==================== 3-Star Objectives, Match Telemetry & Star Road ==================== */

export interface BattleMatchStats {
  turns: number;
  playerCrowns: number;
  aiCrowns: number;
  playerAmber: number;
  aiAmber: number;
  playerChains: number;

  reapCount: number;
  fightCount: number;
  enemiesDestroyed: number;
  enemiesDestroyedInFight: number;
  enemyArmoredOrTauntDestroyed: number;
  enemyArtifactsDestroyed: number;
  friendlyCreaturesLost: number;

  actionCardsPlayed: number;
  creaturesPlayed: number;
  artifactsPlayed: number;
  upgradesPlayed: number;
  artifactActivations: number;
  creatureActionActivations: number;
  cardsDiscarded: number;

  distinctHousesDeclared: HouseId[];
  distinctHousesPlayed: HouseId[];

  amberGainedThisTurn: number;
  maxAmberInSingleTurn: number;
  maxCardsInSingleTurn: number;
  maxBattlelineCount: number;
  creatureBonusAmberTriggers: number;

  amberStolen: number;
  amberCaptured: number;
  capturedAmberRecovered: number;
  damageHealed: number;
  cardsArchived: number;
  enemyChecksDenied: number;
  maxChainsHeld: number;
  foreignCardsInAiArchiveAtEnd: number;

  // Regional environment telemetry
  blackmarketTaxLeaks: number;
  quantumSurgeDraws: number;
  orbitalScanReadies: number;
  soulTaxLosses: number;
  holyBlessingGains: number;

  // Minigame & Puzzle telemetry
  vaultsOpened: number;
  bowlingKills: number;
  bowlingTripleKills: number;
  fogRevealedCount: number;
  minecartPlayerJackpots: number;
  minecartFinalPos: number;
  timeLoopArchivedSurvived: number;
  saucersWhacked: number;
  impEssenceLeft: number;
  chainsAuctionAcceptedMaxChains: number;
  lastStandInitialSurvivors: number;
  puzzleHintUsed: boolean;
}

export type StarObjectiveRule =
  | { readonly kind: 'win' }
  | { readonly kind: 'reap-at-least'; readonly target: number }
  | { readonly kind: 'fight-at-least'; readonly target: number }
  | { readonly kind: 'destroy-enemies-at-least'; readonly target: number }
  | { readonly kind: 'destroy-enemies-in-fight-at-least'; readonly target: number }
  | { readonly kind: 'destroy-armored-taunt-at-least'; readonly target: number }
  | { readonly kind: 'destroy-artifacts-or-enemies'; readonly artifactTarget: number; readonly enemyTarget: number }
  | { readonly kind: 'play-actions-at-least'; readonly target: number }
  | { readonly kind: 'play-actions-and-fight-kills'; readonly actionTarget: number; readonly killTarget: number }
  | { readonly kind: 'play-creatures-at-least'; readonly target: number }
  | { readonly kind: 'play-upgrades-at-least'; readonly target: number }
  | { readonly kind: 'use-artifacts-at-least'; readonly target: number }
  | { readonly kind: 'use-abilities-at-least'; readonly target: number }
  | { readonly kind: 'use-creatures-total-at-least'; readonly target: number }
  | { readonly kind: 'discard-at-least'; readonly target: number }
  | { readonly kind: 'discard-and-ai-crowns-at-most'; readonly discardTarget: number; readonly maxAiCrowns: number }
  | { readonly kind: 'heal-damage-at-least'; readonly target: number }
  | { readonly kind: 'max-battleline-at-least'; readonly target: number }
  | { readonly kind: 'max-battleline-or-recover-captured'; readonly battlelineTarget: number; readonly recoverTarget: number }
  | { readonly kind: 'recover-captured-amber-at-least'; readonly target: number }
  | { readonly kind: 'steal-or-capture-at-least'; readonly target: number }
  | { readonly kind: 'steal-amber-at-least'; readonly target: number }
  | { readonly kind: 'archive-cards-at-least'; readonly target: number }
  | { readonly kind: 'max-cards-in-turn-at-least'; readonly target: number }
  | { readonly kind: 'max-amber-in-turn-at-least'; readonly target: number }
  | { readonly kind: 'creature-bonus-amber-at-least'; readonly target: number }
  | { readonly kind: 'distinct-houses-declared-at-least'; readonly target: number }
  | { readonly kind: 'distinct-houses-played-at-least'; readonly target: number }
  | { readonly kind: 'deny-enemy-check-or-kills'; readonly denyTarget: number; readonly killTarget: number }
  | { readonly kind: 'friendly-losses-at-most'; readonly target: number }
  | { readonly kind: 'ai-crowns-at-most'; readonly target: number }
  | { readonly kind: 'ai-amber-at-most'; readonly target: number }
  | { readonly kind: 'no-foreign-in-ai-archive-or-crowns'; readonly maxAiCrowns: number }
  | { readonly kind: 'win-within-turns'; readonly target: number }
  | { readonly kind: 'win-within-turns-or-ai-crowns'; readonly maxTurns: number; readonly maxAiCrowns: number }
  | { readonly kind: 'env-zero-blackmarket-leak' }
  | { readonly kind: 'env-quantum-surge-at-least'; readonly target: number }
  | { readonly kind: 'env-orbital-scan-at-least'; readonly target: number }
  | { readonly kind: 'env-soul-tax-loss-at-most'; readonly target: number }
  | { readonly kind: 'env-holy-blessing-at-least'; readonly target: number }
  | { readonly kind: 'mg-vaults-opened-at-least'; readonly target: number }
  | { readonly kind: 'mg-vaults-or-fast-win'; readonly vaultTarget: number; readonly maxTurns: number }
  | { readonly kind: 'mg-bowling-kills-at-least'; readonly target: number }
  | { readonly kind: 'mg-bowling-triple-at-least'; readonly target: number }
  | { readonly kind: 'mg-fog-revealed-at-least'; readonly target: number }
  | { readonly kind: 'mg-minecart-jackpot-at-least'; readonly target: number }
  | { readonly kind: 'mg-minecart-favor-and-crowns'; readonly maxAiCrowns: number }
  | { readonly kind: 'mg-timeloop-archive-kept-at-least'; readonly target: number }
  | { readonly kind: 'mg-saucers-whacked-at-least'; readonly target: number }
  | { readonly kind: 'mg-imp-essence-left-at-least'; readonly target: number }
  | { readonly kind: 'mg-auction-chains-accepted-at-least'; readonly target: number }
  | { readonly kind: 'mg-auction-end-chains-at-most'; readonly target: number }
  | { readonly kind: 'mg-last-stand-survivors-at-least'; readonly target: number }
  | { readonly kind: 'mg-last-stand-survivors-and-zero-crowns'; readonly target: number }
  | { readonly kind: 'puzzle-no-hint' };

export interface StageStarObjective {
  readonly star: 1 | 2 | 3;
  readonly label: string;
  readonly rule: StarObjectiveRule;
}

export interface StarMilestoneDef {
  readonly id: string;
  readonly requiredStars: number;
  readonly title: string;
  readonly subtitle: string;
  readonly rewardAmber: number;
  readonly grantRelicId?: string;
  readonly relicFallbackAmber?: number;
  readonly grantPodId?: string;
  readonly podFallbackAmber?: number;
  readonly grantCards?: readonly string[];
  readonly randomVaultDraws?: number;
  readonly unlockDualRelicAwaken?: boolean;
  readonly unlockSandboxTuner?: boolean;
  readonly unlockedPodNote?: string;
}

export interface ChapterStarChestDef {
  readonly chapter: CampaignChapterId;
  readonly requiredChapterStars: number;
  readonly title: string;
  readonly rewardAmber: number;
  readonly grantCards: readonly string[];
}

export interface HousePod {
  readonly id: string;
  readonly houseId: HouseId;
  readonly name: string;
  readonly subtitle: string;
  readonly tier: 'starter' | 'core' | 'advanced' | 'legendary';
  /** Exact 12 KeyForge card numbers. */
  readonly cards: readonly string[];
  readonly unlockSource: 'initial' | 'stage' | 'shop';
  readonly shopPrice?: number;
  readonly unlockStageId?: string;
  /** Optional total campaign stars required before purchasing in Ekwidon's Workshop. */
  readonly requiredStars?: number;
}

export interface RelicDef {
  readonly id: string;
  readonly name: string;
  readonly subtitle: string;
  readonly description: string;
  readonly awakenedDescription: string;
  readonly price: number;
  readonly iconGlyph: string;
  readonly houseTint?: HouseId;
  readonly unlockChapter: CampaignChapterId;
  /** Campaign stage that must be cleared before this Relic unlocks in Ekwidon's Workshop. */
  readonly unlockStageId: string;
}

export interface CutsceneSlide {
  /** Path under ui resources, e.g. 'images/story/cutscene-starfall.webp' */
  readonly image: string;
  readonly caption: string;
  readonly subcaption?: string;
  readonly speaker?: string;
  readonly bustId?: CharacterBustId;
  readonly fx?: 'meteor-shake' | 'jungle-spores' | 'healing-glow' | 'divine-rays';
}

export interface DialogueLine {
  readonly speaker: string;
  readonly role?: string;
  readonly side: 'left' | 'right' | 'narrator';
  readonly portraitCard?: string;
  readonly bustId?: CharacterBustId;
  readonly emotion?: ComicEmotion;
  readonly house?: HouseId | 'neutral';
  readonly text: string;
}

export interface StageDialogue {
  readonly openingCutscene?: readonly CutsceneSlide[];
  readonly preBattle: readonly DialogueLine[];
  readonly postVictory?: readonly DialogueLine[];
  readonly victoryCutscene?: readonly CutsceneSlide[];
}

export interface StageConfig {
  readonly id: string;           // e.g. '1-1' .. '7-7', '8-1' .. '8-3'
  readonly chapter: CampaignChapterId;
  readonly indexInChapter: number; // 1..7 (or 1..3 for ch8)
  readonly name: string;
  readonly subtitle: string;
  readonly kind: StageKind;
  /** 1..10 undulating difficulty rating (rises across campaign with deliberate valleys at X-3/X-4/X-6). */
  readonly difficulty: number;
  /** Allowed player houses/deck mode for this stage. */
  readonly playerDeckMode: 'fixed-1-house' | 'fixed-2-house' | 'pod-assembly' | 'fixed-story' | 'minigame-auto';
  readonly fixedPlayerPods?: readonly string[];
  readonly enemyName: string;
  readonly enemyTitle: string;
  readonly enemyPortraitCard: string;
  readonly enemyBustId?: CharacterBustId;
  readonly enemyHouses: readonly HouseId[];
  readonly enemyCards: readonly string[];
  readonly firstRewardAmber: number;
  readonly repeatRewardAmber: number;
  /** Progressive bonus Crystal Æmber awarded once upon reaching ★2. */
  readonly star2RewardAmber?: number;
  /** Progressive bonus Crystal Æmber awarded once upon reaching ★3. */
  readonly star3RewardAmber?: number;
  /** Signature bonus card added to `ownedBonusCards` upon first ★3 mastery. */
  readonly star3BonusCard?: string;
  /** Explicit 3-star objectives (★1 win + ★2 tactical action + ★3 mastery challenge). */
  readonly starObjectives?: readonly [StageStarObjective, StageStarObjective, StageStarObjective];
  /** Total campaign stars required to enter this stage (0 / undefined = no star gate). */
  readonly requiredStars?: number;
  /** True for bonus Star Master Trials hosted inside the Arcade Hall (outside the 52 map pins). */
  readonly isMasterTrial?: boolean;
  readonly unlockPodId?: string;
  readonly unlockSystem?: SystemUnlockId;
  readonly matchConfig: BattleMatchConfig;
  readonly summary: string;
  readonly ruleFocusTag: string;
  readonly prereqStageId: string | null;
}

export interface ChapterMeta {
  readonly id: CampaignChapterId;
  readonly houseId: HouseId | 'spire';
  readonly name: string;
  readonly biomeName: string;
  readonly tagline: string;
  readonly accentColor: string;
  readonly elevationTier: number; // 0 (Untamed basin) .. 6 (Floating Sanctum) .. 7 (Spire peak)
}

export interface StageClearRecord {
  readonly stars: 1 | 2 | 3;
  /** Cumulative completion mask for [★1, ★2, ★3] objectives across replays. */
  readonly objectiveMask?: readonly [boolean, boolean, boolean];
  /** Highest star reward tier (1..3) whose one-time progressive bonus has been paid out. */
  readonly claimedStars?: 1 | 2 | 3;
  readonly bestTurns: number;
  readonly clears: number;
}

/** Already paid for, but not yet added to the collection. */
export interface PendingVaultCrate {
  /** Legacy paid offers without this field keep their original single pick. */
  readonly pickCount?: number;
  readonly cards: readonly string[];
  readonly revealed: string[];
  /** Epic pity counter entering this crate (used to avoid spoiling unflipped cards). */
  readonly pityBefore?: number;
}

export interface CampaignSaveState {
  readonly version: 1;
  crystalAmber: number;
  clearedStages: Record<string, StageClearRecord>;
  unlockedPodIds: string[];
  /** Per-pod custom card overrides created in the Pod Tuner (4-3). */
  customPodCards: Record<string, string[]>;
  /** Extra single cards drawn from Vault Crates or earned via 3★ Mastery / Star Milestones. */
  ownedBonusCards: string[];
  /** Old saves are settled once when the new copy cap first applies. */
  collectionVersion?: 2;
  /** Already credited. Only the presentation consumes this receipt. */
  overflowReceipt?: string[];
  /** A discovered face is not a grant. */
  seenCardNumbers?: string[];
  pendingVaultCrate?: PendingVaultCrate;
  /** Consecutive Vault Crate openings without an Epic card (0..9; guaranteed Epic on the 10th draw). */
  vaultEpicPity?: number;
  ownedRelicIds: string[];
  equippedRelicIds: string[];
  awakenedRelicId: string | null;
  /** Supports Dual Awakened Relics once the 125★ Star Milestone is claimed. */
  awakenedRelicIds?: string[];
  /** Relics whose Awakening inscription has been permanently paid for (half of base price). */
  unlockedAwakenedRelicIds?: string[];
  unlockedSystems: SystemUnlockId[];
  /** Currently selected 3 pod IDs for standard 3-house battles. */
  activeLoadoutPodIds: string[];
  loreStamps: string[];
  battleSpeed: 1 | 2;
  /** Claimed Star Road milestone IDs (`ms-8` .. `ms-156`). */
  claimedStarMilestoneIds?: string[];
  /** Claimed Full-Star Chapter Chest chapter numbers (`1..8`). */
  claimedChapterChestIds?: CampaignChapterId[];
  /** Unlocked at 156★ Full Mastery: Pod Tuner may freely use any legal card from all 370 cards. */
  sandboxTunerUnlocked?: boolean;
}

/* ==================== Campaign map port ==================== */

export const OVERWORLD_PORT_CHANNEL = 'crownforge/overworld' as const;

export type GameScreenId = 'menu' | 'overworld' | 'battle';
export type OverworldNodeState = 'locked' | 'available' | 'cleared' | 'mastered';

export type OverworldToEngineMsg =
  | { readonly channel: typeof OVERWORLD_PORT_CHANNEL; readonly kind: 'set-screen'; readonly screen: GameScreenId }
  | { readonly channel: typeof OVERWORLD_PORT_CHANNEL; readonly kind: 'focus-chapter'; readonly chapter: CampaignChapterId }
  | { readonly channel: typeof OVERWORLD_PORT_CHANNEL; readonly kind: 'focus-stage'; readonly stageId: string | null; readonly chapter: CampaignChapterId }
  | {
      readonly channel: typeof OVERWORLD_PORT_CHANNEL;
      readonly kind: 'sync-progress';
      readonly unlockedChapters: readonly CampaignChapterId[];
      readonly currentStageId: string;
    };
