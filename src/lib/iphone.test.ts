import { expect, it } from 'vitest';
import { iphoneSetup } from './iphone';

const settings = {
	place: "St John's & 東京", lat: 35, lon: 139, leave: '08:30', lunch: '13:15', home: '17:30', notifyAt: '07:00'
};
const setup = iphoneSetup('https://weather.example', settings);
const point = { label: '8:30am', feels: 24, rain: 20, uv: 4 };
const forecast = {
	place: settings.place, dayLabel: 'Today', plan: { headline: 'Cooler by evening', pack: ['Jacket'] },
	leave: point, lunch: { ...point, label: '1:15pm' }, home: { ...point, feels: 16 }, uv: { peak: 6, category: 'high' }
};

// Run the generated script against just the Scriptable APIs used by the widgets.
async function render(widgetFamily: string, offline = false) {
	const labels: string[] = [];
	let url = '';
	class Stack {
		addStack() { return new Stack(); }
		addText(value: string) {
			labels.push(value);
			return { centerAlignText() {} };
		}
		addSpacer() {}
		layoutVertically() {}
		setPadding() {}
	}
	class Request {
		constructor(endpoint: string) { url = endpoint; }
		async loadJSON() {
			if (offline) throw new Error('Offline');
			return forecast;
		}
	}
	const run = new Function('config', 'ListWidget', 'Request', 'Color', 'Font', 'Script',
		'return (async () => {\n' + setup.widget + '\n})();');
	await run({ widgetFamily }, Stack, Request, class { static dynamic() {} },
		{ semiboldSystemFont() {}, systemFont() {} }, { setWidget() {}, complete() {} });
	return { labels, url: new URL(url) };
}

it('shares city and times across Siri and Scriptable without sending notification settings', async () => {
	const shortcut = new URL(setup.shortcut);
	const { url } = await render('medium');
	expect(shortcut.searchParams.get('format')).toBe('text');
	expect(url.searchParams.get('format')).toBe('widget');
	for (const link of [shortcut, url]) {
		expect(link.pathname).toBe('/api/briefing');
		expect(link.searchParams.has('notifyAt')).toBe(false);
		for (const key of ['lat', 'lon', 'place', 'leave', 'lunch', 'home'] as const) {
			expect(link.searchParams.get(key)).toBe(String(settings[key]));
		}
	}
});

it('includes daily times and packing advice on the Home Screen', async () => {
	const { labels } = await render('medium');
	expect(labels).toEqual(expect.arrayContaining(['Leave 8:30am', 'Lunch 1:15pm', '16°', expect.stringContaining('Jacket')]));
});

it.each(['small', 'accessoryInline', 'accessoryCircular', 'accessoryRectangular'])('shows peak UV on %s', async family => {
	const { labels } = await render(family);
	expect(labels.join(' ')).toContain('UV 6');
	if (family === 'accessoryRectangular') expect(labels.join(' ')).toContain('Home 16° · 20% rain');
});

it('handles a failed widget update', async () => {
	expect((await render('medium', true)).labels).toContain('Weather unavailable');
});
