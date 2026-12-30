import { test } from '@playwright/test';
import { expect, goto, shot, signInAs, TAG } from './support';

test('remove qa-ce data and verify it is gone', async ({ page }) => {
	test.setTimeout(120000);
	await signInAs(page, 'admin');
	const search = async (path: string, label: RegExp) => {
		await goto(page, path);
		await page.getByRole('searchbox').or(page.getByLabel(label)).first().fill(TAG);
		await page.waitForTimeout(800);
	};
	await search('/admin/properties', /search/i);
	const rows = page.getByRole('button', { name: `Actions for ${TAG}` });
	while (await rows.count()) {
		await rows.first().click();
		await page.getByRole('menuitem', { name: 'Delete' }).click();
		await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
		await expect(page.getByText('Property Successfully Removed.')).toBeVisible();
		await search('/admin/properties', /search/i);
	}
	await expect(page.locator('main a[href$="/edit"]')).toHaveCount(0);
	await shot(page, 'cleanup-properties', false, ['header', 'aside', 'nav']);
	await search('/admin/users', /search/i);
	const row = page.locator('main tr, main li').filter({ hasText: `${TAG}@example.com` });
	if (await row.count()) {
		await row
			.first()
			.getByRole('button', { name: /^Actions for/ })
			.click();
		await page.getByRole('menuitem', { name: 'Delete' }).click();
		await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
		await expect(page.getByText('User Successfully Removed.')).toBeVisible();
		await search('/admin/users', /search/i);
	}
	await expect(page.getByText(`${TAG}@example.com`)).toHaveCount(0);
});
