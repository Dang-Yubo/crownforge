import type { UiInstance } from '@forgeax/engine/ui';
import { KEYFORGE_HOUSES, type HouseId, type KeyforgeCard } from '../shared/keyforge-cards.ts';
import { getDeckCardsByHouse, type ArchonDeck } from '../game/decks.ts';
import { HOUSE_NAMES_ZH } from '../game/battle-engine.ts';

const HOUSE_ICON: Record<HouseId, string> = Object.fromEntries(
  KEYFORGE_HOUSES.map((h) => [h.id, h.icon]),
) as Record<HouseId, string>;

function rarityBadgeInfo(rarity: KeyforgeCard['rarity']): { sym: string; cls: string; label: string } {
  if (rarity === '普通') return { sym: '●', cls: 'rarity-common', label: '普通' };
  if (rarity === '罕见') return { sym: '◆', cls: 'rarity-uncommon', label: '高级' };
  if (rarity === '稀有') return { sym: '★', cls: 'rarity-rare', label: '稀有' };
  return { sym: '✧', cls: 'rarity-special', label: '特殊' };
}

export interface DecklistModalController {
  open(deck: ArchonDeck, badgeText?: string): void;
  close(): void;
}

export function installDecklistModal(
  root: ShadowRoot,
  ui: Pick<UiInstance, 'signal' | 'resourceUrl'>,
): DecklistModalController {
  const doc = root.ownerDocument;
  const overlay = root.querySelector<HTMLElement>('[data-ui-part="decklist-modal"]');
  const titleEl = root.querySelector<HTMLElement>('[data-ui-part="decklist-title"]');
  const metaEl = root.querySelector<HTMLElement>('[data-ui-part="decklist-meta"]');
  const colsEl = root.querySelector<HTMLElement>('[data-ui-part="decklist-cols"]');
  const artImg = root.querySelector<HTMLImageElement>('[data-ui-part="decklist-art"]');
  const artTitleEl = root.querySelector<HTMLElement>('[data-ui-part="decklist-art-title"]');
  const artHintEl = root.querySelector<HTMLElement>('[data-ui-part="decklist-art-hint"]');

  if (!overlay || !titleEl || !metaEl || !colsEl || !artImg || !artTitleEl || !artHintEl) {
    throw new Error('Decklist modal markup is incomplete');
  }

  const resolveAsset = (rel: string): string => {
    const r = ui.resourceUrl(rel);
    return r.ok ? r.value : rel;
  };

  let currentCardsByNum = new Map<string, KeyforgeCard>();

  const setOpen = (open: boolean) => {
    overlay.hidden = !open;
    overlay.inert = !open;
    if (open) overlay.removeAttribute('aria-hidden');
    else overlay.setAttribute('aria-hidden', 'true');
  };

  const previewCard = (card: KeyforgeCard) => {
    artImg.src = resolveAsset(`images/cards/${card.number}.webp`);
    artImg.alt = card.name;
    artImg.hidden = false;
    artHintEl.hidden = true;
    artTitleEl.textContent = card.name;
  };

  const open = (deck: ArchonDeck, badgeText?: string) => {
    const byHouse = getDeckCardsByHouse(deck);
    const allCards: KeyforgeCard[] = [];
    currentCardsByNum = new Map();

    const colNodes: HTMLElement[] = [];
    for (const h of deck.houses) {
      const list = byHouse[h] ?? [];
      allCards.push(...list);

      const col = doc.createElement('div');
      col.className = 'dl-col';

      const head = doc.createElement('div');
      head.className = 'dl-col-head';
      const icon = doc.createElement('img');
      icon.className = 'dl-col-icon';
      icon.src = resolveAsset(HOUSE_ICON[h]);
      icon.alt = HOUSE_NAMES_ZH[h];
      icon.draggable = false;
      const hName = doc.createElement('strong');
      hName.className = 'dl-col-house';
      hName.textContent = HOUSE_NAMES_ZH[h];
      const hCount = doc.createElement('span');
      hCount.className = 'dl-col-count';
      hCount.textContent = `${list.length} 张`;
      head.append(icon, hName, hCount);

      // Scrollable card directory showing ALL cards in this house (12, 16, 20+ cards cleanly scrollable)
      const rows = doc.createElement('div');
      rows.className = 'dl-rows';
      for (const card of list) {
        currentCardsByNum.set(card.number, card);
        const row = doc.createElement('button');
        row.type = 'button';
        row.className = 'dl-row';
        row.setAttribute('data-dl-card', card.number);

        const rb = rarityBadgeInfo(card.rarity);
        const dot = doc.createElement('span');
        dot.className = `dl-row-rarity ${rb.cls}`;
        dot.textContent = rb.sym;
        dot.title = rb.label;
        dot.setAttribute('aria-label', rb.label);

        const nameSpan = doc.createElement('span');
        nameSpan.className = 'dl-row-name';
        nameSpan.textContent = card.name;

        row.append(dot, nameSpan);
        rows.append(row);
      }

      col.append(head, rows);
      colNodes.push(col);
    }

    titleEl.textContent = badgeText ? `${badgeText} · ${deck.name}` : deck.name;
    metaEl.textContent = `${deck.houses.length} 势力 · 共 ${allCards.length} 张牌库 · 悬停卡名在右侧预览卡面原图`;

    colsEl.style.gridTemplateColumns = `repeat(${Math.max(1, Math.min(3, deck.houses.length))}, minmax(0, 1fr))`;
    colsEl.replaceChildren(...colNodes);
    if (allCards[0]) {
      previewCard(allCards[0]);
    } else {
      artImg.hidden = true;
      artHintEl.hidden = false;
      artTitleEl.textContent = '';
    }
    setOpen(true);
  };

  const onHoverOrFocus = (event: Event) => {
    const target = event.target instanceof Element ? event.target : null;
    const row = target?.closest<HTMLElement>('[data-dl-card]');
    if (!row) return;
    const num = row.getAttribute('data-dl-card');
    const card = num ? currentCardsByNum.get(num) : undefined;
    if (card) {
      for (const r of colsEl.querySelectorAll('.dl-row.active')) r.classList.remove('active');
      row.classList.add('active');
      previewCard(card);
    }
  };

  overlay.addEventListener('mouseover', onHoverOrFocus, { signal: ui.signal });
  overlay.addEventListener('pointerover', onHoverOrFocus, { signal: ui.signal });
  overlay.addEventListener('click', (event) => {
    const target = event.target instanceof Element ? event.target : null;
    if (!target) return;
    if (target === overlay || target.closest('[data-ui-action="decklist-close"]')) {
      setOpen(false);
      return;
    }
    onHoverOrFocus(event);
  }, { signal: ui.signal });

  return {
    open,
    close: () => setOpen(false),
  };
}
