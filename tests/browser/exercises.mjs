// Every subject exercise, answered right (and some wrong) as a learner would.
import { assert, button, deckFile, importDeck, past } from './kit.mjs';

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
export const CARDS = [
  { front: 'Speed after {t} s at {a} m/s²?', back: '12 m/s', task: { kind: 'value', value: 'a*t', unit: 'm/s', vars: { a: { from: 3, to: 3 }, t: { from: 4, to: 4 } }, steps: ['v = a t', 'v = {a} × {t}', 'v = {=a*t} m/s'] } },
  { front: 'Mitosis', back: 'Prophase → Metaphase → Anaphase', task: { kind: 'order', items: ['Prophase', 'Metaphase', 'Anaphase'] } },
  { front: 'Which class?', back: 'Mammals: whale; Birds: owl', task: { kind: 'sort', groups: [{ name: 'Mammals', items: ['whale', 'bat'] }, { name: 'Birds', items: ['owl'] }] } },
  { front: 'Causes', back: 'see pairs', task: { kind: 'match', pairs: [['Drought', 'Famine'], ['Tariff', 'Trade war']] } },
  { front: 'Burning hydrogen', back: '2H2 + O2 → 2H2O', task: { kind: 'equation', equation: '2H2 + O2 -> 2H2O' } },
  { front: 'Tap the nucleus', back: 'the middle', qmedia: ['cell.png'], task: { kind: 'spot', image: 'cell.png', x: 0.5, y: 0.5, r: 0.1 } },
  { front: 'First World War begins', back: '1914', task: { kind: 'timeline', year: 1914, events: [{ name: 'Titanic sinks', year: 1912 }, { name: 'Russian Revolution', year: 1917 }] } },
  { front: 'Where is Brazil?', back: 'Brazil', task: { kind: 'map', country: 'Brazil' } },
  { front: 'hablar', back: 'hablo, hablas', task: { kind: 'table', cols: ['present'], rows: [{ name: 'yo', cells: ['hablo'] }, { name: 'vosotros', cells: ['habláis'] }] } },
  { front: 'ship or sheep', back: 'ship', task: { kind: 'pair', words: ['ship', 'sheep'] } },
  { front: 'What does it print?', back: '4', task: { kind: 'code', lang: 'python', code: 'x = 2\nprint(x * 2)', ask: 'output', output: '4' } },
  { front: 'Print the numbers', back: 'console.log(i)', task: { kind: 'code', lang: 'javascript', code: 'for (let i = 0; i < 2; i++) {\n  console.log(i);\n}', ask: 'line', line: 1 } },
  { front: 'Print hello', back: 'print("hello")', task: { kind: 'code', lang: 'python', code: 'print("hello")', ask: 'write', output: 'hello' } },
  { front: 'Name the note', back: 'E', task: { kind: 'notes', abc: 'E', ask: 'note' } },
  { front: 'Name the interval', back: 'Perfect fifth', task: { kind: 'notes', abc: 'C G', ask: 'interval' } },
  { front: 'Why did Rome fall?', back: 'many reasons', task: { kind: 'points', points: ['Weak emperors', 'Invasions', 'Debt', 'Plague'] } },
  { front: 'Opening line', back: 'To be or not to be', task: { kind: 'quote', text: 'To be or not to be' } },
  { front: 'Two trials', back: 'compared', task: { kind: 'compare', a: 'Murder', b: 'Manslaughter', aspects: [{ aspect: 'Intent', a: 'yes', b: 'no' }] } },
];

