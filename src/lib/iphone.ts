import type { Settings } from './briefing';
import script from '../../scripts/MyWeather.js?raw';

export function iphoneSetup(origin: string, settings: Settings) {
	const { lat, lon, place, leave, lunch = '12:00', home } = settings;
	const query = new URLSearchParams({ lat: String(lat), lon: String(lon), place, leave, lunch, home });
	const url = (format: string) => `${origin}/api/briefing?format=${format}&${query}`;
	return {
		shortcut: url('text'),
		widget: script.replace(/^const endpoint = .*;$/m, () => 'const endpoint = ' + JSON.stringify(url('widget')) + ';')
	};
}
