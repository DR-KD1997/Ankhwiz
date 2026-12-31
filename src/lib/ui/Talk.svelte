<script lang="ts">
  // A conversation with Thoth in a scene, in the language being learned and
  // with words the learner knows. What you write is looked over beside the
  // conversation; a correction can become a card.
  import { onDestroy } from 'svelte';
  import { aiReady, askThoth } from '../ai.svelte';
  import type { Message } from '../core/types';
  import { languageInEnglish, t } from '../i18n';
  import { addMined, hasQuestion } from '../mining';
  import { heardSide, studiedWords } from '../practice';
  import { speak, stopSpeaking } from '../speech';
  import { data, openPanel, ui } from '../store.svelte';
  import { ear } from '../listen';
  import { openLookup, tokenize } from '../lookup.svelte';
  import { LEVELS } from '../lang/reader';
  import Icon from './Icon.svelte';
  import SpeakButton from './SpeakButton.svelte';

  const deck = $derived(data.decks[ui.deckId!]);
  const side = $derived(heardSide(deck));
  const name = $derived(languageInEnglish(side.lang || 'en'));
  const SCENES: [string, string][] = [
    ['cafe', t('Ordering in a café')], ['hotel', t('A problem with the hotel room')], ['way', t('Asking the way')], ['market', t('Buying at the market')], ['doctor', t('At the doctor’s')], ['friend', t('Meeting someone new')], ['phone', t('Making an appointment by phone')], ['job', t('A job interview')],
  ];
  const SCENE: Record<string, string> = { cafe: 'ordering in a café; you are the waiter', hotel: 'a problem with the hotel room; you are the receptionist', way: 'asking the way in a town; you are a passer-by', market: 'buying food at a market; you are the seller', doctor: 'at the doctor’s; you are the doctor', friend: 'meeting someone new at a party; you are the other guest', phone: 'making an appointment by phone; you are the receptionist', job: 'a job interview; you are the interviewer' };
  interface Turn { who: 'you' | 'thoth'; text: string; fix?: { better: string; why: string; front: string; back: string } | null; added?: boolean }
  let scene = $state('');
  let own = $state('');
  let turns = $state<Turn[]>([]);
  let typed = $state('');
  let busy = $state(false);
  let error = $state('');
  let aloud = $state(true);
  // svelte-ignore state_referenced_locally
  let level = $state(deck.options.study?.level ?? '');
  let foot = $state<HTMLDivElement>();
  $effect(() => {
    void turns.length;
    foot?.scrollIntoView({ block: 'nearest' });
  });

  const system = (): Message => ({
    role: 'system',
    content:
      `You play a part in a short conversation for a learner of ${name}. Scene: ${SCENE[scene] ?? scene}. Speak only ${name}, one to three short sentences at a time, natural and friendly, ` +
      `${level ? `at CEFR level ${level}` : 'with simple words'}, and usually end with a question. Stay in the part. Do not correct the learner or translate; that is done elsewhere. ` +
      `Prefer words the learner has studied: ${studiedWords(deck, data.progress[deck.id] ?? {}, 200).join(', ').slice(0, 1800)}`,
  });

  async function reply() {
    busy = true;
    error = '';
    turns = [...turns, { who: 'thoth', text: '' }];
    const i = turns.length - 1;
    const past = turns.slice(-17, -1).map((x): Message => ({ role: x.who === 'you' ? 'user' : 'assistant', content: x.text }));
    try {
      const text = await askThoth([system(), ...(past.length ? past : [{ role: 'user' as const, content: '(Begin the scene with your first line.)' }])], { own: false, temperature: 0.8, onText: (s) => (turns[i].text = s) });
      turns[i].text = text;
      if (aloud) void speak(text, side.lang);
    } catch (e) {
      turns = turns.slice(0, -1);
      error = e instanceof Error ? e.message : t('Thoth could not answer.');
    } finally {
      busy = false;
    }
  }
  /** Look over what was written, beside the conversation so that it does not wait. */
  async function correct(i: number) {
    try {
      const r = await askThoth<{ ok?: boolean; better?: string; why?: string; front?: string; back?: string }>(
        [
          {
            role: 'system',
            content:
              `Look over one line a learner of ${name} wrote in a conversation. If it is natural and correct, reply {"ok":true}. Otherwise reply with JSON {"ok":false,"better":"the line as a native speaker would say it, changed as little as possible","why":"one short sentence","front":"the word or phrase they needed, in ${name}","back":"its meaning in the language of the learner's cards (see EXAMPLE)"}. Ignore capitals and punctuation.`,
          },
          { role: 'user', content: JSON.stringify({ EXAMPLE: Object.values(deck.notes).slice(0, 3).map((n) => [n.front, n.back]), before: turns[i - 1]?.text ?? '', line: turns[i].text }) },
        ],
        { json: true, temperature: 0 },
      );
      if (r.ok === false && r.better && turns[i]) turns[i].fix = { better: r.better, why: r.why ?? '', front: r.front ?? '', back: r.back ?? '' };
    } catch {
      /* the conversation goes on without it */
    }
  }
  async function say(text: string) {
    if (!text.trim() || busy) return;
    turns = [...turns, { who: 'you', text: text.trim() }];
    typed = '';
    void correct(turns.length - 1);
    await reply();
  }
  async function add(x: Turn) {
    const f = x.fix!;
    const target = side.side === 'front';
    const id = await addMined(deck.id, { front: target ? f.front : f.back, back: target ? f.back : f.front, sentence: f.better });
    if (id) x.added = true;
  }
  onDestroy(stopSpeaking);
