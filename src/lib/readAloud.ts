// Which voice reads a piece of a card, and whether it is read at all.
//
// Every text on a card comes from one of the note's two fields: the question
// field (front) or the answer field (back). A field is always read in its own
// language. Deck options › Read aloud has one box per field; by default a box
// follows its field wherever it appears, so on a reverse card the answer
// field's box covers what is asked. With "On reverse cards, read: whatever is
// asked" (reverseRead 'side'), the first box covers what is asked and the
// second what is revealed, on every kind of card.
import type { Look } from './core/types';

export type Field = 'front' | 'back';

/** The fields a card's question and answer come from. Cloze, picture and
 *  reading cards ask and answer from the question field. */
export function fieldsOf(e: { reverse?: boolean; cloze?: unknown; picture?: unknown; kana?: unknown } | null | undefined): { asked: Field; shown: Field } {
  if (!e) return { asked: 'front', shown: 'back' };
  if (e.reverse) return { asked: 'back', shown: 'front' };
  if (e.cloze || e.picture || e.kana) return { asked: 'front', shown: 'front' };
  return { asked: 'front', shown: 'back' };
}

/** A field's language: the question field's, or the answer field's (the question's when unset). */
export const langOf = (look: Pick<Look, 'lang' | 'langBack'>, f: Field) => (f === 'front' ? look.lang : look.langBack || look.lang);

/** Whether a field's box is ticked. Text shown outside a question (side-by-side
 *  words, dictation, stories, practice) is read by its field's box in either mode. */
export const fieldOn = (look: Pick<Look, 'speakQuestion' | 'speakAnswer'>, f: Field) => (f === 'front' ? look.speakQuestion : look.speakAnswer) !== false;

export interface CardVoices {
  qLang: string;
  aLang: string;
  /** Whether what is asked, and what is revealed, are read aloud (given the deck reads aloud). */
  qOn: boolean;
  aOn: boolean;
}

/** The voices for what a card asks and what it reveals. */
export function cardVoices(look: Look, e: Parameters<typeof fieldsOf>[0]): CardVoices {
  const { asked, shown } = fieldsOf(e);
  const side = look.reverseRead === 'side';
  return {
    qLang: langOf(look, asked),
    aLang: langOf(look, shown),
    qOn: side ? look.speakQuestion !== false : fieldOn(look, asked),
    aOn: side ? look.speakAnswer !== false : fieldOn(look, shown),
  };
}

export type Timing = 'off' | 'question' | 'answer' | 'both';

/** What the deck's summary line says, for normal cards and for reverse cards:
 *  the language heard as the question and after answering (null: nothing
 *  then), and the ones only heard by tapping a speaker button. '' is the
 *  device's own language. */
export function heard(look: Look, reverse: boolean, timing: Timing): { first: string | null; after: string | null; tapFirst: string | null; tapAfter: string | null } {
  const v = cardVoices(look, { reverse });
  const atAppear = timing === 'question' || timing === 'both';
  const atAnswer = timing === 'answer' || timing === 'both';
  return {
    first: v.qOn && atAppear ? v.qLang : null,
    after: v.aOn && atAnswer ? v.aLang : null,
    tapFirst: v.qOn && !atAppear ? v.qLang : null,
    tapAfter: v.aOn && !atAnswer ? v.aLang : null,
  };
}
