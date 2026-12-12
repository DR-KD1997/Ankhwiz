import { describe, expect, it } from 'vitest';
import { computeStats, weekday } from './stats';
import type { CardState, Progress } from './core/types';

const card = (hist: CardState['hist'], extra: Partial<CardState> = {}): CardState => ({ stage: 4, okDays: [], demoted: false, lapses: 0, reps: 0, due: 0, hist, ...extra }) as CardState;

describe('statistics', () => {
  it('knows the weekday of a local day number', () => {
    expect(weekday(0)).toBe(3); // 1 January 1970, a Thursday
    expect(weekday(4)).toBe(0); // the Monday after
  });

  it('counts only typed answers that test memory as remembered', () => {
    const today = 20000;
    const p: Progress = {
      a: card([
        { day: today - 10, ok: true, stage: 2 },
        { day: today - 8, ok: true, stage: 3, g: 3, s: 4 },
        { day: today - 8, ok: false, stage: 3 },
        { day: today - 3, ok: false, stage: 3, g: 1, s: 9 },
      ]),
    };
    const s = computeStats([p], today, 'month');
    expect(s.answers).toBe(4);
    expect(s.scored).toBe(2);
    expect(s.remembered).toBe(0.5);
    expect(s.seconds).toBe(13);
    expect(s.timed).toBe(true);
    expect(s.daysStudied).toBe(3);
    expect(s.fitAnswers).toBe(2);
    expect(s.grid).toHaveLength(105);
    expect(s.grid.filter((c) => c.future)).toHaveLength(6 - weekday(today));
  });

  it('forecasts due cards, overdue ones today', () => {
    const now = Date.UTC(2026, 11, 12, 12);
    const today = Math.floor((now - new Date(now).getTimezoneOffset() * 60_000) / 86_400_000);
    const p: Progress = { a: card([], { due: now - 5 * 86_400_000 }), b: card([], { due: now + 2 * 86_400_000 }), c: card([], { due: now + 2 * 86_400_000, suspended: true }) };
    const s = computeStats([p], today, 'month');
    expect(s.forecast[0]).toBe(1);
    expect(s.forecast[2]).toBe(1);
  });
});
