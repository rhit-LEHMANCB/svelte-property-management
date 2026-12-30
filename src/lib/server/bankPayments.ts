import type Stripe from 'stripe';
import {
	FieldValue,
	type DocumentReference,
	type Query,
	type QuerySnapshot
} from 'firebase-admin/firestore';
import { PUBLIC_FRONTEND_URL } from '$env/static/public';
import { adminLabels } from '$lib/tenantName';
import { adminDB } from './admin';
import { adminEmails } from './adminEmails';
import { addDays } from './billing';
import { sendEmail } from './email';
import { renderBankPaymentFailedAdminEmail, renderBankPaymentFailedEmail } from './email-templates';
import { businessToday } from './leaseDates';
import { propertyAddress, tenantSummaries } from './leases';
import { stripe } from './stripe';

/**
 * One-time bank (ACH) payments made through Stripe Checkout, from the moment the session is created
 * until the payment settles or fails: `leases/{leaseId}/bank_payments/{bankPaymentId}`. Server-only;
 * the Firestore rules deny every client.
 *
 * States only move forward: `started` (session created) → `pending` (Checkout completed, money on
 * its way) → `succeeded` or `failed`. A paid-at-once Checkout goes straight from `started` to
 * `succeeded`. Only `pending` holds anything off: the payable amount, late fees and autopay.
 */

export type BankPaymentState = 'started' | 'pending' | 'succeeded' | 'failed';

export type BankPayment = {
	id: string;
	uid: string;
	amountCents: number;
	feeCents: number;
	state: BankPaymentState;
	createdAt: string;
	/** When the tenant completed Checkout; the settled payment is dated by it. */
	startedAt?: string | null;
	/** The business day of `startedAt`. */
	startedDay: string | null;
	paymentIntentId?: string | null;
	invoiceId?: string | null;
	error?: string | null;
	failedDay?: string | null;
	tenantEmailedAt?: string | null;
	adminsEmailedAt?: string | null;
	tenantEmailClaim?: string | null;
	adminsEmailClaim?: string | null;
	updatedAt?: string;
};

/** Failure emails are retried, and the failure note shown, for this many days. */
export const FAILURE_NOTICE_DAYS = 7;

/** A pending payment with no news for this many days is checked with Stripe. */
export const PENDING_CHECK_DAYS = 7;

/** An email claim older than this belongs to a sender that died; it can be claimed again. */
const CLAIM_MINUTES = 10;

export const DEFAULT_FAILURE_REASON = 'The bank payment did not go through';

export const bankPaymentsRef = (leaseRef: DocumentReference) =>
	leaseRef.collection('bank_payments');

/** The lease a bank payment record belongs to (`leases/{leaseId}/bank_payments/{id}`). */
export const leaseRefOfBankPayment = (ref: DocumentReference) =>
	adminDB.collection('leases').doc(ref.path.split('/')[1]);

/** The business day a payment was started, or (never completed) the day its session was created. */
export const startDayOf = (payment: Pick<BankPayment, 'startedDay' | 'createdAt'>) =>
	payment.startedDay ?? businessToday(new Date(payment.createdAt));

/** A `started` record older than this is an abandoned Checkout (sessions expire after 24 hours). */
const ABANDONED_DAYS = 2;

/** A bank payment id is one path segment of our own making. */
export const isBankPaymentId = (value: unknown): value is string =>
	typeof value === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(value);

export async function loadBankPayments(leaseRef: DocumentReference): Promise<BankPayment[]> {
	const snapshot = await bankPaymentsRef(leaseRef).get();
	return snapshot.docs.map((doc) => ({ ...(doc.data() as Omit<BankPayment, 'id'>), id: doc.id }));
}

/** Money on its way from one-time bank payments that have not settled. */
export const bankInFlightCents = (payments: Pick<BankPayment, 'state' | 'amountCents'>[]) =>
	payments.filter((p) => p.state === 'pending').reduce((sum, p) => sum + p.amountCents, 0);

