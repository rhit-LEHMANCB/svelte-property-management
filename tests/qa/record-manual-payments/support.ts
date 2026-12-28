import { expect, type Locator, type Page } from '@playwright/test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { signInAs } from '../add-autopay/support';
export { signInAs };

export const SHOTS = 'openspec/changes/record-manual-payments/qa/screenshots/cycle-2';
const STATE = 'tests/qa/record-manual-payments/state.json';

export type Lease = { pid: string; lid: string };
type State = {
	ts: number;
	props: Record<string, string>;
	leases: Record<string, Lease>;
	payments: Record<string, string>;
};
export const state = (): State =>
	existsSync(STATE)
		? JSON.parse(readFileSync(STATE, 'utf8'))
		: { ts: Date.now(), props: {}, leases: {}, payments: {} };
export const save = (s: State) => writeFileSync(STATE, JSON.stringify(s, null, 1));
export const sinkEmail = () => `delivered+qa-manual-${state().ts}@resend.dev`;
export const tenantEmail = () => process.env.QA_TENANT_EMAIL!;

/** Replace email addresses on screen. */
export async function mask(page: Page) {
	await page.evaluate(() => {
		const re = /[\w.+-]+@[\w-]+(\.[\w-]+)+/g;
		const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		while (walk.nextNode()) {
			const n = walk.currentNode;
			if (n.textContent?.match(re)) n.textContent = n.textContent.replace(re, '***@***');
		}
		for (const i of document.querySelectorAll('input'))
			if (i.value.includes('@')) i.value = '***@***';
	});
}
export async function shot(page: Page, name: string, fullPage = true) {
	await mask(page);
	// The app scrolls inside its own container, so grow the window to get the whole page.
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
	await el.screenshot({ path: `${SHOTS}/${name}.png`, scale: 'css' });
}

/** Switch mode with the header button (falls back to the system preference where there is none). */
export async function setDark(page: Page, dark: boolean) {
	await page.emulateMedia({ colorScheme: dark ? 'dark' : 'light' });
	const b = page.getByRole('button', { name: 'Dark mode', exact: true });
	if ((await b.count()) && (await b.first().isVisible())) {
		if ((await b.first().getAttribute('aria-pressed')) !== String(dark)) await b.first().click();
		await expect(b.first()).toHaveAttribute('aria-pressed', String(dark));
	}
	await page.waitForTimeout(400);
}
/** Rendered colours of an element and the WCAG contrast of its text on its background. */
export async function colors(el: Locator) {
	return el.evaluate((node) => {
		const cv = document.createElement('canvas');
		cv.width = cv.height = 1;
		const x = cv.getContext('2d', { willReadFrequently: true })!;
		const paint = (list: string[]) => {
			x.clearRect(0, 0, 1, 1);
			for (const c of list) {
				x.fillStyle = c;
				x.fillRect(0, 0, 1, 1);
			}
			return Array.from(x.getImageData(0, 0, 1, 1).data).slice(0, 3);
		};
		const bgs: string[] = [];
		for (let n: Element | null = node; n; n = n.parentElement) {
			const c = getComputedStyle(n).backgroundColor;
			if (c !== 'rgba(0, 0, 0, 0)') bgs.unshift(c);
		}
		bgs.unshift('#fff');
		const textEl = node.querySelector('p, strong') ?? node;
		const bg = paint(bgs);
		const fg = paint([...bgs, getComputedStyle(textEl).color]);
		const lum = (c: number[]) => {
			const [r, g, b] = c.map((v) => {
				const s = v / 255;
				return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
			});
			return 0.2126 * r + 0.7152 * g + 0.0722 * b;
		};
		const [hi, lo] = [lum(bg), lum(fg)].sort((a, b) => b - a);
		const hex = (c: number[]) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
		return { bg: hex(bg), fg: hex(fg), contrast: +((hi + 0.05) / (lo + 0.05)).toFixed(2) };
	});
}

export async function go(page: Page, url: string) {
	const r = await page.goto(url);
	await page.waitForLoadState('networkidle');
	return r;
}
export const leasesTab = (page: Page, pid: string) =>
	go(page, `/admin/properties/${pid}/edit?tab=leases`);
