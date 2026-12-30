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

test('home-dashboards: Missing', async ({ page }) => {
	await q.signInAs(page, 'tenant');
	await q.go(page, '/');
	const d = q.dash(page);
	// State guard: the Missing states can only be captured before the first save.
	await expect(d).toContainText('Missing');
	await expect(d).toContainText('No emergency contact is on file.');
	await q.design(page, 'dashboard-missing');
	await q.shotEl(page, d, 'home-dashboards-missing');
	await d.getByRole('link', { name: 'Add emergency contact' }).click();
	await expect(page).toHaveURL(/\/profile#emergency-contacts$/);
	await expect(q.card(page)).toBeInViewport();
	await q.setDark(page, false);
	await page.screenshot({
		path: `${q.SHOTS}/home-dashboards-missing-link-target.png`,
		mask: [page.getByLabel('Email').first()]
	});
	await page.setViewportSize({ width: 390, height: 844 });
	await q.go(page, '/');
	await d.getByRole('link', { name: 'Add emergency contact' }).click();
	await page.waitForTimeout(800);
	const box = await q.card(page).boundingBox();
	console.log('phone anchor card top', box?.y);
});

test('profile empty design', async ({ page }) => {
	await q.signInAs(page, 'tenant');
	await q.go(page, '/profile');
	await expect(q.f(page, 'name')).toHaveValue('');
	await q.design(page, 'profile-empty');
});

test('home-dashboards: Never blocking', async ({ page }) => {
	await q.signInAs(page, 'tenant');
	for (const [u, slug] of [
		['/payment', 'payment'],
		['/maintenance', 'maintenance']
	]) {
		const r = await q.go(page, u);
		expect(r!.status()).toBe(200);
		await expect(page).toHaveURL(new RegExp(u + '$'));
		console.log(u, (await page.getByRole('button').allInnerTexts()).join(',').slice(0, 300));
		await q.shot(page, `home-dashboards-never-blocking-${slug}`, false);
	}
});

test('emergency-contacts + renters-insurance: users list markers', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const report: Record<string, string> = {};
	for (const who of ['tenant', 'current', 'ended', 'upcoming', 'none']) {
		const row = await q.userRow(
			page,
			who === 'tenant' ? process.env.QA_TENANT_EMAIL! : q.sink(who)
		);
		report[who] = (await row.locator('td').first().innerText()).replace(/\n/g, ' | ');
		const badges = await row.locator('.badge-icon').count();
		report[who] += ` badges=${badges}`;
		const slug = {
			tenant: 'emergency-contacts-current-tenant-without-a-contact',
			current: 'emergency-contacts-insurance-missing-too',
			ended: 'renters-insurance-tenant-not-on-a-current-lease',
			upcoming: 'emergency-contacts-not-on-a-current-lease-upcoming',
			none: 'emergency-contacts-not-on-a-current-lease-no-lease'
		}[who]!;
		await q.shotEl(page, row, slug);
		if (who === 'tenant') await q.shotEl(page, row, 'renters-insurance-tenant-without-policy');
		if (who === 'tenant' || who === 'current') {
			expect(badges).toBe(1);
			await expect(row).toContainText('No insurance on file');
			await expect(row).toContainText('No emergency contact on file');
		} else {
			expect.soft(badges).toBe(0);
			await expect.soft(row).not.toContainText('on file');
		}
	}
	console.log(JSON.stringify(report, null, 1));
	await q.go(page, '/admin/users');
	await q.design(page, 'users-markers');
});

test('emergency-contacts: None on file', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const d = await q.openEmergencyTab(page, process.env.QA_TENANT_EMAIL!);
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
