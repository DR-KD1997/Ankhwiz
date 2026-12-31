// The map exercise: country outlines carried by the app, and matching a
// country's name in any language the device knows.

export interface Country {
  id: string;
  name: string;
  /** An SVG path on a 1000 × 500 plate. */
  d: string;
}
export const MAP = { w: 1000, h: 500 };
let world: Promise<Country[]> | null = null;
export function countries(): Promise<Country[]> {
  world ??= import('../data/world.json').then((m) => (m.default as [string, string, string][]).map(([id, name, d]) => ({ id: String(id || name), name, d })));
  return world;
}

const key = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\bthe\b|[^\p{L}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
/** The map's shortened names, in full, and other names in use. */
const ALSO: Record<string, string> = {
  'united states': 'United States of America', usa: 'United States of America', us: 'United States of America', america: 'United States of America', uk: 'United Kingdom', 'great britain': 'United Kingdom', england: 'United Kingdom',
  'western sahara': 'W. Sahara', 'congo kinshasa': 'Dem. Rep. Congo', 'democratic republic of congo': 'Dem. Rep. Congo', drc: 'Dem. Rep. Congo', 'congo brazzaville': 'Congo', 'republic of congo': 'Congo', 'dominican republic': 'Dominican Rep.',
  'falkland islands': 'Falkland Is.', 'cote d ivoire': "Côte d'Ivoire", 'ivory coast': "Côte d'Ivoire", 'central african republic': 'Central African Rep.', 'equatorial guinea': 'Eq. Guinea', swaziland: 'eSwatini', eswatini: 'eSwatini',
  'myanmar burma': 'Myanmar', burma: 'Myanmar', 'solomon islands': 'Solomon Is.', 'czech republic': 'Czechia', 'bosnia herzegovina': 'Bosnia and Herz.', 'bosnia and herzegovina': 'Bosnia and Herz.', bosnia: 'Bosnia and Herz.',
  'north macedonia': 'Macedonia', 'south sudan': 'S. Sudan', turkiye: 'Turkey', 'east timor': 'Timor-Leste', 'timor leste': 'Timor-Leste', holland: 'Netherlands', 'palestinian territories': 'Palestine', 'cape verde': '',
};

/** Region names in a language, by plain form; built from the device's own language data. */
const byLang = new Map<string, Map<string, string>>();
function namesIn(lang: string): Map<string, string> {
  let m = byLang.get(lang);
  if (m) return m;
  byLang.set(lang, (m = new Map()));
  try {
    const own = new Intl.DisplayNames([lang], { type: 'region', fallback: 'none' });
    const en = new Intl.DisplayNames(['en'], { type: 'region', fallback: 'none' });
    for (let i = 0; i < 676; i++) {
      const code = String.fromCharCode(65 + Math.floor(i / 26), 65 + (i % 26));
      const a = own.of(code);
      const b = en.of(code);
      if (a && b) m.set(key(a), b);
    }
  } catch {
    /* only the English names then */
  }
  return m;
}

/** The map's country for a name, in English or in one of the given languages. */
export function findCountry(list: Country[], name: string, langs: string[] = []): Country | null {
  const direct = (n: string): Country | null => {
    const k = key(n);
    if (!k) return null;
    const alias = ALSO[k];
    return list.find((c) => c.name === alias || key(c.name) === k) ?? null;
  };
  const found = direct(name);
  if (found) return found;
  for (const l of langs) {
    const en = l ? namesIn(l).get(key(name)) : undefined;
    const c = en ? direct(en) : null;
    if (c) return c;
  }
  return null;
}

/** A country's name in the app's language, or as the map has it. */
export function countryName(c: Country, lang: string): string {
  for (const [local, en] of namesIn(lang)) if (key(en) === key(c.name) || ALSO[key(en)] === c.name) return local.replace(/(^|\s)\p{Ll}/gu, (x) => x.toLocaleUpperCase(lang));
  return c.name;
}

export const lonLat = (x: number, y: number) => ({ lon: (x / MAP.w) * 360 - 180, lat: 90 - (y / MAP.h) * 180 });
export const plate = (lon: number, lat: number) => ({ x: ((lon + 180) / 360) * MAP.w, y: ((90 - lat) / 180) * MAP.h });
/** Kilometres between two places. */
export function km(a: { lat: number; lon: number }, b: { lat: number; lon: number }): number {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lon - a.lon) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** The box around a path, to centre the map on it. */
export function boxOf(d: string): { x: number; y: number; w: number; h: number } {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const m of d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)) {
    x0 = Math.min(x0, +m[1]);
    x1 = Math.max(x1, +m[1]);
    y0 = Math.min(y0, +m[2]);
    y1 = Math.max(y1, +m[2]);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
