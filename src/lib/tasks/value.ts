// Answers by value: 1/2, 0.5 and 50% are the same number, 1.2 km is 1200 m,
// and a question can ask with new numbers every time.

import { t } from '../i18n';
import type { Mark, TaskOf } from './types';

// ---------- working out a formula ----------

const FN: Record<string, (x: number) => number> = {
  sqrt: Math.sqrt, sin: Math.sin, cos: Math.cos, tan: Math.tan, asin: Math.asin, acos: Math.acos, atan: Math.atan,
  ln: Math.log, log: Math.log10, exp: Math.exp, abs: Math.abs, round: Math.round,
  sind: (x) => Math.sin((x * Math.PI) / 180), cosd: (x) => Math.cos((x * Math.PI) / 180), tand: (x) => Math.tan((x * Math.PI) / 180),
};

/** Work out "0.5*a*t^2" with the given numbers; null when it is not a formula. No code is run. */
export function evaluate(text: string, vars: Record<string, number> = {}): number | null {
  const src = text.replace(/[−–]/g, '-').replace(/[×·⋅]/g, '*').replace(/÷/g, '/').replace(/π/g, ' pi ').replace(/²/g, '^2').replace(/³/g, '^3').replace(/√/g, ' sqrt ');
  const tokens = src.match(/\d+(?:\.\d+)?(?:e[+-]?\d+)?|\.\d+|[A-Za-z_]\w*|[()+\-*/^]|\S/gi) ?? [];
  let i = 0;
  const fail = () => {
    throw new Error('formula');
  };
  function sum(): number {
    let x = product();
    while (tokens[i] === '+' || tokens[i] === '-') x = tokens[i++] === '+' ? x + product() : x - product();
    return x;
  }
  function product(): number {
    let x = signed();
    for (;;) {
      if (tokens[i] === '*') (i++, (x *= signed()));
      else if (tokens[i] === '/') (i++, (x /= signed()));
      // 2a, 3(4+1), 2 pi r
      else if (tokens[i] !== undefined && /^[A-Za-z_(]/.test(tokens[i])) x *= power();
      else return x;
    }
  }
  function signed(): number {
    if (tokens[i] === '-') return (i++, -signed());
    if (tokens[i] === '+') return (i++, signed());
    return power();
  }
  function power(): number {
    const x = atom();
    return tokens[i] === '^' ? (i++, x ** signed()) : x;
  }
  function atom(): number {
    const k = tokens[i++];
    if (k === undefined) return fail() as never;
    if (/^[\d.]/.test(k)) return Number(k);
    if (k === '(') {
      const x = sum();
      if (tokens[i++] !== ')') fail();
      return x;
    }
    if (Object.hasOwn(vars, k)) return vars[k];
    const l = k.toLowerCase();
    if (Object.hasOwn(FN, l)) return FN[l](power());
    if (l === 'pi') return Math.PI;
    if (k === 'e') return Math.E;
    return fail() as never;
  }
  try {
    const x = sum();
    return i === tokens.length && Number.isFinite(x) ? x : null;
  } catch {
    return null;
  }
}

/** A number as people write it: no long tails, a real minus, powers of ten for the very large and small. */
export function show(x: number, digits = 4): string {
  if (x === 0) return '0';
  const a = Math.abs(x);
  if (a >= 1e7 || a < 1e-4) {
    const e = Math.floor(Math.log10(a));
    const sup = String(e).replace(/[-0-9]/g, (c) => '⁻⁰¹²³⁴⁵⁶⁷⁸⁹'['-0123456789'.indexOf(c)]);
    return `${show(x / 10 ** e, digits)} × 10${sup}`;
  }
  return String(Number(x.toPrecision(Math.max(digits, Math.ceil(Math.log10(a + 1)))))).replace('-', '−');
}

/** New numbers for a question's letters. */
export function roll(vars: TaskOf<'value'>['vars'], random = Math.random): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(vars ?? {})) {
    const step = v.step && v.step > 0 ? v.step : 1;
    const n = Math.max(0, Math.floor((v.to - v.from) / step + 1e-9));
    out[k] = Number((v.from + Math.floor(random() * (n + 1)) * step).toFixed(6));
  }
  return out;
}

/** "{a}" becomes the letter's number, "{= a*t}" the worked-out value. Fill-the-gap marks are left alone. */
export function fill(text: string, vars: Record<string, number>): string {
  return text.replace(/(?<!\{)\{([^{}]+)\}(?!\})/g, (whole, inner: string) => {
    const x = inner.startsWith('=') ? evaluate(inner.slice(1), vars) : Object.hasOwn(vars, inner.trim()) ? vars[inner.trim()] : null;
    return x === null ? whole : show(x);
  });
}

// ---------- units ----------

