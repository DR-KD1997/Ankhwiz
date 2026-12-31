<script lang="ts">
  // Choosing a model, laid out like the language list: a field that opens a
  // searched list, with the best value first, then the strongest, then every
  // other model the service offers, each with what it would cost.
  import type { ModelInfo } from '../core/types';
  import { t } from '../i18n';
  import { choices, costOf, grouped, money, perMillion, SCORES_FROM, type Choice, type Job } from '../models';
  import Icon from './Icon.svelte';

  let {
    job,
    value,
    models,
    prices,
    free = false,
    label,
    emptyLabel = '',
    loading = false,
    onOpen,
    onPick,
  }: { job: Job; value: string; models: ModelInfo[]; prices: ModelInfo[]; /** A model on this computer costs nothing. */ free?: boolean; label: string; emptyLabel?: string; loading?: boolean; onOpen?: () => void; onPick: (id: string) => void } = $props();

  let open = $state(false);
  let query = $state('');
  let search = $state<HTMLInputElement>();
  const list = $derived(choices(models, prices, free));
  const g = $derived(grouped(list, job, query));
  const current = $derived(list.find((c) => c.id === value));
  const groups = $derived(
    free || !list.some((c) => c.score !== null)
      ? [{ id: 'all', title: t('Models'), why: '', list: [...g.best, ...g.strongest, ...g.rest].sort((a, b) => a.name.localeCompare(b.name)) }]
      : [
          { id: 'best', title: t('Best value'), why: job === 'quick' ? t('Most quality for the money, for explanations and marking.') : t('Most quality for the money, for writing cards and stories.'), list: g.best },
          { id: 'strong', title: t('Strongest'), why: t('Better answers, at a higher price.'), list: g.strongest },
          { id: 'rest', title: t('Every other model'), why: t('A to Z.'), list: g.rest },
        ],
  );
  const typed = $derived(query.trim() && !/\s/.test(query.trim()) && !list.some((c) => c.id === query.trim()) ? query.trim() : '');
  const cost = (c: Choice) => costOf(c, job);
  const line = (c: Choice) =>
    [c.maker, c.score !== null ? t('score {n}', { n: c.score }) : '', free ? t('free, on this computer') : c.priceIn !== null && c.priceOut !== null ? t('{a} in, {b} out per 1M tokens', { a: perMillion(c.priceIn), b: perMillion(c.priceOut) }) : t('price not known')].filter(Boolean).join(' · ');
  const summary = $derived.by(() => {
    if (!current) return '';
    const c = cost(current);
    const kind = g.best.includes(current) ? t('Best value') : g.strongest.includes(current) ? t('Strongest') : current.maker;
    if (free) return t('free, on this computer');
    return c === null ? kind : `${kind} · ${job === 'quick' ? t('about {x} per 1,000 explanations', { x: money(c) }) : t('about {x} per 1,000 cards written', { x: money(c) })}`;
  });
  const hue = (s: string) => ((s.charCodeAt(0) || 0) * 67 + (s.charCodeAt(1) || 0) * 29) % 360;

  function toggle() {
    open = !open;
    query = '';
    if (!open) return;
    onOpen?.();
    queueMicrotask(() => search?.focus());
  }
  function pick(id: string) {
    onPick(id);
    open = false;
  }
  function onKey(e: KeyboardEvent) {
    if (e.key === 'Escape' && open) {
      e.stopPropagation();
      open = false;
    }
  }
</script>

