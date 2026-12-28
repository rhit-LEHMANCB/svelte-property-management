import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { vi } from 'vitest';
import { POST as runJob } from '../../src/routes/api/jobs/daily/+server';
import { call } from '../helpers/callHandler';
import { services } from '../helpers/services';
import { db, seedAdmin, seedLease, seedProperty, seedTenant } from '../helpers/seed';

// billing-jobs: the daily job charges late fees and sends late-fee notices and due-date reminders.

/** `day` at 6:00 in Indianapolis (11:00 UTC in winter, 10:00 in summer; 11:00 is after 6:00 either way). */
const at = (day: string) => new Date(`${day}T11:00:00Z`);
const SECRET = { authorization: 'Bearer jobs-secret-fixture' };

const run = (headers: Record<string, string> = SECRET, userID: string | null = null) =>
	call(runJob, { userID, method: 'POST', headers, body: {} });

const setNow = (day: string) => vi.setSystemTime(at(day));

beforeEach(() => vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => vi.useRealTimers());

const ts = (day: string) => new Date(`${day}T17:00:00Z`);

/** lease-1: t1 and t2, rent 1500 from 2026-10-01, late fee 75 after 5 days; October paid, November short $500. */
function setup(terms: Record<string, unknown> = {}) {
	seedAdmin('admin-1');
	seedTenant('t1');
	seedTenant('t2');
	seedProperty('prop-1');
	seedLease('lease-1', {
		tenantIds: ['t1', 't2'],
		rent: 1500,
		startDate: '2026-10-01',
		lateFee: 75,
		graceDays: 5,
		lateFeesFrom: '2026-10-01',
		...terms
	});
	db.seed('leases/lease-1/payment_history/2026', {
		October: { remainingBalance: 0, transactions: [{ amount: 1500, date: ts('2026-10-01') }] },
		November: { remainingBalance: 500, transactions: [{ amount: 1000, date: ts('2026-11-02') }] }
	});
}

const emails = () =>
	services.sendEmail.mock.calls.map(([m]) => [m.to, m.subject] as [string, string]);

describe('billing-jobs: Daily run (POST /api/jobs/daily)', () => {
	it('Scenario: Scheduler with the secret: the job runs and summarizes what it did', async () => {
		setup();
		setNow('2026-11-07');
		const result = await run();
		expect(result.status).toBe(200);
		expect(result.json).toMatchObject({ date: '2026-11-07', feesCharged: 1, errors: 0 });
	});

	it('Scenario: Admin runs it on demand', async () => {
		setup();
		setNow('2026-11-07');
		const result = await run({}, 'admin-1');
		expect(result.status).toBe(200);
		expect(db.peek('leases/lease-1/late_fees/2026-11')).toMatchObject({ chargedBy: 'daily-job' });
	});

	it('Scenario: Anyone else: no secret, a wrong secret or a tenant gets 401 and nothing runs', async () => {
		setup();
		setNow('2026-11-07');
		expect((await run({})).status).toBe(401);
		expect((await run({ authorization: 'Bearer nope' })).status).toBe(401);
		expect((await run({ authorization: 'jobs-secret-fixture' })).status).toBe(401);
		expect((await run({}, 't1')).status).toBe(401);
		expect(db.peek('leases/lease-1/late_fees/2026-11')).toBeUndefined();
		expect(services.sendEmail).not.toHaveBeenCalled();
	});
});

