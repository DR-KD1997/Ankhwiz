// The dictionary connection: answering AnkiConnect requests from tools such
// as Yomitan, so they can add cards to Ankhwiz while you read. The desktop
// and Android shells run the small server (src-tauri/src/ankiconnect.rs,
// android/…/AnkiConnectServer.java) and hand each request to `answer` here.
//
// Ankhwiz shows itself as AnkiConnect version 6 with two note types:
// "Ankhwiz" (Question, Reading, Answer, Sentence, Sentence meaning, Notes,
// Audio, Picture) and "Basic" (Front, Back). Cards land in the chosen deck's
// "New from reading" unit.

import { addMined, deckNamed, hasQuestion, type Mined } from './mining';
import { keepRunning, platform } from './platform';
import { t } from './i18n';
import { data, ensureAll, openDeck, openPanel, save } from './store.svelte';
import type { Note } from './core/types';

export const VERSION = 6;
export const DEFAULT_PORT = 8765;

const MODELS: Record<string, string[]> = {
  Ankhwiz: ['Question', 'Reading', 'Answer', 'Sentence', 'Sentence meaning', 'Notes', 'Audio', 'Picture'],
  Basic: ['Front', 'Back'],
};

/** A request from a web page that has not been allowed yet, waiting for the learner. */
export const asking = $state<{ origin: string; resolve: ((ok: boolean) => void) | null }>({ origin: '', resolve: null });
export const status = $state({ listening: '', error: '', added: 0 });

/** A stable number for an id, as AnkiConnect's ids are numbers. */
export function numberOf(id: string): number {
  let h = 5381;
  for (let i = 0; i < id.length; i++) h = (h * 33 + id.charCodeAt(i)) % 9007199254740881;
  return h;
}

function settings() {
  data.settings.ankiConnect ??= { on: false, port: DEFAULT_PORT, allowed: [] };
  return data.settings.ankiConnect;
}

const extension = (origin: string) => !origin || origin === 'null' || /^(chrome|moz|safari-web)-extension:\/\//.test(origin);

function htmlText(html: string): string {
  if (!/[<&]/.test(html)) return html.trim();
  const doc = new DOMParser().parseFromString(html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(li|div|p|tr)>/gi, '</$1>\n'), 'text/html');
  return (doc.body.textContent ?? '').replace(/\n{2,}/g, '\n').trim();
}

// ---------- media handed over before the note that uses it ----------
const pending = new Map<string, Blob>();

function blobOf(file: { data?: string; filename?: string }): Blob | null {
  if (!file.data) return null;
  try {
    const bin = atob(file.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new Blob([bytes]);
  } catch {
    return null;
  }
}

interface MediaRef {
  data?: string;
  url?: string;
  filename?: string;
  fields?: string[];
}

interface ConnectNote {
  deckName?: string;
  modelName?: string;
  fields?: Record<string, string>;
  tags?: string[];
  audio?: MediaRef | MediaRef[];
  picture?: MediaRef | MediaRef[];
  options?: { allowDuplicate?: boolean };
}

const many = <T>(x: T | T[] | undefined): T[] => (x === undefined ? [] : Array.isArray(x) ? x : [x]);

/** The fields of a note from a tool, as an Ankhwiz card. */
function toMined(n: ConnectNote): Mined & { deck: string } {
  const fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(n.fields ?? {})) fields[k.toLowerCase()] = String(v ?? '');
  const pick = (...names: string[]) => names.map((x) => fields[x]).find((x) => x?.trim()) ?? '';
  const raw = Object.values(n.fields ?? {}).join(' ');
  const sounds: Mined['sounds'] = [];
  const pictures: Mined['pictures'] = [];
  // Files named in the fields ([sound:x], <img src="x">) that were stored first.
  for (const m of raw.matchAll(/\[sound:([^\]]+)\]/g)) {
    const b = pending.get(m[1]);
    if (b) sounds.push({ name: m[1], blob: b });
  }
  for (const m of raw.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)) {
    const b = pending.get(m[1]);
    if (b) pictures.push({ name: m[1], blob: b });
  }
  for (const a of many(n.audio)) {
    const b = blobOf(a);
    if (b) sounds.push({ name: a.filename || 'sound.mp3', blob: b });
  }
  for (const p of many(n.picture)) {
    const b = blobOf(p);
    if (b) pictures.push({ name: p.filename || 'picture.png', blob: b });
  }
  const clean = (s: string) => htmlText(s.replace(/\[sound:[^\]]+\]/g, ''));
  return {
    deck: n.deckName || data.settings.ankiConnect?.deck || '',
    front: clean(pick('question', 'front', 'expression', 'word', 'term', 'vocab', 'kanji')),
    reading: clean(pick('reading', 'furigana', 'kana')),
    back: clean(pick('answer', 'back', 'meaning', 'glossary', 'definition', 'translation', 'english')),
    sentence: clean(pick('sentence', 'example', 'context')),
    sentenceMeaning: clean(pick('sentence meaning', 'sentence translation', 'sentence-english')),
    notes: clean(pick('notes', 'note', 'extra')),
    labels: (n.tags ?? []).map((t) => t.replace(/\s+/g, '_')).filter(Boolean),
    sounds,
    pictures,
  };
}

