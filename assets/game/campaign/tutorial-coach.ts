import type { TutorialStep } from '../../shared/campaign-contracts.ts';
import type { BattleState } from '../battle-types.ts';

export type TutorialActionEvent =
  | TutorialStep['completeOn']
  | 'play';

const TUTORIAL_SCRIPTS: Readonly<Record<string, readonly TutorialStep[]>> = {
  'tut-1-1': [
    {
      id: 'tut-1-1-1',
      turn: 1,
      phase: 'main',
      bannerTitle: '第 1 步 · 打出行动牌「双头放电」',
      bannerText:
        '点击手牌中的「双头放电」(#124)！它左上角自带奖励琥珀，打出后立刻 +1 琥珀并造成伤害，结算完毕自动进入弃牌堆。',
      highlightCardNumber: '124',
      highlightAction: 'play',
      completeOn: 'play-card',
      targetCardNumber: '124',
    },
    {
      id: 'tut-1-1-2',
      turn: 1,
      phase: 'main',
      bannerTitle: '第 2 步 · 召唤生物「书顿博士」',
      bannerText:
        '打出「书顿博士」(#139) 登场！所有生物刚入场时默认处于【横置】状态，本回合暂时无法行动，下回合自动重整。',
      highlightCardNumber: '139',
      highlightAction: 'play',
      completeOn: 'play-card',
      targetCardNumber: '139',
    },
    {
      id: 'tut-1-1-3',
      turn: 1,
      phase: 'main',
      bannerTitle: '第 3 步 · 结束回合（重整并补满 6 张牌）',
      bannerText:
        '点击【结束回合】！回合结束时，你的所有场上生物将自动【重整】站起，并且免费补充手牌至 6 张。',
      highlightAction: 'end-turn',
      completeOn: 'end-turn',
    },
    {
      id: 'tut-1-1-4',
      turn: 3,
      phase: 'main',
      bannerTitle: '第 4 步 · 使用「书顿博士」收获琥珀并抽牌',
      bannerText:
        '现在「书顿博士」(#139) 已经重整！点击他执行【收获】：立刻获得 +1 琥珀，并触发博士异能额外抽 1 张牌！',
      highlightCardNumber: '139',
      highlightAction: 'reap',
      completeOn: 'reap',
      targetCardNumber: '139',
    },
    {
      id: 'tut-1-1-5',
      turn: 3,
      phase: 'main',
      bannerTitle: '第 5 步 · 结束回合，见证第 1 阶段自动锻冠！',
      bannerText:
        '凑满 4 琥珀后结束回合！轮到你下回合的【第 1 阶段】时，系统将自动消耗琥珀为你熔铸首枚王冠碎片！',
      highlightAction: 'end-turn',
      completeOn: 'forge',
    },
  ],

  'tut-1-2': [
    {
      id: 'tut-1-2-1',
      turn: 1,
      phase: 'choose-house',
      bannerTitle: '第 1 步 · 选择「狂兽」势力',
      bannerText:
        '现在你同时拥有【逻机】与【狂兽】双势力！场上「远古巨熊」(#345) 正负伤待援，先选择【狂兽】势力才能打出狂兽卡牌。',
      highlightAction: 'choose-house',
      completeOn: 'choose-house',
      targetCardNumber: 'untamed',
    },
    {
      id: 'tut-1-2-2',
      turn: 1,
      phase: 'main',
      bannerTitle: '第 2 步 · 打出「活力恢复」治愈远古巨熊',
      bannerText:
        '打出「活力恢复」(#338) 治疗受伤的「远古巨熊」(#345)！治满 3 点伤害还会额外奖励 +1 琥珀！',
      highlightCardNumber: '338',
      highlightAction: 'play',
      completeOn: 'play-card',
      targetCardNumber: '338',
    },
    {
      id: 'tut-1-2-3',
      turn: 1,
      phase: 'main',
      bannerTitle: '第 3 步 · 召唤「猛力虎」触发入场战吼',
      bannerText:
        '打出「猛力虎」(#360)！它的【打出】战吼异能可立刻向 1 个敌方生物轰出 4 点伤害，轻松扫除障碍！',
      highlightCardNumber: '360',
      highlightAction: 'play',
      completeOn: 'play-card',
      targetCardNumber: '360',
    },
    {
      id: 'tut-1-2-4',
      turn: 1,
      phase: 'main',
      bannerTitle: '第 4 步 · 结束回合，下回合切换至「逻机」',
      bannerText:
        '点击【结束回合】！下个回合试试改选【逻机】势力，打出手牌里的逻机卡牌，感受双势力轮换的威力！',
      highlightAction: 'end-turn',
      completeOn: 'end-turn',
    },
  ],

  'tut-1-3': [
    {
      id: 'tut-1-3-1',
      phase: 'main',
      bannerTitle: '第 1 步 · 发起生物战斗',
      bannerText:
        '指挥 1 名重整的友方生物点击【战斗】攻击敌方生物！双方将按力量值同时造成伤害，伤害达到力量即摧毁。',
      highlightAction: 'fight',
      completeOn: 'fight',
    },
    {
      id: 'tut-1-3-2',
      phase: 'main',
      bannerTitle: '第 2 步 · 侧翼部署生物（左翼 / 右翼）',
      bannerText:
        '打出 1 张生物牌并选择将其放置在战线的【左翼】或【右翼】！新生物只能置入两端，善用站位保护核心生物。',
      highlightAction: 'play',
      completeOn: 'any-play',
    },
    {
      id: 'tut-1-3-3',
      phase: 'main',
      bannerTitle: '第 3 步 · 弃置冗余同势力手牌加速过牌',
      bannerText:
        '选中 1 张暂时用不上的当前势力手牌并【弃置】！回合末会自动补满 6 张牌，主动弃牌能让你更快抽到关键牌！',
      highlightAction: 'discard',
      completeOn: 'discard',
    },
  ],

  'tut-1-5': [
    {
      id: 'tut-1-5-1',
      phase: 'main',
      bannerTitle: '第 1 步 · 附着升级牌「野狼之道」',
      bannerText:
        '打出升级牌「野狼之道」(#370) 并附着给 1 名友方生物！升级牌永久强化该生物，赋予它【游击】免受反击伤害！',
      highlightCardNumber: '370',
      highlightAction: 'play',
      completeOn: 'play-card',
      targetCardNumber: '370',
    },
    {
      id: 'tut-1-5-2',
      phase: 'main',
      bannerTitle: '第 2 步 · 巧用游击 / 突袭，或先破除遁行护盾',
      bannerText:
        '发动一次战斗！拥有【游击】进攻不吃反击、【突袭】可先手抢伤；面对【遁行】敌军时首次攻击会先破除闪避护盾。',
      highlightAction: 'fight',
      completeOn: 'fight',
    },
    {
      id: 'tut-1-5-3',
      phase: 'main',
      bannerTitle: '第 3 步 · 击溃携珀敌军并留意报将（Check）！',
      bannerText:
        '消灭身上抢占着琥珀的敌方生物，抢占的琥珀会全部退回你的琥珀池！攒满 6 琥珀结束回合，观察报将警报！',
      highlightAction: 'end-turn',
      completeOn: 'end-turn',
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

function doesActionMatchStep(
  step: TutorialStep,
  eventKind: TutorialActionEvent,
  cardNumber?: string,
): boolean {
  switch (step.completeOn) {
    case 'play-card': {
      const isPlay = eventKind === 'play-card' || eventKind === 'play' || eventKind === 'any-play';
      if (!isPlay) return false;
      if (step.targetCardNumber && cardNumber !== step.targetCardNumber) return false;
      return true;
    }
    case 'any-play': {
      const isPlay = eventKind === 'any-play' || eventKind === 'play-card' || eventKind === 'play';
      if (!isPlay) return false;
      if (step.targetCardNumber && cardNumber && cardNumber !== step.targetCardNumber) return false;
      return true;
    }
    case 'reap': {
      if (eventKind !== 'reap') return false;
      if (step.targetCardNumber && cardNumber && cardNumber !== step.targetCardNumber) return false;
      return true;
    }
    case 'choose-house': {
      if (eventKind !== 'choose-house') return false;
      if (step.targetCardNumber && cardNumber && cardNumber !== step.targetCardNumber) return false;
      return true;
    }
    case 'fight':
    case 'use-artifact':
    case 'discard':
    case 'end-turn':
    case 'forge':
    case 'manual':
      return eventKind === step.completeOn;
  }
}

/**
 * Evaluate a player action against the current tutorial step.
 * Advances `state.customState.tutorialStepIndex` and returns `true` when the active step completes.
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
  return true;
}

/** Dismiss the active tutorial banner for the remainder of the match. */
export function dismissTutorialBanner(state: BattleState): void {
  const bag = ensureTutorialState(state);
  bag.tutorialDismissed = true;
}
