// Finding maths in card text, without drawing it (no KaTeX here, so speech and
// matching can use it cheaply). Anki's four forms: \( … \), \[ … \], [$] … [/$], [$$] … [/$$].
export type MathPiece = { text: string } | { tex: string; display: boolean; src: string };

const PATTERN = /\\\((.+?)\\\)|\\\[([\s\S]+?)\\\]|\[\$\$\]([\s\S]+?)\[\/\$\$\]|\[\$\]([\s\S]+?)\[\/\$\]/g;

/** Whether a text holds any maths. */
export const hasMath = (s: string) => s.includes('\\(') || s.includes('\\[') || s.includes('[$');

/** The text split into plain parts and maths. */
export function splitMath(s: string): MathPiece[] {
  if (!hasMath(s)) return [{ text: s }];
  const out: MathPiece[] = [];
  let at = 0;
  for (const m of s.matchAll(PATTERN)) {
    if (m.index! > at) out.push({ text: s.slice(at, m.index) });
    const display = m[2] !== undefined || m[3] !== undefined;
    out.push({ tex: (m[1] ?? m[2] ?? m[3] ?? m[4]).trim(), display, src: m[0] });
    at = m.index! + m[0].length;
  }
  if (at < s.length) out.push({ text: s.slice(at) });
  return out;
}

/** The text with maths written out as their source, for reading aloud and matching answers. */
export const mathAsText = (s: string) => splitMath(s).map((p) => ('text' in p ? p.text : p.tex)).join('');
