import { expect, test } from '@playwright/test';
import * as q from './support';

test.describe.configure({ timeout: 120_000 });
const PATHS = [
	'/admin/finances',
	'/admin/finances/export',
	'/admin/finances/export?range=2026',
	'/admin/finances/__data.json'
];

test('Tenant: 401 and no figures', async ({ page }) => {
	await q.signInAs(page, 'tenant');
	for (const p of PATHS) {
		const r = await page.request.get(p, { maxRedirects: 0 });
		const body = await r.text();
		console.log('tenant', p, r.status(), r.headers()['content-type'], body.length);
		if (p.endsWith('__data.json')) expect(body).toMatch(/401/);
		else expect(r.status()).toBe(401);
		expect(body).not.toMatch(/Deposits held|grossCents|Payments with unknown|\$\d[\d,]*\.\d\d/);
	}
	await q.go(page, '/admin/finances');
	await q.shot(page, 'finance-report-tenant');
});

test('Signed out: redirected to /signin', async ({ page }) => {
	for (const p of PATHS.slice(0, 3)) {
		const r = await page.request.get(p, { maxRedirects: 0 });
		console.log('anon', p, r.status(), r.headers()['location']);
		expect([302, 303, 307]).toContain(r.status());
		expect(r.headers()['location']).toMatch(/^\/signin/);
	}
	await page.goto('/admin/finances');
	await expect(page).toHaveURL(/\/signin/);
	await page.screenshot({ path: `${q.SHOTS}/finance-report-signed-out.png`, scale: 'css' });
});

test('Card and Navigation per role', async ({ page, browser }) => {
	await q.signInAs(page, 'admin');
	await q.go(page, '/admin');
	const card = page
		.getByRole('navigation', { name: 'Admin sections' })
		.getByRole('link', { name: /Finances/ });
	await expect(card).toHaveAttribute('href', '/admin/finances');
	await q.shot(page, 'finance-report-card');
	const items = async (p: typeof page) =>
		p.evaluate(() =>
			[...document.querySelectorAll('nav:not([aria-label="Admin sections"])')]
				.filter(
					(n) =>
						(n as HTMLElement).offsetParent !== null || getComputedStyle(n).position === 'fixed'
				)
				.map((n) => [...n.querySelectorAll('a')].map((a) => a.textContent!.trim()))
		);
	console.log('admin nav', JSON.stringify(await items(page)));
	await page.screenshot({
		path: `${q.SHOTS}/access-control-navigation-per-role-admin.png`,
		scale: 'css'
	});
	await card.click();
	await expect(page).toHaveURL(/\/admin\/finances$/);
	const t = await (await browser.newContext()).newPage();
	await q.signInAs(t, 'tenant');
	await q.go(t, '/payment');
	console.log('tenant nav', JSON.stringify(await items(t)));
	await expect(t.getByRole('link', { name: 'Finances' })).toHaveCount(0);
	await t.screenshot({
		path: `${q.SHOTS}/access-control-navigation-per-role-tenant.png`,
		scale: 'css',
		mask: [t.getByText(/@/), t.locator('main')]
	});
});

test('Stripe fees stay private: Tenant payment history', async ({ page }) => {
	await q.signInAs(page, 'tenant');
	const html = await (await page.request.get('/payment')).text();
	const data = await (await page.request.get('/payment/__data.json')).text();
	// Booleans, so that a failure never prints the response, which holds account details.
	expect(data.includes('feeCents'), 'payment history is in the response').toBe(true);
	for (const body of [html, data]) {
		expect(/stripe_?fee|feeStatus|balance_?transaction|net_?cents/i.test(body)).toBe(false);
		expect(/\b3017\b|\b30\.17\b|\b999\.83\b|\b99983\b/.test(body)).toBe(false);
	}
	await q.go(page, '/payment');
	const h = page.locator('[data-history]').first();
	await expect(h).toContainText('+ $120.00 fee');
	await expect(page.locator('main')).not.toContainText(/Stripe fee|\$30\.17/i);
	// The tenant's history is on a property that is not QA data: hide its heading.
	await h.evaluate((el) => {
		el.querySelectorAll('h2, h3, h4').forEach((x) => {
			if (!x.textContent!.includes('qa-')) x.textContent = '[property]';
		});
	});
	await q.shot(page, 'stripe-fees-tenant-payment-history', h);
});

test('regression: top-level pages per role', async ({ page, browser }) => {
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	page.on('console', (m) => m.type() === 'error' && errors.push(m.text().slice(0, 200)));
	await q.signInAs(page, 'admin');
	for (const p of [
		'/admin',
		'/admin/properties',
		'/admin/users',
		'/admin/maintenance',
		'/admin/finances',
		'/profile'
	]) {
		const r = await q.go(page, p);
		console.log('admin', p, r!.status());
		expect(r!.status()).toBe(200);
		await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
	}
	const t = await (await browser.newContext()).newPage();
	t.on('pageerror', (e) => errors.push(e.message));
	await q.signInAs(t, 'tenant');
	for (const p of ['/', '/maintenance', '/payment', '/profile', '/insurance']) {
		const r = await q.go(t, p);
		console.log('tenant', p, r!.status());
		expect(r!.status()).toBe(200);
	}
	console.log('errors', errors);
});
