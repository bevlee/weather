import featured from './data/featured.tsv?raw';

export interface City {
	id: string;
	name: string;
	region: string;
	country: string;
	aliases: string[];
	lat: number;
	lon: number;
}

// Preserve existing IDs, coordinates and suggestion order.
const australianCities: City[] = [
	{ id: 'sydney', name: 'Sydney', state: 'NSW', lat: -33.8688, lon: 151.2093 },
	{ id: 'melbourne', name: 'Melbourne', state: 'VIC', lat: -37.8136, lon: 144.9631 },
	{ id: 'brisbane', name: 'Brisbane', state: 'QLD', lat: -27.4698, lon: 153.0251 },
	{ id: 'perth', name: 'Perth', state: 'WA', lat: -31.9505, lon: 115.8605 },
	{ id: 'adelaide', name: 'Adelaide', state: 'SA', lat: -34.9285, lon: 138.6007 },
	{ id: 'canberra', name: 'Canberra', state: 'ACT', lat: -35.2809, lon: 149.13 },
	{ id: 'hobart', name: 'Hobart', state: 'TAS', lat: -42.8821, lon: 147.3272 },
	{ id: 'darwin', name: 'Darwin', state: 'NT', lat: -12.4634, lon: 130.8456 },
	{ id: 'gold-coast', name: 'Gold Coast', state: 'QLD', lat: -28.0167, lon: 153.4 },
	{ id: 'newcastle', name: 'Newcastle', state: 'NSW', lat: -32.9283, lon: 151.7817 },
	{ id: 'wollongong', name: 'Wollongong', state: 'NSW', lat: -34.4278, lon: 150.8931 },
	{ id: 'geelong', name: 'Geelong', state: 'VIC', lat: -38.1499, lon: 144.3617 },
	{ id: 'sunshine-coast', name: 'Sunshine Coast', state: 'QLD', lat: -26.65, lon: 153.0667 },
	{ id: 'townsville', name: 'Townsville', state: 'QLD', lat: -19.259, lon: 146.8169 },
	{ id: 'cairns', name: 'Cairns', state: 'QLD', lat: -16.9186, lon: 145.7781 },
	{ id: 'toowoomba', name: 'Toowoomba', state: 'QLD', lat: -27.5598, lon: 151.9507 },
	{ id: 'ballarat', name: 'Ballarat', state: 'VIC', lat: -37.5622, lon: 143.8503 },
	{ id: 'bendigo', name: 'Bendigo', state: 'VIC', lat: -36.757, lon: 144.2794 },
	{ id: 'albury', name: 'Albury', state: 'NSW', lat: -36.0737, lon: 146.9135 },
	{ id: 'launceston', name: 'Launceston', state: 'TAS', lat: -41.4332, lon: 147.1441 },
	{ id: 'wagga-wagga', name: 'Wagga Wagga', state: 'NSW', lat: -35.1082, lon: 147.3598 },
	{ id: 'orange', name: 'Orange', state: 'NSW', lat: -33.2833, lon: 149.1 },
	{ id: 'dubbo', name: 'Dubbo', state: 'NSW', lat: -32.2569, lon: 148.6011 },
	{ id: 'coffs-harbour', name: 'Coffs Harbour', state: 'NSW', lat: -30.2963, lon: 153.1135 },
	{ id: 'port-macquarie', name: 'Port Macquarie', state: 'NSW', lat: -31.43, lon: 152.91 },
	{ id: 'alice-springs', name: 'Alice Springs', state: 'NT', lat: -23.698, lon: 133.8807 },
	{ id: 'bunbury', name: 'Bunbury', state: 'WA', lat: -33.3271, lon: 115.6414 },
	{ id: 'geraldton', name: 'Geraldton', state: 'WA', lat: -28.7774, lon: 114.6148 },
	{ id: 'albany', name: 'Albany', state: 'WA', lat: -35.0269, lon: 117.8837 },
	{ id: 'rockhampton', name: 'Rockhampton', state: 'QLD', lat: -23.3781, lon: 150.5136 },
	{ id: 'mackay', name: 'Mackay', state: 'QLD', lat: -21.1411, lon: 149.1861 },
	{ id: 'bundaberg', name: 'Bundaberg', state: 'QLD', lat: -24.8662, lon: 152.3489 },
	{ id: 'mildura', name: 'Mildura', state: 'VIC', lat: -34.1855, lon: 142.1625 },
	{ id: 'shepparton', name: 'Shepparton', state: 'VIC', lat: -36.3833, lon: 145.4 },
	{ id: 'mount-gambier', name: 'Mount Gambier', state: 'SA', lat: -37.8284, lon: 140.7804 }
].map(({ state, ...city }) => ({ ...city, region: state, country: 'Australia', aliases: [] }));

