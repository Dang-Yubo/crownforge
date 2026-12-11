import { KEYFORGE_CARDS, type HouseId, type KeyforgeCard } from '../shared/keyforge-cards.ts';

/** Special bundled card groups enforced across random generation & custom deck building. */
export const LOGOS_TIME_BUNDLE = ['111', '153'] as const; // 穿越自助 + 时间旅行者 (max 1 each, must appear together)
export const SANCTUM_HORSEMEN_BUNDLE = ['246', '247', '248', '249'] as const; // 四天启骑士 (max 1 each, must appear together)

const ALL_HOUSE_IDS: readonly HouseId[] = ['brobnar', 'dis', 'logos', 'mars', 'sanctum', 'shadows', 'untamed'];

/** Full 370-card pool across all 7 Houses (52–55 cards per House) for Custom Deck Builder & Random Generation. */
export const PLAYABLE_HOUSE_POOL: Readonly<Record<HouseId, readonly string[]>> = Object.fromEntries(
  ALL_HOUSE_IDS.map((h) => [
    h,
    KEYFORGE_CARDS.filter((c) => c.houseId === h)
      .map((c) => c.number)
      .sort((a, b) => a.localeCompare(b)),
  ]),
) as unknown as Record<HouseId, readonly string[]>;

/** Default curated 12-card pods used by the 4 classic preset Archon decks (each has 4..8 creatures). */
export const DEFAULT_HOUSE_PODS: Readonly<Record<HouseId, readonly string[]>> = {
  brobnar: ['001', '005', '009', '012', '014', '020', '021', '030', '032', '035', '046', '048'], // 5 creatures
  dis:     ['058', '059', '060', '061', '067', '075', '076', '081', '083', '092', '095', '102'], // 5 creatures
  logos:   ['109', '111', '113', '114', '116', '119', '124', '129', '136', '139', '142', '153'], // 4 creatures + Time Bundle
  mars:    ['160', '165', '173', '174', '177', '178', '182', '190', '193', '199', '204', '206'], // 5 creatures
  sanctum: ['215', '217', '227', '230', '233', '238', '239', '240', '244', '255', '257', '259'], // 7 creatures
  shadows: ['267', '269', '270', '271', '275', '276', '280', '281', '306', '307', '308', '314'], // 4 creatures
  untamed: ['321', '323', '332', '338', '345', '348', '350', '352', '353', '356', '358', '360'], // 8 creatures
};

export interface ArchonDeck {
  readonly id: string;
  name: string;
  readonly subtitle: string;
  readonly houses: readonly HouseId[];
  /** Card numbers (36 for standard 3-house decks; 12 or 24 for early campaign decks), preserving duplicates. */
  readonly cards: readonly string[];
  readonly source: 'preset' | 'random' | 'custom';
  favorite?: boolean;
}

const CARD_MAP = new Map<string, KeyforgeCard>(KEYFORGE_CARDS.map((c) => [c.number, c]));

export function getCardByNumber(number: string): KeyforgeCard {
  const found = CARD_MAP.get(number);
  if (!found) throw new Error(`Unknown KeyForge card number: ${number}`);
  return found;
}

function makePresetDeck(
  id: string,
  name: string,
  subtitle: string,
  houses: readonly [HouseId, HouseId, HouseId],
  overridePods?: Partial<Record<HouseId, readonly string[]>>,
): ArchonDeck {
  const cards: string[] = [];
  for (const h of houses) {
    const pod = [...(overridePods?.[h] ?? DEFAULT_HOUSE_PODS[h])].sort();
    cards.push(...pod);
  }
  return { id, name, subtitle, houses, cards, source: 'preset', favorite: false };
}

