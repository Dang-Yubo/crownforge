import type { BattleMatchConfig, BattleMatchStats } from '../shared/campaign-contracts.ts';
import type { HouseId, KeyforgeCard, RarityZh } from '../shared/keyforge-cards.ts';
import type { CardEngineApi } from './cards/card-api.ts';
import type { ArchonDeck } from './decks.ts';

export type PlayerSide = 'player' | 'ai';

export type TurnPhase =
  | 'mulligan'        // Optional 1-time opening hand mulligan for human player
  | 'choose-house'    // Step 2: pick active house
  | 'archive-choice'  // Step 2b: pick up all archived cards or keep them archived
  | 'main'            // Step 3: play, discard, use cards of active house
  | 'game-over';      // Someone forged 3 Crown Shards (Left -> Right -> Center)

export interface CardInstance {
  readonly uid: string;
  readonly card: KeyforgeCard;
  readonly owner: PlayerSide;
}

export interface UpgradeOnCreature {
  readonly uid: string;
  readonly card: KeyforgeCard;
  readonly owner: PlayerSide;
}

export interface CreatureInPlay {
  readonly uid: string;
  readonly card: KeyforgeCard;
  owner: PlayerSide;
  exhausted: boolean;
  damage: number;
  armorUsed: number;
  capturedAmber: number;
  stunned: boolean;
  powerCounters: number;
  elusiveUsedThisTurn: boolean;
  usedThisTurn?: boolean;
  invulnerableThisTurn?: boolean;
  tempSkirmishThisTurn?: boolean;
  tempFlankAndDrawReapThisTurn?: boolean;
  tempHouseThisTurn?: HouseId | null;
  tempUsableThisTurn?: boolean;
  tempFightOnlyThisTurn?: boolean;
  armorRemovedThisTurn?: boolean;
  /** 094 弦爪魔: while in play, opponent cannot choose this house */
  lockedHouse?: HouseId | null;
  /** 143 哈兰·心锁: control reverts when controller's source creature leaves */
  stolenByUid?: string | null;
  upgrades: UpgradeOnCreature[];
}

export interface ArtifactInPlay {
  readonly uid: string;
  readonly card: KeyforgeCard;
  owner: PlayerSide;
  exhausted: boolean;
  /** 131 袋中宇宙 / 289 安全场所: Æmber stored on this artifact spendable for forging */
  amberOnCard?: number;
  /** 288 总体规划 / 132 斯潘格勒之盒: face-down or boxed cards attached to this artifact */
  storedCards?: CardInstance[];
  /** 313 蛇索贼手: stolen artifact not in controller's 3 houses counts as Shadows */
  effectiveHouse?: HouseId | null;
}

export type TurnEffectId =
  | 'full-moon'
  | 'crystal-hive'
  | 'soft-landing'
  | 'next-mars-ready'
  | 'loot-bodies'
  | 'warsong'
  | 'library-access'
  | 'charge-damage'
  | 'take-hostages';

export type TurnEffectMap = Partial<Record<TurnEffectId, number>>;

export interface PlayerState {
  readonly side: PlayerSide;
  readonly deckName: string;
  readonly deckRecord: ArchonDeck;
  readonly houses: readonly HouseId[];
  /** Forged Crown Shards (default 0..3; target configurable via matchConfig.crownsToWin) */
  crowns: number;
  amber: number;
  chains: number;
  hand: CardInstance[];
  deck: CardInstance[];
  discard: CardInstance[];
  archive: CardInstance[];
  /** Out-of-game Purge zone (清除) */
  purged: CardInstance[];
  /** Tracks original owner for foreign cards captured into this player's archive (169/175/201) */
  archiveForeignOwners?: Record<string, PlayerSide>;
  battleline: CreatureInPlay[];
  artifacts: ArtifactInPlay[];

  /** Next-turn modifiers affecting this player's upcoming turn */
  skipForgeNextTurn: boolean;
  extraForgeCostNextTurn: number;
  forcedHouseNextTurn: HouseId | null;
  cantPlayActionsNextTurn: boolean;
  cantPlayCreaturesNextTurn: boolean;
  cantFightNextTurn: boolean;
  cantUseCardsNextTurn: boolean;
  interdimensionalGraftNextTurn: boolean;

  /** Active-turn modifiers promoted from *NextTurn or triggered this turn (cleared at turn end) */
  forcedHouseThisTurn: HouseId | null;
  cantPlayActionsThisTurn: boolean;
  cantPlayCreaturesThisTurn: boolean;
  cantFightThisTurn: boolean;
  cantUseCardsThisTurn: boolean;
  interdimensionalGraftThisTurn: boolean;

