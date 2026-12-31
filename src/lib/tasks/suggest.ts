// What a deck is about, and which of its cards could be asked in their
// subject's own way, worked out on the device from the cards' own text.

import type { Deck, Note } from '../core/types';
import { parseEquation, parseYear } from './mark';
import { readTask } from './text';
import type { StudyOptions, SubjectId, Task } from './types';
import { parseAnswer, parseUnit } from './value';

const plain = (s: string) => s.replace(/<[^>]+>/g, ' ').replace(/\[(sound|anki):[^\]]*\]/g, ' ').trim();

/** The subject a deck's name and cards point to, with languages first when its two sides are in two languages. */
export function guessSubject(deck: Deck): SubjectId {
  const notes = Object.values(deck.notes).slice(0, 300);
  const text = notes.map((n) => `${n.front} ${n.back}`).join('\n');
  const score: Record<SubjectId, number> = { languages: 0, maths: 0, sciences: 0, history: 0, programming: 0, music: 0, humanities: 0, general: 0 };
  const name = deck.name.toLowerCase();
  const names: [SubjectId, RegExp][] = [
    ['languages', /\b(vocab\w*|words?|spanish|french|german|italian|japanese|chinese|korean|russian|turkish|portuguese|latin|greek|english|afrikaans|zulu|xhosa|kanji|hsk|jlpt|n[1-5]|verbs?|phrases?|grammar)\b/],
    ['maths', /\b(math\w*|algebra|calculus|geometry|statistics|physics|mechanics|trigonometry)\b/],
    ['sciences', /\b(biolog\w*|chemi\w*|anatom\w*|medic\w*|geolog\w*|astronom\w*|ecolog\w*|physiolog\w*|science)\b/],
    ['history', /\b(histor\w*|geograph\w*|capitals?|countries|war|empire|dynast\w*|revolution|flags?)\b/],
    ['programming', /\b(python|javascript|typescript|java|rust|c\+\+|sql|html|css|git|linux|bash|programming|code|coding|algorithms?)\b/],
    ['music', /\b(music|chords?|intervals?|scales?|solf\w*|piano|guitar|notation)\b/],
    ['humanities', /\b(law|philosoph\w*|literature|poet\w*|legal|cases?|econom\w*|politic\w*|sociolog\w*|psycholog\w*)\b/],
  ];
  for (const [id, re] of names) if (re.test(name)) score[id] += 60;
  const share = (re: RegExp) => (100 * notes.filter((n) => re.test(`${n.front}\n${n.back}`)).length) / Math.max(1, notes.length);
  score.maths += share(/\\[([]|\\frac|\\sqrt|\b[xy]\s*[=+]|\d\s*(m\/s|km\/h|kg|N|J|Pa)\b/);
  score.sciences += share(/\b[A-Z][a-z]?\d?[A-Z]?[a-z]?\d*\s*(\+|→|->)|\b(cell|protein|enzyme|muscle|bone|nerve|acid|molecule|species|organ)\b/i);
  score.history += share(/\b(1[0-9]\d\d|20[0-2]\d|\d+ BC)\b/) * 0.7 + share(/\b(capital of|battle|treaty|king|queen|president)\b/i);
  score.programming += share(/[{};]\s*$|\b(def|function|return|const|let|import|print|SELECT)\b|=>|\(\)/m);
  score.music += share(/\b(major|minor)\b.*\b(scale|chord|third|key)\b|♯|♭|\bK:[A-G]/i);
  score.humanities += (100 * notes.filter((n) => n.back.split(/\s+/).length > 14).length) / Math.max(1, notes.length) * 0.5 + share(/\bv\.\s+[A-Z]/);
  const look = deck.options.look;
  const a = (look.lang ?? '').slice(0, 2);
  const b = (look.langBack ?? '').slice(0, 2);
  if (a && b && a !== b) score.languages += 70;
  const short = notes.filter((n) => n.front.split(/\s+/).length <= 4 && n.back.split(/\s+/).length <= 5).length / Math.max(1, notes.length);
  score.languages += short * 25 + (100 * notes.filter((n) => /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af\u0400-\u04ff\u0600-\u06ff]/.test(n.front) !== /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af\u0400-\u04ff\u0600-\u06ff]/.test(n.back)).length) / Math.max(1, notes.length);
  if (!text) return 'general';
  const best = (Object.keys(score) as SubjectId[]).reduce((x, y) => (score[y] > score[x] ? y : x), 'general');
  return score[best] >= 30 ? best : 'general';
}

