import { test, type Page } from '@playwright/test';
import { env, expect, goto, shot, signInAs, TAG } from './support';
import { failThenSave, valuesOf } from './forms';

// Creates a qa- property and lease, so it runs as one serial story. cleanup.spec.ts removes both.
const TENANT = `${TAG}@example.com`;
const personal = ['header', 'aside', 'nav'];

test.describe.configure({ mode: 'serial' });
let page: Page;
let propertyId = env('QA_PROP');
test.beforeAll(async ({ browser }) => {
	page = await (await browser.newContext()).newPage();
	await signInAs(page, 'admin');
});

/** Fails the next saves to `path` until `mode` is set to 'ok', which reaches the server. */
async function failing(path: string) {
	const state = { mode: 'drop' };
	await page.route(
		(u) => u.pathname === path,
		(r) => {
			if (r.request().method() !== 'POST' || state.mode === 'ok') return r.fallback();
			if (state.mode === 'drop') return r.abort('internetdisconnected');
			return r.fulfill({ status: 500, contentType: 'text/html', body: 'Server Error' });
		}
	);
	return state;
}

test('property add: failed save keeps input, retry creates', async () => {
	test.setTimeout(90000);
	await goto(page, '/admin/properties/add');
	const form = page.locator('form[action="?/basicInfo"]');
	const fill: Record<string, string> = {
		title: TAG,
		rent: '1000',
		description: `${TAG} test property`,
		bedrooms: '1',
		bathrooms: '1',
		squareFeet: '500',
		streetAddress: `${TAG} test street`,
		city: 'qa-city',
		state: 'IN',
		zip: '46000'
	};
	for (const [name, value] of Object.entries(fill))
		await form.locator(`[name=${name}]`).fill(value);
	const before = await valuesOf(form)();
	const state = await failing('/admin/properties/add');
	const save = form.getByRole('button', { name: 'Save' });
	const note = page.getByText(/property could not be saved.*try again/i);
	for (state.mode of ['drop', '500']) {
		await save.click();
		await expect(note).toBeVisible();
		await expect(note).toBeInViewport();
		await expect(save).toBeEnabled();
		expect(await valuesOf(form)()).toEqual(before);
		await shot(page, `save-property-add-${state.mode}`, false, personal);
	}
	state.mode = 'ok';
	await save.click();
	await page.waitForURL(/\/admin\/properties\/(?!add)[^/]+\/edit/);
	propertyId = page.url().split('/')[5];
	await expect(note).toHaveCount(0);
	await page.unrouteAll();
});

test('property edit: failed save keeps the change, retry saves it', async () => {
	test.setTimeout(90000);
	const path = `/admin/properties/${propertyId}/edit`;
	await goto(page, path);
	const form = page.locator('form[action="?/basicInfo"]');
	await form.locator('[name=description]').fill(`${TAG} changed description`);
	await failThenSave(page, {
		slug: 'property-edit',
		path,
		button: form.getByRole('button', { name: 'Save' }),
		message: /property could not be saved/i,
		values: valuesOf(form),
		success: 'real'
	});
	await goto(page, path);
	await expect(form.locator('[name=description]')).toHaveValue(`${TAG} changed description`);
});

test('new lease: failed save keeps input, retry creates', async () => {
	test.setTimeout(120000);
	const path = `/admin/properties/${propertyId}/leases/new`;
	await goto(page, path);
	await page.getByLabel('Monthly rent').fill('100');
	await page.getByLabel('Start date').fill('2027-06-01');
	await page.getByLabel('End date').fill('2027-07-31');
	await page.locator('input[name=emails]').first().fill(TENANT);
	await page.locator('input[type=file]').setInputFiles({
		name: 'qa-lease.pdf',
		mimeType: 'application/pdf',
		buffer: Buffer.from(
			'%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[]/Count 0>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n'
		)
	});
	const state = await failing(path);
	const save = page.getByRole('button', { name: 'Save lease' });
	const note = page.getByText(/lease could not be saved.*try again/i);
	for (state.mode of ['drop', '500']) {
		await save.click();
		await expect(note).toBeVisible();
		await expect(note).toBeInViewport();
		await expect(save).toBeEnabled();
		await expect(page.getByLabel('Monthly rent')).toHaveValue('100');
		await expect(page.locator('input[name=emails]').first()).toHaveValue(TENANT);
		expect(
			await page.locator('input[type=file]').evaluate((i: HTMLInputElement) => i.value)
		).toContain('qa-lease.pdf');
		await shot(page, `save-lease-new-${state.mode}`, false, personal);
	}
	state.mode = 'ok';
	await save.click();
	// Mail to example.com is refused, so the page may stay and say the welcome email was not sent.
	await expect
		.poll(
			async () =>
				!page.url().endsWith('/leases/new') ||
				(await page.getByText('welcome emails were not sent').count()) > 0,
			{ timeout: 40000 }
		)
		.toBe(true);
	await expect(note).toHaveCount(0);
	await page.unrouteAll();
});

const openLease = async () => {
	await goto(page, `/admin/properties/${propertyId}/edit?tab=leases`);
	await page.getByRole('link', { name: /Edit lease from/ }).click();
	await page.waitForURL(/\/leases\/[^/]+$/);
	await page.waitForLoadState('networkidle');
};

test('lease edit: failed save keeps the change, retry saves it', async () => {
	test.setTimeout(90000);
	await openLease();
	const path = new URL(page.url()).pathname;
	await page.getByLabel('Monthly rent').fill('101');
	await failThenSave(page, {
		slug: 'lease-edit',
		path,
		button: page.getByRole('button', { name: 'Save lease' }),
		message: /lease could not be saved/i,
		values: valuesOf(page.locator('main form')),
		success: 'real'
	});
});

test('lease PDF is private and refused to others', async ({ browser }) => {
	test.setTimeout(90000);
	await openLease();
	const link = page.getByRole('link', { name: 'View document' });
	const href = `${await link.getAttribute('href')}?qa=${Date.now().toString(36)}`;
	const tenant = await (await browser.newContext()).newPage();
	await signInAs(tenant, 'tenant');
	const anon = await (await browser.newContext()).newPage();
	for (const [who, p] of [
		['admin', page],
		['admin', page],
		['tenant', tenant],
		['anon', anon],
		['anon', anon]
	] as const) {
		const res = await p.context().request.get(href, { maxRedirects: 0 });
		const h = res.headers();
		const pdf = (h['content-type'] ?? '').startsWith('application/pdf');
		expect.soft(h['x-cache'] ?? '').not.toContain('HIT');
		expect.soft(h['cache-control'] ?? '').toContain('private');
		expect.soft(pdf).toBe(who === 'admin');
	}
});

test('lease without payments has no warning and Delete works', async () => {
	test.setTimeout(90000);
	await openLease();
	await expect(page.getByText(/cannot be deleted/i)).toHaveCount(0);
	await expect(page.getByText(/has recorded payments/i)).toHaveCount(0);
	const del = page.getByRole('button', { name: 'Delete lease' });
	await expect(del).toBeEnabled();
	await del.scrollIntoViewIfNeeded();
	await shot(page, 'lease-no-payments-delete-enabled', false, personal);
	await del.click();
	await page.getByRole('dialog').getByRole('button', { name: 'Confirm' }).click();
	await expect(page.getByText('Lease deleted.')).toBeVisible();
	await page.waitForURL(/\/edit/);
	await expect(page.getByText('No leases')).toBeVisible();
	await shot(page, 'lease-no-payments-deleted', false, personal);
});
