import { test } from '@playwright/test';
import * as q from './support';

test.describe.configure({ timeout: 200_000 });
// Nothing here is allowed to reach the server: the action is intercepted and only the posted body is read.
test('probe: phone field typing, pasting, deleting', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await q.signInAs(page, 'tenant');
	let posted: string | null = null;
	await page.route('**/profile?/emergency', (r) => {
		posted = r.request().postData();
		return r.abort();
	});
	const phone = q.f(page, 'phoneNumber');
	const sent = async (label: string) => {
		posted = null;
		const shown = await phone.inputValue();
		await q.saveBtn(page).click();
		await page.waitForTimeout(900);
		const body = posted as string | null;
		const m =
			body?.match(/name="phoneNumber"\r\n\r\n([^\r]*)/) ??
			body?.match(/(?:^|&)phoneNumber=([^&]*)/);
		console.log(
			label,
			'| shown',
			JSON.stringify(shown),
			'| after blur',
			JSON.stringify(await phone.inputValue()),
			'| posted',
			body === null
				? 'NOTHING (refused)'
				: JSON.stringify(m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : body.slice(0, 300)),
			'| error',
			JSON.stringify((await q.errors(page)).phoneNumber)
		);
	};
	const fresh = async () => {
		await q.go(page, '/profile');
		await phone.waitFor();
	};
	const all = async () => {
		await phone.click();
		await page.keyboard.press('Control+a');
	};
	await fresh();
	await phone.fill('');
	await sent('saved number, fill empty');
	await fresh();
	await all();
	await page.keyboard.press('Delete');
	await sent('saved number, ctrl+a Delete');
	await fresh();
	await all();
	await page.keyboard.press('Backspace');
	await sent('saved number, ctrl+a Backspace');
	await fresh();
	await phone.click();
	await page.keyboard.press('End');
	for (let i = 0; i < 16; i++) await page.keyboard.press('Backspace');
	await sent('saved number, backspace x16');
	await fresh();
	await all();
	await page.keyboard.press('Control+x');
	await sent('saved number, cut');
	await fresh();
	await phone.click({ clickCount: 3 });
	await page.keyboard.press('Backspace');
	await sent('saved number, triple-click Backspace');
	await fresh();
	await phone.click();
	await page.keyboard.press('End');
	for (let i = 0; i < 4; i++) await page.keyboard.press('Backspace');
	await sent('delete last 4');
	await fresh();
	await all();
	await page.keyboard.type('5555550177');
	await sent('select all, type new');
	await fresh();
	await phone.click();
	await page.keyboard.press('Home');
	for (let i = 0; i < 4; i++) await page.keyboard.press('ArrowRight');
	await page.keyboard.press('Backspace');
	await page.keyboard.type('9');
	await sent('edit a middle digit (backspace then type 9)');
	for (const clip of [
		'555-555-0188',
		'(555) 555-0189',
		'5555550186',
		'+1 555 555 0185',
		'1-555-555-0184',
		'555.555.0183 ext 12',
		'call me'
	]) {
		await fresh();
		await all();
		await page.evaluate((c) => navigator.clipboard.writeText(c), clip);
		await page.keyboard.press('Control+v');
		await sent(`paste over ${clip}`);
	}
	await fresh();
	await all();
	await page.keyboard.type('555555018212345');
	await sent('type 15 digits');
	await fresh();
	await all();
	await page.keyboard.type('abc');
	await sent('type letters over number');
});
