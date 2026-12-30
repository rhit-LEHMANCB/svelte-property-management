import { test } from '@playwright/test';
import { expect, goto, shot, signInAs } from './support';

// View only: nothing on an existing lease is changed.
test('lease with payments warns and cannot be deleted', async ({ page }) => {
	test.setTimeout(150000);
	await signInAs(page, 'admin');
	await goto(page, '/admin/properties');
	const hrefs = await page
		.locator('main a[href$="/edit"]')
		.evaluateAll((e) => e.map((x) => x.getAttribute('href')!));
	for (const href of hrefs) {
		await goto(page, `${href}?tab=leases`);
		const leases = await page
			.getByRole('link', { name: /^Edit lease from/ })
			.evaluateAll((e) => e.map((x) => x.getAttribute('href')!));
		for (const lease of leases) {
			await goto(page, lease);
			const del = page.getByRole('button', { name: 'Delete lease' });
			if (!(await del.isDisabled())) continue;
			await expect(page.getByText(/recorded payments, so it cannot be deleted/i)).toBeVisible();
			await del.scrollIntoViewIfNeeded();
			await shot(page, 'lease-with-payments-delete-disabled', false, [
				'header',
				'aside',
				'nav',
				'main input',
				'main textarea',
				'main h1 ~ *'
			]);
			return;
		}
	}
	throw new Error('no lease with payments found on the first page of properties');
});
