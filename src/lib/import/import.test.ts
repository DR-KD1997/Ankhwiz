import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import initSqlJs from 'sql.js';
import { beforeAll, describe, expect, it } from 'vitest';
import { ankiImport, applyEdits, buildDeck, initCore, introduce, sampleDeck } from '../core';
import type { Progress } from '../core/types';
import { buildAnkh, readAnkh } from '../export/ankh';
import { buildApkg } from '../export/apkg';
import { avoidLabels, fieldMedia, packageRows, readPackage, type OpenDatabase } from './apkg';
import { clozeToPair, fieldText } from './html';
import { parseList } from './paste';

beforeAll(initCore);

const open: OpenDatabase = async (bytes) => {
  const SQL = await initSqlJs();
  return new SQL.Database(bytes) as never;
};
const fixture = (name: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url))));

describe('field text', () => {
  it('removes markup, sound markers and decodes entities', () => {
    expect(fieldText('<div><b>la pera</b></div>')).toBe('la pera');
    expect(fieldText('the&nbsp;pear &amp; co &#233;')).toBe('the pear & co é');
    expect(fieldText('the bread<br>(a loaf)')).toBe('the bread / (a loaf)');
    expect(fieldText('hola [sound:a.mp3]')).toBe('hola');
    expect(fieldText('<img src="x.png">')).toBe('');
  });

  it('turns a cloze into a question and answer', () => {
    expect(clozeToPair('The capital of Spain is {{c1::Madrid::city}}.')).toEqual({
      front: 'The capital of Spain is [city].',
      back: 'Madrid',
    });
    expect(clozeToPair('{{c2::B}} then {{c1::A}}')).toEqual({ front: 'B then _____', back: 'A' });
    expect(clozeToPair('no cloze here')).toBeNull();
  });
});

describe('pasted lists', () => {
  it('reads tab, equals, semicolon and comma lists', () => {
    expect(parseList('uno\tone\ndos\ttwo').rows.length).toBe(2);
    expect(parseList('uno = one\ndos = two').rows[1]).toMatchObject({ front: 'dos', back: 'two' });
    expect(parseList('uno;one;Numbers\ndos;two;Numbers').rows[0].group).toBe('Numbers');
    expect(parseList('uno,one\n# a comment\n\ndos,two').rows.length).toBe(2);
  });
  it('reports lines it cannot read', () => {
    expect(parseList('just words\nmore words')).toEqual({ rows: [], skipped: 2 });
  });
});

// Both fixtures were written by Anki 26.09.4's own exporter.
describe.each(['new.apkg', 'legacy.apkg'])('Anki package: %s', (file) => {
  it('lists note types with their fields, and reads notes, subdecks and cloze notes', async () => {
    const pkg = await readPackage(fixture(file), 'fallback.apkg', open);
    expect(pkg.name).toBe('Spanish');
    const basic = pkg.notetypes.find((t) => !t.cloze)!;
    expect(basic.fields.slice(0, 2)).toEqual(['Front', 'Back']);
    expect(basic.templates[0].qfmt).toContain('{{Front}}');
    expect(pkg.notetypes.some((t) => t.cloze)).toBe(true);
    const { rows, skipped, notetypes } = packageRows(pkg, {}, true);
    expect(rows.length + skipped).toBe(13);
    expect(rows[0]).toMatchObject({ front: 'la manzana', back: 'the apple', group: 'Food' });
    expect(rows[0].anki?.fields[0]).toContain('la manzana');
    const cloze = rows.find((r) => r.cloze)!;
    expect(cloze.front).toBe('The capital of Spain is {{c1::Madrid::city}}.');
    expect(Object.keys(notetypes).length).toBe(2);
    const built = buildDeck(pkg.name, rows, { lessonSize: 4 });
    expect(built.units.map((u) => u.name)).toEqual(['Food', 'Travel']);
  });

  it('lets the learner choose other fields', async () => {
    const pkg = await readPackage(fixture(file), 'fallback.apkg', open);
    const basic = pkg.notetypes.find((t) => !t.cloze)!;
    const { rows } = packageRows(pkg, { [basic.id]: { question: 1, answer: 0, extra: null } }, false);
    expect(rows[0]).toMatchObject({ front: 'the apple', back: 'la manzana' });
  });
});