/** Metre, kilogram, second, ampere, kelvin, mole, candela. */
type Dim = [number, number, number, number, number, number, number];
const D = (m = 0, kg = 0, s = 0, A = 0, K = 0, mol = 0, cd = 0): Dim => [m, kg, s, A, K, mol, cd];
const UNIT: Record<string, [number, Dim]> = {
  m: [1, D(1)], g: [1e-3, D(0, 1)], s: [1, D(0, 0, 1)], A: [1, D(0, 0, 0, 1)], K: [1, D(0, 0, 0, 0, 1)], mol: [1, D(0, 0, 0, 0, 0, 1)], cd: [1, D(0, 0, 0, 0, 0, 0, 1)],
  Hz: [1, D(0, 0, -1)], N: [1, D(1, 1, -2)], Pa: [1, D(-1, 1, -2)], J: [1, D(2, 1, -2)], W: [1, D(2, 1, -3)], V: [1, D(2, 1, -3, -1)],
  Ω: [1, D(2, 1, -3, -2)], ohm: [1, D(2, 1, -3, -2)], C: [1, D(0, 0, 1, 1)], F: [1, D(-2, -1, 4, 2)], T: [1, D(0, 1, -2, -1)], Wb: [1, D(2, 1, -2, -1)], H: [1, D(2, 1, -2, -2)],
  L: [1e-3, D(3)], l: [1e-3, D(3)], bar: [1e5, D(-1, 1, -2)], eV: [1.602176634e-19, D(2, 1, -2)], cal: [4.184, D(2, 1, -2)], rad: [1, D()], M: [1000, D(-3, 0, 0, 0, 0, 1)],
};
/** Units that take no prefix. */
const WHOLE: Record<string, [number, Dim]> = {
  min: [60, D(0, 0, 1)], h: [3600, D(0, 0, 1)], hr: [3600, D(0, 0, 1)], d: [86400, D(0, 0, 1)], day: [86400, D(0, 0, 1)], days: [86400, D(0, 0, 1)], year: [31557600, D(0, 0, 1)], years: [31557600, D(0, 0, 1)],
  sec: [1, D(0, 0, 1)], t: [1000, D(0, 1)], ha: [1e4, D(2)], atm: [101325, D(-1, 1, -2)], '°': [Math.PI / 180, D()], deg: [Math.PI / 180, D()], '%': [0.01, D()],
  in: [0.0254, D(1)], ft: [0.3048, D(1)], yd: [0.9144, D(1)], mi: [1609.344, D(1)], lb: [0.45359237, D(0, 1)], oz: [0.028349523, D(0, 1)], u: [1.66053907e-27, D(0, 1)],
};
const PREFIX: Record<string, number> = { T: 1e12, G: 1e9, M: 1e6, k: 1e3, h: 1e2, da: 10, d: 0.1, c: 1e-2, m: 1e-3, µ: 1e-6, μ: 1e-6, u: 1e-6, n: 1e-9, p: 1e-12, f: 1e-15 };

function oneUnit(name: string): [number, Dim] | null {
  if (Object.hasOwn(WHOLE, name)) return WHOLE[name];
  if (Object.hasOwn(UNIT, name)) return UNIT[name];
  for (const len of [2, 1]) {
    const p = name.slice(0, len);
    const rest = name.slice(len);
    if (Object.hasOwn(PREFIX, p) && Object.hasOwn(UNIT, rest)) return [PREFIX[p] * UNIT[rest][0], UNIT[rest][1]];
  }
  return null;
}

