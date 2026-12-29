import { expect, test, type Page } from '@playwright/test';
import * as q from './support';

test.describe.configure({ timeout: 240_000 });
const C = 'manual-payments';
const admin = (page: Page) => q.signInAs(page, 'admin');
const owed = (page: Page, amount: string) =>
	expect(q.balance(page)).toContainText(
		new RegExp(`Owed\\s*${amount.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}`)
	);
async function open(page: Page, key: 'a' | 'b') {
	await admin(page);
	const l = await q.lease(page, key, q.L[key]);
	await q.paymentsPage(page, l);
	return l;
}
const remember = (key: string, id: string) => {
	const s = q.state();
	s.payments[key] = id;
	q.save(s);
};
const toast = (page: Page, text: RegExp) => expect(page.getByText(text).first()).toBeVisible();
const tomorrow = async (page: Page) => {
	const max = (await q.dialog(page).getByLabel('Date received').getAttribute('max'))!;
	console.log('business today', max);
	return new Date(Date.parse(max) + 86_400_000).toISOString().slice(0, 10);
};
const fieldErrors = async (page: Page) =>
	(await q.dialog(page).locator('[data-field-error]').allInnerTexts()).join(' | ');
/** Where each message sits relative to the fields, to judge "next to the field". */
const layout = (page: Page) =>
	q.dialog(page).evaluate((d) =>
		[...d.querySelectorAll('[data-field-error]')].map((e) => {
			const r = e.getBoundingClientRect();
			const invalid = [...d.querySelectorAll('[aria-invalid="true"]')].map((f) => {
				const b = f.getBoundingClientRect();
				return { name: f.getAttribute('name'), left: Math.round(b.left), bottom: b.bottom };
			});
			const near = invalid.find(
				(f) => Math.abs(f.left - r.left) < 4 && r.top >= f.bottom - 2 && r.top - f.bottom < 30
			);
			return `${e.textContent?.trim()} -> under ${near?.name ?? 'nothing'}`;
		})
	);

test('record-errors: the mockup state (deposit only, too much, future date, other)', async ({
	page
}) => {
	await open(page, 'a');
	await owed(page, '$2,000.00');
	const d = await q.openRecord(page);
	await q.fill(page, { applyTo: 'deposit', amount: '600.00', method: 'Other', desc: '' });
	await q.fill(page, { date: await tomorrow(page) });
	console.log('before pressing', await fieldErrors(page));
	await d.getByRole('button', { name: 'Record payment' }).click();
	await page.waitForTimeout(2000);
	console.log('after pressing', await fieldErrors(page));
	console.log('placement desktop', JSON.stringify(await layout(page)));
	await q.design(page, 'record-errors', d);
	await page.setViewportSize({ width: 390, height: 1200 });
	console.log('placement phone', JSON.stringify(await layout(page)));
	await page.setViewportSize({ width: 1280, height: 800 });
	await expect(d.getByText('At most $500.00 is owed for the deposit')).toBeVisible();
	await q.shotEl(page, d, `${C}-too-much-for-the-deposit`);
	await expect(d.getByLabel(/^Description/)).toHaveAttribute('aria-invalid', 'true');
	await q.shotEl(page, d, `${C}-other-without-a-description`);
	await expect(d.getByText(/cannot be in the future/i)).toBeVisible();
	await q.shotEl(page, d, `${C}-future-date`);
	await d.getByRole('button', { name: 'Cancel' }).click();
	await q.paymentsPage(page, q.state().leases.a);
	await expect(q.entries(page)).toHaveCount(0);
});

