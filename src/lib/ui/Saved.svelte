<script lang="ts">
  // Cards saved during lessons: explained once Thoth can be reached, checked
  // when they are in doubt, put right without losing progress, and cleared.
  import { aiReady } from '../ai.svelte';
  import { plural, t } from '../i18n';
  import { plainText } from '../media';
  import { applyFix, checkSaved, explainSaved, isDoubt, removeSaved, restoreSaved, savedFor, toExplain, type Reason, type SavedCard } from '../saved';
  import { data, openPanel, snap, ui } from '../store.svelte';
  import Furi from './Furi.svelte';
  import Icon from './Icon.svelte';

  const deck = $derived(data.decks[ui.deckId!]);
  const all = $derived(savedFor(deck.id));
  const ai = $derived(aiReady() && data.ai.noticeSeen);
  let tab = $state<'all' | 'explain' | 'doubt'>('all');
  const waiting = $derived(all.filter(toExplain));
  const doubts = $derived(all.filter(isDoubt));
  const list = $derived(tab === 'all' ? all : tab === 'explain' ? all.filter((x) => x.why.includes('explain')) : doubts);
  let open = $state('');
  let busy = $state<Record<string, string>>({});
  let live = $state<Record<string, string>>({});
  let error = $state('');
  let checking = $state('');
  let undo = $state<{ text: string; run: () => void } | null>(null);
  const current = $derived(all.find((x) => x.id === checking));

  const WHY: Record<Reason, string> = { explain: t('Explain it later'), wrong: t('The answer may be wrong'), unclear: t('The question is unclear'), look: t('Just look again') };
  const when = (at: number) => new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

  async function explain(x: SavedCard) {
    busy = { ...busy, [x.id]: 'explain' };
    error = '';
    try {
      await explainSaved(x, (s) => (live = { ...live, [x.id]: s }));
      open ||= x.id;
    } catch (e) {
      error = e instanceof Error ? t(e.message) : t('No explanation could be fetched.');
    } finally {
      busy = { ...busy, [x.id]: '' };
    }
  }
  /** All of them at once, a few side by side. */
  async function explainAll() {
    const todo = [...waiting];
    await Promise.all(Array.from({ length: 3 }, async () => {
      for (let x = todo.shift(); x; x = todo.shift()) await explain(x);
    }));
  }
  async function check(x: SavedCard) {
    checking = x.id;
    if (x.verdict) return;
    busy = { ...busy, [x.id]: 'check' };
    error = '';
    try {
      await checkSaved(x);
    } catch (e) {
      error = e instanceof Error ? t(e.message) : t('Thoth could not answer.');
    } finally {
      busy = { ...busy, [x.id]: '' };
    }
  }
  function clear(x: SavedCard) {
    const kept = snap(x);
    removeSaved([x.id]);
    checking = '';
    undo = { text: t('Cleared.'), run: () => restoreSaved([kept]) };
  }
  function fix(x: SavedCard) {
    const v = x.verdict!;
    const back = applyFix(x, { front: v.front, back: v.back, extra: v.extra }, 'thoth');
    checking = '';
    undo = { text: t('Card corrected. Its progress is unchanged.'), run: back };
  }
  function edit(x: SavedCard) {
    ui.editNote = x.noteId;
    openPanel('contents');
  }
</script>

