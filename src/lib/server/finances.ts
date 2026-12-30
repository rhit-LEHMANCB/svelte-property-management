import type {
	Collected,
	FinanceMonth,
	FinanceRange,
	FinanceReport,
	OutstandingLease,
	PropertyFinances
} from '$lib/financeTypes';
import { adminDB } from './admin';
import { adminLabels } from '$lib/tenantName';
import { loadLedgerRecords, type LedgerRecords } from './balance';
import { loadBankPayments, type BankPayment } from './bankPayments';
import {
	computeLedger,
	dayOf,
	monthPaidCents,
	toCents,
	type Ledger,
	type RentTransaction
} from './billing';
import { businessToday, leaseStatus, monthOf, type LeaseDoc } from './leaseDates';
import { propertyAddress } from './leases';
import { splitByDate, timeOf } from './paymentHistory';
import type { RecordedInvoice } from './stripeFees';

/**
 * The figures behind the finances page and its CSV: recurring rent, money collected, what Stripe
 * kept of it, and what is owed. Worked out from the same records and functions as the lease pages,
 * so the two cannot disagree.
 */

/** `finance_snapshots/{YYYY-MM}`: the MRR on the last day the daily job ran in that month. */
export type FinanceSnapshot = { mrrCents: number; leases: number; day: string; updatedAt: string };

const snapshots = () => adminDB.collection('finance_snapshots');

/** The full monthly rent of every lease in effect on `today`. Throws on a lease it cannot read. */
export function mrrOf(
	leases: (Pick<LeaseDoc, 'rent' | 'startDate' | 'endDate'> & { id?: string })[],
	today: string
): { cents: number; leases: number } {
	const current = leases.filter((lease) => {
		if (!Number.isFinite(lease.rent) || typeof lease.startDate !== 'string') {
			throw new Error(`lease ${lease.id ?? ''} has no usable rent or start date`);
		}
		return leaseStatus(lease, today) === 'current';
	});
	return {
		cents: current.reduce((sum, lease) => sum + toCents(lease.rent), 0),
		leases: current.length
	};
}

/** Saves today's MRR as the current month's, replacing what an earlier day of the month saved. */
export async function saveSnapshot(leases: (LeaseDoc & { id: string })[], now: Date) {
	const day = businessToday(now);
	const mrr = mrrOf(leases, day);
	const snapshot: FinanceSnapshot = {
		mrrCents: mrr.cents,
		leases: mrr.leases,
		day,
		updatedAt: now.toISOString()
	};
	await snapshots().doc(monthOf(day)).set(snapshot);
}

// ---- ranges -------------------------------------------------------------------------------------

export const DEFAULT_RANGE: FinanceRange = '12m';

const monthKey = (year: number, month: number) =>
	new Date(Date.UTC(year, month - 1, 1)).toISOString().slice(0, 7);

/** The months of a range, oldest first, never past the current month. */
export function monthsOfRange(range: FinanceRange, today: string): string[] {
	const year = Number(today.slice(0, 4));
	const month = Number(today.slice(5, 7));
	if (range === DEFAULT_RANGE) {
		return Array.from({ length: 12 }, (_, i) => monthKey(year, month - 11 + i));
	}
	const last = Number(range) === year ? month : 12;
	return Array.from({ length: last }, (_, i) => monthKey(Number(range), i + 1));
}

/** The last 12 months, this year, and each earlier year with dated income, newest first. */
export function rangesOn(today: string, incomeMonths: Iterable<string>): FinanceRange[] {
	const thisYear = today.slice(0, 4);
	const earlier = new Set([...incomeMonths].map((m) => m.slice(0, 4)).filter((y) => y < thisYear));
	return [DEFAULT_RANGE, thisYear, ...[...earlier].sort().reverse()];
}

// ---- one lease ----------------------------------------------------------------------------------

export type FinanceLease = {
	id: string;
	lease: LeaseDoc;
	records: LedgerRecords;
	/** Its recorded online payments, by invoice id. */
	invoices: Record<string, RecordedInvoice>;
	/** Its one-time bank payments, which know both their invoice and when the tenant paid. */
	bankPayments: Pick<BankPayment, 'invoiceId' | 'startedAt' | 'createdAt'>[];
};

const nothing = (): Collected => ({
	rentCents: 0,
	lateFeesCents: 0,
	depositsKeptCents: 0,
	tenantFeesCents: 0,
	grossCents: 0,
	stripeFeesCents: 0,
	netCents: 0,
	unknownFees: 0,
	unavailableFees: 0,
	knownFees: 0
});

function addTo(sum: Collected, more: Collected) {
	for (const key of Object.keys(sum) as (keyof Collected)[]) sum[key] += more[key];
}

