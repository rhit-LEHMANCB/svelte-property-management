import { expect, request as pwRequest, test } from '@playwright/test';
import { accountsDiffer, BASE, JOB, signInAs } from './support';

test.use({ screenshot: 'off' });

const methods = ['GET', 'PUT', 'PATCH', 'DELETE'];

test('daily job refuses an unauthenticated request and other methods', async () => {
	const anon = await pwRequest.newContext({ baseURL: BASE });
	const post = await anon.post(JOB, { data: {}, maxRedirects: 0 });
	const others: Record<string, number> = {};
	for (const method of methods) {
		others[method] = (await anon.fetch(JOB, { method, maxRedirects: 0 })).status();
	}
	console.log('anonymous job POST', post.status(), 'other methods', JSON.stringify(others));
	await anon.dispose();
	expect(post.status()).toBe(401);
	for (const method of methods) expect([401, 405], method).toContain(others[method]);
});

test('daily job refuses a signed-in tenant', async ({ page }) => {
	expect(accountsDiffer(), 'tenant and admin accounts differ').toBe(true);
	await signInAs(page, 'tenant');
	// Prove this session is not an admin before it goes anywhere near the job.
	const admin = await page.request.get('/admin', { maxRedirects: 0 });
	expect(admin.status(), 'tenant must not reach /admin').not.toBe(200);
	const response = await page.request.post(JOB, { data: {}, maxRedirects: 0 });
	console.log('tenant: /admin', admin.status(), 'job POST', response.status());
	expect(response.status()).toBe(401);
});

test('Stripe webhook refuses unsigned and wrongly signed requests', async () => {
	const anon = await pwRequest.newContext({ baseURL: BASE });
	const data = { id: 'evt_qa_unsigned', type: 'invoice.payment_succeeded', data: { object: {} } };
	const unsigned = await anon.post('/api/stripe/webhook', { data });
	const forged = await anon.post('/api/stripe/webhook', {
		data,
		headers: { 'stripe-signature': 't=1,v1=00' }
	});
	const get = await anon.get('/api/stripe/webhook');
	console.log(
		'webhook unsigned',
		unsigned.status(),
		'forged',
		forged.status(),
		'GET',
		get.status()
	);
	await anon.dispose();
	expect([400, 401]).toContain(unsigned.status());
	expect([400, 401]).toContain(forged.status());
	expect(get.status()).toBe(405);
});