/** "km/h", "kg m^-3", "N·m", "m s⁻²": its size in basic units and what it measures. Null when unknown. */
export function parseUnit(text: string): { size: number; dim: Dim } | null {
  const s = text
    .trim()
    .replace(/[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (m) => '^' + [...m].map((c) => '-0123456789'['⁻⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c)]).join(''))
    .replace(/\*\*/g, '^')
    .replace(/[·⋅*×]/g, ' ')
    .replace(/\bper\b/g, '/')
    .replace(/[()]/g, ' ');
  if (!s) return { size: 1, dim: D() };
  let size = 1;
  const dim = D();
  let over = 1;
  for (const m of s.matchAll(/(\/)|([^\s/^\d-]+)(?:\^?\s*(-?\d+))?|(\S)/g)) {
    if (m[1]) {
      over = -1;
      continue;
    }
    if (m[4]) return null;
    const u = oneUnit(m[2]);
    if (!u) return null;
    const p = Number(m[3] ?? 1) * over;
    size *= u[0] ** p;
    u[1].forEach((x, i) => (dim[i] += x * p));
  }
  return { size, dim };
}

/** "1 200,5 km", "3/4 h", "1.2 × 10^3 m": the number and the unit. */
export function parseAnswer(text: string): { value: number; unit: string } | null {
  let s = text.trim().replace(/[−–]/g, '-').replace(/^[=≈~]\s*/, '');
  s = s.replace(/^([A-Za-zθλρ]\w?)\s*=\s*/, '');
  s = s.replace(/[⁻⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, (m, at: number, all: string) => (/10$/.test(all.slice(0, at)) ? '^' + [...m].map((c) => '-0123456789'['⁻⁰¹²³⁴⁵⁶⁷⁸⁹'.indexOf(c)]).join('') : m));
  const m = /^([+-]?[\d.,\s]*\d(?:\s*e\s*[+-]?\d+)?)(?:\s*\/\s*([\d.,]*\d))?(?:\s*[×x*·]\s*10\s*\^?\s*([+-]?\d+))?\s*(.*)$/i.exec(s);
  if (!m) return null;
  const num = (x: string): number => {
    let y = x.replace(/\s/g, '');
    const comma = y.lastIndexOf(',');
    const dot = y.lastIndexOf('.');
    // 1,200.5 and 1.200,5; a single comma is a decimal comma unless three digits follow a short start (1,200).
    if (comma >= 0 && dot >= 0) y = comma > dot ? y.replace(/\./g, '').replace(',', '.') : y.replace(/,/g, '');
    else if (comma >= 0) y = (y.match(/,/g)!.length > 1 || /^[+-]?[1-9]\d{0,2},\d{3}$/.test(y)) ? y.replace(/,/g, '') : y.replace(',', '.');
    return Number(y);
  };
  // "1 1/2": a whole number and a fraction.
  const mixed = /^([+-]?\d+)\s+(\d+)$/.exec(m[1].trim());
  let value = mixed && m[2] ? Math.sign(Number(mixed[1]) || 1) * (Math.abs(Number(mixed[1])) + Number(mixed[2]) / num(m[2])) : num(m[1]) / (m[2] ? num(m[2]) : 1);
  if (m[3]) value *= 10 ** Number(m[3]);
  return Number.isFinite(value) ? { value, unit: m[4].trim() } : null;
}

const KELVIN: Record<string, (x: number) => number> = { '°C': (x) => x + 273.15, C: (x) => x + 273.15, '°F': (x) => ((x - 32) * 5) / 9 + 273.15, F: (x) => ((x - 32) * 5) / 9 + 273.15, K: (x) => x };

/** Mark a typed value against the right one. */
export function markValue(given: string, target: number, unit = '', tolerance = 0.01): Mark {
  const right = `${show(target)}${unit && !/^[°%]/.test(unit) ? ' ' : ''}${unit}`;
  const g = parseAnswer(given) ?? (() => {
    const x = evaluate(given);
    return x === null ? null : { value: x, unit: '' };
  })();
  if (!g) return { verdict: 'wrong', note: t('Type a number{x}. The answer is {right}.', { x: unit ? t(' and a unit') : '', right }) };
  const near = (a: number, b: number) => Math.abs(a - b) <= Math.max(Math.abs(b) * tolerance, 1e-12);
  if (/^°[CF]$/.test(unit)) {
    if (!g.unit) return near(g.value, target) ? { verdict: 'nearly', note: t('Right number. Its unit is {unit}.', { unit }) } : { verdict: 'wrong' };
    const f = KELVIN[g.unit];
    const own = KELVIN[unit](target);
    return f && Math.abs(f(g.value) - own) <= Math.max(Math.abs(target) * tolerance, 0.05) ? { verdict: 'right' } : { verdict: 'wrong' };
  }
  const want = parseUnit(unit);
  if (!unit || !want) {
    if (unit && g.unit.replace(/\s/g, '').toLowerCase() !== unit.replace(/\s/g, '').toLowerCase()) return near(g.value, target) ? { verdict: 'nearly', note: t('Right number. Its unit is {unit}.', { unit }) } : { verdict: 'wrong' };
    const x = g.unit === '%' ? g.value / 100 : g.value;
    return { verdict: near(x, target) || near(g.value, target) ? 'right' : 'wrong' };
  }
  if (!g.unit) return near(g.value, target) || (unit === '%' && near(g.value * 100, target)) ? { verdict: 'nearly', note: t('Right number. Its unit is {unit}.', { unit }) } : { verdict: 'wrong' };
  const u = parseUnit(g.unit);
  if (!u) return { verdict: 'wrong', note: t('“{unit}” is not a unit I know. The answer is {right}.', { unit: g.unit, right }) };
  if (u.dim.some((x, i) => x !== want.dim[i])) return { verdict: 'wrong', note: t('“{unit}” does not measure this. The answer is {right}.', { unit: g.unit, right }) };
  if (!near(g.value * u.size, target * want.size)) return { verdict: 'wrong' };
  return g.unit === unit ? { verdict: 'right' } : { verdict: 'right', note: t('{given} is {right}.', { given: given.trim(), right }) };
}
