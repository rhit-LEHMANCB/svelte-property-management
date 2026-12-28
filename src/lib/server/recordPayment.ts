import { FieldValue, type DocumentReference, type Transaction } from 'firebase-admin/firestore';
import { depositRef, type LedgerRecords } from './balance';
import {
	monthCharge,
	monthPaidCents,
	toCents,
	type Allocation,
	type Ledger,
	type MonthEntry,
	type StoredDate
} from './billing';
import type { LeaseDoc } from './leaseDates';

/**
 * Writes one payment onto a lease's records, inside the caller's transaction: its late-fee, deposit
 * and rent parts, as `allocation` splits it. The only code that records money, whether it came
 * through Stripe or was entered by an admin.
 */
export function writePayment(
	tx: Transaction,
	payment: {
		leaseRef: DocumentReference;
		lease: LeaseDoc;
		records: LedgerRecords;
		ledger: Ledger;
		allocation: Allocation;
		/** When it was paid; every part gets the same value. */
		date: StoredDate;
		/** The transaction fee, recorded once, on the first part. */
		feeCents?: number;
		/** Extra fields for the late-fee and deposit parts. */
		tags?: Record<string, unknown>;
	}
) {
	const { leaseRef, lease, records, ledger, allocation, date, feeCents, tags = {} } = payment;

	let feePending = feeCents !== undefined;
	const transaction = (cents: number, extra: Record<string, unknown> = {}) => {
		const entry = {
			date,
			amount: cents / 100,
			...extra,
			...(feePending && { fee: feeCents! / 100 })
		};
		feePending = false;
		return entry;
	};

	for (const part of allocation.lateFees) {
		const row = ledger.lateFees.find((f) => f.month.key === part.month.key)!;
		tx.set(
			leaseRef.collection('late_fees').doc(part.month.key),
			{
				amount: row.amountCents / 100,
				paid: (row.paidCents + part.cents) / 100,
				transactions: FieldValue.arrayUnion(transaction(part.cents, tags))
			},
			{ merge: true }
		);
	}

	if (allocation.depositCents > 0) {
		tx.set(
			depositRef(leaseRef),
			{
				paid: (ledger.deposit.paidCents + allocation.depositCents) / 100,
				transactions: FieldValue.arrayUnion(transaction(allocation.depositCents, tags))
			},
			{ merge: true }
		);
	}

	// Rent: one entry per month, grouped by year document. `remainingBalance` is what the month still
	// owes after this payment; the transactions are the record.
	const rentCents = toCents(lease.rent);
	const years = new Map<string, Record<string, unknown>>();
	for (const part of allocation.rent) {
		const year = String(part.month.year);
		const entry = records.histories[year]?.[part.month.monthName] as MonthEntry | undefined;
		const paidBefore = monthPaidCents(entry, rentCents);
		const charge = monthCharge(lease, part.month);
		const added: Record<string, unknown>[] = [];
		// An entry from before transactions were the record keeps its paid amount as one.
		const legacy =
			paidBefore > 0 &&
			!(entry?.transactions ?? []).some((t) => typeof t.amount === 'number' && t.amount !== 0);
		if (legacy) added.push({ amount: paidBefore / 100, legacy: true });
		added.push(transaction(part.cents));
		const months = years.get(year) ?? {};
		months[part.month.monthName] = {
			remainingBalance: (charge - paidBefore - part.cents) / 100,
			transactions: FieldValue.arrayUnion(...added)
		};
		years.set(year, months);
	}
	for (const [year, months] of years) {
		tx.set(leaseRef.collection('payment_history').doc(year), months, { merge: true });
	}
}
