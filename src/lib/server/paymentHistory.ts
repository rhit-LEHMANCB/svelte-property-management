import type { AdminPayment, PaymentPart, TenantPayment } from '$lib/paymentTypes';
import { adminLabels } from '$lib/tenantName';
import { adminDB } from './admin';
import { loadLedgerRecords, type LedgerRecords } from './balance';
import {
	dayOf,
	monthPaidCents,
	toCents,
	type PaymentTags,
	type RentTransaction,
	type StoredDate
} from './billing';
import { businessToday, type LeaseDoc } from './leaseDates';
import {
	allocationLines,
	DEPOSIT_LABEL,
	LATE_FEE_FOR,
	manualPaymentsRef,
	monthKeyLabel,
	RENT_FOR,
	voidEffect,
	type ManualPaymentDoc
} from './manualPayments';
import { MONTH_NAMES } from './payments';

/**
 * A lease's payments, worked out from its records: manual ones from their own documents, online ones
 * by putting the parts of each payment back together. Nothing extra is stored for it.
 */

export type HistoryPayment = {
	day: string | null;
	/** Orders payments of the same day. */
	at: number;
	amountCents: number;
	feeCents: number;
	parts: PaymentPart[];
	payerUid: string | null;
	/** `card`, `bank`...; undefined for online payments from before it was kept. */
	onlineMethod?: string;
	manual?: { id: string; payment: ManualPaymentDoc };
};

const ONLINE_LABELS: Record<string, string> = {
	card: 'Card',
	bank: 'Bank account',
	'autopay-card': 'Autopay (card)',
	'autopay-bank': 'Autopay (bank account)'
};

/** When a stored date is, in milliseconds, or undefined when it cannot be read. */
export function timeOf(value: StoredDate | undefined) {
	if (value === undefined || value === null) return undefined;
	const date =
		typeof value === 'string' ? new Date(value) : value instanceof Date ? value : value.toDate?.();
	const time = date?.getTime();
	return time === undefined || Number.isNaN(time) ? undefined : time;
}

const isoDay = (iso: string) => businessToday(new Date(iso));

/** An amount, with the transaction it comes from; none for a stored total above its transactions. */
type Amount = { transaction?: RentTransaction; cents: number };

/**
 * Splits what was recorded for one charge into amounts with a usable date and amounts without one.
 * A total from before transactions were the record, or more than they add up to, has no date.
 */
export function splitByDate(transactions: RentTransaction[], totalCents: number) {
	const dated: Required<Amount>[] = [];
	const undated: Amount[] = [];
	let listedCents = 0;
	for (const transaction of transactions) {
		const cents = toCents(Number(transaction.amount) || 0);
		if (cents === 0) continue;
		listedCents += cents;
		(timeOf(transaction.date) === undefined ? undated : dated).push({ transaction, cents });
	}
	if (totalCents > listedCents) undated.push({ cents: totalCents - listedCents });
	return { dated, undated };
}

type Part = { label: string; transaction: RentTransaction & PaymentTags };

