import { describe, expect, it } from 'vitest';
import { PUBLIC_FB_STORAGE_BUCKET } from '$env/static/public';
import { DELETE as deleteProperty } from '../../src/routes/api/property/[propertyId]/+server';
import {
	DELETE as deletePhoto,
	POST as reorderPhotos
} from '../../src/routes/api/property/[propertyId]/photos/+server';
import { actions as addActions } from '../../src/routes/(authenticated)/admin/properties/add/+page.server';
import {
	actions as editActions,
	load as editLoad
} from '../../src/routes/(authenticated)/admin/properties/[propertyId]/edit/+page.server';
import { load as listLoad } from '../../src/routes/(authenticated)/admin/properties/+page.server';
import { call } from '../helpers/callHandler';
import { services } from '../helpers/services';
import { db, linkTenant, seedAdmin, seedLease, seedProperty, seedTenant } from '../helpers/seed';

const validForm = {
	title: 'Maple Court',
	description: 'Two bedroom apartment',
	bedrooms: '2',
	bathrooms: '1.5',
	squareFeet: '900',
	rent: '1200',
	streetAddress: '1 Main St',
	apartmentInfo: '',
	city: 'Terre Haute',
	state: 'IN',
	zip: '47803'
};

describe('property-management: create property (add page action)', () => {
	it('Scenario: Valid property creates a properties document and returns its id', async () => {
		seedAdmin('admin-1');

		const result = await call(addActions.basicInfo, { userID: 'admin-1', form: validForm });

		expect(result.status).toBe(200);
		expect(result.data.form.valid).toBe(true);
		expect(result.data.form.message).toBe('idauto-id-1');
		expect(db.peek('properties/auto-id-1')).toEqual({
			title: 'Maple Court',
			description: 'Two bedroom apartment',
			bedrooms: 2,
			bathrooms: 1.5,
			squareFeet: 900,
			rent: 1200,
			streetAddress: '1 Main St',
			apartmentInfo: '',
			city: 'Terre Haute',
			state: 'IN',
			zip: '47803'
		});
	});

	it('Scenario: an invalid form creates nothing and returns "Invalid form"', async () => {
		seedAdmin('admin-1');

		const result = await call(addActions.basicInfo, {
			userID: 'admin-1',
			form: { ...validForm, zip: 'abc', title: '' }
		});

		expect(result.data.form.valid).toBe(false);
		expect(result.data.form.message).toBe('Invalid form');
		expect(db.peek('properties/auto-id-1')).toBeUndefined();
	});

	it('Scenario: a non-admin is rejected with 401 and nothing is created', async () => {
		seedTenant('tenant-1');

		const result = await call(addActions.basicInfo, { userID: 'tenant-1', form: validForm });

		expect(result).toMatchObject({ status: 401, error: 'You must be an admin to do this.' });
		expect(db.peek('properties/auto-id-1')).toBeUndefined();
	});
});

describe('property-management: edit property (edit page action)', () => {
	it('Scenario: Update changes the document with the validated fields', async () => {
		seedAdmin('admin-1');
		seedProperty('prop-1', { photos: [{ id: 'a.png', photoUrl: 'u' }] });

		const result = await call(editActions.basicInfo, {
			userID: 'admin-1',
			params: { propertyId: 'prop-1' },
			form: { ...validForm, title: 'Renamed', rent: '1300' }
		});

		expect(result.data.form.message).toBe('Form submitted');
		expect(db.peek('properties/prop-1')).toMatchObject({ title: 'Renamed', rent: 1300 });
		// Fields the form does not carry, such as photos, are left alone.
		expect(db.peek('properties/prop-1')?.photos).toEqual([{ id: 'a.png', photoUrl: 'u' }]);
	});

	it('Scenario: an invalid form leaves the property unchanged', async () => {
		seedAdmin('admin-1');
		seedProperty('prop-1');

		const result = await call(editActions.basicInfo, {
			userID: 'admin-1',
			params: { propertyId: 'prop-1' },
			form: { ...validForm, state: 'INDIANA' }
		});

		expect(result.data.form.message).toBe('Invalid form');
		expect(db.peek('properties/prop-1')?.title).toBe('Maple Court');
	});

	it('Scenario: Unknown property fails the page load with 404 "Property not found"', async () => {
		seedAdmin('admin-1');

		const result = await call(editLoad, { userID: 'admin-1', params: { propertyId: 'nope' } });

		expect(result).toMatchObject({ status: 404, error: 'Property not found' });
	});

	it('Scenario: a tenant gets the same answer whether or not the property exists', async () => {
		seedTenant('tenant-1');
		seedProperty('prop-1');

		const load = (propertyId: string) =>
			call(editLoad, { userID: 'tenant-1', params: { propertyId } });

		expect(await load('prop-1')).toMatchObject({ status: 401 });
		expect((await load('nope')).error).toBe((await load('prop-1')).error);
		expect((await load('nope')).status).toBe(401);
	});
});

