import { describe, expect, it } from 'vitest';
import { isDue, localClock } from './push';
import type { Settings } from '../briefing';

const settings: Settings = { lat: -33.87, lon: 151.21, place: 'Sydney', leave: '08:00', home: '17:30', notifyAt: '07:00' };
const entry = { settings, tz: 'Australia/Sydney' };

describe('morning notification schedule', () => {
	it('sends at the device local time, only once per local date', () => {
		expect(isDue(entry, new Date('2026-11-23T19:59:00Z'))).toBeNull();
		expect(isDue(entry, new Date('2026-11-23T20:00:00Z'))).toBe('2026-11-24');
		expect(isDue({ ...entry, lastSent: '2026-11-24' }, new Date('2026-11-23T20:01:00Z'))).toBeNull();
	});
	it('catches up after a short outage but skips stale notifications', () => {
		expect(isDue(entry, new Date('2026-11-23T21:00:00Z'))).toBe('2026-11-24');
		expect(isDue(entry, new Date('2026-11-23T22:00:00Z'))).toBeNull();
	});
	it('accounts for daylight saving and local midnight', () => {
		expect(localClock(entry.tz, new Date('2026-06-23T21:00:00Z'))).toEqual({ date: '2026-06-24', hour: 7 });
		expect(localClock(entry.tz, new Date('2026-11-23T13:00:00Z'))).toEqual({ date: '2026-11-24', hour: 0 });
	});
});