describe('billing-jobs: One run at a time, safe to repeat', () => {
	it('Scenario: Overlapping calls: a held lock answers 409', async () => {
		setup();
		setNow('2026-11-07');
		db.seed('_jobs/daily', { lockedUntil: '2026-11-07T11:05:00.000Z' });
		expect((await run()).status).toBe(409);
		expect(db.peek('leases/lease-1/late_fees/2026-11')).toBeUndefined();
	});

	it('an expired lock is taken over, and the lock is released after the run', async () => {
		setup();
		setNow('2026-11-07');
		db.seed('_jobs/daily', { lockedUntil: '2026-11-07T10:00:00.000Z' });
		expect((await run()).status).toBe(200);
		expect(db.peek('_jobs/daily')).toMatchObject({ lockedUntil: null });
	});

	it("a run whose lock was taken over does not release the other run's lock", async () => {
		setup();
		setNow('2026-11-07');
		const realTransaction = db.runTransaction.bind(db);
		let taken = false;
		db.runTransaction = (async (fn: Parameters<typeof db.runTransaction>[0]) => {
			const result = await realTransaction(fn);
			if (!taken && result === true) {
				// Right after this run takes the lock, another run takes it over.
				taken = true;
				db.seed('_jobs/daily', { lockedUntil: '2026-11-07T11:20:00.000Z', lockedBy: 'other' });
			}
			return result;
		}) as typeof db.runTransaction;
		try {
			await run();
		} finally {
			db.runTransaction = realTransaction;
		}
		expect(db.peek('_jobs/daily')).toEqual({
			lockedUntil: '2026-11-07T11:20:00.000Z',
			lockedBy: 'other'
		});
	});

	it('Scenario: Run again the same day: no fee twice, no email twice', async () => {
		setup();
		setNow('2026-11-07');
		await run();
		const fee = db.peek('leases/lease-1/late_fees/2026-11');
		const sent = services.sendEmail.mock.calls.length;
		const again = await run();
		expect(again.json).toMatchObject({ feesCharged: 0, emailsSent: 0 });
		expect(db.peek('leases/lease-1/late_fees/2026-11')).toEqual(fee);
		expect(services.sendEmail.mock.calls.length).toBe(sent);
	});

	it('Scenario: Summary: the day record lists fees charged, emails sent and errors', async () => {
		setup();
		setNow('2026-11-07');
		await run();
		const record = db.peek('_jobs/daily/runs/2026-11-07') as { runs: Record<string, unknown>[] };
		expect(record.runs).toEqual([
			expect.objectContaining({
				date: '2026-11-07',
				runBy: 'scheduler',
				feesCharged: [{ leaseId: 'lease-1', month: '2026-11', amount: 75 }],
				emailsSent: [
					{ leaseId: 'lease-1', notice: 'late-fee-2026-11', to: 't1' },
					{ leaseId: 'lease-1', notice: 'late-fee-2026-11', to: 't2' }
				],
				errors: []
			})
		]);
	});
});

describe('lease-billing: Late fee charged once per late month (by the daily job)', () => {
	it('Scenario: Unpaid after grace: the 2026-11-07 run records a $75.00 fee due 2026-11-07', async () => {
		setup();
		setNow('2026-11-06');
		await run();
		expect(db.peek('leases/lease-1/late_fees/2026-11')).toBeUndefined();

		setNow('2026-11-07');
		await run();
		expect(db.peek('leases/lease-1/late_fees/2026-11')).toEqual({
			amount: 75,
			paid: 0,
			chargedAt: at('2026-11-07').toISOString(),
			chargedBy: 'daily-job',
			dueDate: '2026-11-07'
		});
	});

	it('Scenario: Missed run: a run on 2026-11-09 charges November with its due date 2026-11-07', async () => {
		setup();
		setNow('2026-11-09');
		await run();
		expect(db.peek('leases/lease-1/late_fees/2026-11')).toMatchObject({ dueDate: '2026-11-07' });
	});

	it('Scenario: Paid within grace: no fee', async () => {
		setup();
		db.seed('leases/lease-1/payment_history/2026', {
			October: { transactions: [{ amount: 1500, date: ts('2026-10-01') }] },
			November: { transactions: [{ amount: 1500, date: ts('2026-11-06') }] }
		});
		setNow('2026-11-07');
		await run();
		expect(db.peek('leases/lease-1/late_fees/2026-11')).toBeUndefined();
	});

	it('a lease with no late fee is never charged', async () => {
		setup({ lateFee: 0 });
		setNow('2026-11-07');
		await run();
		expect(db.peek('leases/lease-1/late_fees/2026-11')).toBeUndefined();
	});
});

