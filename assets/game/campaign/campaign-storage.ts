import type { HouseId } from '../../shared/keyforge-cards.ts';
import type {
  CampaignChapterId,
  CampaignSaveState,
  ChapterMeta,
  HousePod,
  RelicDef,
  StageClearRecord,
  StageConfig,
  SystemUnlockId,
} from '../../shared/campaign-contracts.ts';
import {
  LOGOS_TIME_BUNDLE,
  PLAYABLE_HOUSE_POOL,
  SANCTUM_HORSEMEN_BUNDLE,
  validateHousePod,
  type ArchonDeck,
} from '../decks.ts';
import { CAMPAIGN_PODS, getPodById } from './campaign-pods.ts';
import { getRelicById } from './campaign-relics.ts';

const STORAGE_KEY = 'crownforge:campaign:v1';

export const VAULT_CRATE_PRICE = 60;

/** Canonical 8-chapter campaign order: 7 Houses ascending + Chapter 8 Central Forgespire. */
export const CHAPTER_META: readonly ChapterMeta[] = [
  {
    id: 1,
    houseId: 'untamed',
    name: '第一章 · 翡翠林海',
    biomeName: '狂兽密林盆地',
    tagline: '巨熊苏醒 · 琥珀初鸣',
    accentColor: '#9463c9',
    elevationTier: 0,
  },
  {
    id: 2,
    houseId: 'brobnar',
    name: '第二章 · 碎岩熔谷',
    biomeName: '蛮族火山峭壁',
    tagline: '三势合流 · 战歌裂空',
    accentColor: '#d94b2b',
    elevationTier: 1,
  },
  {
    id: 3,
    houseId: 'shadows',
    name: '第三章 · 雾港黑市',
    biomeName: '暗影迷雾回廊',
    tagline: '秘境试炼 · 窃珀无声',
    accentColor: '#d9a236',
    elevationTier: 2,
  },
  {
    id: 4,
    houseId: 'logos',
    name: '第四章 · 量子学院',
    biomeName: '逻机齿轮高塔',
    tagline: '归档演算 · 时空悖论',
    accentColor: '#38b6d4',
    elevationTier: 3,
  },
  {
    id: 5,
    houseId: 'mars',
    name: '第五章 · 赤星停泊港',
    biomeName: '火星晶巢高地',
    tagline: '射线齐射 · 蜂城共振',
    accentColor: '#5db84b',
    elevationTier: 4,
  },
  {
    id: 6,
    houseId: 'dis',
    name: '第六章 · 冥火断崖',
    biomeName: '冥府黑铁裂谷',
    tagline: '枷锁试炼 · 圣物觉醒',
    accentColor: '#c93b76',
    elevationTier: 5,
  },
  {
    id: 7,
    houseId: 'sanctum',
    name: '第七章 · 云端圣殿',
    biomeName: '圣堂浮空光桥',
    tagline: '圣盾列阵 · 天启降临',
    accentColor: '#4588e0',
    elevationTier: 6,
  },
  {
    id: 8,
    houseId: 'spire',
    name: '第八章 · 中央熔炉尖塔',
    biomeName: '原初王冠圣峰',
    tagline: '七势归心 · 熔铸真冠',
    accentColor: '#f5c542',
    elevationTier: 7,
  },
];

const CHAPTER_HOUSE_MAP: Readonly<Partial<Record<CampaignChapterId, HouseId>>> = {
  1: 'untamed',
  2: 'brobnar',
  3: 'shadows',
  4: 'logos',
  5: 'mars',
  6: 'dis',
  7: 'sanctum',
};

const BUNDLE_CARD_SET = new Set<string>([
  ...LOGOS_TIME_BUNDLE,
  ...SANCTUM_HORSEMEN_BUNDLE,
]);

