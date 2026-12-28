import type { PageServerLoad } from './$types';
import { getUserIdOrError } from '$lib/server/authHelpers';
import { businessToday } from '$lib/server/leaseDates';
import { tenantPaymentHistory } from '$lib/server/paymentHistory';
import { tenantLeaseSummaries } from '$lib/server/tenantSummary';

export const load = (async (event) => {
	const uid = getUserIdOrError(event.locals.userID);

	const { userLeases = [] } = await event.parent();
	const today = businessToday();

	const [summaries, histories] = await Promise.all([
		tenantLeaseSummaries(uid, userLeases, today),
		// Every lease the tenant is on, ended ones included.
		Promise.all(
			userLeases.map(async ({ id, address, startDate, endDate }) => ({
				leaseId: id,
				address,
				startDate,
				endDate,
				payments: await tenantPaymentHistory(id)
			}))
		)
	]);
	const leases = summaries.filter((lease) => lease.status !== 'ended' || lease.balanceCents > 0);

	// Current and upcoming leases are listed even with nothing owed, so autopay can be set up before
	// move-in; an ended lease only while it owes money. With nothing to list, the page says so.
	return { leases, histories };
}) satisfies PageServerLoad;
