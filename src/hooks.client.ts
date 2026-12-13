import { version } from '$app/env';
import type { HandleClientError } from '@sveltejs/kit/hooks';

export const handleError: HandleClientError = async ({ error, kind, event }) => {
	if (kind !== 'unknown') return;
	const message = error instanceof Error ? error.message : '';
	const assetFailure = /dynamically imported module|Importing a module script failed|Unable to preload CSS|error loading dynamically imported/i.test(message);
	const reference = crypto.randomUUID();
	// Never include cookies, search parameters, location or raw error text in reports.
	void fetch('/api/client-errors', {
		method: 'POST', keepalive: true,
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ reference, build: version, category: assetFailure ? 'asset-load' : 'runtime', path: event.url.pathname, frames: error instanceof Error ? (error.stack?.match(/\/_app\/immutable\/[\w./-]+\.js:\d+:\d+/g) ?? []).slice(0, 6) : [] })
	}).catch(() => {});
	if (assetFailure) {
		try {
			const response = await fetch('/_app/version.json', { cache: 'no-store' });
			const current: unknown = response.ok ? await response.json() : null;
			if (current && typeof current === 'object' && 'version' in current && typeof current.version === 'string' && current.version !== version) {
				const key = `wr-recovered-${version}`;
				if (!sessionStorage.getItem(key)) {
					sessionStorage.setItem(key, '1');
					location.reload();
					// Hold the error screen until the new document replaces it.
					await new Promise<void>(() => {});
				}
			}
		} catch { /* Keep the normal error response when offline or storage is unavailable. */ }
	}
	return { message: `Could not open the app. Please reload. Reference: ${reference}` };
};
