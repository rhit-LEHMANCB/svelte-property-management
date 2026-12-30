import { expect, test } from '@playwright/test';
import { rmSync } from 'node:fs';
import * as q from './support';

test.describe.configure({ timeout: 300_000 });
test('cleanup: remove qa leases, properties and users made by this run', async ({ page }) => {
	await q.signInAs(page, 'admin');
	const s = q.state();
	const out: string[] = [];
	for (const [k, l] of Object.entries(s.leases))
		out.push(`lease ${k} ${(await page.request.delete(`/api/lease/${l.lid}`)).status()}`);
	for (const [k, pid] of Object.entries(s.props))
		out.push(`property ${k} ${(await page.request.delete(`/api/property/${pid}`)).status()}`);
	for (const who of ['none', 'ended', 'upcoming', 'current']) {
		const row = await q.userRow(page, q.sink(who));
		await row.getByRole('button', { name: /^Actions for/ }).click();
		await page.getByRole('menuitem', { name: 'Delete' }).click();
		await expect(page.getByRole('dialog')).toContainText('New User');
		const res = page.waitForResponse(
			(r) => r.request().method() === 'DELETE' && /\/api\/user\//.test(r.url())
		);
		await page
			.getByRole('dialog')
			.getByRole('button', { name: /confirm|yes|delete|ok/i })
			.click();
		out.push(`user ${who} ${(await res).status()}`);
	}
	console.log(out.join('\n'));
	await q.go(page, '/admin/users');
	await page.getByPlaceholder('Search users').fill(`${s.ts}`);
	await expect(page.getByText(`qa-emerg`)).toHaveCount(0);
	await q.go(page, '/admin/properties');
	console.log('qa-emerg properties left', await page.getByText(`qa-emerg`).count());
	expect(out.every((o) => o.endsWith('200') || o.endsWith('204'))).toBe(true);
	rmSync('tests/qa/add-tenant-emergency-contacts/state.json');
});
