// Exercises as plain text, the way they are typed in the card editor: one
// step, date or group per line. Both directions, so an exercise can be read
// back and changed. `readTask` checks anything that comes from outside
// (Thoth, a shared deck) and returns null when it could not be asked.

import type { Task, TaskKind } from './types';

const lines = (s: string) => s.split('\n').map((l) => l.trim()).filter(Boolean);
const cut = (l: string) => l.split(/\s*\|\s*/).map((x) => x.trim());
const list = (s: string) => s.split(/\s*[,;]\s*/).map((x) => x.trim()).filter(Boolean);

export type Fields = Record<string, string>;

export function toFields(task: Task): Fields {
  switch (task.kind) {
    case 'value':
      return {
        value: task.value,
        unit: task.unit ?? '',
        tolerance: String(Math.round((task.tolerance ?? 0.01) * 1000) / 10),
        vars: Object.entries(task.vars ?? {}).map(([k, v]) => `${k} = ${v.from}..${v.to}${v.step && v.step !== 1 ? ` step ${v.step}` : ''}`).join('\n'),
        steps: (task.steps ?? []).join('\n'),
      };
    case 'order':
      return { items: task.items.join('\n') };
    case 'sort':
      return { groups: task.groups.map((g) => `${g.name}: ${g.items.join(', ')}`).join('\n') };
    case 'match':
      return { pairs: task.pairs.map((p) => p.join(' | ')).join('\n') };
    case 'equation':
      return { equation: task.equation };
    case 'spot':
      return { image: task.image, x: String(task.x), y: String(task.y), r: String(task.r) };
    case 'timeline':
      return { year: String(task.year), near: String(task.near ?? 5), events: (task.events ?? []).map((e) => `${e.year} | ${e.name}`).join('\n') };
    case 'map':
      return { country: task.country ?? '', place: task.lat !== undefined ? `${task.lat}, ${task.lon}` : '' };
    case 'table':
      return { cols: task.cols.join(' | '), rows: task.rows.map((r) => [r.name, ...r.cells].join(' | ')).join('\n') };
    case 'pair':
      return { words: task.words.join(' | ') };
    case 'strokes':
      return { text: task.text };
    case 'code':
      return { lang: task.lang, code: task.code, ask: task.ask, line: String((task.line ?? 0) + 1), output: task.output ?? '' };
    case 'notes':
      return { abc: task.abc, ask: task.ask };
    case 'points':
      return { points: task.points.join('\n'), need: task.need ? String(task.need) : '' };
    case 'quote':
      return { text: task.text };
    case 'compare':
      return { a: task.a, b: task.b, aspects: task.aspects.map((x) => [x.aspect, x.a, x.b].join(' | ')).join('\n') };
  }
}

