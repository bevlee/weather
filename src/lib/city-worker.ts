import { citiesByCountry, cityLabel, parseDirectory } from './cities';

import { createCitySearch } from './city-search';

export type BrowseIndex = Map<string, Map<string, string>>;

let search: ReturnType<typeof createCitySearch>;

self.onmessage = ({ data }: MessageEvent<{ text: string } | { query: string }>) => {
	try {
		if ('query' in data) {
			self.postMessage(search(data.query));
			return;
		}
		const directory = parseDirectory(data.text);
		search = createCitySearch(directory);
		const countries = citiesByCountry(directory);
		const index: BrowseIndex = new Map();
		const collator = new Intl.Collator('en');
		for (const [country, regions] of countries) {
			const divisions = new Map<string, string>();
			for (const [name, places] of regions) {
				places.sort((a, b) => collator.compare(a.name, b.name));
				// Decode only the selected region on the UI thread.
				divisions.set(name, JSON.stringify(places.map(city => ({ id: city.id, label: cityLabel(city) }))));
			}
			index.set(country, divisions);
		}
		self.postMessage(index);
	} catch {
		self.postMessage(null);
	}
};
