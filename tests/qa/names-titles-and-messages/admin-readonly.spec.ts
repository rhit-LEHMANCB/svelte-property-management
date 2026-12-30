import { test, type Page } from '@playwright/test';
import {
	CHROME,
	checkTitle,
	env,
	expect,
	goto,
	session,
	shot,
	SHOTS,
	sideways,
	watchConsole
} from './support';

// Automatic failure screenshots would not be blurred.
test.use({ screenshot: 'off', trace: 'off' });
import { join } from 'node:path';

let page: Page;
let errors: string[];
test.beforeAll(async ({ browser }) => {
	page = await session(browser, 'admin');
	errors = watchConsole(page);
});

const PAGES = [
	'/admin',
	'/admin/maintenance',
	'/admin/properties',
	'/admin/properties/add',
	'/admin/users',
	'/admin/finances',
	'/profile',
	'/maintenance',
	'/payment',
	'/insurance',
	'/'
];

test('existing admin is not sent to the profile and sees no welcome notice', async () => {
	await goto(page, '/');
	console.log('admin landed on', new URL(page.url()).pathname);
	expect(new URL(page.url()).pathname).not.toBe('/profile');
	await goto(page, '/admin');
	expect(new URL(page.url()).pathname).toBe('/admin');
	await shot(page, 'admin-home-after-signin', CHROME);
	await goto(page, '/profile');
	await expect(page.getByText(/Welcome to Lehman Family LLC/)).toHaveCount(0);
});

test('admin pages: title by address, no console errors', async () => {
	test.setTimeout(150000);
	errors.length = 0;
	for (const path of PAGES) {
		const res = await goto(page, path);
		console.log('admin', path, res?.status(), '->', new URL(page.url()).pathname);
		await checkTitle(page, 'address');
	}
	console.log('admin console errors', JSON.stringify(errors));
	expect.soft(errors).toEqual([]);
});

test('admin pages: title by link', async () => {
	test.setTimeout(150000);
	await goto(page, '/admin');
	for (const path of [
		'/admin/maintenance',
		'/admin/properties',
		'/admin/properties/add',
		'/admin/users',
		'/admin/finances',
		'/profile',
		'/admin'
	]) {
		const link = page.locator(`a[href="${path}"]`).filter({ visible: true }).first();
		await link.click();
		await page.waitForURL((u) => u.pathname === path);
		await page.waitForLoadState('networkidle');
		await checkTitle(page, 'link');
	}
});

test('not-found page title, inside and by address', async () => {
	errors.length = 0;
	for (const path of ['/qa-nt-nowhere', '/admin/properties/qa-nt-nowhere/edit']) {
		const res = await goto(page, path);
		console.log('admin', path, res?.status());
		await checkTitle(page, 'address');
		await shot(page, `notfound-admin-${path.split('/').length}`, CHROME);
	}
});

test('search boxes show one clear button that works', async () => {
	test.setTimeout(150000);
	for (const path of [
		'/admin/users',
		'/admin/finances',
		'/admin/properties',
		'/admin/maintenance'
	]) {
		await goto(page, path);
		const tabs = path.endsWith('maintenance') ? ['Open', 'Closed'] : [''];
		for (const tab of tabs) {
			if (tab) await page.getByRole('tab', { name: new RegExp(tab) }).click();
			const boxes = page.getByRole('searchbox');
			const n = await boxes.count();
			console.log('search boxes', path, tab, n);
			for (let i = 0; i < n; i++) {
				const box = boxes.nth(i);
				const wrap = box.locator('..');
				await box.click();
				await box.pressSequentially('qa');
				await box.hover();
				await expect(wrap.getByRole('button', { name: 'Clear search' })).toHaveCount(1);
				const name = `clear-${path.split('/').pop()}${tab ? '-' + tab.toLowerCase() : ''}-${i}`;
				await wrap.screenshot({ path: join(SHOTS, `${name}.png`), scale: 'css' });
				await wrap.getByRole('button', { name: 'Clear search' }).click();
				await expect(box).toHaveValue('');
				await expect(wrap.getByRole('button', { name: 'Clear search' })).toHaveCount(0);
			}
		}
	}
});

test('admin pages: no sideways scroll at 375', async () => {
	test.setTimeout(150000);
	await page.setViewportSize({ width: 375, height: 812 });
	for (const path of PAGES) {
		await goto(page, path);
		expect.soft(await sideways(page), path).toEqual([]);
		await shot(page, `phone-admin-page${path.replaceAll('/', '-') || '-home'}`, [
			...CHROME,
			'main h1 + p'
		]);
	}
	await page.setViewportSize({ width: 1280, height: 720 });
});

test("how many tenants are on the QA tenant's lease", async () => {
	test.setTimeout(90000);
	await goto(page, '/admin/users');
	await page.getByRole('searchbox').fill(env('QA_TENANT_EMAIL'));
	const row = page.getByRole('row').filter({ has: page.getByRole('button', { name: /^Actions/ }) });
	await row
		.first()
		.getByRole('button', { name: /^Actions/ })
		.click();
	await page.getByRole('menuitem', { name: 'View More' }).click();
	const link = page.getByRole('dialog').locator('a[href^="/admin/properties/"]');
	await page.getByRole('dialog').getByText('Property', { exact: true }).waitFor();
	if (!(await link.count())) return console.log('QA tenant: no property');
	await goto(page, `${await link.getAttribute('href')}?tab=leases`);
	const leases = page.getByRole('list', { name: 'Leases' }).locator(':scope > li');
	const own = env('QA_TENANT_EMAIL').toLowerCase();
	let all = 0;
	for (const lease of await leases.all()) {
		const tenants = await lease
			.getByRole('list', { name: 'Tenants' })
			.locator('li')
			.allInnerTexts();
		if (!tenants.some((t) => t.toLowerCase().includes(own))) continue;
		all++;
		const others = tenants.filter((t) => !t.toLowerCase().includes(own));
		console.log(
			`QA tenant lease ${all}: ${tenants.length} tenant(s), others called New User: ${others.filter((t) => t.startsWith('New User')).length}`
		);
	}
	console.log('QA tenant leases at that property:', all);
});
