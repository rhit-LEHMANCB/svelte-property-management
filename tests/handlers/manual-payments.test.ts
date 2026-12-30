import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as previewPost } from '../../src/routes/api/lease/[leaseId]/payments/preview/+server';
import { POST as recordPost } from '../../src/routes/api/lease/[leaseId]/payments/+server';
import { POST as voidPost } from '../../src/routes/api/lease/[leaseId]/payments/[paymentId]/void/+server';
import { POST as waivePost } from '../../src/routes/api/lease/[leaseId]/late-fees/[month]/waive/+server';
import { DELETE as deleteLease } from '../../src/routes/api/lease/[leaseId]/+server';
import { DELETE as deleteProperty } from '../../src/routes/api/property/[propertyId]/+server';
import { POST as runJob } from '../../src/routes/api/jobs/daily/+server';
import { load as editLoad } from '../../src/routes/(authenticated)/admin/properties/[propertyId]/leases/[leaseId]/+page.server';
import { load as paymentsLoad } from '../../src/routes/(authenticated)/admin/properties/[propertyId]/leases/[leaseId]/payments/+page.server';
import { load as tenantLoad } from '../../src/routes/(authenticated)/payment/+page.server';
import { loadLeaseLedger } from '../../src/lib/server/balance';
import { loadTenantLeases } from '../../src/lib/server/leases';
import { tenantPaymentHistory } from '../../src/lib/server/paymentHistory';
import type { LeaseDoc } from '../../src/lib/server/leaseDates';
import type { AdminPayment, PaymentPreview, TenantPayment } from '../../src/lib/paymentTypes';
import { call } from '../helpers/callHandler';
import { services } from '../helpers/services';
import { db, seedAdmin, seedLease, seedProperty, seedTenant } from '../helpers/seed';

// manual-payments and payment-history: recording, voiding and listing payments made outside the app.

/** Noon in Indianapolis on `day`. */
const setNow = (day: string) => vi.setSystemTime(new Date(`${day}T17:00:00Z`));
const noon = (day: string) => new Date(`${day}T17:00:00Z`);

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['Date'] });
	setNow('2026-11-10');
	vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

/** lease-1: Alex and Sam, rent 1500 from November 2026, $75 late fee after 5 grace days. */
function setup(terms: Partial<LeaseDoc> = {}) {
	seedAdmin('admin-1', { firstName: 'Jordan', lastName: 'Lee' });
	seedTenant('alex', { firstName: 'Alex', lastName: 'Rivera' });
	seedTenant('sam', { firstName: 'Sam', lastName: 'Chen' });
	seedTenant('riley', { firstName: 'Riley', lastName: 'Park' });
	seedProperty('prop-1');
	seedLease('lease-1', {
		tenantIds: ['alex', 'sam'],
		rent: 1500,
		startDate: '2026-11-01',
		lateFee: 75,
		graceDays: 5,
		lateFeesFrom: '2026-11-01',
		...(terms as object)
	});
}
const chargeFee = (month = '2026-11', extra: Record<string, unknown> = {}) =>
	db.seed(`leases/lease-1/late_fees/${month}`, {
		amount: 75,
		paid: 0,
		chargedAt: `${month}-07T11:00:00.000Z`,
		chargedBy: 'daily-job',
		dueDate: `${month}-07`,
		...extra
	});

type Fields = Record<string, unknown>;
const ID = 'payment0000000000000000000000001';
const check: Fields = {
	amount: 1500,
	receivedDate: '2026-11-04',
	method: 'check',
	checkNumber: '1042',
	payerUid: 'alex',
	note: 'Dropped off at the office.'
};

const preview = async (fields: Fields, userID: string | null = 'admin-1', leaseId = 'lease-1') => {
	const result = await call(previewPost, { userID, params: { leaseId }, body: fields });
	return { ...result, json: result.json as PaymentPreview };
};
/** Sends a submission exactly as given. */
const send = (fields: Fields, userID: string | null = 'admin-1', leaseId = 'lease-1') =>
	call(recordPost, { userID, params: { leaseId }, body: { paymentId: ID, ...fields } });
/** Previews, then saves what was shown, as the form does. */
const record = async (fields: Fields, paymentId = ID) => {
	const shown = (await preview(fields)).json.split;
	return send({ ...fields, paymentId, expected: shown?.token });
};
const voidPayment = (
	body: Fields = { reason: 'Check returned' },
	paymentId = ID,
	userID: string | null = 'admin-1',
	leaseId = 'lease-1'
) => call(voidPost, { userID, params: { leaseId, paymentId }, body });

const ledger = () =>
	loadLeaseLedger('lease-1', db.peek('leases/lease-1') as unknown as LeaseDoc, new Date());
const owed = async () => (await ledger()).totalCents;
const manual = (id = ID) => db.peek(`leases/lease-1/manual_payments/${id}`);
const parts = (p: PaymentPreview) => p.split?.parts.map((x) => [x.label, x.cents]);
const emails = () => services.sendEmail.mock.calls.map(([message]) => message);
const runDaily = () =>
	call(runJob, {
		userID: null,
		method: 'POST',
		headers: { authorization: 'Bearer jobs-secret-fixture' },
		body: {}
	});

