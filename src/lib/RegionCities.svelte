<script module lang="ts">
	export type Choice = { id: string; label: string };
</script>

<script lang="ts">
	let { cities, favourites, choose, toggle }: {
		cities: Choice[];
		favourites: Choice[];
		choose: (city: Choice) => void;
		toggle: (city: Choice) => void;
	} = $props();

	const size = 30;
	let page = $state(0);
	const last = $derived(Math.max(0, Math.ceil(cities.length / size) - 1));
	const start = $derived(Math.min(page, last) * size);
	const saved = $derived(new Set(favourites.map(city => city.id)));
</script>

{#if last}
	<label>City range
		<select bind:value={page}>
			{#each Array(last + 1) as _, i}
				<option value={i}>{cities[i * size].label.split(',')[0]} – {cities[Math.min((i + 1) * size, cities.length) - 1].label.split(',')[0]}</option>
			{/each}
		</select>
	</label>
{/if}
{#key start}
	<ul>
		{#each cities.slice(start, start + size) as city (city.id)}
			<li>
				<button type="button" class="choice" onclick={() => choose(city)}>{city.label}</button>
				<button type="button" class="star" aria-label={'Favourite ' + city.label}
					aria-pressed={saved.has(city.id)} onclick={() => toggle(city)}>
					<svg width="21" height="21" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">
						<path d="M12 2 15 8.5 22 9.5 17 14.5 18.2 22 12 18.4 5.8 22 7 14.5 2 9.5 9 8.5Z"/>
					</svg>
				</button>
			</li>
		{/each}
	</ul>
{/key}

<style>
	ul { list-style: none; padding: 0; margin: 0; max-height: min(360px, 43dvh); overflow-y: auto; overscroll-behavior: contain; }
	li { display: flex; border-bottom: 1px solid var(--grid); }
	button { background: none; color: var(--text-primary); border: none; font: inherit; cursor: pointer; min-height: 44px; }
	button:focus-visible { outline: 2px solid var(--series-uv); outline-offset: -2px; }
	button:hover { background: var(--surface-2); }
	.choice { flex: 1; text-align: left; padding: 8px; overflow-wrap: anywhere; }
	.star { width: 44px; color: var(--text-secondary); fill: none; }
	.star[aria-pressed="true"] { fill: currentColor; color: var(--series-uv); }
</style>
