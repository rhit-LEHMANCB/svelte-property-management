import { expect, test } from '@playwright/test';
import { stringify } from 'devalue';
import * as q from './support';

// A real data-store rejection cannot be provoked on the deployed site, so the response is faked in the browser.
for (const mode of ['handled', 'unhandled500', 'offline'] as const) {
	test(`emergency-contacts: Save fails (simulated: ${mode})`, async ({ page }) => {
		const errs: string[] = [];
		page.on('pageerror', (e) => errs.push(e.message.slice(0, 100)));
		await q.signInAs(page, 'tenant');
		await q.go(page, '/profile');
		await expect(q.f(page, 'name')).toHaveValue('');
		await page.route('**/profile?/emergency', (r) => {
			if (mode === 'offline') return r.abort('internetdisconnected');
			if (mode === 'unhandled500')
				return r.fulfill({
					status: 500,
					contentType: 'application/json',
					body: JSON.stringify({ type: 'error', error: { message: 'Internal Error' } })
				});
			const form = {
				id: 'emergency',
				valid: true,
				posted: true,
				data: {
					name: 'qa-contact',
					relationship: 'qa-friend',
					phoneNumber: '(555) 555-0101',
					email: '',
					secondName: '',
					secondRelationship: '',
					secondPhoneNumber: '',
					secondEmail: ''
				},
				errors: {},
				message: 'Your emergency contacts could not be saved. Please try again.'
			};
			return r.fulfill({
				status: 200,
				contentType: 'application/json',
				body: JSON.stringify({ type: 'failure', status: 500, data: stringify({ form }) })
			});
		});
		await q.fillContacts(page, {
			name: 'qa-contact',
			relationship: 'qa-friend',
			phoneNumber: '5555550101'
		});
		await q.saveBtn(page).click();
		await page.waitForTimeout(3000);
		console.log(
			mode,
			'url',
			page.url(),
			'card:',
			(await q.card(page).count())
				? (await q.card(page).innerText()).replace(/\n+/g, ' | ')
				: 'GONE',
			JSON.stringify(await q.values(page)),
			'toast',
			await q.toast(page).count(),
			'errs',
			JSON.stringify(errs)
		);
		console.log(
			mode,
			'page text',
			(await page.locator('body').innerText()).replace(/\n+/g, ' | ').slice(-200)
		);
		await q.shot(
			page,
			mode === 'handled' ? 'emergency-contacts-save-fails' : `probe-save-${mode}`,
			mode === 'handled'
		);
		await page.unroute('**/profile?/emergency');
		await q.go(page, '/profile');
		expect(Object.values(await q.values(page)).join('')).toBe('');
	});
}
