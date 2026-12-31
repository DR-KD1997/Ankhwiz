<script lang="ts">
  // The exercise of a card, in the card editor: which kind, and what it needs,
  // typed one thing per line. Thoth can fill it in from the card's text.
  import { untrack } from 'svelte';
  import { aiReady } from '../ai.svelte';
  import type { Note } from '../core/types';
  import { t } from '../i18n';
  import { mediaUrl } from '../media';
  import { data } from '../store.svelte';
  import { kindLine, kindName } from '../tasks/names';
  import { suggestTask } from '../tasks/suggest';
  import { fromFields, toFields, type Fields } from '../tasks/text';
  import { draftTasks, WRITABLE } from '../tasks/thoth';
  import { ALL_KINDS, OFFERS, type Task, type TaskKind } from '../tasks/types';
  import { roll } from '../tasks/value';
  import TaskView from './TaskView.svelte';

  let { deckId, value = $bindable(), front, back, pictures }: { deckId: string; value: Task | null; front: string; back: string; pictures: string[] } = $props();
  const deck = $derived(data.decks[deckId]);
  const subject = $derived(deck.options.subject ?? 'general');
  const kinds = $derived([...OFFERS[subject], ...ALL_KINDS.filter((k) => !OFFERS[subject].includes(k))]);
  let kind = $state<TaskKind | ''>(untrack(() => value?.kind ?? ''));
  let f = $state<Fields>(untrack(() => (value ? toFields(value) : {})));
  let busy = $state(false);
  let note = $state('');
  let preview = $state(false);
  let img = $state('');

  function choose(k: TaskKind | '') {
    kind = k;
    note = '';
    const guess = k ? suggestTask({ id: '', front, back } as Note, k === 'equation' ? 'sciences' : k === 'timeline' ? 'history' : k === 'value' ? 'maths' : k === 'points' || k === 'quote' ? 'humanities' : k === 'code' ? 'programming' : k === 'notes' ? 'music' : 'general') : null;
    f = guess && guess.kind === k ? toFields(guess) : k === 'strokes' ? { text: /[\u3400-\u9fff\u3040-\u30ff]/.test(back) ? back : front } : k === 'spot' ? { image: pictures[0] ?? '', x: '0.5', y: '0.5', r: '0.06' } : k === 'code' ? { lang: 'python', ask: 'output', line: '1' } : k === 'notes' ? { ask: 'note' } : k === 'value' ? { tolerance: '1' } : k === 'timeline' ? { near: '5' } : {};
    push();
  }
  function push() {
    value = kind ? fromFields(kind, f) : null;
  }
  const set = (k: string, v: string) => {
    f = { ...f, [k]: v };
    push();
  };
  const missing = $derived(!!kind && !value);

  async function fillIn() {
    if (!kind) return;
    busy = true;
    note = '';
    try {
      const r = await draftTasks(deck.name, [{ id: 'x', front, back }], [kind], deck.options.study?.level);
      if (r[0]) {
        f = toFields(r[0].task);
        push();
        note = r[0].front ? t('Thoth suggests this question, so its numbers can change: {front}', { front: r[0].front }) : t('Filled in by Thoth. Look it over before you save.');
      } else note = t('Thoth found nothing on this card that fits this exercise.');
    } catch (e) {
      note = e instanceof Error ? e.message : t('Thoth could not answer.');
    } finally {
      busy = false;
    }
  }
  $effect(() => {
    if (kind === 'spot' && f.image) void mediaUrl(deckId, f.image).then((u) => (img = u ?? ''));
  });
  function place(e: MouseEvent) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    f = { ...f, x: ((e.clientX - r.left) / r.width).toFixed(3), y: ((e.clientY - r.top) / r.height).toFixed(3) };
    push();
  }
</script>

