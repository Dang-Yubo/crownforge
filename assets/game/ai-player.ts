import type { AiArchetype, AiProfile, AiTier } from '../shared/campaign-contracts.ts';
import type { HouseId } from '../shared/keyforge-cards.ts';
import {
  canCreatureFight,
  canCreatureReapOrAction,
  canDiscardHandCard,
  canPlayHandCard,
  canSatisfyRuleOfSix,
  canUseArtifact,
  canUseCreature,
  chooseHouse,
  chooseSecondaryHouse,
  creatureHasActionAbility,
  creatureKeywords,
  discardHandCard,
  endTurn,
  fightWithCreature,
  getBattlelineLimit,
  getCreaturePower,
  getCrownsToWin,
  getEligibleFightTargets,
  getEligibleHousesToChoose,
  getEligibleSecondaryHouses,
  getForgeCost,
  getRemainingArmor,
  getSpendableForgeAmber,
  isHouseActive,
  isInCheck,
  isOnFlank,
  otherSide,
  playHandCard,
  reapWithCreature,
  resolveArchiveChoice,
  setAiPromptResolver,
  useArtifactAction,
  useCreatureAction,
} from './battle-engine.ts';
import type {
  AiPromptContext,
  AiPromptResolver,
  ArtifactInPlay,
  BattleState,
  CardInstance,
  CreatureInPlay,
  PlayerSide,
} from './battle-types.ts';

/* ==================== Card Awareness Tables ==================== */

const STANDARD_CHECK_DENIAL = new Set([
  '005', // 焚毁物资 (-4A if opp >=7)
  '030', // 阿砸 (-1A)
  '075', // 碎梦鞭梢 (+3 forge cost)
  '165', // 放射性琥魄 (3 dmg AOE if opp >=6)
  '217', // 天堂门阶 (cap to 5A)
  '267', // 诱导消费 (steal up to 2)
  '275', // 瘴气 (skip forge)
  '283', // 防不胜防 (steal all above 6)
]);

const EXPANDED_CHECK_DENIAL = new Set([
  ...STANDARD_CHECK_DENIAL,
  '066', // 碎钥铁锤 (unforge last turn key)
  '068', // 万魔喧嚣 (undamaged creatures capture 1)
  '112', // 跨次元嫁接 (steal leftover amber on forge)
  '193', // 抓攫干扰机 (+1 forge cost, capture)
  '210', // 干扰器背包 (+2 forge cost)
  '227', // 明令整改 (capture 2)
  '269', // 终结一击 (destroy wounded & steal 1)
  '277', // 最后一票 (purge Shadows & steal X)
  '307', // 老布鲁诺 (capture 3)
  '308', // 闪避者 (fight: steal 1)
  '314', // 本影 (skirmish fight: steal 1)
  '361', // 魔壳蟹 (+1 forge cost)
]);

const KEY_CHEAT_CARDS = new Set(['325', '349', '166', '273', '231']);

const HIGH_THREAT_CREATURES = new Set([
  '085', // 余烬小鬼
  '093', // 深渊领主
  '094', // 弦爪魔
  '099', // 魅魔
  '100', // 触手魔
  '136', // 恶灵游侠/行动窃取
  '145', // 母机
  '154', // 泰坦型机工
  '192', // 以太蜘蛛
  '193', // 抓攫干扰机
  '238', // 堤垒
  '244', // 灰袍修道士
  '245', // 商人海耶尔
  '250', // 官僚耶胡
  '261', // 秘库护使
  '298', // 卡洛·幻影
  '310', // 自我之影
  '347', // 荒野森巫
  '350', // 露珠妖精
  '361', // 魔壳蟹
  '364', // 尼弗女王
  '366', // 泰莉嘉
  '367', // 猎手森巫
]);

const FLANK_BONUS_CREATURES = new Set(['154', '259']);

const HIGH_VALUE_ARTIFACTS = new Set([
  '020', // 战斗旗帜
  '023', // 方尖铁塔
  '072', // 歼灭仪式
  '075', // 碎梦鞭梢
  '076', // 诅咒图书馆
  '127', // 混乱传送门
  '130', // 莫比乌斯卷轴
  '131', // 袋中宇宙
  '132', // 斯潘格勒之盒
  '134', // 奇怪的小发明
  '135', // 嚎叫的坑洞
  '182', // 水晶蜂城
  '231', // 史诗任务
  '235', // 圆桌
  '285', // 海关
  '286', // 闪避法印
  '289', // 安全场所
  '293', // 极速法印
  '295', // 毒刺号
  '341', // 忘忧种子
]);

/* ==================== Resolved Effective Profile ==================== */

interface EffectiveAiProfile {
  readonly tier: AiTier;
  readonly archetype: AiArchetype;
  readonly fightThreshold: number;
  readonly mistakeRate: number;
  readonly ignoreCheckDenial: boolean;
  readonly bossPhase: number;
  readonly isEliteOrHigher: boolean;
  readonly isBoss: boolean;
}

function getEffectiveAiProfile(state: BattleState): EffectiveAiProfile {
  const raw: AiProfile | undefined = state.matchConfig?.aiProfile;
  const tier: AiTier = raw?.tier ?? 'adept';
  const archetype: AiArchetype = raw?.archetype ?? 'balanced';
  const bossPhase = state.bossPhase ?? 1;

  let baseFightThreshold =
    tier === 'novice'
      ? 5.5
      : tier === 'adept'
        ? 3.0
        : tier === 'elite'
          ? 2.2
          : bossPhase >= 3
            ? 1.4
            : bossPhase >= 2
              ? 1.8
              : 2.0;

  if (archetype === 'aggro' || archetype === 'horsemen-boss') baseFightThreshold -= 0.5;
  if (archetype === 'tutorial-gentle') baseFightThreshold = Math.max(baseFightThreshold, 5.5);

  const fightThreshold = raw?.fightThreshold ?? baseFightThreshold;
  const mistakeRate = raw?.mistakeRate ?? (tier === 'novice' ? 0.25 : 0);
  const ignoreCheckDenial = raw?.ignoreCheckDenial ?? (tier === 'novice' && archetype === 'tutorial-gentle');

  return {
    tier,
    archetype,
    fightThreshold,
    mistakeRate,
    ignoreCheckDenial,
    bossPhase,
    isEliteOrHigher: tier === 'elite' || tier === 'boss',
    isBoss: tier === 'boss',
  };
}

/* ==================== Threat & Value Heuristics ==================== */

function scoreCreatureValue(state: BattleState, ownerSide: PlayerSide, cr: CreatureInPlay): number {
  const pwr = getCreaturePower(state, ownerSide, cr);
  const armor = getRemainingArmor(state, ownerSide, cr);
  const kw = creatureKeywords(cr, state, ownerSide);
  const hpLeft = Math.max(1, pwr - cr.damage);

  let val = pwr * 1.15 + hpLeft * 0.5 + armor * 0.85 + cr.capturedAmber * 4.5 + cr.upgrades.length * 1.8;
  if (HIGH_THREAT_CREATURES.has(cr.card.number)) val += 5.0;
  if (kw.taunt) val += 1.5;
  if (kw.elusive) val += 1.4;
  if (kw.poison) val += 2.0;
  if (kw.skirmish) val += 1.2;
  if (kw.assault > 0) val += kw.assault * 0.6;
  if (kw.hazardous > 0) val += kw.hazardous * 0.5;
  if (creatureHasActionAbility(cr)) val += 1.8;
  if (cr.stunned) val -= 1.0;
  return val;
}

