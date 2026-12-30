import { expect, test, type Page } from '@playwright/test';
import * as q from './support';

// The QA tenant starts each test with exactly q.C1 and is put back to it at the end.
test.describe.configure({ mode: 'default', timeout: 120_000 });
const consoleErrors: string[] = [];
test.beforeEach(async ({ page }) => {
	page.on(
		'console',
		(m) => m.type() === 'error' && consoleErrors.push(`${m.text().slice(0, 200)}`)
	);
	page.on('pageerror', (e) => consoleErrors.push(`PAGEERROR ${e.message.slice(0, 200)}`));
});
test.afterAll(() => console.log('CONSOLE', JSON.stringify(consoleErrors)));
test.afterEach(async ({ page, baseURL }) => {
	await q.signInAs(page, 'tenant').catch(() => {});
	await q.post(page, q.C1, baseURL!);
});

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
const SECOND = {
	secondName: 'qa-second',
	secondRelationship: 'qa-friend',
	secondPhoneNumber: '(555) 555-0102',
	secondEmail: ''
};

test('emergency-contacts: One contact + Saving emergency contacts', async ({ page }) => {
	await profile(page);
	const before = await contactInfo(page);
	const hosts = new Set<string>();
	page.on('request', (r) => hosts.add(`${r.method()} ${new URL(r.url()).host}`));
	await q.fillContacts(page, { name: 'qa-one', relationship: 'qa-aunt', email: '' });
	await saved(page);
	await q.shot(page, 'emergency-contacts-one-contact', false);
	console.log('browser requests during save', [...hosts]);
	expect(await stored(page)).toEqual({
		name: 'qa-one',
		relationship: 'qa-aunt',
		phoneNumber: '(555) 555-0101',
		email: ''
	});
	expect(await contactInfo(page)).toEqual(before);
	await q.shot(page, 'emergency-contacts-saving-emergency-contacts');
});

test('emergency-contacts: Blank second contact (keyboard)', async ({ page }) => {
	await profile(page);
	await q.f(page, 'relationship').fill('qa-blank-second');
	await q.addSecond(page).focus();
	await page.keyboard.press('Enter');
	await expect(q.f(page, 'secondName')).toBeFocused();
	await page.keyboard.press('Tab');
	await page.keyboard.press('Tab');
	await expect(q.f(page, 'secondPhoneNumber')).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(q.f(page, 'secondPhoneNumber')).toHaveValue('');
	await page.keyboard.press('Tab');
	await expect(q.saveBtn(page)).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(q.toast(page)).toBeVisible();
	await q.shot(page, 'emergency-contacts-blank-second-contact');
	expect(await stored(page)).toEqual({ ...q.C1, relationship: 'qa-blank-second' });
});

test('emergency-contacts: Change a contact', async ({ page }) => {
	await profile(page);
	const next = {
		name: 'qa-changed',
		relationship: 'qa-uncle',
		phoneNumber: '(555) 555-0109',
		email: 'qa9@example.com'
	};
	await q.fillContacts(page, next);
	await saved(page);
	expect(await stored(page)).toEqual(next);
	await q.shot(page, 'emergency-contacts-change-a-contact');
});

test('emergency-contacts: Surrounding spaces', async ({ page, baseURL }) => {
	await profile(page);
	await q.fillContacts(page, {
		name: '  qa-contact  ',
		relationship: '  qa-spaced  ',
		phoneNumber: '  5555550101  ',
		email: '  qa1@example.com  '
	});
	await saved(page);
	expect(await stored(page)).toEqual({ ...q.C1, relationship: 'qa-spaced' });
	await q.shot(page, 'emergency-contacts-surrounding-spaces');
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
	expect(await stored(page)).toEqual({ ...q.C1, relationship: 'qa-posted' });
});

test('emergency-contacts: Country code (typed, pasted, stored)', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await profile(page);
	const clear = async (name: string) => {
		await q.f(page, name).click();
		await page.keyboard.press('Control+a');
		await page.keyboard.press('Delete');
	};
	const paste = async (name: string, text: string) => {
		await clear(name);
		await page.evaluate((c) => navigator.clipboard.writeText(c), text);
		await page.keyboard.press('Control+v');
	};
	await q.addSecond(page).click();
	await q.f(page, 'secondName').fill('qa-second');
	await q.f(page, 'secondRelationship').fill('qa-friend');
	// typed +1 on the first, pasted 1- on the second
	await clear('phoneNumber');
	await q.f(page, 'phoneNumber').pressSequentially('+1 555 555 0187');
	await paste('secondPhoneNumber', '1-555-555-0188');
	await q.shotEl(page, q.card(page), 'emergency-contacts-country-code');
	await q.go(page, '/profile'); // screenshot may mask the DOM; redo on a clean page
	await q.addSecond(page).click();
	await q.f(page, 'secondName').fill('qa-second');
	await q.f(page, 'secondRelationship').fill('qa-friend');
	await clear('phoneNumber');
	await q.f(page, 'phoneNumber').pressSequentially('+1 555 555 0187');
	await paste('secondPhoneNumber', '1-555-555-0188');
	await saved(page);
	let v = await stored(page);
	expect([v.phoneNumber, v.secondPhoneNumber]).toEqual(['(555) 555-0187', '(555) 555-0188']);
	// pasted +1 on the first, typed leading 1 on the second
	await paste('phoneNumber', '+1 555 555 0185');
	await clear('secondPhoneNumber');
	await q.f(page, 'secondPhoneNumber').pressSequentially('15555550186');
	await saved(page);
	v = await stored(page);
	expect([v.phoneNumber, v.secondPhoneNumber]).toEqual(['(555) 555-0185', '(555) 555-0186']);
	await q.shot(page, 'emergency-contacts-country-code-stored');
});

