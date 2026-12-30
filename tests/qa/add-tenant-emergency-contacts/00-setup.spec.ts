import { expect, test } from '@playwright/test';
import * as q from './support';

test.describe.configure({ timeout: 300_000 });

// Extra qa- tenants: none (no lease), ended, upcoming, current. Created only by this run.
test('setup: qa tenants and leases', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const s = q.state();
	q.save(s);
	const r = await page.request.post('/api/user/add', { data: { email: q.sink('none') } });
	console.log('add user', r.status());
	for (const [key, start, end] of [
		['ended', '2025-01-01', '2025-01-31'],
		['upcoming', '2027-03-01', '2027-03-31'],
		['current', '2026-12-01', '2027-01-31']
	]) {
		await q.go(page, '/admin/properties/add');
		await page.getByLabel('Title').fill(`qa-emerg-${s.ts}-${key}`);
		await page.getByLabel('Rent', { exact: true }).fill('100');
		await page.getByLabel('Description').fill('qa test property');
		await page.getByLabel('Bedrooms').fill('1');
		await page.getByLabel('Bathrooms').fill('1');
		await page.getByLabel('Square Feet').fill('500');
		await page.getByLabel('Street Address').fill(`qa-emerg ${key} 1 Test Way`);
		await page.getByLabel('Apartment Info').fill('1');
		await page.getByLabel('City').fill('Terre Haute');
		await page.getByLabel('State').fill('IN');
		await page.getByLabel('Zip Code').fill('47803');
		await page.getByRole('button', { name: 'Save' }).click();
		await page.waitForURL(/\/admin\/properties\/(?!add)[^/]+\/edit/);
		const pid = page.url().match(/properties\/([^/]+)\/edit/)![1];
		let n = q.state();
		n.props[key] = pid;
		q.save(n);
		await q.go(page, `/admin/properties/${pid}/leases/new`);
		await page.getByLabel('Monthly rent').fill('100');
		await page.getByLabel('Start date').fill(start);
		await page.getByLabel(/^End date/).fill(end);
		await page.locator('input[name="emails"]').first().fill(q.sink(key));
		await page.getByRole('button', { name: 'Save lease' }).click();
		const anyway = page.getByRole('button', { name: 'Save anyway' });
		await Promise.race([
			page.waitForURL(/tab=leases/),
			anyway.waitFor().then(() => anyway.click())
		]);
		await page.waitForURL(/tab=leases/);
		await page.waitForLoadState('networkidle');
		const href = await page.locator('a[href$="/payments"]').first().getAttribute('href');
		n = q.state();
		n.leases[key] = { pid, lid: href!.match(/leases\/([^/]+)\/payments/)![1] };
		q.save(n);
	}
	expect(Object.keys(q.state().leases)).toHaveLength(3);
});
