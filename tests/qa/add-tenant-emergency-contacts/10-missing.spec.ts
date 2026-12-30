import { expect, test } from '@playwright/test';
import * as q from './support';

test.describe.configure({ timeout: 240_000 });
const consoleErrors: string[] = [];
test.beforeEach(({ page }) => {
	page.on(
		'console',
		(m) => m.type() === 'error' && consoleErrors.push(`${page.url()} ${m.text().slice(0, 200)}`)
	);
	page.on('pageerror', (e) =>
		consoleErrors.push(`${page.url()} PAGEERROR ${e.message.slice(0, 200)}`)
	);
});
test.afterAll(() => console.log('CONSOLE', JSON.stringify(consoleErrors)));

// The QA tenant now has a contact and the app never lets a tenant remove the last one, so the
// "Missing" states cannot be produced again. See the cycle 1 evidence.
test.skip('home-dashboards: Missing (not repeatable, see cycle 1)', () => {});
test.skip('home-dashboards: Never blocking (not repeatable, see cycle 1)', () => {});
test.skip('design: profile empty (not repeatable, see cycle 1)', () => {});

test('emergency-contacts + renters-insurance: users list markers', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const report: Record<string, string> = {};
	for (const [who, slug, expected] of [
		['current', 'emergency-contacts-current-tenant-without-a-contact', 'both'],
		['ended', 'emergency-contacts-not-on-a-current-lease-ended', 'none'],
		['upcoming', 'emergency-contacts-not-on-a-current-lease-upcoming', 'none'],
		['none', 'emergency-contacts-not-on-a-current-lease-no-lease', 'none'],
		['tenant', 'renters-insurance-tenant-without-policy', 'insurance']
	]) {
		const row = await q.userRow(
			page,
			who === 'tenant' ? process.env.QA_TENANT_EMAIL! : q.sink(who)
		);
		const badges = await row.locator('.badge-icon').count();
		report[who] =
			(await row.locator('td').first().innerText()).replace(/\n/g, ' | ') + ` badges=${badges}`;
		await q.shotEl(page, row, slug);
		if (who === 'current') await q.shotEl(page, row, 'emergency-contacts-insurance-missing-too');
		if (who === 'ended')
			await q.shotEl(page, row, 'renters-insurance-tenant-not-on-a-current-lease');
		expect.soft(badges, who).toBe(expected === 'none' ? 0 : 1);
		if (expected === 'both') {
			await expect.soft(row).toContainText('No insurance on file');
			await expect.soft(row).toContainText('No emergency contact on file');
		} else if (expected === 'insurance') {
			await expect.soft(row).toContainText('No insurance on file');
			await expect.soft(row).not.toContainText('No emergency contact on file');
		} else await expect.soft(row).not.toContainText('on file');
	}
	console.log(JSON.stringify(report, null, 1).replace(/[\w.+-]+@[\w.-]+/g, '<email>'));
});

test('emergency-contacts: None on file', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const d = await q.openEmergencyTab(page, q.sink('current'));
	await expect(d).toContainText('No emergency contact on file');
	await q.shotEl(page, d, 'emergency-contacts-none-on-file');
	for (const [n, width, height] of [
		['desktop', 640, 433],
		['phone', 390, 420]
	] as const) {
		await page.setViewportSize({ width, height });
		await page.waitForTimeout(400);
		await q.shot(page, `design-modal-none-${n}`, false);
	}
});
