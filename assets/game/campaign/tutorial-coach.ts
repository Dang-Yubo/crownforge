import type { HouseId } from '../../shared/keyforge-cards.ts';
import type { TutorialStep } from '../../shared/campaign-contracts.ts';
import { grantTutorialCardsToHand } from '../battle-engine.ts';
import type { BattleState } from '../battle-types.ts';

export type TutorialActionEvent =
  | TutorialStep['completeOn']
  | 'play';

export interface TutorialActionQuery {
  readonly kind:
    | 'choose-house'
    | 'play'
    | 'reap'
    | 'fight'
    | 'action'
    | 'discard'
    | 'end-turn'
    | 'target-creature';
  readonly cardNumber?: string;
  readonly house?: HouseId;
}

const TUTORIAL_SCRIPTS: Readonly<Record<string, readonly TutorialStep[]>> = {
  'tut-1-1': [
    {
      id: 'tut-1-1-1',
      turn: 1,
      phase: 'main',
      strictLock: true,
      cursorMode: 'drag-card-to-board',
      highlightCardNumber: '124',
      highlightAction: 'play',
      completeOn: 'play-card',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'exclaim',
      bannerTitle: '第 1 步 · 打出『双头放电』',
      bannerText:
        '把『双头放电』拖到牌桌上电翻那只虫子！左上角印着琥珀宝石，打出就白赚 1 颗琥珀！',
    },
    {
      id: 'tut-1-1-2',
      turn: 1,
      phase: 'main',
      strictLock: true,
      grantCardsToHand: ['139'],
      cursorMode: 'drag-card-to-board',
      highlightCardNumber: '139',
      highlightAction: 'play',
      completeOn: 'play-card',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'idea',
      bannerTitle: '第 2 步 · 召唤『书顿博士』',
      bannerText: '干得漂亮！现在把我（『书顿博士』）拖到战场上助阵吧！',
    },
    {
      id: 'tut-1-1-3',
      turn: 1,
      phase: 'main',
      strictLock: true,
      cursorMode: 'click-end-turn',
      highlightAction: 'end-turn',
      completeOn: 'end-turn',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'normal',
      bannerTitle: '第 3 步 · 结束回合自动重整',
      bannerText:
        '刚上场的生物需要休息（横置状态）。点右下角『结束回合』，下回合我就能自动重整干活啦！',
    },
    {
      id: 'tut-1-1-4',
      turn: 3,
      phase: 'main',
      strictLock: true,
      cursorMode: 'click-creature-reap',
      highlightCardNumber: '139',
      highlightAction: 'reap',
      completeOn: 'reap',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'laugh',
      bannerTitle: '第 4 步 · 使用『书顿博士』收获',
      bannerText:
        '我已经重整就绪！点击场上的『书顿博士』选择『收获』，拿 1 琥珀还能顺手抽牌！',
    },
    {
      id: 'tut-1-1-5',
      turn: 3,
      phase: 'main',
      strictLock: true,
      cursorMode: 'drag-card-to-board',
      highlightCardNumber: '110',
      highlightAction: 'play',
      completeOn: 'play-card',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'exclaim',
      bannerTitle: '第 5 步 · 打出『朦胧雾化』报将',
      bannerText: '再把刚抽到的『朦胧雾化』拖上牌桌，凑齐 4 颗琥珀达成『报将』！',
    },
    {
      id: 'tut-1-1-6',
      turn: 3,
      phase: 'main',
      strictLock: true,
      cursorMode: 'click-end-turn',
      highlightAction: 'end-turn',
      completeOn: 'end-turn',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'laugh',
      bannerTitle: '第 6 步 · 结束回合熔铸王冠',
      bannerText: '琥珀已满！点击『结束回合』，下回合开始就会自动为你熔铸第一枚王冠碎片！',
    },
  ],

  'tut-1-2': [
    {
      id: 'tut-1-2-1',
      turn: 1,
      phase: 'choose-house',
      strictLock: true,
      requiredHouse: 'untamed',
      highlightAction: 'choose-house',
      cursorMode: 'click-house-orb',
      completeOn: 'choose-house',
      speakerName: '荒野森巫',
      speakerBust: 'bust-witch',
      emotion: 'exclaim',
      bannerTitle: '第 1 步 · 激活『狂兽』势力',
      bannerText: '每回合只能激活 1 个势力！快点击『狂兽』徽章，先救重伤的远古巨熊！',
    },
    {
      id: 'tut-1-2-2',
      turn: 1,
      phase: 'main',
      strictLock: true,
      highlightCardNumber: '338',
      targetCardNumber: '345',
      highlightAction: 'play',
      cursorMode: 'drag-card-to-friendly',
      completeOn: 'play-card',
      speakerName: '荒野森巫',
      speakerBust: 'bust-witch',
      emotion: 'idea',
      bannerTitle: '第 2 步 · 治愈『远古巨熊』',
      bannerText:
        '把『活力恢复』拖上牌桌治疗『远古巨熊』！治满 3 点伤还能额外再赚 1 颗琥珀！',
    },
    {
      id: 'tut-1-2-3',
      turn: 1,
      phase: 'main',
      strictLock: true,
      grantCardsToHand: ['360', '351'],
      highlightCardNumber: '360',
      highlightAction: 'play',
      cursorMode: 'drag-card-to-board',
      completeOn: 'play-card',
      speakerName: '荒野森巫',
      speakerBust: 'bust-witch',
      emotion: 'laugh',
      bannerTitle: '第 3 步 · 召唤『猛力虎』触发战吼',
      bannerText:
        '巨熊恢复精神啦！森林伙伴来助阵了——把『猛力虎』拖上场，它的『打出：』战吼能直接扑杀敌机！',
    },
    {
      id: 'tut-1-2-4',
      turn: 1,
      phase: 'main',
      strictLock: true,
      highlightCardNumber: '345',
      highlightAction: 'fight',
      cursorMode: 'drag-creature-fight',
      completeOn: 'fight',
      speakerName: '荒野森巫',
      speakerBust: 'bust-witch',
      emotion: 'exclaim',
      bannerTitle: '第 4 步 · 指挥巨熊发起首次『战斗』',
      bannerText:
        '现在拖动重整的『远古巨熊』撞向敌方怪兽，发起你的第一次『战斗』！之后即可自由指挥双势力获胜！',
    },
  ],

  'tut-1-3': [
    {
      id: 'tut-1-3-1',
      turn: 1,
      phase: 'main',
      strictLock: true,
      highlightCardNumber: '350',
      highlightAction: 'play',
      cursorMode: 'drag-card-to-board',
      completeOn: 'play-card',
      speakerName: '荒野森巫',
      speakerBust: 'bust-witch',
      emotion: 'idea',
      bannerTitle: '第 1 步 · 侧翼部署生物（左翼 / 右翼）',
      bannerText:
        '新生物只能置入战线的【左翼】或【右翼】！把『露珠妖精』拖上牌桌，挑选侧翼站位保护脆弱妖精！',
    },
    {
      id: 'tut-1-3-2',
      turn: 1,
      phase: 'main',
      strictLock: true,
      grantCardsToHand: ['332'],
      highlightCardNumber: '332',
      highlightAction: 'discard',
      cursorMode: 'click-card-discard',
      completeOn: 'discard',
      speakerName: '克劳狄乌斯',
      speakerBust: 'bust-claudius',
      emotion: 'exclaim',
      bannerTitle: '第 2 步 · 主动弃置冗余牌加速过牌',
      bannerText:
        '刚送来的『二次生长』此刻弃牌堆无生物可用！选中它点击【弃置】腾出抽牌位，学完即可自由指挥赢下石碑之战！',
    },
  ],

  'tut-1-5': [
    {
      id: 'tut-1-5-1',
      phase: 'main',
      strictLock: false,
      highlightCardNumber: '370',
      highlightAction: 'play',
      cursorMode: 'drag-card-to-friendly',
      completeOn: 'play-card',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'idea',
      bannerTitle: '第 1 步 · 附着升级牌『野狼之道』',
      bannerText:
        '打出升级牌『野狼之道』(#370) 并附着给 1 名友方生物！升级牌永久强化该生物，赋予它【游击】免受反击伤害！',
    },
    {
      id: 'tut-1-5-2',
      phase: 'main',
      strictLock: false,
      highlightAction: 'fight',
      cursorMode: 'drag-creature-fight',
      completeOn: 'fight',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'exclaim',
      bannerTitle: '第 2 步 · 巧用游击 / 突袭，或先破除遁行护盾',
      bannerText:
        '发动一次战斗！拥有【游击】进攻不吃反击、【突袭】可先手抢伤；面对【遁行】敌军时首次攻击会先破除闪避护盾。',
    },
    {
      id: 'tut-1-5-3',
      phase: 'main',
      strictLock: false,
      highlightAction: 'end-turn',
      cursorMode: 'click-end-turn',
      completeOn: 'end-turn',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'laugh',
      bannerTitle: '第 3 步 · 击溃携珀敌军并留意报将（Check）！',
      bannerText:
        '消灭身上抢占着琥珀的敌方生物，抢占的琥珀会全部退回你的琥珀池！攒满 6 琥珀结束回合，观察报将警报！',
    },
  ],
};

