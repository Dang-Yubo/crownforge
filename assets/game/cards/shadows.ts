import type { CreatureInPlay } from '../battle-types.ts';
import type { CardHandler } from './card-api.ts';

/** Complete implementations for ALL 52 Shadows cards (267–318). */
export const SHADOWS_HANDLERS: Record<string, CardHandler> = {
  // 267 诱导消费（勘误+FAQ）: 打出：如果你对手的琥魄多于你，你窃取1琥魄。如果你对手的琥魄仍然多于你，重复此前的效果。（最多触发2次，共窃取至多2琥珀！）
  '267': {
    onPlay(api, state, side) {
      const opp = state.players[api.otherSide(side)];
      const p = state.players[side];
      let total = 0;
      if (opp.amber > p.amber) {
        total += api.stealAmber(state, side, 1);
        if (opp.amber > p.amber) {
          total += api.stealAmber(state, side, 1);
        }
      }
      if (total > 0) api.addLog(state, side, `「诱导消费」窃取了 ${total} 琥珀（勘误版至多触发 2 次）！`, 'amber');
    },
  },

  // 268 诡雷陷阱: 打出：对1个不在侧翼的生物造成4点伤害并溅射2点伤害。
  '268': {
    onPlay(api, state, side, ctx) {
      const nonFlank: CreatureInPlay[] = [];
      for (const s of ['player', 'ai'] as const) {
        const bl = state.players[s].battleline;
        bl.forEach((cr, i) => { if (!api.isOnFlank(bl, i)) nonFlank.push(cr); });
      }
      if (nonFlank.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, nonFlank, '268', 'booby', '选择「诡雷陷阱」的非侧翼主目标（4伤并溅射2伤）');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (!f) return;
      const nbs = api.getNeighbors(state.players[f.side].battleline, f.creature);
      api.dealDamage(state, f.side, f.creature, 4, { killerSide: side });
      for (const nb of nbs) {
        if (state.players[f.side].battleline.includes(nb)) api.dealDamage(state, f.side, nb, 2, { killerSide: side });
      }
    },
  },

  // 269 终结一击: 打出：摧毁1个受到伤害的生物。如果你这么做，你窃取1琥魄。
  '269': {
    onPlay(api, state, side, ctx) {
      const wounded = api.allCreatures(state).filter((c) => c.damage > 0);
      if (wounded.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, wounded, '269', 'finish', '选择「终结一击」要摧毁的受伤生物（并窃取 1 琥珀）');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) {
        api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
        api.stealAmber(state, side, 1);
      }
    },
  },

  // 270 天降贼手: 打出：如果你的对手拥有正好1琥魄，将其窃取。
  '270': {
    onPlay(api, state, side) {
      if (state.players[api.otherSide(side)].amber === 1) api.stealAmber(state, side, 1);
    },
  },

  // 271 隐藏储室: 打出：归档1张卡牌。
  '271': {
    onPlay(api, state, side, ctx) {
      const hand = state.players[side].hand;
      if (hand.length > 0) api.promptHand(state, side, ctx.sourceUid, ctx.card.name, hand, '271', 'stash', '选择 1 张手牌通过「隐藏储室」归档');
    },
    onResolvePending(api, state, side, _p, choice) {
      api.archiveCardFromHand(state, side, choice);
    },
  },

  // 272 帝国叛徒: 打出：查看你对手的手牌。你可以选择并清除其中的1张圣堂卡牌。
  '272': {
    onPlay(api, state, side, ctx) {
      const oppSide = api.otherSide(side);
      const opp = state.players[oppSide];
      const sanctumCards = opp.hand.filter((c) => c.card.houseId === 'sanctum');
      const allNames = opp.hand.map((c) => `「${c.card.name}」`).join('、');
      api.addLog(state, side, `「帝国叛徒」查看了${api.sideLabel(oppSide)}手牌（${opp.hand.length}张）：${allNames || '无'}`, 'info');
      if (sanctumCards.length > 0) {
        const first = sanctumCards[0]!;
        api.promptBinary(state, side, ctx.sourceUid, ctx.card.name, [`清除「${first.card.name}」`, '不清除'], '272', 'traitor', `「帝国叛徒」发现圣堂牌「${first.card.name}」，是否将其清除？`, { uid: first.uid });
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      if (choice !== '0') return;
      const oppSide = api.otherSide(side);
      const opp = state.players[oppSide];
      const uid = String(pending.extra?.uid ?? '');
      const idx = opp.hand.findIndex((c) => c.uid === uid);
      if (idx >= 0) {
        const [purged] = opp.hand.splice(idx, 1);
        if (purged) {
          opp.purged.push(purged);
          api.addLog(state, side, `「帝国叛徒」清除了${api.sideLabel(oppSide)}手牌中的圣堂牌「${purged.card.name}」！`, 'info');
        }
      }
    },
  },

  // 273 黑暗钥匙: 打出：以当前费用+6琥魄锻造1把钥匙。如果你的对手没有琥魄，改为以当前费用+2琥魄锻造1把钥匙。
  '273': {
    onPlay(api, state, side) {
      const p = state.players[side];
      const opp = state.players[api.otherSide(side)];
      const cost = api.getForgeCost(state, side) + (opp.amber === 0 ? 2 : 6);
      if (p.amber >= cost && p.crowns < api.getCrownsToWin(state, side)) {
        api.forgeKeyNow(state, side, cost, '「黑暗钥匙」');
      } else {
        api.addLog(state, side, `「黑暗钥匙」需要 ${cost} 琥珀才能立刻熔铸（当前 ${p.amber}）。`, 'info');
      }
    },
  },

  // 274 入眠时间: 打出：将2个敌方生物返回其所有者的手牌。
  '274': {
    onPlay(api, state, side, ctx) {
      const oppBl = state.players[api.otherSide(side)].battleline;
      if (oppBl.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, oppBl, '274', 'lights-1', '「入眠时间」(1/2)：选择第 1 个返回手牌的敌方生物');
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.removeCreature(state, f.side, f.creature, 'hand');
      if (pending.effectKey === 'lights-1') {
        const oppBl = state.players[api.otherSide(side)].battleline;
        if (oppBl.length > 0) {
          api.promptCreature(state, side, pending.sourceUid, pending.sourceName, oppBl, '274', 'lights-2', '「入眠时间」(2/2)：选择第 2 个返回手牌的敌方生物');
        }
      }
    },
  },

  // 275 瘴气: 打出：你的对手下个回合跳过“锻造钥匙”阶段。
  '275': {
    onPlay(api, state, side) {
      const oppSide = api.otherSide(side);
      state.players[oppSide].skipForgeNextTurn = true;
      api.addLog(state, side, `「瘴气」笼罩！${api.sideLabel(oppSide)}下回合将跳过熔铸王冠碎片阶段！`, 'forge');
    },
  },

  // 276 神经爆流: 打出：窃取1琥魄。如果你这么做，对1个生物造成2点伤害。
  '276': {
    onPlay(api, state, side, ctx) {
      const stolen = api.stealAmber(state, side, 1);
      if (stolen > 0) {
        const all = api.allCreatures(state);
        if (all.length > 0) api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, all, '276', 'nerve', '选择「神经爆流」造成 2 点伤害的生物');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.dealDamage(state, f.side, f.creature, 2, { killerSide: side });
    },
  },

  // 277 最后一票: 打出：清除所有友方暗影生物。每有1个以此方式清除的生物，你窃取1琥魄。
  '277': {
    onPlay(api, state, side) {
      const shadows = state.players[side].battleline.filter((c) => c.card.houseId === 'shadows');
      for (const cr of shadows) api.purgeCreature(state, side, cr);
      if (shadows.length > 0) {
        api.stealAmber(state, side, shadows.length);
        api.addLog(state, side, `「最后一票」清除了 ${shadows.length} 个友方暗影生物！`, 'amber');
      }
    },
  },

  // 278 地下密牢: 打出：清除1个力量最高为3的生物。
  '278': {
    onPlay(api, state, side, ctx) {
      const weak = api.allCreatures(state).filter((c) => {
        const f = api.findCreature(state, c.uid);
        return f ? api.getCreaturePower(state, f.side, f.creature) <= 3 : false;
      });
      if (weak.length > 0) api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, weak, '278', 'oubliette', '选择「地下密牢」要清除的力量 ≤ 3 的生物');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) {
        api.purgeCreature(state, f.side, f.creature);
        api.addLog(state, side, `「地下密牢」永久清除了「${f.creature.card.name}」！`, 'combat');
      }
    },
  },

  // 279 牺牲棋子: 打出：牺牲1个友方生物。如果你这么做，对2个生物各造成3点伤害。
  '279': {
    onPlay(api, state, side, ctx) {
      const myBl = state.players[side].battleline;
      if (myBl.length > 0) api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, myBl, '279', 'pawn-sac', '「牺牲棋子」：选择要牺牲的友方生物');
    },
    onResolvePending(api, state, side, pending, choice) {
      if (pending.effectKey === 'pawn-sac') {
        const f = api.findCreature(state, choice);
        if (!f || f.side !== side) return;
        api.removeCreature(state, side, f.creature, 'discard', { killerSide: side });
        const all = api.allCreatures(state);
        if (all.length > 0) api.promptCreature(state, side, pending.sourceUid, pending.sourceName, all, '279', 'pawn-d1', '「牺牲棋子」(1/2)：选择第 1 个造成 3 点伤害的目标');
      } else if (pending.effectKey === 'pawn-d1') {
        const f = api.findCreature(state, choice);
        if (f) api.dealDamage(state, f.side, f.creature, 3, { killerSide: side });
        const others = api.allCreatures(state).filter((c) => c.uid !== choice);
        if (others.length > 0) api.promptCreature(state, side, pending.sourceUid, pending.sourceName, others, '279', 'pawn-d2', '「牺牲棋子」(2/2)：选择第 2 个造成 3 点伤害的目标');
      } else if (pending.effectKey === 'pawn-d2') {
        const f = api.findCreature(state, choice);
        if (f) api.dealDamage(state, f.side, f.creature, 3, { killerSide: side });
      }
    },
  },

  // 280 剧毒波动: 打出：对每个生物造成2点伤害。
  '280': {
    onPlay(api, state, side) {
      api.addLog(state, side, '「剧毒波动」席卷全场，对每个生物造成 2 点伤害！', 'combat');
      for (const cr of api.allCreatures(state)) {
        const f = api.findCreature(state, cr.uid);
        if (f) api.dealDamage(state, f.side, f.creature, 2, { killerSide: side });
      }
    },
  },

  // 281 无情低语: 打出：对1个生物造成2点伤害。如果本次伤害摧毁了该生物，你窃取1琥魄。
  '281': {
    onPlay(api, state, side, ctx) {
      const all = api.allCreatures(state);
      if (all.length > 0) api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, all, '281', 'whispers', '选择「无情低语」造成 2 点伤害的目标生物（击杀窃取 1 琥珀）');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (!f) return;
      const res = api.dealDamage(state, f.side, f.creature, 2, { killerSide: side });
      if (res.destroyed) api.stealAmber(state, side, 1);
    },
  },

  // 282 例行工作: 打出：窃取1琥魄。随后，你弃牌堆中每有1张例行工作，你窃取1琥魄。
  '282': {
    onPlay(api, state, side) {
      // Note: action card enters discard after resolve, so existing copies in discard count directly
      const prevCopies = state.players[side].discard.filter((c) => c.card.number === '282').length;
      api.stealAmber(state, side, 1 + prevCopies);
    },
  },

  // 283 防不胜防: 打出：窃取你对手6个以外的所有琥魄。
  '283': {
    onPlay(api, state, side) {
      const opp = state.players[api.otherSide(side)];
      if (opp.amber > 6) api.stealAmber(state, side, opp.amber - 6);
    },
  },

  // 284 藏宝地图: 打出：如果你本回合未打出过任何其他卡牌，你获得3琥魄。本回合剩余时间内，你无法打出卡牌。
  '284': {
    onPlay(api, state, side) {
      const p = state.players[side];
      if (p.cardsPlayedThisTurn <= 1) {
        api.gainAmber(state, side, 3, '「藏宝地图」首牌寻宝');
      }
      p.cantPlayMoreCardsThisTurn = true;
      api.addLog(state, side, '「藏宝地图」生效：本回合剩余时间内无法继续打出卡牌。', 'info');
    },
  },

  // 285 海关: 你的对手必须支付给你1琥魄才能打出1个神器。(Handled in canPlayHandCard / commitPlayHandCard)
  '285': { passive: true },

  // 286 闪避法印: 生物战斗前，弃掉其控制者牌库顶的1张卡牌。如果弃掉的卡牌属于当前势力，横置该生物，不产生效果。(Handled in fightWithCreature)
  '286': { passive: true },

  // 287 长线地雷: 万能：牺牲长线地雷。对每个不在侧翼的敌方生物造成3点伤害。
  '287': {
    hasOmni: true,
    onArtifactAction(api, state, side, art) {
      api.removeArtifact(state, side, art, 'discard');
      const oppSide = api.otherSide(side);
      const oppBl = [...state.players[oppSide].battleline];
      const targets = oppBl.filter((_c, i) => !api.isOnFlank(oppBl, i));
      api.addLog(state, side, `${api.sideLabel(side)}引爆「长线地雷」，对 ${targets.length} 个非侧翼敌方生物造成 3 点伤害！`, 'combat');
      for (const cr of targets) api.dealDamage(state, oppSide, cr, 3, { killerSide: side });
    },
  },

  // 288 总体规划: 打出：将你手牌中1张卡牌正面朝下置于总体规划下。万能：打出总体规划下的卡牌。牺牲总体规划。
  '288': {
    hasOmni: true,
    onPlay(api, state, side, ctx) {
      const hand = state.players[side].hand;
      if (hand.length > 0 && ctx.artifact) {
        api.promptHand(state, side, ctx.artifact.uid, ctx.card.name, hand, '288', 'plan-store', '「总体规划」：选择 1 张手牌藏匿于神器下方');
      }
    },
    onArtifactAction(api, state, side, art) {
      const stored = art.storedCards ?? [];
      api.removeArtifact(state, side, art, 'discard');
      const card = stored[0];
      if (card) {
        const played = api.playCardDirectly(state, side, card, { free: true });
        if (played) {
          api.addLog(state, side, `「总体规划」揭晓！直接打出藏匿牌「${card.card.name}」！`, 'info');
        } else {
          state.players[card.owner].discard.push(card);
        }
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const p = state.players[side];
      const af = api.findArtifact(state, pending.sourceUid);
      const idx = p.hand.findIndex((c) => c.uid === choice);
      if (af && idx >= 0) {
        const [inst] = p.hand.splice(idx, 1);
        if (inst) {
          af.artifact.storedCards = [inst];
          api.addLog(state, side, '「总体规划」已将 1 张手牌面朝下藏匿于下方！', 'info');
        }
      }
    },
  },

  // 289 安全场所: 锻造钥匙时，你可以花费安全场所上的琥魄。行动：将1琥魄从你池中移动到安全场所上。
  '289': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      const p = state.players[side];
      if (p.amber > 0) {
        p.amber -= 1;
        art.amberOnCard = (art.amberOnCard ?? 0) + 1;
        api.emitArtifactAmberStore(state, side, art.uid, 1);
        api.addLog(state, side, `「安全场所」存入 1 琥珀（当前共 ${art.amberOnCard} 琥珀，可用于熔铸）。`, 'amber');
      }
    },
  },

  // 290 探索者刺针: 行动：对1个生物造成1点伤害。如果本次伤害摧毁了该生物，你获得1琥魄。
  '290': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      const all = api.allCreatures(state);
      if (all.length > 0) api.promptCreature(state, side, art.uid, art.card.name, all, '290', 'needle', '选择「探索者刺针」造成 1 点伤害的目标生物（击杀 +1 琥珀）');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (!f) return;
      const res = api.dealDamage(state, f.side, f.creature, 1, { killerSide: side });
      if (res.destroyed) api.gainAmber(state, side, 1, '「探索者刺针」击杀奖励');
    },
  },

  // 291 骷髅钥匙: 行动：1个友方生物抢占1琥魄。
  '291': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      const myBl = state.players[side].battleline;
      if (myBl.length > 0) api.promptCreature(state, side, art.uid, art.card.name, myBl, '291', 'skel-cap', '选择「骷髅钥匙」抢占 1 琥珀的友方生物');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f && f.side === side) api.captureAmber(state, side, f.creature, 1);
    },
  },

  // 292 特别快递: 万能：牺牲特别快递。对1个侧翼生物造成3点伤害。如果本次伤害摧毁了该生物，将其清除。
  '292': {
    hasOmni: true,
    onArtifactAction(api, state, side, art) {
      api.removeArtifact(state, side, art, 'discard');
      const flanks: CreatureInPlay[] = [];
      for (const s of ['player', 'ai'] as const) {
        const bl = state.players[s].battleline;
        bl.forEach((cr, i) => { if (api.isOnFlank(bl, i)) flanks.push(cr); });
      }
      if (flanks.length > 0) api.promptCreature(state, side, art.uid, art.card.name, flanks, '292', 'delivery', '选择「特别快递」造成 3 点伤害的侧翼生物（击杀则清除）');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.dealDamage(state, f.side, f.creature, 3, { purgeIfDestroyed: true, killerSide: side });
    },
  },

  // 293 速度法印: 每回合第一个打出的生物以重整状态入场。(Handled in commitPlayHandCard)
  '293': { passive: true },

  // 294 隐蔽之槌: 行动：你的对手弃掉1张随机手牌。
  '294': {
    hasAction: true,
    onArtifactAction(api, state, side) {
      api.discardRandomHandCard(state, api.otherSide(side));
    },
  },

  // 295 毒刺号: 跳过你的“锻造钥匙”阶段。锻造钥匙时，你得到所有你对手花费的琥魄。行动：牺牲毒刺号。(Passive in forgeKeyNow)
  '295': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      api.removeArtifact(state, side, art, 'discard');
      api.addLog(state, side, `${api.sideLabel(side)}主动牺牲了「毒刺号」！`, 'info');
    },
  },

  // 296 丧财鬼分妮: 摧毁：将丧财鬼分妮返回你的手牌。
  '296': {
    onDestroyed(api, state, ownerSide, cr) {
      const idx = state.players[ownerSide].battleline.indexOf(cr);
      if (idx >= 0) {
        state.players[ownerSide].battleline.splice(idx, 1);
        if (cr.capturedAmber > 0) { state.players[api.otherSide(ownerSide)].amber += cr.capturedAmber; cr.capturedAmber = 0; }
        for (const up of cr.upgrades) state.players[up.owner].discard.push({ uid: up.uid, card: up.card, owner: up.owner });
        state.players[cr.owner].hand.push({ uid: cr.uid, card: cr.card, owner: cr.owner });
        api.addLog(state, ownerSide, '「丧财鬼分妮」溜回了手牌！', 'info');
        return true;
      }
      return false;
    },
  },

  // 297 子弹之眼: 遁行。收获：摧毁1个侧翼生物。
  '297': {
    onReap(api, state, side, cr) {
      const flanks: CreatureInPlay[] = [];
      for (const s of ['player', 'ai'] as const) {
        const bl = state.players[s].battleline;
        bl.forEach((c, i) => { if (api.isOnFlank(bl, i)) flanks.push(c); });
      }
      if (flanks.length > 0) api.promptCreature(state, side, cr.uid, cr.card.name, flanks, '297', 'bulleteye', '选择「子弹之眼」要摧毁的侧翼生物');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
    },
  },

  // 298 卡洛·幻影: 遁行。游击。每次你打出1个神器，窃取1琥魄。(Handled in commitPlayHandCard)
  '298': { passive: true },

  // 299 餐会间谍大师: 遁行。万能：选择1个友方生物。你本回合可以使用该生物。
  '299': {
    hasOmni: true,
    onCreatureAction(api, state, side, cr) {
      const ready = state.players[side].battleline.filter((c) => !c.exhausted && c.uid !== cr.uid);
      if (ready.length > 0) api.promptCreature(state, side, cr.uid, cr.card.name, ready, '299', 'spymaster', '选择「餐会间谍大师」解锁本回合跨势力使用的友方生物');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f && f.side === side) {
        f.creature.tempUsableThisTurn = true;
        api.addLog(state, side, `「餐会间谍大师」解锁了「${f.creature.card.name}」，本回合可使用！`, 'info');
      }
    },
  },

  // 300 费金: 遁行。收获：将场上或你弃牌堆中的1个贼童返回你的手牌。
  '300': {
    onReap(api, state, side) {
      const p = state.players[side];
      const dIdx = p.discard.findIndex((c) => c.card.number === '315');
      if (dIdx >= 0) {
        const [u] = p.discard.splice(dIdx, 1);
        if (u) { p.hand.push(u); api.addLog(state, side, '「费金」从弃牌堆召回了「贼童」！', 'info'); return; }
      }
      const onBoard = p.battleline.find((c) => c.card.number === '315');
      if (onBoard) {
        api.removeCreature(state, side, onBoard, 'hand');
        api.addLog(state, side, '「费金」将场上的「贼童」收回手牌！', 'info');
      }
    },
  },

  // 301 环节毒蛇: 游击。剧毒。(Handled in creatureKeywords)
  '301': { passive: true },

  // 302 小刀麦克: 遁行。可跨势力使用。行动：对1个生物造成1点伤害。如果本次伤害摧毁了该生物，你获得1琥魄。
  '302': {
    hasAction: true,
    onCreatureAction(api, state, side, cr) {
      const all = api.allCreatures(state);
      if (all.length > 0) api.promptCreature(state, side, cr.uid, cr.card.name, all, '302', 'mack', '选择「小刀麦克」造成 1 点伤害的生物（击杀 +1 琥珀）');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (!f) return;
      const res = api.dealDamage(state, f.side, f.creature, 1, { killerSide: side });
      if (res.destroyed) api.gainAmber(state, side, 1, '「小刀麦克」击杀奖励');
    },
  },

  // 303 老鼠麦格达（勘误）: 遁行。打出：窃取2琥魄。如果老鼠麦格达离场，你的对手窃取2琥魄。
  '303': {
    onPlay(api, state, side) { api.stealAmber(state, side, 2); },
    onLeavesPlay(api, state, ownerSide) {
      api.stealAmber(state, api.otherSide(ownerSide), 2);
      api.addLog(state, ownerSide, '「老鼠麦格达」离场反水，对手窃回 2 琥珀！', 'amber');
    },
  },

  // 304 月咒者: 游击。剧毒。战斗：窃取1琥魄。
  '304': {
    onFight(api, state, attackerSide) { api.stealAmber(state, attackerSide, 1); },
  },

  // 305 联结者: 遁行。收获：使用1个对手的神器，如同它是你的神器。
  '305': {
    onReap(api, state, side, cr) {
      const oppArts = state.players[api.otherSide(side)].artifacts;
      if (oppArts.length > 0) api.promptArtifact(state, side, cr.uid, cr.card.name, oppArts, '305', 'nexus', '选择「联结者」要借用的敌方神器');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findArtifact(state, choice);
      if (f) api.useArtifactAsController(state, side, f.side, f.artifact);
    },
  },

  // 306 窃贼诺迪: 遁行。行动：窃取1琥魄。
  '306': {
    hasAction: true,
    onCreatureAction(api, state, side, cr) {
      const stolen = api.stealAmber(state, side, 1);
      if (stolen === 0) api.addLog(state, side, `「${cr.card.name}」使用行动，但${api.sideLabel(api.otherSide(side))}池中没有琥珀可窃取。`, 'info');
    },
  },

  // 307 老布鲁诺: 遁行。打出：抢占3琥魄。
  '307': {
    onPlay(api, state, side, ctx) {
      if (ctx.creature) api.captureAmber(state, side, ctx.creature, 3);
    },
  },

  // 308 闪避者: 战斗：窃取1琥魄。
  '308': {
    onFight(api, state, attackerSide) { api.stealAmber(state, attackerSide, 1); },
  },

  // 309 销赃者塞尔温: 战斗/收获：将1琥魄从你的1张卡牌上移动到你的池中。
  '309': {
    onFight(api, state, side) {
      const p = state.players[side];
      const crWithAmber = p.battleline.find((c) => c.capturedAmber > 0);
      if (crWithAmber) {
        crWithAmber.capturedAmber -= 1;
        p.amber += 1;
        api.addLog(state, side, `「销赃者塞尔温」将「${crWithAmber.card.name}」上的 1 琥珀转入${api.sideLabel(side)}池中！`, 'amber');
        return;
      }
      const artWithAmber = p.artifacts.find((a) => (a.amberOnCard ?? 0) > 0);
      if (artWithAmber && artWithAmber.amberOnCard) {
        artWithAmber.amberOnCard -= 1;
        p.amber += 1;
        api.addLog(state, side, `「销赃者塞尔温」将「${artWithAmber.card.name}」上的 1 琥珀转入池中！`, 'amber');
      }
    },
    onReap(api, state, side, cr) { SHADOWS_HANDLERS['309']!.onFight!(api, state, side, cr, cr); },
  },

  // 310 自我之影: 战斗时不造成伤害。非鬼灵的相邻生物受到伤害时改为自我之影受到伤害。(Handled in fight & dealDamage)
  '310': { passive: true },

  // 311 银齿: 以重整状态入场。(Handled in commitPlayHandCard)
  '311': { passive: true },

  // 312 微笑的露丝: 遁行。收获：如果你本回合锻造过钥匙，控制1个敌方侧翼生物。
  '312': {
    onReap(api, state, side, cr) {
      if (!state.players[side].forgedKeyThisTurn) return;
      const oppBl = state.players[api.otherSide(side)].battleline;
      const flanks = oppBl.filter((_c, i) => api.isOnFlank(oppBl, i));
      if (flanks.length > 0) api.promptCreature(state, side, cr.uid, cr.card.name, flanks, '312', 'ruth', '选择「微笑的露丝」策反控制的敌方侧翼生物');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f && f.side !== side) {
        api.takeControlOfCreature(state, side, f.side, f.creature);
        api.addLog(state, side, `「微笑的露丝」夺取了「${f.creature.card.name}」的控制权！`, 'info');
      }
    },
  },

  // 313 蛇索贼手: 打出：控制1个敌方神器。你控制该神器时，如果不属于你3个势力中任何一个，视为其属于暗影势力。
  '313': {
    onPlay(api, state, side, ctx) {
      const oppArts = state.players[api.otherSide(side)].artifacts;
      if (oppArts.length > 0) api.promptArtifact(state, side, ctx.sourceUid, ctx.card.name, oppArts, '313', 'sneklifter', '选择「蛇索贼手」偷取控制的敌方神器');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findArtifact(state, choice);
      if (f && f.side !== side) {
        api.takeControlOfArtifact(state, side, f.side, f.artifact, true);
        api.addLog(state, side, `「蛇索贼手」偷取了敌方神器「${f.artifact.card.name}」！`, 'info');
      }
    },
  },

  // 314 本影: 游击。战斗：窃取1琥魄。
  '314': {
    onFight(api, state, attackerSide) { api.stealAmber(state, attackerSide, 1); },
  },

  // 315 贼童: 遁行。打出：窃取1琥魄。
  '315': {
    onPlay(api, state, side) { api.stealAmber(state, side, 1); },
  },

  // 316 黄昏行者: 本生物获得：“收获：窃取1琥魄。”
  '316': {
    onReap(api, state, side) { api.stealAmber(state, side, 1); },
  },

  // 317 隐身戒指: 本生物获得遁行和游击。(Handled in creatureKeywords)
  '317': { passive: true },

  // 318 静谧匕首: 本生物获得：“收获：对1个侧翼生物造成4点伤害。”
  '318': {
    onReap(api, state, side, cr) {
      const flanks: CreatureInPlay[] = [];
      for (const s of ['player', 'ai'] as const) {
        const bl = state.players[s].battleline;
        bl.forEach((c, i) => { if (api.isOnFlank(bl, i)) flanks.push(c); });
      }
      if (flanks.length > 0) api.promptCreature(state, side, cr.uid, '静谧匕首', flanks, '318', 'dagger', '选择「静谧匕首」造成 4 点伤害的侧翼生物');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.dealDamage(state, f.side, f.creature, 4, { killerSide: side });
    },
  },
};
