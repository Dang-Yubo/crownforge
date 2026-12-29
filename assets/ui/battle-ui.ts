import type { UiInstance } from '@forgeax/engine/ui';
import {
  resolveCharacterBustPath,
  type BattleMatchConfig,
  type BattleMatchStats,
  type ComicEmotion,
  type EnvironmentId,
  type StageConfig,
} from '../shared/campaign-contracts.ts';
import {
  KEYFORGE_CARDS,
  KEYFORGE_HOUSES,
  type HouseId,
  type KeyforgeCard,
  type RarityZh,
} from '../shared/keyforge-cards.ts';
import { cardTier } from '../shared/card-rarity.ts';
import { performOneAiStep } from '../game/ai-player.ts';
import { getTemporaryStatuses } from '../game/temp-status-projector.ts';
import {
  artifactHasOmni,
  canCreatureAction,
  canCreatureEnterMiddle,
  canCreatureFight,
  canCreatureReap,
  canDiscardHandCard,
  canPlayHandCard,
  canUseArtifact,
  canUseCreature,
  cancelPendingChoice,
  chainDrawPenalty,
  chooseHouse,
  chooseSecondaryHouse,
  createBattleState,
  creatureHasOmni,
  creatureKeywords,
  discardHandCard,
  endTurn,
  fightWithCreature,
  getBattleMatchStats,
  getCreaturePower,
  getCrownsToWin,
  getEligibleFightTargets,
  getEligibleHousesToChoose,
  getEligibleSecondaryHouses,
  getForgeCost,
  getRemainingArmor,
  HOUSE_NAMES_ZH,
  isBattlelineFull,
  isHouseActive,
  isInCheck,
  MAX_BATTLELINE_CREATURES,
  playHandCard,
  reapWithCreature,
  renderPerspectiveText,
  resolveArchiveChoice,
  resolveMulligan,
  resolvePendingChoice,
  useArtifactAction,
  useCreatureAction,
} from '../game/battle-engine.ts';
import type { ArtifactInPlay, BattleFxEvent, BattleState, CardInstance, CreatureInPlay, PlayerSide } from '../game/battle-types.ts';
import {
  advanceTutorialOnAction,
  crackVaultCrate,
  dismissTutorialBanner,
  ensureCampaignHooksRegistered,
  evaluateStageObjectives,
  finishLastStandPrep,
  getActiveTutorialStep,
  getAwakenedRelicIds,
  getPodById,
  getRelicById,
  getRelicHudStatus,
  getStageStarRewards,
  getTutorialSteps,
  isTutorialActionAllowed,
  loadCampaignSave,
  recordSeenCards,
  resolveDevilBargain,
  setBattleSpeed,
  useBoulderThrow,
  type BossCutscenePayload,
  type BoulderThrowKind,
  type DevilBargainOffer,
  type TutorialActionQuery,
  type VaultCrateSlot,
} from '../game/campaign/index.ts';
import { getPlayableDecks, saveOrUpdateDeck } from '../game/deck-storage.ts';
import {
  generateRandomArchonDeck,
  PRESET_DECKS,
  type ArchonDeck,
} from '../game/decks.ts';
import { defaultPvpServerUrl, PvpClient } from '../game/pvp-client.ts';
import type { DecklistModalController } from './decklist-modal.ts';
import {
  FOG_SHROUD_CARD_SVG,
  isCreatureHiddenByFog,
  maskLogTextForFog,
  shouldMaskVisualCardEvent,
} from './fog-mask.ts';
import { sfx } from './sfx.ts';

const ENVIRONMENT_META: Readonly<Record<EnvironmentId, { readonly title: string; readonly desc: string }>> = {
  none: { title: '', desc: '' },
  'volcanic-rockfall': { title: '🌋 熔岩落石', desc: '每第 3 回合开始，所有非侧翼生物受到 1 点伤害。' },
  'blackmarket-tax': { title: '💰 黑市暗税', desc: '回合结束时持有 ≥8 琥珀将向对手渗漏 1 琥珀。' },
  'quantum-surge': { title: '⚡ 量子涌动', desc: '每回合双方打出的第 1 张行动牌额外抽 1 牌。' },
  'orbital-scan': { title: '🛰 轨道扫描', desc: '手牌含 ≥4 张同势力牌时，本回合首个登场生物重整入场。' },
  'soul-tax': { title: '💀 灵魂税', desc: '每回合首个被摧毁生物的操控者失 1 琥珀、对手 +1 琥珀。' },
  'holy-blessing': { title: '✨ 圣光赐福', desc: '每回合首次治疗受伤生物额外 +1 琥珀。' },
  'spire-allies': { title: '✦ 锻塔盟友', desc: '七族友军每回合轮替为你降下专属赐福。' },
};

const BOWLING_SKILL_META: Readonly<Record<BoulderThrowKind, {
  readonly icon: string;
  readonly name: string;
  readonly desc: string;
  readonly bonus: string;
  readonly tourDesc: string;
}>> = {
  boulder: {
    icon: '🪨',
    name: '苍穹滚石',
    desc: '对 1 名敌方生物造成 6 点伤害；击杀后的溢出伤害沿敌方战线继续向旁贯穿。',
    bonus: '连倒 2 / 3 敌奖 +2 / +3 琥珀 · 每回合补满',
    tourDesc: '对 1 名敌方生物造成 6 点伤害，溢出伤害沿战线继续贯穿。',
  },
  barrel: {
    icon: '🛢',
    name: '烈焰酒桶',
    desc: '轰击主目标与左右相邻敌方生物，各造成 3 点范围伤害。',
    bonus: '连倒 2 / 3 敌奖 +2 / +3 琥珀 · 每回合补满',
    tourDesc: '对目标与左右相邻敌人各造成 3 点范围伤害。',
  },
  horn: {
    icon: '📯',
    name: '震荡号角',
    desc: '将指定敌方生物与相邻生物互换站位，用来调整阵型制造连倒全中。',
    bonus: '不限势力免费发动 · 每回合补满',
    tourDesc: '将指定敌人与相邻敌人互换站位，聚拢脆皮打出连倒全中（2/3 连倒奖 +2/+3 琥珀）。',
  },
};

const BOWLING_TOUR_ORDER: readonly BoulderThrowKind[] = ['boulder', 'barrel', 'horn'];

const COMIC_EMOTION_BADGE: Readonly<Record<ComicEmotion, string>> = {
  normal: '',
  exclaim: '!',
  idea: '💡',
  laugh: '♪',
  angry: '💢',
  shock: '?!',
};

export interface CampaignBattleResult {
  readonly won: boolean;
  readonly turns: number;
  readonly playerCrowns: number;
  readonly aiCrowns: number;
  readonly stats?: BattleMatchStats;
}

const HOUSE_ICON: Record<HouseId, string> = Object.fromEntries(
  KEYFORGE_HOUSES.map((h) => [h.id, h.icon]),
) as Record<HouseId, string>;

const CARD_BY_NAME = new Map<string, KeyforgeCard>(KEYFORGE_CARDS.map((c) => [c.name, c]));
const CARD_BY_NUM = new Map<string, KeyforgeCard>(KEYFORGE_CARDS.map((c) => [c.number, c]));

function rarityFrameFile(rarity: RarityZh, number: string): string {
  switch (cardTier({ rarity, number })) {
    case '普通': return 'images/frame-minion-common.svg';
    case '稀有': return 'images/frame-minion-uncommon.svg';
    case '史诗': return 'images/frame-minion-rare.svg';
    case '传说': return 'images/frame-minion-special.svg';
  }
}

export interface BattleUiController {
  openSetup(preselectPlayerDeckId?: string): void;
  openPvpLobby(): void;
  startCampaignStage(
    stage: StageConfig,
    playerDeck: ArchonDeck,
    onExit: (result: CampaignBattleResult) => void,
  ): void;
  dispose(): void;
}

