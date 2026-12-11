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

const SVG_NS = 'http://www.w3.org/2000/svg';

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

/** Verified biome crest centers (xPct, yPct in 0..100 on 16:9 crucible-world-map.webp). */
const CHAPTER_MAP_CENTERS: Readonly<Record<CampaignChapterId, MapCoord>> = {
  1: { x: 31, y: 78 },
  2: { x: 71, y: 77 },
  3: { x: 84, y: 50 },
  4: { x: 76, y: 27 },
  5: { x: 22, y: 31 },
  6: { x: 19, y: 55 },
  7: { x: 48, y: 20 },
  8: { x: 50, y: 48 },
};

/** Verified stage landmark positions (xPct, yPct in 0..100 on 16:9 crucible-world-map.webp). */
const STAGE_MAP_COORDS: Readonly<Record<string, MapCoord>> = {
  // Ch1 Untamed (31, 78)
  '1-1': { x: 21, y: 86 },
  '1-2': { x: 26, y: 81 },
  '1-3': { x: 31, y: 84 },
  '1-4': { x: 34, y: 76 },
  '1-5': { x: 39, y: 80 },
  '1-6': { x: 42, y: 72 },
  '1-7': { x: 36, y: 67 },
  // Ch2 Brobnar (71, 77)
  '2-1': { x: 57, y: 77 },
  '2-2': { x: 63, y: 83 },
  '2-3': { x: 68, y: 76 },
  '2-4': { x: 74, y: 84 },
  '2-5': { x: 79, y: 76 },
  '2-6': { x: 84, y: 70 },
  '2-7': { x: 73, y: 66 },
  // Ch3 Shadows (84, 50)
  '3-1': { x: 80, y: 59 },
  '3-2': { x: 86, y: 56 },
  '3-3': { x: 90, y: 50 },
  '3-4': { x: 83, y: 49 },
  '3-5': { x: 89, y: 43 },
  '3-6': { x: 81, y: 42 },
  '3-7': { x: 75, y: 46 },
  // Ch4 Logos (76, 27)
  '4-1': { x: 68, y: 34 },
  '4-2': { x: 74, y: 33 },
  '4-3': { x: 81, y: 32 },
  '4-4': { x: 85, y: 26 },
  '4-5': { x: 78, y: 24 },
  '4-6': { x: 71, y: 24 },
  '4-7': { x: 75, y: 18 },
  // Ch5 Mars (22, 31)
  '5-1': { x: 14, y: 37 },
  '5-2': { x: 19, y: 35 },
  '5-3': { x: 25, y: 37 },
  '5-4': { x: 29, y: 32 },
  '5-5': { x: 23, y: 29 },
  '5-6': { x: 17, y: 27 },
  '5-7': { x: 24, y: 23 },
  // Ch6 Dis (19, 55)
  '6-1': { x: 13, y: 48 },
  '6-2': { x: 18, y: 51 },
  '6-3': { x: 14, y: 57 },
  '6-4': { x: 20, y: 59 },
  '6-5': { x: 25, y: 55 },
  '6-6': { x: 24, y: 49 },
  '6-7': { x: 19, y: 63 },
  // Ch7 Sanctum (48, 20)
  '7-1': { x: 38, y: 25 },
  '7-2': { x: 43, y: 22 },
  '7-3': { x: 48, y: 25 },
  '7-4': { x: 53, y: 22 },
  '7-5': { x: 58, y: 24 },
  '7-6': { x: 52, y: 17 },
  '7-7': { x: 47, y: 14 },
  // Ch8 Spire (50, 48)
  '8-1': { x: 46, y: 52 },
  '8-2': { x: 54, y: 52 },
  '8-3': { x: 50, y: 44 },
};

const SPIRE_CENTER: MapCoord = { x: 50, y: 48 };
const MIN_MAP_ZOOM = 1.0;
const MAX_MAP_ZOOM = 2.2;
const REGION_BANNER_HIDE_ZOOM = 1.35;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function isOverworldToUiMsg(val: unknown): val is OverworldToUiMsg {
  if (typeof val !== 'object' || val === null) return false;
  const rec = val as Record<string, unknown>;
  return rec.channel === OVERWORLD_PORT_CHANNEL && typeof rec.kind === 'string';
}

function createSvgElement<K extends keyof SVGElementTagNameMap>(
  doc: Document,
  tag: K,
  attrs?: Record<string, string>,
): SVGElementTagNameMap[K] {
  const el = doc.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  }
  return el;
}

