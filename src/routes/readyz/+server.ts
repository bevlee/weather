import { checkStorage } from '#lib/server/storage.ts';
import { getVapidKeys } from '#lib/server/push.ts';

export async function GET() {
	try {
		await checkStorage();
		await getVapidKeys();
		return new Response('ready', { headers: { 'Cache-Control': 'no-store' } });
	} catch {
		return new Response('not ready', { status: 503, headers: { 'Cache-Control': 'no-store' } });
	}
}
