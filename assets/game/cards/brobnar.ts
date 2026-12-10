import type { HouseId } from '../../shared/keyforge-cards.ts';
import type { CardHandler } from './card-api.ts';

const ALL_HOUSES: readonly HouseId[] = ['brobnar', 'dis', 'logos', 'mars', 'sanctum', 'shadows', 'untamed'];

/** Complete implementations for ALL 52 Brobnar cards (001–052). */
export const BROBNAR_HANDLERS: Record<string, CardHandler> = {
  // 001 怒火中烧: 打出：使1个友方生物重整并战斗。
  '001': {
    onPlay(api, state, side, ctx) {
      const p = state.players[side];
      if (p.battleline.length > 0 && state.players[api.otherSide(side)].battleline.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, p.battleline, '001', 'ready-fight', '选择「怒火中烧」要重整并战斗的友方生物');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f && f.side === side) api.readyAndFight(state, side, f.creature);
    },
  },

  // 002 赤手空拳: 打出：将所有神器放到其所有者的牌库顶。
  '002': {
    onPlay(api, state, side) {
      let moved = 0;
      for (const s of ['player', 'ai'] as const) {
        for (const art of [...state.players[s].artifacts]) {
          api.removeArtifact(state, s, art, 'deck-top');
          moved += 1;
        }
      }
      api.addLog(state, side, `「赤手空拳」将场上全部 ${moved} 个神器放回各自所有者牌库顶！`, 'info');
    },
  },

  // 003 血钱: 打出：将2琥魄从公共供应堆放到1个敌方生物上。
  '003': {
    onPlay(api, state, side, ctx) {
      const opp = state.players[api.otherSide(side)];
      if (opp.battleline.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, opp.battleline, '003', 'blood-money', '选择「血钱」放置 2 琥珀的敌方生物');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) {
        f.creature.capturedAmber += 2;
        api.addLog(state, side, `「血钱」将 2 琥珀从公共供应堆放到「${f.creature.card.name}」上（摧毁后归我方）！`, 'amber');
      }
    },
  },

  // 004 铁血战友: 打出：选择1个势力。本回合剩余时间内，该势力所有友方生物都可以战斗。
  '004': {
    onPlay(api, state, side, ctx) {
      api.promptHouse(state, side, ctx.sourceUid, ctx.card.name, state.players[side].houses, '004', 'pick-house', '「铁血战友」：选择 1 个势力，本回合该势力所有友方生物均可战斗');
    },
    onResolvePending(api, state, side, _p, choice) {
      const h = choice as HouseId;
      if (!state.players[side].fightAllowedHousesThisTurn.includes(h)) {
        state.players[side].fightAllowedHousesThisTurn.push(h);
      }
      api.addLog(state, side, `「铁血战友」生效：本回合我方【${h}】势力生物均可发起战斗！`, 'combat');
    },
  },

  // 005 焚毁物资: 打出：如果你的对手拥有至少7琥魄，其失去4琥魄。
  '005': {
    onPlay(api, state, side) {
      const oppSide = api.otherSide(side);
      if (state.players[oppSide].amber >= 7) {
        const lost = api.loseAmber(state, oppSide, 4);
        api.addLog(state, side, `「焚毁物资」命中！${api.sideLabel(oppSide)}失去了 ${lost} 琥珀！`, 'amber');
      } else {
        api.addLog(state, side, `「焚毁物资」发动，但${api.sideLabel(oppSide)}琥珀不足 7 枚，未触发扣除。`, 'info');
      }
    },
  },

  // 006 冠军挑战: 打出：摧毁除1个力量最高的敌方生物以外的所有敌方生物。摧毁除1个力量最高的友方生物以外的所有友方生物。使你剩余的生物重整并战斗。
  '006': {
    onPlay(api, state, side) {
      for (const s of [api.otherSide(side), side] as const) {
        const bl = [...state.players[s].battleline];
        if (bl.length <= 1) continue;
        bl.sort((a, b) => api.getCreaturePower(state, s, b) - api.getCreaturePower(state, s, a));
        const champ = bl[0]!;
        for (const cr of bl.slice(1)) {
          api.removeCreature(state, s, cr, 'discard', { killerSide: side });
        }
        api.addLog(state, side, `「冠军挑战」保留了${api.sideLabel(s)}最强生物「${champ.card.name}」，其余全部摧毁！`, 'combat');
      }
      const myRemain = state.players[side].battleline[0];
      const oppRemain = state.players[api.otherSide(side)].battleline[0];
      if (myRemain && oppRemain) {
        myRemain.exhausted = false;
        api.forceFightTarget(state, side, myRemain, oppRemain);
      } else if (myRemain) {
        myRemain.exhausted = false;
      }
    },
  },

  // 007 懦夫末路: 打出：摧毁所有未受伤害的生物。获得3枷锁。
  '007': {
    onPlay(api, state, side) {
      const targets = api.allCreatures(state).filter((c) => c.damage === 0);
      for (const cr of targets) {
        const f = api.findCreature(state, cr.uid);
        if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
      }
      api.addLog(state, side, `「懦夫末路」摧毁了全部 ${targets.length} 个未受伤害的生物！`, 'combat');
      api.gainChains(state, side, 3);
    },
  },

  // 008 追随领袖: 打出：本回合剩余时间内，所有友方生物都可以战斗。
  '008': {
    onPlay(api, state, side) {
      state.players[side].warHorsemanActive = true;
      api.addLog(state, side, '「追随领袖」生效：本回合所有友方重整生物均可发起战斗！', 'combat');
    },
  },

  // 009 熔岩火球: 打出：对1个生物造成4点伤害并溅射2点伤害。
  '009': {
    onPlay(api, state, side, ctx) {
      const all = api.allCreatures(state);
      if (all.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, all, '009', 'lava', '选择「熔岩火球」主目标（4伤并溅射左右各2伤）');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (!f) return;
      const neighbors = api.getNeighbors(state.players[f.side].battleline, f.creature);
      api.dealDamage(state, f.side, f.creature, 4, { killerSide: side });
      for (const nb of neighbors) {
        if (state.players[f.side].battleline.includes(nb)) {
          api.dealDamage(state, f.side, nb, 2, { killerSide: side });
        }
      }
    },
  },

  // 010 搜刮尸体: 打出：本回合剩余时间内，每次1个敌方生物被摧毁，你获得1琥魄。
  '010': {
    onPlay(api, state, side) {
      state.players[side].lootBodiesCount += 1;
      api.addLog(state, side, '「搜刮尸体」生效：本回合每次摧毁敌方生物，额外获得 1 琥珀！', 'amber');
    },
  },

  // 011 接招，小聪明: 打出：如果你的对手场上至少有3张逻机卡牌，你窃取2琥魄。
  '011': {
    onPlay(api, state, side) {
      const opp = state.players[api.otherSide(side)];
      const logosInPlay =
        opp.battleline.filter((c) => c.card.houseId === 'logos').length +
        opp.artifacts.filter((a) => a.card.houseId === 'logos').length +
        opp.battleline.reduce((s, c) => s + c.upgrades.filter((u) => u.card.houseId === 'logos').length, 0);
      if (logosInPlay >= 3) {
        api.stealAmber(state, side, 2);
      } else {
        api.addLog(state, side, `「接招，小聪明」发动，但${api.sideLabel(api.otherSide(side))}场上逻机卡牌不足 3 张（当前 ${logosInPlay} 张）。`, 'info');
      }
    },
  },

  // 012 重拳出击: 打出：对1个生物造成3点伤害。
  '012': {
    onPlay(api, state, side, ctx) {
      const all = api.allCreatures(state);
      if (all.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, all, '012', 'punch', '选择「重拳出击」造成 3 点伤害的生物');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.dealDamage(state, f.side, f.creature, 3, { killerSide: side });
    },
  },

  // 013 无情突袭: 打出：使最多3个不同的友方生物重整并战斗，逐一进行。
  '013': {
    onPlay(api, state, side, ctx) {
      const p = state.players[side];
      const opp = state.players[api.otherSide(side)];
      if (p.battleline.length > 0 && opp.battleline.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, p.battleline, '013', 'assault-pick', '「无情突袭」(最多 3 个)：选择第 1 个重整并战斗的友方生物（可随时结束）', {
          optional: true,
          skipLabel: '结束选择',
          extra: { step: 1, used: '' },
        });
      }
    },
    onResolvePending(api, state, side, pending, choice) {
      const usedSet = new Set(String(pending.extra?.used || '').split(',').filter(Boolean));
      const step = Number(pending.extra?.step || 1);
      const f = api.findCreature(state, choice);
      if (f && f.side === side) {
        usedSet.add(f.creature.uid);
        f.creature.exhausted = false;
        const oppBl = state.players[api.otherSide(side)].battleline;
        if (oppBl.length > 0) {
          const nextStep = step + 1;
          api.readyAndFight(state, side, f.creature, {
            onDoneKey: nextStep <= 3 ? `013:${nextStep}:${[...usedSet].join(',')}` : undefined,
          });
        }
      }
    },
  },

  // 014 锻制: 打出：如果你控制的生物多于对手，你获得2琥魄。
  '014': {
    onPlay(api, state, side) {
      const opp = state.players[api.otherSide(side)];
      if (state.players[side].battleline.length > opp.battleline.length) {
        api.gainAmber(state, side, 2, '「锻制」生物数量优势');
      } else {
        api.addLog(state, side, '「锻制」发动，但己方生物未多于对手。', 'info');
      }
    },
  },

  // 015 吹响号角: 打出：从你牌库顶弃牌，直到你弃掉了1个蛮族生物或卡牌用完。如果你以此方式弃掉了1个蛮族生物，将其放入你的手牌。
  '015': {
    onPlay(api, state, side) {
      const p = state.players[side];
      let milled = 0;
      while (p.deck.length > 0) {
        const top = p.deck.pop()!;
        milled += 1;
        if (top.card.houseId === 'brobnar' && top.card.type === '生物') {
          p.hand.push(top);
          api.emitDeckTopFx(state, side, top.card, 'hand');
          api.addLog(state, side, `「吹响号角」弃牌 ${milled} 张，检索到蛮族生物「${top.card.name}」加入手牌！`, 'info');
          return;
        }
        p.discard.push(top);
      }
      api.addLog(state, side, `「吹响号角」检索牌库（弃 ${milled} 张），未找到蛮族生物。`, 'info');
    },
  },

  // 016 大地震颤: 打出：击晕1个生物和其每个相邻生物。
  '016': {
    onPlay(api, state, side, ctx) {
      const all = api.allCreatures(state);
      if (all.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, all, '016', 'tremor', '选择「大地震颤」主目标（击晕目标及其左右相邻生物）');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (!f) return;
      f.creature.stunned = true;
      const neighbors = api.getNeighbors(state.players[f.side].battleline, f.creature);
      for (const nb of neighbors) nb.stunned = true;
      api.addLog(state, side, `「大地震颤」击晕了「${f.creature.card.name}」及其 ${neighbors.length} 个相邻生物！`, 'combat');
    },
  },

  // 017 营地失守: 打出：你拥有的生物每多于你的对手1个，1个友方生物抢占1琥魄。每个生物以此方式抢占的琥魄无法超过1个。
  '017': {
    onPlay(api, state, side) {
      const p = state.players[side];
      const opp = state.players[api.otherSide(side)];
      const diff = p.battleline.length - opp.battleline.length;
      if (diff <= 0) {
        api.addLog(state, side, '「营地失守」发动，但己方生物未多于对手。', 'info');
        return;
      }
      const capCount = Math.min(diff, p.battleline.length);
      let total = 0;
      for (let i = 0; i < capCount; i++) {
        total += api.captureAmber(state, side, p.battleline[i]!, 1);
      }
      if (total === 0) api.addLog(state, side, '「营地失守」发动，但对手池中已无琥珀可抢占。', 'info');
    },
  },

  // 018 战歌: 打出：本回合剩余时间内，每次1个友方生物战斗，你获得1琥魄。
  '018': {
    onPlay(api, state, side) {
      state.players[side].warsongCount += 1;
      api.addLog(state, side, '「战歌」奏响：本回合每次友方生物发起战斗，额外获得 1 琥珀！', 'amber');
    },
  },

  // 019 自动火炮: 每个生物入场后，对其造成1点伤害。(Handled in onCreatureEntersPlay hook)
  '019': { passive: true },

  // 020 战斗旗帜: 所有友方生物得到+1力量。(Handled in getCreaturePower)
  '020': { passive: true },

  // 021 火炮: 行动：对1个生物造成2点伤害。
  '021': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      const all = api.allCreatures(state);
      if (all.length > 0) {
        api.promptCreature(state, side, art.uid, art.card.name, all, '021', 'cannon', '选择「火炮」造成 2 点伤害的目标生物');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.dealDamage(state, f.side, f.creature, 2, { killerSide: side });
    },
  },

  // 022 律令拳套: 行动：使1个友方生物重整并战斗。
  '022': {
    hasAction: true,
    onArtifactAction(api, state, side, art) {
      const p = state.players[side];
      if (p.battleline.length > 0 && state.players[api.otherSide(side)].battleline.length > 0) {
        api.promptCreature(state, side, art.uid, art.card.name, p.battleline, '022', 'gauntlet', '选择「律令拳套」重整并战斗的友方生物');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f && f.side === side) api.readyAndFight(state, side, f.creature);
    },
  },

  // 023 方尖铁塔: 每有1个受到伤害的友方蛮族生物，你对手的钥匙费用+1琥魄。(Handled in getForgeCost)
  '023': { passive: true },

  // 024 强力标枪: 万能：牺牲强力标枪。对1个生物造成4点伤害。
  '024': {
    hasOmni: true,
    onArtifactAction(api, state, side, art) {
      api.removeArtifact(state, side, art, 'discard');
      api.addLog(state, side, `${api.sideLabel(side)}牺牲了「强力标枪」！`, 'combat');
      const all = api.allCreatures(state);
      if (all.length > 0) {
        api.promptCreature(state, side, art.uid, art.card.name, all, '024', 'javelin', '选择「强力标枪」造成 4 点伤害的目标生物');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.dealDamage(state, f.side, f.creature, 4, { killerSide: side });
    },
  },

  // 025 颅骨堆: 你回合中每次1个敌方生物被摧毁，1个友方生物抢占1琥魄。(Handled in onAnyCreatureDestroyed)
  '025': { passive: true },

  // 026 尖啸炸弹: 万能：牺牲尖啸炸弹。你的对手失去2琥魄。
  '026': {
    hasOmni: true,
    onArtifactAction(api, state, side, art) {
      api.removeArtifact(state, side, art, 'discard');
      const oppSide = api.otherSide(side);
      const lost = api.loseAmber(state, oppSide, 2);
      api.addLog(state, side, `${api.sideLabel(side)}牺牲「尖啸炸弹」，${api.sideLabel(oppSide)}失去 ${lost} 琥珀！`, 'amber');
    },
  },

  // 027 战争宝箱: 行动：本回合每有1个敌方生物在战斗中被摧毁，你获得1琥魄。
  '027': {
    hasAction: true,
    onArtifactAction(api, state, side) {
      const cnt = state.players[side].enemyCreaturesDestroyedInFightThisTurn;
      if (cnt > 0) {
        api.gainAmber(state, side, cnt, '「战争宝箱」战利品');
      } else {
        api.addLog(state, side, '「战争宝箱」发动，本回合尚未在战斗中摧毁敌方生物。', 'info');
      }
    },
  },

  // 028 比尔古姆·雪崩: 你锻造1把钥匙后，对每个敌方生物造成2点伤害。(Handled in forgeKeyNow)
  '028': { passive: true },

  // 029 瓦尔达: 瓦尔达攻击敌方侧翼生物时造成+2点伤害。(Handled in fight damage calc)
  '029': { passive: true },

  // 030 阿砸: 打出：你的对手失去1琥魄。
  '030': {
    onPlay(api, state, side) {
      const oppSide = api.otherSide(side);
      const lost = api.loseAmber(state, oppSide, 1);
      if (lost > 0) api.addLog(state, side, `「阿砸」入场使${api.sideLabel(oppSide)}失去 ${lost} 琥珀！`, 'amber');
    },
  },

  // 031 撼地者: 打出：摧毁所有力量最高为3的生物。
  '031': {
    onPlay(api, state, side) {
      const targets = api.allCreatures(state).filter((cr) => {
        const f = api.findCreature(state, cr.uid);
        return f ? api.getCreaturePower(state, f.side, f.creature) <= 3 : false;
      });
      for (const cr of targets) {
        const f = api.findCreature(state, cr.uid);
        if (f) api.removeCreature(state, f.side, f.creature, 'discard', { killerSide: side });
      }
      api.addLog(state, side, `「撼地者」震碎大地，摧毁了 ${targets.length} 个力量 ≤ 3 的生物！`, 'combat');
    },
  },

  // 032 吐火者: 战斗前：对每个敌方生物造成1点伤害。
  '032': {
    onBeforeFight(api, state, attackerSide) {
      const defSide = api.otherSide(attackerSide);
      const enemies = [...state.players[defSide].battleline];
      api.addLog(state, attackerSide, `「吐火者」战斗前喷吐烈焰，对每个${api.sideLabel(defSide)}生物造成 1 点伤害！`, 'combat');
      for (const e of enemies) api.dealDamage(state, defSide, e, 1, { killerSide: attackerSide, inFight: true });
    },
  },

  // 033 酋长头领: 打出：你可以使1个相邻生物重整并战斗。
  '033': {
    onPlay(api, state, side, ctx) {
      if (!ctx.creature) return;
      const neighbors = api.getNeighbors(state.players[side].battleline, ctx.creature);
      if (neighbors.length > 0 && state.players[api.otherSide(side)].battleline.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, neighbors, '033', 'head-fight', '「酋长头领」：可选择 1 个相邻友方生物重整并战斗（或跳过）', {
          optional: true,
          skipLabel: '跳过不发动',
        });
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f && f.side === side) api.readyAndFight(state, side, f.creature);
    },
  },

  // 034 榴弹拔销手: 摧毁：你的对手失去2琥魄。
  '034': {
    onDestroyed(api, state, ownerSide) {
      const oppSide = api.otherSide(ownerSide);
      const lost = api.loseAmber(state, oppSide, 2);
      api.addLog(state, ownerSide, `「榴弹拔销手」引爆，${api.sideLabel(oppSide)}失去 ${lost} 琥珀！`, 'amber');
    },
  },

  // 035 猎头者: 战斗：获得1琥魄。
  '035': {
    onFight(api, state, attackerSide) {
      api.gainAmber(state, attackerSide, 1, '「猎头者」战斗胜利');
    },
  },

  // 036 大个西比: 打出：对每个其他未受伤害的生物造成2点伤害。
  '036': {
    onPlay(api, state, side, ctx) {
      const targets = api.allCreatures(state).filter((c) => c.uid !== ctx.sourceUid && c.damage === 0);
      api.addLog(state, side, `「大个西比」震击全场，对 ${targets.length} 个其他未受伤生物造成 2 点伤害！`, 'combat');
      for (const cr of targets) {
        const f = api.findCreature(state, cr.uid);
        if (f) api.dealDamage(state, f.side, f.creature, 2, { killerSide: side });
      }
    },
  },

  // 037 凯里菲巨龙: 除非你拥有至少7琥魄，否则无法打出凯里菲巨龙。 | 战斗/收获：获得1琥魄。对1个生物造成5点伤害。
  '037': {
    canPlay(_api, state, side) {
      return state.players[side].amber >= 7;
    },
    onFight(api, state, side, cr) {
      api.gainAmber(state, side, 1, '「凯里菲巨龙」龙焰');
      const all = api.allCreatures(state);
      if (all.length > 0) {
        api.promptCreature(state, side, cr.uid, cr.card.name, all, '037', 'dragon-5', '选择「凯里菲巨龙」造成 5 点伤害的目标生物');
      }
    },
    onReap(api, state, side, cr) {
      api.gainAmber(state, side, 1, '「凯里菲巨龙」龙焰');
      const all = api.allCreatures(state);
      if (all.length > 0) {
        api.promptCreature(state, side, cr.uid, cr.card.name, all, '037', 'dragon-5', '选择「凯里菲巨龙」造成 5 点伤害的目标生物');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.dealDamage(state, f.side, f.creature, 5, { killerSide: side });
    },
  },

  // 038 峭壁之王: 所有敌方蛮族生物得到-2力量。(Handled in getCreaturePower)
  '038': { passive: true },

  // 039 克伦普: 敌方生物在与克伦普战斗中被摧毁后，其控制者失去1琥魄。
  '039': {
    onDestroyEnemyInFight(api, state, mySide, _me, _enemy, enemySide) {
      const lost = api.loseAmber(state, enemySide, 1);
      if (lost > 0) api.addLog(state, mySide, `「克伦普」击杀敌方生物，${api.sideLabel(enemySide)}失去 ${lost} 琥珀！`, 'amber');
    },
  },

  // 040 洛弥尔·焰拳: 打出：如果你的对手拥有至少7琥魄，其失去2琥魄。
  '040': {
    onPlay(api, state, side) {
      const oppSide = api.otherSide(side);
      if (state.players[oppSide].amber >= 7) {
        const lost = api.loseAmber(state, oppSide, 2);
        api.addLog(state, side, `「洛弥尔·焰拳」重击！${api.sideLabel(oppSide)}失去 ${lost} 琥珀！`, 'amber');
      }
    },
  },

  // 041 地精搜刮者: 遁行。收获：本回合剩余时间内，每次1个敌方生物被摧毁，你获得1琥魄。
  '041': {
    onReap(api, state, side) {
      state.players[side].lootBodiesCount += 1;
      api.addLog(state, side, '「地精搜刮者」收获：本回合每次敌方生物被摧毁，获得 1 琥珀！', 'amber');
    },
  },

  // 042 大鳄: 敌方生物在与大鳄战斗中被摧毁后，完全治疗大鳄并给予其1个+1力量指示物。
  '042': {
    onDestroyEnemyInFight(api, state, mySide, me) {
      api.healCreature(me, 999, state, mySide);
      me.powerCounters += 1;
      api.addLog(state, mySide, `「大鳄」击杀敌军，完全恢复生命并获得 +1 力量指示物（当前 +${me.powerCounters}）！`, 'combat');
    },
  },

  // 043 烦人鬼宾戈: 遁行。每个敌方生物入场后，对其造成1点伤害。(Handled in onCreatureEntersPlay)
  '043': { passive: true },

  // 044 抛石巨人: 在你回合中，每次你从手牌中弃掉1张蛮族卡牌，你可以对1个生物造成4点伤害。(Handled in discardHandCard)
  '044': {
    passive: true,
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) api.dealDamage(state, f.side, f.creature, 4, { killerSide: side });
    },
  },

  // 045 游荡食人魔: 你回合结束时，如果你本回合打出正好1张卡牌，游荡食人魔治疗2点伤害并抢占1琥魄。
  '045': {
    onTurnEnd(api, state, side, cr) {
      if (state.players[side].cardsPlayedThisTurn === 1) {
        const h = api.healCreature(cr, 2, state, side);
        const cap = api.captureAmber(state, side, cr, 1);
        api.addLog(state, side, `「游荡食人魔」回合结束触发：治疗 ${h} 点伤害${cap > 0 ? `并抢占 ${cap} 琥珀` : ''}！`, 'info');
      }
    },
  },

  // 046 重击斯迈什: 打出：击晕1个生物。
  '046': {
    onPlay(api, state, side, ctx) {
      const all = api.allCreatures(state);
      if (all.length > 0) {
        api.promptCreature(state, side, ctx.sourceUid, ctx.card.name, all, '046', 'smash-stun', '选择「重击斯迈什」要击晕的生物');
      }
    },
    onResolvePending(api, state, side, _p, choice) {
      const f = api.findCreature(state, choice);
      if (f) {
        f.creature.stunned = true;
        api.addLog(state, side, `「重击斯迈什」击晕了「${f.creature.card.name}」！`, 'combat');
      }
    },
  },

  // 047 不倦的克罗凯格: 无法收获；可跨势力使用；如果对手场上没有生物，摧毁不倦的克罗凯格。(Handled in canUseCreature & state check)
  '047': { passive: true },

  // 048 巨魔: 收获：巨魔治疗3点伤害。
  '048': {
    onReap(api, state, side, cr) {
      const h = api.healCreature(cr, 3, state, side);
      if (h > 0) api.addLog(state, side, `「巨魔」收获并治疗了自身 ${h} 点伤害。`, 'info');
    },
  },

  // 049 战争鼓手: 打出：将所有其他友方蛮族生物返回你的手牌。
  '049': {
    onPlay(api, state, side, ctx) {
      const p = state.players[side];
      const others = p.battleline.filter((c) => c.uid !== ctx.sourceUid && c.card.houseId === 'brobnar');
      for (const cr of others) api.removeCreature(state, side, cr, 'hand');
      api.addLog(state, side, `「战争鼓手」将 ${others.length} 个其他友方蛮族生物收回手牌！`, 'info');
    },
  },

  // 050 泰坦之血: 本生物得到+5力量。(Handled in getCreaturePower)
  '050': { passive: true },

  // 051 凤凰之心: 本生物获得：“摧毁：将本生物返回其所有者的手牌并对每个场上生物造成3点伤害。”
  '051': {
    onDestroyed(api, state, ownerSide, cr) {
      api.addLog(state, ownerSide, `「凤凰之心」涅槃触发！「${cr.card.name}」返回手牌，并对全场所有生物造成 3 点伤害！`, 'combat');
      // Return creature to hand (skipping discard), then burn board
      const idx = state.players[ownerSide].battleline.indexOf(cr);
      if (idx >= 0) {
        state.players[ownerSide].battleline.splice(idx, 1);
        if (cr.capturedAmber > 0) {
          state.players[api.otherSide(ownerSide)].amber += cr.capturedAmber;
          cr.capturedAmber = 0;
        }
        for (const up of cr.upgrades) {
          state.players[up.owner].discard.push({ uid: up.uid, card: up.card, owner: up.owner });
        }
        state.players[cr.owner].hand.push({ uid: cr.uid, card: cr.card, owner: cr.owner });
      }
      for (const other of api.allCreatures(state)) {
        const f = api.findCreature(state, other.uid);
        if (f) api.dealDamage(state, f.side, f.creature, 3, { killerSide: ownerSide });
      }
      return true; // Handled removal!
    },
  },

  // 052 骂街精通: 本生物获得嘲讽。打出：完全治疗本生物。
  '052': {
    onPlay(api, state, side, ctx) {
      if (ctx.attachedTo) {
        const h = api.healCreature(ctx.attachedTo.creature, 999, state, ctx.attachedTo.side);
        api.addLog(state, side, `「骂街精通」附着于「${ctx.attachedTo.creature.card.name}」，赋予嘲讽并治疗 ${h} 点伤害！`, 'info');
      }
    },
  },
};

export { ALL_HOUSES };
