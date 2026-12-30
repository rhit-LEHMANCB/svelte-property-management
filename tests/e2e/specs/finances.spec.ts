import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import Stripe from 'stripe';
import { ADMIN, APP_URL, TENANT } from '../support/constants';
import { adminDb } from '../support/admin';
import { signIn } from '../support/helpers';

// finance-report: the admin finances page over real records, its ranges, its CSV and who may see it.

const PROPERTY_ID = 'e2e-finance-property';
const LEASE = 'e2e-finance-lease';
const TITLE = 'E2E Finance House';
const lease = () => adminDb().collection('leases').doc(LEASE);

const thisYear = Number(
	new Intl.DateTimeFormat('en-US', {
		timeZone: 'America/Indiana/Indianapolis',
		year: 'numeric'
	}).format(new Date())
);
const PAST = thisYear - 2;

/** Pays by card as Stripe would report it. The fake Stripe reads its fee from the invoice id. */
async function payByCard(stripeFeeCents: number) {
	const payload = JSON.stringify({
		id: `evt_${Date.now()}`,
		object: 'event',
		type: 'invoice.payment_succeeded',
		data: {
			object: {
				id: `in_fee_${stripeFeeCents}_${Date.now()}`,
				object: 'invoice',
				created: Math.floor(Date.now() / 1000),
				metadata: {
					leaseID: LEASE,
					propertyID: PROPERTY_ID,
					uid: TENANT.uid,
					paymentMethod: 'card',
					rentCents: '100000',
					depositCents: '0',
					lateFeeCents: '0',
					feeCents: '3000'
				},
				lines: { data: [] }
			}
		}
	});
	const signature = new Stripe('sk_test_unused').webhooks.generateTestHeaderString({
		payload,
		secret: 'whsec_e2e'
	});
	const response = await fetch(`${APP_URL}/api/stripe/webhook`, {
		method: 'POST',
		headers: { 'stripe-signature': signature, 'content-type': 'application/json' },
		body: payload
	});
	expect(response.status).toBe(200);
}

test.beforeAll(async () => {
	await adminDb().doc(`properties/${PROPERTY_ID}`).set({
		title: TITLE,
		description: 'For the finances specs',
		bedrooms: 1,
		bathrooms: 1,
		squareFeet: 500,
		rent: 1000,
		streetAddress: '9 Ledger Ln',
		apartmentInfo: '',
		city: 'Terre Haute',
		state: 'IN',
		zip: '47803'
	});
	await lease().set({
		propertyId: PROPERTY_ID,
		tenantIds: [],
		rent: 1000,
		startDate: `${PAST}-01-01`,
		endDate: null,
		document: null,
		createdAt: new Date().toISOString(),
		updatedAt: new Date().toISOString()
	});
	await lease()
		.collection('payment_history')
		.doc(String(PAST))
		.set({
			March: {
				remainingBalance: 0,
				transactions: [
					{ amount: 1000, date: new Date(`${PAST}-03-05T17:00:00Z`), manualPaymentId: 'm1' }
				]
			}
		});
	await payByCard(3017);
});
test.afterAll(async () => {
	await adminDb().recursiveDelete(lease());
	await adminDb().doc(`properties/${PROPERTY_ID}`).delete();
});

async function openFinances(page: Page, query = '') {
	await page.goto(`/admin/finances${query}`);
	await page.waitForLoadState('networkidle');
}
/** The cells of this spec's property, found through the list's own search. */
async function propertyRow(page: Page) {
	const card = page.getByRole('region', { name: 'Properties', exact: true });
	await card.getByRole('searchbox').fill(TITLE);
	return card.getByRole('row').filter({ hasText: TITLE });
}

test('an admin gets to the page from admin home and sees gross, net and what is owed', async ({
	page
}) => {
	await signIn(page, ADMIN);
	await page.goto('/admin');
	await page
		.getByRole('navigation', { name: 'Admin sections' })
		.getByRole('link', { name: 'Finances' })
		.click();
	await expect(page.getByRole('heading', { level: 1, name: 'Finances' })).toBeVisible();

	const row = await propertyRow(page);
	await expect(row).toContainText('Occupied');
	await expect(row).toContainText('$1,030.00');
	await expect(row).toContainText('$999.83');
	const owing = page.getByRole('region', { name: 'Outstanding' });
	await owing.getByRole('searchbox').fill(TITLE);
	await expect(owing.getByRole('row').filter({ hasText: TITLE })).toContainText('days overdue');
});