function scoreArtifactValue(art: ArtifactInPlay): number {
  let val = 2.0 + (art.amberOnCard ?? 0) * 2.5 + (art.storedCards?.length ?? 0) * 1.5;
  if (HIGH_VALUE_ARTIFACTS.has(art.card.number)) val += 5.0;
  return val;
}

function scoreCardInstanceValue(inst: CardInstance): number {
  const c = inst.card;
  let val = c.amber * 2.4 + (c.power ?? 0) * 0.65 + (c.armor ?? 0) * 0.6;
  if (KEY_CHEAT_CARDS.has(c.number)) val += 6.0;
  if (EXPANDED_CHECK_DENIAL.has(c.number)) val += 3.5;
  if (HIGH_THREAT_CREATURES.has(c.number)) val += 3.2;
  if (HIGH_VALUE_ARTIFACTS.has(c.number)) val += 2.8;
  if (c.type === '生物') val += 1.2;
  return val;
}

function scoreSideHouseStrength(state: BattleState, targetSide: PlayerSide, house: HouseId): number {
  const p = state.players[targetSide];
  let score = 0;
  for (const cr of p.battleline) {
    if (cr.card.houseId === house) {
      score += 3.0 + scoreCreatureValue(state, targetSide, cr) * 0.6;
    }
  }
  for (const art of p.artifacts) {
    if ((art.effectiveHouse ?? art.card.houseId) === house) {
      score += 1.8 + scoreArtifactValue(art) * 0.35;
    }
  }
  // Factor in remaining cards not yet discarded (proxy for likely hand/deck concentration)
  const discardedOfHouse = p.discard.filter((c) => c.card.houseId === house).length;
  score += Math.max(0, 12 - discardedOfHouse) * 0.2;
  return score;
}

/** Check whether a key-cheat card can actually forge a crown right now (or with projected amber). */
function evaluateKeyCheatBonus(
  state: BattleState,
  side: PlayerSide,
  cardNum: string,
  projectedAmberGain: number,
): { canForge: boolean; isLethal: boolean; bonus: number } {
  const p = state.players[side];
  const opp = state.players[otherSide(side)];
  const crownsTarget = getCrownsToWin(state, side);
  if (p.crowns >= crownsTarget) return { canForge: false, isLethal: false, bonus: 0 };

  const forgeCost = getForgeCost(state, side);
  const spendable = getSpendableForgeAmber(state, side) + projectedAmberGain;
  const isLethal = p.crowns + 1 >= crownsTarget;

  if (cardNum === '325' || cardNum === '349') {
    const canForge = p.amber + projectedAmberGain >= forgeCost + 1;
    return { canForge, isLethal: canForge && isLethal, bonus: canForge ? (isLethal ? 18 : 10) : 0 };
  }
  if (cardNum === '166') {
    const aiMarsOnBoard = p.battleline.filter((c) => c.card.houseId === 'mars').length;
    const estHand = Math.max(0, p.hand.length - 1 + aiMarsOnBoard);
    const estCost = Math.max(0, forgeCost + 9 - estHand);
    const canForge = spendable >= estCost;
    return { canForge, isLethal: canForge && isLethal, bonus: canForge ? (isLethal ? 18 : 10) : 0 };
  }
  if (cardNum === '273') {
    const estCost = forgeCost + (opp.amber === 0 ? 2 : 6);
    const canForge = spendable >= estCost;
    return { canForge, isLethal: canForge && isLethal, bonus: canForge ? (isLethal ? 18 : 10) : 0 };
  }
  if (cardNum === '231') {
    const sanctumInHand = p.hand.filter((c) => c.card.houseId === 'sanctum').length;
    const sanctumInArchive = p.archive.filter((c) => c.card.houseId === 'sanctum').length;
    const canForge = p.sanctumCardsPlayedThisTurn + sanctumInHand + sanctumInArchive >= 7;
    return { canForge, isLethal: canForge && isLethal, bonus: canForge ? (isLethal ? 20 : 12) : 0 };
  }
  return { canForge: false, isLethal: false, bonus: 0 };
}

function canPlayKeyCheatMeaningfullyNow(state: BattleState, card: CardInstance): boolean {
  const ai = state.players.ai;
  const opp = state.players.player;
  const target = getCrownsToWin(state, 'ai');
  if (ai.crowns >= target) return false;
  const cost = getForgeCost(state, 'ai');

  if (card.card.number === '325' || card.card.number === '349') {
    return ai.amber >= cost + 1;
  }
  if (card.card.number === '166') {
    const aiMars = ai.battleline.filter((c) => c.card.houseId === 'mars').length;
    const estCost = Math.max(0, cost + 9 - Math.max(0, ai.hand.length - 1 + aiMars));
    return ai.amber >= estCost;
  }
  if (card.card.number === '273') {
    const estCost = cost + (opp.amber === 0 ? 2 : 6);
    return ai.amber >= estCost;
  }
  return true;
}

/* ==================== House Scoring ==================== */

