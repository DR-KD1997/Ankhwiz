// Texts of your own to read: an article, a story, subtitles. Kept on the
// device; words are coloured by how well your cards know them.

import { createStore, del, get, set } from 'idb-keyval';
import type { Deck, Progress } from '../core/types';
import { fold, words } from '../practice';
import { knower } from './freq';

export interface ReaderText {
  id: string;
  deckId: string;
  title: string;
  body: string;
  added: number;
  /** Paragraph reached. */
  at: number;
}
const store = createStore('ankhwiz-reader', 'texts');
export async function texts(): Promise<ReaderText[]> {
  try {
    return (await get<ReaderText[]>('list', store)) ?? [];
  } catch {
    return [];
  }
}
export async function keepText(x: ReaderText): Promise<void> {
  const list = await texts();
  await set('list', [x, ...list.filter((y) => y.id !== x.id)].slice(0, 200), store);
}
export async function dropText(id: string): Promise<void> {
  const list = (await texts()).filter((x) => x.id !== id);
  if (list.length) await set('list', list, store);
  else await del('list', store);
}

/** The spoken lines of a subtitle file (.srt or .vtt), joined into sentences; other text as it is. */
export function fromFile(name: string, raw: string): string {
  const text = raw.replace(/^\ufeff/, '').replace(/\r/g, '');
  if (!/\.(srt|vtt)$/i.test(name) && !/^\s*(WEBVTT|\d+\n\d\d:\d\d)/.test(text)) return text.trim();
  const said = text
    .split(/\n{2,}/)
    .map((b) => b.split('\n').filter((l) => l.trim() && !/^\d+$/.test(l.trim()) && !/-->/.test(l) && !/^(WEBVTT|NOTE|STYLE)/.test(l)).join(' '))
    .map((l) => l.replace(/<[^>]+>|\{\\[^}]*\}/g, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const out: string[] = [];
  for (const l of said) {
    const last = out[out.length - 1];
    if (last && !/[.!?…。！？"”»]$/.test(last) && last.length < 300) out[out.length - 1] = `${last} ${l}`;
    else out.push(l);
  }
  return out.join('\n');
}

export type Know = 'known' | 'learning' | 'new';
/** How well each word is known: in a card at stage 3 or more, in a card met, or not at all. */
export function knowledge(deck: Deck, progress: Progress): (word: string) => Know {
  const known = new Set<string>();
  const learning = new Set<string>();
  for (const n of Object.values(deck.notes)) {
    const c = progress[n.id];
    if (!c) continue;
    const into = c.stage >= 3 ? known : learning;
    for (const side of [n.front, n.back]) for (const w of words(side.replace(/\[[^\]]*\]/g, ''))) into.add(fold(w));
  }
  const [k, l] = [knower(known), knower(learning)];
  return (w) => (/^\d+$/.test(w) || k(w) ? 'known' : l(w) ? 'learning' : 'new');
}

/** Rough level of a text from how common its words are: A1 to C2. */
export function levelOf(list: string[], commonest: string[]): string {
  if (!commonest.length || list.length < 20) return '';
  const rank = new Map(commonest.map((w, i) => [fold(w), i + 1]));
  const ranks = [...new Set(list.map(fold))].map((w) => rank.get(w) ?? 6000).sort((a, b) => a - b);
  const p = ranks[Math.floor(ranks.length * 0.75)];
  return p < 500 ? 'A1' : p < 1000 ? 'A2' : p < 2000 ? 'B1' : p < 3500 ? 'B2' : ranks[Math.floor(ranks.length * 0.6)] < 3500 ? 'C1' : 'C2';
}
export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
