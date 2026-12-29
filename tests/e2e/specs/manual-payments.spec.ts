import { expect, test, type Page } from '@playwright/test';
import { ADMIN, FAKE_STRIPE_URL } from '../support/constants';
import { adminAuth, adminDb } from '../support/admin';
import { contrastViolations } from '../support/contrast';
import { signIn } from '../support/helpers';

// manual-payments and payment-history in the browser: recording a check or cash on a lease, voiding
// it, and what the tenants see. The lease ended in 2025, so what it owes does not depend on today.
const PROPERTY_ID = 'e2e-manual-property';
const LEASE = 'e2e-manual-lease';
const ALEX = { uid: 'e2e-alex', email: 'alex@e2e.test', password: 'E2e-Alex-Passw0rd' };
const SAM = { uid: 'e2e-sam', email: 'sam@e2e.test', password: 'E2e-Sam-Passw0rd' };
const PAYMENTS_PAGE = `/admin/properties/${PROPERTY_ID}/leases/${LEASE}/payments`;

/** A color with some chroma; the neutral greys have 0. */
const TINTED = /^oklch\(\S+ 0?\.\d*[1-9]/;

const leaseRef = () => adminDb().doc(`leases/${LEASE}`);
type Email = { to: string; subject: string; text: string };
const emails = async () => (await (await fetch(`${FAKE_STRIPE_URL}/__emails`)).json()) as Email[];

/** January paid by card, February's $1,500.00 rent and its $75.00 late fee owed. */
async function resetLease() {
	const db = adminDb();
	await db.recursiveDelete(leaseRef());
	await leaseRef().set({
		propertyId: PROPERTY_ID,
		tenantIds: [ALEX.uid, SAM.uid],
		rent: 1500,
		startDate: '2025-01-01',
		endDate: '2025-02-28',
		document: null,
		deposit: { amount: 500, dueDate: '2025-01-01' },
		lateFee: 75,
		graceDays: 5,
		lateFeesFrom: '2025-01-01'
	});
	await leaseRef()
		.collection('payment_history')
		.doc('2025')
		.set({
			January: {
				remainingBalance: 0,
				transactions: [
					{
						amount: 1500,
						fee: 45,
						date: new Date('2025-01-02T17:00:00Z'),
						invoiceId: 'in_jan',
						payerUid: SAM.uid,
						method: 'autopay-card'
					}
				]
			}
		});
	await leaseRef()
		.collection('deposit')
		.doc('ledger')
		.set({
			paid: 500,
			transactions: [
				{ amount: 500, date: new Date('2025-01-01T17:00:00Z'), invoiceId: 'in_deposit' }
			]
		});
	await leaseRef().collection('late_fees').doc('2025-02').set({
		amount: 75,
		paid: 0,
		chargedAt: '2025-02-07T11:00:00.000Z',
		chargedBy: 'daily-job',
		dueDate: '2025-02-07'
	});
	await fetch(`${FAKE_STRIPE_URL}/__emails`, { method: 'DELETE' });
}

const leaseItem = (page: Page) =>
	page
		.getByRole('list', { name: 'Leases' })
		.locator(':scope > li')
		.filter({ hasText: '2025-01-01' });
const dialogOf = (page: Page) => page.getByRole('dialog');
const splitOf = (page: Page) => dialogOf(page).getByRole('region', { name: /applied/ });
const save = (page: Page) => dialogOf(page).getByRole('button', { name: 'Record payment' });
const payments = (page: Page) =>
	page.getByRole('list', { name: 'Payments' }).locator(':scope > li');

async function openLeases(page: Page) {
	await signIn(page, ADMIN);
	await page.goto(`/admin/properties/${PROPERTY_ID}/edit?tab=leases`);
	await page.waitForLoadState('networkidle');
}
async function openPayments(page: Page) {
	await signIn(page, ADMIN);
	await page.goto(PAYMENTS_PAGE);
	await page.waitForLoadState('networkidle');
}
/** Opens the form and enters a $1,500.00 check received within February's grace period. */
async function enterCheck(page: Page) {
	await page.getByRole('button', { name: /^Record payment/ }).click();
	const dialog = dialogOf(page);
	// Starts at today, once the server has said which day it is.
	await expect(dialog.getByLabel('Date received')).not.toHaveValue('');
	await dialog.getByLabel('Amount').fill('1500');
	await dialog.getByLabel('Date received').fill('2025-02-04');
	await dialog.getByLabel('Check number').fill('1042');
	await dialog.getByLabel('Paid by').selectOption('Alex Rivera');
	await dialog.getByLabel('Private note').fill('Dropped off at the office.');
	await expect(splitOf(page)).toContainText('Owed after this payment');
	return dialog;
}

test.describe('manual payments', () => {
	test.beforeAll(async () => {
		const db = adminDb();
		await db.doc(`properties/${PROPERTY_ID}`).set({
			title: 'E2E Ledger Duplex',
			description: 'Manual payments test property',
			bedrooms: 2,
			bathrooms: 1,
			squareFeet: 900,
			rent: 1500,
			streetAddress: '12 Maple Court',
			apartmentInfo: '',
			city: 'Terre Haute',
			state: 'IN',
			zip: '47803'
		});
		for (const [user, firstName, lastName] of [
			[ALEX, 'Alex', 'Rivera'],
			[SAM, 'Sam', 'Chen']
		] as const) {
			await adminAuth()
				.createUser(user)
				.catch(() => undefined);
			await db.doc(`users/${user.uid}`).set({
				email: user.email,
				firstName,
				lastName,
				phoneNumber: '+15555550170',
				permissions: 'user',
				stripeID: `cus_${user.uid}`
			});
		}
	});
	test.beforeEach(resetLease);

	test('Scenario: From the Leases tab: a check received on time, recorded late', async ({
		page
	}) => {
		await openLeases(page);
		await expect(leaseItem(page)).toContainText('$1,575.00');
		const dialog = await enterCheck(page);
		await expect(dialog).toContainText('12 Maple Court, Terre Haute. Owed now: $1,575.00');

		const split = splitOf(page);
		const waive = split.getByRole('checkbox', { name: /Waive the \$75\.00 late fee for February/ });
		await expect(waive).toBeChecked();
		await expect(split.getByRole('listitem')).toHaveText([/Rent for February 2025\s*\$1,500\.00/]);
		await expect(split).toContainText(/Owed after this payment\s*\$0\.00/);

		// Unticked, the fee takes its part of the payment; the box keeps the focus meanwhile.
		await waive.focus();
		await page.keyboard.press('Space');
		await expect(split.getByRole('listitem')).toHaveText([
			/Late fee for February 2025\s*\$75\.00/,
			/Rent for February 2025\s*\$1,425\.00/
		]);
		await expect(split).toContainText(/Owed after this payment\s*\$75\.00/);
		await expect(waive).toBeFocused();
		await page.keyboard.press('Space');
		await expect(split).toContainText(/Owed after this payment\s*\$0\.00/);

		await expect(
			dialog.getByRole('checkbox', { name: 'Email a receipt to Alex Rivera and Sam Chen' })
		).toBeChecked();
		await save(page).click();
		await expect(dialog).toHaveCount(0);
		await expect(page.getByText('Payment of $1,500.00 recorded.')).toBeVisible();
		await expect(leaseItem(page).getByText('$0.00', { exact: true })).toBeVisible();
		await expect(leaseItem(page)).toContainText('Waived');
		await expect(page).toHaveURL(/tab=leases/);

		const sent = await emails();
		expect(sent.map((email) => [email.to, email.subject])).toEqual([
			[ALEX.email, 'Payment received'],
			[SAM.email, 'Payment received']
		]);
		expect(sent[0].text).toContain('Lehman Family LLC');
		expect(sent[0].text).not.toMatch(/1042|Dropped off|Ada/);
	});

	test('Scenario: Bounced check: the Payments page lists it, voids it and owes it again', async ({
		page
	}) => {
		await openLeases(page);
		await leaseItem(page)
			.getByRole('link', { name: /^Payments/ })
			.click();
		await expect(page).toHaveURL(new RegExp(`${PAYMENTS_PAGE}$`));
		await page.waitForLoadState('networkidle');
		await enterCheck(page);
		await save(page).click();

		await expect(payments(page)).toHaveCount(3);
		const check = payments(page).first();
		await expect(check).toContainText('Check #1042');
		await expect(check).toContainText('Feb 4, 2025');
		await expect(check).toContainText('Late fee for February 2025 waived');
		await expect(check).toContainText('Paid by Alex Rivera');
		await expect(check).toContainText('Recorded by Ada Admin on');
		await expect(check).toContainText('Note: Dropped off at the office.');
		await expect(payments(page).nth(1)).toContainText('Autopay (card)');
		await expect(payments(page).nth(1)).toContainText('+ $45.00 fee');
		await expect(payments(page).nth(2)).toContainText('Online');
		// Only the check can be voided.
		await expect(page.getByRole('button', { name: /^Void/ })).toHaveCount(1);

		await check.getByRole('button', { name: 'Void Check #1042 payment of $1,500.00' }).click();
		const dialog = dialogOf(page);
		await expect(dialog).toContainText('Check #1042 for $1,500.00, received Feb 4, 2025.');
		await expect(dialog).toContainText(
			'This lease will owe $1,575.00 again: rent for February 2025 ($1,500.00) and the late fee waived with this payment ($75.00).'
		);
		const reason = dialog.getByLabel('Reason');
		await dialog.getByRole('button', { name: 'Void payment' }).click();
		await expect(reason).toHaveAccessibleDescription('Enter a reason.');
		await expect(reason).toBeFocused();
		await reason.fill('Check returned');
		await dialog.getByRole('button', { name: 'Void payment' }).click();

		await expect(dialog).toHaveCount(0);
		await expect(page.getByText('Payment voided.')).toBeVisible();
		await expect(check).toContainText(/Voided\sby Ada Admin on[^:]+: Check returned/);
		await expect(page.getByRole('button', { name: /^Void/ })).toHaveCount(0);
		await expect(page.locator('[data-card]').filter({ hasText: 'Balance' })).toContainText(
			'$1,575.00'
		);
		expect((await emails()).at(-1)).toMatchObject({ subject: 'Payment voided' });
	});

	test('field errors show next to their fields and nothing typed is lost', async ({ page }) => {
		await openPayments(page);
		await page.getByRole('button', { name: 'Record payment' }).click();
		const dialog = dialogOf(page);
		const amount = dialog.getByLabel('Amount');
		await expect(dialog.getByLabel('Date received')).not.toHaveValue('');
		await expect(dialog.locator('[data-field-error]')).toHaveCount(0);

		await dialog.getByRole('radio', { name: 'Other' }).check();
		await expect(save(page)).toBeEnabled();
		await save(page).click();
		await expect(amount).toHaveAccessibleDescription(/Enter an amount/);
		await expect(amount).toBeFocused();
		await expect(dialog.getByLabel('Description')).toHaveAccessibleDescription(/Money order/);

		await amount.fill('600');
		await dialog.getByLabel('Pays for').selectOption('Late fees only');
		await dialog.getByLabel('Date received').fill('2999-01-01');
		await expect(amount).toHaveAccessibleDescription('At most $75.00 is owed for late fees.');
		await expect(dialog.getByLabel('Date received')).toHaveAccessibleDescription(
			'The date cannot be in the future.'
		);
		await dialog.getByLabel('Date received').fill('2025-02-20');
		await expect(amount).toHaveAccessibleDescription('At most $75.00 is owed for late fees.');
		await expect(splitOf(page)).toHaveCount(0);

		await dialog.getByLabel('Description').fill('Money order');
		await dialog.getByLabel('Pays for').selectOption('Rent only');
		await expect(splitOf(page)).toContainText(/Rent for February 2025\s*\$600\.00/);
		await save(page).click();
		await expect(payments(page).first()).toContainText('Money order');
	});

	test('Scenario: Balance changed meanwhile: the new split is shown and can then be saved', async ({
		page
	}) => {
		await openPayments(page);
		const dialog = await enterCheck(page);
		await leaseRef()
			.collection('payment_history')
			.doc('2025')
			.set(
				{
					February: {
						remainingBalance: 500,
						transactions: [{ amount: 1000, date: new Date('2025-02-10T17:00:00Z') }]
					}
				},
				{ merge: true }
			);
		await save(page).click();
		await expect(dialog.getByRole('alert')).toContainText(
			'What this lease owes has changed since you opened this form. Nothing was saved.'
		);
		await expect(dialog.getByLabel('Check number')).toHaveValue('1042');
		await expect(splitOf(page)).toContainText(/Credit toward future rent\s*\$1,000\.00/);
		expect((await leaseRef().collection('manual_payments').get()).size).toBe(0);
		await save(page).click();
		await expect(dialog).toHaveCount(0);
		expect((await leaseRef().collection('manual_payments').get()).size).toBe(1);
	});

	test('Scenario: Bank payment processing and paying ahead: warned, and still saved', async ({
		page
	}) => {
		await leaseRef().collection('bank_payments').doc('e2emanualbank1').set({
			uid: SAM.uid,
			amountCents: 150000,
			feeCents: 500,
			state: 'pending',
			createdAt: '2026-10-16T15:00:00.000Z',
			startedAt: '2026-10-16T15:00:00.000Z',
			startedDay: '2026-10-16'
		});
		await openPayments(page);
		await page.getByRole('button', { name: 'Record payment' }).click();
		const dialog = dialogOf(page);
		await expect(dialog.getByRole('status')).toContainText(
			'A bank payment of $1,500.00 is already being processed on this lease.'
		);
		await dialog.getByRole('radio', { name: 'Cash' }).check();
		await dialog.getByLabel('Amount').fill('3000');
		await expect(splitOf(page).getByRole('listitem')).toHaveText([
			/Late fee for February 2025\s*\$75\.00/,
			/Rent for February 2025\s*\$1,500\.00/,
			/Credit toward future rent\s*\$1,425\.00/
		]);
		await dialog.getByRole('checkbox', { name: /Email a receipt/ }).uncheck();
		await save(page).click();
		await expect(page.getByText('Payment of $3,000.00 recorded.')).toBeVisible();
		expect(await emails()).toEqual([]);
	});

	test('Scenario: Email fails, and a failed save keeps the form', async ({ page }) => {
		await openPayments(page);
		const dialog = await enterCheck(page);
		const url = `**/api/lease/${LEASE}/payments`;
		await page.route(url, (route) => route.abort());
		await save(page).click();
		await expect(dialog.getByRole('alert')).toContainText('The payment could not be saved.');
		await expect(dialog.getByLabel('Amount')).toHaveValue('1500');
		await page.unroute(url);

		await fetch(`${FAKE_STRIPE_URL}/__emails/fail-next`, { method: 'POST' });
		await save(page).click();
		await expect(
			page.getByText(
				/Payment recorded, but the receipt to (Alex Rivera|Sam Chen) could not be sent\./
			)
		).toBeVisible();
		await expect(payments(page)).toHaveCount(3);
	});

	test('a save that fails after the form was closed is still reported', async ({ page }) => {
		await openPayments(page);
		const dialog = await enterCheck(page);
		await expect(dialog).toHaveAccessibleDescription(/12 Maple Court.*Owed now: \$1,575\.00/);
		let release = () => {};
		const held = new Promise<void>((resolve) => (release = resolve));
		await page.route(`**/api/lease/${LEASE}/payments`, async (route) => {
			await held;
			await route.abort();
		});
		await save(page).click();
		await page.keyboard.press('Escape');
		await expect(dialog).toHaveCount(0);
		release();
		await expect(page.getByText('The payment could not be saved.')).toBeVisible();
		await expect(payments(page)).toHaveCount(2);
	});

	test('edits made while a save is refused get their own split', async ({ page }) => {
		await openPayments(page);
		const dialog = await enterCheck(page);
		let release = () => {};
		const held = new Promise<void>((resolve) => (release = resolve));
		await page.route(`**/api/lease/${LEASE}/payments`, async (route) => {
			await held;
			await route.continue();
		});
		// The late fee is waived elsewhere, so the server refuses the split that was shown.
		await leaseRef()
			.collection('late_fees')
			.doc('2025-02')
			.update({ waivedAt: '2025-02-08T12:00:00.000Z', waivedBy: ADMIN.uid });
		await save(page).click();
		await dialog.getByLabel('Amount').fill('1000');
		release();
		await expect(dialog).toContainText('What this lease owes has changed');
		await expect(splitOf(page)).toContainText('$500.00');
		await expect(save(page)).toBeEnabled();
	});

	test('Scenario: No payments: both pages say so, and the admin can still record one', async ({
		page
	}) => {
		await adminDb().recursiveDelete(leaseRef().collection('payment_history'));
		await adminDb().recursiveDelete(leaseRef().collection('deposit'));
		await openPayments(page);
		await expect(page.getByText('No payments yet')).toBeVisible();
		await expect(page.getByRole('button', { name: 'Record payment' })).toBeEnabled();

		await page.context().clearCookies();
		await signIn(page, SAM);
		await page.goto('/payment');
		await expect(page.getByText('No payments yet.')).toBeVisible();
		await expect(payments(page)).toHaveCount(0);
	});

	test('Scenario: tenants see recorded and voided payments, but nothing private', async ({
		page
	}) => {
		await openPayments(page);
		await enterCheck(page);
		await save(page).click();
		await page.getByRole('button', { name: /^Void/ }).click();
		await dialogOf(page).getByLabel('Reason').fill('Check returned');
		await dialogOf(page).getByRole('button', { name: 'Void payment' }).click();
		await expect(page.getByText('Payment voided.')).toBeVisible();

		await page.context().clearCookies();
		await signIn(page, SAM);
		await page.goto('/payment');
		const html = await page.content();
		const data = await page.evaluate(async () => (await fetch('/payment/__data.json')).text());
		for (const source of [html, data]) {
			expect(source).toContain('Check returned');
			expect(source).not.toMatch(/1042|Dropped off|Ada|e2e-admin/);
		}
		const check = payments(page).first();
		await expect(check).toContainText(/^\s*Check\s+Void\s+Feb 4, 2025/);
		await expect(check).toContainText('Paid by Alex Rivera');
		await expect(check).toContainText(/Voided on[^:]+: Check returned/);
		await expect(page.getByRole('button', { name: 'Open the Stripe portal' })).toBeVisible();
	});

	test('Scenario: More than ten', async ({ page }) => {
		await leaseRef()
			.collection('payment_history')
			.doc('2025')
			.set({
				January: {
					remainingBalance: 0,
					transactions: Array.from({ length: 13 }, (_, i) => ({
						amount: 100 + i,
						date: new Date(Date.UTC(2025, 0, i + 2, 17)),
						invoiceId: `in_${i}`
					}))
				}
			});
		await signIn(page, ALEX);
		await page.goto('/payment');
		await page.waitForLoadState('networkidle');
		await expect(payments(page)).toHaveCount(10);
		await page.getByRole('button', { name: 'Show all 14 payments' }).click();
		await expect(payments(page)).toHaveCount(14);
		await expect(page.getByRole('list', { name: 'Payments' })).toBeFocused();
		await expect(page.getByRole('button', { name: /Show all/ })).toHaveCount(0);
	});

	test('Scenario: Wrong property or unknown lease: 404', async ({ page }) => {
		await signIn(page, ADMIN);
		for (const path of [
			`/admin/properties/e2e-property/leases/${LEASE}/payments`,
			`/admin/properties/${PROPERTY_ID}/leases/nope/payments`
		]) {
			expect((await page.goto(path))?.status()).toBe(404);
		}
	});

	for (const colorScheme of ['light', 'dark'] as const) {
		test(`the new screens fit a phone, are readable and work by keyboard (${colorScheme})`, async ({
			browser
		}) => {
			const context = await browser.newContext({
				colorScheme,
				viewport: { width: 360, height: 740 }
			});
			const page = await context.newPage();
			await openPayments(page);
			const opener = page.getByRole('button', { name: 'Record payment' });
			await opener.focus();
			await page.keyboard.press('Enter');
			const dialog = dialogOf(page);
			await expect(dialog).toHaveAccessibleName('Record payment');
			await page.keyboard.press('Escape');
			await expect(dialog).toHaveCount(0);
			await expect(opener).toBeFocused();

			const fits = async () =>
				expect(await dialog.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(
					0
				);
			await enterCheck(page);
			await fits();
			expect(await contrastViolations(page)).toEqual([]);
			await save(page).click();
			await expect(payments(page)).toHaveCount(3);
			await page.getByRole('button', { name: /^Void/ }).click();
			await dialog.getByRole('button', { name: 'Void payment' }).click();
			await expect(dialog.getByLabel('Reason')).toHaveAccessibleDescription('Enter a reason.');
			// The warning has the theme's color, not the neutral grey its chroma of 0 would give.
			await expect(dialog.locator('[data-notice="warning"]')).toHaveCSS('background-color', TINTED);
			await fits();
			expect(await contrastViolations(page)).toEqual([]);
			await dialog.getByLabel('Reason').fill('Check returned');
			await dialog.getByRole('button', { name: 'Void payment' }).click();
			await expect(dialog).toHaveCount(0);
			await expect(payments(page).first()).toContainText('Voided by');
			await expect(payments(page).first().getByText('Void', { exact: true })).toHaveCSS(
				'background-color',
				TINTED
			);
			expect(await contrastViolations(page)).toEqual([]);
			await context.close();
		});
	}
});
