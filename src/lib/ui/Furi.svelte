<script lang="ts" module>
  import { getContext, setContext } from 'svelte';

  /** How furigana show in a lesson: the deck's choice, how well each word is
   * known (its card's stage), whether the answer has been given (then every
   * reading shows), and what to do when a hidden reading is peeked at. */
  export interface FuriContext {
    mode: '' | 'fade' | 'always' | 'tap' | 'never';
    level: (word: string) => number;
    revealed: boolean;
    /** Colour pinyin by its tones. */
    tones?: boolean;
    peek: (word: string) => void;
  }
  const KEY = Symbol('furigana');
  export const setFurigana = (c: FuriContext) => setContext(KEY, c);
  export const furiganaContext = () => getContext<FuriContext | undefined>(KEY);
</script>

<script lang="ts">
  // Text with furigana (Anki's 日本[にほん] form) shown as readings over the
  // words. Outside a lesson every reading shows; in one, the deck decides.
  import { t } from '../i18n';
  import { pieces } from '../furigana';
  import { hasMath, renderMath, splitMath } from '../maths';
  import { syllables, withMarks } from '../lang/pinyin';
  import Furi from './Furi.svelte';

  let { text }: { text: string } = $props();
  const ctx = furiganaContext();
  // Maths (\( … \), \[ … \], [$] … [/$]) is drawn; the text around it keeps its readings.
  const maths = $derived(hasMath(text) ? splitMath(text) : null);
  const parts = $derived(!maths && text.includes('[') ? pieces(text) : null);
  let peeked = $state<Record<string, boolean>>({});

  /** 'show', 'light' (still learning: shown lighter), 'hidden' (tap to see) or 'none' (no readings at all). */
  function how(word: string): 'show' | 'light' | 'hidden' | 'none' {
    if (!ctx) return 'show';
    if (ctx.mode === 'never') return 'none';
    if (ctx.revealed || peeked[word] || ctx.mode === 'always' || ctx.mode === '') return 'show';
    if (ctx.mode === 'tap') return 'hidden';
    const stage = ctx.level(word);
    return stage >= 4 ? 'hidden' : stage === 3 ? 'light' : 'show';
  }
  function peek(word: string) {
    peeked = { ...peeked, [word]: true };
    ctx?.peek(word);
  }
</script>

{#snippet toned(s: string)}{@const cut = ctx?.tones ? syllables(s) : null}{#if cut}{#each cut as x, i (i)}{#if x.tone}<span class="tone" style={x.tone < 5 ? `color: var(--tone-${x.tone})` : ''}>{x.t}</span>{:else}{x.t}{/if}{/each}{:else}{s}{/if}{/snippet}
{#if maths}{#each maths as m, i (i)}{#if 'tex' in m}<span class="math" class:display={m.display} role="math" aria-label={m.tex}>{@html renderMath(m.tex, m.display)}</span>{:else}<Furi text={m.text} />{/if}{/each}{:else if !parts}{@render toned(text)}{:else}{#each parts as p, i (i)}{#if !p.reading}{@render toned(p.base)}{:else}{@const h = how(p.base)}{#if h === 'none'}{p.base}{:else if h === 'hidden'}<button type="button" class="furi-hidden" lang="ja" aria-label={t('{word}: tap to see the reading', { word: p.base })} onclick={(e) => (e.stopPropagation(), peek(p.base))}><ruby>{p.base}<rt aria-hidden="true">{withMarks(p.reading)}</rt></ruby></button>{:else}<ruby class:light={h === 'light'} lang={ctx?.tones ? 'zh' : 'ja'}>{p.base}<rt>{@render toned(withMarks(p.reading))}</rt></ruby>{/if}{/if}{/each}{/if}

<style>
  .tone {
    font-weight: 600;
  }
  .math :global(.katex) {
    font-size: 1.05em;
  }
  .math.display {
    display: block;
    margin: 0.3em 0;
    overflow-x: auto;
    overflow-y: hidden;
  }
  ruby {
    ruby-position: over;
    ruby-align: center;
  }
  rt {
    font-size: 0.45em;
    font-weight: 400;
    color: var(--muted);
    letter-spacing: 0.02em;
  }
  .light rt {
    opacity: 0.5;
  }
  .furi-hidden {
    all: unset;
    cursor: pointer;
    border-bottom: 2px dotted var(--muted);
    line-height: inherit;
  }
  .furi-hidden rt {
    visibility: hidden;
  }
  .furi-hidden:focus-visible {
    outline: 2px solid var(--brass);
    outline-offset: 2px;
  }
</style>
