<script lang="ts">
	import type { Briefing } from './briefing';
	import { formatClock } from './briefing';
	import { sessions, tennisForecast } from './planner';
	import WeatherIcon from './WeatherIcon.svelte';

	let { days }: { days: Briefing[] } = $props();
	let selected = $state(2);
	const start = $derived(sessions[selected].start);
	const games = $derived(days.map(day => tennisForecast(day, start)).filter(game => game !== undefined));
	const alternative = $derived(games.slice(1).find(game => !game.storm && !game.wet && game.wind < 30 && game.rain < games[0].rain));
</script>

<section class="card" aria-label="Tennis">
	<div class="line"><h2>Tennis</h2><small>{formatClock(start)}–{formatClock(start + 1)}</small></div>
	<div class="sessions" role="group" aria-label="Tennis time">
		{#each sessions as session, index}
			<button type="button" aria-pressed={selected === index} onclick={() => selected = index}>{session.name}</button>
		{/each}
	</div>
	<div aria-live="polite">
		{#each games as game}
			<div class="game">
				<WeatherIcon kind={game.kind} />
				<div><b>{game.name} · {game.label}</b><small>UV {game.uv} · Wind {game.wind} km/h</small></div>
				<strong>{game.temp}°</strong><small>{game.rain}% rain</small>
			</div>
		{:else}
			<p>Forecast unavailable for this time.</p>
		{/each}
		{#if games[0]?.wet && alternative}
			<p>{alternative.name} looks drier at {formatClock(start)}.</p>
		{/if}
	</div>
</section>

<style>
	.line, .game { display: flex; align-items: center; justify-content: space-between; gap: 9px; }
	.sessions { display: flex; background: var(--surface-1); border-radius: 11px; margin: 9px 0 4px; padding: 3px; }
	button { cursor: pointer; flex: 1; font: inherit; font-size: 13px; font-weight: 600; color: inherit; border: 0; background: none; border-radius: 9px; min-height: 39px; }
	button[aria-pressed="true"] { background: var(--accent); color: var(--surface-2); }
	.game { min-height: 61px; font-size: 13px; }
	.game + .game { border-top: 1px solid var(--grid); }
	.game div { flex: 1; }
	.game small { display: block; }
	.game > small { color: var(--series-rain); min-width: 53px; text-align: right; }
	p { padding: 9px 12px; margin: 6px 0 0; background: var(--mint); font-size: 13px; border-radius: 10px; }
</style>
