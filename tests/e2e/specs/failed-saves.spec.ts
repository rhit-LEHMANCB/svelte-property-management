import { expect, test, type Page } from '@playwright/test';
import { ADMIN, LEASE_ID, PROPERTY, TENANT } from '../support/constants';
import { adminDb } from '../support/admin';
import { signIn } from '../support/helpers';

// A save that gets no answer, or an unexpected one, says so, keeps what was typed and works on a retry.

type Case = {
	name: string;
	account: typeof ADMIN | typeof TENANT;
	path: string;
	problem: string;
	button: string;
	saved: string;
	/** Changes one field, and returns how to read it back. */
	edit: (page: Page) => Promise<{ field: ReturnType<Page['getByLabel']>; value: string }>;
};

const typed = (label: string, value: string) => async (page: Page) => {
	const field = page.getByLabel(label, { exact: true });
	await field.fill(value);
	return { field, value };
};

const cases: Case[] = [
	{
		name: 'contact info',
		account: TENANT,
		path: '/profile',
		problem: 'Your contact info could not be saved. Please try again.',
		button: 'Save',
		saved: 'Successfully updated user info.',
		edit: typed('First Name', TENANT.firstName)
	},
	{
		name: 'insurance',
		account: TENANT,
		path: '/insurance',
		problem: 'Your insurance policy could not be saved. Please try again.',
		button: 'Save',
		saved: 'Successfully updated insurance info.',
		edit: async (page) => {
			await page.getByTitle('Insurance Company Name').fill('Acme Insurance');
			await page.locator('input[name="startDate"]').fill('2026-01-01');
			await page.locator('input[name="endDate"]').fill('2099-01-01');
			const field = page.getByTitle('Policy Number');
			await field.fill('P-FAILED-SAVE');
			return { field, value: 'P-FAILED-SAVE' };
		}
	},
	{
		name: 'maintenance request',
		account: TENANT,
		path: '/maintenance',
		problem: 'Your request could not be sent. Please try again.',
		button: 'Send request',
		saved: 'Successfully added maintenance request.',
		edit: async (page) => {
			await page.getByTitle('Subject').fill('Failed save check');
			const field = page.getByTitle('Description');
			await field.fill('Typed before the connection dropped.');
			return { field, value: 'Typed before the connection dropped.' };
		}
	},
	{
		name: 'property',
		account: ADMIN,
		path: `/admin/properties/${PROPERTY.id}/edit`,
		problem: 'The property could not be saved. Please try again.',
		button: 'Save',
		saved: 'Successfully added info.',
		edit: async (page) => {
			const field = page.getByTitle('Title', { exact: true });
			await field.fill(PROPERTY.title);
			return { field, value: PROPERTY.title };
		}
	}
];

/** Makes form posts fail: first with no answer, then as a crash. Pages still load. */
async function failPosts(page: Page, how: 'no answer' | 'crash') {
	await page.unrouteAll();
	await page.route('**/*', (route) => {
		if (route.request().method() !== 'POST') return route.fallback();
		return how === 'no answer'
			? route.abort()
			: route.fulfill({
					status: 500,
					json: { type: 'error', error: { message: 'Internal Error' } }
				});
	});
}

test.describe('failed saves', () => {
	let tenant: FirebaseFirestore.DocumentData;
	let property: FirebaseFirestore.DocumentData;
	test.beforeAll(async () => {
		tenant = (await adminDb().doc(`users/${TENANT.uid}`).get()).data()!;
		property = (await adminDb().doc(`properties/${PROPERTY.id}`).get()).data()!;
	});
	test.afterAll(async () => {
		await adminDb().doc(`users/${TENANT.uid}`).set(tenant);
		await adminDb().doc(`properties/${PROPERTY.id}`).set(property);
		const requests = await adminDb()
			.collection('maintenance')
			.where('subject', '==', 'Failed save check')
			.get();
		await Promise.all(requests.docs.map((doc) => doc.ref.delete()));
	});

	for (const form of cases) {
		test(`Scenario: Save gets no answer or an unexpected one: ${form.name}`, async ({ page }) => {
			await signIn(page, form.account);
			await page.goto(form.path);
			await page.waitForLoadState('networkidle');
			const { field, value } = await form.edit(page);
			const save = page.getByRole('button', { name: form.button, exact: true });
			const problem = page.getByRole('alert').filter({ hasText: form.problem });

			for (const how of ['no answer', 'crash'] as const) {
				await failPosts(page, how);
				await save.click();
				await expect(problem, how).toBeVisible();
				await expect(field, how).toHaveValue(value);
			}

			await page.unrouteAll();
			await save.click();
			await expect(page.getByText(form.saved)).toBeVisible();
			await expect(problem).toHaveCount(0);
		});
	}

	test('Scenario: Save gets no answer or an unexpected one: lease', async ({ page }) => {
		const lease = adminDb().doc(`leases/${LEASE_ID}`);
		const before = (await lease.get()).data()!;
		try {
			await signIn(page, ADMIN);
			await page.goto(`/admin/properties/${PROPERTY.id}/leases/${LEASE_ID}`);
			await page.waitForLoadState('networkidle');
			const field = page.getByLabel('Grace days');
			await field.fill('9');
			const save = page.getByRole('button', { name: 'Save lease' });
			const problem = page
				.getByRole('alert')
				.filter({ hasText: 'The lease could not be saved. Please try again.' });

			for (const how of ['no answer', 'crash'] as const) {
				await failPosts(page, how);
				await save.click();
				// In sight without scrolling: the button is at the end of a long form.
				await expect(problem, how).toBeInViewport();
				await expect(field, how).toHaveValue('9');
			}
			expect((await lease.get()).data()?.graceDays).toBe(before.graceDays);

			await page.unrouteAll();
			await save.click();
			await expect(page).toHaveURL(/\/edit\?tab=leases$/);
			expect((await lease.get()).data()?.graceDays).toBe(9);
		} finally {
			await lease.set(before);
		}
	});

	test('Scenario: Typed early: a phone number typed before the page is interactive is kept', async ({
		page
	}) => {
		await signIn(page, TENANT);
		let release = () => {};
		const held = new Promise<void>((resolve) => (release = resolve));
		await page.route('**/*.js', async (route) => {
			await held;
			await route.continue();
		});
		await page.goto('/profile', { waitUntil: 'commit' });
		const phone = page.getByLabel('Phone Number');
		await phone.fill('(555) 555-0187');
		release();
		await expect(page.locator('html[data-hydrated]')).toBeAttached();
		await expect(phone).toHaveValue('(555) 555-0187');
		await phone.press('End');
		await expect(phone).toHaveValue('(555) 555-0187');
	});

	test('Scenario: Country code: pasting a phone number with +1 keeps every digit', async ({
		page
	}) => {
		await signIn(page, TENANT);
		await page.goto('/profile');
		await page.waitForLoadState('networkidle');
		const phone = page.getByLabel('Phone Number');
		for (const pasted of ['+1 555 555 0187', '1-555-555-0187', '555.555.0187']) {
			await phone.fill('');
			await phone.fill(pasted);
			await expect(phone).toHaveValue('(555) 555-0187');
		}
	});
});
