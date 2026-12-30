import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	buildFinanceReport,
	financeCsv,
	monthsOfRange,
	mrrOf,
	rangesOn,
	type FinanceInput,
	type FinanceLease
} from '$lib/server/finances';
import type { LeaseDoc } from '$lib/server/leaseDates';
import { MONTH_NAMES } from '$lib/server/payments';

// finance-report: what each figure on the finances page means.

/** 11:00 in Indianapolis. */
const at = (day: string) => new Date(`${day}T16:00:00Z`);
const NOW = at('2026-12-30');

const lease = (extra: Partial<LeaseDoc> = {}): LeaseDoc => ({
	propertyId: 'p1',
	tenantIds: ['t1'],
	rent: 1000,
	startDate: '2026-01-01',
	endDate: null,
	document: null,
	...extra
});

type Rent = { month: string; amount: number; on?: string | null; [tag: string]: unknown };

/** A lease with these rent transactions; `on` is the day it was paid, null for no date. */
function entry(
	extra: Partial<Omit<FinanceLease, 'lease'>> & { lease?: Partial<LeaseDoc>; rent?: Rent[] } = {}
): FinanceLease {
	const histories: Record<string, Record<string, { transactions: object[] }>> = {};
	for (const { month, amount, on, ...tags } of extra.rent ?? []) {
		const [year, number] = month.split('-');
		const months = (histories[year] ??= {});
		const found = (months[MONTH_NAMES[Number(number) - 1]] ??= { transactions: [] });
		found.transactions.push({
			amount,
			...(on !== null && { date: at(on ?? `${month}-01`) }),
			...tags
		});
	}
	return {
		id: extra.id ?? 'l1',
		lease: lease(extra.lease),
		records: { histories, lateFees: {}, deposit: undefined, ...extra.records },
		invoices: extra.invoices ?? {},
		bankPayments: extra.bankPayments ?? []
	};
}

const report = (leases: FinanceLease[], extra: Partial<FinanceInput> = {}) =>
	buildFinanceReport({
		leases,
		properties: [{ id: 'p1', name: 'Maple Court', rentCents: 110000 }],
		snapshots: {},
		now: NOW,
		...extra
	});
const month = (r: ReturnType<typeof report>, key: string) => r.months.find((m) => m.month === key)!;

afterEach(() => vi.restoreAllMocks());

describe('Monthly recurring revenue', () => {
	it('Scenario: Current and upcoming leases', () => {
		expect(
			mrrOf(
				[lease(), lease({ rent: 1500 }), lease({ rent: 900, startDate: '2027-01-01' })],
				'2026-12-30'
			)
		).toEqual({ cents: 250000, leases: 2 });
	});

	it('Scenario: Prorated month', () => {
		expect(mrrOf([lease({ startDate: '2026-12-15' })], '2026-12-30').cents).toBe(100000);
	});

	it('Scenario: Two leases on one property', () => {
		expect(mrrOf([lease({ rent: 600 }), lease({ rent: 600 })], '2026-12-30').cents).toBe(120000);
	});

	it('counts a lease through its last day', () => {
		const ending = [lease({ endDate: '2026-12-30' })];
		expect(mrrOf(ending, '2026-12-30').cents).toBe(100000);
		expect(mrrOf(ending, '2026-12-31').cents).toBe(0);
	});

	it('refuses a lease without a usable rent rather than giving a wrong sum', () => {
		expect(() => mrrOf([lease({ rent: undefined })], '2026-12-30')).toThrow();
	});
});

describe('MRR history', () => {
	it('Scenario: Change since last month', () => {
		const r = report([entry({ lease: { rent: 2500 } })], {
			snapshots: { '2026-10': { mrrCents: 220000 }, '2026-11': { mrrCents: 230000 } }
		});
		expect(r.mrr).toEqual({
			cents: 250000,
			leases: 1,
			changeCents: 20000,
			historyFrom: '2026-10'
		});
		expect(r.months.slice(-4).map((m) => m.mrrCents)).toEqual([null, 220000, 230000, 250000]);
	});

	it('Scenario: Before the first snapshot', () => {
		const r = report([entry()]);
		expect(r.mrr).toMatchObject({ changeCents: null, historyFrom: null });
		expect(month(r, '2026-12').mrrCents).toBe(100000);
		expect(month(r, '2026-11').mrrCents).toBeNull();
	});

	it("uses today's MRR for this month even when a snapshot says otherwise", () => {
		const r = report([entry()], { snapshots: { '2026-12': { mrrCents: 1 } } });
		expect(month(r, '2026-12').mrrCents).toBe(100000);
	});
});