{#snippet badge(name: string)}<span class="badge" aria-hidden="true" style="--h:{hue(name)}">{(name || '?')[0].toUpperCase()}</span>{/snippet}

<div class="mp" onkeydown={onKey} role="presentation">
  <button class="mp-btn" type="button" aria-expanded={open} aria-label="{label}: {value ? `${current?.name ?? value} ${summary}`.trim() : emptyLabel || t('Choose a model')}" onclick={toggle}>
    {#if value}
      {@render badge(current?.maker || value)}
      <span class="nm"><strong>{current?.name ?? value}</strong>{#if summary}<small>{summary}</small>{/if}</span>
    {:else}
      <span class="nm muted">{emptyLabel || t('Choose a model')}</span>
    {/if}
    <Icon name={open ? 'up' : 'down'} size={16} />
  </button>
  {#if open}
    <div class="mp-panel" role="dialog" aria-label={label}>
      <input class="input" type="search" bind:this={search} bind:value={query} placeholder={t('Search: a model or provider')} aria-label={t('Search models')} autocomplete="off" spellcheck="false" />
      {#if !free}<p class="unit"><span>{job === 'quick' ? t('Cost per 1,000 explanations, estimated') : t('Cost per 1,000 cards written, estimated')}</span><b>{t('Cost')}</b></p>{/if}
      <div class="mp-list">
        {#if emptyLabel && !query}<button class="mp-row" type="button" aria-pressed={!value} onclick={() => pick('')}><span class="badge none" aria-hidden="true"></span><span class="nm">{emptyLabel}</span></button>{/if}
        {#if typed}<button class="mp-row" type="button" onclick={() => pick(typed)}>{@render badge(typed)}<span class="nm"><strong>{t('Use {typed}', { typed })}</strong><small>{t('the full name, as the service writes it')}</small></span></button>{/if}
        {#each groups as group (group.id)}
          {#if group.list.length}
            <p class="mp-head">{group.title}{#if group.why}<small>{group.why}</small>{/if}</p>
            {#each group.list as c (c.id)}
              {@const x = cost(c)}
              <button class="mp-row" type="button" aria-pressed={c.id === value} onclick={() => pick(c.id)}>
                {@render badge(c.maker || c.id)}
                <span class="nm"><strong>{c.name}</strong><small>{line(c)}</small></span>
                {#if !free && x !== null}<span class="cost"><b>{money(x)}</b><small>{t('per 1k')}</small></span>{/if}
              </button>
            {/each}
          {/if}
        {/each}
        {#if loading && !list.length}<p class="hint" role="status">{t('Fetching the list…')}</p>
        {:else if !list.length}<p class="hint">{t('Connect first to see the models, or type a full model name.')}</p>
        {:else if !groups.some((x) => x.list.length) && !typed}<p class="hint">{t('No model matches “{query}”. A full model name can be typed too.', { query })}</p>{/if}
      </div>
      {#if !free}<p class="unit">{t('Scores: BenchLM, {date}. Prices: {source}.', { date: new Date(SCORES_FROM).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }), source: models.some((m) => m.priceIn !== undefined) ? t('your service') : t('OpenRouter’s public list') })}</p>{/if}
    </div>
  {/if}
</div>

<style>
  .mp {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .mp-btn,
  .mp-row {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 6px 10px;
    background: var(--surface);
    color: var(--text);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .mp-btn {
    min-height: 56px;
    border: 2px solid var(--line);
  }
  .nm {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    overflow-wrap: anywhere;
  }
  .nm strong {
    font-weight: 600;
  }
  small,
  .muted,
  .unit,
  .hint {
    color: var(--muted);
    font-size: 13px;
    font-weight: 400;
  }
  .badge {
    flex: none;
    width: 30px;
    height: 30px;
    display: grid;
    place-items: center;
    border: 2px solid var(--line);
    background: hsl(var(--h) 45% 80%);
    color: #1f1a14;
    font-weight: 700;
    font-size: 14px;
  }
  .badge.none {
    background: transparent;
    border-style: dashed;
  }
  .mp-panel {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: 8px;
    border: 2px solid var(--line);
    background: var(--surface);
  }
  .unit {
    margin: 2px 4px 0;
    display: flex;
    justify-content: space-between;
    gap: 8px;
  }
  .mp-list {
    max-height: 420px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
  }
  .mp-head {
    margin: 10px 4px 2px;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--muted);
    display: flex;
    flex-direction: column;
  }
  .mp-head small {
    text-transform: none;
    letter-spacing: 0;
  }
  .mp-row {
    flex: none;
    min-height: 56px;
    padding: 6px;
    border: 0;
    border-bottom: 1px solid var(--hair);
    background: transparent;
  }
  .mp-row[aria-pressed='true'] {
    background: var(--sel-bg);
  }
  .cost {
    flex: none;
    min-width: 54px;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
  }
  .hint {
    margin: 8px 4px;
  }
</style>
