// Figures for the Statistics page, worked out from each card's answer history.
//
// "Remembered" counts typed answers only (stage 3 and up), and only the first
// answer of a day that came at least a day after the one before: that is the
// answer that tests memory. Picking from options is easier than recalling, so
// counting it would make memory look stronger than it is. The same rule
// decides which answers the scheduler can be fitted on (core/src/fit.rs).
import type { CardState, Progress } from './core/types';

export type Range = 'month' | 'quarter' | 'year';
export const RANGE_DAYS: Record<Range, number> = { month: 30, quarter: 91, year: 365 };

const DAY = 86_400_000;
/** A moment's local day number, as the core counts days. */
export function dayOf(ms: number): number {
  return Math.floor((ms - new Date(ms).getTimezoneOffset() * 60_000) / DAY);
}
/** Monday = 0 … Sunday = 6 for a local day number (day 0 was a Thursday). */
export const weekday = (day: number) => (((day + 3) % 7) + 7) % 7;

export interface Bucket {
  /** First day of the bucket. */
  from: number;
  /** Share remembered, or null when there were too few answers to say. */
  rate: number | null;
  answers: number;
}

export interface Stats {
  /** Typed answers that test memory, in the range, and how many were right. */
  scored: number;
  remembered: number | null;
  /** Every answer in the range. */
  answers: number;
  /** Seconds spent answering, when answers carry their time (from 0.8.0). */
  seconds: number;
  timed: boolean;
  daysStudied: number;
  rangeDays: number;
  buckets: Bucket[];
  /** Right first time, per stage 2–5, in the range. */
  byStage: { stage: number; right: number; total: number }[];
  /** Reviews due on each of the next 30 days (overdue ones today). */
  forecast: number[];
  /** Answers per day for the activity grid: 15 weeks, Monday first, ending this Sunday. */
  grid: { day: number; n: number; future: boolean }[];
  /** Cards in each stage at the end of each of the last 12 weeks, oldest first. */
  weeks: number[][];
  /** Typed answers the scheduler could be fitted on (all time). */
  fitAnswers: number;
}

interface Scored {
  day: number;
  ok: boolean;
  stage: number;
  first: boolean;
  tested: boolean;
}

function walk(card: CardState): Scored[] {
  const out: Scored[] = [];
  let last: number | null = null;
  for (const h of card.hist ?? []) {
    const first = last !== h.day;
    out.push({ day: h.day, ok: h.ok, stage: h.stage, first, tested: first && last !== null && h.day - last >= 1 && h.stage >= 3 });
    last = h.day;
  }
  return out;
}

export function computeStats(progresses: Progress[], today: number, range: Range): Stats {
  const rangeDays = RANGE_DAYS[range];
  const from = today - rangeDays + 1;
  const size = range === 'year' ? Math.ceil(rangeDays / 12) : 7;
  const nb = Math.ceil(rangeDays / size);
  const bOk = new Array(nb).fill(0);
  const bAll = new Array(nb).fill(0);
  const stRight = [0, 0, 0, 0, 0, 0];
  const stAll = [0, 0, 0, 0, 0, 0];
  const forecast = new Array(30).fill(0);
  const studied = new Set<number>();
  const perDay = new Map<number, number>();
  const gridStart = today - weekday(today) - 14 * 7;
  const weekEnds = Array.from({ length: 12 }, (_, i) => today - 7 * (11 - i));
  const weeks = weekEnds.map(() => [0, 0, 0, 0, 0]);
  let scored = 0;
  let right = 0;
  let answers = 0;
  let seconds = 0;
  let timed = false;
  let fitAnswers = 0;

  for (const progress of progresses) {
    for (const card of Object.values(progress)) {
      const seq = walk(card);
      const hist = card.hist ?? [];
      hist.forEach((h, i) => {
        if (h.day >= gridStart) perDay.set(h.day, (perDay.get(h.day) ?? 0) + 1);
        if (h.day < from || h.day > today) return;
        answers++;
        studied.add(h.day);
        if (h.s !== undefined) {
          seconds += h.s;
          timed = true;
        }
        const s = seq[i];
        if (s.first && s.stage >= 2) {
          stAll[s.stage]++;
          if (s.ok) stRight[s.stage]++;
        }
        if (s.tested) {
          scored++;
          if (s.ok) right++;
          const b = Math.min(nb - 1, Math.floor((h.day - from) / size));
          bAll[b]++;
          if (s.ok) bOk[b]++;
        }
      });
      fitAnswers += seq.filter((s) => s.tested).length;

      if (!card.suspended && card.due) {
        const off = Math.max(0, dayOf(card.due) - today);
        if (off < 30) forecast[off]++;
      }

      // The stage at the end of each week: from the last answer up to then.
      const added = card.added ?? hist[0]?.day ?? today;
      weekEnds.forEach((end, w) => {
        if (added > end) return;
        let stage = 1;
        if (end >= today) stage = card.stage;
        else for (const h of hist) if (h.day <= end) stage = h.stage;
        weeks[w][Math.min(5, Math.max(1, stage)) - 1]++;
      });
    }
  }

  const grid = Array.from({ length: 105 }, (_, i) => {
    const day = gridStart + i;
    return { day, n: perDay.get(day) ?? 0, future: day > today };
  });

  return {
    scored,
    remembered: scored ? right / scored : null,
    answers,
    seconds,
    timed,
    daysStudied: studied.size,
    rangeDays,
    buckets: bAll.map((n, i) => ({ from: from + i * size, rate: n >= 5 ? bOk[i] / n : null, answers: n })),
    byStage: [2, 3, 4, 5].map((stage) => ({ stage, right: stRight[stage], total: stAll[stage] })),
    forecast,
    grid,
    weeks,
    fitAnswers,
  };
}

/** Shade 0–4 for an activity cell. */
export const heat = (n: number) => (n === 0 ? 0 : n < 10 ? 1 : n < 20 ? 2 : n < 40 ? 3 : 4);
