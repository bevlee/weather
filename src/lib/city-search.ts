import { cityLabel, type City } from './cities';

function normalize(value: string) {
	return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[,\s]+/g, ' ').trim();
}

export function createCitySearch(directory: City[]) {
	const countries = [...new Set(directory.map(city => city.country))].sort((a, b) => a.localeCompare(b, 'en'));
	const entries = directory.map(city => {
		const label = cityLabel(city);
		return {
			choice: { id: city.id, label },
			names: [city.name, ...city.aliases].map(normalize),
			label: normalize(label)
		};
	});

	return (query: string) => {
		const term = normalize(query);
		const exact = [];
		const prefixes = [];
		const partial = [];
		if (term) {
			for (const { names, label, choice } of entries) {
				if (names.includes(term) || label === term) exact.push(choice);
				else if (prefixes.length < 30 && (label.startsWith(term) || names.some(name => name.startsWith(term)))) prefixes.push(choice);
				else if (partial.length < 30 && names.some(name => name.includes(term))) partial.push(choice);
			}
		}
		const matches = countries.filter(name => term && normalize(name).includes(term));
		const rank = (name: string) => normalize(name) === term ? 0 : normalize(name).startsWith(term) ? 1 : 2;
		matches.sort((a, b) => rank(a) - rank(b));
		return { query, countries: matches.slice(0, 5), cities: [...exact, ...prefixes, ...partial].slice(0, 30) };
	};
}

export type SearchResults = ReturnType<ReturnType<typeof createCitySearch>>;
