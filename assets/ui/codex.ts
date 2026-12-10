import type { UiInstance } from '@forgeax/engine/ui';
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

const HOUSE_ICON_PATH: Record<HouseId, string> = Object.fromEntries(
  KEYFORGE_HOUSES.map((h) => [h.id, h.icon]),
) as Record<HouseId, string>;

export interface CodexController {
  open(): void;
}

export function installCardCodex(
  root: ShadowRoot,
  ui: Pick<UiInstance, 'signal' | 'resourceUrl'>,
): CodexController {
  const screen = root.querySelector<HTMLElement>('[data-screen="codex"]');
  const grid = root.querySelector<HTMLElement>('[data-ui-part="codex-grid"]');
  const emptyMsg = root.querySelector<HTMLElement>('[data-ui-part="codex-empty"]');
  const countEl = root.querySelector<HTMLElement>('[data-ui-part="codex-count"]');
  const searchInput = root.querySelector<HTMLInputElement>('[data-ui-part="codex-search"]');
  const template = root.querySelector<HTMLTemplateElement>('template[data-ui-template="codex-card"]');

  const detailCard = root.querySelector<HTMLElement>('[data-ui-part="detail-card"]');
  const detailHouseIcon = root.querySelector<HTMLImageElement>('[data-ui-part="detail-house-icon"]');
  const detailName = root.querySelector<HTMLElement>('[data-ui-part="detail-name"]');
  const detailSub = root.querySelector<HTMLElement>('[data-ui-part="detail-sub"]');
  const detailAmberText = root.querySelector<HTMLElement>('[data-ui-part="detail-amber-text"]');
  const detailArt = root.querySelector<HTMLImageElement>('[data-ui-part="detail-art"]');
  const detailEmpty = root.querySelector<HTMLElement>('[data-ui-part="detail-empty"]');
  const detailPos = root.querySelector<HTMLElement>('[data-ui-part="detail-pos"]');

  if (
    !screen || !grid || !emptyMsg || !countEl || !searchInput || !template ||
    !detailCard || !detailHouseIcon || !detailName || !detailSub ||
    !detailAmberText || !detailArt || !detailEmpty || !detailPos
  ) {
    throw new Error('CrownForge codex markup is incomplete');
  }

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

  let houseFilter: HouseFilter = 'all';
  let typeFilter: TypeFilter = 'all';
  let amberFilter: AmberFilter = 'all';
  let query = '';
  let filtered: KeyforgeCard[] = [...KEYFORGE_CARDS];
  let selectedNumber: string = KEYFORGE_CARDS[0]?.number ?? '001';
  let rendered = false;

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
    if (!card) {
      detailCard.setAttribute('data-house', 'brobnar');
      detailName.textContent = '暂无卡牌';
      detailSub.textContent = '请调整筛选条件';
      detailAmberText.textContent = '宝石 0';
      detailAmberText.classList.remove('has-amber');
      detailArt.hidden = true;
      detailEmpty.hidden = false;
      detailPos.textContent = '0 / 0';
      return;
    }

    detailCard.setAttribute('data-house', card.houseId);
    detailHouseIcon.setAttribute('src', houseIconUrl[card.houseId]);
    detailHouseIcon.setAttribute('alt', card.house);
    detailName.textContent = card.name;
    const statPart = card.power !== null ? ` · 力${card.power}/甲${card.armor ?? 0}` : '';
    detailSub.textContent = `${card.house} · #${card.number} · ${card.type} · ${card.rarity}${statPart}`;
    detailAmberText.textContent = `宝石 ${card.amber}`;
    detailAmberText.classList.toggle('has-amber', card.amber > 0);

    detailArt.hidden = false;
    detailEmpty.hidden = true;
    detailArt.setAttribute('src', cardArtUrl(card.number));
    detailArt.setAttribute('alt', `${card.name}（${card.house} · ${card.type} · 宝石${card.amber}）`);
    detailPos.textContent = `${indexInFiltered + 1} / ${filtered.length}`;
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
      if (amberFilter === '0' && card.amber !== 0) return false;
      if (amberFilter === '1' && card.amber !== 1) return false;
      if (amberFilter === '2+' && card.amber < 2) return false;
      if (q) {
        const hay = `${card.number} ${card.name} ${card.nameEn} ${card.house} ${card.houseEn} ${card.type} ${card.traits.join(' ')} ${card.effect} ${card.flavor ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    countEl.textContent = `${filtered.length} / ${KEYFORGE_CARDS.length} 张`;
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
      const isSelected = card.number === selectedNumber;
      tile.classList.toggle('selected', isSelected);
      tile.setAttribute('aria-pressed', String(isSelected));

      const iconImg = tile.querySelector<HTMLImageElement>('.tile-house-icon');
      if (iconImg) iconImg.setAttribute('src', houseIconUrl[card.houseId]);

      const numEl = tile.querySelector<HTMLElement>('.tile-num');
      if (numEl) numEl.textContent = `#${card.number}`;

      const amberEl = tile.querySelector<HTMLElement>('.tile-amber');
      if (amberEl) {
        amberEl.textContent = `宝石 ${card.amber}`;
        amberEl.classList.toggle('has-amber', card.amber > 0);
        amberEl.classList.toggle('high-amber', card.amber >= 2);
      }

      const nameEl = tile.querySelector<HTMLElement>('.tile-name');
      if (nameEl) nameEl.textContent = card.name;

      const typeEl = tile.querySelector<HTMLElement>('.tile-type');
      if (typeEl) typeEl.textContent = card.type;

      const rarityEl = tile.querySelector<HTMLElement>('.tile-rarity');
      if (rarityEl) rarityEl.textContent = `${card.house} · ${card.rarity}`;

      const statsEl = tile.querySelector<HTMLElement>('.tile-stats');
      if (statsEl) {
        if (card.power !== null) {
          statsEl.hidden = false;
          statsEl.textContent = `力${card.power} / 甲${card.armor ?? 0}`;
        } else {
          statsEl.hidden = true;
        }
      }

      const effEl = tile.querySelector<HTMLElement>('.tile-effect');
      if (effEl) {
        const raw = card.effect ? card.effect.replace(/\n/g, ' ') : '（无卡牌效果）';
        effEl.textContent = raw.length > 44 ? `${raw.slice(0, 44)}…` : raw;
      }

      fragment.append(clone);
    }

    grid.replaceChildren(fragment);
    renderDetail(filtered[selectedIndex], selectedIndex);
    rendered = true;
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
    open() {
      if (!rendered) renderGrid();
    },
  };
}
