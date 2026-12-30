import { test } from '@playwright/test';
import { expect, goto, shot, signInAs, watchConsole } from './support';

for (const [who, paths] of [
	[
		'admin',
		[
			'/admin',
			'/profile',
			'/admin/maintenance',
			'/admin/properties',
			'/admin/users',
			'/admin/finances'
		]
	],
	['tenant', ['/', '/maintenance', '/payment', '/profile', '/insurance']]
] as const) {
	test(`regression ${who} top-level pages`, async ({ page }) => {
		test.setTimeout(150000);
		const errors = watchConsole(page);
		await signInAs(page, who);
		for (const path of paths) {
			const res = await goto(page, path);
			expect.soft(res?.status(), path).toBe(200);
			await expect.soft(page.getByRole('heading', { level: 1 })).toBeVisible();
			// The Users list is never captured; other admin data is blurred.
			if (path === '/admin/users') continue;
			const slug = path === '/' ? 'dashboard' : path.slice(1).replace(/\//g, '-');
			const own = ['header', 'aside', 'nav', 'main input', 'main textarea'];
			const data = ['main h1 ~ *', 'main h1 + *', 'main section', 'main table', 'main ul'];
			await shot(
				page,
				`regression-${slug}-${who}`,
				false,
				who === 'admin' ? [...own, ...data] : own
			);
		}
		expect(errors).toEqual([]);
	});
}

for (const [who, start] of [
	['admin', '/admin/properties'],
	['tenant', '/profile']
] as const) {
	test(`regression ${who} Back after sign-out shows nothing usable`, async ({ page }) => {
		test.setTimeout(90000);
		await signInAs(page, who);
		await goto(page, '/maintenance');
		await goto(page, start);
		await page.getByRole('button', { name: 'Sign out' }).first().click();
		await page.waitForURL(/\/signin/);
		await page.waitForLoadState('networkidle');
		await page.goBack();
		await page.waitForTimeout(3000);
		const signedInUi = await page.getByRole('button', { name: 'Sign out' }).count();
		await shot(page, `regression-${who}-back-after-sign-out`, false, [
			'header',
			'aside',
			'main input',
			'main h1 ~ *'
		]);
		expect.soft(signedInUi).toBe(0);
		await goto(page, start);
		await expect(page).toHaveURL(/\/signin/);
	});
}
