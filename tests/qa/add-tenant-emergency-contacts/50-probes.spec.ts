import { expect, test, type Page } from '@playwright/test';
import * as q from './support';

test.describe.configure({ timeout: 200_000 });
const errs: string[] = [];
test.beforeEach(({ page }) => {
	page.on(
		'console',
		(m) => (m.type() === 'error' || m.type() === 'warning') && errs.push(m.text().slice(0, 160))
	);
	page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message.slice(0, 160)));
});
test.afterAll(() => console.log('CONSOLE', JSON.stringify(errs)));
const overflow = (page: Page, sel: string) =>
	page
		.locator(sel)
		.first()
		.evaluate((root) => {
			const r = root.getBoundingClientRect();
			const out = [...root.querySelectorAll('*')].filter((e) => {
				const b = e.getBoundingClientRect();
				return (
					b.width > 1 &&
					e.tagName !== 'INPUT' &&
					(b.right > r.right + 1 || b.right > innerWidth + 1)
				);
			});
			return {
				width: Math.round(r.width),
				vw: innerWidth,
				docOverflow: document.documentElement.scrollWidth - innerWidth,
				overflowing: out.length
			};
		});
const one = q.C1;

test('probe: long names, markup, phone width, dark', async ({ page, baseURL, browser }) => {
	await q.signInAs(page, 'tenant');
	const long = {
		name: 'qa-' + 'W'.repeat(97),
		relationship: 'qa-' + 'R'.repeat(97),
		phoneNumber: '(555) 555-0101',
		email: 'qa-' + 'e'.repeat(60) + '@' + 'd'.repeat(60) + '.example.com',
		secondName: "qa-<img src=x onerror=alert(1)> 😀 O'Brien",
		secondRelationship: 'qa-"friend" & <b>x</b>',
		secondPhoneNumber: '(555) 555-0102'
	};
	let dialogs = 0;
	page.on('dialog', (d) => {
		dialogs++;
		d.dismiss();
	});
	const r = await q.post(page, { ...long, name: '  ' + long.name + '  ' }, baseURL!);
	console.log(
		'long post (100 chars plus spaces)',
		r.body.slice(0, 40),
		'email length',
		long.email.length
	);
	const admin = await (await browser.newContext()).newPage();
	await q.signInAs(admin, 'admin');
	for (const [w, h, label] of [
		[1280, 800, 'desktop'],
		[390, 844, 'phone']
	] as const) {
		await page.setViewportSize({ width: w, height: h });
		await q.go(page, '/');
		console.log(
			label,
			'dashboard card',
			JSON.stringify(await overflow(page, 'section[aria-label="Emergency contacts"]'))
		);
		await q.shotEl(page, q.dash(page), `probe-long-names-dashboard-${label}`);
		await q.go(page, '/profile');
		console.log(label, 'profile card', JSON.stringify(await overflow(page, '#emergency-contacts')));
		await admin.setViewportSize({ width: w, height: h });
		const d = await q
			.openEmergencyTab(admin, process.env.QA_TENANT_EMAIL!.slice(0, 40))
			.catch(async () => q.openEmergencyTab(admin, process.env.QA_TENANT_EMAIL!));
		console.log(
			label,
			'modal',
			JSON.stringify(await overflow(admin, '[role="dialog"]')),
			'img in dialog',
			await d.locator('img[src="x"]').count()
		);
		await q.shot(admin, `probe-long-names-modal-${label}`, false);
	}
	console.log('alerts', dialogs);
	await page.setViewportSize({ width: 390, height: 844 });
	await q.go(page, '/profile');
	const sizes = await q
		.card(page)
		.locator('button, input')
		.evaluateAll((a) =>
			a.map((e) => {
				const b = e.getBoundingClientRect();
				return `${(e as HTMLElement).innerText || (e as HTMLInputElement).name}:${Math.round(b.width)}x${Math.round(b.height)}`;
			})
		);
	console.log(
		'phone target sizes',
		sizes.join(' '),
		'input types',
		await q
			.card(page)
			.locator('input')
			.evaluateAll((a) =>
				a.map(
					(i) =>
						`${(i as HTMLInputElement).type}/${i.getAttribute('autocomplete')}/${i.getAttribute('maxlength')}`
				)
			)
	);
	// readable two-contact data for the dark mode shots; restored at the end
	await q.post(
		page,
		{
			...one,
			secondName: 'qa-second',
			secondRelationship: 'qa-friend',
			secondPhoneNumber: '(555) 555-0102'
		},
		baseURL!
	);
	await page.setViewportSize({ width: 1280, height: 800 });
	await q.go(page, '/profile');
	await q.setDark(page, true);
	await q.shot(page, 'probe-dark-profile');
	console.log(
		'dark legend',
		JSON.stringify(await q.colors(q.card(page).locator('legend').first())),
		'hint',
		JSON.stringify(await q.colors(q.card(page).locator('label').last()))
	);
	await q.f(page, 'name').fill('');
	await q.saveBtn(page).click();
	await page.waitForTimeout(1000);
	await q.shotEl(page, q.card(page), 'probe-dark-profile-errors');
	await q.go(page, '/');
	await q.shotEl(page, q.dash(page), 'probe-dark-dashboard');
	await q.setDark(page, false);
	await q.setDark(admin, true);
	await admin.setViewportSize({ width: 1280, height: 800 });
	const d = await q.openEmergencyTab(admin, process.env.QA_TENANT_EMAIL!);
	await q.shotEl(admin, d, 'probe-dark-modal');
	console.log('dark link', JSON.stringify(await q.colors(d.locator('a').first())));
	await q.setDark(admin, false);
	await q.post(page, one, baseURL!);
	await q.go(page, '/profile');
	expect(await q.values(page)).toEqual(one);
});

