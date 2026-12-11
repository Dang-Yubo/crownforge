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
  | 'orbital-scan'      // 5-2: First creature enters ready if >=2 same-house cards in hand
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
  | 'bust-witch'
  | 'bust-bear'
  | 'bust-chief'
  | 'bust-dragon'
  | 'bust-gluk'
  | 'bust-bruno'
  | 'bust-mother'
  | 'bust-smyth'
  | 'bust-zorg'
  | 'bust-pitlord'
  | 'bust-remiel'
  | 'bust-horsemen'
  | 'bust-claudius';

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
  '153': 'bust-mother',
  '347': 'bust-witch',
  '367': 'bust-witch',
  '368': 'bust-witch',
  '345': 'bust-bear',
  '362': 'bust-bear',
  '364': 'bust-bear',
  '033': 'bust-chief',
  '038': 'bust-chief',
  '042': 'bust-chief',
  '037': 'bust-dragon',
  '307': 'bust-bruno',
  '300': 'bust-bruno',
  '302': 'bust-bruno',
  '195': 'bust-smyth',
  '201': 'bust-smyth',
  '192': 'bust-zorg',
  '206': 'bust-zorg',
  '093': 'bust-pitlord',
  '087': 'bust-pitlord',
  '094': 'bust-pitlord',
  '241': 'bust-remiel',
  '239': 'bust-remiel',
  '244': 'bust-remiel',
  '251': 'bust-remiel',
  '252': 'bust-remiel',
  '261': 'bust-remiel',
  '246': 'bust-horsemen',
  '247': 'bust-horsemen',
  '248': 'bust-horsemen',
  '249': 'bust-horsemen',
};

const HOUSE_TO_BUST_FALLBACK: Readonly<Record<HouseId, CharacterBustId>> = {
  untamed: 'bust-witch',
  brobnar: 'bust-chief',
  shadows: 'bust-bruno',
  logos: 'bust-bookton',
  mars: 'bust-smyth',
  dis: 'bust-pitlord',
  sanctum: 'bust-remiel',
};

/** Resolves any speaker or boss to a custom hand-painted frameless character bust (`images/story/bust-*.webp`) — NEVER a raw card! */
export function resolveCharacterBustPath(
  bustId?: CharacterBustId,
  portraitCard?: string,
  house?: HouseId | 'neutral',
  speakerName?: string,
): string {
  if (bustId) return `images/story/${bustId}.webp`;
  if (speakerName) {
    if (/格鲁克|蝰蜳|行商/.test(speakerName)) return 'images/story/bust-gluk.webp';
    if (/克劳狄|蜥蜴|学者|元老/.test(speakerName)) return 'images/story/bust-claudius.webp';
    if (/统御者|降临者|你|我|纯白|镜像|建筑师/.test(speakerName)) return 'images/story/bust-archon.webp';
    if (/书顿/.test(speakerName)) return 'images/story/bust-bookton.webp';
    if (/吉诃|霍克/.test(speakerName)) return 'images/story/bust-quixo.webp';
    if (/森巫|妖精/.test(speakerName)) return 'images/story/bust-witch.webp';
    if (/巨熊|蘑菇|粗枝/.test(speakerName)) return 'images/story/bust-bear.webp';
    if (/巨龙|凯里菲/.test(speakerName)) return 'images/story/bust-dragon.webp';
    if (/酋长|峭壁|蛮族/.test(speakerName)) return 'images/story/bust-chief.webp';
    if (/布鲁诺|费金|麦克|暗影/.test(speakerName)) return 'images/story/bust-bruno.webp';
    if (/母机|时间/.test(speakerName)) return 'images/story/bust-mother.webp';
    if (/佐格/.test(speakerName)) return 'images/story/bust-zorg.webp';
    if (/史密斯|乌兹|火星/.test(speakerName)) return 'images/story/bust-smyth.webp';
    if (/深渊|格利金|恶魔|小鬼/.test(speakerName)) return 'images/story/bust-pitlord.webp';
    if (/天启|审讯|主教/.test(speakerName)) return 'images/story/bust-horsemen.webp';
    if (/雷米尔|阿纳菲尔|修道|圣堂/.test(speakerName)) return 'images/story/bust-remiel.webp';
  }
  if (portraitCard && CARD_TO_BUST_MAP[portraitCard]) {
    return `images/story/${CARD_TO_BUST_MAP[portraitCard]}.webp`;
  }
  if (house && house !== 'neutral' && HOUSE_TO_BUST_FALLBACK[house]) {
    return `images/story/${HOUSE_TO_BUST_FALLBACK[house]}.webp`;
  }
  return 'images/story/bust-archon.webp';
}

