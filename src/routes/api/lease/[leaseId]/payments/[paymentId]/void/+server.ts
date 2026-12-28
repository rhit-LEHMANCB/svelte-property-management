import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAdminUserDataOrError, getUserIdOrError } from '$lib/server/authHelpers';
import { voidManualPayment } from '$lib/server/manualPayments';

/** Voids a payment an admin recorded (admins only): `{ reason, sendEmail }`. */
export const POST: RequestHandler = async ({ params, locals, request }) => {
	const userId = getUserIdOrError(locals.userID);
	await getAdminUserDataOrError(userId);

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') throw error(400, 'Send the reason as JSON');

	const result = await voidManualPayment(params.leaseId, params.paymentId, body, userId);
	switch (result.kind) {
		case 'missing':
			throw error(404, 'Payment not found');
		case 'already-void':
			throw error(409, 'This payment is already void.');
		case 'invalid':
			return json({ errors: result.errors }, { status: 400 });
		case 'voided':
			return json({ emailFailures: result.emailFailures });
	}
};
