<script lang="ts">
  // The deck's subject: what it turns on, the exercises its cards already hold,
  // and exercises Thoth can write from the rest. Nothing is added unseen.
  import { aiReady } from '../ai.svelte';
  import type { Edit } from '../core/types';
  import { language, plural, t } from '../i18n';
  import { plainText } from '../media';
  import { data, editDeck, makeBackup, openPanel, setDeckOptions, snap, ui } from '../store.svelte';
  import { countries, findCountry, type Country } from '../tasks/geo';
  import { kindLine, kindName, subjectLine, subjectName } from '../tasks/names';
  import { guessSubject, studyDefaults, suggestTask } from '../tasks/suggest';
  import { draftTasks, WRITABLE, type Drafted } from '../tasks/thoth';
  import { ALL_KINDS, OFFERS, SUBJECTS, type StudyOptions, type SubjectId, type TaskKind } from '../tasks/types';
  import { roll } from '../tasks/value';
  import { LEVELS } from '../lang/reader';
  import Furi from './Furi.svelte';
  import Icon from './Icon.svelte';
  import TaskView from './TaskView.svelte';

  const deck = $derived(data.decks[ui.deckId!]);
  const chosen = $derived(deck.options.subject);
  const guess = $derived(guessSubject(deck));
  const subject = $derived(chosen ?? guess);
  const study = $derived<StudyOptions>(deck.options.study ?? {});
  let list = $state.raw<Country[]>([]);
  void countries().then((c) => (list = c));

  function choose(s: SubjectId) {
    const defaults = studyDefaults(s, deck);
    const look = deck.options.look;
    setDeckOptions(deck.id, { subject: s, study: { ...defaults, level: study.level }, ...(defaults.tones && !look.furigana ? { look: { ...look, furigana: 'fade' as const } } : {}) });
    drafts = [];
  }
  const set = (patch: Partial<StudyOptions>) => setDeckOptions(deck.id, { study: { ...study, ...patch } });

  const langs = $derived([language(), deck.options.look.lang, deck.options.look.langBack ?? '']);
  /** Exercises the cards' own text already holds. */
  const found = $derived.by<Drafted[]>(() => {
    const country = (n: string) => !!findCountry(list, n, langs);
    const out: Drafted[] = [];
    for (const n of Object.values(deck.notes)) {
      const task = suggestTask(n, subject, country);
      if (task) out.push({ noteId: n.id, task });
    }
    return out;
  });
  const have = $derived.by(() => {
    const m = new Map<TaskKind, number>();
    for (const n of Object.values(deck.notes)) if (n.task) m.set(n.task.kind, (m.get(n.task.kind) ?? 0) + 1);
    return [...m.entries()];
  });

  let drafts = $state.raw<Drafted[]>([]);
  let off = $state<Record<string, boolean>>({});
  let shown = $state('');
  let busy = $state(false);
  let note = $state('');
  let kinds = $state<TaskKind[]>([]);
  const wanted = $derived(kinds.length ? kinds : OFFERS[subject].filter((k) => WRITABLE.includes(k)));
  const plainNotes = $derived(Object.values(deck.notes).filter((n) => !n.task && !n.cloze && !n.occlusion && !n.selfCheck));
  let asked = 0;

  async function write() {
    busy = true;
    note = '';
    try {
      const batch = plainNotes.filter((n) => !drafts.some((d) => d.noteId === n.id)).slice(asked, asked + 12);
      asked += batch.length;
      const r = batch.length ? await draftTasks(deck.name, snap(batch), wanted, study.level) : [];
      drafts = [...drafts, ...r];
      note = r.length ? plural('{n} exercise written. Look it over, then add it.', '{n} exercises written. Look them over, then add them.', r.length) : t('None of these cards fits one of the exercises. Ask again for the next ones.');
    } catch (e) {
      note = e instanceof Error ? e.message : t('Thoth could not answer.');
    } finally {
      busy = false;
    }
  }
  function add(which: Drafted[], ai: boolean) {
    const take = which.filter((d) => !off[d.noteId]);
    if (!take.length) return;
    makeBackup(deck.id, t('Before adding exercises'));
    editDeck(deck.id, take.map((d): Edit => ({ op: 'update', noteId: d.noteId, task: d.task, ...(d.front ? { front: d.front } : {}) })), ai);
    note = plural('{n} exercise added. A backup was made first.', '{n} exercises added. A backup was made first.', take.length);
    if (ai) drafts = [];
    off = {};
  }
