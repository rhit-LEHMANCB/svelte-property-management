import { expect, type Browser, type Page } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unflatten } from 'devalue';

/** Screenshots and the ids of the requests already sent. Outside the repo, and kept between runs. */
export const SHOTS = process.env.QA_SHOTS?.trim() || join(tmpdir(), 'qa-maintenance-emails');
mkdirSync(SHOTS, { recursive: true });
export const env = (name: string) => (process.env[name] ?? '').trim();
export type Role = 'tenant' | 'admin';

export async function signInAs(page: Page, who: Role) {
	const key = who === 'admin' ? 'ADMIN' : 'TENANT';
	try {
		await page.goto('/signin');
		await page.waitForLoadState('networkidle');
		await page.getByLabel('Email').fill(env(`QA_${key}_EMAIL`), { timeout: 15000 });
		await page.getByLabel('Password').fill(env(`QA_${key}_PASSWORD`), { timeout: 15000 });
		await page.getByRole('button', { name: 'Sign in' }).click();
		await page.waitForURL((u) => !u.pathname.startsWith('/signin'), { timeout: 30000 });
		await page.waitForLoadState('networkidle');
	} catch {
		await page.goto('about:blank');
		throw new Error(`Sign in as ${who} failed (details withheld)`);
	}
}

export async function session(browser: Browser, who: Role, width = 1280) {
	const context = await browser.newContext({ viewport: { width, height: 1400 } });
	const page = await context.newPage();
	await signInAs(page, who);
	return page;
}

export async function goto(page: Page, path: string) {
	const response = await page.goto(path);
	await page.waitForLoadState('networkidle');
	return response;
}

/** The unflattened data of every node of a page's __data.json. */
export async function pageData(page: Page, path: string) {
	const res = await page.request.get(`${path.replace(/\/$/, '')}/__data.json`);
	expect(res.status()).toBe(200);
	const raw = await res.text();
	const data: Record<string, unknown> = {};
	for (const node of JSON.parse(raw).nodes) {
		if (node?.type === 'data') Object.assign(data, unflatten(node.data));
	}
	return { raw, data };
}

/**
 * Screenshot of one element (or the viewport) with everything that could identify a person blurred.
 * Only rows and toasts that are QA's own stay readable.
 */
export async function shot(page: Page, name: string, selector?: string) {
	await page.evaluate(() => {
		const mark = (el: Element) => el.setAttribute('data-qa-blur', '');
		const secret = /@|\(\d{3}\) ?\d{3}-\d{4}|\b\d{1,6}\s+(?:[NSEW]\.?\s+)?[A-Za-z]{3,}/;
		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		for (let n = walker.nextNode(); n; n = walker.nextNode()) {
			const t = n.textContent ?? '';
			if (secret.test(t) && !/^\s*\d+ (users|properties|of)\b/.test(t)) mark(n.parentElement!);
		}
		document.querySelectorAll<HTMLInputElement>('input, textarea').forEach((i) => {
			if (i.value && !i.value.startsWith('qa')) mark(i);
		});
		document.querySelectorAll('img, header, main h1 + p').forEach(mark);
		document.querySelectorAll('main tbody tr').forEach((row) => {
			if (!row.textContent?.includes('qa-')) return mark(row);
			// Submitter and address of QA's own rows.
			row.querySelectorAll('td[data-label="Submitted by"], td[data-label="Address"]').forEach(mark);
		});
		const s = document.createElement('style');
		s.id = 'qa-blur';
		s.textContent = '[data-qa-blur]{filter:blur(8px)!important}';
		document.head.append(s);
	});
	const path = join(SHOTS, `${name}.png`);
	if (selector) await page.locator(selector).first().screenshot({ path });
	else await page.screenshot({ path });
	await page.evaluate(() => {
		document.getElementById('qa-blur')?.remove();
		document.querySelectorAll('[data-qa-blur]').forEach((e) => e.removeAttribute('data-qa-blur'));
	});
}

/** Console errors, page errors and failed requests, without addresses. */
export function watch(page: Page) {
	const errors: string[] = [];
	const clean = (s: string) => s.replace(/[^\s"'/]+@[^\s"']+/g, '[email]').slice(0, 250);
	const at = () => new URL(page.url()).pathname;
	page.on('console', (m) => {
		if (m.type() === 'error') errors.push(`${at()} console: ${clean(m.text())}`);
	});
	page.on('pageerror', (e) => errors.push(`${at()} error: ${clean(e.message)}`));
	page.on('response', (r) => {
		if (r.status() >= 400) {
			const u = new URL(r.url());
			errors.push(`${at()} ${r.status()} ${u.host}${clean(u.pathname)}`);
		}
	});
	page.on('requestfailed', (r) => {
		const u = new URL(r.url());
		errors.push(`${at()} failed ${u.host}${clean(u.pathname)} ${r.failure()?.errorText}`);
	});
	return errors;
}
export { expect };