test('emergency-contacts: Two contacts', async ({ page }) => {
	await profile(page);
	await q.fillContacts(page, {
		secondName: SECOND.secondName,
		secondRelationship: SECOND.secondRelationship,
		secondPhoneNumber: '5555550102'
	});
	await saved(page);
	await q.shot(page, 'emergency-contacts-two-contacts');
	expect(await stored(page)).toEqual({ ...q.C1, ...SECOND });
	await q.go(page, '/');
	const text = await q.dash(page).innerText();
	console.log('dashboard card:', text.replace(/\n+/g, ' | '));
	expect(text.indexOf('qa-contact')).toBeLessThan(text.indexOf('qa-second'));
});

test('emergency-contacts: Clear the first contact (second also saved)', async ({ page }) => {
	await profile(page);
	await q.fillContacts(page, {
		secondName: SECOND.secondName,
		secondRelationship: SECOND.secondRelationship,
		secondPhoneNumber: '5555550102'
	});
	await saved(page);
	for (const count of ['with a second contact', 'alone']) {
		await q.go(page, '/profile');
		if (count === 'alone') {
			await q.removeSecond(page).click();
			await saved(page);
			await q.go(page, '/profile');
		}
		const before = await q.values(page);
		for (const k of ['name', 'relationship', 'phoneNumber', 'email']) {
			await q.f(page, k).click();
			await page.keyboard.press('Control+a');
			await page.keyboard.press('Delete');
		}
		const r = await q.submit(page);
		const e = await q.errors(page);
		console.log('clear first', count, JSON.stringify(e), r?.status, await q.toast(page).count());
		expect(Object.keys(e).sort()).toEqual(['name', 'phoneNumber', 'relationship']);
		if (count === 'alone')
			await q.shotEl(page, q.card(page), 'emergency-contacts-clear-the-first-contact');
		expect(await stored(page)).toEqual(before);
	}
});

test('emergency-contacts: Remove the second contact (keyboard)', async ({ page }) => {
	await profile(page);
	await q.fillContacts(page, {
		secondName: SECOND.secondName,
		secondRelationship: SECOND.secondRelationship,
		secondPhoneNumber: '5555550102'
	});
	await saved(page);
	await q.go(page, '/profile');
	await q.removeSecond(page).focus();
	await page.keyboard.press('Enter');
	await expect(q.addSecond(page)).toBeFocused();
	await q.saveBtn(page).focus();
	await page.keyboard.press('Enter');
	await expect(q.toast(page)).toBeVisible();
	await q.shot(page, 'emergency-contacts-remove-the-second-contact');
	expect(await stored(page)).toEqual(q.C1);
	await q.addSecond(page).click();
	expect(await q.values(page)).toEqual({ ...q.C1, ...q.BLANK2 });
});