export interface TutorialStep {
  readonly id: string;
  readonly turn?: number;
  readonly phase?: 'choose-house' | 'archive-choice' | 'main';
  readonly bannerTitle: string;
  readonly bannerText: string;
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
  readonly creaturesEnterReady?: boolean;
  readonly overflowBounceFlank?: boolean;
  readonly preserveDeckOrder?: { readonly player?: boolean; readonly ai?: boolean };
  readonly initialSetup?: ScenarioSetup;
  readonly environmentId?: EnvironmentId;
  readonly minigameId?: MinigameId;
  readonly minigameParams?: Record<string, unknown>;
  readonly playerRelics?: readonly string[];
  readonly awakenedRelicId?: string | null;
  readonly boss?: BossSpec;
  readonly bossTraits?: BossTraits;
  readonly playerBoons?: PlayerBoons;
  readonly aiProfile?: AiProfile;
  readonly tutorialId?: string;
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
  readonly bestTurns: number;
  readonly clears: number;
}

export interface CampaignSaveState {
  readonly version: 1;
  crystalAmber: number;
  clearedStages: Record<string, StageClearRecord>;
  unlockedPodIds: string[];
  /** Per-pod custom card overrides created in the Pod Tuner (4-3). */
  customPodCards: Record<string, string[]>;
  /** Extra single cards drawn from Vault Crates for tuning. */
  ownedBonusCards: string[];
  ownedRelicIds: string[];
  equippedRelicIds: string[];
  awakenedRelicId: string | null;
  unlockedSystems: SystemUnlockId[];
  /** Currently selected 3 pod IDs for standard 3-house battles. */
  activeLoadoutPodIds: string[];
  loreStamps: string[];
  battleSpeed: 1 | 2;
}

/* ==================== 3D Diorama Overworld <-> Frontend UI Port Protocol ==================== */

export const OVERWORLD_PORT_CHANNEL = 'crownforge/overworld' as const;

export type GameScreenId = 'menu' | 'overworld3d' | 'battle';
export type OverworldNodeState = 'locked' | 'available' | 'cleared' | 'mastered';

export interface OverworldStagePinStatus {
  readonly stageId: string;
  readonly state: OverworldNodeState;
  readonly stars: number;
}

export type OverworldToEngineMsg =
  | { readonly channel: typeof OVERWORLD_PORT_CHANNEL; readonly kind: 'sync' }
  | { readonly channel: typeof OVERWORLD_PORT_CHANNEL; readonly kind: 'set-screen'; readonly screen: GameScreenId }
  | { readonly channel: typeof OVERWORLD_PORT_CHANNEL; readonly kind: 'focus-chapter'; readonly chapter: CampaignChapterId }
  | { readonly channel: typeof OVERWORLD_PORT_CHANNEL; readonly kind: 'focus-stage'; readonly stageId: string }
  | { readonly channel: typeof OVERWORLD_PORT_CHANNEL; readonly kind: 'reset-camera' }
  | {
      readonly channel: typeof OVERWORLD_PORT_CHANNEL;
      readonly kind: 'sync-progress';
      readonly pins: readonly OverworldStagePinStatus[];
      readonly unlockedChapters: readonly CampaignChapterId[];
      readonly currentStageId: string;
    };

export type OverworldToUiMsg =
  | {
      readonly channel: typeof OVERWORLD_PORT_CHANNEL;
      readonly kind: 'state';
      readonly screen: GameScreenId;
      readonly activeChapter: CampaignChapterId;
      readonly hoveredStageId: string | null;
      readonly selectedStageId: string | null;
      readonly cameraZoom: number;
    }
  | {
      readonly channel: typeof OVERWORLD_PORT_CHANNEL;
      readonly kind: 'node-hovered';
      readonly stageId: string | null;
      readonly screenX: number;
      readonly screenY: number;
    }
  | {
      readonly channel: typeof OVERWORLD_PORT_CHANNEL;
      readonly kind: 'node-selected';
      readonly stageId: string;
      readonly screenX: number;
      readonly screenY: number;
    };
