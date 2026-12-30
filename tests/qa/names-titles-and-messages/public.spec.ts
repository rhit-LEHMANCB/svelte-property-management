import { test, type Page } from '@playwright/test';
import { expect, goto, shot, sideways, SUFFIX, watchConsole } from './support';

// Automatic failure screenshots would not be blurred.
test.use({ screenshot: 'off', trace: 'off' });

/** These three pages are headed by the company name, so the spec names them itself. */
const NAMES: Record<string, string> = {
	'/signin': 'Sign in',
	'/forgot': 'Forgot password',
	'/reset': 'Reset password'
};
async function checkTitle(page: Page, how: string) {
	const path = new URL(page.url()).pathname;
	const h1 = (await page.locator('h1').first().innerText()).trim();
	console.log(`TITLE ${how} ${path} -> "${await page.title()}" (h1 "${h1}")`);
	await expect
		.soft(page, `${how} ${path}`)
		.toHaveTitle((h1 === 'Lehman Family LLC' ? NAMES[path] : h1) + SUFFIX);
}

test('signed-out pages: titles by address and link, no sideways scroll', async ({ page }) => {
	test.setTimeout(120000);
	const errors = watchConsole(page);
	await goto(page, '/signin');
	await checkTitle(page, 'address');
	await expect(page).toHaveTitle('Sign in | Lehman Family LLC');
	await page.locator('a[href="/forgot"]').click();
	await page.waitForURL(/forgot/);
	await page.waitForLoadState('networkidle');
	await checkTitle(page, 'link');
	await page.locator('a[href="/signin"]').first().click();
	await page.waitForURL(/signin/);
	await page.waitForLoadState('networkidle');
	await checkTitle(page, 'link');
	await goto(page, '/forgot');
	await checkTitle(page, 'address');
	console.log('public console errors', JSON.stringify(errors));
	expect.soft(errors).toEqual([]);
	for (const [name, path] of [
		['reset', '/reset'],
		['reset-bad-code', '/reset?mode=resetPassword&oobCode=qa-nt-bad'],
		['notfound', '/qa-nt-nowhere'],
		['signed-out-admin', '/admin/users']
	]) {
		const res = await goto(page, path);
		console.log('public', path, res?.status(), '->', new URL(page.url()).pathname);
		await checkTitle(page, 'address');
		await shot(page, `public-${name}`);
	}
	await page.setViewportSize({ width: 375, height: 812 });
	for (const path of ['/signin', '/forgot', '/reset', '/qa-nt-nowhere']) {
		await goto(page, path);
		expect.soft(await sideways(page), path).toEqual([]);
		await shot(page, `phone-public${path.replaceAll('/', '-')}`);
	}
});
