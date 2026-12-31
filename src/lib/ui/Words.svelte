<script lang="ts">
  // Words and grammar: how much of everyday speech the deck covers, what to
  // learn next, and with Thoth: word families with their false friends,
  // grammar points as cards of their own, and example sentences.
  import { onMount } from 'svelte';
  import { aiReady, askThoth } from '../ai.svelte';
  import type { Edit, RawNote } from '../core/types';
  import { languageInEnglish, plural, t } from '../i18n';
  import { commonWords, coverage, hasList, knower } from '../lang/freq';
  import { LEVELS } from '../lang/reader';
  import { openLookup } from '../lookup.svelte';
  import { hasQuestion, INBOX } from '../mining';
  import { plainText } from '../media';
  import { plainOf } from '../furigana';
  import { fold, heardSide, knownWords, studiedWords, words } from '../practice';
  import { data, editDeck, makeBackup, openPanel, ui } from '../store.svelte';
  import Icon from './Icon.svelte';

  const deck = $derived(data.decks[ui.deckId!]);
  const side = $derived(heardSide(deck));
  const target = $derived(side.side);
  const name = $derived(languageInEnglish(side.lang || 'en'));
  const ai = $derived(aiReady() && data.ai.noticeSeen);
  let common = $state.raw<string[]>([]);
  onMount(() => void commonWords(side.lang).then((c) => (common = c)));
  const inDeck = $derived.by(() => {
    const all = new Set<string>();
    for (const n of Object.values(deck.notes)) for (const w of words(plainOf(plainText(n[target])))) all.add(fold(w));
    return all;
  });
  const studied = $derived(coverage(common, knower(knownWords(deck, data.progress[deck.id] ?? {}))));
  const whole = $derived(coverage(common, knower(inDeck)));

  type Draft = { front: string; back: string; extra?: string; labels?: string[]; note?: string };
  let drafts = $state<Draft[]>([]);
  let draftKind = $state<'words' | 'family' | 'grammar' | 'sentences' | ''>('');
  let off = $state<boolean[]>([]);
  let warn = $state<{ word: string; like: string; means: string }[]>([]);
  let busy = $state('');
  let note = $state('');
  let word = $state('');
  let point = $state('');
  const EXAMPLE = $derived(JSON.stringify(Object.values(deck.notes).slice(0, 3).map((n) => ({ [target === 'front' ? 'word' : 'meaning']: plainOf(n.front), [target === 'front' ? 'meaning' : 'word']: plainOf(n.back) }))));
  const level = $derived(deck.options.study?.level ?? '');

  async function make<T>(kind: typeof draftKind, system: string, user: unknown, read: (r: T) => Draft[]) {
    busy = kind;
    note = '';
    drafts = [];
    warn = [];
    try {
      const r = await askThoth<T>([{ role: 'system', content: `${system} Meanings are in the same language as in EXAMPLE. Reply only with JSON.` }, { role: 'user', content: JSON.stringify({ EXAMPLE: JSON.parse(EXAMPLE), ...(level ? { level } : {}), ...(user as object) }) }], { json: true, strong: true, own: false, temperature: 0.2 });
      drafts = read(r).filter((d) => d.front?.trim() && d.back?.trim());
      off = drafts.map((d) => kind !== 'sentences' && hasQuestion(deck.id, d.front));
      draftKind = kind;
      if (!drafts.length) note = t('Thoth found nothing to add.');
    } catch (e) {
      note = e instanceof Error ? e.message : t('Thoth could not answer.');
    } finally {
      busy = '';
    }
  }
  const pair = (w: string, m: string): [string, string] => (target === 'front' ? [w, m] : [m, w]);
  const two = (w: string, m: string, more: Omit<Draft, 'front' | 'back'> = {}): Draft => ({ front: pair(w, m)[0], back: pair(w, m)[1], ...more });

  const nextWords = () =>
    make<{ words?: { word: string; meaning: string; example?: string }[] }>(
      'words',
      `Give the meaning of these common ${name} words for flashcards, with a short example sentence in ${name}. Use the dictionary form, nouns with their article where the language has one. Skip names, interjections and forms of words already covered. Shape: {"words":[{"word":"…","meaning":"…","example":"…"}]}`,
      { words: whole.next.slice(0, 14).map((w) => w.word) },
      (r) => (r.words ?? []).slice(0, 12).map((w) => two(w.word, w.meaning, { extra: w.example })),
    );
  const family = () =>
    make<{ family?: { word: string; meaning: string; type?: string }[]; falseFriends?: { word: string; looksLike: string; means: string }[] }>(
      'family',
      `List the ${name} word family of the given word: 3 to 8 words from the same root that a learner would meet, with meanings. Then list false friends: words here that look like a word in one of the languages in KNOWS but mean something else; leave the list empty when there are none. Shape: {"family":[{"word":"…","meaning":"…","type":"noun"}],"falseFriends":[{"word":"…","looksLike":"…","means":"…"}]}`,
      { word: word.trim(), KNOWS: (data.settings.knows ?? []).map((l) => languageInEnglish(l)).concat('English') },
      (r) => {
        warn = (r.falseFriends ?? []).filter((f) => f.word && f.means).map((f) => ({ word: f.word, like: f.looksLike ?? '', means: f.means }));
        return (r.family ?? []).map((w) => two(w.word, w.meaning, { extra: w.type }));
      },
    );
  const grammar = () =>
    make<{ points?: { rule: string; question: string; answer: string; example: string; meaning: string }[] }>(
      'grammar',
      `Write grammar points of ${name} as flashcards for this learner: each one rule, with a question that makes the learner use it (a sentence with one gap written as ____ and what to put there in brackets), its answer (only what goes in the gap), one example sentence and its meaning. 3 to 6 points, each a different rule. Shape: {"points":[{"rule":"…","question":"…","answer":"…","example":"…","meaning":"…"}]}`,
      { topic: point.trim() || 'the points this learner most likely needs next', studied: studiedWords(deck, data.progress[deck.id] ?? {}, 120) },
      (r) => (r.points ?? []).map((p) => ({ front: p.question, back: p.answer, extra: `${p.rule}\n${p.example} (${p.meaning})`, labels: ['grammar'] })),
    );
  /** Cards without an example, for sentences of known words with only that word new. */
  const bare = $derived(Object.values(deck.notes).filter((n) => !n.cloze && !n.occlusion && !n.task && !n.extra?.trim() && words(plainOf(n[target])).length <= 3));
  let forIds: string[] = [];
  const sentences = () => {
    const batch = bare.slice(0, 12);
    forIds = batch.map((n) => n.id);
    return make<{ sentences?: { n: number; sentence: string; meaning: string }[] }>(
      'sentences',
      `Write one short, natural ${name} sentence for each word, using almost only words from KNOWN besides the word itself, so that the word is the only new thing in it. Give its meaning. Shape: {"sentences":[{"n":1,"sentence":"…","meaning":"…"}]}`,
      { words: batch.map((n, i) => ({ n: i + 1, word: plainOf(n[target]), meaning: plainOf(n[target === 'front' ? 'back' : 'front']) })), KNOWN: studiedWords(deck, data.progress[deck.id] ?? {}, 300) },
      (r) => {
        const list = (r.sentences ?? []).filter((s) => batch[s.n - 1]);
        forIds = list.map((s) => batch[s.n - 1].id);
        return list.map((s) => ({ front: plainOf(batch[s.n - 1][target]), back: s.sentence, extra: s.meaning }));
      },
    );
  };

  function add() {
    const take = drafts.map((d, i) => ({ d, i })).filter(({ i }) => !off[i]);
    if (!take.length) return;
    makeBackup(deck.id, t('Before adding cards from Words and grammar'));
    if (draftKind === 'sentences') editDeck(deck.id, take.map(({ d, i }): Edit => ({ op: 'update', noteId: forIds[i], extra: `${d.back} (${d.extra})` })), true);
    else editDeck(deck.id, take.map(({ d }): Edit => ({ op: 'add', unit: draftKind === 'grammar' ? t('Grammar') : INBOX, note: { front: d.front, back: d.back, extra: d.extra ?? '', labels: d.labels } as RawNote })), true);
    note = draftKind === 'sentences' ? plural('{n} card has an example now.', '{n} cards have an example now.', take.length) : plural('{n} card added.', '{n} cards added.', take.length);
    drafts = [];
    draftKind = '';
  }
