import { expect, test, type Page } from '@playwright/test';
import * as q from './support';

test.describe.configure({ timeout: 180_000 });
const C = 'payment-history';
const admin = (page: Page) => q.signInAs(page, 'admin');
const history = (page: Page, key: string) =>
	page.locator(`[data-history="${q.state().leases[key].lid}"]`);
async function tenant(page: Page) {
	await q.signInAs(page, 'tenant');
	await q.go(page, '/payment');
}

test('Admin payment history: One payment covering several things', async ({ page }) => {
	await admin(page);
	await q.paymentsPage(page, q.state().leases.b);
	const e = q.entries(page).filter({ hasText: '$2,322.58' });
	await expect(e).toHaveCount(1);
	await expect(e).toContainText(/October 2024\s*\$822\.58/);
	await expect(e).toContainText(/November 2024\s*\$1,500\.00/);
	await q.shotEl(page, e, `${C}-one-payment-covering-several-things`);
});

test('Admin payment history: Wrong property or unknown lease', async ({ page }) => {
	await admin(page);
	const l = q.state().leases.a;
	await q.go(page, '/admin/properties');
	const other = (
		await page
			.locator('a[href*="/admin/properties/"]')
			.evaluateAll((a) => a.map((x) => x.getAttribute('href')!))
	)
		.map((h) => h.match(/properties\/([^/?]+)\/edit/)?.[1])
		.find((id) => id && id !== l.pid)!;
	const wrong = await q.go(page, `/admin/properties/${other}/leases/${l.lid}/payments`);
	await q.shot(page, `${C}-wrong-property-or-unknown-lease`, false);
	const unknown = await q.go(page, `/admin/properties/${l.pid}/leases/qa-nolease/payments`);
	console.log('wrong property', wrong?.status(), 'unknown', unknown?.status());
	expect([wrong?.status(), unknown?.status()]).toEqual([404, 404]);
});

test('Admin payment history: newest first, check number, note, recorded by, void only manual', async ({
	page
}) => {
	await admin(page);
	await q.paymentsPage(page, q.state().leases.a);
	const text = await q.entries(page).allInnerTexts();
	const all = text.join('\n');
	expect(all).toContain('Check #QACHK7731905');
	expect(all).toContain('qa-secret-note-zx81');
	expect(all).toMatch(/Recorded by .+ on \w{3} \d+, \d{4}/);
	const days = text.map((t) => Date.parse(t.match(/\w{3} \d{1,2}, \d{4}/)![0]));
	expect(days).toEqual([...days].sort((a, b) => b - a));
	await q.shot(page, `${C}-admin-list`);
	await q.design(page, 'payments-list');
});

test('Admin payment history: Mixed payments (read-only on existing online payments)', async ({
	page
}) => {
	await admin(page);
	// Find the existing QA lease that already has online payments; nothing on it is changed.
	await q.go(page, '/admin/properties');
	const ids = await page
		.locator('a[href*="/admin/properties/"]')
		.evaluateAll((a) => [
			...new Set(
				a
					.map((x) => x.getAttribute('href')!.match(/properties\/([^/?]+)\/edit/)?.[1])
					.filter(Boolean) as string[]
			)
		]);
	const wanted = ['IopO2Aqo5Glp3aY5CVqX', 'cMbStS2LIUsbkinqemgt', 'migrated-wrIhk0hPRVK1hDCaId8y'];
	let found = 0;
	for (const pid of ids) {
		if (found === wanted.length) break;
		await q.leasesTab(page, pid);
		for (const lid of wanted) {
			if (!(await page.locator(`a[href$="${lid}/payments"]`).count())) continue;
			found++;
			await q.paymentsPage(page, { pid, lid });
			const rows = await q.entries(page).all();
			const summary = [];
			for (const r of rows) {
				const t = (await r.innerText()).replace(/\n+/g, ' | ');
				const voidable = await r.getByRole('button', { name: /^Void / }).count();
				summary.push(`${t} [void:${voidable}]`);
				if (/^(Online|Card|Bank|Autopay)/.test(t)) expect(voidable).toBe(0);
			}
			console.log(lid, JSON.stringify(summary.map((x) => x.replace(/Paid by [^|]+/, 'Paid by X'))));
			const bal = await q.balance(page).innerText();
			console.log(lid, 'balance', bal.replace(/\n+/g, ' '));
			if (rows.length) await q.shot(page, `${C}-mixed-payments-${lid.slice(0, 6)}`);
			// Money on its way: open the form only, save nothing.
			const p = await page.request.post(`/api/lease/${lid}/payments/preview`, {
				data: q.paymentBody({ amount: 10 }),
				headers: q.json
			});
			const inFlight = (await p.json()).inFlight;
			console.log(lid, 'inFlight', JSON.stringify(inFlight));
			if (inFlight.bankCents + inFlight.autopayCents > 0) {
				const d = await q.openRecord(page);
				await q.fill(page, { amount: '10' });
				await expect(d.getByText(/already being processed/)).toBeVisible();
				await expect(d.getByRole('button', { name: 'Record payment' })).toBeEnabled();
				await q.shot(page, `manual-payments-bank-payment-processing`, false);
				await q.design(page, 'record-inflight', d);
				await d.getByRole('button', { name: 'Cancel' }).click();
			}
		}
	}
	console.log('found', found);
});

