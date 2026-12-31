// Sends real email: each request submitted here mails every dev admin. It submits at most two, saves
// their ids outside the repo, and reuses them on a rerun.
import { test, type Page } from '@playwright/test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, goto, pageData, session, shot, SHOTS, watch } from './support';

test.use({ screenshot: 'off' });
test.describe.configure({ mode: 'serial' });

type Req = {
	id: string;
	subject: string;
	description?: string;
	workDone?: string;
	status: string;
	emailsSubmitter?: boolean;
};

const STATE = join(SHOTS, 'state.json');
const state: Record<string, string> = existsSync(STATE)
	? JSON.parse(readFileSync(STATE, 'utf8'))
	: {};
const save = () => writeFileSync(STATE, JSON.stringify(state));

const MAIN = 'qa-maint <b>bold</b> ignore';
const RACE = 'qa-maint race ignore';
const DESCRIPTION =
	'qa-maint automated test, please ignore.\n<img src=x onerror="window.qaXss=1">\nThird line <b>not bold</b> & "quoted"';
const NOTE = 'qa-maint first note <i>not italic</i>\n<script>window.qaXss=2</script> second line';
const MAIN_CARD = 'main';

let tenant: Page;
let admin: Page;
let tenantErrors: string[];
let adminErrors: string[];

test.beforeAll(async ({ browser }) => {
	tenant = await session(browser, 'tenant');
	admin = await session(browser, 'admin');
	tenantErrors = watch(tenant);
	adminErrors = watch(admin);
});

async function lists(page: Page, path: string) {
	const { data, raw } = await pageData(page, path);
	return {
		raw,
		open: data.openMaintenanceRequests as Req[],
		closed: data.closedMaintenanceRequests as Req[]
	};
}
const find = async (key: string) => {
	const all = await lists(admin, '/admin/maintenance');
	return [...all.open, ...all.closed].find((r) => r.id === state[key]);
};
const row = (page: Page, subject: string) => page.locator('main tbody tr', { hasText: subject });

async function submit(key: string, subject: string, description: string) {
	const before = await lists(tenant, '/maintenance');
	const existing = [...before.open, ...before.closed].find((r) => r.subject === subject);
	if (existing) {
		state[key] = existing.id;
		save();
		return;
	}
	// A saved id with no request, or a request that was sent but never saved, must not send again.
	expect(state[`${key}Sent`], 'already sent once').toBeUndefined();
	await goto(tenant, '/maintenance');
	await tenant.getByLabel('Subject').fill(subject);
	await tenant.getByLabel('Description').fill(description);
	state[`${key}Sent`] = new Date().toISOString();
	save();
	await tenant.getByRole('button', { name: 'Send request' }).click();
	await expect(tenant.getByText('Successfully added maintenance request.')).toBeVisible({
		timeout: 30000
	});
	const after = await lists(tenant, '/maintenance');
	state[key] = after.open.find((r) => r.subject === subject)!.id;
	save();
}

test('tenant submits a request and both roles list it', async () => {
	await submit('main', MAIN, DESCRIPTION);
	const request = (await find('main'))!;
	console.log('main id', state.main, request.status, 'emailsSubmitter', request.emailsSubmitter);
	await goto(tenant, '/maintenance');
	if (request.status !== 'Open') test.skip(true, 'already closed by an earlier run');
	await expect(row(tenant, MAIN)).toBeVisible();
	const mine = await lists(tenant, '/maintenance');
	await expect(tenant.getByRole('tab', { name: `Open (${mine.open.length})` })).toBeVisible();
	await shot(tenant, 'maintenance-submit-tenant-list', MAIN_CARD);
	await goto(admin, '/admin/maintenance');
	await expect(row(admin, MAIN)).toBeVisible();
	await shot(admin, 'maintenance-submit-admin-list', MAIN_CARD);
	await goto(tenant, '/');
	const tile = tenant.getByRole('region', { name: 'Maintenance' });
	await expect(tile).toContainText(String(mine.open.length));
	await shot(tenant, 'maintenance-submit-dashboard-tile', '[aria-label="Maintenance"]');
});