/** What choosing a subject turns on. */
export function studyDefaults(subject: SubjectId, deck: Deck): StudyOptions {
  const lang = (deck.options.look.lang ?? deck.options.look.langBack ?? '').slice(0, 2);
  const either = [deck.options.look.lang, deck.options.look.langBack].map((l) => (l ?? '').slice(0, 2));
  switch (subject) {
    case 'languages':
      return { genders: either.some((l) => ['de', 'es', 'fr', 'it', 'pt'].includes(l)), tones: either.includes('zh') };
    case 'maths':
    case 'sciences':
      return { worked: true };
    case 'music':
      return { noteNames: ['es', 'fr', 'it', 'pt', 'ru'].includes(lang) ? 'solfege' : 'letters' };
    default:
      return {};
  }
}

const KEYWORD = /^\s*(def |class |for |while |if |import |from |print\(|const |let |var |function |return |#include|public |SELECT )/m;
export const looksLikeCode = (s: string) => s.includes('\n') && KEYWORD.test(s);
export const codeLang = (s: string) => (/^\s*(const|let|var|function)\b|=>|console\.log/m.test(s) ? 'javascript' : /^\s*(def|import|from|print|elif)\b|print\(/m.test(s) ? 'python' : /SELECT\b/i.test(s) ? 'sql' : 'python');

/** An exercise the card's own text already holds, for its subject; null when there is none. */
export function suggestTask(note: Note, subject: SubjectId, countries?: (name: string) => boolean): Task | null {
  if (note.task || note.cloze || note.occlusion || note.selfCheck) return null;
  const front = plain(note.front);
  const back = plain(note.back);
  if (!front || !back) return null;
  if (subject === 'sciences' || subject === 'maths') {
    const eq = parseEquation(back) ? back : '';
    if (eq && subject === 'sciences') return readTask({ kind: 'equation', equation: eq });
    const v = parseAnswer(back);
    if (v && back.length < 40 && (!v.unit || parseUnit(v.unit) || /^°[CF]$/.test(v.unit))) return readTask({ kind: 'value', value: String(v.value), unit: v.unit || undefined });
  }
  if (subject === 'history') {
    if (/^\s*(c\.\s*)?\d{1,4}\s*(bc|bce|ad|ce)?\.?\s*$/i.test(back)) {
      const year = parseYear(back);
      if (year !== null && Math.abs(year) >= 20 && /\b(year|when|date|began|founded|born|died|battle|treaty|war|cuándo|quand|wann|quando|когда|いつ|哪年)\b/i.test(front)) return readTask({ kind: 'timeline', year });
    }
    const place = back.replace(/\.$/, '');
    if (countries?.(place) && /\b(where|country|capital|map|flag|dónde|où|wo|dove|onde|где)\b/i.test(front)) return readTask({ kind: 'map', country: place });
  }
  if (subject === 'programming') {
    if (looksLikeCode(note.front) && back.length < 200) {
      const lead = note.front.search(KEYWORD);
      return readTask({ kind: 'code', lang: codeLang(note.front), code: note.front.slice(lead).replace(/```\w*\n?|```/g, ''), ask: 'output', output: back });
    }
  }
  if (subject === 'music' && /^([_^=]?[A-Ga-g][,']*\s*){1,2}$/.test(note.front.trim())) return readTask({ kind: 'notes', abc: note.front.trim(), ask: note.front.trim().match(/[A-Ga-g]/g)!.length > 1 ? 'interval' : 'note' });
  // Numbered or arrowed steps, in any subject.
  const steps = note.back.split(/\n|\s*→\s*/).map((l) => plain(l).replace(/^\s*(\d+[.)]|[-•*])\s*/, '')).filter(Boolean);
  if (steps.length >= 3 && steps.length <= 12 && (/^\s*1[.)]/m.test(note.back) || /→/.test(note.back)) && subject !== 'languages') return readTask({ kind: 'order', items: steps });
  if (subject === 'humanities') {
    const points = note.back.split('\n').map((l) => plain(l).replace(/^\s*[-•*]\s*/, '')).filter(Boolean);
    if (points.length >= 2 && points.length <= 8) return readTask({ kind: 'points', points });
    if (/^[“"«„].{20,}[”"»“]$/s.test(back)) return readTask({ kind: 'quote', text: back.slice(1, -1) });
  }
  return null;
}
