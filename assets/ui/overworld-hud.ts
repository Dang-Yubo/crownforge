import type { UiInstance } from '@forgeax/engine/ui';
import {
  OVERWORLD_PORT_CHANNEL,
  type CampaignChapterId,
  type CampaignSaveState,
  type DialogueLine,
  type HousePod,
  type OverworldNodeState,
  type OverworldStagePinStatus,
  type OverworldToEngineMsg,
  type OverworldToUiMsg,
  type StageConfig,
  type StageKind,
  type SystemUnlockId,
} from '../shared/campaign-contracts.ts';
import { KEYFORGE_HOUSES, type HouseId } from '../shared/keyforge-cards.ts';
import { HOUSE_NAMES_ZH } from '../game/battle-engine.ts';
import {
  ALL_CAMPAIGN_STAGES,
  buildPlayerArchonDeckForStage,
  buyPod,
  buyRelic,
  buyVaultCrate,
  CAMPAIGN_PODS,
  CAMPAIGN_RELICS,
  CHAPTER_META,
  getMaxRelicSlots,
  getNextStageId,
  getPodById,
  getRelicById,
  getStageById,
  getStagesByChapter,
  isStageUnlocked,
  loadCampaignSave,
  recordStageClear,
  saveCustomPodCards,
  setActiveLoadoutPods,
  setAwakenedRelic,
  STAGE_DIALOGUES,
  toggleEquipRelic,
  VAULT_CRATE_PRICE,
  type StageClearResult,
} from '../game/campaign/index.ts';
import { saveOrUpdateDeck } from '../game/deck-storage.ts';
import {
  getCardByNumber,
  LOGOS_TIME_BUNDLE,
  PLAYABLE_HOUSE_POOL,
  SANCTUM_HORSEMEN_BUNDLE,
  validateHousePod,
  type ArchonDeck,
} from '../game/decks.ts';
import type { BattleUiController, CampaignBattleResult } from './battle-ui.ts';
import type { DecklistModalController } from './decklist-modal.ts';

const HOUSE_ICON: Record<HouseId, string> = Object.fromEntries(
  KEYFORGE_HOUSES.map((h) => [h.id, h.icon]),
) as Record<HouseId, string>;

const CHAPTER_SHORT_NAMES: Readonly<Record<CampaignChapterId, string>> = {
  1: '1 狂兽蛮荒',
  2: '2 蛮族熔谷',
  3: '3 暗影雾港',
  4: '4 逻机高塔',
  5: '5 火星穹顶',
  6: '6 冥府断崖',
  7: '7 圣堂浮岛',
  8: '8 中央尖塔',
};

const STAGE_KIND_LABEL: Readonly<Record<StageKind, string>> = {
  tutorial: '教学',
  standard: '标准',
  environment: '地貌',
  unlock: '奇遇',
  minigame: '破框玩法',
  elite: '精英',
  puzzle: '残局秘锁',
  boss: '首领 Boss',
};

const SYSTEM_UNLOCK_LABEL: Readonly<Record<SystemUnlockId, string>> = {
  'codex-lore': '《熔炉秘典》世界观与金印',
  'amber-workshop': '蝰蜳琥珀工坊 + 圣物槽 1',
  'arcade-hall': '秘境试炼馆（小游戏/残局速玩）',
  'pod-tuner': '单卡微调台 + 60珀秘库盲匣',
  'relic-slot-2': '圣物槽 2 + 2× 量子加速',
  'relic-awaken': '圣物觉醒铭刻',
  'relic-slot-3': '真王冠共鸣 · 圣物槽 3',
  'master-crown': '宗师圣冠外观',
};

const TIER_LABEL: Readonly<Record<HousePod['tier'], string>> = {
  starter: '初始',
  core: '核心',
  advanced: '进阶',
  legendary: '传说',
};

function isOverworldToUiMsg(val: unknown): val is OverworldToUiMsg {
  if (typeof val !== 'object' || val === null) return false;
  const rec = val as Record<string, unknown>;
  return rec.channel === OVERWORLD_PORT_CHANNEL && typeof rec.kind === 'string';
}

export interface OverworldHudController {
  open(): void;
  refresh(): void;
  syncProgress(): void;
  dispose(): void;
}