function ensureTutorialState(state: BattleState): Record<string, unknown> {
  if (!state.customState) {
    state.customState = {};
  }
  if (typeof state.customState.tutorialStepIndex !== 'number') {
    state.customState.tutorialStepIndex = 0;
  }
  return state.customState;
}

/** Return the ordered micro-step tutorial script for a given `tutorialId` (`tut-1-1`, `tut-1-2`, `tut-1-3`, `tut-1-5`). */
export function getTutorialSteps(tutorialId: string): readonly TutorialStep[] {
  return TUTORIAL_SCRIPTS[tutorialId] ?? [];
}

/** Return the currently active `TutorialStep` for `state`, or `null` if completed / dismissed / non-tutorial stage. */
export function getActiveTutorialStep(state: BattleState): TutorialStep | null {
  const tutorialId = state.matchConfig?.tutorialId;
  if (!tutorialId) return null;
  const bag = ensureTutorialState(state);
  if (bag.tutorialDismissed === true) return null;

  const steps = getTutorialSteps(tutorialId);
  const idx = bag.tutorialStepIndex as number;
  if (idx < 0 || idx >= steps.length) return null;
  return steps[idx] ?? null;
}

/**
 * Deal the active tutorial step's `grantCardsToHand` batch into the player's hand once,
 * tracking granted step IDs in `state.customState.grantedTutorialSteps` so cards never duplicate.
 */
