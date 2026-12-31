// Asking Thoth to turn plain cards into exercises: the steps, dates,
// distractors, tables and key points. Everything comes back as a suggestion
// to look over; nothing is put on a card by itself.

import { askThoth } from '../ai.svelte';
import type { Note } from '../core/types';
import { readTask } from './text';
import type { Task, TaskKind } from './types';

const SHAPES: Record<TaskKind, string> = {
  value: '{"kind":"value","value":"formula or number, e.g. 0.5*a*t^2","unit":"m","vars":{"a":{"from":2,"to":6,"step":1},"t":{"from":2,"to":9}},"steps":["one line of working each, using {a} and {= 0.5*a*t^2} for numbers"],"front":"the question with {a} and {t} in place of its numbers"} (leave out vars and front when the numbers must stay as they are)',
  order: '{"kind":"order","items":["the steps, in the right order, 3 to 8"]}',
  sort: '{"kind":"sort","groups":[{"name":"group","items":["2 to 5 short items"]}]} with 2 to 4 groups',
  match: '{"kind":"match","pairs":[["cause","its effect"]]} with 3 to 6 pairs',
  equation: '{"kind":"equation","equation":"2H2 + O2 -> 2H2O"} balanced, in smallest whole numbers',
  spot: '',
  timeline: '{"kind":"timeline","year":1914,"near":5,"events":[{"name":"short, well-known event nearby in time","year":1905}]} with 3 to 5 events; negative years are BC',
  map: '{"kind":"map","country":"English short name of the country"} or, for a city, river mouth or site, {"kind":"map","lat":-33.9,"lon":18.4}',
  table: '{"kind":"table","cols":["present"],"rows":[{"name":"yo","cells":["hablo"]}]}: the full conjugation or declension the card is about',
  pair: '{"kind":"pair","words":["ship","sheep"]}: the card\'s word and a real word that differs from it in one sound learners mix up',
  strokes: '',
  code: '{"kind":"code","lang":"python","code":"short runnable program","ask":"output","output":"exactly what it prints"} or, for a missing line, "ask":"line","line":index of that line counted from 0',
  notes: '{"kind":"notes","abc":"ABC notation of one note (ask note) or two notes (ask interval)","ask":"note"}',
  points: '{"kind":"points","points":["2 to 6 key points a full answer must make, each a short phrase"]}',
  quote: '{"kind":"quote","text":"the exact text to learn by heart"}: only when the card holds the exact text; never write a quote from memory',
  compare: '{"kind":"compare","a":"first case or idea","b":"the one it is confused with","aspects":[{"aspect":"what is compared","a":"for the first","b":"for the second"}]} with 3 to 5 aspects',
};

/** Kinds Thoth can write from a card's text. */
export const WRITABLE = (Object.keys(SHAPES) as TaskKind[]).filter((k) => SHAPES[k]);

export interface Drafted {
  noteId: string;
  task: Task;
  /** A new question, when numbers in it became letters. */
  front?: string;
}

export async function draftTasks(deckName: string, notes: Note[], kinds: TaskKind[], level = ''): Promise<Drafted[]> {
  const cards = notes.map((n, i) => ({ n: i + 1, question: n.front, answer: n.back, ...(n.extra ? { note: n.extra } : {}) }));
  const reply = await askThoth<{ tasks?: { n?: number; task?: Record<string, unknown> | null }[] }>(
    [
      {
        role: 'system',
        content:
          'You turn plain flashcards into exercises for a study app. For each card choose the one listed shape that tests it best, or null when none fits. ' +
          'Use only facts on the card, or facts you are certain of. Keep the language of the card. The exercise must have the same right answer as the card.\n' +
          `Shapes:\n${kinds.filter((k) => SHAPES[k]).map((k) => '- ' + SHAPES[k]).join('\n')}\n` +
          'Reply with JSON: {"tasks":[{"n":1,"task":{…} or null}]}',
      },
      { role: 'user', content: JSON.stringify({ deck: deckName, ...(level ? { level } : {}), cards }) },
    ],
    { json: true, strong: true, own: false, temperature: 0.2 },
  );
  const out: Drafted[] = [];
  for (const x of reply.tasks ?? []) {
    const note = notes[(x.n ?? 0) - 1];
    const task = readTask(x.task);
    if (!note || !task || !kinds.includes(task.kind)) continue;
    const front = typeof x.task?.front === 'string' && task.kind === 'value' && task.vars && Object.keys(task.vars).every((v) => (x.task!.front as string).includes(`{${v}}`)) ? (x.task.front as string) : undefined;
    // Numbers that change make no sense when the question does not show them.
    if (task.kind === 'value' && task.vars && !front && !Object.keys(task.vars).every((v) => note.front.includes(`{${v}}`))) continue;
    out.push({ noteId: note.id, task, front });
  }
  return out;
}

/** Which key points an answer makes. */
export async function markWithThoth(question: string, points: string[], given: string): Promise<{ hit: boolean[]; why: string }> {
  const r = await askThoth<{ points?: { n?: number; made?: boolean }[]; feedback?: string }>(
    [
      {
        role: 'system',
        content:
          'You mark a student\'s written answer against a list of key points. A point is made when its meaning is there, in any words; do not ask for exact wording, and do not give a point for something vague. ' +
          'Reply with JSON: {"points":[{"n":1,"made":true}],"feedback":"one or two sentences on what is missing or wrong"}',
      },
      { role: 'user', content: JSON.stringify({ question, points: points.map((p, i) => ({ n: i + 1, point: p })), answer: given }) },
    ],
    { json: true, temperature: 0 },
  );
  return { hit: points.map((_, i) => !!r.points?.find((p) => p.n === i + 1)?.made), why: r.feedback ?? '' };
}
