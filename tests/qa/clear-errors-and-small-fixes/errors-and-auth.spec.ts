import { test } from '@playwright/test';
import { expect, goto, shot, signInAs, watchConsole } from './support';

for (const [slug, query] of [
	['no-params', ''],
	['wrong-mode', '?mode=verifyEmail&oobCode=qa-madeup'],
	['missing-code', '?mode=resetPassword']
]) {
	test(`AC2 reset link ${slug}`, async ({ page }) => {
		const res = await goto(page, `/reset${query}`);
		await shot(page, `auth-reset-${slug}`);
		expect(res?.status()).toBe(400);
		await expect(page.getByText('Lehman Family LLC').first()).toBeVisible();
		await expect(page.locator('a[href="/forgot"]')).toBeVisible();
		await expect(page.getByLabel('New Password')).toHaveCount(0);
		await page.locator('a[href="/forgot"]').click();
		await expect(page).toHaveURL(/\/forgot$/);
	});
}

test('AC3 made-up reset code', async ({ page }) => {
	await goto(page, '/reset?mode=resetPassword&oobCode=qa-made-up-code-000');
	const pw = 'Qa-' + Math.random().toString(36).slice(2, 10) + '-9X';
	await page.getByLabel('New Password').fill(pw);
	await page.getByLabel('Verify Password').fill(pw);
	await page.getByRole('button', { name: 'Change Password' }).click();
	await expect(page.getByText(/expired or was already used/i)).toBeVisible();
	await expect(page.locator('a[href="/forgot"]')).toBeVisible();
	await shot(page, 'auth-reset-used-or-made-up-code');
});

test('AC6 signin bad tokens', async ({ playwright, baseURL }) => {
	const api = await playwright.request.newContext({ baseURL });
	const cases: [string, string | undefined][] = [
		['no idToken', '{}'],
		['empty', '{"idToken":""}'],
		['number', '{"idToken":12345}'],
		['invalid JSON', '{not json'],
		['empty body', undefined],
		['json null', 'null'],
		['unverifiable', '{"idToken":"qa-not-a-token"}']
	];
	const out: string[] = [];
	for (const [name, data] of cases) {
		const r = await api.post('/api/signin', {
			headers: { 'content-type': 'application/json', origin: baseURL! },
			data: data === undefined ? undefined : Buffer.from(data)
		});
		out.push(
			`${name}: ${r.status()} ${(await r.text()).slice(0, 80)} cookie=${Boolean(r.headers()['set-cookie'])}`
		);
	}
	await api.dispose();
	for (const line of out) {
		expect.soft(line).toContain('cookie=false');
		if (/^(no idToken|empty|number|unverifiable):/.test(line))
			expect.soft(line).toContain(': 401 ');
	}
});

async function errorState(page: import('@playwright/test').Page) {
	const link = await page
		.getByRole('main')
		.getByRole('link')
		.evaluateAll((a) => a.map((e) => `${e.textContent?.trim()}->${e.getAttribute('href')}`))
		.catch(() => []);
	const nav = await page.getByRole('navigation').count();
	const text = (await page.locator('body').innerText())
		.replace(/\S+@\S+/g, '[email]')
		.replace(/\n+/g, ' | ')
		.slice(0, 400);
	return { nav, link, text };
}

test('AC4 admin missing pages', async ({ page }) => {
	await signInAs(page, 'admin');
	await goto(page, '/admin/properties');
	const href = await page.locator('a[href$="/edit"]').first().getAttribute('href');
	const real = href!.split('/')[3];
	for (const [slug, path] of [
		['edit', '/admin/properties/qa-missing/edit'],
		['new-lease', '/admin/properties/qa-missing/leases/new'],
		['lease', '/admin/properties/qa-missing/leases/qa-missing'],
		['lease-on-real-property', `/admin/properties/${real}/leases/qa-missing`],
		['lease-payments', '/admin/properties/qa-missing/leases/qa-missing/payments']
	]) {
		const res = await goto(page, path);
		const s = await errorState(page);
		await shot(page, `errors-missing-${slug}`, false);
		expect.soft(res?.status()).toBe(404);
		expect.soft(s.nav).toBeGreaterThan(0);
		await expect.soft(page.locator('main a[href="/admin/properties"]').first()).toBeVisible();
	}
});

