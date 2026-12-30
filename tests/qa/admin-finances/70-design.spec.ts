import { type Page, test } from '@playwright/test';
import * as q from './support';

test.describe.configure({ timeout: 120_000 });

// Five rows a list keeps the full-page images small; the layout is the same.
async function finances(page: Page) {
	await q.go(page, '/admin/finances');
	for (const n of ['Outstanding', 'Properties'])
		await q.section(page, n).getByLabel('Items per page').selectOption('5');
}

test('design desktop', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await q.signInAs(page, 'admin');
	await finances(page);
	const collected = q.section(page, 'Collected by month');
	await collected
		.getByRole('group', { name: 'Collected by month' })
		.getByRole('button')
		.nth(8)
		.hover();
	await q.shot(page, 'design-finances-data-desktop');
	await q.shot(page, 'design-finances-gaps-desktop', collected);
	await q.go(page, '/admin');
	await q.shot(page, 'design-admin-home-desktop');
});

test('design phone', async ({ browser }) => {
	const ctx = await browser.newContext({
		viewport: { width: 390, height: 844 },
		hasTouch: true,
		isMobile: true
	});
	const page = await ctx.newPage();
	await q.signInAs(page, 'admin');
	await finances(page);
	console.log(
		'phone widths',
		await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
	);
	await q.shot(page, 'design-finances-data-phone');
	await q.shot(page, 'design-finances-gaps-phone', q.section(page, 'Collected by month'));
	await q.go(page, '/admin');
	await q.shot(page, 'design-admin-home-phone');
	await page
		.getByRole('button', { name: /menu|navigation/i })
		.first()
		.click();
	await page.waitForTimeout(600);
	await q.mask(page);
	await page.screenshot({ path: `${q.SHOTS}/access-control-admin-nav-phone.png`, scale: 'css' });
});
