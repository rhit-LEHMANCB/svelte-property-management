import { describe, expect, it, vi } from 'vitest';
import { PUBLIC_FRONTEND_URL } from '$env/static/public';
import { FakeTimestamp } from '../helpers/fakeFirestore';
import { POST as closeRequest } from '../../src/routes/api/request/[requestId]/close/+server';
import {
	actions as tenantActions,
	load as tenantLoad
} from '../../src/routes/(authenticated)/maintenance/+page.server';
import { load as adminLoad } from '../../src/routes/(authenticated)/admin/maintenance/+page.server';
import { call } from '../helpers/callHandler';
import { services } from '../helpers/services';
import { db, seedAdmin, seedLease, seedProperty, seedTenant } from '../helpers/seed';

/** A moment on January 2, 2024 (Indiana time), after every lease here has started. */
const at = (ms: number) => FakeTimestamp.fromMillis(Date.UTC(2024, 0, 2, 17) + ms);
const lease = { propertyId: 'prop-1', startDate: '2020-01-01' };
const ids = (list: { id: string }[]) => list.map((r) => r.id);
const sent = () => services.sendEmail.mock.calls.map(([m]) => m);

function seedRequest(id: string, fields: Record<string, unknown>) {
	db.seed(`maintenance/${id}`, {
		subject: `Subject ${id}`,
		description: 'details',
		propertyId: 'prop-1',
		propertyAddress: '1 Main St, Terre Haute, IN',
		submitter: 'Tom Tenant',
		status: 'Open',
		dateAdded: at(1000),
		...fields
	});
}

