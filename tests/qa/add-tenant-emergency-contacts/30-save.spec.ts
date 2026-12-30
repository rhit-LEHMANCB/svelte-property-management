import { expect, test, type Page } from '@playwright/test';
import * as q from './support';

test.describe.configure({ mode: 'serial', timeout: 90_000 });
const consoleErrors: string[] = [];
test.beforeEach(async ({ page }) => {
	page.on(
		'console',
		(m) => m.type() === 'error' && consoleErrors.push(`${m.text().slice(0, 200)}`)
	);
	page.on('pageerror', (e) => consoleErrors.push(`PAGEERROR ${e.message.slice(0, 200)}`));
});
test.afterAll(() => console.log('CONSOLE', JSON.stringify(consoleErrors)));
const C1 = {
	name: 'qa-contact',
	relationship: 'qa-mother',
	phoneNumber: '(555) 555-0101',
	email: 'qa1@example.com'
};
const C2 = {
	secondName: 'qa-second',
	secondRelationship: 'qa-friend',
	secondPhoneNumber: '(555) 555-0102',
	secondEmail: ''
};
const blank2 = { secondName: '', secondRelationship: '', secondPhoneNumber: '', secondEmail: '' };
const profile = async (page: Page) => {
	await q.signInAs(page, 'tenant');
	await q.go(page, '/profile');
};
const stored = async (page: Page) => {
	await q.go(page, '/profile');
	return q.values(page);
};
const contactInfo = (page: Page) =>
	Promise.all(
		['First Name', 'Last Name', 'Email', 'Phone Number'].map((l) =>
			page.getByLabel(l, { exact: true }).first().inputValue()
		)
	);
const saved = async (page: Page) => {
	const r = await q.submit(page);
	await expect(q.toast(page)).toBeVisible();
	return r;
};

test('emergency-contacts: One contact + Saving emergency contacts', async ({ page }) => {
	await profile(page);
	const before = await contactInfo(page);
	const hosts = new Set<string>();
	page.on('request', (r) => hosts.add(new URL(r.url()).host));
	await q.fillContacts(page, {
		name: C1.name,
		relationship: C1.relationship,
		phoneNumber: '5555550101'
	});
	await saved(page);
	await q.shot(page, 'emergency-contacts-one-contact', false);
	console.log('browser hosts during save', [...hosts]);
	expect(await stored(page)).toEqual({ ...C1, email: '' });
	expect(await contactInfo(page)).toEqual(before);
	await q.shot(page, 'emergency-contacts-saving-emergency-contacts');
});

test('emergency-contacts: Blank second contact (keyboard, tabbing through empty phone)', async ({
	page
}) => {
	await profile(page);
	await q.f(page, 'relationship').fill('qa-blank-second');
	await q.addSecond(page).focus();
	await page.keyboard.press('Enter');
	await expect(q.f(page, 'secondName')).toBeFocused();
	console.log('focus after add: secondName');
	await page.keyboard.press('Tab');
	await page.keyboard.press('Tab');
	await expect(q.f(page, 'secondPhoneNumber')).toBeFocused();
	console.log(
		'second phone while focused:',
		JSON.stringify(await q.f(page, 'secondPhoneNumber').inputValue())
	);
	await page.keyboard.press('Tab');
	console.log(
		'second phone after blur:',
		JSON.stringify(await q.f(page, 'secondPhoneNumber').inputValue())
	);
	await page.keyboard.press('Tab');
	await expect(q.saveBtn(page)).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(q.toast(page)).toBeVisible();
	await q.shot(page, 'emergency-contacts-blank-second-contact');
	const v = await stored(page);
	console.log('after blank second', JSON.stringify(v));
	expect(v).toEqual({ ...C1, relationship: 'qa-blank-second', email: '' });
});

test('probe: Enter key with focus in the empty second phone', async ({ page }) => {
	await profile(page);
	await q.addSecond(page).click();
	await q.f(page, 'secondPhoneNumber').focus();
	await page.keyboard.press('Enter');
	await page.waitForTimeout(2000);
	console.log(
		'enter in empty phone: errors',
		JSON.stringify(await q.errors(page)),
		'toast',
		await q.toast(page).count(),
		'second fields shown',
		await q.f(page, 'secondPhoneNumber').count()
	);
});

test('emergency-contacts: Change a contact', async ({ page }) => {
	await profile(page);
	await q.f(page, 'relationship').fill(C1.relationship);
	await q.f(page, 'email').fill(C1.email);
	await saved(page);
	expect(await stored(page)).toEqual(C1);
	await q.shot(page, 'emergency-contacts-change-a-contact');
});