test('validation: bad amount, limits and payer not on the lease', async ({ page }) => {
	const l = await open(page, 'a');
	const d = await q.openRecord(page);
	for (const bad of ['0', '-5', '10.005', '1000000']) {
		await q.fill(page, { amount: bad, date: '2025-01-03' });
		await d.getByRole('button', { name: 'Record payment' }).click();
		await expect(d.getByLabel('Amount')).toHaveAttribute('aria-invalid', 'true');
		console.log(bad, '->', await fieldErrors(page), JSON.stringify(await layout(page)));
		if (bad === '10.005') await q.shotEl(page, d, `${C}-bad-amount`);
		const r = await page.request.post(`/api/lease/${l.lid}/payments`, {
			data: {
				...q.paymentBody({ amount: Number(bad), receivedDate: '2025-01-03' }),
				paymentId: crypto.randomUUID().replaceAll('-', ''),
				sendEmail: false,
				expected: 'x'
			},
			headers: q.json
		});
		expect(r.status(), bad).toBe(400);
	}
	for (const over of [
		{ receivedDate: '2023-12-31' },
		{ receivedDate: '2024-01-01' },
		{ receivedDate: '2025-02-30' },
		{ note: 'n'.repeat(501) },
		{ method: 'check', checkNumber: '1'.repeat(21) },
		{ method: 'other', methodDescription: 'd'.repeat(61) },
		{ applyTo: 'lateFees' },
		{ amount: 999999.99 }
	]) {
		const p = await (
			await page.request.post(`/api/lease/${l.lid}/payments/preview`, {
				data: q.paymentBody(over),
				headers: q.json
			})
		).json();
		console.log(JSON.stringify(over).slice(0, 50), JSON.stringify(p.errors), !!p.split);
	}
	// The QA tenant is on lease a but not on the upcoming lease.
	const uids = await d
		.getByLabel(/^Paid by/)
		.locator('option')
		.evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value).filter(Boolean));
	const other = q.state().leases.upcoming;
	await q.paymentsPage(page, other);
	const dd = await q.openRecord(page);
	const here = await dd
		.getByLabel(/^Paid by/)
		.locator('option')
		.evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value).filter(Boolean));
	await dd.getByRole('button', { name: 'Cancel' }).click();
	const outsider = uids.find((u) => !here.includes(u))!;
	expect(outsider).toBeTruthy();
	for (const payerUid of [outsider, 'qa-nobody']) {
		const r = await page.request.post(`/api/lease/${other.lid}/payments`, {
			data: {
				...q.paymentBody({ receivedDate: '2026-12-01', payerUid }),
				paymentId: crypto.randomUUID().replaceAll('-', ''),
				sendEmail: false,
				expected: 'x'
			},
			headers: q.json
		});
		console.log('payer not on lease', r.status(), await r.text());
		expect(r.status()).toBe(400);
	}
	await q.paymentsPage(page, other);
	await expect(q.entries(page)).toHaveCount(1);
	await q.shot(page, `${C}-payer-not-on-the-lease`);
});

test('pays for: rent only, automatic split', async ({ page }) => {
	const l = await open(page, 'a');
	await q.openRecord(page);
	await q.fill(page, { amount: '100', date: '2025-01-02', method: 'Cash', applyTo: 'rent' });
	let r = await q.submit(page);
	expect(r.status).toBe(200);
	await owed(page, '$1,900.00');
	await expect(q.balance(page)).toContainText('$500.00, $0.00 paid');
	await q.shot(page, `${C}-rent-only`);
	expect((await q.apiVoid(page, l, r.sent.paymentId)).status()).toBe(200);
	await q.paymentsPage(page, l);
	const d = await q.openRecord(page);
	await q.fill(page, { amount: '600', date: '2025-01-02', method: 'Cash' });
	const split = d.locator('[data-split]');
	await expect(split.locator('li').nth(0)).toContainText(/deposit.*\$500\.00/is);
	await expect(split.locator('li').nth(1)).toContainText(/January 2025.*\$100\.00/is);
	await q.shotEl(page, d, `${C}-automatic`);
	r = await q.submit(page);
	expect(r.status).toBe(200);
	await owed(page, '$1,400.00');
	expect((await q.apiVoid(page, l, r.sent.paymentId)).status()).toBe(200);
});

