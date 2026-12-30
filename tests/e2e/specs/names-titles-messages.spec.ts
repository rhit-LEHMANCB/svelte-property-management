import { expect, test, type Page } from '@playwright/test';
import { ADMIN, PROPERTY, TENANT } from '../support/constants';
import { adminAuth, adminDb } from '../support/admin';
import { signIn } from '../support/helpers';

const COMPANY = 'Lehman Family LLC';

test.describe('page titles', () => {
	test('Scenario: Title of a page: signed out', async ({ page }) => {
		for (const [path, title] of [
			['/signin', 'Sign in'],
			['/forgot', 'Forgot password'],
			['/reset?mode=resetPassword&oobCode=made-up', 'Reset password'],
			['/reset', 'This reset link does not work']
		]) {
			await page.goto(path);
			await expect(page, path).toHaveTitle(`${title} | ${COMPANY}`);
		}
	});

	test('Scenario: Title of a page: tenant, also without a full page load', async ({ page }) => {
		await signIn(page, TENANT);
		for (const path of [
			'/',
			'/payment',
			'/profile',
			'/insurance',
			'/maintenance',
			'/admin/users'
		]) {
			await page.goto(path);
			const heading = await page.getByRole('heading', { level: 1 }).innerText();
			await expect(page, path).toHaveTitle(`${heading} | ${COMPANY}`);
		}
		await page.goto('/insurance');
		await page.waitForLoadState('networkidle');
		await page
			.getByRole('navigation', { name: 'Main' })
			.getByRole('link', { name: 'Payment' })
			.click();
		await expect(page).toHaveTitle(`Payment | ${COMPANY}`);
	});

	test('Scenario: Title of a page: admin, and error pages', async ({ page }) => {
		await signIn(page, ADMIN);
		for (const path of [
			'/admin',
			'/admin/finances',
			'/admin/maintenance',
			'/admin/properties',
			'/admin/properties/add',
			`/admin/properties/${PROPERTY.id}/edit`,
			`/admin/properties/${PROPERTY.id}/leases/new`,
			'/admin/users',
			'/admin/properties/no-such-property/edit',
			'/no-such-page'
		]) {
			await page.goto(path);
			const heading = await page.getByRole('heading', { level: 1 }).innerText();
			await expect(page, path).toHaveTitle(`${heading} | ${COMPANY}`);
		}
	});
});

test.describe('search field', () => {
	test('Scenario: One way to clear the search', async ({ page }) => {
		await signIn(page, ADMIN);
		await page.goto('/admin/users');
		await page.waitForLoadState('networkidle');
		const search = page.getByRole('searchbox', { name: 'Search users' });
		await search.fill('Tom');
		const box = (await search.boundingBox())!;
		const own = (await page.getByRole('button', { name: 'Clear search' }).boundingBox())!;

		// The browser draws its own button at the end of the text, left of the app's.
		for (let x = own.x - 4; x > own.x - 40; x -= 4) {
			await page.mouse.click(x, box.y + box.height / 2);
		}
		await expect(search).toHaveValue('Tom');

		await page.getByRole('button', { name: 'Clear search' }).click();
		await expect(search).toHaveValue('');
	});
});

test.describe('first login', () => {
	const NEW = { uid: 'e2e-first-login', email: 'first@e2e.test', password: 'E2e-First-Passw0rd' };
	test.beforeAll(async () => {
		await adminAuth()
			.createUser(NEW)
			.catch(() => undefined);
	});
	test.beforeEach(async () => {
		await adminDb().doc(`users/${NEW.uid}`).set({
			email: NEW.email,
			firstName: 'New',
			lastName: 'User',
			phoneNumber: '',
			permissions: 'user',
			isFirstLogin: true
		});
	});
	test.afterAll(async () => {
		await adminDb().doc(`users/${NEW.uid}`).delete();
		await adminAuth().deleteUser(NEW.uid);
	});

	const link = (page: Page, name: string) =>
		page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name });

	test('Scenario: Flagged user stays on the profile until it is saved', async ({ page }) => {
		await signIn(page, NEW);
		await expect(page).toHaveURL(/\/profile$/);
		await page.waitForLoadState('networkidle');
		const notice = page.getByRole('status').filter({ hasText: 'Please add your name' });
		await expect(notice).toBeVisible();
		await expect(page.getByLabel('First Name')).toHaveValue('');
		await expect(page.getByLabel('Last Name')).toHaveValue('');
		await expect(page.getByLabel('Email', { exact: true }).first()).toHaveValue(NEW.email);

		await link(page, 'Dashboard').click();
		await expect(page).toHaveURL(/\/profile$/);
		await page.goto('/maintenance');
		await expect(page).toHaveURL(/\/profile$/);
		await page.waitForLoadState('networkidle');

		const save = page.getByRole('button', { name: 'Save', exact: true });
		await save.click();
		await expect(page.getByText('Please provide a first name')).toBeVisible();

		await page.getByLabel('First Name').fill('Nora');
		await page.getByLabel('Last Name').fill('Newton');
		await page.getByLabel('Phone Number').fill('5555550144');
		await save.click();
		await expect(page.getByText('Successfully updated user info.')).toBeVisible();
		await expect(notice).toHaveCount(0);
		await expect(page.getByLabel('First Name')).toHaveValue('Nora');

		await link(page, 'Dashboard').click();
		await expect(page).toHaveURL(/\/$/);
		await expect(page.getByText('Welcome, Nora')).toBeVisible();
	});
});