const withTotals = (sum: Collected): Collected => {
	const grossCents =
		sum.rentCents + sum.lateFeesCents + sum.depositsKeptCents + sum.tenantFeesCents;
	return { ...sum, grossCents, netCents: grossCents - sum.stripeFeesCents };
};

type LeaseIncome = { months: Map<string, Collected>; undatedCents: number };

/** What a lease brought in, by the month the money was received. */
function incomeOf(
	{ lease, records, invoices, bankPayments }: FinanceLease,
	ledger: Ledger
): LeaseIncome {
	const months = new Map<string, Collected>();
	let undatedCents = 0;
	const inMonth = (month: string) => {
		const found = months.get(month) ?? nothing();
		months.set(month, found);
		return found;
	};
	type Income = 'rentCents' | 'lateFeesCents' | 'depositsKeptCents' | 'tenantFeesCents';
	const add = (kind: Income, day: string | undefined, cents: number) => {
		if (day === undefined) undatedCents += cents;
		else inMonth(monthOf(day))[kind] += cents;
	};

	// Online payments, by invoice or, for rent from before invoices were kept, by their time.
	const byInvoice = new Map<string, RentTransaction>();
	const byTime = new Map<number, RentTransaction>();

	/** `kind` is null for money that is not income: a deposit is the tenant's until it is settled. */
	const read = (
		kind: Income | null,
		transactions: RentTransaction[] | undefined,
		totalCents: number
	) => {
		const { dated, undated } = splitByDate(transactions ?? [], totalCents);
		for (const { transaction, cents } of [...dated, ...undated]) {
			const day = dayOf(transaction?.date);
			if (kind) add(kind, day, cents);
			const feeCents = toCents(transaction?.fee ?? 0);
			if (feeCents) add('tenantFeesCents', day, feeCents);
			if (!transaction || transaction.manualPaymentId || day === undefined) continue;
			if (transaction.invoiceId) byInvoice.set(transaction.invoiceId, transaction);
			else byTime.set(timeOf(transaction.date)!, transaction);
		}
	};
	const rentCents = toCents(lease.rent);
	for (const year of Object.values(records.histories)) {
		for (const entry of Object.values(year ?? {})) {
			if (entry) read('rentCents', entry.transactions, monthPaidCents(entry, rentCents));
		}
	}
	for (const record of Object.values(records.lateFees)) {
		if (record) read('lateFeesCents', record.transactions, toCents(record.paid ?? 0));
	}
	read(null, records.deposit?.transactions, toCents(records.deposit?.paid ?? 0));

	const { settled, settlement } = ledger.deposit;
	if (settled && settlement) {
		const recorded = new Date(settlement.recordedAt);
		const day = Number.isNaN(recorded.getTime()) ? undefined : businessToday(recorded);
		const kept = settlement.deductions.reduce((sum, d) => sum + toCents(d.amount), 0);
		if (kept) add('depositsKeptCents', day, kept);
	}

	// Stripe's fees, in the month of the payment they were charged for.
	const feeTimes = new Set<number>();
	for (const [id, invoice] of Object.entries(invoices)) {
		// A bank payment is dated when the tenant paid, which is not when its invoice was made.
		const bank = bankPayments.find((payment) => payment.invoiceId === id);
		const times = [bank?.startedAt, bank?.createdAt, invoice.recordedAt]
			.map((date) => timeOf(date ?? undefined))
			.filter((time) => time !== undefined);
		for (const time of times) feeTimes.add(time);
		const paid = byInvoice.get(id) ?? times.map((time) => byTime.get(time)).find((found) => found);
		const day = dayOf(paid?.date) ?? dayOf(invoice.recordedAt);
		if (day === undefined) continue;
		const month = inMonth(monthOf(day));
		if (invoice.stripeFeeCents === undefined) {
			month.unknownFees += 1;
			if (invoice.stripeFeeUnavailable) month.unavailableFees += 1;
		} else {
			month.stripeFeesCents += invoice.stripeFeeCents;
			month.knownFees += 1;
		}
	}
	// Online payments from before invoices were recorded: Stripe charged something, but not known what,
	// and there is no invoice to ask it about.
	const neverKnown = (date: RentTransaction['date']) => {
		const month = inMonth(monthOf(dayOf(date)!));
		month.unknownFees += 1;
		month.unavailableFees += 1;
	};
	for (const [id, transaction] of byInvoice) {
		const time = timeOf(transaction.date)!;
		feeTimes.add(time);
		if (!invoices[id]) neverKnown(transaction.date);
	}
	for (const [time, transaction] of byTime) {
		if (!feeTimes.has(time)) neverKnown(transaction.date);
	}
	return { months, undatedCents };
}

