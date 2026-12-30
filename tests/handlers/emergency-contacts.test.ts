import { describe, expect, it, vi } from 'vitest';
import { actions, load } from '../../src/routes/(authenticated)/profile/+page.server';
import { load as layoutLoad } from '../../src/routes/(authenticated)/+layout.server';
import { load as homeLoad } from '../../src/routes/(authenticated)/+page.server';
import { load as paymentLoad } from '../../src/routes/(authenticated)/payment/+page.server';
import { load as maintenanceLoad } from '../../src/routes/(authenticated)/maintenance/+page.server';
import { call } from '../helpers/callHandler';
import { services } from '../helpers/services';
import { db, seedAdmin, seedLease, seedProperty, seedTenant } from '../helpers/seed';

const maria = {
	name: 'Maria Rivera',
	relationship: 'Mother',
	phoneNumber: '(555) 555-0142',
	email: 'maria@example.com'
};
const dev = { name: 'Dev Patel', relationship: 'Friend', phoneNumber: '(555) 555-0187', email: '' };
const second = {
	secondName: dev.name,
	secondRelationship: dev.relationship,
	secondPhoneNumber: dev.phoneNumber,
	secondEmail: dev.email
};

const save = (form: Record<string, string>, userID: string | null = 't1') =>
	call(actions.emergency, { userID, form });
const stored = (id = 't1') => db.peek(`users/${id}`)?.emergencyContacts;

describe('emergency-contacts: record (profile emergency action)', () => {
	it('Scenario: One contact', async () => {
		seedTenant('t1');

		const result = await save(maria);

		expect(result.data.form.message).toBe('Form submitted');
		expect(stored()).toEqual([maria]);
	});

	it('Scenario: Two contacts', async () => {
		seedTenant('t1');

		await save({ ...maria, ...second });

		expect(stored()).toEqual([maria, dev]);
	});

	it('Scenario: Change a contact', async () => {
		seedTenant('t1', { emergencyContacts: [maria] });

		await save({ ...maria, phoneNumber: '(555) 555-0199', email: '' });

		expect(stored()).toEqual([{ ...maria, phoneNumber: '(555) 555-0199', email: '' }]);
	});

	it('Scenario: Surrounding spaces', async () => {
		seedTenant('t1');

		await save({ ...maria, name: '  Maria Rivera ', email: ' maria@example.com ' });

		expect(stored()).toEqual([maria]);
	});

	it('Scenario: Remove the second contact', async () => {
		seedTenant('t1', { emergencyContacts: [maria, dev] });

		await save(maria);

		expect(stored()).toEqual([maria]);
	});

	it.each([
		['Clear the first contact', { name: '', relationship: '', phoneNumber: '', email: '' }],
		['Missing phone number', { ...maria, phoneNumber: '' }],
		['Incomplete second contact', { ...maria, secondName: 'Dev' }]
	])('Scenario: %s is refused and changes nothing', async (_, form) => {
		seedTenant('t1', { emergencyContacts: [dev] });

		const result = await save(form);

		expect(result.status).toBe(400);
		expect(result.data.form.message).toBe('Invalid form');
		expect(Object.keys(result.data.form.errors).length).toBeGreaterThan(0);
		expect(stored()).toEqual([dev]);
	});

	it('Scenario: Save fails', async () => {
		seedTenant('t1', { emergencyContacts: [dev] });
		const realDoc = db.doc.bind(db);
		vi.spyOn(db, 'doc').mockImplementation((path: string) => {
			const ref = realDoc(path);
			if (path === 'users/t1') ref.update = async () => Promise.reject(new Error('write failed'));
			return ref;
		});

		const result = await save(maria);

		vi.restoreAllMocks();
		expect(result.status).toBe(500);
		expect(result.data.form.message).toBe(
			'Your emergency contacts could not be saved. Please try again.'
		);
		expect(result.data.form.data).toMatchObject(maria);
		expect(stored()).toEqual([dev]);
	});
});

describe('emergency-contacts: saved separately', () => {
	it('Scenario: Saving emergency contacts changes nothing else and tells nobody', async () => {
		seedTenant('t1');
		const before = db.peek('users/t1');

		await save({ ...maria, ...second });

		expect(db.peek('users/t1')).toEqual({ ...before, emergencyContacts: [maria, dev] });
		expect(services.stripe.customers.update).not.toHaveBeenCalled();
		expect(services.auth.updateUser).not.toHaveBeenCalled();
		expect(services.sendEmail).not.toHaveBeenCalled();
	});

	it('Scenario: Saving contact info', async () => {
		seedTenant('t1', { emergencyContacts: [maria, dev] });

		await call(actions.contact, {
			userID: 't1',
			form: {
				firstName: 'Tess',
				lastName: 'Renter',
				email: 't1@example.com',
				phoneNumber: '+15555550123'
			}
		});

		expect(db.peek('users/t1')).toMatchObject({
			firstName: 'Tess',
			emergencyContacts: [maria, dev]
		});
		expect(JSON.stringify(services.stripe.customers.update.mock.calls)).not.toContain('Maria');
	});
});

describe('emergency-contacts: access', () => {
	it('Scenario: Admin submits the form', async () => {
		seedAdmin('a1');

		expect((await save(maria, 'a1')).status).toBe(403);
		expect(db.peek('users/a1')).not.toHaveProperty('emergencyContacts');
	});

	it('Scenario: Signed out', async () => {
		seedTenant('t1');

		expect((await save(maria, null)).status).toBe(401);
		expect(stored()).toBeUndefined();
	});

	it('loads the form for a tenant, filled in and without errors, and not for an admin', async () => {
		seedTenant('t1', { emergencyContacts: [maria] });
		seedTenant('t2');
		seedAdmin('a1');

		const one = (await call(load, { userID: 't1' })).data.emergencyForm;
		expect(one.data).toMatchObject({ ...maria, secondName: '' });
		const none = (await call(load, { userID: 't2' })).data.emergencyForm;
		expect(none.data.name).toBe('');
		expect(none.errors).toEqual({});
		expect((await call(load, { userID: 'a1' })).data.emergencyForm).toBeNull();
	});

	it('gives the two forms on the page different ids', async () => {
		seedTenant('t1');

		const { data } = await call(load, { userID: 't1' });

		expect(data.form.id).not.toBe(data.emergencyForm.id);
		expect((await save(maria)).data.form.id).toBe(data.emergencyForm.id);
	});

	it('Scenario: Co-tenant', async () => {
		seedProperty('prop-1');
		seedTenant('t1', { firstName: 'Tom', emergencyContacts: [maria, dev] });
		seedTenant('t2', { firstName: 'Tess' });
		seedLease('l1', { tenantIds: ['t1', 't2'], startDate: '2020-01-01' });

		const layout = await call(layoutLoad, { userID: 't2' });
		const options = { userID: 't2', parent: layout.data };
		const pages = [
			layout,
			await call(homeLoad, options),
			await call(load, options),
			await call(paymentLoad, options),
			await call(maintenanceLoad, options)
		];

		expect(pages.map((page) => page.status)).toEqual([200, 200, 200, 200, 200]);
		// The dashboard names the other tenant, so the check below is looking at shared data.
		expect(JSON.stringify(pages)).toContain('Tom');
		for (const secret of [maria.name, maria.phoneNumber, maria.email, dev.name, dev.phoneNumber])
			expect(JSON.stringify(pages)).not.toContain(secret);
	});
});
