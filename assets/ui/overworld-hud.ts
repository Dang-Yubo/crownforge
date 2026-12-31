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
import { KEYFORGE_HOUSES, type CardTypeZh, type HouseId } from '../shared/keyforge-cards.ts';
import { getCardBundle } from '../shared/card-bundles.ts';
import { cardTier, rarityLabel, TIER_SYMBOL, type CardTier } from '../shared/card-rarity.ts';
import { describeBossCoreCreatures, HOUSE_NAMES_ZH } from '../game/battle-engine.ts';
import {
  ALL_CAMPAIGN_STAGES,
  buildPlayerArchonDeckForStage,
  buyPod,
  buyRelic,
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
  getRelicAwakenPrice,
  getRelicById,
  getStageById,
  getStageLoadoutMode,
  getStageStarObjectives,
  getStageStarRewards,
  getStagesByChapter,
  getStageUnlockStatus,
  getTotalCampaignStars,
  getVaultMastery,
  VAULT_CRATE_PRICE,
  getTunerAvailableCardCaps,
  isPodUnlockedForShop,
  isRelicAwakeningUnlocked,
  isRelicUnlockedForShop,
  isStageUnlocked,
  loadCampaignSave,
  MASTER_TRIAL_STAGES,
  MAX_MAIN_CAMPAIGN_STARS,
  recordStageClear,
  resolvePodCards,
  saveCustomPodCards,
  setActiveLoadoutPods,
  setAwakenedRelic,
  STAGE_DIALOGUES,
  STAR_MILESTONES,
  toggleEquipRelic,
  validateTunerCardOwnership,
  type StageClearResult,
} from '../game/campaign/index.ts';
import { saveOrUpdateDeck } from '../game/deck-storage.ts';
import {
  canAddPodCard,
  editPodCard,
  getCardByNumber,
  validateHousePod,
  type ArchonDeck,
} from '../game/decks.ts';
import type { BattleUiController, CampaignBattleResult } from './battle-ui.ts';
import type { DecklistModalController } from './decklist-modal.ts';
import { installOverworldUnlockTour } from './overworld-unlock-tour.ts';
import { installCardOverflow } from './card-overflow.ts';
import { installVaultCrate } from './vault-crate.ts';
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
  'arcade-hall': '星冕试炼馆（专属悬赏与宗师试炼）',
  'pod-tuner': `单卡微调台 + ${VAULT_CRATE_PRICE} 晶珀五选三盲匣`,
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
  readonly caption?: string;
  /** Percentages [site x, site y, label x, label y]. Align bottom center to top center by default. */
  readonly labelAnchor?: readonly number[];
  readonly compactLabelAnchor?: readonly number[];
  /** Horizontal placement within a site with another landmark immediately above it. */
  readonly pennantX?: number;
}
const ATLAS_SITES: Readonly<Record<string, AtlasSite>> = layout.stages;
const ATLAS_REGION_TITLES: Readonly<Record<CampaignChapterId, string>> = {
  1: '巨树林海', 2: '怒焰雪脊', 3: '暮影黑港', 4: '逻机环城',
  5: '赤星基地', 6: '冥府深渊', 7: '云上圣堂', 8: '熔炉尖塔',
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
  const enemyPortraitEl = part<HTMLImageElement>('ow-enemy-portrait');
  const enemyNameEl = part<HTMLElement>('ow-enemy-name');
  const enemyTitleEl = part<HTMLElement>('ow-enemy-title');
  const enemyHousesEl = part<HTMLElement>('ow-enemy-houses');
  const drawerRuleEl = part<HTMLElement>('ow-drawer-rule');
  const drawerRecordEl = part<HTMLElement>('ow-drawer-record');
  const drawerStarGoalsEl = part<HTMLElement>('ow-drawer-star-goals');
  const drawerRewardsTotalEl = part<HTMLElement>('ow-drawer-rewards-total');
  const drawerBountyTrackEl = part<HTMLElement>('ow-drawer-bounty-track');
  const drawerRewardsEl = part<HTMLElement>('ow-drawer-rewards');
  const drawerLoadoutEl = part<HTMLElement>('ow-drawer-loadout');
  const drawerFixedDeckEl = part<HTMLElement>('ow-drawer-fixed-deck');
  const drawerFixedHousesEl = part<HTMLElement>('ow-drawer-fixed-houses');
  const drawerFixedNoteEl = part<HTMLElement>('ow-drawer-fixed-note');
  const drawerLoadoutLabelEl = part<HTMLElement>('ow-drawer-loadout-label');
  const drawerSyncBtnEl = part<HTMLButtonElement>('ow-drawer-sync-btn');
  const drawerSlotsEl = part<HTMLElement>('ow-drawer-slots');
  const drawerHouseTabsEl = part<HTMLElement>('ow-drawer-house-tabs');
  const drawerPodPoolEl = part<HTMLElement>('ow-drawer-pod-pool');
  const podHoverListEl = part<HTMLElement>('ow-pod-hover-list');
  const phlHouseEl = part<HTMLImageElement>('ow-phl-house');
  const phlTitleEl = part<HTMLElement>('ow-phl-title');
  const phlCountEl = part<HTMLElement>('ow-phl-count');
  const phlCardsEl = part<HTMLElement>('ow-phl-cards');
  const phlFooterEl = part<HTMLElement>('ow-phl-footer');
  const podHoverCardEl = part<HTMLElement>('ow-pod-hover-card');
  const phcImgEl = part<HTMLImageElement>('ow-phc-img');
  const phcNameEl = part<HTMLElement>('ow-phc-name');
  const relicHoverTipEl = part<HTMLElement>('ow-relic-hover-tip');
  const rhtGlyphEl = part<HTMLElement>('ow-rht-glyph');
  const rhtNameEl = part<HTMLElement>('ow-rht-name');
  const rhtDescEl = part<HTMLElement>('ow-rht-desc');
  const rhtAwakenEl = part<HTMLElement>('ow-rht-awaken');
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
  const tunerHouseBarEl = part<HTMLElement>('ow-tuner-house-bar');
  const tunerPodStripEl = part<HTMLElement>('ow-tuner-pod-strip');
  const tunerStatusEl = part<HTMLElement>('ow-tuner-status');
  const tunerStatusTextEl = part<HTMLElement>('ow-tuner-status-text');
  const tunerCurrentEl = part<HTMLElement>('ow-tuner-current');
  const tunerCandidatesEl = part<HTMLElement>('ow-tuner-candidates');
  const tunerCandCountEl = part<HTMLElement>('ow-tuner-cand-count');
  const tunerRarityFilterBtns = [...part<HTMLElement>('ow-tuner-rarity-filters').querySelectorAll<HTMLButtonElement>('[data-tuner-rarity]')];
  const tunerTypeFilterBtns = [...part<HTMLElement>('ow-tuner-type-filters').querySelectorAll<HTMLButtonElement>('[data-tuner-type]')];
  const tunerPreviewImgEl = part<HTMLImageElement>('ow-tuner-preview-img');
  const tunerPreviewNameEl = part<HTMLElement>('ow-tuner-preview-name');
  const tunerPreviewSubEl = part<HTMLElement>('ow-tuner-preview-sub');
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

  // Modal 3: Star Trials Hall (Exclusive Non-Main-Story Bounty & Master Trials)
  const arcadeModalEl = part<HTMLElement>('ow-arcade-modal');
  const arcadeTrialsEl = part<HTMLElement>('ow-arcade-trials');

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

  // Modal 6: Enemy Intel & Full Decklist
  const enemyIntelModalEl = part<HTMLElement>('ow-enemy-intel-modal');
  const eiBustEl = part<HTMLImageElement>('ow-ei-bust');
  const eiNameEl = part<HTMLElement>('ow-ei-name');
  const eiMetaEl = part<HTMLElement>('ow-ei-meta');
  const eiHousesEl = part<HTMLElement>('ow-ei-houses');
  const eiStatsEl = part<HTMLElement>('ow-ei-stats');
  const eiBuffsEl = part<HTMLElement>('ow-ei-buffs');
  const eiPhasesEl = part<HTMLElement>('ow-ei-phases');
  const eiDeckColsEl = part<HTMLElement>('ow-ei-deck-cols');
  const eiPreviewImgEl = part<HTMLImageElement>('ow-ei-preview-img');
  const eiPreviewNameEl = part<HTMLElement>('ow-ei-preview-name');
  const eiPreviewSubEl = part<HTMLElement>('ow-ei-preview-sub');
  const eiHoverTipEl = part<HTMLElement>('ow-ei-hover-tip');
  const eiHtTitleEl = part<HTMLElement>('ow-ei-ht-title');
  const eiHtTagEl = part<HTMLElement>('ow-ei-ht-tag');
  const eiHtDescEl = part<HTMLElement>('ow-ei-ht-desc');
  const eiHtQuoteEl = part<HTMLElement>('ow-ei-ht-quote');
  const eiWellEl = enemyIntelModalEl.querySelector<HTMLElement>('.ow-ei-well')!;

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
  let tunerHouse: HouseId = 'logos';
  let tunerPodId: string = 'pod-logos-scout';
  let tunerDraftCards: string[] = [];
  let tunerPreviewCardNum: string | null = null;
  let tunerRarityFilter: 'all' | CardTier = 'all';
  let tunerTypeFilter: 'all' | CardTypeZh = 'all';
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

  const showOverflow = installCardOverflow(part<HTMLElement>('ow-overflow'), ui.signal, cardArtUrl, makeAmberIcon);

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
    // Space between sites depends on the rendered atlas, including letterboxing and zoom.
    const atlasWidth = baseW * mapZoom;
    const compact = atlasWidth < 1650;
    const labelScale = clamp(atlasWidth / (compact ? 760 : 2000), .8, 1);
    mapNodesLayerEl.classList.toggle('is-compact', compact);
    mapNodesLayerEl.style.setProperty('--ow-inscription-scale', (labelScale / mapZoom).toFixed(4));
    mapZoomValEl.textContent = `${Math.round(mapZoom * 100)}%`;

    const showRegions = mapZoom < REGION_BANNER_HIDE_ZOOM;
    // In chapter view, leave room between the flag and neighboring inscriptions.
    const pennantScale = showRegions ? 1 : clamp(atlasWidth / 2250, .45, 1);
    mapNodesLayerEl.style.setProperty('--ow-pennant-scale', (pennantScale / mapZoom).toFixed(4));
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
      const status = info.stars ? `${info.stars} 星` : info.state === 'locked' ? '未解锁' : '可挑战';
      btn.setAttribute('aria-label', `${stage.id} ${site.site} · ${stage.name} · ${status}`);
      btn.setAttribute('data-chapter', String(stage.chapter));
      btn.style.left = `${coord.x}%`;
      btn.style.top = `${coord.y}%`;
      btn.style.width = `${bounds[2]}%`;
      btn.style.height = `${bounds[3]}%`;

      if (isFrontier) {
        const marker = doc.createElement('span');
        marker.className = 'ow-frontier-marker';
        if (site.pennantX !== undefined) marker.style.left = `${site.pennantX}%`;
        const pennant = doc.createElement('img');
        pennant.className = 'ow-frontier-pennant';
        pennant.src = pennantUrl;
        pennant.alt = '';
        pennant.draggable = false;
        marker.append(pennant);
        btn.append(marker);
      }
      const label = doc.createElement('span');
      label.className = 'ow-node-label';
      label.setAttribute('aria-hidden', 'true');
      for (const [prefix, anchor] of [['--ow', site.labelAnchor], ['--ow-compact', site.compactLabelAnchor]] as const) {
        if (!anchor) continue;
        const [x, y, alignX, alignY] = anchor;
        label.style.setProperty(`${prefix}-site-x`, `${x}%`);
        label.style.setProperty(`${prefix}-site-y`, `${y}%`);
        label.style.setProperty(`${prefix}-label-x`, `${alignX}%`);
        label.style.setProperty(`${prefix}-label-y`, `${alignY}%`);
      }
      const heading = doc.createElement('span');
      heading.className = 'ow-node-heading';
      const seal = doc.createElement('span');
      seal.className = 'ow-node-seal';
      seal.textContent = String(stage.indexInChapter);
      const placeName = doc.createElement('span');
      placeName.className = 'ow-node-name';
      placeName.textContent = site.caption ?? site.site;
      heading.append(seal, placeName);
      label.append(heading);
      if (info.stars) {
        const stars = doc.createElement('span');
        stars.className = 'ow-node-stars';
        for (let i = 0; i < info.stars; i++) stars.append(doc.createElement('i'));
        label.append(stars);
      }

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
        info.stars
          ? '★'.repeat(info.stars)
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

  let drawerSelectedHouse: HouseId | null = null;
  let pinnedPodId: string | null = null;
  let pinnedPodAnchorEl: HTMLElement | null = null;

  const hidePodHoverPreviews = () => {
    pinnedPodId = null;
    pinnedPodAnchorEl = null;
    podHoverListEl.hidden = true;
    podHoverCardEl.hidden = true;
    relicHoverTipEl.hidden = true;
    for (const el of drawerEl.querySelectorAll<HTMLElement>('.is-inspecting')) {
      el.classList.remove('is-inspecting');
    }
  };

  const CARD_TYPE_ORDER: Readonly<Record<string, number>> = {
    生物: 0,
    神器: 1,
    行动: 2,
    升级: 3,
  };

  const refreshPinnedPodFooter = (save: CampaignSaveState, pod: HousePod) => {
    const unlocked = save.unlockedPodIds.includes(pod.id);
    const activeStage = selectedStageId ? getStageById(selectedStageId) : null;
    const slotCap = activeStage && getStageLoadoutMode(activeStage) === '2-pod' ? 2 : 3;
    const effectiveIds = save.activeLoadoutPodIds.slice(0, slotCap);
    const isEquipped = effectiveIds.includes(pod.id);
    const sameHouseEquipped = effectiveIds.some((id) => {
      try {
        return id !== pod.id && getPodById(id).houseId === pod.houseId;
      } catch {
        return false;
      }
    });

    if (!unlocked) {
      const note = doc.createElement('span');
      note.className = 'ow-phl-shop-note';
      note.textContent =
        pod.unlockSource === 'shop' && pod.shopPrice
          ? `通关 ${pod.unlockStageId ?? ''} 后于工坊 ${pod.shopPrice} 晶珀解锁`
          : `通关 ${pod.unlockStageId ?? '主线'} 直接解锁`;
      phlFooterEl.replaceChildren(note);
      return;
    }

    const eqBtn = doc.createElement('button');
    eqBtn.type = 'button';
    eqBtn.className = 'ow-phl-equip-btn' + (isEquipped ? ' is-equipped' : '');
    eqBtn.setAttribute('data-pod-id', pod.id);
    eqBtn.textContent = isEquipped
      ? '✓ 已编入出战（点击卸下）'
      : sameHouseEquipped
        ? '⇄ 替换同势力出战'
        : '⚡ 设为出战编组';
    phlFooterEl.replaceChildren(eqBtn);
  };

  const openPodCardListPopover = (podId: string, anchorEl: HTMLElement) => {
    relicHoverTipEl.hidden = true;
    const save = loadCampaignSave();
    let pod: HousePod;
    try {
      pod = getPodById(podId);
    } catch {
      return;
    }
    pinnedPodId = pod.id;
    pinnedPodAnchorEl = anchorEl;

    for (const el of drawerEl.querySelectorAll<HTMLElement>('.is-inspecting')) {
      el.classList.remove('is-inspecting');
    }
    anchorEl.classList.add('is-inspecting');

    const cardNums = resolvePodCards(save, pod);
    const hasCustom = cardNums !== pod.cards;

    phlHouseEl.src = houseIconUrl(pod.houseId);
    phlHouseEl.alt = HOUSE_NAMES_ZH[pod.houseId];
    phlTitleEl.textContent = pod.name.replace(/^[^·]+·\s*/, '');
    phlCountEl.textContent = hasCustom ? '12 张·微调' : '12 张';

    const counts = new Map<string, number>();
    for (const num of cardNums) counts.set(num, (counts.get(num) ?? 0) + 1);
    const uniqueCards = [...counts.entries()]
      .map(([num, qty]) => ({ card: getCardByNumber(num), qty }))
      .sort((a, b) => {
        const ta = CARD_TYPE_ORDER[a.card.type] ?? 9;
        const tb = CARD_TYPE_ORDER[b.card.type] ?? 9;
        if (ta !== tb) return ta - tb;
        return a.card.number.localeCompare(b.card.number);
      });

    const rows = uniqueCards.map(({ card, qty }) => {
      const row = doc.createElement('div');
      row.className = 'ow-phl-row';
      row.setAttribute('data-hover-card', card.number);

      const left = doc.createElement('div');
      left.className = 'ow-phl-row-left';
      const typeTag = doc.createElement('span');
      typeTag.className = 'ow-phl-type';
      typeTag.textContent = card.type.slice(0, 1);
      const nm = doc.createElement('span');
      nm.className = 'ow-phl-name';
      nm.textContent = card.name;
      left.append(typeTag, nm);

      const meta = doc.createElement('span');
      meta.className = 'ow-phl-meta';
      const parts: string[] = [];
      if (qty > 1) parts.push(`×${qty}`);
      if (card.amber > 0) parts.push(`+${card.amber}珀`);
      meta.textContent = parts.join(' ');

      row.append(left, meta);
      return row;
    });
    phlCardsEl.replaceChildren(...rows);
    refreshPinnedPodFooter(save, pod);
    podHoverCardEl.hidden = true;
    podHoverListEl.hidden = false;

    const screenRect = screen.getBoundingClientRect();
    const drawerRect = drawerEl.getBoundingClientRect();
    const anchorRect = anchorEl.getBoundingClientRect();
    const listRect = podHoverListEl.getBoundingClientRect();
    const listW = listRect.width || 236;
    const listH = listRect.height || 360;

    const leftPx = Math.max(12, drawerRect.left - screenRect.left - listW - 10);
    const idealTop = anchorRect.top - screenRect.top - 50;
    const topPx = Math.max(66, Math.min(screenRect.height - listH - 58, idealTop));
    podHoverListEl.style.left = `${Math.round(leftPx)}px`;
    podHoverListEl.style.top = `${Math.round(topPx)}px`;
  };

  const openCardFacePopover = (cardNumber: string, anchorEl: HTMLElement, alignLeftOfDrawer = false) => {
    const card = getCardByNumber(cardNumber);
    for (const r of phlCardsEl.querySelectorAll<HTMLElement>('.ow-phl-row.is-hovered')) {
      r.classList.remove('is-hovered');
    }
    if (anchorEl.classList.contains('ow-phl-row')) anchorEl.classList.add('is-hovered');

    phcImgEl.src = cardArtUrl(cardNumber);
    phcImgEl.alt = card.name;
    phcNameEl.textContent = `${card.name} · ${card.house} ${card.type}`;
    podHoverCardEl.hidden = false;

    const screenRect = screen.getBoundingClientRect();
    const refRect = alignLeftOfDrawer ? drawerEl.getBoundingClientRect() : podHoverListEl.getBoundingClientRect();
    const rowRect = anchorEl.getBoundingClientRect();
    const cardW = 248;
    const cardH = podHoverCardEl.getBoundingClientRect().height || 360;

    const leftPx = Math.max(12, refRect.left - screenRect.left - cardW - 10);
    const idealTop = rowRect.top + rowRect.height / 2 - screenRect.top - cardH / 2;
    const topPx = Math.max(64, Math.min(screenRect.height - cardH - 56, idealTop));
    podHoverCardEl.style.left = `${Math.round(leftPx)}px`;
    podHoverCardEl.style.top = `${Math.round(topPx)}px`;
  };

  const openRelicHoverTip = (relicId: string, anchorEl: HTMLElement) => {
    let relic;
    try {
      relic = getRelicById(relicId);
    } catch {
      return;
    }
    rhtGlyphEl.textContent = relic.iconGlyph;
    rhtNameEl.textContent = `${relic.name} · ${relic.price} 晶珀`;
    rhtDescEl.textContent = relic.description;
    rhtAwakenEl.textContent = `✦ 觉醒效果：${relic.awakenedDescription}`;
    relicHoverTipEl.hidden = false;

    const screenRect = screen.getBoundingClientRect();
    const drawerRect = drawerEl.getBoundingClientRect();
    const anchorRect = anchorEl.getBoundingClientRect();
    const tipW = relicHoverTipEl.getBoundingClientRect().width || 268;
    const tipH = relicHoverTipEl.getBoundingClientRect().height || 150;
    const leftPx = Math.max(12, drawerRect.left - screenRect.left - tipW - 10);
    const idealTop = anchorRect.top + anchorRect.height / 2 - screenRect.top - tipH / 2;
    const topPx = Math.max(66, Math.min(screenRect.height - tipH - 58, idealTop));
    relicHoverTipEl.style.left = `${Math.round(leftPx)}px`;
    relicHoverTipEl.style.top = `${Math.round(topPx)}px`;
  };

  const toggleQuickPodInLoadout = (podId: string) => {
    const save = loadCampaignSave();
    if (!save.unlockedPodIds.includes(podId)) return;
    const pod = getPodById(podId);
    const activeStage = selectedStageId ? getStageById(selectedStageId) : null;
    const activeSlotCap = activeStage && getStageLoadoutMode(activeStage) === '2-pod' ? 2 : 3;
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
      } else if (current.length < activeSlotCap) {
        current.push(podId);
      } else if (activeSlotCap === 2) {
        current[1] = podId;
      } else {
        current[2] = podId;
      }
    }
    const res = setActiveLoadoutPods(current);
    if (!res.ok && res.reason) showToast(res.reason);
    renderAllOverworld();
    if (pinnedPodId && !podHoverListEl.hidden) {
      try {
        refreshPinnedPodFooter(loadCampaignSave(), getPodById(pinnedPodId));
      } catch {
        // ignore
      }
    }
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

    const rec = save.clearedStages[stage.id];
    if (rec) {
      drawerRecordEl.hidden = false;
      drawerRecordEl.textContent = `✓ 已通关（${'★'.repeat(rec.stars)}${'☆'.repeat(3 - rec.stars)} · 最快 ${rec.bestTurns} 回合 · 累计通关 ${rec.clears} 次）`;
    } else {
      drawerRecordEl.hidden = true;
    }

    // 3-Star Challenge Objectives (clean 3 numbered rows — star bounty tiers unified inside 试炼战利品 below!)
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
    drawerStarGoalsEl.replaceChildren(...goalRows);

    // Unified Forged-Gold Treasure Showcase (试炼战利品): 3-Tier Star Bounty Track + Interactive Visual Loot Cards
    drawerRewardsTotalEl.replaceChildren(
      doc.createTextNode(
        rec
          ? `重玩保底 +${stage.repeatRewardAmber}`
          : `满星总赏 +${rewSpec.total3StarAmber}`,
      ),
      makeAmberIcon(),
    );

    const tierDefs: ReadonlyArray<{ readonly star: 1 | 2 | 3; readonly amber: number; readonly cardNum?: string }> = [
      { star: 1, amber: rewSpec.star1Amber },
      { star: 2, amber: rewSpec.star2Amber },
      { star: 3, amber: rewSpec.star3Amber, cardNum: rewSpec.star3BonusCard },
    ];
    const bountyNodes = tierDefs.map((td) => {
      const reached = claimedStars >= td.star;
      const node = doc.createElement('div');
      node.className = 'ow-bounty-node' + (reached ? ' is-claimed' : '');

      const starTag = doc.createElement('span');
      starTag.className = 'ow-bounty-star';
      starTag.textContent = reached ? `${td.star}★ ✓` : `${td.star}★`;

      const val = doc.createElement('span');
      val.className = 'ow-bounty-val';
      val.append(doc.createTextNode(`+${td.amber}`), makeAmberIcon());
      node.append(starTag, val);

      if (td.cardNum) {
        const bonusCard = getCardByNumber(td.cardNum);
        const cardBtn = doc.createElement('button');
        cardBtn.type = 'button';
        cardBtn.className = 'ow-bounty-card-chip';
        cardBtn.setAttribute('data-bounty-card', td.cardNum);
        const thumb = doc.createElement('img');
        thumb.className = 'ow-bounty-card-thumb';
        thumb.src = cardArtUrl(td.cardNum);
        thumb.alt = bonusCard.name;
        const nm = doc.createElement('span');
        nm.className = 'ow-bounty-card-name';
        nm.textContent = bonusCard.name;
        cardBtn.append(thumb, nm);
        node.append(cardBtn);
      }

      return node;
    });
    drawerBountyTrackEl.replaceChildren(...bountyNodes);

    const lootCards: HTMLElement[] = [];
    const buildPodLootCard = (pod: HousePod, kickerText: string): HTMLElement => {
      const card = doc.createElement('button');
      card.type = 'button';
      card.className =
        'ow-loot-card' +
        (pod.tier === 'legendary' ? ' is-legendary' : pod.tier === 'advanced' ? ' is-advanced' : '');
      card.setAttribute('data-loot-pod-inspect', pod.id);

      const orb = doc.createElement('span');
      orb.className = 'ow-loot-icon-orb';
      const ico = doc.createElement('img');
      ico.src = houseIconUrl(pod.houseId);
      ico.alt = HOUSE_NAMES_ZH[pod.houseId];
      orb.append(ico);

      const body = doc.createElement('span');
      body.className = 'ow-loot-body';
      const kicker = doc.createElement('span');
      kicker.className = 'ow-loot-kicker';
      kicker.textContent = kickerText;
      const title = doc.createElement('strong');
      title.className = 'ow-loot-title';
      title.textContent = pod.name;
      body.append(kicker, title);

      card.append(orb, body);
      return card;
    };

    if (stage.unlockPodId) {
      try {
        const pod = getPodById(stage.unlockPodId);
        lootCards.push(buildPodLootCard(pod, '首通直领 · 势力舱'));
      } catch {
        // ignore
      }
    }
    for (const shopPod of CAMPAIGN_PODS) {
      if (shopPod.unlockSource === 'shop' && shopPod.unlockStageId === stage.id) {
        lootCards.push(
          buildPodLootCard(
            shopPod,
            `工坊解锁 · ${TIER_LABEL[shopPod.tier]}势力舱`,
          ),
        );
      }
    }
    for (const shopRelic of CAMPAIGN_RELICS) {
      if (shopRelic.unlockStageId === stage.id) {
        const card = doc.createElement('div');
        card.className = 'ow-loot-card is-relic';
        card.setAttribute('data-loot-relic-tip', shopRelic.id);

        const orb = doc.createElement('span');
        orb.className = 'ow-loot-icon-orb';
        orb.textContent = shopRelic.iconGlyph;

        const body = doc.createElement('span');
        body.className = 'ow-loot-body';
        const kicker = doc.createElement('span');
        kicker.className = 'ow-loot-kicker';
        kicker.textContent = `工坊解锁 · 远古圣物 (${shopRelic.price} 晶珀)`;
        const title = doc.createElement('strong');
        title.className = 'ow-loot-title';
        title.textContent = shopRelic.name;
        body.append(kicker, title);

        card.append(orb, body);
        lootCards.push(card);
      }
    }
    if (stage.unlockSystem) {
      const card = doc.createElement('div');
      card.className = 'ow-loot-card is-system';

      const orb = doc.createElement('span');
      orb.className = 'ow-loot-icon-orb';
      orb.textContent = '✦';

      const body = doc.createElement('span');
      body.className = 'ow-loot-body';
      const kicker = doc.createElement('span');
      kicker.className = 'ow-loot-kicker';
      kicker.textContent = '新系统启封';
      const title = doc.createElement('strong');
      title.className = 'ow-loot-title';
      title.textContent = SYSTEM_UNLOCK_LABEL[stage.unlockSystem];
      body.append(kicker, title);

      card.append(orb, body);
      lootCards.push(card);
    }
    drawerRewardsEl.replaceChildren(...lootCards);

    // Inline Pod Quick Picker for customizable 2-pod (1-7 / 2-1) and 3-pod (2-2+) stages
    const loadoutMode = getStageLoadoutMode(stage);
    const showLoadout = loadoutMode !== 'fixed';
    drawerLoadoutEl.hidden = !showLoadout;
    drawerFixedDeckEl.hidden = showLoadout;
    if (!showLoadout) {
      hidePodHoverPreviews();
      const fixedDeck = buildPlayerArchonDeckForStage(save, stage);
      const fixedHouses = fixedDeck.houses.map((h) => {
        const badge = doc.createElement('span');
        badge.className = 'ow-fixed-house-pill';
        const img = doc.createElement('img');
        img.src = houseIconUrl(h);
        img.alt = KEYFORGE_HOUSES.find((x) => x.id === h)?.name ?? h;
        const txt = doc.createElement('span');
        txt.textContent = KEYFORGE_HOUSES.find((x) => x.id === h)?.name ?? h;
        badge.append(img, txt);
        return badge;
      });
      drawerFixedHousesEl.replaceChildren(...fixedHouses);
      drawerFixedNoteEl.textContent =
        stage.kind === 'puzzle'
          ? '本关为残局固定牌组与预设场面，无需自选势力舱。'
          : '本关为特殊关卡专属固定牌组，无需自选势力舱。';
    }
    if (showLoadout) {
      const slotCount = loadoutMode === '2-pod' ? 2 : 3;
      drawerLoadoutLabelEl.textContent =
        loadoutMode === '2-pod'
          ? '出战双势编组'
          : '出战三势编组';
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

      drawerSlotsEl.setAttribute('data-slots', String(slotCount));
      const slotNodes: HTMLElement[] = [];
      const effectiveHouses = new Set<HouseId>();
      for (let i = 0; i < slotCount; i += 1) {
        const pid = effectivePods[i];
        const slot = doc.createElement('button');
        slot.type = 'button';
        if (pid) {
          try {
            const pod = getPodById(pid);
            effectiveHouses.add(pod.houseId);
            slot.className = 'ow-slot-pill' + (pinnedPodId === pod.id ? ' is-inspecting' : '');
            slot.setAttribute('data-drawer-slot-pod', pod.id);
            slot.setAttribute('data-drawer-house', pod.houseId);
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
      const unlockedHouses = KEYFORGE_HOUSES.filter((h) => unlockedPods.some((p) => p.houseId === h.id));
      if (!drawerSelectedHouse || !unlockedHouses.some((h) => h.id === drawerSelectedHouse)) {
        const firstEquippedPod = effectivePods[0] ? getPodById(effectivePods[0]) : null;
        drawerSelectedHouse = firstEquippedPod?.houseId ?? unlockedHouses[0]?.id ?? 'logos';
      }

      const houseTabNodes = unlockedHouses.map((h) => {
        const tab = doc.createElement('button');
        tab.type = 'button';
        tab.className =
          'ow-drawer-house-tab' +
          (h.id === drawerSelectedHouse ? ' is-selected' : '') +
          (effectiveHouses.has(h.id) ? ' is-equipped-house' : '');
        tab.setAttribute('data-drawer-house', h.id);
        const img = doc.createElement('img');
        img.src = houseIconUrl(h.id);
        img.alt = '';
        const lbl = doc.createElement('span');
        lbl.textContent = h.name;
        tab.append(img, lbl);
        return tab;
      });
      drawerHouseTabsEl.replaceChildren(...houseTabNodes);

      const housePods = unlockedPods.filter((p) => p.houseId === drawerSelectedHouse);
      const poolBtns = housePods.map((pod) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className =
          'ow-quick-pod-btn' +
          (effectivePods.includes(pod.id) ? ' active' : '') +
          (pinnedPodId === pod.id ? ' is-inspecting' : '');
        b.setAttribute('data-drawer-pod-inspect', pod.id);
        const tier = doc.createElement('span');
        tier.className = `ow-quick-pod-tier tier-${pod.tier}`;
        tier.textContent = TIER_LABEL[pod.tier];
        const txt = doc.createElement('span');
        txt.className = 'ow-quick-pod-name';
        txt.textContent = pod.name.replace(/^[^·]+·\s*/, '');
        b.append(tier, txt);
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
      setModalOpen(enemyIntelModalEl, false);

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
          renderAllOverworld({ deferOverflow: true });

          const finishVictory = () => {
            if (nextId) {
              focusMapCoord(stageMapCoord(getStageById(nextId)), Math.max(targetZoom, 1.55), 110);
              postToEngine({ channel: OVERWORLD_PORT_CHANNEL, kind: 'focus-stage', stageId: nextId, chapter: activeChapter });
            }
            renderAllOverworld();
            // First-clear major hub unlock (2-3 Workshop / 3-3 Star Trials Hall) triggers golden break-lock spotlight!
            if (clearRes.newlyUnlockedSystem) {
              unlockTour.triggerForSystem(clearRes.newlyUnlockedSystem);
            }
            const mastery = getVaultMastery(clearRes.save);
            if (mastery.guaranteedNew > getVaultMastery(save).guaranteedNew) {
              const when = clearRes.save.unlockedSystems.includes('pod-tuner') ? '每匣' : '4-3 解锁后每匣';
              showToast(`★ 已满星 ${mastery.chapters} 章！${when}保底展示 ${mastery.guaranteedNew} 张新卡`);
            }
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
  const setTunerPreviewCard = (num: string) => {
    const card = getCardByNumber(num);
    tunerPreviewCardNum = num;
    tunerPreviewImgEl.src = cardArtUrl(card.number);
    tunerPreviewImgEl.alt = card.name;
    tunerPreviewNameEl.textContent = card.name;
    tunerPreviewSubEl.textContent = `${card.house} · ${card.type} · ${rarityLabel(card)}`;
    for (const row of tunerWorkspaceEl.querySelectorAll<HTMLElement>('.ow-tuner-row.is-previewing')) {
      row.classList.remove('is-previewing');
    }
    const matching = tunerWorkspaceEl.querySelector<HTMLElement>(`.ow-tuner-row[data-tuner-card="${num}"]`);
    matching?.classList.add('is-previewing');
  };

  const loadTunerDraftForPod = (save: CampaignSaveState, podId: string) => {
    tunerPodId = podId;
    const pod = getPodById(podId);
    tunerHouse = pod.houseId;
    tunerDraftCards = [...resolvePodCards(save, pod)];
    tunerPreviewCardNum = tunerDraftCards[0] ?? pod.cards[0] ?? null;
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
      const allBtn = doc.createElement('button');
      allBtn.type = 'button';
      allBtn.className = 'filter-pill' + (podsHouseFilter === 'all' ? ' active' : '');
      allBtn.setAttribute('data-pods-house', 'all');
      allBtn.textContent = `全部势力 (${CAMPAIGN_PODS.length})`;
      fBtns.push(allBtn);

      for (const h of KEYFORGE_HOUSES) {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'filter-pill is-house-icon' + (podsHouseFilter === h.id ? ' active' : '');
        b.setAttribute('data-pods-house', h.id);
        b.setAttribute('aria-label', h.name);
        b.title = h.name;
        const ico = doc.createElement('img');
        ico.className = 'ow-filter-house-ico';
        ico.src = houseIconUrl(h.id);
        ico.alt = h.name;
        b.append(ico);
        fBtns.push(b);
      }
      podsHouseFilterEl.replaceChildren(...fBtns);

      const list = podsHouseFilter === 'all'
        ? CAMPAIGN_PODS
        : CAMPAIGN_PODS.filter((p) => p.houseId === podsHouseFilter);
      const cards = list.map((pod) => {
        const unlocked = save.unlockedPodIds.includes(pod.id);
        const equipped = save.activeLoadoutPodIds.includes(pod.id);
        const hasCustom = resolvePodCards(save, pod) !== pod.cards;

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

      const unlockedByHouse = new Map<HouseId, HousePod[]>();
      for (const p of unlockedPods) {
        const list = unlockedByHouse.get(p.houseId) ?? [];
        list.push(p);
        unlockedByHouse.set(p.houseId, list);
      }

      let pod = getPodById(tunerPodId);
      if (!unlockedByHouse.has(tunerHouse)) {
        tunerHouse = pod.houseId;
      }
      const housePods = unlockedByHouse.get(tunerHouse) ?? [];
      if (!housePods.some((p) => p.id === tunerPodId) && housePods[0]) {
        loadTunerDraftForPod(save, housePods[0].id);
        pod = getPodById(tunerPodId);
      }

      const houseBtns = KEYFORGE_HOUSES.map((h) => {
        const hasUnlocked = (unlockedByHouse.get(h.id)?.length ?? 0) > 0;
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'filter-pill is-house-icon' + (tunerHouse === h.id ? ' active' : '');
        b.disabled = !hasUnlocked;
        b.setAttribute('data-tuner-house', h.id);
        b.setAttribute('aria-label', h.name);
        b.title = hasUnlocked ? h.name : `${h.name}（尚未解锁势力舱）`;
        const ico = doc.createElement('img');
        ico.className = 'ow-filter-house-ico';
        ico.src = houseIconUrl(h.id);
        ico.alt = h.name;
        b.append(ico);
        return b;
      });
      tunerHouseBarEl.replaceChildren(...houseBtns);

      const podBtns = housePods.map((p) => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = 'filter-pill' + (p.id === tunerPodId ? ' active' : '');
        b.setAttribute('data-tuner-pod', p.id);
        b.textContent = p.name.replace(/^[^·]+·\s*/, '');
        return b;
      });
      tunerPodStripEl.replaceChildren(...podBtns);

      const check = validateHousePod(pod.houseId, tunerDraftCards);
      const ownErrors = validateTunerCardOwnership(save, pod.houseId, tunerDraftCards);
      const allValid = check.ok && ownErrors.length === 0;
      const firstErr = check.errors[0] ?? ownErrors[0] ?? '配置未满足规则';
      tunerStatusEl.classList.toggle('is-invalid', !allValid);
      const stateBadge = doc.createElement('span');
      stateBadge.className = allValid ? 'ow-tuner-state-ok' : 'ow-tuner-state-err';
      stateBadge.textContent = allValid ? '✓ 已就绪' : `⚠ ${firstErr}`;
      const countChip = doc.createElement('span');
      countChip.className = 'ow-tuner-chip';
      countChip.textContent = `${tunerDraftCards.length} / 12 张`;
      const crChip = doc.createElement('span');
      crChip.className = 'ow-tuner-chip';
      crChip.textContent = `生物 ${check.creatureCount} 张`;
      tunerStatusTextEl.replaceChildren(stateBadge, countChip, crChip);
      tunerSaveBtn.disabled = !allValid;

      const makeRowLeft = (card: ReturnType<typeof getCardByNumber>) => {
        const left = doc.createElement('span');
        left.className = 'ow-tuner-row-left';
        const tier = cardTier(card);
        const dot = doc.createElement('span');
        dot.className = 'dl-row-rarity';
        dot.dataset.rarity = tier;
        dot.textContent = TIER_SYMBOL[tier];
        dot.title = tier;
        const nm = doc.createElement('span');
        nm.className = 'ow-tuner-card-name';
        nm.textContent = card.name;
        left.append(dot, nm);
        return left;
      };

      const curRows = tunerDraftCards.map((num, idx) => {
        const card = getCardByNumber(num);
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'ow-tuner-row';
        btn.setAttribute('data-tuner-remove', String(idx));
        btn.setAttribute('data-tuner-card', card.number);
        const right = doc.createElement('strong');
        right.className = 'ow-tuner-row-right';
        right.textContent = getCardBundle(num) ? '整组移除 −' : '移除 −';
        btn.append(makeRowLeft(card), right);
        return btn;
      });
      tunerCurrentEl.replaceChildren(...curRows);

      for (const b of tunerRarityFilterBtns) {
        b.classList.toggle('active', b.getAttribute('data-tuner-rarity') === tunerRarityFilter);
      }
      for (const b of tunerTypeFilterBtns) {
        b.classList.toggle('active', b.getAttribute('data-tuner-type') === tunerTypeFilter);
      }

      const ownedCaps = getTunerAvailableCardCaps(save, pod.houseId);
      const bonusSet = new Set(save.ownedBonusCards);
      const counts: Record<string, number> = {};
      for (const n of tunerDraftCards) counts[n] = (counts[n] ?? 0) + 1;

      const ownedPool = Object.keys(ownedCaps).sort((a, b) => {
        const aBonus = bonusSet.has(a) ? 0 : 1;
        const bBonus = bonusSet.has(b) ? 0 : 1;
        if (aBonus !== bBonus) return aBonus - bBonus;
        return a.localeCompare(b);
      });

      const filteredPool = ownedPool.filter((num) => {
        const card = getCardByNumber(num);
        if (tunerRarityFilter !== 'all' && cardTier(card) !== tunerRarityFilter) return false;
        if (tunerTypeFilter !== 'all' && card.type !== tunerTypeFilter) return false;
        return true;
      });

      tunerCandCountEl.textContent = save.sandboxTunerUnlocked
        ? `★ 全卡自由 · ${filteredPool.length}/${ownedPool.length} 种`
        : `${filteredPool.length}/${ownedPool.length} 种已拥有 · 点击加入`;

      if (filteredPool.length === 0) {
        const empty = doc.createElement('p');
        empty.className = 'ow-tuner-empty';
        empty.textContent = '当前筛选下暂无已拥有的同势力单卡';
        tunerCandidatesEl.replaceChildren(empty);
      } else {
        const candRows = filteredPool.map((num) => {
          const card = getCardByNumber(num);
          const isBonus = bonusSet.has(num);
          const bundle = getCardBundle(num);
          const maxCopy = ownedCaps[num] ?? 0;
          const curCnt = counts[num] ?? 0;
          const blocked = !canAddPodCard(tunerDraftCards, num, maxCopy);

          const btn = doc.createElement('button');
          btn.type = 'button';
          btn.className =
            'ow-tuner-row' +
            (isBonus ? ' is-bonus' : '') +
            (blocked ? ' is-disabled' : '');
          btn.setAttribute('aria-disabled', String(blocked));
          btn.setAttribute('data-tuner-add', num);
          btn.setAttribute('data-tuner-card', card.number);
          const right = doc.createElement('strong');
          right.className = 'ow-tuner-row-right';
          right.textContent = `${bundle ? `${bundle.cards.length}张联动 · ` : ''}${curCnt}/${maxCopy} +`;
          btn.append(makeRowLeft(card), right);
          return btn;
        });
        tunerCandidatesEl.replaceChildren(...candRows);
      }

      const previewNum =
        tunerPreviewCardNum && getCardByNumber(tunerPreviewCardNum).houseId === pod.houseId
          ? tunerPreviewCardNum
          : tunerDraftCards[0] ?? filteredPool[0] ?? ownedPool[0];
      if (previewNum) setTunerPreviewCard(previewNum);
    }
  };

  /* ==================== Modal 2: Ekwidon Gluk Amber Workshop ==================== */
  const renderVaultCrate = installVaultCrate(shopCrateView, ui.signal, {
    houseIconUrl, cardArtUrl, showToast,
    refresh: () => renderAllOverworld(),
  });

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
      const activeAwakenedCount = hasAwaken ? awakenedIds.length : 0;
      shopRelicSlotsEl.textContent =
        `圣物槽位：${save.equippedRelicIds.length} / ${maxSlots}  ｜  可启用觉醒：${activeAwakenedCount} / ${maxAwakened}`;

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
            const awUnlocked = isRelicAwakeningUnlocked(save, r.id);
            const awCost = getRelicAwakenPrice(r);
            const awBtn = doc.createElement('button');
            awBtn.type = 'button';
            awBtn.className = awakened ? 'mini-ctrl-btn is-fast' : 'mini-ctrl-btn';
            awBtn.setAttribute('data-awaken-relic', r.id);
            if (awakened) {
              awBtn.textContent = '✦ 已觉醒';
            } else if (awUnlocked) {
              awBtn.textContent = '启用觉醒';
            } else {
              awBtn.textContent = `铭刻觉醒 (${awCost} 晶珀)`;
              awBtn.disabled = save.crystalAmber < awCost;
            }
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
      renderVaultCrate(save);
    }
  };

  /* ==================== Modal 3: Star Trials Hall (Exclusive Trials Only) ==================== */
  const renderArcadeModal = () => {
    const save = loadCampaignSave();
    const totalStars = getTotalCampaignStars(save);

    const cards = MASTER_TRIAL_STAGES.map((st) => {
      const info = getLandmarkState(save, st);
      const unlocked = info.state !== 'locked';
      const rewSpec = getStageStarRewards(st);
      const card = doc.createElement('div');
      card.className = 'ow-arcade-card' + (!unlocked ? ' is-locked' : '');

      const head = doc.createElement('div');
      head.className = 'ow-trial-card-head';

      const bustRing = doc.createElement('div');
      bustRing.className = 'ow-trial-bust-ring';
      const bustImg = doc.createElement('img');
      bustImg.className = 'ow-trial-bust';
      bustImg.src = bustUrl(st.enemyBustId, st.enemyPortraitCard, st.enemyHouses[0], st.enemyName);
      bustImg.alt = st.enemyName;
      bustRing.append(bustImg);

      const titles = doc.createElement('div');
      titles.className = 'ow-trial-titles';
      const top = doc.createElement('div');
      top.className = 'ow-card-top';
      const nm = doc.createElement('strong');
      nm.className = 'ow-card-name';
      nm.textContent = st.name;
      const tag = doc.createElement('span');
      tag.className = 'ow-tier-tag';
      tag.textContent =
        info.stars > 0
          ? `${'★'.repeat(info.stars)}${'☆'.repeat(3 - info.stars)}`
          : unlocked
          ? '可挑战'
          : st.requiredStars && totalStars < st.requiredStars
          ? `🔒 ${st.requiredStars}★`
          : '未解锁';
      top.append(nm, tag);

      const desc = doc.createElement('p');
      desc.className = 'ow-card-desc';
      desc.textContent = `${st.enemyName} · ${st.ruleFocusTag}`;
      titles.append(top, desc);
      head.append(bustRing, titles);

      const rewRow = doc.createElement('div');
      rewRow.className = 'ow-trial-rew-row';
      const rew = doc.createElement('span');
      rew.className = 'ow-tier-tag';
      if (info.stars >= 3) {
        rew.append(doc.createTextNode(`重玩 +${st.repeatRewardAmber}`), makeAmberIcon());
      } else {
        const cardNote = rewSpec.star3BonusCard ? ` +「${getCardByNumber(rewSpec.star3BonusCard).name}」` : '';
        rew.append(doc.createTextNode(`满三星 +${rewSpec.total3StarAmber}`), makeAmberIcon(), doc.createTextNode(cardNote));
      }
      rewRow.append(rew);

      const acts = doc.createElement('div');
      acts.className = 'ow-card-actions';

      const intelBtn = doc.createElement('button');
      intelBtn.type = 'button';
      intelBtn.className = 'mini-ctrl-btn';
      intelBtn.textContent = '敌方情报';
      intelBtn.setAttribute('data-arcade-intel', st.id);

      const playBtn = doc.createElement('button');
      playBtn.type = 'button';
      playBtn.className = 'ow-btn ow-btn-gold';
      playBtn.disabled = !unlocked;
      playBtn.setAttribute('data-arcade-stage', st.id);
      playBtn.textContent = unlocked
        ? '立即挑战'
        : st.requiredStars && totalStars < st.requiredStars
        ? `还差 ${st.requiredStars - totalStars} ★`
        : `需先通 ${st.prereqStageId ?? '前置'}`;
      acts.append(intelBtn, playBtn);

      card.append(head, rewRow, acts);
      return card;
    });

    arcadeTrialsEl.replaceChildren(...cards);
  };

  /* ==================== Modal 4: Star Road & Full-Star Chapter Chests ==================== */
  const renderStarroadModal = () => {
    const save = loadCampaignSave();
    const totalStars = getTotalCampaignStars(save);
    const claimedMs = save.claimedStarMilestoneIds ?? [];
    const claimedCh = save.claimedChapterChestIds ?? [];

    const mastery = getVaultMastery(save);
    starroadTotalEl.textContent = `★ ${totalStars} / ${MAX_MAIN_CAMPAIGN_STARS} · 满星 ${mastery.chapters} 章 · 盲匣保底 ${mastery.guaranteedNew} 张新卡`;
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
      if (ms.randomVaultDraws) perks.push(`随机单卡 ×${ms.randomVaultDraws}`);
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
      desc.textContent = `本章全关满三星奖励：+${ch.rewardAmber} 晶珀 ＋ 指定卡 ${cardNames}`;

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
    { houseId: 'untamed', name: '狂兽碎片', unlockStageId: '1-7', lockedHint: '隐匿于翡翠林海深处', ownedNote: '翡翠林海净化后托付' },
    { houseId: 'brobnar', name: '蛮族碎片', unlockStageId: '2-7', lockedHint: '传闻沉睡于碎岩熔谷', ownedNote: '苍穹火山口龙焰重锻' },
    { houseId: 'logos', name: '逻机碎片', unlockStageId: '4-5', lockedHint: '传闻封存于量子学院', ownedNote: '时空奇点由故友交还' },
    { houseId: 'mars', name: '火星碎片', unlockStageId: '5-7', lockedHint: '传闻坠落于赤星停泊港', ownedNote: '自佐格旗舰主炮取回' },
    { houseId: 'dis', name: '冥府碎片', unlockStageId: '6-7', lockedHint: '传闻沉没于冥火断崖', ownedNote: '自深渊王座夺回' },
    { houseId: 'shadows', name: '暗影碎片', unlockStageId: '7-7', lockedHint: '线索指向雾港黑市', ownedNote: '历经波折终自云端夺回' },
    { houseId: 'sanctum', name: '圣堂碎片', unlockStageId: '8-3', lockedHint: '传闻供奉于云端圣殿极巅', ownedNote: '熔炉尖塔绝顶归位' },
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
      ? '【蝰蜳琥珀工坊】已开启！点击顶栏「蝰蜳工坊」即可消费晶化琥珀换购远古圣物与势力舱。通关 4-3 后可开启秘库盲匣。'
      : '每次通关与达成三星小目标都会获得晶化琥珀并安全存放在此。推进至第 2 章 2-3 开启【蝰蜳琥珀工坊】后，即可用它换购强力远古圣物与传奇势力舱！';

    // 7 Crown Shards rack (spoiler-free hints while uncollected!)
    const shardNodes = CROWN_SHARD_SPECS.map((sp) => {
      const owned = Boolean(save.clearedStages[sp.unlockStageId]);
      const card = doc.createElement('div');
      card.className = 'ow-bag-shard-card' + (owned ? ' is-owned' : '');
      const ring = doc.createElement('div');
      ring.className = 'ow-bag-shard-ring';
      const ico = doc.createElement('img');
      ico.className = 'ow-bag-shard-ico';
      ico.src = houseIconUrl(sp.houseId);
      ico.alt = sp.name;
      ring.append(ico);
      const meta = doc.createElement('div');
      meta.className = 'ow-bag-shard-meta';
      const title = doc.createElement('strong');
      title.textContent = sp.name;
      const sub = doc.createElement('span');
      sub.textContent = owned ? sp.ownedNote : sp.lockedHint;
      meta.append(title, sub);
      card.append(ring, meta);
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
      const cardNodes = [...counts.keys()].map((num) => {
        const c = getCardByNumber(num);
        const box = doc.createElement('div');
        box.className = 'ow-bag-card-item';
        const img = doc.createElement('img');
        img.src = cardArtUrl(num);
        img.alt = c.name;
        const nm = doc.createElement('strong');
        nm.textContent = c.name;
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

  const MINIGAME_INTEL_DESC: Readonly<Record<string, { readonly title: string; readonly desc: string }>> = {
    'vault-cracker': { title: '🏺 秘匣盲破', desc: '本关不从牌库抽牌，每回合初从 6 个古代陶罐任选 3 个敲碎获取跨势力卡牌与琥珀。' },
    'conveyor-blitz': { title: '🚚 传送带援军', desc: '每回合传送带自动向你手牌输送 2 张强力援军卡牌。' },
    'boulder-bowling': { title: '🎳 巨石保龄球', desc: '战场中央每回合免费补满 3 件投掷神技（苍穹滚石/烈焰酒桶/震荡号角），单次连倒 2/3 敌奖 +2/+3 琥珀。' },
    'fog-of-shadows': { title: '🌫 暗影迷雾战线', desc: '敌方未现形生物潜伏在浓雾中（卡面、属性与日志全屏蔽）；伤害/交战可照亮目标及相邻单位，偶数回合闪电照亮全场。' },
    'minecart-tug': { title: '⛏ 琥珀矿车拔河', desc: '轨道范围 -6（敌终点）至 +6（我终点）：每得 1 琥珀推车 1 格，窃取琥珀双倍推 2 格；抢占琥珀可叠加手刹抵消对手推进；率先推至 ±6 立即 0 费免费熔铸 1 冠并归零！' },
    'time-loop': { title: '⏳ 时间悖论循环', desc: '每 4 回合触发时空倒流，重置场面、手牌、琥珀与王冠，仅保留我方归档区卡牌。' },
    'twin-gravity': { title: '⚡ 双势超载', desc: '每回合可同时激活 2 个势力出牌与行动。' },
    'saucer-whack': { title: '🛸 飞碟拦截', desc: '敌方飞碟企图用牵引光束绑架我方生物，及时击落可获额外琥珀奖赏。' },
    'i-imp': { title: '😈 小鬼突袭', desc: '统领纯冥府牌组，我方所有「小鬼」生物重整入场，突破圣堂双金库铁桶阵夺回被囚琥珀。' },
    'chains-auction': { title: '⛓ 枷锁拍卖', desc: '每回合初可选择承受枷锁换取高额琥珀或强力卡牌补给。' },
    'last-stand': { title: '🛡 孤城死守', desc: '战前自由编排五槽守军站位，顶住三波圣堂突击骑士围攻。' },
  };

  const ENV_INTEL_DESC: Readonly<Record<string, { readonly title: string; readonly desc: string }>> = {
    'volcanic-rockfall': { title: '🌋 熔岩落石', desc: '每第 3 回合开始，所有非侧翼生物受到 1 点伤害' },
    'blackmarket-tax': { title: '💰 黑市暗税', desc: '回合结束时持有 ≥8 琥珀将向对手渗漏 1 琥珀' },
    'quantum-surge': { title: '⚡ 量子涌动', desc: '每回合双方打出的第 1 张行动牌额外抽 1 牌' },
    'orbital-scan': { title: '🛰 轨道扫描', desc: '手牌含 ≥4 张同势力牌时，本回合首个登场生物重整入场' },
    'soul-tax': { title: '💀 灵魂税', desc: '每回合首个被摧毁生物的操控者失 1 琥珀、对手 +1 琥珀' },
    'holy-blessing': { title: '✨ 圣光赐福', desc: '每回合首次治疗受伤生物额外 +1 琥珀' },
    'spire-allies': { title: '✦ 锻塔盟友', desc: '七族友军每回合轮替为你降下专属赐福' },
  };

  const setEnemyIntelPreviewCard = (cardNum: string) => {
    const c = getCardByNumber(cardNum);
    eiPreviewImgEl.src = cardArtUrl(cardNum);
    eiPreviewImgEl.alt = c.name;
    eiPreviewNameEl.textContent = c.name;
    const stats = c.power !== null ? ` · 力${c.power}${c.armor ? ` / 甲${c.armor}` : ''}` : '';
    eiPreviewSubEl.textContent = `${c.house} · ${c.type}${c.amber > 0 ? ` · +${c.amber}珀` : ''}${stats}`;
  };

  const BOSS_PHASE_EFFECT_DESC: Readonly<Record<string, string>> = {
    'ch1-boss-p1': '开局召唤核心首领生物「蘑菇人」进场坐镇战线。',
    'ch1-boss-p2': '召唤「粗枝」进场，并击晕我方战线最左侧的 1 名生物。',
    'ch1-boss-p3': '敌方获得 +1 琥珀，并为全体受伤敌方生物治疗 2 点伤害。',
    'ch2-boss-p1': '开局召唤核心首领生物「峭壁之王」进场坐镇战线。',
    'ch2-boss-p2': '敌方竖起神器「方尖铁塔」（我方铸冠费抬升），对我方所有非侧翼生物造成 1 点伤害，并获得 +1 琥珀。',
    'ch2-boss-p3': '12 力量传说巨兽「凯里菲巨龙」重整降临战场，敌方获得 +2 琥珀并对我方最左侧生物造成 2 点伤害。',
    'ch3-boss-p1': '开局召唤「老布鲁诺」进场，并从我方抢占最多 2 枚琥珀（我方无珀则敌方 +1 琥珀）。',
    'ch3-boss-p2': '敌方部署神器「毒刺号」（我方铸冠消耗的琥珀归对手）并窃取我方 1 枚琥珀。',
    'ch3-boss-p3': '召唤「老鼠麦格达」、窃取 1 枚琥珀，并将琥珀矿车向敌方方向强拉 2 格。',
    'ch4-boss-p1': '开局召唤核心首领生物「母机」进场坐镇（扩大敌方手牌上限）。',
    'ch4-boss-p2': '召唤「中子鲨鱼」进场，且敌方立即额外抽取 2 张卡牌。',
    'ch4-boss-p3': '敌方归档牌库顶 2 张卡牌、获得 +2 琥珀，并立即重整全体敌方生物。',
    'zorg-p1-deploy': '开局部署「抓攫干扰机」进场，抬升我方铸冠费用。',
    'zorg-p2-emp-stun': '最高长老「佐格」降临战场，并释放电磁脉冲击晕我方最多 2 名未击晕生物。',
    'zorg-p3-orbital-barrage': '空降「伊兹利克斯支配者」与「“约翰·史密斯”」，并对我方全体生物造成 2 点轨道轰炸伤害。',
    'pitlord-p1-lash': '开局召唤「深渊领主」并竖起神器「碎梦鞭梢」压迫战场。',
    'pitlord-p2-hammer': '令我方下回合熔铸费 +3、将「碎钥铁锤」置入敌方手牌，并对我方最左侧生物造成 2 点伤害。',
    'pitlord-p3-gateway': '同时召唤「魅魔」与「余烬小鬼」进场，并向我方施加 2 层枷锁。',
    'horsemen-p1-famine-pestilence': '开局同时召唤「饥荒天启骑士」与「瘟疫天启骑士」列阵圣殿。',
    'horsemen-p2-war-joins': '「战争天启骑士」重整降临战场，敌方获得 +1 琥珀且本回合全体敌军可跨势力总攻。',
    'horsemen-p3-death-revive': '「死亡天启骑士」重整降临，并召回所有已陨落的天启骑士重返战场！',
    'mirror-p1-sync': '开局召唤「复刻体」进场，并令敌方额外抽取 1 张卡牌。',
    'mirror-p2-refract': '复刻我方当前力量最高的生物置入敌方战线，并凝聚 +2 琥珀。',
    'mirror-p3-convergence': '增援「玛可西娜女士」、击晕我方力量最高生物，并获得 +2 琥珀。',
    'architect-p1-genesis': '开局召唤「时间旅行者」进场，开启七族传送带共鸣。',
    'architect-p2-entropy': '法则风暴对全场所有生物造成 2 点伤害，敌方归档 1 牌且令我方下回合铸冠费 +1。',
    'architect-p3-coronation': '「战争天启骑士」重整降临，立即重整全体敌军并获得 +2 琥珀。',
  };

  const ROMAN_PHASE: Readonly<Record<number, string>> = { 1: 'Ⅰ', 2: 'Ⅱ', 3: 'Ⅲ' };

  const showEnemyIntelTip = (anchorEl: HTMLElement) => {
    const title = anchorEl.getAttribute('data-ei-tip-title');
    const desc = anchorEl.getAttribute('data-ei-tip-desc');
    if (!title || !desc) return;
    const tag = anchorEl.getAttribute('data-ei-tip-tag') ?? '';
    const quote = anchorEl.getAttribute('data-ei-tip-quote') ?? '';

    eiHtTitleEl.textContent = title;
    eiHtTagEl.textContent = tag;
    eiHtTagEl.hidden = !tag;
    eiHtDescEl.textContent = desc;
    eiHtQuoteEl.textContent = quote;
    eiHtQuoteEl.hidden = !quote;
    eiHoverTipEl.hidden = false;

    const wellRect = eiWellEl.getBoundingClientRect();
    const anchorRect = anchorEl.getBoundingClientRect();
    const tipW = eiHoverTipEl.getBoundingClientRect().width || 300;
    const rawLeft = anchorRect.left + anchorRect.width / 2 - wellRect.left - tipW / 2;
    const clampedLeft = Math.max(10, Math.min(wellRect.width - tipW - 10, rawLeft));
    const topPx = anchorRect.bottom - wellRect.top + 8;
    eiHoverTipEl.style.left = `${Math.round(clampedLeft)}px`;
    eiHoverTipEl.style.top = `${Math.round(topPx)}px`;
  };

  const hideEnemyIntelTip = () => {
    eiHoverTipEl.hidden = true;
  };

  const renderEnemyIntelModal = (stage: StageConfig) => {
    hideEnemyIntelTip();
    eiBustEl.src = bustUrl(
      stage.enemyBustId,
      stage.enemyPortraitCard,
      stage.enemyHouses[0],
      stage.enemyName,
    );
    eiBustEl.alt = stage.enemyName;
    eiNameEl.textContent = `${stage.id} · ${stage.enemyName}`;
    eiMetaEl.textContent = `${stage.enemyTitle} · 敌方牌库 ${stage.enemyCards.length} 张 · ${stage.ruleFocusTag}`;

    const hNodes = stage.enemyHouses.map((h) => {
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
    eiHousesEl.replaceChildren(...hNodes);

    const mc = stage.matchConfig;
    const aiCrowns = mc.crownsToWin?.ai ?? 3;
    const aiForge = mc.baseForgeCost?.ai ?? 6;
    const aiHand = mc.baseHandLimit?.ai ?? 6;
    const statDefs: Array<{ label: string; title: string; tag: string; desc: string }> = [
      { label: `👑 ${aiCrowns}冠`, title: '敌方获胜目标', tag: '规则参数', desc: `对手率先熔铸 ${aiCrowns} 枚王冠碎片即可赢得本局。` },
      { label: `🔥 ${aiForge}费`, title: '敌方基础铸冠费', tag: '规则参数', desc: `对手每次熔铸王冠碎片默认需要消耗 ${aiForge} 枚琥珀（受双方卡牌增减费影响）。` },
      { label: `🃏 ${aiHand}手牌`, title: '敌方手牌上限', tag: '规则参数', desc: `对手每回合结束补牌上限为 ${aiHand} 张（受母机、魅魔与枷锁等效果修正）。` },
      { label: `📦 ${stage.enemyCards.length}张`, title: '敌方牌库规模', tag: '牌库信息', desc: `对手本关牌库共包含 ${stage.enemyCards.length} 张卡牌，可在下方分势力列表逐张检视。` },
    ];
    if (mc.drawPerTurnCap?.ai !== undefined) {
      statDefs.push({
        label: `📥 抽≤${mc.drawPerTurnCap.ai}`,
        title: '敌方每回合抽牌上限',
        tag: '规则参数',
        desc: `对手每回合结束时至多抽取 ${mc.drawPerTurnCap.ai} 张牌。`,
      });
    }
    const aiInit = mc.initialSetup?.ai;
    if (aiInit?.amber && aiInit.amber > 0) {
      statDefs.push({
        label: `✨ 初珀 ${aiInit.amber}`,
        title: '敌方初始琥珀',
        tag: '开局优势',
        desc: `对手开局即自带 ${aiInit.amber} 枚琥珀。`,
      });
    }
    if (aiInit?.crowns && aiInit.crowns > 0) {
      statDefs.push({
        label: `♛ 初冠 ${aiInit.crowns}`,
        title: '敌方初始王冠',
        tag: '开局优势',
        desc: `对手开局已预先熔铸 ${aiInit.crowns} 枚王冠碎片。`,
      });
    }
    eiStatsEl.replaceChildren(
      ...statDefs.map((sd) => {
        const s = doc.createElement('span');
        s.className = 'ow-ei-stat-pill';
        s.textContent = sd.label;
        s.setAttribute('data-ei-tip-title', sd.title);
        s.setAttribute('data-ei-tip-tag', sd.tag);
        s.setAttribute('data-ei-tip-desc', sd.desc);
        return s;
      }),
    );

    const buffNodes: HTMLElement[] = [];
    const addBuff = (keyword: string, tag: string, desc: string, cls = '') => {
      const box = doc.createElement('span');
      box.className = 'ow-ei-buff-card' + (cls ? ` ${cls}` : '');
      box.textContent = keyword;
      box.setAttribute('data-ei-tip-title', keyword);
      box.setAttribute('data-ei-tip-tag', tag);
      box.setAttribute('data-ei-tip-desc', desc);
      buffNodes.push(box);
    };

    const traits = mc.bossTraits;
    const coreNames = describeBossCoreCreatures(traits);
    if (traits?.stunImmune) {
      addBuff('🛡 首领霸体', '首领特质', `仅敌方核心生物（${coreNames}）免疫一切击晕控制效果；其余敌军仍可被击晕。`);
    }
    if (traits?.wipeDamageCap) {
      addBuff(
        `🧱 核心结界 ≤${traits.wipeDamageCap}伤`,
        '首领特质',
        `全场清场类摧毁效果只会把敌方核心生物（${coreNames}）改为至多造成 ${traits.wipeDamageCap} 点伤害；其余敌方生物仍会被正常摧毁。`,
      );
    }
    if (traits?.passiveAmberPerTurn) {
      addBuff(`👑 王座共鸣 +${traits.passiveAmberPerTurn}珀`, '首领特质', `对手每回合开始时自动额外获得 ${traits.passiveAmberPerTurn} 枚琥珀。`);
    }
    if (traits?.maxStealPerTurn) {
      addBuff(`🔒 窃珀限额 ${traits.maxStealPerTurn}`, '首领特质', `每个回合至多只能从该首领处窃取 ${traits.maxStealPerTurn} 枚琥珀。`);
    }

    if (aiInit?.battleline && aiInit.battleline.length > 0) {
      const names = aiInit.battleline.map((c) => `「${getCardByNumber(c.cardNumber).name}」`).join('、');
      addBuff(`⚔ 开局站场 ×${aiInit.battleline.length}`, '开局布阵', `敌方开局已预先在战线上部署：${names}。`);
    }
    if (aiInit?.artifacts && aiInit.artifacts.length > 0) {
      const names = aiInit.artifacts.map((a) => `「${getCardByNumber(a.cardNumber).name}」`).join('、');
      addBuff(`🏛 开局神器 ×${aiInit.artifacts.length}`, '开局布阵', `敌方开局已在神器区部署：${names}。`);
    }

    if (mc.minigameId && MINIGAME_INTEL_DESC[mc.minigameId]) {
      const mg = MINIGAME_INTEL_DESC[mc.minigameId]!;
      addBuff(mg.title, '专属机制', mg.desc, 'is-env');
    }
    if (mc.environmentId && mc.environmentId !== 'none' && ENV_INTEL_DESC[mc.environmentId]) {
      const ev = ENV_INTEL_DESC[mc.environmentId]!;
      addBuff(ev.title, '战场环境', ev.desc, 'is-env');
    }
    if (mc.dualHousePerTurn) {
      addBuff('⚡ 双势超载', '特殊规则', '本关每回合可同时激活 2 个势力出牌与行动。', 'is-env');
    }
    if (mc.ignoreHouseRestriction) {
      addBuff('🌐 全势力畅打', '特殊规则', '本关手牌与场上所有单位均无视势力限制自由使用。', 'is-env');
    }

    const boons = mc.playerBoons;
    if (boons?.bonusFightPower) {
      addBuff(`⚔ 战意 +${boons.bonusFightPower}力`, '我方赐福', `本关我方生物主动发起战斗时力量临时 +${boons.bonusFightPower}。`, 'is-boon');
    }
    if (boons?.startAmber) {
      addBuff(`✨ 启程 +${boons.startAmber}珀`, '我方赐福', `本关开局即获赠 ${boons.startAmber} 枚初始琥珀。`, 'is-boon');
    }
    if (boons?.knightsEnterArmored) {
      addBuff(`🛡 圣印 +${boons.knightsEnterArmored}甲`, '我方赐福', `本关所有友方圣堂与骑士生物额外获得 +${boons.knightsEnterArmored} 护甲。`, 'is-boon');
    }
    if (boons?.extraHandSize) {
      addBuff(`📚 手牌 +${boons.extraHandSize}`, '我方赐福', `本关我方每回合末补牌上限额外 +${boons.extraHandSize} 张。`, 'is-boon');
    }

    if (buffNodes.length === 0) {
      const plain = doc.createElement('span');
      plain.className = 'ow-ei-buff-card is-neutral';
      plain.textContent = '标准战局 · 无额外 Buff';
      buffNodes.push(plain);
    }
    eiBuffsEl.replaceChildren(...buffNodes);

    if (mc.boss?.phases && mc.boss.phases.length > 0) {
      eiPhasesEl.hidden = false;
      eiPhasesEl.replaceChildren(
        ...mc.boss.phases.map((ph) => {
          const pc = doc.createElement('div');
          pc.className = 'ow-ei-phase-chip' + (ph.phase === 3 ? ' is-p3' : '');
          const trigShort = ph.triggerPlayerCrowns === 0 ? '开局' : `${ph.triggerPlayerCrowns}冠触发`;
          const trigFull = ph.triggerPlayerCrowns === 0 ? '开局即生效' : `我方熔铸第 ${ph.triggerPlayerCrowns} 冠时触发`;
          const effectDesc = BOSS_PHASE_EFFECT_DESC[ph.effectKey] ?? mc.boss?.passiveDesc ?? '触发首领阶段强化效果。';

          pc.setAttribute('data-ei-tip-title', `阶段 ${ROMAN_PHASE[ph.phase] ?? ph.phase} · ${ph.title}`);
          pc.setAttribute('data-ei-tip-tag', trigFull);
          pc.setAttribute('data-ei-tip-desc', effectDesc);
          if (ph.quote) pc.setAttribute('data-ei-tip-quote', ph.quote);

          const left = doc.createElement('span');
          left.className = 'ow-ei-phase-left';
          const num = doc.createElement('span');
          num.className = 'ow-ei-phase-num';
          num.textContent = ROMAN_PHASE[ph.phase] ?? String(ph.phase);
          const tt = doc.createElement('strong');
          tt.className = 'ow-ei-phase-title';
          tt.textContent = ph.title;
          left.append(num, tt);

          const trig = doc.createElement('span');
          trig.className = 'ow-ei-phase-trig';
          trig.textContent = trigShort;

          pc.append(left, trig);
          return pc;
        }),
      );
    } else {
      eiPhasesEl.hidden = true;
      eiPhasesEl.replaceChildren();
    }

    // Group enemy cards by house -> multi-column decklist with hover art preview!
    const byHouse = new Map<HouseId, Map<string, number>>();
    for (const h of stage.enemyHouses) byHouse.set(h, new Map());
    for (const num of stage.enemyCards) {
      const c = getCardByNumber(num);
      let map = byHouse.get(c.houseId);
      if (!map) {
        map = new Map();
        byHouse.set(c.houseId, map);
      }
      map.set(num, (map.get(num) ?? 0) + 1);
    }

    let firstPreviewNum: string | null = stage.enemyPortraitCard ?? null;
    const colNodes: HTMLElement[] = [];
    for (const [houseId, cardMap] of byHouse.entries()) {
      if (cardMap.size === 0) continue;
      const totalInHouse = [...cardMap.values()].reduce((a, b) => a + b, 0);
      const col = doc.createElement('div');
      col.className = 'ow-ei-house-col';

      const head = doc.createElement('div');
      head.className = 'ow-ei-col-head';
      const hl = doc.createElement('span');
      hl.className = 'ow-ei-col-head-left';
      const ico = doc.createElement('img');
      ico.src = houseIconUrl(houseId);
      ico.alt = HOUSE_NAMES_ZH[houseId];
      hl.append(ico, doc.createTextNode(HOUSE_NAMES_ZH[houseId]));
      const cnt = doc.createElement('span');
      cnt.className = 'ow-ei-col-count';
      cnt.textContent = `${totalInHouse} 张`;
      head.append(hl, cnt);

      const list = doc.createElement('div');
      list.className = 'ow-ei-col-list';
      const entries = [...cardMap.entries()]
        .map(([num, qty]) => ({ card: getCardByNumber(num), qty }))
        .sort((a, b) => {
          const ta = CARD_TYPE_ORDER[a.card.type] ?? 9;
          const tb = CARD_TYPE_ORDER[b.card.type] ?? 9;
          if (ta !== tb) return ta - tb;
          return a.card.number.localeCompare(b.card.number);
        });

      for (const { card, qty } of entries) {
        if (!firstPreviewNum) firstPreviewNum = card.number;
        const row = doc.createElement('div');
        row.className = 'ow-phl-row';
        row.setAttribute('data-ei-card', card.number);

        const left = doc.createElement('div');
        left.className = 'ow-phl-row-left';
        const typeTag = doc.createElement('span');
        typeTag.className = 'ow-phl-type';
        typeTag.textContent = card.type.slice(0, 1);
        const nm = doc.createElement('span');
        nm.className = 'ow-phl-name';
        nm.textContent = card.name;
        left.append(typeTag, nm);

        const meta = doc.createElement('span');
        meta.className = 'ow-phl-meta';
        const parts: string[] = [];
        if (qty > 1) parts.push(`×${qty}`);
        if (card.amber > 0) parts.push(`+${card.amber}珀`);
        meta.textContent = parts.join(' ');

        row.append(left, meta);
        list.append(row);
      }

      col.append(head, list);
      colNodes.push(col);
    }
    eiDeckColsEl.replaceChildren(...colNodes);

    if (firstPreviewNum) {
      setEnemyIntelPreviewCard(firstPreviewNum);
    }
  };

  const closeAllMetaModals = () => {
    setModalOpen(podsModalEl, false);
    setModalOpen(workshopModalEl, false);
    setModalOpen(arcadeModalEl, false);
    setModalOpen(starroadModalEl, false);
    setModalOpen(bagModalEl, false);
    setModalOpen(enemyIntelModalEl, false);
  };

  const unlockTour = installOverworldUnlockTour(root, ui.signal, {
    openCodexLore() {
      hidePodHoverPreviews();
      closeAllMetaModals();
      tooltipEl.hidden = true;
      callbacks.openCodexLore();
    },
    openPodsTab(tab) {
      hidePodHoverPreviews();
      closeAllMetaModals();
      podsModalTab = tab;
      setModalOpen(podsModalEl, true);
      renderPodsModal();
    },
    openWorkshopTab(tab) {
      hidePodHoverPreviews();
      closeAllMetaModals();
      shopModalTab = tab;
      setModalOpen(workshopModalEl, true);
      renderWorkshopModal();
    },
    openTrialsHall() {
      hidePodHoverPreviews();
      closeAllMetaModals();
      setModalOpen(arcadeModalEl, true);
      renderArcadeModal();
    },
    openBag() {
      hidePodHoverPreviews();
      closeAllMetaModals();
      setModalOpen(bagModalEl, true);
      renderBagModal();
    },
  });

  const renderAllOverworld = ({ deferOverflow = false } = {}) => {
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
    if (!deferOverflow && save.overflowReceipt?.length) showOverflow();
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
    const label = node.querySelector('.ow-node-label')!.getBoundingClientRect();
    showHoverTooltipForStage(stageId, rect.left + rect.width * 0.5, Math.min(rect.top, label.top));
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
      target === bagModalEl ||
      target === enemyIntelModalEl
    ) {
      setModalOpen(podsModalEl, false);
      setModalOpen(workshopModalEl, false);
      setModalOpen(arcadeModalEl, false);
      setModalOpen(starroadModalEl, false);
      setModalOpen(bagModalEl, false);
      setModalOpen(enemyIntelModalEl, false);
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
      unlockTour.onHubOpened('pods');
      return;
    }
    if (action === 'ow-open-workshop') {
      const save = loadCampaignSave();
      if (!save.unlockedSystems.includes('amber-workshop')) {
        showToast('🔒 通关 2-3「蝰蜳工坊」解锁蝰蜳琥珀工坊与第 1 圣物槽！');
        return;
      }
      shopModalTab = save.pendingVaultCrate ? 'crate' : 'relics';
      setModalOpen(workshopModalEl, true);
      renderWorkshopModal();
      unlockTour.onHubOpened('workshop');
      return;
    }
    if (action === 'ow-open-arcade') {
      const save = loadCampaignSave();
      if (!save.unlockedSystems.includes('arcade-hall')) {
        showToast('🔒 通关 3-3「深渊潮汐石碑」解锁星冕试炼馆！');
        return;
      }
      setModalOpen(arcadeModalEl, true);
      renderArcadeModal();
      unlockTour.onHubOpened('arcade');
      return;
    }
    if (action === 'ow-open-enemy-intel' && selectedStageId) {
      hidePodHoverPreviews();
      renderEnemyIntelModal(getStageById(selectedStageId));
      setModalOpen(enemyIntelModalEl, true);
      return;
    }
    if (action === 'ow-open-bag') {
      setModalOpen(bagModalEl, true);
      renderBagModal();
      unlockTour.onHubOpened('bag');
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
      unlockTour.onHubOpened('codex-lore');
      return;
    }
    if (action === 'ow-modal-close') {
      unlockTour.dismiss();
      setModalOpen(podsModalEl, false);
      setModalOpen(workshopModalEl, false);
      setModalOpen(arcadeModalEl, false);
      setModalOpen(starroadModalEl, false);
      setModalOpen(bagModalEl, false);
      setModalOpen(enemyIntelModalEl, false);
      setModalOpen(bagModalEl, false);
      renderAllOverworld();
      return;
    }
    if (action === 'ow-drawer-close') {
      hidePodHoverPreviews();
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
      hidePodHoverPreviews();
      const stage = getStageById(selectedStageId);
      const unlockInfo = getStageUnlockStatus(loadCampaignSave(), stage, ALL_CAMPAIGN_STAGES);
      if (!unlockInfo.unlocked) {
        showToast(unlockInfo.reason ?? '试炼尚未解锁');
        return;
      }
      startStageBattle(stage, false);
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

    if (action === 'ow-pod-popover-close') {
      hidePodHoverPreviews();
      return;
    }

    // Open a briefing by selecting the corresponding landmark.
    const stBtn = target.closest<HTMLButtonElement>('[data-stage-id]');
    if (stBtn) {
      hidePodHoverPreviews();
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

    // Click an equipped slot pill -> focus that house AND pin its 12-card list!
    const drawerSlotBtn = target.closest<HTMLElement>('[data-drawer-slot-pod]');
    if (drawerSlotBtn) {
      const pid = drawerSlotBtn.getAttribute('data-drawer-slot-pod');
      const h = drawerSlotBtn.getAttribute('data-drawer-house') as HouseId | null;
      if (h) drawerSelectedHouse = h;
      if (pid) {
        if (pinnedPodId === pid && !podHoverListEl.hidden) {
          hidePodHoverPreviews();
        } else {
          openPodCardListPopover(pid, drawerSlotBtn);
        }
      }
      renderDrawer(loadCampaignSave());
      return;
    }

    // Drawer House Selector tab
    const drawerHouseBtn = target.closest<HTMLElement>('[data-drawer-house]');
    if (drawerHouseBtn) {
      const h = drawerHouseBtn.getAttribute('data-drawer-house') as HouseId | null;
      if (h) {
        drawerSelectedHouse = h;
        renderDrawer(loadCampaignSave());
      }
      return;
    }

    // Click a Pod card in the 3-column drawer grid -> open/pin its 12-card list (no accidental hover switch!)
    const drawerPodInspectBtn = target.closest<HTMLElement>('[data-drawer-pod-inspect]');
    if (drawerPodInspectBtn) {
      const pid = drawerPodInspectBtn.getAttribute('data-drawer-pod-inspect');
      if (pid) {
        if (pinnedPodId === pid && !podHoverListEl.hidden) {
          hidePodHoverPreviews();
        } else {
          openPodCardListPopover(pid, drawerPodInspectBtn);
        }
      }
      return;
    }

    // Click a Loot Showcase Pod card -> open/pin its 12-card list preview!
    const lootPodBtn = target.closest<HTMLElement>('[data-loot-pod-inspect]');
    if (lootPodBtn) {
      const pid = lootPodBtn.getAttribute('data-loot-pod-inspect');
      if (pid) {
        if (pinnedPodId === pid && !podHoverListEl.hidden) {
          hidePodHoverPreviews();
        } else {
          openPodCardListPopover(pid, lootPodBtn);
        }
      }
      return;
    }

    // Pod equip / quick toggle (inside Pod Popover footer or Pod Warehouse modal)
    const podBtn = target.closest<HTMLButtonElement>('[data-pod-id]');
    if (podBtn) {
      toggleQuickPodInLoadout(podBtn.getAttribute('data-pod-id')!);
      return;
    }

    // Click outside the pinned 12-card popover -> close it cleanly
    if (pinnedPodId && !podHoverListEl.hidden && !podHoverListEl.contains(target)) {
      hidePodHoverPreviews();
    }

    // Inspect pod 12 cards
    const inspectPodBtn = target.closest<HTMLButtonElement>('[data-inspect-pod]');
    if (inspectPodBtn) {
      const pod = getPodById(inspectPodBtn.getAttribute('data-inspect-pod')!);
      const save = loadCampaignSave();
      const cards = resolvePodCards(save, pod);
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
    const tunerHouseBtn = target.closest<HTMLButtonElement>('[data-tuner-house]');
    if (tunerHouseBtn && !tunerHouseBtn.disabled) {
      const nextHouse = tunerHouseBtn.getAttribute('data-tuner-house') as HouseId;
      const save = loadCampaignSave();
      const firstOfHouse = CAMPAIGN_PODS.find(
        (p) => p.houseId === nextHouse && save.unlockedPodIds.includes(p.id),
      );
      if (firstOfHouse) {
        tunerHouse = nextHouse;
        loadTunerDraftForPod(save, firstOfHouse.id);
        renderPodsModal();
      }
      return;
    }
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
        editPodCard(tunerDraftCards, num, 'remove');
        renderPodsModal();
      }
      return;
    }
    const tunerRarityBtn = target.closest<HTMLButtonElement>('[data-tuner-rarity]');
    if (tunerRarityBtn) {
      tunerRarityFilter = (tunerRarityBtn.getAttribute('data-tuner-rarity') as 'all' | CardTier) ?? 'all';
      renderPodsModal();
      return;
    }
    const tunerTypeBtn = target.closest<HTMLButtonElement>('[data-tuner-type]');
    if (tunerTypeBtn) {
      tunerTypeFilter = (tunerTypeBtn.getAttribute('data-tuner-type') as 'all' | CardTypeZh) ?? 'all';
      renderPodsModal();
      return;
    }
    const tunerAddBtn = target.closest<HTMLButtonElement>('[data-tuner-add]');
    if (tunerAddBtn) {
      const num = tunerAddBtn.getAttribute('data-tuner-add')!;
      if (tunerAddBtn.getAttribute('aria-disabled') !== 'true') {
        const save = loadCampaignSave();
        const pod = getPodById(tunerPodId);
        const maxCopy = getTunerAvailableCardCaps(save, pod.houseId)[num] ?? 0;
        editPodCard(tunerDraftCards, num, 'add', maxCopy);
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
        const rName = getRelicById(rid).name;
        showToast(
          wasAwakened
            ? `已暂时卸下「${rName}」的觉醒槽位（下次启用免费）`
            : res.paidAmber && res.paidAmber > 0
            ? `✦ 消耗 ${res.paidAmber} 晶珀，已永久解锁并铭刻「${rName}」觉醒之力！`
            : `✦ 已为「${rName}」启用觉醒之力！`,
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
        showToast(`★ 开启「${res.chest?.title}」：+${res.chest?.rewardAmber} 晶珀与 3 张指定卡！`);
      }
      renderAllOverworld();
      return;
    }
    const buyPodBtn = target.closest<HTMLButtonElement>('[data-buy-pod]');
    if (buyPodBtn) {
      const res = buyPod(buyPodBtn.getAttribute('data-buy-pod')!);
      showToast(res.ok && res.pod ? `✦ 已购入${TIER_LABEL[res.pod.tier]}势力舱「${res.pod.name}」！` : (res.reason ?? '购买失败'));
      renderAllOverworld();
      return;
    }

    // Arcade Hall launch
    const arcadeIntelBtn = target.closest<HTMLButtonElement>('[data-arcade-intel]');
    if (arcadeIntelBtn) {
      const st = getStageById(arcadeIntelBtn.getAttribute('data-arcade-intel')!);
      renderEnemyIntelModal(st);
      setModalOpen(enemyIntelModalEl, true);
      return;
    }

    const arcadeBtnEl = target.closest<HTMLButtonElement>('[data-arcade-stage]');
    if (arcadeBtnEl) {
      unlockTour.dismiss();
      const st = getStageById(arcadeBtnEl.getAttribute('data-arcade-stage')!);
      setModalOpen(arcadeModalEl, false);
      startStageBattle(st, true);
    }
  }, { signal: ui.signal });

  // Double-click any 3-column pod card for instant 1-step equip
  drawerPodPoolEl.addEventListener('dblclick', (event) => {
    const t = event.target as Element | null;
    const podEl = t?.closest<HTMLElement>('[data-drawer-pod-inspect]');
    const pid = podEl?.getAttribute('data-drawer-pod-inspect');
    if (pid) toggleQuickPodInLoadout(pid);
  }, { signal: ui.signal });

  // Inside the click-pinned 12-card list: hovering a card name smoothly shows its full Card Face Artwork!
  podHoverListEl.addEventListener('pointerover', (event) => {
    const t = event.target as Element | null;
    const rowEl = t?.closest<HTMLElement>('[data-hover-card]');
    if (rowEl) {
      const num = rowEl.getAttribute('data-hover-card');
      if (num) openCardFacePopover(num, rowEl, false);
    }
  }, { signal: ui.signal });

  podHoverListEl.addEventListener('pointerleave', () => {
    podHoverCardEl.hidden = true;
    for (const r of phlCardsEl.querySelectorAll<HTMLElement>('.ow-phl-row.is-hovered')) {
      r.classList.remove('is-hovered');
    }
  }, { signal: ui.signal });

  // Interactive Treasure Showcase hover previews: 3★ Bonus Card face & Workshop Relic details!
  drawerBountyTrackEl.addEventListener('pointerover', (event) => {
    const t = event.target as Element | null;
    const cardBtn = t?.closest<HTMLElement>('[data-bounty-card]');
    if (cardBtn) {
      const num = cardBtn.getAttribute('data-bounty-card');
      if (num) {
        relicHoverTipEl.hidden = true;
        openCardFacePopover(num, cardBtn, true);
      }
    }
  }, { signal: ui.signal });

  drawerBountyTrackEl.addEventListener('pointerleave', () => {
    podHoverCardEl.hidden = true;
  }, { signal: ui.signal });

  drawerRewardsEl.addEventListener('pointerover', (event) => {
    const t = event.target as Element | null;
    const relicEl = t?.closest<HTMLElement>('[data-loot-relic-tip]');
    if (relicEl) {
      const rid = relicEl.getAttribute('data-loot-relic-tip');
      if (rid) {
        podHoverCardEl.hidden = true;
        openRelicHoverTip(rid, relicEl);
      }
    }
  }, { signal: ui.signal });

  drawerRewardsEl.addEventListener('pointerout', (event) => {
    const related = event.relatedTarget as Element | null;
    if (related && related.closest<HTMLElement>('[data-loot-relic-tip]')) return;
    relicHoverTipEl.hidden = true;
  }, { signal: ui.signal });

  enemyIntelModalEl.addEventListener('pointerover', (event) => {
    const t = event.target as Element | null;
    const tipEl = t?.closest<HTMLElement>('[data-ei-tip-title]');
    if (tipEl) {
      showEnemyIntelTip(tipEl);
    }
  }, { signal: ui.signal });

  enemyIntelModalEl.addEventListener('pointerout', (event) => {
    const related = event.relatedTarget as Element | null;
    if (related && related.closest<HTMLElement>('[data-ei-tip-title]')) return;
    hideEnemyIntelTip();
  }, { signal: ui.signal });

  eiDeckColsEl.addEventListener('pointerover', (event) => {
    const t = event.target as Element | null;
    const rowEl = t?.closest<HTMLElement>('[data-ei-card]');
    if (rowEl) {
      const num = rowEl.getAttribute('data-ei-card');
      if (num) {
        for (const r of eiDeckColsEl.querySelectorAll<HTMLElement>('.ow-phl-row.is-hovered')) {
          r.classList.remove('is-hovered');
        }
        rowEl.classList.add('is-hovered');
        setEnemyIntelPreviewCard(num);
      }
    }
  }, { signal: ui.signal });

  const handleTunerCardHover = (event: Event) => {
    const t = event.target as Element | null;
    const rowEl = t?.closest<HTMLElement>('[data-tuner-card]');
    const num = rowEl?.getAttribute('data-tuner-card');
    if (num && num !== tunerPreviewCardNum) {
      setTunerPreviewCard(num);
    }
  };
  tunerWorkspaceEl.addEventListener('pointerover', handleTunerCardHover, { signal: ui.signal });
  tunerWorkspaceEl.addEventListener('focusin', handleTunerCardHover, { signal: ui.signal });

  const cleanup = () => {
    hidePodHoverPreviews();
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
      unlockTour.dismiss();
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
      setModalOpen(enemyIntelModalEl, false);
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
      unlockTour.dismiss();
      renderAllOverworld();
      syncFxLoop();
    },
    dispose() {
      cleanup();
    },
  };
}
