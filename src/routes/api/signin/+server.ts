import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { setSessionCookie } from '$lib/server/session';

export const POST: RequestHandler = async ({ request, cookies }) => {
	const body = await request.json().catch(() => null);
	const idToken: unknown = body?.idToken;
	// Same answer as for a token that does not verify.
	if (typeof idToken !== 'string' || !idToken) throw error(401, 'Invalid ID token');

	await setSessionCookie(cookies, idToken);

	return json({ status: 'signedIn' });
};

export const DELETE: RequestHandler = async ({ cookies }) => {
	cookies.delete('__session', { path: '/' });
	return json({ status: 'signedOut' });
};
