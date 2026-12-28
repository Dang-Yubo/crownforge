import type { HouseId } from '../../shared/keyforge-cards.ts';
import type { BattleState, CreatureInPlay, PlayerSide } from '../battle-types.ts';
import type { CardEngineApi, CardHandler } from './card-api.ts';

function startNeutronSharkRound(
  api: CardEngineApi,
  state: BattleState,
  side: PlayerSide,
  sourceUid: string,
  round: number,
): void {
  if (round > 20) return;
  const oppSide = api.otherSide(side);
  const opp = state.players[oppSide];
  if (opp.battleline.length > 0 || opp.artifacts.length > 0) {
    api.promptPermanent(
      state,
      side,
      sourceUid,
      '中子鲨鱼',
      opp.battleline,
      opp.artifacts,
      '146',
      'ns-enemy',
      `「中子鲨鱼」第 ${round} 轮 (1/2)：选择要摧毁的 1 个敌方生物或神器`,
      { round },
    );
    return;
  }
  promptNeutronSharkFriendly(api, state, side, sourceUid, round);
}

function promptNeutronSharkFriendly(
  api: CardEngineApi,
  state: BattleState,
  side: PlayerSide,
  sourceUid: string,
  round: number,
): void {
  const p = state.players[side];
  if (p.battleline.length > 0 || p.artifacts.length > 0) {
    api.promptPermanent(
      state,
      side,
      sourceUid,
      '中子鲨鱼',
      p.battleline,
      p.artifacts,
      '146',
      'ns-friendly',
      `「中子鲨鱼」第 ${round} 轮 (2/2)：选择要摧毁的 1 个友方生物或神器（选自身可中止连锁）`,
      { round },
    );
    return;
  }
  finishNeutronSharkRound(api, state, side, sourceUid, round);
}

function finishNeutronSharkRound(
  api: CardEngineApi,
  state: BattleState,
  side: PlayerSide,
  sourceUid: string,
  round: number,
): void {
  const p = state.players[side];
  if (p.deck.length === 0 && p.discard.length > 0) {
    p.deck.push(...p.discard.splice(0));
    api.shuffle(p.deck);
    api.emitShuffleFx(state, side, '牌库洗回');
  }
  const top = p.deck.pop();
  if (!top) {
    api.addLog(state, side, `「中子鲨鱼」第 ${round} 轮牌库为空，连锁结束。`, 'combat');
    return;
  }
  p.discard.push(top);
  // Per Official FAQ (p35): if Neutron Shark itself left play, stop immediately!
  const sharkAlive = p.battleline.some((c) => c.uid === sourceUid);
  const isLogos = top.card.houseId === 'logos';
  const willRepeat = sharkAlive && !isLogos && round < 20;
  const outcome = !sharkAlive
    ? '中子鲨鱼已离场 · 连锁终止'
    : isLogos
    ? '逻机卡牌 · 连锁结束'
    : '非逻机卡牌 · 再次触发!';
  api.emitDeckTopFx(state, side, top.card, 'discard', outcome);
  api.addLog(
    state,
    side,
    `「中子鲨鱼」第 ${round} 轮弃掉牌库顶「${top.card.name}」（${top.card.house}）——${outcome}。`,
    'combat',
  );
  if (willRepeat) {
    startNeutronSharkRound(api, state, side, sourceUid, round + 1);
  }
}

