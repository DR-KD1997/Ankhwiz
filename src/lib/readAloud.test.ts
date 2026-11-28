import { describe, expect, it } from 'vitest';
import { cardVoices, fieldsOf, heard } from './readAloud';
import type { Look } from './core/types';

const look = (p: Partial<Look> = {}): Look => ({ size: 'm', font: 'default', rtl: false, hintExtra: false, lang: 'en-US', langBack: 'de-DE', speak: 'on', speakQuestion: false, speakAnswer: true, ...p });

describe('read aloud by field', () => {
  it('keeps each box with its field and language on reverse cards', () => {
    const l = look();
    expect(cardVoices(l, { reverse: false })).toEqual({ qLang: 'en-US', aLang: 'de-DE', qOn: false, aOn: true });
    expect(cardVoices(l, { reverse: true })).toEqual({ qLang: 'de-DE', aLang: 'en-US', qOn: true, aOn: false });
  });

  it('reads what is asked and what is revealed with "whatever is asked"', () => {
    const l = look({ reverseRead: 'side' });
    expect(cardVoices(l, { reverse: false })).toEqual({ qLang: 'en-US', aLang: 'de-DE', qOn: false, aOn: true });
    expect(cardVoices(l, { reverse: true })).toEqual({ qLang: 'de-DE', aLang: 'en-US', qOn: false, aOn: true });
  });

  it('reads a reading card in the question field’s language', () => {
    const l = look({ lang: 'ja-JP', langBack: 'en-US', speakQuestion: true, speakAnswer: false });
    expect(fieldsOf({ kana: 'べんきょう' })).toEqual({ asked: 'front', shown: 'front' });
    expect(cardVoices(l, { kana: 'べんきょう' })).toMatchObject({ aLang: 'ja-JP', aOn: true });
  });

  it('spells out what is heard with Settings’ timing', () => {
    const l = look();
    expect(heard(l, false, 'both')).toMatchObject({ first: null, after: 'de-DE' });
    expect(heard(l, true, 'both')).toMatchObject({ first: 'de-DE', after: null });
    expect(heard(l, true, 'answer')).toMatchObject({ first: null, after: null, tapFirst: 'de-DE' });
  });
});