export const PRESET_DECKS: readonly ArchonDeck[] = [
  makePresetDeck('crown-anthem', '王冠战歌', '强攻压场 · 高盾守护 · 琥珀爆发', ['brobnar', 'sanctum', 'untamed']),
  makePresetDeck('shadow-vault', '暗影秘库', '诡计窃取 · 时空归档 · 冥府控场', ['shadows', 'logos', 'dis']),
  makePresetDeck(
    'star-citadel',
    '星际圣殿',
    '射线扫场 · 天启四骑 · 蛮族重击',
    ['mars', 'sanctum', 'brobnar'],
    { sanctum: ['215', '217', '227', '230', '233', '239', '246', '247', '248', '249', '255', '257'] }, // Includes Four Horsemen bundle (7 creatures)!
  ),
  makePresetDeck('wild-gambit', '荒野诡计', '极速产珀 · 遁行游击 · 牌库运转', ['untamed', 'shadows', 'logos']),
];

export interface PodValidation {
  readonly ok: boolean;
  readonly errors: string[];
  readonly creatureCount: number;
  readonly totalCount: number;
}

/** Strictly validates a 12-card House pod against all CrownForge deck rules. */
export function validateHousePod(houseId: HouseId, cardNumbers: readonly string[]): PodValidation {
  const errors: string[] = [];
  const counts: Record<string, number> = {};
  let creatures = 0;

  for (const num of cardNumbers) {
    const card = CARD_MAP.get(num);
    if (!card) {
      errors.push(`未知卡牌编号 #${num}`);
      continue;
    }
    if (card.houseId !== houseId) {
      errors.push(`「${card.name}」不属于当前势力`);
      continue;
    }
    counts[num] = (counts[num] ?? 0) + 1;
    if (card.type === '生物') creatures += 1;
  }

  if (cardNumbers.length !== 12) {
    errors.push(`需正好 12 张牌（当前 ${cardNumbers.length} 张）`);
  }
  if (creatures < 4 || creatures > 8) {
    errors.push(`生物牌数量须在 4–8 张之间（当前 ${creatures} 张）`);
  }
  for (const [num, cnt] of Object.entries(counts)) {
    if (cnt > 3) {
      errors.push(`同名卡牌「${getCardByNumber(num).name}」不能超过 3 张（当前 ${cnt} 张）`);
    }
  }

  // Logos Time Traveler + Help from Future Self bundle rule
  if (houseId === 'logos') {
    const c111 = counts['111'] ?? 0;
    const c153 = counts['153'] ?? 0;
    if (c111 > 1 || c153 > 1) {
      errors.push('「穿越自助」与「时间旅行者」在套牌中最多各 1 张');
    } else if ((c111 > 0) !== (c153 > 0)) {
      errors.push('「穿越自助」与「时间旅行者」必须捆绑同时出现');
    }
  }

  // Sanctum Four Horsemen bundle rule
  if (houseId === 'sanctum') {
    const hCounts = SANCTUM_HORSEMEN_BUNDLE.map((n) => counts[n] ?? 0);
    const anyPresent = hCounts.some((c) => c > 0);
    const allExactlyOne = hCounts.every((c) => c === 1);
    if (anyPresent && !allExactlyOne) {
      errors.push('圣堂「四天启骑士」（死亡/饥荒/瘟疫/战争）须全部一同出现且各 1 张');
    }
  }

  return { ok: errors.length === 0, errors, creatureCount: creatures, totalCount: cardNumbers.length };
}