describe('billing-jobs: Late-fee notice', () => {
	it('Scenario: Fee charged: each tenant gets one late-fee email for November', async () => {
		setup();
		setNow('2026-11-07');
		await run();
		expect(emails()).toEqual([
			['t1@example.com', 'Late fee added for November 2026'],
			['t2@example.com', 'Late fee added for November 2026']
		]);
		const [message] = services.sendEmail.mock.calls[0];
		expect(message.text).toContain('$75.00');
		expect(message.text).toContain('1 Main St, Terre Haute');
		// $500 rent plus the $75 fee.
		expect(message.text).toContain('Your balance is now $575.00');
		expect(message.text).toContain('/payment');
		expect(message.text).toContain('Lehman Family LLC');
		expect(db.peek('leases/lease-1/notices/late-fee-2026-11-t1')).toBeDefined();
	});

	it('Scenario: Email fails: recorded in the summary and sent on the next run; the fee stays charged once', async () => {
		setup();
		setNow('2026-11-07');
		services.sendEmail.mockImplementation(async (m: { to: string }) => {
			if (m.to === 't1@example.com') throw new Error('Email delivery failed: boom');
		});
		const first = await run();
		// Errors answer 500, so Cloud Scheduler retries.
		expect(first.status).toBe(500);
		expect(first.json).toMatchObject({ emailsSent: 1, errors: 1 });
		expect(db.peek('leases/lease-1/notices/late-fee-2026-11-t1')).toBeUndefined();

		services.sendEmail.mockReset().mockResolvedValue(undefined);
		setNow('2026-11-08');
		const second = await run();
		expect(second.json).toMatchObject({ feesCharged: 0, emailsSent: 1, errors: 0 });
		expect(emails()).toEqual([['t1@example.com', 'Late fee added for November 2026']]);
	});

	it('a waived fee is not announced', async () => {
		setup();
		db.seed('leases/lease-1/late_fees/2026-11', {
			amount: 75,
			paid: 0,
			chargedAt: at('2026-11-07').toISOString(),
			dueDate: '2026-11-07',
			waivedAt: '2026-11-07T12:00:00Z'
		});
		setNow('2026-11-08');
		await run();
		expect(emails().filter(([, s]) => s.startsWith('Late fee'))).toEqual([]);
	});
});