export function fromFields(kind: TaskKind, f: Fields): Task | null {
  const get = (k: string) => (f[k] ?? '').trim();
  switch (kind) {
    case 'value': {
      const vars: Record<string, { from: number; to: number; step?: number }> = {};
      for (const l of lines(get('vars'))) {
        const m = /^([A-Za-z]\w*)\s*=\s*(-?[\d.]+)\s*(?:\.\.|…|–|to)\s*(-?[\d.]+)(?:\s*step\s*([\d.]+))?$/.exec(l);
        if (m) vars[m[1]] = { from: Number(m[2]), to: Number(m[3]), ...(m[4] ? { step: Number(m[4]) } : {}) };
      }
      return readTask({ kind, value: get('value'), unit: get('unit') || undefined, tolerance: (Number(get('tolerance').replace(',', '.')) || 0) / 100, vars: Object.keys(vars).length ? vars : undefined, steps: lines(get('steps')) });
    }
    case 'order':
      return readTask({ kind, items: lines(get('items')) });
    case 'sort':
      return readTask({ kind, groups: lines(get('groups')).map((l) => ({ name: l.split(':')[0].trim(), items: list(l.slice(l.indexOf(':') + 1)) })) });
    case 'match':
      return readTask({ kind, pairs: lines(get('pairs')).map((l) => cut(l).slice(0, 2)) });
    case 'equation':
      return readTask({ kind, equation: get('equation') });
    case 'spot':
      return readTask({ kind, image: get('image'), x: Number(get('x')), y: Number(get('y')), r: Number(get('r')) || 0.06 });
    case 'timeline':
      return readTask({ kind, year: Number(get('year')), near: Number(get('near')) || 0, events: lines(get('events')).map(cut).map(([year, name]) => ({ year: Number(year), name })) });
    case 'map': {
      const [lat, lon] = get('place').split(/\s*,\s*/).map(Number);
      return readTask({ kind, country: get('country') || undefined, ...(get('place') ? { lat, lon } : {}) });
    }
    case 'table':
      return readTask({ kind, cols: get('cols') ? cut(get('cols')) : [''], rows: lines(get('rows')).map(cut).map(([name, ...cells]) => ({ name, cells })) });
    case 'pair':
      return readTask({ kind, words: cut(get('words')) });
    case 'strokes':
      return readTask({ kind, text: get('text') });
    case 'code':
      return readTask({ kind, lang: get('lang') || 'python', code: f.code ?? '', ask: get('ask') || 'output', line: Number(get('line')) - 1, output: f.output ?? '' });
    case 'notes':
      return readTask({ kind, abc: get('abc'), ask: get('ask') || 'note' });
    case 'points':
      return readTask({ kind, points: lines(get('points')), need: Number(get('need')) || undefined });
    case 'quote':
      return readTask({ kind, text: get('text') });
    case 'compare':
      return readTask({ kind, a: get('a'), b: get('b'), aspects: lines(get('aspects')).map(cut).map(([aspect, a, b]) => ({ aspect, a, b })) });
  }
}

const str = (x: unknown) => (typeof x === 'string' ? x.trim() : typeof x === 'number' ? String(x) : '');
const strs = (x: unknown) => (Array.isArray(x) ? x.map(str).filter(Boolean) : []);
const num = (x: unknown) => (typeof x === 'number' ? x : typeof x === 'string' && x.trim() ? Number(x) : NaN);
const share = (x: number) => x >= 0 && x <= 1;

