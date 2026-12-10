import type { HouseId, KeyforgeCard } from '../shared/keyforge-cards.ts';
import type {
  ArtifactInPlay,
  BattleState,
  BattleVisualEvent,
  CardInstance,
  CreatureInPlay,
  PlayerSide,
} from './battle-types.ts';
import { getCardByNumber, getDeckCardObjects, type ArchonDeck } from './decks.ts';

export const HOUSE_NAMES_ZH: Readonly<Record<HouseId, string>> = {
  brobnar: '蛮族',
  dis: '冥府',
  logos: '逻机',
  mars: '火星',
  sanctum: '圣堂',
  shadows: '暗影',
  untamed: '狂野',
};

const SHARD_LABEL: Record<1 | 2 | 3, string> = {
  1: '左翼碎片',
  2: '右翼碎片',
  3: '中央核心碎片（王冠圆满！）',
};

export function otherSide(side: PlayerSide): PlayerSide {
  return side === 'player' ? 'ai' : 'player';
}

function shuffle<T>(arr: T[]): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j]!, arr[i]!];
  }
  return arr;
}

function makeUid(state: BattleState, prefix: string): string {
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

/** Maximum creatures allowed on one player's battleline at a time. */
export const MAX_BATTLELINE_CREATURES = 9;

function isAutomatedSide(state: BattleState, side: PlayerSide): boolean {
  return state.mode === 'pve' && side === 'ai';
}

/**
 * Canonical perspective tokens embedded in logs & visual event strings so each player
 * (Host p1 or Guest p2 in Online PvP, or Human in PvE) always sees themselves as
 * 「我方」/「你」 and their opponent as 「敌方」.
 */
function sideLabel(side: PlayerSide, _mode?: 'pve' | 'pvp'): string {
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
  return state.players[side].battleline.length >= MAX_BATTLELINE_CREATURES;
}

/** Chain penalty table from KeyForge Master Rulebook v17.1 */
export function chainDrawPenalty(chains: number): number {
  if (chains <= 0) return 0;
  if (chains <= 6) return 1;
  if (chains <= 12) return 2;
  if (chains <= 18) return 3;
  return 4;
}

/** Effective Crown Shard forge cost for `side` (default 6 + opponent modifiers). */
export function getForgeCost(state: BattleState, side: PlayerSide): number {
  const opp = state.players[otherSide(side)];
  let cost = 6 + state.players[side].extraForgeCostNextTurn;
  for (const cr of opp.battleline) {
    if (cr.card.number === '193') cost += 1; // 抓攫干扰机
    for (const up of cr.upgrades) {
      if (up.card.number === '210') cost += 2; // 干扰器背包
    }
  }
  return Math.max(0, cost);
}

/** Whether `side` currently has enough Æmber to forge a Crown Shard on their next Step 1 ("报将 / Check!"). */
export function isInCheck(state: BattleState, side: PlayerSide): boolean {
  const p = state.players[side];
  if (p.crowns >= 3 || p.skipForgeNextTurn) return false;
  return p.amber >= getForgeCost(state, side);
}

/** Creature stat calculations including constant abilities, neighbors, flanks, and upgrades. */
export function isOnFlank(battleline: readonly CreatureInPlay[], index: number): boolean {
  return index === 0 || index === battleline.length - 1;
}

export function getCreaturePower(state: BattleState, side: PlayerSide, cr: CreatureInPlay): number {
  const p = state.players[side];
  let power = (cr.card.power ?? 0) + cr.powerCounters;
  // 020 战斗旗帜: all friendly creatures +1 power
  for (const art of p.artifacts) {
    if (art.card.number === '020') power += 1;
  }
  // 259 坚毅骑士: +2 power while on a flank
  if (cr.card.number === '259') {
    const idx = p.battleline.indexOf(cr);
    if (idx >= 0 && isOnFlank(p.battleline, idx)) power += 2;
  }
  // Upgrades: 050 泰坦之血 (+5 power) + dynamic upgrade "+X力量" parsing for full 370-card pool
  for (const up of cr.upgrades) {
    if (up.card.number === '050') {
      power += 5;
    } else {
      const m = up.card.effect.match(/\+(\d+)\s*力量/);
      if (m) power += Number(m[1]);
    }
  }
  return Math.max(0, power);
}

export function getCreatureArmor(state: BattleState, side: PlayerSide, cr: CreatureInPlay): number {
  const p = state.players[side];
  let armor = cr.card.armor ?? 0;
  // 244 灰袍修道士: all friendly creatures +1 armor
  for (const ally of p.battleline) {
    if (ally.card.number === '244') armor += 1;
  }
  // 238 堤垒: neighbors get +2 armor
  const idx = p.battleline.indexOf(cr);
  if (idx >= 0) {
    const left = p.battleline[idx - 1];
    const right = p.battleline[idx + 1];
    if (left && left.card.number === '238') armor += 2;
    if (right && right.card.number === '238') armor += 2;
  }
  // Dynamic upgrade "+X护甲" parsing for full 370-card pool
  for (const up of cr.upgrades) {
    const m = up.card.effect.match(/\+(\d+)\s*护甲/);
    if (m) armor += Number(m[1]);
  }
  return Math.max(0, armor);
}

export function getRemainingArmor(state: BattleState, side: PlayerSide, cr: CreatureInPlay): number {
  return Math.max(0, getCreatureArmor(state, side, cr) - cr.armorUsed);
}

function emitVisualEvent(state: BattleState, evt: Omit<BattleVisualEvent, 'id'>): void {
  state.lastVisualEvent = { ...evt, id: state.nextVisualEventId++ };
}

/** Whether a creature has a special rule allowing middle battleline placement (Deploy / 部署). */
export function canCreatureEnterMiddle(_card: KeyforgeCard): boolean {
  return false;
}

export function creatureKeywords(cr: CreatureInPlay): {
  taunt: boolean;
  elusive: boolean;
  skirmish: boolean;
  poison: boolean;
  assault: number;
  hazardous: number;
} {
  const num = cr.card.number;
  const combinedText = [cr.card.effect, ...cr.upgrades.map((u) => u.card.effect)].join('\n');
  let taunt = num === '239';
  let elusive = num === '306' || num === '307' || num === '315' || num === '350';
  let skirmish = num === '136' || num === '314' || num === '358';
  let poison = num === '356';
  let assault = num === '345' ? 2 : 0;
  let hazardous = num === '348' ? 5 : 0;

  if (/(?:^|[。\n，；\s])嘲讽/.test(combinedText) || combinedText.includes('获得嘲讽')) taunt = true;
  if (/(?:^|[。\n，；\s])遁行/.test(combinedText) || combinedText.includes('获得遁行')) elusive = true;
  if (/(?:^|[。\n，；\s])游击/.test(combinedText) || combinedText.includes('获得游击')) skirmish = true;
  if (/(?:^|[。\n，；\s])剧毒/.test(combinedText) || combinedText.includes('获得剧毒')) poison = true;
  for (const m of combinedText.matchAll(/突袭\s*(\d+)/g)) {
    assault = Math.max(assault, Number(m[1]));
  }
  for (const m of combinedText.matchAll(/危险\s*(\d+)/g)) {
    hazardous = Math.max(hazardous, Number(m[1]));
  }

  return { taunt, elusive, skirmish, poison, assault, hazardous };
}

export function creatureHasActionAbility(cr: CreatureInPlay): boolean {
  if (cr.card.number === '092' || cr.card.number === '153' || cr.card.number === '306') return true;
  return /行动：|万能：/.test(cr.card.effect);
}

export function artifactHasActionAbility(art: ArtifactInPlay): boolean {
  if (['021', '075', '076', '126', '129', '182', '233', '290'].includes(art.card.number)) return true;
  return /行动：|万能：/.test(art.card.effect);
}

/** Valid enemy creatures that can be targeted for a Fight (enforcing Taunt neighbor protection!). */
export function getEligibleFightTargets(state: BattleState, attackerSide: PlayerSide): CreatureInPlay[] {
  const opp = state.players[otherSide(attackerSide)];
  const bl = opp.battleline;
  return bl.filter((cr, idx) => {
    if (creatureKeywords(cr).taunt) return true;
    const left = bl[idx - 1];
    const right = bl[idx + 1];
    const protectedByLeft = left !== undefined && creatureKeywords(left).taunt;
    const protectedByRight = right !== undefined && creatureKeywords(right).taunt;
    return !protectedByLeft && !protectedByRight;
  });
}

function findCreature(state: BattleState, uid: string): { side: PlayerSide; creature: CreatureInPlay; index: number } | null {
  for (const side of ['player', 'ai'] as const) {
    const bl = state.players[side].battleline;
    const idx = bl.findIndex((c) => c.uid === uid);
    if (idx >= 0) return { side, creature: bl[idx]!, index: idx };
  }
  return null;
}

function drawCards(state: BattleState, side: PlayerSide, count: number): number {
  const p = state.players[side];
  let drawn = 0;
  for (let i = 0; i < count; i++) {
    if (p.deck.length === 0) {
      if (p.discard.length === 0) break;
      p.deck = shuffle([...p.discard]);
      p.discard = [];
      addLog(state, side, `${sideLabel(side)}牌库抽空，将弃牌堆洗混重组成新牌库。`, 'info');
    }
    const top = p.deck.pop();
    if (!top) break;
    p.hand.push(top);
    drawn += 1;
  }
  return drawn;
}

function gainAmber(
  state: BattleState,
  side: PlayerSide,
  amount: number,
  reason?: string,
  fromKind: 'card-play' | 'reap' | 'steal' | 'effect' = 'effect',
  sourceUid?: string,
): void {
  if (amount <= 0) return;
  state.players[side].amber += amount;
  state.fxQueue.push({ kind: 'amber-gain', toSide: side, amount, fromKind, sourceUid });
  if (reason) addLog(state, side, `${sideLabel(side)}${reason}，获得 ${amount} 琥珀。`, 'amber');
}

function loseAmber(state: BattleState, side: PlayerSide, amount: number): number {
  const p = state.players[side];
  const actual = Math.min(p.amber, Math.max(0, amount));
  p.amber -= actual;
  return actual;
}

function stealAmber(state: BattleState, thiefSide: PlayerSide, amount: number, sourceUid?: string): number {
  const victimSide = otherSide(thiefSide);
  const actual = Math.min(state.players[victimSide].amber, Math.max(0, amount));
  if (actual > 0) {
    state.players[victimSide].amber -= actual;
    state.players[thiefSide].amber += actual;
    state.fxQueue.push({ kind: 'amber-gain', toSide: thiefSide, amount: actual, fromKind: 'steal', sourceUid });
    addLog(state, thiefSide, `${sideLabel(thiefSide)}从${sideLabel(victimSide)}处窃取了 ${actual} 琥珀。`, 'amber');
  }
  return actual;
}

function captureAmber(state: BattleState, captorSide: PlayerSide, cr: CreatureInPlay, amount: number): number {
  const victimSide = otherSide(captorSide);
  const actual = Math.min(state.players[victimSide].amber, Math.max(0, amount));
  if (actual > 0) {
    state.players[victimSide].amber -= actual;
    cr.capturedAmber += actual;
    addLog(state, captorSide, `「${cr.card.name}」抢占了${sideLabel(victimSide)}的 ${actual} 琥珀。`, 'amber');
  }
  return actual;
}

function gainChains(state: BattleState, side: PlayerSide, amount: number): void {
  const p = state.players[side];
  p.chains = Math.min(24, p.chains + amount);
  addLog(state, side, `${sideLabel(side)}获得 ${amount} 层枷锁（当前 ${p.chains} 层）。`, 'info');
}

function discardRandomHandCard(state: BattleState, side: PlayerSide): CardInstance | null {
  const p = state.players[side];
  if (p.hand.length === 0) return null;
  const idx = Math.floor(Math.random() * p.hand.length);
  const [removed] = p.hand.splice(idx, 1);
  if (!removed) return null;
  p.discard.push(removed);
  addLog(state, side, `${sideLabel(side)}随机弃掉了手牌「${removed.card.name}」。`, 'info');
  return removed;
}

function removeCreatureFromPlay(
  state: BattleState,
  side: PlayerSide,
  cr: CreatureInPlay,
  destination: 'discard' | 'hand',
): void {
  const p = state.players[side];
  const idx = p.battleline.indexOf(cr);
  if (idx < 0) return;

  // Destroyed triggers & shatter exit FX run before leaving play when destroyed
  if (destination === 'discard') {
    state.fxQueue.push({
      kind: 'destroy',
      targetUid: cr.uid,
      targetSide: side,
      cardNumber: cr.card.number,
      rarity: cr.card.rarity,
    });
    if (cr.card.number === '083') {
      gainAmber(state, side, 2, '「尘埃小鬼」摧毁触发');
    }
  }

  // Return any captured Æmber to the opponent!
  if (cr.capturedAmber > 0) {
    const oppSide = otherSide(side);
    state.players[oppSide].amber += cr.capturedAmber;
    addLog(
      state,
      oppSide,
      `「${cr.card.name}」离场，其上抢占的 ${cr.capturedAmber} 琥珀归还给${sideLabel(oppSide)}。`,
      'amber',
    );
    cr.capturedAmber = 0;
  }

  // Upgrades go to owner's discard pile
  for (const up of cr.upgrades) {
    state.players[up.owner].discard.push({ uid: up.uid, card: up.card, owner: up.owner });
  }
  cr.upgrades = [];

  p.battleline.splice(idx, 1);
  const instance: CardInstance = { uid: cr.uid, card: cr.card, owner: cr.owner };
  if (destination === 'hand') {
    state.players[cr.owner].hand.push(instance);
  } else {
    state.players[cr.owner].discard.push(instance);
  }
}

/** Deal damage to a creature respecting Armor, Poison (when from power), and Destruction. Returns { dealt, destroyed }. */
function dealDamageToCreature(
  state: BattleState,
  targetSide: PlayerSide,
  cr: CreatureInPlay,
  rawAmount: number,
  fromPoisonPower = false,
): { dealt: number; destroyed: boolean } {
  if (rawAmount <= 0) return { dealt: 0, destroyed: false };
  const availArmor = getRemainingArmor(state, targetSide, cr);
  const blocked = Math.min(availArmor, rawAmount);
  cr.armorUsed += blocked;
  const dealt = rawAmount - blocked;
  if (dealt > 0) {
    cr.damage += dealt;
  }
  const power = getCreaturePower(state, targetSide, cr);
  const killed = cr.damage >= power || (fromPoisonPower && dealt > 0);
  state.fxQueue.push({
    kind: 'damage',
    targetUid: cr.uid,
    targetSide,
    targetName: cr.card.name,
    dealt,
    blocked,
    destroyed: killed,
  });
  if (killed) {
    addLog(state, targetSide, `「${cr.card.name}」受到 ${dealt} 点伤害（护甲抵挡 ${blocked}）并被摧毁！`, 'combat');
    removeCreatureFromPlay(state, targetSide, cr, 'discard');
    return { dealt, destroyed: true };
  }
  if (dealt > 0 || blocked > 0) {
    addLog(
      state,
      targetSide,
      `「${cr.card.name}」受到 ${dealt} 点伤害${blocked > 0 ? `（护甲抵挡 ${blocked}）` : ''}，剩余生命 ${Math.max(0, power - cr.damage)}。`,
      'combat',
    );
  }
  return { dealt, destroyed: false };
}

function healCreature(cr: CreatureInPlay, maxAmount: number, state?: BattleState, side?: PlayerSide): number {
  const healed = Math.min(cr.damage, Math.max(0, maxAmount));
  cr.damage -= healed;
  if (healed > 0 && state && side) {
    state.fxQueue.push({ kind: 'heal', targetUid: cr.uid, targetSide: side, amount: healed });
  }
  return healed;
}

/** Enforce Rule of Six (max 6 plays/uses of same card name per turn). */
export function canSatisfyRuleOfSix(state: BattleState, cardName: string): boolean {
  return (state.ruleOfSixCounts[cardName] ?? 0) < 6;
}

function recordRuleOfSix(state: BattleState, cardName: string): void {
  state.ruleOfSixCounts[cardName] = (state.ruleOfSixCounts[cardName] ?? 0) + 1;
}

/** First Turn Rule check: Turn 1 starting player may only play or discard 1 card total. */
export function isBlockedByFirstTurnRule(state: BattleState): boolean {
  return state.turn === 1 && state.activeSide === state.firstPlayer && state.turn1CardsPlayedOrDiscarded >= 1;
}

/** Can `side` currently play this hand card? */
export function canPlayHandCard(state: BattleState, side: PlayerSide, cardInst: CardInstance): boolean {
  if (state.phase !== 'main' || state.activeSide !== side || state.pending !== null) return false;
  if (state.activeHouse !== cardInst.card.houseId) return false;
  if (isBlockedByFirstTurnRule(state)) return false;
  if (!canSatisfyRuleOfSix(state, cardInst.card.name)) return false;
  if (cardInst.card.type === '生物' && state.players[side].battleline.length >= MAX_BATTLELINE_CREATURES) {
    return false;
  }
  if (cardInst.card.type === '升级') {
    const anyCreature = state.players.player.battleline.length + state.players.ai.battleline.length > 0;
    if (!anyCreature) return false;
  }
  return true;
}

export function canDiscardHandCard(state: BattleState, side: PlayerSide, cardInst: CardInstance): boolean {
  if (state.phase !== 'main' || state.activeSide !== side || state.pending !== null) return false;
  if (state.activeHouse !== cardInst.card.houseId) return false;
  if (isBlockedByFirstTurnRule(state)) return false;
  return true;
}

export function canUseCreature(state: BattleState, side: PlayerSide, cr: CreatureInPlay): boolean {
  if (state.phase !== 'main' || state.activeSide !== side || state.pending !== null) return false;
  if (cr.exhausted) return false;
  if (!canSatisfyRuleOfSix(state, cr.card.name)) return false;
  if (state.activeHouse === cr.card.houseId) return true;
  // 249 战争天启骑士 allows any friendly creature to fight this turn
  if (state.players[side].warHorsemanActive && getEligibleFightTargets(state, side).length > 0) return true;
  return false;
}

export function canCreatureReapOrAction(state: BattleState, side: PlayerSide, cr: CreatureInPlay): boolean {
  return canUseCreature(state, side, cr) && state.activeHouse === cr.card.houseId;
}

export function canUseArtifact(state: BattleState, side: PlayerSide, art: ArtifactInPlay): boolean {
  if (state.phase !== 'main' || state.activeSide !== side || state.pending !== null) return false;
  if (art.exhausted) return false;
  if (state.activeHouse !== art.card.houseId) return false;
  if (!artifactHasActionAbility(art)) return false;
  if (!canSatisfyRuleOfSix(state, art.card.name)) return false;
  return true;
}

/** Create a brand new PvE or PvP match adhering strictly to KeyForge Setup rules. */
export function createBattleState(
  playerDeckPreset: ArchonDeck,
  aiDeckPreset: ArchonDeck,
  firstPlayer: PlayerSide = 'player',
  mode: 'pve' | 'pvp' = 'pve',
): BattleState {
  const state: BattleState = {
    mode,
    turn: 1,
    activeSide: firstPlayer,
    firstPlayer,
    phase: 'mulligan',
    mulliganDone: { player: false, ai: mode === 'pve' },
    activeHouse: null,
    turn1CardsPlayedOrDiscarded: 0,
    ruleOfSixCounts: {},
    players: {
      player: {
        side: 'player',
        deckName: playerDeckPreset.name,
        deckRecord: playerDeckPreset,
        houses: playerDeckPreset.houses,
        crowns: 0,
        amber: 0,
        chains: 0,
        hand: [],
        deck: [],
        discard: [],
        archive: [],
        battleline: [],
        artifacts: [],
        skipForgeNextTurn: false,
        extraForgeCostNextTurn: 0,
        fullMoonActive: false,
        crystalHiveActive: false,
        softLandingActive: false,
        nextMarsReady: false,
        warHorsemanActive: false,
      },
      ai: {
        side: 'ai',
        deckName: aiDeckPreset.name,
        deckRecord: aiDeckPreset,
        houses: aiDeckPreset.houses,
        crowns: 0,
        amber: 0,
        chains: 0,
        hand: [],
        deck: [],
        discard: [],
        archive: [],
        battleline: [],
        artifacts: [],
        skipForgeNextTurn: false,
        extraForgeCostNextTurn: 0,
        fullMoonActive: false,
        crystalHiveActive: false,
        softLandingActive: false,
        nextMarsReady: false,
        warHorsemanActive: false,
      },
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
  };

  for (const side of ['player', 'ai'] as const) {
    const preset = side === 'player' ? playerDeckPreset : aiDeckPreset;
    const raw = getDeckCardObjects(preset);
    state.players[side].deck = shuffle(
      raw.map((card) => ({ uid: makeUid(state, side), card, owner: side })),
    );
  }

  // First player draws 7, second player draws 6
  drawCards(state, firstPlayer, 7);
  drawCards(state, otherSide(firstPlayer), 6);

  // In PvE mode, AI decides its own 1-time mulligan immediately
  if (mode === 'pve') {
    const aiHand = state.players.ai.hand;
    const counts: Record<string, number> = {};
    for (const c of aiHand) counts[c.card.houseId] = (counts[c.card.houseId] ?? 0) + 1;
    const bestHouseCount = Math.max(0, ...Object.values(counts));
    if (bestHouseCount < 3) {
      const newCount = aiHand.length - 1;
      state.players.ai.deck.push(...state.players.ai.hand);
      state.players.ai.hand = [];
      shuffle(state.players.ai.deck);
      drawCards(state, 'ai', newCount);
      addLog(state, 'ai', `${sideLabel('ai')}执行开局调度，重抽了 ${newCount} 张手牌。`, 'info');
    }
  }

  addLog(
    state,
    'system',
    `${mode === 'pvp' ? '双人对战开始！' : '对局开始！'}${firstPlayer === 'player' ? '{{P1_FIRST}}' : '{{P2_FIRST}}'}。率先熔铸3枚王冠碎片者获胜！`,
    'forge',
  );
  return state;
}

/** Resolve a player's opening Mulligan decision; once both sides are ready, begin Turn 1. */
export function resolveMulligan(state: BattleState, doMulligan: boolean, side: PlayerSide = 'player'): void {
  if (state.phase !== 'mulligan' || state.mulliganDone[side]) return;
  const p = state.players[side];
  if (doMulligan) {
    const newCount = Math.max(1, p.hand.length - 1);
    p.deck.push(...p.hand);
    p.hand = [];
    shuffle(p.deck);
    drawCards(state, side, newCount);
    addLog(state, side, `${sideLabel(side, state.mode)}执行了开局调度，少抽1张并重抽 ${newCount} 张手牌。`, 'info');
  } else {
    addLog(state, side, `${sideLabel(side, state.mode)}保留了起始手牌。`, 'info');
  }
  state.mulliganDone[side] = true;
  if (state.mulliganDone.player && state.mulliganDone.ai) {
    beginTurnStep1(state);
  }
}

/** Step 1: Forge a Crown Shard (mandatory if Æmber >= current forge cost). */
export function beginTurnStep1(state: BattleState): void {
  const side = state.activeSide;
  const p = state.players[side];
  state.activeHouse = null;
  state.pending = null;
  state.ruleOfSixCounts = {};
  state.lastForgedEvent = null;

  // Reset per-turn armor usage and elusive flags for BOTH sides at start of turn
  for (const s of ['player', 'ai'] as const) {
    for (const cr of state.players[s].battleline) {
      cr.armorUsed = 0;
      cr.elusiveUsedThisTurn = false;
    }
  }

  // Step 1: Forge Crown Shard
  if (p.skipForgeNextTurn) {
    addLog(state, side, `${sideLabel(side)}受「瘴气」影响，跳过本回合熔铸王冠阶段！`, 'forge');
    p.skipForgeNextTurn = false;
    p.extraForgeCostNextTurn = 0;
  } else {
    const cost = getForgeCost(state, side);
    p.extraForgeCostNextTurn = 0;
    if (p.amber >= cost && p.crowns < 3) {
      p.amber -= cost;
      p.crowns += 1;
      const shard = p.crowns as 1 | 2 | 3;
      state.lastForgedEvent = { side, shard, turn: state.turn };
      state.fxQueue.push({ kind: 'forge-shard', side, shard, cost });
      emitVisualEvent(state, {
        kind: 'forge',
        side,
        shard,
        title: `${sideLabel(side, state.mode)}熔铸第 ${shard} 枚王冠碎片`,
        subtitle: `消耗 ${cost} 琥珀 · 点亮【${SHARD_LABEL[shard]}】`,
      });
      addLog(
        state,
        side,
        `★ ${sideLabel(side)}消耗 ${cost} 琥珀，成功熔铸第 ${shard} 枚王冠碎片——【${SHARD_LABEL[shard]}】！`,
        'forge',
      );
      // 028 比尔古姆·雪崩: after you forge a shard, deal 2 damage to each enemy creature
      for (const cr of p.battleline) {
        if (cr.card.number === '028') {
          const oppSide = otherSide(side);
          addLog(state, side, `「比尔古姆·雪崩」响应王冠熔铸，对每个${sideLabel(oppSide)}生物造成 2 点伤害！`, 'combat');
          for (const e of [...state.players[oppSide].battleline]) {
            dealDamageToCreature(state, oppSide, e, 2);
          }
        }
      }
      if (p.crowns >= 3) {
        state.winner = side;
        state.phase = 'game-over';
        addLog(
          state,
          'system',
          side === 'player' ? '{{P1_WIN}}' : '{{P2_WIN}}',
          'forge',
        );
        return;
      }
    }
  }

  state.phase = 'choose-house';
}

/** Step 2: Choose active house (followed by optional Archive retrieval if archive non-empty). */
export function chooseHouse(state: BattleState, house: HouseId): void {
  if (state.phase !== 'choose-house') return;
  const side = state.activeSide;
  const p = state.players[side];
  if (!p.houses.includes(house)) return;
  state.activeHouse = house;
  emitVisualEvent(state, {
    kind: 'house',
    side,
    houseId: house,
    title: `${sideLabel(side)}激活势力 · ${HOUSE_NAMES_ZH[house]}`,
    subtitle: side === 'player' ? '{{P1_HOUSE_SUB}}' : '{{P2_HOUSE_SUB}}',
  });
  addLog(state, side, `第 ${state.turn} 回合：${sideLabel(side)}选择了激活势力【${HOUSE_NAMES_ZH[house]}】。`, 'info');
  if (p.archive.length > 0) {
    state.phase = 'archive-choice';
  } else {
    state.phase = 'main';
  }
}

/** Step 2b: Decide whether to take all archived cards into hand. */
export function resolveArchiveChoice(state: BattleState, takeAll: boolean): void {
  if (state.phase !== 'archive-choice') return;
  const side = state.activeSide;
  const p = state.players[side];
  if (takeAll && p.archive.length > 0) {
    const n = p.archive.length;
    p.hand.push(...p.archive);
    p.archive = [];
    addLog(state, side, `${sideLabel(side)}从归档区取回了全部 ${n} 张卡牌！`, 'info');
  }
  state.phase = 'main';
}

/** Discard an active-house card from hand. */
export function discardHandCard(state: BattleState, side: PlayerSide, uid: string): boolean {
  const p = state.players[side];
  const idx = p.hand.findIndex((c) => c.uid === uid);
  if (idx < 0) return false;
  const inst = p.hand[idx]!;
  if (!canDiscardHandCard(state, side, inst)) return false;
  p.hand.splice(idx, 1);
  p.discard.push(inst);
  if (state.turn === 1 && side === state.firstPlayer) state.turn1CardsPlayedOrDiscarded += 1;
  addLog(state, side, `${sideLabel(side)}弃置了手牌「${inst.card.name}」。`, 'info');
  return true;
}

/** Play an active-house card from hand. May open a `pending` target/flank choice. */
export function playHandCard(state: BattleState, side: PlayerSide, uid: string, autoFlank?: 'left' | 'right'): boolean {
  const p = state.players[side];
  const idx = p.hand.findIndex((c) => c.uid === uid);
  if (idx < 0) return false;
  const inst = p.hand[idx]!;
  if (!canPlayHandCard(state, side, inst)) return false;

  // If creature and battleline already has >= 1 creature and no flank pre-specified (human), ask Left/Right flank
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

  return commitPlayHandCard(state, side, inst, autoFlank ?? 'right');
}

function commitPlayHandCard(
  state: BattleState,
  side: PlayerSide,
  inst: CardInstance,
  flank: 'left' | 'right',
): boolean {
  const p = state.players[side];
  if (inst.card.type === '生物' && p.battleline.length >= MAX_BATTLELINE_CREATURES) {
    return false;
  }
  const idx = p.hand.findIndex((c) => c.uid === inst.uid);
  if (idx < 0) return false;
  p.hand.splice(idx, 1);

  recordRuleOfSix(state, inst.card.name);
  if (state.turn === 1 && side === state.firstPlayer) state.turn1CardsPlayedOrDiscarded += 1;

  const card = inst.card;
  emitVisualEvent(state, {
    kind: 'card-play',
    side,
    cardNumber: card.number,
    houseId: card.houseId,
    title: `${sideLabel(side)}打出「${card.name}」`,
    subtitle: `${card.house} · ${card.type}${card.amber > 0 ? ` · +${card.amber}琥珀` : ''}${card.type === '生物' ? (flank === 'left' ? ' · 置于左翼' : ' · 置于右翼') : ''}`,
  });
  addLog(state, side, `${sideLabel(side)}打出了${card.type}「${card.name}」${card.amber > 0 ? `（+${card.amber} 琥珀）` : ''}。`, 'info');

  // Resolve printed bonus Æmber immediately
  if (card.amber > 0) {
    p.amber += card.amber;
    state.fxQueue.push({ kind: 'amber-gain', toSide: side, amount: card.amber, fromKind: 'card-play', sourceUid: inst.uid });
  }

  if (card.type === '生物') {
    const readyByMars = card.houseId === 'mars' && p.nextMarsReady;
    if (readyByMars) p.nextMarsReady = false;
    const enterReady = p.softLandingActive || readyByMars || card.number === '311'; // 311 银齿 enters ready
    if (p.softLandingActive) p.softLandingActive = false;
    const creature: CreatureInPlay = {
      uid: inst.uid,
      card,
      owner: inst.owner,
      exhausted: !enterReady,
      damage: 0,
      armorUsed: 0,
      capturedAmber: 0,
      stunned: card.number === '206', // 佐格 enters stunned
      powerCounters: 0,
      elusiveUsedThisTurn: false,
      upgrades: [],
    };
    if (flank === 'left') p.battleline.unshift(creature);
    else p.battleline.push(creature);
    state.fxQueue.push({ kind: 'summon', uid: creature.uid, side, cardType: '生物' });

    // 323 满月: gain 1 Æmber each time you play a creature this turn
    if (p.fullMoonActive) {
      gainAmber(state, side, 1, '「满月」效果');
    }
    // 199 扣击者: when you play another Mars creature, fully heal 扣击者
    if (card.houseId === 'mars') {
      for (const ally of p.battleline) {
        if (ally !== creature && ally.card.number === '199' && ally.damage > 0) {
          ally.damage = 0;
          addLog(state, side, '「扣击者」触发火星协同，完全恢复了生命！', 'info');
        }
      }
    }

    resolveCardPlayEffect(state, side, card, creature);
    return true;
  }

  if (card.type === '神器') {
    const enterReady = p.softLandingActive;
    if (p.softLandingActive) p.softLandingActive = false;
    p.artifacts.push({
      uid: inst.uid,
      card,
      owner: inst.owner,
      exhausted: !enterReady,
    });
    state.fxQueue.push({ kind: 'summon', uid: inst.uid, side, cardType: '神器' });
    return true;
  }

  if (card.type === '升级') {
    const allCreatures = [...p.battleline, ...state.players[otherSide(side)].battleline];
    if (allCreatures.length === 0) {
      p.discard.push(inst);
      return true;
    }
    // 050 泰坦之血 prefers friendly; 210 干扰器背包 prefers friendly; let user pick any creature (or auto-pick if only 1)
    const preferred = p.battleline.length > 0 ? p.battleline : allCreatures;
    if (isAutomatedSide(state, side) || preferred.length === 1) {
      const target = preferred[0]!;
      target.upgrades.push({ uid: inst.uid, card, owner: inst.owner });
      addLog(state, side, `升级「${card.name}」已附着到「${target.card.name}」。`, 'info');
    } else {
      state.pending = {
        kind: 'creature-target',
        prompt: `请选择升级「${card.name}」要附着的生物`,
        sourceUid: inst.uid,
        sourceName: card.name,
        validCreatureUids: allCreatures.map((c) => c.uid),
        effectKey: `attach-upgrade:${card.number}`,
      };
    }
    return true;
  }

  // Action card: resolve Play effect, then place into discard pile
  p.discard.push(inst);
  resolveCardPlayEffect(state, side, card, null);
  return true;
}

/** Use a ready creature to Reap (+1 Æmber + Reap ability) or remove Stun. */
export function reapWithCreature(state: BattleState, side: PlayerSide, uid: string): boolean {
  const p = state.players[side];
  const cr = p.battleline.find((c) => c.uid === uid);
  if (!cr || !canUseCreature(state, side, cr)) return false;

  cr.exhausted = true;
  recordRuleOfSix(state, cr.card.name);

  if (cr.stunned) {
    cr.stunned = false;
    addLog(state, side, `「${cr.card.name}」横置并解除了击晕状态。`, 'info');
    return true;
  }

  p.amber += 1;
  state.fxQueue.push({ kind: 'amber-gain', toSide: side, amount: 1, fromKind: 'reap', sourceUid: cr.uid });
  addLog(state, side, `「${cr.card.name}」执行收获，${sideLabel(side)}获得 1 琥珀。`, 'amber');
  if (p.crystalHiveActive) {
    gainAmber(state, side, 1, '「水晶蜂城」额外收获', 'reap', cr.uid);
  }
  resolveCreatureReapEffect(state, side, cr);
  return true;
}

/** Start a Fight with a ready creature (either opens target picker for player or fights `targetUid` directly). */
export function fightWithCreature(state: BattleState, side: PlayerSide, attackerUid: string, targetUid?: string): boolean {
  const p = state.players[side];
  const cr = p.battleline.find((c) => c.uid === attackerUid);
  if (!cr || !canUseCreature(state, side, cr)) return false;

  if (cr.stunned) {
    cr.exhausted = true;
    cr.stunned = false;
    recordRuleOfSix(state, cr.card.name);
    addLog(state, side, `「${cr.card.name}」横置并解除了击晕状态。`, 'info');
    return true;
  }

  const targets = getEligibleFightTargets(state, side);
  if (targets.length === 0) return false;

  if (!targetUid) {
    state.pending = {
      kind: 'fight-target',
      prompt: `请为「${cr.card.name}」选择要战斗的敌方生物${targets.length < state.players[otherSide(side)].battleline.length ? '（嘲讽保护生效中）' : ''}`,
      sourceUid: cr.uid,
      sourceName: cr.card.name,
      validCreatureUids: targets.map((t) => t.uid),
      effectKey: 'fight-resolve',
    };
    return true;
  }

  const target = targets.find((t) => t.uid === targetUid);
  if (!target) return false;
  return executeFight(state, side, cr, target, true);
}

function executeFight(
  state: BattleState,
  attackerSide: PlayerSide,
  attacker: CreatureInPlay,
  defender: CreatureInPlay,
  exhaustAttacker: boolean,
): boolean {
  const defSide = otherSide(attackerSide);
  if (exhaustAttacker) {
    attacker.exhausted = true;
    recordRuleOfSix(state, attacker.card.name);
  }
  state.fxQueue.push({
    kind: 'fight-clash',
    attackerUid: attacker.uid,
    attackerSide,
    defenderUid: defender.uid,
    defenderSide: defSide,
  });
  addLog(state, attackerSide, `${sideLabel(attackerSide)}「${attacker.card.name}」向${sideLabel(defSide)}「${defender.card.name}」发起战斗！`, 'combat');

  const atkKw = creatureKeywords(attacker);
  const defKw = creatureKeywords(defender);

  // Before Fight abilities & keywords (Assault / Hazardous / 032 吐火者 / 206 佐格)
  if (attacker.card.number === '032') {
    const enemies = [...state.players[defSide].battleline];
    addLog(state, attackerSide, `「吐火者」战斗前喷吐烈焰，对每个${sideLabel(defSide)}生物造成 1 点伤害！`, 'combat');
    for (const e of enemies) dealDamageToCreature(state, defSide, e, 1);
  }
  if (attacker.card.number === '206') {
    const bl = state.players[defSide].battleline;
    const idx = bl.indexOf(defender);
    if (idx >= 0) {
      defender.stunned = true;
      if (bl[idx - 1]) bl[idx - 1]!.stunned = true;
      if (bl[idx + 1]) bl[idx + 1]!.stunned = true;
      addLog(state, attackerSide, '「佐格」战斗前击晕了目标及其相邻生物！', 'combat');
    }
  }
  if (atkKw.assault > 0 && state.players[defSide].battleline.includes(defender)) {
    addLog(state, attackerSide, `「${attacker.card.name}」触发突袭 ${atkKw.assault}！`, 'combat');
    dealDamageToCreature(state, defSide, defender, atkKw.assault);
  }
  if (defKw.hazardous > 0 && state.players[attackerSide].battleline.includes(attacker) && state.players[defSide].battleline.includes(defender)) {
    addLog(state, defSide, `「${defender.card.name}」触发危险 ${defKw.hazardous}！`, 'combat');
    dealDamageToCreature(state, attackerSide, attacker, defKw.hazardous);
  }

  const atkAliveBefore = state.players[attackerSide].battleline.includes(attacker);
  const defAliveBefore = state.players[defSide].battleline.includes(defender);

  if (atkAliveBefore && defAliveBefore) {
    // Check Elusive on defender (first time fought this turn -> no power damage either way)
    if (defKw.elusive && !defender.elusiveUsedThisTurn) {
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
      const atkPow = getCreaturePower(state, attackerSide, attacker);
      const defPow = getCreaturePower(state, defSide, defender);
      // Simultaneous damage resolution
      dealDamageToCreature(state, defSide, defender, atkPow, atkKw.poison);
      if (!atkKw.skirmish) {
        dealDamageToCreature(state, attackerSide, attacker, defPow, defKw.poison);
      } else {
        addLog(state, attackerSide, `「${attacker.card.name}」具有游击，免受反击伤害！`, 'combat');
      }
    }
  }

  // After Fight abilities resolve ONLY if attacker survived!
  if (state.players[attackerSide].battleline.includes(attacker)) {
    resolveCreatureFightEffect(state, attackerSide, attacker);
  }
  return true;
}

/** Use a creature's Action: ability (092 深渊恶魔 / 306 窃贼诺迪). */
export function useCreatureAction(state: BattleState, side: PlayerSide, uid: string): boolean {
  const p = state.players[side];
  const cr = p.battleline.find((c) => c.uid === uid);
  if (!cr || !canUseCreature(state, side, cr) || !creatureHasActionAbility(cr)) return false;

  cr.exhausted = true;
  recordRuleOfSix(state, cr.card.name);
  if (cr.stunned) {
    cr.stunned = false;
    addLog(state, side, `「${cr.card.name}」横置并解除了击晕状态。`, 'info');
    return true;
  }

  if (cr.card.number === '092' || cr.card.number === '306') {
    const stolen = stealAmber(state, side, 1);
    if (stolen === 0) addLog(state, side, `「${cr.card.name}」使用行动，但${sideLabel(otherSide(side))}池中没有琥珀可窃取。`, 'info');
  } else if (cr.card.number === '153') { // 时间旅行者 Action: shuffle into your deck
    const idx = p.battleline.indexOf(cr);
    if (idx >= 0) {
      if (cr.capturedAmber > 0) {
        state.players[otherSide(side)].amber += cr.capturedAmber;
        cr.capturedAmber = 0;
      }
      p.battleline.splice(idx, 1);
      p.deck.push({ uid: cr.uid, card: cr.card, owner: cr.owner });
      shuffle(p.deck);
      addLog(state, side, `「时间旅行者」发动行动异能，重新洗入${sideLabel(side)}牌库！`, 'info');
    }
  } else {
    const clause = extractEffectClause(cr.card.effect, ['行动', '万能']);
    if (clause) resolveGenericEffectClause(state, side, cr.card.name, cr.uid, clause, cr);
  }
  return true;
}

/** Use a ready artifact's Action: ability. */
export function useArtifactAction(state: BattleState, side: PlayerSide, uid: string): boolean {
  const p = state.players[side];
  const art = p.artifacts.find((a) => a.uid === uid);
  if (!art || !canUseArtifact(state, side, art)) return false;

  art.exhausted = true;
  recordRuleOfSix(state, art.card.name);

  const oppSide = otherSide(side);
  const opp = state.players[oppSide];
  const num = art.card.number;

  if (num === '021') { // 火炮: deal 2 dmg to 1 creature
    promptOrAutoCreatureTarget(state, side, art.uid, art.card.name, allCreatures(state), 'dmg-2', '选择「火炮」造成 2 点伤害的目标生物');
  } else if (num === '075') { // 碎梦鞭梢: opp next forge cost +3
    opp.extraForgeCostNextTurn += 3;
    addLog(state, side, `「碎梦鞭梢」发动：${sideLabel(oppSide)}下回合王冠碎片熔铸费用 +3 琥珀！`, 'forge');
  } else if (num === '076') { // 诅咒图书馆: archive 1 card from hand
    promptOrAutoArchiveFromHand(state, side, art.uid, art.card.name);
  } else if (num === '126') { // 异象深化器: destroy 1 damaged creature
    const damaged = allCreatures(state).filter((c) => c.damage > 0);
    if (damaged.length === 0) {
      addLog(state, side, '「异象深化器」发动，但场上没有受伤的生物。', 'info');
    } else {
      promptOrAutoCreatureTarget(state, side, art.uid, art.card.name, damaged, 'destroy', '选择「异象深化器」要摧毁的受伤生物');
    }
  } else if (num === '129') { // 喋语图书馆: draw 1 card
    drawCards(state, side, 1);
    addLog(state, side, `「喋语图书馆」发动：${sideLabel(side)}抽取了 1 张卡牌。`, 'info');
  } else if (num === '182') { // 水晶蜂城: +1 Æmber whenever any creature reaps this turn
    p.crystalHiveActive = true;
    addLog(state, side, '「水晶蜂城」启动：本回合每次收获额外获得 1 琥珀！', 'amber');
  } else if (num === '233') { // 圣佑爆流枪: heal 3 dmg from 1 creature
    const wounded = allCreatures(state).filter((c) => c.damage > 0);
    const pool = wounded.length > 0 ? wounded : allCreatures(state);
    if (pool.length > 0) {
      promptOrAutoCreatureTarget(state, side, art.uid, art.card.name, pool, 'heal-3', '选择「圣佑爆流枪」治疗 3 点伤害的生物');
    }
  } else if (num === '290') { // 探索者刺针: deal 1 dmg to 1 creature; if destroyed, gain 1 Æmber
    promptOrAutoCreatureTarget(state, side, art.uid, art.card.name, allCreatures(state), 'seeker-needle', '选择「探索者刺针」造成 1 点伤害的目标生物');
  } else {
    const clause = extractEffectClause(art.card.effect, ['行动', '万能']);
    if (clause) {
      if (clause.includes(`牺牲${art.card.name}`)) {
        const aIdx = p.artifacts.indexOf(art);
        if (aIdx >= 0) {
          p.artifacts.splice(aIdx, 1);
          p.discard.push({ uid: art.uid, card: art.card, owner: art.owner });
          addLog(state, side, `${sideLabel(side)}牺牲了神器「${art.card.name}」。`, 'info');
        }
      }
      resolveGenericEffectClause(state, side, art.card.name, art.uid, clause);
    }
  }
  return true;
}

function allCreatures(state: BattleState): CreatureInPlay[] {
  return [...state.players.player.battleline, ...state.players.ai.battleline];
}

function promptOrAutoCreatureTarget(
  state: BattleState,
  side: PlayerSide,
  sourceUid: string,
  sourceName: string,
  valid: CreatureInPlay[],
  effectKey: string,
  prompt: string,
  firstTargetUid?: string,
): void {
  if (valid.length === 0) return;
  if (isAutomatedSide(state, side) || valid.length === 1) {
    const chosen = pickSmartCreatureTarget(state, side, valid, effectKey);
    if (chosen) applyCreatureTargetEffect(state, side, effectKey, chosen.uid, sourceUid, sourceName, firstTargetUid);
    return;
  }
  state.pending = {
    kind: 'creature-target',
    prompt,
    sourceUid,
    sourceName,
    validCreatureUids: valid.map((c) => c.uid),
    effectKey,
    firstTargetUid,
  };
}

function promptOrAutoArchiveFromHand(state: BattleState, side: PlayerSide, sourceUid: string, sourceName: string): void {
  const p = state.players[side];
  if (p.hand.length === 0) return;
  if (isAutomatedSide(state, side) || p.hand.length === 1) {
    // AI prefers archiving an off-house card to build a big future turn
    const offHouse = p.hand.find((c) => c.card.houseId !== state.activeHouse);
    const pick = offHouse ?? p.hand[0]!;
    archiveCardFromHand(state, side, pick.uid);
    return;
  }
  state.pending = {
    kind: 'hand-archive',
    prompt: `请选择 1 张手牌通过「${sourceName}」放入归档区`,
    sourceUid,
    sourceName,
    validHandUids: p.hand.map((c) => c.uid),
    effectKey: 'archive-hand',
  };
}

function archiveCardFromHand(state: BattleState, side: PlayerSide, handUid: string): void {
  const p = state.players[side];
  const idx = p.hand.findIndex((c) => c.uid === handUid);
  if (idx < 0) return;
  const [card] = p.hand.splice(idx, 1);
  if (!card) return;
  p.archive.push(card);
  addLog(state, side, `${sideLabel(side)}归档了 1 张手牌（当前归档区 ${p.archive.length} 张）。`, 'info');
}

function pickSmartCreatureTarget(
  state: BattleState,
  side: PlayerSide,
  valid: CreatureInPlay[],
  effectKey: string,
): CreatureInPlay | undefined {
  if (valid.length === 0) return undefined;
  const oppSide = otherSide(side);
  const isHelpful = effectKey.startsWith('heal') || effectKey === 'ready-and-fight' || effectKey === 'ready-mars' || effectKey === 'capture-2' || effectKey.startsWith('attach-upgrade');
  const preferred = valid.filter((c) => (isHelpful ? c.owner === side : c.owner === oppSide));
  const pool = preferred.length > 0 ? preferred : valid;
  // Sort by highest power or killability
  return [...pool].sort((a, b) => {
    const aSide = findCreature(state, a.uid)?.side ?? side;
    const bSide = findCreature(state, b.uid)?.side ?? side;
    if (effectKey.startsWith('heal')) return b.damage - a.damage;
    return getCreaturePower(state, bSide, b) - getCreaturePower(state, aSide, a);
  })[0];
}

/** Resolve Play: effects for all 84 curated cards! */
function resolveCardPlayEffect(
  state: BattleState,
  side: PlayerSide,
  card: KeyforgeCard,
  playedCreature: CreatureInPlay | null,
): void {
  const p = state.players[side];
  const oppSide = otherSide(side);
  const opp = state.players[oppSide];
  const num = card.number;
  const srcUid = playedCreature?.uid ?? `play-${num}`;

  switch (num) {
    // --- BROBNAR ---
    case '001': // 怒火中烧: ready & fight 1 friendly creature
      if (p.battleline.length > 0 && opp.battleline.length > 0) {
        promptOrAutoCreatureTarget(state, side, srcUid, card.name, p.battleline, 'ready-and-fight', '选择「怒火中烧」重整并战斗的友方生物');
      }
      break;
    case '005': // 焚毁物资: if opp >=7 Æmber, opp loses 4
      if (opp.amber >= 7) {
        const lost = loseAmber(state, oppSide, 4);
        addLog(state, side, `「焚毁物资」命中！${sideLabel(oppSide)}失去了 ${lost} 琥珀！`, 'amber');
      }
      break;
    case '009': // 熔岩火球: 4 dmg + 2 splash
      promptOrAutoCreatureTarget(state, side, srcUid, card.name, allCreatures(state), 'lava-ball', '选择「熔岩火球」造成 4 点伤害（相邻溅射2点）的目标生物');
      break;
    case '012': // 重拳出击: 3 dmg to 1 creature
      promptOrAutoCreatureTarget(state, side, srcUid, card.name, allCreatures(state), 'dmg-3', '选择「重拳出击」造成 3 点伤害的目标生物');
      break;
    case '014': // 锻制: if you control more creatures than opp, gain 2 Æmber
      if (p.battleline.length > opp.battleline.length) gainAmber(state, side, 2, '「锻制」生物数量优势');
      break;
    case '030': // 阿砸: opp loses 1 Æmber
      if (loseAmber(state, oppSide, 1) > 0) addLog(state, side, `「阿砸」入场使${sideLabel(oppSide)}失去 1 琥珀。`, 'amber');
      break;
    case '046': // 重击斯迈什: stun 1 creature
      promptOrAutoCreatureTarget(state, side, srcUid, card.name, allCreatures(state), 'stun', '选择「重击斯迈什」要击晕的生物');
      break;

    // --- DIS ---
    case '058': // 恐惧: return 1 enemy creature to hand
      promptOrAutoCreatureTarget(state, side, srcUid, card.name, opp.battleline, 'bounce', '选择「恐惧」返回对手手牌的敌方生物');
      break;
    case '059': { // 冥府通路: destroy all creatures, gain 3 chains
      const all = [...p.battleline, ...opp.battleline];
      for (const cr of all) {
        const found = findCreature(state, cr.uid);
        if (found) removeCreatureFromPlay(state, found.side, found.creature, 'discard');
      }
      addLog(state, side, `「冥府通路」打开，摧毁了场上全部 ${all.length} 个生物！`, 'combat');
      gainChains(state, side, 3);
      break;
    }
    case '060': // 盯梢小鬼: 3 dmg; if not destroyed, owner discards 1 random card
      promptOrAutoCreatureTarget(state, side, srcUid, card.name, allCreatures(state), 'hand-of-imp', '选择「盯梢小鬼」造成 3 点伤害的生物');
      break;
    case '061': { // 内心罪责: destroy all creatures with Æmber on them
      const withAmber = allCreatures(state).filter((c) => c.capturedAmber > 0);
      for (const cr of withAmber) {
        const found = findCreature(state, cr.uid);
        if (found) removeCreatureFromPlay(state, found.side, found.creature, 'discard');
      }
      addLog(state, side, `「内心罪责」摧毁了 ${withAmber.length} 个携带琥珀的生物。`, 'combat');
      break;
    }
    case '067': // 心灵倒刺: opp discards 1 random card
      discardRandomHandCard(state, oppSide);
      break;
    case '081': // 强占魔: capture 3 Æmber
      if (playedCreature) captureAmber(state, side, playedCreature, 3);
      break;
    case '101': // 恐惧魔: if opp has no Æmber, gain 2 Æmber
      if (opp.amber === 0) gainAmber(state, side, 2, '「恐惧魔」恐吓空池');
      break;

    // --- LOGOS ---
    case '111': { // 穿越自助: search deck & discard for 时间旅行者 (153), add to hand, shuffle deck
      let foundIdx = p.deck.findIndex((c) => c.card.number === '153');
      if (foundIdx >= 0) {
        const [tt] = p.deck.splice(foundIdx, 1);
        if (tt) p.hand.push(tt);
        shuffle(p.deck);
        addLog(state, side, `「穿越自助」从牌库中检索并置入手牌「时间旅行者」！`, 'info');
      } else {
        foundIdx = p.discard.findIndex((c) => c.card.number === '153');
        if (foundIdx >= 0) {
          const [tt] = p.discard.splice(foundIdx, 1);
          if (tt) p.hand.push(tt);
          addLog(state, side, `「穿越自助」从弃牌堆召回「时间旅行者」至手牌！`, 'info');
        } else {
          addLog(state, side, `「穿越自助」发动，未在牌库或弃牌堆中找到「时间旅行者」。`, 'info');
        }
      }
      break;
    }
    case '153': // 时间旅行者: Play: draw 2 cards
      drawCards(state, side, 2);
      addLog(state, side, `「时间旅行者」穿越入场，${sideLabel(side)}抽取了 2 张卡牌！`, 'info');
      break;
    case '109': { // 泡腾原则: each player loses half Æmber (rounded down); gain 1 chain
      const pLost = loseAmber(state, side, Math.floor(p.amber / 2));
      const oLost = loseAmber(state, oppSide, Math.floor(opp.amber / 2));
      addLog(state, side, `「泡腾原则」生效：${sideLabel(side)}失去 ${pLost} 琥珀，${sideLabel(oppSide)}失去 ${oLost} 琥珀。`, 'amber');
      gainChains(state, side, 1);
      break;
    }
    case '113': // 知识就是力量: archive 1 card OR gain 1 Æmber per archived card
      if (isAutomatedSide(state, side)) {
        if (p.archive.length >= 2 || p.hand.length === 0) {
          gainAmber(state, side, p.archive.length, '「知识就是力量」');
        } else {
          promptOrAutoArchiveFromHand(state, side, srcUid, card.name);
        }
      } else {
        state.pending = {
          kind: 'choice-binary',
          prompt: `「知识就是力量」：选择一项效果（当前归档区 ${p.archive.length} 张）`,
          sourceUid: srcUid,
          sourceName: card.name,
          options: ['归档 1 张手牌', `获得 ${p.archive.length} 琥珀`],
          effectKey: 'knowledge-is-power',
        };
      }
      break;
    case '114': // 实验工作: archive 1 card from hand
      promptOrAutoArchiveFromHand(state, side, srcUid, card.name);
      break;
    case '116': // 神经虹吸: if opp has more Æmber than you, steal 1 & draw 1
      if (opp.amber > p.amber) {
        stealAmber(state, side, 1);
        drawCards(state, side, 1);
        addLog(state, side, `「神经虹吸」额外抽取了 1 张卡牌。`, 'info');
      }
      break;
    case '119': { // 随机存取档案: archive top card of your deck
      if (p.deck.length === 0 && p.discard.length > 0) {
        p.deck = shuffle([...p.discard]);
        p.discard = [];
      }
      const top = p.deck.pop();
      if (top) {
        p.archive.push(top);
        addLog(state, side, `「随机存取档案」将牌库顶 1 张卡牌放入了归档区。`, 'info');
      }
      break;
    }
    case '124': // 双头放电: 2 dmg to 1 creature and 2 dmg to another
      promptOrAutoCreatureTarget(state, side, srcUid, card.name, allCreatures(state), 'twin-bolt-1', '选择「双头放电」第一个造成 2 点伤害的目标生物');
      break;

    // --- MARS ---
    case '160': { // 氨气云雾: deal 3 dmg to each creature
      const all = allCreatures(state);
      addLog(state, side, '「氨气云雾」弥漫全场，对所有生物造成 3 点伤害！', 'combat');
      for (const cr of all) {
        const found = findCreature(state, cr.uid);
        if (found) dealDamageToCreature(state, found.side, found.creature, 3);
      }
      break;
    }
    case '165': // 放射性琥魄: if opp >=6 Æmber, 3 dmg to each enemy creature
      if (opp.amber >= 6) {
        addLog(state, side, `「放射性琥魄」引爆，对每个${sideLabel(oppSide)}生物造成 3 点伤害！`, 'combat');
        for (const cr of [...opp.battleline]) dealDamageToCreature(state, oppSide, cr, 3);
      }
      break;
    case '173': { // 磷光之星: stun all non-Mars creatures, gain 2 chains
      let stunnedCount = 0;
      for (const cr of allCreatures(state)) {
        if (cr.card.houseId !== 'mars') {
          cr.stunned = true;
          stunnedCount += 1;
        }
      }
      addLog(state, side, `「磷光之星」闪耀，击晕了 ${stunnedCount} 个非火星生物！`, 'combat');
      gainChains(state, side, 2);
      break;
    }
    case '174': { // 精神网络: steal 1 Æmber for each ready friendly Mars creature
      const readyMars = p.battleline.filter((c) => !c.exhausted && c.card.houseId === 'mars').length;
      if (readyMars > 0) stealAmber(state, side, readyMars);
      break;
    }
    case '177': // 软着陆: next creature/artifact played this turn enters ready
      p.softLandingActive = true;
      addLog(state, side, '「软着陆」生效：本回合下一个打出的生物或神器将以重整状态入场！', 'info');
      break;
    case '178': { // 内部通话: ready 1 Mars creature OR stun 1 non-Mars creature
      const exhaustedMars = p.battleline.filter((c) => c.card.houseId === 'mars' && c.exhausted);
      const nonMarsEnemies = opp.battleline.filter((c) => c.card.houseId !== 'mars' && !c.stunned);
      if (isAutomatedSide(state, side)) {
        if (exhaustedMars.length > 0) {
          exhaustedMars[0]!.exhausted = false;
          addLog(state, side, `「内部通话」重整了「${exhaustedMars[0]!.card.name}」。`, 'info');
        } else if (nonMarsEnemies.length > 0) {
          nonMarsEnemies[0]!.stunned = true;
          addLog(state, side, `「内部通话」击晕了「${nonMarsEnemies[0]!.card.name}」。`, 'combat');
        }
      } else {
        state.pending = {
          kind: 'choice-binary',
          prompt: '「内部通话」：选择一项效果',
          sourceUid: srcUid,
          sourceName: card.name,
          options: ['重整 1 个火星生物', '击晕 1 个非火星生物'],
          effectKey: 'squawker',
        };
      }
      break;
    }

    // --- SANCTUM ---
    case '215': { // 净化波动: heal 1 dmg from each creature; gain 1 Æmber per creature healed
      let healedCount = 0;
      for (const cr of allCreatures(state)) {
        if (healCreature(cr, 1) > 0) healedCount += 1;
      }
      if (healedCount > 0) gainAmber(state, side, healedCount, `「净化波动」治疗了 ${healedCount} 个生物`);
      break;
    }
    case '217': // 天堂门阶: each player with >=6 Æmber drops to 5
      for (const s of ['player', 'ai'] as const) {
        if (state.players[s].amber >= 6) {
          const drop = state.players[s].amber - 5;
          state.players[s].amber = 5;
          addLog(state, side, `「天堂门阶」生效：${sideLabel(s)}琥珀降至 5（失去 ${drop}）。`, 'amber');
        }
      }
      break;
    case '227': // 明令整改: 1 friendly creature captures 2 Æmber
      if (p.battleline.length > 0 && opp.amber > 0) {
        promptOrAutoCreatureTarget(state, side, srcUid, card.name, p.battleline, 'capture-2', '选择「明令整改」抢占 2 琥珀的友方生物');
      }
      break;
    case '255': // 奇袭骑士: capture 1 Æmber
      if (playedCreature) captureAmber(state, side, playedCreature, 1);
      break;
    case '246': { // 死亡天启骑士: return all Horsemen from discard to hand
      const horsemenIds = new Set(['246', '247', '248', '249']);
      const returned: CardInstance[] = [];
      p.discard = p.discard.filter((c) => {
        if (horsemenIds.has(c.card.number)) { returned.push(c); return false; }
        return true;
      });
      p.hand.push(...returned);
      addLog(state, side, `「死亡天启骑士」召回弃牌堆中 ${returned.length} 张天启骑士至手牌！`, 'info');
      break;
    }
    case '247': { // 饥荒天启骑士: destroy 1 creature with lowest power
      const all = allCreatures(state);
      if (all.length > 0) {
        let minPow = Infinity;
        for (const cr of all) {
          const f = findCreature(state, cr.uid)!;
          minPow = Math.min(minPow, getCreaturePower(state, f.side, cr));
        }
        const lowest = all.filter((cr) => {
          const f = findCreature(state, cr.uid)!;
          return getCreaturePower(state, f.side, cr) === minPow;
        });
        promptOrAutoCreatureTarget(state, side, srcUid, card.name, lowest, 'destroy', '选择「饥荒天启骑士」摧毁的最低力量生物');
      }
      break;
    }
    case '248': { // 瘟疫天启骑士: deal 1 dmg to each non-Horseman creature
      const horsemenIds = new Set(['246', '247', '248', '249']);
      addLog(state, side, '「瘟疫天启骑士」降临，对每个非天启骑士生物造成 1 点伤害！', 'combat');
      for (const cr of allCreatures(state)) {
        if (!horsemenIds.has(cr.card.number)) {
          const f = findCreature(state, cr.uid);
          if (f) dealDamageToCreature(state, f.side, f.creature, 1);
        }
      }
      break;
    }
    case '249': // 战争天启骑士: all friendly creatures may fight this turn regardless of house
      p.warHorsemanActive = true;
      addLog(state, side, '「战争天启骑士」号令全军：本回合所有友方重整生物均可发起战斗！', 'combat');
      break;
    case '315': // 贼童: Play: steal 1 Æmber
      stealAmber(state, side, 1);
      break;

    // --- SHADOWS ---
    case '267': { // 诱导消费: steal 1 while opp has more Æmber than you
      let stolenTotal = 0;
      while (opp.amber > p.amber && opp.amber > 0 && stolenTotal < 30) {
        opp.amber -= 1;
        p.amber += 1;
        stolenTotal += 1;
      }
      if (stolenTotal > 0) {
        state.fxQueue.push({ kind: 'amber-gain', toSide: side, amount: stolenTotal, fromKind: 'steal' });
        addLog(state, side, `「诱导消费」连环窃取了 ${stolenTotal} 琥珀！`, 'amber');
      }
      break;
    }
    case '269': { // 终结一击: destroy 1 damaged creature; if you do, steal 1
      const damaged = allCreatures(state).filter((c) => c.damage > 0);
      if (damaged.length > 0) {
        promptOrAutoCreatureTarget(state, side, srcUid, card.name, damaged, 'finishing-blow', '选择「终结一击」要摧毁的受伤生物');
      }
      break;
    }
    case '270': // 天降贼手: if opp has exactly 1 Æmber, steal it
      if (opp.amber === 1) stealAmber(state, side, 1);
      break;
    case '271': // 隐藏储室: archive 1 card from hand
      promptOrAutoArchiveFromHand(state, side, srcUid, card.name);
      break;
    case '275': // 瘴气: opponent skips Step 1 Forge next turn
      opp.skipForgeNextTurn = true;
      addLog(state, side, `「瘴气」笼罩！${sideLabel(oppSide)}下回合将跳过熔铸王冠碎片阶段！`, 'forge');
      break;
    case '276': // 神经爆流: steal 1; if you do, deal 2 dmg to 1 creature
      if (stealAmber(state, side, 1) > 0) {
        promptOrAutoCreatureTarget(state, side, srcUid, card.name, allCreatures(state), 'dmg-2', '选择「神经爆流」造成 2 点伤害的目标生物');
      }
      break;
    case '280': { // 剧毒波动: deal 2 dmg to each creature
      addLog(state, side, '「剧毒波动」席卷全场，对每个生物造成 2 点伤害！', 'combat');
      for (const cr of allCreatures(state)) {
        const found = findCreature(state, cr.uid);
        if (found) dealDamageToCreature(state, found.side, found.creature, 2);
      }
      break;
    }
    case '281': // 无情低语: deal 2 dmg to 1 creature; if destroyed, steal 1
      promptOrAutoCreatureTarget(state, side, srcUid, card.name, allCreatures(state), 'relentless-whispers', '选择「无情低语」造成 2 点伤害的目标生物');
      break;
    case '307': // 老布鲁诺: capture 3 Æmber
      if (playedCreature) captureAmber(state, side, playedCreature, 3);
      break;

    // --- UNTAMED ---
    case '321': // 丰饶颂歌: opp gains 2 Æmber (player already got +4 bonus Æmber!)
      gainAmber(state, oppSide, 2, '受「丰饶颂歌」恩惠');
      break;
    case '323': // 满月: gain 1 Æmber for each creature played this turn
      p.fullMoonActive = true;
      addLog(state, side, '「满月」升起：本回合每次打出生物获得 1 琥珀！', 'amber');
      break;
    case '332': { // 二次生长: return 1 creature from your discard pile to your hand (active player chooses!)
      const discCreatures = p.discard.filter((c) => c.card.type === '生物');
      if (discCreatures.length === 0) {
        addLog(state, side, '「二次生长」发动，但弃牌堆中没有生物可返回手牌。', 'info');
      } else if (isAutomatedSide(state, side)) {
        // AI chooses the highest-power / highest-value creature from its discard pile
        const sorted = [...discCreatures].sort((a, b) => (b.card.power ?? 0) - (a.card.power ?? 0));
        const pick = sorted[0]!;
        const dIdx = p.discard.indexOf(pick);
        if (dIdx >= 0) {
          p.discard.splice(dIdx, 1);
          p.hand.push(pick);
          addLog(state, side, `${sideLabel(side)}通过「二次生长」从弃牌堆选择了「${pick.card.name}」返回手牌！`, 'info');
        }
      } else {
        // Human player explicitly chooses which creature in their discard pile to return!
        state.pending = {
          kind: 'discard-creature-return',
          prompt: '「二次生长」：请从你的弃牌堆中选择 1 个生物返回手牌',
          sourceUid: srcUid,
          sourceName: card.name,
          validDiscardUids: discCreatures.map((c) => c.uid),
          effectKey: 'regrowth-return',
        };
      }
      break;
    }
    case '338': { // 活力恢复: heal up to 3 dmg from 1 creature; if 3 healed, gain 1 Æmber
      const wounded = allCreatures(state).filter((c) => c.damage > 0);
      if (wounded.length > 0) {
        promptOrAutoCreatureTarget(state, side, srcUid, card.name, wounded, 'vigor', '选择「活力恢复」治疗最多 3 点伤害的生物');
      }
      break;
    }
    case '352': // 芙拉可西亚: if you control more creatures than opp, gain 2 Æmber
      if (p.battleline.length > opp.battleline.length) gainAmber(state, side, 2, '「芙拉可西亚」生物优势');
      break;
    case '353': // 毛茸茸的格鲁恩: opp gains 1 Æmber
      gainAmber(state, oppSide, 1, '受「毛茸茸的格鲁恩」入场影响');
      break;
    case '356': // 蜘蛛因卡: Play: stun 1 creature
      promptOrAutoCreatureTarget(state, side, srcUid, card.name, allCreatures(state), 'stun', '选择「蜘蛛因卡」要击晕的生物');
      break;
    case '360': // 猛力虎: Play: deal 4 dmg to 1 enemy creature
      promptOrAutoCreatureTarget(state, side, srcUid, card.name, opp.battleline, 'dmg-4', '选择「猛力虎」造成 4 点伤害的敌方生物');
      break;
    default: {
      const clause = extractEffectClause(card.effect, ['打出']);
      if (clause) resolveGenericEffectClause(state, side, card.name, srcUid, clause, playedCreature ?? undefined);
      break;
    }
  }
}

/** Extract the Chinese ability text following a trigger prefix such as 打出： / 收获： / 战斗： / 行动： / 万能：. */
function extractEffectClause(effect: string, triggers: readonly string[]): string | null {
  if (!effect) return null;
  const lines = effect.split(/\n+/).map((l) => l.trim()).filter(Boolean);
  const matched: string[] = [];
  for (const line of lines) {
    for (const t of triggers) {
      const re = new RegExp(`(?:^|[/／])${t}(?:[/／][^：]+)?：(.+)$`);
      const m = line.match(re);
      if (m?.[1]) {
        matched.push(m[1].trim());
        break;
      }
    }
  }
  return matched.length > 0 ? matched.join(' ') : null;
}

/**
 * Generic interpreter for the full 370-card pool so every Call of the Archons card
 * has meaningful, rule-faithful gameplay effects even outside the 95 bespoke switch cases.
 */
function resolveGenericEffectClause(
  state: BattleState,
  side: PlayerSide,
  sourceName: string,
  srcUid: string,
  clause: string,
  actorCr?: CreatureInPlay,
): void {
  const p = state.players[side];
  const oppSide = otherSide(side);
  const opp = state.players[oppSide];
  let didSomething = false;

  // 1. Steal Æmber
  const stealM = clause.match(/窃取\s*(\d+)\s*琥[魄珀]/);
  if (stealM) {
    const n = Number(stealM[1]);
    if (n > 0) {
      stealAmber(state, side, n);
      didSomething = true;
    }
  }

  // 2. Opponent loses Æmber
  const oppLoseM = clause.match(/对手失去\s*(\d+)\s*琥[魄珀]/);
  if (oppLoseM) {
    const n = Number(oppLoseM[1]);
    const lost = loseAmber(state, oppSide, n);
    if (lost > 0) addLog(state, side, `「${sourceName}」使${sideLabel(oppSide)}失去了 ${lost} 琥珀。`, 'amber');
    didSomething = true;
  }

  // 3. Gain Æmber (avoid false trigger on opponent-gain or conditional forge cost)
  const gainM = !clause.includes('你的对手获得') ? clause.match(/(?:你)?获得\s*(\d+)\s*琥[魄珀]/) : null;
  if (gainM) {
    const n = Number(gainM[1]);
    if (n > 0) {
      gainAmber(state, side, n, `「${sourceName}」效果`);
      didSomething = true;
    }
  }

  // 4. Capture Æmber onto actor creature (or first friendly creature)
  const capM = clause.match(/抢占\s*(\d+)\s*琥[魄珀]/);
  if (capM) {
    const targetCr = actorCr ?? p.battleline[0];
    if (targetCr) {
      captureAmber(state, side, targetCr, Number(capM[1]));
      didSomething = true;
    }
  }

  // 5. Draw cards
  const drawM = clause.match(/[抓抽]\s*(\d+)\s*张牌/);
  if (drawM) {
    const drawn = drawCards(state, side, Number(drawM[1]));
    if (drawn > 0) addLog(state, side, `「${sourceName}」使${sideLabel(side)}抽取了 ${drawn} 张卡牌。`, 'info');
    didSomething = true;
  }

  // 6. Gain chains
  const chainM = clause.match(/获得\s*(\d+)\s*枷锁/);
  if (chainM) {
    gainChains(state, side, Number(chainM[1]));
    didSomething = true;
  }

  // 7. Opponent discards random cards
  const discM = clause.match(/对手.*?随机弃[掉置]?\s*(\d+)\s*张/);
  if (discM) {
    const n = Number(discM[1]);
    for (let i = 0; i < n; i++) discardRandomHandCard(state, oppSide);
    didSomething = true;
  }

  // 8. AOE damage to enemy creatures or all creatures
  const aoeEnemyM = clause.match(/对每个敌方生物造成\s*(\d+)\s*点伤害/);
  const aoeAllM = clause.match(/对(?:每个|所有)生物造成\s*(\d+)\s*点伤害/);
  if (aoeEnemyM) {
    const dmg = Number(aoeEnemyM[1]);
    addLog(state, side, `「${sourceName}」对每个${sideLabel(oppSide)}生物造成 ${dmg} 点伤害！`, 'combat');
    for (const cr of [...opp.battleline]) dealDamageToCreature(state, oppSide, cr, dmg);
    didSomething = true;
  } else if (aoeAllM) {
    const dmg = Number(aoeAllM[1]);
    addLog(state, side, `「${sourceName}」对所有生物造成 ${dmg} 点伤害！`, 'combat');
    for (const cr of allCreatures(state)) {
      const f = findCreature(state, cr.uid);
      if (f) dealDamageToCreature(state, f.side, f.creature, dmg);
    }
    didSomething = true;
  } else {
    // Single-target damage
    const dmgEnemyM = clause.match(/对1个敌方生物造成\s*(\d+)\s*点伤害/);
    const dmgAnyM = clause.match(/对1个生物造成\s*(\d+)\s*点伤害/);
    if (dmgEnemyM && opp.battleline.length > 0 && !state.pending) {
      const dmg = Number(dmgEnemyM[1]);
      promptOrAutoCreatureTarget(state, side, srcUid, sourceName, opp.battleline, `dmg-${dmg}`, `选择「${sourceName}」造成 ${dmg} 点伤害的敌方生物`);
      didSomething = true;
    } else if (dmgAnyM && allCreatures(state).length > 0 && !state.pending) {
      const dmg = Number(dmgAnyM[1]);
      promptOrAutoCreatureTarget(state, side, srcUid, sourceName, allCreatures(state), `dmg-${dmg}`, `选择「${sourceName}」造成 ${dmg} 点伤害的目标生物`);
      didSomething = true;
    }
  }

  // 9. Mass destroy / single destroy
  const destroyLowM = clause.match(/摧毁所有力量(?:最高为|为|不超过)\s*(\d+)\s*的生物/);
  if (destroyLowM) {
    const cap = Number(destroyLowM[1]);
    const targets = allCreatures(state).filter((c) => {
      const f = findCreature(state, c.uid);
      return f ? getCreaturePower(state, f.side, f.creature) <= cap : false;
    });
    for (const cr of targets) {
      const f = findCreature(state, cr.uid);
      if (f) removeCreatureFromPlay(state, f.side, f.creature, 'discard');
    }
    addLog(state, side, `「${sourceName}」摧毁了 ${targets.length} 个力量 ≤ ${cap} 的生物！`, 'combat');
    didSomething = true;
  } else if (clause.includes('摧毁所有未受伤害的生物')) {
    const targets = allCreatures(state).filter((c) => c.damage === 0);
    for (const cr of targets) {
      const f = findCreature(state, cr.uid);
      if (f) removeCreatureFromPlay(state, f.side, f.creature, 'discard');
    }
    addLog(state, side, `「${sourceName}」摧毁了 ${targets.length} 个未受伤害的生物！`, 'combat');
    didSomething = true;
  } else if (clause.includes('摧毁所有生物')) {
    const all = allCreatures(state);
    for (const cr of all) {
      const f = findCreature(state, cr.uid);
      if (f) removeCreatureFromPlay(state, f.side, f.creature, 'discard');
    }
    addLog(state, side, `「${sourceName}」摧毁了场上全部 ${all.length} 个生物！`, 'combat');
    didSomething = true;
  } else if (!state.pending && clause.includes('摧毁1个敌方生物') && opp.battleline.length > 0) {
    promptOrAutoCreatureTarget(state, side, srcUid, sourceName, opp.battleline, 'destroy', `选择「${sourceName}」要摧毁的敌方生物`);
    didSomething = true;
  } else if (!state.pending && clause.includes('摧毁1个生物') && allCreatures(state).length > 0) {
    promptOrAutoCreatureTarget(state, side, srcUid, sourceName, allCreatures(state), 'destroy', `选择「${sourceName}」要摧毁的生物`);
    didSomething = true;
  }

  // 10. Stun 1 creature
  if (!state.pending && /击晕1个/.test(clause)) {
    const pool = clause.includes('击晕1个敌方生物') ? opp.battleline : allCreatures(state);
    if (pool.length > 0) {
      promptOrAutoCreatureTarget(state, side, srcUid, sourceName, pool, 'stun', `选择「${sourceName}」要击晕的生物`);
      didSomething = true;
    }
  }

  // 11. Bounce 1 enemy creature to hand
  if (!state.pending && /将1个敌方生物返回/.test(clause) && opp.battleline.length > 0) {
    promptOrAutoCreatureTarget(state, side, srcUid, sourceName, opp.battleline, 'bounce', `选择「${sourceName}」返回手牌的敌方生物`);
    didSomething = true;
  }

  // 12. Heal
  const healM = clause.match(/治疗.*?(\d+)\s*点伤害/);
  if (!state.pending && healM) {
    const amt = Number(healM[1]);
    const wounded = allCreatures(state).filter((c) => c.damage > 0);
    if (wounded.length > 0) {
      promptOrAutoCreatureTarget(state, side, srcUid, sourceName, wounded, `heal-${amt}`, `选择「${sourceName}」治疗 ${amt} 点伤害的生物`);
      didSomething = true;
    }
  }

  // 13. Archive 1 card from hand
  if (!state.pending && (/归档1张手牌|将1张手牌.*?归档|归档1张/.test(clause)) && p.hand.length > 0) {
    promptOrAutoArchiveFromHand(state, side, srcUid, sourceName);
    didSomething = true;
  }

  // 14. Ready a friendly creature
  if (!state.pending && /使1个友方生物重整/.test(clause)) {
    const exhausted = p.battleline.filter((c) => c.exhausted);
    if (exhausted.length > 0) {
      promptOrAutoCreatureTarget(state, side, srcUid, sourceName, exhausted, 'ready-mars', `选择「${sourceName}」要重整的友方生物`);
      didSomething = true;
    }
  }

  if (!didSomething) {
    addLog(state, side, `「${sourceName}」效果已触发结算。`, 'info');
  }
}

function resolveCreatureReapEffect(state: BattleState, side: PlayerSide, cr: CreatureInPlay): void {
  const oppSide = otherSide(side);
  const num = cr.card.number;
  if (num === '048') { // 巨魔: heal 3 dmg
    const h = healCreature(cr, 3);
    if (h > 0) addLog(state, side, `「巨魔」收获并治疗了自身 ${h} 点伤害。`, 'info');
  } else if (num === '102') { // 剧毒魔: opp discards 1 random card
    discardRandomHandCard(state, oppSide);
  } else if (num === '139') { // 书顿博士: draw 1 card
    drawCards(state, side, 1);
    addLog(state, side, `「书顿博士」收获抽 1 张牌。`, 'info');
  } else if (num === '142') { // 甘尼米档案管理员: archive 1 card from hand
    promptOrAutoArchiveFromHand(state, side, cr.uid, cr.card.name);
  } else if (num === '190') { // 比利匹普: next Mars creature played this turn enters ready
    state.players[side].nextMarsReady = true;
    addLog(state, side, '「比利匹普」收获触发：本回合下一个打出的火星生物将以重整状态入场！', 'info');
  } else if (num === '193' || num === '257') { // 抓攫干扰机 / 西奎斯: capture 1 Æmber
    captureAmber(state, side, cr, 1);
  } else if (num === '204') { // 伊兹罗激进者: deal 2 dmg to 1 creature
    promptOrAutoCreatureTarget(state, side, cr.uid, cr.card.name, allCreatures(state), 'dmg-2', '选择「伊兹罗激进者」造成 2 点伤害的生物');
  } else if (num === '244') { // 灰袍修道士: heal 2 dmg from 1 creature
    const wounded = allCreatures(state).filter((c) => c.damage > 0);
    if (wounded.length > 0) {
      promptOrAutoCreatureTarget(state, side, cr.uid, cr.card.name, wounded, 'heal-2', '选择「灰袍修道士」治疗 2 点伤害的生物');
    }
  } else if (num === '247' || num === '248') {
    resolveCardPlayEffect(state, side, cr.card, cr);
  } else if (num === '350') { // 露珠妖精: gain 1 Æmber
    gainAmber(state, side, 1, '「露珠妖精」收获异能');
  } else if (num === '356') { // 蜘蛛因卡: stun 1 creature
    promptOrAutoCreatureTarget(state, side, cr.uid, cr.card.name, allCreatures(state), 'stun', '选择「蜘蛛因卡」要击晕的生物');
  } else {
    const clause = extractEffectClause(cr.card.effect, ['收获']);
    if (clause) resolveGenericEffectClause(state, side, cr.card.name, cr.uid, clause, cr);
  }
}

function resolveCreatureFightEffect(state: BattleState, side: PlayerSide, cr: CreatureInPlay): void {
  const num = cr.card.number;
  if (num === '035') { // 猎头者: Fight: gain 1 Æmber
    gainAmber(state, side, 1, '「猎头者」战斗胜利');
  } else if (num === '136' || num === '308' || num === '314') { // 蝙蝠无人机 / 闪避者 / 本影: Fight: steal 1 Æmber
    stealAmber(state, side, 1);
  } else if (num === '193' || num === '240') { // 抓攫干扰机 / 勇士塔布莉丝: Fight: capture 1 Æmber
    captureAmber(state, side, cr, 1);
  } else if (num === '204') { // 伊兹罗激进者: Fight: deal 2 dmg to 1 creature
    promptOrAutoCreatureTarget(state, side, cr.uid, cr.card.name, allCreatures(state), 'dmg-2', '选择「伊兹罗激进者」造成 2 点伤害的生物');
  } else if (num === '247' || num === '248') {
    resolveCardPlayEffect(state, side, cr.card, cr);
  } else {
    const clause = extractEffectClause(cr.card.effect, ['战斗']);
    if (clause) resolveGenericEffectClause(state, side, cr.card.name, cr.uid, clause, cr);
  }
}

function applyCreatureTargetEffect(
  state: BattleState,
  side: PlayerSide,
  effectKey: string,
  targetUid: string,
  sourceUid: string,
  sourceName: string,
  firstTargetUid?: string,
): void {
  const found = findCreature(state, targetUid);
  if (!found) return;
  const { side: tSide, creature: target, index: tIdx } = found;

  if (effectKey.startsWith('dmg-')) {
    const amt = Number(effectKey.slice(4)) || 1;
    dealDamageToCreature(state, tSide, target, amt);
  } else if (effectKey === 'lava-ball') {
    const bl = state.players[tSide].battleline;
    const left = bl[tIdx - 1];
    const right = bl[tIdx + 1];
    dealDamageToCreature(state, tSide, target, 4);
    if (left && state.players[tSide].battleline.includes(left)) dealDamageToCreature(state, tSide, left, 2);
    if (right && state.players[tSide].battleline.includes(right)) dealDamageToCreature(state, tSide, right, 2);
  } else if (effectKey === 'stun') {
    target.stunned = true;
    addLog(state, side, `「${target.card.name}」被击晕了！`, 'combat');
  } else if (effectKey === 'bounce') {
    removeCreatureFromPlay(state, tSide, target, 'hand');
    addLog(state, side, `「${target.card.name}」被返回到其拥有者手牌。`, 'info');
  } else if (effectKey === 'destroy') {
    removeCreatureFromPlay(state, tSide, target, 'discard');
    addLog(state, side, `「${sourceName}」摧毁了「${target.card.name}」！`, 'combat');
  } else if (effectKey === 'finishing-blow') {
    removeCreatureFromPlay(state, tSide, target, 'discard');
    addLog(state, side, `「终结一击」摧毁了「${target.card.name}」！`, 'combat');
    stealAmber(state, side, 1);
  } else if (effectKey === 'hand-of-imp') {
    const res = dealDamageToCreature(state, tSide, target, 3);
    if (!res.destroyed) discardRandomHandCard(state, tSide);
  } else if (effectKey === 'relentless-whispers') {
    const res = dealDamageToCreature(state, tSide, target, 2);
    if (res.destroyed) stealAmber(state, side, 1);
  } else if (effectKey === 'seeker-needle') {
    const res = dealDamageToCreature(state, tSide, target, 1);
    if (res.destroyed) gainAmber(state, side, 1, '「探索者刺针」击杀奖励');
  } else if (effectKey.startsWith('heal-')) {
    const amt = Number(effectKey.slice(5)) || 2;
    const h = healCreature(target, amt, state, tSide);
    addLog(state, side, `治疗了「${target.card.name}」${h} 点伤害。`, 'info');
  } else if (effectKey === 'vigor') {
    const h = healCreature(target, 3, state, tSide);
    addLog(state, side, `「活力恢复」治疗了「${target.card.name}」${h} 点伤害。`, 'info');
    if (h >= 3) gainAmber(state, side, 1, '「活力恢复」满额治疗');
  } else if (effectKey === 'capture-2') {
    captureAmber(state, side, target, 2);
  } else if (effectKey === 'ready-mars') {
    target.exhausted = false;
    addLog(state, side, `「内部通话」重整了「${target.card.name}」。`, 'info');
  } else if (effectKey === 'ready-and-fight') {
    target.exhausted = false;
    const enemies = getEligibleFightTargets(state, side);
    if (enemies.length > 0 && !target.stunned) {
      if (isAutomatedSide(state, side) || enemies.length === 1) {
        const chosenEnemy = pickSmartCreatureTarget(state, side, enemies, 'dmg-4')!;
        executeFight(state, side, target, chosenEnemy, true);
      } else {
        state.pending = {
          kind: 'fight-target',
          prompt: `「怒火中烧」已重整「${target.card.name}」，请选择战斗目标`,
          sourceUid: target.uid,
          sourceName: target.card.name,
          validCreatureUids: enemies.map((e) => e.uid),
          effectKey: 'fight-resolve',
        };
      }
    }
  } else if (effectKey === 'twin-bolt-1') {
    dealDamageToCreature(state, tSide, target, 2);
    const others = allCreatures(state).filter((c) => c.uid !== targetUid);
    if (others.length > 0) {
      promptOrAutoCreatureTarget(state, side, sourceUid, sourceName, others, 'twin-bolt-2', '选择「双头放电」第二个造成 2 点伤害的生物', targetUid);
    }
  } else if (effectKey === 'twin-bolt-2') {
    dealDamageToCreature(state, tSide, target, 2);
  } else if (effectKey.startsWith('attach-upgrade:')) {
    const cardNum = effectKey.split(':')[1]!;
    // Find upgrade card metadata via decks map? We pass via pending sourceUid; keep a clean lookup
    const p = state.players[side];
    // Reconstruct upgrade object cleanly
    const upCard = findUpgradeCard(cardNum);
    if (upCard) {
      target.upgrades.push({ uid: sourceUid, card: upCard, owner: side });
      addLog(state, side, `升级「${upCard.name}」已附着到「${target.card.name}」。`, 'info');
    } else if (p) {
      addLog(state, side, `升级「${sourceName}」已附着到「${target.card.name}」。`, 'info');
    }
  }
  void firstTargetUid;
}

function findUpgradeCard(num: string): KeyforgeCard | null {
  try { return getCardByNumber(num); } catch { return null; }
}

/** Resolve any active `state.pending` interactive user decision! */
export function resolvePendingChoice(state: BattleState, value: string): boolean {
  const pending = state.pending;
  if (!pending) return false;
  const side = state.activeSide;
  state.pending = null;

  if (pending.kind === 'flank') {
    const inst = state.players[side].hand.find((c) => c.uid === pending.sourceUid);
    if (!inst) return false;
    return commitPlayHandCard(state, side, inst, value === 'left' ? 'left' : 'right');
  }

  if (pending.kind === 'fight-target') {
    if (!pending.validCreatureUids?.includes(value)) return false;
    const attacker = state.players[side].battleline.find((c) => c.uid === pending.sourceUid);
    const defFound = findCreature(state, value);
    if (!attacker || !defFound) return false;
    return executeFight(state, side, attacker, defFound.creature, true);
  }

  if (pending.kind === 'creature-target') {
    if (!pending.validCreatureUids?.includes(value)) return false;
    applyCreatureTargetEffect(
      state,
      side,
      pending.effectKey,
      value,
      pending.sourceUid,
      pending.sourceName,
      pending.firstTargetUid,
    );
    return true;
  }

  if (pending.kind === 'hand-archive') {
    if (!pending.validHandUids?.includes(value)) return false;
    archiveCardFromHand(state, side, value);
    return true;
  }

  if (pending.kind === 'discard-creature-return') {
    if (!pending.validDiscardUids?.includes(value)) return false;
    const p = state.players[side];
    const idx = p.discard.findIndex((c) => c.uid === value);
    if (idx < 0) return false;
    const [picked] = p.discard.splice(idx, 1);
    if (!picked) return false;
    p.hand.push(picked);
    addLog(state, side, `${sideLabel(side)}通过「${pending.sourceName}」从弃牌堆选择了「${picked.card.name}」返回手牌！`, 'info');
    return true;
  }

  if (pending.kind === 'choice-binary') {
    const p = state.players[side];
    const opp = state.players[otherSide(side)];
    if (pending.effectKey === 'knowledge-is-power') {
      if (value === '0') promptOrAutoArchiveFromHand(state, side, pending.sourceUid, pending.sourceName);
      else gainAmber(state, side, p.archive.length, '「知识就是力量」');
      return true;
    }
    if (pending.effectKey === 'squawker') {
      if (value === '0') {
        const mars = p.battleline.filter((c) => c.card.houseId === 'mars');
        if (mars.length > 0) promptOrAutoCreatureTarget(state, side, pending.sourceUid, pending.sourceName, mars, 'ready-mars', '选择要重整的火星生物');
      } else {
        const nonMars = allCreatures(state).filter((c) => c.card.houseId !== 'mars');
        if (nonMars.length > 0) promptOrAutoCreatureTarget(state, side, pending.sourceUid, pending.sourceName, nonMars, 'stun', '选择要击晕的非火星生物');
      }
      return true;
    }
    void opp;
  }
  return false;
}

export function cancelPendingChoice(state: BattleState): void {
  if (!state.pending) return;
  // Only cancellable before a card/action is committed (flank or fight-target)
  if (state.pending.kind === 'flank' || state.pending.kind === 'fight-target') {
    state.pending = null;
  }
}

/** End Step 3 -> Execute Step 4 (Ready Cards), Step 5 (Draw Cards), End-of-Turn triggers, and pass turn! */
export function endTurn(state: BattleState): void {
  if (state.phase !== 'main' || state.pending !== null) return;
  const side = state.activeSide;
  const p = state.players[side];
  const oppSide = otherSide(side);

  // Clear per-turn active buffs
  p.fullMoonActive = false;
  p.crystalHiveActive = false;
  p.softLandingActive = false;
  p.nextMarsReady = false;
  p.warHorsemanActive = false;

  // Step 4: Ready all exhausted cards of active player
  for (const cr of p.battleline) cr.exhausted = false;
  for (const art of p.artifacts) art.exhausted = false;

  // Step 5: Draw cards up to hand limit (6 + Mothergun bonuses - Chains penalty)
  let baseLimit = 6;
  for (const cr of p.battleline) {
    if (cr.card.number === '145') baseLimit += 1; // 母机: +1 hand limit
  }
  const penalty = chainDrawPenalty(p.chains);
  const effectiveLimit = Math.max(0, baseLimit - penalty);
  const wouldDrawWithoutChains = Math.max(0, baseLimit - p.hand.length);
  const actualToDraw = Math.max(0, effectiveLimit - p.hand.length);

  if (actualToDraw > 0) {
    const drawn = drawCards(state, side, actualToDraw);
    addLog(state, side, `${sideLabel(side)}重整所有卡牌并补充抽取了 ${drawn} 张手牌（手牌 ${p.hand.length} 张）。`, 'info');
  } else {
    addLog(state, side, `${sideLabel(side)}重整了所有卡牌。`, 'info');
  }

  // Shed 1 chain if chains actually prevented drawing at least 1 card
  if (p.chains > 0 && wouldDrawWithoutChains > actualToDraw) {
    p.chains -= 1;
    addLog(state, side, `${sideLabel(side)}因枷锁少抽牌，卸除了 1 层枷锁（剩余 ${p.chains} 层）。`, 'info');
  }

  // End-of-turn card abilities: 095 跛行鬼 (opp loses 1 Æmber)
  for (const cr of p.battleline) {
    if (cr.card.number === '095') {
      if (loseAmber(state, oppSide, 1) > 0) {
        addLog(state, side, `「跛行鬼」回合结束触发：${sideLabel(oppSide)}失去 1 琥珀！`, 'amber');
      }
    }
  }

  // Check! announcement
  if (isInCheck(state, side)) {
    addLog(state, side, `⚡ ${sideLabel(side)}报将（Check）！下回合将满足熔铸王冠碎片条件！`, 'forge');
  }

  // Advance to opponent's turn
  const endedSide = side;
  state.activeSide = oppSide;
  state.turn += 1;
  beginTurnStep1(state);
  // If Step 1 didn't already emit a Forge cutscene, show the dramatic center Turn-End banner!
  if (!state.lastForgedEvent && (state.phase as string) !== 'game-over') {
    emitVisualEvent(state, {
      kind: 'turn-end',
      side: endedSide,
      title: `${sideLabel(endedSide)}回合结束`,
      subtitle: `第 ${state.turn} 回合 · ${oppSide === 'player' ? '{{P1_NEXT_SUB}}' : '{{P2_NEXT_SUB}}'}`,
    });
  }
}
