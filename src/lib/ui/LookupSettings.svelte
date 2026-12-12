<script lang="ts">
  // Settings › Word look-up (tap a word to see what it means) and
  // Settings › Dictionary connection (let Yomitan and readers add cards the
  // way they add them to Anki, through AnkiConnect).
  import { onMount } from 'svelte';
  import { plural, t } from '../i18n';
  import { dictionaries, importDictionary, removeDictionary, type DictInfo } from '../dictionary';
  import { applyConnection, connectable, DEFAULT_PORT, forgetSite, status } from '../ankiconnect.svelte';
  import { INBOX } from '../mining';
  import { data, save } from '../store.svelte';

  const look = $derived(data.settings.lookup ?? { on: true, thoth: 'tap' as const, asked: 'help' as const });
  function setLook(change: Partial<NonNullable<typeof data.settings.lookup>>) {
    data.settings.lookup = { ...look, ...change };
    save({});
  }

  let dicts = $state<DictInfo[]>([]);
  let progress = $state<number | null>(null);
  let note = $state('');
  let picker = $state<HTMLInputElement>();
  let removing = $state('');
  onMount(() => void dictionaries().then((d) => (dicts = d)).catch(() => {}));

  const dictOn = (id: string) => look.dicts?.find((d) => d.id === id)?.on !== false;
  function toggleDict(id: string, on: boolean) {
    const rest = (look.dicts ?? []).filter((d) => d.id !== id);
    setLook({ dicts: [...rest, { id, on }] });
  }
  async function pick(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    note = '';
    progress = 0;
    try {
      const info = await importDictionary(new Uint8Array(await file.arrayBuffer()), (share) => (progress = share));
      dicts = await dictionaries();
      note = plural('“{title}” added: {n} entry.', '“{title}” added: {n} entries.', info.count, { title: info.title });
    } catch (err) {
      note = err instanceof Error ? t(err.message) : t('That file could not be read as a dictionary.');
    } finally {
      progress = null;
    }
  }
  async function remove(id: string) {
    await removeDictionary(id);
    dicts = await dictionaries();
    removing = '';
    setLook({ dicts: (look.dicts ?? []).filter((d) => d.id !== id) });
  }
  const size = (b: number) => (b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`);

  // Dictionary connection
  const conn = $derived(data.settings.ankiConnect ?? { on: false, port: DEFAULT_PORT, allowed: [] as string[] });
  let port = $state(String(data.settings.ankiConnect?.port ?? DEFAULT_PORT));
  function setConn(change: Partial<NonNullable<typeof data.settings.ankiConnect>>) {
    data.settings.ankiConnect = { ...conn, ...change };
    save({});
    void applyConnection();
  }
  function setPort() {
    const n = Math.round(Number(port));
    if (n >= 1024 && n <= 65535 && n !== conn.port) setConn({ port: n });
    else port = String(conn.port);
  }
  const decks = $derived(Object.values(data.decks).sort((a, b) => a.name.localeCompare(b.name)));
</script>

<div class="group" id="settings-lookup">
  <p class="label">{t('Word look-up')}</p>
  <div class="row plain">
    <span><strong>{t('Tap a word to look it up')}</strong><small>{t('In questions, answers, stories and dictation. Shows your own cards first, then your dictionaries, then Thoth’s meaning in that sentence.')}</small></span>
    <button class="switch" role="switch" aria-checked={look.on} aria-label={t('Word look-up')} onclick={() => setLook({ on: !look.on })}><span></span></button>
  </div>
  {#if look.on}
    <p class="small-label">{t('Thoth’s meaning in the sentence')}</p>
    <div class="seg grid2" role="group" aria-label={t('Thoth’s meaning in the sentence')}>
      <button aria-pressed={look.thoth === 'tap'} onclick={() => setLook({ thoth: 'tap' })}>{t('When I ask')}</button>
      <button aria-pressed={look.thoth === 'auto'} onclick={() => setLook({ thoth: 'auto' })}>{t('By itself when unsure')}</button>
    </div>
    <p class="hint">{look.thoth === 'auto' ? t('Thoth answers by himself when your dictionaries have no entry or several meanings. Each answer uses your AI connection.') : t('Thoth answers only when you tap Ask Thoth. Your deck and dictionaries work without an AI connection.')}</p>
    <p class="small-label">{t('Words the card asks about')}</p>
    <div class="seg grid2" role="group" aria-label={t('Words the card asks about')}>
      <button aria-pressed={look.asked === 'help'} onclick={() => setLook({ asked: 'help' })}>{t('Count as help')}</button>
      <button aria-pressed={look.asked === 'block'} onclick={() => setLook({ asked: 'block' })}>{t('Wait for the answer')}</button>
    </div>
    <p class="hint">{look.asked === 'help' ? t('Looking up the card’s own question or answer warns first, then counts as help: the card does not move up a stage.') : t('The card’s own question and answer can be looked up only once you’ve answered.')}</p>

    <p class="small-label">{t('Dictionaries')}</p>
    {#if dicts.length}
      <ul class="dicts">
        {#each dicts as d (d.id)}
          <li class="row plain">
            <span><strong>{d.title}</strong><small>{plural('{n} entry', '{n} entries', d.count)} · {size(d.bytes)}{d.from ? ` · ${d.from}${d.to ? ` → ${d.to}` : ''}` : ''}</small></span>
            {#if removing === d.id}
              <button class="quiet small" onclick={() => (removing = '')}>{t('Keep')}</button>
              <button class="danger small" onclick={() => remove(d.id)}>{t('Remove')}</button>
            {:else}
              <button class="icon-btn" aria-label={t('Remove {title}', { title: d.title })} onclick={() => (removing = d.id)}>×</button>
              <input type="checkbox" checked={dictOn(d.id)} aria-label={t('Use {title}', { title: d.title })} onchange={(e) => toggleDict(d.id, e.currentTarget.checked)} />
            {/if}
          </li>
        {/each}
      </ul>
    {:else}
      <p class="hint">{t('No dictionaries yet. Look-up still finds words on your own cards, and Thoth can explain any word.')}</p>
    {/if}
    <input bind:this={picker} type="file" accept=".zip" hidden onchange={pick} />
    <button class="quiet" disabled={progress !== null} onclick={() => picker?.click()}>{progress !== null ? t('Adding… {p}%', { p: Math.round(progress * 100) }) : t('Add a dictionary (.zip)')}</button>
    <p class="hint">{t('Dictionaries made for Yomitan work here, such as JMdict for Japanese or the Wiktionary dictionaries for many languages. They stay on this device.')}</p>
    {#if note}<p class="hint" role="status">{note}</p>{/if}
  {/if}
</div>

{#if connectable()}
  <div class="group" id="settings-connection">
    <p class="label">{t('Dictionary connection')}</p>
    <div class="row plain">
      <span><strong>{t('Let dictionary tools add cards')}</strong><small>{t('Yomitan, asbplayer and other tools that add cards to Anki through AnkiConnect can add them to Ankhwiz instead. Only on this device.')}</small></span>
      <button class="switch" role="switch" aria-checked={conn.on} aria-label={t('Dictionary connection')} onclick={() => setConn({ on: !conn.on })}><span></span></button>
    </div>
    {#if conn.on}
      {#if status.error}<p class="hint bad" role="alert">{t('Could not start: {error}. Another app (Anki with AnkiConnect, perhaps) may be using port {port}.', { error: status.error, port: conn.port })}</p>
      {:else if status.listening}<p class="hint" role="status">{t('Listening at {address}. In the tool, choose AnkiConnect with this address.', { address: status.listening })}{status.added ? ` ${plural('{n} card added so far.', '{n} cards added so far.', status.added)}` : ''}</p>{/if}
      <label class="row plain">
        <span><strong>{t('Port')}</strong><small>{t('8765 is the one tools expect. Change it only if Anki runs here too.')}</small></span>
        <input class="input port" inputmode="numeric" bind:value={port} onchange={setPort} />
      </label>
      <label class="row plain">
        <span><strong>{t('New cards go to')}</strong><small>{t('In a lesson called “{unit}”. A tool can also choose a deck by name.', { unit: t(INBOX) })}</small></span>
        <select class="input" value={conn.deck ?? ''} onchange={(e) => setConn({ deck: e.currentTarget.value || undefined })}>
          <option value="">{t('The deck the tool chooses')}</option>
          {#each decks as d (d.id)}<option value={d.name}>{d.name}</option>{/each}
        </select>
      </label>
      <p class="small-label">{t('Sites allowed')}</p>
      {#if conn.allowed.length}
        <ul class="dicts">
          {#each conn.allowed as o (o)}
            <li class="row plain"><span><strong>{o}</strong></span><button class="quiet small" onclick={() => forgetSite(o)}>{t('Remove')}</button></li>
          {/each}
        </ul>
      {:else}
        <p class="hint">{t('Browser extensions and apps on this device can connect. A web page is asked about first.')}</p>
      {/if}
    {/if}
  </div>
{/if}

<style>
  .group {
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .hint,
  small {
    font-size: 14px;
    color: var(--muted);
  }
  p {
    margin: 0;
  }
  .row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding: 12px 14px;
  }
  .row > span:first-child {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1;
  }
  .bad {
    color: var(--off-line);
  }
  .danger {
    border-color: var(--off-line);
    color: var(--off-line);
  }
  .switch {
    flex: none;
    width: 52px;
    height: 30px;
    border-radius: 15px;
    border: 2px solid var(--line);
    background: var(--pip-off);
    position: relative;
    padding: 0;
  }
  .switch span {
    position: absolute;
    left: 3px;
    top: 3px;
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: var(--surface);
    border: 1.5px solid var(--line);
    transition: left 0.15s ease;
  }
  .switch[aria-checked='true'] {
    background: var(--emerald);
    border-color: var(--emerald);
  }
  .switch[aria-checked='true'] span {
    left: 25px;
  }
  .seg.grid2 {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .seg.grid2 button {
    padding: 6px 8px;
    line-height: 1.2;
  }
  .seg.grid2 button + button {
    border-left: 0;
  }
  .small-label {
    margin: 6px 0 0;
    font-size: 14px;
    font-weight: 700;
  }
  .dicts {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .dicts strong {
    overflow-wrap: anywhere;
  }
  .small {
    min-height: 36px;
    padding: 0 10px;
  }
  .port {
    width: 6.5em;
  }
  select.input {
    max-width: 50%;
  }
</style>