export function installOverworldHud(
  root: ShadowRoot,
  ui: Pick<UiInstance, 'signal' | 'resourceUrl'>,
  port: MessagePort | null | undefined,
  battleUi: BattleUiController,
  decklistModal: DecklistModalController,
  callbacks: {
    showMenu(): void;
    showOverworld(): void;
    openCodexLore(): void;
    refreshDecks(): void;
  },
): OverworldHudController {
  const doc = root.ownerDocument;
  const screen = root.querySelector<HTMLElement>('[data-screen="overworld"]');
  if (!screen) throw new Error('CrownForge overworld screen markup is missing');

  const part = <T extends HTMLElement>(name: string): T => {
    const el = root.querySelector<T>(`[data-ui-part="${name}"]`);
    if (!el) throw new Error(`Missing overworld UI part: ${name}`);
    return el;
  };

  // Top bar
  const amberValEl = part<HTMLElement>('ow-amber-val');
  const progressTextEl = part<HTMLElement>('ow-progress-text');
  const starsTextEl = part<HTMLElement>('ow-stars-text');
  const workshopBtn = part<HTMLButtonElement>('ow-workshop-btn');
  const workshopLockEl = part<HTMLElement>('ow-workshop-lock');
  const arcadeBtn = part<HTMLButtonElement>('ow-arcade-btn');
  const arcadeLockEl = part<HTMLElement>('ow-arcade-lock');

  // Hover tooltip
  const tooltipEl = part<HTMLElement>('ow-hover-tooltip');
  const tipIdEl = part<HTMLElement>('ow-tip-id');
  const tipStatusEl = part<HTMLElement>('ow-tip-status');
  const tipNameEl = part<HTMLElement>('ow-tip-name');
  const tipKindEl = part<HTMLElement>('ow-tip-kind');
  const tipDiffEl = part<HTMLElement>('ow-tip-diff');

  // Right stage briefing drawer
  const drawerEl = part<HTMLElement>('ow-stage-drawer');
  const drawerIdEl = part<HTMLElement>('ow-drawer-id');
  const drawerKindEl = part<HTMLElement>('ow-drawer-kind');
  const drawerDiffEl = part<HTMLElement>('ow-drawer-diff');
  const drawerTitleEl = part<HTMLElement>('ow-drawer-title');
  const drawerSubEl = part<HTMLElement>('ow-drawer-sub');
  const enemyPortraitEl = part<HTMLImageElement>('ow-enemy-portrait');
  const enemyNameEl = part<HTMLElement>('ow-enemy-name');
  const enemyTitleEl = part<HTMLElement>('ow-enemy-title');
  const enemyHousesEl = part<HTMLElement>('ow-enemy-houses');
  const drawerRuleEl = part<HTMLElement>('ow-drawer-rule');
  const drawerSummaryEl = part<HTMLElement>('ow-drawer-summary');
  const drawerRecordEl = part<HTMLElement>('ow-drawer-record');
  const drawerRewardsEl = part<HTMLElement>('ow-drawer-rewards');
  const drawerLoadoutEl = part<HTMLElement>('ow-drawer-loadout');
  const drawerSlotsEl = part<HTMLElement>('ow-drawer-slots');
  const drawerPodPoolEl = part<HTMLElement>('ow-drawer-pod-pool');
  const drawerRelicsLblEl = part<HTMLElement>('ow-drawer-relics-lbl');
  const drawerRelicsEl = part<HTMLElement>('ow-drawer-relics');
  const drawerLockedHintEl = part<HTMLElement>('ow-drawer-locked-hint');
  const launchBtn = part<HTMLButtonElement>('ow-launch-btn');
  const launchLabelEl = part<HTMLElement>('ow-launch-label');

  // Bottom dock
  const stripChapterNameEl = part<HTMLElement>('ow-strip-chapter-name');
  const stageStripEl = part<HTMLElement>('ow-stage-strip');
  const chapterRibbonEl = part<HTMLElement>('ow-chapter-ribbon');
  const toastEl = part<HTMLElement>('ow-toast');

  // Visual Novel Dialogue overlay
  const dlgModalEl = part<HTMLElement>('ow-dialogue-modal');
  const dlgRewardsEl = part<HTMLElement>('ow-dialogue-rewards');
  const dlgLeftSlot = part<HTMLElement>('ow-dlg-left');
  const dlgLeftImg = part<HTMLImageElement>('ow-dlg-left-img');
  const dlgLeftName = part<HTMLElement>('ow-dlg-left-name');
  const dlgRightSlot = part<HTMLElement>('ow-dlg-right');
  const dlgRightImg = part<HTMLImageElement>('ow-dlg-right-img');
  const dlgRightName = part<HTMLElement>('ow-dlg-right-name');
  const dlgBoxEl = part<HTMLElement>('ow-dlg-box');
  const dlgSpeakerEl = part<HTMLElement>('ow-dlg-speaker');
  const dlgRoleEl = part<HTMLElement>('ow-dlg-role');
  const dlgProgressEl = part<HTMLElement>('ow-dlg-progress');
  const dlgTextEl = part<HTMLElement>('ow-dlg-text');
  const dlgNextBtn = part<HTMLButtonElement>('ow-dlg-next-btn');

  // Modal 1: Pods Library & Tuner
  const podsModalEl = part<HTMLElement>('ow-pods-modal');
  const podsTabBtns = [...podsModalEl.querySelectorAll<HTMLButtonElement>('[data-pods-tab]')];
  const tunerTabBtn = part<HTMLButtonElement>('ow-tuner-tab-btn');
  const podsAssemblyView = part<HTMLElement>('ow-pods-assembly-view');
  const podsTunerView = part<HTMLElement>('ow-pods-tuner-view');
  const modalLoadoutSlotsEl = part<HTMLElement>('ow-modal-loadout-slots');
  const podsHouseFilterEl = part<HTMLElement>('ow-pods-house-filter');
  const podsGridEl = part<HTMLElement>('ow-pods-grid');
  const tunerLockedEl = part<HTMLElement>('ow-tuner-locked');
  const tunerWorkspaceEl = part<HTMLElement>('ow-tuner-workspace');
  const tunerPodStripEl = part<HTMLElement>('ow-tuner-pod-strip');
  const tunerStatusEl = part<HTMLElement>('ow-tuner-status');
  const tunerCurrentEl = part<HTMLElement>('ow-tuner-current');
  const tunerCandidatesEl = part<HTMLElement>('ow-tuner-candidates');
  const tunerSaveBtn = part<HTMLButtonElement>('ow-tuner-save-btn');

  // Modal 2: Ekwidon Workshop
  const workshopModalEl = part<HTMLElement>('ow-workshop-modal');
  const shopTabBtns = [...workshopModalEl.querySelectorAll<HTMLButtonElement>('[data-shop-tab]')];
  const shopSubtitleEl = part<HTMLElement>('ow-shop-subtitle');
  const shopRelicsView = part<HTMLElement>('ow-shop-relics-view');
  const shopPodsView = part<HTMLElement>('ow-shop-pods-view');
  const shopCrateView = part<HTMLElement>('ow-shop-crate-view');
  const shopRelicSlotsEl = part<HTMLElement>('ow-shop-relic-slots');
  const shopRelicsGridEl = part<HTMLElement>('ow-shop-relics-grid');
  const shopPodsGridEl = part<HTMLElement>('ow-shop-pods-grid');
  const crateDescEl = part<HTMLElement>('ow-crate-desc');
  const buyCrateBtn = part<HTMLButtonElement>('ow-buy-crate-btn');
  const crateRevealEl = part<HTMLElement>('ow-crate-reveal');

  // Modal 3: Arcade Hall
  const arcadeModalEl = part<HTMLElement>('ow-arcade-modal');
  const arcadeMinigamesEl = part<HTMLElement>('ow-arcade-minigames');
  const arcadePuzzlesEl = part<HTMLElement>('ow-arcade-puzzles');

  const resolveAsset = (rel: string): string => {
    const r = ui.resourceUrl(rel);
    return r.ok ? r.value : rel;
  };
  const cardArtUrl = (num: string): string => resolveAsset(`images/cards/${num}.webp`);
  const houseIconUrl = (h: HouseId): string => resolveAsset(HOUSE_ICON[h]);

  const setModalOpen = (el: HTMLElement, open: boolean) => {
    el.hidden = !open;
    el.inert = !open;
    if (open) el.removeAttribute('aria-hidden');
    else el.setAttribute('aria-hidden', 'true');
  };

  let activeChapter: CampaignChapterId = 1;
  let selectedStageId: string | null = null;
  let podsModalTab: 'assembly' | 'tuner' = 'assembly';
  let podsHouseFilter: 'all' | HouseId = 'all';
  let shopModalTab: 'relics' | 'pods' | 'crate' = 'relics';
  let tunerPodId: string = 'pod-logos-scout';
  let tunerDraftCards: string[] = [];
  let lastCrateCards: string[] = [];
  let toastTimer: ReturnType<typeof setTimeout> | null = null;

  let activeDialogue: {
    lines: readonly DialogueLine[];
    index: number;
    lastLeftCard?: string;
    lastLeftName?: string;
    lastRightCard?: string;
    lastRightName?: string;
    onComplete: () => void;
  } | null = null;

  const postToEngine = (msg: OverworldToEngineMsg): void => {
    port?.postMessage(msg);
  };

  const showToast = (msg: string) => {
    if (toastTimer !== null) clearTimeout(toastTimer);
    toastEl.textContent = msg;
    toastEl.hidden = false;
    toastTimer = setTimeout(() => {
      toastEl.hidden = true;
      toastTimer = null;
    }, 2800);
  };

  const getPinState = (save: CampaignSaveState, stage: StageConfig): { state: OverworldNodeState; stars: number } => {
    const rec = save.clearedStages[stage.id];
    if (rec) {
      return { state: rec.stars === 3 ? 'mastered' : 'cleared', stars: rec.stars };
    }
    if (isStageUnlocked(save, stage, ALL_CAMPAIGN_STAGES)) {
      return { state: 'available', stars: 0 };
    }
    return { state: 'locked', stars: 0 };
  };

  const computeProgressSummary = (save: CampaignSaveState) => {
    const pins: OverworldStagePinStatus[] = [];
    const unlockedSet = new Set<CampaignChapterId>([1]);
    let clearedCount = 0;
    let totalStars = 0;
    let frontierStageId = '1-1';
    let foundFrontier = false;

    for (const s of ALL_CAMPAIGN_STAGES) {
      const info = getPinState(save, s);
      pins.push({ stageId: s.id, state: info.state, stars: info.stars });
      if (info.state !== 'locked') unlockedSet.add(s.chapter);
      if (info.state === 'cleared' || info.state === 'mastered') {
        clearedCount += 1;
        totalStars += info.stars;
      } else if (info.state === 'available' && !foundFrontier) {
        frontierStageId = s.id;
        foundFrontier = true;
      }
    }
    if (!foundFrontier) frontierStageId = '8-3';

    let chaptersCleared = 0;
    for (let ch = 1 as CampaignChapterId; ch <= 8; ch = (ch + 1) as CampaignChapterId) {
      const bossId = ch === 8 ? '8-3' : `${ch}-7`;
      if (save.clearedStages[bossId]) chaptersCleared += 1;
    }

    return {
      pins,
      unlockedChapters: [...unlockedSet].sort((a, b) => a - b),
      currentStageId: frontierStageId,
      clearedCount,
      totalStars,
      chaptersCleared,
    };
  };

  const syncProgressToEngine = () => {
    const save = loadCampaignSave();
    const prog = computeProgressSummary(save);
    postToEngine({
      channel: OVERWORLD_PORT_CHANNEL,
      kind: 'sync-progress',
      pins: prog.pins,
      unlockedChapters: prog.unlockedChapters,
      currentStageId: prog.currentStageId,
    });
  };

  const renderTopBar = (save: CampaignSaveState) => {
    const prog = computeProgressSummary(save);
    amberValEl.textContent = String(save.crystalAmber);
    progressTextEl.textContent = `${prog.clearedCount}/${ALL_CAMPAIGN_STAGES.length} 关 · ${prog.chaptersCleared}/8 章`;
    starsTextEl.textContent = `★ ${prog.totalStars}/${ALL_CAMPAIGN_STAGES.length * 3}`;

    const hasWorkshop = save.unlockedSystems.includes('amber-workshop');
    workshopBtn.classList.toggle('is-locked', !hasWorkshop);
    workshopLockEl.hidden = hasWorkshop;

    const hasArcade = save.unlockedSystems.includes('arcade-hall');
    arcadeBtn.classList.toggle('is-locked', !hasArcade);
    arcadeLockEl.hidden = hasArcade;
  };

  const renderBottomRibbon = (save: CampaignSaveState) => {
    const chMeta = CHAPTER_META.find((c) => c.id === activeChapter) ?? CHAPTER_META[0]!;
    stripChapterNameEl.textContent = chMeta.name;

    // 1. Compact stage strip for activeChapter
    const chStages = getStagesByChapter(activeChapter);
    const stageNodes: HTMLElement[] = [];
    for (const st of chStages) {
      const info = getPinState(save, st);
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className =
        `ow-stage-pill state-${info.state}` +
        (selectedStageId === st.id ? ' is-selected' : '');
      btn.setAttribute('data-stage-id', st.id);

      const idSpan = doc.createElement('span');
      idSpan.textContent = st.id;
      const nameSpan = doc.createElement('span');
      const shortName = st.name.split(' · ')[0] ?? st.name;
      nameSpan.textContent = st.kind === 'boss' ? `👑${shortName}` : shortName;
      btn.append(idSpan, nameSpan);

      if (info.stars > 0) {
        const starSpan = doc.createElement('span');
        starSpan.className = 'ow-stage-stars';
        starSpan.textContent = '★'.repeat(info.stars);
        btn.append(starSpan);
      } else if (info.state === 'locked') {
        const lockSpan = doc.createElement('span');
        lockSpan.textContent = '🔒';
        btn.append(lockSpan);
      }
      stageNodes.push(btn);
    }
    stageStripEl.replaceChildren(...stageNodes);

    // 2. 8 Chapter pills
    const chNodes: HTMLElement[] = [];
    for (const meta of CHAPTER_META) {
      const stages = getStagesByChapter(meta.id);
      const cleared = stages.filter((s) => Boolean(save.clearedStages[s.id])).length;
      const unlocked = meta.id === 1 || stages.some((s) => getPinState(save, s).state !== 'locked');

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className =
        'ow-ch-pill' +
        (activeChapter === meta.id ? ' active' : '') +
        (!unlocked ? ' is-locked' : '');
      btn.setAttribute('data-chapter', String(meta.id));

      const ico = doc.createElement('img');
      ico.src = meta.houseId === 'spire' ? resolveAsset('images/crown-3.svg') : houseIconUrl(meta.houseId);
      ico.alt = '';
      ico.setAttribute('aria-hidden', 'true');

      const lbl = doc.createElement('span');
      lbl.textContent = CHAPTER_SHORT_NAMES[meta.id];

      const prog = doc.createElement('span');
      prog.className = 'ow-ch-prog';
      prog.textContent = unlocked ? `${cleared}/${stages.length}` : '🔒';

      btn.append(ico, lbl, prog);
      chNodes.push(btn);
    }
    chapterRibbonEl.replaceChildren(...chNodes);
  };

  const renderDifficultyStars = (diff: number): string => {
    const filled = Math.max(1, Math.min(5, Math.ceil(diff / 2)));
    return `${'★'.repeat(filled)}${'☆'.repeat(5 - filled)} 难度 ${diff}/10`;
  };

  const toggleQuickPodInLoadout = (podId: string) => {
    const save = loadCampaignSave();
    if (!save.unlockedPodIds.includes(podId)) return;
    const pod = getPodById(podId);
    const current = [...save.activeLoadoutPodIds];
    const existingIdx = current.indexOf(podId);
    if (existingIdx >= 0) {
      if (current.length <= 1) {
        showToast('至少需要保留 1 个势力舱！');
        return;
      }
      current.splice(existingIdx, 1);
    } else {
      // Replace any pod of the same house, or append up to 3 pods
      const sameHouseIdx = current.findIndex((id) => {
        try { return getPodById(id).houseId === pod.houseId; } catch { return false; }
      });
      if (sameHouseIdx >= 0) {
        current[sameHouseIdx] = podId;
      } else if (current.length < 3) {
        current.push(podId);
      } else {
        current[2] = podId;
      }
    }
    const res = setActiveLoadoutPods(current);
    if (!res.ok && res.reason) showToast(res.reason);
    renderAllOverworld();
  };

  const syncCurrentLoadoutToMyDecks = () => {
    const save = loadCampaignSave();
    const dummyStage = getStageById('2-1');
    const built = buildPlayerArchonDeckForStage(save, dummyStage);
    if (built.houses.length < 3 || built.cards.length !== 36) {
      showToast('需集齐 3 个不同势力的势力舱（36 张）方可同步至「我的卡组」！（通关 2-1 解锁第 3 势力）');
      return;
    }
    const deckToSave: ArchonDeck = {
      id: `campaign-loadout-${built.houses.join('-')}`,
      name: `剧情三势 · ${built.name}`,
      subtitle: `来自剧情模式势力舱编组 · ${built.subtitle}`,
      houses: built.houses,
      cards: [...built.cards],
      source: 'custom',
      favorite: true,
    };
    saveOrUpdateDeck(deckToSave);
    callbacks.refreshDecks();
    showToast(`★ 已将「${deckToSave.name}」同步收藏至我的卡组！`);
  };

  const renderDrawer = (save: CampaignSaveState) => {
    if (!selectedStageId) {
      drawerEl.hidden = true;
      return;
    }
    const stage = getStageById(selectedStageId);
    const info = getPinState(save, stage);
    const unlocked = info.state !== 'locked';

    drawerIdEl.textContent = stage.id;
    drawerKindEl.textContent = STAGE_KIND_LABEL[stage.kind];
    drawerDiffEl.textContent = renderDifficultyStars(stage.difficulty);
    drawerTitleEl.textContent = stage.name;
    drawerSubEl.textContent = stage.subtitle;
    enemyPortraitEl.src = cardArtUrl(stage.enemyPortraitCard);
    enemyPortraitEl.alt = stage.enemyName;
    enemyNameEl.textContent = stage.enemyName;
    enemyTitleEl.textContent = stage.enemyTitle;

    const enemyHouseNodes = stage.enemyHouses.map((h) => {
      const chip = doc.createElement('span');
      chip.className = 'ow-house-mini';
      const img = doc.createElement('img');
      img.src = houseIconUrl(h);
      img.alt = HOUSE_NAMES_ZH[h];
      const txt = doc.createElement('span');
      txt.textContent = HOUSE_NAMES_ZH[h];
      chip.append(img, txt);
      return chip;
    });
    enemyHousesEl.replaceChildren(...enemyHouseNodes);

    drawerRuleEl.textContent = stage.ruleFocusTag;
    drawerSummaryEl.textContent = stage.summary;

    const rec = save.clearedStages[stage.id];
    if (rec) {
      drawerRecordEl.hidden = false;
      drawerRecordEl.textContent = `✓ 已通关（${'★'.repeat(rec.stars)}${'☆'.repeat(3 - rec.stars)} · 最快 ${rec.bestTurns} 回合 · 累计通关 ${rec.clears} 次）`;
    } else {
      drawerRecordEl.hidden = true;
    }

    // Rewards chips
    const rewardChips: HTMLElement[] = [];
    const amberChip = doc.createElement('span');
    amberChip.className = 'ow-reward-chip';
    amberChip.textContent = rec
      ? `重玩奖励 +${stage.repeatRewardAmber} 晶化琥珀`
      : `首通奖励 +${stage.firstRewardAmber} 晶化琥珀`;
    rewardChips.push(amberChip);

    if (stage.unlockPodId) {
      try {
        const pod = getPodById(stage.unlockPodId);
        const podChip = doc.createElement('span');
        podChip.className = 'ow-reward-chip is-unlock';
        podChip.textContent = `解锁势力舱：${pod.name}`;
        rewardChips.push(podChip);
      } catch {
        // ignore
      }
    }
    if (stage.unlockSystem) {
      const sysChip = doc.createElement('span');
      sysChip.className = 'ow-reward-chip is-unlock';
      sysChip.textContent = `解锁系统：${SYSTEM_UNLOCK_LABEL[stage.unlockSystem]}`;
      rewardChips.push(sysChip);
    }
    drawerRewardsEl.replaceChildren(...rewardChips);

    // Inline PvZ 3-Pod Quick Picker for pod-assembly stages
    const showLoadout = stage.playerDeckMode === 'pod-assembly';
    drawerLoadoutEl.hidden = !showLoadout;
    if (showLoadout) {
      const slotNodes: HTMLElement[] = [];
      for (let i = 0; i < 3; i += 1) {
        const pid = save.activeLoadoutPodIds[i];
        const slot = doc.createElement('div');
        if (pid) {
          try {
            const pod = getPodById(pid);
            slot.className = 'ow-slot-pill';
            const img = doc.createElement('img');
            img.src = houseIconUrl(pod.houseId);
            img.alt = HOUSE_NAMES_ZH[pod.houseId];
            const lbl = doc.createElement('span');
            lbl.textContent = pod.name.replace(/^[^·]+·\s*/, '');
            slot.append(img, lbl);
          } catch {
            slot.className = 'ow-slot-pill is-empty';
            slot.textContent = `槽位 ${i + 1}`;
          }
        } else {
          slot.className = 'ow-slot-pill is-empty';
          slot.textContent = `空槽位 ${i + 1}`;
        }
        slotNodes.push(slot);
      }
      drawerSlotsEl.replaceChildren(...slotNodes);

      const unlockedPods = CAMPAIGN_PODS.filter((p) => save.unlockedPodIds.includes(p.id));
      const poolBtns = unlockedPods.map((pod) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'ow-quick-pod-btn' + (save.activeLoadoutPodIds.includes(pod.id) ? ' active' : '');
        b.setAttribute('data-pod-id', pod.id);
        const img = doc.createElement('img');
        img.src = houseIconUrl(pod.houseId);
        img.alt = '';
        const txt = doc.createElement('span');
        txt.textContent = pod.name;
        b.append(img, txt);
        return b;
      });
      drawerPodPoolEl.replaceChildren(...poolBtns);

      const maxSlots = getMaxRelicSlots(save);
      drawerRelicsLblEl.textContent = maxSlots > 0
        ? `已装备圣物（${save.equippedRelicIds.length} / ${maxSlots} 槽）`
        : '远古圣物（通关 2-3 开启蝰蜳工坊解锁）';
      if (save.equippedRelicIds.length === 0) {
        const none = doc.createElement('span');
        none.className = 'ow-relic-chip';
        none.textContent = maxSlots > 0 ? '暂未装备（可在蝰蜳工坊配置）' : '未解锁';
        drawerRelicsEl.replaceChildren(none);
      } else {
        const relicChips = save.equippedRelicIds.map((rid) => {
          const r = getRelicById(rid);
          const awakened = save.awakenedRelicId === rid;
          const c = doc.createElement('span');
          c.className = 'ow-relic-chip' + (awakened ? ' is-awakened' : '');
          c.textContent = `${r.iconGlyph} ${r.name}${awakened ? ' ✦觉醒' : ''}`;
          return c;
        });
        drawerRelicsEl.replaceChildren(...relicChips);
      }
    }

    if (!unlocked && stage.prereqStageId) {
      drawerLockedHintEl.hidden = false;
      drawerLockedHintEl.textContent = `🔒 需先通关前置关卡「${stage.prereqStageId}」方可踏入此试炼。`;
    } else {
      drawerLockedHintEl.hidden = true;
    }

    launchBtn.disabled = !unlocked;
    launchLabelEl.textContent = !unlocked ? '试炼尚未解锁' : rec ? '再次挑战试炼' : '踏入试炼';
    drawerEl.hidden = false;
  };

  /* ==================== Visual Novel Dialogue Theater ==================== */
  const renderDialogueLine = () => {
    if (!activeDialogue) {
      setModalOpen(dlgModalEl, false);
      return;
    }
    const line = activeDialogue.lines[activeDialogue.index];
    if (!line) {
      const done = activeDialogue.onComplete;
      activeDialogue = null;
      setModalOpen(dlgModalEl, false);
      done();
      return;
    }

    const resolveLinePortrait = (l: DialogueLine): string => {
      if (l.portraitCard) return cardArtUrl(l.portraitCard);
      if (l.house && l.house !== 'neutral') return houseIconUrl(l.house);
      return resolveAsset('images/crown-3.svg');
    };

    if (line.side === 'left') {
      activeDialogue.lastLeftCard = resolveLinePortrait(line);
      activeDialogue.lastLeftName = line.speaker;
    } else if (line.side === 'right') {
      activeDialogue.lastRightCard = resolveLinePortrait(line);
      activeDialogue.lastRightName = line.speaker;
    }

    if (activeDialogue.lastLeftCard) {
      dlgLeftSlot.hidden = false;
      dlgLeftImg.src = activeDialogue.lastLeftCard;
      dlgLeftName.textContent = activeDialogue.lastLeftName ?? '';
      dlgLeftSlot.classList.toggle('is-speaking', line.side === 'left');
    } else {
      dlgLeftSlot.hidden = true;
    }

    if (activeDialogue.lastRightCard) {
      dlgRightSlot.hidden = false;
      dlgRightImg.src = activeDialogue.lastRightCard;
      dlgRightName.textContent = activeDialogue.lastRightName ?? '';
      dlgRightSlot.classList.toggle('is-speaking', line.side === 'right');
    } else {
      dlgRightSlot.hidden = true;
    }

    dlgBoxEl.setAttribute('data-house', line.house ?? 'neutral');
    dlgSpeakerEl.textContent = line.speaker;
    if (line.role) {
      dlgRoleEl.hidden = false;
      dlgRoleEl.textContent = line.role;
    } else {
      dlgRoleEl.hidden = true;
    }
    dlgProgressEl.textContent = `${activeDialogue.index + 1} / ${activeDialogue.lines.length}`;
    dlgTextEl.textContent = line.text;
    dlgNextBtn.textContent =
      activeDialogue.index + 1 >= activeDialogue.lines.length ? '开始 / 完成 →' : '继续 →';
    setModalOpen(dlgModalEl, true);
  };

  const openDialogueTheater = (
    lines: readonly DialogueLine[],
    onComplete: () => void,
    rewardResult?: StageClearResult,
  ) => {
    if (rewardResult) {
      const chips: HTMLElement[] = [];
      const addChip = (text: string, isUnlock = false) => {
        const s = doc.createElement('span');
        s.className = 'ow-reward-chip' + (isUnlock ? ' is-unlock' : '');
        s.textContent = text;
        chips.push(s);
      };
      addChip(`🏆 凯旋评价 ${'★'.repeat(rewardResult.stars)}${'☆'.repeat(3 - rewardResult.stars)}`);
      addChip(`💎 +${rewardResult.earnedAmber} 晶化琥珀${rewardResult.isFirstClear ? '（首通！）' : ''}`);
      if (rewardResult.newlyUnlockedPodId) {
        try {
          addChip(`🎁 解锁势力舱：${getPodById(rewardResult.newlyUnlockedPodId).name}`, true);
        } catch {
          // ignore
        }
      }
      if (rewardResult.newlyUnlockedSystem) {
        addChip(`✨ 解锁新系统：${SYSTEM_UNLOCK_LABEL[rewardResult.newlyUnlockedSystem]}`, true);
      }
      dlgRewardsEl.replaceChildren(...chips);
      dlgRewardsEl.hidden = false;
    } else {
      dlgRewardsEl.hidden = true;
    }

    if (lines.length === 0) {
      onComplete();
      return;
    }

    activeDialogue = {
      lines,
      index: 0,
      onComplete,
    };
    renderDialogueLine();
  };

  /* ==================== Launch Stage Flow ==================== */
  const startStageBattle = (stage: StageConfig, skipPreDialogue = false) => {
    const runBattle = () => {
      const save = loadCampaignSave();
      const playerDeck = buildPlayerArchonDeckForStage(save, stage);
      tooltipEl.hidden = true;
      drawerEl.hidden = true;
      setModalOpen(podsModalEl, false);
      setModalOpen(workshopModalEl, false);
      setModalOpen(arcadeModalEl, false);

      battleUi.startCampaignStage(stage, playerDeck, (result: CampaignBattleResult) => {
        callbacks.showOverworld();
        if (result.won) {
          const clearRes = recordStageClear(stage, result.turns, result.playerCrowns, result.aiCrowns);
          const nextId = getNextStageId(stage.id);
          if (nextId) {
            const nextStage = getStageById(nextId);
            activeChapter = nextStage.chapter;
            selectedStageId = nextStage.id;
          } else {
            selectedStageId = stage.id;
          }
          syncProgressToEngine();
          renderAllOverworld();

          const postLines = STAGE_DIALOGUES[stage.id]?.postVictory ?? [];
          if (postLines.length > 0) {
            openDialogueTheater(postLines, () => {
              if (nextId) postToEngine({ channel: OVERWORLD_PORT_CHANNEL, kind: 'focus-stage', stageId: nextId });
              renderAllOverworld();
            }, clearRes);
          } else {
            showToast(`🏆 试炼大捷！获得 +${clearRes.earnedAmber} 晶化琥珀 (${'★'.repeat(clearRes.stars)})`);
            if (nextId) postToEngine({ channel: OVERWORLD_PORT_CHANNEL, kind: 'focus-stage', stageId: nextId });
          }
        } else {
          syncProgressToEngine();
          renderAllOverworld();
        }
      });
    };

    const preLines = skipPreDialogue ? [] : (STAGE_DIALOGUES[stage.id]?.preBattle ?? []);
    if (preLines.length > 0) {
      openDialogueTheater(preLines, runBattle);
    } else {
      runBattle();
    }
  };

  /* ==================== Modal 1: Pods Library & Pod Tuner ==================== */
  const loadTunerDraftForPod = (save: CampaignSaveState, podId: string) => {
    tunerPodId = podId;
    const pod = getPodById(podId);
    const custom = save.customPodCards[podId];
    tunerDraftCards = custom && custom.length === 12 ? [...custom] : [...pod.cards];
  };

  const renderPodsModal = () => {
    const save = loadCampaignSave();
    const hasTuner = save.unlockedSystems.includes('pod-tuner');
    tunerTabBtn.textContent = hasTuner ? '单卡微调台' : '🔒 单卡微调台 (4-3)';

    for (const btn of podsTabBtns) {
      btn.classList.toggle('active', btn.getAttribute('data-pods-tab') === podsModalTab);
    }
    podsAssemblyView.hidden = podsModalTab !== 'assembly';
    podsTunerView.hidden = podsModalTab !== 'tuner';

    if (podsModalTab === 'assembly') {
      // Loadout 3 slots bar
      const slotChips: HTMLElement[] = [];
      for (let i = 0; i < 3; i += 1) {
        const pid = save.activeLoadoutPodIds[i];
        const chip = doc.createElement('span');
        chip.className = 'ow-assembly-chip';
        if (pid) {
          const pod = getPodById(pid);
          const img = doc.createElement('img');
          img.src = houseIconUrl(pod.houseId);
          img.alt = '';
          const txt = doc.createElement('span');
          txt.textContent = `${i + 1}. ${pod.name}`;
          chip.append(img, txt);
        } else {
          chip.textContent = `${i + 1}. 未配置`;
        }
        slotChips.push(chip);
      }
      modalLoadoutSlotsEl.replaceChildren(...slotChips);

      // House filter buttons
      const fBtns: HTMLElement[] = [];
      const mkFilter = (key: 'all' | HouseId, label: string) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'filter-pill' + (podsHouseFilter === key ? ' active' : '');
        b.setAttribute('data-pods-house', key);
        b.textContent = label;
        return b;
      };
      fBtns.push(mkFilter('all', '全部势力 (23)'));
      for (const h of KEYFORGE_HOUSES) fBtns.push(mkFilter(h.id, h.name));
      podsHouseFilterEl.replaceChildren(...fBtns);

      // Pod cards
      const list = podsHouseFilter === 'all'
        ? CAMPAIGN_PODS
        : CAMPAIGN_PODS.filter((p) => p.houseId === podsHouseFilter);
      const cards = list.map((pod) => {
        const unlocked = save.unlockedPodIds.includes(pod.id);
        const equipped = save.activeLoadoutPodIds.includes(pod.id);
        const hasCustom = Boolean(save.customPodCards[pod.id]);

        const el = doc.createElement('div');
        el.className = 'ow-pod-card' + (equipped ? ' is-equipped' : '') + (!unlocked ? ' is-locked' : '');

        const top = doc.createElement('div');
        top.className = 'ow-card-top';
        const titleRow = doc.createElement('div');
        titleRow.className = 'ow-card-title-row';
        const ico = doc.createElement('img');
        ico.className = 'ow-card-house-ico';
        ico.src = houseIconUrl(pod.houseId);
        ico.alt = HOUSE_NAMES_ZH[pod.houseId];
        const nm = doc.createElement('strong');
        nm.className = 'ow-card-name';
        nm.textContent = `${pod.name}${hasCustom ? ' (已微调)' : ''}`;
        titleRow.append(ico, nm);

        const tier = doc.createElement('span');
        tier.className = `ow-tier-tag tier-${pod.tier}`;
        tier.textContent = TIER_LABEL[pod.tier];
        top.append(titleRow, tier);

        const desc = doc.createElement('p');
        desc.className = 'ow-card-desc';
        desc.textContent = pod.subtitle;

        const acts = doc.createElement('div');
        acts.className = 'ow-card-actions';

        const viewBtn = doc.createElement('button');
        viewBtn.type = 'button';
        viewBtn.className = 'mini-ctrl-btn';
        viewBtn.textContent = '查看12卡';
        viewBtn.setAttribute('data-inspect-pod', pod.id);
        acts.append(viewBtn);

        if (unlocked) {
          const eqBtn = doc.createElement('button');
          eqBtn.type = 'button';
          eqBtn.className = equipped ? 'ow-btn ow-btn-gold' : 'ow-btn';
          eqBtn.textContent = equipped ? '✓ 已编组（卸下）' : '加入三势编组';
          eqBtn.setAttribute('data-pod-id', pod.id);
          acts.append(eqBtn);
        } else {
          const lockLbl = doc.createElement('span');
          lockLbl.className = 'ow-tier-tag';
          lockLbl.textContent = pod.unlockSource === 'shop'
            ? `蝰蜳工坊 ${pod.shopPrice} 晶珀`
            : `通关 ${pod.unlockStageId ?? '主线'} 解锁`;
          acts.append(lockLbl);
        }

        el.append(top, desc, acts);
        return el;
      });
      podsGridEl.replaceChildren(...cards);
    } else {
      // Pod Tuner view
      tunerLockedEl.hidden = hasTuner;
      tunerWorkspaceEl.hidden = !hasTuner;
      if (!hasTuner) return;

      const unlockedPods = CAMPAIGN_PODS.filter((p) => save.unlockedPodIds.includes(p.id));
      if (!unlockedPods.some((p) => p.id === tunerPodId) && unlockedPods[0]) {
        loadTunerDraftForPod(save, unlockedPods[0].id);
      } else if (tunerDraftCards.length === 0) {
        loadTunerDraftForPod(save, tunerPodId);
      }

      const pod = getPodById(tunerPodId);
      const podBtns = unlockedPods.map((p) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'filter-pill' + (p.id === tunerPodId ? ' active' : '');
        b.setAttribute('data-tuner-pod', p.id);
        b.textContent = p.name;
        return b;
      });
      tunerPodStripEl.replaceChildren(...podBtns);

      const check = validateHousePod(pod.houseId, tunerDraftCards);
      tunerStatusEl.textContent = check.ok
        ? `✓ 合规（12/12 · 生物 ${check.creatureCount} 张 · 同名≤3 · 捆绑完整），可保存！`
        : `⚠ ${check.errors.join(' ｜ ')}（当前 ${tunerDraftCards.length}/12 张，生物 ${check.creatureCount} 张）`;
      tunerSaveBtn.disabled = !check.ok;

      // Left col: current 12 cards
      const curRows = tunerDraftCards.map((num, idx) => {
        const card = getCardByNumber(num);
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'ow-tuner-row';
        btn.setAttribute('data-tuner-remove', String(idx));
        const left = doc.createElement('span');
        left.textContent = `#${card.number} ${card.name}（${card.type}${card.power !== null ? ` · 力${card.power}` : ''} · 珀${card.amber}）`;
        const right = doc.createElement('strong');
        right.textContent = '移除 −';
        btn.append(left, right);
        return btn;
      });
      tunerCurrentEl.replaceChildren(...curRows);

      // Right col: same-house candidates (bonus cards first + playable pool)
      const bonusSet = new Set(save.ownedBonusCards);
      const counts: Record<string, number> = {};
      for (const n of tunerDraftCards) counts[n] = (counts[n] ?? 0) + 1;
      const pool = [...PLAYABLE_HOUSE_POOL[pod.houseId]].sort((a, b) => {
        const aBonus = bonusSet.has(a) ? 0 : 1;
        const bBonus = bonusSet.has(b) ? 0 : 1;
        if (aBonus !== bBonus) return aBonus - bBonus;
        return a.localeCompare(b);
      });
      const candRows = pool.map((num) => {
        const card = getCardByNumber(num);
        const isBonus = bonusSet.has(num);
        const isTime = pod.houseId === 'logos' && (LOGOS_TIME_BUNDLE as readonly string[]).includes(num);
        const isHorsemen = pod.houseId === 'sanctum' && (SANCTUM_HORSEMEN_BUNDLE as readonly string[]).includes(num);
        const maxCopy = isTime || isHorsemen ? 1 : 3;
        const needSlots = isTime ? 2 : isHorsemen ? 4 : 1;
        const curCnt = counts[num] ?? 0;

        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'ow-tuner-row' + (isBonus ? ' is-bonus' : '');
        btn.disabled = curCnt >= maxCopy || tunerDraftCards.length + needSlots > 12;
        btn.setAttribute('data-tuner-add', num);
        const left = doc.createElement('span');
        left.textContent = `${isBonus ? '✦盲匣 ' : ''}#${card.number} ${card.name}（${card.type} · 珀${card.amber}）`;
        const right = doc.createElement('strong');
        right.textContent = `${curCnt}/${maxCopy} +`;
        btn.append(left, right);
        return btn;
      });
      tunerCandidatesEl.replaceChildren(...candRows);
    }
  };

  /* ==================== Modal 2: Ekwidon Gluk Amber Workshop ==================== */
  const renderWorkshopModal = () => {
    const save = loadCampaignSave();
    shopSubtitleEl.textContent = `「等价交换，童叟无欺！」· 当前持有 💎 ${save.crystalAmber} 晶化琥珀`;
    for (const btn of shopTabBtns) {
      btn.classList.toggle('active', btn.getAttribute('data-shop-tab') === shopModalTab);
    }
    shopRelicsView.hidden = shopModalTab !== 'relics';
    shopPodsView.hidden = shopModalTab !== 'pods';
    shopCrateView.hidden = shopModalTab !== 'crate';

    if (shopModalTab === 'relics') {
      const maxSlots = getMaxRelicSlots(save);
      const hasAwaken = save.unlockedSystems.includes('relic-awaken');
      const awakenedName = save.awakenedRelicId ? getRelicById(save.awakenedRelicId).name : '未铭刻';
      shopRelicSlotsEl.textContent =
        `圣物槽位：${save.equippedRelicIds.length} / ${maxSlots}（2-3/5-3/7-3 各启 1 槽）  ｜  圣物觉醒：${hasAwaken ? awakenedName : '通关 6-3 解锁'}`;

      const nodes = CAMPAIGN_RELICS.map((r) => {
        const owned = save.ownedRelicIds.includes(r.id);
        const equipped = save.equippedRelicIds.includes(r.id);
        const awakened = save.awakenedRelicId === r.id;

        const card = doc.createElement('div');
        card.className = 'ow-relic-card' + (equipped ? ' is-equipped' : '');

        const top = doc.createElement('div');
        top.className = 'ow-card-top';
        const tRow = doc.createElement('div');
        tRow.className = 'ow-card-title-row';
        const glyph = doc.createElement('span');
        glyph.className = 'ow-relic-glyph';
        glyph.textContent = r.iconGlyph;
        const nm = doc.createElement('strong');
        nm.className = 'ow-card-name';
        nm.textContent = `${r.name}${awakened ? ' ✦觉醒' : ''}`;
        tRow.append(glyph, nm);

        const chTag = doc.createElement('span');
        chTag.className = 'ow-tier-tag';
        chTag.textContent = `第${r.unlockChapter}章 · ${r.subtitle}`;
        top.append(tRow, chTag);

        const desc = doc.createElement('p');
        desc.className = 'ow-card-desc';
        desc.textContent = r.description;

        const awDesc = doc.createElement('p');
        awDesc.className = 'ow-card-awaken-desc';
        awDesc.textContent = `✦ 觉醒强化：${r.awakenedDescription}`;

        const acts = doc.createElement('div');
        acts.className = 'ow-card-actions';

        if (!owned) {
          const buyBtn = doc.createElement('button');
          buyBtn.type = 'button';
          buyBtn.className = 'ow-btn ow-btn-gold';
          buyBtn.disabled = save.crystalAmber < r.price;
          buyBtn.setAttribute('data-buy-relic', r.id);
          buyBtn.textContent = `购买 (${r.price} 晶珀)`;
          acts.append(buyBtn);
        } else {
          const eqBtn = doc.createElement('button');
          eqBtn.type = 'button';
          eqBtn.className = equipped ? 'ow-btn ow-btn-gold' : 'ow-btn';
          eqBtn.setAttribute('data-equip-relic', r.id);
          eqBtn.textContent = equipped ? '✓ 已装备（卸下）' : '装备圣物';
          acts.append(eqBtn);

          if (hasAwaken) {
            const awBtn = doc.createElement('button');
            awBtn.type = 'button';
            awBtn.className = awakened ? 'mini-ctrl-btn is-fast' : 'mini-ctrl-btn';
            awBtn.setAttribute('data-awaken-relic', r.id);
            awBtn.textContent = awakened ? '✦ 已觉醒' : '铭刻觉醒';
            acts.append(awBtn);
          }
        }

        card.append(top, desc, awDesc, acts);
        return card;
      });
      shopRelicsGridEl.replaceChildren(...nodes);
    } else if (shopModalTab === 'pods') {
      const shopPods = CAMPAIGN_PODS.filter((p) => p.shopPrice && p.shopPrice > 0);
      const nodes = shopPods.map((pod) => {
        const owned = save.unlockedPodIds.includes(pod.id);
        const card = doc.createElement('div');
        card.className = 'ow-pod-card' + (owned ? ' is-equipped' : '');

        const top = doc.createElement('div');
        top.className = 'ow-card-top';
        const tRow = doc.createElement('div');
        tRow.className = 'ow-card-title-row';
        const ico = doc.createElement('img');
        ico.className = 'ow-card-house-ico';
        ico.src = houseIconUrl(pod.houseId);
        ico.alt = HOUSE_NAMES_ZH[pod.houseId];
        const nm = doc.createElement('strong');
        nm.className = 'ow-card-name';
        nm.textContent = pod.name;
        tRow.append(ico, nm);

        const tier = doc.createElement('span');
        tier.className = `ow-tier-tag tier-${pod.tier}`;
        tier.textContent = TIER_LABEL[pod.tier];
        top.append(tRow, tier);

        const desc = doc.createElement('p');
        desc.className = 'ow-card-desc';
        desc.textContent = pod.subtitle;

        const acts = doc.createElement('div');
        acts.className = 'ow-card-actions';

        const inspectBtn = doc.createElement('button');
        inspectBtn.type = 'button';
        inspectBtn.className = 'mini-ctrl-btn';
        inspectBtn.textContent = '查看12卡';
        inspectBtn.setAttribute('data-inspect-pod', pod.id);
        acts.append(inspectBtn);

        if (owned) {
          const ownedTag = doc.createElement('span');
          ownedTag.className = 'ow-tier-tag';
          ownedTag.textContent = '✓ 已入库';
          acts.append(ownedTag);
        } else {
          const buyBtn = doc.createElement('button');
          buyBtn.type = 'button';
          buyBtn.className = 'ow-btn ow-btn-gold';
          buyBtn.disabled = save.crystalAmber < (pod.shopPrice ?? 999);
          buyBtn.setAttribute('data-buy-pod', pod.id);
          buyBtn.textContent = `购买 (${pod.shopPrice} 晶珀)`;
          acts.append(buyBtn);
        }

        card.append(top, desc, acts);
        return card;
      });
      shopPodsGridEl.replaceChildren(...nodes);
    } else {
      const hasCrate = save.unlockedSystems.includes('pod-tuner');
      crateDescEl.textContent = hasCrate
        ? `每次消耗 ${VAULT_CRATE_PRICE} 晶化琥珀随机开出 3 张已解锁势力单卡，自动加入「单卡微调台」候选池！（已累计收集盲匣卡 ${save.ownedBonusCards.length} 张）`
        : '🔒 通关 4-3「灵骸废品堆」后解锁秘库盲匣与单卡微调台！';
      buyCrateBtn.disabled = !hasCrate || save.crystalAmber < VAULT_CRATE_PRICE;

      if (lastCrateCards.length === 0) {
        const empty = doc.createElement('p');
        empty.className = 'ow-card-desc';
        empty.textContent = hasCrate
          ? '点击上方「开启秘库盲匣」，在此展示开出的 3 张稀有随机单卡！'
          : '先通关 4-3 解锁后即可在此抽取盲匣单卡。';
        crateRevealEl.replaceChildren(empty);
      } else {
        const cards = lastCrateCards.map((num) => {
          const card = getCardByNumber(num);
          const box = doc.createElement('div');
          box.className = 'ow-crate-card';
          const img = doc.createElement('img');
          img.src = cardArtUrl(card.number);
          img.alt = card.name;
          const nm = doc.createElement('strong');
          nm.textContent = card.name;
          const meta = doc.createElement('span');
          meta.textContent = `${card.house} · ${card.type} · ${card.rarity}`;
          box.append(img, nm, meta);
          return box;
        });
        crateRevealEl.replaceChildren(...cards);
      }
    }
  };

  /* ==================== Modal 3: Arcade Hall ==================== */
  const renderArcadeModal = () => {
    const save = loadCampaignSave();
    const minigames = ALL_CAMPAIGN_STAGES.filter(
      (s) => s.matchConfig.minigameId && s.matchConfig.minigameId !== 'puzzle-lethal',
    );
    const puzzles = ALL_CAMPAIGN_STAGES.filter((s) => s.kind === 'puzzle');

    const buildCards = (stages: readonly StageConfig[]) =>
      stages.map((st) => {
        const info = getPinState(save, st);
        const unlocked = info.state !== 'locked';
        const card = doc.createElement('div');
        card.className = 'ow-arcade-card' + (!unlocked ? ' is-locked' : '');

        const top = doc.createElement('div');
        top.className = 'ow-card-top';
        const nm = doc.createElement('strong');
        nm.className = 'ow-card-name';
        nm.textContent = `${st.id} ${st.name}`;
        const tag = doc.createElement('span');
        tag.className = 'ow-tier-tag';
        tag.textContent = info.stars > 0 ? `${'★'.repeat(info.stars)} 已通关` : unlocked ? '已解锁' : '未解锁';
        top.append(nm, tag);

        const desc = doc.createElement('p');
        desc.className = 'ow-card-desc';
        desc.textContent = `${st.ruleFocusTag} · ${st.subtitle}`;

        const acts = doc.createElement('div');
        acts.className = 'ow-card-actions';
        const rew = doc.createElement('span');
        rew.className = 'ow-tier-tag';
        rew.textContent = `+${st.repeatRewardAmber} 晶珀`;
        const playBtn = doc.createElement('button');
        playBtn.type = 'button';
        playBtn.className = 'ow-btn ow-btn-gold';
        playBtn.disabled = !unlocked;
        playBtn.setAttribute('data-arcade-stage', st.id);
        playBtn.textContent = unlocked ? '立即试炼' : `需先通 ${st.prereqStageId ?? '前置'}`;
        acts.append(rew, playBtn);

        card.append(top, desc, acts);
        return card;
      });

    arcadeMinigamesEl.replaceChildren(...buildCards(minigames));
    arcadePuzzlesEl.replaceChildren(...buildCards(puzzles));
  };

  const renderAllOverworld = () => {
    const save = loadCampaignSave();
    renderTopBar(save);
    renderBottomRibbon(save);
    renderDrawer(save);
    if (!podsModalEl.hidden) renderPodsModal();
    if (!workshopModalEl.hidden) renderWorkshopModal();
    if (!arcadeModalEl.hidden) renderArcadeModal();
  };

  /* ==================== Engine Port Listener ==================== */
  if (port) {
    const onPortMsg = (event: MessageEvent) => {
      const msg = event.data;
      if (!isOverworldToUiMsg(msg)) return;
      if (msg.kind === 'state') {
        if (msg.activeChapter !== activeChapter) {
          activeChapter = msg.activeChapter;
          renderBottomRibbon(loadCampaignSave());
        }
      } else if (msg.kind === 'node-hovered') {
        if (!msg.stageId) {
          tooltipEl.hidden = true;
          return;
        }
        try {
          const st = getStageById(msg.stageId);
          const info = getPinState(loadCampaignSave(), st);
          tipIdEl.textContent = st.id;
          tipNameEl.textContent = st.name;
          tipKindEl.textContent = STAGE_KIND_LABEL[st.kind];
          tipDiffEl.textContent = renderDifficultyStars(st.difficulty);
          tipStatusEl.textContent =
            info.state === 'mastered'
              ? '三星精通 ★★★'
              : info.state === 'cleared'
              ? `已通关 ${'★'.repeat(info.stars)}`
              : info.state === 'available'
              ? '可挑战'
              : '未解锁';

          const rect = screen.getBoundingClientRect();
          const x = Math.max(110, Math.min(Math.max(220, rect.width - 110), msg.screenX));
          const y = Math.max(92, Math.min(Math.max(160, rect.height - 130), msg.screenY));
          tooltipEl.style.left = `${Math.round(x)}px`;
          tooltipEl.style.top = `${Math.round(y)}px`;
          tooltipEl.hidden = false;
        } catch {
          tooltipEl.hidden = true;
        }
      } else if (msg.kind === 'node-selected') {
        try {
          const st = getStageById(msg.stageId);
          activeChapter = st.chapter;
          selectedStageId = st.id;
          tooltipEl.hidden = true;
          renderAllOverworld();
        } catch {
          // ignore unknown pin
        }
      }
    };
    port.addEventListener('message', onPortMsg, { signal: ui.signal });
    port.start?.();
  }

  /* ==================== Click Delegation ==================== */
  screen.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    // Close modals when clicking backdrop
    if (target === podsModalEl || target === workshopModalEl || target === arcadeModalEl) {
      setModalOpen(podsModalEl, false);
      setModalOpen(workshopModalEl, false);
      setModalOpen(arcadeModalEl, false);
      return;
    }

    // Visual Novel Dialogue box click advances line
    const action = target.closest('[data-ui-action]')?.getAttribute('data-ui-action');
    if (action === 'ow-dlg-skip' && activeDialogue) {
      const done = activeDialogue.onComplete;
      activeDialogue = null;
      setModalOpen(dlgModalEl, false);
      done();
      return;
    }
    if (action === 'ow-dlg-next' && activeDialogue) {
      activeDialogue.index += 1;
      renderDialogueLine();
      return;
    }
    if (activeDialogue && target.closest('.ow-dialogue-box')) {
      activeDialogue.index += 1;
      renderDialogueLine();
      return;
    }

    if (action === 'ow-back-menu') {
      tooltipEl.hidden = true;
      drawerEl.hidden = true;
      callbacks.showMenu();
      return;
    }
    if (action === 'ow-reset-camera') {
      postToEngine({ channel: OVERWORLD_PORT_CHANNEL, kind: 'reset-camera' });
      return;
    }
    if (action === 'ow-open-pods') {
      podsModalTab = 'assembly';
      setModalOpen(podsModalEl, true);
      renderPodsModal();
      return;
    }
    if (action === 'ow-open-workshop') {
      const save = loadCampaignSave();
      if (!save.unlockedSystems.includes('amber-workshop')) {
        showToast('🔒 通关 2-3「蝰蜳商队」解锁蝰蜳琥珀工坊与第 1 圣物槽！');
        return;
      }
      shopModalTab = 'relics';
      setModalOpen(workshopModalEl, true);
      renderWorkshopModal();
      return;
    }
    if (action === 'ow-open-arcade') {
      const save = loadCampaignSave();
      if (!save.unlockedSystems.includes('arcade-hall')) {
        showToast('🔒 通关 3-3「深渊潮汐石碑」解锁秘境试炼馆！');
        return;
      }
      setModalOpen(arcadeModalEl, true);
      renderArcadeModal();
      return;
    }
    if (action === 'ow-open-lore') {
      tooltipEl.hidden = true;
      callbacks.openCodexLore();
      return;
    }
    if (action === 'ow-modal-close') {
      setModalOpen(podsModalEl, false);
      setModalOpen(workshopModalEl, false);
      setModalOpen(arcadeModalEl, false);
      renderAllOverworld();
      return;
    }
    if (action === 'ow-drawer-close') {
      selectedStageId = null;
      drawerEl.hidden = true;
      renderBottomRibbon(loadCampaignSave());
      return;
    }
    if (action === 'ow-sync-deck') {
      syncCurrentLoadoutToMyDecks();
      return;
    }
    if (action === 'ow-launch-stage' && selectedStageId) {
      const stage = getStageById(selectedStageId);
      if (getPinState(loadCampaignSave(), stage).state === 'locked') {
        showToast(`🔒 需先通关前置关卡 ${stage.prereqStageId ?? ''}`);
        return;
      }
      startStageBattle(stage, false);
      return;
    }
    if (action === 'ow-buy-crate') {
      const res = buyVaultCrate();
      if (!res.ok) {
        showToast(res.reason ?? '无法开启秘库盲匣');
        return;
      }
      lastCrateCards = [...res.cards];
      showToast(`✨ 开启秘库盲匣，获得 3 张新单卡已收入微调台！`);
      renderAllOverworld();
      return;
    }
    if (action === 'ow-tuner-reset') {
      const pod = getPodById(tunerPodId);
      tunerDraftCards = [...pod.cards];
      renderPodsModal();
      return;
    }
    if (action === 'ow-tuner-save') {
      const res = saveCustomPodCards(tunerPodId, tunerDraftCards);
      if (!res.ok) {
        showToast(res.errors[0] ?? '保存失败');
        return;
      }
      showToast(`✓ 已保存「${getPodById(tunerPodId).name}」单卡微调配置！`);
      renderAllOverworld();
      return;
    }

    // Chapter pill click
    const chBtn = target.closest<HTMLButtonElement>('[data-chapter]');
    if (chBtn) {
      const ch = Number(chBtn.getAttribute('data-chapter')) as CampaignChapterId;
      activeChapter = ch;
      postToEngine({ channel: OVERWORLD_PORT_CHANNEL, kind: 'focus-chapter', chapter: ch });
      renderBottomRibbon(loadCampaignSave());
      return;
    }

    // Compact stage strip click
    const stBtn = target.closest<HTMLButtonElement>('[data-stage-id]');
    if (stBtn) {
      const stageId = stBtn.getAttribute('data-stage-id')!;
      const st = getStageById(stageId);
      activeChapter = st.chapter;
      selectedStageId = stageId;
      postToEngine({ channel: OVERWORLD_PORT_CHANNEL, kind: 'focus-stage', stageId });
      renderAllOverworld();
      return;
    }

    // Pod equip / quick toggle
    const podBtn = target.closest<HTMLButtonElement>('[data-pod-id]');
    if (podBtn) {
      toggleQuickPodInLoadout(podBtn.getAttribute('data-pod-id')!);
      return;
    }

    // Inspect pod 12 cards
    const inspectPodBtn = target.closest<HTMLButtonElement>('[data-inspect-pod]');
    if (inspectPodBtn) {
      const pod = getPodById(inspectPodBtn.getAttribute('data-inspect-pod')!);
      const save = loadCampaignSave();
      const cards = save.customPodCards[pod.id] ?? pod.cards;
      const tempDeck: ArchonDeck = {
        id: `inspect-${pod.id}`,
        name: pod.name,
        subtitle: pod.subtitle,
        houses: [pod.houseId] as unknown as ArchonDeck['houses'],
        cards: [...cards],
        source: 'preset',
      };
      decklistModal.open(tempDeck, '势力舱 12 卡清单');
      return;
    }

    // Pods modal tab / house filter
    const podsTabBtn = target.closest<HTMLButtonElement>('[data-pods-tab]');
    if (podsTabBtn) {
      podsModalTab = (podsTabBtn.getAttribute('data-pods-tab') as 'assembly' | 'tuner') ?? 'assembly';
      if (podsModalTab === 'tuner') {
        const save = loadCampaignSave();
        const firstPod = save.unlockedPodIds[0] ?? 'pod-logos-scout';
        loadTunerDraftForPod(save, firstPod);
      }
      renderPodsModal();
      return;
    }
    const podsHouseBtn = target.closest<HTMLButtonElement>('[data-pods-house]');
    if (podsHouseBtn) {
      podsHouseFilter = (podsHouseBtn.getAttribute('data-pods-house') as 'all' | HouseId) ?? 'all';
      renderPodsModal();
      return;
    }

    // Pod tuner controls
    const tunerPodBtn = target.closest<HTMLButtonElement>('[data-tuner-pod]');
    if (tunerPodBtn) {
      loadTunerDraftForPod(loadCampaignSave(), tunerPodBtn.getAttribute('data-tuner-pod')!);
      renderPodsModal();
      return;
    }
    const tunerRemBtn = target.closest<HTMLButtonElement>('[data-tuner-remove]');
    if (tunerRemBtn) {
      const idx = Number(tunerRemBtn.getAttribute('data-tuner-remove'));
      const num = tunerDraftCards[idx];
      if (num) {
        const pod = getPodById(tunerPodId);
        const isTime = pod.houseId === 'logos' && (LOGOS_TIME_BUNDLE as readonly string[]).includes(num);
        const isHorsemen = pod.houseId === 'sanctum' && (SANCTUM_HORSEMEN_BUNDLE as readonly string[]).includes(num);
        const group: readonly string[] = isTime ? LOGOS_TIME_BUNDLE : isHorsemen ? SANCTUM_HORSEMEN_BUNDLE : [num];
        for (const g of group) {
          const i = tunerDraftCards.indexOf(g);
          if (i >= 0) tunerDraftCards.splice(i, 1);
        }
        tunerDraftCards.sort();
        renderPodsModal();
      }
      return;
    }
    const tunerAddBtn = target.closest<HTMLButtonElement>('[data-tuner-add]');
    if (tunerAddBtn) {
      const num = tunerAddBtn.getAttribute('data-tuner-add')!;
      const pod = getPodById(tunerPodId);
      const isTime = pod.houseId === 'logos' && (LOGOS_TIME_BUNDLE as readonly string[]).includes(num);
      const isHorsemen = pod.houseId === 'sanctum' && (SANCTUM_HORSEMEN_BUNDLE as readonly string[]).includes(num);
      const group: readonly string[] = isTime ? LOGOS_TIME_BUNDLE : isHorsemen ? SANCTUM_HORSEMEN_BUNDLE : [num];
      if (tunerDraftCards.length + group.length <= 12) {
        tunerDraftCards.push(...group);
        tunerDraftCards.sort();
        renderPodsModal();
      }
      return;
    }

    // Workshop tabs & purchases
    const shopTabBtn = target.closest<HTMLButtonElement>('[data-shop-tab]');
    if (shopTabBtn) {
      shopModalTab = (shopTabBtn.getAttribute('data-shop-tab') as 'relics' | 'pods' | 'crate') ?? 'relics';
      renderWorkshopModal();
      return;
    }
    const buyRelicBtn = target.closest<HTMLButtonElement>('[data-buy-relic]');
    if (buyRelicBtn) {
      const res = buyRelic(buyRelicBtn.getAttribute('data-buy-relic')!);
      showToast(res.ok ? `✦ 已购入圣物「${res.relic?.name}」！` : (res.reason ?? '购买失败'));
      renderAllOverworld();
      return;
    }
    const equipRelicBtn = target.closest<HTMLButtonElement>('[data-equip-relic]');
    if (equipRelicBtn) {
      const res = toggleEquipRelic(equipRelicBtn.getAttribute('data-equip-relic')!);
      if (!res.ok && res.reason) showToast(res.reason);
      renderAllOverworld();
      return;
    }
    const awakenRelicBtn = target.closest<HTMLButtonElement>('[data-awaken-relic]');
    if (awakenRelicBtn) {
      const rid = awakenRelicBtn.getAttribute('data-awaken-relic')!;
      const cur = loadCampaignSave().awakenedRelicId;
      const res = setAwakenedRelic(cur === rid ? null : rid);
      if (!res.ok && res.reason) showToast(res.reason);
      else showToast(cur === rid ? '已解除圣物觉醒铭刻' : `✦ 已为「${getRelicById(rid).name}」铭刻觉醒之力！`);
      renderAllOverworld();
      return;
    }
    const buyPodBtn = target.closest<HTMLButtonElement>('[data-buy-pod]');
    if (buyPodBtn) {
      const res = buyPod(buyPodBtn.getAttribute('data-buy-pod')!);
      showToast(res.ok ? `✦ 已购入传奇势力舱「${res.pod?.name}」！` : (res.reason ?? '购买失败'));
      renderAllOverworld();
      return;
    }

    // Arcade Hall launch
    const arcadeBtnEl = target.closest<HTMLButtonElement>('[data-arcade-stage]');
    if (arcadeBtnEl) {
      const st = getStageById(arcadeBtnEl.getAttribute('data-arcade-stage')!);
      setModalOpen(arcadeModalEl, false);
      startStageBattle(st, true);
    }
  }, { signal: ui.signal });

  ui.signal.addEventListener('abort', () => {
    if (toastTimer !== null) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
  }, { once: true });

  return {
    open() {
      const save = loadCampaignSave();
      const prog = computeProgressSummary(save);
      const frontier = getStageById(prog.currentStageId);
      activeChapter = frontier.chapter;
      tooltipEl.hidden = true;
      setModalOpen(dlgModalEl, false);
      setModalOpen(podsModalEl, false);
      setModalOpen(workshopModalEl, false);
      setModalOpen(arcadeModalEl, false);
      syncProgressToEngine();
      postToEngine({ channel: OVERWORLD_PORT_CHANNEL, kind: 'sync' });
      renderAllOverworld();
    },
    refresh() {
      renderAllOverworld();
    },
    syncProgress() {
      syncProgressToEngine();
    },
    dispose() {
      if (toastTimer !== null) {
        clearTimeout(toastTimer);
        toastTimer = null;
      }
    },
  };
}