describe('Collected by month', () => {
	it('Scenario: Paid in a later month', () => {
		const paid = entry({ rent: [{ month: '2026-12', amount: 1000, on: '2027-01-03' }] });
		const r = report([paid], { now: at('2027-01-10') });
		expect(month(r, '2027-01').rentCents).toBe(100000);
		expect(month(r, '2026-12').rentCents).toBe(0);
	});

	it('goes by the business day, not the UTC day', () => {
		const paid = entry({ rent: [{ month: '2026-11', amount: 1000 }] });
		// 23:30 on November 30 in Indianapolis.
		paid.records.histories['2026']!.November!.transactions![0].date = new Date(
			'2026-12-01T04:30:00Z'
		);
		expect(month(report([paid]), '2026-11').rentCents).toBe(100000);
	});

	it('Scenario: One payment covering several things', () => {
		const date = at('2026-05-10');
		const r = report([
			entry({
				records: {
					histories: {
						'2026': { May: { transactions: [{ amount: 1100, date, invoiceId: 'in_1' }] } }
					},
					lateFees: {
						'2026-05': {
							amount: 50,
							paid: 50,
							transactions: [{ amount: 50, date, fee: 34.5, invoiceId: 'in_1' }]
						}
					},
					deposit: undefined
				},
				invoices: { in_1: { recordedAt: date, stripeFeeCents: 3465 } }
			})
		]);
		expect(month(r, '2026-05')).toMatchObject({
			rentCents: 110000,
			lateFeesCents: 5000,
			tenantFeesCents: 3450,
			grossCents: 118450,
			stripeFeesCents: 3465,
			netCents: 114985,
			knownFees: 1,
			unknownFees: 0
		});
	});

	it('money paid ahead counts as rent when it came in', () => {
		const r = report([entry({ rent: [{ month: '2027-03', amount: 1000, on: '2026-12-02' }] })]);
		expect(month(r, '2026-12').rentCents).toBe(100000);
	});
});

describe('Deposits are not income', () => {
	const withDeposit = (paid: number, recordedAt = '2026-09-15T12:00:00.000Z') =>
		entry({
			lease: { endDate: '2026-08-31', deposit: { amount: 1200, dueDate: '2026-03-01' } },
			records: {
				histories: {},
				lateFees: {},
				deposit: {
					paid,
					transactions: [
						{ amount: 1200, date: at('2026-03-02'), fee: 36, invoiceId: 'in_d', method: 'card' }
					],
					settlement: {
						returned: 1000,
						deductions: [{ amount: 200, reason: 'Paint' }],
						recordedAt,
						recordedBy: 'a'
					}
				}
			},
			invoices: { in_d: { recordedAt: at('2026-03-02'), stripeFeeCents: 3614 } }
		});

	it('Scenario: Partly kept', () => {
		const r = report([withDeposit(1200)]);
		// The tenant paid the transaction fee and Stripe took its own; the deposit itself is not income.
		expect(month(r, '2026-03')).toMatchObject({
			depositsKeptCents: 0,
			grossCents: 3600,
			netCents: -14
		});
		expect(month(r, '2026-09')).toMatchObject({ depositsKeptCents: 20000, grossCents: 20000 });
		expect(r.deposits).toEqual({ heldCents: 0, leases: 0 });
	});

	it('dates the settlement by the business day', () => {
		const r = report([withDeposit(1200, '2026-10-01T02:00:00.000Z')]);
		expect(month(r, '2026-09').depositsKeptCents).toBe(20000);
	});

	it('a settlement that no longer matches what was paid keeps nothing', () => {
		const r = report([withDeposit(700)]);
		expect(r.total.depositsKeptCents).toBe(0);
		expect(r.deposits).toEqual({ heldCents: 70000, leases: 1 });
	});
});

/** A card payment of $1,000 with a $30 transaction fee. */
const card = (id: string, invoice: object = {}, on = '2026-12-02') =>
	entry({
		rent: [{ month: '2026-12', amount: 1000, on, fee: 30, invoiceId: id }],
		invoices: { [id]: { recordedAt: at(on), ...invoice } }
	});

