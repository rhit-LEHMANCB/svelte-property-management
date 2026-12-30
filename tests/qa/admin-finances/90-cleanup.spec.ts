import { expect, test } from '@playwright/test';
import * as q from './support';

test.describe.configure({ timeout: 170_000 });

test('cleanup', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const s = q.state();
	const { d, a } = s.leases;
	const corrected = await q.settle(page, d, 1200, []);
	console.log('settlement correction', corrected.status());
	for (const [k, id] of Object.entries(q.payments())) {
		if (k === 'voided') continue;
		const r = await q.voidPayment(page, d, id);
		console.log('void', k, r.status(), r.ok() ? '' : await r.text());
	}
	for (const k of ['b', 'c', 'e', 'f']) {
		const r = await page.request.delete(`/api/lease/${s.leases[k].lid}`);
		console.log('delete lease', k, s.leases[k].lid, r.status(), r.ok() ? '' : await r.text());
	}
	const r = await page.request.delete(`/api/property/${s.props.occ}`);
	console.log('delete property occ', r.status());
	for (const [k, l] of [
		['card', a],
		['vac', d]
	] as const) {
		const x = await page.request.delete(`/api/property/${s.props[k]}`);
		console.log('delete property', k, x.status(), l.lid);
	}
});

async function save(page: import('@playwright/test').Page) {
	await page.getByRole('button', { name: 'Save lease' }).click();
	const anyway = page.getByRole('button', { name: 'Save anyway' });
	await Promise.race([
		page.waitForTimeout(8000),
		anyway
			.waitFor({ timeout: 8000 })
			.then(() => anyway.click())
			.catch(() => {})
	]);
	await page.waitForTimeout(3000);
	console.log(
		'after save',
		new URL(page.url()).search,
		(await page.getByRole('alert').allInnerTexts()).join(' ').replace(/\S+@\S+/g, '***')
	);
}

test('shrink the leftover leases and take the QA tenant off', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const { d, a } = q.state().leases;
	await q.go(page, `/admin/properties/${d.pid}/leases/${d.lid}`);
	await page.getByLabel('Monthly rent').fill('1');
	await page.getByLabel(/^End date/).fill('2026-01-31');
	await page.getByLabel(/^Security deposit/).fill('');
	await page.getByLabel(/^Deposit due/).fill('');
	await page.getByLabel(/^Late fee/).fill('0');
	await save(page);
	await q.go(page, `/admin/properties/${a.pid}/leases/${a.lid}`);
	await page.locator('input[name="emails"]').first().fill(q.sink('s4'));
	await save(page);
});

test('delete unused qa accounts and check what is left', async ({ page }) => {
	await q.signInAs(page, 'admin');
	for (const n of ['s1', 's2']) {
		await q.go(page, '/admin/users');
		await page.getByPlaceholder('Search users').fill(q.sink(n));
		const menu = page.getByRole('button', { name: /^Actions for/ });
		await expect(menu).toHaveCount(1);
		await menu.click();
		await page.getByRole('menuitem', { name: 'Delete' }).click();
		await page
			.getByRole('button', { name: /confirm|delete|yes/i })
			.last()
			.click();
		await expect(page.getByText('User Successfully Removed')).toBeVisible();
		console.log('deleted account', n);
	}
	const f = await q.figures(page);
	console.log(
		f.tiles,
		f.ranges,
		f.months.Total,
		f.collected,
		f.props.filter((r) => r[0].startsWith(q.tag())),
		f.owing.filter((r) => r[0].includes('qa-fin'))
	);
	await expect(page.getByText('could not be read')).toHaveCount(0);
	const t = await page
		.context()
		.browser()!
		.newPage({ baseURL: 'https://lehman-realty-dev.web.app' });
	await q.signInAs(t, 'tenant');
	await q.go(t, '/payment');
	const mine = Object.values(q.state().leases).map((l) => l.lid);
	for (const id of mine)
		expect(await t.locator(`[data-lease="${id}"], [data-history="${id}"]`).count()).toBe(0);
});