</script>

{#snippet review(kind: typeof draftKind)}
  {#if draftKind === kind && drafts.length}
    <ul class="rows">{#each drafts as d, i (i)}<li class="plain"><label><input type="checkbox" checked={!off[i]} onchange={(e) => (off[i] = !e.currentTarget.checked)} /><span><span dir="auto"><strong>{d.front}</strong> · {d.back}</span>{#if d.extra}<small dir="auto">{d.extra}</small>{/if}</span></label></li>{/each}</ul>
    {#if warn.length}<div class="plain box"><p class="label">{t('False friends')}</p>{#each warn as w (w.word)}<p>{t('{word} looks like {like}, but means {means}.', w)}</p>{/each}</div>{/if}
    <button class="primary" onclick={add}>{kind === 'sentences' ? t('Add the examples') : t('Add these cards')}</button>
  {/if}
{/snippet}

<section class="page">
  <header>
    <button class="icon-btn" aria-label={t('Back')} onclick={() => openPanel('language')}><Icon name="back" /></button>
    <div><p class="label">{deck.name}</p><h1 class="display">{t('Words and grammar')}</h1></div>
  </header>
  {#if common.length}
    <div class="card box">
      <p class="label">{t('Everyday speech')}</p>
      <p class="big"><strong>{Math.round(studied.share * 100)}%</strong> <span class="fine">{t('of the words in everyday speech are ones you have studied, roughly')}</span></p>
      <div class="meter" role="img" aria-label={t('{a}% studied, {b}% with the whole deck', { a: Math.round(studied.share * 100), b: Math.round(whole.share * 100) })}><span class="deck" style="width:{whole.share * 100}%"></span><span class="me" style="width:{studied.share * 100}%"></span></div>
      <p class="fine">{t('{known} of the {total} commonest words studied; the whole deck holds {deck}. Counted from film and television subtitles.', { known: studied.known, total: common.length, deck: whole.known })}</p>
    </div>
    <p class="label">{t('Common words not in this deck yet')}</p>
    <div class="chips">{#each whole.next.slice(0, 24) as w (w.word)}<button class="quiet" onclick={() => openLookup({ text: w.word, sentence: w.word, lang: side.lang, deckId: deck.id, asked: false })}>{w.word} <small>{w.rank}</small></button>{/each}</div>
    {#if ai}<button class="quiet" disabled={!!busy} onclick={nextWords}>{busy === 'words' ? t('Thoth is writing…') : t('Make cards of the next ones with Thoth')}</button>{@render review('words')}{/if}
  {:else}
    <p class="fine">{hasList(side.lang) ? t('Reading the word list…') : t('There is no word list for this language. Set the deck’s language in Deck options › Look if it is wrong.')}</p>
  {/if}

  {#if ai}
    <p class="label">{t('Word family')}</p>
    <form class="own" onsubmit={(e) => (e.preventDefault(), void family())}><input class="input" bind:value={word} dir="auto" placeholder={t('A word, such as trabajo')} aria-label={t('Word family')} /><button class="quiet" disabled={!word.trim() || !!busy}>{busy === 'family' ? '…' : t('Show')}</button></form>
    {@render review('family')}
    <p class="label">{t('Grammar points')}</p>
    <form class="own" onsubmit={(e) => (e.preventDefault(), void grammar())}><input class="input" bind:value={point} placeholder={t('A topic, or leave it to Thoth')} aria-label={t('Grammar points')} /><button class="quiet" disabled={!!busy}>{busy === 'grammar' ? '…' : t('Write')}</button></form>
    {@render review('grammar')}
    {#if bare.length}
      <p class="label">{t('Example sentences')}</p>
      <p class="fine">{plural('{n} card has no example. Thoth writes sentences from words you know, with only the card’s word new.', '{n} cards have no example. Thoth writes sentences from words you know, with only the card’s word new.', bare.length)}</p>
      <button class="quiet" disabled={!!busy} onclick={sentences}>{busy === 'sentences' ? t('Thoth is writing…') : t('Write the next twelve')}</button>
      {@render review('sentences')}
    {/if}
  {:else}
    <p class="fine">{t('With an AI connection (Settings), Thoth can add the next common words, word families with false friends, grammar points and example sentences.')}</p>
  {/if}
  {#if note}<p class="fine" role="status">{note}</p>{/if}
  {#if !level}<p class="fine">{t('Set the deck’s level ({levels}) under Deck options › Subject to fit these to you.', { levels: LEVELS.join(', ') })}</p>{/if}
</section>

<style>
  .big strong {
    font-size: 34px;
  }
  .meter {
    position: relative;
    height: 16px;
    border: 2px solid var(--line);
  }
  .meter span {
    position: absolute;
    inset: 0 auto 0 0;
  }
  .deck {
    background: color-mix(in srgb, var(--brass) 40%, transparent);
  }
  .me {
    background: var(--brass);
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
  small {
    color: var(--muted);
    font-weight: 400;
    font-size: 13px;
    white-space: pre-wrap;
  }
  .own {
    display: flex;
    gap: 8px;
  }
  .own .input {
    flex: 1;
    min-width: 0;
  }
  .own button {
    padding: 0 16px;
  }
  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .rows label {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 12px;
    min-height: 44px;
  }
  .rows label > span {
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
</style>
