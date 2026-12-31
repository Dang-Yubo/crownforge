import {
  buyVaultCrate,
  claimVaultCards,
  getVaultMastery,
  VAULT_PICK_COUNT,
  getOwnedCardCount,
  getVaultEpicPity,
  getVaultHouses,
  getVaultPoolStats,
  MAX_OWNED_CARD_COPIES,
  revealVaultCards,
  VAULT_CRATE_PRICE,
  VAULT_CRATE_SIZE,
  VAULT_EPIC_PITY_LIMIT,
  VAULT_ODDS,
} from '../game/campaign/campaign-storage.ts';
import { overflowValue } from '../game/campaign/collection.ts';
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
  const mastery = view.querySelector<HTMLElement>('.vault-mastery')!;
  const seal = view.querySelector<HTMLElement>('.vault-seal')!;
  const flipAll = view.querySelector<HTMLButtonElement>('.vault-flip-all')!;
  const selected = new Set<string>();
  const cardNumbers = new WeakMap<HTMLButtonElement, string>();
  let reward: readonly string[] = [];
  let picks = 0;
  let latestReveal: CampaignSaveState;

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
        if (cur >= VAULT_EPIC_PITY_LIMIT - 1 && poolStats.hasEpic) {
          pity.textContent = `★ 下次必出史诗 (${cur}/${VAULT_EPIC_PITY_LIMIT})`;
          pity.classList.add('is-ready');
        } else {
          pity.textContent = `★ 史诗保底 ${cur}/${VAULT_EPIC_PITY_LIMIT}`;
        }
      } else if (before >= VAULT_EPIC_PITY_LIMIT - 1 && poolStats.hasEpic) {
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
    odds.replaceChildren(doc.createTextNode('基础权重'));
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
    flipAll.hidden = ready || !!row.querySelector('.is-dealing');
    flipAll.disabled = !row.querySelector('.vault-card:not(.is-revealed)');
    claim.hidden = !ready;
    claim.disabled = selected.size !== picks;
    title.textContent = ready ? `选择 ${picks} 张入库` : '翻开秘藏';
    claim.textContent = claim.disabled ? `已选 ${selected.size} / ${picks} · 按住查看大图` : `收下 ${picks} 张卡牌`;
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
    const capped = !reward.length && owned >= MAX_OWNED_CARD_COPIES;
    const status = capped ? `溢出 +${overflowValue(card.number)} 晶珀`
      : owned ? `${owned}/${MAX_OWNED_CARD_COPIES}` : '新卡';
    button.querySelector('.vault-caption')!.textContent = `${rarityLabel(card)} · ${status}`;
    button.title = `${card.name} · ${ownText}\n${card.effect}`;
    button.setAttribute('aria-label', `${card.house} · ${card.name} · ${caption}`);
  };

  const flip = (buttons: HTMLButtonElement[]) => {
    const numbers = buttons.map(button => cardNumbers.get(button)!);
    const result = revealVaultCards(numbers);
    if (!result.ok) {
      ui.showToast(result.reason!);
      ui.refresh();
      return;
    }
    latestReveal = result.save;
    sfx.playDeckFlip();
    for (const button of buttons) {
      const n = cardNumbers.get(button)!;
      button.classList.add('is-flipping');
      showFace(button, getCardByNumber(n), getOwnedCardCount(result.save, n));
      void afterMotion(button.querySelector<HTMLElement>('.vault-flip')!, () => {
        button.classList.remove('is-flipping');
        if (!row.querySelector('.is-flipping')) renderPity(latestReveal);
        refreshChoice();
      });
    }
    refreshChoice();
  };

  const makeCard = (save: CampaignSaveState, card?: KeyforgeCard) => {
    const button = template.content.firstElementChild!.cloneNode(true) as HTMLButtonElement;
    if (!card) {
      button.disabled = true;
      button.setAttribute('aria-hidden', 'true');
      return button;
    }
    cardNumbers.set(button, card.number);
    const owned = getOwnedCardCount(save, card.number);
    const tier = cardTier(card);
    button.dataset.rarity = tier;
    button.querySelector('.vault-lift')!.setAttribute('data-symbol', TIER_SYMBOL[tier]);
    button.querySelector<HTMLImageElement>('.vault-emblem')!.src = ui.houseIconUrl(card.houseId);
    button.setAttribute('aria-label', `翻开${card.house}卡牌`);
    if (reward.length || save.pendingVaultCrate?.revealed.includes(card.number)) showFace(button, card, owned);
    if (reward.length) {
      button.disabled = true;
      return button;
    }

    button.addEventListener('click', (event) => {
      if (event.detail && inspected === button) return;
      if (!button.classList.contains('is-revealed')) return flip([button]);
      if (!stage.classList.contains('is-choosing')) return;
      if (selected.has(card.number)) selected.delete(card.number);
      else if (selected.size < picks) selected.add(card.number);
      else {
        ui.showToast('已选满，点已选的牌可取消选择');
        return;
      }
      const active = selected.has(card.number);
      button.classList.toggle('is-selected', active);
      button.setAttribute('aria-pressed', String(active));
      sfx.playAmberGain();
      refreshChoice();
    });
    return button;
  };

  // Keep inspection separate from selection. Pointer capture also handles a release off-card.
  const magnifier = view.querySelector<HTMLElement>('.vault-magnifier')!;
  let inspected: HTMLButtonElement | undefined;
  let hold: ReturnType<typeof setTimeout> | undefined;
  const endInspection = () => {
    clearTimeout(hold);
    magnifier.hidden = true;
    magnifier.replaceChildren();
  };
  row.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0) return;
    inspected = undefined;
    const button = (event.target as Element).closest<HTMLButtonElement>('.vault-card.is-revealed:not(.is-flipping)');
    if (!button || button.disabled) return;
    button.setPointerCapture(event.pointerId);
    hold = setTimeout(() => {
      if (button.isConnected && button.hasPointerCapture(event.pointerId)) {
        inspected = button;
        magnifier.replaceChildren(button.querySelector('.vault-front img')!.cloneNode());
        magnifier.hidden = false;
      }
    }, 320);
  }, { signal });
  row.addEventListener('lostpointercapture', endInspection, { signal });
  row.addEventListener('contextmenu', event => event.preventDefault(), { signal });
  signal.addEventListener('abort', endInspection, { once: true });

  flipAll.addEventListener('click', () => {
    flip([...row.querySelectorAll<HTMLButtonElement>('.vault-card:not(.is-revealed)')]);
  }, { signal });

  buy.addEventListener('click', () => {
    const result = buyVaultCrate();
    if (!result.ok) {
      ui.showToast(result.reason!);
      ui.refresh();
      return;
    }
    reward = [];
    ui.refresh();
    sfx.playShuffle();
    title.textContent = '冠冕共鸣';
    seal.hidden = false;
    flipAll.hidden = true;
    const buttons = row.querySelectorAll<HTMLButtonElement>('button');
    for (const button of buttons) {
      button.disabled = true;
      button.classList.add('is-dealing');
    }
    const last = buttons[buttons.length - 1]!;
    void afterMotion(last, () => {
      seal.hidden = true;
      for (const button of buttons) {
        button.classList.remove('is-dealing');
        button.disabled = false;
      }
      refreshChoice();
    });
  }, { signal });

  claim.addEventListener('click', () => {
    if (!picks || selected.size !== picks) return;
    const result = claimVaultCards([...selected]);
    if (result.ok) {
      reward = result.cards;
      sfx.playForgeShard(3);
    } else {
      ui.showToast(result.reason!);
    }
    ui.refresh();
  }, { signal });

  return (save: CampaignSaveState) => {
    const offer = save.pendingVaultCrate;
    const eligible = getVaultHouses(save);
    const pool = getVaultPoolStats(save);
    const unlocked = save.unlockedSystems.includes('pod-tuner');
    const canBuy = unlocked && pool.total > 0 && save.crystalAmber >= VAULT_CRATE_PRICE;
    const progress = getVaultMastery(save);
    const guarantee = Math.min(progress.guaranteedNew, pool.missing);
    const next = progress.next ? ` · ${progress.next} 章升至 ${progress.guaranteedNew + 1} 张` : '';
    mastery.textContent = unlocked
      ? `满星 ${progress.chapters} 章 · 新卡保底 ${guarantee} 张${next} · 可抽新卡 ${pool.missing} 种`
      : '通关 4-3 与单卡微调台同步解锁';
    mastery.title = `任意 3 / 5 / 7 章满星，每匣保底展示 1 / 2 / 3 张未拥有的牌。当前至少 ${guarantee} 张。持有 2 张即出池。`;
    if (offer || reward.some(n => !getOwnedCardCount(save, n))) reward = [];
    endInspection();
    selected.clear();
    picks = offer ? offer.pickCount ?? 1 : 0;
    seal.hidden = flipAll.hidden = claim.hidden = true;
    stage.classList.toggle('is-preview', !offer && !reward.length);
    stage.classList.toggle('is-reward', !!reward.length);
    stage.classList.remove('is-choosing');
    buy.hidden = !!offer;
    buy.disabled = !canBuy || !!offer;
    renderLegend(save, eligible);
    if (offer) {
      row.replaceChildren(...offer.cards.map(n => makeCard(save, getCardByNumber(n))));
      refreshChoice();
      return;
    }

    const size = Math.min(pool.total, VAULT_CRATE_SIZE);
    const count = Math.min(size, VAULT_PICK_COUNT);
    buy.querySelector('.vault-buy-label')!.textContent = !unlocked ? '尚未解锁'
      : !eligible.length ? '暂无可抽势力'
      : !size ? '当前势力已集满'
      : !canBuy ? '晶化琥珀不足'
      : `${reward.length ? '再开一匣' : '开启盲匣'} · ${size} 选 ${count}`;
    const hasOverflow = reward.some(n => save.overflowReceipt?.includes(n));
    title.textContent = hasOverflow ? '已领取 · 溢出已分解' : reward.length ? '已收入牌库' : '秘库盲匣';
    if (reward.length) {
      const winners = reward.map(n => makeCard(save, getCardByNumber(n)));
      row.replaceChildren(...winners);
      buy.disabled = true;
      void afterMotion(winners[0]!, () => { buy.disabled = !canBuy; });
    } else {
      row.replaceChildren(...Array.from({ length: VAULT_CRATE_SIZE }, () => makeCard(save)));
    }
  };
}
