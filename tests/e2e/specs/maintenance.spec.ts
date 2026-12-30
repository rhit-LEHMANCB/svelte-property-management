import { expect, test } from '@playwright/test';
import { ADMIN, FAKE_STRIPE_URL, PROPERTY, TENANT } from '../support/constants';
import { adminDb } from '../support/admin';
import { signIn } from '../support/helpers';

const emailsAbout = async (subject: string) =>
	(
		(await (await fetch(`${FAKE_STRIPE_URL}/__emails`)).json()) as {
			to: string;
			subject: string;
			text: string;
		}[]
	).filter((email) => email.subject.includes(subject));

test.describe('maintenance-requests', () => {
	test('Scenario: a tenant submits a request, an admin closes it with a note, and the tenant sees it closed', async ({
		browser
	}) => {
		const subject = `Leaky faucet ${Date.now()}`;
		const description = 'The bathroom faucet drips all night.';
		const workDone = 'Replaced the cartridge and tested for leaks.';

		const tenantContext = await browser.newContext();
		const tenant = await tenantContext.newPage();
		const adminContext = await browser.newContext();
		const admin = await adminContext.newPage();

		// Tenant: Valid submission creates an Open request that is listed straight away.
		await signIn(tenant, TENANT);
		await tenant.goto('/maintenance');
		await tenant.waitForLoadState('networkidle');
		await tenant.getByLabel('Subject').fill(subject);
		await tenant.getByLabel('Description').fill(description);
		await tenant.getByRole('button', { name: 'Send request' }).click();
		await expect(tenant.getByText('Successfully added maintenance request.')).toBeVisible();
		const tenantOpen = tenant.getByRole('table', { name: 'open maintenance requests' });
		const tenantRequest = tenantOpen.getByRole('row').filter({ hasText: subject });
		await expect(tenantRequest).toContainText(description);
		// The "Submitted by" column of that request.
		await expect(tenantRequest.getByRole('cell').nth(2)).toHaveText('Tom Tenant');

		const [toAdmin] = await emailsAbout(subject);
		expect(toAdmin.to).toBe(ADMIN.email);
		expect(toAdmin.text).toContain(description);

		// Admin: View lists the request; Close needs a note and moves it to the closed list.
		await signIn(admin, ADMIN);
		await admin.goto('/admin/maintenance');
		await admin.waitForLoadState('networkidle');
		const adminRequest = admin
			.getByRole('table', { name: 'open maintenance requests' })
			.getByRole('row')
			.filter({ hasText: subject });
		await expect(adminRequest).toContainText(description);
		await adminRequest.getByRole('button', { name: `Close request ${subject}` }).click();
		const dialog = admin.getByRole('dialog');
		await expect(dialog).toContainText('It is emailed to the tenant who sent the request.');
		await dialog.getByRole('textbox').fill(workDone);
		await dialog.getByRole('button', { name: 'Submit' }).click();
		await expect(admin.getByText('Successfully closed request.')).toBeVisible();
		const toTenant = (await emailsAbout(subject)).filter((email) => email.to === TENANT.email);
		expect(toTenant).toHaveLength(1);
		expect(toTenant[0].text).toContain(workDone);
		await admin.getByRole('tab', { name: /^Closed/ }).click();
		await expect(
			admin
				.getByRole('table', { name: 'closed maintenance requests' })
				.getByRole('row')
				.filter({ hasText: subject })
		).toContainText(workDone);

		// Tenant: the request now shows as closed, with the work done.
		await tenant.goto('/maintenance');
		await tenant.waitForLoadState('networkidle');
		await tenant.getByRole('tab', { name: /^Closed/ }).click();
		const tenantClosed = tenant
			.getByRole('table', { name: 'closed maintenance requests' })
			.getByRole('row')
			.filter({ hasText: subject });
		// The "Work done" column of that request.
		await expect(tenantClosed.getByRole('cell').nth(3)).toHaveText(workDone);

		await tenantContext.close();
		await adminContext.close();
	});

	test('Scenario: More than 5 requests, one already closed by another admin, and a failed email', async ({
		page
	}) => {
		const tag = `Batch ${Date.now()}`;
		const add = (n: number) =>
			adminDb()
				.collection('maintenance')
				.doc(`e2e-${tag}-${n}`)
				.set({
					subject: `${tag} item-${n}`,
					description: 'Seeded',
					status: 'Open',
					propertyId: PROPERTY.id,
					propertyAddress: '1 Main St',
					submitter: 'Tom Tenant',
					submitterId: TENANT.uid,
					dateAdded: new Date()
				});
		await Promise.all([1, 2, 3, 4, 5, 6, 7].map(add));
		try {
			await signIn(page, ADMIN);
			await page.goto('/admin/maintenance');
			await page.waitForLoadState('networkidle');
			await page.getByRole('searchbox').fill(tag);
			await expect(page.getByText('Page 1 of 2')).toBeVisible();
			const close = async (n: number) => {
				await page.getByRole('searchbox').fill(`${tag} item-${n}`);
				await page.getByRole('button', { name: `Close request ${tag} item-${n}` }).click();
				const dialog = page.getByRole('dialog');
				await dialog.getByRole('textbox').fill('Fixed');
				await dialog.getByRole('button', { name: 'Submit' }).click();
			};

			await adminDb()
				.collection('maintenance')
				.doc(`e2e-${tag}-1`)
				.update({ status: 'Closed', workDone: 'First note', dateClosed: new Date() });
			await close(1);
			await expect(page.getByText('This request is already closed.')).toBeVisible();
			// The list is refreshed, so the request is gone from the open ones.
			await expect(page.getByRole('button', { name: `Close request ${tag} item-1` })).toHaveCount(
				0
			);

			await fetch(`${FAKE_STRIPE_URL}/__emails/fail-next`, { method: 'POST' });
			await close(2);
			await expect(
				page.getByText('The request is closed, but the tenant could not be emailed.')
			).toBeVisible();
		} finally {
			await Promise.all(
				[1, 2, 3, 4, 5, 6, 7].map((n) =>
					adminDb().collection('maintenance').doc(`e2e-${tag}-${n}`).delete()
				)
			);
		}
	});

	test('Scenario: Invalid form keeps an empty subject from being submitted', async ({ page }) => {
		await signIn(page, TENANT);
		await page.goto('/maintenance');
		await page.waitForLoadState('networkidle');

		await page.getByLabel('Description').fill('No subject given');
		await page.getByRole('button', { name: 'Send request' }).click();

		// Wait for the app to react (the subject field is flagged invalid) before checking that nothing
		// was submitted, so this cannot pass merely because the page had not responded yet.
		await expect(page.getByLabel('Subject')).toHaveAccessibleDescription(
			'Please provide a subject'
		);
		await expect(page.getByLabel('Subject')).toHaveAttribute('aria-invalid', 'true');
		await expect(page.getByText('Successfully added maintenance request.')).toHaveCount(0);
		await expect(page.getByLabel('Description')).toHaveValue('No subject given');
	});
});
