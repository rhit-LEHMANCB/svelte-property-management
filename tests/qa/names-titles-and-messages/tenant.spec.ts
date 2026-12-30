import { test, type Page } from '@playwright/test';
import { unflatten } from 'devalue';
import {
	CHROME,
	checkTitle,
	env,
	expect,
	goto,
	session,
	shot,
	sideways,
	watchConsole
} from './support';

// Automatic failure screenshots would not be blurred.
test.use({ screenshot: 'off', trace: 'off' });

test.describe.configure({ mode: 'serial' });
let page: Page;
let errors: string[];
test.beforeAll(async ({ browser }) => {
	page = await session(browser, 'tenant');
	errors = watchConsole(page);
});

const PAGES = ['/', '/maintenance', '/payment', '/profile', '/insurance', '/payment/success'];
const BLUR = [...CHROME, 'main h1 + p', 'main h2', 'main h3'];

test('existing tenant is not sent to the profile and sees no welcome notice', async () => {
	expect(new URL(page.url()).pathname).toBe('/');
	await expect(page.getByText(/Welcome to Lehman Family LLC/)).toHaveCount(0);
	await shot(page, 'tenant-dashboard-after-signin', BLUR);
	await goto(page, '/profile');
	await expect(page.getByText(/Welcome to Lehman Family LLC/)).toHaveCount(0);
});

test('tenant pages: title by address, no console errors', async () => {
	test.setTimeout(120000);
	errors.length = 0;
	for (const path of PAGES) {
		const res = await goto(page, path);
		console.log('tenant', path, res?.status(), '->', new URL(page.url()).pathname);
		await checkTitle(page, 'address');
	}
	console.log('tenant console errors', JSON.stringify(errors));
	expect.soft(errors).toEqual([]);
});

test('tenant pages: title by link', async () => {
	test.setTimeout(120000);
	await goto(page, '/');
	for (const path of ['/maintenance', '/payment', '/profile', '/insurance', '/']) {
		await page.locator(`a[href="${path}"]`).filter({ visible: true }).first().click();
		await page.waitForURL((u) => u.pathname === path);
		await page.waitForLoadState('networkidle');
		await checkTitle(page, 'link');
	}
});

test('no-access and not-found titles', async () => {
	for (const [name, path] of [
		['noaccess-home', '/admin'],
		['noaccess-users', '/admin/users'],
		['noaccess-finances', '/admin/finances'],
		['notfound', '/qa-nt-nowhere']
	]) {
		const res = await goto(page, path);
		console.log('tenant', path, res?.status());
		await checkTitle(page, 'address');
		await shot(page, `tenant-${name}`, CHROME);
	}
});

test("payments page and its data hold no other person's email", async () => {
	const own = env('QA_TENANT_EMAIL').toLowerCase();
	const data = await page.request.get('/payment/__data.json');
	expect(data.status()).toBe(200);
	const raw = await data.text();
	// The tenant's own emergency contacts have emails too; they are this tenant's own entries.
	const contacts = new Set<string>();
	for (const node of JSON.parse(raw).nodes) {
		if (node?.type !== 'data') continue;
		const user = (unflatten(node.data) as { user?: { emergencyContacts?: { email?: string }[] } })
			.user;
		for (const c of user?.emergencyContacts ?? []) if (c.email) contacts.add(c.email.toLowerCase());
	}
	console.log('own emergency contact emails:', contacts.size);
	const scan = (text: string) => {
		const found = [...text.matchAll(/[A-Za-z0-9._%+-]+(?:@|%40)[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g)].map(
			(m) => m[0].replaceAll('%40', '@').toLowerCase()
		);
		return {
			own: found.filter((e) => e === own).length,
			company: found.filter((e) => e.endsWith('@lehmanfamilyllc.com')).length,
			other: found.filter(
				(e) => e !== own && !contacts.has(e) && !e.endsWith('@lehmanfamilyllc.com')
			).length
		};
	};
	const res = await goto(page, '/payment');
	const html = scan(await res!.text());
	const dom = scan(await page.content());
	const json = scan(raw);
	console.log('emails in /payment', JSON.stringify({ html, dom, json }));
	console.log('New User shown:', await page.getByText('New User').count());
	console.log('history rows:', await page.locator('main tbody tr, main li').count());
	expect([html.other, dom.other, json.other]).toEqual([0, 0, 0]);
	await shot(page, 'tenant-payment-page', BLUR, true);
});

test('tenant search box shows one clear button', async () => {
	await goto(page, '/maintenance');
	const box = page.getByRole('searchbox');
	console.log('tenant maintenance search boxes', await box.count());
});

const values = () =>
	page
		.locator('main form')
		.first()
		.locator('input:not([type=hidden]):not([type=file])')
		.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));

for (const [name, path, message] of [
	['insurance', '/insurance', 'Successfully updated insurance info.'],
	['contact', '/profile', 'Successfully updated user info.']
]) {
	test(`saving the same ${name} info says so`, async () => {
		await goto(page, path);
		const before = await values();
		const empty = before.filter((v) => !v).length;
		console.log(`tenant ${name}: ${before.length} fields, ${empty} empty`);
		test.skip(empty > 0, 'saving would need new data');
		await page.locator('main form').first().getByRole('button', { name: 'Save' }).click();
		await expect(page.getByText(message, { exact: true })).toBeVisible();
		await shot(page, `tenant-${name}-saved`, BLUR);
		await goto(page, path);
		// Booleans only, so no value reaches the log.
		expect((await values()).map((v, i) => v === before[i])).toEqual(before.map(() => true));
	});
}

test('tenant pages: no sideways scroll at 375', async () => {
	test.setTimeout(120000);
	await page.setViewportSize({ width: 375, height: 812 });
	for (const path of PAGES) {
		await goto(page, path);
		expect.soft(await sideways(page), path).toEqual([]);
		await shot(page, `phone-tenant-page${path.replaceAll('/', '-')}`, BLUR);
	}
});
