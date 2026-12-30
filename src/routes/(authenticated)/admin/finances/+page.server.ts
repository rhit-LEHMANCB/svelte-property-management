import { getAdminUserDataOrError, getUserIdOrError } from '$lib/server/authHelpers';
import { loadFinanceReport } from '$lib/server/finances';
import type { PageServerLoad } from './$types';

export const load = (async ({ locals, url, setHeaders }) => {
	await getAdminUserDataOrError(getUserIdOrError(locals.userID));
	setHeaders({ 'cache-control': 'private, no-store' });
	return { report: await loadFinanceReport(url.searchParams.get('range')) };
}) satisfies PageServerLoad;