describe('maintenance-requests: submit request (tenant page action)', () => {
	const setup = () => {
		seedTenant('tenant-1', { firstName: 'Tom', lastName: 'Tenant' });
		seedProperty('prop-1', { streetAddress: '1 Main St', city: 'Terre Haute', state: 'IN' });
		seedLease('lease-1', {
			propertyId: 'prop-1',
			tenantIds: ['tenant-1'],
			startDate: '2020-01-01'
		});
	};

	it('Scenario: Valid submission creates an Open request with property, address, submitter and a server date', async () => {
		setup();

		const result = await call(tenantActions.default, {
			userID: 'tenant-1',
			form: { subject: 'Leaky sink', description: 'Kitchen sink drips' }
		});

		expect(result.data.form.message).toBe('Form submitted');
		const created = db.peek('maintenance/auto-id-1');
		expect(created).toMatchObject({
			subject: 'Leaky sink',
			description: 'Kitchen sink drips',
			status: 'Open',
			propertyId: 'prop-1',
			propertyAddress: '1 Main St, Terre Haute, IN',
			submitter: 'Tom Tenant',
			submitterId: 'tenant-1'
		});
		expect(created?.dateAdded).toBeInstanceOf(FakeTimestamp);
		expect(created).not.toHaveProperty('dateClosed');
	});

	it('Scenario: New request emails every admin, and nobody else', async () => {
		setup();
		seedAdmin('admin-1');
		seedAdmin('admin-2');

		await call(tenantActions.default, {
			userID: 'tenant-1',
			form: { subject: 'Leaky sink', description: 'It drips.\nAll night.' }
		});

		expect(sent().map((m) => m.to)).toEqual(['admin-1@example.com', 'admin-2@example.com']);
		expect(sent()[0].subject).toBe('New maintenance request: Leaky sink');
		for (const part of [
			'Tom Tenant',
			'1 Main St, Terre Haute, IN',
			`${PUBLIC_FRONTEND_URL}/admin/maintenance`
		])
			expect(sent()[0].text).toContain(part);
		// Posting a form turns line breaks into CRLF.
		expect(sent()[0].text).toMatch(/It drips\.\r?\nAll night\./);
	});

	it('Scenario: Email fails: the request is saved and the other admins still get theirs', async () => {
		setup();
		const form = { subject: 'Leaky sink', description: 'Drips' };
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});

		// No admin to tell.
		expect(
			(await call(tenantActions.default, { userID: 'tenant-1', form })).data.form.message
		).toBe('Form submitted');
		expect(log).toHaveBeenCalledTimes(1);

		seedAdmin('admin-1');
		seedAdmin('admin-2');
		services.sendEmail.mockRejectedValueOnce(new Error('bounced: <admin-1@example.com>'));
		expect(
			(await call(tenantActions.default, { userID: 'tenant-1', form })).data.form.message
		).toBe('Form submitted');
		expect(sent()).toHaveLength(2);
		expect(log).toHaveBeenCalledTimes(2);
		expect(JSON.stringify(log.mock.calls)).not.toContain('@example.com');
		expect((await db.collection('maintenance').get()).docs).toHaveLength(2);
		log.mockRestore();
	});

	it('Scenario: Invalid form (empty subject or over-long fields) creates nothing and returns "Invalid form"', async () => {
		setup();

		for (const form of [
			{ subject: '', description: 'x' },
			{ subject: 'a'.repeat(51), description: 'x' },
			{ subject: 's', description: '' }
		]) {
			const result = await call(tenantActions.default, { userID: 'tenant-1', form });
			expect(result.data.form.message).toBe('Invalid form');
		}
		expect(db.peek('maintenance/auto-id-1')).toBeUndefined();
	});

	it('Scenario: a tenant with no lease cannot submit and is sent to the dashboard', async () => {
		seedTenant('tenant-1');

		const result = await call(tenantActions.default, {
			userID: 'tenant-1',
			form: { subject: 'Leak', description: 'x' }
		});

		expect(result).toMatchObject({ status: 303, redirect: '/' });
		expect(db.peek('maintenance/auto-id-1')).toBeUndefined();
	});

	it('Scenario: Lease ended: nothing is created and the tenant is sent to the dashboard', async () => {
		seedTenant('tenant-1');
		seedProperty('prop-1');
		seedLease('old', {
			propertyId: 'prop-1',
			tenantIds: ['tenant-1'],
			startDate: '2020-01-01',
			endDate: '2020-12-31'
		});

		const result = await call(tenantActions.default, {
			userID: 'tenant-1',
			form: { subject: 'Leak', description: 'x' }
		});

		expect(result).toMatchObject({ status: 303, redirect: '/' });
		expect(db.peek('maintenance/auto-id-1')).toBeUndefined();
	});

	it('Scenario: an anonymous caller is rejected with 401', async () => {
		const result = await call(tenantActions.default, {
			userID: null,
			form: { subject: 'Leak', description: 'x' }
		});

		expect(result.status).toBe(401);
	});
});