test('record: check for the full rent, check number', async ({ page }) => {
	const l = await open(page, 'a');
	for (const receivedDate of ['2025-01-02', '2025-01-03'])
		remember(
			`dep${receivedDate.slice(-1)}`,
			(
				await q.apiRecord(page, l, {
					amount: 250,
					receivedDate,
					method: 'check',
					applyTo: 'deposit'
				})
			).paymentId
		);
	await q.paymentsPage(page, l);
	await owed(page, '$1,500.00');
	await q.openRecord(page);
	await q.fill(page, { amount: '1500', date: '2025-01-04', check: '1042', paidBy: 1 });
	const r = await q.submit(page);
	expect(r.status).toBe(200);
	remember('full', r.sent.paymentId);
	await toast(page, /Payment of \$1,500\.00 recorded/);
	await owed(page, '$0.00');
	await q.shot(page, `${C}-check-for-the-full-rent`);
	await expect(q.entries(page).filter({ hasText: 'Check #1042' })).toHaveCount(1);
	await q.shot(page, `${C}-check-number`);
});

test('void: no reason, bounced check, already void; warning and badge colours', async ({
	page
}) => {
	const l = await open(page, 'a');
	const id = q.state().payments.full;
	const row = q.entries(page).filter({ hasText: 'Check #1042' });
	const v = page.locator('[data-void-payment]');
	const openVoid = async (reason: string) => {
		await row.getByRole('button', { name: /^Void / }).click();
		await v.getByLabel(/^Reason/).fill(reason);
		await v.getByRole('checkbox').setChecked(false);
	};
	await openVoid('   ');
	await v.getByRole('button', { name: 'Void payment' }).click();
	await expect(v.getByText('Enter a reason.')).toBeVisible();
	await q.design(page, 'void-error', v);
	await q.shotEl(page, v, `${C}-no-reason`);
	expect((await q.apiVoid(page, l, id, '')).status()).toBe(400);
	await v.getByLabel(/^Reason/).fill('Check returned');
	await v.getByRole('checkbox').setChecked(true);
	await q.design(page, 'void-default', v);
	await v.getByRole('button', { name: 'Cancel' }).click();
	const note = v.locator('[data-notice="warning"]');
	for (const dark of [false, true]) {
		await q.setDark(page, dark);
		await openVoid('Check returned');
		console.log(dark ? 'dark' : 'light', 'void warning', JSON.stringify(await q.colors(note)));
		await q.shotEl(page, v, `${dark ? 'dark' : 'light'}-void-warning`);
		await v.getByRole('button', { name: 'Cancel' }).click();
	}
	await q.setDark(page, false);
	await openVoid('Check returned');
	await v.getByRole('button', { name: 'Void payment' }).click();
	await toast(page, /Payment voided/);
	await owed(page, '$1,500.00');
	await expect(q.balance(page)).toContainText('due 2025-01-01');
	await expect(row).toContainText(/Voided\s+by .+ on\s+\w{3} \d+, \d{4}: Check returned/);
	await expect(row.getByRole('button', { name: /^Void / })).toHaveCount(0);
	await q.shot(page, `${C}-bounced-check`);
	for (const dark of [false, true]) {
		await q.setDark(page, dark);
		const badge = row.getByText('Void', { exact: true });
		console.log(dark ? 'dark' : 'light', 'void badge', JSON.stringify(await q.colors(badge)));
		await q.shotEl(page, row, `${dark ? 'dark' : 'light'}-void-badge`);
	}
	await q.shot(page, 'dark-payments-list');
	await q.setDark(page, false);
	const again = await q.apiVoid(page, l, id);
	expect(again.status()).toBe(409);
	console.log('already void', await again.text());
	await q.paymentsPage(page, l);
	await expect(row).toContainText('Check returned');
	await q.shot(page, `${C}-already-void`);
});

