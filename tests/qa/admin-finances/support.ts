import { type Locator, type Page } from '@playwright/test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
export { signInAs } from '../add-autopay/support';

export const OUT = 'openspec/changes/admin-finances/qa';
export const SHOTS = `${OUT}/screenshots`;
const STATE = 'tests/qa/admin-finances/state.json';

export type Lease = { pid: string; lid: string };
export type Figures = Awaited<ReturnType<typeof figures>>;
export type State = {
	ts: number;
	props: Record<string, string>;
	leases: Record<string, Lease>;
	figs: Record<string, Figures>;
};
export const state = (): State =>
	existsSync(STATE)
		? JSON.parse(readFileSync(STATE, 'utf8'))
		: { ts: Date.now(), props: {}, leases: {}, figs: {} };
/** The ids of the payments this run recorded, kept next to the figures. */
export const payments = () => state().figs.pay as unknown as Record<string, string>;
export const save = (s: State) => writeFileSync(STATE, JSON.stringify(s, null, 1));
export const remember = (k: string, v: Figures | Record<string, string>) => {
	const s = state();
	s.figs[k] = v as Figures;
	save(s);
};
export const sink = (n: string) => `delivered+qa-fin-${state().ts}-${n}@resend.dev`;
export const tag = () => `qa-fin-${state().ts}`;

export async function go(page: Page, url: string) {
	const r = await page.goto(url);
	await page.waitForLoadState('networkidle');
	return r;
}

/** Hide real people and properties: every non-qa list row and any email address. */
export async function mask(page: Page) {
	await page.evaluate(() => {
		for (const tr of document.querySelectorAll(
			'section[aria-label="Outstanding"] tbody tr, section[aria-label="Properties"] tbody tr'
		)) {
			if (tr.textContent!.includes('qa-')) continue;
			const first = tr.querySelector('td');
			first?.querySelectorAll('strong').forEach((e) => {
				if (e.textContent?.trim() !== 'Deleted property') e.textContent = '[property]';
			});
			first?.querySelectorAll('span').forEach((e) => (e.textContent = '[tenant]'));
			tr.querySelectorAll('a .sr-only').forEach((e) => (e.textContent = ''));
		}
		const re = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
		const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		while (walk.nextNode()) {
			const n = walk.currentNode;
			if (n.textContent?.match(re)) n.textContent = n.textContent.replace(re, '***@***');
		}
		// Admin home lists other people's records under "Needs attention".
		for (const h of document.querySelectorAll('h2, h3')) {
			if (h.textContent?.trim() !== 'Needs attention') continue;
			const card = h.closest('section, .card');
			card?.querySelectorAll('li').forEach((li) => {
				if (!li.textContent!.includes('qa-')) li.textContent = '[other item]';
			});
		}
		for (const i of document.querySelectorAll('input'))
			if (i.value.includes('@')) i.value = '***@***';
	});
}
/** Screenshot the page (growing the window, as the app scrolls inside a container) or one element. */
export async function shot(page: Page, name: string, el?: Locator) {
	await mask(page);
	const size = page.viewportSize()!;
	const extra = await page.evaluate(() =>
		Math.max(
			0,
			...[...document.querySelectorAll('*')]
				.filter((e) => /auto|scroll/.test(getComputedStyle(e).overflowY))
				.map((e) => e.scrollHeight - e.clientHeight)
		)
	);
	if (extra) await page.setViewportSize({ width: size.width, height: size.height + extra });
	await page.waitForTimeout(300);
	await mask(page);
	const path = `${SHOTS}/${name}.png`;
	if (el) await el.screenshot({ path, scale: 'css' });
	else await page.screenshot({ path, scale: 'css', fullPage: true });
	if (extra) await page.setViewportSize(size);
}
export const section = (page: Page, name: string) => page.locator(`section[aria-label="${name}"]`);

