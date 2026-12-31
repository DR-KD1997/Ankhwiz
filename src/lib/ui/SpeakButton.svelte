<script lang="ts">
  // Press, speak, and the words you said come back as text.
  import { onDestroy } from 'svelte';
  import { t } from '../i18n';
  import { ear, hear, type Hearing } from '../listen';
  import Icon from './Icon.svelte';
  let { lang, label = '', onHeard }: { lang: string; label?: string; onHeard: (guesses: string[]) => void } = $props();
  let on = $state<Hearing | null>(null);
  let working = $state(false);
  let part = $state('');
  let note = $state('');
  const how = ear();
  async function press() {
    note = '';
    if (on) {
      if (how === 'ai') working = true;
      on.stop();
      return;
    }
    part = '';
    const h = await hear(lang, (s) => (part = s));
    if (typeof h === 'string') return fail(h);
    on = h;
    const r = await h.result;
    on = null;
    working = false;
    if (typeof r === 'string') fail(r);
    else onHeard(r);
  }
  const fail = (e: string) =>
    (note = e === 'permission' ? t('Ankhwiz may not use the microphone yet. Allow it, then press again.') : e === 'nothing' ? t('Nothing was heard. Try again, a little closer.') : t('Listening did not work here.'));
  onDestroy(() => on?.stop());
</script>

{#if how !== 'none'}
  <button type="button" class="speak-btn" class:on={!!on} aria-pressed={!!on} disabled={working} onclick={press}><Icon name="mic" size={26} /> <span>{working ? t('Writing down what you said…') : on ? (part ? `${part}…` : t('Listening… press to stop')) : label || t('Say it')}</span></button>
  {#if how === 'ai' && !on}<small class="fine">{t('Your recording is sent to your AI service to be written down.')}</small>{/if}
{/if}
{#if note}<p class="fine" role="status">{note}</p>{/if}

<style>
  .speak-btn {
    min-height: 60px;
    padding: 8px 18px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 12px;
    border: 3px solid var(--line);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    font-weight: 600;
    cursor: pointer;
    overflow-wrap: anywhere;
  }
  .speak-btn.on {
    border-color: var(--ochre);
    background: var(--sel-bg);
  }
  .fine {
    color: var(--muted);
    margin: 0;
  }
</style>
