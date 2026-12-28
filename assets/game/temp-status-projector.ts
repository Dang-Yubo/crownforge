import { KEYFORGE_HOUSES, type HouseId } from '../shared/keyforge-cards.ts';
import type { BattleState, PlayerSide } from './battle-types.ts';
import { getTurnEffectStacks } from './turn-effects.ts';

export type TempStatusTone = 'buff' | 'debuff';

export interface TempStatusBadge {
  readonly id: string;
  readonly tone: TempStatusTone;
  readonly label: string;
  readonly tag: string;
  readonly desc: string;
}

const HOUSE_ZH: Readonly<Record<HouseId, string>> = Object.fromEntries(
  KEYFORGE_HOUSES.map((h) => [h.id, h.name]),
) as Record<HouseId, string>;

const houseZh = (id: HouseId): string => HOUSE_ZH[id] ?? id;

/**
 * Pure, decoupled read-only projector that derives EVERY active temporary buff,
 * debuff, queued next-turn lock, and active board aura affecting `side` directly
 * from authoritative `BattleState` (zero mutation, zero UI coupling, always in sync).
 */
export function getTemporaryStatuses(state: BattleState, side: PlayerSide): TempStatusBadge[] {
  const p = state.players[side];
  const opp = state.players[side === 'player' ? 'ai' : 'player'];
  const list: TempStatusBadge[] = [];
  const isActiveTurn = state.activeSide === side;

  /* ==================== 1. Stackable Per-Turn Buffs (turnEffects) ==================== */
  if (isActiveTurn) {
    const lib = getTurnEffectStacks(p, 'library-access');
    if (lib > 0) {
      list.push({
        id: 'te-library-access',
        tone: 'buff',
        label: lib > 1 ? `📚 通行证 ×${lib}` : '📚 通行证',
        tag: '本回合增益',
        desc: `「图书馆通行证」生效中：本回合每打出另一张牌，额外抽取 ${lib} 张卡牌。`,
      });
    }

    const moon = getTurnEffectStacks(p, 'full-moon');
    if (moon > 0) {
      list.push({
        id: 'te-full-moon',
        tone: 'buff',
        label: moon > 1 ? `🌕 满月 ×${moon}` : '🌕 满月',
        tag: '本回合增益',
        desc: `「满月」生效中：本回合每打出 1 个生物，额外获得 +${moon} 琥珀。`,
      });
    }

    const hive = getTurnEffectStacks(p, 'crystal-hive');
    if (hive > 0) {
      list.push({
        id: 'te-crystal-hive',
        tone: 'buff',
        label: hive > 1 ? `🐝 蜂城 ×${hive}` : '🐝 蜂城',
        tag: '本回合增益',
        desc: `「水晶蜂城」生效中：本回合每有 1 个生物收获，额外获得 +${hive} 琥珀。`,
      });
    }

    const warsong = getTurnEffectStacks(p, 'warsong');
    if (warsong > 0) {
      list.push({
        id: 'te-warsong',
        tone: 'buff',
        label: warsong > 1 ? `📯 战歌 ×${warsong}` : '📯 战歌',
        tag: '本回合增益',
        desc: `「战歌」生效中：本回合每次使用生物战斗，额外获得 +${warsong} 琥珀。`,
      });
    }

    const loot = getTurnEffectStacks(p, 'loot-bodies');
    if (loot > 0) {
      list.push({
        id: 'te-loot-bodies',
        tone: 'buff',
        label: loot > 1 ? `💰 搜刮 ×${loot}` : '💰 搜刮',
        tag: '本回合增益',
        desc: `「搜刮尸体」生效中：本回合每有 1 个敌方生物被摧毁，获得 +${loot} 琥珀。`,
      });
    }

    const soft = getTurnEffectStacks(p, 'soft-landing');
    if (soft > 0) {
      list.push({
        id: 'te-soft-landing',
        tone: 'buff',
        label: soft > 1 ? `🛬 软着陆 ×${soft}` : '🛬 软着陆',
        tag: '本回合增益',
        desc: `「软着陆」生效中：本回合接下来打出的 ${soft} 张生物或神器将以重整状态入场。`,
      });
    }

    const marsReady = getTurnEffectStacks(p, 'next-mars-ready');
    if (marsReady > 0) {
      list.push({
        id: 'te-next-mars-ready',
        tone: 'buff',
        label: marsReady > 1 ? `🛸 火星重整 ×${marsReady}` : '🛸 火星重整',
        tag: '本回合增益',
        desc: `本回合接下来打出的 ${marsReady} 个火星生物将以重整状态入场。`,
      });
    }

    const charge = getTurnEffectStacks(p, 'charge-damage');
    if (charge > 0) {
      list.push({
        id: 'te-charge-damage',
        tone: 'buff',
        label: charge > 1 ? `⚔ 冲锋 ×${charge}` : '⚔ 冲锋',
        tag: '本回合增益',
        desc: `「冲锋陷阵」生效中：本回合每打出 1 个生物，对 1 个敌方生物造成 ${charge * 2} 点伤害。`,
      });
    }

    const hostage = getTurnEffectStacks(p, 'take-hostages');
    if (hostage > 0) {
      list.push({
        id: 'te-take-hostages',
        tone: 'buff',
        label: hostage > 1 ? `⛓ 人质 ×${hostage}` : '⛓ 人质',
        tag: '本回合增益',
        desc: `「扣押人质」生效中：本回合友方生物每次战斗后，抢占对手 ${hostage} 颗琥珀。`,
      });
    }

    /* ==================== 2. Non-Stacking Per-Turn Buffs ==================== */
    if (p.shieldOfJusticeActive) {
      list.push({
        id: 'bf-shield-of-justice',
        tone: 'buff',
        label: '🛡 正义护盾',
        tag: '本回合增益',
        desc: '本回合剩余时间内，所有友方生物免疫一切伤害。',
      });
    }

    if (p.dimensionDoorActive) {
      list.push({
        id: 'bf-dimension-door',
        tone: 'buff',
        label: '🌀 次元门',
        tag: '本回合增益',
        desc: '本回合通过收获获得的琥珀改为从对手处窃取。',
      });
    }

    if (p.phaseShiftRemaining > 0) {
      list.push({
        id: 'bf-phase-shift',
        tone: 'buff',
        label: p.phaseShiftRemaining > 1 ? `🔀 相位变换 ×${p.phaseShiftRemaining}` : '🔀 相位变换',
        tag: '本回合增益',
        desc: `本回合还可额外打出 ${p.phaseShiftRemaining} 张非逻机势力卡牌。`,
      });
    }

    if (p.warHorsemanActive) {
      list.push({
        id: 'bf-war-horseman',
        tone: 'buff',
        label: '🐎 战争冲锋',
        tag: '本回合增益',
        desc: '本回合所有友方生物均可无视激活势力发起战斗。',
      });
    }

    if (p.fightAllowedHousesThisTurn.length > 0) {
      const names = [...new Set(p.fightAllowedHousesThisTurn)].map(houseZh).join('/');
      list.push({
        id: 'bf-fight-houses',
        tone: 'buff',
        label: `⚔ 跨势战·${names}`,
        tag: '本回合增益',
        desc: `本回合可无视当前势力使用【${names}】生物发起战斗。`,
      });
    }

    if (p.marsUsableRemaining > 0) {
      list.push({
        id: 'bf-mars-usable',
        tone: 'buff',
        label: p.marsUsableRemaining > 1 ? `👽 火星可用 ×${p.marsUsableRemaining}` : '👽 火星可用',
        tag: '本回合增益',
        desc: `本回合还可额外使用 ${p.marsUsableRemaining} 张火星卡牌。`,
      });
    }

    if (p.sanctumUsableThisTurn) {
      list.push({
        id: 'bf-sanctum-usable',
        tone: 'buff',
        label: '✨ 圣堂可用',
        tag: '本回合增益',
        desc: '本回合可无视当前势力使用场上所有圣堂卡牌。',
      });
    }

    if (p.untamedUsableThisTurn) {
      list.push({
        id: 'bf-untamed-usable',
        tone: 'buff',
        label: '🌿 狂兽可用',
        tag: '本回合增益',
        desc: '本回合可无视当前势力使用场上所有狂兽卡牌。',
      });
    }

    if (p.noElusiveThisTurn) {
      list.push({
        id: 'bf-no-elusive',
        tone: 'buff',
        label: '👁 无视遁行',
        tag: '本回合增益',
        desc: '本回合攻击无视敌方生物的「遁行」免伤效果。',
      });
    }
  }

  /* ==================== 3. Active-Turn Debuffs ==================== */
  if (p.cantPlayMoreCardsThisTurn) {
    list.push({
      id: 'db-cant-play-more',
      tone: 'debuff',
      label: '🚫 本回合禁出牌',
      tag: '本回合减益',
      desc: '受「藏宝地图」限制，本回合剩余时间内无法再打出任何卡牌。',
    });
  }

  if (p.cantPlayActionsThisTurn) {
    list.push({
      id: 'db-cant-actions',
      tone: 'debuff',
      label: '🚫 禁行动牌',
      tag: '本回合减益',
      desc: '受「扰频风暴」限制，本回合无法打出行动牌。',
    });
  }

  if (p.cantPlayCreaturesThisTurn) {
    list.push({
      id: 'db-cant-creatures',
      tone: 'debuff',
      label: '🚫 禁生物牌',
      tag: '本回合减益',
      desc: '受「生灵结界」限制，本回合无法打出生物牌。',
    });
  }

  if (p.cantFightThisTurn) {
    list.push({
      id: 'db-cant-fight',
      tone: 'debuff',
      label: '🚫 禁止战斗',
      tag: '本回合减益',
      desc: '本回合无法使用生物发起战斗。',
    });
  }

  if (p.cantUseCardsThisTurn) {
    list.push({
      id: 'db-cant-use',
      tone: 'debuff',
      label: '🚫 禁用场上牌',
      tag: '本回合减益',
      desc: '受「时间跃迁猪」限制，本回合无法使用场上生物和神器（仍可打牌和弃牌）。',
    });
  }

  if (p.forcedHouseThisTurn) {
    const h = houseZh(p.forcedHouseThisTurn);
    list.push({
      id: 'db-forced-house',
      tone: 'debuff',
      label: `🎯 限选·${h}`,
      tag: '本回合减益',
      desc: `本回合被强制限定激活【${h}】势力。`,
    });
  }

  if (p.interdimensionalGraftThisTurn) {
    list.push({
      id: 'db-graft-now',
      tone: 'debuff',
      label: '💸 跨次元嫁接',
      tag: '本回合减益',
      desc: '受「跨次元嫁接」影响：本回合若熔铸王冠，剩余全部琥珀将交给对手！',
    });
  }

  /* ==================== 4. Queued Next-Turn Modifiers (*NextTurn) ==================== */
  if (p.skipForgeNextTurn) {
    list.push({
      id: 'nt-skip-forge',
      tone: 'debuff',
      label: '⛔ 下回合禁锻冠',
      tag: '下回合减益',
      desc: '受「瘴气」影响，下个回合将跳过「熔铸王冠」阶段。',
    });
  }

  if (p.extraForgeCostNextTurn > 0) {
    list.push({
      id: 'nt-forge-cost-up',
      tone: 'debuff',
      label: `⛓ 下回合锻费 +${p.extraForgeCostNextTurn}`,
      tag: '下回合减益',
      desc: `下个回合熔铸王冠所需琥珀费用临时增加 ${p.extraForgeCostNextTurn} 点。`,
    });
  } else if (p.extraForgeCostNextTurn < 0) {
    const reduce = Math.abs(p.extraForgeCostNextTurn);
    list.push({
      id: 'nt-forge-cost-down',
      tone: 'buff',
      label: `✨ 下回合锻费 -${reduce}`,
      tag: '下回合增益',
      desc: `下个回合熔铸王冠所需琥珀费用临时减少 ${reduce} 点。`,
    });
  }

  if (p.forcedHouseNextTurn) {
    const h = houseZh(p.forcedHouseNextTurn);
    list.push({
      id: 'nt-forced-house',
      tone: 'debuff',
      label: `🎯 下回合限${h}`,
      tag: '下回合减益',
      desc: `下个回合将被强制限定只能激活【${h}】势力。`,
    });
  }

  if (p.cantPlayActionsNextTurn) {
    list.push({
      id: 'nt-cant-actions',
      tone: 'debuff',
      label: '🚫 下回合禁行动',
      tag: '下回合减益',
      desc: '受「扰频风暴」影响，下个回合无法打出行动牌。',
    });
  }

  if (p.cantPlayCreaturesNextTurn) {
    list.push({
      id: 'nt-cant-creatures',
      tone: 'debuff',
      label: '🚫 下回合禁生物',
      tag: '下回合减益',
      desc: '受「生灵结界」影响，下个回合无法打出生物牌。',
    });
  }

  if (p.cantFightNextTurn) {
    list.push({
      id: 'nt-cant-fight',
      tone: 'debuff',
      label: '🚫 下回合禁战斗',
      tag: '下回合减益',
      desc: '下个回合无法使用生物发起战斗。',
    });
  }

  if (p.cantUseCardsNextTurn) {
    list.push({
      id: 'nt-cant-use',
      tone: 'debuff',
      label: '🚫 下回合禁用牌',
      tag: '下回合减益',
      desc: '受「时间跃迁猪」影响，下个回合无法使用场上生物与神器。',
    });
  }

  if (p.interdimensionalGraftNextTurn) {
    list.push({
      id: 'nt-graft',
      tone: 'debuff',
      label: '💸 下回合嫁接',
      tag: '下回合减益',
      desc: '受「跨次元嫁接」影响：下个回合若熔铸王冠，剩余全部琥珀将交给对手！',
    });
  }

  /* ==================== 5. Live Board-Aura Restrictions Affecting `side` ==================== */
  if (opp.battleline.some((c) => c.card.number === '085')) {
    const used = isActiveTurn ? p.cardsPlayedThisTurn : 0;
    list.push({
      id: 'aura-ember-imp',
      tone: 'debuff',
      label: isActiveTurn ? `🔥 限出牌 ${used}/2` : '🔥 每回合限出2牌',
      tag: '敌方光环',
      desc: `受敌方「余烬小鬼」光环影响：每个回合无法打出多于 2 张卡牌${isActiveTurn ? `（本回合已打出 ${used}/2）` : ''}。`,
    });
  }

  const lockedHouses = new Set<HouseId>();
  for (const c of opp.battleline) {
    if (c.card.number === '094' && c.lockedHouse) lockedHouses.add(c.lockedHouse);
  }
  for (const lh of lockedHouses) {
    const h = houseZh(lh);
    list.push({
      id: `aura-lash-${lh}`,
      tone: 'debuff',
      label: `🔒 禁选·${h}`,
      tag: '敌方光环',
      desc: `受敌方「弦爪魔」在场光环影响：无法选择【${h}】作为激活势力。`,
    });
  }

  if (p.battleline.some((c) => c.card.number === '194')) {
    list.push({
      id: 'aura-grommid',
      tone: 'debuff',
      label: '🚫 格罗米德禁生物',
      tag: '在场限制',
      desc: '「格罗米德」在场期间，你无法打出生物牌。',
    });
  }

  if (opp.artifacts.some((a) => a.card.number === '285')) {
    list.push({
      id: 'aura-customs-office',
      tone: 'debuff',
      label: '💰 打神器 +1珀税',
      tag: '敌方光环',
      desc: '受敌方「海关」影响：每打出 1 张神器牌须向对手支付 1 颗琥珀。',
    });
  }

  if (opp.battleline.some((c) => c.card.number === '100')) {
    list.push({
      id: 'aura-succubus-tentacle',
      tone: 'debuff',
      label: '💰 用神器 +1珀税',
      tag: '敌方光环',
      desc: '受敌方「触手魔」影响：每次使用神器须向对手支付 1 颗琥珀。',
    });
  }

  return list;
}