export const paymentsPage = (page: Page, l: Lease) =>
	go(page, `/admin/properties/${l.pid}/leases/${l.lid}/payments`);
export const editLease = (page: Page, l: Lease) =>
	go(page, `/admin/properties/${l.pid}/leases/${l.lid}`);

export async function property(page: Page, key: string) {
	const s = state();
	if (s.props[key]) return s.props[key];
	save(s); // fixes the run timestamp before it names anything
	await go(page, '/admin/properties/add');
	await page.getByLabel('Title').fill(`qa-manual-${s.ts}-${key}`);
	await page.getByLabel('Rent', { exact: true }).fill('1500');
	await page.getByLabel('Description').fill('qa test property for record-manual-payments');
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
	const id = page.url().match(/properties\/([^/]+)\/edit/)![1];
	const n = state();
	n.props[key] = id;
	save(n);
	return id;
}

export type LeaseSpec = {
	prop?: string;
	rent: number;
	start: string;
	end?: string;
	deposit?: number;
	depositDue?: string;
	/** 'qa' is the QA tenant account, 'sink' the QA-created second tenant. */
	tenants: ('qa' | 'sink')[];
};

export async function lease(page: Page, key: string, spec: LeaseSpec): Promise<Lease> {
	const s = state();
	if (s.leases[key]) return s.leases[key];
	const pid = await property(page, spec.prop ?? 'main');
	const hrefs = async () => {
		await leasesTab(page, pid);
		return page
			.locator('a[href$="/payments"]')
			.evaluateAll((a) => a.map((x) => x.getAttribute('href')!));
	};
	const before = await hrefs();
	await go(page, `/admin/properties/${pid}/leases/new`);
	await page.getByLabel('Monthly rent').fill(String(spec.rent));
	await page.getByLabel('Start date').fill(spec.start);
	if (spec.end) await page.getByLabel(/^End date/).fill(spec.end);
	if (spec.deposit) await page.getByLabel(/^Security deposit/).fill(String(spec.deposit));
	if (spec.depositDue) await page.getByLabel(/^Deposit due/).fill(spec.depositDue);
	for (const [i, who] of spec.tenants.entries()) {
		if (i > 0) await page.getByRole('button', { name: 'Add tenant' }).click();
		await page
			.locator('input[name="emails"]')
			.nth(i)
			.fill(who === 'qa' ? tenantEmail() : sinkEmail());
	}
	await page.getByRole('button', { name: 'Save lease' }).click();
	const anyway = page.getByRole('button', { name: 'Save anyway' });
	await Promise.race([page.waitForURL(/tab=leases/), anyway.waitFor().then(() => anyway.click())]);
	await page.waitForURL(/tab=leases/);
	const after = await hrefs();
	const href = after.find((h) => !before.includes(h))!;
	const l = { pid, lid: href.match(/leases\/([^/]+)\/payments/)![1] };
	const n = state();
	n.leases[key] = l;
	save(n);
	return l;
}

export const dialog = (page: Page) => page.locator('[data-record-payment]');
export async function openRecord(page: Page) {
	await page.getByRole('button', { name: 'Record payment', exact: true }).click();
	await expect(dialog(page)).toBeVisible();
	await expect(dialog(page).getByLabel('Date received')).not.toHaveValue('');
	return dialog(page);
}
export type Fill = {
	amount?: string;
	date?: string;
	method?: 'Check' | 'Cash' | 'Other';
	check?: string;
	desc?: string;
	applyTo?: 'auto' | 'rent' | 'deposit' | 'lateFees';
	paidBy?: number;
	note?: string;
	email?: boolean;
};
export async function fill(page: Page, f: Fill) {
	const d = dialog(page);
	if (f.amount !== undefined) await d.getByLabel('Amount').fill(f.amount);
	if (f.date) await d.getByLabel('Date received').fill(f.date);
	if (f.method) await d.getByRole('radio', { name: f.method }).check();
	if (f.check) await d.getByLabel(/^Check number/).fill(f.check);
	if (f.desc !== undefined) await d.getByLabel(/^Description/).fill(f.desc);
	if (f.applyTo) await d.getByLabel('Pays for').selectOption(f.applyTo);
	if (f.paidBy !== undefined) await d.getByLabel(/^Paid by/).selectOption({ index: f.paidBy });
	if (f.note) await d.getByLabel(/^Private note/).fill(f.note);
	const email = d.getByRole('checkbox', { name: /Email a receipt/ });
	if (await email.count()) await email.setChecked(f.email ?? false);
	await page.waitForTimeout(1500);
	await expect(d.getByText('Working out the split')).toHaveCount(0);
}
/** Submit the open dialog; returns the response status and the request body. */
export async function submit(page: Page) {
	const res = page.waitForResponse(
		(r) => /\/api\/lease\/[^/]+\/payments$/.test(r.url()) && r.request().method() === 'POST'
	);
	await dialog(page).getByRole('button', { name: 'Record payment' }).click();
	const r = await res;
	return { status: r.status(), sent: r.request().postDataJSON(), body: await r.json() };
}

