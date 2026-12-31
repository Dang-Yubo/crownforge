import { KEYFORGE_CARDS, type HouseId } from '../../shared/keyforge-cards.ts';
import { cardTier, type CardTier } from '../../shared/card-rarity.ts';
import { CARD_COPY_LIMIT, cardCopyLimit, getCardBundle } from '../../shared/card-bundles.ts';
import type {
  BattleMatchStats,
  CampaignChapterId,
  CampaignSaveState,
  ChapterMeta,
  ChapterStarChestDef,
  HousePod,
  PendingVaultCrate,
  RelicDef,
  StageClearRecord,
  StageConfig,
  StageStarObjective,
  StarMilestoneDef,
  StarObjectiveRule,
  SystemUnlockId,
} from '../../shared/campaign-contracts.ts';
import { PLAYABLE_HOUSE_POOL, validateHousePod, type ArchonDeck } from '../decks.ts';
import { CAMPAIGN_PODS, getPodById } from './campaign-pods.ts';
import { getRelicAwakenPrice, getRelicById } from './campaign-relics.ts';
import { addOwnedBonusCard, getOwnedCardCounts, grantPod, migrateCollection, overflowValue } from './collection.ts';
export { getOwnedCardCount, getOwnedCardCounts } from './collection.ts';

const STORAGE_KEY = 'crownforge:campaign:v1';

export const VAULT_CRATE_PRICE = 50;
export const VAULT_CRATE_SIZE = 5;
export const VAULT_PICK_COUNT = 3;
export const MAX_OWNED_CARD_COPIES = CARD_COPY_LIMIT;
export const VAULT_EPIC_PITY_LIMIT = 10;
export const MAX_MAIN_CAMPAIGN_STARS = 156; // 52 stages × 3 stars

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

/** 10-Tier Star Road Milestones (0 -> 156 ★). */
export const STAR_MILESTONES: readonly StarMilestoneDef[] = [
  {
    id: 'ms-8',
    requiredStars: 8,
    title: '初鸣行者',
    subtitle: '林海初捷 · 先遣补给',
    rewardAmber: 40,
    grantCards: ['350', '360', '144'],
  },
  {
    id: 'ms-18',
    requiredStars: 18,
    title: '翡翠挚友',
    subtitle: '免费获赠圣物「巨熊露瓶」',
    rewardAmber: 50,
    grantRelicId: 'relic-bear-flute-charm',
    relicFallbackAmber: 150,
  },
  {
    id: 'ms-32',
    requiredStars: 32,
    title: '碎岩战狂',
    subtitle: '获赠狂兽 / 蛮族精选秘藏单卡 ×3',
    rewardAmber: 70,
    grantCards: ['009', '033', '347'],
  },
  {
    id: 'ms-48',
    requiredStars: 48,
    title: '雾港潜影',
    subtitle: '免费获赠圣物「走私账本」+ 随机单卡 ×3',
    rewardAmber: 80,
    grantRelicId: 'relic-smuggler-ledger',
    relicFallbackAmber: 220,
    randomVaultDraws: 3,
  },
  {
    id: 'ms-65',
    requiredStars: 65,
    title: '量子先驱',
    subtitle: '获赠逻机核心秘藏单卡 ×3',
    rewardAmber: 100,
    grantCards: ['115', '117', '154'],
  },
  {
    id: 'ms-85',
    requiredStars: 85,
    title: '星轨破壁者',
    subtitle: '免费获赠圣物「赤星稳压器」（首生物重整入场）',
    rewardAmber: 120,
    grantRelicId: 'relic-mars-stabilizer',
    relicFallbackAmber: 250,
  },
  {
    id: 'ms-105',
    requiredStars: 105,
    title: '深渊断链者',
    subtitle: '开启终章尖塔星门 · 随机单卡 ×6',
    rewardAmber: 140,
    randomVaultDraws: 6,
  },
  {
    id: 'ms-125',
    requiredStars: 125,
    title: '圣堂赎罪人',
    subtitle: '获赠「原初共鸣印」+ 开启【双圣物同时觉醒】特权！',
    rewardAmber: 160,
    grantRelicId: 'relic-sovereign-seal',
    relicFallbackAmber: 360,
    unlockDualRelicAwaken: true,
  },
  {
    id: 'ms-140',
    requiredStars: 140,
    title: '七势统御者',
    subtitle: '免费直领传奇「圣堂 · 天启四骑舱」（已拥有则折算晶珀）',
    rewardAmber: 200,
    grantPodId: 'pod-sanctum-horsemen',
    podFallbackAmber: 460,
  },
  {
    id: 'ms-156',
    requiredStars: 156,
    title: '万象真冠宗师',
    subtitle: '全 52 关三星大满贯 · 解锁全图鉴秘藏金标与宗师礼金',
    rewardAmber: 290,
    unlockSandboxTuner: true,
  },
];

/** Per-chapter Full-Star (3★ × all stages in chapter) bonus chests. */
export const CHAPTER_STAR_CHESTS: readonly ChapterStarChestDef[] = [
  { chapter: 1, requiredChapterStars: 21, title: '翡翠林海 · 满星秘匣', rewardAmber: 300, grantCards: ['347', '349', '362'] },
  { chapter: 2, requiredChapterStars: 21, title: '碎岩熔谷 · 满星秘匣', rewardAmber: 300, grantCards: ['037', '038', '051'] },
  { chapter: 3, requiredChapterStars: 21, title: '雾港黑市 · 满星秘匣', rewardAmber: 300, grantCards: ['273', '302', '307'] },
  { chapter: 4, requiredChapterStars: 21, title: '量子学院 · 满星秘匣', rewardAmber: 300, grantCards: ['115', '146', '159'] },
  { chapter: 5, requiredChapterStars: 21, title: '赤星停泊港 · 满星秘匣', rewardAmber: 300, grantCards: ['166', '182', '206'] },
  { chapter: 6, requiredChapterStars: 21, title: '冥火断崖 · 满星秘匣', rewardAmber: 300, grantCards: ['066', '087', '093'] },
  { chapter: 7, requiredChapterStars: 21, title: '云端圣殿 · 满星秘匣', rewardAmber: 300, grantCards: ['230', '231', '261'] },
  { chapter: 8, requiredChapterStars: 9, title: '熔炉尖塔 · 宗师秘匣', rewardAmber: 300, grantCards: ['131', '289', '325'] },
];

const CARD_BY_NUMBER = new Map(KEYFORGE_CARDS.map((card) => [card.number, card]));
const CARD_NUMBERS = new Set(CARD_BY_NUMBER.keys());

function normalizeVaultEpicPity(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(VAULT_EPIC_PITY_LIMIT - 1, Math.floor(value)));
}

export function getVaultEpicPity(save: CampaignSaveState): number {
  return normalizeVaultEpicPity(save.vaultEpicPity);
}

function addDiscoveries(save: CampaignSaveState, numbers: Iterable<string>): boolean {
  const seen = new Set(save.seenCardNumbers);
  const before = seen.size;
  for (const n of numbers) if (CARD_NUMBERS.has(n)) seen.add(n);
  if (seen.size === before) return false;
  save.seenCardNumbers = [...seen];
  return true;
}

/** Recover ownership from pre-discovery saves without revealing unplayed presets or locked pods. */
export function getDiscoveredCards(save: CampaignSaveState, decks: readonly ArchonDeck[] = []): Set<string> {
  const seen = new Set(save.seenCardNumbers);
  const include = (numbers: readonly string[]) => {
    for (const n of numbers) if (CARD_NUMBERS.has(n)) seen.add(n);
  };
  include(save.ownedBonusCards);
  include(save.pendingVaultCrate?.revealed ?? []);
  for (const pod of CAMPAIGN_PODS) {
    if (!save.unlockedPodIds.includes(pod.id)) continue;
    include(pod.cards);
    include(save.customPodCards[pod.id] ?? []);
  }
  for (const deck of decks) {
    if (deck.source !== 'preset' && Array.isArray(deck.cards)) include(deck.cards);
  }
  return seen;
}

export function recordSeenCards(numbers: Iterable<string>): void {
  const save = loadCampaignSave();
  if (addDiscoveries(save, numbers)) saveCampaignSave(save);
}

function readPendingVaultCrate(value: PendingVaultCrate | undefined): PendingVaultCrate | undefined {
  if (!value || !isStringArray(value.cards) || value.cards.length < 1 || value.cards.length > VAULT_CRATE_SIZE ||
      new Set(value.cards).size !== value.cards.length || !value.cards.every((n) => CARD_NUMBERS.has(n))) {
    return undefined;
  }
  const revealed = isStringArray(value.revealed) ? value.cards.filter((n) => value.revealed.includes(n)) : [];
  const picks = value.pickCount === Math.min(VAULT_PICK_COUNT, value.cards.length)
    ? { pickCount: value.pickCount } : {};
  if (typeof value.pityBefore === 'number' && Number.isFinite(value.pityBefore)) {
    return { ...picks, cards: value.cards, revealed, pityBefore: normalizeVaultEpicPity(value.pityBefore) };
  }
  return { ...picks, cards: value.cards, revealed };
}