function scoreHouseForAi(state: BattleState, h: HouseId, profile: EffectiveAiProfile): number {
  const ai = state.players.ai;
  const player = state.players.player;
  const playerInCheck = isInCheck(state, 'player');
  const denialSet = profile.isEliteOrHigher ? EXPANDED_CHECK_DENIAL : STANDARD_CHECK_DENIAL;
  const checkWeight =
    profile.ignoreCheckDenial
      ? 0
      : profile.isBoss
        ? profile.bossPhase >= 3
          ? 8.0
          : profile.bossPhase >= 2
            ? 7.0
            : 6.2
        : profile.tier === 'elite'
          ? 6.5
          : 5.5;

  let score = 0;
  const handCards = ai.hand.filter((c) => c.card.houseId === h);
  const readyCreatures = ai.battleline.filter((c) => c.card.houseId === h && !c.exhausted);
  const readyArtifacts = ai.artifacts.filter((a) => (a.effectiveHouse ?? a.card.houseId) === h && !a.exhausted);

  let projectedAmber = 0;

  score += handCards.length * (profile.archetype === 'swarm' ? 3.2 : 3.0);
  for (const c of handCards) {
    projectedAmber += c.card.amber;
    score += c.card.amber * (profile.isBoss && profile.bossPhase >= 3 ? 2.8 : 2.2);
    if (c.card.type === '生物') {
      score += profile.archetype === 'swarm' || profile.archetype === 'aggro' ? 1.8 : 1.4;
    }
    if (playerInCheck && checkWeight > 0 && denialSet.has(c.card.number)) {
      score += checkWeight;
    }
  }

  for (const cr of readyCreatures) {
    projectedAmber += 1;
    score += cr.stunned ? 1.5 : 3.2;
    if (playerInCheck && checkWeight > 0 && denialSet.has(cr.card.number)) {
      score += checkWeight * 0.7;
    }
  }

  for (const art of readyArtifacts) {
    if (art.card.number === '231') continue; // Epic Quest is Omni; scored via key-cheat check below
    score += 1.8;
    if (playerInCheck && checkWeight > 0 && denialSet.has(art.card.number)) {
      score += checkWeight * 0.8;
    }
  }

  // Elite & Boss: Archive-aware house scoring!
  if (profile.isEliteOrHigher && ai.archive.length > 0) {
    const foreignMap = ai.archiveForeignOwners ?? {};
    const myArchived = ai.archive.filter((c) => (foreignMap[c.uid] ?? c.owner) === 'ai');
    const arcHouseCards = myArchived.filter((c) => c.card.houseId === h);
    if (arcHouseCards.length > 0) {
      const arcMult = profile.archetype === 'archive-combo' ? 3.4 : 2.6;
      score += arcHouseCards.length * arcMult;
      for (const ac of arcHouseCards) {
        projectedAmber += ac.card.amber;
        score += ac.card.amber * 1.8;
        if (playerInCheck && checkWeight > 0 && denialSet.has(ac.card.number)) {
          score += checkWeight * 0.85;
        }
      }
    }
  }

  // Boss: Key-cheat lethal & forge opportunity evaluation!
  if (profile.isBoss) {
    const allAccessible = [...handCards, ...ai.archive.filter((c) => c.card.houseId === h)];
    for (const inst of allAccessible) {
      if (KEY_CHEAT_CARDS.has(inst.card.number)) {
        const res = evaluateKeyCheatBonus(state, 'ai', inst.card.number, projectedAmber);
        score += res.bonus;
      }
    }
    if (h === 'sanctum' && ai.artifacts.some((a) => a.card.number === '231' && !a.exhausted)) {
      const res = evaluateKeyCheatBonus(state, 'ai', '231', projectedAmber);
      score += res.bonus;
    }
    if (profile.bossPhase >= 2 && h === 'sanctum' && ai.battleline.some((c) => c.card.traits.includes('骑士'))) {
      score += 1.6;
    }
  }

  // Archetype nudges
  if (player.amber >= 3 && h === 'shadows' && !profile.ignoreCheckDenial) {
    score += profile.archetype === 'steal' ? 2.6 : 1.5;
  }
  if (profile.archetype === 'control' && (h === 'dis' || h === 'shadows')) score += 0.8;
  if (profile.archetype === 'horsemen-boss' && h === 'sanctum' && readyCreatures.length > 0) score += 1.4;

  return score;
}

function chooseBestHouseForAi(state: BattleState, eligibleOverride?: readonly HouseId[]): HouseId {
  const ai = state.players.ai;
  const profile = getEffectiveAiProfile(state);
  const eligible = eligibleOverride ? [...eligibleOverride] : getEligibleHousesToChoose(state, 'ai');
  if (eligible.length === 0) return ai.houses[0] ?? 'brobnar';

  const ranked = eligible
    .map((house) => ({ house, score: scoreHouseForAi(state, house, profile) }))
    .sort((a, b) => b.score - a.score);

  // Novice AI occasionally picks 2nd-best house based on mistakeRate
  if (profile.tier === 'novice' && ranked.length >= 2 && profile.mistakeRate > 0 && Math.random() < profile.mistakeRate) {
    return ranked[1]!.house;
  }

  return ranked[0]!.house;
}

/* ==================== Fight & Flank Placement Evaluation ==================== */

function evaluateFightScore(
  state: BattleState,
  attackerSide: PlayerSide,
  attacker: CreatureInPlay,
  target: CreatureInPlay,
  profile: EffectiveAiProfile,
): number {
  const defSide = otherSide(attackerSide);
  const atkPow = getCreaturePower(state, attackerSide, attacker);
  const atkKw = creatureKeywords(attacker, state, attackerSide);
  const atkRemainingHp = Math.max(1, atkPow - attacker.damage + getRemainingArmor(state, attackerSide, attacker));

  const tPow = getCreaturePower(state, defSide, target);
  const tKw = creatureKeywords(target, state, defSide);
  const tArmor = getRemainingArmor(state, defSide, target);
  const tEffHp = Math.max(1, tPow - target.damage);

  if (tKw.elusive && !target.elusiveUsedThisTurn && attacker.card.number !== '363') {
    return -2;
  }

  const totalOutDmg = atkKw.assault + atkPow;
  const netDmg = Math.max(0, totalOutDmg - tArmor);
  const killsTarget = netDmg >= tEffHp || (atkKw.poison && netDmg > 0);
  const incomingDmg = atkKw.skirmish ? tKw.hazardous : tPow + tKw.hazardous;
  const attackerDies = incomingDmg >= atkRemainingHp;

  let val = 0;
  if (killsTarget) {
    val += 5 + tPow * 0.6 + target.capturedAmber * 3.5;
    if (profile.isEliteOrHigher && HIGH_THREAT_CREATURES.has(target.card.number)) {
      val += 3.2;
    }
  } else {
    val += netDmg * 0.8;
  }

  if (attackerDies) {
    val -= atkPow * 0.9 + attacker.capturedAmber * 3.8;
    if (profile.isEliteOrHigher && HIGH_THREAT_CREATURES.has(attacker.card.number)) {
      val -= 2.5;
    }
  }
  if (attacker.card.number === '035' && !attackerDies) val += 2.5; // 猎头者 Fight +1A
  if ((attacker.card.number === '136' || attacker.card.number === '314' || attacker.card.number === '308') && state.players[defSide].amber > 0) {
    val += profile.isBoss && isInCheck(state, defSide) ? 5.5 : 3.5;
  }
  if (attacker.card.number === '193' && state.players[defSide].amber > 0 && !attackerDies) {
    val += 2.2;
  }

  return val;
}

function chooseBestFightTarget(
  state: BattleState,
  attacker: CreatureInPlay,
  forcePick = false,
): CreatureInPlay | null {
  const targets = getEligibleFightTargets(state, 'ai', attacker);
  if (targets.length === 0) return null;

  const profile = getEffectiveAiProfile(state);
  let best: CreatureInPlay | null = null;
  let bestVal = -999;

  for (const t of targets) {
    const val = evaluateFightScore(state, 'ai', attacker, t, profile);
    if (val > bestVal) {
      bestVal = val;
      best = t;
    }
  }

  if (forcePick) return best ?? targets[0]!;
  return bestVal >= profile.fightThreshold ? best : null;
}

