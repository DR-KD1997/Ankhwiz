<script lang="ts">
  // Short drills on what is easily confused, and on the learner's own slips.
  import { onDestroy } from 'svelte';
  import { plural, t } from '../i18n';
  import { genders, lookalikes, tones, type Question } from '../lang/drills';
  import { confusable } from '../lang/confusable';
  import { syllables } from '../lang/pinyin';
  import { tally, type MistakeKind } from '../lang/mistakes';
  import { heardSide } from '../practice';
  import { plainText } from '../media';
  import { playSound } from '../sounds';
  import { speak, stopSpeaking } from '../speech';
  import { data, openPanel, save, startCards, ui } from '../store.svelte';
  import Furi from './Furi.svelte';
  import Icon from './Icon.svelte';

  const deck = $derived(data.decks[ui.deckId!]);
  const side = $derived(heardSide(deck));
  const drill = ui.drill;
  const TITLE = { mistakes: t('Common mistakes'), lookalikes: t('Easily confused'), sounds: t('Which did you hear?'), tones: t('Tone pairs'), genders: t('Genders') };
  const KIND: Record<MistakeKind, [string, string]> = {
    accents: [t('Accents'), t('The letters were right, an accent was not')],
    gender: [t('Gender'), t('The word was right, its article was not')],
    endings: [t('Endings'), t('The right word with another ending')],
    order: [t('Word order'), t('The right words in another order')],
    spelling: [t('Spelling'), t('A letter or two off')],
    word: [t('Another word'), t('A different word altogether')],
  };
  const mistakes = $derived(data.mistakes?.[deck.id] ?? []);
  const kinds = $derived(tally(mistakes));
  const pairs = $derived(drill === 'lookalikes' || drill === 'sounds' ? confusable(Object.values(deck.notes).filter((n) => !n.cloze && !n.occlusion), side.side, side.lang) : []);

  let round = $state<Question[]>([]);
  let at = $state(0);
  let picked = $state('');
  let right = $state(0);
  let note = $state('');
  const q = $derived(round[at]);
  function start() {
    const progress = data.progress[deck.id] ?? {};
    round = drill === 'genders' ? genders(deck, progress, side.side, side.lang) : drill === 'tones' ? tones(deck, side.side) : lookalikes(deck, side.side, side.lang, drill === 'sounds');
    at = right = 0;
    picked = '';
    note = round.length ? '' : drill === 'tones' ? t('No cards with pinyin for words of two syllables yet.') : drill === 'genders' ? t('No nouns with their article in this deck yet.') : t('No words in this deck look alike.');
    hearIt();
  }
  const hearIt = () => q?.say && void speak(q.say, side.lang);
  function pick(o: string) {
    if (picked) return hearIt();
    picked = o;
    if (o === q.answer) right++;
    playSound(o === q.answer ? 'right' : 'wrong');
  }
  function next() {
    picked = '';
    at++;
    hearIt();
  }
  function onKey(e: KeyboardEvent) {
    if (!q || e.target instanceof HTMLInputElement) return;
    if (/^[1-9]$/.test(e.key) && q.options[+e.key - 1]) pick(q.options[+e.key - 1]);
    else if (e.key === 'Enter' && picked && !(e.target instanceof HTMLButtonElement)) next();
  }
  function practise(kind: MistakeKind) {
    const cards = kinds.find((k) => k.kind === kind)?.cards ?? [];
    if (!startCards(deck.id, cards.slice(-20))) note = t('Those cards are no longer in the deck.');
  }
  function forget() {
    if (data.mistakes) delete data.mistakes[deck.id];
    save({});
  }
  onDestroy(stopSpeaking);
</script>

