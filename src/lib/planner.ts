import { formatClock, type Briefing, type HourPoint } from './briefing';
import { rainAdvice } from './rain';

export function weatherKind(code: number) {
	if (code >= 95) return 'Storms';
	if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'Snow';
	if (code >= 51) return 'Showers';
	if (code >= 45) return 'Fog';
	if (code === 3) return 'Cloudy';
	if (code === 2) return 'Partly cloudy';
	return 'Clear';
}

export type WeatherKind = ReturnType<typeof weatherKind>;
const hour = (point: HourPoint) => Number(point.time.slice(11, 13));
const weekday = new Intl.DateTimeFormat('en-AU', { weekday: 'short', timeZone: 'UTC' });
export const dayName = (day: Briefing) => day.dayLabel === 'Today' ? 'Today' : weekday.format(new Date(day.date));

export function dayPlan(day: Briefing) {
	const { hours, leave, lunch, home } = day;
	const rain = rainAdvice(hours);
	const storm = hours.find(point => point.code >= 95);
	const snow = hours.find(point => weatherKind(point.code) === 'Snow');
	const midday = hours.find(point => hour(point) === 12) ?? hours[0];
	const kind = storm ? 'Storms' : snow ? 'Snow' : rain.windows.length ? 'Showers' : weatherKind(midday.code);
	const coldest = Math.min(leave.feels, lunch.feels, home.feels);
	const pack: string[] = [];
	if (coldest < 8) pack.push('Coat');
	else if (coldest < 18) pack.push('Jacket');
	if (rain.possible || storm) pack.push('Umbrella');
	if (day.uv.from) pack.push('Sunscreen');

	let headline: string = kind;
	if (storm) headline = `Storms possible around ${formatClock(hour(storm))}`;
	else if (snow) headline = `Snow possible around ${formatClock(hour(snow))}`;
	else if (rain.windows.length) {
		const first = rain.windows[0];
		const when = rain.spreadAcrossDay ? 'through the day' : rain.windows.length > 1
			? 'from ' + formatClock(first.start)
			: formatClock(first.start) + '–' + formatClock(first.end);
		headline = (rain.likely ? 'Rain likely ' : 'Showers possible ') + when;
	} else if (day.max >= 32) headline = `High of ${day.max}°`;
	else if (leave.feels < 10) headline = `Cold start · feels like ${leave.feels}°`;
	else if (lunch.feels - home.feels >= 7) headline = 'Cooler by evening';
	else if (lunch.feels - leave.feels >= 7) headline = 'Warmer by lunch';

	const change = Math.abs(lunch.feels - home.feels) >= 5
		? `Feels like ${lunch.feels}° at lunch, ${home.feels}° heading home.`
		: Math.abs(lunch.feels - leave.feels) >= 5
			? `Feels like ${leave.feels}° when you leave, ${lunch.feels}° at lunch.`
			: `Low ${day.min}° · High ${day.max}°`;
	return { kind, headline, change, pack } as const;
}

export const sessions = [
	{ name: 'Morning', start: 8 },
	{ name: 'Lunch', start: 12 },
	{ name: 'Evening', start: 17 }
];

export function tennisForecast(day: Briefing, start: number) {
	const from = day.hours.find(point => hour(point) === start);
	const to = day.hours.find(point => hour(point) === start + 1);
	if (!from || !to) return;
	// Precipitation describes the preceding hour. Temperature and wind are point readings.
	const storm = Math.max(from.code, to.code) >= 95;
	const wind = Math.round(Math.max(from.wind, to.wind));
	const uv = Math.round(Math.max(from.uv, to.uv));
	const wet = storm || to.rain >= 30 || (to.rainMm ?? 0) >= 0.2 || to.code >= 51;
	const kind = storm ? 'Storms' : wet && to.code < 51 ? 'Showers' : weatherKind(to.code);
	const label = storm ? 'Storm risk' : wet ? kind : wind >= 30 ? 'Windy'
		: uv >= 11 ? 'Extreme UV' : uv >= 8 ? 'Very high UV' : uv >= 6 ? 'High UV' : 'Low rain risk';
	return { date: day.date, name: dayName(day), kind, label, storm, wet, wind, uv,
		rain: Math.round(to.rain), temp: Math.round(from.temp) } as const;
}
