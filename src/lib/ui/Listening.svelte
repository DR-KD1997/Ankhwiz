<script lang="ts">
  // Listening rounds. Hands-free reads question, pause, answer, one card after
  // another, and changes nothing. A review by ear asks the cards that are due
  // and marks them like any other review, by your word or by what you say.
  import { onDestroy } from 'svelte';
  import { kanaOf, plainOf } from '../furigana';
  import { plural, t } from '../i18n';
  import { compareSaid } from '../lang/heard';
  import { ear } from '../listen';
  import { plainText } from '../media';
  import { keepRunning } from '../platform';
  import { cardVoices } from '../readAloud';
  import { reviewQueue } from '../core';
  import { hasVoice, speakAndWait, stopSpeaking } from '../speech';
  import { data, gradeOne, openPanel, snap, ui } from '../store.svelte';
  import { shuffled } from '../tasks/shuffle';
  import Icon from './Icon.svelte';
  import SpeakButton from './SpeakButton.svelte';

  const deck = $derived(data.decks[ui.deckId!]);
  const how = ear();
  interface Item { cardId: string; q: string; a: string; ql: string; al: string }
  const itemOf = (cardId: string): Item | null => {
    const n = deck.notes[cardId.split(':')[0]];
    const reverse = cardId.endsWith(':r');
    if (!n || n.cloze || n.occlusion || n.task || (cardId.includes(':') && !reverse)) return null;
    const v = cardVoices(deck.options.look, { reverse });
    const [q, a] = [plainText(n[reverse ? 'back' : 'front']), plainText(n[reverse ? 'front' : 'back'])];
    return q && a ? { cardId, q, a, ql: v.qLang, al: v.aLang } : null;
  };
  let mode = $state<'' | 'free' | 'review'>('');
  let items = $state<Item[]>([]);
  let at = $state(0);
  let shown = $state(false);
  let paused = $state(false);
  let rate = $state(1);
  let pause = $state(3);
  let right = $state(0);
  let note = $state('');
  let heardIt = $state('');
  let voiceless = $state('');
  let run = 0;
  const item = $derived(items[at]);
  const due = $derived(reviewQueue(snap(deck), data.progress[deck.id] ?? {}).map((q) => itemOf(q.cardId)).filter((x): x is Item => !!x));

  const wait = (s: number) => new Promise((r) => setTimeout(r, s * 1000));
  async function start(m: 'free' | 'review') {
    const met = Object.keys(data.progress[deck.id] ?? {}).filter((id) => !data.progress[deck.id][id].suspended);
    items = m === 'review' ? due : shuffled(met.map(itemOf).filter((x): x is Item => !!x)).slice(0, 60);
    if (!items.length) {
      note = m === 'review' ? t('Nothing due that can be read aloud.') : t('Meet some cards in a lesson first.');
      return;
    }
    for (const l of new Set(items.flatMap((x) => [x.ql, x.al]).filter(Boolean))) if ((await hasVoice(l)) === false) voiceless = l;
    note = '';
    mode = m;
    at = 0;
    right = 0;
    paused = false;
    if (m === 'free') keepRunning('listening', t('Reading your cards aloud'));
    void go();
  }
  /** Read the card on screen; hands-free goes on to the next by itself. */
  async function go() {
    const mine = ++run;
    const still = () => mine === run && !paused && !!mode;
    while (still() && item) {
      shown = false;
      heardIt = '';
      await speakAndWait(kanaOf(item.q), item.ql, rate);
      if (mode !== 'free' || !still()) return;
      await wait(pause);
      if (!still()) return;
      shown = true;
      await speakAndWait(kanaOf(item.a), item.al, rate);
      if (!still()) return;
      await wait(1.2);
      if (!still()) return;
      at++;
    }
    if (!item) stop(false);
  }
  function stop(leave = true) {
    run++;
    stopSpeaking();
    keepRunning('listening', '');
    if (leave) mode = '';
  }
  function reveal() {
    run++;
    shown = true;
    void speakAndWait(kanaOf(item.a), item.al, rate);
  }
  function mark(ok: boolean, spoken = false) {
    gradeOne(deck.id, item.cardId, { correct: ok, assisted: !spoken, sawRed: false, ms: 0, aiGraded: false });
    if (ok) right++;
    at++;
    void go();
  }
  function heard(guesses: string[]) {
    const best = [item.a, ...(deck.notes[item.cardId.split(':')[0]]?.alts ?? [])].map((a) => Math.max(compareSaid(plainOf(a), guesses).share, compareSaid(kanaOf(a), guesses).share)).sort((x, y) => y - x)[0];
    heardIt = guesses[0] ?? '';
    if (best >= 0.85) {
      shown = true;
      run++;
      void speakAndWait(kanaOf(item.a), item.al, rate).then(() => mark(true, true));
    } else reveal();
  }
  function step(by: number) {
    at = Math.max(0, Math.min(items.length - 1, at + by));
    stopSpeaking();
    paused = false;
    void go();
  }
  onDestroy(() => stop());
