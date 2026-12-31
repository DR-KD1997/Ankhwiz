<script lang="ts">
  // A noun's gender as a coloured mark with its name, never by colour alone.
  import { t } from '../i18n';
  import { genderOf } from '../lang/gender';
  let { text, lang }: { text: string; lang: string } = $props();
  const g = $derived(genderOf(text, lang));
  const NAME = { m: t('masculine'), f: t('feminine'), n: t('neuter'), c: t('common gender') };
</script>

{#if g}<span class="g {g.gender}"><i aria-hidden="true"></i>{NAME[g.gender]}</span>{/if}

<style>
  .g {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 14px;
    color: var(--text);
  }
  i {
    width: 12px;
    height: 12px;
    border-radius: 50%;
  }
  .m i {
    background: var(--gender-m);
  }
  .f i {
    background: var(--gender-f);
    border-radius: 0;
    transform: rotate(45deg);
  }
  .n i {
    background: var(--gender-n);
    border-radius: 0;
  }
  .c i {
    background: var(--gender-m);
  }
</style>
