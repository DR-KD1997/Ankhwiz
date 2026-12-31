// Colours for code: enough to read it by (words of the language, strings,
// numbers, comments), for the languages people make cards about.

const WORDS: Record<string, string> = {
  python: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield print len range',
  javascript: 'async await break case catch class const continue default delete do else export extends false finally for from function if import in instanceof let new null of return static super switch this throw true try typeof undefined var void while yield interface type enum',
  sql: 'select from where join left right inner outer on group by order having limit insert into values update set delete create table drop alter and or not null is in like between as distinct union all primary key',
  rust: 'as async await break const continue else enum extern false fn for if impl in let loop match mod move mut pub ref return self static struct super trait true type use where while',
  java: 'abstract boolean break byte case catch char class const continue default do double else enum extends false final finally float for if implements import int interface long new null package private protected public return short static super switch this throw throws true try void while include struct unsigned using namespace string bool auto',
  bash: 'if then else elif fi for while do done case esac function in echo cd export local return exit',
};
const SAME: Record<string, string> = { js: 'javascript', ts: 'javascript', typescript: 'javascript', jsx: 'javascript', py: 'python', c: 'java', cpp: 'java', 'c++': 'java', 'c#': 'java', kotlin: 'java', go: 'java', sh: 'bash', shell: 'bash' };

export type Kind = 'word' | 'text' | 'number' | 'note' | '';
export function highlight(code: string, lang: string): { t: string; k: Kind }[] {
  const l = SAME[lang.toLowerCase()] ?? lang.toLowerCase();
  const words = new Set((WORDS[l] ?? WORDS.python + ' ' + WORDS.javascript).split(' '));
  const hash = l === 'python' || l === 'bash' || !WORDS[l];
  const re = new RegExp(
    [hash ? '(#[^\\n]*)' : l === 'sql' ? '(--[^\\n]*)' : '(//[^\\n]*|/\\*[\\s\\S]*?\\*/)', '("""[\\s\\S]*?"""|"(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'|`(?:\\\\.|[^`\\\\])*`)', '(\\b\\d+(?:\\.\\d+)?\\b)', '([A-Za-z_]\\w*)'].join('|'),
    'g',
  );
  const out: { t: string; k: Kind }[] = [];
  let at = 0;
  for (const m of code.matchAll(re)) {
    if (m.index! > at) out.push({ t: code.slice(at, m.index), k: '' });
    const w = l === 'sql' ? m[4]?.toLowerCase() : m[4];
    out.push({ t: m[0], k: m[1] ? 'note' : m[2] ? 'text' : m[3] ? 'number' : words.has(w!) ? 'word' : '' });
    at = m.index! + m[0].length;
  }
  if (at < code.length) out.push({ t: code.slice(at), k: '' });
  return out;
}