describe('manual-payments: Record a manual payment', () => {
	it('Scenario: Check for the full rent', async () => {
		setup();
		expect(await owed()).toBe(150000);
		const result = await record(check);
		expect(result).toMatchObject({ status: 200, json: { amountCents: 150000, emailFailures: [] } });
		expect(await owed()).toBe(0);
		expect(manual()).toMatchObject({
			amountCents: 150000,
			method: 'check',
			checkNumber: '1042',
			receivedDate: '2026-11-04',
			payerUid: 'alex',
			recordedBy: 'admin-1',
			applyTo: 'auto',
			allocation: {
				lateFees: [],
				depositCents: 0,
				rent: [{ month: '2026-11', cents: 150000 }],
				creditCents: 0
			},
			voidedAt: null
		});
		const [transaction] = (
			db.peek('leases/lease-1/payment_history/2026') as {
				November: { transactions: { date: { toDate(): Date } }[] };
			}
		).November.transactions;
		expect(transaction).toMatchObject({ amount: 1500, manualPaymentId: ID, payerUid: 'alex' });
		expect(transaction).not.toHaveProperty('fee');
		expect(transaction.date.toDate()).toEqual(noon('2026-11-04'));
	});

	it('Scenario: Autopay after a check: the daily run does not charge the tenant', async () => {
		setup();
		db.seed('leases/lease-1/autopay/alex', {
			paymentMethodId: 'pm_1',
			type: 'card',
			brand: 'visa',
			last4: '4242',
			amountCents: null,
			enrolledAt: '2026-10-01T00:00:00.000Z'
		});
		await record(check);
		expect((await runDaily()).status).toBe(200);
		expect(services.stripe.invoices.create).not.toHaveBeenCalled();
	});

	it('Scenario: Ended lease', async () => {
		setup({ rent: 400, startDate: '2026-09-01', endDate: '2026-09-30' });
		expect(await owed()).toBe(40000);
		await record({ amount: 400, receivedDate: '2026-11-10', method: 'cash' });
		expect(await owed()).toBe(0);
	});

	it('Scenario: Failure while saving: nothing is recorded', async () => {
		setup();
		const token = (await preview(check)).json.split!.token;
		vi.spyOn(db, 'batch').mockImplementation(() => {
			throw new Error('unavailable');
		});
		await expect(send({ ...check, expected: token })).rejects.toThrow('unavailable');
		expect(manual()).toBeUndefined();
		expect(await owed()).toBe(150000);
		expect(emails()).toHaveLength(0);
	});

	it('keeps what an entry from before transactions had paid', async () => {
		setup();
		db.seed('leases/lease-1/payment_history/2026', { November: { remainingBalance: 1000 } });
		await record({ ...check, amount: 1000 });
		expect(await owed()).toBe(0);
		await voidPayment();
		expect(await owed()).toBe(100000);
	});
});

describe('manual-payments: validation', () => {
	const errorsFor = async (fields: Fields) => {
		const result = await send({ ...check, ...fields, expected: 'x' });
		expect(result.status).toBe(400);
		expect(manual()).toBeUndefined();
		return result.json.errors;
	};

	it('Scenario: Bad amount', async () => {
		setup();
		for (const amount of [0, -5, 10.005, 1_000_000, '100', null, undefined]) {
			expect(Object.keys(await errorsFor({ amount }))).toEqual(['amount']);
		}
	});

	it('an amount that is too much is reported next to a bad date', async () => {
		setup({ deposit: { amount: 500, dueDate: '2026-11-01' } });
		const { errors, split } = (
			await preview({ ...check, amount: 600, applyTo: 'deposit', receivedDate: '2026-12-24' })
		).json;
		expect(errors).toEqual({
			amount: 'At most $500.00 is owed for the deposit.',
			receivedDate: 'The date cannot be in the future.'
		});
		expect(split).toBeNull();
		// Without a usable date nothing is split, even when the amount is fine.
		expect((await preview({ ...check, receivedDate: '' })).json.split).toBeNull();
	});

	it('Scenario: Future date, in the business time zone; and other bad dates', async () => {
		setup();
		// 2 a.m. UTC on the 11th is still the 10th in Indianapolis.
		vi.setSystemTime(new Date('2026-11-11T02:00:00Z'));
		expect(await errorsFor({ receivedDate: '2026-11-11' })).toEqual({
			receivedDate: 'The date cannot be in the future.'
		});
		for (const receivedDate of ['2026-02-30', '2025-10-31', 'yesterday', '', null]) {
			expect(Object.keys(await errorsFor({ receivedDate }))).toEqual(['receivedDate']);
		}
		expect((await preview({ ...check, receivedDate: '2025-11-01' })).json.errors).toEqual({});
		expect((await preview({ ...check, receivedDate: '2026-11-10' })).json.errors).toEqual({});
	});

	it('Scenario: Other without a description; and the text limits', async () => {
		setup();
		expect(await errorsFor({ method: 'other', methodDescription: '  ' })).toHaveProperty(
			'methodDescription'
		);
		expect(await errorsFor({ method: 'other', methodDescription: 'x'.repeat(61) })).toHaveProperty(
			'methodDescription'
		);
		expect(await errorsFor({ checkNumber: '1'.repeat(21) })).toHaveProperty('checkNumber');
		expect(await errorsFor({ note: 'x'.repeat(501) })).toHaveProperty('note');
		expect(await errorsFor({ method: 'card' })).toHaveProperty('method');
		expect(await errorsFor({ applyTo: 'utilities' })).toHaveProperty('applyTo');
	});

	it('Scenario: Payer not on the lease', async () => {
		setup();
		expect(await errorsFor({ payerUid: 'riley' })).toHaveProperty('payerUid');
	});

	it('a missing or malformed payment id is refused', async () => {
		setup();
		for (const paymentId of [undefined, 'short', 'a/b/c/d/e/f/g/h/i/j']) {
			expect((await send({ ...check, paymentId })).status).toBe(400);
		}
	});

	it('drops a check number typed before switching to cash', async () => {
		setup();
		await record({ ...check, method: 'cash' });
		expect(manual()).toMatchObject({ method: 'cash', checkNumber: null });
	});
});