describe('field media', () => {
  it('finds pictures and sounds', () => {
    expect(fieldMedia('<img src="a%20b.png"> hola [sound:x.mp3] <img src=\'https://x/y.png\'>')).toEqual(['a b.png', 'x.mp3']);
  });
});

describe('bad files', () => {
  it('rejects something that is not a package', async () => {
    await expect(readPackage(new Uint8Array([1, 2, 3]), 'x.apkg', open)).rejects.toThrow(/not a readable/);
    expect(() => readAnkh(new Uint8Array([1, 2, 3]))).toThrow(/not a readable/);
  });
});

describe('export and back', () => {
  function studiedSample() {
    const deck = sampleDeck();
    deck.options.bothWays = true;
    deck.options.retention = 0.85;
    const first = deck.units[0].lessonIds[0];
    const noteId = deck.lessons[first].noteIds[0];
    deck.notes[noteId].qmedia = ['apple.png'];
    deck.notes[noteId].extra = 'Una manzana al día.';
    deck.notes[noteId].labels = ['fruit'];
    const card = introduce();
    const progress: Progress = { [noteId]: { ...card, stage: 4, okDays: [card.added!], due: Date.now() + 5 * 86_400_000, mem: { stability: 5, difficulty: 5.5, lastDay: card.added! }, reps: 7, lapses: 1 } };
    return { deck, progress, noteId };
  }
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

  it('goes to Anki and comes back with lessons, extra, labels, media and progress', async () => {
    const { deck, progress, noteId } = studiedSample();
    const out = await buildApkg(deck, progress, true, async (n) => (n === 'apple.png' ? png : null), open);
    expect(out.notes).toBe(36);
    expect(out.cards).toBe(72);
    expect(out.media).toBe(1);
    if (process.env.ANKH_EXPORT_DIR) writeFileSync(`${process.env.ANKH_EXPORT_DIR}/sample.apkg`, out.bytes);

    const pkg = await readPackage(out.bytes, 'sample.apkg', open);
    expect(pkg.media['apple.png']).toEqual(png);
    expect(pkg.studied).toBe(true);
    const { rows, notetypes } = packageRows(pkg, {}, true);
    const back = ankiImport(pkg.name, rows, { lessonSize: 6 }, pkg.crt);
    expect(back.deck.units.map((u) => u.name)).toEqual(['Food', 'Everyday']);
    expect(back.deck.units[0].lessonIds.map((l) => back.deck.lessons[l].name)).toEqual(['Fruit', 'Drinks', 'At the table']);
    const apple = Object.values(back.deck.notes).find((n) => n.front === deck.notes[noteId].front)!;
    expect(apple).toMatchObject({ back: 'the apple', extra: 'Una manzana al día.', labels: ['fruit'], qmedia: ['apple.png'], alts: ['apple'] });
    expect(back.progress[apple.id]).toMatchObject({ stage: 4, reps: 7, lapses: 1 });
    expect(Object.values(notetypes)[0].name).toBe('Ankhwiz Basic (both ways)');
  });

  it('keeps everything in an .ankh file', async () => {
    const { deck, progress } = studiedSample();
    const { bytes, missing } = await buildAnkh(deck, progress, async (n) => (n === 'apple.png' ? png : null), 'test');
    expect(missing).toEqual([]);
    const read = readAnkh(bytes);
    expect(read.deck).toEqual(deck);
    expect(read.progress).toEqual(progress);
    expect(read.media['apple.png']).toEqual(png);
    const plain = readAnkh((await buildAnkh(deck, null, async () => null, 'test')).bytes);
    expect(plain.progress).toBeNull();
  });

  it('carries more question and extra fields, self-check cards and pictures to Anki and back', async () => {
    const base = sampleDeck();
    const first = base.units[0].lessonIds[0];
    const [a, b] = base.lessons[first].noteIds;
    base.notes[a].frontMore = ['noun', 'feminine', 'fruit', 'common'];
    base.notes[a].extraMore = ['Rhymes with ventana', 'Plural: manzanas'];
    base.notes[a].extra = 'Una manzana al día.';
    base.notes[b].selfCheck = true;
    const shapes = [
      { ord: 1, kind: 'rect' as const, left: 0.1, top: 0.2, width: 0.2, height: 0.1, label: 'Radius' },
      { ord: 2, kind: 'ellipse' as const, left: 0.5, top: 0.2, width: 0.2, height: 0.1, label: 'Ulna' },
      { ord: 3, kind: 'rect' as const, left: 0.4, top: 0.6, width: 0.1, height: 0.3 },
    ];
    const { deck } = applyEdits(base, [
      { op: 'add', lessonId: first, note: { front: 'Bones of the arm', back: '', extra: 'Radius is on the thumb side.', occlusion: { image: 'arm.png', shapes, hideAll: false } } },
    ]);
    const out = await buildApkg(deck, {}, false, async (n) => (n === 'arm.png' ? png : null), open);
    expect(out.notes).toBe(37);
    expect(out.cards).toBe(36 + 3);
    if (process.env.ANKH_EXPORT_DIR) writeFileSync(`${process.env.ANKH_EXPORT_DIR}/v4.apkg`, out.bytes);

    const pkg = await readPackage(out.bytes, 'v4.apkg', open);
    expect(pkg.media['arm.png']).toEqual(png);
    const io = pkg.notetypes.find((t) => t.occlusion)!;
    expect(io.matched).toBe('occlusion');
    const basic = pkg.notetypes.find((t) => t.name === 'Ankhwiz Basic')!;
    expect(basic.questionMore.map((i) => basic.fields[i])).toEqual(['Question 2', 'Question 3', 'Question 4', 'Question 5']);
    expect(basic.extraMore.map((i) => basic.fields[i])).toEqual(['Extra 2', 'Extra 3']);
    const { rows } = packageRows(pkg, {}, false);
    const back = ankiImport(pkg.name, rows, { lessonSize: 6 }, pkg.crt).deck;
    const apple = Object.values(back.notes).find((n) => n.front === deck.notes[a].front)!;
    expect(apple.frontMore).toEqual(['noun', 'feminine', 'fruit', 'common']);
    expect(apple.extraMore).toEqual(['Rhymes with ventana', 'Plural: manzanas']);
    expect(Object.values(back.notes).find((n) => n.front === deck.notes[b].front)!.selfCheck).toBe(true);
    const pic = Object.values(back.notes).find((n) => n.occlusion)!;
    expect(pic.front).toBe('Bones of the arm');
    expect(pic.extra).toBe('Radius is on the thumb side.');
    expect(pic.occlusion!.shapes.map((s) => [s.ord, s.kind, s.label ?? ''])).toEqual([
      [1, 'rect', 'Radius'],
      [2, 'ellipse', 'Ulna'],
      [3, 'rect', ''],
    ]);
  });
});

