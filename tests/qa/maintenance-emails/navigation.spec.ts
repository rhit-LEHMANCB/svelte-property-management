import { test, type Page } from '@playwright/test';
import { expect, goto, session, shot, watch } from './support';

test.use({ screenshot: 'off' });

async function aboutUs(page: Page, name: string) {
	const link = page.getByRole('link', { name: /About Us/ }).filter({ visible: true });
	await expect(link).toHaveAttribute('target', '_blank');
	await shot(page, name);
	const [popup] = await Promise.all([page.context().waitForEvent('page'), link.click()]);
	await popup.waitForLoadState('domcontentloaded');
	console.log(name, 'new tab', popup.url(), 'app', new URL(page.url()).pathname);
	expect(new URL(popup.url()).hostname.replace(/^www\./, '')).toBe('lehmanfamilyllc.com');
	expect(new URL(page.url()).host).toBe('lehman-realty-dev.web.app');
	expect(new URL(page.url()).pathname).toBe('/maintenance');
	await expect(page.getByRole('heading', { level: 1, name: 'Maintenance' })).toBeVisible();
	await popup.close();
}

test('About Us opens a new tab from the sidebar', async ({ browser }) => {
	const page = await session(browser, 'tenant');
	await goto(page, '/maintenance');
	await aboutUs(page, 'navigation-about-us-desktop');
});

test('About Us opens a new tab from the phone menu', async ({ browser }) => {
	const page = await session(browser, 'tenant', 390);
	await goto(page, '/maintenance');
	await page.getByRole('button', { name: 'Open menu' }).click();
	await expect(page.getByRole('dialog')).toBeVisible();
	await aboutUs(page, 'navigation-about-us-phone');
	await expect(page.getByRole('dialog')).toBeHidden();
});

for (const width of [1280, 390]) {
	for (const [who, paths] of [
		['tenant', ['/', '/maintenance', '/payment', '/profile', '/insurance']],
		[
			'admin',
			[
				'/admin',
				'/admin/maintenance',
				'/admin/properties',
				'/admin/users',
				'/admin/finances',
				'/profile'
			]
		]
	] as const) {
		test(`regression: ${who} pages at ${width}`, async ({ browser }) => {
			test.setTimeout(90000);
			const page = await session(browser, who, width);
			const errors = watch(page);
			for (const path of paths) {
				const res = await goto(page, path);
				expect.soft(res?.status(), path).toBe(200);
				expect.soft(new URL(page.url()).pathname).toBe(path);
				await expect.soft(page.locator('main h1')).toBeVisible();
				const overflow = await page.evaluate(
					() => document.documentElement.scrollWidth - document.documentElement.clientWidth
				);
				expect.soft(overflow, `${path} sideways scroll`).toBeLessThanOrEqual(1);
				if (path.endsWith('maintenance'))
					await shot(page, `regression-${who}-maintenance-${width}`);
			}
			console.log(who, width, 'errors', JSON.stringify(errors));
			expect.soft(errors).toEqual([]);
		});
	}
}