describe('manual-payments: What a manual payment pays for', () => {
	const owesAll = () => {
		setup({ deposit: { amount: 500, dueDate: '2026-11-01' } });
		chargeFee();
	};
	// Received after the grace period, so no waiver is offered.
	const late = { receivedDate: '2026-11-09', method: 'cash' };

	it('Scenario: Automatic', async () => {
		owesAll();
		const fields = { ...late, amount: 600 };
		expect(parts((await preview(fields)).json)).toEqual([
			['Late fee for November 2026', 7500],
			['Security deposit', 50000],
			['Rent for November 2026', 2500]
		]);
		await record(fields);
		expect((await ledger()).owed).toEqual({
			lateFeesCents: 0,
			depositCents: 0,
			rentCents: 147500
		});
	});

	it('Scenario: Rent only', async () => {
		setup();
		chargeFee();
		await record({ ...late, amount: 1500, applyTo: 'rent' });
		expect((await ledger()).owed).toEqual({ lateFeesCents: 7500, depositCents: 0, rentCents: 0 });
	});

	it('late fees only and deposit only take nothing else', async () => {
		owesAll();
		await record({ ...late, amount: 75, applyTo: 'lateFees' });
		await record({ ...late, amount: 500, applyTo: 'deposit' }, 'payment0000000000000000000000002');
		expect((await ledger()).owed).toEqual({
			lateFeesCents: 0,
			depositCents: 0,
			rentCents: 150000
		});
	});

	it('Scenario: Too much for the deposit', async () => {
		owesAll();
		const fields = { ...late, amount: 600, applyTo: 'deposit' };
		expect((await preview(fields)).json).toMatchObject({
			errors: { amount: 'At most $500.00 is owed for the deposit.' },
			split: null
		});
		expect((await send({ ...fields, expected: 'x' })).status).toBe(400);
		expect((await preview({ ...late, amount: 80, applyTo: 'lateFees' })).json.errors.amount).toBe(
			'At most $75.00 is owed for late fees.'
		);
		expect(await owed()).toBe(207500);
	});

	it('Scenario: Paying ahead: the extra is credit', async () => {
		setup();
		const fields = { ...check, amount: 3000 };
		expect((await preview(fields)).json.split).toMatchObject({
			parts: [
				{ label: 'Rent for November 2026', cents: 150000 },
				{ label: 'Credit toward future rent', cents: 150000 }
			],
			owedAfterCents: 0
		});
		await record(fields);
		expect(await ledger()).toMatchObject({ totalCents: 0, creditCents: 150000 });
	});

	it('a payment on a lease that owes nothing yet is all credit', async () => {
		setup({ startDate: '2027-02-01' });
		const { json } = await preview(check);
		expect(parts(json)).toEqual([['Credit toward future rent', 150000]]);
		await record(check);
		expect((await ledger()).creditCents).toBe(150000);
	});
});

describe('manual-payments: Preview before saving', () => {
	it('answers with what is owed before anything is typed', async () => {
		setup();
		expect((await preview({})).json).toMatchObject({
			owedCents: 150000,
			dates: { min: '2025-11-01', max: '2026-11-10' },
			split: null
		});
	});

	it('Scenario: Balance changed meanwhile: 409 with the new split and nothing saved', async () => {
		setup();
		const token = (await preview(check)).json.split!.token;
		db.seed('leases/lease-1/payment_history/2026', {
			November: { transactions: [{ amount: 1000, date: noon('2026-11-10') }] }
		});
		const result = await send({ ...check, expected: token });
		expect(result.status).toBe(409);
		expect(parts(result.json.preview)).toEqual([
			['Rent for November 2026', 50000],
			['Credit toward future rent', 100000]
		]);
		expect(manual()).toBeUndefined();
		// What the 409 showed can be saved.
		const again = await send({ ...check, expected: result.json.preview.split.token });
		expect(again.status).toBe(200);
	});

	it('a missing token is refused, so nothing is saved unseen', async () => {
		setup();
		expect((await send(check)).status).toBe(409);
	});

	it('Scenario: Bank payment processing: the amount is reported and saving still works', async () => {
		setup();
		db.seed('leases/lease-1/bank_payments/bank00000001', {
			uid: 'sam',
			amountCents: 150000,
			feeCents: 500,
			state: 'pending',
			createdAt: '2026-11-09T15:00:00.000Z',
			startedDay: '2026-11-09'
		});
		db.seed('leases/lease-1/autopay_charges/2026-11-01_sam', {
			uid: 'sam',
			cycleKey: '2026-11-01',
			state: 'pending',
			attempts: 1,
			lastAttemptDay: '2026-11-09',
			claimedAt: '2026-11-09T11:00:00.000Z',
			amountCents: 2500,
			feeCents: 0
		});
		expect((await preview(check)).json.inFlight).toEqual({ bankCents: 150000, autopayCents: 2500 });
		expect((await record(check)).status).toBe(200);
	});
});

