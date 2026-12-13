import { rainAdvice } from './rain.ts';
// Pure briefing logic: turns an hourly forecast into "what should I wear / do I need sunscreen".
// No I/O here so it can be unit-tested and reused by a future push/TTS cron job.

export interface Settings {
	lat: number;
	lon: number;
	place: string;
	/** Local time you leave for work, "HH:MM". */
	leave: string;
	lunch?: string;
	/** Local time you head home, "HH:MM". */
	home: string;
	/** Local time for the morning push notification, "HH:MM". */
	notifyAt: string;
}

export interface HourPoint {
	/** Local wall-clock time at the forecast location, "YYYY-MM-DDTHH:MM". */
	time: string;
	temp: number;
	feels: number;
	/** Clear-sky UV index: what sun-protection advice is based on (UV gets through cloud). */
	uv: number;
	/** UV index after cloud cover, shown for context only. */
	uvCloud: number;
	rain: number;
	/** Precipitation in the preceding hour; null when unavailable. */
	rainMm: number | null;
	wind: number;
	code: number;
}

export interface Forecast {
	utcOffsetSeconds: number;
	hours: HourPoint[];
}

export interface Moment {
	code: number;
	label: string;
	temp: number;
	feels: number;
	/** Clear-sky UV index: what sun-protection advice is based on (UV gets through cloud). */
	uv: number;
	/** UV index after cloud cover, shown for context only. */
	uvCloud: number;
	rain: number;
}

export interface UvSummary {
	peak: number;
	peakAt: string;
	category: string;
	/** Clock label when UV first reaches the threshold, or null if it never does. */
	from: string | null;
	/** Clock label when UV falls back below the threshold. */
	until: string | null;
	advice: string;
}

export interface Briefing {
	date: string;
	dayLabel: string;
	place: string;
	conditions: string;
	min: number;
	max: number;
	leave: Moment;
	lunch: Moment;
	home: Moment;
	uv: UvSummary;
	rainChance: number;
	rainSummary: string;
	outfit: string[];
	spoken: string;
	notification: { title: string; body: string };
	hours: HourPoint[];
}

/** Cancer Council / BOM "sun protection times" threshold. */
export const UV_THRESHOLD = 3;
const CHART_START_HOUR = 6;
const CHART_END_HOUR = 21;

const hourOf = (time: string) => Number(time.slice(11, 13)) + Number(time.slice(14, 16)) / 60;
const dateOf = (time: string) => time.slice(0, 10);

export function parseClock(hhmm: string): number {
	const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
	if (!m) return NaN;
	const h = Number(m[1]);
	const min = Number(m[2]);
	if (h > 23 || min > 59) return NaN;
	return h + min / 60;
}

/** 9.25 -> "9:15am", 8 -> "8am", 13.5 -> "1:30pm" */
export function formatClock(hours: number): string {
	const total = Math.round(hours * 60);
	let h = Math.floor(total / 60) % 24;
	const m = total % 60;
	const suffix = h >= 12 ? 'pm' : 'am';
	h = h % 12 || 12;
	return m === 0 ? `${h}${suffix}` : `${h}:${String(m).padStart(2, '0')}${suffix}`;
}

export function uvCategory(uv: number): string {
	const v = Math.round(uv);
	if (v < 3) return 'low';
	if (v < 6) return 'moderate';
	if (v < 8) return 'high';
	if (v < 11) return 'very high';
	return 'extreme';
}

export function outfitFor(feels: number): string {
	if (feels < 8) return 'a warm coat';
	if (feels < 13) return 'a jacket';
	if (feels < 18) return 'a light jumper or long sleeves';
	if (feels < 24) return 'a t-shirt or light shirt';
	return 'light, breathable clothes';
}

const WEATHER_CODES: Record<number, string> = {
	0: 'clear',
	1: 'mostly clear',
	2: 'partly cloudy',
	3: 'overcast',
	45: 'foggy',
	48: 'foggy',
	51: 'light drizzle',
	53: 'drizzle',
	55: 'heavy drizzle',
	61: 'light rain',
	63: 'rain',
	65: 'heavy rain',
	80: 'showers',
	81: 'showers',
	82: 'heavy showers',
	95: 'thunderstorms',
	96: 'thunderstorms',
	99: 'thunderstorms'
};
export const describeCode = (code: number) => WEATHER_CODES[code] ?? 'mixed';

