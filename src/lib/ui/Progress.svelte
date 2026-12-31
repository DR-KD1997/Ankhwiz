<script lang="ts">
  import Furi from './Furi.svelte';
  import { plural, stageName, t } from '../i18n';
  // Statistics for one deck, or for every deck: how well answers are
  // remembered, what is coming, how often you study, how cards are moving
  // through the stages, and the cards that keep slipping. The scheduler can be
  // fitted to this person's answers here. (Anki: Statistics, FSRS optimiser.)
  import { deckStats, fitFsrs, limits, today } from '../core';
  import { computeStats, heat, type Range } from '../stats';
  import { data, ensureAll, now, openPanel, setDeckOptions, snap, ui } from '../store.svelte';
  import { filledIn } from './cardIds';
  import Icon from './Icon.svelte';

  const deckId = $derived(ui.deckId!);
  const deck = $derived(data.decks[deckId]);
  const progress = $derived(data.progress[deckId] ?? {});
  const time = $derived(now());
  const day0 = $derived((void time, today()));

  let scope = $state<'deck' | 'all'>('deck');
  let range = $state<Range>('month');
  async function setScope(v: 'deck' | 'all') {
    if (v === 'all') await ensureAll();
    scope = v;
  }
  const progresses = $derived(scope === 'deck' ? [progress] : Object.values(data.progress));
  const s = $derived((void time, computeStats(progresses.map((p) => snap(p)), day0, range)));
  const core = $derived((void time, deckStats(snap(deck), snap(progress))));
  const aim = $derived(scope === 'deck' ? deck.options.retention : 0.9);

  // ---- Remembered when typed: a line over the range, against the aim. ----
  const W = 300;
  const H = 120;
  const yOf = (r: number) => 8 + ((1 - r) / 0.4) * (H - 16);
  const pts = $derived(s.buckets.map((b, i) => ({ x: 34 + (i * (W - 40)) / Math.max(1, s.buckets.length - 1), r: b.rate })).filter((p) => p.r !== null) as { x: number; r: number }[]);
  const line = $derived(pts.map((p) => `${Math.round(p.x)},${Math.round(yOf(Math.max(0.6, p.r)))}`).join(' '));
  const pct = (r: number | null) => (r === null ? '–' : `${Math.round(r * 100)}%`);

  // ---- Coming up ----
  const fTop = $derived(Math.max(1, ...s.forecast));
  const fAvg = $derived(Math.round(s.forecast.reduce((a, b) => a + b, 0) / 30));
  const fBusy = $derived(s.forecast.indexOf(Math.max(...s.forecast)));
  const dayName = (offset: number) =>
    offset === 0 ? t('today') : offset === 1 ? t('tomorrow') : new Date((day0 + offset) * 86_400_000).toLocaleDateString(undefined, { weekday: 'long' });

  // ---- Time ----
  const timeText = $derived.by(() => {
    if (!s.timed) return '–';
    const m = Math.round(s.seconds / 60);
    return m < 60 ? t('{m} min', { m }) : t('{h} h {m} min', { h: Math.floor(m / 60), m: m % 60 });
  });

  // ---- Stages by week ----
  const wTop = $derived(Math.max(1, ...s.weeks.map((w) => w.reduce((a, b) => a + b, 0))));
  const nowStages = $derived(s.weeks.at(-1) ?? [0, 0, 0, 0, 0]);

  // ---- Months over the activity grid ----
  const months = $derived.by(() => {
    const out: { col: number; name: string }[] = [];
    let last = -1;
    for (let c = 0; c < 15; c++) {
      const d = new Date(s.grid[c * 7].day * 86_400_000);
      if (d.getUTCMonth() !== last) {
        last = d.getUTCMonth();
        out.push({ col: c, name: d.toLocaleDateString(undefined, { month: 'short', timeZone: 'UTC' }) });
      }
    }
    return out.filter((m, i) => i === 0 || m.col - out[i - 1].col >= 3);
  });

  // ---- The scheduler ----
  const fit = $derived(deck.options.fsrs);
  let fitting = $state(false);
  let fitNote = $state('');
  const NEEDED = 300;
  async function fitToMe() {
    fitting = true;
    fitNote = '';
    await new Promise((r) => setTimeout(r, 30));
    try {
      const r = fitFsrs(snap(deck), snap(progress));
      if (!r.enough || !r.fit) fitNote = t('Not enough typed answers yet.');
      else if (!r.improved) fitNote = t('The standard settings already suit your answers, so nothing changed.');
      else {
        setDeckOptions(deckId, { fsrs: r.fit });
        const gain = Math.round(((r.fit.lossBefore - r.fit.lossAfter) / r.fit.lossBefore) * 100);
        fitNote = t('Fitted. Predictions match your answers {gain}% better than the standard settings.', { gain: Math.max(1, gain) });
      }
    } finally {
      fitting = false;
    }
  }
  function useStandard() {
    setDeckOptions(deckId, { fsrs: undefined });
    fitNote = '';
  }
  const fitDate = (day: number) => new Date(day * 86_400_000).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

  // ---- Tricky cards ----
  const noteOf = (cardId: string) => deck.notes[cardId.split(':')[0]];
  const tricky = $derived(core.tricky.slice(0, 6));
  function askThoth() {
    ui.aiTab = 'improve';
    ui.aiNotes = [...new Set(core.tricky.map((c) => c.split(':')[0]))];
    openPanel('ai');
  }
  const ranges: [Range, string][] = [
    ['month', t('Month')],
    ['quarter', t('3 months')],
    ['year', t('Year')],
  ];
