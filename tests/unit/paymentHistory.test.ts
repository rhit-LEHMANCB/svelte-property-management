import { describe, expect, it } from 'vitest';
import { buildHistory, toAdminPayment, toTenantPayment } from '../../src/lib/server/paymentHistory';
import type { LedgerRecords } from '../../src/lib/server/balance';
import { noonOf, type ManualPaymentDoc } from '../../src/lib/server/manualPayments';
import { dayOf } from '../../src/lib/server/billing';
import { inFlightNotice, listNames, shortDay } from '../../src/lib/paymentTypes';

// payment-history: putting a lease's payments back together from its records.

const at = (day: string, time = '17:00:00') => new Date(`${day}T${time}Z`);
const records = (partial: Partial<LedgerRecords>): LedgerRecords => ({
	histories: {},
	lateFees: {},
	deposit: undefined,
	...partial
});
const lease = { rent: 1500 };
const history = (partial: Partial<LedgerRecords>, manual: ManualPaymentDoc[] = []) =>
	buildHistory(
		records(partial),
		lease,
		manual.map((payment, i) => ({ id: `m${i}`, payment }))
	);
const nameOf = (uid: string) =>
	({ alex: 'Alex Rivera', admin: 'Jordan Lee' })[uid] as string | undefined;

const cash = (extra: Partial<ManualPaymentDoc> = {}): ManualPaymentDoc => ({
	amountCents: 150000,
	method: 'cash',
	checkNumber: null,
	methodDescription: null,
	receivedDate: '2026-11-03',
	payerUid: null,
	note: null,
	applyTo: 'auto',
	allocation: {
		lateFees: [],
		depositCents: 0,
		rent: [{ month: '2026-11', cents: 150000 }],
		creditCents: 0
	},
	waiveFees: true,
	waivedFees: [],
	recordedAt: '2026-11-03T18:00:00.000Z',
	recordedBy: 'admin',
	voidedAt: null,
	voidedBy: null,
	voidReason: null,
	...extra
});