test('design: saved profile, on-file dashboard, modal; On file; admin and signed-out access', async ({
	page,
	browser,
	baseURL
}) => {
	const DATA = {
		name: 'qa-Maria Rivera',
		relationship: 'Mother',
		phoneNumber: '(555) 555-0142',
		email: 'qa-maria@example.com',
		secondName: 'qa-Dev Patel',
		secondRelationship: 'Friend',
		secondPhoneNumber: '(555) 555-0187',
		secondEmail: ''
	};
	await profile(page);
	await q.post(page, DATA, baseURL!);
	for (const [n, width, height] of [
		['desktop', 1280, 800],
		['phone', 390, 844]
	] as const) {
		await page.setViewportSize({ width, height });
		await q.go(page, '/profile');
		await saved(page); // the mockup shows the toast
		await q.shot(page, `design-profile-saved-${n}`);
	}
	await page.setViewportSize({ width: 1280, height: 800 });
	await q.go(page, '/');
	const d = q.dash(page);
	await expect(d).toContainText('On file');
	for (const t of ['qa-Maria Rivera', 'Mother', 'qa-Dev Patel', 'Friend'])
		await expect(d).toContainText(t);
	await q.shotEl(page, d, 'home-dashboards-on-file');
	await q.go(page, '/');
	await q.design(page, 'dashboard-onfile');
	await q.go(page, '/');
	await d.getByRole('link', { name: 'Update emergency contacts' }).click();
	await expect(page).toHaveURL(/\/profile#emergency-contacts$/);
	await expect(q.card(page)).toBeInViewport();

	// admin: contacts on file
	const actx = await browser.newContext();
	const admin = await actx.newPage();
	await q.signInAs(admin, 'admin');
	const m = await q.openEmergencyTab(admin, process.env.QA_TENANT_EMAIL!);
	await expect(m).toContainText('qa-Dev Patel');
	const links = await m.locator('a').evaluateAll((a) => a.map((x) => x.getAttribute('href')));
	console.log(
		'modal links',
		links.filter((l) => !l?.includes('@') || l.endsWith('@example.com')),
		(await m.innerText()).replace(/[\w.+-]+@(?!example)[\w.-]+/g, '<email>').replace(/\n+/g, ' | '),
		'inputs',
		await m.locator('input,textarea,select').count()
	);
	await q.shotEl(admin, m, 'emergency-contacts-contacts-on-file');
	for (const [n, width, height] of [
		['desktop', 640, 433],
		['phone', 390, 420]
	] as const) {
		await admin.setViewportSize({ width, height });
		await admin.waitForTimeout(400);
		await q.shot(admin, `design-modal-onfile-${n}`, false);
	}
	await admin.setViewportSize({ width: 1280, height: 800 });

	// admin profile and admin post
	await q.go(admin, '/profile');
	await expect(admin.getByRole('heading', { name: 'Contact info' })).toBeVisible();
	await expect(admin.getByText('Emergency contacts')).toHaveCount(0);
	await q.shot(admin, 'emergency-contacts-admin-profile');
	const data = { name: 'qa-admin-post', relationship: 'x', phoneNumber: '(555) 555-0103' };
	const r = await q.post(admin, data, baseURL!);
	const nat = await admin.request.post('/profile?/emergency', {
		form: data,
		headers: { origin: baseURL!, accept: 'text/html' },
		maxRedirects: 0
	});
	console.log('admin post', r.status, r.body.slice(0, 200), 'native', nat.status());
	await admin.setContent(
		`<h3>Admin POST /profile?/emergency</h3><pre style="white-space:pre-wrap">action post: ${r.status}\n${r.body.slice(0, 200)}\n\nnative form post: ${nat.status()}</pre>`
	);
	await admin.screenshot({ path: `${q.SHOTS}/emergency-contacts-admin-submits-the-form.png` });
	expect.soft(r.status).toBe(403);
	expect.soft(nat.status()).toBe(403);
	const am = await q.openEmergencyTab(admin, process.env.QA_ADMIN_EMAIL!);
	await expect.soft(am).toContainText('No emergency contact on file');
	await actx.close();

	// signed out
	const ctx = await browser.newContext();
	const anon = await ctx.newPage();
	const o = await q.post(anon, data, baseURL!);
	const on = await anon.request.post(`${baseURL}/profile?/emergency`, {
		form: data,
		headers: { origin: baseURL!, accept: 'text/html' },
		maxRedirects: 0
	});
	const line = `action post: ${o.status} ${o.location ?? ''} ${o.body.slice(0, 200)}\nnative post: ${on.status()} ${on.headers()['location'] ?? ''}`;
	console.log('signed out', line);
	await anon.setContent(
		`<h3>Signed out POST /profile?/emergency</h3><pre style="white-space:pre-wrap">${line}</pre>`
	);
	await anon.screenshot({ path: `${q.SHOTS}/emergency-contacts-signed-out.png` });
	await ctx.close();
	expect(await stored(page)).toEqual(DATA);

	// what a signed-in tenant can get: only their own contacts, and no admin data
	for (const u of ['/', '/profile', '/payment', '/maintenance', '/insurance']) {
		const res = await page.request.get(`${u === '/' ? '' : u}/__data.json`);
		const body = await res.text();
		console.log(
			'tenant data',
			u,
			res.status(),
			'mentions emergencyContacts',
			(body.match(/emergencyContacts/g) ?? []).length
		);
	}
	for (const u of ['/admin/users/__data.json', '/admin/users']) {
		const res = await page.request.get(u, { maxRedirects: 0 });
		const body = await res.text();
		console.log(
			'tenant GET',
			u,
			res.status(),
			res.headers()['location'] ?? '',
			body.slice(0, 80).replace(/[\w.+-]+@[\w.-]+/g, '<email>'),
			'has contacts',
			body.includes('qa-Maria')
		);
	}
});

// The QA tenant has no profile phone number, so Contact info cannot be saved without changing the
// account for good. Only what needs no such write is checked here.
test('probe: unsaved text across the two forms', async ({ page }) => {
	await profile(page);
	const before = await contactInfo(page);
	await q.f(page, 'relationship').fill('qa-unsaved');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await page.waitForTimeout(2000);
	console.log(
		'refused contact save: emergency text',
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
		(await last.inputValue()) === before[1] + 'x'
	);
	await q.go(page, '/profile');
	expect((await contactInfo(page)).slice(0, 3)).toEqual(before.slice(0, 3));
});
