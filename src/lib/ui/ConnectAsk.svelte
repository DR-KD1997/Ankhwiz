<script lang="ts">
  // A site (a dictionary extension such as Yomitan, or a reader) asks to add
  // cards through the dictionary connection. Nothing is added until allowed.
  import { t } from '../i18n';
  import { answerAsking, asking } from '../ankiconnect.svelte';
  import { data } from '../store.svelte';

  const target = $derived(data.settings.ankiConnect?.deck || t('the deck you have open, or “From reading”'));
  const who = $derived(asking.origin === 'null' || !asking.origin ? t('An app on this device') : asking.origin.replace(/^[a-z-]+:\/\//, ''));
</script>

{#if asking.resolve}
  <div class="veil"></div>
  <div class="ask card" role="alertdialog" aria-labelledby="connect-ask-title">
    <h2 id="connect-ask-title">{t('Let {site} add cards?', { site: who })}</h2>
    <p>{t('It is using the dictionary connection (the same way it talks to Anki). Cards it sends go to {deck}, in a lesson called “New from reading”. You can take this back in Settings › Dictionary connection.', { deck: target })}</p>
    <div class="two">
      <button class="quiet" onclick={() => answerAsking(false)}>{t('Not now')}</button>
      <button class="primary" onclick={() => answerAsking(true)}>{t('Allow')}</button>
    </div>
  </div>
{/if}

<style>
  .veil {
    position: fixed;
    inset: 0;
    z-index: 70;
    background: rgba(31, 26, 20, 0.35);
  }
  .ask {
    position: fixed;
    z-index: 71;
    left: 50%;
    top: 50%;
    transform: translate(-50%, -50%);
    width: min(440px, calc(100vw - 32px));
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 18px;
    background: var(--surface);
  }
  h2 {
    margin: 0;
    font-family: var(--display);
    font-size: 22px;
    font-weight: 400;
    overflow-wrap: anywhere;
  }
  p {
    margin: 0;
    line-height: 1.45;
  }
  .two {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }
</style>
