import type { UiInstance } from '@forgeax/engine/ui';
import {
  OVERWORLD_PORT_CHANNEL,
  resolveCharacterBustPath,
  type CampaignChapterId,
  type CampaignSaveState,
  type CharacterBustId,
  type ComicEmotion,
  type CutsceneSlide,
  type DialogueLine,
  type HousePod,
  type OverworldNodeState,
  type OverworldToEngineMsg,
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
  CHAPTER_STAR_CHESTS,
  claimChapterStarChest,
  claimStarMilestone,
  getAwakenedRelicIds,
  getChapterEarnedStars,
  getClaimableStarRewardsCount,
  getMaxAwakenedRelics,
  getMaxRelicSlots,
  getNextStageId,
  getPodById,
  getRelicById,
  getStageById,
  getStageLoadoutMode,
  getStageStarObjectives,
  getStageStarRewards,
  getStagesByChapter,
  getStageUnlockStatus,
  getTotalCampaignStars,
  isPodUnlockedForShop,
  isRelicUnlockedForShop,
  isStageUnlocked,
  loadCampaignSave,
  MASTER_TRIAL_STAGES,
  MAX_MAIN_CAMPAIGN_STARS,
  recordStageClear,
  saveCustomPodCards,
  setActiveLoadoutPods,
  setAwakenedRelic,
  STAGE_DIALOGUES,
  STAR_MILESTONES,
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
import layout from './story-atlas-layout.json';
import { createAtlasEffects } from './story-atlas-fx.ts';

const HOUSE_ICON: Record<HouseId, string> = Object.fromEntries(
  KEYFORGE_HOUSES.map((h) => [h.id, h.icon]),
) as Record<HouseId, string>;

const CHAPTER_SHORT_NAMES: Readonly<Record<CampaignChapterId, string>> = {
  1: '1 狂兽林海',
  2: '2 蛮族熔谷',
  3: '3 暗影黑港',
  4: '4 逻机环城',
  5: '5 火星穹顶',
  6: '6 冥府深渊',
  7: '7 圣堂浮岛',
  8: '8 熔炉尖塔',
};

const STAGE_KIND_LABEL: Readonly<Record<StageKind, string>> = {
  tutorial: '教学',
  standard: '标准',
  environment: '地貌',
  unlock: '奇遇',
  minigame: '奇趣试炼',
  elite: '精英',
  puzzle: '残局秘锁',
  boss: '首领 Boss',
};

const SYSTEM_UNLOCK_LABEL: Readonly<Record<SystemUnlockId, string>> = {
  'codex-lore': '《熔炉秘典》世界观与金印',
  'amber-workshop': '蝰蜳琥珀工坊 + 圣物槽 1',
  'arcade-hall': '秘境试炼馆（奇趣试炼与残局挑战）',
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

const EMOTION_BADGE: Readonly<Record<ComicEmotion, string>> = {
  normal: '',
  exclaim: '!',
  idea: '💡',
  laugh: '♪',
  angry: '💢',
  shock: '?!',
};

interface MapCoord {
  readonly x: number;
  readonly y: number;
}

const ATLAS_SIZE = { width: 1600, height: 900 } as const;
const CHAPTER_MAP = layout.chapters;
interface AtlasSite {
  readonly site: string;
  readonly bounds: readonly number[];
  /** Short inscription or alternate placement for a crowded part of the painting. */
  readonly caption?: string;
  readonly labelSide?: string;
}
const ATLAS_SITES: Readonly<Record<string, AtlasSite>> = layout.stages;
const ATLAS_REGION_TITLES: Readonly<Record<CampaignChapterId, string>> = {
  1: '巨树林海', 2: '怒焰雪脊', 3: '暮影黑港', 4: '逻机环城',
  5: '赤星基地', 6: '冥府深渊', 7: '云上圣堂', 8: '熔炉尖塔',
};
const LANDMARK_STATE_LABEL: Readonly<Record<OverworldNodeState, string>> = {
  locked: '未解锁',
  available: '可挑战',
  cleared: '已通关',
  mastered: '三星精通',
};

function atlasCoord([x, y]: readonly number[]): MapCoord {
  return { x: x!, y: y! };
}

function chapterFocus(chapter: CampaignChapterId): MapCoord {
  return atlasCoord(CHAPTER_MAP[chapter].focus);
}

function stageMapCoord(stage: StageConfig): MapCoord {
  const point = ATLAS_SITES[stage.id]?.bounds;
  return point ? atlasCoord(point) : chapterFocus(stage.chapter);
}

const MIN_MAP_ZOOM = 1.0;
const MAX_MAP_ZOOM = 2.6;
const REGION_BANNER_HIDE_ZOOM = 1.35;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export interface OverworldHudController {
  open(): void;
  refresh(): void;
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

  // Living Illustrated World Map
  const mapViewportEl = part<HTMLElement>('ow-map-viewport');
  const mapTransformEl = part<HTMLElement>('ow-map-transform');
  const mapImgEl = part<HTMLImageElement>('ow-map-img');
  const mapFxHostEl = part<HTMLElement>('ow-map-fx-canvas');
  const mapFxCanvas = doc.createElement('canvas');
  mapFxCanvas.style.cssText = 'width:100%;height:100%;display:block;pointer-events:none;';
  mapFxHostEl.replaceChildren(mapFxCanvas);
  const paintAtlas = createAtlasEffects(mapFxCanvas);
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const mapNodesLayerEl = part<HTMLElement>('ow-map-nodes-layer');
  const mapRegionsLayerEl = part<HTMLElement>('ow-map-regions-layer');
  const routeButton = part<HTMLButtonElement>('ow-route-toggle');
  const routeNote = part<HTMLElement>('ow-route-note');
  const mapZoomValEl = part<HTMLElement>('ow-map-zoom-val');

  // Top bar
  const amberValEl = part<HTMLElement>('ow-amber-val');
  const progressTextEl = part<HTMLElement>('ow-progress-text');
  const starsTextEl = part<HTMLElement>('ow-stars-text');
  const starroadBadgeEl = part<HTMLElement>('ow-starroad-badge');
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
  const drawerStarGoalsEl = part<HTMLElement>('ow-drawer-star-goals');
  const drawerRewardsEl = part<HTMLElement>('ow-drawer-rewards');
  const drawerLoadoutEl = part<HTMLElement>('ow-drawer-loadout');
  const drawerLoadoutLabelEl = part<HTMLElement>('ow-drawer-loadout-label');
  const drawerSyncBtnEl = part<HTMLButtonElement>('ow-drawer-sync-btn');
  const drawerFixedNoteEl = part<HTMLElement>('ow-drawer-fixed-note');
  const drawerSlotsEl = part<HTMLElement>('ow-drawer-slots');
  const drawerPodPoolEl = part<HTMLElement>('ow-drawer-pod-pool');
  const drawerRelicsLblEl = part<HTMLElement>('ow-drawer-relics-lbl');
  const drawerRelicsEl = part<HTMLElement>('ow-drawer-relics');
  const drawerLockedHintEl = part<HTMLElement>('ow-drawer-locked-hint');
  const launchBtn = part<HTMLButtonElement>('ow-launch-btn');
  const launchLabelEl = part<HTMLElement>('ow-launch-label');

  // Bottom dock
  const chapterRibbonEl = part<HTMLElement>('ow-chapter-ribbon');
  const toastEl = part<HTMLElement>('ow-toast');

  // Illustrated Storyboard Cutscene Player
  const cutsceneModalEl = part<HTMLElement>('ow-cutscene-modal');
  const cutsceneStageEl = part<HTMLElement>('ow-cutscene-stage');
  const cutsceneImgEl = part<HTMLImageElement>('ow-cutscene-img');
  const cutsceneSpeakerRowEl = part<HTMLElement>('ow-cutscene-speaker-row');
  const cutsceneBustEl = part<HTMLImageElement>('ow-cutscene-bust');
  const cutsceneSpeakerEl = part<HTMLElement>('ow-cutscene-speaker');
  const cutsceneCaptionEl = part<HTMLElement>('ow-cutscene-caption');
  const cutsceneSubcaptionEl = part<HTMLElement>('ow-cutscene-subcaption');
  const cutsceneProgressEl = part<HTMLElement>('ow-cutscene-progress');
  const cutsceneNextBtn = part<HTMLButtonElement>('ow-cutscene-next-btn');

  // PvZ Crazy-Dave Comic Speech Bubble Theater
  const dlgModalEl = part<HTMLElement>('ow-dialogue-modal');
  const dlgRewardsEl = part<HTMLElement>('ow-dialogue-rewards');
  const dlgLeftSlot = part<HTMLElement>('ow-dlg-left');
  const dlgLeftImg = part<HTMLImageElement>('ow-dlg-left-img');
  const dlgLeftName = part<HTMLElement>('ow-dlg-left-name');
  const dlgRightSlot = part<HTMLElement>('ow-dlg-right');
  const dlgRightImg = part<HTMLImageElement>('ow-dlg-right-img');
  const dlgRightName = part<HTMLElement>('ow-dlg-right-name');
  const dlgBoxEl = part<HTMLElement>('ow-dlg-box');
  const dlgEmotionEl = part<HTMLElement>('ow-dlg-emotion');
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
  const workshopBustEl = part<HTMLImageElement>('ow-workshop-bust');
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
  const arcadeTrialsEl = part<HTMLElement>('ow-arcade-trials');
  const arcadeMinigamesEl = part<HTMLElement>('ow-arcade-minigames');
  const arcadePuzzlesEl = part<HTMLElement>('ow-arcade-puzzles');

  // Modal 4: Star Road & Chapter Full-Star Chests
  const starroadModalEl = part<HTMLElement>('ow-starroad-modal');
  const starroadTotalEl = part<HTMLElement>('ow-starroad-total');
  const starroadNextEl = part<HTMLElement>('ow-starroad-next');
  const starroadFillEl = part<HTMLElement>('ow-starroad-fill');
  const starroadMilestonesEl = part<HTMLElement>('ow-starroad-milestones');
  const starroadChestsEl = part<HTMLElement>('ow-starroad-chests');

  // Modal 5: Player Backpack / Inventory
  const bagModalEl = part<HTMLElement>('ow-bag-modal');
  const bagAmberValEl = part<HTMLElement>('ow-bag-amber-val');
  const bagAmberHintEl = part<HTMLElement>('ow-bag-amber-hint');
  const bagShardsEl = part<HTMLElement>('ow-bag-shards');
  const bagCardsHintEl = part<HTMLElement>('ow-bag-cards-hint');
  const bagCardsEl = part<HTMLElement>('ow-bag-cards');
  const bagItemsEl = part<HTMLElement>('ow-bag-items');

  const resolveAsset = (rel: string): string => {
    const r = ui.resourceUrl(rel);
    return r.ok ? r.value : rel;
  };
  const amberIconUrl = resolveAsset('images/icon-amber.svg');
  const makeAmberIcon = (): HTMLImageElement => {
    const img = doc.createElement('img');
    img.className = 'ow-amber-inline-ico';
    img.src = amberIconUrl;
    img.alt = '';
    img.setAttribute('aria-hidden', 'true');
    return img;
  };
  const cardArtUrl = (num: string): string => resolveAsset(`images/cards/${num}.webp`);
  const houseIconUrl = (h: HouseId): string => resolveAsset(HOUSE_ICON[h]);
  const bustUrl = (
    bustId?: CharacterBustId,
    portraitCard?: string,
    house?: HouseId | 'neutral',
    speakerName?: string,
  ): string => resolveAsset(resolveCharacterBustPath(bustId, portraitCard, house, speakerName));

  // Resolve static illustrated story assets via ui.resourceUrl
  mapImgEl.src = resolveAsset('images/story/forgespire-atlas.webp');
  mapTransformEl.style.setProperty('--ow-ink-stroke', `url("${resolveAsset('images/story/atlas-ink.png')}")`);
  const pennantUrl = resolveAsset('images/story/atlas-pennant.png');
  workshopBustEl.src = resolveAsset('images/story/bust-gluk.webp');

  const setModalOpen = (el: HTMLElement, open: boolean) => {
    el.hidden = !open;
    el.inert = !open;
    if (open) el.removeAttribute('aria-hidden');
    else el.setAttribute('aria-hidden', 'true');
  };

  let disposed = false;
  let activeChapter: CampaignChapterId = 1;
  let selectedStageId: string | null = null;
  let podsModalTab: 'assembly' | 'tuner' = 'assembly';
  let podsHouseFilter: 'all' | HouseId = 'all';
  let shopModalTab: 'relics' | 'pods' | 'crate' = 'relics';
  let tunerPodId: string = 'pod-logos-scout';
  let tunerDraftCards: string[] = [];
  let lastCrateCards: string[] = [];
  let toastTimer: ReturnType<typeof setTimeout> | null = null;

  // Map pan & zoom camera state
  let mapZoom = 1.0;
  let targetZoom = 1.0;
  let mapPanX = 0;
  let mapPanY = 0;
  let targetPanX = 0;
  let targetPanY = 0;
  let isDragging = false;
  let dragPointerId: number | null = null;
  let dragStartX = 0;
  let dragStartY = 0;
  let dragOriginPanX = 0;
  let dragOriginPanY = 0;
  let didDrag = false;
  let suppressNextClick = false;
  let fxRafId: number | null = null;
  let fxStartMs = 0;
  let showChapterRoute = false;
  let reducedFrameDrawn = false;
  let lastRoute: CampaignChapterId | null = null;

  let activeCutscene: {
    slides: readonly CutsceneSlide[];
    index: number;
    onComplete: () => void;
  } | null = null;

  let activeDialogue: {
    lines: readonly DialogueLine[];
    index: number;
    lastLeftBust?: string;
    lastLeftName?: string;
    lastRightBust?: string;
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

  const getLandmarkState = (save: CampaignSaveState, stage: StageConfig): { state: OverworldNodeState; stars: number } => {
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
    const unlockedSet = new Set<CampaignChapterId>([1]);
    let clearedCount = 0;
    let totalStars = 0;
    let frontierStageId = '1-1';
    let foundFrontier = false;

    for (const s of ALL_CAMPAIGN_STAGES) {
      const info = getLandmarkState(save, s);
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
      unlockedChapters: prog.unlockedChapters,
      currentStageId: prog.currentStageId,
    });
  };

  /* ==================== Illustrated Map Camera & Pan/Zoom ==================== */
  const getMapBaseSize = (): { baseW: number; baseH: number; vpW: number; vpH: number } => {
    const vpW = mapViewportEl.clientWidth || 1280;
    const vpH = mapViewportEl.clientHeight || 720;
    const topInset = vpW <= 760 ? 110 : 0;
    const bottomInset = vpW <= 760 ? 110 : 0;
    const fit = Math.max(.08, Math.min(
      vpW / ATLAS_SIZE.width,
      (vpH - topInset - bottomInset) / ATLAS_SIZE.height,
    ));
    const baseW = ATLAS_SIZE.width * fit;
    const baseH = ATLAS_SIZE.height * fit;
    return { baseW, baseH, vpW, vpH };
  };

  const clampPan = (px: number, py: number, z: number): { x: number; y: number } => {
    const { baseW, baseH, vpW, vpH } = getMapBaseSize();
    const maxX = Math.max(0, (baseW * z - vpW) / 2);
    // Leave space for the top bar when a chapter reaches the north edge.
    const topGutter = vpH < 520 ? 76 * (z - MIN_MAP_ZOOM) : 0;
    const maxY = Math.max(0, (baseH * z - vpH) / 2);
    return {
      x: clamp(px, -maxX, maxX),
      y: clamp(py, -maxY, maxY + topGutter),
    };
  };

  const applyMapTransform = () => {
    const { baseW, baseH } = getMapBaseSize();
    mapTransformEl.style.width = `${baseW.toFixed(2)}px`;
    mapTransformEl.style.height = `${baseH.toFixed(2)}px`;
    const clamped = clampPan(mapPanX, mapPanY, mapZoom);
    mapPanX = clamped.x;
    mapPanY = clamped.y;
    mapTransformEl.style.transform = `translate(-50%, -50%) translate3d(${mapPanX.toFixed(1)}px, ${mapPanY.toFixed(1)}px, 0) scale(${mapZoom.toFixed(4)})`;
    mapNodesLayerEl.style.setProperty('--ow-inscription-scale', (1 / mapZoom).toFixed(4));
    mapZoomValEl.textContent = `${Math.round(mapZoom * 100)}%`;

    const showRegions = mapZoom < REGION_BANNER_HIDE_ZOOM;
    routeButton.hidden = showRegions;
    routeNote.hidden = showRegions || !showChapterRoute || selectedStageId !== null;
    mapNodesLayerEl.classList.toggle('is-overview', showRegions);
    mapRegionsLayerEl.classList.toggle('is-zoomed-in', !showRegions);
    mapRegionsLayerEl.style.opacity = showRegions ? '1' : '0';
    mapRegionsLayerEl.inert = !showRegions;
  };

  const focusMapCoord = (coord: MapCoord, desiredZoom: number, drawerOffsetPx = 0) => {
    const z = clamp(desiredZoom, MIN_MAP_ZOOM, MAX_MAP_ZOOM);
    const { baseW, baseH } = getMapBaseSize();
    const rawX = -((coord.x - 50) / 100) * baseW * z - drawerOffsetPx;
    const rawY = -((coord.y - 50) / 100) * baseH * z;
    const clamped = clampPan(rawX, rawY, z);
    targetZoom = z;
    targetPanX = clamped.x;
    targetPanY = clamped.y;
  };

  const resetWorldMapView = () => {
    tooltipEl.hidden = true;
    targetZoom = MIN_MAP_ZOOM;
    targetPanX = 0;
    targetPanY = 0;
  };

  const stopFxLoop = () => {
    if (fxRafId !== null) {
      cancelAnimationFrame(fxRafId);
      fxRafId = null;
    }
  };

  const stepFxAndCamera = (nowMs: number) => {
    if (disposed || screen.hidden) {
      fxRafId = null;
      return;
    }
    if (fxStartMs === 0) fxStartMs = nowMs;
    const t = (nowMs - fxStartMs) * 0.001;

    // Smooth camera pan/zoom lerp when not actively dragging
    if (!isDragging) {
      const dz = targetZoom - mapZoom;
      const dx = targetPanX - mapPanX;
      const dy = targetPanY - mapPanY;
      if (Math.abs(dz) > 0.0008 || Math.abs(dx) > 0.25 || Math.abs(dy) > 0.25) {
        const blend = reduceMotion.matches ? 1 : .16;
        mapZoom += dz * blend;
        mapPanX += dx * blend;
        mapPanY += dy * blend;
        applyMapTransform();
      } else if (mapZoom !== targetZoom || mapPanX !== targetPanX || mapPanY !== targetPanY) {
        mapZoom = targetZoom;
        mapPanX = targetPanX;
        mapPanY = targetPanY;
        applyMapTransform();
      }
    }

    const route = showChapterRoute && mapZoom >= REGION_BANNER_HIDE_ZOOM ? activeChapter : null;
    if (!reduceMotion.matches || !reducedFrameDrawn || route !== lastRoute) {
      paintAtlas(t, reduceMotion.matches, route);
      lastRoute = route;
      reducedFrameDrawn = reduceMotion.matches;
    }
    fxRafId = requestAnimationFrame(stepFxAndCamera);
  };

  const syncFxLoop = () => {
    const shouldRun = !disposed && !screen.hidden;
    if (shouldRun && fxRafId === null) {
      applyMapTransform();
      fxStartMs = 0;
      reducedFrameDrawn = false;
      fxRafId = requestAnimationFrame(stepFxAndCamera);
    } else if (!shouldRun) {
      stopFxLoop();
    }
  };

  const resizeObserver = new ResizeObserver(() => {
    if (!screen.hidden) applyMapTransform();
  });
  resizeObserver.observe(mapViewportEl);

  const visibilityObserver = new MutationObserver(() => {
    syncFxLoop();
  });
  visibilityObserver.observe(screen, { attributes: true, attributeFilter: ['hidden'] });

  /* ==================== Landmark interaction and region labels ==================== */
  const renderMapNodes = (save: CampaignSaveState, frontierStageId: string) => {
    const nodes: HTMLElement[] = [];

    for (const stage of ALL_CAMPAIGN_STAGES) {
      const coord = stageMapCoord(stage);
      const info = getLandmarkState(save, stage);
      const site = ATLAS_SITES[stage.id]!;
      const bounds = site.bounds;
      const isFrontier = stage.id === frontierStageId && info.state === 'available';
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className =
        `ow-map-node is-${info.state}` +
        (stage.chapter === activeChapter ? ' is-active-chapter' : '') +
        (selectedStageId === stage.id ? ' is-selected' : '') +
        (isFrontier ? ' is-frontier' : '');
      btn.setAttribute('data-stage-id', stage.id);
      btn.setAttribute('aria-label', `${stage.id} ${site.site} · ${stage.name} · ${LANDMARK_STATE_LABEL[info.state]}`);
      btn.setAttribute('data-chapter', String(stage.chapter));
      btn.style.left = `${coord.x}%`;
      btn.style.top = `${coord.y}%`;
      btn.style.width = `${bounds[2]}%`;
      btn.style.height = `${bounds[3]}%`;

      if (site.labelSide) btn.dataset.labelSide = site.labelSide;
      if (isFrontier) {
        const pennant = doc.createElement('img');
        pennant.className = 'ow-frontier-pennant';
        pennant.src = pennantUrl;
        pennant.alt = '';
        pennant.draggable = false;
        btn.append(pennant);
      }
      const label = doc.createElement('span');
      label.className = 'ow-node-label';
      label.setAttribute('aria-hidden', 'true');
      const seal = doc.createElement('span');
      seal.className = 'ow-node-seal';
      seal.textContent = info.state === 'mastered' ? '精' : info.state === 'cleared' ? '通' : String(stage.indexInChapter);
      const placeName = doc.createElement('span');
      placeName.className = 'ow-node-name';
      placeName.textContent = site.caption ?? site.site;
      label.append(seal, placeName);

      btn.append(label);
      nodes.push(btn);
    }

    const focusedStage = (root.activeElement as HTMLElement)?.dataset.stageId;
    const restore = mapNodesLayerEl.contains(root.activeElement);
    mapNodesLayerEl.replaceChildren(...nodes);
    if (restore) nodes.find((node) => node.dataset.stageId === focusedStage)?.focus({ preventScroll: true });
  };

  const renderMapRegions = (save: CampaignSaveState) => {
    const banners: HTMLElement[] = [];

    for (const meta of CHAPTER_META) {
      const coord = atlasCoord(CHAPTER_MAP[meta.id].label);
      const stages = getStagesByChapter(meta.id);
      const cleared = stages.filter((s) => Boolean(save.clearedStages[s.id])).length;
      const unlocked = meta.id === 1 || stages.some((s) => getLandmarkState(save, s).state !== 'locked');

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className =
        `ow-region-banner ch-${meta.id}` +
        (activeChapter === meta.id ? ' is-active' : '') +
        (!unlocked ? ' is-locked' : '');
      btn.setAttribute('data-chapter', String(meta.id));
      btn.setAttribute('aria-label', `聚焦${meta.name} · ${cleared}/${stages.length}`);
      btn.style.left = `${coord.x}%`;
      btn.style.top = `${coord.y}%`;
      btn.style.setProperty('--ch-accent', meta.accentColor);

      const textCol = doc.createElement('span');
      textCol.className = 'ow-region-text';
      const title = doc.createElement('strong');
      title.className = 'ow-region-title';
      title.textContent = ATLAS_REGION_TITLES[meta.id];
      textCol.append(title);

      btn.append(textCol);
      banners.push(btn);
    }

    mapRegionsLayerEl.replaceChildren(...banners);
    applyMapTransform();
  };

  const renderWorldMap = (save: CampaignSaveState, frontierStageId: string) => {
    routeNote.textContent = CHAPTER_MAP[activeChapter].approach;
    renderMapNodes(save, frontierStageId);
    renderMapRegions(save);
  };

  /* ==================== Top Bar & Bottom Ribbon ==================== */
  const renderTopBar = (save: CampaignSaveState, prog: ReturnType<typeof computeProgressSummary>) => {
    amberValEl.textContent = String(save.crystalAmber);
    progressTextEl.textContent = `${prog.clearedCount}/${ALL_CAMPAIGN_STAGES.length} 关 · ${prog.chaptersCleared}/8 章`;
    starsTextEl.textContent = `★ ${prog.totalStars}/${MAX_MAIN_CAMPAIGN_STARS}`;
    const claimable = getClaimableStarRewardsCount(save);
    starroadBadgeEl.hidden = claimable <= 0;
    if (claimable > 0) starroadBadgeEl.textContent = `可领 ${claimable}`;

    const hasWorkshop = save.unlockedSystems.includes('amber-workshop');
    workshopBtn.classList.toggle('is-locked', !hasWorkshop);
    workshopLockEl.hidden = hasWorkshop;

    const hasArcade = save.unlockedSystems.includes('arcade-hall');
    arcadeBtn.classList.toggle('is-locked', !hasArcade);
    arcadeLockEl.hidden = hasArcade;
  };

  const renderBottomRibbon = (save: CampaignSaveState) => {
    const chNodes: HTMLElement[] = [];
    for (const meta of CHAPTER_META) {
      const stages = getStagesByChapter(meta.id);
      const cleared = stages.filter((s) => Boolean(save.clearedStages[s.id])).length;
      const unlocked = meta.id === 1 || stages.some((s) => getLandmarkState(save, s).state !== 'locked');

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className =
        'ow-ch-pill' +
        (activeChapter === meta.id ? ' active' : '') +
        (!unlocked ? ' is-locked' : '');
      btn.setAttribute('data-chapter', String(meta.id));
      btn.setAttribute('aria-pressed', String(activeChapter === meta.id));
      btn.setAttribute('aria-label', `${CHAPTER_SHORT_NAMES[meta.id]} · ${cleared}/${stages.length} 关已通关`);

      const ico = doc.createElement('img');
      ico.src = meta.houseId === 'spire' ? resolveAsset('images/crown-3.svg') : houseIconUrl(meta.houseId);
      ico.alt = '';
      ico.setAttribute('aria-hidden', 'true');

      const lbl = doc.createElement('span');
      lbl.textContent = CHAPTER_SHORT_NAMES[meta.id];

      const prog = doc.createElement('span');
      prog.className = 'ow-ch-prog';
      const chStars = getChapterEarnedStars(save, meta.id);
      prog.textContent = unlocked ? `${cleared}/${stages.length} · ${chStars}★` : '';

      btn.append(ico, lbl, prog);
      chNodes.push(btn);
    }
    chapterRibbonEl.replaceChildren(...chNodes);
  };

  const renderDifficultyStars = (diff: number): string => {
    const filled = Math.max(1, Math.min(5, Math.ceil(diff / 2)));
    return `${'★'.repeat(filled)}${'☆'.repeat(5 - filled)} 难度 ${diff}/10`;
  };

  const showHoverTooltipForStage = (stageId: string, clientX: number, clientY: number) => {
    try {
      const save = loadCampaignSave();
      const st = getStageById(stageId);
      const info = getLandmarkState(save, st);
      const unlockInfo = getStageUnlockStatus(save, st, ALL_CAMPAIGN_STAGES);
      tipIdEl.textContent = st.id;
      tipNameEl.textContent = st.name;
      tipKindEl.textContent = ATLAS_SITES[stageId]?.site ?? STAGE_KIND_LABEL[st.kind];
      tipDiffEl.textContent = renderDifficultyStars(st.difficulty);
      tipStatusEl.textContent =
        info.state === 'mastered'
          ? '三星精通 ★★★'
          : info.state === 'cleared'
          ? `已通关 ${'★'.repeat(info.stars)}${'☆'.repeat(3 - info.stars)}`
          : info.state === 'available'
          ? st.requiredStars
            ? `可挑战 (${st.requiredStars}★已达)`
            : '可挑战'
          : !unlockInfo.starsMet && unlockInfo.prereqMet
          ? `🔒 需累计 ${unlockInfo.requiredStars} ★`
          : '未解锁';

      const rect = screen.getBoundingClientRect();
      const x = Math.max(110, Math.min(Math.max(220, rect.width - 110), clientX - rect.left));
      const y = Math.max(92, Math.min(Math.max(160, rect.height - 130), clientY - rect.top));
      tooltipEl.style.left = `${Math.round(x)}px`;
      tooltipEl.style.top = `${Math.round(y)}px`;
      tooltipEl.hidden = false;
    } catch {
      tooltipEl.hidden = true;
    }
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
      const sameHouseIdx = current.findIndex((id) => {
        try {
          return getPodById(id).houseId === pod.houseId;
        } catch {
          return false;
        }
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
    const dummyStage = getStageById('2-2');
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

  /* ==================== Right Stage Briefing Drawer ==================== */
  const renderDrawer = (save: CampaignSaveState) => {
    if (!selectedStageId) {
      drawerEl.hidden = true;
      return;
    }
    const stage = getStageById(selectedStageId);
    const info = getLandmarkState(save, stage);
    const unlocked = info.state !== 'locked';

    drawerIdEl.textContent = stage.id;
    drawerKindEl.textContent = STAGE_KIND_LABEL[stage.kind];
    drawerDiffEl.textContent = renderDifficultyStars(stage.difficulty);
    drawerTitleEl.textContent = stage.name;
    drawerSubEl.textContent = [ATLAS_SITES[stage.id]?.site, stage.subtitle].filter(Boolean).join(' · ');

    // Frameless painted bust (ZERO raw card portraits!)
    enemyPortraitEl.src = bustUrl(
      stage.enemyBustId,
      stage.enemyPortraitCard,
      stage.enemyHouses[0],
      stage.enemyName,
    );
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

    // 3-Star Objectives & Cumulative Star-Tier Rewards Panel
    const objs = getStageStarObjectives(stage);
    const rewSpec = getStageStarRewards(stage);
    const mask: readonly [boolean, boolean, boolean] = rec?.objectiveMask ?? (
      rec?.stars === 3 ? [true, true, true] : rec?.stars === 2 ? [true, true, false] : rec ? [true, false, false] : [false, false, false]
    );
    const claimedStars = rec?.claimedStars ?? (rec?.stars ?? 0);
    const goalRows: HTMLElement[] = objs.map((obj, idx) => {
      const met = mask[idx] === true;
      const row = doc.createElement('div');
      row.className = 'ow-stars-goal-row' + (met ? ' is-met' : '');

      const left = doc.createElement('div');
      left.className = 'ow-stars-goal-left';
      const num = doc.createElement('span');
      num.className = 'ow-stars-goal-num';
      num.textContent = String(obj.star);
      const txt = doc.createElement('span');
      txt.className = 'ow-stars-goal-txt';
      txt.textContent = obj.label;
      left.append(num, txt);

      row.append(left);
      if (met) {
        const done = doc.createElement('span');
        done.className = 'ow-stars-goal-done';
        done.textContent = '✓';
        row.append(done);
      }
      return row;
    });

    // Separate cumulative 1★ / 2★ / 3★ reward strip (strictly bound to total star count, never mis-attached to Goal #2/#3!)
    const tiersBar = doc.createElement('div');
    tiersBar.className = 'ow-star-tiers-bar';
    const cardNote = rewSpec.star3BonusCard ? ` +「${getCardByNumber(rewSpec.star3BonusCard).name}」` : '';
    const tierDefs: ReadonlyArray<{ readonly star: 1 | 2 | 3; readonly amber: number; readonly extra?: string }> = [
      { star: 1, amber: rewSpec.star1Amber },
      { star: 2, amber: rewSpec.star2Amber },
      { star: 3, amber: rewSpec.star3Amber, extra: cardNote },
    ];
    for (const td of tierDefs) {
      const reached = claimedStars >= td.star;
      const chip = doc.createElement('span');
      chip.className = 'ow-star-tier-chip' + (reached ? ' is-claimed' : '');
      chip.append(
        doc.createTextNode(`${td.star}★ +${td.amber}`),
        makeAmberIcon(),
      );
      if (td.extra) chip.append(doc.createTextNode(td.extra));
      tiersBar.append(chip);
    }
    goalRows.push(tiersBar);
    drawerStarGoalsEl.replaceChildren(...goalRows);

    // Rewards chips
    const rewardChips: HTMLElement[] = [];
    const amberChip = doc.createElement('span');
    amberChip.className = 'ow-reward-chip';
    amberChip.textContent = rec
      ? `重玩保底 +${stage.repeatRewardAmber} 晶珀（满三星总赏 ${rewSpec.total3StarAmber} 晶珀）`
      : `满三星总赏 +${rewSpec.total3StarAmber} 晶化琥珀（${rewSpec.star1Amber}+${rewSpec.star2Amber}+${rewSpec.star3Amber}）`;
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
    // Also preview any Advanced / Legendary Pods or Relics unlocked in Ekwidon's Workshop by clearing this stage!
    for (const shopPod of CAMPAIGN_PODS) {
      if (shopPod.unlockSource === 'shop' && shopPod.unlockStageId === stage.id) {
        const chip = doc.createElement('span');
        chip.className = 'ow-reward-chip is-unlock';
        chip.textContent = `工坊上架${TIER_LABEL[shopPod.tier]}舱：${shopPod.name}`;
        rewardChips.push(chip);
      }
    }
    for (const shopRelic of CAMPAIGN_RELICS) {
      if (shopRelic.unlockStageId === stage.id) {
        const chip = doc.createElement('span');
        chip.className = 'ow-reward-chip is-unlock';
        chip.textContent = `工坊上架圣物：${shopRelic.name}`;
        rewardChips.push(chip);
      }
    }
    if (stage.unlockSystem) {
      const sysChip = doc.createElement('span');
      sysChip.className = 'ow-reward-chip is-unlock';
      sysChip.textContent = `解锁系统：${SYSTEM_UNLOCK_LABEL[stage.unlockSystem]}`;
      rewardChips.push(sysChip);
    }
    drawerRewardsEl.replaceChildren(...rewardChips);

    // Inline Pod Quick Picker for customizable 2-pod (1-7 / 2-1) and 3-pod (2-2+) stages
    const loadoutMode = getStageLoadoutMode(stage);
    const showLoadout = loadoutMode !== 'fixed';
    drawerLoadoutEl.hidden = !showLoadout;
    drawerFixedNoteEl.hidden = showLoadout;
    if (!showLoadout) {
      drawerFixedNoteEl.textContent =
        stage.kind === 'tutorial'
          ? '📜 本关为固定教学预设卡组（不读取势力舱库配置）'
          : stage.kind === 'puzzle'
            ? '🧩 本关为固定残局预设卡组（不读取势力舱库配置）'
            : '🎲 本关为专属试炼预设卡组（不读取势力舱库配置）';
    }
    if (showLoadout) {
      const slotCount = loadoutMode === '2-pod' ? 2 : 3;
      drawerLoadoutLabelEl.textContent =
        loadoutMode === '2-pod'
          ? '出战双势编组（取前 2 槽 · 点击下方切换）'
          : '出战三势编组（点击下方势力舱切换）';
      drawerSyncBtnEl.hidden = loadoutMode !== '3-pod';

      // Build the exact pods that will actually enter battle for this stage
      const effectiveDeck = buildPlayerArchonDeckForStage(save, stage);
      const effectivePods: string[] = [];
      const seenH = new Set<HouseId>();
      for (const pid of save.activeLoadoutPodIds) {
        if (effectivePods.length >= slotCount) break;
        try {
          const pod = getPodById(pid);
          if (!seenH.has(pod.houseId)) {
            seenH.add(pod.houseId);
            effectivePods.push(pod.id);
          }
        } catch {
          // ignore
        }
      }
      if (effectivePods.length < slotCount && stage.fixedPlayerPods) {
        for (const pid of stage.fixedPlayerPods) {
          if (effectivePods.length >= slotCount) break;
          try {
            const pod = getPodById(pid);
            if (!seenH.has(pod.houseId)) {
              seenH.add(pod.houseId);
              effectivePods.push(pod.id);
            }
          } catch {
            // ignore
          }
        }
      }
      void effectiveDeck;

      const slotNodes: HTMLElement[] = [];
      for (let i = 0; i < slotCount; i += 1) {
        const pid = effectivePods[i];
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
        b.className = 'ow-quick-pod-btn' + (effectivePods.includes(pod.id) ? ' active' : '');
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
        const awakenedIds = getAwakenedRelicIds(save);
        const relicChips = save.equippedRelicIds.map((rid) => {
          const r = getRelicById(rid);
          const awakened = awakenedIds.includes(rid);
          const c = doc.createElement('span');
          c.className = 'ow-relic-chip' + (awakened ? ' is-awakened' : '');
          c.textContent = `${r.iconGlyph} ${r.name}${awakened ? ' ✦觉醒' : ''}`;
          return c;
        });
        drawerRelicsEl.replaceChildren(...relicChips);
      }
    }

    const unlockStatus = getStageUnlockStatus(save, stage, ALL_CAMPAIGN_STAGES);
    if (!unlocked && unlockStatus.reason) {
      drawerLockedHintEl.hidden = false;
      drawerLockedHintEl.textContent = unlockStatus.reason;
    } else if (stage.requiredStars && stage.requiredStars > 0 && !rec) {
      drawerLockedHintEl.hidden = false;
      drawerLockedHintEl.textContent = `✦ 星珀共鸣已达标（${unlockStatus.currentStars} / ${stage.requiredStars} ★），秘锁已为你开启！`;
    } else {
      drawerLockedHintEl.hidden = true;
    }

    launchBtn.disabled = !unlocked;
    launchLabelEl.textContent = !unlocked ? '试炼尚未解锁' : rec ? '再次挑战试炼' : '踏入试炼';
    drawerEl.hidden = false;
  };

  /* ==================== Illustrated Storyboard Cutscene Player ==================== */
  const renderCutsceneSlide = () => {
    if (!activeCutscene) {
      setModalOpen(cutsceneModalEl, false);
      return;
    }
    const slide = activeCutscene.slides[activeCutscene.index];
    if (!slide) {
      const done = activeCutscene.onComplete;
      activeCutscene = null;
      setModalOpen(cutsceneModalEl, false);
      done();
      return;
    }

    cutsceneStageEl.dataset.fx = slide.fx ?? 'none';
    cutsceneImgEl.src = resolveAsset(slide.image);
    cutsceneImgEl.alt = slide.caption;

    // Re-trigger Ken Burns pan/zoom animation cleanly on every slide transition
    cutsceneImgEl.style.animation = 'none';
    cutsceneImgEl.classList.remove('is-playing');
    void cutsceneImgEl.offsetWidth;
    cutsceneImgEl.style.animation = '';
    cutsceneImgEl.classList.add('is-playing');

    if (slide.speaker) {
      cutsceneSpeakerRowEl.hidden = false;
      cutsceneSpeakerEl.textContent = slide.speaker;
      cutsceneBustEl.src = bustUrl(slide.bustId, undefined, 'neutral', slide.speaker);
      cutsceneBustEl.alt = slide.speaker;
    } else {
      cutsceneSpeakerRowEl.hidden = true;
    }

    cutsceneCaptionEl.textContent = slide.caption;
    if (slide.subcaption) {
      cutsceneSubcaptionEl.hidden = false;
      cutsceneSubcaptionEl.textContent = slide.subcaption;
    } else {
      cutsceneSubcaptionEl.hidden = true;
    }

    const total = activeCutscene.slides.length;
    cutsceneProgressEl.textContent = `${activeCutscene.index + 1} / ${total}`;
    cutsceneNextBtn.textContent = activeCutscene.index + 1 >= total ? '继续 ▸' : '下一页 ▸';
    setModalOpen(cutsceneModalEl, true);
  };

  const openCutscenePlayer = (slides: readonly CutsceneSlide[], onComplete: () => void) => {
    if (slides.length === 0) {
      onComplete();
      return;
    }
    activeCutscene = { slides, index: 0, onComplete };
    renderCutsceneSlide();
  };

  /* ==================== PvZ Crazy-Dave Comic Speech Bubble Theater ==================== */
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

    // Exclusively use frameless painted character busts (ZERO raw card portraits)
    const lineBust = bustUrl(line.bustId, line.portraitCard, line.house, line.speaker);

    if (line.side === 'left') {
      activeDialogue.lastLeftBust = lineBust;
      activeDialogue.lastLeftName = line.speaker;
    } else if (line.side === 'right') {
      activeDialogue.lastRightBust = lineBust;
      activeDialogue.lastRightName = line.speaker;
    }

    if (activeDialogue.lastLeftBust) {
      dlgLeftSlot.hidden = false;
      dlgLeftImg.src = activeDialogue.lastLeftBust;
      dlgLeftImg.alt = activeDialogue.lastLeftName ?? '';
      dlgLeftName.textContent = activeDialogue.lastLeftName ?? '';
      dlgLeftSlot.classList.remove('is-speaking');
      if (line.side === 'left') {
        void dlgLeftSlot.offsetWidth;
        dlgLeftSlot.classList.add('is-speaking');
      }
    } else {
      dlgLeftSlot.hidden = true;
      dlgLeftSlot.classList.remove('is-speaking');
    }

    if (activeDialogue.lastRightBust) {
      dlgRightSlot.hidden = false;
      dlgRightImg.src = activeDialogue.lastRightBust;
      dlgRightImg.alt = activeDialogue.lastRightName ?? '';
      dlgRightName.textContent = activeDialogue.lastRightName ?? '';
      dlgRightSlot.classList.remove('is-speaking');
      if (line.side === 'right') {
        void dlgRightSlot.offsetWidth;
        dlgRightSlot.classList.add('is-speaking');
      }
    } else {
      dlgRightSlot.hidden = true;
      dlgRightSlot.classList.remove('is-speaking');
    }

    dlgBoxEl.dataset.side = line.side;
    dlgBoxEl.dataset.house = line.house ?? 'neutral';

    const emotion: ComicEmotion = line.emotion ?? 'normal';
    const badge = EMOTION_BADGE[emotion];
    if (badge) {
      dlgEmotionEl.textContent = badge;
      dlgEmotionEl.dataset.emotion = emotion;
      dlgEmotionEl.hidden = false;
    } else {
      dlgEmotionEl.hidden = true;
      delete dlgEmotionEl.dataset.emotion;
    }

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
      activeDialogue.index + 1 >= activeDialogue.lines.length ? '开始 / 完成 ▸' : '继续 ▸';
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
      const bonusBreakdown: string[] = [];
      bonusBreakdown.push(`${rewardResult.isFirstClear ? '首通' : '重玩'} +${rewardResult.baseAmber}`);
      if (rewardResult.star2BonusAmber > 0) bonusBreakdown.push(`二星赏金 +${rewardResult.star2BonusAmber}`);
      if (rewardResult.star3BonusAmber > 0) bonusBreakdown.push(`三星精通 +${rewardResult.star3BonusAmber}`);
      const amberRewardChip = doc.createElement('span');
      amberRewardChip.className = 'ow-reward-chip';
      amberRewardChip.append(
        makeAmberIcon(),
        doc.createTextNode(`+${rewardResult.earnedAmber} 晶化琥珀（${bonusBreakdown.join(' · ')}，已存入行囊）`),
      );
      chips.push(amberRewardChip);
      if (rewardResult.newlyGrantedBonusCard) {
        addChip(`🃏 三星秘藏单卡：「${getCardByNumber(rewardResult.newlyGrantedBonusCard).name}」已收入行囊`, true);
      }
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
      setModalOpen(cutsceneModalEl, false);
      setModalOpen(dlgModalEl, false);
      setModalOpen(podsModalEl, false);
      setModalOpen(workshopModalEl, false);
      setModalOpen(arcadeModalEl, false);
      setModalOpen(starroadModalEl, false);
      setModalOpen(bagModalEl, false);

      battleUi.startCampaignStage(stage, playerDeck, (result: CampaignBattleResult) => {
        callbacks.showOverworld();
        if (result.won) {
          const clearRes = recordStageClear(
            stage,
            result.turns,
            result.playerCrowns,
            result.aiCrowns,
            result.stats,
          );
          const nextId = stage.isMasterTrial ? null : getNextStageId(stage.id);
          if (nextId) {
            const nextStage = getStageById(nextId);
            activeChapter = nextStage.chapter;
            selectedStageId = nextStage.id;
          } else if (!stage.isMasterTrial) {
            selectedStageId = stage.id;
          }
          syncProgressToEngine();
          renderAllOverworld();

          const finishVictory = () => {
            if (nextId) {
              focusMapCoord(stageMapCoord(getStageById(nextId)), Math.max(targetZoom, 1.55), 110);
              postToEngine({ channel: OVERWORLD_PORT_CHANNEL, kind: 'focus-stage', stageId: nextId, chapter: activeChapter });
            }
            renderAllOverworld();
          };

          const stageStory = STAGE_DIALOGUES[stage.id];
          const postLines = stageStory?.postVictory ?? [];
          const victorySlides = stageStory?.victoryCutscene ?? [];
          const runVictoryCutsceneThenFinish = () => {
            if (victorySlides.length > 0) {
              openCutscenePlayer(victorySlides, finishVictory);
            } else {
              finishVictory();
            }
          };

          if (postLines.length > 0) {
            openDialogueTheater(postLines, runVictoryCutsceneThenFinish, clearRes);
          } else {
            showToast(`🏆 试炼大捷！获得 +${clearRes.earnedAmber} 晶化琥珀 (${'★'.repeat(clearRes.stars)})`);
            runVictoryCutsceneThenFinish();
          }
        } else {
          syncProgressToEngine();
          renderAllOverworld();
        }
      });
    };

    if (skipPreDialogue) {
      runBattle();
      return;
    }

    const stageStory = STAGE_DIALOGUES[stage.id];
    const openingSlides = stageStory?.openingCutscene ?? [];
    const preLines = stageStory?.preBattle ?? [];
    const runPreDialogueThenBattle = () => {
      if (preLines.length > 0) {
        openDialogueTheater(preLines, runBattle);
      } else {
        runBattle();
      }
    };

    if (openingSlides.length > 0) {
      openCutscenePlayer(openingSlides, runPreDialogueThenBattle);
    } else {
      runPreDialogueThenBattle();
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
          if (pod.unlockSource === 'shop') {
            lockLbl.append(
              doc.createTextNode(`工坊 ${pod.shopPrice}`),
              makeAmberIcon(),
              doc.createTextNode(pod.requiredStars ? ` · 需${pod.requiredStars}★` : ''),
            );
          } else {
            lockLbl.textContent = `通关 ${pod.unlockStageId ?? '主线'} 解锁`;
          }
          acts.append(lockLbl);
        }

        el.append(top, desc, acts);
        return el;
      });
      podsGridEl.replaceChildren(...cards);
    } else {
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
    shopSubtitleEl.replaceChildren(
      doc.createTextNode('「等价交换，童叟无欺！」· 当前持有 '),
      makeAmberIcon(),
      doc.createTextNode(` ${save.crystalAmber} 晶化琥珀`),
    );
    for (const btn of shopTabBtns) {
      btn.classList.toggle('active', btn.getAttribute('data-shop-tab') === shopModalTab);
    }
    shopRelicsView.hidden = shopModalTab !== 'relics';
    shopPodsView.hidden = shopModalTab !== 'pods';
    shopCrateView.hidden = shopModalTab !== 'crate';

    if (shopModalTab === 'relics') {
      const maxSlots = getMaxRelicSlots(save);
      const maxAwakened = getMaxAwakenedRelics(save);
      const awakenedIds = getAwakenedRelicIds(save);
      const hasAwaken = maxAwakened > 0;
      const awakenedLabel =
        awakenedIds.length > 0
          ? `${awakenedIds.map((id) => getRelicById(id).name).join(' + ')} (${awakenedIds.length}/${maxAwakened})`
          : `未铭刻 (0/${maxAwakened})`;
      shopRelicSlotsEl.textContent =
        `圣物槽位：${save.equippedRelicIds.length} / ${maxSlots}（2-3/5-3/7-3 各启 1 槽）  ｜  圣物觉醒：${hasAwaken ? awakenedLabel : '通关 6-3 解锁（125★可同时觉醒2件）'}`;

      const nodes = CAMPAIGN_RELICS.map((r) => {
        const owned = save.ownedRelicIds.includes(r.id);
        const equipped = save.equippedRelicIds.includes(r.id);
        const awakened = awakenedIds.includes(r.id);
        const relicUnlocked = isRelicUnlockedForShop(save, r);

        const card = doc.createElement('div');
        card.className =
          'ow-relic-card' +
          (equipped ? ' is-equipped' : '') +
          (!owned && !relicUnlocked ? ' is-locked' : '');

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
        chTag.textContent = `第${r.unlockChapter}章 (${r.unlockStageId}) · ${r.subtitle}`;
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
          if (!relicUnlocked) {
            const lockBtn = doc.createElement('button');
            lockBtn.type = 'button';
            lockBtn.className = 'ow-btn';
            lockBtn.disabled = true;
            lockBtn.textContent = `🔒 通关 ${r.unlockStageId} 解锁`;
            acts.append(lockBtn);
          } else {
            const buyBtn = doc.createElement('button');
            buyBtn.type = 'button';
            buyBtn.className = 'ow-btn ow-btn-gold';
            buyBtn.disabled = save.crystalAmber < r.price;
            buyBtn.setAttribute('data-buy-relic', r.id);
            buyBtn.textContent = `购买 (${r.price} 晶珀)`;
            acts.append(buyBtn);
          }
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
      const totalStars = getTotalCampaignStars(save);
      const shopPods = CAMPAIGN_PODS.filter((p) => p.unlockSource === 'shop' && p.shopPrice && p.shopPrice > 0);
      const nodes = shopPods.map((pod) => {
        const owned = save.unlockedPodIds.includes(pod.id);
        const unlockedForShop = isPodUnlockedForShop(save, pod);
        const reqStage = pod.unlockStageId;
        const reqStars = pod.requiredStars ?? 0;
        const card = doc.createElement('div');
        card.className = 'ow-pod-card' + (owned ? ' is-equipped' : '') + (!owned && !unlockedForShop ? ' is-locked' : '');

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
        tier.textContent = reqStage ? `${TIER_LABEL[pod.tier]} · ${reqStage}` : TIER_LABEL[pod.tier];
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
        } else if (!unlockedForShop) {
          const lockBtn = doc.createElement('button');
          lockBtn.type = 'button';
          lockBtn.className = 'ow-btn';
          lockBtn.disabled = true;
          if (reqStage && !save.clearedStages[reqStage]) {
            lockBtn.textContent =
              pod.tier === 'legendary' ? `🔒 通关终关 ${reqStage} 解锁` : `🔒 通关 ${reqStage} 解锁`;
          } else {
            lockBtn.textContent = `🔒 需 ${reqStars}★（当前 ${totalStars}★）`;
          }
          acts.append(lockBtn);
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
    const totalStars = getTotalCampaignStars(save);
    const minigames = ALL_CAMPAIGN_STAGES.filter(
      (s) => s.matchConfig.minigameId && s.matchConfig.minigameId !== 'puzzle-lethal',
    );
    const puzzles = ALL_CAMPAIGN_STAGES.filter((s) => s.kind === 'puzzle');

    const buildCards = (stages: readonly StageConfig[]) =>
      stages.map((st) => {
        const info = getLandmarkState(save, st);
        const unlocked = info.state !== 'locked';
        const rewSpec = getStageStarRewards(st);
        const card = doc.createElement('div');
        card.className = 'ow-arcade-card' + (!unlocked ? ' is-locked' : '');

        const top = doc.createElement('div');
        top.className = 'ow-card-top';
        const nm = doc.createElement('strong');
        nm.className = 'ow-card-name';
        nm.textContent = st.isMasterTrial ? st.name : `${st.id} ${st.name}`;
        const tag = doc.createElement('span');
        tag.className = 'ow-tier-tag';
        tag.textContent =
          info.stars > 0
            ? `${'★'.repeat(info.stars)}${'☆'.repeat(3 - info.stars)} 已通`
            : unlocked
            ? '可挑战'
            : st.requiredStars && totalStars < st.requiredStars
            ? `🔒 需 ${st.requiredStars}★`
            : '未解锁';
        top.append(nm, tag);

        const desc = doc.createElement('p');
        desc.className = 'ow-card-desc';
        desc.textContent = st.isMasterTrial
          ? `${st.summary}（★2：${getStageStarObjectives(st)[1].label} ｜ ★3：${getStageStarObjectives(st)[2].label}）`
          : `${st.ruleFocusTag} · ${st.subtitle}`;

        const acts = doc.createElement('div');
        acts.className = 'ow-card-actions';
        const rew = doc.createElement('span');
        rew.className = 'ow-tier-tag';
        if (info.stars >= 3) {
          rew.append(doc.createTextNode(`重玩 +${st.repeatRewardAmber}`), makeAmberIcon());
        } else {
          const cardNote = rewSpec.star3BonusCard ? ` +「${getCardByNumber(rewSpec.star3BonusCard).name}」` : '';
          rew.append(doc.createTextNode(`满三星 +${rewSpec.total3StarAmber}`), makeAmberIcon(), doc.createTextNode(cardNote));
        }
        const playBtn = doc.createElement('button');
        playBtn.type = 'button';
        playBtn.className = 'ow-btn ow-btn-gold';
        playBtn.disabled = !unlocked;
        playBtn.setAttribute('data-arcade-stage', st.id);
        playBtn.textContent = unlocked
          ? st.isMasterTrial
            ? '挑战宗师试炼'
            : '立即试炼'
          : st.requiredStars && totalStars < st.requiredStars
          ? `还差 ${st.requiredStars - totalStars} ★（${totalStars}/${st.requiredStars}★）`
          : `需先通 ${st.prereqStageId ?? '前置'}`;
        acts.append(rew, playBtn);

        card.append(top, desc, acts);
        return card;
      });

    arcadeTrialsEl.replaceChildren(...buildCards(MASTER_TRIAL_STAGES));
    arcadeMinigamesEl.replaceChildren(...buildCards(minigames));
    arcadePuzzlesEl.replaceChildren(...buildCards(puzzles));
  };

  /* ==================== Modal 4: Star Road & Full-Star Chapter Chests ==================== */
  const renderStarroadModal = () => {
    const save = loadCampaignSave();
    const totalStars = getTotalCampaignStars(save);
    const claimedMs = save.claimedStarMilestoneIds ?? [];
    const claimedCh = save.claimedChapterChestIds ?? [];

    starroadTotalEl.textContent = `★ 当前累计星辉：${totalStars} / ${MAX_MAIN_CAMPAIGN_STARS}`;
    const nextMs = STAR_MILESTONES.find((m) => totalStars < m.requiredStars);
    starroadNextEl.textContent = nextMs
      ? `距离下一阶「${nextMs.title}（${nextMs.requiredStars}★）」还差 ${nextMs.requiredStars - totalStars} ★`
      : '★ 已达成全部 156 ★ 传奇大满贯！';
    starroadFillEl.style.width = `${Math.min(100, (totalStars / MAX_MAIN_CAMPAIGN_STARS) * 100).toFixed(1)}%`;

    const msCards = STAR_MILESTONES.map((ms) => {
      const isClaimed = claimedMs.includes(ms.id);
      const isReady = !isClaimed && totalStars >= ms.requiredStars;
      const card = doc.createElement('div');
      card.className =
        'ow-starroad-card' +
        (isReady ? ' is-ready' : '') +
        (isClaimed ? ' is-claimed' : '');

      const top = doc.createElement('div');
      top.className = 'ow-card-top';
      const nm = doc.createElement('strong');
      nm.className = 'ow-card-name';
      nm.textContent = `${ms.requiredStars} ★ · ${ms.title}`;
      const tag = doc.createElement('span');
      tag.className = 'ow-tier-tag';
      tag.textContent = isClaimed ? '✓ 已领取' : isReady ? '✦ 可领取' : `${totalStars}/${ms.requiredStars} ★`;
      top.append(nm, tag);

      const perks: string[] = [`+${ms.rewardAmber} 晶珀`];
      if (ms.grantRelicId) perks.push(`圣物「${getRelicById(ms.grantRelicId).name}」`);
      if (ms.grantPodId) perks.push(`传奇「${getPodById(ms.grantPodId).name}」`);
      if (ms.grantCards && ms.grantCards.length > 0) {
        perks.push(`精选卡 ×${ms.grantCards.length}`);
      }
      if (ms.randomVaultDraws) perks.push(`盲匣随机卡 ×${ms.randomVaultDraws}`);
      if (ms.unlockDualRelicAwaken) perks.push('特权：双圣物同时觉醒');
      if (ms.unlockSandboxTuner) perks.push('特权：宗师满星荣耀');
      if (ms.unlockedPodNote) perks.push(ms.unlockedPodNote);

      const desc = doc.createElement('p');
      desc.className = 'ow-card-desc';
      desc.textContent = `${ms.subtitle} — 奖励：${perks.join(' ＋ ')}`;

      const acts = doc.createElement('div');
      acts.className = 'ow-card-actions';
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = isReady ? 'ow-btn ow-btn-gold' : 'ow-btn';
      btn.disabled = !isReady;
      btn.setAttribute('data-claim-milestone', ms.id);
      btn.textContent = isClaimed
        ? '✓ 已收入囊中'
        : isReady
        ? '★ 领取里程碑大奖'
        : `还差 ${ms.requiredStars - totalStars} ★`;
      acts.append(btn);

      card.append(top, desc, acts);
      return card;
    });
    starroadMilestonesEl.replaceChildren(...msCards);

    const chestCards = CHAPTER_STAR_CHESTS.map((ch) => {
      const earned = getChapterEarnedStars(save, ch.chapter);
      const isClaimed = claimedCh.includes(ch.chapter);
      const isReady = !isClaimed && earned >= ch.requiredChapterStars;
      const card = doc.createElement('div');
      card.className =
        'ow-starroad-card' +
        (isReady ? ' is-ready' : '') +
        (isClaimed ? ' is-claimed' : '');

      const top = doc.createElement('div');
      top.className = 'ow-card-top';
      const nm = doc.createElement('strong');
      nm.className = 'ow-card-name';
      nm.textContent = ch.title;
      const tag = doc.createElement('span');
      tag.className = 'ow-tier-tag';
      tag.textContent = `${earned}/${ch.requiredChapterStars} ★`;
      top.append(nm, tag);

      const cardNames = ch.grantCards.map((n) => `「${getCardByNumber(n).name}」`).join('、');
      const desc = doc.createElement('p');
      desc.className = 'ow-card-desc';
      desc.textContent = `本章全关满三星奖励：+${ch.rewardAmber} 晶珀 ＋ 本族稀有卡 ${cardNames}`;

      const acts = doc.createElement('div');
      acts.className = 'ow-card-actions';
      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className = isReady ? 'ow-btn ow-btn-gold' : 'ow-btn';
      btn.disabled = !isReady;
      btn.setAttribute('data-claim-chest', String(ch.chapter));
      btn.textContent = isClaimed
        ? '✓ 秘匣已开启'
        : isReady
        ? '★ 开启满星秘匣'
        : `还差 ${ch.requiredChapterStars - earned} ★ 满星`;
      acts.append(btn);

      card.append(top, desc, acts);
      return card;
    });
    starroadChestsEl.replaceChildren(...chestCards);
  };

  /* ==================== Modal 5: Player Backpack / Inventory ==================== */
  const CROWN_SHARD_SPECS: ReadonlyArray<{
    readonly houseId: HouseId;
    readonly name: string;
    readonly unlockStageId: string;
    readonly lockedHint: string;
    readonly ownedNote: string;
  }> = [
    { houseId: 'untamed', name: '狂兽碎片', unlockStageId: '1-7', lockedHint: '尚未收集 · 隐匿于翡翠林海深处', ownedNote: '已收入行囊 · 翡翠林海净化后托付' },
    { houseId: 'brobnar', name: '蛮族碎片', unlockStageId: '2-7', lockedHint: '尚未收集 · 传闻沉睡于碎岩熔谷', ownedNote: '已收入行囊 · 苍穹火山口龙焰重锻' },
    { houseId: 'logos', name: '逻机碎片', unlockStageId: '4-5', lockedHint: '尚未收集 · 传闻封存于量子学院', ownedNote: '已收入行囊 · 时空奇点由故友交还' },
    { houseId: 'mars', name: '火星碎片', unlockStageId: '5-7', lockedHint: '尚未收集 · 传闻坠落于赤星停泊港', ownedNote: '已收入行囊 · 自佐格旗舰主炮取回' },
    { houseId: 'dis', name: '冥府碎片', unlockStageId: '6-7', lockedHint: '尚未收集 · 传闻沉没于冥火断崖', ownedNote: '已收入行囊 · 自深渊王座夺回' },
    { houseId: 'shadows', name: '暗影碎片', unlockStageId: '7-7', lockedHint: '尚未收集 · 线索指向雾港黑市', ownedNote: '已收入行囊 · 历经波折终自云端夺回' },
    { houseId: 'sanctum', name: '圣堂碎片', unlockStageId: '8-3', lockedHint: '尚未收集 · 传闻供奉于云端圣殿极巅', ownedNote: '已收入行囊 · 熔炉尖塔绝顶归位' },
  ];

  const STORY_KEY_ITEMS: ReadonlyArray<{
    readonly stageId: string;
    readonly title: string;
    readonly desc: string;
  }> = [
    { stageId: '1-1', title: '暗金弧形残片（胸口底座）', desc: '你苏醒时嵌在衣领下的神秘残片，会随七大势力本源碎片产生共鸣。' },
    { stageId: '1-4', title: '穿越自助机 · 备用相位环', desc: '在翡翠藏库最底层翻出的黄铜电容，刻着「致未来的我」的潦草字迹。' },
    { stageId: '3-7', title: '逻机地下专列钥匙 & 圣堂加密铜盘', desc: '老布鲁诺交出的地底铁轨钥匙，附带圣堂追杀「破表先生」的截获密电。' },
    { stageId: '5-3', title: '圣堂欺诈录音 & 星轨跃迁电容', desc: '星盟「量子号」黑匣里的欺诈铁证，以及修复穿越自助机急需的跃迁元件。' },
    { stageId: '6-3', title: '凝时黑砂', desc: '自断链祭坛夺回的最后一块时空元件，助时间旅行者彻底补全穿越自助机。' },
  ];

  const renderBagModal = () => {
    const save = loadCampaignSave();
    const hasWorkshop = save.unlockedSystems.includes('amber-workshop');
    const hasTuner = save.unlockedSystems.includes('pod-tuner');

    bagAmberValEl.textContent = `晶化琥珀 × ${save.crystalAmber}`;
    bagAmberHintEl.textContent = hasWorkshop
      ? '【蝰蜳琥珀工坊】已开启！点击顶栏「蝰蜳工坊」即可消费晶化琥珀换购 14 件远古圣物、传奇势力舱与秘库盲匣。'
      : '每次通关与达成三星小目标都会获得晶化琥珀并安全存放在此。推进至第 2 章 2-3 开启【蝰蜳琥珀工坊】后，即可用它换购强力远古圣物与传奇势力舱！';

    // 7 Crown Shards rack (spoiler-free hints while uncollected!)
    const shardNodes = CROWN_SHARD_SPECS.map((sp) => {
      const owned = Boolean(save.clearedStages[sp.unlockStageId]);
      const card = doc.createElement('div');
      card.className = 'ow-bag-shard-card' + (owned ? ' is-owned' : '');
      const ico = doc.createElement('img');
      ico.className = 'ow-bag-shard-ico';
      ico.src = houseIconUrl(sp.houseId);
      ico.alt = sp.name;
      const meta = doc.createElement('div');
      meta.className = 'ow-bag-shard-meta';
      const title = doc.createElement('strong');
      title.textContent = owned ? `✓ ${sp.name}` : `🔒 ${sp.name}`;
      const sub = doc.createElement('span');
      sub.textContent = owned ? sp.ownedNote : sp.lockedHint;
      meta.append(title, sub);
      card.append(ico, meta);
      return card;
    });
    bagShardsEl.replaceChildren(...shardNodes);

    // Bonus single cards (3-star mastery / Star Road / Vault Crates)
    bagCardsHintEl.textContent = hasTuner
      ? `【单卡微调台】已开启（共收录 ${save.ownedBonusCards.length} 张秘藏/盲匣单卡），可在「势力舱库 → 单卡微调台」自由换入卡组！`
      : `通过精英/残局/首领 3★ 精通或【星冕之路】获得的稀有单卡会暂存于此（当前 ${save.ownedBonusCards.length} 张）。推进至第 4 章 4-3 解锁【单卡微调台】后即可自由编入你的势力舱！`;

    if (save.ownedBonusCards.length === 0) {
      const empty = doc.createElement('p');
      empty.className = 'ow-card-desc';
      empty.textContent = '暂未收录秘藏单卡——达成 8★ 星冕里程碑或精英/首领关 3★ 精通即可获得稀有单卡！';
      bagCardsEl.replaceChildren(empty);
    } else {
      const counts = new Map<string, number>();
      for (const n of save.ownedBonusCards) counts.set(n, (counts.get(n) ?? 0) + 1);
      const cardNodes = [...counts.entries()].map(([num, qty]) => {
        const c = getCardByNumber(num);
        const box = doc.createElement('div');
        box.className = 'ow-bag-card-item';
        const img = doc.createElement('img');
        img.src = cardArtUrl(num);
        img.alt = c.name;
        const nm = doc.createElement('strong');
        nm.textContent = qty > 1 ? `${c.name} ×${qty}` : c.name;
        const sub = doc.createElement('span');
        sub.textContent = `${c.house} · ${c.type}`;
        box.append(img, nm, sub);
        return box;
      });
      bagCardsEl.replaceChildren(...cardNodes);
    }

    // Owned Relics + Story Key Items
    const itemNodes: HTMLElement[] = [];
    const awakenedIds = getAwakenedRelicIds(save);
    for (const rid of save.ownedRelicIds) {
      try {
        const r = getRelicById(rid);
        const eq = save.equippedRelicIds.includes(rid);
        const aw = awakenedIds.includes(rid);
        const card = doc.createElement('div');
        card.className = 'ow-bag-item-card';
        const nm = doc.createElement('strong');
        nm.textContent = `${r.iconGlyph} 远古圣物：${r.name}${aw ? ' ✦觉醒' : ''}${eq ? '（已装备）' : ''}`;
        const desc = doc.createElement('span');
        desc.textContent = aw ? r.awakenedDescription : r.description;
        card.append(nm, desc);
        itemNodes.push(card);
      } catch {
        // ignore
      }
    }
    for (const ki of STORY_KEY_ITEMS) {
      if (ki.stageId === '1-1' || Boolean(save.clearedStages[ki.stageId])) {
        const card = doc.createElement('div');
        card.className = 'ow-bag-item-card';
        const nm = doc.createElement('strong');
        nm.textContent = `📜 旅途遗物：${ki.title}`;
        const desc = doc.createElement('span');
        desc.textContent = ki.desc;
        card.append(nm, desc);
        itemNodes.push(card);
      }
    }
    bagItemsEl.replaceChildren(...itemNodes);
  };

  const renderAllOverworld = () => {
    const save = loadCampaignSave();
    const prog = computeProgressSummary(save);
    renderTopBar(save, prog);
    renderWorldMap(save, prog.currentStageId);
    renderBottomRibbon(save);
    renderDrawer(save);
    if (!podsModalEl.hidden) renderPodsModal();
    if (!workshopModalEl.hidden) renderWorkshopModal();
    if (!arcadeModalEl.hidden) renderArcadeModal();
    if (!starroadModalEl.hidden) renderStarroadModal();
    if (!bagModalEl.hidden) renderBagModal();
  };

  /* ==================== Illustrated Map Pointer Drag, Wheel Zoom & Hover ==================== */
  mapViewportEl.addEventListener('pointerdown', (event) => {
    if (!event.isPrimary || event.button !== 0) return;
    isDragging = true;
    didDrag = false;
    dragPointerId = event.pointerId;
    dragStartX = event.clientX;
    dragStartY = event.clientY;
    dragOriginPanX = mapPanX;
    dragOriginPanY = mapPanY;
    mapViewportEl.classList.add('is-dragging');
  }, { signal: ui.signal });

  const endDrag = (event: PointerEvent) => {
    if (!isDragging || (dragPointerId !== null && event.pointerId !== dragPointerId)) return;
    isDragging = false;
    dragPointerId = null;
    mapViewportEl.classList.remove('is-dragging');
    if (didDrag) {
      suppressNextClick = true;
      setTimeout(() => {
        suppressNextClick = false;
      }, 40);
    }
  };

  mapViewportEl.addEventListener('pointermove', (event) => {
    if (!isDragging || (dragPointerId !== null && event.pointerId !== dragPointerId)) return;
    const dx = event.clientX - dragStartX;
    const dy = event.clientY - dragStartY;
    if (!didDrag && Math.hypot(dx, dy) > 5) {
      didDrag = true;
      mapViewportEl.setPointerCapture?.(event.pointerId);
      tooltipEl.hidden = true;
    }
    if (didDrag) {
      const clamped = clampPan(dragOriginPanX + dx, dragOriginPanY + dy, mapZoom);
      mapPanX = clamped.x;
      mapPanY = clamped.y;
      targetPanX = clamped.x;
      targetPanY = clamped.y;
      applyMapTransform();
    }
  }, { signal: ui.signal });

  mapViewportEl.addEventListener('pointerup', endDrag, { signal: ui.signal });
  mapViewportEl.addEventListener('pointercancel', endDrag, { signal: ui.signal });
  mapViewportEl.addEventListener('pointerleave', (event) => {
    if (isDragging) endDrag(event);
  }, { signal: ui.signal });

  mapViewportEl.addEventListener('wheel', (event) => {
    event.preventDefault();
    const factor = event.deltaY < 0 ? 1.14 : 1 / 1.14;
    const nextZoom = clamp(targetZoom * factor, MIN_MAP_ZOOM, MAX_MAP_ZOOM);
    if (Math.abs(nextZoom - targetZoom) < 0.001) return;

    const vpRect = mapViewportEl.getBoundingClientRect();
    const cx = event.clientX - (vpRect.left + vpRect.width * 0.5);
    const cy = event.clientY - (vpRect.top + vpRect.height * 0.5);
    const ratio = nextZoom / targetZoom;
    const nextPan = clampPan(
      cx - (cx - targetPanX) * ratio,
      cy - (cy - targetPanY) * ratio,
      nextZoom,
    );
    targetZoom = nextZoom;
    targetPanX = nextPan.x;
    targetPanY = nextPan.y;
  }, { passive: false, signal: ui.signal });

  mapNodesLayerEl.addEventListener('pointerover', (event) => {
    if (isDragging) return;
    const target = event.target instanceof Element ? event.target : null;
    const node = target?.closest<HTMLElement>('.ow-map-node');
    if (!node) return;
    const stageId = node.getAttribute('data-stage-id');
    if (!stageId) return;
    const rect = node.getBoundingClientRect();
    showHoverTooltipForStage(stageId, rect.left + rect.width * 0.5, rect.top);
  }, { signal: ui.signal });

  mapNodesLayerEl.addEventListener('focusin', (event) => {
    if (!(event.target instanceof HTMLElement) || !event.target.matches(':focus-visible')) return;
    const bounds = event.target.getBoundingClientRect();
    const viewport = mapViewportEl.getBoundingClientRect();
    if (bounds.left < viewport.left || bounds.right > viewport.right ||
        bounds.top < viewport.top + 56 || bounds.bottom > viewport.bottom - 65) {
      const id = event.target.dataset.stageId;
      if (id) focusMapCoord(stageMapCoord(getStageById(id)), targetZoom);
    }
  }, { signal: ui.signal });

  mapNodesLayerEl.addEventListener('pointerout', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const node = target?.closest<HTMLElement>('.ow-map-node');
    if (!node) return;
    const related = event.relatedTarget instanceof Element ? event.relatedTarget : null;
    if (related && node.contains(related)) return;
    tooltipEl.hidden = true;
  }, { signal: ui.signal });

  /* ==================== Click Delegation ==================== */
  screen.addEventListener('click', (event) => {
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    // Close meta modals when clicking backdrop
    if (
      target === podsModalEl ||
      target === workshopModalEl ||
      target === arcadeModalEl ||
      target === starroadModalEl ||
      target === bagModalEl
    ) {
      setModalOpen(podsModalEl, false);
      setModalOpen(workshopModalEl, false);
      setModalOpen(arcadeModalEl, false);
      setModalOpen(starroadModalEl, false);
      setModalOpen(bagModalEl, false);
      setModalOpen(bagModalEl, false);
      return;
    }

    const action = target.closest('[data-ui-action]')?.getAttribute('data-ui-action');

    // Illustrated Cutscene Player controls
    if (action === 'ow-cutscene-skip' && activeCutscene) {
      const done = activeCutscene.onComplete;
      activeCutscene = null;
      setModalOpen(cutsceneModalEl, false);
      done();
      return;
    }
    if (action === 'ow-cutscene-next' && activeCutscene) {
      activeCutscene.index += 1;
      renderCutsceneSlide();
      return;
    }
    if (activeCutscene && target.closest('.ow-cutscene-caption-box')) {
      activeCutscene.index += 1;
      renderCutsceneSlide();
      return;
    }

    // Comic Speech Bubble Dialogue controls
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

    // Map navigation
    if (action === 'ow-toggle-route') {
      showChapterRoute = !showChapterRoute;
      routeButton.setAttribute('aria-pressed', String(showChapterRoute));
      applyMapTransform();
      return;
    }
    if (action === 'ow-zoom-world') {
      resetWorldMapView();
      return;
    }
    if (action === 'ow-zoom-in') {
      const nextZoom = clamp(targetZoom + 0.25, MIN_MAP_ZOOM, MAX_MAP_ZOOM);
      const clamped = clampPan(targetPanX * (nextZoom / targetZoom), targetPanY * (nextZoom / targetZoom), nextZoom);
      targetZoom = nextZoom;
      targetPanX = clamped.x;
      targetPanY = clamped.y;
      return;
    }
    if (action === 'ow-zoom-out') {
      const nextZoom = clamp(targetZoom - 0.25, MIN_MAP_ZOOM, MAX_MAP_ZOOM);
      const clamped = clampPan(targetPanX * (nextZoom / targetZoom), targetPanY * (nextZoom / targetZoom), nextZoom);
      targetZoom = nextZoom;
      targetPanX = clamped.x;
      targetPanY = clamped.y;
      return;
    }

    if (action === 'ow-back-menu') {
      tooltipEl.hidden = true;
      drawerEl.hidden = true;
      callbacks.showMenu();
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
    if (action === 'ow-open-bag') {
      setModalOpen(bagModalEl, true);
      renderBagModal();
      return;
    }
    if (action === 'ow-open-starroad') {
      setModalOpen(starroadModalEl, true);
      renderStarroadModal();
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
      setModalOpen(starroadModalEl, false);
      setModalOpen(bagModalEl, false);
      setModalOpen(bagModalEl, false);
      renderAllOverworld();
      return;
    }
    if (action === 'ow-drawer-close') {
      selectedStageId = null;
      postToEngine({ channel: OVERWORLD_PORT_CHANNEL, kind: 'focus-stage', stageId: null, chapter: activeChapter });
      drawerEl.hidden = true;
      renderAllOverworld();
      return;
    }
    if (action === 'ow-sync-deck') {
      syncCurrentLoadoutToMyDecks();
      return;
    }
    if (action === 'ow-launch-stage' && selectedStageId) {
      const stage = getStageById(selectedStageId);
      const unlockInfo = getStageUnlockStatus(loadCampaignSave(), stage, ALL_CAMPAIGN_STAGES);
      if (!unlockInfo.unlocked) {
        showToast(unlockInfo.reason ?? '试炼尚未解锁');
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
      showToast('✨ 开启秘库盲匣，获得 3 张新单卡已收入微调台！');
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

    // Region biome emblem OR chapter ribbon pill click
    const chBtn = target.closest<HTMLButtonElement>('[data-chapter]');
    if (chBtn && !chBtn.hasAttribute('data-stage-id')) {
      const ch = Number(chBtn.getAttribute('data-chapter')) as CampaignChapterId;
      activeChapter = ch;
      if (selectedStageId) {
        selectedStageId = null;
        postToEngine({ channel: OVERWORLD_PORT_CHANNEL, kind: 'focus-stage', stageId: null, chapter: ch });
      }
      tooltipEl.hidden = true;
      focusMapCoord(chapterFocus(ch), ch === 7 ? 2.05 : 1.85);
      postToEngine({ channel: OVERWORLD_PORT_CHANNEL, kind: 'focus-chapter', chapter: ch });
      renderAllOverworld();
      return;
    }

    // Open a briefing by selecting the corresponding landmark.
    const stBtn = target.closest<HTMLButtonElement>('[data-stage-id]');
    if (stBtn) {
      const stageId = stBtn.getAttribute('data-stage-id')!;
      const st = getStageById(stageId);
      activeChapter = st.chapter;
      selectedStageId = stageId;
      tooltipEl.hidden = true;
      focusMapCoord(stageMapCoord(st), Math.max(targetZoom, 1.65), 115);
      postToEngine({ channel: OVERWORLD_PORT_CHANNEL, kind: 'focus-stage', stageId, chapter: activeChapter });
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
      const wasAwakened = getAwakenedRelicIds(loadCampaignSave()).includes(rid);
      const res = setAwakenedRelic(rid);
      if (!res.ok && res.reason) {
        showToast(res.reason);
      } else {
        showToast(
          wasAwakened
            ? `已解除「${getRelicById(rid).name}」的圣物觉醒铭刻`
            : `✦ 已为「${getRelicById(rid).name}」铭刻觉醒之力！`,
        );
      }
      renderAllOverworld();
      return;
    }
    const claimMsBtn = target.closest<HTMLButtonElement>('[data-claim-milestone]');
    if (claimMsBtn) {
      const res = claimStarMilestone(claimMsBtn.getAttribute('data-claim-milestone')!);
      if (!res.ok) {
        showToast(res.reason ?? '领取失败');
      } else {
        showToast(`★ 领取里程碑「${res.milestone?.title}」：+${res.totalAmberGained} 晶珀！`);
      }
      renderAllOverworld();
      return;
    }
    const claimChestBtn = target.closest<HTMLButtonElement>('[data-claim-chest]');
    if (claimChestBtn) {
      const ch = Number(claimChestBtn.getAttribute('data-claim-chest')) as CampaignChapterId;
      const res = claimChapterStarChest(ch);
      if (!res.ok) {
        showToast(res.reason ?? '开启失败');
      } else {
        showToast(`★ 开启「${res.chest?.title}」：+${res.chest?.rewardAmber} 晶珀与 3 张本族稀有单卡！`);
      }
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

  const cleanup = () => {
    disposed = true;
    stopFxLoop();
    visibilityObserver.disconnect();
    resizeObserver.disconnect();
    if (toastTimer !== null) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
  };

  ui.signal.addEventListener('abort', cleanup, { once: true });

  return {
    open() {
      const save = loadCampaignSave();
      const prog = computeProgressSummary(save);
      const frontier = getStageById(prog.currentStageId);
      activeChapter = frontier.chapter;
      selectedStageId = null;
      tooltipEl.hidden = true;
      activeCutscene = null;
      activeDialogue = null;
      setModalOpen(cutsceneModalEl, false);
      setModalOpen(dlgModalEl, false);
      setModalOpen(podsModalEl, false);
      setModalOpen(workshopModalEl, false);
      setModalOpen(arcadeModalEl, false);
      setModalOpen(starroadModalEl, false);
      setModalOpen(bagModalEl, false);
      mapZoom = MIN_MAP_ZOOM;
      targetZoom = MIN_MAP_ZOOM;
      mapPanX = 0;
      mapPanY = 0;
      targetPanX = 0;
      targetPanY = 0;
      syncProgressToEngine();
      postToEngine({ channel: OVERWORLD_PORT_CHANNEL, kind: 'focus-stage', stageId: selectedStageId, chapter: activeChapter });
      renderAllOverworld();
      applyMapTransform();
      syncFxLoop();
    },
    refresh() {
      renderAllOverworld();
      syncFxLoop();
    },
    dispose() {
      cleanup();
    },
  };
}
