// Stroke order for Chinese characters, kanji and kana. The strokes are
// fetched the first time a character is practised and kept on the device:
// Chinese from Make Me a Hanzi (hanzi-writer-data, Arphic Public License),
// Japanese from KanjiVG (Ulrich Apel, CC BY-SA 3.0).

import { createStore, get, set } from 'idb-keyval';
import { http } from '../platform';

export type Point = [number, number];
export interface Strokes {
  /** The middle line of each stroke, on a 1 × 1 square, top left first. */
  lines: Point[][];
}
const store = createStore('ankhwiz-strokes', 'characters');
export const drawable = (s: string) => /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff]/.test(s);
export const characters = (s: string) => [...s.replace(/\[[^\]]*\]/g, '')].filter(drawable);

/** Points along an SVG path of M, C, S (and lower case) commands, as KanjiVG uses. */
export function pathPoints(d: string, per = 8): Point[] {
  const out: Point[] = [];
  let [x, y, cx, cy] = [0, 0, 0, 0];
  for (const m of d.matchAll(/([MmCcSsLl])([^MmCcSsLl]*)/g)) {
    const n = [...m[2].matchAll(/-?(?:\d+\.\d*|\.?\d+)/g)].map((q) => Number(q[0]));
    const rel = m[1] === m[1].toLowerCase();
    const c = m[1].toUpperCase();
    const size = c === 'C' ? 6 : c === 'S' ? 4 : 2;
    for (let i = 0; i + size <= n.length; i += size) {
      const p = n.slice(i, i + size).map((v, j) => (rel ? v + (j % 2 ? y : x) : v));
      if (size === 2) {
        [x, y] = [p[0], p[1]];
        [cx, cy] = [x, y];
        out.push([x, y]);
        continue;
      }
      const [x1, y1, x2, y2, x3, y3] = c === 'C' ? p : [2 * x - cx, 2 * y - cy, ...p];
      for (let k = 1; k <= per; k++) {
        const u = k / per;
        const v = 1 - u;
        out.push([v ** 3 * x + 3 * v * v * u * x1 + 3 * v * u * u * x2 + u ** 3 * x3, v ** 3 * y + 3 * v * v * u * y1 + 3 * v * u * u * y2 + u ** 3 * y3]);
      }
      [x, y, cx, cy] = [x3, y3, x2, y2];
    }
  }
  return out;
}

async function fetchText(url: string): Promise<string | null> {
  const r = await http({ url, method: 'GET', headers: {}, body: '' });
  return r.status === 200 && r.body ? r.body : null;
}

/** A character's strokes; null when they are not known or there is no connection. */
export async function strokesOf(char: string, japanese: boolean): Promise<Strokes | null> {
  const k = `${japanese ? 'ja' : 'zh'}:${char}`;
  try {
    const kept = await get<Strokes>(k, store);
    if (kept) return kept;
  } catch {
    /* fetch it then */
  }
  let found: Strokes | null = null;
  try {
    if (japanese) {
      const svg = await fetchText(`https://cdn.jsdelivr.net/gh/KanjiVG/kanjivg@r20240807/kanji/${char.codePointAt(0)!.toString(16).padStart(5, '0')}.svg`);
      const lines = [...(svg ?? '').matchAll(/<path[^>]*\sd="([^"]+)"/g)].map((m) => pathPoints(m[1]).map(([x, y]) => [x / 109, y / 109] as Point));
      if (lines.length) found = { lines };
    } else {
      const text = await fetchText(`https://cdn.jsdelivr.net/npm/hanzi-writer-data@2.0.1/${encodeURIComponent(char)}.json`);
      const medians = text ? (JSON.parse(text) as { medians: Point[][] }).medians : [];
      if (medians.length) found = { lines: medians.map((l) => l.map(([x, y]) => [x / 1024, (900 - y) / 1024] as Point)) };
    }
  } catch {
    found = null;
  }
  if (found) await set(k, found, store).catch(() => {});
  return found;
}

const length = (l: Point[]) => l.slice(1).reduce((n, p, i) => n + Math.hypot(p[0] - l[i][0], p[1] - l[i][1]), 0);
/** The same line as `n` points evenly spaced. */
export function even(line: Point[], n = 16): Point[] {
  const total = length(line);
  if (!total) return Array.from({ length: n }, () => line[0]);
  const out: Point[] = [line[0]];
  let need = total / (n - 1);
  let walked = 0;
  for (let i = 1; i < line.length; i++) {
    let [a, b] = [line[i - 1], line[i]];
    let d = Math.hypot(b[0] - a[0], b[1] - a[1]);
    while (walked + d >= need - 1e-9 && out.length < n) {
      const u = d ? (need - walked) / d : 0;
      a = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
      out.push(a);
      d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      walked = 0;
    }
    walked += d;
    need = total / (n - 1);
  }
  while (out.length < n) out.push(line[line.length - 1]);
  return out;
}

/** Whether a drawn stroke is this one: starts and ends near it, goes the same way and keeps close. */
export function strokeFits(drawn: Point[], want: Point[], slack = 1): 'yes' | 'backwards' | 'no' {
  if (drawn.length < 2) return 'no';
  const w = even(want);
  const close = (d: Point[]) => {
    const ends = Math.max(Math.hypot(d[0][0] - w[0][0], d[0][1] - w[0][1]), Math.hypot(d[15][0] - w[15][0], d[15][1] - w[15][1]));
    const mean = d.reduce((n, p, i) => n + Math.hypot(p[0] - w[i][0], p[1] - w[i][1]), 0) / 16;
    return ends < 0.26 * slack && mean < 0.16 * slack;
  };
  const d = even(drawn);
  const share = length(drawn) / Math.max(0.02, length(want));
  if (share < 0.35 || share > 2.6) return 'no';
  if (close(d)) return 'yes';
  return close([...d].reverse()) ? 'backwards' : 'no';
}