describe('matching note types', () => {
  it('works out question, answer and extra fields from the card templates', async () => {
    const pkg = await readPackage(fixture('multi-field.apkg'), 'multi-field.apkg', open);
    const by = (name: string) => pkg.notetypes.find((t) => t.name === name)!;
    const names = (t: (typeof pkg.notetypes)[number], list: number[]) => list.map((i) => t.fields[i]);
    const vocab = by('Japanese vocab');
    expect([vocab.fields[vocab.question], ...names(vocab, vocab.questionMore)]).toEqual(['Expression', 'Reading', 'Part of speech']);
    expect(vocab.fields[vocab.answer]).toBe('Meaning');
    expect([vocab.fields[vocab.extra!], ...names(vocab, vocab.extraMore)]).toEqual(['Example', 'Notes']);
    expect(by('Basic (and reversed card)').reverse).toBe(true);
    expect(by('Image Occlusion').matched).toBe('occlusion');
    const drawn = by('Kanji drawing');
    expect(drawn.custom && drawn.selfCheck).toBe(true);
    expect(drawn.fields[drawn.question]).toBe('Meaning');

    const { rows } = packageRows(pkg, {}, { withProgress: false, splitBy: 'tag' });
    expect(new Set(rows.map((r) => r.group))).toEqual(new Set(['Other cards']));
    const subdecks = packageRows(pkg, {}, { withProgress: false, splitBy: 'subdeck' }).rows;
    expect(new Set(subdecks.map((r) => r.group))).toEqual(new Set(['Animals', 'Colours', 'Body']));
    const dog = subdecks.find((r) => r.front === '犬')!;
    expect(dog.frontMore).toEqual(['いぬ', 'noun']);
    const pic = subdecks.find((r) => r.occlusion)!;
    expect(pic.occlusion!.shapes).toHaveLength(3);
    expect(pic.occlusion!.image).toBe('arm.png');
  });

  it('keeps Ask both ways for each note type', async () => {
    const pkg = await readPackage(fixture('multi-field.apkg'), 'multi-field.apkg', open);
    const by = (name: string) => pkg.notetypes.find((t) => t.name === name)!;
    const reversed = by('Basic (and reversed card)');
    const vocab = by('Japanese vocab');
    const { notetypes } = packageRows(pkg, { [vocab.id]: { bothWays: true } }, false);
    expect(notetypes[reversed.id].bothWays).toBe(true);
    expect(notetypes[vocab.id].bothWays).toBe(true);
    expect(notetypes[by('Image Occlusion').id].bothWays).toBe(false);
    const off = packageRows(pkg, { [reversed.id]: { bothWays: false } }, false).notetypes;
    expect(off[reversed.id].bothWays).toBe(false);
    expect(off[vocab.id].bothWays).toBe(false);
  });
});