test('probe: keyboard only, focus, remove with errors, double submit', async ({
	page,
	baseURL
}) => {
	await q.signInAs(page, 'tenant');
	await q.post(
		page,
		{
			...one,
			secondName: 'qa-second',
			secondRelationship: 'qa-friend',
			secondPhoneNumber: '(555) 555-0102'
		},
		baseURL!
	);
	await q.go(page, '/profile');
	// tab order through the card
	await q.f(page, 'name').focus();
	const order: string[] = [];
	for (let i = 0; i < 12; i++) {
		order.push(
			await page.evaluate(
				() =>
					document.activeElement!.getAttribute('name') ||
					document.activeElement!.getAttribute('aria-label') ||
					(document.activeElement as HTMLElement).innerText
			)
		);
		await page.keyboard.press('Tab');
	}
	console.log('tab order', order.join(' > '));
	// mouse add / remove focus
	await q.removeSecond(page).click();
	await q.addSecond(page).click();
	await expect(q.f(page, 'secondName')).toBeFocused();
	// partial second, errors, then Remove clears them; adding again is clean
	await q.f(page, 'secondName').fill('qa-half');
	await q.saveBtn(page).click();
	await page.waitForTimeout(1000);
	console.log('partial second errors', JSON.stringify(await q.errors(page)));
	await q.removeSecond(page).focus();
	await page.keyboard.press('Space');
	await expect(q.addSecond(page)).toBeFocused();
	await page.keyboard.press('Space');
	console.log(
		'after re-add errors',
		JSON.stringify(await q.errors(page)),
		'values',
		JSON.stringify(await q.values(page))
	);
	// Enter in a text field submits; blank second is ignored
	let posts = 0;
	page.on('request', (r) => r.url().includes('?/emergency') && posts++);
	await q.f(page, 'relationship').press('Enter');
	await expect(q.toast(page)).toBeVisible();
	await q.saveBtn(page).dblclick();
	await page.waitForTimeout(2000);
	console.log('posts after Enter + double click', posts);
	await q.go(page, '/profile');
	console.log('stored', JSON.stringify(await q.values(page)));
	// a slow save: is a second submit possible while the first is pending?
	let slow = 0;
	await page.route('**/profile?/emergency', async (r) => {
		slow++;
		await new Promise((done) => setTimeout(done, 3000));
		await r.continue();
	});
	await q.saveBtn(page).click();
	await page.waitForTimeout(500);
	console.log('while pending: button enabled', await q.saveBtn(page).isEnabled());
	await q.saveBtn(page).click();
	await page.waitForTimeout(7000);
	console.log('posts from two clicks during a slow save', slow);
	await page.unroute('**/profile?/emergency');
	// Delete key in front of punctuation
	await q.go(page, '/profile');
	const phone = q.f(page, 'phoneNumber');
	for (const [label, pos] of [
		['before "("', 0],
		['before ")"', 4],
		['before " "', 5],
		['before "-"', 9]
	] as const) {
		await phone.fill('(555) 555-0187');
		await phone.evaluate((i: HTMLInputElement, p) => i.setSelectionRange(p, p), pos);
		await phone.focus();
		await phone.evaluate((i: HTMLInputElement, p) => i.setSelectionRange(p, p), pos);
		const trail: string[] = [];
		for (let n = 0; n < 3; n++) {
			await page.keyboard.press('Delete');
			trail.push(await phone.evaluate((i: HTMLInputElement) => `${i.value}@${i.selectionStart}`));
		}
		console.log('Delete x3', label, JSON.stringify(trail));
	}
});

test('probe: unsaved removal is not stored', async ({ page, baseURL }) => {
	await q.signInAs(page, 'tenant');
	await q.post(
		page,
		{
			...one,
			secondName: 'qa-second',
			secondRelationship: 'qa-friend',
			secondPhoneNumber: '(555) 555-0102'
		},
		baseURL!
	);
	await q.go(page, '/profile');
	await q.removeSecond(page).click();
	await q.go(page, '/profile');
	await expect(q.f(page, 'secondName')).toHaveValue('qa-second');
	// emptying the second contact by hand and saving drops it
	for (const k of ['secondName', 'secondRelationship', 'secondPhoneNumber']) {
		await q.f(page, k).click();
		await page.keyboard.press('Control+a');
		await page.keyboard.press('Delete');
	}
	await q.saveBtn(page).click();
	await expect(q.toast(page)).toBeVisible();
	console.log(
		'second section still shown after saving it emptied:',
		await q.f(page, 'secondName').count()
	);
	await q.go(page, '/profile');
	expect(await q.values(page)).toEqual(one);
});
