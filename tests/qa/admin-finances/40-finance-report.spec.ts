import { expect, test } from '@playwright/test';
import * as q from './support';

test.describe.configure({ timeout: 160_000 });
const tag = () => q.tag();
const money = (s: string) => (s === '' ? 0 : Math.round(Number(s) * 100));

test('Admin / Default / Unknown range', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const r = await q.go(page, '/admin/finances');
	expect(r!.status()).toBe(200);
	await expect(page.getByRole('heading', { level: 1, name: 'Finances' })).toBeVisible();
	const f = await q.figures(page);
	q.remember('final', f);
	expect(f.current).toBe('Last 12 months');
	const m = Object.keys(f.months);
	expect([m[0], m[11]]).toEqual(['Dec 2026', 'Jan 2026']);
	await q.shot(page, 'finance-report-default');
	await q.shot(page, 'finance-report-admin', page.locator('nav[aria-label="Range"]'));
	for (const bad of ['1999', 'abc', '2027', '2024']) {
		const x = await q.figures(page, bad);
		expect(x.current).toBe('Last 12 months');
		expect(x.months).toEqual(f.months);
	}
	await q.go(page, '/admin/finances?range=1999');
	await q.shot(page, 'finance-report-unknown-range', q.section(page, 'Collected by month'));
});

test('MRR, occupancy and deposits', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const f = await q.figures(page);
	const base = q.state().figs.base;
	const diff = (t: string) => q.cents(f.tiles[t]) - q.cents(base.tiles[t]);
	const nums = (s: string) =>
		s
			.match(/(\d+) of (\d+)/)!
			.slice(1)
			.map(Number);
	// $1,000 prorated + $1,500 + two of $600 + $1,409.09; not the $900 upcoming or the ended lease.
	expect(diff('MRR')).toBe(100000 + 150000 + 60000 + 60000 + 140909);
	const [o0, t0] = nums(base.tiles.Occupied);
	const [o1, t1] = nums(f.tiles.Occupied);
	console.log(base.tiles, f.tiles);
	expect(t1 - t0).toBeGreaterThanOrEqual(0);
	expect(o1 - o0).toBe(2);
	const tiles = q.section(page, 'MRR').locator('xpath=ancestor::div[contains(@class,"grid")][1]');
	for (const n of [
		'current-and-upcoming-leases',
		'prorated-month',
		'two-leases-on-one-property',
		'one-vacant',
		'before-the-first-snapshot'
	])
		await q.shot(page, `finance-report-${n}`, tiles);
	await expect(q.section(page, 'MRR')).toContainText('Rent charged, before fees');
	await expect(q.section(page, 'MRR')).not.toContainText(/since/);
	await expect(q.section(page, 'MRR by month')).toContainText(
		'History starts with the first month saved'
	);
	expect(f.mrrRows['Nov 2026']).toBe('Not recorded');
	await q.shot(page, 'finance-report-mrr-history', q.section(page, 'MRR by month'));
});

test('Outstanding balances', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const f = await q.figures(page);
	const lid = (k: string) => q.state().leases[k].lid;
	const row = (k: string) => f.owing.find((r) => r.at(-1)!.includes(lid(k)))!;
	console.log(row('o'), row('b2'), row('d'));
	expect(row('o').slice(1, 4)).toEqual(['$2,000.00', '$1,000.00', '20 days overdue']);
	expect(row('b2').slice(2, 4)).toEqual(['$0.00', 'Due Dec 30, 2026']);
	const days = f.owing.map((r) => Number(r[3].match(/^(\d+) days? overdue/)?.[1] ?? -1));
	expect(days).toEqual([...days].sort((x, y) => y - x));
	const overdue = f.owing.reduce((t, r) => t + q.cents(r[2]), 0);
	const owed = f.owing.reduce((t, r) => t + q.cents(r[1]), 0);
	expect(f.tiles['Owed now']).toContain('Owed now');
	const amounts = f.tiles['Owed now'].match(/\$[\d,]+\.\d\d/g)!.map(q.cents);
	expect(amounts).toEqual([owed, overdue]);
	await q.go(page, '/admin/finances');
	const s = q.section(page, 'Outstanding');
	await s.getByRole('searchbox').fill(tag());
	await s.getByLabel('Items per page').selectOption('10');
	await expect(s.locator('tbody tr')).toHaveCount(7);
	await q.shot(page, 'finance-report-overdue-and-upcoming', s);
	await q.shot(page, 'finance-report-due-today', s);
	const link = s.locator('tbody tr', { hasText: '$2,000.00' }).getByRole('link');
	const href = await link.getAttribute('href');
	await link.click();
	await expect(page).toHaveURL(new RegExp(href! + '$'));
	await expect(page.getByRole('button', { name: 'Record payment' })).toBeVisible();
});

