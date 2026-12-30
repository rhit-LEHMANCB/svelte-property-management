import { expect, test, type Page } from '@playwright/test';
import { FieldValue } from 'firebase-admin/firestore';
import { ADMIN, TENANT } from '../support/constants';
import { adminDb } from '../support/admin';
import { signIn } from '../support/helpers';

const maria = {
	name: 'Maria Rivera',
	relationship: 'Mother',
	phoneNumber: '(555) 555-0142',
	email: 'maria@example.com'
};
const dev = { name: 'Dev Patel', relationship: 'Friend', phoneNumber: '(555) 555-0187', email: '' };

const tenantDoc = () => adminDb().doc(`users/${TENANT.uid}`);
const stored = async () => (await tenantDoc().get()).data()?.emergencyContacts;
const card = (page: Page) => page.locator('#emergency-contacts');
const group = (page: Page, name: string) => card(page).getByRole('group', { name });
const saveContacts = (page: Page) => page.getByRole('button', { name: 'Save contacts' }).click();

async function open(page: Page, path: string) {
	await page.goto(path);
	await page.waitForLoadState('networkidle');
}

async function fill(page: Page, which: string, contact: typeof maria) {
	const fields = group(page, which);
	await fields.getByLabel('Name').fill(contact.name);
	await fields.getByLabel('Relationship').fill(contact.relationship);
	await fields.getByLabel('Phone').fill(contact.phoneNumber);
	await fields.getByLabel('Email').fill(contact.email);
}