/** Generates a 100% rule-compliant random 12-card pod for a single House. */
export function generateRandomHousePod(houseId: HouseId): string[] {
  const pool = [...PLAYABLE_HOUSE_POOL[houseId]];
  const result: string[] = [];
  const counts: Record<string, number> = {};

  const add = (num: string) => {
    result.push(num);
    counts[num] = (counts[num] ?? 0) + 1;
  };

  // Decide whether special bundle appears (30% chance when Logos or Sanctum is selected)
  const bundleSet = new Set<string>();
  if (houseId === 'logos') {
    bundleSet.add('111');
    bundleSet.add('153');
    if (Math.random() < 0.35) {
      add('111');
      add('153');
    }
  } else if (houseId === 'sanctum') {
    for (const n of SANCTUM_HORSEMEN_BUNDLE) bundleSet.add(n);
    if (Math.random() < 0.32) {
      for (const n of SANCTUM_HORSEMEN_BUNDLE) add(n);
    }
  }

  const normalPool = pool.filter((n) => !bundleSet.has(n));
  const normalCreatures = normalPool.filter((n) => getCardByNumber(n).type === '生物');
  const normalNonCreatures = normalPool.filter((n) => getCardByNumber(n).type !== '生物');

  const currentCreatures = () => result.filter((n) => getCardByNumber(n).type === '生物').length;
  const targetCreatures = Math.max(currentCreatures(), 4 + Math.floor(Math.random() * 5)); // 4..8

  const pickFrom = (candidates: string[]): string | null => {
    const eligible = candidates.filter((n) => (counts[n] ?? 0) < 3);
    if (eligible.length === 0) return null;
    return eligible[Math.floor(Math.random() * eligible.length)]!;
  };

  // Fill creatures up to targetCreatures (strictly in 4..8)
  while (currentCreatures() < targetCreatures && result.length < 12) {
    const pick = pickFrom(normalCreatures);
    if (!pick) break;
    add(pick);
  }

  // Fill remaining slots with non-creatures so creature count stays strictly within 4..8
  while (result.length < 12) {
    const pick = pickFrom(normalNonCreatures) ?? pickFrom(normalCreatures);
    if (!pick) break;
    add(pick);
  }

  // One-way bundle rule: if Untamed pod includes 巨熊长笛 (#340), guarantee at least 1 远古巨熊 (#345);
  // having 远古巨熊 (#345) does NOT require 巨熊长笛 (#340).
  if (houseId === 'untamed' && result.includes('340') && !result.includes('345')) {
    const crIdx = result.findIndex((n) => getCardByNumber(n).type === '生物');
    if (crIdx >= 0) {
      result[crIdx] = '345';
    }
  }

  result.sort();
  return result;
}

const ARCHON_ADJECTIVES = [
  '烈焰', '秘钥', '苍穹', '暗夜', '王冠', '铸魂', '星辰', '虚空', '铁血', '银辉', '圣耀', '荒原',
];
const ARCHON_NOUNS = [
  '统御者', '锻造师', '仲裁官', '先驱', '守望者', '征服者', '密使', '行者', '学者', '骑士', '领主', '秘典',
];

export function generateRandomArchonDeck(customName?: string): ArchonDeck {
  const allHouses: HouseId[] = ['brobnar', 'dis', 'logos', 'mars', 'sanctum', 'shadows', 'untamed'];
  for (let i = allHouses.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [allHouses[i], allHouses[j]] = [allHouses[j]!, allHouses[i]!];
  }
  const houses: [HouseId, HouseId, HouseId] = [allHouses[0]!, allHouses[1]!, allHouses[2]!];
  const cards: string[] = [];
  for (const h of houses) {
    cards.push(...generateRandomHousePod(h));
  }
  const adj = ARCHON_ADJECTIVES[Math.floor(Math.random() * ARCHON_ADJECTIVES.length)]!;
  const noun = ARCHON_NOUNS[Math.floor(Math.random() * ARCHON_NOUNS.length)]!;
  const id = `rand-${Date.now().toString(36)}-${Math.floor(Math.random() * 9999)}`;
  const hasHorsemen = cards.includes('246');
  const hasTime = cards.includes('153');
  const tag = hasHorsemen ? '含天启四骑士' : hasTime ? '含时间旅行者组合' : '随机三势力 36 张';
  return {
    id,
    name: customName ?? `${adj}${noun}`,
    subtitle: tag,
    houses,
    cards,
    source: 'random',
    favorite: false,
  };
}

export function getDeckCardObjects(deck: ArchonDeck): KeyforgeCard[] {
  return deck.cards.map((n) => getCardByNumber(n));
}

export function getDeckCardsByHouse(deck: ArchonDeck): Record<HouseId, KeyforgeCard[]> {
  const map = {} as Record<HouseId, KeyforgeCard[]>;
  for (const h of deck.houses) {
    map[h] = deck.cards
      .map((n) => getCardByNumber(n))
      .filter((c) => c.houseId === h)
      .sort((a, b) => a.number.localeCompare(b.number));
  }
  return map;
}
