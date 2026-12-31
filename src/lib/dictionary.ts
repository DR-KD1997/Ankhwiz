// Dictionaries for word look-up, in Yomitan's format (a .zip of index.json
// and term_bank_N.json files): JMdict for Japanese, CC-CEDICT for Chinese,
// and the Wiktionary-based dictionaries most other languages have. They are
// imported by the learner and kept on this device, split by each word's first
// letter so a look-up reads only a small part.

import { strFromU8, unzipSync } from 'fflate';
import { createStore, delMany, get, keys, set, setMany } from 'idb-keyval';

const store = createStore('ankhwiz-dictionaries', 'shards');

export interface DictInfo {
  id: string;
  title: string;
  /** Entries imported. */
  count: number;
  /** Languages of the words and the meanings, when the dictionary says (BCP 47 or ISO 639). */
  from?: string;
  to?: string;
  bytes: number;
}

/** One entry: word, reading, meanings, part-of-speech tags. */
export type Entry = [string, string, string[], string];

export interface Found {
  dict: DictInfo;
  word: string;
  reading: string;
  meanings: string[];
  tags: string;
  /** The form looked up, when it differs from the word written ("ate" → "eat"). */
  via?: string;
}

const LIST = 'list';

export async function dictionaries(): Promise<DictInfo[]> {
  return (await get<DictInfo[]>(LIST, store)) ?? [];
}

/** Text from Yomitan's structured meanings (nested spans, lists and links). */
function textOf(g: unknown): string {
  if (typeof g === 'string') return g;
  if (Array.isArray(g)) return g.map(textOf).filter(Boolean).join(' ');
  if (g && typeof g === 'object') {
    const o = g as { type?: string; text?: string; content?: unknown; tag?: string };
    if (o.type === 'image') return '';
    if (o.type === 'text') return o.text ?? '';
    if (o.tag === 'rt' || o.tag === 'rp') return '';
    const inner = textOf(o.content);
    return o.tag === 'li' || o.tag === 'div' ? `${inner}\n` : inner;
  }
  return '';
}

function meaningsOf(glossary: unknown[]): string[] {
  return glossary
    .flatMap((g) => textOf(g).split('\n'))
    .map((s) => s.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 8);
}

const shardOf = (word: string) => [...word.toLowerCase()][0] ?? '';

/** Import a Yomitan dictionary .zip. Reports progress from 0 to 1. */
export async function importDictionary(bytes: Uint8Array, onProgress?: (share: number) => void): Promise<DictInfo> {
  const files = unzipSync(bytes);
  const indexFile = files['index.json'];
  if (!indexFile) throw new Error('This is not a Yomitan dictionary (no index.json).');
  const index = JSON.parse(strFromU8(indexFile)) as { title?: string; revision?: string; sourceLanguage?: string; targetLanguage?: string };
  const banks = Object.keys(files)
    .filter((n) => /^term_bank_\d+\.json$/.test(n))
    .sort((a, b) => +a.match(/\d+/)![0] - +b.match(/\d+/)![0]);
  if (!banks.length && !Object.keys(files).some((n) => /^term_meta_bank_/.test(n))) throw new Error('This dictionary has no word lists (term banks).');
  const id = `d${Date.now().toString(36)}`;
  const shards = new Map<string, Entry[]>();
  let count = 0;
  for (let i = 0; i < banks.length; i++) {
    const rows = JSON.parse(strFromU8(files[banks[i]])) as unknown[][];
    for (const r of rows) {
      const word = String(r[0] ?? '').trim();
      if (!word) continue;
      const meanings = meaningsOf((r[5] as unknown[]) ?? []);
      if (!meanings.length) continue;
      const e: Entry = [word, String(r[1] ?? ''), meanings, String(r[2] ?? '')];
      for (const k of new Set([shardOf(word), e[1] ? shardOf(e[1]) : ''])) {
        if (!k) continue;
        let list = shards.get(k);
        if (!list) shards.set(k, (list = []));
        list.push(e);
      }
      count++;
    }
    onProgress?.((i + 1) / banks.length / 2);
    await new Promise((r) => setTimeout(r, 0));
  }
  // Pitch accents, pronunciation in IPA and frequency come in their own files.
  let extras = 0;
  for (const n of Object.keys(files).filter((n) => /^term_meta_bank_\d+\.json$/.test(n))) {
    for (const r of JSON.parse(strFromU8(files[n])) as [string, string, unknown][]) {
      const word = String(r[0] ?? '').trim();
      const x = saidOf(r[1], r[2]);
      if (!word || !x) continue;
      const k = `~${shardOf(word)}`;
      let list = shards.get(k);
      if (!list) shards.set(k, (list = []));
      list.push([word, x.reading, x.values, x.kind]);
      extras++;
    }
  }
  const entries = [...shards.entries()];
  let written = 0;
  for (let i = 0; i < entries.length; i += 200) {
    const part = entries.slice(i, i + 200);
    await setMany(part.map(([k, v]) => [`${id}:${k}`, v]), store);
    written += part.length;
    onProgress?.(0.5 + written / entries.length / 2);
  }
  const info: DictInfo = { id, title: index.title || 'Dictionary', count: count || extras, from: index.sourceLanguage, to: index.targetLanguage, bytes: bytes.length };
  await set(LIST, [...(await dictionaries()), info], store);
  return info;
}