export function createDefaultCampaignSave(): CampaignSaveState {
  return {
    version: 1,
    collectionVersion: 2,
    crystalAmber: 0,
    clearedStages: {},
    unlockedPodIds: ['pod-logos-scout'],
    customPodCards: {},
    ownedBonusCards: [],
    seenCardNumbers: [],
    vaultEpicPity: 0,
    ownedRelicIds: [],
    equippedRelicIds: [],
    awakenedRelicId: null,
    awakenedRelicIds: [],
    unlockedAwakenedRelicIds: [],
    unlockedSystems: [],
    activeLoadoutPodIds: ['pod-logos-scout'],
    loreStamps: [],
    battleSpeed: 1,
    claimedStarMilestoneIds: [],
    claimedChapterChestIds: [],
    sandboxTunerUnlocked: false,
  };
}

function isStringArray(val: unknown): val is string[] {
  return Array.isArray(val) && val.every((x) => typeof x === 'string');
}

function inferObjectiveMaskFromStars(
  stars: 1 | 2 | 3,
  rawMask?: unknown,
): readonly [boolean, boolean, boolean] {
  if (
    Array.isArray(rawMask) &&
    rawMask.length === 3 &&
    rawMask.every((x) => typeof x === 'boolean')
  ) {
    return [true, Boolean(rawMask[1]), Boolean(rawMask[2])];
  }
  if (stars === 3) return [true, true, true];
  if (stars === 2) return [true, true, false];
  return [true, false, false];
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
          const rawStars = v.stars === 3 ? 3 : v.stars === 2 ? 2 : 1;
          const mask = inferObjectiveMaskFromStars(rawStars, v.objectiveMask);
          const stars = Math.max(
            rawStars,
            1 + (mask[1] ? 1 : 0) + (mask[2] ? 1 : 0),
          ) as 1 | 2 | 3;
          const claimedStars =
            v.claimedStars === 3 || v.claimedStars === 2 || v.claimedStars === 1
              ? (Math.max(v.claimedStars, stars) as 1 | 2 | 3)
              : stars;
          clearedStages[k] = {
            stars,
            objectiveMask: mask,
            claimedStars,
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

    const ownedRelicIds = isStringArray(parsed.ownedRelicIds) ? [...new Set(parsed.ownedRelicIds)] : [];
    const rawAwakenedList = isStringArray(parsed.awakenedRelicIds)
      ? parsed.awakenedRelicIds.filter((id) => ownedRelicIds.includes(id))
      : [];
    if (
      typeof parsed.awakenedRelicId === 'string' &&
      ownedRelicIds.includes(parsed.awakenedRelicId) &&
      !rawAwakenedList.includes(parsed.awakenedRelicId)
    ) {
      rawAwakenedList.unshift(parsed.awakenedRelicId);
    }
    const awakenedRelicIds = [...new Set(rawAwakenedList)];
    const rawUnlockedAwakened = isStringArray(parsed.unlockedAwakenedRelicIds)
      ? parsed.unlockedAwakenedRelicIds.filter((id) => ownedRelicIds.includes(id))
      : [];
    const unlockedAwakenedRelicIds = [...new Set([...rawUnlockedAwakened, ...awakenedRelicIds])];

    const claimedChapterChestIds = Array.isArray(parsed.claimedChapterChestIds)
      ? ([...new Set(parsed.claimedChapterChestIds.filter((n) => typeof n === 'number' && n >= 1 && n <= 8))] as CampaignChapterId[])
      : [];

    const save: CampaignSaveState = {
      version: 1,
      collectionVersion: parsed.collectionVersion === 2 ? 2 : undefined,
      overflowReceipt: isStringArray(parsed.overflowReceipt)
        ? parsed.overflowReceipt.filter(n => overflowValue(n) > 0) : undefined,
      crystalAmber: typeof parsed.crystalAmber === 'number' && Number.isFinite(parsed.crystalAmber)
        ? Math.max(0, Math.floor(parsed.crystalAmber))
        : 0,
      clearedStages,
      unlockedPodIds,
      customPodCards,
      ownedBonusCards: isStringArray(parsed.ownedBonusCards) ? [...parsed.ownedBonusCards] : [],
      seenCardNumbers: isStringArray(parsed.seenCardNumbers)
        ? [...new Set(parsed.seenCardNumbers.filter((n) => CARD_NUMBERS.has(n)))]
        : [],
      pendingVaultCrate: readPendingVaultCrate(parsed.pendingVaultCrate),
      vaultEpicPity: normalizeVaultEpicPity(parsed.vaultEpicPity),
      ownedRelicIds,
      equippedRelicIds: isStringArray(parsed.equippedRelicIds) ? [...new Set(parsed.equippedRelicIds)] : [],
      awakenedRelicId: awakenedRelicIds[0] ?? null,
      awakenedRelicIds,
      unlockedAwakenedRelicIds,
      unlockedSystems: isStringArray(parsed.unlockedSystems)
        ? ([...new Set(parsed.unlockedSystems)] as SystemUnlockId[])
        : [],
      activeLoadoutPodIds,
      loreStamps: isStringArray(parsed.loreStamps) ? [...new Set(parsed.loreStamps)] : [],
      battleSpeed: parsed.battleSpeed === 2 ? 2 : 1,
      claimedStarMilestoneIds: isStringArray(parsed.claimedStarMilestoneIds)
        ? [...new Set(parsed.claimedStarMilestoneIds)]
        : [],
      claimedChapterChestIds,
      sandboxTunerUnlocked: Boolean(parsed.sandboxTunerUnlocked),
    };
    migrateCollection(save);
    // A pre-update paid offer may include a now-exclusive card. The refund and
    // the removal of its offer persist together on the next normal save.
    if (save.pendingVaultCrate?.cards.some((n) => getCardBundle(n))) {
      addDiscoveries(save, save.pendingVaultCrate.revealed);
      save.crystalAmber += save.pendingVaultCrate.pickCount ? VAULT_CRATE_PRICE : 60;
      if (save.pendingVaultCrate.pityBefore !== undefined) {
        save.vaultEpicPity = save.pendingVaultCrate.pityBefore;
      }
      delete save.pendingVaultCrate;
    }
    return save;
  } catch {
    return base;
  }
}

export function saveCampaignSave(save: CampaignSaveState): boolean {
  try {
    globalThis.localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
    return true;
  } catch {
    return false;
  }
}