test('emergency-contacts: Surrounding spaces', async ({ page, baseURL }) => {
	await profile(page);
	await q.fillContacts(page, {
		name: '  qa-contact  ',
		relationship: '  qa-spaced  ',
		email: '  qa1@example.com  '
	});
	await saved(page);
	expect(await stored(page)).toEqual({ ...C1, relationship: 'qa-spaced' });
	await q.shot(page, 'emergency-contacts-surrounding-spaces');
	// and without the browser's own handling
	const r = await q.post(
		page,
		{
			name: '  qa-contact  ',
			relationship: ' qa-posted ',
			phoneNumber: '  (555) 555-0101  ',
			email: '  qa1@example.com ',
			uid: 'qa-nobody',
			emergencyContacts: 'x'
		},
		baseURL!
	);
	console.log('post with spaces', r.status, r.body.slice(0, 80));
	expect(await stored(page)).toEqual({ ...C1, relationship: 'qa-posted' });
});

test('emergency-contacts: Two contacts', async ({ page }) => {
	await profile(page);
	await q.f(page, 'relationship').fill(C1.relationship);
	await q.fillContacts(page, {
		secondName: C2.secondName,
		secondRelationship: C2.secondRelationship,
		secondPhoneNumber: '5555550102'
	});
	await saved(page);
	await q.shot(page, 'emergency-contacts-two-contacts');
	expect(await stored(page)).toEqual({ ...C1, ...C2 });
	await q.go(page, '/');
	const d = q.dash(page);
	await expect(d).toContainText('On file');
	const text = await d.innerText();
	console.log('dashboard card:', text.replace(/\n+/g, ' | '));
	expect(text.indexOf('qa-contact')).toBeLessThan(text.indexOf('qa-second'));
});

