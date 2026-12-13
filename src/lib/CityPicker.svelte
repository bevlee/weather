<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { browseCountries, cities, cityLabel, loadCities, suggestions, suggestionGroups, type SuggestionGroup } from './cities';
	import RegionCities, { type Choice } from './RegionCities.svelte';
	import type { BrowseIndex } from './city-worker';
	import { nearbyCity } from './nearby';

	let { place, busy = false }: { place: string; busy?: boolean } = $props();
	const storageKey = 'wr-favourite-cities';
	let favourites = $state.raw<Choice[]>([]);
	let storageError = $state(false);
	let trigger: HTMLButtonElement;
	let open = $state(false);
	let view = $state<'Popular' | 'Favourites' | 'All cities'>('Popular');
	let group = $state<SuggestionGroup>('Australia');
	let division = $state('');
	let selected = $state<Choice>();
	let locating = $state(false);
	let locationError = $state('');
	let attempt = 0;
	let worker: Worker | undefined;
	let directory = $state.raw<BrowseIndex>();
	let failed = $state(false);
	const groups = $derived(directory?.get(group));
	const popular = $derived(suggestions(group).map(city => ({ id: city.id, label: cityLabel(city) })));
	const regional: Choice[] = $derived(JSON.parse(groups?.get(division) ?? '[]'));

	const labelsKey = 'wr-favourite-labels';
	const currentLabel = $derived(place === 'Sydney' ? 'Sydney, NSW' : place);
	const savedCurrent = $derived(favourites.find(city => city.label === currentLabel));
	let restoring = $state(false);
	let saving = $state(false);

	async function restore() {
		try {
			const ids: unknown = JSON.parse(localStorage.getItem(storageKey) ?? '[]');
			const cache = JSON.parse(localStorage.getItem(labelsKey) ?? '{}');
			const labels = new Map(cities.map(city => [city.id, cityLabel(city)]));
			const saved = Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : [];
			// Earlier releases stored IDs only. Resolve missing labels once.
			if (saved.some(id => !labels.has(id) && typeof cache?.[id] !== 'string')) {
				restoring = true;
				for (const city of await loadCities()) labels.set(city.id, cityLabel(city));
			}
			favourites = saved.flatMap(id => {
				const label = labels.get(id) ?? cache?.[id];
				return typeof label === 'string' ? [{ id, label }] : [];
			});
			if (restoring) cacheLabels();
			storageError = false;
		} catch {
			storageError = true;
		} finally {
			restoring = false;
		}
	}

	onMount(() => {
		void restore();
		function sync(event: StorageEvent) {
			if (event.key === storageKey || event.key === null) void restore();
		}
		window.addEventListener('storage', sync);
		return () => {
			window.removeEventListener('storage', sync);
			worker?.terminate();
		};
	});

	function cacheLabels() {
		localStorage.setItem(labelsKey, JSON.stringify(Object.fromEntries(favourites.map(city => [city.id, city.label]))));
	}

	function toggle(city: Choice) {
		if (restoring) return;
		favourites = favourites.some(item => item.id === city.id)
			? favourites.filter(item => item.id !== city.id)
			: [city, ...favourites];
		try {
			cacheLabels();
			localStorage.setItem(storageKey, JSON.stringify(favourites.map(item => item.id)));
			storageError = false;
		} catch {
			storageError = true;
		}
	}

	async function toggleCurrent() {
		if (savedCurrent) return toggle(savedCurrent);
		if (selected?.label === currentLabel) return toggle(selected);
		const label = currentLabel;
		saving = true;
		try {
			const city = cities.find(city => cityLabel(city) === label)
				?? (await loadCities()).find(city => cityLabel(city) === label);
			if (city) toggle({ id: city.id, label });
			else locationError = 'This location is unavailable. Choose a city from the list.';
		} catch {
			locationError = 'Couldn’t load this city. Try again.';
		} finally {
			saving = false;
		}
	}

	function togglePicker() {
		open = !open;
		if (!open) return;
		attempt++;
		locating = false;
		locationError = '';
		view = favourites.length ? 'Favourites' : 'Popular';
		division = '';
		const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
		const defaultGroup = zone === 'Asia/Shanghai' ? 'China' : zone === 'Asia/Tokyo' ? 'Japan'
			: ['Asia/Jakarta', 'Asia/Makassar', 'Asia/Jayapura'].includes(zone) ? 'Indonesia' : 'Australia';
		group = suggestionGroups.find(name => place.endsWith(', ' + name))
			?? (place === 'Sydney' || place === 'your location' ? defaultGroup
				: /, (NSW|QLD|ACT|VIC|NT|TAS|WA|SA)$/.test(place) ? 'Australia' : 'World');
	}

	function finish(index: BrowseIndex | null) {
		worker?.terminate();
		worker = undefined;
		failed = !index;
		if (index) directory = index;
	}

	async function loadDirectory() {
		if (directory || worker) return;
		failed = false;
		try {
			worker = new Worker(new URL('./city-worker.ts', import.meta.url), { type: 'module' });
			worker.onerror = () => finish(null);
			worker.onmessage = ({ data }: MessageEvent<BrowseIndex | null>) => finish(data);
			worker.postMessage((await import('./data/world.tsv?raw')).default);
		} catch {
			finish(null);
		}
	}

	async function choose(city: Choice) {
		if (busy) return;
		open = false;
		selected = city;
		await tick();
		trigger.form?.requestSubmit();
	}

	function locate() {
		if (busy || locating) return;
		open = false;
		if (!navigator.geolocation) {
			locationError = 'Location is unavailable on this device. Choose a city instead.';
			return;
		}
		const request = ++attempt;
		locating = true;
		locationError = '';
		const failed = (error?: GeolocationPositionError) => {
			if (request !== attempt) return;
			locating = false;
			locationError = error?.code === 1
				? 'Location access is off. Allow it in your browser or choose a city.'
				: 'Couldn’t find your location. Try again or choose a city.';
		};
		try {
			navigator.geolocation.getCurrentPosition(async ({ coords }) => {
				if (request !== attempt) return;
				try {
					const city = await nearbyCity(coords);
					if (request !== attempt) return;
					locating = false;
					if (city) await choose({ id: city.id, label: cityLabel(city) });
					else locationError = 'No reliable city match nearby. Choose a city instead.';
				} catch {
					failed();
				}
			}, failed, { enableHighAccuracy: false, maximumAge: 0, timeout: 10_000 });
		} catch {
			failed();
		}
	}

