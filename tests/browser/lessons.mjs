// A lesson from the start: meeting, answering, undoing, saving for later,
// putting a doubted card right, and the deck's subject.
import { assert, button, deckFile, importDeck, past } from './kit.mjs';

const WORDS = [['la casa', 'the house'], ['el árbol', 'the tree'], ['el pan', 'the bread'], ['pero', 'but'], ['perro', 'dog'], ['la noche', 'the night']].map(([front, back]) => ({ front, back }));

export default {
  name: 'Lessons, undo and saved cards',
  async run({ page, shot }) {
    await importDeck(page, deckFile('Spanish words', WORDS, { stage: 5, options: { look: { align: 'center', font: 'display', size: 'm', lang: 'es-ES', langBack: 'en-GB', speak: 'off', pictures: 'center', rtl: false, hintExtra: false } } }));
    await past(page);
    await page.getByRole('button', { name: /^Review/ }).click();
    await page.locator('#answer').waitFor();
    const count = () => page.locator('.count').innerText();
    const first = await page.locator('.question').innerText();
    await page.locator('#answer').fill('something else');
    await page.locator('[data-tour=act]').click();
    await page.locator('.banner.off').waitFor();
    assert(/of 7/.test(await count()), `a missed card comes back: ${await count()}`);

    // Undo puts the card, the count and the queue back.
    await page.getByRole('button', { name: 'More for this card' }).click();
    await page.getByRole('menuitem', { name: /Undo the last answer/ }).click();
    await page.locator('#answer').waitFor();
    assert((await page.locator('.question').innerText()) === first, 'the same card is asked again');
    assert(/1 of 6/.test(await count()), `the count is back: ${await count()}`);

    // Wrong again, then saved with a reason and a note.
    await page.locator('#answer').fill('something else');
    await page.locator('[data-tour=act]').click();
    await page.locator('.banner.off').waitFor();
    await page.getByRole('button', { name: 'Save for later' }).click();
    await page.getByRole('button', { name: /The answer may be wrong/ }).click();
    await page.getByLabel('A note to yourself').fill('check the gender');
    await shot('save-sheet');
    await button(page, 'Save').click();
    await page.getByRole('button', { name: /Saved for later\. Change or remove/ }).waitFor();
    for (let i = 0; i < 9 && !(await page.getByText('Review complete').isVisible()); i++) {
      await page.locator('[data-tour=act]').click();
      await page.waitForTimeout(150);
      if (await page.getByText('Review complete').isVisible()) break;
      const q = await page.locator('.question').innerText();
      const card = WORDS.find((w) => q.includes(w.front));
      await page.locator('#answer').fill(card.back);
      await page.locator('[data-tour=act]').click();
      await page.locator('.banner').waitFor();
    }
    await page.getByText('1 card saved for later').waitFor();
    await shot('lesson-end');
    await button(page, 'Look at them now').click();
    await page.getByRole('heading', { name: 'Saved for later' }).waitFor();
    await page.locator('.item .head').click();
    await page.getByText('check the gender').waitFor();
    await shot('saved');
    await button(page, 'Done, clear it').click();
    await page.getByText('Nothing saved here').waitFor();
    await button(page, 'Undo').click();
    await page.locator('.item').waitFor();
    await button(page, 'Back').click();

    // The slip was kept and sorted.
    await page.getByRole('button', { name: /^Practice/ }).click();
    await page.getByRole('button', { name: /Language tools/ }).click();
    await shot('language-tools');
    await page.getByRole('button', { name: /Common mistakes/ }).click();
    await page.getByText('Another word').waitFor();
    await button(page, 'Back').click();
    await page.getByRole('button', { name: /Easily confused/ }).click();
    await page.getByText('perro').first().waitFor();
    await button(page, 'Start').click();
    await page.locator('.opts button').first().click();
    await shot('drill');
    await button(page, 'Next').click();
    await button(page, 'Done').click();
    await page.getByRole('button', { name: /Genders/ }).click();
    await button(page, 'Start').click();
    await page.locator('.opts button').first().waitFor();
    await button(page, 'Back').click();
    await button(page, 'Back').click();
    await page.getByRole('button', { name: /Words and grammar/ }).click();
    await page.getByText('Common words not in this deck yet').waitFor();
    await shot('words');
    await button(page, 'Back').click();

    // A text of one's own, with subtitles read as sentences.
    await page.getByRole('button', { name: /^Reader/ }).click();
    await page.locator('input[type=file][accept*=".srt"]').setInputFiles({ name: 'film.srt', mimeType: 'text/plain', buffer: Buffer.from('1\n00:00:01,000 --> 00:00:02,000\nLa casa es grande,\n\n2\n00:00:03,000 --> 00:00:04,000\npero el perro duerme.\n') });
    await page.locator('.reader-text').waitFor();
    assert((await page.locator('.reader-text .tok.new').count()) > 0 && (await page.locator('.reader-text .tok.known').count()) >= 4, 'known and new words are told apart');
    await shot('reader');
    await page.locator('.reader-text .tok.new').first().click();
    await page.getByRole('dialog').waitFor();
    await shot('reader-lookup');
    await page.keyboard.press('Escape');
    await button(page, 'Back').click();
    await button(page, 'Back').click();
    await page.getByRole('button', { name: /^Listening/ }).click();
    await page.getByRole('button', { name: /Hands-free/ }).click();
    await page.locator('.ear').waitFor();
    await shot('listening');
    await button(page, 'Back').click();
    await button(page, 'Back').click();
    await page.getByRole('button', { name: /^Speaking/ }).click();
    await page.getByRole('button', { name: 'Hear it' }).waitFor();
    await shot('speaking');
  },
};
