import { adminAuth } from '$lib/server/admin';
import { redirect, type Handle } from '@sveltejs/kit';

export const handle = (async ({ event, resolve }) => {
	const sessionCookie = event.cookies.get('__session');

	event.locals.userID = null;

	try {
		const decodedClaims = await adminAuth.verifySessionCookie(sessionCookie ?? '');
		event.locals.userID = decodedClaims.uid;
	} catch {
		if (isAuthenticationRequired(event.url.pathname)) {
			throw redirect(303, '/signin');
		}
	}

	const response = await resolve(event);
	// Firebase Hosting keeps a 404 without this header in its shared cache for 10 minutes and serves it
	// to anyone who asks for the same address, with the details of the user it was made for.
	if (!response.headers.has('cache-control')) {
		response.headers.set('cache-control', 'private, no-cache');
	}
	return response;
}) satisfies Handle;

const PUBLIC_PAGES = new Set(['/signin', '/forgot', '/reset']);

function isAuthenticationRequired(pathname: string) {
	return !PUBLIC_PAGES.has(pathname) && !pathname.startsWith('/api');
}
