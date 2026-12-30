import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { load } from '../../src/routes/(authenticated)/admin/finances/+page.server';
import { GET as exportCsv } from '../../src/routes/(authenticated)/admin/finances/export/+server';
import { load as paymentLoad } from '../../src/routes/(authenticated)/payment/+page.server';
import { load as layoutLoad } from '../../src/routes/(authenticated)/+layout.server';
import { POST as runJob } from '../../src/routes/api/jobs/daily/+server';
import { POST as previewPayment } from '../../src/routes/api/lease/[leaseId]/payments/preview/+server';
import { POST as recordPayment } from '../../src/routes/api/lease/[leaseId]/payments/+server';
import { POST as voidPayment } from '../../src/routes/api/lease/[leaseId]/payments/[paymentId]/void/+server';
import { POST as webhook } from '../../src/routes/api/stripe/webhook/+server';
import { handle } from '../../src/hooks.server';
import { lookUpStripeFee } from '$lib/server/stripeFees';
import type { FinanceReport } from '$lib/financeTypes';
import { call } from '../helpers/callHandler';
import { VALID_STRIPE_SIGNATURE, services } from '../helpers/services';
import { db, seedAdmin, seedLease, seedProperty, seedTenant } from '../helpers/seed';

const NOW = new Date('2026-12-10T16:00:00Z');
const RECORDED = 'leases/lease-1/recorded_invoices';

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.setSystemTime(NOW);
	vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	seedAdmin();
	seedTenant('t1');
	seedProperty('prop-1');
	seedLease('lease-1', { tenantIds: ['t1'], rent: 1000, startDate: '2026-12-01' });
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

const retrieve = services.stripe.invoices.retrieve;
const missing = () => Object.assign(new Error('No such invoice'), { code: 'resource_missing' });

const pay = (id = 'in_1', cents = 100000, metadata: Record<string, string> = {}) =>
	call(webhook, {
		rawBody: JSON.stringify({
			type: 'invoice.payment_succeeded',
			created: Math.floor(Date.now() / 1000),
			data: {
				object: {
					id,
					created: Math.floor(Date.now() / 1000),
					customer: 'cus_t1',
					metadata: {
						leaseID: 'lease-1',
						propertyID: 'prop-1',
						uid: 't1',
						paymentMethod: 'card',
						rentCents: String(cents),
						depositCents: '0',
						lateFeeCents: '0',
						feeCents: '3000',
						...metadata
					},
					lines: { data: [] }
				}
			}
		}),
		headers: { 'stripe-signature': VALID_STRIPE_SIGNATURE }
	});
const job = () =>
	call(runJob, {
		method: 'POST',
		headers: { authorization: 'Bearer jobs-secret-fixture' },
		body: {}
	});
const open = async (range = '', userID: string | null = 'admin-1') =>
	call(load, { userID, url: `http://localhost/admin/finances${range}` });
const download = (range = '', userID: string | null = 'admin-1') =>
	call(exportCsv, { userID, url: `http://localhost/admin/finances/export${range}` });
const reportOf = async (range = '') => (await open(range)).data.report as FinanceReport;

/** Makes one collection of lease-1 unreadable. */
function breakLease() {
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
	const real = db.collection.bind(db);
	vi.spyOn(db, 'collection').mockImplementation(((name: string) => {
		if (name === 'leases/lease-1/recorded_invoices') throw new Error('Firestore is down');
		return real(name);
	}) as typeof db.collection);
}

/** A lease that the daily job charges a late fee and emails about. */
const seedLateLease = () =>
	seedLease('late', {
		tenantIds: ['t1'],
		rent: 1000,
		startDate: '2026-12-01',
		lateFee: 75,
		graceDays: 5,
		lateFeesFrom: '2026-12-01'
	});
function expectRestOfRun() {
	expect(db.peek('leases/late/late_fees/2026-12')).toMatchObject({ amount: 75 });
	expect(services.sendEmail).toHaveBeenCalledWith(
		expect.objectContaining({ to: 't1@example.com' })
	);
}