export function createDefaultCampaignSave(): CampaignSaveState {
  return {
    version: 1,
    crystalAmber: 0,
    clearedStages: {},
    unlockedPodIds: ['pod-logos-scout'],
    customPodCards: {},
    ownedBonusCards: [],
    ownedRelicIds: [],
    equippedRelicIds: [],
    awakenedRelicId: null,
    unlockedSystems: [],
    activeLoadoutPodIds: ['pod-logos-scout'],
    loreStamps: [],
    battleSpeed: 1,
  };
}

function isStringArray(val: unknown): val is string[] {
  return Array.isArray(val) && val.every((x) => typeof x === 'string');
}

export function loadCampaignSave(): CampaignSaveState {
  const base = createDefaultCampaignSave();
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<CampaignSaveState> | null;
    if (!parsed || typeof parsed !== 'object') return base;

    const clearedStages: Record<string, StageClearRecord> = {};
    if (parsed.clearedStages && typeof parsed.clearedStages === 'object') {
      for (const [k, v] of Object.entries(parsed.clearedStages)) {
        if (v && typeof v === 'object') {
          const stars = v.stars === 3 ? 3 : v.stars === 2 ? 2 : 1;
          clearedStages[k] = {
            stars,
            bestTurns: typeof v.bestTurns === 'number' && v.bestTurns > 0 ? v.bestTurns : 1,
            clears: typeof v.clears === 'number' && v.clears > 0 ? v.clears : 1,
          };
        }
      }
    }

    const unlockedPodIds = isStringArray(parsed.unlockedPodIds) ? [...new Set(parsed.unlockedPodIds)] : [...base.unlockedPodIds];
    if (!unlockedPodIds.includes('pod-logos-scout')) unlockedPodIds.unshift('pod-logos-scout');

    const customPodCards: Record<string, string[]> = {};
    if (parsed.customPodCards && typeof parsed.customPodCards === 'object') {
      for (const [podId, cards] of Object.entries(parsed.customPodCards)) {
        if (isStringArray(cards)) customPodCards[podId] = [...cards];
      }
    }

    const activeLoadoutPodIds = isStringArray(parsed.activeLoadoutPodIds) && parsed.activeLoadoutPodIds.length > 0
      ? [...parsed.activeLoadoutPodIds]
      : ['pod-logos-scout'];

    return {
      version: 1,
      crystalAmber: typeof parsed.crystalAmber === 'number' && Number.isFinite(parsed.crystalAmber)
        ? Math.max(0, Math.floor(parsed.crystalAmber))
        : 0,
      clearedStages,
      unlockedPodIds,
      customPodCards,
      ownedBonusCards: isStringArray(parsed.ownedBonusCards) ? [...parsed.ownedBonusCards] : [],
      ownedRelicIds: isStringArray(parsed.ownedRelicIds) ? [...new Set(parsed.ownedRelicIds)] : [],
      equippedRelicIds: isStringArray(parsed.equippedRelicIds) ? [...new Set(parsed.equippedRelicIds)] : [],
      awakenedRelicId: typeof parsed.awakenedRelicId === 'string' ? parsed.awakenedRelicId : null,
      unlockedSystems: isStringArray(parsed.unlockedSystems)
        ? ([...new Set(parsed.unlockedSystems)] as SystemUnlockId[])
        : [],
      activeLoadoutPodIds,
      loreStamps: isStringArray(parsed.loreStamps) ? [...new Set(parsed.loreStamps)] : [],
      battleSpeed: parsed.battleSpeed === 2 ? 2 : 1,
    };
  } catch {
    return base;
  }
}

export function saveCampaignSave(save: CampaignSaveState): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch {
    // Ignore storage quota / private-mode restrictions
  }
}

export function resetCampaignSave(): CampaignSaveState {
  const fresh = createDefaultCampaignSave();
  saveCampaignSave(fresh);
  return fresh;
}