describe('label fields', () => {
  it('does not make a short repeated label the question', () => {
    const kinds = ['Sentence', 'Word', 'Phrase'];
    const rows = Array.from({ length: 60 }, (_, i) => [kinds[i % 3], `türkçe ${i}`, `english ${i}`, `[sound:${i}.mp3]`]);
    const t = { fields: ['Kind', 'Turkish', 'English', 'Audio'], question: 0, questionMore: [1, 3], answer: 2, extra: null, extraMore: [], matched: 'template' };
    expect(avoidLabels(t, rows)).toEqual({ question: 1, questionMore: [3, 0] });
  });

  it('leaves real questions alone, even short ones', () => {
    const rows = Array.from({ length: 60 }, (_, i) => [`w${i}`, `m${i}`]);
    const t = { fields: ['Front', 'Back'], question: 0, questionMore: [], answer: 1, extra: null, extraMore: [], matched: 'template' };
    expect(avoidLabels(t, rows)).toEqual({});
  });
});

import { guessColumns, readTable, splitCells, tableRows, writeTable } from './csv';

describe('spreadsheet and text files', () => {
  it('splits CSV with quotes, commas and line breaks inside cells', () => {
    expect(splitCells('a,"b, c","d ""e"""\n"line\nbreak",x', ',')).toEqual([
      ['a', 'b, c', 'd "e"'],
      ['line\nbreak', 'x'],
    ]);
  });

  it('reads headings and guesses columns', () => {
    const t = readTable('Question,Answer,Tags,Deck\nla casa,the house,home a1,Spanish::Home\nel perro,the dog,,Spanish::Animals\n');
    expect(t.headers).toEqual(['Question', 'Answer', 'Tags', 'Deck']);
    expect(guessColumns(t)).toEqual(['front', 'back', 'labels', 'group']);
    const { rows } = tableRows(t, guessColumns(t));
    expect(rows[0]).toMatchObject({ front: 'la casa', back: 'the house', labels: ['home', 'a1'], group: 'Spanish::Home' });
  });

  it("understands Anki's plain-text export", () => {
    const t = readTable('#separator:tab\n#html:true\n#tags column:3\nuno\t<b>one</b>\tnum\ndos\ttwo<br>2\tnum\n');
    expect(t.separator).toBe('\t');
    expect(t.html).toBe(true);
    const { rows } = tableRows(t, ['front', 'back', 'labels']);
    expect(rows[1].back).toBe('two\n2');
  });

  it('guesses tabs and semicolons without headings', () => {
    expect(readTable('uno\tone\ndos\ttwo').separator).toBe('\t');
    expect(readTable('uno;one\ndos;two').separator).toBe(';');
    expect(readTable('uno;one\ndos;two').headers).toBeNull();
  });

  it('writes a deck back out', () => {
    const deck = { id: 'd', name: 'D', notes: { a: { id: 'a', front: 'x, y', back: 'z', alts: ['w'] } }, lessons: { l: { id: 'l', name: 'L1', noteIds: ['a'] } }, units: [{ id: 'u', name: 'U1', lessonIds: ['l'] }] } as never;
    const out = writeTable(deck, null, ',', [], () => '');
    expect(out).toContain('"x, y",z,,w,,,U1,L1');
    const back = readTable(out);
    expect(tableRows(back, guessColumns(back)).rows[0]).toMatchObject({ front: 'x, y', back: 'z', alts: ['w'] });
  });
});