function chooseSmartFlank(state: BattleState, inst: CardInstance, profile: EffectiveAiProfile): 'left' | 'right' {
  const ai = state.players.ai;
  const bl = ai.battleline;
  if (bl.length === 0) return 'right';

  if (!profile.isEliteOrHigher) {
    return bl.length % 2 === 0 ? 'right' : 'left';
  }

  const leftEdge = bl[0]!;
  const rightEdge = bl[bl.length - 1]!;
  const limit = getBattlelineLimit(state, 'ai');

  // If overflowBounceFlank is active and battleline is full, playing left bounces rightEdge and playing right bounces leftEdge!
  if (state.matchConfig?.overflowBounceFlank && bl.length >= limit) {
    const leftVal = scoreCreatureValue(state, 'ai', leftEdge) - (leftEdge.damage > 0 ? 1.5 : 0);
    const rightVal = scoreCreatureValue(state, 'ai', rightEdge) - (rightEdge.damage > 0 ? 1.5 : 0);
    return rightVal < leftVal ? 'left' : 'right';
  }

  const cardText = inst.card.effect;
  const isProtector =
    /(?:^|[。\n，；\s])嘲讽/.test(cardText) ||
    inst.card.number === '238' || // 堤垒 (+2 armor to neighbors)
    inst.card.number === '310';   // 自我之影 (absorbs neighbor dmg)

  const leftIsProtector =
    creatureKeywords(leftEdge, state, 'ai').taunt || leftEdge.card.number === '238' || leftEdge.card.number === '310';
  const rightIsProtector =
    creatureKeywords(rightEdge, state, 'ai').taunt || rightEdge.card.number === '238' || rightEdge.card.number === '310';

  // Preserve existing flank-bonus creatures (154 泰坦型机工 / 259 坚毅骑士) on their flank!
  const leftWantsFlank = FLANK_BONUS_CREATURES.has(leftEdge.card.number);
  const rightWantsFlank = FLANK_BONUS_CREATURES.has(rightEdge.card.number);
  if (leftWantsFlank && !rightWantsFlank) return 'right';
  if (rightWantsFlank && !leftWantsFlank) return 'left';

  if (isProtector) {
    // Place Taunt / Bulwark / Shadow Self next to our higher-value non-protector ally
    const leftScore = (leftIsProtector ? 0 : 3) + scoreCreatureValue(state, 'ai', leftEdge);
    const rightScore = (rightIsProtector ? 0 : 3) + scoreCreatureValue(state, 'ai', rightEdge);
    return leftScore >= rightScore ? 'left' : 'right';
  }

  // Fragile high-value creatures prefer sitting next to an existing protector flank!
  const isFragileValue = (inst.card.power ?? 0) <= 3 || HIGH_THREAT_CREATURES.has(inst.card.number);
  if (isFragileValue) {
    if (leftIsProtector && !rightIsProtector) return 'left';
    if (rightIsProtector && !leftIsProtector) return 'right';
  }

  return bl.length % 2 === 0 ? 'right' : 'left';
}

/* ==================== Smart AI Prompt Resolver (All 7 prompt* + Upgrades + ReadyAndFight) ==================== */

const POSITIVE_CREATURE_EFFECTS = new Set([
  'vigor', 'gd-heal', 'blaster', 'monk-heal', 'ozmo-heal', 'terix',
  'inspire', 'bauble', 'spymaster', 'remiel', 'ulik', 'smith', 'sq-ready', 'commpod',
  'hounds', 'tunneler', 'slippers', 'guard-swap', 'swap-out',
  'ready-fight', 'gauntlet', 'assault-pick', 'head-fight', 'one-stood', 'scout-1', 'scout-2', 'zakiel',
  'cap2', 'skel-cap',
]);

const HEAL_EFFECTS = new Set(['vigor', 'gd-heal', 'blaster', 'monk-heal', 'ozmo-heal', 'terix']);
const SACRIFICE_EFFECTS = new Set(['pawn-sac', 'altar-purge', 'chimp-sac', 'bdq-ally', 'woods-my']);
const STUN_OR_EXHAUST_EFFECTS = new Set(['nocturnal', 'tremor', 'smash-stun', 'briar', 'inka-stun', 'sq-stun', 'ozmo-stun', 'maxena-stun']);
const ENEMY_CAPTURE_BAIT_EFFECTS = new Set(['blood-money', 'warper']);
const SPLASH_EFFECTS = new Set(['lava', 'tremor', 'booby', 'positron', 'lance-1']);

const FIXED_DAMAGE_BY_EFFECT: Readonly<Record<string, number>> = {
  hunt: 1,
  needle: 1,
  mack: 1,
  cannon: 2,
  mothership: 2,
  orbital: 2,
  'yxl-2': 2,
  'twin-1': 2,
  'twin-2': 2,
  'charge-2': 2,
  kindrith: 2,
  lupus: 2,
  nerve: 2,
  whispers: 2,
  punch: 3,
  'imp-dmg': 3,
  'pawn-d1': 3,
  'pawn-d2': 3,
  delivery: 3,
  'lance-1': 3,
  'lance-2': 3,
  positron: 3,
  lava: 4,
  javelin: 4,
  tiger: 4,
  'rock-hurler': 4,
  booby: 4,
  dagger: 4,
  'dragon-5': 5,
};

function findCreatureOwner(state: BattleState, uid: string): { side: PlayerSide; index: number } | null {
  for (const s of ['player', 'ai'] as const) {
    const idx = state.players[s].battleline.findIndex((c) => c.uid === uid);
    if (idx >= 0) return { side: s, index: idx };
  }
  return null;
}

function findArtifactOwner(state: BattleState, uid: string): PlayerSide | null {
  if (state.players.player.artifacts.some((a) => a.uid === uid)) return 'player';
  if (state.players.ai.artifacts.some((a) => a.uid === uid)) return 'ai';
  return null;
}