/** How a word is said, from a dictionary's pitch-accent or IPA entry. */
function saidOf(kind: string, data: unknown): { kind: 'pitch' | 'ipa'; reading: string; values: string[] } | null {
  const d = data as { reading?: string; pitches?: { position?: number | string }[]; transcriptions?: { ipa?: string }[] } | null;
  if (kind === 'pitch' && d?.pitches) {
    const values = d.pitches.map((p) => (typeof p.position === 'number' ? String(p.position) : '')).filter(Boolean);
    return values.length ? { kind, reading: d.reading ?? '', values: [...new Set(values)] } : null;
  }
  if (kind === 'ipa' && d?.transcriptions) {
    const values = d.transcriptions.map((x) => x.ipa ?? '').filter(Boolean);
    return values.length ? { kind, reading: d.reading ?? '', values: [...new Set(values)].slice(0, 3) } : null;
  }
  return null;
}

/** Pitch accents and IPA for a word, from the dictionaries that carry them. */
export async function howSaid(word: string, reading = '', only?: string[]): Promise<{ pitch: { reading: string; accent: number }[]; ipa: string[] }> {
  const out = { pitch: [] as { reading: string; accent: number }[], ipa: [] as string[] };
  for (const d of (await dictionaries()).filter((x) => !only || only.includes(x.id))) {
    for (const e of await shard(d.id, `~${shardOf(word)}`)) {
      if (e[0] !== word && e[0] !== word.toLowerCase()) continue;
      if (e[3] === 'ipa') out.ipa.push(...e[2].filter((x) => !out.ipa.includes(x)));
      else if (!reading || !e[1] || e[1] === reading) for (const p of e[2]) if (!out.pitch.some((x) => x.accent === +p)) out.pitch.push({ reading: e[1] || reading || word, accent: +p });
    }
  }
  return out;
}

export async function removeDictionary(id: string): Promise<void> {
  const all = (await keys(store)).filter((k) => String(k).startsWith(`${id}:`));
  await delMany(all, store);
  await set(
    LIST,
    (await dictionaries()).filter((d) => d.id !== id),
    store,
  );
  cache.clear();
}

const cache = new Map<string, Entry[]>();
async function shard(id: string, key: string): Promise<Entry[]> {
  const k = `${id}:${key}`;
  let s = cache.get(k);
  if (!s) {
    s = (await get<Entry[]>(k, store)) ?? [];
    if (cache.size > 40) cache.delete(cache.keys().next().value!);
    cache.set(k, s);
  }
  return s;
}

// ---------- forms of a word ----------