/** Every row of one of the paginated lists, as arrays of cell texts. */
async function listRows(page: Page, name: 'Outstanding' | 'Properties') {
	const s = section(page, name);
	const rows: string[][] = [];
	if (!(await s.locator('tbody tr').count())) return rows;
	await s.getByLabel('Items per page').selectOption('10');
	for (;;) {
		rows.push(
			...(await s
				.locator('tbody tr')
				.evaluateAll((trs) =>
					trs.map((tr) => [
						...[...tr.querySelectorAll('td')].map((td) =>
							td.textContent!.replace(/\s+/g, ' ').trim()
						),
						tr.querySelector('a')?.getAttribute('href') ?? ''
					])
				))
		);
		const next = s.getByRole('button', { name: 'Next page' });
		if (await next.isDisabled()) break;
		await next.click();
		await page.waitForTimeout(200);
	}
	return rows;
}

/** All figures on the finances page. Non-qa names are dropped. */
export async function figures(page: Page, range = '') {
	await go(page, `/admin/finances${range ? `?range=${range}` : ''}`);
	const tiles: Record<string, string> = {};
	for (const t of ['MRR', 'Owed now', 'Occupied', 'Deposits held'])
		tiles[t] = (await section(page, t).innerText()).replace(/\s+/g, ' ');
	const months: Record<string, string[]> = {};
	const table = section(page, 'Collected by month').locator('table');
	if (await table.count())
		for (const r of await table
			.locator('tbody tr, tfoot tr')
			.evaluateAll((trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent!.trim()))))
			months[r[0]] = r.slice(1);
	const collected = (await section(page, 'Collected by month').innerText())
		.split('\n')
		.filter((l) => /payment|recorded date|Counted|No money|Stripe's/.test(l));
	const mrrRows: Record<string, string> = {};
	for (const r of await section(page, 'MRR by month')
		.locator('tbody tr')
		.evaluateAll((trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent!.trim()))))
		mrrRows[r[0]] = r[1];
	const mrrNote = (await section(page, 'MRR by month').innerText())
		.split('\n')
		.filter((l) => /History|No MRR/.test(l));
	const ranges = await page
		.getByRole('navigation', { name: 'Range' })
		.getByRole('link')
		.allInnerTexts();
	const current = await page.locator('nav[aria-label="Range"] [aria-current="page"]').innerText();
	const subtitle = (await page.getByText(/are as of today/).innerText()).trim();
	const owing = (await listRows(page, 'Outstanding')).map((r) => {
		if (!r[0].includes('qa-')) r[0] = 'other';
		return r;
	});
	const props = (await listRows(page, 'Properties')).map((r) => {
		if (!r[0].includes('qa-') && !r[0].includes('Deleted')) r[0] = 'other';
		return r.slice(0, 6);
	});
	const propNote = (await section(page, 'Properties').locator('p').last().innerText()).trim();
	return {
		tiles,
		months,
		collected,
		mrrRows,
		mrrNote,
		ranges,
		current,
		subtitle,
		owing,
		props,
		propNote
	};
}
export const cents = (s: string) => {
	const m = s.match(/-?\$[\d,]+\.\d\d/);
	return m ? Math.round(Number(m[0].replace(/[$,]/g, '')) * 100) : 0;
};
export async function csv(page: Page, range: string) {
	const r = await page.request.get(`/admin/finances/export?range=${range}`);
	return { status: r.status(), headers: r.headers(), text: await r.text() };
}

export async function property(page: Page, key: string, rent: number) {
	const s = state();
	if (s.props[key]) return s.props[key];
	save(s);
	await go(page, '/admin/properties/add');
	await page.getByLabel('Title').fill(`${tag()}-${key}`);
	await page.getByLabel('Rent', { exact: true }).fill(String(rent));
	await page.getByLabel('Description').fill('qa test property for admin-finances');
	await page.getByLabel('Bedrooms').fill('1');
	await page.getByLabel('Bathrooms').fill('1');
	await page.getByLabel('Square Feet').fill('500');
	await page.getByLabel('Street Address').fill(`qa ${key} 1 Test Way`);
	await page.getByLabel('Apartment Info').fill('1');
	await page.getByLabel('City').fill('Terre Haute');
	await page.getByLabel('State').fill('IN');
	await page.getByLabel('Zip Code').fill('47803');
	await page.getByRole('button', { name: 'Save' }).click();
	await page.waitForURL(/\/admin\/properties\/(?!add)[^/]+\/edit/);
	const n = state();
	n.props[key] = page.url().match(/properties\/([^/]+)\/edit/)![1];
	save(n);
	return n.props[key];
}

