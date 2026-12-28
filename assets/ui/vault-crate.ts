import {
  buyVaultCrate,
  claimVaultCard,
  getOwnedCardCount,
  getVaultEpicPity,
  getVaultHouses,
  getVaultPoolStats,
  MAX_OWNED_CARD_COPIES,
  revealVaultCard,
  VAULT_CRATE_PRICE,
  VAULT_CRATE_SIZE,
  VAULT_EPIC_PITY_LIMIT,
  VAULT_ODDS,
} from '../game/campaign/campaign-storage.ts';
import { getCardByNumber } from '../game/decks.ts';
import { cardTier, rarityLabel, TIER_SYMBOL } from '../shared/card-rarity.ts';
import type { CampaignSaveState } from '../shared/campaign-contracts.ts';
import { KEYFORGE_HOUSES, type HouseId, type KeyforgeCard } from '../shared/keyforge-cards.ts';
import { sfx } from './sfx.ts';

interface VaultUi {
  houseIconUrl(house: HouseId): string;
  cardArtUrl(number: string): string;
  refresh(): void;
  showToast(message: string): void;
}

/** The save owns the offer and reveals. Only animation and an unconfirmed pick live here. */
export function installVaultCrate(view: HTMLElement, signal: AbortSignal, ui: VaultUi) {
  const doc = view.ownerDocument;
  const stage = view.querySelector<HTMLElement>('.ow-crate-stage')!;
  const row = view.querySelector<HTMLElement>('.ow-crate-reveal')!;
  const template = view.querySelector<HTMLTemplateElement>('[data-ui-template="vault-card"]')!;
  const title = view.querySelector<HTMLElement>('[data-ui-part="ow-crate-title"]')!;
  const houses = view.querySelector<HTMLElement>('.vault-houses')!;
  const odds = view.querySelector<HTMLElement>('.vault-odds')!;
  const pity = view.querySelector<HTMLElement>('.vault-pity')!;
  const buy = view.querySelector<HTMLButtonElement>('[data-ui-action="ow-buy-crate"]')!;
  const claim = view.querySelector<HTMLButtonElement>('[data-ui-action="ow-claim-crate"]')!;
  buy.querySelector('.vault-price')!.textContent = String(VAULT_CRATE_PRICE);
  pity.title = `累计开启 ${VAULT_EPIC_PITY_LIMIT} 次盲匣必出至少 1 张史诗，提前抽出则重置保底；已拥有满 ${MAX_OWNED_CARD_COPIES} 张的单卡不再重复抽出。`;
  let selected: KeyforgeCard | null = null;
  let reward: KeyforgeCard | null = null;

  // A cancelled animation (tab switch or reduced motion) must never block a paid offer.
  const afterMotion = async (el: HTMLElement, done: () => void) => {
    const animations = el.getAnimations?.() ?? [];
    await Promise.allSettled(animations.map((a) => a.finished));
    if (!signal.aborted && row.contains(el)) done();
  };

  const renderPity = (save: CampaignSaveState) => {
    const eligible = getVaultHouses(save);
    const unlocked = save.unlockedSystems.includes('pod-tuner');
    const offer = save.pendingVaultCrate;
    const poolStats = getVaultPoolStats(save);
    pity.classList.remove('is-ready', 'is-hit');

    if (!unlocked || !eligible.length) {
      pity.textContent = `★ ${VAULT_EPIC_PITY_LIMIT} 抽必出史诗`;
      return;
    }

    if (offer) {
      const revealedEpic = offer.revealed.some((n) => cardTier(getCardByNumber(n)) === '史诗');
      const allRevealed = offer.revealed.length === offer.cards.length;
      const before = offer.pityBefore ?? getVaultEpicPity(save);
      if (revealedEpic) {
        pity.textContent = `★ 已出史诗 · 保底重置 (0/${VAULT_EPIC_PITY_LIMIT})`;
        pity.classList.add('is-hit');
      } else if (allRevealed) {
        const cur = getVaultEpicPity(save);
        if (cur >= VAULT_EPIC_PITY_LIMIT - 1) {
          pity.textContent = `★ 下次必出史诗 (${cur}/${VAULT_EPIC_PITY_LIMIT})`;
          pity.classList.add('is-ready');
        } else {
          pity.textContent = `★ 史诗保底 ${cur}/${VAULT_EPIC_PITY_LIMIT}`;
        }
      } else if (before >= VAULT_EPIC_PITY_LIMIT - 1) {
        pity.textContent = `★ 保底触发 · 本匣必出史诗`;
        pity.classList.add('is-ready');
      } else {
        pity.textContent = `★ 史诗保底 ${before}/${VAULT_EPIC_PITY_LIMIT}`;
      }
      return;
    }

    if (poolStats.total === 0) {
      pity.textContent = '★ 当前势力单卡已集满';
      return;
    }

    const cur = getVaultEpicPity(save);
    if (cur >= VAULT_EPIC_PITY_LIMIT - 1) {
      pity.textContent = poolStats.hasEpic
        ? `★ 下次必出史诗 (${cur}/${VAULT_EPIC_PITY_LIMIT})`
        : `★ 史诗保底已就绪 (${cur}/${VAULT_EPIC_PITY_LIMIT})`;
      pity.classList.add('is-ready');
    } else {
      pity.textContent = `★ 史诗保底 ${cur}/${VAULT_EPIC_PITY_LIMIT}`;
    }
  };

  const renderLegend = (save: CampaignSaveState, eligible: HouseId[]) => {
    houses.replaceChildren(doc.createTextNode('已通关势力'));
    for (const id of eligible) {
      const emblem = doc.createElement('img');
      const house = KEYFORGE_HOUSES.find((h) => h.id === id)!;
      emblem.src = ui.houseIconUrl(id);
      emblem.alt = emblem.title = house.name;
      houses.append(emblem);
    }
    odds.replaceChildren(doc.createTextNode('单张概率'));
    for (const rarity of Object.keys(VAULT_ODDS) as (keyof typeof VAULT_ODDS)[]) {
      const label = doc.createElement('span');
      label.dataset.rarity = rarity;
      const symbol = doc.createElement('b');
      symbol.textContent = TIER_SYMBOL[rarity];
      label.append(symbol, `${rarity} ${VAULT_ODDS[rarity]}%`);
      odds.append(label);
    }
    renderPity(save);
  };

  const refreshChoice = () => {
    const remaining = row.querySelectorAll('.vault-card:not(.is-revealed), .is-flipping').length;
    const ready = !remaining;
    stage.classList.toggle('is-choosing', ready);
    claim.hidden = !ready;
    claim.disabled = !selected;
    claim.textContent = selected ? `收下「${selected.name}」` : '请选择一张卡牌';
  };

  const showFace = (button: HTMLButtonElement, card: KeyforgeCard, owned: number) => {
    const art = doc.createElement('img');
    const url = ui.cardArtUrl(card.number);
    art.src = url;
    art.alt = card.name;
    art.draggable = false;
    let retried = false;
    art.addEventListener('error', () => {
      if (retried || signal.aborted) return;
      retried = true;
      setTimeout(() => {
        if (!signal.aborted && art.isConnected) {
          art.src = `${url}${url.includes('?') ? '&' : '?'}r=${Date.now()}`;
        }
      }, 220);
    }, { signal });
    button.querySelector('.vault-front')!.replaceChildren(art);
    button.classList.add('is-revealed');
    const ownText = owned >= MAX_OWNED_CARD_COPIES
      ? `已拥有 ${owned}/${MAX_OWNED_CARD_COPIES} 张（已满）`
      : owned > 0
        ? `已拥有 ${owned}/${MAX_OWNED_CARD_COPIES} 张`
        : '未拥有';
    const caption = `${rarityLabel(card)} · ${ownText}`;
    button.querySelector('.vault-caption')!.textContent = caption;
    button.setAttribute('aria-label', `${card.house} · ${card.name} · ${caption}`);
  };

  const makeCard = (save: CampaignSaveState, card?: KeyforgeCard) => {
    const button = template.content.firstElementChild!.cloneNode(true) as HTMLButtonElement;
    if (!card) {
      button.disabled = true;
      button.setAttribute('aria-hidden', 'true');
      return button;
    }
    const owned = getOwnedCardCount(save, card.number);
    const tier = cardTier(card);
    button.dataset.rarity = tier;
    button.querySelector('.vault-lift')!.setAttribute('data-symbol', TIER_SYMBOL[tier]);
    button.querySelector<HTMLImageElement>('.vault-emblem')!.src = ui.houseIconUrl(card.houseId);
    button.setAttribute('aria-label', `翻开${card.house}卡牌`);
    if (reward || save.pendingVaultCrate?.revealed.includes(card.number)) showFace(button, card, owned);
    if (reward) {
      button.disabled = true;
      return button;
    }

    button.addEventListener('click', () => {
      if (!button.classList.contains('is-revealed')) {
        const result = revealVaultCard(card.number);
        if (!result.ok) {
          ui.showToast(result.reason!);
          ui.refresh();
          return;
        }
        button.classList.add('is-flipping');
        showFace(button, card, owned);
        sfx.playDeckFlip();
        void afterMotion(button.querySelector<HTMLElement>('.vault-flip')!, () => {
          button.classList.remove('is-flipping');
          renderPity(result.save);
          refreshChoice();
        });
        return;
      }
      if (!stage.classList.contains('is-choosing')) return;
      selected = card;
      for (const other of row.querySelectorAll('button')) {
        other.classList.toggle('is-selected', other === button);
        other.setAttribute('aria-pressed', String(other === button));
      }
      sfx.playAmberGain();
      refreshChoice();
    });
    return button;
  };

  buy.addEventListener('click', () => {
    const result = buyVaultCrate();
    if (!result.ok) {
      ui.showToast(result.reason!);
      ui.refresh();
      return;
    }
    reward = null;
    ui.refresh();
    sfx.playShuffle();
    for (const button of row.querySelectorAll('button')) {
      button.classList.add('is-dealing');
      void afterMotion(button, () => button.classList.remove('is-dealing'));
    }
  }, { signal });

  claim.addEventListener('click', () => {
    if (!selected) return;
    const result = claimVaultCard(selected.number);
    if (result.ok) {
      reward = selected;
      sfx.playForgeShard(3);
    } else {
      ui.showToast(result.reason!);
    }
    ui.refresh();
  }, { signal });

  return (save: CampaignSaveState) => {
    const offer = save.pendingVaultCrate;
    const eligible = getVaultHouses(save);
    const poolStats = getVaultPoolStats(save);
    const unlocked = save.unlockedSystems.includes('pod-tuner');
    const canBuy = unlocked && eligible.length > 0 && poolStats.total > 0 && save.crystalAmber >= VAULT_CRATE_PRICE;
    if (offer || (reward && getOwnedCardCount(save, reward.number) === 0)) reward = null;
    selected = null;
    stage.classList.toggle('is-preview', !offer && !reward);
    stage.classList.toggle('is-reward', !!reward);
    stage.classList.remove('is-choosing');
    title.textContent = reward ? '已加入牌库' : '秘库盲匣';
    buy.hidden = !!offer;
    buy.disabled = !canBuy || !!offer;
    claim.hidden = true;
    renderLegend(save, eligible);
    if (offer) {
      row.replaceChildren(...offer.cards.map((n) => makeCard(save, getCardByNumber(n))));
      refreshChoice();
    } else if (reward) {
      buy.querySelector('.vault-buy-label')!.textContent =
        poolStats.total === 0 ? '当前势力已集满' : canBuy ? '再开一匣' : '晶化琥珀不足';
      const winner = makeCard(save, reward);
      row.replaceChildren(winner);
      // Don't let a double-click on the confirmation buy the next crate.
      buy.disabled = true;
      void afterMotion(winner, () => { buy.disabled = !canBuy; });
    } else {
      row.replaceChildren(...Array.from({ length: VAULT_CRATE_SIZE }, () => makeCard(save)));
      buy.querySelector('.vault-buy-label')!.textContent = !unlocked ? '尚未解锁'
        : !eligible.length ? '暂无可抽势力'
        : poolStats.total === 0 ? '当前势力已集满'
        : canBuy ? '开启秘库盲匣' : '晶化琥珀不足';
    }
  };
}
