// Marking the subject exercises. Pure rules with no screen attached: each
// takes the task and what was given, and says right, nearly or wrong.

import { plural, t } from '../i18n';
import type { Mark, TaskOf } from './types';

/** Lower case without accents, for telling an accent slip from a mistake. */
export const bare = (s: string) =>
  s
    .trim()
    .toLocaleLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/ı/g, 'i')
    .replace(/[’‘`]/g, "'")
    .replace(/\s+/g, ' ');
const exact = (s: string) => s.trim().normalize('NFC').toLocaleLowerCase().replace(/[’‘`]/g, "'").replace(/\s+/g, ' ');

export type Cell = 'right' | 'slip' | 'wrong';
/** One cell of a table, or one missing word: right, an accent slip, or wrong. "a / b" accepts either. */
export function markCell(want: string, given: string): Cell {
  const all = want.split(/\s*\/\s*/).concat(want);
  if (all.some((w) => exact(w) === exact(given))) return 'right';
  return given.trim() && all.some((w) => bare(w) === bare(given)) ? 'slip' : 'wrong';
}

export function markCells(cells: Cell[]): Mark {
  const slips = cells.filter((c) => c === 'slip').length;
  const wrong = cells.filter((c) => c === 'wrong').length;
  if (wrong) return { verdict: 'wrong', note: t('{right} of {total} right.', { right: cells.length - wrong, total: cells.length }) };
  return slips ? { verdict: 'nearly', note: plural('Watch the accent in {n} of them.', 'Watch the accents in {n} of them.', slips) } : { verdict: 'right' };
}

/** Steps in order: which are in their place, counting only the order between them. */
export function orderMarks(items: string[], given: string[]): boolean[] {
  // The longest run already in the right order is kept; the rest are out of place.
  const at = given.map((g) => items.indexOf(g));
  const best: number[][] = [];
  at.forEach((x, i) => {
    let run: number[] = [];
    for (let j = 0; j < i; j++) if (at[j] < x && best[j].length > run.length) run = best[j];
    best.push([...run, i]);
  });
  const keep = new Set(best.reduce((a, b) => (b.length > a.length ? b : a), [] as number[]));
  return given.map((_, i) => keep.has(i));
}

export function markOrder(items: string[], given: string[]): Mark {
  if (given.length === items.length && given.every((g, i) => g === items[i])) return { verdict: 'right' };
  const off = orderMarks(items, given).filter((x) => !x).length;
  return { verdict: 'wrong', note: plural('{n} step is out of place.', '{n} steps are out of place.', off) };
}

/** Things put into groups (or effects matched to causes): how many are where they belong. */
export function markPlaces(want: Record<string, string>, given: Record<string, string>): Mark {
  const all = Object.keys(want);
  const right = all.filter((k) => want[k] === given[k]).length;
  return right === all.length ? { verdict: 'right' } : { verdict: 'wrong', note: t('{right} of {total} right.', { right, total: all.length }) };
}

/** A year on the timeline: exact is right, within a few years nearly. */
export function markYear(task: TaskOf<'timeline'>, given: number): Mark {
  const off = Math.abs(given - task.year);
  if (!off) return { verdict: 'right' };
  return off <= (task.near ?? 5) ? { verdict: 'nearly', note: plural('{n} year out.', '{n} years out.', off) } : { verdict: 'wrong', note: plural('{n} year out.', '{n} years out.', off) };
}

/** A year as people say it: 44 BC, not −44. */
export const yearText = (y: number) => (y < 0 ? t('{n} BC', { n: -y }) : String(y));
export function parseYear(s: string): number | null {
  const m = /^\s*(-|−)?\s*(\d{1,5})\s*(bc|bce|v\.?\s?chr|av\.?\s?j|a\.?\s?c\.?|до\s?н|mö|前)?/i.exec(s.replace(/^\s*(ad|ce|c\.|ca\.?)\s*/i, '').replace(/^紀元前|^公元前/, '-'));
  if (!m) return null;
  return (m[1] || m[3] ? -1 : 1) * Number(m[2]);
}

/** A tap on a picture, as shares of its width and height. */
export function markSpot(task: TaskOf<'spot'>, x: number, y: number, aspect = 1): Mark {
  const d = Math.hypot(x - task.x, (y - task.y) / aspect);
  return d <= task.r ? { verdict: 'right' } : d <= task.r * 1.6 ? { verdict: 'nearly', note: t('Just beside it.') } : { verdict: 'wrong' };
}

/** Key points covered: three of four are enough unless the card says otherwise. */
export function markPoints(points: string[], hit: boolean[], need?: number): Mark {
  const n = hit.filter(Boolean).length;
  const enough = need ?? Math.ceil(points.length * 0.75);
  if (n >= points.length) return { verdict: 'right' };
  return { verdict: n >= enough ? 'nearly' : 'wrong', note: t('{right} of {total} points.', { right: n, total: points.length }) };
}

// ---------- quotes with growing blanks ----------