function deckIdByName(name: string): string | null {
  const d = Object.values(data.decks).find((x) => x.name.toLowerCase() === name.trim().toLowerCase());
  return d?.id ?? null;
}

function canAdd(n: ConnectNote): { canAdd: boolean; error?: string } {
  const m = toMined(n);
  if (!m.front || !m.back) return { canAdd: false, error: 'cannot create note because it is empty' };
  const deck = deckIdByName(m.deck);
  if (deck && !n.options?.allowDuplicate && hasQuestion(deck, m.front)) return { canAdd: false, error: 'cannot create note because it is a duplicate' };
  return { canAdd: true };
}

async function add(n: ConnectNote): Promise<number> {
  const check = canAdd(n);
  if (!check.canAdd) throw new Error(check.error);
  const m = toMined(n);
  const deckId = deckNamed(m.deck);
  const id = await addMined(deckId, m);
  if (!id) throw new Error('cannot create note');
  status.added++;
  save({ deck: deckId });
  return numberOf(id);
}

// ---------- finding notes ----------
function allNotes(): { deckId: string; deckName: string; note: Note }[] {
  return Object.values(data.decks).flatMap((d) => Object.values(d.notes).map((note) => ({ deckId: d.id, deckName: d.name, note })));
}

function find(query: string): number[] {
  const terms = [...query.matchAll(/(?:"([^"]+)"|(\S+))/g)].map((m) => m[1] ?? m[2]);
  const plain = (s: string) => s.toLowerCase().replace(/\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
  const like = (value: string, pattern: string) => {
    const p = plain(pattern);
    if (p.includes('*') || p.includes('_')) return new RegExp('^' + p.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/_/g, '.') + '$').test(plain(value));
    return plain(value) === p;
  };
  return allNotes()
    .filter(({ deckName, note }) =>
      terms.every((term) => {
        const m = /^([^:]+):(.*)$/.exec(term);
        if (!m) return plain([note.front, note.back, note.extra ?? ''].join(' ')).includes(plain(term));
        const key = m[1].toLowerCase();
        const v = m[2];
        if (key === 'deck') return v === '*' || plain(deckName) === plain(v) || plain(deckName).startsWith(plain(v) + '::');
        if (key === 'note' || key === 'is' || key === 'card') return true;
        if (key === 'tag') return (note.labels ?? []).some((l) => like(l, v));
        if (['question', 'front', 'expression', 'word', 'term', 'vocab', 'kanji'].includes(key)) return like(note.front, v);
        if (['answer', 'back', 'meaning', 'glossary', 'definition'].includes(key)) return like(note.back, v);
        if (['reading', 'furigana'].includes(key)) return true;
        return plain([note.front, note.back].join(' ')).includes(plain(v));
      }),
    )
    .map(({ note }) => numberOf(note.id));
}

function info(ids: number[]) {
  const byNumber = new Map(allNotes().map((x) => [numberOf(x.note.id), x]));
  return ids.map((id) => {
    const x = byNumber.get(id);
    if (!x) return {};
    const n = x.note;
    const vals: Record<string, string> = { Question: n.front, Reading: '', Answer: n.back, Sentence: n.extra ?? '', 'Sentence meaning': n.extraMore?.[0] ?? '', Notes: n.extraMore?.[1] ?? '', Audio: '', Picture: '' };
    return {
      noteId: id,
      modelName: 'Ankhwiz',
      tags: n.labels ?? [],
      fields: Object.fromEntries(MODELS.Ankhwiz.map((f, order) => [f, { value: vals[f], order }])),
      cards: [id],
      deckName: x.deckName,
    };
  });
}

// ---------- answering ----------
async function act(action: string, params: Record<string, unknown>, origin: string): Promise<unknown> {
  switch (action) {
    case 'version':
      return VERSION;
    case 'requestPermission': {
      if (extension(origin) || settings().allowed.includes(origin)) return { permission: 'granted', requireApikey: false, version: VERSION };
      const ok = await new Promise<boolean>((resolve) => {
        asking.origin = origin;
        asking.resolve = resolve;
      });
      if (ok) {
        settings().allowed = [...new Set([...settings().allowed, origin])];
        save({});
        void tellAllowed();
      }
      return ok ? { permission: 'granted', requireApikey: false, version: VERSION } : { permission: 'denied' };
    }
    case 'deckNames':
      return Object.values(data.decks).map((d) => d.name);
    case 'deckNamesAndIds':
      return Object.fromEntries(Object.values(data.decks).map((d) => [d.name, numberOf(d.id)]));
    case 'createDeck':
      return numberOf(deckNamed(String(params.deck ?? '')));
    case 'modelNames':
      return Object.keys(MODELS);
    case 'modelNamesAndIds':
      return Object.fromEntries(Object.keys(MODELS).map((m) => [m, numberOf(m)]));
    case 'modelFieldNames':
      return MODELS[String(params.modelName)] ?? [];
    case 'findNotes':
    case 'findCards':
      await ensureAll();
      return find(String(params.query ?? ''));
    case 'notesInfo':
      await ensureAll();
      return info((params.notes as number[]) ?? []);
    case 'canAddNotes':
      return ((params.notes as ConnectNote[]) ?? []).map((n) => canAdd(n).canAdd);
    case 'canAddNotesWithErrorDetail':
      return ((params.notes as ConnectNote[]) ?? []).map((n) => canAdd(n));
    case 'addNote':
      return add(params.note as ConnectNote);
    case 'addNotes': {
      const out: (number | null)[] = [];
      for (const n of (params.notes as ConnectNote[]) ?? []) out.push(await add(n).catch(() => null));
      return out;
    }
    case 'storeMediaFile': {
      const name = String(params.filename ?? '');
      const b = blobOf(params as { data?: string });
      if (!name || !b) throw new Error('media could not be read');
      pending.set(name, b);
      if (pending.size > 100) pending.delete(pending.keys().next().value!);
      return name;
    }
    case 'guiBrowse': {
      const m = /deck:"?([^"]+)"?/.exec(String(params.query ?? ''));
      const id = m ? deckIdByName(m[1]) : null;
      if (id) {
        openDeck(id);
        openPanel('contents');
      }
      return [];
    }
    case 'guiAddCards':
      return null;
    case 'multi': {
      const out = [];
      for (const a of (params.actions as { action: string; params?: Record<string, unknown> }[]) ?? []) {
        try {
          out.push({ result: await act(a.action, a.params ?? {}, origin), error: null });
        } catch (e) {
          out.push({ result: null, error: e instanceof Error ? e.message : String(e) });
        }
      }
      return out;
    }
    default:
      throw new Error(`unsupported action: ${action}`);
  }
}