export function getMaxRelicSlots(save: CampaignSaveState): number {
  if (save.unlockedSystems.includes('relic-slot-3')) return 3;
  if (save.unlockedSystems.includes('relic-slot-2')) return 2;
  if (save.unlockedSystems.includes('amber-workshop')) return 1;
  return 0;
}

export function isStageUnlocked(
  save: CampaignSaveState,
  stage: StageConfig,
  allStages?: readonly StageConfig[],
): boolean {
  if (stage.prereqStageId === null) return true;
  if (Boolean(save.clearedStages[stage.id])) return true;
  if (Boolean(save.clearedStages[stage.prereqStageId])) return true;
  if (allStages && !allStages.some((s) => s.id === stage.prereqStageId)) {
    return true;
  }
  return false;
}

export interface StageClearResult {
  readonly save: CampaignSaveState;
  readonly isFirstClear: boolean;
  readonly earnedAmber: number;
  readonly stars: 1 | 2 | 3;
  readonly newlyUnlockedPodId: string | null;
  readonly newlyUnlockedSystem: SystemUnlockId | null;
}

function computeStars(
  stage: StageConfig,
  turns: number,
  playerCrowns: number,
  aiCrowns: number,
): 1 | 2 | 3 {
  if (stage.kind === 'puzzle') {
    const limit = stage.matchConfig.initialSetup?.turnLimit ?? 1;
    return turns <= limit ? 3 : 2;
  }
  const targetCrowns = stage.matchConfig.crownsToWin?.player ?? 3;
  if (playerCrowns >= targetCrowns && aiCrowns <= 0) return 3;
  if (turns <= 6 && aiCrowns <= 1) return 3;
  if (aiCrowns <= 1) return 2;
  return 1;
}

/** Auto-expands active loadout up to 3 distinct houses as early pods are unlocked. */
function tryAutoExpandLoadout(save: CampaignSaveState, newPodId: string): void {
  if (save.activeLoadoutPodIds.length >= 3) return;
  if (save.activeLoadoutPodIds.includes(newPodId)) return;
  const newPod = getPodById(newPodId);
  const existingHouses = new Set<HouseId>();
  for (const id of save.activeLoadoutPodIds) {
    try {
      existingHouses.add(getPodById(id).houseId);
    } catch {
      // ignore invalid legacy pod id
    }
  }
  if (!existingHouses.has(newPod.houseId)) {
    save.activeLoadoutPodIds.push(newPod.id);
  }
}

export function recordStageClear(
  stage: StageConfig,
  turns: number,
  playerCrowns: number,
  aiCrowns: number,
): StageClearResult {
  const save = loadCampaignSave();
  const prev = save.clearedStages[stage.id];
  const isFirstClear = !prev;
  const safeTurns = Math.max(1, Math.floor(turns));
  const stars = computeStars(stage, safeTurns, playerCrowns, aiCrowns);

  save.clearedStages[stage.id] = {
    stars: prev ? (Math.max(prev.stars, stars) as 1 | 2 | 3) : stars,
    bestTurns: prev ? Math.min(prev.bestTurns, safeTurns) : safeTurns,
    clears: (prev?.clears ?? 0) + 1,
  };

  const earnedAmber = isFirstClear ? stage.firstRewardAmber : stage.repeatRewardAmber;
  save.crystalAmber += earnedAmber;

  let newlyUnlockedPodId: string | null = null;
  if (stage.unlockPodId && !save.unlockedPodIds.includes(stage.unlockPodId)) {
    save.unlockedPodIds.push(stage.unlockPodId);
    newlyUnlockedPodId = stage.unlockPodId;
    tryAutoExpandLoadout(save, stage.unlockPodId);
  }

  let newlyUnlockedSystem: SystemUnlockId | null = null;
  if (stage.unlockSystem && !save.unlockedSystems.includes(stage.unlockSystem)) {
    save.unlockedSystems.push(stage.unlockSystem);
    newlyUnlockedSystem = stage.unlockSystem;
  }

  if ((stage.indexInChapter === 3 || stage.indexInChapter === 7 || stage.chapter === 8) && !save.loreStamps.includes(stage.id)) {
    save.loreStamps.push(stage.id);
  }

  saveCampaignSave(save);
  return {
    save,
    isFirstClear,
    earnedAmber,
    stars,
    newlyUnlockedPodId,
    newlyUnlockedSystem,
  };
}