describe('stripe-fees: looking up a fee', () => {
	it.each([
		['a card fee', { charge: { balance_transaction: { fee: 3017 } } }, 3017],
		[
			'paid outside Stripe after a failed charge',
			{ status: 'paid', paid_out_of_band: true, charge: { balance_transaction: null } },
			0
		],
		['paid without a charge', { status: 'paid', charge: null }, 0],
		[
			'no balance transaction yet',
			{ status: 'paid', charge: { balance_transaction: null } },
			'pending'
		],
		['not paid', { status: 'open', charge: null }, 'pending']
	])('%s', async (_name, invoice, fee) => {
		retrieve.mockResolvedValue(invoice);
		expect(await lookUpStripeFee('in_1')).toBe(fee);
		// The webhook waits for this, so it must give up quickly.
		expect(retrieve.mock.calls[0][2]).toEqual({ timeout: 5000, maxNetworkRetries: 0 });
	});

	it('an invoice Stripe does not have is unavailable; any other failure is thrown', async () => {
		retrieve.mockRejectedValueOnce(missing());
		expect(await lookUpStripeFee('in_1')).toBe('unavailable');
		retrieve.mockRejectedValueOnce(new Error('timeout'));
		await expect(lookUpStripeFee('in_1')).rejects.toThrow('timeout');
	});
});

describe('finance-report: a bank payment from before invoice ids were kept', () => {
	it('has its fee once the daily job has looked it up', async () => {
		const startedAt = '2026-12-02T06:07:39.737Z';
		db.seed('leases/lease-1/payment_history/2026', {
			December: { transactions: [{ amount: 1000, date: new Date(startedAt), fee: 5 }] }
		});
		db.seed(`${RECORDED}/in_1`, { recordedAt: new Date('2026-12-02T06:07:38Z') });
		db.seed('leases/lease-1/bank_payments/b1', {
			invoiceId: 'in_1',
			state: 'succeeded',
			createdAt: '2026-12-02T06:07:21.148Z',
			startedAt
		});
		expect((await reportOf()).total).toMatchObject({ unknownFees: 1, unavailableFees: 0 });
		retrieve.mockResolvedValue({ charge: { balance_transaction: { fee: 500 } } });
		expect((await job()).status).toBe(200);
		expect((await reportOf()).total).toMatchObject({
			stripeFeesCents: 500,
			unknownFees: 0,
			unavailableFees: 0
		});
	});
});

describe('stripe-fees: when a payment is recorded', () => {
	it('Scenario: Card payment', async () => {
		retrieve.mockResolvedValue({ charge: { balance_transaction: { fee: 3017 } } });
		expect((await pay()).status).toBe(200);
		expect(db.peek(`${RECORDED}/in_1`)).toMatchObject({ stripeFeeCents: 3017 });
		expect((await reportOf()).total).toMatchObject({
			rentCents: 100000,
			grossCents: 103000,
			netCents: 99983
		});
	});

	it('Scenario: Stripe unavailable', async () => {
		retrieve.mockRejectedValue(new Error('timeout'));
		expect((await pay()).status).toBe(200);
		expect(db.peek(`${RECORDED}/in_1`)).not.toHaveProperty('stripeFeeCents');
		expect((await reportOf()).total).toMatchObject({ rentCents: 100000, unknownFees: 1 });
	});

	it('Scenario: Redelivered event', async () => {
		await pay();
		retrieve.mockResolvedValue({ charge: { balance_transaction: { fee: 1 } } });
		expect((await pay()).status).toBe(200);
		expect(db.peek(`${RECORDED}/in_1`)).toMatchObject({ stripeFeeCents: 59 });
		expect((await reportOf()).total.rentCents).toBe(100000);
	});

	it('Scenario: Tenant payment history: no Stripe fee is in what a tenant gets', async () => {
		retrieve.mockResolvedValue({ charge: { balance_transaction: { fee: 31415 } } });
		await pay();
		const layout = await call(layoutLoad, { userID: 't1' });
		const result = await call(paymentLoad, { userID: 't1', parent: layout.data });
		expect(result.status).toBe(200);
		const sent = JSON.stringify(result.data);
		expect(sent).toContain('100000');
		expect(sent).not.toMatch(/stripeFee|31415|314\.15/);
	});
});

