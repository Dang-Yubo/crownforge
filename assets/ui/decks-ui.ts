import type { UiInstance } from '@forgeax/engine/ui';
import { KEYFORGE_HOUSES, type HouseId } from '../shared/keyforge-cards.ts';
import { HOUSE_NAMES_ZH } from '../game/battle-engine.ts';
import {
  deleteSavedDeck,
  getAllDecks,
  renameDeck,
  saveOrUpdateDeck,
  toggleDeckFavorite,
} from '../game/deck-storage.ts';
import {
  generateRandomArchonDeck,
  generateRandomHousePod,
  getCardByNumber,
  LOGOS_TIME_BUNDLE,
  PLAYABLE_HOUSE_POOL,
  SANCTUM_HORSEMEN_BUNDLE,
  validateHousePod,
  type ArchonDeck,
} from '../game/decks.ts';
import type { DecklistModalController } from './decklist-modal.ts';

const HOUSE_ICON: Record<HouseId, string> = Object.fromEntries(
  KEYFORGE_HOUSES.map((h) => [h.id, h.icon]),
) as Record<HouseId, string>;

export interface DecksUiController {
  refresh(): void;
}

export function installDecksUi(
  root: ShadowRoot,
  ui: Pick<UiInstance, 'signal' | 'resourceUrl'>,
  decklistModal: DecklistModalController,
  onSelectForPve: (deckId: string) => void,
): DecksUiController {
  const doc = root.ownerDocument;
  const deckScreen = root.querySelector<HTMLElement>('[data-screen="deck"]');
  const listView = root.querySelector<HTMLElement>('[data-ui-part="deck-list-view"]');
  const builderView = root.querySelector<HTMLElement>('[data-ui-part="deck-builder-view"]');
  const cardsContainer = root.querySelector<HTMLElement>('[data-ui-part="saved-decks-grid"]');
  const filterBtns = [...(deckScreen?.querySelectorAll<HTMLButtonElement>('[data-deck-filter]') ?? [])];

  // Builder parts
  const nameInput = root.querySelector<HTMLInputElement>('[data-ui-part="builder-name"]');
  const housesBar = root.querySelector<HTMLElement>('[data-ui-part="builder-houses"]');
  const activeTabs = root.querySelector<HTMLElement>('[data-ui-part="builder-active-tabs"]');
  const poolEl = root.querySelector<HTMLElement>('[data-ui-part="builder-pool"]');
  const statusEl = root.querySelector<HTMLElement>('[data-ui-part="builder-status"]');
  const saveBtn = root.querySelector<HTMLButtonElement>('[data-ui-part="builder-save"]');
  const matchCountEl = root.querySelector<HTMLElement>('[data-ui-part="builder-match-count"]');
  const previewImg = root.querySelector<HTMLImageElement>('[data-ui-part="builder-preview-img"]');
  const previewName = root.querySelector<HTMLElement>('[data-ui-part="builder-preview-name"]');
  const previewStats = root.querySelector<HTMLElement>('[data-ui-part="builder-preview-stats"]');
  const previewEffect = root.querySelector<HTMLElement>('[data-ui-part="builder-preview-effect"]');
  const typeFilterBtns = [...(deckScreen?.querySelectorAll<HTMLButtonElement>('[data-builder-type]') ?? [])];
  const amberFilterBtns = [...(deckScreen?.querySelectorAll<HTMLButtonElement>('[data-builder-amber]') ?? [])];

  if (
    !deckScreen || !listView || !builderView || !cardsContainer ||
    !nameInput || !housesBar || !activeTabs || !poolEl || !statusEl || !saveBtn ||
    !matchCountEl || !previewImg || !previewName || !previewStats || !previewEffect
  ) {
    throw new Error('My Decks UI markup is incomplete');
  }

  const resolveAsset = (rel: string): string => {
    const r = ui.resourceUrl(rel);
    return r.ok ? r.value : rel;
  };

  let filter: 'all' | 'fav' = 'all';
  let editingDeckId: string | null = null;
  let renameTargetId: string | null = null;

  // Custom deck builder state
  let builderHouses: HouseId[] = ['brobnar', 'sanctum', 'untamed'];
  let builderActiveHouse: HouseId = 'brobnar';
  let builderTypeFilter: 'all' | '行动' | '神器' | '生物' | '升级' = 'all';
  let builderAmberFilter: 'all' | '0' | '1' | '2' | '3+' = 'all';
  let previewCardNum: string | null = null;
  let builderPods: Record<HouseId, string[]> = {
    brobnar: [],
    dis: [],
    logos: [],
    mars: [],
    sanctum: [],
    shadows: [],
    untamed: [],
  };

  const showCardPreview = (num: string) => {
    previewCardNum = num;
    const card = getCardByNumber(num);
    previewImg.src = resolveAsset(`images/cards/${card.number}.webp`);
    previewImg.alt = card.name;
    previewName.textContent = `#${card.number} ${card.name}`;
    const statParts = [card.house, card.type, card.rarity, `琥珀 ${card.amber}`];
    if (card.power !== null) statParts.push(`力量 ${card.power}`);
    if (card.armor !== null && card.armor > 0) statParts.push(`护甲 ${card.armor}`);
    previewStats.textContent = statParts.join(' · ');
    previewEffect.textContent = card.effect || '（无特殊卡牌文字）';
  };

  const renderDeckList = () => {
    const all = getAllDecks();
    const visible = filter === 'fav' ? all.filter((d) => d.favorite) : all;

    if (visible.length === 0) {
      const p = doc.createElement('p');
      p.className = 'deck-empty-msg';
      p.textContent = filter === 'fav'
        ? '暂无收藏的牌组，可点击任意牌组的「★」或在人机对战中随机生成并收藏。'
        : '暂无保存的牌组，点击「自定义卡组」或「随机生成」创建你的专属套牌。';
      cardsContainer.replaceChildren(p);
      return;
    }

    const nodes: HTMLElement[] = [];
    for (const deck of visible) {
      const card = doc.createElement('div');
      card.className = 'saved-deck-card';

      const top = doc.createElement('div');
      top.className = 'sdc-top';

      if (renameTargetId === deck.id) {
        const inp = doc.createElement('input');
        inp.type = 'text';
        inp.className = 'sdc-rename-input';
        inp.value = deck.name;
        inp.setAttribute('data-rename-input', deck.id);
        const okBtn = doc.createElement('button');
        okBtn.type = 'button';
        okBtn.className = 'sdc-mini-btn primary';
        okBtn.textContent = '保存名称';
        okBtn.setAttribute('data-deck-op', 'rename-save');
        okBtn.setAttribute('data-deck-id', deck.id);
        top.append(inp, okBtn);
      } else {
        const nameWrap = doc.createElement('div');
        nameWrap.className = 'sdc-title-wrap';
        const title = doc.createElement('strong');
        title.className = 'sdc-name';
        title.textContent = deck.name;
        const badge = doc.createElement('span');
        badge.className = 'sdc-badge';
        badge.textContent = deck.source === 'custom' ? '自定义' : deck.source === 'random' ? '随机收藏' : '预组';
        nameWrap.append(title, badge);

        const icons = doc.createElement('div');
        icons.className = 'sdc-houses';
        for (const h of deck.houses) {
          const img = doc.createElement('img');
          img.src = resolveAsset(HOUSE_ICON[h]);
          img.alt = HOUSE_NAMES_ZH[h];
          img.title = HOUSE_NAMES_ZH[h];
          icons.append(img);
        }
        top.append(nameWrap, icons);
      }

      const sub = doc.createElement('p');
      sub.className = 'sdc-sub';
      sub.textContent = `${deck.houses.map((h) => HOUSE_NAMES_ZH[h]).join(' / ')} · ${deck.subtitle}`;

      const ops = doc.createElement('div');
      ops.className = 'sdc-ops';

      const mkBtn = (label: string, op: string, cls = 'sdc-mini-btn') => {
        const b = doc.createElement('button');
        b.type = 'button';
        b.className = cls;
        b.textContent = label;
        b.setAttribute('data-deck-op', op);
        b.setAttribute('data-deck-id', deck.id);
        return b;
      };

      ops.append(
        mkBtn(deck.favorite ? '★ 已收藏' : '☆ 收藏', 'fav', deck.favorite ? 'sdc-mini-btn fav-on' : 'sdc-mini-btn'),
        mkBtn('牌表', 'inspect'),
        mkBtn('改名', 'rename'),
        mkBtn('出战', 'play', 'sdc-mini-btn primary'),
      );
      if (deck.source !== 'preset') {
        ops.append(mkBtn('删除', 'delete', 'sdc-mini-btn danger'));
      }

      card.append(top, sub, ops);
      nodes.push(card);
    }

    cardsContainer.replaceChildren(...nodes);
  };

  const renderBuilder = () => {
    // 7 House selector toggles (pick exactly 3)
    const hBtns: HTMLElement[] = [];
    for (const h of KEYFORGE_HOUSES) {
      const selected = builderHouses.includes(h.id);
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'b-house-toggle' + (selected ? ' active' : '');
      b.setAttribute('data-builder-house', h.id);
      const img = doc.createElement('img');
      img.src = resolveAsset(h.icon);
      img.alt = h.name;
      const span = doc.createElement('span');
      span.textContent = h.name;
      b.append(img, span);
      hBtns.push(b);
    }
    housesBar.replaceChildren(...hBtns);

    if (!builderHouses.includes(builderActiveHouse) && builderHouses[0]) {
      builderActiveHouse = builderHouses[0];
    }

    // Active 3 House tabs showing progress
    const tBtns: HTMLElement[] = [];
    let allValid = builderHouses.length === 3;
    const summaryErrors: string[] = [];

    for (const h of builderHouses) {
      const pod = builderPods[h] ?? [];
      const v = validateHousePod(h, pod);
      if (!v.ok) {
        allValid = false;
        summaryErrors.push(`${HOUSE_NAMES_ZH[h]}：${v.errors[0]}`);
      }
      const b = doc.createElement('button');
      b.type = 'button';
      b.className = 'b-pod-tab' + (h === builderActiveHouse ? ' active' : '') + (v.ok ? ' valid' : '');
      b.setAttribute('data-builder-tab', h);
      b.textContent = `${HOUSE_NAMES_ZH[h]} ${pod.length}/12 (生${v.creatureCount})`;
      tBtns.push(b);
    }
    activeTabs.replaceChildren(...tBtns);

    // Sync filter pill active states
    for (const b of typeFilterBtns) {
      b.classList.toggle('active', b.getAttribute('data-builder-type') === builderTypeFilter);
    }
    for (const b of amberFilterBtns) {
      b.classList.toggle('active', b.getAttribute('data-builder-amber') === builderAmberFilter);
    }

    // Card pool for builderActiveHouse (ALL 52–55 cards in the house, filtered by type & amber!)
    const currentPod = builderPods[builderActiveHouse] ?? [];
    const counts: Record<string, number> = {};
    for (const n of currentPod) counts[n] = (counts[n] ?? 0) + 1;

    const housePool = PLAYABLE_HOUSE_POOL[builderActiveHouse];
    const filteredPool = housePool.filter((num) => {
      const card = getCardByNumber(num);
      if (builderTypeFilter !== 'all' && card.type !== builderTypeFilter) return false;
      if (builderAmberFilter === '0' && card.amber !== 0) return false;
      if (builderAmberFilter === '1' && card.amber !== 1) return false;
      if (builderAmberFilter === '2' && card.amber !== 2) return false;
      if (builderAmberFilter === '3+' && card.amber < 3) return false;
      return true;
    });

    matchCountEl.textContent = `显示 ${filteredPool.length} / ${housePool.length} 张`;

    // Ensure preview panel shows a valid card from the current house
    if (!previewCardNum || getCardByNumber(previewCardNum).houseId !== builderActiveHouse) {
      const initialNum = filteredPool[0] ?? housePool[0];
      if (initialNum) showCardPreview(initialNum);
    }

    const rows: HTMLElement[] = [];
    for (const num of filteredPool) {
      const card = getCardByNumber(num);
      const cnt = counts[num] ?? 0;
      const isTimeBundle = builderActiveHouse === 'logos' && (LOGOS_TIME_BUNDLE as readonly string[]).includes(num);
      const isHorsemen = builderActiveHouse === 'sanctum' && (SANCTUM_HORSEMEN_BUNDLE as readonly string[]).includes(num);
      const maxCopy = isTimeBundle || isHorsemen ? 1 : 3;

      const row = doc.createElement('div');
      row.className = 'b-pool-row' + (cnt > 0 ? ' picked' : '') + (previewCardNum === num ? ' previewing' : '');
      row.setAttribute('data-preview-card', num);

      const info = doc.createElement('div');
      info.className = 'b-pool-info';
      const title = doc.createElement('strong');
      title.className = 'b-pool-card-name';
      title.textContent = card.name;
      title.setAttribute('data-preview-card', num);
      const meta = doc.createElement('span');
      const bundleNote = isTimeBundle ? ' · 捆绑(穿梭+旅行者)' : isHorsemen ? ' · 捆绑(四骑士)' : '';
      meta.textContent = `${card.type} · 琥珀${card.amber}${card.power !== null ? ` · 力${card.power}/甲${card.armor ?? 0}` : ''}${bundleNote}`;
      info.append(title, meta);

      const ctrl = doc.createElement('div');
      ctrl.className = 'b-pool-ctrl';
      const minus = doc.createElement('button');
      minus.type = 'button';
      minus.className = 'b-cnt-btn';
      minus.textContent = '−';
      minus.disabled = cnt <= 0;
      minus.setAttribute('data-pool-op', 'remove');
      minus.setAttribute('data-pool-card', num);

      const val = doc.createElement('span');
      val.className = 'b-cnt-val';
      val.textContent = `${cnt}/${maxCopy}`;

      const plus = doc.createElement('button');
      plus.type = 'button';
      plus.className = 'b-cnt-btn';
      plus.textContent = '+';
      const needSlots = isTimeBundle ? 2 : isHorsemen ? 4 : 1;
      plus.disabled = cnt >= maxCopy || currentPod.length + needSlots > 12;
      plus.setAttribute('data-pool-op', 'add');
      plus.setAttribute('data-pool-card', num);

      ctrl.append(minus, val, plus);
      row.append(info, ctrl);
      rows.push(row);
    }

    if (rows.length === 0) {
      const empty = doc.createElement('p');
      empty.className = 'deck-empty-msg';
      empty.textContent = '当前筛选条件下没有匹配的卡牌，请调整类型或琥珀数目筛选。';
      poolEl.replaceChildren(empty);
    } else {
      poolEl.replaceChildren(...rows);
    }

    if (allValid) {
      statusEl.textContent = '✓ 卡组符合全部规则（3势力×12张、生物4–8、同名≤3、特殊捆绑合规），可以保存！';
      statusEl.className = 'builder-status ok';
    } else {
      statusEl.textContent = summaryErrors.slice(0, 2).join(' ｜ ');
      statusEl.className = 'builder-status warn';
    }
    saveBtn.disabled = !allValid;
  };

  const openBuilder = () => {
    editingDeckId = null;
    nameInput.value = '我的自定义牌库';
    builderHouses = ['brobnar', 'sanctum', 'untamed'];
    builderActiveHouse = 'brobnar';
    builderTypeFilter = 'all';
    builderAmberFilter = 'all';
    previewCardNum = null;
    builderPods = {
      brobnar: generateRandomHousePod('brobnar'),
      dis: [],
      logos: [],
      mars: [],
      sanctum: generateRandomHousePod('sanctum'),
      shadows: [],
      untamed: generateRandomHousePod('untamed'),
    };
    listView.hidden = true;
    builderView.hidden = false;
    renderBuilder();
  };

  const closeBuilder = () => {
    builderView.hidden = true;
    listView.hidden = false;
    renderDeckList();
  };

  deckScreen.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;

    const filterBtn = target.closest<HTMLButtonElement>('[data-deck-filter]');
    if (filterBtn) {
      filter = (filterBtn.getAttribute('data-deck-filter') as 'all' | 'fav') ?? 'all';
      for (const b of filterBtns) b.classList.toggle('active', b.getAttribute('data-deck-filter') === filter);
      renderDeckList();
      return;
    }

    const uiAction = target.closest('[data-ui-action]')?.getAttribute('data-ui-action');
    if (uiAction === 'deck-new-custom') {
      openBuilder();
      return;
    }
    if (uiAction === 'deck-new-random') {
      const rand = generateRandomArchonDeck();
      rand.favorite = true;
      saveOrUpdateDeck(rand);
      renderDeckList();
      decklistModal.open(rand, '已随机生成并保存');
      return;
    }
    if (uiAction === 'builder-cancel') {
      closeBuilder();
      return;
    }
    if (uiAction === 'builder-autofill') {
      builderPods[builderActiveHouse] = generateRandomHousePod(builderActiveHouse);
      renderBuilder();
      return;
    }
    if (uiAction === 'builder-save') {
      if (builderHouses.length !== 3) return;
      const houses = [builderHouses[0]!, builderHouses[1]!, builderHouses[2]!] as [HouseId, HouseId, HouseId];
      const cards: string[] = [];
      for (const h of houses) {
        const pod = [...(builderPods[h] ?? [])].sort();
        if (!validateHousePod(h, pod).ok) return;
        cards.push(...pod);
      }
      const deck: ArchonDeck = {
        id: editingDeckId ?? `custom-${Date.now().toString(36)}`,
        name: nameInput.value.trim() || '自定义统御者牌库',
        subtitle: '自定义构筑 · 36 张',
        houses,
        cards,
        source: 'custom',
        favorite: true,
      };
      saveOrUpdateDeck(deck);
      closeBuilder();
      return;
    }

    // Builder house toggles & tabs & +/-
    const bHouse = target.closest<HTMLButtonElement>('[data-builder-house]');
    if (bHouse) {
      const h = bHouse.getAttribute('data-builder-house') as HouseId;
      if (builderHouses.includes(h)) {
        if (builderHouses.length > 1) builderHouses = builderHouses.filter((x) => x !== h);
      } else if (builderHouses.length < 3) {
        builderHouses.push(h);
        if ((builderPods[h]?.length ?? 0) === 0) builderPods[h] = generateRandomHousePod(h);
        builderActiveHouse = h;
      }
      renderBuilder();
      return;
    }

    const bTab = target.closest<HTMLButtonElement>('[data-builder-tab]');
    if (bTab) {
      builderActiveHouse = bTab.getAttribute('data-builder-tab') as HouseId;
      previewCardNum = null;
      renderBuilder();
      return;
    }

    const typeBtn = target.closest<HTMLButtonElement>('[data-builder-type]');
    if (typeBtn) {
      builderTypeFilter = (typeBtn.getAttribute('data-builder-type') as typeof builderTypeFilter) ?? 'all';
      renderBuilder();
      return;
    }

    const amberBtn = target.closest<HTMLButtonElement>('[data-builder-amber]');
    if (amberBtn) {
      builderAmberFilter = (amberBtn.getAttribute('data-builder-amber') as typeof builderAmberFilter) ?? 'all';
      renderBuilder();
      return;
    }

    const poolBtn = target.closest<HTMLButtonElement>('[data-pool-op]');
    if (poolBtn) {
      const op = poolBtn.getAttribute('data-pool-op');
      const num = poolBtn.getAttribute('data-pool-card')!;
      const pod = builderPods[builderActiveHouse] ?? [];
      const isTime = builderActiveHouse === 'logos' && (LOGOS_TIME_BUNDLE as readonly string[]).includes(num);
      const isHorsemen = builderActiveHouse === 'sanctum' && (SANCTUM_HORSEMEN_BUNDLE as readonly string[]).includes(num);
      const group: readonly string[] = isTime ? LOGOS_TIME_BUNDLE : isHorsemen ? SANCTUM_HORSEMEN_BUNDLE : [num];

      if (op === 'add') {
        if (pod.length + group.length <= 12) {
          for (const g of group) pod.push(g);
        }
      } else if (op === 'remove') {
        for (const g of group) {
          const idx = pod.indexOf(g);
          if (idx >= 0) pod.splice(idx, 1);
        }
      }
      pod.sort();
      builderPods[builderActiveHouse] = pod;
      renderBuilder();
      return;
    }

    // Saved deck row actions
    const opBtn = target.closest<HTMLButtonElement>('[data-deck-op]');
    if (opBtn) {
      const op = opBtn.getAttribute('data-deck-op');
      const id = opBtn.getAttribute('data-deck-id')!;
      const all = getAllDecks();
      const targetDeck = all.find((d) => d.id === id);
      if (!targetDeck) return;

      if (op === 'fav') {
        toggleDeckFavorite(id);
        renderDeckList();
      } else if (op === 'inspect') {
        decklistModal.open(targetDeck, '卡组牌表');
      } else if (op === 'rename') {
        renameTargetId = id;
        renderDeckList();
        const inp = cardsContainer.querySelector<HTMLInputElement>(`[data-rename-input="${id}"]`);
        inp?.focus();
      } else if (op === 'rename-save') {
        const inp = cardsContainer.querySelector<HTMLInputElement>(`[data-rename-input="${id}"]`);
        if (inp) renameDeck(id, inp.value);
        renameTargetId = null;
        renderDeckList();
      } else if (op === 'delete') {
        deleteSavedDeck(id);
        renderDeckList();
      } else if (op === 'play') {
        onSelectForPve(id);
      }
    }
  }, { signal: ui.signal });

  // Hover / focus any card name or row in Custom Deck Builder to preview full card face!
  const handlePoolPreview = (event: Event) => {
    const target = event.target instanceof Element ? event.target : null;
    const holder = target?.closest<HTMLElement>('[data-preview-card]');
    if (!holder) return;
    const num = holder.getAttribute('data-preview-card');
    if (!num || num === previewCardNum) return;
    showCardPreview(num);
    for (const row of poolEl.querySelectorAll<HTMLElement>('.b-pool-row')) {
      row.classList.toggle('previewing', row.getAttribute('data-preview-card') === num);
    }
  };
  poolEl.addEventListener('pointerover', handlePoolPreview, { signal: ui.signal });
  poolEl.addEventListener('focusin', handlePoolPreview, { signal: ui.signal });

  return {
    refresh() {
      builderView.hidden = true;
      listView.hidden = false;
      renameTargetId = null;
      renderDeckList();
    },
  };
}
