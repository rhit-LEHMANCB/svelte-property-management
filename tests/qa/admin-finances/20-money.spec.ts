import { expect, test, type Page } from '@playwright/test';
import * as q from './support';

test.describe.configure({ timeout: 160_000 });
const row = (f: q.Figures, m: string) => f.months[m];
const c = q.cents;

async function money(page: Page, label: string) {
	const f = await q.figures(page);
	q.remember(label, f);
	console.log(
		label,
		JSON.stringify({
			Mar: row(f, 'Mar 2026'),
			Jul: row(f, 'Jul 2026'),
			Aug: row(f, 'Aug 2026'),
			Sep: row(f, 'Sep 2026'),
			Dec: row(f, 'Dec 2026'),
			T: row(f, 'Total'),
			held: f.tiles['Deposits held'],
			vac: f.props.filter((r) => r[0].startsWith(q.tag() + '-vac')),
			ranges: f.ranges
		})
	);
	return f;
}
const shotCollected = (page: Page, name: string) =>
	q.shot(page, name, q.section(page, 'Collected by month'));

test('deposit received, check, one payment covering several things', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const d = q.state().leases.d;
	const s = q.state();
	await money(page, 'm0');
	if (!s.figs.pay) {
		const pay: Record<string, string> = {};
		pay.dep = await q.record(page, d, {
			amount: 1200,
			receivedDate: '2026-03-10',
			applyTo: 'deposit'
		});
		q.remember('pay', pay);
		await money(page, 'm1-deposit');
		await q.shot(
			page,
			'finance-report-deposit-received-not-collected',
			q.section(page, 'Collected by month')
		);
		pay.check = await q.record(page, d, {
			amount: 1000,
			receivedDate: '2026-08-10',
			method: 'check',
			checkNumber: 'qa1',
			applyTo: 'rent'
		});
		q.remember('pay', pay);
		await money(page, 'm2-check');
		await shotCollected(page, 'finance-report-check-gross-equals-net');
		pay.multi = await q.record(page, d, {
			amount: 1150,
			receivedDate: '2026-09-05',
			applyTo: 'auto'
		});
		q.remember('pay', pay);
		await money(page, 'm3-multi');
		await shotCollected(page, 'finance-report-one-payment-covering-several-things');
	}
});

test('voided check, settlement, earlier year', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const d = q.state().leases.d;
	const pay = q.payments();

	pay.voided = await q.record(page, d, {
		amount: 333,
		receivedDate: '2026-07-15',
		method: 'check',
		checkNumber: 'qa2',
		applyTo: 'rent'
	});
	q.remember('pay', pay);
	const before = await money(page, 'm4-before-void');
	expect(c(row(before, 'Jul 2026')[4])).toBe(33300);
	expect((await q.voidPayment(page, d, pay.voided)).status()).toBe(200);
	const after = await money(page, 'm5-after-void');
	await shotCollected(page, 'finance-report-voided-check');
	expect(c(row(after, 'Jul 2026')[4])).toBe(0);

	const s = await q.settle(page, d, 1000, [{ amount: 200, reason: 'qa damage' }]);
	console.log('settle', s.status(), await s.text());
	const st = await money(page, 'm6-settled');
	await shotCollected(page, 'finance-report-deposit-partly-kept');
	await q.shot(page, 'finance-report-settled-deposit-not-held', q.section(page, 'Deposits held'));
	expect(c(row(st, 'Mar 2026')[4])).toBe(0);
	expect(c(row(st, 'Dec 2026')[2]) - c(row(q.state().figs.m0, 'Dec 2026')[2])).toBe(20000);
	expect(st.tiles['Deposits held']).toBe(q.state().figs.m0.tiles['Deposits held']);
});

test('earlier year', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const d = q.state().leases.d;
	const pay = q.payments();
	pay.old = await q.record(page, d, {
		amount: 10,
		receivedDate: '2025-12-15',
		method: 'cash',
		applyTo: 'rent'
	});
	q.remember('pay', pay);
	const now = await money(page, 'm7-2025');
	expect(now.ranges).toContain('2025');
	await page.getByRole('navigation', { name: 'Range' }).getByRole('link', { name: '2025' }).click();
	await expect(page).toHaveURL(/range=2025/);
	const y = await q.figures(page, '2025');
	q.remember('y2025', y);
	console.log(
		'2025',
		y.current,
		y.tiles,
		Object.keys(y.months),
		y.months['Total'],
		y.mrrRows['Dec 2025'],
		y.propNote
	);
	await q.shot(page, 'finance-report-earlier-year');
	const csv = await q.csv(page, '2025');
	console.log(csv.headers['content-disposition'], csv.text);
	expect(Object.keys(y.months)).toHaveLength(13);
	expect(y.tiles.MRR.split(' ')[1]).toBe(now.tiles.MRR.split(' ')[1]);
	expect(y.tiles['Owed now']).toBe(now.tiles['Owed now']);
});
