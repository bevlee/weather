// Web Push: subscription store, VAPID keys and the morning scheduler.
// PostgreSQL advisory locks coordinate overlapping pods during deployments.
import * as webpush from 'web-push';
import { buildBriefing, parseClock, type Settings } from '#lib/briefing.ts';
import { getForecast } from '#lib/server/openmeteo.ts';
import { pool, checkStorage } from '#lib/server/storage.ts';

const MAX_SUBSCRIPTIONS = 20;
/** Don't send a missed briefing more than this long after its time (e.g. after a restart). */
const LATE_WINDOW_MINUTES = 90;

export interface StoredSubscription {
	subscription: webpush.PushSubscription;
	settings: Settings;
	/** IANA timezone of the device, e.g. "Australia/Sydney". */
	tz: string;
	/** Local date (YYYY-MM-DD) the last scheduled briefing was sent. */
	lastSent?: string;
	createdAt: string;
}

// ---------- storage ----------

type SubscriptionRow = {
	subscription: StoredSubscription['subscription'];
	settings: Settings;
	tz: string;
	last_sent: string | null;
	created_at: Date;
};

async function withStore<T>(fn: (subs: StoredSubscription[]) => Promise<T> | T): Promise<T> {
	await checkStorage();
	const client = await pool.connect();
	try {
		await client.query('BEGIN');
		await client.query('SELECT pg_advisory_xact_lock(739421, 1)');
		const result = await client.query<SubscriptionRow>('SELECT subscription, settings, tz, last_sent, created_at FROM push_subscriptions');
		const subs: StoredSubscription[] = result.rows.map((row) => ({
			subscription: row.subscription, settings: row.settings, tz: row.tz,
			lastSent: row.last_sent ?? undefined, createdAt: row.created_at.toISOString()
		}));
		const before = new Map(subs.map((entry) => [entry.subscription.endpoint, JSON.stringify(entry)]));
		const value = await fn(subs);
		for (const entry of subs) {
			const endpoint = entry.subscription.endpoint;
			if (before.get(endpoint) !== JSON.stringify(entry)) {
				await client.query(`INSERT INTO push_subscriptions (endpoint, subscription, settings, tz, last_sent, created_at)
					VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (endpoint) DO UPDATE SET
					subscription=EXCLUDED.subscription, settings=EXCLUDED.settings, tz=EXCLUDED.tz, last_sent=EXCLUDED.last_sent`,
					[endpoint, entry.subscription, entry.settings, entry.tz, entry.lastSent ?? null, entry.createdAt]);
			}
			before.delete(endpoint);
		}
		for (const endpoint of before.keys()) await client.query('DELETE FROM push_subscriptions WHERE endpoint=$1', [endpoint]);
		await client.query('COMMIT');
		return value;
	} catch (error) {
		await client.query('ROLLBACK');
		throw error;
	} finally { client.release(); }
}

export function saveSubscription(entry: Omit<StoredSubscription, 'createdAt'>) {
	return withStore((subs) => {
		const i = subs.findIndex((s) => s.subscription.endpoint === entry.subscription.endpoint);
		if (i >= 0) {
			subs[i] = { ...subs[i], ...entry };
			return;
		}
		if (subs.length >= MAX_SUBSCRIPTIONS) throw new Error('Too many subscriptions');
		subs.push({ ...entry, createdAt: new Date().toISOString() });
	});
}

export function removeSubscription(endpoint: string) {
	return withStore((subs) => {
		const i = subs.findIndex((s) => s.subscription.endpoint === endpoint);
		if (i >= 0) subs.splice(i, 1);
	});
}

/** Keep a subscription's copy of the settings in sync when they're saved in the app. */
export function updateSubscriptionSettings(endpoint: string, settings: Settings) {
	return withStore((subs) => {
		const s = subs.find((s) => s.subscription.endpoint === endpoint);
		if (s) s.settings = settings;
	});
}