/** Presentation only. The credit was already committed with the grant. */
export function takeOverflowReceipt(): readonly string[] {
  const save = loadCampaignSave();
  const receipt = save.overflowReceipt;
  if (!receipt?.length) return [];
  delete save.overflowReceipt;
  return saveCampaignSave(save) ? receipt : [];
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

export function getMaxAwakenedRelics(save: CampaignSaveState): number {
  if (!save.unlockedSystems.includes('relic-awaken')) return 0;
  if (save.claimedStarMilestoneIds?.includes('ms-125')) return 2;
  return 1;
}

export function getAwakenedRelicIds(save: CampaignSaveState): string[] {
  const list = save.awakenedRelicIds ? [...save.awakenedRelicIds] : [];
  if (save.awakenedRelicId && !list.includes(save.awakenedRelicId)) {
    list.unshift(save.awakenedRelicId);
  }
  return list.slice(0, Math.max(1, getMaxAwakenedRelics(save)));
}

/* ==================== Total Stars, Objectives & Progressive Rewards ==================== */

/** Sums stars earned across the 52 main campaign stages (`1-1`..`8-3`), capped at 156. */
export function getTotalCampaignStars(save: CampaignSaveState): number {
  let total = 0;
  for (const [stageId, rec] of Object.entries(save.clearedStages)) {
    if (/^[1-8]-[1-7]$/.test(stageId)) {
      total += rec.stars;
    }
  }
  return Math.min(MAX_MAIN_CAMPAIGN_STARS, total);
}

/** Sums stars earned within a specific chapter (`1..8`). */
export function getChapterEarnedStars(save: CampaignSaveState, chapter: CampaignChapterId): number {
  const count = chapter === 8 ? 3 : 7;
  let total = 0;
  for (let i = 1; i <= count; i++) total += save.clearedStages[`${chapter}-${i}`]?.stars ?? 0;
  return total;
}

export interface StageStarRewardsSpec {
  readonly star1Amber: number;
  readonly star2Amber: number;
  readonly star3Amber: number;
  readonly total3StarAmber: number;
  readonly star3BonusCard?: string;
}

export function getStageStarRewards(stage: StageConfig): StageStarRewardsSpec {
  const star1Amber = stage.firstRewardAmber;
  const star2Amber =
    stage.star2RewardAmber ?? Math.max(10, Math.round((stage.firstRewardAmber * 0.4) / 5) * 5);
  const star3Amber =
    stage.star3RewardAmber ?? Math.max(15, Math.round((stage.firstRewardAmber * 0.6) / 5) * 5);
  return {
    star1Amber,
    star2Amber,
    star3Amber,
    total3StarAmber: star1Amber + star2Amber + star3Amber,
    star3BonusCard: stage.star3BonusCard,
  };
}

export function getStageStarObjectives(
  stage: StageConfig,
): readonly [StageStarObjective, StageStarObjective, StageStarObjective] {
  if (stage.starObjectives) return stage.starObjectives;
  if (stage.kind === 'puzzle') {
    return [
      { star: 1, label: '在限定回合内破解秘锁获胜', rule: { kind: 'win' } },
      { star: 2, label: '单回合打出至少 3 张关键牌', rule: { kind: 'max-cards-in-turn-at-least', target: 3 } },
      { star: 3, label: '在限定回合内完美破解秘锁', rule: { kind: 'win-within-turns', target: 1 } },
    ];
  }
  return [
    { star: 1, label: '赢得本关试炼胜利', rule: { kind: 'win' } },
    { star: 2, label: '获胜时敌方已铸王冠不超过 1 枚', rule: { kind: 'ai-crowns-at-most', target: 1 } },
    { star: 3, label: '在第 15 回合内速战获胜', rule: { kind: 'win-within-turns', target: 15 } },
  ];
}

export function createEmptyMatchStats(): BattleMatchStats {
  return {
    turns: 1,
    playerCrowns: 0,
    aiCrowns: 0,
    playerAmber: 0,
    aiAmber: 0,
    playerChains: 0,
    reapCount: 0,
    fightCount: 0,
    enemiesDestroyed: 0,
    enemiesDestroyedInFight: 0,
    enemyArmoredOrTauntDestroyed: 0,
    enemyArtifactsDestroyed: 0,
    friendlyCreaturesLost: 0,
    actionCardsPlayed: 0,
    creaturesPlayed: 0,
    artifactsPlayed: 0,
    upgradesPlayed: 0,
    artifactActivations: 0,
    creatureActionActivations: 0,
    cardsDiscarded: 0,
    distinctHousesDeclared: [],
    distinctHousesPlayed: [],
    amberGainedThisTurn: 0,
    maxAmberInSingleTurn: 0,
    maxCardsInSingleTurn: 0,
    maxBattlelineCount: 0,
    creatureBonusAmberTriggers: 0,
    amberStolen: 0,
    amberCaptured: 0,
    capturedAmberRecovered: 0,
    damageHealed: 0,
    cardsArchived: 0,
    enemyChecksDenied: 0,
    maxChainsHeld: 0,
    foreignCardsInAiArchiveAtEnd: 0,
    blackmarketTaxLeaks: 0,
    quantumSurgeDraws: 0,
    orbitalScanReadies: 0,
    soulTaxLosses: 0,
    holyBlessingGains: 0,
    vaultsOpened: 0,
    bowlingKills: 0,
    bowlingTripleKills: 0,
    fogRevealedCount: 0,
    minecartPlayerJackpots: 0,
    minecartFinalPos: 0,
    timeLoopArchivedSurvived: 0,
    saucersWhacked: 0,
    impEssenceLeft: 0,
    chainsAuctionAcceptedMaxChains: 0,
    lastStandInitialSurvivors: 0,
    puzzleHintUsed: false,
  };
}

export interface EvaluatedStarObjective {
  readonly star: 1 | 2 | 3;
  readonly label: string;
  /** True when the objective rule is satisfied (for end-of-match, requires `won` for end-state conditions). */
  readonly met: boolean;
  /** True if an upper-bound condition has already been irreversibly violated mid-battle. */
  readonly failedMidBattle?: boolean;
  readonly progressText: string;
}

export function evaluateStarRule(
  rule: StarObjectiveRule,
  stats: BattleMatchStats,
  won: boolean,
  liveInProgress = false,
): { met: boolean; failedMidBattle?: boolean; progressText: string } {
  const winGate = liveInProgress ? true : won;

  switch (rule.kind) {
    case 'win':
      return { met: won, progressText: won ? '已达成' : '获胜即得' };

    case 'reap-at-least':
      return {
        met: winGate && stats.reapCount >= rule.target,
        progressText: `${Math.min(stats.reapCount, rule.target)}/${rule.target}`,
      };

    case 'fight-at-least':
      return {
        met: winGate && stats.fightCount >= rule.target,
        progressText: `${Math.min(stats.fightCount, rule.target)}/${rule.target}`,
      };

    case 'destroy-enemies-at-least':
      return {
        met: winGate && stats.enemiesDestroyed >= rule.target,
        progressText: `${Math.min(stats.enemiesDestroyed, rule.target)}/${rule.target}`,
      };

    case 'destroy-enemies-in-fight-at-least':
      return {
        met: winGate && stats.enemiesDestroyedInFight >= rule.target,
        progressText: `${Math.min(stats.enemiesDestroyedInFight, rule.target)}/${rule.target}`,
      };

    case 'destroy-armored-taunt-at-least':
      return {
        met: winGate && stats.enemyArmoredOrTauntDestroyed >= rule.target,
        progressText: `${Math.min(stats.enemyArmoredOrTauntDestroyed, rule.target)}/${rule.target}`,
      };

    case 'destroy-artifacts-or-enemies': {
      const okArt = stats.enemyArtifactsDestroyed >= rule.artifactTarget;
      const okEn = stats.enemiesDestroyed >= rule.enemyTarget;
      return {
        met: winGate && (okArt || okEn),
        progressText: `神器${stats.enemyArtifactsDestroyed}/${rule.artifactTarget} 或 击杀${Math.min(stats.enemiesDestroyed, rule.enemyTarget)}/${rule.enemyTarget}`,
      };
    }

    case 'play-actions-at-least':
      return {
        met: winGate && stats.actionCardsPlayed >= rule.target,
        progressText: `${Math.min(stats.actionCardsPlayed, rule.target)}/${rule.target}`,
      };

    case 'play-actions-and-fight-kills': {
      const okAct = stats.actionCardsPlayed >= rule.actionTarget;
      const okKill = stats.enemiesDestroyedInFight >= rule.killTarget;
      return {
        met: winGate && okAct && okKill,
        progressText: `行动${Math.min(stats.actionCardsPlayed, rule.actionTarget)}/${rule.actionTarget} · 战杀${Math.min(stats.enemiesDestroyedInFight, rule.killTarget)}/${rule.killTarget}`,
      };
    }

    case 'play-creatures-at-least':
      return {
        met: winGate && stats.creaturesPlayed >= rule.target,
        progressText: `${Math.min(stats.creaturesPlayed, rule.target)}/${rule.target}`,
      };

    case 'play-upgrades-at-least':
      return {
        met: winGate && stats.upgradesPlayed >= rule.target,
        progressText: `${Math.min(stats.upgradesPlayed, rule.target)}/${rule.target}`,
      };

    case 'use-artifacts-at-least':
      return {
        met: winGate && stats.artifactActivations >= rule.target,
        progressText: `${Math.min(stats.artifactActivations, rule.target)}/${rule.target}`,
      };

    case 'use-abilities-at-least': {
      const total = stats.artifactActivations + stats.creatureActionActivations;
      return {
        met: winGate && total >= rule.target,
        progressText: `${Math.min(total, rule.target)}/${rule.target}`,
      };
    }

    case 'use-creatures-total-at-least': {
      const total = stats.reapCount + stats.fightCount + stats.creatureActionActivations;
      return {
        met: winGate && total >= rule.target,
        progressText: `${Math.min(total, rule.target)}/${rule.target}`,
      };
    }

    case 'discard-at-least':
      return {
        met: winGate && stats.cardsDiscarded >= rule.target,
        progressText: `${Math.min(stats.cardsDiscarded, rule.target)}/${rule.target}`,
      };

    case 'discard-and-ai-crowns-at-most': {
      const okDisc = stats.cardsDiscarded >= rule.discardTarget;
      const okCrowns = stats.aiCrowns <= rule.maxAiCrowns;
      return {
        met: winGate && okDisc && okCrowns,
        failedMidBattle: !okCrowns,
        progressText: `弃牌${Math.min(stats.cardsDiscarded, rule.discardTarget)}/${rule.discardTarget} · 敌冠${stats.aiCrowns}/${rule.maxAiCrowns}`,
      };
    }

    case 'heal-damage-at-least':
      return {
        met: winGate && stats.damageHealed >= rule.target,
        progressText: `${Math.min(stats.damageHealed, rule.target)}/${rule.target}`,
      };

    case 'max-battleline-at-least':
      return {
        met: winGate && stats.maxBattlelineCount >= rule.target,
        progressText: `${Math.min(stats.maxBattlelineCount, rule.target)}/${rule.target}`,
      };

    case 'max-battleline-or-recover-captured': {
      const okBl = stats.maxBattlelineCount >= rule.battlelineTarget;
      const okRec = stats.capturedAmberRecovered >= rule.recoverTarget;
      return {
        met: winGate && (okBl || okRec),
        progressText: `战线${Math.min(stats.maxBattlelineCount, rule.battlelineTarget)}/${rule.battlelineTarget} 或 夺珀${Math.min(stats.capturedAmberRecovered, rule.recoverTarget)}/${rule.recoverTarget}`,
      };
    }

    case 'recover-captured-amber-at-least':
      return {
        met: winGate && stats.capturedAmberRecovered >= rule.target,
        progressText: `${Math.min(stats.capturedAmberRecovered, rule.target)}/${rule.target}`,
      };

    case 'steal-or-capture-at-least': {
      const total = stats.amberStolen + stats.amberCaptured;
      return {
        met: winGate && total >= rule.target,
        progressText: `${Math.min(total, rule.target)}/${rule.target}`,
      };
    }

    case 'steal-amber-at-least':
      return {
        met: winGate && stats.amberStolen >= rule.target,
        progressText: `${Math.min(stats.amberStolen, rule.target)}/${rule.target}`,
      };

    case 'archive-cards-at-least':
      return {
        met: winGate && stats.cardsArchived >= rule.target,
        progressText: `${Math.min(stats.cardsArchived, rule.target)}/${rule.target}`,
      };

    case 'max-cards-in-turn-at-least':
      return {
        met: winGate && stats.maxCardsInSingleTurn >= rule.target,
        progressText: `最高${Math.min(stats.maxCardsInSingleTurn, rule.target)}/${rule.target}`,
      };

    case 'max-amber-in-turn-at-least':
      return {
        met: winGate && stats.maxAmberInSingleTurn >= rule.target,
        progressText: `最高${Math.min(stats.maxAmberInSingleTurn, rule.target)}/${rule.target}`,
      };

    case 'creature-bonus-amber-at-least':
      return {
        met: winGate && stats.creatureBonusAmberTriggers >= rule.target,
        progressText: `${Math.min(stats.creatureBonusAmberTriggers, rule.target)}/${rule.target}`,
      };

    case 'distinct-houses-declared-at-least': {
      const n = stats.distinctHousesDeclared.length;
      return {
        met: winGate && n >= rule.target,
        progressText: `${Math.min(n, rule.target)}/${rule.target}势`,
      };
    }

    case 'distinct-houses-played-at-least': {
      const n = stats.distinctHousesPlayed.length;
      return {
        met: winGate && n >= rule.target,
        progressText: `${Math.min(n, rule.target)}/${rule.target}势`,
      };
    }

    case 'deny-enemy-check-or-kills': {
      const okDeny = stats.enemyChecksDenied >= rule.denyTarget;
      const okKills = stats.enemiesDestroyed >= rule.killTarget;
      return {
        met: winGate && (okDeny || okKills),
        progressText: `破将${stats.enemyChecksDenied}/${rule.denyTarget} 或 击杀${Math.min(stats.enemiesDestroyed, rule.killTarget)}/${rule.killTarget}`,
      };
    }

    case 'friendly-losses-at-most': {
      const ok = stats.friendlyCreaturesLost <= rule.target;
      return {
        met: won && ok,
        failedMidBattle: !ok,
        progressText: ok ? `战损${stats.friendlyCreaturesLost}/${rule.target}` : `已超(${stats.friendlyCreaturesLost})`,
      };
    }

    case 'ai-crowns-at-most': {
      const ok = stats.aiCrowns <= rule.target;
      return {
        met: won && ok,
        failedMidBattle: !ok,
        progressText: ok ? `敌冠${stats.aiCrowns}/${rule.target}` : `已超(${stats.aiCrowns}冠)`,
      };
    }

    case 'ai-amber-at-most': {
      const ok = stats.aiAmber <= rule.target;
      return {
        met: won && ok,
        progressText: `敌珀${stats.aiAmber}≤${rule.target}`,
      };
    }

    case 'no-foreign-in-ai-archive-or-crowns': {
      const ok = stats.foreignCardsInAiArchiveAtEnd === 0 || stats.aiCrowns <= rule.maxAiCrowns;
      return {
        met: won && ok,
        progressText: `被囚${stats.foreignCardsInAiArchiveAtEnd} · 敌冠${stats.aiCrowns}/${rule.maxAiCrowns}`,
      };
    }

    case 'win-within-turns': {
      const ok = stats.turns <= rule.target;
      return {
        met: won && ok,
        failedMidBattle: !ok,
        progressText: ok ? `第${stats.turns}/${rule.target}回合` : `已超时(T${stats.turns})`,
      };
    }

    case 'win-within-turns-or-ai-crowns': {
      const okT = stats.turns <= rule.maxTurns;
      const okC = stats.aiCrowns <= rule.maxAiCrowns;
      return {
        met: won && (okT || okC),
        failedMidBattle: !okT && !okC,
        progressText: `T${stats.turns}/${rule.maxTurns} 或 敌冠${stats.aiCrowns}/${rule.maxAiCrowns}`,
      };
    }

    case 'env-zero-blackmarket-leak': {
      const ok = stats.blackmarketTaxLeaks === 0;
      return {
        met: won && ok,
        failedMidBattle: !ok,
        progressText: ok ? '零渗漏 ✓' : `已渗漏${stats.blackmarketTaxLeaks}次`,
      };
    }

    case 'env-quantum-surge-at-least':
      return {
        met: winGate && stats.quantumSurgeDraws >= rule.target,
        progressText: `${Math.min(stats.quantumSurgeDraws, rule.target)}/${rule.target}`,
      };

    case 'env-orbital-scan-at-least':
      return {
        met: winGate && stats.orbitalScanReadies >= rule.target,
        progressText: `${Math.min(stats.orbitalScanReadies, rule.target)}/${rule.target}`,
      };

    case 'env-soul-tax-loss-at-most': {
      const ok = stats.soulTaxLosses <= rule.target;
      return {
        met: won && ok,
        failedMidBattle: !ok,
        progressText: ok ? `失珀${stats.soulTaxLosses}/${rule.target}` : `已超(${stats.soulTaxLosses})`,
      };
    }

    case 'env-holy-blessing-at-least':
      return {
        met: winGate && stats.holyBlessingGains >= rule.target,
        progressText: `${Math.min(stats.holyBlessingGains, rule.target)}/${rule.target}`,
      };

    case 'mg-vaults-opened-at-least':
      return {
        met: winGate && stats.vaultsOpened >= rule.target,
        progressText: `${Math.min(stats.vaultsOpened, rule.target)}/${rule.target}匣`,
      };

    case 'mg-vaults-or-fast-win': {
      const okV = stats.vaultsOpened >= rule.vaultTarget;
      const okT = won && stats.turns <= rule.maxTurns;
      return {
        met: (winGate && okV) || okT,
        progressText: `${Math.min(stats.vaultsOpened, rule.vaultTarget)}/${rule.vaultTarget}匣 或 T${stats.turns}/${rule.maxTurns}`,
      };
    }

    case 'mg-bowling-kills-at-least':
      return {
        met: winGate && stats.bowlingKills >= rule.target,
        progressText: `${Math.min(stats.bowlingKills, rule.target)}/${rule.target}`,
      };

    case 'mg-bowling-triple-at-least':
      return {
        met: winGate && stats.bowlingTripleKills >= rule.target,
        progressText: `${Math.min(stats.bowlingTripleKills, rule.target)}/${rule.target}全中`,
      };

    case 'mg-fog-revealed-at-least':
      return {
        met: winGate && stats.fogRevealedCount >= rule.target,
        progressText: `${Math.min(stats.fogRevealedCount, rule.target)}/${rule.target}`,
      };

    case 'mg-minecart-jackpot-at-least':
      return {
        met: winGate && stats.minecartPlayerJackpots >= rule.target,
        progressText: `${Math.min(stats.minecartPlayerJackpots, rule.target)}/${rule.target}次冲线`,
      };

    case 'mg-minecart-favor-and-crowns': {
      const okPos = stats.minecartFinalPos >= 0 || stats.minecartPlayerJackpots >= 1;
      const okCr = stats.aiCrowns <= rule.maxAiCrowns;
      return {
        met: won && okPos && okCr,
        failedMidBattle: !okCr,
        progressText: `矿车${stats.minecartFinalPos >= 0 ? `+${stats.minecartFinalPos}` : stats.minecartFinalPos} · 敌冠${stats.aiCrowns}/${rule.maxAiCrowns}`,
      };
    }

    case 'mg-timeloop-archive-kept-at-least':
      return {
        met: winGate && stats.timeLoopArchivedSurvived >= rule.target,
        progressText: `${Math.min(stats.timeLoopArchivedSurvived, rule.target)}/${rule.target}张`,
      };

    case 'mg-saucers-whacked-at-least':
      return {
        met: winGate && stats.saucersWhacked >= rule.target,
        progressText: `${Math.min(stats.saucersWhacked, rule.target)}/${rule.target}架`,
      };

    case 'mg-imp-essence-left-at-least':
      return {
        met: won && stats.impEssenceLeft >= rule.target,
        failedMidBattle: stats.impEssenceLeft < rule.target,
        progressText: `余${stats.impEssenceLeft}/${rule.target}精魄`,
      };

    case 'mg-auction-chains-accepted-at-least':
      return {
        met: winGate && stats.chainsAuctionAcceptedMaxChains >= rule.target,
        progressText: `${Math.min(stats.chainsAuctionAcceptedMaxChains, rule.target)}/${rule.target}链`,
      };

    case 'mg-auction-end-chains-at-most':
      return {
        met: won && stats.playerChains <= rule.target,
        progressText: `当前${stats.playerChains}≤${rule.target}链`,
      };

    case 'mg-last-stand-survivors-at-least':
      return {
        met: won && stats.lastStandInitialSurvivors >= rule.target,
        failedMidBattle: liveInProgress && stats.lastStandInitialSurvivors < rule.target,
        progressText: `守军${stats.lastStandInitialSurvivors}/${rule.target}`,
      };

    case 'mg-last-stand-survivors-and-zero-crowns': {
      const okS = stats.lastStandInitialSurvivors >= rule.target;
      const okC = stats.aiCrowns === 0;
      return {
        met: won && okS && okC,
        failedMidBattle: (liveInProgress && !okS) || !okC,
        progressText: `守军${stats.lastStandInitialSurvivors}/${rule.target} · 敌${stats.aiCrowns}冠`,
      };
    }

    case 'puzzle-no-hint':
      return {
        met: winGate && !stats.puzzleHintUsed,
        failedMidBattle: stats.puzzleHintUsed,
        progressText: stats.puzzleHintUsed ? '已看提示' : '独立思考 ✓',
      };

    default: {
      const _exhaustive: never = rule;
      return _exhaustive;
    }
  }
}

export function evaluateStageObjectives(
  stage: StageConfig,
  stats: BattleMatchStats,
  won: boolean,
  liveInProgress = false,
): readonly [EvaluatedStarObjective, EvaluatedStarObjective, EvaluatedStarObjective] {
  const objs = getStageStarObjectives(stage);
  const r0 = evaluateStarRule(objs[0].rule, stats, won, liveInProgress);
  const r1 = evaluateStarRule(objs[1].rule, stats, won, liveInProgress);
  const r2 = evaluateStarRule(objs[2].rule, stats, won, liveInProgress);
  return [
    { star: 1, label: objs[0].label, ...r0 },
    { star: 2, label: objs[1].label, ...r1 },
    { star: 3, label: objs[2].label, ...r2 },
  ];
}

/* ==================== Stage Unlock & Star Gate Checks ==================== */

export interface StageUnlockStatus {
  readonly unlocked: boolean;
  readonly prereqMet: boolean;
  readonly starsMet: boolean;
  readonly requiredStars: number;
  readonly currentStars: number;
  readonly reason?: string;
}

export function getStageUnlockStatus(
  save: CampaignSaveState,
  stage: StageConfig,
  allStages?: readonly StageConfig[],
): StageUnlockStatus {
  const requiredStars = stage.requiredStars ?? 0;
  const currentStars = getTotalCampaignStars(save);

  if (Boolean(save.clearedStages[stage.id])) {
    return { unlocked: true, prereqMet: true, starsMet: true, requiredStars, currentStars };
  }

  let prereqMet = true;
  if (stage.prereqStageId !== null) {
    const hasPrereqClear = Boolean(save.clearedStages[stage.prereqStageId]);
    const prereqMissingFromCatalog = Boolean(
      allStages && !allStages.some((s) => s.id === stage.prereqStageId),
    );
    prereqMet = hasPrereqClear || prereqMissingFromCatalog;
  }

  const starsMet = currentStars >= requiredStars;
  const unlocked = prereqMet && starsMet;

  let reason: string | undefined;
  if (!prereqMet && !starsMet && stage.prereqStageId) {
    reason = `🔒 需先通关「${stage.prereqStageId}」且累计达到 ${requiredStars} ★（当前 ${currentStars} ★，还差 ${requiredStars - currentStars} ★）。`;
  } else if (!prereqMet && stage.prereqStageId) {
    reason = `🔒 需先通关前置关卡「${stage.prereqStageId}」方可踏入此试炼。`;
  } else if (!starsMet) {
    reason = `★ 星珀共鸣不足：需累计获得 ${requiredStars} ★ 解锁（当前 ${currentStars} ★，还差 ${requiredStars - currentStars} ★）。可在已通关关卡完成三星小目标补星！`;
  }

  return { unlocked, prereqMet, starsMet, requiredStars, currentStars, reason };
}

export function isStageUnlocked(
  save: CampaignSaveState,
  stage: StageConfig,
  allStages?: readonly StageConfig[],
): boolean {
  return getStageUnlockStatus(save, stage, allStages).unlocked;
}

export interface StageClearResult {
  readonly save: CampaignSaveState;
  readonly isFirstClear: boolean;
  readonly earnedAmber: number;
  readonly baseAmber: number;
  readonly star2BonusAmber: number;
  readonly star3BonusAmber: number;
  /** Cumulative stars stored on save after merging this run (`1..3`). */
  readonly stars: 1 | 2 | 3;
  /** Stars earned strictly in this single battle run (`1..3`). */
  readonly runStars: 1 | 2 | 3;
  readonly previousStars: 0 | 1 | 2 | 3;
  readonly objectiveMask: readonly [boolean, boolean, boolean];
  readonly runMask: readonly [boolean, boolean, boolean];
  readonly newlyUnlockedPodId: string | null;
  readonly newlyUnlockedSystem: SystemUnlockId | null;
  readonly newlyGrantedBonusCard: string | null;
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
  matchStats?: BattleMatchStats,
): StageClearResult {
  const save = loadCampaignSave();
  const prev = save.clearedStages[stage.id];
  const isFirstClear = !prev;
  const previousStars: 0 | 1 | 2 | 3 = prev ? prev.stars : 0;
  const prevClaimed: 0 | 1 | 2 | 3 = prev ? (prev.claimedStars ?? prev.stars) : 0;
  const safeTurns = Math.max(1, Math.floor(turns));

  let runMask: readonly [boolean, boolean, boolean];
  if (matchStats) {
    const effectiveStats: BattleMatchStats = {
      ...matchStats,
      turns: safeTurns,
      playerCrowns,
      aiCrowns,
    };
    const evaluated = evaluateStageObjectives(stage, effectiveStats, true, false);
    runMask = [true, evaluated[1].met, evaluated[2].met];
  } else {
    // Fallback when called from headless tests without full telemetry: use classic crown/turn heuristic
    if (stage.kind === 'puzzle') {
      const limit = stage.matchConfig.initialSetup?.turnLimit ?? 1;
      runMask = safeTurns <= limit ? [true, true, true] : [true, true, false];
    } else {
      const targetCrowns = stage.matchConfig.crownsToWin?.player ?? 3;
      const is3 = (playerCrowns >= targetCrowns && aiCrowns <= 0) || (safeTurns <= 6 && aiCrowns <= 1);
      const is2 = is3 || aiCrowns <= 1;
      runMask = [true, is2, is3];
    }
  }

  const prevMask: readonly [boolean, boolean, boolean] = prev
    ? inferObjectiveMaskFromStars(prev.stars, prev.objectiveMask)
    : [false, false, false];

  // Cumulative objective completion across replays!
  const objectiveMask: readonly [boolean, boolean, boolean] = [
    true,
    prevMask[1] || runMask[1],
    prevMask[2] || runMask[2],
  ];

  const runStars = (1 + (runMask[1] ? 1 : 0) + (runMask[2] ? 1 : 0)) as 1 | 2 | 3;
  const stars = Math.max(
    previousStars,
    1 + (objectiveMask[1] ? 1 : 0) + (objectiveMask[2] ? 1 : 0),
  ) as 1 | 2 | 3;

  const rewardSpec = getStageStarRewards(stage);
  const baseAmber = isFirstClear ? rewardSpec.star1Amber : stage.repeatRewardAmber;
  const star2BonusAmber = prevClaimed < 2 && stars >= 2 ? rewardSpec.star2Amber : 0;
  const star3BonusAmber = prevClaimed < 3 && stars >= 3 ? rewardSpec.star3Amber : 0;
  const earnedAmber = baseAmber + star2BonusAmber + star3BonusAmber;

  let newlyGrantedBonusCard: string | null = null;
  if (prevClaimed < 3 && stars >= 3 && rewardSpec.star3BonusCard) {
    if (addOwnedBonusCard(save, rewardSpec.star3BonusCard)) {
      newlyGrantedBonusCard = rewardSpec.star3BonusCard;
    }
  }

  save.clearedStages[stage.id] = {
    stars,
    objectiveMask,
    claimedStars: Math.max(prevClaimed, stars) as 1 | 2 | 3,
    bestTurns: prev ? Math.min(prev.bestTurns, safeTurns) : safeTurns,
    clears: (prev?.clears ?? 0) + 1,
  };

  save.crystalAmber += earnedAmber;

  let newlyUnlockedPodId: string | null = null;
  if (stage.unlockPodId && !save.unlockedPodIds.includes(stage.unlockPodId)) {
    grantPod(save, getPodById(stage.unlockPodId));
    newlyUnlockedPodId = stage.unlockPodId;
    tryAutoExpandLoadout(save, stage.unlockPodId);
  }

  let newlyUnlockedSystem: SystemUnlockId | null = null;
  if (stage.unlockSystem && !save.unlockedSystems.includes(stage.unlockSystem)) {
    save.unlockedSystems.push(stage.unlockSystem);
    newlyUnlockedSystem = stage.unlockSystem;
  }

  if (
    !stage.isMasterTrial &&
    (stage.indexInChapter === 3 || stage.indexInChapter === 7 || stage.chapter === 8) &&
    !save.loreStamps.includes(stage.id)
  ) {
    save.loreStamps.push(stage.id);
  }

  saveCampaignSave(save);
  return {
    save,
    isFirstClear,
    earnedAmber,
    baseAmber,
    star2BonusAmber,
    star3BonusAmber,
    stars,
    runStars,
    previousStars,
    objectiveMask,
    runMask,
    newlyUnlockedPodId,
    newlyUnlockedSystem,
    newlyGrantedBonusCard,
  };
}

/* ==================== Star Road Milestones & Chapter Chests ==================== */

export interface ClaimMilestoneResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly milestone?: StarMilestoneDef;
  readonly totalAmberGained: number;
  readonly grantedRelicId: string | null;
  readonly grantedPodId: string | null;
  readonly grantedCards: readonly string[];
  readonly save: CampaignSaveState;
}