test('Tenant payment history: More than ten', async ({ page }) => {
	await admin(page);
	const l = q.state().leases.b;
	await q.paymentsPage(page, l);
	for (let n = (await q.entries(page).count()) + 1; n <= 14; n++)
		await q.apiRecord(page, l, {
			amount: 5,
			receivedDate: `2025-02-${String(n).padStart(2, '0')}`
		});
	await q.paymentsPage(page, l);
	await expect(q.entries(page)).toHaveCount(14);
	await page.context().clearCookies();
	await tenant(page);
	const h = history(page, 'b');
	await expect(h.locator('[data-payments] > li')).toHaveCount(10);
	await expect(h.locator('[data-payments] > li').first()).toContainText('Feb 14, 2025');
	await q.shotEl(page, h, `${C}-more-than-ten`);
	await q.design(page, 'tenant-history', h);
	await h.getByRole('button', { name: 'Show all 14 payments' }).click();
	await expect(h.locator('[data-payments] > li')).toHaveCount(14);
	await expect(h.locator('[data-payments] > li').last()).toContainText('Oct 15, 2024');
	await q.shotEl(page, h, `${C}-more-than-ten-all`);
});

test('Tenant payment history: Cash receipt (one tenant view), voided entry, Stripe portal', async ({
	page
}) => {
	await tenant(page);
	const a = history(page, 'a');
	const cash = a.locator('[data-payments] > li').filter({ hasText: 'Jan 5, 2025' });
	await expect(cash).toContainText('Cash');
	await expect(cash).toContainText('$1,500.00');
	await expect(cash).toContainText('Paid by New User');
	await q.shotEl(page, cash, `${C}-cash-receipt`);
	const v = a.locator('[data-payments] > li').filter({ hasText: 'Check returned' });
	await expect(v).toContainText('Void');
	await expect(v).toContainText(/Voided\s+on\s+\w{3} \d+, \d{4}: Check returned/);
	await q.shotEl(page, a, `${C}-tenant-voided`);
	for (const dark of [false, true]) {
		await q.setDark(page, dark);
		console.log(
			dark ? 'dark' : 'light',
			'tenant badge',
			JSON.stringify(await q.colors(v.getByText('Void', { exact: true })))
		);
		await q.shotEl(page, v, `${dark ? 'dark' : 'light'}-tenant-void-badge`);
	}
	await q.setDark(page, false);
	const portal = page.getByRole('button', { name: 'Open the Stripe portal' });
	await portal.scrollIntoViewIfNeeded();
	await q.shot(page, `${C}-stripe-portal`, false);
	await portal.click();
	await page.waitForURL(/billing\.stripe\.com/, { timeout: 45_000 });
	console.log(
		'portal opened',
		new URL(page.url()).host,
		'test mode:',
		page.url().includes('test_')
	);
});

test('What tenants never see: Private details and other leases', async ({ page }) => {
	await admin(page);
	await q.paymentsPage(page, q.state().leases.a);
	const adminName = (await q.entries(page).first().innerText()).match(/Recorded by (.+) on\s/)![1];
	await page.context().clearCookies();
	await tenant(page);
	const html = await (await page.request.get('/payment')).text();
	const data = await (await page.request.get('/payment/__data.json')).text();
	const other = q.state().leases.upcoming.lid;
	for (const [name, body] of [
		['html', html],
		['__data.json', data]
	] as const) {
		expect(body.length).toBeGreaterThan(500);
		const hits = ['QACHK7731905', 'qa-secret-note-zx81', other, adminName].filter((x) =>
			body.includes(x)
		);
		const keys = body.match(/"(note|checkNumber|recordedBy|voidedBy|recorded|voidable|payerUid)"/g);
		console.log(name, 'length', body.length, 'hits', hits, 'keys', [...new Set(keys)]);
		expect(hits).toEqual([]);
		expect(keys).toBeNull();
	}
	expect(data).not.toContain('"1042"');
	expect(data).not.toContain('Check #');
	await expect(history(page, 'a')).not.toContainText('QACHK');
	await q.shotEl(page, history(page, 'a'), `${C}-private-details`);
});

