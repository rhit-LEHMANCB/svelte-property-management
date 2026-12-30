import { expect, type Browser, type Page } from '@playwright/test';
import { join } from 'node:path';

export const SHOTS =
	process.env.QA_SHOTS?.trim() ||
	'C:/Users/cblst/AppData/Local/Temp/claude/s/870546396060/scratchpad/qa-nt';
export const env = (name: string) => (process.env[name] ?? '').trim();
export const TAG = 'qa-nt';
export const PROPERTY = `${TAG}-property`;
export const A = `${TAG}-a@example.com`;
export const B = `${TAG}-b@example.com`;
export const SUFFIX = ' | Lehman Family LLC';
export const CHROME = ['header', 'aside', 'nav'];

export async function signInAs(page: Page, who: 'tenant' | 'admin') {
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

export async function session(browser: Browser, who: 'tenant' | 'admin') {
	const page = await (await browser.newContext()).newPage();
	await signInAs(page, who);
	return page;
}

export async function goto(page: Page, path: string) {
	const response = await page.goto(path);
	await page.waitForLoadState('networkidle');
	return response;
}

/** Screenshot with other people's data blurred; qa-nt emails stay readable. */
export async function shot(page: Page, name: string, extra: string[] = [], fullPage = false) {
	await page.evaluate((selectors) => {
		const secret = /@|\(\d{3}\) ?\d{3}-\d{4}|\+\d{7,}|\b\d{1,6}\s+(?:[NSEW]\.?\s+)?[A-Za-z]{3,}/;
		const mine = /qa-nt-[a-z]@example\.com/g;
		const mark = (el: Element) => el.setAttribute('data-qa-blur', '');
		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		for (let n = walker.nextNode(); n; n = walker.nextNode()) {
			const t = (n.textContent ?? '').replace(mine, '');
			if (secret.test(t) && !/^\s*\d+ (users|properties|of)\b/.test(t)) mark(n.parentElement!);
		}
		document.querySelectorAll<HTMLInputElement>('input, textarea').forEach((i) => {
			if (i.value && !i.value.startsWith('qa') && !['radio', 'checkbox'].includes(i.type)) mark(i);
		});
		document.querySelectorAll('img').forEach(mark);
		document.querySelectorAll('main tbody tr, main li').forEach((r) => {
			if (!/qa-nt|already exists|Successfully updated/.test(r.textContent ?? '')) mark(r);
		});
		for (const s of selectors) document.querySelectorAll(s).forEach(mark);
		const s = document.createElement('style');
		s.id = 'qa-blur';
		s.textContent = '[data-qa-blur]{filter:blur(8px)!important}';
		document.head.append(s);
	}, extra);
	await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage });
	await page.evaluate(() => {
		document.getElementById('qa-blur')?.remove();
		document.querySelectorAll('[data-qa-blur]').forEach((e) => e.removeAttribute('data-qa-blur'));
	});
}

export function watchConsole(page: Page) {
	const errors: string[] = [];
	const clean = (s: string) => s.replace(/[^\s"']+@[^\s"']+/g, '[email]').slice(0, 300);
	const at = () => new URL(page.url()).pathname;
	page.on('console', (m) => {
		if (m.type() === 'error') errors.push(`${at()}: ${clean(m.text())}`);
	});
	page.on('pageerror', (e) => errors.push(`${at()}: ${clean(e.message)}`));
	return errors;
}

/** The title must be the page's heading followed by the company name. */
export async function checkTitle(page: Page, how: string) {
	const h1 = (await page.locator('h1').first().innerText()).trim();
	const path = new URL(page.url()).pathname.replace(/\/[A-Za-z0-9]{18,}/g, '/:id');
	const title = await page.title();
	const safe = /hello|welcome/i.test(h1) ? '(greeting)' : h1;
	console.log(`TITLE ${how} ${path} -> "${title}" (h1 "${safe}")`);
	await expect.soft(page, `${how} ${path}`).toHaveTitle(h1 + SUFFIX);
}

/** Elements that make the page scroll sideways. */
export const sideways = (page: Page) =>
	page.evaluate(() => {
		const found: string[] = [];
		const width = document.documentElement.clientWidth;
		if (document.documentElement.scrollWidth > width + 1)
			found.push(`document ${document.documentElement.scrollWidth}`);
		for (const el of document.querySelectorAll<HTMLElement>('body *')) {
			const o = getComputedStyle(el).overflowX;
			// A labelled, focusable table region is meant to scroll on its own.
			if (el.getAttribute('role') === 'region' && el.tabIndex === 0) continue;
			if ((o === 'auto' || o === 'scroll') && el.scrollWidth > el.clientWidth + 1)
				found.push(
					`${el.tagName}[${el.getAttribute('aria-label') ?? el.className.toString().slice(0, 60)}] ${el.scrollWidth}>${el.clientWidth}`
				);
		}
		return found;
	});
export { expect };