</script>

<section class="page">
  <header>
    <button class="icon-btn" aria-label={t('Back')} onclick={() => (mode ? stop() : openPanel('language'))}><Icon name="back" /></button>
    <div><p class="label">{deck.name}</p><h1 class="display">{mode === 'review' ? t('Review by ear') : t('Listening')}</h1></div>
  </header>
  {#if !mode}
    <button class="choice card" onclick={() => start('free')}><Icon name="play" size={22} /><span class="grow"><strong>{t('Hands-free')}</strong><small>{t('Question, a pause to think, then the answer. It goes on by itself and marks nothing.')}</small></span></button>
    <button class="choice card" disabled={!due.length} onclick={() => start('review')}><Icon name="sound" size={22} /><span class="grow"><strong>{t('Review by ear')}</strong><small>{due.length ? plural('{n} card is due. Marked like any review.', '{n} cards are due. Marked like any review.', due.length) : t('Nothing due that can be read aloud.')}</small></span></button>
    <div class="set"><span>{t('Speed')}</span><div class="seg" role="group" aria-label={t('Speed')}>{#each [0.7, 0.85, 1, 1.15] as r (r)}<button aria-pressed={rate === r} onclick={() => (rate = r)}>{r}×</button>{/each}</div></div>
    <div class="set"><span>{t('Pause before the answer')}</span><div class="seg" role="group" aria-label={t('Pause before the answer')}>{#each [2, 3, 5, 8] as s (s)}<button aria-pressed={pause === s} onclick={() => (pause = s)}>{s} s</button>{/each}</div></div>
    {#if note}<p class="fine" role="status">{note}</p>{/if}
  {:else if item}
    <p class="label">{t('Card {x} of {itemsCount}', { x: at + 1, itemsCount: items.length })}</p>
    {#if voiceless}<p class="fine">{t('This device has no voice for one of the deck’s languages, so part of it stays silent.')}</p>{/if}
    <div class="card box ear"><p class="big" dir="auto">{plainOf(item.q)}</p><p class="big answer" dir="auto" aria-live="off">{shown ? plainOf(item.a) : '…'}</p>{#if heardIt}<p class="fine">{t('Heard: “{x}”', { x: heardIt })}</p>{/if}</div>
    {#if mode === 'free'}
      <div class="ctl"><button class="icon-btn" aria-label={t('Previous')} onclick={() => step(-1)}><Icon name="back" size={28} /></button><button class="round" aria-label={paused ? t('Go on') : t('Pause')} onclick={() => ((paused = !paused), paused ? (run++, stopSpeaking()) : void go())}><Icon name={paused ? 'play' : 'pause'} size={36} /></button><button class="icon-btn" aria-label={t('Next')} onclick={() => step(1)}><Icon name="play" size={28} /></button></div>
    {:else if !shown}
      {#if how !== 'none'}{#key at}<SpeakButton lang={item.al} label={t('Say the answer')} onHeard={heard} />{/key}{/if}
      <div class="pair"><button class="quiet" onclick={() => void go()}>{t('Hear it again')}</button><button class="primary" onclick={reveal}>{t('showAnswer')}</button></div>
    {:else}
      <div class="pair tall"><button class="quiet" onclick={() => mark(false)}>{t('missedIt')}</button><button class="primary" onclick={() => mark(true)}>{t('gotIt')}</button></div>
    {/if}
  {:else}
    <div class="card box"><h2 class="display">{mode === 'review' ? t('{score} of {questionsCount} right.', { score: right, questionsCount: items.length }) : t('That was all of them.')}</h2></div>
    <button class="primary" onclick={() => stop()}>{t('Done')}</button>
  {/if}
</section>

<style>
  .big {
    font-size: 24px;
    line-height: 1.4;
  }
  .answer {
    color: var(--ochre);
    min-height: 1.4em;
  }
  .ear {
    align-items: center;
    text-align: center;
    padding: 28px 16px;
  }
  .set {
    display: flex;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
    gap: 8px;
  }
  .ctl {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 24px;
  }
  .ctl .icon-btn {
    width: 60px;
    height: 60px;
  }
  .round {
    width: 88px;
    height: 88px;
    border: 3px solid var(--line);
    border-radius: 50%;
    background: var(--brass);
    color: #1f1a14;
    display: grid;
    place-items: center;
    cursor: pointer;
  }
  .tall button {
    min-height: 88px;
    font-size: 20px;
  }
</style>