/** Whether any one-time bank payment on the lease is pending. Read inside a transaction. */
export async function hasPendingBankPayment(
	leaseRef: DocumentReference,
	read: (query: Query) => Promise<QuerySnapshot>
) {
	const snapshot = await read(bankPaymentsRef(leaseRef).where('state', '==', 'pending'));
	return !snapshot.empty;
}

/**
 * Checkout completed for a bank session. Unpaid (processing, or waiting on microdeposits) makes a
 * started payment pending; either way the day is kept, so the settled payment is dated by it. Safe
 * to call twice, from the webhook and from the success page, in any order.
 */
export async function markBankPaymentCompleted(
	ref: DocumentReference,
	update: { paid: boolean; at: Date; paymentIntentId: string | null }
): Promise<boolean> {
	return adminDB.runTransaction(async (tx) => {
		const payment = (await tx.get(ref)).data() as Omit<BankPayment, 'id'> | undefined;
		if (!payment) return false;
		const changes: Record<string, unknown> = {};
		if (!payment.startedDay) {
			changes.startedDay = businessToday(update.at);
			changes.startedAt = update.at.toISOString();
		}
		if (update.paymentIntentId && !payment.paymentIntentId) {
			changes.paymentIntentId = update.paymentIntentId;
		}
		if (payment.state === 'started' && !update.paid) changes.state = 'pending';
		if (Object.keys(changes).length === 0) return false;
		tx.set(ref, { ...changes, updatedAt: new Date().toISOString() }, { merge: true });
		return true;
	});
}

/**
 * Marks a started or pending bank payment failed. Returns false when there is nothing to change
 * (unknown, already settled or already failed), so a redelivered or late event does nothing.
 */
export async function failBankPayment(
	ref: DocumentReference,
	day: string,
	reason: string
): Promise<boolean> {
	return adminDB.runTransaction(async (tx) => {
		const payment = (await tx.get(ref)).data() as Omit<BankPayment, 'id'> | undefined;
		if (!payment || (payment.state !== 'started' && payment.state !== 'pending')) return false;
		tx.set(
			ref,
			{ state: 'failed', failedDay: day, error: reason, updatedAt: new Date().toISOString() },
			{ merge: true }
		);
		return true;
	});
}

/** Why a payment intent failed, for the emails; a generic reason when Stripe gives none. */
export async function intentFailureReason(paymentIntentId: string | null | undefined) {
	if (!paymentIntentId) return DEFAULT_FAILURE_REASON;
	try {
		const intent = await stripe.paymentIntents.retrieve(paymentIntentId);
		return intent.last_payment_error?.message || DEFAULT_FAILURE_REASON;
	} catch {
		return DEFAULT_FAILURE_REASON;
	}
}

export const paymentIntentIdOf = (session: Stripe.Checkout.Session) =>
	typeof session.payment_intent === 'string'
		? session.payment_intent
		: (session.payment_intent?.id ?? null);

/** The bank payment a Checkout session (or invoice) is for, from its metadata. */
export function bankPaymentRefOf(metadata: Stripe.Metadata | null | undefined) {
	const leaseId = metadata?.leaseID;
	const id = metadata?.bankPaymentId;
	if (!leaseId || !/^[A-Za-z0-9_-]+$/.test(leaseId) || !isBankPaymentId(id)) return undefined;
	return bankPaymentsRef(adminDB.collection('leases').doc(leaseId)).doc(id);
}

/** Applies a completed bank Checkout session to its record. */
export async function completeBankSession(session: Stripe.Checkout.Session, at: Date) {
	const ref = bankPaymentRefOf(session.metadata);
	if (!ref) return false;
	return markBankPaymentCompleted(ref, {
		paid: session.payment_status !== 'unpaid',
		at,
		paymentIntentId: paymentIntentIdOf(session)
	});
}

