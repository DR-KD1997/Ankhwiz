// Spreadsheet and text files: reading CSV, TSV and Anki's "Notes in plain
// text" export into rows, guessing what each column holds, and writing a deck
// back out the same way.

import type { Deck, Note, Progress, RawNote } from '../core/types';

export type Column = 'front' | 'back' | 'extra' | 'alts' | 'wrong' | 'labels' | 'group' | 'skip';
export const COLUMNS: Column[] = ['front', 'back', 'extra', 'alts', 'wrong', 'labels', 'group', 'skip'];

export interface Table {
  rows: string[][];
  /** The first row's cells when it looks like (or is said to be) headings. */
  headers: string[] | null;
  separator: string;
  /** Anki's export marks HTML in fields with `#html:true`. */
  html: boolean;
}

const CANDIDATES = ['\t', ',', ';', '|'];

/** Split CSV text into rows of cells: quotes, doubled quotes and line breaks inside quotes are handled. */
export function splitCells(text: string, sep: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += c;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim()));
}

/** Read a spreadsheet or text file. Anki's `#separator:` and `#columns:` lines are understood. */
export function readTable(raw: string): Table {
  let text = raw.replace(/^﻿/, '');
  let sep: string | null = null;
  let headers: string[] | null = null;
  let html = false;
  // Anki's plain-text export starts with lines such as "#separator:tab" and "#html:true".
  const lines = text.split(/\r?\n/);
  let skip = 0;
  for (const line of lines) {
    const m = /^#([a-z ]+):(.*)$/i.exec(line);
    if (!m) break;
    skip++;
    const key = m[1].trim().toLowerCase();
    const value = m[2].trim();
    if (key === 'separator') sep = ({ tab: '\t', comma: ',', semicolon: ';', pipe: '|', space: ' ' } as Record<string, string>)[value.toLowerCase()] ?? value;
    else if (key === 'html') html = value === 'true';
    else if (key === 'columns') headers = value.split(/\t|,|;|\|/).map((h) => h.trim());
  }
  text = lines.slice(skip).filter((l) => !l.startsWith('#')).join('\n');
  if (!sep) {
    const sample = text.split(/\r?\n/).slice(0, 20).filter((l) => l.trim());
    // The separator that splits the most lines into the same number of cells (2 or more).
    let best = { sep: '\t', score: -1 };
    for (const c of CANDIDATES) {
      const counts = sample.map((l) => splitCells(l, c)[0]?.length ?? 1);
      const common = counts.sort((a, b) => counts.filter((x) => x === b).length - counts.filter((x) => x === a).length)[0] ?? 1;
      const score = common >= 2 ? counts.filter((x) => x === common).length * 10 + common : -1;
      if (score > best.score) best = { sep: c, score };
    }
    sep = best.sep;
  }
  const rows = splitCells(text, sep).map((r) => r.map((c) => c.trim()));
  if (!headers && rows.length > 1 && looksLikeHeadings(rows[0])) headers = rows[0];
  const body = headers && rows[0] && headers.join('\u0000') === rows[0].join('\u0000') ? rows.slice(1) : rows;
  return { rows: body, headers, separator: sep, html };
}

const NAMES: [Column, RegExp][] = [
  ['front', /^(front|question|word|term|prompt|vorderseite|frente|recto|domanda|pergunta|вопрос|soru|問題|问题|表面)$/i],
  ['back', /^(back|answer|meaning|definition|translation|rückseite|reverso|verso|risposta|resposta|ответ|cevap|答え|答案|裏面)$/i],
  ['extra', /^(extra|notes?|example|context|hint|comment)$/i],
  ['alts', /^(also accepted|alternatives?|alts|synonyms?)$/i],
  ['wrong', /^(wrong options?|distractors?)$/i],
  ['labels', /^(tags?|labels?)$/i],
  ['group', /^(deck|subdeck|unit|group|chapter|lesson)$/i],
];

function looksLikeHeadings(row: string[]): boolean {
  return row.some((c) => NAMES.some(([, re]) => re.test(c.trim())));
}