export const smartAiPromptResolver: AiPromptResolver = {
  pickCreature(state: BattleState, side: PlayerSide, candidates: readonly CreatureInPlay[], ctx: AiPromptContext): string | null {
    if (candidates.length === 0) return null;
    const oppSide = otherSide(side);
    const key = ctx.effectKey;
    const friendly = candidates.filter((c) => findCreatureOwner(state, c.uid)?.side === side);
    const enemy = candidates.filter((c) => findCreatureOwner(state, c.uid)?.side === oppSide);

    // 1. Sacrifice / own-bounce effects: pick LOWEST value friendly creature with 0 captured amber
    if (SACRIFICE_EFFECTS.has(key)) {
      const pool = friendly.length > 0 ? friendly : candidates;
      if (ctx.optional && key === 'chimp-sac') {
        const self = state.players[side].battleline.find((c) => c.uid === ctx.sourceUid);
        if (!self || self.damage < 3) return null;
      }
      const sorted = [...pool].sort((a, b) => scoreCreatureValue(state, side, a) - scoreCreatureValue(state, side, b));
      if (ctx.optional && scoreCreatureValue(state, side, sorted[0]!) > 5) return null;
      return sorted[0]!.uid;
    }

    // 2. Heal effects: pick most valuable wounded friendly creature
    if (HEAL_EFFECTS.has(key)) {
      const woundedFriendly = friendly.filter((c) => c.damage > 0);
      if (woundedFriendly.length > 0) {
        woundedFriendly.sort(
          (a, b) =>
            (b.damage * 1.5 + scoreCreatureValue(state, side, b)) -
            (a.damage * 1.5 + scoreCreatureValue(state, side, a)),
        );
        return woundedFriendly[0]!.uid;
      }
      if (ctx.optional) return null;
      // Forced to heal an enemy creature if no friendly wounded: pick least-impactful enemy
      const sortedEnemy = [...candidates].sort((a, b) => scoreCreatureValue(state, oppSide, a) - scoreCreatureValue(state, oppSide, b));
      return sortedEnemy[0]!.uid;
    }

    // 3. Friendly buff / ready / capture / fight effects
    if (POSITIVE_CREATURE_EFFECTS.has(key)) {
      if (friendly.length === 0) return ctx.optional ? null : candidates[0]!.uid;
      if (key === 'cap2' || key === 'skel-cap') {
        // Prefer highest survivability (power + armor - damage + elusive)
        const sorted = [...friendly].sort((a, b) => {
          const survA = getCreaturePower(state, side, a) - a.damage + getRemainingArmor(state, side, a) + (creatureKeywords(a, state, side).elusive ? 3 : 0);
          const survB = getCreaturePower(state, side, b) - b.damage + getRemainingArmor(state, side, b) + (creatureKeywords(b, state, side).elusive ? 3 : 0);
          return survB - survA;
        });
        return sorted[0]!.uid;
      }
      if (key === 'ready-fight' || key === 'gauntlet' || key === 'assault-pick' || key === 'head-fight' || key === 'one-stood' || key === 'scout-1' || key === 'scout-2' || key === 'zakiel') {
        const sorted = [...friendly].sort((a, b) => {
          const scoreA = getCreaturePower(state, side, a) - a.damage + (a.exhausted ? 1.5 : 0) + (a.stunned ? -5 : 0);
          const scoreB = getCreaturePower(state, side, b) - b.damage + (b.exhausted ? 1.5 : 0) + (b.stunned ? -5 : 0);
          return scoreB - scoreA;
        });
        if (ctx.optional && state.players[oppSide].battleline.length === 0) return null;
        return sorted[0]!.uid;
      }
      // Ready / cross-house use / buff: pick highest-value friendly creature (preferring exhausted for ready effects)
      const sorted = [...friendly].sort((a, b) => {
        const sA = scoreCreatureValue(state, side, a) + (a.exhausted ? 1.2 : 0);
        const sB = scoreCreatureValue(state, side, b) + (b.exhausted ? 1.2 : 0);
        return sB - sA;
      });
      return sorted[0]!.uid;
    }

    // 4. Enemy capture bait (003 血钱 / 196 心灵歪曲者): put amber on easiest-to-kill enemy!
    if (ENEMY_CAPTURE_BAIT_EFFECTS.has(key)) {
      const pool = enemy.length > 0 ? enemy : candidates;
      const sorted = [...pool].sort((a, b) => {
        const hpA = Math.max(1, getCreaturePower(state, oppSide, a) - a.damage + getRemainingArmor(state, oppSide, a));
        const hpB = Math.max(1, getCreaturePower(state, oppSide, b) - b.damage + getRemainingArmor(state, oppSide, b));
        return hpA - hpB;
      });
      return sorted[0]!.uid;
    }

    // 5. Harmful removal / damage / stun / bounce / steal: prefer ENEMY creatures with highest threat!
    if (enemy.length === 0) {
      if (ctx.optional) return null;
      // Forced to hit own creature: pick lowest-value friendly creature
      const sortedOwn = [...candidates].sort((a, b) => scoreCreatureValue(state, side, a) - scoreCreatureValue(state, side, b));
      return sortedOwn[0]!.uid;
    }

    const dmgAmount = typeof ctx.extra?.dmg === 'number' ? ctx.extra.dmg : FIXED_DAMAGE_BY_EFFECT[key];

    const scoredEnemies = enemy.map((cr) => {
      let s = scoreCreatureValue(state, oppSide, cr);
      if (STUN_OR_EXHAUST_EFFECTS.has(key)) {
        if (cr.stunned) s -= 8;
        if (!cr.exhausted) s += 2;
      }
      if (dmgAmount !== undefined) {
        const armor = getRemainingArmor(state, oppSide, cr);
        const effDmg = Math.max(0, dmgAmount - armor);
        const hpLeft = Math.max(1, getCreaturePower(state, oppSide, cr) - cr.damage);
        if (cr.invulnerableThisTurn || state.players[oppSide].shieldOfJusticeActive) {
          s -= 12;
        } else if (effDmg >= hpLeft) {
          // Clean kill bonus (avoid massive overkill waste when an equally good exact kill exists)
          s += 7.5 - Math.min(3, (effDmg - hpLeft) * 0.4);
        } else if (effDmg === 0) {
          s -= 6;
        } else {
          s += effDmg * 0.7;
        }
      }
      if (SPLASH_EFFECTS.has(key)) {
        const loc = findCreatureOwner(state, cr.uid);
        if (loc) {
          const oppBl = state.players[oppSide].battleline;
          if (oppBl[loc.index - 1]) s += scoreCreatureValue(state, oppSide, oppBl[loc.index - 1]!) * 0.45;
          if (oppBl[loc.index + 1]) s += scoreCreatureValue(state, oppSide, oppBl[loc.index + 1]!) * 0.45;
        }
      }
      return { cr, s };
    });

    scoredEnemies.sort((a, b) => b.s - a.s);
    return scoredEnemies[0]!.cr.uid;
  },

  pickArtifact(state: BattleState, side: PlayerSide, candidates: readonly ArtifactInPlay[], ctx: AiPromptContext): string | null {
    if (candidates.length === 0) return null;
    const oppSide = otherSide(side);
    if (ctx.effectKey === 'vezyma-art') {
      return ctx.optional ? null : candidates[0]!.uid;
    }
    const enemyArts = candidates.filter((a) => findArtifactOwner(state, a.uid) === oppSide);
    if (enemyArts.length === 0) {
      if (ctx.optional) return null;
      const ownSorted = [...candidates].sort((a, b) => scoreArtifactValue(a) - scoreArtifactValue(b));
      return ownSorted[0]!.uid;
    }
    enemyArts.sort((a, b) => scoreArtifactValue(b) - scoreArtifactValue(a));
    return enemyArts[0]!.uid;
  },

  pickHand(state: BattleState, side: PlayerSide, candidates: readonly CardInstance[], ctx: AiPromptContext): string | null {
    if (candidates.length === 0) return null;
    const key = ctx.effectKey;
    const ai = state.players[side];
    const opp = state.players[otherSide(side)];

    // Swap-in (189 交换部件): pick strongest Mars creature to put into play ready!
    if (key === 'swap-in') {
      const sorted = [...candidates].sort((a, b) => scoreCardInstanceValue(b) - scoreCardInstanceValue(a));
      return sorted[0]!.uid;
    }

    // Custom Virus (183): only purge a hand creature if it wipes more enemy traits than friendly!
    if (key === 'virus') {
      let best: { inst: CardInstance; net: number } | null = null;
      for (const inst of candidates) {
        const traits = inst.card.traits;
        const enemyHits = opp.battleline.filter((c) => c.card.traits.some((t) => traits.includes(t)));
        const ownHits = ai.battleline.filter((c) => c.card.traits.some((t) => traits.includes(t)));
        const net =
          enemyHits.reduce((sum, c) => sum + scoreCreatureValue(state, otherSide(side), c), 0) -
          ownHits.reduce((sum, c) => sum + scoreCreatureValue(state, side, c), 0) -
          scoreCardInstanceValue(inst) * 0.5;
        if (!best || net > best.net) best = { inst, net };
      }
      if (ctx.optional && (!best || best.net < 4)) return null;
      return best?.inst.uid ?? candidates[0]!.uid;
    }

    // Discard / feed-pit: discard lowest-value off-house card
    if (key === 'sloppy-disc' || key === 'feed-pit') {
      const sorted = [...candidates].sort((a, b) => {
        const sA = scoreCardInstanceValue(a) + (isHouseActive(state, a.card.houseId) ? 3 : 0);
        const sB = scoreCardInstanceValue(b) + (isHouseActive(state, b.card.houseId) ? 3 : 0);
        return sA - sB;
      });
      return sorted[0]!.uid;
    }

    // Archive effects: prefer off-house cards matching houses already in archive (to build a burst!) or key-cheats!
    const archivedHouseCounts = new Map<HouseId, number>();
    for (const ac of ai.archive) {
      archivedHouseCounts.set(ac.card.houseId, (archivedHouseCounts.get(ac.card.houseId) ?? 0) + 1);
    }
    const offHouse = candidates.filter((c) => !isHouseActive(state, c.card.houseId));
    const pool = offHouse.length > 0 ? offHouse : candidates;
    const sorted = [...pool].sort((a, b) => {
      const sA = scoreCardInstanceValue(a) + (archivedHouseCounts.get(a.card.houseId) ?? 0) * 2.5;
      const sB = scoreCardInstanceValue(b) + (archivedHouseCounts.get(b.card.houseId) ?? 0) * 2.5;
      return sB - sA;
    });
    return sorted[0]!.uid;
  },

  pickDiscard(
    state: BattleState,
    side: PlayerSide,
    discardOwnerSide: PlayerSide,
    candidates: readonly CardInstance[],
    ctx: AiPromptContext,
  ): string | null {
    if (candidates.length === 0) return null;
    const key = ctx.effectKey;
    const isPurgingOwn = (key === 'purge-1' || key === 'purge-2' || key === 'eater') && discardOwnerSide === side;

    if (isPurgingOwn) {
      if (ctx.optional && key !== 'eater') return null;
      const sorted = [...candidates].sort((a, b) => scoreCardInstanceValue(a) - scoreCardInstanceValue(b));
      return sorted[0]!.uid;
    }

    // Returning own discard card, copying opponent action (mimicry), or purging opponent's best card: pick HIGHEST value!
    const sorted = [...candidates].sort((a, b) => scoreCardInstanceValue(b) - scoreCardInstanceValue(a));
    return sorted[0]!.uid;
  },

  pickHouse(state: BattleState, side: PlayerSide, houses: readonly HouseId[], ctx: AiPromptContext): HouseId | null {
    if (houses.length === 0) return null;
    const oppSide = otherSide(side);
    const p = state.players[side];
    const opp = state.players[oppSide];
    const num = ctx.handlerCardNumber;

    // 094 弦爪魔 (lock-house): lock opponent's STRONGEST house!
    if (num === '094') {
      const sorted = [...houses].sort(
        (a, b) => scoreSideHouseStrength(state, oppSide, b) - scoreSideHouseStrength(state, oppSide, a),
      );
      return sorted[0]!;
    }

    // 055 控制弱者 (force-house): force opponent into their WEAKEST house (denying their strongest)!
    if (num === '055') {
      const sorted = [...houses].sort(
        (a, b) => scoreSideHouseStrength(state, oppSide, a) - scoreSideHouseStrength(state, oppSide, b),
      );
      return sorted[0]!;
    }

    // 162 深层探测 (probe): pick opponent's strongest / most creature-heavy remaining house
    if (num === '162') {
      const sorted = [...houses].sort(
        (a, b) => scoreSideHouseStrength(state, oppSide, b) - scoreSideHouseStrength(state, oppSide, a),
      );
      return sorted[0]!;
    }

    // 213 目盲光线 (blind): maximize (enemy unstunned threat - friendly unstunned threat)
    if (num === '213') {
      const scoreBlind = (h: HouseId) => {
        const oppThreat = opp.battleline
          .filter((c) => c.card.houseId === h && !c.stunned)
          .reduce((sum, c) => sum + scoreCreatureValue(state, oppSide, c), 0);
        const myThreat = p.battleline
          .filter((c) => c.card.houseId === h && !c.stunned)
          .reduce((sum, c) => sum + scoreCreatureValue(state, side, c), 0);
        return oppThreat - myThreat * 1.1;
      };
      const sorted = [...houses].sort((a, b) => scoreBlind(b) - scoreBlind(a));
      return sorted[0]!;
    }

    // 004 铁血战友 (pick-house): friendly house with most ready creatures
    if (num === '004') {
      const countReady = (h: HouseId) =>
        p.battleline.filter((c) => c.card.houseId === h && !c.exhausted && !c.stunned).length;
      const sorted = [...houses].sort((a, b) => countReady(b) - countReady(a));
      return sorted[0]!;
    }

    // 054 亡者复苏 (arise): friendly house with most creatures in AI's discard
    if (num === '054') {
      const countDisc = (h: HouseId) =>
        p.discard.filter((c) => c.card.houseId === h && c.card.type === '生物').length;
      const sorted = [...houses].sort((a, b) => countDisc(b) - countDisc(a));
      return sorted[0]!;
    }

    // 127 混乱传送门 & 155 窥窃理论家: highest probability house remaining in own deck (without peeking order)
    if (num === '127' || num === '155') {
      const countDeck = (h: HouseId) => p.deck.filter((c) => c.card.houseId === h).length;
      const sorted = [...houses].sort((a, b) => countDeck(b) - countDeck(a));
      return sorted[0]!;
    }

    return houses[0]!;
  },

  pickNumber(state: BattleState, side: PlayerSide, numbers: readonly number[], ctx: AiPromptContext): number | null {
    if (numbers.length === 0) return null;
    const oppSide = otherSide(side);

    // 057 末日之舞: destroy all creatures with chosen power -> maximize (enemy value lost - own value lost)
    if (ctx.handlerCardNumber === '057') {
      let bestNum = numbers[0]!;
      let bestScore = -999;
      for (const n of numbers) {
        const oppLoss = state.players[oppSide].battleline
          .filter((c) => getCreaturePower(state, oppSide, c) === n)
          .reduce((sum, c) => sum + scoreCreatureValue(state, oppSide, c), 0);
        const ownLoss = state.players[side].battleline
          .filter((c) => getCreaturePower(state, side, c) === n)
          .reduce((sum, c) => sum + scoreCreatureValue(state, side, c), 0);
        const net = oppLoss - ownLoss * 1.15;
        if (net > bestScore) {
          bestScore = net;
          bestNum = n;
        }
      }
      return bestNum;
    }

    return numbers[numbers.length - 1]!;
  },

  pickBinary(state: BattleState, side: PlayerSide, _options: readonly [string, string], ctx: AiPromptContext): '0' | '1' {
    const p = state.players[side];
    const oppSide = otherSide(side);
    const opp = state.players[oppSide];
    const num = ctx.handlerCardNumber;

    // Key-cheat forge prompts (325 / 349 / 166): always forge!
    if (num === '325' || num === '349' || num === '166') return '0';

    // 113 知识就是力量: '0' archive 1, '1' gain archive.length amber
    if (num === '113') return p.archive.length >= 2 ? '1' : '0';

    // 336 典型性感冒: '0' destroy all Mars, '1' keep Mars
    if (num === '336') {
      const oppMars = opp.battleline
        .filter((c) => c.card.houseId === 'mars')
        .reduce((s, c) => s + scoreCreatureValue(state, oppSide, c), 0);
      const ownMars = p.battleline
        .filter((c) => c.card.houseId === 'mars')
        .reduce((s, c) => s + scoreCreatureValue(state, side, c), 0);
      return oppMars > ownMars ? '0' : '1';
    }

    // 212 退散!: '0' destroy all Dis, '1' gain 1 amber
    if (num === '212') {
      const oppDis = opp.battleline
        .filter((c) => c.card.houseId === 'dis')
        .reduce((s, c) => s + scoreCreatureValue(state, oppSide, c), 0);
      const ownDis = p.battleline
        .filter((c) => c.card.houseId === 'dis')
        .reduce((s, c) => s + scoreCreatureValue(state, side, c), 0);
      return oppDis > ownDis + 3 ? '0' : '1';
    }

    // 178 内部通话: '0' ready Mars creature, '1' stun non-Mars creature
    if (num === '178') {
      const hasStrongExMars = p.battleline.some((c) => c.card.houseId === 'mars' && c.exhausted && !c.stunned);
      const hasEnemyNonMars = opp.battleline.some((c) => c.card.houseId !== 'mars' && !c.stunned);
      if (hasStrongExMars) return '0';
      return hasEnemyNonMars ? '1' : '0';
    }

    // 148 火星人学家奥兹默: '0' stun Mars, '1' heal Mars 3
    if (num === '148') {
      const hasEnemyMars = opp.battleline.some((c) => c.card.houseId === 'mars' && !c.stunned);
      return hasEnemyMars ? '0' : '1';
    }

    // 107 弹射死亡夸克: '0' repeat destroy 1 each, '1' stop
    if (num === '107') {
      if (opp.battleline.length === 0 || p.battleline.length === 0) return '1';
      const bestOpp = Math.max(...opp.battleline.map((c) => scoreCreatureValue(state, oppSide, c)));
      const worstOwn = Math.min(...p.battleline.map((c) => scoreCreatureValue(state, side, c)));
      return bestOpp > worstOwn + 2.5 ? '0' : '1';
    }

    // 097 吝啬魔: '0' bounce flank creature, '1' bounce artifact
    if (num === '097') {
      const hasOppFlank = opp.battleline.length > 0;
      const hasOppArt = opp.artifacts.length > 0;
      if (hasOppFlank && !hasOppArt) return '0';
      if (!hasOppFlank && hasOppArt) return '1';
      return '0';
    }

    // 056 湮灭蔓延: '0' enemy discard, '1' own discard
    if (num === '056') return opp.discard.length > 0 ? '0' : '1';

    return '0';
  },

  pickUpgradeTarget(
    state: BattleState,
    side: PlayerSide,
    upgradeCardNumber: string,
    candidates: readonly CreatureInPlay[],
  ): string | null {
    if (candidates.length === 0) return null;
    const oppSide = otherSide(side);
    const friendly = candidates.filter((c) => findCreatureOwner(state, c.uid)?.side === side);
    const enemy = candidates.filter((c) => findCreatureOwner(state, c.uid)?.side === oppSide);

    // 105 从属项圈 (negative): attach to highest-threat enemy creature
    if (upgradeCardNumber === '105') {
      const pool = enemy.length > 0 ? enemy : candidates;
      const sorted = [...pool].sort((a, b) => scoreCreatureValue(state, oppSide, b) - scoreCreatureValue(state, oppSide, a));
      return sorted[0]!.uid;
    }

    if (friendly.length === 0) {
      // Forced to attach positive upgrade to enemy: pick weakest enemy
      const sorted = [...candidates].sort((a, b) => scoreCreatureValue(state, oppSide, a) - scoreCreatureValue(state, oppSide, b));
      return sorted[0]!.uid;
    }

    // 266 肩部护甲 (+2 power / +2 armor on flank): prefer flank friendly creature!
    if (upgradeCardNumber === '266') {
      const bl = state.players[side].battleline;
      const flankFriends = friendly.filter((c) => {
        const idx = bl.indexOf(c);
        return idx >= 0 && isOnFlank(bl, idx);
      });
      if (flankFriends.length > 0) {
        flankFriends.sort((a, b) => scoreCreatureValue(state, side, b) - scoreCreatureValue(state, side, a));
        return flankFriends[0]!.uid;
      }
    }

    // 210 干扰器背包 (+2 opp forge cost): put on hardest-to-kill friendly creature
    if (upgradeCardNumber === '210') {
      const sorted = [...friendly].sort((a, b) => {
        const tankA = getCreaturePower(state, side, a) - a.damage + getRemainingArmor(state, side, a) * 1.5;
        const tankB = getCreaturePower(state, side, b) - b.damage + getRemainingArmor(state, side, b) * 1.5;
        return tankB - tankA;
      });
      return sorted[0]!.uid;
    }

    // Default positive upgrade: best friendly target
    const sorted = [...friendly].sort((a, b) => scoreCreatureValue(state, side, b) - scoreCreatureValue(state, side, a));
    return sorted[0]!.uid;
  },

  pickReadyAndFightTarget(
    state: BattleState,
    side: PlayerSide,
    attacker: CreatureInPlay,
    targets: readonly CreatureInPlay[],
  ): string | null {
    if (targets.length === 0) return null;
    const profile = getEffectiveAiProfile(state);
    let best = targets[0]!;
    let bestScore = -999;
    for (const t of targets) {
      const s = evaluateFightScore(state, side, attacker, t, profile);
      if (s > bestScore) {
        bestScore = s;
        best = t;
      }
    }
    return best.uid;
  },
};

