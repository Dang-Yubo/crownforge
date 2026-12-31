import { getCardByNumber } from '../game/decks.ts';
import { takeOverflowReceipt } from '../game/campaign/campaign-storage.ts';
import { overflowValue } from '../game/campaign/collection.ts';
import { rarityLabel } from '../shared/card-rarity.ts';
import { sfx } from './sfx.ts';

/** A receipt only. Credits are atomic with acquisition, never with a timer or click. */
export function installCardOverflow(
  root: HTMLElement, signal: AbortSignal, artUrl: (n: string) => string, amberIcon: () => HTMLImageElement,
) {
  const doc = root.ownerDocument;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const dismiss = () => {
    clearTimeout(timeout);
    root.hidden = true;
    root.replaceChildren();
  };
  signal.addEventListener('abort', dismiss, { once: true });
  return () => {
    const numbers = takeOverflowReceipt();
    if (!numbers.length) return;
    dismiss();
    const total = numbers.reduce((sum, n) => sum + overflowValue(n), 0);
    const art = doc.createElement('div');
    art.className = 'overflow-forge';
    const card = doc.createElement('img');
    card.src = artUrl(numbers[0]!);
    card.alt = '';
    art.append(card, amberIcon());
    const summary = doc.createElement('div');
    const title = doc.createElement('strong');
    title.textContent = `已满 2 张 · 超出的 ${numbers.length} 张自动分解`;
    const detail = doc.createElement('div');
    detail.className = 'overflow-list';
    const counts = new Map<string, number>();
    for (const n of numbers) counts.set(n, (counts.get(n) ?? 0) + 1);
    for (const [n, count] of counts) {
      const item = getCardByNumber(n);
      const line = doc.createElement('div');
      line.textContent = `${rarityLabel(item)} · ${item.name} ×${count}  +${overflowValue(n) * count}`;
      detail.append(line);
    }
    summary.append(title, detail);
    const gain = doc.createElement('b');
    gain.textContent = `+${total} 晶珀`;
    const close = doc.createElement('button');
    close.type = 'button';
    close.setAttribute('aria-label', '关闭分解明细');
    close.textContent = '×';
    close.addEventListener('click', dismiss);
    root.replaceChildren(art, summary, gain, close);
    root.hidden = false;
    sfx.playAmberGain();
    timeout = setTimeout(dismiss, Math.min(15000, 3600 + numbers.length * 850));
  };
}
