// The AI client: asks the core what to send, hands it to the platform to
// send, and gives the reply back to the core to read. Nothing is sent
// anywhere until the learner has set up a connection of their own.

import { aiHttp, aiModelList, aiModelsHttp, aiReply, aiRequest, CoreError } from './core';
import type { AiRequest, Deck, Message, ModelInfo, Provider } from './core/types';
import { pieceOf, wholeReply } from './sse';
import { getSecret, http, setSecret } from './platform';
import { data, save } from './store.svelte';
import { language, languageInEnglish, t } from './i18n';

const KEY_NAME = 'ai-key';

export const aiState = $state({ key: '', loaded: false });

export async function loadKey(): Promise<void> {
  aiState.key = await getSecret(KEY_NAME);
  aiState.loaded = true;
}

export async function saveKey(key: string): Promise<boolean> {
  aiState.key = key.trim();
  return setSecret(KEY_NAME, aiState.key);
}

export function provider(): Provider {
  const { baseUrl, fastModel, strongModel } = data.ai;
  return { baseUrl, fastModel, strongModel, key: aiState.key };
}

// ---------- sending, quickly ----------

/** Models that refused the extra wishes (short thinking, a temperature, JSON mode): asked plainly from then on. */
const plainOnly = new Set<string>();

/** Seconds until the first words and until the end, of the last requests on this device. */
export function speedNow(): { first: number; all: number; n: number } | null {
  const list = data.ai.speed ?? [];
  if (!list.length) return null;
  const middle = (key: 'first' | 'all') => [...list].map((x) => x[key]).sort((a, b) => a - b)[Math.floor(list.length / 2)];
  return { first: middle('first'), all: middle('all'), n: list.length };
}

function keepTime(first: number, all: number): void {
  const round = (ms: number) => Math.round(ms / 100) / 10;
  data.ai.speed = [...(data.ai.speed ?? []), { first: round(first), all: round(all) }].slice(-20);
  save({});
}

/** Send one request; with `onText`, the words so far are handed over as they arrive. */
async function send(request: AiRequest, onText?: (soFar: string) => void): Promise<{ status: number; body: string }> {
  const base = provider();
  const model = `${base.baseUrl} ${request.strong && base.strongModel.trim() ? base.strongModel : base.fastModel}`;
  const attempt = async (plain: boolean) => {
    const began = performance.now();
    let first = 0;
    let soFar = '';
    const reply = await http(
      aiHttp({ ...base, stream: !!onText, quickThink: data.ai.quickThink !== false && !isLocal(), fastest: !!data.ai.fastest, plain }, request),
      onText &&
        ((line) => {
          const piece = pieceOf(line);
          if (!piece) return;
          first ||= performance.now() - began;
          soFar += piece;
          onText(soFar);
        }),
    );
    if (reply.status >= 200 && reply.status < 300) {
      const all = performance.now() - began;
      keepTime(first || all, all);
    }
    return reply;
  };
  let reply = await attempt(plainOnly.has(model));
  if ((reply.status === 400 || reply.status === 422) && !plainOnly.has(model)) {
    // Some models refuse a setting instead of ignoring it: once more, without any.
    const again = await attempt(true);
    if (again.status >= 200 && again.status < 300) plainOnly.add(model);
    reply = again.status ? again : reply;
  }
  return { status: reply.status, body: reply.status >= 200 && reply.status < 300 ? wholeReply(reply.body) : reply.body };
}

/** True once there is an address and a model to talk to. */
export function aiReady(): boolean {
  return data.ai.baseUrl.trim() !== '' && data.ai.fastModel.trim() !== '';
}

/** Where requests go, for the privacy notice. */
export function aiHost(): string {
  try {
    return new URL(data.ai.baseUrl).host;
  } catch {
    return data.ai.baseUrl;
  }
}

export function isLocal(): boolean {
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(aiHost());
}

export function acceptNotice(): void {
  data.ai.noticeSeen = true;
  save();
}

/** The request for a task, without sending it: used to show its size first. */
export function plan(task: string, deck: Deck, args: Record<string, unknown> = {}): AiRequest | null {
  try {
    return aiRequest(task, deck, args);
  } catch {
    return null;
  }
}

function message(e: unknown): string {
  return e instanceof CoreError || e instanceof Error ? t(e.message) : t('Something went wrong.');
}

