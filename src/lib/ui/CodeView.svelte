<script lang="ts">
  // A piece of code in a fixed-width face, coloured, with line numbers. One
  // line can be left out, to be typed in its place.
  import { t } from '../i18n';
  import { highlight } from '../tasks/highlight';
  let { code, lang, hole = -1, value = $bindable(''), readonly = false, verdict = '' }: { code: string; lang: string; hole?: number; value?: string; readonly?: boolean; verdict?: string } = $props();
  const rows = $derived.by(() => {
    const out: { t: string; k: string }[][] = [[]];
    for (const b of highlight(code, lang))
      b.t.split('\n').forEach((s, i) => {
        if (i) out.push([]);
        if (s) out[out.length - 1].push({ t: s, k: b.k });
      });
    return out;
  });
  const indent = $derived(hole >= 0 ? (/^\s*/.exec(code.split('\n')[hole] ?? '')?.[0] ?? '') : '');
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="code plain" dir="ltr" tabindex="0" role="group" aria-label={t('Code')}>
  {#each rows as row, i (i)}
    <div class="row"><span class="n" aria-hidden="true">{i + 1}</span>{#if i === hole}<span class="pre">{indent}</span><input class="hole {verdict}" bind:value {readonly} aria-label={t('The missing line')} autocomplete="off" autocapitalize="off" spellcheck="false" />{:else}<span class="pre">{#each row as b, j (j)}<span class={b.k}>{b.t}</span>{/each}</span>{/if}</div>
  {/each}
</div>

<style>
  .code {
    padding: 10px 8px;
    overflow-x: auto;
    font-family: ui-monospace, 'Cascadia Code', Consolas, 'DejaVu Sans Mono', monospace;
    font-size: 15px;
    line-height: 1.55;
  }
  .row {
    display: flex;
    min-height: 1.55em;
  }
  .n {
    flex: none;
    width: 2.2em;
    padding-right: 0.7em;
    text-align: right;
    color: var(--muted);
    user-select: none;
  }
  .pre {
    white-space: pre;
  }
  .word {
    color: var(--code-word);
    font-weight: 600;
  }
  .text {
    color: var(--ok-line);
  }
  .number {
    color: var(--close-line);
  }
  .note {
    color: var(--muted);
    font-style: italic;
  }
  .hole {
    flex: 1;
    min-width: 12em;
    font: inherit;
    padding: 0 6px;
    border: 2px solid var(--brass);
    background: var(--sel-bg);
    color: var(--text);
  }
  .hole.right {
    border-color: var(--ok-line);
    background: var(--ok-bg);
  }
  .hole.wrong {
    border-color: var(--off-line);
    background: var(--off-bg);
  }
</style>
