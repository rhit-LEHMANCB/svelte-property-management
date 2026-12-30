import { test, type Page } from '@playwright/test';
import * as q from './support';

const read = async (page: Page, label: string) => {
	const f = await q.figures(page);
	q.remember(label, f);
	console.log(label, f.tiles.MRR, '|', f.tiles.Occupied, '|', f.tiles['Deposits held']);
	return f;
};

// The app refuses one tenant on two overlapping leases, so overlapping ones get their own sink.
// Only lease d gets payments: all the others can be deleted again.
test('create qa properties and leases', async ({ page }) => {
	test.setTimeout(560_000);
	await q.signInAs(page, 'admin');
	await q.property(page, 'occ', 1500);
	await q.property(page, 'two', 1400);
	await q.property(page, 'pay', 1100);
	await read(page, 's0-properties');
	const tenant = 's1';
	await q.lease(page, 'f1', { prop: 'two', rent: 1000, start: '2026-12-15', tenant });
	await read(page, 's1-prorated');
	await q.lease(page, 'f2', { prop: 'two', rent: 1500, start: '2026-12-01', tenant: 's2' });
	await read(page, 's2-second-current');
	await q.lease(page, 'e', { prop: 'pay', rent: 900, start: '2027-01-01', tenant: 's3' });
	await read(page, 's3-upcoming');
	await q.lease(page, 'b1', { prop: 'occ', rent: 600, start: '2026-12-01', tenant: 's4' });
	await q.lease(page, 'b2', {
		prop: 'occ',
		rent: 600,
		start: '2026-12-30',
		end: '2026-12-31',
		tenant: 's3'
	});
	await read(page, 's4-two-on-one');
	// Prorated December is $1,000.00 due 20 days ago; the $1,000 deposit is due in 5 days.
	await q.lease(page, 'o', {
		prop: 'occ',
		rent: 1409.09,
		start: '2026-12-10',
		end: '2026-12-31',
		deposit: 1000,
		depositDue: '2027-01-04',
		tenant: 's5'
	});
	await read(page, 's5-overdue');
	await q.lease(page, 'd', {
		prop: 'pay',
		rent: 1000,
		start: '2026-01-01',
		end: '2026-09-30',
		deposit: 1200,
		lateFee: 50,
		tenant
	});
	const f = await read(page, 's6-ended');
	console.log(f.owing.filter((r) => r[0].startsWith(q.tag())));
	console.log(f.props.filter((r) => r[0].startsWith(q.tag())));
});
