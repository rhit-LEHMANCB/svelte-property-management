import { test, type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { expect, goto, shot, SHOTS, signInAs } from './support';

const HOLD = 6000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Follow `leave` while /payment is slow, and record what stays on screen. */
async function returnSlowly(page: Page, slug: string, leave: () => Promise<void>) {
	await page.addInitScript(() => {
		if (!location.pathname.startsWith('/back-to-payment')) return;
		const t0 = Date.now();
		addEventListener('DOMContentLoaded', () => {
			sessionStorage.setItem('qa-loading-text', document.body.innerText);
			sessionStorage.setItem('qa-loading-theme', getComputedStyle(document.body).backgroundColor);
		});
		addEventListener('pagehide', () =>
			sessionStorage.setItem('qa-loading-ms', String(Date.now() - t0))
		);
	});
	let heldAt = 0;
	let releasedAt = 0;
	await page.route(
		(u) => u.pathname === '/payment',
		async (route) => {
			heldAt = Date.now();
			await sleep(HOLD);
			releasedAt = Date.now();
			await route.continue();
		}
	);
	const cdp = await page.context().newCDPSession(page);
	const frames: { at: number; data: string }[] = [];
	cdp.on('Page.screencastFrame', (f) => {
		frames.push({ at: Date.now(), data: f.data });
		void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
	});
	await cdp.send('Page.startScreencast', { format: 'png' });
	await leave();
	await expect.poll(() => releasedAt, { timeout: 40000 }).toBeGreaterThan(0);
	await cdp.send('Page.stopScreencast').catch(() => {});
	const during = frames.filter((f) => f.at > heldAt + 500 && f.at < releasedAt - 200);
	if (during.length)
		writeFileSync(`${SHOTS}/${slug}-loading.png`, Buffer.from(during.at(-1)!.data, 'base64'));
	await page.waitForURL((u) => u.pathname === '/payment', { timeout: 30000 });
	await page.waitForLoadState('networkidle');
	const seen = await page.evaluate(() => ({
		text: sessionStorage.getItem('qa-loading-text'),
		bg: sessionStorage.getItem('qa-loading-theme'),
		ms: sessionStorage.getItem('qa-loading-ms')
	}));
	expect(seen.text).toContain('Loading your payments');
	expect(seen.text).toContain('Continue to Payment');
	expect(Number(seen.ms)).toBeGreaterThan(HOLD - 1500);
	await expect(
		page.getByText(/You have a balance of|You have nothing to pay/).first()
	).toBeVisible();
	await shot(page, `${slug}-payment`, false);
	await page.unrouteAll();
}

test.beforeEach(async ({ page }) => {
	test.setTimeout(120000);
	await signInAs(page, 'tenant');
});

test('AC7 Checkout Back link returns through the loading page', async ({ page }) => {
	await goto(page, '/payment');
	await page
		.getByRole('button', { name: /Make a Payment/ })
		.and(page.locator(':enabled'))
		.first()
		.click();
	const dialog = page.locator('[data-payment-dialog]');
	await dialog.getByLabel('Amount').fill('1');
	await dialog.locator('input[value=card]').check();
	await dialog.getByRole('button', { name: 'Continue to payment' }).click();
	await page.waitForURL(/checkout\.stripe\.com/, { timeout: 40000 });
	const back = page
		.locator('a[data-testid="business-link"], a[aria-label^="Back"], a[title^="Back"]')
		.first();
	await expect(back).toBeVisible({ timeout: 40000 });
	await returnSlowly(page, 'stripe-checkout-back', () => back.click({ noWaitAfter: true }));
});

test('AC7 customer portal return link', async ({ page }) => {
	await goto(page, '/payment');
	await page.getByRole('button', { name: 'Open the Stripe portal' }).click();
	await page.waitForURL(/billing\.stripe\.com/, { timeout: 40000 });
	const back = page.getByRole('link', { name: /Return to/ }).first();
	await expect(back).toBeVisible({ timeout: 40000 });
	await returnSlowly(page, 'stripe-portal-return', () => back.click({ noWaitAfter: true }));
});

for (const mode of ['light', 'dark'] as const) {
	test(`AC7 loading page at phone width ${mode}`, async ({ page }) => {
		await page.setViewportSize({ width: 375, height: 700 });
		await page.evaluate((m) => localStorage.setItem('theme', m), mode);
		await returnSlowly(page, `loading-375-${mode}`, async () => {
			await page.goto('/back-to-payment.html', { waitUntil: 'commit' });
		});
		await page.evaluate(() => localStorage.removeItem('theme'));
	});
}