/** Every payment recorded on a lease, newest first, with undated amounts last. */
export function buildHistory(
	records: LedgerRecords,
	lease: Pick<LeaseDoc, 'rent'>,
	manual: { id: string; payment: ManualPaymentDoc }[]
): HistoryPayment[] {
	const parts: Part[] = [];
	const undated: PaymentPart[] = [];
	const add = (label: string, transactions: RentTransaction[], totalCents: number) => {
		const split = splitByDate(transactions, totalCents);
		// Manual payments are listed from their own documents.
		for (const { transaction } of split.dated) {
			if (!transaction.manualPaymentId) parts.push({ label, transaction });
		}
		for (const { transaction, cents } of split.undated) {
			if (!transaction?.manualPaymentId) undated.push({ label, cents });
		}
	};

	const lateFees = Object.entries(records.lateFees).sort(([a], [b]) => a.localeCompare(b));
	for (const [month, record] of lateFees) {
		if (record) {
			add(LATE_FEE_FOR(monthKeyLabel(month)), record.transactions ?? [], toCents(record.paid ?? 0));
		}
	}
	if (records.deposit) {
		add(DEPOSIT_LABEL, records.deposit.transactions ?? [], toCents(records.deposit.paid ?? 0));
	}
	const rentCents = toCents(lease.rent);
	for (const year of Object.keys(records.histories).sort()) {
		for (const monthName of MONTH_NAMES) {
			const entry = records.histories[year]?.[monthName];
			if (!entry) continue;
			add(
				RENT_FOR(`${monthName} ${year}`),
				entry.transactions ?? [],
				monthPaidCents(entry, rentCents)
			);
		}
	}

	// Parts of one payment share an invoice. Older rent parts have none, but the same time as the
	// late-fee and deposit parts they were paid with.
	const byInvoice = new Map<string, Part[]>();
	const loose = new Map<number, Part[]>();
	const push = <K>(map: Map<K, Part[]>, key: K, part: Part) =>
		map.set(key, [...(map.get(key) ?? []), part]);
	for (const part of parts) {
		const { invoiceId, date } = part.transaction;
		if (invoiceId) push(byInvoice, invoiceId, part);
		else push(loose, timeOf(date)!, part);
	}
	for (const [time, found] of loose) {
		const invoice = [...byInvoice].find(([, group]) => timeOf(group[0].transaction.date) === time);
		if (!invoice) continue;
		byInvoice.set(invoice[0], [...invoice[1], ...found]);
		loose.delete(time);
	}

	const online = [...byInvoice.values(), ...loose.values()].map((group): HistoryPayment => {
		// Older payments made at the same moment are one entry, so a month can come up twice in it.
		const byLabel = new Map<string, number>();
		for (const { label, transaction } of group) {
			byLabel.set(label, (byLabel.get(label) ?? 0) + toCents(transaction.amount!));
		}
		const lines = [...byLabel].map(([label, cents]) => ({ label, cents }));
		const { date } = group[0].transaction;
		return {
			day: dayOf(date) ?? null,
			at: timeOf(date)!,
			amountCents: lines.reduce((sum, line) => sum + line.cents, 0),
			feeCents: group.reduce((sum, { transaction }) => sum + toCents(transaction.fee ?? 0), 0),
			parts: lines,
			payerUid: group.find((p) => p.transaction.payerUid)?.transaction.payerUid ?? null,
			onlineMethod: group.find((p) => p.transaction.method)?.transaction.method
		};
	});
	const byHand = manual.map(({ id, payment }): HistoryPayment => ({
		day: payment.receivedDate,
		at: Date.parse(payment.recordedAt),
		amountCents: payment.amountCents,
		feeCents: 0,
		parts: allocationLines(payment.allocation),
		payerUid: payment.payerUid,
		manual: { id, payment }
	}));
	return [
		...[...online, ...byHand].sort(
			(a, b) => (b.day ?? '').localeCompare(a.day ?? '') || b.at - a.at
		),
		...undated.map((part) => ({
			day: null,
			at: 0,
			amountCents: part.cents,
			feeCents: 0,
			parts: [part],
			payerUid: null
		}))
	];
}

/** Names of the people in a history, by user id; undefined for an account that no longer exists. */
export type NameOf = (uid: string) => string | undefined;

function methodName({ manual, onlineMethod }: HistoryPayment) {
	if (!manual) return ONLINE_LABELS[onlineMethod ?? ''] ?? 'Online';
	const { method, methodDescription } = manual.payment;
	if (method === 'other') return methodDescription ?? 'Other';
	return method === 'check' ? 'Check' : 'Cash';
}

/**
 * What a tenant on the lease may see. Built field by field, so anything added to a payment later
 * stays private until it is added here: never the note, the check number or an admin's name.
 */
export function toTenantPayment(entry: HistoryPayment, nameOf: NameOf): TenantPayment {
	const voided = entry.manual?.payment.voidedAt;
	return {
		day: entry.day,
		method: methodName(entry),
		amountCents: entry.amountCents,
		feeCents: entry.feeCents,
		parts: entry.parts.map(({ label, cents }) => ({ label, cents })),
		paidBy: entry.payerUid ? (nameOf(entry.payerUid) ?? 'A former tenant') : null,
		voided: voided ? { day: isoDay(voided), reason: entry.manual!.payment.voidReason ?? '' } : null
	};
}

