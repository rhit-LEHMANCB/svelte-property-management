import { expect, type Locator, type Page } from '@playwright/test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { signInAs } from '../add-autopay/support';
import { setDark, colors } from '../record-manual-payments/support';
export { signInAs, setDark, colors };

/** Replace every email on screen except the fake @example.com contact ones. Screenshots only:
 *  reload before submitting a form again, because input values are overwritten in the DOM. */
export async function mask(page: Page) {
	await page.evaluate(() => {
		const re = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
		const hide = (m: string) => (m.endsWith('@example.com') ? m : '***@***');
		const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		while (walk.nextNode()) {
			const n = walk.currentNode;
			if (n.textContent?.match(re)) n.textContent = n.textContent.replace(re, hide);
		}
		for (const i of document.querySelectorAll('input'))
			if (i.value.match(re)) i.value = i.value.replace(re, hide);
	});
}

export const SHOTS = 'openspec/changes/add-tenant-emergency-contacts/qa/screenshots/cycle-2';
// Run state (ids of the data this run created); removed by the cleanup spec.
const STATE = 'tests/qa/add-tenant-emergency-contacts/state.json';
type State = {
	ts: number;
	props: Record<string, string>;
	leases: Record<string, { pid: string; lid: string }>;
};
export const state = (): State =>
	existsSync(STATE)
		? JSON.parse(readFileSync(STATE, 'utf8'))
		: { ts: Date.now(), props: {}, leases: {} };
export const save = (s: State) => writeFileSync(STATE, JSON.stringify(s, null, 1));
export const sink = (who: string) => `delivered+qa-emerg-${who}-${state().ts}@resend.dev`;

export async function go(page: Page, url: string) {
	const r = await page.goto(url);
	await page.waitForLoadState('networkidle');
	return r;
}
/** The app scrolls inside its own container, so grow the window to get the whole page. */
export async function shot(page: Page, name: string, fullPage = true) {
	await mask(page);
	const size = page.viewportSize()!;
	const extra = fullPage
		? await page.evaluate(() =>
				Math.max(
					0,
					...[...document.querySelectorAll('*')]
						.filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY))
						.map((e) => e.scrollHeight - e.clientHeight)
				)
			)
		: 0;
	if (extra) await page.setViewportSize({ width: size.width, height: size.height + extra });
	await page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage, scale: 'css' });
	if (extra) await page.setViewportSize(size);
}
export async function shotEl(page: Page, el: Locator, name: string) {
	await mask(page);
	// grow the window so the app's inner scroll container does not clip tall elements
	const size = page.viewportSize()!;
	await page.setViewportSize({ width: size.width, height: Math.max(size.height, 1800) });
	await el.screenshot({ path: `${SHOTS}/${name}.png`, scale: 'css' });
	await page.setViewportSize(size);
}
/** Screenshots at the mockup sizes (desktop 1280, phone 390). Call on a freshly loaded state. */
export async function design(page: Page, screen: string, full = true) {
	for (const [name, width, height] of [
		['desktop', 1280, 800],
		['phone', 390, 844]
	] as const) {
		await page.setViewportSize({ width, height });
		await page.waitForTimeout(500);
		await shot(page, `design-${screen}-${name}`, full);
	}
	await page.setViewportSize({ width: 1280, height: 800 });
}

export const card = (page: Page) => page.locator('#emergency-contacts');
export const f = (page: Page, name: string) => card(page).locator(`input[name="${name}"]`);
export const FIELDS = [
	'name',
	'relationship',
	'phoneNumber',
	'email',
	'secondName',
	'secondRelationship',
	'secondPhoneNumber',
	'secondEmail'
];
export async function values(page: Page) {
	return card(page)
		.locator('input')
		.evaluateAll((a) =>
			Object.fromEntries(
				a.map((i) => [(i as HTMLInputElement).name, (i as HTMLInputElement).value])
			)
		);
}
export async function errors(page: Page) {
	return card(page)
		.locator('input')
		.evaluateAll((a) =>
			Object.fromEntries(
				a
					.filter((i) => i.getAttribute('aria-invalid') === 'true')
					.map((i) => [
						(i as HTMLInputElement).name,
						(i.getAttribute('aria-describedby') ?? '')
							.split(' ')
							.map((id) => document.getElementById(id)?.textContent?.trim())
							.filter(Boolean)
							.join(' / ')
					])
			)
		);
}
export const addSecond = (page: Page) => page.getByRole('button', { name: 'Add a second contact' });
export const removeSecond = (page: Page) =>
	page.getByRole('button', { name: 'Remove second contact' });
export const saveBtn = (page: Page) => page.getByRole('button', { name: 'Save contacts' });
export const toast = (page: Page) => page.getByText('Emergency contacts saved.').first();
export async function fillContacts(page: Page, v: Record<string, string>) {
	if (Object.keys(v).some((k) => k.startsWith('second')) && (await addSecond(page).count()))
		await addSecond(page).click();
	for (const [k, x] of Object.entries(v)) await f(page, k).fill(x);
}
/** Submit and wait for the action response, if the client sends one. */
export async function submit(page: Page) {
	const res = page
		.waitForResponse((r) => r.url().includes('?/emergency') && r.request().method() === 'POST', {
			timeout: 8000
		})
		.catch(() => null);
	await saveBtn(page).click();
	const r = await res;
	await page.waitForTimeout(800);
	return r ? { status: r.status(), body: (await r.text()).slice(0, 600) } : null;
}
export const dash = (page: Page) => page.locator('section[aria-label="Emergency contacts"]');
/** POST straight to the action, bypassing the form. */
export async function post(page: Page, data: Record<string, string>, baseURL: string) {
	const r = await page.request.post('/profile?/emergency', {
		form: data,
		headers: { origin: baseURL, 'x-sveltekit-action': 'true', accept: 'application/json' },
		maxRedirects: 0
	});
	return {
		status: r.status(),
		location: r.headers()['location'],
		body: (await r.text()).slice(0, 700)
	};
}
export async function userRow(page: Page, search: string) {
	await go(page, '/admin/users');
	await page.getByPlaceholder('Search users').fill(search);
	const rows = page.locator('table tbody tr');
	await expect(rows).toHaveCount(1);
	return rows.first();
}
export async function openEmergencyTab(page: Page, search: string) {
	const row = await userRow(page, search);
	await row.locator('button').first().click();
	const d = page.getByRole('dialog');
	await d.getByRole('tab', { name: 'Emergency Info' }).click();
	await page.waitForTimeout(500);
	return d;
}

export const C1 = {
	name: 'qa-contact',
	relationship: 'qa-mother',
	phoneNumber: '(555) 555-0101',
	email: 'qa1@example.com'
};
export const BLANK2 = {
	secondName: '',
	secondRelationship: '',
	secondPhoneNumber: '',
	secondEmail: ''
};
export const SAVE_FAILED =
	/could not be saved|couldn.t save|not saved|try again|something went wrong/i;
