import { describe, expect, it } from 'vitest';
import { atoms, blanks, markCell, markCells, markEquation, markOrder, markPoints, markSpot, markYear, orderMarks, parseEquation, parseYear, sameCode } from './mark';
import { interval, noteName, notesOf } from './music';
import { fromFields, readTask, toFields } from './text';
import { suggestTask } from './suggest';
import type { Task } from './types';
import { evaluate, fill, markValue, parseAnswer, parseUnit, roll, show } from './value';

describe('answers by value', () => {
  it('works out formulas without running code', () => {
    expect(evaluate('0.5*a*t^2', { a: 3, t: 4 })).toBe(24);
    expect(evaluate('2(3+4)')).toBe(14);
    expect(evaluate('-2^2')).toBe(-4);
    expect(evaluate('sqrt(16) + 2 pi')).toBeCloseTo(10.283, 3);
    expect(evaluate('1/2')).toBe(0.5);
    expect(evaluate('alert(1)')).toBeNull();
    expect(evaluate('constructor')).toBeNull();
    expect(evaluate('1/0')).toBeNull();
  });
  it('reads numbers as people write them', () => {
    expect(parseAnswer('1,200.5 m')).toEqual({ value: 1200.5, unit: 'm' });
    expect(parseAnswer('1.200,5 m')).toEqual({ value: 1200.5, unit: 'm' });
    expect(parseAnswer('0,5')).toEqual({ value: 0.5, unit: '' });
    expect(parseAnswer('1,200')).toEqual({ value: 1200, unit: '' });
    expect(parseAnswer('3/4 h')).toEqual({ value: 0.75, unit: 'h' });
    expect(parseAnswer('1 1/2')).toEqual({ value: 1.5, unit: '' });
    expect(parseAnswer('3 × 10^8 m/s')).toEqual({ value: 3e8, unit: 'm/s' });
    expect(parseAnswer('v = −4 m/s')).toEqual({ value: -4, unit: 'm/s' });
    expect(parseAnswer('soon')).toBeNull();
  });
  it('accepts any fitting unit, and says when the unit is missing or wrong', () => {
    expect(markValue('24 m', 24, 'm').verdict).toBe('right');
    expect(markValue('0.024 km', 24, 'm').verdict).toBe('right');
    expect(markValue('24', 24, 'm').verdict).toBe('nearly');
    expect(markValue('24 s', 24, 'm').verdict).toBe('wrong');
    expect(markValue('36 km/h', 10, 'm/s').verdict).toBe('right');
    expect(markValue('9.8 m s^-2', 9.8, 'm/s²').verdict).toBe('right');
    expect(markValue('10 N', 10, 'kg m/s^2').verdict).toBe('right');
    expect(markValue('24.1', 24).verdict).toBe('right');
    expect(markValue('25', 24).verdict).toBe('wrong');
    expect(markValue('50%', 0.5).verdict).toBe('right');
    expect(markValue('1/2', 0.5).verdict).toBe('right');
    expect(markValue('100 °C', 100, '°C').verdict).toBe('right');
    expect(markValue('373.15 K', 100, '°C').verdict).toBe('right');
    expect(parseUnit('xyz')).toBeNull();
  });
  it('asks with new numbers each time', () => {
    const v = roll({ a: { from: 2, to: 6, step: 2 }, t: { from: 3, to: 3 } }, () => 0.99);
    expect(v).toEqual({ a: 6, t: 3 });
    expect(fill('a = {a}, t = {t}: s = {= 0.5*a*t^2}', v)).toBe('a = 6, t = 3: s = 27');
    expect(fill('{{c1::x}} {b}', v)).toBe('{{c1::x}} {b}');
    expect(show(299792458)).toBe('2.998 × 10⁸');
    expect(show(-0.5)).toBe('−0.5');
  });
});