describe('manual-payments: lateness and waivers', () => {
	it('Scenario: Recorded after the grace period but before the fee: no fee is charged', async () => {
		setup();
		await record(check);
		await runDaily();
		expect(db.peek('leases/lease-1/late_fees/2026-11')).toBeUndefined();
	});

	it('Scenario: Received after the grace period: the fee applies as usual', async () => {
		setup();
		await record({ ...check, receivedDate: '2026-11-09' });
		await runDaily();
		expect(db.peek('leases/lease-1/late_fees/2026-11')).toMatchObject({ amount: 75 });
	});

	it('Scenario: Check received on time, recorded late', async () => {
		setup();
		chargeFee();
		const { json } = await preview(check);
		expect(json.split).toMatchObject({
			waivable: [{ label: 'Late fee for November 2026', cents: 7500 }],
			parts: [{ label: 'Rent for November 2026', cents: 150000 }],
			owedAfterCents: 0
		});
		await record(check);
		expect(await owed()).toBe(0);
		expect(db.peek('leases/lease-1/late_fees/2026-11')).toMatchObject({
			paid: 0,
			waivedBy: 'admin-1',
			waivedByPayment: ID
		});
		expect(manual()).toMatchObject({ waivedFees: [{ month: '2026-11', cents: 7500 }] });
	});

	it('Scenario: Box unticked', async () => {
		setup();
		chargeFee();
		const fields = { ...check, waiveFees: false };
		const { json } = await preview(fields);
		expect(json.split!.waivable).toHaveLength(1);
		expect(parts(json)).toEqual([
			['Late fee for November 2026', 7500],
			['Rent for November 2026', 142500]
		]);
		await record(fields);
		expect((await ledger()).owed).toMatchObject({ lateFeesCents: 0, rentCents: 7500 });
	});

	it('unticking after the split was shown is a different split', async () => {
		setup();
		chargeFee();
		const token = (await preview(check)).json.split!.token;
		expect((await send({ ...check, waiveFees: false, expected: token })).status).toBe(409);
	});

	it('Scenarios: Month already paid late by other money, and money needed by a later month', async () => {
		setup();
		chargeFee();
		db.seed('leases/lease-1/payment_history/2026', {
			November: {
				remainingBalance: 0,
				transactions: [{ amount: 1500, date: noon('2026-11-07'), invoiceId: 'in_late' }]
			}
		});
		const now = (await preview(check)).json.split!;
		expect(now.waivable).toEqual([{ label: 'Late fee for November 2026', cents: 7500 }]);
		expect(now.owedAfterCents).toBe(0);

		setNow('2026-12-02');
		const later = (await preview({ ...check, applyTo: 'rent' })).json;
		expect(parts(later)).toEqual([['Rent for December 2026', 150000]]);
		expect(later.split!.waivable).toEqual([]);
	});

	it('Scenario: Not enough to be on time; or received late; or not for rent: no offer', async () => {
		setup();
		chargeFee();
		const waivable = async (fields: Fields) =>
			(await preview({ ...check, ...fields })).json.split!.waivable;
		expect(await waivable({ amount: 1000 })).toEqual([]);
		expect(await waivable({ receivedDate: '2026-11-07' })).toEqual([]);
		expect(await waivable({ amount: 75, applyTo: 'lateFees' })).toEqual([]);
		// The last day of the grace period counts.
		expect(await waivable({ receivedDate: '2026-11-06' })).toHaveLength(1);
		expect(await waivable({ applyTo: 'rent' })).toHaveLength(1);
	});

	it('counts money that was already there on time, not money that came late', async () => {
		setup();
		chargeFee();
		const paidOn = (day: string) =>
			db.seed('leases/lease-1/payment_history/2026', {
				November: { transactions: [{ amount: 1000, date: noon(day) }] }
			});
		const offered = async () =>
			(await preview({ ...check, amount: 500 })).json.split!.waivable.length;
		paidOn('2026-11-02');
		expect(await offered()).toBe(1);
		paidOn('2026-11-08');
		expect(await offered()).toBe(0);
	});

	it('with several late months, waives only those the payment covers in time', async () => {
		setup({ startDate: '2026-10-01', lateFeesFrom: '2026-10-01' });
		chargeFee('2026-10');
		chargeFee('2026-11');
		// Received in October's grace period: both months were paid in time.
		const early = { ...check, amount: 3000, receivedDate: '2026-10-05' };
		expect((await preview(early)).json.split!.waivable).toHaveLength(2);
		// In time for November only, and October's fee is still owed and comes first, so November is
		// $75.00 short and keeps its fee too.
		expect((await preview({ ...early, receivedDate: '2026-11-04' })).json.split!.waivable).toEqual(
			[]
		);
		const enough = { ...early, amount: 3075, receivedDate: '2026-11-04' };
		expect((await preview(enough)).json.split!.waivable).toEqual([
			{ label: 'Late fee for November 2026', cents: 7500 }
		]);
		await record(enough);
		expect(await ledger()).toMatchObject({ totalCents: 0, creditCents: 0 });
	});
});