</script>

<section class="page">
  <header>
    <button class="icon-btn" aria-label={t('Back')} onclick={() => (scene ? ((scene = ''), (turns = []), stopSpeaking()) : openPanel('language'))}><Icon name="back" /></button>
    <div><p class="label">{deck.name}</p><h1 class="display">{t('Conversation')}</h1></div>
  </header>
  {#if !aiReady() || !data.ai.noticeSeen}
    <p class="fine">{t('Conversations need an AI connection. Set one up in Settings, then open Study with Thoth once to read what is sent.')}</p>
  {:else if !scene}
    <p class="fine">{t('Choose a scene. Thoth speaks the language you are learning, with words you know; write or say your part.')}</p>
    <label class="fld"><span>{t('Level')}</span><select class="input" bind:value={level}><option value="">{t('Simple words')}</option>{#each LEVELS as l (l)}<option>{l}</option>{/each}</select></label>
    {#each SCENES as [id, label] (id)}<button class="choice card" onclick={() => ((scene = id), void reply())}><span class="grow"><strong>{label}</strong></span><Icon name="play" size={18} /></button>{/each}
    <form class="own" onsubmit={(e) => (e.preventDefault(), own.trim() && ((scene = own.trim()), void reply()))}><input class="input" bind:value={own} placeholder={t('Or your own scene…')} aria-label={t('Your own scene')} maxlength="160" /><button class="quiet" disabled={!own.trim()}>{t('Start')}</button></form>
  {:else}
    <p class="fine">{SCENES.find((s) => s[0] === scene)?.[1] ?? scene}</p>
    <div class="talk" role="log" aria-live="polite">
      {#each turns as x, i (i)}
        <div class="turn {x.who}">
          <p class="bubble plain" dir="auto" lang={side.lang}>{#if x.who === 'thoth'}{#each tokenize([{ base: x.text || '…' }], side.lang) as k, j (j)}{#if k.word}<button class="tok" onclick={() => openLookup({ text: k.text, sentence: x.text, lang: side.lang, deckId: deck.id, asked: false })}>{k.text}</button>{:else}{k.text}{/if}{/each}{:else}{x.text}{/if}</p>
          {#if x.who === 'thoth' && x.text}<button class="hear" aria-label={t('Hear it')} onclick={() => speak(x.text, side.lang)}><Icon name="sound" size={18} /></button>{/if}
          {#if x.fix}<div class="fix"><strong dir="auto" lang={side.lang}>{x.fix.better}</strong>{#if x.fix.why}<small>{x.fix.why}</small>{/if}{#if x.added}<small role="status">{t('Added to “{unit}”.', { unit: t('New from reading') })}</small>{:else if x.fix.front && x.fix.back && !hasQuestion(deck.id, side.side === 'front' ? x.fix.front : x.fix.back)}<button class="quiet" onclick={() => add(x)}>{t('Make it a card')}: {x.fix.front}</button>{/if}</div>{/if}
        </div>
      {/each}
      <div bind:this={foot}></div>
    </div>
    {#if error}<p class="fine" role="alert">{error}</p>{/if}
    <form class="own" onsubmit={(e) => (e.preventDefault(), void say(typed))}><input class="input" bind:value={typed} dir="auto" lang={side.lang} placeholder={t('Your line…')} aria-label={t('Your line')} autocomplete="off" /><button class="primary" disabled={busy || !typed.trim()}>{t('Say')}</button></form>
    {#if ear() !== 'none'}<SpeakButton lang={side.lang} onHeard={(g) => (typed = g[0] ?? '')} />{/if}
    <label class="check"><input type="checkbox" bind:checked={aloud} /> {t('Read Thoth’s lines aloud')}</label>
    <p class="fine">{t('What you write, and some of the words you have studied, are sent to your AI service.')}</p>
  {/if}
</section>

<style>
  .talk {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .turn {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    max-width: 88%;
  }
  .turn.you {
    align-self: flex-end;
    justify-content: flex-end;
  }
  .bubble {
    margin: 0;
    padding: 10px 14px;
    font-size: 18px;
    line-height: 1.5;
    white-space: pre-wrap;
  }
  .you .bubble {
    background: var(--sel-bg);
    color: var(--text);
  }
  .tok,
  .hear {
    padding: 0;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    cursor: pointer;
  }
  .hear {
    padding: 8px;
  }
  .fix {
    flex-basis: 100%;
    padding: 8px 12px;
    border-inline-start: 4px solid var(--close-line);
    background: var(--close-bg);
    color: var(--close-text);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .fix button {
    align-self: flex-start;
    padding: 0 12px;
    min-height: 40px;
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
  .fld {
    display: flex;
    align-items: center;
    gap: 10px;
    font-weight: 600;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
  }
</style>
