import { expect, it } from 'vitest';
import { rainAdvice } from './rain';
import type { HourPoint } from './briefing';
function day(changes: (hour: number) => Partial<HourPoint>): HourPoint[] {
	return Array.from({ length: 24 }, (_, hour) => ({ time: `2026-11-24T${String(hour).padStart(2, '0')}:00`, temp: 20, feels: 20, uv: 0, uvCloud: 0, rain: 0, rainMm: 0, wind: 0, code: 0, ...changes(hour) }));
}
it('recommends an umbrella for likely rain with meaningful amounts and preceding-hour timing', () => {
	expect(rainAdvice(day((h) => h >= 15 && h <= 17 ? { rain: 80, rainMm: 1 } : {})).summary).toBe('Bring an umbrella. Rain is most likely around 2pm–5pm. Timing may shift.');
});
it('uses cautious advice for tiny amounts or low-probability heavy rain', () => {
	expect(rainAdvice(day(() => ({ rain: 80, rainMm: 0.01 }))).recommendation).toContain('just in case');
	expect(rainAdvice(day(() => ({ rain: 20, rainMm: 2 }))).recommendation).toContain('just in case');
});
it('does not recommend an umbrella solely for overnight rain', () => {
	expect(rainAdvice(day((h) => h === 3 ? { rain: 90, rainMm: 4 } : {})).summary).toBe('You probably won’t need an umbrella. Little rain is expected during the day. Rain is possible overnight.');
});
it('treats missing amounts as uncertain and keeps separate shower windows', () => {
	expect(rainAdvice(day(() => ({ rainMm: null }))).recommendation).toContain('just in case');
	expect(rainAdvice(day((h) => h === 9 || h === 18 ? { rain: 50, rainMm: 0.2 } : {})).summary).toContain('8am–9am, 5pm–6pm');
});

it('uses broad language for widespread rain rather than a misleading all-day window', () => {
	const summary = rainAdvice(day(() => ({ rain: 80, rainMm: 1 }))).summary;
	expect(summary).toContain('Rain is likely throughout the day.');
	expect(summary).not.toContain('7am–9pm');
});
it('highlights meaningful rain windows instead of trace-rain hours', () => {
	const summary = rainAdvice(day((h) => ({ rain: 60, rainMm: h >= 15 && h <= 17 ? 1 : 0.01 }))).summary;
	expect(summary).toContain('Showers are possible throughout the day. Rain is most likely around 2pm–5pm.');
});
