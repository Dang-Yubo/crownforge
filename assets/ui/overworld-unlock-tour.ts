import { VAULT_CRATE_PRICE } from '../game/campaign/campaign-storage.ts';
import type { SystemUnlockId } from '../shared/campaign-contracts.ts';

/**
 * Decoupled Overworld Feature Unlock Animation & Spotlight Tour Module.
 *
 * Covers EVERY chapter system unlock (`SystemUnlockId`: 1-3 through 8-3) exhaustively.
 * Triggered exclusively when returning to the Overworld after a FIRST clear that unlocks
 * a new system:
 * 1. Plays a golden break-lock spotlight animation on the newly unlocked top-bar button
 *    with a crisp callout inviting the player to enter;
 * 2. Upon entering that hub (via CTA or by directly clicking the highlighted button),
 *    guides the player through each newly unlocked feature with concise 1-sentence
 *    spotlight callouts (always skippable).
 */

export type UnlockTourHub = 'codex-lore' | 'pods' | 'workshop' | 'arcade' | 'bag';

export interface UnlockTourCallbacks {
  readonly openCodexLore: () => void;
  readonly openPodsTab: (tab: 'assembly' | 'tuner') => void;
  readonly openWorkshopTab: (tab: 'relics' | 'pods' | 'crate') => void;
  readonly openTrialsHall: () => void;
  readonly openBag: () => void;
}

interface TourStep {
  readonly selector: string;
  readonly fallbackSelector?: string;
  readonly title: string;
  readonly badge: string;
  readonly desc: string;
  readonly cta: string;
  readonly burst?: boolean;
  readonly beforeShow?: (cbs: UnlockTourCallbacks) => void;
}

interface UnlockTourScript {
  readonly entryHub: UnlockTourHub;
  readonly steps: readonly TourStep[];
}

export interface OverworldUnlockTourController {
  /** Trigger unlock spotlight tour for a newly unlocked campaign system. */
  triggerForSystem(systemId: SystemUnlockId | null | undefined): boolean;
  /** Advance automatically if the player directly clicked the highlighted top-bar button. */
  onHubOpened(hub: UnlockTourHub): void;
  /** Immediately close any active tour overlay. */
  dismiss(): void;
  readonly isActive: () => boolean;
}

