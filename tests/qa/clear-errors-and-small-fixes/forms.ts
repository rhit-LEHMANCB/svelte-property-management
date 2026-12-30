import { type Locator, type Page } from '@playwright/test';
import { stringify } from 'devalue';
import { expect, shot } from './support';

type Success = 'real' | { data: Record<string, unknown> };

/**
 * Fails a save three ways, then lets one succeed. Only POSTs to `path` are intercepted; with a
 * simulated success nothing ever reaches the server.
 */
export async function failThenSave(
	page: Page,
	o: {
		slug: string;
		path: string;
		button: Locator;
		message: RegExp;
		values: () => Promise<string[]>;
		success: Success;
	}
) {
	let mode: 'drop' | '500-html' | '500-kit' | 'ok' = 'drop';
	let posts = 0;
	const matcher = (u: URL) => u.pathname === o.path;
	await page.route(matcher, async (route) => {
		const req = route.request();
		if (req.method() !== 'POST') return route.fallback();
		posts++;
		if (mode === 'drop') return route.abort('internetdisconnected');
		if (mode === '500-html')
			return route.fulfill({
				status: 500,
				contentType: 'text/html',
				body: '<h1>Server Error</h1>'
			});
		if (mode === '500-kit')
			return route.fulfill({
				status: 500,
				contentType: 'application/json',
				body: JSON.stringify({ type: 'error', error: { message: 'Internal Error' } })
			});
		if (o.success === 'real') return route.continue();
		const id = req.postData()?.match(/__superform_id(?:"\r\n\r\n|=)([^\r\n&]+)/)?.[1] ?? '';
		const form = {
			id: decodeURIComponent(id),
			valid: true,
			posted: true,
			errors: {},
			data: o.success.data,
			message: 'Form submitted'
		};
		return route.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ type: 'success', status: 200, data: stringify({ form }) })
		});
	});
	const before = await o.values();
	const note = page.getByText(o.message);
	for (const m of ['drop', '500-html', '500-kit'] as const) {
		mode = m;
		const n = posts;
		await o.button.click();
		await expect.poll(() => posts, { message: `${o.slug} ${m}: request sent` }).toBe(n + 1);
		await expect(note, `${o.slug} ${m}: message`).toBeVisible();
		await expect(note).toContainText(/try again/i);
		await page.waitForTimeout(400);
		await expect.soft(note, `${o.slug} ${m}: in viewport`).toBeInViewport();
		const a = (await note.boundingBox())!;
		const b = (await o.button.boundingBox())!;
		const gap = Math.round(Math.max(b.y - a.y - a.height, a.y - b.y - b.height));
		expect.soft(gap, `${o.slug} ${m}: near the button`).toBeLessThan(150);
		expect.soft(await o.values(), `${o.slug} ${m}: kept`).toEqual(before);
		expect.soft(new URL(page.url()).pathname).toBe(o.path);
		if (m !== '500-html')
			await shot(page, `save-${o.slug}-${m}`, false, ['header', 'aside', 'nav']);
		await expect(o.button).toBeEnabled();
	}
	mode = 'ok';
	await o.button.click();
	await expect(note, `${o.slug}: cleared after success`).toHaveCount(0);
	await page.waitForTimeout(600);
	await shot(page, `save-${o.slug}-success`, false, ['header', 'aside', 'nav']);
	await page.unroute(matcher);
}

export const valuesOf = (scope: Locator) => () =>
	scope
		.locator('input:not([type=hidden]):not([type=file]), textarea')
		.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
