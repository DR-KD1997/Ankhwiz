// How an exercise is put to the learner: the wording shown, and which form it
// takes with help (stages 1 and 2) and without.

import type { Deck } from '../core/types';
import { shuffled } from './shuffle';
import type { Task, TaskOf } from './types';
import { fill } from './value';

/** The question as shown: this time's numbers filled in, code and music left to their own panel. */
export function askText(task: Task, prompt: string, answer: string, vars: Record<string, number>): string {
  switch (task.kind) {
    case 'value':
      return fill(prompt, vars);
    case 'code': {
      const lead = task.code.split('\n').find((l) => l.trim()) ?? '';
      const at = lead ? prompt.indexOf(lead.trim()) : -1;
      return at >= 0 ? prompt.slice(0, at).replace(/```\w*\s*$/, '').trim() : prompt;
    }
    case 'notes':
      return prompt.trim() === task.abc.trim() ? '' : prompt;
    // The words to hear would be given away by either side.
    case 'pair':
      return '';
    case 'strokes':
      return [...task.text].some((c) => prompt.includes(c)) ? answer : prompt;
    case 'quote':
      return prompt.trim() === task.text.trim() ? '' : prompt;
    default:
      return prompt;
  }
}

/** Two cases compared: sorted by tapping at first, then recalled as points. */
export function played(task: Task, help: boolean): Exclude<Task, TaskOf<'compare'>> {
  if (task.kind !== 'compare') return task;
  if (help)
    return {
      kind: 'sort',
      groups: [
        { name: task.a, items: task.aspects.map((x) => (x.aspect ? `${x.aspect}: ${x.a}` : x.a)) },
        { name: task.b, items: task.aspects.map((x) => (x.aspect ? `${x.aspect}: ${x.b}` : x.b)) },
      ],
    };
  return { kind: 'points', points: task.aspects.map((x) => `${x.aspect ? `${x.aspect}: ` : ''}${task.a}: ${x.a}; ${task.b}: ${x.b}`) };
}

/** Events to place a year among: the card's own, or other dated cards of the deck. */
export function eventsFor(task: TaskOf<'timeline'>, deck: Deck, noteId: string): { name: string; year: number }[] {
  if (task.events?.length) return task.events;
  const others = Object.values(deck.notes)
    .filter((n) => n.id !== noteId && n.task?.kind === 'timeline' && (n.task as TaskOf<'timeline'>).year !== task.year)
    .map((n) => ({ name: n.front.length > 48 ? n.front.slice(0, 46) + '…' : n.front, year: (n.task as TaskOf<'timeline'>).year }))
    .sort((a, b) => Math.abs(a.year - task.year) - Math.abs(b.year - task.year));
  const near = others.slice(0, 8);
  return shuffled(near).slice(0, 4).sort((a, b) => a.year - b.year);
}

/** The two ends of the timeline, wide enough not to give the year away. */
export function span(events: { year: number }[], year: number, random = Math.random): [number, number] {
  const ys = [...events.map((e) => e.year), year];
  const [lo, hi] = [Math.min(...ys), Math.max(...ys)];
  const pad = Math.max(20, Math.round((hi - lo) * 0.3), events.length ? 0 : 80);
  const step = pad > 60 ? 50 : 10;
  return [Math.floor((lo - pad * (0.6 + random() * 0.8)) / step) * step, Math.ceil((hi + pad * (0.6 + random() * 0.8)) / step) * step];
}
