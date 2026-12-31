// What was said against what should have been said, word by word.

import { distance, fold, words } from '../practice';

export interface SaidWord {
  text: string;
  ok: 'yes' | 'near' | 'no';
}
const cjk = (s: string) => /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/.test(s);
const units = (s: string) => (cjk(s) ? [...s.replace(/[\p{P}\p{S}\s]/gu, '')] : words(s));

/** Each word of the sentence: said, nearly said, or not heard. The best of several guesses is taken. */
export function compareSaid(want: string, guesses: string[]): { words: SaidWord[]; share: number } {
  let best: { words: SaidWord[]; share: number } = { words: units(want).map((text) => ({ text, ok: 'no' })), share: 0 };
  for (const g of guesses) {
    const w = units(want);
    const h = units(g);
    // Line the two up (the longest common run of words, a near word counting half).
    const same = (a: string, b: string) => (fold(a) === fold(b) ? 1 : fold(a).length > 3 && distance(fold(a), fold(b), 1) <= 1 ? 0.5 : 0);
    const T = Array.from({ length: w.length + 1 }, () => new Array<number>(h.length + 1).fill(0));
    for (let i = w.length - 1; i >= 0; i--) for (let j = h.length - 1; j >= 0; j--) T[i][j] = Math.max(T[i + 1][j], T[i][j + 1], same(w[i], h[j]) ? T[i + 1][j + 1] + same(w[i], h[j]) : 0);
    const out: SaidWord[] = [];
    let j = 0;
    for (let i = 0; i < w.length; i++) {
      while (j < h.length && T[i][j] === T[i][j + 1] && !(same(w[i], h[j]) && T[i][j] === T[i + 1][j + 1] + same(w[i], h[j]))) j++;
      const s = j < h.length ? same(w[i], h[j]) : 0;
      if (s && T[i][j] === T[i + 1][j + 1] + s) {
        out.push({ text: w[i], ok: s === 1 ? 'yes' : 'near' });
        j++;
      } else out.push({ text: w[i], ok: 'no' });
    }
    const share = w.length ? out.reduce((n, x) => n + (x.ok === 'yes' ? 1 : x.ok === 'near' ? 0.5 : 0), 0) / w.length : 0;
    if (share > best.share) best = { words: out, share };
  }
  return best;
}
