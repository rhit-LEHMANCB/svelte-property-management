import { expect, test, type Page } from '@playwright/test';
import * as q from './support';

test.describe.configure({ timeout: 170_000 });
const COLS = ['rent', 'late', 'kept', 'fees', 'gross', 'stripe', 'net'] as const;
const c = q.cents;
/** Change of one month's column, in cents, between two readings. */
const delta = (a: q.Figures, b: q.Figures, m: string, col: (typeof COLS)[number]) =>
	c(b.months[m][COLS.indexOf(col)]) - c(a.months[m][COLS.indexOf(col)]);

async function money(page: Page, label: string) {
	const f = await q.figures(page);
	q.remember(label, f);
	const m = ['Jan', 'Mar', 'Jul', 'Aug', 'Sep', 'Dec'].map((n) => [n, f.months[`${n} 2026`]]);
	console.log(label, JSON.stringify(m), JSON.stringify(f.months.Total), f.tiles['Deposits held']);
	return f;
}
const shotCollected = (page: Page, name: string) =>
	q.shot(page, name, q.section(page, 'Collected by month'));
const keep = (k: string, id: string) => q.remember('pay', { ...(q.payments() ?? {}), [k]: id });

test('Deposit, check, one payment covering several things', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const d = q.state().leases.d;
	const m0 = await money(page, 'm0');
	keep(
		'dep',
		await q.record(page, d, { amount: 1200, receivedDate: '2026-03-10', applyTo: 'deposit' })
	);
	const m1 = await money(page, 'm1-deposit');
	await shotCollected(page, 'finance-report-deposit-received-not-collected');
	for (const col of COLS.filter((x) => x !== 'stripe'))
		expect(delta(m0, m1, 'Mar 2026', col)).toBe(0);
	expect(c(m1.tiles['Deposits held']) - c(m0.tiles['Deposits held'])).toBe(120000);

	keep(
		'check',
		await q.record(page, d, {
			amount: 1000,
			receivedDate: '2026-08-10',
			method: 'check',
			checkNumber: 'qa1',
			applyTo: 'rent'
		})
	);
	const m2 = await money(page, 'm2-check');
	await shotCollected(page, 'finance-report-check-gross-equals-net');
	expect(delta(m1, m2, 'Aug 2026', 'gross')).toBe(100000);
	expect(delta(m1, m2, 'Aug 2026', 'net')).toBe(100000);
	// The check pays January's rent, and counts in the month it was received.
	expect(delta(m1, m2, 'Jan 2026', 'gross')).toBe(0);

	keep(
		'multi',
		await q.record(page, d, { amount: 1150, receivedDate: '2026-09-05', applyTo: 'auto' })
	);
	const m3 = await money(page, 'm3-multi');
	await shotCollected(page, 'finance-report-one-payment-covering-several-things');
	console.log(
		'multi split late',
		delta(m2, m3, 'Sep 2026', 'late'),
		'rent',
		delta(m2, m3, 'Sep 2026', 'rent')
	);
	expect(delta(m2, m3, 'Sep 2026', 'late') + delta(m2, m3, 'Sep 2026', 'rent')).toBe(115000);
});

test('Voided check', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const d = q.state().leases.d;
	const m3 = q.state().figs['m3-multi'];
	const id = await q.record(page, d, {
		amount: 333,
		receivedDate: '2026-07-15',
		method: 'check',
		checkNumber: 'qa2',
		applyTo: 'rent'
	});
	keep('voided', id);
	const before = await money(page, 'm4-before-void');
	expect(delta(m3, before, 'Jul 2026', 'gross')).toBe(33300);
	expect((await q.voidPayment(page, d, id)).status()).toBe(200);
	const after = await money(page, 'm5-after-void');
	await shotCollected(page, 'finance-report-voided-check');
	for (const m of Object.keys(after.months)) expect(after.months[m]).toEqual(m3.months[m]);
});

test('Deposit partly kept', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const d = q.state().leases.d;
	const before = q.state().figs['m5-after-void'];
	const s = await q.settle(page, d, 1000, [{ amount: 200, reason: 'qa damage' }]);
	console.log('settle', s.status());
	expect(s.status()).toBe(200);
	const after = await money(page, 'm6-settled');
	await shotCollected(page, 'finance-report-deposit-partly-kept');
	await q.shot(page, 'finance-report-settled-deposit-not-held', q.section(page, 'Deposits held'));
	expect(delta(before, after, 'Mar 2026', 'gross')).toBe(0);
	expect(delta(before, after, 'Dec 2026', 'kept')).toBe(20000);
	expect(after.tiles['Deposits held']).toBe(q.state().figs.m0.tiles['Deposits held']);
});

test('Earlier year', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const d = q.state().leases.d;
	keep('old', await q.record(page, d, { amount: 10, receivedDate: '2025-12-15', applyTo: 'rent' }));
	const now = await money(page, 'm7-2025');
	expect(now.ranges).toContain('2025');
	await page.getByRole('navigation', { name: 'Range' }).getByRole('link', { name: '2025' }).click();
	await expect(page).toHaveURL(/range=2025/);
	const y = await q.figures(page, '2025');
	q.remember('y2025', y);
	console.log('2025', y.current, y.tiles, y.months, y.mrrRows, y.propNote);
	await q.shot(page, 'finance-report-earlier-year');
	const m = Object.keys(y.months);
	expect([m[0], m[11]]).toEqual(['Dec 2025', 'Jan 2025']);
	expect(c(y.months.Total[4])).toBe(1000);
	expect(y.tiles.MRR.match(/\$[\d,.]+/)![0]).toBe(now.tiles.MRR.match(/\$[\d,.]+/)![0]);
	expect(y.tiles['Owed now']).toBe(now.tiles['Owed now']);
});
