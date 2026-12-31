// Words of a deck that look alike and are easy to mix up: affect and effect,
// pero and perro, 未 and 末.

import { distance, fold, words } from '../practice';
import { withoutArticle } from './gender';

const TWINS = ['未末', '土士', '千干', '人入', '大太犬', '日目', '白百自', '王玉主', '鳥烏', '手毛', '体休', '間問聞', '持待特', '清晴情', 'シツ', 'ソン', 'ノメ', 'ぬめ', 'れわね', 'るろ', 'さきち', 'はほ', '买卖', '己已巳', '天夫无', '今令', '处外', '住往', '晚晩', '辛幸', '贝见', '牛午', '田由甲申'];

/** Pairs in the deck's learned side, closest first. */
export function confusable(notes: { id: string; front: string; back: string }[], side: 'front' | 'back', lang: string, max = 40): { a: string; b: string }[] {
  const list = notes
    .map((n) => ({ id: n.id, w: fold(withoutArticle(n[side].replace(/\[[^\]]*\]/g, ''), lang)), other: fold(n[side === 'front' ? 'back' : 'front']) }))
    .filter((x) => x.w && words(x.w).length <= 2 && x.w.length <= 24);
  const out: { a: string; b: string; score: number }[] = [];
  const cjk = /[\u3040-\u30ff\u3400-\u9fff]/;
  // Compared only with words that share a first or last part, so large decks stay quick.
  const buckets = new Map<string, typeof list>();
  for (const x of list) {
    const keys = cjk.test(x.w) ? [...new Set([...x.w].map((c) => TWINS.find((t) => t.includes(c)) ?? c))] : [x.w.slice(0, 2), '-' + x.w.slice(-3)];
    for (const k of keys) {
      const b = buckets.get(k);
      if (b) b.push(x);
      else buckets.set(k, [x]);
    }
  }
  const seen = new Set<string>();
  for (const b of buckets.values()) {
    const few = b.slice(0, 160);
    for (let i = 0; i < few.length; i++)
      for (let j = i + 1; j < few.length; j++) {
        const [x, y] = [few[i], few[j]];
        const key = x.id < y.id ? x.id + y.id : y.id + x.id;
        if (x.w === y.w || x.other === y.other || seen.has(key)) continue;
        seen.add(key);
        const score = closeness(x.w, y.w);
        if (score) out.push({ a: x.id, b: y.id, score });
      }
  }
  return out.sort((p, q) => q.score - p.score).slice(0, max).map(({ a, b }) => ({ a, b }));
}

function closeness(a: string, b: string): number {
  if (/[\u3040-\u30ff\u3400-\u9fff]/.test(a + b)) {
    if (a.length !== b.length || a.length > 3) return 0;
    const off = [...a].map((c, i) => [c, b[i]]).filter(([x, y]) => x !== y);
    return off.length === 1 && TWINS.some((t) => t.includes(off[0][0]) && t.includes(off[0][1])) ? 3 : 0;
  }
  const len = Math.min(a.length, b.length);
  if (len < 3) return 0;
  const d = distance(a, b, 2);
  // Endings alone (gato, gatos) are the same word, not a trap.
  if (d === 1 && len >= 3) return a.startsWith(b) || b.startsWith(a) ? 0 : 2 + 1 / len;
  return d === 2 && len >= 6 && a[0] === b[0] && a.at(-1) === b.at(-1) ? 1 + 1 / len : 0;
}