/** The language Thoth explains things in (Settings › Language), in English. */
export function replyLanguage(): string {
  const pref = data.settings.thothLang;
  return languageInEnglish(pref && pref !== 'app' ? pref : language());
}

/** Tasks whose words are Thoth's own (explanations, marks, names), not card content: they come in the learner's language. */
const OWN_WORDS = new Set(['explain', 'chat', 'grade', 'judge', 'contrast', 'place', 'lessons']);

/** Run one AI task. Throws an Error whose message can be shown to the learner. */
export async function ask<T>(task: string, deck: Deck, args: Record<string, unknown> = {}, onText?: (soFar: string) => void): Promise<T> {
  try {
    const request = aiRequest(task, deck, args);
    const lang = replyLanguage();
    if (OWN_WORDS.has(task) && lang !== 'English') {
      const note =
        task === 'lessons' || task === 'place'
          ? `Write the names in ${lang}.`
          : `Write your explanation or feedback in ${lang}. Keep words from the cards as they are.`;
      request.messages = [...request.messages.slice(0, 1), { role: 'system', content: note }, ...request.messages.slice(1)];
    }
    const knows = data.settings.knows ?? [];
    if (knows.length && (task === 'explain' || task === 'chat' || task === 'lookup') && deck.options.subject === 'languages') {
      // Explained against what the learner already speaks: shared words, false friends, how it differs.
      const names = knows.map((l) => languageInEnglish(l)).join(', ');
      request.messages = [...request.messages.slice(0, 1), { role: 'system', content: `The learner already knows ${names}. Where it truly helps, relate the point to those languages (a related word, a false friend, a difference in grammar). Do not force it.` }, ...request.messages.slice(1)];
    }
    const reply = await send(request, onText);
    return aiReply<T>(task, reply.status, reply.body, { deck, ...args });
  } catch (e) {
    throw new Error(message(e));
  }
}

/**
 * Ask Thoth something the core has no ready-made request for (the subject
 * exercises and the language tools). `json` gives the reply back as an object.
 */
export async function askThoth<T = string>(
  messages: Message[],
  how: { json?: boolean; strong?: boolean; temperature?: number; own?: boolean; onText?: (soFar: string) => void } = {},
): Promise<T> {
  try {
    const lang = replyLanguage();
    const list = how.own !== false && lang !== 'English' ? [...messages.slice(0, 1), { role: 'system' as const, content: `Write explanations and feedback in ${lang}. Keep words from the cards as they are.` }, ...messages.slice(1)] : messages;
    const size = list.reduce((n, m) => n + (typeof m.content === 'string' ? m.content.length : 0), 0);
    const reply = await send({ task: how.json ? 'object' : 'text', messages: list, json: !!how.json, strong: !!how.strong, temperature: how.temperature ?? 0.4, estimate: Math.ceil(size / 4) }, how.onText);
    return aiReply<T>(how.json ? 'object' : 'text', reply.status, reply.body, {});
  } catch (e) {
    throw new Error(message(e));
  }
}

/**
 * What a recording says, for devices without speech recognition: the sound
 * goes to the connected AI service, to a model that can listen.
 */
export async function askHearing(wav: string, langName: string): Promise<string> {
  try {
    const base = provider();
    const model = data.ai.earModel?.trim() || base.fastModel;
    const words = `Write down exactly what is said in this recording, in ${langName}. Do not correct mistakes, translate or add anything. If nothing is said, reply with a single dash.`;
    const request = aiHttp({ ...base, fastModel: model, plain: true }, { task: 'text', messages: [{ role: 'user', content: words }], json: false, strong: false, temperature: 0, estimate: 0 });
    const body = JSON.parse(request.body) as { messages: { role: string; content: unknown }[] };
    body.messages[0].content = [
      { type: 'text', text: words },
      { type: 'input_audio', input_audio: { data: wav, format: 'wav' } },
    ];
    const reply = await http({ ...request, body: JSON.stringify(body) });
    const text = aiReply<string>('text', reply.status, reply.body, {});
    return text === '-' ? '' : text;
  } catch (e) {
    throw new Error(message(e));
  }
}

/** The models the connected service offers, with prices where it gives them. */
export async function listModels(): Promise<ModelInfo[]> {
  try {
    const reply = await http(aiModelsHttp(provider()));
    return aiModelList(reply.status, reply.body);
  } catch (e) {
    throw new Error(message(e));
  }
}
