import { expect, test } from '@playwright/test';
import { ADMIN, PROPERTY, TENANT } from '../support/constants';
import { signIn } from '../support/helpers';

test.describe('error pages', () => {
	test('Scenario: Missing property, inside the app with a way back', async ({ page }) => {
		await signIn(page, ADMIN);
		for (const path of ['edit', 'leases/new', 'leases/nope']) {
			const response = await page.goto(`/admin/properties/e2e-no-such-property/${path}`);
			expect(response?.status(), path).toBe(404);
			// Hosting's shared cache would otherwise serve this page, with the admin's details, to others.
			expect(response?.headers()['cache-control'], path).toBe('private, no-cache');
			await expect(page.getByRole('heading', { level: 1 }), path).toHaveText('Property not found');
			await expect(page.getByRole('link', { name: 'Users' }).first(), path).toBeVisible();
		}
		await page.getByRole('link', { name: 'Back to Properties' }).click();
		await expect(page).toHaveURL(/\/admin\/properties$/);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Properties');
	});

	test('Scenario: Tenant opens an admin page: the same answer whether or not the property exists', async ({
		page
	}) => {
		await signIn(page, TENANT);
		const seen: { status?: number; text: string }[] = [];
		for (const id of [PROPERTY.id, 'e2e-no-such-property']) {
			const response = await page.goto(`/admin/properties/${id}/edit`);
			seen.push({ status: response?.status(), text: await page.getByRole('main').innerText() });
		}
		expect(seen[0].status).toBe(401);
		expect(seen[1]).toEqual(seen[0]);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('You cannot open this page');
		await page.getByRole('link', { name: 'Back to the dashboard' }).click();
		await expect(page).toHaveURL(/\/$/);
	});

	test('Scenario: Unknown address', async ({ page }) => {
		await signIn(page, TENANT);
		const response = await page.goto('/no-such-page');
		expect(response?.status()).toBe(404);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
		await expect(page.getByText('Lehman Family LLC')).toBeVisible();
		await page.getByRole('link', { name: 'Go to the home page' }).click();
		await expect(page).toHaveURL(/\/$/);
	});

	test('Scenario: Back from Stripe while the server is slow shows a loading page, then the balance', async ({
		page
	}) => {
		await signIn(page, TENANT);
		// Playwright cannot look at a page that is waiting for the next one, so the page keeps a record.
		await page.addInitScript(() => {
			if (!location.pathname.startsWith('/back-to-payment')) return;
			const start = Date.now();
			setInterval(() => {
				const painted = performance.getEntriesByName('first-contentful-paint').length > 0;
				const text = document.querySelector('[role="status"]')?.textContent;
				const link = document.querySelector('a')?.getAttribute('href');
				if (painted) {
					sessionStorage.loading = JSON.stringify({ text, link, ms: Date.now() - start });
				}
			}, 50);
		});
		await page.route('**/payment', async (route) => {
			await new Promise((resolve) => setTimeout(resolve, 2000));
			await route.continue();
		});

		await page.goto('/back-to-payment.html');
		await expect(page).toHaveURL(/\/payment$/);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText('Payment');
		const loading = JSON.parse(await page.evaluate(() => sessionStorage.loading));
		expect(loading.text).toBe('Loading your payments…');
		expect(loading.link).toBe('/payment');
		expect(loading.ms).toBeGreaterThan(1500);
	});
});
