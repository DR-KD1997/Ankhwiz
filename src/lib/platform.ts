// Platform services: the few things each shell does differently.
// The interface asks for a service here and never checks which build it is in.
//
//   desktop (Tauri)  commands in src-tauri/src/lib.rs
//   Android          the AnkhwizAndroid object from android/…/MainActivity.java
//   browser          plain web features, for the single-file and dev builds

import type { HttpRequest } from './core/types';
import { lineSplitter } from './sse';
import { t } from './i18n';

export interface HttpReply {
  /** HTTP status, or 0 when the service could not be reached. */
  status: number;
  body: string;
}

interface AndroidBridge {
  takeShared?(): string;
  http(id: string, request: string): void;
  openLink?(url: string): void;
  getSecret(name: string): string;
  setSecret(name: string, value: string): void;
  saveFile(name: string, text: string): string;
  saveBase64?(name: string, base64: string): string;
  setReminder?(on: boolean, hour: number, minute: number, days: string, text: string): void;
  markStudied?(day: number): void;
  askNotifications?(): string;
  keepAlive?(text: string): void;
  canListen?(): boolean;
  listen?(id: string, lang: string): void;
  stopListening?(): void;
}

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

declare global {
  interface Window {
    AnkhwizAndroid?: AndroidBridge;
    __TAURI_INTERNALS__?: { invoke: Invoke };
    __ankhwizHttp?: (id: string, status: number, body: string) => void;
    __ankhwizHttpPart?: (id: string, line: string) => void;
    __ankhwizHeard?: (id: string, kind: 'part' | 'done' | 'error', what: string) => void;
  }
}

const tauri = (): Invoke | null => window.__TAURI_INTERNALS__?.invoke ?? null;
const android = (): AndroidBridge | null => window.AnkhwizAndroid ?? null;

export type PlatformName = 'desktop' | 'android' | 'browser';
export function platform(): PlatformName {
  return tauri() ? 'desktop' : android() ? 'android' : 'browser';
}

// ---------- Links ----------

/**
 * Open a web page in the learner's own browser. The app windows never
 * navigate away from Ankhwiz, so links to the outside go through here.
 * Returns false when it could not be opened.
 */
export async function openLink(url: string): Promise<boolean> {
  if (!/^https:\/\//.test(url)) return false;
  const t = tauri();
  if (t) {
    try {
      await t('open_link', { url });
      return true;
    } catch {
      return false;
    }
  }
  const a = android();
  if (a?.openLink) {
    a.openLink(url);
    return true;
  }
  return !!window.open(url, '_blank', 'noopener');
}

// ---------- HTTP (the AI connection the learner sets up, and study data they ask for) ----------

const waiting = new Map<string, (reply: HttpReply) => void>();
const listening = new Map<string, (line: string) => void>();
let counter = 0;

/** Send a request. With `onLine`, each line of the reply is handed over as it arrives; the whole reply still comes back. */
export async function http(request: HttpRequest, onLine?: (line: string) => void): Promise<HttpReply> {
  const invoke = tauri();
  if (invoke) {
    try {
      if (onLine) {
        const { Channel } = await import('@tauri-apps/api/core');
        const parts = new Channel<string>();
        parts.onmessage = onLine;
        return await invoke<HttpReply>('http_stream', { ...request, parts });
      }
      return await invoke<HttpReply>('http_send', { ...request });
    } catch {
      return { status: 0, body: '' };
    }
  }
  const bridge = android();
  if (bridge) {
    window.__ankhwizHttp ??= (id, status, body) => {
      waiting.get(id)?.({ status, body });
      waiting.delete(id);
      listening.delete(id);
    };
    window.__ankhwizHttpPart ??= (id, line) => listening.get(id)?.(line);
    return new Promise((resolve) => {
      const id = `h${++counter}`;
      waiting.set(id, resolve);
      if (onLine) listening.set(id, onLine);
      bridge.http(id, JSON.stringify(onLine ? { ...request, stream: true } : request));
    });
  }
  try {
    const res = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: request.method === 'GET' ? undefined : request.body,
    });
    if (onLine && res.ok && res.body) {
      const lines = lineSplitter(onLine);
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let all = '';
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        const text = decoder.decode(value, { stream: true });
        all += text;
        lines.add(text);
      }
      lines.end();
      return { status: res.status, body: all };
    }
    return { status: res.status, body: await res.text() };
  } catch {
    // A browser also lands here when the service does not allow calls from web pages.
    return { status: 0, body: '' };
  }
}

// ---------- secrets (the AI key stays on this device, outside decks and backups) ----------

const SECRET_PREFIX = 'ankhwiz-secret-';

export async function getSecret(name: string): Promise<string> {
  try {
    const invoke = tauri();
    if (invoke) return (await invoke<string | null>('key_get', { name })) ?? '';
    const bridge = android();
    if (bridge) return bridge.getSecret(name) ?? '';
    return localStorage.getItem(SECRET_PREFIX + name) ?? '';
  } catch {
    return '';
  }
}