const daysBetween = (from: string, to: string) =>
	Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** What a lease owes and since when. A due date of today is not overdue yet. */
function owedOn(ledger: Ledger) {
	const parts = [
		...ledger.rent,
		...ledger.lateFees,
		{ owedCents: ledger.deposit.owedCents, dueDate: ledger.deposit.dueDate }
	].filter((part) => part.owedCents > 0);
	const overdueCents = parts
		.filter((part) => part.dueDate !== null && part.dueDate < ledger.today)
		.reduce((sum, part) => sum + part.owedCents, 0);
	return {
		owedCents: ledger.totalCents,
		overdueCents,
		oldestDueDate: ledger.dueDate,
		daysOverdue: overdueCents > 0 ? daysBetween(ledger.dueDate!, ledger.today) : 0
	};
}

// ---- the report ---------------------------------------------------------------------------------

export type FinanceProperty = { id: string; name: string; rentCents: number };

export type FinanceInput = {
	leases: FinanceLease[];
	/** Leases already known to be unreadable; ones that turn out to be are added. */
	unreadableLeases?: number;
	properties: FinanceProperty[];
	snapshots: Record<string, Pick<FinanceSnapshot, 'mrrCents'>>;
	/** As asked for; one that is not on offer gives the default. */
	range?: string | null;
	now: Date;
	nameOf?: (uid: string) => string | undefined;
};

export function buildFinanceReport(input: FinanceInput): FinanceReport {
	const today = businessToday(input.now);
	const thisMonth = monthOf(today);
	let unreadableLeases = input.unreadableLeases ?? 0;
	// One lease that cannot be read must not take the page down, but it is never left out silently.
	const leases = input.leases.flatMap((entry) => {
		try {
			const ledger = computeLedger({ lease: entry.lease, ...entry.records, now: input.now });
			const mrr = mrrOf([entry.lease], today);
			return [{ ...entry, ledger, mrr, income: incomeOf(entry, ledger) }];
		} catch (err) {
			console.error(`finances: lease ${entry.id} skipped`, err);
			unreadableLeases += 1;
			return [];
		}
	});

	const ranges = rangesOn(
		today,
		leases.flatMap(({ income }) =>
			[...income.months].filter(([, sum]) => withTotals(sum).grossCents > 0).map(([month]) => month)
		)
	);
	const range = ranges.find((offered) => offered === input.range) ?? DEFAULT_RANGE;
	const keys = monthsOfRange(range, today);

	const mrrCents = leases.reduce((sum, { mrr }) => sum + mrr.cents, 0);
	const currentLeases = leases.reduce((sum, { mrr }) => sum + mrr.leases, 0);
	const months = keys.map((month): FinanceMonth => {
		const sum = nothing();
		for (const { income } of leases) {
			const found = income.months.get(month);
			if (found) addTo(sum, found);
		}
		return {
			month,
			mrrCents: month === thisMonth ? mrrCents : (input.snapshots[month]?.mrrCents ?? null),
			...withTotals(sum)
		};
	});
	const total = nothing();
	for (const month of months) addTo(total, month);

	const known = new Map(input.properties.map((property) => [property.id, property]));
	const row = (id: string | null, name: string): PropertyFinances => ({
		id,
		name,
		occupied: false,
		monthlyRentCents: 0,
		grossCents: 0,
		netCents: 0,
		owedCents: 0
	});
	const rows = new Map(input.properties.map(({ id, name }) => [id, row(id, name)]));
	const deleted = row(null, 'Deleted property');
	const outstanding: OutstandingLease[] = [];
	for (const { id, lease, ledger, mrr, income } of leases) {
		const property = rows.get(lease.propertyId) ?? deleted;
		property.occupied ||= mrr.leases > 0;
		property.monthlyRentCents += mrr.cents;
		for (const month of keys) {
			const found = income.months.get(month);
			if (!found) continue;
			const { grossCents, netCents } = withTotals(found);
			property.grossCents += grossCents;
			property.netCents += netCents;
		}
		const owed = owedOn(ledger);
		property.owedCents += owed.owedCents;
		if (owed.owedCents > 0) {
			outstanding.push({
				leaseId: id,
				propertyId: lease.propertyId,
				property: known.get(lease.propertyId)?.name ?? deleted.name,
				tenants: (lease.tenantIds ?? []).map((uid) => input.nameOf?.(uid) ?? 'A former tenant'),
				...owed
			});
		}
	}
	outstanding.sort((a, b) => (a.oldestDueDate ?? '9').localeCompare(b.oldestDueDate ?? '9'));
	const properties = [...rows.values()].sort((a, b) => a.name.localeCompare(b.name));
	const vacant = properties.filter((property) => !property.occupied);
	const { monthlyRentCents, grossCents, netCents, owedCents } = deleted;
	if (monthlyRentCents || grossCents || netCents || owedCents) properties.push(deleted);

	const lastMonth = input.snapshots[monthsOfRange(DEFAULT_RANGE, today)[10]];
	const held = leases.map(({ ledger }) => ledger.deposit.heldCents).filter((cents) => cents > 0);
	return {
		today,
		range,
		ranges,
		mrr: {
			cents: mrrCents,
			leases: currentLeases,
			changeCents: lastMonth ? mrrCents - lastMonth.mrrCents : null,
			historyFrom: Object.keys(input.snapshots).sort()[0] ?? null
		},
		months,
		total,
		undatedCents: leases.reduce((sum, { income }) => sum + income.undatedCents, 0),
		owedCents: outstanding.reduce((sum, lease) => sum + lease.owedCents, 0),
		overdueCents: outstanding.reduce((sum, lease) => sum + lease.overdueCents, 0),
		outstanding,
		properties,
		occupancy: {
			occupied: rows.size - vacant.length,
			total: rows.size,
			vacantRentCents: vacant.reduce((sum, { id }) => sum + known.get(id!)!.rentCents, 0)
		},
		deposits: { heldCents: held.reduce((sum, cents) => sum + cents, 0), leases: held.length },
		unreadableLeases
	};
}

