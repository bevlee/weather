import type { RequestHandler } from './$types';

// Bound unauthenticated diagnostics per process; never persist device data.
let windowStart = 0;
let reports = 0;
export const POST: RequestHandler = async ({ request, url }) => {
	if (request.headers.get('origin') !== url.origin) return new Response(null, { status: 403 });
	if (Number(request.headers.get('content-length') ?? 0) > 2048) return new Response(null, { status: 413 });
	const reader = request.body?.getReader();
	if (!reader) return new Response(null, { status: 400 });
	let raw = '';
	let size = 0;
	const decoder = new TextDecoder();
	for (;;) {
		const chunk = await reader.read();
		if (chunk.done) break;
		size += chunk.value.byteLength;
		if (size > 2048) { await reader.cancel(); return new Response(null, { status: 413 }); }
		raw += decoder.decode(chunk.value, { stream: true });
	}
	raw += decoder.decode();
	let data: unknown;
	try { data = JSON.parse(raw); } catch { return new Response(null, { status: 400 }); }
	if (!data || typeof data !== 'object' || !('reference' in data) || typeof data.reference !== 'string' || !/^[a-f0-9-]{36}$/.test(data.reference)
		|| !('build' in data) || typeof data.build !== 'string' || !/^[\w.-]{1,80}$/.test(data.build)
		|| !('category' in data) || (data.category !== 'asset-load' && data.category !== 'runtime')
		|| !('path' in data) || typeof data.path !== 'string' || !/^\/[\w/.-]{0,160}$/.test(data.path)) return new Response(null, { status: 400 });
	const frames = 'frames' in data ? data.frames : [];
	if (!Array.isArray(frames) || frames.length > 6 || !frames.every((frame) => typeof frame === 'string' && /^\/_app\/immutable\/[\w./-]+\.js:\d+:\d+$/.test(frame) && frame.length < 240)) return new Response(null, { status: 400 });
	if (Date.now() - windowStart > 60000) { windowStart = Date.now(); reports = 0; }
	if (++reports > 30) return new Response(null, { status: 429 });
	console.error(JSON.stringify({ event: 'client-error', reference: data.reference, build: data.build, category: data.category, path: data.path, frames }));
	return new Response(null, { status: 204, headers: { 'cache-control': 'no-store' } });
};
