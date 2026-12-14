<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { browseCountries, cities, cityLabel, loadCities, suggestions, suggestionGroups, type SuggestionGroup } from './cities';
	import RegionCities, { type Choice } from './RegionCities.svelte';
	import type { BrowseIndex } from './city-worker';
	import { nearbyCity } from './nearby';

	import Button from './ui/Button.svelte';
	import Card from './ui/Card.svelte';

	let { place, busy = false }: { place: string; busy?: boolean } = $props();
	const storageKey = 'wr-favourite-cities';
	let favourites = $state.raw<Choice[]>([]);
	let storageError = $state(false);
	let trigger = $state<HTMLButtonElement | null>(null);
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
	let hintTimer: ReturnType<typeof setTimeout>;
	let showHint = $state(false);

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
			clearTimeout(hintTimer);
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

	async function toggleCurrent(event: MouseEvent) {
		if (typeof PointerEvent !== 'undefined' && event instanceof PointerEvent && event.pointerType === 'touch') {
			clearTimeout(hintTimer);
			showHint = true;
			hintTimer = setTimeout(() => showHint = false, 2500);
		}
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

	function dismiss(event: MouseEvent | KeyboardEvent) {
		if (!open) return;
		if (event instanceof KeyboardEvent) {
			if (event.key !== 'Escape') return;
			trigger?.focus();
		} else if (event.target instanceof Node && trigger?.form?.contains(event.target)) return;
		open = false;
	}

	function togglePicker() {
		showHint = false;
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
		trigger?.form?.requestSubmit();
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

<svelte:window onkeydown={dismiss} onclick={dismiss}/>

<div class="picker">
	<div class="heading">
		<Button variant="outline" id="city-picker" bind:ref={trigger} aria-expanded={open} disabled={busy} onclick={togglePicker}>
			<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
				<path d="M12 22s8-8 8-13a8 8 0 1 0-16 0c0 5 8 13 8 13ZM15 9a3 3 0 1 1-6 0 3 3 0 1 1 6 0"/>
			</svg>
			<strong>{busy && selected ? selected.label : place === 'your location' ? 'Choose a city' : place}</strong>
			<svg class="arrow" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m3 6 5 5 5-5"/></svg>
		</Button>
		<Button variant="ghost" class="current-star" disabled={busy || locating || saving || restoring || place === 'your location'}
			aria-label={savedCurrent ? 'Remove current city from favourites' : 'Click to favourite current city'} aria-pressed={!!savedCurrent}
			aria-describedby="favourite-help" onclick={toggleCurrent}>
			<svg width="21" height="21" viewBox="0 0 24 24" stroke-width="1.7" stroke-linejoin="round" aria-hidden="true">
				<path d="M12 2.3l3.04 6.15 6.8.99-4.92 4.8 1.16 6.77L12 17.81l-6.08 3.2 1.16-6.77-4.92-4.8 6.8-.99Z"/>
			</svg>
			<span class="star-label">{savedCurrent ? 'Favourited' : 'Favourite'}</span>
		</Button>
		<span id="favourite-help" class:visible={showHint} role="tooltip">
			{savedCurrent ? 'Remove ' + place + ' from Favourites on this device.' : 'Save ' + place + ' at the top of your city list on this device.'}
		</span>
		<Button variant="outline" class="locate" disabled={busy || locating} onclick={locate} aria-describedby="location-help">
			<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true">
				<circle cx="12" cy="12" r="8" /><circle cx="12" cy="12" r="3" />
				<path d="M12 1v3m0 16v3M1 12h3m16 0h3" />
			</svg>
			Use my location
		</Button>
		<span id="location-help" hidden>Your device finds a nearby city. Only the city is saved for forecasts and notifications.</span>
	</div>
	<input type="hidden" name="cityId" value={selected?.id ?? ''} />
	{#if locating}<p role="status">Finding your city…</p>{/if}
	{#if open}
		<Card class="panel">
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
		</Card>
	{/if}
	{#if storageError}<p role="status">Favourites are only available until you reload this page.</p>{/if}
	{#if locationError}<p role="alert">{locationError}</p>{/if}
</div>

<style>
	.picker { min-width: 0; }

	.heading { position: relative; display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: 8px; }
	.heading :global(#city-picker) { justify-content: flex-start; text-align: left; font-size: 16px; }
	strong { overflow-wrap: anywhere; }
	.arrow { margin-left: auto; }
	:global(#city-picker[aria-expanded="true"]) .arrow { transform: rotate(180deg); }
	.heading :global(.current-star) { color: var(--text-primary); }
	.heading :global(.current-star svg) { stroke: var(--gold); fill: none; }
	.heading :global(.current-star[aria-pressed="true"] svg) { fill: #ffc651; }
	#favourite-help {
		position: absolute; right: min(160px, 25%); top: 100%; pointer-events: none; z-index: 2;
		width: min(220px, 65%); font-size: 13px; background: var(--text-primary);
		color: var(--surface-1); padding: 12px; border-radius: 10px; visibility: hidden;
	}
	:global(.current-star:focus-visible) + #favourite-help, #favourite-help.visible { visibility: visible; }
	@media (hover: hover) { :global(.current-star:hover) + #favourite-help { visibility: visible; } }
	@media (max-width: 600px) {
		.heading { grid-template-columns: 1fr 1fr; }
		.heading :global(#city-picker) { grid-column: 1 / -1; }
		.heading :global(.current-star), .heading :global(.locate) { font-size: 13px; padding-inline: 4px; gap: 5px; }
		#favourite-help { left: 0; }
	}
	.picker :global(label), p { font-size: 13px; color: var(--text-secondary); }
	p { margin: 0; padding: 8px; }
	.picker :global(.panel) { display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; margin-top: 10px; }
	.picker :global(label) { display: grid; gap: 5px; min-width: 0; }
	.picker :global(select) {
		min-width: 0; width: 100%; min-height: 44px; box-sizing: border-box; font: inherit; font-size: 16px;
		padding: 8px; border-radius: 9px; border: 1px solid var(--grid);
		background: var(--surface-1); color: var(--text-primary);
	}
	.views { display: grid; grid-template-columns: repeat(3, 1fr); background: var(--surface-1); border-radius: 10px; padding: 4px; }
	.views button {
		min-height: 44px; font: inherit; font-size: 13px; font-weight: 600; padding: 2px;
		cursor: pointer; border: none; border-radius: 7px; background: transparent; color: var(--text-secondary);
	}
	.views button[aria-pressed="true"] {
		background: var(--surface-2); color: var(--text-primary); box-shadow: 0 1px 4px #102c2420;
	}
</style>
