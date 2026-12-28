import { expect, test, type Page } from '@playwright/test';
import { open, type Role, SHOTS, signInAs } from './support';

test.use({ screenshot: 'off' });

const viewports = { desktop: { width: 1280, height: 800 }, phone: { width: 375, height: 812 } };
const pages = {
	tenant: ['/', '/maintenance', '/payment', '/profile', '/insurance'],
	admin: [
		'/admin',
		'/admin/properties',
		'/admin/properties/add',
		'/admin/maintenance',
		'/admin/users',
		'/profile'
	]
};

function watch(page: Page) {
	const problems: string[] = [];
	const where = () => new URL(page.url()).pathname;
	page.on('pageerror', (e) => problems.push(`${where()} pageerror ${e.message.slice(0, 150)}`));
	page.on('console', (m) => {
		if (m.type() === 'error') problems.push(`${where()} console ${m.text().slice(0, 150)}`);
	});
	page.on('response', (r) => {
		if (r.status() < 400) return;
		const url = new URL(r.url());
		problems.push(`${where()} ${r.status()} ${url.host}${url.pathname.slice(0, 60)}`);
	});
	page.on('requestfailed', (r) => {
		const url = new URL(r.url());
		const reason = r.failure()?.errorText;
		problems.push(`${where()} failed ${url.host}${url.pathname.slice(0, 60)} ${reason}`);
	});
	return problems;
}

/** Company name and sideways overflow, then a screenshot with personal data blurred. */
async function check(page: Page, label: string, findings: string[]) {
	const text = `${await page.title()}\n${await page.locator('body').innerText()}`;
	if (/Lehman\s+(Family\s+)?Realty/i.test(text)) findings.push(`${label} old company name`);
	const overflow = await page.evaluate(() =>
		Math.max(
			...[document.documentElement, document.querySelector('main')].map((el) =>
				el ? el.scrollWidth - el.clientWidth : 0
			)
		)
	);
	if (overflow > 1) findings.push(`${label} overflows sideways by ${overflow}px`);
	await page.addStyleTag({
		content:
			'main > * { filter: blur(14px); } main :is(input, textarea) { color: transparent !important; }'
	});
	await page.screenshot({ path: `${SHOTS}/regression-${label}.png` });
}

const slug = (path: string) =>
	path
		.replace(/\/[A-Za-z0-9-]{20,}/g, '/id')
		.replace(/[^a-z]+/gi, '-')
		.replace(/^-|-$/g, '') || 'home';

for (const [size, viewport] of Object.entries(viewports)) {
	for (const role of ['tenant', 'admin'] as Role[]) {
		test(`regression: ${role} pages at ${size} width`, async ({ page }) => {
			test.setTimeout(180_000);
			await page.setViewportSize(viewport);
			await signInAs(page, role);
			await page.waitForLoadState('networkidle');
			const problems = watch(page);
			const findings: string[] = [];
			const paths = [...pages[role]];
			if (role === 'admin') {
				await open(page, '/admin/properties');
				const edit = await page.locator('a[href*="/edit"]').first().getAttribute('href');
				const property = edit!.split('?')[0];
				await open(page, `${property}?tab=leases`);
				const lease = await page.locator('a[aria-label^="Edit lease"]').first();
				const leaseHref = (await lease.count()) ? await lease.getAttribute('href') : null;
				paths.push(`${property}?tab=leases`, property.replace(/edit$/, 'leases/new'));
				if (leaseHref) paths.push(leaseHref);
			}
			for (const path of paths) {
				await open(page, path);
				await expect(page, path).not.toHaveURL(/\/signin/);
				await expect(page.locator('h1, h2').first(), path).toBeVisible();
				await check(page, `${role}-${size}-${slug(path.split('?')[0])}`, findings);
			}
			console.log(role, size, 'pages', paths.length, 'problems', JSON.stringify(problems));
			console.log(role, size, 'findings', JSON.stringify(findings));
			expect(findings).toEqual([]);
			expect(problems).toEqual([]);
		});
	}
}

test('regression: signed-out pages use the company name and protect the app', async ({ page }) => {
	const problems = watch(page);
	const findings: string[] = [];
	for (const [size, viewport] of Object.entries(viewports)) {
		await page.setViewportSize(viewport);
		for (const path of ['/signin', '/forgot', '/reset']) {
			await page.goto(path);
			await page.waitForLoadState('networkidle');
			await check(page, `signedout-${size}-${slug(path)}`, findings);
		}
	}
	await page.goto('/payment');
	await expect(page).toHaveURL(/\/signin/);
	console.log('signed out problems', JSON.stringify(problems), JSON.stringify(findings));
	expect(findings).toEqual([]);
});
