// Runs the browser tests against the one-file build:
//
//   npm run build:single && npm run test:browser [name…]
//
// Needs Google Chrome or Chromium (or CHROME=/path). Pictures of each step
// are kept in tests/browser/shots when SHOTS=1.
import { mkdirSync, readdirSync } from 'node:fs';
import { fresh, openChrome, serveAi, servePage } from './kit.mjs';

const dir = new URL('.', import.meta.url);
const only = process.argv.slice(2);
const files = readdirSync(dir).filter((f) => f.endsWith('.mjs') && !['kit.mjs', 'run.mjs'].includes(f) && (!only.length || only.some((o) => f.includes(o))));
const site = await servePage();
const ai = await serveAi();
const browser = await openChrome();
let failed = 0;
for (const f of files) {
  const test = (await import(new URL(f, dir))).default;
  const began = Date.now();
  let page;
  try {
    page = await fresh(browser, site.url, test.window);
    const shot = async (name) => {
      if (!process.env.SHOTS) return;
      mkdirSync(new URL('shots/', dir), { recursive: true });
      await page.screenshot({ path: new URL(`shots/${name}.png`, dir).pathname });
    };
    await test.run({ page, shot, ai, browser, url: site.url });
    if (page.errors.length) throw new Error(`errors on the page:\n${page.errors.join('\n').slice(0, 1500)}`);
    console.log(`✓ ${test.name} (${((Date.now() - began) / 1000).toFixed(1)} s)`);
  } catch (e) {
    failed++;
    console.log(`✗ ${test.name}\n  ${String(e.message ?? e).split('\n').slice(0, 60).join('\n  ')}`);
    if (page?.errors.length) console.log('  page errors: ' + page.errors.join('\n').slice(0, 1200));
    await page?.screenshot({ path: '/tmp/ankhwiz-failed.png' }).catch(() => {});
  }
  await page?.context().close();
}
await browser.close();
site.close();
ai.close();
process.exit(failed ? 1 : 0);
