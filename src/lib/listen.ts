// Turning speech into text, so the app can tell what was said. Android and
// some browsers do it themselves; elsewhere a recording is sent to the
// learner's own AI service. Without either, a recording can still be played
// back and compared by ear.

import { aiReady, askHearing } from './ai.svelte';
import { languageInEnglish } from './i18n';
import { platform } from './platform';
import { canRecord, startRecording } from './record';
import { data } from './store.svelte';

export type Ear = 'device' | 'ai' | 'none';
interface WebRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
const webRecognition = (): (new () => WebRecognition) | null => {
  // The desktop web views carry the name but no service behind it.
  if (platform() !== 'browser') return null;
  const w = window as unknown as { SpeechRecognition?: new () => WebRecognition; webkitSpeechRecognition?: new () => WebRecognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

export function ear(): Ear {
  if (window.AnkhwizAndroid?.canListen?.()) return 'device';
  if (webRecognition()) return 'device';
  return aiReady() && data.ai.noticeSeen && canRecord() ? 'ai' : 'none';
}

export type HearError = 'nothing' | 'permission' | 'failed';
export interface Hearing {
  /** Best guesses, once the learner has stopped speaking (or pressed stop). */
  result: Promise<string[] | HearError>;
  stop: () => void;
}

let counter = 0;
export async function hear(lang: string, onPart?: (text: string) => void): Promise<Hearing | HearError> {
  const a = window.AnkhwizAndroid;
  if (a?.canListen?.() && a.listen) {
    const id = `l${++counter}`;
    const result = new Promise<string[] | HearError>((resolve) => {
      window.__ankhwizHeard = (x, kind, what) => {
        if (x !== id) return;
        if (kind === 'error') return resolve(what as HearError);
        const list = JSON.parse(what) as string[];
        if (kind === 'done') resolve(list.length ? list : 'nothing');
        else if (list[0]) onPart?.(list[0]);
      };
      a.listen!(id, lang);
    });
    return { result, stop: () => a.stopListening?.() };
  }
  const Web = webRecognition();
  if (Web) {
    const r = new Web();
    r.lang = lang;
    r.interimResults = true;
    r.maxAlternatives = 4;
    const result = new Promise<string[] | HearError>((resolve) => {
      let got: string[] = [];
      r.onresult = (e) => {
        const last = e.results[e.results.length - 1];
        const list = Array.from({ length: last.length }, (_, i) => last[i].transcript);
        if (last.isFinal) got = list;
        else if (list[0]) onPart?.(list[0]);
      };
      r.onerror = (e) => resolve(e.error === 'not-allowed' ? 'permission' : e.error === 'no-speech' ? 'nothing' : 'failed');
      r.onend = () => resolve(got.length ? got : 'nothing');
    });
    r.start();
    return { result, stop: () => r.stop() };
  }
  const rec = await startRecording();
  if (typeof rec === 'string') return rec === 'denied' ? 'permission' : 'failed';
  let stop = () => {};
  const result = new Promise<string[] | HearError>((resolve) => {
    stop = () => {
      void rec.stop().then(async (r) => {
        try {
          const text = await askHearing(await toWav(r.blob), languageInEnglish(lang));
          resolve(text ? [text] : 'nothing');
        } catch {
          resolve('failed');
        }
      });
    };
  });
  return { result, stop };
}

/** A recording as 16 kHz one-channel WAV, in base64: what listening models take. */
export async function toWav(blob: Blob): Promise<string> {
  const ctx = new AudioContext();
  const sound = await ctx.decodeAudioData(await blob.arrayBuffer());
  void ctx.close();
  const rate = 16000;
  const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(sound.duration * rate)), rate);
  const src = off.createBufferSource();
  src.buffer = sound;
  src.connect(off.destination);
  src.start();
  const pcm = (await off.startRendering()).getChannelData(0);
  return wavBase64(pcm, rate);
}
export function wavBase64(pcm: Float32Array, rate: number): string {
  const bytes = new Uint8Array(44 + pcm.length * 2);
  const v = new DataView(bytes.buffer);
  const word = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  word(0, 'RIFF');
  v.setUint32(4, 36 + pcm.length * 2, true);
  word(8, 'WAVEfmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  word(36, 'data');
  v.setUint32(40, pcm.length * 2, true);
  pcm.forEach((x, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, x)) * 32767, true));
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}