export function claimStarMilestone(milestoneId: string): ClaimMilestoneResult {
  const save = loadCampaignSave();
  const ms = STAR_MILESTONES.find((m) => m.id === milestoneId);
  if (!ms) {
    return { ok: false, reason: '未知的星冕里程碑', totalAmberGained: 0, grantedRelicId: null, grantedPodId: null, grantedCards: [], save };
  }
  const claimed = save.claimedStarMilestoneIds ?? [];
  if (claimed.includes(ms.id)) {
    return { ok: false, reason: '该星冕里程碑奖励已领取', milestone: ms, totalAmberGained: 0, grantedRelicId: null, grantedPodId: null, grantedCards: [], save };
  }
  const totalStars = getTotalCampaignStars(save);
  if (totalStars < ms.requiredStars) {
    return {
      ok: false,
      reason: `星数不足（需要 ${ms.requiredStars} ★，当前 ${totalStars} ★）`,
      milestone: ms,
      totalAmberGained: 0,
      grantedRelicId: null,
      grantedPodId: null,
      grantedCards: [],
      save,
    };
  }

  let totalAmberGained = ms.rewardAmber;
  let grantedRelicId: string | null = null;
  let grantedPodId: string | null = null;
  const grantedCards: string[] = [];

  if (ms.grantRelicId) {
    if (save.ownedRelicIds.includes(ms.grantRelicId)) {
      totalAmberGained += ms.relicFallbackAmber ?? 100;
    } else {
      save.ownedRelicIds.push(ms.grantRelicId);
      grantedRelicId = ms.grantRelicId;
      if (save.equippedRelicIds.length < getMaxRelicSlots(save) && !save.equippedRelicIds.includes(ms.grantRelicId)) {
        save.equippedRelicIds.push(ms.grantRelicId);
      }
    }
  }

  if (ms.grantPodId) {
    if (save.unlockedPodIds.includes(ms.grantPodId)) {
      totalAmberGained += ms.podFallbackAmber ?? 200;
    } else {
      grantPod(save, getPodById(ms.grantPodId));
      grantedPodId = ms.grantPodId;
      tryAutoExpandLoadout(save, ms.grantPodId);
    }
  }

  if (ms.grantCards && ms.grantCards.length > 0) {
    grantedCards.push(...ms.grantCards);
  }
  if (ms.randomVaultDraws && ms.randomVaultDraws > 0) {
    grantedCards.push(...drawRandomVaultCardsForSave(save, ms.randomVaultDraws));
  }
  if (grantedCards.length > 0) {
    for (const num of grantedCards) addOwnedBonusCard(save, num);
  }
  if (ms.unlockSandboxTuner) {
    save.sandboxTunerUnlocked = true;
  }

  save.crystalAmber += totalAmberGained;
  save.claimedStarMilestoneIds = [...claimed, ms.id];
  saveCampaignSave(save);

  return {
    ok: true,
    milestone: ms,
    totalAmberGained,
    grantedRelicId,
    grantedPodId,
    grantedCards,
    save,
  };
}

