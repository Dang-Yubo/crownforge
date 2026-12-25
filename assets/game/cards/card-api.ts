import type { HouseId, KeyforgeCard } from '../../shared/keyforge-cards.ts';
import type {
  ArtifactInPlay,
  BattleState,
  CardInstance,
  CreatureInPlay,
  PendingChoice,
  PlayerSide,
  TurnEffectId,
} from '../battle-types.ts';

export interface PromptOptions {
  readonly optional?: boolean;
  readonly skipLabel?: string;
  readonly extra?: Readonly<Record<string, string | number | boolean>>;
}

export interface PlayContext {
  readonly card: KeyforgeCard;
  readonly sourceUid: string;
  readonly creature?: CreatureInPlay;
  readonly artifact?: ArtifactInPlay;
  /** For upgrades: the creature it was just attached to */
  readonly attachedTo?: { side: PlayerSide; creature: CreatureInPlay };
}

export interface CardEngineApi {
  otherSide(side: PlayerSide): PlayerSide;
  sideLabel(side: PlayerSide): string;
  isAutomated(state: BattleState, side: PlayerSide): boolean;
  addLog(state: BattleState, side: PlayerSide | 'system', text: string, tone?: 'forge' | 'combat' | 'amber' | 'info'): void;
  /** Add stack(s) of a decoupled per-turn triggered effect or consumable charge (always stacks cleanly!). */
  addTurnEffect(state: BattleState, side: PlayerSide, effectId: TurnEffectId, stacks?: number): number;
  getTurnEffectStacks(state: BattleState, side: PlayerSide, effectId: TurnEffectId): number;
  shuffle<T>(arr: T[]): void;
  isOnFlank(battleline: readonly CreatureInPlay[], index: number): boolean;
  getNeighbors(battleline: readonly CreatureInPlay[], creature: CreatureInPlay): CreatureInPlay[];
  getCreaturePower(state: BattleState, side: PlayerSide, cr: CreatureInPlay): number;
  getCreatureArmor(state: BattleState, side: PlayerSide, cr: CreatureInPlay): number;
  getForgeCost(state: BattleState, side: PlayerSide): number;
  getCrownsToWin(state: BattleState, side: PlayerSide): number;
  getBattlelineLimit(state: BattleState, side: PlayerSide): number;
  creatureKeywords(state: BattleState, side: PlayerSide, cr: CreatureInPlay): {
    taunt: boolean;
    elusive: boolean;
    skirmish: boolean;
    poison: boolean;
    assault: number;
    hazardous: number;
  };
  allCreatures(state: BattleState): CreatureInPlay[];
  allArtifacts(state: BattleState): ArtifactInPlay[];
  findCreature(state: BattleState, uid: string): { side: PlayerSide; creature: CreatureInPlay; index: number } | null;
  findArtifact(state: BattleState, uid: string): { side: PlayerSide; artifact: ArtifactInPlay; index: number } | null;

  /** Resource & card manipulation primitives */
  drawCards(state: BattleState, side: PlayerSide, count: number): number;
  gainAmber(state: BattleState, side: PlayerSide, amount: number, reason?: string): number;
  loseAmber(state: BattleState, side: PlayerSide, amount: number): number;
  stealAmber(state: BattleState, thiefSide: PlayerSide, amount: number): number;
  captureAmber(state: BattleState, captorSide: PlayerSide, cr: CreatureInPlay, amount: number, fromSide?: PlayerSide): number;
  gainChains(state: BattleState, side: PlayerSide, amount: number): void;
  discardRandomHandCard(state: BattleState, side: PlayerSide): CardInstance | null;
  archiveCardFromHand(state: BattleState, side: PlayerSide, cardUid: string): CardInstance | null;
  archivePermanent(state: BattleState, archiveOwner: PlayerSide, targetSide: PlayerSide, uid: string, isArtifact?: boolean): boolean;
  purgeFromDiscard(state: BattleState, discardOwner: PlayerSide, cardUid: string): CardInstance | null;
  purgeFromHand(state: BattleState, side: PlayerSide, cardUid: string): CardInstance | null;
  purgeCreature(state: BattleState, targetSide: PlayerSide, cr: CreatureInPlay): void;