/** Explicitly register the smart AI prompt resolver with `battle-engine.ts`. */
export function registerAiPromptResolver(): void {
  setAiPromptResolver(smartAiPromptResolver);
}

// Register immediately when `ai-player.ts` is imported
registerAiPromptResolver();

/* ==================== Atomic AI Turn Stepper ==================== */

/**
 * Executes exactly ONE atomic step of the AI's turn.
 * Returns `true` if the AI still has more actions to take on its turn, `false` when the turn ends or game is over.
 */
export function performOneAiStep(state: BattleState): boolean {
  if (state.phase === 'game-over' || state.activeSide !== 'ai') return false;

  const profile = getEffectiveAiProfile(state);

  if (state.phase === 'choose-house') {
    const house = chooseBestHouseForAi(state);
    chooseHouse(state, house);
    return true;
  }

  // Twin-House Gravity Anomaly (`dualHousePerTurn`): pick 2nd active house before archive/main actions
  if (state.matchConfig?.dualHousePerTurn && state.activeHouse && !state.secondaryActiveHouse) {
    const secEligible = getEligibleSecondaryHouses(state, 'ai');
    if (secEligible.length > 0) {
      const secHouse = chooseBestHouseForAi(state, secEligible);
      if (chooseSecondaryHouse(state, secHouse)) {
        return true;
      }
    }
  }

  if (state.phase === 'archive-choice') {
    const ai = state.players.ai;
    const foreignMap = ai.archiveForeignOwners ?? {};
    let worthTaking: boolean;
    if (profile.isEliteOrHigher) {
      const myCards = ai.archive.filter((c) => (foreignMap[c.uid] ?? c.owner) === 'ai');
      const foreignCards = ai.archive.length - myCards.length;
      const matchesActive = myCards.some((c) => isHouseActive(state, c.card.houseId));
      const hasLethalKeyCheat =
        profile.isBoss &&
        myCards.some((c) => isHouseActive(state, c.card.houseId) && KEY_CHEAT_CARDS.has(c.card.number));
      worthTaking =
        hasLethalKeyCheat ||
        (matchesActive && myCards.length >= foreignCards) ||
        myCards.length >= 3;
    } else {
      worthTaking = ai.archive.length >= 2 || ai.archive.some((c) => isHouseActive(state, c.card.houseId));
    }
    resolveArchiveChoice(state, worthTaking);
    return true;
  }

  if (state.phase !== 'main') return false;
  const ai = state.players.ai;

  // 1. Activate ready active-house (or Omni) artifacts first
  for (const art of ai.artifacts) {
    if (!canUseArtifact(state, 'ai', art)) continue;
    // Never waste 231 史诗任务 before playing 7 Sanctum cards this turn!
    if (art.card.number === '231' && ai.sanctumCardsPlayedThisTurn < 7) continue;
    if (useArtifactAction(state, 'ai', art.uid)) return true;
  }

  // 2. Play eligible active-house hand cards
  const playableHand = ai.hand.filter((c) => canPlayHandCard(state, 'ai', c));
  if (playableHand.length > 0) {
    // Filter out wasteful key-cheat casts for elite/boss when they cannot forge yet
    const sensibleHand = profile.isEliteOrHigher
      ? playableHand.filter((c) => {
          if (c.card.number === '325' || c.card.number === '166' || c.card.number === '273') {
            return canPlayKeyCheatMeaningfullyNow(state, c);
          }
          return true;
        })
      : playableHand;

    if (sensibleHand.length > 0) {
      sensibleHand.sort((a, b) => {
        const rank = (inst: CardInstance) => {
          const num = inst.card.number;
          const type = inst.card.type;
          // Boss: execute lethal key-cheat immediately once affordable!
          if (profile.isBoss && KEY_CHEAT_CARDS.has(num) && canPlayKeyCheatMeaningfullyNow(state, inst)) {
            return -1;
          }
          // Setup buffs first (满月 / 软着陆 / 图书馆通行证)
          if (num === '323' || num === '177' || num === '115') return 0;
          // Delay 349 乔塔·哈兹利 until amber cards are played if we're close to forging
          if (profile.isEliteOrHigher && num === '349' && !canPlayKeyCheatMeaningfullyNow(state, inst)) return 5;
          if (type === '神器') return 1;
          if (type === '生物') return 2;
          if (type === '行动') return 3;
          return 4;
        };
        const rDiff = rank(a) - rank(b);
        if (rDiff !== 0) return rDiff;
        return b.card.amber - a.card.amber;
      });

      for (const pick of sensibleHand) {
        const flank = chooseSmartFlank(state, pick, profile);
        if (playHandCard(state, 'ai', pick.uid, flank)) return true;
      }
    }
  }

  // 3. Use ready active-house creatures (remove stun, action ability, smart fight, or reap)
  for (const cr of ai.battleline) {
    if (!canUseCreature(state, 'ai', cr)) continue;
    if (cr.stunned) {
      if (reapWithCreature(state, 'ai', cr.uid)) return true;
      continue;
    }
    if (creatureHasActionAbility(cr) && canCreatureReapOrAction(state, 'ai', cr)) {
      if (useCreatureAction(state, 'ai', cr.uid)) return true;
    }
    if (canCreatureFight(state, 'ai', cr)) {
      const fightTarget = chooseBestFightTarget(state, cr);
      if (fightTarget && fightWithCreature(state, 'ai', cr.uid, fightTarget.uid)) {
        return true;
      }
    }
    if (canCreatureReapOrAction(state, 'ai', cr)) {
      if (reapWithCreature(state, 'ai', cr.uid)) return true;
    }
  }

  // 4. Elite & Boss: discard unplayable active-house dead cards to cycle deck (or trigger 354 巨型树懒 / 044 抛石巨人!)
  if (profile.isEliteOrHigher) {
    // 4a. If 354 巨型树懒 is ready on board and hasn't unlocked yet, discard lowest-value Untamed card to reap 3A!
    const hasReadySloth =
      !ai.discardedUntamedThisTurn &&
      ai.battleline.some((c) => c.card.number === '354' && !c.exhausted && !c.stunned);
    if (hasReadySloth) {
      const untamedDiscardable = ai.hand
        .filter((c) => c.card.houseId === 'untamed' && canDiscardHandCard(state, 'ai', c))
        .sort((a, b) => scoreCardInstanceValue(a) - scoreCardInstanceValue(b));
      if (untamedDiscardable.length > 0 && discardHandCard(state, 'ai', untamedDiscardable[0]!.uid)) {
        return true;
      }
    }

    // 4b. Discard genuinely unplayable active-house dead cards (e.g. upgrades with no targets, blocked creatures/actions)
    const deadCards = ai.hand
      .filter((c) => {
        if (!canDiscardHandCard(state, 'ai', c)) return false;
        if (canPlayHandCard(state, 'ai', c)) return false;
        // Never waste turns discarding cards that only paused due to Rule of Six (6/6)
        if (!canSatisfyRuleOfSix(state, c.card.name)) return false;
        // Don't throw away key-cheats we're saving unless hand is clogged
        if (KEY_CHEAT_CARDS.has(c.card.number) && ai.hand.length < 5) return false;
        return true;
      })
      .sort((a, b) => scoreCardInstanceValue(a) - scoreCardInstanceValue(b));

    if (deadCards.length > 0 && discardHandCard(state, 'ai', deadCards[0]!.uid)) {
      return true;
    }
  }

  // 5. End AI turn
  endTurn(state);
  return false;
}
