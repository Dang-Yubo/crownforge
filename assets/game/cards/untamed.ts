import type { CardHandler } from './card-api.ts';

/** Complete implementations for ALL 52 Untamed cards (319–370). */
export const UNTAMED_HANDLERS: Record<string, CardHandler> = {
  // 319 协同狩猎: 打出：场上每有1个友方生物，造成1点伤害。你可以将本次伤害分配给任意数量的生物。
  '319': {
    onPlay(api, state, side, ctx) {
      const shots = state.players[side].battleline.length;
      const all = api.allCreatures(state);
      if (shots > 0 && all.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, all, '319', 'hunt', `「协同狩猎」(剩余 ${shots} 点伤害)：选择造成 1 点伤害的目标`, { left: shots });
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.dealDamage(state, f.side, f.creature, 1, { killerSide: side });
      const left = Number(pending.extra?.left ?? 1) - 1;
      const all = api.allCreatures(state);
      if (left > 0 && all.length > 0) {
        api.promptCreature(state, side, pending.sourceUid, pending.sourceName, all, '319', 'hunt', `「协同狩猎」(剩余 ${left} 点伤害)：选择造成 1 点伤害的目标`, { left });
      }
    },
  },

  // 320 好奇: 打出：摧毁所有科学家生物。
  '320': {
    onPlay(api, state, side) {
      const list = api.allCreatures(state).filter((c) => c.card.traits.includes('科学家'));
      for (const cr of list) {
        const f = api.findCreature(state, cr.uid);
        if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
      }
      api.addLog(state, side, `「好奇」摧毁了全部 ${list.length} 个科学家生物！`, 'combat');
    },
  },

  // 321 丰饶颂歌: 打出：你的对手获得2琥魄。(打印4琥珀)
  '321': {
    onPlay(api, state, side) {
      api.gainAmber(state, api.otherSide(side), 2, '受「丰饶颂歌」分享');
    },
  },

  // 322 雾堤: 打出：你的对手在其下个回合无法使用生物来战斗。
  '322': {
    onPlay(api, state, side) {
      const oppSide = api.otherSide(side);
      state.players[oppSide].cantFightNextTurn = true;
      api.addLog(state, side, `「雾堤」弥漫：${api.sideLabel(oppSide)}下回合无法使用生物发起战斗！`, 'info');
    },
  },

  // 323 满月: 打出：本回合剩余时间内，每次你打出1个生物，你获得1琥魄。
  '323': {
    onPlay(api, state, side) {
      const stacks = api.addTurnEffect(state, side, 'full-moon');
      api.addLog(
        state,
        side,
        `「满月」升起${stacks > 1 ? `（当前叠加 ×${stacks}）` : ''}：本回合每次打出生物获得 ${stacks} 琥珀！`,
        'amber',
      );
    },
  },

  // 324 藤蔓缠绕: 打出：将最多3个神器返回其所有者的手牌。
  '324': {
    onPlay(api, state, side, ctx) {
      const arts = api.allArtifacts(state);
      if (arts.length > 0) {
        api.promptArtifact(state, side, ctx.sourceUid, ctx.card.name, arts, '324', 'vines', '「藤蔓缠绕」(最多 3 个)：选择返回手牌的神器（可随时结束）', {
          optional: true,
          skipLabel: '结束选择',
          extra: { left: 3 },
        });
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const f = api.findArtifact(state, choice);
      if (f) api.removeArtifact(state, f.side, f.artifact, 'hand');
      const left = Number(pending.extra?.left ?? 1) - 1;
      const arts = api.allArtifacts(state);
      if (left > 0 && arts.length > 0) {
        api.promptArtifact(state, side, pending.sourceUid, pending.sourceName, arts, '324', 'vines', `「藤蔓缠绕」(剩余最多 ${left} 个)：可继续选择神器，或结束`, {
          optional: true,
          skipLabel: '结束选择',
          extra: { left },
        });
      }
    },
  },

  // 325 钥匙充电: 打出：失去1琥魄。如果你这么做，你可以以当前费用锻造1把钥匙。
  '325': {
    onPlay(api, state, side, ctx) {
      const p = state.players[side];
      if (p.amber >= 1) {
        api.loseAmber(state, side, 1);
        const cost = api.getForgeCost(state, side);
        if (p.amber >= cost && p.crowns < api.getCrownsToWin(state, side)) {
          api.promptBinary(state, side, ctx.sourceUid, ctx.card.name, [`消耗 ${cost} 琥珀立即熔铸`, '暂不熔铸'], '325', 'key-charge', `「钥匙充电」已支付 1 琥珀：是否立刻消耗 ${cost} 琥珀熔铸王冠碎片？`, { cost });
        } else {
          api.addLog(state, side, `「钥匙充电」失去 1 琥珀（剩余 ${p.amber}，不足熔铸费 ${cost}）。`, 'info');
        }
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      if (choice === '0') api.forgeKeyNow(state, side, Number(pending.extra?.cost ?? 6), '「钥匙充电」');
    },
  },

  // 326 生命之网: 打出：如果你的对手在其上个回合打出至少3个生物，你窃取2琥魄。
  '326': {
    onPlay(api, state, side) {
      if (state.players[api.otherSide(side)].creaturesPlayedLastTurn >= 3) {
        api.stealAmber(state, side, 2);
      }
    },
  },

  // 327 林木迷途: 打出：选择2个友方生物和2个敌方生物。将每个选中的生物洗入其所有者的牌库。
  '327': {
    onPlay(api, state, side, ctx) {
      const myBl = state.players[side].battleline;
      const oppBl = state.players[api.otherSide(side)].battleline;
      if (myBl.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, myBl, '327', 'woods-my', '「林木迷途」：选择第 1 个洗回牌库的友方生物', { myLeft: Math.min(2, myBl.length), oppLeft: Math.min(2, oppBl.length) });
      } else if (oppBl.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, oppBl, '327', 'woods-opp', '「林木迷途」：选择洗回牌库的敌方生物', { oppLeft: Math.min(2, oppBl.length) });
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const oppSide = api.otherSide(side);
      const f = api.findCreature(state, choice);
      if (f) api.removeCreature(state, f.side, f.creature, 'deck-shuffle');
      if (pending.effectKey === 'woods-my') {
        const myLeft = Number(pending.extra?.myLeft ?? 1) - 1;
        const oppLeft = Number(pending.extra?.oppLeft ?? 0);
        if (myLeft > 0 && state.players[side].battleline.length > 0) {
          api.promptCreature(state, side, pending.sourceUid, pending.sourceName, state.players[side].battleline, '327', 'woods-my', '「林木迷途」：选择第 2 个洗回牌库的友方生物', { myLeft, oppLeft });
        } else if (oppLeft > 0 && state.players[oppSide].battleline.length > 0) {
          api.promptCreature(state, side, pending.sourceUid, pending.sourceName, state.players[oppSide].battleline, '327', 'woods-opp', '「林木迷途」：选择洗回牌库的敌方生物', { oppLeft });
        }
      } else if (pending.effectKey === 'woods-opp') {
        const oppLeft = Number(pending.extra?.oppLeft ?? 1) - 1;
        if (oppLeft > 0 && state.players[oppSide].battleline.length > 0) {
          api.promptCreature(state, side, pending.sourceUid, pending.sourceName, state.players[oppSide].battleline, '327', 'woods-opp', '「林木迷途」：选择第 2 个洗回牌库的敌方生物', { oppLeft });
        }
      }
    },
  },

  // 328 拟态: 你打出本卡牌时，视其为你对手弃牌堆中的1张行动卡牌。
  '328': {
    onPlay(api, state, side, ctx) {
      const oppSide = api.otherSide(side);
      const oppActions = state.players[oppSide].discard.filter((c) => c.card.type === '行动' && c.card.number !== '328');
      if (oppActions.length > 0) {
        api.promptDiscard(state, side, oppSide, ctx.sourceUid, ctx.card.name, oppActions, '328', 'mimicry', '「拟态」：选择对手弃牌堆中 1 张行动牌复制施放');
      } else {
        api.addLog(state, side, '「拟态」发动，但对手弃牌堆中没有可复制的行动牌。', 'info');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const oppSide = api.otherSide(side);
      const found = state.players[oppSide].discard.find((c) => c.uid === choice);
      if (found) {
        api.addLog(state, side, `「拟态」化身为「${found.card.name}」并结算其效果！`, 'info');
        if (found.card.amber > 0) api.gainAmber(state, side, found.card.amber, `「拟态」复制「${found.card.name}」`);
        api.triggerPlayEffect(state, side, found.card, found.uid);
      }
    },
  },

  // 329 自然召唤: 打出：将最多3个生物返回其所有者的手牌。
  '329': {
    onPlay(api, state, side, ctx) {
      const all = api.allCreatures(state);
      if (all.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, all, '329', 'ncall', '「自然召唤」(最多 3 个)：选择返回手牌的生物（可随时结束）', {
          optional: true,
          skipLabel: '结束选择',
          extra: { left: 3 },
        });
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.removeCreature(state, f.side, f.creature, 'hand');
      const left = Number(pending.extra?.left ?? 1) - 1;
      const all = api.allCreatures(state);
      if (left > 0 && all.length > 0) {
        api.promptCreature(state, side, pending.sourceUid, pending.sourceName, all, '329', 'ncall', `「自然召唤」(剩余最多 ${left} 个)：可继续选择生物，或结束`, {
          optional: true,
          skipLabel: '结束选择',
          extra: { left },
        });
      }
    },
  },

  // 330 夜行演习: 打出：横置最多3个生物。
  '330': {
    onPlay(api, state, side, ctx) {
      const ready = api.allCreatures(state).filter((c) => !c.exhausted);
      if (ready.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, ready, '330', 'nocturnal', '「夜行演习」(最多 3 个)：选择要横置的生物（可随时结束）', {
          optional: true,
          skipLabel: '结束选择',
          extra: { left: 3 },
        });
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const f = api.findCreature(state, choice);
      if (f) f.creature.exhausted = true;
      const left = Number(pending.extra?.left ?? 1) - 1;
      const ready = api.allCreatures(state).filter((c) => !c.exhausted);
      if (left > 0 && ready.length > 0) {
        api.promptCreature(state, side, pending.sourceUid, pending.sourceName, ready, '330', 'nocturnal', `「夜行演习」(剩余最多 ${left} 个)：可继续选择生物横置，或结束`, {
          optional: true,
          skipLabel: '结束选择',
          extra: { left },
        });
      }
    },
  },

  // 331 凶险荒野: 打出：摧毁所有具有遁行的生物。
  '331': {
    onPlay(api, state, side) {
      const list = api.allCreatures(state).filter((cr) => {
        const f = api.findCreature(state, cr.uid);
        return f ? api.creatureKeywords(state, f.side, f.creature).elusive : false;
      });
      for (const cr of list) {
        const f = api.findCreature(state, cr.uid);
        if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
      }
      api.addLog(state, side, `「凶险荒野」摧毁了全部 ${list.length} 个遁行生物！`, 'combat');
    },
  },

  // 332 二次生长: 打出：将1个生物从你的弃牌堆返回你的手牌。
  '332': {
    onPlay(api, state, side, ctx) {
      const discCr = state.players[side].discard.filter((c) => c.card.type === '生物');
      if (discCr.length > 0) {
        api.promptDiscard(state, side, side, ctx.sourceUid, ctx.card.name, discCr, '332', 'regrowth', '「二次生长」：请从你的弃牌堆中选择 1 个生物返回手牌');
      } else {
        api.addLog(state, side, '「二次生长」发动，但弃牌堆中没有生物可返回手牌。', 'info');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const p = state.players[side];
      const idx = p.discard.findIndex((c) => c.uid === choice);
      if (idx >= 0) {
        const [picked] = p.discard.splice(idx, 1);
        if (picked) {
          p.hand.push(picked);
          api.addLog(state, side, `${api.sideLabel(side)}通过「二次生长」从弃牌堆选择了「${picked.card.name}」返回手牌！`, 'info');
        }
      }
    },
  },

  // 333 拯救族群: 打出：摧毁所有受到伤害的生物。获得1枷锁。
  '333': {
    onPlay(api, state, side) {
      const wounded = api.allCreatures(state).filter((c) => c.damage > 0);
      for (const cr of wounded) {
        const f = api.findCreature(state, cr.uid);
        if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
      }
      api.addLog(state, side, `「拯救族群」摧毁了全部 ${wounded.length} 个受伤生物！`, 'combat');
      api.gainChains(state, side, 1);
    },
  },

  // 334 侦察: 打出：本回合剩余时间内，最多2个友方生物获得游击。随后，使这些生物逐一进行战斗。
  '334': {
    onPlay(api, state, side, ctx) {
      const myBl = state.players[side].battleline;
      if (myBl.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, myBl, '334', 'scout-1', '「侦察」(1/2)：选择第 1 个获得游击并战斗的友方生物（可随时结束）', {
          optional: true,
          skipLabel: '结束选择',
          extra: { originSourceUid: ctx.sourceUid },
        });
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const originSourceUid = String(pending.extra?.originSourceUid || pending.sourceUid || '');
      const f = api.findCreature(state, choice);
      if (f && f.side === side) {
        f.creature.tempSkirmishThisTurn = true;
        api.readyAndFight(state, side, f.creature, {
          onDoneKey: pending.effectKey === 'scout-1' ? `334:${choice}` : undefined,
          originSourceUid,
        });
      }
    },
  },

  // 335 万兽狂奔: 打出：如果你本回合使用过至少3个生物，你窃取2琥魄。
  '335': {
    onPlay(api, state, side) {
      if (state.players[side].creaturesUsedThisTurn >= 3) {
        api.stealAmber(state, side, 2);
      } else {
        api.addLog(state, side, `「万兽狂奔」发动，但本回合使用生物不足 3 个（当前 ${state.players[side].creaturesUsedThisTurn}）。`, 'info');
      }
    },
  },

  // 336 典型性感冒: 打出：对每个生物造成1点伤害。你可以摧毁所有火星生物。
  '336': {
    onPlay(api, state, side, ctx) {
      for (const cr of api.allCreatures(state)) {
        const f = api.findCreature(state, cr.uid);
        if (f) api.dealDamage(state, f.side, f.creature, 1, { killerSide: side });
      }
      const marsLeft = api.allCreatures(state).filter((c) => c.card.houseId === 'mars');
      if (marsLeft.length > 0) {
        api.promptBinary(state, side, ctx.sourceUid, ctx.card.name, [`摧毁场上全部 ${marsLeft.length} 个火星生物`, '保留火星生物'], '336', 'flu-mars', '「典型性感冒」已造成全场 1 伤：是否额外摧毁所有火星生物？');
      } else {
        api.addLog(state, side, '「典型性感冒」对全场生物造成 1 点伤害！', 'combat');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      if (choice === '0') {
        const mars = api.allCreatures(state).filter((c) => c.card.houseId === 'mars');
        for (const cr of mars) {
          const f = api.findCreature(state, cr.uid);
          if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
        }
        api.addLog(state, side, `「典型性感冒」额外摧毁了全部 ${mars.length} 个火星生物！`, 'combat');
      }
    },
  },

  // 337 呼叫部队: 打出：将你场上和弃牌堆中所有友方尼弗生物返回你的手牌。
  '337': {
    onPlay(api, state, side) {
      const p = state.players[side];
      let cnt = 0;
      for (const cr of p.battleline.filter((c) => c.card.traits.includes('尼弗'))) {
        api.removeCreature(state, side, cr, 'hand');
        cnt += 1;
      }
      const keep = [];
      for (const c of p.discard) {
        if (c.card.traits.includes('尼弗')) { p.hand.push(c); cnt += 1; }
        else keep.push(c);
      }
      p.discard = keep;
      api.addLog(state, side, `「呼叫部队」将 ${cnt} 张友方尼弗生物全部召回手牌！`, 'info');
    },
  },

  // 338 活力恢复: 打出：治疗1个生物的最多3点伤害。如果你治疗了3点伤害，你获得1琥魄。
  '338': {
    onPlay(api, state, side, ctx) {
      const wounded = api.allCreatures(state).filter((c) => c.damage > 0);
      if (wounded.length > 0) api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, wounded, '338', 'vigor', '选择「活力恢复」治疗最多 3 点伤害的生物');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (!f) return;
      const h = api.healCreature(f.creature, 3, state, f.side);
      api.addLog(state, side, `「活力恢复」治疗了「${f.creature.card.name}」${h} 点伤害。`, 'info');
      if (h >= 3) api.gainAmber(state, side, 1, '「活力恢复」满额治疗');
    },
  },

  // 339 召回真言: 打出：每个敌方生物上每有1琥魄，对其造成1点伤害。将这些生物上的所有琥魄返回你的池中。
  '339': {
    onPlay(api, state, side) {
      const oppSide = api.otherSide(side);
      let returned = 0;
      for (const cr of [...state.players[oppSide].battleline]) {
        const cap = cr.capturedAmber;
        if (cap > 0) {
          cr.capturedAmber = 0;
          state.players[side].amber += cap;
          returned += cap;
          api.dealDamage(state, oppSide, cr, cap, { killerSide: side });
        }
      }
      api.addLog(state, side, `「召回真言」回收了敌方生物上的全部 ${returned} 琥珀并造成等额伤害！`, 'amber');
    },
  },

  // 340 巨熊长笛: 行动：完全治疗1个远古巨熊。如果场上没有远古巨熊，查找你的牌库和弃牌堆并将其中所有远古巨熊放入你的手牌。随后将弃牌堆洗入牌库。
  '340': {
    hasAction: true,
    onArtifactAction(api, state, side) {
      const p = state.players[side];
      const boardBear = api.allCreatures(state).find((c) => c.card.number === '345');
      if (boardBear) {
        const f = api.findCreature(state, boardBear.uid)!;
        api.healCreature(f.creature, 999, state, f.side);
        api.addLog(state, side, '「巨熊长笛」完全治疗了场上的「远古巨熊」！', 'info');
        return;
      }
      let found = 0;
      p.deck = p.deck.filter((c) => {
        if (c.card.number === '345') { p.hand.push(c); found += 1; return false; }
        return true;
      });
      p.discard = p.discard.filter((c) => {
        if (c.card.number === '345') { p.hand.push(c); found += 1; return false; }
        return true;
      });
      if (found > 0) {
        p.deck.push(...p.discard.splice(0));
        api.shuffle(p.deck);
        api.emitShuffleFx(state, side, '巨熊长笛洗牌');
      }
      api.addLog(state, side, `「巨熊长笛」检索到 ${found} 张「远古巨熊」加入手牌！`, 'info');
    },
  },

  // 341 忘忧种子: 万能：牺牲忘忧种子。将1张卡牌从你的弃牌堆返回你的手牌。
  '341': {
    hasOmni: true,
    onArtifactAction(api, state, side, art) {
      api.removeArtifact(state, side, art, 'discard');
      const disc = state.players[side].discard.filter((c) => c.uid !== art.uid);
      if (disc.length > 0) api.promptDiscard(state, side, side, art.uid, art.card.name, disc, '341', 'nepenthe', '「忘忧种子」：从弃牌堆选择 1 张任意卡牌返回手牌');
    },
    onResolvePending(api, state, side, _p, choice) {
      const p = state.players[side];
      const idx = p.discard.findIndex((c) => c.uid === choice);
      if (idx >= 0) {
        const [card] = p.discard.splice(idx, 1);
        if (card) {
          p.hand.push(card);
          api.addLog(state, side, `「忘忧种子」将「${card.card.name}」从弃牌堆召回手牌！`, 'info');
        }
      }
    },
  },

  // 342 平衡仪式: 行动：如果你的对手拥有至少6琥魄，你窃取1琥魄。
  '342': {
    hasAction: true,
    onArtifactAction(api, state, side) {
      if (state.players[api.otherSide(side)].amber >= 6) api.stealAmber(state, side, 1);
      else api.addLog(state, side, '「平衡仪式」发动，对手琥珀不足 6 枚。', 'info');
    },
  },

  // 343 狩猎仪式: 万能：牺牲狩猎仪式。本回合剩余时间内，你可以使用友方狂兽生物。
  '343': {
    hasOmni: true,
    onArtifactAction(api, state, side, art) {
      api.removeArtifact(state, side, art, 'discard');
      state.players[side].untamedUsableThisTurn = true;
      api.addLog(state, side, `${api.sideLabel(side)}牺牲「狩猎仪式」：本回合可跨势力使用所有友方狂兽生物！`, 'info');
    },
  },

  // 344 世界之树: 行动：将1个生物从你的弃牌堆返回你的牌库顶。
  '344': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      const discCr = state.players[side].discard.filter((c) => c.card.type === '生物');
      if (discCr.length > 0) api.promptDiscard(state, side, side, art.uid, art.card.name, discCr, '344', 'world-tree', '「世界之树」：选择弃牌堆中 1 个生物放回牌库顶');
    },
    onResolvePending(api, state, side, _p, choice) {
      const p = state.players[side];
      const idx = p.discard.findIndex((c) => c.uid === choice);
      if (idx >= 0) {
        const [card] = p.discard.splice(idx, 1);
        if (card) {
          p.deck.push(card);
          api.addLog(state, side, `「世界之树」将「${card.card.name}」放回牌库顶！`, 'info');
        }
      }
    },
  },

  // 345 远古巨熊: 突袭2。(Handled in creatureKeywords)
  '345': { passive: true },

  // 346 粗枝: 粗枝只能与击晕状态下的生物战斗。收获：击晕并横置1个生物。(Fight restriction in getEligibleFightTargets)
  '346': {
    onReap(api, state, side, cr) {
      const all = api.allCreatures(state);
      if (all.length > 0) api.promptCreature(state, side, cr.uid, cr.card.name, all, '346', 'briar', '选择「粗枝」击晕并横置的生物');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) {
        f.creature.stunned = true;
        f.creature.exhausted = true;
        api.addLog(state, side, `「粗枝」缠绕击晕并横置了「${f.creature.card.name}」！`, 'combat');
      }
    },
  },

  // 347 荒野森巫: 你当前势力不是狂兽时，每个回合你可以打出1张狂兽卡牌。(Handled in canPlayHandCard)
  '347': { passive: true },

  // 348 荆刺幼蛆: 危害5。(Handled in creatureKeywords)
  '348': { passive: true },

  // 349 乔塔·哈兹利: 打出：失去1琥魄。如果你这么做，你可以以当前费用锻造1把钥匙。
  '349': {
    onPlay(api, state, side, ctx) {
      const p = state.players[side];
      if (p.amber >= 1) {
        api.loseAmber(state, side, 1);
        const cost = api.getForgeCost(state, side);
        if (p.amber >= cost && p.crowns < api.getCrownsToWin(state, side)) {
          api.promptBinary(state, side, ctx.sourceUid, ctx.card.name, [`消耗 ${cost} 琥珀立即熔铸`, '暂不熔铸'], '349', 'chota', `「乔塔·哈兹利」已支付 1 琥珀：是否立刻消耗 ${cost} 琥珀熔铸王冠碎片？`, { cost });
        }
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      if (choice === '0') api.forgeKeyNow(state, side, Number(pending.extra?.cost ?? 6), '「乔塔·哈兹利」');
    },
  },

  // 350 露珠妖精: 遁行。收获：获得1琥魄。
  '350': {
    onReap(api, state, side) { api.gainAmber(state, side, 1, '「露珠妖精」收获异能'); },
  },

  // 351 花粉仙子: (打印2琥珀)
  '351': { passive: true },

  // 352 芙拉可西亚: 打出：如果你控制的生物多于对手，你获得2琥魄。
  '352': {
    onPlay(api, state, side) {
      if (state.players[side].battleline.length > state.players[api.otherSide(side)].battleline.length) {
        api.gainAmber(state, side, 2, '「芙拉可西亚」生物优势');
      }
    },
  },

  // 353 毛茸茸的格鲁恩: 打出：你的对手获得1琥魄。(打印2琥珀)
  '353': {
    onPlay(api, state, side) {
      api.gainAmber(state, api.otherSide(side), 1, '受「毛茸茸的格鲁恩」入场影响');
    },
  },

  // 354 巨型树懒: 除非你本回合从手牌中弃掉过1张狂兽卡牌，否则你无法使用本卡牌。行动：获得3琥魄。(Use lock in canUseCreature)
  '354': {
    hasAction: true,
    onCreatureAction(api, state, side) {
      api.gainAmber(state, side, 3, '「巨型树懒」爆发行动');
    },
  },

  // 355 哈喇喀: 所有友方侧翼生物获得游击。(Handled in creatureKeywords)
  '355': { passive: true },

  // 356 蜘蛛因卡: 剧毒。打出/收获：击晕1个生物。
  '356': {
    onPlay(api, state, side, ctx) {
      const all = api.allCreatures(state);
      if (all.length > 0) api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, all, '356', 'inka-stun', '选择「蜘蛛因卡」要击晕的生物');
    },
    onReap(api, state, side, cr) {
      const all = api.allCreatures(state);
      if (all.length > 0) api.promptCreature(state, side, cr.uid, cr.card.name, all, '356', 'inka-stun', '选择「蜘蛛因卡」要击晕的生物');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) { f.creature.stunned = true; api.addLog(state, side, `「蜘蛛因卡」击晕了「${f.creature.card.name}」！`, 'combat'); }
    },
  },

  // 357 金德里丝·远射: 遁行。游击。收获：对1个生物造成2点伤害。
  '357': {
    onReap(api, state, side, cr) {
      const all = api.allCreatures(state);
      if (all.length > 0) api.promptCreature(state, side, cr.uid, cr.card.name, all, '357', 'kindrith', '选择「金德里丝·远射」造成 2 点伤害的目标生物');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.dealDamage(state, f.side, f.creature, 2, { killerSide: side });
    },
  },

  // 358 嗅鼻鳄: 游击。(Handled in creatureKeywords)
  '358': { passive: true },

  // 359 疤痕蛮兽卢普: 游击。打出：对1个敌方生物造成2点伤害。
  '359': {
    onPlay(api, state, side, ctx) {
      const oppBl = state.players[api.otherSide(side)].battleline;
      if (oppBl.length > 0) api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, oppBl, '359', 'lupus', '选择「疤痕蛮兽卢普」造成 2 点伤害的敌方生物');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.dealDamage(state, f.side, f.creature, 2, { killerSide: side });
    },
  },

  // 360 猛力虎: 打出：对1个敌方生物造成4点伤害。
  '360': {
    onPlay(api, state, side, ctx) {
      const oppBl = state.players[api.otherSide(side)].battleline;
      if (oppBl.length > 0) api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, oppBl, '360', 'tiger', '选择「猛力虎」造成 4 点伤害的敌方生物');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.dealDamage(state, f.side, f.creature, 4, { killerSide: side });
    },
  },

  // 361 魔壳蟹: 你对手的钥匙费用+1琥魄。(Handled in getForgeCost)
  '361': { passive: true },

  // 362 蘑菇人: 你每有1把尚未锻造的钥匙，蘑菇人得到+3力量。(Handled in getCreaturePower)
  '362': { passive: true },

  // 363 尼弗猿猴: 尼弗猿猴攻击时，忽略嘲讽和遁行。(Handled in getEligibleFightTargets & fight)
  '363': { passive: true },

  // 364 尼弗女王: 每个其他友方野兽生物+1力量，每个其他友方尼弗生物+1力量。(Handled in getCreaturePower)
  '364': { passive: true },

  // 365 食人猴: 打出/收获：对每个其他生物造成2点伤害。
  '365': {
    onPlay(api, state, side, ctx) {
      const others = api.allCreatures(state).filter((c) => c.uid !== ctx.sourceUid);
      api.addLog(state, side, `「食人猴」狂暴，对场上其余 ${others.length} 个生物造成 2 点伤害！`, 'combat');
      for (const cr of others) {
        const f = api.findCreature(state, cr.uid);
        if (f) api.dealDamage(state, f.side, f.creature, 2, { killerSide: side });
      }
    },
    onReap(api, state, side, cr) { UNTAMED_HANDLERS['365']!.onPlay!(api, state, side, { card: cr.card, sourceUid: cr.uid, creature: cr }); },
  },

  // 366 泰莉嘉: 每次你的对手打出1个生物，你获得1琥魄。(Handled in commitPlayHandCard)
  '366': { passive: true },

  // 367 猎手森巫: 每次你打出另一个生物，你获得1琥魄。(Handled in commitPlayHandCard)
  '367': { passive: true },

  // 368 神目森巫: 收获：将1张卡牌从你的弃牌堆返回你的手牌。
  '368': {
    onReap(api, state, side, cr) {
      const disc = state.players[side].discard;
      if (disc.length > 0) api.promptDiscard(state, side, side, cr.uid, cr.card.name, disc, '368', 'witch-eye', '「神目森巫」：从弃牌堆选择 1 张任意卡牌返回手牌');
    },
    onResolvePending(api, state, side, _p, choice) {
      const p = state.players[side];
      const idx = p.discard.findIndex((c) => c.uid === choice);
      if (idx >= 0) {
        const [card] = p.discard.splice(idx, 1);
        if (card) {
          p.hand.push(card);
          api.addLog(state, side, `「神目森巫」将「${card.card.name}」从弃牌堆召回手牌！`, 'info');
        }
      }
    },
  },

  // 369 巨熊之道: 本生物获得突袭2。(Handled in creatureKeywords)
  '369': { passive: true },

  // 370 野狼之道: 本生物获得游击。(Handled in creatureKeywords)
  '370': { passive: true },
};