test('emails: cash (opted out) and the one receipt', async ({ page }) => {
	await open(page, 'a');
	let d = await q.openRecord(page);
	await expect(d.getByRole('checkbox', { name: /Email a receipt/ })).toBeChecked();
	const options = await d
		.getByLabel(/^Paid by/)
		.locator('option')
		.allInnerTexts();
	console.log('paid by options', JSON.stringify(options.map((o) => o.replace(/\S+@\S+/g, '@'))));
	const uids = await d
		.getByLabel(/^Paid by/)
		.locator('option')
		.evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value));
	// The QA tenant is the one who is not on the upcoming lease (that one has only the second tenant).
	await d.getByRole('button', { name: 'Cancel' }).click();
	await q.paymentsPage(page, q.state().leases.upcoming);
	const dd = await q.openRecord(page);
	const sink = (
		await dd
			.getByLabel(/^Paid by/)
			.locator('option')
			.evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value))
	).filter(Boolean)[0];
	await dd.getByRole('button', { name: 'Cancel' }).click();
	const qa = uids.find((u) => u && u !== sink)!;
	const s = q.state();
	Object.assign(s.payments, { qaUid: qa, sinkUid: sink });
	q.save(s);
	await q.paymentsPage(page, s.leases.a);
	d = await q.openRecord(page);
	await q.fill(page, {
		amount: '1500',
		date: '2025-01-05',
		method: 'Cash',
		paidBy: uids.indexOf(qa),
		email: false
	});
	await q.shotEl(page, d, `${C}-opted-out`);
	let r = await q.submit(page);
	expect(r.status).toBe(200);
	expect(r.sent.sendEmail).toBe(false);
	await owed(page, '$0.00');

	d = await q.openRecord(page);
	await q.fill(page, {
		amount: '10',
		date: '2025-01-06',
		method: 'Check',
		check: 'QACHK7731905',
		note: 'qa-secret-note-zx81',
		email: true
	});
	await expect(d.getByRole('checkbox', { name: /Email a receipt to .+ and .+/ })).toBeChecked();
	await q.shotEl(page, d, `${C}-receipt-form`);
	r = await q.submit(page);
	expect(r.status).toBe(200);
	expect(r.sent.sendEmail).toBe(true);
	console.log('email failures', JSON.stringify(r.body.emailFailures));
	expect(r.body.emailFailures).toEqual([]);
	await toast(page, /Payment of \$10\.00 recorded/);
	await q.shot(page, `${C}-receipt`);
});

test('void a deposit payment after settlement', async ({ page }) => {
	const l = await open(page, 'a');
	await q.leasesTab(page, l.pid);
	const row = page.locator('ul[aria-label="Leases"] > li', {
		has: page.locator(`a[href$="${l.lid}/payments"]`)
	});
	await row.getByRole('button', { name: 'Settle deposit' }).click();
	await row.getByRole('button', { name: 'Save settlement' }).click();
	await expect(row).toContainText('Settled');
	expect((await q.apiVoid(page, l, q.state().payments.dep2)).status()).toBe(200);
	await q.leasesTab(page, l.pid);
	await expect(row).toContainText('Deposit to settle');
	await q.shotEl(page, row, `${C}-after-settlement`);
	await q.paymentsPage(page, l);
	await owed(page, '$250.00');
	await expect(q.balance(page)).toContainText('$500.00, $250.00 paid, $250.00 held');
	await q.shot(page, `${C}-deposit-owed-again`);
});

test('void: prorated month', async ({ page }) => {
	const l = await open(page, 'b');
	await owed(page, '$3,822.58');
	const { paymentId } = await q.apiRecord(page, l, { amount: 822.58, receivedDate: '2024-10-15' });
	await q.paymentsPage(page, l);
	await owed(page, '$3,000.00');
	expect((await q.apiVoid(page, l, paymentId)).status()).toBe(200);
	await q.paymentsPage(page, l);
	await owed(page, '$3,822.58');
	await expect(q.balance(page)).not.toContainText('Credit');
	const d = await q.openRecord(page);
	await q.fill(page, { amount: '2500', date: '2024-10-15', method: 'Cash' });
	const split = d.locator('[data-split]');
	await expect(split.locator('li', { hasText: /October 2024.*\$822\.58/ })).toHaveCount(1);
	await q.shotEl(page, d, `${C}-split-shown`);
	await q.shot(page, `${C}-prorated-month`);
	await q.fill(page, { amount: '2322.58' });
	expect((await q.submit(page)).status).toBe(200);
	await owed(page, '$1,500.00');
});

test('paying ahead', async ({ page }) => {
	const l = await open(page, 'b');
	const d = await q.openRecord(page);
	await q.fill(page, { amount: '3000', date: '2025-01-03', method: 'Other', desc: 'Money order' });
	await expect(d.locator('[data-split]')).toContainText(/credit.*\$1,500\.00/is);
	await q.design(page, 'record-credit', d);
	await q.shotEl(page, d, `${C}-paying-ahead-preview`);
	const r = await q.submit(page);
	expect(r.status).toBe(200);
	await owed(page, '$0.00');
	await expect(q.balance(page)).toContainText(/Credit\s*\$1,500\.00/);
	await q.shot(page, `${C}-paying-ahead`);
	expect((await q.apiVoid(page, l, r.sent.paymentId)).status()).toBe(200);
});

