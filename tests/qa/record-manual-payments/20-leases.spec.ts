import { expect, test, type Page } from '@playwright/test';
import * as q from './support';

test.describe.configure({ timeout: 150_000 });
const C = 'leases';
const admin = (page: Page) => q.signInAs(page, 'admin');
const del = (page: Page, lid: string) => page.request.delete(`/api/lease/${lid}`);
const notice = /cannot be deleted/;

test('Delete a lease: Edit page for a lease with no payments + No payments', async ({ page }) => {
	await admin(page);
	const l = await q.lease(page, 'nopay', {
		prop: 'none',
		rent: 1500,
		start: '2025-06-01',
		end: '2025-06-30',
		tenants: ['sink']
	});
	await q.editLease(page, l);
	await expect(page.getByText(notice)).toHaveCount(0);
	const b = page.getByRole('button', { name: 'Delete lease' });
	await expect(b).toBeEnabled();
	await q.shot(page, `${C}-edit-page-for-a-lease-with-no-payments`);
	await b.click();
	await page
		.getByRole('button', { name: /confirm|^delete$|yes/i })
		.last()
		.click();
	await expect(page.getByText('Lease deleted.')).toBeVisible();
	await expect(page.locator(`a[href$="${l.lid}/payments"]`)).toHaveCount(0);
	await q.shot(page, `${C}-no-payments`);
	expect((await q.editLease(page, l))?.status()).toBe(404);
});

test('Delete a lease: Has payments + Edit page for a lease with payments', async ({ page }) => {
	await admin(page);
	const l = q.state().leases.a;
	await q.editLease(page, l);
	await expect(page.getByText(notice)).toBeVisible();
	await expect(page.getByRole('button', { name: 'Delete lease' })).toBeDisabled();
	await q.shot(page, `${C}-edit-page-for-a-lease-with-payments`);
	for (const dark of [false, true]) {
		await q.setDark(page, dark);
		const n = page.locator('[data-notice="warning"]').first();
		console.log(dark ? 'dark' : 'light', 'lease edit warning', JSON.stringify(await q.colors(n)));
		await q.shot(page, `${dark ? 'dark' : 'light'}-lease-edit-warning`, false);
	}
	await q.setDark(page, false);
	await q.paymentsPage(page, l);
	const before = await q.entries(page).count();
	const r = await del(page, l.lid);
	const body = await r.text();
	console.log(r.status(), body);
	expect(r.status()).toBe(409);
	expect(body).toMatch(/end date/i);
	await q.paymentsPage(page, l);
	await expect(q.entries(page)).toHaveCount(before);
	await q.shot(page, `${C}-has-payments`);
});

test('property-management: leases without payments are deleted with the property', async ({
	page
}) => {
	await admin(page);
	const l = await q.lease(page, 'cascade', {
		prop: 'none',
		rent: 1500,
		start: '2025-07-01',
		end: '2025-07-31',
		tenants: ['sink']
	});
	const r = await page.request.delete(`/api/property/${l.pid}`);
	console.log('cascade', r.status());
	expect(r.status()).toBe(200);
	expect((await q.leasesTab(page, l.pid))?.status()).toBe(404);
	expect((await q.editLease(page, l))?.status()).toBe(404);
	await q.go(page, '/admin/properties');
	await expect(page.getByText(`qa-manual-${q.state().ts}-none`)).toHaveCount(0);
	await q.shot(page, 'property-management-cascade', false);
});
