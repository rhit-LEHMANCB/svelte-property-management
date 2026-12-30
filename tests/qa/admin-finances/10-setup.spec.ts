import { test } from '@playwright/test';
import * as q from './support';

test('create qa properties and leases', async ({ page }) => {
	test.setTimeout(170_000);
	await q.signInAs(page, 'admin');
	await q.property(page, 'occ', 1500);
	await q.property(page, 'card', 1400);
	await q.property(page, 'vac', 1100);
	await q.lease(page, 'b', { prop: 'occ', rent: 600, start: '2026-12-01', tenant: 's1' });
	await q.lease(page, 'c', {
		prop: 'occ',
		rent: 600,
		start: '2026-12-30',
		end: '2026-12-31',
		tenant: 's2'
	});
	await q.lease(page, 'e', { prop: 'vac', rent: 900, start: '2027-01-01', tenant: 's3' });
	await q.lease(page, 'd', {
		prop: 'vac',
		rent: 1000,
		start: '2026-01-01',
		end: '2026-09-30',
		deposit: 1200,
		lateFee: 50,
		tenant: 's3'
	});
	await q.lease(page, 'f', { prop: 'card', rent: 1000, start: '2026-12-15', tenant: 's4' });
	await q.lease(page, 'a', {
		prop: 'card',
		rent: 1000,
		start: '2023-05-01',
		end: '2023-05-31',
		tenant: 'qa'
	});
	const f = await q.figures(page);
	q.remember('leases', f);
	const base = q.state().figs.base;
	console.log(JSON.stringify(f.tiles), JSON.stringify(base.tiles));
	console.log(
		f.owing.filter((r) => Object.values(q.state().leases).some((l) => r.at(-1)!.includes(l.lid)))
	);
	console.log(f.props.filter((r) => r[0].startsWith(q.tag())));
});
