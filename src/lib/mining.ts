// Adding a card from what you read: a word or phrase, its meaning, and the
// sentence it came from, with any sound or picture. Used by word look-up
// ("Add as card") and by the dictionary connection (Yomitan and others).
// New cards go to the deck's "New from reading" unit, and become lessons from there.

import type { RawNote } from './core/types';
import { align, hasKanji } from './furigana';
import { freeName, putMedia } from './media';
import { addEmptyDeck, data, editDeck, ensureDeck } from './store.svelte';
import { t } from './i18n';

export const INBOX = 'New from reading';

export interface Mined {
  front: string;
  back: string;
  /** Kana reading of the front, joined to it as furigana when it fits. */
  reading?: string;
  sentence?: string;
  sentenceMeaning?: string;
  notes?: string;
  labels?: string[];
  sounds?: { name: string; blob: Blob }[];
  pictures?: { name: string; blob: Blob }[];
}

/** The deck with this name, made when there is none. */
export function deckNamed(name: string): string {
  const want = name.trim() || t('From reading');
  const found = Object.values(data.decks).find((d) => d.name.toLowerCase() === want.toLowerCase());
  return found ? found.id : addEmptyDeck(want, { kind: 'words' });
}

/** Whether the deck already has a card with this question (ignoring case and spaces). */
export function hasQuestion(deckId: string, front: string): boolean {
  const key = (s: string) => s.toLowerCase().replace(/\[[^\]]*\]/g, '').replace(/\s+/g, '');
  const k = key(front);
  return !!k && Object.values(data.decks[deckId]?.notes ?? {}).some((n) => key(n.front) === k);
}

/** Add one card; returns the new note's id, or null when it could not be added. */
export async function addMined(deckId: string, m: Mined): Promise<string | null> {
  await ensureDeck(deckId);
  const front = m.reading && hasKanji(m.front) && !m.front.includes('[') ? (align(m.front, m.reading) ?? `${m.front}[${m.reading}]`) : m.front;
  const store = async (files: { name: string; blob: Blob }[] = []) => {
    const names: string[] = [];
    for (const f of files) {
      const name = await freeName(deckId, f.name);
      if (await putMedia(deckId, name, f.blob)) names.push(name);
    }
    return names;
  };
  const note: RawNote = { front: front.trim(), back: m.back.trim() };
  if (m.sentence?.trim()) note.extra = m.sentence.trim();
  const more = [m.sentenceMeaning, m.notes].map((x) => x?.trim()).filter((x): x is string => !!x);
  if (more.length) note.extraMore = more;
  if (m.labels?.length) note.labels = m.labels;
  const sounds = await store(m.sounds);
  const pictures = await store(m.pictures);
  if (sounds.length) note.amedia = sounds;
  if (pictures.length) note.qmedia = pictures;
  if (!note.front || !note.back) return null;
  const r = editDeck(deckId, [{ op: 'add', unit: INBOX, note }]);
  return r.added[0] ?? null;
}
