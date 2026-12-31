// Keeping what was typed wrong, per deck, so the commonest slips can be
// practised (lang/mistakes.ts sorts them). The last 400 of a deck are kept.

import { today } from './core';
import { kindOf } from './lang/mistakes';
import { data } from './store.svelte';

/** Remember a wrong typed answer, against the accepted answer closest to it. */
export function noteMistake(deckId: string, cardId: string, accepted: string[], given: string, lang: string): void {
  if (!given.trim() || !accepted.length) return;
  const order = ['accents', 'gender', 'endings', 'order', 'spelling', 'word'];
  const best = accepted
    .map((want) => ({ want, kind: kindOf(want, given, lang) }))
    .filter((x): x is { want: string; kind: NonNullable<ReturnType<typeof kindOf>> } => !!x.kind)
    .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))[0];
  if (!best) return;
  data.mistakes ??= {};
  data.mistakes[deckId] = [...(data.mistakes[deckId] ?? []), { cardId, given: given.trim().slice(0, 120), want: best.want.slice(0, 120), kind: best.kind, day: today() }].slice(-400);
}
