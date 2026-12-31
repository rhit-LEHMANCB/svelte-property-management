import type { PageServerLoad } from './$types';
import { getAdminUserDataOrError, getUserIdOrError } from '$lib/server/authHelpers';
import { allRequests } from '$lib/server/maintenance';

export const load = (async (event) => {
	const userId = getUserIdOrError(event.locals.userID);

	await getAdminUserDataOrError(userId);

	const [openMaintenanceRequests, closedMaintenanceRequests] = await Promise.all([
		allRequests('Open'),
		allRequests('Closed')
	]);
	return { closedMaintenanceRequests, openMaintenanceRequests };
}) satisfies PageServerLoad;
