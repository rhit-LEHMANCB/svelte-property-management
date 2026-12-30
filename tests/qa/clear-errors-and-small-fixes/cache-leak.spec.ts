import { test, type Browser, type Page } from '@playwright/test';
import { env, expect, goto, shot, signInAs } from './support';

// A page rendered for one signed-in user must never be served to anyone else.
type Role = 'admin' | 'tenant' | 'anon';
const pages = {} as Record<Role, Page>;
const stamp = Date.now().toString(36);
const missing = `/admin/properties/qa-leak-${stamp}`;

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ browser }: { browser: Browser }) => {
	for (const who of ['admin', 'tenant', 'anon'] as const) {
		pages[who] = await (await browser.newContext()).newPage();
		if (who !== 'anon') await signInAs(pages[who], who);
	}
});

async function fetchAs(who: Role, path: string) {
	const res = (await goto(pages[who], path))!;
	const body = (await res.text()).toLowerCase();
	const headers = res.headers();
	return {
		status: res.status(),
		xCache: headers['x-cache'] ?? '-',
		cacheControl: headers['cache-control'] ?? '-',
		has: (other: 'admin' | 'tenant') =>
			body.includes(env(`QA_${other.toUpperCase()}_EMAIL`).toLowerCase()),
		finalPath: new URL(pages[who].url()).pathname
	};
}

async function check(slug: string, owner: 'admin' | 'tenant', others: Role[], path: string) {
	for (const who of [owner, ...others]) {
		for (const attempt of [1, 2]) {
			const r = await fetchAs(who, path);
			const leaked = who !== owner && r.has(owner);
			expect.soft(r.xCache, `${slug} ${who} #${attempt} x-cache`).not.toContain('HIT');
			expect.soft(r.cacheControl, `${slug} ${who} #${attempt}`).toContain('private');
			expect.soft(leaked, `${slug} ${who} #${attempt} sees ${owner} email`).toBe(false);
		}
		if (who !== owner && !path.includes('__data'))
			await shot(pages[who], `cache-${slug}-seen-by-${who}`);
	}
}

for (const [slug, owner, path] of [
	['missing-property-edit', 'admin', `${missing}/edit`],
	['missing-lease', 'admin', `${missing}/leases/qa-leak-${stamp}`],
	['unknown-admin', 'admin', `/admin/qa-leak-${stamp}`],
	['unknown-outside-admin', 'admin', `/qa-leak-a-${stamp}`],
	['unknown-tenant', 'tenant', `/qa-leak-t-${stamp}`],
	['data-json', 'admin', `${missing}-d/edit/__data.json`]
] as const) {
	test(`a 404 of one user is not served to another: ${slug}`, async () => {
		test.setTimeout(90000);
		await check(slug, owner, [owner === 'admin' ? 'tenant' : 'admin', 'anon'], path);
	});
}

test('pages that answer 200 are not shared', async () => {
	test.setTimeout(150000);
	for (const path of ['/', '/profile', '/admin/properties']) {
		const slug = `ok${path.replace(/\//g, '-')}`;
		await check(slug, 'admin', ['tenant', 'anon'], `${path}?qa=${stamp}`);
	}
	for (const path of ['/payment', '/profile/__data.json']) {
		await check(`ok${path.replace(/\//g, '-')}`, 'tenant', ['anon'], `${path}?qa=${stamp}t`);
	}
	for (const path of [`/signin?qa=${stamp}`, `/forgot?qa=${stamp}`, `/reset?qa=${stamp}`]) {
		for (const attempt of [1, 2]) {
			const r = await fetchAs('anon', path);
			expect.soft(r.xCache, `${path} #${attempt}`).not.toContain('HIT');
			expect.soft(r.cacheControl, `${path} #${attempt}`).toContain('private');
		}
	}
});

test('CSV export is private and refused to others', async () => {
	const path = `/admin/finances/export?range=12&qa=${stamp}`;
	for (const who of ['admin', 'admin', 'tenant', 'anon', 'anon'] as const) {
		const res = await pages[who].context().request.get(path, { maxRedirects: 0 });
		const h = res.headers();
		const csv = (h['content-type'] ?? '').startsWith('text/csv');
		expect.soft(h['x-cache'] ?? '').not.toContain('HIT');
		expect.soft(h['cache-control'] ?? '').toContain('private');
		expect.soft(csv).toBe(who === 'admin');
	}
});
