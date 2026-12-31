<script lang="ts">
  // One card asked in its subject's own way. The lesson around it shows the
  // question and the Check button; this part holds what is typed, tapped or
  // drawn, marks it (src/lib/tasks) and hands the mark back.
  import { onMount, untrack } from 'svelte';
  import { aiReady } from '../ai.svelte';
  import type { Exercise } from '../core/types';
  import { language, plural, t } from '../i18n';
  import { mediaUrl } from '../media';
  import { speak, voiceHelp } from '../speech';
  import { data } from '../store.svelte';
  import { eventsFor, played, span } from '../tasks/ask';
  import { countries, countryName, findCountry, km, lonLat, type Country } from '../tasks/geo';
  import { bare, blanks, markCell, markCells, markEquation, markOrder, markPlaces, markPoints, markSpot, markYear, orderMarks, parseEquation, parseYear, sameCode, yearText, type Cell } from '../tasks/mark';
  import { interval, INTERVALS, intervalName, LETTERS, noteName, notesOf } from '../tasks/music';
  import { canRun, runCode, type Ran } from '../tasks/run';
  import { shuffled } from '../tasks/shuffle';
  import { markWithThoth } from '../tasks/thoth';
  import type { Mark, Task } from '../tasks/types';
  import { evaluate, fill, markValue } from '../tasks/value';
  import CodeView from './CodeView.svelte';
  import Icon from './Icon.svelte';
  import Staff from './Staff.svelte';
  import StrokePad from './StrokePad.svelte';
  import TaskView from './TaskView.svelte';
  import WorldMap from './WorldMap.svelte';

  let {
    task: whole,
    ex,
    deckId,
    vars,
    lang = '',
    help,
    done,
    testing = false,
    ready = $bindable(false),
    label = $bindable(''),
    onMark,
  }: {
    task: Task;
    ex: Exercise;
    deckId: string;
    vars: Record<string, number>;
    /** The language of the answer side. */
    lang?: string;
    /** Stages 1 and 2: more is given. */
    help: boolean;
    done: boolean;
    testing?: boolean;
    ready?: boolean;
    /** Another word for the Check button, when a first press does something else. */
    label?: string;
    onMark: (mark: Mark, given: string, helped: boolean, byAi?: boolean) => void;
  } = $props();

  // The card changes only by remounting, so what it holds is set up once.
  const task = untrack(() => played(whole, help));
  const deck = $derived(data.decks[deckId]);
  const names = $derived(deck?.options.study?.noteNames ?? 'letters');
  let typed = $state('');
  let helped = $state(false);
  let mark = $state<Mark | null>(null);

  function finish(m: Mark, given: string, byAi = false) {
    mark = m;
    onMark(m, given, helped || help, byAi);
  }

  // value: the first steps as hints
  let hints = $state(0);
  const steps = $derived(task.kind === 'value' ? (task.steps ?? []).map((s) => fill(s, vars)) : []);

  // order, sort, match
  const pool = task.kind === 'order' ? shuffled(task.items) : task.kind === 'sort' ? shuffled(task.groups.flatMap((g) => g.items)) : task.kind === 'match' ? shuffled(task.pairs.map((p) => p[1])) : [];
  let row = $state<string[]>([]);
  let places = $state<Record<string, string>>({});
  const active = $derived(task.kind === 'match' ? (task.pairs.find((p) => !places[p[0]])?.[0] ?? '') : '');
  const placeRight = (k: string) => (task.kind === 'sort' ? task.groups.find((g) => g.items.includes(k))?.name : task.kind === 'match' ? task.pairs.find((p) => p[0] === k)?.[1] : '') ?? '';

  // equation
  const eq = task.kind === 'equation' ? parseEquation(task.equation) : null;
  let numbers = $state<string[]>(eq ? [...eq.left, ...eq.right].map(() => '') : []);
  const sub = (s: string) => s.replace(/(?<=[A-Za-z)\]])\d+/g, (m) => [...m].map((c) => '₀₁₂₃₄₅₆₇₈₉'[+c]).join('')).replace(/\^(\d*)([+-])/g, (_, n: string, sign: string) => [...n].map((c) => '⁰¹²³⁴⁵⁶⁷⁸⁹'[+c]).join('') + (sign === '+' ? '⁺' : '⁻'));

  // spot
  let url = $state('');
  let tap = $state<{ x: number; y: number } | null>(null);
  let aspect = $state(1);

  // timeline
  const events = task.kind === 'timeline' ? untrack(() => eventsFor(task, data.decks[deckId], ex.noteId)) : [];
  const [from, to] = task.kind === 'timeline' ? span(events, task.year) : [0, 1];
  let year = $state(task.kind === 'timeline' ? String(Math.round((from + to) / 2)) : '');
  let moved = $state(false);
  const at = (y: number) => ((y - from) / (to - from)) * 100;

  // map
  let list = $state.raw<Country[]>([]);
  let country = $state<Country | null>(null);
  let pin = $state<{ lat: number; lon: number } | null>(null);
  const wanted = $derived(task.kind === 'map' && task.country ? findCountry(list, task.country, [language(), lang]) : null);

  // table: at first only half the cells are asked
  const asked = task.kind === 'table' ? task.rows.map((r) => r.cells.map((c) => !!c && (!help || Math.random() < 0.5))) : [];
  if (task.kind === 'table' && !asked.flat().some(Boolean)) {
    const [r, c] = [task.rows.findIndex((x) => x.cells.some(Boolean)), 0];
    asked[r][Math.max(c, task.rows[r].cells.findIndex(Boolean))] = true;
  }
  let cells = $state<string[][]>(task.kind === 'table' ? task.rows.map((r) => r.cells.map(() => '')) : []);
  let cellMarks = $state<Cell[][]>([]);

  // pair
  const said = Math.random() < 0.5 ? 0 : 1;
  let choice = $state('');
  /** No voice here for the words to be heard in. */
  let mute = $state(false);

  // quote
  const bits = task.kind === 'quote' ? blanks(task.text, untrack(() => ex.stage)) : [];
  let words = $state<string[]>(bits.map(() => ''));

  // code
  let ran = $state<Ran | null>(null);
  let running = $state(false);
  async function run(code: string, l: string) {
    running = true;
    ran = await runCode(code, l);
    running = false;
  }

  // notes
  const tune = task.kind === 'notes' ? notesOf(task.abc) : [];
  const gap = tune.length > 1 ? interval(tune[0], tune[1]).id : '';
  const gapId = gap === 'd5' ? 'A4' : gap;
  let sign = $state(0);
  const offered = untrack(() => help) ? shuffled([gapId, ...shuffled(INTERVALS.filter((x) => x !== gapId)).slice(0, 3)]).sort((a, b) => INTERVALS.indexOf(a) - INTERVALS.indexOf(b)) : INTERVALS;

  // points
  let phase = $state<'write' | 'marking' | 'tick'>('write');
  let hits = $state<boolean[]>(task.kind === 'points' ? task.points.map(() => false) : []);
  let why = $state('');
  let byThoth = $state(false);
  const ai = $derived(aiReady() && data.ai.noticeSeen);

  onMount(() => {
    if (task.kind === 'spot') void mediaUrl(deckId, task.image).then((u) => (url = u ?? ''));
    if (task.kind === 'map') void countries().then((c) => (list = c));
    if (task.kind === 'pair') void speak(task.words[said], lang).then((r) => (mute = r !== 'ok'));
    return () => {
      ready = false;
      label = '';
    };
  });

  $effect(() => {
    ready = (() => {
      switch (task.kind) {
        case 'value':
          return !!typed.trim();
        case 'order':
          return row.length === task.items.length;
        case 'sort':
          return pool.every((p) => places[p]);
        case 'match':
          return task.pairs.every((p) => places[p[0]]);
        case 'equation':
          return !eq ? !!typed.trim() : numbers.some((n) => n.trim());
        case 'spot':
          return !!tap;
        case 'timeline':
          return moved && parseYear(year) !== null;
        case 'map':
          return task.country ? !!country : !!pin;
        case 'table':
          return cells.flat().some((c) => c.trim());
        case 'pair':
          return !!choice;
        case 'strokes':
          return false;
        case 'code':
          return !!typed.trim() && !running;
        case 'notes':
          return !!choice;
        case 'points':
          return phase !== 'marking';
        case 'quote':
          return words.some((w) => w.trim());
      }
    })();
    label = task.kind === 'points' && phase === 'write' ? (typed.trim() && ai && !testing ? t('Check with Thoth') : t('Show the points')) : task.kind === 'points' && phase === 'tick' ? t('Count it') : '';
  });

  export async function check(): Promise<void> {
    if (done) return;
    switch (task.kind) {
      case 'value': {
        const x = evaluate(task.value, vars);
        return finish(x === null ? { verdict: bare(typed) === bare(task.value) ? 'right' : 'wrong' } : markValue(typed, x, task.unit, task.tolerance), typed);
      }
      case 'order':
        return finish(markOrder(task.items, row), row.join(' → '));
      case 'sort':
        return finish(markPlaces(Object.fromEntries(pool.map((p) => [p, placeRight(p)])), places), pool.map((p) => `${p}: ${places[p]}`).join('; '));
      case 'match':
        return finish(markPlaces(Object.fromEntries(task.pairs), places), task.pairs.map((p) => `${p[0]} → ${places[p[0]]}`).join('; '));
      case 'equation': {
        if (!eq) return finish({ verdict: bare(typed).replace(/\s/g, '') === bare(task.equation).replace(/\s/g, '') ? 'right' : 'wrong' }, typed);
        const n = numbers.map((x) => (x.trim() ? Number(x) : 1));
        const all = [...eq.left, ...eq.right];
        const side = (a: number, b: number) => all.slice(a, b).map((s, i) => `${n[a + i] === 1 ? '' : n[a + i]}${s.what}`).join(' + ');
        return finish(markEquation(eq, n), `${side(0, eq.left.length)} ${eq.arrow} ${side(eq.left.length, all.length)}`);
      }
      case 'spot':
        return finish(markSpot(task, tap!.x, tap!.y, aspect), '');
      case 'timeline': {
        const y = parseYear(year)!;
        return finish(markYear(task, y), yearText(y));
      }
      case 'map': {
        if (task.country) return finish(wanted ? { verdict: country?.id === wanted.id ? 'right' : 'wrong', note: country?.id === wanted.id ? undefined : t('That is {country}.', { country: countryName(country!, language()) }) } : { verdict: 'right' }, countryName(country!, language()));
        const d = km(pin!, { lat: task.lat!, lon: task.lon! });
        return finish({ verdict: d <= 400 ? 'right' : d <= 900 ? 'nearly' : 'wrong', note: d <= 400 ? undefined : t('{n} km away.', { n: Math.round(d / 50) * 50 }) }, '');
      }
      case 'table': {
        cellMarks = task.rows.map((r, i) => r.cells.map((c, j) => (asked[i][j] ? markCell(c, cells[i][j]) : 'right')));
        const list = cellMarks.flatMap((r, i) => r.filter((_, j) => asked[i][j]));
        return finish(markCells(list), task.rows.flatMap((r, i) => r.cells.map((_, j) => (asked[i][j] ? cells[i][j] : ''))).filter(Boolean).join(', '));
      }
      case 'pair':
        return finish({ verdict: choice === task.words[said] ? 'right' : 'wrong', note: t('It said “{word}”.', { word: task.words[said] }) }, choice);
      case 'code': {
        if (task.ask === 'write') {
          await run(typed, task.lang);
          const r = ran as Ran | null;
          return finish({ verdict: r && !r.error && sameCode(r.output, task.output ?? '') ? 'right' : 'wrong', note: r?.error ? r.error.split('\n').pop() : undefined }, typed);
        }
        const want = task.ask === 'line' ? task.code.split('\n')[task.line!] : (task.output ?? '');
        return finish({ verdict: sameCode(want, typed, task.ask === 'line') ? 'right' : 'wrong' }, typed);
      }
      case 'notes': {
        if (task.ask === 'interval' && gap) return finish({ verdict: choice === gapId ? 'right' : 'wrong' }, intervalName(choice));
        const given = { letter: choice, acc: sign };
        const ok = choice === tune[0]?.letter && sign === tune[0]?.acc;
        return finish({ verdict: ok ? 'right' : choice === tune[0]?.letter ? 'nearly' : 'wrong', note: ok || choice !== tune[0]?.letter ? undefined : t('Look at the sharp or flat.') }, noteName(given, names));
      }
      case 'points': {
        if (phase === 'write') {
          if (typed.trim() && ai && !testing) {
            phase = 'marking';
            try {
              const r = await markWithThoth(ex.prompt, task.points, typed);
              hits = r.hit;
              why = r.why;
              byThoth = true;
            } catch (e) {
              why = e instanceof Error ? e.message : '';
            }
          }
          phase = 'tick';
          return;
        }
        return finish(markPoints(task.points, hits, task.need), typed, byThoth);
      }
      case 'quote': {
        const list = bits.map((b, i) => (b.gap ? markCell(b.text, words[i]) : null)).filter((x): x is Cell => !!x);
        return finish(markCells(list), bits.map((b, i) => (b.gap ? words[i] || '…' : b.text)).join(''));
      }
    }
  }

  function strokesDone(misses: number, total: number) {
    finish(misses === 0 ? { verdict: 'right' } : misses <= Math.max(1, Math.round(total * 0.25)) ? { verdict: 'nearly', note: plural('{n} stroke needed another try.', '{n} strokes needed another try.', misses) } : { verdict: 'wrong', note: plural('{n} stroke needed another try.', '{n} strokes needed another try.', misses) }, '');
  }

  function pickSpot(e: MouseEvent) {
    if (done) return;
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    tap = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  }
  /** The keyboard can place the mark too: arrows move it. */
  function spotKey(e: KeyboardEvent) {
    const step = { ArrowLeft: [-0.03, 0], ArrowRight: [0.03, 0], ArrowUp: [0, -0.03], ArrowDown: [0, 0.03] }[e.key];
    if (!step || done) return;
    e.preventDefault();
    const p = tap ?? { x: 0.5, y: 0.5 };
    tap = { x: Math.min(1, Math.max(0, p.x + step[0])), y: Math.min(1, Math.max(0, p.y + step[1])) };
  }
  const rowMarks = $derived(done && task.kind === 'order' ? orderMarks(task.items, row) : []);
