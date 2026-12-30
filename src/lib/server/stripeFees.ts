import type { DocumentReference } from 'firebase-admin/firestore';
import type { Stripe } from 'stripe';
import type { StoredDate } from './billing';
import { stripe } from './stripe';

/**
 * What Stripe charged for each online payment. It is kept on the payment's `recorded_invoices`
 * document, which only the server reads: tenants never see it.
 */

/** `leases/{id}/recorded_invoices/{invoiceId}`: one per recorded online payment. */
export type RecordedInvoice = {
	/** When the invoice was created. */
	recordedAt?: StoredDate;
	/** What Stripe charged for the payment. Absent until it is known. */
	stripeFeeCents?: number;
	/** Stripe does not have this invoice, so there is no point in asking again. */
	stripeFeeUnavailable?: boolean;
	/** When the daily job last asked without getting a fee (ISO), so others get their turn first. */
	stripeFeeTriedAt?: string;
};

/** A fee in cents, `pending` when Stripe has none yet, or `unavailable` when it has no such invoice. */
export type StripeFee = number | 'pending' | 'unavailable';

/** Nobody waits long for a fee: the daily job asks again for any that is missing. */
const REQUEST_OPTIONS = { timeout: 5000, maxNetworkRetries: 0 };

/** Asks Stripe what it charged for a paid invoice. Throws when Stripe cannot be asked. */
export async function lookUpStripeFee(invoiceId: string): Promise<StripeFee> {
	let invoice: Stripe.Invoice;
	try {
		invoice = await stripe.invoices.retrieve(
			invoiceId,
			{ expand: ['charge.balance_transaction'] },
			REQUEST_OPTIONS
		);
	} catch (err) {
		if ((err as { code?: string } | null)?.code === 'resource_missing') return 'unavailable';
		throw err;
	}
	// Not in the current SDK's types, but present in the pinned API version.
	const { charge, paid_out_of_band: paidElsewhere } = invoice as unknown as {
		paid_out_of_band?: boolean;
		charge?: { balance_transaction?: { fee?: number } | string | null } | string | null;
	};
	// Marked as paid in Stripe without taking money through it, perhaps after a charge that failed.
	if (paidElsewhere) return 0;
	if (!charge) return invoice.status === 'paid' ? 0 : 'pending';
	const transaction = typeof charge === 'string' ? undefined : charge.balance_transaction;
	const fee = typeof transaction === 'object' ? transaction?.fee : undefined;
	return Number.isInteger(fee) ? fee! : 'pending';
}

/** Looks up the fee of a recorded payment and keeps it. Throws when it cannot be looked up or kept. */
export async function storeStripeFee(recordedRef: DocumentReference): Promise<StripeFee> {
	const fee = await lookUpStripeFee(recordedRef.id);
	if (fee === 'unavailable') await recordedRef.set({ stripeFeeUnavailable: true }, { merge: true });
	else if (fee !== 'pending') await recordedRef.set({ stripeFeeCents: fee }, { merge: true });
	return fee;
}

/** How many fees one run looks up; the rest wait for the next. */
export const MAX_LOOKUPS = 100;
const AT_ONCE = 5;
/** Failures in a row after which Stripe is taken to be down, or to refuse the key. */
const GIVE_UP_AFTER = 5;
/** No lookup starts later than this into the run, so a slow Stripe cannot keep it from finishing. */
const TIME_BUDGET_MS = 20_000;

/**
 * Looks up the fees that are missing on these leases' recorded payments, ones never asked for first,
 * so that a payment whose fee never comes cannot keep the others waiting. What it does not get to, or
 * gives up on, is left for the next run. `failed` counts the lookups that failed and, after giving
 * up, the ones not tried.
 */
export async function fillInStripeFees(
	leaseRefs: DocumentReference[],
	now: Date,
	onProgress: () => Promise<unknown> = async () => undefined
): Promise<{ failed: number; reason?: string }> {
	const missing: { ref: DocumentReference; triedAt: string }[] = [];
	for (const leaseRef of leaseRefs) {
		const recorded = await leaseRef.collection('recorded_invoices').get();
		for (const doc of recorded.docs) {
			const invoice = doc.data() as RecordedInvoice;
			if (invoice.stripeFeeCents === undefined && !invoice.stripeFeeUnavailable) {
				missing.push({ ref: doc.ref, triedAt: invoice.stripeFeeTriedAt ?? '' });
			}
		}
	}
	missing.sort((a, b) => a.triedAt.localeCompare(b.triedAt));
	const wanted = missing.slice(0, MAX_LOOKUPS).map(({ ref }) => ref);
	const deadline = Date.now() + TIME_BUDGET_MS;
	let failed = 0;
	let inARow = 0;
	let reason: string | undefined;
	for (let start = 0; start < wanted.length && Date.now() < deadline; start += AT_ONCE) {
		const group = wanted.slice(start, start + AT_ONCE);
		const results = await Promise.allSettled(group.map(storeStripeFee));
		await Promise.all(
			group
				.filter((_, i) => {
					const result = results[i];
					return result.status === 'rejected' || result.value === 'pending';
				})
				.map((ref) => ref.set({ stripeFeeTriedAt: now.toISOString() }, { merge: true }))
		);
		let giveUp = false;
		for (const result of results) {
			if (result.status === 'fulfilled') {
				inARow = 0;
				continue;
			}
			const err: unknown = result.reason;
			reason ??= err instanceof Error ? err.message : String(err);
			failed += 1;
			inARow += 1;
			giveUp ||= inARow >= GIVE_UP_AFTER;
		}
		if (giveUp) return { failed: failed + wanted.length - start - group.length, reason };
		await onProgress();
	}
	return { failed, reason };
}
