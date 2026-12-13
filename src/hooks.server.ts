import { building } from '$app/env';
import { startScheduler } from '#lib/server/push.ts';

export const init = () => {
	if (!building && process.env.PUSH_SCHEDULER !== 'off') startScheduler();
};

import { version } from '$app/env';
import type { Handle, HandleServerError } from '@sveltejs/kit/hooks';

export const handle: Handle = async ({ event, resolve }) => {
	const requestId = crypto.randomUUID();
	event.locals.requestId = requestId;
	const response = await resolve(event);
	response.headers.set('x-request-id', requestId);
	response.headers.set('x-weather-build', version);
	if (response.status >= 500) {
		console.error(JSON.stringify({ event: 'http-error', requestId, build: version, method: event.request.method, path: event.url.pathname, status: response.status }));
	}
	return response;
};

export const handleError: HandleServerError = ({ error, kind, event }) => {
	const reference = event.locals.requestId ?? crypto.randomUUID();
	console.error(JSON.stringify({ event: 'server-error', reference, build: version, kind, path: event.url.pathname, errorType: error instanceof Error ? error.name : 'unknown', frames: error instanceof Error ? error.stack?.split('\n').slice(1, 7).map((line) => line.replace(/\?[^\s)]+/g, '')) : undefined }));
	return { message: `Could not complete the request. Reference: ${reference}` };
};