const type = (page, label, text) => page.getByLabel(label, { exact: false }).first().fill(text);
/** How to answer each card, by its position. */
const ANSWERS = [
  async (p) => type(p, 'Your answer, with its unit', '43.2 km/h'),
  async (p) => { for (const s of ['Prophase', 'Metaphase', 'Anaphase']) await button(p, s).click(); },
  async (p) => { for (const [k, g] of [['whale', 'Mammals'], ['bat', 'Mammals'], ['owl', 'Birds']]) await p.getByRole('group', { name: k }).getByRole('button', { name: g }).click(); },
  async (p) => { await button(p, 'Famine').click(); await button(p, 'Trade war').click(); },
  async (p) => { const n = p.locator('.eq input'); await n.nth(0).fill('2'); await n.nth(2).fill('2'); },
  async (p) => { await p.locator('.spot').waitFor(); await p.locator('.spot').click(); },
  async (p) => p.locator('.year input').fill('1916'),
  async (p) => { const path = p.locator('.map path[role=button]'); await path.first().waitFor(); await page_country(p, 'Brazil'); },
  async (p) => { await p.locator('input.cell').nth(0).fill('hablo'); await p.locator('input.cell').nth(1).fill('hablais'); },
  async (p) => p.locator('.two button').first().click(),
  async (p) => type(p, 'What does it print?', '4'),
  async (p) => type(p, 'The missing line', 'console.log(i)'),
  async (p) => type(p, 'Your code', 'for w in ["hello"]:\n    print(w)'),
  async (p) => p.getByRole('radio', { name: 'E', exact: true }).click(),
  async (p) => p.getByRole('radio', { name: 'Perfect fifth' }).click(),
  async (p) => { await type(p, 'in your own words', 'Weak leaders and invasions'); await button(p, 'Show the points').click(); for (const x of ['Weak emperors', 'Invasions', 'Debt']) await p.getByLabel(x).check(); },
  async (p) => { for (const [i, w] of ['To', 'be', 'or', 'not', 'to', 'be'].entries()) await p.locator('input.gap').nth(i).fill(w); },
  async (p) => { await button(p, 'Show the points').click(); await p.locator('.tick input').first().check(); },
];
async function page_country(p, name) {
  // The path of a country is found by its place in the app's own list.
  await p.evaluate((n) => { window.__want = n; }, name);
  const box = await p.locator('.map svg').boundingBox();
  // Brazil, about 10° S 52° W, on a plate that shows 20..450 of 500.
  const [x, y] = [((-52 + 180) / 360) * 1000, ((90 + 10) / 180) * 500];
  await p.mouse.click(box.x + (x / 1000) * box.width, box.y + ((y - 20) / 430) * box.height);
}

export default {
  name: 'Subject exercises',
  async run({ page, shot }) {
    await importDeck(page, deckFile('Exercises', CARDS, { stage: 5, lessonSize: 20, media: { 'cell.png': png }, options: { subject: 'general' } }));
    await past(page);
    await page.getByRole('button', { name: /^Review/ }).click();
    await past(page);
    const seen = [];
    for (let n = 0; n < CARDS.length; n++) {
      // Reviews come in sittings; begin the next one when one ends.
      if (await page.getByText('Review complete').isVisible().catch(() => false)) {
        await page.locator('[data-tour=act]').click();
        await page.getByRole('button', { name: /^Review/ }).click();
      }
      await page.locator('.task').waitFor();
      const id = await page.evaluate(() => document.querySelector('.task')?.innerText ?? '');
      const head = (await page.locator('.question').first().innerText().catch(() => '')).trim();
      let i = CARDS.findIndex((c, k) => !seen.includes(k) && head && (c.front === head || head.startsWith(c.front.split('{')[0]) && c.front.includes('{')));
      if (i < 0) i = CARDS.findIndex((c, k) => !seen.includes(k) && c.task.kind === 'pair');
      assert(i >= 0, `unknown card: ${head} / ${id}`);
      seen.push(i);
      const kind = CARDS[i].task.kind;
      await ANSWERS[i](page);
      await shot(`task-${String(i).padStart(2, '0')}-${kind}`);
      await page.locator('[data-tour=act]').click();
      await page.locator('.banner').waitFor({ timeout: 15_000 });
      const said = await page.locator('.banner strong').innerText();
      // The word pair is a guess here, so only that one may be wrong.
      if (kind !== 'pair') assert(/correct|nearly/i.test(said), `${kind} was marked "${said}": ${await page.locator('.banner').innerText()}`);
      if (kind === 'code' && CARDS[i].task.ask !== 'write') {
        await button(page, 'Run the code').click();
        await page.getByText('It printed').waitFor({ timeout: 15_000 });
        const out = await page.locator('.out pre').first().innerText();
        assert(out.trim() === (CARDS[i].task.output ?? "0\n1"), `ran: ${await page.locator(".out").allInnerTexts()}`);
      }
      await shot(`task-${String(i).padStart(2, '0')}-${kind}-done`);
      await page.locator('[data-tour=act]').click();
    }
    // The word pair was a guess; a wrong one comes back until it is right.
    for (let i = 0; i < 6 && !(await page.getByText('Review complete').isVisible()); i++) {
      await page.locator('.two button').first().click();
      await page.locator('[data-tour=act]').click();
      await page.locator('.banner').waitFor();
      await page.locator('[data-tour=act]').click();
      await page.waitForTimeout(150);
    }
    await page.getByText('Review complete').waitFor();
  },
};