test('balance changed meanwhile (second admin payment stands in)', async ({ page }) => {
	const l = await open(page, 'b');
	const d = await q.openRecord(page);
	await q.fill(page, { amount: '1500', date: '2025-01-03', method: 'Cash' });
	await q.apiRecord(page, l, { amount: 500, receivedDate: '2025-01-02' });
	const r = await q.submit(page);
	expect(r.status).toBe(409);
	await expect(d.getByText(/owes has changed/)).toBeVisible();
	await expect(d.locator('[data-split]')).toContainText(/December 2024\s*\$1,000\.00/);
	await expect(d.locator('[data-split]')).toContainText(/credit.*\$500\.00/is);
	await q.design(page, 'record-changed', d);
	await q.shotEl(page, d, `${C}-balance-changed-meanwhile`);
	const note = d.locator('[data-notice="warning"]');
	console.log('light changed warning', JSON.stringify(await q.colors(note)));
	await page.emulateMedia({ colorScheme: 'dark' });
	// The header button is behind the modal: flip the mode with the page's own class.
	const how = await page.evaluate(() => ({
		html:
			document.documentElement.className +
			' ' +
			JSON.stringify({ ...document.documentElement.dataset }),
		storage: JSON.stringify({ ...localStorage }),
		cookie: document.cookie.split(';').map((c) => c.trim().split('=')[0])
	}));
	console.log('theme storage', JSON.stringify(how));
	await d.getByRole('button', { name: 'Cancel' }).click();
	await q.setDark(page, true);
	const dd = await q.openRecord(page);
	await q.fill(page, { amount: '1500', date: '2025-01-03', method: 'Cash' });
	await q.apiRecord(page, l, { amount: 100, receivedDate: '2025-01-02' });
	expect((await q.submit(page)).status).toBe(409);
	console.log(
		'dark changed warning',
		JSON.stringify(await q.colors(dd.locator('[data-notice="warning"]')))
	);
	await q.shotEl(page, dd, 'dark-record-changed');
	await dd.getByRole('button', { name: 'Cancel' }).click();
	// Field errors in dark mode.
	const e = await q.openRecord(page);
	await q.fill(page, { amount: '0', method: 'Other', desc: '' });
	await e.getByRole('button', { name: 'Record payment' }).click();
	await q.shotEl(page, e, 'dark-record-errors');
	await e.getByRole('button', { name: 'Cancel' }).click();
	await q.setDark(page, false);
	await q.paymentsPage(page, l);
	await owed(page, '$900.00');
});

test('failure while saving (injected in the browser)', async ({ page }) => {
	const l = await open(page, 'b');
	const before = await q.entries(page).count();
	const d = await q.openRecord(page);
	await q.fill(page, { amount: '250', date: '2025-01-03', check: '77', note: 'qa keep me' });
	await page.route(/\/api\/lease\/[^/]+\/payments$/, (route) =>
		route.fulfill({
			status: 500,
			contentType: 'application/json',
			body: '{"message":"Internal Error"}'
		})
	);
	await d.getByRole('button', { name: 'Record payment' }).click();
	await expect(d.locator('[data-notice="error"]')).toBeVisible();
	await expect(d.getByLabel('Amount')).toHaveValue('250');
	await expect(d.getByLabel(/^Check number/)).toHaveValue('77');
	await expect(d.getByLabel(/^Private note/)).toHaveValue('qa keep me');
	await q.shotEl(page, d, `${C}-failure-while-saving`);
	console.log('error box', JSON.stringify(await q.colors(d.locator('[data-notice="error"]'))));
	await page.unrouteAll();
	await q.paymentsPage(page, l);
	await expect(q.entries(page)).toHaveCount(before);
});