  /** Per-turn counters & flags */
  cardsPlayedThisTurn: number;
  creaturesPlayedThisTurn: number;
  creaturesUsedThisTurn: number;
  sanctumCardsPlayedThisTurn: number;
  enemyCreaturesDestroyedInFightThisTurn: number;
  discardedUntamedThisTurn: boolean;
  forgedKeyThisTurn: boolean;
  forgedKeyLastTurn: boolean;
  creaturesPlayedLastTurn: number;

  /** Decoupled stackable per-turn triggered effects & consumable charges (cleared at end of turn) */
  turnEffects: TurnEffectMap;

  /** Non-stacking boolean/list per-turn state flags (cleared at end of turn) */
  warHorsemanActive: boolean;
  dimensionDoorActive: boolean;
  phaseShiftRemaining: number;
  witchOfWildsUsedThisTurn: boolean;
  shieldOfJusticeActive: boolean;
  noElusiveThisTurn: boolean;
  cantPlayMoreCardsThisTurn: boolean;
  marsUsableRemaining: number;
  sanctumUsableThisTurn: boolean;
  untamedUsableThisTurn: boolean;
  fightAllowedHousesThisTurn: HouseId[];
}

export type PendingChoiceKind =
  | 'flank'                  // Choose left or right flank when playing a creature
  | 'fight-target'           // Choose an eligible enemy creature to fight
  | 'creature-target'        // Choose a creature for an effect (enemy, friendly, or any)
  | 'artifact-target'        // Choose an artifact in play for an effect
  | 'permanent-target'       // Choose either a creature or an artifact in play (e.g. 146 中子鲨鱼)
  | 'hand-archive'           // Choose a card from hand (to archive, discard, purge, etc.)
  | 'discard-creature-return'// Choose a card from discard pile (creature or any card)
  | 'house-choice'           // Choose a House (e.g. 控制弱者, 亡者复苏, 目盲光线, 混乱传送门)
  | 'number-choice'          // Choose a number (e.g. 057 末日之舞)
  | 'forge-split'            // Choose how much Æmber to spend from Safe Artifacts (袋中宇宙/安全场所) vs Pool when forging
  | 'choice-binary';         // Choose between two labeled effect options

export interface PendingChoice {
  readonly kind: PendingChoiceKind;
  readonly prompt: string;
  readonly sourceUid: string;
  readonly sourceName: string;
  /** Valid creature uids for target selection */
  readonly validCreatureUids?: readonly string[];
  /** Valid artifact uids for artifact target selection */
  readonly validArtifactUids?: readonly string[];
  /** Valid hand card uids for hand selection */
  readonly validHandUids?: readonly string[];
  /** Valid discard card uids for discard selection */
  readonly validDiscardUids?: readonly string[];
  /** Which player's discard pile validDiscardUids belong to (default active player) */
  readonly discardOwnerSide?: PlayerSide;
  /** Valid houses for house-choice */
  readonly validHouses?: readonly HouseId[];
  /** Valid numbers for number-choice */
  readonly validNumbers?: readonly number[];
  /** Two option labels for binary choice */
  readonly options?: readonly [string, string];
  /** Internal callback key describing what happens when resolved */
  readonly effectKey: string;
  /** Optional card number that owns custom pending resolution */
  readonly handlerCardNumber?: string;
  /** Optional extra payload (e.g. second target, remaining count, etc.) */
  readonly firstTargetUid?: string;
  readonly remainingCount?: number;
  readonly pickedUids?: readonly string[];
  /** True when the player may skip/stop early ("可以..." / "最多N个..." / "任意数量...") */
  readonly optional?: boolean;
  /** Custom label for the skip/stop button when `optional` is true */
  readonly skipLabel?: string;
  readonly extra?: Readonly<Record<string, string | number | boolean>>;
}

export interface BattleLogEntry {
  readonly id: number;
  readonly turn: number;
  readonly side: PlayerSide | 'system';
  readonly text: string;
  readonly tone?: 'forge' | 'combat' | 'amber' | 'info';
}