/** What an admin sees. `effectOf` words what voiding a payment would do. */
export function toAdminPayment(
	entry: HistoryPayment,
	nameOf: NameOf,
	effectOf: (id: string, payment: ManualPaymentDoc) => string
): AdminPayment {
	const shared = toTenantPayment(entry, nameOf);
	if (!entry.manual) {
		return { ...shared, waived: [], note: null, recorded: null, voided: null, voidable: null };
	}
	const { id, payment } = entry.manual;
	const adminName = (uid: string | null) => (uid && nameOf(uid)) || 'A former admin';
	return {
		...shared,
		method: payment.checkNumber ? `Check #${payment.checkNumber}` : shared.method,
		waived: payment.waivedFees.map((fee) => LATE_FEE_FOR(monthKeyLabel(fee.month))),
		note: payment.note,
		recorded: { day: isoDay(payment.recordedAt), by: adminName(payment.recordedBy) },
		voided: shared.voided && { ...shared.voided, by: adminName(payment.voidedBy) },
		voidable: payment.voidedAt ? null : { id, effect: effectOf(id, payment) }
	};
}

async function loadHistory(leaseId: string, lease: LeaseDoc) {
	const leaseRef = adminDB.collection('leases').doc(leaseId);
	const [records, manual] = await Promise.all([
		loadLedgerRecords(leaseRef),
		manualPaymentsRef(leaseRef).get()
	]);
	const entries = buildHistory(
		records,
		lease,
		manual.docs.map((doc) => ({ id: doc.id, payment: doc.data() as ManualPaymentDoc }))
	);
	return { records, entries };
}

/** Looks up the current names of everyone these payments mention. */
async function loadNames(
	uids: (string | null | undefined)[],
	{ forAdmin }: { forAdmin: boolean }
): Promise<NameOf> {
	const unique = [...new Set(uids.filter((uid): uid is string => Boolean(uid)))];
	const users = await Promise.all(unique.map((uid) => adminDB.collection('users').doc(uid).get()));
	const people = users
		.filter((user) => user.exists)
		.map((user) => {
			const { firstName, lastName, email } = user.data()!;
			return { id: user.id, name: `${firstName ?? ''} ${lastName ?? ''}`.trim(), email };
		});
	const shown = forAdmin ? adminLabels(people) : people.map(({ name }) => name || 'No name');
	const names = new Map(people.map(({ id }, i) => [id, shown[i]]));
	return (uid) => names.get(uid);
}

/** The payments of a lease as its tenants may see them. The caller checks the tenant is on it. */
export async function tenantPaymentHistory(leaseId: string): Promise<TenantPayment[]> {
	const lease = (await adminDB.collection('leases').doc(leaseId).get()).data() as
		LeaseDoc | undefined;
	if (!lease) return [];
	const { entries } = await loadHistory(leaseId, lease);
	const nameOf = await loadNames(
		entries.map((entry) => entry.payerUid),
		{ forAdmin: false }
	);
	return entries.map((entry) => toTenantPayment(entry, nameOf));
}

/** The payments of a lease with everything an admin sees. */
export async function adminPaymentHistory(
	leaseId: string,
	lease: LeaseDoc,
	now = new Date()
): Promise<AdminPayment[]> {
	const { records, entries } = await loadHistory(leaseId, lease);
	const nameOf = await loadNames(
		[
			// All tenants of the lease, so a payer who shares a name with one who never paid gets the email.
			...lease.tenantIds,
			...entries.flatMap(({ payerUid, manual }) => [
				payerUid,
				manual?.payment.recordedBy,
				manual?.payment.voidedBy
			])
		],
		{ forAdmin: true }
	);
	return entries.map((entry) =>
		toAdminPayment(entry, nameOf, (id, payment) => voidEffect(records, lease, id, payment, now))
	);
}
