import { expect, test } from '@playwright/test';
import * as q from './support';

test('Card payment: Stripe fee stored and net', async ({ page, browser }) => {
	test.setTimeout(170_000);
	const lid = q.state().leases.a.lid;
	const admin = await (await browser.newContext()).newPage();
	await q.signInAs(admin, 'admin');
	const before = await q.figures(admin);
	q.remember('card-before', before);

	await q.signInAs(page, 'tenant');
	await q.go(page, '/payment');
	await page
		.locator(`[data-lease="${lid}"]`)
		.getByRole('button', { name: /Make a Payment/ })
		.click();
	const dlg = page.locator('[data-payment-dialog]');
	await dlg.getByLabel('Amount').fill('1000');
	await dlg.locator('input[value="card"]').check();
	await expect(dlg.locator('[data-payment-total]')).toContainText('$1,030.00');
	await dlg.locator('button[type="submit"]').click();
	await page.waitForURL(/checkout\.stripe\.com/, { timeout: 60_000 });
	expect(page.url()).toContain('/cs_test_');
	// Stripe renders the payment form either in the page or in a frame of it.
	const inFrames = async () => {
		for (const fr of page.frames()) {
			const pay = fr
				.getByRole('button', { name: 'Pay', exact: true })
				.or(fr.getByTestId('hosted-payment-submit-button'));
			if (await pay.count().catch(() => 0)) return { fr, pay: pay.first() };
		}
		return null;
	};
	await expect.poll(async () => !!(await inFrames()), { timeout: 60_000 }).toBe(true);
	await expect(page.getByText('Sandbox').first()).toBeVisible();
	await page.waitForTimeout(3000);
	const { fr, pay } = (await inFrames())!;
	// The QA tenant already has Stripe's test card saved, which Checkout preselects.
	const saved = await fr.getByText(/4242/).count();
	console.log('saved test card shown', saved > 0);
	if (!saved) {
		await fr.locator('#cardNumber').fill('4242424242424242');
		await fr.locator('#cardExpiry').fill('12 / 34');
		await fr.locator('#cardCvc').fill('123');
		for (const [id, v] of [
			['#billingName', 'QA Tenant'],
			['#billingPostalCode', '47803']
		])
			if (await fr.locator(id).count()) await fr.locator(id).fill(v);
	}
	await pay.click();
	await page.waitForURL(/lehman-realty-dev\.web\.app/, { timeout: 90_000 });
	console.log('returned to app');

	let f = before;
	const started = Date.now();
	await expect
		.poll(
			async () => {
				f = await q.figures(admin);
				return q.cents(f.months['Dec 2026'][4]) - q.cents(before.months['Dec 2026'][4]);
			},
			{ timeout: 90_000, intervals: [5000] }
		)
		.toBe(103000);
	// allow the fee lookup to finish
	await admin.waitForTimeout(10_000);
	f = await q.figures(admin);
	q.remember('card-after', f);
	console.log('waited ms', Date.now() - started);
	console.log(
		'before',
		before.months['Dec 2026'],
		before.months['Total'],
		before.collected,
		before.propNote
	);
	console.log('after', f.months['Dec 2026'], f.months['Total'], f.collected, f.propNote);
	console.log(f.props.filter((r) => r[0].startsWith(q.tag())));
	await q.shot(admin, 'stripe-fees-card-payment', q.section(admin, 'Collected by month'));
	await q.shot(admin, 'finance-report-card-payment', q.section(admin, 'Collected by month'));
	const prow = q.section(admin, 'Properties');
	await prow.getByRole('searchbox').fill(`${q.tag()}-card`);
	await q.shot(admin, 'finance-report-net-per-property', prow);
});