describe('maintenance-requests: tenant request list (tenant page load)', () => {
	it('Scenario: View shows only requests for the tenant’s own property, all of them, newest first', async () => {
		seedTenant('tenant-1');
		seedProperty('prop-1');
		seedLease('lease-1', {
			propertyId: 'prop-1',
			tenantIds: ['tenant-1'],
			startDate: '2020-01-01'
		});
		for (let i = 1; i <= 7; i++) {
			seedRequest(`open-${i}`, { status: 'Open', dateAdded: at(i * 1000) });
			seedRequest(`closed-${i}`, {
				status: 'Closed',
				dateAdded: at(500),
				dateClosed: at(i * 1000),
				workDone: 'fixed'
			});
		}
		seedRequest('other-open', { propertyId: 'prop-2', status: 'Open', dateAdded: at(99_000) });

		const result = await call(tenantLoad, {
			userID: 'tenant-1',
			parent: { userProperty: { id: 'prop-1', data: {} }, userLeases: [lease] }
		});

		const open = result.data.openMaintenanceRequests;
		const closed = result.data.closedMaintenanceRequests;
		expect(open.map((r: { id: string }) => r.id)).toEqual([
			'open-7',
			'open-6',
			'open-5',
			'open-4',
			'open-3',
			'open-2',
			'open-1'
		]);
		expect(closed.map((r: { id: string }) => r.id)).toEqual([
			'closed-7',
			'closed-6',
			'closed-5',
			'closed-4',
			'closed-3',
			'closed-2',
			'closed-1'
		]);
		expect(open.every((r: { propertyId: string }) => r.propertyId === 'prop-1')).toBe(true);
		// Dates arrive as JavaScript Dates, not Firestore Timestamps.
		expect(open[0].dateAdded).toBeInstanceOf(Date);
		expect(closed[0].dateClosed).toBeInstanceOf(Date);
		expect(open[0].dateClosed).toBeUndefined();
	});

	it('Scenario: Earlier tenants: what they reported is not shown', async () => {
		seedTenant('tenant-1');
		seedRequest('before', { submitterId: 'old-tenant', dateAdded: at(-86_400_000) });
		seedRequest('first-day', { submitterId: 'neighbor' });
		// Sent before the lease start on file, for example because that date was corrected later.
		seedRequest('own', { submitterId: 'tenant-1', dateAdded: at(-99_000_000) });
		type Period = { startDate: string; endDate?: string };
		const load = (periods: Period[], user = { firstName: 'Tess', lastName: 'Renter' }) =>
			call(tenantLoad, {
				userID: 'tenant-1',
				parent: {
					user,
					userProperty: { id: 'prop-1', data: {} },
					userLeases: [
						...periods.map((period) => ({ ...lease, ...period })),
						{ propertyId: 'prop-2', startDate: '2019-01-01' }
					]
				}
			});

		const { data } = await load([{ startDate: '2024-01-02' }]);
		expect(ids(data.openMaintenanceRequests)).toEqual(['first-day', 'own']);
		// Another tenant's user id stays on the server.
		expect(JSON.stringify(data)).not.toContain('neighbor');
		const open = async (...args: Parameters<typeof load>) =>
			ids((await load(...args)).data.openMaintenanceRequests);
		// After a renewal the first lease still counts, to its last day.
		const renewed = { startDate: '2024-06-01' };
		expect(await open([renewed, { startDate: '2023-06-01', endDate: '2024-01-02' }])).toEqual([
			'first-day',
			'before',
			'own'
		]);
		// Someone who moved out and came back does not see what was sent in between.
		expect(await open([renewed, { startDate: '2023-06-01', endDate: '2024-01-01' }])).toEqual([
			'before',
			'own'
		]);
		// Requests from before user ids were stored are matched by name, but not by the placeholder.
		seedRequest('named', { submitter: 'Tess Renter', dateAdded: at(-99_100_000) });
		seedRequest('unnamed', { submitter: 'New User', dateAdded: at(-99_100_000) });
		seedRequest('namesake', {
			submitter: 'Tess Renter',
			submitterId: 'other',
			dateAdded: at(-99_100_000)
		});
		expect(await open([renewed])).toEqual(['own', 'named']);
		expect(await open([renewed], { firstName: 'New', lastName: 'User' })).toEqual(['own']);
	});

	// #165: the page used to redirect to / without saying why.
	it('Scenario: without a property the page stays and explains why, naming an upcoming lease', async () => {
		seedTenant('tenant-1');
		// The page reads the tenant's leases from the layout data (see the layout tests).

		const result = await call(tenantLoad, {
			userID: 'tenant-1',
			parent: {
				userLeases: [
					{
						id: 'soon',
						status: 'upcoming',
						address: '570 Maple Ave, Noblesville',
						startDate: '2099-10-23'
					}
				]
			}
		});

		expect(result.status).toBe(200);
		expect(result.data.noProperty).toEqual({
			upcoming: { address: '570 Maple Ave, Noblesville', startDate: '2099-10-23' }
		});
		expect(result.data.openMaintenanceRequests).toEqual([]);
		expect(result.data.closedMaintenanceRequests).toEqual([]);
	});

	it('Scenario: without any lease the page says no property is assigned', async () => {
		seedTenant('tenant-1');
		const result = await call(tenantLoad, { userID: 'tenant-1', parent: {} });
		expect(result.status).toBe(200);
		expect(result.data.noProperty).toEqual({ upcoming: null });
	});
});

