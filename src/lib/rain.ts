import { formatClock, type HourPoint } from './briefing.ts';

/** Umbrella guidance for 7am–9pm. Amounts describe the preceding hour. */
export function rainAdvice(day: HourPoint[], storm?: HourPoint) {
	const daytime = day.filter((hour) => Number(hour.time.slice(11, 13)) > 7 && Number(hour.time.slice(11, 13)) <= 21);
	const unknown = daytime.some((hour) => hour.rainMm === null);
	const chance = Math.max(0, ...daytime.map((hour) => hour.rain));
	const amount = daytime.reduce((sum, hour) => sum + (hour.rainMm ?? 0), 0);
	const wet = daytime.filter((hour) => hour.rain >= 30 || (hour.rainMm ?? 0) >= 0.2);
	const likely = daytime.some((hour) => hour.rain >= 60 && (hour.rainMm ?? 0) >= 0.2) || (chance >= 60 && amount >= 1);
	const possible = !!storm || chance >= 30 || amount >= 0.2 || unknown;
	const recommendation = likely || storm ? 'Bring an umbrella.' : possible ? 'Pack a small umbrella just in case.' : 'You probably won’t need an umbrella.';
	const meaningful = wet.filter((hour) => (hour.rainMm ?? 0) >= 0.2);
	const focused = meaningful.length ? meaningful : wet;
	const windows: { start: number; end: number }[] = [];
	for (const point of focused) {
		const end = Number(point.time.slice(11, 13));
		const previous = windows[windows.length - 1];
		if (previous?.end === end - 1) previous.end = end;
		else windows.push({ start: end - 1, end });
	}
	const spreadAcrossDay = focused.length >= 8 || windows.length > 3 || windows.some((window) => window.end - window.start > 6);
	const timing = windows.map((window) => `${formatClock(window.start)}–${formatClock(window.end)}`).join(', ');
	const rainDescription = likely ? 'Rain is likely' : 'Showers are possible';
	let detail: string;
	if (storm && !timing) {
		detail = `Storms are possible around ${formatClock(Number(storm.time.slice(11, 13)))}.`;
	} else if (!timing) {
		detail = unknown ? 'Rainfall amounts are unavailable, so timing is uncertain.' : 'Little rain is expected during the day.';
	} else if (spreadAcrossDay) {
		const morning = focused.some((hour) => Number(hour.time.slice(11, 13)) <= 12);
		const evening = focused.some((hour) => Number(hour.time.slice(11, 13)) >= 18);
		const period = morning && evening ? 'throughout the day' : !morning ? 'during the afternoon and evening' : 'during the morning and afternoon';
		detail = `${rainDescription} ${period}. Timing may shift.`;
	} else {
		const widespreadChance = wet.length >= 8 && meaningful.length > 0;
		detail = `${widespreadChance ? 'Showers are possible throughout the day. ' : ''}${likely ? 'Rain is most likely' : 'Showers are possible'} around ${timing}. Timing may shift.`;
	}
	const overnight = !possible && day.some((hour) => (Number(hour.time.slice(11, 13)) <= 7 || Number(hour.time.slice(11, 13)) > 21) && (hour.rain >= 60 || (hour.rainMm ?? 0) >= 0.2));
	return { storm, windows, spreadAcrossDay, likely, possible, recommendation, summary: `${recommendation} ${detail}${overnight ? ' Rain is possible overnight.' : ''}` };
}
