import { expect, test } from '@playwright/test';
import * as q from './support';

test.describe.configure({ timeout: 240_000 });

// Run first: an upcoming lease whose only payment is its deposit, alone on the property, so the
// property refusals can be checked; then the two other leases and both empty histories.
test('leases + property-management: only a deposit payment, then only a voided one', async ({
	page
}) => {
	await q.signInAs(page, 'admin');
	const l = await q.lease(page, 'upcoming', q.L.upcoming);
	const { paymentId } = await q.apiRecord(page, l, {
		amount: 500,
		receivedDate: '2026-12-01',
		applyTo: 'deposit'
	});
	for (const [stage, slug] of [
		['deposit', 'has-only-a-deposit-payment'],
		['voided', 'only-a-voided-manual-payment']
	]) {
		if (stage === 'voided') expect((await q.apiVoid(page, l, paymentId)).status()).toBe(200);
		expect((await page.request.delete(`/api/lease/${l.lid}`)).status()).toBe(409);
		const r = await page.request.delete(`/api/property/${l.pid}`);
		console.log(stage, 'property delete', r.status(), await r.text());
		expect(r.status()).toBe(409);
		expect((await q.editLease(page, l))?.status()).toBe(200);
		await expect(page.getByText(/cannot be deleted/)).toBeVisible();
		await expect(page.getByRole('button', { name: 'Delete lease' })).toBeDisabled();
		await q.shot(page, `leases-${slug}`);
	}
});

test('payment-history: No payments (admin and tenant)', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const a = await q.lease(page, 'a', q.L.a);
	await q.paymentsPage(page, a);
	await expect(page.getByText('No payments yet')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Record payment' })).toBeVisible();
	await q.shot(page, 'payment-history-admin-no-payments');
	await q.design(page, 'payments-empty');
	await q.setDark(page, true);
	await q.shot(page, 'dark-payments-empty');
	await q.setDark(page, false);

	await page.context().clearCookies();
	await q.signInAs(page, 'tenant');
	await q.go(page, '/payment');
	const h = page.locator(`[data-history="${a.lid}"]`);
	await expect(h).toContainText('No payments yet');
	await q.shotEl(page, h, 'payment-history-tenant-no-payments');
	await q.design(page, 'tenant-empty');
});
