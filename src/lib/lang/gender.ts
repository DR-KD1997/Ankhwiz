// The gender a noun's article shows: der, la, il… Used to colour nouns and to
// tell a wrong article from a wrong word.

export type Gender = 'm' | 'f' | 'n' | 'c';
const ARTICLES: Record<string, Record<string, Gender>> = {
  de: { der: 'm', die: 'f', das: 'n', ein: 'm', eine: 'f' },
  es: { el: 'm', la: 'f', los: 'm', las: 'f', un: 'm', una: 'f', unos: 'm', unas: 'f' },
  fr: { le: 'm', la: 'f', un: 'm', une: 'f' },
  it: { il: 'm', lo: 'm', la: 'f', gli: 'm', i: 'm', le: 'f', un: 'm', uno: 'm', una: 'f' },
  pt: { o: 'm', a: 'f', os: 'm', as: 'f', um: 'm', uma: 'f' },
  nl: { de: 'c', het: 'n' },
};
const base = (lang: string) => lang.slice(0, 2).toLowerCase();
export const hasGenders = (lang: string) => base(lang) in ARTICLES;

/** The article at the front of a short noun phrase and the gender it shows; "(m)" or "(f)" after a word counts too. */
export function genderOf(text: string, lang: string): { gender: Gender; article: string } | null {
  const list = ARTICLES[base(lang)];
  const s = text.trim();
  if (!list || s.split(/\s+/).length > 4) return null;
  const tag = /\((m|f|n)\.?\)\s*$/i.exec(s);
  if (tag) return { gender: tag[1].toLowerCase() as Gender, article: '' };
  const m = /^(\p{L}+)\s+\p{L}/u.exec(s);
  const g = m && list[m[1].toLowerCase()];
  return g ? { gender: g, article: m![1] } : null;
}

/** All forms of an article in one language, to compare phrases without it. */
export function withoutArticle(text: string, lang: string): string {
  const list = ARTICLES[base(lang)] ?? { the: 'c', a: 'c', an: 'c' };
  const m = /^(\p{L}+)\s+(.+)$/u.exec(text.trim());
  return m && m[1].toLowerCase() in list ? m[2] : text.trim();
}
export const articleOf = (text: string, lang: string): string => {
  const bare = withoutArticle(text, lang);
  return bare === text.trim() ? '' : text.trim().slice(0, -bare.length).trim().toLowerCase();
};
