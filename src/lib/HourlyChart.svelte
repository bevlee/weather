<script lang="ts">
	import { UV_THRESHOLD, formatClock, parseClock, type HourPoint } from '#lib/briefing.ts';

	let { hours, leave, home }: { hours: HourPoint[]; leave: string; home: string } = $props();

	let width = $state(360);
	let hover = $state<number | null>(null);

	const M = { left: 36, right: 10 };
	const PANEL_H = 78;
	const GAP = 26;
	const TOP = 44; // room for the Leave / Home annotations above the first panel title
	const panels = ['temp', 'uv', 'rain'] as const;
	const panelTop = (i: number) => TOP + i * (PANEL_H + GAP);
	const height = TOP + panels.length * PANEL_H + (panels.length - 1) * GAP + 22;

	const hourOf = (t: string) => Number(t.slice(11, 13)) + Number(t.slice(14, 16)) / 60;
	const h0 = $derived(hourOf(hours[0].time));
	const h1 = $derived(hourOf(hours[hours.length - 1].time));
	const plotW = $derived(Math.max(100, width - M.left - M.right));
	const step = $derived(plotW / hours.length);
	// Each hour owns a band; points sit at the band centre.
	const x = (hr: number) => M.left + ((hr - h0) / (h1 - h0 + 1)) * plotW + step / 2;

	// Temperature scale: padded to whole degrees.
	const tMin = $derived(Math.floor(Math.min(...hours.map((h) => h.temp))) - 1);
	const tMax = $derived(Math.ceil(Math.max(...hours.map((h) => h.temp))) + 1);
	const yTemp = (v: number) => panelTop(0) + PANEL_H - ((v - tMin) / (tMax - tMin)) * PANEL_H;
	const tempPath = $derived(
		hours.map((h, i) => `${i ? 'L' : 'M'}${x(hourOf(h.time)).toFixed(1)},${yTemp(h.temp).toFixed(1)}`).join('')
	);

	const uvMax = $derived(Math.max(6, Math.ceil(Math.max(...hours.map((h) => h.uv)))));
	const yUv = (v: number) => panelTop(1) + PANEL_H - (v / uvMax) * PANEL_H;
	const yRain = (v: number) => panelTop(2) + PANEL_H - (v / 100) * PANEL_H;

	/** Bar with 4px rounded top, square on the baseline. */
	function bar(cx: number, yTop: number, base: number, w: number) {
		const h = base - yTop;
		if (h <= 0.5) return '';
		const r = Math.min(4, w / 2, h);
		const l = cx - w / 2;
		return `M${l},${base}V${yTop + r}Q${l},${yTop} ${l + r},${yTop}H${l + w - r}Q${l + w},${yTop} ${l + w},${yTop + r}V${base}Z`;
	}
	const barW = $derived(Math.max(2, step - 2));

	const ticks = $derived(hours.filter((h) => hourOf(h.time) % 3 === 0).map((h) => hourOf(h.time)));
	const leaveH = $derived(parseClock(leave));
	const homeH = $derived(parseClock(home));
	// Interpolated x for a fractional clock time (commute markers).
	const xAt = (hr: number) => x(hr);

	function onMove(e: PointerEvent) {
		const rect = (e.currentTarget as SVGElement).getBoundingClientRect();
		const px = e.clientX - rect.left - M.left;
		const i = Math.floor(px / step);
		hover = i >= 0 && i < hours.length ? i : null;
	}

	const hovered = $derived(hover == null ? null : hours[hover]);
	const tipLeft = $derived(hover == null ? 0 : Math.min(Math.max(x(hourOf(hours[hover].time)), 70), width - 70));
</script>