export function cityDetail(city: City): string {
	const showCountry = city.country !== 'Australia' && city.country !== city.name;
	return [city.region, showCountry ? city.country : ''].filter(Boolean).join(', ');
}

export const cityLabel = (city: City) => [city.name, cityDetail(city)].filter(Boolean).join(', ');

function parseCities(text: string): City[] {
	return text.trimEnd().split('\n').map((line) => {
		const [id, name, region, country, aliases, latitude, longitude] = line.split('\t');
		const lat = Number(latitude);
		const lon = Number(longitude);
		if (!/^\d+$/.test(id) || !name || !country || !(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) {
			throw new Error('Invalid city in the bundled directory');
		}
		return { id, name, region, country, aliases: aliases ? aliases.split('|') : [], lat, lon };
	});
}

export const cities = [...australianCities, ...parseCities(featured)];
export const suggestionGroups = ['Australia', 'China', 'World'] as const;
export type SuggestionGroup = typeof suggestionGroups[number];

export function suggestionGroup(city: City): SuggestionGroup {
	return city.country === 'Australia' || city.country === 'China' ? city.country : 'World';
}

export function cityForPlace(directory: City[], place: string) {
	// The initial forecast predates the picker and uses just "Sydney".
	const label = place === 'Sydney' ? 'Sydney, NSW' : place;
	return directory.find(city => cityLabel(city) === label);
}

let fullDirectory: Promise<City[]> | undefined;
export function loadCities(): Promise<City[]> {
	fullDirectory ??= import('./data/world.tsv?raw').then(({ default: text }) => {
		const originals = new Set(australianCities.map(cityLabel));
		const additions = parseCities(text).filter(city => city.country !== 'Australia' || !originals.has(cityLabel(city)));
		return [...cities, ...additions];
	}).catch((error: unknown) => {
		fullDirectory = undefined;
		throw error;
	});
	return fullDirectory;
}

/** Resolve form submissions against the same trusted directory as the picker. */
export async function findCity(id: unknown): Promise<City | undefined> {
	if (typeof id !== 'string' || !id) return;
	const featuredCity = cities.find(city => city.id === id);
	if (featuredCity || !/^\d{1,10}$/.test(id)) return featuredCity;
	return (await loadCities()).find(city => city.id === id);
}

function normalise(value: string) {
	return value.normalize('NFKD').toLowerCase().replace(/[\p{M}\p{P}\s]/gu, '');
}

/** Precompute search text once. Typing never sends a query to a server. */
export function indexCities(directory: City[]) {
	const entries = directory.map(city => ({
		city,
		name: normalise(city.name),
		aliases: city.aliases.map(normalise),
		label: normalise(cityLabel(city)),
		country: normalise(city.country)
	}));
	const byId = new Map(entries.map(entry => [entry.city.id, entry]));
	return (query: string, group: SuggestionGroup = 'Australia', favourites?: ReadonlySet<string>): City[] => {
		const pinned = favourites ? Array.from(favourites, id => byId.get(id)).filter(entry => entry !== undefined) : [];
		const term = normalise(query);
		if (!term) {
			const saved = pinned.map(entry => entry.city).filter(city => suggestionGroup(city) === group);
			const popular = cities.filter(city => suggestionGroup(city) === group).slice(0, 8);
			return [...saved, ...popular.filter(city => !favourites?.has(city.id))];
		}
		const countryTerm = term === '中国' || term === '中國' ? 'china' : term;
		const exact: City[] = [];
		const prefix: City[] = [];
		const other: City[] = [];
		// Prefer favourites within a match tier, keeping exact names ahead of partial matches.
		const ordered = pinned.length ? pinned.concat(entries.filter(entry => !favourites?.has(entry.city.id))) : entries;
		for (const { city, name, aliases, label, country } of ordered) {
			if (name === term || aliases.includes(term) || label === term || country === countryTerm) exact.push(city);
			else if (prefix.length < 8 && (label.startsWith(term) || aliases.some(alias => /^\p{Script=Han}/u.test(alias) && alias.startsWith(term)))) prefix.push(city);
			else if (other.length < 8 && (label.includes(term) || aliases.some(alias => alias.includes(term)) || country.startsWith(term))) other.push(city);
			if (exact.length === 8) break;
		}
		return exact.length || prefix.length ? [...exact, ...prefix].slice(0, 8) : other;
	};
}

export const searchCities = indexCities(cities);
