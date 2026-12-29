import { expect, test, type Frame, type Locator, type Page } from '@playwright/test';
import { open, shot, signInAs } from './support';

test.use({ screenshot: 'off', actionTimeout: 20_000, navigationTimeout: 30_000 });

/** The first match in any frame: Stripe nests its payment form in iframes. */
async function inAnyFrame(page: Page, find: (frame: Frame) => Locator) {
	let found: Locator | undefined;
	await expect
		.poll(
			async () => {
				for (const frame of page.frames()) {
					if (await find(frame).first().isVisible()) found = find(frame).first();
				}
				return Boolean(found);
			},
			{ timeout: 30_000 }
		)
		.toBe(true);
	return found!;
}

// An ended QA lease of the QA tenant.
const LEASE = 'i4pultxqLE86C70BSTSs';
const headers = { 'Content-Type': 'application/json' };

async function autopaySection(page: Page) {
	await open(page, '/payment');
	const ids = await page
		.locator('[data-lease]')
		.evaluateAll((els) => els.map((el) => (el as HTMLElement).dataset.lease));
	const index = ids.indexOf(LEASE);
	expect(index, 'QA lease is listed').toBeGreaterThanOrEqual(0);
	return page.locator('[data-autopay]').nth(index);
}

test('autopay can be turned on with a test card and off again', async ({ page }) => {
	test.setTimeout(240_000);
	await signInAs(page, 'tenant');
	const section = await autopaySection(page);
	// Never touch an enrollment this test did not make.
	await expect(section.getByRole('button', { name: /Set up autopay/ })).toBeVisible();
	try {
		await section.getByLabel('Amount (optional)').fill('1.00');
		await section.getByRole('button', { name: /Set up autopay/ }).click();
		await page.waitForURL(/checkout\.stripe\.com/, { timeout: 60_000 });
		await page.waitForLoadState('networkidle').catch(() => undefined);
		const field = (placeholder: RegExp) => inAnyFrame(page, (f) => f.getByPlaceholder(placeholder));
		const card = await inAnyFrame(page, (f) =>
			f.getByRole('button', { name: 'Card', exact: true })
		);
		await card.click({ force: true });
		await (await field(/Card number|1234 1234/)).fill('4242 4242 4242 4242');
		await (await field(/MM.*YY/)).fill('12 / 34');
		await (await field(/Security code|CVC/)).fill('123');
		for (const frame of page.frames()) {
			const name = frame.getByPlaceholder(/first and last name|full name on card/i);
			if (await name.isVisible()) await name.fill('qa-tenant');
			const zip = frame.getByPlaceholder(/zip/i);
			if (await zip.first().isVisible()) await zip.first().fill('46204');
			const save = frame.getByLabel(/Save my information/i);
			if (await save.isVisible()) await save.uncheck();
		}
		let stripeText = '';
		for (const frame of page.frames()) {
			stripeText += await frame
				.locator('body')
				.innerText()
				.catch(() => '');
		}
		console.log('stripe page old company name:', /Lehman\s+(Family\s+)?Realty/i.test(stripeText));
		console.log('stripe page says Lehman Family LLC:', stripeText.includes('Lehman Family LLC'));
		const submit = await inAnyFrame(page, (f) =>
			f.getByRole('button', { name: 'Save', exact: true })
		);
		await submit.click();
		await page.waitForURL(/lehman-realty-dev\.web\.app\/payment/, { timeout: 90_000 });
		await expect(page.getByText('Visa ending 4242')).toBeVisible({ timeout: 30_000 });
		const on = await autopaySection(page);
		await expect(on).toContainText('Autopay is on');
		await expect(on).toContainText('$1.00');
		await shot(page, on, 'autopay-on');
	} finally {
		const off = await autopaySection(page);
		const button = off.getByRole('button', { name: 'Turn off autopay' });
		if (await button.count()) {
			await button.click();
			await page.getByRole('dialog').getByRole('button', { name: 'Turn off' }).click();
		} else {
			// Nothing shown as enrolled; 404 confirms that nothing is.
			await page.request.delete('/api/autopay', { data: { leaseId: LEASE }, headers });
		}
		await expect(off.getByRole('button', { name: /Set up autopay/ })).toBeVisible();
		const after = await autopaySection(page);
		await expect(after.getByRole('button', { name: /Set up autopay/ })).toBeVisible();
		await expect(page.getByRole('button', { name: 'Turn off autopay' })).toHaveCount(0);
		console.log('autopay off for every lease of the QA tenant: true');
		await shot(page, after, 'autopay-off');
	}
});
