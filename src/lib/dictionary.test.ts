import { describe, expect, it } from 'vitest';
import { formsOf } from './dictionary';

describe('dictionary forms', () => {
  it('finds Japanese dictionary forms', () => {
    expect(formsOf('食べました', 'ja-JP')).toContain('食べる');
    expect(formsOf('書きます', 'ja-JP')).toContain('書く');
    expect(formsOf('行った', 'ja-JP')).toContain('行う');
    expect(formsOf('高かった', 'ja-JP')).toContain('高い');
    expect(formsOf('勉強した', 'ja-JP')).toContain('勉強する');
  });
  it('tries simple English forms', () => {
    expect(formsOf('Studies', 'en-GB')).toContain('study');
    expect(formsOf('walked', 'en-US')).toContain('walk');
  });
});
