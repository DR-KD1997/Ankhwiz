<script lang="ts">
  // Importing a spreadsheet or text file: pick what each column holds, see
  // the first notes as they will be made, then create the deck.
  import { untrack } from 'svelte';
  import { plural, t } from '../i18n';
  import { COLUMNS, guessColumns, tableRows, type Column, type Table } from '../import/csv';

  let { table, fileName, onCancel, onDone }: { table: Table; fileName: string; onCancel: () => void; onDone: (name: string, r: ReturnType<typeof tableRows>) => void } = $props();

  // Starting choices, taken once from the file.
  let headed = $state(untrack(() => !!table.headers));
  let name = $state(untrack(() => fileName.replace(/\.(csv|tsv|txt)$/i, '')));
  const current = $derived<Table>(headed || !table.headers ? table : { ...table, headers: null, rows: [table.headers, ...table.rows] });
  let cols = $state<Column[]>(untrack(() => guessColumns(table)));
  const width = $derived(Math.max(cols.length, ...current.rows.slice(0, 50).map((r) => r.length)));
  const made = $derived(tableRows(current, cols));
  const preview = $derived(made.rows.slice(0, 3));
  const label: Record<Column, string> = {
    front: t('Question'),
    back: t('Answer'),
    extra: t('Extra'),
    alts: t('Also accepted'),
    wrong: t('Wrong options'),
    labels: t('Labels'),
    group: t('Unit'),
    skip: t('Leave out'),
  };
  function setCol(i: number, c: Column) {
    const next = [...cols];
    while (next.length <= i) next.push('skip');
    // Question and Answer belong to one column each.
    if (c !== 'skip' && c !== 'extra') for (let j = 0; j < next.length; j++) if (j !== i && next[j] === c) next[j] = 'skip';
    next[i] = c;
    cols = next;
  }
  const sample = (i: number) => current.rows.slice(0, 3).map((r) => r[i] ?? '').filter(Boolean).join(' · ');
</script>

<div class="csv plain">
  <p class="label">{t('Import {file}', { file: fileName })}</p>
  <label class="field">
    <span class="label">{t('Deck name')}</span>
    <input type="text" bind:value={name} />
  </label>
  {#if table.headers}
    <label class="check"><input type="checkbox" bind:checked={headed} /> {t('The first row holds headings')}</label>
  {/if}
  <div class="cols">
    {#each Array.from({ length: width }) as _, i (i)}
      <div class="col">
        <span class="head">{current.headers?.[i] || t('Column {n}', { n: i + 1 })}</span>
        <select aria-label={t('What column {n} holds', { n: i + 1 })} value={cols[i] ?? 'skip'} onchange={(e) => setCol(i, e.currentTarget.value as Column)}>
          {#each COLUMNS as c (c)}<option value={c}>{label[c]}</option>{/each}
        </select>
        <small dir="auto">{sample(i) || '–'}</small>
      </div>
    {/each}
  </div>
  <p class="hint">{t('Several answers or wrong options in one cell can be separated with | or ;. Labels are separated by spaces. A Unit column groups notes into units.')}</p>
  {#if preview.length}
    <div class="preview">
      <span class="label">{t('First notes')}</span>
      {#each preview as r, i (i)}<p dir="auto"><strong>{r.front}</strong> → {r.back}</p>{/each}
    </div>
  {/if}
  <p class="hint" role="status">
    {plural('{n} note will be made.', '{n} notes will be made.', made.rows.length)}{#if made.skipped} {plural('{n} row has no question or answer and is left out.', '{n} rows have no question or answer and are left out.', made.skipped)}{/if}
  </p>
  <div class="pair">
    <button class="quiet" onclick={onCancel}>{t('Cancel')}</button>
    <button class="primary" disabled={!made.rows.length} onclick={() => onDone(name.trim() || t('My deck'), made)}>{t('Create deck')}</button>
  </div>
</div>

<style>
  .csv {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding: 14px;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .check {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 15px;
  }
  .cols {
    display: flex;
    gap: 8px;
    overflow-x: auto;
    padding-bottom: 4px;
  }
  .col {
    flex: 0 0 150px;
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }
  .head {
    font-size: 13px;
    font-weight: 700;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .col small {
    font-size: 12px;
    color: var(--muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .preview p {
    margin: 2px 0;
    font-size: 15px;
  }
  .hint {
    margin: 0;
    font-size: 13px;
    color: var(--muted);
  }
  .pair {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
  }
</style>