export interface PurchasePodResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly pod?: HousePod;
  readonly save: CampaignSaveState;
}

export function buyPod(podId: string): PurchasePodResult {
  const save = loadCampaignSave();
  let pod: HousePod;
  try {
    pod = getPodById(podId);
  } catch {
    return { ok: false, reason: '未找到指定势力舱', save };
  }
  if (save.unlockedPodIds.includes(pod.id)) {
    return { ok: false, reason: '已拥有该势力舱', pod, save };
  }
  const price = pod.shopPrice;
  if (price === undefined || price <= 0) {
    return { ok: false, reason: '该势力舱仅可通过主线关卡解锁', pod, save };
  }
  if (save.crystalAmber < price) {
    return { ok: false, reason: `晶珀不足（需要 ${price}，当前 ${save.crystalAmber}）`, pod, save };
  }
  save.crystalAmber -= price;
  save.unlockedPodIds.push(pod.id);
  tryAutoExpandLoadout(save, pod.id);
  saveCampaignSave(save);
  return { ok: true, pod, save };
}

export interface PurchaseRelicResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly relic?: RelicDef;
  readonly save: CampaignSaveState;
}

export function buyRelic(relicId: string): PurchaseRelicResult {
  const save = loadCampaignSave();
  let relic: RelicDef;
  try {
    relic = getRelicById(relicId);
  } catch {
    return { ok: false, reason: '未找到指定圣物', save };
  }
  if (save.ownedRelicIds.includes(relic.id)) {
    return { ok: false, reason: '已拥有该圣物', relic, save };
  }
  if (save.crystalAmber < relic.price) {
    return { ok: false, reason: `晶珀不足（需要 ${relic.price}，当前 ${save.crystalAmber}）`, relic, save };
  }
  save.crystalAmber -= relic.price;
  save.ownedRelicIds.push(relic.id);
  if (save.equippedRelicIds.length < getMaxRelicSlots(save) && !save.equippedRelicIds.includes(relic.id)) {
    save.equippedRelicIds.push(relic.id);
  }
  saveCampaignSave(save);
  return { ok: true, relic, save };
}

export interface ToggleRelicResult {
  readonly ok: boolean;
  readonly equipped?: boolean;
  readonly reason?: string;
  readonly save: CampaignSaveState;
}

export function toggleEquipRelic(relicId: string): ToggleRelicResult {
  const save = loadCampaignSave();
  if (!save.ownedRelicIds.includes(relicId)) {
    return { ok: false, reason: '尚未拥有该圣物', save };
  }
  const existingIdx = save.equippedRelicIds.indexOf(relicId);
  if (existingIdx >= 0) {
    save.equippedRelicIds.splice(existingIdx, 1);
    saveCampaignSave(save);
    return { ok: true, equipped: false, save };
  }
  const maxSlots = getMaxRelicSlots(save);
  if (maxSlots <= 0) {
    return { ok: false, reason: '通关 2-3 开启蝰蜳琥珀工坊后解锁圣物槽位', save };
  }
  if (save.equippedRelicIds.length >= maxSlots) {
    return { ok: false, reason: `圣物槽位已满（上限 ${maxSlots} 个）`, save };
  }
  save.equippedRelicIds.push(relicId);
  saveCampaignSave(save);
  return { ok: true, equipped: true, save };
}

export interface AwakenRelicResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly save: CampaignSaveState;
}

