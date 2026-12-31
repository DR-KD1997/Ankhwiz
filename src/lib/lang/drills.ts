// Quick rounds made from the deck: two answers that are easily confused, the
// article of a noun, the tones of a word. Practice only.

import type { Deck, Note, Progress } from '../core/types';
import { plainText } from '../media';
import { kanaOf, pieces, plainOf } from '../furigana';
import { shuffled } from '../tasks/shuffle';
import { confusable } from './confusable';
import { articleOf, genderOf, withoutArticle } from './gender';
import { tonePair, withMarks } from './pinyin';

export interface Question {
  /** What is shown; empty when the question is only heard. */
  prompt: string;
  say?: string;
  options: string[];
  answer: string;
  /** Shown once answered. */
  after: string;
}

const other = (side: 'front' | 'back') => (side === 'front' ? 'back' : 'front');
const text = (n: Note, side: 'front' | 'back') => plainOf(plainText(n[side])).trim();

/** The meaning of one of two look-alikes: which word is it? With `heard`, the word itself is played instead. */
export function lookalikes(deck: Deck, side: 'front' | 'back', lang: string, heard = false, count = 12): Question[] {
  const pairs = confusable(Object.values(deck.notes).filter((n) => !n.cloze && !n.occlusion), side, lang);
  return shuffled(pairs)
    .slice(0, count)
    .map(({ a, b }) => {
      const [x, y] = shuffled([deck.notes[a], deck.notes[b]]);
      const options = [text(deck.notes[a], side), text(deck.notes[b], side)];
      return { prompt: heard ? '' : text(x, other(side)), say: heard ? kanaOf(plainText(x[side])) : undefined, options, answer: text(x, side), after: `${text(x, side)}: ${text(x, other(side))} · ${text(y, side)}: ${text(y, other(side))}` };
    });
}

const SETS: Record<string, string[]> = { de: ['der', 'die', 'das'], es: ['el', 'la'], fr: ['le', 'la'], it: ['il', 'lo', 'la'], pt: ['o', 'a'], nl: ['de', 'het'] };
/** The article of nouns the learner has met. */
export function genders(deck: Deck, progress: Progress, side: 'front' | 'back', lang: string, count = 15): Question[] {
  const set = SETS[lang.slice(0, 2)] ?? [];
  const nouns = Object.values(deck.notes).filter((n) => {
    const s = text(n, side);
    return genderOf(s, lang) && set.includes(articleOf(s, lang)) && !n.cloze;
  });
  const met = nouns.filter((n) => progress[n.id]);
  return shuffled(met.length >= 5 ? met : nouns)
    .slice(0, count)
    .map((n) => ({ prompt: withoutArticle(text(n, side), lang), say: undefined, options: set, answer: articleOf(text(n, side), lang), after: `${text(n, side)}: ${text(n, other(side))}` }));
}

/** A word's pinyin: over its characters, or written on either side or in the notes. */
export function pinyinOf(n: Note): string {
  for (const s of [n.front, n.back]) {
    const r = pieces(plainText(s)).map((p) => p.reading ?? '').join(' ').trim();
    if (tonePair(r)) return withMarks(r);
  }
  for (const s of [n.front, n.back, ...(n.frontMore ?? []), n.extra ?? '', ...(n.extraMore ?? [])]) {
    const m = plainText(s).match(/[a-zü\u00e0-\u01dc]+\d?(?:\s?[a-zü\u00e0-\u01dc]+\d?)?/gi) ?? [];
    for (const x of m) if (tonePair(x)) return withMarks(x);
  }
  return '';
}

/** Two-syllable words with their tones, heard and named. */
export function tones(deck: Deck, side: 'front' | 'back', count = 15): Question[] {
  const list = Object.values(deck.notes)
    .map((n) => ({ n, p: pinyinOf(n) }))
    .filter((x) => x.p && tonePair(x.p));
  return shuffled(list)
    .slice(0, count)
    .map(({ n, p }) => {
      const answer = tonePair(p)!;
      const all = new Set([answer]);
      const digits = '1234';
      while (all.size < 4) all.add(`${digits[Math.floor(Math.random() * 4)]}-${Math.random() < 0.15 ? 5 : digits[Math.floor(Math.random() * 4)]}`);
      return { prompt: text(n, side), say: text(n, side), options: [...all].sort(), answer, after: `${text(n, side)} ${p}: ${text(n, other(side))}` };
    });
}
