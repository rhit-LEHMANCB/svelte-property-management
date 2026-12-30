import type { DocumentData, Timestamp } from 'firebase-admin/firestore';
import { PUBLIC_FRONTEND_URL } from '$env/static/public';
import { adminLabels } from '$lib/tenantName';
import type { MaintenanceRequest } from '../../app';
import { adminDB } from './admin';
import { adminEmails } from './adminEmails';
import { dayOf } from './billing';
import { sendEmail } from './email';
import { renderMaintenanceClosedEmail, renderMaintenanceRequestEmail } from './email-templates';

type Status = 'Open' | 'Closed';
type LeaseDates = { propertyId: string; startDate: string };

/**
 * The fields pages get, named one by one so nothing else stored on a request reaches a browser (the
 * submitter's user id, for one).
 */
function toRequest(id: string, data: DocumentData): MaintenanceRequest {
	return {
		id,
		subject: data.subject,
		description: data.description,
		workDone: data.workDone,
		propertyId: data.propertyId,
		propertyAddress: data.propertyAddress,
		status: data.status,
		submitter: data.submitter,
		dateAdded: (data.dateAdded as Timestamp | undefined)?.toDate(),
		dateClosed: (data.dateClosed as Timestamp | undefined)?.toDate()
	};
}

/** Every request with a status, newest first: by when it was sent, or closed. */
async function requestDocs(status: Status, propertyId?: string) {
	const all = adminDB.collection('maintenance');
	const scoped = propertyId ? all.where('propertyId', '==', propertyId) : all;
	const snapshot = await scoped
		.where('status', '==', status)
		.orderBy(status === 'Open' ? 'dateAdded' : 'dateClosed', 'desc')
		.get();
	return snapshot.docs;
}

/** Every request, for admins, with whether closing it emails the tenant who sent it. */
export const allRequests = async (status: Status) =>
	(await requestDocs(status)).map((doc) => ({
		...toRequest(doc.id, doc.data()),
		emailsSubmitter: Boolean(doc.data().submitterId)
	}));

/**
 * A property's requests as one of its tenants may see them: their own, and those sent since they
 * first had a lease there. What earlier tenants reported stays private to them.
 */
export async function tenantRequests(
	status: Status,
	tenant: { uid: string; propertyId: string; leases: LeaseDates[] }
): Promise<MaintenanceRequest[]> {
	const [firstDay] = tenant.leases
		.filter((lease) => lease.propertyId === tenant.propertyId)
		.map((lease) => lease.startDate)
		.sort();
	const docs = await requestDocs(status, tenant.propertyId);
	return docs
		.filter((doc) => {
			const { submitterId, dateAdded } = doc.data();
			if (submitterId === tenant.uid) return true;
			const sent = dayOf(dateAdded);
			return Boolean(firstDay && sent && sent >= firstDay);
		})
		.map((doc) => toRequest(doc.id, doc.data()));
}

const reasonOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Emails every admin about a new request. The request is saved already, so a failure is only logged. */
export async function emailNewRequest(
	id: string,
	request: { subject: string; description: string; propertyAddress: string },
	submitter: { name: string; email?: string }
): Promise<void> {
	try {
		const emails = await adminEmails();
		if (emails.length === 0) throw new Error('no admin user has an email address');
		const content = renderMaintenanceRequestEmail({
			...request,
			tenant: adminLabels([submitter])[0],
			link: `${PUBLIC_FRONTEND_URL}/admin/maintenance`
		});
		const results = await Promise.allSettled(emails.map((to) => sendEmail({ to, ...content })));
		for (const result of results) {
			if (result.status === 'rejected')
				console.error(`Email about maintenance request ${id} failed:`, reasonOf(result.reason));
		}
	} catch (err) {
		console.error(`Emails about maintenance request ${id} failed:`, reasonOf(err));
	}
}

/**
 * Tells the tenant who sent a request that it was closed. Requests from before user ids were stored,
 * and those of deleted users, have nobody to tell. Returns false only when an email failed.
 */
export async function emailRequestClosed(
	id: string,
	request: DocumentData,
	workDone: string
): Promise<boolean> {
	if (!request.submitterId) return true;
	try {
		const user = (await adminDB.collection('users').doc(request.submitterId).get()).data();
		if (!user?.email) return true;
		await sendEmail({
			to: user.email,
			...renderMaintenanceClosedEmail({
				subject: request.subject,
				propertyAddress: request.propertyAddress,
				workDone,
				link: `${PUBLIC_FRONTEND_URL}/maintenance`
			})
		});
		return true;
	} catch (err) {
		console.error(`Email about closed maintenance request ${id} failed:`, reasonOf(err));
		return false;
	}
}