</script>

<section class="prog">
  <header>
    <button class="icon-btn" aria-label={t('Back to lessons')} onclick={() => openPanel('path')}><Icon name="back" /></button>
    <h1 class="display">{t('Statistics')}</h1>
  </header>

  <select class="scope" aria-label={t('Statistics for')} value={scope} onchange={(e) => setScope(e.currentTarget.value as 'deck' | 'all')}>
    <option value="deck">{deck.name}</option>
    <option value="all">{t('All decks')}</option>
  </select>

  <div class="seg" role="tablist" aria-label={t('Range')}>
    {#each ranges as [v, name] (v)}
      <button role="tab" aria-selected={range === v} onclick={() => (range = v)}>{name}</button>
    {/each}
  </div>

  <div class="tiles">
    <div class="plain"><span class="label">{t('Remembered')}</span><b>{pct(s.remembered)}</b><small>{t('aim {x}%', { x: Math.round(aim * 100) })}</small></div>
    <div class="plain"><span class="label">{t('Answers')}</span><b>{s.answers.toLocaleString()}</b><small>{t('{n} a day', { n: Math.round(s.answers / s.rangeDays) })}</small></div>
    <div class="plain"><span class="label">{t('Time')}</span><b>{timeText}</b><small>{s.timed ? t('{n} min a day', { n: Math.round(s.seconds / 60 / s.rangeDays) }) : t('counted from 0.8.0')}</small></div>
    <div class="plain"><span class="label">{t('Days studied')}</span><b>{s.daysStudied}</b><small>{t('of {n} · streak {s}', { n: s.rangeDays, s: data.streak.count })}</small></div>
  </div>

  <div class="card group">
    <div class="head"><h2>{t('Remembered when typed')}</h2><small>{t('typed answers only')}</small></div>
    {#if pts.length >= 2}
      <svg width="100%" viewBox="0 0 {W} {H + 18}" role="img" aria-label={t('Share of typed answers remembered, from {a} to {b}, against an aim of {c}', { a: pct(pts[0].r), b: pct(pts.at(-1)!.r), c: pct(aim) })}>
        {#each [1, 0.8, 0.6] as r (r)}
          <line x1="34" x2={W} y1={yOf(r)} y2={yOf(r)} class="grid" />
          <text x="0" y={yOf(r) + 4} class="axis">{Math.round(r * 100)}%</text>
        {/each}
        <line x1="34" x2={W} y1={yOf(aim)} y2={yOf(aim)} class="aim" />
        <text x={W - 2} y={yOf(aim) - 5} class="aim-label" text-anchor="end">{t('aim {x}%', { x: Math.round(aim * 100) })}</text>
        <polyline points={line} class="line" />
        {#each pts as p, i (i)}<circle cx={p.x} cy={yOf(Math.max(0.6, p.r))} r="3.5" class="dot" />{/each}
      </svg>
      <p class="say">
        {#if s.remembered !== null && s.remembered >= aim}{t('On or above your aim of {x}%.', { x: Math.round(aim * 100) })}{:else if s.remembered !== null}{t('{a} remembered, under your aim of {x}%. Reviews come a little sooner when that happens.', { a: pct(s.remembered), x: Math.round(aim * 100) })}{/if}
      </p>
    {:else}
      <p class="say">{t('This fills in as you answer typed questions on days after you last saw a card.')}</p>
    {/if}
  </div>

  <div class="card group">
    <div class="head"><h2>{t('Coming up')}</h2><small>{t('next 30 days')}</small></div>
    <div class="bars" role="img" aria-label={t('Reviews due each day for the next 30 days: {x}', { x: s.forecast.join(', ') })}>
      {#each s.forecast as n, i (i)}<i class:now={i === 0} style="height: {Math.max(n ? 3 : 0, (n / fTop) * 100)}%"></i>{/each}
    </div>
    <div class="ticks"><span>{t('Today')}</span><span>+10</span><span>+20</span><span>+30</span></div>
    <p class="say">{#if s.forecast.some((n) => n > 0)}{@html t('<strong>{n} reviews a day</strong> on average; the busiest is {day} ({m}).', { n: fAvg, day: dayName(fBusy), m: s.forecast[fBusy] })}{:else}{t('Nothing comes back in the next 30 days. New cards join as you meet them.')}{/if}</p>
  </div>

  {#if scope === 'deck'}
    <div class="sched">
      <span class="grow">
        <strong>{fit ? t('Scheduler: fitted to you') : t('Scheduler: standard settings')}</strong>
        <small>
          {#if fit}{t('Fitted on {date} from {n} typed answers.', { date: fitDate(fit.day), n: fit.reviews })}
          {:else if s.fitAnswers >= NEEDED}{t('You have {n} typed answers, enough to fit the timing to how you remember.', { n: s.fitAnswers })}
          {:else}{t('Fitting needs {need} typed answers on days after a card was last seen; you have {n} so far.', { need: NEEDED, n: s.fitAnswers })}{/if}
        </small>
        {#if fitNote}<small class="note" role="status">{fitNote}</small>{/if}
      </span>
      {#if s.fitAnswers >= NEEDED}
        <button class="go" disabled={fitting} onclick={fitToMe}>{fitting ? t('Fitting…') : fit ? t('Fit again') : t('Fit to me')}</button>
      {/if}
      {#if fit}<button class="quiet" onclick={useStandard}>{t('Use standard')}</button>{/if}
    </div>
  {/if}

  <div class="card group">
    <div class="head"><h2>{t('Days you studied')}</h2><small>{t('last 15 weeks')}</small></div>
    <div class="heat-wrap">
      <div class="dows" aria-hidden="true"><span>{t('Mon')}</span><span></span><span>{t('Wed')}</span><span></span><span>{t('Fri')}</span><span></span><span>{t('Sun')}</span></div>
      <div>
        <div class="months" aria-hidden="true">{#each months as m (m.col)}<span style="grid-column: {m.col + 1}">{m.name}</span>{/each}</div>
        <div class="heat" role="img" aria-label={t('Answers each day for the last 15 weeks; studied on {n} days', { n: s.grid.filter((c) => c.n > 0).length })}>
          {#each s.grid as c (c.day)}<i class="h{heat(c.n)}" class:future={c.future} class:today={c.day === day0} title={c.future ? '' : plural('{n} answer', '{n} answers', c.n)}></i>{/each}
        </div>
      </div>
    </div>
    <div class="legend" aria-hidden="true"><span>{t('None')}</span><i class="h0"></i><i class="h1"></i><i class="h2"></i><i class="h3"></i><i class="h4"></i><span>{t('40+ answers')}</span></div>
  </div>

  <div class="card group">
    <div class="head"><h2>{t('Cards by stage')}</h2><small>{t('each week')}</small></div>
    <div class="stack" role="img" aria-label={t('Cards in each stage over 12 weeks; now {x}', { x: nowStages.join(', ') })}>
      {#each s.weeks as w, i (i)}
        <div class="col">{#each w as n, j (j)}<i class="st{j + 1}" style="height: {(n / wTop) * 100}%"></i>{/each}</div>
      {/each}
    </div>
    <div class="ticks"><span>{t('12 weeks ago')}</span><span>{t('This week')}</span></div>
    <div class="keys">
      {#each nowStages as n, j (j)}<span><i class="st{j + 1}"></i>{stageName(limits.stageNames[j])} <b>{n}</b></span>{/each}
    </div>
    {#if core.stopped}<p class="say">{t('{stopped} stopped (not asked until resumed in Cards).', { stopped: core.stopped })}</p>{/if}
  </div>

  <div class="card group">
    <h2>{t('Right first time, by stage')}</h2>
    {#each s.byStage as b (b.stage)}
      <div class="acc">
        <span>{stageName(limits.stageNames[b.stage - 1])}</span>
        <span class="track"><i style="width: {b.total ? (b.right / b.total) * 100 : 0}%"></i></span>
        <b>{b.total ? `${Math.round((b.right / b.total) * 100)}%` : '–'}</b>
      </div>
    {/each}
  </div>

  {#if scope === 'deck'}
    <div class="card group">
      <div class="head"><h2>{t('Most often missed')}</h2></div>
      {#if tricky.length}
        <ul>
          {#each tricky as c (c)}
            {@const n = noteOf(c)}
            {#if n}
              <li>
                <button class="row" onclick={() => ((ui.editNote = n.id), openPanel('contents'))}>
                  <span class="grow"><strong dir="auto"><Furi text={n.cloze ? filledIn(n.front) : n.front} /></strong><small dir="auto"><Furi text={n.cloze ? '' : n.back} /></small></span>
                  <span class="miss">{plural('{n} miss', '{n} misses', progress[c]?.lapses ?? 0)}</span>
                </button>
              </li>
            {/if}
          {/each}
        </ul>
        <div class="pair">
          <button class="quiet" onclick={() => openPanel('practice')}>{t('Practise them')}</button>
          <button class="quiet" onclick={askThoth}>{t('Ask Thoth to improve them')}</button>
        </div>
      {:else}
        <p class="say">{t('None so far.')}</p>
      {/if}
    </div>
  {/if}
</section>

<style>
  .prog {
    width: 100%;
    max-width: 560px;
    margin: 0 auto;
    padding-block: 20px 40px;
    padding-left: max(16px, env(safe-area-inset-left, 0px));
    padding-right: max(16px, env(safe-area-inset-right, 0px));
    display: flex;
    flex-direction: column;
    gap: 14px;
  }
  header {
    display: flex;
    align-items: center;
    gap: 12px;
  }
  h1 {
    font-size: 24px;
  }
  h2 {
    margin: 0;
    font-family: var(--display);
    font-size: 20px;
    font-weight: 400;
  }
  .scope {
    padding: 0 10px;
    border: 2px solid var(--line);
    background: var(--surface);
    color: var(--text);
    min-height: 48px;
    font-weight: 700;
  }
  .seg {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }
  .tiles {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 10px;
  }
  .tiles div {
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .tiles b {
    font-family: var(--body);
    font-size: 28px;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    line-height: 1.1;
  }
  small {
    font-size: 13px;
    color: var(--muted);
  }
  .card {
    padding: 14px;
    border: 2px solid var(--line);
    background: var(--surface);
  }
  .group {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }
  .say {
    margin: 0;
    font-size: 14px;
    line-height: 1.4;
  }
  svg .grid {
    stroke: var(--hair);
  }
  svg .axis {
    font-size: 11px;
    fill: var(--muted);
  }
  svg .aim {
    stroke: var(--brass);
    stroke-width: 2;
    stroke-dasharray: 5 4;
  }
  svg .aim-label {
    font-size: 11px;
    font-weight: 700;
    fill: var(--muted);
  }
  svg .line {
    fill: none;
    stroke: var(--chart);
    stroke-width: 3;
    stroke-linejoin: round;
    stroke-linecap: round;
  }
  svg .dot {
    fill: var(--surface);
    stroke: var(--chart);
    stroke-width: 2.5;
  }
  .bars {
    display: flex;
    align-items: flex-end;
    gap: 3px;
    height: 110px;
    border-bottom: 2px solid var(--line);
  }
  .bars i {
    flex: 1;
    background: var(--muted);
  }
  .bars i.now {
    background: var(--brass);
  }
  .ticks {
    display: flex;
    justify-content: space-between;
    font-size: 11px;
    color: var(--muted);
  }
  .sched {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    padding: 12px 14px;
    border: 2px solid var(--brass);
    background: var(--sel-bg);
  }
  .sched .grow {
    flex: 1 1 200px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .sched small {
    color: var(--text);
  }
  .sched .note {
    font-weight: 700;
  }
  .go {
    min-height: 44px;
    padding: 0 14px;
    border: 2px solid var(--go-line);
    background: var(--go-bg);
    color: var(--go-text);
    font: inherit;
    font-weight: 700;
    cursor: pointer;
  }
  .heat-wrap {
    display: flex;
    gap: 6px;
    overflow-x: auto;
  }
  .dows {
    display: grid;
    grid-template-rows: repeat(7, 16px);
    row-gap: 3px;
    padding-top: 17px;
    font-size: 10px;
    color: var(--muted);
  }
  .months {
    display: grid;
    grid-template-columns: repeat(15, 16px);
    column-gap: 3px;
    height: 14px;
    margin-bottom: 3px;
    font-size: 10px;
    color: var(--muted);
    white-space: nowrap;
  }
  .heat {
    display: grid;
    grid-template-rows: repeat(7, 16px);
    grid-auto-flow: column;
    grid-auto-columns: 16px;
    gap: 3px;
  }
  .heat i,
  .legend i {
    background: var(--heat0);
  }
  .heat i.future {
    background: transparent;
    outline: 1px dashed var(--hair);
    outline-offset: -1px;
  }
  .heat i.today {
    outline: 2px solid var(--text);
    outline-offset: -1px;
  }
  .h1 {
    background: var(--heat1) !important;
  }
  .h2 {
    background: var(--heat2) !important;
  }
  .h3 {
    background: var(--heat3) !important;
  }
  .h4 {
    background: var(--heat4) !important;
  }
  .legend {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    color: var(--muted);
  }
  .legend i {
    width: 14px;
    height: 14px;
  }
  .stack {
    display: flex;
    align-items: flex-end;
    gap: 5px;
    height: 150px;
    border-bottom: 2px solid var(--line);
  }
  .stack .col {
    flex: 1;
    height: 100%;
    display: flex;
    flex-direction: column-reverse;
  }
  .st1 {
    background: var(--st1);
  }
  .st2 {
    background: var(--st2);
  }
  .st3 {
    background: var(--st3);
  }
  .st4 {
    background: var(--st4);
  }
  .st5 {
    background: var(--st5);
  }
  .keys {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 12px;
    font-size: 13px;
  }
  .keys span {
    display: inline-flex;
    align-items: center;
    gap: 5px;
  }
  .keys i {
    width: 12px;
    height: 12px;
    border: 1px solid var(--line);
  }
  .acc {
    display: grid;
    grid-template-columns: 130px minmax(0, 1fr) 42px;
    gap: 8px;
    align-items: center;
    font-size: 14px;
  }
  .track {
    height: 12px;
    border: 1.5px solid var(--line);
    background: var(--bg);
  }
  .track i {
    display: block;
    height: 100%;
    background: var(--chart);
  }
  .acc b {
    text-align: right;
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .row {
    width: 100%;
    display: flex;
    gap: 10px;
    align-items: center;
    padding: 8px 2px;
    border: none;
    border-top: 1px solid var(--hair);
    background: none;
    color: var(--text);
    text-align: left;
    font: inherit;
    cursor: pointer;
  }
  .row .grow {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .miss {
    flex: none;
    padding: 1px 7px;
    background: var(--pill-bg);
    color: var(--pill-text);
    font-size: 13px;
    font-weight: 700;
  }
  .pair {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
  }
  .pair button {
    flex: 1 1 180px;
    min-height: 48px;
  }
</style>