</script>

{#snippet rows(which: Drafted[])}
  <ul class="rows">
    {#each which.slice(0, 60) as d (d.noteId)}
      {@const n = deck.notes[d.noteId]}
      {#if n}<li class="plain">
        <label><input type="checkbox" checked={!off[d.noteId]} onchange={(e) => (off = { ...off, [d.noteId]: !e.currentTarget.checked })} /><span><strong dir="auto"><Furi text={plainText(d.front ?? n.front).slice(0, 120)} /></strong><small>{kindName(d.task.kind)}</small></span></label>
        <button class="icon-btn" aria-label={t('Preview')} aria-expanded={shown === d.noteId} onclick={() => (shown = shown === d.noteId ? '' : d.noteId)}><Icon name={shown === d.noteId ? 'up' : 'down'} size={16} /></button>
        {#if shown === d.noteId}<div class="prev"><TaskView task={d.task} deckId={deck.id} vars={d.task.kind === 'value' ? roll(d.task.vars) : {}} /></div>{/if}
      </li>{/if}
    {/each}
  </ul>
  {#if which.length > 60}<p class="fine">{t('and {n} more', { n: which.length - 60 })}</p>{/if}
{/snippet}

<section class="page">
  <header>
    <button class="icon-btn" aria-label={t('Back')} onclick={() => openPanel('options')}><Icon name="back" /></button>
    <div><p class="label">{deck.name}</p><h1 class="display">{t('Subject')}</h1></div>
  </header>
  <p class="fine">{t('The subject sets how lessons present this deck. Any card can still use any exercise, and nothing about when cards come back changes.')}</p>
  {#if !chosen}<p class="plain box">{t('This looks like {subject}. Is that right?', { subject: subjectName(guess) })}</p>{/if}
  <div class="subjects" role="radiogroup" aria-label={t('Subject')}>
    {#each SUBJECTS as s (s)}
      <button class="card" role="radio" aria-checked={chosen === s} class:guess={!chosen && s === guess} onclick={() => choose(s)}><strong>{subjectName(s)}</strong><small>{subjectLine(s)}</small></button>
    {/each}
  </div>

  {#if chosen}
    <p class="label">{t('In this deck')}</p>
    {#if chosen === 'languages'}
      <label class="opt plain"><span><strong>{t('Show the gender of nouns')}</strong><small>{t('A colour and its name beside der, die, das; el, la; le, la; il, la')}</small></span><input type="checkbox" checked={!!study.genders} onchange={(e) => set({ genders: e.currentTarget.checked })} /></label>
      <label class="opt plain"><span><strong>{t('Colour pinyin by tone')}</strong><small>{t('Readings fade as you learn each word (Deck options › Readings)')}</small></span><input type="checkbox" checked={!!study.tones} onchange={(e) => set({ tones: e.currentTarget.checked })} /></label>
      <label class="opt plain"><span><strong>{t('Hear new words first')}</strong><small>{t('A new word is read aloud before you see it (needs reading aloud on)')}</small></span><input type="checkbox" checked={!!study.listenFirst} onchange={(e) => set({ listenFirst: e.currentTarget.checked })} /></label>
      <label class="opt plain"><span><strong>{t('Level')}</strong><small>{t('For stories, conversations and the reader')}</small></span><select class="input" value={study.level ?? ''} onchange={(e) => set({ level: e.currentTarget.value || undefined })}><option value="">{t('Not set')}</option>{#each LEVELS as l (l)}<option>{l}</option>{/each}</select></label>
    {:else if chosen === 'maths' || chosen === 'sciences'}
      <label class="opt plain"><span><strong>{t('Worked example first')}</strong><small>{t('A new kind of problem is shown solved, one step at a time')}</small></span><input type="checkbox" checked={study.worked !== false} onchange={(e) => set({ worked: e.currentTarget.checked })} /></label>
    {:else if chosen === 'music'}
      <label class="opt plain"><span><strong>{t('Names of the notes')}</strong></span><select class="input" value={study.noteNames ?? 'letters'} onchange={(e) => set({ noteNames: e.currentTarget.value as 'letters' | 'solfege' })}><option value="letters">C D E</option><option value="solfege">do re mi</option></select></label>
    {/if}
    {#if have.length}<p class="fine">{have.map(([k, n]) => `${kindName(k)}: ${n}`).join(' · ')}</p>{/if}

    {#if found.length}
      <p class="label">{t('Found in your cards')}</p>
      <p class="fine">{plural('{n} card can be asked in this subject’s own way as it is.', '{n} cards can be asked in this subject’s own way as they are.', found.length)}</p>
      {@render rows(found)}
      <button class="primary" onclick={() => add(found, false)}>{t('Add these exercises')}</button>
    {/if}

    {#if OFFERS[chosen].some((k) => WRITABLE.includes(k))}
      <p class="label">{t('Written by Thoth')} <span class="tag">{t('AI')}</span></p>
      {#if aiReady() && data.ai.noticeSeen}
        <p class="fine">{t('Thoth reads twelve plain cards at a time and writes the steps, dates, tables or key points for those that fit. You look them over first.')}</p>
        <div class="chips">{#each ALL_KINDS.filter((k) => WRITABLE.includes(k)) as k (k)}<button aria-pressed={wanted.includes(k)} title={kindLine(k)} onclick={() => (kinds = wanted.includes(k) ? wanted.filter((x) => x !== k) : [...wanted, k])}>{kindName(k)}</button>{/each}</div>
        <button class="quiet" disabled={busy || !plainNotes.length || !wanted.length} onclick={write}>{busy ? t('Thoth is writing…') : drafts.length ? t('Write more') : t('Write exercises')}</button>
        {#if drafts.length}{@render rows(drafts)}<button class="primary" onclick={() => add(drafts, true)}>{t('Add these exercises')}</button>{/if}
      {:else}
        <p class="fine">{t('With an AI connection (Settings), Thoth can write exercises from your plain cards.')}</p>
      {/if}
    {/if}
    {#if note}<p class="fine" role="status">{note}</p>{/if}
    <p class="fine">{t('To give one card an exercise, open it in Cards and choose under Exercise.')}</p>
  {/if}
</section>

<style>
  .subjects {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(230px, 1fr));
    gap: 8px;
  }
  .subjects button {
    padding: 12px 14px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    text-align: start;
    font: inherit;
    color: var(--text);
    cursor: pointer;
  }
  .subjects button[aria-checked='true'],
  .subjects button.guess {
    border-color: var(--brass);
    background: var(--sel-bg);
  }
  small {
    color: var(--muted);
    font-size: 14px;
    font-weight: 400;
  }
  .opt {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
  }
  .opt span {
    display: flex;
    flex-direction: column;
  }
  .opt input {
    width: 22px;
    height: 22px;
    flex: none;
  }
  .opt select {
    width: auto;
  }
  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .rows li {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    padding: 6px 8px 6px 12px;
  }
  .rows label {
    display: flex;
    gap: 10px;
    align-items: center;
    min-height: 44px;
  }
  .rows label span {
    display: flex;
    flex-direction: column;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .rows input {
    width: 20px;
    height: 20px;
    flex: none;
  }
  .prev {
    grid-column: 1 / -1;
    padding: 8px 4px;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chips button {
    min-height: 40px;
    padding: 0 12px;
    border: 2px solid var(--line);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-size: 15px;
    cursor: pointer;
  }
  .chips button[aria-pressed='true'] {
    background: var(--text);
    color: var(--surface);
  }
</style>
