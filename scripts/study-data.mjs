// Makes the study data carried by the app, from open packages:
//
//   src/lib/data/freq/<code>.txt  the 4,000 commonest words of each language, one per line, commonest
//                                 first (from most-common-words-by-language; the counts behind it are
//                                 hermitdave/FrequencyWords, OpenSubtitles 2016, CC BY-SA 4.0)
//   src/lib/data/world.json       country outlines for the map exercise (world-atlas, Natural Earth, public domain)
//
//   node scripts/study-data.mjs <folder of most-common-words-by-language's word lists>
//
// Run only to refresh the data; its results are in the repository.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { feature } from 'topojson-client';

const CODES = { afrikaans: 'af', albanian: 'sq', arabic: 'ar', bengali: 'bn', bulgarian: 'bg', catalan: 'ca', chinese: 'zh', czech: 'cs', danish: 'da', dutch: 'nl', english: 'en', esperanto: 'eo', estonian: 'et', farsi: 'fa', finnish: 'fi', french: 'fr', german: 'de', greek: 'el', hebrew: 'he', hindi: 'hi', hungarian: 'hu', indonesian: 'id', italian: 'it', japanese: 'ja', kazakh: 'kk', korean: 'ko', latvian: 'lv', lithuanian: 'lt', macedonian: 'mk', norwegian: 'nb', polish: 'pl', portuguese: 'pt', romanian: 'ro', russian: 'ru', serbian: 'sr', slovak: 'sk', slovenian: 'sl', spanish: 'es', swedish: 'sv', thai: 'th', turkish: 'tr', ukrainian: 'uk', vietnamese: 'vi' };
const from = process.argv[2];
if (from) {
  for (const f of readdirSync(from)) {
    const code = CODES[f.replace('.txt', '')];
    if (!code) continue;
    const words = [...new Set(readFileSync(`${from}/${f}`, 'utf8').split('\n').map((w) => w.trim().toLocaleLowerCase()))].filter((w) => /\p{L}/u.test(w) && !/\d/.test(w));
    writeFileSync(`src/lib/data/freq/${code}.txt`, words.slice(0, 4000).join('\n'));
  }
}

const topo = JSON.parse(readFileSync('node_modules/world-atlas/countries-110m.json', 'utf8'));
const W = 1000;
const point = ([lon, lat]) => [Math.round(((lon + 180) / 360) * W * 10) / 10, Math.round(((90 - lat) / 180) * (W / 2) * 10) / 10];
const out = [];
for (const f of feature(topo, topo.objects.countries).features) {
  if (f.properties.name === 'Antarctica') continue;
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  // A ring that crosses the 180° line is drawn whole twice, once at each edge, instead of as a line across the map.
  const draw = (ring) => {
    const pts = ring.map(point);
    let shift = 0;
    let crossed = false;
    const whole = pts.map(([x, y], i) => {
      if (i && x - pts[i - 1][0] > W / 2) (shift -= W), (crossed = true);
      else if (i && pts[i - 1][0] - x > W / 2) (shift += W), (crossed = true);
      return [Math.round((x + shift) * 10) / 10, y];
    });
    const path = (move) => 'M' + whole.map(([x, y]) => `${Math.round((x + move) * 10) / 10} ${y}`).join('L') + 'Z';
    if (!crossed) return path(0);
    const right = whole.some(([x]) => x > W);
    return path(0) + path(right ? -W : W);
  };
  const d = polys.map((p) => p.map(draw).join('')).join('');
  out.push([f.id ?? '', f.properties.name, d]);
}
writeFileSync('src/lib/data/world.json', JSON.stringify(out));
console.log(out.length, 'countries');