export type BattleFxEvent =
  | {
      readonly kind: 'damage';
      readonly targetUid: string;
      readonly targetSide: PlayerSide;
      readonly targetName: string;
      readonly dealt: number;
      readonly blocked: number;
      readonly dodged?: boolean;
      readonly shieldImmune?: boolean;
      readonly destroyed: boolean;
    }
  | {
      readonly kind: 'heal';
      readonly targetUid: string;
      readonly targetSide: PlayerSide;
      readonly amount: number;
    }
  | {
      readonly kind: 'fight-clash';
      readonly attackerUid: string;
      readonly attackerSide: PlayerSide;
      readonly defenderUid: string;
      readonly defenderSide: PlayerSide;
    }
  | {
      readonly kind: 'amber-gain';
      readonly toSide: PlayerSide;
      readonly amount: number;
      readonly fromKind: 'card-play' | 'reap' | 'steal' | 'effect';
      readonly sourceUid?: string;
    }
  | {
      readonly kind: 'amber-capture';
      readonly fromSide: PlayerSide;
      readonly toSide: PlayerSide;
      readonly targetUid: string;
      readonly amount: number;
    }
  | {
      readonly kind: 'amber-lose';
      readonly side: PlayerSide;
      readonly amount: number;
      readonly reason?: 'steal' | 'lose';
    }
  | {
      readonly kind: 'reap-burst';
      readonly side: PlayerSide;
      readonly sourceUid: string;
      readonly cardName: string;
    }
  | {
      readonly kind: 'card-activate';
      readonly side: PlayerSide;
      readonly uid: string;
      readonly cardNumber: string;
      readonly cardName: string;
      readonly actionType: '行动' | '万能';
    }
  | {
      readonly kind: 'summon';
      readonly uid: string;
      readonly side: PlayerSide;
      readonly cardType: '生物' | '神器';
    }
  | {
      readonly kind: 'destroy';
      readonly targetUid: string;
      readonly targetSide: PlayerSide;
      readonly cardNumber: string;
      readonly rarity: RarityZh;
    }
  | {
      readonly kind: 'forge-shard';
      readonly side: PlayerSide;
      readonly shard: 1 | 2 | 3;
      readonly cost: number;
    }
  | {
      readonly kind: 'aoe-wave';
      readonly side: PlayerSide;
      readonly houseId: HouseId;
      readonly scope: 'all' | 'enemy' | 'friendly';
    }
  | {
      readonly kind: 'projectile';
      readonly fromSide: PlayerSide;
      readonly fromUid?: string;
      readonly toSide: PlayerSide;
      readonly toUid: string;
      readonly houseId: HouseId;
    }
  | {
      readonly kind: 'stun-fx';
      readonly side: PlayerSide;
      readonly targetUid: string;
      readonly mode: 'apply' | 'remove';
    }
  | {
      readonly kind: 'purge-vortex';
      readonly side: PlayerSide;
      readonly targetUid: string;
      readonly cardNumber: string;
      readonly rarity: RarityZh;
    }
  | {
      readonly kind: 'zone-fly';
      readonly fromSide: PlayerSide;
      readonly toSide: PlayerSide;
      readonly fromUid?: string;
      readonly fromZone?: 'board' | 'hand' | 'discard' | 'deck' | 'archive';
      readonly cardNumber?: string;
      readonly cardName?: string;
      readonly dest: 'hand' | 'archive' | 'deck' | 'discard';
      readonly detail?: string;
      readonly hiddenFace?: boolean;
      readonly manual?: boolean;
    }
  | {
      readonly kind: 'control-steal';
      readonly fromSide: PlayerSide;
      readonly toSide: PlayerSide;
      readonly targetUid: string;
    }
  | {
      readonly kind: 'chain-fx';
      readonly side: PlayerSide;
      readonly delta: number;
    }
  | {
      readonly kind: 'check-alert';
      readonly side: PlayerSide;
    }
  | {
      readonly kind: 'unforge-shard';
      readonly side: PlayerSide;
      readonly remainingCrowns: number;
    }
  | {
      readonly kind: 'draw-cards';
      readonly side: PlayerSide;
      readonly count: number;
    }
  | {
      readonly kind: 'deck-top-fx';
      readonly side: PlayerSide;
      readonly cardNumber: string;
      readonly cardName: string;
      readonly mode: 'play' | 'archive' | 'discard' | 'hand' | 'reveal';
      readonly detail?: string;
      readonly hiddenFace?: boolean;
    }
  | {
      readonly kind: 'deck-shuffle-fx';
      readonly side: PlayerSide;
      readonly reason?: string;
    };

export interface BattleVisualEvent {
  readonly id: number;
  readonly kind: 'forge' | 'house' | 'card-play' | 'turn-end';
  readonly side: PlayerSide;
  readonly title: string;
  readonly subtitle: string;
  readonly cardNumber?: string;
  readonly houseId?: HouseId;
  readonly shard?: 1 | 2 | 3;
}