/** Returns false when the device could not store the secret. */
export async function setSecret(name: string, value: string): Promise<boolean> {
  try {
    const invoke = tauri();
    if (invoke) await (value ? invoke('key_set', { name, value }) : invoke('key_delete', { name }));
    else if (android()) android()!.setSecret(name, value);
    else if (value) localStorage.setItem(SECRET_PREFIX + name, value);
    else localStorage.removeItem(SECRET_PREFIX + name);
    return true;
  } catch {
    return false;
  }
}

/** Where the key is kept, in words for the settings screen. */
export function secretHome(): string {
  switch (platform()) {
    case 'desktop':
      return t('your computer\'s password store (Windows Credential Manager or the Linux keyring; a private file if there is none)');
    case 'android':
      return t('this app\'s private storage, encrypted with a key from the Android Keystore');
    default:
      return t('this browser\'s storage for this page, which is not encrypted');
  }
}

// ---------- saving a file ----------

/** Saves text as a file. Returns a sentence saying where it went. */
export async function saveFile(name: string, text: string): Promise<string> {
  try {
    const invoke = tauri();
    if (invoke) return t('Saved to {x}.', { x: await invoke<string>('save_file', { name, contents: text }) });
    const bridge = android();
    if (bridge) return bridge.saveFile(name, text);
  } catch {
    return t('The file could not be saved.');
  }
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return t('Sent to your downloads. If nothing arrived, this view blocks downloads; use the desktop or Android app.');
}

function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(out);
}

/** Saves binary data (an exported deck) as a file. Returns a sentence saying where it went. */
export async function saveBytes(name: string, bytes: Uint8Array, type = 'application/octet-stream'): Promise<string> {
  try {
    const invoke = tauri();
    if (invoke) return t('Saved to {x}.', { x: await invoke<string>('save_bytes', { name, base64: toBase64(bytes) }) });
    const bridge = android();
    if (bridge?.saveBase64) return bridge.saveBase64(name, toBase64(bytes));
  } catch {
    return t('The file could not be saved.');
  }
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return t('Sent to your downloads. If nothing arrived, this view blocks downloads; use the desktop or Android app.');
}

// ---------- notifications (the daily reminder) ----------

/** Android keeps its own alarm, so the reminder comes even when the app is closed. */
export function remindsNatively(): boolean {
  return !!android()?.setReminder;
}

/** Hand the reminder to Android's alarm. Elsewhere the interface keeps time itself. */
export function setNativeReminder(on: boolean, time: string, days: number[], text: string): void {
  const [h, m] = time.split(':').map(Number);
  android()?.setReminder?.(on, h || 0, m || 0, days.join(','), text);
}

export function markStudiedNative(day: number): void {
  android()?.markStudied?.(day);
}

/** Ask to show notifications. Returns false when the learner or device said no. */
export async function askNotifications(): Promise<boolean> {
  try {
    const invoke = tauri();
    if (invoke) {
      if (await invoke<boolean>('plugin:notification|is_permission_granted')) return true;
      return (await invoke<string>('plugin:notification|request_permission')) === 'granted';
    }
    const bridge = android();
    if (bridge?.askNotifications) return bridge.askNotifications() !== 'off';
    if (!('Notification' in window)) return false;
    if (Notification.permission === 'granted') return true;
    return (await Notification.requestPermission()) === 'granted';
  } catch {
    return false;
  }
}

/** Show a notification now (desktop and browser; Android posts its own). */
export async function notify(title: string, body: string): Promise<boolean> {
  try {
    const invoke = tauri();
    if (invoke) {
      await invoke('plugin:notification|notify', { options: { title, body } });
      return true;
    }
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(title, { body });
      return true;
    }
  } catch {
    /* no notification */
  }
  return false;
}

// ---------- going on in the background (Android) ----------

const reasons = new Map<string, string>();
/**
 * Keep the app running while its window is away: the dictionary connection
 * and listening rounds. Android shows a notification with the sentence; pass
 * an empty one when the job is over. Elsewhere windows keep running anyway.
 */
export function keepRunning(job: string, sentence: string): void {
  const a = android();
  if (!a?.keepAlive) return;
  if (sentence) reasons.set(job, sentence);
  else if (!reasons.delete(job)) return;
  a.keepAlive([...reasons.values()].pop() ?? '');
}

// ---------- shared from other apps (Android) ----------

export type Shared = { kind: 'text'; text: string; subject: string } | { kind: 'file'; name: string; type: string; base64: string } | { kind: 'error' };

/** What another app shared to Ankhwiz, once; null when nothing is waiting. */
export function takeShared(): Shared | null {
  const raw = android()?.takeShared?.() ?? '';
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Shared;
  } catch {
    return null;
  }
}

/** Call `fn` whenever something is shared to Ankhwiz while it is open. */
export function onShared(fn: () => void): void {
  window.addEventListener('ankhwiz-share', fn);
}