describe('stripe-fees: filled in by the daily job', () => {
	const seedPast = (count: number) => {
		for (let i = 0; i < count; i++) db.seed(`${RECORDED}/in_${i}`, { recordedAt: NOW });
	};
	const known = (count: number) =>
		Array.from({ length: count }, (_, i) => db.peek(`${RECORDED}/in_${i}`)).filter(
			(doc) => doc?.stripeFeeCents !== undefined
		).length;

	it('Scenario: Past payments', async () => {
		seedPast(12);
		expect((await job()).json).toMatchObject({ errors: 0 });
		expect(known(12)).toBe(12);
		retrieve.mockClear();
		await job();
		expect(retrieve).not.toHaveBeenCalled();
	});

	it('looks up at most 100 in a run', async () => {
		seedPast(103);
		await job();
		expect(known(103)).toBe(100);
		await job();
		expect(known(103)).toBe(103);
	});

	it('Scenario: Not available from Stripe yet', async () => {
		seedPast(1);
		retrieve.mockResolvedValueOnce({ status: 'paid', charge: { balance_transaction: null } });
		await job();
		expect(known(1)).toBe(0);
		await job();
		expect(known(1)).toBe(1);
	});

	it('Scenario: Unknown to Stripe', async () => {
		seedPast(1);
		retrieve.mockRejectedValue(missing());
		await job();
		expect(db.peek(`${RECORDED}/in_0`)).toMatchObject({ stripeFeeUnavailable: true });
		retrieve.mockClear();
		await job();
		expect(retrieve).not.toHaveBeenCalled();
		expect((await reportOf()).total.unknownFees).toBe(1);
	});

	it('Scenario: Stripe refuses the lookups: one warning, no error, and it stops asking', async () => {
		seedPast(12);
		seedLateLease();
		retrieve.mockRejectedValue(new Error('This key may not read charges'));
		const result = await job();
		expect(result.status).toBe(200);
		const [run] = (
			db.peek('_jobs/daily/runs/2026-12-10') as { runs: { errors: []; warnings: [] }[] }
		).runs;
		expect(run.errors).toEqual([]);
		expect(run.warnings).toEqual([
			'could not read what Stripe charged for 12 payments (check that the Stripe key can read invoices, charges and balance transactions)'
		]);
		expect(retrieve).toHaveBeenCalledTimes(5);
		expectRestOfRun();
	});

	it('gives up after 5 failures in a row, also across groups', async () => {
		seedPast(12);
		// Five in a row, three in the first group of lookups and two in the second.
		const failing = ['in_2', 'in_3', 'in_4', 'in_5', 'in_6'];
		retrieve.mockImplementation(async (id: string) => {
			if (failing.includes(id)) throw new Error('timeout');
			return { status: 'paid', charge: { balance_transaction: { fee: 59 } } };
		});
		await job();
		expect(retrieve).toHaveBeenCalledTimes(10);
		expect(known(12)).toBe(5);
	});

	it('Scenario: Slow Stripe: starts no lookup after 20 seconds and leaves the rest', async () => {
		seedPast(20);
		retrieve.mockImplementation(async () => {
			vi.setSystemTime(Date.now() + 2500);
			return { status: 'paid', charge: { balance_transaction: { fee: 59 } } };
		});
		expect((await job()).json).toMatchObject({ errors: 0, warnings: 0 });
		expect(known(20)).toBe(10);
	});

	it('Scenario: Another payment the next day: no second email until a week has passed', async () => {
		retrieve.mockRejectedValue(new Error('This key may not read charges'));
		const alerts = () =>
			vi
				.mocked(services.sendEmail)
				.mock.calls.filter(([email]) => JSON.stringify(email).includes('what Stripe charged'))
				.length;
		seedPast(12);
		await job();
		expect(alerts()).toBe(1);
		seedPast(13);
		vi.setSystemTime(new Date('2026-12-11T16:00:00Z'));
		await job();
		expect(alerts()).toBe(1);
		vi.setSystemTime(new Date('2026-12-17T16:00:00Z'));
		await job();
		expect(alerts()).toBe(2);
	});

	it('payments that never get a fee do not keep the others waiting', async () => {
		seedPast(8);
		const stuck = ['in_0', 'in_1', 'in_2', 'in_3', 'in_4'];
		retrieve.mockImplementation(async (id: string) => {
			if (stuck.includes(id)) throw new Error('timeout');
			return { status: 'paid', charge: { balance_transaction: { fee: 59 } } };
		});
		await job();
		expect(known(8)).toBe(0);
		vi.setSystemTime(new Date('2026-12-11T16:00:00Z'));
		await job();
		expect(known(8)).toBe(3);
	});
});