/** Fails the bank payment a session or invoice is for, then sends the failure emails. */
export async function failBankSession(
	metadata: Stripe.Metadata | null | undefined,
	paymentIntentId: string | null,
	at: Date
) {
	const ref = bankPaymentRefOf(metadata);
	if (!ref) return false;
	const reason = await intentFailureReason(paymentIntentId);
	const failed = await failBankPayment(ref, businessToday(at), reason);
	if (failed) {
		// The daily job retries whatever cannot be sent now.
		const { errors } = await sendBankFailureEmails(ref, at).catch((err) => ({
			errors: [String(err)]
		}));
		for (const problem of errors) {
			console.error(`Bank payment failure emails for ${ref.path}: ${problem}`);
		}
	}
	return failed;
}

type EmailGroup = 'tenant' | 'admins';

/**
 * Claims one recipient group's failure email. Returns false when it was sent already or another
 * sender holds a fresh claim.
 */
async function claimEmail(ref: DocumentReference, group: EmailGroup, now: Date) {
	return adminDB.runTransaction(async (tx) => {
		const payment = (await tx.get(ref)).data() as Omit<BankPayment, 'id'> | undefined;
		if (!payment || payment.state !== 'failed') return false;
		if (payment[`${group}EmailedAt`]) return false;
		const claim = payment[`${group}EmailClaim`];
		const staleBefore = new Date(now.getTime() - CLAIM_MINUTES * 60_000).toISOString();
		if (claim && claim > staleBefore) return false;
		tx.set(ref, { [`${group}EmailClaim`]: now.toISOString() }, { merge: true });
		return true;
	});
}

/** How the admins' email names the payer: told apart from the other tenants of the lease. */
async function payerLabel(uid: string, tenantIds: string[] = []): Promise<string> {
	const people = await tenantSummaries([...new Set([uid, ...tenantIds])]);
	return adminLabels(people)[people.findIndex((person) => person.id === uid)] ?? 'A tenant';
}

/**
 * Emails the paying tenant and every admin user that a bank payment failed, each group once.
 * Returns who was emailed (the tenant's uid and/or `admins`, never email addresses) and what went
 * wrong. A group that cannot be sent is unclaimed for a later retry.
 */
export async function sendBankFailureEmails(
	ref: DocumentReference,
	now = new Date()
): Promise<{ sent: string[]; errors: string[] }> {
	const sent: string[] = [];
	const errors: string[] = [];
	const snapshot = await ref.get();
	const payment = snapshot.data() as Omit<BankPayment, 'id'> | undefined;
	if (!payment || payment.state !== 'failed') return { sent, errors };
	if (payment.tenantEmailedAt && payment.adminsEmailedAt) return { sent, errors };

	const leaseRef = leaseRefOfBankPayment(ref);
	const lease = (await leaseRef.get()).data();
	const property = lease?.propertyId
		? (await adminDB.collection('properties').doc(lease.propertyId).get()).data()
		: undefined;
	const tenant = (await adminDB.collection('users').doc(payment.uid).get()).data();
	const details = {
		address: propertyAddress(property),
		amountCents: payment.amountCents,
		startedDay: startDayOf(payment),
		reason: payment.error || DEFAULT_FAILURE_REASON
	};

	const deliver = async (group: EmailGroup, send: () => Promise<string[]>) => {
		if (payment[`${group}EmailedAt`] || !(await claimEmail(ref, group, now))) return;
		try {
			sent.push(...(await send()));
			await ref.set(
				{ [`${group}EmailedAt`]: new Date().toISOString(), [`${group}EmailClaim`]: null },
				{ merge: true }
			);
		} catch (err) {
			errors.push(`${group} email: ${err instanceof Error ? err.message : String(err)}`);
			// Unclaimed so the next run retries; if even that fails, the claim goes stale in minutes.
			await ref
				.set({ [`${group}EmailClaim`]: FieldValue.delete() }, { merge: true })
				.catch((unclaim) => errors.push(`${group} email claim: ${String(unclaim)}`));
		}
	};

	await deliver('tenant', async () => {
		const to = tenant?.email as string | undefined;
		// Left unsent (and retried) rather than marked sent with nobody told.
		if (!to) throw new Error(`tenant ${payment.uid} has no email address`);
		await sendEmail({
			to,
			...renderBankPaymentFailedEmail({ ...details, link: `${PUBLIC_FRONTEND_URL}/payment` })
		});
		return [payment.uid];
	}).catch((err) =>
		errors.push(`tenant email: ${err instanceof Error ? err.message : String(err)}`)
	);
	await deliver('admins', async () => {
		const emails = await adminEmails();
		if (emails.length === 0) throw new Error('no admin user has an email address');
		const content = renderBankPaymentFailedAdminEmail({
			...details,
			tenant: await payerLabel(payment.uid, lease?.tenantIds),
			link: lease?.propertyId
				? `${PUBLIC_FRONTEND_URL}/admin/properties/${lease.propertyId}/leases/${leaseRef.id}`
				: `${PUBLIC_FRONTEND_URL}/admin/properties`
		});
		// All or nothing: a failed send leaves the group unsent, and a retry emails every admin again.
		await Promise.all(emails.map((to) => sendEmail({ to, ...content })));
		return ['admins'];
	}).catch((err) =>
		errors.push(`admin email: ${err instanceof Error ? err.message : String(err)}`)
	);
	return { sent, errors };
}

