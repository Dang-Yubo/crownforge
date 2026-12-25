import type { UiInstance } from '@forgeax/engine/ui';
import { getDiscoveredCards, loadCampaignSave } from '../game/campaign/campaign-storage.ts';
import { getAllDecks } from '../game/deck-storage.ts';
import { cardTier, rarityLabel } from '../shared/card-rarity.ts';
import { resolveCharacterBustPath } from '../shared/campaign-contracts.ts';
import {
  KEYFORGE_CARDS,
  KEYFORGE_HOUSES,
  type CardTypeZh,
  type HouseId,
  type KeyforgeCard,
} from '../shared/keyforge-cards.ts';

type HouseFilter = 'all' | HouseId;
type TypeFilter = 'all' | CardTypeZh;
type AmberFilter = 'all' | '0' | '1' | '2+';
export type CodexTab = 'cards' | 'lore';

const HOUSE_ICON_PATH: Record<HouseId, string> = Object.fromEntries(
  KEYFORGE_HOUSES.map((h) => [h.id, h.icon]),
) as Record<HouseId, string>;

interface HouseLoreEntry {
  readonly houseId: HouseId;
  readonly chapter: number;
  readonly stampStageId: string;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly biome: string;
  readonly philosophy: string;
  readonly lore: string;
  readonly leaders: readonly { readonly name: string; readonly cardNumber: string }[];
}

interface CameoLoreEntry {
  readonly id: string;
  readonly nameZh: string;
  readonly nameEn: string;
  readonly cameoStageId: string;
  readonly figure: string;
  readonly lore: string;
  readonly rewardNote: string;
}

