// Accessibility: every main screen checked with axe (names, roles, contrast,
// focus), light and dark.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { button, deckFile, fresh, importDeck, past } from './kit.mjs';
import { CARDS } from './exercises.mjs';

const axe = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

export default {
  name: 'Accessibility of every screen, light and dark',
  async run({ browser, url }) {
    const bad = new Map();
    for (const dark of [false, true]) {
      const page = await fresh(browser, url, { dark });
      const look = async (screen) => {
        await page.waitForTimeout(250);
        await page.evaluate(axe);
        const r = await page.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'], rules: { 'aria-allowed-role': { enabled: true } } }));
        for (const v of r.violations) for (const n of v.nodes) {
          const key = `${v.id}: ${n.html.replace(/="[^"]*\d[^"]*"/g, '').slice(0, 120)}`;
          if (!bad.has(key)) bad.set(key, `${screen}${dark ? ' (dark)' : ''} · ${v.id} · ${n.html.slice(0, 160)} · ${(n.any[0]?.message ?? n.all[0]?.message ?? '').slice(0, 170)}`);
        }
      };
      await look('library');
      await importDeck(page, deckFile('Spanish', CARDS.map((c) => (c.task.kind === 'spot' ? { ...c, task: undefined } : c)).concat([{ front: 'la casa', back: 'the house' }, { front: 'pero', back: 'but' }, { front: 'perro', back: 'dog' }]), { stage: 5, lessonSize: 30, options: { subject: 'languages', look: { align: 'center', font: 'display', size: 'm', lang: 'es-ES', langBack: 'en-GB', speak: 'off', pictures: 'center', rtl: false, hintExtra: false } } }));
      await past(page);
      await look('deck');
      await page.getByRole('button', { name: /^Review/ }).click();
      for (let i = 0; i < 15; i++) {
        await page.locator('.task, #answer').first().waitFor();
        await look(`question ${i}: ${(await page.locator('.question').first().innerText().catch(() => '')).slice(0, 30)}`);
        await page.getByRole('button', { name: 'More for this card' }).click();
        const skip = page.getByRole('menuitem', { name: /Skip for today/ });
        if (i === 0) await look('card menu');
        await skip.click();
        if (await page.getByText('Review complete').isVisible().catch(() => false)) break;
      }
      await look('end of review');
      await page.locator('[data-tour=act], button[aria-label="Close lesson"]').last().click();
      const panel = async (open, name) => {
        await open();
        await past(page);
        await look(name);
      };
      await panel(() => page.getByRole('button', { name: 'Statistics' }).click(), 'statistics');
      await page.getByRole('button', { name: /Back/ }).first().click();
      await panel(() => page.getByRole('button', { name: 'Cards', exact: true }).click(), 'cards');
      await panel(() => button(page, 'Add a card').click(), 'card editor');
      await page.getByRole('combobox', { name: /Exercise/ }).selectOption('value');
      await look('exercise editor');
      await button(page, 'Cancel').click();
      await page.getByRole('button', { name: 'Back to lessons' }).click();
      await panel(() => page.getByRole('button', { name: /Deck options/ }).click(), 'deck options');
      await panel(() => page.getByRole('button', { name: /exercises and settings/ }).click(), 'subject');
      await button(page, 'Back').click();
      await page.getByRole('button', { name: /Back/ }).first().click();
      await panel(() => page.getByRole('button', { name: /^Practice/ }).click(), 'practice');
      await panel(() => page.getByRole('button', { name: /Language tools/ }).click(), 'language tools');
      for (const t of ['Reader', 'Listening', 'Speaking', 'Conversation', 'Common mistakes', 'Easily confused', 'Genders', 'Words and grammar']) {
        await panel(() => page.getByRole('button', { name: new RegExp(`^${t}`) }).click(), t);
        await button(page, 'Back').click();
      }
      await button(page, 'Back').click();
      await page.getByRole('button', { name: /Back/ }).first().click();
      await page.getByRole('button', { name: 'Settings' }).click();
      await page.getByLabel('Service').selectOption('openrouter');
      await page.getByRole('button', { name: /^Model for quick jobs/ }).click();
      await look('settings');
      await page.context().close();
    }
    if (bad.size) throw new Error(`${bad.size} problems\n${[...bad.values()].join('\n')}`);
  },
};