describe('maintenance-requests: admin request list (admin page load)', () => {
	it('Scenario: View shows requests from all properties, newest first', async () => {
		seedAdmin('admin-1');
		seedRequest('a', { propertyId: 'prop-1', status: 'Open', dateAdded: at(1000) });
		seedRequest('b', { propertyId: 'prop-2', status: 'Open', dateAdded: at(2000) });
		seedRequest('c', {
			propertyId: 'prop-3',
			status: 'Closed',
			dateClosed: at(3000),
			workDone: 'done'
		});

		const result = await call(adminLoad, { userID: 'admin-1' });

		expect(result.data.openMaintenanceRequests.map((r: { id: string }) => r.id)).toEqual([
			'b',
			'a'
		]);
		expect(result.data.closedMaintenanceRequests.map((r: { id: string }) => r.id)).toEqual(['c']);
	});

	it('Scenario: More than 5 requests are all listed, and say whether closing emails the tenant', async () => {
		seedAdmin('admin-1');
		for (let i = 1; i <= 8; i++) seedRequest(`o${i}`, { dateAdded: at(i * 1000) });

		const result = await call(adminLoad, { userID: 'admin-1' });

		seedRequest('o9', { dateAdded: at(9000), submitterId: 'tenant-1' });
		const { openMaintenanceRequests: open } = (await call(adminLoad, { userID: 'admin-1' })).data;

		expect(result.data.openMaintenanceRequests).toHaveLength(8);
		expect(open.slice(0, 2)).toMatchObject([
			{ id: 'o9', emailsSubmitter: true },
			{ id: 'o8', emailsSubmitter: false }
		]);
	});

	it('Scenario: a non-admin is rejected with 401', async () => {
		seedTenant('tenant-1');

		expect((await call(adminLoad, { userID: 'tenant-1' })).status).toBe(401);
	});
});

