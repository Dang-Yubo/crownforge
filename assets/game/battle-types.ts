import type { HouseId, KeyforgeCard, RarityZh } from '../shared/keyforge-cards.ts';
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
  readonly owner: PlayerSide;
  exhausted: boolean;
  damage: number;
  armorUsed: number;
  capturedAmber: number;
  stunned: boolean;
  powerCounters: number;
  elusiveUsedThisTurn: boolean;
  upgrades: UpgradeOnCreature[];
}

export interface ArtifactInPlay {
  readonly uid: string;
  readonly card: KeyforgeCard;
  readonly owner: PlayerSide;
  exhausted: boolean;
}

export interface PlayerState {
  readonly side: PlayerSide;
  readonly deckName: string;
  readonly deckRecord: ArchonDeck;
  readonly houses: readonly [HouseId, HouseId, HouseId];
  /** 0..3 forged Crown Shards (1=Left Wing, 2=Right Wing, 3=Central Core -> Win!) */
  crowns: number;
  amber: number;
  chains: number;
  hand: CardInstance[];
  deck: CardInstance[];
  discard: CardInstance[];
  archive: CardInstance[];
  battleline: CreatureInPlay[];
  artifacts: ArtifactInPlay[];
  /** Temporary modifiers affecting this player's next turn */
  skipForgeNextTurn: boolean;
  extraForgeCostNextTurn: number;
  /** Per-turn temporary flags (cleared at end of turn) */
  fullMoonActive: boolean;
  crystalHiveActive: boolean;
  softLandingActive: boolean;
  nextMarsReady: boolean;
  warHorsemanActive: boolean;
}

export type PendingChoiceKind =
  | 'flank'                  // Choose left or right flank when playing a creature
  | 'fight-target'           // Choose an eligible enemy creature to fight
  | 'creature-target'        // Choose a creature for an effect (enemy, friendly, or any)
  | 'hand-archive'           // Choose a card from hand to archive
  | 'discard-creature-return'// Choose a creature from discard to return to hand
  | 'choice-binary';         // Choose between two labeled effect options

export interface PendingChoice {
  readonly kind: PendingChoiceKind;
  readonly prompt: string;
  readonly sourceUid: string;
  readonly sourceName: string;
  /** Valid creature uids for target selection */
  readonly validCreatureUids?: readonly string[];
  /** Valid hand card uids for hand selection */
  readonly validHandUids?: readonly string[];
  /** Valid discard card uids for discard selection */
  readonly validDiscardUids?: readonly string[];
  /** Two option labels for binary choice (e.g. 知识就是力量 / 内部通话) */
  readonly options?: readonly [string, string];
  /** Internal callback key describing what happens when resolved */
  readonly effectKey: string;
  /** Optional extra payload (e.g. second target for 双头放电) */
  readonly firstTargetUid?: string;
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
}