describe('manual-payments: A manual payment is recorded once', () => {
	it('Scenario: Double click or retry', async () => {
		setup();
		const expected = (await preview(check)).json.split!.token;
		const first = await send({ ...check, expected });
		const second = await send({ ...check, expected });
		expect([first.status, second.status]).toEqual([200, 200]);
		expect(second.json).toEqual({ amountCents: 150000, emailFailures: [] });
		expect(await ledger()).toMatchObject({ totalCents: 0, creditCents: 0 });
		expect(emails()).toHaveLength(2);
	});

	it('a retry with edited fields is refused, and says what was recorded', async () => {
		setup();
		await record(check);
		for (const edit of [
			{ amount: 1600 },
			{ note: 'Other' },
			{ payerUid: 'sam' },
			{ waiveFees: false }
		]) {
			const result = await record({ ...check, ...edit });
			expect(result.status).toBe(409);
			expect(result.error).toContain('already recorded a payment of $1,500.00');
		}
		expect(await ledger()).toMatchObject({ totalCents: 0, creditCents: 0 });
		expect(emails()).toHaveLength(2);
	});

	it('a retry that now asks to waive the late fee is refused, not reported as done', async () => {
		setup();
		chargeFee();
		await record({ ...check, waiveFees: false });
		expect((await record({ ...check, waiveFees: true })).status).toBe(409);
		expect((await record({ ...check, waiveFees: false })).status).toBe(200);
		expect(await owed()).toBe(7500);
	});

	it('two payments alike in everything are both kept', async () => {
		setup();
		const half = { ...check, amount: 750 };
		await record(half);
		await record(half, 'payment0000000000000000000000002');
		expect(await owed()).toBe(0);
	});
});