describe('billing-jobs: Monthly MRR snapshot', () => {
	it('Scenario: Unusable lease: nothing is saved and the error names it', async () => {
		seedLease('broken', { tenantIds: [], rent: 'x' as never, startDate: '2026-12-01' });
		expect((await job()).status).toBe(500);
		expect(db.peek('finance_snapshots/2026-12')).toBeUndefined();
		const [run] = (db.peek('_jobs/daily/runs/2026-12-10') as { runs: { errors: string[] }[] }).runs;
		expect(run.errors).toContain(
			"could not save this month's MRR: lease broken has no usable rent or start date"
		);
	});

	const snapshot = (month: string) => db.peek(`finance_snapshots/${month}`);
	const runAt = async (time: string) => {
		vi.setSystemTime(new Date(time));
		return job();
	};

	it('Scenarios: Month in progress, and Finished month', async () => {
		await runAt('2027-03-10T11:00:00Z');
		expect(snapshot('2027-03')).toMatchObject({ mrrCents: 100000, leases: 1 });
		seedLease('lease-2', { tenantIds: [], rent: 500, startDate: '2027-03-11' });
		await runAt('2027-03-11T11:00:00Z');
		expect(snapshot('2027-03')).toMatchObject({ mrrCents: 150000, leases: 2, day: '2027-03-11' });
		db.seed('leases/lease-2', { ...db.peek('leases/lease-2'), endDate: '2027-03-31' });
		await runAt('2027-04-01T11:00:00Z');
		expect(snapshot('2027-04')).toMatchObject({ mrrCents: 100000 });
		expect(snapshot('2027-03')).toMatchObject({ mrrCents: 150000 });
	});

	it('goes by the month in the business time zone', async () => {
		await runAt('2027-04-01T02:00:00Z');
		expect(snapshot('2027-03')).toMatchObject({ day: '2027-03-31' });
		expect(snapshot('2027-04')).toBeUndefined();
	});

	it.each([
		['Leases cannot be read', 'leases'],
		['Snapshot cannot be saved', 'finance_snapshots']
	])('Scenario: %s: the old one is kept and the run reports an error', async (_name, broken) => {
		db.seed('finance_snapshots/2026-12', { mrrCents: 7, leases: 1, day: '2026-12-09' });
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const real = db.collection.bind(db);
		vi.spyOn(db, 'collection').mockImplementation(((name: string) => {
			if (name === broken) {
				return {
					get: async () => Promise.reject(new Error('Firestore is down')),
					doc: () => ({ set: async () => Promise.reject(new Error('Firestore is down')) })
				};
			}
			return real(name);
		}) as unknown as typeof db.collection);
		if (broken === 'finance_snapshots') seedLateLease();
		expect((await job()).status).toBe(500);
		vi.mocked(db.collection).mockRestore();
		expect(snapshot('2026-12')).toMatchObject({ mrrCents: 7 });
		const [run] = (db.peek('_jobs/daily/runs/2026-12-10') as { runs: { errors: string[] }[] }).runs;
		expect(run.errors).toHaveLength(1);
		if (broken === 'finance_snapshots') expectRestOfRun();
	});
});

describe('finance-report: Finances access', () => {
	it('Scenario: Admin', async () => {
		expect((await open()).status).toBe(200);
		expect((await download()).status).toBe(200);
	});

	it('Scenario: Tenant: 401, and nothing is read', async () => {
		const read = vi.spyOn(db, 'collection');
		for (const result of [await open('', 't1'), await download('', 't1')]) {
			expect(result.status).toBe(401);
			expect(result.data ?? result.json).toBeUndefined();
		}
		expect(new Set(read.mock.calls.map(([name]) => name))).toEqual(new Set(['users']));
	});

	it.each(['/admin/finances', '/admin/finances/export'])(
		'Scenario: Signed out: %s',
		async (path) => {
			services.auth.verifySessionCookie.mockRejectedValue(new Error('no session'));
			const result = await call((event) => handle({ event, resolve: vi.fn() }), {
				url: `http://localhost${path}`
			});
			expect(result).toMatchObject({ status: 303, redirect: '/signin' });
			expect((await call(path.endsWith('export') ? exportCsv : load, {})).status).toBe(401);
		}
	);
});