<section class="page">
  <header>
    <button class="icon-btn" aria-label={t('Back')} onclick={() => (checking ? (checking = '') : openPanel('path'))}><Icon name="back" /></button>
    <div><p class="label">{deck.name}</p><h1 class="display">{current ? t('Check a card') : t('Saved for later')}</h1></div>
  </header>

  {#if undo}<div class="toast plain" role="status"><span>{undo.text}</span><button class="quiet" onclick={() => (undo!.run(), (undo = null))}>{t('Undo')}</button></div>{/if}
  {#if error}<p class="bad" role="alert">{error}</p>{/if}

  {#if current}
    {@const n = deck.notes[current.noteId]}
    {@const v = current.verdict}
    {#if n}
      <div class="card box"><p class="q" dir="auto"><Furi text={plainText(n.front)} /></p><hr /><p dir="auto" class:struck={v?.back}><Furi text={plainText(n.back)} /></p>{#if v?.back}<p class="new" dir="auto">{v.back}</p>{/if}</div>
      <p class="fine">{current.why.map((w) => WHY[w]).join(' · ')}{current.note ? ` · “${current.note}”` : ''}{current.given ? ' · ' + t('You wrote: {given}', { given: current.given }) : ''}</p>
      {#if busy[current.id] === 'check'}
        <p class="plain box" role="status">{t('Thoth is reading…')}</p>
      {:else if v}
        <div class="plain box">
          <p class="label">{t('Thoth')} <span class="tag">{t('AI')}</span></p>
          <p><strong>{v.result === 'ok' ? t('The card is right.') : v.result === 'change' ? t('I would change it.') : t('I can’t be sure.')}</strong> {v.why}</p>
          {#if v.front}<p><span class="label">{t('Question')}</span><br /><s dir="auto">{n.front}</s><br /><span class="new" dir="auto">{v.front}</span></p>{/if}
          {#if v.extra}<p><span class="label">{t('Extra')}</span><br /><span dir="auto">{v.extra}</span></p>{/if}
        </div>
        {#if v.dictionary}<div class="plain box"><p class="label">{t('Your dictionary')} · {v.dictionary.title}</p><ol>{#each v.dictionary.meanings as m, i (i)}<li dir="auto">{m}</li>{/each}</ol></div>{/if}
        {#if v.result === 'change'}<button class="primary" onclick={() => fix(current)}>{t('Use the suggested answer')}</button>{/if}
        <div class="pair">
          <button class="quiet" onclick={() => edit(current)}>{t('Edit by hand')}</button>
          <button class="quiet" onclick={() => clear(current)}>{t('Keep it as it is')}</button>
        </div>
        <p class="fine">{t('Correcting a card never resets its progress. The old wording stays in its history.')}</p>
      {:else}
        <button class="primary" onclick={() => check(current)}>{t('Try again')}</button>
      {/if}
    {/if}
  {:else}
    {#if waiting.length}
      <div class="plain bar">
        <span>{ai ? plural('Thoth can explain {n} card now.', 'Thoth can explain {n} cards now.', waiting.length) : t('Thoth explains these once an AI connection is set up in Settings.')}</span>
        {#if ai}<button class="primary" disabled={Object.values(busy).some(Boolean)} onclick={explainAll}>{waiting.length === 1 ? t('Explain it') : waiting.length === 2 ? t('Explain both') : t('Explain all')}</button>{/if}
      </div>
    {/if}
    <div class="seg" role="group" aria-label={t('Show')}>
      <button aria-pressed={tab === 'all'} onclick={() => (tab = 'all')}>{t('All')} ({all.length})</button>
      <button aria-pressed={tab === 'explain'} onclick={() => (tab = 'explain')}>{t('To explain')} ({waiting.length})</button>
      <button aria-pressed={tab === 'doubt'} onclick={() => (tab = 'doubt')}>{t('Doubts')} ({doubts.length})</button>
    </div>
    {#each list as x (x.id)}
      {@const n = deck.notes[x.noteId]}
      {#if n}
        <div class="card item">
          <button class="head" aria-expanded={open === x.id} onclick={() => (open = open === x.id ? '' : x.id)}>
            <span class="grow"><span dir="auto"><strong><Furi text={plainText(n.front)} /></strong> · <Furi text={plainText(n.back)} /></span><small>{x.why.map((w) => WHY[w]).join(' · ')} · {when(x.at)}</small></span>
            <Icon name={open === x.id ? 'up' : 'down'} size={16} />
          </button>
          {#if open === x.id || busy[x.id]}
            <div class="body">
              {#if x.note}<p class="fine">{t('Your note: “{note}”', { note: x.note })}</p>{/if}
              {#if x.given}<p class="fine">{t('You wrote: {given}', { given: x.given })}</p>{/if}
              {#if x.explanation || busy[x.id] === 'explain'}<div class="plain box"><p class="label">{t('Thoth explains')} <span class="tag">{t('AI')}</span></p><p class="pre">{x.explanation || live[x.id] || t('Thoth is thinking…')}</p></div>{/if}
              <div class="acts">
                {#if ai && !x.explanation && !busy[x.id]}<button class="quiet" onclick={() => explain(x)}>{t('Explain this')}</button>{/if}
                {#if ai}<button class="quiet" disabled={!!busy[x.id]} onclick={() => check(x)}>{t('Check with Thoth')}</button>{/if}
                <button class="quiet" onclick={() => edit(x)}>{t('Edit card')}</button>
                <button class="quiet" onclick={() => clear(x)}>{t('Done, clear it')}</button>
              </div>
            </div>
          {/if}
        </div>
      {/if}
    {:else}
      <p class="fine">{t('Nothing saved here. Tap the bookmark after answering a card in a lesson to save it.')}</p>
    {/each}
  {/if}
</section>

<style>
  .item {
    display: flex;
    flex-direction: column;
  }
  .head {
    min-height: 56px;
    padding: 8px 12px;
    display: flex;
    align-items: center;
    gap: 10px;
    border: 0;
    background: transparent;
    color: var(--text);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .grow {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    overflow-wrap: anywhere;
  }
  small {
    color: var(--muted);
    font-size: 14px;
  }
  .body {
    padding: 0 12px 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .acts {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .bar,
  .toast {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    padding: 10px 12px;
  }
  .q {
    font-size: 20px;
    font-weight: 600;
  }
  .struck {
    text-decoration: line-through;
    color: var(--muted);
  }
  .new {
    color: var(--ok-line);
    font-weight: 600;
  }
  .pre {
    white-space: pre-wrap;
  }
  .bad {
    margin: 0;
    color: var(--off-line);
  }
</style>
