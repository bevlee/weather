import { browseCountries, citiesByDivision, cityLabel, parseDirectory, type BrowseCountry, type City, type SuggestionGroup } from './cities';

export type BrowseIndex = Map<SuggestionGroup, Map<string, string>>;

self.onmessage = ({ data }: MessageEvent<string>) => {
	try {
		const cities = parseDirectory(data);
		const groups: BrowseIndex = new Map();
		const collator = new Intl.Collator('en');
		function add(group: SuggestionGroup, regions: Map<string, City[]>) {
			const divisions = new Map<string, string>();
			for (const [name, places] of regions) {
				places.sort((a, b) => collator.compare(a.name, b.name));
				// Decode only the selected region on the UI thread.
				divisions.set(name, JSON.stringify(places.map(city => ({ id: city.id, label: cityLabel(city) }))));
			}
			groups.set(group, divisions);
		}
		for (const country of Object.keys(browseCountries) as BrowseCountry[]) {
			add(country, citiesByDivision(cities, country));
		}
		const world = new Map<string, City[]>();
		for (const city of cities) {
			if (Object.hasOwn(browseCountries, city.country)) continue;
			const entries = world.get(city.country);
			if (entries) entries.push(city);
			else world.set(city.country, [city]);
		}
		add('World', world);
		self.postMessage(groups);
	} catch {
		self.postMessage(null);
	}
};