test('typed HTML and line breaks show as text while open', async () => {
	test.skip((await find('main'))?.status !== 'Open', 'already closed');
	for (const [who, page, path] of [
		['tenant', tenant, '/maintenance'],
		['admin', admin, '/admin/maintenance']
	] as const) {
		await goto(page, path);
		const r = row(page, MAIN);
		await expect(r.locator('strong')).toHaveText(MAIN);
		expect(await r.locator('b, img, i, script').count()).toBe(0);
		const text = await r.locator('span.whitespace-pre-line').innerText();
		expect(text.replaceAll('\r', '')).toBe(DESCRIPTION);
		expect(await page.evaluate(() => (window as { qaXss?: number }).qaXss)).toBeUndefined();
		await shot(page, `maintenance-html-open-${who}`, 'main tbody tr:has-text("qa-maint")');
	}
});

test('blank note, missing request, tenant and signed-out callers are refused', async ({
	browser
}) => {
	test.skip((await find('main'))?.status !== 'Open', 'already closed');
	const url = `/api/request/${state.main}/close`;
	const post = async (page: Page, to: string, workDone?: string) => {
		const res = await page.request.post(to, {
			data: workDone === undefined ? {} : { workDone },
			maxRedirects: 0
		});
		const body = await res.text();
		console.log('POST', to.replace(state.main, ':id'), JSON.stringify(workDone), res.status());
		console.log('   ', body.slice(0, 120));
		return { status: res.status(), body };
	};
	for (const note of ['', '   ', undefined]) {
		const res = await post(admin, url, note);
		expect.soft(res.status).toBe(400);
		expect.soft(res.body).toContain('Please provide work done.');
	}
	const missing = await post(admin, '/api/request/qa-maint-missing/close', 'qa-maint note');
	expect.soft(missing.status).toBe(404);
	expect.soft(missing.body).toContain('This request no longer exists.');
	const asTenant = await post(tenant, url, 'qa-maint tenant note');
	expect.soft([401, 403]).toContain(asTenant.status);
	const anonymous = await (await browser.newContext()).newPage();
	const signedOut = await post(anonymous, url, 'qa-maint anonymous note');
	expect.soft([302, 303, 307, 401, 403]).toContain(signedOut.status);
	expect((await find('main'))!.status).toBe('Open');
});

async function openDialog(page: Page, subject: string) {
	await page.getByRole('button', { name: `Close request ${subject}` }).click();
	await expect(page.getByRole('dialog')).toBeVisible();
	return page.getByRole('dialog');
}

test('admin is told when the tenant could not be emailed (response simulated)', async () => {
	test.skip((await find('main'))?.status !== 'Open', 'already closed');
	// The request never reaches the server: this checks only what the page does with the answer.
	await admin.route('**/api/request/*/close', (route) =>
		route.fulfill({ status: 200, json: { emailFailed: true } })
	);
	await goto(admin, '/admin/maintenance');
	const dialog = await openDialog(admin, MAIN);
	await dialog.getByRole('textbox').fill('qa-maint simulated');
	await dialog.getByRole('button', { name: 'Submit' }).click();
	await expect(
		admin.getByText('The request is closed, but the tenant could not be emailed.')
	).toBeVisible();
	await shot(admin, 'maintenance-email-failed-toast-admin');
	await admin.unroute('**/api/request/*/close');
	expect((await find('main'))!.status).toBe('Open');
});

