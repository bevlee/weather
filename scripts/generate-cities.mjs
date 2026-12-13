// Run with the extracted GeoNames cities15000.txt and admin1CodesASCII.txt in one directory.
// Source, licence and refresh instructions are in README.md.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const source = process.argv[2];
if (!source) throw new Error('Usage: node scripts/generate-cities.mjs <GeoNames directory>');
const rows = (name) => readFileSync(join(source, name), 'utf8').trimEnd().split(/\r?\n/).map(line => line.split('\t'));
const regions = new Map(rows('admin1CodesASCII.txt').map(([id, name]) => [id, name]));
const countries = new Intl.DisplayNames(['en'], { type: 'region', style: 'short' });
const states = { '01': 'ACT', '02': 'NSW', '03': 'NT', '04': 'QLD', '05': 'SA', '06': 'TAS', '07': 'VIC', '08': 'WA' };
const countryNames = { GB: 'United Kingdom', US: 'United States', HK: 'Hong Kong', MO: 'Macau' };
// Keep the most useful searches available even before the larger directory loads.
const favourites = [
	'Beijing', 'Shanghai', 'Shenzhen', 'Guangzhou', 'Chengdu', 'Chongqing', 'Hangzhou',
	'Wuhan', 'Tianjin', 'Nanjing', 'Suzhou', 'Xi’an', 'Qingdao', 'Xiamen', 'Harbin',
	'Changsha', 'Ningbo', 'Shenyang', 'Kunming', 'Dongguan', 'Zhengzhou', 'Dalian',
	'Fuzhou', 'Zhuhai', 'Foshan', 'Hefei', 'Jinan', 'Wuxi', 'Sanya', 'Guilin', 'Haikou',
	'Auckland', 'London', 'Hong Kong', 'Singapore', 'Tokyo', 'New York City', 'Paris', 'Dubai',
	'Macau', 'Taipei', 'Osaka', 'Seoul', 'Bangkok',
	'Kuala Lumpur', 'Manila', 'Jakarta', 'Ho Chi Minh City', 'Hanoi', 'Wellington',
	'Christchurch', 'Rome', 'Berlin', 'Mumbai', 'New Delhi',
	'Los Angeles', 'San Francisco', 'Toronto', 'Vancouver'
];
const featured = new Set(favourites);
const extraNames = {
	'New York City': ['New York', 'NYC'], 'Hong Kong': ['香港'], Macau: ['澳门', '澳門', 'Macao'],
	Shenzhen: ['深圳'], Chengdu: ['成都'], Shanghai: ['上海'], Beijing: ['北京', 'Peking'],
	Guangzhou: ['广州', 'Canton'], Chongqing: ['重庆'], Suzhou: ['苏州'], Fuzhou: ['福州'],
	Foshan: ['佛山'], Changsha: ['长沙'], Jinan: ['济南']
};
const popular = [];
const world = [];
const candidates = rows('cities15000.txt')
	.filter(row => /^(PPLC|PPLA[2-5]?|PPL|PPLG)$/.test(row[7]))
	.filter(row => ['AU', 'CN', 'NZ'].includes(row[8]) || ['PPLA', 'PPLC'].includes(row[7]) || Number(row[14]) >= 100_000)
	.sort((a, b) => Number(b[14]) - Number(a[14]) || Number(a[0]) - Number(b[0]));
const counts = new Map();
for (const row of candidates) {
	const key = row[8] + ':' + row[1];
	counts.set(key, (counts.get(key) ?? 0) + 1);
}

const labels = new Set();
for (const row of candidates) {
	const [id, name, ascii, alternate, lat, lon, , , code, , admin] = row;
	const country = countryNames[code] ?? countries.of(code);
	const regionName = regions.get(code + '.' + admin);
	const needsRegion = counts.get(code + ':' + name) > 1;
	const region = code === 'AU' ? states[admin] : code === 'US' ? admin : needsRegion && regionName !== name ? regionName : '';
	const label = [name, region, country].filter(Boolean).join(', ');
	// A second identical label cannot be distinguished in the picker. Keep the larger place.
	if (labels.has(label) || label.length > 80) continue;
	labels.add(label);
	const aliases = new Set();
	const isFeatured = featured.delete(name);
	if (isFeatured) for (const alias of extraNames[name] ?? []) aliases.add(alias);
	if (['CN', 'HK', 'MO', 'TW'].includes(code)) {
		for (const alias of alternate.split(',')) {
			if (/^\p{Script=Han}{2,10}$/u.test(alias)) aliases.add(alias);
		}
	}
	if (ascii !== name) aliases.add(ascii);
	const fields = [id, name, region, country, [...aliases].join('|'), Number(lat).toFixed(4), Number(lon).toFixed(4)];
	if (fields.some(v => v == null || /[\r\n\t]/.test(v))) throw new Error('Bad GeoNames row ' + id);
	if (isFeatured) popular[favourites.indexOf(name)] = fields.join('\t');
	else world.push(fields.join('\t'));
}

if (featured.size) throw new Error('Missing featured cities: ' + [...featured].join(', '));
const destination = new URL('../src/lib/data/', import.meta.url);
mkdirSync(destination, { recursive: true });
for (const [file, lines] of [['featured.tsv', popular], ['world.tsv', world]]) {
	writeFileSync(new URL(file, destination), lines.join('\n') + '\n');
	console.log(file, lines.length);
}
