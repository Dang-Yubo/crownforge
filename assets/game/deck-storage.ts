import { PRESET_DECKS, type ArchonDeck } from './decks.ts';
import { recordSeenCards } from './campaign/campaign-storage.ts';
import { deckCopyError } from '../shared/card-bundles.ts';

const STORAGE_KEY = 'crownforge:saved-decks:v1';

interface StoredDeckData {
  saved: ArchonDeck[];
  presetOverrides: Record<string, { name?: string; favorite?: boolean }>;
}

function loadRaw(): StoredDeckData {
  try {
    const text = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (!text) return { saved: [], presetOverrides: {} };
    const parsed = JSON.parse(text) as Partial<StoredDeckData>;
    return {
      saved: Array.isArray(parsed.saved) ? parsed.saved : [],
      presetOverrides: parsed.presetOverrides && typeof parsed.presetOverrides === 'object'
        ? parsed.presetOverrides
        : {},
    };
  } catch {
    return { saved: [], presetOverrides: {} };
  }
}

function saveRaw(data: StoredDeckData): void {
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota / private-mode restrictions
  }
}

/** Returns all available decks: user saved/favorited/custom decks first, followed by built-in presets (with user renames/favorites applied). */
export function getAllDecks(): ArchonDeck[] {
  const data = loadRaw();
  const presets = PRESET_DECKS.map((p) => {
    const ov = data.presetOverrides[p.id];
    return {
      ...p,
      name: ov?.name?.trim() || p.name,
      favorite: ov?.favorite ?? p.favorite ?? false,
    };
  });
  return [...data.saved, ...presets];
}

/** Old decks with invalid copies or incomplete bundles stay editable in My Decks but can't enter a match. */
export function getPlayableDecks(): ArchonDeck[] {
  return getAllDecks().filter((deck) => !deckCopyError(deck.cards));
}

export function saveOrUpdateDeck(deck: ArchonDeck): ArchonDeck[] {
  const error = deckCopyError(deck.cards);
  if (error) throw new Error(error);
  const data = loadRaw();
  const isPreset = PRESET_DECKS.some((p) => p.id === deck.id);
  if (isPreset) {
    data.presetOverrides[deck.id] = { name: deck.name, favorite: deck.favorite };
  } else {
    const idx = data.saved.findIndex((d) => d.id === deck.id);
    recordSeenCards([...(data.saved[idx]?.cards ?? []), ...deck.cards]);
    if (idx >= 0) data.saved[idx] = { ...deck };
    else data.saved.unshift({ ...deck });
  }
  saveRaw(data);
  return getAllDecks();
}

export function renameDeck(deckId: string, newName: string): ArchonDeck[] {
  const trimmed = newName.trim();
  if (!trimmed) return getAllDecks();
  const data = loadRaw();
  const isPreset = PRESET_DECKS.some((p) => p.id === deckId);
  if (isPreset) {
    data.presetOverrides[deckId] = { ...data.presetOverrides[deckId], name: trimmed };
  } else {
    const found = data.saved.find((d) => d.id === deckId);
    if (found) found.name = trimmed;
  }
  saveRaw(data);
  return getAllDecks();
}

export function toggleDeckFavorite(deckId: string): ArchonDeck[] {
  const data = loadRaw();
  const isPreset = PRESET_DECKS.some((p) => p.id === deckId);
  if (isPreset) {
    const cur = data.presetOverrides[deckId]?.favorite ?? false;
    data.presetOverrides[deckId] = { ...data.presetOverrides[deckId], favorite: !cur };
  } else {
    const found = data.saved.find((d) => d.id === deckId);
    if (found) found.favorite = !found.favorite;
  }
  saveRaw(data);
  return getAllDecks();
}

export function deleteSavedDeck(deckId: string): ArchonDeck[] {
  const data = loadRaw();
  const previous = data.saved.find((deck) => deck.id === deckId);
  if (previous) recordSeenCards(previous.cards);
  data.saved = data.saved.filter((d) => d.id !== deckId);
  saveRaw(data);
  return getAllDecks();
}
