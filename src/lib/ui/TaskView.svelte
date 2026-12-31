<script lang="ts">
  // An exercise with its answer showing: on the first meeting with a card, as
  // the worked example, and after answering.
  import { language, t } from '../i18n';
  import { langName } from '../languages';
  import { speak } from '../speech';
  import { data } from '../store.svelte';
  import { countries, countryName, findCountry, type Country } from '../tasks/geo';
  import { yearText } from '../tasks/mark';
  import { interval, intervalName, noteName, notesOf } from '../tasks/music';
  import type { Task } from '../tasks/types';
  import { evaluate, fill, show } from '../tasks/value';
  import CodeView from './CodeView.svelte';
  import Icon from './Icon.svelte';
  import Media from './Media.svelte';
  import Staff from './Staff.svelte';
  import WorldMap from './WorldMap.svelte';

  let { task, deckId, vars = {}, lang = '', stepwise = false, chemical = (s: string) => s.replace(/(?<=[A-Za-z)\]])\d+/g, (m) => [...m].map((c) => '₀₁₂₃₄₅₆₇₈₉'[+c]).join('')) }: { task: Task; deckId: string; vars?: Record<string, number>; lang?: string; /** Steps come one tap at a time. */ stepwise?: boolean; chemical?: (s: string) => string } = $props();
  let open = $state(1);
  const steps = $derived(task.kind === 'value' ? (task.steps ?? []).map((s) => fill(s, vars)) : []);
  const names = $derived(data.decks[deckId]?.options.study?.noteNames ?? 'letters');
  let country = $state<Country | null>(null);
  $effect(() => {
    if (task.kind !== 'map' || !task.country) return;
    const name = task.country;
    void countries().then((l) => (country = findCountry(l, name, [language(), lang])));
  });
</script>

{#if task.kind === 'value'}
  {@const x = evaluate(task.value, vars)}
  {#if steps.length}
    <ol class="steps">
      {#each stepwise ? steps.slice(0, open) : steps as s, i (i)}<li>{s}</li>{/each}
    </ol>
    {#if stepwise && open < steps.length}<button class="quiet" onclick={() => open++}>{t('Next step')} ({open + 1}/{steps.length})</button>{/if}
  {/if}
  {#if x !== null && (!stepwise || open >= steps.length)}<p class="result"><strong>{show(x)}{task.unit && !/^[°%]/.test(task.unit) ? ' ' : ''}{task.unit ?? ''}</strong></p>{/if}
{:else if task.kind === 'order'}
  <ol class="steps">{#each task.items as s (s)}<li>{s}</li>{/each}</ol>
{:else if task.kind === 'sort'}
  <div class="groups">{#each task.groups as g (g.name)}<div class="plain"><strong>{g.name}</strong><ul>{#each g.items as i (i)}<li>{i}</li>{/each}</ul></div>{/each}</div>
{:else if task.kind === 'match'}
  <ul class="pairs">{#each task.pairs as p (p[0])}<li><span>{p[0]}</span><span aria-hidden="true">→</span><span>{p[1]}</span></li>{/each}</ul>
{:else if task.kind === 'equation'}
  <p class="result"><strong>{chemical(task.equation.replace(/<=>|<->/g, '⇌').replace(/->|=>/g, '→'))}</strong></p>
{:else if task.kind === 'timeline'}
  <p class="result"><strong>{yearText(task.year)}</strong></p>
{:else if task.kind === 'map'}
  <WorldMap done answer={country?.id ?? ''} target={task.country ? null : { lat: task.lat!, lon: task.lon! }} />
  {#if country}<p class="result">{countryName(country, language())}</p>{/if}
{:else if task.kind === 'table'}
  <div class="wide"><table>
    {#if task.cols.some(Boolean)}<thead><tr><td></td>{#each task.cols as c, i (i)}<th scope="col">{c}</th>{/each}</tr></thead>{/if}
    <tbody>{#each task.rows as r, i (i)}<tr><th scope="row">{r.name}</th>{#each r.cells as c, j (j)}<td dir="auto">{c}</td>{/each}</tr>{/each}</tbody>
  </table></div>
{:else if task.kind === 'pair'}
  <div class="two">{#each task.words as w (w)}<button class="quiet" onclick={() => speak(w, lang)}><Icon name="sound" size={18} /> {w}</button>{/each}</div>
{:else if task.kind === 'strokes'}
  <p class="big" lang={lang || undefined}>{task.text}</p>
{:else if task.kind === 'code'}
  {#if task.code}<CodeView code={task.code} lang={task.lang} />{/if}
  {#if task.output}<div class="out plain"><span class="label">{t('It prints')}</span><pre>{task.output}</pre></div>{/if}
{:else if task.kind === 'notes'}
  {@const ns = notesOf(task.abc)}
  <Staff abc={task.abc} />
  <p class="result"><strong>{task.ask === 'interval' && ns.length > 1 ? intervalName(interval(ns[0], ns[1]).id) : ns.map((n) => noteName(n, names)).join(' ')}</strong></p>
{:else if task.kind === 'points'}
  <ul class="ticks">{#each task.points as p (p)}<li>{p}</li>{/each}</ul>
{:else if task.kind === 'quote'}
  <blockquote dir="auto">{task.text}</blockquote>
{:else if task.kind === 'compare'}
  <div class="wide"><table>
    <thead><tr><td></td><th scope="col">{task.a}</th><th scope="col">{task.b}</th></tr></thead>
    <tbody>{#each task.aspects as a, i (i)}<tr><th scope="row">{a.aspect}</th><td>{a.a}</td><td>{a.b}</td></tr>{/each}</tbody>
  </table></div>
{:else if task.kind === 'spot'}
  <Media {deckId} names={[task.image]} />
{/if}
{#if task.kind === 'pair' && lang}<p class="fine">{langName(lang)}</p>{/if}

<style>
  ol,
  ul {
    margin: 0;
    padding-inline-start: 1.4em;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .steps li,
  .ticks li {
    overflow-wrap: anywhere;
  }
  .result,
  .fine,
  .big {
    margin: 0;
  }
  .fine {
    color: var(--muted);
    font-size: 14px;
  }
  .big {
    font-size: 64px;
    line-height: 1.2;
    text-align: center;
  }
  .groups {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 10px;
  }
  .groups > div {
    padding: 10px 12px;
  }
  .pairs {
    list-style: none;
    padding: 0;
  }
  .pairs li {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    gap: 10px;
  }
  .wide {
    overflow-x: auto;
  }
  table {
    border-collapse: collapse;
    width: 100%;
  }
  th,
  td {
    padding: 8px 10px;
    border-bottom: 1px solid var(--hair);
    text-align: start;
    vertical-align: top;
  }
  tbody th {
    font-weight: 400;
    color: var(--muted);
  }
  .two {
    display: flex;
    gap: 10px;
  }
  .two button {
    flex: 1;
    display: inline-flex;
    gap: 8px;
    align-items: center;
    justify-content: center;
  }
  .out {
    padding: 8px 12px;
  }
  pre {
    margin: 4px 0 0;
    overflow-x: auto;
    font-family: ui-monospace, Consolas, monospace;
  }
  blockquote {
    margin: 0;
    padding-inline-start: 14px;
    border-inline-start: 4px solid var(--brass);
    white-space: pre-wrap;
  }
</style>
