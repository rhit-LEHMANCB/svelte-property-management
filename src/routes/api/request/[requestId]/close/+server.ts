import { adminDB } from '$lib/server/admin';
import { error, json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { FieldValue, type DocumentData } from 'firebase-admin/firestore';
import { getAdminUserDataOrError, getUserIdOrError } from '$lib/server/authHelpers';
import { emailRequestClosed } from '$lib/server/maintenance';

export const POST: RequestHandler = async ({ locals, params, request }) => {
	const userId = getUserIdOrError(locals.userID);

	await getAdminUserDataOrError(userId);

	const body = await request.json();
	const workDone = typeof body?.workDone === 'string' ? body.workDone.trim() : '';

	if (!workDone) {
		throw error(400, 'Please provide work done.');
	}

	const ref = adminDB.collection('maintenance').doc(params.requestId);
	let before: DocumentData | undefined;
	try {
		// Read and closed in one step, so of two admins closing it at once only the first one counts.
		before = await adminDB.runTransaction(async (tx) => {
			const data = (await tx.get(ref)).data();
			if (data?.status === 'Open') {
				tx.update(ref, { status: 'Closed', dateClosed: FieldValue.serverTimestamp(), workDone });
			}
			return data;
		});
	} catch (err) {
		console.log(err instanceof Error ? err.message : err);
		throw error(500, 'The request could not be closed. Please try again.');
	}
	if (!before) throw error(404, 'This request no longer exists.');
	if (before.status !== 'Open') throw error(409, 'This request is already closed.');

	const emailed = await emailRequestClosed(params.requestId, before, workDone);
	return json({ status: 'Request Closed', emailFailed: !emailed });
};
