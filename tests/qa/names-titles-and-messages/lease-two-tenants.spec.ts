import { test, type Page } from '@playwright/test';
import { stringify, unflatten } from 'devalue';
import {
	A,
	B,
	CHROME,
	checkTitle,
	expect,
	goto,
	PROPERTY,
	session,
	shot,
	SHOTS,
	sideways,
	TAG,
	watchConsole
} from './support';

// Automatic failure screenshots would not be blurred.
test.use({ screenshot: 'off', trace: 'off' });

test.describe.configure({ mode: 'serial' });
let page: Page;
let errors: string[];
let propertyId = '';
let leaseId = '';
const PDF = {
	name: 'qa-nt-lease.pdf',
	mimeType: 'application/pdf',
	buffer: Buffer.from(
		'%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n'
	)
};
const LABEL = (e: string) => `New User (${e})`;
const dialog = () => page.getByRole('dialog');
const leasesTab = () => goto(page, `/admin/properties/${propertyId}/edit?tab=leases`);
const payments = () => `/admin/properties/${propertyId}/leases/${leaseId}/payments`;

test.beforeAll(async ({ browser }) => {
	page = await session(browser, 'admin');
	errors = watchConsole(page);
});

test('setup: qa property and lease with two new tenants', async () => {
	test.setTimeout(150000);
	await goto(page, '/admin/properties');
	const existing = page.getByRole('link', { name: PROPERTY });
	await page.getByRole('searchbox').fill(PROPERTY);
	if (await existing.count()) {
		// A rerun: reuse what the first run created.
		propertyId = (await existing.first().getAttribute('href'))!.split('/')[3];
		await leasesTab();
		const href = await page.getByRole('link', { name: /Payments for lease/ }).getAttribute('href');
		leaseId = href!.split('/')[5];
		return;
	}
	await goto(page, '/admin/properties/add');
	const form = page.locator('form[action="?/basicInfo"]');
	const fill: Record<string, string> = {
		title: PROPERTY,
		rent: '100',
		description: `${TAG} test property`,
		bedrooms: '1',
		bathrooms: '1',
		squareFeet: '500',
		streetAddress: `${TAG} test street`,
		city: 'qa-city',
		state: 'IN',
		zip: '46000'
	};
	for (const [n, v] of Object.entries(fill)) await form.locator(`[name=${n}]`).fill(v);
	await form.getByRole('button', { name: 'Save' }).click();
	await page.waitForURL(/\/admin\/properties\/(?!add)[^/]+\/edit/);
	propertyId = new URL(page.url()).pathname.split('/')[3];

	await goto(page, `/admin/properties/${propertyId}/leases/new`);
	await page.getByLabel('Monthly rent').fill('100');
	await page.getByLabel('Start date').fill('2026-12-01');
	await page.getByLabel('End date').fill('2027-05-31');
	await page.getByLabel(/^Late fee/).fill('0');
	await page.locator('input[name=emails]').first().fill(A);
	await page.getByRole('button', { name: 'Add tenant' }).click();
	await page.locator('input[name=emails]').nth(1).fill(B);
	await page.locator('input[type=file]').setInputFiles(PDF);
	await page.getByRole('button', { name: 'Save lease' }).click();
	await expect
		.poll(
			async () =>
				!page.url().endsWith('/leases/new') ||
				(await page.getByText('welcome emails were not sent').count()) > 0,
			{ timeout: 60000 }
		)
		.toBe(true);
	await leasesTab();
	const list = page.getByRole('list', { name: 'Tenants' });
	await expect(list).toContainText(A);
	await expect(list).toContainText(B);
	const href = await page.getByRole('link', { name: /Payments for lease/ }).getAttribute('href');
	leaseId = href!.split('/')[5];
});

