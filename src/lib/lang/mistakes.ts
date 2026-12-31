// What went wrong in a typed answer, worked out on the device: accents, the
// gender's article, an ending, the order of the words, spelling, or another
// word altogether. Kept per deck so the commonest kind can be practised.

import { distance, fold, words } from '../practice';
import { articleOf, withoutArticle } from './gender';

export const KINDS = ['accents', 'gender', 'endings', 'order', 'spelling', 'word'] as const;
export type MistakeKind = (typeof KINDS)[number];

export interface Mistake {
  cardId: string;
  given: string;
  want: string;
  kind: MistakeKind;
  day: number;
}

/** The kind of slip between what was wanted and what was typed; null when they match or nothing was typed. */
export function kindOf(want: string, given: string, lang = ''): MistakeKind | null {
  const w = words(want);
  const g = words(given);
  if (!g.length || w.join(' ') === g.join(' ')) return null;
  const fw = w.map(fold);
  const fg = g.map(fold);
  if (fw.join(' ') === fg.join(' ')) return 'accents';
  const [a, b] = [articleOf(want, lang), articleOf(given, lang)];
  if (a !== b && fold(withoutArticle(want, lang)) === fold(withoutArticle(given, lang))) return 'gender';
  if (fw.length > 1 && [...fw].sort().join(' ') === [...fg].sort().join(' ')) return 'order';
  if (fw.length === fg.length) {
    const off = fw.map((x, i) => [x, fg[i]] as const).filter(([x, y]) => x !== y);
    const ending = ([x, y]: readonly [string, string]) => {
      let same = 0;
      while (same < Math.min(x.length, y.length) && x[same] === y[same]) same++;
      const [rx, ry] = [x.length - same, y.length - same];
      return same >= 3 && rx <= 4 && ry <= 4 && same >= Math.max(rx, ry);
    };
    if (off.every(ending) && !['ja', 'zh', 'ko'].includes(lang.slice(0, 2))) {
      // One letter inside a long word is spelling; a change right at the end is an ending.
      if (off.every(([x, y]) => x.slice(0, -4) === y.slice(0, x.length - 4) && distance(x.slice(-3), y.slice(-3), 3) > 0)) return 'endings';
    }
    if (off.every(([x, y]) => distance(x, y, 2) <= 2 && distance(x, y, 2) < x.length / 2)) return 'spelling';
  }
  return 'word';
}

/** How many of each kind, commonest first. */
export function tally(list: Mistake[]): { kind: MistakeKind; n: number; cards: string[] }[] {
  return KINDS.map((kind) => {
    const mine = list.filter((m) => m.kind === kind);
    return { kind, n: mine.length, cards: [...new Set(mine.map((m) => m.cardId))] };
  })
    .filter((x) => x.n)
    .sort((a, b) => b.n - a.n);
}
