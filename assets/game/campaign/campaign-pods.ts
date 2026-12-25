import type { HouseId } from '../../shared/keyforge-cards.ts';
import type { HousePod } from '../../shared/campaign-contracts.ts';
import { DIS_SIN_LORDS_BUNDLE } from '../../shared/card-bundles.ts';

// Keep the original shop identity so existing owners retain their purchase.
export const DIS_LEGENDARY_POD_ID = 'pod-dis-pitlord';

/**
 * All 23 Campaign House Pods:
 * - 2 Ch1 zero-jargon starter pods (Logos Scout, Untamed Bear)
 * - 21 Theme pods (7 Houses × 3 tiers: core, advanced, legendary)
 *
 * Every pod strictly satisfies CrownForge deck rules:
 * - Exactly 12 cards belonging to `pod.houseId`
 * - Creature count within [4, 8]
 * - Max 3 copies per card number
 * - Special bundles are either absent or complete, with one copy per member.
 */
export const CAMPAIGN_PODS: readonly HousePod[] = [
  /* ==================== Chapter 1 Special Starter Pods (2) ==================== */
  {
    id: 'pod-logos-scout',
    houseId: 'logos',
    name: '逻机 · 先遣勘探舱',
    subtitle: '零术语极简起手 · 抽牌控场 · 游击抢攻',
    tier: 'starter',
    // 6 creatures: 136, 139×2, 144×2, 145
    cards: ['110', '110', '124', '124', '129', '129', '136', '139', '139', '144', '144', '145'],
    unlockSource: 'initial',
  },
  {
    id: 'pod-untamed-bear',
    houseId: 'untamed',
    name: '狂兽 · 巨熊复苏舱',
    subtitle: '治疗协同 · 巨熊突袭 · 仙子产珀',
    tier: 'starter',
    // 7 creatures: 345×2, 350×2, 351×2, 360
    cards: ['332', '338', '338', '340', '345', '345', '350', '350', '351', '351', '360', '370'],
    unlockSource: 'stage',
    unlockStageId: '1-2',
  },

  /* ==================== Untamed Theme Pods (3) ==================== */
  {
    id: 'pod-untamed-swarm',
    houseId: 'untamed',
    name: '狂兽 · 尼弗兽群舱',
    subtitle: '满月铺场 · 尼弗联动 · 生物压制产珀',
    tier: 'core',
    // 7 creatures: 352, 353, 358, 359, 363×2, 364
    cards: ['319', '323', '335', '337', '352', '353', '358', '359', '363', '363', '364', '369'],
    unlockSource: 'stage',
    unlockStageId: '1-5',
  },
  {
    id: 'pod-untamed-witch',
    houseId: 'untamed',
    name: '狂兽 · 森巫秘仪舱',
    subtitle: '墓地回收 · 跨势施放 · 控场回手',
    tier: 'advanced',
    // 6 creatures: 347, 350, 356, 357, 367, 368
    cards: ['322', '327', '329', '338', '341', '342', '347', '350', '356', '357', '367', '368'],
    unlockSource: 'shop',
    unlockStageId: '1-5',
    shopPrice: 180,
  },
  {
    id: 'pod-untamed-legend',
    houseId: 'untamed',
    name: '狂兽 · 原初古树舱',
    subtitle: '丰饶狂潮 · 即时锻冠 · 森巫无限回环',
    tier: 'legendary',
    // 7 creatures: 346, 347, 349, 351, 362, 367, 368
    cards: ['321', '323', '325', '329', '341', '346', '347', '349', '351', '362', '367', '368'],
    unlockSource: 'shop',
    unlockStageId: '1-7',
    shopPrice: 340,
  },

  /* ==================== Brobnar Theme Pods (3) ==================== */
  {
    id: 'pod-brobnar-warsong',
    houseId: 'brobnar',
    name: '蛮族 · 战歌冲锋舱',
    subtitle: '战歌连击 · 重整强攻 · 战利品产珀',
    tier: 'core',
    // 5 creatures: 030, 033, 035, 046, 048
    cards: ['001', '010', '012', '014', '018', '022', '030', '033', '035', '046', '048', '050'],
    unlockSource: 'stage',
    unlockStageId: '2-1',
  },
  {
    id: 'pod-brobnar-cannon',
    houseId: 'brobnar',
    name: '蛮族 · 熔岩重炮舱',
    subtitle: '火炮轰击 · 全场清扫 · 战争宝箱爆发',
    tier: 'advanced',
    // 5 creatures: 029, 031, 032, 036, 039
    cards: ['005', '009', '013', '019', '020', '021', '027', '029', '031', '032', '036', '039'],
    unlockSource: 'shop',
    unlockStageId: '2-5',
    shopPrice: 180,
  },
  {
    id: 'pod-brobnar-dragon',
    houseId: 'brobnar',
    name: '蛮族 · 凯里菲龙巢舱',
    subtitle: '巨龙降世 · 峭壁威压 · 方尖铁塔加费',
    tier: 'legendary',
    // 6 creatures: 028, 037, 038, 042, 044, 047
    cards: ['001', '006', '008', '015', '023', '028', '037', '038', '042', '044', '047', '051'],
    unlockSource: 'shop',
    unlockStageId: '2-7',
    shopPrice: 360,
  },

  /* ==================== Shadows Theme Pods (3) ==================== */
  {
    id: 'pod-shadows-heist',
    houseId: 'shadows',
    name: '暗影 · 暗巷劫掠舱',
    subtitle: '诱导窃珀 · 瘴气拖冠 · 遁行游击',
    tier: 'core',
    // 6 creatures: 306, 308, 311, 314, 315×2
    cards: ['267', '270', '271', '275', '276', '281', '306', '308', '311', '314', '315', '315'],
    unlockSource: 'stage',
    unlockStageId: '3-1',
  },
  {
    id: 'pod-shadows-venom',
    houseId: 'shadows',
    name: '暗影 · 毒刃刺杀舱',
    subtitle: '剧毒斩杀 · 刺针补刀 · 自我之影护阵',
    tier: 'advanced',
    // 5 creatures: 296, 297, 301, 304, 310
    cards: ['268', '269', '274', '280', '290', '293', '296', '297', '301', '304', '310', '318'],
    unlockSource: 'shop',
    unlockStageId: '3-5',
    shopPrice: 200,
  },
  {
    id: 'pod-shadows-bruno',
    houseId: 'shadows',
    name: '暗影 · 布鲁诺黑市舱',
    subtitle: '教父抢占 · 黑暗钥匙 · 毒刺号反制',
    tier: 'legendary',
    // 6 creatures: 299, 302, 303, 307, 309, 313
    cards: ['273', '282', '283', '289', '295', '299', '302', '303', '307', '309', '313', '316'],
    unlockSource: 'shop',
    unlockStageId: '3-7',
    shopPrice: 380,
  },

  /* ==================== Logos Theme Pods (3) ==================== */
  {
    id: 'pod-logos-archive',
    houseId: 'logos',
    name: '逻机 · 量子档案舱',
    subtitle: '高效归档 · 相位跨势 · 泰坦机工降费',
    tier: 'core',
    // 6 creatures: 139, 142, 147, 151, 154, 156
    cards: ['114', '116', '117', '119', '123', '129', '139', '142', '147', '151', '154', '156'],
    unlockSource: 'stage',
    unlockStageId: '4-1',
  },
  {
    id: 'pod-logos-time',
    houseId: 'logos',
    name: '逻机 · 时空跃迁舱',
    subtitle: '时间旅行者套装 · 虫洞过牌 · 莫比乌斯循环',
    tier: 'advanced',
    // 5 creatures: 137, 140, 145, 153, 155 (includes Time Bundle '111' + '153')
    cards: ['111', '112', '118', '121', '125', '130', '137', '140', '145', '153', '155', '158'],
    unlockSource: 'shop',
    unlockStageId: '4-5',
    shopPrice: 200,
  },
  {
    id: 'pod-logos-madlab',
    houseId: 'logos',
    name: '逻机 · 疯狂实验室舱',
    subtitle: '通行证爆抽 · 次元门窃收 · 中子鲨鱼清场',
    tier: 'legendary',
    // 5 creatures: 143, 146, 150, 152, 154
    cards: ['108', '113', '115', '120', '131', '133', '143', '146', '150', '152', '154', '159'],
    unlockSource: 'shop',
    unlockStageId: '4-7',
    shopPrice: 400,
  },

  /* ==================== Mars Theme Pods (3) ==================== */
  {
    id: 'pod-mars-ray',
    houseId: 'mars',
    name: '火星 · 赤星射线舱',
    subtitle: '母炮齐射 · 轨道轰炸 · 软着陆快攻',
    tier: 'core',
    // 5 creatures: 193, 195, 199, 204, 205
    cards: ['160', '165', '172', '177', '178', '187', '193', '195', '199', '204', '205', '211'],
    unlockSource: 'stage',
    unlockStageId: '5-1',
  },
  {
    id: 'pod-mars-hive',
    houseId: 'mars',
    name: '火星 · 晶体蜂城舱',
    subtitle: '蜂城翻倍收获 · 史密斯连动 · 群体诱拐',
    tier: 'advanced',
    // 6 creatures: 190, 195, 196, 201, 202, 207
    cards: ['161', '169', '179', '180', '181', '182', '190', '195', '196', '201', '202', '207'],
    unlockSource: 'shop',
    unlockStageId: '5-5',
    shopPrice: 220,
  },
  {
    id: 'pod-mars-zorg',
    houseId: 'mars',
    name: '火星 · 佐格母舰舱',
    subtitle: '定向诱拐锻冠 · 精神网络窃珀 · 以太蜘蛛封锁',
    tier: 'legendary',
    // 5 creatures: 192, 197, 200, 203, 206
    cards: ['166', '171', '173', '174', '182', '189', '192', '197', '200', '203', '206', '209'],
    unlockSource: 'shop',
    unlockStageId: '5-7',
    shopPrice: 420,
  },

  /* ==================== Dis Theme Pods (3) ==================== */
  {
    id: 'pod-dis-reaper',
    houseId: 'dis',
    name: '冥府 · 窃魂收割舱',
    subtitle: '控制弱者 · 窃魂清除 · 精准点杀',
    tier: 'core',
    // 6 creatures: 081, 083, 092, 096, 098, 102
    cards: ['055', '058', '062', '067', '073', '076', '081', '083', '092', '096', '098', '102'],
    unlockSource: 'stage',
    unlockStageId: '6-1',
  },
  {
    id: 'pod-dis-chains',
    houseId: 'dis',
    name: '冥府 · 狱火枷锁舱',
    subtitle: '碎梦加费 · 魅魔压手 · 亡者大军回手',
    tier: 'advanced',
    // 6 creatures: 082, 085, 095, 099, 101, 103
    cards: ['054', '060', '061', '064', '071', '075', '082', '085', '095', '099', '101', '103'],
    unlockSource: 'shop',
    unlockStageId: '6-5',
    shopPrice: 220,
  },
  {
    id: DIS_LEGENDARY_POD_ID,
    houseId: 'dis',
    name: '冥府 · 三宗罪审判舱',
    subtitle: '深渊领主护阵，三位罪主收获时分别可摧毁力量为 1、2、3 的生物。',
    tier: 'legendary',
    // Seven creatures. Pitlord guards adjacent reapers; Arise! recovers them after a wipe.
    cards: ['054', '059', '066', '075', '087', ...DIS_SIN_LORDS_BUNDLE, '093', '094', '100', '105'],
    unlockSource: 'shop',
    unlockStageId: '6-7',
    shopPrice: 440,
  },

  /* ==================== Sanctum Theme Pods (3) ==================== */
  {
    id: 'pod-sanctum-shield',
    houseId: 'sanctum',
    name: '圣堂 · 圣盾堡垒舱',
    subtitle: '高甲守护 · 治疗产珀 · 善行爆发',
    tier: 'core',
    // 6 creatures: 238, 239, 244, 255, 257, 259
    cards: ['215', '225', '227', '230', '233', '238', '239', '244', '255', '257', '259', '265'],
    unlockSource: 'stage',
    unlockStageId: '7-1',
  },
  {
    id: 'pod-sanctum-roundtable',
    houseId: 'sanctum',
    name: '圣堂 · 圆桌圣骑舱',
    subtitle: '圆桌嘲讽 · 天堂门阶控珀 · 骑士冲锋',
    tier: 'advanced',
    // 6 creatures: 240, 241, 243, 250, 251, 252
    cards: ['214', '217', '219', '220', '235', '240', '241', '243', '250', '251', '252', '266'],
    unlockSource: 'shop',
    unlockStageId: '7-5',
    shopPrice: 240,
  },
  {
    id: 'pod-sanctum-horsemen',
    houseId: 'sanctum',
    name: '圣堂 · 天启四骑舱',
    subtitle: '死亡/饥荒/瘟疫/战争四骑齐临 · 7-7终局荣耀',
    tier: 'legendary',
    // 6 creatures: 246, 247, 248, 249 (Four Horsemen Bundle!), 256, 261
    cards: ['217', '221', '228', '230', '235', '246', '247', '248', '249', '256', '261', '263'],
    unlockSource: 'shop',
    unlockStageId: '7-7',
    shopPrice: 460,
  },
];

const POD_MAP = new Map<string, HousePod>(CAMPAIGN_PODS.map((p) => [p.id, p]));

export function getPodById(id: string): HousePod {
  const found = POD_MAP.get(id);
  if (!found) {
    throw new Error(`Unknown campaign HousePod id: ${id}`);
  }
  return found;
}

export function getPodsByHouse(houseId: HouseId): readonly HousePod[] {
  return CAMPAIGN_PODS.filter((p) => p.houseId === houseId);
}
