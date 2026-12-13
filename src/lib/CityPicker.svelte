<script lang="ts">
	import { onMount, tick } from 'svelte';
	import {
		cities, cityDetail, cityForPlace, indexCities, loadCities, searchCities,
		suggestionGroup, suggestionGroups, type City, type SuggestionGroup
	} from './cities';
	import { nearbyCity } from './nearby';

	const favouritesKey = 'wr-favourite-cities';
	let { place, busy = false }: { place: string; busy?: boolean } = $props();
	let input: HTMLInputElement;
	let menu = $state<HTMLDivElement>();
	let query = $state<string>();
	let selected = $state('');
	let open = $state(false);
	let active = $state(-1);
	let locating = $state(false);
	let locationError = $state('');
	let attempt = 0;
	let available = $state.raw(cities);
	let directory = $state<'initial' | 'loading' | 'ready' | 'failed'>('initial');
	let group = $state<SuggestionGroup>('Australia');
	let favourites = $state.raw(new Set<string>());
	let storageError = $state(false);
	const search = $derived(available === cities ? searchCities : indexCities(available));
	const matches = $derived(open ? search(query ?? '', group, favourites) : []);
	const current = $derived(place === 'your location' ? '' : place);
	const forecastCity = $derived(current ? cityForPlace(available, current) : undefined);
	const isFavourite = $derived(!!forecastCity && favourites.has(forecastCity.id));

	function readFavourites() {
		try {
			const ids: unknown = JSON.parse(localStorage.getItem(favouritesKey) ?? '[]');
			return new Set<string>(Array.isArray(ids) ? ids.filter(id => typeof id === 'string') : []);
		} catch {
			return new Set<string>();
		}
	}

	onMount(() => {
		favourites = readFavourites();
		function sync(event: StorageEvent) {
			if (event.key !== favouritesKey && event.key !== null) return;
			favourites = readFavourites();
			active = -1;
		}
		window.addEventListener('storage', sync);
		return () => window.removeEventListener('storage', sync);
	});

	$effect(() => {
		if (directory !== 'initial') return;
		if ((current && !forecastCity) || [...favourites].some(id => !cities.some(city => city.id === id))) {
			void loadDirectory();
		}
	});

	function toggleFavourite() {
		if (!forecastCity || busy || locating) return;
		const next = new Set([forecastCity.id, ...favourites]);
		if (isFavourite) next.delete(forecastCity.id);
		favourites = next;
		try {
			localStorage.setItem(favouritesKey, JSON.stringify([...next]));
			storageError = false;
		} catch {
			storageError = true;
		}
	}

	async function loadDirectory() {
		if (directory === 'loading' || directory === 'ready') return;
		directory = 'loading';
		try {
			const next = await loadCities();
			const previous = matches[active];
			available = next;
			directory = 'ready';
			active = previous ? matches.indexOf(previous) : -1;
		} catch {
			directory = 'failed';
		}
	}

	function close() {
		open = false;
		query = undefined;
		active = -1;
	}

	function focusSearch() {
		// A manual search always takes precedence over an outstanding location request.
		attempt++;
		locating = false;
		locationError = '';
		if (!open) {
			const defaultCity = !current || current === 'Sydney';
			const chinaTime = Intl.DateTimeFormat().resolvedOptions().timeZone === 'Asia/Shanghai';
			if (forecastCity && (!defaultCity || isFavourite)) group = suggestionGroup(forecastCity);
			else if (place.endsWith(', China') || (defaultCity && chinaTime)) group = 'China';
			else if (defaultCity || /, (NSW|QLD|ACT|VIC|NT|TAS|WA|SA)$/.test(place)) group = 'Australia';
			else group = 'World';
		}
		open = true;
		void loadDirectory();
		requestAnimationFrame(() => {
			if (document.activeElement === input && query === undefined) input.select();
		});
	}

	function showGroup(next: SuggestionGroup) {
		group = next;
		edit('');
		input.focus();
	}

	function edit(value: string) {
		query = value;
		selected = '';
		open = true;
		active = -1;
		if (menu) menu.scrollTop = 0;
	}

	function leaveSearch(event: FocusEvent & { currentTarget: HTMLDivElement }) {
		if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) close();
	}

	async function choose(city: City) {
		if (busy) return;
		selected = city.id;
		close();
		input.blur();
		await tick();
		input.form?.requestSubmit();
	}

	function locate() {
		if (busy || locating) return;
		close();
		if (!navigator.geolocation) {
			locationError = 'Location is unavailable on this device. Search for a city instead.';
			return;
		}
		const request = ++attempt;
		locating = true;
		locationError = '';
		const failed = (error?: GeolocationPositionError) => {
			if (request !== attempt) return;
			locating = false;
			locationError = error?.code === 1
				? 'Location access is off. Allow it in your browser or search for a city.'
				: 'Couldn’t find your location. Try again or search for a city.';
		};
		try {
			navigator.geolocation.getCurrentPosition(async ({ coords }) => {
				if (request !== attempt) return;
				try {
					const city = await nearbyCity(coords);
					if (request !== attempt) return;
					locating = false;
					if (city) await choose(city);
					else locationError = 'No reliable city match nearby. Search for a city instead.';
				} catch {
					failed();
				}
			}, failed, { enableHighAccuracy: false, maximumAge: 0, timeout: 10_000 });
		} catch {
			failed();
		}
	}

	async function keyboard(event: KeyboardEvent) {
		if (event.isComposing) return;
		if (event.key === 'Escape') {
			close();
			input.blur();
		} else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
			event.preventDefault();
			open = true;
			if (!matches.length) return;
			active = event.key === 'ArrowDown' ? Math.min(active + 1, matches.length - 1) : Math.max(active - 1, 0);
			await tick();
			document.getElementById(`city-${matches[active]?.id}`)?.scrollIntoView({ block: 'nearest' });
		} else if (event.key === 'Enter') {
			event.preventDefault();
			const city = matches[active] ?? (query?.trim() ? matches[0] : undefined);
			if (city) await choose(city);
		}
	}