export function applyTutorialStepGrants(state: BattleState): boolean {
  const step = getActiveTutorialStep(state);
  if (!step || !step.grantCardsToHand || step.grantCardsToHand.length === 0) return false;
  const bag = ensureTutorialState(state);
  if (!Array.isArray(bag.grantedTutorialSteps)) {
    bag.grantedTutorialSteps = [];
  }
  const granted = bag.grantedTutorialSteps as string[];
  if (granted.includes(step.id)) return false;

  granted.push(step.id);
  grantTutorialCardsToHand(state, step.grantCardsToHand);
  return true;
}

/**
 * Evaluate whether a player action is permitted under the active tutorial step's `strictLock`.
 * Unlocks everything when there is no active step or `step.strictLock` is falsy.
 */
export function isTutorialActionAllowed(
  state: BattleState,
  action: TutorialActionQuery,
): { allowed: boolean; reason?: string } {
  const step = getActiveTutorialStep(state);
  if (!step || !step.strictLock) {
    return { allowed: true };
  }

  // House selection phase handling
  if (action.kind === 'choose-house') {
    if (step.highlightAction === 'choose-house' || step.requiredHouse) {
      if (action.house === step.requiredHouse) {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason: `请按教学指引选择指定势力（${step.bannerTitle}）！`,
      };
    }
    // Allow automatic/required single-house declaration when entering a 'main'-phase step
    if (state.phase === 'choose-house') {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: `请先完成当前教学步骤：${step.bannerTitle}！`,
    };
  }

  switch (step.highlightAction) {
    case 'choose-house': {
      return {
        allowed: false,
        reason: `请先按指引选择势力（${step.bannerTitle}）！`,
      };
    }
    case 'play': {
      if (action.kind === 'play') {
        if (!step.highlightCardNumber || action.cardNumber === step.highlightCardNumber) {
          return { allowed: true };
        }
        return {
          allowed: false,
          reason: `请先打出教学高亮的卡牌（${step.bannerTitle}）！`,
        };
      }
      if (action.kind === 'target-creature') {
        if (!step.targetCardNumber || action.cardNumber === step.targetCardNumber) {
          return { allowed: true };
        }
        return {
          allowed: false,
          reason: `请选择教学指引的目标生物（${step.bannerTitle}）！`,
        };
      }
      return {
        allowed: false,
        reason: `请先完成当前教学出牌指引（${step.bannerTitle}）！`,
      };
    }
    case 'reap': {
      if (action.kind === 'reap') {
        if (!step.highlightCardNumber || action.cardNumber === step.highlightCardNumber) {
          return { allowed: true };
        }
        return {
          allowed: false,
          reason: `请使用指定生物执行【收获】（${step.bannerTitle}）！`,
        };
      }
      if (action.kind === 'target-creature' && state.pending !== null) {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason: `请先按指引执行【收获】（${step.bannerTitle}）！`,
      };
    }
    case 'fight': {
      if (action.kind === 'fight') {
        if (!step.highlightCardNumber || action.cardNumber === step.highlightCardNumber) {
          return { allowed: true };
        }
        return {
          allowed: false,
          reason: `请指挥指定生物发起【战斗】（${step.bannerTitle}）！`,
        };
      }
      if (action.kind === 'target-creature') {
        if (!step.targetCardNumber || action.cardNumber === step.targetCardNumber) {
          return { allowed: true };
        }
        return {
          allowed: false,
          reason: `请选择教学指引的战斗目标（${step.bannerTitle}）！`,
        };
      }
      return {
        allowed: false,
        reason: `请先按指引发起【战斗】（${step.bannerTitle}）！`,
      };
    }
    case 'discard': {
      if (action.kind === 'discard') {
        if (!step.highlightCardNumber || action.cardNumber === step.highlightCardNumber) {
          return { allowed: true };
        }
        return {
          allowed: false,
          reason: `请先弃置指定手牌（${step.bannerTitle}）！`,
        };
      }
      return {
        allowed: false,
        reason: `请先按指引执行【弃置】（${step.bannerTitle}）！`,
      };
    }
    case 'end-turn': {
      if (action.kind === 'end-turn') {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason: `请先点击『结束回合』继续教学（${step.bannerTitle}）！`,
      };
    }
    case 'action': {
      if (action.kind === 'action') {
        if (!step.highlightCardNumber || action.cardNumber === step.highlightCardNumber) {
          return { allowed: true };
        }
        return {
          allowed: false,
          reason: `请发动指定卡牌的行动异能（${step.bannerTitle}）！`,
        };
      }
      if (action.kind === 'target-creature') {
        if (!step.targetCardNumber || action.cardNumber === step.targetCardNumber) {
          return { allowed: true };
        }
      }
      return {
        allowed: false,
        reason: `请先完成当前教学步骤：${step.bannerTitle}！`,
      };
    }
    default:
      return { allowed: true };
  }
}