/** Exhaustive map: TypeScript enforces every `SystemUnlockId` has a guided unlock tour! */
export const UNLOCK_TOUR_SCRIPTS: Readonly<Record<SystemUnlockId, UnlockTourScript>> = {
  'codex-lore': {
    entryHub: 'codex-lore',
    steps: [
      {
        selector: '[data-ui-action="ow-open-lore"]',
        title: '✦ 新功能解锁 · 熔炉秘典',
        badge: '新启封',
        desc: '林海遗碑已为你盖下首枚金色章节印章！点击这里翻开《熔炉秘典》，查阅七族世界观与全卡图鉴。',
        cta: '翻开秘典看看 ▸',
        burst: true,
      },
      {
        selector: '[data-ui-part="codex-lore-stamp-count"]',
        fallbackSelector: '[data-ui-part="codex-lore-view"]',
        title: '七族风物志与金印',
        badge: '1 / 2',
        desc: '通关每章奇遇（X-3）与首领战（X-7 / 8-3）都会在此点亮鎏金印章，逐步揭开七大势力与客串档案。',
        cta: '下一个 ▸',
        beforeShow: (cbs) => cbs.openCodexLore(),
      },
      {
        selector: '[data-codex-tab="cards"]',
        title: '全 370 张卡牌图鉴',
        badge: '2 / 2',
        desc: '获得卡牌、在对战中见到它，或在盲匣里翻开它，就能在图鉴中查看完整牌面。未发现的牌也会保留位置。',
        cta: '我知道了 ▸',
        beforeShow: (cbs) => cbs.openCodexLore(),
      },
    ],
  },
  'amber-workshop': {
    entryHub: 'workshop',
    steps: [
      {
        selector: '[data-ui-action="ow-open-workshop"]',
        title: '✦ 新功能解锁 · 蝰蜳琥珀工坊',
        badge: '新启封',
        desc: '商人格鲁克已常驻大地图，同时为你开启第 1 个圣物槽！点击这里消费晶化琥珀换购强力圣物与势力舱。',
        cta: '进入工坊看看 ▸',
        burst: true,
      },
      {
        selector: '[data-shop-tab="relics"]',
        title: '远古圣物',
        badge: '1 / 3',
        desc: '装备后每场对战自动生效的强力被动增益，随章节推进逐步上架解锁。',
        cta: '下一个 ▸',
        beforeShow: (cbs) => cbs.openWorkshopTab('relics'),
      },
      {
        selector: '[data-shop-tab="pods"]',
        title: '势力舱商店',
        badge: '2 / 3',
        desc: '通关各章精英关（X-5）与最终首领关（X-7）后，可在此买下对应进阶与传说势力舱。',
        cta: '下一个 ▸',
        beforeShow: (cbs) => cbs.openWorkshopTab('pods'),
      },
      {
        selector: '[data-shop-tab="crate"]',
        title: '秘库盲匣',
        badge: '3 / 3',
        desc: '通关 4-3 后可在这里翻开五张牌，任选三张加入牌库。每击败一章的首领，就能抽到该势力的牌。',
        cta: '开始选购 ▸',
        beforeShow: (cbs) => cbs.openWorkshopTab('crate'),
      },
    ],
  },
  'arcade-hall': {
    entryHub: 'arcade',
    steps: [
      {
        selector: '[data-ui-action="ow-open-arcade"]',
        title: '✦ 新功能解锁 · 星冕试炼馆',
        badge: '新启封',
        desc: '独立于主线地图之外的专属悬赏与宗师试炼！点击这里，立刻挑战首场专属悬赏。',
        cta: '进入试炼馆 ▸',
        burst: true,
      },
      {
        selector: '[data-ui-part="ow-arcade-trials"] .ow-arcade-card:first-child',
        title: '专属悬赏 · 启封即玩',
        badge: '1 / 2',
        desc: '这里全是主线之外的复合机制专属战，通关即可赢取丰厚晶化琥珀与三星秘藏单卡。',
        cta: '下一个 ▸',
        beforeShow: (cbs) => cbs.openTrialsHall(),
      },
      {
        selector: '[data-ui-part="ow-arcade-trials"] .ow-arcade-card:nth-child(2)',
        title: '星数解封 · 宗师联军',
        badge: '2 / 2',
        desc: '累计主线总星数将逐步解封更高难度的多首领联军试炼，随时检验你的最强三势编组。',
        cta: '我知道了 ▸',
        beforeShow: (cbs) => cbs.openTrialsHall(),
      },
    ],
  },
  'pod-tuner': {
    entryHub: 'pods',
    steps: [
      {
        selector: '[data-ui-action="ow-open-pods"]',
        title: '✦ 新功能解锁 · 单卡微调台 & 秘库盲匣',
        badge: '新启封',
        desc: '现已开放自由替换势力舱单卡，并同步解锁工坊的秘库盲匣！点击「势力舱库」马上看看怎么定制牌组。',
        cta: '进入微调台 ▸',
        burst: true,
      },
      {
        selector: '[data-pods-tab="tuner"]',
        title: '单卡微调台',
        badge: '1 / 3',
        desc: '选中任意已解锁的势力舱，即可打破默认 12 张配表，自由换入同势力强卡或你收集的秘藏单卡。',
        cta: '怎么微调 ▸',
        beforeShow: (cbs) => cbs.openPodsTab('tuner'),
      },
      {
        selector: '[data-ui-part="ow-tuner-status"]',
        fallbackSelector: '[data-ui-part="ow-tuner-workspace"]',
        title: '左减右加 · 保存即生效',
        badge: '2 / 3',
        desc: '点左侧牌表移除旧卡、点右侧候选池添加新卡；保持 12 张、生物数达标且同名 ≤2 张后点「保存微调」即可带入对战。',
        cta: '看看秘库盲匣 ▸',
        beforeShow: (cbs) => cbs.openPodsTab('tuner'),
      },
      {
        selector: '[data-shop-tab="crate"]',
        title: '同步解锁 · 秘库盲匣',
        badge: '3 / 3',
        desc: `花 ${VAULT_CRATE_PRICE} 晶化琥珀，从已通关势力中翻五选三。满星 3 / 5 / 7 章，每匣保底展示 1 / 2 / 3 张新卡。持有两张即出池，溢出奖励自动分解成晶珀。`,
        cta: '我知道了 ▸',
        beforeShow: (cbs) => cbs.openWorkshopTab('crate'),
      },
    ],
  },
  'relic-slot-2': {
    entryHub: 'workshop',
    steps: [
      {
        selector: '[data-ui-action="ow-open-workshop"]',
        title: '✦ 新功能解锁 · 第 2 圣物槽 & 2× 倍速',
        badge: '新启封',
        desc: '跃迁电容已回收！现已开放第 2 个圣物槽位与对战 2× 量子加速，点击进入工坊装配第二件圣物。',
        cta: '进入工坊看看 ▸',
        burst: true,
      },
      {
        selector: '[data-ui-part="ow-shop-relic-slots"]',
        title: '双圣物叠加 · 2× 战斗加速',
        badge: '1 / 1',
        desc: '现在可同时装备 2 件远古圣物叠加被动效果；进入战斗后，点击右上角倍速按钮即可切换 2× 量子加速。',
        cta: '开始配置 ▸',
        beforeShow: (cbs) => cbs.openWorkshopTab('relics'),
      },
    ],
  },
  'relic-awaken': {
    entryHub: 'workshop',
    steps: [
      {
        selector: '[data-ui-action="ow-open-workshop"]',
        title: '✦ 新功能解锁 · 圣物觉醒铭刻',
        badge: '新启封',
        desc: '断链祭坛已破！现在可以为任意已拥有的远古圣物铭刻觉醒，激活专属金色强化效果。点击进入工坊查看！',
        cta: '进入工坊看看 ▸',
        burst: true,
      },
      {
        selector: '[data-awaken-relic]',
        fallbackSelector: '[data-ui-part="ow-shop-relic-slots"]',
        title: '铭刻觉醒 · 半价永久解锁',
        badge: '1 / 1',
        desc: '点击任意已拥有圣物上的「铭刻觉醒」，消耗原价一半的晶化琥珀即可永久解锁该圣物的金色觉醒强化；已解锁觉醒的圣物可在觉醒槽位间随时免费切换。',
        cta: '我知道了 ▸',
        beforeShow: (cbs) => cbs.openWorkshopTab('relics'),
      },
    ],
  },
  'relic-slot-3': {
    entryHub: 'workshop',
    steps: [
      {
        selector: '[data-ui-action="ow-open-workshop"]',
        title: '✦ 新功能解锁 · 第 3 圣物槽（真王冠共鸣）',
        badge: '新启封',
        desc: '雷米尔圣印盟约已成！全部 3 个远古圣物槽位现已齐开，点击进入工坊配齐你的终极三圣物构筑！',
        cta: '进入工坊看看 ▸',
        burst: true,
      },
      {
        selector: '[data-ui-part="ow-shop-relic-slots"]',
        title: '三圣物完全共鸣',
        badge: '1 / 1',
        desc: '3 个远古圣物槽现已全部解锁，可同时佩戴 3 件圣物全力迎战第 8 章中央熔炉尖塔决战！',
        cta: '开始配置 ▸',
        beforeShow: (cbs) => cbs.openWorkshopTab('relics'),
      },
    ],
  },
  'master-crown': {
    entryHub: 'bag',
    steps: [
      {
        selector: '[data-ui-action="ow-open-bag"]',
        title: '✦ 通关荣耀 · 宗师圣冠启封',
        badge: '新启封',
        desc: '恭喜净化建筑师回响、通关全部八章主线！点击打开行囊，检阅你集齐的七族王冠碎片与最终荣耀。',
        cta: '打开行囊看看 ▸',
        burst: true,
      },
      {
        selector: '[data-ui-part="ow-bag-shards"]',
        title: '原初冠冕 · 圆满集齐',
        badge: '1 / 1',
        desc: '七族本源王冠碎片已全部归位！你还可以前往「星冕试炼馆」挑战宗师联军，或集齐 156★ 解锁全卡自由微调。',
        cta: '凯旋而归 ▸',
        beforeShow: (cbs) => cbs.openBag(),
      },
    ],
  },
};

