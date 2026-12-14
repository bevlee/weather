import { describe, expect, it } from 'vitest';
import { buildBriefing, buildWeek, formatClock, outfitFor, type Forecast, type HourPoint, type Settings } from './briefing';

const settings: Settings = { lat: -33.87, lon: 151.21, place: 'Sydney', leave: '08:00', home: '17:30', notifyAt: '07:00' };
const AEDT = 11 * 3600;

/** Build a 2-day forecast from a per-hour generator. */
function forecast(gen: (hour: number) => Partial<HourPoint>): Forecast {
	const hours: HourPoint[] = [];
	for (const date of ['2026-11-24', '2026-11-25']) {
		for (let h = 0; h < 24; h++) {
			hours.push({ time: `${date}T${String(h).padStart(2, '0')}:00`, temp: 20, feels: 20, uv: 0, uvCloud: 0, rain: 0, rainMm: 0, wind: 10, code: 1, ...gen(h) });
		}
	}
	return { utcOffsetSeconds: AEDT, hours };
}

// 06:30 local on 24 Nov (AEDT = UTC+11)
const morning = new Date('2026-11-23T19:30:00Z');

it('places scheduled moments on the forecast city’s clock across UTC midnight', () => {
	const [today, tomorrow] = buildWeek(forecast(() => ({})), { ...settings, lunch: '12:45' }, morning);
	expect(today.leave.scheduledAt).toBe(Date.parse('2026-11-23T21:00:00Z'));
	expect(today.lunch.scheduledAt).toBe(Date.parse('2026-11-24T01:45:00Z'));
	expect(today.home.scheduledAt).toBe(Date.parse('2026-11-24T06:30:00Z'));
	expect(tomorrow.leave.scheduledAt).toBe(Date.parse('2026-11-24T21:00:00Z'));
});

describe('formatClock', () => {
	it('formats whole and fractional hours', () => {
		expect(formatClock(8)).toBe('8am');
		expect(formatClock(9.25)).toBe('9:15am');
		expect(formatClock(12)).toBe('12pm');
		expect(formatClock(17.5)).toBe('5:30pm');
		expect(formatClock(0)).toBe('12am');
	});
});

describe('outfitFor', () => {
	it('steps up with feels-like temperature', () => {
		expect(outfitFor(5)).toMatch(/coat/);
		expect(outfitFor(15)).toMatch(/jumper/);
		expect(outfitFor(28)).toMatch(/breathable/);
	});
});