describe('manual-payments: Void a manual payment', () => {
	it('Scenario: Bounced check, with the fee it waived', async () => {
		setup();
		chargeFee();
		const before = db.peek('leases/lease-1/late_fees/2026-11');
		await record(check);
		expect((await voidPayment()).status).toBe(200);
		expect(await ledger()).toMatchObject({
			owed: { lateFeesCents: 7500, rentCents: 150000 },
			dueDate: '2026-11-01',
			creditCents: 0
		});
		expect(db.peek('leases/lease-1/late_fees/2026-11')).toEqual(before);
		expect(manual()).toMatchObject({ voidReason: 'Check returned', voidedBy: 'admin-1' });
	});

	it('Scenario: Fee waived separately stays waived', async () => {
		setup();
		chargeFee();
		await call(waivePost, {
			userID: 'admin-1',
			params: { leaseId: 'lease-1', month: '2026-11' }
		});
		await record(check);
		await voidPayment();
		expect((await ledger()).owed).toMatchObject({ lateFeesCents: 0, rentCents: 150000 });
	});

	it('a fee waived with a payment and then with "Waive" stays waived', async () => {
		setup();
		chargeFee();
		await record(check);
		await call(waivePost, {
			userID: 'admin-1',
			params: { leaseId: 'lease-1', month: '2026-11' }
		});
		expect(db.peek('leases/lease-1/late_fees/2026-11')).not.toHaveProperty('waivedByPayment');
		await voidPayment();
		expect((await ledger()).owed).toMatchObject({ lateFeesCents: 0, rentCents: 150000 });
	});

	it('Scenario: Prorated month: exactly what it was charged is owed again', async () => {
		// 15 of November's 30 days... and 17 of October's 31: 1500 * 17 / 31 = 822.58.
		setup({ startDate: '2026-10-15', endDate: '2026-10-31' });
		expect(await owed()).toBe(82258);
		await record({ ...check, amount: 822.58, receivedDate: '2026-10-15' });
		expect(await owed()).toBe(0);
		await voidPayment();
		expect(await ledger()).toMatchObject({ totalCents: 82258, creditCents: 0 });
	});

	it('Scenario: Other payments kept, and credit goes with the payment that made it', async () => {
		setup();
		db.seed('leases/lease-1/payment_history/2026', {
			November: {
				remainingBalance: 1000,
				transactions: [{ amount: 500, date: noon('2026-11-02'), invoiceId: 'in_1' }]
			}
		});
		await record({ ...check, amount: 1200 });
		expect((await ledger()).creditCents).toBe(20000);
		await voidPayment();
		expect(await ledger()).toMatchObject({ totalCents: 100000, creditCents: 0 });
		expect(db.peek('leases/lease-1/payment_history/2026')).toMatchObject({
			November: { remainingBalance: 1000, transactions: [{ invoiceId: 'in_1' }] }
		});
	});

	it('takes back its part of a late fee only', async () => {
		setup();
		chargeFee('2026-11', {
			paid: 25,
			transactions: [{ amount: 25, date: noon('2026-11-08'), invoiceId: 'in_1' }]
		});
		await record({ amount: 50, receivedDate: '2026-11-09', method: 'cash', applyTo: 'lateFees' });
		expect((await ledger()).owed.lateFeesCents).toBe(0);
		await voidPayment();
		expect((await ledger()).owed.lateFeesCents).toBe(5000);
	});

	it('Scenario: Deposit owed again', async () => {
		setup({ deposit: { amount: 500, dueDate: '2026-11-01' } });
		await record({ ...check, amount: 500, applyTo: 'deposit' });
		expect((await ledger()).deposit).toMatchObject({ owedCents: 0, heldCents: 50000 });
		await voidPayment();
		expect((await ledger()).deposit).toMatchObject({ owedCents: 50000, heldCents: 0 });
	});

	it('Scenario: After settlement: the deposit is to settle again', async () => {
		setup({ endDate: '2026-11-05', deposit: { amount: 1000, dueDate: '2026-11-01' } });
		const half = { ...check, amount: 500, applyTo: 'deposit' };
		await record(half);
		await record(half, 'payment0000000000000000000000002');
		db.seed('leases/lease-1/deposit/ledger', {
			...db.peek('leases/lease-1/deposit/ledger'),
			settlement: { returned: 1000, deductions: [], recordedAt: '', recordedBy: 'admin-1' }
		});
		expect((await ledger()).deposit).toMatchObject({ settled: true, toSettle: false });
		await voidPayment();
		expect((await ledger()).deposit).toMatchObject({ settled: false, toSettle: true });
	});

	it('Scenario: No reason; too long a reason', async () => {
		setup();
		await record(check);
		for (const reason of ['  ', undefined, 'x'.repeat(501)]) {
			const result = await voidPayment({ reason });
			expect(result.status).toBe(400);
			expect(result.json.errors.reason).toBeTruthy();
		}
		expect(await owed()).toBe(0);
	});

	it('Scenario: Already void', async () => {
		setup();
		await record(check);
		await voidPayment();
		const after = manual();
		expect((await voidPayment({ reason: 'Again' })).status).toBe(409);
		expect(manual()).toEqual(after);
	});
});

describe('manual-payments: emails', () => {
	it('Scenario: Receipt: one per tenant, without the private details', async () => {
		setup();
		chargeFee();
		await record(check);
		expect(emails().map((m) => m.to)).toEqual(['alex@example.com', 'sam@example.com']);
		const [{ subject, text, html }] = emails();
		expect(subject).toBe('Payment received');
		for (const expected of [
			'check payment of $1,500.00',
			'1 Main St, Terre Haute',
			'Your balance is now $0.00',
			'Date received: Nov 4, 2026',
			'Paid by: Alex Rivera',
			'Rent for November 2026: $1,500.00',
			'The $75.00 late fee for November 2026 was waived',
			'Lehman Family LLC'
		]) {
			expect(text).toContain(expected);
			expect(html).toContain(expected);
		}
		for (const secret of ['1042', 'Dropped off', 'Jordan']) {
			expect(text + html).not.toContain(secret);
		}
	});

	it('the void notice names the payment, reason and balance, and nothing private', async () => {
		setup();
		await record({ ...check, sendEmail: false });
		await voidPayment();
		expect(emails()).toHaveLength(2);
		const [{ subject, text, html }] = emails();
		expect(subject).toBe('Payment voided');
		expect(text).toContain('received Nov 4, 2026, was voided');
		expect(text).toContain('Reason: Check returned');
		expect(text).toContain('Your balance is now $1,500.00');
		expect(text + html).not.toMatch(/1042|Dropped off|Jordan/);
	});

	it('Scenario: Opted out', async () => {
		setup();
		await record({ ...check, sendEmail: false });
		await voidPayment({ reason: 'Wrong lease', sendEmail: false });
		expect(emails()).toHaveLength(0);
	});

	it('Scenario: Email fails: the payment stays and the tenant is named', async () => {
		setup();
		services.sendEmail.mockImplementation(async ({ to }: { to: string }) => {
			if (to.startsWith('sam')) throw new Error('bounced');
		});
		const result = await record(check);
		expect(result).toMatchObject({ status: 200, json: { emailFailures: ['Sam Chen'] } });
		expect(await owed()).toBe(0);
		expect((await voidPayment()).json).toEqual({ emailFailures: ['Sam Chen'] });
	});
});