test('Vacant property and card rows', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const f = await q.figures(page);
	const vacant = f.props.find((r) => r[0] === `${tag()}-pay`)!;
	expect(vacant.slice(1, 4)).toEqual(['Vacant', '–', '$2,350.00']);
	// The card payment an earlier QA run made: $1,000 + $30 fee, $30.17 to Stripe.
	const card = f.props.find((r) => r[0] === 'qa-fin-1798612631334-card')!;
	expect(card.slice(3, 5)).toEqual(['$1,030.00', '$999.83']);
	console.log(
		'deleted rows',
		f.props.filter((r) => r[0].includes('Deleted'))
	);
	const s = q.section(page, 'Properties');
	await q.go(page, '/admin/finances');
	await s.getByRole('searchbox').fill(`${tag()}-pay`);
	await q.shot(page, 'finance-report-vacant-property', s);
	await s.getByRole('searchbox').fill('qa-fin-1798612631334-card');
	await q.shot(page, 'finance-report-net-per-property', s);
	await q.shot(page, 'stripe-fees-card-payment', s);
	await q.shot(page, 'finance-report-unknown-fee', s);
	await q.shot(page, 'finance-report-card-payment', q.section(page, 'Collected by month'));
	await expect(s).toContainText(/Net does not include Stripe's fee for \d+ payments/);
});

test('Per-property breakdown sums', async ({ page }) => {
	await q.signInAs(page, 'admin');
	for (const range of ['', '2026', '2025']) {
		const f = await q.figures(page, range);
		const sum = (i: number) => f.props.reduce((t, r) => t + q.cents(r[i]), 0);
		console.log(
			range,
			'rows',
			f.props.length,
			'sum',
			sum(3),
			sum(4),
			sum(5),
			'total',
			f.months.Total[4],
			f.months.Total[6],
			f.tiles['Owed now'],
			'deleted',
			f.props.filter((r) => r[0].includes('Deleted'))
		);
		expect(sum(3)).toBe(q.cents(f.months.Total[4]));
		expect(sum(4)).toBe(q.cents(f.months.Total[6]));
		expect(sum(5)).toBe(q.cents(f.tiles['Owed now']));
	}
});