export function setAwakenedRelic(relicId: string | null): AwakenRelicResult {
  const save = loadCampaignSave();
  if (relicId === null) {
    save.awakenedRelicId = null;
    saveCampaignSave(save);
    return { ok: true, save };
  }
  if (!save.unlockedSystems.includes('relic-awaken')) {
    return { ok: false, reason: '通关 6-3 后解锁圣物觉醒铭刻', save };
  }
  if (!save.ownedRelicIds.includes(relicId)) {
    return { ok: false, reason: '尚未拥有该圣物', save };
  }
  save.awakenedRelicId = relicId;
  saveCampaignSave(save);
  return { ok: true, save };
}

export interface SetLoadoutResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly save: CampaignSaveState;
}

export function setActiveLoadoutPods(podIds: readonly string[]): SetLoadoutResult {
  const save = loadCampaignSave();
  if (podIds.length === 0 || podIds.length > 3) {
    return { ok: false, reason: '编组必须包含 1 至 3 个势力舱', save };
  }
  const seenHouses = new Set<HouseId>();
  const validatedIds: string[] = [];
  for (const id of podIds) {
    if (!save.unlockedPodIds.includes(id)) {
      return { ok: false, reason: `尚未解锁势力舱：${id}`, save };
    }
    let pod: HousePod;
    try {
      pod = getPodById(id);
    } catch {
      return { ok: false, reason: `未知势力舱：${id}`, save };
    }
    if (seenHouses.has(pod.houseId)) {
      return { ok: false, reason: '同一次编组不能包含重复势力的势力舱', save };
    }
    seenHouses.add(pod.houseId);
    validatedIds.push(pod.id);
  }
  save.activeLoadoutPodIds = validatedIds;
  saveCampaignSave(save);
  return { ok: true, save };
}

function getUnlockedHousesForVault(save: CampaignSaveState): HouseId[] {
  const houses = new Set<HouseId>(['logos', 'untamed']);
  // Infer unlocked chapters from cleared stages and unlocked pods
  for (const stageId of Object.keys(save.clearedStages)) {
    const ch = Number(stageId.split('-')[0]) as CampaignChapterId;
    const h = CHAPTER_HOUSE_MAP[ch];
    if (h) houses.add(h);
    // Clearing X-7 unlocks chapter X+1
    if (stageId.endsWith('-7')) {
      const nextH = CHAPTER_HOUSE_MAP[(ch + 1) as CampaignChapterId];
      if (nextH) houses.add(nextH);
    }
  }
  for (const podId of save.unlockedPodIds) {
    try {
      houses.add(getPodById(podId).houseId);
    } catch {
      // ignore
    }
  }
  return [...houses];
}

export interface VaultCrateResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly cards: readonly string[];
  readonly save: CampaignSaveState;
}

/** Spends 60 crystalAmber to open a Vault Crate granting 3 random bonus cards from unlocked chapters. */
export function buyVaultCrate(): VaultCrateResult {
  const save = loadCampaignSave();
  if (save.crystalAmber < VAULT_CRATE_PRICE) {
    return {
      ok: false,
      reason: `晶珀不足（开启秘库盲匣需要 ${VAULT_CRATE_PRICE}，当前 ${save.crystalAmber}）`,
      cards: [],
      save,
    };
  }
  const unlockedHouses = getUnlockedHousesForVault(save);
  const pool: string[] = [];
  for (const h of unlockedHouses) {
    for (const num of PLAYABLE_HOUSE_POOL[h]) {
      if (!BUNDLE_CARD_SET.has(num)) pool.push(num);
    }
  }
  const granted: string[] = [];
  for (let i = 0; i < 3; i++) {
    const pick = pool[Math.floor(Math.random() * pool.length)];
    if (pick) granted.push(pick);
  }
  save.crystalAmber -= VAULT_CRATE_PRICE;
  save.ownedBonusCards.push(...granted);
  saveCampaignSave(save);
  return { ok: true, cards: granted, save };
}