export const json = { 'Content-Type': 'application/json' };
export const paymentBody = (over: Record<string, unknown>) => ({
	amount: 100,
	receivedDate: '2026-12-01',
	method: 'cash',
	checkNumber: '',
	methodDescription: '',
	applyTo: 'auto',
	payerUid: null,
	note: '',
	waiveFees: true,
	...over
});
/** Record through the app's endpoints with the signed-in admin's session, no email. */
export async function apiRecord(page: Page, l: Lease, over: Record<string, unknown>) {
	const body = paymentBody(over);
	const p = await page.request.post(`/api/lease/${l.lid}/payments/preview`, {
		data: body,
		headers: json
	});
	const preview = await p.json();
	expect(preview.split, JSON.stringify(preview.errors)).toBeTruthy();
	const paymentId = crypto.randomUUID().replaceAll('-', '');
	const full = { ...body, paymentId, sendEmail: false, expected: preview.split.token };
	const r = await page.request.post(`/api/lease/${l.lid}/payments`, { data: full, headers: json });
	expect(r.status()).toBe(200);
	return { paymentId, full };
}
export const apiVoid = (page: Page, l: Lease, id: string, reason = 'qa void') =>
	page.request.post(`/api/lease/${l.lid}/payments/${id}/void`, {
		data: { reason, sendEmail: false },
		headers: json
	});

export const entries = (page: Page) => page.locator('[data-payments] > li');
export async function voidInUi(page: Page, index: number, reason: string, email = false) {
	await entries(page)
		.nth(index)
		.getByRole('button', { name: /^Void / })
		.click();
	const v = page.locator('[data-void-payment]');
	await v.getByLabel(/^Reason/).fill(reason);
	const box = v.getByRole('checkbox');
	if (await box.count()) await box.setChecked(email);
	return v;
}
export const balance = (page: Page) =>
	page.locator('section', { has: page.getByRole('heading', { name: 'Balance' }) }).first();

/** Design-comparison screenshots at the mockup sizes; `el` limits the shot to a dialog. */
export async function design(page: Page, screen: string, el?: Locator, fullPage = true) {
	for (const [name, width, height] of [
		['desktop', 1280, el ? 4800 : 800],
		['phone', 390, el ? 4800 : 844]
	] as const) {
		await page.setViewportSize({ width, height });
		await page.waitForTimeout(400);
		if (el) await shotEl(page, el, `design-${screen}-${name}`);
		else await shot(page, `design-${screen}-${name}`, fullPage);
	}
	await page.setViewportSize({ width: 1280, height: 800 });
}

// Files are numbered because each builds on the data of those before it: run with --workers=1.
/** One property, three leases that stay (they get payments). Each tenant's leases do not overlap. */
export const L = {
	upcoming: {
		rent: 1500,
		start: '2027-03-01',
		end: '2027-03-31',
		deposit: 500,
		depositDue: '2026-12-01',
		tenants: ['sink']
	},
	a: {
		rent: 1500,
		start: '2025-01-01',
		end: '2025-01-31',
		deposit: 500,
		depositDue: '2025-01-01',
		tenants: ['qa', 'sink']
	},
	b: { rent: 1500, start: '2024-10-15', end: '2024-12-31', tenants: ['qa', 'sink'] }
} satisfies Record<string, LeaseSpec>;