/** Answer one request (its JSON text); returns the reply's JSON text. */
export async function answer(body: string, origin: string): Promise<string> {
  let req: { action?: string; params?: Record<string, unknown>; version?: number };
  try {
    req = JSON.parse(body);
  } catch {
    return JSON.stringify({ result: null, error: 'request is not JSON' });
  }
  try {
    const result = await act(String(req.action ?? ''), req.params ?? {}, origin);
    // Version 4 and older answered with the result alone.
    return JSON.stringify((req.version ?? 4) <= 4 ? result : { result, error: null });
  } catch (e) {
    return JSON.stringify({ result: null, error: e instanceof Error ? e.message : String(e) });
  }
}

// ---------- running ----------
type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;
const invoke = (): Invoke | null => (window as unknown as { __TAURI_INTERNALS__?: { invoke: Invoke } }).__TAURI_INTERNALS__?.invoke ?? null;
interface AndroidConnect {
  ankiConnectStart?(port: number, allowed: string): string;
  ankiConnectStop?(): void;
  ankiConnectAllow?(allowed: string): void;
  ankiConnectReply?(id: number, body: string): void;
}
const android = () => (window as unknown as { AnkhwizAndroid?: AndroidConnect }).AnkhwizAndroid ?? null;

export const connectable = () => platform() !== 'browser';
let generation = 0;

