import { describe, expect, it } from 'vitest';
import { confusable } from './confusable';
import { commonWords, coverage, hasList, knower } from './freq';
import { genderOf, withoutArticle } from './gender';
import { compareSaid } from './heard';
import { kindOf, tally } from './mistakes';
import { contour } from './pitch';
import { syllables, tonePair, withMarks } from './pinyin';
import { fold } from '../practice';
import { fromFile, levelOf } from './reader';

describe('language tools', () => {
  it('reads a noun\'s gender from its article', () => {
    expect(genderOf('die Katze', 'de-DE')?.gender).toBe('f');
    expect(genderOf('el agua', 'es')?.gender).toBe('m');
    expect(genderOf('Katze', 'de')).toBeNull();
    expect(genderOf('la maison est grande et belle', 'fr')).toBeNull();
    expect(withoutArticle('das Haus', 'de')).toBe('Haus');
  });
  it('sorts slips into kinds', () => {
    expect(kindOf('el árbol', 'el arbol', 'es')).toBe('accents');
    expect(kindOf('der Tisch', 'die Tisch', 'de')).toBe('gender');
    expect(kindOf('das Haus', 'Haus', 'de')).toBe('gender');
    expect(kindOf('hablamos', 'hablan', 'es')).toBe('endings');
    expect(kindOf('je ne sais pas', 'je sais ne pas', 'fr')).toBe('order');
    expect(kindOf('beautiful', 'beutiful', 'en')).toBe('spelling');
    expect(kindOf('the cat', 'the dog', 'en')).toBe('word');
    expect(kindOf('casa', 'Casa', 'es')).toBeNull();
    expect(tally([{ cardId: 'a', given: '', want: '', kind: 'gender', day: 1 }, { cardId: 'a', given: '', want: '', kind: 'gender', day: 1 }])).toEqual([{ kind: 'gender', n: 2, cards: ['a'] }]);
  });
  it('cuts pinyin into syllables with tones', () => {
    expect(syllables('nǐ hǎo')!.filter((x) => x.tone).map((x) => x.tone)).toEqual([3, 3]);
    expect(syllables('péngyou')!.map((x) => x.t)).toEqual(['péng', 'you']);
    expect(syllables('nǚ’ér')!.filter((x) => x.tone).map((x) => x.tone)).toEqual([3, 2]);
    expect(syllables('zhōngguó')!.map((x) => x.t)).toEqual(['zhōng', 'guó']);
    expect(syllables('nánguò')!.map((x) => x.t)).toEqual(['nán', 'guò']);
    expect(syllables('house')).toBeNull();
    expect(withMarks('ni3 hao3')).toBe('nǐ hǎo');
    expect(withMarks('lu:4 gui4')).toBe('lǜ guì');
    expect(tonePair('zhong1 guo2')).toBe('1-2');
  });
  it('draws pitch accent', () => {
    expect(contour('はし', 1).map((x) => x.high)).toEqual([true, false]);
    expect(contour('きょう', 1).map((x) => x.beat)).toEqual(['きょ', 'う']);
    expect(contour('さくら', 0).map((x) => x.high)).toEqual([false, true, true]);
    expect(contour('こころ', 2).map((x) => x.falls)).toEqual([false, true, false]);
  });
  it('knows the commonest words', async () => {
    expect(hasList('es-ES')).toBe(true);
    const list = await commonWords('es-ES');
    expect(list.length).toBe(4000);
    const c = coverage(list, knower(new Set(list.slice(0, 100).map(fold))));
    expect(c.known).toBeGreaterThanOrEqual(100);
    expect(c.share).toBeGreaterThan(0.3);
    expect(c.next[0].rank).toBeGreaterThan(100);
  });
  it('finds words that look alike', () => {
    const n = (id: string, front: string, back: string) => ({ id, front, back });
    const pairs = confusable([n('1', 'pero', 'but'), n('2', 'perro', 'dog'), n('3', 'gato', 'cat'), n('4', 'gatos', 'cats')], 'front', 'es');
    expect(pairs).toEqual([{ a: '1', b: '2' }]);
    expect(confusable([n('1', '未', 'not yet'), n('2', '末', 'end')], 'front', 'ja')).toHaveLength(1);
  });
  it('marks what was said word by word', () => {
    const r = compareSaid('Me gusta el café', ['me gusta café']);
    expect(r.words.map((w) => w.ok)).toEqual(['yes', 'yes', 'no', 'yes']);
    expect(compareSaid('今日は', ['今日は']).share).toBe(1);
  });
  it('reads subtitles and guesses a level', async () => {
    expect(fromFile('a.srt', '1\n00:00:01,000 --> 00:00:02,000\nHola, <i>me llamo</i>\n\n2\n00:00:03,000 --> 00:00:04,000\nAna.\n')).toBe('Hola, me llamo Ana.');
    const list = await commonWords('en');
    expect(levelOf(list.slice(0, 200), list)).toBe('A1');
  });
});