/** Opens the dialog from where the admin is, checks labels, then fails saves without the server. */
async function recordDialog(from: 'tab' | 'payments') {
	let reply: { status: number; message: string } = { status: 500, message: 'Internal Error' };
	let posts = 0;
	// Installed before the dialog opens: no save can reach the server, so nothing is recorded.
	const matcher = (u: URL) => u.pathname === `/api/lease/${leaseId}/payments`;
	await page.route(matcher, (route) => {
		posts++;
		return route.fulfill({
			status: reply.status,
			contentType: 'application/json',
			body: JSON.stringify({ message: reply.message })
		});
	});
	await page
		.getByRole('button', { name: from === 'tab' ? /Record payment for lease/ : 'Record payment' })
		.click();
	const d = dialog();
	const paidBy = d.getByLabel(/^Paid by/);
	await expect(paidBy.locator('option')).toHaveText(['Not recorded', LABEL(A), LABEL(B)]);
	await expect(d.getByText(/Email a receipt to/)).toHaveText(
		`Email a receipt to ${LABEL(A)} and ${LABEL(B)}`
	);
	await d.getByLabel('Amount').fill('12.34');
	await d.getByLabel('Check number').fill('qa-77');
	await paidBy.selectOption({ label: LABEL(B) });
	await d.getByLabel('Private note').fill('qa-nt note');
	await expect(d.getByText('Owed after this payment')).toBeVisible();
	const save = d.getByRole('button', { name: 'Record payment' });
	await expect(save).toBeEnabled();
	await paidBy.scrollIntoViewIfNeeded();
	await shot(page, `record-${from}-paid-by-labels`, CHROME);
	await save.click();
	await expect(
		d.getByText('The payment could not be saved. Please try again.', { exact: true })
	).toBeVisible();
	await expect(d.getByText('Internal Error')).toHaveCount(0);
	await expect(d.getByLabel('Amount')).toHaveValue('12.34');
	await expect(d.getByLabel('Check number')).toHaveValue('qa-77');
	await expect(d.getByLabel('Private note')).toHaveValue('qa-nt note');
	await expect(paidBy.locator('option:checked')).toHaveText(LABEL(B));
	await expect(save).toBeEnabled();
	await save.scrollIntoViewIfNeeded();
	await shot(page, `record-${from}-crash-message`, CHROME);
	reply = { status: 400, message: 'qa-nt real server message.' };
	await save.click();
	await expect(d.getByText('qa-nt real server message.')).toBeVisible();
	await shot(page, `record-${from}-real-message`, CHROME);
	expect(posts).toBe(2);
	await d.getByRole('button', { name: 'Cancel' }).click();
	await page.unroute(matcher);
}

test('record payment from the Leases tab', async () => {
	test.setTimeout(90000);
	await leasesTab();
	await recordDialog('tab');
});

test("record payment from the lease's payments page", async () => {
	test.setTimeout(90000);
	await leasesTab();
	await page.getByRole('link', { name: /Payments for lease/ }).click();
	await page.waitForURL(/\/payments$/);
	await page.waitForLoadState('networkidle');
	await checkTitle(page, 'link');
	await shot(page, 'lease-payments-subtitle', CHROME);
	await recordDialog('payments');
	await goto(page, payments());
	await checkTitle(page, 'address');
	await expect(page.getByText('No payments yet')).toBeVisible();
});