/** Japanese endings back to the dictionary form: a short list of the common ones. */
const JA: [string, string[]][] = [
  ['ませんでした', ['る', 'う', 'く', 'ぐ', 'す', 'つ', 'ぬ', 'ぶ', 'む']],
  ['ました', ['る']],
  ['ません', ['る']],
  ['ます', ['る']],
  ['なかった', ['る']],
  ['ない', ['る']],
  ['たい', ['る']],
  ['られる', ['る']],
  ['させる', ['る']],
  ['ている', ['る']],
  ['ていた', ['る']],
  ['てる', ['る']],
  ['た', ['る']],
  ['て', ['る']],
  ['かった', ['い']],
  ['くない', ['い']],
  ['くて', ['い']],
  ['く', ['い']],
  ['さ', ['い']],
];
/** Godan stems: the i-row and a-row kana back to the u-row. */
const GODAN: Record<string, string> = { い: 'う', き: 'く', ぎ: 'ぐ', し: 'す', ち: 'つ', に: 'ぬ', び: 'ぶ', み: 'む', り: 'る', わ: 'う', か: 'く', が: 'ぐ', さ: 'す', た: 'つ', な: 'ぬ', ば: 'ぶ', ま: 'む', ら: 'る' };
const TE: [string, string[]][] = [
  ['った', ['う', 'つ', 'る']],
  ['って', ['う', 'つ', 'る']],
  ['んだ', ['ぬ', 'ぶ', 'む']],
  ['んで', ['ぬ', 'ぶ', 'む']],
  ['いた', ['く']],
  ['いて', ['く']],
  ['いだ', ['ぐ']],
  ['いで', ['ぐ']],
  ['した', ['す']],
  ['して', ['す', 'する']],
];

function japaneseForms(w: string): string[] {
  const out = new Set<string>();
  for (const [end, bases] of [...JA, ...TE]) {
    if (w.length > end.length && w.endsWith(end)) {
      const stem = w.slice(0, -end.length);
      for (const b of bases) out.add(stem + b);
      // Godan polite and negative forms: 書きます → 書く, 書かない → 書く.
      const last = stem.slice(-1);
      if (GODAN[last] && ['ます', 'ました', 'ません', 'ませんでした', 'ない', 'なかった', 'たい'].includes(end)) out.add(stem.slice(0, -1) + GODAN[last]);
    }
  }
  if (w.endsWith('します') || w.endsWith('した') || w.endsWith('して')) out.add(w.replace(/(します|した|して)$/, 'する'));
  return [...out];
}

/** Common English endings, for dictionaries without inflected forms. */
function englishForms(w: string): string[] {
  const out: string[] = [];
  if (w.endsWith('ies')) out.push(w.slice(0, -3) + 'y');
  if (w.endsWith('es')) out.push(w.slice(0, -2));
  if (w.endsWith('s')) out.push(w.slice(0, -1));
  if (w.endsWith('ed')) out.push(w.slice(0, -2), w.slice(0, -1));
  if (w.endsWith('ing')) out.push(w.slice(0, -3), w.slice(0, -3) + 'e');
  return out;
}

/** Forms to try for a word: as written, in lower case, and back to its dictionary form. */
export function formsOf(word: string, lang = ''): string[] {
  const w = word.trim();
  const l = lang.slice(0, 2).toLowerCase();
  const forms = [w, w.toLowerCase()];
  if (l === 'ja' || /[぀-ヿ]/.test(w)) forms.push(...japaneseForms(w));
  if (l === 'en') forms.push(...englishForms(w.toLowerCase()));
  return [...new Set(forms.filter(Boolean))];
}

/** Every dictionary entry for a word (any of its forms), best matches first. */
export async function lookUpWord(word: string, lang = '', only?: string[]): Promise<Found[]> {
  const list = (await dictionaries()).filter((d) => !only || only.includes(d.id));
  const out: Found[] = [];
  const forms = formsOf(word, lang);
  for (const d of list) {
    // A dictionary in another language than the deck is skipped when both say which.
    if (lang && d.from && d.from.slice(0, 2).toLowerCase() !== lang.slice(0, 2).toLowerCase()) continue;
    const seen = new Set<string>();
    for (const f of forms) {
      for (const e of await shard(d.id, shardOf(f))) {
        if (e[0] !== f && e[1] !== f && e[0].toLowerCase() !== f) continue;
        const key = e[0] + '\u0000' + e[1] + '\u0000' + e[2][0];
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ dict: d, word: e[0], reading: e[1], meanings: e[2], tags: e[3], via: f !== word.trim() && f !== word.trim().toLowerCase() ? f : undefined });
      }
    }
  }
  return out.slice(0, 12);
}

/** Whether any dictionary has this exact text (for joining words into a phrase). */
export async function hasEntry(text: string, lang = '', only?: string[]): Promise<boolean> {
  return (await lookUpWord(text, lang, only)).some((f) => f.word.toLowerCase() === text.toLowerCase() || f.reading === text);
}