describe('payment-history: buildHistory', () => {
	it('Scenario: One payment covering several things is one entry with its parts and fee', () => {
		const tags = { invoiceId: 'in_1', payerUid: 'alex', method: 'autopay-card' };
		const date = at('2026-12-01');
		const [entry, ...rest] = history({
			lateFees: {
				'2026-11': {
					amount: 75,
					paid: 75,
					transactions: [{ date, amount: 75, fee: 2.25, ...tags }]
				}
			},
			histories: {
				'2026': {
					November: { transactions: [{ date, amount: 100, ...tags }] },
					December: { transactions: [{ date, amount: 1500, ...tags }] }
				}
			}
		});
		expect(rest).toEqual([]);
		expect(toTenantPayment(entry, nameOf)).toEqual({
			day: '2026-12-01',
			method: 'Autopay (card)',
			amountCents: 167500,
			feeCents: 225,
			parts: [
				{ label: 'Late fee for November 2026', cents: 7500 },
				{ label: 'Rent for November 2026', cents: 10000 },
				{ label: 'Rent for December 2026', cents: 150000 }
			],
			paidBy: 'Alex Rivera',
			voided: null
		});
	});

	it('Scenario: Older card payment: parts with and without an invoice join by their time', () => {
		const date = at('2026-08-01');
		const [entry, ...rest] = history({
			deposit: { paid: 1500, transactions: [{ date, amount: 1500, invoiceId: 'in_1', fee: 90 }] },
			histories: { '2026': { August: { transactions: [{ date, amount: 1500 }] } } }
		});
		expect(rest).toEqual([]);
		expect(toTenantPayment(entry, nameOf)).toMatchObject({
			method: 'Online',
			paidBy: null,
			amountCents: 300000,
			feeCents: 9000,
			parts: [{ label: 'Security deposit' }, { label: 'Rent for August 2026' }]
		});
	});

	it('older parts for one month at the same moment are added up', () => {
		const date = at('2026-08-01');
		const entries = history({
			histories: {
				'2026': {
					August: {
						transactions: [
							{ date, amount: 500 },
							{ date, amount: 1000 }
						]
					}
				}
			}
		});
		expect(entries).toHaveLength(1);
		expect(entries[0]).toMatchObject({
			amountCents: 150000,
			parts: [{ label: 'Rent for August 2026', cents: 150000 }]
		});
	});

	it('two invoices at the same time stay apart', () => {
		const date = at('2026-11-01');
		const entries = history({
			histories: {
				'2026': {
					November: {
						transactions: [
							{ date, amount: 750, invoiceId: 'in_1' },
							{ date, amount: 750, invoiceId: 'in_2' }
						]
					}
				}
			}
		});
		expect(entries.map((e) => e.amountCents)).toEqual([75000, 75000]);
	});

	it('Scenario: No date: carried-over amounts come last, as their own entries', () => {
		const entries = history({
			lateFees: { '2026-09': { amount: 75, paid: 25 } },
			histories: {
				'2026': {
					September: { remainingBalance: 1000 },
					October: {
						transactions: [
							{ amount: 200, legacy: true },
							{ amount: 1300, date: at('2026-10-02') }
						]
					},
					November: { remainingBalance: 1500, transactions: [] }
				}
			}
		});
		expect(entries.map((e) => [e.day, e.amountCents, e.parts[0].label])).toEqual([
			['2026-10-02', 130000, 'Rent for October 2026'],
			[null, 2500, 'Late fee for September 2026'],
			[null, 50000, 'Rent for September 2026'],
			[null, 20000, 'Rent for October 2026']
		]);
	});

	it('Scenario: Mixed payments: newest first, manual ones listed once from their own record', () => {
		const entries = history(
			{
				histories: {
					'2026': {
						November: {
							transactions: [
								{ amount: 1500, date: at('2026-11-03'), manualPaymentId: 'm0' },
								{ amount: 10, date: at('2026-11-05'), invoiceId: 'in_1', method: 'card' }
							]
						}
					}
				}
			},
			[
				cash(),
				cash({
					receivedDate: '2026-11-09',
					voidedAt: '2026-11-10T03:00:00.000Z',
					voidReason: 'Typo'
				})
			]
		);
		const shown = entries.map((e) => toAdminPayment(e, nameOf, () => 'effect'));
		expect(shown.map((p) => [p.day, p.method, p.voidable?.id ?? null])).toEqual([
			['2026-11-09', 'Cash', null],
			['2026-11-05', 'Card', null],
			['2026-11-03', 'Cash', 'm0']
		]);
		// 3 a.m. UTC on the 10th is still the 9th for the business.
		expect(shown[0].voided).toEqual({ day: '2026-11-09', reason: 'Typo', by: 'A former admin' });
	});

	it('Scenario: Deleted account; and an other payment goes by its description', () => {
		const [entry] = history({}, [
			cash({ payerUid: 'gone', method: 'other', methodDescription: 'Money order' })
		]);
		expect(toTenantPayment(entry, nameOf)).toMatchObject({
			paidBy: 'A former tenant',
			method: 'Money order'
		});
	});
});

describe('manual-payments: stored day and wording', () => {
	it('a received day is stored as noon there, in summer and winter', () => {
		for (const day of ['2026-01-15', '2026-03-08', '2026-07-04', '2026-11-01']) {
			expect(dayOf(noonOf(day))).toBe(day);
		}
		expect(noonOf('2026-07-04').toISOString()).toBe('2026-07-04T16:00:00.000Z');
		expect(noonOf('2026-01-15').toISOString()).toBe('2026-01-15T17:00:00.000Z');
	});

	it('words the money on its way, names and days', () => {
		expect(inFlightNotice({ bankCents: 0, autopayCents: 0 })).toBeNull();
		expect(inFlightNotice({ bankCents: 150000, autopayCents: 0 })).toMatch(
			/^A bank payment of \$1,500\.00 is already being processed on this lease\./
		);
		expect(inFlightNotice({ bankCents: 0, autopayCents: 100 })).toMatch(/^An autopay payment/);
		expect(inFlightNotice({ bankCents: 100, autopayCents: 100 })).toMatch(
			/^Online payments of \$2\.00 are/
		);
		expect(['', 'A', 'A and B', 'A, B and C']).toEqual(
			[[], ['A'], ['A', 'B'], ['A', 'B', 'C']].map(listNames)
		);
		expect(shortDay('2026-12-04')).toBe('Dec 4, 2026');
	});
});
