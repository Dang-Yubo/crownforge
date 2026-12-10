import type { UiInstance } from '@forgeax/engine/ui';
import { installBattleUi } from './battle-ui.ts';
import { installCardCodex } from './codex.ts';
import { installDecklistModal } from './decklist-modal.ts';
import { installDecksUi } from './decks-ui.ts';

const ENTRIES = {
  story: {
    title: '剧情模式',
    subtitle: '王冠纪元 · 章节征程',
    copy: '踏入王冠锻炉的古老秘境，顺着裂痕重铸失落的冠冕。首章战役与首领牌组正在筹备中。',
  },
  settings: {
    title: '设置',
    subtitle: '锻炉工坊 · 偏好与规则书',
    copy: '可点击下方「规则书」随时查阅 CrownForge 当前版本的完整详细规则。音量与画质调节将陆续开放。',
  },
} as const;

type PanelEntryId = keyof typeof ENTRIES;

function isPanelEntry(action: string): action is PanelEntryId {
  return Object.prototype.hasOwnProperty.call(ENTRIES, action);
}

function setScreenVisible(el: HTMLElement, visible: boolean): void {
  el.hidden = !visible;
  el.inert = !visible;
  if (visible) el.removeAttribute('aria-hidden');
  else el.setAttribute('aria-hidden', 'true');
}

/** Start screen + PvE & Online PvP + My Decks & Custom Builder + Card Codex + Rulebook Modal. */
export function installCrownMenu(
  root: ShadowRoot,
  ui: Pick<UiInstance, 'signal' | 'resourceUrl'>,
): void {
  const menu = root.querySelector<HTMLElement>('[data-screen="menu"]');
  const panel = root.querySelector<HTMLElement>('[data-screen="panel"]');
  const pveSetup = root.querySelector<HTMLElement>('[data-screen="pve-setup"]');
  const pvpLobby = root.querySelector<HTMLElement>('[data-screen="pvp-lobby"]');
  const battle = root.querySelector<HTMLElement>('[data-screen="battle"]');
  const deck = root.querySelector<HTMLElement>('[data-screen="deck"]');
  const codexScreen = root.querySelector<HTMLElement>('[data-screen="codex"]');
  const title = root.querySelector<HTMLElement>('[data-ui-part="panel-title"]');
  const subtitle = root.querySelector<HTMLElement>('[data-ui-part="panel-subtitle"]');
  const copy = root.querySelector<HTMLElement>('[data-ui-part="panel-copy"]');
  const settingsRulebookBtn = root.querySelector<HTMLElement>('[data-ui-part="settings-rulebook-btn"]');
  const rulebookModal = root.querySelector<HTMLElement>('[data-ui-part="rulebook-modal"]');

  if (
    !menu || !panel || !pveSetup || !pvpLobby || !battle || !deck || !codexScreen ||
    !title || !subtitle || !copy || !settingsRulebookBtn || !rulebookModal
  ) {
    throw new Error('CrownForge menu markup is incomplete');
  }
  const icons = [...panel.querySelectorAll<HTMLElement>('[data-entry-icon]')];
  const allScreens = [menu, panel, pveSetup, pvpLobby, battle, deck, codexScreen];

  const showOnly = (target: HTMLElement) => {
    for (const s of allScreens) setScreenVisible(s, s === target);
  };

  const setRulebookOpen = (open: boolean) => {
    setScreenVisible(rulebookModal, open);
  };

  const decklistModal = installDecklistModal(root, ui);
  const codex = installCardCodex(root, ui);
  const battleUi = installBattleUi(root, ui, decklistModal, {
    showSetup: () => showOnly(pveSetup),
    showPvpLobby: () => showOnly(pvpLobby),
    showBattle: () => showOnly(battle),
    showMenu: () => showOnly(menu),
    openRulebook: () => setRulebookOpen(true),
  });
  const decksUi = installDecksUi(root, ui, decklistModal, (deckId) => {
    battleUi.openSetup(deckId);
  });

  const showPanel = (id: PanelEntryId) => {
    const entry = ENTRIES[id];
    title.textContent = entry.title;
    subtitle.textContent = entry.subtitle;
    copy.textContent = entry.copy;
    settingsRulebookBtn.hidden = id !== 'settings';
    for (const icon of icons) {
      icon.hidden = icon.getAttribute('data-entry-icon') !== id;
    }
    showOnly(panel);
  };

  const onClick = (event: Event) => {
    const target = event.target;
    const origin = target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
    if (origin === rulebookModal) {
      setRulebookOpen(false);
      return;
    }
    const action = origin?.closest('[data-ui-action]')?.getAttribute('data-ui-action');
    if (!action) return;
    if (action === 'open-rulebook') { setRulebookOpen(true); return; }
    if (action === 'rulebook-close') { setRulebookOpen(false); return; }
    if (action === 'back') showOnly(menu);
    else if (action === 'pve') battleUi.openSetup();
    else if (action === 'pvp') battleUi.openPvpLobby();
    else if (action === 'deck' || action === 'codex-back') {
      decksUi.refresh();
      showOnly(deck);
    } else if (action === 'codex') {
      codex.open();
      showOnly(codexScreen);
    } else if (isPanelEntry(action)) {
      showPanel(action);
    }
  };
  root.addEventListener('click', onClick, { signal: ui.signal });
}
