import { test } from '@playwright/test';
import * as q from './support';

test('baseline figures before any qa data', async ({ page }) => {
	test.setTimeout(240_000);
	await q.signInAs(page, 'admin');
	const f = await q.figures(page);
	q.remember('base', f);
	console.log(JSON.stringify(f));
	for (const r of f.ranges.slice(1)) {
		const y = await q.figures(page, r);
		q.remember(`base-${r}`, y);
		console.log(r, JSON.stringify(y.months['Total']), JSON.stringify(y.tiles), y.collected);
	}
	const c = await q.csv(page, '12m');
	console.log(c.status, c.headers['content-type'], c.headers['content-disposition'], '\n' + c.text);
});
