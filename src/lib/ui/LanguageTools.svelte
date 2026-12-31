<script lang="ts">
  // Everything for learning a language beyond the cards: reading, listening,
  // speaking, and drills on what this learner gets wrong.
  import { plural, t } from '../i18n';
  import { tally } from '../lang/mistakes';
  import { ear } from '../listen';
  import { data, openPanel, ui, type Panel } from '../store.svelte';
  import { heardSide } from '../practice';
  import Icon from './Icon.svelte';
  const deck = $derived(data.decks[ui.deckId!]);
  const lang = $derived(heardSide(deck).lang);
  const base = $derived(lang.slice(0, 2));
  const mistakes = $derived(data.mistakes?.[deck.id] ?? []);
  const slips = $derived(tally(mistakes).reduce((n, x) => n + x.n, 0));
  const drill = (d: typeof ui.drill) => ((ui.drill = d), openPanel('drill'));
</script>

{#snippet tool(panel: Panel | null, icon: 'layers' | 'chat' | 'mic' | 'sound' | 'target' | 'chart' | 'cards', title: string, line: string, go?: () => void)}
  <button class="choice card" onclick={() => (go ? go() : openPanel(panel!))}><Icon name={icon} size={22} /><span class="grow"><strong>{title}</strong><small>{line}</small></span><Icon name="play" size={18} /></button>
{/snippet}

<section class="page">
  <header>
    <button class="icon-btn" aria-label={t('Back')} onclick={() => openPanel('practice')}><Icon name="back" /></button>
    <div><p class="label">{deck.name}</p><h1 class="display">{t('Language tools')}</h1></div>
  </header>
  <p class="label">{t('Read, listen, speak')}</p>
  {@render tool('reader', 'layers', t('Reader'), t('Your own texts and subtitles, with the words you know in colour'))}
  {@render tool('listening', 'sound', t('Listening'), t('Cards read aloud: hands-free, or as a review you answer by ear'))}
  {@render tool('speaking', 'mic', t('Speaking'), ear() === 'none' ? t('Say it after the voice, then compare yourself with it') : t('Say it after the voice; each word is checked'))}
  {@render tool('talk', 'chat', t('Conversation'), t('Play a scene with Thoth; his corrections can become cards'))}
  <p class="label">{t('Drills')}</p>
  {@render tool(null, 'target', t('Common mistakes'), slips ? plural('{n} slip sorted by kind', '{n} slips sorted by kind', slips) : t('Your typed slips, sorted by kind, once there are some'), () => drill('mistakes'))}
  {@render tool(null, 'cards', t('Easily confused'), t('Words in this deck that look alike, side by side'), () => drill('lookalikes'))}
  {@render tool(null, 'sound', t('Which did you hear?'), t('Words that differ by one sound'), () => drill('sounds'))}
  {#if ['de', 'es', 'fr', 'it', 'pt', 'nl'].includes(base)}{@render tool(null, 'target', t('Genders'), t('The right article for your nouns'), () => drill('genders'))}{/if}
  {#if base === 'zh' || base === 'yu'}{@render tool(null, 'sound', t('Tone pairs'), t('Hear a word of two syllables, name its tones'), () => drill('tones'))}{/if}
  <p class="label">{t('Words')}</p>
  {@render tool('words', 'chart', t('Words and grammar'), t('How much everyday speech you know, what to learn next, word families, grammar points'))}
</section>