describe('user-management: tell accounts apart for admins', () => {
	const unnamed = { firstName: 'New', lastName: 'User' };

	it('Scenario: Tenants do not see the email, admins do', async () => {
		setup();
		seedTenant('alex', unnamed);
		await record(check);

		const mine = await tenantPaymentHistory('lease-1');
		expect(mine[0].paidBy).toBe('New User');
		expect(JSON.stringify(mine)).not.toContain('alex@example.com');

		const admin = await call(paymentsLoad, {
			userID: 'admin-1',
			params: { propertyId: 'prop-1', leaseId: 'lease-1' }
		});
		expect(admin.data.payments[0].paidBy).toBe('New User (alex@example.com)');
	});

	it('Scenario: Tenants do not see the email: receipts to the others on the lease', async () => {
		setup();
		for (const [i, name] of [unnamed, { firstName: '', lastName: '' }].entries()) {
			seedTenant('alex', name);
			services.sendEmail.mockClear();
			await record({ ...check, amount: 10 }, `${ID.slice(1)}${i}`);
			const toSam = services.sendEmail.mock.calls
				.map(([email]) => email as { to: string; text: string; html: string })
				.filter((email) => email.to === 'sam@example.com');
			expect(toSam).toHaveLength(1);
			expect(toSam[0].text + toSam[0].html).not.toContain('alex@example.com');
		}
	});

	it('Scenario: Tenants of a lease who share a name are told apart, for admins only', async () => {
		setup();
		seedTenant('sam', { firstName: 'Alex', lastName: 'Rivera' });
		services.sendEmail.mockRejectedValue(new Error('bounced'));
		expect((await record(check)).json.emailFailures).toEqual([
			'Alex Rivera (alex@example.com)',
			'Alex Rivera (sam@example.com)'
		]);
		const admin = await call(paymentsLoad, {
			userID: 'admin-1',
			params: { propertyId: 'prop-1', leaseId: 'lease-1' }
		});
		expect(admin.data.payments[0].paidBy).toBe('Alex Rivera (alex@example.com)');
		expect((await tenantPaymentHistory('lease-1'))[0].paidBy).toBe('Alex Rivera');
	});

	it('Scenario: a receipt that could not be sent names the account', async () => {
		setup();
		seedTenant('alex', unnamed);
		services.sendEmail.mockRejectedValue(new Error('bounced'));
		expect((await record(check)).json.emailFailures).toEqual([
			'New User (alex@example.com)',
			'Sam Chen'
		]);
	});
});

describe('manual-payments: access', () => {
	it('Scenario: Tenant or signed out: 401 everywhere and nothing changes', async () => {
		setup();
		await record(check);
		const before = manual();
		for (const userID of ['alex', null]) {
			expect((await preview(check, userID)).status).toBe(401);
			expect((await send(check, userID)).status).toBe(401);
			expect((await voidPayment({ reason: 'x' }, ID, userID)).status).toBe(401);
		}
		expect(manual()).toEqual(before);
	});

	it('Scenario: Unknown lease or payment: 404', async () => {
		setup();
		expect((await preview(check, 'admin-1', 'nope')).status).toBe(404);
		expect((await send(check, 'admin-1', 'nope')).status).toBe(404);
		expect((await voidPayment({ reason: 'x' })).status).toBe(404);
		expect((await voidPayment({ reason: 'x' }, ID, 'admin-1', 'nope')).status).toBe(404);
	});
});

describe('leases and property-management: a voided payment still blocks deletion', () => {
	it('Scenario: Only a voided manual payment', async () => {
		setup();
		await record(check);
		await voidPayment();
		// Even with no other trace of money on the lease.
		db.remove('leases/lease-1/payment_history/2026');
		const params = { leaseId: 'lease-1', propertyId: 'prop-1' };
		expect((await call(deleteLease, { userID: 'admin-1', params })).status).toBe(409);
		expect((await call(deleteProperty, { userID: 'admin-1', params })).status).toBe(409);
		expect(db.peek('leases/lease-1')).toBeDefined();
		const page = await call(editLoad, { userID: 'admin-1', params });
		expect(page.data.lease.hasPayments).toBe(true);
	});
});