test('double click or retry; other payments kept', async ({ page }) => {
	const l = await open(page, 'b');
	const { full } = await q.apiRecord(page, l, { amount: 100, receivedDate: '2025-01-04' });
	const again = await page.request.post(`/api/lease/${l.lid}/payments`, {
		data: full,
		headers: q.json
	});
	expect(again.status()).toBe(200);
	// Two identical requests at the same moment.
	await q.paymentsPage(page, l);
	const before = await q.entries(page).count();
	const body = q.paymentBody({ amount: 200, receivedDate: '2025-01-05' });
	const p = await (
		await page.request.post(`/api/lease/${l.lid}/payments/preview`, { data: body, headers: q.json })
	).json();
	const data = {
		...body,
		paymentId: crypto.randomUUID().replaceAll('-', ''),
		sendEmail: false,
		expected: p.split.token
	};
	const both = await Promise.all(
		[0, 1].map(() => page.request.post(`/api/lease/${l.lid}/payments`, { data, headers: q.json }))
	);
	console.log(
		'concurrent',
		both.map((r) => r.status())
	);
	expect(both.map((r) => r.status())).toEqual([200, 200]);
	await q.paymentsPage(page, l);
	await expect(q.entries(page)).toHaveCount(before + 1);
	await owed(page, '$600.00');
	await q.shot(page, `${C}-double-click-or-retry`);
	// Voiding one of two payments on the same month keeps the other.
	const { paymentId } = await q.apiRecord(page, l, { amount: 150, receivedDate: '2025-01-06' });
	expect((await q.apiVoid(page, l, paymentId)).status()).toBe(200);
	await q.paymentsPage(page, l);
	await owed(page, '$600.00');
	await q.shot(page, `${C}-other-payments-kept`);
});

test('ended lease owing $400, recorded from the Leases tab', async ({ page }) => {
	const l = await open(page, 'b');
	await q.apiRecord(page, l, { amount: 200, receivedDate: '2025-01-07' });
	await q.leasesTab(page, l.pid);
	await q.design(page, 'leases-default');
	const rows = page.locator('ul[aria-label="Leases"] > li');
	const row = rows.filter({ has: page.locator(`a[href$="${l.lid}/payments"]`) });
	for (const r of await rows.all()) {
		await expect(r.getByRole('button', { name: /^Record payment/ })).toHaveCount(1);
		await expect(r.getByRole('link', { name: /Payments/ })).toHaveCount(1);
	}
	await expect(row).toContainText(/ended/i);
	await expect(row).toContainText(/Owed\s*\$400\.00/);
	await row.getByRole('button', { name: /^Record payment/ }).click();
	await expect(q.dialog(page).getByLabel('Date received')).not.toHaveValue('');
	await q.fill(page, { amount: '400', date: '2025-01-08', method: 'Cash' });
	expect((await q.submit(page)).status).toBe(200);
	await toast(page, /Payment of \$400\.00 recorded/);
	await expect(row).toContainText(/Owed\s*\$0\.00/);
	expect(page.url()).toContain('tab=leases');
	await q.shot(page, `${C}-from-the-leases-tab`, false);
	await q.shotEl(page, row, `${C}-ended-lease`);
	await q.design(page, 'leases-recorded', undefined, false);
});

test('the one void notice', async ({ page }) => {
	const l = await open(page, 'b');
	const { paymentId } = await q.apiRecord(page, l, { amount: 25, receivedDate: '2025-01-09' });
	await q.paymentsPage(page, l);
	await q
		.entries(page)
		.filter({ hasText: '$25.00' })
		.getByRole('button', { name: /^Void / })
		.click();
	const v = page.locator('[data-void-payment]');
	await v.getByLabel(/^Reason/).fill('qa void notice test');
	await expect(v.getByRole('checkbox')).toBeChecked();
	const res = page.waitForResponse((x) => x.url().endsWith(`${paymentId}/void`));
	await v.getByRole('button', { name: 'Void payment' }).click();
	const out = await res;
	expect(out.status()).toBe(200);
	const body = await out.json();
	console.log('void email failures', JSON.stringify(body.emailFailures));
	expect(body.emailFailures).toEqual([]);
});