<svelte:window onkeydown={onKey} />
<section class="page">
  <header>
    <button class="icon-btn" aria-label={t('Back')} onclick={() => (round.length ? (round = []) : openPanel('language'))}><Icon name="back" /></button>
    <div><p class="label">{deck.name}</p><h1 class="display">{TITLE[drill]}</h1></div>
  </header>
  {#if drill === 'mistakes'}
    <p class="fine">{t('Every wrong typed answer is sorted here on your device, without AI. Practise the cards behind one kind of slip.')}</p>
    {#each kinds as k (k.kind)}
      {@const last = mistakes.filter((m) => m.kind === k.kind).slice(-3).reverse()}
      <div class="card box">
        <div class="top"><span><strong>{KIND[k.kind][0]}</strong><small>{KIND[k.kind][1]}</small></span><b>{k.n}</b></div>
        <ul>{#each last as m, i (i)}<li dir="auto"><s>{m.given}</s> → {m.want}</li>{/each}</ul>
        <button class="quiet" onclick={() => practise(k.kind)}>{plural('Practise {n} card', 'Practise {n} cards', Math.min(20, k.cards.length))}</button>
      </div>
    {:else}<p class="fine">{t('Nothing here yet. Slips are kept from now on as you type answers in lessons and reviews.')}</p>{/each}
    {#if kinds.length}<button class="quiet" onclick={forget}>{t('Clear this list')}</button>{/if}
    {#if note}<p class="fine" role="status">{note}</p>{/if}
  {:else if !round.length}
    <p class="fine">{drill === 'genders' ? t('A noun without its article: which one belongs to it?') : drill === 'tones' ? t('Hear a word and choose the tones of its two syllables. 5 is the light tone.') : drill === 'sounds' ? t('One of two words that sound alike is read aloud. Which was it?') : t('Two words that look alike, one meaning: which word is it?')}</p>
    <button class="primary" onclick={start}>{t('Start')}</button>
    {#if note}<p class="fine" role="status">{note}</p>{/if}
    {#each pairs.slice(0, 12) as p (p.a + p.b)}
      <div class="plain duo">{#each [p.a, p.b] as id (id)}{@const n = deck.notes[id]}<span><strong dir="auto"><Furi text={plainText(n[side.side])} /></strong><small dir="auto"><Furi text={plainText(n[side.side === 'front' ? 'back' : 'front'])} /></small></span>{/each}</div>
    {/each}
  {:else if q}
    <p class="label">{t('Card {x} of {itemsCount}', { x: at + 1, itemsCount: round.length })}</p>
    <div class="card box center">{#if q.prompt}<p class="big" dir="auto">{q.prompt}</p>{/if}{#if q.say}<button class="quiet hear" onclick={hearIt}><Icon name="sound" size={24} /> {t('Hear it again')}</button>{/if}</div>
    <div class="opts" role="group" aria-label={t('Answers')}>{#each q.options as o, i (o)}<button class="card" class:ok={picked && o === q.answer} class:off={picked === o && o !== q.answer} onclick={() => pick(o)}><small aria-hidden="true">{i + 1}</small> <span dir="auto">{o}</span></button>{/each}</div>
    {#if picked}<p class="plain box" role="status"><strong>{picked === q.answer ? t('correct') : t('notQuite')}</strong> <span dir="auto">{#each syllables(q.after) ?? [{ t: q.after, tone: 0 }] as s, i (i)}<span class:tone={s.tone} style={s.tone && s.tone < 5 ? `color: var(--tone-${s.tone})` : ''}>{s.t}</span>{/each}</span></p><button class="primary" onclick={next}>{t('Next')}</button>{/if}
  {:else}
    <div class="card box"><h2 class="display">{t('{score} of {questionsCount} right.', { score: right, questionsCount: round.length })}</h2></div>
    <div class="pair"><button class="quiet" onclick={() => openPanel('language')}>{t('Done')}</button><button class="primary" onclick={start}>{t('Again')}</button></div>
  {/if}
</section>

<style>
  .top {
    display: flex;
    justify-content: space-between;
    gap: 10px;
  }
  .top span,
  .duo span {
    display: flex;
    flex-direction: column;
  }
  .top b {
    font-size: 24px;
  }
  small {
    color: var(--muted);
    font-size: 14px;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .duo {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
    padding: 10px 14px;
  }
  .center {
    align-items: center;
    text-align: center;
  }
  .big {
    font-size: 28px;
  }
  .hear {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .opts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
    gap: 10px;
  }
  .opts button {
    min-height: 64px;
    font: inherit;
    font-size: 20px;
    font-weight: 600;
    color: var(--text);
    cursor: pointer;
  }
  .opts .ok {
    border-color: var(--ok-line);
    background: var(--ok-bg);
    color: var(--ok-text);
  }
  .opts .off {
    border-color: var(--off-line);
    background: var(--off-bg);
    color: var(--off-text);
  }
  .tone {
    font-weight: 600;
  }
</style>