test('Older payments in the history: Older card payment / No date (read-only)', async ({
	page
}) => {
	await tenant(page);
	const rows = page.locator('[data-payments] > li');
	const mine = Object.values(q.state().leases).map((l) => l.lid);
	for (const h of await page.locator('[data-history]').all()) {
		const id = (await h.getAttribute('data-history'))!;
		if (mine.includes(id)) continue;
		const all = h.getByRole('button', { name: /Show all/ });
		if (await all.count()) await all.click();
		const t = await h.locator('[data-payments] > li').allInnerTexts();
		console.log(id, JSON.stringify(t.map((x) => x.replace(/\n+/g, ' | '))));
		if (t.length) await q.shotEl(page, h, `${C}-older-${id.slice(0, 14)}`);
	}
	const older = rows.filter({ hasText: /^Online/ });
	console.log(
		'online entries',
		await older.count(),
		'no date',
		await rows.filter({ hasText: 'Date not recorded' }).count()
	);
	for (const r of await older.all()) await expect(r).not.toContainText('Paid by');
});

test('What tenants never see: Former tenant', async ({ page }) => {
	await admin(page);
	const { a, b } = q.state().leases;
	const { sinkUid } = q.state().payments;
	// The second (QA-created) tenant pays on b and then leaves it; the QA tenant leaves a.
	await q.apiRecord(page, b, { amount: 33, receivedDate: '2025-03-10', payerUid: sinkUid });
	const removeTenant = async (l: q.Lease, email: string) => {
		await q.editLease(page, l);
		const emails = () =>
			page
				.locator('input[name="emails"]')
				.evaluateAll((i) => i.map((x) => (x as HTMLInputElement).value.toLowerCase()));
		const i = (await emails()).indexOf(email.toLowerCase());
		expect(i).toBeGreaterThanOrEqual(0);
		await page.getByRole('button', { name: `Remove tenant email ${i + 1}` }).click();
		await page.getByRole('button', { name: 'Save lease' }).click();
		await page.waitForTimeout(5000);
		await q.editLease(page, l);
		expect(await emails()).not.toContain(email.toLowerCase());
	};
	await removeTenant(a, q.tenantEmail());
	await removeTenant(b, q.sinkEmail());
	await page.context().clearCookies();
	await tenant(page);
	await expect(history(page, 'a')).toHaveCount(0);
	const data = await (await page.request.get('/payment/__data.json')).text();
	expect(data).not.toContain(a.lid);
	expect(data).not.toContain('Check returned');
	const row = history(page, 'b').locator('[data-payments] > li', { hasText: '$33.00' });
	await expect(row).toContainText('Paid by New User');
	await q.shotEl(page, row, `${C}-former-tenant`);
});

test('Payer names in the history: Deleted account', async ({ page }) => {
	await admin(page);
	await q.go(page, '/admin/users');
	await page.getByPlaceholder('Search users').fill(q.sinkEmail());
	await expect(page.getByRole('cell', { name: q.sinkEmail() })).toBeVisible();
	await expect(page.getByRole('button', { name: /^Actions for/ })).toHaveCount(1);
	await page.getByRole('button', { name: /^Actions for/ }).click();
	await page.getByRole('menuitem', { name: 'Delete' }).click();
	await page
		.getByRole('button', { name: /confirm|delete|yes/i })
		.last()
		.click();
	await expect(page.getByText('User Successfully Removed')).toBeVisible();
	await q.paymentsPage(page, q.state().leases.b);
	const row = q.entries(page).filter({ hasText: '$33.00' });
	await expect(row).toContainText('Paid by A former tenant');
	await q.shotEl(page, row, `${C}-deleted-account`);
	await page.context().clearCookies();
	await tenant(page);
	await expect(history(page, 'b')).toContainText('A former tenant');
});
