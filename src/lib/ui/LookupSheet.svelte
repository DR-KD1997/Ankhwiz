<script lang="ts">
  // The look-up sheet: what a tapped word means, in layers. Your deck first
  // (cards you already have), then your dictionaries, then Thoth's meaning in
  // this sentence (only when asked, as it uses the AI connection). From here
  // a new word can become a card, with the sentence it came from.
  import { onMount } from 'svelte';
  import { aiReady, ask, askThoth as askOwn } from '../ai.svelte';
  import { languageInEnglish, t } from '../i18n';
  import { dictionaries, howSaid, lookUpWord, type Found } from '../dictionary';
  import { contour } from '../lang/pitch';
  import { genderOf } from '../lang/gender';
  import GenderMark from './GenderMark.svelte';
  import { deckMatches, dictsOn, lookupSettings } from '../lookup.svelte';
  import { addMined } from '../mining';
  import { speak } from '../speech';
  import { data } from '../store.svelte';
  import Furi from './Furi.svelte';
  import Icon from './Icon.svelte';

  let { text, sentence, lang, deckId, asked = false, onHelped, onClose }: { text: string; sentence: string; lang: string; deckId: string; asked?: boolean; onHelped?: () => void; onClose: () => void } = $props();

  const deck = $derived(data.decks[deckId]);
  const settings = lookupSettings();
  let shownAnyway = $state(false);
  const gate = $derived(asked && !shownAnyway);
  const blocked = $derived(asked && settings.asked === 'block');

  let found = $state<Found[] | null>(null);
  let thoth = $state('');
  let thinking = $state(false);
  let thothError = $state('');
  const forms = $derived([text, ...(found ?? []).map((f) => f.word)]);
  const mine = $derived(deck ? deckMatches(deck, forms) : []);
  let adding = $state(false);
  let addFront = $state('');
  let addBack = $state('');
  let added = $state('');

  /** The language meanings are written in: the deck's other side, or the app's. */
  const meaningLang = $derived.by(() => {
    const l = deck?.options.look;
    const other = l && lang && lang === (l.langBack || '') ? l.lang : l?.langBack;
    const code = other || '';
    if (!code) return languageInEnglish();
    try {
      return new Intl.DisplayNames(['en'], { type: 'language' }).of(code) ?? languageInEnglish();
    } catch {
      return languageInEnglish();
    }
  });

  async function load() {
    try {
      dictCount = (await dictionaries()).length;
      const only = await dictsOn();
      found = await lookUpWord(text, lang, only);
      const best = found[0];
      said = await howSaid(best?.word ?? text, best?.reading ?? '', only);
    } catch {
      found = [];
    }
    const meanings = (found ?? []).reduce((n, f) => n + f.meanings.length, 0);
    if (!gate && settings.thoth === 'auto' && aiReady() && (meanings === 0 || meanings > 1)) void askThoth();
  }
  let dictCount = $state(0);
  /** How the word is said: pitch accent and IPA from a dictionary, or IPA from Thoth when asked. */
  let said = $state<{ pitch: { reading: string; accent: number }[]; ipa: string[] }>({ pitch: [], ipa: [] });
  let ipaBusy = $state(false);
  async function askIpa() {
    ipaBusy = true;
    try {
      const r = (await askOwn([{ role: 'system', content: 'Give the pronunciation of the word in IPA between slashes, in the standard accent of its language, and nothing else.' }, { role: 'user', content: `${text} (language: ${lang || 'unknown'}; in: ${sentence})` }], { own: false, temperature: 0 })).trim();
      said = { ...said, ipa: [r.split('\n')[0].slice(0, 80)] };
    } catch (e) {
      thothError = e instanceof Error ? e.message : t('Thoth could not answer.');
    } finally {
      ipaBusy = false;
    }
  }
  onMount(() => void load());

  async function askThoth() {
    if (!deck || thinking) return;
    thinking = true;
    thothError = '';
    try {
      thoth = (await ask<string>('lookup', deck, { word: text, sentence, lang: meaningLang }, (s) => (thoth = s))).trim();
    } catch (e) {
      thothError = e instanceof Error ? e.message : t('Thoth could not answer.');
    } finally {
      thinking = false;
    }
  }

  function reveal() {
    shownAnyway = true;
    onHelped?.();
  }

  function startAdding() {
    const best = found?.[0];
    addFront = best && !best.via && best.word.toLowerCase() === text.toLowerCase() ? (best.reading && best.reading !== best.word ? `${best.word}[${best.reading}]` : best.word) : best?.via ? best.word : text;
    addBack = best?.meanings.slice(0, 2).join('; ') || thoth || '';
    adding = true;
  }
  async function addCard() {
    const id = await addMined(deckId, { front: addFront, back: addBack, sentence: sentence !== text ? sentence : '' });
    if (id) {
      added = t('Added to “{unit}”.', { unit: t('New from reading') });
      adding = false;
    } else added = t('The card needs a question and an answer.');
  }
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && (e.stopPropagation(), onClose())} />
<button type="button" class="veil" aria-label={t('Close look-up')} onclick={onClose}></button>
<div class="sheet" role="dialog" aria-modal="true" aria-label={t('Look-up: {word}', { word: text })}>
  {#if gate && blocked}
    <h2>{t('That’s part of the question')}</h2>
    <p>{t('Looking up the words a card asks about is off during questions (Settings › Word look-up). It opens once you’ve answered.')}</p>
    <button class="primary" onclick={onClose}>{t('Back to the question')}</button>
  {:else if gate}
    <h2>{t('That’s part of the question')}</h2>
    <p>{@html t('Looking up <strong>{word}</strong> now counts as help, so this card won’t move up a stage, just as when you peek at a hidden reading.', { word: text.replace(/</g, '&lt;') })}</p>
    <div class="two">
      <button class="primary" onclick={onClose}>{t('Keep trying')}</button>
      <button class="quiet" onclick={reveal}>{t('Show it anyway')}</button>
    </div>
  {:else}
    <div class="head">
      <div class="grow">
        <span class="word" dir="auto" lang={lang || undefined}><Furi text={found?.[0] && found[0].reading && found[0].word === text ? `${text}[${found[0].reading}]` : text} /></span>
        {#if found?.[0]?.via}<small>{t('from {word}', { word: found[0].word })}{found[0].tags ? ` · ${found[0].tags}` : ''}</small>{:else if found?.[0]?.tags}<small>{found[0].tags}</small>{/if}
      </div>
      {#if lang}<button class="icon-btn" aria-label={t('Hear it')} onclick={() => speak(text, lang)}><Icon name="sound" /></button>{/if}
      <button class="icon-btn" aria-label={t('Close look-up')} onclick={onClose}><Icon name="close" /></button>
    </div>
    {#if said.pitch.length || said.ipa.length || genderOf(found?.[0]?.word ?? text, lang) || (aiReady() && lang && !/^(ja|zh)/.test(lang))}
      <div class="how">
        <GenderMark text={found?.[0]?.word ?? text} {lang} />
        {#each said.pitch.slice(0, 2) as p (p.accent)}<span class="pitch" lang="ja" role="img" aria-label={t('Pitch accent {n}', { n: p.accent })}>{#each contour(p.reading, p.accent) as b, i (i)}<span class:high={b.high} class:falls={b.falls}>{b.beat}</span>{/each}<small>[{p.accent}]</small></span>{/each}
        {#each said.ipa as x (x)}<span class="ipa">{x.startsWith('/') || x.startsWith('[') ? x : `/${x}/`}</span>{/each}
        {#if !said.ipa.length && aiReady() && lang && !/^(ja|zh)/.test(lang)}<button class="quiet ipa-ask" disabled={ipaBusy} onclick={askIpa}>{ipaBusy ? '…' : t('Pronunciation (IPA)')}</button>{/if}
      </div>
    {/if}
    {#if asked}<span class="helped">{t('Counted as help on this card')}</span>{/if}

    {#if mine.length}
      <div class="layer">
        <span class="label">{t('In your deck')}</span>
        {#each mine as n (n.id)}
          <div class="mine">
            <span class="grow" dir="auto"><span><strong><Furi text={n.front} /></strong> · <Furi text={n.back} /></span></span>
          </div>
        {/each}
      </div>
    {/if}

    <div class="layer">
      <span class="label">{t('Dictionary')}{found?.length ? ` · ${found[0].dict.title}` : ''}</span>
      {#if found === null}
        <p class="muted">{t('Looking…')}</p>
      {:else if found.length}
        {#each found.slice(0, 3) as f, i (i)}
          {#if i > 0 && f.dict.id !== found[i - 1].dict.id}<span class="label">{f.dict.title}</span>{/if}
          {#if found.length > 1}<p class="entry" dir="auto"><strong>{f.word}</strong>{#if f.reading && f.reading !== f.word} 【{f.reading}】{/if}</p>{/if}
          <ol>{#each f.meanings.slice(0, 4) as m, j (j)}<li dir="auto">{m}</li>{/each}</ol>
        {/each}
      {:else}
        <p class="muted">{dictCount ? t('Not in your dictionaries.') : t('No dictionaries yet. Settings › Word look-up can import one (Yomitan format).')}</p>
      {/if}
    </div>

    <div class="layer">
      <span class="label">{t('Thoth · in this sentence')}</span>
      {#if thoth}
        <p class="thoth"><span class="ai">AI</span><span dir="auto">{thoth}</span></p>
      {:else if aiReady()}
        <button class="quiet ask" disabled={thinking} onclick={askThoth}>{thinking ? t('Thoth is thinking…') : t('Ask Thoth what it means here')}<small>{t('uses your AI connection')}</small></button>
        {#if thothError}<p class="muted">{thothError}</p>{/if}
      {:else}
        <p class="muted">{t('Connect an AI service in Settings to ask Thoth about a word in its sentence.')}</p>
      {/if}
    </div>

    {#if added}<p class="added" role="status">{added}</p>{/if}
    {#if adding}
      <div class="add plain">
        <label><span class="label">{t('Question')}</span><input class="input" bind:value={addFront} dir="auto" /></label>
        <label><span class="label">{t('Answer')}</span><input class="input" bind:value={addBack} dir="auto" /></label>
        {#if sentence && sentence !== text}<small dir="auto">{t('With the sentence: {s}', { s: sentence })}</small>{/if}
        <div class="two">
          <button class="quiet" onclick={() => (adding = false)}>{t('Cancel')}</button>
          <button class="go" disabled={!addFront.trim() || !addBack.trim()} onclick={addCard}>{t('Add card')}</button>
        </div>
      </div>
    {:else if !mine.length && !added}
      <button class="go wide" onclick={startAdding}>{t('Add as card, with this sentence')}</button>
    {:else if mine.length}
      <p class="muted center">{t('Already in your deck')}</p>
    {/if}
  {/if}
</div>

<style>
  .how {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
  }
  .pitch {
    font-size: 20px;
  }
  .pitch .high {
    border-top: 2px solid var(--ochre);
  }
  .pitch .falls {
    border-right: 2px solid var(--ochre);
  }
  .ipa {
    font-size: 18px;
  }
  .ipa-ask {
    min-height: 40px;
    padding: 0 12px;
    font-size: 15px;
  }
  .veil {
    position: fixed;
    inset: 0;
    z-index: 60;
    border: 0;
    background: rgba(31, 26, 20, 0.35);
  }
  .sheet {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 61;
    max-height: min(78dvh, 620px);
    overflow-y: auto;
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 12px;
    max-width: 640px;
    margin: 0 auto;
    padding: 14px max(16px, env(safe-area-inset-right, 0px)) max(18px, env(safe-area-inset-bottom, 0px)) max(16px, env(safe-area-inset-left, 0px));
    background: var(--surface);
    border-top: 2px solid var(--line);
    color: var(--text);
  }
  h2 {
    margin: 0;
    font-family: var(--display);
    font-size: 24px;
    font-weight: 400;
  }
  p {
    margin: 0;
    line-height: 1.45;
  }
  .two {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .head {
    display: flex;
    align-items: flex-start;
    gap: 8px;
  }
  .grow {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .word {
    font-family: var(--display);
    font-size: 28px;
    line-height: 1.2;
  }
  small,
  .muted {
    font-size: 14px;
    color: var(--muted);
  }
  .center {
    text-align: center;
  }
  .helped {
    align-self: flex-start;
    padding: 2px 8px;
    background: var(--pill-bg);
    color: var(--pill-text);
    font-size: 13px;
    font-weight: 700;
  }
  .layer {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .mine {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    padding: 8px 12px;
    border: 2px solid var(--line);
    background: var(--bg);
    color: var(--text);
    font: inherit;
    text-align: left;
  }
  .entry {
    font-size: 15px;
  }
  ol {
    margin: 0;
    padding-left: 22px;
    display: flex;
    flex-direction: column;
    gap: 3px;
    font-size: 15px;
    line-height: 1.35;
  }
  .thoth {
    display: flex;
    gap: 8px;
    align-items: flex-start;
    padding: 10px 12px;
    border: 2px solid var(--brass);
    background: var(--sel-bg);
  }
  .ai {
    flex: none;
    padding: 0 5px;
    border: 1px solid var(--line);
    font-size: 11px;
    font-weight: 700;
  }
  .ask {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
    font-weight: 700;
  }
  .ask small {
    font-weight: 400;
  }
  .go {
    min-height: 48px;
    border: 2px solid var(--go-line);
    background: var(--go-bg);
    color: var(--go-text);
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }
  .add {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 12px;
  }
  .add label {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .added {
    font-weight: 700;
  }
</style>
