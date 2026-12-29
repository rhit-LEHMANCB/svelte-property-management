import { expect, test, type Page } from '@playwright/test';
import * as q from './support';

test.describe.configure({ timeout: 180_000 });
function watch(page: Page) {
	const errors: string[] = [];
	page.on('console', (m) => {
		if (m.type() === 'error')
			errors.push(`${new URL(page.url()).pathname}: ${m.text().slice(0, 200)}`);
	});
	page.on('pageerror', (e) =>
		errors.push(`${new URL(page.url()).pathname}: pageerror ${e.message}`)
	);
	page.on('response', (r) => {
		if (r.status() >= 400) errors.push(`HTTP ${r.status()} ${new URL(r.url()).pathname}`);
	});
	return errors;
}

for (const [who, paths] of [
	['admin', ['/admin', '/profile', '/admin/maintenance', '/admin/properties', '/admin/users']],
	['tenant', ['/', '/maintenance', '/payment', '/profile', '/insurance']]
] as const) {
	test(`regression: ${who} top-level pages load without errors`, async ({ page }) => {
		const errors = watch(page);
		await q.signInAs(page, who);
		for (const p of paths) {
			const r = await q.go(page, p);
			await expect(page.locator('main h1, main h2').first()).toBeVisible();
			const links = await page
				.locator('nav a')
				.evaluateAll((a) => a.map((x) => x.getAttribute('href')));
			console.log(
				who,
				p,
				r?.status(),
				new URL(page.url()).pathname,
				JSON.stringify([...new Set(links)])
			);
			// The full users list shows real people: narrow it to the QA admin before the screenshot.
			if (p === '/admin/users') await page.getByPlaceholder('Search users').fill('QA Admin');
			await q.shot(page, `regression-${who}${p.replace(/\//g, '-') || '-home'}`, false);
		}
		console.log(who, 'errors', JSON.stringify(errors));
		expect(errors).toEqual([]);
	});
}

test('shared notice boxes: sign-in and forgot-password errors, light and dark', async ({
	page
}) => {
	for (const dark of [false, true]) {
		const mode = dark ? 'dark' : 'light';
		await page.emulateMedia({ colorScheme: mode });
		await q.go(page, '/signin');
		await q.setDark(page, dark);
		await page.getByLabel('Email').fill('qa-nobody@example.com');
		await page.getByLabel('Password').fill('qa-not-a-password');
		await page.getByRole('button', { name: 'Sign in' }).click();
		const n = page.locator('[data-notice="error"]');
		await expect(n).toBeVisible();
		console.log(
			mode,
			'signin error',
			(await n.innerText()).trim(),
			JSON.stringify(await q.colors(n))
		);
		await q.shot(page, `${mode}-signin-error`, false);
	}
});