export function findSubscription(endpoint: string) {
	return withStore((subs) => subs.find((s) => s.subscription.endpoint === endpoint));
}

// ---------- VAPID ----------

/** Stable VAPID keys are supplied by a Kubernetes Secret. */
export async function getVapidKeys() {
	const publicKey = process.env.VAPID_PUBLIC_KEY;
	const privateKey = process.env.VAPID_PRIVATE_KEY;
	if (!publicKey || !privateKey) throw new Error('VAPID keys are not configured');
	return { publicKey, privateKey };
}

// ---------- sending ----------

export async function sendBriefing(entry: StoredSubscription, now = new Date()) {
	const { publicKey, privateKey } = await getVapidKeys();
	const forecast = await getForecast(entry.settings.lat, entry.settings.lon);
	const briefing = buildBriefing(forecast, entry.settings, now);
	const payload = JSON.stringify({
		title: briefing.notification.title,
		body: briefing.notification.body,
		url: '/?play=1',
		tag: `briefing-${briefing.date}`
	});
	try {
		await webpush.sendNotification(entry.subscription, payload, {
			TTL: 60 * 60,
			urgency: 'high',
			vapidDetails: {
				subject: process.env.VAPID_SUBJECT ?? 'mailto:noreply@example.com',
				publicKey,
				privateKey
			}
		});
	} catch (e) {
		const status = e instanceof Error && 'statusCode' in e ? e.statusCode : undefined;
		if (status === 404 || status === 410) {
			// The browser unsubscribed or the app was removed from the home screen.
			await removeSubscription(entry.subscription.endpoint);
			console.log('[push] removed expired subscription');
			return;
		}
		throw e;
	}
}

/** Local date and fractional hour in an IANA timezone. */
export function localClock(tz: string, now: Date): { date: string; hour: number } {
	const parts = Object.fromEntries(
		new Intl.DateTimeFormat('en-CA', {
			timeZone: tz,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit',
			hour: '2-digit',
			minute: '2-digit',
			hourCycle: 'h23'
		})
			.formatToParts(now)
			.map((p) => [p.type, p.value])
	);
	return { date: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) + Number(parts.minute) / 60 };
}

/** Is a scheduled briefing due for this subscription right now? */
export function isDue(entry: Pick<StoredSubscription, 'tz' | 'lastSent' | 'settings'>, now: Date): string | null {
	const { date, hour } = localClock(entry.tz, now);
	const at = parseClock(entry.settings.notifyAt);
	if (entry.lastSent === date) return null;
	if (hour < at || hour > at + LATE_WINDOW_MINUTES / 60) return null;
	return date;
}

async function tickLocked(now: Date) {
	const subs = await withStore((subs) => subs.map((s) => ({ ...s })));
	for (const entry of subs) {
		const date = isDue(entry, now);
		if (!date) continue;
		try {
			await sendBriefing(entry, now);
			await withStore((all) => {
				const s = all.find((s) => s.subscription.endpoint === entry.subscription.endpoint);
				if (s) s.lastSent = date;
			});
		} catch (e) {
			console.error('[push] failed to send briefing', e);
		}
	}
}

export async function tick(now = new Date()) {
	await checkStorage();
	const client = await pool.connect();
	let locked = false;
	try {
		const result = await client.query<{ locked: boolean }>('SELECT pg_try_advisory_lock(739421, 2) AS locked');
		locked = result.rows[0].locked;
		if (locked) await tickLocked(now);
	} finally {
		if (locked) await client.query('SELECT pg_advisory_unlock(739421, 2)');
		client.release();
	}
}

let timer: ReturnType<typeof setInterval> | null = null;
let ticking = false;
async function runTick() {
	if (ticking) return;
	ticking = true;
	try {
		await tick();
	} catch (error) {
		console.error('[push] scheduler failed', error);
	} finally {
		ticking = false;
	}
}
export function startScheduler() {
	if (timer) return;
	timer = setInterval(() => void runTick(), 60_000);
	void runTick();
	console.log('[push] scheduler started');
}