describe('maintenance-requests: close request (POST /api/request/{id}/close)', () => {
	it('Scenario: Close sets status Closed, a server dateClosed and the workDone note', async () => {
		seedAdmin('admin-1');
		seedRequest('m1', { status: 'Open' });

		const result = await call(closeRequest, {
			userID: 'admin-1',
			params: { requestId: 'm1' },
			body: { workDone: 'Replaced the washer' }
		});

		expect(result).toMatchObject({ status: 200, json: { status: 'Request Closed' } });
		const closed = db.peek('maintenance/m1');
		expect(closed).toMatchObject({ status: 'Closed', workDone: 'Replaced the washer' });
		expect(closed?.dateClosed).toBeInstanceOf(FakeTimestamp);
		// The rest of the request is preserved.
		expect(closed).toMatchObject({ subject: 'Subject m1', propertyId: 'prop-1' });
	});

	it('Scenario: Provider details stay in the logs: closing a request', async () => {
		seedAdmin('admin-1');
		seedRequest('m1', { status: 'Open' });
		const realTransaction = db.runTransaction;
		db.runTransaction = (async () => {
			throw new Error('raw provider text');
		}) as typeof db.runTransaction;
		const result = await call(closeRequest, {
			userID: 'admin-1',
			params: { requestId: 'm1' },
			body: { workDone: 'Replaced the washer' }
		}).finally(() => (db.runTransaction = realTransaction));
		expect(result).toMatchObject({
			status: 500,
			error: 'The request could not be closed. Please try again.'
		});
	});

	const close = (requestId: string, workDone = 'Replaced the washer.\nTested it.') =>
		call(closeRequest, { userID: 'admin-1', params: { requestId }, body: { workDone } });

	it('Scenario: Closed request emails the tenant who sent it, once, and keeps the first note', async () => {
		seedAdmin('admin-1');
		seedTenant('tenant-1');
		seedTenant('tenant-2');
		seedRequest('m1', { submitterId: 'tenant-1' });

		expect((await close('m1')).json).toEqual({ status: 'Request Closed', emailFailed: false });
		const again = await close('m1', 'Something else');

		expect(again).toMatchObject({ status: 409, error: 'This request is already closed.' });
		expect(db.peek('maintenance/m1')?.workDone).toBe('Replaced the washer.\nTested it.');
		expect(sent().map((m) => m.to)).toEqual(['tenant-1@example.com']);
		expect(sent()[0].subject).toBe('Maintenance request closed: Subject m1');
		expect(sent()[0].text).toContain('Replaced the washer.\nTested it.');
		expect(sent()[0].text).toContain(`${PUBLIC_FRONTEND_URL}/maintenance`);
	});

	it('Scenario: Two admins close it at the same time: the second is refused, with no second email', async () => {
		seedAdmin('admin-1');
		seedTenant('tenant-1');
		seedRequest('m1', { submitterId: 'tenant-1' });
		const realTransaction = db.runTransaction;
		// The other admin finishes after this request came in and before its transaction reads.
		db.runTransaction = (async (fn: Parameters<typeof db.runTransaction>[0]) => {
			await db.doc('maintenance/m1').update({ status: 'Closed', workDone: 'First note' });
			return realTransaction.call(db, fn);
		}) as typeof db.runTransaction;

		const result = await close('m1').finally(() => (db.runTransaction = realTransaction));

		expect(result.status).toBe(409);
		expect(db.peek('maintenance/m1')?.workDone).toBe('First note');
		expect(sent()).toEqual([]);
	});

	it('Scenario: Missing request responds 404 and creates nothing', async () => {
		seedAdmin('admin-1');
		expect(await close('missing')).toMatchObject({
			status: 404,
			error: 'This request no longer exists.'
		});
		expect(db.peek('maintenance/missing')).toBeUndefined();
	});

	it('Scenario: Nobody to email: older requests and deleted users still close', async () => {
		seedAdmin('admin-1');
		seedRequest('older', {});
		seedRequest('orphan', { submitterId: 'deleted' });
		for (const id of ['older', 'orphan']) {
			expect((await close(id)).json.emailFailed).toBe(false);
			expect(db.peek(`maintenance/${id}`)?.status).toBe('Closed');
		}
		expect(sent()).toEqual([]);
	});

	it('Scenario: Closing email fails: the request stays closed and the admin is told', async () => {
		seedAdmin('admin-1');
		seedTenant('tenant-1');
		seedRequest('m1', { submitterId: 'tenant-1' });
		services.sendEmail.mockRejectedValue(new Error('bounced: tenant-1@example.com'));
		const log = vi.spyOn(console, 'error').mockImplementation(() => {});

		expect(await close('m1')).toMatchObject({ status: 200, json: { emailFailed: true } });
		expect(db.peek('maintenance/m1')?.status).toBe('Closed');
		expect(JSON.stringify(log.mock.calls)).not.toContain('@example.com');
		log.mockRestore();
	});

	it('Scenario: Missing note responds 400 "Please provide work done." and leaves the request open', async () => {
		seedAdmin('admin-1');
		seedRequest('m1', { status: 'Open' });

		const result = await call(closeRequest, {
			userID: 'admin-1',
			params: { requestId: 'm1' },
			body: { workDone: '  ' }
		});

		expect(result).toMatchObject({ status: 400, error: 'Please provide work done.' });
		expect(db.peek('maintenance/m1')?.status).toBe('Open');
	});

	it('Scenario: a non-admin is rejected with 401 and the request stays open', async () => {
		seedTenant('tenant-1');
		seedRequest('m1', { status: 'Open' });

		const result = await call(closeRequest, {
			userID: 'tenant-1',
			params: { requestId: 'm1' },
			body: { workDone: 'sneaky' }
		});

		expect(result.status).toBe(401);
		expect(db.peek('maintenance/m1')?.status).toBe('Open');
	});
});
