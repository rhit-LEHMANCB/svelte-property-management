import { expect, test, type Page } from '@playwright/test';
import * as q from './support';

test.describe.configure({ timeout: 240_000 });
const ok = { name: 'qa-contact', relationship: 'qa-friend', phoneNumber: '5555550101' };
const consoleErrors: string[] = [];

test.beforeEach(async ({ page }) => {
	page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text().slice(0, 200)));
	page.on('pageerror', (e) => consoleErrors.push(`PAGEERROR ${e.message.slice(0, 200)}`));
	await q.signInAs(page, 'tenant');
	await q.go(page, '/profile');
	await expect(q.f(page, 'name')).toHaveValue('');
});
test.afterAll(() => console.log('CONSOLE', JSON.stringify(consoleErrors)));

async function nothingStored(page: Page) {
	await q.go(page, '/profile');
	expect(Object.values(await q.values(page)).join('')).toBe('');
}
async function refused(
	page: Page,
	label: string,
	data: Record<string, string>,
	wrong: string[],
	slug?: string
) {
	await q.go(page, '/profile');
	await q.fillContacts(page, data);
	const res = await q.submit(page);
	const e = await q.errors(page);
	console.log(
		label,
		JSON.stringify(e),
		'response',
		res?.status ?? 'none (client only)',
		'toast',
		await q.toast(page).count()
	);
	expect.soft(Object.keys(e).sort()).toEqual([...wrong].sort());
	if (slug) await q.shotEl(page, q.card(page), slug);
	await nothingStored(page);
}

test('emergency-contacts: Missing phone number', async ({ page }) => {
	await refused(
		page,
		'missing phone',
		{ name: 'qa-contact', relationship: 'qa-friend' },
		['phoneNumber'],
		'emergency-contacts-missing-phone-number'
	);
});
test('emergency-contacts: Only spaces', async ({ page }) => {
	await refused(
		page,
		'spaces',
		{ ...ok, name: '   ', relationship: '   ' },
		['name', 'relationship'],
		'emergency-contacts-only-spaces'
	);
});
test('emergency-contacts: Incomplete second contact', async ({ page }) => {
	await refused(
		page,
		'second: name only',
		{ ...ok, secondName: 'qa-two' },
		['secondRelationship', 'secondPhoneNumber'],
		'emergency-contacts-incomplete-second-contact'
	);
	await refused(page, 'second: email only', { ...ok, secondEmail: 'qa2@example.com' }, [
		'secondName',
		'secondRelationship',
		'secondPhoneNumber'
	]);
	await refused(page, 'second: phone only', { ...ok, secondPhoneNumber: '5555550102' }, [
		'secondName',
		'secondRelationship'
	]);
	await refused(page, 'second: relationship only', { ...ok, secondRelationship: 'x' }, [
		'secondName',
		'secondPhoneNumber'
	]);
});
test('probe: limits and formats', async ({ page }) => {
	await refused(page, 'all empty', {}, ['name', 'relationship', 'phoneNumber']);
	await refused(page, 'name 101', { ...ok, name: 'q'.repeat(101) }, ['name']);
	await refused(page, 'relationship 101', { ...ok, relationship: 'q'.repeat(101) }, [
		'relationship'
	]);
	await refused(page, 'short phone', { ...ok, phoneNumber: '555555' }, ['phoneNumber']);
	await refused(page, 'bad email', { ...ok, email: 'qa@nope' }, ['email']);
	await refused(page, 'email with space inside', { ...ok, email: 'qa x@example.com' }, ['email']);
});
test('probe: design errors state', async ({ page }) => {
	// same content as the mockup: phone missing on the first, relationship and phone on the second
	const data = {
		name: 'qa-Maria Rivera',
		relationship: 'Mother',
		email: 'qa-maria@example.com',
		secondName: 'qa-Dev Patel'
	};
	await q.fillContacts(page, data);
	await q.saveBtn(page).click();
	await page.waitForTimeout(800);
	const focused = await page.evaluate(() => document.activeElement?.getAttribute('name'));
	console.log('focus after refused save:', focused);
	await q.design(page, 'profile-errors');
});
test('emergency-contacts: Save fails (simulated in the browser)', async ({ page }) => {
	let hits = 0;
	await page.route('**/profile?/emergency', (r) => {
		hits++;
		return r.fulfill({
			status: 500,
			contentType: 'application/json',
			body: JSON.stringify({ type: 'error', error: { message: 'qa simulated' } })
		});
	});
	await q.fillContacts(page, ok);
	await q.saveBtn(page).click();
	await page.waitForTimeout(1500);
	console.log(
		'hits',
		hits,
		'url',
		page.url(),
		(await q.card(page).count())
			? await q.card(page).innerText()
			: (await page.locator('body').innerText()).slice(0, 300)
	);
	console.log(JSON.stringify(await q.values(page)));
	await q.shot(page, 'emergency-contacts-save-fails', false);
	await page.unroute('**/profile?/emergency');
	await nothingStored(page);
});
test('probe: invalid data straight to the action', async ({ page, baseURL }) => {
	for (const [label, data] of [
		['empty', {}],
		['spaces', { name: '  ', relationship: ' ', phoneNumber: '   ' }],
		['punct phone', { name: 'qa', relationship: 'qa', phoneNumber: '() -' }],
		['letters phone', { name: 'qa', relationship: 'qa', phoneNumber: 'abcdefghij' }],
		['101', { ...ok, name: 'q'.repeat(101) }],
		['bad email', { ...ok, email: 'nope' }],
		['second partial', { ...ok, secondEmail: 'qa@example.com' }],
		[
			'only second',
			{ secondName: 'qa', secondRelationship: 'qa', secondPhoneNumber: '(555) 555-0102' }
		]
	] as [string, Record<string, string>][]) {
		const r = await q.post(page, data, baseURL!);
		console.log('POST', label, r.status, r.body.slice(0, 260));
	}
	await nothingStored(page);
});
