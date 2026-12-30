import { expect, test } from '@playwright/test';
import * as q from './support';

test.describe.configure({ timeout: 200_000 });
for (const [role, pages] of [
	['tenant', ['/', '/maintenance', '/payment', '/profile', '/insurance']],
	['admin', ['/', '/profile', '/admin/maintenance', '/admin/properties', '/admin/users']]
] as const) {
	test(`regression: ${role} pages load without errors`, async ({ page }) => {
		const errs: string[] = [];
		page.on(
			'console',
			(m) =>
				(m.type() === 'error' || m.type() === 'warning') &&
				errs.push(`${new URL(page.url()).pathname} ${m.text().slice(0, 160)}`)
		);
		page.on('pageerror', (e) =>
			errs.push(`${new URL(page.url()).pathname} PAGEERROR ${e.message.slice(0, 160)}`)
		);
		page.on(
			'response',
			(r) => r.status() >= 400 && errs.push(`HTTP ${r.status()} ${new URL(r.url()).pathname}`)
		);
		await q.signInAs(page, role);
		for (const u of pages) {
			const r = await q.go(page, u);
			expect.soft(r!.status(), u).toBe(200);
			await expect.soft(page.getByRole('heading', { level: 1 })).toBeVisible();
			console.log(
				role,
				u,
				r!.status(),
				await page.getByRole('heading', { level: 1 }).first().innerText()
			);
		}
		console.log(role, 'errors', JSON.stringify(errs));
		if (role === 'admin') {
			const row = await q.userRow(page, process.env.QA_TENANT_EMAIL!);
			await row.locator('button').first().focus();
			await page.keyboard.press('Enter');
			const d = page.getByRole('dialog');
			await d.waitFor();
			await page.waitForTimeout(500);
			await d.getByRole('tab', { name: 'Info', exact: true }).focus();
			await page.keyboard.press('ArrowRight');
			await page.keyboard.press('ArrowRight');
			await page.keyboard.press('Enter');
			await expect(d.getByRole('tab', { name: 'Emergency Info' })).toHaveAttribute(
				'aria-selected',
				'true'
			);
			const focus: string[] = [];
			for (let i = 0; i < 6; i++) {
				await page.keyboard.press('Tab');
				focus.push(
					await page.evaluate(() =>
						(document.activeElement as HTMLElement).innerText
							.replace(/[\w.+-]+@[\w.-]+/g, '<email>')
							.slice(0, 30)
					)
				);
			}
			console.log('modal tab order', focus.join(' > '));
			await page.keyboard.press('Escape');
			await expect(d).toBeHidden();
		}
	});
}
