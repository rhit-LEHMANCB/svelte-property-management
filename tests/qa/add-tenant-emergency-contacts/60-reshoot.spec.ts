import { expect, test } from '@playwright/test';
import * as q from './support';

test.describe.configure({ timeout: 200_000 });
test('design: users markers with real people masked', async ({ page }) => {
	await q.signInAs(page, 'admin');
	for (const [n, width, height] of [
		['desktop', 1280, 800],
		['phone', 390, 844]
	] as const) {
		await page.setViewportSize({ width, height });
		await q.go(page, '/admin/users');
		const masked = await page.evaluate(() => {
			let i = 0;
			// rows of the table (the phone layout restyles the same rows)
			for (const row of document.querySelectorAll('table tbody tr')) {
				const name = row.querySelector('strong');
				if (!name || /^(QA Admin|New User)$/.test(name.textContent!.trim())) continue;
				i++;
				name.textContent = `Masked person ${i}`;
				for (const img of row.querySelectorAll('img')) img.style.visibility = 'hidden';
				for (const e of row.querySelectorAll('button span, td')) {
					const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
					while (walk.nextNode()) {
						const t = walk.currentNode;
						if (/\d{3}\D+\d{3}\D*\d{4}/.test(t.textContent!)) t.textContent = '(***) ***-****';
						else if (/^\s*[A-Z]{1,2}\s*$/.test(t.textContent!)) t.textContent = '**';
					}
				}
			}
			return i;
		});
		console.log(n, 'masked rows', masked);
		await q.shot(page, `design-users-markers-${n}`);
	}
	// everyone else on the list: badge count by row, names not printed
	await page.setViewportSize({ width: 1280, height: 800 });
	await q.go(page, '/admin/users');
	const all: string[] = [];
	for (;;) {
		all.push(
			...(await page
				.locator('table tbody tr')
				.evaluateAll((r) =>
					r.map(
						(x) =>
							`${x.querySelectorAll('.badge-icon').length}:${[...x.querySelectorAll('button span span')].map((s) => s.textContent).join('+')}`
					)
				))
		);
		const next = page.getByRole('button', { name: 'Next' });
		if (!(await next.count()) || (await next.isDisabled())) break;
		await next.click();
		await page.waitForTimeout(500);
	}
	console.log('badges per row', JSON.stringify(all));
});
test('design: toast position, dashboard badge colours', async ({ page }) => {
	await q.signInAs(page, 'tenant');
	await q.go(page, '/profile');
	expect(await q.values(page)).toEqual(q.C1);
	await q.saveBtn(page).click();
	await q.toast(page).waitFor();
	await page.waitForTimeout(1500);
	await q.mask(page);
	await page.screenshot({ path: `${q.SHOTS}/probe-toast-position-desktop.png` });
	console.log(
		'toast box',
		JSON.stringify(await q.toast(page).boundingBox()),
		'save box',
		JSON.stringify(await q.saveBtn(page).boundingBox())
	);
	await q.go(page, '/');
	for (const label of ['Emergency contacts', 'Renters insurance']) {
		const b = page.locator(`section[aria-label="${label}"] .badge`);
		console.log(
			label,
			await b.innerText(),
			JSON.stringify(await q.colors(b)),
			await b.getAttribute('class')
		);
	}
});
