// The commonest words of a language, to see how much of everyday speech a
// deck covers and which words to learn next. The lists are carried by the
// app: 4,000 words a language, from film and television subtitles.

import { fold } from '../practice';

const files = import.meta.glob<string>('../data/freq/*.txt', { query: '?raw', import: 'default' });
const cache = new Map<string, string[]>();
const code = (lang: string) => {
  const l = lang.slice(0, 2).toLowerCase();
  return l === 'no' || l === 'nn' ? 'nb' : l === 'yu' ? 'zh' : l;
};
export const hasList = (lang: string) => `../data/freq/${code(lang)}.txt` in files;
export async function commonWords(lang: string): Promise<string[]> {
  const c = code(lang);
  const kept = cache.get(c);
  if (kept) return kept;
  const load = files[`../data/freq/${c}.txt`];
  const list = load ? (await load()).split('\n') : [];
  cache.set(c, list);
  return list;
}

/** Share of running speech the word at each rank stands for, by Zipf's law, scaled so the 4,000 commonest make up nine tenths. */
export function coverage(list: string[], knows: (w: string) => boolean): { known: number; share: number; next: { word: string; rank: number }[] } {
  let total = 0;
  let have = 0;
  let known = 0;
  const next: { word: string; rank: number }[] = [];
  list.forEach((w, i) => {
    const weight = 1 / (i + 2.7);
    total += weight;
    if (knows(w)) {
      have += weight;
      known++;
    } else if (next.length < 60) next.push({ word: w, rank: i + 1 });
  });
  return { known, share: total ? (have / total) * 0.9 : 0, next };
}

/** Whether a word is known, forgiving accents and, for longer words, a changed ending. */
export function knower(known: Set<string>): (w: string) => boolean {
  const stems = new Set([...known].filter((k) => k.length >= 6).map((k) => k.slice(0, -2)));
  return (w) => {
    const f = fold(w);
    return known.has(f) || (f.length >= 6 && stems.has(f.slice(0, -2)));
  };
}
