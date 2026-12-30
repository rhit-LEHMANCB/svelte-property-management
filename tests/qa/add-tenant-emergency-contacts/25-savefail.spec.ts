import { expect, test, type Page, type Route } from '@playwright/test';
import { stringify } from 'devalue';
import * as q from './support';

test.describe.configure({ mode: 'default', timeout: 200_000 });
const url = '**/profile?/emergency';
const message = (page: Page) => q.card(page).getByText(q.SAVE_FAILED);

async function restore(page: Page, baseURL: string) {
	await q.post(page, q.C1, baseURL);
}

type Mode = {
	slug: string;
	break: (page: Page) => Promise<unknown>;
	mend: (page: Page) => Promise<unknown>;
};
const route = (slug: string, handler: (r: Route) => unknown): Mode => ({
	slug,
	break: (p) => p.route(url, handler),
	mend: (p) => p.unroute(url)
});
const modes: Mode[] = [
	{
		slug: 'offline',
		break: (p) => p.context().setOffline(true),
		mend: (p) => p.context().setOffline(false)
	},
	route('aborted', (r) => r.abort('connectionreset')),
	route('500-error', (r) =>
		r.fulfill({
			status: 500,
			contentType: 'application/json',
			body: JSON.stringify({ type: 'error', error: { message: 'Internal Error' } })
		})
	),
	route('500-html', (r) =>
		r.fulfill({ status: 500, contentType: 'text/html', body: '<h1>Internal Server Error</h1>' })
	),
	route('502-html', (r) =>
		r.fulfill({ status: 502, contentType: 'text/html', body: '<h1>Bad gateway</h1>' })
	),
	// what the server answers when the data store rejects the write (simulated)
	route('store-rejects', (r) => {
		const form = {
			id: 'emergency',
			valid: true,
			posted: true,
			data: {
				...q.C1,
				relationship: 'qa-edit-store-rejects',
				secondName: 'qa-typed-second',
				secondRelationship: 'qa-friend',
				secondPhoneNumber: '(555) 555-0102',
				secondEmail: ''
			},
			errors: {},
			message: 'Your emergency contacts could not be saved. Please try again.'
		};
		return r.fulfill({
			status: 200,
			contentType: 'application/json',
			body: JSON.stringify({ type: 'failure', status: 500, data: stringify({ form }) })
		});
	})
];

for (const mode of modes) {
	test(`emergency-contacts: Save fails (${mode.slug}, then retry)`, async ({ page, baseURL }) => {
		const errs: string[] = [];
		page.on('pageerror', (e) => errs.push(e.message.slice(0, 120)));
		await q.signInAs(page, 'tenant');
		await q.go(page, '/profile');
		const edit = `qa-edit-${mode.slug}`;
		await q.f(page, 'relationship').fill(edit);
		await q.addSecond(page).click();
		await q.f(page, 'secondName').fill('qa-typed-second');
		await q.f(page, 'secondRelationship').fill('qa-friend');
		await q.f(page, 'secondPhoneNumber').pressSequentially('5555550102');
		const typed = await q.values(page);
		await mode.break(page);
		await q.saveBtn(page).click();
		await page.waitForTimeout(3000);
		const cardText = (await q.card(page).count())
			? (await q.card(page).innerText()).replace(/\n+/g, ' | ')
			: 'CARD GONE';
		console.log(mode.slug, 'url', page.url(), '\ncard:', cardText);
		console.log(mode.slug, 'toast', await q.toast(page).count(), 'errs', JSON.stringify(errs));
		await expect.soft(message(page).first()).toBeVisible();
		if (await q.card(page).count()) expect.soft(await q.values(page)).toEqual(typed);
		if (mode.slug === 'store-rejects')
			await q.shotEl(page, q.card(page), 'emergency-contacts-save-fails');
		else await q.shotEl(page, q.card(page), `emergency-contacts-save-fails-${mode.slug}`);
		await mode.mend(page);
		// a screenshot may mask DOM values; the fake contact emails are exempt, so retry as is
		await q.saveBtn(page).click();
		await expect.soft(q.toast(page)).toBeVisible({ timeout: 15000 });
		await page.waitForTimeout(800);
		console.log(mode.slug, 'after retry: message count', await message(page).count());
		await expect.soft(message(page)).toHaveCount(0);
		await q.go(page, '/profile');
		expect.soft(await q.values(page)).toEqual({
			...q.C1,
			relationship: edit,
			secondName: 'qa-typed-second',
			secondRelationship: 'qa-friend',
			secondPhoneNumber: '(555) 555-0102',
			secondEmail: ''
		});
		await restore(page, baseURL!);
		await q.go(page, '/profile');
		expect(await q.values(page)).toEqual(q.C1);
	});
}

test('probe: restore the QA contact', async ({ page, baseURL }) => {
	await q.signInAs(page, 'tenant');
	await restore(page, baseURL!);
	await q.go(page, '/profile');
	expect(await q.values(page)).toEqual(q.C1);
});

test('emergency-contacts: Save fails (no answer at all: request hangs)', async ({ page }) => {
	await q.signInAs(page, 'tenant');
	await q.go(page, '/profile');
	await q.f(page, 'relationship').fill('qa-edit-hang');
	let hits = 0;
	const pending: Route[] = [];
	await page.route(url, (r) => {
		hits++;
		pending.push(r);
	});
	await q.saveBtn(page).click();
	for (const s of [5, 30, 90]) {
		await page.waitForTimeout((s === 5 ? 5 : s === 30 ? 25 : 60) * 1000);
		console.log(
			`hang ${s}s: message`,
			await message(page).count(),
			'| save button enabled',
			await q.saveBtn(page).isEnabled(),
			'| card',
			(await q.card(page).innerText()).replace(/\n+/g, ' | ').slice(-200),
			'| value',
			await q.f(page, 'relationship').inputValue(),
			'| hits',
			hits
		);
	}
	await q.shotEl(page, q.card(page), 'emergency-contacts-save-fails-hang-90s');
	// abort, so the held request never reaches the server
	for (const r of pending) await r.abort();
	await page.waitForTimeout(3000);
	console.log('after the hung request is dropped: message', await message(page).count());
	await page.unroute(url);
	await q.go(page, '/profile');
	expect(await q.values(page)).toEqual(q.C1);
});

test('probe: save after the session is gone', async ({ page, context }) => {
	await q.signInAs(page, 'tenant');
	await q.go(page, '/profile');
	await q.f(page, 'relationship').fill('qa-edit-nosession');
	await context.clearCookies();
	await q.saveBtn(page).click();
	await page.waitForTimeout(4000);
	console.log('no session: url', page.url(), 'card', await q.card(page).count());
	await page.screenshot({
		path: `${q.SHOTS}/probe-save-without-session.png`,
		mask: [page.locator('input[type="email"], input[type="password"]')]
	});
	await q.signInAs(page, 'tenant');
	await q.go(page, '/profile');
	expect(await q.values(page)).toEqual(q.C1);
});