export interface BattleState {
  mode: 'pve' | 'pvp';
  turn: number;
  activeSide: PlayerSide;
  firstPlayer: PlayerSide;
  phase: TurnPhase;
  mulliganDone: Record<PlayerSide, boolean>;
  activeHouse: HouseId | null;
  /** Optional 2nd active house for Twin-House Gravity Anomaly (`matchConfig.dualHousePerTurn`). */
  secondaryActiveHouse?: HouseId | null;
  /** First Turn Rule: Turn 1 starting player may only play or discard 1 card */
  turn1CardsPlayedOrDiscarded: number;
  /** Rule of Six: count per card name played/used this turn */
  ruleOfSixCounts: Record<string, number>;
  players: Record<PlayerSide, PlayerState>;
  pending: PendingChoice | null;
  winner: PlayerSide | null;
  lastForgedEvent: { side: PlayerSide; shard: 1 | 2 | 3; turn: number } | null;
  lastVisualEvent: BattleVisualEvent | null;
  nextVisualEventId: number;
  fxQueue: BattleFxEvent[];
  log: BattleLogEntry[];
  nextLogId: number;
  nextUid: number;
  /** Optional campaign / minigame / puzzle / boss match configuration. */
  matchConfig?: BattleMatchConfig;
  /** Current boss encounter phase (starts at 1, advances to 2 / 3 as player forges crowns). */
  bossPhase?: number;
  /** Serializable state bag for minigames, relics, environments, and tutorial progression. */
  customState?: Record<string, unknown>;
  /** Real-time deterministic telemetry for 3-star campaign objectives. */
  matchStats?: BattleMatchStats;
  /** Optional custom win/loss explanation populated by scenario hooks or puzzle turnLimit. */
  customOutcomeReason?: string | null;
}

export interface ScenarioHook {
  readonly id?: string;
  onMatchStart?(api: CardEngineApi, state: BattleState): void;
  onTurnStart?(api: CardEngineApi, state: BattleState, side: PlayerSide): void;
  onHouseChosen?(api: CardEngineApi, state: BattleState, side: PlayerSide, house: HouseId): void;
  onCardPlayed?(api: CardEngineApi, state: BattleState, side: PlayerSide, inst: CardInstance): void;
  onAfterForge?(api: CardEngineApi, state: BattleState, side: PlayerSide, shard: number, cost: number): void;
  onCreatureDestroyed?(
    api: CardEngineApi,
    state: BattleState,
    ownerSide: PlayerSide,
    cr: CreatureInPlay,
    killerSide?: PlayerSide,
  ): void;
  onCreatureHealed?(
    api: CardEngineApi,
    state: BattleState,
    side: PlayerSide,
    cr: CreatureInPlay,
    amount: number,
  ): void;
  onTurnEnd?(api: CardEngineApi, state: BattleState, side: PlayerSide): void;
  modifyForgeCost?(state: BattleState, side: PlayerSide, baseCost: number): number;
  modifyCreaturePower?(state: BattleState, side: PlayerSide, cr: CreatureInPlay, basePower: number): number;
  modifyCreatureArmor?(state: BattleState, side: PlayerSide, cr: CreatureInPlay, baseArmor: number): number;
  modifyAmberGain?(state: BattleState, side: PlayerSide, amount: number, source?: string): number;
  checkCustomOutcome?(state: BattleState): { winner: PlayerSide; reason: string } | null;
  onActionAttempt?(
    state: BattleState,
    side: PlayerSide,
    cmd: string,
    val?: string,
  ): { blocked?: boolean; reason?: string } | void;
}

export type ScenarioRuntimeHooks = readonly ScenarioHook[];
export type CampaignHookRunner = (state: BattleState) => ScenarioRuntimeHooks;

export interface AiPromptContext {
  readonly sourceUid: string;
  readonly sourceName: string;
  readonly handlerCardNumber: string;
  readonly effectKey: string;
  readonly prompt: string;
  readonly optional?: boolean;
  readonly extra?: Readonly<Record<string, string | number | boolean>>;
}

export interface AiPromptResolver {
  pickCreature?(
    state: BattleState,
    side: PlayerSide,
    candidates: readonly CreatureInPlay[],
    ctx: AiPromptContext,
  ): string | null;
  pickArtifact?(
    state: BattleState,
    side: PlayerSide,
    candidates: readonly ArtifactInPlay[],
    ctx: AiPromptContext,
  ): string | null;
  pickHand?(
    state: BattleState,
    side: PlayerSide,
    candidates: readonly CardInstance[],
    ctx: AiPromptContext,
  ): string | null;
  pickDiscard?(
    state: BattleState,
    side: PlayerSide,
    discardOwnerSide: PlayerSide,
    candidates: readonly CardInstance[],
    ctx: AiPromptContext,
  ): string | null;
  pickHouse?(
    state: BattleState,
    side: PlayerSide,
    houses: readonly HouseId[],
    ctx: AiPromptContext,
  ): HouseId | null;
  pickNumber?(
    state: BattleState,
    side: PlayerSide,
    numbers: readonly number[],
    ctx: AiPromptContext,
  ): number | null;
  pickBinary?(
    state: BattleState,
    side: PlayerSide,
    options: readonly [string, string],
    ctx: AiPromptContext,
  ): '0' | '1';
  pickUpgradeTarget?(
    state: BattleState,
    side: PlayerSide,
    upgradeCardNumber: string,
    candidates: readonly CreatureInPlay[],
  ): string | null;
  pickReadyAndFightTarget?(
    state: BattleState,
    side: PlayerSide,
    attacker: CreatureInPlay,
    targets: readonly CreatureInPlay[],
  ): string | null;
}