/** Value at a fractional hour, linearly interpolated between hourly points. */
function sample(hours: HourPoint[], at: number, key: 'temp' | 'feels' | 'uv' | 'uvCloud' | 'rain'): number {
	const prev = [...hours].reverse().find((h) => hourOf(h.time) <= at) ?? hours[0];
	const next = hours.find((h) => hourOf(h.time) >= at) ?? hours[hours.length - 1];
	const a = hourOf(prev.time);
	const b = hourOf(next.time);
	if (b === a) return prev[key];
	return prev[key] + ((next[key] - prev[key]) * (at - a)) / (b - a);
}

/** Fractional hour where `key` crosses `threshold` between two hourly points, rounded to 15 min. */
function crossing(a: HourPoint, b: HourPoint, threshold: number): number {
	const t = hourOf(a.time) + (threshold - a.uv) / (b.uv - a.uv);
	return Math.round(t * 4) / 4;
}

function summariseUv(day: HourPoint[]): UvSummary {
	const peakPoint = day.reduce((p, h) => (h.uv > p.uv ? h : p), day[0]);
	const peak = Math.round(peakPoint.uv);
	const peakAt = formatClock(hourOf(peakPoint.time));
	const category = uvCategory(peakPoint.uv);

	const firstIdx = day.findIndex((h) => h.uv >= UV_THRESHOLD);
	if (firstIdx === -1) {
		return {
			peak,
			peakAt,
			category,
			from: null,
			until: null,
			advice: `UV stays below ${UV_THRESHOLD} all day, so you don't need sunscreen.`
		};
	}
	let lastIdx = firstIdx;
	for (let i = day.length - 1; i >= firstIdx; i--) {
		if (day[i].uv >= UV_THRESHOLD) {
			lastIdx = i;
			break;
		}
	}
	const fromH = firstIdx > 0 ? crossing(day[firstIdx - 1], day[firstIdx], UV_THRESHOLD) : hourOf(day[0].time);
	const untilH =
		lastIdx < day.length - 1 ? crossing(day[lastIdx], day[lastIdx + 1], UV_THRESHOLD) : hourOf(day[lastIdx].time);
	const from = formatClock(fromH);
	const until = formatClock(untilH);

	return { peak, peakAt, category, from, until, advice: `UV will reach ${UV_THRESHOLD} at about ${from} and fall below ${UV_THRESHOLD} at about ${until}.` };
}

/**
 * Pick which day to brief: today until your home time has passed, then tomorrow.
 * `now` is injectable for tests.
 */
export function targetDate(forecast: Forecast, settings: Settings, now = new Date()): { date: string; dayLabel: 'Today' | 'Tomorrow' } {
	const local = new Date(now.getTime() + forecast.utcOffsetSeconds * 1000);
	const today = local.toISOString().slice(0, 10);
	const localHour = local.getUTCHours() + local.getUTCMinutes() / 60;
	if (localHour < parseClock(settings.home)) return { date: today, dayLabel: 'Today' };
	const tomorrow = new Date(local.getTime() + 86_400_000).toISOString().slice(0, 10);
	return { date: tomorrow, dayLabel: 'Tomorrow' };
}

