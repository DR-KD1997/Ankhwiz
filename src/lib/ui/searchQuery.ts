// The card list's search words. Plain words must all appear somewhere in the
// note; "quoted words" must appear together; a leading - leaves matches out.
// A few words with a colon narrow by what the note is:
//
//   label:verbs   (tag:verbs)    notes with that label
//   stage:3   stage:4-5          cards at those stages (stage:0 or is:new: not met)
//   is:due  is:new  is:stopped  is:tricky  is:ai  is:dup
//   unit:food  lesson:2          by the unit's or lesson's name
//   q:casa  a:house  x:example   only in the question, answer or extra
//
// Anki's names work too: tag:, deck: (unit), front:, back:.

import type { Note } from '../core/types';

export interface NoteFacts {
  /** All the note's searchable text, lower-cased. */
  text: (n: Note) => string;
  stage: (n: Note) => number;
  due: (n: Note) => boolean;
  stopped: (n: Note) => boolean;
  lapses: (n: Note) => number;
  unit: (n: Note) => string;
  lesson: (n: Note) => string;
  dup: (n: Note) => boolean;
}

type Test = (n: Note, f: NoteFacts) => boolean;

/** Words of a query, keeping "quoted words" together and their leading - . */
export function tokens(q: string): string[] {
  const out: string[] = [];
  const re = /(-?)(?:(\w+):)?(?:"([^"]*)"|(\S+))/g;
  for (const m of q.matchAll(re)) {
    const neg = m[1];
    const key = m[2] ? `${m[2]}:` : '';
    const value = m[3] !== undefined ? `"${m[3]}"` : m[4];
    out.push(neg + key + value);
  }
  return out;
}

const lower = (s: string | undefined) => (s ?? '').toLowerCase();
const has = (hay: string, needle: string) => hay.includes(needle);

function range(v: string): [number, number] | null {
  const m = /^(\d)(?:-(\d))?$/.exec(v);
  if (!m) return null;
  const a = +m[1];
  return [a, m[2] ? +m[2] : a];
}

function test(token: string): Test | null {
  const neg = token.startsWith('-') && token.length > 1;
  const body = neg ? token.slice(1) : token;
  const m = /^(\w+):(.*)$/.exec(body);
  let t: Test | null;
  const unq = (s: string) => lower(s.replace(/^"(.*)"$/, '$1'));
  if (!m) {
    const v = unq(body);
    t = v ? (n, f) => has(f.text(n), v) : null;
  } else {
    const key = m[1].toLowerCase();
    const v = unq(m[2]);
    switch (key) {
      case 'label':
      case 'tag':
        t = (n) => (n.labels ?? []).some((l) => (v.endsWith('*') ? lower(l).startsWith(v.slice(0, -1)) : lower(l) === v));
        break;
      case 'stage': {
        const r = range(v);
        t = r ? (n, f) => f.stage(n) >= r[0] && f.stage(n) <= r[1] : null;
        break;
      }
      case 'is':
        t =
          v === 'due' ? (n, f) => f.due(n)
          : v === 'new' ? (n, f) => f.stage(n) === 0
          : v === 'stopped' || v === 'suspended' ? (n, f) => f.stopped(n)
          : v === 'tricky' || v === 'leech' ? (n, f) => f.lapses(n) >= 2
          : v === 'ai' ? (n) => !!n.ai
          : v === 'dup' ? (n, f) => f.dup(n)
          : null;
        break;
      case 'unit':
      case 'deck':
        t = (n, f) => has(lower(f.unit(n)), v);
        break;
      case 'lesson':
        t = (n, f) => has(lower(f.lesson(n)), v);
        break;
      case 'q':
      case 'front':
      case 'question':
        t = (n) => has(lower([n.front, ...(n.frontMore ?? [])].join(' ')), v);
        break;
      case 'a':
      case 'back':
      case 'answer':
        t = (n) => has(lower([n.back, ...(n.alts ?? [])].join(' ')), v);
        break;
      case 'x':
      case 'extra':
        t = (n) => has(lower([n.extra, ...(n.extraMore ?? [])].join(' ')), v);
        break;
      default:
        // Not a known word: search for it as written.
        t = (n, f) => has(f.text(n), lower(body));
    }
  }
  if (!t) return null;
  const inner = t;
  return neg ? (n, f) => !inner(n, f) : inner;
}

/** A test for a whole query; null when the query has no words. */
export function compile(q: string): ((n: Note, f: NoteFacts) => boolean) | null {
  const tests = tokens(q.trim())
    .map(test)
    .filter((x): x is Test => !!x);
  if (!tests.length) return null;
  return (n, f) => tests.every((t) => t(n, f));
}

/** Notes whose question is the same as another note's (ignoring case, spaces and punctuation). */
export function duplicateIds(notes: Note[]): Set<string> {
  const key = (s: string) => s.toLowerCase().replace(/[\s\p{P}]+/gu, ' ').trim();
  const seen = new Map<string, string[]>();
  for (const n of notes) {
    if (n.occlusion) continue;
    const k = key(n.front);
    if (!k) continue;
    seen.set(k, [...(seen.get(k) ?? []), n.id]);
  }
  return new Set([...seen.values()].filter((ids) => ids.length > 1).flat());
}
