import type { HouseId } from '../../shared/keyforge-cards.ts';
import type { CardHandler } from './card-api.ts';

/** Complete implementations for ALL 52 Mars cards (160–211). */
export const MARS_HANDLERS: Record<string, CardHandler> = {
  // 160 氨气云雾: 打出：对每个生物造成3点伤害。
  '160': {
    onPlay(api, state, side) {
      api.addLog(state, side, '「氨气云雾」弥漫全场，对所有生物造成 3 点伤害！', 'combat');
      for (const cr of api.allCreatures(state)) {
        const f = api.findCreature(state, cr.uid);
        if (f) api.dealDamage(state, f.side, f.creature, 3, { killerSide: side });
      }
    },
  },

  // 161 战斗舰队: 打出：展示你手牌中任意数量的火星卡牌。每有1张以此方式展示的卡牌，抽取1张卡牌。
  '161': {
    onPlay(api, state, side) {
      const marsInHand = state.players[side].hand.filter((c) => c.card.houseId === 'mars').length;
      if (marsInHand > 0) {
        const drawn = api.drawCards(state, side, marsInHand);
        api.addLog(state, side, `「战斗舰队」展示了手牌中 ${marsInHand} 张火星牌，抽取了 ${drawn} 张卡牌！`, 'info');
      }
    },
  },

  // 162 深层探测: 打出：选择1个势力。展示你对手的手牌。弃掉所有以此方式展示的该势力生物。
  '162': {
    onPlay(api, state, side, ctx) {
      api.promptHouse(state, side, ctx.sourceUid, ctx.card.name, state.players[api.otherSide(side)].houses, '162', 'probe', '「深层探测」：选择 1 个势力，弃掉对手手牌中该势力的全部生物');
    },
    onResolvePending(api, state, side, _p, choice) {
      const opp = state.players[api.otherSide(side)];
      const h = choice as HouseId;
      const keep = [];
      let discarded = 0;
      for (const c of opp.hand) {
        if (c.card.houseId === h && c.card.type === '生物') {
          opp.discard.push(c);
          discarded += 1;
        } else {
          keep.push(c);
        }
      }
      opp.hand = keep;
      api.addLog(state, side, `「深层探测」检视敌方手牌，弃掉了 ${discarded} 张指定势力生物！`, 'info');
    },
  },

  // 163 电磁脉冲爆流: 打出：击晕所有火星生物和所有机器人生物。摧毁所有神器。
  '163': {
    onPlay(api, state, side) {
      let stunned = 0;
      for (const cr of api.allCreatures(state)) {
        if (cr.card.houseId === 'mars' || cr.card.traits.includes('机器人')) {
          cr.stunned = true;
          stunned += 1;
        }
      }
      let arts = 0;
      for (const s of ['player', 'ai'] as const) {
        for (const a of [...state.players[s].artifacts]) {
          api.removeArtifact(state, s, a, 'discard');
          arts += 1;
        }
      }
      api.addLog(state, side, `「电磁脉冲爆流」击晕了 ${stunned} 个火星/机器人生物，并摧毁了全部 ${arts} 个神器！`, 'combat');
    },
  },

  // 164 催眠律令: 打出：每有1个友方火星生物，选择1个敌方生物抢占其自己所在方的1琥魄。
  '164': {
    onPlay(api, state, side) {
      const oppSide = api.otherSide(side);
      const marsCnt = state.players[side].battleline.filter((c) => c.card.houseId === 'mars').length;
      const oppBl = state.players[oppSide].battleline;
      let total = 0;
      for (let i = 0; i < Math.min(marsCnt, oppBl.length); i++) {
        total += api.captureAmber(state, oppSide, oppBl[i]!, 1, oppSide);
      }
      api.addLog(state, side, `「催眠律令」令敌方生物自我抢占了 ${total} 琥珀！`, 'amber');
    },
  },

  // 165 放射性琥魄: 打出：如果你的对手拥有至少6琥魄，对每个敌方生物造成3点伤害。
  '165': {
    onPlay(api, state, side) {
      const oppSide = api.otherSide(side);
      if (state.players[oppSide].amber >= 6) {
        api.addLog(state, side, `「放射性琥魄」引爆，对每个${api.sideLabel(oppSide)}生物造成 3 点伤害！`, 'combat');
        for (const cr of [...state.players[oppSide].battleline]) {
          api.dealDamage(state, oppSide, cr, 3, { killerSide: side });
        }
      }
    },
  },

  // 166 定向诱拐: 打出：将所有火星生物返回其所有者的手牌。随后，你可以以当前费用+9琥魄锻造1把钥匙，你手牌中每有1张卡牌费用降低1琥魄。
  '166': {
    onPlay(api, state, side, ctx) {
      for (const s of ['player', 'ai'] as const) {
        for (const cr of state.players[s].battleline.filter((c) => c.card.houseId === 'mars')) {
          api.removeCreature(state, s, cr, 'hand');
        }
      }
      const p = state.players[side];
      const cost = Math.max(0, api.getForgeCost(state, side) + 9 - p.hand.length);
      if (p.amber >= cost && p.crowns < api.getCrownsToWin(state, side)) {
        api.promptBinary(state, side, ctx.sourceUid, ctx.card.name, [`消耗 ${cost} 琥珀立即熔铸`, '暂不熔铸'], '166', 'k-abduct', `「定向诱拐」已收回火星生物：是否消耗 ${cost} 琥珀立即熔铸 1 枚王冠碎片？`, { cost });
      } else {
        api.addLog(state, side, `「定向诱拐」收回全部火星生物（此时熔铸需 ${cost} 琥珀，当前 ${p.amber}）。`, 'info');
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      if (choice === '0') {
        const cost = Number(pending.extra?.cost ?? 6);
        api.forgeKeyNow(state, side, cost, '「定向诱拐」');
      }
    },
  },

  // 167 火星人猎犬: 打出：选择1个生物。每有1个受到伤害的生物，给予所选生物2个+1力量指示物。
  '167': {
    onPlay(api, state, side, ctx) {
      const all = api.allCreatures(state);
      if (all.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, all, '167', 'hounds', '选择「火星人猎犬」强化的目标生物');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (!f) return;
      const wounded = api.allCreatures(state).filter((c) => c.damage > 0).length;
      if (wounded > 0) {
        f.creature.powerCounters += wounded * 2;
        api.addLog(state, side, `「火星人猎犬」给予「${f.creature.card.name}」+${wounded * 2} 力量指示物！`, 'combat');
      }
    },
  },

  // 168 火星人帮倒忙: 打出：展示你的手牌。清除所有展示的非火星生物，每有1张以此方式清除的卡牌获得1琥魄。
  '168': {
    onPlay(api, state, side) {
      const p = state.players[side];
      const keep = [];
      let purged = 0;
      for (const c of p.hand) {
        if (c.card.type === '生物' && c.card.houseId !== 'mars') {
          p.purged.push(c);
          purged += 1;
        } else {
          keep.push(c);
        }
      }
      p.hand = keep;
      if (purged > 0) api.gainAmber(state, side, purged, '「火星人帮倒忙」清除手牌非火星生物');
    },
  },

  // 169 群体诱拐: 打出：将最多3个受到伤害的敌方生物放入你的档案。如果有任何这些生物离开你的档案，改为将它们放入其所有者的手牌。
  '169': {
    onPlay(api, state, side, ctx) {
      const oppSide = api.otherSide(side);
      const wounded = state.players[oppSide].battleline.filter((c) => c.damage > 0);
      if (wounded.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, wounded, '169', 'mass-abduct', '「群体诱拐」(最多 3 个)：选择放入归档区的受伤敌方生物（可随时结束）', {
          optional: true,
          skipLabel: '结束诱拐',
          extra: { left: 3 },
        });
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const oppSide = api.otherSide(side);
      const f = api.findCreature(state, choice);
      if (f) api.removeCreature(state, f.side, f.creature, 'archive', { archiveToSide: side });
      const left = Number(pending.extra?.left ?? 1) - 1;
      const wounded = state.players[oppSide].battleline.filter((c) => c.damage > 0);
      if (left > 0 && wounded.length > 0) {
        api.promptCreature(state, side, pending.sourceUid, pending.sourceName, wounded, '169', 'mass-abduct', `「群体诱拐」(剩余 ${left} 个)：可继续选择受伤敌方生物，或结束`, {
          optional: true,
          skipLabel: '结束诱拐',
          extra: { left },
        });
      }
    },
  },

  // 170 交配季节: 打出：将所有火星生物洗入其所有者的牌库。每有1个以此方式被洗入自己牌库的生物，该玩家获得1琥魄。
  '170': {
    onPlay(api, state, side) {
      const counts = { player: 0, ai: 0 };
      for (const s of ['player', 'ai'] as const) {
        for (const cr of state.players[s].battleline.filter((c) => c.card.houseId === 'mars')) {
          counts[cr.owner] += 1;
          api.removeCreature(state, s, cr, 'deck-shuffle');
        }
      }
      if (counts.player > 0) api.gainAmber(state, 'player', counts.player, '「交配季节」');
      if (counts.ai > 0) api.gainAmber(state, 'ai', counts.ai, '「交配季节」');
      void side;
    },
  },

  // 171 母舰支援: 打出：每有1个重整状态的友方火星生物，对1个生物造成2点伤害。（你可以每次选择不同的生物。）
  '171': {
    onPlay(api, state, side, ctx) {
      const shots = state.players[side].battleline.filter((c) => c.card.houseId === 'mars' && !c.exhausted).length;
      const all = api.allCreatures(state);
      if (shots > 0 && all.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, all, '171', 'mothership', `「母舰支援」(剩余 ${shots} 发)：选择造成 2 点伤害的目标生物`, { left: shots });
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.dealDamage(state, f.side, f.creature, 2, { killerSide: side });
      const left = Number(pending.extra?.left ?? 1) - 1;
      const all = api.allCreatures(state);
      if (left > 0 && all.length > 0) {
        api.promptCreature(state, side, pending.sourceUid, pending.sourceName, all, '171', 'mothership', `「母舰支援」(剩余 ${left} 发)：选择造成 2 点伤害的目标生物`, { left });
      }
    },
  },

  // 172 轨道轰炸: 打出：展示你手牌中任意数量的火星卡牌。每有1张以此方式展示的卡牌，对1个生物造成2点伤害。
  '172': {
    onPlay(api, state, side, ctx) {
      const shots = state.players[side].hand.filter((c) => c.card.houseId === 'mars').length;
      const all = api.allCreatures(state);
      if (shots > 0 && all.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, all, '172', 'orbital', `「轨道轰炸」(最多 ${shots} 发)：选择造成 2 点伤害的目标（可随时结束）`, {
          optional: true,
          skipLabel: '结束轰炸',
          extra: { left: shots },
        });
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.dealDamage(state, f.side, f.creature, 2, { killerSide: side });
      const left = Number(pending.extra?.left ?? 1) - 1;
      const all = api.allCreatures(state);
      if (left > 0 && all.length > 0) {
        api.promptCreature(state, side, pending.sourceUid, pending.sourceName, all, '172', 'orbital', `「轨道轰炸」(剩余最多 ${left} 发)：可继续选择目标，或结束`, {
          optional: true,
          skipLabel: '结束轰炸',
          extra: { left },
        });
      }
    },
  },

  // 173 磷光之星: 打出：击晕所有非火星生物。获得2枷锁。
  '173': {
    onPlay(api, state, side) {
      let cnt = 0;
      for (const cr of api.allCreatures(state)) {
        if (cr.card.houseId !== 'mars') { cr.stunned = true; cnt += 1; }
      }
      api.addLog(state, side, `「磷光之星」闪耀，击晕了 ${cnt} 个非火星生物！`, 'combat');
      api.gainChains(state, side, 2);
    },
  },

  // 174 精神网络: 打出：每有1个重整状态的友方火星生物，你窃取1琥魄。
  '174': {
    onPlay(api, state, side) {
      const readyMars = state.players[side].battleline.filter((c) => c.card.houseId === 'mars' && !c.exhausted).length;
      if (readyMars > 0) api.stealAmber(state, side, readyMars);
    },
  },

  // 175 收集样本: 打出：你对手每有1把锻造完毕的钥匙，将1个敌方生物放入你的档案。
  '175': {
    onPlay(api, state, side, ctx) {
      const oppSide = api.otherSide(side);
      const count = state.players[oppSide].crowns;
      const oppBl = state.players[oppSide].battleline;
      if (count > 0 && oppBl.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, oppBl, '175', 'sample', `「收集样本」(剩余 ${count} 个)：选择放入归档区的敌方生物`, { left: count });
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const oppSide = api.otherSide(side);
      const f = api.findCreature(state, choice);
      if (f) api.removeCreature(state, f.side, f.creature, 'archive', { archiveToSide: side });
      const left = Number(pending.extra?.left ?? 1) - 1;
      const oppBl = state.players[oppSide].battleline;
      if (left > 0 && oppBl.length > 0) {
        api.promptCreature(state, side, pending.sourceUid, pending.sourceName, oppBl, '175', 'sample', `「收集样本」(剩余 ${left} 个)：选择放入归档区的敌方生物`, { left });
      }
    },
  },

  // 176 碎裂风暴: 打出：失去你所有的琥魄。随后，你的对手失去你以此方式失去的3倍数量的琥魄。
  '176': {
    onPlay(api, state, side) {
      const oppSide = api.otherSide(side);
      const lost = api.loseAmber(state, side, state.players[side].amber);
      const oppLost = api.loseAmber(state, oppSide, lost * 3);
      api.addLog(state, side, `「碎裂风暴」爆发！${api.sideLabel(side)}失去 ${lost} 琥珀，${api.sideLabel(oppSide)}失去 ${oppLost} 琥珀！`, 'amber');
    },
  },

  // 177 软着陆: 打出：你本回合打出的下一个生物或神器以重整状态入场。
  '177': {
    onPlay(api, state, side) {
      const stacks = api.addTurnEffect(state, side, 'soft-landing');
      api.addLog(
        state,
        side,
        `「软着陆」生效${stacks > 1 ? `（剩余 ${stacks} 次）` : ''}：本回合下一个打出的生物或神器将以重整状态入场！`,
        'info',
      );
    },
  },

  // 178 内部通话: 打出：重整1个火星生物或击晕1个非火星生物。
  '178': {
    onPlay(api, state, side, ctx) {
      const marsEx = state.players[side].battleline.filter((c) => c.card.houseId === 'mars' && c.exhausted);
      const nonMars = api.allCreatures(state).filter((c) => c.card.houseId !== 'mars');
      if (marsEx.length > 0 && nonMars.length > 0) {
        api.promptBinary(state, side, ctx.sourceUid, ctx.card.name, ['重整 1 个火星生物', '击晕 1 个非火星生物'], '178', 'squawk', '「内部通话」：选择一项效果');
      } else if (marsEx.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, marsEx, '178', 'sq-ready', '选择「内部通话」要重整的火星生物');
      } else if (nonMars.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, nonMars, '178', 'sq-stun', '选择「内部通话」要击晕的非火星生物');
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      if (pending.effectKey === 'squawk') {
        if (choice === '0') {
          const marsEx = state.players[side].battleline.filter((c) => c.card.houseId === 'mars' && c.exhausted);
          if (marsEx.length > 0) api.promptCreature(state, side, pending.sourceUid, pending.sourceName, marsEx, '178', 'sq-ready', '选择要重整的火星生物');
        } else {
          const nonMars = api.allCreatures(state).filter((c) => c.card.houseId !== 'mars');
          if (nonMars.length > 0) api.promptCreature(state, side, pending.sourceUid, pending.sourceName, nonMars, '178', 'sq-stun', '选择要击晕的非火星生物');
        }
      } else if (pending.effectKey === 'sq-ready') {
        const f = api.findCreature(state, choice);
        if (f) { f.creature.exhausted = false; api.addLog(state, side, `「内部通话」重整了「${f.creature.card.name}」！`, 'info'); }
      } else if (pending.effectKey === 'sq-stun') {
        const f = api.findCreature(state, choice);
        if (f) { f.creature.stunned = true; api.addLog(state, side, `「内部通话」击晕了「${f.creature.card.name}」！`, 'combat'); }
      }
    },
  },

  // 179 全面召回: 打出：每有1个重整状态的友方生物，你获得1琥魄。将所有友方生物返回你的手牌。
  '179': {
    onPlay(api, state, side) {
      const p = state.players[side];
      const readyCnt = p.battleline.filter((c) => !c.exhausted).length;
      if (readyCnt > 0) api.gainAmber(state, side, readyCnt, '「全面召回」');
      for (const cr of [...p.battleline]) api.removeCreature(state, side, cr, 'hand');
      api.addLog(state, side, '「全面召回」将所有友方生物收回手牌！', 'info');
    },
  },

  // 180 战斗信息素: 万能：牺牲战斗信息素。你本回合可以使用最多2张其他火星卡牌。
  '180': {
    hasOmni: true,
    onArtifactAction(api, state, side, art) {
      api.removeArtifact(state, side, art, 'discard');
      state.players[side].marsUsableRemaining += 2;
      api.addLog(state, side, `${api.sideLabel(side)}牺牲「战斗信息素」：本回合可跨势力使用最多 2 张其他火星卡牌！`, 'info');
    },
  },

  // 181 通讯器: 行动：展示你手牌中任意数量的火星卡牌。每有1张以此方式展示的卡牌，你可以重整1个火星生物。
  '181': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      const p = state.players[side];
      const marsInHand = p.hand.filter((c) => c.card.houseId === 'mars').length;
      const exMars = p.battleline.filter((c) => c.card.houseId === 'mars' && c.exhausted);
      if (marsInHand > 0 && exMars.length > 0) {
        api.promptCreature(state, side, art.uid, art.card.name, exMars, '181', 'commpod', `「通讯器」(最多重整 ${marsInHand} 个)：选择要重整的火星生物（可随时结束）`, {
          optional: true,
          skipLabel: '结束重整',
          extra: { left: marsInHand },
        });
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const f = api.findCreature(state, choice);
      if (f) {
        f.creature.exhausted = false;
        api.addLog(state, side, `「通讯器」重整了「${f.creature.card.name}」！`, 'info');
      }
      const left = Number(pending.extra?.left ?? 1) - 1;
      const exMars = state.players[side].battleline.filter((c) => c.card.houseId === 'mars' && c.exhausted);
      if (left > 0 && exMars.length > 0) {
        api.promptCreature(state, side, pending.sourceUid, pending.sourceName, exMars, '181', 'commpod', `「通讯器」(剩余最多 ${left} 个)：可继续选择火星生物重整，或结束`, {
          optional: true,
          skipLabel: '结束重整',
          extra: { left },
        });
      }
    },
  },

  // 182 水晶蜂城: 行动：本回合剩余时间内，每次1个生物收获，你获得1琥魄。
  '182': {
    hasAction: true,
    onArtifactAction(api, state, side) {
      const stacks = api.addTurnEffect(state, side, 'crystal-hive');
      api.addLog(
        state,
        side,
        `「水晶蜂城」启动${stacks > 1 ? `（当前叠加 ×${stacks}）` : ''}：本回合每次收获额外获得 ${stacks} 琥珀！`,
        'amber',
      );
    },
  },

  // 183 定制病毒（勘误）: 万能：摧毁定制病毒。你可以清除你手牌中的1个生物。如果你这么做，摧毁所有与被清除生物具有至少1个同样特性的生物。
  '183': {
    hasOmni: true,
    onArtifactAction(api, state, side, art) {
      api.removeArtifact(state, side, art, 'discard');
      api.addLog(state, side, `${api.sideLabel(side)}摧毁了「定制病毒」！`, 'combat');
      const creaturesInHand = state.players[side].hand.filter((c) => c.card.type === '生物');
      if (creaturesInHand.length > 0) {
        api.promptHand(state, side, art.uid, art.card.name, creaturesInHand, '183', 'virus', '「定制病毒」：可选择手牌中 1 个生物清除，摧毁场上所有同特性生物（或跳过）', {
          optional: true,
          skipLabel: '跳过不清除',
        });
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const purged = api.purgeFromHand(state, side, choice);
      if (!purged) return;
      const traits = new Set(purged.card.traits);
      const targets = api.allCreatures(state).filter((c) => c.card.traits.some((t) => traits.has(t)));
      for (const cr of targets) {
        const f = api.findCreature(state, cr.uid);
        if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
      }
      api.addLog(state, side, `「定制病毒」清除了「${purged.card.name}」，摧毁了 ${targets.length} 个共享特性的生物！`, 'combat');
    },
  },

  // 184 进食坑洞: 行动：弃掉你手牌中的1个生物。如果你这么做，你获得1琥魄。
  '184': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      const creaturesInHand = state.players[side].hand.filter((c) => c.card.type === '生物');
      if (creaturesInHand.length > 0) {
        api.promptHand(state, side, art.uid, art.card.name, creaturesInHand, '184', 'feed-pit', '「进食坑洞」：选择弃掉手牌中 1 个生物以获得 1 琥珀');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const p = state.players[side];
      const idx = p.hand.findIndex((c) => c.uid === choice);
      if (idx >= 0) {
        const [rem] = p.hand.splice(idx, 1);
        if (rem) {
          p.discard.push(rem);
          api.gainAmber(state, side, 1, `「进食坑洞」弃置「${rem.card.name}」`);
        }
      }
    },
  },

  // 185 入侵传送门: 行动：从你牌库顶弃牌，直到你弃掉了1个火星生物或卡牌用完。如果你以此方式弃掉了1个火星生物，将其放入你的手牌。
  '185': {
    hasAction: true,
    onArtifactAction(api, state, side) {
      const p = state.players[side];
      let milled = 0;
      while (p.deck.length > 0) {
        const top = p.deck.pop()!;
        milled += 1;
        if (top.card.houseId === 'mars' && top.card.type === '生物') {
          p.hand.push(top);
          api.emitDeckTopFx(state, side, top.card, 'hand');
          api.addLog(state, side, `「入侵传送门」检索 ${milled} 张，将火星生物「${top.card.name}」加入手牌！`, 'info');
          return;
        }
        p.discard.push(top);
      }
      api.addLog(state, side, `「入侵传送门」检索 ${milled} 张，牌库中未找到火星生物。`, 'info');
    },
  },

  // 186 孵化舱（勘误）: 万能：你可以展示你手牌中的1个火星生物。如果你这么做，将其归档。
  '186': {
    hasOmni: true,
    onArtifactAction(api, state, side, art) {
      const marsCr = state.players[side].hand.filter((c) => c.card.houseId === 'mars' && c.card.type === '生物');
      if (marsCr.length > 0) {
        api.promptHand(state, side, art.uid, art.card.name, marsCr, '186', 'incubate', '「孵化舱」：可选择手牌中 1 个火星生物归档（或跳过）', {
          optional: true,
          skipLabel: '跳过不归档',
        });
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      api.archiveCardFromHand(state, side, choice);
    },
  },

  // 187 母炮: 行动：展示你手牌中任意数量的火星卡牌。对1个生物造成伤害，数值等同于以此方式展示的火星卡牌数量。
  '187': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      const dmg = state.players[side].hand.filter((c) => c.card.houseId === 'mars').length;
      const all = api.allCreatures(state);
      if (dmg > 0 && all.length > 0) {
        api.promptCreature(state, side, art.uid, art.card.name, all, '187', 'mothergun', `「母炮」展示 ${dmg} 张火星牌：选择造成 ${dmg} 点伤害的目标生物`, { dmg });
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const f = api.findCreature(state, choice);
      const dmg = Number(pending.extra?.dmg ?? 1);
      if (f) api.dealDamage(state, f.side, f.creature, dmg, { killerSide: side });
    },
  },

  // 188 小嗅嗅: 行动：本回合剩余时间内，所有生物失去遁行。
  '188': {
    hasAction: true,
    onArtifactAction(api, state, side) {
      state.players[side].noElusiveThisTurn = true;
      api.addLog(state, side, '「小嗅嗅」启动：本回合全场所有生物失去「遁行」！', 'combat');
    },
  },

  // 189 交换部件: 行动：将1个重整状态的友方火星生物返回你的手牌。如果你这么做，将你手牌中1个其他名称的火星生物放置入场，随后重整该生物。
  '189': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      const readyMars = state.players[side].battleline.filter((c) => c.card.houseId === 'mars' && !c.exhausted);
      if (readyMars.length > 0) {
        api.promptCreature(state, side, art.uid, art.card.name, readyMars, '189', 'swap-out', '「交换部件」(1/2)：选择返回手牌的重整友方火星生物');
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const p = state.players[side];
      if (pending.effectKey === 'swap-out') {
        const f = api.findCreature(state, choice);
        if (!f || f.side !== side) return;
        const bouncedName = f.creature.card.name;
        api.removeCreature(state, side, f.creature, 'hand');
        const otherMars = p.hand.filter((c) => c.card.houseId === 'mars' && c.card.type === '生物' && c.card.name !== bouncedName);
        if (otherMars.length > 0) {
          api.promptHand(state, side, pending.sourceUid, pending.sourceName, otherMars, '189', 'swap-in', '「交换部件」(2/2)：选择手牌中另一火星生物重整入场');
        }
      } else if (pending.effectKey === 'swap-in') {
        const idx = p.hand.findIndex((c) => c.uid === choice);
        if (idx >= 0) {
          const [inst] = p.hand.splice(idx, 1);
          if (inst) {
            api.putCreatureIntoPlay(state, side, inst, { ready: true, flank: 'right' });
            api.addLog(state, side, `「交换部件」将「${inst.card.name}」以重整状态置入战场！`, 'info');
          }
        }
      }
    },
  },

  // 190 比利匹普: 收获：你本回合打出的下一个火星生物以重整状态入场。
  '190': {
    onReap(api, state, side) {
      const stacks = api.addTurnEffect(state, side, 'next-mars-ready');
      api.addLog(
        state,
        side,
        `「比利匹普」收获触发${stacks > 1 ? `（剩余 ${stacks} 次）` : ''}：本回合下一个打出的火星生物将以重整状态入场！`,
        'info',
      );
    },
  },

  // 191 粗暴猿猴: 嘲讽。以击晕状态入场。战斗/收获：你可以牺牲另一个友方生物。如果你这么做，完全治疗粗暴猿猴。
  '191': {
    onFight(api, state, side, cr) {
      const others = state.players[side].battleline.filter((c) => c.uid !== cr.uid);
      if (cr.damage > 0 && others.length > 0) {
        api.promptCreature(state, side, cr.uid, cr.card.name, others, '191', 'chimp-sac', '「粗暴猿猴」：可选择牺牲另一个友方生物以完全治疗（或跳过）', { optional: true, skipLabel: '跳过不牺牲' });
      }
    },
    onReap(api, state, side, cr) {
      MARS_HANDLERS['191']!.onFight!(api, state, side, cr, cr);
    },
    onResolvePending(api, state, side, pending, choice) {
      const f = api.findCreature(state, choice);
      const self = api.findCreature(state, pending.sourceUid);
      if (f && f.side === side && self) {
        api.removeCreature(state, side, f.creature, 'discard', { killerSide: side });
        api.healCreature(self.creature, 999, state, side);
        api.addLog(state, side, `「粗暴猿猴」吞食「${f.creature.card.name}」，完全恢复了生命！`, 'info');
      }
    },
  },

  // 192 以太蜘蛛: 以太蜘蛛战斗时不造成伤害。每个将要加入你对手池中的琥魄改为被以太蜘蛛抢占。(Handled in fight & gainAmber)
  '192': { passive: true },

  // 193 抓攫干扰机: 你对手的钥匙费用+1琥魄。战斗/收获：抢占1琥魄。
  '193': {
    onFight(api, state, side, cr) { api.captureAmber(state, side, cr, 1); },
    onReap(api, state, side, cr) { api.captureAmber(state, side, cr, 1); },
  },

  // 194 格罗米德: 你无法打出生物。敌方生物在与格罗米德战斗中被摧毁后，你的对手失去1琥魄。(Play lock in canPlayHandCard)
  '194': {
    onDestroyEnemyInFight(api, state, mySide, _me, _enemy, enemySide) {
      const lost = api.loseAmber(state, enemySide, 1);
      if (lost > 0) api.addLog(state, mySide, `「格罗米德」击杀敌军，${api.sideLabel(enemySide)}失去 1 琥珀！`, 'amber');
    },
  },

  // 195 “约翰·史密斯”: 遁行。战斗/收获：重整1个火星非特工生物。
  '195': {
    onFight(api, state, side, cr) {
      const targets = state.players[side].battleline.filter(
        (c) => c.card.houseId === 'mars' && !c.card.traits.includes('特工') && c.exhausted,
      );
      if (targets.length > 0) {
        api.promptCreature(state, side, cr.uid, cr.card.name, targets, '195', 'smith', '选择「“约翰·史密斯”」要重整的火星非特工生物');
      }
    },
    onReap(api, state, side, cr) {
      MARS_HANDLERS['195']!.onFight!(api, state, side, cr, cr);
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) { f.creature.exhausted = false; api.addLog(state, side, `「“约翰·史密斯”」重整了「${f.creature.card.name}」！`, 'info'); }
    },
  },

  // 196 心灵歪曲者: 遁行。行动：选择1个敌方生物。其抢占自己所在方的1琥魄。
  '196': {
    hasAction: true,
    onCreatureAction(api, state, side, cr) {
      const oppBl = state.players[api.otherSide(side)].battleline;
      if (oppBl.length > 0) {
        api.promptCreature(state, side, cr.uid, cr.card.name, oppBl, '196', 'warper', '选择「心灵歪曲者」令其自我抢占 1 琥珀的敌方生物');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const oppSide = api.otherSide(side);
      const f = api.findCreature(state, choice);
      if (f && f.side === oppSide) api.captureAmber(state, oppSide, f.creature, 1, oppSide);
    },
  },

  // 197 瓦解者菲利克斯: 遁行。行动：每有1个其他友方火星生物，你的对手失去1琥魄。
  '197': {
    hasAction: true,
    onCreatureAction(api, state, side, cr) {
      const oppSide = api.otherSide(side);
      const otherMars = state.players[side].battleline.filter((c) => c.uid !== cr.uid && c.card.houseId === 'mars').length;
      if (otherMars > 0) {
        const lost = api.loseAmber(state, oppSide, otherMars);
        api.addLog(state, side, `「瓦解者菲利克斯」发动，${api.sideLabel(oppSide)}失去 ${lost} 琥珀！`, 'amber');
      }
    },
  },

  // 198 克兹利克斯瘟疫师: 战斗/收获：对每个人类生物造成3点伤害。护甲无法防止本次伤害。
  '198': {
    onFight(api, state, side) {
      const humans = api.allCreatures(state).filter((c) => c.card.traits.includes('人类'));
      api.addLog(state, side, `「克兹利克斯瘟疫师」释放瘟疫，对 ${humans.length} 个人类生物造成 3 点无视护甲伤害！`, 'combat');
      for (const h of humans) {
        const f = api.findCreature(state, h.uid);
        if (f) api.dealDamage(state, f.side, f.creature, 3, { ignoreArmor: true, killerSide: side });
      }
    },
    onReap(api, state, side, cr) {
      MARS_HANDLERS['198']!.onFight!(api, state, side, cr, cr);
    },
  },

  // 199 扣击者: 你打出另一个火星生物后，完全治疗扣击者。(Handled in commitPlayHandCard)
  '199': { passive: true },

  // 200 乌里克·巨嘴: 战斗/收获：使用1个友方非火星生物。
  '200': {
    onFight(api, state, side, cr) {
      const nonMars = state.players[side].battleline.filter((c) => c.card.houseId !== 'mars' && !c.exhausted);
      if (nonMars.length > 0) {
        api.promptCreature(state, side, cr.uid, cr.card.name, nonMars, '200', 'ulik', '选择「乌里克·巨嘴」激活本回合可使用的友方非火星生物');
      }
    },
    onReap(api, state, side, cr) {
      MARS_HANDLERS['200']!.onFight!(api, state, side, cr, cr);
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f && f.side === side) {
        f.creature.tempUsableThisTurn = true;
        api.addLog(state, side, `「乌里克·巨嘴」解锁「${f.creature.card.name}」，本回合可跨势力使用！`, 'info');
      }
    },
  },

  // 201 生物长乌兹利克斯: 遁行。收获：将1个敌方生物放入你的档案。如果该生物离开你的档案，改为将其放入其所有者的手牌。
  '201': {
    onReap(api, state, side, cr) {
      const oppBl = state.players[api.otherSide(side)].battleline;
      if (oppBl.length > 0) {
        api.promptCreature(state, side, cr.uid, cr.card.name, oppBl, '201', 'uxlyx', '选择「生物长乌兹利克斯」诱拐进归档区的敌方生物');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) {
        api.removeCreature(state, f.side, f.creature, 'archive', { archiveToSide: side });
        api.addLog(state, side, `「生物长乌兹利克斯」将「${f.creature.card.name}」收入归档区！`, 'info');
      }
    },
  },

  // 202 威兹玛·思考机: 收获：你可以归档场上的1个友方生物或1个友方神器。
  '202': {
    onReap(api, state, side, cr) {
      const myBl = state.players[side].battleline;
      const myArts = state.players[side].artifacts;
      if (myBl.length > 0 && myArts.length > 0) {
        api.promptBinary(state, side, cr.uid, cr.card.name, ['归档 1 个友方生物', '归档 1 个友方神器'], '202', 'vezyma-kind', '「威兹玛·思考机」：选择要归档的类型（或跳过）');
      } else if (myBl.length > 0) {
        api.promptCreature(state, side, cr.uid, cr.card.name, myBl, '202', 'vezyma-cr', '「威兹玛·思考机」：可选择归档 1 个友方生物（或跳过）', { optional: true, skipLabel: '跳过不归档' });
      } else if (myArts.length > 0) {
        api.promptArtifact(state, side, cr.uid, cr.card.name, myArts, '202', 'vezyma-art', '「威兹玛·思考机」：可选择归档 1 个友方神器（或跳过）', { optional: true, skipLabel: '跳过不归档' });
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      if (pending.effectKey === 'vezyma-kind') {
        if (choice === '0') api.promptCreature(state, side, pending.sourceUid, pending.sourceName, state.players[side].battleline, '202', 'vezyma-cr', '「威兹玛·思考机」：选择归档的友方生物（或跳过）', { optional: true, skipLabel: '跳过不归档' });
        else api.promptArtifact(state, side, pending.sourceUid, pending.sourceName, state.players[side].artifacts, '202', 'vezyma-art', '「威兹玛·思考机」：选择归档的友方神器（或跳过）', { optional: true, skipLabel: '跳过不归档' });
      } else if (pending.effectKey === 'vezyma-cr') {
        const f = api.findCreature(state, choice);
        if (f && f.side === side) api.removeCreature(state, side, f.creature, 'archive', { archiveToSide: side });
      } else if (pending.effectKey === 'vezyma-art') {
        const f = api.findArtifact(state, choice);
        if (f && f.side === side) api.removeArtifact(state, side, f.artifact, 'archive');
      }
    },
  },

  // 203 伊兹利劫掠者: 伊兹利劫掠者上每有1个琥魄，其得到+1力量。打出：每有1个重整状态的友方火星生物，抢占1琥魄。
  '203': {
    onPlay(api, state, side, ctx) {
      if (!ctx.creature) return;
      const readyMars = state.players[side].battleline.filter((c) => c.card.houseId === 'mars' && !c.exhausted).length;
      if (readyMars > 0) api.captureAmber(state, side, ctx.creature, readyMars);
    },
  },

  // 204 伊兹罗激进者: 战斗/收获：对1个生物造成2点伤害。如果本次伤害摧毁了该生物，将其清除。
  '204': {
    onFight(api, state, side, cr) {
      const all = api.allCreatures(state);
      if (all.length > 0) api.promptCreature(state, side, cr.uid, cr.card.name, all, '204', 'yxl-2', '选择「伊兹罗激进者」造成 2 点伤害的生物（击杀则清除）');
    },
    onReap(api, state, side, cr) {
      MARS_HANDLERS['204']!.onFight!(api, state, side, cr, cr);
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.dealDamage(state, f.side, f.creature, 2, { purgeIfDestroyed: true, killerSide: side });
    },
  },

  // 205 伊兹利克斯支配者: 嘲讽。以击晕状态入场。(Handled in commitPlayHandCard)
  '205': { passive: true },

  // 206 佐格: 以击晕状态入场。战斗前：击晕与佐格战斗的生物和该生物的所有相邻生物。
  '206': {
    onBeforeFight(api, state, attackerSide, _attacker, defender) {
      const defSide = api.otherSide(attackerSide);
      defender.stunned = true;
      for (const nb of api.getNeighbors(state.players[defSide].battleline, defender)) nb.stunned = true;
      api.addLog(state, attackerSide, '「佐格」战斗前击晕了目标及其相邻生物！', 'combat');
    },
  },

  // 207 重影人吉吉克斯: 战斗/收获：你可以展示你手牌中的1个生物。如果你这么做，将其归档，且重影人吉吉克斯得到3个+1力量指示物。
  '207': {
    onFight(api, state, side, cr) {
      const creaturesInHand = state.players[side].hand.filter((c) => c.card.type === '生物');
      if (creaturesInHand.length > 0) {
        api.promptHand(state, side, cr.uid, cr.card.name, creaturesInHand, '207', 'zyzzix', '「重影人吉吉克斯」：可选择手牌中 1 个生物归档并获得 +3 力量（或跳过）', { optional: true, skipLabel: '跳过不归档' });
      }
    },
    onReap(api, state, side, cr) {
      MARS_HANDLERS['207']!.onFight!(api, state, side, cr, cr);
    },
    onResolvePending(api, state, side, pending, choice) {
      const arc = api.archiveCardFromHand(state, side, choice);
      const self = api.findCreature(state, pending.sourceUid);
      if (arc && self) {
        self.creature.powerCounters += 3;
        api.addLog(state, side, `「重影人吉吉克斯」获得 +3 力量指示物（当前 +${self.creature.powerCounters}）！`, 'combat');
      }
    },
  },

  // 208 生物基质备份: 本生物获得：“摧毁：你可以将本生物放入其所有者的档案。”
  '208': {
    onDestroyed(api, state, ownerSide, cr) {
      const idx = state.players[ownerSide].battleline.indexOf(cr);
      if (idx >= 0) {
        state.players[ownerSide].battleline.splice(idx, 1);
        if (cr.capturedAmber > 0) {
          state.players[api.otherSide(ownerSide)].amber += cr.capturedAmber;
          cr.capturedAmber = 0;
        }
        for (const up of cr.upgrades) state.players[up.owner].discard.push({ uid: up.uid, card: up.card, owner: up.owner });
        state.players[cr.owner].archive.push({ uid: cr.uid, card: cr.card, owner: cr.owner });
        api.addLog(state, ownerSide, `「生物基质备份」生效：「${cr.card.name}」被摧毁改为进入归档区！`, 'info');
        return true;
      }
      return false;
    },
  },

  // 209 脑干天线: 本生物获得：“你打出1个火星生物后，重整本生物，且在本回合剩余时间内，本生物属于火星势力。”(Handled in commitPlayHandCard)
  '209': { passive: true },

  // 210 干扰器背包: 本生物获得：“你对手的钥匙费用+2琥魄。”(Handled in getForgeCost)
  '210': { passive: true },

  // 211 赤星射线枪: 本生物获得：“收获：选择1个生物。场上每有1个火星生物，对该生物造成1点伤害。”
  '211': {
    onReap(api, state, side, cr) {
      const marsCnt = api.allCreatures(state).filter((c) => c.card.houseId === 'mars').length;
      const all = api.allCreatures(state);
      if (marsCnt > 0 && all.length > 0) {
        api.promptCreature(state, side, cr.uid, '赤星射线枪', all, '211', 'raygun', `「赤星射线枪」：选择造成 ${marsCnt} 点伤害的目标生物`, { dmg: marsCnt });
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const f = api.findCreature(state, choice);
      const dmg = Number(pending.extra?.dmg ?? 1);
      if (f) api.dealDamage(state, f.side, f.creature, dmg, { killerSide: side });
    },
  },
};
