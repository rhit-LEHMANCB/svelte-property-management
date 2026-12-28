import { expect, type Locator, type Page } from '@playwright/test';
import { signIn } from '../../e2e/support/helpers';

export const BASE = process.env.BASE_URL?.trim() || 'https://lehman-realty-dev.web.app';
export const SHOTS = 'test-results/qa-fix-autopay-audit-findings';
export const JOB = '/api/jobs/daily';

const env = (name: string) => {
	const value = process.env[name]?.trim();
	if (!value) throw new Error(`environment: ${name} is missing`);
	return value;
};

export type Role = 'tenant' | 'admin';

/** Sign in, after blocking the daily job in this browser so no page can ever call it. */
export async function signInAs(page: Page, role: Role) {
	await page.context().route(`**${JOB}*`, (route) => route.abort());
	const prefix = role === 'admin' ? 'QA_ADMIN' : 'QA_TENANT';
	await signIn(page, { email: env(`${prefix}_EMAIL`), password: env(`${prefix}_PASSWORD`) });
}

/** True when the two QA accounts are different, so a "tenant" request cannot be an admin one. */
export const accountsDiffer = () =>
	env('QA_TENANT_EMAIL').toLowerCase() !== env('QA_ADMIN_EMAIL').toLowerCase();

export async function open(page: Page, path: string) {
	const response = await page.goto(path);
	await page.waitForLoadState('networkidle');
	expect(response?.status(), path).toBeLessThan(400);
	return response;
}

/** Screenshot one element with email addresses and any extra locators masked. */
export async function shot(page: Page, el: Locator, name: string, mask: Locator[] = []) {
	await el.scrollIntoViewIfNeeded();
	await el.screenshot({ path: `${SHOTS}/${name}.png`, mask: [page.getByText(/@/), ...mask] });
}
