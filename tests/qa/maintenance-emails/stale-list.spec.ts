// Sends no email and changes nothing. A page is given a stale list that still shows QA's own closed
// request as open, as a second tab would. Run requests.spec.ts first: it saves the request's id.
import { test } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stringify, unflatten } from 'devalue';
import { expect, goto, pageData, session, shot, SHOTS } from './support';

test.use({ screenshot: 'off' });

type Req = { id: string; subject: string; status: string; workDone?: string };

test('closing an already closed request says so and refreshes the list', async ({ browser }) => {
	const { main } = JSON.parse(readFileSync(join(SHOTS, 'state.json'), 'utf8'));
	const page = await session(browser, 'admin');
	const before = (await pageData(page, '/admin/maintenance')).data;
	const closed = before.closedMaintenanceRequests as Req[];
	const open = before.openMaintenanceRequests as Req[];
	const request = closed.find((r) => r.id === main)!;
	expect(request.subject).toMatch(/^qa-/);

	await goto(page, '/admin');
	await page.route('**/admin/maintenance/__data.json*', async (route) => {
		const response = await route.fetch();
		const body = await response.json();
		for (const node of body.nodes) {
			if (node?.type !== 'data') continue;
			const data = unflatten(node.data) as Record<string, Req[]>;
			if (!data.openMaintenanceRequests) continue;
			data.openMaintenanceRequests.push({ ...request, status: 'Open' });
			node.data = JSON.parse(stringify(data));
		}
		await route.fulfill({ response, json: body });
	});
	await page.getByRole('link', { name: 'Maintenance', exact: true }).click();
	const stale = page.getByRole('tab', { name: `Open (${open.length + 1})` });
	await expect(stale).toBeVisible();
	await page.unroute('**/admin/maintenance/__data.json*');

	await page.getByRole('button', { name: `Close request ${request.subject}` }).click();
	await page.getByRole('dialog').getByRole('textbox').fill('qa-maint stale note');
	const answer = page.waitForResponse((r) => r.url().endsWith(`${main}/close`));
	await page.getByRole('dialog').getByRole('button', { name: 'Submit' }).click();
	expect((await answer).status()).toBe(409);
	await expect(page.getByText('This request is already closed.')).toBeVisible();
	await expect(page.getByRole('tab', { name: `Open (${open.length})` })).toBeVisible();
	await expect(page.getByRole('tab', { name: `Closed (${closed.length})` })).toBeVisible();
	await page.waitForTimeout(1000);
	await shot(page, 'maintenance-already-closed-refreshed');
	const after = (await pageData(page, '/admin/maintenance')).data;
	const kept = (after.closedMaintenanceRequests as Req[]).find((r) => r.id === main)!;
	expect(kept.workDone).toBe(request.workDone);
});

test('the could-not-email message is readable (answer simulated)', async ({ browser }) => {
	const { main } = JSON.parse(readFileSync(join(SHOTS, 'state.json'), 'utf8'));
	const page = await session(browser, 'admin');
	const data = (await pageData(page, '/admin/maintenance')).data;
	const request = (data.closedMaintenanceRequests as Req[]).find((r) => r.id === main)!;
	await goto(page, '/admin');
	await page.route('**/admin/maintenance/__data.json*', async (route) => {
		const response = await route.fetch();
		const body = await response.json();
		for (const node of body.nodes) {
			if (node?.type !== 'data') continue;
			const stale = unflatten(node.data) as Record<string, Req[]>;
			if (!stale.openMaintenanceRequests) continue;
			stale.openMaintenanceRequests.push({ ...request, status: 'Open' });
			node.data = JSON.parse(stringify(stale));
		}
		await route.fulfill({ response, json: body });
	});
	await page.route('**/api/request/*/close', (route) =>
		route.fulfill({ status: 200, json: { emailFailed: true } })
	);
	await page.getByRole('link', { name: 'Maintenance', exact: true }).click();
	await page.getByRole('button', { name: `Close request ${request.subject}` }).click();
	await page.getByRole('dialog').getByRole('textbox').fill('qa-maint simulated');
	await page.getByRole('dialog').getByRole('button', { name: 'Submit' }).click();
	const message = page.getByText('The request is closed, but the tenant could not be emailed.');
	await expect(message).toBeVisible();
	await page.waitForTimeout(1000);
	await expect(message).toBeInViewport({ ratio: 1 });
	await shot(page, 'maintenance-email-failed-toast-admin');
});
