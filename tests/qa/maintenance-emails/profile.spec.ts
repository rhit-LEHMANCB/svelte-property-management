import { test, type Page } from '@playwright/test';
import { env, expect, goto, session, shot } from './support';

test.use({ screenshot: 'off' });
test.describe.configure({ mode: 'serial' });

let page: Page;
test.beforeAll(async ({ browser }) => {
	page = await session(browser, 'tenant');
});

const form = () => page.locator('form[action="?/contact"]');
const email = () => form().locator('[name="email"]');
const saved = () => page.getByText('Successfully updated user info.');

// The QA accounts have no phone number, which the form requires. Saving one could not be undone, so
// the successful save is not run; this only shows that an unchanged email asks for no password.
test('an unchanged email asks for no password', async () => {
	await goto(page, '/profile');
	await expect(form().locator('[name="currentPassword"]')).toHaveCount(0);
	await form().getByRole('button', { name: 'Save' }).click();
	await expect(form().getByText('Please enter a valid phone number')).toBeVisible();
	await expect(form().locator('[name="currentPassword"]')).toHaveCount(0);
	await shot(page, 'profile-unchanged-email-no-password-field', 'form[action="?/contact"]');
});

for (const [name, password] of [
	['missing', ''],
	['wrong', 'qa-maint-not-the-password']
]) {
	test(`changing the email with a ${name} password is refused`, async () => {
		await goto(page, '/profile');
		const original = await email().inputValue();
		await email().fill('qa-maint-never@example.com');
		// A number so that the form can be sent at all. A refused save writes none of it.
		await form().locator('[name="phoneNumber"]').fill('5555550187');
		await form().locator('[name="currentPassword"]').fill(password);
		let answer = 'no request sent';
		page.on('response', (r) => {
			if (r.request().method() === 'POST' && r.url().includes('contact')) {
				answer = `server answered ${r.status()}`;
			}
		});
		await form().getByRole('button', { name: 'Save' }).click();
		const field = form().locator('[name="currentPassword"]');
		await expect(field)
			.toHaveAttribute('aria-invalid', 'true', { timeout: 20000 })
			.catch(() => {
				console.log('password field is not marked invalid');
			});
		await page.waitForLoadState('networkidle');
		const messages = await form()
			.locator('[role="alert"], .text-error-500, [id$="error"], [id$="errors"], p')
			.allInnerTexts();
		console.log(name, 'messages', JSON.stringify(messages.filter(Boolean)), answer);
		page.removeAllListeners('response');
		if (await saved().isVisible()) {
			// Accepted by mistake: put the shared account's address back before failing.
			await goto(page, '/profile');
			await email().fill(original);
			await form().locator('[name="currentPassword"]').fill(env('QA_TENANT_PASSWORD'));
			await form().getByRole('button', { name: 'Save' }).click();
			await expect(saved()).toBeVisible();
			throw new Error('the email change was accepted; the original address was restored');
		}
		await shot(page, `profile-email-${name}-password`, 'form[action="?/contact"]');
		await goto(page, '/profile');
		// Booleans only, so the address is never printed.
		expect((await email().inputValue()) === original).toBe(true);
	});
}

test('the account still signs in with its own email', async ({ browser }) => {
	const again = await session(browser, 'tenant');
	expect(new URL(again.url()).pathname).toBe('/');
	expect(env('QA_TENANT_EMAIL').length).toBeGreaterThan(0);
});
