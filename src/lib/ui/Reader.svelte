<script lang="ts">
  // The reader: texts of your own. Known words are plain, words being learned
  // and new words are marked, and any word can be looked up and made a card.
  import { onMount } from 'svelte';
  import { language, plural, t } from '../i18n';
  import { commonWords } from '../lang/freq';
  import { dropText, fromFile, keepText, knowledge, levelOf, texts, type ReaderText } from '../lang/reader';
  import { openLookup, plainWord, sentenceAt, tokenize } from '../lookup.svelte';
  import { fold, heardSide, words } from '../practice';
  import { readSourceFile, readWebPage, pageUrl } from '../sources';
  import { speak, stopSpeaking } from '../speech';
  import { data, openPanel, ui } from '../store.svelte';
  import Icon from './Icon.svelte';

  const deck = $derived(data.decks[ui.deckId!]);
  const lang = $derived(heardSide(deck).lang);
  let list = $state<ReaderText[]>([]);
  let open = $state<ReaderText | null>(null);
  let title = $state('');
  let body = $state('');
  let busy = $state(false);
  let error = $state('');
  let common = $state.raw<string[]>([]);
  let rate = $state(1);
  onMount(() => {
    void texts().then((x) => (list = x));
    void commonWords(lang).then((c) => (common = c));
    return stopSpeaking;
  });
  const mine = $derived(list.filter((x) => x.deckId === deck.id));
  // Adding a card while reading changes the deck, so the colours follow.
  const know = $derived(knowledge(deck, data.progress[deck.id] ?? {}));
  const paragraphs = $derived((open?.body ?? '').split(/\n+/).filter((p) => p.trim()));
  const PAGE = 24;
  const from = $derived(open ? Math.min(open.at, Math.max(0, paragraphs.length - 1)) : 0);
  const shown = $derived(
    paragraphs.slice(from, from + PAGE).map((text) => {
      let at = 0;
      return { text, tokens: tokenize([{ base: text }], lang).map((k) => ({ ...k, at: (at += k.text.length) - k.text.length, know: k.word ? know(k.text) : null })) };
    }),
  );
  const all = $derived(open ? words(open.body) : []);
  const share = $derived(all.length ? Math.round((all.filter((w) => know(w) !== 'new').length / all.length) * 100) : 0);
  const level = $derived(levelOf(all, common));
  /** New words of the text, the ones used most first. */
  const fresh = $derived.by(() => {
    const n = new Map<string, { word: string; n: number }>();
    for (const w of all) if (know(w) === 'new') n.set(fold(w), { word: w, n: (n.get(fold(w))?.n ?? 0) + 1 });
    return [...n.values()].sort((a, b) => b.n - a.n).slice(0, 30);
  });

  async function add(text: string, name: string) {
    const clean = text.trim();
    if (!clean) return;
    const x: ReaderText = { id: `r${Date.now().toString(36)}`, deckId: deck.id, title: name.trim() || clean.split(/\n/)[0].slice(0, 60), body: clean.slice(0, 400_000), added: Date.now(), at: 0 };
    await keepText(x);
    list = [x, ...list];
    open = x;
    title = body = '';
  }
  async function addTyped() {
    error = '';
    const url = /^\S+$/.test(body.trim()) ? pageUrl(body.trim()) : '';
    if (!url) return add(body, title);
    busy = true;
    try {
      const page = await readWebPage(url);
      await add(page.sections.map((s) => s.text).join('\n'), title || page.title);
    } catch (e) {
      error = e instanceof Error ? t(e.message) : t('That page could not be read. Paste its text instead.');
    } finally {
      busy = false;
    }
  }
  async function addFile(file: File | undefined) {
    if (!file) return;
    error = '';
    busy = true;
    try {
      const name = file.name.replace(/\.[^.]+$/, '');
      if (/\.(srt|vtt|txt)$/i.test(file.name)) await add(fromFile(file.name, await file.text()), name);
      else {
        const s = await readSourceFile(file.name, new Uint8Array(await file.arrayBuffer()));
        await add(s.sections.map((x) => x.text).join('\n'), s.title || name);
      }
    } catch (e) {
      error = e instanceof Error ? t(e.message) : t('That file could not be read.');
    } finally {
      busy = false;
    }
  }
  function turn(to: number) {
    if (!open) return;
    open = { ...open, at: Math.max(0, Math.min(to, paragraphs.length - 1)) };
    list = list.map((x) => (x.id === open!.id ? open! : x));
    void keepText($state.snapshot(open));
    document.querySelector('.reader-text')?.scrollIntoView({ block: 'start' });
  }
  async function remove(x: ReaderText) {
    await dropText(x.id);
    list = list.filter((y) => y.id !== x.id);
  }
  const look = (word: string, sentence: string) => openLookup({ text: word, sentence, lang, deckId: deck.id, asked: false });
</script>