/**
 * Reads everything and builds the report. It reads every lease's records on each call, which is fine
 * at a family landlord's scale. It never calls Stripe: fees are kept with the payments.
 */
export async function loadFinanceReport(
	range: string | null,
	now = new Date()
): Promise<FinanceReport> {
	const [leaseDocs, propertyDocs, snapshotDocs, userDocs] = await Promise.all([
		adminDB.collection('leases').get(),
		adminDB.collection('properties').get(),
		snapshots().get(),
		adminDB.collection('users').get()
	]);
	const settled = await Promise.allSettled(
		leaseDocs.docs.map(async (doc): Promise<FinanceLease> => {
			const [records, invoices, bankPayments] = await Promise.all([
				loadLedgerRecords(doc.ref),
				doc.ref.collection('recorded_invoices').get(),
				loadBankPayments(doc.ref)
			]);
			return {
				id: doc.id,
				lease: doc.data() as LeaseDoc,
				records,
				invoices: Object.fromEntries(
					invoices.docs.map((invoice) => [invoice.id, invoice.data() as RecordedInvoice])
				),
				bankPayments
			};
		})
	);
	const leases = settled.flatMap((result, index) => {
		if (result.status === 'fulfilled') return [result.value];
		console.error(`finances: lease ${leaseDocs.docs[index].id} skipped`, result.reason);
		return [];
	});
	const labels = adminLabels(
		userDocs.docs.map((user) => {
			const { firstName, lastName, email } = user.data();
			return { name: `${firstName ?? ''} ${lastName ?? ''}`, email };
		})
	);
	const names = new Map(userDocs.docs.map((user, i) => [user.id, labels[i]]));
	return buildFinanceReport({
		leases,
		unreadableLeases: settled.length - leases.length,
		properties: propertyDocs.docs.map((doc) => {
			const property = doc.data();
			return {
				id: doc.id,
				name: property.title || propertyAddress(property),
				rentCents: toCents(Number(property.rent) || 0)
			};
		}),
		snapshots: Object.fromEntries(
			snapshotDocs.docs.map((doc) => [doc.id, doc.data() as FinanceSnapshot])
		),
		range,
		now,
		nameOf: (uid) => names.get(uid)
	});
}

/** The CSV of a report's months: plain numbers, and nothing that names a tenant or property. */
export function financeCsv(report: FinanceReport): string {
	const dollars = (cents: number) => (cents / 100).toFixed(2);
	const lines = report.months.map((m) => [
		m.month,
		m.mrrCents === null ? '' : dollars(m.mrrCents),
		dollars(m.rentCents),
		dollars(m.lateFeesCents),
		dollars(m.depositsKeptCents),
		dollars(m.tenantFeesCents),
		dollars(m.grossCents),
		// Empty when none of them is known, as 0.00 would read as no fees.
		m.unknownFees > 0 && m.knownFees === 0 ? '' : dollars(m.stripeFeesCents),
		dollars(m.netCents),
		String(m.unknownFees)
	]);
	const header = [
		'Month',
		'MRR',
		'Rent',
		'Late fees',
		'Deposits kept',
		'Transaction fees',
		'Gross',
		'Stripe fees',
		'Net',
		'Payments with unknown Stripe fee'
	];
	return [header, ...lines].map((line) => line.join(',') + '\r\n').join('');
}
