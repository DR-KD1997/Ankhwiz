import { describe, expect, it } from 'vitest';
import { compile, duplicateIds, tokens, type NoteFacts } from './searchQuery';
import type { Note } from '../core/types';

const notes: Note[] = [
  { id: 'a', front: 'la casa', back: 'the house', labels: ['home', 'a1'] },
  { id: 'b', front: 'el perro', back: 'the dog', labels: ['animals'], ai: true },
  { id: 'c', front: 'La casa!', back: 'the home', extra: 'mi casa es tu casa' },
];
const facts: NoteFacts = {
  text: (n) => [n.front, n.back, n.extra ?? '', ...(n.labels ?? [])].join(' ').toLowerCase(),
  stage: (n) => ({ a: 3, b: 0, c: 5 })[n.id as 'a'],
  due: (n) => n.id === 'a',
  stopped: (n) => n.id === 'c',
  lapses: () => 0,
  unit: (n) => (n.id === 'b' ? 'Animals' : 'Home'),
  lesson: () => 'Lesson 1',
  dup: (n) => n.id !== 'b',
};
const find = (q: string) => notes.filter((n) => compile(q)!(n, facts)).map((n) => n.id);

describe('card search', () => {
  it('splits words, keeping quotes and minus signs', () => {
    expect(tokens('casa -"the dog" label:a1')).toEqual(['casa', '-"the dog"', 'label:a1']);
  });

  it('finds by words, phrases and leaving out', () => {
    expect(find('casa')).toEqual(['a', 'c']);
    expect(find('"the house"')).toEqual(['a']);
    expect(find('casa -house')).toEqual(['c']);
  });

  it('narrows by labels, stages, states and places', () => {
    expect(find('label:home')).toEqual(['a']);
    expect(find('tag:a*')).toEqual(['a', 'b']);
    expect(find('stage:3-5')).toEqual(['a', 'c']);
    expect(find('is:new')).toEqual(['b']);
    expect(find('is:due')).toEqual(['a']);
    expect(find('is:stopped')).toEqual(['c']);
    expect(find('is:ai')).toEqual(['b']);
    expect(find('unit:anim')).toEqual(['b']);
    expect(find('x:tu')).toEqual(['c']);
    expect(find('a:dog')).toEqual(['b']);
    expect(compile('   ')).toBeNull();
  });

  it('finds questions written twice', () => {
    expect([...duplicateIds(notes)].sort()).toEqual(['a', 'c']);
  });
});
