// Cards saved during a lesson to look at later: to be explained once Thoth
// can be reached, because the answer may be wrong, because the question is
// unclear, or just to see again. Saving never changes a card's schedule, and
// putting a card right keeps its progress and its old wording.

import { ask, askThoth } from './ai.svelte';
import { today } from './core';
import type { Edit, Note } from './core/types';
import { lookUpWord } from './dictionary';
import { dictsOn, plainWord } from './lookup.svelte';
import { data, editDeck, save, snap } from './store.svelte';

export const REASONS = ['explain', 'wrong', 'unclear', 'look'] as const;
export type Reason = (typeof REASONS)[number];

export interface SavedCard {
  id: string;
  deckId: string;
  noteId: string;
  cardId: string;
  why: Reason[];
  note: string;
  /** What had been answered, when it was marked wrong. */
  given: string;
  at: number;
  explanation?: string;
  verdict?: Verdict;
}

export interface Verdict {
  /** ok: the card is right; change: a better wording; unsure: Thoth cannot tell. */
  result: 'ok' | 'change' | 'unsure';
  why: string;
  front?: string;
  back?: string;
  extra?: string;
  /** What the learner's own dictionary says. */
  dictionary?: { title: string; meanings: string[] } | null;
}

export const savedFor = (deckId: string): SavedCard[] => (data.saved ?? []).filter((x) => x.deckId === deckId && data.decks[deckId]);
export const savedOf = (deckId: string, cardId: string): SavedCard | undefined => data.saved?.find((x) => x.deckId === deckId && x.cardId === cardId);
export const toExplain = (x: SavedCard) => x.why.includes('explain') && !x.explanation;
export const isDoubt = (x: SavedCard) => x.why.includes('wrong') || x.why.includes('unclear');

export function saveCard(entry: Omit<SavedCard, 'id' | 'at'>): SavedCard {
  const old = savedOf(entry.deckId, entry.cardId);
  const next: SavedCard = { ...(old ? snap(old) : { id: `s${Date.now().toString(36)}`, at: Date.now() }), ...entry };
  data.saved = [next, ...(data.saved ?? []).filter((x) => x.id !== next.id)].slice(0, 500);
  save({});
  return next;
}

export function removeSaved(ids: string[]): void {
  data.saved = (data.saved ?? []).filter((x) => !ids.includes(x.id));
  save({});
}
/** Put cleared cards back (undo). */
export function restoreSaved(list: SavedCard[]): void {
  data.saved = [...list, ...(data.saved ?? []).filter((x) => !list.some((y) => y.id === x.id))];
  save({});
}
function patch(id: string, fields: Partial<SavedCard>): void {
  data.saved = (data.saved ?? []).map((x) => (x.id === id ? { ...x, ...fields } : x));
  save({});
}

export async function explainSaved(x: SavedCard, onText?: (soFar: string) => void): Promise<void> {
  const text = await ask<string>('explain', snap(data.decks[x.deckId]), { noteId: x.cardId, given: x.given }, onText);
  patch(x.id, { explanation: text });
}

/** Thoth's second look at a doubted card, with the learner's dictionary beside it. */
export async function checkSaved(x: SavedCard): Promise<Verdict> {
  const deck = data.decks[x.deckId];
  const n = deck.notes[x.noteId];
  const r = await askThoth<{ result?: string; why?: string; question?: string; answer?: string; extra?: string }>(
    [
      {
        role: 'system',
        content:
          'A learner doubts one of their flashcards. Judge the card itself: is its answer right, and is its question clear enough to have one answer? ' +
          'Be candid; do not agree with the learner or with the card just to please. Suggest the smallest change that puts it right. ' +
          'Reply with JSON: {"result":"ok" or "change" or "unsure","why":"two or three plain sentences","question":"new question, only if it should change","answer":"new answer, only if it should change","extra":"a short note to add, only if it helps"}',
      },
      { role: 'user', content: JSON.stringify({ deck: deck.name, question: n.front, answer: n.back, alsoAccepted: n.alts ?? [], note: n.extra ?? '', doubt: x.why.filter((w) => w !== 'look'), learnerWrites: x.note, learnerAnswered: x.given }) },
    ],
    { json: true, strong: true, temperature: 0.1 },
  );
  const clean = (s: unknown, old: string) => (typeof s === 'string' && s.trim() && s.trim() !== old.trim() ? s.trim() : undefined);
  const v: Verdict = { result: r.result === 'ok' || r.result === 'change' ? r.result : 'unsure', why: String(r.why ?? ''), front: clean(r.question, n.front), back: clean(r.answer, n.back), extra: clean(r.extra, n.extra ?? '') };
  if (v.result === 'change' && !v.front && !v.back && !v.extra) v.result = 'unsure';
  v.dictionary = await inDictionary(n, deck.options.look.lang, deck.options.look.langBack);
  patch(x.id, { verdict: v });
  return v;
}

/** What the learner's own dictionaries say about a card's word. */
async function inDictionary(n: Note, lang = '', langBack = ''): Promise<Verdict['dictionary']> {
  for (const [text, l] of [[n.front, lang], [n.back, langBack || lang]] as const) {
    const w = text.replace(/\[[^\]]*\]/g, '').trim();
    if (!w || plainWord(w).split(' ').length > 3) continue;
    try {
      const f = (await lookUpWord(w, l, await dictsOn()))[0];
      if (f) return { title: f.dict.title, meanings: f.meanings.slice(0, 3) };
    } catch {
      /* no dictionaries here */
    }
  }
  return null;
}

/** Put a card right. Its progress stays; the old wording is kept on the card. Returns how to undo it. */
export function applyFix(x: SavedCard, change: { front?: string; back?: string; extra?: string }, who: 'thoth' | 'you'): () => void {
  const before = snap(data.decks[x.deckId].notes[x.noteId]);
  const edit: Edit = { op: 'update', noteId: x.noteId, ...change, keepWas: { who, day: today() } };
  editDeck(x.deckId, [edit], who === 'thoth');
  const kept = snap(x);
  removeSaved([x.id]);
  return () => {
    editDeck(x.deckId, [{ op: 'update', noteId: x.noteId, front: before.front, back: before.back, extra: before.extra ?? '' }]);
    restoreSaved([kept]);
  };
}