export interface ClaimChapterChestResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly chest?: ChapterStarChestDef;
  readonly save: CampaignSaveState;
}

export function claimChapterStarChest(chapter: CampaignChapterId): ClaimChapterChestResult {
  const save = loadCampaignSave();
  const chest = CHAPTER_STAR_CHESTS.find((c) => c.chapter === chapter);
  if (!chest) return { ok: false, reason: '未知的章节秘匣', save };

  const claimed = save.claimedChapterChestIds ?? [];
  if (claimed.includes(chapter)) {
    return { ok: false, reason: '该章节满星秘匣已领取', chest, save };
  }
  const chStars = getChapterEarnedStars(save, chapter);
  if (chStars < chest.requiredChapterStars) {
    return {
      ok: false,
      reason: `本章尚未满星（需要 ${chest.requiredChapterStars} ★，当前 ${chStars} ★）`,
      chest,
      save,
    };
  }

  save.crystalAmber += chest.rewardAmber;
  for (const num of chest.grantCards) addOwnedBonusCard(save, num);
  save.claimedChapterChestIds = [...claimed, chapter];
  saveCampaignSave(save);
  return { ok: true, chest, save };
}

/** Count how many Star Milestones + Full-Star Chapter Chests are currently ready to claim. */
export function getClaimableStarRewardsCount(save: CampaignSaveState): number {
  const totalStars = getTotalCampaignStars(save);
  const claimedMs = save.claimedStarMilestoneIds ?? [];
  const claimedCh = save.claimedChapterChestIds ?? [];
  let count = 0;
  for (const ms of STAR_MILESTONES) {
    if (totalStars >= ms.requiredStars && !claimedMs.includes(ms.id)) count += 1;
  }
  for (const chest of CHAPTER_STAR_CHESTS) {
    if (getChapterEarnedStars(save, chest.chapter) >= chest.requiredChapterStars && !claimedCh.includes(chest.chapter)) {
      count += 1;
    }
  }
  return count;
}

