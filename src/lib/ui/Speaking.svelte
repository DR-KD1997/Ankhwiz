<script lang="ts">
  // Speaking practice: hear a card, say it, and see which words were heard.
  // Without speech recognition, your recording is played beside the voice.
  import { onDestroy } from 'svelte';
  import { t } from '../i18n';
  import { compareSaid, type SaidWord } from '../lang/heard';
  import { ear } from '../listen';
  import { plainText } from '../media';
  import { heardSide } from '../practice';
  import { playRecording, type Recording } from '../record';
  import { speakAndWait, stopSpeaking } from '../speech';
  import { data, openPanel, ui } from '../store.svelte';
  import { shuffled } from '../tasks/shuffle';
  import { kanaOf, plainOf } from '../furigana';
  import Icon from './Icon.svelte';
  import RecordButton from './RecordButton.svelte';
  import SpeakButton from './SpeakButton.svelte';

  const deck = $derived(data.decks[ui.deckId!]);
  const side = $derived(heardSide(deck));
  const how = ear();
  // svelte-ignore state_referenced_locally
  const items = shuffled(
    Object.values(deck.notes)
      .filter((n) => !n.cloze && !n.occlusion && !n.task && data.progress[deck.id]?.[n.id])
      .map((n) => ({ text: plainText(n[side.side]), meaning: plainText(n[side.side === 'front' ? 'back' : 'front']) }))
      .filter((x) => x.text && x.text.split(/\s+/).length <= 14),
  ).slice(0, 12);
  let at = $state(0);
  let rate = $state(1);
  let hidden = $state(false);
  let said = $state<{ words: SaidWord[]; share: number } | null>(null);
  let shares = $state<number[]>([]);
  const item = $derived(items[at]);
  const play = () => void speakAndWait(kanaOf(item.text), side.lang, rate);
  function heard(guesses: string[]) {
    // Japanese may come back in kana or in kanji: the better match counts.
    const [a, b] = [compareSaid(plainOf(item.text), guesses), compareSaid(kanaOf(item.text), guesses)];
    said = b.share > a.share ? b : a;
  }
  async function compare(r: Recording) {
    await playRecording(r);
    await speakAndWait(kanaOf(item.text), side.lang, rate);
  }
  function next() {
    if (said) shares = [...shares, said.share];
    said = null;
    at++;
    if (items[at]) play();
  }
  onDestroy(stopSpeaking);
  const average = $derived(shares.length ? Math.round((shares.reduce((a, b) => a + b, 0) / shares.length) * 100) : 0);
</script>

<section class="page">
  <header>
    <button class="icon-btn" aria-label={t('Back')} onclick={() => openPanel('language')}><Icon name="back" /></button>
    <div><p class="label">{deck.name}</p><h1 class="display">{t('Speaking')}</h1></div>
  </header>
  {#if !items.length}
    <p class="fine">{t('Meet some cards in a lesson first; then you can say them here.')}</p>
  {:else if !item}
    <div class="card box"><h2 class="display">{shares.length ? t('{n}% of the words heard', { n: average }) : t('Well said.')}</h2><p>{t('Practice only: nothing changes when your cards come back.')}</p></div>
    <button class="primary" onclick={() => openPanel('language')}>{t('Done')}</button>
  {:else}
    <p class="label">{t('Card {x} of {itemsCount}', { x: at + 1, itemsCount: items.length })}</p>
    <div class="card box center">
      {#if said}<p class="big" dir="auto" lang={side.lang}>{#each said.words as w, i (i)}<span class={w.ok}>{w.text}{#if w.ok !== 'yes'}<span class="sr"> ({w.ok === 'near' ? t('nearly') : t('not heard')})</span>{/if}</span>{' '}{/each}</p>
      {:else}<p class="big" dir="auto" lang={side.lang}>{hidden ? '…' : plainOf(item.text)}</p>{/if}
      <p class="fine" dir="auto">{plainOf(item.meaning)}</p>
      <div class="line"><button class="quiet" onclick={play}><Icon name="sound" size={20} /> {t('Hear it')}</button><div class="seg" role="group" aria-label={t('Speed')}>{#each [0.7, 1] as r (r)}<button aria-pressed={rate === r} onclick={() => (rate = r)}>{r}×</button>{/each}</div></div>
    </div>
    <label class="hide"><input type="checkbox" bind:checked={hidden} /> {t('Hide the words: repeat by ear (shadowing)')}</label>
    {#if how === 'none'}<RecordButton label={t('Record yourself, then compare')} onRecorded={compare} />
    {:else}{#key at}<SpeakButton lang={side.lang} onHeard={heard} />{/key}{/if}
    {#if said}<p class="fine" role="status">{said.share >= 0.95 ? t('Every word was heard.') : said.share >= 0.6 ? t('Nearly all of it. The marked words were not clear.') : t('Listen once more and try again.')}</p>{/if}
    <button class="primary" onclick={next}>{t('Next')}</button>
  {/if}
</section>

<style>
  .center {
    align-items: center;
    text-align: center;
  }
  .big {
    font-size: 26px;
    line-height: 1.5;
  }
  .yes {
    color: var(--ok-line);
  }
  .near {
    color: var(--close-line);
    text-decoration: underline dotted;
  }
  .no {
    color: var(--off-line);
    text-decoration: underline wavy;
  }
  .line {
    display: flex;
    gap: 10px;
    flex-wrap: wrap;
    justify-content: center;
  }
  .line button {
    display: inline-flex;
    align-items: center;
    gap: 8px;
  }
  .hide {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
  }
</style>