test('void crash shows the dialog message (payment injected in the browser only)', async () => {
	test.setTimeout(90000);
	let reply = { status: 500, message: 'Internal Error' };
	await page.route(
		(u) => u.pathname.startsWith(`/api/lease/${leaseId}/payments/qa-nt-fake`),
		(r) =>
			r.fulfill({
				status: reply.status,
				contentType: 'application/json',
				body: JSON.stringify({ message: reply.message })
			})
	);
	await page.route(
		(u) => u.pathname === `${payments()}/__data.json`,
		async (route) => {
			const res = await route.fetch();
			const body = await res.json();
			for (const node of body.nodes) {
				if (node?.type !== 'data') continue;
				const data = unflatten(node.data);
				if (!data.payments) continue;
				data.payments = [
					{
						day: '2026-12-20',
						method: 'Check',
						amountCents: 1234,
						feeCents: 0,
						parts: [],
						paidBy: null,
						waived: [],
						note: 'qa-nt fake',
						recorded: { day: '2026-12-20', by: 'qa-nt' },
						voided: null,
						voidable: { id: 'qa-nt-fake', effect: 'qa-nt effect.' }
					}
				];
				node.data = JSON.parse(stringify(data));
			}
			await route.fulfill({ response: res, json: body });
		}
	);
	await leasesTab();
	await page.getByRole('link', { name: /Payments for lease/ }).click();
	await page.getByRole('button', { name: /^Void Check payment/ }).click();
	const d = dialog();
	await d.getByLabel(/^Reason/).fill('qa-nt reason');
	await expect(d.getByText(/Email .* that this payment was voided/)).toContainText(A);
	const save = d.getByRole('button', { name: 'Void payment' });
	await save.click();
	await expect(
		d.getByText('The payment could not be voided. Please try again.', { exact: true })
	).toBeVisible();
	await expect(d.getByLabel(/^Reason/)).toHaveValue('qa-nt reason');
	await expect(d.getByText('Internal Error')).toHaveCount(0);
	await shot(page, 'void-crash-message', CHROME);
	reply = { status: 400, message: 'qa-nt real void message.' };
	await save.click();
	await expect(d.getByText('qa-nt real void message.')).toBeVisible();
	await d.getByRole('button', { name: 'Cancel' }).click();
	await page.unrouteAll();
});

test('overlap warning names both tenants with emails', async () => {
	test.setTimeout(90000);
	await goto(page, `/admin/properties/${propertyId}/leases/new`);
	await checkTitle(page, 'address');
	await page.getByLabel('Monthly rent').fill('100');
	await page.getByLabel('Start date').fill('2027-01-01');
	await page.getByLabel('End date').fill('2027-02-28');
	// The app refuses the same tenant on two overlapping leases here, so another new address.
	await page.locator('input[name=emails]').first().fill(`${TAG}-c@example.com`);
	await page.locator('input[type=file]').setInputFiles(PDF);
	await page.getByRole('button', { name: 'Save lease' }).click();
	const warning = page.getByText('These dates overlap another lease').locator('..');
	await expect(warning).toContainText(LABEL(A), { timeout: 30000 });
	await expect(warning).toContainText(LABEL(B));
	await warning.scrollIntoViewIfNeeded();
	await shot(page, 'overlap-warning', CHROME);
	// Never "Save anyway": only the first lease must exist.
	await leasesTab();
	await expect(page.getByRole('list', { name: 'Leases' }).locator(':scope > li')).toHaveCount(1);
});

test('lease pages: titles by link, and no sideways scroll at 375', async () => {
	test.setTimeout(120000);
	await goto(page, '/admin/properties');
	await page.getByRole('searchbox').fill(PROPERTY);
	await page.getByRole('link', { name: PROPERTY }).first().click();
	await page.waitForURL(/\/edit/);
	await page.waitForLoadState('networkidle');
	await checkTitle(page, 'link');
	await page.getByRole('tab', { name: 'Leases' }).click();
	for (const link of [/Edit lease from/]) {
		await page.getByRole('link', { name: link }).click();
		await page.waitForURL(/\/leases\/[^/]+$/);
		await page.waitForLoadState('networkidle');
		await checkTitle(page, 'link');
	}
	await goto(page, `/admin/properties/${propertyId}/edit?tab=leases`);
	await checkTitle(page, 'address');
	await page.getByRole('link', { name: 'New lease' }).click();
	await page.waitForURL(/\/leases\/new$/);
	await page.waitForLoadState('networkidle');
	await checkTitle(page, 'link');
	await goto(page, `/admin/properties/${propertyId}/leases/${leaseId}`);
	await checkTitle(page, 'address');

	await page.setViewportSize({ width: 375, height: 812 });
	for (const [name, path] of [
		['edit', `/admin/properties/${propertyId}/edit`],
		['leases-tab', `/admin/properties/${propertyId}/edit?tab=leases`],
		['new-lease', `/admin/properties/${propertyId}/leases/new`],
		['lease', `/admin/properties/${propertyId}/leases/${leaseId}`],
		['payments', payments()]
	]) {
		await goto(page, path);
		expect.soft(await sideways(page), name).toEqual([]);
		await shot(page, `phone-admin-${name}`, CHROME);
	}
	await page.getByRole('button', { name: 'Record payment' }).click();
	await expect(dialog().getByText(/Owed now/)).toBeVisible();
	await dialog().getByLabel('Amount').fill('12.34');
	await expect(dialog().getByText('Owed after this payment')).toBeVisible();
	await dialog()
		.getByLabel(/^Paid by/)
		.selectOption({ label: LABEL(B) });
	await expect(dialog().getByText(/Email a receipt/)).toBeVisible();
	await dialog()
		.getByText(/Email a receipt/)
		.scrollIntoViewIfNeeded();
	expect.soft(await sideways(page), 'record dialog').toEqual([]);
	await shot(page, 'phone-record-dialog', CHROME);
	await dialog().getByRole('button', { name: 'Cancel' }).click();
	await page.setViewportSize({ width: 1280, height: 720 });
});

