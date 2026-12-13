import { expect, it } from 'vitest';
import { pool, checkStorage } from './storage';
import { saveSubscription, findSubscription, updateSubscriptionSettings, removeSubscription } from './push';

it.skipIf(!process.env.TEST_DATABASE_URL)('persists and updates subscriptions across concurrent database writes', async () => {
	if (process.env.DATABASE_URL !== process.env.TEST_DATABASE_URL) throw new Error('Use an isolated test database');
	await checkStorage();
	const prefix = `https://test.invalid/${crypto.randomUUID()}/`;
	const settings = { lat: -33.87, lon: 151.21, place: 'Sydney', leave: '08:00', home: '17:30', notifyAt: '07:00' };
	try {
		await Promise.all(['a', 'b'].map((id) => saveSubscription({ subscription: { endpoint: prefix + id, keys: { p256dh: 'test', auth: 'test' } }, settings, tz: 'Australia/Sydney' })));
		expect((await findSubscription(prefix + 'a'))?.settings.place).toBe('Sydney');
		expect((await findSubscription(prefix + 'b'))?.settings.notifyAt).toBe('07:00');
		await updateSubscriptionSettings(prefix + 'a', { ...settings, place: 'Canberra' });
		expect((await findSubscription(prefix + 'a'))?.settings.place).toBe('Canberra');
		await removeSubscription(prefix + 'a');
		expect(await findSubscription(prefix + 'a')).toBeUndefined();
		expect(await findSubscription(prefix + 'b')).toBeDefined();
	} finally {
		await pool.query('DELETE FROM push_subscriptions WHERE endpoint LIKE $1', [prefix + '%']);
		await pool.end();
	}
});
