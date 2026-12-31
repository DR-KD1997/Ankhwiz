// Notes and intervals, read from ABC notation (the plain-text way to write
// music: C D E is middle C upwards, c an octave higher, ^F is F sharp).

import { t } from '../i18n';

export interface Note {
  /** C to B. */
  letter: string;
  /** −2 to 2. */
  acc: number;
  /** Middle C is octave 4. */
  octave: number;
}
const SEMI: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
const ORDER = 'CDEFGAB';
export const midi = (n: Note) => 12 * (n.octave + 1) + SEMI[n.letter] + n.acc;

/** The key's sharps or flats, for notes without an accidental of their own. */
function keyAcc(abc: string): Record<string, number> {
  const k = /^\s*K:\s*([A-G])([#b]?)\s*(m(?!aj)|min|dor|mix|phr|lyd|loc)?/im.exec(abc);
  if (!k) return {};
  const fifths: Record<string, number> = { C: 0, G: 1, D: 2, A: 3, E: 4, B: 5, F: -1 };
  const mode: Record<string, number> = { m: -3, min: -3, dor: -2, mix: -1, phr: -4, lyd: 1, loc: -5 };
  const n = fifths[k[1].toUpperCase()] + (k[2] === '#' ? 7 : k[2] === 'b' ? -7 : 0) + (k[3] ? mode[k[3].toLowerCase()] : 0);
  const out: Record<string, number> = {};
  const sharps = 'FCGDAEB';
  for (let i = 0; i < Math.min(7, Math.abs(n)); i++) out[n > 0 ? sharps[i] : sharps[6 - i]] = n > 0 ? 1 : -1;
  return out;
}

/** The notes of a tune, in order. */
export function notesOf(abc: string): Note[] {
  const key = keyAcc(abc);
  const body = abc
    .split('\n')
    .filter((l) => !/^\s*([A-Za-z]:|%)/.test(l))
    .join(' ')
    .replace(/"[^"]*"|![^!]*!|\[[A-Z]:[^\]]*\]/g, ' ');
  return [...body.matchAll(/(\^\^|\^|__|_|=)?([A-Ga-g])([,']*)/g)].map((m) => {
    const letter = m[2].toUpperCase();
    const acc = m[1] ? ({ '^^': 2, '^': 1, '=': 0, _: -1, __: -2 } as Record<string, number>)[m[1]] : (key[letter] ?? 0);
    const octave = (m[2] === letter ? 4 : 5) + [...m[3]].reduce((n, c) => n + (c === "'" ? 1 : -1), 0);
    return { letter, acc, octave };
  });
}

/** Whole tune text for drawing: a header is added when the card holds only notes. */
export const wholeTune = (abc: string) => (/^\s*K:/m.test(abc) ? abc : `X:1\nL:1/4\nK:C\n${abc}`);

const SOLFEGE: Record<string, string> = { C: 'do', D: 're', E: 'mi', F: 'fa', G: 'sol', A: 'la', B: 'si' };
const SIGN: Record<number, string> = { [-2]: '𝄫', [-1]: '♭', 0: '', 1: '♯', 2: '𝄪' };
export const noteName = (n: { letter: string; acc: number }, names: 'letters' | 'solfege' = 'letters') => (names === 'solfege' ? SOLFEGE[n.letter] : n.letter) + SIGN[n.acc];
export const LETTERS = ORDER.split('');

/** The interval between two notes: its number (third is 3) and quality. */
export function interval(a: Note, b: Note): { number: number; semis: number; id: string } {
  const [lo, hi] = midi(a) < midi(b) || (midi(a) === midi(b) && ORDER.indexOf(a.letter) <= ORDER.indexOf(b.letter)) ? [a, b] : [b, a];
  const steps = ORDER.indexOf(hi.letter) - ORDER.indexOf(lo.letter) + 7 * (hi.octave - lo.octave);
  const semis = midi(hi) - midi(lo);
  const simple = ((steps % 7) + 7) % 7;
  const base = [0, 2, 4, 5, 7, 9, 11][simple] + 12 * Math.floor(steps / 7);
  const diff = semis - base;
  const perfect = simple === 0 || simple === 3 || simple === 4;
  const q = perfect ? (diff === 0 ? 'P' : diff > 0 ? 'A' : 'd') : diff === 0 ? 'M' : diff === -1 ? 'm' : diff > 0 ? 'A' : 'd';
  return { number: steps + 1, semis, id: `${q}${steps + 1}` };
}

export const INTERVALS = ['m2', 'M2', 'm3', 'M3', 'P4', 'A4', 'P5', 'm6', 'M6', 'm7', 'M7', 'P8'];
export function intervalName(id: string): string {
  const names: Record<string, string> = {
    P1: t('Unison'), m2: t('Minor second'), M2: t('Major second'), m3: t('Minor third'), M3: t('Major third'), P4: t('Perfect fourth'), A4: t('Tritone'), d5: t('Tritone'),
    P5: t('Perfect fifth'), m6: t('Minor sixth'), M6: t('Major sixth'), m7: t('Minor seventh'), M7: t('Major seventh'), P8: t('Octave'),
  };
  return names[id] ?? id;
}

let ctx: AudioContext | null = null;
/** Play notes one after another, or together, with a soft struck tone made on the spot. */
export function playNotes(notes: number[], together = false): void {
  try {
    ctx ??= new AudioContext();
    void ctx.resume();
    notes.slice(0, 64).forEach((m, i) => {
      const at = ctx!.currentTime + 0.05 + (together ? 0 : i * 0.55);
      const gain = ctx!.createGain();
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.22, at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, at + 1.1);
      gain.connect(ctx!.destination);
      for (const [mul, vol] of [[1, 1], [2, 0.35], [3, 0.12]]) {
        const o = ctx!.createOscillator();
        const g = ctx!.createGain();
        g.gain.value = vol;
        o.frequency.value = 440 * 2 ** ((m - 69) / 12) * mul;
        o.connect(g).connect(gain);
        o.start(at);
        o.stop(at + 1.2);
      }
    });
  } catch {
    /* no sound on this device */
  }
}