export interface Bit {
  text: string;
  /** Left out, to be typed. */
  gap: boolean;
}
/** A quote with some of its words left out: a quarter at first, all of them in the last stages. */
export function blanks(text: string, stage: number, random = Math.random): Bit[] {
  const parts = text.match(/[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*|[^\p{L}\p{N}]+/gu) ?? [];
  const at = parts.map((p, i) => (/^[\p{L}\p{N}]/u.test(p) ? i : -1)).filter((i) => i >= 0);
  const share = [0.25, 0.25, 0.5, 0.75, 1, 1][Math.min(5, Math.max(0, stage))];
  const n = Math.max(1, Math.round(at.length * share));
  const pick = new Set<number>();
  // Longer words first when only some are left out: "the" and "of" teach little.
  const pool = at.map((i) => ({ i, w: parts[i].length + random() * 4 })).sort((a, b) => b.w - a.w);
  for (const p of pool.slice(0, n)) pick.add(p.i);
  return parts.map((p, i) => ({ text: p, gap: pick.has(i) }));
}

// ---------- chemical equations ----------

export interface Side {
  n: number;
  what: string;
}
const norm = (s: string) => s.replace(/[₀-₉]/g, (c) => String('₀₁₂₃₄₅₆₇₈₉'.indexOf(c))).replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻]/g, (c) => '^' + '0123456789+-'['⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻'.indexOf(c)]);
/** "2H2 + O2 -> 2H2O" as its two sides; null when it is not an equation. */
export function parseEquation(text: string): { left: Side[]; right: Side[]; arrow: string } | null {
  const m = /^(.*?)\s*(<=>|<->|⇌|→|->|=>|⟶|=)\s*(.*)$/s.exec(text.trim());
  if (!m) return null;
  const side = (s: string): Side[] | null => {
    const out: Side[] = [];
    for (const part of s.split(/\s+\+\s+|(?<=[A-Za-z0-9₀-₉)\]])\+(?=\s*\d*[A-Z(])/)) {
      const p = /^\s*(\d*)\s*([A-Z(\[].*?|e\^?-|e⁻)\s*$/.exec(part);
      if (!p) return null;
      out.push({ n: Number(p[1] || 1), what: norm(p[2]).replace(/\s+/g, '') });
    }
    return out.length ? out : null;
  };
  const left = side(m[1]);
  const right = side(m[3]);
  return left && right ? { left, right, arrow: /⇌|<=>|<->/.test(m[2]) ? '⇌' : '→' } : null;
}

/** Atoms of a formula, with brackets: Ca(OH)2 has 1 Ca, 2 O, 2 H. */
export function atoms(formula: string): Record<string, number> {
  const s = formula.replace(/\((aq|s|l|g)\)$/, '').replace(/\^\d*[+-]$/, '');
  const stack: Record<string, number>[] = [{}];
  for (const m of s.matchAll(/([A-Z][a-z]?)(\d*)|([(\[])|([)\]])(\d*)/g)) {
    const top = stack[stack.length - 1];
    if (m[1]) top[m[1]] = (top[m[1]] ?? 0) + Number(m[2] || 1);
    else if (m[3]) stack.push({});
    else if (m[4] && stack.length > 1) {
      const inner = stack.pop()!;
      const out = stack[stack.length - 1];
      for (const [k, v] of Object.entries(inner)) out[k] = (out[k] ?? 0) + v * Number(m[5] || 1);
    }
  }
  return stack[0];
}

/** The numbers in front, marked: balanced in the smallest whole numbers, balanced but not smallest, or not balanced. */
export function markEquation(eq: { left: Side[]; right: Side[] }, given: number[]): Mark {
  const all = [...eq.left, ...eq.right];
  if (given.every((g, i) => g === all[i].n)) return { verdict: 'right' };
  const count: Record<string, number> = {};
  all.forEach((s, i) => {
    for (const [k, v] of Object.entries(atoms(s.what))) count[k] = (count[k] ?? 0) + v * given[i] * (i < eq.left.length ? 1 : -1);
  });
  const off = Object.entries(count).filter(([, v]) => v !== 0);
  if (!off.length && given.every((g) => g > 0)) return { verdict: 'nearly', note: t('Balanced, but not with the smallest whole numbers.') };
  const [el, v] = off[0] ?? ['', 0];
  return { verdict: 'wrong', note: !el ? undefined : v > 0 ? t('{el} does not balance: {n} too many on the left.', { el, n: v }) : t('{el} does not balance: {n} too many on the right.', { el, n: -v }) };
}

// ---------- code ----------

/** Output or a line of code, compared without fuss over spaces at the ends of lines or kinds of quotes. */
export function sameCode(a: string, b: string, line = false): boolean {
  const n = (s: string) => {
    const x = s.replace(/\r/g, '').split('\n').map((l) => l.trimEnd()).join('\n').trim();
    return line ? x.replace(/"/g, "'").replace(/\s+/g, ' ').replace(/\s*([()[\]{},:;=+\-*/<>])\s*/g, '$1').replace(/;$/, '') : x;
  };
  return n(a) === n(b);
}