/* ==================== Workshop, Loadout & Pod Tuner ==================== */

export interface PurchasePodResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly pod?: HousePod;
  readonly save: CampaignSaveState;
}

/** Returns whether a Workshop House Pod has met its stage/star unlock prerequisites for purchase. */
export function isPodUnlockedForShop(save: CampaignSaveState, pod: HousePod): boolean {
  if (pod.unlockStageId && !save.clearedStages[pod.unlockStageId]) return false;
  if (pod.requiredStars && pod.requiredStars > 0 && getTotalCampaignStars(save) < pod.requiredStars) return false;
  return true;
}

/** Returns whether an Ancient Relic has met its chapter/stage unlock prerequisite in Ekwidon's Workshop. */
export function isRelicUnlockedForShop(save: CampaignSaveState, relic: RelicDef): boolean {
  if (relic.unlockStageId && !save.clearedStages[relic.unlockStageId]) return false;
  return true;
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
  if (pod.unlockStageId && !save.clearedStages[pod.unlockStageId]) {
    const label = pod.tier === 'legendary' ? '章节终关' : '前置试炼';
    return {
      ok: false,
      reason: `需先通关${label} ${pod.unlockStageId} 解锁购买资格`,
      pod,
      save,
    };
  }
  if (pod.requiredStars && pod.requiredStars > 0) {
    const totalStars = getTotalCampaignStars(save);
    if (totalStars < pod.requiredStars) {
      return {
        ok: false,
        reason: `总星数不足（需要累计 ${pod.requiredStars} ★ 解锁购买资格，当前 ${totalStars} ★）`,
        pod,
        save,
      };
    }
  }
  if (save.crystalAmber < price) {
    return { ok: false, reason: `晶珀不足（需要 ${price}，当前 ${save.crystalAmber}）`, pod, save };
  }
  save.crystalAmber -= price;
  grantPod(save, pod);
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
  if (!isRelicUnlockedForShop(save, relic)) {
    return {
      ok: false,
      reason: `需先通关第 ${relic.unlockChapter} 章 ${relic.unlockStageId} 后解锁该圣物`,
      relic,
      save,
    };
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
  readonly paidAmber?: number;
  readonly save: CampaignSaveState;
}

export function isRelicAwakeningUnlocked(save: CampaignSaveState, relicId: string): boolean {
  return (
    Boolean(save.unlockedAwakenedRelicIds?.includes(relicId)) ||
    getAwakenedRelicIds(save).includes(relicId)
  );
}

export function setAwakenedRelic(relicId: string | null): AwakenRelicResult {
  const save = loadCampaignSave();
  if (relicId === null) {
    save.awakenedRelicId = null;
    save.awakenedRelicIds = [];
    saveCampaignSave(save);
    return { ok: true, paidAmber: 0, save };
  }
  const maxAwakened = getMaxAwakenedRelics(save);
  if (maxAwakened <= 0) {
    return { ok: false, reason: '通关 6-3 后解锁圣物觉醒铭刻', save };
  }
  if (!save.ownedRelicIds.includes(relicId)) {
    return { ok: false, reason: '尚未拥有该圣物', save };
  }
  let relic: RelicDef;
  try {
    relic = getRelicById(relicId);
  } catch {
    return { ok: false, reason: '未找到指定圣物', save };
  }
  const cur = getAwakenedRelicIds(save);
  const existingIdx = cur.indexOf(relicId);
  if (existingIdx >= 0) {
    cur.splice(existingIdx, 1);
    save.awakenedRelicIds = cur;
    save.awakenedRelicId = cur[0] ?? null;
    saveCampaignSave(save);
    return { ok: true, paidAmber: 0, save };
  }

  let paidAmber = 0;
  const unlockedList = [...new Set([...(save.unlockedAwakenedRelicIds ?? []), ...cur])];
  if (!unlockedList.includes(relicId)) {
    const cost = getRelicAwakenPrice(relic);
    if (save.crystalAmber < cost) {
      return {
        ok: false,
        reason: `晶珀不足（铭刻觉醒需要 ${cost} 晶珀，当前 ${save.crystalAmber}）`,
        save,
      };
    }
    save.crystalAmber -= cost;
    paidAmber = cost;
    unlockedList.push(relicId);
  }

  if (cur.length < maxAwakened) {
    cur.push(relicId);
  } else {
    // Replace oldest awakened slot when at cap (1 by default, 2 at 125★)
    cur[maxAwakened - 1] = relicId;
  }
  save.unlockedAwakenedRelicIds = unlockedList;
  save.awakenedRelicIds = cur;
  save.awakenedRelicId = cur[0] ?? null;
  saveCampaignSave(save);
  return { ok: true, paidAmber, save };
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

/* ==================== Workshop vault ==================== */

/** A starter pod or an early clear in a new chapter never qualifies its house. */
export function getVaultHouses(save: CampaignSaveState): HouseId[] {
  return CHAPTER_META.flatMap(({ id, houseId }) =>
    houseId !== 'spire' && save.clearedStages[`${id}-7`] ? [houseId] : []);
}

export function getVaultMastery(save: CampaignSaveState) {
  const chapters = CHAPTER_STAR_CHESTS.filter(chest =>
    getChapterEarnedStars(save, chest.chapter) === chest.requiredChapterStars).length;
  const thresholds = [3, 5, 7];
  return {
    chapters,
    guaranteedNew: thresholds.filter(n => chapters >= n).length,
    next: thresholds.find(n => chapters < n),
  };
}

type VaultRarity = Exclude<CardTier, '传说'>;
export const VAULT_ODDS: Readonly<Record<VaultRarity, number>> = { 普通: 70, 稀有: 25, 史诗: 5 };
const tiers = Object.keys(VAULT_ODDS) as VaultRarity[];

function buildVaultPools(save: CampaignSaveState) {
  const houses = getVaultHouses(save);
  const pools: Record<VaultRarity, string[]> = { 普通: [], 稀有: [], 史诗: [] };
  const owned = getOwnedCardCounts(save);
  for (const card of KEYFORGE_CARDS) {
    if (!houses.includes(card.houseId) || getCardBundle(card.number)) continue;
    if ((owned[card.number] ?? 0) >= MAX_OWNED_CARD_COPIES) continue;
    const tier = cardTier(card);
    if (tier !== '传说') pools[tier].push(card.number);
  }
  return { pools, owned };
}

export interface VaultPoolStats {
  readonly total: number;
  readonly hasEpic: boolean;
  readonly missing: number;
}

export function getVaultPoolStats(save: CampaignSaveState): VaultPoolStats {
  const { pools, owned } = buildVaultPools(save);
  const numbers = tiers.flatMap(t => pools[t]);
  return {
    total: numbers.length,
    hasEpic: pools.史诗.length > 0,
    missing: numbers.filter(n => !owned[n]).length,
  };
}

export interface DrawVaultOptions {
  readonly guaranteeEpic?: boolean;
  readonly guaranteedNew?: number;
}

/** Draw without replacement. Star Road grants use the same pool without paid guarantees. */
export function drawRandomVaultCardsForSave(
  save: CampaignSaveState,
  count: number,
  random = Math.random,
  options?: DrawVaultOptions,
): string[] {
  if (count <= 0) return [];
  const { pools, owned } = buildVaultPools(save);
  const result: string[] = [];
  let needed = options?.guaranteedNew ?? 0;
  const take = (tier: VaultRarity, candidates: string[]) => {
    const n = candidates[Math.floor(random() * candidates.length)]!;
    pools[tier].splice(pools[tier].indexOf(n), 1);
    result.push(n);
    if (!owned[n]) needed--;
  };

  // Prefer a missing Epic so a single slot can meet both promises.
  if (options?.guaranteeEpic && pools.史诗.length) {
    const fresh = needed > 0 ? pools.史诗.filter(n => !owned[n]) : [];
    take('史诗', fresh.length ? fresh : pools.史诗);
  }
  while (result.length < count) {
    const fresh = needed > 0 && tiers.some(t => pools[t].some(n => !owned[n]));
    const active = tiers.filter(t => fresh ? pools[t].some(n => !owned[n]) : pools[t].length);
    if (!active.length) break;
    const weight = active.reduce((sum, t) => sum + VAULT_ODDS[t], 0);
    const roll = random() * weight;
    let threshold = 0;
    const tier = active.find(t => (threshold += VAULT_ODDS[t]) > roll) ?? active[active.length - 1]!;
    take(tier, fresh ? pools[tier].filter(n => !owned[n]) : pools[tier]);
  }
  // Conceal which slots were guaranteed.
  if (options?.guaranteeEpic || options?.guaranteedNew) {
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [result[i], result[j]] = [result[j]!, result[i]!];
    }
  }
  return result;
}

export interface VaultCrateResult {
  readonly ok: boolean;
  readonly reason?: string;
  readonly cards: readonly string[];
  readonly save: CampaignSaveState;
}

function persistVault(save: CampaignSaveState, cards: readonly string[]): VaultCrateResult {
  if (!saveCampaignSave(save)) {
    return { ok: false, reason: '未能保存盲匣进度，请重试。', cards: [], save: loadCampaignSave() };
  }
  return { ok: true, cards, save };
}

/** Payment and the exact offer are one save operation. No cards are granted yet. */
export function buyVaultCrate(random = Math.random): VaultCrateResult {
  const save = loadCampaignSave();
  if (save.pendingVaultCrate) {
    return { ok: false, reason: '请先领走上一匣的卡牌。', cards: [], save };
  }
  if (!save.unlockedSystems.includes('pod-tuner')) {
    return { ok: false, reason: '通关 4-3 后解锁秘库盲匣。', cards: [], save };
  }
  if (save.crystalAmber < VAULT_CRATE_PRICE) {
    return {
      ok: false,
      reason: `晶珀不足（开启秘库盲匣需要 ${VAULT_CRATE_PRICE}，当前 ${save.crystalAmber}）`,
      cards: [],
      save,
    };
  }
  const eligibleHouses = getVaultHouses(save);
  if (!eligibleHouses.length) {
    return { ok: false, reason: '通关章节首领后，才有可抽取的势力。', cards: [], save };
  }
  const pityBefore = getVaultEpicPity(save);
  const guaranteeEpic = pityBefore + 1 >= VAULT_EPIC_PITY_LIMIT;
  const cards = drawRandomVaultCardsForSave(save, VAULT_CRATE_SIZE, random, {
    guaranteeEpic, guaranteedNew: getVaultMastery(save).guaranteedNew,
  });
  if (cards.length === 0) {
    return {
      ok: false,
      reason: `当前已通关势力的可抽单卡均已集满（每张上限 ${MAX_OWNED_CARD_COPIES} 张）。`,
      cards: [],
      save,
    };
  }
  const hasEpic = cards.some((n) => {
    const card = CARD_BY_NUMBER.get(n);
    return card ? cardTier(card) === '史诗' : false;
  });
  save.crystalAmber -= VAULT_CRATE_PRICE;
  save.vaultEpicPity = hasEpic ? 0 : Math.min(VAULT_EPIC_PITY_LIMIT - 1, pityBefore + 1);
  save.pendingVaultCrate = { cards, revealed: [], pityBefore, pickCount: Math.min(VAULT_PICK_COUNT, cards.length) };
  return persistVault(save, cards);
}

export function revealVaultCard(number: string): VaultCrateResult {
  return revealVaultCards([number]);
}

/** Commit a batch in one write so "reveal all" can never leave half the batch visible. */
export function revealVaultCards(numbers: readonly string[]): VaultCrateResult {
  const save = loadCampaignSave();
  const offer = save.pendingVaultCrate;
  if (!offer || !numbers.length || new Set(numbers).size !== numbers.length ||
      numbers.some(n => !offer.cards.includes(n) || offer.revealed.includes(n))) {
    return { ok: false, reason: '这张牌已翻开或不在当前盲匣中。', cards: [], save };
  }
  offer.revealed.push(...numbers);
  addDiscoveries(save, numbers);
  return persistVault(save, offer.cards);
}

export function claimVaultCards(numbers: readonly string[]): VaultCrateResult {
  const save = loadCampaignSave();
  const offer = save.pendingVaultCrate;
  if (!offer || offer.revealed.length !== offer.cards.length) {
    return { ok: false, reason: '请先翻开全部卡牌。', cards: [], save };
  }
  const count = offer.pickCount ?? 1;
  if (numbers.length !== count || new Set(numbers).size !== count || !numbers.every(n => offer.cards.includes(n))) {
    return { ok: false, reason: `请在当前盲匣中选择 ${count} 张不同的卡牌。`, cards: [], save };
  }
  for (const n of numbers) addOwnedBonusCard(save, n);
  addDiscoveries(save, offer.revealed);
  delete save.pendingVaultCrate;
  return persistVault(save, numbers);
}

export interface SaveCustomPodResult {
  readonly ok: boolean;
  readonly errors: readonly string[];
  readonly save: CampaignSaveState;
}

/**
 * Computes the owned copy cap (1..2, or 1 for linked bundles) for every card of `houseId`
 * that the player actually owns and may slot into the Single-Card Pod Tuner.
 * Sources: all unlocked campaign pods of `houseId` + `ownedBonusCards` (or all legal cards at 156★ sandbox).
 * Cards with 0 owned copies are omitted.
 */
export function getTunerAvailableCardCaps(
  save: CampaignSaveState,
  houseId: HouseId,
): Readonly<Record<string, number>> {
  const caps: Record<string, number> = {};
  if (save.sandboxTunerUnlocked) {
    for (const num of PLAYABLE_HOUSE_POOL[houseId]) {
      caps[num] = cardCopyLimit(num);
    }
    return caps;
  }

  const ownedCounts = getOwnedCardCounts(save);
  for (const num of PLAYABLE_HOUSE_POOL[houseId]) {
    const cnt = ownedCounts[num] ?? 0;
    if (cnt <= 0) continue;
    const bundle = getCardBundle(num);
    if (bundle) {
      if (bundle.cards.every((member) => (ownedCounts[member] ?? 0) >= 1)) {
        caps[num] = 1;
      }
    } else {
      caps[num] = Math.min(MAX_OWNED_CARD_COPIES, cnt);
    }
  }
  return caps;
}

export function isTunerCardUnlocked(save: CampaignSaveState, number: string): boolean {
  const card = KEYFORGE_CARDS.find((c) => c.number === number);
  if (!card) return false;
  return (getTunerAvailableCardCaps(save, card.houseId)[number] ?? 0) >= 1;
}

export function validateTunerCardOwnership(
  save: CampaignSaveState,
  houseId: HouseId,
  cards: readonly string[],
): string[] {
  const caps = getTunerAvailableCardCaps(save, houseId);
  const used: Record<string, number> = {};
  for (const num of cards) used[num] = (used[num] ?? 0) + 1;
  const errors: string[] = [];
  for (const [num, cnt] of Object.entries(used)) {
    const cap = caps[num] ?? 0;
    if (cnt > cap) {
      const cardName = KEYFORGE_CARDS.find((c) => c.number === num)?.name ?? num;
      if (cap === 0) {
        errors.push(`尚未拥有「${cardName}」`);
      } else {
        errors.push(`「${cardName}」仅拥有 ${cap} 张（当前放入 ${cnt} 张）`);
      }
    }
  }
  return errors;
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
  const ownErrors = validateTunerCardOwnership(save, pod.houseId, cards);
  if (ownErrors.length > 0) {
    return { ok: false, errors: ownErrors, save };
  }
  addDiscoveries(save, [...(save.customPodCards[pod.id] ?? []), ...cards]);
  save.customPodCards[pod.id] = [...cards].sort();
  saveCampaignSave(save);
  return { ok: true, errors: [], save };
}

export function resolvePodCards(save: CampaignSaveState, pod: HousePod, allowCustom = true): readonly string[] {
  if (!allowCustom) return pod.cards;
  const custom = save.customPodCards[pod.id];
  if (custom && custom.length === 12) {
    const check = validateHousePod(pod.houseId, custom);
    if (check.ok && validateTunerCardOwnership(save, pod.houseId, custom).length === 0) return custom;
  }
  return pod.cards;
}

/**
 * Determines whether a campaign stage uses a fixed scenario deck (`fixed`),
 * a player-customizable 2-pod loadout (`2-pod`, e.g. 1-7 & 2-1), or full 3-pod assembly (`3-pod`, 2-2+).
 */
export function getStageLoadoutMode(stage: StageConfig): 'fixed' | '2-pod' | '3-pod' {
  if (stage.playerDeckMode === 'pod-assembly') return '3-pod';
  const hasDeterministicSetup = Boolean(stage.matchConfig.initialSetup?.player);
  if (stage.playerDeckMode === 'fixed-2-house' && !hasDeterministicSetup && !stage.matchConfig.tutorialId) {
    return '2-pod';
  }
  return 'fixed';
}

/**
 * Builds a valid 1-, 2-, or 3-house ArchonDeck for a campaign stage based on `stage.playerDeckMode`,
 * player loadout choices in 【势力舱库】, and any custom pod tuning overrides saved by the player.
 */
export function buildPlayerArchonDeckForStage(save: CampaignSaveState, stage: StageConfig): ArchonDeck {
  const loadoutMode = getStageLoadoutMode(stage);
  const allowCustom = loadoutMode !== 'fixed';
  const selectedPods: HousePod[] = [];

  if (loadoutMode === 'fixed' && stage.fixedPlayerPods && stage.fixedPlayerPods.length > 0) {
    for (const id of stage.fixedPlayerPods) {
      selectedPods.push(getPodById(id));
    }
  } else {
    const targetCount = loadoutMode === '2-pod' ? 2 : 3;
    const usedHouses = new Set<HouseId>();
    const addIfDistinct = (podId: string): void => {
      if (selectedPods.length >= targetCount) return;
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

    // Always respect the player's equipped 【势力舱库】 loadout first!
    for (const id of save.activeLoadoutPodIds) addIfDistinct(id);
    // Fill any remaining slot with stage defaults (for 2-pod stages) then unlocked pods
    if (stage.fixedPlayerPods) {
      for (const id of stage.fixedPlayerPods) addIfDistinct(id);
    }
    for (const id of save.unlockedPodIds) addIfDistinct(id);
    for (const fallbackId of ['pod-logos-scout', 'pod-untamed-bear', 'pod-brobnar-warsong']) {
      addIfDistinct(fallbackId);
    }
    if (selectedPods.length < targetCount) {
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
    houses: houses as unknown as ArchonDeck['houses'],
    cards,
    source: loadoutMode !== 'fixed' ? 'custom' : 'preset',
    favorite: false,
  };
}

export function setBattleSpeed(speed: 1 | 2): CampaignSaveState {
  const save = loadCampaignSave();
  save.battleSpeed = speed === 2 ? 2 : 1;
  saveCampaignSave(save);
  return save;
}