/**
 * The daily job's part: fails pending payments Stripe says failed (a lost event), and retries
 * failure emails that were not sent. Problems become warnings; nothing here stops the run.
 */
export async function checkBankPayments(
	leaseRef: DocumentReference,
	now: Date
): Promise<{ emailed: string[]; warnings: string[] }> {
	const today = businessToday(now);
	const emailed: string[] = [];
	const warnings: string[] = [];
	const report = (id: string, result: { sent: string[]; errors: string[] }) => {
		emailed.push(...result.sent);
		warnings.push(...result.errors.map((e) => `lease ${leaseRef.id}: bank payment ${id}: ${e}`));
	};
	const payments = await loadBankPayments(leaseRef);
	for (const payment of payments) {
		const ref = bankPaymentsRef(leaseRef).doc(payment.id);
		try {
			if (
				payment.state === 'pending' &&
				addDays(startDayOf(payment), PENDING_CHECK_DAYS) <= today
			) {
				if (!payment.paymentIntentId) {
					warnings.push(
						`lease ${leaseRef.id}: bank payment ${payment.id} has been pending for ${PENDING_CHECK_DAYS}+ days with no payment intent to check`
					);
					continue;
				}
				const intent = await stripe.paymentIntents.retrieve(payment.paymentIntentId);
				if (intent.status === 'requires_payment_method' || intent.status === 'canceled') {
					const reason = intent.last_payment_error?.message || DEFAULT_FAILURE_REASON;
					if (await failBankPayment(ref, today, reason)) {
						report(payment.id, await sendBankFailureEmails(ref, now));
					}
				}
				if (intent.status === 'succeeded') {
					// The webhook records it (Stripe redelivers for days); if it never does, someone must look.
					warnings.push(
						`lease ${leaseRef.id}: bank payment ${payment.id} succeeded at Stripe but is not recorded yet`
					);
				}
				// Processing (or waiting on microdeposits) stays pending.
				continue;
			}
			if (payment.state === 'started' && addDays(startDayOf(payment), ABANDONED_DAYS) < today) {
				// Abandoned Checkout: nothing was paid, and the record would only grow the collection.
				await adminDB.runTransaction(async (tx) => {
					const current = (await tx.get(ref)).data() as Omit<BankPayment, 'id'> | undefined;
					if (current?.state === 'started') tx.delete(ref);
				});
				continue;
			}
			if (
				payment.state === 'failed' &&
				(!payment.tenantEmailedAt || !payment.adminsEmailedAt) &&
				payment.failedDay &&
				addDays(payment.failedDay, FAILURE_NOTICE_DAYS) >= today
			) {
				report(payment.id, await sendBankFailureEmails(ref, now));
			}
		} catch (err) {
			warnings.push(
				`lease ${leaseRef.id}: bank payment ${payment.id}: ${err instanceof Error ? err.message : String(err)}`
			);
		}
	}
	return { emailed, warnings };
}
