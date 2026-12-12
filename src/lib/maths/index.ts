// Maths in card text, drawn with KaTeX. Anki writes maths as \( … \) inline
// and \[ … \] on its own line (MathJax), and older decks as [$] … [/$] and
// [$$] … [/$$] (LaTeX). All four are found and drawn; anything KaTeX can't
// read is shown as the original text in a muted colour instead of failing.
import katex from 'katex';
import './katex.css';
export { hasMath, splitMath, mathAsText, type MathPiece } from './split';

const cache = new Map<string, string>();

/** KaTeX's HTML for one piece of maths. Its output escapes the source, and links and commands that fetch are off. */
export function renderMath(tex: string, display: boolean): string {
  const key = (display ? 'D' : 'I') + tex;
  let html = cache.get(key);
  if (html === undefined) {
    html = katex.renderToString(tex, { displayMode: display, throwOnError: false, errorColor: 'var(--muted)', trust: false, strict: 'ignore', output: 'htmlAndMathml' });
    if (cache.size > 500) cache.clear();
    cache.set(key, html);
  }
  return html;
}

