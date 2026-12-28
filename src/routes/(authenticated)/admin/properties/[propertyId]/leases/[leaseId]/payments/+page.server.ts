import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';
import { adminDB } from '$lib/server/admin';
import { getAdminUserDataOrError, getUserIdOrError } from '$lib/server/authHelpers';
import { loadLeaseLedger } from '$lib/server/balance';
import type { LeaseDoc } from '$lib/server/leaseDates';
import { leaseBilling, propertyAddress, summarizeLease } from '$lib/server/leases';
import { adminPaymentHistory } from '$lib/server/paymentHistory';

export const load = (async ({ locals, params }) => {
	const userId = getUserIdOrError(locals.userID);
	await getAdminUserDataOrError(userId);

	const [propertySnap, leaseSnap] = await Promise.all([
		adminDB.collection('properties').doc(params.propertyId).get(),
		adminDB.collection('leases').doc(params.leaseId).get()
	]);
	const property = propertySnap.data();
	const lease = leaseSnap.data() as LeaseDoc | undefined;
	if (!property) throw error(404, 'Property not found');
	if (!lease || lease.propertyId !== params.propertyId) throw error(404, 'Lease not found');

	const [summary, ledger, payments] = await Promise.all([
		summarizeLease(leaseSnap.id, lease),
		loadLeaseLedger(leaseSnap.id, lease),
		adminPaymentHistory(leaseSnap.id, lease)
	]);
	return {
		property: { id: params.propertyId, title: property.title, address: propertyAddress(property) },
		lease: summary,
		billing: leaseBilling(ledger),
		payments
	};
}) satisfies PageServerLoad;
