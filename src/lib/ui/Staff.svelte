<script lang="ts">
  // Music drawn from ABC notation (abcjs, loaded when a card needs it).
  import { t } from '../i18n';
  import { midi, notesOf, playNotes, wholeTune } from '../tasks/music';
  import Icon from './Icon.svelte';
  let { abc, sound = true, together = false }: { abc: string; sound?: boolean; together?: boolean } = $props();
  let box = $state<HTMLDivElement>();
  let failed = $state(false);
  $effect(() => {
    const el = box;
    const tune = wholeTune(abc);
    if (!el) return;
    let live = true;
    void import('abcjs')
      .then((m) => {
        const lib = (m as unknown as { default?: typeof m }).default ?? m;
        if (live) lib.renderAbc(el, tune, { responsive: 'resize', paddingtop: 8, paddingbottom: 8, staffwidth: Math.min(420, 120 + notesOf(abc).length * 40), add_classes: true });
      })
      .catch(() => (failed = true));
    return () => {
      live = false;
    };
  });
</script>

<div class="staff plain">
  <div class="draw" bind:this={box} role="img" aria-label={t('Music on a stave')}></div>
  {#if failed}<code>{abc}</code>{/if}
  {#if sound}<button class="icon-btn" aria-label={t('Hear it')} onclick={() => playNotes(notesOf(abc).map(midi), together)}><Icon name="sound" /></button>{/if}
</div>

<style>
  .staff {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 10px;
  }
  .draw {
    flex: 1;
    min-width: 0;
    max-width: 460px;
    color: var(--text);
  }
  .draw :global(svg path),
  .draw :global(svg text) {
    fill: var(--text);
  }
</style>
