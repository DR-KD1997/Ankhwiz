// Choosing a model: what a job costs, how good each model is, and which give
// the most for the money. Prices come from the connected service when it
// gives them, otherwise from OpenRouter's public list; the scores are a
// snapshot carried by the app (BenchLM overall, 14 December 2026) and are
// only used to sort. A model without a score is still listed and can be used.

import type { ModelInfo } from './core/types';
import { http } from './platform';
import { aiModelList } from './core';

export const SCORES_FROM = '2026-12-14';
/** Name patterns, newest first, with their score. */
const SCORES: [string, number][] = [
  ['claude-opus-5', 85], ['gpt-6-astra', 84], ['gpt-6.1-sol', 81], ['claude-sonnet-5.5', 80], ['gemini-4-carbon', 79], ['gemini-3.7-flash', 76], ['qwen3.7-max', 76],
  ['deepseek-v4.1-flash', 72], ['grok-4.6', 71], ['qwen3.7-plus', 71], ['deepseek-v4-pro', 70], ['grok-4.3', 68], ['gpt-5.6-luna', 67], ['gpt-6-luna', 66],
  ['claude-haiku-5.5', 64], ['qwen4-35b-a3b', 64], ['gemini-3.5-flash-lite', 63], ['gemini-3.1-flash-lite', 62], ['deepseek-v3.2', 60], ['mistral-small-2603', 54], ['mistral-small-4', 54], ['mistral-large-4', 53],
];

export type Job = 'quick' | 'large';
/** Tokens in and out of one job, and the score a model should reach to be recommended for it. */
export const JOBS: Record<Job, { sent: number; got: number; bar: number }> = {
  quick: { sent: 300, got: 150, bar: 64 },
  large: { sent: 150, got: 150, bar: 70 },
};

const bareName = (id: string) => id.toLowerCase().replace(/^.*\//, '').replace(/:.*$/, '').replace(/[ _]/g, '-');
/** "claude-opus-5-20260301" and "claude-opus-5" are the same model; "claude-opus-5.5" is not. */
function sameModel(id: string, known: string): boolean {
  const a = bareName(id).replace(/(\d)-(\d)(?!\d)/g, '$1.$2');
  const k = known.replace(/(\d)-(\d)(?!\d)/g, '$1.$2');
  return a === k || (a.startsWith(k) && /^-(\d{4,8}|latest|preview|\d{2}-\d{2}|0)/.test(a.slice(k.length)));
}
export const scoreOf = (id: string): number | null => SCORES.find(([k]) => sameModel(id, k))?.[1] ?? null;

const MAKERS: [RegExp, string][] = [
  [/claude|anthropic/, 'Anthropic'], [/gpt|openai|^o\d/, 'OpenAI'], [/gemini|gemma|google/, 'Google'], [/deepseek/, 'DeepSeek'], [/qwen|alibaba/, 'Qwen'], [/mistral|ministral|magistral|codestral/, 'Mistral'],
  [/grok|x-ai|xai/, 'xAI'], [/llama|meta/, 'Meta'], [/kimi|moonshot/, 'Moonshot AI'], [/glm|z-ai|zhipu/, 'Z.ai'], [/minimax/, 'MiniMax'], [/command|cohere/, 'Cohere'], [/phi|microsoft/, 'Microsoft'], [/nova|amazon/, 'Amazon'], [/nemotron|nvidia/, 'NVIDIA'],
];
export function makerOf(id: string): string {
  const l = id.toLowerCase();
  const own = MAKERS.find(([re]) => re.test(l));
  if (own) return own[1];
  const lead = id.includes('/') ? id.split('/')[0] : '';
  return lead ? lead[0].toUpperCase() + lead.slice(1) : '';
}

export interface Choice {
  id: string;
  name: string;
  maker: string;
  score: number | null;
  priceIn: number | null;
  priceOut: number | null;
}

/** The service's models with prices filled in from another list where it gives none. */
export function choices(models: ModelInfo[], prices: ModelInfo[] = [], free = false): Choice[] {
  const byName = new Map(prices.filter((p) => p.priceIn !== undefined).map((p) => [bareName(p.id), p]));
  return models.map((m) => {
    const p = m.priceIn !== undefined ? m : (byName.get(bareName(m.id)) ?? prices.find((q) => q.priceIn !== undefined && sameModel(m.id, bareName(q.id))));
    return {
      id: m.id,
      // "Anthropic: Claude Opus 5" is shown as "Claude Opus 5"; the maker has its own place.
      name: m.name.replace(/^[^:]{2,20}:\s+/, ''),
      maker: makerOf(m.id),
      score: scoreOf(m.id),
      priceIn: free ? 0 : (p?.priceIn ?? null),
      priceOut: free ? 0 : (p?.priceOut ?? null),
    };
  });
}

/** Dollars for a thousand of a job; null when the price is not known. */
export function costOf(c: Choice, job: Job): number | null {
  if (c.priceIn === null || c.priceOut === null) return null;
  const j = JOBS[job];
  return ((j.sent * c.priceIn + j.got * c.priceOut) / 1e6) * 1000;
}

export interface Groups {
  best: Choice[];
  strongest: Choice[];
  rest: Choice[];
}
/** Best value first, then the strongest, then every other model from A to Z. */
export function grouped(list: Choice[], job: Job, query = ''): Groups {
  const q = query.trim().toLowerCase();
  const match = list.filter((c) => !q || q.split(/\s+/).every((w) => `${c.name} ${c.maker} ${c.id}`.toLowerCase().includes(w)));
  const bar = JOBS[job].bar;
  // How far past the bar a model is, per dollar, so a slightly dearer but clearly better one can come first.
  const value = (c: Choice) => (c.score! - bar + 5) / Math.max(1e-6, costOf(c, job)!);
  // Variants of one model (":free", dated copies) are listed once among the recommended.
  const once = (sorted: Choice[]) => sorted.filter((c, i) => sorted.findIndex((d) => sameModel(c.id, bareName(d.id)) || bareName(c.id) === bareName(d.id)) === i);
  const priced = match.filter((c) => c.score !== null && (costOf(c, job) ?? 0) > 0);
  const best = once(priced.filter((c) => c.score! >= bar).sort((a, b) => value(b) - value(a))).slice(0, 4);
  const strongest = once(match.filter((c) => c.score !== null && !best.includes(c)).sort((a, b) => b.score! - a.score!)).slice(0, 4);
  const rest = match.filter((c) => !best.includes(c) && !strongest.includes(c)).sort((a, b) => a.name.localeCompare(b.name));
  return { best, strongest, rest };
}

export const money = (d: number) => (d === 0 ? '$0' : d < 0.01 ? '<$0.01' : '$' + d.toFixed(2).replace(/\.00$/, ''));
export const perMillion = (v: number) => '$' + (v === 0 ? '0' : v < 0.1 ? v.toFixed(3).replace(/0+$/, '') : v < 1 ? v.toFixed(2) : String(Math.round(v * 100) / 100));

let kept: { at: number; list: ModelInfo[] } | null = null;
/** OpenRouter's public price list, asked for once a day at most. Needs no key. */
export async function publicPrices(): Promise<ModelInfo[]> {
  if (kept && Date.now() - kept.at < 86_400_000) return kept.list;
  const r = await http({ url: 'https://openrouter.ai/api/v1/models', method: 'GET', headers: {}, body: '' });
  try {
    kept = { at: Date.now(), list: aiModelList(r.status, r.body) };
    return kept.list;
  } catch {
    return kept?.list ?? [];
  }
}