test('AC4 unknown address', async ({ page }) => {
	for (const who of ['signed-out', 'admin', 'tenant'] as const) {
		await page.context().clearCookies();
		if (who !== 'signed-out') await signInAs(page, who);
		for (const path of [
			'/qa-no-such-page',
			...(who === 'admin' ? ['/admin/qa-no-such-page'] : [])
		]) {
			const res = await goto(page, path);
			if (who === 'signed-out') await expect(page).toHaveURL(/\/signin/);
			else {
				expect.soft(res?.status()).toBe(404);
				await expect.soft(page.getByText('Lehman Family LLC').first()).toBeVisible();
				await expect.soft(page.getByRole('link', { name: 'Go to the home page' })).toBeVisible();
			}
			await shot(
				page,
				`errors-unknown-${who}${path.startsWith('/admin') ? '-admin-path' : ''}`,
				false
			);
		}
	}
});

test('AC5 tenant gets one answer for a real and a missing property', async ({ browser }) => {
	test.setTimeout(120000);
	const a = await (await browser.newContext()).newPage();
	await signInAs(a, 'admin');
	await goto(a, '/admin/properties');
	const real = (await a.locator('a[href$="/edit"]').first().getAttribute('href'))!;
	const t = await (await browser.newContext()).newPage();
	await signInAs(t, 'tenant');
	const results: { status?: number; text: string; data: string }[] = [];
	const paths = { real, missing: `/admin/properties/qa-missing-${Date.now().toString(36)}/edit` };
	for (const [slug, path] of Object.entries(paths)) {
		// The admin opens the address first, so a shared copy would be there to serve.
		expect((await goto(a, path))?.status()).toBe(slug === 'real' ? 200 : 404);
		await a.request.get(`${path}/__data.json`);
		const res = (await goto(t, path))!;
		const d = await t.request.get(`${path}/__data.json`);
		const data = (await d.text()).replace(/\S+@\S+/g, '[email]');
		results.push({ status: res.status(), text: await t.locator('body').innerText(), data });
		await shot(t, `errors-tenant-edit-${slug}`);
	}
	expect(results[0]).toEqual(results[1]);
	expect(results[0].status).toBe(401);
});

test('AC8 paste phone with country code', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	const errors = watchConsole(page);
	await signInAs(page, 'tenant');
	await goto(page, '/profile');
	const phone = page.locator('form[action="?/contact"] [name="phoneNumber"]');
	for (const [slug, value] of [
		['spaces', '+1 555 555 0187'],
		['digits', '+15555550187'],
		['plain', '5555550187'],
		['formatted', '+1 (555) 555-0187'],
		['one-space', '1 555 555 0187']
	]) {
		await phone.fill('');
		await page.evaluate((v) => navigator.clipboard.writeText(v), value);
		await phone.click();
		await page.keyboard.press('Control+V');
		if (slug === 'spaces') {
			await expect(phone).toHaveValue('(555) 555-0187');
			await phone.scrollIntoViewIfNeeded();
			await shot(page, 'profile-phone-paste', false, [
				'header',
				'aside',
				'nav',
				'form[action="?/contact"] input:not([name=phoneNumber])',
				'form[action="?/emergency"]'
			]);
		}
		await expect.soft(phone).toHaveValue('(555) 555-0187');
	}
	await phone.fill('');
	await phone.pressSequentially('+1 555 555 0187');
	await expect(phone).toHaveValue('(555) 555-0187');
	expect(errors).toEqual([]);
});
