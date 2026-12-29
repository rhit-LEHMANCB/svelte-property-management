import { expect, test } from '@playwright/test';
import * as q from './support';

test.describe.configure({ timeout: 240_000 });

test('extra: a long void reason and two voids at once', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const l = q.state().leases.b;
	const { paymentId } = await q.apiRecord(page, l, { amount: 10, receivedDate: '2025-03-11' });
	const long = await q.apiVoid(page, l, paymentId, 'r'.repeat(501));
	const both = await Promise.all([q.apiVoid(page, l, paymentId), q.apiVoid(page, l, paymentId)]);
	console.log('long reason', long.status(), 'concurrent voids', both.map((r) => r.status()).sort());
	expect(long.status()).toBe(400);
	expect(both.map((r) => r.status()).sort()).toEqual([200, 409]);
});

test('cleanup', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const s = q.state();
	const kept = ['upcoming', 'a', 'b'];
	// 1. Void every payment still counting on this run's leases.
	for (const key of kept) {
		const l = s.leases[key];
		const url = `/admin/properties/${l.pid}/leases/${l.lid}/payments/__data.json`;
		const ids = [
			...new Set((await (await page.request.get(url)).text()).match(/"[0-9a-f]{32}"/g) ?? [])
		].map((x) => x.slice(1, -1));
		const statuses = [];
		for (const id of ids) statuses.push((await q.apiVoid(page, l, id, 'qa cleanup')).status());
		console.log('void', key, statuses.join(','));
		await q.paymentsPage(page, l);
		await expect(q.entries(page).getByRole('button', { name: /^Void / })).toHaveCount(0);
		console.log(key, (await q.balance(page).innerText()).replace(/\s+/g, ' '));
	}
	// 2. Take the QA tenant off the lease it is still on (a lease needs a tenant: a temporary one).
	const temp = `delivered+qa-manual-${s.ts}-cleanup@resend.dev`;
	await q.editLease(page, s.leases.b);
	const inputs = page.locator('input[name="emails"]');
	for (let i = 0; i < (await inputs.count()); i++)
		if ((await inputs.nth(i).inputValue()).toLowerCase() === q.tenantEmail().toLowerCase()) {
			await inputs.nth(i).fill(temp);
			await page.getByRole('button', { name: 'Save lease' }).click();
			await page.waitForTimeout(5000);
			console.log('reassigned b');
			break;
		}
	// 3. Try to delete what is left (refused for any lease with a payment, voided included).
	for (const key of kept) {
		const r = await page.request.delete(`/api/lease/${s.leases[key].lid}`);
		console.log('delete lease', key, s.leases[key].pid, s.leases[key].lid, r.status());
	}
	const r = await page.request.delete(`/api/property/${s.props.main}`);
	console.log('delete property main', s.props.main, r.status());
	// 4. Delete the temporary account.
	await q.go(page, '/admin/users');
	await page.getByPlaceholder('Search users').fill(temp);
	const menu = page.getByRole('button', { name: /^Actions for/ });
	await expect(page.getByRole('cell', { name: temp })).toBeVisible();
	await expect(menu).toHaveCount(1);
	await menu.click();
	await page.getByRole('menuitem', { name: 'Delete' }).click();
	await page
		.getByRole('button', { name: /confirm|delete|yes/i })
		.last()
		.click();
	await expect(page.getByText('User Successfully Removed')).toBeVisible();
	await page.getByPlaceholder('Search users').fill('qa-manual');
	await page.waitForTimeout(1000);
	console.log('qa-manual accounts left matching search', await menu.count());
	// 5. What the QA tenant is left with.
	await page.context().clearCookies();
	await q.signInAs(page, 'tenant');
	await q.go(page, '/payment');
	const mine = Object.values(s.leases).map((l) => l.lid);
	const seen = [];
	for (const h of await page.locator('[data-history]').all()) {
		const id = (await h.getAttribute('data-history'))!;
		if (mine.includes(id)) seen.push(id);
	}
	console.log('QA tenant still sees', seen);
	expect(seen).toEqual([]);
});