export function installBattleUi(
  root: ShadowRoot,
  ui: Pick<UiInstance, 'signal' | 'resourceUrl'>,
  decklistModal: DecklistModalController,
  callbacks: {
    showSetup(): void;
    showPvpLobby(): void;
    showBattle(): void;
    showMenu(): void;
    openRulebook(): void;
  },
): BattleUiController {
  ensureCampaignHooksRegistered();
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  const setupScreen = root.querySelector<HTMLElement>('[data-screen="pve-setup"]');
  const pvpLobbyScreen = root.querySelector<HTMLElement>('[data-screen="pvp-lobby"]');
  const battleScreen = root.querySelector<HTMLElement>('[data-screen="battle"]');
  if (!setupScreen || !pvpLobbyScreen || !battleScreen) throw new Error('CrownForge battle screens missing');

  const part = <T extends HTMLElement>(name: string): T => {
    const el = root.querySelector<T>(`[data-ui-part="${name}"]`);
    if (!el) throw new Error(`Missing battle UI part: ${name}`);
    return el;
  };

  // Setup & PvP Lobby parts
  const playerDeckListEl = part<HTMLElement>('pve-player-decks');
  const aiDeckListEl = part<HTMLElement>('pve-ai-decks');
  const saveRandomBtn = part<HTMLButtonElement>('pve-save-random-btn');

  const pvpDeckListEl = part<HTMLElement>('pvp-decks');
  const pvpCreateBtn = part<HTMLButtonElement>('pvp-create-btn');
  const pvpWaitingBox = part<HTMLElement>('pvp-waiting-box');
  const pvpCodeDisplay = part<HTMLElement>('pvp-code-display');
  const pvpWaitStatus = part<HTMLElement>('pvp-wait-status');
  const pvpCodeInput = part<HTMLInputElement>('pvp-code-input');
  const pvpServerInput = part<HTMLInputElement>('pvp-server-input');
  const pvpErrorMsg = part<HTMLElement>('pvp-error-msg');
  pvpServerInput.value = defaultPvpServerUrl();

  const decisionRestorePill = part<HTMLButtonElement>('decision-restore-pill');

  // Battle parts
  const battleViewport = part<HTMLElement>('battle-viewport');
  const battleShellEl = part<HTMLElement>('battle-shell');
  const battlefieldEl = part<HTMLElement>('battlefield');
  const aiCrownImg = part<HTMLImageElement>('ai-crown-img');
  const aiCrownBox = aiCrownImg.closest<HTMLElement>('.archon-crown-box');
  const aiCrownGoalEl = part<HTMLElement>('ai-crown-goal');
  const aiAmberBox = part<HTMLElement>('ai-amber-box');
  const aiAmberEl = part<HTMLElement>('ai-amber');
  const aiForgeCostEl = part<HTMLElement>('ai-forge-cost');
  const aiCheckEl = part<HTMLElement>('ai-check');
  const aiDeckNameEl = part<HTMLElement>('ai-deck-name');
  const aiHousesEl = part<HTMLElement>('ai-houses');
  const aiPilesEl = part<HTMLElement>('ai-piles');
  const bossTraitsRowEl = part<HTMLElement>('boss-traits-row');
  const aiDeckWidget = part<HTMLElement>('ai-deck-widget');
  const aiDiscardWidget = part<HTMLElement>('ai-discard-widget');
  const aiDeckCountEl = part<HTMLElement>('ai-deck-count');
  const aiDiscardCountEl = part<HTMLElement>('ai-discard-count');
  const aiChainCountEl = part<HTMLElement>('ai-chain-count');
  const aiChainTipEl = part<HTMLElement>('ai-chain-tip');
  const aiChainWidget = part<HTMLElement>('ai-chain-widget');
  const aiArchiveWidget = part<HTMLElement>('ai-archive-widget');
  const aiArchiveCountEl = part<HTMLElement>('ai-archive-count');
  const aiArchiveTextEl = part<HTMLElement>('ai-archive-text');
  const aiArtifactsEl = part<HTMLElement>('ai-artifacts');
  const aiBattlelineEl = part<HTMLElement>('ai-battleline');
  const aiTempStatusEl = part<HTMLElement>('ai-temp-status');
  const playerTempStatusEl = part<HTMLElement>('player-temp-status');
  const speedToggleBtn = part<HTMLButtonElement>('battle-speed-btn');
  const sfxToggleBtn = part<HTMLButtonElement>('battle-sfx-btn');
  const syncSfxLabel = () => {
    sfxToggleBtn.textContent = sfx.isMuted() ? '音效:关' : '音效:开';
    sfxToggleBtn.classList.toggle('is-muted', sfx.isMuted());
  };
  syncSfxLabel();

  const tutorialBannerEl = part<HTMLElement>('tutorial-banner');
  const tutorialBustImgEl = part<HTMLImageElement>('tutorial-bust-img');
  const tutorialEmotionEl = part<HTMLElement>('tutorial-emotion');
  const tutorialSpeakerNameEl = part<HTMLElement>('tutorial-speaker-name');
  const tutorialStepPillEl = part<HTMLElement>('tutorial-step-pill');
  const tutorialTitleEl = part<HTMLElement>('tutorial-banner-title');
  const tutorialTextEl = part<HTMLElement>('tutorial-banner-text');

  // Center-screen blocking tutorial briefing modal
  const tutorialModalEl = part<HTMLElement>('tutorial-modal');
  const tutorialModalBustEl = part<HTMLImageElement>('tutorial-modal-bust');
  const tutorialModalSpeakerEl = part<HTMLElement>('tutorial-modal-speaker');
  const tutorialModalStepEl = part<HTMLElement>('tutorial-modal-step');
  const tutorialModalTagEl = part<HTMLElement>('tutorial-modal-tag');
  const tutorialModalTitleEl = part<HTMLElement>('tutorial-modal-title');
  const tutorialModalCardBoxEl = part<HTMLElement>('tutorial-modal-card-box');
  const tutorialModalCardImgEl = part<HTMLImageElement>('tutorial-modal-card-img');
  const tutorialModalCardPillsEl = part<HTMLElement>('tutorial-modal-card-pills');
  const tutorialModalWhyEl = part<HTMLElement>('tutorial-modal-why');
  const tutorialModalHowBoxEl = part<HTMLElement>('tutorial-modal-how-box');
  const tutorialModalHowEl = part<HTMLElement>('tutorial-modal-how');
  const tutorialModalCtaEl = part<HTMLButtonElement>('tutorial-modal-cta');
  const tutorialModalSkipBtnEl = part<HTMLButtonElement>('tutorial-modal-skip-btn');

  // Stage 1-4 Center-Screen Ancient Pottery Jar Stone Altar (6-Choose-3)
  const vaultModalEl = part<HTMLElement>('vault-picker-modal');
  const vaultAltarRoundEl = part<HTMLElement>('vault-altar-round');
  const vaultAltarCountEl = part<HTMLElement>('vault-altar-count');
  const vaultAltarGridEl = part<HTMLElement>('vault-altar-grid');
  const vaultAltarLogEl = part<HTMLElement>('vault-altar-log');
  const vaultAltarDoneBtnEl = part<HTMLButtonElement>('vault-altar-done-btn');
  const minigameStripEl = part<HTMLElement>('minigame-strip');
  const bowlingDockEl = part<HTMLElement>('bowling-dock');
  const bowlingTourScrimEl = part<HTMLElement>('bowling-tour-scrim');
  const bowlingTourPopoverEl = part<HTMLElement>('bowling-tour-popover');
  const btpTitleEl = part<HTMLElement>('btp-title');
  const btpStepEl = part<HTMLElement>('btp-step');
  const btpDescEl = part<HTMLElement>('btp-desc');
  const btpNextBtnEl = part<HTMLButtonElement>('btp-next-btn');
  const bossPhaseBannerEl = part<HTMLElement>('boss-phase-banner');
  const bossPhasePortraitEl = part<HTMLImageElement>('boss-phase-portrait');
  const bossPhaseTagEl = part<HTMLElement>('boss-phase-tag');
  const bossPhaseTitleEl = part<HTMLElement>('boss-phase-title');
  const bossPhaseQuoteEl = part<HTMLElement>('boss-phase-quote');

  const turnNumEl = part<HTMLElement>('turn-number');
  const turnSideEl = part<HTMLElement>('turn-side');
  const turnHouseEl = part<HTMLElement>('turn-house');
  const turnFirstRuleEl = part<HTMLElement>('turn-first-rule');
  const turnPromptEl = part<HTMLElement>('turn-prompt');
  const turnActionsEl = part<HTMLElement>('turn-actions');

  const centerDecisionEl = part<HTMLElement>('center-decision');
  const decisionPeekBtn = centerDecisionEl.querySelector<HTMLButtonElement>('[data-ui-action="decision-hide"]');
  const decisionTitleEl = part<HTMLElement>('decision-title');
  const decisionSubEl = part<HTMLElement>('decision-sub');
  const decisionBodyEl = part<HTMLElement>('decision-body');
  const cardActionDockEl = part<HTMLElement>('card-action-dock');

  const playerBattlelineEl = part<HTMLElement>('player-battleline');
  const playerArtifactsEl = part<HTMLElement>('player-artifacts');
  const playerCrownImg = part<HTMLImageElement>('player-crown-img');
  const playerCrownBox = playerCrownImg.closest<HTMLElement>('.archon-crown-box');
  const playerCrownGoalEl = part<HTMLElement>('player-crown-goal');
  const playerAmberBox = part<HTMLElement>('player-amber-box');
  const playerAmberEl = part<HTMLElement>('player-amber');
  const playerForgeCostEl = part<HTMLElement>('player-forge-cost');
  const playerBuffsRowEl = part<HTMLElement>('player-buffs-row');
  const playerCheckEl = part<HTMLElement>('player-check');
  const playerDeckWidget = part<HTMLElement>('player-deck-widget');
  const playerDiscardWidget = part<HTMLElement>('player-discard-widget');
  const playerDeckCountEl = part<HTMLElement>('player-deck-count');
  const playerDiscardCountEl = part<HTMLElement>('player-discard-count');
  const playerChainCountEl = part<HTMLElement>('player-chain-count');
  const playerChainTipEl = part<HTMLElement>('player-chain-tip');
  const playerChainWidget = part<HTMLElement>('player-chain-widget');
  const playerArchiveWidget = part<HTMLElement>('player-archive-widget');
  const playerArchiveCountEl = part<HTMLElement>('player-archive-count');
  const playerArchiveListEl = part<HTMLElement>('player-archive-list');
  const playerHandEl = part<HTMLElement>('player-hand');
  const playerHousesEl = part<HTMLElement>('player-houses');
  const endTurnBtn = part<HTMLButtonElement>('end-turn-btn');
  const logRailEl = part<HTMLElement>('battle-log-rail');

  // Floating overlays & FX layers
  const hoverPreviewEl = part<HTMLElement>('hover-preview');
  const hoverPreviewImg = part<HTMLImageElement>('hover-preview-img');
  const hoverPreviewCaption = part<HTMLElement>('hover-preview-caption');
  const hoverPreviewUpgrades = part<HTMLElement>('hover-preview-upgrades');
  const dragGhostEl = part<HTMLElement>('drag-ghost');
  const dragGhostImg = part<HTMLImageElement>('drag-ghost-img');
  const dragGhostLabel = part<HTMLElement>('drag-ghost-label');
  const dragToastEl = part<HTMLElement>('drag-toast');

  const attackArrowEl = part<HTMLElement>('attack-arrow-line');
  const attackReticleEl = part<HTMLElement>('attack-reticle');
  const targetingSvgLayerEl = part<HTMLElement>('targeting-svg-layer');
  const targetingBannerEl = part<HTMLElement>('targeting-banner');
  const targetingBannerTitleEl = part<HTMLElement>('targeting-banner-title');
  const targetingBannerTextEl = part<HTMLElement>('targeting-banner-text');
  const targetingCancelBtnEl = part<HTMLButtonElement>('targeting-cancel-btn');
  const fxLayerEl = part<HTMLElement>('fx-layer');
  const tutorialCursorLayerEl = part<HTMLElement>('tutorial-cursor-layer');

  const cardFlyStage = part<HTMLElement>('card-fly-stage');
  const cardFlyActor = part<HTMLElement>('card-fly-actor');
  const cardFlyImg = part<HTMLImageElement>('card-fly-img');
  const cardFlyTitle = part<HTMLElement>('card-fly-title');
  const cardFlySub = part<HTMLElement>('card-fly-sub');

  const cutsceneEl = part<HTMLElement>('center-cutscene');
  const cutsceneIcon = part<HTMLImageElement>('cutscene-icon');
  const cutsceneTitle = part<HTMLElement>('cutscene-title');
  const cutsceneSub = part<HTMLElement>('cutscene-sub');

  const discardModal = part<HTMLElement>('battle-discard-modal');
  const discardModalTitle = part<HTMLElement>('discard-modal-title');
  const discardModalHint = part<HTMLElement>('discard-modal-hint');
  const discardModalGrid = part<HTMLElement>('discard-modal-grid');
  const discardModalClose = part<HTMLButtonElement>('discard-modal-close');

  const rulesModal = part<HTMLElement>('battle-rules-modal');
  const gameoverModal = part<HTMLElement>('battle-gameover-modal');
  const exitConfirmModal = part<HTMLElement>('battle-exit-confirm-modal');
  const exitConfirmDescEl = part<HTMLElement>('battle-exit-confirm-desc');
  const gameoverStarMedalsEl = part<HTMLElement>('gameover-star-medals');
  const gameoverTitleEl = part<HTMLElement>('gameover-title');
  const gameoverSummaryEl = part<HTMLElement>('gameover-summary');
  const gameoverRewardShowcaseEl = part<HTMLElement>('gameover-reward-showcase');
  const gameoverStarsBreakdownEl = part<HTMLElement>('gameover-stars-breakdown');
  const gameoverPveActionsEl = part<HTMLElement>('gameover-pve-actions');
  const gameoverCampaignActionsEl = part<HTMLElement>('gameover-campaign-actions');
  const gameoverClaimBtnEl = part<HTMLButtonElement>('gameover-claim-btn');
  const battleStarGoalsEl = part<HTMLElement>('battle-star-goals');
  const battleHudTipEl = part<HTMLElement>('battle-hud-tip');
  const bhtTitleEl = part<HTMLElement>('bht-title');
  const bhtTagEl = part<HTMLElement>('bht-tag');
  const bhtDescEl = part<HTMLElement>('bht-desc');
  const bhtGoalsListEl = part<HTMLElement>('bht-goals-list');

  const handTpl = root.querySelector<HTMLTemplateElement>('template[data-ui-template="battle-hand-card"]');
  const creatureTpl = root.querySelector<HTMLTemplateElement>('template[data-ui-template="battle-creature"]');
  const artifactTpl = root.querySelector<HTMLTemplateElement>('template[data-ui-template="battle-artifact"]');
  if (!handTpl || !creatureTpl || !artifactTpl) throw new Error('Battle templates missing');

  const resolveAsset = (rel: string): string => {
    const res = ui.resourceUrl(rel);
    return res.ok ? res.value : rel;
  };
  const crownSrc = (crowns: number) => resolveAsset(`images/crown-${Math.max(0, Math.min(3, crowns))}.svg`);
  const houseSrc = (houseId: HouseId) => resolveAsset(HOUSE_ICON[houseId]);
  // Record face-up presentation, never scan deck lists, private zones or masked events.
  // Coalesce a whole hand/board render into one save, including previews outside renderAll.
  const shownFaces = new Set<string>();
  const newFaces = new Set<string>();
  const showCardFace = (img: HTMLImageElement, num: string) => {
    img.src = resolveAsset(`images/cards/${num}.webp`);
    if (battleScreen.hidden || shownFaces.has(num)) return;
    shownFaces.add(num);
    newFaces.add(num);
    if (newFaces.size === 1) queueMicrotask(() => {
      recordSeenCards(newFaces);
      newFaces.clear();
    });
  };
  const amberIconSrc = () => resolveAsset('images/icon-amber.svg');

  let selectedPlayerDeckId = PRESET_DECKS[0]!.id;
  let selectedAiDeckId = PRESET_DECKS[1]!.id;
  let selectedPvpDeckId = PRESET_DECKS[0]!.id;
  let tempRandomPlayerDeck: ArchonDeck | null = null;
  let tempRandomAiDeck: ArchonDeck | null = null;
  let tempRandomPvpDeck: ArchonDeck | null = null;

  const pvpClient = new PvpClient();
  let isOnlinePvp = false;
  let decisionHidden = false;
  let lastDecisionPhase = '';
  let forgeFinaleInProgress = false;

  let state: BattleState | null = null;
  let activeCampaign: {
    stage: StageConfig;
    playerDeck: ArchonDeck;
    onExit: (result: CampaignBattleResult) => void;
    lastShownBossKey: string;
    savedMask: readonly [boolean, boolean, boolean];
    selectedBowlingThrow: BoulderThrowKind | null;
    bowlingTourStep: number | null;
    bowlingTourCompleted: boolean;
    minecartTourStep: number | null;
    minecartTourCompleted: boolean;
  } | null = null;
  let currentBattleSpeed: 1 | 2 = loadCampaignSave().battleSpeed;
  let selectedItem: { kind: 'hand' | 'creature' | 'artifact'; uid: string } | null = null;
  let aiTimer: ReturnType<typeof setTimeout> | null = null;
  let toastTimer: ReturnType<typeof setTimeout> | null = null;
  let cutsceneTimer: ReturnType<typeof setTimeout> | null = null;
  let cardFlyTimer: ReturnType<typeof setTimeout> | null = null;
  let bossBannerTimer: ReturnType<typeof setTimeout> | null = null;
  let wiggleTimer: ReturnType<typeof setTimeout> | null = null;
  let tutorialCursorTimer: ReturnType<typeof setInterval> | null = null;
  let lastTutorialCursorKey = '';
  let lastRenderedVisualId = 0;
  const acknowledgedTutorialModalKeys = new Set<string>();
  let activeTutorialModalKey: string | null = null;
  let activeTutorialModalIsManual = false;
  let lastCrackedJarKey = '';
  let lastCrackedJarMsg = '';

  const syncSpeedBtn = () => {
    const save = loadCampaignSave();
    const speedUnlocked = Boolean(activeCampaign) && save.unlockedSystems.includes('relic-slot-2');
    currentBattleSpeed = save.battleSpeed;
    speedToggleBtn.hidden = !speedUnlocked;
    speedToggleBtn.textContent = currentBattleSpeed === 2 ? '2x 加速' : '1x 常规';
    speedToggleBtn.classList.toggle('is-fast', currentBattleSpeed === 2);
  };

  const isCreatureFogHidden = isCreatureHiddenByFog;

  // Track newly summoned permanent UIDs so they play the heavy Hearthstone slam entrance
  const recentlySummonedUids = new Set<string>();

  // Cache screen center positions of board & hand elements BEFORE state mutations so FX pop at exact coordinates even if destroyed!
  const cachedCenters = new Map<string, { x: number; y: number }>();

  const captureBoardPositions = () => {
    const hostRect = battleViewport.getBoundingClientRect();
    if (hostRect.width === 0) return;
    const record = (selector: string, attr: string) => {
      for (const el of battleViewport.querySelectorAll<HTMLElement>(selector)) {
        const uid = el.getAttribute(attr);
        if (!uid) continue;
        const r = el.getBoundingClientRect();
        cachedCenters.set(uid, {
          x: r.left + r.width / 2 - hostRect.left,
          y: r.top + r.height / 2 - hostRect.top,
        });
      }
    };
    record('[data-creature-uid]', 'data-creature-uid');
    record('[data-art-uid]', 'data-art-uid');
    record('[data-hand-uid]', 'data-hand-uid');
  };

  // Drag-and-drop card-play state
  let dragState: {
    uid: string;
    card: KeyforgeCard;
    startX: number;
    startY: number;
    active: boolean;
    dropZone: 'none' | 'play' | 'left' | 'right' | 'middle-blocked';
  } | null = null;

  // Drag-to-attack creature state
  let attackDrag: {
    attackerUid: string;
    originX: number;
    originY: number;
    startX: number;
    startY: number;
    active: boolean;
    validTargetUids: string[];
    hoveredTargetUid: string | null;
  } | null = null;

  let suppressNextClick = false;

  const stopTimers = () => {
    if (aiTimer !== null) { clearTimeout(aiTimer); aiTimer = null; }
    if (toastTimer !== null) { clearTimeout(toastTimer); toastTimer = null; }
    if (cutsceneTimer !== null) { clearTimeout(cutsceneTimer); cutsceneTimer = null; }
    if (cardFlyTimer !== null) { clearTimeout(cardFlyTimer); cardFlyTimer = null; }
    if (bossBannerTimer !== null) { clearTimeout(bossBannerTimer); bossBannerTimer = null; }
    if (wiggleTimer !== null) { clearTimeout(wiggleTimer); wiggleTimer = null; }
    if (tutorialCursorTimer !== null) { clearInterval(tutorialCursorTimer); tutorialCursorTimer = null; }
    lastTutorialCursorKey = '';
    tutorialCursorLayerEl.hidden = true;
    tutorialCursorLayerEl.replaceChildren();
    tutorialBannerEl.classList.remove('is-wiggling');
  };

  const setModalOpen = (modal: HTMLElement, open: boolean) => {
    modal.hidden = !open;
    modal.inert = !open;
    if (open) modal.removeAttribute('aria-hidden');
    else modal.setAttribute('aria-hidden', 'true');
  };

  const showToast = (text: string, isError = false) => {
    if (toastTimer !== null) clearTimeout(toastTimer);
    dragToastEl.textContent = text;
    dragToastEl.classList.toggle('error', isError);
    dragToastEl.hidden = false;
    toastTimer = setTimeout(() => {
      dragToastEl.hidden = true;
      toastTimer = null;
    }, 2400);
  };

  const wiggleTutorialGuide = (reason?: string) => {
    if (wiggleTimer !== null) clearTimeout(wiggleTimer);
    tutorialBannerEl.classList.remove('is-wiggling');
    void tutorialBannerEl.offsetWidth;
    tutorialBannerEl.classList.add('is-wiggling');
    wiggleTimer = setTimeout(() => {
      tutorialBannerEl.classList.remove('is-wiggling');
      wiggleTimer = null;
    }, 450);
    if (reason) showToast(reason, true);
  };

  const checkTutorialLock = (action: TutorialActionQuery): boolean => {
    if (!state) return true;
    const verdict = isTutorialActionAllowed(state, action);
    if (!verdict.allowed) {
      wiggleTutorialGuide(verdict.reason);
      return false;
    }
    return true;
  };

  const hideHoverPreview = () => {
    hoverPreviewEl.hidden = true;
  };

  const showHoverPreviewAbove = (
    anchor: Element,
    card: KeyforgeCard,
    caption?: string,
    preferLeft = false,
    extraCards?: readonly { card: KeyforgeCard; label: string }[],
  ) => {
    if (dragState?.active || attackDrag?.active) {
      hideHoverPreview();
      return;
    }
    const extras = extraCards ?? [];
    const rect = anchor.getBoundingClientRect();
    const hostRect = battleViewport.getBoundingClientRect();
    const cardW = 224;
    const previewW = extras.length > 0 ? cardW * (1 + extras.length) + 12 * extras.length + 14 : 236;
    const previewH = 348;
    const margin = 10;

    let left: number;
    let top: number;

    if (preferLeft || battleViewport.classList.contains('is-targeting')) {
      const railRect = logRailEl.getBoundingClientRect();
      left = Math.max(margin, railRect.left - hostRect.left - previewW - 14);
      top = Math.max(margin, Math.min(hostRect.height - previewH - margin, rect.top - hostRect.top - previewH * 0.35));
    } else {
      left = rect.left + rect.width / 2 - previewW / 2 - hostRect.left;
      left = Math.max(margin, Math.min(hostRect.width - previewW - margin, left));
      top = rect.top - hostRect.top - previewH - 10;
      if (top < margin) {
        top = rect.bottom - hostRect.top + 10;
        if (top + previewH > hostRect.height - margin) {
          top = Math.max(margin, hostRect.height - previewH - margin);
        }
      }
    }

    showCardFace(hoverPreviewImg, card.number);
    hoverPreviewImg.alt = card.name;
    hoverPreviewCaption.textContent = caption ?? `${card.name}（${card.house} · ${card.type}${card.amber > 0 ? ` · 宝石${card.amber}` : ''}）`;

    if (extras.length > 0) {
      const cols: HTMLElement[] = [];
      for (const ex of extras) {
        const col = doc.createElement('div');
        col.className = 'hover-preview-card-col is-upgrade-col';
        const img = doc.createElement('img');
        img.className = 'hover-preview-img';
        showCardFace(img, ex.card.number);
        img.alt = ex.card.name;
        const cap = doc.createElement('span');
        cap.className = 'hover-preview-caption is-upgrade-cap';
        cap.textContent = ex.label;
        col.append(img, cap);
        cols.push(col);
      }
      hoverPreviewUpgrades.replaceChildren(...cols);
      hoverPreviewUpgrades.hidden = false;
    } else {
      hoverPreviewUpgrades.replaceChildren();
      hoverPreviewUpgrades.hidden = true;
    }

    hoverPreviewEl.classList.toggle('has-upgrades', extras.length > 0);
    hoverPreviewEl.style.left = `${Math.round(left)}px`;
    hoverPreviewEl.style.top = `${Math.round(top)}px`;
    hoverPreviewEl.hidden = false;
  };

  const formatChainTip = (who: string, chains: number): string => {
    const pen = chainDrawPenalty(chains);
    if (chains === 0) {
      return `${who}当前 0 层枷锁：抽牌无惩罚（1–6层-1，7–12层-2，13–18层-3，19–24层-4）`;
    }
    return `${who}当前 ${chains} 层枷锁：补牌手牌上限 -${pen} 张；实际少抽牌时自动卸除 1 层枷锁`;
  };

  const openDiscardModal = (
    title: string,
    hint: string,
    cards: readonly CardInstance[],
    selectableUids: readonly string[] | null,
    skipLabel?: string,
  ) => {
    discardModalTitle.textContent = title;
    discardModalHint.textContent = hint;
    if (selectableUids !== null && skipLabel) {
      discardModalClose.hidden = false;
      discardModalClose.textContent = skipLabel;
    } else {
      discardModalClose.hidden = selectableUids !== null;
      discardModalClose.textContent = '关闭';
    }

    if (cards.length === 0) {
      const empty = doc.createElement('p');
      empty.className = 'discard-empty-msg';
      empty.textContent = '弃牌堆目前为空';
      discardModalGrid.replaceChildren(empty);
    } else {
      const nodes: HTMLElement[] = [];
      for (const inst of [...cards].reverse()) {
        const isPickable = selectableUids !== null && selectableUids.includes(inst.uid);
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'discard-card-item' + (isPickable ? ' pickable' : '');
        btn.setAttribute('data-discard-card-num', inst.card.number);
        if (isPickable) btn.setAttribute('data-pick-discard-uid', inst.uid);

        const img = doc.createElement('img');
        showCardFace(img, inst.card.number);
        img.alt = inst.card.name;
        img.draggable = false;

        const lbl = doc.createElement('span');
        lbl.textContent = inst.card.name;

        btn.append(img, lbl);
        nodes.push(btn);
      }
      discardModalGrid.replaceChildren(...nodes);
    }

    setModalOpen(discardModal, true);
  };

  // --- FX Spawners: Jagged Hearthstone Damage Burst, Screen Shake, Heavy Impact & Silky Flying Æmber ---
  const triggerBoardShake = (kind: 'thud' | 'hit') => {
    const cls = kind === 'hit' ? 'board-hit-shake' : 'board-thud-shake';
    battleShellEl.classList.remove('board-hit-shake', 'board-thud-shake');
    void battleShellEl.offsetWidth;
    battleShellEl.classList.add(cls);
  };

  const getBoardCardCenter = (uid: string | undefined): { x: number; y: number } | null => {
    if (!uid) return null;
    const hostRect = battleViewport.getBoundingClientRect();
    const el = battleViewport.querySelector<HTMLElement>(`[data-creature-uid="${uid}"], [data-art-uid="${uid}"]`);
    if (el && hostRect.width > 0) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) {
        return { x: r.left + r.width / 2 - hostRect.left, y: r.top + r.height / 2 - hostRect.top };
      }
    }
    return cachedCenters.get(uid) ?? null;
  };

  const spawnFloatingNumber = (x: number, y: number, text: string, kind: 'dmg' | 'block' | 'dodge' | 'heal' | 'amber' | 'steal' | 'action') => {
    const pop = doc.createElement('div');
    pop.className = `fx-dmg-pop fx-${kind}`;
    if (kind === 'dmg') {
      // Irregular Hearthstone jagged starburst SVG behind the damage number!
      const bg = doc.createElement('img');
      bg.src = resolveAsset('images/fx-damage-burst.svg');
      bg.alt = '';
      bg.className = 'fx-burst-svg';
      const num = doc.createElement('strong');
      num.className = 'fx-burst-num';
      num.textContent = text;
      pop.append(bg, num);
    } else {
      pop.textContent = text;
    }
    pop.style.left = `${Math.round(x)}px`;
    pop.style.top = `${Math.round(y)}px`;
    fxLayerEl.append(pop);
    setTimeout(() => pop.remove(), 1150);
  };

  const spawnImpactRing = (x: number, y: number, kind: 'clash' | 'slam' | 'reap' | 'activate' = 'clash') => {
    const ring = doc.createElement('div');
    ring.className = kind === 'slam'
      ? 'fx-slam-ring'
      : kind === 'reap'
      ? 'fx-reap-ring'
      : kind === 'activate'
      ? 'fx-activate-ring'
      : 'fx-clash-ring';
    ring.style.left = `${Math.round(x)}px`;
    ring.style.top = `${Math.round(y)}px`;
    fxLayerEl.append(ring);
    setTimeout(() => ring.remove(), 650);
  };

  const playCollisionLunge = (attackerUid: string, defenderUid: string) => {
    const atkPos = cachedCenters.get(attackerUid);
    const defPos = cachedCenters.get(defenderUid);
    if (!atkPos || !defPos) return;
    const midX = (atkPos.x + defPos.x) / 2;
    const midY = (atkPos.y + defPos.y) / 2;
    spawnImpactRing(midX, midY, 'clash');
    triggerBoardShake('hit');

    const atkEl = battleViewport.querySelector<HTMLElement>(`[data-creature-uid="${attackerUid}"]`);
    if (atkEl && typeof atkEl.animate === 'function') {
      const dx = (defPos.x - atkPos.x) * 0.78;
      const dy = (defPos.y - atkPos.y) * 0.78;
      atkEl.animate(
        [
          { transform: 'translate(0px, 0px) scale(1)' },
          { transform: `translate(${Math.round(-dx * 0.14)}px, ${Math.round(-dy * 0.14)}px) scale(1.08)`, offset: 0.18 },
          { transform: `translate(${Math.round(dx)}px, ${Math.round(dy)}px) scale(1.2)`, offset: 0.42 },
          { transform: 'translate(0px, 0px) scale(1)' },
        ],
        { duration: 580, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    }

    const defEl = battleViewport.querySelector<HTMLElement>(`[data-creature-uid="${defenderUid}"]`);
    if (defEl && typeof defEl.animate === 'function') {
      defEl.animate(
        [
          { transform: 'translate(0px, 0px) scale(1)' },
          { transform: 'translate(-12px, -6px) scale(0.92)', offset: 0.36 },
          { transform: 'translate(10px, 5px) scale(1.04)', offset: 0.58 },
          { transform: 'translate(-5px, -2px) scale(0.98)', offset: 0.78 },
          { transform: 'translate(0px, 0px) scale(1)' },
        ],
        { duration: 520, easing: 'ease-out' },
      );
    }
  };

  const spawnFlyingAmber = (evt: Extract<BattleFxEvent, { kind: 'amber-gain' }>) => {
    const hostRect = battleViewport.getBoundingClientRect();
    if (hostRect.width === 0) return;

    const targetBox = evt.toSide === 'player' ? playerAmberBox : aiAmberBox;
    const targetRect = targetBox.getBoundingClientRect();
    const endX = targetRect.left + 16 - hostRect.left;
    const endY = targetRect.top + targetRect.height / 2 - hostRect.top;

    let startX = hostRect.width * 0.42;
    let startY = hostRect.height * 0.48;
    if (evt.fromKind === 'steal') {
      const oppBox = evt.toSide === 'player' ? aiAmberBox : playerAmberBox;
      const r = oppBox.getBoundingClientRect();
      startX = r.left + 16 - hostRect.left;
      startY = r.top + r.height / 2 - hostRect.top;
    } else if (evt.sourceUid) {
      const p = getBoardCardCenter(evt.sourceUid);
      if (p) {
        startX = p.x;
        startY = p.y;
      } else {
        const bf = battlefieldEl.getBoundingClientRect();
        startX = bf.left + bf.width * 0.46 - hostRect.left;
        startY = bf.top + bf.height * (evt.toSide === 'player' ? 0.62 : 0.36) - hostRect.top;
      }
    } else {
      const bf = battlefieldEl.getBoundingClientRect();
      startX = bf.left + bf.width * 0.46 - hostRect.left;
      startY = bf.top + bf.height * (evt.toSide === 'player' ? 0.62 : 0.36) - hostRect.top;
    }

    const gemCount = Math.min(Math.max(1, evt.amount), 6);
    for (let i = 0; i < gemCount; i++) {
      const gem = doc.createElement('img');
      gem.src = amberIconSrc();
      gem.alt = '';
      gem.className = 'fx-amber-fly';
      gem.style.left = `${Math.round(startX - 15)}px`;
      gem.style.top = `${Math.round(startY - 15)}px`;
      fxLayerEl.append(gem);

      const dx = endX - startX;
      const dy = endY - startY;
      const arcX = dx * 0.48 + (i - (gemCount - 1) / 2) * 28;
      const arcY = dy * 0.42 - 72 - i * 10;
      const delay = i * 95;

      if (typeof gem.animate === 'function') {
        const anim = gem.animate(
          [
            { transform: 'translate(0px, 0px) scale(0.45)', opacity: 0.2 },
            { transform: `translate(${Math.round(arcX)}px, ${Math.round(arcY)}px) scale(1.26)`, opacity: 1, offset: 0.46 },
            { transform: `translate(${Math.round(dx)}px, ${Math.round(dy)}px) scale(0.75)`, opacity: 0.95 },
          ],
          { duration: 820, delay, easing: 'cubic-bezier(0.25, 0.8, 0.25, 1)', fill: 'forwards' },
        );
        anim.onfinish = () => {
          gem.remove();
          targetBox.classList.remove('amber-pulse');
          void targetBox.offsetWidth;
          targetBox.classList.add('amber-pulse');
        };
      } else {
        setTimeout(() => gem.remove(), 750 + delay);
      }
    }
  };

  const spawnCaptureAmber = (evt: Extract<BattleFxEvent, { kind: 'amber-capture' }>) => {
    const hostRect = battleViewport.getBoundingClientRect();
    if (hostRect.width === 0) return;
    const fromBox = evt.fromSide === 'player' ? playerAmberBox : aiAmberBox;
    const fromRect = fromBox.getBoundingClientRect();
    const startX = fromRect.left + 16 - hostRect.left;
    const startY = fromRect.top + fromRect.height / 2 - hostRect.top;
    const targetPos = getBoardCardCenter(evt.targetUid);
    const endX = targetPos?.x ?? hostRect.width * 0.44;
    const endY = targetPos?.y ?? hostRect.height * (evt.toSide === 'player' ? 0.62 : 0.34);

    fromBox.classList.remove('amber-hurt');
    void fromBox.offsetWidth;
    fromBox.classList.add('amber-hurt');
    spawnFloatingNumber(startX + 26, startY + (evt.fromSide === 'ai' ? 22 : -22), `被抢占 -${evt.amount}`, 'steal');

    const gemCount = Math.min(Math.max(1, evt.amount), 5);
    for (let i = 0; i < gemCount; i++) {
      const gem = doc.createElement('img');
      gem.src = amberIconSrc();
      gem.alt = '';
      gem.className = 'fx-amber-fly fx-amber-capture';
      gem.style.left = `${Math.round(startX - 14)}px`;
      gem.style.top = `${Math.round(startY - 14)}px`;
      fxLayerEl.append(gem);
      const dx = endX - startX;
      const dy = endY - startY;
      const arcX = dx * 0.5 + (i - (gemCount - 1) / 2) * 24;
      const arcY = dy * 0.45 - 52;
      const delay = i * 90;
      if (typeof gem.animate === 'function') {
        const anim = gem.animate(
          [
            { transform: 'translate(0px, 0px) scale(0.55)', opacity: 0.35 },
            { transform: `translate(${Math.round(arcX)}px, ${Math.round(arcY)}px) scale(1.22)`, opacity: 1, offset: 0.48 },
            { transform: `translate(${Math.round(dx)}px, ${Math.round(dy)}px) scale(0.75)`, opacity: 0.95 },
          ],
          { duration: 760, delay, easing: 'cubic-bezier(0.25, 0.8, 0.25, 1)', fill: 'forwards' },
        );
        anim.onfinish = () => {
          gem.remove();
          if (i === gemCount - 1) spawnImpactRing(endX, endY, 'reap');
        };
      } else {
        setTimeout(() => gem.remove(), 760 + delay);
      }
    }
  };

  const spawnAmberLose = (evt: Extract<BattleFxEvent, { kind: 'amber-lose' }>) => {
    const hostRect = battleViewport.getBoundingClientRect();
    if (hostRect.width === 0) return;
    const box = evt.side === 'player' ? playerAmberBox : aiAmberBox;
    const r = box.getBoundingClientRect();
    const x = r.left + r.width / 2 - hostRect.left;
    const y = r.top + r.height / 2 - hostRect.top + (evt.side === 'ai' ? 24 : -24);
    box.classList.remove('amber-hurt');
    void box.offsetWidth;
    box.classList.add('amber-hurt');
    spawnFloatingNumber(x, y, evt.reason === 'steal' ? `被窃取 -${evt.amount}` : `失去 -${evt.amount}`, 'steal');
  };

  const playReapBurst = (evt: Extract<BattleFxEvent, { kind: 'reap-burst' }>) => {
    const pos = getBoardCardCenter(evt.sourceUid);
    if (!pos) return;
    spawnImpactRing(pos.x, pos.y, 'reap');
    spawnFloatingNumber(pos.x, pos.y - 26, '收获 +1', 'amber');
    const el = battleViewport.querySelector<HTMLElement>(`[data-creature-uid="${evt.sourceUid}"]`);
    if (el && typeof el.animate === 'function') {
      el.animate(
        [
          { transform: 'scale(1)' },
          { transform: 'translateY(-10px) scale(1.12)', offset: 0.42 },
          { transform: 'scale(1)' },
        ],
        { duration: 460, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    }
  };

  const playCardActivate = (evt: Extract<BattleFxEvent, { kind: 'card-activate' }>) => {
    const pos = getBoardCardCenter(evt.uid);
    if (!pos) return;
    sfx.playActivate();
    spawnImpactRing(pos.x, pos.y, 'activate');
    spawnFloatingNumber(pos.x, pos.y - 24, `${evt.actionType}!`, 'action');
    const el = battleViewport.querySelector<HTMLElement>(`[data-creature-uid="${evt.uid}"], [data-art-uid="${evt.uid}"]`);
    if (el && typeof el.animate === 'function') {
      el.animate(
        [
          { transform: 'scale(1)' },
          { transform: 'scale(1.16)', offset: 0.4 },
          { transform: 'scale(1)' },
        ],
        { duration: 480, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      );
    }
  };

  // --- Module A: AOE Full-Board Shockwave & Single-Target Spell Projectile ---
  const playAoeWave = (evt: Extract<BattleFxEvent, { kind: 'aoe-wave' }>) => {
    const hostRect = battleViewport.getBoundingClientRect();
    if (hostRect.width === 0) return;
    const bf = battlefieldEl.getBoundingClientRect();
    const cx = bf.left + bf.width / 2 - hostRect.left;
    const cy = bf.top + bf.height * (evt.scope === 'enemy' ? (evt.side === 'player' ? 0.32 : 0.68) : 0.5) - hostRect.top;
    const wave = doc.createElement('div');
    wave.className = `fx-aoe-wave house-${evt.houseId}`;
    wave.style.left = `${Math.round(cx)}px`;
    wave.style.top = `${Math.round(cy)}px`;
    fxLayerEl.append(wave);
    sfx.playAoeWave();
    triggerBoardShake('hit');
    setTimeout(() => wave.remove(), 760);
  };

  const playProjectile = (evt: Extract<BattleFxEvent, { kind: 'projectile' }>) => {
    const hostRect = battleViewport.getBoundingClientRect();
    if (hostRect.width === 0) return;
    const toPos = getBoardCardCenter(evt.toUid);
    if (!toPos) return;
    const fromPos = getBoardCardCenter(evt.fromUid);
    const bf = battlefieldEl.getBoundingClientRect();
    const sx = fromPos?.x ?? (bf.left + bf.width * 0.48 - hostRect.left);
    const sy = fromPos?.y ?? (bf.top + bf.height * (evt.fromSide === 'player' ? 0.84 : 0.16) - hostRect.top);
    const dx = toPos.x - sx;
    const dy = toPos.y - sy;
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI;

    const bolt = doc.createElement('div');
    bolt.className = `fx-projectile house-${evt.houseId}`;
    bolt.style.left = `${Math.round(sx)}px`;
    bolt.style.top = `${Math.round(sy)}px`;
    fxLayerEl.append(bolt);
    sfx.playProjectile();

    if (typeof bolt.animate === 'function') {
      const anim = bolt.animate(
        [
          { transform: `translate(-50%, -50%) rotate(${angle.toFixed(1)}deg) scale(0.6)`, opacity: 0.4 },
          { transform: `translate(${Math.round(dx * 0.55)}px, ${Math.round(dy * 0.55)}px) translate(-50%, -50%) rotate(${angle.toFixed(1)}deg) scale(1.25)`, opacity: 1, offset: 0.55 },
          { transform: `translate(${Math.round(dx)}px, ${Math.round(dy)}px) translate(-50%, -50%) rotate(${angle.toFixed(1)}deg) scale(0.9)`, opacity: 0.95 },
        ],
        { duration: 360, easing: 'cubic-bezier(0.2, 0.8, 0.25, 1)', fill: 'forwards' },
      );
      anim.onfinish = () => {
        bolt.remove();
        spawnImpactRing(toPos.x, toPos.y, 'clash');
      };
    } else {
      setTimeout(() => bolt.remove(), 380);
    }
  };

  // --- Module B: Stun Lightning, Void Purge Vortex, Zone Flight & Control Steal Chain ---
  const playStunFx = (evt: Extract<BattleFxEvent, { kind: 'stun-fx' }>) => {
    const pos = getBoardCardCenter(evt.targetUid);
    if (!pos) return;
    sfx.playStun(evt.mode === 'apply');
    const burst = doc.createElement('div');
    burst.className = evt.mode === 'apply' ? 'fx-stun-apply' : 'fx-stun-remove';
    burst.style.left = `${Math.round(pos.x)}px`;
    burst.style.top = `${Math.round(pos.y)}px`;
    fxLayerEl.append(burst);
    spawnFloatingNumber(pos.x, pos.y - 26, evt.mode === 'apply' ? '⚡ 击晕!' : '解除击晕', evt.mode === 'apply' ? 'action' : 'heal');
    setTimeout(() => burst.remove(), 680);
  };

  const playPurgeVortex = (evt: Extract<BattleFxEvent, { kind: 'purge-vortex' }>) => {
    const hostRect = battleViewport.getBoundingClientRect();
    const pos = getBoardCardCenter(evt.targetUid);
    const x = pos?.x ?? hostRect.width * 0.44;
    const y = pos?.y ?? hostRect.height * (evt.side === 'ai' ? 0.34 : 0.62);
    sfx.playPurge();

    const vortex = doc.createElement('div');
    vortex.className = 'fx-purge-vortex';
    vortex.style.left = `${Math.round(x)}px`;
    vortex.style.top = `${Math.round(y)}px`;
    const mini = doc.createElement('img');
    showCardFace(mini, evt.cardNumber);
    mini.className = 'fx-purge-card';
    mini.alt = '';
    vortex.append(mini);
    fxLayerEl.append(vortex);
    spawnFloatingNumber(x, y - 30, '✦ 已清除', 'steal');
    setTimeout(() => vortex.remove(), 820);
  };

  const getZoneWidget = (side: PlayerSide, zone: 'archive' | 'deck' | 'discard'): HTMLElement => (
    zone === 'archive'
      ? (side === 'player' ? playerArchiveWidget : aiArchiveWidget)
      : zone === 'deck'
      ? (side === 'player' ? playerDeckWidget : aiDeckWidget)
      : (side === 'player' ? playerDiscardWidget : aiDiscardWidget)
  );

  const pulseZoneWidget = (side: PlayerSide, zone: 'archive' | 'deck' | 'discard') => {
    const w = getZoneWidget(side, zone);
    w.classList.remove('fx-pile-pulse');
    void w.offsetWidth;
    w.classList.add('fx-pile-pulse');
  };

  const getZoneTargetCenter = (side: PlayerSide, dest: 'hand' | 'archive' | 'deck' | 'discard'): { x: number; y: number } => {
    const hostRect = battleViewport.getBoundingClientRect();
    const el = dest === 'hand'
      ? (side === 'player' ? playerHandEl : aiPilesEl)
      : getZoneWidget(side, dest);
    const r = el.getBoundingClientRect();
    return {
      x: r.left + r.width / 2 - hostRect.left,
      y: r.top + r.height / 2 - hostRect.top,
    };
  };

  interface CardSpotlightJob {
    readonly fromSide: PlayerSide;
    readonly toSide: PlayerSide;
    readonly fromPos: { x: number; y: number };
    readonly toPos: { x: number; y: number };
    readonly fromZone?: 'board' | 'hand' | 'discard' | 'deck' | 'archive';
    readonly destZone: 'hand' | 'archive' | 'deck' | 'discard' | 'board';
    readonly mode: 'play' | 'archive' | 'discard' | 'hand' | 'reveal' | 'deck';
    readonly cardNumber?: string;
    readonly cardName: string;
    readonly houseName?: string;
    readonly actionLabel: string;
    readonly detail?: string;
    readonly hiddenFace?: boolean;
  }

  const cardSpotlightQueue: CardSpotlightJob[] = [];
  let cardSpotlightTimer: ReturnType<typeof setTimeout> | null = null;
  let cardSpotlightBusy = false;

  const clearCardSpotlights = () => {
    cardSpotlightQueue.length = 0;
    cardSpotlightBusy = false;
    if (cardSpotlightTimer !== null) {
      clearTimeout(cardSpotlightTimer);
      cardSpotlightTimer = null;
    }
    for (const el of fxLayerEl.querySelectorAll('.fx-decktop-stage, .fx-decktop-portal')) {
      el.remove();
    }
  };

  const runCardSpotlight = (job: CardSpotlightJob) => {
    const hostRect = battleViewport.getBoundingClientRect();
    if (hostRect.width === 0) return;
    // Yield center stage cleanly if a card-play banner is still lingering
    if (!cardFlyStage.hidden) {
      cardFlyStage.hidden = true;
      if (cardFlyTimer !== null) {
        clearTimeout(cardFlyTimer);
        cardFlyTimer = null;
      }
    }
    const bf = battlefieldEl.getBoundingClientRect();
    const midX = bf.left + bf.width * 0.5 - hostRect.left;
    const midY = bf.top + bf.height * 0.48 - hostRect.top;

    const totalMs = currentBattleSpeed === 2 ? 1420 : 2240;
    const flipRevealMs = Math.round(totalMs * 0.14);
    const flipBackMs = Math.round(totalMs * 0.81);

    sfx.playDeckFlip();
    spawnImpactRing(job.fromPos.x, job.fromPos.y, job.mode === 'archive' ? 'activate' : 'reap');
    if (job.fromZone === 'deck' || job.fromZone === 'discard' || job.fromZone === 'archive') {
      pulseZoneWidget(job.fromSide, job.fromZone);
    }

    const portal = doc.createElement('div');
    portal.className = `fx-decktop-portal mode-${job.mode}`;
    portal.style.left = `${Math.round(job.fromPos.x)}px`;
    portal.style.top = `${Math.round(job.fromPos.y)}px`;
    fxLayerEl.append(portal);
    setTimeout(() => portal.remove(), 950);

    const stage = doc.createElement('div');
    stage.className = `fx-decktop-stage mode-${job.mode}`;
    const cardW = 176;
    const cardH = 246;
    stage.style.left = `${Math.round(job.fromPos.x - cardW / 2)}px`;
    stage.style.top = `${Math.round(job.fromPos.y - cardH / 2)}px`;

    const halo = doc.createElement('div');
    halo.className = `fx-spot-halo mode-${job.mode}`;

    const head = doc.createElement('div');
    head.className = `fx-spot-head mode-${job.mode}`;
    head.textContent = job.actionLabel;

    const cardEl = doc.createElement('div');
    cardEl.className = `fx-decktop-card mode-${job.mode}`;

    const back = doc.createElement('div');
    back.className = 'fx-decktop-back';
    const backCrest = doc.createElement('img');
    backCrest.src = resolveAsset('images/crown-3.svg');
    backCrest.alt = '';
    back.append(backCrest);

    const face = doc.createElement('div');
    face.className = 'fx-decktop-face';
    face.hidden = true;
    const img = doc.createElement('img');
    if (!job.hiddenFace && job.cardNumber) {
      img.src = resolveAsset(`images/cards/${job.cardNumber}.webp`);
      img.alt = job.cardName;
      face.append(img);
    }

    const foot = doc.createElement('div');
    foot.className = `fx-spot-foot mode-${job.mode}`;
    const footTitle = doc.createElement('strong');
    footTitle.className = 'fx-spot-title';
    footTitle.textContent = job.hiddenFace
      ? '隐秘卡牌'
      : job.houseName
      ? `「${job.cardName}」· ${job.houseName}`
      : `「${job.cardName}」`;
    foot.append(footTitle);
    if (job.detail) {
      const footSub = doc.createElement('span');
      footSub.className = 'fx-spot-sub';
      footSub.textContent = job.detail;
      foot.append(footSub);
    }

    cardEl.append(back, face);
    stage.append(halo, head, cardEl, foot);
    fxLayerEl.append(stage);

    const toMidX = midX - job.fromPos.x;
    const toMidY = midY - job.fromPos.y;
    const toEndX = job.toPos.x - job.fromPos.x;
    const toEndY = job.toPos.y - job.fromPos.y;

    const finishLanding = () => {
      stage.remove();
      spawnImpactRing(job.toPos.x, job.toPos.y, job.mode === 'archive' ? 'activate' : 'reap');
      if (job.destZone === 'archive' || job.destZone === 'discard' || job.destZone === 'deck') {
        pulseZoneWidget(job.toSide, job.destZone);
      }
    };

    if (typeof stage.animate === 'function' && typeof cardEl.animate === 'function') {
      const moveAnim = stage.animate(
        [
          { transform: 'translate(0px, 0px) scale(0.32)', opacity: 0.35 },
          { transform: `translate(${Math.round(toMidX)}px, ${Math.round(toMidY)}px) scale(1.03)`, opacity: 1, offset: 0.16 },
          { transform: `translate(${Math.round(toMidX)}px, ${Math.round(toMidY - 6)}px) scale(1.05)`, opacity: 1, offset: 0.8 },
          { transform: `translate(${Math.round(toEndX)}px, ${Math.round(toEndY)}px) scale(${job.mode === 'play' ? 1.15 : 0.28})`, opacity: 0 },
        ],
        { duration: totalMs, easing: 'cubic-bezier(0.22, 0.85, 0.25, 1)', fill: 'forwards' },
      );

      if (!job.hiddenFace && job.cardNumber) {
        const startFaceUp = job.fromZone === 'board' || job.fromZone === 'discard' || job.fromZone === 'hand';
        if (startFaceUp) {
          back.hidden = true;
          face.hidden = false;
          showCardFace(img, job.cardNumber);
          cardEl.animate(
            [
              { transform: 'scaleX(1) rotate(-4deg)' },
              { transform: 'scaleX(1.02) rotate(0deg)', offset: 0.16 },
              { transform: 'scaleX(1) rotate(0deg)', offset: 0.78 },
              { transform: job.destZone === 'archive' ? 'scaleX(0.06) rotate(8deg)' : 'scaleX(1) rotate(5deg)' },
            ],
            { duration: totalMs, easing: 'cubic-bezier(0.22, 0.85, 0.25, 1)', fill: 'forwards' },
          );
        } else {
          cardEl.animate(
            [
              { transform: 'scaleX(1) rotate(-7deg)' },
              { transform: 'scaleX(0.04) rotate(-2deg)', offset: 0.12 },
              { transform: 'scaleX(1.03) rotate(0deg)', offset: 0.2 },
              { transform: 'scaleX(1) rotate(0deg)', offset: 0.8 },
              { transform: job.destZone === 'archive' ? 'scaleX(0.06) rotate(10deg)' : 'scaleX(1) rotate(6deg)' },
            ],
            { duration: totalMs, easing: 'cubic-bezier(0.22, 0.85, 0.25, 1)', fill: 'forwards' },
          );
          setTimeout(() => {
            if (!stage.isConnected) return;
            back.hidden = true;
            face.hidden = false;
            showCardFace(img, job.cardNumber!);
          }, flipRevealMs);
        }
        if (job.destZone === 'archive') {
          setTimeout(() => {
            if (!stage.isConnected) return;
            face.hidden = true;
            back.hidden = false;
          }, flipBackMs);
        }
      }

      halo.animate(
        [
          { opacity: 0, transform: 'translate(-50%, -50%) scale(0.6)' },
          { opacity: 1, transform: 'translate(-50%, -50%) scale(1)', offset: 0.16 },
          { opacity: 1, transform: 'translate(-50%, -50%) scale(1.04)', offset: 0.79 },
          { opacity: 0, transform: 'translate(-50%, -50%) scale(0.5)' },
        ],
        { duration: totalMs, easing: 'ease-out', fill: 'forwards' },
      );
      head.animate(
        [
          { opacity: 0, transform: 'translate(-50%, 6px)' },
          { opacity: 1, transform: 'translate(-50%, 0px)', offset: 0.16 },
          { opacity: 1, transform: 'translate(-50%, 0px)', offset: 0.79 },
          { opacity: 0, transform: 'translate(-50%, -6px)' },
        ],
        { duration: totalMs, easing: 'ease-out', fill: 'forwards' },
      );
      foot.animate(
        [
          { opacity: 0, transform: 'translate(-50%, -6px)' },
          { opacity: 1, transform: 'translate(-50%, 0px)', offset: 0.16 },
          { opacity: 1, transform: 'translate(-50%, 0px)', offset: 0.79 },
          { opacity: 0, transform: 'translate(-50%, 6px)' },
        ],
        { duration: totalMs, easing: 'ease-out', fill: 'forwards' },
      );

      moveAnim.onfinish = finishLanding;
    } else {
      if (!job.hiddenFace && job.cardNumber) {
        back.hidden = true;
        face.hidden = false;
        showCardFace(img, job.cardNumber);
      }
      setTimeout(finishLanding, totalMs);
    }
  };

  const pumpCardSpotlights = () => {
    if (cardSpotlightBusy) return;
    const next = cardSpotlightQueue.shift();
    if (!next) return;
    cardSpotlightBusy = true;
    // Brief breath if a played-card banner just appeared so the player sees play -> result cleanly
    const leadDelay = !cardFlyStage.hidden ? (currentBattleSpeed === 2 ? 260 : 420) : 0;
    const stepMs = currentBattleSpeed === 2 ? 1120 : 1780;
    const launch = () => {
      runCardSpotlight(next);
      cardSpotlightTimer = setTimeout(() => {
        cardSpotlightTimer = null;
        cardSpotlightBusy = false;
        pumpCardSpotlights();
      }, stepMs);
    };
    if (leadDelay > 0) {
      cardSpotlightTimer = setTimeout(() => {
        cardSpotlightTimer = null;
        launch();
      }, leadDelay);
    } else {
      launch();
    }
  };

  const enqueueCardSpotlight = (job: CardSpotlightJob) => {
    cardSpotlightQueue.push(job);
    pumpCardSpotlights();
  };

  const playZoneFly = (evt: Extract<BattleFxEvent, { kind: 'zone-fly' }>) => {
    const hostRect = battleViewport.getBoundingClientRect();
    if (hostRect.width === 0) return;
    const fromZone = evt.fromZone ?? (evt.fromUid ? 'board' : 'hand');
    const fromPos = (evt.fromUid ? getBoardCardCenter(evt.fromUid) : null)
      ?? getZoneTargetCenter(evt.fromSide, fromZone === 'board' ? 'hand' : fromZone);
    const toPos = getZoneTargetCenter(evt.toSide, evt.dest);

    // Quick tactile sweep only for player's own manual hand discard;
    // all archives, random discards, board bounces, and deck returns get the full readable spotlight.
    if (evt.manual && evt.dest === 'discard') {
      const card = doc.createElement('div');
      card.className = `fx-zone-card dest-${evt.dest}`;
      if (evt.cardNumber) {
        const img = doc.createElement('img');
        showCardFace(img, evt.cardNumber);
        img.alt = '';
        card.append(img);
      }
      card.style.left = `${Math.round(fromPos.x - 28)}px`;
      card.style.top = `${Math.round(fromPos.y - 39)}px`;
      fxLayerEl.append(card);
      const dx = toPos.x - fromPos.x;
      const dy = toPos.y - fromPos.y;
      if (typeof card.animate === 'function') {
        const anim = card.animate(
          [
            { transform: 'translate(0px, 0px) scale(1) rotate(0deg)', opacity: 0.96 },
            { transform: `translate(${Math.round(dx * 0.5)}px, ${Math.round(dy * 0.5 - 38)}px) scale(0.9) rotate(10deg)`, opacity: 1, offset: 0.5 },
            { transform: `translate(${Math.round(dx)}px, ${Math.round(dy)}px) scale(0.36) rotate(22deg)`, opacity: 0.2 },
          ],
          { duration: 600, easing: 'cubic-bezier(0.25, 0.8, 0.25, 1)', fill: 'forwards' },
        );
        anim.onfinish = () => {
          card.remove();
          spawnImpactRing(toPos.x, toPos.y, 'reap');
          pulseZoneWidget(evt.toSide, 'discard');
        };
      } else {
        setTimeout(() => card.remove(), 620);
      }
      return;
    }

    const cardMeta = evt.cardNumber ? CARD_BY_NUM.get(evt.cardNumber) : undefined;
    const ownerTag = evt.toSide === 'player' ? '我方' : '敌方';
    const actionLabel = evt.dest === 'archive'
      ? (fromZone === 'discard' ? `${ownerTag} · 弃牌堆归档` : fromZone === 'board' ? `${ownerTag} · 战线归档` : `${ownerTag} · 归档入库`)
      : evt.dest === 'discard'
      ? `${ownerTag} · ${evt.detail ?? '弃置卡牌'}`
      : evt.dest === 'deck'
      ? `${ownerTag} · ${evt.detail ?? '洗入牌库'}`
      : `${ownerTag} · 返回手牌`;

    enqueueCardSpotlight({
      fromSide: evt.fromSide,
      toSide: evt.toSide,
      fromPos,
      toPos,
      fromZone,
      destZone: evt.dest,
      mode: evt.dest === 'archive' ? 'archive' : evt.dest === 'discard' ? 'discard' : evt.dest === 'hand' ? 'hand' : 'deck',
      cardNumber: evt.cardNumber,
      cardName: evt.cardName ?? cardMeta?.name ?? '卡牌',
      houseName: cardMeta?.house,
      actionLabel,
      detail: evt.dest === 'discard' && evt.detail === '随机弃牌' ? '从手牌随机弃置' : evt.detail,
      hiddenFace: evt.hiddenFace,
    });
  };

  const playControlSteal = (evt: Extract<BattleFxEvent, { kind: 'control-steal' }>) => {
    const hostRect = battleViewport.getBoundingClientRect();
    if (hostRect.width === 0) return;
    const pos = getBoardCardCenter(evt.targetUid);
    const x = pos?.x ?? hostRect.width * 0.44;
    const y = pos?.y ?? hostRect.height * (evt.toSide === 'player' ? 0.62 : 0.34);
    const oldY = hostRect.height * (evt.fromSide === 'player' ? 0.62 : 0.34);
    sfx.playControlSteal();
    spawnImpactRing(x, y, 'activate');
    spawnFloatingNumber(x, (y + oldY) / 2, '⛓ 夺取控制!', 'amber');
  };

  // --- Module C: Chains Clang/Shatter, Check! Alert, Key Unforge ---
  const playChainFx = (evt: Extract<BattleFxEvent, { kind: 'chain-fx' }>) => {
    const hostRect = battleViewport.getBoundingClientRect();
    if (hostRect.width === 0) return;
    const widget = evt.side === 'player' ? playerChainWidget : aiChainWidget;
    const r = widget.getBoundingClientRect();
    const x = r.left + r.width / 2 - hostRect.left;
    const y = r.top + r.height / 2 - hostRect.top + (evt.side === 'ai' ? 24 : -24);
    sfx.playChain(evt.delta > 0);
    widget.classList.remove('chain-pulse-gain', 'chain-pulse-shed');
    void widget.offsetWidth;
    widget.classList.add(evt.delta > 0 ? 'chain-pulse-gain' : 'chain-pulse-shed');
    spawnFloatingNumber(x, y, evt.delta > 0 ? `⛓ 枷锁 +${evt.delta}` : '⛓ 卸锁 -1', evt.delta > 0 ? 'steal' : 'heal');
  };

  const playCheckAlert = (evt: Extract<BattleFxEvent, { kind: 'check-alert' }>) => {
    const hostRect = battleViewport.getBoundingClientRect();
    if (hostRect.width === 0) return;
    const box = evt.side === 'player' ? playerCrownBox : aiCrownBox;
    if (box) {
      const r = box.getBoundingClientRect();
      spawnImpactRing(r.left + r.width / 2 - hostRect.left, r.top + r.height / 2 - hostRect.top, 'reap');
      spawnFloatingNumber(
        r.left + r.width / 2 - hostRect.left,
        r.top + r.height / 2 - hostRect.top + (evt.side === 'ai' ? 30 : -30),
        '⚡ 报将!',
        'amber',
      );
    }
    sfx.playCheck();
  };

  const playUnforgeShard = (evt: Extract<BattleFxEvent, { kind: 'unforge-shard' }>) => {
    const hostRect = battleViewport.getBoundingClientRect();
    if (hostRect.width === 0) return;
    const img = evt.side === 'player' ? playerCrownImg : aiCrownImg;
    const r = img.getBoundingClientRect();
    const x = r.left + r.width / 2 - hostRect.left;
    const y = r.top + r.height / 2 - hostRect.top;
    sfx.playUnforge();
    triggerBoardShake('hit');
    spawnImpactRing(x, y, 'clash');
    spawnFloatingNumber(x, y + (evt.side === 'ai' ? 28 : -28), '王冠碎片熔毁!', 'steal');
  };

  // --- Module D: Deck-to-Hand Draw Card Slips ---
  const playDrawCards = (evt: Extract<BattleFxEvent, { kind: 'draw-cards' }>) => {
    const hostRect = battleViewport.getBoundingClientRect();
    if (hostRect.width === 0) return;
    const from = getZoneTargetCenter(evt.side, 'deck');
    const to = getZoneTargetCenter(evt.side, 'hand');
    const count = Math.min(evt.count, 6);
    for (let i = 0; i < count; i++) {
      const slip = doc.createElement('div');
      slip.className = 'fx-draw-slip';
      slip.style.left = `${Math.round(from.x - 16)}px`;
      slip.style.top = `${Math.round(from.y - 22)}px`;
      fxLayerEl.append(slip);
      const dx = to.x - from.x + (i - (count - 1) / 2) * 26;
      const dy = to.y - from.y;
      const delay = i * 75;
      sfx.playDraw(i);
      if (typeof slip.animate === 'function') {
        const anim = slip.animate(
          [
            { transform: 'translate(0px, 0px) scale(0.55) rotate(-8deg)', opacity: 0.4 },
            { transform: `translate(${Math.round(dx * 0.5)}px, ${Math.round(dy * 0.5 - 32)}px) scale(0.92) rotate(6deg)`, opacity: 1, offset: 0.5 },
            { transform: `translate(${Math.round(dx)}px, ${Math.round(dy)}px) scale(0.75) rotate(0deg)`, opacity: 0.15 },
          ],
          { duration: 480, delay, easing: 'cubic-bezier(0.22, 0.8, 0.3, 1)', fill: 'forwards' },
        );
        anim.onfinish = () => slip.remove();
      } else {
        setTimeout(() => slip.remove(), 500 + delay);
      }
    }
  };

  // --- High-Craft 3D Deck-Top Flip & Sweep Animation (中子鲨鱼 / 狂野虫洞 / 随机存取档案 / 混乱传送门 / 吹响号角 / 窥窃理论家 等) ---
  const playDeckTopFx = (evt: Extract<BattleFxEvent, { kind: 'deck-top-fx' }>) => {
    const hostRect = battleViewport.getBoundingClientRect();
    if (hostRect.width === 0) return;
    const deckPos = getZoneTargetCenter(evt.side, 'deck');
    const bf = battlefieldEl.getBoundingClientRect();
    const midX = bf.left + bf.width * 0.5 - hostRect.left;
    const midY = bf.top + bf.height * 0.48 - hostRect.top;

    const endPos = evt.mode === 'archive'
      ? getZoneTargetCenter(evt.side, 'archive')
      : evt.mode === 'hand'
      ? getZoneTargetCenter(evt.side, 'hand')
      : evt.mode === 'discard'
      ? getZoneTargetCenter(evt.side, 'discard')
      : evt.mode === 'reveal'
      ? deckPos
      : { x: midX, y: midY };

    const sideTag = evt.side === 'player' ? '我方' : '敌方';
    const actionLabel = evt.mode === 'play'
      ? `${sideTag} · 牌库顶打出`
      : evt.mode === 'archive'
      ? `${sideTag} · 牌库顶归档`
      : evt.mode === 'hand'
      ? `${sideTag} · 牌库顶检索`
      : evt.mode === 'discard'
      ? `${sideTag} · 牌库顶弃置`
      : `${sideTag} · 牌库顶展示`;

    const cardMeta = CARD_BY_NUM.get(evt.cardNumber);
    enqueueCardSpotlight({
      fromSide: evt.side,
      toSide: evt.side,
      fromPos: deckPos,
      toPos: endPos,
      fromZone: 'deck',
      destZone: evt.mode === 'archive' ? 'archive' : evt.mode === 'hand' ? 'hand' : evt.mode === 'discard' ? 'discard' : evt.mode === 'reveal' ? 'deck' : 'board',
      mode: evt.mode,
      cardNumber: evt.cardNumber,
      cardName: evt.cardName || cardMeta?.name || '卡牌',
      houseName: cardMeta?.house,
      actionLabel,
      detail: evt.detail,
      hiddenFace: evt.hiddenFace,
    });
  };

  // --- High-Craft Casino Riffle-Shuffle & Arcane Vortex Deck Animation ---
  const playDeckShuffleFx = (evt: Extract<BattleFxEvent, { kind: 'deck-shuffle-fx' }>) => {
    const hostRect = battleViewport.getBoundingClientRect();
    if (hostRect.width === 0) return;
    const deckPos = getZoneTargetCenter(evt.side, 'deck');
    const widget = evt.side === 'player' ? playerDeckWidget : aiDeckWidget;
    const liftY = evt.side === 'player' ? -68 : 68;

    sfx.playShuffle();
    widget.classList.remove('deck-shuffle-pulse');
    void widget.offsetWidth;
    widget.classList.add('deck-shuffle-pulse');

    const stage = doc.createElement('div');
    stage.className = 'fx-shuffle-stage';
    stage.style.left = `${Math.round(deckPos.x)}px`;
    stage.style.top = `${Math.round(deckPos.y + liftY)}px`;

    const halo = doc.createElement('div');
    halo.className = 'fx-shuffle-ring';
    stage.append(halo);

    // 8 layered crimson-gold card backs performing two crisp riffle splits & interleaves!
    for (let i = 0; i < 8; i++) {
      const card = doc.createElement('div');
      card.className = 'fx-shuffle-card';
      const isLeft = i % 2 === 0;
      const spreadX = isLeft ? -36 - (i * 2) : 36 + (i * 2);
      const tilt = isLeft ? -14 : 14;
      const stackY = (4 - i) * 1.6;
      card.style.zIndex = String(i + 1);
      stage.append(card);

      if (typeof card.animate === 'function') {
        card.animate(
          [
            { transform: `translate(-50%, -50%) translateY(${stackY}px) scale(0.7)`, opacity: 0 },
            { transform: `translate(-50%, -50%) translate(${spreadX}px, ${stackY - 6}px) rotate(${tilt}deg) scale(1)`, opacity: 1, offset: 0.24 },
            { transform: `translate(-50%, -50%) translate(0px, ${stackY - 12}px) rotate(0deg) scale(1.04)`, opacity: 1, offset: 0.46 },
            { transform: `translate(-50%, -50%) translate(${-spreadX * 0.85}px, ${stackY - 4}px) rotate(${-tilt * 0.8}deg) scale(1)`, opacity: 1, offset: 0.68 },
            { transform: `translate(-50%, -50%) translate(0px, ${stackY}px) rotate(0deg) scale(0.98)`, opacity: 1, offset: 0.86 },
            { transform: `translate(-50%, -50%) translate(0px, ${-liftY * 0.55}px) scale(0.5)`, opacity: 0 },
          ],
          { duration: 920, delay: i * 26, easing: 'cubic-bezier(0.25, 0.85, 0.3, 1)', fill: 'forwards' },
        );
      }
    }

    const lbl = doc.createElement('span');
    lbl.className = 'fx-shuffle-label';
    lbl.textContent = evt.reason || '牌库洗混';
    stage.append(lbl);
    fxLayerEl.append(stage);

    setTimeout(() => {
      stage.remove();
      spawnImpactRing(deckPos.x, deckPos.y, 'reap');
    }, 1180);
  };

  // --- Item 1: Hearthstone Creature Destruction Shatter Exit Animation ---
  const playDestroyAnimation = (evt: Extract<BattleFxEvent, { kind: 'destroy' }>) => {
    const pos = cachedCenters.get(evt.targetUid);
    const hostRect = battleViewport.getBoundingClientRect();
    const x = pos?.x ?? hostRect.width * 0.42;
    const y = pos?.y ?? hostRect.height * (evt.targetSide === 'ai' ? 0.34 : 0.62);

    const ghost = doc.createElement('div');
    ghost.className = 'fx-death-ghost';
    ghost.style.left = `${Math.round(x - 52)}px`;
    ghost.style.top = `${Math.round(y - 63)}px`;

    const oval = doc.createElement('span');
    oval.className = 'b-creature-oval';
    const art = doc.createElement('img');
    art.className = 'b-creature-art';
    showCardFace(art, evt.cardNumber);
    oval.append(art);

    const frame = doc.createElement('img');
    frame.className = 'b-creature-frame';
    frame.src = resolveAsset(rarityFrameFile(evt.rarity, evt.cardNumber));

    const smoke = doc.createElement('span');
    smoke.className = 'fx-death-smoke';

    ghost.append(oval, frame, smoke);
    fxLayerEl.append(ghost);

    // 6 bursting crimson-ash shards
    for (let i = 0; i < 6; i++) {
      const shard = doc.createElement('span');
      shard.className = 'fx-death-shard';
      shard.style.left = `${Math.round(x)}px`;
      shard.style.top = `${Math.round(y)}px`;
      fxLayerEl.append(shard);
      const angle = (Math.PI * 2 * i) / 6 + (Math.random() - 0.5) * 0.4;
      const dist = 54 + Math.random() * 44;
      if (typeof shard.animate === 'function') {
        shard.animate(
          [
            { transform: 'translate(-50%,-50%) scale(1.1) rotate(0deg)', opacity: 1 },
            {
              transform: `translate(${Math.round(Math.cos(angle) * dist)}px, ${Math.round(Math.sin(angle) * dist + 14)}px) scale(0.15) rotate(${180 + i * 45}deg)`,
              opacity: 0,
            },
          ],
          { duration: 680, delay: 90, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'forwards' },
        );
      }
      setTimeout(() => shard.remove(), 820);
    }

    triggerBoardShake('hit');
    setTimeout(() => ghost.remove(), 760);
  };

  // --- Item 2: Epic Crown Shard Forging & Grand 3-Shard Crown Unification Cinematics ---
  const playForgeCinematic = (evt: Extract<BattleFxEvent, { kind: 'forge-shard' }>) => {
    const hostRect = battleViewport.getBoundingClientRect();
    if (hostRect.width === 0) return;
    const cx = hostRect.width * 0.43;
    const cy = hostRect.height * 0.48;

    const sourceBox = evt.side === 'player' ? playerAmberBox : aiAmberBox;
    const crownTarget = evt.side === 'player' ? playerCrownImg : aiCrownImg;
    const sRect = sourceBox.getBoundingClientRect();
    const cRect = crownTarget.getBoundingClientRect();
    const startX = sRect.left + 16 - hostRect.left;
    const startY = sRect.top + sRect.height / 2 - hostRect.top;
    const crownX = cRect.left + cRect.width / 2 - hostRect.left;
    const crownY = cRect.top + cRect.height / 2 - hostRect.top;

    // Step 1: Glossy 3D Aember crystals rise from corner pool and spiral into screen center!
    const count = Math.min(Math.max(3, evt.cost), 8);
    for (let i = 0; i < count; i++) {
      const gem = doc.createElement('img');
      gem.src = amberIconSrc();
      gem.alt = '';
      gem.className = 'fx-amber-vortex';
      gem.style.left = `${Math.round(startX - 18)}px`;
      gem.style.top = `${Math.round(startY - 18)}px`;
      fxLayerEl.append(gem);

      const angle0 = (Math.PI * 2 * i) / count;
      const angle1 = angle0 + Math.PI * 1.15;
      const rOuter = 115;
      const rInner = 46;
      const dxC = cx - startX;
      const dyC = cy - startY;

      if (typeof gem.animate === 'function') {
        const anim = gem.animate(
          [
            { transform: 'translate(0px, 0px) scale(0.5)', opacity: 0.2 },
            {
              transform: `translate(${Math.round(dxC + Math.cos(angle0) * rOuter)}px, ${Math.round(dyC + Math.sin(angle0) * rOuter)}px) scale(1.25) rotate(120deg)`,
              opacity: 1,
              offset: 0.42,
            },
            {
              transform: `translate(${Math.round(dxC + Math.cos(angle1) * rInner)}px, ${Math.round(dyC + Math.sin(angle1) * rInner)}px) scale(1.35) rotate(300deg)`,
              opacity: 1,
              offset: 0.78,
            },
            {
              transform: `translate(${Math.round(dxC)}px, ${Math.round(dyC)}px) scale(0.2) rotate(420deg)`,
              opacity: 0,
            },
          ],
          { duration: 1120, delay: i * 55, easing: 'cubic-bezier(0.25, 0.85, 0.35, 1)', fill: 'forwards' },
        );
        anim.onfinish = () => gem.remove();
      } else {
        setTimeout(() => gem.remove(), 1200 + i * 55);
      }
    }

    // Step 2: Converge into Crown Shard at screen center!
    const convergeDelay = 980;

    if (evt.shard < 3) {
      setTimeout(() => {
        spawnImpactRing(cx, cy, 'clash');
        const shardImg = doc.createElement('img');
        shardImg.src = resolveAsset(evt.shard === 1 ? 'images/shard-left.svg' : 'images/shard-right.svg');
        shardImg.alt = '';
        shardImg.className = 'fx-forged-shard';
        shardImg.style.left = `${Math.round(cx - 56)}px`;
        shardImg.style.top = `${Math.round(cy - 60)}px`;
        fxLayerEl.append(shardImg);

        const toX = crownX - cx;
        const toY = crownY - cy;
        if (typeof shardImg.animate === 'function') {
          const anim = shardImg.animate(
            [
              { transform: 'scale(0.25) rotate(-18deg)', opacity: 0 },
              { transform: 'scale(1.38) rotate(0deg)', opacity: 1, offset: 0.25 },
              { transform: 'scale(1.25) rotate(0deg)', opacity: 1, offset: 0.62 },
              { transform: `translate(${Math.round(toX)}px, ${Math.round(toY)}px) scale(0.55) rotate(0deg)`, opacity: 1 },
            ],
            { duration: 1380, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
          );
          anim.onfinish = () => {
            shardImg.remove();
            triggerBoardShake('thud');
            spawnImpactRing(crownX, crownY, 'slam');
          };
        } else {
          setTimeout(() => { shardImg.remove(); triggerBoardShake('thud'); }, 1400);
        }
      }, convergeDelay);
    } else {
      // SHARD 3 GRAND FINALE: Central Core hovers in glowing sunburst -> Left & Right shards glide from corner -> UNIFY INTO COMPLETE CROWN!
      forgeFinaleInProgress = true;
      setModalOpen(gameoverModal, false);

      setTimeout(() => {
        const finale = doc.createElement('div');
        finale.className = 'fx-crown-finale';
        finale.style.left = `${Math.round(cx)}px`;
        finale.style.top = `${Math.round(cy)}px`;

        const sunburst = doc.createElement('img');
        sunburst.src = resolveAsset('images/fx-sunburst.svg');
        sunburst.className = 'fx-finale-sunburst';

        const centerShard = doc.createElement('img');
        centerShard.src = resolveAsset('images/shard-center.svg');
        centerShard.className = 'fx-finale-center-shard';

        const leftShard = doc.createElement('img');
        leftShard.src = resolveAsset('images/shard-left.svg');
        leftShard.className = 'fx-finale-wing fx-finale-left';

        const rightShard = doc.createElement('img');
        rightShard.src = resolveAsset('images/shard-right.svg');
        rightShard.className = 'fx-finale-wing fx-finale-right';

        const fullCrown = doc.createElement('img');
        fullCrown.src = crownSrc(3);
        fullCrown.className = 'fx-finale-full-crown';
        fullCrown.hidden = true;

        const label = doc.createElement('strong');
        label.className = 'fx-finale-label';
        label.textContent = evt.side === 'player' ? '三片合一 · 王冠圆满！' : '敌方熔铸完整王冠！';

        finale.append(sunburst, leftShard, rightShard, centerShard, fullCrown, label);
        fxLayerEl.append(finale);

        const fromX = crownX - cx;
        const fromY = crownY - cy;
        if (typeof leftShard.animate === 'function') {
          leftShard.animate(
            [
              { transform: `translate(${Math.round(fromX)}px, ${Math.round(fromY)}px) scale(0.45)`, opacity: 0.2 },
              { transform: 'translate(-118px, 6px) scale(1.12)', opacity: 1, offset: 0.65 },
              { transform: 'translate(-44px, 2px) scale(1.05)', opacity: 1 },
            ],
            { duration: 1350, delay: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
          );
          rightShard.animate(
            [
              { transform: `translate(${Math.round(fromX)}px, ${Math.round(fromY)}px) scale(0.45)`, opacity: 0.2 },
              { transform: 'translate(118px, 6px) scale(1.12)', opacity: 1, offset: 0.65 },
              { transform: 'translate(44px, 2px) scale(1.05)', opacity: 1 },
            ],
            { duration: 1350, delay: 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
          );
        }

        // Fuse moment!
        setTimeout(() => {
          leftShard.hidden = true;
          rightShard.hidden = true;
          centerShard.hidden = true;
          fullCrown.hidden = false;
          spawnImpactRing(cx, cy, 'clash');
          triggerBoardShake('hit');
        }, 1780);

        // Reveal Victory/Defeat modal after the grand crown celebration!
        setTimeout(() => {
          finale.remove();
          forgeFinaleInProgress = false;
          if (state?.phase === 'game-over') setModalOpen(gameoverModal, true);
        }, 3150);
      }, convergeDelay);
    }
  };

  const drainFxQueue = () => {
    if (!state || state.fxQueue.length === 0) return;
    const queue = state.fxQueue.splice(0, state.fxQueue.length);

    let hadHeavySlam = false;
    let hadDamage = false;

    for (const evt of queue) {
      if (evt.kind === 'summon') {
        recentlySummonedUids.add(evt.uid);
        hadHeavySlam = true;
      }
    }

    if (hadHeavySlam) {
      setTimeout(() => {
        sfx.playCardSlam();
        triggerBoardShake('thud');
        const hostRect = battleViewport.getBoundingClientRect();
        for (const uid of recentlySummonedUids) {
          const el = battleViewport.querySelector<HTMLElement>(`[data-creature-uid="${uid}"], [data-art-uid="${uid}"]`);
          if (el) {
            const r = el.getBoundingClientRect();
            spawnImpactRing(r.left + r.width / 2 - hostRect.left, r.top + r.height / 2 - hostRect.top, 'slam');
          }
        }
      }, 240);
    }

    for (const evt of queue) {
      if (evt.kind === 'aoe-wave') {
        playAoeWave(evt);
      } else if (evt.kind === 'projectile') {
        playProjectile(evt);
      } else if (evt.kind === 'fight-clash') {
        sfx.playClash();
        playCollisionLunge(evt.attackerUid, evt.defenderUid);
      } else if (evt.kind === 'destroy') {
        sfx.playDestroy();
        playDestroyAnimation(evt);
      } else if (evt.kind === 'purge-vortex') {
        playPurgeVortex(evt);
      } else if (evt.kind === 'forge-shard') {
        sfx.playForgeShard(evt.shard);
        playForgeCinematic(evt);
      } else if (evt.kind === 'unforge-shard') {
        playUnforgeShard(evt);
      } else if (evt.kind === 'damage') {
        const pos = getBoardCardCenter(evt.targetUid);
        const hostRect = battleViewport.getBoundingClientRect();
        const fallbackX = hostRect.width * 0.42;
        const fallbackY = hostRect.height * (evt.targetSide === 'ai' ? 0.34 : 0.62);
        const x = pos?.x ?? fallbackX;
        const y = pos?.y ?? fallbackY;

        if (evt.shieldImmune) {
          sfx.playArmorBlock();
          spawnImpactRing(x, y, 'activate');
          spawnFloatingNumber(x, y - 16, '🛡 护盾免伤!', 'block');
        } else if (evt.dodged) {
          spawnFloatingNumber(x, y - 16, '闪避!', 'dodge');
        } else if (evt.dealt > 0) {
          hadDamage = true;
          spawnFloatingNumber(x, y - 8, `-${evt.dealt}`, 'dmg');
        } else if (evt.blocked > 0) {
          sfx.playArmorBlock();
          spawnFloatingNumber(x, y - 14, `护甲 -${evt.blocked}`, 'block');
        }
      } else if (evt.kind === 'heal') {
        const pos = getBoardCardCenter(evt.targetUid);
        if (pos) {
          sfx.playHeal();
          spawnImpactRing(pos.x, pos.y, 'activate');
          spawnFloatingNumber(pos.x, pos.y - 16, `+${evt.amount}`, 'heal');
        }
      } else if (evt.kind === 'amber-gain') {
        if (evt.fromKind === 'steal') sfx.playAmberSteal();
        else sfx.playAmberGain(0);
        spawnFlyingAmber(evt);
      } else if (evt.kind === 'amber-capture') {
        sfx.playAmberSteal();
        spawnCaptureAmber(evt);
      } else if (evt.kind === 'amber-lose') {
        if (evt.reason !== 'steal') sfx.playAmberLose();
        spawnAmberLose(evt);
      } else if (evt.kind === 'reap-burst') {
        sfx.playReap();
        playReapBurst(evt);
      } else if (evt.kind === 'card-activate') {
        playCardActivate(evt);
      } else if (evt.kind === 'stun-fx') {
        playStunFx(evt);
      } else if (evt.kind === 'zone-fly') {
        playZoneFly(evt);
      } else if (evt.kind === 'control-steal') {
        playControlSteal(evt);
      } else if (evt.kind === 'chain-fx') {
        playChainFx(evt);
      } else if (evt.kind === 'check-alert') {
        playCheckAlert(evt);
      } else if (evt.kind === 'draw-cards') {
        playDrawCards(evt);
      } else if (evt.kind === 'deck-top-fx') {
        playDeckTopFx(evt);
      } else if (evt.kind === 'deck-shuffle-fx') {
        playDeckShuffleFx(evt);
      }
    }

    if (hadDamage) triggerBoardShake('hit');

    if (recentlySummonedUids.size > 0) {
      setTimeout(() => recentlySummonedUids.clear(), 650);
    }
  };

  const getSetupDeckPool = (role: 'player' | 'ai'): ArchonDeck[] => {
    const list = getPlayableDecks();
    const extra = role === 'player' ? tempRandomPlayerDeck : tempRandomAiDeck;
    if (extra && !list.some((d) => d.id === extra.id)) return [extra, ...list];
    return list;
  };

  const renderSetupDecks = () => {
    const buildList = (container: HTMLElement, role: 'player' | 'ai', currentId: string) => {
      const pool = getSetupDeckPool(role);
      const nodes: HTMLElement[] = [];
      for (const deck of pool) {
        const row = doc.createElement('div');
        row.className = 'deck-pick-row' + (deck.id === currentId ? ' active' : '');

        const pickBtn = doc.createElement('button');
        pickBtn.type = 'button';
        pickBtn.className = 'deck-pick-main';
        pickBtn.setAttribute('data-deck-role', role);
        pickBtn.setAttribute('data-deck-id', deck.id);

        const top = doc.createElement('div');
        top.className = 'deck-pick-top';
        const nameEl = doc.createElement('strong');
        nameEl.textContent = `${deck.favorite ? '★ ' : ''}${deck.name}`;
        top.append(nameEl);

        const icons = doc.createElement('span');
        icons.className = 'deck-pick-icons';
        for (const h of deck.houses) {
          const img = doc.createElement('img');
          img.src = houseSrc(h);
          img.alt = HOUSE_NAMES_ZH[h];
          img.className = 'deck-pick-house';
          img.draggable = false;
          icons.append(img);
        }
        top.append(icons);

        const sub = doc.createElement('span');
        sub.className = 'deck-pick-sub';
        const tag = deck.source === 'custom' ? '自定义' : deck.source === 'random' ? '随机生成' : '预组';
        sub.textContent = `[${tag}] ${deck.subtitle}`;

        pickBtn.append(top, sub);

        const infoBtn = doc.createElement('button');
        infoBtn.type = 'button';
        infoBtn.className = 'deck-info-btn';
        infoBtn.textContent = 'ⓘ';
        infoBtn.title = `查看「${deck.name}」牌表`;
        infoBtn.setAttribute('aria-label', `查看${deck.name}牌表`);
        infoBtn.setAttribute('data-deck-info-role', role);
        infoBtn.setAttribute('data-deck-info-id', deck.id);

        row.append(pickBtn, infoBtn);
        nodes.push(row);
      }
      container.replaceChildren(...nodes);
    };

    const pPool = getSetupDeckPool('player');
    if (!pPool.some((d) => d.id === selectedPlayerDeckId) && pPool[0]) selectedPlayerDeckId = pPool[0].id;
    const aPool = getSetupDeckPool('ai');
    if (!aPool.some((d) => d.id === selectedAiDeckId) && aPool[0]) selectedAiDeckId = aPool[0].id;

    buildList(playerDeckListEl, 'player', selectedPlayerDeckId);
    buildList(aiDeckListEl, 'ai', selectedAiDeckId);

    const isTempSelected = tempRandomPlayerDeck !== null && selectedPlayerDeckId === tempRandomPlayerDeck.id;
    const alreadySaved = tempRandomPlayerDeck ? getPlayableDecks().some((d) => d.id === tempRandomPlayerDeck!.id) : false;
    saveRandomBtn.hidden = !isTempSelected || alreadySaved;
  };

  const renderHouseBadges = (
    container: HTMLElement,
    houses: readonly HouseId[],
    activeHouse: HouseId | null,
    isActiveSide: boolean,
    secondaryHouse: HouseId | null = null,
  ) => {
    const nodes: HTMLElement[] = [];
    for (const h of houses) {
      const active = isActiveSide && (activeHouse === h || secondaryHouse === h);
      const chip = doc.createElement('span');
      chip.className = 'archon-house-chip' + (active ? ' active' : '');
      const img = doc.createElement('img');
      img.src = houseSrc(h);
      img.alt = HOUSE_NAMES_ZH[h];
      img.draggable = false;
      const lbl = doc.createElement('span');
      lbl.textContent = HOUSE_NAMES_ZH[h];
      chip.append(img, lbl);
      nodes.push(chip);
    }
    container.replaceChildren(...nodes);
  };

  const renderCrownProgress = (imgEl: HTMLImageElement, crowns: number, justForged: boolean, targetCrowns = 3) => {
    const displayCrowns = crowns >= targetCrowns ? 3 : Math.max(0, Math.min(2, crowns));
    imgEl.src = crownSrc(displayCrowns);
    imgEl.classList.toggle('just-forged', justForged);
  };

  /** Heavy-framed rectangular artifacts centered under creatures: ONLY house icon + main artwork + riveted brass frame! */
  const renderArtifacts = (container: HTMLElement, side: PlayerSide, artifacts: readonly ArtifactInPlay[]) => {
    if (!state) return;
    if (artifacts.length === 0) {
      const empty = doc.createElement('span');
      empty.className = 'zone-empty-hint';
      empty.textContent = side === 'ai' ? '敌方神器区（空）' : '我方神器区（空）';
      container.replaceChildren(empty);
      return;
    }
    const nodes: HTMLElement[] = [];
    const tutStep = getActiveTutorialStep(state);
    for (const art of artifacts) {
      const frag = artifactTpl.content.cloneNode(true) as DocumentFragment;
      const btn = frag.querySelector<HTMLButtonElement>('.b-artifact')!;
      btn.setAttribute('data-side', side);
      btn.setAttribute('data-art-uid', art.uid);
      btn.setAttribute('aria-label', art.card.name);
      btn.classList.toggle('exhausted', art.exhausted);
      const usable = side === 'player' && canUseArtifact(state, 'player', art);
      const isTarget =
        (state.pending?.kind === 'artifact-target' || state.pending?.kind === 'permanent-target') &&
        Boolean(state.pending.validArtifactUids?.includes(art.uid));
      const spotlightArt =
        side === 'player' &&
        usable &&
        Boolean(
          tutStep &&
          tutStep.highlightAction === 'action' &&
          (!tutStep.highlightCardNumber || tutStep.highlightCardNumber === art.card.number),
        );
      const artLocked = Boolean(
        tutStep?.strictLock &&
          (state.pending
            ? !isTarget
            : side === 'player'
            ? !isTutorialActionAllowed(state, { kind: 'action', cardNumber: art.card.number }).allowed
            : true),
      );
      btn.classList.toggle('usable', usable);
      btn.classList.toggle('targetable', isTarget);
      btn.classList.toggle('tutorial-spotlight', spotlightArt);
      btn.classList.toggle('tutorial-locked', artLocked);
      btn.classList.toggle('just-summoned', recentlySummonedUids.has(art.uid));
      btn.classList.toggle('selected', selectedItem?.kind === 'artifact' && selectedItem.uid === art.uid);

      const artImg = btn.querySelector<HTMLImageElement>('.b-artifact-art')!;
      showCardFace(artImg, art.card.number);
      artImg.alt = art.card.name;
      artImg.draggable = false;

      const frameImg = btn.querySelector<HTMLImageElement>('.b-artifact-frame')!;
      frameImg.src = resolveAsset('images/frame-artifact.svg');
      frameImg.draggable = false;

      const houseImg = btn.querySelector<HTMLImageElement>('.b-artifact-house')!;
      houseImg.src = houseSrc(art.effectiveHouse ?? art.card.houseId);
      houseImg.draggable = false;

      const artAmber = btn.querySelector<HTMLElement>('.b-artifact-amber');
      if (artAmber) {
        const stored = art.amberOnCard ?? 0;
        if (stored > 0) {
          artAmber.hidden = false;
          artAmber.querySelector<HTMLElement>('.b-art-amber-num')!.textContent = String(stored);
          btn.classList.add('has-amber');
        } else {
          artAmber.hidden = true;
          btn.classList.remove('has-amber');
        }
      }

      nodes.push(btn);
    }
    container.replaceChildren(...nodes);
  };

  const makeFlankGhost = (label: string): HTMLElement => {
    const g = doc.createElement('div');
    g.className = 'flank-ghost';
    g.textContent = label;
    return g;
  };

  /** Hearthstone-style oval portrait minions: rarity metal frame, top house emblem, top-left Aember icon, bottom Attack / Armor / Remaining HP! */
  const renderBattleline = (container: HTMLElement, side: PlayerSide, creatures: readonly CreatureInPlay[]) => {
    if (!state) return;
    const isDraggingCreatureHere = side === 'player' && dragState?.active && dragState.card.type === '生物';
    const dropZone = isDraggingCreatureHere ? dragState!.dropZone : 'none';
    container.classList.toggle('is-crowded', creatures.length >= 8);

    if (creatures.length === 0 && dropZone === 'none') {
      const empty = doc.createElement('div');
      empty.className = 'zone-empty-line';
      empty.textContent = side === 'ai' ? '敌方战线暂无生物' : '将生物拖至此处入场（左翼 / 右翼）';
      container.replaceChildren(empty);
      return;
    }

    const validTargets = attackDrag?.active
      ? attackDrag.validTargetUids
      : (state.pending?.validCreatureUids ?? []);
    const nodes: HTMLElement[] = [];

    if (isDraggingCreatureHere && (dropZone === 'left' || (creatures.length === 0 && dropZone === 'play'))) {
      nodes.push(makeFlankGhost(creatures.length === 0 ? '放入战线' : '← 左翼'));
    }

    const tutStep = getActiveTutorialStep(state);
    const tractorBeams =
      side === 'player' && state.matchConfig?.minigameId === 'saucer-whack' && Array.isArray(state.customState?.tractorBeamIndices)
        ? (state.customState!.tractorBeamIndices as number[])
        : [];
    const bowlingAiming = side === 'ai' && Boolean(activeCampaign?.selectedBowlingThrow);

    for (let crIdx = 0; crIdx < creatures.length; crIdx += 1) {
      const cr = creatures[crIdx]!;
      const frag = creatureTpl.content.cloneNode(true) as DocumentFragment;
      const btn = frag.querySelector<HTMLButtonElement>('.b-creature')!;
      btn.setAttribute('data-side', side);
      btn.setAttribute('data-creature-uid', cr.uid);
      const fogHidden = isCreatureFogHidden(state, side, cr);
      btn.setAttribute('aria-label', fogHidden ? '迷雾中的敌方生物' : cr.card.name);

      const frameImg = btn.querySelector<HTMLImageElement>('.b-creature-frame')!;
      frameImg.src = resolveAsset(fogHidden ? 'images/frame-minion-common.svg' : rarityFrameFile(cr.card.rarity, cr.card.number));
      frameImg.draggable = false;

      const kw = creatureKeywords(cr, state, side);
      const pow = getCreaturePower(state, side, cr);
      const remHp = Math.max(0, pow - cr.damage);
      const remArm = getRemainingArmor(state, side, cr);
      const usable = side === 'player' && canUseCreature(state, 'player', cr);
      const isTarget = validTargets.includes(cr.uid);
      const isAttackHovered = attackDrag?.active && attackDrag.hoveredTargetUid === cr.uid;
      const spotlightCr =
        side === 'player' &&
        usable &&
        Boolean(
          tutStep &&
          (tutStep.highlightAction === 'reap' || tutStep.highlightAction === 'fight' || tutStep.highlightAction === 'action') &&
          (!tutStep.highlightCardNumber || tutStep.highlightCardNumber === cr.card.number) &&
          (tutStep.highlightAction !== 'fight' || canCreatureFight(state, 'player', cr)),
        );
      let crLocked = false;
      let spotlightTarget = false;
      if (tutStep?.strictLock) {
        if (state.pending && (state.pending.kind === 'creature-target' || state.pending.kind === 'fight-target' || state.pending.kind === 'permanent-target')) {
          if (isTarget) {
            const targetOk = isTutorialActionAllowed(state, { kind: 'target-creature', cardNumber: cr.card.number }).allowed;
            crLocked = !targetOk;
            spotlightTarget = targetOk && (!tutStep.targetCardNumber || tutStep.targetCardNumber === cr.card.number);
          } else {
            crLocked = true;
          }
        } else if (attackDrag?.active) {
          if (isTarget) {
            crLocked = !isTutorialActionAllowed(state, { kind: 'target-creature', cardNumber: cr.card.number }).allowed;
          }
        } else if (side === 'player') {
          const allowReap = isTutorialActionAllowed(state, { kind: 'reap', cardNumber: cr.card.number }).allowed;
          const allowFight = isTutorialActionAllowed(state, { kind: 'fight', cardNumber: cr.card.number }).allowed;
          const allowAct = isTutorialActionAllowed(state, { kind: 'action', cardNumber: cr.card.number }).allowed;
          const isGuidedFriendlyTarget =
            tutStep.cursorMode === 'drag-card-to-friendly' && tutStep.targetCardNumber === cr.card.number;
          crLocked = !(allowReap || allowFight || allowAct || isGuidedFriendlyTarget);
        } else {
          const isFightGuided =
            tutStep.highlightAction === 'fight' &&
            (!tutStep.targetCardNumber || tutStep.targetCardNumber === cr.card.number);
          const isEnemyCardTarget =
            tutStep.cursorMode === 'drag-card-to-enemy' &&
            (!tutStep.targetCardNumber || tutStep.targetCardNumber === cr.card.number);
          crLocked = !(isFightGuided || isEnemyCardTarget);
        }
      }

      btn.classList.toggle('exhausted', cr.exhausted);
      btn.classList.toggle('usable', usable);
      btn.classList.toggle('taunt', !fogHidden && kw.taunt);
      btn.classList.toggle('elusive', !fogHidden && kw.elusive && !cr.elusiveUsedThisTurn);
      btn.classList.toggle(
        'shield-immune',
        !fogHidden && (state.players[side].shieldOfJusticeActive || Boolean(cr.invulnerableThisTurn)),
      );
      btn.classList.toggle('targetable', isTarget);
      btn.classList.toggle('attack-hover', Boolean(isAttackHovered));
      btn.classList.toggle('fog-hidden', fogHidden);
      btn.classList.toggle('tractor-locked', tractorBeams.includes(crIdx));
      btn.classList.toggle('bowling-target', bowlingAiming);
      btn.classList.toggle('tutorial-spotlight', spotlightCr || spotlightTarget);
      btn.classList.toggle('tutorial-locked', crLocked);
      btn.classList.toggle('just-summoned', recentlySummonedUids.has(cr.uid));
      btn.classList.toggle('selected', selectedItem?.kind === 'creature' && selectedItem.uid === cr.uid);

      const artImg = btn.querySelector<HTMLImageElement>('.b-creature-art')!;
      if (fogHidden) artImg.src = FOG_SHROUD_CARD_SVG;
      else showCardFace(artImg, cr.card.number);
      artImg.alt = fogHidden ? '迷雾潜伏单位' : cr.card.name;
      artImg.draggable = false;

      const houseImg = btn.querySelector<HTMLImageElement>('.b-creature-house-img')!;
      houseImg.src = houseSrc(cr.card.houseId);
      houseImg.draggable = false;

      // Top-left captured Æmber (icon + floating number ONLY, no text!)
      const capEl = btn.querySelector<HTMLElement>('.b-creature-cap')!;
      if (!fogHidden && cr.capturedAmber > 0) {
        capEl.hidden = false;
        capEl.querySelector<HTMLElement>('.b-cap-num')!.textContent = String(cr.capturedAmber);
      } else {
        capEl.hidden = true;
      }

      // Top-right Upgrade attachment indicator badge!
      const upgEl = btn.querySelector<HTMLElement>('.b-creature-upg');
      if (upgEl) {
        if (!fogHidden && cr.upgrades.length > 0) {
          upgEl.hidden = false;
          upgEl.querySelector<HTMLElement>('.b-upg-num')!.textContent = String(cr.upgrades.length);
          btn.classList.add('has-upgrades');
        } else {
          upgEl.hidden = true;
          btn.classList.remove('has-upgrades');
        }
      }

      btn.querySelector<HTMLElement>('.b-creature-stun')!.hidden = fogHidden || !cr.stunned;

      // Bottom 3 stat badges: Attack (effective Power), Armor (center, only when >0), Remaining HP (power - damage)
      const atkVal = btn.querySelector<HTMLElement>('.b-stat-atk-val')!;
      atkVal.textContent = fogHidden ? '?' : String(pow);
      atkVal.classList.toggle('buffed', !fogHidden && pow > (cr.card.power ?? 0));

      const armBadge = btn.querySelector<HTMLElement>('.b-stat-arm')!;
      if (!fogHidden && remArm > 0) {
        armBadge.hidden = false;
        armBadge.querySelector<HTMLElement>('.b-stat-arm-val')!.textContent = String(remArm);
      } else {
        armBadge.hidden = true;
      }

      const hpVal = btn.querySelector<HTMLElement>('.b-stat-hp-val')!;
      hpVal.textContent = fogHidden ? '?' : String(remHp);
      hpVal.classList.toggle('wounded', !fogHidden && cr.damage > 0);

      nodes.push(btn);
    }

    if (isDraggingCreatureHere && dropZone === 'right' && creatures.length > 0) {
      nodes.push(makeFlankGhost('右翼 →'));
    }

    container.classList.toggle('drag-middle-warn', isDraggingCreatureHere && dropZone === 'middle-blocked');
    container.replaceChildren(...nodes);
  };

  const renderHand = () => {
    if (!state) return;
    const p = state.players.player;
    const archivePickIds = state.pending?.kind === 'hand-archive' ? (state.pending.validHandUids ?? []) : [];
    const tutStep = getActiveTutorialStep(state);
    const nodes: HTMLElement[] = [];
    for (const inst of p.hand) {
      const frag = handTpl.content.cloneNode(true) as DocumentFragment;
      const btn = frag.querySelector<HTMLButtonElement>('.b-hand-card')!;
      btn.setAttribute('data-hand-uid', inst.uid);
      btn.draggable = false;
      const playable = canPlayHandCard(state, 'player', inst);
      const discardable = canDiscardHandCard(state, 'player', inst);
      const archivePick = archivePickIds.includes(inst.uid);
      const spotlightHand = Boolean(
        tutStep &&
        ((tutStep.highlightAction === 'play' &&
          playable &&
          (!tutStep.highlightCardNumber || tutStep.highlightCardNumber === inst.card.number)) ||
          (tutStep.highlightAction === 'discard' &&
            discardable &&
            (!tutStep.highlightCardNumber || tutStep.highlightCardNumber === inst.card.number))),
      );
      let handLocked = false;
      if (tutStep?.strictLock) {
        if (state.pending?.kind === 'hand-archive') {
          handLocked = !archivePick;
        } else {
          const allowPlay = isTutorialActionAllowed(state, { kind: 'play', cardNumber: inst.card.number }).allowed;
          const allowDiscard = isTutorialActionAllowed(state, { kind: 'discard', cardNumber: inst.card.number }).allowed;
          handLocked = !(allowPlay || allowDiscard);
        }
      }

      const offHouse = Boolean(
        state.activeHouse &&
        !state.matchConfig?.ignoreHouseRestriction &&
        !isHouseActive(state, inst.card.houseId),
      );
      btn.classList.toggle('playable', playable);
      btn.classList.toggle('off-house', offHouse);
      btn.classList.toggle('archive-pick', archivePick);
      btn.classList.toggle('tutorial-spotlight', spotlightHand);
      btn.classList.toggle('tutorial-locked', handLocked);
      btn.classList.toggle('dragging-source', dragState?.active === true && dragState.uid === inst.uid);
      btn.classList.toggle('selected', selectedItem?.kind === 'hand' && selectedItem.uid === inst.uid);

      const artImg = btn.querySelector<HTMLImageElement>('.b-hand-art')!;
      showCardFace(artImg, inst.card.number);
      artImg.alt = inst.card.name;
      artImg.draggable = false;

      const houseImg = btn.querySelector<HTMLImageElement>('.b-hand-house-img')!;
      houseImg.src = houseSrc(inst.card.houseId);
      houseImg.draggable = false;

      const ambEl = btn.querySelector<HTMLElement>('.b-hand-amber')!;
      if (inst.card.amber > 0) { ambEl.hidden = false; ambEl.textContent = `+${inst.card.amber}`; }
      else ambEl.hidden = true;

      btn.querySelector<HTMLElement>('.b-hand-name')!.textContent = inst.card.name;
      btn.querySelector<HTMLElement>('.b-hand-type')!.textContent = inst.card.type;
      nodes.push(btn);
    }
    playerHandEl.replaceChildren(...nodes);
  };

  const renderArchivePopovers = () => {
    if (!state) return;
    const aiArc = state.players.ai.archive;
    aiArchiveCountEl.textContent = String(aiArc.length);
    aiArchiveTextEl.textContent = aiArc.length === 0 ? '当前 0 张卡牌' : `当前面朝下归档 ${aiArc.length} 张卡牌`;

    const pArc = state.players.player.archive;
    playerArchiveCountEl.textContent = String(pArc.length);
    if (pArc.length === 0) {
      const empty = doc.createElement('p');
      empty.className = 'arc-pop-empty';
      empty.textContent = '归档区为空';
      playerArchiveListEl.replaceChildren(empty);
    } else {
      const items = pArc.map((inst) => {
        const row = doc.createElement('div');
        row.className = 'arc-pop-row';
        row.setAttribute('data-archive-card', inst.card.number);
        const img = doc.createElement('img');
        img.src = houseSrc(inst.card.houseId);
        img.alt = inst.card.house;
        img.draggable = false;
        const txt = doc.createElement('span');
        txt.textContent = `${inst.card.name}（${inst.card.type}）`;
        row.append(img, txt);
        return row;
      });
      playerArchiveListEl.replaceChildren(...items);
    }
  };

  const makeActionBtn = (label: string, action: string, value: string, cls = 'turn-act-btn'): HTMLButtonElement => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = label;
    b.setAttribute('data-battle-cmd', action);
    b.setAttribute('data-battle-val', value);
    return b;
  };

  const isPreGameSpotlightActive = (): boolean =>
    Boolean(activeCampaign && (activeCampaign.minecartTourStep !== null || activeCampaign.bowlingTourStep !== null));

  /** Renders large center-screen interactive decision overlays with Peek-Board Hide/Show toggle! */
  const renderCenterDecision = () => {
    if (!state || state.phase === 'game-over' || isPreGameSpotlightActive()) {
      centerDecisionEl.hidden = true;
      decisionRestorePill.hidden = true;
      return;
    }

    const needsMyMulligan = state.phase === 'mulligan' && !state.mulliganDone.player;
    const pendingBargain =
      state.activeSide === 'player' &&
      state.matchConfig?.minigameId === 'chains-auction' &&
      state.phase !== 'mulligan'
        ? (state.customState?.auctionOffer as DevilBargainOffer | undefined)
        : undefined;
    const needsDevilBargain = Boolean(pendingBargain && !pendingBargain.resolved);
    const needsMyForgeSplit = state.activeSide === 'player' && state.pending?.kind === 'forge-split';
    const eligibleSecondary =
      state.activeSide === 'player' &&
      state.pending === null &&
      state.phase === 'main' &&
      Boolean(state.matchConfig?.dualHousePerTurn) &&
      Boolean(state.activeHouse) &&
      !state.secondaryActiveHouse
        ? getEligibleSecondaryHouses(state, 'player')
        : [];
    const needsSecondaryHouse = eligibleSecondary.length > 0;
    const needsMyDecision =
      needsMyMulligan ||
      needsDevilBargain ||
      needsMyForgeSplit ||
      needsSecondaryHouse ||
      (state.activeSide === 'player' &&
        state.pending === null &&
        (state.phase === 'choose-house' || state.phase === 'archive-choice'));

    if (!needsMyDecision) {
      centerDecisionEl.hidden = true;
      decisionRestorePill.hidden = true;
      decisionHidden = false;
      lastDecisionPhase = '';
      return;
    }

    decisionSubEl.hidden = false;
    const phaseKey = `${state.turn}:${state.phase}:${state.pending?.kind ?? ''}:${needsSecondaryHouse ? 'sec' : ''}:${needsDevilBargain ? pendingBargain?.id ?? 'bargain' : ''}`;
    if (phaseKey !== lastDecisionPhase) {
      lastDecisionPhase = phaseKey;
      decisionHidden = false;
    }

    if (decisionHidden) {
      centerDecisionEl.hidden = true;
      decisionRestorePill.hidden = false;
      decisionRestorePill.textContent = needsDevilBargain
        ? '返回恶魔契约抉择'
        : needsMyForgeSplit
        ? '返回选择熔铸琥珀来源'
        : needsSecondaryHouse
        ? '返回选择第二激活势力'
        : state.phase === 'choose-house'
        ? '返回选择激活势力'
        : state.phase === 'archive-choice'
        ? '返回归档区决策'
        : '返回开局手牌调度';
      return;
    }

    decisionRestorePill.hidden = true;
    const p = state.players.player;

    if (needsDevilBargain && pendingBargain) {
      decisionPeekBtn?.classList.remove('tutorial-locked');
      decisionTitleEl.textContent = `⚖ ${pendingBargain.title}`;
      decisionSubEl.textContent = `占星魔拍卖官向你递出本回合契约（当前我方枷锁：${p.chains} 层）——抉择后进入选势力阶段`;

      const wrap = doc.createElement('div');
      wrap.className = 'bargain-modal-wrap';

      const hero = doc.createElement('div');
      hero.className = 'bargain-demon-hero';
      const ring = doc.createElement('div');
      ring.className = 'bargain-demon-ring';
      const portrait = doc.createElement('img');
      portrait.className = 'bargain-demon-portrait';
      portrait.src = resolveAsset('images/story/portrait-104.webp');
      portrait.alt = '占星魔拍卖官';
      portrait.draggable = false;
      ring.append(portrait);

      const quote = doc.createElement('p');
      quote.className = 'bargain-demon-quote';
      quote.textContent = '“签下这份冥府契约拿走巨额先手红利，还是拒绝交易、坐看对手分走一半好处？”';
      hero.append(ring, quote);

      const choices = doc.createElement('div');
      choices.className = 'bargain-choice-row';

      const acceptBtn = doc.createElement('button');
      acceptBtn.type = 'button';
      acceptBtn.className = 'bargain-choice-card is-accept';
      acceptBtn.setAttribute('data-bargain-accept', 'true');
      const accHead = doc.createElement('strong');
      accHead.className = 'bargain-choice-title';
      accHead.textContent = '📜 签下恶魔契约';
      const accGain = doc.createElement('span');
      accGain.className = 'bargain-choice-gain';
      const gainParts: string[] = [];
      if (pendingBargain.playerAmber > 0) gainParts.push(`+${pendingBargain.playerAmber} 琥珀`);
      if (pendingBargain.playerDraw > 0) gainParts.push(`抽 ${pendingBargain.playerDraw} 张牌`);
      accGain.textContent = `立即获得：${gainParts.join(' · ')}`;
      const accCost = doc.createElement('span');
      accCost.className = 'bargain-choice-cost';
      accCost.textContent = `代价：背负 +${pendingBargain.playerChains} 层枷锁`;
      acceptBtn.append(accHead, accGain, accCost);

      const refuseBtn = doc.createElement('button');
      refuseBtn.type = 'button';
      refuseBtn.className = 'bargain-choice-card is-refuse';
      refuseBtn.setAttribute('data-bargain-accept', 'false');
      const refHead = doc.createElement('strong');
      refHead.className = 'bargain-choice-title';
      refHead.textContent = '✋ 拒绝契约交易';
      const refSafe = doc.createElement('span');
      refSafe.className = 'bargain-choice-safe';
      refSafe.textContent = '我方不受枷锁惩罚（0 枷锁）';
      const refLoss = doc.createElement('span');
      refLoss.className = 'bargain-choice-cost';
      const aiParts: string[] = [];
      if (pendingBargain.aiHalfAmber > 0) aiParts.push(`+${pendingBargain.aiHalfAmber} 琥珀`);
      if (pendingBargain.aiHalfDraw > 0) aiParts.push(`抽 ${pendingBargain.aiHalfDraw} 牌`);
      refLoss.textContent = `敌方分润：${aiParts.join(' · ')}`;
      refuseBtn.append(refHead, refSafe, refLoss);

      choices.append(acceptBtn, refuseBtn);
      wrap.append(hero, choices);
      decisionBodyEl.replaceChildren(wrap);
      centerDecisionEl.hidden = false;
      return;
    }
    const activeTutStep = getActiveTutorialStep(state);
    const lockPeekDuringChooseHouse = Boolean(
      state.phase === 'choose-house' &&
      activeTutStep?.strictLock &&
      (activeTutStep.highlightAction === 'choose-house' || Boolean(activeTutStep.requiredHouse)),
    );
    decisionPeekBtn?.classList.toggle('tutorial-locked', lockPeekDuringChooseHouse);

    if (needsSecondaryHouse) {
      const displayHouses = [...new Set<HouseId>([...p.houses, ...eligibleSecondary])];
      decisionTitleEl.textContent = '双势超载 · 请选择第二激活势力';
      decisionSubEl.textContent = `已激活【${HOUSE_NAMES_ZH[state.activeHouse!]}】· 再选 1 个势力，本回合两大势力卡牌同时可用！`;
      const orbs = doc.createElement('div');
      orbs.className = 'house-orbs-row';
      for (const h of displayHouses) {
        const allowed = eligibleSecondary.includes(h);
        const handCnt = p.hand.filter((c) => c.card.houseId === h).length;
        const boardCnt = p.battleline.filter((c) => c.card.houseId === h && !c.exhausted).length +
          p.artifacts.filter((a) => a.card.houseId === h && !a.exhausted).length;
        const orb = doc.createElement('button');
        orb.type = 'button';
        orb.className = 'house-orb-btn house-pick-btn';
        orb.disabled = !allowed;
        orb.setAttribute('data-battle-cmd', 'choose-secondary-house');
        orb.setAttribute('data-battle-val', h);

        const halo = doc.createElement('span');
        halo.className = 'house-orb-floor-glow';
        halo.setAttribute('aria-hidden', 'true');

        const img = doc.createElement('img');
        img.className = 'house-orb-logo';
        img.src = houseSrc(h);
        img.alt = HOUSE_NAMES_ZH[h];
        img.draggable = false;

        const name = doc.createElement('strong');
        name.className = 'house-orb-name';
        name.textContent = HOUSE_NAMES_ZH[h];

        const stat = doc.createElement('span');
        stat.className = 'house-orb-stat';
        stat.textContent = h === state.activeHouse ? '主势力已激活' : `手牌 ${handCnt} · 可用场上 ${boardCnt}`;

        orb.append(halo, img, name, stat);
        orbs.append(orb);
      }
      decisionBodyEl.replaceChildren(orbs);
      centerDecisionEl.hidden = false;
      return;
    }

    if (needsMyForgeSplit && state.pending) {
      const cost = Number(state.pending.extra?.cost ?? 6);
      const poolBefore = Number(state.pending.extra?.poolBefore ?? p.amber);
      const safeBefore = Number(state.pending.extra?.safeBefore ?? 0);
      const safeNames = String(state.pending.extra?.safeNames ?? '神器存珀');
      decisionTitleEl.textContent = '选择熔铸琥珀来源';
      decisionSubEl.textContent = `本次熔铸需 ${cost} 琥珀 · 当前公共琥珀池 ${poolBefore} ｜ ${safeNames} 存珀 ${safeBefore}`;
      const grid = doc.createElement('div');
      grid.className = 'forge-split-grid';
      const nums = state.pending.validNumbers ?? [];
      for (const safeSpend of nums) {
        const poolSpend = cost - safeSpend;
        const btn = doc.createElement('button');
        btn.type = 'button';
        btn.className = 'forge-split-btn' + (safeSpend === nums[0] ? ' primary' : '');
        btn.setAttribute('data-battle-cmd', 'pending');
        btn.setAttribute('data-battle-val', String(safeSpend));

        const title = doc.createElement('strong');
        title.className = 'fs-title';
        title.textContent = safeSpend === 0
          ? `全用池中琥珀（池 ${poolSpend}）`
          : poolSpend === 0
          ? `全用神器存珀（存珀 ${safeSpend}）`
          : `池中 ${poolSpend} + 神器存珀 ${safeSpend}`;

        const sub = doc.createElement('span');
        sub.className = 'fs-sub';
        sub.textContent = `熔铸后剩余：池 ${poolBefore - poolSpend} · 存珀 ${safeBefore - safeSpend}`;

        btn.append(title, sub);
        grid.append(btn);
      }
      decisionBodyEl.replaceChildren(grid);
      centerDecisionEl.hidden = false;
      return;
    }

    if (state.phase === 'mulligan') {
      decisionTitleEl.textContent = '开局手牌调度';
      decisionSubEl.textContent = `当前手牌 ${p.hand.length} 张 · 可保留手牌，或洗回牌库少抽 1 张（抽 ${p.hand.length - 1} 张）`;
      const row = doc.createElement('div');
      row.className = 'decision-btn-row';
      row.append(
        makeActionBtn('保留起始手牌', 'mulligan', 'keep', 'decision-big-btn primary'),
        makeActionBtn(`重新调度（抽 ${p.hand.length - 1} 张）`, 'mulligan', 'redraw', 'decision-big-btn'),
      );
      decisionBodyEl.replaceChildren(row);
      centerDecisionEl.hidden = false;
      return;
    }

    if (state.phase === 'choose-house') {
      const eligibleHouses = getEligibleHousesToChoose(state, 'player');
      const displayHouses = [...new Set<HouseId>([...p.houses, ...eligibleHouses])];
      decisionTitleEl.textContent = '请选择本回合激活势力';
      const restricted = eligibleHouses.length < displayHouses.length;
      decisionSubEl.textContent = restricted
        ? '受场上/卡牌效果限制，仅高亮势力为本回合合法选项'
        : '';
      decisionSubEl.hidden = !restricted;
      const tutStep = getActiveTutorialStep(state);
      const reqHouse = tutStep?.requiredHouse ?? tutStep?.targetCardNumber;
      const orbs = doc.createElement('div');
      orbs.className = 'house-orbs-row';
      for (const h of displayHouses) {
        const allowed = eligibleHouses.includes(h);
        const handCnt = p.hand.filter((c) => c.card.houseId === h).length;
        const boardCnt = p.battleline.filter((c) => c.card.houseId === h && !c.exhausted).length +
          p.artifacts.filter((a) => a.card.houseId === h && !a.exhausted).length;
        const orb = doc.createElement('button');
        orb.type = 'button';
        const spotlightHouse = Boolean(
          allowed &&
          tutStep?.strictLock &&
          tutStep.highlightAction === 'choose-house' &&
          (!reqHouse || reqHouse === h),
        );
        const lockedHouse = Boolean(
          tutStep?.strictLock && !isTutorialActionAllowed(state, { kind: 'choose-house', house: h }).allowed,
        );
        orb.className =
          'house-orb-btn house-pick-btn' +
          (spotlightHouse ? ' tutorial-spotlight' : '') +
          (lockedHouse ? ' tutorial-locked' : '');
        orb.disabled = !allowed;
        orb.setAttribute('data-battle-cmd', 'choose-house');
        orb.setAttribute('data-battle-val', h);

        const halo = doc.createElement('span');
        halo.className = 'house-orb-floor-glow';
        halo.setAttribute('aria-hidden', 'true');

        const img = doc.createElement('img');
        img.className = 'house-orb-logo';
        img.src = houseSrc(h);
        img.alt = HOUSE_NAMES_ZH[h];
        img.draggable = false;

        const name = doc.createElement('strong');
        name.className = 'house-orb-name';
        name.textContent = HOUSE_NAMES_ZH[h];

        const stat = doc.createElement('span');
        stat.className = 'house-orb-stat';
        stat.textContent = `手牌 ${handCnt} · 可用场上 ${boardCnt}`;

        orb.append(halo, img, name, stat);
        orbs.append(orb);
      }
      decisionBodyEl.replaceChildren(orbs);
      centerDecisionEl.hidden = false;
      return;
    }

    if (state.phase === 'archive-choice') {
      decisionTitleEl.textContent = '归档区提取决策';
      decisionSubEl.textContent = `你的归档区中共有 ${p.archive.length} 张卡牌，是否一次性取回手牌？`;
      const wrap = doc.createElement('div');
      wrap.className = 'archive-decision-wrap';

      const icon = doc.createElement('img');
      icon.className = 'archive-decision-icon';
      icon.src = resolveAsset('images/icon-archive.svg');
      icon.alt = '归档秘匣';
      icon.draggable = false;

      const row = doc.createElement('div');
      row.className = 'decision-btn-row';
      row.append(
        makeActionBtn(`取回全部归档（+${p.archive.length} 张）`, 'archive-choice', 'take', 'decision-big-btn primary'),
        makeActionBtn('暂留归档区', 'archive-choice', 'keep', 'decision-big-btn'),
      );
      wrap.append(icon, row);
      decisionBodyEl.replaceChildren(wrap);
      centerDecisionEl.hidden = false;
      return;
    }

    centerDecisionEl.hidden = true;
  };

  /** Positions contextual action buttons DIRECTLY BELOW the selected board creature/artifact (or directly ABOVE selected hand card)! */
  const renderCardActionDock = () => {
    if (!state || state.activeSide !== 'player' || state.phase !== 'main' || state.pending || !selectedItem) {
      cardActionDockEl.hidden = true;
      return;
    }
    const p = state.players.player;
    const tutStep = getActiveTutorialStep(state);
    const btns: HTMLButtonElement[] = [];
    let anchor: HTMLElement | null = null;
    let placeAbove = false;

    if (selectedItem.kind === 'hand') {
      const inst = p.hand.find((c) => c.uid === selectedItem?.uid);
      anchor = playerHandEl.querySelector<HTMLElement>(`[data-hand-uid="${selectedItem.uid}"]`);
      placeAbove = true;
      if (inst) {
        const allowPlay = !tutStep?.strictLock || isTutorialActionAllowed(state, { kind: 'play', cardNumber: inst.card.number }).allowed;
        const allowDiscard = !tutStep?.strictLock || isTutorialActionAllowed(state, { kind: 'discard', cardNumber: inst.card.number }).allowed;
        if (allowPlay && canPlayHandCard(state, 'player', inst)) {
          const playBtn = makeActionBtn(`打出${inst.card.amber > 0 ? ` (+${inst.card.amber})` : ''}`, 'play-hand', inst.uid, 'dock-act-btn primary');
          if (tutStep?.highlightAction === 'play' && (!tutStep.highlightCardNumber || tutStep.highlightCardNumber === inst.card.number)) {
            playBtn.classList.add('tutorial-spotlight');
          }
          btns.push(playBtn);
        } else if (allowPlay && inst.card.type === '生物' && isHouseActive(state, inst.card.houseId) && isBattlelineFull(state, 'player')) {
          const fullBtn = doc.createElement('button');
          fullBtn.type = 'button';
          fullBtn.className = 'dock-act-btn';
          fullBtn.disabled = true;
          const lim = state.matchConfig?.battlelineLimit?.player ?? MAX_BATTLELINE_CREATURES;
          fullBtn.textContent = `战线已满（${lim}/${lim}）`;
          btns.push(fullBtn);
        }
        if (allowDiscard && canDiscardHandCard(state, 'player', inst)) {
          const discBtn = makeActionBtn('弃置', 'discard-hand', inst.uid, 'dock-act-btn');
          if (tutStep?.highlightAction === 'discard' && (!tutStep.highlightCardNumber || tutStep.highlightCardNumber === inst.card.number)) {
            discBtn.classList.add('tutorial-spotlight');
          }
          btns.push(discBtn);
        }
      }
    } else if (selectedItem.kind === 'creature') {
      const cr = p.battleline.find((c) => c.uid === selectedItem?.uid);
      anchor = playerBattlelineEl.querySelector<HTMLElement>(`[data-creature-uid="${selectedItem.uid}"]`);
      if (cr && canUseCreature(state, 'player', cr)) {
        const allowReap = !tutStep?.strictLock || isTutorialActionAllowed(state, { kind: 'reap', cardNumber: cr.card.number }).allowed;
        const allowFight = !tutStep?.strictLock || isTutorialActionAllowed(state, { kind: 'fight', cardNumber: cr.card.number }).allowed;
        const allowAct = !tutStep?.strictLock || isTutorialActionAllowed(state, { kind: 'action', cardNumber: cr.card.number }).allowed;
        if (cr.stunned) {
          if (allowReap || allowFight || allowAct) {
            btns.push(makeActionBtn('解除击晕', 'reap', cr.uid, 'dock-act-btn primary'));
          }
        } else {
          if (allowReap && canCreatureReap(state, 'player', cr)) {
            const reapBtn = makeActionBtn('收获', 'reap', cr.uid, 'dock-act-btn primary');
            if (tutStep?.highlightAction === 'reap' && (!tutStep.highlightCardNumber || tutStep.highlightCardNumber === cr.card.number)) {
              reapBtn.classList.add('tutorial-spotlight');
            }
            btns.push(reapBtn);
          }
          if (allowFight && canCreatureFight(state, 'player', cr)) {
            const fightBtn = makeActionBtn('战斗', 'fight', cr.uid, 'dock-act-btn danger');
            if (tutStep?.highlightAction === 'fight' && (!tutStep.highlightCardNumber || tutStep.highlightCardNumber === cr.card.number)) {
              fightBtn.classList.add('tutorial-spotlight');
            }
            btns.push(fightBtn);
          }
          if (allowAct && canCreatureAction(state, 'player', cr)) {
            const isOmniOnly = creatureHasOmni(cr) && !canCreatureReap(state, 'player', cr);
            const actText = isOmniOnly || creatureHasOmni(cr) ? '万能' : '行动';
            const actBtn = makeActionBtn(actText, 'creature-action', cr.uid, isOmniOnly ? 'dock-act-btn primary' : 'dock-act-btn');
            if (tutStep?.highlightAction === 'action' && (!tutStep.highlightCardNumber || tutStep.highlightCardNumber === cr.card.number)) {
              actBtn.classList.add('tutorial-spotlight');
            }
            btns.push(actBtn);
          }
        }
      }
    } else if (selectedItem.kind === 'artifact') {
      const art = p.artifacts.find((a) => a.uid === selectedItem?.uid);
      anchor = playerArtifactsEl.querySelector<HTMLElement>(`[data-art-uid="${selectedItem.uid}"]`);
      const allowArt = !tutStep?.strictLock || (art !== undefined && isTutorialActionAllowed(state, { kind: 'action', cardNumber: art.card.number }).allowed);
      if (art && allowArt && canUseArtifact(state, 'player', art)) {
        const artActBtn = makeActionBtn(artifactHasOmni(art) ? '发动万能' : '发动行动', 'artifact-action', art.uid, 'dock-act-btn primary');
        if (tutStep?.highlightAction === 'action' && (!tutStep.highlightCardNumber || tutStep.highlightCardNumber === art.card.number)) {
          artActBtn.classList.add('tutorial-spotlight');
        }
        btns.push(artActBtn);
      }
    }

    if (!anchor || btns.length === 0) {
      cardActionDockEl.hidden = true;
      return;
    }

    cardActionDockEl.replaceChildren(...btns);
    cardActionDockEl.hidden = false;

    const hostRect = battleViewport.getBoundingClientRect();
    const aRect = anchor.getBoundingClientRect();
    const dockRect = cardActionDockEl.getBoundingClientRect();
    const dockW = dockRect.width || 160;
    const dockH = dockRect.height || 38;

    let left = aRect.left + aRect.width / 2 - dockW / 2 - hostRect.left;
    left = Math.max(10, Math.min(hostRect.width - dockW - 10, left));

    let top = placeAbove
      ? aRect.top - hostRect.top - dockH - 8
      : aRect.bottom - hostRect.top + 10;
    if (top + dockH > hostRect.height - 8) {
      top = aRect.top - hostRect.top - dockH - 10;
    }

    cardActionDockEl.style.left = `${Math.round(left)}px`;
    cardActionDockEl.style.top = `${Math.round(top)}px`;
  };

  const renderTurnStrip = () => {
    if (!state) return;
    turnNumEl.textContent = `第 ${state.turn} 回合`;
    if (state.phase === 'mulligan') {
      turnSideEl.textContent = '开局调度';
      turnSideEl.classList.toggle('is-ai', state.mulliganDone.player && !state.mulliganDone.ai);
    } else {
      turnSideEl.textContent = state.activeSide === 'player' ? '你的回合' : '敌方回合';
      turnSideEl.classList.toggle('is-ai', state.activeSide === 'ai');
    }

    if (state.activeHouse) {
      turnHouseEl.hidden = false;
      turnHouseEl.textContent = state.secondaryActiveHouse
        ? `激活：${HOUSE_NAMES_ZH[state.activeHouse]} + ${HOUSE_NAMES_ZH[state.secondaryActiveHouse]}`
        : `激活：${HOUSE_NAMES_ZH[state.activeHouse]}`;
    } else if (state.matchConfig?.ignoreHouseRestriction) {
      turnHouseEl.hidden = false;
      turnHouseEl.textContent = '跨势力畅打';
    } else {
      turnHouseEl.hidden = true;
    }

    const firstRule = !state.matchConfig?.disableFirstTurnRule && state.turn === 1 && state.activeSide === state.firstPlayer;
    turnFirstRuleEl.hidden = !firstRule;
    if (firstRule) turnFirstRuleEl.textContent = `首回合限 1 张（${state.turn1CardsPlayedOrDiscarded}/1）`;

    const actions: HTMLElement[] = [];

    if (state.phase === 'game-over') {
      const pTarget = getCrownsToWin(state, 'player');
      turnPromptEl.textContent = state.customOutcomeReason
        ? state.customOutcomeReason
        : state.winner === 'player'
        ? `成功熔铸 ${pTarget} 枚王冠碎片！你获得了胜利！`
        : '敌方率先达成胜利条件。';
    } else if (state.phase === 'mulligan') {
      turnPromptEl.textContent = state.mulliganDone.player
        ? '已完成调度，等待敌方完成开局手牌调度...'
        : '请决定是否执行开局手牌调度';
    } else if (state.activeSide === 'ai') {
      turnPromptEl.textContent = '敌方统御者行动中（悬停右侧战局卡名可预览牌面）...';
    } else if (state.pending) {
      turnPromptEl.textContent = renderPerspectiveText(state.pending.prompt, 'player');
      if (state.pending.kind === 'flank') {
        actions.push(makeActionBtn('← 放入左翼', 'pending', 'left', 'turn-act-btn primary'));
        actions.push(makeActionBtn('放入右翼 →', 'pending', 'right', 'turn-act-btn primary'));
        actions.push(makeActionBtn('取消', 'cancel-pending', '', 'turn-act-btn'));
      } else if (state.pending.kind === 'choice-binary' && state.pending.options) {
        actions.push(makeActionBtn(state.pending.options[0], 'pending', '0', 'turn-act-btn primary'));
        actions.push(makeActionBtn(state.pending.options[1], 'pending', '1', 'turn-act-btn primary'));
      } else if (state.pending.kind === 'house-choice' && state.pending.validHouses) {
        for (const h of state.pending.validHouses) {
          actions.push(makeActionBtn(HOUSE_NAMES_ZH[h], 'pending', h, 'turn-act-btn primary'));
        }
      } else if (state.pending.kind === 'number-choice' && state.pending.validNumbers) {
        for (const n of state.pending.validNumbers) {
          actions.push(makeActionBtn(`力量 ${n}`, 'pending', String(n), 'turn-act-btn primary'));
        }
      } else if (state.pending.kind === 'fight-target') {
        actions.push(makeActionBtn('取消战斗', 'cancel-pending', '', 'turn-act-btn'));
      }
      if (state.pending.optional) {
        actions.push(makeActionBtn(state.pending.skipLabel ?? '结束选择 / 跳过', 'cancel-pending', '', 'turn-act-btn'));
      }
    } else {
      turnPromptEl.textContent = '拖拽手牌出牌 · 点击生物/神器在牌面下方操作 · 拖拽生物撞击敌方攻击';
    }

    turnActionsEl.replaceChildren(...actions);
    endTurnBtn.disabled = !(state.activeSide === 'player' && state.phase === 'main' && state.pending === null);
    renderCenterDecision();
    renderCardActionDock();
  };

  const renderVisualEffects = () => {
    if (!state?.lastVisualEvent) return;
    const evt = state.lastVisualEvent;
    if (evt.id === lastRenderedVisualId) return;
    lastRenderedVisualId = evt.id;

    if (evt.kind === 'house' || evt.kind === 'turn-end') {
      if (cutsceneTimer !== null) clearTimeout(cutsceneTimer);
      cutsceneIcon.src = evt.kind === 'house'
        ? houseSrc(evt.houseId ?? 'brobnar')
        : crownSrc(state.players[evt.side].crowns);

      cutsceneTitle.textContent = renderPerspectiveText(evt.title, 'player');
      cutsceneSub.textContent = renderPerspectiveText(evt.subtitle, 'player');
      cutsceneEl.classList.toggle('is-forge', false);
      cutsceneEl.classList.toggle('is-turn-end', evt.kind === 'turn-end');
      cutsceneEl.hidden = false;
      const dur = evt.kind === 'turn-end' ? 1150 : 1200;
      cutsceneTimer = setTimeout(() => {
        cutsceneEl.hidden = true;
        cutsceneTimer = null;
      }, dur);
    } else if (evt.kind === 'card-play' && evt.cardNumber) {
      if (cardFlyTimer !== null) clearTimeout(cardFlyTimer);
      const maskedByFog = shouldMaskVisualCardEvent(state, evt, (n) => CARD_BY_NUM.get(n));
      if (maskedByFog) {
        cardFlyImg.src = FOG_SHROUD_CARD_SVG;
        cardFlyTitle.textContent = '敌方潜伏入场';
        cardFlySub.textContent = '暗影迷雾 · 身份未知（进攻或偶数回合闪电照亮）';
      } else {
        showCardFace(cardFlyImg, evt.cardNumber);
        cardFlyTitle.textContent = renderPerspectiveText(evt.title, 'player');
        cardFlySub.textContent = renderPerspectiveText(evt.subtitle, 'player');
      }

      cardFlyActor.classList.remove('fly-from-player', 'fly-from-ai');
      cardFlyStage.hidden = false;
      void cardFlyActor.offsetWidth;
      cardFlyActor.classList.add(evt.side === 'player' ? 'fly-from-player' : 'fly-from-ai');

      cardFlyTimer = setTimeout(() => {
        cardFlyStage.hidden = true;
        cardFlyTimer = null;
      }, state.pending ? 480 : 1250);
    }
  };

  /** Renders every log line with clickable/hoverable `「卡名」` spans so players can preview any mentioned card! */
  const renderLogs = () => {
    if (!state) return;
    const st = state;
    const entries = [...st.log].reverse().map((e) => {
      const item = doc.createElement('div');
      item.className = `log-card tone-${e.tone ?? 'info'} side-${e.side}`;
      const tag = doc.createElement('span');
      tag.className = 'log-turn';
      tag.textContent = `T${e.turn}`;

      const txt = doc.createElement('span');
      txt.className = 'log-text';
      const localizedText = maskLogTextForFog(st, renderPerspectiveText(e.text, 'player'));
      const parts = localizedText.split(/(「[^」]+」)/g);
      for (const seg of parts) {
        if (!seg) continue;
        if (seg.startsWith('「') && seg.endsWith('」')) {
          const innerName = seg.slice(1, -1);
          const cardObj = CARD_BY_NAME.get(innerName);
          if (cardObj) {
            const link = doc.createElement('span');
            link.className = 'log-card-link';
            link.textContent = seg;
            link.setAttribute('data-log-card-num', cardObj.number);
            txt.append(link);
            continue;
          }
        }
        txt.append(doc.createTextNode(seg));
      }

      item.append(tag, txt);
      return item;
    });
    logRailEl.replaceChildren(...entries);
  };

  const hideTutorialCursor = () => {
    lastTutorialCursorKey = '';
    tutorialCursorLayerEl.hidden = true;
    tutorialCursorLayerEl.replaceChildren();
  };

  const GOLDEN_GAUNTLET_DATA_URI =
    'data:image/svg+xml;utf8,' +
    encodeURIComponent(
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="54" height="54">` +
        `<defs><linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">` +
        `<stop offset="0%" stop-color="#fff6bd"/><stop offset="48%" stop-color="#f4b531"/><stop offset="100%" stop-color="#8c4c08"/>` +
        `</linearGradient></defs>` +
        `<path d="M30 48 L48 39 L55 50 L38 60 Z" fill="#7a1f16" stroke="#ffe284" stroke-width="2.4" stroke-linejoin="round"/>` +
        `<path d="M8 8 L22 14 L26 24 L34 22 L38 28 L45 27 L50 35 L46 49 L32 56 L18 45 L15 31 L6 13 Z" fill="url(#g)" stroke="#3b1804" stroke-width="2.8" stroke-linejoin="round"/>` +
        `<circle cx="32" cy="37" r="4.4" fill="#ffec8b" stroke="#6e2806" stroke-width="1.8"/>` +
        `<path d="M12 13 L21 18 L24 27" fill="none" stroke="#fffce0" stroke-width="2.2" stroke-linecap="round"/>` +
        `</svg>`,
    );

  const createGoldenGauntletNode = (extraClass = '', labelText = ''): HTMLElement => {
    const wrap = doc.createElement('div');
    wrap.className = extraClass ? `tut-cursor-gauntlet ${extraClass}` : 'tut-cursor-gauntlet';
    const img = doc.createElement('img');
    img.src = GOLDEN_GAUNTLET_DATA_URI;
    img.alt = '';
    img.draggable = false;
    img.style.cssText = 'width:52px;height:52px;display:block;pointer-events:none;';
    wrap.append(img);
    if (labelText) {
      const lbl = doc.createElement('span');
      lbl.className = 'tut-cursor-label';
      lbl.textContent = labelText;
      wrap.append(lbl);
    }
    return wrap;
  };

  const renderTutorialTapCursor = (x: number, y: number, labelText = '点击') => {
    const qx = Math.round(x / 4) * 4;
    const qy = Math.round(y / 4) * 4;
    const key = `tap:${qx}:${qy}:${labelText}`;
    if (key === lastTutorialCursorKey && !tutorialCursorLayerEl.hidden) return;
    lastTutorialCursorKey = key;

    const rx = `${Math.round(x)}px`;
    const ry = `${Math.round(y)}px`;
    tutorialCursorLayerEl.style.setProperty('--fx-crownforge-cur-x0', rx);
    tutorialCursorLayerEl.style.setProperty('--fx-crownforge-cur-y0', ry);
    tutorialCursorLayerEl.style.setProperty('--fx-crownforge-cur-x1', rx);
    tutorialCursorLayerEl.style.setProperty('--fx-crownforge-cur-y1', ry);

    const ring1 = doc.createElement('span');
    ring1.className = 'tut-cursor-ripple';
    const ring2 = doc.createElement('span');
    ring2.className = 'tut-cursor-ripple';
    ring2.style.animationDelay = '0.45s';

    const gauntlet = createGoldenGauntletNode('is-tap', labelText);
    gauntlet.style.left = '-6px';
    gauntlet.style.top = '-6px';

    tutorialCursorLayerEl.replaceChildren(ring1, ring2, gauntlet);
    tutorialCursorLayerEl.hidden = false;
  };

  const renderTutorialGlideCursor = (x1: number, y1: number, x2: number, y2: number, labelText = '拖拽') => {
    const q = (v: number) => Math.round(v / 4) * 4;
    const key = `glide:${q(x1)}:${q(y1)}:${q(x2)}:${q(y2)}:${labelText}`;
    if (key === lastTutorialCursorKey && !tutorialCursorLayerEl.hidden) return;
    lastTutorialCursorKey = key;

    tutorialCursorLayerEl.style.setProperty('--fx-crownforge-cur-x0', `${Math.round(x1)}px`);
    tutorialCursorLayerEl.style.setProperty('--fx-crownforge-cur-y0', `${Math.round(y1)}px`);
    tutorialCursorLayerEl.style.setProperty('--fx-crownforge-cur-x1', `${Math.round(x2)}px`);
    tutorialCursorLayerEl.style.setProperty('--fx-crownforge-cur-y1', `${Math.round(y2)}px`);

    const NS = 'http://www.w3.org/2000/svg';
    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const lift = Math.min(92, Math.max(34, dist * 0.24));
    const cx = mx + (x2 >= x1 ? -lift * 0.22 : lift * 0.22);
    const cy = Math.max(24, my - lift * 0.52);
    const dAttr = `M ${Math.round(x1)} ${Math.round(y1)} Q ${Math.round(cx)} ${Math.round(cy)} ${Math.round(x2)} ${Math.round(y2)}`;

    const svg = doc.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'tut-cursor-svg');

    const defs = doc.createElementNS(NS, 'defs');
    const marker = doc.createElementNS(NS, 'marker');
    marker.setAttribute('id', 'kf-tut-arrowhead');
    marker.setAttribute('markerWidth', '12');
    marker.setAttribute('markerHeight', '12');
    marker.setAttribute('refX', '9');
    marker.setAttribute('refY', '6');
    marker.setAttribute('orient', 'auto');
    const arrowTip = doc.createElementNS(NS, 'path');
    arrowTip.setAttribute('d', 'M 1 1 L 11 6 L 1 11 L 3.8 6 Z');
    arrowTip.style.cssText = 'fill:#fff0a8;stroke:#8b4a06;stroke-width:1.2;stroke-dasharray:none;animation:none;';
    marker.append(arrowTip);
    defs.append(marker);
    svg.append(defs);

    const glowPath = doc.createElementNS(NS, 'path');
    glowPath.setAttribute('d', dAttr);
    glowPath.style.cssText =
      'fill:none;stroke:rgba(255,208,72,0.34);stroke-width:12;stroke-linecap:round;stroke-dasharray:none;animation:none;filter:none;';

    const dashPath = doc.createElementNS(NS, 'path');
    dashPath.setAttribute('class', 'tut-cursor-path');
    dashPath.setAttribute('d', dAttr);
    dashPath.setAttribute('marker-end', 'url(#kf-tut-arrowhead)');

    const startDot = doc.createElementNS(NS, 'circle');
    startDot.setAttribute('cx', String(Math.round(x1)));
    startDot.setAttribute('cy', String(Math.round(y1)));
    startDot.setAttribute('r', '7');
    startDot.setAttribute('fill', '#ffe888');
    startDot.setAttribute('stroke', '#6e3204');
    startDot.setAttribute('stroke-width', '2');

    svg.append(glowPath, dashPath, startDot);

    const targetRing = doc.createElement('span');
    targetRing.className = 'tut-cursor-ripple';

    const gauntlet = createGoldenGauntletNode('', labelText);
    gauntlet.style.left = `${Math.round(x1 - 6)}px`;
    gauntlet.style.top = `${Math.round(y1 - 6)}px`;

    // Sample quadratic Bezier waypoints so the golden gauntlet glides smoothly along the glowing curve
    if (typeof gauntlet.animate === 'function') {
      const frames: Keyframe[] = [];
      const steps = 8;
      for (let i = 0; i <= steps; i += 1) {
        const t = i / steps;
        const omt = 1 - t;
        const px = omt * omt * x1 + 2 * omt * t * cx + t * t * x2;
        const py = omt * omt * y1 + 2 * omt * t * cy + t * t * y2;
        const dx = Math.round(px - x1);
        const dy = Math.round(py - y1);
        const scale = i === 0 ? 0.9 : i === steps ? 1.06 : 1.02;
        const opacity = i === 0 ? 0.25 : i === steps ? 0.15 : 1;
        frames.push({
          transform: `translate(${dx}px, ${dy}px) scale(${scale})`,
          opacity,
          offset: 0.08 + t * 0.78,
        });
      }
      frames.unshift({ transform: 'translate(0px, 6px) scale(1.06)', opacity: 0.95, offset: 0 });
      frames.push({ transform: `translate(${Math.round(x2 - x1)}px, ${Math.round(y2 - y1)}px) scale(0.92)`, opacity: 0, offset: 1 });
      gauntlet.animate(frames, { duration: 1750, iterations: Infinity, easing: 'ease-in-out' });
    } else {
      gauntlet.classList.add('is-drag');
      gauntlet.style.left = '-6px';
      gauntlet.style.top = '-6px';
    }

    tutorialCursorLayerEl.replaceChildren(svg, targetRing, gauntlet);
    tutorialCursorLayerEl.hidden = false;
  };

  const updateTutorialCursor = () => {
    if (!state || dragState?.active || attackDrag?.active) {
      hideTutorialCursor();
      return;
    }
    const step = getActiveTutorialStep(state);
    if (
      !step ||
      state.activeSide !== 'player' ||
      state.phase === 'game-over' ||
      !tutorialModalEl.hidden ||
      !discardModal.hidden ||
      !rulesModal.hidden ||
      !gameoverModal.hidden
    ) {
      hideTutorialCursor();
      return;
    }

    const hostRect = battleViewport.getBoundingClientRect();
    if (hostRect.width === 0 || hostRect.height === 0) {
      hideTutorialCursor();
      return;
    }

    const centerOf = (el: Element | null): { x: number; y: number } | null => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) return null;
      return {
        x: r.left + r.width / 2 - hostRect.left,
        y: r.top + r.height / 2 - hostRect.top,
      };
    };

    // Priority 1 — Pending target / flank / choice prompt
    if (state.pending) {
      let pendingEl: HTMLElement | null = null;
      if (state.pending.kind === 'creature-target' || state.pending.kind === 'fight-target' || state.pending.kind === 'permanent-target') {
        if (step.targetCardNumber) {
          const valid = state.pending.validCreatureUids ?? [];
          const matchCr =
            state.players.player.battleline.find((c) => c.card.number === step.targetCardNumber && valid.includes(c.uid)) ??
            state.players.ai.battleline.find((c) => c.card.number === step.targetCardNumber && valid.includes(c.uid));
          if (matchCr) {
            pendingEl = battleViewport.querySelector<HTMLElement>(`.b-creature.targetable[data-creature-uid="${matchCr.uid}"]`);
          }
        }
        pendingEl ??=
          battleViewport.querySelector<HTMLElement>('.b-creature.targetable:not(.tutorial-locked)') ??
          battleViewport.querySelector<HTMLElement>('.b-creature.targetable') ??
          battleViewport.querySelector<HTMLElement>('.b-artifact.targetable');
      } else if (state.pending.kind === 'artifact-target') {
        pendingEl = battleViewport.querySelector<HTMLElement>('.b-artifact.targetable');
      } else if (state.pending.kind === 'hand-archive') {
        pendingEl = battleViewport.querySelector<HTMLElement>('.b-hand-card.archive-pick');
      } else {
        pendingEl =
          battleViewport.querySelector<HTMLElement>('.flank-drop-btn') ??
          battleViewport.querySelector<HTMLElement>('[data-battle-cmd="pending"]');
      }
      const p = centerOf(pendingEl);
      if (p) {
        renderTutorialTapCursor(p.x, p.y);
        return;
      }
    }

    // Priority 2 — Open card-action-dock showing the guided button
    if (!cardActionDockEl.hidden) {
      const dockSelectors: Record<NonNullable<typeof step.highlightAction>, string> = {
        play: '[data-battle-cmd="play-hand"], [data-battle-cmd="play"]',
        discard: '[data-battle-cmd="discard-hand"], [data-battle-cmd="discard"]',
        reap: '[data-battle-cmd="reap"]',
        fight: '[data-battle-cmd="fight"]',
        action: '[data-battle-cmd="creature-action"], [data-battle-cmd="artifact-action"], [data-battle-cmd="action"]',
        'end-turn': '.tutorial-spotlight',
        'choose-house': '.tutorial-spotlight',
      };
      const dockSel = step.highlightAction ? dockSelectors[step.highlightAction] : '.tutorial-spotlight';
      const dockBtn =
        cardActionDockEl.querySelector<HTMLElement>(dockSel) ??
        cardActionDockEl.querySelector<HTMLElement>('.tutorial-spotlight');
      const p = centerOf(dockBtn);
      if (p) {
        renderTutorialTapCursor(p.x, p.y);
        return;
      }
    }

    // Priority 3 — Follow step.cursorMode
    const findSpotlightHand = (): HTMLElement | null => {
      const spotted = playerHandEl.querySelector<HTMLElement>('.b-hand-card.tutorial-spotlight');
      if (spotted) return spotted;
      if (step.highlightCardNumber) {
        const inst = state!.players.player.hand.find((c) => c.card.number === step.highlightCardNumber);
        if (inst) return playerHandEl.querySelector<HTMLElement>(`[data-hand-uid="${inst.uid}"]`);
      }
      return null;
    };

    const findSpotlightCreature = (): HTMLElement | null => {
      const spotted = playerBattlelineEl.querySelector<HTMLElement>('.b-creature.tutorial-spotlight');
      if (spotted) return spotted;
      if (step.highlightCardNumber) {
        const cr = state!.players.player.battleline.find((c) => c.card.number === step.highlightCardNumber);
        if (cr) return playerBattlelineEl.querySelector<HTMLElement>(`[data-creature-uid="${cr.uid}"]`);
      }
      return null;
    };

    const findCreatureOnSide = (side: PlayerSide): HTMLElement | null => {
      const container = side === 'player' ? playerBattlelineEl : aiBattlelineEl;
      if (step.targetCardNumber) {
        const cr = state!.players[side].battleline.find((c) => c.card.number === step.targetCardNumber);
        if (cr) {
          const matched = container.querySelector<HTMLElement>(`[data-creature-uid="${cr.uid}"]`);
          if (matched) return matched;
        }
      }
      return container.querySelector<HTMLElement>('.b-creature');
    };

    const mode = step.cursorMode;
    if (mode === 'drag-card-to-board') {
      const from = centerOf(findSpotlightHand());
      const to = centerOf(playerBattlelineEl) ?? centerOf(battlefieldEl);
      if (from && to) {
        renderTutorialGlideCursor(from.x, from.y, to.x, to.y);
        return;
      }
    } else if (mode === 'drag-card-to-friendly') {
      const from = centerOf(findSpotlightHand());
      const to = centerOf(findCreatureOnSide('player')) ?? centerOf(playerBattlelineEl) ?? centerOf(battlefieldEl);
      if (from && to) {
        renderTutorialGlideCursor(from.x, from.y, to.x, to.y);
        return;
      }
    } else if (mode === 'drag-card-to-enemy') {
      const from = centerOf(findSpotlightHand());
      const to = centerOf(findCreatureOnSide('ai')) ?? centerOf(aiBattlelineEl) ?? centerOf(battlefieldEl);
      if (from && to) {
        renderTutorialGlideCursor(from.x, from.y, to.x, to.y);
        return;
      }
    } else if (mode === 'drag-creature-fight') {
      const from = centerOf(findSpotlightCreature());
      const to = centerOf(findCreatureOnSide('ai'));
      if (from && to) {
        renderTutorialGlideCursor(from.x, from.y, to.x, to.y);
        return;
      }
    } else if (mode === 'click-creature-reap') {
      const p = centerOf(findSpotlightCreature());
      if (p) {
        renderTutorialTapCursor(p.x, p.y);
        return;
      }
    } else if (mode === 'click-artifact-action') {
      let artEl = playerArtifactsEl.querySelector<HTMLElement>('.b-artifact.tutorial-spotlight');
      if (!artEl && step.highlightCardNumber) {
        const art = state.players.player.artifacts.find((a) => a.card.number === step.highlightCardNumber);
        if (art) artEl = playerArtifactsEl.querySelector<HTMLElement>(`[data-art-uid="${art.uid}"]`);
      }
      const p = centerOf(artEl);
      if (p) {
        renderTutorialTapCursor(p.x, p.y);
        return;
      }
    } else if (mode === 'click-card-discard') {
      const p = centerOf(findSpotlightHand());
      if (p) {
        renderTutorialTapCursor(p.x, p.y);
        return;
      }
    } else if (mode === 'click-house-orb') {
      if (!step.strictLock) {
        hideTutorialCursor();
        return;
      }
      const orbEl = !centerDecisionEl.hidden
        ? centerDecisionEl.querySelector<HTMLElement>('.house-orb-btn.tutorial-spotlight') ??
          centerDecisionEl.querySelector<HTMLElement>('.house-orb-btn:not(.tutorial-locked):not(:disabled)')
        : !decisionRestorePill.hidden
        ? decisionRestorePill
        : null;
      const p = centerOf(orbEl);
      if (p) {
        renderTutorialTapCursor(p.x, p.y);
        return;
      }
    } else if (mode === 'click-end-turn') {
      const p = !endTurnBtn.disabled ? centerOf(endTurnBtn) : null;
      if (p) {
        renderTutorialTapCursor(p.x, p.y);
        return;
      }
    }

    hideTutorialCursor();
  };

  const syncTutorialCursorPolling = (active: boolean) => {
    if (active) {
      if (tutorialCursorTimer === null) {
        tutorialCursorTimer = setInterval(() => updateTutorialCursor(), 180);
      }
      if (win && typeof win.requestAnimationFrame === 'function') {
        win.requestAnimationFrame(() => updateTutorialCursor());
      } else {
        updateTutorialCursor();
      }
    } else {
      if (tutorialCursorTimer !== null) {
        clearInterval(tutorialCursorTimer);
        tutorialCursorTimer = null;
      }
      hideTutorialCursor();
    }
  };

  let latestStarGoalRows: Array<{
    readonly star: number;
    readonly label: string;
    readonly status: string;
    readonly met: boolean;
    readonly failed: boolean;
  }> = [];

  const hideBattleHudTip = () => {
    battleHudTipEl.hidden = true;
  };

  const positionBattleHudTip = (anchorEl: HTMLElement, placement: 'below' | 'above') => {
    const vpRect = battleViewport.getBoundingClientRect();
    const aRect = anchorEl.getBoundingClientRect();
    if (vpRect.width === 0 || aRect.width === 0) return;
    const tipRect = battleHudTipEl.getBoundingClientRect();
    const tipW = tipRect.width || 300;
    const tipH = tipRect.height || 100;
    const rawLeft = aRect.left + aRect.width / 2 - vpRect.left - tipW / 2;
    const leftPx = Math.max(10, Math.min(vpRect.width - tipW - 10, rawLeft));
    const topPx =
      placement === 'above'
        ? Math.max(10, aRect.top - vpRect.top - tipH - 10)
        : Math.min(vpRect.height - tipH - 10, aRect.bottom - vpRect.top + 10);
    battleHudTipEl.style.left = `${Math.round(leftPx)}px`;
    battleHudTipEl.style.top = `${Math.round(topPx)}px`;
  };

  const showBattleBuffTip = (anchorEl: HTMLElement, placement: 'below' | 'above') => {
    const title = anchorEl.getAttribute('data-hud-tip-title');
    const desc = anchorEl.getAttribute('data-hud-tip-desc');
    if (!title || !desc) return;
    const tag = anchorEl.getAttribute('data-hud-tip-tag') ?? '';
    bhtTitleEl.textContent = title;
    bhtTagEl.textContent = tag;
    bhtTagEl.hidden = !tag;
    bhtDescEl.textContent = desc;
    bhtDescEl.hidden = false;
    bhtGoalsListEl.hidden = true;
    bhtGoalsListEl.replaceChildren();
    battleHudTipEl.hidden = false;
    positionBattleHudTip(anchorEl, placement);
  };

  const showBattleStarGoalsTip = (anchorEl: HTMLElement) => {
    if (latestStarGoalRows.length === 0) return;
    bhtTitleEl.textContent = activeCampaign ? `${activeCampaign.stage.id} · 胜利目标` : '胜利目标';
    const litCount = latestStarGoalRows.filter((r) => r.met).length;
    bhtTagEl.textContent = `当前 ${litCount} / 3 ★`;
    bhtTagEl.hidden = false;
    bhtDescEl.hidden = true;

    const nodes = latestStarGoalRows.map((g) => {
      const row = doc.createElement('div');
      row.className =
        'bht-goal-row' + (g.met ? ' is-met' : '') + (g.failed ? ' is-failed' : '');
      const left = doc.createElement('div');
      left.className = 'bht-goal-left';
      const num = doc.createElement('span');
      num.className = 'bht-goal-num';
      num.textContent = String(g.star);
      const lbl = doc.createElement('span');
      lbl.className = 'bht-goal-label';
      lbl.textContent = g.label;
      left.append(num, lbl);

      const st = doc.createElement('span');
      st.className = 'bht-goal-status';
      st.textContent = g.status;
      row.append(left, st);
      return row;
    });
    bhtGoalsListEl.replaceChildren(...nodes);
    bhtGoalsListEl.hidden = false;
    battleHudTipEl.hidden = false;
    positionBattleHudTip(anchorEl, 'below');
  };

  const renderBossTraits = () => {
    const mc = state?.matchConfig;
    const traits = mc?.bossTraits;
    const items: Array<{ text: string; tag: string; tip: string; isEnv?: boolean }> = [];
    const envId = mc?.environmentId;
    if (envId && envId !== 'none') {
      const meta = ENVIRONMENT_META[envId];
      const envState = state?.customState?.envState as { lastSpireBlessingDesc?: string } | undefined;
      const tip =
        envId === 'spire-allies' && envState?.lastSpireBlessingDesc
          ? `${meta.desc}（本回合赐福：${envState.lastSpireBlessingDesc}）`
          : meta.desc;
      items.push({ text: meta.title, tag: '战场环境', tip, isEnv: true });
    }
    const mg = mc?.minigameId;
    const bag = state?.customState ?? {};
    if (mg === 'twin-gravity') {
      items.push({
        text: '⚡ 双势超载',
        tag: '特殊规则',
        tip: '每回合可同时宣言 2 个势力 · 生物重整入场 · 战线上限 5 槽（满槽将对侧侧翼弹射进归档区）！',
        isEnv: true,
      });
    } else if (mg === 'conveyor-blitz') {
      const ignoreHouse = Boolean(mc?.ignoreHouseRestriction);
      items.push({
        text: ignoreHouse ? '🎞 全能传送带' : '🎞 传送带补给',
        tag: '特殊规则',
        tip: ignoreHouse
          ? '无视势力限制自由出牌，每回合传送带自动输送强力援军！'
          : '每回合开始传送带自动额外输送 +2 张手牌，助你正面迎战首领！',
        isEnv: true,
      });
    } else if (mg === 'fog-of-shadows') {
      const lightning = bag.lightningActive === true;
      items.push({
        text: lightning ? '⚡ 迷雾照亮' : '🌫 暗影迷雾',
        tag: '特殊规则',
        tip: lightning
          ? '本回合闪电照亮全场，所有潜伏敌军现形！'
          : '未显形敌军隐藏在紫雾中（每 3 回合闪电照亮，或通过战斗/伤害显形相邻单位）。',
        isEnv: true,
      });
    } else if (mg === 'time-loop') {
      const loopCount = Number(bag.loopCount ?? 0);
      const loopTurn = Number(bag.loopTurn ?? 1);
      const maxTurns = Number(bag.loopMaxTurns ?? 4);
      const archived = state?.players.player.archive.length ?? 0;
      items.push({
        text: `🌀 轮回 #${loopCount + 1} (${loopTurn}/${maxTurns})`,
        tag: '时间悖论',
        tip: `每 ${maxTurns} 回合触发时空逆流重置（场面、手牌、琥珀与王冠归零），唯有我方归档区跨轮保留（当前已安全归档 ${archived} 张王牌）！`,
        isEnv: true,
      });
    } else if (mg === 'saucer-whack') {
      const beams = Array.isArray(bag.tractorBeamIndices) ? (bag.tractorBeamIndices as number[]) : [];
      const destroyed = Number(bag.saucersDestroyed ?? 0);
      const slotStr = beams.map((i) => i + 1).join(',');
      items.push({
        text: `🛸 飞碟 ${destroyed}架 · 槽[${slotStr}]`,
        tag: '特殊规则',
        tip: `绿光牵引槽位 [${slotStr}]：敌回合初将绑架该位生物，放置诱饵可反爆 +2 琥珀！`,
        isEnv: true,
      });
    } else if (mg === 'chains-auction') {
      const offer = bag.auctionOffer as DevilBargainOffer | undefined;
      items.push({
        text: offer?.resolved
          ? (offer.accepted ? '⚖ 本回合已签契约' : '⚖ 本回合已拒签')
          : '⚖ 恶魔契约拍卖',
        tag: '特殊规则',
        tip: offer
          ? `每回合选势力前由占星魔亮出恶魔契约。当前「${offer.title}」：${offer.description}`
          : '每回合选势力前由占星魔拍卖官亮出恶魔契约，抉择是否背负枷锁换取巨额红利！',
        isEnv: true,
      });
    } else if (mg === 'i-imp') {
      items.push({
        text: '😈 小鬼突袭',
        tag: '特殊规则',
        tip: '本关统领纯冥府牌组，我方所有「小鬼」生物登场时均以重整状态入场！击破敌方两名「秘库护使」可夺回 6 颗被囚琥珀，率先熔铸 2 冠获胜！',
        isEnv: true,
      });
    } else if (mg === 'last-stand' && bag.prepDone === true) {
      const wave = Number(bag.wave ?? 1);
      const maxWaves = Number(bag.maxWaves ?? 3);
      items.push({
        text: `🛡 孤城波次 ${wave}/${maxWaves}`,
        tag: '特殊规则',
        tip: '铁壁阵地已就绪：守住全部 3 波圣骑攻势并熔铸 1 枚碎片即可大捷！',
        isEnv: true,
      });
    }
    if (traits?.stunImmune) items.push({ text: '🛡️ 首领霸体', tag: '首领特质', tip: '敌方核心首领生物免疫一切击晕控制效果。' });
    if (typeof traits?.wipeDamageCap === 'number') {
      items.push({ text: `🔰 限伤 ${traits.wipeDamageCap}`, tag: '首领特质', tip: `全场清屏类摧毁牌作用于敌方核心首领生物时，改为至多造成 ${traits.wipeDamageCap} 点伤害。` });
    }
    if (typeof traits?.maxStealPerTurn === 'number') {
      items.push({ text: `🔒 限窃 ${traits.maxStealPerTurn}/回合`, tag: '首领特质', tip: `每个回合最多只能从首领池中窃取 ${traits.maxStealPerTurn} 颗琥珀。` });
    }
    if (typeof traits?.passiveAmberPerTurn === 'number' && traits.passiveAmberPerTurn > 0) {
      items.push({ text: `👑 王座 +${traits.passiveAmberPerTurn}珀`, tag: '首领特质', tip: `敌方每回合开始时自动额外获得 ${traits.passiveAmberPerTurn} 颗琥珀。` });
    }
    const aiForge = mc?.baseForgeCost?.ai;
    if (aiForge !== undefined && aiForge !== 6) {
      items.push({ text: `⚒ 敌锻冠 ${aiForge}珀`, tag: '关卡规则', tip: `本关敌方基础熔铸王冠费用为 ${aiForge} 琥珀。` });
    }
    const aiHandLim = mc?.baseHandLimit?.ai;
    if (aiHandLim !== undefined && aiHandLim > 6) {
      items.push({ text: `🃏 敌手牌 ${aiHandLim}`, tag: '首领特质', tip: `首领每回合末补牌上限提高至 ${aiHandLim} 张。` });
    }
    if (items.length === 0) {
      bossTraitsRowEl.hidden = true;
      bossTraitsRowEl.replaceChildren();
      return;
    }
    const pills = items.map(({ text, tag, tip, isEnv }) => {
      const pill = doc.createElement('span');
      pill.className = 'boss-trait-pill' + (isEnv ? ' is-env' : '');
      pill.textContent = text;
      pill.setAttribute('data-hud-tip-title', text);
      pill.setAttribute('data-hud-tip-tag', tag);
      pill.setAttribute('data-hud-tip-desc', tip);
      return pill;
    });
    bossTraitsRowEl.replaceChildren(...pills);
    bossTraitsRowEl.hidden = false;
  };

  const renderPlayerBuffs = () => {
    if (!state) {
      playerBuffsRowEl.hidden = true;
      playerBuffsRowEl.replaceChildren();
      return;
    }
    const items: Array<{ text: string; tag: string; tip: string; isRelic?: boolean; isShield?: boolean; isSpent?: boolean }> = [];
    const mc = state.matchConfig;
    const boons = mc?.playerBoons;
    if (boons?.bonusFightPower) {
      items.push({ text: `⚔ 战意 +${boons.bonusFightPower}力`, tag: '关卡赐福', tip: `本关我方生物主动发起战斗时力量临时 +${boons.bonusFightPower}。` });
    }
    if (boons?.startAmber) {
      items.push({ text: `✨ 启程 +${boons.startAmber}珀`, tag: '关卡赐福', tip: `本关开局即获赠 +${boons.startAmber} 颗初始琥珀。` });
    }
    if (boons?.extraHandSize) {
      items.push({ text: `📚 手牌 +${boons.extraHandSize}`, tag: '关卡赐福', tip: `本关每回合末补牌上限额外 +${boons.extraHandSize} 张。` });
    }
    if (boons?.knightsEnterArmored) {
      items.push({ text: `🛡 骑士 +${boons.knightsEnterArmored}甲`, tag: '关卡赐福', tip: `本关所有友方圣堂与骑士生物额外获得 +${boons.knightsEnterArmored} 护甲。` });
    }
    if (mc?.minigameId === 'conveyor-blitz') {
      items.push({ text: '🚚 传送带 +2牌', tag: '战场机制', tip: '每回合传送带自动向你的手牌输送 2 张强力援军！' });
    }
    if (mc?.dualHousePerTurn) {
      items.push({ text: '⚡ 双势超载', tag: '战场机制', tip: '本关每回合可同时激活 2 个势力出牌与行动！' });
    }
    if (mc?.ignoreHouseRestriction) {
      items.push({ text: '🌐 全势力畅打', tag: '战场机制', tip: '本关无视势力限制，手牌与场上单位皆可自由使用。' });
    }
    const relics = mc?.playerRelics ?? [];
    const awakenedSet = new Set([
      ...(mc?.awakenedRelicId ? [mc.awakenedRelicId] : []),
      ...(mc?.awakenedRelicIds ?? []),
    ]);
    for (const rid of relics) {
      try {
        const r = getRelicById(rid);
        const aw = awakenedSet.has(rid);
        const status = getRelicHudStatus(state, rid);
        const baseDesc = aw ? r.awakenedDescription : r.description;
        items.push({
          text: `${r.iconGlyph} ${r.name}${aw ? '✦' : ''}${status.badge ? ` · ${status.badge}` : ''}`,
          tag: aw ? '远古圣物 · 觉醒' : '远古圣物',
          tip: status.statusNote ? `${baseDesc}\n${status.statusNote}` : baseDesc,
          isRelic: true,
          isSpent: status.spent,
        });
      } catch {
        // ignore
      }
    }
    if (items.length === 0) {
      playerBuffsRowEl.hidden = true;
      playerBuffsRowEl.replaceChildren();
      return;
    }
    const pills = items.map(({ text, tag, tip, isRelic, isShield, isSpent }) => {
      const pill = doc.createElement('span');
      pill.className = 'player-buff-pill' + (isRelic ? ' is-relic' : '') + (isShield ? ' is-shield' : '') + (isSpent ? ' is-spent' : '');
      pill.textContent = text;
      pill.setAttribute('data-hud-tip-title', text);
      pill.setAttribute('data-hud-tip-tag', tag);
      pill.setAttribute('data-hud-tip-desc', tip);
      return pill;
    });
    playerBuffsRowEl.replaceChildren(...pills);
    playerBuffsRowEl.hidden = false;
  };

  const renderTempStatusDock = (el: HTMLElement, side: PlayerSide) => {
    if (!state) {
      el.hidden = true;
      el.replaceChildren();
      return;
    }
    const badges = getTemporaryStatuses(state, side);
    if (badges.length === 0) {
      el.hidden = true;
      el.replaceChildren();
      return;
    }
    const nodes = badges.map((b) => {
      const pill = doc.createElement('span');
      pill.className = `temp-status-pill is-${b.tone}`;
      pill.setAttribute('data-status-id', b.id);
      pill.setAttribute('data-status-side', side);
      pill.setAttribute('data-hud-tip-title', b.label);
      pill.setAttribute('data-hud-tip-tag', b.tag);
      pill.setAttribute('data-hud-tip-desc', b.desc);
      pill.textContent = b.label;
      return pill;
    });
    el.replaceChildren(...nodes);
    el.hidden = false;
  };

  const renderTemporaryStatusDocks = () => {
    renderTempStatusDock(aiTempStatusEl, 'ai');
    renderTempStatusDock(playerTempStatusEl, 'player');
  };

  let lastPointerClientX = 0;
  let lastPointerClientY = 0;
  let lastActionCardOrigin: { uid: string; x: number; y: number } | null = null;
  let currentEffectSourceEl: HTMLElement | null = null;

  const setEffectSourceElement = (el: HTMLElement | null) => {
    if (currentEffectSourceEl === el) return;
    currentEffectSourceEl?.classList.remove('is-effect-source');
    currentEffectSourceEl = el;
    currentEffectSourceEl?.classList.add('is-effect-source');
  };

  /**
   * Resolve the exact DOM card element that originated the active pending target prompt.
   * Priority:
   * 1. Creature or Artifact directly matching `pending.sourceUid`
   * 2. Creature carrying an attached Upgrade whose `uid === pending.sourceUid`
   * 3. Card still in hand matching `pending.sourceUid` (e.g. Upgrade awaiting attach target)
   * 4. Active side's board Creature/Artifact matching `pending.handlerCardNumber`
   */
  const resolvePendingSourceElement = (pending: NonNullable<BattleState['pending']>): HTMLElement | null => {
    const direct =
      battleViewport.querySelector<HTMLElement>(`[data-creature-uid="${pending.sourceUid}"]`) ??
      battleViewport.querySelector<HTMLElement>(`[data-art-uid="${pending.sourceUid}"]`) ??
      battleViewport.querySelector<HTMLElement>(`[data-hand-uid="${pending.sourceUid}"]`);
    if (direct) return direct;

    if (state) {
      // Check Upgrades attached to any creature on either battleline
      for (const side of ['player', 'ai'] as const) {
        for (const cr of state.players[side].battleline) {
          if (cr.upgrades.some((u) => u.uid === pending.sourceUid)) {
            const hostEl = battleViewport.querySelector<HTMLElement>(`[data-creature-uid="${cr.uid}"]`);
            if (hostEl) return hostEl;
          }
        }
      }

      // Fallback: match by card number on the active side's board (preferring recently acted / exhausted card)
      if (pending.handlerCardNumber) {
        const activePlayer = state.players[state.activeSide];
        const matchingCreatures = activePlayer.battleline.filter((c) => c.card.number === pending.handlerCardNumber);
        const pickedCr =
          matchingCreatures.find((c) => c.uid === lastActionCardOrigin?.uid) ??
          matchingCreatures.find((c) => c.exhausted) ??
          matchingCreatures[0];
        if (pickedCr) {
          const el = battleViewport.querySelector<HTMLElement>(`[data-creature-uid="${pickedCr.uid}"]`);
          if (el) return el;
        }
        const matchingArts = activePlayer.artifacts.filter((a) => a.card.number === pending.handlerCardNumber);
        const pickedArt =
          matchingArts.find((a) => a.uid === lastActionCardOrigin?.uid) ??
          matchingArts.find((a) => a.exhausted) ??
          matchingArts[0];
        if (pickedArt) {
          const el = battleViewport.querySelector<HTMLElement>(`[data-art-uid="${pickedArt.uid}"]`);
          if (el) return el;
        }
      }
    }
    return null;
  };

  /**
   * Sculpted Hearthstone-grade curved targeting arrow + integrated crosshair reticle:
   * - Soft 3D ground drop shadow so the arc visibly floats over the board
   * - Smoothly tapered metallic-ember core polygon ribbon (narrow at origin, swells toward tip)
   * - Segmented beveled chevron armor scales marching along the Bezier curve with flowing shimmer
   * - Two-tone faceted 3D barbed spearhead tip with central specular ridge
   * - Arcane origin medallion anchored on the source card
   * - Ornate 4-notch rotating crosshair reticle centered on target (locks incandescent gold on valid target)
   */
  const drawHearthstoneBezierArrow = (x1: number, y1: number, x2: number, y2: number, locked: boolean) => {
    const ns = 'http://www.w3.org/2000/svg';
    const hostRect = battleViewport.getBoundingClientRect();
    const vw = Math.round(hostRect.width || 1280);
    const vh = Math.round(hostRect.height || 720);

    const svg = doc.createElementNS(ns, 'svg');
    svg.setAttribute('width', String(vw));
    svg.setAttribute('height', String(vh));
    svg.setAttribute('viewBox', `0 0 ${vw} ${vh}`);
    svg.setAttribute('class', locked ? 'hs-targeting-svg is-locked' : 'hs-targeting-svg');

    const dx = x2 - x1;
    const dy = y2 - y1;
    const dist = Math.max(1, Math.hypot(dx, dy));
    // Smooth Hearthstone forward bow (no awkward overhead hook when shooting upward!)
    const mx = (x1 + x2) * 0.5;
    const my = (y1 + y2) * 0.5;
    const sideBow = Math.min(44, Math.abs(dy) * 0.22);
    const upBow = Math.min(68, Math.max(20, dist * 0.18));
    const cx = mx + (dx >= 0 ? -sideBow : sideBow);
    const cy = my - upBow;

    const evalPt = (t: number): [number, number] => {
      const mt = 1 - t;
      return [
        mt * mt * x1 + 2 * mt * t * cx + t * t * x2,
        mt * mt * y1 + 2 * mt * t * cy + t * t * y2,
      ];
    };
    const evalTan = (t: number): [number, number] => {
      const mt = 1 - t;
      const tx = 2 * mt * (cx - x1) + 2 * t * (x2 - cx);
      const ty = 2 * mt * (cy - y1) + 2 * t * (y2 - cy);
      const len = Math.max(0.001, Math.hypot(tx, ty));
      return [tx / len, ty / len];
    };

    // Gradients inside <defs>
    const defs = doc.createElementNS(ns, 'defs');
    const makeGrad = (id: string, gx1: number, gy1: number, gx2: number, gy2: number, stops: readonly [string, string, string?][]) => {
      const g = doc.createElementNS(ns, 'linearGradient');
      g.setAttribute('id', id);
      g.setAttribute('gradientUnits', 'userSpaceOnUse');
      g.setAttribute('x1', gx1.toFixed(1));
      g.setAttribute('y1', gy1.toFixed(1));
      g.setAttribute('x2', gx2.toFixed(1));
      g.setAttribute('y2', gy2.toFixed(1));
      for (const [offset, color, op] of stops) {
        const s = doc.createElementNS(ns, 'stop');
        s.setAttribute('offset', offset);
        s.setAttribute('stop-color', color);
        if (op !== undefined) s.setAttribute('stop-opacity', op);
        g.appendChild(s);
      }
      defs.appendChild(g);
    };

    makeGrad(
      'hs-ribbon-grad',
      x1, y1, x2, y2,
      locked
        ? [['0%', '#a85a08', '0.88'], ['45%', '#f5b82e', '0.96'], ['100%', '#fff4b0', '1']]
        : [['0%', '#6b0f08', '0.86'], ['48%', '#d92f18', '0.95'], ['100%', '#ff942e', '1']],
    );
    makeGrad(
      'hs-halo-grad',
      x1, y1, x2, y2,
      locked
        ? [['0%', '#ffb82e', '0.18'], ['60%', '#ffe26a', '0.38'], ['100%', '#fff7c2', '0.52']]
        : [['0%', '#c41d0e', '0.16'], ['60%', '#ff4a24', '0.34'], ['100%', '#ffa038', '0.46']],
    );
    makeGrad(
      'hs-chev-grad',
      x1, y1, x2, y2,
      locked
        ? [['0%', '#ffcf54'], ['100%', '#fffbe0']]
        : [['0%', '#ff8c38'], ['100%', '#ffe694']],
    );

    const headLen = 34;
    const headWing = 24;
    const headNotch = 11;
    const endTan = evalTan(1);
    const endAng = Math.atan2(endTan[1], endTan[0]);

    // Stop the shaft slightly inside the arrowhead notch so there's zero seam gap
    const neckBackDist = Math.min(dist * 0.42, headLen - headNotch + 6);
    const approxArcLen = dist * 1.15;
    const tEnd = Math.max(0.18, Math.min(0.95, 1 - neckBackDist / Math.max(40, approxArcLen)));
    const tStart = Math.min(0.12, 10 / Math.max(40, approxArcLen));

    // Build tapered ribbon left/right edges + shadow offset
    const steps = 26;
    const leftPts: string[] = [];
    const rightPts: string[] = [];
    const shadowLeftPts: string[] = [];
    const shadowRightPts: string[] = [];
    const spinePts: [number, number, number][] = []; // [x, y, cumulativeArc]
    let cumArc = 0;
    let prevPt = evalPt(tStart);

    for (let i = 0; i <= steps; i++) {
      const frac = i / steps;
      const t = tStart + (tEnd - tStart) * frac;
      const [px, py] = evalPt(t);
      if (i > 0) cumArc += Math.hypot(px - prevPt[0], py - prevPt[1]);
      prevPt = [px, py];
      spinePts.push([px, py, cumArc]);

      const [tx, ty] = evalTan(t);
      const nx = -ty;
      const ny = tx;
      // Smooth metallic taper: 3.2px at source -> 9.2px near spearhead neck
      const halfW = 3.2 + Math.pow(frac, 0.85) * 6.0;
      leftPts.push(`${(px + nx * halfW).toFixed(1)},${(py + ny * halfW).toFixed(1)}`);
      rightPts.push(`${(px - nx * halfW).toFixed(1)},${(py - ny * halfW).toFixed(1)}`);
      shadowLeftPts.push(`${(px + nx * (halfW + 1.5) + 3).toFixed(1)},${(py + ny * (halfW + 1.5) + 8).toFixed(1)}`);
      shadowRightPts.push(`${(px - nx * (halfW + 1.5) + 3).toFixed(1)},${(py - ny * (halfW + 1.5) + 8).toFixed(1)}`);
    }

    const totalShaftArc = Math.max(1, cumArc);

    // 1. Grounded 3D floating drop shadow under shaft + arrowhead
    const shadowRibbon = doc.createElementNS(ns, 'polygon');
    shadowRibbon.setAttribute('points', [...shadowLeftPts, ...shadowRightPts.reverse()].join(' '));
    shadowRibbon.setAttribute('fill', 'rgba(10, 2, 2, 0.44)');

    // 2. Soft luminous outer aura path
    const haloPath = doc.createElementNS(ns, 'path');
    haloPath.setAttribute('d', `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}`);
    haloPath.setAttribute('fill', 'none');
    haloPath.setAttribute('stroke', 'url(#hs-halo-grad)');
    haloPath.setAttribute('stroke-width', locked ? '24' : '19');
    haloPath.setAttribute('stroke-linecap', 'round');

    // 3. Tapered forged core ribbon with dark bronze outline
    const ribbon = doc.createElementNS(ns, 'polygon');
    ribbon.setAttribute('points', [...leftPts, ...rightPts.reverse()].join(' '));
    ribbon.setAttribute('fill', 'url(#hs-ribbon-grad)');
    ribbon.setAttribute('stroke', '#2e0803');
    ribbon.setAttribute('stroke-width', '2');
    ribbon.setAttribute('stroke-linejoin', 'round');

    // 4. Inner flowing energy specular stream along spine
    const [neckX, neckY] = evalPt(tEnd);
    const streamPath = doc.createElementNS(ns, 'path');
    streamPath.setAttribute('d', `M ${x1.toFixed(1)} ${y1.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${neckX.toFixed(1)} ${neckY.toFixed(1)}`);
    streamPath.setAttribute('fill', 'none');
    streamPath.setAttribute('stroke', locked ? '#fffbe2' : '#ffe39a');
    streamPath.setAttribute('stroke-width', '2.6');
    streamPath.setAttribute('stroke-opacity', locked ? '0.88' : '0.68');
    streamPath.setAttribute('stroke-dasharray', '10 14');
    streamPath.setAttribute('stroke-linecap', 'round');
    streamPath.setAttribute('class', 'hs-arrow-stream');

    // 5. Sculpted Hearthstone beveled chevrons along arc length
    const chevronGroup = doc.createElementNS(ns, 'g');
    const chevronSpacing = 25;
    const chevronCount = Math.max(0, Math.floor((totalShaftArc - 20) / chevronSpacing));
    for (let c = 1; c <= chevronCount; c++) {
      const targetArc = c * chevronSpacing;
      // Find spine segment matching targetArc
      let segIdx = 0;
      while (segIdx < spinePts.length - 2 && spinePts[segIdx + 1][2] < targetArc) segIdx++;
      const pA = spinePts[segIdx];
      const pB = spinePts[segIdx + 1];
      const span = Math.max(0.001, pB[2] - pA[2]);
      const localFrac = Math.max(0, Math.min(1, (targetArc - pA[2]) / span));
      const tApprox = tStart + (tEnd - tStart) * ((segIdx + localFrac) / steps);
      const [px, py] = evalPt(tApprox);
      const [tx, ty] = evalTan(tApprox);
      const angDeg = (Math.atan2(ty, tx) * 180) / Math.PI;
      const progress = targetArc / totalShaftArc;
      const sc = 0.66 + progress * 0.46;

      const chev = doc.createElementNS(ns, 'path');
      // Sculpted V-scale armor chevron pointing along +X
      chev.setAttribute('d', 'M 9 0 L -5 -8.5 L -1.2 0 L -5 8.5 Z');
      chev.setAttribute('transform', `translate(${px.toFixed(1)} ${py.toFixed(1)}) rotate(${angDeg.toFixed(1)}) scale(${sc.toFixed(2)})`);
      chev.setAttribute('fill', 'url(#hs-chev-grad)');
      chev.setAttribute('stroke', '#3b0b04');
      chev.setAttribute('stroke-width', '1.4');
      chev.setAttribute('stroke-linejoin', 'round');
      chev.setAttribute('class', 'hs-arrow-chevron');
      chev.style.animationDelay = `${((c % 6) * 0.09).toFixed(2)}s`;
      chevronGroup.appendChild(chev);
    }

    // 6. Arcane Origin Medallion anchored on the source card
    const originGroup = doc.createElementNS(ns, 'g');
    originGroup.setAttribute('transform', `translate(${x1.toFixed(1)} ${y1.toFixed(1)})`);
    const origHalo = doc.createElementNS(ns, 'circle');
    origHalo.setAttribute('r', '14');
    origHalo.setAttribute('fill', locked ? 'rgba(255, 224, 96, 0.28)' : 'rgba(255, 110, 48, 0.26)');
    const origRing = doc.createElementNS(ns, 'circle');
    origRing.setAttribute('r', '8.5');
    origRing.setAttribute('fill', locked ? '#7c4308' : '#5c1108');
    origRing.setAttribute('stroke', locked ? '#fff0a0' : '#ffbf5e');
    origRing.setAttribute('stroke-width', '2.2');
    const origGem = doc.createElementNS(ns, 'polygon');
    origGem.setAttribute('points', '0,-4.5 4.5,0 0,4.5 -4.5,0');
    origGem.setAttribute('fill', '#fff9d6');
    originGroup.append(origHalo, origRing, origGem);

    // 7. Integrated Ornate Target Crosshair Reticle at (x2, y2)
    const reticleGroup = doc.createElementNS(ns, 'g');
    reticleGroup.setAttribute('transform', `translate(${x2.toFixed(1)} ${y2.toFixed(1)})`);
    const rOuter = locked ? 31 : 25;
    const rInner = locked ? 19 : 15;
    const retColor = locked ? '#ffe67a' : '#ff5a3a';
    const retAccent = locked ? '#fffbe2' : '#ffb864';

    const retGlow = doc.createElementNS(ns, 'circle');
    retGlow.setAttribute('r', String(rOuter + 4));
    retGlow.setAttribute('fill', locked ? 'rgba(255, 226, 102, 0.16)' : 'rgba(255, 76, 46, 0.13)');
    retGlow.setAttribute('stroke', retColor);
    retGlow.setAttribute('stroke-width', locked ? '3' : '2.2');
    retGlow.setAttribute('stroke-opacity', locked ? '0.95' : '0.78');

    const retSpin = doc.createElementNS(ns, 'g');
    retSpin.setAttribute('class', locked ? 'hs-reticle-spin is-locked' : 'hs-reticle-spin');
    const retDashed = doc.createElementNS(ns, 'circle');
    retDashed.setAttribute('r', String(rInner));
    retDashed.setAttribute('fill', 'none');
    retDashed.setAttribute('stroke', retAccent);
    retDashed.setAttribute('stroke-width', '1.8');
    retDashed.setAttribute('stroke-dasharray', '6 6');
    retSpin.appendChild(retDashed);

    // 4 sculpted cardinal sight notches pointing inward
    for (const rot of [0, 90, 180, 270]) {
      const notch = doc.createElementNS(ns, 'polygon');
      const tipR = rOuter - 9;
      const baseR = rOuter + 5;
      notch.setAttribute('points', `0,${-tipR} -4,${-baseR} 4,${-baseR}`);
      notch.setAttribute('transform', `rotate(${rot})`);
      notch.setAttribute('fill', retAccent);
      notch.setAttribute('stroke', '#330804');
      notch.setAttribute('stroke-width', '1.3');
      retSpin.appendChild(notch);
    }

    reticleGroup.append(retGlow, retSpin);
    if (locked) {
      const bullseye = doc.createElementNS(ns, 'circle');
      bullseye.setAttribute('r', '5.5');
      bullseye.setAttribute('fill', '#fffbe6');
      bullseye.setAttribute('stroke', '#8c3d06');
      bullseye.setAttribute('stroke-width', '1.8');
      reticleGroup.appendChild(bullseye);
    }

    // 8. Two-Facet 3D Metallic Barbed Arrowhead at (x2, y2)
    // Pull arrowhead tip back slightly when reticle is shown so tip kisses the center cleanly
    const headDeg = (endAng * 180) / Math.PI;
    const headShadow = doc.createElementNS(ns, 'path');
    headShadow.setAttribute(
      'd',
      `M 2 0 L ${-headLen} ${-headWing * 0.56} L ${-(headLen - headNotch)} 0 L ${-headLen} ${headWing * 0.56} Z`,
    );
    headShadow.setAttribute('transform', `translate(${(x2 + 3).toFixed(1)} ${(y2 + 8).toFixed(1)}) rotate(${headDeg.toFixed(1)})`);
    headShadow.setAttribute('fill', 'rgba(10, 2, 2, 0.48)');

    const headGroup = doc.createElementNS(ns, 'g');
    headGroup.setAttribute('transform', `translate(${x2.toFixed(1)} ${y2.toFixed(1)}) rotate(${headDeg.toFixed(1)})`);

    // Top lit metallic facet
    const topFacet = doc.createElementNS(ns, 'polygon');
    topFacet.setAttribute('points', `2,0 ${-headLen},${(-headWing * 0.56).toFixed(1)} ${-(headLen - headNotch)},0`);
    topFacet.setAttribute('fill', locked ? '#fff6c2' : '#ffba52');
    // Bottom shaded metallic facet
    const botFacet = doc.createElementNS(ns, 'polygon');
    botFacet.setAttribute('points', `2,0 ${-(headLen - headNotch)},0 ${-headLen},${(headWing * 0.56).toFixed(1)}`);
    botFacet.setAttribute('fill', locked ? '#e89b1e' : '#d62b16');
    // Outer forged bronze-dark outline
    const headOutline = doc.createElementNS(ns, 'path');
    headOutline.setAttribute(
      'd',
      `M 2 0 L ${-headLen} ${(-headWing * 0.56).toFixed(1)} L ${-(headLen - headNotch)} 0 L ${-headLen} ${(headWing * 0.56).toFixed(1)} Z`,
    );
    headOutline.setAttribute('fill', 'none');
    headOutline.setAttribute('stroke', '#2d0703');
    headOutline.setAttribute('stroke-width', '2.2');
    headOutline.setAttribute('stroke-linejoin', 'round');
    // Bright central ridge line
    const headRidge = doc.createElementNS(ns, 'line');
    headRidge.setAttribute('x1', '0');
    headRidge.setAttribute('y1', '0');
    headRidge.setAttribute('x2', String(-(headLen - headNotch - 1)));
    headRidge.setAttribute('y2', '0');
    headRidge.setAttribute('stroke', '#fffce6');
    headRidge.setAttribute('stroke-width', '1.8');
    headRidge.setAttribute('stroke-linecap', 'round');

    headGroup.append(topFacet, botFacet, headOutline, headRidge);

    svg.append(defs, shadowRibbon, headShadow, haloPath, reticleGroup, ribbon, streamPath, chevronGroup, originGroup, headGroup);
    targetingSvgLayerEl.replaceChildren(svg);
    targetingSvgLayerEl.hidden = false;
  };

  const isPendingTargetMode = (): boolean => {
    if (!state || state.activeSide !== 'player' || state.phase === 'game-over' || !state.pending) return false;
    const k = state.pending.kind;
    return k === 'creature-target' || k === 'fight-target' || k === 'artifact-target' || k === 'permanent-target' || k === 'hand-archive';
  };

  const updatePendingTargetArrow = (clientX?: number, clientY?: number) => {
    if (attackDrag?.active) {
      targetingSvgLayerEl.hidden = true;
      return;
    }
    if (!isPendingTargetMode() || !tutorialModalEl.hidden || !vaultModalEl.hidden || !exitConfirmModal.hidden) {
      setEffectSourceElement(null);
      targetingSvgLayerEl.hidden = true;
      attackReticleEl.hidden = true;
      return;
    }
    const pending = state!.pending!;
    const hostRect = battleViewport.getBoundingClientRect();
    if (hostRect.width === 0 || hostRect.height === 0) return;

    // Origin: exact board card (creature/artifact/upgrade-host) -> hand card -> cast origin -> bottom-center fallback
    let ox = hostRect.width * 0.5;
    let oy = hostRect.height - 96;
    const srcEl = resolvePendingSourceElement(pending);
    setEffectSourceElement(srcEl);
    if (srcEl) {
      const r = srcEl.getBoundingClientRect();
      if (r.width > 0) {
        ox = r.left + r.width / 2 - hostRect.left;
        oy = r.top + r.height / 2 - hostRect.top;
      }
    } else if (lastActionCardOrigin && lastActionCardOrigin.uid === pending.sourceUid) {
      ox = Math.max(40, Math.min(hostRect.width - 40, lastActionCardOrigin.x - hostRect.left));
      oy = Math.max(40, Math.min(hostRect.height - 32, lastActionCardOrigin.y - hostRect.top));
    }

    // Target end: pointer position (or first valid target center before mouse moves!)
    let tx = (clientX ?? lastPointerClientX) - hostRect.left;
    let ty = (clientY ?? lastPointerClientY) - hostRect.top;
    if ((clientX === undefined && lastPointerClientX === 0) || tx < 0 || ty < 0 || tx > hostRect.width || ty > hostRect.height) {
      const firstValid =
        battleViewport.querySelector<HTMLElement>('.b-creature.targetable') ??
        battleViewport.querySelector<HTMLElement>('.b-artifact.targetable') ??
        battleViewport.querySelector<HTMLElement>('.b-hand-card.archive-pick');
      if (firstValid) {
        const r = firstValid.getBoundingClientRect();
        tx = r.left + r.width / 2 - hostRect.left;
        ty = r.top + r.height / 2 - hostRect.top;
      } else {
        tx = hostRect.width * 0.5;
        ty = hostRect.height * 0.35;
      }
    }

    // Check if pointer hovers a valid target -> snap & lock gold!
    let locked = false;
    const hoverTarget = doc.elementFromPoint(clientX ?? lastPointerClientX, clientY ?? lastPointerClientY);
    const validHoverEl = hoverTarget?.closest<HTMLElement>('.b-creature.targetable, .b-artifact.targetable, .b-hand-card.archive-pick');
    if (validHoverEl) {
      const r = validHoverEl.getBoundingClientRect();
      tx = r.left + r.width / 2 - hostRect.left;
      ty = r.top + r.height / 2 - hostRect.top;
      locked = true;
    }

    // Reticle is now integrated directly inside the sculpted SVG (hide old flat DOM circle)
    attackReticleEl.hidden = true;
    drawHearthstoneBezierArrow(ox, oy, tx, ty, locked);
  };

  const renderTargetingOverlay = () => {
    const activeTarget = isPendingTargetMode() || Boolean(attackDrag?.active);
    battleViewport.classList.toggle('is-targeting', activeTarget);

    if (isPendingTargetMode() && state?.pending) {
      const pending = state.pending;
      targetingBannerTitleEl.textContent = `🎯 正在发动「${pending.sourceName}」`;
      targetingBannerTextEl.textContent = renderPerspectiveText(pending.prompt, 'player');
      const canCancel = Boolean(pending.optional);
      targetingCancelBtnEl.hidden = !canCancel;
      if (canCancel) {
        targetingCancelBtnEl.textContent = pending.skipLabel ?? (pending.kind === 'fight-target' ? '取消战斗' : '跳过');
      }
      targetingBannerEl.hidden = false;
      updatePendingTargetArrow();
      // Re-anchor once after flex layout settles (important when a freshly summoned creature triggers onPlay targeting)
      requestAnimationFrame(() => {
        if (isPendingTargetMode()) updatePendingTargetArrow();
      });
    } else {
      targetingBannerEl.hidden = true;
      if (!attackDrag?.active) {
        setEffectSourceElement(null);
        targetingSvgLayerEl.hidden = true;
        attackReticleEl.hidden = true;
      }
    }
  };

  const clearTutorialHudPulse = () => {
    playerAmberBox.classList.remove('tutorial-hud-pulse');
    playerCrownBox?.classList.remove('tutorial-hud-pulse');
    playerForgeCostEl.parentElement?.classList.remove('tutorial-hud-pulse');
    endTurnBtn.classList.remove('tutorial-hud-pulse');
    playerHandEl.classList.remove('tutorial-hud-pulse');
    playerBattlelineEl.classList.remove('tutorial-hud-pulse');
  };

  const applyTutorialHudPulse = (focus?: string) => {
    clearTutorialHudPulse();
    if (focus === 'player-amber') playerAmberBox.classList.add('tutorial-hud-pulse');
    else if (focus === 'player-crown') playerCrownBox?.classList.add('tutorial-hud-pulse');
    else if (focus === 'player-forge-cost') playerForgeCostEl.parentElement?.classList.add('tutorial-hud-pulse');
    else if (focus === 'end-turn') endTurnBtn.classList.add('tutorial-hud-pulse');
    else if (focus === 'player-hand') playerHandEl.classList.add('tutorial-hud-pulse');
    else if (focus === 'battleline') playerBattlelineEl.classList.add('tutorial-hud-pulse');
  };

  const renderTutorialCoach = () => {
    if (!state) {
      tutorialBannerEl.hidden = true;
      setModalOpen(tutorialModalEl, false);
      activeTutorialModalKey = null;
      activeTutorialModalIsManual = false;
      clearTutorialHudPulse();
      endTurnBtn.classList.remove('tutorial-spotlight', 'tutorial-locked');
      syncTutorialCursorPolling(false);
      return;
    }
    const step = getActiveTutorialStep(state);
    if (
      !step ||
      state.activeSide !== 'player' ||
      state.phase === 'game-over' ||
      (step.phase && step.phase !== state.phase)
    ) {
      tutorialBannerEl.hidden = true;
      setModalOpen(tutorialModalEl, false);
      activeTutorialModalKey = null;
      activeTutorialModalIsManual = false;
      clearTutorialHudPulse();
      endTurnBtn.classList.remove('tutorial-spotlight', 'tutorial-locked');
      syncTutorialCursorPolling(false);
      return;
    }

    const tutId = state.matchConfig?.tutorialId ?? '';
    const steps = getTutorialSteps(tutId);
    const stepIdx = Number(state.customState?.tutorialStepIndex ?? 0);
    const speakerName = step.speakerName ?? '锻炉向导';
    const bustSrc = resolveAsset(resolveCharacterBustPath(step.speakerBust, undefined, 'logos', step.speakerName));

    // Check if an active `state.pending` choice has a dedicated sub-step explanation guide!
    const pending = state.pending;
    const matchedPendingGuide = pending
      ? step.pendingGuides?.find((g) => g.pendingKind === pending.kind)
      : undefined;

    const modalKey = matchedPendingGuide && pending
      ? `${step.id}:pending:${pending.kind}:${pending.effectKey}:${pending.remainingCount ?? 1}:${pending.pickedUids?.length ?? 0}`
      : step.id;
    const isManualStep = step.completeOn === 'manual' && !matchedPendingGuide;
    const shouldShowCenterModal = isManualStep || !acknowledgedTutorialModalKeys.has(modalKey);

    activeTutorialModalKey = modalKey;
    activeTutorialModalIsManual = isManualStep;

    const activeTitle = matchedPendingGuide ? matchedPendingGuide.title : step.bannerTitle;
    const activeWhy = matchedPendingGuide ? matchedPendingGuide.whyText : (step.whyText ?? step.bannerText);
    const activeHow = matchedPendingGuide
      ? matchedPendingGuide.howText
      : step.howText ?? (isManualStep ? '' : step.bannerText);

    // Always keep the compact reminder strip updated (visible once center modal is dismissed)
    tutorialBustImgEl.src = bustSrc;
    tutorialBustImgEl.alt = speakerName;
    tutorialSpeakerNameEl.textContent = speakerName;
    const emotionGlyph = step.emotion ? COMIC_EMOTION_BADGE[step.emotion] : '';
    if (emotionGlyph) {
      tutorialEmotionEl.textContent = emotionGlyph;
      tutorialEmotionEl.setAttribute('data-emotion', step.emotion ?? 'normal');
      tutorialEmotionEl.hidden = false;
    } else {
      tutorialEmotionEl.hidden = true;
    }
    tutorialStepPillEl.textContent = `引导 ${Math.min(stepIdx + 1, steps.length)} / ${Math.max(1, steps.length)}`;
    tutorialTitleEl.textContent = activeTitle;
    tutorialTextEl.textContent = activeHow || activeWhy;

    if (shouldShowCenterModal) {
      tutorialModalBustEl.src = bustSrc;
      tutorialModalBustEl.alt = speakerName;
      tutorialModalSpeakerEl.textContent = speakerName;
      tutorialModalStepEl.textContent = `引导 ${Math.min(stepIdx + 1, steps.length)} / ${Math.max(1, steps.length)}`;
      tutorialModalTagEl.textContent = matchedPendingGuide
        ? '⚡ 效果触发 · 子步骤引导'
        : isManualStep
        ? '📖 核心规则讲解'
        : '🎯 操作引导';
      tutorialModalTitleEl.textContent = activeTitle;
      tutorialModalWhyEl.textContent = activeWhy;

      if (activeHow) {
        tutorialModalHowBoxEl.hidden = false;
        tutorialModalHowEl.textContent = activeHow;
      } else {
        tutorialModalHowBoxEl.hidden = true;
      }

      const previewNum = !matchedPendingGuide ? (step.cardPreviewNumber ?? step.highlightCardNumber) : step.cardPreviewNumber;
      const previewCard = previewNum ? CARD_BY_NUM.get(previewNum) : undefined;
      if (previewCard) {
        showCardFace(tutorialModalCardImgEl, previewCard.number);
        tutorialModalCardImgEl.alt = previewCard.name;
        const pills: HTMLElement[] = [];
        const addPill = (txt: string) => {
          const p = doc.createElement('span');
          p.className = 'tut-modal-card-pill';
          p.textContent = txt;
          pills.push(p);
        };
        addPill(`${previewCard.type}牌`);
        if (previewCard.power !== null) addPill(`力量 ${previewCard.power}`);
        if (previewCard.armor !== null && previewCard.armor > 0) addPill(`护甲 ${previewCard.armor}`);
        if (previewCard.amber > 0) addPill(`打出 +${previewCard.amber} 琥珀`);
        tutorialModalCardPillsEl.replaceChildren(...pills);
        tutorialModalCardBoxEl.hidden = false;
      } else {
        tutorialModalCardBoxEl.hidden = true;
      }

      tutorialModalCtaEl.textContent =
        matchedPendingGuide?.ctaLabel ??
        step.ctaLabel ??
        (isManualStep ? '我知道了，下一步 ▸' : '明白了，去操作 ▸');
      // Hide skip button on strictLock onboarding steps if desired? Keep available for returning players, softer label
      tutorialModalSkipBtnEl.hidden = Boolean(step.strictLock && (tutId === 'tut-1-1' || tutId === 'tut-1-2'));

      tutorialBannerEl.hidden = true;
      setModalOpen(tutorialModalEl, true);
      applyTutorialHudPulse(step.focusHudPart);
      syncTutorialCursorPolling(false);
    } else {
      setModalOpen(tutorialModalEl, false);
      tutorialBannerEl.hidden = false;
      applyTutorialHudPulse(step.focusHudPart);
      syncTutorialCursorPolling(true);
    }

    const spotlightEnd = !shouldShowCenterModal && step.highlightAction === 'end-turn' && !endTurnBtn.disabled;
    const lockEndTurn = Boolean(step.strictLock && !isTutorialActionAllowed(state, { kind: 'end-turn' }).allowed);
    endTurnBtn.classList.toggle('tutorial-spotlight', spotlightEnd);
    endTurnBtn.classList.toggle('tutorial-locked', lockEndTurn);
  };

  const renderBossCutsceneIfNew = () => {
    if (!state || !activeCampaign) return;
    if (isPreGameSpotlightActive()) {
      bossPhaseBannerEl.hidden = true;
      return;
    }
    const payload = state.customState?.lastBossCutscene as BossCutscenePayload | undefined;
    if (!payload) return;
    const key = `${payload.bossId}:${payload.phase}:${payload.turn}`;
    if (key === activeCampaign.lastShownBossKey) return;
    activeCampaign.lastShownBossKey = key;

    bossPhasePortraitEl.src = resolveAsset(
      resolveCharacterBustPath(
        payload.bustId ?? activeCampaign.stage.enemyBustId,
        payload.speakerCard ?? activeCampaign.stage.enemyPortraitCard,
        undefined,
        payload.speaker,
      ),
    );
    bossPhasePortraitEl.alt = payload.speaker;
    bossPhaseTagEl.textContent = `首领阶段 ${payload.phase}`;
    bossPhaseTitleEl.textContent = payload.title;
    bossPhaseQuoteEl.textContent = `${payload.speaker}：「${payload.quote}」`;
    bossPhaseBannerEl.hidden = false;

    if (bossBannerTimer !== null) clearTimeout(bossBannerTimer);
    bossBannerTimer = setTimeout(() => {
      bossPhaseBannerEl.hidden = true;
      bossBannerTimer = null;
    }, 4600);
  };

  const renderVaultAltarModal = () => {
    if (
      !state ||
      state.matchConfig?.minigameId !== 'vault-cracker' ||
      state.activeSide !== 'player' ||
      state.phase !== 'main' ||
      state.winner !== null
    ) {
      setModalOpen(vaultModalEl, false);
      return;
    }

    const bag = state.customState ?? {};
    const crates = Array.isArray(bag.crates) ? (bag.crates as VaultCrateSlot[]) : [];
    const wave = Number(bag.vaultWave ?? 1);
    const limit = Number(bag.vaultTurnLimit ?? 6);
    const picksPerTurn = Number(bag.vaultPicksPerTurn ?? 3);
    const picksUsed = Number(bag.vaultPicksThisTurn ?? 0);
    const dismissed = bag.vaultModalDismissed === true;

    if (crates.length === 0 || (dismissed && picksUsed >= picksPerTurn)) {
      setModalOpen(vaultModalEl, false);
      return;
    }

    vaultAltarRoundEl.textContent = `第 ${Math.min(wave, limit)} / ${limit} 轮翡翠藏库 · 敲罐替代抽牌`;
    vaultAltarCountEl.textContent = `${picksUsed} / ${picksPerTurn}`;
    const picksLeft = Math.max(0, picksPerTurn - picksUsed);

    const jarNodes = crates.map((crate) => {
      const slotKey = `${wave}:${crate.index}`;
      const isJustCracked = crate.opened && slotKey === lastCrackedJarKey;
      const isAmbush = crate.kind === 'black';
      const lockedOut = !crate.opened && picksLeft <= 0;

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className =
        'vault-jar-slot' +
        (crate.appearance === 'gold' ? ' is-gold-jar' : '') +
        (crate.opened ? ' is-opened' : '') +
        (crate.opened && isAmbush ? ' is-ambush' : '') +
        (isJustCracked ? ' is-just-cracked' : '') +
        (lockedOut ? ' is-locked-out' : '');
      btn.disabled = crate.opened || lockedOut;
      btn.setAttribute('data-crate-idx', String(crate.index));
      btn.setAttribute(
        'aria-label',
        crate.opened
          ? crate.rewardLabel
          : crate.appearance === 'gold'
          ? '敲碎闪耀金光的黄金古坛'
          : '敲碎神秘的古代翡翠陶罐',
      );

      const artWrap = doc.createElement('div');
      artWrap.className = 'vault-jar-art-wrap';
      const img = doc.createElement('img');
      img.className = 'vault-jar-img';
      img.draggable = false;
      img.alt = '';
      if (!crate.opened) {
        img.src = resolveAsset(
          crate.appearance === 'gold'
            ? 'images/story/jar-gold.webp'
            : 'images/story/jar-mystery.webp',
        );
      } else {
        img.src = resolveAsset(
          isAmbush
            ? 'images/story/jar-shattered-ambush.webp'
            : 'images/story/jar-shattered-treasure.webp',
        );
      }
      artWrap.append(img);
      if (isJustCracked) {
        const ring = doc.createElement('span');
        ring.className = 'vault-jar-burst-ring';
        ring.setAttribute('aria-hidden', 'true');
        artWrap.append(ring);
      }
      btn.append(artWrap);

      if (crate.opened) {
        const lootRow = doc.createElement('div');
        lootRow.className = 'vault-jar-loot-row';
        if (crate.cardNumber) {
          const thumb = doc.createElement('img');
          thumb.className = 'vault-loot-card-thumb';
          showCardFace(thumb, crate.cardNumber);
          thumb.alt = CARD_BY_NUM.get(crate.cardNumber)?.name ?? '';
          lootRow.append(thumb);
        }
        const meta = doc.createElement('div');
        meta.className = 'vault-loot-meta';
        const title = doc.createElement('strong');
        title.className = 'vault-loot-title';
        const sub = doc.createElement('span');
        sub.className = 'vault-loot-sub';
        const cardName = crate.cardNumber ? (CARD_BY_NUM.get(crate.cardNumber)?.name ?? '') : '';
        if (crate.kind === 'gold') {
          title.textContent = `黄金秘藏「${cardName}」`;
          sub.textContent = '+2 琥珀 · 收入手牌';
        } else if (crate.kind === 'blessing') {
          title.textContent = '灵珀祝福';
          sub.textContent = '+2 琥珀 · 全员疗伤/赠牌';
        } else if (crate.kind === 'black') {
          title.textContent = `伏兵「${cardName}」`;
          sub.textContent = '跳入敌阵 · 掉 +1 琥珀';
        } else {
          title.textContent = `秘宝「${cardName}」`;
          sub.textContent = `+${crate.rewardAmber ?? 1} 琥珀 · 收入手牌`;
        }
        meta.append(title, sub);
        lootRow.append(meta);
        btn.append(lootRow);
      } else {
        const hint = doc.createElement('span');
        hint.className = 'vault-jar-hover-hint';
        hint.textContent = lockedOut
          ? '本轮已选满'
          : crate.appearance === 'gold'
          ? '✦ 金光古坛 · 点击敲碎'
          : '点击敲碎古罐';
        btn.append(hint);
      }

      return btn;
    });

    vaultAltarGridEl.replaceChildren(...jarNodes);
    vaultAltarLogEl.textContent =
      lastCrackedJarMsg ||
      (picksLeft > 0
        ? `请点击敲碎任意 ${picksLeft} 个完整陶罐（本关敲出的牌全势力通用）！`
        : '本轮 3 个陶罐已敲毕！收起石台进入战场出牌吧！');
    vaultAltarDoneBtnEl.disabled = picksLeft > 0;
    vaultAltarDoneBtnEl.textContent =
      picksLeft > 0 ? `还需再敲 ${picksLeft} 个陶罐` : '收起石台，开始本回合出牌 ▸';

    setModalOpen(vaultModalEl, true);
  };

  const positionBowlingTourPopover = () => {
    if (!activeCampaign || activeCampaign.bowlingTourStep === null || bowlingTourPopoverEl.hidden) return;
    const kind = BOWLING_TOUR_ORDER[activeCampaign.bowlingTourStep];
    if (!kind) return;
    const btn = bowlingDockEl.querySelector<HTMLElement>(`[data-bowling-throw="${kind}"]`);
    if (!btn) return;
    const fieldRect = battlefieldEl.getBoundingClientRect();
    const btnRect = btn.getBoundingClientRect();
    if (fieldRect.width === 0 || btnRect.width === 0) return;
    const popWidth = 280;
    const rawLeft = btnRect.left + btnRect.width / 2 - fieldRect.left;
    const clampedLeft = Math.max(popWidth / 2 + 12, Math.min(fieldRect.width - popWidth / 2 - 12, rawLeft));
    const topPx = Math.max(120, btnRect.top - fieldRect.top - 14);
    bowlingTourPopoverEl.classList.remove('is-below');
    bowlingTourPopoverEl.style.left = `${clampedLeft}px`;
    bowlingTourPopoverEl.style.top = `${topPx}px`;
    const arrowEl = bowlingTourPopoverEl.querySelector<HTMLElement>('.btp-arrow');
    if (arrowEl) {
      const arrowOffset = Math.max(24, Math.min(popWidth - 24, popWidth / 2 + (rawLeft - clampedLeft)));
      arrowEl.style.left = `${arrowOffset}px`;
    }
  };

  const renderBowlingDockAndTour = () => {
    if (!state || state.matchConfig?.minigameId !== 'boulder-bowling') {
      bowlingDockEl.hidden = true;
      bowlingDockEl.classList.remove('is-tour-active');
      bowlingTourScrimEl.hidden = true;
      bowlingTourPopoverEl.hidden = true;
      return;
    }

    const bag = state.customState ?? {};
    const wave = Number(bag.bowlingWave ?? 1);
    const kills = Number(bag.bowlingTotalKills ?? 0);
    const hand = Array.isArray(bag.bowlingHand) ? (bag.bowlingHand as BoulderThrowKind[]) : [];

    // Pre-game spotlight initializes immediately at battle start (before house selection / gameplay begins)
    const tourStep = activeCampaign?.bowlingTourStep ?? null;
    const spotlightKind = tourStep !== null ? BOWLING_TOUR_ORDER[tourStep] ?? null : null;

    const metaPill = doc.createElement('span');
    metaPill.className = 'bowling-dock-meta';
    metaPill.textContent = `🎳 第 ${wave} 波 · 击倒 ${kills}`;

    const skillsRow = doc.createElement('div');
    skillsRow.className = 'bowling-dock-skills';

    for (const kind of BOWLING_TOUR_ORDER) {
      const meta = BOWLING_SKILL_META[kind];
      const count = hand.filter((k) => k === kind).length;

      const wrap = doc.createElement('div');
      wrap.className = 'bowling-skill-wrap';

      const btn = doc.createElement('button');
      btn.type = 'button';
      btn.className =
        'bowling-skill-btn' +
        (activeCampaign?.selectedBowlingThrow === kind ? ' active' : '') +
        (spotlightKind === kind ? ' is-tour-spotlight' : '');
      btn.disabled =
        spotlightKind !== kind &&
        (count <= 0 || state.phase === 'game-over' || state.players.ai.battleline.length === 0);
      btn.setAttribute('data-bowling-throw', kind);

      const ico = doc.createElement('span');
      ico.className = 'bowling-skill-ico';
      ico.textContent = meta.icon;
      const nm = doc.createElement('span');
      nm.className = 'bowling-skill-name';
      nm.textContent = meta.name;
      const badge = doc.createElement('span');
      badge.className = 'bowling-skill-count';
      badge.textContent = String(count);
      btn.append(ico, nm, badge);

      const tip = doc.createElement('div');
      tip.className = 'bowling-skill-tip';
      tip.setAttribute('role', 'tooltip');
      const tipHead = doc.createElement('div');
      tipHead.className = 'bowling-tip-head';
      const tipTitle = doc.createElement('strong');
      tipTitle.textContent = `${meta.icon} ${meta.name}`;
      const tipTag = doc.createElement('span');
      tipTag.className = 'bowling-tip-tag';
      tipTag.textContent = '免费投掷';
      tipHead.append(tipTitle, tipTag);
      const tipDesc = doc.createElement('p');
      tipDesc.className = 'bowling-tip-desc';
      tipDesc.textContent = meta.desc;
      const tipNote = doc.createElement('p');
      tipNote.className = 'bowling-tip-note';
      tipNote.textContent = meta.bonus;
      tip.append(tipHead, tipDesc, tipNote);

      wrap.append(btn, tip);
      skillsRow.append(wrap);
    }

    const dockNodes: HTMLElement[] = [metaPill, skillsRow];

    if (activeCampaign?.selectedBowlingThrow && spotlightKind === null) {
      const aimPill = doc.createElement('span');
      aimPill.className = 'bowling-aim-pill';
      aimPill.textContent = '点选敌方生物投掷';
      dockNodes.push(aimPill);
    }

    const helpBtn = doc.createElement('button');
    helpBtn.type = 'button';
    helpBtn.className = 'bowling-help-btn';
    helpBtn.setAttribute('data-ui-action', 'bowling-tour-replay');
    helpBtn.setAttribute('aria-label', '查看技能指引');
    helpBtn.textContent = '?';
    dockNodes.push(helpBtn);

    bowlingDockEl.replaceChildren(...dockNodes);
    bowlingDockEl.hidden = false;
    bowlingDockEl.classList.toggle('is-tour-active', spotlightKind !== null);

    if (spotlightKind !== null && tourStep !== null) {
      const meta = BOWLING_SKILL_META[spotlightKind];
      btpTitleEl.textContent = `${meta.icon} ${meta.name}`;
      btpStepEl.textContent = `${tourStep + 1} / ${BOWLING_TOUR_ORDER.length}`;
      btpDescEl.textContent = meta.tourDesc;
      btpNextBtnEl.textContent =
        tourStep + 1 < BOWLING_TOUR_ORDER.length ? '下一个 ▸' : '开始投掷 ▸';
      bowlingTourScrimEl.hidden = false;
      bowlingTourPopoverEl.hidden = false;
      positionBowlingTourPopover();
      requestAnimationFrame(() => positionBowlingTourPopover());
    } else {
      bowlingTourScrimEl.hidden = true;
      bowlingTourPopoverEl.hidden = true;
    }
  };

  const MINECART_TOUR_STEPS: ReadonlyArray<{
    readonly selector: string;
    readonly title: string;
    readonly desc: string;
    readonly cta: string;
  }> = [
    {
      selector: '.mc-track-wrap',
      title: '⛏ 琥珀矿车拔河轨道',
      desc: '每获得 1 琥珀将矿车向己方推 1 格，窃取琥珀双倍推 2 格！率先推至终点（+6）立即 0 费免费熔铸 1 枚王冠！',
      cta: '下一个 ▸',
    },
    {
      selector: '.mc-brakes',
      title: '🛑 抢占手刹',
      desc: '每次「抢占」琥珀会叠加手刹层数，自动抵消对手等量格数的矿车推进。光标移到轨道或手刹上随时查看详情！',
      cta: '开始对决 ▸',
    },
  ];

  const positionMinecartTourPopover = () => {
    if (!activeCampaign || activeCampaign.minecartTourStep === null || bowlingTourPopoverEl.hidden) return;
    const step = MINECART_TOUR_STEPS[activeCampaign.minecartTourStep];
    if (!step) return;
    const targetEl = minigameStripEl.querySelector<HTMLElement>(step.selector);
    if (!targetEl) return;
    const fieldRect = battlefieldEl.getBoundingClientRect();
    const tRect = targetEl.getBoundingClientRect();
    if (fieldRect.width === 0 || tRect.width === 0) return;
    const popWidth = 280;
    const rawLeft = tRect.left + tRect.width / 2 - fieldRect.left;
    const clampedLeft = Math.max(popWidth / 2 + 12, Math.min(fieldRect.width - popWidth / 2 - 12, rawLeft));
    const topPx = tRect.bottom - fieldRect.top + 14;
    bowlingTourPopoverEl.classList.add('is-below');
    bowlingTourPopoverEl.style.left = `${clampedLeft}px`;
    bowlingTourPopoverEl.style.top = `${topPx}px`;
    const arrowEl = bowlingTourPopoverEl.querySelector<HTMLElement>('.btp-arrow');
    if (arrowEl) {
      const arrowOffset = Math.max(24, Math.min(popWidth - 24, popWidth / 2 + (rawLeft - clampedLeft)));
      arrowEl.style.left = `${arrowOffset}px`;
    }
  };

  const syncMinecartTourOverlay = () => {
    if (!state || state.matchConfig?.minigameId !== 'minecart-tug') {
      minigameStripEl.classList.remove('is-tour-active');
      return;
    }

    const stepIdx = activeCampaign?.minecartTourStep ?? null;
    if (stepIdx === null) {
      minigameStripEl.classList.remove('is-tour-active');
      bowlingTourScrimEl.hidden = true;
      bowlingTourPopoverEl.hidden = true;
      bowlingTourPopoverEl.classList.remove('is-below');
      return;
    }

    const step = MINECART_TOUR_STEPS[stepIdx];
    if (!step) return;
    minigameStripEl.classList.add('is-tour-active');
    const targetEl = minigameStripEl.querySelector<HTMLElement>(step.selector);
    targetEl?.classList.add('is-tour-spotlight');

    btpTitleEl.textContent = step.title;
    btpStepEl.textContent = `${stepIdx + 1} / ${MINECART_TOUR_STEPS.length}`;
    btpDescEl.textContent = step.desc;
    btpNextBtnEl.textContent = step.cta;
    bowlingTourScrimEl.hidden = false;
    bowlingTourPopoverEl.hidden = false;
    positionMinecartTourPopover();
    requestAnimationFrame(() => positionMinecartTourPopover());
  };

  const renderMinigameStrip = () => {
    if (!state) {
      minigameStripEl.hidden = true;
      setModalOpen(vaultModalEl, false);
      renderBowlingDockAndTour();
      return;
    }
    const mg = state.matchConfig?.minigameId;
    const envId = state.matchConfig?.environmentId;
    const bag = state.customState ?? {};

    renderBowlingDockAndTour();

    if (!mg && (!envId || envId === 'none')) {
      minigameStripEl.hidden = true;
      setModalOpen(vaultModalEl, false);
      return;
    }

    const children: HTMLElement[] = [];

    if (mg === 'vault-cracker') {
      const limit = Number(bag.vaultTurnLimit ?? 6);
      const pTurns = Math.ceil(state.turn / 2);
      const totalOpened = Number(bag.vaultCratesOpened ?? 0);
      const picksPerTurn = Number(bag.vaultPicksPerTurn ?? 3);
      const picksUsed = Number(bag.vaultPicksThisTurn ?? 0);
      const lbl = doc.createElement('span');
      lbl.className = 'mg-label';
      lbl.textContent = `🏺 翡翠藏库 · 第 ${Math.min(pTurns, limit)}/${limit} 回合 · 本轮已敲 ${picksUsed}/${picksPerTurn} 罐（累计 ${totalOpened} 罐 · 全势力通用）`;
      children.push(lbl);
      if (picksUsed < picksPerTurn && state.activeSide === 'player' && state.phase === 'main') {
        const reopenBtn = doc.createElement('button');
        reopenBtn.type = 'button';
        reopenBtn.className = 'mg-btn active';
        reopenBtn.setAttribute('data-ui-action', 'vault-altar-open');
        reopenBtn.textContent = '🏺 打开敲罐石台';
        children.push(reopenBtn);
      }
      renderVaultAltarModal();
    } else {
      setModalOpen(vaultModalEl, false);
    }

    if (mg === 'boulder-bowling') {
      // Rendered in the dedicated mid-arena sculpted `.bowling-dock` instead of the cramped top strip!
    } else if (mg === 'minecart-tug') {
      const cartPos = Math.max(-6, Math.min(6, Number(bag.cartPos ?? 0)));
      const brakes = (bag.cartBrake as Record<PlayerSide, number> | undefined) ?? { player: 0, ai: 0 };

      const widget = doc.createElement('div');
      widget.className = 'minecart-widget';

      const aiEnd = doc.createElement('span');
      aiEnd.className = 'mc-end-badge is-ai';
      aiEnd.textContent = '👑 敌方 -6';
      aiEnd.setAttribute('data-hud-tip-title', '敌方冲线终点 (-6)');
      aiEnd.setAttribute('data-hud-tip-tag', '矿车规则');
      aiEnd.setAttribute('data-hud-tip-desc', '当矿车被拉到 -6 时，敌方立即 0 费用免费熔铸 1 枚王冠碎片，随后矿车归位 0 重新拔河！');

      const trackWrap = doc.createElement('div');
      trackWrap.className = 'mc-track-wrap';
      trackWrap.setAttribute('data-hud-tip-title', `⛏ 琥珀矿车拔河（当前 ${cartPos > 0 ? `+${cartPos}` : cartPos} / ±6）`);
      trackWrap.setAttribute('data-hud-tip-tag', '核心机制');
      trackWrap.setAttribute(
        'data-hud-tip-desc',
        '每获得 1 琥珀向己方推车 1 格；通过「窃取」获得琥珀双倍猛推 2 格！率先把矿车推到己方终点（+6 / -6）即可 0 费用免费熔铸 1 枚王冠碎片！',
      );

      const railBar = doc.createElement('div');
      railBar.className = 'mc-rail-bar';
      const centerTick = doc.createElement('span');
      centerTick.className = 'mc-rail-center-tick';
      railBar.append(centerTick);

      const pct = ((cartPos + 6) / 12) * 100;
      if (cartPos !== 0) {
        const fill = doc.createElement('span');
        fill.className = 'mc-rail-fill ' + (cartPos > 0 ? 'is-player' : 'is-ai');
        fill.style.left = cartPos > 0 ? '50%' : `${pct}%`;
        fill.style.width = `${Math.abs(pct - 50)}%`;
        railBar.append(fill);
      }

      const cartMarker = doc.createElement('span');
      cartMarker.className = 'mc-cart-marker';
      cartMarker.style.left = `${Math.max(7, Math.min(93, pct))}%`;
      cartMarker.textContent = `⛏ ${cartPos > 0 ? `+${cartPos}` : cartPos}`;
      railBar.append(cartMarker);

      const ticks = doc.createElement('div');
      ticks.className = 'mc-ticks';
      for (const n of [-6, -4, -2, 0, 2, 4, 6]) {
        const tk = doc.createElement('span');
        if (n === 0) tk.className = 'is-zero';
        tk.textContent = n > 0 ? `+${n}` : String(n);
        ticks.append(tk);
      }
      trackWrap.append(railBar, ticks);

      const playerEnd = doc.createElement('span');
      playerEnd.className = 'mc-end-badge is-player';
      playerEnd.textContent = '+6 我方 👑';
      playerEnd.setAttribute('data-hud-tip-title', '我方冲线终点 (+6)');
      playerEnd.setAttribute('data-hud-tip-tag', '免费锻冠');
      playerEnd.setAttribute('data-hud-tip-desc', '把矿车推到 +6 时，我方立即 0 费用免费熔铸 1 枚王冠碎片，随后矿车归位 0 开启下一轮拔河！');

      const brakesBox = doc.createElement('div');
      brakesBox.className = 'mc-brakes';
      const aiBrake = doc.createElement('span');
      aiBrake.className = 'mc-brake-pill is-ai';
      aiBrake.textContent = `🛑 敌刹 ${brakes.ai}`;
      aiBrake.setAttribute('data-hud-tip-title', `敌方矿车手刹（${brakes.ai} 层）`);
      aiBrake.setAttribute('data-hud-tip-tag', '抢占制动');
      aiBrake.setAttribute('data-hud-tip-desc', '敌方通过「抢占」琥珀积攒的手刹，每 1 层可自动抵消我方 1 格矿车推进。');

      const playerBrake = doc.createElement('span');
      playerBrake.className = 'mc-brake-pill is-player';
      playerBrake.textContent = `🛑 我刹 ${brakes.player}`;
      playerBrake.setAttribute('data-hud-tip-title', `我方矿车手刹（${brakes.player} 层）`);
      playerBrake.setAttribute('data-hud-tip-tag', '抢占制动');
      playerBrake.setAttribute('data-hud-tip-desc', '你每次「抢占」琥珀都会叠加等量手刹，每 1 层可自动抵消对手 1 格矿车推进！');

      const helpBtn = doc.createElement('button');
      helpBtn.type = 'button';
      helpBtn.className = 'bowling-help-btn';
      helpBtn.setAttribute('data-ui-action', 'minecart-tour-replay');
      helpBtn.setAttribute('aria-label', '查看矿车玩法说明');
      helpBtn.textContent = '?';

      brakesBox.append(aiBrake, playerBrake, helpBtn);
      widget.append(aiEnd, trackWrap, playerEnd, brakesBox);
      children.push(widget);
    } else if (mg === 'last-stand') {
      const wave = Number(bag.wave ?? 1);
      const maxWaves = Number(bag.maxWaves ?? 3);
      const prepDone = bag.prepDone === true;
      if (!prepDone && state.phase !== 'game-over') {
        const lbl = doc.createElement('span');
        lbl.className = 'mg-label';
        lbl.textContent = `🛡 孤城死守 · 波次 ${wave}/${maxWaves}`;
        const ctrls = doc.createElement('div');
        ctrls.className = 'mg-controls';
        const readyBtn = doc.createElement('button');
        readyBtn.type = 'button';
        readyBtn.className = 'mg-btn primary';
        readyBtn.setAttribute('data-ui-action', 'mg-last-stand-ready');
        readyBtn.textContent = '完成布阵 · 迎战波次';
        ctrls.append(readyBtn);
        children.push(lbl, ctrls);
      }
    } else if (mg === 'puzzle-lethal') {
      const limit = Number(state.matchConfig?.initialSetup?.turnLimit ?? 1);
      const lbl = doc.createElement('span');
      lbl.className = 'mg-label';
      lbl.textContent = `🧩 残局秘锁 · 限 ${limit} 回合锻冠斩杀`;
      const ctrls = doc.createElement('div');
      ctrls.className = 'mg-controls';
      const resetBtn = doc.createElement('button');
      resetBtn.type = 'button';
      resetBtn.className = 'mg-btn primary';
      resetBtn.setAttribute('data-ui-action', 'mg-puzzle-reset');
      resetBtn.textContent = '⚡ 一键重置残局';
      ctrls.append(resetBtn);
      children.push(lbl, ctrls);
    }

    // Passive environments & special stage rules (量子涌动 / 双势超载 / 全能传送带 / 暗影迷雾 / 时间悖论 / 飞碟打地鼠 等)
    // live uniformly in the top buff bar (`boss-traits-row`); `minigame-strip` only renders interactive controls!
    minigameStripEl.replaceChildren(...children);
    minigameStripEl.hidden = children.length === 0;
    syncMinecartTourOverlay();
  };

  const renderBattleStarGoals = () => {
    if (!state || !activeCampaign) {
      battleStarGoalsEl.hidden = true;
      return;
    }
    const stats = getBattleMatchStats(state);
    const live = state.phase !== 'game-over';
    const evals = evaluateStageObjectives(
      activeCampaign.stage,
      stats,
      state.winner === 'player',
      live,
    );
    const saved = activeCampaign.savedMask;

    latestStarGoalRows = evals.map((ev, idx) => {
      const alreadySaved = saved[idx] === true;
      const metNow = ev.met || alreadySaved;
      const failed = !alreadySaved && Boolean(ev.failedMidBattle);
      let status = ev.progressText;
      if (idx === 0) {
        status = metNow ? '✓ 已达标' : '获胜即可';
      } else if (alreadySaved && !ev.met) {
        status = '✓ 历史已亮';
      } else if (ev.met) {
        status = `✓ ${ev.progressText || '已达标'}`;
      } else if (failed) {
        status = `✗ ${ev.progressText || '未达成'}`;
      }
      return {
        star: ev.star,
        label: ev.label,
        status,
        met: metNow,
        failed,
      };
    });

    const lbl = doc.createElement('span');
    lbl.textContent = '🏆 胜利目标';
    const starsWrap = doc.createElement('span');
    starsWrap.className = 'bsg-stars';
    for (const g of latestStarGoalRows) {
      const s = doc.createElement('span');
      s.className = 'bsg-star' + (g.met ? ' is-lit' : '');
      s.textContent = g.met ? '★' : '☆';
      starsWrap.append(s);
    }
    battleStarGoalsEl.replaceChildren(lbl, starsWrap);
    battleStarGoalsEl.hidden = false;
  };

  const renderAll = () => {
    if (!state) return;
    const p = state.players.player;
    const ai = state.players.ai;
    const pTarget = getCrownsToWin(state, 'player');
    const aiTarget = getCrownsToWin(state, 'ai');

    const aiCost = getForgeCost(state, 'ai');
    const pCost = getForgeCost(state, 'player');

    const aiInCheck = isInCheck(state, 'ai');
    const pInCheck = isInCheck(state, 'player');
    battlefieldEl.setAttribute('data-active-house', state.activeHouse ?? '');
    aiCrownBox?.classList.toggle('in-check-glow', aiInCheck);
    playerCrownBox?.classList.toggle('in-check-glow', pInCheck);

    renderCrownProgress(aiCrownImg, ai.crowns, state.lastForgedEvent?.side === 'ai', aiTarget);
    aiCrownGoalEl.hidden = aiTarget === 3;
    aiCrownGoalEl.textContent = `${ai.crowns}/${aiTarget} 冠`;
    aiAmberEl.textContent = String(ai.amber);
    aiForgeCostEl.textContent = String(aiCost);
    aiCheckEl.hidden = !aiInCheck;
    aiDeckNameEl.textContent = activeCampaign
      ? `${activeCampaign.stage.id} · ${ai.deckName}`
      : `敌方 · ${ai.deckName}`;
    renderHouseBadges(aiHousesEl, ai.houses, state.activeHouse, state.activeSide === 'ai', state.secondaryActiveHouse ?? null);
    aiPilesEl.textContent = `手牌 ${ai.hand.length}`;
    renderBossTraits();
    aiDeckCountEl.textContent = String(ai.deck.length);
    aiDiscardCountEl.textContent = String(ai.discard.length);

    aiChainCountEl.textContent = String(ai.chains);
    aiChainWidget.classList.toggle('has-chains', ai.chains > 0);
    aiChainTipEl.textContent = formatChainTip('敌方', ai.chains);

    renderCrownProgress(playerCrownImg, p.crowns, state.lastForgedEvent?.side === 'player', pTarget);
    playerCrownGoalEl.hidden = pTarget === 3;
    playerCrownGoalEl.textContent = `${p.crowns}/${pTarget} 冠`;
    playerAmberEl.textContent = String(p.amber);
    playerForgeCostEl.textContent = String(pCost);
    playerCheckEl.hidden = !isInCheck(state, 'player');
    playerDeckCountEl.textContent = String(p.deck.length);
    playerDiscardCountEl.textContent = String(p.discard.length);
    renderHouseBadges(playerHousesEl, p.houses, state.activeHouse, state.activeSide === 'player', state.secondaryActiveHouse ?? null);

    playerChainCountEl.textContent = String(p.chains);
    playerChainWidget.classList.toggle('has-chains', p.chains > 0);
    playerChainTipEl.textContent = formatChainTip('你', p.chains);

    // Peek at summon events BEFORE rendering battlelines/artifacts so new permanents get their heavy slam class immediately
    for (const evt of state.fxQueue) {
      if (evt.kind === 'summon') recentlySummonedUids.add(evt.uid);
    }

    syncSpeedBtn();
    renderArchivePopovers();
    renderArtifacts(aiArtifactsEl, 'ai', ai.artifacts);
    renderBattleline(aiBattlelineEl, 'ai', ai.battleline);
    renderBattleline(playerBattlelineEl, 'player', p.battleline);
    renderArtifacts(playerArtifactsEl, 'player', p.artifacts);
    renderHand();
    renderTurnStrip();
    renderTutorialCoach();
    renderPlayerBuffs();
    renderTemporaryStatusDocks();
    renderMinigameStrip();
    renderBattleStarGoals();
    renderTargetingOverlay();
    renderBossCutsceneIfNew();
    renderLogs();
    renderVisualEffects();
    drainFxQueue();
    // Refresh position cache after layout settles
    captureBoardPositions();

    if (state.pending?.kind === 'discard-creature-return' && state.activeSide === 'player') {
      const validIds = state.pending.validDiscardUids ?? [];
      const discOwner = state.pending.discardOwnerSide ?? 'player';
      const eligibleCards = state.players[discOwner].discard.filter((c) => validIds.includes(c.uid));
      openDiscardModal(
        `${state.pending.sourceName} · 弃牌堆选择`,
        renderPerspectiveText(state.pending.prompt, 'player'),
        eligibleCards,
        validIds,
        state.pending.optional ? (state.pending.skipLabel ?? '结束选择') : undefined,
      );
    }

    if (state.phase === 'game-over') {
      const isWin = state.winner === 'player';
      gameoverTitleEl.textContent = activeCampaign
        ? isWin
          ? `${activeCampaign.stage.id} 试炼凯旋！`
          : `${activeCampaign.stage.id} 试炼受挫`
        : isWin
        ? '三片合一 · 王冠圆满（胜利）'
        : '对手熔铸王冠 · 对局惜败';
      gameoverSummaryEl.textContent = state.customOutcomeReason
        ? `${state.customOutcomeReason}（共 ${state.turn} 回合 · 我方 ${p.crowns}/${pTarget} 冠 vs 对手 ${ai.crowns}/${aiTarget} 冠）`
        : `共经历 ${state.turn} 回合 · 我方王冠碎片 ${p.crowns}/${pTarget}（余 ${p.amber} 琥珀） vs 对手王冠碎片 ${ai.crowns}/${aiTarget}（余 ${ai.amber} 琥珀）`;

      if (activeCampaign) {
        gameoverPveActionsEl.hidden = true;
        gameoverCampaignActionsEl.hidden = false;
        gameoverClaimBtnEl.hidden = !isWin;

        const stats = getBattleMatchStats(state);
        const evals = evaluateStageObjectives(activeCampaign.stage, stats, isWin, false);
        const saved = activeCampaign.savedMask;
        const runMask: readonly [boolean, boolean, boolean] = [isWin, isWin && evals[1].met, isWin && evals[2].met];
        const mergedMask: readonly [boolean, boolean, boolean] = [
          saved[0] || runMask[0],
          saved[1] || runMask[1],
          saved[2] || runMask[2],
        ];
        const finalStars = isWin
          ? ((1 + (mergedMask[1] ? 1 : 0) + (mergedMask[2] ? 1 : 0)) as 1 | 2 | 3)
          : 0;

        // Animated 3-Star Medallions
        gameoverStarMedalsEl.hidden = !isWin;
        if (isWin) {
          for (const medal of gameoverStarMedalsEl.querySelectorAll<HTMLElement>('.gm-star-medal')) {
            const idx = Number(medal.getAttribute('data-medal-idx') ?? 1);
            medal.classList.toggle('is-lit', idx <= finalStars);
          }
        }

        // Immediate Victory Reward Showcase (real golden Amber icon, ZERO blue diamond!)
        if (isWin) {
          const saveNow = loadCampaignSave();
          const prevRec = saveNow.clearedStages[activeCampaign.stage.id];
          const prevClaimed = prevRec ? (prevRec.claimedStars ?? prevRec.stars) : 0;
          const rewSpec = getStageStarRewards(activeCampaign.stage);
          const baseAmber = prevRec ? activeCampaign.stage.repeatRewardAmber : rewSpec.star1Amber;
          const s2Amber = prevClaimed < 2 && finalStars >= 2 ? rewSpec.star2Amber : 0;
          const s3Amber = prevClaimed < 3 && finalStars >= 3 ? rewSpec.star3Amber : 0;
          const totalAmber = baseAmber + s2Amber + s3Amber;

          const rewardNodes: HTMLElement[] = [];
          const amberPill = doc.createElement('span');
          amberPill.className = 'gm-reward-pill';
          const ico = doc.createElement('img');
          ico.className = 'ow-amber-inline-ico';
          ico.src = amberIconSrc();
          ico.alt = '';
          const parts: string[] = [`${prevRec ? '重玩' : '首通'} +${baseAmber}`];
          if (s2Amber > 0) parts.push(`二星 +${s2Amber}`);
          if (s3Amber > 0) parts.push(`三星 +${s3Amber}`);
          amberPill.append(ico, doc.createTextNode(`+${totalAmber} 晶化琥珀（${parts.join(' · ')}）`));
          rewardNodes.push(amberPill);

          if (prevClaimed < 3 && finalStars >= 3 && rewSpec.star3BonusCard) {
            const cp = doc.createElement('span');
            cp.className = 'gm-reward-pill is-unlock';
            cp.textContent = `🃏 三星秘藏卡：「${CARD_BY_NUM.get(rewSpec.star3BonusCard)?.name ?? rewSpec.star3BonusCard}」已入行囊`;
            rewardNodes.push(cp);
          }
          if (activeCampaign.stage.unlockPodId && !saveNow.unlockedPodIds.includes(activeCampaign.stage.unlockPodId)) {
            const pp = doc.createElement('span');
            pp.className = 'gm-reward-pill is-unlock';
            pp.textContent = `🎁 解锁势力舱：${getPodById(activeCampaign.stage.unlockPodId).name}`;
            rewardNodes.push(pp);
          }
          if (activeCampaign.stage.unlockSystem && !saveNow.unlockedSystems.includes(activeCampaign.stage.unlockSystem)) {
            const sp = doc.createElement('span');
            sp.className = 'gm-reward-pill is-unlock';
            sp.textContent = `✨ 解锁新功能！点击继续查看`;
            rewardNodes.push(sp);
          }
          gameoverRewardShowcaseEl.replaceChildren(...rewardNodes);
          gameoverRewardShowcaseEl.hidden = false;
        } else {
          gameoverRewardShowcaseEl.hidden = true;
        }

        const rows = evals.map((ev, idx) => {
          const row = doc.createElement('div');
          const metRun = isWin && ev.met;
          const kept = saved[idx] === true;
          row.className = 'gameover-star-row' + (metRun || kept ? ' is-met' : '');
          const left = doc.createElement('span');
          left.textContent = `${metRun || kept ? '★' : '☆'} ${ev.label}`;
          const right = doc.createElement('strong');
          right.textContent = metRun
            ? kept
              ? '✓ 达成'
              : '✦ 新点亮！'
            : kept
            ? '✓ 历史已亮'
            : '未达成';
          row.append(left, right);
          return row;
        });
        gameoverStarsBreakdownEl.replaceChildren(...rows);
        gameoverStarsBreakdownEl.hidden = false;
      } else {
        gameoverPveActionsEl.hidden = false;
        gameoverCampaignActionsEl.hidden = true;
        gameoverStarMedalsEl.hidden = true;
        gameoverRewardShowcaseEl.hidden = true;
        gameoverStarsBreakdownEl.hidden = true;
      }
      if (!forgeFinaleInProgress) setModalOpen(gameoverModal, true);
    } else {
      setModalOpen(gameoverModal, false);
    }
  };

  /** Deliberate ~3s AI pacing per action (halved to 2x in Campaign once unlocked at 5-3)! */
  const scheduleAiIfNeeded = (extraDelayMs = 0) => {
    if (isOnlinePvp) return;
    if (aiTimer !== null) { clearTimeout(aiTimer); aiTimer = null; }
    if (isPreGameSpotlightActive()) return;
    if (!state || state.phase === 'game-over' || state.activeSide !== 'ai') return;
    const speedFactor = activeCampaign && currentBattleSpeed === 2 ? 0.5 : 1;
    const baseDelay = Math.round((state.phase === 'choose-house' ? 1900 : 2950) * speedFactor);
    aiTimer = setTimeout(() => {
      aiTimer = null;
      if (!state || state.phase === 'game-over' || state.activeSide !== 'ai') return;
      captureBoardPositions();
      const keepGoing = performOneAiStep(state);
      selectedItem = null;
      renderAll();
      if (keepGoing && state.activeSide === 'ai' && (state.phase as string) !== 'game-over') {
        scheduleAiIfNeeded(0);
      }
    }, baseDelay + extraDelayMs);
  };

  /** Unified action dispatcher: executes locally in PvE/Campaign or sends to the authoritative room server in Online PvP! */
  const dispatchAction = (cmd: string, val = '', flank?: string) => {
    if (!state) return;
    captureBoardPositions();
    if (isOnlinePvp) {
      void pvpClient.sendAction(cmd, val, flank).catch((err: unknown) => {
        showToast(err instanceof Error ? err.message : '操作同步失败', true);
      });
      selectedItem = null;
      return;
    }

    const prevTutIdx = state.customState?.tutorialStepIndex;
    let actionCardNum: string | undefined;
    if (cmd === 'play-hand' || cmd === 'discard-hand') {
      actionCardNum = state.players.player.hand.find((c) => c.uid === val)?.card.number;
      const handEl = battleViewport.querySelector<HTMLElement>(`[data-hand-uid="${val}"]`);
      if (handEl) {
        const r = handEl.getBoundingClientRect();
        if (r.width > 0) lastActionCardOrigin = { uid: val, x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
    } else if (cmd === 'reap' || cmd === 'fight' || cmd === 'creature-action') {
      actionCardNum = state.players.player.battleline.find((c) => c.uid === val)?.card.number;
      const crEl = battleViewport.querySelector<HTMLElement>(`[data-creature-uid="${val}"]`);
      if (crEl) {
        const r = crEl.getBoundingClientRect();
        if (r.width > 0) lastActionCardOrigin = { uid: val, x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
    } else if (cmd === 'artifact-action') {
      actionCardNum = state.players.player.artifacts.find((a) => a.uid === val)?.card.number;
      const artEl = battleViewport.querySelector<HTMLElement>(`[data-art-uid="${val}"]`);
      if (artEl) {
        const r = artEl.getBoundingClientRect();
        if (r.width > 0) lastActionCardOrigin = { uid: val, x: r.left + r.width / 2, y: r.top + r.height / 2 };
      }
    }

    let okResult = true;
    if (cmd === 'mulligan') resolveMulligan(state, val === 'redraw', 'player');
    else if (cmd === 'choose-house') { chooseHouse(state, val as HouseId); selectedItem = null; }
    else if (cmd === 'choose-secondary-house') { okResult = chooseSecondaryHouse(state, val as HouseId); selectedItem = null; }
    else if (cmd === 'archive-choice') resolveArchiveChoice(state, val === 'take');
    else if (cmd === 'pending') { resolvePendingChoice(state, val); selectedItem = null; }
    else if (cmd === 'cancel-pending') cancelPendingChoice(state);
    else if (cmd === 'play-hand') { okResult = playHandCard(state, 'player', val, flank === 'left' || flank === 'right' ? flank : undefined); selectedItem = null; }
    else if (cmd === 'discard-hand') { okResult = discardHandCard(state, 'player', val); selectedItem = null; }
    else if (cmd === 'reap') { okResult = reapWithCreature(state, 'player', val); selectedItem = null; }
    else if (cmd === 'fight') { okResult = fightWithCreature(state, 'player', val, flank); selectedItem = null; }
    else if (cmd === 'creature-action') { okResult = useCreatureAction(state, 'player', val); selectedItem = null; }
    else if (cmd === 'artifact-action') { okResult = useArtifactAction(state, 'player', val); selectedItem = null; }
    else if (cmd === 'end-turn') { endTurn(state); selectedItem = null; }

    // Safety bridge: advance tutorial coach if hooks did not already advance this step (only when no pending choice remains)
    if (okResult && state.pending === null && state.matchConfig?.tutorialId && state.customState?.tutorialStepIndex === prevTutIdx) {
      if (cmd === 'play-hand') advanceTutorialOnAction(state, 'play-card', actionCardNum);
      else if (cmd === 'discard-hand') advanceTutorialOnAction(state, 'discard', actionCardNum);
      else if (cmd === 'reap') advanceTutorialOnAction(state, 'reap', actionCardNum);
      else if (cmd === 'fight') advanceTutorialOnAction(state, 'fight', actionCardNum);
      else if (cmd === 'artifact-action') advanceTutorialOnAction(state, 'use-artifact', actionCardNum);
      else if (cmd === 'choose-house') advanceTutorialOnAction(state, 'choose-house', val);
      else if (cmd === 'end-turn') advanceTutorialOnAction(state, 'end-turn');
    }

    renderAll();
    scheduleAiIfNeeded();
  };

  const renderPvpDecks = () => {
    const list = getPlayableDecks();
    const pool = tempRandomPvpDeck && !list.some((d) => d.id === tempRandomPvpDeck!.id)
      ? [tempRandomPvpDeck, ...list]
      : list;
    if (!pool.some((d) => d.id === selectedPvpDeckId) && pool[0]) selectedPvpDeckId = pool[0].id;

    const nodes: HTMLElement[] = [];
    for (const deck of pool) {
      const row = doc.createElement('div');
      row.className = 'deck-pick-row' + (deck.id === selectedPvpDeckId ? ' active' : '');

      const pickBtn = doc.createElement('button');
      pickBtn.type = 'button';
      pickBtn.className = 'deck-pick-main';
      pickBtn.setAttribute('data-pvp-deck-id', deck.id);

      const top = doc.createElement('div');
      top.className = 'deck-pick-top';
      const nameEl = doc.createElement('strong');
      nameEl.textContent = `${deck.favorite ? '★ ' : ''}${deck.name}`;
      top.append(nameEl);

      const icons = doc.createElement('span');
      icons.className = 'deck-pick-icons';
      for (const h of deck.houses) {
        const img = doc.createElement('img');
        img.src = houseSrc(h);
        img.alt = HOUSE_NAMES_ZH[h];
        img.className = 'deck-pick-house';
        img.draggable = false;
        icons.append(img);
      }
      top.append(icons);

      const sub = doc.createElement('span');
      sub.className = 'deck-pick-sub';
      sub.textContent = deck.subtitle;
      pickBtn.append(top, sub);

      const infoBtn = doc.createElement('button');
      infoBtn.type = 'button';
      infoBtn.className = 'deck-info-btn';
      infoBtn.textContent = 'ⓘ';
      infoBtn.setAttribute('data-pvp-info-id', deck.id);

      row.append(pickBtn, infoBtn);
      nodes.push(row);
    }
    pvpDeckListEl.replaceChildren(...nodes);
  };

  const enterOnlinePvpBattle = (initialState: BattleState) => {
    stopTimers();
    activeCampaign = null;
    isOnlinePvp = true;
    state = initialState;
    lastRenderedVisualId = 0;
    decisionHidden = false;
    lastDecisionPhase = '';
    forgeFinaleInProgress = false;
    recentlySummonedUids.clear();
    cachedCenters.clear();
    clearCardSpotlights();
    selectedItem = null;
    cutsceneEl.hidden = true;
    cardFlyStage.hidden = true;
    bossPhaseBannerEl.hidden = true;
    setModalOpen(rulesModal, false);
    setModalOpen(discardModal, false);
    setModalOpen(gameoverModal, false);
    callbacks.showBattle();
    renderAll();
  };

  const startMatch = () => {
    stopTimers();
    pvpClient.leave();
    activeCampaign = null;
    isOnlinePvp = false;
    setModalOpen(rulesModal, false);
    setModalOpen(discardModal, false);
    setModalOpen(gameoverModal, false);
    decklistModal.close();
    hideHoverPreview();
    const pPool = getSetupDeckPool('player');
    const aPool = getSetupDeckPool('ai');
    const pDeck = pPool.find((d) => d.id === selectedPlayerDeckId) ?? PRESET_DECKS[0]!;
    const aDeck = aPool.find((d) => d.id === selectedAiDeckId) ?? PRESET_DECKS[1]!;
    state = createBattleState(pDeck, aDeck, 'player', 'pve');
    lastRenderedVisualId = 0;
    decisionHidden = false;
    lastDecisionPhase = '';
    forgeFinaleInProgress = false;
    recentlySummonedUids.clear();
    cachedCenters.clear();
    clearCardSpotlights();
    selectedItem = null;
    cutsceneEl.hidden = true;
    cardFlyStage.hidden = true;
    bossPhaseBannerEl.hidden = true;
    callbacks.showBattle();
    renderAll();
  };

  const launchCampaignStage = (
    stage: StageConfig,
    playerDeck: ArchonDeck,
    onExit: (result: CampaignBattleResult) => void,
    preserveHintUsed = false,
  ) => {
    stopTimers();
    pvpClient.leave();
    isOnlinePvp = false;
    setModalOpen(rulesModal, false);
    setModalOpen(discardModal, false);
    setModalOpen(gameoverModal, false);
    decklistModal.close();
    hideHoverPreview();

    const save = loadCampaignSave();
    const rec = save.clearedStages[stage.id];
    const savedMask: readonly [boolean, boolean, boolean] = rec?.objectiveMask ?? (
      rec?.stars === 3 ? [true, true, true] : rec?.stars === 2 ? [true, true, false] : rec ? [true, false, false] : [false, false, false]
    );
    const applyRelics = stage.kind !== 'puzzle' && stage.playerDeckMode !== 'fixed-1-house';
    const awakenedList = applyRelics ? getAwakenedRelicIds(save) : [];
    const matchConfig: BattleMatchConfig = {
      ...stage.matchConfig,
      playerRelics: applyRelics ? [...save.equippedRelicIds] : [],
      awakenedRelicId: awakenedList[0] ?? null,
      awakenedRelicIds: awakenedList,
    };

    const enemyDeck: ArchonDeck = {
      id: `campaign-enemy-${stage.id}`,
      name: stage.enemyName,
      subtitle: stage.enemyTitle,
      houses: stage.enemyHouses as unknown as ArchonDeck['houses'],
      cards: [...stage.enemyCards],
      source: 'preset',
    };

    activeCampaign = {
      stage,
      playerDeck,
      onExit,
      lastShownBossKey: '',
      savedMask,
      selectedBowlingThrow: null,
      bowlingTourStep: stage.matchConfig.minigameId === 'boulder-bowling' ? 0 : null,
      bowlingTourCompleted: stage.matchConfig.minigameId !== 'boulder-bowling',
      minecartTourStep: stage.matchConfig.minigameId === 'minecart-tug' ? 0 : null,
      minecartTourCompleted: stage.matchConfig.minigameId !== 'minecart-tug',
    };

    state = createBattleState(playerDeck, enemyDeck, 'player', 'pve', matchConfig);
    acknowledgedTutorialModalKeys.clear();
    activeTutorialModalKey = null;
    activeTutorialModalIsManual = false;
    lastCrackedJarKey = '';
    lastCrackedJarMsg = '';
    lastRenderedVisualId = 0;
    decisionHidden = false;
    lastDecisionPhase = '';
    forgeFinaleInProgress = false;
    recentlySummonedUids.clear();
    cachedCenters.clear();
    clearCardSpotlights();
    selectedItem = null;
    cutsceneEl.hidden = true;
    cardFlyStage.hidden = true;
    bossPhaseBannerEl.hidden = true;
    callbacks.showBattle();
    renderAll();
    scheduleAiIfNeeded();
  };

  const exitCampaignBattle = (forceLost = false) => {
    const camp = activeCampaign;
    const st = state;
    stopTimers();
    pvpClient.leave();
    isOnlinePvp = false;
    activeCampaign = null;
    setModalOpen(rulesModal, false);
    setModalOpen(discardModal, false);
    setModalOpen(gameoverModal, false);
    bossPhaseBannerEl.hidden = true;
    hideHoverPreview();
    if (camp && st) {
      camp.onExit({
        won: !forceLost && st.winner === 'player',
        turns: st.turn,
        playerCrowns: st.players.player.crowns,
        aiCrowns: st.players.ai.crowns,
        stats: getBattleMatchStats(st),
      });
    } else {
      callbacks.showMenu();
    }
  };

  // --- Drag-and-Drop Card Play + Drag-to-Attack Collision Combat ---
  battleScreen.addEventListener('dragstart', (event) => {
    event.preventDefault();
  }, { signal: ui.signal });

  const computeDropZone = (clientX: number, clientY: number, card: KeyforgeCard): 'none' | 'play' | 'left' | 'right' | 'middle-blocked' => {
    if (!state) return 'none';
    const bfRect = battlefieldEl.getBoundingClientRect();
    const insideField = clientX >= bfRect.left && clientX <= bfRect.right && clientY >= bfRect.top && clientY <= bfRect.bottom;
    if (!insideField) return 'none';

    if (card.type !== '生物') return 'play';

    const bl = state.players.player.battleline;
    if (bl.length === 0) return 'play';

    const creatureEls = [...playerBattlelineEl.querySelectorAll<HTMLElement>('.b-creature')];
    if (creatureEls.length === 0) return 'play';

    const firstRect = creatureEls[0]!.getBoundingClientRect();
    const lastRect = creatureEls[creatureEls.length - 1]!.getBoundingClientRect();

    if (creatureEls.length === 1) {
      const midX = firstRect.left + firstRect.width / 2;
      return clientX < midX ? 'left' : 'right';
    }

    const leftEdge = firstRect.left + firstRect.width * 0.4;
    const rightEdge = lastRect.left + lastRect.width * 0.6;
    if (clientX <= leftEdge) return 'left';
    if (clientX >= rightEdge) return 'right';
    return canCreatureEnterMiddle(card) ? 'right' : 'middle-blocked';
  };

  battleScreen.addEventListener('pointerdown', (event) => {
    sfx.unlock();
    if (!state || event.button !== 0) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    // 1. Drag from playable Hand Card
    const handBtn = target.closest<HTMLElement>('[data-hand-uid]');
    if (handBtn) {
      const uid = handBtn.getAttribute('data-hand-uid')!;
      const inst = state.players.player.hand.find((c) => c.uid === uid);
      if (!inst) return;
      const tutStep = getActiveTutorialStep(state);
      if (tutStep?.strictLock) {
        const playCheck = isTutorialActionAllowed(state, { kind: 'play', cardNumber: inst.card.number });
        const discCheck = isTutorialActionAllowed(state, { kind: 'discard', cardNumber: inst.card.number });
        if (!playCheck.allowed) {
          // If card is only allowed to be discarded (e.g. tut-1-3-2), skip drag silently so click opens dock
          if (!discCheck.allowed && state.pending?.kind !== 'hand-archive') {
            wiggleTutorialGuide(playCheck.reason);
          }
          return;
        }
      }
      if (!canPlayHandCard(state, 'player', inst)) {
        if (
          state.phase === 'main' &&
          state.activeSide === 'player' &&
          state.pending === null &&
          inst.card.type === '生物' &&
          state.activeHouse === inst.card.houseId &&
          isBattlelineFull(state, 'player')
        ) {
          showToast(`我方战线生物已达上限（${MAX_BATTLELINE_CREATURES} 个），无法继续入场！`, true);
        }
        return;
      }
      event.preventDefault();
      captureBoardPositions();
      dragState = {
        uid,
        card: inst.card,
        startX: event.clientX,
        startY: event.clientY,
        active: false,
        dropZone: 'none',
      };
      return;
    }

    // 2. Drag from ready Friendly Creature to Attack an Enemy Creature!
    const crBtn = target.closest<HTMLElement>('[data-creature-uid]');
    if (crBtn && crBtn.getAttribute('data-side') === 'player') {
      const uid = crBtn.getAttribute('data-creature-uid')!;
      const cr = state.players.player.battleline.find((c) => c.uid === uid);
      if (!cr) return;
      const tutStep = getActiveTutorialStep(state);
      if (tutStep?.strictLock) {
        const fightCheck = isTutorialActionAllowed(state, { kind: 'fight', cardNumber: cr.card.number });
        if (!fightCheck.allowed) {
          // If reap/action is allowed on this creature, skip attack drag silently so click opens dock
          const reapOk = isTutorialActionAllowed(state, { kind: 'reap', cardNumber: cr.card.number }).allowed;
          const actOk = isTutorialActionAllowed(state, { kind: 'action', cardNumber: cr.card.number }).allowed;
          if (!reapOk && !actOk && !state.pending) {
            wiggleTutorialGuide(fightCheck.reason);
          }
          return;
        }
      }
      if (!canCreatureFight(state, 'player', cr)) return;
      const eligibleTargets = getEligibleFightTargets(state, 'player', cr);
      if (eligibleTargets.length === 0) return;
      event.preventDefault();
      captureBoardPositions();
      const hostRect = battleViewport.getBoundingClientRect();
      const crRect = crBtn.getBoundingClientRect();
      attackDrag = {
        attackerUid: uid,
        originX: crRect.left + crRect.width / 2 - hostRect.left,
        originY: crRect.top + crRect.height / 2 - hostRect.top,
        startX: event.clientX,
        startY: event.clientY,
        active: false,
        validTargetUids: eligibleTargets.map((t) => t.uid),
        hoveredTargetUid: null,
      };
    }
  }, { signal: ui.signal });

  const updateAttackArrow = (clientX: number, clientY: number) => {
    if (!attackDrag) return;
    const hostRect = battleViewport.getBoundingClientRect();
    let curX = clientX - hostRect.left;
    let curY = clientY - hostRect.top;

    // Hit-test eligible enemy creatures
    let foundUid: string | null = null;
    for (const uid of attackDrag.validTargetUids) {
      const el = aiBattlelineEl.querySelector<HTMLElement>(`[data-creature-uid="${uid}"]`);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (clientX >= r.left - 8 && clientX <= r.right + 8 && clientY >= r.top - 8 && clientY <= r.bottom + 8) {
        foundUid = uid;
        curX = r.left + r.width / 2 - hostRect.left;
        curY = r.top + r.height / 2 - hostRect.top;
        break;
      }
    }

    attackArrowEl.hidden = true;
    attackReticleEl.hidden = true;
    const atkEl = playerBattlelineEl.querySelector<HTMLElement>(`[data-creature-uid="${attackDrag.attackerUid}"]`);
    setEffectSourceElement(atkEl);
    drawHearthstoneBezierArrow(attackDrag.originX, attackDrag.originY, curX, curY, foundUid !== null);

    if (foundUid !== attackDrag.hoveredTargetUid) {
      attackDrag.hoveredTargetUid = foundUid;
      if (state) renderBattleline(aiBattlelineEl, 'ai', state.players.ai.battleline);
    }
  };

  battleViewport.addEventListener('pointermove', (event) => {
    lastPointerClientX = event.clientX;
    lastPointerClientY = event.clientY;
    if (isPendingTargetMode() && !attackDrag?.active) {
      updatePendingTargetArrow(event.clientX, event.clientY);
    }
  }, { signal: ui.signal });

  const onDragMove = (event: PointerEvent) => {
    if (dragState && state) {
      const dx = event.clientX - dragState.startX;
      const dy = event.clientY - dragState.startY;
      if (!dragState.active && Math.hypot(dx, dy) > 8) {
        dragState.active = true;
        hideHoverPreview();
        hideTutorialCursor();
        showCardFace(dragGhostImg, dragState.card.number);
        dragGhostLabel.textContent = dragState.card.name;
        dragGhostEl.hidden = false;
        renderHand();
      }
      if (!dragState.active) return;

      const hostRect = battleViewport.getBoundingClientRect();
      dragGhostEl.style.left = `${Math.round(event.clientX - hostRect.left - 48)}px`;
      dragGhostEl.style.top = `${Math.round(event.clientY - hostRect.top - 66)}px`;

      const nextZone = computeDropZone(event.clientX, event.clientY, dragState.card);
      if (nextZone !== dragState.dropZone) {
        dragState.dropZone = nextZone;
        battlefieldEl.classList.toggle('drop-ready', nextZone === 'play' || nextZone === 'left' || nextZone === 'right');
        battlefieldEl.classList.toggle('drop-invalid', nextZone === 'middle-blocked');
        dragGhostLabel.textContent = nextZone === 'left'
          ? '← 置于左翼'
          : nextZone === 'right'
          ? '置于右翼 →'
          : nextZone === 'play'
          ? `打出「${dragState.card.name}」`
          : nextZone === 'middle-blocked'
          ? '不可放中间！移至左翼或右翼'
          : dragState.card.name;
        renderBattleline(playerBattlelineEl, 'player', state.players.player.battleline);
      }
      return;
    }

    if (attackDrag && state) {
      const dx = event.clientX - attackDrag.startX;
      const dy = event.clientY - attackDrag.startY;
      if (!attackDrag.active && Math.hypot(dx, dy) > 10) {
        attackDrag.active = true;
        hideHoverPreview();
        hideTutorialCursor();
        renderBattleline(aiBattlelineEl, 'ai', state.players.ai.battleline);
      }
      if (attackDrag.active) {
        updateAttackArrow(event.clientX, event.clientY);
      }
    }
  };

  const finishDrag = () => {
    if (dragState && state) {
      const finished = dragState;
      dragState = null;
      dragGhostEl.hidden = true;
      battlefieldEl.classList.remove('drop-ready', 'drop-invalid');

      if (!finished.active) return;
      suppressNextClick = true;
      setTimeout(() => { suppressNextClick = false; }, 80);

      if (finished.dropZone === 'middle-blocked') {
        showToast('生物只能放置在战线左翼或右翼！（特殊效果牌除外）', true);
        renderAll();
        return;
      }

      if (finished.dropZone === 'left' || finished.dropZone === 'right' || finished.dropZone === 'play') {
        if (!checkTutorialLock({ kind: 'play', cardNumber: finished.card.number })) {
          renderAll();
          return;
        }
        const flank = finished.dropZone === 'left' ? 'left' : 'right';
        dispatchAction('play-hand', finished.uid, finished.card.type === '生物' ? flank : undefined);
        return;
      }

      renderAll();
      return;
    }

    if (attackDrag && state) {
      const finished = attackDrag;
      attackDrag = null;
      setEffectSourceElement(null);
      targetingSvgLayerEl.hidden = true;
      attackArrowEl.hidden = true;
      attackReticleEl.hidden = true;
      attackReticleEl.classList.remove('locked');

      if (!finished.active) return;
      suppressNextClick = true;
      setTimeout(() => { suppressNextClick = false; }, 80);

      if (finished.hoveredTargetUid) {
        const atkCr = state.players.player.battleline.find((c) => c.uid === finished.attackerUid);
        const defCr = state.players.ai.battleline.find((c) => c.uid === finished.hoveredTargetUid);
        if (
          !checkTutorialLock({ kind: 'fight', cardNumber: atkCr?.card.number }) ||
          !checkTutorialLock({ kind: 'target-creature', cardNumber: defCr?.card.number })
        ) {
          renderAll();
          return;
        }
        dispatchAction('fight', finished.attackerUid, finished.hoveredTargetUid);
      } else {
        renderAll();
      }
    }
  };

  if (win) {
    win.addEventListener('pointermove', onDragMove, { signal: ui.signal });
    win.addEventListener('pointerup', finishDrag, { signal: ui.signal });
    win.addEventListener('pointercancel', finishDrag, { signal: ui.signal });
    win.addEventListener('resize', () => updateTutorialCursor(), { signal: ui.signal });
  } else {
    battleScreen.addEventListener('pointermove', onDragMove, { signal: ui.signal });
    battleScreen.addEventListener('pointerup', finishDrag, { signal: ui.signal });
    battleScreen.addEventListener('pointercancel', finishDrag, { signal: ui.signal });
  }

  // Setup screen clicks
  setupScreen.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const infoBtn = target.closest<HTMLButtonElement>('[data-deck-info-id]');
    if (infoBtn) {
      const role = (infoBtn.getAttribute('data-deck-info-role') as 'player' | 'ai') ?? 'player';
      const id = infoBtn.getAttribute('data-deck-info-id')!;
      const deck = getSetupDeckPool(role).find((d) => d.id === id);
      if (deck) decklistModal.open(deck, role === 'player' ? '备选牌库' : '敌方牌库');
      return;
    }

    const deckBtn = target.closest<HTMLButtonElement>('[data-deck-role]');
    if (deckBtn) {
      const role = deckBtn.getAttribute('data-deck-role');
      const id = deckBtn.getAttribute('data-deck-id')!;
      if (role === 'player') selectedPlayerDeckId = id;
      else if (role === 'ai') selectedAiDeckId = id;
      renderSetupDecks();
      return;
    }

    const action = target.closest('[data-ui-action]')?.getAttribute('data-ui-action');
    if (action === 'pve-roll-player') {
      tempRandomPlayerDeck = generateRandomArchonDeck();
      selectedPlayerDeckId = tempRandomPlayerDeck.id;
      renderSetupDecks();
    } else if (action === 'pve-roll-ai') {
      tempRandomAiDeck = generateRandomArchonDeck();
      selectedAiDeckId = tempRandomAiDeck.id;
      renderSetupDecks();
    } else if (action === 'pve-save-random' && tempRandomPlayerDeck) {
      tempRandomPlayerDeck.favorite = true;
      saveOrUpdateDeck(tempRandomPlayerDeck);
      renderSetupDecks();
    } else if (action === 'pve-start') {
      startMatch();
    }
  }, { signal: ui.signal });

  // PvP Lobby screen clicks (Create Room / Join by Code / Copy Code)
  pvpLobbyScreen.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const infoBtn = target.closest<HTMLButtonElement>('[data-pvp-info-id]');
    if (infoBtn) {
      const id = infoBtn.getAttribute('data-pvp-info-id')!;
      const all = [...(tempRandomPvpDeck ? [tempRandomPvpDeck] : []), ...getPlayableDecks()];
      const d = all.find((x) => x.id === id);
      if (d) decklistModal.open(d, '出战牌库');
      return;
    }

    const pickBtn = target.closest<HTMLButtonElement>('[data-pvp-deck-id]');
    if (pickBtn) {
      selectedPvpDeckId = pickBtn.getAttribute('data-pvp-deck-id')!;
      renderPvpDecks();
      return;
    }

    const action = target.closest('[data-ui-action]')?.getAttribute('data-ui-action');
    if (action === 'pvp-roll-deck') {
      tempRandomPvpDeck = generateRandomArchonDeck();
      selectedPvpDeckId = tempRandomPvpDeck.id;
      renderPvpDecks();
      return;
    }
    if (action === 'pvp-lobby-back') {
      pvpClient.leave();
      pvpWaitingBox.hidden = true;
      pvpErrorMsg.hidden = true;
      callbacks.showMenu();
      return;
    }
    if (action === 'pvp-copy-code') {
      const code = pvpCodeDisplay.textContent?.trim() ?? '';
      if (code && navigator.clipboard) {
        void navigator.clipboard.writeText(code).catch(() => undefined);
        pvpWaitStatus.textContent = `已复制房间码「${code}」，发给对手即可加入！`;
      }
      return;
    }

    const getChosenPvpDeck = (): ArchonDeck => {
      const all = [...(tempRandomPvpDeck ? [tempRandomPvpDeck] : []), ...getPlayableDecks()];
      return all.find((d) => d.id === selectedPvpDeckId) ?? PRESET_DECKS[0]!;
    };

    if (action === 'pvp-create-room') {
      pvpErrorMsg.hidden = true;
      const serverUrl = pvpServerInput.value.trim() || defaultPvpServerUrl();
      pvpCreateBtn.disabled = true;
      void pvpClient.createRoom(serverUrl, getChosenPvpDeck()).then((sess) => {
        pvpCreateBtn.disabled = false;
        pvpCodeDisplay.textContent = sess.code;
        pvpWaitStatus.textContent = '等待对手输入房间码加入...';
        pvpWaitingBox.hidden = false;
        pvpClient.connectStream(
          (upd) => {
            if (upd.status === 'playing' && upd.state) {
              if (!isOnlinePvp || !state) {
                enterOnlinePvpBattle(upd.state);
              } else {
                const isRematch = upd.state.nextVisualEventId < lastRenderedVisualId || (state.phase === 'game-over' && upd.state.phase !== 'game-over');
                if (isRematch) {
                  enterOnlinePvpBattle(upd.state);
                } else {
                  captureBoardPositions();
                  state = upd.state;
                  renderAll();
                }
              }
            }
          },
          (errMsg) => { pvpWaitStatus.textContent = errMsg; },
        );
      }).catch((err: unknown) => {
        pvpCreateBtn.disabled = false;
        pvpErrorMsg.textContent = `无法连接联机服务（${serverUrl}）：${err instanceof Error ? err.message : String(err)}`;
        pvpErrorMsg.hidden = false;
      });
      return;
    }

    if (action === 'pvp-join-room') {
      pvpErrorMsg.hidden = true;
      const serverUrl = pvpServerInput.value.trim() || defaultPvpServerUrl();
      const code = pvpCodeInput.value.trim().toUpperCase();
      if (code.length < 4) {
        pvpErrorMsg.textContent = '请输入 6 位房间码';
        pvpErrorMsg.hidden = false;
        return;
      }
      void pvpClient.joinRoom(serverUrl, code, getChosenPvpDeck()).then(({ state: initial }) => {
        if (initial) enterOnlinePvpBattle(initial);
        pvpClient.connectStream(
          (upd) => {
            if (upd.status === 'playing' && upd.state) {
              if (!isOnlinePvp || !state) {
                enterOnlinePvpBattle(upd.state);
              } else {
                const isRematch = upd.state.nextVisualEventId < lastRenderedVisualId || (state.phase === 'game-over' && upd.state.phase !== 'game-over');
                if (isRematch) {
                  enterOnlinePvpBattle(upd.state);
                } else {
                  captureBoardPositions();
                  state = upd.state;
                  renderAll();
                }
              }
            }
          },
          (errMsg) => { showToast(errMsg, true); },
        );
      }).catch((err: unknown) => {
        pvpErrorMsg.textContent = err instanceof Error ? err.message : String(err);
        pvpErrorMsg.hidden = false;
      });
    }
  }, { signal: ui.signal });

  // Battle screen clicks
  battleScreen.addEventListener('click', (event) => {
    if (!state || suppressNextClick) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const pickDiscardBtn = target.closest<HTMLButtonElement>('[data-pick-discard-uid]');
    if (pickDiscardBtn && state.pending?.kind === 'discard-creature-return') {
      const uid = pickDiscardBtn.getAttribute('data-pick-discard-uid')!;
      setModalOpen(discardModal, false);
      hideHoverPreview();
      dispatchAction('pending', uid);
      return;
    }

    const crateBtn = target.closest<HTMLButtonElement>('[data-crate-idx]');
    if (crateBtn) {
      const idx = Number(crateBtn.getAttribute('data-crate-idx'));
      const wave = Number(state.customState?.vaultWave ?? 1);
      captureBoardPositions();
      const res = crackVaultCrate(state, idx);
      if (res.ok) {
        lastCrackedJarKey = `${wave}:${idx}`;
        lastCrackedJarMsg = res.message;
        sfx.playDestroy();
        if (res.kind !== 'black') sfx.playAmberGain(0);
      } else {
        showToast(res.message, true);
      }
      renderAll();
      scheduleAiIfNeeded();
      return;
    }

    const bowlingBtn = target.closest<HTMLButtonElement>('[data-bowling-throw]');
    if (bowlingBtn && activeCampaign) {
      if (activeCampaign.bowlingTourStep !== null) {
        // Clicking the highlighted skill button during the spotlight tour advances smoothly
        const nextStep = activeCampaign.bowlingTourStep + 1;
        if (nextStep < BOWLING_TOUR_ORDER.length) {
          activeCampaign.bowlingTourStep = nextStep;
        } else {
          activeCampaign.bowlingTourStep = null;
          activeCampaign.bowlingTourCompleted = true;
        }
        renderAll();
        return;
      }
      const kind = bowlingBtn.getAttribute('data-bowling-throw') as BoulderThrowKind;
      activeCampaign.selectedBowlingThrow = activeCampaign.selectedBowlingThrow === kind ? null : kind;
      renderAll();
      return;
    }

    const bowlingAction = target.closest<HTMLElement>('[data-ui-action]')?.getAttribute('data-ui-action');
    if (activeCampaign && bowlingAction === 'bowling-tour-next') {
      if (activeCampaign.minecartTourStep !== null) {
        const cur = activeCampaign.minecartTourStep;
        if (cur + 1 < MINECART_TOUR_STEPS.length) {
          activeCampaign.minecartTourStep = cur + 1;
        } else {
          activeCampaign.minecartTourStep = null;
          activeCampaign.minecartTourCompleted = true;
        }
        renderAll();
        scheduleAiIfNeeded();
        return;
      }
      const cur = activeCampaign.bowlingTourStep ?? 0;
      if (cur + 1 < BOWLING_TOUR_ORDER.length) {
        activeCampaign.bowlingTourStep = cur + 1;
      } else {
        activeCampaign.bowlingTourStep = null;
        activeCampaign.bowlingTourCompleted = true;
      }
      renderAll();
      scheduleAiIfNeeded();
      return;
    }
    if (activeCampaign && bowlingAction === 'bowling-tour-skip') {
      if (activeCampaign.minecartTourStep !== null) {
        activeCampaign.minecartTourStep = null;
        activeCampaign.minecartTourCompleted = true;
        renderAll();
        scheduleAiIfNeeded();
        return;
      }
      activeCampaign.bowlingTourStep = null;
      activeCampaign.bowlingTourCompleted = true;
      renderAll();
      scheduleAiIfNeeded();
      return;
    }
    if (activeCampaign && bowlingAction === 'bowling-tour-replay') {
      activeCampaign.selectedBowlingThrow = null;
      activeCampaign.bowlingTourStep = 0;
      renderAll();
      return;
    }
    if (activeCampaign && bowlingAction === 'minecart-tour-replay') {
      activeCampaign.minecartTourStep = 0;
      renderAll();
      return;
    }

    const bargainBtn = target.closest<HTMLButtonElement>('[data-bargain-accept]');
    if (bargainBtn) {
      const accept = bargainBtn.getAttribute('data-bargain-accept') === 'true';
      captureBoardPositions();
      const res = resolveDevilBargain(state, accept);
      showToast(res.message, !res.ok);
      decisionHidden = false;
      renderAll();
      scheduleAiIfNeeded();
      return;
    }

    const uiAction = target.closest('[data-ui-action]')?.getAttribute('data-ui-action');
    if (uiAction === 'targeting-cancel') {
      dispatchAction('cancel-pending');
      return;
    }
    if (uiAction === 'vault-altar-done') {
      if (state.customState) {
        state.customState.vaultModalDismissed = true;
      }
      lastCrackedJarKey = '';
      lastCrackedJarMsg = '';
      setModalOpen(vaultModalEl, false);
      renderAll();
      return;
    }
    if (uiAction === 'vault-altar-open') {
      if (state.customState) {
        state.customState.vaultModalDismissed = false;
      }
      renderAll();
      return;
    }
    if (uiAction === 'tutorial-modal-ack') {
      if (activeTutorialModalKey) {
        acknowledgedTutorialModalKeys.add(activeTutorialModalKey);
      }
      if (activeTutorialModalIsManual) {
        advanceTutorialOnAction(state, 'manual');
      }
      setModalOpen(tutorialModalEl, false);
      renderAll();
      return;
    }
    if (uiAction === 'tutorial-modal-reopen') {
      if (activeTutorialModalKey) {
        acknowledgedTutorialModalKeys.delete(activeTutorialModalKey);
      }
      renderAll();
      return;
    }
    if (uiAction === 'tutorial-dismiss') {
      dismissTutorialBanner(state);
      setModalOpen(tutorialModalEl, false);
      renderAll();
      return;
    }
    if (uiAction === 'boss-banner-dismiss') {
      bossPhaseBannerEl.hidden = true;
      return;
    }
    if (uiAction === 'battle-speed-toggle') {
      const next: 1 | 2 = currentBattleSpeed === 2 ? 1 : 2;
      setBattleSpeed(next);
      syncSpeedBtn();
      showToast(next === 2 ? '已开启 2× 量子加速模式' : '已切换为 1× 常规速度');
      return;
    }
    if (uiAction === 'mg-last-stand-ready') {
      captureBoardPositions();
      const res = finishLastStandPrep(state);
      showToast(res.message, !res.ok);
      renderAll();
      scheduleAiIfNeeded();
      return;
    }
    if (uiAction === 'mg-puzzle-reset' && activeCampaign) {
      launchCampaignStage(activeCampaign.stage, activeCampaign.playerDeck, activeCampaign.onExit);
      showToast('⚡ 残局已瞬间重置！');
      return;
    }
    if (uiAction === 'battle-campaign-claim') {
      exitCampaignBattle(false);
      return;
    }
    if (uiAction === 'battle-campaign-return') {
      exitCampaignBattle(state.winner !== 'player');
      return;
    }
    if (uiAction === 'decision-hide') {
      const tutStep = getActiveTutorialStep(state);
      if (
        state.phase === 'choose-house' &&
        tutStep?.strictLock &&
        (tutStep.highlightAction === 'choose-house' || Boolean(tutStep.requiredHouse))
      ) {
        wiggleTutorialGuide(`请先按教学指引选择势力（${tutStep.bannerTitle}）！`);
        return;
      }
      decisionHidden = true;
      renderCenterDecision();
      updateTutorialCursor();
      return;
    }
    if (uiAction === 'decision-show') {
      decisionHidden = false;
      renderCenterDecision();
      updateTutorialCursor();
      return;
    }
    if (uiAction === 'open-rulebook') {
      setModalOpen(rulesModal, false);
      callbacks.openRulebook();
      return;
    }
    if (uiAction === 'battle-sfx-toggle') {
      sfx.toggleMute();
      syncSfxLabel();
      return;
    }
    if (uiAction === 'battle-rules') { setModalOpen(rulesModal, true); return; }
    if (uiAction === 'battle-modal-close') {
      setModalOpen(rulesModal, false);
      if (state.pending?.kind === 'discard-creature-return' && state.pending.optional) {
        setModalOpen(discardModal, false);
        hideHoverPreview();
        dispatchAction('cancel-pending');
      } else if (state.pending?.kind !== 'discard-creature-return') {
        setModalOpen(discardModal, false);
      }
      return;
    }
    if (uiAction === 'battle-view-player-discard') {
      openDiscardModal(
        `我方弃牌堆（${state.players.player.discard.length} 张）`,
        '按最近弃置顺序排列 · 悬停卡牌预览原图',
        state.players.player.discard,
        null,
      );
      return;
    }
    if (uiAction === 'battle-view-ai-discard') {
      openDiscardModal(
        `对手弃牌堆（${state.players.ai.discard.length} 张）`,
        '弃牌堆为双方公开信息 · 悬停卡牌预览原图',
        state.players.ai.discard,
        null,
      );
      return;
    }
    if (uiAction === 'battle-ai-decklist') { decklistModal.open(state.players.ai.deckRecord, '对手牌表'); return; }
    if (uiAction === 'battle-player-decklist') { decklistModal.open(state.players.player.deckRecord, '我方牌表'); return; }
    if (uiAction === 'battle-restart') {
      setModalOpen(exitConfirmModal, false);
      if (isOnlinePvp) dispatchAction('rematch');
      else if (activeCampaign) launchCampaignStage(activeCampaign.stage, activeCampaign.playerDeck, activeCampaign.onExit);
      else startMatch();
      return;
    }
    if (uiAction === 'battle-change-deck') {
      stopTimers();
      pvpClient.leave();
      activeCampaign = null;
      isOnlinePvp = false;
      setModalOpen(rulesModal, false);
      setModalOpen(discardModal, false);
      setModalOpen(gameoverModal, false);
      setModalOpen(exitConfirmModal, false);
      hideHoverPreview();
      renderSetupDecks();
      callbacks.showSetup();
      return;
    }
    const performBattleExit = () => {
      setModalOpen(exitConfirmModal, false);
      if (activeCampaign) {
        exitCampaignBattle(state?.winner !== 'player');
        return;
      }
      stopTimers();
      pvpClient.leave();
      isOnlinePvp = false;
      setModalOpen(rulesModal, false);
      setModalOpen(discardModal, false);
      setModalOpen(gameoverModal, false);
      hideHoverPreview();
      callbacks.showMenu();
    };
    if (uiAction === 'battle-exit') {
      // If the match already finished (gameover modal button), exit immediately without redundant confirmation
      if (state.phase === 'game-over') {
        performBattleExit();
        return;
      }
      hideHoverPreview();
      exitConfirmDescEl.textContent = activeCampaign
        ? `退出将放弃当前关卡「${activeCampaign.stage.id} · ${activeCampaign.stage.name}」的对战进度并返回世界星图。`
        : isOnlinePvp
          ? '退出将直接结束当前联机对局并返回主菜单。'
          : '退出将放弃当前对战进度并返回主菜单。';
      setModalOpen(exitConfirmModal, true);
      targetingSvgLayerEl.hidden = true;
      return;
    }
    if (uiAction === 'battle-exit-cancel') {
      setModalOpen(exitConfirmModal, false);
      if (isPendingTargetMode()) updatePendingTargetArrow();
      return;
    }
    if (uiAction === 'battle-exit-confirm') {
      performBattleExit();
      return;
    }
    if (uiAction === 'battle-end-turn') {
      if (state.activeSide === 'player' && state.phase === 'main' && !state.pending) {
        if (!checkTutorialLock({ kind: 'end-turn' })) return;
        selectedItem = null;
        hideHoverPreview();
        dispatchAction('end-turn');
      }
      return;
    }

    const cmdBtn = target.closest<HTMLButtonElement>('[data-battle-cmd]');
    if (cmdBtn) {
      const cmd = cmdBtn.getAttribute('data-battle-cmd') ?? '';
      const val = cmdBtn.getAttribute('data-battle-val') ?? '';
      if (cmd === 'choose-house') {
        if (!checkTutorialLock({ kind: 'choose-house', house: val as HouseId })) return;
      } else if (cmd === 'play-hand') {
        const cardNum = state.players.player.hand.find((c) => c.uid === val)?.card.number;
        if (!checkTutorialLock({ kind: 'play', cardNumber: cardNum })) return;
      } else if (cmd === 'discard-hand') {
        const cardNum = state.players.player.hand.find((c) => c.uid === val)?.card.number;
        if (!checkTutorialLock({ kind: 'discard', cardNumber: cardNum })) return;
      } else if (cmd === 'reap') {
        const cardNum = state.players.player.battleline.find((c) => c.uid === val)?.card.number;
        if (!checkTutorialLock({ kind: 'reap', cardNumber: cardNum })) return;
      } else if (cmd === 'fight') {
        const cardNum = state.players.player.battleline.find((c) => c.uid === val)?.card.number;
        if (!checkTutorialLock({ kind: 'fight', cardNumber: cardNum })) return;
      } else if (cmd === 'creature-action') {
        const cardNum = state.players.player.battleline.find((c) => c.uid === val)?.card.number;
        if (!checkTutorialLock({ kind: 'action', cardNumber: cardNum })) return;
      } else if (cmd === 'artifact-action') {
        const cardNum = state.players.player.artifacts.find((a) => a.uid === val)?.card.number;
        if (!checkTutorialLock({ kind: 'action', cardNumber: cardNum })) return;
      }
      hideHoverPreview();
      dispatchAction(cmd, val);
      return;
    }

    const handBtn = target.closest<HTMLButtonElement>('[data-hand-uid]');
    if (handBtn) {
      const uid = handBtn.getAttribute('data-hand-uid')!;
      if (state.pending?.kind === 'hand-archive' && state.pending.validHandUids?.includes(uid)) {
        hideHoverPreview();
        dispatchAction('pending', uid);
        return;
      }
      const inst = state.players.player.hand.find((c) => c.uid === uid);
      const tutStep = getActiveTutorialStep(state);
      if (tutStep?.strictLock && inst) {
        const playCheck = isTutorialActionAllowed(state, { kind: 'play', cardNumber: inst.card.number });
        const discCheck = isTutorialActionAllowed(state, { kind: 'discard', cardNumber: inst.card.number });
        if (!playCheck.allowed && !discCheck.allowed) {
          wiggleTutorialGuide(playCheck.reason ?? discCheck.reason);
          return;
        }
      }
      selectedItem = selectedItem?.kind === 'hand' && selectedItem.uid === uid ? null : { kind: 'hand', uid };
      renderAll();
      return;
    }

    const crBtn = target.closest<HTMLButtonElement>('[data-creature-uid]');
    if (crBtn) {
      const uid = crBtn.getAttribute('data-creature-uid')!;
      const side = (crBtn.getAttribute('data-side') as PlayerSide) ?? 'player';
      if (side === 'ai' && activeCampaign?.selectedBowlingThrow) {
        const aiIdx = state.players.ai.battleline.findIndex((c) => c.uid === uid);
        if (aiIdx >= 0) {
          const throwKind = activeCampaign.selectedBowlingThrow;
          activeCampaign.selectedBowlingThrow = null;
          captureBoardPositions();
          const res = useBoulderThrow(state, throwKind, aiIdx);
          showToast(res.message, !res.ok);
          renderAll();
          scheduleAiIfNeeded();
          return;
        }
      }
      if (state.pending && (state.pending.kind === 'fight-target' || state.pending.kind === 'creature-target' || state.pending.kind === 'permanent-target')) {
        if (state.pending.validCreatureUids?.includes(uid)) {
          const targetCr = state.players[side].battleline.find((c) => c.uid === uid);
          if (!checkTutorialLock({ kind: 'target-creature', cardNumber: targetCr?.card.number })) return;
          hideHoverPreview();
          dispatchAction('pending', uid);
          return;
        }
      }
      if (side === 'player') {
        const cr = state.players.player.battleline.find((c) => c.uid === uid);
        const tutStep = getActiveTutorialStep(state);
        if (tutStep?.strictLock && cr) {
          const reapCheck = isTutorialActionAllowed(state, { kind: 'reap', cardNumber: cr.card.number });
          const fightCheck = isTutorialActionAllowed(state, { kind: 'fight', cardNumber: cr.card.number });
          const actCheck = isTutorialActionAllowed(state, { kind: 'action', cardNumber: cr.card.number });
          if (!reapCheck.allowed && !fightCheck.allowed && !actCheck.allowed) {
            wiggleTutorialGuide(reapCheck.reason ?? fightCheck.reason ?? actCheck.reason);
            return;
          }
        }
        selectedItem = selectedItem?.kind === 'creature' && selectedItem.uid === uid ? null : { kind: 'creature', uid };
        renderAll();
      } else if (getActiveTutorialStep(state)?.strictLock) {
        wiggleTutorialGuide(`请先按教学指引操作（${getActiveTutorialStep(state)!.bannerTitle}）！`);
      }
      return;
    }

    const artBtn = target.closest<HTMLButtonElement>('[data-art-uid]');
    if (artBtn) {
      const uid = artBtn.getAttribute('data-art-uid')!;
      const side = (artBtn.getAttribute('data-side') as PlayerSide) ?? 'player';
      if ((state.pending?.kind === 'artifact-target' || state.pending?.kind === 'permanent-target') && state.pending.validArtifactUids?.includes(uid)) {
        hideHoverPreview();
        dispatchAction('pending', uid);
        return;
      }
      if (side === 'player') {
        const art = state.players.player.artifacts.find((a) => a.uid === uid);
        if (!checkTutorialLock({ kind: 'action', cardNumber: art?.card.number })) return;
        selectedItem = selectedItem?.kind === 'artifact' && selectedItem.uid === uid ? null : { kind: 'artifact', uid };
        renderAll();
      }
      return;
    }

    // Clicking empty battlefield clears card selection & action dock
    if (selectedItem) {
      selectedItem = null;
      renderAll();
    }
  }, { signal: ui.signal });

  // Floating card preview (above cards on board/hand, or to the left of right-side Battle Log card links!)
  const handleHoverPreview = (event: Event) => {
    if (!state || dragState?.active || attackDrag?.active) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const logLink = target.closest<HTMLElement>('[data-log-card-num]');
    if (logLink) {
      const card = CARD_BY_NUM.get(logLink.getAttribute('data-log-card-num')!);
      if (card) showHoverPreviewAbove(logLink, card, `${card.name}（${card.house} · ${card.type}）`, true);
      return;
    }
    const handBtn = target.closest<HTMLElement>('[data-hand-uid]');
    if (handBtn) {
      const inst = state.players.player.hand.find((c) => c.uid === handBtn.getAttribute('data-hand-uid'));
      if (inst) showHoverPreviewAbove(handBtn, inst.card);
      return;
    }
    const crBtn = target.closest<HTMLElement>('[data-creature-uid]');
    if (crBtn) {
      const side = (crBtn.getAttribute('data-side') as PlayerSide) ?? 'player';
      const cr = state.players[side].battleline.find((c) => c.uid === crBtn.getAttribute('data-creature-uid'));
      if (cr) {
        if (isCreatureFogHidden(state, side, cr)) {
          hideHoverPreview();
          return;
        }
        const pow = getCreaturePower(state, side, cr);
        const remHp = Math.max(0, pow - cr.damage);
        const arm = getRemainingArmor(state, side, cr);
        const upgradeCards = cr.upgrades.map((u) => ({
          card: u.card,
          label: `升级 · ${u.card.name}`,
        }));
        showHoverPreviewAbove(
          crBtn,
          cr.card,
          `攻 ${pow} · 血 ${remHp}${arm > 0 ? ` · 甲 ${arm}` : ''}${cr.capturedAmber > 0 ? ` · 抢占 ×${cr.capturedAmber}` : ''}${cr.upgrades.length > 0 ? ` · 升级 ×${cr.upgrades.length}` : ''}`,
          false,
          upgradeCards,
        );
      }
      return;
    }
    const artBtn = target.closest<HTMLElement>('[data-art-uid]');
    if (artBtn) {
      const side = (artBtn.getAttribute('data-side') as PlayerSide) ?? 'player';
      const art = state.players[side].artifacts.find((a) => a.uid === artBtn.getAttribute('data-art-uid'));
      if (art) {
        const stored = art.amberOnCard ?? 0;
        showHoverPreviewAbove(
          artBtn,
          art.card,
          `${art.exhausted ? '神器 · 已横置' : '神器 · 已重整'}${stored > 0 ? ` · 存珀 ×${stored}（可用于熔铸）` : ''}`,
        );
      }
      return;
    }
    const arcRow = target.closest<HTMLElement>('[data-archive-card]');
    if (arcRow) {
      const card = CARD_BY_NUM.get(arcRow.getAttribute('data-archive-card')!);
      if (card) showHoverPreviewAbove(arcRow, card, `归档卡牌 · ${card.name}`);
      return;
    }
    const discBtn = target.closest<HTMLElement>('[data-discard-card-num]');
    if (discBtn) {
      const card = CARD_BY_NUM.get(discBtn.getAttribute('data-discard-card-num')!);
      if (card) showHoverPreviewAbove(discBtn, card, `弃牌堆 · ${card.name}`);
      return;
    }
    hideHoverPreview();
  };

  const handleHudTipHover = (event: Event) => {
    const t = event.target as Element | null;
    if (!t) {
      hideBattleHudTip();
      return;
    }
    const goalsEl = t.closest<HTMLElement>('[data-ui-part="battle-star-goals"]');
    if (goalsEl && !goalsEl.hidden) {
      showBattleStarGoalsTip(goalsEl);
      return;
    }
    const tempPill = t.closest<HTMLElement>('.temp-status-pill[data-hud-tip-title]');
    if (tempPill) {
      const isPlayer = tempPill.getAttribute('data-status-side') === 'player';
      showBattleBuffTip(tempPill, isPlayer ? 'above' : 'below');
      return;
    }
    const playerPill = t.closest<HTMLElement>('.player-buff-pill[data-hud-tip-title]');
    if (playerPill) {
      showBattleBuffTip(playerPill, 'above');
      return;
    }
    const bossPill = t.closest<HTMLElement>('.boss-trait-pill[data-hud-tip-title]');
    if (bossPill) {
      showBattleBuffTip(bossPill, 'below');
      return;
    }
    const mgTipEl = t.closest<HTMLElement>('.minecart-widget [data-hud-tip-title]');
    if (mgTipEl && activeCampaign?.minecartTourStep === null) {
      showBattleBuffTip(mgTipEl, 'below');
      return;
    }
    hideBattleHudTip();
  };

  battleScreen.addEventListener('mouseover', handleHoverPreview, { signal: ui.signal });
  battleScreen.addEventListener('pointerover', handleHoverPreview, { signal: ui.signal });
  battleScreen.addEventListener('pointerover', handleHudTipHover, { signal: ui.signal });
  battleScreen.addEventListener('mouseleave', () => {
    hideHoverPreview();
    hideBattleHudTip();
  }, { signal: ui.signal });

  ui.signal.addEventListener('abort', () => { stopTimers(); pvpClient.leave(); }, { once: true });

  return {
    openSetup(preselectPlayerDeckId?: string) {
      stopTimers();
      pvpClient.leave();
      activeCampaign = null;
      isOnlinePvp = false;
      hideHoverPreview();
      if (preselectPlayerDeckId) selectedPlayerDeckId = preselectPlayerDeckId;
      renderSetupDecks();
      callbacks.showSetup();
    },
    openPvpLobby() {
      stopTimers();
      pvpClient.leave();
      activeCampaign = null;
      isOnlinePvp = false;
      pvpWaitingBox.hidden = true;
      pvpErrorMsg.hidden = true;
      pvpCodeInput.value = '';
      renderPvpDecks();
      callbacks.showPvpLobby();
    },
    startCampaignStage(stage, playerDeck, onExit) {
      launchCampaignStage(stage, playerDeck, onExit);
    },
    dispose() {
      stopTimers();
      pvpClient.leave();
    },
  };
}
