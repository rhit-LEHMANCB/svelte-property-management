import type { DocumentReference } from 'firebase-admin/firestore';
import { adminLabels } from '$lib/tenantName';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { PUBLIC_FRONTEND_URL } from '$env/static/public';
import {
	formatCents,
	listNames,
	MANUAL_LIMITS,
	type ApplyTo,
	type ManualMethod,
	type ManualPaymentErrors,
	type PaymentPart,
	type PaymentPreview,
	type PaymentSplit
} from '$lib/paymentTypes';
import { adminDB } from './admin';
import { inFlightCents, parseAmountCents } from './autopay';
import { loadCharges } from './autopayStore';
import { depositRef, loadLedgerRecords, type LedgerRecords } from './balance';
import { bankInFlightCents, loadBankPayments } from './bankPayments';
import {
	addDays,
	allocate,
	computeLedger,
	monthCharge,
	monthKeyOf,
	monthPaidByCents,
	sumCents,
	toCents,
	type Allocation,
	type HistoryYear,
	type Ledger,
	type LateFeeRecord,
	type MonthEntry,
	type PaymentTags
} from './billing';
import { sendEmail } from './email';
import {
	renderManualPaymentReceipt,
	renderManualPaymentVoided,
	type EmailContent
} from './email-templates';
import { businessToday, type LeaseDoc } from './leaseDates';
import { readerFor } from './leaseActions';
import { propertyAddress } from './leases';
import { BUSINESS_TIME_ZONE, MONTH_NAMES } from './payments';
import { writePayment } from './recordPayment';

/**
 * Payments made outside the app (checks, cash) that an admin records on a lease. The money goes into
 * the same records as an online payment, tagged with `manualPaymentId`, so the ledger needs to know
 * nothing about it; `leases/{id}/manual_payments/{paymentId}` keeps the details.
 */

type MonthCents = { month: string; cents: number };

/** `leases/{id}/manual_payments/{paymentId}`. Server-only, like everything on a lease. */
export type ManualPaymentDoc = {
	amountCents: number;
	method: ManualMethod;
	checkNumber: string | null;
	methodDescription: string | null;
	/** `YYYY-MM-DD` */
	receivedDate: string;
	payerUid: string | null;
	note: string | null;
	applyTo: ApplyTo;
	/** How it was split. Months are `YYYY-MM`; `rent` does not include the credit. */
	allocation: {
		lateFees: MonthCents[];
		depositCents: number;
		rent: MonthCents[];
		creditCents: number;
	};
	/** Whether the form asked to waive late fees, whatever there was to waive. */
	waiveFees: boolean;
	/** Late fees waived with it, with what was unpaid of each. */
	waivedFees: MonthCents[];
	recordedAt: string;
	recordedBy: string;
	voidedAt: string | null;
	voidedBy: string | null;
	voidReason: string | null;
};

export const manualPaymentsRef = (leaseRef: DocumentReference) =>
	leaseRef.collection('manual_payments');

const leaseRefFor = (leaseId: string) => adminDB.collection('leases').doc(leaseId);

/** The form makes the id, so that sending it twice records one payment. */
export const isManualPaymentId = (value: unknown): value is string =>
	typeof value === 'string' && /^[A-Za-z0-9]{16,64}$/.test(value);

// ---- input --------------------------------------------------------------------------------------

export type ManualPaymentInput = {
	amountCents: number;
	receivedDate: string;
	method: ManualMethod;
	checkNumber: string | null;
	methodDescription: string | null;
	applyTo: ApplyTo;
	payerUid: string | null;
	note: string | null;
};

const APPLY_TO: ApplyTo[] = ['auto', 'rent', 'deposit', 'lateFees'];

