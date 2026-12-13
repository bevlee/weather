import { describe, expect, it } from 'vitest';
import { citiesByDivision, cities, cityLabel, findCity, suggestions, loadCities, suggestionGroups } from './cities';
import { nearbyCity } from './nearby';

const directory = await loadCities();


describe('City picker', () => {
	it.each([
		['Australia', 8, 'New South Wales', 'Sydney'],
		['China', 31, 'Guangdong', 'Shenzhen'],
		['Japan', 47, 'Hokkaido', 'Hakodate'],
		['Indonesia', 38, 'Bali', 'Ubud']
	] as const)('groups every %s location by division', async (country, count, division, name) => {
		const groups = citiesByDivision(directory, country);
		expect(groups.size).toBe(count);
		expect([...groups.keys()].every(Boolean)).toBe(true);
		expect([...groups.values()].flat()).toHaveLength(directory.filter(city => city.country === country).length);
		for (const group of groups.values()) {
			expect(new Set(group.map(city => city.name)).size).toBe(group.length);
		}
		const choice = groups.get(division)?.find(city => city.name === name);
		expect(choice).toBeDefined();
		expect(await findCity(choice?.id)).toBe(choice);
	});

	it.each(suggestionGroups)('provides eight built-in %s picks without the full directory', group => {
		const picks = suggestions(group);
		expect(new Set(picks.map(city => city.id)).size).toBe(8);
		expect(picks.every(city => cities.includes(city))).toBe(true);
		if (group !== 'World') expect(picks.every(city => city.country === group)).toBe(true);
	});

	it('gives each result a unique server-resolvable ID and a label that fits stored preferences', async () => {
		expect(new Set(directory.map(city => city.id)).size).toBe(directory.length);
		expect(new Set(directory.map(cityLabel)).size).toBe(directory.length);
		expect(directory.every(city => cityLabel(city).length <= 80)).toBe(true);
		expect(directory.filter(city => city.country === 'China').length).toBeGreaterThan(1000);
		expect(await findCity('sydney')).toBe(cities[0]);
		for (const name of ['Beijing', 'Shanghai', 'São Paulo', 'Bathurst']) {
			const choice = directory.find(city => city.name === name)!;
			expect(await findCity(choice.id)).toBe(choice);
		}
		for (const invalid of [null, 'invalid', '0', '100000000000', '31.234,121.456', { id: 'sydney' }]) {
			expect(await findCity(invalid)).toBeUndefined();
		}
	});
});

describe('one-off device location', () => {
	it.each([
		[-33.8688, 151.2093, 'Sydney, NSW'],
		[-35.2809, 149.13, 'Canberra, ACT'],
		[39.9042, 116.4074, 'Beijing, China'],
		[31.2304, 121.4737, 'Shanghai, China'],
		[22.5431, 114.0579, 'Shenzhen, China'],
		[23.1291, 113.2644, 'Guangzhou, China'],
		[30.5728, 104.0668, 'Chengdu, China'],
		[-23.55, -46.63, 'São Paulo, Brazil']
	])('matches %s, %s with %s', async (latitude, longitude, expected) => {
		const city = await nearbyCity({ latitude, longitude, accuracy: 500 });
		expect(city && cityLabel(city)).toBe(expected);
	});

	it('avoids switching forecasts on remote, coarse or invalid positions', async () => {
		expect(await nearbyCity({ latitude: 0, longitude: 0, accuracy: 20 })).toBeUndefined();
		expect(await nearbyCity({ latitude: 31.23, longitude: 121.47, accuracy: 90_000 })).toBeUndefined();
		expect(await nearbyCity({ latitude: 31.23, longitude: 481.47, accuracy: 100 })).toBeUndefined();
		expect(await nearbyCity({ latitude: NaN, longitude: 121.47, accuracy: 100 })).toBeUndefined();
	});
});
