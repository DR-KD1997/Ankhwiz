// Recording from the microphone: your own voice, to compare with the card's,
// or to attach to a card as its sound. Nothing is recorded until you press
// the button, and nothing leaves the device.

const TYPES = ['audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg'];

export interface Recording {
  blob: Blob;
  /** A file extension that fits the recording's format. */
  ext: string;
  seconds: number;
}

export const canRecord = () => typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== 'undefined';

export type RecordError = 'unsupported' | 'denied' | 'failed';

/** Start recording; the returned function stops it and gives the recording. Longest: 60 seconds. */
export async function startRecording(): Promise<{ stop: () => Promise<Recording> } | RecordError> {
  if (!canRecord()) return 'unsupported';
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  } catch (e) {
    return e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : 'failed';
  }
  const mimeType = TYPES.find((t) => MediaRecorder.isTypeSupported?.(t));
  let rec: MediaRecorder;
  try {
    rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  } catch {
    stream.getTracks().forEach((t) => t.stop());
    return 'failed';
  }
  const parts: Blob[] = [];
  const began = performance.now();
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
  rec.start();
  let done: Promise<Recording> | null = null;
  const stop = () => {
    done ??= new Promise<Recording>((resolve) => {
      rec.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const type = rec.mimeType || mimeType || 'audio/webm';
        const blob = new Blob(parts, { type });
        const ext = type.includes('ogg') ? 'ogg' : type.includes('mp4') ? 'm4a' : 'webm';
        resolve({ blob, ext, seconds: (performance.now() - began) / 1000 });
      };
      if (rec.state !== 'inactive') rec.stop();
    });
    return done;
  };
  setTimeout(() => void stop(), 60_000);
  return { stop };
}

/** Play a recording; resolves when it has finished (or could not play). */
export function playRecording(r: Recording): Promise<void> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(r.blob);
    const a = new Audio(url);
    const end = () => {
      URL.revokeObjectURL(url);
      resolve();
    };
    a.onended = end;
    a.onerror = end;
    void a.play().catch(end);
  });
}