</script>

<div class="picker">
	<div class="heading">
		<div class="title">
			<label for="city-picker">Forecast city</label>
			<button type="button" class="current-star" disabled={busy || locating || saving || restoring || place === 'your location'}
				aria-label="Favourite current forecast" aria-pressed={!!savedCurrent} onclick={toggleCurrent}>
				{savedCurrent ? '★' : '☆'}
			</button>
		</div>
		<button class="locate" type="button" disabled={busy || locating} onclick={locate} aria-describedby="location-help">
			<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
				<circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" />
				<path d="M12 1v3m0 16v3M1 12h3m16 0h3" />
			</svg>
			<span aria-live="polite">{busy ? 'Updating forecast…' : locating ? 'Finding your city…' : 'Use my location'}</span>
		</button>
		<span id="location-help" hidden>Your device finds a nearby city. Only the city is saved for forecasts and notifications.</span>
	</div>
	<input type="hidden" name="cityId" value={selected?.id ?? ''} />
	<button type="button" id="city-picker" bind:this={trigger} aria-expanded={open} disabled={busy} onclick={togglePicker}>
		{busy && selected ? selected.label : place === 'your location' ? 'Choose a city' : place}
		<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m3 6 5 5 5-5"/></svg>
	</button>
	{#if open}
		<div class="panel">
			<div class="views" role="group" aria-label="City lists">
				{#each ['Popular', 'Favourites', 'All cities'] as option}
					<button type="button" aria-pressed={view === option} onclick={() => {
						view = option as typeof view;
						if (view === 'All cities') void loadDirectory();
					}}>{option}</button>
				{/each}
			</div>
			{#if view !== 'Favourites'}
				<label>Country
					<select bind:value={group} onchange={() => division = ''}>
						{#each suggestionGroups as name}
							<option value={name}>{name}</option>
						{/each}
					</select>
				</label>
			{/if}
			{#if view === 'All cities'}
				{#if groups}
					<label>{group === 'World' ? 'Other countries' : browseCountries[group]}
						<select bind:value={division}>
							<option value="" disabled>{group === 'World' ? 'Choose a country' : 'Choose a region'}</option>
							{#each [...groups.keys()].sort() as name}
								<option value={name}>{name}</option>
							{/each}
						</select>
					</label>
				{:else if failed}
					<p role="alert">Couldn’t load cities. <button type="button" onclick={loadDirectory}>Retry</button></p>
				{:else}
					<p role="status">Loading cities…</p>
				{/if}
			{:else if view === 'Favourites' && !favourites.length}
				<p>Tap the star beside a city to save it here.</p>
			{/if}
			{#key [view, group, division].join('|')}
				<RegionCities cities={view === 'Favourites' ? favourites : view === 'Popular' ? popular : regional}
					{favourites} {choose} {toggle} />
			{/key}
			{#if restoring}<p role="status">Restoring favourites…</p>{/if}
		{#if storageError}<p role="status">Favourites are only available until you reload this page.</p>{/if}
		</div>
	{/if}
	{#if locationError}<p role="alert">{locationError}</p>{/if}
</div>

<style>
	.picker { min-width: 0; }
	.heading, #city-picker { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
	.picker :global(label), p { font-size: 13px; color: var(--text-secondary); }
	p { margin: 0; padding: 8px; }
	button {
		display: inline-flex; gap: 6px; align-items: center; justify-content: center;
		min-height: 44px; padding: 0 4px; background: transparent; border: 0;
		color: var(--text-secondary); border-radius: 8px;
		font: inherit; font-weight: 600; font-size: 14px; cursor: pointer;
	}
	.title { display: flex; align-items: center; }
	.current-star { width: 44px; font-size: 22px; }
	.current-star[aria-pressed="true"] { color: var(--series-uv); }
	.locate { color: color-mix(in srgb, var(--accent), var(--text-primary) 26%); }
	button:disabled { cursor: wait; }
	button:enabled:hover { text-decoration: underline; text-underline-offset: 3px; }
	#city-picker[aria-expanded="true"] svg { transform: rotate(180deg); }
	.panel { display: grid; gap: 8px; padding: 8px 0; }
	.panel :global(label) { display: grid; gap: 4px; min-width: 0; }
	#city-picker, .panel :global(select) {
		min-width: 0; width: 100%; min-height: 44px; box-sizing: border-box; font: inherit; font-size: 16px;
		padding: 12px; border-radius: 10px; border: 1px solid var(--grid); text-align: left;
		background: var(--surface-1); color: var(--text-primary);
	}
	.panel :global(select:focus), button:focus-visible { outline: 2px solid var(--series-uv); outline-offset: 1px; }
	.views { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; }
	.views button[aria-pressed="true"] {
		background: var(--surface-2); color: var(--text-primary); box-shadow: inset 0 -2px var(--series-uv);
	}
</style>