/** Crisp custom diegetic biome landmark SVG icon per stage kind. */
function buildLandmarkSvg(doc: Document, kind: StageKind): SVGSVGElement {
  const svg = createSvgElement(doc, 'svg', {
    viewBox: '0 0 36 36',
    class: 'ow-landmark-svg',
    'aria-hidden': 'true',
  });

  if (kind === 'boss') {
    // Horned / Crowned Sovereign Gate
    svg.append(
      createSvgElement(doc, 'path', {
        d: 'M7 31V15L11 11V6L15 11H21L25 6V11L29 15V31H24V21C24 17.5 21.5 15.5 18 15.5C14.5 15.5 12 17.5 12 21V31H7Z',
        fill: 'currentColor',
        stroke: '#fff3c4',
        'stroke-width': '1.6',
        'stroke-linejoin': 'round',
      }),
      createSvgElement(doc, 'path', {
        d: 'M12 10L14.5 4L18 8L21.5 4L24 10Z',
        fill: '#ffd966',
        stroke: '#7c4308',
        'stroke-width': '1.2',
        'stroke-linejoin': 'round',
      }),
      createSvgElement(doc, 'circle', { cx: '18', cy: '23', r: '3', fill: '#ffe792' }),
    );
    return svg;
  }

  if (kind === 'unlock') {
    // Star-Reliquary Chest
    svg.append(
      createSvgElement(doc, 'rect', {
        x: '6',
        y: '14',
        width: '24',
        height: '15',
        rx: '3',
        fill: 'currentColor',
        stroke: '#fff0b8',
        'stroke-width': '1.6',
      }),
      createSvgElement(doc, 'path', {
        d: 'M6 15C6 10.5 11 8 18 8C25 8 30 10.5 30 15H6Z',
        fill: '#f6c453',
        stroke: '#fff0b8',
        'stroke-width': '1.4',
      }),
      createSvgElement(doc, 'path', {
        d: 'M18 13L19.7 17.3L24 18.2L20.5 21L21.5 25.3L18 23L14.5 25.3L15.5 21L12 18.2L16.3 17.3Z',
        fill: '#fff8d6',
      }),
    );
    return svg;
  }

  if (kind === 'minigame') {
    // Clockwork Gear Pavilion
    svg.append(
      createSvgElement(doc, 'path', {
        d: 'M15.5 5H20.5L21.4 8.2C22.4 8.5 23.3 9 24.1 9.6L27.1 8.1L30.2 11.2L28.7 14.2C29.3 15 29.8 15.9 30.1 16.9L33 17.8V22.2L30.1 23.1C29.8 24.1 29.3 25 28.7 25.8L30.2 28.8L27.1 31.9L24.1 30.4C23.3 31 22.4 31.5 21.4 31.8L20.5 34.5H15.5L14.6 31.8C13.6 31.5 12.7 31 11.9 30.4L8.9 31.9L5.8 28.8L7.3 25.8C6.7 25 6.2 24.1 5.9 23.1L3 22.2V17.8L5.9 16.9C6.2 15.9 6.7 15 7.3 14.2L5.8 11.2L8.9 8.1L11.9 9.6C12.7 9 13.6 8.5 14.6 8.2Z',
        fill: 'currentColor',
        stroke: '#fff1c9',
        'stroke-width': '1.4',
        'stroke-linejoin': 'round',
      }),
      createSvgElement(doc, 'circle', {
        cx: '18',
        cy: '20',
        r: '5.5',
        fill: '#1b2234',
        stroke: '#ffe285',
        'stroke-width': '1.6',
      }),
      createSvgElement(doc, 'polygon', { points: '18,16 21,20 18,24 15,20', fill: '#7ef9ff' }),
    );
    return svg;
  }

  if (kind === 'elite') {
    // Twin-Blade Bastion
    svg.append(
      createSvgElement(doc, 'path', {
        d: 'M7 7L29 29M29 7L7 29',
        stroke: '#ffe9a8',
        'stroke-width': '2.6',
        'stroke-linecap': 'round',
      }),
      createSvgElement(doc, 'path', {
        d: 'M18 7L27 11V19.5C27 24.8 23.1 28.7 18 31C12.9 28.7 9 24.8 9 19.5V11L18 7Z',
        fill: 'currentColor',
        stroke: '#fff3cc',
        'stroke-width': '1.6',
        'stroke-linejoin': 'round',
      }),
      createSvgElement(doc, 'path', {
        d: 'M18 12L21.5 18L18 25L14.5 18Z',
        fill: '#ffd36b',
      }),
    );
    return svg;
  }

  if (kind === 'puzzle') {
    // Floating Rune-Monolith
    svg.append(
      createSvgElement(doc, 'polygon', {
        points: '18,4 26,15 21,27 15,27 10,15',
        fill: 'currentColor',
        stroke: '#e3f7ff',
        'stroke-width': '1.6',
        'stroke-linejoin': 'round',
      }),
      createSvgElement(doc, 'path', {
        d: 'M18 9V22M14 15H22',
        stroke: '#a8f0ff',
        'stroke-width': '1.8',
        'stroke-linecap': 'round',
      }),
      createSvgElement(doc, 'ellipse', {
        cx: '18',
        cy: '31',
        rx: '8',
        ry: '2.2',
        fill: 'rgba(130, 232, 255, 0.55)',
      }),
    );
    return svg;
  }

  // Runestone Shrine (tutorial / standard / environment)
  if (kind === 'environment') {
    svg.append(
      createSvgElement(doc, 'circle', {
        cx: '18',
        cy: '18',
        r: '13.5',
        fill: 'none',
        stroke: 'rgba(255, 240, 185, 0.7)',
        'stroke-width': '1.3',
        'stroke-dasharray': '4 3',
      }),
    );
  }
  svg.append(
    createSvgElement(doc, 'path', {
      d: 'M11 29L13 11L18 6L23 11L25 29Z',
      fill: 'currentColor',
      stroke: '#fff2cc',
      'stroke-width': '1.6',
      'stroke-linejoin': 'round',
    }),
    createSvgElement(doc, 'rect', {
      x: '8',
      y: '28',
      width: '20',
      height: '3.8',
      rx: '1.5',
      fill: '#f5d484',
    }),
    createSvgElement(doc, 'polygon', { points: '18,12 21,17.5 18,23 15,17.5', fill: '#fff8d6' }),
  );
  return svg;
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

  // Living Illustrated World Map
  const mapViewportEl = part<HTMLElement>('ow-map-viewport');
  const mapTransformEl = part<HTMLElement>('ow-map-transform');
  const mapImgEl = part<HTMLImageElement>('ow-map-img');
  const mapFxHostEl = part<HTMLElement>('ow-map-fx-canvas');
  const mapFxCanvas = doc.createElement('canvas');
  mapFxCanvas.width = 1280;
  mapFxCanvas.height = 720;
  mapFxCanvas.style.cssText = 'width:100%;height:100%;display:block;pointer-events:none;';
  mapFxHostEl.replaceChildren(mapFxCanvas);
  const mapTrailsLayerEl = part<HTMLElement>('ow-map-trails-layer');
  const mapNodesLayerEl = part<HTMLElement>('ow-map-nodes-layer');
  const mapRegionsLayerEl = part<HTMLElement>('ow-map-regions-layer');
  const mapZoomValEl = part<HTMLElement>('ow-map-zoom-val');
  const mapModeBtn = part<HTMLButtonElement>('ow-map-mode-btn');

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
  const arcadeMinigamesEl = part<HTMLElement>('ow-arcade-minigames');
  const arcadePuzzlesEl = part<HTMLElement>('ow-arcade-puzzles');

  const resolveAsset = (rel: string): string => {
    const r = ui.resourceUrl(rel);
    return r.ok ? r.value : rel;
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
  mapImgEl.src = resolveAsset('images/story/crucible-world-map.webp');
  workshopBustEl.src = resolveAsset('images/story/bust-gluk.webp');

  const setModalOpen = (el: HTMLElement, open: boolean) => {
    el.hidden = !open;
    el.inert = !open;
    if (open) el.removeAttribute('aria-hidden');
    else el.setAttribute('aria-hidden', 'true');
  };

  let disposed = false;
  let mapMode: 'illustrated' | '3d' = 'illustrated';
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

  /* ==================== Illustrated Map Camera & Pan/Zoom ==================== */
  const getMapBaseSize = (): { baseW: number; baseH: number; vpW: number; vpH: number } => {
    const vpW = mapViewportEl.clientWidth || 1280;
    const vpH = mapViewportEl.clientHeight || 720;
    const baseW = mapTransformEl.offsetWidth || vpW;
    const baseH = mapTransformEl.offsetHeight || vpH;
    return { baseW, baseH, vpW, vpH };
  };

  const clampPan = (px: number, py: number, z: number): { x: number; y: number } => {
    const { baseW, baseH, vpW, vpH } = getMapBaseSize();
    const maxX = Math.max(0, (baseW * z - vpW) * 0.5);
    const maxY = Math.max(0, (baseH * z - vpH) * 0.5);
    return {
      x: clamp(px, -maxX, maxX),
      y: clamp(py, -maxY, maxY),
    };
  };

  const applyMapTransform = () => {
    const clamped = clampPan(mapPanX, mapPanY, mapZoom);
    mapPanX = clamped.x;
    mapPanY = clamped.y;
    mapTransformEl.style.transform = `translate3d(${mapPanX.toFixed(1)}px, ${mapPanY.toFixed(1)}px, 0) scale(${mapZoom.toFixed(4)})`;
    mapZoomValEl.textContent = `${Math.round(mapZoom * 100)}%`;

    const showRegions = mapZoom < REGION_BANNER_HIDE_ZOOM;
    mapNodesLayerEl.classList.toggle('is-overview', showRegions);
    mapRegionsLayerEl.classList.toggle('is-zoomed-in', !showRegions);
    mapRegionsLayerEl.style.opacity = showRegions ? '1' : '0';
    mapRegionsLayerEl.style.pointerEvents = showRegions ? '' : 'none';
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
    targetZoom = MIN_MAP_ZOOM;
    targetPanX = 0;
    targetPanY = 0;
  };

  const setMapMode = (mode: 'illustrated' | '3d') => {
    mapMode = mode;
    screen.dataset.mapMode = mode;
    mapModeBtn.textContent = mode === 'illustrated' ? '🗺️ 绘卷星陆 / 3D星盘' : '🌍 返回绘卷星陆';
    tooltipEl.hidden = true;
    syncFxLoop();
  };

  /* ==================== 60fps Dynamic Biome FX Canvas (1280×720) ==================== */
  const fxCtx = mapFxCanvas.getContext('2d');
  const FX_W = 1280;
  const FX_H = 720;

  // Deterministic pre-allocated particle seeds (zero per-frame allocations)
  const untamedSpores = Array.from({ length: 20 }, (_, i) => ({
    x: 245 + ((i * 37) % 280),
    y: 470 + ((i * 53) % 175),
    r: 1.6 + (i % 4) * 0.7,
    speed: 10 + (i % 5) * 4.5,
    phase: i * 0.9,
  }));
  const brobnarEmbers = Array.from({ length: 24 }, (_, i) => ({
    x: 720 + ((i * 43) % 375),
    y: 465 + ((i * 31) % 170),
    r: 1.4 + (i % 3) * 0.85,
    speed: 18 + (i % 6) * 5.2,
    phase: i * 1.13,
  }));
  const spireEmbers = Array.from({ length: 16 }, (_, i) => ({
    angle: (i / 16) * Math.PI * 2,
    radius: 18 + (i % 4) * 14,
    speed: 14 + (i % 5) * 4,
    phase: i * 0.7,
  }));
  const sanctumClouds = Array.from({ length: 7 }, (_, i) => ({
    baseX: 460 + i * 52,
    y: 95 + (i % 3) * 28,
    rx: 42 + (i % 3) * 18,
    ry: 15 + (i % 2) * 7,
    speed: 6.5 + (i % 3) * 2.6,
  }));
  const shadowMists = Array.from({ length: 6 }, (_, i) => ({
    baseX: 955 + (i % 3) * 85,
    y: 280 + Math.floor(i / 3) * 95 + (i % 2) * 22,
    rx: 68 + (i % 3) * 22,
    ry: 24 + (i % 2) * 10,
    phase: i * 1.4,
  }));
  const leyOrigins: readonly { x: number; y: number; color: string }[] = [
    { x: 31 * 12.8, y: 78 * 7.2, color: '#58e8a8' },
    { x: 71 * 12.8, y: 77 * 7.2, color: '#ff8a48' },
    { x: 84 * 12.8, y: 50 * 7.2, color: '#b478ff' },
    { x: 76 * 12.8, y: 27 * 7.2, color: '#52dcff' },
    { x: 22 * 12.8, y: 31 * 7.2, color: '#7aff68' },
    { x: 19 * 12.8, y: 55 * 7.2, color: '#e45aff' },
    { x: 48 * 12.8, y: 20 * 7.2, color: '#ffe48a' },
  ];

  const drawBiomeFxFrame = (t: number) => {
    if (!fxCtx) return;
    fxCtx.clearRect(0, 0, FX_W, FX_H);

    // 1. Drifting sunlit clouds over Sanctum (48%, 20% -> 614, 144)
    fxCtx.save();
    for (const c of sanctumClouds) {
      const span = 340;
      const cx = 445 + (((c.baseX - 445 + t * c.speed) % span) + span) % span;
      const g = fxCtx.createRadialGradient(cx, c.y - 3, 4, cx, c.y, c.rx);
      g.addColorStop(0, 'rgba(255, 249, 224, 0.34)');
      g.addColorStop(0.55, 'rgba(245, 228, 178, 0.16)');
      g.addColorStop(1, 'rgba(255, 245, 210, 0)');
      fxCtx.fillStyle = g;
      fxCtx.beginPath();
      fxCtx.ellipse(cx, c.y, c.rx, c.ry, 0, 0, Math.PI * 2);
      fxCtx.fill();
    }
    fxCtx.restore();

    // 2. Purple twilight mist over Shadows (84%, 50% -> 1075, 360)
    fxCtx.save();
    for (const m of shadowMists) {
      const mx = m.baseX + Math.sin(t * 0.45 + m.phase) * 28;
      const my = m.y + Math.cos(t * 0.35 + m.phase) * 10;
      const g = fxCtx.createRadialGradient(mx, my, 6, mx, my, m.rx);
      g.addColorStop(0, 'rgba(138, 72, 224, 0.24)');
      g.addColorStop(0.6, 'rgba(84, 38, 152, 0.12)');
      g.addColorStop(1, 'rgba(60, 20, 110, 0)');
      fxCtx.fillStyle = g;
      fxCtx.beginPath();
      fxCtx.ellipse(mx, my, m.rx, m.ry, 0, 0, Math.PI * 2);
      fxCtx.fill();
    }
    fxCtx.restore();

    // 3. Turquoise waterfall shimmer & spore sparkles in Untamed (31%, 78% -> 397, 562)
    fxCtx.save();
    const fallX = 398;
    const fallY = 555;
    const fallG = fxCtx.createRadialGradient(fallX, fallY, 6, fallX, fallY, 64);
    fallG.addColorStop(0, `rgba(96, 245, 230, ${0.18 + Math.sin(t * 2.2) * 0.06})`);
    fallG.addColorStop(1, 'rgba(60, 220, 195, 0)');
    fxCtx.fillStyle = fallG;
    fxCtx.beginPath();
    fxCtx.arc(fallX, fallY, 64, 0, Math.PI * 2);
    fxCtx.fill();

    for (const sp of untamedSpores) {
      const life = ((t * sp.speed + sp.phase * 25) % 90) / 90;
      const x = sp.x + Math.sin(t * 1.4 + sp.phase) * 11;
      const y = sp.y - life * 58;
      const alpha = Math.sin(life * Math.PI) * 0.85;
      fxCtx.fillStyle = `rgba(116, 255, 228, ${alpha.toFixed(3)})`;
      fxCtx.beginPath();
      fxCtx.arc(x, y, sp.r, 0, Math.PI * 2);
      fxCtx.fill();
    }
    fxCtx.restore();

    // 4. Glowing rising lava embers in Brobnar (71%, 77% -> 909, 554)
    fxCtx.save();
    const lavaPulse = 0.16 + Math.sin(t * 2.6) * 0.05;
    const lavaG = fxCtx.createRadialGradient(910, 560, 10, 910, 560, 95);
    lavaG.addColorStop(0, `rgba(255, 118, 38, ${lavaPulse.toFixed(3)})`);
    lavaG.addColorStop(1, 'rgba(255, 64, 16, 0)');
    fxCtx.fillStyle = lavaG;
    fxCtx.beginPath();
    fxCtx.arc(910, 560, 95, 0, Math.PI * 2);
    fxCtx.fill();

    for (const em of brobnarEmbers) {
      const life = ((t * em.speed + em.phase * 30) % 100) / 100;
      const x = em.x + Math.sin(t * 2.1 + em.phase) * 14;
      const y = em.y - life * 82;
      const alpha = Math.sin(life * Math.PI) * 0.92;
      fxCtx.fillStyle = life < 0.45
        ? `rgba(255, 225, 115, ${alpha.toFixed(3)})`
        : `rgba(255, 112, 42, ${alpha.toFixed(3)})`;
      fxCtx.beginPath();
      fxCtx.arc(x, y, em.r, 0, Math.PI * 2);
      fxCtx.fill();
    }
    fxCtx.restore();

    // 5. Rotating golden astrolabe rings over Logos (76%, 25% -> 973, 180)
    fxCtx.save();
    fxCtx.translate(76 * 12.8, 25 * 7.2);
    fxCtx.strokeStyle = 'rgba(255, 218, 120, 0.48)';
    fxCtx.lineWidth = 1.6;
    fxCtx.save();
    fxCtx.rotate(t * 0.32);
    fxCtx.setLineDash([12, 8]);
    fxCtx.beginPath();
    fxCtx.arc(0, 0, 54, 0, Math.PI * 2);
    fxCtx.stroke();
    fxCtx.setLineDash([]);
    fxCtx.fillStyle = 'rgba(126, 240, 255, 0.85)';
    fxCtx.beginPath();
    fxCtx.arc(54, 0, 3.2, 0, Math.PI * 2);
    fxCtx.arc(-54, 0, 2.5, 0, Math.PI * 2);
    fxCtx.fill();
    fxCtx.restore();

    fxCtx.save();
    fxCtx.rotate(-t * 0.48);
    fxCtx.strokeStyle = 'rgba(116, 232, 255, 0.44)';
    fxCtx.lineWidth = 1.3;
    fxCtx.setLineDash([6, 6]);
    fxCtx.beginPath();
    fxCtx.arc(0, 0, 35, 0, Math.PI * 2);
    fxCtx.stroke();
    fxCtx.restore();
    fxCtx.restore();

    // 6. Sweeping green UFO tractor beam over Mars (22%, 28% -> 282, 202)
    fxCtx.save();
    const ufoX = 22 * 12.8;
    const ufoY = 28 * 7.2 - 18;
    const sweepAngle = Math.sin(t * 1.15) * 0.26;
    fxCtx.translate(ufoX, ufoY);
    fxCtx.rotate(sweepAngle);
    const beamG = fxCtx.createLinearGradient(0, 0, 0, 96);
    beamG.addColorStop(0, 'rgba(130, 255, 118, 0.46)');
    beamG.addColorStop(0.7, 'rgba(84, 240, 108, 0.16)');
    beamG.addColorStop(1, 'rgba(64, 225, 96, 0)');
    fxCtx.fillStyle = beamG;
    fxCtx.beginPath();
    fxCtx.moveTo(-7, 0);
    fxCtx.lineTo(7, 0);
    fxCtx.lineTo(36, 96);
    fxCtx.lineTo(-36, 96);
    fxCtx.closePath();
    fxCtx.fill();

    // Rising scan rings inside beam
    for (let k = 0; k < 3; k += 1) {
      const p = ((t * 0.65 + k / 3) % 1);
      const ry = 88 - p * 78;
      const rx = 8 + (ry / 96) * 26;
      fxCtx.strokeStyle = `rgba(170, 255, 150, ${(Math.sin(p * Math.PI) * 0.55).toFixed(3)})`;
      fxCtx.lineWidth = 1.2;
      fxCtx.beginPath();
      fxCtx.ellipse(0, ry, rx, rx * 0.28, 0, 0, Math.PI * 2);
      fxCtx.stroke();
    }
    fxCtx.restore();

    // 7. Swirling violet vortex rings in Dis (19%, 55% -> 243, 396)
    fxCtx.save();
    fxCtx.translate(19 * 12.8, 55 * 7.2);
    for (let ring = 0; ring < 3; ring += 1) {
      const phase = ((t * 0.45 + ring / 3) % 1);
      const rad = 58 * (1 - phase * 0.68);
      const alpha = Math.sin(phase * Math.PI) * 0.48;
      fxCtx.save();
      fxCtx.rotate(t * (0.7 + ring * 0.25) * (ring % 2 === 0 ? 1 : -1));
      fxCtx.strokeStyle = `rgba(218, 92, 255, ${alpha.toFixed(3)})`;
      fxCtx.lineWidth = 1.8;
      fxCtx.beginPath();
      fxCtx.ellipse(0, 0, rad, rad * 0.52, 0, 0, Math.PI * 1.45);
      fxCtx.stroke();
      fxCtx.restore();
    }
    fxCtx.restore();

    // 8. Golden ley-line pulses + Spire embers at (50%, 48% -> 640, 346)
    const spireX = SPIRE_CENTER.x * 12.8;
    const spireY = SPIRE_CENTER.y * 7.2;
    fxCtx.save();
    for (let i = 0; i < leyOrigins.length; i += 1) {
      const orig = leyOrigins[i]!;
      const p = ((t * 0.28 + i * 0.17) % 1);
      const mx = (orig.x + spireX) * 0.5 + (orig.y - spireY) * 0.08;
      const my = (orig.y + spireY) * 0.5 - (orig.x - spireX) * 0.08;
      const inv = 1 - p;
      const px = inv * inv * orig.x + 2 * inv * p * mx + p * p * spireX;
      const py = inv * inv * orig.y + 2 * inv * p * my + p * p * spireY;
      const a = Math.sin(p * Math.PI) * 0.85;
      const g = fxCtx.createRadialGradient(px, py, 0, px, py, 9);
      g.addColorStop(0, `rgba(255, 245, 190, ${a.toFixed(3)})`);
      g.addColorStop(0.5, orig.color + '88');
      g.addColorStop(1, 'rgba(255, 215, 96, 0)');
      fxCtx.fillStyle = g;
      fxCtx.beginPath();
      fxCtx.arc(px, py, 9, 0, Math.PI * 2);
      fxCtx.fill();
    }

    const spirePulse = 0.24 + Math.sin(t * 2.1) * 0.08;
    const spireG = fxCtx.createRadialGradient(spireX, spireY, 4, spireX, spireY, 68);
    spireG.addColorStop(0, `rgba(255, 232, 138, ${spirePulse.toFixed(3)})`);
    spireG.addColorStop(0.55, 'rgba(245, 184, 62, 0.09)');
    spireG.addColorStop(1, 'rgba(245, 184, 62, 0)');
    fxCtx.fillStyle = spireG;
    fxCtx.beginPath();
    fxCtx.arc(spireX, spireY, 68, 0, Math.PI * 2);
    fxCtx.fill();

    for (const se of spireEmbers) {
      const life = ((t * se.speed * 0.012 + se.phase) % 1);
      const x = spireX + Math.cos(se.angle + t * 0.4) * se.radius * (1 - life * 0.35);
      const y = spireY + 12 - life * 72;
      const a = Math.sin(life * Math.PI) * 0.9;
      fxCtx.fillStyle = `rgba(255, 235, 148, ${a.toFixed(3)})`;
      fxCtx.beginPath();
      fxCtx.arc(x, y, 1.9, 0, Math.PI * 2);
      fxCtx.fill();
    }
    fxCtx.restore();
  };

  const stopFxLoop = () => {
    if (fxRafId !== null) {
      cancelAnimationFrame(fxRafId);
      fxRafId = null;
    }
  };

  const stepFxAndCamera = (nowMs: number) => {
    if (disposed || screen.hidden || mapMode !== 'illustrated') {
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
        mapZoom += dz * 0.16;
        mapPanX += dx * 0.16;
        mapPanY += dy * 0.16;
        applyMapTransform();
      } else if (mapZoom !== targetZoom || mapPanX !== targetPanX || mapPanY !== targetPanY) {
        mapZoom = targetZoom;
        mapPanX = targetPanX;
        mapPanY = targetPanY;
        applyMapTransform();
      }
    }

    drawBiomeFxFrame(t);
    fxRafId = requestAnimationFrame(stepFxAndCamera);
  };

  const syncFxLoop = () => {
    const shouldRun = !disposed && !screen.hidden && mapMode === 'illustrated';
    if (shouldRun && fxRafId === null) {
      applyMapTransform();
      fxRafId = requestAnimationFrame(stepFxAndCamera);
    } else if (!shouldRun) {
      stopFxLoop();
    }
  };

  const visibilityObserver = new MutationObserver(() => {
    syncFxLoop();
  });
  visibilityObserver.observe(screen, { attributes: true, attributeFilter: ['hidden'] });

  /* ==================== Illustrated Map Rendering (Trails / Nodes / Regions) ==================== */
  const renderMapTrails = (save: CampaignSaveState) => {
    const svg = createSvgElement(doc, 'svg', {
      class: 'ow-trails-svg',
      viewBox: '0 0 1600 900',
      preserveAspectRatio: 'none',
    });

    const toSvg = (c: MapCoord) => ({ x: c.x * 16, y: c.y * 9 });
    const spirePt = toSvg(SPIRE_CENTER);

    // 1. Golden ley-lines from chapters 1..7 to Central Forgespire (50, 48)
    for (let ch = 1 as CampaignChapterId; ch <= 7; ch = (ch + 1) as CampaignChapterId) {
      const bossId = `${ch}-7`;
      const bossCoord = STAGE_MAP_COORDS[bossId] ?? CHAPTER_MAP_CENTERS[ch];
      const p1 = toSvg(bossCoord);
      const mx = (p1.x + spirePt.x) * 0.5 + (p1.y - spirePt.y) * 0.1;
      const my = (p1.y + spirePt.y) * 0.5 - (p1.x - spirePt.x) * 0.1;
      const bossCleared = Boolean(save.clearedStages[bossId]);
      const chUnlocked = getStagesByChapter(ch).some((s) => getPinState(save, s).state !== 'locked');

      svg.append(
        createSvgElement(doc, 'path', {
          class:
            'ow-leyline-path' +
            (chUnlocked ? ' is-unlocked' : '') +
            (bossCleared ? ' is-cleared' : ''),
          d: `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${spirePt.x.toFixed(1)} ${spirePt.y.toFixed(1)}`,
          fill: 'none',
        }),
      );
    }

    // 2. Smooth Catmull-Rom winding trails inside each chapter (1..8)
    for (let ch = 1 as CampaignChapterId; ch <= 8; ch = (ch + 1) as CampaignChapterId) {
      const stages = getStagesByChapter(ch);
      const pts = stages.map((st) => toSvg(STAGE_MAP_COORDS[st.id] ?? CHAPTER_MAP_CENTERS[ch]));

      for (let i = 0; i < stages.length - 1; i += 1) {
        const p0 = pts[Math.max(0, i - 1)]!;
        const p1 = pts[i]!;
        const p2 = pts[i + 1]!;
        const p3 = pts[Math.min(pts.length - 1, i + 2)]!;

        const c1x = p1.x + (p2.x - p0.x) / 6;
        const c1y = p1.y + (p2.y - p0.y) / 6;
        const c2x = p2.x - (p3.x - p1.x) / 6;
        const c2y = p2.y - (p3.y - p1.y) / 6;

        const nextStage = stages[i + 1]!;
        const nextPin = getPinState(save, nextStage);
        const unlocked = nextPin.state !== 'locked';
        const cleared = Boolean(save.clearedStages[nextStage.id]);

        svg.append(
          createSvgElement(doc, 'path', {
            class:
              `ow-trail-path ch-${ch}` +
              (unlocked ? ' is-unlocked' : '') +
              (cleared ? ' is-cleared' : ''),
            d: `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`,
            fill: 'none',
          }),
        );
      }
    }

    mapTrailsLayerEl.replaceChildren(svg);
  };

  const renderMapNodes = (save: CampaignSaveState, frontierStageId: string) => {
    const chMetaMap = new Map(CHAPTER_META.map((m) => [m.id, m]));
    const nodes: HTMLElement[] = [];

    for (const stage of ALL_CAMPAIGN_STAGES) {
      const coord = STAGE_MAP_COORDS[stage.id] ?? CHAPTER_MAP_CENTERS[stage.chapter];
      const info = getPinState(save, stage);
      const meta = chMetaMap.get(stage.chapter);
      const shortName = (stage.name.split(' · ')[0] ?? stage.name).trim();

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className =
        `ow-map-node state-${info.state} is-${info.state} kind-${stage.kind} ch-${stage.chapter}` +
        (stage.kind === 'boss' ? ' is-boss' : '') +
        (stage.chapter === activeChapter ? ' is-active-chapter' : '') +
        (selectedStageId === stage.id ? ' is-selected' : '') +
        (frontierStageId === stage.id ? ' is-frontier' : '');
      btn.setAttribute('data-stage-id', stage.id);
      btn.setAttribute('data-kind', stage.kind);
      btn.setAttribute('data-chapter', String(stage.chapter));
      btn.style.left = `${coord.x}%`;
      btn.style.top = `${coord.y}%`;
      if (meta) btn.style.setProperty('--ch-accent', meta.accentColor);

      const beacon = doc.createElement('span');
      beacon.className = 'ow-node-beacon';
      beacon.setAttribute('aria-hidden', 'true');

      const iconWrap = doc.createElement('span');
      iconWrap.className = 'ow-node-icon';
      iconWrap.append(buildLandmarkSvg(doc, stage.kind));

      const label = doc.createElement('span');
      label.className = 'ow-node-label';
      label.textContent = `${stage.id} ${shortName}`;

      const stars = doc.createElement('span');
      stars.className = 'ow-node-stars';
      if (info.state === 'locked') {
        stars.textContent = '🔒';
      } else if (info.stars > 0) {
        stars.textContent = `${'★'.repeat(info.stars)}${'☆'.repeat(3 - info.stars)}`;
      } else {
        stars.textContent = '☆☆☆';
      }

      btn.append(beacon, iconWrap, label, stars);
      nodes.push(btn);
    }

    mapNodesLayerEl.replaceChildren(...nodes);
  };

  const renderMapRegions = (save: CampaignSaveState) => {
    const banners: HTMLElement[] = [];

    for (const meta of CHAPTER_META) {
      const coord = CHAPTER_MAP_CENTERS[meta.id];
      const stages = getStagesByChapter(meta.id);
      const cleared = stages.filter((s) => Boolean(save.clearedStages[s.id])).length;
      const unlocked = meta.id === 1 || stages.some((s) => getPinState(save, s).state !== 'locked');

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className =
        `ow-region-banner ch-${meta.id}` +
        (activeChapter === meta.id ? ' is-active' : '') +
        (!unlocked ? ' is-locked' : '');
      btn.setAttribute('data-chapter', String(meta.id));
      btn.style.left = `${coord.x}%`;
      btn.style.top = `${coord.y}%`;
      btn.style.setProperty('--ch-accent', meta.accentColor);

      const crest = doc.createElement('img');
      crest.className = 'ow-region-crest';
      crest.src = meta.houseId === 'spire' ? resolveAsset('images/crown-3.svg') : houseIconUrl(meta.houseId);
      crest.alt = '';
      crest.setAttribute('aria-hidden', 'true');

      const textCol = doc.createElement('span');
      textCol.className = 'ow-region-text';
      const title = doc.createElement('strong');
      title.className = 'ow-region-title';
      title.textContent = meta.name;
      const sub = doc.createElement('span');
      sub.className = 'ow-region-sub';
      sub.textContent = unlocked ? `${meta.biomeName} · ${cleared}/${stages.length}` : `${meta.biomeName} · 🔒`;
      textCol.append(title, sub);

      btn.append(crest, textCol);
      banners.push(btn);
    }

    mapRegionsLayerEl.replaceChildren(...banners);
    applyMapTransform();
  };

  const renderIllustratedMap = (save: CampaignSaveState, frontierStageId: string) => {
    renderMapTrails(save);
    renderMapNodes(save, frontierStageId);
    renderMapRegions(save);
  };

  /* ==================== Top Bar & Bottom Ribbon ==================== */
  const renderTopBar = (save: CampaignSaveState, prog: ReturnType<typeof computeProgressSummary>) => {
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

  const showHoverTooltipForStage = (stageId: string, clientX: number, clientY: number) => {
    try {
      const st = getStageById(stageId);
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

  /* ==================== Right Stage Briefing Drawer ==================== */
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
      setModalOpen(cutsceneModalEl, false);
      setModalOpen(dlgModalEl, false);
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

          const finishVictory = () => {
            if (nextId) {
              const coord = STAGE_MAP_COORDS[nextId];
              if (coord) focusMapCoord(coord, Math.max(targetZoom, 1.55), 110);
              postToEngine({ channel: OVERWORLD_PORT_CHANNEL, kind: 'focus-stage', stageId: nextId });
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
    const prog = computeProgressSummary(save);
    renderTopBar(save, prog);
    renderIllustratedMap(save, prog.currentStageId);
    renderBottomRibbon(save);
    renderDrawer(save);
    if (!podsModalEl.hidden) renderPodsModal();
    if (!workshopModalEl.hidden) renderWorkshopModal();
    if (!arcadeModalEl.hidden) renderArcadeModal();
  };

  /* ==================== Illustrated Map Pointer Drag, Wheel Zoom & Hover ==================== */
  mapViewportEl.addEventListener('pointerdown', (event) => {
    if (mapMode !== 'illustrated' || event.button !== 0) return;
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
    if (mapMode !== 'illustrated') return;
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

  mapNodesLayerEl.addEventListener('pointerout', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    const node = target?.closest<HTMLElement>('.ow-map-node');
    if (!node) return;
    const related = event.relatedTarget instanceof Element ? event.relatedTarget : null;
    if (related && node.contains(related)) return;
    tooltipEl.hidden = true;
  }, { signal: ui.signal });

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
        if (mapMode !== '3d') return;
        if (!msg.stageId) {
          tooltipEl.hidden = true;
          return;
        }
        const rect = screen.getBoundingClientRect();
        showHoverTooltipForStage(msg.stageId, rect.left + msg.screenX, rect.top + msg.screenY);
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
    if (suppressNextClick) {
      suppressNextClick = false;
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    // Close meta modals when clicking backdrop
    if (target === podsModalEl || target === workshopModalEl || target === arcadeModalEl) {
      setModalOpen(podsModalEl, false);
      setModalOpen(workshopModalEl, false);
      setModalOpen(arcadeModalEl, false);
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

    // Map zoom & mode controls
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
    if (action === 'ow-toggle-map-mode') {
      setMapMode(mapMode === 'illustrated' ? '3d' : 'illustrated');
      return;
    }

    if (action === 'ow-back-menu') {
      tooltipEl.hidden = true;
      drawerEl.hidden = true;
      callbacks.showMenu();
      return;
    }
    if (action === 'ow-reset-camera') {
      resetWorldMapView();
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
      renderAllOverworld();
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
      focusMapCoord(CHAPTER_MAP_CENTERS[ch], 1.75, selectedStageId ? 90 : 0);
      postToEngine({ channel: OVERWORLD_PORT_CHANNEL, kind: 'focus-chapter', chapter: ch });
      renderAllOverworld();
      return;
    }

    // Map landmark node OR bottom compact stage pill click
    const stBtn = target.closest<HTMLButtonElement>('[data-stage-id]');
    if (stBtn) {
      const stageId = stBtn.getAttribute('data-stage-id')!;
      const st = getStageById(stageId);
      activeChapter = st.chapter;
      selectedStageId = stageId;
      tooltipEl.hidden = true;
      const coord = STAGE_MAP_COORDS[stageId] ?? CHAPTER_MAP_CENTERS[st.chapter];
      focusMapCoord(coord, Math.max(targetZoom, 1.65), 115);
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

  const cleanup = () => {
    disposed = true;
    stopFxLoop();
    visibilityObserver.disconnect();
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
      tooltipEl.hidden = true;
      activeCutscene = null;
      activeDialogue = null;
      setModalOpen(cutsceneModalEl, false);
      setModalOpen(dlgModalEl, false);
      setModalOpen(podsModalEl, false);
      setModalOpen(workshopModalEl, false);
      setModalOpen(arcadeModalEl, false);
      screen.dataset.mapMode = mapMode;
      mapZoom = MIN_MAP_ZOOM;
      targetZoom = MIN_MAP_ZOOM;
      mapPanX = 0;
      mapPanY = 0;
      targetPanX = 0;
      targetPanY = 0;
      syncProgressToEngine();
      postToEngine({ channel: OVERWORLD_PORT_CHANNEL, kind: 'sync' });
      renderAllOverworld();
      applyMapTransform();
      syncFxLoop();
    },
    refresh() {
      renderAllOverworld();
      syncFxLoop();
    },
    syncProgress() {
      syncProgressToEngine();
    },
    dispose() {
      cleanup();
    },
  };
}