async function tellAllowed() {
  const list = settings().allowed;
  const i = invoke();
  if (i) await i('ankiconnect_allow', { allowed: list }).catch(() => {});
  android()?.ankiConnectAllow?.(JSON.stringify(list));
}

/** Start or stop the connection to match the settings. */
export async function applyConnection(): Promise<void> {
  const s = settings();
  const mine = ++generation;
  status.error = '';
  const i = invoke();
  const a = android();
  if (!s.on) {
    status.listening = '';
    if (i) await i('ankiconnect_stop').catch(() => {});
    a?.ankiConnectStop?.();
    keepRunning('dictionary', '');
    return;
  }
  if (i) {
    try {
      status.listening = await i<string>('ankiconnect_start', { port: s.port, allowed: s.allowed });
    } catch (e) {
      status.listening = '';
      status.error = String(e);
      return;
    }
    // Ask for requests one at a time while this generation is the current one.
    void (async () => {
      while (mine === generation) {
        const req = await i<{ id: number; origin: string; body: string } | null>('ankiconnect_next').catch(() => null);
        if (mine !== generation) break;
        if (!req) continue;
        const reply = await answer(req.body, req.origin);
        await i('ankiconnect_reply', { id: req.id, body: reply }).catch(() => {});
      }
    })();
  } else if (a?.ankiConnectStart) {
    const r = a.ankiConnectStart(s.port, JSON.stringify(s.allowed));
    if (r.startsWith('error:')) {
      status.listening = '';
      status.error = r.slice(6);
    } else {
      status.listening = r;
      // Cards keep coming in while you read in the browser.
      keepRunning('dictionary', t('Taking cards from your dictionary'));
    }
  }
}

// The Android shell calls this with each request.
if (typeof window !== 'undefined') {
  (window as unknown as { __ankiconnect: (id: number, origin: string, body: string) => void }).__ankiconnect = (id, origin, body) => {
    void answer(body, origin).then((reply) => android()?.ankiConnectReply?.(id, reply));
  };
}

export function forgetSite(origin: string): void {
  settings().allowed = settings().allowed.filter((o) => o !== origin);
  save({});
  void tellAllowed();
}

export function answerAsking(ok: boolean): void {
  asking.resolve?.(ok);
  asking.resolve = null;
  asking.origin = '';
}

