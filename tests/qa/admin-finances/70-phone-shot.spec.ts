import { test } from '@playwright/test';
import * as q from './support';

// The full phone page with 10 rows per list was too large a file; 5 rows per list shows the same layout.
test('design phone, five rows per list', async ({ browser }) => {
	const ctx = await browser.newContext({
		viewport: { width: 390, height: 844 },
		hasTouch: true,
		isMobile: true
	});
	const page = await ctx.newPage();
	await q.signInAs(page, 'admin');
	await q.go(page, '/admin/finances');
	for (const n of ['Outstanding', 'Properties'])
		await q.section(page, n).getByLabel('Items per page').selectOption('5');
	await q.shot(page, 'design-finances-data-phone');
});
