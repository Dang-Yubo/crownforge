import type { HouseId } from '../../shared/keyforge-cards.ts';
import type { CardHandler } from './card-api.ts';

const ALL_HOUSES: readonly HouseId[] = ['brobnar', 'dis', 'logos', 'mars', 'sanctum', 'shadows', 'untamed'];

/** Complete implementations for ALL 55 Sanctum cards (212–266). */
export const SANCTUM_HANDLERS: Record<string, CardHandler> = {
  // 212 退散！: 打出：选择一项：摧毁所有冥府生物，或获得1琥魄。
  '212': {
    onPlay(api, state, side, ctx) {
      const hasDis = api.allCreatures(state).some((c) => c.card.houseId === 'dis');
      if (!hasDis) {
        api.gainAmber(state, side, 1, '「退散！」');
        return;
      }
      api.promptBinary(state, side, ctx.sourceUid, ctx.card.name, ['摧毁所有冥府生物', '获得 1 琥珀'], '212', 'begone', '「退散！」：选择一项效果');
    },
    onResolvePending(api, state, side, _p, choice) {
      if (choice === '0') {
        const list = api.allCreatures(state).filter((c) => c.card.houseId === 'dis');
        for (const cr of list) {
          const f = api.findCreature(state, cr.uid);
          if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
        }
        api.addLog(state, side, `「退散！」净化摧毁了全部 ${list.length} 个冥府生物！`, 'combat');
      } else {
        api.gainAmber(state, side, 1, '「退散！」');
      }
    },
  },

  // 213 目盲光线: 打出：选择1个势力。击晕该势力的所有生物。
  '213': {
    onPlay(api, state, side, ctx) {
      const present = new Set<HouseId>();
      for (const cr of api.allCreatures(state)) present.add(cr.card.houseId);
      const list = present.size > 0 ? [...present] : [...ALL_HOUSES];
      api.promptHouse(state, side, ctx.sourceUid, ctx.card.name, list, '213', 'blind', '「目盲光线」：选择 1 个势力，击晕该势力的所有生物');
    },
    onResolvePending(api, state, side, _p, choice) {
      let cnt = 0;
      for (const cr of api.allCreatures(state)) {
        if (cr.card.houseId === choice) { cr.stunned = true; cnt += 1; }
      }
      api.addLog(state, side, `「目盲光线」闪耀，击晕了 ${cnt} 个生物！`, 'combat');
    },
  },

  // 214 冲锋陷阵: 打出：本回合剩余时间内，你打出的每个生物都获得：“打出：对1个敌方生物造成2点伤害。”
  '214': {
    onPlay(api, state, side) {
      const stacks = api.addTurnEffect(state, side, 'charge-damage');
      api.addLog(
        state,
        side,
        `「冲锋陷阵」生效${stacks > 1 ? `（当前叠加 ×${stacks}）` : ''}：本回合每打出一个生物可触发 ${stacks} 次对敌方生物造成 2 点伤害！`,
        'combat',
      );
    },
    onResolvePending(api, state, side, pending, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.dealDamage(state, f.side, f.creature, 2, { killerSide: side });
      const rem = Number(pending.extra?.remaining ?? 1) - 1;
      const total = Number(pending.extra?.total ?? 1);
      const oppBl = state.players[api.otherSide(side)].battleline;
      if (rem > 0 && oppBl.length > 0) {
        const curStep = total - rem + 1;
        api.promptCreature(
          state,
          side,
          pending.sourceUid,
          '冲锋陷阵',
          oppBl,
          '214',
          'charge-2',
          `「冲锋陷阵」(${curStep}/${total})：选择造成 2 点伤害的敌方生物`,
          { extra: { remaining: rem, total } },
        );
      }
    },
  },

  // 215 净化波动: 打出：治疗每个生物的1点伤害。每有1个以此方式治疗的生物，你获得1琥魄。
  '215': {
    onPlay(api, state, side) {
      let healedCount = 0;
      for (const s of ['player', 'ai'] as const) {
        for (const cr of state.players[s].battleline) {
          if (api.healCreature(cr, 1, state, s) > 0) healedCount += 1;
        }
      }
      if (healedCount > 0) api.gainAmber(state, side, healedCount, `「净化波动」治疗了 ${healedCount} 个生物`);
    },
  },

  // 216 清澈心灵: 打出：消除所有友方生物的击晕状态。
  '216': {
    onPlay(api, state, side) {
      let cured = 0;
      for (const cr of state.players[side].battleline) {
        if (cr.stunned) { cr.stunned = false; cured += 1; }
      }
      api.addLog(state, side, `「清澈心灵」解除了 ${cured} 个友方生物的击晕状态！`, 'info');
    },
  },

  // 217 天堂门阶: 打出：每位拥有至少6琥魄的玩家降低至5琥魄。
  '217': {
    onPlay(api, state, side) {
      for (const s of ['player', 'ai'] as const) {
        if (state.players[s].amber >= 6) {
          const drop = state.players[s].amber - 5;
          state.players[s].amber = 5;
          api.addLog(state, side, `「天堂门阶」生效：${api.sideLabel(s)}琥珀降至 5（失去 ${drop}）。`, 'amber');
        }
      }
    },
  },

  // 218 荣耀精兵: 打出：你对手控制的生物每超过你1个，你获得1琥魄。
  '218': {
    onPlay(api, state, side) {
      const diff = state.players[api.otherSide(side)].battleline.length - state.players[side].battleline.length;
      if (diff > 0) api.gainAmber(state, side, diff, '「荣耀精兵」以少胜多');
    },
  },

  // 219 荣誉宣夺: 打出：每个友方骑士生物抢占1琥魄。
  '219': {
    onPlay(api, state, side) {
      const knights = state.players[side].battleline.filter((c) => c.card.traits.includes('骑士'));
      let total = 0;
      for (const k of knights) total += api.captureAmber(state, side, k, 1);
      if (total === 0) api.addLog(state, side, '「荣誉宣夺」发动，未抢占到琥珀。', 'info');
    },
  },

  // 220 鼓舞人心: 打出：重整并使用1个友方生物。
  '220': {
    onPlay(api, state, side, ctx) {
      const myBl = state.players[side].battleline;
      if (myBl.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, myBl, '220', 'inspire', '选择「鼓舞人心」要重整并可本回合使用的友方生物');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f && f.side === side) {
        f.creature.exhausted = false;
        f.creature.tempUsableThisTurn = true;
        api.addLog(state, side, `「鼓舞人心」重整了「${f.creature.card.name}」，本回合可立即使用！`, 'info');
      }
    },
  },

  // 221 强力长枪: 打出：对1个生物造成3点伤害，并对该生物的1个相邻生物造成3点伤害。
  '221': {
    onPlay(api, state, side, ctx) {
      const all = api.allCreatures(state);
      if (all.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, all, '221', 'lance-1', '选择「强力长枪」主目标（造成 3 点伤害并贯通 1 个相邻生物）');
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      if (pending.effectKey === 'lance-1') {
        const f = api.findCreature(state, choice);
        if (!f) return;
        const nbs = api.getNeighbors(state.players[f.side].battleline, f.creature);
        api.dealDamage(state, f.side, f.creature, 3, { killerSide: side });
        const aliveNbs = nbs.filter((n) => state.players[f.side].battleline.includes(n));
        if (aliveNbs.length === 1) {
          api.dealDamage(state, f.side, aliveNbs[0]!, 3, { killerSide: side });
        } else if (aliveNbs.length > 1) {
          api.promptCreature(state, side, pending.sourceUid, pending.sourceName, aliveNbs, '221', 'lance-2', '选择「强力长枪」贯通 3 点伤害的相邻生物');
        }
      } else if (pending.effectKey === 'lance-2') {
        const f = api.findCreature(state, choice);
        if (f) api.dealDamage(state, f.side, f.creature, 3, { killerSide: side });
      }
    },
  },

  // 222 贫困誓约: 打出：摧毁所有你的神器。每有1个以此方式摧毁的神器，你获得2琥魄。
  '222': {
    onPlay(api, state, side) {
      const arts = [...state.players[side].artifacts];
      for (const a of arts) api.removeArtifact(state, side, a, 'discard');
      if (arts.length > 0) api.gainAmber(state, side, arts.length * 2, `「贫困誓约」摧毁 ${arts.length} 个神器`);
    },
  },

  // 223 以寡敌众: 打出：使1个友方生物重整并战斗3次，每次与1个不同的敌方生物战斗。逐一结算以上战斗。
  '223': {
    onPlay(api, state, side, ctx) {
      const myBl = state.players[side].battleline;
      if (myBl.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, myBl, '223', 'one-stood', '选择「以寡敌众」要重整并连战最多 3 个不同敌方生物的英雄');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f && f.side === side) {
        api.readyAndFight(state, side, f.creature, { fightCountRemaining: 3 });
      }
    },
  },

  // 224 光耀真理: 打出：击晕所有不在侧翼的敌方生物。
  '224': {
    onPlay(api, state, side) {
      const oppBl = state.players[api.otherSide(side)].battleline;
      let cnt = 0;
      oppBl.forEach((cr, i) => {
        if (!api.isOnFlank(oppBl, i)) { cr.stunned = true; cnt += 1; }
      });
      api.addLog(state, side, `「光耀真理」击晕了 ${cnt} 个非侧翼的敌方生物！`, 'combat');
    },
  },

  // 225 正义护盾: 打出：本回合剩余时间内，所有友方生物无法受到伤害。
  '225': {
    onPlay(api, state, side) {
      state.players[side].shieldOfJusticeActive = true;
      api.addLog(state, side, '「正义护盾」降临：本回合所有友方生物免疫伤害！', 'info');
    },
  },

  // 226 扣押人质: 打出：本回合剩余时间内，每次1个友方生物战斗，它抢占1琥魄。
  '226': {
    onPlay(api, state, side) {
      const stacks = api.addTurnEffect(state, side, 'take-hostages');
      api.addLog(
        state,
        side,
        `「扣押人质」生效${stacks > 1 ? `（当前叠加 ×${stacks}）` : ''}：本回合每次友方生物战斗时抢占 ${stacks} 琥珀！`,
        'amber',
      );
    },
  },

  // 227 明令整改: 打出：选择1个友方生物来抢占2琥魄。
  '227': {
    onPlay(api, state, side, ctx) {
      const myBl = state.players[side].battleline;
      if (myBl.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, myBl, '227', 'cap2', '选择「明令整改」抢占 2 琥珀的友方生物');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f && f.side === side) api.captureAmber(state, side, f.creature, 2);
    },
  },

  // 228 来势越凶……: 打出：清除1个力量至少为5的生物。
  '228': {
    onPlay(api, state, side, ctx) {
      const big = api.allCreatures(state).filter((cr) => {
        const f = api.findCreature(state, cr.uid);
        return f ? api.getCreaturePower(state, f.side, f.creature) >= 5 : false;
      });
      if (big.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, big, '228', 'harder', '选择「来势越凶……」要清除的力量 ≥ 5 的生物');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) {
        api.purgeCreature(state, f.side, f.creature);
        api.addLog(state, side, `「来势越凶……」清除了巨型生物「${f.creature.card.name}」！`, 'combat');
      }
    },
  },

  // 229 灵体之道: 打出：摧毁所有力量至少为3的生物。
  '229': {
    onPlay(api, state, side) {
      const targets = api.allCreatures(state).filter((cr) => {
        const f = api.findCreature(state, cr.uid);
        return f ? api.getCreaturePower(state, f.side, f.creature) >= 3 : false;
      });
      for (const cr of targets) {
        const f = api.findCreature(state, cr.uid);
        if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
      }
      api.addLog(state, side, `「灵体之道」净空战场，摧毁了全部 ${targets.length} 个力量 ≥ 3 的生物！`, 'combat');
    },
  },

  // 230 善行: (无额外效果，打印3琥珀)
  '230': { passive: true },

  // 231 史诗任务: 打出：归档场上所有友方骑士生物。万能：如果本回合你打出过至少7张圣堂卡牌，牺牲史诗任务并无需费用锻造1把钥匙。
  '231': {
    hasOmni: true,
    onPlay(api, state, side) {
      const knights = state.players[side].battleline.filter((c) => c.card.traits.includes('骑士'));
      for (const k of knights) api.removeCreature(state, side, k, 'archive', { archiveToSide: side });
      api.addLog(state, side, `「史诗任务」将场上 ${knights.length} 个友方骑士归档蓄力！`, 'info');
    },
    onArtifactAction(api, state, side, art) {
      const p = state.players[side];
      if (p.sanctumCardsPlayedThisTurn >= 7 && p.crowns < api.getCrownsToWin(state, side)) {
        api.removeArtifact(state, side, art, 'discard');
        api.forgeKeyNow(state, side, 0, '「史诗任务」免费熔铸');
      } else {
        api.addLog(state, side, `「史诗任务」需要本回合打出至少 7 张圣堂牌（当前 ${p.sanctumCardsPlayedThisTurn}/7）。`, 'info');
      }
    },
  },

  // 232 欧姆圣仪: 万能：牺牲欧姆圣仪。摧毁1个神器。
  '232': {
    hasOmni: true,
    onArtifactAction(api, state, side, art) {
      api.removeArtifact(state, side, art, 'discard');
      const arts = api.allArtifacts(state);
      if (arts.length > 0) {
        api.promptArtifact(state, side, art.uid, art.card.name, arts, '232', 'hallowed', '选择「欧姆圣仪」要摧毁的神器');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findArtifact(state, choice);
      if (f) {
        api.removeArtifact(state, f.side, f.artifact, 'discard');
        api.addLog(state, side, `「欧姆圣仪」摧毁了神器「${f.artifact.card.name}」！`, 'combat');
      }
    },
  },

  // 233 圣佑爆流枪: 行动：治疗1个生物的3点伤害。
  '233': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      const wounded = api.allCreatures(state).filter((c) => c.damage > 0);
      const pool = wounded.length > 0 ? wounded : api.allCreatures(state);
      if (pool.length > 0) api.promptCreature(state, side, art.uid, art.card.name, pool, '233', 'blaster', '选择「圣佑爆流枪」治疗 3 点伤害的生物');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) { const h = api.healCreature(f.creature, 3, state, f.side); api.addLog(state, side, `「圣佑爆流枪」治疗了「${f.creature.card.name}」${h} 点伤害。`, 'info'); }
    },
  },

  // 234 无敌药剂: 万能：牺牲无敌药剂。本回合剩余时间内，所有友方生物无法受到伤害。
  '234': {
    hasOmni: true,
    onArtifactAction(api, state, side, art) {
      api.removeArtifact(state, side, art, 'discard');
      state.players[side].shieldOfJusticeActive = true;
      api.addLog(state, side, `${api.sideLabel(side)}牺牲「无敌药剂」：本回合所有友方生物免疫伤害！`, 'info');
    },
  },

  // 235 圆桌: 每个友方骑士生物得到+1力量并获得嘲讽。(Handled in getCreaturePower & creatureKeywords)
  '235': { passive: true },

  // 236 兄弟法印: 万能：牺牲兄弟法印。本回合剩余时间内，你可以使用友方圣堂生物。
  '236': {
    hasOmni: true,
    onArtifactAction(api, state, side, art) {
      api.removeArtifact(state, side, art, 'discard');
      state.players[side].sanctumUsableThisTurn = true;
      api.addLog(state, side, `${api.sideLabel(side)}牺牲「兄弟法印」：本回合可跨势力使用所有友方圣堂生物！`, 'info');
    },
  },

  // 237 轻语圣骨匣: 行动：将1个神器返回其所有者的手牌。
  '237': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      const arts = api.allArtifacts(state);
      if (arts.length > 0) api.promptArtifact(state, side, art.uid, art.card.name, arts, '237', 'reliquary', '选择「轻语圣骨匣」返回手牌的神器');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findArtifact(state, choice);
      if (f) {
        api.removeArtifact(state, f.side, f.artifact, 'hand');
        api.addLog(state, side, `「轻语圣骨匣」将「${f.artifact.card.name}」弹回手牌！`, 'info');
      }
    },
  },

  // 238 堤垒: 相邻生物+2护甲。(Handled in getCreatureArmor)
  '238': { passive: true },

  // 239 勇士阿纳菲尔: 嘲讽。(Handled in creatureKeywords)
  '239': { passive: true },

  // 240 勇士塔布莉丝: 战斗：抢占1琥魄。
  '240': {
    onFight(api, state, attackerSide, attacker) {
      api.captureAmber(state, attackerSide, attacker, 1);
    },
  },

  // 241 指挥官雷米尔: 收获：使用1个友方非圣堂生物。
  '241': {
    onReap(api, state, side, cr) {
      const nonSanctum = state.players[side].battleline.filter((c) => c.card.houseId !== 'sanctum' && !c.exhausted);
      if (nonSanctum.length > 0) {
        api.promptCreature(state, side, cr.uid, cr.card.name, nonSanctum, '241', 'remiel', '选择「指挥官雷米尔」激活本回合可使用的友方非圣堂生物');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f && f.side === side) {
        f.creature.tempUsableThisTurn = true;
        api.addLog(state, side, `「指挥官雷米尔」指挥「${f.creature.card.name}」，本回合可跨势力使用！`, 'info');
      }
    },
  },

  // 242 殉道者杜玛: 摧毁：完全治疗所有其他友方生物并抽取2张卡牌。
  '242': {
    onDestroyed(api, state, ownerSide, cr) {
      for (const ally of state.players[ownerSide].battleline) {
        if (ally.uid !== cr.uid) api.healCreature(ally, 999, state, ownerSide);
      }
      api.drawCards(state, ownerSide, 2);
      api.addLog(state, ownerSide, '「殉道者杜玛」牺牲遗愿：完全治疗其余友方生物并抽取 2 张卡牌！', 'info');
    },
  },

  // 243 弗兰克斯: 敌方生物在与弗兰克斯战斗中被摧毁后，弗兰克斯抢占1琥魄。
  '243': {
    onDestroyEnemyInFight(api, state, mySide, me) {
      api.captureAmber(state, mySide, me, 1);
    },
  },

  // 244 灰袍修道士: 所有友方生物+1护甲。收获：治疗1个生物的2点伤害。
  '244': {
    onReap(api, state, side, cr) {
      const wounded = api.allCreatures(state).filter((c) => c.damage > 0);
      if (wounded.length > 0) api.promptCreature(state, side, cr.uid, cr.card.name, wounded, '244', 'monk-heal', '选择「灰袍修道士」治疗 2 点伤害的生物');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) { const h = api.healCreature(f.creature, 2, state, f.side); api.addLog(state, side, `「灰袍修道士」治疗了「${f.creature.card.name}」${h} 点伤害。`, 'info'); }
    },
  },

  // 245 商人海耶尔: 每次你打出1个神器，获得1琥魄。(Handled in commitPlayHandCard)
  '245': { passive: true },

  // 246 死亡天启骑士: 打出：将所有天启者生物从你的弃牌堆返回你的手牌。
  '246': {
    onPlay(api, state, side) {
      const p = state.players[side];
      const keep = [];
      let returned = 0;
      for (const c of p.discard) {
        if (c.card.traits.includes('天启者')) { p.hand.push(c); returned += 1; }
        else keep.push(c);
      }
      p.discard = keep;
      api.addLog(state, side, `「死亡天启骑士」召回弃牌堆中 ${returned} 张天启骑士至手牌！`, 'info');
    },
  },

  // 247 饥荒天启骑士: 打出/战斗/收获：摧毁1个力量最低的生物。
  '247': {
    onPlay(api, state, side, ctx) {
      const all = api.allCreatures(state);
      if (all.length === 0) return;
      let minP = Infinity;
      for (const c of all) {
        const f = api.findCreature(state, c.uid);
        if (f) minP = Math.min(minP, api.getCreaturePower(state, f.side, f.creature));
      }
      const lowest = all.filter((c) => {
        const f = api.findCreature(state, c.uid);
        return f ? api.getCreaturePower(state, f.side, f.creature) === minP : false;
      });
      if (lowest.length === 1) {
        const f = api.findCreature(state, lowest[0]!.uid);
        if (f) {
          api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
          api.addLog(state, side, `「饥荒天启骑士」摧毁了力量最低的「${f.creature.card.name}」！`, 'combat');
        }
      } else if (lowest.length > 1) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, lowest, '247', 'famine', '选择「饥荒天启骑士」要摧毁的力量最低生物');
      }
    },
    onFight(api, state, side, cr) { SANCTUM_HANDLERS['247']!.onPlay!(api, state, side, { card: cr.card, sourceUid: cr.uid, creature: cr }); },
    onReap(api, state, side, cr) { SANCTUM_HANDLERS['247']!.onPlay!(api, state, side, { card: cr.card, sourceUid: cr.uid, creature: cr }); },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
    },
  },

  // 248 瘟疫天启骑士: 打出/战斗/收获：对每个非天启者生物造成1点伤害。
  '248': {
    onPlay(api, state, side) {
      api.addLog(state, side, '「瘟疫天启骑士」降临，对每个非天启者生物造成 1 点伤害！', 'combat');
      for (const cr of api.allCreatures(state)) {
        if (cr.card.traits.includes('天启者')) continue;
        const f = api.findCreature(state, cr.uid);
        if (f) api.dealDamage(state, f.side, f.creature, 1, { killerSide: side });
      }
    },
    onFight(api, state, side, cr) { SANCTUM_HANDLERS['248']!.onPlay!(api, state, side, { card: cr.card, sourceUid: cr.uid, creature: cr }); },
    onReap(api, state, side, cr) { SANCTUM_HANDLERS['248']!.onPlay!(api, state, side, { card: cr.card, sourceUid: cr.uid, creature: cr }); },
  },

  // 249 战争天启骑士: 打出：本回合剩余时间内，所有友方生物均可战斗。
  '249': {
    onPlay(api, state, side) {
      state.players[side].warHorsemanActive = true;
      api.addLog(state, side, '「战争天启骑士」号令全军：本回合所有友方重整生物均可发起战斗！', 'combat');
    },
  },

  // 250 官僚耶胡: 你选择圣堂作为你的当前势力后，获得2琥魄。(Handled in chooseHouse)
  '250': { passive: true },

  // 251 玛可西娜女士: 打出：击晕1个生物。行动：将玛可西娜女士返回其所有者的手牌。
  '251': {
    hasAction: true,
    onPlay(api, state, side, ctx) {
      const all = api.allCreatures(state);
      if (all.length > 0) api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, all, '251', 'maxena-stun', '选择「玛可西娜女士」要击晕的生物');
    },
    onCreatureAction(api, state, side, cr) {
      api.removeCreature(state, side, cr, 'hand');
      api.addLog(state, side, '「玛可西娜女士」返回手牌！', 'info');
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) { f.creature.stunned = true; api.addLog(state, side, `「玛可西娜女士」击晕了「${f.creature.card.name}」！`, 'combat'); }
    },
  },

  // 252 各各他领主: 战斗前：对各各他领主战斗目标生物的每个相邻生物造成3点伤害。
  '252': {
    onBeforeFight(api, state, attackerSide, _attacker, defender) {
      const defSide = api.otherSide(attackerSide);
      const nbs = api.getNeighbors(state.players[defSide].battleline, defender);
      if (nbs.length > 0) {
        api.addLog(state, attackerSide, `「各各他领主」挥斩，对目标的 ${nbs.length} 个相邻生物各造成 3 点伤害！`, 'combat');
        for (const nb of nbs) {
          if (state.players[defSide].battleline.includes(nb)) {
            api.dealDamage(state, defSide, nb, 3, { killerSide: attackerSide, inFight: true });
          }
        }
      }
    },
  },

  // 253 公平者娜姆奎德: 打出：摧毁1个敌方生物。如果你对手控制的生物仍然多于你，重复本卡牌效果。
  '253': {
    onPlay(api, state, side, ctx) {
      const oppBl = state.players[api.otherSide(side)].battleline;
      if (oppBl.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, oppBl, '253', 'numquid', '选择「公平者娜姆奎德」要摧毁的敌方生物');
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const oppSide = api.otherSide(side);
      const f = api.findCreature(state, choice);
      if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
      if (state.players[oppSide].battleline.length > state.players[side].battleline.length) {
        api.promptCreature(state, side, pending.sourceUid, pending.sourceName, state.players[oppSide].battleline, '253', 'numquid', '「公平者娜姆奎德」重复触发：继续选择要摧毁的敌方生物');
      }
    },
  },

  // 254 防护者特里克斯: 收获：你可以完全治疗1个生物。如果你这么做，本回合剩余时间内，该生物无法受到伤害。
  '254': {
    onReap(api, state, side, cr) {
      const all = api.allCreatures(state);
      if (all.length > 0) {
        api.promptCreature(state, side, cr.uid, cr.card.name, all, '254', 'terix', '「防护者特里克斯」：可选择完全治疗并赋予免伤的生物（或跳过）', { optional: true, skipLabel: '跳过不发动' });
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) {
        api.healCreature(f.creature, 999, state, f.side);
        f.creature.invulnerableThisTurn = true;
        api.addLog(state, side, `「防护者特里克斯」完全治疗了「${f.creature.card.name}」，本回合免疫伤害！`, 'info');
      }
    },
  },

  // 255 奇袭骑士: 打出：抢占1琥魄。
  '255': {
    onPlay(api, state, side, ctx) {
      if (ctx.creature) api.captureAmber(state, side, ctx.creature, 1);
    },
  },

  // 256 圣堂守护者: 嘲讽。战斗/收获：交换圣堂守护者和你战线上的另一个友方生物。
  '256': {
    onFight(api, state, side, cr) {
      const others = state.players[side].battleline.filter((c) => c.uid !== cr.uid);
      if (others.length > 0) api.promptCreature(state, side, cr.uid, cr.card.name, others, '256', 'guard-swap', '选择「圣堂守护者」要交换位置的友方生物');
    },
    onReap(api, state, side, cr) { SANCTUM_HANDLERS['256']!.onFight!(api, state, side, cr, cr); },
    onResolvePending(api, state, side, pending, choice) {
      api.swapFriendlyCreatures(state, side, pending.sourceUid, choice);
      api.addLog(state, side, '「圣堂守护者」调整了阵型位置！', 'info');
    },
  },

  // 257 西奎斯: 收获：抢占1琥魄。
  '257': {
    onReap(api, state, side, cr) { api.captureAmber(state, side, cr, 1); },
  },

  // 258 萨基尔中士: 打出：你可以使1个相邻生物重整并战斗。
  '258': {
    onPlay(api, state, side, ctx) {
      if (!ctx.creature) return;
      const nbs = api.getNeighbors(state.players[side].battleline, ctx.creature);
      if (nbs.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, nbs, '258', 'zakiel', '「萨基尔中士」：可选择 1 个相邻友方生物重整并战斗（或跳过）', { optional: true, skipLabel: '跳过不发动' });
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f && f.side === side) api.readyAndFight(state, side, f.creature);
    },
  },

  // 259 坚毅骑士: 在侧翼时+2力量。(Handled in getCreaturePower)
  '259': { passive: true },

  // 260 城门守卫: 打出：如果你的对手拥有至少7琥魄，抢占5个以外的所有琥魄。
  '260': {
    onPlay(api, state, side, ctx) {
      const opp = state.players[api.otherSide(side)];
      if (ctx.creature && opp.amber >= 7) {
        api.captureAmber(state, side, ctx.creature, opp.amber - 5);
      }
    },
  },

  // 261 秘库护使: 你的琥魄无法被窃取。(Handled in stealAmber)
  '261': { passive: true },

  // 262 维墨斯·光明使者: 打出：摧毁所有具有遁行的生物。
  '262': {
    onPlay(api, state, side) {
      const list = api.allCreatures(state).filter((cr) => {
        const f = api.findCreature(state, cr.uid);
        return f ? api.creatureKeywords(state, f.side, f.creature).elusive : false;
      });
      for (const cr of list) {
        const f = api.findCreature(state, cr.uid);
        if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
      }
      api.addLog(state, side, `「维墨斯·光明使者」驱散暗影，摧毁了 ${list.length} 个遁行生物！`, 'combat');
    },
  },

  // 263 末世披风: 本生物获得危害2和“摧毁：完全治疗本生物并改为摧毁末世披风。”
  '263': {
    onDestroyed(api, state, ownerSide, cr) {
      const uIdx = cr.upgrades.findIndex((u) => u.card.number === '263');
      if (uIdx >= 0) {
        const [cloak] = cr.upgrades.splice(uIdx, 1);
        if (cloak) state.players[cloak.owner].discard.push({ uid: cloak.uid, card: cloak.card, owner: cloak.owner });
        api.healCreature(cr, 999, state, ownerSide);
        api.addLog(state, ownerSide, `「末世披风」代死护主！「${cr.card.name}」完全恢复生命并存活！`, 'info');
        return true; // Prevent creature death!
      }
      return false;
    },
  },

  // 264 狂徒罩衣: 本生物获得：“你可以使用本生物，如同它属于当前势力。”(Handled in canUseCreature)
  '264': { passive: true },

  // 265 保护弱者: 本生物得到+1护甲并获得嘲讽。(Handled in getCreatureArmor & creatureKeywords)
  '265': { passive: true },

  // 266 肩部护甲: 本生物在侧翼时得到+2护甲和+2力量。(Handled in getCreaturePower & getCreatureArmor)
  '266': { passive: true },
};
