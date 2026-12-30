import { expect, test, type Page } from '@playwright/test';
import { ADMIN } from '../support/constants';
import { adminDb } from '../support/admin';
import { signIn } from '../support/helpers';

/** The users list shows a page at a time; searching keeps a row on screen however many users exist. */
const findUser = (page: Page, name: string) =>
	page.getByRole('searchbox', { name: 'Search users' }).fill(name);

const user = (firstName: string, lastName: string, extra: Record<string, unknown> = {}) => ({
	email: `${firstName.toLowerCase()}@e2e.test`,
	firstName,
	lastName,
	phoneNumber: '+15555550199',
	permissions: 'user',
	...extra
});

test.describe('renters-insurance: admin visibility', () => {
	test.beforeAll(async () => {
		const db = adminDb();
		await db.doc('users/e2e-insured').set(
			user('Ivy', 'Insured', {
				emergencyContacts: [
					{
						name: 'Ina Insured',
						relationship: 'Sister',
						phoneNumber: '(555) 555-0142',
						email: ''
					}
				],
				insurance: {
					companyName: 'Acme Insurance',
					policyNumber: 'P-123',
					startDate: '2026-01-01',
					endDate: '2027-01-01'
				}
			})
		);
		await db.doc('users/e2e-uninsured').set(user('Una', 'Uninsured'));
		await db.doc('users/e2e-uninsured-past').set(user('Pat', 'Pastrenter'));
		await db.doc('users/e2e-uninsured-soon').set(user('Sol', 'Soonrenter'));
		await db.doc('users/e2e-uninsured-none').set(user('Nia', 'Neverrenter'));
		// Only tenants on a current lease are marked.
		const lease = (tenantIds: string[], startDate: string, endDate: string | null = null) => ({
			propertyId: 'e2e-insurance-home',
			tenantIds,
			rent: 1000,
			startDate,
			endDate,
			document: null,
			createdAt: '2020-01-01T00:00:00.000Z',
			updatedAt: '2020-01-01T00:00:00.000Z'
		});
		await db
			.doc('leases/e2e-insurance-now')
			.set(lease(['e2e-insured', 'e2e-uninsured'], '2020-01-01'));
		await db
			.doc('leases/e2e-insurance-past')
			.set(lease(['e2e-uninsured-past'], '2020-01-01', '2020-12-31'));
		await db.doc('leases/e2e-insurance-soon').set(lease(['e2e-uninsured-soon'], '2090-01-01'));
	});

	test.afterAll(async () => {
		const db = adminDb();
		for (const id of ['now', 'past', 'soon']) await db.doc(`leases/e2e-insurance-${id}`).delete();
		for (const id of ['insured', 'uninsured', 'uninsured-past', 'uninsured-soon', 'uninsured-none'])
			await db.doc(`users/e2e-${id}`).delete();
	});

	test('Scenario: Missing-insurance flag appears only on current tenants without a policy', async ({
		page
	}) => {
		await signIn(page, ADMIN);
		await page.goto('/admin/users');
		await page.waitForLoadState('networkidle');

		const insured = page.getByRole('row').filter({ hasText: 'Ivy Insured' });
		const uninsured = page.getByRole('row').filter({ hasText: 'Una Uninsured' });
		await findUser(page, 'Una Uninsured');
		await expect(uninsured).toBeVisible();
		await expect(uninsured.locator('.badge-icon', { hasText: '!' })).toBeVisible();
		await expect(uninsured).toContainText('No insurance on file');
		await findUser(page, 'Ivy Insured');
		await expect(insured).toBeVisible();
		await expect(insured.locator('.badge-icon', { hasText: '!' })).toHaveCount(0);

		for (const name of ['Pat Pastrenter', 'Sol Soonrenter', 'Nia Neverrenter']) {
			await findUser(page, name);
			const row = page.getByRole('row').filter({ hasText: name });
			await expect(row).toBeVisible();
			await expect(row.locator('.badge-icon')).toHaveCount(0);
			await expect(row).not.toContainText('on file');
		}
	});

	test('Scenario: Policy on file shows company, policy number and effective dates', async ({
		page
	}) => {
		await signIn(page, ADMIN);
		await page.goto('/admin/users');
		await page.waitForLoadState('networkidle');

		await findUser(page, 'Ivy Insured');
		await page
			.getByRole('row')
			.filter({ hasText: 'Ivy Insured' })
			.getByRole('button', { name: /^Ivy Insured/ })
			.click();
		const dialog = page.getByRole('dialog');
		await dialog.getByRole('tab', { name: 'Insurance' }).click();

		await expect(dialog.getByText('Company Name: Acme Insurance')).toBeVisible();
		await expect(dialog.getByText('Policy Number: P-123')).toBeVisible();
		await expect(dialog.getByText('Effective from 2026-01-01 to 2027-01-01')).toBeVisible();
	});

	test('Scenario: No policy shows "No insurance info"', async ({ page }) => {
		await signIn(page, ADMIN);
		await page.goto('/admin/users');
		await page.waitForLoadState('networkidle');

		await findUser(page, 'Una Uninsured');
		await page
			.getByRole('row')
			.filter({ hasText: 'Una Uninsured' })
			.getByRole('button', { name: /^Una Uninsured/ })
			.click();
		const dialog = page.getByRole('dialog');
		await dialog.getByRole('tab', { name: 'Insurance' }).click();

		await expect(dialog.getByText('No insurance info')).toBeVisible();
	});
});
