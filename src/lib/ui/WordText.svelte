<script lang="ts">
  // Text whose words can be tapped to look them up (Settings › Word look-up).
  // A tap takes the longest phrase around that word that a dictionary knows,
  // up to four words, so either word of "look up" opens it as one entry.
  import { t } from '../i18n';
  import { pieces } from '../furigana';
  import { hasMath } from '../maths';
  import { lookupContext, lookupSettings, openLookup, phraseAt, tokenize } from '../lookup.svelte';
  import Furi from './Furi.svelte';

  let { text, lang, sentence = '', within }: { text: string; lang: string; sentence?: string; within?: string[] } = $props();
  const ctx = lookupContext();
  const on = $derived(!!ctx && lookupSettings().on && !hasMath(text));
  const tokens = $derived(on ? tokenize(text.includes('[') ? pieces(text) : [{ base: text }], lang) : []);
  // Only the card's own words can be tapped when the question wraps them in
  // a frame of the app's own ("What does … mean?").
  let own = '';
  const live = $derived.by(() => {
    if (!within) return tokens.map(() => true);
    const plain = tokens.map((x) => x.text).join('');
    const low = plain.toLowerCase();
    const ranges: [number, number][] = [];
    for (const w of within) {
      const k = w.replace(/\[[^\]]*\]/g, '').replace(/<[^>]*>/g, '').trim().toLowerCase();
      if (!k) continue;
      for (let at = low.indexOf(k); at >= 0; at = low.indexOf(k, at + 1)) ranges.push([at, at + k.length]);
    }
    if (!ranges.length) return tokens.map(() => true);
    own = plain.slice(ranges[0][0], ranges[0][1]);
    let pos = 0;
    return tokens.map((x) => {
      const start = pos;
      pos += x.text.length;
      return ranges.some(([a, b]) => start >= a && start < b);
    });
  });

  async function tap(e: Event, i: number) {
    e.stopPropagation();
    if (!ctx) return;
    const phrase = await phraseAt(tokens, i, lang);
    const asked = ctx.asked(phrase);
    openLookup({ text: phrase, sentence: own || sentence || text.replace(/\[[^\]]*\]/g, ''), lang, deckId: ctx.deckId, asked, onHelped: asked ? ctx.helped : undefined });
  }
</script>

{#if !on}<Furi {text} />{:else}{#each tokens as tk, i (i)}{#if tk.word && live[i]}<span class="w" role="button" tabindex="0" aria-label={t('Look up {word}', { word: tk.text })} onclick={(e) => tap(e, i)} onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), tap(e, i))}>{#if tk.reading}<Furi text={`${tk.text}[${tk.reading}]`} />{:else}<Furi text={tk.text} />{/if}</span>{:else if tk.reading}<Furi text={`${tk.text}[${tk.reading}]`} />{:else}{tk.text}{/if}{/each}{/if}

<style>
  .w {
    cursor: pointer;
    border-radius: 2px;
    text-decoration: underline dotted transparent;
    text-underline-offset: 0.2em;
  }
  .w:hover,
  .w:focus-visible {
    text-decoration-color: var(--muted);
    outline: none;
  }
  .w:active {
    background: var(--sel-bg);
  }
</style>
