import { test } from '@playwright/test';
import { expect, goto, pageData, session, shot } from './support';

test.use({ screenshot: 'off' });

type Req = { id: string; subject: string; dateAdded: string; propertyAddress: string };

test('paging and search cover every request', async ({ browser }) => {
	for (const [who, path] of [
		['tenant', '/maintenance'],
		['admin', '/admin/maintenance']
	] as const) {
		const page = await session(browser, who);
		const { data } = await pageData(page, path);
		const closed = data.closedMaintenanceRequests as Req[];
		await goto(page, path);
		await page.getByRole('tab', { name: `Closed (${closed.length})` }).click();
		const rows = page.locator('main tbody tr');
		await expect(rows).toHaveCount(Math.min(5, closed.length));
		await page.getByLabel('Items per page').selectOption('1');
		await expect(page.getByText(`Page 1 of ${closed.length}`)).toBeVisible();
		const seen = new Set<string>();
		for (let i = 0; i < closed.length; i++) {
			await expect(page.getByText(`Page ${i + 1} of ${closed.length}`)).toBeVisible();
			seen.add(await rows.locator('strong').innerText());
			if (i + 1 < closed.length) await page.getByRole('button', { name: 'Next page' }).click();
		}
		console.log(who, 'closed', closed.length, 'distinct subjects paged', seen.size);
		// Search from page 1 for the row that was on the last page.
		const last = await rows.locator('strong').innerText();
		await page.getByRole('button', { name: 'Previous page' }).click();
		await page.getByRole('searchbox').fill(last);
		await expect(rows.first().locator('strong')).toHaveText(last);
		await shot(page, `maintenance-paging-search-${who}`, 'main');
		await page.context().close();
	}
});

test('requests from outside the lease periods are hidden and ids stay private', async ({
	browser
}) => {
	const admin = await session(browser, 'admin');
	const tenant = await session(browser, 'tenant');
	const a = await pageData(admin, '/admin/maintenance');
	const t = await pageData(tenant, '/maintenance');
	const home = await pageData(tenant, '/');
	const all = (d: Record<string, unknown>) => [
		...(d.openMaintenanceRequests as Req[]),
		...(d.closedMaintenanceRequests as Req[])
	];
	const leases = home.data.leaseCards as { startDate: string; endDate?: string; address: string }[];
	const street = (s: string) => s.split(',')[0].trim().toLowerCase();
	const current = leases.find((l) => !l.endDate)!;
	const atHome = all(a.data).filter((r) => street(r.propertyAddress) === street(current.address));
	const day = (d: string) => new Date(d).toLocaleDateString('en-CA');
	const outside = atHome.filter(
		(r) =>
			!leases.some(
				(l) =>
					street(l.address) === street(current.address) &&
					day(r.dateAdded) >= l.startDate &&
					(!l.endDate || day(r.dateAdded) <= l.endDate)
			)
	);
	const visible = new Set(all(t.data).map((r) => r.id));
	console.log(
		'at property',
		atHome.length,
		'outside leases',
		outside.map((r) => day(r.dateAdded)),
		'tenant sees',
		visible.size
	);
	expect(outside.length).toBeGreaterThan(0);
	for (const r of outside) {
		expect(visible.has(r.id)).toBe(false);
		expect(t.raw).not.toContain(r.id);
		expect(home.raw).not.toContain(r.id);
	}
	await goto(tenant, '/maintenance');
	const open = (t.data.openMaintenanceRequests as Req[]).length;
	const closed = (t.data.closedMaintenanceRequests as Req[]).length;
	await expect(tenant.getByRole('tab', { name: `Open (${open})` })).toBeVisible();
	await tenant.getByRole('tab', { name: `Closed (${closed})` }).click();
	await shot(tenant, 'maintenance-lease-periods-tenant', 'main');
	await goto(tenant, '/');
	await expect(tenant.getByRole('region', { name: 'Maintenance' })).toContainText(String(open));

	for (const [who, page, paths] of [
		['tenant', tenant, ['/', '/maintenance', '/payment', '/profile', '/insurance']],
		[
			'admin',
			admin,
			['/admin', '/admin/maintenance', '/admin/users', '/admin/properties', '/admin/finances']
		]
	] as const) {
		for (const path of paths) {
			const { raw } = await pageData(page, path);
			const html = await (await page.request.get(path)).text();
			expect.soft(raw, `${who} ${path} data`).not.toContain('submitterId');
			expect.soft(html, `${who} ${path} html`).not.toContain('submitterId');
		}
		console.log('checked submitterId', who, paths.length);
	}
});
