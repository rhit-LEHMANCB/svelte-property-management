import { test } from '@playwright/test';
import { goto, signInAs } from './support';
import { failThenSave, valuesOf } from './forms';

test.beforeEach(async ({ page }) => {
	test.setTimeout(90000);
	await signInAs(page, 'tenant');
});

test('AC1 contact info (success simulated)', async ({ page }) => {
	await goto(page, '/profile');
	const form = page.locator('form[action="?/contact"]');
	await form.locator('[name=phoneNumber]').fill('(555) 555-0187');
	const data = {
		firstName: await form.locator('[name=firstName]').inputValue(),
		lastName: await form.locator('[name=lastName]').inputValue(),
		email: await form.locator('[name=email]').inputValue(),
		phoneNumber: '(555) 555-0187'
	};
	await failThenSave(page, {
		slug: 'contact',
		path: '/profile',
		button: form.getByRole('button', { name: 'Save' }),
		message: /contact info could not be saved/i,
		values: valuesOf(form),
		success: { data }
	});
});

test('AC1 emergency contacts (success simulated)', async ({ page }) => {
	await goto(page, '/profile');
	const form = page.locator('form[action="?/emergency"]');
	const names = form.locator('input:not([type=hidden])');
	if (!(await names.count())) await form.getByRole('button', { name: /add/i }).click();
	await names.first().fill('qa-kept-contact');
	await failThenSave(page, {
		slug: 'emergency',
		path: '/profile',
		button: form.getByRole('button', { name: 'Save contacts' }),
		message: /emergency contacts could not be saved/i,
		values: valuesOf(form),
		success: { data: { contacts: [] } }
	});
});

test('AC1 insurance (success simulated)', async ({ page }) => {
	await goto(page, '/insurance');
	const form = page.locator('main form');
	await form.locator('[name=companyName]').fill('qa-insurer');
	await form.locator('[name=policyNumber]').fill('qa-123');
	for (const [name, v] of [
		['startDate', '2026-01-01'],
		['endDate', '2027-01-01']
	]) {
		const input = form.getByLabel(name === 'startDate' ? 'Start Date' : 'End Date');
		const type = await input.getAttribute('type');
		await input.fill(type === 'date' ? v : `${v.slice(5, 7)}/${v.slice(8)}/${v.slice(0, 4)}`);
		await input.press('Tab');
	}
	await failThenSave(page, {
		slug: 'insurance',
		path: '/insurance',
		button: form.getByRole('button', { name: 'Save' }),
		message: /insurance policy could not be saved/i,
		values: valuesOf(form),
		success: {
			data: {
				companyName: 'qa-insurer',
				policyNumber: 'qa-123',
				startDate: new Date('2026-01-01'),
				endDate: new Date('2027-01-01')
			}
		}
	});
});

for (const width of [1280, 375]) {
	test(`AC1 maintenance request ${width} (success simulated)`, async ({ page }) => {
		await page.setViewportSize({ width, height: width === 375 ? 700 : 720 });
		if (width === 375) await page.emulateMedia({ colorScheme: 'dark' });
		await goto(page, '/maintenance');
		const form = page.locator('main form');
		await form.locator('[name=subject]').fill('qa-not-sent');
		await form.locator('[name=description]').fill('qa- text that must be kept');
		await failThenSave(page, {
			slug: width === 375 ? 'maintenance-375-dark' : 'maintenance',
			path: '/maintenance',
			button: form.getByRole('button', { name: 'Send request' }),
			message: /request could not be sent/i,
			values: valuesOf(form),
			success: { data: { subject: '', description: '' } }
		});
	});
}
