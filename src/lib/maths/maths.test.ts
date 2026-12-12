import { describe, expect, it } from 'vitest';
import { hasMath, mathAsText, renderMath, splitMath } from './index';

describe('maths in cards', () => {
  it('finds the four ways Anki writes maths', () => {
    expect(hasMath('plain')).toBe(false);
    const p = splitMath('Area \\(\\pi r^2\\) and \\[a^2+b^2=c^2\\] or [$]x[/$] [$$]y[/$$]');
    expect(p.filter((x) => 'tex' in x).map((x) => ('tex' in x ? [x.tex, x.display] : null))).toEqual([
      ['\\pi r^2', false],
      ['a^2+b^2=c^2', true],
      ['x', false],
      ['y', true],
    ]);
    expect(p[0]).toEqual({ text: 'Area ' });
  });

  it('draws maths and keeps bad maths readable', () => {
    expect(renderMath('x^2', false)).toContain('katex');
    expect(renderMath('\\frac{1}{', false)).toContain('\\frac');
    expect(renderMath('<script>', false)).not.toContain('<script>');
  });

  it('writes maths out as text for matching answers', () => {
    expect(mathAsText('is \\(x^2\\)')).toBe('is x^2');
  });
});