</script>

<div class="task">
  {#if task.kind === 'value'}
    <label class="label" for="task-value">{task.unit ? t('Your answer, with its unit') : t('Your answer')}</label>
    <input id="task-value" class="field card {done ? mark?.verdict : ''}" bind:value={typed} readonly={done} autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" />
    {#if !done && steps.length > 1 && !testing}
      {#if hints}<ol class="hints">{#each steps.slice(0, hints) as s, i (i)}<li>{s}</li>{/each}</ol>{/if}
      {#if hints < steps.length - 1}<button class="quiet" onclick={() => (hints++, (helped = true))}>{hints ? t('Next step') : t('Show the first step')} <small>{t('(counts as help)')}</small></button>{/if}
    {/if}
  {:else if task.kind === 'order'}
    <ol class="row-list">
      {#each row as s, i (s)}
        <li><button class="item card" class:ok={done && rowMarks[i]} class:off={done && !rowMarks[i]} disabled={done} aria-label={t('{i}: take back', { i: s })} onclick={() => (row = row.filter((x) => x !== s))}><span class="badge">{i + 1}</span>{s}</button></li>
      {/each}
    </ol>
    {#if !done}
      {#if !row.length}<p class="hint">{t('Tap them in order, first to last.')}</p>{/if}
      <div class="bank">{#each pool.filter((p) => !row.includes(p)) as s (s)}<button class="item card" onclick={() => (row = [...row, s])}>{s}</button>{/each}</div>
    {/if}
  {:else if task.kind === 'sort'}
    {#each pool as p (p)}
      <div class="sort plain" class:ok={done && places[p] === placeRight(p)} class:off={done && places[p] !== placeRight(p)}>
        <span id="sort-{p}">{p}</span>
        <div class="seg" role="group" aria-labelledby="sort-{p}">
          {#each task.groups as g (g.name)}<button aria-pressed={places[p] === g.name} disabled={done} onclick={() => (places = { ...places, [p]: g.name })}>{#if done && placeRight(p) === g.name}<Icon name="check" size={14} /> {/if}{g.name}</button>{/each}
        </div>
      </div>
    {/each}
  {:else if task.kind === 'match'}
    {#each task.pairs as p (p[0])}
      <div class="match">
        <span class="card left" class:now={active === p[0] && !done}>{p[0]}</span>
        <span aria-hidden="true">→</span>
        {#if places[p[0]]}
          <button class="item card" class:ok={done && places[p[0]] === p[1]} class:off={done && places[p[0]] !== p[1]} disabled={done} aria-label={t('{i}: take back', { i: places[p[0]] })} onclick={() => (places = Object.fromEntries(Object.entries(places).filter(([k]) => k !== p[0])))}>{places[p[0]]}</button>
        {:else}<span class="slot">…</span>{/if}
      </div>
    {/each}
    {#if !done && active}
      <p class="hint">{t('What goes with “{x}”?', { x: active })}</p>
      <div class="bank">{#each pool.filter((x) => !Object.values(places).includes(x)) as x (x)}<button class="item card" onclick={() => (places = { ...places, [active]: x })}>{x}</button>{/each}</div>
    {/if}
  {:else if task.kind === 'equation'}
    {#if eq}
      <div class="eq" dir="ltr">
        {#each [...eq.left, ...eq.right] as s, i (i)}
          {#if i === eq.left.length}<span class="op">{eq.arrow}</span>{:else if i}<span class="op">+</span>{/if}
          <span class="species"><input class="num {done ? (Number(numbers[i] || 1) === s.n ? 'right' : 'wrong') : ''}" inputmode="numeric" maxlength="3" bind:value={numbers[i]} readonly={done} placeholder="1" aria-label={t('Number in front of {x}', { x: s.what })} />{sub(s.what)}</span>
        {/each}
      </div>
      {#if !done}<p class="hint">{t('Balance it: put a number in front of each. Empty means 1.')}</p>{/if}
    {:else}
      <input class="field card" bind:value={typed} readonly={done} aria-label={t('Your answer')} />
    {/if}
  {:else if task.kind === 'spot'}
    {#if url}
      <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
      <div class="spot plain" role="application" tabindex="0" aria-label={t('Tap the place on the picture, or move the mark with the arrow keys')} onclick={pickSpot} onkeydown={spotKey}>
        <img src={url} alt="" onload={(e) => { const img = e.currentTarget as HTMLImageElement; aspect = img.naturalWidth / Math.max(1, img.naturalHeight); }} />
        {#if done}<span class="ring" style="left:{task.x * 100}%;top:{task.y * 100}%;width:{task.r * 200}%"></span>{/if}
        {#if tap}<span class="dot {done ? mark?.verdict : ''}" style="left:{tap.x * 100}%;top:{tap.y * 100}%"></span>{/if}
      </div>
      {#if !done}<p class="hint">{t('Tap it on the picture.')}</p>{/if}
    {:else}<p class="hint">{t('The picture {image} is not on this device.', { image: task.image })}</p>{/if}
  {:else if task.kind === 'timeline'}
    <div class="line plain">
      <div class="track">
        {#each events as e (e.name + e.year)}<span class="event" style="left:{at(e.year)}%"><i></i></span>{/each}
        {#if done}<span class="event answer" style="left:{at(task.year)}%"><i></i><b>{yearText(task.year)}</b></span>{/if}
        {#if parseYear(year) !== null}<span class="event you" style="left:{Math.min(100, Math.max(0, at(parseYear(year)!)))}%"><i></i></span>{/if}
      </div>
      <input type="range" min={from} max={to} value={parseYear(year) ?? from} disabled={done} aria-label={t('Year on the timeline')} aria-valuetext={year} oninput={(e) => ((year = e.currentTarget.value), (moved = true))} />
      <div class="ends"><span>{yearText(from)}</span><span>{yearText(to)}</span></div>
      {#if events.length}<ul class="events">{#each [...events].sort((a, b) => a.year - b.year) as e (e.name + e.year)}<li><strong>{yearText(e.year)}</strong> {e.name}</li>{/each}</ul>{/if}
    </div>
    <label class="year"><span>{t('Year')}</span><input class="input" bind:value={year} oninput={() => (moved = true)} readonly={done} inputmode="text" /></label>
  {:else if task.kind === 'map'}
    <WorldMap {done} picked={country?.id ?? ''} answer={wanted?.id ?? ''} {pin} target={task.country ? null : { lat: task.lat!, lon: task.lon! }} onPick={(c) => (country = c)} onPoint={task.country ? undefined : (x, y) => (pin = lonLat(x, y))} />
    {#if !done}<p class="hint">{t('Tap it on the map. Make the map larger with + for small countries.')}</p>{/if}
  {:else if task.kind === 'table'}
    <div class="wide"><table>
      {#if task.cols.some(Boolean)}<thead><tr><td></td>{#each task.cols as c, i (i)}<th scope="col">{c}</th>{/each}</tr></thead>{/if}
      <tbody>
        {#each task.rows as r, i (i)}
          <tr><th scope="row">{r.name}</th>{#each r.cells as c, j (j)}<td dir="auto">{#if asked[i][j]}<input class="cell {done ? cellMarks[i]?.[j] : ''}" bind:value={cells[i][j]} readonly={done} lang={lang || undefined} autocomplete="off" autocapitalize="off" spellcheck="false" aria-label={[r.name, task.cols[j]].filter(Boolean).join(', ')} />{#if done && cellMarks[i]?.[j] !== 'right'}<small>{c}</small>{/if}{:else}{c}{/if}</td>{/each}</tr>
        {/each}
      </tbody>
    </table></div>
  {:else if task.kind === 'pair'}
    <p class="label">{t('Which word do you hear?')}</p>
    <button class="quiet again" onclick={() => speak(task.words[said], lang)}><Icon name="sound" /> {t('Hear it again')}</button>
    {#if mute}<p class="hint" role="status">{t('Reading aloud is not available on this device.')} {voiceHelp()}</p>{/if}
    <div class="two">{#each task.words as w (w)}<button class="item card" class:picked={choice === w && !done} class:ok={done && w === task.words[said]} class:off={done && choice === w && w !== task.words[said]} aria-pressed={choice === w} onclick={() => (done ? void speak(w, lang) : (choice = w))} lang={lang || undefined}>{w}{#if done} <Icon name="sound" size={16} />{/if}</button>{/each}</div>
  {:else if task.kind === 'strokes'}
    {#if done}<TaskView {task} {deckId} {lang} />{:else}<StrokePad text={task.text} japanese={(lang || deck?.options.look.lang || '').startsWith('ja')} guide={help} onDone={strokesDone} />{/if}
  {:else if task.kind === 'code'}
    {#if task.ask === 'line'}
      <p class="label">{t('Write the missing line')}</p>
      <CodeView code={task.code} lang={task.lang} hole={task.line} bind:value={typed} readonly={done} verdict={done ? mark?.verdict : ''} />
      {#if done && mark?.verdict === 'wrong'}<CodeView code={task.code.split('\n')[task.line!].trim()} lang={task.lang} />{/if}
    {:else}
      {#if task.code && (task.ask === 'output' || done)}<CodeView code={task.code} lang={task.lang} />{/if}
      <label class="label" for="task-code">{task.ask === 'write' ? t('Your code') : t('What does it print?')}</label>
      <textarea id="task-code" class="card area mono {done ? mark?.verdict : ''}" rows={task.ask === 'write' ? 6 : 3} bind:value={typed} readonly={done} autocomplete="off" autocapitalize="off" spellcheck="false" dir="ltr"></textarea>
      {#if task.ask === 'write' && task.output}<div class="out plain"><span class="label">{t('It should print')}</span><pre>{task.output}</pre></div>{/if}
    {/if}
    {#if canRun(task.lang) && (done || task.ask === 'write')}
      <button class="quiet" disabled={running || (task.ask === 'write' && !typed.trim())} onclick={() => run(task.ask === 'write' ? typed : task.code, task.lang)}><Icon name="play" size={16} /> {running ? t('Running…') : t('Run the code')}</button>
    {/if}
    {#if ran}<div class="out plain" role="status"><span class="label">{t('It printed')}</span><pre>{ran.output || (ran.error ? '' : t('(nothing)'))}</pre>{#if ran.error}<pre class="err">{ran.error}</pre>{/if}</div>{/if}
    {#if done && task.ask === 'output' && mark?.verdict === 'wrong'}<div class="out plain"><span class="label">{t('It prints')}</span><pre>{task.output}</pre></div>{/if}
  {:else if task.kind === 'notes'}
    <Staff abc={task.abc} sound={task.ask === 'interval' || done} />
    {#if task.ask === 'interval'}
      <div class="bank" role="radiogroup" aria-label={t('Intervals')}>{#each offered as id (id)}<button class="item card" role="radio" aria-checked={choice === id} class:picked={choice === id && !done} class:ok={done && id === gapId} class:off={done && choice === id && id !== gapId} disabled={done} onclick={() => (choice = id)}>{intervalName(id)}</button>{/each}</div>
    {:else}
      <div class="keys" role="radiogroup" aria-label={t('Notes')}>{#each LETTERS as l (l)}<button class="item card" role="radio" aria-checked={choice === l} class:picked={choice === l && !done} class:ok={done && l === tune[0]?.letter} class:off={done && choice === l && l !== tune[0]?.letter} disabled={done} onclick={() => (choice = l)}>{noteName({ letter: l, acc: 0 }, names)}</button>{/each}</div>
      <div class="seg" role="group" aria-label={t('Sharp or flat')}>{#each [[-1, '♭'], [0, '♮'], [1, '♯']] as [a, s] (a)}<button aria-pressed={sign === a} disabled={done} aria-label={a === -1 ? t('Flat') : a === 1 ? t('Sharp') : t('Natural')} onclick={() => (sign = a as number)}>{s}</button>{/each}</div>
      {#if done}<p class="hint">{t('It is {note}.', { note: noteName(tune[0], names) })}</p>{/if}
    {/if}
  {:else if task.kind === 'points'}
    {#if phase !== 'tick'}
      <label class="label" for="task-points">{t('Your answer, in your own words')}</label>
      <textarea id="task-points" class="card area" rows="5" bind:value={typed} readonly={phase === 'marking'}></textarea>
      <p class="hint" role="status">{phase === 'marking' ? t('Thoth is reading…') : whole.kind === 'compare' ? t('Compare {a} and {b}: {what}.', { a: whole.a, b: whole.b, what: whole.aspects.map((x) => x.aspect || '…').join(', ') }) : plural('{n} point to make.', '{n} points to make.', task.points.length)}</p>
    {:else}
      {#if typed.trim()}<div class="yours card"><p class="label">{t('You wrote')}</p><p>{typed}</p></div>{/if}
      <p class="label">{byThoth ? t('Thoth’s ticks. Tap one to change it.') : t('Tick the points you made')}</p>
      {#each task.points as p, i (p)}
        <label class="tick plain" class:on={hits[i]}><input type="checkbox" checked={hits[i]} disabled={done} onchange={() => (hits = hits.map((h, j) => (j === i ? !h : h)))} /> <span>{p}</span></label>
      {/each}
      {#if why}<p class="hint">{why}</p>{/if}
    {/if}
  {:else if task.kind === 'quote'}
    <p class="quote" dir="auto">{#each bits as b, i (i)}{#if b.gap}<input class="gap {done ? markCell(b.text, words[i]) : ''}" style="width:{Math.max(2.5, b.text.length * 0.68 + 1)}em" bind:value={words[i]} readonly={done} autocomplete="off" autocapitalize="off" spellcheck="false" aria-label={t('Missing word {n}', { n: bits.slice(0, i + 1).filter((x) => x.gap).length })} />{#if done && markCell(b.text, words[i]) !== 'right'}<small>{b.text}</small>{/if}{:else}{b.text}{/if}{/each}</p>
  {/if}

  {#if done && whole.kind === 'value' && steps.length}
    <details class="plain worked" open={mark?.verdict === 'wrong'}><summary>{t('Worked solution')}</summary><TaskView task={whole} {deckId} {vars} stepwise /></details>
  {:else if done && mark?.verdict !== 'right' && (whole.kind === 'order' || whole.kind === 'match' || whole.kind === 'compare' || whole.kind === 'equation')}
    <TaskView task={whole} {deckId} {vars} {lang} />
  {/if}
</div>

<style>
  .task > :global(.quiet) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
  }
  .task {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .field,
  .area {
    width: 100%;
    padding: 12px 14px;
    font: inherit;
    font-size: 20px;
    color: var(--text);
    background: var(--surface);
  }
  .area {
    font-size: 17px;
    resize: vertical;
  }
  .mono,
  pre {
    font-family: ui-monospace, 'Cascadia Code', Consolas, 'DejaVu Sans Mono', monospace;
  }
  pre {
    margin: 4px 0 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .err {
    color: var(--off-line);
  }
  .right {
    border-color: var(--ok-line);
    background: var(--ok-bg);
    color: var(--ok-text);
  }
  .nearly,
  .slip {
    border-color: var(--close-line);
    background: var(--close-bg);
    color: var(--close-text);
  }
  .wrong {
    border-color: var(--off-line);
    background: var(--off-bg);
    color: var(--off-text);
  }
  .hint {
    margin: 0;
    color: var(--muted);
    font-size: 15px;
  }
  .hints {
    margin: 0;
    padding-inline-start: 1.4em;
  }
  .item {
    min-height: 48px;
    padding: 8px 14px;
    display: flex;
    align-items: center;
    gap: 10px;
    font: inherit;
    font-weight: 600;
    text-align: start;
    color: var(--text);
    background: var(--surface);
    overflow-wrap: anywhere;
  }
  .item.ok,
  .sort.ok {
    border-color: var(--ok-line);
    background: var(--ok-bg);
    color: var(--ok-text);
  }
  .item.off,
  .sort.off {
    border-color: var(--off-line);
    background: var(--off-bg);
    color: var(--off-text);
  }
  .item.picked {
    border-color: var(--brass);
    background: var(--sel-bg);
    color: var(--text);
  }
  .row-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .row-list .item {
    width: 100%;
  }
  .badge {
    flex: none;
    width: 28px;
    height: 28px;
    border: 2px solid currentColor;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    font-size: 14px;
  }
  .bank {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
  }
  .sort {
    padding: 10px 12px;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .sort .seg button {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .sort .seg {
    flex-wrap: wrap;
  }
  .match {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: 8px;
  }
  .left,
  .slot {
    min-height: 48px;
    padding: 10px 12px;
  }
  .left.now {
    border-color: var(--brass);
  }
  .slot {
    border: 2px dashed var(--hair);
    color: var(--muted);
  }
  .eq {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    font-size: 24px;
    font-weight: 600;
  }
  .species {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .num {
    width: 2.1em;
    height: 48px;
    text-align: center;
    font: inherit;
    border: 2px solid var(--line);
    background: var(--surface);
    color: var(--text);
  }
  .num::placeholder {
    color: var(--muted);
    opacity: 0.6;
  }
  .spot {
    position: relative;
    cursor: crosshair;
  }
  .spot img {
    display: block;
    width: 100%;
  }
  .dot,
  .ring {
    position: absolute;
    transform: translate(-50%, -50%);
    border-radius: 50%;
    pointer-events: none;
  }
  .dot {
    width: 20px;
    height: 20px;
    border: 3px solid #fff;
    background: var(--ochre);
    box-shadow: 0 0 0 2px #1f1a14;
  }
  .ring {
    aspect-ratio: 1;
    border: 4px solid var(--ok-line);
    background: color-mix(in srgb, var(--ok-line) 25%, transparent);
  }
  .line {
    padding: 26px 16px 12px;
  }
  .track {
    position: relative;
    height: 26px;
    margin: 0 10px;
    border-bottom: 3px solid var(--line);
  }
  .event {
    position: absolute;
    bottom: -8px;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column-reverse;
    align-items: center;
  }
  .event i {
    width: 13px;
    height: 13px;
    border-radius: 50%;
    background: var(--brass);
    border: 2px solid var(--line);
  }
  .event.you i {
    background: var(--ochre);
    width: 17px;
    height: 17px;
  }
  .event.answer i {
    background: var(--ok-line);
  }
  .event b {
    font-size: 14px;
  }
  input[type='range'] {
    width: 100%;
    margin: 12px 0 0;
    accent-color: var(--ochre);
    min-height: 32px;
  }
  .ends {
    display: flex;
    justify-content: space-between;
    font-size: 14px;
    color: var(--muted);
  }
  .events {
    margin: 8px 0 0;
    padding: 0;
    list-style: none;
    font-size: 15px;
  }
  .year {
    display: flex;
    align-items: center;
    gap: 10px;
    font-weight: 600;
  }
  .year .input {
    width: 8em;
    font-size: 20px;
  }
  .wide {
    overflow-x: auto;
  }
  table {
    border-collapse: collapse;
    width: 100%;
  }
  th,
  td {
    padding: 6px 8px;
    border-bottom: 1px solid var(--hair);
    text-align: start;
  }
  tbody th {
    font-weight: 400;
    color: var(--muted);
  }
  .cell,
  .gap {
    font: inherit;
    padding: 4px 8px;
    border: 2px solid var(--line);
    background: var(--surface);
    color: var(--text);
  }
  .cell {
    width: 100%;
    min-width: 7em;
    min-height: 44px;
  }
  .cell.right,
  .gap.right {
    border-color: var(--ok-line);
    background: var(--ok-bg);
    color: var(--ok-text);
  }
  .cell.slip,
  .gap.slip {
    border-color: var(--close-line);
    background: var(--close-bg);
    color: var(--close-text);
  }
  .cell.wrong,
  .gap.wrong {
    border-color: var(--off-line);
    background: var(--off-bg);
    color: var(--off-text);
  }
  td small,
  .quote small {
    color: var(--ok-line);
    font-weight: 600;
  }
  .two {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 10px;
  }
  .two .item {
    justify-content: center;
    min-height: 64px;
    font-size: 20px;
  }
  .again {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
  }
  .keys {
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 6px;
  }
  .keys .item {
    justify-content: center;
    padding: 0;
  }
  .out {
    padding: 8px 12px;
  }
  .yours {
    padding: 10px 14px;
  }
  .yours p {
    margin: 0;
    white-space: pre-wrap;
  }
  .tick {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    padding: 12px;
    cursor: pointer;
  }
  .tick.on {
    border-color: var(--ok-line);
    background: var(--ok-bg);
    color: var(--ok-text);
  }
  .tick input {
    width: 20px;
    height: 20px;
    margin: 2px 0 0;
    flex: none;
  }
  .quote {
    margin: 0;
    font-size: 19px;
    line-height: 2.3;
    white-space: pre-wrap;
  }
  .gap {
    text-align: center;
    border-width: 0 0 2px;
  }
  .worked {
    padding: 10px 14px;
  }
  .worked summary {
    cursor: pointer;
    font-weight: 600;
    margin-bottom: 8px;
  }
</style>