describe('marking', () => {
  it('counts an accent slip apart from a mistake', () => {
    expect(markCell('habláis', 'hablais')).toBe('slip');
    expect(markCell('hablo / yo hablo', 'yo hablo')).toBe('right');
    expect(markCell('hablo', 'habla')).toBe('wrong');
    expect(markCells(['right', 'slip']).verdict).toBe('nearly');
    expect(markCells(['right', 'wrong']).verdict).toBe('wrong');
  });
  it('finds the steps that are out of place', () => {
    const items = ['a', 'b', 'c', 'd'];
    expect(orderMarks(items, ['b', 'c', 'd', 'a'])).toEqual([true, true, true, false]);
    expect(markOrder(items, items).verdict).toBe('right');
    expect(markOrder(items, ['b', 'a', 'c', 'd']).verdict).toBe('wrong');
  });
  it('is kind about years, spots and points', () => {
    expect(markYear({ kind: 'timeline', year: 1914 }, 1914).verdict).toBe('right');
    expect(markYear({ kind: 'timeline', year: 1914 }, 1916).verdict).toBe('nearly');
    expect(markYear({ kind: 'timeline', year: 1914 }, 1930).verdict).toBe('wrong');
    expect(parseYear('44 BC')).toBe(-44);
    expect(parseYear('AD 79')).toBe(79);
    expect(markSpot({ kind: 'spot', image: 'x', x: 0.5, y: 0.5, r: 0.1 }, 0.55, 0.5).verdict).toBe('right');
    expect(markPoints(['a', 'b', 'c', 'd'], [true, true, true, false]).verdict).toBe('nearly');
    expect(markPoints(['a', 'b', 'c', 'd'], [true, true, false, false]).verdict).toBe('wrong');
  });
  it('leaves out more of a quote as it is learned', () => {
    const text = 'Four score and seven years ago our fathers brought forth';
    const gaps = (stage: number) => blanks(text, stage).filter((b) => b.gap).length;
    expect(gaps(1)).toBeLessThan(gaps(3));
    expect(gaps(5)).toBe(10);
    expect(blanks(text, 2).map((b) => b.text).join('')).toBe(text);
  });
  it('balances equations', () => {
    const eq = parseEquation('2H2 + O2 -> 2H2O')!;
    expect(eq.left).toEqual([{ n: 2, what: 'H2' }, { n: 1, what: 'O2' }]);
    expect(markEquation(eq, [2, 1, 2]).verdict).toBe('right');
    expect(markEquation(eq, [4, 2, 4]).verdict).toBe('nearly');
    expect(markEquation(eq, [1, 1, 1]).verdict).toBe('wrong');
    expect(atoms('Ca(OH)2')).toEqual({ Ca: 1, O: 2, H: 2 });
    expect(parseEquation('CH₄ + 2O₂ → CO₂ + 2H₂O')!.right).toEqual([{ n: 1, what: 'CO2' }, { n: 2, what: 'H2O' }]);
    expect(parseEquation('the house')).toBeNull();
  });
  it('compares code without fuss', () => {
    expect(sameCode('a\nb  \n', 'a\nb')).toBe(true);
    expect(sameCode('x = "a"', "x='a';", true)).toBe(true);
    expect(sameCode('3', '4')).toBe(false);
  });
});

describe('music', () => {
  it('reads notes and names intervals', () => {
    const [c, g] = notesOf('C G');
    expect(interval(c, g).id).toBe('P5');
    expect(interval(...(notesOf('E _B') as [never, never])).id).toBe('d5');
    expect(interval(...(notesOf('c E') as [never, never])).id).toBe('m6');
    expect(notesOf('K:D\nF')[0].acc).toBe(1);
    expect(noteName(notesOf('^F')[0], 'solfege')).toBe('fa♯');
    expect(notesOf("c' C,")[0].octave).toBe(6);
  });
});

