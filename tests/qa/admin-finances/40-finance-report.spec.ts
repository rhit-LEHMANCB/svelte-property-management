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
	for (const bad of ['1999', 'abc', '2027']) {
		const x = await q.figures(page, bad);
		expect(x.current).toBe('Last 12 months');
		expect(x.months).toEqual(f.months);
	}
	await q.go(page, '/admin/finances?range=1999');
	await q.shot(page, 'finance-report-unknown-range', q.section(page, 'Collected by month'));
});

test('tiles: MRR, occupancy, deposits, change', async ({ page }) => {
	await q.signInAs(page, 'admin');
	await q.go(page, '/admin/finances');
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
	await q.shot(page, 'finance-report-mrr-history', q.section(page, 'MRR by month'));
});

test('Outstanding balances', async ({ page }) => {
	await q.signInAs(page, 'admin');
	await q.go(page, '/admin/finances');
	const s = q.section(page, 'Outstanding');
	await s.getByRole('searchbox').fill(tag());
	await s.getByLabel('Items per page').selectOption('10');
	await expect(s.locator('tbody tr')).toHaveCount(5);
	console.log(await s.locator('tbody tr').allInnerTexts());
	await q.shot(page, 'finance-report-overdue-and-upcoming', s);
	await q.shot(page, 'finance-report-due-today', s);
	const href = await s.locator('tbody tr').first().getByRole('link').getAttribute('href');
	await s.locator('tbody tr').first().getByRole('link').click();
	await expect(page).toHaveURL(new RegExp(href! + '$'));
	await expect(page.getByRole('button', { name: 'Record payment' })).toBeVisible();
});

test('Per-property breakdown sums', async ({ page }) => {
	await q.signInAs(page, 'admin');
	for (const range of ['', '2026']) {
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
	await q.go(page, '/admin/finances');
	const s = q.section(page, 'Properties');
	await s.getByRole('searchbox').fill(tag());
	await q.shot(page, 'finance-report-vacant-property', s);
	await q.shot(page, 'finance-report-unknown-fee', s);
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
			expect(Math.abs(money(c[7]))).toBe(Math.abs(q.cents(row[5])));
			expect(money(c[8])).toBe(q.cents(row[6]));
			const mrr = f.mrrRows[label];
			if (mrr === 'Not recorded') expect(c[1]).toBe('');
			else expect(money(c[1])).toBe(q.cents(mrr));
		}
		expect(text).not.toMatch(/@|qa-|Test Way/);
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

test('touch and phone layout', async ({ browser }) => {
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
	const over = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
	console.log('phone width', over);
	await q.shot(page, 'design-finances-data-phone');
	await q.shot(page, 'design-finances-gaps-phone', s);
	await q.go(page, '/admin');
	await q.shot(page, 'design-admin-home-phone');
	await page
		.getByRole('button', { name: /menu|navigation/i })
		.first()
		.click();
	await page.waitForTimeout(600);
	await page.screenshot({ path: `${q.SHOTS}/access-control-admin-nav-phone.png`, scale: 'css' });
});

test('design desktop', async ({ page }) => {
	await page.setViewportSize({ width: 1280, height: 900 });
	await q.signInAs(page, 'admin');
	await q.go(page, '/admin/finances');
	await q.shot(page, 'design-finances-data-desktop');
	await q.shot(page, 'design-finances-gaps-desktop', q.section(page, 'Collected by month'));
	await q.go(page, '/admin');
	await q.shot(page, 'design-admin-home-desktop');
});
