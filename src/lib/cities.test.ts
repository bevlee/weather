import { describe, expect, it } from 'vitest';
import { cities, cityLabel, findCity, indexCities, loadCities, searchCities } from './cities';
import { nearbyCity } from './nearby';

const directory = await loadCities();
const search = indexCities(directory);

describe('City picker', () => {
	it('keeps the existing Australian shortcuts before and after the world list loads', () => {
		expect(searchCities('SYD').map(cityLabel)).toEqual(['Sydney, NSW']);
		expect(searchCities('CAN').map(cityLabel)).toEqual(['Canberra, ACT']);
		expect(search('SYD').map(cityLabel)[0]).toBe('Sydney, NSW');
		expect(search('CAN').map(cityLabel)[0]).toBe('Canberra, ACT');
		expect(search('  mel ')[0].name).toBe('Melbourne');
		expect(search('sydney').map(cityLabel)).toContain('Sydney, Canada');
		expect(search('Bathurst').map(cityLabel)).toContain('Bathurst, NSW');
	});

	it('offers quick picks without restricting the next search to a country', () => {
		expect(search('')[0].name).toBe('Sydney');
		expect(search('', 'China').slice(0, 4).map(city => city.name)).toEqual(['Beijing', 'Shanghai', 'Shenzhen', 'Guangzhou']);
		expect(search('', 'World').map(city => city.name)).toContain('Tokyo');
		expect(search('London', 'China').map(cityLabel)[0]).toBe('London, United Kingdom');
		expect(search('shang', 'Australia').map(cityLabel)[0]).toBe('Shanghai, China');
		expect(search('not a city')).toEqual([]);
		expect(search('a')).toHaveLength(8);
	});

	it.each([
		['SHA', 'Shanghai, China'], ['上海', 'Shanghai, China'], ['北京市', 'Beijing, China'],
		['běi jīng', 'Beijing, China'], ['深圳', 'Shenzhen, China'], ['廣州', 'Guangzhou, China'],
		['XIAN', 'Xi’an, China'], ["Xi'an", 'Xi’an, China'], ['西安', 'Xi’an, China'],
		['重庆', 'Chongqing, China'], ['杭州', 'Hangzhou, China'], ['香港', 'Hong Kong'],
		['Sao Paulo', 'São Paulo, Brazil'], ['NYC', 'New York City, NY, United States']
	])('matches %s', (query, expected) => {
		expect(search(query).map(cityLabel)[0]).toBe(expected);
	});

	it('lists country matches and distinguishes cities that share a spelling', () => {
		expect(search('China').length).toBe(8);
		expect(search('China').every(city => city.country === 'China')).toBe(true);
		expect(search('中国')).toEqual(search('China'));
		expect(search('Suzhou').map(cityLabel)).toEqual(expect.arrayContaining(['Suzhou, Jiangsu, China', 'Suzhou, Anhui, China']));
		expect(search('苏州').map(cityLabel)[0]).toBe('Suzhou, Jiangsu, China');
		expect(search('宿州').map(cityLabel)[0]).toBe('Suzhou, Anhui, China');
	});

	it('gives each result a unique server-resolvable ID and a label that fits stored preferences', async () => {
		expect(new Set(directory.map(city => city.id)).size).toBe(directory.length);
		expect(new Set(directory.map(cityLabel)).size).toBe(directory.length);
		expect(directory.every(city => cityLabel(city).length <= 80)).toBe(true);
		expect(directory.filter(city => city.country === 'China').length).toBeGreaterThan(1000);
		expect(await findCity('sydney')).toBe(cities[0]);
		for (const query of ['北京', '上海', 'Sao Paulo', 'Bathurst']) {
			const [choice] = search(query);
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