/** Complete implementations for ALL 53 Logos cards (107–159). */
export const LOGOS_HANDLERS: Record<string, CardHandler> = {
  // 107 弹射死亡夸克: 打出：摧毁1个敌方生物和1个友方生物。只要可以重复完整效果，你可以将本效果重复任意次数。
  '107': {
    onPlay(api, state, side, ctx) {
      const myBl = state.players[side].battleline;
      const oppBl = state.players[api.otherSide(side)].battleline;
      if (myBl.length > 0 && oppBl.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, oppBl, '107', 'bdq-opp', '「弹射死亡夸克」：选择要摧毁的敌方生物');
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      if (pending.effectKey === 'bdq-opp') {
        const myBl = state.players[side].battleline;
        if (myBl.length === 0) return;
        api.promptCreature(state, side, pending.sourceUid, pending.sourceName, myBl, '107', 'bdq-ally', '「弹射死亡夸克」：选择要同时摧毁的友方生物', { oppUid: choice });
      } else if (pending.effectKey === 'bdq-ally') {
        const oppUid = String(pending.extra?.oppUid ?? '');
        const f1 = api.findCreature(state, oppUid);
        const f2 = api.findCreature(state, choice);
        if (f1) api.removeCreature(state, f1.side, f1.creature, 'discard', { killerSide: side });
        if (f2) api.removeCreature(state, f2.side, f2.creature, 'discard', { killerSide: side });
        if (state.players[side].battleline.length > 0 && state.players[api.otherSide(side)].battleline.length > 0) {
          api.promptBinary(state, side, pending.sourceUid, pending.sourceName, ['重复摧毁（敌我各1）', '结束效果'], '107', 'bdq-repeat', '「弹射死亡夸克」：是否再次摧毁 1 个敌方生物和 1 个友方生物？');
        }
      } else if (pending.effectKey === 'bdq-repeat' && choice === '0') {
        const oppBl = state.players[api.otherSide(side)].battleline;
        if (oppBl.length > 0 && state.players[side].battleline.length > 0) {
          api.promptCreature(state, side, pending.sourceUid, pending.sourceName, oppBl, '107', 'bdq-opp', '「弹射死亡夸克」：选择下一个要摧毁的敌方生物');
        }
      }
    },
  },

  // 108 次元门: 打出：本回合剩余时间内，你通过收获获得的任何琥魄改为从你对手处窃取。
  '108': {
    onPlay(api, state, side) {
      state.players[side].dimensionDoorActive = true;
      api.addLog(state, side, '「次元门」开启：本回合收获获得的琥珀改为从对手处窃取！', 'amber');
    },
  },

  // 109 泡腾原则: 打出：每位玩家失去其一半的琥魄（失去的数量向下取整）。获得1枷锁。
  '109': {
    onPlay(api, state, side) {
      const oppSide = api.otherSide(side);
      const pLost = api.loseAmber(state, side, Math.floor(state.players[side].amber / 2));
      const oLost = api.loseAmber(state, oppSide, Math.floor(state.players[oppSide].amber / 2));
      api.addLog(state, side, `「泡腾原则」生效：${api.sideLabel(side)}失去 ${pLost} 琥珀，${api.sideLabel(oppSide)}失去 ${oLost} 琥珀。`, 'amber');
      api.gainChains(state, side, 1);
    },
  },

  // 110 朦胧雾化: 打出：你的对手在其下个回合无法使用生物来战斗。
  '110': {
    onPlay(api, state, side) {
      const oppSide = api.otherSide(side);
      state.players[oppSide].cantFightNextTurn = true;
      api.addLog(state, side, `「朦胧雾化」笼罩：${api.sideLabel(oppSide)}下回合无法使用生物发起战斗！`, 'info');
    },
  },

  // 111 穿越自助: 打出：在你的牌库和弃牌堆中查找1张时间旅行者，将其展示并放入你的手牌。将你的弃牌堆洗入你的牌库。
  '111': {
    onPlay(api, state, side) {
      const p = state.players[side];
      let found = false;
      const dIdx = p.deck.findIndex((c) => c.card.number === '153');
      if (dIdx >= 0) {
        const [tt] = p.deck.splice(dIdx, 1);
        if (tt) { p.hand.push(tt); found = true; }
      } else {
        const gIdx = p.discard.findIndex((c) => c.card.number === '153');
        if (gIdx >= 0) {
          const [tt] = p.discard.splice(gIdx, 1);
          if (tt) { p.hand.push(tt); found = true; }
        }
      }
      p.deck.push(...p.discard.splice(0));
      api.shuffle(p.deck);
      api.emitShuffleFx(state, side, '穿越自助洗牌');
      api.addLog(state, side, found
        ? '「穿越自助」检索「时间旅行者」置入手牌，并将弃牌堆洗回牌库！'
        : '「穿越自助」未找到「时间旅行者」，已将弃牌堆洗回牌库。', 'info');
    },
  },

  // 112 跨次元嫁接: 打出：如果有对手下个回合锻造了钥匙，则其必须给予你所有其剩余的琥魄。
  '112': {
    onPlay(api, state, side) {
      const oppSide = api.otherSide(side);
      state.players[oppSide].interdimensionalGraftNextTurn = true;
      api.addLog(state, side, `「跨次元嫁接」布下陷阱：若${api.sideLabel(oppSide)}下回合熔铸王冠碎片，剩余琥珀将全部转交给我方！`, 'amber');
    },
  },

  // 113 知识就是力量: 打出：选择一项：归档1张卡牌；或你每有1张归档的卡牌获得1琥魄。
  '113': {
    onPlay(api, state, side, ctx) {
      const p = state.players[side];
      if (p.hand.length === 0) {
        if (p.archive.length > 0) api.gainAmber(state, side, p.archive.length, '「知识就是力量」归档转化');
        return;
      }
      api.promptBinary(
        state, side, ctx.sourceUid, ctx.card.name,
        ['归档 1 张手牌', `按归档数获得 ${p.archive.length} 琥珀`],
        '113', 'kip', `「知识就是力量」：选择一项（当前归档区 ${p.archive.length} 张）`,
      );
    },
    onResolvePending(api, state, side, pending, choice) {
      const p = state.players[side];
      if (pending.effectKey === 'kip') {
        if (choice === '0' && p.hand.length > 0) {
          api.promptHand(state, side, pending.sourceUid, pending.sourceName, p.hand, '113', 'kip-arc', '选择 1 张手牌通过「知识就是力量」归档');
        } else if (p.archive.length > 0) {
          api.gainAmber(state, side, p.archive.length, '「知识就是力量」归档转化');
        }
      } else if (pending.effectKey === 'kip-arc') {
        api.archiveCardFromHand(state, side, choice);
      }
    },
  },

  // 114 实验工作: 打出：归档1张卡牌。
  '114': {
    onPlay(api, state, side, ctx) {
      const hand = state.players[side].hand;
      if (hand.length > 0) api.promptHand(state, side, ctx.sourceUid, ctx.card.name, hand, '114', 'arc', '选择 1 张手牌通过「实验工作」归档');
    },
    onResolvePending(api, state, side, _p, choice) {
      api.archiveCardFromHand(state, side, choice);
    },
  },

  // 115 图书馆通行证（勘误）: 打出：本回合剩余时间内，每次你打出另一张卡牌，抽取1张卡牌。清除图书馆通行证。
  '115': {
    onPlay(api, state, side) {
      const stacks = api.addTurnEffect(state, side, 'library-access');
      api.addLog(
        state,
        side,
        `「图书馆通行证」启动并已被清除${stacks > 1 ? `（当前叠加 ×${stacks}）` : ''}：本回合每打出另一张牌额外抽取 ${stacks} 张牌！`,
        'info',
      );
    },
  },

  // 116 神经虹吸: 打出：如果你对手的琥魄多于你，你窃取1琥魄并抽取1张卡牌。
  '116': {
    onPlay(api, state, side) {
      if (state.players[api.otherSide(side)].amber > state.players[side].amber) {
        api.stealAmber(state, side, 1);
        api.drawCards(state, side, 1);
        api.addLog(state, side, '「神经虹吸」窃取 1 琥珀并额外抽取 1 张牌！', 'amber');
      }
    },
  },

  // 117 相位变换: 打出：本回合你可以打出1张非逻机卡牌。
  '117': {
    onPlay(api, state, side) {
      state.players[side].phaseShiftRemaining += 1;
      api.addLog(state, side, '「相位变换」生效：本回合可跨势力打出 1 张非逻机卡牌！', 'info');
    },
  },

  // 118 正电子弹矢: 打出：对1个侧翼生物造成3点伤害。对其相邻生物造成2点伤害。对第二个目标生物的另一个相邻生物造成1点伤害。
  '118': {
    onPlay(api, state, side, ctx) {
      const flanks: CreatureInPlay[] = [];
      for (const s of ['player', 'ai'] as const) {
        const bl = state.players[s].battleline;
        bl.forEach((c, i) => { if (api.isOnFlank(bl, i)) flanks.push(c); });
      }
      if (flanks.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, flanks, '118', 'positron', '选择「正电子弹矢」穿刺起点（侧翼 3 → 相邻 2 → 次邻 1）');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (!f) return;
      const bl = state.players[f.side].battleline;
      const dir = f.index === 0 ? 1 : -1;
      const t1 = bl[f.index];
      const t2 = bl[f.index + dir];
      const t3 = bl[f.index + dir * 2];
      if (t1) api.dealDamage(state, f.side, t1, 3, { killerSide: side });
      if (t2 && bl.includes(t2)) api.dealDamage(state, f.side, t2, 2, { killerSide: side });
      if (t3 && bl.includes(t3)) api.dealDamage(state, f.side, t3, 1, { killerSide: side });
    },
  },

  // 119 随机存取档案: 打出：归档你牌库顶的1张卡牌。
  '119': {
    onPlay(api, state, side) {
      const p = state.players[side];
      if (p.deck.length === 0 && p.discard.length > 0) {
        p.deck.push(...p.discard.splice(0));
        api.shuffle(p.deck);
      }
      const top = p.deck.pop();
      if (top) {
        p.archive.push(top);
        api.emitDeckTopFx(state, side, top.card, 'archive', '随机存取档案', { hiddenFace: side === 'ai' });
        api.addLog(state, side, '「随机存取档案」将牌库顶 1 张卡牌放入归档区。', 'info');
      }
    },
  },

  // 120 远程连接: 打出：使用1个对手的神器，如同它是你的神器。
  '120': {
    onPlay(api, state, side, ctx) {
      const oppArts = state.players[api.otherSide(side)].artifacts;
      if (oppArts.length > 0) {
        api.promptArtifact(state, side, ctx.sourceUid, ctx.card.name, oppArts, '120', 'remote', '选择「远程连接」要远程操控的敌方神器');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findArtifact(state, choice);
      if (f) api.useArtifactAsController(state, side, f.side, f.artifact);
    },
  },

  // 121 时间逆转: 打出：交换你的牌库和你的弃牌堆。随后，混洗你的牌库。
  '121': {
    onPlay(api, state, side) {
      const p = state.players[side];
      const oldDeck = p.deck;
      p.deck = p.discard;
      p.discard = oldDeck;
      api.shuffle(p.deck);
      api.emitShuffleFx(state, side, '时间逆转洗牌');
      api.addLog(state, side, `「时间逆转」交换了牌库（现 ${p.deck.length} 张）与弃牌堆（现 ${p.discard.length} 张）并洗牌！`, 'info');
    },
  },

  // 122 扰频风暴: 打出：你的对手在其下个回合无法打出行动卡牌。
  '122': {
    onPlay(api, state, side) {
      const oppSide = api.otherSide(side);
      state.players[oppSide].cantPlayActionsNextTurn = true;
      api.addLog(state, side, `「扰频风暴」干扰信号：${api.sideLabel(oppSide)}下回合无法打出行动牌！`, 'info');
    },
  },

  // 123 马虎的实验工作: 打出：归档1张卡牌。弃掉1张卡牌。
  '123': {
    onPlay(api, state, side, ctx) {
      const hand = state.players[side].hand;
      if (hand.length > 0) {
        api.promptHand(state, side, ctx.sourceUid, ctx.card.name, hand, '123', 'sloppy-arc', '「马虎的实验工作」(1/2)：选择 1 张手牌归档');
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const p = state.players[side];
      if (pending.effectKey === 'sloppy-arc') {
        api.archiveCardFromHand(state, side, choice);
        if (p.hand.length > 0) {
          api.promptHand(state, side, pending.sourceUid, pending.sourceName, p.hand, '123', 'sloppy-disc', '「马虎的实验工作」(2/2)：选择 1 张手牌弃置');
        }
      } else if (pending.effectKey === 'sloppy-disc') {
        const idx = p.hand.findIndex((c) => c.uid === choice);
        if (idx >= 0) {
          const [rem] = p.hand.splice(idx, 1);
          if (rem) {
            p.discard.push(rem);
            api.addLog(state, side, `「马虎的实验工作」弃置了「${rem.card.name}」。`, 'info');
          }
        }
      }
    },
  },

  // 124 双头放电: 打出：对1个生物造成2点伤害并对另一个生物造成2点伤害。
  '124': {
    onPlay(api, state, side, ctx) {
      const all = api.allCreatures(state);
      if (all.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, all, '124', 'twin-1', '选择「双头放电」第 1 个目标（2 点伤害）');
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      if (pending.effectKey === 'twin-1') {
        const f = api.findCreature(state, choice);
        if (f) api.dealDamage(state, f.side, f.creature, 2, { killerSide: side });
        const others = api.allCreatures(state).filter((c) => c.uid !== choice);
        if (others.length > 0) {
          api.promptCreature(state, side, pending.sourceUid, pending.sourceName, others, '124', 'twin-2', '选择「双头放电」第 2 个目标（2 点伤害）');
        }
      } else if (pending.effectKey === 'twin-2') {
        const f = api.findCreature(state, choice);
        if (f) api.dealDamage(state, f.side, f.creature, 2, { killerSide: side });
      }
    },
  },

  // 125 狂野虫洞: 打出：打出你牌库顶的1张卡牌。
  '125': {
    onPlay(api, state, side) {
      const p = state.players[side];
      if (p.deck.length === 0 && p.discard.length > 0) {
        p.deck.push(...p.discard.splice(0));
        api.shuffle(p.deck);
      }
      const top = p.deck.pop();
      if (top) {
        const played = api.playCardDirectly(state, side, top, { free: true });
        if (played) {
          api.emitDeckTopFx(state, side, top.card, 'play');
          api.addLog(state, side, `「狂野虫洞」直接打出了牌库顶的「${top.card.name}」！`, 'info');
        } else {
          // Official Cannot > Must/Permission & Rule of Six FAQ: card remains on top of deck if it cannot be played
          p.deck.push(top);
          api.emitDeckTopFx(state, side, top.card, 'reveal', '无法打出 · 留于牌库顶');
        }
      }
    },
  },

  // 126 异象深化器: 行动：摧毁1个受到伤害的生物。
  '126': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      const damaged = api.allCreatures(state).filter((c) => c.damage > 0);
      if (damaged.length > 0) {
        api.promptCreature(state, side, art.uid, art.card.name, damaged, '126', 'anomaly', '选择「异象深化器」要摧毁的受伤生物');
      } else {
        api.addLog(state, side, '「异象深化器」发动，但场上没有受伤的生物。', 'info');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
    },
  },

  // 127 混乱传送门: 行动：选择1个势力。展示你牌库顶的1张卡牌。如果其属于该势力，将其打出。
  '127': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      api.promptHouse(state, side, art.uid, art.card.name, state.players[side].houses, '127', 'chaos-portal', '「混乱传送门」：猜测牌库顶卡牌的势力，猜中则直接打出');
    },
    onResolvePending(api, state, side, _p, choice) {
      const p = state.players[side];
      if (p.deck.length === 0 && p.discard.length > 0) {
        p.deck.push(...p.discard.splice(0));
        api.shuffle(p.deck);
      }
      const top = p.deck[p.deck.length - 1];
      if (!top) return;
      if (top.card.houseId === choice) {
        p.deck.pop();
        const played = api.playCardDirectly(state, side, top, { free: true });
        if (played) {
          api.emitDeckTopFx(state, side, top.card, 'play');
          api.addLog(state, side, `「混乱传送门」命中「${top.card.name}」，立即打出！`, 'info');
        } else {
          p.deck.push(top);
          api.emitDeckTopFx(state, side, top.card, 'reveal', '无法打出 · 留于牌库顶');
        }
      } else {
        api.emitDeckTopFx(state, side, top.card, 'reveal');
        api.addLog(state, side, `「混乱传送门」展示了牌库顶「${top.card.name}」（${top.card.house}），未命中。`, 'info');
      }
    },
  },

  // 128 疯狂杀戮机器: 行动：弃掉每位玩家牌库顶的1张卡牌。每弃掉1张卡牌，如果可能，摧毁该卡牌势力的1个生物或1个神器。如果未摧毁2张卡牌，摧毁疯狂杀戮机器。
  '128': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      let destroyed = 0;
      for (const s of ['player', 'ai'] as const) {
        const pl = state.players[s];
        if (pl.deck.length === 0 && pl.discard.length > 0) {
          pl.deck.push(...pl.discard.splice(0));
          api.shuffle(pl.deck);
        }
        const top = pl.deck.pop();
        if (!top) continue;
        pl.discard.push(top);
        api.emitDeckTopFx(state, s, top.card, 'discard', `杀戮机器 · 判定${top.card.house}`);
        const h = top.card.houseId;
        const oppSide = api.otherSide(side);
        // Prefer destroying opponent's creature/artifact of that house, then friendly
        const oppCr = state.players[oppSide].battleline.find((c) => c.card.houseId === h);
        const oppArt = state.players[oppSide].artifacts.find((a) => a.card.houseId === h);
        const myCr = state.players[side].battleline.find((c) => c.card.houseId === h);
        const myArt = state.players[side].artifacts.find((a) => a.card.houseId === h && a.uid !== art.uid);
        if (oppCr) { api.removeCreature(state, oppSide, oppCr, 'discard', { killerSide: side }); destroyed += 1; }
        else if (oppArt) { api.removeArtifact(state, oppSide, oppArt, 'discard'); destroyed += 1; }
        else if (myCr) { api.removeCreature(state, side, myCr, 'discard', { killerSide: side }); destroyed += 1; }
        else if (myArt) { api.removeArtifact(state, side, myArt, 'discard'); destroyed += 1; }
      }
      if (destroyed < 2) {
        const still = api.findArtifact(state, art.uid);
        if (still) api.removeArtifact(state, still.side, still.artifact, 'discard');
        api.addLog(state, side, `「疯狂杀戮机器」仅摧毁了 ${destroyed} 张牌，随即自毁！`, 'combat');
      } else {
        api.addLog(state, side, '「疯狂杀戮机器」成功摧毁了 2 张目标牌！', 'combat');
      }
    },
  },

  // 129 喋语图书馆: 行动：抽取1张卡牌。
  '129': {
    hasAction: true,
    onArtifactAction(api, state, side) {
      api.drawCards(state, side, 1);
      api.addLog(state, side, `「喋语图书馆」发动：${api.sideLabel(side)}抽取了 1 张卡牌。`, 'info');
    },
  },

  // 130 莫比乌斯卷轴: 行动：归档莫比乌斯卷轴和你手牌中最多2张卡牌。
  '130': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      api.removeArtifact(state, side, art, 'archive');
      api.addLog(state, side, '「莫比乌斯卷轴」已自身归档！', 'info');
      const hand = state.players[side].hand;
      if (hand.length > 0) {
        api.promptHand(state, side, art.uid, art.card.name, hand, '130', 'mobius-1', '「莫比乌斯卷轴」(最多 2 张)：选择第 1 张手牌归档（或直接结束）', {
          optional: true,
          skipLabel: '结束归档',
        });
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      api.archiveCardFromHand(state, side, choice);
      if (pending.effectKey === 'mobius-1' && state.players[side].hand.length > 0) {
        api.promptHand(state, side, pending.sourceUid, pending.sourceName, state.players[side].hand, '130', 'mobius-2', '「莫比乌斯卷轴」(剩余 1 张)：可继续选择 1 张手牌归档，或结束', {
          optional: true,
          skipLabel: '结束归档',
        });
      }
    },
  },

  // 131 袋中宇宙: 锻造钥匙时，你可以花费袋中宇宙上的琥魄。行动：将1琥魄从你池中移动到袋中宇宙上。
  '131': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      const p = state.players[side];
      if (p.amber > 0) {
        p.amber -= 1;
        art.amberOnCard = (art.amberOnCard ?? 0) + 1;
        api.emitArtifactAmberStore(state, side, art.uid, 1);
        api.addLog(state, side, `「袋中宇宙」安全存入 1 琥珀（当前存有 ${art.amberOnCard} 琥珀，可用于熔铸）。`, 'amber');
      }
    },
  },

  // 132 斯潘格勒之盒: 行动：清除场上的1个生物。如果你这么做，你的对手获得斯潘格勒之盒的控制权。如果斯潘格勒之盒离场，所有斯潘格勒之盒清除的卡牌返回场上。
  '132': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      const all = api.allCreatures(state);
      if (all.length > 0) {
        api.promptCreature(state, side, art.uid, art.card.name, all, '132', 'spangler', '「斯潘格勒之盒」：选择要封存清除的生物（随后移交神器控制权给对手）');
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const cf = api.findCreature(state, choice);
      const af = api.findArtifact(state, pending.sourceUid);
      if (!cf || !af) return;
      api.purgeCreature(state, cf.side, cf.creature);
      af.artifact.storedCards = [...(af.artifact.storedCards ?? []), { uid: cf.creature.uid, card: cf.creature.card, owner: cf.creature.owner }];
      api.takeControlOfArtifact(state, api.otherSide(side), af.side, af.artifact);
      api.addLog(state, side, `「斯潘格勒之盒」封存了「${cf.creature.card.name}」，控制权移交给${api.sideLabel(api.otherSide(side))}！`, 'info');
    },
    onLeavesPlay(api, state, ownerSide, uid) {
      const af = api.findArtifact(state, uid);
      const stored = af?.artifact.storedCards ?? [];
      for (const inst of stored) {
        const pIdx = state.players[inst.owner].purged.findIndex((c) => c.uid === inst.uid);
        if (pIdx >= 0) state.players[inst.owner].purged.splice(pIdx, 1);
        api.putCreatureIntoPlay(state, inst.owner, inst, { ready: false, flank: 'right' });
      }
      if (stored.length > 0) api.addLog(state, ownerSide, `「斯潘格勒之盒」离场，${stored.length} 个封存生物重返战场！`, 'info');
    },
  },

  // 133 光谱隧道掘进机: 行动：选择1个生物。本回合剩余时间内，视为该生物是侧翼生物且获得：“收获：抽取1张卡牌。”
  '133': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      const myBl = state.players[side].battleline;
      if (myBl.length > 0) {
        api.promptCreature(state, side, art.uid, art.card.name, myBl, '133', 'tunneler', '选择「光谱隧道掘进机」加持的生物（视为侧翼且收获抽1牌）');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) {
        f.creature.tempFlankAndDrawReapThisTurn = true;
        api.addLog(state, side, `「光谱隧道掘进机」加持「${f.creature.card.name}」：本回合视为侧翼且收获抽 1 牌！`, 'info');
      }
    },
  },

  // 134 奇怪的小发明: 你锻造1把钥匙后，摧毁所有生物和神器。(Handled in forgeKeyNow)
  '134': { passive: true },

  // 135 嚎叫的坑洞: 在每位玩家的“抽取卡牌”阶段，该玩家额外补充1张手牌。(Handled in endTurn)
  '135': { passive: true },

  // 136 蝙蝠无人机: 游击。战斗：窃取1琥魄。
  '136': {
    onFight(api, state, attackerSide) {
      api.stealAmber(state, attackerSide, 1);
    },
  },

  // 137 食脑兽: 生物在与食脑兽战斗中被摧毁后，抽取1张卡牌。
  '137': {
    onDestroyEnemyInFight(api, state, mySide) {
      api.drawCards(state, mySide, 1);
      api.addLog(state, mySide, '「食脑兽」击杀敌军，抽取 1 张卡牌！', 'info');
    },
  },

  // 138 戴克斯特: 打出：抢占1琥魄。摧毁：将戴克斯特放到你牌库顶。
  '138': {
    onPlay(api, state, side, ctx) {
      if (ctx.creature) api.captureAmber(state, side, ctx.creature, 1);
    },
    onDestroyed(api, state, ownerSide, cr) {
      const idx = state.players[ownerSide].battleline.indexOf(cr);
      if (idx >= 0) {
        state.players[ownerSide].battleline.splice(idx, 1);
        if (cr.capturedAmber > 0) {
          state.players[api.otherSide(ownerSide)].amber += cr.capturedAmber;
          cr.capturedAmber = 0;
        }
        for (const up of cr.upgrades) state.players[up.owner].discard.push({ uid: up.uid, card: up.card, owner: up.owner });
        state.players[cr.owner].deck.push({ uid: cr.uid, card: cr.card, owner: cr.owner });
        api.addLog(state, ownerSide, '「戴克斯特」被摧毁后回到了牌库顶！', 'info');
        return true;
      }
      return false;
    },
  },

  // 139 书顿博士: 收获：抽取1张卡牌。
  '139': {
    onReap(api, state, side) {
      api.drawCards(state, side, 1);
      api.addLog(state, side, '「书顿博士」收获抽 1 张牌。', 'info');
    },
  },

  // 140 爱索特拉博士: 打出：你的对手每有1把锻造完毕的钥匙，你获得1琥魄。
  '140': {
    onPlay(api, state, side) {
      const oppCrowns = state.players[api.otherSide(side)].crowns;
      if (oppCrowns > 0) api.gainAmber(state, side, oppCrowns, '「爱索特拉博士」观测敌方王冠');
    },
  },

  // 141 嗜睡体（对齐官方FAQ：被收集样本/群体诱拐放入对手档案的我方生物离开时改为回手，不视为弃掉也不给琥珀）
  '141': {
    onPlay(api, state, side) {
      const opp = state.players[api.otherSide(side)];
      const foreignMap = opp.archiveForeignOwners ?? {};
      const items = opp.archive.splice(0);
      let discardedCount = 0;
      let returnedForeign = 0;
      for (const inst of items) {
        const trueOwner = foreignMap[inst.uid];
        if (trueOwner && trueOwner !== opp.side) {
          state.players[trueOwner].hand.push(inst);
          returnedForeign += 1;
        } else {
          opp.discard.push(inst);
          discardedCount += 1;
        }
      }
      opp.archiveForeignOwners = {};
      if (discardedCount > 0) api.gainAmber(state, side, discardedCount, '「嗜睡体」清毁敌方归档');
      if (returnedForeign > 0) api.addLog(state, side, `「嗜睡体」触发：${returnedForeign} 张被诱拐卡牌改回原所有者手牌（不计弃掉）。`, 'info');
    },
  },

  // 142 甘尼米档案管理员: 收获：归档1张卡牌。
  '142': {
    onReap(api, state, side, cr) {
      const hand = state.players[side].hand;
      if (hand.length > 0) api.promptHand(state, side, cr.uid, cr.card.name, hand, '142', 'arc', '选择 1 张手牌通过「甘尼米档案管理员」归档');
    },
    onResolvePending(api, state, side, _p, choice) {
      api.archiveCardFromHand(state, side, choice);
    },
  },

  // 143 哈兰·心锁: 打出：控制1个敌方侧翼生物，直到哈兰·心锁离场。
  '143': {
    onPlay(api, state, side, ctx) {
      const oppBl = state.players[api.otherSide(side)].battleline;
      const flanks = oppBl.filter((_c, i) => api.isOnFlank(oppBl, i));
      if (flanks.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, flanks, '143', 'mindlock', '选择「哈兰·心锁」控制的敌方侧翼生物');
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const f = api.findCreature(state, choice);
      if (f && f.side !== side) {
        api.takeControlOfCreature(state, side, f.side, f.creature, pending.sourceUid);
        api.addLog(state, side, `「哈兰·心锁」控制了「${f.creature.card.name}」！`, 'info');
      }
    },
    onLeavesPlay(api, state, ownerSide, uid) {
      const oppSide = api.otherSide(ownerSide);
      const stolen = state.players[ownerSide].battleline.filter((c) => c.stolenByUid === uid);
      for (const cr of stolen) {
        cr.stolenByUid = null;
        api.takeControlOfCreature(state, oppSide, ownerSide, cr);
        api.addLog(state, ownerSide, `「哈兰·心锁」离场，「${cr.card.name}」回归原控制者！`, 'info');
      }
    },
  },

  // 144 “冒险家”吉诃: 游击。战斗：抽取1张卡牌。
  '144': {
    onFight(api, state, attackerSide) {
      api.drawCards(state, attackerSide, 1);
      api.addLog(state, attackerSide, '「“冒险家”吉诃」战斗抽取 1 张牌！', 'info');
    },
  },

  // 145 母机: 在你的“抽取卡牌”阶段，你额外补充1张手牌。(Handled in endTurn)
  '145': { passive: true },

  // 146 中子鲨鱼（对齐官方规则与 P35 FAQ：由操控者逐一选择摧毁的敌方/友方生物或神器，弃掉牌库顶并展示判定；若中子鲨鱼自身已离场则不再触发后续连锁！）
  '146': {
    onPlay(api, state, side, ctx) {
      startNeutronSharkRound(api, state, side, ctx.sourceUid, 1);
    },
    onFight(api, state, side, cr) {
      startNeutronSharkRound(api, state, side, cr.uid, 1);
    },
    onReap(api, state, side, cr) {
      startNeutronSharkRound(api, state, side, cr.uid, 1);
    },
    onResolvePending(api, state, side, pending, choice) {
      const round = Number(pending.extra?.round ?? 1);
      if (pending.effectKey === 'ns-enemy') {
        const oppSide = api.otherSide(side);
        const fc = api.findCreature(state, choice);
        const fa = fc ? null : api.findArtifact(state, choice);
        if (fc && fc.side === oppSide) {
          api.removeCreature(state, oppSide, fc.creature, 'discard', { killerSide: side });
          api.addLog(state, side, `「中子鲨鱼」第 ${round} 轮摧毁了敌方生物「${fc.creature.card.name}」！`, 'combat');
        } else if (fa && fa.side === oppSide) {
          api.removeArtifact(state, oppSide, fa.artifact, 'discard');
          api.addLog(state, side, `「中子鲨鱼」第 ${round} 轮摧毁了敌方神器「${fa.artifact.card.name}」！`, 'combat');
        }
        promptNeutronSharkFriendly(api, state, side, pending.sourceUid, round);
      } else if (pending.effectKey === 'ns-friendly') {
        const fc = api.findCreature(state, choice);
        const fa = fc ? null : api.findArtifact(state, choice);
        if (fc && fc.side === side) {
          api.removeCreature(state, side, fc.creature, 'discard', { killerSide: side });
          api.addLog(state, side, `「中子鲨鱼」第 ${round} 轮摧毁了友方生物「${fc.creature.card.name}」！`, 'combat');
        } else if (fa && fa.side === side) {
          api.removeArtifact(state, side, fa.artifact, 'discard');
          api.addLog(state, side, `「中子鲨鱼」第 ${round} 轮摧毁了友方神器「${fa.artifact.card.name}」！`, 'combat');
        }
        finishNeutronSharkRound(api, state, side, pending.sourceUid, round);
      }
    },
  },

  // 147 新生代考古学家: 行动：从你的弃牌堆中归档1张卡牌。
  '147': {
    hasAction: true,
    onCreatureAction(api, state, side, cr) {
      const disc = state.players[side].discard;
      if (disc.length > 0) {
        api.promptDiscard(state, side, side, cr.uid, cr.card.name, disc, '147', 'arch-disc', '选择「新生代考古学家」从弃牌堆归档的卡牌');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const p = state.players[side];
      const idx = p.discard.findIndex((c) => c.uid === choice);
      if (idx >= 0) {
        const [inst] = p.discard.splice(idx, 1);
        if (inst) {
          p.archive.push(inst);
          api.emitZoneFly(state, {
            fromSide: side,
            toSide: side,
            fromZone: 'discard',
            cardNumber: inst.card.number,
            cardName: inst.card.name,
            dest: 'archive',
            detail: '弃牌堆归档',
          });
          api.addLog(state, side, `「新生代考古学家」从弃牌堆归档了「${inst.card.name}」！`, 'info');
        }
      }
    },
  },

  // 148 火星人学家奥兹默: 遁行。战斗/收获：治疗1个火星生物的3点伤害，或击晕1个火星生物。
  '148': {
    onFight(api, state, side, cr) {
      const mars = api.allCreatures(state).filter((c) => c.card.houseId === 'mars');
      if (mars.length > 0) {
        api.promptBinary(state, side, cr.uid, cr.card.name, ['击晕 1 个火星生物', '治疗 1 个火星生物 3 点伤害'], '148', 'ozmo-mode', '「火星人学家奥兹默」：选择效果');
      }
    },
    onReap(api, state, side, cr) {
      LOGOS_HANDLERS['148']!.onFight!(api, state, side, cr, cr);
    },
    onResolvePending(api, state, side, pending, choice) {
      const mars = api.allCreatures(state).filter((c) => c.card.houseId === 'mars');
      if (pending.effectKey === 'ozmo-mode') {
        if (choice === '0') api.promptCreature(state, side, pending.sourceUid, pending.sourceName, mars, '148', 'ozmo-stun', '选择要击晕的火星生物');
        else api.promptCreature(state, side, pending.sourceUid, pending.sourceName, mars, '148', 'ozmo-heal', '选择要治疗 3 点伤害的火星生物');
      } else if (pending.effectKey === 'ozmo-stun') {
        const f = api.findCreature(state, choice);
        if (f) { f.creature.stunned = true; api.addLog(state, side, `「火星人学家奥兹默」击晕了「${f.creature.card.name}」！`, 'combat'); }
      } else if (pending.effectKey === 'ozmo-heal') {
        const f = api.findCreature(state, choice);
        if (f) { const h = api.healCreature(f.creature, 3, state, f.side); api.addLog(state, side, `「火星人学家奥兹默」治疗了「${f.creature.card.name}」${h} 点伤害！`, 'info'); }
      }
    },
  },

  // 149 精神飞虫: 打出/收获：查看你对手的手牌。
  '149': {
    onPlay(api, state, side) {
      const opp = state.players[api.otherSide(side)];
      const names = opp.hand.map((c) => `「${c.card.name}」`).join('、');
      api.addLog(state, side, `「精神飞虫」窥视了${api.sideLabel(api.otherSide(side))}手牌（${opp.hand.length}张）：${names || '无'}`, 'info');
    },
    onReap(api, state, side, cr) {
      LOGOS_HANDLERS['149']!.onPlay!(api, state, side, { card: cr.card, sourceUid: cr.uid, creature: cr });
    },
  },

  // 150 复刻体: 收获：触发场上另一个生物的收获效果，如同你控制该生物。（不横置该生物。）
  '150': {
    onReap(api, state, side, cr) {
      const others = api.allCreatures(state).filter((c) => c.uid !== cr.uid && c.card.number !== '150');
      if (others.length > 0) {
        api.promptCreature(state, side, cr.uid, cr.card.name, others, '150', 'replicator', '选择「复刻体」复制其收获效果的生物');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) {
        api.addLog(state, side, `「复刻体」复制触发了「${f.creature.card.name}」的收获效果！`, 'info');
        api.triggerReapEffect(state, side, f.creature);
      }
    },
  },

  // 151 研究型替工者: 摧毁：归档你牌库顶的1张卡牌。
  '151': {
    onDestroyed(api, state, ownerSide) {
      const p = state.players[ownerSide];
      if (p.deck.length === 0 && p.discard.length > 0) {
        p.deck.push(...p.discard.splice(0));
        api.shuffle(p.deck);
      }
      const top = p.deck.pop();
      if (top) {
        p.archive.push(top);
        api.emitDeckTopFx(state, ownerSide, top.card, 'archive', '研究型替工者遗愿', { hiddenFace: ownerSide === 'ai' });
        api.addLog(state, ownerSide, '「研究型替工者」摧毁遗愿：将牌库顶 1 张牌放入归档区！', 'info');
      }
    },
  },

  // 152 时间跃迁猪: 打出：你的对手在其下个回合无法使用任何卡牌。（仍然可以打出和弃掉卡牌。）
  '152': {
    onPlay(api, state, side) {
      const oppSide = api.otherSide(side);
      state.players[oppSide].cantUseCardsNextTurn = true;
      api.addLog(state, side, `「时间跃迁猪」生效：${api.sideLabel(oppSide)}下回合无法使用场上生物和神器！`, 'info');
    },
  },

  // 153 时间旅行者: 打出：抽取2张卡牌。行动：将时间旅行者洗入你的牌库。
  '153': {
    hasAction: true,
    onPlay(api, state, side) {
      api.drawCards(state, side, 2);
      api.addLog(state, side, `「时间旅行者」穿越入场，${api.sideLabel(side)}抽取了 2 张卡牌！`, 'info');
    },
    onCreatureAction(api, state, side, cr) {
      api.removeCreature(state, side, cr, 'deck-shuffle');
      api.addLog(state, side, `「时间旅行者」发动行动异能，重新洗入${api.sideLabel(side)}牌库！`, 'info');
    },
  },

  // 154 泰坦型机工: 泰坦型机工在侧翼时，所有钥匙费用-1琥魄。(Handled in getForgeCost)
  '154': { passive: true },

  // 155 窥窃理论家: 遁行。收获：选择1个势力。展示你牌库顶的1张卡牌。如果其属于该势力，将其归档并获得1琥魄。否则，将其弃掉。
  '155': {
    onReap(api, state, side, cr) {
      api.promptHouse(state, side, cr.uid, cr.card.name, state.players[side].houses, '155', 'theorist', '「窥窃理论家」：猜测牌库顶势力，猜中归档并 +1 琥珀');
    },
    onResolvePending(api, state, side, _p, choice) {
      const p = state.players[side];
      if (p.deck.length === 0 && p.discard.length > 0) {
        p.deck.push(...p.discard.splice(0));
        api.shuffle(p.deck);
      }
      const top = p.deck.pop();
      if (!top) return;
      if (top.card.houseId === choice) {
        p.archive.push(top);
        api.emitDeckTopFx(state, side, top.card, 'archive', '猜中势力 · 归档并 +1 琥珀');
        api.gainAmber(state, side, 1, `「窥窃理论家」猜中「${top.card.name}」`);
      } else {
        p.discard.push(top);
        api.emitDeckTopFx(state, side, top.card, 'discard', '未猜中势力 · 弃置');
        api.addLog(state, side, `「窥窃理论家」翻出「${top.card.name}」（${top.card.house}），未猜中已弃置。`, 'info');
      }
    },
  },

  // 156 维兰鉴定师: 每次你使用1个神器，获得1琥魄。(Handled in useArtifactAction)
  '156': { passive: true },

  // 157 实验疗法（勘误）: 本生物使用时可以视为属于当前势力。打出：击晕并横置本生物。
  '157': {
    onPlay(api, state, side, ctx) {
      if (ctx.attachedTo) {
        ctx.attachedTo.creature.stunned = true;
        ctx.attachedTo.creature.exhausted = true;
        api.addLog(state, side, `「实验疗法」附着于「${ctx.attachedTo.creature.card.name}」：使用时可视为属于当前势力（已击晕并横置）。`, 'info');
      }
    },
  },

  // 158 火箭长靴: 本生物获得：“战斗/收获：如果这是本回合中第一次使用本生物，将其重整。”(Handled in fight & reap hooks)
  '158': { passive: true },

  // 159 易位便鞋: 本生物获得：“行动：交换本生物和战线上的另一个友方生物。你本回合可以使用交换后的该生物。”
  '159': {
    hasAction: true,
    onCreatureAction(api, state, side, cr) {
      const others = state.players[side].battleline.filter((c) => c.uid !== cr.uid);
      if (others.length > 0) {
        api.promptCreature(state, side, cr.uid, cr.card.name, others, '159', 'slippers', '「易位便鞋」：选择交换位置并在本回合可跨势力使用的友方生物');
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      api.swapFriendlyCreatures(state, side, pending.sourceUid, choice);
      const target = api.findCreature(state, choice);
      if (target && target.side === side) {
        target.creature.tempUsableThisTurn = true;
        api.addLog(state, side, `「易位便鞋」交换了位置，「${target.creature.card.name}」本回合可立即使用！`, 'info');
      }
    },
  },
};