const HOUSE_LORE_ENTRIES: readonly HouseLoreEntry[] = [
  {
    houseId: 'untamed',
    chapter: 1,
    stampStageId: '1-7',
    nameZh: '狂兽',
    nameEn: 'Untamed',
    biome: '第一章 · 翡翠林海（狂兽密林盆地）',
    philosophy: '野性共鸣 · 满月铺场 · 墓地循环与即时锻冠',
    lore: '拒绝被文明驯服的林海众灵与上古野兽栖息于熔炉世界最葱郁的盆地。女巫、妖精与远古巨熊遵循自然循环，在满月之下爆发惊人的产珀速度与跨阶段锻冠奇迹。',
    leaders: [
      { name: '远古巨熊', cardNumber: '345' },
      { name: '荒野森巫', cardNumber: '347' },
      { name: '蘑菇人', cardNumber: '362' },
    ],
  },
  {
    houseId: 'brobnar',
    chapter: 2,
    stampStageId: '2-7',
    nameZh: '蛮族',
    nameEn: 'Brobnar',
    biome: '第二章 · 碎岩熔谷（蛮族火山峭壁）',
    philosophy: '以战养珀 · 高力铁拳 · 战歌连击与烈焰清场',
    lore: '豪迈喧嚣的巨人与矮人部族盘踞在终年喷涌熔岩的断崖堡垒中。他们崇尚最纯粹的正面搏杀——每一次撼地重锤与咆哮战歌，都能从对手残阵中砸出闪亮的琥珀。',
    leaders: [
      { name: '峭壁之王', cardNumber: '038' },
      { name: '凯里菲巨龙', cardNumber: '037' },
      { name: '重击斯迈什', cardNumber: '046' },
    ],
  },
  {
    houseId: 'shadows',
    chapter: 3,
    stampStageId: '3-7',
    nameZh: '暗影',
    nameEn: 'Shadows',
    biome: '第三章 · 雾港黑市（暗影迷雾回廊）',
    philosophy: '窃珀反制 · 遁行游击 · 瘴气拖冠与黑市交易',
    lore: '在霓虹灯火与浓雾交织的地下运河与铁道间，盗贼公会用精巧的机关与无声的袖剑维系着暗巷秩序。他们不屑正面硬碰，却能在眨眼之间将对手积攒的琥珀尽数顺走。',
    leaders: [
      { name: '老布鲁诺', cardNumber: '307' },
      { name: '小刀麦克', cardNumber: '302' },
      { name: '老鼠麦格达', cardNumber: '303' },
    ],
  },
  {
    houseId: 'logos',
    chapter: 4,
    stampStageId: '4-7',
    nameZh: '逻机',
    nameEn: 'Logos',
    biome: '第四章 · 量子学院（逻机齿轮高塔）',
    philosophy: '极限过牌 · 归档演算 · 时空跃迁与精密控场',
    lore: '熔炉世界最疯狂的科学家、半机械学者与人工智能齐聚喋语高塔。他们将真理写入量子档案，随时调取跨回合王牌，甚至不惜打翻茶杯去撬动时间线的因果。',
    leaders: [
      { name: '书顿博士', cardNumber: '139' },
      { name: '母机', cardNumber: '145' },
      { name: '时间旅行者', cardNumber: '153' },
    ],
  },
  {
    houseId: 'mars',
    chapter: 5,
    stampStageId: '5-7',
    nameZh: '火星',
    nameEn: 'Mars',
    biome: '第五章 · 赤星停泊港（火星晶巢高地）',
    philosophy: '同源联动 · 轨道轰炸 · 诱拐归档与晶巢共振',
    lore: '骄傲的绿皮火星长老们将整座红色隔离穹顶搬进了熔炉世界，坚信自己仍是宇宙最高文明。从滑稽的伪装特工到毁天灭地的母舰牵引光束，火星阵列一旦成型便势不可挡。',
    leaders: [
      { name: '最高长老佐格', cardNumber: '206' },
      { name: '“约翰·史密斯”', cardNumber: '195' },
      { name: '以太蜘蛛', cardNumber: '192' },
    ],
  },
  {
    houseId: 'dis',
    chapter: 6,
    stampStageId: '6-7',
    nameZh: '冥府',
    nameEn: 'Dis',
    biome: '第六章 · 冥火断崖（冥府黑铁裂谷）',
    philosophy: '枷锁压制 · 窃魂弃牌 · 清场控珀与恶魔契约',
    lore: '炽热的黑铁裂隙深处回荡着铁链撞击与小鬼窃笑。冥府恶魔以灵魂与琥珀为薪柴，擅长用枷锁、碎梦鞭梢与冥府通路折磨贪婪的统御者，迫使对手在代价与收益间艰难抉择。',
    leaders: [
      { name: '深渊领主', cardNumber: '093' },
      { name: '霸主格利金', cardNumber: '087' },
      { name: '尘埃小鬼', cardNumber: '083' },
    ],
  },
  {
    houseId: 'sanctum',
    chapter: 7,
    stampStageId: '7-7',
    nameZh: '圣堂',
    nameEn: 'Sanctum',
    biome: '第七章 · 云端圣殿（圣堂浮空光桥）',
    philosophy: '高甲嘲讽 · 治疗护阵 · 抢占守珀与天启圣裁',
    lore: '悬浮于万丈云海之上的金顶圣堂由铁甲骑士与天使护卫镇守。他们高举光盾庇护相邻战友、以圆桌之誓稳固战线，并在最高审判庭中供奉着令全熔炉世界敬畏的天启四骑士。',
    leaders: [
      { name: '死亡天启骑士', cardNumber: '246' },
      { name: '勇士阿纳菲尔', cardNumber: '239' },
      { name: '指挥官雷米尔', cardNumber: '241' },
    ],
  },
];

