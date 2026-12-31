<script lang="ts">
  // Writing a character stroke by stroke. Each stroke is checked for its
  // place, direction and order. At first the next stroke is shown faintly;
  // later only after two misses.
  import { onMount } from 'svelte';
  import { t } from '../i18n';
  import { characters, strokeFits, strokesOf, type Point, type Strokes } from '../tasks/strokes';
  let { text, japanese, guide = true, onDone }: { text: string; japanese: boolean; /** Show the strokes to trace. */ guide?: boolean; onDone: (misses: number, strokes: number) => void } = $props();
  const chars = $derived(characters(text));
  let at = $state(0);
  let strokes = $state<Strokes | null | undefined>(undefined);
  let n = $state(0);
  let misses = $state(0);
  let here = $state(0);
  let total = 0;
  let line = $state<Point[]>([]);
  let note = $state('');
  let svg = $state<SVGSVGElement>();
  let finished = $state(false);

  async function load() {
    strokes = undefined;
    n = 0;
    here = 0;
    const c = chars[at];
    strokes = c ? await strokesOf(c, japanese) : null;
  }
  onMount(() => void load());

  const path = (l: Point[]) => 'M' + l.map((p) => `${(p[0] * 100).toFixed(1)} ${(p[1] * 100).toFixed(1)}`).join('L');
  const point = (e: PointerEvent): Point => {
    const r = svg!.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  function down(e: PointerEvent) {
    if (!strokes || finished) return;
    svg?.setPointerCapture(e.pointerId);
    line = [point(e)];
    note = '';
  }
  function move(e: PointerEvent) {
    if (line.length) line = [...line, point(e)];
  }
  function up() {
    if (!strokes || !line.length) return;
    const drawn = line;
    line = [];
    if (drawn.length < 2) return;
    const fit = strokeFits(drawn, strokes.lines[n]);
    if (fit === 'yes') {
      n++;
      here = 0;
      if (n >= strokes.lines.length) void nextChar();
      return;
    }
    misses++;
    here++;
    const later = strokes.lines.findIndex((l, i) => i > n && strokeFits(drawn, l) === 'yes');
    note = fit === 'backwards' ? t('Right stroke, the other way round.') : later > 0 ? t('That one comes later.') : t('Not quite. Try that stroke again.');
  }
  async function nextChar() {
    total += strokes?.lines.length ?? 0;
    if (at + 1 < chars.length) {
      setTimeout(() => {
        at++;
        void load();
      }, 500);
    } else {
      finished = true;
      onDone(misses, total);
    }
  }
  const showNext = $derived(!!strokes && !finished && (guide || here >= 2));
</script>

<div class="pad">
  {#if chars.length > 1}<p class="chars" aria-hidden="true">{#each chars as c, i (i)}<span class:now={i === at} class:hidden={i >= at && !guide && !finished}>{i >= at && !guide && !finished ? '□' : c}</span>{/each}</p>{/if}
  {#if strokes === undefined}
    <p class="hint" role="status">{t('Fetching the strokes…')}</p>
  {:else if strokes === null}
    <p class="hint">{t('The strokes of {char} could not be fetched. They need a connection the first time.', { char: chars[at] ?? text })}</p>
    <button class="quiet" onclick={load}>{t('Try again')}</button>
  {:else}
    <svg bind:this={svg} class="plain" viewBox="0 0 100 100" role="img" aria-label={t('Draw stroke {n} of {total}', { n: Math.min(n + 1, strokes.lines.length), total: strokes.lines.length })} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={() => (line = [])}>
      <path class="grid" d="M50 0V100M0 50H100" />
      {#if guide && !finished}{#each strokes.lines.slice(n) as l, i (i)}<path class="ghost" d={path(l)} />{/each}{/if}
      {#each strokes.lines.slice(0, n) as l, i (i)}<path class="done" d={path(l)} />{/each}
      {#if showNext && strokes.lines[n]}<path class="next" d={path(strokes.lines[n])} /><circle class="start" cx={strokes.lines[n][0][0] * 100} cy={strokes.lines[n][0][1] * 100} r="3.2" />{/if}
      {#if line.length}<path class="mine" d={path(line)} />{/if}
    </svg>
    <p class="hint" role="status">{note || t('Stroke {n} of {total}', { n: Math.min(n + 1, strokes.lines.length), total: strokes.lines.length })}</p>
  {/if}
</div>

<style>
  .pad {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }
  svg {
    width: min(300px, 80vw);
    aspect-ratio: 1;
    touch-action: none;
    cursor: crosshair;
  }
  path {
    fill: none;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .grid {
    stroke: var(--hair);
    stroke-width: 0.5;
    stroke-dasharray: 3 3;
  }
  .ghost {
    stroke: color-mix(in srgb, var(--muted) 22%, transparent);
    stroke-width: 6;
  }
  .done {
    stroke: var(--text);
    stroke-width: 6;
  }
  .next {
    stroke: color-mix(in srgb, var(--brass) 65%, transparent);
    stroke-width: 5;
  }
  .start {
    fill: var(--ochre);
  }
  .mine {
    stroke: var(--emerald);
    stroke-width: 5;
  }
  .chars {
    margin: 0;
    font-size: 26px;
    display: flex;
    gap: 6px;
  }
  .chars .now {
    color: var(--ochre);
  }
  .hint {
    margin: 0;
    color: var(--muted);
    text-align: center;
  }
</style>
