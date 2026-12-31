// Pinyin and its tones: colours by syllable, numbers turned into marks, and
// the tone pairs of two-syllable words.

export type Tone = 1 | 2 | 3 | 4 | 5;
const MARKS: Record<string, [string, Tone]> = {};
for (const [v, forms] of Object.entries({ a: 'āáǎà', e: 'ēéěè', i: 'īíǐì', o: 'ōóǒò', u: 'ūúǔù', ü: 'ǖǘǚǜ' })) [...forms].forEach((c, i) => (MARKS[c] = [v, (i + 1) as Tone]));
const INITIAL = '(?:zh|ch|sh|[bpmfdtnlgkhjqxrzcsyw])?';
const FINAL = '(?:iang|iong|uang|ueng|ang|eng|ing|ong|iao|ian|uai|uan|üan|ai|ei|ao|ou|an|en|in|un|ün|ia|ie|iu|ua|uo|ui|üe|ue|er|a|o|e|i|u|ü)';
const SYLLABLE = new RegExp(`${INITIAL}${FINAL}(?:r(?![aeiouü]))?(?![\\u0300-\\u036f])`, 'iy');

const plain = (s: string) => [...s].map((c) => (MARKS[c.toLowerCase()] ? MARKS[c.toLowerCase()][0] : c)).join('');
export const toneOf = (syllable: string): Tone => {
  for (const c of syllable.toLowerCase()) if (MARKS[c]) return MARKS[c][1];
  return 5;
};

/** Text cut into syllables with their tones and the marks between them; null when it holds no pinyin. */
export function syllables(text: string): { t: string; tone: Tone | 0 }[] | null {
  const s = text.normalize('NFC');
  if (!/[āáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜ]/i.test(s)) return null;
  const flat = plain(s);
  const out: { t: string; tone: Tone | 0 }[] = [];
  let i = 0;
  let loose = '';
  while (i < s.length) {
    SYLLABLE.lastIndex = i;
    let m = /[a-zü]/i.test(flat[i]) ? SYLLABLE.exec(flat) : null;
    if (m && m[0]) {
      let len = m[0].length;
      // "nán" + "e" but "ná" + "ne": a consonant before a vowel starts the next syllable.
      while (len > 1 && /[ngr]/i.test(flat[i + len - 1]) && /[aeiouü]/i.test(flat[i + len] ?? '') && /[aeiouü]/i.test(flat.slice(i, i + len - 1))) len--;
      const t = s.slice(i, i + len);
      // Two marks in one syllable: cut before the second.
      const marks = [...t].map((c, k) => (MARKS[c.toLowerCase()] ? k : -1)).filter((k) => k >= 0);
      const cut = marks.length > 1 ? t.slice(0, marks[1]) : t;
      if (loose) out.push({ t: loose, tone: 0 });
      loose = '';
      out.push({ t: cut, tone: toneOf(cut) });
      i += cut.length;
    } else {
      loose += s[i++];
    }
  }
  if (loose) out.push({ t: loose, tone: 0 });
  return out;
}

/** "ni3 hao3" as "nǐ hǎo" (the form dictionaries use). */
export function withMarks(text: string): string {
  return text.replace(/([a-zü:]+)([1-5])/gi, (_, raw: string, n: string) => {
    const s = raw.replace(/u:|v/g, 'ü').replace(/U:|V/g, 'Ü');
    const tone = Number(n);
    if (tone === 5) return s;
    const low = s.toLowerCase();
    let at = low.search(/[ae]/);
    if (at < 0) at = low.indexOf('ou');
    if (at < 0) at = Math.max(...[...'iouü'].map((v) => low.lastIndexOf(v)));
    if (at < 0) return s;
    const mark = Object.entries(MARKS).find(([, [v, x]]) => v === low[at] && x === tone)?.[0] ?? s[at];
    return s.slice(0, at) + (s[at] === low[at] ? mark : mark.toUpperCase()) + s.slice(at + 1);
  });
}

/** The tones of a word of two syllables, for the tone-pair drill: "3-4". */
export function tonePair(text: string): string | null {
  const s = syllables(withMarks(text))?.filter((x) => x.tone);
  return s?.length === 2 ? `${s[0].tone}-${s[1].tone}` : null;
}
