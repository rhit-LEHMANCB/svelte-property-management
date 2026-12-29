import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { getAdminUserDataOrError, getUserIdOrError } from '$lib/server/authHelpers';
import { previewManualPayment } from '$lib/server/manualPayments';

/**
 * What recording a payment would do, for the form as filled in so far (admins only). Saves nothing;
 * problems with the fields come back in `errors`, with status 200.
 */
export const POST: RequestHandler = async ({ params, locals, request }) => {
	const userId = getUserIdOrError(locals.userID);
	await getAdminUserDataOrError(userId);

	const body = await request.json().catch(() => null);
	if (!body || typeof body !== 'object') throw error(400, 'Send the payment as JSON');

	const preview = await previewManualPayment(params.leaseId, body);
	if (!preview) throw error(404, 'Lease not found');
	return json(preview);
};