export type LeaseSpec = {
	prop: string;
	rent: number;
	start: string;
	end?: string;
	deposit?: number;
	depositDue?: string;
	lateFee?: number;
	tenant: string;
};
export async function lease(page: Page, key: string, spec: LeaseSpec) {
	const s = state();
	if (s.leases[key]) return s.leases[key];
	save(s);
	const pid = s.props[spec.prop];
	const hrefs = async () => {
		await go(page, `/admin/properties/${pid}/edit?tab=leases`);
		return page
			.locator('a[href$="/payments"]')
			.evaluateAll((a) => a.map((x) => x.getAttribute('href')!));
	};
	const before = await hrefs();
	await go(page, `/admin/properties/${pid}/leases/new`);
	await page.getByLabel('Monthly rent').fill(String(spec.rent));
	await page.getByLabel('Start date').fill(spec.start);
	if (spec.end) await page.getByLabel(/^End date/).fill(spec.end);
	if (spec.deposit) {
		await page.getByLabel(/^Security deposit/).fill(String(spec.deposit));
		await page.getByLabel(/^Deposit due/).fill(spec.depositDue ?? spec.start);
	}
	if (spec.lateFee !== undefined) await page.getByLabel(/^Late fee/).fill(String(spec.lateFee));
	await page
		.locator('input[name="emails"]')
		.first()
		.fill(spec.tenant === 'qa' ? process.env.QA_TENANT_EMAIL! : sink(spec.tenant));
	await page.getByRole('button', { name: 'Save lease' }).click();
	const anyway = page.getByRole('button', { name: 'Save anyway' });
	const refused = page.getByText('This lease cannot be saved');
	const saved = page.waitForURL(/tab=leases/);
	await Promise.race([
		saved,
		anyway.waitFor().then(() => anyway.click()),
		refused.waitFor().then(() => {
			throw new Error(`lease ${key} was refused`);
		})
	]);
	await saved;
	const href = (await hrefs()).find((h) => !before.includes(h))!;
	const n = state();
	n.leases[key] = { pid, lid: href.match(/leases\/([^/]+)\/payments/)![1] };
	save(n);
	return n.leases[key];
}

export const json = { 'Content-Type': 'application/json' };
/** Record a manual payment through the app's endpoints with the admin's session, no email. */
export async function record(page: Page, l: Lease, over: Record<string, unknown>) {
	const body = {
		amount: 100,
		receivedDate: '2026-12-01',
		method: 'cash',
		checkNumber: '',
		methodDescription: '',
		applyTo: 'auto',
		payerUid: null,
		note: '',
		waiveFees: false,
		...over
	};
	const p = await page.request.post(`/api/lease/${l.lid}/payments/preview`, {
		data: body,
		headers: json
	});
	const preview = await p.json();
	if (!preview.split) throw new Error('preview ' + p.status() + JSON.stringify(preview));
	const paymentId = crypto.randomUUID().replaceAll('-', '');
	const r = await page.request.post(`/api/lease/${l.lid}/payments`, {
		data: { ...body, paymentId, sendEmail: false, expected: preview.split.token },
		headers: json
	});
	if (r.status() !== 200) throw new Error('record ' + r.status() + (await r.text()));
	console.log('recorded', over.amount, over.receivedDate);
	return paymentId;
}
export const voidPayment = (page: Page, l: Lease, id: string) =>
	page.request.post(`/api/lease/${l.lid}/payments/${id}/void`, {
		data: { reason: 'qa void', sendEmail: false },
		headers: json
	});
export const settle = (page: Page, l: Lease, returned: number, deductions: unknown[]) =>
	page.request.put(`/api/lease/${l.lid}/deposit/settlement`, {
		data: { returned, deductions },
		headers: json
	});
