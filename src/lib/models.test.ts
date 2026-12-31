import { describe, expect, it } from 'vitest';
import { choices, costOf, grouped, makerOf, money, perMillion, scoreOf } from './models';
import { lineSplitter, pieceOf, wholeReply } from './sse';

const list = choices([
  { id: 'anthropic/claude-opus-5', name: 'Anthropic: Claude Opus 5', priceIn: 5, priceOut: 25 },
  { id: 'anthropic/claude-haiku-5.5', name: 'Anthropic: Claude Haiku 5.5', priceIn: 0.1, priceOut: 0.5 },
  { id: 'openai/gpt-6-luna', name: 'OpenAI: GPT-6 Luna', priceIn: 0.1, priceOut: 0.5 },
  { id: 'deepseek/deepseek-v4.1-flash', name: 'DeepSeek: DeepSeek V4.1 Flash', priceIn: 0.05, priceOut: 0.48 },
  { id: 'deepseek/deepseek-v4.1-flash:free', name: 'DeepSeek: DeepSeek V4.1 Flash (free)', priceIn: 0, priceOut: 0 },
  { id: 'someone/new-model', name: 'New Model' },
]);

describe('choosing a model', () => {
  it('knows a model by its name, with or without a date', () => {
    expect(scoreOf('claude-opus-5-20260301')).toBe(85);
    expect(scoreOf('anthropic/claude-opus-5')).toBe(85);
    expect(scoreOf('claude-sonnet-5-5')).toBe(80);
    expect(scoreOf('claude-opus-5.5')).toBeNull();
    expect(scoreOf('deepseek/deepseek-v4-pro-0813')).toBe(70);
    expect(makerOf('x-ai/grok-4.6')).toBe('xAI');
  });
  it('puts the best value first, then the strongest', () => {
    const g = grouped(list, 'quick');
    expect(g.best[0].name).toBe('DeepSeek V4.1 Flash');
    expect(g.best.map((c) => c.name)).toContain('Claude Haiku 5.5');
    expect([...g.best, ...g.strongest].filter((c) => c.name.startsWith('DeepSeek V4.1 Flash')).length).toBeLessThanOrEqual(2);
    expect(g.rest.map((c) => c.name)).toContain('New Model');
    expect(grouped(list, 'large').best.map((c) => c.name)).not.toContain('GPT-6 Luna');
    expect(grouped(list, 'quick', 'anthropic haiku').best).toHaveLength(1);
  });
  it('works out what a thousand jobs cost', () => {
    expect(costOf(list[0], 'quick')).toBeCloseTo(5.25);
    expect(costOf(list[5], 'quick')).toBeNull();
    expect(money(5.25)).toBe('$5.25');
    expect(money(0.004)).toBe('<$0.01');
    expect(perMillion(0.024)).toBe('$0.024');
    const mine = choices([{ id: 'claude-opus-5-20260301', name: 'claude-opus-5-20260301' }], [{ id: 'anthropic/claude-opus-5', name: 'x', priceIn: 5, priceOut: 25 }]);
    expect(mine[0].priceIn).toBe(5);
    expect(choices([{ id: 'llama', name: 'llama' }], [], true)[0].priceIn).toBe(0);
  });
});

describe('replies that arrive in pieces', () => {
  const lines = ['data: {"choices":[{"delta":{"content":"Hel"}}]}', ': keep-alive', 'data: {"choices":[{"delta":{"content":"lo"}}]}', 'data: [DONE]'];
  it('puts the words together', () => {
    expect(lines.map(pieceOf).join('')).toBe('Hello');
    expect(JSON.parse(wholeReply(lines.join('\n'))).choices[0].message.content).toBe('Hello');
    expect(wholeReply('{"choices":[]}')).toBe('{"choices":[]}');
    expect(JSON.parse(wholeReply('data: {"error":{"message":"busy"}}')).error.message).toBe('busy');
  });
  it('cuts odd pieces into lines', () => {
    const got: string[] = [];
    const s = lineSplitter((l) => got.push(l));
    s.add('data: a\nda');
    s.add('ta: b\n\n');
    s.add('data: c');
    s.end();
    expect(got).toEqual(['data: a', 'data: b', 'data: c']);
  });
});
