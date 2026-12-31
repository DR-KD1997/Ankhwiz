<script lang="ts">
  // A map of the world to tap. It can be moved with a drag, made larger with
  // the buttons or the wheel, and used from the keyboard (each country is a stop).
  import { language, t } from '../i18n';
  import { boxOf, countries, countryName, MAP, plate, type Country } from '../tasks/geo';
  let {
    picked = '',
    answer = '',
    pin = null,
    target = null,
    done = false,
    onPick,
    onPoint,
  }: { picked?: string; answer?: string; pin?: { lat: number; lon: number } | null; target?: { lat: number; lon: number } | null; done?: boolean; onPick?: (c: Country) => void; onPoint?: (x: number, y: number) => void } = $props();
  let list = $state.raw<Country[]>([]);
  void countries().then((c) => (list = c));
  let view = $state({ x: 0, y: 20, w: MAP.w, h: 430 });
  let svg = $state<SVGSVGElement>();
  function zoom(by: number, cx = view.x + view.w / 2, cy = view.y + view.h / 2) {
    const w = Math.min(MAP.w, Math.max(60, view.w * by));
    const h = (w * 430) / MAP.w;
    const u = w / view.w;
    view = { x: Math.min(MAP.w - w, Math.max(0, cx - (cx - view.x) * u)), y: Math.min(MAP.h - h, Math.max(0, cy - (cy - view.y) * u)), w, h };
  }
  const at = (e: { clientX: number; clientY: number }) => {
    const r = svg!.getBoundingClientRect();
    return { x: view.x + ((e.clientX - r.left) / r.width) * view.w, y: view.y + ((e.clientY - r.top) / r.height) * view.h };
  };
  let drag: { x: number; y: number; vx: number; vy: number; moved: boolean } | null = null;
  function down(e: PointerEvent) {
    drag = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false };
  }
  function move(e: PointerEvent) {
    if (!drag || !svg) return;
    const r = svg.getBoundingClientRect();
    const [dx, dy] = [e.clientX - drag.x, e.clientY - drag.y];
    if (Math.hypot(dx, dy) > 6) drag.moved = true;
    if (drag.moved) view = { ...view, x: Math.min(MAP.w - view.w, Math.max(0, drag.vx - (dx / r.width) * view.w)), y: Math.min(MAP.h - view.h, Math.max(0, drag.vy - (dy / r.height) * view.h)) };
  }
  function tap(c: Country | null, e: MouseEvent) {
    const moved = drag?.moved;
    drag = null;
    if (moved || done) return;
    e.stopPropagation();
    if (onPoint) {
      const p = at(e);
      onPoint(p.x, p.y);
    } else if (c) onPick?.(c);
  }
  // Once answered, bring the right place into view when it is small.
  $effect(() => {
    if (!done || !list.length) return;
    const c = list.find((x) => x.id === answer);
    const b = c ? boxOf(c.d) : target ? { ...plate(target.lon, target.lat), w: 0, h: 0 } : null;
    if (!b || b.w > 300) return;
    const w = Math.min(MAP.w, Math.max(160, b.w * 4));
    const h = (w * 430) / MAP.w;
    view = { x: Math.min(MAP.w - w, Math.max(0, b.x + b.w / 2 - w / 2)), y: Math.min(MAP.h - h, Math.max(0, b.y + b.h / 2 - h / 2)), w, h };
  });
  const dot = $derived(view.w / 90);
</script>

<div class="map plain">
  <svg bind:this={svg} viewBox="{view.x} {view.y} {view.w} {view.h}" role="group" aria-label={t('Map of the world')} onpointerdown={down} onpointermove={move} onpointerleave={() => (drag = null)} onwheel={(e) => (e.preventDefault(), zoom(e.deltaY > 0 ? 1.2 : 0.83, at(e).x, at(e).y))}>
    <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
    <rect class="sea" x="0" y="0" width={MAP.w} height={MAP.h} onclick={(e) => tap(null, e)} />
    {#each list as c (c.id + c.name)}
      <path
        d={c.d}
        class:picked={picked === c.id && !done}
        class:ok={done && answer === c.id}
        class:off={done && picked === c.id && answer !== c.id}
        role="button"
        tabindex={onPoint || done ? -1 : 0}
        aria-label={done ? countryName(c, language()) : t('A country')}
        aria-pressed={picked === c.id}
        onclick={(e) => tap(c, e)}
        onkeydown={(e) => (e.key === 'Enter' || e.key === ' ') && !done && (e.preventDefault(), e.stopPropagation(), onPick?.(c))}
      />
    {/each}
    {#if done && target}{@const p = plate(target.lon, target.lat)}<circle class="target" cx={p.x} cy={p.y} r={dot} />{/if}
    {#if pin}{@const p = plate(pin.lon, pin.lat)}<circle class="pin" cx={p.x} cy={p.y} r={dot} />{/if}
  </svg>
  <div class="zoom">
    <button class="icon-btn" aria-label={t('Larger')} onclick={() => zoom(0.6)}>+</button>
    <button class="icon-btn" aria-label={t('Smaller')} onclick={() => zoom(1.67)}>−</button>
  </div>
</div>

<style>
  .map {
    position: relative;
    overflow: hidden;
  }
  svg {
    display: block;
    width: 100%;
    touch-action: none;
    cursor: pointer;
  }
  .sea {
    fill: color-mix(in srgb, var(--emerald) 14%, var(--surface));
  }
  path {
    fill: color-mix(in srgb, var(--brass) 38%, var(--surface));
    stroke: var(--surface);
    stroke-width: 1px;
    vector-effect: non-scaling-stroke;
  }
  path:hover,
  path:focus-visible {
    fill: var(--brass);
    outline: none;
    stroke: var(--focus);
    stroke-width: 2px;
  }
  path.picked {
    fill: var(--badge-bg);
    stroke: var(--text);
    stroke-width: 2px;
  }
  path.ok {
    fill: var(--ok-line);
  }
  path.off {
    fill: var(--off-line);
  }
  .pin {
    fill: var(--ochre);
    stroke: var(--surface);
  }
  .target {
    fill: var(--ok-line);
    stroke: var(--surface);
  }
  .zoom {
    position: absolute;
    right: 6px;
    top: 6px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .zoom button {
    background: var(--surface);
    font-size: 22px;
    font-weight: 600;
  }
</style>
