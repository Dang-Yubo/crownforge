import type { HouseId } from '../shared/keyforge-cards.ts';
import {
  canCreatureFight,
  canCreatureReapOrAction,
  canPlayHandCard,
  canUseArtifact,
  canUseCreature,
  chooseHouse,
  creatureHasActionAbility,
  creatureKeywords,
  endTurn,
  fightWithCreature,
  getCreaturePower,
  getEligibleFightTargets,
  getEligibleHousesToChoose,
  getRemainingArmor,
  isInCheck,
  playHandCard,
  reapWithCreature,
  resolveArchiveChoice,
  useArtifactAction,
  useCreatureAction,
} from './battle-engine.ts';
import type { BattleState, CreatureInPlay } from './battle-types.ts';

function chooseBestHouseForAi(state: BattleState): HouseId {
  const ai = state.players.ai;
  const player = state.players.player;
  const playerInCheck = isInCheck(state, 'player');
  const eligible = getEligibleHousesToChoose(state, 'ai');

  let bestHouse = eligible[0] ?? ai.houses[0];
  let bestScore = -1;

  for (const h of eligible) {
    let score = 0;
    const handCards = ai.hand.filter((c) => c.card.houseId === h);
    const readyCreatures = ai.battleline.filter((c) => c.card.houseId === h && !c.exhausted);
    const readyArtifacts = ai.artifacts.filter((a) => a.card.houseId === h && !a.exhausted);

    score += handCards.length * 3.0;
    for (const c of handCards) {
      score += c.card.amber * 2.2;
      if (c.card.type === '生物') score += 1.4;
      if (playerInCheck && ['005', '075', '217', '267', '275', '283', '165', '030'].includes(c.card.number)) {
        score += 5.5;
      }
    }
    score += readyCreatures.length * 3.2;
    score += readyArtifacts.length * 1.8;

    // Slight tie-break if player has juicy creatures to fight or Æmber to steal
    if (player.amber >= 3 && h === 'shadows') score += 1.5;

    if (score > bestScore) {
      bestScore = score;
      bestHouse = h;
    }
  }
  return bestHouse;
}

function chooseBestFightTarget(state: BattleState, attacker: CreatureInPlay): CreatureInPlay | null {
  const targets = getEligibleFightTargets(state, 'ai', attacker);
  if (targets.length === 0) return null;

  const atkPow = getCreaturePower(state, 'ai', attacker);
  const atkKw = creatureKeywords(attacker);
  const atkRemainingHp = Math.max(1, atkPow - attacker.damage + getRemainingArmor(state, 'ai', attacker));

  let best: CreatureInPlay | null = null;
  let bestVal = -999;

  for (const t of targets) {
    const tPow = getCreaturePower(state, 'player', t);
    const tKw = creatureKeywords(t);
    const tArmor = getRemainingArmor(state, 'player', t);
    const tEffHp = Math.max(1, tPow - t.damage);

    // Skip elusive target if it would dodge completely unless we just want to strip elusive
    if (tKw.elusive && !t.elusiveUsedThisTurn) {
      const val = -2;
      if (val > bestVal) { bestVal = val; best = t; }
      continue;
    }

    const totalOutDmg = atkKw.assault + atkPow;
    const netDmg = Math.max(0, totalOutDmg - tArmor);
    const killsTarget = netDmg >= tEffHp || (atkKw.poison && netDmg > 0);
    const incomingDmg = atkKw.skirmish ? tKw.hazardous : tPow + tKw.hazardous;
    const attackerDies = incomingDmg >= atkRemainingHp;

    let val = 0;
    if (killsTarget) val += 5 + tPow * 0.6 + t.capturedAmber * 3;
    else val += netDmg * 0.8;

    if (attackerDies) val -= (atkPow * 0.9 + attacker.capturedAmber * 3.5);
    if (attacker.card.number === '035' && !attackerDies) val += 2.5; // 猎头者 Fight +1A
    if ((attacker.card.number === '136' || attacker.card.number === '314') && state.players.player.amber > 0) val += 3.5;

    if (val > bestVal) {
      bestVal = val;
      best = t;
    }
  }

  // Only fight if it's genuinely profitable; otherwise prefer Reaping for Æmber!
  return bestVal >= 3.0 ? best : null;
}

/**
 * Executes exactly ONE atomic step of the AI's turn.
 * Returns `true` if the AI still has more actions to take on its turn, `false` when the turn ends or game is over.
 */
export function performOneAiStep(state: BattleState): boolean {
  if (state.phase === 'game-over' || state.activeSide !== 'ai') return false;

  if (state.phase === 'choose-house') {
    const house = chooseBestHouseForAi(state);
    chooseHouse(state, house);
    return true;
  }

  if (state.phase === 'archive-choice') {
    const ai = state.players.ai;
    // Take archived cards when >= 2 or if at least one matches active house
    const worthTaking = ai.archive.length >= 2 || ai.archive.some((c) => c.card.houseId === state.activeHouse);
    resolveArchiveChoice(state, worthTaking);
    return true;
  }

  if (state.phase !== 'main') return false;
  const ai = state.players.ai;

  // 1. Activate ready active-house artifacts first (e.g. 水晶蜂城, 喋语图书馆, 碎梦鞭梢)
  for (const art of ai.artifacts) {
    if (canUseArtifact(state, 'ai', art)) {
      useArtifactAction(state, 'ai', art.uid);
      return true;
    }
  }

  // 2. Play eligible active-house hand cards (prefer cards that give Æmber / creatures / actions)
  const playableHand = ai.hand.filter((c) => canPlayHandCard(state, 'ai', c));
  if (playableHand.length > 0) {
    // Play buffs like 满月 / 软着陆 first, then creatures, then actions, then upgrades
    playableHand.sort((a, b) => {
      const rank = (num: string, type: string) => {
        if (num === '323' || num === '177') return 0;
        if (type === '神器') return 1;
        if (type === '生物') return 2;
        if (type === '行动') return 3;
        return 4;
      };
      return rank(a.card.number, a.card.type) - rank(b.card.number, b.card.type);
    });
    const pick = playableHand[0]!;
    const flank = ai.battleline.length % 2 === 0 ? 'right' : 'left';
    playHandCard(state, 'ai', pick.uid, flank);
    return true;
  }

  // 3. Use ready active-house creatures (remove stun, action steal, smart fight, or reap)
  for (const cr of ai.battleline) {
    if (!canUseCreature(state, 'ai', cr)) continue;
    if (cr.stunned) {
      reapWithCreature(state, 'ai', cr.uid);
      return true;
    }
    if (creatureHasActionAbility(cr) && canCreatureReapOrAction(state, 'ai', cr)) {
      useCreatureAction(state, 'ai', cr.uid);
      return true;
    }
    if (canCreatureFight(state, 'ai', cr)) {
      const fightTarget = chooseBestFightTarget(state, cr);
      if (fightTarget) {
        fightWithCreature(state, 'ai', cr.uid, fightTarget.uid);
        return true;
      }
    }
    if (canCreatureReapOrAction(state, 'ai', cr)) {
      reapWithCreature(state, 'ai', cr.uid);
      return true;
    }
  }

  // 4. End AI turn
  endTurn(state);
  return false;
}
