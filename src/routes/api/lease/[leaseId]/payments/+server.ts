import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { formatCents } from '$lib/paymentTypes';
import { getAdminUserDataOrError, getUserIdOrError } from '$lib/server/authHelpers';
import {
	isManualPaymentId,
	previewManualPayment,
	recordManualPayment
} from '$lib/server/manualPayments';

/**
 * Records a payment made outside the app (admins only). `paymentId` is made by the form, so sending
 * the same submission again changes nothing; `expected` is the token of the split the admin was
 * shown, and a 409 with a new preview means it no longer holds.
 */
export const POST: RequestHandler = async ({ params, locals, request }) => {
	const userId = getUserIdOrError(locals.userID);
	await getAdminUserDataOrError(userId);

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') throw error(400, 'Send the payment as JSON');
	if (!isManualPaymentId(body.paymentId)) throw error(400, 'The payment needs an id');

	const result = await recordManualPayment(params.leaseId, body.paymentId, body, userId);
	switch (result.kind) {
		case 'missing-lease':
			throw error(404, 'Lease not found');
		case 'invalid':
			return json({ errors: result.errors }, { status: 400 });
		case 'changed':
			return json({ preview: await previewManualPayment(params.leaseId, body) }, { status: 409 });
		case 'already-recorded':
			throw error(
				409,
				`This form already recorded a payment of ${formatCents(result.amountCents)}. Close it and check the lease's payments; void that one if it was wrong.`
			);
		case 'recorded':
			return json({ amountCents: result.amountCents, emailFailures: result.emailFailures });
	}
};