describe('buildBriefing', () => {
	// A typical Sydney summer day: UV rises through the morning, peaks ~1pm.
	const summer = forecast((h) => {
		const uv = Math.max(0, 11 * Math.sin(((h - 6) / 14) * Math.PI));
		const temp = 16 + 10 * Math.max(0, Math.sin(((h - 5) / 18) * Math.PI));
		return { uv, temp, feels: temp - 1 };
	});

	it('briefs today in the morning and tomorrow in the evening', () => {
		expect(buildBriefing(summer, settings, morning).dayLabel).toBe('Today');
		expect(buildBriefing(summer, settings, morning).date).toBe('2026-11-24');
		const evening = new Date('2026-11-24T08:00:00Z'); // 19:00 local
		const b = buildBriefing(summer, settings, evening);
		expect(b.dayLabel).toBe('Tomorrow');
		expect(b.date).toBe('2026-11-25');
	});

	it('finds the sunscreen window by interpolating the UV 3 crossing', () => {
		const b = buildBriefing(summer, settings, morning);
		// uv(7)=2.46, uv(8)=4.76 -> crosses 3 at ~7.25
		expect(b.uv.from).toBe('7:15am');
		expect(b.uv.until).toBe('6:45pm');
		expect(b.uv.peak).toBe(11);
		expect(b.uv.category).toBe('extreme');
		expect(b.uv.advice).toBe('UV will reach 3 at about 7:15am and fall below 3 at about 6:45pm.');
	});

	it('says no sunscreen when UV stays low', () => {
		const b = buildBriefing(forecast(() => ({ uv: 2 })), settings, morning);
		expect(b.uv.from).toBeNull();
		expect(b.uv.advice).toMatch(/don't need sunscreen/);
		expect(b.outfit.join(' ')).not.toMatch(/sunglasses/);
	});

	it('keeps UV advice independent of commute times', () => {
		const late = forecast((h) => ({ uv: h >= 10 && h <= 18 ? 6 : 1 }));
		const b = buildBriefing(late, settings, morning);
		expect(b.uv.advice).toMatch(/^UV will reach 3 at about /);
		expect(b.uv.advice).not.toMatch(/leave|home|commute/);
	});

	it('suggests layers when a cool morning warms up', () => {
		const b = buildBriefing(summer, settings, morning);
		expect(b.leave.temp).toBe(Math.round(16 + 10 * Math.sin((3 / 18) * Math.PI)));
		expect(b.outfit[0]).toMatch(/^Wear .+ over .+/);
	});

	it('recommends an umbrella when rain is likely during the workday', () => {
		const wet = forecast((h) => ({ rain: h === 16 ? 70 : 10, rainMm: h === 16 ? 1 : 0 }));
		expect(buildBriefing(wet, settings, morning).outfit.join(' ')).toMatch(/Bring an umbrella/);
		const dryCommute = forecast((h) => ({ rain: h === 3 ? 90 : 0 }));
		const overnight = buildBriefing(dryCommute, settings, morning);
		expect(overnight.rainSummary).toContain('You probably won’t need an umbrella.');
		expect(overnight.spoken).not.toContain('umbrella');
	});

	it('writes a short notification', () => {
		const b = buildBriefing(summer, settings, morning);
		expect(b.notification.title).toMatch(/^Today: \d+–\d+°, mostly clear$/);
		expect(b.notification.body).toContain('UV reaches 3 at about 7:15am.');
		expect(b.notification.body).not.toMatch(/when you leave|feels|clothes/);
		expect(b.notification.body.length).toBeLessThan(180);
	});

	it('produces speakable text without degree symbols', () => {
		const b = buildBriefing(summer, settings, morning);
		expect(b.spoken).toContain('Sydney today.');
		expect(b.spoken).toContain(`${b.leave.feels} degrees when you leave`);
		expect(b.spoken).toContain(`${b.lunch.feels} at lunch`);
		expect(b.spoken).toContain(`${b.home.feels} heading home`);
		expect(b.spoken).toContain('UV peaks at 11');
		expect(b.spoken).not.toContain('°');
		expect(b.hours[0].time).toBe('2026-11-24T06:00');
		expect(b.hours.at(-1)!.time).toBe('2026-11-24T21:00');
	});
});

describe('seven-day forecast cards', () => {
	const weekForecast: Forecast = {
		utcOffsetSeconds: AEDT,
		hours: Array.from({ length: 7 * 24 }, (_, index) => {
			const date = new Date(Date.UTC(2026, 10, 24 + Math.floor(index / 24))).toISOString().slice(0, 10);
			return { time: `${date}T${String(index % 24).padStart(2, '0')}:00`, temp: 20 + Math.floor(index / 24), feels: 20, uv: 0, uvCloud: 0, rain: 0, rainMm: 0, wind: 0, code: 0 };
		})
	};
	it('starts with today even after heading home, then supplies seven distinct dates', () => {
		const week = buildWeek(weekForecast, settings, new Date('2026-11-24T08:00:00Z'));
		expect(week).toHaveLength(7);
		expect(week[0].dayLabel).toBe('Today');
		expect(week[0].date).toBe('2026-11-24');
		expect(week[1].dayLabel).toBe('Tomorrow');
		expect(week[6].date).toBe('2026-11-30');
		expect(week.map((day) => day.min)).toEqual([20,21,22,23,24,25,26]);
	});
	it('uses only the selected date in charts and speech', () => {
		const week = buildWeek(weekForecast, settings, morning);
		for (const day of week) {
			expect(day.hours.every((hour) => hour.time.startsWith(day.date))).toBe(true);
			expect(day.spoken).toContain(day.dayLabel === 'Today' ? 'today.' : day.dayLabel === 'Tomorrow' ? 'tomorrow.' : day.dayLabel);
		}
		expect(week[2].spoken).toMatch(/^Sydney on Thursday/);
	});
});

describe('forecast planner', () => {
	it('uses noon by default and interpolates a custom lunch time', () => {
		const data = forecast(h => ({ feels: h * 2 }));
		expect(buildBriefing(data, settings, morning).lunch.feels).toBe(24);
		const custom = buildBriefing(data, { ...settings, lunch: '13:30' }, morning);
		expect(custom.lunch).toMatchObject({ label: '1:30pm', feels: 27 });
	});

	it('highlights storms and a late temperature drop even on a mostly clear day', () => {
		const data = forecast(h => ({ feels: h < 16 ? 28 : 14, code: h === 16 ? 95 : 0 }));
		const { plan, rainSummary } = buildBriefing(data, settings, morning);
		expect(rainSummary).toContain('Bring an umbrella. Storms are possible around 4pm.');
		expect(plan.headline).toContain('Storms possible around 4pm');
		expect(plan.change).toContain('14° heading home');
		expect(plan.pack).toEqual(['Jacket', 'Umbrella']);
		expect(plan.clothing).toContain('jacket for the trip home');
		expect(plan.umbrella).toBe('Bring an umbrella.');
	});

	it.each([[5, 'warm coat'], [15, 'jacket'], [20, 'light shirt'], [29, 'breathable clothes']] as const)(
		'suggests clothing when it feels like %i degrees', (feels, clothing) => {
			const day = buildBriefing(forecast(() => ({ feels })), settings, morning);
			expect(day.plan.clothing).toContain(clothing);
		}
	);

	it('uses the preceding hour for showers in the headline and speech', () => {
		const data = forecast(h => h === 18 ? { rain: 80, rainMm: 1, code: 61 } : {});
		const day = buildBriefing(data, settings, morning);
		expect(day.plan.headline).toBe('Rain likely 5pm–6pm');
		expect(day.plan.umbrella).toBe('Bring an umbrella.');
		expect(day.spoken).toContain('Rain likely 5 pm to 6 pm.');
		expect(day.spoken).toContain('Pack an umbrella.');
	});

	it('suggests a backup umbrella for uncertain showers', () => {
		const data = forecast(h => h === 13 ? { rain: 40 } : {});
		expect(buildBriefing(data, settings, morning).plan.umbrella).toContain('just in case');
	});

	it('keeps a mild dry day brief and avoids packing advice for overnight rain', () => {
		const data = forecast(h => h === 2 ? { rain: 95, rainMm: 4 } : {});
		expect(buildBriefing(data, settings, morning).plan).toMatchObject({ headline: 'Clear', pack: [], umbrella: 'You probably won’t need an umbrella.' });
	});
});
