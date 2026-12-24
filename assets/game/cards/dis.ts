import type { HouseId } from '../../shared/keyforge-cards.ts';
import type { CreatureInPlay } from '../battle-types.ts';
import type { CardHandler } from './card-api.ts';

const ALL_HOUSES: readonly HouseId[] = ['brobnar', 'dis', 'logos', 'mars', 'sanctum', 'shadows', 'untamed'];

/** Complete implementations for ALL 54 Dis cards (053–106). */
export const DIS_HANDLERS: Record<string, CardHandler> = {
  // 053 公平游戏: 打出：弃掉你对手牌库顶的1张卡牌并展示其手牌。以此方式展示的手牌中每有1张弃掉卡牌的势力，你获得1琥魄。你的对手对你重复此前的效果。
  '053': {
    onPlay(api, state, side) {
      const runFor = (gainer: 'player' | 'ai', victim: 'player' | 'ai') => {
        const vp = state.players[victim];
        if (vp.deck.length === 0 && vp.discard.length > 0) {
          vp.deck.push(...vp.discard.splice(0));
          api.shuffle(vp.deck);
        }
        const top = vp.deck.pop();
        if (!top) return;
        vp.discard.push(top);
        api.emitDeckTopFx(state, victim, top.card, 'discard');
        const matches = vp.hand.filter((c) => c.card.houseId === top.card.houseId).length;
        if (matches > 0) api.gainAmber(state, gainer, matches, `「公平游戏」命中「${top.card.house}」`);
        else api.addLog(state, gainer, `「公平游戏」弃掉${api.sideLabel(victim)}牌库顶「${top.card.name}」（${top.card.house}），手牌无匹配。`, 'info');
      };
      runFor(side, api.otherSide(side));
      runFor(api.otherSide(side), side);
    },
  },

  // 054 亡者复苏: 打出：选择1个势力。将所有该势力的生物从你的弃牌堆返回你的手牌。获得1枷锁。
  '054': {
    onPlay(api, state, side, ctx) {
      api.promptHouse(state, side, ctx.sourceUid, ctx.card.name, state.players[side].houses, '054', 'arise', '「亡者复苏」：选择 1 个势力，将该势力所有生物从弃牌堆返回手牌');
    },
    onResolvePending(api, state, side, _p, choice) {
      const h = choice as HouseId;
      const p = state.players[side];
      const keep = [];
      let returned = 0;
      for (const c of p.discard) {
        if (c.card.houseId === h && c.card.type === '生物') {
          p.hand.push(c);
          returned += 1;
        } else {
          keep.push(c);
        }
      }
      p.discard = keep;
      api.addLog(state, side, `「亡者复苏」将 ${returned} 个生物从弃牌堆召回手牌！`, 'info');
      api.gainChains(state, side, 1);
    },
  },

  // 055 控制弱者: 打出：选择你对手身份卡牌上的1个势力。你的对手下个回合必须选择该势力作为其当前势力。
  '055': {
    onPlay(api, state, side, ctx) {
      const opp = state.players[api.otherSide(side)];
      api.promptHouse(state, side, ctx.sourceUid, ctx.card.name, opp.houses, '055', 'force-house', '「控制弱者」：强制对手下回合必须选择的势力');
    },
    onResolvePending(api, state, side, _p, choice) {
      const oppSide = api.otherSide(side);
      state.players[oppSide].forcedHouseNextTurn = choice as HouseId;
      api.addLog(state, side, `「控制弱者」生效：${api.sideLabel(oppSide)}下回合必须选择指定势力！`, 'info');
    },
  },

  // 056 湮灭蔓延: 打出：清除1个弃牌堆中最多2张卡牌。
  '056': {
    onPlay(api, state, side, ctx) {
      const oppSide = api.otherSide(side);
      const hasOpp = state.players[oppSide].discard.length > 0;
      const hasMy = state.players[side].discard.length > 0;
      if (!hasOpp && !hasMy) return;
      if (hasOpp && hasMy) {
        api.promptBinary(state, side, ctx.sourceUid, ctx.card.name, ['清除敌方弃牌堆（最多2张）', '清除我方弃牌堆（最多2张）'], '056', 'pick-pile', '「湮灭蔓延」：选择要清除的弃牌堆');
        return;
      }
      const targetSide = hasOpp ? oppSide : side;
      api.promptDiscard(state, side, targetSide, ctx.sourceUid, ctx.card.name, state.players[targetSide].discard, '056', 'purge-1', '「湮灭蔓延」(最多 2 张)：选择第 1 张要清除的弃牌（可随时结束）', {
        optional: true,
        skipLabel: '结束清除',
        extra: { left: 2, owner: targetSide },
      });
    },
    onResolvePending(api, state, side, pending, choice) {
      if (pending.effectKey === 'pick-pile') {
        const targetSide = choice === '0' ? api.otherSide(side) : side;
        if (state.players[targetSide].discard.length > 0) {
          api.promptDiscard(state, side, targetSide, pending.sourceUid, pending.sourceName, state.players[targetSide].discard, '056', 'purge-1', '「湮灭蔓延」(最多 2 张)：选择第 1 张要清除的弃牌（可随时结束）', {
            optional: true,
            skipLabel: '结束清除',
            extra: { left: 2, owner: targetSide },
          });
        }
        return;
      }
      const ownerSide = (pending.extra?.owner as 'player' | 'ai') ?? api.otherSide(side);
      const left = Number(pending.extra?.left ?? 1) - 1;
      const purged = api.purgeFromDiscard(state, ownerSide, choice);
      if (purged) api.addLog(state, side, `「湮灭蔓延」清除了「${purged.card.name}」。`, 'info');
      if (left > 0 && state.players[ownerSide].discard.length > 0) {
        api.promptDiscard(state, side, ownerSide, pending.sourceUid, pending.sourceName, state.players[ownerSide].discard, '056', 'purge-2', '「湮灭蔓延」(剩余 1 张)：可继续选择 1 张清除，或结束选择', {
          optional: true,
          skipLabel: '结束清除',
          extra: { left, owner: ownerSide },
        });
      }
    },
  },

  // 057 末日之舞: 打出：选择1个数字。摧毁所有力量等同于该数字的生物。
  '057': {
    onPlay(api, state, side, ctx) {
      const powers = new Set<number>();
      for (const s of ['player', 'ai'] as const) {
        for (const cr of state.players[s].battleline) powers.add(api.getCreaturePower(state, s, cr));
      }
      const list = [...powers].sort((a, b) => a - b);
      if (list.length === 0) return;
      api.promptNumber(state, side, ctx.sourceUid, ctx.card.name, list, '057', 'doom-num', '「末日之舞」：选择 1 个力量数值，摧毁场上所有该力量的生物');
    },
    onResolvePending(api, state, side, _p, choice) {
      const targetPower = Number(choice);
      const targets = api.allCreatures(state).filter((cr) => {
        const f = api.findCreature(state, cr.uid);
        return f ? api.getCreaturePower(state, f.side, f.creature) === targetPower : false;
      });
      for (const cr of targets) {
        const f = api.findCreature(state, cr.uid);
        if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
      }
      api.addLog(state, side, `「末日之舞」选择了力量 ${targetPower}，摧毁了 ${targets.length} 个生物！`, 'combat');
    },
  },

  // 058 恐惧: 打出：将1个敌方生物返回其所有者的手牌。
  '058': {
    onPlay(api, state, side, ctx) {
      const opp = state.players[api.otherSide(side)];
      if (opp.battleline.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, opp.battleline, '058', 'fear', '选择「恐惧」返回手牌的敌方生物');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) {
        api.removeCreature(state, f.side, f.creature, 'hand');
        api.addLog(state, side, `「恐惧」将「${f.creature.card.name}」返回其所有者手牌！`, 'info');
      }
    },
  },

  // 059 冥府通路: 打出：摧毁所有生物。获得3枷锁。
  '059': {
    onPlay(api, state, side) {
      const all = api.allCreatures(state);
      for (const cr of all) {
        const f = api.findCreature(state, cr.uid);
        if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
      }
      api.addLog(state, side, `「冥府通路」打开，摧毁了场上全部 ${all.length} 个生物！`, 'combat');
      api.gainChains(state, side, 3);
    },
  },

  // 060 盯梢小鬼: 打出：对1个生物造成3点伤害。如果它未被摧毁，其所有者弃掉1张随机手牌。
  '060': {
    onPlay(api, state, side, ctx) {
      const all = api.allCreatures(state);
      if (all.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, all, '060', 'imp-dmg', '选择「盯梢小鬼」造成 3 点伤害的生物（未死则其控制者随机弃 1 牌）');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (!f) return;
      const res = api.dealDamage(state, f.side, f.creature, 3, { killerSide: side });
      if (!res.destroyed) api.discardRandomHandCard(state, f.side);
    },
  },

  // 061 内心罪责: 打出：摧毁所有拥有琥魄的生物。
  '061': {
    onPlay(api, state, side) {
      const targets = api.allCreatures(state).filter((c) => c.capturedAmber > 0);
      for (const cr of targets) {
        const f = api.findCreature(state, cr.uid);
        if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
      }
      api.addLog(state, side, `「内心罪责」摧毁了 ${targets.length} 个携带琥珀的生物！`, 'combat');
    },
  },

  // 062 冥府之手: 打出：摧毁1个不在侧翼的生物。
  '062': {
    onPlay(api, state, side, ctx) {
      const nonFlank: CreatureInPlay[] = [];
      for (const s of ['player', 'ai'] as const) {
        const bl = state.players[s].battleline;
        bl.forEach((cr, i) => {
          if (!api.isOnFlank(bl, i)) nonFlank.push(cr);
        });
      }
      if (nonFlank.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, nonFlank, '062', 'hand-dis', '选择「冥府之手」要摧毁的非侧翼生物');
      } else {
        api.addLog(state, side, '「冥府之手」发动，但场上没有非侧翼生物。', 'info');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) {
        api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
        api.addLog(state, side, `「冥府之手」摧毁了「${f.creature.card.name}」！`, 'combat');
      }
    },
  },

  // 063 百鬼大祭: 打出：摧毁所有冥府生物。每位玩家控制的生物中，每有1个以此方式被摧毁的生物，该玩家获得1琥魄。
  '063': {
    onPlay(api, state, side) {
      for (const s of ['player', 'ai'] as const) {
        const disList = state.players[s].battleline.filter((c) => c.card.houseId === 'dis');
        for (const cr of disList) api.removeCreature(state, s, cr, 'discard', { killerSide: side });
        if (disList.length > 0) api.gainAmber(state, s, disList.length, '「百鬼大祭」冥府献祭');
      }
    },
  },

  // 064 痛苦触手（勘误）: 打出：对每个生物造成1点伤害。如果你的对手上个回合锻造过钥匙，改为对每个生物造成4点伤害。
  '064': {
    onPlay(api, state, side) {
      const opp = state.players[api.otherSide(side)];
      const dmg = opp.forgedKeyLastTurn ? 4 : 1;
      api.addLog(state, side, `「痛苦触手」扫过全场，对每个生物造成 ${dmg} 点伤害${opp.forgedKeyLastTurn ? '（对手上回合熔铸过王冠碎片，改为 4 点伤害！）' : ''}！`, 'combat');
      for (const cr of api.allCreatures(state)) {
        const f = api.findCreature(state, cr.uid);
        if (f) api.dealDamage(state, f.side, f.creature, dmg, { killerSide: side });
      }
    },
  },

  // 065 歇斯底里: 打出：将所有生物返回其所有者的手牌。
  '065': {
    onPlay(api, state, side) {
      const all = api.allCreatures(state);
      for (const cr of all) {
        const f = api.findCreature(state, cr.uid);
        if (f) api.removeCreature(state, f.side, f.creature, 'hand');
      }
      api.addLog(state, side, `「歇斯底里」将场上全部 ${all.length} 个生物返回各自所有者手牌！`, 'info');
    },
  },

  // 066 碎钥铁锤: 打出：如果你的对手上个回合锻造过钥匙，将其熔毁。你的对手获得6琥魄。
  '066': {
    onPlay(api, state, side) {
      const oppSide = api.otherSide(side);
      const opp = state.players[oppSide];
      if (opp.forgedKeyLastTurn && opp.crowns > 0) {
        api.unforgeOpponentKey(state, oppSide, '「碎钥铁锤」');
      } else {
        api.addLog(state, side, `「碎钥铁锤」发动，${api.sideLabel(oppSide)}上回合未熔铸王冠碎片。`, 'info');
      }
      api.gainAmber(state, oppSide, 6, '「碎钥铁锤」补偿');
    },
  },

  // 067 心灵倒刺: 打出：你的对手弃掉1张随机手牌。
  '067': {
    onPlay(api, state, side) {
      api.discardRandomHandCard(state, api.otherSide(side));
    },
  },

  // 068 万魔喧嚣: 打出：每个未受伤害的生物抢占其对手的1琥魄。
  '068': {
    onPlay(api, state, side) {
      let total = 0;
      for (const s of ['player', 'ai'] as const) {
        for (const cr of state.players[s].battleline) {
          if (cr.damage === 0) total += api.captureAmber(state, s, cr, 1);
        }
      }
      api.addLog(state, side, `「万魔喧嚣」生效，未受伤生物共抢占了 ${total} 琥珀！`, 'amber');
    },
  },

  // 069 骚灵作祟: 打出：使用1个任意玩家控制的神器，如同它是你的神器。摧毁该神器。
  '069': {
    onPlay(api, state, side, ctx) {
      const arts = api.allArtifacts(state);
      if (arts.length > 0) {
        api.promptArtifact(state, side, ctx.sourceUid, ctx.card.name, arts, '069', 'poltergeist', '选择「骚灵作祟」要借用并摧毁的神器');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findArtifact(state, choice);
      if (!f) return;
      api.useArtifactAsController(state, side, f.side, f.artifact);
      // Destroy if still in play
      const still = api.findArtifact(state, f.artifact.uid);
      if (still) {
        api.removeArtifact(state, still.side, still.artifact, 'discard');
        api.addLog(state, side, `「骚灵作祟」摧毁了神器「${still.artifact.card.name}」！`, 'combat');
      }
    },
  },

  // 070 赤热护甲: 打出：直到本回合结束前，每个具有护甲的敌方生物失去其护甲，且其每有1点以此方式失去的护甲，对其造成1点伤害。
  '070': {
    onPlay(api, state, side) {
      const oppSide = api.otherSide(side);
      const list = [...state.players[oppSide].battleline];
      let hits = 0;
      for (const cr of list) {
        const armor = api.getCreatureArmor(state, oppSide, cr);
        if (armor > 0) {
          cr.armorRemovedThisTurn = true;
          api.dealDamage(state, oppSide, cr, armor, { ignoreArmor: true, killerSide: side });
          hits += 1;
        }
      }
      api.addLog(state, side, `「赤热护甲」灼烧了 ${hits} 个带护甲的${api.sideLabel(oppSide)}生物！`, 'combat');
    },
  },

  // 071 三道厄运（对齐 P12 官方词汇表「一组力量最高的生物」：最高力量必选，末位力量平手时由当前玩家挑选！）
  '071': {
    onPlay(api, state, side, ctx) {
      const all = api.allCreatures(state).map((cr) => {
        const f = api.findCreature(state, cr.uid)!;
        return { cr, side: f.side, power: api.getCreaturePower(state, f.side, cr) };
      });
      if (all.length === 0) return;
      all.sort((a, b) => b.power - a.power);
      if (all.length <= 3) {
        for (const item of all) {
          const f = api.findCreature(state, item.cr.uid);
          if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
        }
        api.addLog(state, side, `「三道厄运」降临，摧毁了场上全部 ${all.length} 个生物！`, 'combat');
        return;
      }
      const cutoffPower = all[2]!.power;
      const strictlyHigher = all.filter((x) => x.power > cutoffPower);
      const tiedAtCutoff = all.filter((x) => x.power === cutoffPower);
      for (const item of strictlyHigher) {
        const f = api.findCreature(state, item.cr.uid);
        if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
      }
      const needFromTied = 3 - strictlyHigher.length;
      if (tiedAtCutoff.length <= needFromTied) {
        for (const item of tiedAtCutoff) {
          const f = api.findCreature(state, item.cr.uid);
          if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
        }
        api.addLog(state, side, '「三道厄运」降临，摧毁了力量最高的 3 个生物！', 'combat');
      } else {
        api.promptCreature(
          state, side, ctx.sourceUid, ctx.card.name,
          tiedAtCutoff.map((x) => x.cr),
          '071', 'fates-tie',
          `「三道厄运」：多个力量 ${cutoffPower} 的生物平手，请选择要摧毁的生物（剩余 ${needFromTied} 个）`,
          { left: needFromTied, power: cutoffPower },
        );
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
      const left = Number(pending.extra?.left ?? 1) - 1;
      const cutoffPower = Number(pending.extra?.power ?? 0);
      if (left > 0) {
        const remain = api.allCreatures(state).filter((cr) => {
          const cf = api.findCreature(state, cr.uid);
          return cf ? api.getCreaturePower(state, cf.side, cf.creature) === cutoffPower : false;
        });
        if (remain.length > 0) {
          api.promptCreature(state, side, pending.sourceUid, pending.sourceName, remain, '071', 'fates-tie', `「三道厄运」：继续选择力量 ${cutoffPower} 的平手生物（剩余 ${left} 个）`, { left, power: cutoffPower });
        }
      }
    },
  },

  // 072 歼灭仪式: 生物将要从场上进入弃牌堆时，改为将其清除。(Handled in removeCreature)
  '072': { passive: true },

  // 073 支配者饰物: 行动：使用1个友方生物。
  '073': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      const ready = state.players[side].battleline.filter((c) => !c.exhausted);
      if (ready.length > 0) {
        api.promptCreature(state, side, art.uid, art.card.name, ready, '073', 'bauble', '选择「支配者饰物」要本回合跨势力使用的重整友方生物');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f && f.side === side) {
        f.creature.tempUsableThisTurn = true;
        api.addLog(state, side, `「支配者饰物」激活了「${f.creature.card.name}」，本回合可立即使用！`, 'info');
      }
    },
  },

  // 074 冥府钥匙: 万能：牺牲冥府钥匙。摧毁所有生物。
  '074': {
    hasOmni: true,
    onArtifactAction(api, state, side, art) {
      api.removeArtifact(state, side, art, 'discard');
      const all = api.allCreatures(state);
      for (const cr of all) {
        const f = api.findCreature(state, cr.uid);
        if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
      }
      api.addLog(state, side, `${api.sideLabel(side)}牺牲「冥府钥匙」，摧毁了场上全部 ${all.length} 个生物！`, 'combat');
    },
  },

  // 075 碎梦鞭梢: 行动：你对手下个回合中钥匙费用+3琥魄。
  '075': {
    hasAction: true,
    onArtifactAction(api, state, side) {
      const oppSide = api.otherSide(side);
      state.players[oppSide].extraForgeCostNextTurn += 3;
      api.addLog(state, side, `「碎梦鞭梢」发动：${api.sideLabel(oppSide)}下回合王冠碎片熔铸费用 +3 琥珀！`, 'forge');
    },
  },

  // 076 诅咒图书馆: 行动：归档1张卡牌。
  '076': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      const hand = state.players[side].hand;
      if (hand.length > 0) {
        api.promptHand(state, side, art.uid, art.card.name, hand, '076', 'archive', '选择 1 张手牌通过「诅咒图书馆」放入归档区');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      api.archiveCardFromHand(state, side, choice);
    },
  },

  // 077 生灵结界: 万能：牺牲生灵结界。你的对手在其下个回合无法打出生物。
  '077': {
    hasOmni: true,
    onArtifactAction(api, state, side, art) {
      api.removeArtifact(state, side, art, 'discard');
      const oppSide = api.otherSide(side);
      state.players[oppSide].cantPlayCreaturesNextTurn = true;
      api.addLog(state, side, `${api.sideLabel(side)}牺牲「生灵结界」：${api.sideLabel(oppSide)}下回合无法打出生物！`, 'info');
    },
  },

  // 078 牺牲祭坛: 行动：清除场上1个友方人类生物。如果你这么做，从你的弃牌堆中打出1个生物。
  '078': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      const p = state.players[side];
      const humans = p.battleline.filter((c) => c.card.traits.includes('人类'));
      if (humans.length === 0) {
        api.addLog(state, side, '「牺牲祭坛」发动，但场上没有友方人类生物可献祭。', 'info');
        return;
      }
      api.promptCreature(state, side, art.uid, art.card.name, humans, '078', 'altar-purge', '选择「牺牲祭坛」要清除的友方人类生物');
    },
    onResolvePending(api, state, side, pending, choice) {
      const p = state.players[side];
      if (pending.effectKey === 'altar-purge') {
        const f = api.findCreature(state, choice);
        if (!f || f.side !== side) return;
        api.purgeCreature(state, side, f.creature);
        const discCreatures = p.discard.filter((c) => c.card.type === '生物');
        if (discCreatures.length > 0) {
          api.promptDiscard(state, side, side, pending.sourceUid, pending.sourceName, discCreatures, '078', 'altar-play', '「牺牲祭坛」：从弃牌堆选择 1 个生物直接打出入场');
        }
      } else if (pending.effectKey === 'altar-play') {
        const idx = p.discard.findIndex((c) => c.uid === choice);
        if (idx >= 0) {
          const [inst] = p.discard.splice(idx, 1);
          if (inst && !api.playCardDirectly(state, side, inst, { free: true })) {
            p.discard.push(inst);
          }
        }
      }
    },
  },

  // 079 尖啸山洞: 行动：将你的手牌和弃牌堆洗入你的牌库。
  '079': {
    hasAction: true,
    onArtifactAction(api, state, side) {
      const p = state.players[side];
      const count = p.hand.length + p.discard.length;
      p.deck.push(...p.hand.splice(0), ...p.discard.splice(0));
      api.shuffle(p.deck);
      api.emitShuffleFx(state, side, '尖啸山洞洗牌');
      api.addLog(state, side, `「尖啸山洞」将手牌与弃牌堆共 ${count} 张卡牌洗回牌库！`, 'info');
    },
  },

  // 080 攫魂车: 每次1个生物被摧毁，其所有者获得1琥魄。(Handled in onAnyCreatureDestroyed)
  '080': { passive: true },

  // 081 强占魔: 打出：抢占3琥魄。
  '081': {
    onPlay(api, state, side, ctx) {
      if (ctx.creature) api.captureAmber(state, side, ctx.creature, 3);
    },
  },

  // 082 缓行鬼: 遁行。打出：如果你的对手拥有至少7琥魄，将其全部抢占。
  '082': {
    onPlay(api, state, side, ctx) {
      const opp = state.players[api.otherSide(side)];
      if (ctx.creature && opp.amber >= 7) {
        api.captureAmber(state, side, ctx.creature, opp.amber);
      }
    },
  },

  // 083 尘埃小鬼: 摧毁：获得2琥魄。
  '083': {
    onDestroyed(api, state, ownerSide) {
      api.gainAmber(state, ownerSide, 2, '「尘埃小鬼」摧毁遗愿');
    },
  },

  // 084 食尸魔: 战斗/收获：清除1个弃牌堆中的1个生物。如果你这么做，在食尸魔上放置1个+1力量指示物。
  '084': {
    onFight(api, state, side, cr) {
      const oppSide = api.otherSide(side);
      const targetSide = state.players[oppSide].discard.some((c) => c.card.type === '生物') ? oppSide : side;
      const list = state.players[targetSide].discard.filter((c) => c.card.type === '生物');
      if (list.length > 0) {
        api.promptDiscard(state, side, targetSide, cr.uid, cr.card.name, list, '084', 'eater', '「食尸魔」：选择弃牌堆中 1 个生物清除并获得 +1 力量指示物', { owner: targetSide });
      }
    },
    onReap(api, state, side, cr) {
      const oppSide = api.otherSide(side);
      const targetSide = state.players[oppSide].discard.some((c) => c.card.type === '生物') ? oppSide : side;
      const list = state.players[targetSide].discard.filter((c) => c.card.type === '生物');
      if (list.length > 0) {
        api.promptDiscard(state, side, targetSide, cr.uid, cr.card.name, list, '084', 'eater', '「食尸魔」：选择弃牌堆中 1 个生物清除并获得 +1 力量指示物', { owner: targetSide });
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const ownerSide = (pending.extra?.owner as 'player' | 'ai') ?? api.otherSide(side);
      const purged = api.purgeFromDiscard(state, ownerSide, choice);
      const self = api.findCreature(state, pending.sourceUid);
      if (purged && self) {
        self.creature.powerCounters += 1;
        api.addLog(state, side, `「食尸魔」吞噬清除了「${purged.card.name}」，获得 +1 力量指示物（当前 +${self.creature.powerCounters}）！`, 'combat');
      }
    },
  },

  // 085 余烬小鬼: 你的对手每个回合无法打出2张以上的卡牌。(Handled in canPlayHandCard)
  '085': { passive: true },

  // 086 盖伯斯·长臂: 战斗前：选择1个生物。盖伯斯·长臂对该生物造成伤害，对与自己战斗的生物不造成伤害。
  '086': {
    onBeforeFight(api, state, attackerSide, attacker, defender) {
      const pwr = api.getCreaturePower(state, attackerSide, attacker);
      const defSide = api.otherSide(attackerSide);
      const others = api.allCreatures(state).filter((c) => c.uid !== defender.uid);
      const target = state.players[defSide].battleline.find((c) => c.uid !== defender.uid) ?? others[0] ?? defender;
      const tf = api.findCreature(state, target.uid);
      if (tf) {
        api.addLog(state, attackerSide, `「盖伯斯·长臂」绕过交战目标，将 ${pwr} 点攻击伤害改施于「${tf.creature.card.name}」！`, 'combat');
        api.dealDamage(state, tf.side, tf.creature, pwr, { killerSide: attackerSide, inFight: true });
      }
      return false; // Attacker deals NO damage to the fought defender!
    },
  },

  // 087 霸主格利金: 敌方生物在与霸主格利金战斗中被摧毁后，将该生物放置入场，置于你的控制下。
  '087': {
    onDestroyEnemyInFight(api, state, mySide, _me, enemy, enemySide) {
      const disc = state.players[enemy.owner].discard;
      const idx = disc.findIndex((c) => c.uid === enemy.uid);
      if (idx >= 0) {
        const [inst] = disc.splice(idx, 1);
        if (inst) {
          const spawned = api.putCreatureIntoPlay(state, mySide, inst, { ready: false, flank: 'right' });
          if (spawned) api.addLog(state, mySide, `「霸主格利金」奴役了被击杀的「${enemy.card.name}」，将其置入${api.sideLabel(mySide)}战线！`, 'combat');
          else disc.push(inst);
        }
      }
      void enemySide;
    },
  },

  // 088 守护者恶魔: 打出/战斗/收获：治疗1个生物的最多2点伤害。对另一个生物造成同等数量的伤害。
  '088': {
    onPlay(api, state, side, ctx) {
      const wounded = api.allCreatures(state).filter((c) => c.damage > 0);
      if (wounded.length > 0 && api.allCreatures(state).length >= 2) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, wounded, '088', 'gd-heal', '「守护者恶魔」：选择要治疗（最多2点）的生物');
      }
    },
    onFight(api, state, side, cr) {
      const wounded = api.allCreatures(state).filter((c) => c.damage > 0);
      if (wounded.length > 0 && api.allCreatures(state).length >= 2) {
        api.promptCreature(state, side, cr.uid, cr.card.name, wounded, '088', 'gd-heal', '「守护者恶魔」：选择要治疗（最多2点）的生物');
      }
    },
    onReap(api, state, side, cr) {
      const wounded = api.allCreatures(state).filter((c) => c.damage > 0);
      if (wounded.length > 0 && api.allCreatures(state).length >= 2) {
        api.promptCreature(state, side, cr.uid, cr.card.name, wounded, '088', 'gd-heal', '「守护者恶魔」：选择要治疗（最多2点）的生物');
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      if (pending.effectKey === 'gd-heal') {
        const f = api.findCreature(state, choice);
        if (!f) return;
        const h = api.healCreature(f.creature, 2, state, f.side);
        if (h > 0) {
          const others = api.allCreatures(state).filter((c) => c.uid !== f.creature.uid);
          if (others.length > 0) {
            api.promptCreature(state, side, pending.sourceUid, pending.sourceName, others, '088', 'gd-dmg', `「守护者恶魔」：选择承受 ${h} 点转移伤害的另一个生物`, { dmg: h });
          }
        }
      } else if (pending.effectKey === 'gd-dmg') {
        const f = api.findCreature(state, choice);
        const dmg = Number(pending.extra?.dmg ?? 1);
        if (f) api.dealDamage(state, f.side, f.creature, dmg, { killerSide: side });
      }
    },
  },

  // 089 一宗罪之主: 收获：你可以摧毁1个力量为1的生物。
  '089': {
    onReap(api, state, side, cr) {
      const list = api.allCreatures(state).filter((c) => {
        const f = api.findCreature(state, c.uid);
        return f ? api.getCreaturePower(state, f.side, f.creature) === 1 : false;
      });
      if (list.length > 0) api.promptCreature(state, side, cr.uid, cr.card.name, list, '089', 'sin-1', '「一宗罪之主」：可选择摧毁 1 个力量为 1 的生物（或跳过）', { optional: true, skipLabel: '跳过不摧毁' });
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
    },
  },

  // 090 二宗罪之主: 收获：你可以摧毁1个力量为2的生物。
  '090': {
    onReap(api, state, side, cr) {
      const list = api.allCreatures(state).filter((c) => {
        const f = api.findCreature(state, c.uid);
        return f ? api.getCreaturePower(state, f.side, f.creature) === 2 : false;
      });
      if (list.length > 0) api.promptCreature(state, side, cr.uid, cr.card.name, list, '090', 'sin-2', '「二宗罪之主」：可选择摧毁 1 个力量为 2 的生物（或跳过）', { optional: true, skipLabel: '跳过不摧毁' });
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
    },
  },

  // 091 三宗罪之主: 收获：你可以摧毁1个力量为3的生物。
  '091': {
    onReap(api, state, side, cr) {
      const list = api.allCreatures(state).filter((c) => {
        const f = api.findCreature(state, c.uid);
        return f ? api.getCreaturePower(state, f.side, f.creature) === 3 : false;
      });
      if (list.length > 0) api.promptCreature(state, side, cr.uid, cr.card.name, list, '091', 'sin-3', '「三宗罪之主」：可选择摧毁 1 个力量为 3 的生物（或跳过）', { optional: true, skipLabel: '跳过不摧毁' });
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
    },
  },

  // 092 深渊恶魔: 行动：窃取1琥魄。
  '092': {
    hasAction: true,
    onCreatureAction(api, state, side, cr) {
      const stolen = api.stealAmber(state, side, 1);
      if (stolen === 0) api.addLog(state, side, `「${cr.card.name}」使用行动，但${api.sideLabel(api.otherSide(side))}池中没有琥珀可窃取。`, 'info');
    },
  },

  // 093 深渊领主: 嘲讽。深渊领主在场上时，你必须选择冥府作为当前势力。(Handled in chooseHouse & UI)
  '093': { passive: true },

  // 094 弦爪魔: 打出：选择1个势力。直到弦爪魔离场前，你的对手无法选择该势力作为其当前势力。
  '094': {
    onPlay(api, state, side, ctx) {
      const opp = state.players[api.otherSide(side)];
      api.promptHouse(state, side, ctx.sourceUid, ctx.card.name, opp.houses, '094', 'lock-house', '「弦爪魔」：选择 1 个势力封锁，弦爪魔在场期间对手无法选择该势力');
    },
    onResolvePending(api, state, side, pending, choice) {
      const f = api.findCreature(state, pending.sourceUid);
      if (f) {
        f.creature.lockedHouse = choice as HouseId;
        api.addLog(state, side, `「弦爪魔」封锁了${api.sideLabel(api.otherSide(side))}的一个势力！`, 'info');
      }
    },
  },

  // 095 跛行鬼: 你的回合结束时，你的对手失去1琥魄。
  '095': {
    onTurnEnd(api, state, side) {
      const oppSide = api.otherSide(side);
      const lost = api.loseAmber(state, oppSide, 1);
      if (lost > 0) api.addLog(state, side, `「跛行鬼」回合结束触发：${api.sideLabel(oppSide)}失去 1 琥珀！`, 'amber');
    },
  },

  // 096 游荡魔: 打出：如果你的对手拥有至少4琥魄，你窃取1琥魄。
  '096': {
    onPlay(api, state, side) {
      if (state.players[api.otherSide(side)].amber >= 4) {
        api.stealAmber(state, side, 1);
      }
    },
  },

  // 097 吝啬魔: 战斗/收获：将1个神器或侧翼生物返回其所有者的手牌。
  '097': {
    onFight(api, state, side, cr) {
      const flanks: CreatureInPlay[] = [];
      for (const s of ['player', 'ai'] as const) {
        const bl = state.players[s].battleline;
        bl.forEach((c, i) => { if (api.isOnFlank(bl, i)) flanks.push(c); });
      }
      const arts = api.allArtifacts(state);
      if (flanks.length > 0 && arts.length > 0) {
        api.promptBinary(state, side, cr.uid, cr.card.name, ['弹回侧翼生物', '弹回神器'], '097', 'shooler-type', '「吝啬魔」：选择返回手牌的目标类型');
      } else if (flanks.length > 0) {
        api.promptCreature(state, side, cr.uid, cr.card.name, flanks, '097', 'bounce-cr', '选择「吝啬魔」返回手牌的侧翼生物');
      } else if (arts.length > 0) {
        api.promptArtifact(state, side, cr.uid, cr.card.name, arts, '097', 'bounce-art', '选择「吝啬魔」返回手牌的神器');
      }
    },
    onReap(api, state, side, cr) {
      DIS_HANDLERS['097']!.onFight!(api, state, side, cr, cr);
    },
    onResolvePending(api, state, side, pending, choice) {
      if (pending.effectKey === 'shooler-type') {
        if (choice === '0') {
          const flanks: CreatureInPlay[] = [];
          for (const s of ['player', 'ai'] as const) {
            const bl = state.players[s].battleline;
            bl.forEach((c, i) => { if (api.isOnFlank(bl, i)) flanks.push(c); });
          }
          if (flanks.length > 0) api.promptCreature(state, side, pending.sourceUid, pending.sourceName, flanks, '097', 'bounce-cr', '选择「吝啬魔」返回手牌的侧翼生物');
        } else {
          const arts = api.allArtifacts(state);
          if (arts.length > 0) api.promptArtifact(state, side, pending.sourceUid, pending.sourceName, arts, '097', 'bounce-art', '选择「吝啬魔」返回手牌的神器');
        }
      } else if (pending.effectKey === 'bounce-cr') {
        const f = api.findCreature(state, choice);
        if (f) api.removeCreature(state, f.side, f.creature, 'hand');
      } else if (pending.effectKey === 'bounce-art') {
        const f = api.findArtifact(state, choice);
        if (f) api.removeArtifact(state, f.side, f.artifact, 'hand');
      }
    },
  },

  // 098 窃魂者: 敌方生物在与窃魂者战斗中被摧毁后，清除该生物并获得1琥魄。
  '098': {
    onDestroyEnemyInFight(api, state, mySide, _me, enemy) {
      const disc = state.players[enemy.owner].discard;
      const idx = disc.findIndex((c) => c.uid === enemy.uid);
      if (idx >= 0) {
        const [inst] = disc.splice(idx, 1);
        if (inst) state.players[enemy.owner].purged.push(inst);
      }
      api.gainAmber(state, mySide, 1, `「窃魂者」清除「${enemy.card.name}」`);
    },
  },

  // 099 魅魔: 在你对手的“抽取卡牌”阶段，你的对手少补充1张手牌。(Handled in endTurn)
  '099': { passive: true },

  // 100 触手魔: 你的对手必须支付给你1琥魄才能使用1个神器。(Handled in canUseArtifact / useArtifactAction)
  '100': { passive: true },

  // 101 恐惧魔: 打出：如果你的对手没有琥魄，你获得2琥魄。
  '101': {
    onPlay(api, state, side) {
      if (state.players[api.otherSide(side)].amber === 0) {
        api.gainAmber(state, side, 2, '「恐惧魔」对手空池');
      }
    },
  },

  // 102 剧毒魔: 收获：你的对手弃掉1张随机手牌。
  '102': {
    onReap(api, state, side) {
      api.discardRandomHandCard(state, api.otherSide(side));
    },
  },

  // 103 鸿毛鬼: 遁行。每次1个生物被摧毁，其对手获得1琥魄。(Handled in onAnyCreatureDestroyed)
  '103': { passive: true },

  // 104 占星魔（原名真祖魔，勘误改名）: 你必须失去3琥魄才能打出占星魔。嘲讽。摧毁：获得5琥魄。
  '104': {
    canPlay(_api, state, side) {
      return state.players[side].amber >= 3;
    },
    onPlay(api, state, side) {
      api.loseAmber(state, side, 3);
      api.addLog(state, side, `${api.sideLabel(side)}支付 3 琥珀召唤了「占星魔」！`, 'amber');
    },
    onDestroyed(api, state, ownerSide) {
      api.gainAmber(state, ownerSide, 5, '「占星魔」摧毁爆发');
    },
  },

  // 105 从属项圈: 你控制本生物。
  '105': {
    onPlay(api, state, side, ctx) {
      if (ctx.attachedTo && ctx.attachedTo.side !== side) {
        api.takeControlOfCreature(state, side, ctx.attachedTo.side, ctx.attachedTo.creature);
        api.addLog(state, side, `「从属项圈」夺取了「${ctx.attachedTo.creature.card.name}」的控制权！`, 'info');
      }
    },
  },

  // 106 烈焰环绕: 本生物得到+2力量并获得危害2。(Handled in getCreaturePower & creatureKeywords)
  '106': { passive: true },
};

export { ALL_HOUSES };