test('switching to an earlier year changes what was collected, not what is owed', async ({
	page
}) => {
	await signIn(page, ADMIN);
	await openFinances(page);
	const owed = await page.getByRole('region', { name: 'Owed now' }).innerText();
	await page
		.getByRole('navigation', { name: 'Range' })
		.getByRole('link', { name: String(PAST) })
		.click();
	await expect(page).toHaveURL(`/admin/finances?range=${PAST}`);
	const table = page.getByRole('table', { name: 'Collected by month' });
	await expect(table.getByRole('row').filter({ hasText: `Mar ${PAST}` })).toContainText(
		'$1,000.00'
	);
	expect(await page.getByRole('region', { name: 'Owed now' }).innerText()).toBe(owed);
});

test('the CSV has the same totals as the page', async ({ page }) => {
	await signIn(page, ADMIN);
	await openFinances(page, `?range=${PAST}`);
	const download = page.waitForEvent('download');
	await page.getByRole('link', { name: 'Download CSV' }).click();
	const file = await download;
	expect(file.suggestedFilename()).toBe(`finances-${PAST}.csv`);
	const rows = (await readFile(await file.path(), 'utf8')).trimEnd().split('\r\n').slice(1);
	expect(rows).toHaveLength(12);
	const gross = rows.reduce((sum, row) => sum + Number(row.split(',')[6]), 0);
	await expect(
		page.getByRole('table', { name: 'Collected by month' }).getByRole('row', { name: /^Total/ })
	).toContainText(gross.toLocaleString('en-US', { style: 'currency', currency: 'USD' }));
});

test('the chart is read with the keyboard, the mouse and a tap', async ({ page }) => {
	await signIn(page, ADMIN);
	await openFinances(page);
	const chart = page.getByRole('group', { name: 'Collected by month' });
	const months = chart.getByRole('button');
	const tooltip = page.locator('[data-tooltip]');
	await months.last().focus();
	await expect(tooltip).toContainText('Gross');
	await page.keyboard.press('ArrowLeft');
	await expect(months.nth(10)).toBeFocused();
	await page.keyboard.press('Home');
	await expect(months.first()).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(tooltip).toHaveCount(0);
	await months.nth(4).hover();
	await expect(tooltip).toBeVisible();
	await page.mouse.move(0, 0);
	await months.nth(5).dispatchEvent('click');
	await expect(tooltip).toBeVisible();
});

test('a phone shows the page without sideways scrolling, tooltip included', async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 740 });
	await signIn(page, ADMIN);
	await openFinances(page);
	for (const index of [0, 5, 6, 11]) {
		await page
			.getByRole('group', { name: 'Collected by month' })
			.getByRole('button')
			.nth(index)
			.focus();
		const tooltip = (await page.locator('[data-tooltip]').boundingBox())!;
		expect(tooltip.x, String(index)).toBeGreaterThanOrEqual(0);
		expect(tooltip.x + tooltip.width, String(index)).toBeLessThanOrEqual(360);
	}
	const overflow = await page.evaluate(() =>
		[document.documentElement, document.querySelector('main')!].map(
			(el) => el.scrollWidth - el.clientWidth
		)
	);
	expect(Math.max(...overflow)).toBeLessThanOrEqual(0);
});

test('a tenant is refused the page and the CSV, and has no link to them', async ({ page }) => {
	await signIn(page, TENANT);
	await expect(page.getByRole('link', { name: 'Finances' })).toHaveCount(0);
	const refused = await page.goto('/admin/finances');
	expect(refused?.status()).toBe(401);
	await expect(page.locator('body')).not.toContainText(TITLE);
	// From the tenant's own session, as a typed address would be.
	const csv = await page.evaluate(async () => {
		const response = await fetch('/admin/finances/export');
		return { status: response.status, body: await response.text() };
	});
	expect(csv.status).toBe(401);
	expect(csv.body).not.toContain('Stripe fees');
});