{#snippet line(k: string, label: string, hint = '', wide = false)}
  <label class="fld" class:wide><span>{label}{#if hint} <small>{hint}</small>{/if}</span><input class="input" value={f[k] ?? ''} oninput={(e) => set(k, e.currentTarget.value)} dir="auto" autocomplete="off" /></label>
{/snippet}
{#snippet area(k: string, label: string, hint = '', rows = 4, mono = false)}
  <label class="fld wide"><span>{label}{#if hint} <small>{hint}</small>{/if}</span><textarea class="input" class:mono {rows} value={f[k] ?? ''} oninput={(e) => set(k, e.currentTarget.value)} dir="auto" spellcheck={!mono}></textarea></label>
{/snippet}

<div class="te">
  <label class="fld wide"><span class="label">{t('Exercise')}</span>
    <select class="input" value={kind} onchange={(e) => choose(e.currentTarget.value as TaskKind | '')}>
      <option value="">{t('Ordinary card: question and answer')}</option>
      {#each kinds as k (k)}<option value={k}>{kindName(k)}</option>{/each}
    </select>
    {#if kind}<small>{kindLine(kind)}</small>{/if}
  </label>
  {#if kind}
    {#if kind === 'value'}
      {@render line('value', t('Value'), t('a number, or a formula such as 0.5*a*t^2'))}
      {@render line('unit', t('Unit'), t('m/s^2, kg, °C…'))}
      {@render line('tolerance', t('Allowed either side, %'))}
      {@render area('vars', t('Numbers that change'), t('one per line: a = 2..6. Write {a} in the question.'), 2)}
      {@render area('steps', t('Worked solution'), t('one step per line; {a} and {= a*t} show this time’s numbers'), 3)}
    {:else if kind === 'order'}{@render area('items', t('Steps in the right order'), t('one per line'), 5)}
    {:else if kind === 'sort'}{@render area('groups', t('Groups'), t('one per line: Mammals: whale, bat, dog'), 4)}
    {:else if kind === 'match'}{@render area('pairs', t('Pairs'), t('one per line: cause | effect'), 4)}
    {:else if kind === 'equation'}{@render line('equation', t('Balanced equation'), '2H2 + O2 -> 2H2O', true)}
    {:else if kind === 'timeline'}{@render line('year', t('Year'), t('−44 for 44 BC'))}{@render line('near', t('Years out that still count as nearly right'))}{@render area('events', t('Events shown beside it'), t('optional, one per line: 1905 | name'), 3)}
    {:else if kind === 'map'}{@render line('country', t('Country'))}{@render line('place', t('Or a place'), t('latitude, longitude: -33.9, 18.4'))}
    {:else if kind === 'table'}{@render line('cols', t('Columns'), t('singular | plural'), true)}{@render area('rows', t('Rows'), t('one per line: yo | hablo'), 6)}
    {:else if kind === 'pair'}{@render line('words', t('Two words that sound alike'), 'ship | sheep', true)}
    {:else if kind === 'strokes'}{@render line('text', t('Characters to write'), '', true)}
    {:else if kind === 'code'}
      <label class="fld"><span>{t('Ask for')}</span><select class="input" value={f.ask} onchange={(e) => set('ask', e.currentTarget.value)}><option value="output">{t('What it prints')}</option><option value="line">{t('The missing line')}</option><option value="write">{t('The whole code, checked by running it')}</option></select></label>
      {@render line('lang', t('Language'), 'python, javascript…')}
      {@render area('code', f.ask === 'write' ? t('Model answer') : t('Code'), '', 6, true)}
      {#if f.ask === 'line'}{@render line('line', t('Number of the missing line'))}{:else}{@render area('output', t('What it prints'), '', 2, true)}{/if}
    {:else if kind === 'notes'}
      {@render line('abc', t('Music in ABC notation'), 'C E · ^F · c')}
      <label class="fld"><span>{t('Ask for')}</span><select class="input" value={f.ask} onchange={(e) => set('ask', e.currentTarget.value)}><option value="note">{t('The note')}</option><option value="interval">{t('The interval')}</option></select></label>
    {:else if kind === 'points'}{@render area('points', t('Key points'), t('one per line'), 4)}{@render line('need', t('Points needed'), t('empty: three of four'))}
    {:else if kind === 'quote'}{@render area('text', t('The exact words'), '', 4)}
    {:else if kind === 'compare'}{@render line('a', t('First'))}{@render line('b', t('Second'))}{@render area('aspects', t('What is compared'), t('one per line: outcome | for the first | for the second'), 4)}
    {:else if kind === 'spot'}
      <label class="fld wide"><span>{t('Picture')} <small>{t('add it under Question pictures first')}</small></span><select class="input" value={f.image} onchange={(e) => set('image', e.currentTarget.value)}><option value="" disabled>{t('Choose a picture')}</option>{#each pictures as p (p)}<option value={p}>{p}</option>{/each}</select></label>
      {#if img && f.image}
        <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
        <div class="place wide" onclick={place}><img src={img} alt="" /><span style="left:{Number(f.x) * 100}%;top:{Number(f.y) * 100}%;width:{Number(f.r) * 200}%"></span></div>
        <label class="fld wide"><span>{t('Size of the place')}</span><input type="range" min="0.02" max="0.25" step="0.01" value={f.r} oninput={(e) => set('r', e.currentTarget.value)} /></label>
      {/if}
    {/if}
    <div class="acts wide">
      {#if aiReady() && data.ai.noticeSeen && WRITABLE.includes(kind)}<button type="button" class="quiet" disabled={busy || !front.trim()} onclick={fillIn}>{busy ? t('Thoth is writing…') : t('Fill it in with Thoth')}</button>{/if}
      {#if value}<button type="button" class="quiet" aria-expanded={preview} onclick={() => (preview = !preview)}>{t('Preview')}</button>{/if}
    </div>
    {#if note}<p class="note wide" role="status">{note}</p>{/if}
    {#if missing}<p class="note wide">{t('Something is still missing, so the card stays an ordinary one for now.')}</p>{/if}
    {#if preview && value}<div class="prev plain wide"><TaskView task={value} {deckId} vars={value.kind === 'value' ? roll(value.vars) : {}} lang={deck.options.look.langBack || deck.options.look.lang} /></div>{/if}
  {/if}
</div>

<style>
  .te {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
    padding: 12px;
    border: 2px solid var(--hair);
  }
  .wide {
    grid-column: 1 / -1;
  }
  .fld {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    font-weight: 600;
  }
  small,
  .note {
    color: var(--muted);
    font-weight: 400;
    font-size: 14px;
    margin: 0;
  }
  .input {
    width: 100%;
    font-weight: 400;
  }
  .mono {
    font-family: ui-monospace, Consolas, monospace;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .place {
    position: relative;
    cursor: crosshair;
  }
  .place img {
    display: block;
    width: 100%;
  }
  .place span {
    position: absolute;
    aspect-ratio: 1;
    transform: translate(-50%, -50%);
    border: 4px solid var(--ochre);
    border-radius: 50%;
    pointer-events: none;
  }
  .prev {
    padding: 12px;
  }
</style>