export interface SaveCustomPodResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly save: CampaignSaveState;
}

export function saveCustomPodCards(podId: string, cards: readonly string[]): SaveCustomPodResult {
  const save = loadCampaignSave();
  let pod: HousePod;
  try {
    pod = getPodById(podId);
  } catch {
    return { ok: false, errors: [`未知势力舱：${podId}`], save };
  }
  const check = validateHousePod(pod.houseId, cards);
  if (!check.ok) {
    return { ok: false, errors: check.errors, save };
  }
  save.customPodCards[pod.id] = [...cards].sort();
  saveCampaignSave(save);
  return { ok: true, errors: [], save };
}

function resolvePodCards(save: CampaignSaveState, pod: HousePod, allowCustom: boolean): readonly string[] {
  if (!allowCustom) return pod.cards;
  const custom = save.customPodCards[pod.id];
  if (custom && custom.length === 12) {
    const check = validateHousePod(pod.houseId, custom);
    if (check.ok) return custom;
  }
  return pod.cards;
}

/**
 * Builds a valid 1-, 2-, or 3-house ArchonDeck for a campaign stage based on `stage.playerDeckMode`
 * and any custom pod tuning overrides saved by the player.
 */
export function buildPlayerArchonDeckForStage(save: CampaignSaveState, stage: StageConfig): ArchonDeck {
  const hasDeterministicSetup = Boolean(stage.matchConfig.initialSetup?.player);
  const allowCustom = stage.playerDeckMode === 'pod-assembly' && !hasDeterministicSetup;

  const selectedPods: HousePod[] = [];

  if (stage.playerDeckMode !== 'pod-assembly' && stage.fixedPlayerPods && stage.fixedPlayerPods.length > 0) {
    for (const id of stage.fixedPlayerPods) {
      selectedPods.push(getPodById(id));
    }
  } else {
    const usedHouses = new Set<HouseId>();
    const addIfDistinct = (podId: string): void => {
      if (selectedPods.length >= 3) return;
      try {
        const pod = getPodById(podId);
        if (!usedHouses.has(pod.houseId)) {
          usedHouses.add(pod.houseId);
          selectedPods.push(pod);
        }
      } catch {
        // skip unknown id
      }
    };

    for (const id of save.activeLoadoutPodIds) addIfDistinct(id);
    for (const id of save.unlockedPodIds) addIfDistinct(id);
    // Fallback defaults if jumping into a 3-house stage with an unprogressed save
    for (const fallbackId of ['pod-logos-scout', 'pod-untamed-bear', 'pod-brobnar-warsong']) {
      addIfDistinct(fallbackId);
    }
    if (selectedPods.length < 3) {
      for (const pod of CAMPAIGN_PODS) addIfDistinct(pod.id);
    }
  }

  const houses: HouseId[] = [];
  const cards: string[] = [];
  for (const pod of selectedPods) {
    if (!houses.includes(pod.houseId)) houses.push(pod.houseId);
    cards.push(...resolvePodCards(save, pod, allowCustom));
  }

  const name = selectedPods.length === 1
    ? selectedPods[0]!.name
    : selectedPods.map((p) => p.name.split(' · ')[0]).join(' / ');
  const subtitle = selectedPods.map((p) => p.name.split(' · ')[1] ?? p.name).join(' · ');

  return {
    id: `campaign-${stage.id}`,
    name,
    subtitle,
    // Supports 1-, 2-, or 3-house campaign decks while staying compatible with tuple & widened ArchonDeck types
    houses: houses as unknown as ArchonDeck['houses'],
    cards,
    source: stage.playerDeckMode === 'pod-assembly' ? 'custom' : 'preset',
    favorite: false,
  };
}

export function setBattleSpeed(speed: 1 | 2): CampaignSaveState {
  const save = loadCampaignSave();
  save.battleSpeed = speed === 2 ? 2 : 1;
  saveCampaignSave(save);
  return save;
}