/** A first guess at each column's meaning, from its heading or its position. */
export function guessColumns(t: Table): Column[] {
  const width = Math.max(0, ...t.rows.slice(0, 50).map((r) => r.length), t.headers?.length ?? 0);
  const out: Column[] = [];
  for (let i = 0; i < width; i++) {
    const h = t.headers?.[i]?.trim() ?? '';
    const named = NAMES.find(([, re]) => re.test(h))?.[0];
    if (named && !out.includes(named)) out.push(named);
    else if (!out.includes('front')) out.push('front');
    else if (!out.includes('back')) out.push('back');
    else if (/^tags?$/i.test(h) || (i === width - 1 && !t.headers && t.rows.every((r) => !r[i] || /^[\w:-]+( [\w:-]+)*$/.test(r[i]) && r[i].includes('::')))) out.push('labels');
    else if (!out.includes('extra')) out.push('extra');
    else out.push('skip');
  }
  return out;
}

const list = (s: string) =>
  s
    .split(/\s*(?:\||;)\s*/)
    .map((x) => x.trim())
    .filter(Boolean);

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function stripHtml(s: string): string {
  if (!/[<&]/.test(s)) return s;
  return s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(div|p|li)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) =>
      e[0] === '#' ? String.fromCodePoint(parseInt(e[1] === 'x' || e[1] === 'X' ? e.slice(2) : e.slice(1), e[1] === 'x' || e[1] === 'X' ? 16 : 10)) : (ENTITIES[e.toLowerCase()] ?? m),
    )
    .trim();
}

/** Rows to notes with the chosen meaning for each column. */
export function tableRows(t: Table, cols: Column[]): { rows: RawNote[]; skipped: number } {
  const rows: RawNote[] = [];
  let skipped = 0;
  for (const r of t.rows) {
    const get = (c: Column) => {
      const i = cols.indexOf(c);
      const v = i >= 0 ? (r[i] ?? '') : '';
      return t.html ? stripHtml(v) : v;
    };
    const front = get('front');
    const back = get('back');
    if (!front || !back) {
      skipped++;
      continue;
    }
    const note: RawNote = { front, back };
    const extra = get('extra');
    if (extra) note.extra = extra;
    const alts = list(get('alts'));
    if (alts.length) note.alts = alts;
    const wrong = list(get('wrong'));
    if (wrong.length) note.wrong = wrong;
    const labels = get('labels').split(/\s+/).filter(Boolean);
    if (labels.length) note.labels = labels;
    const group = get('group');
    if (group) note.group = group;
    rows.push(note);
  }
  return { rows, skipped };
}

// ---------- writing ----------

const quote = (s: string, sep: string) => (/["\n\r]/.test(s) || s.includes(sep) ? `"${s.replace(/"/g, '""')}"` : s);

export interface ExportColumns {
  progress: boolean;
}

/** A deck as CSV (sep ',') or tab-separated text (sep '\t'), one note per line, with a heading row. */
export function writeTable(deck: Deck, progress: Progress | null, sep: ',' | '\t', stageNames: string[], dueText: (ms: number) => string): string {
  const lessonOf = new Map<string, string>();
  const unitOf = new Map<string, string>();
  for (const u of deck.units)
    for (const lid of u.lessonIds) {
      const l = deck.lessons[lid];
      if (!l) continue;
      for (const nid of l.noteIds) {
        lessonOf.set(nid, l.name);
        unitOf.set(nid, u.name);
      }
    }
  const head = ['Question', 'Answer', 'Extra', 'Also accepted', 'Wrong options', 'Tags', 'Unit', 'Lesson'];
  if (progress) head.push('Stage', 'Due');
  const lines = [head.map((h) => quote(h, sep)).join(sep)];
  const notes = Object.values(deck.notes) as Note[];
  for (const n of notes) {
    const cells = [n.front, n.back, [n.extra, ...(n.extraMore ?? [])].filter(Boolean).join('\n'), (n.alts ?? []).join(' | '), (n.wrong ?? []).join(' | '), (n.labels ?? []).join(' '), unitOf.get(n.id) ?? '', lessonOf.get(n.id) ?? ''];
    if (progress) {
      const c = progress[n.id];
      cells.push(c ? (stageNames[c.stage - 1] ?? String(c.stage)) : '', c?.due ? dueText(c.due) : '');
    }
    lines.push(cells.map((x) => quote(x ?? '', sep)).join(sep));
  }
  return '﻿' + lines.join('\r\n') + '\r\n';
}