describe('property-management: admin-only edit actions', () => {
	it('Scenario: a non-admin cannot edit a property or upload photos (401, nothing changes)', async () => {
		seedTenant('tenant-1');
		seedProperty('prop-1');
		const photos = new FormData();
		photos.append('photos', new File([new Uint8Array([1])], 'x.png'));

		const edit = await call(editActions.basicInfo, {
			userID: 'tenant-1',
			params: { propertyId: 'prop-1' },
			form: { ...validForm, title: 'Hijacked' }
		});
		const upload = await call(editActions.photos, {
			userID: 'tenant-1',
			params: { propertyId: 'prop-1' },
			form: photos
		});

		expect(edit).toMatchObject({ status: 401, error: 'You must be an admin to do this.' });
		expect(upload).toMatchObject({ status: 401, error: 'You must be an admin to do this.' });
		expect(db.peek('properties/prop-1')?.title).toBe('Maple Court');
		expect(services.storage.log.written).toHaveLength(0);
	});
});

describe('property-management: property photos', () => {
	const png = (name: string, bytes = [1, 2, 3]) =>
		new File([new Uint8Array(bytes)], name, { type: 'image/png' });

	it('Scenario: Upload saves each file under properties/{id}/images/ and adds them to photos', async () => {
		seedAdmin('admin-1');
		seedProperty('prop-1');
		const form = new FormData();
		form.append('photos', png('front.png'));
		form.append('photos', png('back.jpg'));

		const result = await call(editActions.photos, {
			userID: 'admin-1',
			params: { propertyId: 'prop-1' },
			form
		});

		expect(result.status).toBe(200);
		const written = services.storage.log.written.map((w) => w.path);
		expect(written).toHaveLength(2);
		expect(written[0]).toMatch(/^properties\/prop-1\/images\/0-\d+\.png$/);
		expect(written[1]).toMatch(/^properties\/prop-1\/images\/1-\d+\.jpg$/);
		const photos = db.peek('properties/prop-1')?.photos as { id: string; photoUrl: string }[];
		expect(photos).toHaveLength(2);
		expect(photos[0].photoUrl).toBe(
			`https://firebasestorage.googleapis.com/v0/b/${PUBLIC_FB_STORAGE_BUCKET}/o/properties%2Fprop-1%2Fimages%2F${photos[0].id}?alt=media`
		);
	});

	it('Scenario: an empty upload fails with 400 and stores nothing', async () => {
		seedAdmin('admin-1');
		seedProperty('prop-1');
		const form = new FormData();
		form.append('photos', new File([], 'empty.png'));

		const result = await call(editActions.photos, {
			userID: 'admin-1',
			params: { propertyId: 'prop-1' },
			form
		});

		expect(result.status).toBe(400);
		expect(services.storage.log.written).toHaveLength(0);
	});

	it('Scenario: Reorder replaces the photos array with the supplied order', async () => {
		seedAdmin('admin-1');
		const a = { id: 'a.png', photoUrl: 'ua' };
		const b = { id: 'b.png', photoUrl: 'ub' };
		seedProperty('prop-1', { photos: [a, b] });

		const result = await call(reorderPhotos, {
			userID: 'admin-1',
			params: { propertyId: 'prop-1' },
			body: { photos: [b, a] }
		});

		expect(result).toMatchObject({ status: 200, json: { status: 'Photos reordered' } });
		expect(db.peek('properties/prop-1')?.photos).toEqual([b, a]);
	});

	it('Scenario: Delete photo removes it from photos and from storage', async () => {
		seedAdmin('admin-1');
		const a = { id: 'a.png', photoUrl: 'ua' };
		const b = { id: 'b.png', photoUrl: 'ub' };
		seedProperty('prop-1', { photos: [a, b] });

		const result = await call(deletePhoto, {
			method: 'DELETE',
			userID: 'admin-1',
			params: { propertyId: 'prop-1' },
			body: { photo: a }
		});

		expect(result).toMatchObject({ status: 200, json: { status: 'Photo Deleted' } });
		expect(db.peek('properties/prop-1')?.photos).toEqual([b]);
		expect(services.storage.log.deleted).toEqual(['properties/prop-1/images/a.png']);
	});

	it('Scenario: Provider details stay in the logs: changing photos', async () => {
		seedAdmin('admin-1');
		// No such property, so Firestore refuses both updates.
		const params = { propertyId: 'missing' };
		const photo = { id: 'a.png', photoUrl: 'ua' };
		expect(
			await call(reorderPhotos, { userID: 'admin-1', params, body: { photos: [photo] } })
		).toMatchObject({
			status: 500,
			error: 'The photo order could not be saved. Please try again.'
		});
		expect(
			await call(deletePhoto, { method: 'DELETE', userID: 'admin-1', params, body: { photo } })
		).toMatchObject({
			status: 500,
			error: 'The photo could not be deleted. Please try again.'
		});
	});

	it('Scenario: a non-admin cannot reorder or delete photos', async () => {
		seedTenant('tenant-1');
		seedProperty('prop-1', { photos: [{ id: 'a.png', photoUrl: 'ua' }] });

		const reorder = await call(reorderPhotos, {
			userID: 'tenant-1',
			params: { propertyId: 'prop-1' },
			body: { photos: [] }
		});
		const remove = await call(deletePhoto, {
			method: 'DELETE',
			userID: 'tenant-1',
			params: { propertyId: 'prop-1' },
			body: { photo: { id: 'a.png', photoUrl: 'ua' } }
		});

		expect(reorder.status).toBe(401);
		expect(remove.status).toBe(401);
		expect(db.peek('properties/prop-1')?.photos).toHaveLength(1);
		expect(services.storage.log.deleted).toHaveLength(0);
	});
});

