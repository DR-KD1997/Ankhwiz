// Reading a chat reply that arrives in pieces (server-sent events): each line
// "data: {…}" carries the next few letters. Services that ignore the wish to
// stream send one ordinary JSON reply instead; that is passed through as it is.

/** The new text in one line of the stream; empty for lines that carry none. */
export function pieceOf(line: string): string {
  const m = /^\s*data:\s*(.*)$/.exec(line);
  if (!m || m[1] === '[DONE]') return '';
  try {
    const c = (JSON.parse(m[1]) as { choices?: { delta?: { content?: unknown }; message?: { content?: unknown } }[] }).choices?.[0];
    const text = c?.delta?.content ?? c?.message?.content;
    return typeof text === 'string' ? text : '';
  } catch {
    return '';
  }
}

/** The whole reply as an ordinary chat-completions body, whichever way it came. */
export function wholeReply(body: string): string {
  if (!/^\s*(data|event|id|retry|:)/.test(body)) return body;
  let error = '';
  for (const line of body.split('\n')) {
    const m = /^\s*data:\s*(\{.*)$/.exec(line);
    if (m && m[1].includes('"error"')) {
      try {
        const e = (JSON.parse(m[1]) as { error?: { message?: string } }).error;
        if (e) error = e.message ?? 'error';
      } catch {
        /* not an error after all */
      }
    }
  }
  const text = body.split('\n').map(pieceOf).join('');
  if (!text && error) return JSON.stringify({ error: { message: error } });
  return JSON.stringify({ choices: [{ message: { content: text } }] });
}

/** Splits text that arrives in odd pieces into whole lines. */
export function lineSplitter(onLine: (line: string) => void): { add: (text: string) => void; end: () => void } {
  let rest = '';
  return {
    add(text) {
      rest += text;
      const lines = rest.split('\n');
      rest = lines.pop()!;
      for (const l of lines) if (l.trim()) onLine(l);
    },
    end() {
      if (rest.trim()) onLine(rest);
      rest = '';
    },
  };
}