describe('billing-jobs: Due-date reminders', () => {
	/** A lease whose October is paid; November falls due 2026-11-01. */
	const paidOctober = () => {
		setup();
		db.seed('leases/lease-1/payment_history/2026', {
			October: { transactions: [{ amount: 1500, date: ts('2026-10-01') }] }
		});
	};

	it('Scenario: Seven days before: each tenant gets one reminder for November', async () => {
		paidOctober();
		setNow('2026-10-24');
		await run();
		expect(emails()).toEqual([]);
		setNow('2026-10-25');
		await run();
		expect(emails()).toEqual([
			['t1@example.com', 'Rent for November 2026 is due on November 1, 2026'],
			['t2@example.com', 'Rent for November 2026 is due on November 1, 2026']
		]);
		expect(services.sendEmail.mock.calls[0][0].text).toContain('$1,500.00 is still to be paid');
		await run();
		expect(services.sendEmail).toHaveBeenCalledTimes(2);
	});

	it('Scenario: On the due day: a due-today reminder', async () => {
		paidOctober();
		setNow('2026-11-01');
		await run();
		expect(emails()).toEqual([
			['t1@example.com', 'Rent for November 2026 is due today'],
			['t2@example.com', 'Rent for November 2026 is due today']
		]);
	});

	it('Scenario: Already paid: no reminder', async () => {
		paidOctober();
		db.seed('leases/lease-1/payment_history/2026', {
			October: { transactions: [{ amount: 1500, date: ts('2026-10-01') }] },
			November: { transactions: [{ amount: 1500, date: ts('2026-10-20') }] }
		});
		setNow('2026-10-25');
		await run();
		setNow('2026-11-01');
		await run();
		expect(emails()).toEqual([]);
	});

	it('Scenario: Deposit due: a reminder 7 days before', async () => {
		paidOctober();
		db.seed('leases/lease-1/payment_history/2026', {
			October: { transactions: [{ amount: 1500, date: ts('2026-10-01') }] },
			November: { transactions: [{ amount: 1500, date: ts('2026-10-20') }] }
		});
		db.seed('leases/lease-1', {
			...(db.peek('leases/lease-1') as object),
			deposit: { amount: 1000, dueDate: '2026-11-15' }
		});
		setNow('2026-11-08');
		await run();
		expect(emails()).toEqual([
			['t1@example.com', 'Security deposit is due on November 15, 2026'],
			['t2@example.com', 'Security deposit is due on November 15, 2026']
		]);
	});

	/** A lease starting 2026-11-15: prorated November ($800.00) and a $1,000 deposit, both due that day. */
	const startsNov15 = () => {
		setup({ startDate: '2026-11-15', deposit: { amount: 1000, dueDate: '2026-11-15' } });
		db.seed('leases/lease-1/payment_history/2026', {});
	};

	it('Scenario: Rent and deposit on the same day: one email per tenant listing both', async () => {
		startsNov15();
		setNow('2026-11-08');
		const result = await run();
		expect(emails()).toEqual([
			['t1@example.com', 'Payments due on November 15, 2026'],
			['t2@example.com', 'Payments due on November 15, 2026']
		]);
		const text = services.sendEmail.mock.calls[0][0].text;
		expect(text).toContain('- Rent for November 2026: $800.00, due on November 15, 2026');
		expect(text).toContain('- Security deposit: $1,000.00, due on November 15, 2026');
		expect(text).toContain('$1,800.00 is still to be paid in total');
		// Each reminder keeps its own sent record.
		for (const id of ['rent-7d-2026-11-t1', 'deposit-7d-2026-11-15-t1', 'rent-7d-2026-11-t2']) {
			expect(db.peek(`leases/lease-1/notices/${id}`)).toMatchObject({ sentAt: expect.any(String) });
		}
		expect(result.json).toMatchObject({ errors: 0 });
		const record = db.peek('_jobs/daily/runs/2026-11-08') as {
			runs: { emailsSent: { notice: string }[] }[];
		};
		expect(record.runs[0].emailsSent.map((e) => e.notice)).toEqual([
			'rent-7d-2026-11+deposit-7d-2026-11-15',
			'rent-7d-2026-11+deposit-7d-2026-11-15'
		]);
		await run();
		expect(services.sendEmail).toHaveBeenCalledTimes(2);
	});

	it('Scenario: Late fee on a reminder day: the notice and the reminder are separate emails', async () => {
		// November is short $500 and late on 2026-11-07, the day the deposit is 7 days from due.
		setup({ deposit: { amount: 1000, dueDate: '2026-11-14' } });
		setNow('2026-11-07');
		await run();
		expect(emails()).toEqual([
			['t1@example.com', 'Late fee added for November 2026'],
			['t1@example.com', 'Security deposit is due on November 14, 2026'],
			['t2@example.com', 'Late fee added for November 2026'],
			['t2@example.com', 'Security deposit is due on November 14, 2026']
		]);
	});

	it('a reminder already sent is left out of the combined email', async () => {
		startsNov15();
		db.seed('leases/lease-1/notices/rent-7d-2026-11-t1', {
			notice: 'rent-7d-2026-11',
			uid: 't1',
			claimedAt: '2026-11-08T11:00:00.000Z',
			sentAt: '2026-11-08T11:00:01.000Z'
		});
		setNow('2026-11-08');
		await run();
		expect(emails()).toEqual([
			['t1@example.com', 'Security deposit is due on November 15, 2026'],
			['t2@example.com', 'Payments due on November 15, 2026']
		]);
	});

	it('a reminder another run is still sending is left out; a stale one is included', async () => {
		startsNov15();
		// t1's deposit was claimed a moment ago by another run; t2's rent claim is from a run that died.
		db.seed('leases/lease-1/notices/deposit-7d-2026-11-15-t1', {
			notice: 'deposit-7d-2026-11-15',
			uid: 't1',
			claimedAt: '2026-11-08T11:00:00.000Z'
		});
		db.seed('leases/lease-1/notices/rent-7d-2026-11-t2', {
			notice: 'rent-7d-2026-11',
			uid: 't2',
			claimedAt: '2026-11-08T10:00:00.000Z'
		});
		setNow('2026-11-08');
		await run();
		expect(emails()).toEqual([
			['t1@example.com', 'Rent for November 2026 is due on November 15, 2026'],
			['t2@example.com', 'Payments due on November 15, 2026']
		]);
		expect(db.peek('leases/lease-1/notices/deposit-7d-2026-11-15-t1')).not.toHaveProperty('sentAt');
		expect(db.peek('leases/lease-1/notices/rent-7d-2026-11-t2')).toMatchObject({
			sentAt: expect.any(String)
		});
	});

	it('a failed combined email releases every reminder in it', async () => {
		startsNov15();
		services.sendEmail.mockImplementation(async (m: { to: string }) => {
			if (m.to === 't1@example.com') throw new Error('Email delivery failed: boom');
		});
		setNow('2026-11-08');
		const result = await run();
		expect(result.status).toBe(500);
		expect(db.peek('leases/lease-1/notices/rent-7d-2026-11-t1')).toBeUndefined();
		expect(db.peek('leases/lease-1/notices/deposit-7d-2026-11-15-t1')).toBeUndefined();
		expect(db.peek('leases/lease-1/notices/deposit-7d-2026-11-15-t2')).toMatchObject({
			sentAt: expect.any(String)
		});
		const record = db.peek('_jobs/daily/runs/2026-11-08') as { runs: { errors: string[] }[] };
		expect(record.runs[0].errors).toEqual([
			'lease lease-1: rent-7d-2026-11+deposit-7d-2026-11-15 to t1: Email delivery failed: boom'
		]);
	});

	it('Scenario: Ended lease: no reminders, even for an amount due that day', async () => {
		// The lease ended 2026-10-31 and its unpaid deposit is due 2026-11-08, the run day.
		setup({
			startDate: '2026-10-01',
			endDate: '2026-10-31',
			deposit: { amount: 1000, dueDate: '2026-11-08' }
		});
		setNow('2026-11-08');
		await run();
		expect(emails().filter(([, s]) => !s.startsWith('Late fee'))).toEqual([]);

		// The same deposit on a lease that has not ended is reminded, so the check above matters.
		db.reset();
		services.sendEmail.mockClear();
		setup({ startDate: '2026-10-01', deposit: { amount: 1000, dueDate: '2026-11-08' } });
		await run();
		expect(emails()).toContainEqual(['t1@example.com', 'Security deposit is due today']);
	});

	it('a reminder for a day with no run is not sent later', async () => {
		paidOctober();
		setNow('2026-10-26');
		await run();
		setNow('2026-11-02');
		await run();
		expect(emails()).toEqual([]);
	});

	it('a claim never sent (its run died) is sent once it is older than the lock', async () => {
		paidOctober();
		db.seed('leases/lease-1/notices/rent-7d-2026-11-t1', {
			notice: 'rent-7d-2026-11',
			uid: 't1',
			claimedAt: '2026-10-25T10:00:00.000Z'
		});
		setNow('2026-10-25');
		await run();
		expect(emails()).toHaveLength(2);
		expect(db.peek('leases/lease-1/notices/rent-7d-2026-11-t1')).toMatchObject({
			sentAt: expect.any(String)
		});
	});

	it('a tenant with no email address is a warning, not an error', async () => {
		paidOctober();
		db.seed('users/t2', { firstName: 'No', lastName: 'Email', permissions: 'user' });
		setNow('2026-10-25');
		const result = await run();
		expect(result.status).toBe(200);
		expect(result.json).toMatchObject({ errors: 0, warnings: 1 });
		expect(emails()).toEqual([
			['t1@example.com', 'Rent for November 2026 is due on November 1, 2026'],
			['admin-1@example.com', 'Daily billing job: 1 problem needs attention']
		]);
		const record = db.peek('_jobs/daily/runs/2026-10-25') as { runs: { warnings: string[] }[] };
		expect(record.runs[0].warnings).toEqual(['lease lease-1: tenant t2 has no email address']);
	});

	it('a lease deleted after its fees were charged gets no emails', async () => {
		setup();
		setNow('2026-11-07');
		const realTransaction = db.runTransaction.bind(db);
		db.runTransaction = (async (fn: Parameters<typeof db.runTransaction>[0]) => {
			const result = await realTransaction(fn);
			// An admin deletes the lease right after the job's charge transaction for it.
			if (result && typeof result === 'object' && 'charged' in result) {
				await db.doc('leases/lease-1').delete();
			}
			return result;
		}) as typeof db.runTransaction;
		try {
			await run();
		} finally {
			db.runTransaction = realTransaction;
		}
		expect(services.sendEmail).not.toHaveBeenCalled();
	});

	it('a notice another run already claimed is not sent again', async () => {
		paidOctober();
		db.seed('leases/lease-1/notices/rent-7d-2026-11-t1', {
			notice: 'rent-7d-2026-11',
			uid: 't1',
			claimedAt: '2026-10-25T11:00:00.000Z'
		});
		setNow('2026-10-25');
		await run();
		expect(emails()).toEqual([
			['t2@example.com', 'Rent for November 2026 is due on November 1, 2026']
		]);
	});
});

