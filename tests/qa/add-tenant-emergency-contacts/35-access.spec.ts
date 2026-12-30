import { expect, test, type APIRequestContext } from '@playwright/test';
import { unflatten } from 'devalue';
import * as q from './support';

// Prints counts and field names only, never anyone's values.
type U = Record<string, unknown> & { email?: string; emergencyContacts?: unknown[] };
type Node = { type?: string; data?: unknown[]; status?: number } | null;
async function fetchData(req: APIRequestContext, url: string) {
	const res = await req.get(url, { maxRedirects: 0 });
	const text = await res.text();
	// node 1 is the signed-in user's own layout data, node 2 the admin page's data
	const users: U[] = [];
	let nodes: string[] = [];
	try {
		const body = JSON.parse(text.split('\n')[0]);
		nodes = (body.nodes ?? []).map((n: Node) =>
			n?.type === 'data'
				? `data{${Object.keys(unflatten(n.data!) as object).join(',')}}`
				: n?.type === 'error'
					? `error ${n.status}`
					: (n?.type ?? String(n))
		);
		const seen = new Set<unknown>();
		const walk = (value: unknown) => {
			if (!value || typeof value !== 'object' || seen.has(value)) return;
			const v = value as U;
			seen.add(v);
			// user records carry "permissions"; emergency contact objects do not
			if (!Array.isArray(v) && typeof v.email === 'string' && 'permissions' in v) users.push(v);
			Object.values(v).forEach(walk);
		};
		for (const n of body.nodes ?? []) if (n?.data) walk(unflatten(n.data));
	} catch {
		/* not JSON */
	}
	return { status: res.status(), nodes, users, text };
}

test('emergency-contacts: Co-tenant / access to admin data as a tenant and signed out', async ({
	page,
	browser,
	baseURL
}) => {
	await q.signInAs(page, 'tenant');
	const own = process.env.QA_TENANT_EMAIL!.toLowerCase();
	const lines: string[] = [];
	const anon = await (await browser.newContext({ baseURL })).newPage();
	for (const [who, req] of [
		['tenant', page.request],
		['signed out', anon.request]
	] as const) {
		for (const url of [
			'/admin/users',
			'/admin/users/__data.json',
			'/admin/users/__data.json?x-sveltekit-invalidated=001',
			'/admin/users/__data.json?x-sveltekit-invalidated=01'
		]) {
			const r = await fetchData(req, url);
			const others = r.users.filter((u) => u.email.toLowerCase() !== own);
			const line = `${who} GET ${url} -> ${r.status} nodes=${JSON.stringify(r.nodes)} userRecords=${r.users.length} otherPeople=${others.length} othersWithEmergencyContacts=${others.filter((u) => u.emergencyContacts?.length).length} ownContactsIncluded=${r.text.includes('qa-contact')} fields=${[...new Set(others.flatMap((u) => Object.keys(u)))].join(',')}`;
			lines.push(line);
			console.log(line);
		}
	}
	await page.setContent(
		`<h3>Admin data requested without an admin session</h3><pre style="white-space:pre-wrap">${lines.join('\n\n')}</pre>`
	);
	await page.screenshot({ path: `${q.SHOTS}/emergency-contacts-co-tenant.png`, fullPage: true });
	expect.soft(lines.join()).not.toMatch(/otherPeople=[1-9]/);
	expect.soft(lines.join()).not.toMatch(/signed out [^,]*ownContactsIncluded=true/);
});
