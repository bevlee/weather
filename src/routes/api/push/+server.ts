import { error, json } from '@sveltejs/kit';
import { findSubscription, getVapidKeys, removeSubscription, saveSubscription, sendBriefing } from '#lib/server/push.ts';
import { readSettings } from '#lib/server/settings.ts';
import type { RequestHandler } from './$types';

const PUSH_COOKIE = 'wr-push';

/** GET /api/push -> the VAPID public key the browser subscribes with. */
export const GET: RequestHandler = async () => {
	const { publicKey } = await getVapidKeys();
	return json({ publicKey });
};

/**
 * POST /api/push { action: 'subscribe', subscription, tz }
 *                { action: 'unsubscribe', endpoint }
 *                { action: 'test' }
 */
export const POST: RequestHandler = async ({ request, cookies }) => {
	const body = await request.json().catch(() => null);
	if (!body || typeof body.action !== 'string') error(400, 'Bad request');

	if (body.action === 'subscribe') {
		const sub = body.subscription;
		if (typeof sub?.endpoint !== 'string' || !sub.endpoint.startsWith('https://') || !sub.keys?.p256dh || !sub.keys?.auth) {
			error(400, 'Invalid subscription');
		}
		const tz = typeof body.tz === 'string' && isTimeZone(body.tz) ? body.tz : 'Australia/Sydney';
		try {
			await saveSubscription({
				subscription: { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } },
				settings: readSettings(cookies),
				tz
			});
		} catch {
			error(429, 'Too many subscriptions');
		}
		cookies.set(PUSH_COOKIE, sub.endpoint, { path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 24 * 400 });
		return json({ ok: true });
	}

	if (body.action === 'unsubscribe') {
		const endpoint = cookies.get(PUSH_COOKIE) ?? body.endpoint;
		if (typeof endpoint === 'string') await removeSubscription(endpoint);
		cookies.delete(PUSH_COOKIE, { path: '/' });
		return json({ ok: true });
	}

	if (body.action === 'test') {
		const endpoint = cookies.get(PUSH_COOKIE);
		const entry = endpoint ? await findSubscription(endpoint) : undefined;
		if (!entry) error(404, 'Not subscribed');
		try {
			await sendBriefing({ ...entry, settings: readSettings(cookies) });
		} catch (e) {
			console.error('[push] test failed', e);
			error(502, 'Push service rejected the notification');
		}
		return json({ ok: true });
	}

	error(400, 'Unknown action');
};

function isTimeZone(tz: string) {
	try {
		new Intl.DateTimeFormat('en', { timeZone: tz });
		return true;
	} catch {
		return false;
	}
}