describe('Gross, net and unknown fees', () => {
	it('Scenario: Card payment', () => {
		expect(month(report([card('in_1', { stripeFeeCents: 3017 })]), '2026-12')).toMatchObject({
			grossCents: 103000,
			stripeFeesCents: 3017,
			netCents: 99983,
			unknownFees: 0
		});
	});

	it('Scenario: Check', () => {
		const r = report([
			entry({ rent: [{ month: '2026-12', amount: 1000, manualPaymentId: 'm1', method: 'check' }] })
		]);
		expect(month(r, '2026-12')).toMatchObject({
			grossCents: 100000,
			netCents: 100000,
			unknownFees: 0,
			knownFees: 0
		});
	});

	it('Scenario: Two unknown', () => {
		const r = report([card('in_1'), { ...card('in_2', { stripeFeeUnavailable: true }), id: 'l2' }]);
		expect(r.total).toMatchObject({
			unknownFees: 2,
			unavailableFees: 1,
			stripeFeesCents: 0,
			netCents: 206000
		});
	});

	it('counts an online payment that no invoice was recorded for as unknown, once', () => {
		const old = { ...card('in_1'), invoices: {} };
		expect(report([old]).total).toMatchObject({ unknownFees: 1, unavailableFees: 1 });
		const older = entry({
			rent: [
				{ month: '2026-11', amount: 500, on: '2026-12-02' },
				{ month: '2026-12', amount: 500, on: '2026-12-02' }
			]
		});
		expect(report([older]).total).toMatchObject({ unknownFees: 1, unavailableFees: 1 });
	});

	it('matches a payment without an invoice id to its invoice by time', () => {
		const r = report([
			entry({
				rent: [{ month: '2026-12', amount: 1000, on: '2026-12-02' }],
				invoices: { in_1: { recordedAt: at('2026-12-02'), stripeFeeCents: 500 } }
			})
		]);
		expect(r.total).toMatchObject({ unknownFees: 0, knownFees: 1, stripeFeesCents: 500 });
	});

	describe('Scenario: Bank payment from before invoice ids were kept', () => {
		// Dated when the tenant paid, a moment after Stripe's invoice, and with no invoice id.
		const paidAt = '2026-10-17T06:07:39.737Z';
		const old = (invoice: object, bankPayments: FinanceLease['bankPayments']) =>
			entry({
				rent: [{ month: '2026-10', amount: 800, date: new Date(paidAt), fee: 5 }],
				invoices: { in_1: { recordedAt: new Date('2026-10-17T06:07:38Z'), ...invoice } },
				bankPayments
			});
		const createdAt = '2026-10-17T06:07:21.148Z';

		it('has the fee of its invoice, and nothing says it is not available', () => {
			const r = report([
				old({ stripeFeeCents: 500 }, [{ invoiceId: 'in_1', startedAt: paidAt, createdAt }])
			]);
			expect(r.total).toMatchObject({
				grossCents: 80500,
				stripeFeesCents: 500,
				netCents: 80000,
				knownFees: 1,
				unknownFees: 0,
				unavailableFees: 0
			});
		});

		it('is counted once while its fee is not known', () => {
			const r = report([old({}, [{ invoiceId: 'in_1', startedAt: paidAt, createdAt }])]);
			expect(r.total).toMatchObject({ unknownFees: 1, unavailableFees: 0 });
		});

		it('is found by when it was created if it was recorded before its start was known', () => {
			const r = report([
				old({ stripeFeeCents: 500 }, [
					{ invoiceId: 'in_1', startedAt: '2026-10-17T06:07:50Z', createdAt: paidAt }
				])
			]);
			expect(r.total).toMatchObject({ knownFees: 1, unknownFees: 0, unavailableFees: 0 });
		});

		it('is not matched to an invoice by a time that is not its own', () => {
			const r = report([
				old({ stripeFeeCents: 500 }, [{ invoiceId: 'in_1', startedAt: createdAt, createdAt }])
			]);
			expect(r.total).toMatchObject({ knownFees: 1, unknownFees: 1, unavailableFees: 1 });
		});
	});

	it('gives each older bank payment the fee of its own invoice', () => {
		// Each settled in the month after it was paid, so only its own record leads to its month.
		const paid = { in_1: '2026-08-31T15:00:00.500Z', in_2: '2026-10-31T15:00:00.500Z' };
		const r = report([
			entry({
				rent: [
					{ month: '2026-08', amount: 500, date: new Date(paid.in_1) },
					{ month: '2026-10', amount: 600, date: new Date(paid.in_2) }
				],
				invoices: {
					in_1: { recordedAt: at('2026-09-03'), stripeFeeCents: 400 },
					in_2: { recordedAt: at('2026-11-03'), stripeFeeCents: 480 }
				},
				bankPayments: [
					{ invoiceId: 'in_2', startedAt: paid.in_2, createdAt: paid.in_2 },
					{ invoiceId: 'in_1', startedAt: paid.in_1, createdAt: paid.in_1 }
				]
			})
		]);
		expect(
			['2026-08', '2026-09', '2026-10', '2026-11'].map((m) => month(r, m).stripeFeesCents)
		).toEqual([400, 0, 480, 0]);
		expect(r.total).toMatchObject({ knownFees: 2, unknownFees: 0 });
	});

	it('puts a fee in the month of its payment, not of its invoice', () => {
		// A bank payment is dated when the tenant paid; its invoice is made when it settles.
		const bank = card('in_1', { stripeFeeCents: 500 }, '2026-10-30');
		bank.invoices.in_1.recordedAt = at('2026-11-03');
		const r = report([bank]);
		expect(month(r, '2026-10').stripeFeesCents).toBe(500);
		expect(month(r, '2026-11').stripeFeesCents).toBe(0);
	});
});