describe('billing-jobs: Problems reach the admins', () => {
	const PROBLEM = 'Daily billing job: 1 problem needs attention';
	const alerts = () => services.sendEmail.mock.calls.map(([m]) => m).filter(isAlert);
	const isAlert = (m: { subject: string }) => m.subject.startsWith('Daily billing job:');

	/** t2 has no email address, so a run with something to send t2 warns. The late fee makes one. */
	function warned() {
		setup();
		db.seed('users/t2', { firstName: 'No', lastName: 'Email', permissions: 'user' });
	}

	it('Scenario: Warning: every admin is emailed, and it is logged', async () => {
		warned();
		seedAdmin('admin-2');
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
		setNow('2026-11-07');
		await run();
		expect(alerts().map((m) => [m.to, m.subject])).toEqual([
			['admin-1@example.com', PROBLEM],
			['admin-2@example.com', PROBLEM]
		]);
		expect(alerts()[0].text).toContain('lease lease-1: tenant t2 has no email address');
		expect(warn).toHaveBeenCalledWith(expect.stringContaining('tenant t2 has no email address'));
		const { runs } = db.peek('_jobs/daily/runs/2026-11-07') as {
			runs: { problemsEmailed: number }[];
		};
		expect(runs[0].problemsEmailed).toBe(1);
		warn.mockRestore();
	});

	it('Scenario: Same warning again: emailed once a week', async () => {
		warned();
		for (const day of ['07', '08', '13']) {
			setNow(`2026-11-${day}`);
			await run();
		}
		expect(alerts()).toHaveLength(1);
		setNow('2026-11-14');
		await run();
		expect(alerts()).toHaveLength(2);
	});

	it('Scenario: Error: emailed once a day, however often the scheduler retries', async () => {
		setup();
		services.sendEmail.mockImplementation(async (m) => {
			if (m.to === 't1@example.com') throw new Error('provider down');
		});
		setNow('2026-11-07');
		expect((await run()).status).toBe(500);
		expect((await run()).status).toBe(500);
		expect(alerts()).toHaveLength(1);
		setNow('2026-11-08');
		await run();
		expect(alerts()).toHaveLength(2);
	});

	it('Scenario: Report cannot be sent: the run is unaffected and the next run reports it', async () => {
		warned();
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		services.sendEmail.mockImplementation(async (m) => {
			if (isAlert(m)) throw new Error('provider down');
		});
		setNow('2026-11-07');
		expect((await run()).status).toBe(200);
		services.sendEmail.mockReset();
		services.sendEmail.mockResolvedValue(undefined);
		setNow('2026-11-08');
		await run();
		expect(alerts()).toHaveLength(1);
		error.mockRestore();
	});

	it('Scenario: Report cannot be sent: only the admin whose email failed is tried again', async () => {
		warned();
		seedAdmin('admin-2');
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		services.sendEmail.mockImplementation(async (m) => {
			if (m.to === 'admin-1@example.com') throw new Error('bounced');
		});
		setNow('2026-11-07');
		await run();
		services.sendEmail.mockReset();
		services.sendEmail.mockResolvedValue(undefined);
		setNow('2026-11-08');
		await run();
		expect(alerts().map((m) => m.to)).toEqual(['admin-1@example.com']);
		error.mockRestore();
	});

	it('Scenario: Report cannot be sent: a problem gone by the next run is still reported, once', async () => {
		setup();
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		services.sendEmail.mockRejectedValue(new Error('provider down'));
		setNow('2026-11-07');
		expect((await run()).status).toBe(500);
		services.sendEmail.mockReset();
		services.sendEmail.mockResolvedValue(undefined);
		setNow('2026-11-08');
		expect(await run()).toMatchObject({ status: 200, json: { errors: 0, warnings: 0 } });
		expect(alerts()).toHaveLength(1);
		expect(alerts()[0].text).toContain('provider down (from the run on 2026-11-07)');
		setNow('2026-11-09');
		await run();
		expect(alerts()).toHaveLength(1);
		error.mockRestore();
	});

	it('Scenario: No admin to email: the problem is kept for the first run that finds one', async () => {
		warned();
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const admin = db.peek('users/admin-1') as Record<string, unknown>;
		db.seed('users/admin-1', { ...admin, email: '' });
		setNow('2026-11-07');
		await run();
		setNow('2026-11-08');
		await run();
		expect(alerts()).toEqual([]);
		db.seed('users/admin-1', admin);
		db.seed('users/t2', { firstName: 'Has', email: 't2@example.com', permissions: 'user' });
		setNow('2026-11-09');
		await run();
		expect(alerts()).toHaveLength(1);
		expect(alerts()[0].text.match(/tenant t2 has no email address/g)).toHaveLength(1);
		error.mockRestore();
	});

	it('Scenario: Same warning again: a failed admin lookup in between does not repeat it', async () => {
		warned();
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const admin = db.peek('users/admin-1') as Record<string, unknown>;
		setNow('2026-11-07');
		await run();
		db.seed('users/admin-1', { ...admin, email: '' });
		setNow('2026-11-08');
		await run();
		db.seed('users/admin-1', admin);
		setNow('2026-11-09');
		await run();
		expect(alerts()).toHaveLength(1);
		error.mockRestore();
	});

	it('Scenario: No admin to email: a problem that came up again is sent as of its last day', async () => {
		setup();
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const admin = db.peek('users/admin-1') as Record<string, unknown>;
		const collection = db.collection.bind(db);
		const failOn = async (day: string) => {
			const spy = vi.spyOn(db, 'collection').mockImplementation(((name: string) => {
				if (name === 'leases') throw new Error('unavailable');
				return collection(name);
			}) as typeof db.collection);
			setNow(day);
			await run();
			spy.mockRestore();
		};
		await failOn('2026-11-07');
		expect(alerts()).toHaveLength(1);
		db.seed('users/admin-1', { ...admin, email: '' });
		await failOn('2026-11-07');
		await failOn('2026-11-09');
		db.seed('users/admin-1', admin);
		setNow('2026-11-10');
		await run();
		expect(alerts()).toHaveLength(2);
		expect(alerts()[1].text).toContain('(from the run on 2026-11-09)');
		error.mockRestore();
	});

	it('Scenario: Whole run fails: the admins are emailed and the response is 500', async () => {
		setup();
		const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const collection = db.collection.bind(db);
		const spy = vi.spyOn(db, 'collection').mockImplementation(((name: string) => {
			if (name === 'leases') throw new Error('unavailable');
			return collection(name);
		}) as typeof db.collection);
		setNow('2026-11-07');
		const result = await run();
		spy.mockRestore();
		error.mockRestore();
		expect(result).toMatchObject({ status: 500, json: { leases: 0, errors: 1 } });
		expect(alerts()).toHaveLength(1);
		expect(alerts()[0].text).toContain('could not read the leases: unavailable');
	});

	it('Scenario: Nothing wrong: no email', async () => {
		setup();
		setNow('2026-11-07');
		await run();
		expect(alerts()).toEqual([]);
	});
});
