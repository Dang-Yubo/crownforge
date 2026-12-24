import type { SystemUnlockId } from '../shared/campaign-contracts.ts';

/**
 * Decoupled Overworld Feature Unlock Animation & Spotlight Tour Module.
 *
 * Triggered exclusively when returning to the Overworld after a FIRST clear that
 * unlocks a major top-bar hub (`amber-workshop` at 2-3, `arcade-hall` at 3-3):
 * 1. Plays a golden break-lock spotlight animation on the newly unlocked top-bar button
 *    with a crisp callout inviting the player to enter;
 * 2. Upon opening that hub, guides the player through each key section with brief
 *    1-sentence spotlight callouts (never walls of text, always skippable).
 */

export interface UnlockTourCallbacks {
  readonly openWorkshopTab: (tab: 'relics' | 'pods' | 'crate') => void;
  readonly openTrialsHall: () => void;
}

interface TourStep {
  readonly selector: string;
  readonly title: string;
  readonly badge: string;
  readonly desc: string;
  readonly cta: string;
  readonly burst?: boolean;
  readonly beforeShow?: (cbs: UnlockTourCallbacks) => void;
}

export interface OverworldUnlockTourController {
  /** Trigger unlock spotlight tour if `systemId` has a registered guided intro. */
  triggerForSystem(systemId: SystemUnlockId | null | undefined): boolean;
  /** Advance automatically if the player directly clicked the highlighted top-bar button. */
  onHubOpened(hub: 'amber-workshop' | 'arcade-hall'): void;
  /** Immediately close any active tour overlay. */
  dismiss(): void;
  readonly isActive: () => boolean;
}

const TOUR_SCRIPTS: Partial<Record<SystemUnlockId, readonly TourStep[]>> = {
  'amber-workshop': [
    {
      selector: '[data-ui-action="ow-open-workshop"]',
      title: '✦ 新功能解锁 · 蝰蜳琥珀工坊',
      badge: '新启封',
      desc: '商人格鲁克已常驻大地图！点击这里，消耗通关攒下的晶化琥珀换购强力远古圣物与高阶势力舱。',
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
      desc: '第 4 章开启单卡微调台后，可在此抽取随机稀有单卡自由微调你的卡组。',
      cta: '开始选购 ▸',
      beforeShow: (cbs) => cbs.openWorkshopTab('crate'),
    },
  ],
  'arcade-hall': [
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
};

export function installOverworldUnlockTour(
  screen: HTMLElement,
  signal: AbortSignal,
  callbacks: UnlockTourCallbacks,
): OverworldUnlockTourController {
  const scrimEl = screen.querySelector<HTMLElement>('[data-ui-part="ow-unlock-scrim"]');
  const popEl = screen.querySelector<HTMLElement>('[data-ui-part="ow-unlock-popover"]');
  const titleEl = screen.querySelector<HTMLElement>('[data-ui-part="ow-ut-title"]');
  const badgeEl = screen.querySelector<HTMLElement>('[data-ui-part="ow-ut-badge"]');
  const descEl = screen.querySelector<HTMLElement>('[data-ui-part="ow-ut-desc"]');
  const nextBtnEl = screen.querySelector<HTMLButtonElement>('[data-ui-part="ow-ut-next"]');
  const arrowEl = popEl?.querySelector<HTMLElement>('.ow-ut-arrow') ?? null;

  let activeSystem: SystemUnlockId | null = null;
  let stepIndex = -1;
  let highlightedEl: HTMLElement | null = null;
  let highlightedHostEl: HTMLElement | null = null;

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
    const screenRect = screen.getBoundingClientRect();
    const targetRect = targetEl.getBoundingClientRect();
    if (screenRect.width === 0 || targetRect.width === 0) return;

    const popW = popEl.getBoundingClientRect().width || 310;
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
    const steps = TOUR_SCRIPTS[activeSystem];
    if (!steps || stepIndex < 0 || stepIndex >= steps.length) {
      dismiss();
      return;
    }
    const step = steps[stepIndex]!;
    clearHighlight();
    step.beforeShow?.(callbacks);

    const applyHighlightAndPosition = () => {
      const targetEl = screen.querySelector<HTMLElement>(step.selector);
      if (!targetEl) {
        dismiss();
        return;
      }
      highlightedEl = targetEl;
      highlightedHostEl = targetEl.closest<HTMLElement>('.ow-topbar, .ow-meta-overlay');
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

      // Put scrim above overworld map (z=54) or above open modal (z=66) cleanly
      const insideModal = Boolean(targetEl.closest('.ow-meta-overlay'));
      scrimEl.classList.toggle('is-modal-layer', insideModal);
      popEl.classList.toggle('is-modal-layer', insideModal);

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
    const steps = TOUR_SCRIPTS[activeSystem];
    if (!steps) {
      dismiss();
      return;
    }
    stepIndex += 1;
    if (stepIndex >= steps.length) {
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
      if (!systemId || !TOUR_SCRIPTS[systemId]) return false;
      activeSystem = systemId;
      stepIndex = 0;
      renderStep();
      return true;
    },
    onHubOpened(hub) {
      if (activeSystem === hub && stepIndex === 0) {
        stepIndex = 1;
        renderStep();
      }
    },
    dismiss,
    isActive: () => activeSystem !== null,
  };
}
