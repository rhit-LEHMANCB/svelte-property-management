import { test } from '@playwright/test';
import { expect, goto, shot, signInAs } from './support';

for (const mode of ['light', 'dark'] as const) {
	test(`reset and no-access pages at 375px ${mode}`, async ({ page }) => {
		test.setTimeout(90000);
		await page.setViewportSize({ width: 375, height: 700 });
		await page.emulateMedia({ colorScheme: mode });
		const check = async (slug: string) => {
			const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
			expect.soft(over).toBeLessThanOrEqual(0);
			await shot(page, `${slug}-375-${mode}`, false);
		};
		await goto(page, '/reset');
		await check('auth-reset-invalid');
		await goto(page, '/reset?mode=resetPassword&oobCode=qa-made-up');
		await page.getByLabel('New Password').fill('Qa-phone-width-9X');
		await page.getByLabel('Verify Password').fill('Qa-phone-width-9X');
		await page.getByRole('button', { name: 'Change Password' }).click();
		await expect(page.getByText(/expired or was already used/)).toBeVisible();
		await check('auth-reset-expired');
		await signInAs(page, 'tenant');
		await goto(page, '/admin/properties/qa-phone-width/edit');
		await check('errors-no-access');
		await goto(page, '/qa-phone-width');
		await check('errors-unknown');
		await page.context().clearCookies();
		await signInAs(page, 'admin');
		await goto(page, '/admin/properties/qa-phone-width/edit');
		await check('errors-missing-property');
	});
}
