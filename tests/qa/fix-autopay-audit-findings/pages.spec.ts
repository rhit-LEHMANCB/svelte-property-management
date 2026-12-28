import { expect, test, type Page } from '@playwright/test';
import { open, shot, signInAs } from './support';

test.use({ screenshot: 'off' });
test.describe.configure({ mode: 'serial' });

const addresses = (page: Page) => page.getByText(/Lakeshore|QA Way/);

test('tenant payment page: balance, breakdown and autopay wording', async ({ page }) => {
	await signInAs(page, 'tenant');
	await open(page, '/payment');
	const leases = page.locator('[data-lease]');
	await expect(leases.first()).toBeVisible();
	const text = await page.locator('main').innerText();
	console.log(
		'leases',
		await leases.count(),
		'retry/failure status lines',
		(text.match(/did not go through|try again|could not charge|is processing/gi) ?? []).length
	);
	await expect(page.getByRole('heading', { name: 'Autopay' })).toBeVisible();
	await expect(page.locator('main')).toContainText('we charge it on each due date');
	await shot(page, page.locator('main'), 'payment-tenant-desktop', [addresses(page)]);
});

test('admin home and lease pages: autopay state and late fees', async ({ page }) => {
	await signInAs(page, 'admin');
	await open(page, '/admin');
	const attention = page.getByRole('region', { name: 'Needs attention' });
	console.log('attention:', (await attention.innerText()).replace(/\n+/g, ' | '));
	await shot(page, attention, 'admin-needs-attention');
	await open(page, '/admin/properties');
	const hrefs = await page
		.locator('a[href*="/edit"]')
		.evaluateAll((links) => [...new Set(links.map((a) => a.getAttribute('href')!.split('?')[0]))]);
	let statuses = 0;
	let enrolled = 0;
	let fees = 0;
	for (const href of hrefs) {
		await open(page, `${href}?tab=leases`);
		statuses += await page.getByText(/^Autopay (failed|gave up|payment from)/).count();
		enrolled += await page.getByRole('list', { name: 'Autopay' }).count();
		const list = page.getByRole('list', { name: 'Late fees' });
		if (await list.count()) {
			fees += await list.getByRole('listitem').count();
			const billing = page.getByLabel('Billing', { exact: true }).filter({ has: list });
			await shot(page, billing.first(), 'admin-lease-late-fees');
		}
	}
	console.log('properties', hrefs.length, 'charge statuses', statuses, 'enrolled', enrolled);
	console.log('late fee rows', fees);
});