</script>

{#snippet heart(filled: boolean, size: number)}
	<svg class="heart" class:filled width={size} height={size} viewBox="0 0 24 24"
		fill={filled ? 'currentColor' : 'none'} stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true">
		<path d="M20.8 4.7a5.5 5.5 0 0 0-7.8 0l-1 1-1-1a5.5 5.5 0 0 0-7.8 7.8l8.8 8.7 8.8-8.7a5.5 5.5 0 0 0 0-7.8Z" />
	</svg>
{/snippet}

<div class="picker">
	<div class="heading">
		<div class="city-title">
			<label for="city-search">Forecast city</label>
			<button class="favourite" type="button" disabled={busy || locating || !forecastCity}
				aria-label={`Favourite ${current || 'forecast city'}`} aria-pressed={isFavourite}
				title={isFavourite ? `Remove ${current} from favourites` : `Add ${current || 'city'} to favourites`}
				onclick={toggleFavourite}>
				{@render heart(isFavourite, 19)}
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
	<div class="search" onfocusout={leaveSearch}>
		<span id="city-help" hidden>Search worldwide by city or country. Favourites appear first in each group.</span>
		<span id="favourite-description" hidden>Favourite</span>
		<input
			bind:this={input} id="city-search" role="combobox" aria-autocomplete="list" aria-expanded={open}
			aria-describedby="city-help"
			aria-controls={open ? 'city-results' : undefined}
			aria-activedescendant={open && matches[active] ? `city-${matches[active].id}` : undefined}
			autocomplete="off" autocorrect="off" spellcheck="false" enterkeyhint="search"
			placeholder="Search by city or country" value={query ?? current} disabled={busy}
			onfocus={focusSearch} onkeydown={keyboard}
			oninput={(event) => edit(event.currentTarget.value)}
		/>
		<input type="hidden" name="cityId" value={selected} />
		{#if open}
			{#if query}
				<button class="clear" type="button" aria-label="Clear search" onmousedown={(e) => e.preventDefault()}
					onclick={() => showGroup(group)} onkeydown={(e) => { if (e.key === 'Escape') close(); }}>
					<svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m4 4 8 8M4 12l8-8" /></svg>
				</button>
			{/if}
			<div class="menu" bind:this={menu}>
				{#if !query}
					<div class="groups" role="group" aria-label="Popular cities">
						{#each suggestionGroups as option}
							<button type="button" aria-pressed={group === option} onmousedown={(e) => e.preventDefault()}
								onclick={() => showGroup(option)} onkeydown={(e) => { if (e.key === 'Escape') close(); }}>
								{option}{#if option === 'China'}<span lang="zh">中国</span>{/if}
							</button>
						{/each}
					</div>
				{/if}
				<ul id="city-results" role="listbox" aria-label="Cities worldwide">
					{#each matches as city, index (city.id)}
						{@const saved = favourites.has(city.id)}
						<li id={`city-${city.id}`} role="option" aria-selected={active === index} class:active={active === index}
							aria-describedby={saved ? 'favourite-description' : undefined}
							onmousedown={(event) => event.preventDefault()}
							onkeydown={(event) => { if (event.key === 'Enter' || event.key === ' ') choose(city); }}
							onclick={() => choose(city)}>
							<span class="city-name">
								{#if saved}{@render heart(true, 14)}{/if}
								<span>{city.name}{#if city.aliases[0] && /^\p{Script=Han}/u.test(city.aliases[0])} <span class="native" lang="zh">{city.aliases[0]}</span>{/if}</span>
							</span>
							<span class="detail">{cityDetail(city)}</span>
						</li>
					{/each}
				</ul>
				{#if directory === 'failed'}
					<p role="status">Only popular cities are available. Reconnect and reload to retry.</p>
				{:else if directory === 'loading' && query}
					<p role="status">Loading more cities…</p>
				{:else if !matches.length}
					<p role="status">No match. Try a nearby city or search by country.</p>
				{/if}
			</div>
		{/if}
	</div>
	{#if storageError}<p class="error" role="status">Favourites are only available for this visit.</p>{/if}
	{#if locationError}<p class="error" role="alert">{locationError}</p>{/if}
</div>

<style>
	.picker { min-width: 0; }
	.heading { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
	.city-title, .city-name { display: flex; align-items: center; }
	.city-title { flex-shrink: 0; }
	.city-name { gap: 8px; }
	.favourite { width: 44px; }
	.heart { flex-shrink: 0; }
	.heart.filled { color: #c72d5e; }
	@media (prefers-color-scheme: dark) { .heart.filled { color: #ff82a0; } }
	label, p { font-size: 13px; color: var(--text-secondary); }
	p { margin: 0; padding: 8px 12px; }
	.error { padding: 8px 0 0; color: var(--text-primary); }
	button {
		display: inline-flex; gap: 6px; align-items: center; justify-content: center;
		min-height: 44px; padding: 0 4px; background: transparent; border: 0;
		color: var(--text-secondary); border-radius: 8px;
		font: inherit; font-weight: 600; font-size: 14px; cursor: pointer;
	}
	.locate { color: color-mix(in srgb, var(--accent), var(--text-primary) 26%); }
	.clear { position: absolute; inset: 0 0 0 auto; width: 44px; }
	button:disabled { cursor: wait; color: var(--text-secondary); }
	button:enabled:hover { text-decoration: underline; text-underline-offset: 3px; }
	.search { position: relative; }
	input {
		min-width: 0; width: 100%; min-height: 44px; box-sizing: border-box; font: inherit; font-size: 16px;
		padding: 12px; border-radius: 10px; border: 1px solid var(--grid);
		background: var(--surface-1); color: var(--text-primary);
	}
	input:focus, button:focus-visible { outline: 2px solid var(--series-uv); outline-offset: 1px; }
	.search:has(.clear) input { padding-right: 44px; }
	.groups {
		display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 4px;
		padding-bottom: 5px; border-bottom: 1px solid var(--grid);
	}
	.groups button[aria-pressed="true"] {
		background: var(--surface-2); color: var(--text-primary); box-shadow: inset 0 -2px var(--series-uv);
	}
	.groups button { flex-wrap: wrap; column-gap: 4px; row-gap: 0; }
	.menu {
		position: absolute; top: calc(100% + 6px); left: 0; right: 0; z-index: 5;
		padding: 5px; border: 1px solid var(--grid); border-radius: 12px;
		background: var(--surface-1); box-shadow: 0 8px 24px #0003;
		max-height: min(310px, 40dvh); overflow-y: auto; overscroll-behavior: contain;
	}
	ul { margin: 0; padding: 0; list-style: none; }
	li {
		display: flex; align-items: center; justify-content: space-between; gap: 12px;
		min-height: 44px; box-sizing: border-box; padding: 10px 12px; border-radius: 8px;
		cursor: pointer; overflow-wrap: anywhere;
	}
	@media (hover: hover) { li:hover { background: var(--surface-2); } }
	li.active { background: var(--surface-2); box-shadow: inset 0 0 0 2px var(--series-uv); }
	.native, .detail { color: var(--text-secondary); font-size: 14px; }
	.native { margin-left: 6px; }
	.detail { text-align: right; }
</style>
