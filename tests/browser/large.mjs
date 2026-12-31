// A deck of 30,000 cards: it comes in, opens, searches and is studied without long waits.
import { assert, deckFile, importDeck, past } from './kit.mjs';

const N = Number(process.env.CARDS ?? 30_000);
export default {
  name: `A deck of ${N.toLocaleString('en')} cards`,
  async run({ page }) {
    const syll = ['ka', 'ri', 'mo', 'te', 'su', 'na', 'lo', 'vi', 'pe', 'du', 'ga', 'fe'];
    const word = (i) => Array.from({ length: 4 }, (_, k) => syll[Math.floor(i / 12 ** k) % 12]).join('') + (i % 7 ? '' : 's');
    const notes = Array.from({ length: N }, (_, i) => ({ front: word(i), back: `meaning ${i}`, extra: i % 3 ? '' : `An example with ${word(i)} in it.`, labels: [`set${i % 50}`] }));
    const file = deckFile('Large', notes, { stage: 4, options: { subject: 'languages', look: { align: 'center', font: 'display', size: 'm', lang: 'es-ES', langBack: 'en-GB', speak: 'off', pictures: 'center', rtl: false, hintExtra: false } } });
    const times = {};
    const time = async (what, limit, fn) => {
      const began = Date.now();
      await fn();
      times[what] = Date.now() - began;
      assert(times[what] <= limit, `${what} took ${times[what]} ms, more than ${limit}`);
    };
    await time('import and open', 60_000, () => importDeck(page, file));
    await past(page);
    await time('start a review', 6_000, async () => {
      await page.getByRole('button', { name: /^Review/ }).click();
      await page.locator('#answer').waitFor();
    });
    await time('mark an answer', 2_500, async () => {
      await page.locator('#answer').fill('meaning');
      await page.locator('[data-tour=act]').click();
      await page.locator('.banner').waitFor();
    });
    await time('next card', 2_500, async () => {
      await page.locator('[data-tour=act]').click();
      await page.locator('#answer:not([readonly])').waitFor();
    });
    await page.getByRole('button', { name: 'Close lesson' }).click();
    await time('open Cards', 8_000, async () => {
      await page.getByRole('button', { name: 'Cards', exact: true }).click();
      await page.getByPlaceholder('Search cards').waitFor();
    });
    await time('search', 5_000, async () => {
      await page.getByPlaceholder('Search cards').fill('meaning 29');
      await page.getByText('meaning 29', { exact: true }).first().waitFor();
    });
    await page.getByRole('button', { name: 'Back to lessons' }).click();
    await time('statistics', 10_000, async () => {
      await page.getByRole('button', { name: 'Statistics' }).click();
      await page.locator('h1').first().waitFor();
      await page.waitForTimeout(100);
    });
    await page.getByRole('button', { name: /Back/ }).first().click();
    await page.getByRole('button', { name: /^Practice/ }).click();
    await page.getByRole('button', { name: /Language tools/ }).click();
    await time('words that look alike', 10_000, async () => {
      await page.getByRole('button', { name: /Easily confused/ }).click();
      await page.locator('.duo').first().waitFor();
    });
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await time('words and grammar', 10_000, async () => {
      await page.getByRole('button', { name: /Words and grammar/ }).click();
      await page.getByText('Everyday speech', { exact: true }).waitFor();
    });
    console.log('  ' + Object.entries(times).map(([k, v]) => `${k} ${(v / 1000).toFixed(1)} s`).join(' · '));
  },
};