describe('Undated amounts are disclosed', () => {
	it('Scenario: Carried-over payment', () => {
		const r = report([
			entry({ rent: [{ month: '2026-02', amount: 800, on: null, legacy: true }] })
		]);
		expect(r.undatedCents).toBe(80000);
		expect(r.total).toMatchObject({ grossCents: 0, unknownFees: 0 });
	});

	it('a month known only by what remains of it is undated too', () => {
		const old = entry();
		old.records.histories = { '2026': { January: { remainingBalance: 200 } } };
		expect(report([old]).undatedCents).toBe(80000);
	});
});

describe('Selectable range', () => {
	it('Scenario: Default', () => {
		const months = report([]).months.map((m) => m.month);
		expect([months.length, months[0], months.at(-1)]).toEqual([12, '2026-01', '2026-12']);
	});

	it('crosses the year, and this year has one month in January', () => {
		expect(monthsOfRange('12m', '2027-01-05')[0]).toBe('2026-02');
		expect(monthsOfRange('2027', '2027-01-05')).toEqual(['2027-01']);
	});

	it('Scenario: Earlier year', () => {
		const leases = [
			entry({
				lease: { startDate: '2025-01-01' },
				rent: [{ month: '2025-03', amount: 1000 }]
			})
		];
		const r = report(leases, { range: '2025' });
		expect(r.ranges).toEqual(['12m', '2026', '2025']);
		expect([r.months[0].month, r.months.length]).toEqual(['2025-01', 12]);
		expect(r.total.grossCents).toBe(100000);
		const now = report(leases);
		expect([r.mrr.cents, r.owedCents]).toEqual([now.mrr.cents, now.owedCents]);
	});

	it.each(['2019', '2027', 'all', '', null])('Scenario: Unknown range %s', (range) => {
		expect(report([entry()], { range }).range).toBe('12m');
	});

	it('offers earlier years newest first, without gaps filled in', () => {
		expect(rangesOn('2026-12-30', ['2023-01', '2025-04', '2026-01'])).toEqual([
			'12m',
			'2026',
			'2025',
			'2023'
		]);
	});
});

describe('Outstanding balances', () => {
	it('Scenario: Overdue and upcoming', () => {
		// December was due 20 days ago... on a lease that started then; January is payable already.
		const r = report([entry({ lease: { startDate: '2026-12-07', rent: 3100 } })], {
			now: at('2026-12-27')
		});
		expect(r.outstanding).toEqual([
			{
				leaseId: 'l1',
				propertyId: 'p1',
				property: 'Maple Court',
				tenants: ['A former tenant'],
				owedCents: 250000 + 310000,
				overdueCents: 250000,
				oldestDueDate: '2026-12-07',
				daysOverdue: 20
			}
		]);
		expect([r.owedCents, r.overdueCents]).toEqual([560000, 250000]);
	});

	it('Scenario: Due today', () => {
		const r = report([entry({ lease: { startDate: '2026-12-20' } })], { now: at('2026-12-20') });
		expect(r.outstanding[0]).toMatchObject({ overdueCents: 0, daysOverdue: 0 });
		expect(r.outstanding[0].owedCents).toBeGreaterThan(0);
	});

	it('Scenario: Nothing owed', () => {
		const r = report([entry({ lease: { startDate: '2027-06-01' } })]);
		expect([r.outstanding, r.owedCents]).toEqual([[], 0]);
	});

	it('lists ended leases, and the most overdue first', () => {
		const r = report([
			entry({ id: 'new', lease: { startDate: '2026-12-10' } }),
			entry({ id: 'old', lease: { startDate: '2026-02-01', endDate: '2026-03-31' } })
		]);
		expect(r.outstanding.map((o) => o.leaseId)).toEqual(['old', 'new']);
	});
});

