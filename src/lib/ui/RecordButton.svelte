<script lang="ts">
  // A microphone button: press to record, press again to stop. The parent
  // decides what happens to the recording (compare it, or attach it).
  import { t } from '../i18n';
  import { canRecord, startRecording, type Recording } from '../record';

  let { onRecorded, label = '', compact = false }: { onRecorded: (r: Recording) => void | Promise<void>; label?: string; compact?: boolean } = $props();

  let stopFn = $state<(() => Promise<Recording>) | null>(null);
  let note = $state('');
  let starting = $state(false);
  const recording = $derived(!!stopFn);

  async function press() {
    note = '';
    if (stopFn) {
      const stop = stopFn;
      stopFn = null;
      await onRecorded(await stop());
      return;
    }
    starting = true;
    const r = await startRecording();
    starting = false;
    if (typeof r === 'string') {
      note = r === 'denied' ? t('Ankhwiz may not use the microphone. Allow it in your device’s settings to record.') : r === 'unsupported' ? t('This device can’t record here.') : t('The microphone could not be started.');
      return;
    }
    stopFn = r.stop;
  }
</script>

{#if canRecord()}
  <button
    type="button"
    class={compact ? 'icon-btn speak rec' : 'quiet rec'}
    class:on={recording}
    disabled={starting}
    aria-pressed={recording}
    aria-label={compact ? (recording ? t('Stop recording') : label || t('Record yourself')) : undefined}
    onclick={press}
  >
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
      {#if recording}<rect x="7" y="7" width="10" height="10" fill="currentColor"></rect>{:else}<rect x="9" y="3" width="6" height="11" rx="3"></rect><path d="M5 11a7 7 0 0014 0M12 18v3"></path>{/if}
    </svg>
    {#if !compact}<span>{recording ? t('Stop') : label || t('Record')}</span>{/if}
  </button>
  {#if note}<span class="rec-note" role="status">{note}</span>{/if}
{/if}

<style>
  .rec {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .rec.on {
    background: var(--off-bg, #f7d9d3);
    color: var(--off-text, #8a1f11);
    border-color: currentColor;
    animation: pulse 1.2s ease-in-out infinite;
  }
  @keyframes pulse {
    50% {
      opacity: 0.65;
    }
  }
  .rec-note {
    font-size: 13px;
    color: var(--muted);
  }
</style>
