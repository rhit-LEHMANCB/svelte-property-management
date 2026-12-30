import { test } from '@playwright/test';
import { A, B, CHROME, expect, goto, PROPERTY, session, shot, TAG } from './support';

// Automatic failure screenshots would not be blurred.
test.use({ screenshot: 'off', trace: 'off' });

// Run after the other specs, with QA_CLEANUP=1.
test('remove qa-nt data and verify it is gone', async ({ browser }) => {
	test.skip(process.env.QA_CLEANUP !== '1', 'cleanup runs on its own, last');
	test.setTimeout(180000);
	const page = await session(browser, 'admin');
	const dialog = () => page.getByRole('dialog');
	const find = async (path: string, text: string) => {
		await goto(page, path);
		await page.getByRole('searchbox').last().fill(text);
		await page.waitForTimeout(800);
	};
	await find('/admin/properties', PROPERTY);
	const link = page.getByRole('link', { name: PROPERTY });
	if (await link.count()) {
		const href = await link.first().getAttribute('href');
		await goto(page, `${href!.replace(/\?.*/, '')}?tab=leases`);
		await expect(page.locator('h1')).toHaveText(PROPERTY);
		const edit = page.getByRole('link', { name: /Edit lease from/ });
		while (await edit.count()) {
			await edit.first().click();
			await page.waitForURL(/\/leases\/[^/]+$/);
			await page.waitForLoadState('networkidle');
			await expect(page.locator('input[name=emails]').first()).toHaveValue(/^qa-nt-/);
			await page.getByRole('button', { name: 'Delete lease' }).click();
			await dialog().getByRole('button', { name: 'Confirm' }).click();
			await expect(page.getByText('Lease deleted.')).toBeVisible();
			await page.waitForURL(/\/edit/);
			await page.waitForLoadState('networkidle');
		}
		await find('/admin/properties', PROPERTY);
		await page.getByRole('button', { name: `Actions for ${PROPERTY}` }).click();
		await page.getByRole('menuitem', { name: 'Delete' }).click();
		await dialog().getByRole('button', { name: 'Confirm' }).click();
		await expect(page.getByText('Property Successfully Removed.')).toBeVisible();
	}
	await find('/admin/properties', TAG);
	await expect(page.getByRole('link', { name: PROPERTY })).toHaveCount(0);
	await shot(page, 'cleanup-properties', CHROME);
	for (const email of [A, B, `${TAG}-c@example.com`]) {
		await find('/admin/users', email);
		const actions = page.getByRole('button', { name: `Actions for New User (${email})` });
		// With one row left the name no longer needs telling apart, but it is still "New User".
		if (!(await actions.count())) continue;
		await actions.click();
		await page.getByRole('menuitem', { name: 'Delete' }).click();
		await expect(dialog()).toContainText(email);
		await dialog().getByRole('button', { name: 'Confirm' }).click();
		await expect(page.getByText('User Successfully Removed.').first()).toBeVisible();
	}
	await find('/admin/users', `${TAG}-`);
	await expect(page.getByText(/No results for/)).toBeVisible();
	await shot(page, 'cleanup-users', CHROME);
});