describe('payment-history: pages', () => {
	const params = { leaseId: 'lease-1', propertyId: 'prop-1' };
	const adminPage = async () =>
		(await call(paymentsLoad, { userID: 'admin-1', params })).data.payments as AdminPayment[];
	const tenantPage = async (uid: string, leaseIds = ['lease-1']) => {
		const result = await call(tenantLoad, {
			userID: uid,
			parent: {
				userLeases: leaseIds.map((id) => ({
					id,
					propertyId: 'prop-1',
					address: '1 Main St, Terre Haute',
					rent: 1500,
					startDate: '2026-11-01',
					endDate: null,
					status: 'current'
				}))
			}
		});
		return result.data as { histories: { payments: TenantPayment[] }[]; leases: unknown[] };
	};

	it('admins see everything about a manual payment and what voiding it would do', async () => {
		setup();
		chargeFee();
		await record(check);
		const [payment] = await adminPage();
		expect(payment).toEqual({
			day: '2026-11-04',
			method: 'Check #1042',
			amountCents: 150000,
			feeCents: 0,
			parts: [{ label: 'Rent for November 2026', cents: 150000 }],
			paidBy: 'Alex Rivera',
			waived: ['Late fee for November 2026'],
			note: 'Dropped off at the office.',
			recorded: { day: '2026-11-10', by: 'Jordan Lee' },
			voided: null,
			voidable: {
				id: ID,
				effect:
					'The payment stops counting but stays in the history. This lease will owe $1,575.00 again: rent for November 2026 ($1,500.00) and the late fee waived with this payment ($75.00).'
			}
		});
	});

	it('says what happens to credit when a payment made some', async () => {
		setup();
		await record({ ...check, amount: 1700 });
		expect((await adminPage())[0].voidable!.effect).toBe(
			'The payment stops counting but stays in the history. This lease will owe $1,500.00 again: rent for November 2026 ($1,500.00). Its credit goes down by $200.00.'
		);
	});

	it('gives only the amount once credit from the payment was used by a later month', async () => {
		setup();
		await record({ ...check, amount: 1700 });
		setNow('2026-12-02');
		expect(await owed()).toBe(130000);
		expect((await adminPage())[0].voidable!.effect).toBe(
			'The payment stops counting but stays in the history. This lease will owe $1,700.00 more.'
		);
		await voidPayment();
		expect(await owed()).toBe(300000);
	});

	it('a history that cannot be read leaves the rest of the payment page working', async () => {
		setup();
		db.seed('leases/lease-1/manual_payments/broken', { amountCents: 100 });
		const page = await tenantPage('alex');
		expect(page.histories).toMatchObject([{ leaseId: 'lease-1', payments: null }]);
		expect(page.leases).toMatchObject([{ balanceCents: 150000 }]);
	});

	it('Scenario: Cash receipt: both tenants see it, with exactly the allowed fields', async () => {
		setup();
		await record(check);
		await voidPayment();
		for (const uid of ['alex', 'sam']) {
			const page = await tenantPage(uid);
			expect(page.histories[0].payments).toEqual([
				{
					day: '2026-11-04',
					method: 'Check',
					amountCents: 150000,
					feeCents: 0,
					parts: [{ label: 'Rent for November 2026', cents: 150000 }],
					paidBy: 'Alex Rivera',
					voided: { day: '2026-11-10', reason: 'Check returned' }
				}
			]);
			expect(JSON.stringify(page)).not.toMatch(/1042|Dropped off|Jordan|admin-1/);
		}
	});

	it('Scenario: Former tenant: every lease the tenant is on, ended ones included, and no other', async () => {
		setup();
		// Alex: an ended lease of their own, lease-1, and a lease of Riley's they were never on.
		seedLease('lease-old', {
			tenantIds: ['alex'],
			rent: 900,
			startDate: '2025-01-01',
			endDate: '2025-12-31'
		});
		seedLease('lease-riley', { tenantIds: ['riley'], rent: 700, startDate: '2026-11-01' });
		const pay = async (leaseId: string, fields: Fields, paymentId: string) => {
			const shown = (await preview(fields, 'admin-1', leaseId)).json.split;
			const saved = await send(
				{ ...fields, paymentId, expected: shown?.token },
				'admin-1',
				leaseId
			);
			expect(saved.status).toBe(200);
		};
		const cash = { method: 'cash', receivedDate: '2026-11-04' };
		await pay('lease-1', { ...cash, amount: 1500, payerUid: 'alex' }, `${ID}a`);
		await pay('lease-old', { ...cash, amount: 900, payerUid: 'alex' }, `${ID}b`);
		await pay('lease-riley', { ...cash, amount: 700, payerUid: 'riley' }, `${ID}c`);

		const seenBy = async (uid: string) => {
			const userLeases = (await loadTenantLeases(uid)).map((l) => l.lease);
			const page = await call(tenantLoad, { userID: uid, parent: { userLeases } });
			const histories = page.data.histories as { leaseId: string; payments: TenantPayment[] }[];
			return Object.fromEntries(
				histories.map((h) => [h.leaseId, h.payments.map((p) => [p.amountCents, p.paidBy])])
			);
		};
		expect(await seenBy('alex')).toEqual({
			'lease-1': [[150000, 'Alex Rivera']],
			'lease-old': [[90000, 'Alex Rivera']]
		});
		expect(await seenBy('riley')).toEqual({ 'lease-riley': [[70000, 'Riley Park']] });

		// Alex moves out of lease-1: Sam still sees who paid.
		db.seed('leases/lease-1', { ...db.peek('leases/lease-1'), tenantIds: ['sam'] });
		expect(await seenBy('alex')).toEqual({ 'lease-old': [[90000, 'Alex Rivera']] });
		expect(await seenBy('sam')).toEqual({ 'lease-1': [[150000, 'Alex Rivera']] });
	});

	it('Scenario: Wrong property or unknown lease: 404; tenants are refused', async () => {
		setup();
		seedProperty('prop-2');
		const load = (p: object, userID = 'admin-1') =>
			call(paymentsLoad, { userID, params: { ...params, ...p } });
		expect((await load({ propertyId: 'prop-2' })).status).toBe(404);
		expect((await load({ leaseId: 'nope' })).status).toBe(404);
		expect((await load({}, 'alex')).status).toBe(401);
	});
});
