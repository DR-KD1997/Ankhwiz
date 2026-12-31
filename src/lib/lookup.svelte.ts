// Word look-up: tap a word in a card or story to see what it means, from
// your own deck first, then your dictionaries, then Thoth (only when asked,
// as it uses your AI connection). A lesson says which words are part of what
// is being asked: looking those up counts as help, as peeking at a reading does.

import { getContext, setContext } from 'svelte';
import type { Deck, Note } from './core/types';
import { dictionaries, hasEntry } from './dictionary';
import { data } from './store.svelte';

export interface LookupContext {
  deckId: string;
  /** The language of the text being read (the deck's question or answer language). */
  lang: () => string;
  /** Whether looking this text up would give away what the card asks. */
  asked: (text: string) => boolean;
  /** Called once when something asked is looked up. */
  helped: () => void;
}
const KEY = Symbol('lookup');
export const setLookup = (c: LookupContext) => setContext(KEY, c);
export const lookupContext = () => getContext<LookupContext | undefined>(KEY);

export function lookupSettings() {
  return data.settings.lookup ?? { on: true, thoth: 'tap' as const, asked: 'help' as const };
}

/** The dictionaries that are switched on. */
export async function dictsOn(): Promise<string[]> {
  const off = new Set((lookupSettings().dicts ?? []).filter((d) => !d.on).map((d) => d.id));
  return (await dictionaries()).filter((d) => !off.has(d.id)).map((d) => d.id);
}

/**
 * The longest phrase of up to four words around word `i` that a dictionary
 * knows, so tapping either word of "look up", or any part of 日本語, opens it.
 */
export async function phraseAt(tokens: Token[], i: number, lang: string): Promise<string> {
  const at = tokens.map((x, k) => (x.word ? k : -1)).filter((k) => k >= 0);
  const me = at.indexOf(i);
  const only = await dictsOn().catch(() => [] as string[]);
  if (!only.length || me < 0) return tokens[i].text;
  for (let size = 4; size >= 2; size--)
    for (let a = Math.max(0, me - size + 1); a <= me && a + size <= at.length; a++) {
      const part = tokens.slice(at[a], at[a + size - 1] + 1);
      // A phrase does not cross the end of a clause.
      if (part.some((x) => !x.word && /[.,;:!?。、！？]/.test(x.text))) continue;
      const p = part.map((x) => x.text).join('');
      if (await hasEntry(p, lang, only).catch(() => false)) return p;
    }
  return tokens[i].text;
}

/** Lower case, without readings, punctuation or extra spaces: for matching words. */
export const plainWord = (s: string) =>
  s
    .toLowerCase()
    .replace(/\[[^\]]*\]/g, '')
    .replace(/[\p{P}\p{S}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** Cards in the deck whose question, answer or accepted answers are this word (or one of its forms). */
export function deckMatches(deck: Deck, forms: string[]): Note[] {
  const want = new Set(forms.map(plainWord).filter(Boolean));
  const strip = (s: string) => plainWord(s.replace(/^(the|a|an|to|der|die|das|el|la|los|las|le|les|il|lo|un|una|une)\s+/i, ''));
  const out: Note[] = [];
  for (const n of Object.values(deck.notes)) {
    const sides = [n.front, n.back, ...(n.alts ?? [])].flatMap((s) => [plainWord(s), strip(s)]);
    if (sides.some((s) => want.has(s))) out.push(n);
    if (out.length >= 4) break;
  }
  return out;
}

export interface Token {
  text: string;
  /** A word that can be looked up (not a space or punctuation). */
  word: boolean;
  /** Its reading, when the text had one in Anki's 日本[にほん] form. */
  reading?: string;
}

/** The text split into words and the spaces and marks between them. */
export function tokenize(pieces: { base: string; reading?: string }[], lang: string): Token[] {
  const out: Token[] = [];
  let seg: Intl.Segmenter | null = null;
  try {
    seg = new Intl.Segmenter(lang || undefined, { granularity: 'word' });
  } catch {
    seg = null;
  }
  for (const p of pieces) {
    if (p.reading) {
      out.push({ text: p.base, word: true, reading: p.reading });
      continue;
    }
    if (seg) for (const s of seg.segment(p.base)) out.push({ text: s.segment, word: !!s.isWordLike });
    else for (const m of p.base.matchAll(/([\p{L}\p{N}'’-]+)|([^\p{L}\p{N}'’-]+)/gu)) out.push({ text: m[0], word: !!m[1] });
  }
  return out;
}

export interface OpenLookup {
  text: string;
  sentence: string;
  lang: string;
  deckId: string;
  asked: boolean;
  onHelped?: () => void;
}
/** The word whose look-up sheet is open, if any (the sheet is drawn by App). */
export const lookupState = $state<{ open: OpenLookup | null }>({ open: null });
export const openLookup = (o: OpenLookup) => (lookupState.open = o);
export const closeLookup = () => (lookupState.open = null);

/** Articles and the like, which give nothing away. */
const SMALL = new Set('a an the to of la el le les los las il lo gli un una une uno der die das den dem ein eine de du des o os as um uma'.split(' '));

/** Whether a word is (part of) the card's question or answer, so looking it up would give the card away. */
export function partOfCard(word: string, sides: string[]): boolean {
  const w = plainWord(word);
  if (!w || SMALL.has(w)) return false;
  return sides.some((s) => {
    const p = plainWord(s);
    if (!p) return false;
    if (p === w) return true;
    // A word inside a short answer ("the house" for "house") or a short answer inside the tapped phrase.
    const words = p.split(' ');
    return (words.length <= 4 && words.includes(w)) || (w.includes(p) && p.length >= 2);
  });
}

/** The sentence of a passage that holds the character at `at`. */
export function sentenceAt(text: string, at: number): string {
  const ends = /[.!?。！？\n]/g;
  let start = 0;
  let m: RegExpExecArray | null;
  while ((m = ends.exec(text))) {
    if (m.index >= at) return text.slice(start, m.index + 1).trim();
    start = m.index + 1;
  }
  return text.slice(start).trim();
}
