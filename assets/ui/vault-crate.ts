import {
  buyVaultCrate,
  claimVaultCard,
  getVaultHouses,
  revealVaultCard,
  VAULT_CRATE_PRICE,
  VAULT_CRATE_SIZE,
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
  const description = view.querySelector<HTMLElement>('[data-ui-part="ow-crate-desc"]')!;
  const houses = view.querySelector<HTMLElement>('.vault-houses')!;
  const odds = view.querySelector<HTMLElement>('.vault-odds')!;
  const progress = view.querySelector<HTMLElement>('.vault-progress')!;
  const buy = view.querySelector<HTMLButtonElement>('[data-ui-action="ow-buy-crate"]')!;
  const claim = view.querySelector<HTMLButtonElement>('[data-ui-action="ow-claim-crate"]')!;
  buy.querySelector('.vault-price')!.textContent = String(VAULT_CRATE_PRICE);
  let selected: KeyforgeCard | null = null;
  let reward: KeyforgeCard | null = null;

  // A cancelled animation (tab switch or reduced motion) must never block a paid offer.
  const afterMotion = async (el: HTMLElement, done: () => void) => {
    const animations = el.getAnimations?.() ?? [];
    await Promise.allSettled(animations.map((a) => a.finished));
    if (!signal.aborted && row.contains(el)) done();
  };

  const renderLegend = (eligible: HouseId[]) => {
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
  };

  const refreshChoice = () => {
    const remaining = row.querySelectorAll('.vault-card:not(.is-revealed), .is-flipping').length;
    const ready = !remaining;
    stage.classList.toggle('is-choosing', ready);
    progress.hidden = ready;
    claim.hidden = !ready;
    claim.disabled = !selected;
    progress.textContent = `已翻开  ${VAULT_CRATE_SIZE - remaining} / ${VAULT_CRATE_SIZE}`;
    description.textContent = ready
      ? '选中一张心仪的牌，确认后加入牌库。'
      : '悬停查看稀有度光芒，点击翻开卡牌。全部翻开后可选一张。';
    claim.textContent = selected ? `收下「${selected.name}」` : '请选择一张卡牌';
  };

  const showFace = (button: HTMLButtonElement, card: KeyforgeCard, owned: number) => {
    const art = doc.createElement('img');
    art.src = ui.cardArtUrl(card.number);
    art.alt = card.name;
    art.draggable = false;
    button.querySelector('.vault-front')!.replaceChildren(art);
    button.classList.add('is-revealed');
    const caption = `${rarityLabel(card)} · ${owned ? `已拥有 ${owned} 张` : '未拥有'}`;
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
    const owned = save.ownedBonusCards.filter((n) => n === card.number).length;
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
    const unlocked = save.unlockedSystems.includes('pod-tuner');
    const canBuy = unlocked && eligible.length > 0 && save.crystalAmber >= VAULT_CRATE_PRICE;
    if (offer || (reward && !save.ownedBonusCards.includes(reward.number))) reward = null;
    selected = null;
    stage.classList.toggle('is-preview', !offer && !reward);
    stage.classList.toggle('is-reward', !!reward);
    stage.classList.remove('is-choosing');
    title.textContent = reward ? '已加入牌库' : '秘库盲匣';
    buy.hidden = !!offer;
    buy.disabled = !canBuy || !!offer;
    claim.hidden = progress.hidden = true;
    renderLegend(eligible);
    if (offer) {
      row.replaceChildren(...offer.cards.map((n) => makeCard(save, getCardByNumber(n))));
      refreshChoice();
    } else if (reward) {
      description.textContent = `「${reward.name}」已收录，可在「势力舱库 · 单卡微调台」中使用。`;
      buy.querySelector('.vault-buy-label')!.textContent = canBuy ? '再开一匣' : '晶化琥珀不足';
      const winner = makeCard(save, reward);
      row.replaceChildren(winner);
      // Don't let a double-click on the confirmation buy the next crate.
      buy.disabled = true;
      void afterMotion(winner, () => { buy.disabled = !canBuy; });
    } else {
      row.replaceChildren(...Array.from({ length: VAULT_CRATE_SIZE }, () => makeCard(save)));
      description.textContent = unlocked
        ? '从已通关势力中抽三选一。特殊组合中的卡牌不参与抽取。'
        : '通关 4-3 后开启秘库盲匣，每通关一章就会加入对应势力的卡牌。';
      buy.querySelector('.vault-buy-label')!.textContent = !unlocked ? '尚未解锁'
        : !eligible.length ? '暂无可抽势力' : canBuy ? '开启秘库盲匣' : '晶化琥珀不足';
    }
  };
}