test.describe('names and messages for admins', () => {
	const LEASE = 'e2e-names-lease';
	const twins = [
		{ uid: 'e2e-twin-a', email: 'twin-a@e2e.test' },
		{ uid: 'e2e-twin-b', email: 'twin-b@e2e.test' }
	];
	test.beforeAll(async () => {
		const db = adminDb();
		for (const { uid, email } of twins) {
			await db.doc(`users/${uid}`).set({
				email,
				firstName: 'New',
				lastName: 'User',
				phoneNumber: '',
				permissions: 'user'
			});
		}
		await db.doc(`leases/${LEASE}`).set({
			propertyId: PROPERTY.id,
			tenantIds: twins.map((twin) => twin.uid),
			rent: 700,
			startDate: '2020-01-01',
			endDate: '2020-01-31',
			document: null,
			deposit: null
		});
	});
	test.afterAll(async () => {
		const db = adminDb();
		await db.recursiveDelete(db.doc(`leases/${LEASE}`));
		await Promise.all(twins.map(({ uid }) => db.doc(`users/${uid}`).delete()));
	});

	test('Scenario: The save crashes, on a lease whose tenants have no name yet', async ({
		page
	}) => {
		await signIn(page, ADMIN);
		await page.goto(`/admin/properties/${PROPERTY.id}/leases/${LEASE}/payments`);
		await page.waitForLoadState('networkidle');
		await page.getByRole('button', { name: /^Record payment/ }).click();
		const dialog = page.getByRole('dialog');
		await expect(dialog.getByLabel('Paid by').getByRole('option')).toHaveText([
			'Not recorded',
			'New User (twin-a@e2e.test)',
			'New User (twin-b@e2e.test)'
		]);

		await expect(dialog.getByLabel('Date received')).not.toHaveValue('');
		await dialog.getByLabel('Amount').fill('700');
		await expect(dialog).toContainText('Owed after this payment');
		await page.route(`**/api/lease/${LEASE}/payments`, (route) =>
			route.fulfill({ status: 500, json: { message: 'Internal Error' } })
		);
		await dialog.getByRole('button', { name: 'Record payment' }).click();
		await expect(dialog.getByRole('alert')).toHaveText(
			'The payment could not be saved. Please try again.'
		);
		await expect(dialog.getByLabel('Amount')).toHaveValue('700');
	});

	test('Scenario: Two tenants without a name, recording from the Leases tab', async ({ page }) => {
		await signIn(page, ADMIN);
		await page.goto(`/admin/properties/${PROPERTY.id}/edit?tab=leases`);
		await page.waitForLoadState('networkidle');
		await page
			.getByRole('list', { name: 'Leases' })
			.locator(':scope > li')
			.filter({ hasText: 'twin-a@e2e.test' })
			.getByRole('button', { name: /^Record payment/ })
			.click();
		const dialog = page.getByRole('dialog');
		await expect(dialog.getByLabel('Paid by').getByRole('option')).toHaveText([
			'Not recorded',
			'New User (twin-a@e2e.test)',
			'New User (twin-b@e2e.test)'
		]);
		await expect(dialog).toContainText(
			'Email a receipt to New User (twin-a@e2e.test) and New User (twin-b@e2e.test)'
		);
	});

	test('Scenario: Two people without a name: the delete question says which one', async ({
		page
	}) => {
		await signIn(page, ADMIN);
		await page.goto('/admin/users');
		await page.waitForLoadState('networkidle');
		await page.getByRole('searchbox', { name: 'Search users' }).fill('twin-b');
		await page.getByRole('button', { name: 'Actions for New User (twin-b@e2e.test)' }).click();
		await page.getByRole('menuitem', { name: 'Delete' }).click();
		const question = page.getByRole('dialog').filter({ hasText: 'Are you sure' });
		await expect(question).toContainText('delete New User (twin-b@e2e.test)?');
		await question.getByRole('button', { name: 'Cancel' }).click();
		await expect(question).toHaveCount(0);

		await page.getByRole('button', { name: 'Actions for New User (twin-b@e2e.test)' }).click();
		await page.getByRole('menuitem', { name: 'View More' }).click();
		await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
		await expect(question).toContainText('delete New User (twin-b@e2e.test)?');
		await question.getByRole('button', { name: 'Cancel' }).click();
	});

	test('Scenario: Auth creation fails: an email that has an account is named as the reason', async ({
		page
	}) => {
		await signIn(page, ADMIN);
		await page.goto('/admin/users');
		await page.waitForLoadState('networkidle');
		await page.getByRole('button', { name: 'Add User' }).click();
		const dialog = page.getByRole('dialog');
		await dialog.getByRole('textbox').fill(TENANT.email);
		await dialog.getByRole('button', { name: 'Submit' }).click();
		await expect(page.getByText('An account with this email already exists.')).toBeVisible();
	});
});