export function buildBriefing(forecast: Forecast, settings: Settings, now = new Date(), day: { date: string; dayLabel: string } = targetDate(forecast, settings, now)): Briefing {
	const { date, dayLabel } = day;
	const allDay = forecast.hours.filter((h) => dateOf(h.time) === date);
	if (allDay.length === 0) throw new Error(`No forecast data for ${date}`);
	const hours = allDay.filter((h) => {
		const hr = hourOf(h.time);
		return hr >= CHART_START_HOUR && hr <= CHART_END_HOUR;
	});

	const leaveAt = parseClock(settings.leave);
	const homeAt = parseClock(settings.home);
	const moment = (at: number): Moment => ({
		label: formatClock(at),
		code: allDay.reduce((a, b) => Math.abs(hourOf(a.time) - at) < Math.abs(hourOf(b.time) - at) ? a : b).code,
		temp: Math.round(sample(allDay, at, 'temp')),
		feels: Math.round(sample(allDay, at, 'feels')),
		uv: Math.round(sample(allDay, at, 'uv')),
		uvCloud: Math.round(sample(allDay, at, 'uvCloud')),
		rain: Math.round(sample(allDay, at, 'rain'))
	});
	const leave = moment(leaveAt);
	const lunch = moment(parseClock(settings.lunch ?? '12:00'));
	const home = moment(homeAt);

	const workday = allDay.filter((h) => {
		const hr = hourOf(h.time);
		return hr >= Math.floor(leaveAt) && hr <= Math.ceil(homeAt);
	});
	const daytime = workday.length ? workday : hours;
	const temps = allDay.map((h) => h.temp);
	const min = Math.round(Math.min(...temps));
	const max = Math.round(Math.max(...temps));
	const warmest = daytime.reduce((p, h) => (h.feels > p.feels ? h : p), daytime[0]);
	const warmestFeels = Math.round(warmest.feels);
	const rainPeak = allDay.reduce((peak, hour) => hour.rain > peak.rain ? hour : peak, allDay[0]);
	const rainChance = Math.round(rainPeak.rain);
	const rain = rainAdvice(allDay);
	const rainSummary = rain.summary;
	const windiest = Math.round(Math.max(...daytime.map((h) => h.wind)));

	// The most common "significant" weather code during the day describes conditions.
	const codeCounts = new Map<number, number>();
	for (const h of daytime) codeCounts.set(h.code, (codeCounts.get(h.code) ?? 0) + 1);
	const conditions = describeCode([...codeCounts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0]);

	const uv = summariseUv(allDay);

	const outfit: string[] = [];
	const startWear = outfitFor(leave.feels);
	const peakWear = outfitFor(warmestFeels);
	if (startWear !== peakWear && warmestFeels - leave.feels >= 5) {
		outfit.push(
			`Wear ${startWear} over ${peakWear}. It feels like ${leave.feels}° when you leave and warms up to ${warmestFeels}° around ${formatClock(hourOf(warmest.time))}.`
		);
	} else {
		outfit.push(`Wear ${startWear}. It feels like ${leave.feels}° when you leave and peaks at ${warmestFeels}°.`);
	}
	if (home.feels <= leave.feels - 3 || outfitFor(home.feels) !== peakWear) {
		outfit.push(`It feels like ${home.feels}° on the way home, so keep ${outfitFor(home.feels)} handy.`);
	}
	if (!rain.recommendation.startsWith('You probably')) outfit.push(rain.recommendation);
	if (windiest >= 35) outfit.push(`It'll be windy, up to ${windiest} km/h.`);
	if (uv.from) outfit.push(`Bring sunglasses and a hat. UV peaks at ${uv.peak}.`);

	const spoken = [
		`${dayLabel === 'Today' ? 'Good morning.' : dayLabel === 'Tomorrow' ? "Here's tomorrow's forecast." : `Here is the forecast for ${dayLabel}.`} In ${settings.place}, a low of ${min} and a high of ${max} degrees.`,
		uv.from
			? `UV will reach ${UV_THRESHOLD} at about ${uv.from}. UV will fall below ${UV_THRESHOLD} at about ${uv.until}.`
			: `UV will stay below ${UV_THRESHOLD} all day.`,
		rainSummary
	]
		.filter(Boolean)
		.join(' ');

	const notification = {
		title: `${dayLabel}: ${min}–${max}°, ${conditions}`,
		body: `${settings.place}. UV ${uv.from ? `reaches ${UV_THRESHOLD} at about ${uv.from}.` : `stays below ${UV_THRESHOLD}.`} ${rain.recommendation}`
	};

	return { date, dayLabel, place: settings.place, conditions, min, max, leave, lunch, home, uv, rainChance, rainSummary, outfit, spoken, notification, hours };
}

/** Calendar-day cards always start with today, including after the commute home. */
export function buildWeek(forecast: Forecast, settings: Settings, now = new Date()): Briefing[] {
	const today = new Date(now.getTime() + forecast.utcOffsetSeconds * 1000).toISOString().slice(0, 10);
	const dates = [...new Set(forecast.hours.map((hour) => dateOf(hour.time)))].filter((date) => date >= today).sort().slice(0, 7);
	return dates.map((date, index) => buildBriefing(forecast, settings, now, {
		date,
		dayLabel: index === 0 && date === today ? 'Today' : date === new Date(new Date(`${today}T00:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10) ? 'Tomorrow' : new Intl.DateTimeFormat('en-AU', { weekday: 'long', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(`${date}T12:00:00Z`))
	}));
}