describe('Per-property breakdown', () => {
	const properties = [
		{ id: 'p1', name: 'Maple Court', rentCents: 110000 },
		{ id: 'p2', name: 'Birch Street', rentCents: 120000 }
	];

	it('Scenario: Vacant property, and Net per property', () => {
		const r = report(
			[
				entry({
					lease: { endDate: '2026-04-30' },
					rent: ['01', '02', '03'].map((m) => ({
						month: `2026-${m}`,
						amount: 1000,
						manualPaymentId: m
					}))
				}),
				entry({
					id: 'l2',
					lease: { propertyId: 'p2' },
					rent: [{ month: '2026-12', amount: 1000, fee: 30, invoiceId: 'in_1' }],
					invoices: { in_1: { recordedAt: at('2026-12-01'), stripeFeeCents: 3017 } }
				})
			],
			{ properties }
		);
		expect(r.properties).toMatchObject([
			{ name: 'Birch Street', occupied: true, grossCents: 103000, netCents: 99983 },
			{ name: 'Maple Court', occupied: false, monthlyRentCents: 0, grossCents: 300000 }
		]);
		expect(r.occupancy).toEqual({ occupied: 1, total: 2, vacantRentCents: 110000 });
	});

	it('Scenario: Property no longer exists, and rows add up to the totals', () => {
		const paid = (id: string, propertyId: string, fee: number) =>
			entry({
				id,
				lease: { propertyId },
				rent: [{ month: '2026-12', amount: 1000, fee: 30, invoiceId: id }],
				invoices: { [id]: { recordedAt: at('2026-12-01'), stripeFeeCents: fee } }
			});
		const r = report([paid('a', 'p1', 3017), paid('b', 'gone', 500)], { properties });
		expect(r.properties.at(-1)).toMatchObject({
			id: null,
			name: 'Deleted property',
			netCents: 102500
		});
		const sum = (key: 'grossCents' | 'netCents') =>
			r.properties.reduce((total, row) => total + row[key], 0);
		expect([sum('grossCents'), sum('netCents')]).toEqual([r.total.grossCents, r.total.netCents]);
		// A deleted property is not one of the homes to fill.
		expect(r.occupancy.total).toBe(2);
	});
});

describe('Occupancy, deposits and empty data', () => {
	it('Scenario: Empty app', () => {
		const r = report([], { properties: [] });
		expect(r).toMatchObject({
			mrr: { cents: 0, leases: 0 },
			owedCents: 0,
			properties: [],
			occupancy: { occupied: 0, total: 0, vacantRentCents: 0 },
			deposits: { heldCents: 0, leases: 0 },
			unreadableLeases: 0
		});
		expect(r.months).toHaveLength(12);
	});

	it('Scenario: One unreadable lease', () => {
		vi.spyOn(console, 'error').mockImplementation(() => undefined);
		const bad = entry({ id: 'bad', lease: { startDate: undefined } });
		const r = report([entry(), bad]);
		expect([r.unreadableLeases, r.mrr.cents]).toEqual([1, 100000]);
	});
});

describe('CSV of monthly totals', () => {
	it('Scenario: Month without a known fee: the CSV leaves its Stripe fees empty', () => {
		const december = (entries: FinanceLease[]) =>
			financeCsv(report(entries)).trimEnd().split('\r\n').at(-1)!.split(',').slice(-3);
		expect(december([card('in_1')])).toEqual(['', '1030.00', '1']);
		const some = [card('in_1'), { ...card('in_2', { stripeFeeCents: 3017 }), id: 'l2' }];
		expect(december(some)).toEqual(['30.17', '2029.83', '1']);
	});

	it('Scenarios: Download, and Month without a snapshot', () => {
		const r = report(
			[
				entry({
					rent: [{ month: '2026-12', amount: 1234.5, fee: 30, invoiceId: 'in_1' }],
					invoices: { in_1: { recordedAt: at('2026-12-01'), stripeFeeCents: 3017 } }
				})
			],
			{ range: '2026' }
		);
		const lines = financeCsv(r).trimEnd().split('\r\n');
		expect(lines).toHaveLength(13);
		expect(lines[0]).toBe(
			'Month,MRR,Rent,Late fees,Deposits kept,Transaction fees,Gross,Stripe fees,Net,Payments with unknown Stripe fee'
		);
		expect(lines[1]).toBe('2026-01,,0.00,0.00,0.00,0.00,0.00,0.00,0.00,0');
		expect(lines[12]).toBe('2026-12,1000.00,1234.50,0.00,0.00,30.00,1264.50,30.17,1234.33,0');
	});
});