  /** Combat & board primitives */
  dealDamage(
    state: BattleState,
    targetSide: PlayerSide,
    cr: CreatureInPlay,
    rawAmount: number,
    options?: { ignoreArmor?: boolean; purgeIfDestroyed?: boolean; killerSide?: PlayerSide; inFight?: boolean },
  ): { dealt: number; destroyed: boolean };
  healCreature(cr: CreatureInPlay, maxAmount: number, state?: BattleState, side?: PlayerSide): number;
  removeCreature(
    state: BattleState,
    targetSide: PlayerSide,
    cr: CreatureInPlay,
    destination: 'discard' | 'hand' | 'deck-top' | 'deck-shuffle' | 'purge' | 'archive',
    options?: { killerSide?: PlayerSide; inFight?: boolean; archiveToSide?: PlayerSide },
  ): void;
  removeArtifact(
    state: BattleState,
    targetSide: PlayerSide,
    art: ArtifactInPlay,
    destination: 'discard' | 'hand' | 'deck-top' | 'purge' | 'archive',
  ): void;
  takeControlOfCreature(state: BattleState, newController: PlayerSide, oldController: PlayerSide, cr: CreatureInPlay, stolenByUid?: string): void;
  takeControlOfArtifact(state: BattleState, newController: PlayerSide, oldController: PlayerSide, art: ArtifactInPlay, forceShadowIfOffDeck?: boolean): void;
  swapFriendlyCreatures(state: BattleState, side: PlayerSide, uidA: string, uidB: string): void;
  readyAndFight(
    state: BattleState,
    side: PlayerSide,
    cr: CreatureInPlay,
    extra?: { fightCountRemaining?: number; onDoneKey?: string; originSourceUid?: string },
  ): void;
  forceFightTarget(state: BattleState, attackerSide: PlayerSide, attacker: CreatureInPlay, defender: CreatureInPlay): void;
  playCardDirectly(state: BattleState, side: PlayerSide, inst: CardInstance, options?: { ready?: boolean; free?: boolean }): boolean;
  putCreatureIntoPlay(state: BattleState, side: PlayerSide, inst: CardInstance, options?: { ready?: boolean; flank?: 'left' | 'right' }): CreatureInPlay | null;
  useArtifactAsController(state: BattleState, actorSide: PlayerSide, artSide: PlayerSide, art: ArtifactInPlay): void;
  forgeKeyNow(state: BattleState, side: PlayerSide, cost: number, reason: string): boolean;
  unforgeOpponentKey(state: BattleState, oppSide: PlayerSide, reason: string): boolean;
  triggerReapEffect(state: BattleState, side: PlayerSide, cr: CreatureInPlay): void;
  triggerPlayEffect(state: BattleState, side: PlayerSide, card: KeyforgeCard, sourceUid: string): void;
  emitDeckTopFx(
    state: BattleState,
    side: PlayerSide,
    card: KeyforgeCard,
    mode: 'play' | 'archive' | 'discard' | 'hand' | 'reveal',
    detail?: string,
    options?: { hiddenFace?: boolean },
  ): void;
  emitZoneFly(
    state: BattleState,
    evt: {
      fromSide: PlayerSide;
      toSide: PlayerSide;
      fromUid?: string;
      fromZone?: 'board' | 'hand' | 'discard' | 'deck' | 'archive';
      cardNumber?: string;
      cardName?: string;
      dest: 'hand' | 'archive' | 'deck' | 'discard';
      detail?: string;
      hiddenFace?: boolean;
    },
  ): void;
  emitShuffleFx(state: BattleState, side: PlayerSide, reason?: string): void;
  emitArtifactAmberStore(state: BattleState, side: PlayerSide, artUid: string, amount: number): void;