function doesActionMatchStep(
  step: TutorialStep,
  eventKind: TutorialActionEvent,
  cardNumber?: string,
): boolean {
  switch (step.completeOn) {
    case 'play-card': {
      const isPlay = eventKind === 'play-card' || eventKind === 'play' || eventKind === 'any-play';
      if (!isPlay) return false;
      const expected = step.highlightCardNumber;
      if (expected && cardNumber !== expected) return false;
      return true;
    }
    case 'any-play': {
      const isPlay = eventKind === 'any-play' || eventKind === 'play-card' || eventKind === 'play';
      if (!isPlay) return false;
      if (step.highlightCardNumber && cardNumber && cardNumber !== step.highlightCardNumber) return false;
      return true;
    }
    case 'reap': {
      if (eventKind !== 'reap') return false;
      if (step.highlightCardNumber && cardNumber && cardNumber !== step.highlightCardNumber) return false;
      return true;
    }
    case 'fight': {
      if (eventKind !== 'fight') return false;
      if (step.highlightCardNumber && cardNumber && cardNumber !== step.highlightCardNumber) return false;
      return true;
    }
    case 'discard': {
      if (eventKind !== 'discard') return false;
      if (step.highlightCardNumber && cardNumber && cardNumber !== step.highlightCardNumber) return false;
      return true;
    }
    case 'choose-house': {
      if (eventKind !== 'choose-house') return false;
      const expectedHouse = step.requiredHouse ?? step.targetCardNumber;
      if (expectedHouse && cardNumber && cardNumber !== expectedHouse) return false;
      return true;
    }
    case 'use-artifact':
    case 'end-turn':
    case 'forge':
    case 'manual':
      return eventKind === step.completeOn;
  }
}

/**
 * Evaluate a player action against the current tutorial step.
 * Advances `state.customState.tutorialStepIndex`, automatically delivers the next step's
 * `grantCardsToHand` batch (once per step ID), and returns `true` when the active step completes.
 */
export function advanceTutorialOnAction(
  state: BattleState,
  eventKind: TutorialActionEvent,
  cardNumber?: string,
): boolean {
  const step = getActiveTutorialStep(state);
  if (!step) return false;
  if (!doesActionMatchStep(step, eventKind, cardNumber)) return false;

  const bag = ensureTutorialState(state);
  const currentIdx = bag.tutorialStepIndex as number;
  bag.tutorialStepIndex = currentIdx + 1;
  applyTutorialStepGrants(state);
  return true;
}

/** Dismiss the active tutorial banner for the remainder of the match. */
export function dismissTutorialBanner(state: BattleState): void {
  const bag = ensureTutorialState(state);
  bag.tutorialDismissed = true;
}