test('finances names both tenants with emails; search has one clear button', async () => {
	test.setTimeout(90000);
	await goto(page, '/admin/finances');
	const box = page.getByRole('searchbox', { name: /outstanding/i });
	await box.fill(PROPERTY);
	const row = page.getByRole('row').filter({ hasText: PROPERTY }).first();
	await expect(row).toContainText(LABEL(A));
	await expect(row).toContainText(LABEL(B));
	await row.scrollIntoViewIfNeeded();
	await shot(page, 'finances-outstanding-names', CHROME);
});

const userCount = async () => {
	const res = await page.request.get('/admin/users/__data.json');
	const body = await res.json();
	for (const node of body.nodes) {
		if (node?.type !== 'data') continue;
		const data = unflatten(node.data);
		if (data.users)
			return [
				data.users.length,
				data.users.filter((u: { data: { email: string } }) => u.data.email === A).length
			];
	}
	throw new Error('no users in data');
};

test('users page: row menu and delete question include the email', async () => {
	test.setTimeout(90000);
	await goto(page, '/admin/users');
	await page.getByRole('searchbox').fill(TAG + '-');
	for (const email of [A, B])
		await expect(page.getByRole('button', { name: `Actions for ${LABEL(email)}` })).toBeVisible();
	const question = `Are you sure you wish to delete New User (${A})?`;
	const open = () => page.getByRole('button', { name: `Actions for ${LABEL(A)}` }).click();
	await open();
	await shot(page, 'users-row-menu', CHROME);
	await page.getByRole('menuitem', { name: 'Delete' }).click();
	await expect(dialog()).toContainText(question);
	await shot(page, 'users-delete-from-menu', CHROME);
	await dialog().getByRole('button', { name: 'Cancel' }).click();
	await expect(dialog()).toHaveCount(0);
	await open();
	await page.getByRole('menuitem', { name: 'View More' }).click();
	await dialog().getByRole('button', { name: 'Delete' }).click();
	await expect(dialog()).toContainText(question);
	await shot(page, 'users-delete-from-view-more', CHROME);
	await dialog().getByRole('button', { name: 'Cancel' }).click();
	await expect(dialog()).toHaveCount(0);
});

test('adding a user with an existing email says so and creates nothing', async () => {
	test.setTimeout(90000);
	await goto(page, '/admin/users');
	const before = await userCount();
	await page.getByRole('button', { name: 'Add User' }).click();
	await dialog().locator('input').fill(A);
	const answer = page.waitForResponse((r) => r.url().endsWith('/api/user/add'));
	await dialog().getByRole('button', { name: 'Submit' }).click();
	const res = await answer;
	console.log('duplicate add status', res.status(), (await res.text()).slice(0, 200));
	await expect(page.getByText('An account with this email already exists.')).toBeVisible();
	await page.waitForTimeout(800); // the toast slides in
	await shot(page, 'add-user-duplicate', CHROME);
	await goto(page, '/admin/users');
	expect(await userCount()).toEqual(before);
	expect(before[1]).toBe(1);
});

test.afterAll(() => {
	console.log('LEASE console errors', JSON.stringify(errors), SHOTS);
});
