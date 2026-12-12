<script lang="ts">
  import { t } from '../i18n';
  // A card's text with the words read in another voice underlined: solid for
  // words marked in the card editor, dotted for words in quotes under the
  // deck's rule. Each such run carries its language, for screen readers too.
  import { runs, type Mark } from '../voices';
  import { langName } from '../languages';
  import Furi from './Furi.svelte';
  import WordText from './WordText.svelte';

  let { text, lang, marks = [], quoteLang = '', show = true, look = false, within }: { text: string; lang: string; marks?: Mark[]; quoteLang?: string; show?: boolean; look?: boolean; within?: string[] } = $props();
  const parts = $derived(show ? runs(text, lang, marks, quoteLang) : [{ text, from: 'base' as const, lang }]);
</script>

{#each parts as r, i (i)}{#if r.from === 'base'}{#if look}<WordText text={r.text} lang={r.lang} sentence={text} {within} />{:else}<Furi text={r.text} />{/if}{:else}<span class="v-{r.from}" lang={r.lang} title={t('Read in {lang}', { lang: langName(r.lang) })}>{#if look}<WordText text={r.text} lang={r.lang} sentence={text} {within} />{:else}<Furi text={r.text} />{/if}</span>{/if}{/each}

<style>
  span {
    text-decoration-line: underline;
    text-decoration-thickness: 2px;
    text-underline-offset: 0.18em;
    text-decoration-color: var(--brass);
  }
  .v-quote {
    text-decoration-style: dotted;
  }
</style>
