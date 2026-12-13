import type { Cookies } from '@sveltejs/kit';
import { parseClock, type Settings } from '#lib/briefing.ts';

const COOKIE = 'wr-settings';

export function defaultSettings(): Settings {
	return {
		lat: Number(process.env.DEFAULT_LAT ?? -33.8688),
		lon: Number(process.env.DEFAULT_LON ?? 151.2093),
		place: process.env.DEFAULT_PLACE ?? 'Sydney',
		leave: process.env.DEFAULT_LEAVE ?? '08:00',
		home: process.env.DEFAULT_HOME ?? '17:30',
		notifyAt: process.env.DEFAULT_NOTIFY_AT ?? '07:00'
	};
}

/** Merge untrusted partial settings over defaults, dropping anything invalid. */
export function sanitise(input: Partial<Record<keyof Settings, unknown>>, base = defaultSettings()): Settings {
	const out = { ...base };
	const lat = Number(input.lat);
	const lon = Number(input.lon);
	if (input.lat != null && input.lon != null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) {
		out.lat = lat;
		out.lon = lon;
	}
	if (typeof input.place === 'string' && input.place.trim()) out.place = input.place.trim().slice(0, 80);
	if (typeof input.leave === 'string' && !Number.isNaN(parseClock(input.leave))) out.leave = input.leave;
	if (typeof input.lunch === 'string' && !Number.isNaN(parseClock(input.lunch))) out.lunch = input.lunch;
	if (typeof input.home === 'string' && !Number.isNaN(parseClock(input.home))) out.home = input.home;
	if (typeof input.notifyAt === 'string' && !Number.isNaN(parseClock(input.notifyAt))) out.notifyAt = input.notifyAt;
	return out;
}

export function readSettings(cookies: Cookies): Settings {
	const raw = cookies.get(COOKIE);
	if (!raw) return defaultSettings();
	try {
		return sanitise(JSON.parse(raw));
	} catch {
		return defaultSettings();
	}
}

export function writeSettings(cookies: Cookies, settings: Settings) {
	cookies.set(COOKIE, JSON.stringify(settings), {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		maxAge: 60 * 60 * 24 * 400
	});
}