/** A checked exercise, or null when something it needs is missing. */
export function readTask(raw: unknown): Task | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  switch (r.kind) {
    case 'value': {
      const value = str(r.value);
      if (!value) return null;
      const vars: Record<string, { from: number; to: number; step?: number }> = {};
      for (const [k, v] of Object.entries((r.vars as Record<string, { from: unknown; to: unknown; step?: unknown }>) ?? {})) {
        const from = num(v?.from);
        const to = num(v?.to);
        if (/^[A-Za-z]\w*$/.test(k) && from <= to) vars[k] = { from, to, ...(num(v.step) > 0 ? { step: num(v.step) } : {}) };
      }
      const steps = strs(r.steps);
      const tol = num(r.tolerance);
      return { kind: 'value', value, ...(str(r.unit) ? { unit: str(r.unit) } : {}), tolerance: tol >= 0 && tol < 1 ? tol : 0.01, ...(Object.keys(vars).length ? { vars } : {}), ...(steps.length ? { steps } : {}) };
    }
    case 'order': {
      const items = strs(r.items);
      return items.length >= 2 && new Set(items).size === items.length ? { kind: 'order', items } : null;
    }
    case 'sort': {
      const groups = (Array.isArray(r.groups) ? r.groups : []).map((g) => ({ name: str(g?.name), items: strs(g?.items) })).filter((g) => g.name && g.items.length);
      return groups.length >= 2 ? { kind: 'sort', groups } : null;
    }
    case 'match': {
      const pairs = (Array.isArray(r.pairs) ? r.pairs : []).map((p) => (Array.isArray(p) ? ([str(p[0]), str(p[1])] as [string, string]) : (['', ''] as [string, string]))).filter((p) => p[0] && p[1]);
      return pairs.length >= 2 ? { kind: 'match', pairs } : null;
    }
    case 'equation':
      return str(r.equation) ? { kind: 'equation', equation: str(r.equation) } : null;
    case 'spot': {
      const [x, y, rad] = [num(r.x), num(r.y), num(r.r)];
      return str(r.image) && share(x) && share(y) ? { kind: 'spot', image: str(r.image), x, y, r: rad > 0 && rad < 0.6 ? rad : 0.06 } : null;
    }
    case 'timeline': {
      const year = num(r.year);
      if (!Number.isInteger(year)) return null;
      const events = (Array.isArray(r.events) ? r.events : []).map((e) => ({ name: str(e?.name), year: num(e?.year) })).filter((e) => e.name && Number.isInteger(e.year));
      return { kind: 'timeline', year, near: num(r.near) >= 0 ? num(r.near) : 5, ...(events.length ? { events } : {}) };
    }
    case 'map': {
      const [lat, lon] = [num(r.lat), num(r.lon)];
      if (str(r.country)) return { kind: 'map', country: str(r.country) };
      return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? { kind: 'map', lat, lon } : null;
    }
    case 'table': {
      const cols = Array.isArray(r.cols) ? r.cols.map(str) : [''];
      const rows = (Array.isArray(r.rows) ? r.rows : []).map((x) => ({ name: str(x?.name), cells: Array.isArray(x?.cells) ? (x.cells as unknown[]).map(str) : [] })).filter((x) => x.cells.some(Boolean));
      const n = Math.max(cols.length, ...rows.map((x) => x.cells.length));
      if (!rows.length) return null;
      return { kind: 'table', cols: Array.from({ length: n }, (_, i) => cols[i] ?? ''), rows: rows.map((x) => ({ name: x.name, cells: Array.from({ length: n }, (_, i) => x.cells[i] ?? '') })) };
    }
    case 'pair': {
      const w = strs(r.words);
      return w.length >= 2 && w[0] !== w[1] ? { kind: 'pair', words: [w[0], w[1]] } : null;
    }
    case 'strokes':
      return str(r.text) ? { kind: 'strokes', text: str(r.text) } : null;
    case 'code': {
      const code = typeof r.code === 'string' ? r.code.replace(/\s+$/, '') : '';
      const ask = r.ask === 'line' || r.ask === 'write' ? r.ask : 'output';
      const output = typeof r.output === 'string' ? r.output.trimEnd() : '';
      const line = num(r.line);
      if (ask !== 'write' && !code.trim()) return null;
      if (ask !== 'line' && !output) return null;
      if (ask === 'line' && !code.split('\n')[line]?.trim()) return null;
      return { kind: 'code', lang: str(r.lang) || 'python', code, ask, ...(ask === 'line' ? { line } : {}), ...(output ? { output } : {}) };
    }
    case 'notes':
      return /[A-Ga-g]/.test(str(r.abc)) ? { kind: 'notes', abc: str(r.abc), ask: r.ask === 'interval' ? 'interval' : 'note' } : null;
    case 'points': {
      const points = strs(r.points);
      const need = num(r.need);
      return points.length ? { kind: 'points', points, ...(need > 0 && need <= points.length ? { need } : {}) } : null;
    }
    case 'quote':
      return str(r.text) ? { kind: 'quote', text: str(r.text) } : null;
    case 'compare': {
      const aspects = (Array.isArray(r.aspects) ? r.aspects : []).map((x) => ({ aspect: str(x?.aspect), a: str(x?.a), b: str(x?.b) })).filter((x) => x.a && x.b);
      return str(r.a) && str(r.b) && aspects.length ? { kind: 'compare', a: str(r.a), b: str(r.b), aspects } : null;
    }
    default:
      return null;
  }
}
