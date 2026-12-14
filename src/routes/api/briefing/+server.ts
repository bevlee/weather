import { error, json, text } from '@sveltejs/kit';
import { buildBriefing } from '#lib/briefing.ts';
import { getForecast } from '#lib/server/openmeteo.ts';
import { readSettings, sanitise } from '#lib/server/settings.ts';
import type { RequestHandler } from './$types';

/**
 * GET /api/briefing                 -> JSON briefing using your saved settings (cookie)
 * GET /api/briefing?format=text     -> plain spoken text, e.g. for an iOS Shortcut "Speak Text"
 * GET /api/briefing?format=widget   -> compact forecast for Scriptable
 * Query params lat, lon, place, leave, lunch, home override the saved settings.
 */
export const GET: RequestHandler = async ({ url, cookies, fetch }) => {
	const q = Object.fromEntries(url.searchParams);
	const settings = sanitise(q, readSettings(cookies));
	let briefing;
	try {
		briefing = buildBriefing(await getForecast(settings.lat, settings.lon, fetch), settings);
	} catch (e) {
		console.error(e);
		error(502, 'Could not load the forecast');
	}
	const headers = { 'cache-control': 'no-store' };
	if (url.searchParams.get('format') === 'text') return text(briefing.spoken, { headers });
	if (q.format === 'widget') {
		const { date, dayLabel, place, plan, leave, lunch, home, uv } = briefing;
		return json({ date, dayLabel, place, plan, leave, lunch, home, uv }, { headers });
	}
	return json(briefing, { headers });
};
