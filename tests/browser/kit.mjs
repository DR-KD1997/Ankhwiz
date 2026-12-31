// What the browser tests share: a small web server for the one-file build, a
// stand-in AI service, test decks, and a Chrome window on Ankhwiz.
import { createServer } from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { strToU8, zipSync } from 'fflate';
import { chromium } from 'playwright-core';

const PAGE = new URL('../../dist-single/index.html', import.meta.url);

export async function servePage() {
  const html = readFileSync(PAGE);
  const server = createServer((_, res) => res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${server.address().port}/`, close: () => server.close() };
}

/** An OpenAI-style service that answers from a script. `mode.fail` makes it refuse, `mode.picky` makes it reject extra settings. */
export async function serveAi() {
  const mode = { fail: false, picky: false, calls: [], json: {} };
  const server = createServer((req, res) => {
    const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' };
    if (req.method === 'OPTIONS') return res.writeHead(204, cors).end();
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      const json = (status, x) => res.writeHead(status, { ...cors, 'Content-Type': 'application/json' }).end(JSON.stringify(x));
      if (req.url.endsWith('/models'))
        return json(200, { data: [
          { id: 'anthropic/claude-opus-5', name: 'Anthropic: Claude Opus 5', pricing: { prompt: '0.000005', completion: '0.000025' } },
          { id: 'deepseek/deepseek-v4.1-flash', name: 'DeepSeek: DeepSeek V4.1 Flash', pricing: { prompt: '0.00000005', completion: '0.00000048' } },
          { id: 'google/gemini-3.7-flash', name: 'Google: Gemini 3.7 Flash', pricing: { prompt: '0.00000075', completion: '0.00000375' } },
          { id: 'test/tiny', name: 'Test: Tiny' },
        ] });
      const body = JSON.parse(raw);
      mode.calls.push(body);
      if (mode.fail) return json(503, { error: { message: 'closed for the test' } });
      if (mode.picky && ('temperature' in body || 'reasoning_effort' in body)) return json(400, { error: { message: 'Unsupported parameter' } });
      const words = 'This is the answer because the test says so.';
      if (!body.stream) {
        const all = body.messages.map((m) => m.content).join('\n');
        const key = Object.keys(mode.json).find((k) => all.includes(k));
        return json(200, { choices: [{ message: { content: key ? JSON.stringify(mode.json[key]) : words } }] });
      }
      res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream' });
      for (const w of words.split(' ')) {
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: w + ' ' } }] })}\n\n`);
        await new Promise((r) => setTimeout(r, 60));
      }
      res.end('data: [DONE]\n\n');
    });
  });
  await new Promise((r) => server.listen(0, r));
  return { url: `http://127.0.0.1:${server.address().port}/v1`, mode, close: () => server.close() };
}

const DAY = 86_400_000;
/** A deck file. `stage` puts every card at that stage, due now. */
export function deckFile(name, notes, { options = {}, stage = 0, lessonSize = 10, media = {} } = {}) {
  const ids = notes.map((_, i) => `n${i}`);
  const lessons = {};
  const lessonIds = [];
  for (let i = 0; i < ids.length; i += lessonSize) {
    const id = `l${i}`;
    lessonIds.push(id);
    lessons[id] = { id, name: `Lesson ${lessonIds.length}`, noteIds: ids.slice(i, i + lessonSize) };
  }
  const deck = {
    id: 'd-test', name, prompt: null, notes: Object.fromEntries(notes.map((n, i) => [ids[i], { id: ids[i], ...n }])), lessons, units: [{ id: 'u1', name: 'All', lessonIds }], lessonSize, strictAccents: false, created: Date.now(),
    options: { newLessonsPerDay: 2, reviewCap: 200, retention: 0.9, bothWays: false, maxInterval: 36500, stageDays: [2, 2, 2], look: { align: 'center', font: 'display', size: 'm', lang: '', speak: 'off', pictures: 'center', rtl: false, hintExtra: false }, ...options },
  };
  const today = Math.floor(Date.now() / DAY);
  const progress = stage ? Object.fromEntries(ids.map((id) => [id, { stage, okDays: [], demoted: false, lapses: 0, reps: 3, due: Date.now() - DAY, mem: { stability: 3, difficulty: 5, lastDay: today - 4 }, added: today - 9 }])) : null;
  const files = { 'manifest.json': strToU8(JSON.stringify({ format: 'ankh', version: 1, app: 'test', created: '', deck: name, progress: !!progress, media: Object.keys(media).length })), 'deck.json': strToU8(JSON.stringify(deck)) };
  if (progress) files['progress.json'] = strToU8(JSON.stringify(progress));
  for (const [k, v] of Object.entries(media)) files[`media/${k}`] = v;
  return { name: 'test.ankh', mimeType: 'application/octet-stream', buffer: Buffer.from(zipSync(files, { level: 1 })) };
}

export async function openChrome() {
  const at = [process.env.CHROME, '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && existsSync(p));
  if (!at) throw new Error('No Chrome found. Set CHROME to its path.');
  return chromium.launch({ executablePath: at, args: ['--no-sandbox'] });
}

/** A fresh Ankhwiz with an empty library, past the tour. Errors on the page fail the test. */
export async function fresh(browser, url, { width = 430, height = 900, dark = false } = {}) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: dark ? 'dark' : 'light', locale: 'en-GB', reducedMotion: 'reduce' });
  const page = await context.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e.stack ?? e)));
  page.setDefaultTimeout(8000);
  await page.goto(url);
  await page.getByRole('button', { name: 'Skip the tour' }).click();
  return page;
}

export async function importDeck(page, file) {
  await page.locator('input[type=file][accept*=".ankh"]').first().setInputFiles(file);
  await page.getByText(/^Added “/).waitFor({ timeout: 120_000 });
  await page.getByRole('button', { name: /learned|new|due/ }).filter({ hasText: / of | new/ }).last().click();
  await page.locator('section.path').waitFor({ timeout: 60_000 });
}
export const button = (page, name, exact = true) => page.getByRole('button', { name, exact });
/** Leave the tour's explanation of a part, when one opens. */
export async function past(page) {
  for (let i = 0; i < 8; i++) {
    const skip = page.getByRole('button', { name: /^(Skip|Skip the tour|Got it|Close the tour|Done|Not now)$/ }).first();
    if (!(await skip.isVisible().catch(() => false))) return;
    await skip.click().catch(() => {});
    await page.waitForTimeout(120);
  }
}
export const assert = (ok, what) => {
  if (!ok) throw new Error(what);
};
