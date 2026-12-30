import { expect, type Page } from '@playwright/test';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** Screenshots stay outside the repository; set QA_SHOTS to choose the folder. */
export const SHOTS = process.env.QA_SHOTS?.trim() || join(tmpdir(), 'qa-clear-errors');

export const env = (name: string) => (process.env[name] ?? '').trim();

/** Prefix of everything these specs create; cleanup.spec.ts removes it. */
export const TAG = 'qa-ce-c2';

/** Sign in without ever letting a credential reach an error message. */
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
		throw new Error(`Sign in as ${who} failed (details withheld)`);
	}
}

/**
 * Screenshot with personal data blurred: emails, phone numbers, street addresses, names in
 * inputs, photos, and anything matching the extra selectors.
 */
export async function shot(page: Page, name: string, fullPage = false, extra: string[] = []) {
	await page.evaluate((selectors) => {
		const secret = /@|\(\d{3}\) ?\d{3}-\d{4}|\+\d{7,}|\b\d{1,6}\s+(?:[NSEW]\.?\s+)?[A-Za-z]{3,}/;
		const mark = (el: Element) => el.setAttribute('data-qa-blur', '');
		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		for (let n = walker.nextNode(); n; n = walker.nextNode()) {
			const t = n.textContent ?? '';
			if (secret.test(t) && !/^\s*\d+ (users|properties|of)\b/.test(t)) mark(n.parentElement!);
		}
		document.querySelectorAll<HTMLInputElement>('input, textarea').forEach((i) => {
			const personal = /name|phone|email|street|city|zip/i.test(`${i.name} ${i.type}`);
			// The 555 number is the made-up one the phone test pastes.
			const sample = i.value.startsWith('qa-') || i.value === '(555) 555-0187';
			if (i.value && !sample && (personal || /@/.test(i.value))) mark(i);
		});
		document.querySelectorAll('img').forEach(mark);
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

/** Collects console errors and page errors, with emails removed. */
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

export async function goto(page: Page, path: string) {
	const response = await page.goto(path);
	await page.waitForLoadState('networkidle');
	return response;
}
export { expect };