test('access: tenant and signed out', async ({ page, browser, baseURL }) => {
	await admin(page);
	const l = q.state().leases.a;
	const id = q.state().payments.dep1;
	const calls = async (p: Page) => {
		const post = async (url: string, data: unknown) =>
			(await p.request.post(url, { data, headers: q.json, maxRedirects: 0 })).status();
		const base = `/api/lease/${l.lid}/payments`;
		return [
			await post(`${base}/preview`, q.paymentBody({ receivedDate: '2025-01-05' })),
			await post(base, {
				...q.paymentBody({ receivedDate: '2025-01-05' }),
				paymentId: crypto.randomUUID().replaceAll('-', ''),
				sendEmail: false,
				expected: 'x'
			}),
			await post(`${base}/${id}/void`, { reason: 'qa', sendEmail: false })
		];
	};
	await q.paymentsPage(page, l);
	const before = await q.entries(page).allInnerTexts();
	for (const who of ['tenant', 'anon'] as const) {
		const ctx = await browser.newContext({ baseURL });
		const p = await ctx.newPage();
		if (who === 'tenant') await q.signInAs(p, 'tenant');
		const statuses = await calls(p);
		const pageRes = await p.goto(`/admin/properties/${l.pid}/leases/${l.lid}/payments`);
		await p.waitForLoadState('networkidle');
		const data = await p.request.get(
			`/admin/properties/${l.pid}/leases/${l.lid}/payments/__data.json`,
			{ maxRedirects: 0 }
		);
		const text = await data.text();
		console.log(
			who,
			statuses,
			'page',
			pageRes?.status(),
			new URL(p.url()).pathname,
			'__data',
			data.status(),
			text.slice(0, 300).replace(/[\w.+-]+@[\w.-]+/g, '***')
		);
		for (const secret of ['Check returned', 'QACHK', 'qa-secret', 'Recorded by'])
			expect(text).not.toContain(secret);
		await expect(p.getByText('Payment history')).toHaveCount(0);
		await q.shot(p, `${C}-${who === 'tenant' ? 'tenant' : 'not-signed-in'}`);
		expect(statuses).toEqual([401, 401, 401]);
		await ctx.close();
	}
	await q.paymentsPage(page, l);
	expect(await q.entries(page).allInnerTexts()).toEqual(before);
});

test('access: unknown lease or payment', async ({ page }) => {
	await admin(page);
	const l = q.state().leases.a;
	const post = async (url: string, data: unknown) =>
		(await page.request.post(url, { data, headers: q.json })).status();
	const s = [
		await post(`/api/lease/qa-nolease/payments/preview`, q.paymentBody({})),
		await post(`/api/lease/qa-nolease/payments`, {
			...q.paymentBody({}),
			paymentId: crypto.randomUUID().replaceAll('-', ''),
			sendEmail: false,
			expected: 'x'
		}),
		await post(`/api/lease/qa-nolease/payments/qa-nopay/void`, { reason: 'qa', sendEmail: false }),
		await post(`/api/lease/${l.lid}/payments/qanopayment0000000000000000000000/void`, {
			reason: 'qa',
			sendEmail: false
		})
	];
	console.log('unknown', s);
	expect(s).toEqual([404, 404, 404, 404]);
	await q.paymentsPage(page, l);
	await q.shot(page, `${C}-unknown-lease-or-payment`);
});

test('access: direct database access (signed out client)', async ({ page }) => {
	const l = q.state().leases.a;
	const base = `https://firestore.googleapis.com/v1/projects/lehman-realty-dev/databases/(default)/documents/leases/${l.lid}/manual_payments`;
	const read = await page.request.get(base);
	const one = await page.request.get(`${base}/${q.state().payments.full}`);
	const write = await page.request.post(base, { data: { fields: { qa: { stringValue: 'qa' } } } });
	const codes = [read.status(), one.status(), write.status()];
	await page.setContent(
		`<h1>Signed-out Firestore REST on manual_payments</h1><p>list: ${codes[0]}, get: ${codes[1]}, create: ${codes[2]}</p>`
	);
	await page.screenshot({ path: `${q.SHOTS}/${C}-direct-database-access.png` });
	expect(codes).toEqual([403, 403, 403]);
});