describe('property-management: delete property (DELETE /api/property/{id})', () => {
	it('Scenario: Cascade removes the property, its maintenance requests and its storage files', async () => {
		seedAdmin('admin-1');
		seedProperty('prop-1');
		seedProperty('prop-2');
		db.seed('maintenance/m1', { propertyId: 'prop-1', status: 'Open' });
		db.seed('maintenance/m2', { propertyId: 'prop-1', status: 'Closed' });
		db.seed('maintenance/m3', { propertyId: 'prop-2', status: 'Open' });

		const result = await call(deleteProperty, {
			method: 'DELETE',
			userID: 'admin-1',
			params: { propertyId: 'prop-1' }
		});

		expect(result).toMatchObject({ status: 200, json: { status: 'Property Deleted' } });
		expect(db.peek('properties/prop-1')).toBeUndefined();
		expect(db.peek('maintenance/m1')).toBeUndefined();
		expect(db.peek('maintenance/m2')).toBeUndefined();
		expect(services.storage.log.deletedPrefixes).toEqual(['properties/prop-1/']);
		// Other properties and their requests are untouched.
		expect(db.peek('properties/prop-2')).toBeDefined();
		expect(db.peek('maintenance/m3')).toBeDefined();
	});

	it('Scenario: Cascade also removes the tenant links of the property and payment history', async () => {
		seedAdmin('admin-1');
		seedTenant('tenant-1');
		seedTenant('tenant-2');
		seedProperty('prop-1');
		seedProperty('prop-2');
		linkTenant('tenant-1', 'prop-1');
		linkTenant('tenant-2', 'prop-2');
		db.seed('properties/prop-1/payment_history/2026', { August: { remainingBalance: 0 } });
		db.seed('properties/prop-1/payment_history/2025', { May: { remainingBalance: 0 } });
		db.seed('properties/prop-2/payment_history/2026', { August: { remainingBalance: 5 } });

		const result = await call(deleteProperty, {
			method: 'DELETE',
			userID: 'admin-1',
			params: { propertyId: 'prop-1' }
		});

		expect(result.status).toBe(200);
		expect(db.peek('junction_user_property/tenant-1_prop-1')).toBeUndefined();
		expect(db.peek('properties/prop-1/payment_history/2026')).toBeUndefined();
		expect(db.peek('properties/prop-1/payment_history/2025')).toBeUndefined();
		// Other properties keep their links and history.
		expect(db.peek('junction_user_property/tenant-2_prop-2')).toBeDefined();
		expect(db.peek('properties/prop-2/payment_history/2026')).toBeDefined();
	});

	it("Scenario: Cascade removes the property's unpaid leases with their bookkeeping and documents", async () => {
		seedAdmin('admin-1');
		seedTenant('tenant-1');
		seedProperty('prop-1');
		seedProperty('prop-2');
		seedLease('l1', { propertyId: 'prop-1', tenantIds: ['tenant-1'], startDate: '2026-01-01' });
		seedLease('l2', { propertyId: 'prop-2', tenantIds: ['tenant-1'], startDate: '2025-01-01' });
		// Bookkeeping only: handled invoices, sent notices, an unpaid and a waived late fee and an empty
		// deposit ledger. None of it is a payment.
		db.seed('leases/l1/recorded_invoices/in_1', { recordedAt: 'x' });
		db.seed('leases/l1/notices/n_1', { sentAt: 'x' });
		db.seed('leases/l1/late_fees/2026-02', { amount: 50, paid: 0 });
		db.seed('leases/l1/late_fees/2026-03', { amount: 50, paid: 0, waivedAt: 'x' });
		db.seed('leases/l1/deposit/ledger', { paid: 0 });
		db.seed('properties/prop-1/recorded_invoices/in_0', { recordedAt: 'x' });

		const result = await call(deleteProperty, {
			method: 'DELETE',
			userID: 'admin-1',
			params: { propertyId: 'prop-1' }
		});

		expect(result.status).toBe(200);
		expect(db.peek('leases/l1')).toBeUndefined();
		expect(db.peek('leases/l1/recorded_invoices/in_1')).toBeUndefined();
		expect(db.peek('leases/l1/notices/n_1')).toBeUndefined();
		expect(db.peek('leases/l1/late_fees/2026-02')).toBeUndefined();
		expect(db.peek('leases/l1/late_fees/2026-03')).toBeUndefined();
		expect(db.peek('leases/l1/deposit/ledger')).toBeUndefined();
		expect(db.peek('properties/prop-1/recorded_invoices/in_0')).toBeUndefined();
		expect(services.storage.log.deletedPrefixes).toContain('leases/l1/');
		// Other properties keep their leases.
		expect(db.peek('leases/l2')).toBeDefined();
		expect(services.storage.log.deletedPrefixes).not.toContain('leases/l2/');
	});

	describe('a lease with recorded payments', () => {
		const PAID_MESSAGE =
			'This property has leases with recorded payments, so it cannot be deleted. Set an end date on those leases instead.';
		const paid: Record<string, () => void> = {
			'rent history': () =>
				db.seed('leases/l1/payment_history/2026', { January: { remainingBalance: 0 } }),
			'a deposit payment': () =>
				db.seed('leases/l1/deposit/ledger', { paid: 100, transactions: [] }),
			'a paid late fee': () => db.seed('leases/l1/late_fees/2026-02', { amount: 50, paid: 50 })
		};

		const seedPaidProperty = (payment: () => void) => {
			seedAdmin('admin-1');
			seedTenant('tenant-1');
			seedProperty('prop-1');
			seedProperty('prop-2');
			linkTenant('tenant-1', 'prop-1');
			seedLease('l0', { propertyId: 'prop-1', tenantIds: [], startDate: '2024-01-01' });
			seedLease('l1', { propertyId: 'prop-1', tenantIds: ['tenant-1'], startDate: '2026-01-01' });
			seedLease('l2', { propertyId: 'prop-2', tenantIds: [], startDate: '2025-01-01' });
			db.seed('maintenance/m1', { propertyId: 'prop-1', status: 'Open' });
			db.seed('properties/prop-1/payment_history/2025', { May: { remainingBalance: 0 } });
			db.seed('leases/l2/payment_history/2026', { January: { remainingBalance: 0 } });
			payment();
		};
		const remove = () =>
			call(deleteProperty, {
				method: 'DELETE',
				userID: 'admin-1',
				params: { propertyId: 'prop-1' }
			});

		for (const [name, payment] of Object.entries(paid)) {
			it(`Scenario: ${name} on a lease refuses the delete with 409 and removes nothing`, async () => {
				seedPaidProperty(payment);

				const result = await remove();

				expect(result.status).toBe(409);
				expect(result.error).toBe(PAID_MESSAGE);
				// The lease without payments is kept too: nothing is removed.
				expect(db.peek('properties/prop-1')).toBeDefined();
				expect(db.peek('leases/l0')).toBeDefined();
				expect(db.peek('leases/l1')).toBeDefined();
				expect(db.peek('maintenance/m1')).toBeDefined();
				expect(db.peek('junction_user_property/tenant-1_prop-1')).toBeDefined();
				expect(db.peek('properties/prop-1/payment_history/2025')).toBeDefined();
				expect(services.storage.log.deletedPrefixes).toEqual([]);
				// Other properties keep their leases and history.
				expect(db.peek('leases/l2')).toBeDefined();
				expect(db.peek('leases/l2/payment_history/2026')).toBeDefined();
			});
		}

		it('Scenario: a payment recorded after the check keeps the paid lease and answers 409', async () => {
			seedPaidProperty(() => undefined);
			// The webhook records a payment on l1 after the property delete has checked it and before
			// the lease is removed: the lease delete's own transaction sees it.
			const realTransaction = db.runTransaction.bind(db);
			db.runTransaction = ((fn: Parameters<typeof db.runTransaction>[0]) => {
				db.seed('leases/l1/payment_history/2026', { January: { remainingBalance: 0 } });
				db.runTransaction = realTransaction;
				return realTransaction(fn);
			}) as typeof db.runTransaction;

			const result = await remove();

			expect(result.status).toBe(409);
			expect(db.peek('properties/prop-1')).toBeDefined();
			// l0 had no payments and was already removed; the paid lease and the rest are kept.
			expect(db.peek('leases/l0')).toBeUndefined();
			expect(db.peek('leases/l1')).toBeDefined();
			expect(db.peek('leases/l1/payment_history/2026')).toBeDefined();
			expect(db.peek('maintenance/m1')).toBeDefined();
		});

		it('Scenario: a Storage failure while removing lease files answers 500 and repeating the delete finishes it', async () => {
			seedPaidProperty(() => undefined);
			// The property's own step fails once; the lease deletes clean up their files on their own.
			const bucket = services.storage.bucket();
			const deleteFiles = bucket.deleteFiles.getMockImplementation()!;
			let failedOnce = false;
			bucket.deleteFiles.mockImplementation(async (options: { prefix: string }) => {
				if (options.prefix === 'properties/prop-1/' && !failedOnce) {
					failedOnce = true;
					throw new Error('storage unavailable');
				}
				return deleteFiles(options);
			});

			const failed = await remove();

			expect(failed.status).toBe(500);
			expect(failed.error).toBe('The property could not be deleted. Please try again.');
			expect(db.peek('properties/prop-1')).toBeDefined();
			expect(db.peek('leases/l1')).toBeUndefined();

			const retried = await remove();

			expect(retried.status).toBe(200);
			expect(db.peek('properties/prop-1')).toBeUndefined();
			expect(services.storage.log.deletedPrefixes).toEqual(
				expect.arrayContaining(['leases/l0/', 'leases/l1/', 'properties/prop-1/'])
			);
		});

		it('Scenario: after a refused delete the payment is gone, deleting again removes everything and cleans the lease files', async () => {
			seedPaidProperty(() => undefined);
			db.seed('leases/l1/payment_history/2026', { January: { remainingBalance: 0 } });
			const refused = await remove();
			expect(refused.status).toBe(409);
			await db.doc('leases/l1/payment_history/2026').delete();

			const retried = await remove();

			expect(retried.status).toBe(200);
			expect(db.peek('properties/prop-1')).toBeUndefined();
			expect(db.peek('leases/l1')).toBeUndefined();
			expect(services.storage.log.deletedPrefixes).toEqual(
				expect.arrayContaining(['leases/l1/', 'properties/prop-1/'])
			);
		});

		it('Scenario: a property whose leases have no payments still deletes, other properties untouched', async () => {
			seedPaidProperty(() => undefined);

			const result = await remove();

			expect(result).toMatchObject({ status: 200, json: { status: 'Property Deleted' } });
			expect(db.peek('properties/prop-1')).toBeUndefined();
			expect(db.peek('leases/l0')).toBeUndefined();
			expect(db.peek('leases/l1')).toBeUndefined();
			expect(db.peek('junction_user_property/tenant-1_prop-1')).toBeUndefined();
			expect(db.peek('properties/prop-2')).toBeDefined();
			expect(db.peek('leases/l2')).toBeDefined();
			expect(db.peek('leases/l2/payment_history/2026')).toBeDefined();
		});

		it('Scenario: legacy property-level payment history does not block the delete', async () => {
			seedPaidProperty(() => undefined);

			const result = await remove();

			expect(result.status).toBe(200);
			expect(db.peek('properties/prop-1/payment_history/2025')).toBeUndefined();
		});
	});

	it('Scenario: Large property with more than 500 lease invoice documents removes them all', async () => {
		seedAdmin('admin-1');
		seedProperty('prop-1');
		for (let i = 0; i < 3; i++) {
			seedLease(`l${i}`, { propertyId: 'prop-1', tenantIds: [], startDate: '2020-01-01' });
			for (let j = 0; j < 200; j++) {
				db.seed(`leases/l${i}/recorded_invoices/in_${j}`, { recordedAt: 'x' });
			}
		}

		const result = await call(deleteProperty, {
			method: 'DELETE',
			userID: 'admin-1',
			params: { propertyId: 'prop-1' }
		});

		expect(result.status).toBe(200);
		expect((await db.collection('leases').get()).size).toBe(0);
		expect((await db.collection('leases/l2/recorded_invoices').get()).size).toBe(0);
	});

	it('Scenario: Large property removes more than 500 documents', async () => {
		seedAdmin('admin-1');
		seedProperty('prop-1');
		for (let i = 0; i < 1100; i++) {
			db.seed(`maintenance/m${i}`, { propertyId: 'prop-1', status: 'Open' });
		}

		const result = await call(deleteProperty, {
			method: 'DELETE',
			userID: 'admin-1',
			params: { propertyId: 'prop-1' }
		});

		expect(result.status).toBe(200);
		expect((await db.collection('maintenance').get()).size).toBe(0);
	});

	it('Scenario: Failure responds 500, keeps the property, and repeating the delete finishes the cleanup', async () => {
		seedAdmin('admin-1');
		seedTenant('tenant-1');
		seedProperty('prop-1');
		linkTenant('tenant-1', 'prop-1');
		db.seed('maintenance/m1', { propertyId: 'prop-1', status: 'Open' });
		services.storage.bucket.mockReturnValueOnce({
			deleteFiles: async () => {
				throw new Error('storage unavailable');
			}
		});

		const failed = await call(deleteProperty, {
			method: 'DELETE',
			userID: 'admin-1',
			params: { propertyId: 'prop-1' }
		});

		expect(failed.status).toBe(500);
		expect(failed.error).toBe('The property could not be deleted. Please try again.');
		expect(db.peek('properties/prop-1')).toBeDefined();

		const retried = await call(deleteProperty, {
			method: 'DELETE',
			userID: 'admin-1',
			params: { propertyId: 'prop-1' }
		});

		expect(retried.status).toBe(200);
		expect(db.peek('properties/prop-1')).toBeUndefined();
		expect(db.peek('junction_user_property/tenant-1_prop-1')).toBeUndefined();
		expect(db.peek('maintenance/m1')).toBeUndefined();
	});

	it('Scenario: a non-admin is rejected with 401 and nothing is deleted', async () => {
		seedTenant('tenant-1');
		seedProperty('prop-1');

		const result = await call(deleteProperty, {
			method: 'DELETE',
			userID: 'tenant-1',
			params: { propertyId: 'prop-1' }
		});

		expect(result.status).toBe(401);
		expect(db.peek('properties/prop-1')).toBeDefined();
	});
});

describe('property-management: property directory (admin properties page load)', () => {
	it('Scenario: List shows all properties ordered by title', async () => {
		seedAdmin('admin-1');
		seedProperty('p-c', { title: 'Cedar' });
		seedProperty('p-a', { title: 'Aspen' });
		seedProperty('p-b', { title: 'Birch' });

		const result = await call(listLoad, { userID: 'admin-1' });

		expect(result.data.properties.map((p: { id: string }) => p.id)).toEqual(['p-a', 'p-b', 'p-c']);
		expect(result.data.properties[0].data.title).toBe('Aspen');
	});

	it('Scenario: a non-admin is rejected with 401', async () => {
		seedTenant('tenant-1');

		expect((await call(listLoad, { userID: 'tenant-1' })).status).toBe(401);
	});
});
