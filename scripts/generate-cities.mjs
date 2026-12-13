// Run with the extracted GeoNames cities500.txt, cities15000.txt and admin1CodesASCII.txt in one directory.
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
// Keep popular cities available without loading the full directory.
const favourites = [
	'Beijing', 'Shanghai', 'Shenzhen', 'Guangzhou', 'Chengdu', 'Chongqing', 'Hangzhou',
	'Wuhan', 'Tianjin', 'Nanjing', 'Suzhou', 'Xi’an', 'Qingdao', 'Xiamen', 'Harbin',
	'Changsha', 'Ningbo', 'Shenyang', 'Kunming', 'Dongguan', 'Zhengzhou', 'Dalian',
	'Fuzhou', 'Zhuhai', 'Foshan', 'Hefei', 'Jinan', 'Wuxi', 'Sanya', 'Guilin', 'Haikou',
	'Auckland', 'London', 'Hong Kong', 'Singapore', 'Tokyo', 'New York City', 'Paris', 'Dubai',
	'Macau', 'Taipei', 'Osaka', 'Seoul', 'Bangkok',
	'Kuala Lumpur', 'Manila', 'Jakarta', 'Ho Chi Minh City', 'Hanoi', 'Wellington',
	'Christchurch', 'Rome', 'Berlin', 'Mumbai', 'New Delhi',
	'Los Angeles', 'San Francisco', 'Toronto', 'Vancouver',
	'Kyoto', 'Yokohama', 'Sapporo', 'Nagoya', 'Fukuoka', 'Hiroshima',
	'Surabaya', 'Bandung', 'Denpasar', 'Medan', 'Yogyakarta', 'Semarang', 'Makassar'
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
const expanded = new Set(['AU', 'CN', 'JP', 'ID']);
// These records lack first-level administrative codes in the source.
const missingAdmin = {
	12489787: '19', 13308730: '30', 13308731: '30', 13308733: '30', 13608003: '23', 1634879: '14'
};
const populated = row => /^(PPLC|PPLA[2-5]?|PPL|PPLG)$/.test(row[7]);
const baseline = rows('cities15000.txt').filter(populated)
	.filter(row => ['AU', 'CN', 'NZ'].includes(row[8]) || ['PPLA', 'PPLC'].includes(row[7]) || Number(row[14]) >= 100_000);
const byPopulation = (a, b) => Number(b[14]) - Number(a[14]) || Number(a[0]) - Number(b[0]);
const existing = new Set(baseline.map(row => row[0]));
const additions = rows('cities500.txt').filter(row => expanded.has(row[8]) && populated(row) && !existing.has(row[0]));
const candidates = [...baseline.sort(byPopulation), ...additions.sort(byPopulation)];
const counts = new Map();
for (const row of baseline) {
	const key = row[8] + ':' + row[1];
	counts.set(key, (counts.get(key) ?? 0) + 1);
}

const labels = new Set();
const localNames = new Set();
for (const row of candidates) {
	const [id, name, ascii, alternate, lat, lon, , , code, , admin] = row;
	const country = countryNames[code] ?? countries.of(code);
	const regionName = regions.get(code + '.' + (missingAdmin[id] ?? admin));
	const needsRegion = !existing.has(id) || counts.get(code + ':' + name) > 1;
	const region = code === 'AU' ? states[admin] : code === 'US' ? admin : needsRegion && regionName !== name ? regionName : '';
	const division = expanded.has(code) ? (code === 'AU' ? states[admin] : regionName) : '';
	if (expanded.has(code) && !division) throw new Error('Missing division for ' + id);
	let displayName = name;
	let label = [name, region, country].filter(Boolean).join(', ');
	// Retain namesakes in the same division with a coordinate qualifier.
	const localName = [country, division, name].join('|');
	if (division && (localNames.has(localName) || labels.has(label))) {
		displayName = name + ' (' + lat + ', ' + lon + ')';
		label = [displayName, region, country].filter(Boolean).join(', ');
	}
	if (labels.has(label) || label.length > 80) continue;
	labels.add(label);
	if (division) localNames.add(localName);
	const aliases = new Set();
	const isFeatured = featured.delete(name);
	if (isFeatured) for (const alias of extraNames[name] ?? []) aliases.add(alias);
	if (['CN', 'JP', 'HK', 'MO', 'TW'].includes(code)) {
		for (const alias of alternate.split(',')) {
			if (/^\p{Script=Han}{2,10}$/u.test(alias)) aliases.add(alias);
		}
	}
	if (ascii !== name) aliases.add(ascii);
	const fields = [id, displayName, region, country, [...aliases].join('|'), Number(lat).toFixed(4), Number(lon).toFixed(4)];
	if (division && division !== region) fields.push(division);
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
