// Running a card's code, on the device, when the learner presses Run. The
// code gets a sealed page of its own (no address, so no access to decks,
// keys or storage, and no network) and a worker inside it that is stopped
// after a few seconds. Python runs in MicroPython, carried by the app.

import { t } from '../i18n';

export interface Ran {
  output: string;
  error: string;
}
export const canRun = (lang: string) => /^(python|py|javascript|js|typescript|ts)$/i.test(lang);

const LIMIT = 6000;
const WORKER_JS = `
const send = (out, err) => postMessage({ out, err });
let out = '';
const add = (s) => { if (out.length < 20000) out += s + '\\n'; };
self.onmessage = async (e) => {
  const { code, python, wasm } = e.data;
  try {
    if (python) {
      // The module, as an ordinary script: a sealed page may not import modules. It leaves its loader on the worker.
      (0, eval)(python);
      const mp = await self.loadMicroPython({ url: URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' })), stdout: add, stderr: add });
      mp.runPython(code);
    } else {
      const show = (x) => typeof x === 'string' ? x : (() => { try { return JSON.stringify(x, (_, v) => v === undefined ? 'undefined' : typeof v === 'function' ? String(v) : v).replace(/^"undefined"$/, 'undefined'); } catch { return String(x); } })();
      const log = (...a) => add(a.map(show).join(' '));
      const console = { log, info: log, warn: log, error: log };
      await new (Object.getPrototypeOf(async function () {}).constructor)('console', code)(console);
    }
    send(out, '');
  } catch (x) {
    send(out, String((x && x.message) || x));
  }
};`;

/** The sealed page: it starts the worker, passes the work in and the result out. */
const PAGE = `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' 'wasm-unsafe-eval' blob:; worker-src blob:; connect-src blob:">
<script>
let w;
onmessage = (e) => {
  if (e.source !== parent) return;
  w = new Worker(URL.createObjectURL(new Blob([e.data.worker], { type: 'text/javascript' })));
  w.onmessage = (m) => parent.postMessage(m.data, '*');
  w.onerror = (m) => parent.postMessage({ out: '', err: m.message || 'The code could not be run.' }, '*');
  w.postMessage(e.data.job);
};
<\/script>`;

let pythonParts: Promise<{ python: string; wasm: ArrayBuffer }> | null = null;
async function python(): Promise<{ python: string; wasm: ArrayBuffer }> {
  pythonParts ??= (async () => {
    const [js, wasm] = await Promise.all([
      import('@micropython/micropython-webassembly-pyscript/micropython.mjs?raw'),
      import('@micropython/micropython-webassembly-pyscript/micropython.wasm?url'),
    ]);
    const url = wasm.default as string;
    const m = /^data:[^,]*;base64,(.*)$/s.exec(url);
    const bytes = m ? Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0)).buffer : await (await fetch(url)).arrayBuffer();
    const script = (js.default as string)
      .replace(/import\.meta\.url/g, '"about:blank"')
      .replace(/export default \w+;?/, '')
      .replace(/export (async )?function/g, '$1function')
      .replace(/export\s*\{[^}]*\};?/g, '');
    return { python: script, wasm: bytes as ArrayBuffer };
  })();
  return pythonParts;
}

export async function runCode(code: string, lang: string): Promise<Ran> {
  let job: Record<string, unknown>;
  try {
    job = { code: /^(ts|typescript)$/i.test(lang) ? code.replace(/:\s*(string|number|boolean|any)(\[\])?(?=\s*[,)=;{])/g, '') : code, ...(/^py/i.test(lang) ? await python() : {}) };
  } catch {
    return { output: '', error: t('The code could not be run here.') };
  }
  return new Promise((resolve) => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.display = 'none';
    frame.srcdoc = PAGE;
    const done = (r: Ran) => {
      clearTimeout(timer);
      window.removeEventListener('message', hear);
      frame.remove();
      resolve(r);
    };
    const hear = (e: MessageEvent) => {
      if (e.source !== frame.contentWindow) return;
      const r = e.data as { out?: string; err?: string };
      done({ output: String(r.out ?? '').trimEnd(), error: String(r.err ?? '') });
    };
    // Python takes a moment to start the first time.
    const timer = setTimeout(() => done({ output: '', error: t('Stopped: it was still running after a few seconds.') }), LIMIT + (job.python ? 4000 : 0));
    window.addEventListener('message', hear);
    frame.onload = () => frame.contentWindow?.postMessage({ worker: WORKER_JS, job }, '*');
    document.body.append(frame);
  });
}