const CAMEO_LORE_ENTRIES: readonly CameoLoreEntry[] = [
  {
    id: 'cameo-saurian',
    nameZh: '蜥蜴人共和',
    nameEn: 'Saurian Republic',
    cameoStageId: '1-3',
    figure: '克劳狄乌斯 · 共和考古学者',
    lore: '博学傲然的远古恐龙贵族。克劳狄乌斯深入翡翠林海考据建筑师遗碑，首次揭示真王冠「左翼·右翼·中央核心」三片合一的秘史。',
    rewardNote: '1-3 启封《熔炉秘典》',
  },
  {
    id: 'cameo-ekwidon',
    nameZh: '蝰蜳商盟',
    nameEn: 'Ekwidon',
    cameoStageId: '2-3',
    figure: '格鲁克 · 晶珀商队行商',
    lore: '信奉「礼物必须等价交换」的跨界大商团。商人格鲁克在火山隘口获救后，为你常驻开启蝰蜳琥珀工坊，供应 14 枚远古圣物与传说势力舱。',
    rewardNote: '2-3 开启蝰蜳琥珀工坊 + 圣物槽 1',
  },
  {
    id: 'cameo-unfathomable',
    nameZh: '深渊未明',
    nameEn: 'Unfathomable',
    cameoStageId: '3-3',
    figure: '深渊潮汐石碑 · 暗海遗响',
    lore: '潜藏于无尽暗海之下的深海秘族。一块渗出幽蓝海雾的潮汐石碑现身黑市拍卖台，平息其低语后开启了雾港地下的星冕试炼馆。',
    rewardNote: '3-3 开启星冕试炼馆',
  },
  {
    id: 'cameo-geistoid',
    nameZh: '灵骸构装',
    nameEn: 'Geistoid',
    cameoStageId: '4-3',
    figure: '灵骸废品堆低语 · 拾荒灵核',
    lore: '诞生于废弃零件与遗忘造物中的奇异灵体。它们教会你在拆解与重组中赋予旧牌新生命，令势力舱得以突破固定配比进行单卡微调。',
    rewardNote: '4-3 解锁单卡微调台 + 秘库盲匣',
  },
  {
    id: 'cameo-star-alliance',
    nameZh: '星际联盟',
    nameEn: 'Star Alliance',
    cameoStageId: '5-3',
    figure: '「量子号」探索舰应急信标',
    lore: '跨越星海的联合探索舰队。迫降火星沙丘的量子号黑匣信标为你授权了双圣物共鸣接口与 2× 量子加速战斗倍速。',
    rewardNote: '5-3 解锁圣物槽 2 + 2× 战斗倍速',
  },
  {
    id: 'cameo-skyborn',
    nameZh: '天穹空贼',
    nameEn: 'Skyborn',
    cameoStageId: '6-7',
    figure: '霍克船长 · 天穹号飞艇舰长',
    lore: '驾驭浮空飞艇纵横云海的潇洒空贼团。在冥府裂隙崩塌之际，霍克船长俯冲抛下绳梯，将你与伙伴一路送抵云端浮空圣堂。',
    rewardNote: '6-7 通关冥府启封云端航线',
  },
  {
    id: 'cameo-redemption',
    nameZh: '赎罪秘团',
    nameEn: 'Redemption',
    cameoStageId: '7-3',
    figure: '十一圣印密室 · 圣堂觉醒派',
    lore: '隐匿于圣堂光辉背后的秘密结社。指挥官雷米尔揭示了十一道圣印与纯白回响的隐秘，亲手为你点亮第 3 圣物槽以迎战中央锻塔。',
    rewardNote: '7-3 解锁第 3 圣物槽',
  },
];

export interface CodexController {
  open(tab?: CodexTab): void;
  setBackLabel(label: string): void;
}

