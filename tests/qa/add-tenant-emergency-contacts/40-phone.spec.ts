import { test } from '@playwright/test';
import * as q from './support';

test.describe.configure({ timeout: 400_000 });
// Nothing here reaches the server: the action is aborted and only the posted body is read.
for (const field of ['phoneNumber', 'secondPhoneNumber']) {
	test(`probe: phone field ${field}`, async ({ page, context }) => {
		await context.grantPermissions(['clipboard-read', 'clipboard-write']);
		await q.signInAs(page, 'tenant');
		let posted: string | null = null;
		await page.route('**/profile?/emergency', (r) => {
			posted = r.request().postData();
			return r.abort();
		});
		const phone = q.f(page, field);
		const state = () =>
			phone.evaluate((i: HTMLInputElement) => `${JSON.stringify(i.value)}@${i.selectionStart}`);
		const sent = async (label: string) => {
			posted = null;
			const shown = await state();
			await q.saveBtn(page).click();
			await page.waitForTimeout(700);
			const body = posted as string | null;
			const m =
				body?.match(new RegExp(`name="${field}"\\r\\n\\r\\n([^\\r]*)`)) ??
				body?.match(new RegExp(`(?:^|&)${field}=([^&]*)`));
			console.log(
				field,
				label,
				'| shown',
				shown,
				'| after submit',
				JSON.stringify(await phone.inputValue()),
				'| posted',
				body === null
					? 'NOTHING'
					: JSON.stringify(m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : body.slice(0, 200)),
				'| error',
				JSON.stringify((await q.errors(page))[field])
			);
		};
		const fresh = async (full = false) => {
			await q.go(page, '/profile');
			if (field === 'secondPhoneNumber') {
				await q.addSecond(page).click();
				await q.f(page, 'secondName').fill('qa-second');
				await q.f(page, 'secondRelationship').fill('qa-friend');
			}
			await phone.click();
			await page.keyboard.press('Control+a');
			await page.keyboard.press('Delete');
			if (full) await phone.pressSequentially('5555550187');
		};
		for (const t of [
			'5555550187',
			'15555550187',
			'+15555550187',
			'+1 555 555 0187',
			'1-555-555-0187',
			'(555) 555-0187',
			'555.555.0187',
			'555555018',
			'55555501870',
			'555555018712345',
			'+44 20 7946 0958',
			'15555550'
		]) {
			await fresh();
			await phone.pressSequentially(t, { delay: 15 });
			await sent(`type ${t}`);
		}
		for (const clip of [
			'+1 555 555 0187',
			'1-555-555-0187',
			'(555) 555-0187',
			'555.555.0187',
			'+1 (555) 555-0187',
			'15555550187',
			' +1 555 555 0187 ',
			'555-555-0187 ext 12',
			'call me'
		]) {
			await fresh();
			await page.evaluate((c) => navigator.clipboard.writeText(c), clip);
			await page.keyboard.press('Control+v');
			await sent(`paste "${clip}"`);
		}
		// autofill-like: value set in one go over a full number
		await fresh(true);
		await phone.fill('+1 555 555 0188');
		await sent('fill +1... over full number');
		await fresh(true);
		await page.keyboard.press('Control+a');
		await page.evaluate(() => navigator.clipboard.writeText('+1 555 555 0189'));
		await page.keyboard.press('Control+v');
		await sent('select all then paste +1');
		const at = async (n: number) => {
			await page.keyboard.press('Home');
			for (let i = 0; i < n; i++) await page.keyboard.press('ArrowRight');
		};
		const edit = async (label: string, pos: number, keys: string[]) => {
			await fresh(true); // (555) 555-0187
			await at(pos);
			const trail = [await state()];
			for (const k of keys) {
				if (k.length === 1) await page.keyboard.type(k);
				else await page.keyboard.press(k);
				trail.push(`${k}->${await state()}`);
			}
			console.log(field, label, 'trail', trail.join('  '));
			await sent(label);
		};
		await edit('insert digit at start', 0, ['9']);
		await edit('insert 1 at start', 0, ['1']);
		await edit('insert +1 at start', 0, ['+', '1']);
		await edit('insert digit after paren', 1, ['9']);
		await edit('insert digit in middle', 7, ['9']);
		await edit('backspace middle digit then type', 8, ['Backspace', '9']);
		await edit('delete middle digit then type', 7, ['Delete', '2']);
		await edit('backspace middle digit only', 8, ['Backspace']);
		await edit('backspace twice then type two', 8, ['Backspace', 'Backspace', '7', '8']);
		await edit('backspace after ") "', 6, ['Backspace']);
		await edit('backspace after "-"', 10, ['Backspace']);
		await edit('delete before "-"', 9, ['Delete']);
		await edit('delete first digit', 1, ['Delete']);
		await edit('backspace x4 from end', 14, ['Backspace', 'Backspace', 'Backspace', 'Backspace']);
		await edit('type letter in middle', 7, ['a']);
		// select all, delete
		await fresh(true);
		await page.keyboard.press('Control+a');
		await page.keyboard.press('Delete');
		await sent('select all Delete');
		await fresh(true);
		await page.keyboard.press('Control+a');
		await page.keyboard.press('Backspace');
		await sent('select all Backspace');
		// select one group and overtype
		await fresh(true);
		await at(1);
		for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowRight');
		await page.keyboard.type('444');
		console.log(field, 'overtype area code', await state());
		await sent('overtype selected area code');
		// backspace everything one at a time
		await fresh(true);
		for (let i = 0; i < 14; i++) await page.keyboard.press('Backspace');
		await sent('backspace x14');
		// tab through an empty field
		await fresh();
		await page.keyboard.press('Shift+Tab');
		await page.keyboard.press('Tab');
		await page.keyboard.press('Tab');
		console.log(field, 'tab through empty', await phone.inputValue().then(JSON.stringify));
		await sent('tab through empty');
	});
}