describe('exercises as text', () => {
  const samples: Task[] = [
    { kind: 'value', value: '0.5*a*t^2', unit: 'm', tolerance: 0.01, vars: { a: { from: 2, to: 6 }, t: { from: 1, to: 2, step: 0.5 } }, steps: ['s = {= 0.5*a*t^2}'] },
    { kind: 'order', items: ['a', 'b'] },
    { kind: 'sort', groups: [{ name: 'x', items: ['1', '2'] }, { name: 'y', items: ['3'] }] },
    { kind: 'match', pairs: [['a', 'b'], ['c', 'd']] },
    { kind: 'timeline', year: -44, near: 5, events: [{ name: 'e', year: -100 }] },
    { kind: 'map', lat: -33.9, lon: 18.4 },
    { kind: 'table', cols: ['sg', 'pl'], rows: [{ name: '1', cells: ['hablo', 'hablamos'] }] },
    { kind: 'code', lang: 'python', code: 'for i in range(2):\n    print(i)', ask: 'line', line: 1 },
    { kind: 'points', points: ['a', 'b'], need: 1 },
    { kind: 'compare', a: 'A', b: 'B', aspects: [{ aspect: 'x', a: '1', b: '2' }] },
  ];
  it('comes back the same', () => {
    for (const s of samples) expect(fromFields(s.kind, toFields(s))).toEqual(s);
  });
  it('refuses what could not be asked', () => {
    expect(readTask({ kind: 'order', items: ['a'] })).toBeNull();
    expect(readTask({ kind: 'code', code: 'x', ask: 'output' })).toBeNull();
    expect(readTask('x')).toBeNull();
    expect(readTask({ kind: 'nope' })).toBeNull();
  });
  it('finds exercises already in cards', () => {
    const note = (front: string, back: string) => ({ id: 'n', front, back });
    expect(suggestTask(note('Free fall on Earth', '9.8 m/s²'), 'maths')?.kind).toBe('value');
    expect(suggestTask(note('Burning hydrogen', '2H2 + O2 → 2H2O'), 'sciences')?.kind).toBe('equation');
    expect(suggestTask(note('When did WWI begin?', '1914'), 'history')).toMatchObject({ kind: 'timeline', year: 1914 });
    expect(suggestTask(note('How many states?', '50'), 'history')).toBeNull();
    expect(suggestTask(note('Mitosis', '1. Prophase\n2. Metaphase\n3. Anaphase'), 'sciences')?.kind).toBe('order');
    expect(suggestTask(note('What is the capital of France?', 'Paris'), 'history')).toBeNull();
    expect(suggestTask(note('the house', 'la casa'), 'languages')).toBeNull();
  });
});

import world from '../data/world.json';
import { findCountry, km, plate, lonLat } from './geo';
import { highlight } from './highlight';
import { even, pathPoints, strokeFits } from './strokes';

describe('maps, code and strokes', () => {
  const list = (world as [string, string, string][]).map(([id, name, d]) => ({ id, name, d }));
  it('finds a country by any of its names', () => {
    expect(findCountry(list, 'USA')?.name).toBe('United States of America');
    expect(findCountry(list, 'South Sudan')?.name).toBe('S. Sudan');
    expect(findCountry(list, 'Alemania', ['es'])?.name).toBe('Germany');
    expect(findCountry(list, 'ドイツ', ['ja'])?.name).toBe('Germany');
    expect(findCountry(list, 'Atlantis')).toBeNull();
    const p = plate(18.4, -33.9);
    expect(lonLat(p.x, p.y).lat).toBeCloseTo(-33.9);
    expect(km({ lat: -33.9, lon: 18.4 }, { lat: -26.2, lon: 28 })).toBeGreaterThan(1200);
  });
  it('colours code without changing it', () => {
    const code = 'def f(x):  # note\n    return "a" + 1';
    const bits = highlight(code, 'python');
    expect(bits.map((b) => b.t).join('')).toBe(code);
    expect(bits.find((b) => b.t === 'def')?.k).toBe('word');
    expect(bits.find((b) => b.t === '# note')?.k).toBe('note');
  });
  it('knows a stroke by its place and direction', () => {
    const across = pathPoints('M10,50c20,0,40,0,80,0');
    expect(across.at(-1)![0]).toBeCloseTo(90);
    const want: [number, number][] = [[0.1, 0.5], [0.9, 0.5]];
    expect(even(want, 5)[2][0]).toBeCloseTo(0.5);
    expect(strokeFits([[0.12, 0.52], [0.5, 0.47], [0.88, 0.5]], want)).toBe('yes');
    expect(strokeFits([[0.9, 0.5], [0.1, 0.5]], want)).toBe('backwards');
    expect(strokeFits([[0.5, 0.1], [0.5, 0.9]], want)).toBe('no');
  });
});