<figure class="chart" bind:clientWidth={width}>
	<svg
		{width}
		{height}
		role="img"
		aria-label="Hourly temperature, UV index and chance of rain"
		onpointermove={onMove}
		onpointerdown={onMove}
		onpointerleave={() => (hover = null)}
	>
		<!-- Commute markers -->
		{#each [{ h: leaveH, label: 'Leave' }, { h: homeH, label: 'Home' }] as m (m.label)}
			{#if m.h >= h0 && m.h <= h1 + 1}
				<line class="marker" x1={xAt(m.h)} x2={xAt(m.h)} y1={16} y2={panelTop(2) + PANEL_H} />
				<text class="marker-label" x={xAt(m.h)} y={11} text-anchor="middle">{m.label}</text>
			{/if}
		{/each}

		<!-- Temperature -->
		<text class="panel-title" x={M.left} y={panelTop(0) - 6}>Temperature °C</text>
		{#each [tMin, Math.round((tMin + tMax) / 2), tMax] as t (t)}
			<line class="grid" x1={M.left} x2={width - M.right} y1={yTemp(t)} y2={yTemp(t)} />
			<text class="axis" x={M.left - 6} y={yTemp(t)} dy="0.32em" text-anchor="end">{t}°</text>
		{/each}
		<path class="temp-line" d={tempPath} />

		<!-- UV -->
		<text class="panel-title" x={M.left} y={panelTop(1) - 6}>UV</text>
		<line class="grid" x1={M.left} x2={width - M.right} y1={yUv(0)} y2={yUv(0)} />
		<text class="axis" x={M.left - 6} y={yUv(0)} dy="0.32em" text-anchor="end">0</text>
		<text class="axis" x={M.left - 6} y={yUv(uvMax)} dy="0.32em" text-anchor="end">{uvMax}</text>
		{#each hours as h (h.time)}
			<path class={h.uv >= UV_THRESHOLD ? 'uv-bar high' : 'uv-bar'} d={bar(x(hourOf(h.time)), yUv(h.uv), yUv(0), barW)} />
		{/each}
		<line class="threshold" x1={M.left} x2={width - M.right} y1={yUv(UV_THRESHOLD)} y2={yUv(UV_THRESHOLD)} />
		<text class="axis threshold-label" x={M.left - 6} y={yUv(UV_THRESHOLD)} dy="0.32em" text-anchor="end">{UV_THRESHOLD}</text>
		<text class="threshold-label" x={width - M.right} y={yUv(UV_THRESHOLD) - 4} text-anchor="end">sunscreen</text>

		<!-- Rain -->
		<text class="panel-title" x={M.left} y={panelTop(2) - 6}>Chance of rain</text>
		{#each [0, 50, 100] as r (r)}
			<line class="grid" x1={M.left} x2={width - M.right} y1={yRain(r)} y2={yRain(r)} />
			<text class="axis" x={M.left - 6} y={yRain(r)} dy="0.32em" text-anchor="end">{r}%</text>
		{/each}
		{#each hours as h (h.time)}
			<path class="rain-bar" d={bar(x(hourOf(h.time)), yRain(h.rain), yRain(0), barW)} />
		{/each}

		<!-- X axis -->
		{#each ticks as t (t)}
			<text class="axis" x={x(t)} y={height - 6} text-anchor="middle">{formatClock(t)}</text>
		{/each}

		<!-- Hover crosshair -->
		{#if hovered}
			{@const hx = x(hourOf(hovered.time))}
			<line class="crosshair" x1={hx} x2={hx} y1={TOP} y2={panelTop(2) + PANEL_H} />
			<circle class="temp-dot" cx={hx} cy={yTemp(hovered.temp)} r="4" />
		{/if}
	</svg>

	{#if hovered}
		<div class="tooltip" style:left="{tipLeft}px">
			<strong>{formatClock(hourOf(hovered.time))}</strong>
			<span>{Math.round(hovered.temp)}° · feels {Math.round(hovered.feels)}°</span>
			<span>UV {Math.round(hovered.uv)} · rain {hovered.rain}% · {hovered.rainMm === null ? 'amount unavailable' : `${hovered.rainMm.toFixed(1)} mm`}</span>
		</div>
	{/if}

	<details class="table-view">
		<summary>Show as table</summary>
		<table>
			<thead><tr><th>Time</th><th>Temp</th><th>Feels</th><th>UV</th><th>Rain chance</th><th>Rain in preceding hour</th><th>Wind</th></tr></thead>
			<tbody>
				{#each hours as h (h.time)}
					<tr>
						<td>{formatClock(hourOf(h.time))}</td>
						<td>{Math.round(h.temp)}°</td>
						<td>{Math.round(h.feels)}°</td>
						<td>{Math.round(h.uv)}</td>
						<td>{h.rain}%</td>
						<td>{h.rainMm === null ? '—' : `${h.rainMm.toFixed(1)} mm`}</td>
						<td>{Math.round(h.wind)} km/h</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</details>
</figure>

<style>
	.chart {
		position: relative;
		margin: 0;
		min-width: 0;
		touch-action: auto;
	}
	svg {
		display: block;
		overflow: visible;
		font-size: 11px;
	}
	.panel-title {
		fill: var(--text-secondary);
		font-size: 12px;
		font-weight: 600;
	}
	.axis {
		fill: var(--text-muted);
		font-variant-numeric: tabular-nums;
	}
	.grid {
		stroke: var(--grid);
		stroke-width: 1;
	}
	.temp-line {
		fill: none;
		stroke: var(--series-temp);
		stroke-width: 2;
		stroke-linejoin: round;
		stroke-linecap: round;
	}
	.temp-dot {
		fill: var(--series-temp);
		stroke: var(--surface-1);
		stroke-width: 2;
	}
	.uv-bar {
		fill: var(--uv-low);
	}
	.uv-bar.high {
		fill: var(--series-uv);
	}
	.rain-bar {
		fill: var(--series-rain);
	}
	.threshold {
		stroke: var(--text-secondary);
		stroke-width: 1;
		stroke-dasharray: 3 3;
	}
	.threshold-label {
		fill: var(--text-secondary);
		font-weight: 600;
	}
	.marker {
		stroke: var(--text-muted);
		stroke-width: 1;
		stroke-dasharray: 1 3;
	}
	.marker-label {
		fill: var(--text-secondary);
		font-size: 11px;
	}
	.crosshair {
		stroke: var(--text-secondary);
		stroke-width: 1;
	}
	.tooltip {
		position: absolute;
		top: 0;
		transform: translate(-50%, -100%);
		display: grid;
		gap: 2px;
		padding: 6px 10px;
		border-radius: 8px;
		background: var(--surface-2);
		border: 1px solid var(--grid);
		box-shadow: 0 4px 12px rgb(0 0 0 / 0.12);
		font-size: 12px;
		white-space: nowrap;
		pointer-events: none;
		font-variant-numeric: tabular-nums;
	}
	.table-view {
		margin-top: 8px;
		font-size: 13px;
	}
	.table-view summary {
		min-height: 44px;
		line-height: 44px;
		cursor: pointer;
		color: var(--text-secondary);
	}
	.table-view { overflow-x: auto; }
	table {
		width: 100%;
		border-collapse: collapse;
		margin-top: 6px;
		font-variant-numeric: tabular-nums;
	}
	th,
	td {
		text-align: right;
		padding: 3px 4px;
		border-bottom: 1px solid var(--grid);
	}
	th:first-child,
	td:first-child {
		text-align: left;
	}
</style>