export function installCardCodex(
  root: ShadowRoot,
  ui: Pick<UiInstance, 'signal' | 'resourceUrl'>,
): CodexController {
  const doc = root.ownerDocument;
  const screen = root.querySelector<HTMLElement>('[data-screen="codex"]');
  const grid = root.querySelector<HTMLElement>('[data-ui-part="codex-grid"]');
  const emptyMsg = root.querySelector<HTMLElement>('[data-ui-part="codex-empty"]');
  const countEl = root.querySelector<HTMLElement>('[data-ui-part="codex-count"]');
  const searchInput = root.querySelector<HTMLInputElement>('[data-ui-part="codex-search"]');
  const searchWrap = root.querySelector<HTMLElement>('[data-ui-part="codex-search-wrap"]');
  const backBtn = root.querySelector<HTMLButtonElement>('[data-ui-part="codex-back-btn"]');
  const cardsView = root.querySelector<HTMLElement>('[data-ui-part="codex-cards-view"]');
  const loreView = root.querySelector<HTMLElement>('[data-ui-part="codex-lore-view"]');
  const loreStampCountEl = root.querySelector<HTMLElement>('[data-ui-part="codex-lore-stamp-count"]');
  const loreHousesGrid = root.querySelector<HTMLElement>('[data-ui-part="codex-lore-houses"]');
  const loreCameosGrid = root.querySelector<HTMLElement>('[data-ui-part="codex-lore-cameos"]');
  const template = root.querySelector<HTMLTemplateElement>('template[data-ui-template="codex-card"]');

  const detailCard = root.querySelector<HTMLElement>('[data-ui-part="detail-card"]');
  const detailHouseIcon = root.querySelector<HTMLImageElement>('[data-ui-part="detail-house-icon"]');
  const detailName = root.querySelector<HTMLElement>('[data-ui-part="detail-name"]');
  const detailSub = root.querySelector<HTMLElement>('[data-ui-part="detail-sub"]');
  const detailAmberText = root.querySelector<HTMLElement>('[data-ui-part="detail-amber-text"]');
  const detailArt = root.querySelector<HTMLImageElement>('[data-ui-part="detail-art"]');
  const detailSealed = root.querySelector<HTMLElement>('[data-ui-part="detail-sealed"]');
  const detailEmpty = root.querySelector<HTMLElement>('[data-ui-part="detail-empty"]');
  const detailPos = root.querySelector<HTMLElement>('[data-ui-part="detail-pos"]');

  if (
    !screen || !grid || !emptyMsg || !countEl || !searchInput || !searchWrap || !backBtn ||
    !cardsView || !loreView || !loreStampCountEl || !loreHousesGrid || !loreCameosGrid ||
    !template || !detailCard || !detailHouseIcon || !detailName || !detailSub ||
    !detailAmberText || !detailArt || !detailSealed || !detailEmpty || !detailPos
  ) {
    throw new Error('CrownForge codex markup is incomplete');
  }

  const modeTabs = [...screen.querySelectorAll<HTMLButtonElement>('[data-codex-tab]')];
  const houseButtons = [...screen.querySelectorAll<HTMLButtonElement>('[data-house-filter]')];
  const typeButtons = [...screen.querySelectorAll<HTMLButtonElement>('[data-type-filter]')];
  const amberButtons = [...screen.querySelectorAll<HTMLButtonElement>('[data-amber-filter]')];

  // Resolve companion URLs for all 7 house emblems once
  const houseIconUrl: Record<HouseId, string> = { ...HOUSE_ICON_PATH };
  for (const h of KEYFORGE_HOUSES) {
    const resolved = ui.resourceUrl(h.icon);
    if (resolved.ok) {
      houseIconUrl[h.id] = resolved.value;
    } else {
      const staticImg = screen.querySelector<HTMLImageElement>(
        `[data-house-filter="${h.id}"] img`,
      );
      const fallbackSrc = staticImg?.getAttribute('src');
      if (fallbackSrc) houseIconUrl[h.id] = fallbackSrc;
    }
  }

  const cardArtUrl = (cardNumber: string): string => {
    const rel = `images/cards/${cardNumber}.webp`;
    const resolved = ui.resourceUrl(rel);
    return resolved.ok ? resolved.value : rel;
  };

  const bustArtUrl = (
    portraitCard?: string,
    house?: HouseId | 'neutral',
    speakerName?: string,
  ): string => {
    const rel = resolveCharacterBustPath(undefined, portraitCard, house, speakerName);
    const resolved = ui.resourceUrl(rel);
    return resolved.ok ? resolved.value : rel;
  };

  let activeTab: CodexTab = 'cards';
  let houseFilter: HouseFilter = 'all';
  let typeFilter: TypeFilter = 'all';
  let amberFilter: AmberFilter = 'all';
  let query = '';
  let filtered: KeyforgeCard[] = [...KEYFORGE_CARDS];
  let selectedNumber: string = KEYFORGE_CARDS[0]?.number ?? '001';
  let discovered = new Set<string>();

  const renderLoreView = () => {
    const save = loadCampaignSave();
    const isStamped = (stageId: string): boolean =>
      save.loreStamps.includes(stageId) || Boolean(save.clearedStages[stageId]);

    let unlockedStamps = 0;
    const totalStamps = HOUSE_LORE_ENTRIES.length + CAMEO_LORE_ENTRIES.length;

    const houseNodes: HTMLElement[] = [];
    for (const entry of HOUSE_LORE_ENTRIES) {
      const stamped = isStamped(entry.stampStageId);
      if (stamped) unlockedStamps += 1;

      const card = doc.createElement('article');
      card.className = 'lore-house-card' + (stamped ? ' is-stamped' : '');
      card.setAttribute('data-house', entry.houseId);

      const head = doc.createElement('div');
      head.className = 'lore-card-head';

      const idBox = doc.createElement('div');
      idBox.className = 'lore-house-id';
      const ico = doc.createElement('img');
      ico.className = 'lore-house-ico';
      ico.src = houseIconUrl[entry.houseId];
      ico.alt = entry.nameZh;

      const titles = doc.createElement('div');
      const nameEl = doc.createElement('strong');
      nameEl.className = 'lore-house-name';
      nameEl.textContent = `${entry.nameZh} · ${entry.nameEn}`;
      const subEl = doc.createElement('span');
      subEl.className = 'lore-house-sub';
      subEl.textContent = entry.biome;
      titles.append(nameEl, subEl);
      idBox.append(ico, titles);

      const stamp = doc.createElement('span');
      stamp.className = 'lore-stamp-badge' + (stamped ? ' unlocked' : '');
      stamp.textContent = stamped ? `✦ 第${entry.chapter}章金印已启封` : `通关 ${entry.stampStageId} 启封金印`;
      head.append(idBox, stamp);

      const phil = doc.createElement('div');
      phil.className = 'lore-meta-line';
      phil.textContent = `信条与流派：${entry.philosophy}`;

      const body = doc.createElement('p');
      body.className = 'lore-body-text';
      body.textContent = entry.lore;

      const leaders = doc.createElement('div');
      leaders.className = 'lore-leaders-row';
      for (const leader of entry.leaders) {
        const chip = doc.createElement('span');
        chip.className = 'lore-leader-chip';
        const ring = doc.createElement('span');
        ring.className = 'lore-bust-ring';
        const img = doc.createElement('img');
        img.src = bustArtUrl(leader.cardNumber, entry.houseId, leader.name);
        img.alt = leader.name;
        ring.append(img);
        const lbl = doc.createElement('span');
        lbl.textContent = leader.name;
        chip.append(ring, lbl);
        leaders.append(chip);
      }

      card.append(head, phil, body, leaders);
      houseNodes.push(card);
    }

    const cameoNodes: HTMLElement[] = [];
    for (const cameo of CAMEO_LORE_ENTRIES) {
      const stamped = isStamped(cameo.cameoStageId);
      if (stamped) unlockedStamps += 1;

      const card = doc.createElement('article');
      card.className = 'lore-cameo-card' + (stamped ? ' is-stamped' : '');

      const head = doc.createElement('div');
      head.className = 'lore-card-head';
      const idWrap = doc.createElement('div');
      idWrap.className = 'lore-house-id';
      const bustRing = doc.createElement('span');
      bustRing.className = 'lore-bust-ring is-cameo';
      const bustImg = doc.createElement('img');
      bustImg.src = bustArtUrl(undefined, 'neutral', cameo.figure);
      bustImg.alt = cameo.figure;
      bustRing.append(bustImg);

      const titles = doc.createElement('div');
      const nameEl = doc.createElement('strong');
      nameEl.className = 'lore-house-name';
      nameEl.textContent = `${cameo.nameZh} (${cameo.nameEn})`;
      const subEl = doc.createElement('span');
      subEl.className = 'lore-house-sub';
      subEl.textContent = stamped ? cameo.figure : '？？？ · 尚未相遇的远方奇遇';
      titles.append(nameEl, subEl);
      idWrap.append(bustRing, titles);

      const stamp = doc.createElement('span');
      stamp.className = 'lore-stamp-badge' + (stamped ? ' unlocked' : '');
      stamp.textContent = stamped ? '✦ 奇遇金印' : `通关 ${cameo.cameoStageId} 启封`;
      head.append(idWrap, stamp);

      const body = doc.createElement('p');
      body.className = 'lore-body-text';
      body.textContent = stamped
        ? cameo.lore
        : '这段隐秘尚未揭晓——继续推进主线旅程并在旅途中与其相遇后，秘典将自动铭刻这段往事。';

      const note = doc.createElement('div');
      note.className = 'lore-meta-line';
      note.textContent = stamped ? cameo.rewardNote : `启封条件：推进至 ${cameo.cameoStageId} 并通过试炼`;

      card.append(head, body, note);
      cameoNodes.push(card);
    }

    loreStampCountEl.textContent = `已启封金色章节印章：${unlockedStamps} / ${totalStamps}`;
    loreHousesGrid.replaceChildren(...houseNodes);
    loreCameosGrid.replaceChildren(...cameoNodes);
  };

  const setActiveTab = (tab: CodexTab) => {
    activeTab = tab;
    for (const btn of modeTabs) {
      const active = btn.getAttribute('data-codex-tab') === tab;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    }
    cardsView.hidden = tab !== 'cards';
    searchWrap.hidden = tab !== 'cards';
    loreView.hidden = tab !== 'lore';
    if (tab === 'cards') {
      discovered = getDiscoveredCards(loadCampaignSave(), getAllDecks());
      renderGrid();
    } else {
      renderLoreView();
      countEl.textContent = '七族 · 客串风物志';
    }
  };

  const setActiveHouseButtons = () => {
    for (const btn of houseButtons) {
      const active = btn.getAttribute('data-house-filter') === houseFilter;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', String(active));
    }
  };

  const setActiveFilterButtons = (buttons: HTMLButtonElement[], attr: string, value: string) => {
    for (const btn of buttons) {
      btn.classList.toggle('active', btn.getAttribute(attr) === value);
    }
  };

  const renderDetail = (card: KeyforgeCard | undefined, indexInFiltered: number) => {
    const known = !!card && discovered.has(card.number);
    detailHouseIcon.hidden = !card;
    detailSealed.hidden = !card || known;
    detailEmpty.hidden = !!card;
    detailArt.hidden = !known;
    detailAmberText.hidden = !known;
    if (!known) {
      detailArt.removeAttribute('src');
      detailArt.alt = '';
      detailAmberText.textContent = '';
      detailAmberText.classList.remove('has-amber');
    }
    if (!card) {
      detailCard.removeAttribute('data-house');
      detailName.textContent = '暂无卡牌';
      detailSub.textContent = '请调整筛选条件';
      detailPos.textContent = '0 / 0';
      return;
    }

    detailCard.setAttribute('data-house', card.houseId);
    detailHouseIcon.setAttribute('src', houseIconUrl[card.houseId]);
    detailHouseIcon.setAttribute('alt', card.house);
    detailName.textContent = card.name;
    const badge = doc.createElement('span');
    badge.dataset.rarity = cardTier(card);
    badge.textContent = rarityLabel(card);
    const statPart = known && card.power !== null ? ` · 力${card.power}/甲${card.armor ?? 0}` : '';
    detailSub.replaceChildren(`${card.house} · ${card.type} · `, badge, statPart);
    detailPos.textContent = `${indexInFiltered + 1} / ${filtered.length}`;
    if (!known) return;
    detailAmberText.textContent = `宝石 ${card.amber}`;
    detailAmberText.classList.toggle('has-amber', card.amber > 0);

    detailArt.setAttribute('src', cardArtUrl(card.number));
    detailArt.setAttribute('alt', `${card.name}（${card.house} · ${card.type} · 宝石${card.amber}）`);
  };

  const syncTileSelection = () => {
    const tiles = grid.querySelectorAll<HTMLButtonElement>('.card-tile');
    for (const tile of tiles) {
      const isSelected = tile.getAttribute('data-card-number') === selectedNumber;
      tile.classList.toggle('selected', isSelected);
      tile.setAttribute('aria-pressed', String(isSelected));
    }
  };

  const renderGrid = () => {
    const q = query.trim().toLowerCase();
    filtered = KEYFORGE_CARDS.filter((card) => {
      if (houseFilter !== 'all' && card.houseId !== houseFilter) return false;
      if (typeFilter !== 'all' && card.type !== typeFilter) return false;
      const known = discovered.has(card.number);
      if (amberFilter !== 'all' && !known) return false;
      if (amberFilter === '0' && card.amber !== 0) return false;
      if (amberFilter === '1' && card.amber !== 1) return false;
      if (amberFilter === '2+' && card.amber < 2) return false;
      if (q) {
        const rules = known ? `${card.traits.join(' ')} ${card.effect} ${card.flavor ?? ''}` : '';
        const hay = `${card.number} ${card.name} ${card.nameEn} ${card.house} ${card.houseEn} ${card.type} ${rarityLabel(card)} ${rules}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const knownCount = filtered.filter((card) => discovered.has(card.number)).length;
    countEl.textContent = `已发现 ${knownCount} / ${filtered.length}`;
    emptyMsg.hidden = filtered.length > 0;

    let selectedIndex = filtered.findIndex((c) => c.number === selectedNumber);
    if (selectedIndex < 0) {
      selectedIndex = 0;
      selectedNumber = filtered[0]?.number ?? '';
    }

    const fragment = root.ownerDocument.createDocumentFragment();
    for (const card of filtered) {
      const clone = template.content.cloneNode(true) as DocumentFragment;
      const tile = clone.querySelector<HTMLButtonElement>('.card-tile');
      if (!tile) continue;
      tile.setAttribute('data-card-number', card.number);
      tile.setAttribute('data-house', card.houseId);
      const known = discovered.has(card.number);
      tile.classList.toggle('is-undiscovered', !known);
      const isSelected = card.number === selectedNumber;
      tile.classList.toggle('selected', isSelected);
      tile.setAttribute('aria-pressed', String(isSelected));

      const iconImg = tile.querySelector<HTMLImageElement>('.tile-house-icon');
      if (iconImg) iconImg.setAttribute('src', houseIconUrl[card.houseId]);

      const houseEl = tile.querySelector<HTMLElement>('.tile-house');
      if (houseEl) houseEl.textContent = card.house;

      const amberEl = tile.querySelector<HTMLElement>('.tile-amber');
      if (amberEl && known) {
        amberEl.textContent = `宝石 ${card.amber}`;
        amberEl.classList.toggle('has-amber', card.amber > 0);
        amberEl.classList.toggle('high-amber', card.amber >= 2);
      } else if (amberEl) {
        amberEl.remove();
      }

      const lockEl = tile.querySelector<HTMLElement>('.tile-lock');
      if (lockEl) lockEl.hidden = known;

      const nameEl = tile.querySelector<HTMLElement>('.tile-name');
      if (nameEl) nameEl.textContent = card.name;

      const typeEl = tile.querySelector<HTMLElement>('.tile-type');
      if (typeEl) typeEl.textContent = card.type;

      const rarityEl = tile.querySelector<HTMLElement>('.tile-rarity');
      if (rarityEl) {
        rarityEl.dataset.rarity = cardTier(card);
        rarityEl.textContent = rarityLabel(card);
      }

      const statsEl = tile.querySelector<HTMLElement>('.tile-stats');
      if (statsEl) {
        if (known && card.power !== null) {
          statsEl.hidden = false;
          statsEl.textContent = `力${card.power} / 甲${card.armor ?? 0}`;
        } else {
          statsEl.hidden = true;
        }
      }

      fragment.append(clone);
    }

    grid.replaceChildren(fragment);
    renderDetail(filtered[selectedIndex], selectedIndex);
  };

  const selectByOffset = (delta: number) => {
    if (filtered.length === 0) return;
    const currentIdx = Math.max(0, filtered.findIndex((c) => c.number === selectedNumber));
    const nextIdx = (currentIdx + delta + filtered.length) % filtered.length;
    const nextCard = filtered[nextIdx];
    if (!nextCard) return;
    selectedNumber = nextCard.number;
    syncTileSelection();
    renderDetail(nextCard, nextIdx);
    const activeTile = grid.querySelector<HTMLElement>(`[data-card-number="${selectedNumber}"]`);
    activeTile?.scrollIntoView({ block: 'nearest' });
  };

  const onClick = (event: Event) => {
    const target = event.target;
    const el = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
    if (!el) return;

    const tabBtn = el.closest<HTMLButtonElement>('[data-codex-tab]');
    if (tabBtn) {
      const nextTab = (tabBtn.getAttribute('data-codex-tab') ?? 'cards') as CodexTab;
      setActiveTab(nextTab);
      return;
    }

    const houseBtn = el.closest<HTMLButtonElement>('[data-house-filter]');
    if (houseBtn) {
      const next = (houseBtn.getAttribute('data-house-filter') ?? 'all') as HouseFilter;
      if (next !== houseFilter) {
        houseFilter = next;
        setActiveHouseButtons();
        renderGrid();
      }
      return;
    }

    const typeBtn = el.closest<HTMLButtonElement>('[data-type-filter]');
    if (typeBtn) {
      const next = (typeBtn.getAttribute('data-type-filter') ?? 'all') as TypeFilter;
      if (next !== typeFilter) {
        typeFilter = next;
        setActiveFilterButtons(typeButtons, 'data-type-filter', typeFilter);
        renderGrid();
      }
      return;
    }

    const amberBtn = el.closest<HTMLButtonElement>('[data-amber-filter]');
    if (amberBtn) {
      const next = (amberBtn.getAttribute('data-amber-filter') ?? 'all') as AmberFilter;
      if (next !== amberFilter) {
        amberFilter = next;
        setActiveFilterButtons(amberButtons, 'data-amber-filter', amberFilter);
        renderGrid();
      }
      return;
    }

    const tile = el.closest<HTMLButtonElement>('.card-tile');
    if (tile) {
      const num = tile.getAttribute('data-card-number');
      if (num) {
        const idx = filtered.findIndex((c) => c.number === num);
        if (idx >= 0) {
          selectedNumber = num;
          syncTileSelection();
          renderDetail(filtered[idx], idx);
        }
      }
      return;
    }

    const action = el.closest('[data-ui-action]')?.getAttribute('data-ui-action');
    if (action === 'codex-prev') selectByOffset(-1);
    else if (action === 'codex-next') selectByOffset(1);
  };

  const onInput = () => {
    query = searchInput.value;
    renderGrid();
  };

  screen.addEventListener('click', onClick, { signal: ui.signal });
  searchInput.addEventListener('input', onInput, { signal: ui.signal });

  return {
    open(tab: CodexTab = 'cards') {
      setActiveTab(tab);
    },
    setBackLabel(label: string) {
      backBtn.textContent = label;
    },
  };
}
