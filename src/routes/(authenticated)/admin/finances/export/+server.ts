import { error } from '@sveltejs/kit';
import { getAdminUserDataOrError, getUserIdOrError } from '$lib/server/authHelpers';
import { DEFAULT_RANGE, financeCsv, loadFinanceReport } from '$lib/server/finances';
import type { RequestHandler } from './$types';

/** The finances page's monthly totals as a CSV. Layouts do not guard endpoints, so this one does. */
export const GET: RequestHandler = async ({ locals, url }) => {
	await getAdminUserDataOrError(getUserIdOrError(locals.userID));
	const report = await loadFinanceReport(url.searchParams.get('range'));
	// A file is kept and passed on without the page's warning, so it is all or nothing.
	if (report.unreadableLeases > 0) {
		throw error(
			503,
			`The CSV was not made because ${report.unreadableLeases === 1 ? '1 lease' : `${report.unreadableLeases} leases`} could not be read.`
		);
	}
	const name = report.range === DEFAULT_RANGE ? 'last-12-months' : report.range;
	return new Response(financeCsv(report), {
		headers: {
			'content-type': 'text/csv; charset=utf-8',
			'content-disposition': `attachment; filename="finances-${name}.csv"`,
			'cache-control': 'private, no-store'
		}
	});
};
