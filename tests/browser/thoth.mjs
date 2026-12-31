// The AI connection with a stand-in service: choosing a model, words shown as
// they arrive, a refusal saved for later, and Thoth's suggestions.
import { assert, button, deckFile, importDeck, past } from './kit.mjs';

export default {
  name: 'Models, streamed explanations and Thoth’s checks',
  async run({ page, shot, ai }) {
    ai.mode.calls.length = 0;
    await page.getByRole('button', { name: 'Settings' }).click();
    await page.getByLabel('Service').selectOption('custom');
    // The stand-in runs on this computer; the ranking needs a service with prices, so it goes by another of its numbers.
    await page.getByLabel('Address').fill(ai.url.replace('127.0.0.1', '127.0.0.2'));
    await button(page, 'Connect and list models').click();
    await page.getByText(/Connected\. 4 models/).waitFor();
    await page.getByRole('button', { name: /^Model for quick jobs/ }).click();
    const list = page.getByRole('dialog', { name: 'Model for quick jobs' });
    await list.getByText('Best value').first().waitFor();
    const names = await list.locator('.mp-row strong').allInnerTexts();
    assert(names[0] === 'DeepSeek V4.1 Flash', `best value first: ${names}`);
    assert(names.at(-1) === 'Tiny', `models without a score are still listed: ${names}`);
    await list.locator('.mp-list').scrollIntoViewIfNeeded();
    await shot('models');
    await list.getByLabel('Search models').fill('opus');
    assert((await list.locator('.mp-row').count()) === 2, 'the search finds one model, and offers the name as typed');
    await list.getByRole('button', { name: /Claude Opus 5/ }).click();
    await page.getByText(/per 1,000 explanations/).waitFor();
    await page.getByRole('button', { name: 'Back', exact: false }).first().click();

    await importDeck(page, deckFile('Facts', [['Capital of Peru', 'Lima'], ['Capital of Chile', 'Santiago'], ['Capital of Cuba', 'Havana']].map(([front, back]) => ({ front, back })), { stage: 5 }));
    await past(page);
    // The notice about what is sent, read once.
    await page.getByRole('button', { name: /Study with Thoth/ }).click();
    await past(page);
    const agree = page.getByRole('button', { name: /understand|agree|OK|continue/i }).first();
    await agree.click();
    await page.getByRole('button', { name: /Back/ }).first().click();
    await page.getByRole('button', { name: /^Review/ }).click();

    ai.mode.picky = true;
    ai.mode.json = { 'learner\'s': { correct: false, feedback: 'No.' } };
    const wrong = async () => {
      await page.locator('#answer').fill('Paris');
      await page.locator('[data-tour=act]').click();
      await page.locator('.banner').waitFor({ timeout: 15_000 });
    };
    await wrong();
    await button(page, 'Explain this').click();
    // The first words show while the rest is still on its way.
    await page.locator('.explain .caret').waitFor();
    const early = await page.locator('.explain').innerText();
    assert(early.length < 70, `shown as it arrives: ${early}`);
    await page.getByText('because the test says so.').waitFor();
    await shot('explained');
    assert(ai.mode.calls.some((c) => c.stream && !('temperature' in c)), 'a model that refuses a setting is asked again without it');
    ai.mode.picky = false;

    ai.mode.fail = true;
    await page.locator('[data-tour=act]').click();
    await wrong();
    await button(page, 'Explain this').click();
    await page.getByText('Thoth couldn’t answer').waitFor();
    await shot('failed');
    await button(page, 'Save to explain later').click();
    await button(page, 'Save').click();
    ai.mode.fail = false;
    await page.getByRole('button', { name: 'Close lesson' }).click();
    await page.getByRole('button', { name: /Saved for later/ }).click();
    await button(page, 'Explain it').click();
    await page.getByText('because the test says so.').waitFor();

    ai.mode.json = { 'doubts one of their flashcards': { result: 'change', why: 'The old name.', answer: 'New answer' } };
    await button(page, 'Check with Thoth').click();
    await page.getByText('I would change it.').waitFor();
    await shot('check');
    await button(page, 'Use the suggested answer').click();
    await page.getByText('Card corrected').waitFor();
    await button(page, 'Undo').click();
    await page.locator('.item').waitFor();
    await button(page, 'Back').click();

    // Exercises written by Thoth are looked over before they are added.
    ai.mode.json = { 'turn plain flashcards': { tasks: [{ n: 1, task: { kind: 'map', country: 'Peru' } }, { n: 2, task: { kind: 'order', items: ['only one'] } }] } };
    await page.getByRole('button', { name: /Deck options/ }).click();
    await past(page);
    await button(page, 'Choose a subject…').click();
    await page.getByRole('radio', { name: /History and geography/ }).click();
    await shot('subject');
    await button(page, 'Write exercises').click();
    await page.getByText('1 exercise written').waitFor();
    await button(page, 'Add these exercises').last().click();
    await page.getByText('1 exercise added').waitFor();
    await page.getByText('Tap the map: 1').waitFor();
  },
};