function isRealDay(value: unknown): value is string {
	if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
	const date = new Date(`${value}T00:00:00Z`);
	return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** The days a payment can have been received on: up to a year before the lease starts, to today. */
export function receivedDateRange(lease: Pick<LeaseDoc, 'startDate'>, today: string) {
	const [year, ...rest] = lease.startDate.split('-');
	const min = `${Number(year) - 1}-${rest.join('-')}`.replace(/-02-29$/, '-02-28');
	return { min, max: today };
}

/** Checks what the form sent. `errors` is empty exactly when `input` is complete and valid. */
export function parseManualPayment(
	body: Record<string, unknown>,
	lease: Pick<LeaseDoc, 'startDate' | 'tenantIds'>,
	today: string
): { input: ManualPaymentInput; errors: ManualPaymentErrors } {
	const errors: ManualPaymentErrors = {};
	const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

	const amountCents = parseAmountCents(body.amount);
	if (amountCents === undefined) {
		errors.amount = 'Enter an amount from $0.01 to $999,999.99 with at most two decimals.';
	}

	const range = receivedDateRange(lease, today);
	if (!isRealDay(body.receivedDate)) {
		errors.receivedDate = 'Enter the date the payment was received.';
	} else if (body.receivedDate > range.max) {
		errors.receivedDate = 'The date cannot be in the future.';
	} else if (body.receivedDate < range.min) {
		errors.receivedDate = 'The date cannot be more than a year before the lease starts.';
	}

	const method = body.method as ManualMethod;
	const checkNumber = method === 'check' ? text(body.checkNumber) : '';
	const methodDescription = method === 'other' ? text(body.methodDescription) : '';
	if (method !== 'check' && method !== 'cash' && method !== 'other') {
		errors.method = 'Choose how it was paid.';
	}
	if (checkNumber.length > MANUAL_LIMITS.checkNumber) {
		errors.checkNumber = `A check number can be at most ${MANUAL_LIMITS.checkNumber} characters.`;
	}
	if (method === 'other' && !methodDescription) {
		errors.methodDescription = 'Describe how it was paid, for example "Money order".';
	} else if (methodDescription.length > MANUAL_LIMITS.methodDescription) {
		errors.methodDescription = `A description can be at most ${MANUAL_LIMITS.methodDescription} characters.`;
	}

	const applyTo = (body.applyTo ?? 'auto') as ApplyTo;
	if (!APPLY_TO.includes(applyTo)) errors.applyTo = 'Choose what the payment is for.';

	const payerUid = body.payerUid || null;
	if (payerUid !== null && !lease.tenantIds.includes(payerUid as string)) {
		errors.payerUid = 'Choose a tenant on this lease.';
	}
	const note = text(body.note);
	if (note.length > MANUAL_LIMITS.note) {
		errors.note = `A note can be at most ${MANUAL_LIMITS.note} characters.`;
	}

	return {
		errors,
		input: {
			amountCents: amountCents ?? 0,
			receivedDate: body.receivedDate as string,
			method,
			checkNumber: checkNumber || null,
			methodDescription: methodDescription || null,
			applyTo,
			payerUid: payerUid as string | null,
			note: note || null
		}
	};
}

// ---- the split ----------------------------------------------------------------------------------

type SplitInput = {
	lease: LeaseDoc;
	records: LedgerRecords;
	now: Date;
	amountCents: number;
	receivedDate: string;
	applyTo: ApplyTo;
};

/** The ledger as it would be with these months' late fees waived. */
function ledgerWithWaived(
	{ lease, records, now }: Pick<SplitInput, 'lease' | 'records' | 'now'>,
	months: string[]
) {
	const lateFees: LedgerRecords['lateFees'] = { ...records.lateFees };
	for (const month of months) {
		lateFees[month] = { ...lateFees[month]!, waivedAt: now.toISOString() };
	}
	return computeLedger({ lease, ...records, lateFees, now });
}

/** Splits a payment as the admin chose, or says why a deposit or late-fee payment is too much. */
export function allocateManual(
	ledger: Ledger,
	lease: Pick<LeaseDoc, 'startDate'>,
	amountCents: number,
	applyTo: ApplyTo
): { allocation: Allocation } | { error: string } {
	if (applyTo === 'auto' || applyTo === 'rent') {
		return { allocation: allocate(ledger, lease, amountCents, { rentOnly: applyTo === 'rent' }) };
	}
	const [owed, what] =
		applyTo === 'deposit'
			? [ledger.owed.depositCents, 'the deposit']
			: [ledger.owed.lateFeesCents, 'late fees'];
	if (owed === 0) return { error: `Nothing is owed for ${what}.` };
	if (amountCents > owed) return { error: `At most ${formatCents(owed)} is owed for ${what}.` };
	// Within what is owed, the automatic order fills late fees first, so late fees need no code of
	// their own; the deposit skips them.
	return {
		allocation:
			applyTo === 'deposit'
				? { lateFees: [], depositCents: amountCents, rent: [] }
				: allocate(ledger, lease, amountCents)
	};
}

/**
 * The charged late fees a payment shows were not deserved: with it, the month's rent was paid in
 * full by the end of its grace period. The money is split as if they were all waived, and any whose
 * month still comes up short is dropped, until what is left holds together.
 */
export function waivableFees(input: SplitInput): MonthCents[] {
	const { lease, records, amountCents, receivedDate, applyTo } = input;
	if (applyTo !== 'auto' && applyTo !== 'rent') return [];
	const rentCents = toCents(lease.rent);
	let candidates = ledgerWithWaived(input, []).lateFees.filter((fee) => fee.owedCents > 0);
	for (;;) {
		const ledger = ledgerWithWaived(
			input,
			candidates.map((fee) => fee.month.key)
		);
		const { rent } = allocate(ledger, lease, amountCents, { rentOnly: applyTo === 'rent' });
		const kept = candidates.filter((fee) => {
			// A fee is due the day after the grace period it was charged for.
			const deadline = addDays(fee.dueDate, -1);
			const row = ledger.rent.find((r) => r.month.key === fee.month.key);
			const part = rent.find((r) => r.month.key === fee.month.key);
			if (!row || !part || receivedDate > deadline) return false;
			const entry = records.histories[String(fee.month.year)]?.[fee.month.monthName];
			return (
				monthPaidByCents(entry, rentCents, deadline) + row.creditAppliedCents + part.cents >=
				row.chargeCents
			);
		});
		if (kept.length === candidates.length) {
			return kept.map((fee) => ({ month: fee.month.key, cents: fee.owedCents }));
		}
		candidates = kept;
	}
}

/** `2026-12` -> `December 2026` */
export function monthKeyLabel(key: string) {
	const { monthName, year } = monthKeyOf(key);
	return `${monthName} ${year}`;
}

export const RENT_FOR = (month: string) => `Rent for ${month}`;
export const LATE_FEE_FOR = (month: string) => `Late fee for ${month}`;
export const DEPOSIT_LABEL = 'Security deposit';
export const CREDIT_LABEL = 'Credit toward future rent';

/** An allocation as stored and shown, with the credit told apart from the rent it is recorded with. */
function describeAllocation(
	ledger: Ledger,
	allocation: Allocation
): ManualPaymentDoc['allocation'] {
	const rent: MonthCents[] = [];
	let creditCents = 0;
	for (const part of allocation.rent) {
		const owed = ledger.rent.find((r) => r.month.key === part.month.key)?.owedCents ?? 0;
		const cents = Math.min(part.cents, owed);
		creditCents += part.cents - cents;
		if (cents > 0) rent.push({ month: part.month.key, cents });
	}
	return {
		lateFees: allocation.lateFees.map((f) => ({ month: f.month.key, cents: f.cents })),
		depositCents: allocation.depositCents,
		rent,
		creditCents
	};
}

/** The lines of a split: late fees, deposit, rent months, credit. */
export function allocationLines(allocation: ManualPaymentDoc['allocation']): PaymentPart[] {
	return [
		...allocation.lateFees.map((f) => ({
			label: LATE_FEE_FOR(monthKeyLabel(f.month)),
			cents: f.cents
		})),
		...(allocation.depositCents > 0
			? [{ label: DEPOSIT_LABEL, cents: allocation.depositCents }]
			: []),
		...allocation.rent.map((r) => ({ label: RENT_FOR(monthKeyLabel(r.month)), cents: r.cents })),
		...(allocation.creditCents > 0 ? [{ label: CREDIT_LABEL, cents: allocation.creditCents }] : [])
	];
}

type Plan = {
	ledger: Ledger;
	allocation: Allocation;
	described: ManualPaymentDoc['allocation'];
	waived: MonthCents[];
	split: PaymentSplit;
};

/** Works out everything recording a payment would do, or why the amount cannot be split that way. */
export function planManualPayment(
	input: SplitInput & { waiveFees: boolean }
): { plan: Plan } | { error: string } {
	const waivable = waivableFees(input);
	const waived = input.waiveFees ? waivable : [];
	const ledger = ledgerWithWaived(
		input,
		waived.map((fee) => fee.month)
	);
	const result = allocateManual(ledger, input.lease, input.amountCents, input.applyTo);
	if ('error' in result) return result;
	const described = describeAllocation(ledger, result.allocation);
	const owedAfterCents = ledger.totalCents - input.amountCents + described.creditCents;
	return {
		plan: {
			ledger,
			allocation: result.allocation,
			described,
			waived,
			split: {
				parts: allocationLines(described),
				waivable: waivable.map((fee) => ({
					label: LATE_FEE_FOR(monthKeyLabel(fee.month)),
					cents: fee.cents
				})),
				owedAfterCents,
				token: JSON.stringify([described, waivable, waived.length > 0, owedAfterCents])
			}
		}
	};
}

// ---- preview ------------------------------------------------------------------------------------

/** What recording the payment as typed so far would do. Undefined for an unknown lease. */
export async function previewManualPayment(
	leaseId: string,
	body: Record<string, unknown>,
	now = new Date()
): Promise<PaymentPreview | undefined> {
	const leaseRef = leaseRefFor(leaseId);
	const lease = (await leaseRef.get()).data() as LeaseDoc | undefined;
	if (!lease) return undefined;
	const [records, charges, bankPayments] = await Promise.all([
		loadLedgerRecords(leaseRef),
		loadCharges(leaseRef),
		loadBankPayments(leaseRef)
	]);
	const today = businessToday(now);
	const { input, errors } = parseManualPayment(body, lease, today);
	const preview: PaymentPreview = {
		owedCents: computeLedger({ lease, ...records, now }).totalCents,
		inFlight: {
			bankCents: bankInFlightCents(bankPayments),
			autopayCents: inFlightCents(charges)
		},
		dates: receivedDateRange(lease, today),
		errors,
		split: null
	};
	if (!errors.amount && !errors.applyTo) {
		const result = planManualPayment({
			lease,
			records,
			now,
			...input,
			// Without a usable date there is no split, but an amount that is too much is still reported.
			receivedDate: errors.receivedDate ? today : input.receivedDate,
			waiveFees: body.waiveFees !== false
		});
		if ('error' in result) errors.amount = result.error;
		else if (!errors.receivedDate) preview.split = result.plan.split;
	}
	return preview;
}

// ---- record -------------------------------------------------------------------------------------

const zoneOffset = new Intl.DateTimeFormat('en-US', {
	timeZone: BUSINESS_TIME_ZONE,
	hour: 'numeric',
	hourCycle: 'h23'
});

/** Noon of a calendar day in the business time zone, so the stored moment falls on that day. */
export function noonOf(day: string) {
	const noonUtc = new Date(`${day}T12:00:00Z`);
	const localHour = Number(zoneOffset.format(noonUtc));
	return new Date(noonUtc.getTime() + (12 - localHour) * 3_600_000);
}

export type RecordResult =
	| { kind: 'missing-lease' }
	| { kind: 'invalid'; errors: ManualPaymentErrors }
	/** What is owed is no longer what the admin was shown; nothing was saved. */
	| { kind: 'changed' }
	/** This form already recorded a payment, with other details. */
	| { kind: 'already-recorded'; amountCents: number }
	| { kind: 'recorded'; amountCents: number; emailFailures: string[] };

/**
 * Records a payment once. Everything is read and written in one transaction, so it cannot interleave
 * with an online payment, a void or a lease delete, and it saves only the split the admin was shown.
 */
export async function recordManualPayment(
	leaseId: string,
	paymentId: string,
	body: Record<string, unknown>,
	adminId: string,
	now = new Date()
): Promise<RecordResult> {
	const leaseRef = leaseRefFor(leaseId);
	const paymentRef = manualPaymentsRef(leaseRef).doc(paymentId);
	const outcome = await adminDB.runTransaction(async (tx) => {
		const lease = (await tx.get(leaseRef)).data() as LeaseDoc | undefined;
		if (!lease) return { kind: 'missing-lease' as const };
		const existing = (await tx.get(paymentRef)).data() as ManualPaymentDoc | undefined;
		const { input, errors } = parseManualPayment(body, lease, businessToday(now));
		const waiveFees = body.waiveFees !== false;
		if (existing) {
			// The form was edited after a save whose answer got lost: say so, rather than dropping the
			// edit or recording the money twice.
			const same =
				(Object.keys(input) as (keyof ManualPaymentInput)[]).every(
					(key) => input[key] === existing[key]
				) && existing.waiveFees === waiveFees;
			const { amountCents } = existing;
			return same
				? { kind: 'repeated' as const, amountCents }
				: { kind: 'already-recorded' as const, amountCents };
		}
		if (Object.keys(errors).length > 0) return { kind: 'invalid' as const, errors };
		const records = await loadLedgerRecords(leaseRef, readerFor(tx));
		const result = planManualPayment({
			lease,
			records,
			now,
			...input,
			waiveFees
		});
		if ('error' in result) {
			return { kind: 'invalid' as const, errors: { amount: result.error } };
		}
		const { plan } = result;
		if (body.expected !== plan.split.token) return { kind: 'changed' as const };

		const payment: ManualPaymentDoc = {
			...input,
			allocation: plan.described,
			waiveFees,
			waivedFees: plan.waived,
			recordedAt: now.toISOString(),
			recordedBy: adminId,
			voidedAt: null,
			voidedBy: null,
			voidReason: null
		};
		tx.create(paymentRef, payment);
		for (const fee of plan.waived) {
			const row = plan.ledger.lateFees.find((f) => f.month.key === fee.month)!;
			tx.set(
				leaseRef.collection('late_fees').doc(fee.month),
				{
					amount: row.amountCents / 100,
					paid: row.paidCents / 100,
					waivedAt: now.toISOString(),
					waivedBy: adminId,
					waivedByPayment: paymentId
				},
				{ merge: true }
			);
		}
		writePayment(tx, {
			leaseRef,
			lease,
			records,
			ledger: plan.ledger,
			allocation: plan.allocation,
			date: Timestamp.fromDate(noonOf(input.receivedDate)),
			tags: {
				manualPaymentId: paymentId,
				...(input.payerUid && { payerUid: input.payerUid })
			}
		});
		return {
			kind: 'recorded' as const,
			lease,
			payment,
			balanceCents: plan.split.owedAfterCents
		};
	});

	if (outcome.kind === 'repeated') {
		// The first submission sent the emails.
		return { kind: 'recorded', amountCents: outcome.amountCents, emailFailures: [] };
	}
	if (outcome.kind !== 'recorded') return outcome;
	const { lease, payment, balanceCents } = outcome;
	return {
		kind: 'recorded',
		amountCents: payment.amountCents,
		emailFailures:
			body.sendEmail === false
				? []
				: await emailTenants(lease, async (context) =>
						renderManualPaymentReceipt({
							...context,
							...emailDetails(payment),
							balanceCents,
							paidBy: payment.payerUid ? context.nameOf(payment.payerUid) : null,
							parts: allocationLines(payment.allocation),
							waived: payment.waivedFees.map((fee) => ({
								label: LATE_FEE_FOR(monthKeyLabel(fee.month)),
								cents: fee.cents
							}))
						})
					)
	};
}

// ---- void ---------------------------------------------------------------------------------------

/**
 * A lease's records without one manual payment: its transactions are gone, the totals they were part
 * of are smaller, and late fees it waived are charged again.
 */
export function withoutPayment(
	records: LedgerRecords,
	lease: LeaseDoc,
	paymentId: string
): LedgerRecords {
	const isOurs = (t: PaymentTags) => t.manualPaymentId === paymentId;

	const histories: Record<string, HistoryYear> = {};
	for (const [year, months] of Object.entries(records.histories)) {
		const kept: Record<string, MonthEntry | undefined> = {};
		for (const [monthName, entry] of Object.entries(months ?? {})) {
			if (!entry?.transactions?.some(isOurs)) {
				kept[monthName] = entry;
				continue;
			}
			const transactions = entry.transactions.filter((t) => !isOurs(t));
			const leftCents = sumCents(transactions);
			// With nothing paid the whole entry goes. A month without transactions but with a
			// `remainingBalance` reads as an old entry paid down from the full rent, which would invent
			// money on a prorated month.
			if (leftCents === 0) continue;
			const month = String(MONTH_NAMES.indexOf(monthName) + 1).padStart(2, '0');
			const charge = monthCharge(lease, monthKeyOf(`${year}-${month}`));
			kept[monthName] = { ...entry, transactions, remainingBalance: (charge - leftCents) / 100 };
		}
		histories[year] = kept;
	}

	const lateFees: LedgerRecords['lateFees'] = {};
	for (const [month, record] of Object.entries(records.lateFees)) {
		let next: LateFeeRecord | undefined = record;
		if (next?.transactions?.some(isOurs)) {
			const removed = sumCents(next.transactions.filter(isOurs));
			next = {
				...next,
				paid: Math.max(0, toCents(next.paid ?? 0) - removed) / 100,
				transactions: next.transactions.filter((t) => !isOurs(t))
			};
		}
		if (next?.waivedByPayment === paymentId) {
			next = { ...next };
			delete next.waivedAt;
			delete next.waivedBy;
			delete next.waivedByPayment;
		}
		lateFees[month] = next;
	}

	let deposit = records.deposit;
	if (deposit?.transactions?.some(isOurs)) {
		const removed = sumCents(deposit.transactions.filter(isOurs));
		deposit = {
			...deposit,
			paid: Math.max(0, toCents(deposit.paid ?? 0) - removed) / 100,
			transactions: deposit.transactions.filter((t) => !isOurs(t))
		};
	}
	return { histories, lateFees, deposit };
}

/** What voiding a payment does to the lease, in words, for the admin to confirm. */
export function voidEffect(
	records: LedgerRecords,
	lease: LeaseDoc,
	paymentId: string,
	payment: Pick<ManualPaymentDoc, 'allocation' | 'waivedFees'>,
	now: Date
) {
	const before = computeLedger({ lease, ...records, now });
	const after = computeLedger({ lease, ...withoutPayment(records, lease, paymentId), now });
	const owed = after.totalCents - before.totalCents;
	const credit = before.creditCents - after.creditCents;
	const lines = [
		...allocationLines({ ...payment.allocation, creditCents: 0 }).map(
			(p) => `${p.label[0].toLowerCase()}${p.label.slice(1)} (${formatCents(p.cents)})`
		),
		...payment.waivedFees.map(
			(fee) =>
				`the late fee ${payment.waivedFees.length > 1 ? `for ${monthKeyLabel(fee.month)} ` : ''}waived with this payment (${formatCents(fee.cents)})`
		)
	];
	const covered =
		allocationLines({ ...payment.allocation, creditCents: 0 }).reduce((s, p) => s + p.cents, 0) +
		payment.waivedFees.reduce((s, fee) => s + fee.cents, 0);
	const sentences = ['The payment stops counting but stays in the history.'];
	if (owed > 0) {
		// The list is only right when nothing has moved since, such as credit used up by a later month.
		sentences.push(
			owed === covered
				? `This lease will owe ${formatCents(owed)} again: ${listNames(lines)}.`
				: `This lease will owe ${formatCents(owed)} more.`
		);
	}
	if (credit > 0) sentences.push(`Its credit goes down by ${formatCents(credit)}.`);
	return sentences.join(' ');
}

export type VoidResult =
	| { kind: 'missing' }
	| { kind: 'invalid'; errors: { reason: string } }
	| { kind: 'already-void' }
	| { kind: 'voided'; emailFailures: string[] };

/** Voids a manual payment once: its money stops counting and any late fee it waived is owed again. */
export async function voidManualPayment(
	leaseId: string,
	paymentId: string,
	body: Record<string, unknown>,
	adminId: string,
	now = new Date()
): Promise<VoidResult> {
	const leaseRef = leaseRefFor(leaseId);
	const paymentRef = manualPaymentsRef(leaseRef).doc(paymentId);
	const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
	const outcome = await adminDB.runTransaction(async (tx) => {
		const lease = (await tx.get(leaseRef)).data() as LeaseDoc | undefined;
		const payment = (await tx.get(paymentRef)).data() as ManualPaymentDoc | undefined;
		if (!lease || !payment) return { kind: 'missing' as const };
		if (payment.voidedAt) return { kind: 'already-void' as const };
		if (!reason) return { kind: 'invalid' as const, errors: { reason: 'Enter a reason.' } };
		if (reason.length > MANUAL_LIMITS.reason) {
			return {
				kind: 'invalid' as const,
				errors: { reason: `A reason can be at most ${MANUAL_LIMITS.reason} characters.` }
			};
		}

		const records = await loadLedgerRecords(leaseRef, readerFor(tx));
		const next = withoutPayment(records, lease, paymentId);
		for (const [year, months] of Object.entries(records.histories)) {
			const changes = Object.keys(months ?? {}).filter(
				(name) => next.histories[year]?.[name] !== months![name]
			);
			if (changes.length === 0) continue;
			tx.set(
				leaseRef.collection('payment_history').doc(year),
				Object.fromEntries(
					changes.map((name) => [name, next.histories[year]?.[name] ?? FieldValue.delete()])
				),
				{ merge: true }
			);
		}
		for (const [month, record] of Object.entries(next.lateFees)) {
			if (record !== records.lateFees[month]) {
				tx.set(leaseRef.collection('late_fees').doc(month), record!);
			}
		}
		if (next.deposit && next.deposit !== records.deposit)
			tx.set(depositRef(leaseRef), next.deposit);
		tx.set(
			paymentRef,
			{ voidedAt: now.toISOString(), voidedBy: adminId, voidReason: reason },
			{ merge: true }
		);
		const balanceCents = computeLedger({ lease, ...next, now }).totalCents;
		return { kind: 'voided' as const, lease, payment, balanceCents };
	});

	if (outcome.kind !== 'voided') return outcome;
	const { lease, payment, balanceCents } = outcome;
	return {
		kind: 'voided',
		emailFailures:
			body.sendEmail === false
				? []
				: await emailTenants(lease, async (context) =>
						renderManualPaymentVoided({
							...context,
							...emailDetails(payment),
							balanceCents,
							reason,
							parts: allocationLines(payment.allocation)
						})
					)
	};
}

// ---- emails -------------------------------------------------------------------------------------

/** The parts of a payment that tenants may be told: never the check number, note or admin. */
const emailDetails = (payment: ManualPaymentDoc) => ({
	amountCents: payment.amountCents,
	method: payment.method,
	methodDescription: payment.methodDescription,
	receivedDate: payment.receivedDate
});

/**
 * Sends one email to every tenant on the lease and returns the names of those it could not reach.
 * The payment is already saved, so nothing here may throw.
 */
async function emailTenants(
	lease: LeaseDoc,
	render: (context: {
		address: string;
		link: string;
		nameOf: (uid: string) => string;
	}) => Promise<EmailContent>
): Promise<string[]> {
	try {
		const [property, ...users] = await Promise.all([
			adminDB.collection('properties').doc(lease.propertyId).get(),
			...lease.tenantIds.map((uid) => adminDB.collection('users').doc(uid).get())
		]);
		// A tenant whose account was deleted has nobody to email.
		const tenants = users
			.filter((user) => user.exists)
			.map((user) => {
				const { firstName, lastName, email } = user.data()!;
				const name = `${firstName ?? ''} ${lastName ?? ''}`.trim();
				return { uid: user.id, email, name };
			});
		// For the admin only: the emails themselves never show another person's address.
		const labels = adminLabels(tenants);
		const content = await render({
			address: propertyAddress(property.data()),
			link: `${PUBLIC_FRONTEND_URL}/payment`,
			nameOf: (uid) => {
				const tenant = tenants.find((t) => t.uid === uid);
				return tenant ? tenant.name || 'A tenant' : 'A former tenant';
			}
		});
		// One at a time: the email provider limits how many it takes per second.
		const failed: string[] = [];
		for (const [i, tenant] of tenants.entries()) {
			try {
				if (!tenant.email) throw new Error('no email address');
				await sendEmail({ to: tenant.email, ...content });
			} catch (err) {
				console.error(`Manual payment email to tenant ${tenant.uid} failed`, err);
				failed.push(labels[i]);
			}
		}
		return failed;
	} catch (err) {
		console.error('Manual payment emails could not be prepared', err);
		return ['the tenants'];
	}
}