describe('finance-report: page and CSV agree', () => {
	const csv = async (range: string) => {
		const response = (await exportCsv({
			locals: { userID: 'admin-1' },
			url: new URL(`http://localhost/admin/finances/export${range}`)
		} as never)) as Response;
		return { response, rows: (await response.text()).trimEnd().split('\r\n').slice(1) };
	};

	it('Scenario: Download', async () => {
		await pay();
		db.seed('finance_snapshots/2026-11', { mrrCents: 90000 });
		const { months } = await reportOf('?range=2026');
		const { response, rows } = await csv('?range=2026');
		expect(response.headers.get('content-disposition')).toBe(
			'attachment; filename="finances-2026.csv"'
		);
		expect(response.headers.get('cache-control')).toBe('private, no-store');
		expect(rows).toHaveLength(12);
		const cents = (value: string) => (value === '' ? null : Math.round(Number(value) * 100));
		expect(
			rows.map((row) => row.split(',')).map(([m, ...v]) => [m, ...v.slice(0, 8).map(cents), +v[8]])
		).toEqual(
			months.map((m) => [
				m.month,
				m.mrrCents,
				m.rentCents,
				m.lateFeesCents,
				m.depositsKeptCents,
				m.tenantFeesCents,
				m.grossCents,
				m.stripeFeesCents,
				m.netCents,
				m.unknownFees
			])
		);
	});

	it('Scenario: Download with an unreadable lease: the page warns, the CSV is refused', async () => {
		breakLease();
		expect((await reportOf()).unreadableLeases).toBe(1);
		const result = await download();
		expect(result.status).toBe(503);
		expect(result.error).toContain('1 lease could not be read');
	});

	it('Scenario: Bank payment settling next month', async () => {
		vi.setSystemTime(new Date('2027-01-30T16:00:00Z'));
		db.seed('leases/lease-1/bank_payments/bank00000001', {
			uid: 't1',
			amountCents: 100000,
			feeCents: 500,
			state: 'pending',
			createdAt: '2027-01-30T16:00:00.000Z',
			startedAt: '2027-01-30T16:00:00.000Z',
			startedDay: '2027-01-30'
		});
		expect((await reportOf()).total.grossCents).toBe(0);
		const settled = new Date('2027-02-03T16:00:00Z');
		vi.setSystemTime(settled);
		await pay('in_bank', 100000, {
			paymentMethod: 'bank',
			bankPaymentId: 'bank00000001',
			feeCents: '500'
		});
		const { months } = await reportOf();
		const collected = (key: string) => months.find((m) => m.month === key)!;
		expect(collected('2027-01')).toMatchObject({ rentCents: 100000, stripeFeesCents: 59 });
		expect(collected('2027-02')).toMatchObject({ grossCents: 0, stripeFeesCents: 0 });
	});

	it('Scenario: Voided check', async () => {
		const paymentId = 'payment0000000000000000000000001';
		const check = {
			amount: 400,
			receivedDate: '2026-12-04',
			method: 'check',
			checkNumber: '1042',
			payerUid: 't1',
			note: ''
		};
		const admin = { userID: 'admin-1', params: { leaseId: 'lease-1' } };
		const shown = await call(previewPayment, { ...admin, body: check });
		const recorded = await call(recordPayment, {
			...admin,
			body: { ...check, paymentId, expected: shown.json.split.token }
		});
		expect(recorded.status).toBe(200);
		expect((await reportOf()).total).toMatchObject({ rentCents: 40000, netCents: 40000 });
		const voided = await call(voidPayment, {
			userID: 'admin-1',
			params: { leaseId: 'lease-1', paymentId },
			body: { reason: 'Check returned' }
		});
		expect(voided.status).toBe(200);
		expect((await reportOf()).total.grossCents).toBe(0);
	});

	it('Scenario: Two tenants without a name: the email tells who owes', async () => {
		seedTenant('t1', { firstName: 'New', lastName: 'User' });
		expect((await reportOf()).outstanding[0].tenants).toEqual(['New User (t1@example.com)']);
	});

	it('names tenants and properties from their records', async () => {
		const report = await reportOf();
		expect(report.outstanding[0].tenants).toEqual(['Tom Tenant']);
		expect(report.properties[0].name).toBe('Maple Court');
	});
});
