import { findCity, cityLabel } from '#lib/cities.ts';
import { fail } from '@sveltejs/kit';
import { buildWeek } from '#lib/briefing.ts';
import { getForecast } from '#lib/server/openmeteo.ts';
import { readSettings, sanitise, writeSettings } from '#lib/server/settings.ts';
import { updateSubscriptionSettings } from '#lib/server/push.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, fetch, setHeaders }) => {
	const settings = readSettings(cookies);
	setHeaders({ 'cache-control': 'private, no-cache' });
	if (settings.place === 'your location') return { settings, briefing: null, week: [], error: 'Choose your city above to load your briefing.' };
	try {
		const forecast = await getForecast(settings.lat, settings.lon, fetch);
		const week = buildWeek(forecast, settings);
		return { settings, briefing: week[0] ?? null, week, error: null };
	} catch (e) {
		console.error(e);
		return { settings, briefing: null, week: [], error: 'Could not load the forecast. Try again in a minute.' };
	}
};

export const actions: Actions = {
	location: async ({ request, cookies, fetch }) => {
		const form = await request.formData();
		const city = await findCity(form.get('cityId'));
		if (!city) return fail(400, { message: 'Choose a city from the search results.' });
		const settings = { ...readSettings(cookies), lat: city.lat, lon: city.lon, place: cityLabel(city) };
		try {
			const forecast = await getForecast(settings.lat, settings.lon, fetch);
			const week = buildWeek(forecast, settings);
			const briefing = week[0];
			if (!briefing) return fail(502, { message: 'No forecast is available for that city. Try another nearby city.' });
			const endpoint = cookies.get('wr-push');
			if (endpoint) await updateSubscriptionSettings(endpoint, settings);
			writeSettings(cookies, settings);
			return { settings, briefing, week };
		} catch {
			return fail(502, { message: 'Could not load that city. Please try again.' });
		}
	},
	settings: async ({ request, cookies, fetch }) => {
		const form = Object.fromEntries(await request.formData()) as Record<string, string>;
		const current = readSettings(cookies);
		const update: Record<string, unknown> = { leave: form.leave, home: form.home, notifyAt: form.notifyAt };

		const city = await findCity(form.cityId);
		if (city) Object.assign(update, { lat: city.lat, lon: city.lon, place: cityLabel(city) });
		else if (form.query?.trim() !== current.place || current.place === 'your location') {
			return fail(400, { message: 'Choose a city from the search results.' });
		}

		const settings = sanitise(update, current);
		writeSettings(cookies, settings);
		const endpoint = cookies.get('wr-push');
		if (endpoint) await updateSubscriptionSettings(endpoint, settings);
		return { saved: true };
	}
};