<section class="page">
  <header>
    <button class="icon-btn" aria-label={t('Back')} onclick={() => (open ? (open = null) : openPanel('language'))}><Icon name="back" /></button>
    <div><p class="label">{open ? t('Reader') : deck.name}</p><h1 class="display">{open ? open.title : t('Reader')}</h1></div>
  </header>
  {#if open}
    <p class="fine">{t('You know {share}% of its words.', { share })}{level ? ' ' + t('About level {level}.', { level }) : ''}</p>
    <p class="fine key"><span class="tok learning">{t('learning')}</span> <span class="tok new">{t('new')}</span> {t('Tap any word to look it up.')}</p>
    <div class="seg" role="group" aria-label={t('Speed')}>{#each [0.7, 0.85, 1] as r (r)}<button aria-pressed={rate === r} onclick={() => (rate = r)}>{r}×</button>{/each}</div>
    <article class="reader-text card" lang={lang || undefined}>
      {#each shown as p, i (from + i)}
        <p dir="auto">{#each p.tokens as k, j (j)}{#if k.word}<button class="tok {k.know}" onclick={() => look(k.text, sentenceAt(p.text, k.at))}>{k.text}{#if k.know !== 'known'}<span class="sr"> ({k.know === 'new' ? t('new') : t('learning')})</span>{/if}</button>{:else}{k.text}{/if}{/each}{#if lang}<button class="hear" aria-label={t('Read it to me')} onclick={() => speak(p.text, lang, rate)}><Icon name="sound" size={16} /></button>{/if}</p>
      {/each}
    </article>
    {#if paragraphs.length > PAGE}
      <div class="pair"><button class="quiet" disabled={from === 0} onclick={() => turn(from - PAGE)}>{t('Back')}</button><button class="quiet" disabled={from + PAGE >= paragraphs.length} onclick={() => turn(from + PAGE)}>{t('Next')}</button></div>
      <p class="fine">{t('Part {a} of {b}', { a: Math.floor(from / PAGE) + 1, b: Math.ceil(paragraphs.length / PAGE) })}</p>
    {/if}
    {#if fresh.length}
      <p class="label">{t('New words, most used first')}</p>
      <div class="chips">{#each fresh as w (w.word)}<button class="quiet" onclick={() => look(w.word, sentenceAt(open!.body, Math.max(0, open!.body.toLocaleLowerCase(language()).indexOf(plainWord(w.word)))))}>{w.word}{#if w.n > 1} <small>×{w.n}</small>{/if}</button>{/each}</div>
    {/if}
  {:else}
    <p class="fine">{t('Paste a text or a web address, or open a file: a story, an article, the subtitles of a film (.srt). It stays on this device.')}</p>
    <label class="fld"><span>{t('Title')} <small>{t('Optional')}</small></span><input class="input" bind:value={title} /></label>
    <label class="fld"><span>{t('Text or web address')}</span><textarea class="input" rows="6" bind:value={body} dir="auto"></textarea></label>
    <div class="pair">
      <label class="quiet file">{t('Open a file')}<input type="file" accept=".srt,.vtt,.txt,.md,.html,.docx,.pdf" onchange={(e) => (void addFile(e.currentTarget.files?.[0]), (e.currentTarget.value = ''))} /></label>
      <button class="primary" disabled={busy || !body.trim()} onclick={addTyped}>{busy ? t('Reading…') : t('Read it')}</button>
    </div>
    {#if error}<p class="fine" role="alert">{error}</p>{/if}
    {#if mine.length}<p class="label">{t('Your texts')}</p>{/if}
    {#each mine as x (x.id)}
      <div class="row"><button class="choice card grow" onclick={() => (open = x)}><span class="grow"><strong>{x.title}</strong><small>{plural('{n} word', '{n} words', words(x.body).length)}</small></span><Icon name="play" size={18} /></button><button class="icon-btn" aria-label={t('Remove {x}', { x: x.title })} onclick={() => remove(x)}><Icon name="trash" size={18} /></button></div>
    {/each}
  {/if}
</section>

<style>
  .reader-text {
    padding: 16px;
    font-size: 19px;
    line-height: 1.75;
  }
  .reader-text p {
    margin: 0 0 0.7em;
  }
  .tok {
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
    border-radius: 2px;
  }
  .tok.learning {
    background: var(--close-bg);
    color: var(--close-text);
  }
  .tok.new {
    text-decoration: underline 2px var(--ochre);
    text-underline-offset: 0.2em;
    background: color-mix(in srgb, var(--ochre) 12%, transparent);
  }
  .tok:focus-visible,
  .tok:hover {
    outline: 2px solid var(--focus);
  }
  .hear {
    margin-inline-start: 6px;
    padding: 4px;
    border: 0;
    background: none;
    color: var(--muted);
    cursor: pointer;
    vertical-align: middle;
  }
  .hear :global(svg) {
    display: inline;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .chips button {
    min-height: 40px;
    padding: 0 10px;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .row .choice {
    flex: 1;
  }
  .fld {
    display: flex;
    flex-direction: column;
    gap: 4px;
    font-weight: 600;
  }
  .fld .input {
    font-weight: 400;
  }
  .file {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }
  .file input {
    position: absolute;
    opacity: 0;
    width: 1px;
    height: 1px;
  }
  .file:focus-within {
    outline: 3px solid var(--focus);
  }
</style>
