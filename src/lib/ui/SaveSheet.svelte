<script lang="ts">
  // Save a card to look at later, with why. Nothing about when it comes back changes.
  import { onMount } from 'svelte';
  import { t } from '../i18n';
  import { REASONS, removeSaved, saveCard, savedOf, type Reason } from '../saved';
  let { deckId, noteId, cardId, given, start = [], onClose }: { deckId: string; noteId: string; cardId: string; given: string; start?: Reason[]; onClose: (saved: boolean) => void } = $props();
  // svelte-ignore state_referenced_locally
  const old = savedOf(deckId, cardId);
  // svelte-ignore state_referenced_locally
  let why = $state<Reason[]>([...new Set([...(old?.why ?? []), ...start])]);
  let note = $state(old?.note ?? '');
  let first = $state<HTMLButtonElement>();
  onMount(() => first?.focus());
  const TEXT: Record<Reason, [string, string]> = {
    explain: [t('Explain it later'), t('Thoth explains it once he can be reached.')],
    wrong: [t('The answer may be wrong'), t('Check it with Thoth or a dictionary.')],
    unclear: [t('The question is unclear'), t('Look at its wording again.')],
    look: [t('Just look again'), t('No doubt about it, only worth another look.')],
  };
  const toggle = (r: Reason) => (why = why.includes(r) ? why.filter((x) => x !== r) : [...why, r]);
  function done() {
    saveCard({ deckId, noteId, cardId, why: why.length ? REASONS.filter((r) => why.includes(r)) : ['look'], note: note.trim(), given });
    onClose(true);
  }
</script>

<svelte:window onkeydown={(e) => e.key === 'Escape' && (e.stopPropagation(), onClose(false))} />
<div class="sheet-back" role="presentation" onclick={() => onClose(false)}></div>
<div class="sheet plain" role="dialog" aria-modal="true" aria-labelledby="save-title">
  <h2 id="save-title" class="display">{t('Save for later')}</h2>
  {#each REASONS as r, i (r)}
    {#if i === 0}
      <button class="why" bind:this={first} aria-pressed={why.includes(r)} onclick={() => toggle(r)}><strong>{TEXT[r][0]}</strong><small>{TEXT[r][1]}</small></button>
    {:else}
      <button class="why" aria-pressed={why.includes(r)} onclick={() => toggle(r)}><strong>{TEXT[r][0]}</strong><small>{TEXT[r][1]}</small></button>
    {/if}
  {/each}
  <label class="note"><span>{t('A note to yourself')} <small>{t('Optional')}</small></span><input class="input" bind:value={note} maxlength="300" onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), e.stopPropagation(), done())} /></label>
  <p class="fine">{t('Saving changes nothing about when the card comes back.')}</p>
  <div class="row">
    {#if old}<button class="quiet" onclick={() => (removeSaved([old.id]), onClose(false))}>{t('Remove')}</button>{:else}<button class="quiet" onclick={() => onClose(false)}>{t('Cancel')}</button>{/if}
    <button class="primary" onclick={done}>{t('Save')}</button>
  </div>
</div>

<style>
  .sheet-back {
    position: fixed;
    inset: 0;
    background: rgb(0 0 0 / 0.45);
    z-index: 30;
  }
  .sheet {
    position: fixed;
    left: 50%;
    bottom: 0;
    transform: translateX(-50%);
    width: min(520px, 100%);
    max-height: 92dvh;
    overflow-y: auto;
    z-index: 31;
    padding: 18px 18px max(18px, env(safe-area-inset-bottom, 0px));
    display: flex;
    flex-direction: column;
    gap: 10px;
    background: var(--surface);
  }
  h2 {
    margin: 0;
    font-size: 22px;
  }
  .why {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 10px 14px;
    min-height: 56px;
    border: 2px solid var(--line);
    background: var(--surface);
    color: var(--text);
    font: inherit;
    text-align: start;
    cursor: pointer;
  }
  .why[aria-pressed='true'] {
    border-color: var(--brass);
    box-shadow: inset 0 0 0 2px var(--brass);
    background: var(--sel-bg);
  }
  small,
  .fine {
    color: var(--muted);
    font-size: 14px;
    margin: 0;
  }
  .note {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .row {
    display: flex;
    gap: 10px;
  }
  .row button {
    flex: 1;
  }
</style>