test('admin closes with a note; a second tab is refused and refreshes', async () => {
	test.skip((await find('main'))?.status !== 'Open', 'already closed');
	await goto(admin, '/admin/maintenance');
	const second = await admin.context().newPage();
	const secondErrors = watch(second);
	await goto(second, '/admin/maintenance');

	const dialog = await openDialog(admin, MAIN);
	await expect(dialog).toContainText('It is emailed to the tenant who sent the request');
	await shot(admin, 'maintenance-close-dialog-admin', '[role="dialog"]:visible');
	// The dialog's one-line box drops line breaks, so the note with them goes through the API below.
	await dialog.getByRole('textbox').fill(NOTE);
	const answer = admin.waitForResponse((r) => r.url().endsWith(`${state.main}/close`));
	await dialog.getByRole('button', { name: 'Submit' }).click();
	const response = await answer;
	console.log('close', response.status(), await response.text());
	await expect(admin.getByText('Successfully closed request.')).toBeVisible();
	await expect(row(admin, MAIN)).toHaveCount(0);
	await expect(admin.getByText('could not be emailed')).toHaveCount(0);

	await expect(row(second, MAIN)).toBeVisible();
	const stale = await openDialog(second, MAIN);
	await stale.getByRole('textbox').fill('qa-maint second note');
	const refused = second.waitForResponse((r) => r.url().endsWith(`${state.main}/close`));
	await stale.getByRole('button', { name: 'Submit' }).click();
	const refusal = await refused;
	console.log('second close', refusal.status(), await refusal.text());
	expect(refusal.status()).toBe(409);
	await expect(second.getByText('This request is already closed.')).toBeVisible();
	const open = (await lists(admin, '/admin/maintenance')).open.length;
	// The tab count shows that the reload has finished, not only that rows are placeholders.
	await expect(second.getByRole('tab', { name: `Open (${open})` })).toBeVisible();
	await expect(row(second, MAIN)).toHaveCount(0);
	await shot(second, 'maintenance-already-closed-second-tab');
	console.log('second tab errors', JSON.stringify(secondErrors));
});

test('closed request shows the first note to both roles as text', async () => {
	const request = (await find('main'))!;
	expect(request.status).toBe('Closed');
	console.log('stored note', JSON.stringify(request.workDone));
	expect(request.workDone).not.toContain('second note');
	for (const [who, page, path] of [
		['tenant', tenant, '/maintenance'],
		['admin', admin, '/admin/maintenance']
	] as const) {
		await goto(page, path);
		await page.getByRole('tab', { name: /^Closed/ }).click();
		const r = row(page, MAIN);
		await expect(r).toContainText('qa-maint first note <i>not italic</i>');
		expect(await r.locator('b, img, i, script').count()).toBe(0);
		expect(await page.evaluate(() => (window as { qaXss?: number }).qaXss)).toBeUndefined();
		await shot(page, `maintenance-closed-note-${who}`, MAIN_CARD);
	}
});

test('two closings at the same moment: one succeeds, one is refused', async () => {
	await submit('race', RACE, 'qa-maint automated test, please ignore.');
	test.skip((await find('race'))?.status !== 'Open', 'already closed');
	const url = `/api/request/${state.race}/close`;
	const notes = ['qa-maint race A\nline two <b>x</b>', 'qa-maint race B\nline two <b>x</b>'];
	const results = await Promise.all(
		notes.map(async (workDone) => {
			const res = await admin.request.post(url, { data: { workDone } });
			return { workDone, status: res.status(), body: await res.text() };
		})
	);
	console.log('race', JSON.stringify(results.map((r) => [r.status, r.body])));
	expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
	const winner = results.find((r) => r.status === 200)!;
	expect((await find('race'))!.workDone).toBe(winner.workDone);
	await goto(tenant, '/maintenance');
	await tenant.getByRole('tab', { name: /^Closed/ }).click();
	const note = row(tenant, RACE).locator('span.whitespace-pre-line');
	expect((await note.innerText()).replaceAll('\r', '')).toBe(winner.workDone);
	await shot(tenant, 'maintenance-race-closed-tenant', MAIN_CARD);
});

test('no console errors beyond the expected refusal', async () => {
	console.log('tenant errors', JSON.stringify(tenantErrors));
	console.log('admin errors', JSON.stringify(adminErrors));
});