test.describe('emergency-contacts: tenant', () => {
	test.afterEach(async () => {
		await tenantDoc().update({ emergencyContacts: FieldValue.delete() });
	});

	test('Scenario: Missing, then on file, from the dashboard link', async ({ page }) => {
		await signIn(page, TENANT);
		await open(page, '/');
		const summary = page.getByRole('region', { name: 'Emergency contacts' });
		await expect(summary).toContainText('Missing');
		await summary.getByRole('link', { name: 'Add emergency contact' }).click();
		await expect(page).toHaveURL(/\/profile#emergency-contacts$/);
		await expect(card(page)).toBeInViewport();
		await page.waitForLoadState('networkidle');

		await fill(page, 'First contact', maria);
		await saveContacts(page);
		await expect(page.getByText('Emergency contacts saved.')).toBeVisible();
		expect(await stored()).toEqual([maria]);

		await open(page, '/profile');
		await expect(group(page, 'First contact').getByLabel('Name')).toHaveValue(maria.name);
		await expect(group(page, 'First contact').getByLabel('Phone')).toHaveValue(maria.phoneNumber);

		await open(page, '/');
		await expect(summary).toContainText('On file');
		await expect(summary).toContainText('Mother');
		await expect(summary).toContainText('Maria Rivera');
		await expect(summary.getByRole('link', { name: 'Update emergency contacts' })).toBeVisible();
	});

	test('Scenario: the second contact can be added and removed', async ({ page }) => {
		await tenantDoc().update({ emergencyContacts: [maria] });
		await signIn(page, TENANT);
		await open(page, '/profile');
		await expect(group(page, 'Second contact')).toHaveCount(0);

		await card(page).getByRole('button', { name: 'Add a second contact' }).click();
		await expect(group(page, 'Second contact').getByLabel('Name')).toBeFocused();
		await fill(page, 'Second contact', dev);
		await saveContacts(page);
		await expect(page.getByText('Emergency contacts saved.')).toBeVisible();
		expect(await stored()).toEqual([maria, dev]);

		await open(page, '/profile');
		await expect(group(page, 'Second contact').getByLabel('Name')).toHaveValue(dev.name);
		await card(page).getByRole('button', { name: 'Remove second contact' }).click();
		await expect(group(page, 'Second contact')).toHaveCount(0);
		await expect(card(page).getByRole('button', { name: 'Add a second contact' })).toBeFocused();
		// Removing takes effect on save.
		expect(await stored()).toEqual([maria, dev]);
		await saveContacts(page);
		await expect(page.getByText('Emergency contacts saved.')).toBeVisible();
		expect(await stored()).toEqual([maria]);
	});

	test('Scenario: field errors show on each contact, and nothing is saved', async ({ page }) => {
		await tenantDoc().update({ emergencyContacts: [maria] });
		await signIn(page, TENANT);
		await open(page, '/profile');
		await group(page, 'First contact').getByLabel('Phone').fill('');
		await card(page).getByRole('button', { name: 'Add a second contact' }).click();
		await group(page, 'Second contact').getByLabel('Name').fill('Dev Patel');
		await expect(card(page).locator('[data-field-error]')).toHaveCount(0);
		await saveContacts(page);

		await expect(group(page, 'First contact').locator('[data-field-error]')).toHaveText([
			'Please enter a valid phone number'
		]);
		await expect(group(page, 'Second contact').locator('[data-field-error]')).toHaveText([
			'Please say how you know them',
			'Please enter a valid phone number'
		]);
		// The refused save puts the focus in the empty phone field, which stays empty.
		await expect(group(page, 'First contact').getByLabel('Phone')).toBeFocused();
		await expect(group(page, 'First contact').getByLabel('Phone')).toHaveValue('');
		await expect(page.getByText('Invalid form')).toHaveCount(0);
		expect(await stored()).toEqual([maria]);

		// A removed contact takes its errors with it.
		await card(page).getByRole('button', { name: 'Remove second contact' }).click();
		await card(page).getByRole('button', { name: 'Add a second contact' }).click();
		await expect(group(page, 'Second contact').locator('[data-field-error]')).toHaveCount(0);
	});

	test('Scenario: phone numbers are formatted while typing', async ({ page }) => {
		await signIn(page, TENANT);
		await open(page, '/profile');
		await fill(page, 'First contact', { ...maria, phoneNumber: '' });
		const phone = group(page, 'First contact').getByLabel('Phone');
		// One digit too many: what shows is a valid number, so it must be accepted.
		await phone.click();
		await page.keyboard.type('55555501429');
		await expect(phone).toHaveValue('(555) 555-0142');
		await saveContacts(page);
		await expect(page.getByText('Emergency contacts saved.')).toBeVisible();
		expect(await stored()).toEqual([maria]);
	});

	test('Scenario: a country code is dropped, typed or pasted', async ({ page }) => {
		await signIn(page, TENANT);
		await open(page, '/profile');
		await fill(page, 'First contact', { ...maria, phoneNumber: '' });
		const phone = group(page, 'First contact').getByLabel('Phone');
		await phone.click();
		await page.keyboard.type('15555550142');
		await expect(phone).toHaveValue('(555) 555-0142');
		// fill() sets the whole value at once, as a paste or autofill does.
		for (const pasted of ['+1 555 555 0187', '1-555-555-0187', '555.555.0187']) {
			await phone.fill('');
			await expect(phone).toHaveValue('');
			await phone.fill(pasted);
			await expect(phone).toHaveValue('(555) 555-0187');
		}
		await saveContacts(page);
		await expect(page.getByText('Emergency contacts saved.')).toBeVisible();
		expect(await stored()).toEqual([{ ...maria, phoneNumber: '(555) 555-0187' }]);
	});

	test('Scenario: a save that gets no answer or an unexpected one says so', async ({ page }) => {
		await signIn(page, TENANT);
		await open(page, '/profile');
		await fill(page, 'First contact', maria);
		const failed = card(page).getByRole('alert');
		await page.route('**/profile?/emergency', (route) => route.abort());
		await saveContacts(page);
		await expect(failed).toHaveText(
			'Your emergency contacts could not be saved. Please try again.'
		);
		await expect(group(page, 'First contact').getByLabel('Name')).toHaveValue(maria.name);

		await page.unroute('**/profile?/emergency');
		await page.route('**/profile?/emergency', (route) =>
			route.fulfill({ status: 500, json: { type: 'error', error: { message: 'Internal Error' } } })
		);
		await saveContacts(page);
		await expect(failed).toHaveText(
			'Your emergency contacts could not be saved. Please try again.'
		);
		expect(await stored()).toBeUndefined();

		// Trying again works, and takes the message away.
		await page.unroute('**/profile?/emergency');
		await saveContacts(page);
		await expect(page.getByText('Emergency contacts saved.')).toBeVisible();
		await expect(failed).toHaveCount(0);
		expect(await stored()).toEqual([maria]);
	});

	test('Scenario: a second contact that was only tabbed through is ignored', async ({ page }) => {
		await signIn(page, TENANT);
		await open(page, '/profile');
		await fill(page, 'First contact', maria);
		await card(page).getByRole('button', { name: 'Add a second contact' }).click();
		const phone = group(page, 'Second contact').getByLabel('Phone');
		await phone.click();
		await group(page, 'Second contact').getByLabel('Email').click();
		await expect(phone).toHaveValue('');
		// Submitting from the phone field itself, with the "(" that deleting the digits can leave.
		await phone.click();
		await page.keyboard.type('5');
		await page.keyboard.press('Backspace');
		await page.keyboard.press('Enter');
		await expect(page.getByText('Emergency contacts saved.')).toBeVisible();
		await expect(group(page, 'Second contact')).toHaveCount(0);
		expect(await stored()).toEqual([maria]);
	});

	test('Scenario: saving one form keeps what is typed in the other', async ({ page }) => {
		await signIn(page, TENANT);
		await open(page, '/profile');
		await group(page, 'First contact').getByLabel('Name').fill('Half typed');
		await page.getByRole('button', { name: 'Save', exact: true }).click();
		await expect(page.getByText('Successfully updated user info.')).toBeVisible();
		await page.waitForLoadState('networkidle');
		await expect(group(page, 'First contact').getByLabel('Name')).toHaveValue('Half typed');

		await page.getByLabel('First Name').fill('Unsaved');
		await fill(page, 'First contact', maria);
		await saveContacts(page);
		await expect(page.getByText('Emergency contacts saved.')).toBeVisible();
		await page.waitForLoadState('networkidle');
		await expect(page.getByLabel('First Name')).toHaveValue('Unsaved');
		expect((await tenantDoc().get()).data()?.firstName).toBe(TENANT.firstName);
	});

	test('Scenario: Never blocking', async ({ page }) => {
		await signIn(page, TENANT);
		for (const [path, heading] of [
			['/payment', 'Payment'],
			['/maintenance', 'Maintenance']
		]) {
			await open(page, path);
			await expect(page).toHaveURL(new RegExp(`${path}$`));
			await expect(page.getByRole('heading', { level: 1 })).toContainText(heading);
		}
	});
});

test.describe('emergency-contacts: admin', () => {
	const person = (firstName: string, lastName: string, extra: Record<string, unknown> = {}) => ({
		email: `${firstName.toLowerCase()}@e2e.test`,
		firstName,
		lastName,
		phoneNumber: '+15555550199',
		permissions: 'user',
		...extra
	});
	const insurance = {
		companyName: 'Acme Insurance',
		policyNumber: 'P-123',
		startDate: '2026-01-01',
		endDate: '2099-01-01'
	};
	const users: Record<string, ReturnType<typeof person>> = {
		'e2e-ec-both': person('Bea', 'Bothmissing'),
		'e2e-ec-contact': person('Cam', 'Contactless', { insurance }),
		'e2e-ec-full': person('Fay', 'Fullfile', { insurance, emergencyContacts: [maria, dev] }),
		'e2e-ec-none': person('Leo', 'Leaseless')
	};

	test.beforeAll(async () => {
		for (const [id, data] of Object.entries(users)) await adminDb().doc(`users/${id}`).set(data);
		await adminDb()
			.doc('leases/e2e-ec-lease')
			.set({
				propertyId: 'e2e-ec-home',
				tenantIds: ['e2e-ec-both', 'e2e-ec-contact', 'e2e-ec-full'],
				rent: 1000,
				startDate: '2020-01-01',
				endDate: null,
				document: null,
				createdAt: '2020-01-01T00:00:00.000Z',
				updatedAt: '2020-01-01T00:00:00.000Z'
			});
	});

	test.afterAll(async () => {
		for (const id of Object.keys(users)) await adminDb().doc(`users/${id}`).delete();
		await adminDb().doc('leases/e2e-ec-lease').delete();
	});

	async function findUser(page: Page, name: string) {
		await page.getByRole('searchbox', { name: 'Search users' }).fill(name);
		const row = page.getByRole('row').filter({ hasText: name });
		await expect(row).toBeVisible();
		return row;
	}

	async function openEmergencyTab(page: Page, name: string) {
		const row = await findUser(page, name);
		await row.getByRole('button', { name: new RegExp(`^${name}`) }).click();
		const dialog = page.getByRole('dialog');
		await dialog.getByRole('tab', { name: 'Emergency Info' }).click();
		return dialog;
	}

	test('Scenario: the users list marks only current tenants, once each', async ({ page }) => {
		await signIn(page, ADMIN);
		await open(page, '/admin/users');

		for (const [name, items] of [
			['Bea Bothmissing', ['No insurance on file', 'No emergency contact on file']],
			['Cam Contactless', ['No emergency contact on file']],
			['Fay Fullfile', []],
			['Leo Leaseless', []]
		] as [string, string[]][]) {
			const row = await findUser(page, name);
			await expect(row.locator('.badge-icon'), name).toHaveCount(items.length > 0 ? 1 : 0);
			await expect(row.getByText(/on file$/), name).toHaveText(items);
		}
	});

	test('Scenario: Contacts on file show with links to call and write', async ({ page }) => {
		await signIn(page, ADMIN);
		await open(page, '/admin/users');
		const dialog = await openEmergencyTab(page, 'Fay Fullfile');

		await expect(dialog.getByRole('heading', { level: 3 })).toHaveText([
			/Maria Rivera\s+Mother/,
			/Dev Patel\s+Friend/
		]);
		await expect(dialog.getByRole('link', { name: maria.phoneNumber })).toHaveAttribute(
			'href',
			'tel:5555550142'
		);
		await expect(dialog.getByRole('link', { name: maria.email })).toHaveAttribute(
			'href',
			'mailto:maria@example.com'
		);
		await expect(dialog.getByRole('link', { name: dev.phoneNumber })).toBeVisible();
		// The second contact has no email, so there is one Email line.
		await expect(dialog.getByText('Email', { exact: true })).toHaveCount(1);
	});

	test('Scenario: None on file', async ({ page }) => {
		await signIn(page, ADMIN);
		await open(page, '/admin/users');
		const dialog = await openEmergencyTab(page, 'Leo Leaseless');
		await expect(dialog.getByText('No emergency contact on file')).toBeVisible();
	});

	test('Scenario: Admin profile has no card', async ({ page }) => {
		await signIn(page, ADMIN);
		await open(page, '/profile');
		await expect(page.getByRole('heading', { name: 'Contact info' })).toBeVisible();
		await expect(card(page)).toHaveCount(0);
	});
});