export function installOverworldUnlockTour(
  root: ParentNode & { getBoundingClientRect?: () => DOMRect },
  signal: AbortSignal,
  callbacks: UnlockTourCallbacks,
): OverworldUnlockTourController {
  const scrimEl = root.querySelector<HTMLElement>('[data-ui-part="ow-unlock-scrim"]');
  const popEl = root.querySelector<HTMLElement>('[data-ui-part="ow-unlock-popover"]');
  const titleEl = root.querySelector<HTMLElement>('[data-ui-part="ow-ut-title"]');
  const badgeEl = root.querySelector<HTMLElement>('[data-ui-part="ow-ut-badge"]');
  const descEl = root.querySelector<HTMLElement>('[data-ui-part="ow-ut-desc"]');
  const nextBtnEl = root.querySelector<HTMLButtonElement>('[data-ui-part="ow-ut-next"]');
  const arrowEl = popEl?.querySelector<HTMLElement>('.ow-ut-arrow') ?? null;

  let activeSystem: SystemUnlockId | null = null;
  let stepIndex = -1;
  let highlightedEl: HTMLElement | null = null;
  let highlightedHostEl: HTMLElement | null = null;

  const getBoundsContainerRect = (): DOMRect => {
    const parent = popEl?.offsetParent as HTMLElement | null;
    if (parent && parent.getBoundingClientRect().width > 0) {
      return parent.getBoundingClientRect();
    }
    if (scrimEl && scrimEl.getBoundingClientRect().width > 0) {
      return scrimEl.getBoundingClientRect();
    }
    return new DOMRect(0, 0, window.innerWidth, window.innerHeight);
  };

  const clearHighlight = () => {
    if (highlightedEl) {
      highlightedEl.classList.remove('is-unlock-spotlight', 'is-unlock-burst');
      highlightedEl = null;
    }
    if (highlightedHostEl) {
      highlightedHostEl.classList.remove('has-unlock-spotlight');
      highlightedHostEl = null;
    }
  };

  const dismiss = () => {
    clearHighlight();
    activeSystem = null;
    stepIndex = -1;
    if (scrimEl) scrimEl.hidden = true;
    if (popEl) popEl.hidden = true;
  };

  const positionPopover = (targetEl: HTMLElement) => {
    if (!popEl) return;
    const screenRect = getBoundsContainerRect();
    const targetRect = targetEl.getBoundingClientRect();
    if (screenRect.width === 0 || targetRect.width === 0) return;

    const popW = popEl.getBoundingClientRect().width || 316;
    const popH = popEl.getBoundingClientRect().height || 140;
    const centerX = targetRect.left + targetRect.width / 2 - screenRect.left;
    const clampedLeft = Math.max(12, Math.min(screenRect.width - popW - 12, centerX - popW / 2));

    const preferBelow = targetRect.bottom + popH + 22 <= screenRect.height;
    const topPx = preferBelow
      ? targetRect.bottom - screenRect.top + 14
      : Math.max(12, targetRect.top - screenRect.top - popH - 14);

    popEl.classList.toggle('is-above', !preferBelow);
    popEl.style.left = `${Math.round(clampedLeft)}px`;
    popEl.style.top = `${Math.round(topPx)}px`;

    if (arrowEl) {
      const arrowLeft = Math.max(22, Math.min(popW - 22, centerX - clampedLeft));
      arrowEl.style.left = `${Math.round(arrowLeft)}px`;
    }
  };

  const renderStep = () => {
    if (!activeSystem || !scrimEl || !popEl || !titleEl || !badgeEl || !descEl || !nextBtnEl) {
      dismiss();
      return;
    }
    const script = UNLOCK_TOUR_SCRIPTS[activeSystem];
    if (!script || stepIndex < 0 || stepIndex >= script.steps.length) {
      dismiss();
      return;
    }
    const step = script.steps[stepIndex]!;
    clearHighlight();
    step.beforeShow?.(callbacks);

    const applyHighlightAndPosition = () => {
      const targetEl =
        root.querySelector<HTMLElement>(step.selector) ??
        (step.fallbackSelector ? root.querySelector<HTMLElement>(step.fallbackSelector) : null);
      if (!targetEl) {
        dismiss();
        return;
      }
      targetEl.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });

      highlightedEl = targetEl;
      highlightedHostEl = targetEl.closest<HTMLElement>('.ow-topbar, .ow-meta-overlay, .codex-frame');
      highlightedHostEl?.classList.add('has-unlock-spotlight');
      targetEl.classList.add('is-unlock-spotlight');
      if (step.burst) {
        targetEl.classList.remove('is-unlock-burst');
        void targetEl.offsetWidth;
        targetEl.classList.add('is-unlock-burst');
      }

      titleEl.textContent = step.title;
      badgeEl.textContent = step.badge;
      descEl.textContent = step.desc;
      nextBtnEl.textContent = step.cta;

      // Put scrim above overworld map (z=54) or above open modal / codex frame (z=66) cleanly
      const insideModalOrCodex = Boolean(targetEl.closest('.ow-meta-overlay, .codex-frame'));
      scrimEl.classList.toggle('is-modal-layer', insideModalOrCodex);
      popEl.classList.toggle('is-modal-layer', insideModalOrCodex);

      scrimEl.hidden = false;
      popEl.hidden = false;
      positionPopover(targetEl);
      requestAnimationFrame(() => {
        if (highlightedEl === targetEl && !popEl.hidden) positionPopover(targetEl);
      });
    };

    applyHighlightAndPosition();
  };

  const advance = () => {
    if (!activeSystem) return;
    const script = UNLOCK_TOUR_SCRIPTS[activeSystem];
    if (!script) {
      dismiss();
      return;
    }
    stepIndex += 1;
    if (stepIndex >= script.steps.length) {
      dismiss();
      return;
    }
    renderStep();
  };

  popEl?.addEventListener(
    'click',
    (event) => {
      const t = event.target as Element | null;
      const act = t?.closest('[data-ui-action]')?.getAttribute('data-ui-action');
      if (act === 'ow-ut-next') {
        event.stopPropagation();
        advance();
      } else if (act === 'ow-ut-skip') {
        event.stopPropagation();
        dismiss();
      }
    },
    { signal },
  );

  signal.addEventListener('abort', dismiss, { once: true });

  return {
    triggerForSystem(systemId) {
      if (!systemId || !UNLOCK_TOUR_SCRIPTS[systemId]) return false;
      activeSystem = systemId;
      stepIndex = 0;
      renderStep();
      return true;
    },
    onHubOpened(hub) {
      if (!activeSystem || stepIndex !== 0) return;
      const script = UNLOCK_TOUR_SCRIPTS[activeSystem];
      if (script && script.entryHub === hub) {
        stepIndex = 1;
        renderStep();
      }
    },
    dismiss,
    isActive: () => activeSystem !== null,
  };
}