test('design: saved, on-file dashboard, modal, and home-dashboards: On file', async ({ page }) => {
	await profile(page);
	await saved(page); // mockup shows the toast
	for (const [n, width, height] of [
		['desktop', 1280, 800],
		['phone', 390, 844]
	] as const) {
		await page.setViewportSize({ width, height });
		await q.go(page, '/profile');
		await saved(page);
		await q.shot(page, `design-profile-saved-${n}`);
	}
	await page.setViewportSize({ width: 1280, height: 800 });
	await q.go(page, '/');
	await expect(q.dash(page)).toContainText('On file');
	await q.shotEl(page, q.dash(page), 'home-dashboards-on-file');
	await q.design(page, 'dashboard-onfile');
	await q.dash(page).getByRole('link', { name: 'Update emergency contacts' }).click();
	await expect(page).toHaveURL(/\/profile#emergency-contacts$/);
	await expect(q.f(page, 'name')).toHaveValue('qa-contact');
});

test('emergency-contacts: Contacts on file (admin) + Admin profile + Admin submits', async ({
	page,
	baseURL
}) => {
	await q.signInAs(page, 'admin');
	let d = await q.openEmergencyTab(page, process.env.QA_TENANT_EMAIL!);
	await expect(d).toContainText('qa-second');
	const links = await d.locator('a').evaluateAll((a) => a.map((x) => x.getAttribute('href')));
	console.log(
		'modal links',
		links,
		(await d.innerText()).replace(/\n+/g, ' | '),
		'inputs',
		await d.locator('input,textarea,select').count()
	);
	await q.shotEl(page, d, 'emergency-contacts-contacts-on-file');
	for (const [n, width, height] of [
		['desktop', 640, 433],
		['phone', 390, 480]
	] as const) {
		await page.setViewportSize({ width, height });
		await page.waitForTimeout(400);
		await q.shot(page, `design-modal-onfile-${n}`, false);
	}
	await page.setViewportSize({ width: 1280, height: 800 });
	const row = await q.userRow(page, process.env.QA_TENANT_EMAIL!);
	await expect(row).not.toContainText('No emergency contact on file');
	await expect(row).toContainText('No insurance on file');
	await q.shotEl(page, row, 'probe-users-row-after-save');

	await q.go(page, '/profile');
	await expect(page.getByRole('heading', { name: 'Contact info' })).toBeVisible();
	await expect(page.getByText('Emergency contacts')).toHaveCount(0);
	await q.shot(page, 'emergency-contacts-admin-profile');

	const r = await q.post(
		page,
		{ name: 'qa-admin-post', relationship: 'x', phoneNumber: '(555) 555-0103' },
		baseURL!
	);
	console.log('admin post (action header)', r.status, r.body);
	const n = await page.request.post('/profile?/emergency', {
		form: { name: 'qa-admin-post', relationship: 'x', phoneNumber: '(555) 555-0103' },
		headers: { origin: baseURL!, accept: 'text/html' },
		maxRedirects: 0
	});
	console.log('admin post (native)', n.status());
	await page.setContent(
		`<h3>Admin POST /profile?/emergency</h3><pre style="white-space:pre-wrap">status ${r.status}\n${r.body}\n\nnative form post status ${n.status()}</pre>`
	);
	await page.screenshot({ path: `${q.SHOTS}/emergency-contacts-admin-submits-the-form.png` });
	expect(r.status).toBe(403);
	expect(n.status()).toBe(403);
	d = await q.openEmergencyTab(page, 'QA Admin');
	await expect(d).toContainText('No emergency contact on file');
});

test('emergency-contacts: Signed out', async ({ page, browser, baseURL }) => {
	const ctx = await browser.newContext();
	const anon = await ctx.newPage();
	const r = await q.post(
		anon,
		{ name: 'qa-anon', relationship: 'x', phoneNumber: '(555) 555-0104' },
		baseURL!
	);
	console.log('signed out (action header)', r.status, r.location, r.body);
	const n = await anon.request.post(`${baseURL}/profile?/emergency`, {
		form: { name: 'qa-anon', relationship: 'x', phoneNumber: '(555) 555-0104' },
		headers: { origin: baseURL!, accept: 'text/html' },
		maxRedirects: 0
	});
	console.log('signed out (native)', n.status(), n.headers()['location']);
	await anon.setContent(
		`<h3>Signed out POST /profile?/emergency</h3><pre style="white-space:pre-wrap">action post: ${r.status} ${r.location ?? ''} ${r.body.slice(0, 300)}\nnative post: ${n.status()} ${n.headers()['location'] ?? ''}</pre>`
	);
	await anon.screenshot({ path: `${q.SHOTS}/emergency-contacts-signed-out.png` });
	await ctx.close();
	await profile(page);
	expect(await q.values(page)).toEqual({ ...C1, ...C2 });
});

// The QA tenant has no profile phone number, so Contact info cannot be saved without changing the
// account for good. Only what needs no such write is checked here.
test('probe: unsaved text across the two forms', async ({ page }) => {
	await profile(page);
	const before = await contactInfo(page);
	console.log('profile phone on load', JSON.stringify(before[3]));
	await q.f(page, 'relationship').fill('qa-unsaved');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await page.waitForTimeout(1500);
	console.log(
		'refused contact save: emergency text now',
		await q.f(page, 'relationship').inputValue(),
		'success toast',
		await page.getByText('Successfully updated user info.').count()
	);
	const last = page.getByLabel('Last Name', { exact: true });
	await last.fill(before[1] + 'x');
	await saved(page);
	await page.waitForTimeout(1500);
	console.log(
		'unsaved contact-info text kept after emergency save:',
		(await last.inputValue()) === before[1] + 'x',
		'emergency field',
		await q.f(page, 'relationship').inputValue()
	);
	await q.shot(page, 'probe-unsaved-contact-text-after-emergency-save', false);
	await q.f(page, 'relationship').fill(C1.relationship);
	await saved(page);
	await q.go(page, '/profile');
	expect((await contactInfo(page)).slice(0, 3)).toEqual(before.slice(0, 3));
	expect(await q.values(page)).toEqual({ ...C1, ...C2 });
});

test('emergency-contacts: Clear the first contact', async ({ page }) => {
	await profile(page);
	for (const k of ['name', 'relationship', 'phoneNumber', 'email']) {
		await q.f(page, k).click();
		await page.keyboard.press('Control+a');
		await page.keyboard.press('Delete');
	}
	const r = await q.submit(page);
	const e = await q.errors(page);
	console.log('clear first', JSON.stringify(e), r?.status);
	expect(Object.keys(e).sort()).toEqual(['name', 'phoneNumber', 'relationship']);
	await q.shotEl(page, q.card(page), 'emergency-contacts-clear-the-first-contact');
	expect(await stored(page)).toEqual({ ...C1, ...C2 });
});

test('emergency-contacts: Remove the second contact (keyboard)', async ({ page }) => {
	await profile(page);
	await q.removeSecond(page).focus();
	await page.keyboard.press('Enter');
	await expect(q.addSecond(page)).toBeFocused();
	console.log(
		'focus after remove: Add a second contact; errors',
		JSON.stringify(await q.errors(page))
	);
	await q.saveBtn(page).focus();
	await page.keyboard.press('Enter');
	await expect(q.toast(page)).toBeVisible();
	await q.shot(page, 'emergency-contacts-remove-the-second-contact');
	await q.go(page, '/profile');
	expect(await q.values(page)).toEqual(C1);
	await expect(q.addSecond(page)).toBeVisible();
	// add again: must come back empty
	await q.addSecond(page).click();
	expect(await q.values(page)).toEqual({ ...C1, ...blank2 });
});