test('Unknown Stripe fees notices', async ({ page }) => {
	await q.signInAs(page, 'admin');
	await q.go(page, '/admin/finances');
	const s = q.section(page, 'Collected by month');
	await expect(s).toContainText(/does not include Stripe's fee for \d+ payments yet/);
	await expect(s).toContainText(/Stripe's fee for \d+ payments is not available/);
	await q.shot(page, 'finance-report-two-unknown', s);
	await q.shot(page, 'finance-report-never-available', s);
});

test('Download CSV matches the page', async ({ page }) => {
	await q.signInAs(page, 'admin');
	for (const range of ['12m', '2026']) {
		const f = await q.figures(page, range);
		const [dl] = await Promise.all([
			page.waitForEvent('download'),
			page.getByRole('link', { name: 'Download CSV' }).click()
		]);
		const text = (await import('node:fs')).readFileSync(await dl.path(), 'utf8');
		console.log(range, dl.suggestedFilename(), '\n' + text);
		const lines = text.trim().split(/\r?\n/);
		expect(lines[0]).toBe(
			'Month,MRR,Rent,Late fees,Deposits kept,Transaction fees,Gross,Stripe fees,Net,Payments with unknown Stripe fee'
		);
		expect(lines).toHaveLength(13);
		for (const line of lines.slice(1)) {
			const c = line.split(',');
			const label = new Date(`${c[0]}-15T00:00:00Z`).toLocaleDateString('en-US', {
				month: 'short',
				year: 'numeric',
				timeZone: 'UTC'
			});
			const row = f.months[label];
			[2, 3, 4, 5, 6].forEach((col, i) =>
				expect(money(c[col]), `${label} col ${col}`).toBe(q.cents(row[i]))
			);
			// A month with online payments and no known fee has an empty cell, not 0.00.
			if (/^Not (known yet|available)/.test(row[5])) expect(c[7]).toBe('');
			else expect(Math.abs(money(c[7]))).toBe(Math.abs(q.cents(row[5])));
			expect(money(c[8])).toBe(q.cents(row[6]));
			const mrr = f.mrrRows[label];
			if (mrr === 'Not recorded') expect(c[1]).toBe('');
			else expect(money(c[1])).toBe(q.cents(mrr));
		}
		expect(text).not.toMatch(/@|qa-|Test Way/);
		expect(text).toMatch(/^2026-10,,[\d.]+,[\d.]+,[\d.]+,[\d.]+,[\d.]+,,[\d.]+,\d+$/m);
	}
	await q.go(page, '/admin/finances');
	await q.shot(
		page,
		'finance-report-download',
		page.locator('nav[aria-label="Range"]').locator('..')
	);
	await q.shot(page, 'finance-report-month-without-a-snapshot', q.section(page, 'MRR by month'));
});

test('Without the chart, keyboard', async ({ page }) => {
	await q.signInAs(page, 'admin');
	await q.go(page, '/admin/finances');
	const s = q.section(page, 'Collected by month');
	await expect(s.getByRole('table', { name: 'Collected by month' })).toBeVisible();
	await expect(s.getByRole('columnheader')).toHaveText([
		'Month',
		'Rent',
		'Late fees',
		'Deposits kept',
		'Transaction fees',
		'Gross',
		'Stripe fees',
		'Net'
	]);
	await q.shot(page, 'finance-report-without-the-chart', s);
	const buttons = s.getByRole('group', { name: 'Collected by month' }).getByRole('button');
	await buttons.last().focus();
	await expect(s.locator('[data-tooltip]')).toContainText('December 2026');
	await page.keyboard.press('ArrowLeft');
	await expect(s.locator('[data-tooltip]')).toContainText('November 2026');
	await page.keyboard.press('Home');
	await expect(s.locator('[data-tooltip]')).toContainText('January 2026');
	await page.keyboard.press('Escape');
	await expect(s.locator('[data-tooltip]')).toHaveCount(0);
	await buttons.nth(7).focus();
	await page.locator('[data-tooltip]').scrollIntoViewIfNeeded();
	await s.screenshot({ path: `${q.SHOTS}/finance-report-chart-keyboard.png`, scale: 'css' });
	const m = q.section(page, 'MRR by month');
	await m.getByText('Show as a table').focus();
	await page.keyboard.press('Enter');
	await expect(m.getByRole('table', { name: 'MRR by month' })).toBeVisible();
	await q.shot(page, 'finance-report-mrr-table', m);
});

test('Values reachable by touch', async ({ browser }) => {
	const ctx = await browser.newContext({
		viewport: { width: 390, height: 844 },
		hasTouch: true,
		isMobile: true
	});
	const page = await ctx.newPage();
	await q.signInAs(page, 'admin');
	await q.go(page, '/admin/finances');
	const s = q.section(page, 'Collected by month');
	await s.getByRole('group', { name: 'Collected by month' }).getByRole('button').last().tap();
	await expect(s.locator('[data-tooltip]')).toContainText('December 2026');
	await s
		.locator('[data-tooltip]')
		.screenshot({ path: `${q.SHOTS}/finance-report-chart-touch.png`, scale: 'css' });
	const m = q.section(page, 'MRR by month');
	await m.getByRole('group', { name: 'MRR by month' }).getByRole('button').last().tap();
	await expect(m.locator('[data-tooltip]')).toContainText('December 2026');
});