  /** Interactive choice helpers (auto-smart for AI, prompt for human; supports optional / up-to-N early stop!) */
  promptCreature(
    state: BattleState,
    side: PlayerSide,
    sourceUid: string,
    sourceName: string,
    candidates: readonly CreatureInPlay[],
    handlerCardNumber: string,
    effectKey: string,
    prompt: string,
    extraOrOpts?: Readonly<Record<string, string | number | boolean>> | PromptOptions,
  ): void;
  promptArtifact(
    state: BattleState,
    side: PlayerSide,
    sourceUid: string,
    sourceName: string,
    candidates: readonly ArtifactInPlay[],
    handlerCardNumber: string,
    effectKey: string,
    prompt: string,
    extraOrOpts?: Readonly<Record<string, string | number | boolean>> | PromptOptions,
  ): void;
  promptPermanent(
    state: BattleState,
    side: PlayerSide,
    sourceUid: string,
    sourceName: string,
    creatures: readonly CreatureInPlay[],
    artifacts: readonly ArtifactInPlay[],
    handlerCardNumber: string,
    effectKey: string,
    prompt: string,
    extraOrOpts?: Readonly<Record<string, string | number | boolean>> | PromptOptions,
  ): void;
  promptHand(
    state: BattleState,
    side: PlayerSide,
    sourceUid: string,
    sourceName: string,
    candidates: readonly CardInstance[],
    handlerCardNumber: string,
    effectKey: string,
    prompt: string,
    extraOrOpts?: Readonly<Record<string, string | number | boolean>> | PromptOptions,
  ): void;
  promptDiscard(
    state: BattleState,
    side: PlayerSide,
    discardOwnerSide: PlayerSide,
    sourceUid: string,
    sourceName: string,
    candidates: readonly CardInstance[],
    handlerCardNumber: string,
    effectKey: string,
    prompt: string,
    extraOrOpts?: Readonly<Record<string, string | number | boolean>> | PromptOptions,
  ): void;
  promptHouse(
    state: BattleState,
    side: PlayerSide,
    sourceUid: string,
    sourceName: string,
    houses: readonly HouseId[],
    handlerCardNumber: string,
    effectKey: string,
    prompt: string,
    extraOrOpts?: Readonly<Record<string, string | number | boolean>> | PromptOptions,
  ): void;
  promptNumber(
    state: BattleState,
    side: PlayerSide,
    sourceUid: string,
    sourceName: string,
    numbers: readonly number[],
    handlerCardNumber: string,
    effectKey: string,
    prompt: string,
    extraOrOpts?: PromptOptions,
  ): void;
  promptBinary(
    state: BattleState,
    side: PlayerSide,
    sourceUid: string,
    sourceName: string,
    options: readonly [string, string],
    handlerCardNumber: string,
    effectKey: string,
    prompt: string,
    extra?: Readonly<Record<string, string | number | boolean>>,
  ): void;
}

export interface CardHandler {
  /** Extra play-eligibility gate (e.g. 037 凯里菲巨龙 needs >=7 Æmber, 104 真祖魔 needs >=3 Æmber). */
  canPlay?: (api: CardEngineApi, state: BattleState, side: PlayerSide, inst: CardInstance) => boolean;
  /** Play: effect (actions, creatures, artifacts, upgrades). */
  onPlay?: (api: CardEngineApi, state: BattleState, side: PlayerSide, ctx: PlayContext) => void;
  /** Reap: effect (or Fight/Reap). */
  onReap?: (api: CardEngineApi, state: BattleState, side: PlayerSide, cr: CreatureInPlay) => void;
  /** Before Fight: effect. Return false to prevent normal attacker combat damage (e.g. 086 盖伯斯·长臂). */
  onBeforeFight?: (
    api: CardEngineApi,
    state: BattleState,
    attackerSide: PlayerSide,
    attacker: CreatureInPlay,
    defender: CreatureInPlay,
  ) => boolean | void;
  /** Fight: effect (triggers when attacker survives). */
  onFight?: (
    api: CardEngineApi,
    state: BattleState,
    attackerSide: PlayerSide,
    attacker: CreatureInPlay,
    defender: CreatureInPlay,
  ) => void;
  /** Triggered when an enemy creature is destroyed while fighting this creature. */
  onDestroyEnemyInFight?: (
    api: CardEngineApi,
    state: BattleState,
    mySide: PlayerSide,
    me: CreatureInPlay,
    enemy: CreatureInPlay,
    enemySide: PlayerSide,
  ) => void;
  /** Creature Action: / Omni: ability. */
  onCreatureAction?: (api: CardEngineApi, state: BattleState, side: PlayerSide, cr: CreatureInPlay) => void;
  /** Artifact Action: / Omni: ability. */
  onArtifactAction?: (api: CardEngineApi, state: BattleState, side: PlayerSide, art: ArtifactInPlay) => void;
  /** Has Action: ability (on active house). */
  hasAction?: boolean;
  /** Has Omni: ability (usable regardless of active house!). */
  hasOmni?: boolean;
  /** Destroyed: effect on creature or attached upgrade. Return true if replacement prevented going to discard. */
  onDestroyed?: (api: CardEngineApi, state: BattleState, ownerSide: PlayerSide, cr: CreatureInPlay) => boolean | void;
  /** Leaves Play: effect (e.g. 303 老鼠麦格达, 143 哈兰·心锁, 132 斯潘格勒之盒). */
  onLeavesPlay?: (api: CardEngineApi, state: BattleState, ownerSide: PlayerSide, uid: string) => void;
  /** End-of-turn hook while in play. */
  onTurnEnd?: (api: CardEngineApi, state: BattleState, side: PlayerSide, cr: CreatureInPlay) => void;
  /** Marks a card whose effect is purely continuous/keyword/vanilla and handled in engine aura hooks. */
  passive?: true;
  /** Custom pending choice resolution. */
  onResolvePending?: (
    api: CardEngineApi,
    state: BattleState,
    side: PlayerSide,
    pending: PendingChoice,
    choice: string,
  ) => void;
}
