import { formatClock, outfitFor, type Briefing, type HourPoint } from './briefing.ts';
import type { rainAdvice } from './rain';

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

type DayInputs = Pick<Briefing, 'hours' | 'leave' | 'lunch' | 'home' | 'uv' | 'min' | 'max'>;

export function dayPlan(day: DayInputs, rain: ReturnType<typeof rainAdvice>) {
	const { hours, leave, lunch, home } = day;
	const { storm } = rain;
	const snow = hours.find(point => weatherKind(point.code) === 'Snow');
	const midday = hours.find(point => hour(point) === 12) ?? hours[0];
	const kind = storm ? 'Storms' : snow ? 'Snow' : rain.windows.length ? 'Showers' : weatherKind(midday.code);
	const coldest = Math.min(leave.feels, lunch.feels, home.feels);
	const pack: string[] = [];
	if (coldest < 8) pack.push('Coat');
	else if (coldest < 18 || (home.feels <= 20 && lunch.feels - home.feels >= 8)) pack.push('Jacket');
	const clothing = pack.includes('Coat') ? 'Take a warm coat.'
		: pack.includes('Jacket') ? (home.feels < leave.feels && home.feels < lunch.feels
			? 'Take a jacket for the trip home.' : 'Bring a jacket.')
		: `Wear ${outfitFor(coldest)}.`;
	if (rain.possible) pack.push('Umbrella');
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
	return { kind, headline, change, pack, clothing, umbrella: rain.recommendation } as const;
}

const packingNames: Record<string, string> = {
	Coat: 'a coat', Jacket: 'a jacket', Umbrella: 'an umbrella', Sunscreen: 'sunscreen'
};

export function spokenPlan(day: Pick<Briefing, 'place' | 'dayLabel' | 'plan' | 'leave' | 'home' | 'lunch' | 'uv'>) {
	const { place, dayLabel, plan, leave, lunch, home, uv } = day;
	const when = dayLabel === 'Today' || dayLabel === 'Tomorrow' ? dayLabel.toLowerCase() : 'on ' + dayLabel;
	const items = plan.pack.map(name => packingNames[name]);
	const packing = new Intl.ListFormat('en-AU').format(items);
	const headline = plan.headline.replaceAll('°', ' degrees').replaceAll('–', ' to ').replaceAll(' · ', ', ');
	const peak = uv.peak ? `UV peaks at ${uv.peak} around ${uv.peakAt}.` : 'UV stays low.';
	return [
		`${place} ${when}.`,
		`${headline}.`,
		packing && `Pack ${packing}.`,
		`It’ll feel like ${leave.feels} degrees when you leave, ${lunch.feels} at lunch and ${home.feels} heading home.`,
		peak
	].filter(Boolean).join(' ').replace(/(\d)(am|pm)\b/g, '$1 $2');
}
